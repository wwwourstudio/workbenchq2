import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, CreditCard, Lock, Printer, ShieldCheck, Wallet, X } from 'lucide-react';
import { formatUsd as formatUsdCore, type Cents } from '../../engine/paymentsCore.ts';

/**
 * Shared payment UI for every money moment in WorkBenchQ (QPU trades, plans, bounty pledges).
 * Neutral palette, orange only on hover/focus. Money is simulated: every surface says
 * "Test mode" plainly, and no card number is ever asked for.
 */

/** Always two decimals for money in checkout and receipts ($1.00, $14.19). */
export function money(cents: Cents): string {
  const sign = cents < 0 ? '−' : '';
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export { formatUsdCore };

export interface LineItem {
  label: string;
  detail?: string;
  cents: Cents;
  /** Shown muted and not counted in the total (e.g. "of which, platform share"). */
  info?: boolean;
}

export const FeeBreakdown: React.FC<{
  items: LineItem[];
  totalLabel?: string;
  totalCents?: Cents;
  className?: string;
}> = ({ items, totalLabel = 'Total', totalCents, className = '' }) => {
  const total = totalCents ?? items.filter((i) => !i.info).reduce((a, i) => a + i.cents, 0);
  return (
    <dl className={`space-y-1 font-mono text-[10.5px] tabular-nums ${className}`}>
      {items.map((i) => (
        <div key={i.label} className={`flex items-baseline justify-between gap-3 ${i.info ? 'pl-2.5 text-[#6E7484]' : 'text-[#A3A8B6]'}`}>
          <dt className="min-w-0 truncate">
            {i.label}
            {i.detail && <span className="text-[#6E7484]"> · {i.detail}</span>}
          </dt>
          <dd className="shrink-0">{money(i.cents)}</dd>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-3 border-t border-white/[0.08] pt-1.5 text-[11.5px] font-semibold text-white">
        <dt>{totalLabel}</dt>
        <dd>{money(total)}</dd>
      </div>
    </dl>
  );
};

/** One honest trust line: secure-looking, and truthful that nothing is charged. */
export const SecureNote: React.FC<{ children?: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <p className={`flex items-start gap-1.5 text-[10px] leading-snug text-[#7E8494] ${className}`}>
    <Lock className="mt-[1px] h-3 w-3 shrink-0" />
    <span>
      {children ?? 'Test mode. No card is charged and no money moves. Every transaction gets a receipt.'}
    </span>
  </p>
);

export const TestModeBadge: React.FC = () => (
  <span className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-white/[0.03] px-1.5 py-[1px] font-mono text-[9.5px] uppercase tracking-wide text-[#9BA1B0]">
    <ShieldCheck className="h-2.5 w-2.5" /> Test mode
  </span>
);

/** Payment source row: wallet credit first, then the (simulated) card on file. No card inputs, ever. */
export const PaymentMethod: React.FC<{ creditCents?: Cents; dueCents: Cents; compact?: boolean }> = ({
  creditCents = 0,
  dueCents,
  compact,
}) => {
  const fromCredit = Math.min(creditCents, dueCents);
  const fromCard = dueCents - fromCredit;
  return (
    <div className={`space-y-1 rounded-md border border-white/[0.07] bg-white/[0.02] ${compact ? 'px-2 py-1.5' : 'px-2.5 py-2'}`}>
      {fromCredit > 0 && (
        <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-[#C8CDD9]">
          <span className="inline-flex items-center gap-1.5">
            <Wallet className="h-3 w-3 text-[#9BA1B0]" /> WorkBenchQ credit
          </span>
          <span>{money(fromCredit)}</span>
        </div>
      )}
      {(fromCard > 0 || fromCredit === 0) && (
        <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-[#C8CDD9]">
          <span className="inline-flex items-center gap-1.5">
            <CreditCard className="h-3 w-3 text-[#9BA1B0]" /> Test card •••• 4242
          </span>
          <span>{money(fromCard)}</span>
        </div>
      )}
    </div>
  );
};

export type EscrowStep = 'pledged' | 'held' | 'awarded' | 'released' | 'refunded';

/** Pledged → Held → Proof verified → Paid out, with the refund branch shown honestly. */
export const EscrowTimeline: React.FC<{ state: EscrowStep; compact?: boolean }> = ({ state, compact }) => {
  const steps: Array<{ id: EscrowStep; label: string }> = [
    { id: 'pledged', label: 'Pledged' },
    { id: 'held', label: 'In escrow' },
    { id: 'awarded', label: 'Proof verified' },
    { id: 'released', label: 'Paid to solver' },
  ];
  const order = steps.map((s) => s.id);
  const reached = state === 'refunded' ? 0 : order.indexOf(state);
  return (
    <ol className={`flex items-center gap-1 font-mono ${compact ? 'text-[9.5px]' : 'text-[10px]'} text-[#7E8494]`} aria-label="Escrow status">
      {steps.map((s, i) => {
        const done = i <= reached && state !== 'refunded';
        return (
          <li key={s.id} className="flex min-w-0 items-center gap-1">
            <span
              className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                done ? 'border-line-strong bg-tint text-white' : 'border-white/[0.12]'
              }`}
            >
              {done && <Check className="h-2.5 w-2.5" />}
            </span>
            <span className={`truncate ${done ? 'text-[#C8CDD9]' : ''}`}>{s.label}</span>
            {i < steps.length - 1 && <span className="mx-0.5 h-px w-3 shrink-0 bg-white/[0.12]" />}
          </li>
        );
      })}
      {state === 'refunded' && <li className="ml-1 text-amber-300">Refunded</li>}
    </ol>
  );
};

export interface ReceiptData {
  number: string;
  title: string;
  atMs: number;
  status: 'paid' | 'credited' | 'pledged' | 'escrowed' | 'used' | 'refunded';
  counterparty?: string;
  items: LineItem[];
  totalLabel?: string;
  totalCents?: Cents;
  footnote?: string;
  /** A real charge (PayPal live mode): hides the test-mode labels. */
  live?: boolean;
}

const STATUS_LABEL: Record<ReceiptData['status'], string> = {
  paid: 'Paid',
  credited: 'Credited',
  pledged: 'Pledged',
  escrowed: 'In escrow',
  used: 'Used',
  refunded: 'Refunded',
};

/** Stable receipt number from any id: WBQ-XXXX-XXXX. */
export function receiptNumber(id: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  const s = h.toString(36).toUpperCase().padStart(8, '0').slice(-8);
  return `WBQ-${s.slice(0, 4)}-${s.slice(4)}`;
}

/** Print only the open receipt (see the print rules in index.css), not the whole app. */
function printReceipt() {
  document.body.classList.add('wbq-print-receipt');
  const done = () => {
    document.body.classList.remove('wbq-print-receipt');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}

export const ReceiptCard: React.FC<{ receipt: ReceiptData; onClose?: () => void }> = ({ receipt, onClose }) => {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    const lines = [
      `WorkBenchQ receipt ${receipt.number}`,
      receipt.title,
      new Date(receipt.atMs).toLocaleString(),
      ...receipt.items.map((i) => `${i.label}${i.detail ? ` (${i.detail})` : ''}: ${money(i.cents)}`),
      `${receipt.totalLabel ?? 'Total'}: ${money(receipt.totalCents ?? receipt.items.filter((i) => !i.info).reduce((a, i) => a + i.cents, 0))}`,
      ...(receipt.live ? [] : ['Test mode: no money moved.']),
    ];
    void navigator.clipboard?.writeText(lines.join('\n')).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };
  return (
    <div className="wbq-receipt rounded-xl border border-white/[0.1] bg-[#111318] p-4 text-left" data-testid="receipt">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-display text-[13px] font-semibold text-white">WorkBenchQ</span>
            {!receipt.live && <TestModeBadge />}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-[#7E8494]">Receipt {receipt.number}</div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-tint px-2 py-0.5 font-mono text-[10px] text-white">
          <Check className="h-3 w-3" /> {STATUS_LABEL[receipt.status]}
        </span>
      </div>
      <div className="mt-3 border-t border-dashed border-white/[0.1] pt-3">
        <div className="text-[12.5px] font-medium text-white">{receipt.title}</div>
        <div className="mt-0.5 font-mono text-[10px] text-[#7E8494]">
          {new Date(receipt.atMs).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
          {receipt.counterparty ? ` · ${receipt.counterparty}` : ''}
        </div>
      </div>
      <FeeBreakdown className="mt-3" items={receipt.items} totalLabel={receipt.totalLabel} totalCents={receipt.totalCents} />
      {receipt.footnote && <p className="mt-2 text-[10px] leading-snug text-[#7E8494]">{receipt.footnote}</p>}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-dashed border-white/[0.1] pt-2.5">
        <SecureNote>{receipt.live ? 'Paid securely through PayPal.' : 'Test transaction. No real money moved.'}</SecureNote>
        <div className="flex shrink-0 items-center gap-1 print:hidden">
          <button type="button" onClick={copy} className="rounded p-1 text-[#9BA1B0] hover:text-accent" aria-label="Copy receipt">
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
          <button type="button" onClick={printReceipt} className="rounded p-1 text-[#9BA1B0] hover:text-accent" aria-label="Print receipt">
            <Printer className="h-3.5 w-3.5" />
          </button>
          {onClose && (
            <button type="button" onClick={onClose} autoFocus className="rounded p-1 text-[#9BA1B0] hover:text-accent" aria-label="Close receipt">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

/** Receipt in a small centered dialog (Escape or backdrop closes). */
export const ReceiptDialog: React.FC<{ receipt: ReceiptData | null; onClose: () => void }> = ({ receipt, onClose }) => {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!receipt) return;
    // Capture phase + stopPropagation: Escape closes only the receipt, not the modal it opened from.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      closeRef.current();
    };
    const opener = document.activeElement as HTMLElement | null;
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      opener?.focus?.();
    };
  }, [receipt]);
  if (!receipt) return null;
  // Portal: receipts open from inside 3D-transformed cards, where position:fixed would be trapped.
  return createPortal(
    <div
      className="wbq-receipt-portal fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Receipt ${receipt.number}`}
      onClick={(e) => {
        e.stopPropagation(); // React bubbles portal events to the opener (e.g. a flippable card)
        onClose();
      }}
    >
      <div className="w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
        <ReceiptCard receipt={receipt} onClose={onClose} />
      </div>
    </div>,
    document.body,
  );
};
