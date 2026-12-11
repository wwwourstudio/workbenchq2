import React, { useEffect, useRef, useState } from 'react';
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
  isSandboxBilling = false,
}) => {
  const [cycle, setCycle] = useState<BillingCycle>(currentCycle);
  const [savingTier, setSavingTier] = useState<SubscriptionTier | null>(null);
  const [buyingPackId, setBuyingPackId] = useState<string | null>(null);
  const [canceling, setCanceling] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setCycle(currentCycle);
  }, [currentCycle]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const tiers: SubscriptionTier[] = ['free', 'pro', 'lab'];
  const memberActive = isSignedIn && hasActiveMembership(userProfile);
  const trialDaysLeft = getTrialDaysRemaining(userProfile);
  const totalTokens = getTotalAvailableTokens(userProfile);

  const handleChoose = async (tier: SubscriptionTier) => {
    if (!isSignedIn) {
      onClose();
      onRequireAuth();
      return;
    }
    setSavingTier(tier);
    try {
      await onSelectPlan(tier, cycle);
    } finally {
      setSavingTier(null);
    }
  };

  const handleBuyPack = async (pack: PaygTokenPack) => {
    if (!isSignedIn) {
      onClose();
      onRequireAuth();
      return;
    }
    if (!memberActive || !onBuyPaygTokens) return;
    setBuyingPackId(pack.id);
    try {
      await onBuyPaygTokens(pack);
    } finally {
      setBuyingPackId(null);
    }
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
        aria-label="WorkBench Membership Plans and Token Metering"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4 border-b border-white/[0.08] pb-4 sm:pb-5">
          <div className="min-w-0 flex-1 pr-2">
            <h2 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-white">
              WorkBench Memberships &amp; Token Metering
            </h2>
            <p className="mt-1 text-xs text-[#8E8E98]">
              Every AI turn, Deep Research run, QPU dispatch, and QEC stress audit bills calibrated token-use fees.
              {isSignedIn && userProfile && (
                <span className="mt-1 block sm:mt-0 sm:ml-2 sm:inline font-mono text-cyan-300 tabular-nums">
                  Balance: {formatTokenCount(totalTokens)} tok
                  {trialDaysLeft > 0 ? ` · ${trialDaysLeft}d trial left` : ''}
                  {isSandboxBilling ? ' · Sandbox Preview' : ''}
                </span>
              )}
            </p>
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
                  cycle === 'annual' ? 'bg-[#FF5516] text-white' : 'text-[#8E8E98] hover:text-white'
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

        {/* 3 Membership Cards */}
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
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
                className={`flex flex-col justify-between rounded-xl border p-5 ${
                  isHighlighted
                    ? 'border-[#FF5516]/60 bg-[#120D0B]'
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
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FF5516]" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={savingTier === tierId || (isActive && currentCycle === cycle)}
                  onClick={() => void handleChoose(tierId)}
                  className={`mt-5 w-full rounded-lg py-2.5 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${
                    isHighlighted
                      ? 'bg-[#FF5516] text-white hover:bg-[#FF6A33]'
                      : isActive
                        ? 'border border-white/[0.14] bg-[#141418] text-[#8E8E98]'
                        : 'bg-white text-[#050505] hover:bg-[#E4E4EA]'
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
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-white/[0.08] pt-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <section className="rounded-xl border border-white/[0.08] bg-[#0E0E12] p-4">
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

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {PAYG_TOKEN_PACKS.map((pack) => (
                <button
                  key={pack.id}
                  type="button"
                  disabled={!memberActive || buyingPackId === pack.id}
                  onClick={() => void handleBuyPack(pack)}
                  className={`flex flex-col justify-between rounded-lg border p-3 text-left transition-colors ${
                    memberActive
                      ? 'border-white/[0.12] bg-[#14161D] hover:border-[#FF5516]'
                      : 'cursor-not-allowed border-white/[0.06] bg-[#111216] opacity-55'
                  }`}
                >
                  <div>
                    <div className="font-mono tabular-nums text-xs font-semibold text-white">
                      +{formatTokenCount(pack.tokens)} tok
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-[#8E8E98]">
                      {pack.ratePer1kUsd}
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between border-t border-white/[0.06] pt-2 font-mono text-xs">
                    <span className="font-semibold text-[#FF875A]">${pack.priceUsd}</span>
                    <span className="text-[10px] text-cyan-300">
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

          <section className="rounded-xl border border-white/[0.08] bg-[#0E0E12] p-4">
            <h3 className="text-sm font-semibold text-white">Token-Use Fee Schedule</h3>
            <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono text-[11px] tabular-nums">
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
      </div>
    </div>
  );
};
