/**
 * A small stand-in for PayPal's REST API, for tests and offline local runs
 * (`PAYPAL_API_BASE=http://localhost:<port>`). It mimics the endpoints WorkBenchQ uses,
 * including PayPal-Request-Id idempotency, so the integration can be exercised end to end
 * without network access. Never used in production.
 */
import crypto from 'crypto';
import express from 'express';

interface MockOrder {
  id: string;
  status: 'CREATED' | 'APPROVED' | 'COMPLETED';
  intent: string;
  purchase_units: Array<Record<string, any>>;
  payment_source?: Record<string, any>;
  captureId?: string;
}

export function createMockPayPal() {
  const app = express();
  app.use(express.json({ type: ['application/json'] }));
  const orders = new Map<string, MockOrder>();
  const idem = new Map<string, unknown>();
  const captures = new Map<string, { id: string; amount: any; refunded: boolean; orderId: string }>();
  const payouts: Array<{ batchId: string; items: any[] }> = [];
  const refunds: Array<{ captureId: string; amount: any; requestId: string }> = [];
  const state = { declineVaults: new Set<string>(), declineNext: false, pendingNext: false, failPayoutNext: false, calls: [] as string[] };

  const once = (req: express.Request, res: express.Response, make: () => unknown) => {
    const key = req.header('paypal-request-id');
    if (key && idem.has(`${req.path}:${key}`)) return res.json(idem.get(`${req.path}:${key}`));
    const out = make();
    if (key) idem.set(`${req.path}:${key}`, out);
    return res.status(201).json(out);
  };
  const authed: express.RequestHandler = (req, res, next) => {
    state.calls.push(`${req.method} ${req.path}`);
    if (!/^Bearer tok_/.test(req.header('authorization') ?? '')) return void res.status(401).json({ name: 'AUTHENTICATION_FAILURE' });
    next();
  };

  app.post('/v1/oauth2/token', express.urlencoded({ extended: false }), (req, res) => {
    const basic = Buffer.from((req.header('authorization') ?? '').replace(/^Basic /, ''), 'base64').toString();
    if (!basic.startsWith('test-client:')) return void res.status(401).json({ error: 'invalid_client' });
    res.json({ access_token: `tok_${crypto.randomUUID()}`, expires_in: 32400 });
  });

  const card = (o: MockOrder) => {
    const vaultReq = o.payment_source?.card?.attributes?.vault;
    const vaultId = o.payment_source?.card?.vault_id;
    return {
      card: {
        name: 'Ada Lovelace',
        last_digits: '1111',
        brand: 'VISA',
        ...(vaultReq ? { attributes: { vault: { id: `vt_${o.id.slice(-8)}`, status: 'VAULTED', customer: { id: 'cust_mock_1' } } } } : {}),
        ...(vaultId ? { attributes: { vault: { id: vaultId, status: 'VAULTED', customer: { id: 'cust_mock_1' } } } } : {}),
      },
    };
  };
  const view = (o: MockOrder) => ({
    id: o.id,
    status: o.status,
    intent: o.intent,
    payment_source: card(o),
    purchase_units: o.purchase_units.map((u) => ({
      ...u,
      ...(o.captureId
        ? {
            payments: {
              captures: [
                {
                  id: o.captureId,
                  status: state.pendingNext ? 'PENDING' : 'COMPLETED',
                  amount: u.amount,
                  custom_id: u.custom_id,
                  network_transaction_reference: { id: `ntr_${o.captureId}`, network: 'VISA' },
                },
              ],
            },
          }
        : {}),
    })),
  });

  const capture = (o: MockOrder) => {
    o.status = 'COMPLETED';
    o.captureId = `cap_${crypto.randomUUID().slice(0, 12)}`;
    captures.set(o.captureId, { id: o.captureId, amount: o.purchase_units[0].amount, refunded: false, orderId: o.id });
  };

  app.post('/v2/checkout/orders', authed, (req, res) => {
    if (state.declineVaults.has(req.body?.payment_source?.card?.vault_id)) {
      return void res.status(422).json({ name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'INSTRUMENT_DECLINED', description: 'The card was declined.' }] });
    }
    once(req, res, () => {
      const o: MockOrder = { id: `PP${crypto.randomUUID().replace(/-/g, '').slice(0, 15).toUpperCase()}`, status: 'CREATED', intent: req.body.intent, purchase_units: req.body.purchase_units, payment_source: req.body.payment_source };
      orders.set(o.id, o);
      // A saved-card (merchant-initiated) order is captured immediately, like PayPal does.
      if (o.payment_source?.card?.vault_id) capture(o);
      return view(o);
    });
  });

  app.get('/v2/checkout/orders/:id', authed, (req, res) => {
    const o = orders.get(req.params.id);
    if (!o) return void res.status(404).json({ name: 'RESOURCE_NOT_FOUND' });
    res.json(view(o));
  });

  /** What the JS SDK does when the payer submits the card fields. */
  app.post('/test/approve/:id', (req, res) => {
    const o = orders.get(req.params.id);
    if (!o) return void res.status(404).json({});
    o.status = 'APPROVED';
    res.json({ ok: true });
  });

  app.post('/v2/checkout/orders/:id/capture', authed, (req, res) => {
    const o = orders.get(req.params.id);
    if (!o) return void res.status(404).json({ name: 'RESOURCE_NOT_FOUND' });
    if (state.declineNext) {
      state.declineNext = false;
      return void res.status(422).json({ name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'INSTRUMENT_DECLINED', description: 'The card was declined.' }] });
    }
    if (o.status === 'COMPLETED' && !req.header('paypal-request-id')) {
      return void res.status(422).json({ name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] });
    }
    once(req, res, () => {
      if (o.status !== 'COMPLETED') capture(o);
      return view(o);
    });
  });

  app.post('/v2/payments/captures/:id/refund', authed, (req, res) => {
    const c = captures.get(req.params.id);
    if (!c) return void res.status(404).json({ name: 'RESOURCE_NOT_FOUND' });
    once(req, res, () => {
      c.refunded = true;
      refunds.push({ captureId: c.id, amount: req.body?.amount ?? c.amount, requestId: req.header('paypal-request-id') ?? '' });
      return { id: `ref_${crypto.randomUUID().slice(0, 10)}`, status: 'COMPLETED' };
    });
  });

  app.post('/v1/payments/payouts', authed, (req, res) => {
    if (state.failPayoutNext) {
      state.failPayoutNext = false;
      return void res.status(422).json({ name: 'INSUFFICIENT_FUNDS', message: 'Sender does not have sufficient funds.' });
    }
    once(req, res, () => {
      const batchId = `PB${crypto.randomUUID().slice(0, 10)}`;
      payouts.push({ batchId, items: req.body.items });
      return { batch_header: { payout_batch_id: batchId, batch_status: 'PENDING', sender_batch_header: req.body.sender_batch_header } };
    });
  });

  app.delete('/v3/vault/payment-tokens/:id', authed, (_req, res) => void res.status(204).end());

  app.post('/v1/notifications/verify-webhook-signature', authed, (req, res) => {
    const ok = req.body?.transmission_sig === 'valid-signature' && req.body?.webhook_id && typeof req.body?.webhook_event === 'object';
    res.json({ verification_status: ok ? 'SUCCESS' : 'FAILURE' });
  });

  /**
   * Stand-in for PayPal's JS SDK v6 card fields (local runs only). Renders plain inputs and
   * "approves" the order on submit; card 4000 0000 0000 0002 is declined at the bank step.
   */
  app.get('/web-sdk/v6/core', (req, res) => {
    const approveBase = `${req.baseUrl}/test/approve/`;
    res.type('application/javascript').send(`(() => {
  const mk = (ph) => { const i = document.createElement('input'); i.placeholder = ph; i.setAttribute('data-mock-card', ph);
    i.style.cssText = 'all:unset;box-sizing:border-box;width:100%;height:100%;padding:0 12px;color:#fff;font:13px system-ui'; return i; };
  window.paypal = { createInstance: async () => ({
    findEligibleMethods: async () => ({ isEligible: () => true }),
    createCardFieldsOneTimePaymentSession: () => {
      const els = {};
      return {
        createCardFieldsComponent: ({ type, placeholder }) => (els[type] = mk(placeholder || type)),
        submit: async (orderId) => {
          const num = (els.number && els.number.value || '').replace(/\\s/g, '');
          if (num.length < 12) return { state: 'failed', data: { message: 'Enter a valid card number.' } };
          if (num === '4000000000000002') return { state: 'failed', data: { message: 'Your bank declined this card.' } };
          await fetch(${JSON.stringify(approveBase)} + orderId, { method: 'POST' });
          return { state: 'succeeded', data: { orderId } };
        },
      };
    },
  }) };
})();`);
  });

  return { app, orders, captures, payouts, refunds, state };
}
