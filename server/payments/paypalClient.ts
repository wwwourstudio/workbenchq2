/**
 * Minimal PayPal REST client (Orders v2, vaulted cards, refunds, Payouts, webhook verification).
 *
 * Credentials come only from server env vars (see docs/PAYMENTS.md); nothing secret reaches the
 * browser. The browser gets the public client id for the card fields.
 *
 * Every money-moving call sends a `PayPal-Request-Id`, so a retried call (network drop, second
 * Cloud Run instance, webhook racing the browser) never charges, refunds or pays twice.
 */
import type { Cents } from '../../src/engine/paymentsCore.ts';

export type PayPalEnv = 'sandbox' | 'live';

export interface PayPalConfig {
  clientId: string;
  clientSecret: string;
  /** Id of the webhook registered in the PayPal developer dashboard (for signature checks). */
  webhookId: string | null;
  env: PayPalEnv;
  apiBase: string;
  /** Script for the browser card fields (JS SDK v6). */
  sdkUrl: string;
}

const API_BASE: Record<PayPalEnv, string> = {
  sandbox: 'https://api-m.sandbox.paypal.com',
  live: 'https://api-m.paypal.com',
};
const SDK_URL: Record<PayPalEnv, string> = {
  sandbox: 'https://www.sandbox.paypal.com/web-sdk/v6/core',
  live: 'https://www.paypal.com/web-sdk/v6/core',
};

/**
 * Reads PayPal settings from the environment. Returns null (payments off, preview mode) unless
 * both PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET are set. Sandbox unless PAYPAL_ENV=live.
 */
export function readPayPalConfig(env: NodeJS.ProcessEnv = process.env): PayPalConfig | null {
  const clientId = env.PAYPAL_CLIENT_ID?.trim() ?? '';
  const clientSecret = env.PAYPAL_CLIENT_SECRET?.trim() ?? '';
  if (!clientId || !clientSecret) return null;
  const mode: PayPalEnv = env.PAYPAL_ENV?.trim().toLowerCase() === 'live' ? 'live' : 'sandbox';
  return {
    clientId,
    clientSecret,
    webhookId: env.PAYPAL_WEBHOOK_ID?.trim() || null,
    env: mode,
    apiBase: (env.PAYPAL_API_BASE?.trim() || API_BASE[mode]).replace(/\/$/, ''),
    sdkUrl: env.PAYPAL_SDK_URL?.trim() || SDK_URL[mode],
  };
}

export class PayPalError extends Error {
  readonly status: number;
  readonly issue: string | null;
  readonly debugId: string | null;
  constructor(message: string, status: number, issue: string | null, debugId: string | null) {
    super(message);
    this.status = status;
    this.issue = issue;
    this.debugId = debugId;
  }
  /** A decline the payer can fix with another card, as opposed to our bug or PayPal's outage. */
  get isDecline(): boolean {
    return this.status === 422 || /DECLINED|INSTRUMENT|CARD|TRANSACTION_REFUSED|PAYER_ACTION/i.test(this.issue ?? '');
  }
}

export const usd = (cents: Cents) => ({ currency_code: 'USD', value: (Math.round(cents) / 100).toFixed(2) });
export const centsOf = (v: { value?: string } | undefined): Cents => Math.round(Number(v?.value ?? 'NaN') * 100);

export interface OrderLine {
  name: string;
  amountCents: Cents;
  /** A SKU or product code, shown on PayPal's side only. */
  sku?: string;
}

export interface CreateOrderInput {
  /** Our order id; sent as invoice_id (unique per merchant account) and custom_id. */
  ourOrderId: string;
  description: string;
  lines: OrderLine[];
  /** Save the card for renewals (plans). */
  vault?: boolean;
  /** Returning payer: their PayPal customer id, so the card lands under the same customer. */
  customerId?: string | null;
}

export interface CaptureResult {
  orderId: string;
  status: string;
  captureId: string | null;
  captureStatus: string | null;
  amountCents: Cents;
  customId: string | null;
  vaultId: string | null;
  vaultCustomerId: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  /** Network transaction reference for later merchant-initiated charges. */
  networkTxnRef: { id: string; network?: string; date?: string } | null;
}

export interface PayoutItem {
  receiverEmail: string;
  amountCents: Cents;
  note: string;
  /** Our id for the item (unique), echoed back in payout webhooks. */
  itemId: string;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function createPayPalClient(cfg: PayPalConfig, fetchImpl: FetchLike = fetch) {
  let token: { value: string; expiresAt: number } | null = null;

  async function accessToken(): Promise<string> {
    if (token && Date.now() < token.expiresAt) return token.value;
    const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
    const res = await fetchImpl(`${cfg.apiBase}/v1/oauth2/token`, {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
    if (!res.ok || !data.access_token) {
      throw new PayPalError('PayPal rejected the API credentials.', res.status, 'AUTHENTICATION_FAILURE', null);
    }
    token = { value: data.access_token, expiresAt: Date.now() + Math.max(60, (data.expires_in ?? 300) - 120) * 1000 };
    return token.value;
  }

  async function call<T>(method: string, path: string, body?: unknown, requestId?: string): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${await accessToken()}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    };
    if (requestId) headers['PayPal-Request-Id'] = requestId.slice(0, 108);
    const res = await fetchImpl(`${cfg.apiBase}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401) token = null;
    const text = await res.text();
    const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      const details = Array.isArray(data.details) ? (data.details as { issue?: string; description?: string }[]) : [];
      const issue = details[0]?.issue ?? (typeof data.name === 'string' ? data.name : null);
      const msg = details[0]?.description ?? (typeof data.message === 'string' ? data.message : `PayPal error ${res.status}`);
      throw new PayPalError(msg, res.status, issue, typeof data.debug_id === 'string' ? data.debug_id : null);
    }
    return data as T;
  }

  function purchaseUnit(input: { ourOrderId: string; description: string; lines: OrderLine[] }) {
    const total = input.lines.reduce((a, l) => a + l.amountCents, 0);
    return {
      reference_id: input.ourOrderId,
      custom_id: input.ourOrderId,
      invoice_id: input.ourOrderId,
      description: input.description.slice(0, 127),
      soft_descriptor: 'WORKBENCHQ',
      amount: { ...usd(total), breakdown: { item_total: usd(total) } },
      items: input.lines.map((l) => ({
        name: l.name.slice(0, 127),
        quantity: '1',
        unit_amount: usd(l.amountCents),
        category: 'DIGITAL_GOODS',
        ...(l.sku ? { sku: l.sku.slice(0, 127) } : {}),
      })),
    };
  }

  function parseCapture(order: Record<string, any>): CaptureResult {
    const unit = order.purchase_units?.[0] ?? {};
    const capture = unit.payments?.captures?.[0] ?? null;
    const card = order.payment_source?.card ?? {};
    const vault = card.attributes?.vault ?? {};
    const ntr = capture?.network_transaction_reference ?? null;
    return {
      orderId: String(order.id ?? ''),
      status: String(order.status ?? ''),
      captureId: capture?.id ?? null,
      captureStatus: capture?.status ?? null,
      amountCents: centsOf(capture?.amount ?? unit.amount),
      customId: capture?.custom_id ?? unit.custom_id ?? null,
      vaultId: vault.status === 'VAULTED' || vault.id ? (vault.id ?? null) : null,
      vaultCustomerId: vault.customer?.id ?? null,
      cardBrand: card.brand ?? null,
      cardLast4: card.last_digits ?? null,
      networkTxnRef: ntr?.id ? { id: String(ntr.id), network: ntr.network, date: ntr.date } : null,
    };
  }

  return {
    config: cfg,

    /** Creates an order for the browser card fields to pay. Amounts are priced by our server only. */
    async createOrder(input: CreateOrderInput): Promise<{ id: string; status: string }> {
      const attributes: Record<string, unknown> = { verification: { method: 'SCA_WHEN_REQUIRED' } };
      if (input.vault) {
        attributes.vault = { store_in_vault: 'ON_SUCCESS', usage_type: 'MERCHANT', customer_type: 'CONSUMER' };
        if (input.customerId) attributes.customer = { id: input.customerId };
      }
      const order = await call<{ id: string; status: string }>(
        'POST',
        '/v2/checkout/orders',
        {
          intent: 'CAPTURE',
          purchase_units: [purchaseUnit(input)],
          payment_source: {
            card: {
              attributes,
              experience_context: { shipping_preference: 'NO_SHIPPING', brand_name: 'WorkBenchQ' },
            },
          },
        },
        `create-${input.ourOrderId}`,
      );
      return { id: order.id, status: order.status };
    },

    async captureOrder(paypalOrderId: string, ourOrderId: string): Promise<CaptureResult> {
      const order = await call<Record<string, unknown>>('POST', `/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {}, `capture-${ourOrderId}`);
      return parseCapture(order);
    },

    async getOrder(paypalOrderId: string): Promise<CaptureResult> {
      return parseCapture(await call<Record<string, unknown>>('GET', `/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`));
    },

    /**
     * Charges a saved card without the payer present (plan renewals, upgrades). Uses the
     * stored-credential fields card networks require for merchant-initiated recurring charges.
     */
    async chargeSavedCard(input: {
      ourOrderId: string;
      description: string;
      lines: OrderLine[];
      vaultId: string;
      previousTxnRef?: { id: string; network?: string; date?: string } | null;
    }): Promise<CaptureResult> {
      const order = await call<Record<string, unknown>>(
        'POST',
        '/v2/checkout/orders',
        {
          intent: 'CAPTURE',
          purchase_units: [purchaseUnit(input)],
          payment_source: {
            card: {
              vault_id: input.vaultId,
              stored_credential: {
                payment_initiator: 'MERCHANT',
                payment_type: 'RECURRING',
                usage: 'SUBSEQUENT',
                ...(input.previousTxnRef ? { previous_network_transaction_reference: input.previousTxnRef } : {}),
              },
            },
          },
        },
        `mit-${input.ourOrderId}`,
      );
      return parseCapture(order);
    },

    async refundCapture(captureId: string, amountCents: Cents | null, requestId: string, note: string): Promise<{ id: string; status: string }> {
      return call<{ id: string; status: string }>(
        'POST',
        `/v2/payments/captures/${encodeURIComponent(captureId)}/refund`,
        { ...(amountCents !== null ? { amount: usd(amountCents) } : {}), note_to_payer: note.slice(0, 255) },
        requestId,
      );
    },

    /** Sends money to PayPal/Venmo accounts by email (solver and seller withdrawals). */
    async createPayout(batchId: string, items: PayoutItem[], subject: string): Promise<{ batchId: string; status: string }> {
      const res = await call<{ batch_header?: { payout_batch_id?: string; batch_status?: string } }>(
        'POST',
        '/v1/payments/payouts',
        {
          sender_batch_header: { sender_batch_id: batchId, email_subject: subject, email_message: 'Your WorkBenchQ earnings are on their way.' },
          items: items.map((i) => ({
            recipient_type: 'EMAIL',
            receiver: i.receiverEmail,
            amount: usd(i.amountCents),
            note: i.note.slice(0, 4000),
            sender_item_id: i.itemId,
          })),
        },
        `payout-${batchId}`,
      );
      return { batchId: res.batch_header?.payout_batch_id ?? '', status: res.batch_header?.batch_status ?? 'PENDING' };
    },

    async deleteSavedCard(vaultId: string): Promise<void> {
      await call('DELETE', `/v3/vault/payment-tokens/${encodeURIComponent(vaultId)}`).catch(() => {});
    },

    /**
     * Asks PayPal whether a webhook delivery is genuine. `rawBody` is the exact request body:
     * it is spliced in unparsed so the signature is checked over the same bytes PayPal signed.
     */
    async verifyWebhook(headers: Record<string, string | undefined>, rawBody: string): Promise<boolean> {
      if (!cfg.webhookId) return false;
      const h = (k: string) => headers[k] ?? '';
      const need = ['paypal-auth-algo', 'paypal-cert-url', 'paypal-transmission-id', 'paypal-transmission-sig', 'paypal-transmission-time'];
      if (need.some((k) => !h(k))) return false;
      const body =
        `{"auth_algo":${JSON.stringify(h('paypal-auth-algo'))},"cert_url":${JSON.stringify(h('paypal-cert-url'))},` +
        `"transmission_id":${JSON.stringify(h('paypal-transmission-id'))},"transmission_sig":${JSON.stringify(h('paypal-transmission-sig'))},` +
        `"transmission_time":${JSON.stringify(h('paypal-transmission-time'))},"webhook_id":${JSON.stringify(cfg.webhookId)},"webhook_event":${rawBody}}`;
      const res = await call<{ verification_status?: string }>('POST', '/v1/notifications/verify-webhook-signature', body);
      return res.verification_status === 'SUCCESS';
    },
  };
}

export type PayPalClient = ReturnType<typeof createPayPalClient>;
