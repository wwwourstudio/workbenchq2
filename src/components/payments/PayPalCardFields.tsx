import React, { useEffect, useId, useRef, useState } from 'react';
import { CreditCard, Loader2, Lock } from 'lucide-react';
import {
  captureOrder,
  createOrder,
  getOrderStatus,
  getPaymentsConfig,
  type PaidReceipt,
  type PaymentPurpose,
  type PaymentsConfig,
} from '../../services/paymentsService';
import { money } from './PaymentUi';

/**
 * Unbranded card checkout: PayPal's hosted card fields (JS SDK v6) styled to match WorkBenchQ.
 * The card number, expiry and CVV are typed into PayPal-hosted iframes, so they never reach our
 * page or server. 3-D Secure challenges appear when the bank asks for one.
 */

type SdkComponent = HTMLElement;
interface CardSession {
  createCardFieldsComponent(opts: { type: 'number' | 'expiry' | 'cvv'; placeholder?: string }): SdkComponent;
  submit(orderId: string, opts: { name?: string; billingAddress?: Record<string, string> }): Promise<{ state: string; data?: { orderId?: string; message?: string } }>;
}
interface PayPalSdk {
  findEligibleMethods?(opts: Record<string, unknown>): Promise<{ isEligible(m: string): boolean }>;
  createCardFieldsOneTimePaymentSession(): CardSession;
}
declare global {
  interface Window {
    paypal?: { createInstance(opts: { clientId: string; components: string[]; pageType?: string }): Promise<PayPalSdk> };
  }
}

let sdkLoad: Promise<void> | null = null;
function loadSdk(src: string): Promise<void> {
  if (window.paypal) return Promise.resolve();
  sdkLoad ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      sdkLoad = null;
      reject(new Error('Could not load the secure card form.'));
    };
    document.head.appendChild(s);
  });
  return sdkLoad;
}

let sdkInstance: Promise<PayPalSdk> | null = null;
async function getSdk(cfg: PaymentsConfig): Promise<PayPalSdk> {
  if (!cfg.sdkUrl || !cfg.clientId) throw new Error('Card payments are not available.');
  sdkInstance ??= loadSdk(cfg.sdkUrl)
    .then(() => window.paypal!.createInstance({ clientId: cfg.clientId!, components: ['card-fields'], pageType: 'checkout' }))
    .catch((e) => {
      sdkInstance = null;
      throw e;
    });
  return sdkInstance;
}

/** Live config hook: null while loading. */
export function usePaymentsConfig(): PaymentsConfig | null {
  const [cfg, setCfg] = useState<PaymentsConfig | null>(null);
  useEffect(() => {
    let live = true;
    void getPaymentsConfig().then((c) => live && setCfg(c));
    return () => {
      live = false;
    };
  }, []);
  return cfg;
}

const COUNTRIES: Array<[string, string]> = [
  ['US', 'United States'],
  ['CA', 'Canada'],
  ['GB', 'United Kingdom'],
  ['AU', 'Australia'],
  ['DE', 'Germany'],
  ['FR', 'France'],
  ['NL', 'Netherlands'],
  ['ES', 'Spain'],
  ['IT', 'Italy'],
  ['IE', 'Ireland'],
  ['SE', 'Sweden'],
  ['CH', 'Switzerland'],
  ['JP', 'Japan'],
  ['SG', 'Singapore'],
  ['IN', 'India'],
  ['BR', 'Brazil'],
  ['MX', 'Mexico'],
];

const FIELD = 'h-10 w-full rounded-md border border-white/[0.12] bg-[#0E1015] px-3 text-[13px] text-white transition-colors focus-within:border-accent';
const LABEL = 'mb-1 block font-mono text-[10px] uppercase tracking-wide text-[#7E8494]';

export interface CardCheckoutProps {
  purpose: PaymentPurpose;
  params: Record<string, unknown>;
  /** What the button says it charges. The server's price is what is actually charged. */
  amountCents: number;
  ctaLabel?: string;
  /** Plans: the card is saved with PayPal for renewals. */
  savesCard?: boolean;
  onPaid: (receipt: PaidReceipt) => void;
  onBusyChange?: (busy: boolean) => void;
  className?: string;
}

export const CardCheckout: React.FC<CardCheckoutProps> = ({ purpose, params, amountCents, ctaLabel, savesCard, onPaid, onBusyChange, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const cfg = usePaymentsConfig();
  const sessionRef = useRef<CardSession | null>(null);
  const numberRef = useRef<HTMLDivElement>(null);
  const expiryRef = useRef<HTMLDivElement>(null);
  const cvvRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [postal, setPostal] = useState('');
  const [country, setCountry] = useState('US');
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  useEffect(() => {
    if (!cfg?.enabled) return;
    let live = true;
    const mounted: HTMLElement[] = [];
    (async () => {
      try {
        const sdk = await getSdk(cfg);
        if (sdk.findEligibleMethods) {
          const elig = await sdk.findEligibleMethods({ currencyCode: 'USD' }).catch(() => null);
          if (elig && !elig.isEligible('advanced_cards')) throw new Error('Card payments are not available for this account yet.');
        }
        if (!live) return;
        const session = sdk.createCardFieldsOneTimePaymentSession();
        sessionRef.current = session;
        const parts: Array<[React.RefObject<HTMLDivElement | null>, 'number' | 'expiry' | 'cvv', string]> = [
          [numberRef, 'number', 'Card number'],
          [expiryRef, 'expiry', 'MM / YY'],
          [cvvRef, 'cvv', 'CVC'],
        ];
        for (const [ref, type, placeholder] of parts) {
          const el = session.createCardFieldsComponent({ type, placeholder });
          ref.current?.replaceChildren(el);
          mounted.push(el);
        }
        setReady(true);
      } catch (e) {
        if (live) setLoadError(e instanceof Error ? e.message : 'Could not load the secure card form.');
      }
    })();
    return () => {
      live = false;
      mounted.forEach((el) => el.remove());
      sessionRef.current = null;
      setReady(false);
    };
  }, [cfg]);

  const pay = async () => {
    const session = sessionRef.current;
    if (!session || busy) return;
    if (name.trim().length < 2) {
      setError('Enter the name on the card.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setStage('Securing your order…');
      const order = await createOrder(purpose, params);
      setStage('Confirming with your bank…');
      const { state, data } = await session.submit(order.paypalOrderId, {
        name: name.trim(),
        billingAddress: { postalCode: postal.trim(), countryCode: country },
      });
      if (state === 'canceled') {
        setError('Card verification was canceled. You were not charged.');
        return;
      }
      if (state !== 'succeeded') {
        setError(data?.message || 'Your card could not be verified. Check the details or try another card.');
        return;
      }
      setStage('Charging your card…');
      let result = await captureOrder(order.orderId);
      for (let i = 0; result.status === 'pending' && i < 8; i++) {
        setStage('Your bank is reviewing the payment…');
        await new Promise((r) => setTimeout(r, 2500));
        const s = await getOrderStatus(order.orderId);
        result = { status: s.status === 'fulfilled' ? 'fulfilled' : 'pending', receipt: s.receipt };
      }
      if (result.status !== 'fulfilled' || !result.receipt) {
        setError('Your payment is still being reviewed by your bank. We will finish it automatically and email nothing extra; check Billing in a few minutes.');
        return;
      }
      onPaid(result.receipt);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The payment could not be completed. You were not charged.');
    } finally {
      setBusy(false);
      setStage('');
    }
  };

  if (!cfg) {
    return (
      <div className={`flex h-24 items-center justify-center text-[#7E8494] ${className}`}>
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    );
  }
  if (!cfg.enabled) return null;

  return (
    <div className={`space-y-2.5 ${className}`} data-testid="card-checkout">
      <div>
        <label className={LABEL} htmlFor={`${uid}-name`}>
          Name on card
        </label>
        <input
          id={`${uid}-name`}
          autoComplete="cc-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={busy}
          className={`${FIELD} outline-none placeholder:text-[#5C6170]`}
          placeholder="Ada Lovelace"
        />
      </div>
      <div>
        <span className={LABEL}>Card number</span>
        <div className={`${FIELD} relative flex items-center px-0`}>
          <div ref={numberRef} className="h-full min-w-0 flex-1 [&>*]:h-full [&>*]:w-full" data-testid="card-number-field" />
          <CreditCard className="pointer-events-none mr-3 h-4 w-4 shrink-0 text-[#6E7484]" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <span className={LABEL}>Expiry</span>
          <div ref={expiryRef} className={`${FIELD} px-0 [&>*]:h-full [&>*]:w-full`} />
        </div>
        <div>
          <span className={LABEL}>Security code</span>
          <div ref={cvvRef} className={`${FIELD} px-0 [&>*]:h-full [&>*]:w-full`} />
        </div>
      </div>
      <div className="grid grid-cols-[1fr_1.2fr] gap-2">
        <div>
          <label className={LABEL} htmlFor={`${uid}-zip`}>
            ZIP / postal code
          </label>
          <input
            id={`${uid}-zip`}
            autoComplete="postal-code"
            value={postal}
            onChange={(e) => setPostal(e.target.value.slice(0, 12))}
            disabled={busy}
            className={`${FIELD} outline-none placeholder:text-[#5C6170]`}
            placeholder="94107"
          />
        </div>
        <div>
          <label className={LABEL} htmlFor={`${uid}-country`}>
            Country
          </label>
          <select
            id={`${uid}-country`}
            autoComplete="country"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            disabled={busy}
            className={`${FIELD} outline-none`}
          >
            {COUNTRIES.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loadError && (
        <p role="alert" className="rounded border border-white/[0.12] bg-white/[0.03] px-2 py-1.5 text-[11px] text-[#C8CDD9]">
          {loadError}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded border border-rose-400/30 bg-rose-500/10 px-2 py-1.5 text-[11px] text-rose-200">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={() => void pay()}
        disabled={!ready || busy}
        data-testid="card-pay"
        className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-control text-[13px] font-medium text-white transition-colors hover:bg-accent focus-visible:bg-accent disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
        {busy ? stage || 'Processing…' : ctaLabel ?? `Pay ${money(amountCents)}`}
      </button>

      <p className="text-[10px] leading-snug text-[#7E8494]">
        <Lock className="mr-1 inline h-2.5 w-2.5 align-[-1px]" />
        Encrypted and processed by PayPal. Your card number never touches WorkBenchQ.
        {savesCard ? ' Your card is stored securely by PayPal for renewals; cancel anytime in Billing.' : ''} Appears on your
        statement as PAYPAL *WORKBENCHQ. By paying you agree to our{' '}
        <a href="/terms.html" target="_blank" rel="noreferrer" className="underline decoration-white/20 hover:text-accent">
          Terms
        </a>{' '}
        and{' '}
        <a href="/privacy.html" target="_blank" rel="noreferrer" className="underline decoration-white/20 hover:text-accent">
          Privacy Policy
        </a>
        .{cfg.mode === 'sandbox' ? ' Sandbox: use a PayPal test card; no real money moves.' : ''}
      </p>
    </div>
  );
};
