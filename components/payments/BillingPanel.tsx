import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, CreditCard, Loader2, Receipt, ShieldCheck, Wallet } from 'lucide-react';
import {
  cancelMembership,
  getMembership,
  getWallet,
  listReceipts,
  requestPayout,
  resumeMembership,
  setPayoutEmail,
  type MembershipInfo,
  type PaidReceipt,
  type WalletInfo,
} from '../../services/paymentsService';
import { usePaymentsConfig } from './PayPalCardFields';
import { money, ReceiptDialog, receiptNumber, type ReceiptData } from './PaymentUi';

const BTN =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs text-[#C8CDD9] transition-colors hover:border-accent hover:text-accent disabled:opacity-50';
const PRIMARY = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-control px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent disabled:opacity-50';
const fmtDate = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

function toReceiptData(r: PaidReceipt, live: boolean): ReceiptData {
  return {
    number: receiptNumber(r.id),
    title: r.title,
    atMs: r.atMs,
    status: 'paid',
    counterparty: r.card?.last4 ? `${r.card.brand ?? 'Card'} •••• ${r.card.last4}` : 'Card',
    items: [...r.lines.map((l) => ({ label: l.name, cents: l.amountCents })), ...(r.feeCents ? [{ label: r.feeLabel, cents: r.feeCents, info: true }] : [])],
    totalLabel: 'Paid',
    totalCents: r.amountCents,
    live,
    footnote: `Processed by PayPal. Statement: ${r.statementDescriptor}. Reference ${r.captureId ?? r.orderId}.`,
  };
}

/**
 * Billing: membership and saved card, earnings balance with payouts, and every receipt.
 * Shown only when card payments are on.
 */
export const BillingPanel: React.FC = () => {
  const cfg = usePaymentsConfig();
  const [sub, setSub] = useState<MembershipInfo | null>(null);
  const [wallet, setWallet] = useState<WalletInfo | null>(null);
  const [receipts, setReceipts] = useState<PaidReceipt[]>([]);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState<PaidReceipt | null>(null);

  const load = useCallback(async () => {
    const [s, w, r] = await Promise.all([getMembership().catch(() => null), getWallet().catch(() => null), listReceipts().catch(() => [])]);
    setSub(s);
    setWallet(w);
    setReceipts(r);
    if (w?.payoutEmail) setEmail(w.payoutEmail);
  }, []);

  useEffect(() => {
    if (cfg?.enabled) void load();
  }, [cfg?.enabled, load]);

  if (!cfg?.enabled) return null;
  const live = cfg.mode === 'live';

  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    setMsg(null);
    try {
      await fn();
      setMsg(ok);
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'That did not work. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5" data-testid="billing-panel">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-base font-semibold text-white">Billing</h2>
        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#9BA1B0]">
          <ShieldCheck className="h-3 w-3" /> Payments by PayPal{live ? '' : ' · sandbox'}
        </span>
      </div>

      <section className="space-y-2">
        <h3 className="font-mono text-[10px] uppercase tracking-wide text-[#7E8494]">Membership</h3>
        {sub && sub.status !== 'canceled' ? (
          <div className="space-y-2 rounded-lg border border-white/[0.07] bg-white/[0.02] p-3 text-xs text-[#C8CDD9]">
            <div className="flex items-center justify-between">
              <span className="font-medium capitalize text-white">
                {sub.tier === 'free' ? 'Starter' : sub.tier} · {sub.cycle}
              </span>
              <span className="font-mono">{money(sub.amountCents)}</span>
            </div>
            <p className="text-[11px] text-[#9BA1B0]">
              {sub.status === 'past_due'
                ? 'Your last renewal was declined. We will retry automatically; update your card by subscribing again.'
                : sub.cancelAtPeriodEnd
                  ? `Ends ${fmtDate(sub.currentPeriodEndMs)}. You keep access until then.`
                  : `Renews ${fmtDate(sub.currentPeriodEndMs)}${sub.pendingTier ? `, switching to ${sub.pendingTier}` : ''}.`}
            </p>
            {sub.card?.last4 && (
              <p className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#9BA1B0]">
                <CreditCard className="h-3 w-3" /> {sub.card.brand ?? 'Card'} •••• {sub.card.last4}
              </p>
            )}
            <div className="flex gap-2">
              {sub.cancelAtPeriodEnd ? (
                <button type="button" className={BTN} disabled={busy !== null} onClick={() => void act('resume', resumeMembership, 'Your membership will renew as usual.')}>
                  Keep my membership
                </button>
              ) : (
                <button type="button" className={BTN} disabled={busy !== null} onClick={() => void act('cancel', () => cancelMembership(false), 'Canceled. You keep access until the end of this period.')}>
                  {busy === 'cancel' ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Cancel membership
                </button>
              )}
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-[#9BA1B0]">No paid membership. Choose a plan from Memberships.</p>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="font-mono text-[10px] uppercase tracking-wide text-[#7E8494]">Earnings</h3>
        <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3">
          <div className="flex items-baseline justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#C8CDD9]">
              <Wallet className="h-3.5 w-3.5" /> Available
            </span>
            <span className="font-mono text-lg font-semibold tabular-nums text-white" data-testid="earnings-balance">
              {money(wallet?.availableCents ?? 0)}
            </span>
          </div>
          <p className="mt-1 text-[10.5px] text-[#7E8494]">
            From bounties you solved (90% of each) and resale shots you sold (95%). Lifetime {money(wallet?.lifetimeEarnedCents ?? 0)}, paid out{' '}
            {money(wallet?.lifetimePaidOutCents ?? 0)}.
          </p>
          <div className="mt-2.5 flex gap-2">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="PayPal or Venmo email for payouts"
              aria-label="Payout email"
              className="h-8 min-w-0 flex-1 rounded-md border border-white/[0.12] bg-[#0E1015] px-2.5 text-xs text-white outline-none focus:border-accent"
            />
            <button type="button" className={BTN} disabled={busy !== null || !email.trim() || email === wallet?.payoutEmail} onClick={() => void act('email', () => setPayoutEmail(email), 'Payout email saved.')}>
              Save
            </button>
          </div>
          <button
            type="button"
            className={`${PRIMARY} mt-2 w-full`}
            disabled={busy !== null || !wallet?.payoutEmail || (wallet?.availableCents ?? 0) < 100}
            onClick={() => void act('payout', () => requestPayout(), 'Payout sent. PayPal usually delivers within minutes.')}
          >
            {busy === 'payout' ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowUpRight className="h-3.5 w-3.5" />} Withdraw {money(wallet?.availableCents ?? 0)}
          </button>
          {wallet && wallet.payouts.length > 0 && (
            <ul className="mt-2 space-y-0.5 font-mono text-[10.5px] text-[#9BA1B0]">
              {wallet.payouts.slice(0, 5).map((p) => (
                <li key={p.id} className="flex justify-between">
                  <span>
                    {fmtDate(p.createdAtMs)} · {p.status}
                  </span>
                  <span>{money(p.amountCents)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="space-y-1.5">
        <h3 className="font-mono text-[10px] uppercase tracking-wide text-[#7E8494]">Receipts</h3>
        {receipts.length === 0 ? (
          <p className="text-[11px] text-[#9BA1B0]">No card payments yet.</p>
        ) : (
          <ul className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.07]">
            {receipts.slice(0, 12).map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setOpen(r)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs text-[#C8CDD9] hover:text-accent">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <Receipt className="h-3 w-3 shrink-0" />
                    <span className="truncate">{r.lines[0]?.name ?? r.title}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[#9BA1B0]">
                    {fmtDate(r.atMs)} · {money(r.amountCents)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {msg && <p role="status" className="text-[11px] text-[#C8CDD9]">{msg}</p>}
      <p className="text-[10px] text-[#7E8494]">
        Card details are stored by PayPal, never by WorkBenchQ. <a href="/terms.html" target="_blank" rel="noreferrer" className="underline decoration-white/20 hover:text-accent">Terms</a> ·{' '}
        <a href="/privacy.html" target="_blank" rel="noreferrer" className="underline decoration-white/20 hover:text-accent">Privacy</a>
      </p>
      <ReceiptDialog receipt={open ? toReceiptData(open, live) : null} onClose={() => setOpen(null)} />
    </div>
  );
};
