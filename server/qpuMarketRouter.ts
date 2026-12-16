import crypto from 'crypto';
import express from 'express';
import { QPU_SYSTEM_BY_ID } from '../src/engine/qpuCatalogAndPricing.ts';
import { buildOrderBook, MAX_SHOTS_PER_ORDER, type MarketListing } from '../src/engine/qpuMarket.ts';

/**
 * Shared peer-to-peer order book for QPU shot allocations.
 *
 * Money is simulated (no payment provider). The server only keeps what a
 * market needs: system id, shot count, ask price and an anonymous seller tag.
 * Holdings and wallets stay on each user's device; when a buyer fills a
 * listing the seller's device collects the sale from GET /mine and settles it
 * locally. In-memory, so the book resets when the server restarts.
 */
export interface QpuMarketRouterOptions {
  identify: (req: express.Request) => Promise<{ uid: string } | null>;
  limiter?: express.RequestHandler;
  now?: () => number;
  maxOpenPerUser?: number;
  /** Card payments on: paid listings join the book and simulated buys/listings are refused. */
  paid?: {
    listingsFor(systemId: string): Promise<Array<{ id: string; ownerUid: string; sellerTag: string; systemId: string; shots: number; askPer1kCents: number; createdAtMs: number; lotId: string }>>;
  };
  /** Cap on the whole book, so one server can't be filled up. */
  maxTotalListings?: number;
  /** Listings older than this drop off the book (the seller's device re-posts live ones). */
  listingTtlMs?: number;
  /** Live SSE broadcast hook fired on every orderbook mutation. */
  onBroadcast?: (evt: { kind: 'listed' | 'canceled' | 'filled'; systemId: string; listingId: string; shots?: number }) => void;
}

interface StoredListing extends MarketListing {
  ownerUid: string;
}
interface SaleEvent {
  listingId: string;
  shots: number;
  buyerTag: string;
  atMs: number;
}

export function anonTag(uid: string): string {
  return `Holder #${crypto.createHash('sha256').update(`wbq-market:${uid}`).digest('hex').slice(0, 6)}`;
}

export function createQpuMarketRouter(opts: QpuMarketRouterOptions): express.Router {
  const router = express.Router();
  const now = opts.now ?? (() => Date.now());
  const maxOpen = opts.maxOpenPerUser ?? 20;
  const maxTotal = opts.maxTotalListings ?? 5000;
  const ttl = opts.listingTtlMs ?? 7 * 86_400_000;
  const prune = () => {
    const cutoff = now() - ttl;
    for (const [id, l] of listings) if (l.createdAtMs < cutoff) listings.delete(id);
  };
  const listings = new Map<string, StoredListing>();
  const sales = new Map<string, SaleEvent[]>();
  const limit: express.RequestHandler = opts.limiter ?? ((_req, _res, next) => next());

  const publicView = (l: StoredListing, viewerUid: string | null): MarketListing => ({
    id: l.id,
    systemId: l.systemId,
    seller: viewerUid && l.ownerUid === viewerUid ? 'you' : 'peer',
    sellerTag: l.sellerTag,
    shots: l.shots,
    askPer1kCents: l.askPer1kCents,
    createdAtMs: l.createdAtMs,
  });

  router.get('/book', limit, async (req, res) => {
    const systemId = typeof req.query.systemId === 'string' ? req.query.systemId : '';
    const sys = QPU_SYSTEM_BY_ID[systemId];
    if (!sys) {
      res.status(400).json({ error: 'Unknown QPU system.' });
      return;
    }
    prune();
    const viewer = await opts.identify(req).catch(() => null);
    const asks = [...listings.values()]
      .filter((l) => l.systemId === systemId)
      .map((l) => publicView(l, viewer?.uid ?? null));
    if (opts.paid) {
      for (const l of await opts.paid.listingsFor(systemId).catch(() => [])) {
        if (l.shots <= 0) continue;
        asks.push({
          id: l.id,
          systemId: l.systemId,
          lotId: viewer?.uid === l.ownerUid ? l.lotId : undefined,
          seller: viewer?.uid === l.ownerUid ? 'you' : 'peer',
          sellerTag: l.sellerTag,
          shots: l.shots,
          askPer1kCents: l.askPer1kCents,
          createdAtMs: l.createdAtMs,
        });
      }
    }
    res.json({ ok: true, book: buildOrderBook(sys, asks, now()) });
  });

  router.post('/listings', limit, async (req, res) => {
    if (opts.paid) {
      res.status(409).json({ error: 'List shots you own through Billing: card payments are on.', paymentsEnabled: true });
      return;
    }
    const user = await opts.identify(req).catch(() => null);
    if (!user) {
      res.status(401).json({ error: 'Sign in to list shots for resale.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const sys = QPU_SYSTEM_BY_ID[typeof body.systemId === 'string' ? body.systemId : ''];
    const shots = Math.floor(Number(body.shots));
    const ask = Math.round(Number(body.askPer1kCents));
    if (!sys || !Number.isFinite(shots) || shots < 1 || shots > MAX_SHOTS_PER_ORDER) {
      res.status(400).json({ error: 'Invalid system or shot count.' });
      return;
    }
    if (!Number.isFinite(ask) || ask < 1 || ask > 1_000_000) {
      res.status(400).json({ error: 'Invalid ask price.' });
      return;
    }
    prune();
    if (listings.size >= maxTotal) {
      res.status(503).json({ error: 'The resale book is full right now. Try again later.' });
      return;
    }
    const open = [...listings.values()].filter((l) => l.ownerUid === user.uid).length;
    if (open >= maxOpen) {
      res.status(429).json({ error: `You already have ${maxOpen} open listings.` });
      return;
    }
    const rawId = typeof body.listingId === 'string' ? body.listingId : '';
    const id = /^[a-z]+_[a-z0-9]{4,40}$/.test(rawId) && !listings.has(rawId) ? rawId : `ask_${crypto.randomUUID().slice(0, 12)}`;
    const stored: StoredListing = {
      id,
      systemId: sys.id,
      seller: 'peer',
      sellerTag: anonTag(user.uid),
      shots,
      askPer1kCents: ask,
      createdAtMs: now(),
      ownerUid: user.uid,
    };
    listings.set(id, stored);
    opts.onBroadcast?.({ kind: 'listed', systemId: sys.id, listingId: id, shots });
    res.json({ ok: true, listing: publicView(stored, user.uid) });
  });

  router.delete('/listings/:id', limit, async (req, res) => {
    const user = await opts.identify(req).catch(() => null);
    if (!user) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const l = listings.get(req.params.id);
    if (l && l.ownerUid !== user.uid) {
      res.status(403).json({ error: 'Not your listing.' });
      return;
    }
    listings.delete(req.params.id);
    if (l) {
      opts.onBroadcast?.({ kind: 'canceled', systemId: l.systemId, listingId: l.id });
    }
    res.json({ ok: true });
  });

  router.post('/fill', limit, async (req, res) => {
    if (opts.paid) {
      res.status(409).json({ error: 'Card payments are on: buy resale shots through checkout.', paymentsEnabled: true });
      return;
    }
    const user = await opts.identify(req).catch(() => null);
    if (!user) {
      res.status(401).json({ error: 'Sign in to buy resale shots.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const l = listings.get(typeof body.listingId === 'string' ? body.listingId : '');
    if (!l) {
      res.status(404).json({ error: 'That listing is gone. Refresh the book.' });
      return;
    }
    if (l.ownerUid === user.uid) {
      res.status(400).json({ error: 'That is your own listing.' });
      return;
    }
    // Price guard: never fill above the price the buyer reviewed.
    const maxPrice = Math.round(Number(body.maxPer1kCents));
    if (Number.isFinite(maxPrice) && maxPrice > 0 && l.askPer1kCents > maxPrice) {
      res.status(409).json({ error: 'That ask changed since you reviewed it. Nothing was charged; review the new price.' });
      return;
    }
    const want = Math.floor(Number(body.shots));
    const shots = Math.min(l.shots, Number.isFinite(want) && want > 0 ? want : l.shots);
    const snapshot = publicView(l, user.uid);
    l.shots -= shots;
    if (l.shots <= 0) listings.delete(l.id);
    const queue = sales.get(l.ownerUid) ?? [];
    queue.push({ listingId: l.id, shots, buyerTag: anonTag(user.uid), atMs: now() });
    sales.set(l.ownerUid, queue.slice(-200));
    opts.onBroadcast?.({ kind: 'filled', systemId: l.systemId, listingId: l.id, shots });
    res.json({ ok: true, listing: snapshot, shots });
  });

  /** Your open listings plus sales since your last call (delivered once). */
  router.get('/mine', limit, async (req, res) => {
    const user = await opts.identify(req).catch(() => null);
    if (!user) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const mine = [...listings.values()].filter((l) => l.ownerUid === user.uid).map((l) => publicView(l, user.uid));
    const delivered = sales.get(user.uid) ?? [];
    sales.delete(user.uid);
    res.json({ ok: true, listings: mine, sales: delivered });
  });

  return router;
}
