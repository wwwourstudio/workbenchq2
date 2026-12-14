import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Coins,
  Crosshair,
  Download,
  FileCheck2,
  HandCoins,
  LayoutGrid,
  List,
  Lock,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import {
  KERNEL_BOUNTY_FEE_PCT,
  KERNEL_LICENSE_DETAIL,
  KERNEL_LICENSE_LABEL,
  bountyPayout,
  formatUsd,
  sponsorsOf,
  targetProgress,
  totalPledgedCents,
  type KernelCreditMode,
  type KernelLicense,
  type KernelStatus,
  type KernelTarget,
  type PublicKernel,
} from '../../engine/kernelsOfTruth.ts';
import { PLATFORM_FEE_BPS, feeSplit, formatUsdShort } from '../../engine/paymentsCore.ts';
import {
  candidatesFor,
  claimCandidate,
  claimSecretFor,
  dismissCandidate,
  exportClaimKeys,
  huntKernel,
  importClaimKeys,
  listCandidates,
  listKernels,
  listMySolvedKernelIds,
  onCandidatesChanged,
  onKernelDiscovered,
  type KernelCandidate,
  type KernelDiscovery,
  pledgeBounty,
  postKernel,
  setKernelCredit,
} from '../../services/kernelsService.ts';
import { QPU_SYSTEM_BY_ID } from '../../engine/qpuCatalogAndPricing.ts';
import { summarizeHoldings } from '../../engine/qpuMarket.ts';
import { qpuMarketStore, useQpuMarket } from '../../store/qpuMarketStore.ts';
import { EscrowTimeline, FeeBreakdown, ReceiptDialog, SecureNote, receiptNumber, type ReceiptData } from '../payments/PaymentUi.tsx';
import { CardCheckout, usePaymentsConfig } from '../payments/PayPalCardFields.tsx';
import { Button, EmptyState, InlineNotice, Panel, PanelHeader, Segmented } from '../neural/NeuralUi.tsx';
import { DomainChip, KernelMark, KernelStatusPill, ProofChecks, shortHash, timeAgo } from './KernelBits.tsx';
import { Mastery100KernelsGrid, type MasteryBountyDraft } from './Mastery100KernelsGrid.tsx';
import type { QuantumMasteryCapability } from '../../engine/quantumMasteryCatalog';
import type { MasteryLaunchTarget } from '../MasteryCatalogStage';

interface Props {
  isSignedIn: boolean;
  displayName: string | null;
  onRequireAuth(reason: string): void;
  onOpenAudit(): void;
  /** Hunt an open kernel: set the simulation to its envelope and open the lattice. */
  onHunt(kernel: PublicKernel): void;
  /** Launch any Mastery 100 capability into Solver, Deep Research, or Chat. */
  onLaunchMasteryCapability?: (cap: QuantumMasteryCapability, target: MasteryLaunchTarget) => void;
  /** Kernel to scroll to and expand (from the discovery moment). */
  focusKernelId?: string | null;
}

type Filter = 'all' | KernelStatus;
type Sort = 'bounty' | 'newest' | 'hunted' | 'closing';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70';
const INPUT = `w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-2 text-[13px] text-white placeholder:text-[#6B7080] hover:border-white/20 focus:border-accent/70 ${FOCUS}`;
const DAY = 24 * 60 * 60 * 1000;

function useCandidates(): KernelCandidate[] {
  const [c, setC] = useState<KernelCandidate[]>(() => listCandidates());
  useEffect(() => onCandidatesChanged(setC), []);
  return c;
}

const CreditPicker: React.FC<{
  value: KernelCreditMode;
  onChange(v: KernelCreditMode): void;
  displayName: string | null;
}> = ({ value, onChange, displayName }) => (
  <Segmented
    ariaLabel="Credit"
    size="sm"
    value={value}
    onChange={onChange}
    options={[
      { value: 'anonymous', label: 'Anonymous' },
      { value: 'username', label: displayName ? `As ${displayName}` : 'Username', title: displayName ? undefined : 'Add a display name in Account' },
    ]}
  />
);

function deadlineLabel(k: PublicKernel, now = Date.now()): string | null {
  if (k.deadlineMs === null || k.status === 'solved') return null;
  const d = Math.ceil((k.deadlineMs - now) / DAY);
  return d <= 0 ? 'bounty lapsed' : `${d}d left`;
}

// --- Bounty workflow --------------------------------------------------------------------------

const STEPS: Array<{ icon: React.ReactNode; title: string; body: string }> = [
  { icon: <Plus className="h-3.5 w-3.5" />, title: 'Offer a problem', body: 'A sponsor posts a checkable target, by name or anonymously.' },
  { icon: <HandCoins className="h-3.5 w-3.5" />, title: 'Pledge a bounty', body: 'Anyone can add to the pool. Pledges today; escrow when payments go live.' },
  { icon: <Crosshair className="h-3.5 w-3.5" />, title: 'Hunt locally', body: 'Solvers run on their own device. Raw work never leaves it.' },
  { icon: <ShieldCheck className="h-3.5 w-3.5" />, title: 'Prove it', body: 'A Groth16 receipt the server re-verifies. No proof, no payout.' },
  { icon: <Trophy className="h-3.5 w-3.5" />, title: 'Credit and payout', body: `Solver gets credit and ${100 - KERNEL_BOUNTY_FEE_PCT}% of the pool; ${KERNEL_BOUNTY_FEE_PCT}% platform fee.` },
];

const HowItWorks: React.FC = () => (
  <details className="group kot-glass-card rounded-2xl p-3 sm:px-4 sm:py-3">
    <summary className={`flex cursor-pointer list-none items-center justify-between gap-2 text-[12px] font-medium text-white/90 hover:text-white ${FOCUS} rounded`}>
      <span className="flex items-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-[#ff4d00] shadow-[0_0_8px_#ff4d00]" />
        How Kernels &amp; Bounties Work
        <span className="hidden text-[11px] font-normal text-[#8E94A4] sm:inline">
          · Offer target → Pledge bounty → Hunt locally → Prove with Groth16 → Payout
        </span>
      </span>
      <span className="text-[11px] font-mono text-[#ff6e30] group-open:hidden">Expand</span>
      <span className="hidden text-[11px] font-mono text-[#8E94A4] group-open:inline">Hide</span>
    </summary>
    <ol className="mt-3 grid gap-2 border-t border-white/[0.07] pt-3 sm:grid-cols-5">
      {STEPS.map((s, i) => (
        <li key={s.title} className="relative flex gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.02] p-2.5 sm:block">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#ff4d00]/35 bg-[#ff4d00]/12 text-[#ff6e30]">
              {s.icon}
            </span>
            <span className="font-mono text-[10px] text-[#7E8494]">0{i + 1}</span>
            {i < STEPS.length - 1 && (
              <span aria-hidden="true" className="hidden h-px flex-1 bg-gradient-to-r from-[#ff4d00]/35 to-white/[0.06] sm:block" />
            )}
          </div>
          <div className="min-w-0 sm:mt-2">
            <div className="text-[12px] font-medium text-white">{s.title}</div>
            <p className="mt-0.5 text-[11px] leading-snug text-[#8E94A4]">{s.body}</p>
          </div>
        </li>
      ))}
    </ol>
    <details className="group/lic mt-2.5 px-1 text-[12px] text-[#A3A8B6]">
      <summary className={`cursor-pointer list-none text-[11.5px] text-[#8E94A4] hover:text-[#ff6e30] ${FOCUS} rounded`}>
        What does a sponsor get? <span className="text-[#6B7080] group-open/lic:hidden">Show licensing &amp; escrow terms</span>
      </summary>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {(Object.keys(KERNEL_LICENSE_LABEL) as KernelLicense[]).map((l) => (
          <div key={l} className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-2.5">
            <div className="font-medium text-white">{KERNEL_LICENSE_LABEL[l]}</div>
            <p className="mt-0.5 text-[11.5px] leading-snug text-[#8E94A4]">{KERNEL_LICENSE_DETAIL[l]}</p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11.5px] leading-snug text-[#7E8494]">
        Every sponsor is credited on the kernel and gets the verifiable receipt bundle (proof, commitments, envelope). If the deadline passes
        unsolved, pledges lapse and card-funded escrow is refunded in full. Pledges are never charged; card-funded bounties are held in escrow until a verified proof.
      </p>
    </details>
  </details>
);

// --- 3D bounty orbit --------------------------------------------------------------------------

const BountyOrbit: React.FC<{ kernels: PublicKernel[]; onPick(id: string): void }> = ({ kernels, onPick }) => {
  const items = kernels.slice(0, 6);
  const n = Math.max(items.length, 1);
  const wrap = useRef<HTMLDivElement | null>(null);
  const cards = useRef<Array<HTMLButtonElement | null>>([]);
  const angle = useRef(0);
  const paused = useRef(false);
  const drag = useRef<{ x: number; a: number } | null>(null);

  // A carousel in true 3D: every card sits on a ring; depth sets its scale, fade and stacking, so
  // nothing renders mirrored. It turns slowly, stops under the pointer, and can be dragged.
  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = performance.now();
    const place = () => {
      const w = wrap.current?.clientWidth ?? 440;
      const rx = Math.min(250, w / 2 - 80);
      cards.current.forEach((el, i) => {
        if (!el) return;
        const t = angle.current + (i / n) * Math.PI * 2;
        const z = Math.cos(t); // 1 front, -1 back
        const x = Math.sin(t) * rx;
        const y = -z * 10;
        const scale = 0.72 + 0.28 * ((z + 1) / 2);
        el.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px) rotateY(${Math.sin(t) * -28}deg) scale(${scale})`;
        // Dim with brightness, not opacity, so cards behind never show through the ones in front.
        el.style.filter = `brightness(${(0.4 + 0.6 * ((z + 1) / 2)).toFixed(3)})`;
        el.style.zIndex = String(Math.round((z + 1) * 50));
        el.tabIndex = z > 0.6 ? 0 : -1;
      });
    };
    const tick = (t: number) => {
      const dt = Math.min(64, t - last);
      last = t;
      if (!paused.current && !drag.current && !reduced) angle.current -= dt * 0.00018;
      place();
      raf = requestAnimationFrame(tick);
    };
    place();
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [n]);

  if (items.length === 0) return null;
  return (
    <div
      ref={wrap}
      className="relative h-[190px] w-full touch-pan-y select-none sm:h-[240px]"
      style={{ perspective: '900px' }}
      aria-label="Top bounties"
      onPointerEnter={() => (paused.current = true)}
      onPointerLeave={() => {
        paused.current = false;
        drag.current = null;
      }}
      onPointerDown={(e) => (drag.current = { x: e.clientX, a: angle.current })}
      onPointerMove={(e) => {
        if (drag.current) angle.current = drag.current.a + (e.clientX - drag.current.x) / 140;
      }}
      onPointerUp={() => (drag.current = null)}
    >
      <div aria-hidden="true" className="absolute left-1/2 top-[58%] h-[46px] w-[78%] -translate-x-1/2 rounded-[50%] border border-white/[0.06]" />
      <div className="absolute inset-0" style={{ perspective: '900px' }}>
        {items.map((k, i) => {
          const solved = k.status === 'solved';
          const total = totalPledgedCents(k);
          return (
            <button
              key={k.id}
              ref={(el) => {
                cards.current[i] = el;
              }}
              type="button"
              onClick={() => onPick(k.id)}
              className={`absolute left-1/2 top-1/2 h-[108px] w-[150px] rounded-xl border bg-[#1A1C23] p-3 text-left shadow-[0_22px_44px_-20px_rgba(0,0,0,0.95)] transition-colors hover:border-accent ${FOCUS} ${
                solved ? 'border-white/[0.16]' : 'border-white/[0.1]'
              }`}
              title={k.title}
            >
              <div className="flex items-center justify-between">
                <span className={`h-1.5 w-1.5 rounded-full ${solved ? 'bg-emerald-400/80' : k.status === 'in_progress' ? 'bg-amber-400/80' : 'bg-[#6B7080]'}`} />
                <span className="font-mono text-[9.5px] uppercase tracking-wider text-[#7E8494]">{solved ? 'solved' : k.status === 'in_progress' ? 'hunting' : 'open'}</span>
              </div>
              <div className="mt-2 font-mono text-[21px] font-semibold leading-none text-white">{total > 0 ? formatUsdShort(total) : '—'}</div>
              <div className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-[#A3A8B6]">{k.title}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

// --- Pledge form --------------------------------------------------------------------------

function bountyReceiptFor(kernel: PublicKernel, b: PublicKernel['bounties'][number]): ReceiptData {
  const split = feeSplit(b.amountCents, PLATFORM_FEE_BPS.kernel_bounty);
  return {
    number: receiptNumber(b.id),
    title: `Bounty pledge · ${kernel.title}`,
    atMs: b.createdAtMs,
    status: b.state === 'refunded' ? 'refunded' : b.state === 'pledged' ? 'pledged' : 'escrowed',
    counterparty: b.sponsor,
    items: [
      { label: 'Pledge', cents: b.amountCents },
      ...(b.shotsK ? [{ label: `+ ${b.shotsK}k QPU shots`, detail: 'escrowed on the sponsor device', cents: 0, info: true }] : []),
      { label: `Solver receives on proof (${100 - PLATFORM_FEE_BPS.kernel_bounty / 100}%)`, cents: split.net, info: true },
      { label: `Platform fee (${PLATFORM_FEE_BPS.kernel_bounty / 100}%, on release)`, cents: split.fee, info: true },
    ],
    totalLabel: b.state === 'refunded' ? 'Returned to sponsor' : 'Pledged',
    footnote:
      b.state === 'awarded'
        ? `Proof verified. Owed to ${kernel.solvedBy ?? 'the solver'}.`
        : b.state === 'refunded'
          ? 'The deadline passed unsolved, so the pledge lapsed. Nothing was charged.'
          : 'Released only when a verified proof solves this kernel. Returned if the deadline passes.',
  };
}

const PledgeForm: React.FC<{
  kernel: PublicKernel;
  displayName: string | null;
  onDone(k: PublicKernel): void;
}> = ({ kernel, displayName, onDone }) => {
  const [amount, setAmount] = useState('50');
  const [note, setNote] = useState('');
  const [credit, setCredit] = useState<KernelCreditMode>('anonymous');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Compute bounty: add QPU shots you hold on the marketplace (escrowed on this device).
  const { market } = useQpuMarket();
  const holdings = useMemo(() => summarizeHoldings(market).filter((h) => h.available >= 1000), [market]);
  const [shotSystem, setShotSystem] = useState<string>('');
  const [shotsK, setShotsK] = useState(0);
  const maxK = Math.floor(
    Math.max(0, ...market.lots.filter((l) => l.systemId === shotSystem).map((l) => l.shots - l.listedShots - l.escrowedShots)) / 1000,
  );
  const cents = amount.trim() === '' ? 0 : Math.round(Number(amount) * 100);
  const usdValid = Number.isFinite(cents) && cents >= 100 && cents <= 10_000_000;
  const withShots = Boolean(shotSystem) && shotsK >= 1 && shotsK <= maxK;
  const valid = usdValid || (withShots && cents === 0);
  // Card payments on: a USD bounty is charged into escrow now (released on proof, refunded on lapse).
  const payCfg = usePaymentsConfig();
  const byCard = Boolean(payCfg?.enabled) && usdValid && !withShots;
  const [cardStep, setCardStep] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    if (byCard) {
      setCardStep(true);
      return;
    }
    setBusy(true);
    setError(null);
    let escrowId: string | null = null;
    try {
      let lotId: string | undefined;
      if (withShots) {
        const escrow = qpuMarketStore.pledgeToBounty(shotSystem, kernel.id, shotsK * 1000);
        escrowId = escrow.id;
        lotId = escrow.lotId;
      }
      onDone(
        await pledgeBounty(kernel.id, {
          amountCents: usdValid ? cents : 0,
          note: note.trim() || undefined,
          credit,
          displayName: displayName ?? undefined,
          ...(withShots ? { shotsK, lotId } : {}),
        }),
      );
    } catch (err) {
      if (escrowId) qpuMarketStore.settleEscrow(escrowId, 'refund');
      setError(err instanceof Error ? err.message : 'Could not post the pledge.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2 rounded-lg border border-white/[0.08] bg-[#14161C] p-2.5">
      <div className="flex flex-wrap gap-1">
        {[25, 100, 500, 1000].map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setAmount(String(v))}
            className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors hover:border-accent hover:text-accent ${FOCUS} ${
              amount === String(v) ? 'border-line-strong bg-tint text-white' : 'border-white/[0.08] text-[#A3A8B6]'
            }`}
          >
            ${v}
          </button>
        ))}
        <input
          aria-label="Amount in USD"
          className={`${INPUT} h-6 w-20 py-0 font-mono text-[11.5px]`}
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
          aria-invalid={!valid}
        />
      </div>
      {holdings.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 font-mono text-[11px] text-[#A3A8B6]">
          <span>+ shots</span>
          <select
            aria-label="QPU shots to pledge"
            className={`${INPUT} h-6 w-auto py-0 text-[11px]`}
            value={shotSystem}
            onChange={(e) => {
              setShotSystem(e.target.value);
              setShotsK(e.target.value ? 1 : 0);
            }}
          >
            <option value="">none</option>
            {holdings.map((h) => (
              <option key={h.systemId} value={h.systemId}>
                {QPU_SYSTEM_BY_ID[h.systemId]?.name ?? h.systemId} ({Math.floor(h.available / 1000)}k free)
              </option>
            ))}
          </select>
          {shotSystem && (
            <input
              aria-label="Thousands of shots"
              className={`${INPUT} h-6 w-14 py-0 text-[11px]`}
              inputMode="numeric"
              value={shotsK || ''}
              onChange={(e) => setShotsK(Math.min(maxK, Number(e.target.value.replace(/\D/g, '')) || 0))}
            />
          )}
          {shotSystem && <span>k of {maxK}k</span>}
        </div>
      )}
      <input className={`${INPUT} py-1.5 text-[12px]`} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why this matters (optional)" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CreditPicker value={credit} onChange={setCredit} displayName={displayName} />
        <Button type="submit" size="sm" variant="primary" busy={busy} disabled={!valid}>
          {byCard ? 'Fund' : 'Pledge'} {valid ? [usdValid ? formatUsd(cents) : '', withShots ? `${shotsK}k shots` : ''].filter(Boolean).join(' + ') : ''}
        </Button>
      </div>
      {valid && (
        <div className="space-y-1.5 rounded-md border border-white/[0.06] bg-white/[0.02] p-2">
          <FeeBreakdown
            items={[
              ...(usdValid ? [{ label: 'Your pledge', cents }] : []),
              ...(usdValid
                ? [
                    { label: `Solver receives on proof (${100 - PLATFORM_FEE_BPS.kernel_bounty / 100}%)`, cents: feeSplit(cents, PLATFORM_FEE_BPS.kernel_bounty).net, info: true },
                    { label: `Platform fee (${PLATFORM_FEE_BPS.kernel_bounty / 100}%, only on release)`, cents: feeSplit(cents, PLATFORM_FEE_BPS.kernel_bounty).fee, info: true },
                  ]
                : []),
            ]}
            totalLabel={byCard ? 'Charged to escrow today' : withShots ? `Pledged${usdValid ? '' : ' (shots only)'} + ${shotsK}k QPU shots in escrow` : 'Pledged today'}
            totalCents={usdValid ? cents : 0}
          />
          <EscrowTimeline state={byCard ? 'held' : 'pledged'} compact />
          <p className="text-[10px] leading-snug text-[#7E8494]">
            Released only when a verified proof solves this kernel. Returned in full if the deadline passes unsolved.
          </p>
        </div>
      )}
      {byCard && cardStep && (
        <CardCheckout
          purpose="bounty"
          params={{ kernelId: kernel.id, amountCents: cents, credit, displayName: displayName ?? undefined, note: note.trim() || undefined }}
          amountCents={cents}
          ctaLabel={`Pay ${formatUsd(cents)} into escrow`}
          onBusyChange={setBusy}
          onPaid={() => {
            setCardStep(false);
            void listKernels().then((all) => {
              const k = all.find((x) => x.id === kernel.id);
              if (k) onDone(k);
            });
          }}
        />
      )}
      {!byCard && (
        <SecureNote>
          {payCfg?.enabled && withShots
            ? 'QPU shots are escrowed on this device. To fund a cash bounty by card, pledge USD on its own.'
            : 'Pledge, not payment: nothing is charged now. Test mode until payments go live and you confirm.'}
        </SecureNote>
      )}
      {error && (
        <p role="alert" className="text-[11.5px] text-rose-300">
          {error}
        </p>
      )}
    </form>
  );
};

// --- Kernel tile (3D, flips to details) -----------------------------------------------------

const TargetChips: React.FC<{ target: KernelTarget }> = ({ target }) => (
  <dl className="flex flex-wrap gap-1 font-mono text-[10.5px] text-[#A3A8B6]">
    {[
      ['silent ≥', `${target.minSilentPct}%`],
      ['ε ≤', String(target.maxEpsQ15)],
      ['lanes ≥', String(target.minLanes)],
      ...(target.maxDeltaQ15 !== undefined ? [['m =', String(target.maxDeltaQ15)]] : []),
    ].map(([k, v]) => (
      <div key={k} className="rounded border border-white/[0.07] bg-white/[0.02] px-1.5 py-0.5">
        <dt className="inline text-[#6B7080]">{k} </dt>
        <dd className="inline">{v}</dd>
      </div>
    ))}
  </dl>
);

const KernelTile: React.FC<{
  kernel: PublicKernel;
  focused: boolean;
  isSignedIn: boolean;
  displayName: string | null;
  solvedByMe: boolean;
  candidates: KernelCandidate[];
  layout: 'deck' | 'list';
  onUpdate(k: PublicKernel): void;
  onRequireAuth(reason: string): void;
  onHunt(k: PublicKernel): void;
  onTag(tag: string): void;
  onClaimed(): void;
}> = ({ kernel, focused, isSignedIn, displayName, solvedByMe, candidates, layout, onUpdate, onRequireAuth, onHunt, onTag, onClaimed }) => {
  const [flipped, setFlipped] = useState(false);
  const [bountyReceipt, setBountyReceipt] = useState<ReceiptData | null>(null);
  const [pledging, setPledging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const ref = useRef<HTMLDivElement | null>(null);
  const solved = kernel.status === 'solved';
  const total = totalPledgedCents(kernel);
  const payout = bountyPayout(kernel);
  const secret = claimSecretFor(kernel.id);
  const canCredit = Boolean(secret) || solvedByMe;
  const matches = useMemo(() => (solved ? [] : candidatesFor(kernel.target)), [solved, kernel.target, candidates]);
  const nearest = useMemo(() => {
    if (solved || !kernel.target || candidates.length === 0) return 0;
    return Math.max(...candidates.map((c) => targetProgress(kernel.target as KernelTarget, c)));
  }, [solved, kernel.target, candidates]);
  const deadline = deadlineLabel(kernel);
  const sponsors = sponsorsOf(kernel);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (!focused) return;
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (solved) setFlipped(true);
  }, [focused, solved]);

  const act = async (fn: () => Promise<PublicKernel>) => {
    setBusy(true);
    setError(null);
    try {
      onUpdate(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const submitProof = async () => {
    const best = matches[0];
    if (!best) return;
    setBusy(true);
    setError(null);
    try {
      const r = await claimCandidate(best.fingerprint);
      if (r.outcome === 'known') setError(`Already on record${r.kernel ? ` as “${r.kernel.title}”` : ''}.`);
      onClaimed();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not submit the proof.');
    } finally {
      setBusy(false);
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (reduced || flipped || layout !== 'deck' || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    setTilt({ x: ((e.clientY - r.top) / r.height - 0.5) * -7, y: ((e.clientX - r.left) / r.width - 0.5) * 9 });
  };

  const front = (
    <div className="flex h-full flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <KernelStatusPill status={kernel.status} />
          <DomainChip domain={kernel.domain} />
          {deadline && <span className="font-mono text-[10.5px] text-[#7E8494]">{deadline}</span>}
        </div>
        <div className="shrink-0 text-right">
          <div className={`font-mono text-[22px] font-semibold leading-none tabular-nums ${total > 0 ? 'text-white' : 'text-[#5A5F6C]'}`}>
            {total > 0 ? formatUsdShort(total) : '$0'}
          </div>
          <div className="mt-0.5 text-[10px] uppercase tracking-[0.1em] text-[#7E8494]">{solved ? (total > 0 ? 'awarded' : 'credit only') : 'bounty pool'}</div>
        </div>
      </div>

      <h3 id={`kernel-${kernel.id}`} className="mt-3 font-display text-[15.5px] font-semibold leading-snug tracking-tight text-white">
        {kernel.title}
      </h3>
      <p className={`mt-1 text-[12.5px] leading-relaxed text-[#9499A8] ${layout === 'deck' ? 'line-clamp-3' : ''}`}>{kernel.statement}</p>

      {kernel.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {kernel.tags.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => onTag(t)}
              className={`rounded-full border border-white/[0.07] px-1.5 py-px font-mono text-[10px] text-[#8E94A4] hover:border-accent hover:text-accent ${FOCUS}`}
            >
              #{t}
            </button>
          ))}
        </div>
      )}

      <div className="mt-auto pt-3">
        {kernel.target && !solved && <TargetChips target={kernel.target} />}
        {!solved && nearest > 0 && (
          <div className="mt-2" title="How close your best local candidate is to this target">
            <div className="flex justify-between text-[10.5px] text-[#7E8494]">
              <span>Your best run</span>
              <span className="font-mono">{Math.round(nearest * 100)}%</span>
            </div>
            <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
              <div className="h-full rounded-full bg-accent-muted" style={{ width: `${Math.round(nearest * 100)}%` }} />
            </div>
          </div>
        )}
        {solved && (
          <div className="flex items-center gap-2 text-[12px] text-[#A3A8B6]">
            <KernelMark size={22} />
            <span className="min-w-0 truncate">
              Solved by <span className="font-medium text-white">{kernel.solvedBy}</span>
              {kernel.solvedAtMs ? <span className="text-[#7E8494]"> · {timeAgo(kernel.solvedAtMs)}</span> : null}
            </span>
          </div>
        )}
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
          <span className="min-w-0 truncate text-[11px] text-[#7E8494]">
            {solved
              ? sponsors.length > 0
                ? `Sponsored by ${sponsors.slice(0, 2).join(', ')}${sponsors.length > 2 ? ` +${sponsors.length - 2}` : ''}`
                : `First found · ${kernel.proof.lanes ?? 0} lanes`
              : `${kernel.postedBy} · ${kernel.hunters > 0 ? `${kernel.hunters} hunting` : 'no hunters yet'}`}
          </span>
          <div className="flex shrink-0 gap-1.5">
            {!solved &&
              (matches.length > 0 ? (
                <Button size="sm" variant="primary" icon={<FileCheck2 className="h-3.5 w-3.5" />} busy={busy} onClick={() => void submitProof()} title="Send your matching verified window">
                  Submit proof
                </Button>
              ) : (
                <Button
                  size="sm"
                  icon={<Crosshair className="h-3.5 w-3.5" />}
                  busy={busy}
                  onClick={() =>
                    void act(async () => {
                      const k = await huntKernel(kernel.id);
                      onHunt(k);
                      return k;
                    })
                  }
                  title="Set the simulation to this target's envelope and open the lattice"
                >
                  Hunt
                </Button>
              ))}
            <Button size="sm" variant="ghost" onClick={() => setFlipped(true)} aria-label={`Details for ${kernel.title}`}>
              {solved ? 'Proof' : 'Bounty'}
              <ArrowRight className="h-3 w-3" />
            </Button>
          </div>
        </div>
        {error && !flipped && (
          <p role="alert" className="mt-1.5 text-[11.5px] text-rose-300">
            {error}
          </p>
        )}
      </div>
    </div>
  );

  const back = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5">
        <span className="min-w-0 truncate text-[12.5px] font-medium text-white">{kernel.title}</span>
        <button
          type="button"
          onClick={() => {
            setFlipped(false);
            setPledging(false);
          }}
          aria-label="Back to the card"
          className={`rounded-md p-1 text-[#8E94A4] hover:bg-white/[0.05] hover:text-accent ${FOCUS}`}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 text-[12px]">
        {solved ? (
          <>
            <ProofChecks kernel={kernel} compact />
            {kernel.proof.commitments && (
              <dl className="grid gap-y-0.5 font-mono text-[10.5px] text-[#A3A8B6]">
                {(['prev', 'next', 'codes', 'truth'] as const).map((key) => (
                  <div key={key} className="flex gap-2">
                    <dt className="w-10 text-[#6B7080]">{key}</dt>
                    <dd className="truncate">{shortHash(kernel.proof.commitments?.[key], 14)}</dd>
                  </div>
                ))}
                <div className="flex gap-2">
                  <dt className="w-10 text-[#6B7080]">win</dt>
                  <dd>
                    seq {kernel.proof.seq} · m={kernel.proof.envelope?.maxDeltaQ15} · ε={kernel.proof.envelope?.epsQ15}
                  </dd>
                </div>
              </dl>
            )}
          </>
        ) : (
          kernel.target && (
            <div>
              <div className="text-[11px] uppercase tracking-[0.1em] text-[#7E8494]">To solve</div>
              <p className="mt-1 text-[#A3A8B6]">
                One verified window of at least {kernel.target.minLanes} lanes with {kernel.target.minSilentPct}% silent at ε ≤ {kernel.target.maxEpsQ15}
                {kernel.target.maxDeltaQ15 !== undefined ? ` and m = ${kernel.target.maxDeltaQ15}` : ''}.
              </p>
            </div>
          )
        )}

        <div>
          <div className="flex items-baseline justify-between">
            <span className="text-[11px] uppercase tracking-[0.1em] text-[#7E8494]">Bounty</span>
            <span className="text-[10.5px] text-[#6B7080]">{KERNEL_LICENSE_LABEL[kernel.license]}</span>
          </div>
          {total > 0 ? (
            <div className="mt-1 grid grid-cols-3 gap-1 rounded-lg border border-white/[0.07] p-2 text-center font-mono">
              <div>
                <div className="text-[13px] text-white">{formatUsd(payout.gross)}</div>
                <div className="text-[9.5px] text-[#7E8494]">pool</div>
              </div>
              <div>
                <div className="text-[13px] text-white">{formatUsd(payout.net)}</div>
                <div className="text-[9.5px] text-[#7E8494]">to solver</div>
              </div>
              <div>
                <div className="text-[13px] text-[#A3A8B6]">{formatUsd(payout.fee)}</div>
                <div className="text-[9.5px] text-[#7E8494]">{KERNEL_BOUNTY_FEE_PCT}% fee</div>
              </div>
            </div>
          ) : (
            <p className="mt-1 text-[#8E94A4]">No pledges yet{solved ? '. Credit only.' : '. Be the first sponsor.'}</p>
          )}
          {total > 0 && (
            <div className="mt-1.5">
              <EscrowTimeline
                compact
                state={solved ? 'awarded' : kernel.bounties.some((b) => b.state === 'refunded') && !kernel.bounties.some((b) => b.state === 'pledged') ? 'refunded' : 'pledged'}
              />
            </div>
          )}
          {kernel.bounties.length > 0 && (
            <ul className="mt-2 space-y-1">
              {kernel.bounties.map((b) => (
                <li
                  key={b.id}
                  className="flex cursor-pointer items-baseline justify-between gap-2 rounded px-0.5 hover:bg-white/[0.03]"
                  title="View pledge receipt"
                  onClick={(e) => {
                    e.stopPropagation();
                    setBountyReceipt(bountyReceiptFor(kernel, b));
                  }}
                >
                  <span className="min-w-0 truncate text-[#D6DAE4]">
                    <span className="font-mono text-white">{formatUsd(b.amountCents)}</span> · {b.sponsor}
                    {b.shotsK ? <span className="text-[#8E94A4]"> + {b.shotsK}k shots</span> : null}
                    {b.note && <span className="text-[#7E8494]"> · {b.note}</span>}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-[#6B7080]">
                    {b.state === 'awarded' ? `owed to ${kernel.solvedBy ?? 'solver'}` : b.state === 'refunded' ? 'lapsed' : 'pledged'}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <ReceiptDialog receipt={bountyReceipt} onClose={() => setBountyReceipt(null)} />
        </div>

        {!solved &&
          (pledging ? (
            <PledgeForm
              kernel={kernel}
              displayName={displayName}
              onDone={(k) => {
                setPledging(false);
                onUpdate(k);
              }}
            />
          ) : (
            <Button
              size="sm"
              variant="primary"
              icon={<Coins className="h-3.5 w-3.5" />}
              className="w-full"
              disabled={deadline === 'bounty lapsed'}
              onClick={() => (isSignedIn ? setPledging(true) : onRequireAuth('Sign in to pledge a bounty on a kernel.'))}
            >
              Add to the bounty
            </Button>
          ))}

        {solved && canCredit && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-white/[0.07] p-2 text-[#A3A8B6]">
            <span>You solved this. Credit:</span>
            <CreditPicker
              value={kernel.solvedBy === 'Anonymous' ? 'anonymous' : 'username'}
              displayName={displayName}
              onChange={(mode) => {
                if (mode === 'username' && (!isSignedIn || !displayName)) {
                  onRequireAuth('Sign in with the account that solved this kernel to show your name.');
                  return;
                }
                void act(() => setKernelCredit(kernel.id, secret ?? '', mode, displayName ?? undefined));
              }}
            />
          </div>
        )}
        {error && (
          <p role="alert" className="text-[11.5px] text-rose-300">
            {error}
          </p>
        )}
      </div>
    </div>
  );

  const face = `absolute inset-0 overflow-hidden rounded-2xl kot-glass-card ${focused ? 'kot-glass-card--active' : solved ? 'kot-glass-card--solved' : ''}`;

  if (layout === 'list') {
    return (
      <article ref={ref} aria-labelledby={`kernel-${kernel.id}`} className={`rounded-2xl kot-glass-card ${focused ? 'kot-glass-card--active' : solved ? 'kot-glass-card--solved' : ''}`}>
        <div className="grid md:grid-cols-[1fr_320px]">
          {front}
          <div className="h-[300px] border-t border-white/[0.06] md:border-l md:border-t-0">{back}</div>
        </div>
      </article>
    );
  }

  return (
    <article
      ref={ref}
      aria-labelledby={`kernel-${kernel.id}`}
      className="relative h-[330px]"
      style={{ perspective: '1100px' }}
      onPointerMove={onMove}
      onPointerLeave={() => setTilt({ x: 0, y: 0 })}
    >
      <div
        className="kot-preserve kot-motion relative h-full w-full transition-transform duration-500 [transition-timing-function:cubic-bezier(.2,.8,.2,1)]"
        style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y + (flipped ? 180 : 0)}deg)` }}
      >
        <div className={`${face} kot-backface shadow-[0_24px_48px_-28px_rgba(0,0,0,0.95)]`} aria-hidden={flipped} inert={flipped ? true : undefined}>
          {front}
        </div>
        <div className={`${face} kot-backface`} style={{ transform: 'rotateY(180deg)' }} aria-hidden={!flipped} inert={!flipped ? true : undefined}>
          {back}
        </div>
      </div>
    </article>
  );
};

// --- Your solutions (local candidates) ------------------------------------------------------

const CandidatesPanel: React.FC<{ candidates: KernelCandidate[]; onClaimed(): void }> = ({ candidates, onClaimed }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const claim = async (fp: string) => {
    setBusy(fp);
    setNote(null);
    try {
      const r = await claimCandidate(fp);
      if (r.outcome === 'known') setNote(`Already recorded${r.kernel ? ` as “${r.kernel.title}”` : ''}. Nothing new was added.`);
      else if (r.outcome === 'not_a_kernel') setNote('That window no longer counts as a kernel.');
      onClaimed();
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not claim it.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel>
      <PanelHeader
        icon={<Sparkles className="h-4 w-4" />}
        title={`Your solutions (${candidates.length})`}
        description="Verified windows from your runs. They stay on this device until you submit one."
      />
      {candidates.length === 0 ? (
        <p className="mt-2 text-[12px] text-[#7E8494]">None yet. Hunt a kernel, or run the simulation from any tab.</p>
      ) : (
        <ul className="mt-2 divide-y divide-white/[0.06]">
          {candidates.map((c) => (
            <li key={c.fingerprint} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <div className="text-[12.5px] text-white">
                  {c.silentPct}% silent · ε{c.envelope.epsQ15}
                </div>
                <div className="truncate font-mono text-[10.5px] text-[#7E8494]">
                  m{c.envelope.maxDeltaQ15} · {c.lanes} lanes · {timeAgo(c.foundAtMs)}
                </div>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button size="sm" variant="primary" busy={busy === c.fingerprint} onClick={() => void claim(c.fingerprint)}>
                  Submit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => dismissCandidate(c.fingerprint)} aria-label="Dismiss candidate">
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="mt-2 text-[11.5px] text-[#A3A8B6]">{note}</p>}
    </Panel>
  );
};

// --- Hall of credit -------------------------------------------------------------------------

const HallOfCredit: React.FC<{ kernels: PublicKernel[] }> = ({ kernels }) => {
  const [tab, setTab] = useState<'solvers' | 'sponsors'>('solvers');
  const rows = useMemo(() => {
    const m = new Map<string, { n: number; cents: number }>();
    if (tab === 'solvers') {
      for (const k of kernels) {
        if (k.status !== 'solved' || !k.solvedBy) continue;
        const r = m.get(k.solvedBy) ?? { n: 0, cents: 0 };
        r.n += 1;
        r.cents += bountyPayout(k).net;
        m.set(k.solvedBy, r);
      }
    } else {
      for (const k of kernels)
        for (const b of k.bounties) {
          if (b.state === 'refunded') continue;
          const r = m.get(b.sponsor) ?? { n: 0, cents: 0 };
          r.n += 1;
          r.cents += b.amountCents;
          m.set(b.sponsor, r);
        }
    }
    return [...m.entries()].sort((a, b) => b[1].cents - a[1].cents || b[1].n - a[1].n).slice(0, 6);
  }, [kernels, tab]);

  return (
    <Panel>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13px] font-medium text-white">
          <Trophy className="h-4 w-4 text-emphasis" /> Hall of credit
        </div>
        <Segmented
          ariaLabel="Leaderboard"
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'solvers', label: 'Solvers' },
            { value: 'sponsors', label: 'Sponsors' },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-[12px] text-[#7E8494]">{tab === 'solvers' ? 'No one has solved a kernel yet. Be first.' : 'No sponsors yet.'}</p>
      ) : (
        <ol className="mt-3 space-y-1.5">
          {rows.map(([name, r], i) => (
            <li key={name} className="flex items-center gap-2.5">
              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] ${i === 0 ? 'bg-control text-white' : 'text-[#7E8494]'}`}>
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-[#D6DAE4]">{name}</span>
              <span className="font-mono text-[11px] text-[#8E94A4]">
                {r.n} {tab === 'solvers' ? (r.n === 1 ? 'kernel' : 'kernels') : r.n === 1 ? 'pledge' : 'pledges'}
              </span>
              <span className="w-14 text-right font-mono text-[11.5px] text-white">{r.cents > 0 ? formatUsdShort(r.cents) : '—'}</span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
};

const ClaimKeysTools: React.FC = () => {
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const download = () => {
    const blob = new Blob([exportClaimKeys()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'workbenchq-kernel-claims.json';
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-2 text-[11.5px] text-[#8E94A4]">
      <p>Claim keys let this browser change your credit. Signed-in solvers can do it from any device.</p>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={download}>
          Export keys
        </Button>
        <Button size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>
          Import keys
        </Button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="application/json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const n = importClaimKeys(await f.text());
            setNote(`Added ${n} claim key${n === 1 ? '' : 's'}.`);
          } catch (err) {
            setNote(err instanceof Error ? err.message : 'Could not read that file.');
          }
        }}
      />
      {note && <p className="text-[#A3A8B6]">{note}</p>}
    </div>
  );
};

// --- Offer a problem ------------------------------------------------------------------------

const PRESETS: Array<{ label: string; t: { eps: string; silent: string; lanes: string; m: string } }> = [
  { label: 'Warm-up', t: { eps: '64', silent: '85', lanes: '32', m: '' } },
  { label: 'Hard', t: { eps: '16', silent: '92', lanes: '64', m: '' } },
  { label: 'Brutal', t: { eps: '4', silent: '85', lanes: '64', m: '256' } },
];

const OfferProblemDialog: React.FC<{
  displayName: string | null;
  initialDraft?: MasteryBountyDraft | null;
  onClose(): void;
  onPosted(k: PublicKernel): void;
}> = ({ displayName, initialDraft, onClose, onPosted }) => {
  const [title, setTitle] = useState(initialDraft?.title ?? '');
  const [statement, setStatement] = useState(initialDraft?.statement ?? '');
  const [tags, setTags] = useState(initialDraft?.tags ?? '');
  const [t, setT] = useState(
    initialDraft
      ? { eps: initialDraft.eps, silent: '90', lanes: '64', m: initialDraft.m }
      : PRESETS[0].t,
  );
  const [amount, setAmount] = useState('100');
  const [license, setLicense] = useState<KernelLicense>('open');
  const [deadline, setDeadline] = useState<'none' | '30' | '90' | '180'>('90');
  const [credit, setCredit] = useState<KernelCreditMode>('anonymous');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cents = amount.trim() ? Math.round(Number(amount) * 100) : 0;
  const centsOk = cents === 0 || (Number.isFinite(cents) && cents >= 100 && cents <= 10_000_000);
  const split = feeSplit(cents, PLATFORM_FEE_BPS.kernel_bounty);
  const ready = title.trim().length >= 4 && statement.trim().length >= 10 && centsOk;

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const k = await postKernel({
        title: title.trim(),
        statement: statement.trim(),
        target: {
          maxEpsQ15: Number(t.eps),
          minSilentPct: Number(t.silent),
          minLanes: Number(t.lanes),
          ...(t.m.trim() ? { maxDeltaQ15: Number(t.m) } : {}),
        },
        credit,
        displayName: displayName ?? undefined,
        tags: tags.split(/[,\s]+/).filter(Boolean),
        license,
        ...(deadline !== 'none' ? { deadlineDays: Number(deadline) } : {}),
        ...(cents > 0 ? { bountyCents: cents } : {}),
      });
      onPosted(k);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post the problem.');
    } finally {
      setBusy(false);
    }
  };

  const num = (label: string, key: keyof typeof t, hint: string) => (
    <label className="min-w-0">
      <span className="text-[11px] text-[#8E94A4]" title={hint}>
        {label}
      </span>
      <input className={`${INPUT} mt-1 py-1.5 font-mono`} inputMode="numeric" value={t[key]} onChange={(e) => setT({ ...t, [key]: e.target.value.replace(/\D/g, '') })} />
    </label>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="offer-problem-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[94dvh] w-full max-w-[720px] overflow-y-auto rounded-t-2xl border border-white/[0.1] bg-[#121318] p-5 outline-none motion-safe:animate-[wb-sheet-in_240ms_cubic-bezier(.2,.8,.2,1)] sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="offer-problem-title" className="font-display text-lg font-semibold text-white">
              Offer a problem
            </h2>
            <p className="text-[12px] text-[#8E94A4]">Post a target anyone can prove locally. Add a bounty to pull hunters in.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className={`rounded-md p-1.5 text-[#8E94A4] hover:bg-white/[0.05] hover:text-white ${FOCUS}`}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={submit} className="mt-4 grid gap-5 md:grid-cols-[1fr_220px]">
          <div className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="text-[11px] uppercase tracking-[0.12em] text-[#7E8494]">1 · The problem</legend>
              <input className={INPUT} maxLength={90} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title, e.g. 95% silent at ε ≤ 32" aria-label="Title" />
              <textarea
                className={`${INPUT} min-h-[64px]`}
                maxLength={600}
                value={statement}
                onChange={(e) => setStatement(e.target.value)}
                placeholder="What it would show, and why it matters."
                aria-label="Statement"
              />
              <input className={INPUT} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Tags: compression, world-model" aria-label="Tags" />
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="flex w-full items-center justify-between text-[11px] uppercase tracking-[0.12em] text-[#7E8494]">
                <span>2 · What proves it</span>
              </legend>
              <div className="flex flex-wrap gap-1">
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setT(p.t)}
                    className={`rounded-md border px-2 py-0.5 text-[11.5px] transition-colors hover:border-accent hover:text-accent ${FOCUS} ${
                      JSON.stringify(t) === JSON.stringify(p.t) ? 'border-line-strong bg-tint text-white' : 'border-white/[0.08] text-[#A3A8B6]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {num('ε at most', 'eps', 'The run’s eps (Q15) must be at most this')}
                {num('Silent %', 'silent', '50 to 100')}
                {num('Lanes', 'lanes', '16 to 64')}
                {num('m (opt.)', 'm', 'Fix the clamp, or leave empty')}
              </div>
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-[11px] uppercase tracking-[0.12em] text-[#7E8494]">3 · Bounty and rights</legend>
              <div className="flex flex-wrap items-end gap-2">
                <label className="w-28">
                  <span className="text-[11px] text-[#8E94A4]">Bounty (USD)</span>
                  <input className={`${INPUT} mt-1 py-1.5 font-mono`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} aria-invalid={!centsOk} />
                </label>
                <label>
                  <span className="text-[11px] text-[#8E94A4]">Deadline</span>
                  <select className={`${INPUT} mt-1 py-1.5`} value={deadline} onChange={(e) => setDeadline(e.target.value as typeof deadline)}>
                    <option value="30">30 days</option>
                    <option value="90">90 days</option>
                    <option value="180">180 days</option>
                    <option value="none">No deadline</option>
                  </select>
                </label>
                <CreditPicker value={credit} onChange={setCredit} displayName={displayName} />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {(Object.keys(KERNEL_LICENSE_LABEL) as KernelLicense[]).map((l) => (
                  <label
                    key={l}
                    className={`cursor-pointer rounded-lg border p-2.5 transition-colors hover:border-accent/60 ${license === l ? 'border-line-strong bg-tint' : 'border-white/[0.08]'}`}
                  >
                    <input type="radio" name="license" className="sr-only" checked={license === l} onChange={() => setLicense(l)} />
                    <span className="block text-[12.5px] font-medium text-white">{KERNEL_LICENSE_LABEL[l]}</span>
                    <span className="block text-[11px] leading-snug text-[#8E94A4]">{KERNEL_LICENSE_DETAIL[l]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>

          <aside className="space-y-3">
            <div className="rounded-xl border border-white/[0.09] bg-[#181A21] p-3">
              <div className="flex items-center justify-between">
                <KernelStatusPill status="open" />
                <span className="font-mono text-[18px] font-semibold text-white">{cents > 0 && centsOk ? formatUsdShort(cents) : '$0'}</span>
              </div>
              <div className="mt-2 line-clamp-2 text-[13px] font-semibold text-white">{title || 'Your problem'}</div>
              <div className="mt-1 line-clamp-3 text-[11.5px] text-[#8E94A4]">{statement || 'What it would show.'}</div>
              <div className="mt-2">
                <TargetChips
                  target={{ maxEpsQ15: Number(t.eps) || 0, minSilentPct: Number(t.silent) || 0, minLanes: Number(t.lanes) || 0, ...(t.m ? { maxDeltaQ15: Number(t.m) } : {}) }}
                />
              </div>
            </div>
            <dl className="space-y-1 rounded-xl border border-white/[0.07] p-3 font-mono text-[11.5px]">
              <div className="flex justify-between">
                <dt className="text-[#8E94A4]">You pledge</dt>
                <dd className="text-white">{formatUsd(split.gross)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8E94A4]">Solver receives</dt>
                <dd className="text-white">{formatUsd(split.net)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8E94A4]">Platform fee {KERNEL_BOUNTY_FEE_PCT}%</dt>
                <dd className="text-[#A3A8B6]">{formatUsd(split.fee)}</dd>
              </div>
            </dl>
            <p className="text-[10.5px] leading-snug text-[#7E8494]">
              Pledges are not charged. Fund a bounty by card to hold it in escrow; unsolved bounties are refunded at the deadline.
            </p>
            {error && (
              <p role="alert" className="text-[12px] text-rose-300">
                {error}
              </p>
            )}
            <Button type="submit" variant="primary" className="w-full" busy={busy} disabled={!ready}>
              Post problem
            </Button>
          </aside>
        </form>
      </div>
    </div>
  );
};

// --- Inline celebration (hub claims stay on the hub) ----------------------------------------

const HubSolvedBanner: React.FC<{ discovery: KernelDiscovery; displayName: string | null; isSignedIn: boolean; onClose(): void; onView(): void }> = ({
  discovery,
  displayName,
  isSignedIn,
  onClose,
  onView,
}) => {
  const [mode, setMode] = useState<KernelCreditMode>('anonymous');
  const [error, setError] = useState<string | null>(null);
  const payout = bountyPayout(discovery.kernel);
  const allowed = discovery.canUseUsername && Boolean(displayName);
  return (
    <div role="status" className="kot-motion flex flex-wrap items-center gap-3 rounded-xl border border-line-strong bg-[#1A1C23] p-3" style={{ animation: 'kot-rise 320ms ease-out both' }}>
      <KernelMark size={40} burst />
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-semibold text-white">
          {discovery.outcome === 'solved' ? 'Solved: ' : 'New kernel: '}
          {discovery.kernel.title}
        </div>
        <div className="text-[11.5px] text-[#8E94A4]">
          Groth16 verified{payout.gross > 0 ? ` · ${formatUsd(payout.net)} pledged to you after the ${KERNEL_BOUNTY_FEE_PCT}% fee` : ''}
        </div>
        {error && <div className="text-[11.5px] text-rose-300">{error}</div>}
      </div>
      <Segmented
        ariaLabel="Credit"
        size="sm"
        value={mode}
        onChange={async (m) => {
          setError(null);
          try {
            await setKernelCredit(discovery.kernel.id, discovery.claimSecret, m, displayName ?? undefined);
            setMode(m);
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not change credit.');
          }
        }}
        options={[
          { value: 'anonymous', label: 'Anonymous' },
          { value: 'username', label: allowed ? (displayName as string) : isSignedIn ? 'Add a name' : 'Sign in', disabled: !allowed },
        ]}
      />
      <Button size="sm" onClick={onView}>
        View
      </Button>
      <Button size="sm" variant="ghost" onClick={onClose} aria-label="Dismiss">
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
};

// --- The hub --------------------------------------------------------------------------------

export const KernelsOfTruthView: React.FC<Props> = ({
  isSignedIn,
  displayName,
  onRequireAuth,
  onOpenAudit,
  onHunt,
  onLaunchMasteryCapability,
  focusKernelId,
}) => {
  const [kernels, setKernels] = useState<PublicKernel[] | null>(null);
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [section, setSection] = useState<'all' | 'bounties' | 'mastery'>('all');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('bounty');
  const [layout, setLayout] = useState<'deck' | 'list'>('deck');
  const [offering, setOffering] = useState(false);
  const [offerDraft, setOfferDraft] = useState<MasteryBountyDraft | null>(null);
  const [focus, setFocus] = useState<string | null>(focusKernelId ?? null);
  const [solvedHere, setSolvedHere] = useState<KernelDiscovery | null>(null);
  const candidates = useCandidates();
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => setFocus(focusKernelId ?? null), [focusKernelId]);

  const refresh = useCallback(async () => {
    try {
      const list = await listKernels();
      setKernels(list);
      setLoadError(null);
      // Settle compute-bounty escrows on this device: solved kernels award the shots, lapsed ones refund them.
      const byId = new Map(list.map((k) => [k.id, k]));
      for (const esc of qpuMarketStore.getSnapshot().market.escrows) {
        const k = byId.get(esc.bountyId);
        if (!k) continue;
        if (k.status === 'solved') qpuMarketStore.settleEscrow(esc.id, 'award');
        else if (typeof k.deadlineMs === 'number' && Date.now() > k.deadlineMs) qpuMarketStore.settleEscrow(esc.id, 'refund');
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load kernels.');
    }
  }, []);

  useEffect(() => {
    if (!isSignedIn) {
      setMine(new Set());
      return;
    }
    listMySolvedKernelIds().then(setMine, () => setMine(new Set()));
  }, [isSignedIn, kernels?.length]);

  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 15_000);
    // Claims made on this page celebrate here, inline; the full moment is the Chat page's.
    const off = onKernelDiscovered((d) => {
      setSolvedHere(d);
      void refresh();
    });
    return () => {
      window.clearInterval(t);
      off();
    };
  }, [refresh]);

  // "/" jumps to search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable))) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const upsert = (k: PublicKernel) =>
    setKernels((prev) => (prev ? (prev.some((x) => x.id === k.id) ? prev.map((x) => (x.id === k.id ? k : x)) : [k, ...prev]) : [k]));

  const ks = kernels ?? [];
  const counts = useMemo(
    () => ({
      open: ks.filter((k) => k.status === 'open').length,
      in_progress: ks.filter((k) => k.status === 'in_progress').length,
      solved: ks.filter((k) => k.status === 'solved').length,
      pool: ks.filter((k) => k.status !== 'solved').reduce((s, k) => s + totalPledgedCents(k), 0),
      awarded: ks.filter((k) => k.status === 'solved').reduce((s, k) => s + totalPledgedCents(k), 0),
      solvers: new Set(ks.filter((k) => k.status === 'solved').map((k) => k.solvedBy)).size,
    }),
    [ks],
  );
  const allTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const k of ks) for (const t of k.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t).slice(0, 10);
  }, [ks]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = ks.filter(
      (k) =>
        (filter === 'all' || k.status === filter) &&
        (!tag || k.tags.includes(tag)) &&
        (!q ||
          `${k.title} ${k.statement} ${k.solvedBy ?? ''} ${k.postedBy} ${k.fingerprint ?? ''} ${k.tags.join(' ')} ${sponsorsOf(k).join(' ')}`
            .toLowerCase()
            .includes(q)),
    );
    const by: Record<Sort, (a: PublicKernel, b: PublicKernel) => number> = {
      bounty: (a, b) => totalPledgedCents(b) - totalPledgedCents(a),
      newest: (a, b) => (b.solvedAtMs ?? b.createdAtMs) - (a.solvedAtMs ?? a.createdAtMs),
      hunted: (a, b) => b.hunters - a.hunters,
      closing: (a, b) => (a.deadlineMs ?? Infinity) - (b.deadlineMs ?? Infinity),
    };
    return [...list].sort(by[sort]);
  }, [ks, filter, tag, query, sort]);

  const orbit = useMemo(() => [...ks].sort((a, b) => totalPledgedCents(b) - totalPledgedCents(a) || (a.status === 'solved' ? 1 : -1)), [ks]);

  const pick = (id: string) => {
    setSection('all');
    setFilter('all');
    setTag(null);
    setQuery('');
    setFocus(null);
    window.setTimeout(() => setFocus(id), 0);
  };

  const offer = (draft?: MasteryBountyDraft) => {
    if (!isSignedIn) {
      onRequireAuth('Sign in to offer a problem or sponsor a Mastery 100 bounty.');
      return;
    }
    setOfferDraft(draft ?? null);
    setOffering(true);
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-3.5 px-3 py-3 sm:space-y-5 sm:px-6 sm:py-5">
      {/* Glassmorphic Animated-Orange Aurora Hero */}
      <header className="kot-hero-glass rounded-2xl p-4 sm:rounded-3xl sm:p-7">
        <div className="kot-hero-aurora" aria-hidden="true" />
        <div className="kot-orange-beam" aria-hidden="true" />

        <div className="relative grid items-center gap-4 sm:gap-5 lg:grid-cols-[1fr_minmax(0,440px)]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[#ff6e30]">
              <KernelMark size={16} />
              <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] sm:text-[11px]">
                Discovery Market · Mastery 100
              </span>
            </div>
            <h1 className="kot-orange-gradient-text mt-1.5 font-display text-[24px] font-semibold leading-tight tracking-tight sm:mt-2 sm:text-[38px]">
              Kernels of Truth
            </h1>
            <p className="mt-1.5 max-w-xl line-clamp-2 sm:line-clamp-none text-[12.5px] leading-relaxed text-[#B2B7C6] sm:mt-2 sm:text-[13px]">
              Sponsor bounties on the 100 frontier quantum targets, prove answers locally with Groth16 receipts, and claim verified credit and payouts without ever exposing your private run.
            </p>
            <div className="mt-3 flex flex-wrap gap-2 sm:mt-4">
              <button
                type="button"
                onClick={() => offer()}
                className="kot-orange-btn inline-flex min-h-[40px] sm:h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold sm:px-4"
              >
                <Plus className="h-4 w-4" />
                Offer problem
              </button>
              <Button
                size="md"
                icon={<Crosshair className="h-3.5 w-3.5 text-[#ff6e30]" />}
                onClick={() => {
                  setSection('bounties');
                  setFilter('open');
                }}
              >
                Hunt bounties
              </Button>
              <Button size="md" variant="ghost" icon={<ShieldCheck className="h-3.5 w-3.5" />} onClick={onOpenAudit}>
                Receipts
              </Button>
            </div>
            <dl className="mt-3.5 grid max-w-xl grid-cols-2 gap-2 sm:mt-5 sm:grid-cols-4 sm:gap-2.5">
              {[
                ['Bounty pool', formatUsdShort(counts.pool), 'text-[#ff6e30]'],
                ['Open bounties', String(counts.open + counts.in_progress), 'text-white'],
                ['Solved proofs', String(counts.solved), 'text-emerald-400'],
                ['Awarded', formatUsdShort(counts.awarded), 'text-white'],
              ].map(([k, v, cls]) => (
                <div
                  key={k}
                  className="rounded-xl border border-white/[0.08] bg-black/30 px-2.5 py-2 backdrop-blur-sm sm:px-3"
                >
                  <dd className={`font-mono text-[16px] font-semibold tabular-nums sm:text-[18px] ${cls}`}>{v}</dd>
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-[#8E94A4]">{k}</dt>
                </div>
              ))}
            </dl>
          </div>
          {/* Compact swipeable bounty cards on narrow phones; full 3D orbit on sm+ */}
          <div className="sm:hidden -mx-1 flex gap-2 overflow-x-auto no-scrollbar px-1 pb-0.5 snap-x">
            {orbit.slice(0, 6).map((k) => {
              const total = totalPledgedCents(k);
              return (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => pick(k.id)}
                  className="snap-start flex w-[168px] shrink-0 flex-col justify-between rounded-xl border border-white/[0.1] bg-[#161922]/95 p-2.5 text-left active:scale-[0.98]"
                >
                  <div className="flex items-center justify-between gap-1 font-mono text-[10.5px] tabular-nums">
                    <span className={k.status === 'solved' ? 'text-emerald-400' : 'text-[#ff6e30]'}>
                      {k.status === 'solved' ? 'Solved' : 'Open'}
                    </span>
                    <span className="font-semibold text-white">{total > 0 ? formatUsdShort(total) : 'Open'}</span>
                  </div>
                  <div className="mt-1.5 line-clamp-2 text-[12px] font-medium leading-snug text-[#E8EAF2]">
                    {k.title}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="hidden sm:block">
            <BountyOrbit kernels={orbit} onPick={pick} />
          </div>
        </div>
      </header>

      {/* Primary Section View Switcher + Collapsible How It Works */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
        <div
          role="tablist"
          aria-label="Kernels of Truth sections"
          className="kot-glass-bar no-scrollbar inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl p-1 text-xs sm:rounded-2xl"
        >
          {(
            [
              { id: 'all', label: 'Unified View', short: 'All' },
              { id: 'mastery', label: 'Mastery 100 Grid (100)', short: 'Mastery 100' },
              { id: 'bounties', label: `Live Bounties & Proofs (${ks.length})`, short: `Bounties (${ks.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={section === tab.id}
              onClick={() => setSection(tab.id)}
              className={`min-h-[36px] sm:min-h-0 whitespace-nowrap rounded-lg px-3 py-1.5 font-medium transition-all sm:rounded-xl sm:px-3.5 ${
                section === tab.id
                  ? 'bg-gradient-to-r from-[#ff4d00] to-[#ff6e30] text-white shadow-[0_6px_18px_-8px_rgba(255,77,0,0.8)]'
                  : 'text-[#9BA1B0] hover:text-white'
              }`}
            >
              <span className="hidden sm:inline">{tab.label}</span>
              <span className="sm:hidden">{tab.short}</span>
            </button>
          ))}
        </div>

        <span className="hidden sm:inline font-mono text-[11px] tabular-nums text-[#8E94A4]">
          10 categories · 100 frontier targets · {candidates.length} local candidate{candidates.length === 1 ? '' : 's'}
        </span>
      </div>

      <HowItWorks />

      {solvedHere && (
        <HubSolvedBanner
          discovery={solvedHere}
          displayName={displayName}
          isSignedIn={isSignedIn}
          onClose={() => setSolvedHere(null)}
          onView={() => {
            pick(solvedHere.kernel.id);
            setSolvedHere(null);
          }}
        />
      )}

      {/* MASTERY 100 SEARCHABLE CATEGORY & TARGET GRID */}
      {(section === 'all' || section === 'mastery') && (
        <Mastery100KernelsGrid
          kernels={ks}
          onOfferBounty={(draft) => offer(draft)}
          onHuntKernel={onHunt}
          onPickKernel={pick}
          onLaunchCapability={onLaunchMasteryCapability}
        />
      )}

      {/* LIVE BOUNTY MARKET & VERIFIED KERNELS */}
      {(section === 'all' || section === 'bounties') && (
        <section aria-label="Live bounty market and verified proofs" className="space-y-3 sm:space-y-4">
          <div className="kot-glass-bar md:sticky md:top-0 z-10 -mx-0.5 space-y-2 rounded-xl px-2.5 py-2 sm:-mx-1 sm:rounded-2xl sm:px-3 sm:py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-[180px] flex-1">
                <span className="sr-only">Search live bounties and kernels</span>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7E8494]" />
                <input
                  ref={searchRef}
                  className={`${INPUT} pl-8 pr-8`}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search live bounties, solvers, sponsors, tags"
                />
                <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-white/[0.1] px-1 font-mono text-[10px] text-[#6B7080]">/</kbd>
              </label>
              <Segmented
                ariaLabel="Filter kernels"
                size="sm"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: `All ${ks.length}` },
                  { value: 'open', label: `Open ${counts.open}` },
                  { value: 'in_progress', label: `Hunting ${counts.in_progress}` },
                  { value: 'solved', label: `Solved ${counts.solved}` },
                ]}
              />
              <label className="flex items-center gap-1.5 text-[11.5px] text-[#8E94A4]">
                <span className="sr-only sm:not-sr-only">Sort</span>
                <select className={`${INPUT} w-auto py-1.5 text-[12px]`} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="bounty">Biggest bounty</option>
                  <option value="newest">Newest</option>
                  <option value="hunted">Most hunted</option>
                  <option value="closing">Closing soon</option>
                </select>
              </label>
              <Segmented
                ariaLabel="Layout"
                size="sm"
                value={layout}
                onChange={setLayout}
                options={[
                  { value: 'deck', label: <LayoutGrid className="h-3.5 w-3.5" />, title: 'Cards' },
                  { value: 'list', label: <List className="h-3.5 w-3.5" />, title: 'Detailed list' },
                ]}
              />
            </div>
            {allTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {allTags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={tag === t}
                    onClick={() => setTag(tag === t ? null : t)}
                    className={`rounded-lg border px-2 py-0.5 font-mono text-[10.5px] transition-colors hover:border-[#ff4d00]/60 hover:text-white ${FOCUS} ${
                      tag === t
                        ? 'border-[#ff4d00]/70 bg-[#ff4d00]/20 text-white'
                        : 'border-white/[0.08] bg-white/[0.02] text-[#8E94A4]'
                    }`}
                  >
                    #{t}
                  </button>
                ))}
              </div>
            )}
          </div>

          {loadError && <InlineNotice tone="danger">{loadError}</InlineNotice>}

          <div className="grid gap-5 lg:grid-cols-[1fr_290px]">
            <div className="min-w-0">
              {kernels === null && !loadError ? (
                <div className="py-8 text-center font-mono text-xs text-[#8E94A4]" aria-busy="true">
                  Loading live kernels…
                </div>
              ) : visible.length === 0 ? (
                <EmptyState
                  icon={<KernelMark size={28} solved={false} />}
                  title={filter === 'solved' ? 'No kernels solved yet' : 'Nothing matches'}
                  body={filter === 'solved' ? 'Run the simulation: the first verified window that meets a target solves it.' : 'Try another filter, tag or search.'}
                />
              ) : (
                <div className={layout === 'deck' ? 'grid gap-4 sm:grid-cols-2' : 'space-y-3'}>
                  {visible.map((k) => (
                    <KernelTile
                      key={k.id}
                      kernel={k}
                      focused={k.id === focus}
                      isSignedIn={isSignedIn}
                      displayName={displayName}
                      solvedByMe={mine.has(k.id)}
                      candidates={candidates}
                      layout={layout}
                      onUpdate={upsert}
                      onRequireAuth={onRequireAuth}
                      onHunt={onHunt}
                      onTag={setTag}
                      onClaimed={() => void refresh()}
                    />
                  ))}
                </div>
              )}
            </div>
            <aside className="space-y-4">
              <CandidatesPanel candidates={candidates} onClaimed={() => void refresh()} />
              <HallOfCredit kernels={ks} />
              <div className="kot-glass-card rounded-2xl p-4">
                <div className="mb-2 flex items-center gap-2 text-[13px] font-medium text-white">
                  <Lock className="h-4 w-4 text-[#ff4d00]" /> Privacy and claim keys
                </div>
                <p className="mb-2 text-[11.5px] leading-snug text-[#8E94A4]">
                  A claim sends the proof, the 3-bit packets and the predicted states a receiver already holds. True states, the salt and your run
                  never leave the device.
                </p>
                <ClaimKeysTools />
              </div>
            </aside>
          </div>
        </section>
      )}

      {offering && (
        <OfferProblemDialog
          displayName={displayName}
          initialDraft={offerDraft}
          onClose={() => {
            setOffering(false);
            setOfferDraft(null);
          }}
          onPosted={(k) => {
            upsert(k);
            pick(k.id);
          }}
        />
      )}
    </div>
  );
};

export default KernelsOfTruthView;
