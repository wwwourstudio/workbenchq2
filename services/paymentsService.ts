/**
 * Browser side of WorkBenchQ payments (server: server/payments/*).
 *
 * The server prices every purchase; the browser only says what is being bought. Card numbers go
 * straight from PayPal's hosted fields to PayPal: they never touch WorkBenchQ's page or server.
 */
import { buildApiHeaders } from '../lib/authHeaders';
import type { Cents } from '../engine/paymentsCore';

export type PaymentPurpose = 'plan' | 'token_pack' | 'qpu_spot' | 'qpu_resale' | 'bounty';

export interface PaymentsConfig {
  enabled: boolean;
  processor: 'PayPal';
  mode: 'sandbox' | 'live' | 'preview';
  clientId: string | null;
  sdkUrl: string | null;
  fees: Record<string, number>;
}

export interface PaidReceipt {
  id: string;
  orderId: string;
  purpose: PaymentPurpose;
  title: string;
  lines: { name: string; amountCents: Cents }[];
  amountCents: Cents;
  feeCents: Cents;
  feeLabel: string;
  card: { brand: string | null; last4: string | null } | null;
  processor: 'PayPal';
  captureId: string | null;
  statementDescriptor: string;
  atMs: number;
}

export interface CreatedOrder {
  orderId: string;
  paypalOrderId: string;
  amountCents: Cents;
  lines: { name: string; amountCents: Cents }[];
  split: { platformCents: Cents; providerCents: Cents; providers: Record<string, Cents>; payeeCents: Cents; escrowCents: Cents };
}

export class PaymentsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: await buildApiHeaders(), body: body === undefined ? undefined : JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
  if (!res.ok || data.ok === false) throw new PaymentsApiError(data.error || 'The payment could not be completed. You were not charged.', res.status);
  return data;
}

let configPromise: Promise<PaymentsConfig> | null = null;

/** Cached for the page's lifetime. Preview mode when the server has no PayPal credentials. */
export function getPaymentsConfig(): Promise<PaymentsConfig> {
  configPromise ??= fetch('/api/payments/config')
    .then((r) => (r.ok ? (r.json() as Promise<PaymentsConfig>) : null))
    .then((c) => c ?? ({ enabled: false, processor: 'PayPal', mode: 'preview', clientId: null, sdkUrl: null, fees: {} } as PaymentsConfig))
    .catch(() => {
      configPromise = null;
      return { enabled: false, processor: 'PayPal', mode: 'preview', clientId: null, sdkUrl: null, fees: {} } as PaymentsConfig;
    });
  return configPromise;
}

export const createOrder = (purpose: PaymentPurpose, params: Record<string, unknown>) =>
  call<CreatedOrder>('POST', '/api/payments/orders', { purpose, params });

export const captureOrder = (orderId: string) =>
  call<{ status: 'fulfilled' | 'pending'; receipt: PaidReceipt | null }>('POST', `/api/payments/orders/${encodeURIComponent(orderId)}/capture`, {});

export const getOrderStatus = (orderId: string) =>
  call<{ status: string; receipt: PaidReceipt | null }>('GET', `/api/payments/orders/${encodeURIComponent(orderId)}`);

export const listReceipts = () => call<{ receipts: PaidReceipt[] }>('GET', '/api/payments/receipts').then((d) => d.receipts);

export interface MembershipInfo {
  tier: string;
  cycle: 'monthly' | 'annual';
  status: 'active' | 'past_due' | 'canceled';
  amountCents: Cents;
  currentPeriodEndMs: number;
  cancelAtPeriodEnd: boolean;
  pendingTier: string | null;
  card: { brand: string | null; last4: string | null } | null;
}
export const getMembership = () => call<{ subscription: MembershipInfo | null }>('GET', '/api/payments/subscription').then((d) => d.subscription);
export const cancelMembership = (immediately = false) =>
  call<{ subscription: MembershipInfo | null }>('POST', '/api/payments/subscription/cancel', { immediately }).then((d) => d.subscription);
export const resumeMembership = () => call<{ subscription: MembershipInfo | null }>('POST', '/api/payments/subscription/resume', {}).then((d) => d.subscription);
export const changeMembership = (tier: string, cycle: 'monthly' | 'annual') =>
  call<{ subscription: MembershipInfo | null }>('POST', '/api/payments/subscription/change', { tier, cycle }).then((d) => d.subscription);

export interface WalletInfo {
  availableCents: Cents;
  lifetimeEarnedCents: Cents;
  lifetimePaidOutCents: Cents;
  payoutEmail: string | null;
  payouts: { id: string; amountCents: Cents; status: 'pending' | 'paid' | 'failed'; createdAtMs: number; receiverEmail: string }[];
}
export const getWallet = () => call<WalletInfo>('GET', '/api/payments/wallet');
export const setPayoutEmail = (email: string) => call<{ payoutEmail: string }>('POST', '/api/payments/payout-account', { email });
export const requestPayout = (amountCents?: number) => call<{ payout: WalletInfo['payouts'][number] }>('POST', '/api/payments/payouts', { amountCents });
export const claimBountyPayout = (kernelId: string, claimSecret: string) =>
  call<{ releasedCents: Cents }>('POST', `/api/payments/bounties/${encodeURIComponent(kernelId)}/claim-payout`, { claimSecret });

export interface ServerLot {
  id: string;
  systemId: string;
  shots: number;
  listedShots: number;
  costPer1kCents: Cents;
  source: 'spot' | 'resale' | 'bounty_award';
  acquiredAtMs: number;
}
export const getHoldings = () => call<{ lots: ServerLot[] }>('GET', '/api/payments/holdings').then((d) => d.lots);
export const listShotsForResale = (lotId: string, shots: number, askPer1kCents: number) =>
  call<{ listing: { id: string } }>('POST', '/api/payments/listings', { lotId, shots, askPer1kCents });
export const getMyResaleListings = () =>
  call<{ listings: Array<{ id: string; lotId: string; systemId: string; shots: number; askPer1kCents: Cents; sellerTag: string; createdAtMs: number; seller: 'you' }> }>(
    'GET',
    '/api/payments/listings/mine',
  ).then((d) => d.listings);
export const cancelResaleListing = (id: string) => call('DELETE', `/api/payments/listings/${encodeURIComponent(id)}`);
export const consumeHeldShots = (systemId: string, shots: number) =>
  call<{ usedShots: number; unfundedShots: number }>('POST', '/api/payments/holdings/consume', { systemId, shots });
