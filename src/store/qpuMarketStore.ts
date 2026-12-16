import { useSyncExternalStore } from 'react';
import { buildApiHeaders } from '../lib/authHeaders';
import { QPU_SYSTEM_BY_ID } from '../engine/qpuCatalogAndPricing';
import {
  applyOwnListingFill,
  buildOrderBook,
  buyListing,
  buySpot,
  cancelListing,
  consumeForDispatch,
  emptyMarketState,
  listForResale,
  MarketError,
  migrateLegacyHeld,
  payFillWithCredit,
  pledgeHoldingToBounty,
  sanitizeMarketState,
  sellToBid,
  settleBountyEscrow,
  totalAvailable,
  type DispatchDemand,
  type DispatchFunding,
  type MarketBid,
  type MarketFill,
  type MarketListing,
  type OrderBook,
  type QpuMarketState,
} from '../engine/qpuMarket';
import type { QpuCatalogSystem } from '../types/workbench';
import { auth } from '../lib/firebase';
import {
  cancelResaleListing,
  consumeHeldShots,
  getHoldings,
  getMyResaleListings,
  getPaymentsConfig,
  listShotsForResale,
  type PaidReceipt,
} from '../services/paymentsService';
import { liveSseClient } from '../engine/liveSseClient';

/**
 * Browser-side owner of the QPU market ledger. Holdings, wallet credit and
 * history live only on this device (localStorage); the server sees order-book
 * entries and simulated settlement receipts, never your work.
 */
const STORAGE_SLOT = 'wb_qpu_market_v1';
const LEGACY_SLOT = 'wb_qpu_held_shots_v1';

export interface QpuMarketSnapshot {
  market: QpuMarketState;
  books: Record<string, OrderBook>;
  lastSyncMs: number | null;
  /**
   * Card payments are on (PayPal): holdings and listings are owned on the server ledger and this
   * device mirrors them; buys go through card checkout, not the simulated wallet.
   */
  paid: boolean;
}

function load(): QpuMarketState {
  try {
    const raw = window.localStorage.getItem(STORAGE_SLOT);
    if (raw) return sanitizeMarketState(JSON.parse(raw));
    const legacy = window.localStorage.getItem(LEGACY_SLOT);
    if (legacy) {
      const migrated = migrateLegacyHeld(JSON.parse(legacy) as Record<string, unknown>);
      window.localStorage.setItem(STORAGE_SLOT, JSON.stringify(migrated));
      window.localStorage.removeItem(LEGACY_SLOT);
      return migrated;
    }
  } catch {
    // corrupted storage: start clean
  }
  return emptyMarketState();
}

async function postJson<T>(url: string, body: unknown, method = 'POST'): Promise<T> {
  const resp = await fetch(url, {
    method,
    headers: await buildApiHeaders(),
    body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(body),
  });
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) throw new MarketError(data.error || `Request failed (${resp.status}).`);
  return data;
}

class QpuMarketStore {
  private snap: QpuMarketSnapshot;
  private listeners = new Set<() => void>();

  constructor() {
    this.snap = {
      market: typeof window === 'undefined' ? emptyMarketState() : load(),
      books: {},
      lastSyncMs: null,
      paid: false,
    };
    // Another tab changed the ledger: adopt it, so two tabs can't spend the same shots twice.
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key !== STORAGE_SLOT || e.newValue == null) return;
        try {
          this.snap = { ...this.snap, market: sanitizeMarketState(JSON.parse(e.newValue)) };
          this.listeners.forEach((fn) => fn());
        } catch {
          // ignore malformed writes
        }
      });
    }
    if (typeof window !== 'undefined') {
      void getPaymentsConfig().then((cfg) => {
        if (!cfg.enabled) return;
        this.set({ paid: true });
        auth.onAuthStateChanged(() => void this.syncServerHoldings());
      });
      liveSseClient.onTopic('market', (evt) => {
        const systemId = typeof evt.payload?.systemId === 'string' ? evt.payload.systemId : null;
        if (systemId) {
          void this.refreshBook(systemId);
        }
      });
    }
  }

  /** Paid mode: mirror the server-owned lots and listings onto this device. */
  async syncServerHoldings(): Promise<void> {
    if (!this.snap.paid || !auth.currentUser) return;
    try {
      const [lots, listings] = await Promise.all([getHoldings(), getMyResaleListings()]);
      this.commit({
        ...this.snap.market,
        lots: lots.map((l) => ({
          id: l.id,
          systemId: l.systemId,
          shots: l.shots,
          listedShots: l.listedShots,
          escrowedShots: 0,
          costPer1kCents: l.costPer1kCents,
          source: l.source === 'bounty_award' ? 'bounty_award' : l.source,
          acquiredAtMs: l.acquiredAtMs,
        })),
        listings: listings.map((l) => ({ ...l })),
      });
    } catch {
      // offline or signed out: keep the last mirror
    }
  }

  /** Paid mode: a card checkout for shots finished. Record the fill and refresh the mirror. */
  async recordPaidBuy(sys: QpuCatalogSystem, shots: number, venue: 'spot' | 'resale', receipt: PaidReceipt, counterparty: string): Promise<MarketFill> {
    const fill: MarketFill = {
      id: receipt.orderId,
      side: 'buy',
      venue,
      systemId: sys.id,
      shots,
      per1kCents: Math.round((receipt.amountCents * 1000) / Math.max(1, shots)),
      grossCents: receipt.amountCents,
      feeCents: venue === 'spot' ? receipt.feeCents : 0,
      netCents: receipt.amountCents - (venue === 'spot' ? receipt.feeCents : 0),
      counterparty,
      atMs: receipt.atMs,
      note: receipt.card?.last4 ? `Paid by ${receipt.card.brand ?? 'card'} •••• ${receipt.card.last4} via PayPal` : 'Paid by card via PayPal',
    };
    this.commit({ ...this.snap.market, fills: [fill, ...this.snap.market.fills].slice(0, 60) });
    await this.syncServerHoldings();
    void this.refreshBook(sys.id);
    return fill;
  }

  getSnapshot = (): QpuMarketSnapshot => this.snap;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<QpuMarketSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    if (patch.market) {
      try {
        window.localStorage.setItem(STORAGE_SLOT, JSON.stringify(patch.market));
      } catch {
        // storage full or blocked: keep in memory
      }
    }
    this.listeners.forEach((fn) => fn());
  }

  private commit(market: QpuMarketState): void {
    this.set({ market });
  }

  heldShots(systemId: string): number {
    return this.snap.market.lots.filter((l) => l.systemId === systemId).reduce((a, l) => a + l.shots, 0);
  }

  availableShots(systemId: string): number {
    return totalAvailable(this.snap.market, systemId);
  }

  /** Book for one system: server peer listings when reachable, otherwise your own listings plus simulated liquidity. */
  bookFor(sys: QpuCatalogSystem): OrderBook {
    return (
      this.snap.books[sys.id] ??
      buildOrderBook(
        sys,
        this.snap.market.listings.filter((l) => l.systemId === sys.id),
      )
    );
  }

  async refreshBook(systemId: string): Promise<OrderBook | null> {
    const sys = QPU_SYSTEM_BY_ID[systemId];
    if (!sys) return null;
    try {
      const data = await postJson<{ book: OrderBook }>(
        `/api/qpu/market/book?systemId=${encodeURIComponent(systemId)}`,
        null,
        'GET',
      );
      this.set({ books: { ...this.snap.books, [systemId]: data.book } });
      return data.book;
    } catch {
      return this.bookFor(sys);
    }
  }

  /** Spot buy from the provider (or fill the best resale ask when one is cheaper and `listing` is given). */
  async buy(sys: QpuCatalogSystem, shots: number, listing?: MarketListing): Promise<MarketFill> {
    if (listing && listing.seller !== 'provider') {
      if (listing.seller === 'peer') {
        const data = await postJson<{ listing: MarketListing; shots: number }>('/api/qpu/market/fill', {
          listingId: listing.id,
          shots,
          maxPer1kCents: listing.askPer1kCents,
        });
        const res = buyListing(this.snap.market, data.listing, data.shots);
        const paid = payFillWithCredit(res.state, res.fill);
        this.commit(paid.state);
        void this.refreshBook(sys.id);
        return paid.fill;
      }
      // Simulated market-maker ask: settle locally.
      const res = buyListing(this.snap.market, listing, shots);
      const paid = payFillWithCredit(res.state, res.fill);
      this.commit(paid.state);
      return paid.fill;
    }
    // Spot: the server records the 25/75 settlement receipt (simulated), then the lot is yours.
    await postJson('/api/qpu/purchase-tokens', {
      packId: 'custom_qpu_bundle',
      selectedSystemIds: [sys.id],
      shotThousands: Math.max(1, Math.ceil(shots / 1000)),
      problemQuery: `Spot buy: ${shots.toLocaleString()} shots on ${sys.name}`,
      currentPaygBalance: 0,
    });
    const res = buySpot(this.snap.market, sys, shots);
    const paid = payFillWithCredit(res.state, res.fill);
    this.commit(paid.state);
    return paid.fill;
  }

  /** Instant sale into the best bid. Proceeds become wallet credit. */
  async sellNow(sys: QpuCatalogSystem, shots: number, bid?: MarketBid): Promise<MarketFill> {
    const best = bid ?? this.bookFor(sys).bids[0];
    if (!best) throw new MarketError('No bids right now.');
    if (this.availableShots(sys.id) < shots) {
      throw new MarketError('Not enough free shots. Cancel a listing or buy more first.');
    }
    if (best.bidder === 'provider_pool') {
      await postJson('/api/qpu/sell-tokens', {
        systemId: sys.id,
        shotThousands: Math.max(1, Math.ceil(shots / 1000)),
        heldShotThousands: Math.ceil(this.availableShots(sys.id) / 1000),
        currentPaygBalance: 0,
      });
    }
    const res = sellToBid(this.snap.market, best, shots);
    this.commit(res.state);
    return res.fill;
  }

  async list(sys: QpuCatalogSystem, shots: number, askPer1kCents: number): Promise<MarketListing> {
    if (this.snap.paid) {
      const lot = this.snap.market.lots
        .filter((l) => l.systemId === sys.id)
        .sort((a, b) => b.shots - b.listedShots - (a.shots - a.listedShots))[0];
      const free = lot ? lot.shots - lot.listedShots : 0;
      if (!lot || free < shots) {
        throw new MarketError(free > 0 ? `List up to ${free.toLocaleString('en-US')} shots from one purchase at a time.` : 'You have no unlisted shots on this QPU.');
      }
      const r = await listShotsForResale(lot.id, shots, askPer1kCents);
      await this.syncServerHoldings();
      void this.refreshBook(sys.id);
      return this.snap.market.listings.find((l) => l.id === r.listing.id) ?? ({ id: r.listing.id, systemId: sys.id, seller: 'you', sellerTag: 'You', shots, askPer1kCents, createdAtMs: Date.now() } as MarketListing);
    }
    const res = listForResale(this.snap.market, sys.id, shots, askPer1kCents, 'You');
    try {
      await postJson('/api/qpu/market/listings', {
        systemId: sys.id,
        shots,
        askPer1kCents,
        listingId: res.listing.id,
      });
    } catch (err) {
      throw err instanceof Error ? err : new MarketError('Could not post the listing.');
    }
    this.commit(res.state);
    void this.refreshBook(sys.id);
    return res.listing;
  }

  async cancel(listingId: string): Promise<void> {
    const listing = this.snap.market.listings.find((l) => l.id === listingId);
    if (this.snap.paid) {
      await cancelResaleListing(listingId);
      await this.syncServerHoldings();
      if (listing) void this.refreshBook(listing.systemId);
      return;
    }
    await this.syncMine();
    try {
      await postJson(`/api/qpu/market/listings/${encodeURIComponent(listingId)}`, null, 'DELETE');
    } catch {
      // Server may have restarted and forgotten it; cancel locally anyway.
    }
    this.commit(cancelListing(this.snap.market, listingId));
    if (listing) void this.refreshBook(listing.systemId);
  }

  /** Collect sales of your listings made while you were away. */
  async syncMine(): Promise<MarketFill[]> {
    if (this.snap.paid) {
      // Sales settle on the server (seller's balance); just refresh the mirror.
      await this.syncServerHoldings();
      return [];
    }
    try {
      const data = await postJson<{
        listings: MarketListing[];
        sales: Array<{ listingId: string; shots: number; buyerTag: string; atMs: number }>;
      }>('/api/qpu/market/mine', null, 'GET');
      let market = this.snap.market;
      const fills: MarketFill[] = [];
      for (const sale of data.sales) {
        const res = applyOwnListingFill(market, sale.listingId, sale.shots, sale.buyerTag, sale.atMs);
        market = res.state;
        if (res.fill) fills.push(res.fill);
      }
      // Re-post local listings the server lost (restart), so they stay on the book.
      const live = new Set(data.listings.map((l) => l.id));
      for (const l of market.listings) {
        if (!live.has(l.id)) {
          void postJson('/api/qpu/market/listings', {
            systemId: l.systemId,
            shots: l.shots,
            askPer1kCents: l.askPer1kCents,
            listingId: l.id,
          }).catch(() => undefined);
        }
      }
      this.set({ market, lastSyncMs: Date.now() });
      return fills;
    } catch {
      return [];
    }
  }

  /** The orchestrator spends held shots before billing tokens. */
  fundDispatch(demands: DispatchDemand[]): DispatchFunding[] {
    const res = consumeForDispatch(this.snap.market, demands);
    this.commit(res.state);
    if (this.snap.paid) {
      // The server ledger owns paid shots: spend them there too (FIFO, same as here).
      for (const f of res.funding) if (f.fundedShots > 0) void consumeHeldShots(f.systemId, f.fundedShots).catch(() => undefined);
    }
    return res.funding;
  }

  pledgeToBounty(systemId: string, bountyId: string, shots: number) {
    const res = pledgeHoldingToBounty(this.snap.market, systemId, bountyId, shots);
    this.commit(res.state);
    return res.escrow;
  }

  settleEscrow(escrowId: string, outcome: 'refund' | 'award'): void {
    this.commit(settleBountyEscrow(this.snap.market, escrowId, outcome));
  }
}

export const qpuMarketStore = new QpuMarketStore();

export function useQpuMarket(): QpuMarketSnapshot {
  return useSyncExternalStore(qpuMarketStore.subscribe, qpuMarketStore.getSnapshot, qpuMarketStore.getSnapshot);
}
