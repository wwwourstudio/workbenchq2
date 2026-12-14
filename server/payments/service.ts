/**
 * WorkBenchQ payments: prices every purchase on the server, charges it through PayPal, and books
 * the result in a durable ledger with the platform's fee on every line.
 *
 * Money map (fees from src/engine/paymentsCore.ts):
 * - plan: whole charge is platform revenue. Saved card renews it each period.
 * - token_pack / qpu_spot: 25% broker fee to the platform; 75% is owed to the QPU companies that
 *   run the shots, split pro rata by their wholesale rate (ledger `providers`).
 * - qpu_resale: buyer pays the ask; the platform keeps 5% from the seller; the seller's net goes
 *   to their WorkBenchQ balance (withdrawable by payout).
 * - bounty: sponsor's card is charged into escrow. When the kernel's SNARK verifies, the solver's
 *   balance gets 90% and the platform 10%. Unsolved by the deadline: refunded to the card.
 *
 * Idempotency: every fulfilment writes ledger entries with deterministic ids inside one
 * transaction; a second attempt (webhook racing the browser, retry, second instance) fails the
 * create and changes nothing.
 */
import crypto from 'crypto';
import {
  feeSplit,
  PLATFORM_FEE_BPS,
  splitProRata,
  type Cents,
  type EscrowState,
} from '../../src/engine/paymentsCore.ts';
import { computeCustomBundlePricing, QPU_SYSTEM_BY_ID } from '../../src/engine/qpuCatalogAndPricing.ts';
import { costForShots, MAX_SHOTS_PER_ORDER, spotAllInPer1kCents } from '../../src/engine/qpuMarket.ts';
import { PAYG_TOKEN_PACKS, TIER_DEFINITIONS } from '../../src/config/tiers.ts';
import type { BillingCycle, QpuCatalogSystem, SubscriptionTier } from '../../src/types/workbench.ts';
import type { KernelBounty } from '../../src/engine/kernelsOfTruth.ts';
import type { KernelStore, StoredKernel } from '../kernelsRouter.ts';
import { PayPalError, type CaptureResult, type OrderLine, type PayPalClient } from './paypalClient.ts';
import { AlreadyExists, COL, type PayStore, type Tx } from './store.ts';

export type Purpose = 'plan' | 'token_pack' | 'qpu_spot' | 'qpu_resale' | 'bounty';
export type OrderStatus = 'created' | 'pending' | 'fulfilled' | 'failed' | 'refunded' | 'expired';

export interface Split {
  /** The platform's fee (or whole charge, for plans). */
  platformCents: Cents;
  /** Owed to QPU companies, by company name. */
  providers: Record<string, Cents>;
  /** Owed to a seller or solver (their WorkBenchQ balance). */
  payeeUid?: string;
  payeeCents?: Cents;
  /** Held in bounty escrow until the proof verifies (fee taken at release). */
  escrowCents?: Cents;
}

export interface Receipt {
  id: string;
  orderId: string;
  purpose: Purpose;
  title: string;
  lines: OrderLine[];
  amountCents: Cents;
  feeCents: Cents;
  feeLabel: string;
  card: { brand: string | null; last4: string | null } | null;
  processor: 'PayPal';
  captureId: string | null;
  statementDescriptor: string;
  atMs: number;
}

export interface OrderDoc {
  id: string;
  uid: string;
  purpose: Purpose;
  status: OrderStatus;
  paypalOrderId: string | null;
  amountCents: Cents;
  description: string;
  lines: OrderLine[];
  params: Record<string, unknown>;
  split: Split;
  vault: boolean;
  createdAtMs: number;
  updatedAtMs: number;
  captureId?: string;
  receipt?: Receipt;
  error?: string;
}

export interface LedgerEntry {
  id: string;
  atMs: number;
  kind: 'charge' | 'renewal' | 'refund' | 'bounty_release' | 'resale_sale' | 'payout' | 'payout_reversal' | 'provider_settlement';
  uid: string;
  purpose?: Purpose;
  orderId?: string;
  captureId?: string | null;
  grossCents: Cents;
  platformCents: Cents;
  providers: Record<string, Cents>;
  payeeUid?: string;
  payeeCents?: Cents;
  escrowCents?: Cents;
  note?: string;
}

export interface SubscriptionDoc {
  uid: string;
  tier: SubscriptionTier;
  cycle: BillingCycle;
  status: 'active' | 'past_due' | 'canceled';
  /** Price per period, in cents. */
  amountCents: Cents;
  currentPeriodStartMs: number;
  currentPeriodEndMs: number;
  cancelAtPeriodEnd: boolean;
  pendingTier: SubscriptionTier | null;
  pendingCycle: BillingCycle | null;
  vaultId: string | null;
  customerId: string | null;
  card: { brand: string | null; last4: string | null } | null;
  networkTxnRef: { id: string; network?: string; date?: string } | null;
  failedAttempts: number;
  nextRetryMs: number | null;
  updatedAtMs: number;
}

export interface HoldingLot {
  id: string;
  uid: string;
  systemId: string;
  shots: number;
  listedShots: number;
  costPer1kCents: Cents;
  source: 'spot' | 'resale' | 'bounty_award';
  orderId: string;
  acquiredAtMs: number;
}

export interface PaidListing {
  id: string;
  ownerUid: string;
  sellerTag: string;
  lotId: string;
  systemId: string;
  shots: number;
  askPer1kCents: Cents;
  createdAtMs: number;
  /** Shots held for buyers who are paying now: orderId -> shots and hold expiry. */
  reserved: Record<string, { shots: number; untilMs: number }>;
}

export interface WalletDoc {
  uid: string;
  availableCents: Cents;
  lifetimeEarnedCents: Cents;
  lifetimePaidOutCents: Cents;
}

export interface PayoutDoc {
  id: string;
  uid: string;
  amountCents: Cents;
  receiverEmail: string;
  status: 'pending' | 'paid' | 'failed';
  paypalBatchId: string | null;
  createdAtMs: number;
  updatedAtMs: number;
  error?: string;
}

export class PaymentError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const DAY = 86_400_000;
const PERIOD_MS: Record<BillingCycle, number> = { monthly: 30 * DAY, annual: 365 * DAY };
const RETRY_DELAYS_MS = [1 * DAY, 3 * DAY, 5 * DAY];
const RESERVATION_MS = 20 * 60_000;
const ORDER_TTL_MS = 60 * 60_000;
export const MIN_PAYOUT_CENTS = 100;
const MIN_BOUNTY_CENTS = 100;
const MAX_BOUNTY_CENTS = 10_000_000;
const STATEMENT = 'PAYPAL *WORKBENCHQ';

const PURPOSE_TITLE: Record<Purpose, string> = {
  plan: 'WorkBenchQ membership',
  token_pack: 'QPU token pack',
  qpu_spot: 'QPU shots',
  qpu_resale: 'QPU shots (resale)',
  bounty: 'Kernel bounty (escrow)',
};

export const sellerTagFor = (uid: string) =>
  `Holder #${crypto.createHash('sha256').update(`wbq-market:${uid}`).digest('hex').slice(0, 6)}`;
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
const cleanEmail = (x: unknown) => (typeof x === 'string' && /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(x.trim()) ? x.trim().toLowerCase() : null);
const str = (x: unknown, max = 200) => (typeof x === 'string' ? x.trim().slice(0, max) : '');

export function planPeriodPriceCents(tier: SubscriptionTier, cycle: BillingCycle): Cents {
  const def = TIER_DEFINITIONS[tier];
  return cycle === 'annual' ? Math.round(def.annualMonthlyPriceUsd * 100) * 12 : Math.round(def.monthlyPriceUsd * 100);
}

/** 75% of a broker charge, split across QPU companies by their wholesale rate. */
function brokerSplit(gross: Cents, systems: QpuCatalogSystem[], shotsK: number[] = []): Split {
  const { fee, net } = feeSplit(gross, PLATFORM_FEE_BPS.qpu_spot);
  const weights: Record<string, number> = {};
  systems.forEach((s, i) => {
    const company = s.apiSettlementCompany || s.vendorName;
    weights[company] = (weights[company] ?? 0) + s.pricing.per1kShotsUsd * (shotsK[i] ?? 1);
  });
  return { platformCents: fee, providers: splitProRata(net, weights) };
}

export interface PaymentsDeps {
  store: PayStore;
  paypal: PayPalClient | null;
  kernels: KernelStore | null;
  now?: () => number;
  log?: Pick<Console, 'info' | 'warn' | 'error'>;
}

export function createPaymentsService(deps: PaymentsDeps) {
  const { store } = deps;
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? console;

  const requirePayPal = () => {
    if (!deps.paypal) throw new PaymentError('Card payments are not switched on for this server yet.', 503);
    return deps.paypal;
  };

  // ---------------------------------------------------------------- pricing

  interface Quote {
    description: string;
    lines: OrderLine[];
    split: Split;
    params: Record<string, unknown>;
    vault: boolean;
    /** Runs inside the order-creation transaction (e.g. hold resale shots). */
    reserve?: (t: Tx, orderId: string) => Promise<void>;
  }

  async function quote(uid: string, purpose: Purpose, raw: Record<string, unknown>): Promise<Quote> {
    switch (purpose) {
      case 'plan': {
        const tier = raw.tier as SubscriptionTier;
        const cycle: BillingCycle = raw.cycle === 'annual' ? 'annual' : 'monthly';
        if (!(tier in TIER_DEFINITIONS)) throw new PaymentError('Unknown plan.');
        const price = planPeriodPriceCents(tier, cycle);
        const sub = await store.get<SubscriptionDoc>(COL.subscriptions, uid);
        let credit = 0;
        if (sub && sub.status !== 'canceled') {
          if (sub.tier === tier && sub.cycle === cycle) throw new PaymentError('You are already on this plan.', 409);
          const ppd = (c: Cents, cyc: BillingCycle) => c / PERIOD_MS[cyc];
          if (ppd(price, cycle) <= ppd(sub.amountCents, sub.cycle)) {
            throw new PaymentError('Plan downgrades take effect at your next renewal. Use "Change plan" instead.', 409);
          }
          // Upgrade: credit the unused part of the current period.
          const left = Math.max(0, sub.currentPeriodEndMs - now());
          credit = Math.floor((sub.amountCents * left) / Math.max(1, sub.currentPeriodEndMs - sub.currentPeriodStartMs));
        }
        const name = `${TIER_DEFINITIONS[tier].name} plan, ${cycle === 'annual' ? '12 months' : '1 month'}`;
        const lines: OrderLine[] = [{ name, amountCents: price, sku: `plan_${tier}_${cycle}` }];
        let amount = price;
        if (credit > 0) {
          amount = Math.max(100, price - credit);
          lines[0] = { name: `${name} (less ${(credit / 100).toFixed(2)} unused credit)`, amountCents: amount, sku: lines[0].sku };
        }
        return { description: name, lines, split: { platformCents: amount, providers: {} }, params: { tier, cycle, periodPriceCents: price }, vault: true };
      }
      case 'token_pack': {
        const ids = (Array.isArray(raw.selectedSystemIds) ? raw.selectedSystemIds : [])
          .filter((x): x is string => typeof x === 'string' && Boolean(QPU_SYSTEM_BY_ID[x]))
          .slice(0, 8);
        const unique = [...new Set(ids)];
        if (unique.length === 0) throw new PaymentError('Pick at least one QPU to fund.');
        const systems = unique.map((id) => QPU_SYSTEM_BY_ID[id]);
        const packId = str(raw.packId, 40);
        let gross: Cents;
        let tokens: number;
        let label: string;
        if (packId === 'custom_qpu_bundle') {
          const k = Math.max(1, Math.min(50, Math.round(Number(raw.shotThousands) || 4)));
          const p = computeCustomBundlePricing(unique, k);
          gross = Math.round(p.grossUsd * 100);
          tokens = p.tokensAmount;
          label = `QPU bundle, ${k}k shots on ${systems.length} QPU${systems.length > 1 ? 's' : ''}`;
        } else {
          const pack = PAYG_TOKEN_PACKS.find((p) => p.id === packId);
          if (!pack) throw new PaymentError('Unknown token pack.');
          gross = Math.round(pack.priceUsd * 100);
          tokens = pack.tokens;
          label = pack.label;
        }
        if (gross < 100) throw new PaymentError('That bundle is under the $1 minimum.');
        return {
          description: label,
          lines: [{ name: label, amountCents: gross, sku: packId }],
          split: brokerSplit(gross, systems),
          params: { packId, tokens, selectedSystemIds: unique },
          vault: false,
        };
      }
      case 'qpu_spot': {
        const sys = QPU_SYSTEM_BY_ID[str(raw.systemId, 80)];
        const shots = Math.floor(Number(raw.shots));
        if (!sys) throw new PaymentError('Unknown QPU.');
        if (!Number.isFinite(shots) || shots < 1 || shots > MAX_SHOTS_PER_ORDER) throw new PaymentError('Choose between 1 and 500,000 shots.');
        const per1k = spotAllInPer1kCents(sys);
        const gross = costForShots(shots, per1k);
        if (gross < 100) throw new PaymentError('The card minimum is $1. Add a few more shots.');
        const label = `${shots.toLocaleString('en-US')} shots on ${sys.name}`;
        return {
          description: label,
          lines: [{ name: label, amountCents: gross, sku: `spot_${sys.id}` }],
          split: brokerSplit(gross, [sys]),
          params: { systemId: sys.id, shots, per1kCents: per1k },
          vault: false,
        };
      }
      case 'qpu_resale': {
        const listingId = str(raw.listingId, 80);
        const want = Math.floor(Number(raw.shots));
        const l = await store.get<PaidListing>(COL.listings, listingId);
        if (!l) throw new PaymentError('That listing is gone. Refresh the book.', 404);
        if (l.ownerUid === uid) throw new PaymentError('That is your own listing.');
        const sys = QPU_SYSTEM_BY_ID[l.systemId];
        const shots = Math.min(Number.isFinite(want) && want > 0 ? want : l.shots, l.shots);
        const gross = costForShots(shots, l.askPer1kCents);
        if (gross < 100) throw new PaymentError('The card minimum is $1. Buy a few more shots.');
        const { fee, net } = feeSplit(gross, PLATFORM_FEE_BPS.qpu_trade);
        const label = `${shots.toLocaleString('en-US')} shots on ${sys?.name ?? l.systemId} from ${l.sellerTag}`;
        return {
          description: label,
          lines: [{ name: label, amountCents: gross, sku: `resale_${l.systemId}` }],
          split: { platformCents: fee, providers: {}, payeeUid: l.ownerUid, payeeCents: net },
          params: { listingId, shots, systemId: l.systemId, per1kCents: l.askPer1kCents },
          vault: false,
          reserve: async (t, orderId) => {
            const cur = await t.get<PaidListing>(COL.listings, listingId);
            if (!cur) throw new PaymentError('That listing is gone. Refresh the book.', 404);
            const at = now();
            const reserved = Object.fromEntries(Object.entries(cur.reserved ?? {}).filter(([, r]) => r.untilMs > at));
            const free = cur.shots - Object.values(reserved).reduce((a, r) => a + r.shots, 0);
            if (free < shots) throw new PaymentError('Someone is buying those shots right now. Try fewer, or another listing.', 409);
            reserved[orderId] = { shots, untilMs: at + RESERVATION_MS };
            t.merge(COL.listings, listingId, { reserved });
          },
        };
      }
      case 'bounty': {
        if (!deps.kernels) throw new PaymentError('Kernels are unavailable.', 503);
        const kernelId = str(raw.kernelId, 80);
        const cents = Math.round(Number(raw.amountCents));
        const k = await deps.kernels.get(kernelId);
        if (!k) throw new PaymentError('No such kernel.', 404);
        if (k.status === 'solved') throw new PaymentError('This kernel is already solved.', 409);
        if (typeof k.deadlineMs === 'number' && now() > k.deadlineMs) throw new PaymentError('This kernel’s bounty deadline has passed.', 409);
        if (!Number.isInteger(cents) || cents < MIN_BOUNTY_CENTS || cents > MAX_BOUNTY_CENTS) throw new PaymentError('Fund between $1 and $100,000.');
        const label = `Bounty escrow: ${k.title}`.slice(0, 120);
        return {
          description: label,
          lines: [{ name: label, amountCents: cents, sku: `bounty_${k.id}` }],
          split: { platformCents: 0, providers: {}, escrowCents: cents },
          params: {
            kernelId,
            amountCents: cents,
            credit: raw.credit === 'username' ? 'username' : 'anonymous',
            displayName: str(raw.displayName, 40),
            note: str(raw.note, 200),
          },
          vault: false,
        };
      }
      default:
        throw new PaymentError('Unknown purchase.');
    }
  }

  // ---------------------------------------------------------------- orders

  async function createOrder(uid: string, purpose: Purpose, raw: Record<string, unknown>) {
    const paypal = requirePayPal();
    const q = await quote(uid, purpose, raw);
    const id = newId('ord');
    const amountCents = q.lines.reduce((a, l) => a + l.amountCents, 0);
    const t0 = now();
    const order: OrderDoc = {
      id,
      uid,
      purpose,
      status: 'created',
      paypalOrderId: null,
      amountCents,
      description: q.description,
      lines: q.lines,
      params: q.params,
      split: q.split,
      vault: q.vault,
      createdAtMs: t0,
      updatedAtMs: t0,
    };
    await store.tx(async (t) => {
      if (q.reserve) await q.reserve(t, id);
      t.create(COL.orders, id, order);
    });
    try {
      const sub = q.vault ? await store.get<SubscriptionDoc>(COL.subscriptions, uid) : null;
      const pp = await paypal.createOrder({ ourOrderId: id, description: q.description, lines: q.lines, vault: q.vault, customerId: sub?.customerId ?? null });
      await store.tx(async (t) => t.merge(COL.orders, id, { paypalOrderId: pp.id, updatedAtMs: now() }));
      return { orderId: id, paypalOrderId: pp.id, amountCents, lines: q.lines, split: publicSplit(q.split) };
    } catch (e) {
      await failOrder(id, e instanceof Error ? e.message : String(e));
      throw e;
    }
  }

  function publicSplit(s: Split) {
    const providerCents = Object.values(s.providers).reduce((a, b) => a + b, 0);
    return { platformCents: s.platformCents, providerCents, providers: s.providers, payeeCents: s.payeeCents ?? 0, escrowCents: s.escrowCents ?? 0 };
  }

  async function failOrder(id: string, error: string) {
    await store.tx(async (t) => {
      const o = await t.get<OrderDoc>(COL.orders, id);
      if (!o || o.status === 'fulfilled') return;
      if (o.purpose === 'qpu_resale') {
        const l = await t.get<PaidListing>(COL.listings, String(o.params.listingId));
        if (l?.reserved?.[id]) {
          const reserved = { ...l.reserved };
          delete reserved[id];
          t.merge(COL.listings, l.id, { reserved });
        }
      }
      t.merge(COL.orders, id, { status: 'failed', error: error.slice(0, 300), updatedAtMs: now() });
    });
  }

  /** The browser calls this after the card fields approve the order. */
  async function captureOrder(uid: string, orderId: string) {
    const paypal = requirePayPal();
    const o = await store.get<OrderDoc>(COL.orders, orderId);
    if (!o || o.uid !== uid) throw new PaymentError('Order not found.', 404);
    if (o.status === 'fulfilled' && o.receipt) return { status: 'fulfilled' as const, receipt: o.receipt };
    if (!o.paypalOrderId || o.status === 'failed' || o.status === 'expired' || o.status === 'refunded') {
      throw new PaymentError('This checkout expired. Please start again.', 410);
    }
    let cap: CaptureResult;
    try {
      cap = await paypal.captureOrder(o.paypalOrderId, o.id);
    } catch (e) {
      if (e instanceof PayPalError && e.issue === 'ORDER_ALREADY_CAPTURED') cap = await paypal.getOrder(o.paypalOrderId);
      else if (e instanceof PayPalError && e.isDecline) throw new PaymentError('Your card was declined. Try another card or contact your bank.', 402);
      else throw e;
    }
    return settleCapture(o, cap);
  }

  async function settleCapture(o: OrderDoc, cap: CaptureResult) {
    if (cap.captureStatus === 'PENDING') {
      await store.tx(async (t) => t.merge(COL.orders, o.id, { status: 'pending', captureId: cap.captureId, updatedAtMs: now() }));
      return { status: 'pending' as const, receipt: null };
    }
    if (cap.captureStatus !== 'COMPLETED' || !cap.captureId) {
      throw new PaymentError('The payment did not complete. Your card was not charged.', 402);
    }
    if (cap.amountCents !== o.amountCents || (cap.customId && cap.customId !== o.id)) {
      // Never fulfil a capture that doesn't match what we priced. Refund it.
      log.error(`Payments: capture ${cap.captureId} mismatch for ${o.id} (${cap.amountCents} vs ${o.amountCents}); refunding.`);
      await requirePayPal().refundCapture(cap.captureId, null, `mismatch-${o.id}`, 'Automatic refund: amount mismatch.').catch(() => {});
      await failOrder(o.id, 'amount mismatch');
      throw new PaymentError('Something did not match, so the charge was refunded.', 409);
    }
    const receipt = await fulfil(o, cap);
    return { status: 'fulfilled' as const, receipt };
  }

  function makeReceipt(o: OrderDoc, cap: Pick<CaptureResult, 'captureId' | 'cardBrand' | 'cardLast4'>, at: number): Receipt {
    const feeLabel =
      o.purpose === 'plan'
        ? 'Membership'
        : o.purpose === 'qpu_resale'
          ? `Seller pays ${PLATFORM_FEE_BPS.qpu_trade / 100}% platform fee`
          : o.purpose === 'bounty'
            ? `Held in escrow. ${PLATFORM_FEE_BPS.kernel_bounty / 100}% platform fee at release`
            : `Includes ${PLATFORM_FEE_BPS.qpu_spot / 100}% broker fee`;
    return {
      id: `rcpt_${o.id.slice(4)}`,
      orderId: o.id,
      purpose: o.purpose,
      title: PURPOSE_TITLE[o.purpose],
      lines: o.lines,
      amountCents: o.amountCents,
      feeCents: o.split.platformCents,
      feeLabel,
      card: cap.cardBrand || cap.cardLast4 ? { brand: cap.cardBrand, last4: cap.cardLast4 } : null,
      processor: 'PayPal',
      captureId: cap.captureId,
      statementDescriptor: STATEMENT,
      atMs: at,
    };
  }

  /** Books a completed capture exactly once and delivers what was bought. */
  async function fulfil(o: OrderDoc, cap: CaptureResult): Promise<Receipt> {
    const at = now();
    const receipt = makeReceipt(o, cap, at);
    let fresh = false;
    try {
      await store.tx(async (t) => {
        const cur = await t.get<OrderDoc>(COL.orders, o.id);
        const sub = o.purpose === 'plan' ? await t.get<SubscriptionDoc>(COL.subscriptions, o.uid) : null;
        const listing = o.purpose === 'qpu_resale' ? await t.get<PaidListing>(COL.listings, String(o.params.listingId)) : null;
        const sellerLot = listing ? await t.get<HoldingLot>(COL.holdings, listing.lotId) : null;
        if (cur?.status === 'fulfilled') throw new AlreadyExists(o.id);

        const entry: LedgerEntry = {
          id: `chg_${o.id}`,
          atMs: at,
          kind: 'charge',
          uid: o.uid,
          purpose: o.purpose,
          orderId: o.id,
          captureId: cap.captureId,
          grossCents: o.amountCents,
          platformCents: o.split.platformCents,
          providers: o.split.providers,
          ...(o.split.payeeUid ? { payeeUid: o.split.payeeUid, payeeCents: o.split.payeeCents } : {}),
          ...(o.split.escrowCents ? { escrowCents: o.split.escrowCents } : {}),
          note: o.description,
        };
        t.create(COL.ledger, entry.id, entry);

        switch (o.purpose) {
          case 'plan': {
            const tier = o.params.tier as SubscriptionTier;
            const cycle = o.params.cycle as BillingCycle;
            const next: SubscriptionDoc = {
              uid: o.uid,
              tier,
              cycle,
              status: 'active',
              amountCents: Number(o.params.periodPriceCents),
              currentPeriodStartMs: at,
              currentPeriodEndMs: at + PERIOD_MS[cycle],
              cancelAtPeriodEnd: false,
              pendingTier: null,
              pendingCycle: null,
              vaultId: cap.vaultId ?? sub?.vaultId ?? null,
              customerId: cap.vaultCustomerId ?? sub?.customerId ?? null,
              card: cap.cardLast4 ? { brand: cap.cardBrand, last4: cap.cardLast4 } : (sub?.card ?? null),
              networkTxnRef: cap.networkTxnRef ?? null,
              failedAttempts: 0,
              nextRetryMs: null,
              updatedAtMs: at,
            };
            t.set(COL.subscriptions, o.uid, next);
            t.merge(COL.users, o.uid, {
              tier,
              billingCycle: cycle,
              subscriptionStatus: 'active',
              tokenBalance: TIER_DEFINITIONS[tier].includedMonthlyTokens,
              trialEndsAtMs: 0,
            });
            break;
          }
          case 'token_pack':
            t.merge(COL.users, o.uid, { paygTokenBalance: { $inc: Number(o.params.tokens) } });
            break;
          case 'qpu_spot': {
            const lot: HoldingLot = {
              id: `lot_${o.id.slice(4)}`,
              uid: o.uid,
              systemId: String(o.params.systemId),
              shots: Number(o.params.shots),
              listedShots: 0,
              costPer1kCents: Number(o.params.per1kCents),
              source: 'spot',
              orderId: o.id,
              acquiredAtMs: at,
            };
            t.create(COL.holdings, lot.id, lot);
            break;
          }
          case 'qpu_resale': {
            const shots = Number(o.params.shots);
            if (!listing || !listing.reserved?.[o.id] || !sellerLot || sellerLot.shots < shots) {
              throw new PaymentError('RESALE_GONE', 409);
            }
            const reserved = { ...listing.reserved };
            delete reserved[o.id];
            if (listing.shots - shots <= 0) t.delete(COL.listings, listing.id);
            else t.merge(COL.listings, listing.id, { shots: listing.shots - shots, reserved });
            const left = sellerLot.shots - shots;
            if (left <= 0) t.delete(COL.holdings, sellerLot.id);
            else t.merge(COL.holdings, sellerLot.id, { shots: left, listedShots: Math.max(0, sellerLot.listedShots - shots) });
            const lot: HoldingLot = {
              id: `lot_${o.id.slice(4)}`,
              uid: o.uid,
              systemId: listing.systemId,
              shots,
              listedShots: 0,
              costPer1kCents: listing.askPer1kCents,
              source: 'resale',
              orderId: o.id,
              acquiredAtMs: at,
            };
            t.create(COL.holdings, lot.id, lot);
            creditWallet(t, listing.ownerUid, o.split.payeeCents ?? 0);
            break;
          }
          case 'bounty':
            break; // the kernel registry is updated after the transaction (below)
        }
        t.merge(COL.orders, o.id, { status: 'fulfilled', captureId: cap.captureId, receipt, updatedAtMs: at });
        fresh = true;
      });
    } catch (e) {
      if (e instanceof AlreadyExists) {
        const done = await store.get<OrderDoc>(COL.orders, o.id);
        if (done?.receipt) return done.receipt;
        return receipt;
      }
      if (e instanceof PaymentError && e.message === 'RESALE_GONE') {
        // The reservation lapsed and the shots went to someone else: give the money back.
        if (cap.captureId) await requirePayPal().refundCapture(cap.captureId, null, `gone-${o.id}`, 'Those shots sold before your payment finished. Full refund.');
        await store.tx(async (t) => t.merge(COL.orders, o.id, { status: 'refunded', captureId: cap.captureId, updatedAtMs: now() }));
        throw new PaymentError('Those shots sold before your payment finished, so you were refunded in full.', 409);
      }
      throw e;
    }
    if (fresh && o.purpose === 'bounty') await addPaidBounty(o, cap);
    return receipt;
  }

  function creditWallet(t: Tx, uid: string, cents: Cents) {
    if (cents <= 0) return;
    t.merge(COL.wallets, uid, { uid, availableCents: { $inc: cents }, lifetimeEarnedCents: { $inc: cents } });
  }

  async function addPaidBounty(o: OrderDoc, cap: Pick<CaptureResult, 'captureId'>) {
    const kernels = deps.kernels!;
    const k = await kernels.get(String(o.params.kernelId));
    if (!k) return;
    const id = `${k.id}-p${o.id.slice(4, 16)}`;
    if (k.bounties.some((b) => b.id === id)) return;
    const named = o.params.credit === 'username' && typeof o.params.displayName === 'string' && o.params.displayName.length >= 2;
    const bounty: KernelBounty = {
      id,
      amountCents: o.amountCents,
      sponsor: named ? String(o.params.displayName) : 'Anonymous',
      ...(o.params.note ? { note: String(o.params.note) } : {}),
      createdAtMs: now(),
      state: k.status === 'solved' ? 'awarded' : 'held',
      payment: { provider: 'paypal', charged: true, orderId: o.id, captureId: cap.captureId ?? undefined },
    };
    k.bounties.push(bounty);
    await kernels.put(k);
    if (k.status === 'solved') await settleSolvedKernel(k.id);
  }

  // ---------------------------------------------------------------- bounties

  /** Releases a solved kernel's paid bounties to the solver's balance (90%), once each. */
  async function settleSolvedKernel(kernelId: string): Promise<number> {
    const kernels = deps.kernels;
    if (!kernels) return 0;
    const k = await kernels.get(kernelId);
    if (!k || k.status !== 'solved' || !k.solverUid) return 0;
    let released = 0;
    for (const b of k.bounties) {
      if (b.state !== 'awarded' || b.payment?.provider !== 'paypal' || !b.payment.charged) continue;
      const { fee, net } = feeSplit(b.amountCents, PLATFORM_FEE_BPS.kernel_bounty);
      try {
        await store.tx(async (t) => {
          t.create(COL.ledger, `rel_${b.id}`, {
            id: `rel_${b.id}`,
            atMs: now(),
            kind: 'bounty_release',
            uid: k.solverUid!,
            purpose: 'bounty',
            orderId: b.payment.orderId,
            captureId: b.payment.captureId ?? null,
            grossCents: b.amountCents,
            platformCents: fee,
            providers: {},
            payeeUid: k.solverUid!,
            payeeCents: net,
            note: `Bounty released for kernel ${k.id} after its SNARK proof verified.`,
          } satisfies LedgerEntry);
          creditWallet(t, k.solverUid!, net);
        });
        released += net;
      } catch (e) {
        if (!(e instanceof AlreadyExists)) throw e;
      }
      b.state = 'released';
    }
    await kernels.put(k);
    return released;
  }

  /** A solver who solved while signed out claims the payout with their claim secret. */
  async function claimBountyPayout(uid: string, kernelId: string, claimSecret: string) {
    const kernels = deps.kernels;
    if (!kernels) throw new PaymentError('Kernels are unavailable.', 503);
    const k = await kernels.get(kernelId);
    if (!k || k.status !== 'solved') throw new PaymentError('No solved kernel with that id.', 404);
    const bySecret = Boolean(k.claimSecretHash && claimSecret && sha256(claimSecret) === k.claimSecretHash);
    if (k.solverUid && k.solverUid !== uid) throw new PaymentError('Another account already claimed this bounty.', 403);
    if (!k.solverUid) {
      if (!bySecret) throw new PaymentError('Only the solver can claim this bounty.', 403);
      k.solverUid = uid;
      await kernels.put(k);
    }
    return { releasedCents: await settleSolvedKernel(k.id) };
  }

  /** Refunds paid bounties on kernels whose deadline passed unsolved. */
  async function refundLapsedBounties(): Promise<number> {
    const kernels = deps.kernels;
    if (!kernels || !deps.paypal) return 0;
    let refunded = 0;
    const t = now();
    for (const k of await kernels.list()) {
      if (k.status === 'solved' || typeof k.deadlineMs !== 'number' || t <= k.deadlineMs) continue;
      let changed = false;
      for (const b of k.bounties) {
        if (b.state !== 'held' || !b.payment?.captureId) continue;
        try {
          const r = await deps.paypal.refundCapture(b.payment.captureId, null, `lapse-${b.id}`, 'The kernel was not solved by its deadline. Your bounty is refunded in full.');
          await store
            .tx(async (tx) =>
              tx.create(COL.ledger, `ref_${b.id}`, {
                id: `ref_${b.id}`,
                atMs: now(),
                kind: 'refund',
                uid: 'sponsor',
                purpose: 'bounty',
                orderId: b.payment.orderId,
                captureId: b.payment.captureId,
                grossCents: -b.amountCents,
                platformCents: 0,
                providers: {},
                escrowCents: -b.amountCents,
                note: `Bounty on ${k.id} lapsed unsolved.`,
              } satisfies LedgerEntry),
            )
            .catch((e) => {
              if (!(e instanceof AlreadyExists)) throw e;
            });
          b.state = 'refunded' satisfies EscrowState;
          b.payment = { ...b.payment, refundId: r.id };
          changed = true;
          refunded++;
        } catch (e) {
          log.warn(`Payments: refund for bounty ${b.id} failed: ${e instanceof Error ? e.message : e}`);
        }
      }
      if (changed) await kernels.put(k);
    }
    return refunded;
  }

  // ---------------------------------------------------------------- subscriptions

  async function getSubscription(uid: string) {
    return store.get<SubscriptionDoc>(COL.subscriptions, uid);
  }

  async function cancelSubscription(uid: string, immediately = false) {
    const sub = await getSubscription(uid);
    if (!sub || sub.status === 'canceled') throw new PaymentError('No active membership.', 404);
    await store.tx(async (t) => {
      if (immediately) {
        t.merge(COL.subscriptions, uid, { status: 'canceled', cancelAtPeriodEnd: false, updatedAtMs: now() });
        t.merge(COL.users, uid, { tier: 'free', billingCycle: 'monthly', subscriptionStatus: 'canceled', tokenBalance: 0, trialEndsAtMs: 0 });
      } else {
        t.merge(COL.subscriptions, uid, { cancelAtPeriodEnd: true, updatedAtMs: now() });
      }
    });
    return getSubscription(uid);
  }

  async function resumeSubscription(uid: string) {
    const sub = await getSubscription(uid);
    if (!sub || sub.status === 'canceled') throw new PaymentError('No membership to resume.', 404);
    await store.tx(async (t) => t.merge(COL.subscriptions, uid, { cancelAtPeriodEnd: false, updatedAtMs: now() }));
    return getSubscription(uid);
  }

  /** Downgrades (or cycle changes that cost less) apply at the next renewal; no charge now. */
  async function scheduleChange(uid: string, tier: SubscriptionTier, cycle: BillingCycle) {
    const sub = await getSubscription(uid);
    if (!sub || sub.status === 'canceled') throw new PaymentError('No active membership.', 404);
    if (!(tier in TIER_DEFINITIONS)) throw new PaymentError('Unknown plan.');
    await store.tx(async (t) => t.merge(COL.subscriptions, uid, { pendingTier: tier, pendingCycle: cycle, updatedAtMs: now() }));
    return getSubscription(uid);
  }

  async function renewDue(): Promise<{ renewed: number; failed: number; canceled: number }> {
    const out = { renewed: 0, failed: 0, canceled: 0 };
    const t = now();
    const subs = [
      ...(await store.query<SubscriptionDoc>(COL.subscriptions, [['status', 'active']])),
      ...(await store.query<SubscriptionDoc>(COL.subscriptions, [['status', 'past_due']])),
    ];
    for (const sub of subs) {
      const due = sub.status === 'active' ? sub.currentPeriodEndMs <= t : (sub.nextRetryMs ?? Infinity) <= t;
      if (!due) continue;
      if (sub.cancelAtPeriodEnd) {
        await store.tx(async (tx) => {
          tx.merge(COL.subscriptions, sub.uid, { status: 'canceled', updatedAtMs: t });
          tx.merge(COL.users, sub.uid, { tier: 'free', billingCycle: 'monthly', subscriptionStatus: 'canceled', tokenBalance: 0, trialEndsAtMs: 0 });
        });
        out.canceled++;
        continue;
      }
      const tier = sub.pendingTier ?? sub.tier;
      const cycle = sub.pendingCycle ?? sub.cycle;
      const price = planPeriodPriceCents(tier, cycle);
      const ourId = `ren_${sha256(`${sub.uid}:${sub.currentPeriodEndMs}:${sub.failedAttempts}`).slice(0, 24)}`;
      const name = `${TIER_DEFINITIONS[tier].name} plan renewal, ${cycle === 'annual' ? '12 months' : '1 month'}`;
      try {
        if (!deps.paypal) throw new PaymentError('Card payments are off.', 503);
        if (!sub.vaultId) throw new PaymentError('No saved card.', 402);
        const cap = await deps.paypal.chargeSavedCard({
          ourOrderId: ourId,
          description: name,
          lines: [{ name, amountCents: price, sku: `plan_${tier}_${cycle}` }],
          vaultId: sub.vaultId,
          previousTxnRef: sub.networkTxnRef,
        });
        if (cap.captureStatus !== 'COMPLETED' && cap.captureStatus !== 'PENDING') throw new PaymentError('Renewal declined.', 402);
        const start = Math.max(sub.currentPeriodEndMs, t - DAY);
        await store
          .tx(async (tx) => {
            tx.create(COL.ledger, `chg_${ourId}`, {
              id: `chg_${ourId}`,
              atMs: t,
              kind: 'renewal',
              uid: sub.uid,
              purpose: 'plan',
              orderId: ourId,
              captureId: cap.captureId,
              grossCents: price,
              platformCents: price,
              providers: {},
              note: name,
            } satisfies LedgerEntry);
            tx.merge(COL.subscriptions, sub.uid, {
              tier,
              cycle,
              amountCents: price,
              status: 'active',
              currentPeriodStartMs: start,
              currentPeriodEndMs: start + PERIOD_MS[cycle],
              pendingTier: null,
              pendingCycle: null,
              failedAttempts: 0,
              nextRetryMs: null,
              ...(cap.networkTxnRef ? { networkTxnRef: cap.networkTxnRef } : {}),
              updatedAtMs: t,
            });
            tx.merge(COL.users, sub.uid, { tier, billingCycle: cycle, subscriptionStatus: 'active', tokenBalance: TIER_DEFINITIONS[tier].includedMonthlyTokens });
          })
          .catch((e) => {
            if (!(e instanceof AlreadyExists)) throw e;
          });
        out.renewed++;
      } catch (e) {
        const attempts = sub.failedAttempts + 1;
        const giveUp = attempts > RETRY_DELAYS_MS.length;
        log.warn(`Payments: renewal for ${sub.uid} failed (attempt ${attempts}): ${e instanceof Error ? e.message : e}`);
        await store.tx(async (tx) => {
          tx.merge(COL.subscriptions, sub.uid, {
            status: giveUp ? 'canceled' : 'past_due',
            failedAttempts: attempts,
            nextRetryMs: giveUp ? null : t + RETRY_DELAYS_MS[attempts - 1],
            updatedAtMs: t,
          });
          if (giveUp) tx.merge(COL.users, sub.uid, { tier: 'free', billingCycle: 'monthly', subscriptionStatus: 'canceled', tokenBalance: 0, trialEndsAtMs: 0 });
        });
        if (giveUp) out.canceled++;
        else out.failed++;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- holdings and resale book

  async function holdings(uid: string) {
    return (await store.query<HoldingLot>(COL.holdings, [['uid', uid]])).sort((a, b) => a.acquiredAtMs - b.acquiredAtMs);
  }

  async function listForResale(uid: string, lotId: string, shots: number, askPer1kCents: number) {
    const n = Math.floor(shots);
    const ask = Math.round(askPer1kCents);
    if (!Number.isFinite(n) || n < 1 || n > MAX_SHOTS_PER_ORDER) throw new PaymentError('Invalid shot count.');
    if (!Number.isFinite(ask) || ask < 1 || ask > 1_000_000) throw new PaymentError('Invalid ask price.');
    const id = newId('ask');
    await store.tx(async (t) => {
      const lot = await t.get<HoldingLot>(COL.holdings, lotId);
      const open = await t.query<PaidListing>(COL.listings, [['ownerUid', uid]], 50);
      // Ownership is checked here, on the server ledger, not on the seller's device.
      if (!lot || lot.uid !== uid) throw new PaymentError('You can only list shots you own.', 403);
      if (lot.shots - lot.listedShots < n) throw new PaymentError('Not enough unlisted shots in that lot.', 409);
      if (open.length >= 20) throw new PaymentError('You already have 20 open listings.', 429);
      t.merge(COL.holdings, lot.id, { listedShots: lot.listedShots + n });
      t.create(COL.listings, id, {
        id,
        ownerUid: uid,
        sellerTag: sellerTagFor(uid),
        lotId: lot.id,
        systemId: lot.systemId,
        shots: n,
        askPer1kCents: ask,
        createdAtMs: now(),
        reserved: {},
      } satisfies PaidListing);
    });
    return store.get<PaidListing>(COL.listings, id);
  }

  async function cancelListing(uid: string, listingId: string) {
    await store.tx(async (t) => {
      const l = await t.get<PaidListing>(COL.listings, listingId);
      if (!l) return;
      if (l.ownerUid !== uid) throw new PaymentError('Not your listing.', 403);
      const at = now();
      if (Object.values(l.reserved ?? {}).some((r) => r.untilMs > at)) throw new PaymentError('A buyer is paying for this listing right now. Try again in a few minutes.', 409);
      const lot = await t.get<HoldingLot>(COL.holdings, l.lotId);
      if (lot) t.merge(COL.holdings, lot.id, { listedShots: Math.max(0, lot.listedShots - l.shots) });
      t.delete(COL.listings, l.id);
    });
  }

  async function listingsFor(systemId: string) {
    const at = now();
    return (await store.query<PaidListing>(COL.listings, [['systemId', systemId]], 200)).map((l) => ({
      ...l,
      shots: l.shots - Object.values(l.reserved ?? {}).filter((r) => r.untilMs > at).reduce((a, r) => a + r.shots, 0),
    }));
  }

  async function myListings(uid: string) {
    return (await store.query<PaidListing>(COL.listings, [['ownerUid', uid]], 50)).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  /** The Shot Orchestrator spends owned shots FIFO before billing tokens. */
  async function consumeShots(uid: string, systemId: string, shots: number) {
    const want = Math.max(0, Math.floor(shots));
    let used = 0;
    await store.tx(async (t) => {
      const lots = (await t.query<HoldingLot>(COL.holdings, [['uid', uid]])).filter((l) => l.systemId === systemId).sort((a, b) => a.acquiredAtMs - b.acquiredAtMs);
      used = 0;
      for (const lot of lots) {
        const free = lot.shots - lot.listedShots;
        const take = Math.min(free, want - used);
        if (take <= 0) continue;
        used += take;
        if (lot.shots - take <= 0) t.delete(COL.holdings, lot.id);
        else t.merge(COL.holdings, lot.id, { shots: lot.shots - take });
        if (used >= want) break;
      }
    });
    return { usedShots: used, unfundedShots: want - used };
  }

  // ---------------------------------------------------------------- wallet and payouts

  async function wallet(uid: string) {
    const w = await store.get<WalletDoc>(COL.wallets, uid);
    const acct = await store.get<{ email: string }>(COL.payoutAccounts, uid);
    const payouts = (await store.query<PayoutDoc>(COL.payouts, [['uid', uid]], 50)).sort((a, b) => b.createdAtMs - a.createdAtMs);
    return {
      availableCents: w?.availableCents ?? 0,
      lifetimeEarnedCents: w?.lifetimeEarnedCents ?? 0,
      lifetimePaidOutCents: w?.lifetimePaidOutCents ?? 0,
      payoutEmail: acct?.email ?? null,
      payouts,
    };
  }

  async function setPayoutAccount(uid: string, email: unknown) {
    const e = cleanEmail(email);
    if (!e) throw new PaymentError('Enter the email address of your PayPal or Venmo account.');
    await store.tx(async (t) => t.set(COL.payoutAccounts, uid, { uid, email: e, updatedAtMs: now() }));
    return { payoutEmail: e };
  }

  async function requestPayout(uid: string, amountCents?: number) {
    const paypal = requirePayPal();
    const id = newId('po');
    let doc: PayoutDoc | null = null;
    await store.tx(async (t) => {
      const w = await t.get<WalletDoc>(COL.wallets, uid);
      const acct = await t.get<{ email: string }>(COL.payoutAccounts, uid);
      if (!acct?.email) throw new PaymentError('Add a PayPal or Venmo email for payouts first.');
      const avail = w?.availableCents ?? 0;
      const amt = amountCents === undefined ? avail : Math.round(amountCents);
      if (!Number.isFinite(amt) || amt < MIN_PAYOUT_CENTS) throw new PaymentError('The minimum payout is $1.00.');
      if (amt > avail) throw new PaymentError('That is more than your available balance.', 409);
      const at = now();
      doc = { id, uid, amountCents: amt, receiverEmail: acct.email, status: 'pending', paypalBatchId: null, createdAtMs: at, updatedAtMs: at };
      t.merge(COL.wallets, uid, { availableCents: { $inc: -amt }, lifetimePaidOutCents: { $inc: amt } });
      t.create(COL.payouts, id, doc);
      t.create(COL.ledger, `po_${id}`, {
        id: `po_${id}`,
        atMs: at,
        kind: 'payout',
        uid,
        grossCents: amt,
        platformCents: 0,
        providers: {},
        payeeUid: uid,
        payeeCents: amt,
      } satisfies LedgerEntry);
    });
    const p = doc as unknown as PayoutDoc;
    try {
      const r = await paypal.createPayout(id, [{ receiverEmail: p.receiverEmail, amountCents: p.amountCents, note: 'WorkBenchQ earnings payout', itemId: id }], 'You have a payout from WorkBenchQ');
      await store.tx(async (t) => t.merge(COL.payouts, id, { paypalBatchId: r.batchId, updatedAtMs: now() }));
      return { ...p, paypalBatchId: r.batchId };
    } catch (e) {
      await reversePayout(id, e instanceof Error ? e.message : String(e));
      throw e instanceof PayPalError ? new PaymentError('PayPal could not send this payout. Your balance was restored.', 502) : e;
    }
  }

  async function reversePayout(id: string, error: string) {
    await store
      .tx(async (t) => {
        const p = await t.get<PayoutDoc>(COL.payouts, id);
        if (!p || p.status === 'failed') return;
        t.create(COL.ledger, `porev_${id}`, {
          id: `porev_${id}`,
          atMs: now(),
          kind: 'payout_reversal',
          uid: p.uid,
          grossCents: -p.amountCents,
          platformCents: 0,
          providers: {},
          payeeUid: p.uid,
          payeeCents: -p.amountCents,
          note: error.slice(0, 200),
        } satisfies LedgerEntry);
        t.merge(COL.wallets, p.uid, { availableCents: { $inc: p.amountCents }, lifetimePaidOutCents: { $inc: -p.amountCents } });
        t.merge(COL.payouts, id, { status: 'failed', error: error.slice(0, 200), updatedAtMs: now() });
      })
      .catch((e) => {
        if (!(e instanceof AlreadyExists)) throw e;
      });
  }

  // ---------------------------------------------------------------- webhooks

  /** Handles a verified PayPal event exactly once. */
  async function handleEvent(evt: { id?: string; event_type?: string; resource?: Record<string, any> }) {
    const id = String(evt.id ?? '');
    const type = String(evt.event_type ?? '');
    if (!id || !type) throw new PaymentError('Malformed event.');
    // Recorded only after handling succeeds, so a failed attempt is retried by PayPal. Every
    // handler below is idempotent on its own, so a concurrent double delivery is harmless.
    if (await store.get(COL.events, id)) return { duplicate: true };
    const r = evt.resource ?? {};
    switch (type) {
      case 'PAYMENT.CAPTURE.COMPLETED': {
        // The browser may have closed before it called capture: finish the order here.
        const ourId = String(r.custom_id ?? r.invoice_id ?? '');
        const o = ourId ? await store.get<OrderDoc>(COL.orders, ourId) : null;
        if (o && o.status !== 'fulfilled' && o.status !== 'refunded') {
          await settleCapture(o, {
            orderId: o.paypalOrderId ?? '',
            status: 'COMPLETED',
            captureId: String(r.id),
            captureStatus: 'COMPLETED',
            amountCents: Math.round(Number(r.amount?.value) * 100),
            customId: ourId,
            vaultId: null,
            vaultCustomerId: null,
            cardBrand: null,
            cardLast4: null,
            networkTxnRef: null,
          }).catch((e) => log.warn(`Payments: webhook capture for ${ourId}: ${e instanceof Error ? e.message : e}`));
        }
        break;
      }
      case 'PAYMENT.CAPTURE.DENIED':
      case 'PAYMENT.CAPTURE.DECLINED': {
        const ourId = String(r.custom_id ?? '');
        if (ourId) await failOrder(ourId, 'Payment denied');
        break;
      }
      case 'PAYMENT.CAPTURE.REFUNDED':
      case 'PAYMENT.CAPTURE.REVERSED': {
        // Refunds we started are booked where we start them; this catches dashboard refunds and chargebacks.
        const captureId = String(r.id ?? '');
        const orders = captureId ? await store.query<OrderDoc>(COL.orders, [['captureId', captureId]], 1) : [];
        const o = orders[0];
        if (o) {
          await store
            .tx(async (t) => {
              t.create(COL.ledger, `ref_${captureId}`, {
                id: `ref_${captureId}`,
                atMs: now(),
                kind: 'refund',
                uid: o.uid,
                purpose: o.purpose,
                orderId: o.id,
                captureId,
                grossCents: -o.amountCents,
                platformCents: -o.split.platformCents,
                providers: Object.fromEntries(Object.entries(o.split.providers).map(([k, v]) => [k, -v])),
                note: type === 'PAYMENT.CAPTURE.REVERSED' ? 'Chargeback' : 'Refunded in PayPal',
              } satisfies LedgerEntry);
              t.merge(COL.orders, o.id, { status: 'refunded', updatedAtMs: now() });
              if (o.purpose === 'plan') {
                t.merge(COL.subscriptions, o.uid, { status: 'canceled', updatedAtMs: now() });
                t.merge(COL.users, o.uid, { tier: 'free', billingCycle: 'monthly', subscriptionStatus: 'canceled', tokenBalance: 0 });
              }
            })
            .catch((e) => {
              if (!(e instanceof AlreadyExists)) throw e;
            });
        }
        break;
      }
      case 'VAULT.PAYMENT-TOKEN.CREATED': {
        // Card saved after the capture returned (vault status APPROVED): attach it for renewals.
        const customerId = String(r.customer?.id ?? '');
        const vaultId = String(r.id ?? '');
        if (customerId && vaultId) {
          const subs = await store.query<SubscriptionDoc>(COL.subscriptions, [['customerId', customerId]], 1);
          if (subs[0] && !subs[0].vaultId) await store.tx(async (t) => t.merge(COL.subscriptions, subs[0].uid, { vaultId, updatedAtMs: now() }));
        }
        break;
      }
      case 'PAYMENT.PAYOUTS-ITEM.SUCCEEDED': {
        const pid = String(r.payout_item?.sender_item_id ?? r.sender_item_id ?? '');
        if (pid) await store.tx(async (t) => t.merge(COL.payouts, pid, { status: 'paid', updatedAtMs: now() }));
        break;
      }
      case 'PAYMENT.PAYOUTS-ITEM.FAILED':
      case 'PAYMENT.PAYOUTS-ITEM.RETURNED':
      case 'PAYMENT.PAYOUTS-ITEM.BLOCKED':
      case 'PAYMENT.PAYOUTS-ITEM.DENIED':
      case 'PAYMENT.PAYOUTS-ITEM.REFUNDED':
      case 'PAYMENT.PAYOUTS-ITEM.CANCELED': {
        const pid = String(r.payout_item?.sender_item_id ?? r.sender_item_id ?? '');
        if (pid) await reversePayout(pid, `PayPal: ${type.split('.').pop()?.toLowerCase()}`);
        break;
      }
      default:
        break;
    }
    await store.tx(async (t) => t.set(COL.events, id, { id, type, receivedAtMs: now() }));
    return { duplicate: false };
  }

  // ---------------------------------------------------------------- housekeeping

  async function expireStaleOrders() {
    const cutoff = now() - ORDER_TTL_MS;
    const stale = (await store.query<OrderDoc>(COL.orders, [['status', 'created']], 500)).filter((o) => o.createdAtMs < cutoff);
    for (const o of stale) await failOrder(o.id, 'expired');
    return stale.length;
  }

  /** Renewals, lapsed-bounty refunds, solved-bounty releases and stale checkouts. Safe to run often. */
  async function sweep() {
    const expired = await expireStaleOrders();
    const subs = await renewDue();
    const refunds = await refundLapsedBounties();
    let releases = 0;
    if (deps.kernels) {
      for (const k of await deps.kernels.list()) {
        if (k.status === 'solved' && k.solverUid && k.bounties.some((b) => b.state === 'awarded' && b.payment?.charged)) {
          releases += (await settleSolvedKernel(k.id)) > 0 ? 1 : 0;
        }
      }
    }
    return { expired, ...subs, refunds, releases };
  }

  /** Admin view: what the platform earned and what it owes, from the ledger. */
  async function summary() {
    const all = await store.query<LedgerEntry>(COL.ledger, [], 10_000);
    const out = {
      entries: all.length,
      grossCents: 0,
      platformRevenueCents: 0,
      byPurpose: {} as Record<string, { grossCents: number; platformCents: number }>,
      providerPayables: {} as Record<string, number>,
      escrowHeldCents: 0,
      userBalancesCents: 0,
    };
    for (const e of all) {
      if (e.kind === 'charge' || e.kind === 'renewal' || e.kind === 'refund') out.grossCents += e.grossCents;
      out.platformRevenueCents += e.platformCents;
      if (e.purpose) {
        const p = (out.byPurpose[e.purpose] ??= { grossCents: 0, platformCents: 0 });
        if (e.kind !== 'bounty_release') p.grossCents += e.grossCents;
        p.platformCents += e.platformCents;
      }
      for (const [k, v] of Object.entries(e.providers ?? {})) out.providerPayables[k] = (out.providerPayables[k] ?? 0) + v;
      if (e.escrowCents) out.escrowHeldCents += e.escrowCents;
      if (e.kind === 'bounty_release') out.escrowHeldCents -= e.grossCents;
    }
    for (const w of await store.query<WalletDoc>(COL.wallets, [], 10_000)) out.userBalancesCents += w.availableCents ?? 0;
    return out;
  }

  return {
    enabled: () => Boolean(deps.paypal),
    createOrder,
    captureOrder,
    getOrder: async (uid: string, id: string) => {
      const o = await store.get<OrderDoc>(COL.orders, id);
      return o && o.uid === uid ? o : null;
    },
    receipts: async (uid: string) =>
      (await store.query<OrderDoc>(COL.orders, [['uid', uid], ['status', 'fulfilled']], 100))
        .map((o) => o.receipt!)
        .filter(Boolean)
        .sort((a, b) => b.atMs - a.atMs),
    getSubscription,
    cancelSubscription,
    resumeSubscription,
    scheduleChange,
    renewDue,
    holdings,
    listForResale,
    cancelListing,
    listingsFor,
    myListings,
    consumeShots,
    wallet,
    setPayoutAccount,
    requestPayout,
    claimBountyPayout,
    settleSolvedKernel,
    refundLapsedBounties,
    handleEvent,
    sweep,
    summary,
  };
}

export type PaymentsService = ReturnType<typeof createPaymentsService>;
export type { StoredKernel };
