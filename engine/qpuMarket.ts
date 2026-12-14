/**
 * QPU shot-allocation marketplace (simulated money, pledge-only).
 *
 * One ledger ties together everything that used to be separate:
 *  - Spot buys from a provider (25% platform / 75% QPU API split, as before).
 *  - Peer resale: holders list shots, other users fill them (5% fee on the seller).
 *  - Instant sell-back to the provider pool at the wholesale rate.
 *  - Dispatch: the Multi-QPU orchestrator burns held shots FIFO before it bills tokens.
 *  - Compute bounties: shots can be escrowed against a Kernels of Truth bounty.
 *
 * Every amount is integer cents and every quantity is integer shots, so the
 * books always balance exactly. Pure functions only: the browser store and the
 * server order book both call these, and the tests pin their behaviour.
 */
import { QPU_API_PAYOUT_PCT, QPU_SYSTEM_BY_ID } from './qpuCatalogAndPricing.ts';
import type { QpuCatalogSystem } from '../types/workbench.ts';

import { feeSplit, formatUsd, PLATFORM_FEE_BPS, type Cents } from './paymentsCore.ts';

export { feeSplit, formatUsd, type Cents };
/** QPU fee slots from the shared payments core (spot 25% platform share, 5% resale fee). */
export const QPU_FEE_BPS = { qpu_spot: PLATFORM_FEE_BPS.qpu_spot, qpu_trade: PLATFORM_FEE_BPS.qpu_trade } as const;

export type LotSource = 'spot' | 'resale' | 'legacy' | 'bounty_award';
export interface AllocationLot {
  id: string;
  systemId: string;
  /** Shots still owned by this lot (includes listed and escrowed shots). */
  shots: number;
  listedShots: number;
  escrowedShots: number;
  costPer1kCents: Cents;
  source: LotSource;
  acquiredAtMs: number;
}

export type ListingSeller = 'you' | 'peer' | 'market_maker' | 'provider';
export interface MarketListing {
  id: string;
  systemId: string;
  lotId?: string;
  seller: ListingSeller;
  sellerTag: string;
  shots: number;
  askPer1kCents: Cents;
  createdAtMs: number;
}

export interface MarketBid {
  id: string;
  systemId: string;
  bidder: 'provider_pool' | 'market_maker';
  label: string;
  shots: number;
  bidPer1kCents: Cents;
}

export type FillVenue = 'spot' | 'resale' | 'sell_back' | 'resale_sold' | 'dispatch' | 'bounty';
export interface MarketFill {
  id: string;
  side: 'buy' | 'sell' | 'use';
  venue: FillVenue;
  systemId: string;
  shots: number;
  per1kCents: Cents;
  grossCents: Cents;
  feeCents: Cents;
  netCents: Cents;
  counterparty: string;
  atMs: number;
  note?: string;
  /** Part of a buy paid from wallet credit (the rest went on the simulated card). */
  creditUsedCents?: Cents;
}

export interface BountyEscrow {
  id: string;
  bountyId: string;
  lotId: string;
  systemId: string;
  shots: number;
  atMs: number;
}

export interface QpuMarketState {
  version: 1;
  lots: AllocationLot[];
  /** Your own open listings (mirrored on the server book when signed in). */
  listings: MarketListing[];
  fills: MarketFill[];
  escrows: BountyEscrow[];
  /** Simulated wallet credit from sales; spendable on spot or resale buys. */
  creditCents: Cents;
}

export const MAX_SHOTS_PER_ORDER = 500_000;
const MAX_FILLS = 60;

export function emptyMarketState(): QpuMarketState {
  return { version: 1, lots: [], listings: [], fills: [], escrows: [], creditCents: 0 };
}

let idCounter = 0;
export function marketId(prefix: string, now = Date.now()): string {
  idCounter = (idCounter + 1) % 1_000_000;
  return `${prefix}_${now.toString(36)}${idCounter.toString(36)}${Math.floor(Math.random() * 1296)
    .toString(36)
    .padStart(2, '0')}`;
}

function clampShots(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(MAX_SHOTS_PER_ORDER, Math.floor(n))) : 0;
}

export function costForShots(shots: number, per1kCents: Cents): Cents {
  return Math.round((clampShots(shots) * per1kCents) / 1000);
}

/** All-in price a buyer pays the provider per 1k shots (wholesale grossed up by the 25% platform fee). */
export function spotAllInPer1kCents(sys: QpuCatalogSystem): Cents {
  return Math.round((sys.pricing.per1kShotsUsd * 100) / (QPU_API_PAYOUT_PCT / 100));
}

/** Wholesale rate the provider pool buys shots back at. */
export function wholesalePer1kCents(sys: QpuCatalogSystem): Cents {
  return Math.round(sys.pricing.per1kShotsUsd * 100);
}

export function availableShots(lot: AllocationLot): number {
  return Math.max(0, lot.shots - lot.listedShots - lot.escrowedShots);
}

function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Simulated liquidity so a fresh book is never empty: two market-maker asks
 * a little under spot and two bids at or under wholesale. Deterministic per
 * system and day, and always labelled as simulated in the UI.
 */
export function syntheticLiquidity(
  sys: QpuCatalogSystem,
  now = Date.now(),
): { asks: MarketListing[]; bids: MarketBid[] } {
  const day = Math.floor(now / 86_400_000);
  const h = hash32(`${sys.id}:${day}`);
  const spot = spotAllInPer1kCents(sys);
  const wholesale = wholesalePer1kCents(sys);
  const sizeA = 1000 * (2 + (h % 7));
  const sizeB = 1000 * (5 + ((h >>> 8) % 11));
  const asks: MarketListing[] = [
    {
      id: `mm_ask_${sys.id}_${day}_a`,
      systemId: sys.id,
      seller: 'market_maker',
      sellerTag: 'Simulated maker',
      shots: sizeA,
      askPer1kCents: Math.max(1, Math.round(spot * (0.9 + ((h >>> 4) % 4) / 100))),
      createdAtMs: day * 86_400_000,
    },
    {
      id: `mm_ask_${sys.id}_${day}_b`,
      systemId: sys.id,
      seller: 'market_maker',
      sellerTag: 'Simulated maker',
      shots: sizeB,
      askPer1kCents: Math.max(1, Math.round(spot * (0.95 + ((h >>> 12) % 3) / 100))),
      createdAtMs: day * 86_400_000,
    },
  ];
  const bids: MarketBid[] = [
    {
      id: `pool_bid_${sys.id}`,
      systemId: sys.id,
      bidder: 'provider_pool',
      label: 'Provider buy-back',
      shots: MAX_SHOTS_PER_ORDER,
      bidPer1kCents: wholesale,
    },
    {
      id: `mm_bid_${sys.id}_${day}`,
      systemId: sys.id,
      bidder: 'market_maker',
      label: 'Simulated maker',
      shots: 1000 * (3 + ((h >>> 16) % 9)),
      bidPer1kCents: Math.round(wholesale * 1.06),
    },
  ];
  return { asks, bids };
}

export interface OrderBook {
  systemId: string;
  asks: MarketListing[];
  bids: MarketBid[];
  spotPer1kCents: Cents;
  bestAskPer1kCents: Cents;
  bestBidPer1kCents: Cents;
  /** Discount of the best resale ask versus spot, in percent (0 when spot is best). */
  resaleDiscountPct: number;
}

export function buildOrderBook(
  sys: QpuCatalogSystem,
  peerAndOwnAsks: MarketListing[],
  now = Date.now(),
): OrderBook {
  const synth = syntheticLiquidity(sys, now);
  const spot = spotAllInPer1kCents(sys);
  const asks = [...peerAndOwnAsks.filter((l) => l.systemId === sys.id && l.shots > 0), ...synth.asks].sort(
    (a, b) => a.askPer1kCents - b.askPer1kCents || a.createdAtMs - b.createdAtMs,
  );
  asks.push({
    id: `spot_${sys.id}`,
    systemId: sys.id,
    seller: 'provider',
    sellerTag: sys.apiSettlementCompany,
    shots: MAX_SHOTS_PER_ORDER,
    askPer1kCents: spot,
    createdAtMs: 0,
  });
  const bids = [...synth.bids].sort((a, b) => b.bidPer1kCents - a.bidPer1kCents);
  const bestAsk = asks.find((a) => a.seller !== 'you')?.askPer1kCents ?? spot;
  return {
    systemId: sys.id,
    asks,
    bids,
    spotPer1kCents: spot,
    bestAskPer1kCents: bestAsk,
    bestBidPer1kCents: bids[0]?.bidPer1kCents ?? 0,
    resaleDiscountPct: bestAsk < spot ? Math.round(((spot - bestAsk) / spot) * 1000) / 10 : 0,
  };
}

function pushFill(state: QpuMarketState, fill: MarketFill): MarketFill[] {
  return [fill, ...state.fills].slice(0, MAX_FILLS);
}

export class MarketError extends Error {}

export function buySpot(
  state: QpuMarketState,
  sys: QpuCatalogSystem,
  shotsRaw: number,
  now = Date.now(),
): { state: QpuMarketState; fill: MarketFill; lot: AllocationLot } {
  const shots = clampShots(shotsRaw);
  if (shots < 1) throw new MarketError('Choose at least 1 shot.');
  const per1k = spotAllInPer1kCents(sys);
  const { gross, fee, net } = feeSplit(costForShots(shots, per1k), QPU_FEE_BPS.qpu_spot);
  const lot: AllocationLot = {
    id: marketId('lot', now),
    systemId: sys.id,
    shots,
    listedShots: 0,
    escrowedShots: 0,
    costPer1kCents: per1k,
    source: 'spot',
    acquiredAtMs: now,
  };
  const fill: MarketFill = {
    id: marketId('fill', now),
    side: 'buy',
    venue: 'spot',
    systemId: sys.id,
    shots,
    per1kCents: per1k,
    grossCents: gross,
    feeCents: fee,
    netCents: net,
    counterparty: sys.apiSettlementCompany,
    atMs: now,
  };
  return { state: { ...state, lots: [...state.lots, lot], fills: pushFill(state, fill) }, fill, lot };
}

/** Buy from someone else's resale listing. The seller pays the 5% trade fee. */
export function buyListing(
  state: QpuMarketState,
  listing: MarketListing,
  shotsRaw: number,
  now = Date.now(),
): { state: QpuMarketState; fill: MarketFill; lot: AllocationLot } {
  if (listing.seller === 'you') throw new MarketError('That is your own listing.');
  if (listing.seller === 'provider') {
    const sys = QPU_SYSTEM_BY_ID[listing.systemId];
    if (!sys) throw new MarketError('Unknown QPU.');
    return buySpot(state, sys, shotsRaw, now);
  }
  const shots = Math.min(clampShots(shotsRaw), listing.shots);
  if (shots < 1) throw new MarketError('That listing has no shots left.');
  const { gross, fee, net } = feeSplit(costForShots(shots, listing.askPer1kCents), QPU_FEE_BPS.qpu_trade);
  const lot: AllocationLot = {
    id: marketId('lot', now),
    systemId: listing.systemId,
    shots,
    listedShots: 0,
    escrowedShots: 0,
    costPer1kCents: listing.askPer1kCents,
    source: 'resale',
    acquiredAtMs: now,
  };
  const fill: MarketFill = {
    id: marketId('fill', now),
    side: 'buy',
    venue: 'resale',
    systemId: listing.systemId,
    shots,
    per1kCents: listing.askPer1kCents,
    grossCents: gross,
    feeCents: fee,
    netCents: net,
    counterparty: listing.sellerTag,
    atMs: now,
  };
  return { state: { ...state, lots: [...state.lots, lot], fills: pushFill(state, fill) }, fill, lot };
}

/** Pay a recorded buy with wallet credit first and note how much credit it used. */
export function payFillWithCredit(state: QpuMarketState, fill: MarketFill): { state: QpuMarketState; fill: MarketFill } {
  const { state: next, chargeCents } = applyCredit(state, fill.grossCents);
  const paid = { ...fill, creditUsedCents: fill.grossCents - chargeCents };
  return { state: { ...next, fills: next.fills.map((f) => (f.id === fill.id ? paid : f)) }, fill: paid };
}

/** Pay for a buy with wallet credit first; returns how much is left to charge. */
export function applyCredit(state: QpuMarketState, grossCents: Cents): { state: QpuMarketState; chargeCents: Cents } {
  const used = Math.min(state.creditCents, grossCents);
  return { state: { ...state, creditCents: state.creditCents - used }, chargeCents: grossCents - used };
}

export function totalAvailable(state: QpuMarketState, systemId: string): number {
  return state.lots.filter((l) => l.systemId === systemId).reduce((acc, l) => acc + availableShots(l), 0);
}

/** Take `shots` of available (not listed, not escrowed) shots, oldest lots first. */
function burnAvailableFifo(
  lots: AllocationLot[],
  systemId: string,
  shots: number,
): { lots: AllocationLot[]; burned: number; costCents: Cents } {
  let remaining = shots;
  let costCents = 0;
  const ordered = [...lots].sort((a, b) => a.acquiredAtMs - b.acquiredAtMs);
  const updated = new Map<string, AllocationLot>();
  for (const lot of ordered) {
    if (remaining <= 0) break;
    if (lot.systemId !== systemId) continue;
    const take = Math.min(availableShots(lot), remaining);
    if (take <= 0) continue;
    updated.set(lot.id, { ...lot, shots: lot.shots - take });
    costCents += costForShots(take, lot.costPer1kCents);
    remaining -= take;
  }
  const nextLots = lots.map((l) => updated.get(l.id) ?? l).filter((l) => l.shots > 0);
  return { lots: nextLots, burned: shots - remaining, costCents };
}

/** Sell available shots into the best bid (provider buy-back or simulated maker). Proceeds land in wallet credit. */
export function sellToBid(
  state: QpuMarketState,
  bid: MarketBid,
  shotsRaw: number,
  now = Date.now(),
): { state: QpuMarketState; fill: MarketFill } {
  const shots = Math.min(clampShots(shotsRaw), bid.shots);
  if (shots < 1) throw new MarketError('Choose at least 1 shot.');
  if (totalAvailable(state, bid.systemId) < shots) {
    throw new MarketError('Not enough free shots. Cancel a listing or buy more first.');
  }
  const burn = burnAvailableFifo(state.lots, bid.systemId, shots);
  const gross = costForShots(shots, bid.bidPer1kCents);
  const fill: MarketFill = {
    id: marketId('fill', now),
    side: 'sell',
    venue: 'sell_back',
    systemId: bid.systemId,
    shots,
    per1kCents: bid.bidPer1kCents,
    grossCents: gross,
    feeCents: 0,
    netCents: gross,
    counterparty: bid.label,
    atMs: now,
    note: `Cost basis ${formatUsd(burn.costCents)}`,
  };
  return {
    state: { ...state, lots: burn.lots, creditCents: state.creditCents + gross, fills: pushFill(state, fill) },
    fill,
  };
}

/** List available shots for resale. Shots stay yours (and reserved) until a buyer fills them. */
export function listForResale(
  state: QpuMarketState,
  systemId: string,
  shotsRaw: number,
  askPer1kCents: Cents,
  sellerTag: string,
  now = Date.now(),
): { state: QpuMarketState; listing: MarketListing } {
  const shots = clampShots(shotsRaw);
  if (shots < 1) throw new MarketError('Choose at least 1 shot.');
  if (!Number.isFinite(askPer1kCents) || askPer1kCents < 1) throw new MarketError('Set an ask price.');
  if (totalAvailable(state, systemId) < shots) throw new MarketError('Not enough free shots to list.');
  // Reserve across lots, oldest first; the listing remembers the first lot for display.
  let remaining = shots;
  let firstLot: string | undefined;
  const lots = [...state.lots]
    .sort((a, b) => a.acquiredAtMs - b.acquiredAtMs)
    .map((lot) => {
      if (remaining <= 0 || lot.systemId !== systemId) return lot;
      const take = Math.min(availableShots(lot), remaining);
      if (take <= 0) return lot;
      firstLot ??= lot.id;
      remaining -= take;
      return { ...lot, listedShots: lot.listedShots + take };
    });
  const listing: MarketListing = {
    id: marketId('ask', now),
    systemId,
    lotId: firstLot,
    seller: 'you',
    sellerTag,
    shots,
    askPer1kCents: Math.round(askPer1kCents),
    createdAtMs: now,
  };
  return { state: { ...state, lots, listings: [listing, ...state.listings] }, listing };
}

function releaseListed(lots: AllocationLot[], systemId: string, shots: number, burn: boolean): AllocationLot[] {
  let remaining = shots;
  return [...lots]
    .sort((a, b) => a.acquiredAtMs - b.acquiredAtMs)
    .map((lot) => {
      if (remaining <= 0 || lot.systemId !== systemId || lot.listedShots <= 0) return lot;
      const take = Math.min(lot.listedShots, remaining);
      remaining -= take;
      return { ...lot, listedShots: lot.listedShots - take, shots: burn ? lot.shots - take : lot.shots };
    })
    .filter((l) => l.shots > 0);
}

export function cancelListing(state: QpuMarketState, listingId: string): QpuMarketState {
  const listing = state.listings.find((l) => l.id === listingId);
  if (!listing) return state;
  return {
    ...state,
    lots: releaseListed(state.lots, listing.systemId, listing.shots, false),
    listings: state.listings.filter((l) => l.id !== listingId),
  };
}

/** A buyer filled `shots` of your listing: burn the reserved shots and credit the proceeds less the 5% fee. */
export function applyOwnListingFill(
  state: QpuMarketState,
  listingId: string,
  shotsRaw: number,
  buyerTag: string,
  now = Date.now(),
): { state: QpuMarketState; fill: MarketFill | null } {
  const listing = state.listings.find((l) => l.id === listingId);
  if (!listing) return { state, fill: null };
  const shots = Math.min(clampShots(shotsRaw), listing.shots);
  if (shots < 1) return { state, fill: null };
  const { gross, fee, net } = feeSplit(costForShots(shots, listing.askPer1kCents), QPU_FEE_BPS.qpu_trade);
  const fill: MarketFill = {
    id: marketId('fill', now),
    side: 'sell',
    venue: 'resale_sold',
    systemId: listing.systemId,
    shots,
    per1kCents: listing.askPer1kCents,
    grossCents: gross,
    feeCents: fee,
    netCents: net,
    counterparty: buyerTag,
    atMs: now,
  };
  const left = listing.shots - shots;
  return {
    state: {
      ...state,
      lots: releaseListed(state.lots, listing.systemId, shots, true),
      listings:
        left > 0
          ? state.listings.map((l) => (l.id === listingId ? { ...l, shots: left } : l))
          : state.listings.filter((l) => l.id !== listingId),
      creditCents: state.creditCents + net,
      fills: pushFill(state, fill),
    },
    fill,
  };
}

export interface DispatchDemand {
  systemId: string;
  shots: number;
}
export interface DispatchFunding {
  systemId: string;
  requestedShots: number;
  fundedShots: number;
  /** Shots that ran without holdings (billed as platform tokens instead). */
  unfundedShots: number;
}

/** The orchestrator spends held shots first, oldest lots first. */
export function consumeForDispatch(
  state: QpuMarketState,
  demands: DispatchDemand[],
  now = Date.now(),
): { state: QpuMarketState; funding: DispatchFunding[] } {
  let lots = state.lots;
  let fills = state.fills;
  const funding: DispatchFunding[] = [];
  for (const d of demands) {
    const want = clampShots(d.shots);
    const burn = burnAvailableFifo(lots, d.systemId, want);
    lots = burn.lots;
    funding.push({
      systemId: d.systemId,
      requestedShots: want,
      fundedShots: burn.burned,
      unfundedShots: want - burn.burned,
    });
    if (burn.burned > 0) {
      fills = [
        {
          id: marketId('fill', now),
          side: 'use' as const,
          venue: 'dispatch' as const,
          systemId: d.systemId,
          shots: burn.burned,
          per1kCents: burn.burned > 0 ? Math.round((burn.costCents * 1000) / burn.burned) : 0,
          grossCents: burn.costCents,
          feeCents: 0,
          netCents: burn.costCents,
          counterparty: 'Shot Orchestrator',
          atMs: now,
        },
        ...fills,
      ].slice(0, MAX_FILLS);
    }
  }
  return { state: { ...state, lots, fills }, funding };
}

/** Escrow held shots against a Kernels of Truth bounty ("compute bounty"). */
export function pledgeHoldingToBounty(
  state: QpuMarketState,
  systemId: string,
  bountyId: string,
  shotsRaw: number,
  now = Date.now(),
): { state: QpuMarketState; escrow: BountyEscrow } {
  const shots = clampShots(shotsRaw);
  if (shots < 1) throw new MarketError('Choose at least 1 shot.');
  if (!bountyId.trim()) throw new MarketError('Pick a bounty.');
  const lot = [...state.lots]
    .filter((l) => l.systemId === systemId)
    .sort((a, b) => a.acquiredAtMs - b.acquiredAtMs)
    .find((l) => availableShots(l) >= shots);
  if (!lot) throw new MarketError('No single lot has that many free shots.');
  const escrow: BountyEscrow = { id: marketId('esc', now), bountyId, lotId: lot.id, systemId, shots, atMs: now };
  return {
    state: {
      ...state,
      lots: state.lots.map((l) => (l.id === lot.id ? { ...l, escrowedShots: l.escrowedShots + shots } : l)),
      escrows: [escrow, ...state.escrows],
      fills: pushFill(state, {
        id: marketId('fill', now),
        side: 'use',
        venue: 'bounty',
        systemId,
        shots,
        per1kCents: lot.costPer1kCents,
        grossCents: costForShots(shots, lot.costPer1kCents),
        feeCents: 0,
        netCents: costForShots(shots, lot.costPer1kCents),
        counterparty: `Bounty ${bountyId}`,
        atMs: now,
        note: 'Escrowed until the bounty is awarded or refunded',
      }),
    },
    escrow,
  };
}

/** Refund puts the shots back; award transfers them to the solver (they leave your holdings). */
export function settleBountyEscrow(
  state: QpuMarketState,
  escrowId: string,
  outcome: 'refund' | 'award',
): QpuMarketState {
  const escrow = state.escrows.find((e) => e.id === escrowId);
  if (!escrow) return state;
  const lots = state.lots
    .map((l) =>
      l.id === escrow.lotId
        ? {
            ...l,
            escrowedShots: Math.max(0, l.escrowedShots - escrow.shots),
            shots: outcome === 'award' ? l.shots - escrow.shots : l.shots,
          }
        : l,
    )
    .filter((l) => l.shots > 0);
  return { ...state, lots, escrows: state.escrows.filter((e) => e.id !== escrowId) };
}

export interface HoldingSummary {
  systemId: string;
  shots: number;
  available: number;
  listed: number;
  escrowed: number;
  costCents: Cents;
  /** Mark-to-market at the best bid (what you could get right now). */
  liquidationCents: Cents;
  /** Mark at spot (what it would cost to rebuy). */
  replacementCents: Cents;
}

export function summarizeHoldings(state: QpuMarketState, now = Date.now()): HoldingSummary[] {
  const bySystem = new Map<string, HoldingSummary>();
  for (const lot of state.lots) {
    const cur =
      bySystem.get(lot.systemId) ??
      ({
        systemId: lot.systemId,
        shots: 0,
        available: 0,
        listed: 0,
        escrowed: 0,
        costCents: 0,
        liquidationCents: 0,
        replacementCents: 0,
      } as HoldingSummary);
    cur.shots += lot.shots;
    cur.available += availableShots(lot);
    cur.listed += lot.listedShots;
    cur.escrowed += lot.escrowedShots;
    cur.costCents += costForShots(lot.shots, lot.costPer1kCents);
    bySystem.set(lot.systemId, cur);
  }
  for (const h of bySystem.values()) {
    const sys = QPU_SYSTEM_BY_ID[h.systemId];
    if (!sys) continue;
    const bids = syntheticLiquidity(sys, now).bids;
    const best = Math.max(...bids.map((b) => b.bidPer1kCents));
    h.liquidationCents = costForShots(h.shots, best);
    h.replacementCents = costForShots(h.shots, spotAllInPer1kCents(sys));
  }
  return [...bySystem.values()].sort((a, b) => b.shots - a.shots);
}

/** One-time move from the old per-system "k held" map into real lots. */
export function migrateLegacyHeld(legacy: Record<string, unknown>, now = Date.now()): QpuMarketState {
  const state = emptyMarketState();
  for (const [systemId, raw] of Object.entries(legacy)) {
    const sys = QPU_SYSTEM_BY_ID[systemId];
    const k = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 0;
    if (!sys || k <= 0) continue;
    state.lots.push({
      id: marketId('lot', now),
      systemId,
      shots: Math.min(500, k) * 1000,
      listedShots: 0,
      escrowedShots: 0,
      costPer1kCents: spotAllInPer1kCents(sys),
      source: 'legacy',
      acquiredAtMs: now,
    });
  }
  return state;
}

export function sanitizeMarketState(raw: unknown): QpuMarketState {
  const s = emptyMarketState();
  if (!raw || typeof raw !== 'object') return s;
  const r = raw as Partial<QpuMarketState>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  s.lots = (Array.isArray(r.lots) ? r.lots : [])
    .filter((l): l is AllocationLot => !!l && typeof l.id === 'string' && !!QPU_SYSTEM_BY_ID[l.systemId])
    .map((l) => {
      const shots = clampShots(num(l.shots));
      const listed = Math.min(shots, clampShots(num(l.listedShots)));
      const escrowed = Math.min(shots - listed, clampShots(num(l.escrowedShots)));
      return { ...l, shots, listedShots: listed, escrowedShots: escrowed, costPer1kCents: Math.max(0, num(l.costPer1kCents)) };
    })
    .filter((l) => l.shots > 0);
  s.listings = (Array.isArray(r.listings) ? r.listings : []).filter(
    (l): l is MarketListing => !!l && typeof l.id === 'string' && l.seller === 'you' && num(l.shots) > 0,
  );
  s.fills = (Array.isArray(r.fills) ? r.fills : []).filter((f): f is MarketFill => !!f && typeof f.id === 'string').slice(0, MAX_FILLS);
  s.escrows = (Array.isArray(r.escrows) ? r.escrows : []).filter((e): e is BountyEscrow => !!e && typeof e.id === 'string');
  s.creditCents = Math.max(0, Math.round(num(r.creditCents)));
  // Listings must be backed by reserved shots; drop any that are not.
  const listedBySys = new Map<string, number>();
  for (const l of s.lots) listedBySys.set(l.systemId, (listedBySys.get(l.systemId) ?? 0) + l.listedShots);
  s.listings = s.listings.filter((l) => {
    const left = listedBySys.get(l.systemId) ?? 0;
    if (left < l.shots) return false;
    listedBySys.set(l.systemId, left - l.shots);
    return true;
  });
  // ...and reserved shots with no listing behind them go back to available, so they are never stuck.
  const orphaned = new Map(listedBySys);
  s.lots = s.lots.map((l) => {
    const extra = Math.min(l.listedShots, orphaned.get(l.systemId) ?? 0);
    if (extra <= 0) return l;
    orphaned.set(l.systemId, (orphaned.get(l.systemId) ?? 0) - extra);
    return { ...l, listedShots: l.listedShots - extra };
  });
  return s;
}

/** Map a fleet node to a catalog system (by backend id, then provider). */
export function systemIdForBackend(backendId: string, providerId?: string): string | null {
  const b = backendId.trim().toLowerCase();
  const all = Object.values(QPU_SYSTEM_BY_ID);
  const exact = all.find((s) => s.backendId.toLowerCase() === b || s.id.toLowerCase() === b);
  if (exact) return exact.id;
  if (providerId) return all.find((s) => s.providerId === providerId && s.availability !== 'upcoming')?.id ?? null;
  return null;
}
