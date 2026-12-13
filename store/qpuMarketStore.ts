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
    };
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
