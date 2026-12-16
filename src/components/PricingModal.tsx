import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Check, Lock, X } from 'lucide-react';
import {
  BillingCycle,
  PaygTokenPack,
  SubscriptionTier,
  UserProfileDoc,
} from '../types/workbench';
import {
  formatTokenCount,
  getTierPrice,
  getTotalAvailableTokens,
  getTrialDaysRemaining,
  hasActiveMembership,
  PAYG_TOKEN_PACKS,
  TIER_DEFINITIONS,
  TOKEN_FEE_SCHEDULE,
} from '../config/tiers';
import {
  FeeBreakdown,
  money,
  PaymentMethod,
  ReceiptDialog,
  receiptNumber,
  SecureNote,
  TestModeBadge,
  type LineItem,
  type ReceiptData,
} from './payments/PaymentUi.tsx';
import { CardCheckout, usePaymentsConfig } from './payments/PayPalCardFields.tsx';
import type { PaidReceipt } from '../services/paymentsService.ts';
import { MobileAccordion } from './mobile/MobilePrimitives';

type CheckoutItem =
  | { kind: 'plan'; tier: SubscriptionTier; cycle: BillingCycle }
  | { kind: 'pack'; pack: PaygTokenPack };

const DAY_MS = 86_400_000;

interface CompactTierDisplay {
  audience: string;
  badge: string;
  specs: Array<{ label: string; value: string }>;
}

const COMPACT_TIER_COPY: Record<SubscriptionTier, CompactTierDisplay> = {
  free: {
    audience: 'Live 2-QPU mesh & 6Q compiler',
    badge: '7d free trial',
    specs: [
      { label: 'Monthly pool', value: '25k tok · $9.38 API' },
      { label: 'Mesh & Qubits', value: '2 Live QPUs · 6Q QASM' },
      { label: 'Pay-As-You-Go', value: 'Unlocked · 75% QPU' },
    ],
  },
  pro: {
    audience: 'AI Mesh Architect, WebGPU & exports',
    badge: 'Popular',
    specs: [
      { label: 'Monthly pool', value: '250k tok · $75 API' },
      { label: 'Mesh & Qubits', value: '5 Live + Roadmap · 10Q' },
      { label: 'Engine & Export', value: 'WebGPU 512t · Rust/Lean' },
    ],
  },
  lab: {
    audience: '12-QPU cluster, 10k solver & distiller',
    badge: 'Full scale',
    specs: [
      { label: 'Monthly pool', value: '2M tok · $525 API' },
      { label: 'Mesh & Qubits', value: '12 Cluster QPUs · 10k' },
      { label: 'Verification', value: '200k MC · Q15 Distiller' },
    ],
  },
};

const COMPACT_FEE_ITEMS = [
  { label: 'AI Chat · Fast', tokens: TOKEN_FEE_SCHEDULE.chat_low.tokens },
  { label: 'QPU Dispatch', tokens: TOKEN_FEE_SCHEDULE.qpu_dispatch.tokens },
  { label: 'AI Chat · Balanced', tokens: TOKEN_FEE_SCHEDULE.chat_medium.tokens },
  { label: 'Online Mesh Sync', tokens: TOKEN_FEE_SCHEDULE.mesh_sync.tokens },
  { label: 'AI Chat · Deep', tokens: TOKEN_FEE_SCHEDULE.chat_high.tokens },
  { label: 'MWPM Stress Audit', tokens: TOKEN_FEE_SCHEDULE.stress_audit.tokens },
  { label: 'Deep Research', tokens: TOKEN_FEE_SCHEDULE.research_launch.tokens },
  { label: 'Q15 Auto-Distiller', tokens: TOKEN_FEE_SCHEDULE.auto_distill.tokens },
] as const;

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function compactTokenShort(tokens: number): string {
  if (tokens >= 1_000_000) return `${tokens / 1_000_000}M`;
  if (tokens >= 1_000) return `${tokens / 1_000}k`;
  return String(tokens);
}

/** Everything the checkout sheet and its receipt show, computed once from the item. */
function quoteFor(item: CheckoutItem, opts: { trialEligible: boolean }) {
  const now = Date.now();
  if (item.kind === 'pack') {
    const cents = Math.round(item.pack.priceUsd * 100);
    const items: LineItem[] = [
      { label: `+${formatTokenCount(item.pack.tokens)} tokens`, detail: item.pack.ratePer1kUsd, cents },
    ];
    return {
      title: `${formatTokenCount(item.pack.tokens)} token top-up`,
      items,
      dueCents: cents,
      cta: `Pay ${money(cents)}`,
      terms: ['One-time charge, no renewal', 'Tokens never expire', 'Receipt for every charge'],
      renewal: null as string | null,
    };
  }
  const def = TIER_DEFINITIONS[item.tier];
  const perMonth = getTierPrice(item.tier, item.cycle);
  const periodCents = Math.round(perMonth * 100) * (item.cycle === 'annual' ? 12 : 1);
  const trial = opts.trialEligible && def.trialDays > 0;
  const renewAt = trial
    ? now + def.trialDays * DAY_MS
    : now + (item.cycle === 'annual' ? 365 : 30) * DAY_MS;
  const items: LineItem[] = [
    {
      label: `${def.name} membership`,
      detail: item.cycle === 'annual' ? `$${perMonth}/mo × 12` : 'billed monthly',
      cents: periodCents,
    },
  ];
  if (item.cycle === 'annual') {
    const monthlyCents = Math.round(def.monthlyPriceUsd * 100) * 12;
    if (monthlyCents > periodCents) {
      items.push({ label: 'Annual saving vs monthly', cents: periodCents - monthlyCents, info: true });
    }
  }
  if (trial) items.push({ label: `${def.trialDays}-day free trial`, cents: -periodCents });
  const dueCents = trial ? 0 : periodCents;
  return {
    title: `${def.name} · ${item.cycle === 'annual' ? 'annual' : 'monthly'}`,
    items,
    dueCents,
    cta: trial ? 'Start free trial' : `Pay ${money(dueCents)}`,
    terms: ['Cancel anytime', 'Plan changes are prorated', 'Receipt for every charge'],
    renewal: `${trial ? 'First charge' : 'Renews'} ${fmtDate(renewAt)} at ${money(periodCents)}${
      item.cycle === 'annual' ? '/yr' : '/mo'
    } unless you cancel.`,
  };
}

const CheckoutSheet: React.FC<{
  item: CheckoutItem;
  trialEligible: boolean;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onBack: () => void;
  /** QPUs a token pack funds (their companies get 75%). */
  paygSystemIds?: string[];
  onPaid?: (receipt: PaidReceipt) => void;
}> = ({ item, trialEligible, busy: parentBusy, error, onConfirm, onBack, paygSystemIds, onPaid }) => {
  const q = quoteFor(item, { trialEligible });
  const cfg = usePaymentsConfig();
  const [cardBusy, setCardBusy] = useState(false);
  const busy = parentBusy || cardBusy;
  // Real card checkout when PayPal is on and something is due today (free trials need no card).
  const byCard = Boolean(cfg?.enabled && q.dueCents > 0 && onPaid);
  const live = cfg?.mode === 'live';
  return createPortal(
    <div
      className="wb-lightbox-backdrop fixed inset-0 z-[60] flex items-end justify-center p-0 sm:items-center sm:p-4"
      onClick={(e) => {
        e.stopPropagation();
        if (!busy) onBack();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Checkout"
        className="wb-lightbox-surface w-full max-w-sm rounded-t-2xl border p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-xl sm:pb-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wide text-[#8E98B0]">Order summary</p>
            <h3 className="mt-0.5 text-sm font-semibold text-white">{q.title}</h3>
          </div>
          {!live && <TestModeBadge />}
        </div>

        <FeeBreakdown className="mt-3" items={q.items} totalLabel="Due today" totalCents={q.dueCents} />
        {q.renewal && <p className="mt-2 font-mono text-[10px] text-[#9BA5BD]">{q.renewal}</p>}

        <p className="mt-3 mb-1 font-mono text-[10px] uppercase tracking-wide text-[#8E98B0]">Payment method</p>
        {byCard ? (
          <CardCheckout
            purpose={item.kind === 'plan' ? 'plan' : 'token_pack'}
            params={
              item.kind === 'plan'
                ? { tier: item.tier, cycle: item.cycle }
                : { packId: item.pack.id, selectedSystemIds: paygSystemIds ?? [] }
            }
            amountCents={q.dueCents}
            ctaLabel={q.cta}
            savesCard={item.kind === 'plan'}
            onBusyChange={setCardBusy}
            onPaid={(r) => onPaid?.(r)}
          />
        ) : (
          <PaymentMethod dueCents={q.dueCents} compact />
        )}

        <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-[#9BA5BD]">
          {q.terms.map((t) => (
            <li key={t} className="inline-flex items-center gap-1">
              <Check className="h-3 w-3 text-[#ff6e30]" /> {t}
            </li>
          ))}
        </ul>

        {error && (
          <p role="alert" className="mt-3 rounded border border-rose-400/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200">
            {error}
          </p>
        )}

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onBack}
            className={`rounded-lg border border-white/[0.14] px-3 py-2 text-xs text-[#C8CDD9] transition-colors hover:border-[#ff4d00]/60 hover:text-white disabled:opacity-50 ${byCard ? 'flex-1' : ''}`}
          >
            Back
          </button>
          {!byCard && (
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="wb-orange-cta inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-60"
            >
              <Lock className="h-3.5 w-3.5" />
              {busy ? 'Processing…' : q.cta}
            </button>
          )}
        </div>
        {!byCard && (
          <SecureNote className="mt-2.5">
            {cfg?.enabled ? 'No card needed today. You will be asked for one when the trial ends.' : undefined}
          </SecureNote>
        )}
      </div>
    </div>,
    document.body,
  );
};

interface PricingModalProps {
  open: boolean;
  onClose: () => void;
  userProfile: UserProfileDoc | null;
  currentTier: SubscriptionTier;
  currentCycle: BillingCycle;
  isSignedIn: boolean;
  onRequireAuth: () => void;
  onSelectPlan: (tier: SubscriptionTier, cycle: BillingCycle) => Promise<void>;
  onCancelMembership?: () => Promise<void>;
  onBuyPaygTokens?: (pack: PaygTokenPack) => Promise<void>;
  isSandboxBilling?: boolean;
  /** QPUs a token pack funds when paid by card. */
  paygSystemIds?: string[];
  /** A real card payment finished: refresh the profile from the server. */
  onPaymentComplete?: (receipt: PaidReceipt) => void;
}

export const PricingModal: React.FC<PricingModalProps> = ({
  open,
  onClose,
  userProfile,
  currentTier,
  currentCycle,
  isSignedIn,
  onRequireAuth,
  onSelectPlan,
  onCancelMembership,
  onBuyPaygTokens,
  isSandboxBilling: isSandboxBillingProp = true,
  paygSystemIds,
  onPaymentComplete,
}) => {
  const paymentsCfg = usePaymentsConfig();
  // With PayPal on, plans and packs are real purchases: no "preview" notes.
  const isSandboxBilling = isSandboxBillingProp && !paymentsCfg?.enabled;
  const [cycle, setCycle] = useState<BillingCycle>(currentCycle);
  const [savingTier, setSavingTier] = useState<SubscriptionTier | null>(null);
  const [buyingPackId, setBuyingPackId] = useState<string | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [checkout, setCheckout] = useState<CheckoutItem | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const checkoutOpenRef = useRef(false);
  checkoutOpenRef.current = checkout !== null;
  const checkoutBusyRef = useRef(false);

  useEffect(() => {
    setCycle(currentCycle);
  }, [currentCycle]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (checkoutOpenRef.current) {
        if (!checkoutBusyRef.current) setCheckout(null);
        return;
      }
      onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const tiers: SubscriptionTier[] = ['free', 'pro', 'lab'];
  const memberActive = isSignedIn && hasActiveMembership(userProfile);
  const trialDaysLeft = getTrialDaysRemaining(userProfile);
  const totalTokens = getTotalAvailableTokens(userProfile);

  const trialEligible = !userProfile?.trialEndsAtMs;
  checkoutBusyRef.current = savingTier !== null || buyingPackId !== null;

  const handleChoose = (tier: SubscriptionTier) => {
    if (!isSignedIn) {
      onClose();
      onRequireAuth();
      return;
    }
    setCheckoutError(null);
    setCheckout({ kind: 'plan', tier, cycle });
  };

  const confirmCheckout = async () => {
    if (!checkout) return;
    const item = checkout;
    const q = quoteFor(item, { trialEligible });
    setCheckoutError(null);
    try {
      if (item.kind === 'plan') {
        setSavingTier(item.tier);
        await onSelectPlan(item.tier, item.cycle);
      } else {
        if (!onBuyPaygTokens) return;
        setBuyingPackId(item.pack.id);
        await onBuyPaygTokens(item.pack);
      }
      const at = Date.now();
      setCheckout(null);
      setReceipt({
        number: receiptNumber(`${item.kind}:${item.kind === 'plan' ? item.tier + item.cycle : item.pack.id}:${at}`),
        title: q.title,
        atMs: at,
        status: 'paid',
        counterparty: 'WorkBenchQ',
        items: q.items,
        totalLabel: q.dueCents === 0 ? 'Charged today' : 'Paid',
        totalCents: q.dueCents,
        footnote: q.renewal ?? 'Tokens were added to your balance and never expire.',
      });
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Payment could not be completed. Nothing was charged.');
    } finally {
      setSavingTier(null);
      setBuyingPackId(null);
    }
  };

  const handleBuyPack = (pack: PaygTokenPack) => {
    if (!isSignedIn) {
      onClose();
      onRequireAuth();
      return;
    }
    if (!memberActive || !onBuyPaygTokens) return;
    setCheckoutError(null);
    setCheckout({ kind: 'pack', pack });
  };

  const handleCancel = async () => {
    if (!onCancelMembership) return;
    setCanceling(true);
    try {
      await onCancelMembership();
    } finally {
      setCanceling(false);
    }
  };

  return (
    <div
      className="wb-lightbox-backdrop fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="wb-lightbox-surface relative max-h-[94dvh] w-full max-w-5xl overflow-y-auto md:overflow-visible rounded-t-2xl border p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-5"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="WorkBenchQ Membership Plans and Token Metering"
      >
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
          <div className="wb-pricing-blur-a" />
          <div className="wb-pricing-blur-b" />
        </div>

        <div className="relative z-10">
          {/* Compact Single-Row Header */}
          <div className="sticky top-0 z-20 -mx-4 -mt-4 mb-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.08] bg-[#0E1426]/92 px-4 pt-3.5 pb-2.5 backdrop-blur-md sm:static sm:m-0 sm:mb-3.5 sm:bg-transparent sm:p-0 sm:pb-3">
            <div className="min-w-0 flex-1 pr-2">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h2 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-white">
                  WorkBenchQ Memberships &amp; Token Metering
                </h2>
                {isSandboxBilling && (
                  <span className="font-mono text-[10.5px] text-[#9BA5BD]">
                    · Preview mode (no charges)
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-[#9BA5BD]">
                Metered AI research, QPU circuit dispatch &amp; QEC audits.
                {isSignedIn && userProfile && (
                  <span className="ml-1.5 font-mono text-[#ff7a3d] tabular-nums">
                    · Balance: {formatTokenCount(totalTokens)} tok
                    {trialDaysLeft > 0 ? ` (${trialDaysLeft}d trial)` : ''}
                  </span>
                )}
              </p>
            </div>

            <div className="flex w-full sm:w-auto items-center justify-between sm:justify-end gap-2">
              <div
                className="flex items-center rounded-lg border border-white/[0.1] bg-[#090D19]/85 p-0.5 text-xs"
                role="group"
                aria-label="Billing cycle"
              >
                <button
                  type="button"
                  onClick={() => setCycle('monthly')}
                  className={`min-h-[34px] sm:min-h-0 rounded-md px-3 py-1 font-medium whitespace-nowrap transition-all ${
                    cycle === 'monthly'
                      ? 'wb-orange-cta text-white'
                      : 'text-[#9BA5BD] hover:text-white'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setCycle('annual')}
                  className={`min-h-[34px] sm:min-h-0 rounded-md px-3 py-1 font-medium whitespace-nowrap transition-all ${
                    cycle === 'annual'
                      ? 'wb-orange-cta text-white'
                      : 'text-[#9BA5BD] hover:text-white'
                  }`}
                >
                  Annual · -18%
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[#9BA5BD] transition-colors hover:border-[#ff4d00]/50 hover:text-white"
                aria-label="Close pricing modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 3 Glassmorphic Membership Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {tiers.map((tierId) => {
              const def = TIER_DEFINITIONS[tierId];
              const copy = COMPACT_TIER_COPY[tierId];
              const price = getTierPrice(tierId, cycle);
              const annualSavings = (def.monthlyPriceUsd - def.annualMonthlyPriceUsd) * 12;
              const isActive =
                isSignedIn &&
                userProfile?.subscriptionStatus !== 'canceled' &&
                currentTier === tierId;
              const isFeatured = tierId === 'pro';

              const statusLabel = isActive
                ? userProfile?.subscriptionStatus === 'trialing'
                  ? `Trial · ${trialDaysLeft}d left`
                  : 'Active'
                : copy.badge;

              return (
                <div
                  key={tierId}
                  className={`wb-pricing-glass group flex flex-col justify-between p-3.5 sm:p-4 ${
                    isFeatured || isActive ? 'wb-pricing-glass--featured' : ''
                  }`}
                >
                  <div className="relative z-10">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-base font-semibold text-white">{def.name}</h3>
                      <span
                        className={`font-mono text-[10.5px] whitespace-nowrap ${
                          isActive || isFeatured ? 'text-[#ff7a3d]' : 'text-[#9BA5BD]'
                        }`}
                      >
                        {statusLabel}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11.5px] text-[#9BA5BD]">{copy.audience}</p>

                    <div className="mt-2.5 flex items-baseline justify-between gap-2 tabular-nums">
                      <div className="flex items-baseline gap-1 font-display">
                        <span className="text-2xl sm:text-[26px] font-semibold tracking-tight text-white">
                          ${price.toLocaleString('en-US')}
                        </span>
                        <span className="text-[11px] text-[#8E98B0]">
                          /mo{def.trialDays > 0 ? ` · ${def.trialDays}d trial` : ''}
                        </span>
                      </div>
                      {cycle === 'annual' && annualSavings > 0 && (
                        <span className="font-mono text-[10.5px] text-[#ff7a3d]">
                          Save ${annualSavings.toLocaleString('en-US')}/yr
                        </span>
                      )}
                    </div>

                    <dl className="mt-2.5 divide-y divide-white/[0.06] border-t border-white/[0.08] pt-1.5 text-[11px]">
                      {copy.specs.map((spec) => (
                        <div key={spec.label} className="flex items-center justify-between gap-2 py-1.5">
                          <dt className="text-[#8E98B0]">{spec.label}</dt>
                          <dd className="font-mono text-[#E6EAF4] tabular-nums text-right">{spec.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>

                  <button
                    type="button"
                    disabled={savingTier === tierId || (isActive && currentCycle === cycle)}
                    onClick={() => handleChoose(tierId)}
                    className={`relative z-10 mt-3 min-h-[38px] w-full rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap transition-all disabled:opacity-50 ${
                      isActive && currentCycle === cycle
                        ? 'border border-white/[0.14] bg-white/[0.04] text-[#9BA5BD]'
                        : isFeatured
                          ? 'wb-orange-cta text-white hover:brightness-110'
                          : 'border border-[#ff4d00]/40 bg-[#ff4d00]/12 text-white hover:border-[#ff7a3d] hover:bg-[#ff4d00] hover:shadow-[0_10px_24px_-10px_rgba(255,77,0,0.85)]'
                    }`}
                  >
                    {savingTier === tierId
                      ? 'Updating Plan...'
                      : !isSignedIn
                        ? tierId === 'free'
                          ? 'Sign in · 7-Day Trial'
                          : 'Sign in to Subscribe'
                        : isActive && currentCycle === cycle
                          ? 'Current Membership'
                          : isActive
                            ? `Switch to ${cycle === 'annual' ? 'Annual' : 'Monthly'}`
                            : tierId === 'free'
                              ? 'Start 7-Day Free Trial'
                              : `Choose ${def.name} · $${price.toLocaleString('en-US')}/mo`}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Compact Pay-As-You-Go Packs + Token-Use Fee Schedule (No Vertical Overscroll) */}
          <div className="mt-3 grid grid-cols-1 items-stretch gap-3 lg:grid-cols-[1.08fr_1fr]">
            <section className="wb-pricing-glass flex flex-col justify-between p-3.5">
              <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <h3 className="text-xs font-semibold text-white">Pay-As-You-Go Packs</h3>
                  <span className="font-mono text-[10px] text-[#8E98B0]">Never expire · 75% QPU payout</span>
                </div>
                {!memberActive && (
                  <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#ff7a3d]">
                    <Lock className="h-3 w-3" />
                    Membership required
                  </span>
                )}
              </div>

              <div className="relative z-10 mt-2.5 grid grid-cols-3 gap-2">
                {PAYG_TOKEN_PACKS.map((pack, idx) => (
                  <button
                    key={pack.id}
                    type="button"
                    disabled={!memberActive || buyingPackId === pack.id}
                    onClick={() => handleBuyPack(pack)}
                    className={`wb-pricing-pack group/pack flex flex-col justify-between p-2.5 text-left ${
                      !memberActive ? 'cursor-not-allowed opacity-60' : ''
                    }`}
                  >
                    <div className="relative z-10 flex items-baseline justify-between gap-1">
                      <span className="font-display text-sm font-semibold text-white tabular-nums">
                        +{compactTokenShort(pack.tokens)}
                      </span>
                      {idx === 2 && (
                        <span className="font-mono text-[9.5px] text-[#ff7a3d]">Best</span>
                      )}
                    </div>
                    <div className="relative z-10 mt-0.5 font-mono text-[10px] text-[#8E98B0]">
                      {pack.ratePer1kUsd}
                    </div>
                    <div className="relative z-10 mt-2 flex items-center justify-between border-t border-white/[0.07] pt-1.5 font-mono text-xs tabular-nums">
                      <span className="font-semibold text-[#ff6e30]">${pack.priceUsd}</span>
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-[#C8D0E2] group-hover/pack:text-white">
                        {buyingPackId === pack.id
                          ? 'Adding…'
                          : memberActive
                            ? (
                              <>
                                Add <ArrowUpRight className="h-2.5 w-2.5" />
                              </>
                            )
                            : 'Locked'}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </section>

            <MobileAccordion
              title="Token-Use Fee Schedule"
              summary="8 metered actions"
              desktopExpanded
              defaultOpen={false}
            >
              <section className="wb-pricing-glass flex h-full flex-col justify-between p-3.5">
                <div className="relative z-10 hidden md:flex items-baseline justify-between gap-2">
                  <h3 className="text-xs font-semibold text-white">Token-Use Fee Schedule</h3>
                  <span className="font-mono text-[10px] text-[#8E98B0]">Tokens per action</span>
                </div>
                <div className="relative z-10 md:mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 font-mono text-[10.5px] tabular-nums">
                  {COMPACT_FEE_ITEMS.map((entry) => (
                    <div
                      key={entry.label}
                      className="flex items-center justify-between rounded border-b border-white/[0.06] px-1 py-1 transition-colors hover:bg-white/[0.03]"
                    >
                      <span className="truncate text-[#9BA5BD]">{entry.label}</span>
                      <span className="ml-2 shrink-0 text-[#E6EAF4]">
                        {entry.tokens.toLocaleString('en-US')}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </MobileAccordion>
          </div>

          {/* Single Quiet Footer Bar */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#8E98B0]">
            <span>Cancel anytime · Prorated plan changes · Receipt for every charge · Prices in USD</span>
            {memberActive && onCancelMembership && (
              <button
                type="button"
                disabled={canceling}
                onClick={() => void handleCancel()}
                className="font-mono text-[10.5px] text-rose-400 hover:text-rose-300 disabled:opacity-50"
              >
                {canceling ? 'Canceling...' : 'Cancel Membership'}
              </button>
            )}
          </div>
        </div>

        {checkout && (
          <CheckoutSheet
            item={checkout}
            trialEligible={trialEligible}
            busy={savingTier !== null || buyingPackId !== null}
            error={checkoutError}
            onConfirm={() => void confirmCheckout()}
            onBack={() => setCheckout(null)}
            paygSystemIds={paygSystemIds}
            onPaid={onPaymentComplete ? (r) => {
              const item = checkout;
              const q = quoteFor(item, { trialEligible });
              setCheckout(null);
              setReceipt({
                number: receiptNumber(r.id),
                title: q.title,
                atMs: r.atMs,
                status: 'paid',
                counterparty: r.card?.last4 ? `${r.card.brand ?? 'Card'} •••• ${r.card.last4}` : 'Card',
                items: r.lines.map((l) => ({ label: l.name, cents: l.amountCents })),
                totalLabel: 'Paid',
                totalCents: r.amountCents,
                live: paymentsCfg?.mode === 'live',
                footnote: `${q.renewal ?? 'Tokens were added to your balance and never expire.'} Processed by PayPal. Appears on your statement as ${r.statementDescriptor}.`,
              });
              onPaymentComplete(r);
            } : undefined}
          />
        )}
        <ReceiptDialog receipt={receipt} onClose={() => setReceipt(null)} />
      </div>
    </div>
  );
};
