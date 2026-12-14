/**
 * /api/payments: checkout (create + capture), memberships, QPU holdings and resale listings,
 * earnings balance and payouts, admin ledger summary, and the scheduled sweep.
 *
 * The PayPal webhook is a separate handler (`createPayPalWebhookHandler`) because it must read the
 * raw request body for signature verification; server.ts mounts it before express.json().
 */
import crypto from 'crypto';
import express from 'express';
import { PLATFORM_FEE_BPS, PAYMENT_PROCESSOR_NAME } from '../../src/engine/paymentsCore.ts';
import type { BillingCycle, SubscriptionTier } from '../../src/types/workbench.ts';
import { PayPalError, type PayPalClient } from './paypalClient.ts';
import { PaymentError, type PaymentsService, type Purpose } from './service.ts';

export interface PaymentsRouterOptions {
  service: PaymentsService;
  paypal: PayPalClient | null;
  identify(req: express.Request): Promise<{ uid: string; isAdmin: boolean } | null>;
  limiter?: express.RequestHandler;
  /** Shared secret for POST /sweep (Cloud Scheduler). */
  cronSecret?: string | null;
}

const PURPOSES: Purpose[] = ['plan', 'token_pack', 'qpu_spot', 'qpu_resale', 'bounty'];

function sendError(res: express.Response, e: unknown) {
  if (e instanceof PaymentError) {
    res.status(e.status).json({ ok: false, error: e.message });
    return;
  }
  if (e instanceof PayPalError) {
    console.warn(`PayPal ${e.status} ${e.issue ?? ''} debug_id=${e.debugId ?? '-'}: ${e.message}`);
    res.status(e.isDecline ? 402 : 502).json({
      ok: false,
      error: e.isDecline ? 'Your card was declined. Try another card or contact your bank.' : 'The payment service is not responding. You were not charged. Please try again.',
    });
    return;
  }
  console.error('Payments error:', e);
  res.status(500).json({ ok: false, error: 'Something went wrong. You were not charged.' });
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export function createPaymentsRouter(opts: PaymentsRouterOptions): express.Router {
  const router = express.Router();
  const { service } = opts;
  const limit: express.RequestHandler = opts.limiter ?? ((_q, _s, n) => n());

  const authed =
    (fn: (req: express.Request, res: express.Response, user: { uid: string; isAdmin: boolean }) => Promise<void>): express.RequestHandler =>
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const user = await opts.identify(req).catch(() => null);
        if (!user) {
          res.status(401).json({ ok: false, error: 'Sign in to continue.' });
          return;
        }
        await fn(req, res, user);
      } catch (e) {
        sendError(res, e);
      }
    };

  /** Public config for the browser: is checkout on, which card SDK, and the fee table. */
  router.get('/config', (_req, res) => {
    const cfg = opts.paypal?.config ?? null;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      enabled: Boolean(cfg),
      processor: PAYMENT_PROCESSOR_NAME,
      mode: cfg ? cfg.env : 'preview',
      clientId: cfg?.clientId ?? null,
      sdkUrl: cfg?.sdkUrl ?? null,
      fees: PLATFORM_FEE_BPS,
    });
  });

  router.post(
    '/orders',
    limit,
    authed(async (req, res, user) => {
      const purpose = req.body?.purpose as Purpose;
      if (!PURPOSES.includes(purpose)) throw new PaymentError('Unknown purchase.');
      const params = req.body?.params && typeof req.body.params === 'object' ? (req.body.params as Record<string, unknown>) : {};
      res.status(201).json({ ok: true, ...(await service.createOrder(user.uid, purpose, params)) });
    }),
  );

  router.post(
    '/orders/:id/capture',
    limit,
    authed(async (req, res, user) => {
      res.json({ ok: true, ...(await service.captureOrder(user.uid, req.params.id)) });
    }),
  );

  router.get(
    '/orders/:id',
    limit,
    authed(async (req, res, user) => {
      const o = await service.getOrder(user.uid, req.params.id);
      if (!o) throw new PaymentError('Order not found.', 404);
      res.json({ ok: true, status: o.status, receipt: o.receipt ?? null });
    }),
  );

  router.get(
    '/receipts',
    limit,
    authed(async (_req, res, user) => {
      res.json({ ok: true, receipts: await service.receipts(user.uid) });
    }),
  );

  // Memberships
  router.get(
    '/subscription',
    limit,
    authed(async (_req, res, user) => {
      const s = await service.getSubscription(user.uid);
      res.json({ ok: true, subscription: s ? { ...s, vaultId: undefined, customerId: undefined, networkTxnRef: undefined } : null });
    }),
  );
  router.post(
    '/subscription/cancel',
    limit,
    authed(async (req, res, user) => {
      const s = await service.cancelSubscription(user.uid, req.body?.immediately === true);
      res.json({ ok: true, subscription: s ? { ...s, vaultId: undefined, customerId: undefined, networkTxnRef: undefined } : null });
    }),
  );
  router.post(
    '/subscription/resume',
    limit,
    authed(async (_req, res, user) => {
      const s = await service.resumeSubscription(user.uid);
      res.json({ ok: true, subscription: s ? { ...s, vaultId: undefined, customerId: undefined, networkTxnRef: undefined } : null });
    }),
  );
  router.post(
    '/subscription/change',
    limit,
    authed(async (req, res, user) => {
      const cycle: BillingCycle = req.body?.cycle === 'annual' ? 'annual' : 'monthly';
      const s = await service.scheduleChange(user.uid, req.body?.tier as SubscriptionTier, cycle);
      res.json({ ok: true, subscription: s ? { ...s, vaultId: undefined, customerId: undefined, networkTxnRef: undefined } : null });
    }),
  );

  // QPU holdings and the resale book (ownership checked on the server ledger)
  router.get(
    '/holdings',
    limit,
    authed(async (_req, res, user) => {
      res.json({ ok: true, lots: await service.holdings(user.uid) });
    }),
  );
  router.post(
    '/holdings/consume',
    limit,
    authed(async (req, res, user) => {
      res.json({ ok: true, ...(await service.consumeShots(user.uid, String(req.body?.systemId ?? ''), Number(req.body?.shots))) });
    }),
  );
  router.post(
    '/listings',
    limit,
    authed(async (req, res, user) => {
      const l = await service.listForResale(user.uid, String(req.body?.lotId ?? ''), Number(req.body?.shots), Number(req.body?.askPer1kCents));
      res.status(201).json({ ok: true, listing: l ? { ...l, ownerUid: undefined, reserved: undefined, seller: 'you' } : null });
    }),
  );
  router.get(
    '/listings/mine',
    limit,
    authed(async (_req, res, user) => {
      const mine = await service.myListings(user.uid);
      res.json({ ok: true, listings: mine.map((l) => ({ id: l.id, lotId: l.lotId, systemId: l.systemId, shots: l.shots, askPer1kCents: l.askPer1kCents, sellerTag: l.sellerTag, createdAtMs: l.createdAtMs, seller: 'you' })) });
    }),
  );
  router.delete(
    '/listings/:id',
    limit,
    authed(async (req, res, user) => {
      await service.cancelListing(user.uid, req.params.id);
      res.json({ ok: true });
    }),
  );

  // Earnings and payouts
  router.get(
    '/wallet',
    limit,
    authed(async (_req, res, user) => {
      res.json({ ok: true, ...(await service.wallet(user.uid)) });
    }),
  );
  router.post(
    '/payout-account',
    limit,
    authed(async (req, res, user) => {
      res.json({ ok: true, ...(await service.setPayoutAccount(user.uid, req.body?.email)) });
    }),
  );
  router.post(
    '/payouts',
    limit,
    authed(async (req, res, user) => {
      const amt = req.body?.amountCents === undefined ? undefined : Number(req.body.amountCents);
      res.status(201).json({ ok: true, payout: await service.requestPayout(user.uid, amt) });
    }),
  );
  router.post(
    '/bounties/:kernelId/claim-payout',
    limit,
    authed(async (req, res, user) => {
      res.json({ ok: true, ...(await service.claimBountyPayout(user.uid, req.params.kernelId, String(req.body?.claimSecret ?? ''))) });
    }),
  );

  // Admin and scheduler
  router.get(
    '/admin/summary',
    limit,
    authed(async (_req, res, user) => {
      if (!user.isAdmin) throw new PaymentError('Admins only.', 403);
      res.json({ ok: true, summary: await service.summary() });
    }),
  );
  router.post('/sweep', async (req, res) => {
    const secret = opts.cronSecret ?? '';
    const given = String(req.headers['x-cron-secret'] ?? '');
    if (!secret || !given || !safeEqual(given, secret)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    try {
      res.json({ ok: true, result: await service.sweep() });
    } catch (e) {
      sendError(res, e);
    }
  });

  return router;
}

/** POST /api/payments/webhook — mount with express.raw({ type: '*\/*' }) before express.json(). */
export function createPayPalWebhookHandler(service: PaymentsService, paypal: PayPalClient | null): express.RequestHandler {
  return async (req, res) => {
    if (!paypal) {
      res.status(503).json({ ok: false });
      return;
    }
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : typeof req.body === 'string' ? req.body : '';
    let evt: Record<string, unknown>;
    try {
      evt = JSON.parse(raw);
    } catch {
      res.status(400).json({ ok: false });
      return;
    }
    const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v[0] : v]));
    let genuine = false;
    try {
      genuine = await paypal.verifyWebhook(headers, raw);
    } catch (e) {
      console.warn('PayPal webhook verification call failed:', e instanceof Error ? e.message : e);
      res.status(502).json({ ok: false }); // PayPal retries
      return;
    }
    if (!genuine) {
      res.status(401).json({ ok: false });
      return;
    }
    try {
      const r = await service.handleEvent(evt as never);
      res.json({ ok: true, duplicate: r.duplicate });
    } catch (e) {
      console.error('PayPal webhook handling failed:', e);
      res.status(500).json({ ok: false }); // PayPal retries; handling is idempotent
    }
  };
}
