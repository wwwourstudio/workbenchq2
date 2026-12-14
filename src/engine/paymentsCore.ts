/**
 * Money types shared by every paid flow in WorkBenchQ (plans, QPU token packs, the QPU shot
 * marketplace, Kernels of Truth bounties). Amounts are whole US cents.
 *
 * Nothing here moves money. Card payments are processed by PayPal (server/payments/*) when the
 * server has PayPal credentials; without them every flow stays a free preview or a pledge, with
 * `provider: null` and `charged: false`.
 */

export type Cents = number;

/** The payment processor. `null` for previews and pledges that were never charged. */
export type PaymentProvider = 'paypal' | null;

/** Named in the checkout, receipts, Terms and Privacy Policy. */
export const PAYMENT_PROCESSOR_NAME = 'PayPal';

/**
 * Life of escrowed money.
 * - pledged: promised by the sponsor, not collected.
 * - held: charged to the sponsor's card and held by the platform until the proof verifies.
 * - awarded: the work was verified and the money is owed to the solver.
 * - released: credited to the solver's balance, minus the platform fee (withdrawable by payout).
 * - refunded: returned to the sponsor, e.g. the problem expired unsolved.
 */
export type EscrowState = 'pledged' | 'held' | 'awarded' | 'released' | 'refunded';

export interface PaymentRecord {
  provider: PaymentProvider;
  charged: boolean;
  /** PayPal order and capture ids, when charged. */
  orderId?: string;
  captureId?: string;
  refundId?: string;
}

export const NO_PAYMENT: PaymentRecord = Object.freeze({ provider: null, charged: false }) as PaymentRecord;

/** Platform fee per product, in basis points (100 bps = 1%). */
export const PLATFORM_FEE_BPS = {
  /** Taken from a bounty when it is released to the solver. Sponsors pay the face amount. */
  kernel_bounty: 1000,
  /** Taker fee on peer-to-peer resale of QPU shot allocations. */
  qpu_trade: 500,
  /**
   * Broker fee on QPU token packs and primary spot buys of QPU shots. The other 75% is owed to
   * the quantum computer company that runs the shots (Nathan chose 25%, 2026-12-13).
   */
  qpu_spot: 2500,
  /** Plans are platform revenue: the whole charge is the platform's. */
  plan: 10_000,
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

/**
 * Splits a broker charge across the QPU companies that will run the work, pro rata by their
 * wholesale weight. Returns whole cents that sum exactly to `providerCents`.
 */
export function splitProRata(providerCents: Cents, weights: Record<string, number>): Record<string, Cents> {
  const entries = Object.entries(weights).filter(([, w]) => Number.isFinite(w) && w > 0);
  const out: Record<string, Cents> = {};
  if (entries.length === 0 || providerCents <= 0) return out;
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let given = 0;
  const parts = entries.map(([k, w]) => {
    const exact = (providerCents * w) / total;
    const floor = Math.floor(exact);
    given += floor;
    return { k, floor, rem: exact - floor };
  });
  parts.sort((a, b) => b.rem - a.rem || a.k.localeCompare(b.k));
  for (let i = 0; given < providerCents; i = (i + 1) % parts.length, given++) parts[i].floor += 1;
  for (const p of parts) out[p.k] = (out[p.k] ?? 0) + p.floor;
  return out;
}
