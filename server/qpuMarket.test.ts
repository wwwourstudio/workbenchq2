import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { QPU_CATALOG_SYSTEMS } from '../src/engine/qpuCatalogAndPricing.ts';
import {
  applyOwnListingFill,
  buildOrderBook,
  buyListing,
  buySpot,
  cancelListing,
  consumeForDispatch,
  emptyMarketState,
  feeSplit,
  listForResale,
  migrateLegacyHeld,
  payFillWithCredit,
  pledgeHoldingToBounty,
  sanitizeMarketState,
  sellToBid,
  settleBountyEscrow,
  spotAllInPer1kCents,
  summarizeHoldings,
  syntheticLiquidity,
  systemIdForBackend,
  totalAvailable,
  wholesalePer1kCents,
} from '../src/engine/qpuMarket.ts';
import { createQpuMarketRouter } from './qpuMarketRouter.ts';

/**
 * The QPU marketplace ledger: buying gives holdings, holdings can be listed,
 * sold back, spent by the orchestrator or escrowed for a bounty, and shots are
 * never created or lost along the way. Money is simulated cents.
 */

const sys = QPU_CATALOG_SYSTEMS.find((s) => s.availability !== 'upcoming')!;
const T0 = 1_765_000_000_000;

describe('QPU market ledger', () => {
  test('spot buy charges the all-in price with the 25% platform split', () => {
    const { state, fill } = buySpot(emptyMarketState(), sys, 4000, T0);
    assert.equal(totalAvailable(state, sys.id), 4000);
    assert.equal(fill.per1kCents, spotAllInPer1kCents(sys));
    assert.equal(fill.grossCents, Math.round(4 * spotAllInPer1kCents(sys)));
    assert.equal(fill.feeCents + fill.netCents, fill.grossCents);
    assert.equal(fill.feeCents, feeSplit(fill.grossCents, 2500).fee);
  });

  test('listing reserves shots, a remote fill burns them and credits proceeds less 5%', () => {
    let s = buySpot(emptyMarketState(), sys, 5000, T0).state;
    const listed = listForResale(s, sys.id, 3000, 120, 'you', T0 + 1);
    s = listed.state;
    assert.equal(totalAvailable(s, sys.id), 2000);
    assert.throws(() => sellToBid(s, syntheticLiquidity(sys, T0).bids[0], 2500, T0));
    const sold = applyOwnListingFill(s, listed.listing.id, 1000, 'Holder #abc', T0 + 2);
    s = sold.state;
    assert.equal(sold.fill?.grossCents, 120);
    assert.equal(sold.fill?.feeCents, 6);
    assert.equal(s.creditCents, 114);
    assert.equal(s.listings[0].shots, 2000);
    assert.equal(summarizeHoldings(s, T0)[0].shots, 4000);
    s = cancelListing(s, listed.listing.id);
    assert.equal(totalAvailable(s, sys.id), 4000);
    assert.equal(s.listings.length, 0);
  });

  test('sell-back pays the provider bid FIFO and never sells more than you hold', () => {
    let s = buySpot(emptyMarketState(), sys, 2000, T0).state;
    const bid = syntheticLiquidity(sys, T0).bids.find((b) => b.bidder === 'provider_pool')!;
    assert.equal(bid.bidPer1kCents, wholesalePer1kCents(sys));
    s = sellToBid(s, bid, 1500, T0).state;
    assert.equal(totalAvailable(s, sys.id), 500);
    assert.equal(s.creditCents, Math.round(1.5 * wholesalePer1kCents(sys)));
    assert.throws(() => sellToBid(s, bid, 501, T0), /Not enough/);
  });

  test('buying a peer listing creates a resale lot; your own listing is refused', () => {
    const book = buildOrderBook(
      sys,
      [{ id: 'ask_peer1', systemId: sys.id, seller: 'peer', sellerTag: 'Holder #1', shots: 2000, askPer1kCents: 50, createdAtMs: T0 }],
      T0,
    );
    assert.equal(book.asks[0].id, 'ask_peer1');
    assert.equal(book.asks.at(-1)?.seller, 'provider');
    assert.ok(book.resaleDiscountPct > 0);
    const { state, lot, fill } = buyListing(emptyMarketState(), book.asks[0], 5000, T0);
    assert.equal(lot.shots, 2000, 'cannot buy more than the listing holds');
    assert.equal(lot.source, 'resale');
    assert.equal(fill.feeCents, 5);
    assert.equal(totalAvailable(state, sys.id), 2000);
    assert.throws(() => buyListing(state, { ...book.asks[0], seller: 'you' }, 1, T0), /own listing/);
  });

  test('the orchestrator spends holdings first and reports the unfunded rest', () => {
    let s = buySpot(emptyMarketState(), sys, 1000, T0).state;
    s = buySpot(s, sys, 1000, T0 + 5).state;
    const out = consumeForDispatch(s, [{ systemId: sys.id, shots: 1500 }, { systemId: 'nope', shots: 10 }], T0 + 9);
    assert.deepEqual(
      out.funding.map((f) => [f.fundedShots, f.unfundedShots]),
      [
        [1500, 0],
        [0, 10],
      ],
    );
    assert.equal(out.state.lots.length, 1, 'oldest lot is used up first');
    assert.equal(out.state.lots[0].acquiredAtMs, T0 + 5);
    assert.equal(totalAvailable(out.state, sys.id), 500);
  });

  test('bounty escrow locks shots; refund returns them, award removes them', () => {
    let s = buySpot(emptyMarketState(), sys, 3000, T0).state;
    const p = pledgeHoldingToBounty(s, sys.id, 'kot-1', 2000, T0);
    s = p.state;
    assert.equal(totalAvailable(s, sys.id), 1000);
    assert.equal(settleBountyEscrow(s, p.escrow.id, 'refund').lots[0].shots, 3000);
    const awarded = settleBountyEscrow(s, p.escrow.id, 'award');
    assert.equal(totalAvailable(awarded, sys.id), 1000);
    assert.equal(awarded.escrows.length, 0);
  });

  test('legacy "k held" map migrates into lots and bad stored state is cleaned', () => {
    const s = migrateLegacyHeld({ [sys.id]: 3, bogus: 9 }, T0);
    assert.equal(totalAvailable(s, sys.id), 3000);
    const dirty = sanitizeMarketState({
      ...s,
      lots: [...s.lots, { id: 'x', systemId: 'nope', shots: 5 }],
      listings: [{ id: 'ask_orphan1', systemId: sys.id, seller: 'you', shots: 999, askPer1kCents: 1 }],
      creditCents: -5,
    });
    assert.equal(dirty.lots.length, 1);
    assert.equal(dirty.listings.length, 0, 'listing without reserved shots is dropped');
    assert.equal(dirty.creditCents, 0);
  });

  test('wallet credit pays a buy first and the fill records how much', () => {
    let s = buySpot(emptyMarketState(), sys, 2000, T0).state;
    s = sellToBid(s, syntheticLiquidity(sys, T0).bids.find((b) => b.bidder === 'provider_pool')!, 2000, T0).state;
    const credit = s.creditCents;
    const bought = buySpot(s, sys, 1000, T0 + 1);
    const paid = payFillWithCredit(bought.state, bought.fill);
    assert.equal(paid.fill.creditUsedCents, Math.min(credit, bought.fill.grossCents));
    assert.equal(paid.state.creditCents, credit - (paid.fill.creditUsedCents ?? 0));
    assert.equal(paid.state.fills[0].creditUsedCents, paid.fill.creditUsedCents);
  });

  test('fleet backends map to catalog systems', () => {
    assert.equal(systemIdForBackend(sys.backendId), sys.id);
    assert.equal(systemIdForBackend('unknown-backend'), null);
  });
});

describe('QPU market order book API', () => {
  let base = '';
  let server: ReturnType<express.Express['listen']>;
  let who: string | null = null;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/qpu/market', createQpuMarketRouter({ identify: async () => (who ? { uid: who } : null), now: () => T0 }));
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/qpu/market`;
  });
  after(() => server.close());

  const call = async (method: string, p: string, body?: unknown) => {
    const r = await fetch(`${base}${p}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, json: (await r.json()) as Record<string, any> };
  };

  test('list, see it in the book, fill it as someone else, seller collects the sale once', async () => {
    who = null;
    assert.equal((await call('POST', '/listings', { systemId: sys.id, shots: 1000, askPer1kCents: 90 })).status, 401);

    who = 'seller';
    const listed = await call('POST', '/listings', { systemId: sys.id, shots: 3000, askPer1kCents: 90, listingId: 'ask_abc123' });
    assert.equal(listed.status, 200);
    assert.equal(listed.json.listing.id, 'ask_abc123');
    assert.match(listed.json.listing.sellerTag, /^Holder #[0-9a-f]{6}$/);

    const ownBook = await call('GET', `/book?systemId=${sys.id}`);
    assert.equal(ownBook.json.book.asks[0].seller, 'you');
    assert.equal((await call('POST', '/fill', { listingId: 'ask_abc123', shots: 1 })).status, 400);

    who = 'buyer';
    const book = await call('GET', `/book?systemId=${sys.id}`);
    assert.equal(book.json.book.asks[0].seller, 'peer');
    assert.equal(book.json.book.asks[0].askPer1kCents, 90);
    const fill = await call('POST', '/fill', { listingId: 'ask_abc123', shots: 1200 });
    assert.equal(fill.status, 200);
    assert.equal(fill.json.shots, 1200);

    who = 'seller';
    const mine = await call('GET', '/mine');
    assert.equal(mine.json.listings[0].shots, 1800);
    assert.equal(mine.json.sales[0].shots, 1200);
    assert.equal((await call('GET', '/mine')).json.sales.length, 0, 'sales are delivered once');

    who = 'buyer';
    assert.equal((await call('DELETE', '/listings/ask_abc123')).status, 403);
    who = 'seller';
    assert.equal((await call('DELETE', '/listings/ask_abc123')).status, 200);
    assert.equal((await call('GET', '/mine')).json.listings.length, 0);
  });
});

describe('QPU market hardening', () => {
  test('reserved shots with no listing behind them are released on load', () => {
    let s = buySpot(emptyMarketState(), sys, 4000, T0).state;
    s = listForResale(s, sys.id, 3000, 100, 'You', T0).state;
    const broken = { ...s, listings: [] };
    const fixed = sanitizeMarketState(JSON.parse(JSON.stringify(broken)));
    assert.equal(fixed.lots.reduce((a, l) => a + l.listedShots, 0), 0);
    assert.equal(totalAvailable(fixed, sys.id), 4000);
    // A healthy state keeps its reservation.
    const kept = sanitizeMarketState(JSON.parse(JSON.stringify(s)));
    assert.equal(totalAvailable(kept, sys.id), 1000);
  });

  test('fill refuses a price above what the buyer reviewed; stale and excess listings are dropped', async () => {
    let clock = T0;
    let who: string | null = 'seller';
    const app = express();
    app.use(express.json());
    app.use(
      '/m',
      createQpuMarketRouter({
        identify: async () => (who ? { uid: who } : null),
        now: () => clock,
        maxTotalListings: 2,
        listingTtlMs: 1000,
      }),
    );
    const srv = app.listen(0);
    await new Promise((r) => srv.once('listening', r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/m`;
    const call = async (method: string, p: string, body?: unknown) => {
      const r = await fetch(`${url}${p}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, json: (await r.json()) as Record<string, any> };
    };
    try {
      assert.equal((await call('POST', '/listings', { systemId: sys.id, shots: 1000, askPer1kCents: 120, listingId: 'ask_px0001' })).status, 200);
      assert.equal((await call('POST', '/listings', { systemId: sys.id, shots: 1000, askPer1kCents: 130 })).status, 200);
      assert.equal((await call('POST', '/listings', { systemId: sys.id, shots: 1000, askPer1kCents: 140 })).status, 503, 'book cap');

      who = 'buyer';
      const tooHigh = await call('POST', '/fill', { listingId: 'ask_px0001', shots: 500, maxPer1kCents: 110 });
      assert.equal(tooHigh.status, 409);
      const ok = await call('POST', '/fill', { listingId: 'ask_px0001', shots: 500, maxPer1kCents: 120 });
      assert.equal(ok.status, 200);

      clock += 2000;
      assert.equal((await call('GET', `/book?systemId=${sys.id}`)).json.book.asks.filter((a: any) => a.seller === 'peer').length, 0, 'expired');
    } finally {
      srv.close();
    }
  });
});
