/**
 * Money types shared by every paid flow in WorkBenchQ (Kernels of Truth bounties, the QPU shot
 * marketplace). Amounts are whole US cents.
 *
 * Nothing here moves money. No payment provider is integrated: every flow is pledge-only until
 * Nathan approves a provider, so `PaymentProvider` is `null` and `charged` is always `false`.
 */

export type Cents = number;

/** The provider that would charge a pledge. `null` until one is approved and integrated. */
export type PaymentProvider = null;

/**
 * Life of escrowed money.
 * - pledged: promised by the sponsor, not collected.
 * - held: collected and held in escrow (needs a provider; unused today).
 * - awarded: the work was verified and the money is owed to the solver.
 * - released: paid out to the solver, minus the platform fee (needs a provider; unused today).
 * - refunded: returned to the sponsor, e.g. the problem expired unsolved (needs a provider).
 */
export type EscrowState = 'pledged' | 'held' | 'awarded' | 'released' | 'refunded';

export interface PaymentRecord {
  provider: PaymentProvider;
  charged: false;
}

export const NO_PAYMENT: PaymentRecord = Object.freeze({ provider: null, charged: false }) as PaymentRecord;

/** Platform fee per product, in basis points (100 bps = 1%). */
export const PLATFORM_FEE_BPS = {
  /** Taken from a bounty when it is released to the solver. Sponsors pay the face amount. */
  kernel_bounty: 1000,
  /** Taker fee on peer-to-peer resale of QPU shot allocations. */
  qpu_trade: 500,
  /** Primary spot buys of QPU shots: the platform share (the QPU API gets the rest). */
  qpu_spot: 2500,
} as const;

export type FeeProduct = keyof typeof PLATFORM_FEE_BPS;

export interface FeeSplit {
  gross: Cents;
  fee: Cents;
  net: Cents;
}

/** Splits a gross amount into the platform fee (rounded down) and what the payee receives. */
export function feeSplit(gross: Cents, bps: number): FeeSplit {
  const g = Math.max(0, Math.round(gross));
  const fee = Math.floor((g * Math.max(0, Math.min(10_000, bps))) / 10_000);
  return { gross: g, fee, net: g - fee };
}

export function formatUsd(cents: Cents): string {
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

/** Short form for tight UI: $1.2k, $25k, $1.5M. */
export function formatUsdShort(cents: Cents): string {
  const d = cents / 100;
  if (d >= 1_000_000) return `$${(d / 1_000_000).toFixed(d >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (d >= 1_000) return `$${(d / 1_000).toFixed(d >= 10_000 ? 0 : 1).replace(/\.0$/, '')}k`;
  return formatUsd(cents);
}
