import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Lock, X } from 'lucide-react';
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

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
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
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        e.stopPropagation();
        if (!busy) onBack();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Checkout"
        className="w-full max-w-sm rounded-t-2xl border border-white/[0.12] bg-[#0B0B0F] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-xl sm:pb-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wide text-[#7E8494]">Order summary</p>
            <h3 className="mt-0.5 text-sm font-semibold text-white">{q.title}</h3>
          </div>
          {!live && <TestModeBadge />}
        </div>

        <FeeBreakdown className="mt-3" items={q.items} totalLabel="Due today" totalCents={q.dueCents} />
        {q.renewal && <p className="mt-2 font-mono text-[10px] text-[#9BA1B0]">{q.renewal}</p>}

        <p className="mt-3 mb-1 font-mono text-[10px] uppercase tracking-wide text-[#7E8494]">Payment method</p>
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

        <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-[#9BA1B0]">
          {q.terms.map((t) => (
            <li key={t} className="inline-flex items-center gap-1">
              <Check className="h-3 w-3 text-emphasis" /> {t}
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
            className={`rounded-lg border border-white/[0.12] px-3 py-2 text-xs text-[#C8CDD9] hover:border-accent disabled:opacity-50 ${byCard ? 'flex-1' : ''}`}
          >
            Back
          </button>
          {!byCard && <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-control py-2 text-xs font-medium text-white hover:bg-accent disabled:opacity-60"
          >
            <Lock className="h-3.5 w-3.5" />
            {busy ? 'Processing…' : q.cta}
          </button>}
        </div>
        {!byCard && <SecureNote className="mt-2.5">{cfg?.enabled ? 'No card needed today. You will be asked for one when the trial ends.' : undefined}</SecureNote>}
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92dvh] w-full max-w-5xl overflow-y-auto rounded-t-2xl border border-white/[0.12] bg-[#09090C] p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="WorkBenchQ Membership Plans and Token Metering"
      >
        <div className="sticky top-0 z-10 -mx-4 -mt-4 mb-3 flex flex-wrap items-start justify-between gap-2.5 sm:static sm:m-0 sm:gap-4 border-b border-white/[0.08] bg-[#09090C]/95 px-4 pt-4 pb-3 backdrop-blur-md sm:bg-transparent sm:p-0 sm:pb-5">
          <div className="min-w-0 flex-1 pr-2">
            <h2 className="font-display text-lg sm:text-2xl font-semibold tracking-tight text-white">
              WorkBenchQ Memberships &amp; Token Metering
            </h2>
            <p className="mt-1 text-xs text-[#8E8E98]">
              Every AI turn, Deep Research run, QPU dispatch, and QEC stress audit bills calibrated token-use fees.
              {isSignedIn && userProfile && (
                <span className="mt-1 block sm:mt-0 sm:ml-2 sm:inline font-mono text-cyan-300 tabular-nums">
                  Balance: {formatTokenCount(totalTokens)} tok
                  {trialDaysLeft > 0 ? ` · ${trialDaysLeft}d trial left` : ''}
                </span>
              )}
            </p>
            {isSandboxBilling && (
              <p role="note" className="mt-2 rounded-md border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 text-[11.5px] text-[#C9CDD8]">
                Sandbox Preview: no payment provider is connected, so nothing is charged. Plans and token packs here only
                change your preview balance.
              </p>
            )}
          </div>

          <div className="flex w-full sm:w-auto items-center justify-between sm:justify-end gap-2.5 sm:gap-3">
            <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#111114] p-1 text-xs">
              <button
                type="button"
                onClick={() => setCycle('monthly')}
                className={`min-h-[36px] sm:min-h-0 rounded-md px-3 py-1.5 font-medium whitespace-nowrap transition-colors ${
                  cycle === 'monthly' ? 'bg-white text-[#050505]' : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setCycle('annual')}
                className={`min-h-[36px] sm:min-h-0 rounded-md px-3 py-1.5 font-medium whitespace-nowrap transition-colors ${
                  cycle === 'annual' ? 'bg-control text-white' : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                Annual (Save 18%)
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-11 w-11 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
              aria-label="Close pricing modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10.5px] text-[#9BA1B0]" aria-label="Billing terms">
          {['Cancel anytime', 'Prorated plan changes', 'Receipt for every charge', 'Prices in USD'].map((t) => (
            <li key={t} className="inline-flex items-center gap-1">
              <Check className="h-3 w-3 text-emphasis" /> {t}
            </li>
          ))}
          {isSandboxBilling && <li><TestModeBadge /></li>}
        </ul>

        {/* 3 Membership Cards */}
        <div className="mt-3.5 sm:mt-5 grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-3">
          {tiers.map((tierId) => {
            const def = TIER_DEFINITIONS[tierId];
            const price = getTierPrice(tierId, cycle);
            const isActive =
              isSignedIn &&
              userProfile?.subscriptionStatus !== 'canceled' &&
              currentTier === tierId;
            const isHighlighted = tierId === 'pro';

            return (
              <div
                key={tierId}
                className={`flex flex-col justify-between rounded-xl border p-3.5 sm:p-5 ${
                  isHighlighted
                    ? 'border-line-strong bg-[#120D0B]'
                    : 'border-white/[0.08] bg-[#0E0E12]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-semibold text-white">{def.name}</h3>
                    <span className="font-mono text-[11px] text-[#8E8E98]">
                      {isActive
                        ? userProfile?.subscriptionStatus === 'trialing'
                          ? `Trialing (${trialDaysLeft}d left)`
                          : 'Active'
                        : def.trialDays > 0
                          ? `${def.trialDays} free days`
                          : `${formatTokenCount(def.includedMonthlyTokens)} tok/mo`}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#8E8E98]">{def.tagline}</p>

                  <div className="mt-4 flex items-baseline gap-1 font-display tabular-nums">
                    <span className="text-3xl font-semibold text-white">
                      ${price.toLocaleString('en-US')}
                    </span>
                    <span className="text-xs text-[#8E8E98]">
                      /mo{def.trialDays > 0 ? ` · ${def.trialDays}d free trial` : ''}
                      {cycle === 'annual' ? ' billed yearly' : ''}
                    </span>
                  </div>

                  <ul className="mt-4 space-y-2 border-t border-white/[0.08] pt-4 text-xs text-[#D4D4DC]">
                    {def.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emphasis" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={savingTier === tierId || (isActive && currentCycle === cycle)}
                  onClick={() => handleChoose(tierId)}
                  className={`mt-4 sm:mt-5 min-h-[44px] sm:min-h-0 w-full rounded-lg py-2.5 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${
                    isHighlighted
                      ? 'bg-control text-white hover:bg-accent'
                      : isActive
                        ? 'border border-white/[0.14] bg-[#141418] text-[#8E8E98]'
                        : 'bg-control text-white hover:bg-accent'
                  }`}
                >
                  {savingTier === tierId
                    ? 'Updating Plan...'
                    : !isSignedIn
                      ? tierId === 'free'
                        ? 'Sign in for 7 Free Days'
                        : 'Sign in to Subscribe'
                      : isActive && currentCycle === cycle
                        ? 'Current Membership'
                        : isActive
                          ? `Switch to ${cycle === 'annual' ? 'Annual' : 'Monthly'} Billing`
                          : tierId === 'free'
                            ? 'Activate Starter (7 Free Days)'
                            : `Activate ${def.name} ($${price.toLocaleString('en-US')}/mo)`}
                </button>
              </div>
            );
          })}
        </div>

        {/* Pay-As-You-Go Token Top-Ups (Strictly Membership-Gated) + Token-Use Fee Schedule */}
        <div className="mt-4 sm:mt-5 grid grid-cols-1 gap-3.5 sm:gap-4 border-t border-white/[0.08] pt-4 sm:pt-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <section className="rounded-xl border border-white/[0.08] bg-[#0E0E12] p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Pay-As-You-Go Token Packs
                </h3>
                <p className="mt-0.5 text-[11px] text-[#8E8E98]">
                  Top-up tokens never expire and are strictly exclusive to active or trialing members.
                </p>
              </div>
              {!memberActive && (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-amber-300">
                  <Lock className="h-3 w-3" />
                  Membership Required
                </span>
              )}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {PAYG_TOKEN_PACKS.map((pack) => (
                <button
                  key={pack.id}
                  type="button"
                  disabled={!memberActive || buyingPackId === pack.id}
                  onClick={() => handleBuyPack(pack)}
                  className={`flex flex-col justify-between rounded-lg border p-2.5 sm:p-3 text-left transition-colors ${
                    memberActive
                      ? 'border-white/[0.12] bg-[#14161D] hover:border-accent'
                      : 'cursor-not-allowed border-white/[0.06] bg-[#111216] opacity-55'
                  }`}
                >
                  <div>
                    <div className="font-mono tabular-nums text-xs font-semibold text-white">
                      +{formatTokenCount(pack.tokens)}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-[#8E8E98]">
                      {pack.ratePer1kUsd}
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between border-t border-white/[0.06] pt-1.5 font-mono text-xs">
                    <span className="font-semibold text-emphasis">${pack.priceUsd}</span>
                    <span className="hidden sm:inline text-[10px] text-cyan-300">
                      {buyingPackId === pack.id
                        ? 'Adding...'
                        : memberActive
                          ? 'Add Tokens'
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
            <section className="rounded-xl border border-white/[0.08] bg-[#0E0E12] p-3.5 sm:p-4">
              <h3 className="hidden md:block text-sm font-semibold text-white">Token-Use Fee Schedule</h3>
              <div className="md:mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 font-mono text-[11px] tabular-nums">
                {(
                  [
                    TOKEN_FEE_SCHEDULE.chat_low,
                    TOKEN_FEE_SCHEDULE.chat_medium,
                    TOKEN_FEE_SCHEDULE.chat_high,
                    TOKEN_FEE_SCHEDULE.research_launch,
                    TOKEN_FEE_SCHEDULE.qpu_dispatch,
                    TOKEN_FEE_SCHEDULE.mesh_sync,
                    TOKEN_FEE_SCHEDULE.stress_audit,
                    TOKEN_FEE_SCHEDULE.auto_distill,
                  ] as const
                ).map((entry) => (
                  <div
                    key={entry.label}
                    className="flex items-center justify-between border-b border-white/[0.05] pb-1"
                  >
                    <span className="truncate text-[#9CA3AF]">{entry.label}</span>
                    <span className="ml-2 shrink-0 text-white">{entry.tokens.toLocaleString('en-US')}</span>
                  </div>
                ))}
              </div>
            </section>
          </MobileAccordion>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#7D8291]">
          <span>
            PAYG top-ups require an active Starter ($29/mo, 7 free days), Pro ($200/mo), or Quantum Lab ($1,000/mo) membership.
          </span>
          {memberActive && onCancelMembership && (
            <button
              type="button"
              disabled={canceling}
              onClick={() => void handleCancel()}
              className="font-mono text-[11px] text-rose-400 hover:text-rose-300 disabled:opacity-50"
            >
              {canceling ? 'Canceling...' : 'Cancel Membership'}
            </button>
          )}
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
