import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, test } from 'node:test';
import express from 'express';
import { feeSplit, PLATFORM_FEE_BPS, splitProRata } from '../src/engine/paymentsCore.ts';
import { QPU_SYSTEM_BY_ID } from '../src/engine/qpuCatalogAndPricing.ts';
import { costForShots, spotAllInPer1kCents } from '../src/engine/qpuMarket.ts';
import { createKernelsRouter, createMemoryKernelStore, newKernel } from './kernelsRouter.ts';
import { createMockPayPal } from './payments/mockPayPal.ts';
import { createPayPalClient, readPayPalConfig } from './payments/paypalClient.ts';
import { createPaymentsRouter, createPayPalWebhookHandler } from './payments/paymentsRouter.ts';
import { createPaymentsService, planPeriodPriceCents, type PaymentsService } from './payments/service.ts';
import { COL, createMemoryPayStore, type PayStore } from './payments/store.ts';

/**
 * PayPal integration end to end against a local PayPal stand-in: server-side pricing, capture,
 * the ledger's fee on every transaction, memberships with saved-card renewals, QPU broker split,
 * resale with server-verified ownership, bounty escrow released only by a verified solve, refunds
 * on lapse, payouts, and signed, de-duplicated webhooks.
 */

const SPOT = Object.keys(QPU_SYSTEM_BY_ID)[0];

describe('PayPal payments', () => {
  const mock = createMockPayPal();
  let mockServer: ReturnType<express.Express['listen']>;
  let appServer: ReturnType<express.Express['listen']>;
  let base = '';
  let store: PayStore;
  let service: PaymentsService;
  let clock = Date.UTC(2026, 11, 14);
  const kernels = createMemoryKernelStore([
    newKernel({ id: 'kot-paid', title: 'Paid kernel', statement: 'Test', domain: 'q15_world_model', deadlineMs: Date.UTC(2027, 0, 1) }, 1_000),
    newKernel({ id: 'kot-lapse', title: 'Lapsing kernel', statement: 'Test', domain: 'q15_world_model', deadlineMs: Date.UTC(2026, 11, 20) }, 1_000),
  ]);

  const as = (uid: string) => ({ 'x-test-uid': uid, 'Content-Type': 'application/json' });
  async function api(uid: string | null, method: string, path: string, body?: unknown) {
    const r = await fetch(`${base}${path}`, { method, headers: uid ? as(uid) : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
  }
  /** What the browser does: create, let the card fields approve, capture. */
  async function buy(uid: string, purpose: string, params: Record<string, unknown>) {
    const created = await api(uid, 'POST', '/api/payments/orders', { purpose, params });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    return api(uid, 'POST', `/api/payments/orders/${created.data.orderId}/capture`);
  }

  before(async () => {
    mockServer = mock.app.listen(0);
    const mockBase = `http://127.0.0.1:${(mockServer.address() as AddressInfo).port}`;
    const cfg = readPayPalConfig({ PAYPAL_CLIENT_ID: 'test-client', PAYPAL_CLIENT_SECRET: 's3cret', PAYPAL_WEBHOOK_ID: 'WH-1', PAYPAL_API_BASE: mockBase } as NodeJS.ProcessEnv)!;
    const paypal = createPayPalClient(cfg);
    store = createMemoryPayStore();
    service = createPaymentsService({ store, paypal, kernels, now: () => clock, log: { info() {}, warn() {}, error() {} } });
    const identify = async (req: express.Request) => {
      const uid = req.header('x-test-uid');
      return uid ? { uid, isAdmin: uid === 'admin' } : null;
    };
    const app = express();
    app.post('/api/payments/webhook', express.raw({ type: '*/*' }), createPayPalWebhookHandler(service, paypal));
    app.use(express.json());
    app.use('/api/payments', createPaymentsRouter({ service, paypal, identify, cronSecret: 'cron-secret-123' }));
    app.use(
      '/api/kernels',
      createKernelsRouter({
        store: kernels,
        verifier: { verify: async () => ({ accepted: true }) as any },
        identify: async (req) => (req.header('x-test-uid') ? { uid: req.header('x-test-uid')! } : null),
        limiter: (_q, _s, n) => n(),
        now: () => clock,
        onSolved: (k) => service.settleSolvedKernel(k.id).then(() => undefined),
      }),
    );
    appServer = app.listen(0);
    base = `http://127.0.0.1:${(appServer.address() as AddressInfo).port}`;
  });
  after(() => {
    appServer.close();
    mockServer.close();
  });
  beforeEach(() => {
    mock.state.declineNext = false;
    mock.state.pendingNext = false;
  });

  test('config: sandbox by default, live only with PAYPAL_ENV=live, off without credentials', async () => {
    assert.equal(readPayPalConfig({} as NodeJS.ProcessEnv), null);
    assert.equal(readPayPalConfig({ PAYPAL_CLIENT_ID: 'a', PAYPAL_CLIENT_SECRET: 'b' } as NodeJS.ProcessEnv)!.apiBase, 'https://api-m.sandbox.paypal.com');
    const live = readPayPalConfig({ PAYPAL_CLIENT_ID: 'a', PAYPAL_CLIENT_SECRET: 'b', PAYPAL_ENV: 'live' } as NodeJS.ProcessEnv)!;
    assert.equal(live.env, 'live');
    assert.equal(live.apiBase, 'https://api-m.paypal.com');
    assert.equal(live.sdkUrl, 'https://www.paypal.com/web-sdk/v6/core');
    const r = await api(null, 'GET', '/api/payments/config');
    assert.equal(r.data.enabled, true);
    assert.equal(r.data.processor, 'PayPal');
    assert.equal(r.data.clientId, 'test-client');
    assert.equal(JSON.stringify(r.data).includes('s3cret'), false, 'secret never reaches the browser');
  });

  test('pro-rata split sums exactly', () => {
    const s = splitProRata(1001, { A: 1, B: 1, C: 1 });
    assert.equal(Object.values(s).reduce((a, b) => a + b, 0), 1001);
  });

  test('checkout needs sign-in and prices on the server', async () => {
    assert.equal((await api(null, 'POST', '/api/payments/orders', { purpose: 'plan', params: { tier: 'pro' } })).status, 401);
    const r = await api('u1', 'POST', '/api/payments/orders', { purpose: 'plan', params: { tier: 'pro', cycle: 'monthly', amountCents: 1 } });
    assert.equal(r.data.amountCents, planPeriodPriceCents('pro', 'monthly'));
  });

  test('plan: charged, card saved, entitlement granted, ledger books it as platform revenue', async () => {
    const r = await buy('alice', 'plan', { tier: 'pro', cycle: 'monthly' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.status, 'fulfilled');
    assert.equal(r.data.receipt.processor, 'PayPal');
    assert.equal(r.data.receipt.card.last4, '1111');
    const sub = (await api('alice', 'GET', '/api/payments/subscription')).data.subscription;
    assert.equal(sub.tier, 'pro');
    assert.equal(sub.status, 'active');
    assert.equal(sub.vaultId, undefined, 'saved card id stays on the server');
    const raw = await store.get<any>(COL.subscriptions, 'alice');
    assert.ok(raw.vaultId);
    const user = await store.get<any>(COL.users, 'alice');
    assert.equal(user.tier, 'pro');
    assert.equal(user.subscriptionStatus, 'active');
    const entry = await store.get<any>(COL.ledger, `chg_${r.data.receipt.orderId}`);
    assert.equal(entry.platformCents, planPeriodPriceCents('pro', 'monthly'));
  });

  test('capturing twice is idempotent', async () => {
    const created = await api('dup', 'POST', '/api/payments/orders', { purpose: 'token_pack', params: { packId: 'pack_50k', selectedSystemIds: [SPOT] } });
    const a = await api('dup', 'POST', `/api/payments/orders/${created.data.orderId}/capture`);
    const b = await api('dup', 'POST', `/api/payments/orders/${created.data.orderId}/capture`);
    assert.equal(a.data.receipt.id, b.data.receipt.id);
    assert.equal((await store.get<any>(COL.users, 'dup')).paygTokenBalance, 50_000);
  });

  test('token pack: 25% broker fee, 75% booked to the QPU companies', async () => {
    const ids = Object.keys(QPU_SYSTEM_BY_ID).slice(0, 3);
    const r = await buy('bob', 'token_pack', { packId: 'pack_250k', selectedSystemIds: ids });
    const e = await store.get<any>(COL.ledger, `chg_${r.data.receipt.orderId}`);
    const { fee, net } = feeSplit(10_000, PLATFORM_FEE_BPS.qpu_spot);
    assert.equal(e.platformCents, fee);
    assert.equal(Object.values(e.providers as Record<string, number>).reduce((a, b) => a + b, 0), net);
    assert.ok(Object.keys(e.providers).length >= 1);
  });

  test('declined card: clear message, nothing booked, retry works', async () => {
    const created = await api('carol', 'POST', '/api/payments/orders', { purpose: 'qpu_spot', params: { systemId: SPOT, shots: 20_000 } });
    mock.state.declineNext = true;
    const d = await api('carol', 'POST', `/api/payments/orders/${created.data.orderId}/capture`);
    assert.equal(d.status, 402);
    assert.match(d.data.error, /declined/);
    assert.equal((await store.query(COL.holdings, [['uid', 'carol']])).length, 0);
    const ok = await api('carol', 'POST', `/api/payments/orders/${created.data.orderId}/capture`);
    assert.equal(ok.data.status, 'fulfilled');
    const lots = (await api('carol', 'GET', '/api/payments/holdings')).data.lots;
    assert.equal(lots[0].shots, 20_000);
    const sys = QPU_SYSTEM_BY_ID[SPOT];
    assert.equal(ok.data.receipt.amountCents, costForShots(20_000, spotAllInPer1kCents(sys)));
  });

  test('resale: ownership checked on the server, buyer pays, seller nets 95%, platform 5%', async () => {
    const lot = (await api('carol', 'GET', '/api/payments/holdings')).data.lots[0];
    assert.equal((await api('mallory', 'POST', '/api/payments/listings', { lotId: lot.id, shots: 1000, askPer1kCents: 500 })).status, 403);
    assert.equal((await api('carol', 'POST', '/api/payments/listings', { lotId: lot.id, shots: 999_999, askPer1kCents: 500 })).status, 400);
    const listed = await api('carol', 'POST', '/api/payments/listings', { lotId: lot.id, shots: 10_000, askPer1kCents: 500 });
    assert.equal(listed.status, 201);
    const listingId = listed.data.listing.id;
    assert.equal((await api('carol', 'POST', '/api/payments/orders', { purpose: 'qpu_resale', params: { listingId, shots: 1000 } })).status, 400);
    const r = await buy('dave', 'qpu_resale', { listingId, shots: 4000 });
    assert.equal(r.data.status, 'fulfilled', JSON.stringify(r.data));
    const gross = costForShots(4000, 500);
    const { fee, net } = feeSplit(gross, PLATFORM_FEE_BPS.qpu_trade);
    assert.equal(r.data.receipt.feeCents, fee);
    assert.equal((await api('carol', 'GET', '/api/payments/wallet')).data.availableCents, net);
    assert.equal((await api('dave', 'GET', '/api/payments/holdings')).data.lots[0].shots, 4000);
    const carolLot = (await api('carol', 'GET', '/api/payments/holdings')).data.lots[0];
    assert.equal(carolLot.shots, 16_000);
    assert.equal(carolLot.listedShots, 6000);
  });

  test('resale: shots held for a paying buyer cannot be sold twice', async () => {
    const listingId = (await store.query<any>(COL.listings, [['ownerUid', 'carol']]))[0].id;
    const first = await api('erin', 'POST', '/api/payments/orders', { purpose: 'qpu_resale', params: { listingId, shots: 6000 } });
    assert.equal(first.status, 201);
    const second = await api('frank', 'POST', '/api/payments/orders', { purpose: 'qpu_resale', params: { listingId, shots: 6000 } });
    assert.equal(second.status, 409);
  });

  test('payout: balance to PayPal email, failed payouts restore the balance', async () => {
    assert.equal((await api('carol', 'POST', '/api/payments/payouts', {})).status, 400, 'needs a payout email');
    assert.equal((await api('carol', 'POST', '/api/payments/payout-account', { email: 'not-an-email' })).status, 400);
    await api('carol', 'POST', '/api/payments/payout-account', { email: 'carol@example.com' });
    const before = (await api('carol', 'GET', '/api/payments/wallet')).data.availableCents;
    mock.state.failPayoutNext = true;
    assert.equal((await api('carol', 'POST', '/api/payments/payouts', {})).status, 502);
    assert.equal((await api('carol', 'GET', '/api/payments/wallet')).data.availableCents, before);
    const ok = await api('carol', 'POST', '/api/payments/payouts', {});
    assert.equal(ok.status, 201);
    assert.equal(mock.payouts.at(-1)!.items[0].receiver, 'carol@example.com');
    assert.equal((await api('carol', 'GET', '/api/payments/wallet')).data.availableCents, 0);
  });

  test('bounty: escrowed by card, released 90/10 only after the SNARK verifies', async () => {
    const r = await buy('sponsor', 'bounty', { kernelId: 'kot-paid', amountCents: 50_000, credit: 'username', displayName: 'Ada' });
    assert.equal(r.data.status, 'fulfilled');
    let k = await kernels.get('kot-paid');
    assert.equal(k!.bounties[0].state, 'held');
    assert.equal(k!.bounties[0].payment.charged, true);
    // Simulate the verified claim path: the registry marks it solved and fires onSolved.
    k!.status = 'solved';
    k!.solverUid = 'solver';
    k!.bounties = k!.bounties.map((b) => ({ ...b, state: 'awarded' as const }));
    await kernels.put(k!);
    await service.settleSolvedKernel('kot-paid');
    await service.settleSolvedKernel('kot-paid'); // idempotent
    k = await kernels.get('kot-paid');
    assert.equal(k!.bounties[0].state, 'released');
    const { fee, net } = feeSplit(50_000, PLATFORM_FEE_BPS.kernel_bounty);
    assert.equal((await api('solver', 'GET', '/api/payments/wallet')).data.availableCents, net);
    const rel = await store.get<any>(COL.ledger, `rel_${k!.bounties[0].id}`);
    assert.equal(rel.platformCents, fee);
  });

  test('bounty: lapses unsolved and is refunded to the card', async () => {
    await buy('sponsor2', 'bounty', { kernelId: 'kot-lapse', amountCents: 2_500 });
    clock = Date.UTC(2026, 11, 21);
    const res = await service.sweep();
    assert.equal(res.refunds, 1);
    const k = await kernels.get('kot-lapse');
    assert.equal(k!.bounties[0].state, 'refunded');
    assert.ok(mock.refunds.some((x) => x.requestId === `lapse-${k!.bounties[0].id}`));
    assert.equal((await service.sweep()).refunds, 0, 'never refunded twice');
    clock = Date.UTC(2026, 11, 14);
  });

  test('membership renews on the saved card, retries a decline, then cancels', async () => {
    await buy('rita', 'plan', { tier: 'lab', cycle: 'monthly' });
    const sub0 = await store.get<any>(COL.subscriptions, 'rita');
    clock = sub0.currentPeriodEndMs + 1000;
    const ren = await service.renewDue();
    assert.ok(ren.renewed >= 1);
    const sub1 = await store.get<any>(COL.subscriptions, 'rita');
    assert.ok(sub1.currentPeriodEndMs > sub0.currentPeriodEndMs);
    clock = sub1.currentPeriodEndMs + 1000;
    mock.state.declineVaults.add(sub1.vaultId);
    for (let i = 0; i < 4; i++) {
      await service.renewDue();
      const s = await store.get<any>(COL.subscriptions, 'rita');
      if (s.nextRetryMs) clock = s.nextRetryMs + 1;
    }
    const after = await store.get<any>(COL.subscriptions, 'rita');
    assert.equal(after.status, 'canceled');
    assert.equal((await store.get<any>(COL.users, 'rita')).subscriptionStatus, 'canceled');
    clock = Date.UTC(2026, 11, 14);
  });

  test('cancel at period end keeps access until then', async () => {
    await buy('sam', 'plan', { tier: 'pro', cycle: 'monthly' });
    const s = (await api('sam', 'POST', '/api/payments/subscription/cancel', {})).data.subscription;
    assert.equal(s.cancelAtPeriodEnd, true);
    assert.equal(s.status, 'active');
    const raw = await store.get<any>(COL.subscriptions, 'sam');
    clock = raw.currentPeriodEndMs + 1;
    await service.renewDue();
    assert.equal((await store.get<any>(COL.subscriptions, 'sam')).status, 'canceled');
    clock = Date.UTC(2026, 11, 14);
  });

  test('upgrade credits the unused part of the current period', async () => {
    await buy('uma', 'plan', { tier: 'free', cycle: 'monthly' });
    clock += 15 * 86_400_000;
    const r = await api('uma', 'POST', '/api/payments/orders', { purpose: 'plan', params: { tier: 'pro', cycle: 'monthly' } });
    const full = planPeriodPriceCents('pro', 'monthly');
    assert.ok(r.data.amountCents < full && r.data.amountCents > full - planPeriodPriceCents('free', 'monthly'));
    const down = await api('uma', 'POST', '/api/payments/orders', { purpose: 'plan', params: { tier: 'free', cycle: 'monthly' } });
    assert.equal(down.status, 409);
    clock = Date.UTC(2026, 11, 14);
  });

  test('webhooks: forged ones are refused, real ones finish orders once', async () => {
    const created = await api('wendy', 'POST', '/api/payments/orders', { purpose: 'token_pack', params: { packId: 'pack_50k', selectedSystemIds: [SPOT] } });
    const evt = {
      id: 'WH-EVT-1',
      event_type: 'PAYMENT.CAPTURE.COMPLETED',
      resource: { id: 'cap_webhook_1', status: 'COMPLETED', amount: { currency_code: 'USD', value: '25.00' }, custom_id: created.data.orderId },
    };
    const post = (sig: string) =>
      fetch(`${base}/api/payments/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'paypal-auth-algo': 'SHA256withRSA',
          'paypal-cert-url': 'https://api.paypal.com/cert',
          'paypal-transmission-id': 't1',
          'paypal-transmission-sig': sig,
          'paypal-transmission-time': new Date().toISOString(),
        },
        body: JSON.stringify(evt),
      });
    assert.equal((await post('forged')).status, 401);
    assert.equal((await store.get<any>(COL.users, 'wendy'))?.paygTokenBalance ?? 0, 0);
    const ok = await post('valid-signature');
    assert.equal(ok.status, 200);
    const again = await (await post('valid-signature')).json();
    assert.equal(again.duplicate, true);
    assert.equal((await store.get<any>(COL.users, 'wendy')).paygTokenBalance, 50_000);
  });

  test('sweep endpoint needs the cron secret; admin summary shows fees and provider payables', async () => {
    assert.equal((await fetch(`${base}/api/payments/sweep`, { method: 'POST' })).status, 403);
    assert.equal((await fetch(`${base}/api/payments/sweep`, { method: 'POST', headers: { 'x-cron-secret': 'cron-secret-123' } })).status, 200);
    assert.equal((await api('bob', 'GET', '/api/payments/admin/summary')).status, 403);
    const s = (await api('admin', 'GET', '/api/payments/admin/summary')).data.summary;
    assert.ok(s.platformRevenueCents > 0);
    assert.ok(Object.keys(s.providerPayables).length > 0);
  });
});
