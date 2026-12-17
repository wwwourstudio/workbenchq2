import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  Award,
  ChevronDown,
  Coins,
  Compass,
  Crosshair,
  Crown,
  Download,
  FileCheck2,
  Flame,
  HandCoins,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  Medal,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Trophy,
  Upload,
  X,
  Zap,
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
import {
  EscrowTimeline,
  FeeBreakdown,
  ReceiptDialog,
  SecureNote,
  receiptNumber,
  type ReceiptData,
} from '../payments/PaymentUi.tsx';
import { CardCheckout, usePaymentsConfig } from '../payments/PayPalCardFields.tsx';
import { MobileBottomSheet } from '../mobile/MobilePrimitives';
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
  /** Load a solved kernel's proven envelope into the 4D lattice. */
  onLoadRegime?(kernel: PublicKernel): void;
  /** Launch any Mastery 100 capability into Solver, Deep Research, or Chat. */
  onLaunchMasteryCapability?: (cap: QuantumMasteryCapability, target: MasteryLaunchTarget) => void;
  /** Kernel to scroll to and expand (from the discovery moment). */
  focusKernelId?: string | null;
}

type ArenaStage = 'bounties' | 'mastery' | 'runs';
type Filter = 'all' | KernelStatus;
type Sort = 'bounty' | 'newest' | 'hunted' | 'closing';
type IndexMode = 'bounties' | 'tags';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff4d00]/70';
const INPUT = `w-full rounded-lg border border-white/[0.1] bg-[#0D0F14] px-3 py-2 text-[13px] text-white placeholder:text-[#6B7080] hover:border-white/20 focus:border-[#ff4d00]/70 ${FOCUS}`;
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
      {
        value: 'username',
        label: displayName ? `As ${displayName}` : 'Username',
        title: displayName ? undefined : 'Add a display name in Account',
      },
    ]}
  />
);

function deadlineLabel(k: PublicKernel, now = Date.now()): string | null {
  if (k.deadlineMs === null || k.status === 'solved') return null;
  const d = Math.ceil((k.deadlineMs - now) / DAY);
  return d <= 0 ? 'bounty lapsed' : `${d}d left`;
}

// --- Workflow Steps (Visual Interactive Arena Guide) -------------------------------------------

const STEPS: Array<{ icon: React.ReactNode; title: string; body: string }> = [
  {
    icon: <Plus className="h-3.5 w-3.5" />,
    title: 'Offer Target',
    body: 'Sponsor posts a checkable Q15 envelope target publicly or anonymously.',
  },
  {
    icon: <HandCoins className="h-3.5 w-3.5" />,
    title: 'Back Pool',
    body: 'Anyone adds USD pledges or held QPU shots to raise the reward.',
  },
  {
    icon: <Crosshair className="h-3.5 w-3.5" />,
    title: 'Hunt Locally',
    body: 'Run WebGPU lattice sweeps on your machine. Private state never leaves.',
  },
  {
    icon: <ShieldCheck className="h-3.5 w-3.5" />,
    title: 'Prove Run',
    body: 'Submit a Groth16 zero-knowledge receipt checked on server.',
  },
  {
    icon: <Trophy className="h-3.5 w-3.5" />,
    title: 'Win & Claim',
    body: `Winner earns leaderboard rank and ${100 - KERNEL_BOUNTY_FEE_PCT}% of the bounty pool.`,
  },
];

const HowItWorksPanel: React.FC<{ defaultOpen?: boolean }> = ({ defaultOpen = false }) => (
  <details
    open={defaultOpen}
    className="group rounded-xl border border-white/[0.08] bg-[#14161D] p-3.5 sm:px-5 sm:py-4"
  >
    <summary
      className={`flex cursor-pointer list-none items-center justify-between gap-2 text-[13px] font-semibold text-white/95 hover:text-white ${FOCUS} rounded`}
    >
      <span className="flex items-center gap-2">
        <Zap className="h-4 w-4 text-[#ff6e30]" />
        <span>How the Arena &amp; Bounties Work</span>
        <span className="hidden font-normal text-[11.5px] text-[#8E94A4] md:inline">
          · Offer → Back Pool → Hunt Locally → Prove with Groth16 → Payout
        </span>
      </span>
      <span className="font-mono text-[11px] text-[#ff6e30] group-open:hidden">Show guide</span>
      <span className="hidden font-mono text-[11px] text-[#8E94A4] group-open:inline">Collapse</span>
    </summary>

    <ol className="mt-3.5 grid gap-2.5 border-t border-white/[0.07] pt-3.5 sm:grid-cols-5">
      {STEPS.map((s, i) => (
        <li
          key={s.title}
          className="relative flex gap-2.5 rounded-xl border border-white/[0.06] bg-[#0D0F14] p-3 sm:block"
        >
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-[#181B24] text-[#ff6e30]">
              {s.icon}
            </span>
            <span className="font-mono text-[10px] text-[#7E8494]">0{i + 1}</span>
          </div>
          <div className="min-w-0 sm:mt-2">
            <div className="text-[12px] font-semibold text-white">{s.title}</div>
            <p className="mt-0.5 text-[11px] leading-snug text-[#8E94A4]">{s.body}</p>
          </div>
        </li>
      ))}
    </ol>

    <details className="group/lic mt-3 px-1 text-[12px] text-[#A3A8B6]">
      <summary
        className={`cursor-pointer list-none text-[11.5px] text-[#8E94A4] hover:text-[#ff6e30] ${FOCUS} rounded`}
      >
        Sponsor licensing &amp; escrow protections{' '}
        <span className="text-[#6B7080] group-open/lic:hidden">· Read terms</span>
      </summary>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {(Object.keys(KERNEL_LICENSE_LABEL) as KernelLicense[]).map((l) => (
          <div key={l} className="rounded-lg border border-white/[0.07] bg-[#0D0F14] p-2.5">
            <div className="font-medium text-white">{KERNEL_LICENSE_LABEL[l]}</div>
            <p className="mt-0.5 text-[11.5px] leading-snug text-[#8E94A4]">
              {KERNEL_LICENSE_DETAIL[l]}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11.5px] leading-snug text-[#7E8494]">
        Sponsors receive cryptographic proof receipts. Unsolved card-funded bounties are refunded in full after deadline; pledges remain zero-charge promises until released by verified proof.
      </p>
    </details>
  </details>
);

// --- Pledge Form ------------------------------------------------------------------------------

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
      ...(b.shotsK
        ? [{ label: `+ ${b.shotsK}k QPU shots`, detail: 'escrowed on the sponsor device', cents: 0, info: true }]
        : []),
      {
        label: `Solver receives on proof (${100 - PLATFORM_FEE_BPS.kernel_bounty / 100}%)`,
        cents: split.net,
        info: true,
      },
      {
        label: `Platform fee (${PLATFORM_FEE_BPS.kernel_bounty / 100}%, on release)`,
        cents: split.fee,
        info: true,
      },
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
  const { market } = useQpuMarket();
  const holdings = useMemo(() => summarizeHoldings(market).filter((h) => h.available >= 1000), [market]);
  const [shotSystem, setShotSystem] = useState<string>('');
  const [shotsK, setShotsK] = useState(0);
  const maxK = Math.floor(
    Math.max(0, ...market.lots.filter((l) => l.systemId === shotSystem).map((l) => l.shots - l.listedShots - l.escrowedShots)) /
      1000,
  );
  const cents = amount.trim() === '' ? 0 : Math.round(Number(amount) * 100);
  const usdValid = Number.isFinite(cents) && cents >= 100 && cents <= 10_000_000;
  const withShots = Boolean(shotSystem) && shotsK >= 1 && shotsK <= maxK;
  const valid = usdValid || (withShots && cents === 0);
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
    try {
      let lotId: string | undefined;
      if (withShots) {
        const shotsNeeded = shotsK * 1000;
        const eligibleLot = [...market.lots]
          .filter((l) => l.systemId === shotSystem)
          .sort((a, b) => a.acquiredAtMs - b.acquiredAtMs)
          .find((l) => l.shots - l.listedShots - l.escrowedShots >= shotsNeeded);
        if (!eligibleLot) {
          throw new Error('No single held shot lot has enough free shots for this pledge.');
        }
        lotId = eligibleLot.id;
      }
      const updated = await pledgeBounty(kernel.id, {
        amountCents: usdValid ? cents : 0,
        note: note.trim() || undefined,
        credit,
        displayName: displayName ?? undefined,
        ...(withShots ? { shotsK, lotId } : {}),
      });
      if (withShots) {
        qpuMarketStore.pledgeToBounty(shotSystem, kernel.id, shotsK * 1000);
      }
      onDone(updated);
    } catch (err) {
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
            className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors hover:border-[#ff4d00] hover:text-white ${FOCUS} ${
              amount === String(v)
                ? 'border-[#ff4d00]/65 bg-[#ff4d00]/15 text-white'
                : 'border-white/[0.08] text-[#A3A8B6]'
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
      <input
        className={`${INPUT} py-1.5 text-[12px]`}
        maxLength={200}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Why this matters (optional)"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CreditPicker value={credit} onChange={setCredit} displayName={displayName} />
        <Button type="submit" size="sm" variant="primary" busy={busy} disabled={!valid}>
          {byCard ? 'Fund' : 'Pledge'}{' '}
          {valid ? [usdValid ? formatUsd(cents) : '', withShots ? `${shotsK}k shots` : ''].filter(Boolean).join(' + ') : ''}
        </Button>
      </div>
      {valid && (
        <div className="space-y-1.5 rounded-md border border-white/[0.06] bg-white/[0.02] p-2">
          <FeeBreakdown
            items={[
              ...(usdValid ? [{ label: 'Your pledge', cents }] : []),
              ...(usdValid
                ? [
                    {
                      label: `Solver receives on proof (${100 - PLATFORM_FEE_BPS.kernel_bounty / 100}%)`,
                      cents: feeSplit(cents, PLATFORM_FEE_BPS.kernel_bounty).net,
                      info: true,
                    },
                    {
                      label: `Platform fee (${PLATFORM_FEE_BPS.kernel_bounty / 100}%, only on release)`,
                      cents: feeSplit(cents, PLATFORM_FEE_BPS.kernel_bounty).fee,
                      info: true,
                    },
                  ]
                : []),
            ]}
            totalLabel={
              byCard
                ? 'Charged to escrow today'
                : withShots
                  ? `Pledged${usdValid ? '' : ' (shots only)'} + ${shotsK}k QPU shots in escrow`
                  : 'Pledged today'
            }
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
          params={{
            kernelId: kernel.id,
            amountCents: cents,
            credit,
            displayName: displayName ?? undefined,
            note: note.trim() || undefined,
          }}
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

// --- Kernel Tile (3D, flips to proof & pledges) ----------------------------------------------

const TargetSpecs: React.FC<{ target: KernelTarget }> = ({ target }) => (
  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10.5px] text-[#9BA1B0] tabular-nums">
    <span>silent ≥{target.minSilentPct}%</span>
    <span aria-hidden="true">·</span>
    <span>ε ≤{target.maxEpsQ15}</span>
    <span aria-hidden="true">·</span>
    <span>lanes ≥{target.minLanes}</span>
    {target.maxDeltaQ15 !== undefined && (
      <>
        <span aria-hidden="true">·</span>
        <span>m ={target.maxDeltaQ15}</span>
      </>
    )}
  </div>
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
  onLoadRegime?(k: PublicKernel): void;
  onTag(tag: string): void;
  onClaimed(): void;
}> = ({
  kernel,
  focused,
  isSignedIn,
  displayName,
  solvedByMe,
  candidates,
  layout,
  onUpdate,
  onRequireAuth,
  onHunt,
  onLoadRegime,
  onTag,
  onClaimed,
}) => {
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
  const matches = useMemo(
    () => (solved ? [] : candidatesFor(kernel.target)),
    [solved, kernel.target, candidates],
  );
  const nearest = useMemo(() => {
    if (solved || !kernel.target || candidates.length === 0) return 0;
    return Math.max(...candidates.map((c) => targetProgress(kernel.target as KernelTarget, c)));
  }, [solved, kernel.target, candidates]);
  const deadline = deadlineLabel(kernel);
  const sponsors = sponsorsOf(kernel);
  const reduced =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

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
    if (!isSignedIn) {
      onRequireAuth('Sign in to submit a verified proof.');
      return;
    }
    const best = matches[0];
    if (!best) return;
    setBusy(true);
    setError(null);
    try {
      const r = await claimCandidate(best.fingerprint);
      if (r.outcome === 'known') {
        setError(`Already on record${r.kernel ? ` as “${r.kernel.title}”` : ''}.`);
      }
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
    setTilt({
      x: ((e.clientY - r.top) / r.height - 0.5) * -7,
      y: ((e.clientX - r.left) / r.width - 0.5) * 9,
    });
  };

  const front = (
    <div className="flex h-full flex-col p-3.5 sm:p-4">
      <div className="flex items-start justify-between gap-2.5 sm:gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <KernelStatusPill status={kernel.status} />
          <DomainChip domain={kernel.domain} />
          {deadline && (
            <span className="font-mono text-[10.5px] text-[#7E8494] tabular-nums">{deadline}</span>
          )}
        </div>
        <div className="shrink-0 text-right">
          <div
            className={`font-mono text-[19px] sm:text-[22px] font-semibold leading-none tabular-nums ${
              total > 0 ? 'text-white' : 'text-[#5A5F6C]'
            }`}
          >
            {total > 0 ? formatUsdShort(total) : '$0'}
          </div>
          <div className="mt-0.5 text-[9.5px] sm:text-[10px] uppercase tracking-[0.1em] text-[#7E8494]">
            {solved ? (total > 0 ? 'awarded' : 'credit only') : 'bounty pool'}
          </div>
        </div>
      </div>

      <h3
        id={`kernel-${kernel.id}`}
        className="mt-2 sm:mt-2.5 font-display text-[14.5px] sm:text-[15.5px] font-semibold leading-snug tracking-tight text-white"
      >
        {kernel.title}
      </h3>
      <p
        className={`mt-1 text-[12px] sm:text-[12.5px] leading-relaxed text-[#9499A8] ${
          layout === 'deck' ? 'line-clamp-3' : ''
        }`}
      >
        {kernel.statement}
      </p>

      {kernel.tags.length > 0 && (
        <div
          className={`mt-2 flex items-center gap-2 font-mono text-[10.5px] ${
            layout === 'deck' ? 'no-scrollbar overflow-x-auto whitespace-nowrap' : 'flex-wrap'
          }`}
        >
          {kernel.tags.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => onTag(t)}
              className={`shrink-0 text-[#8E94A4] transition-colors hover:text-[#ff6e30] ${FOCUS}`}
            >
              #{t}
            </button>
          ))}
        </div>
      )}

      <div className="mt-auto pt-3">
        {kernel.target && !solved && <TargetSpecs target={kernel.target} />}
        {!solved && nearest > 0 && (
          <div className="mt-2" title="How close your best local candidate is to this target">
            <div className="flex justify-between text-[10.5px] text-[#7E8494]">
              <span>Your best local run</span>
              <span className="font-mono text-[#ff6e30] tabular-nums">{Math.round(nearest * 100)}%</span>
            </div>
            <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className="h-full rounded-full bg-[#ff4d00]"
                style={{ width: `${Math.round(nearest * 100)}%` }}
              />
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
        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
          <span className="min-w-0 truncate text-[11px] text-[#7E8494]">
            {solved
              ? sponsors.length > 0
                ? `Sponsored by ${sponsors.slice(0, 2).join(', ')}${sponsors.length > 2 ? ` +${sponsors.length - 2}` : ''}`
                : `First found · ${kernel.proof.lanes ?? 0} lanes`
              : `${kernel.postedBy} · ${kernel.hunters > 0 ? `${kernel.hunters} hunting` : 'ready to hunt'}`}
          </span>
          <div className="flex shrink-0 gap-1.5">
            {!solved &&
              (matches.length > 0 ? (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<FileCheck2 className="h-3.5 w-3.5" />}
                  busy={busy}
                  onClick={() => void submitProof()}
                  title="Send your matching verified window"
                >
                  Submit proof
                </Button>
              ) : (
                <Button
                  size="sm"
                  icon={<Crosshair className="h-3.5 w-3.5" />}
                  busy={busy}
                  onClick={() => {
                    if (!isSignedIn) {
                      onRequireAuth('Sign in to hunt a kernel bounty.');
                      return;
                    }
                    void act(async () => {
                      const k = await huntKernel(kernel.id);
                      onHunt(k);
                      return k;
                    });
                  }}
                  title="Load this target envelope in 4D Lattice and start hunting"
                >
                  Hunt
                </Button>
              ))}
            {solved && onLoadRegime && kernel.proof.envelope && (
              <Button
                size="sm"
                icon={<Crosshair className="h-3.5 w-3.5" />}
                onClick={() => onLoadRegime(kernel)}
                title="Load this kernel's proven envelope into the 4D lattice and start from it"
              >
                Load regime
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setFlipped(true)}
              aria-label={`Details for ${kernel.title}`}
            >
              {solved ? (
                'Proof'
              ) : (
                <>
                  <span className="sm:hidden">Pledge</span>
                  <span className="hidden sm:inline">Back / Pledge</span>
                </>
              )}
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
        <span className="min-w-0 truncate text-[12.5px] font-semibold text-white">{kernel.title}</span>
        <button
          type="button"
          onClick={() => {
            setFlipped(false);
            setPledging(false);
          }}
          aria-label="Flip card back to front"
          className={`rounded-md p-1 text-[#8E94A4] hover:bg-white/[0.05] hover:text-[#ff6e30] ${FOCUS}`}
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
              <div className="text-[11px] uppercase tracking-[0.1em] text-[#7E8494]">Target threshold</div>
              <p className="mt-1 text-[#A3A8B6]">
                At least {kernel.target.minLanes} lanes with {kernel.target.minSilentPct}% silent at ε ≤{' '}
                {kernel.target.maxEpsQ15}
                {kernel.target.maxDeltaQ15 !== undefined ? ` and m = ${kernel.target.maxDeltaQ15}` : ''}.
              </p>
            </div>
          )
        )}

        <div>
          <div className="flex items-baseline justify-between">
            <span className="text-[11px] uppercase tracking-[0.1em] text-[#7E8494]">Bounty Breakdown</span>
            <span className="text-[10.5px] text-[#6B7080]">{KERNEL_LICENSE_LABEL[kernel.license]}</span>
          </div>
          {total > 0 ? (
            <div className="mt-1 grid grid-cols-3 gap-1 rounded-lg border border-white/[0.07] p-2 text-center font-mono tabular-nums">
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
                state={
                  solved
                    ? 'awarded'
                    : kernel.bounties.some((b) => b.state === 'refunded') &&
                        !kernel.bounties.some((b) => b.state === 'pledged')
                      ? 'refunded'
                      : 'pledged'
                }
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
                    {b.state === 'awarded'
                      ? `owed to ${kernel.solvedBy ?? 'solver'}`
                      : b.state === 'refunded'
                        ? 'lapsed'
                        : 'pledged'}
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
              onClick={() =>
                isSignedIn ? setPledging(true) : onRequireAuth('Sign in to pledge a bounty on a kernel.')
              }
            >
              Add to bounty pool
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

  const face = `absolute inset-0 overflow-hidden rounded-2xl kot-glass-card ${
    focused ? 'kot-glass-card--active' : solved ? 'kot-glass-card--solved' : ''
  }`;

  if (layout === 'list') {
    return (
      <article
        ref={ref}
        aria-labelledby={`kernel-${kernel.id}`}
        className={`rounded-2xl kot-glass-card ${
          focused ? 'kot-glass-card--active' : solved ? 'kot-glass-card--solved' : ''
        }`}
      >
        <div className="grid md:grid-cols-[1fr_320px]">
          {front}
          <div className="h-[260px] md:h-[300px] border-t border-white/[0.06] md:border-l md:border-t-0">{back}</div>
        </div>
      </article>
    );
  }

  return (
    <article
      ref={ref}
      aria-labelledby={`kernel-${kernel.id}`}
      className="relative h-[300px] sm:h-[320px]"
      style={{ perspective: '1100px' }}
      onPointerMove={onMove}
      onPointerLeave={() => setTilt({ x: 0, y: 0 })}
    >
      <div
        className="kot-preserve kot-motion relative h-full w-full transition-transform duration-500 [transition-timing-function:cubic-bezier(.2,.8,.2,1)]"
        style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y + (flipped ? 180 : 0)}deg)` }}
      >
        <div
          className={`${face} kot-backface shadow-[0_24px_48px_-28px_rgba(0,0,0,0.95)]`}
          aria-hidden={flipped}
          inert={flipped ? true : undefined}
        >
          {front}
        </div>
        <div
          className={`${face} kot-backface`}
          style={{ transform: 'rotateY(180deg)' }}
          aria-hidden={!flipped}
          inert={!flipped ? true : undefined}
        >
          {back}
        </div>
      </div>
    </article>
  );
};

// --- Podium & Arena Leaderboard Section (Prominent, Fun & Data-Rich) ----------------------------

const ArenaLeaderboardSection: React.FC<{
  kernels: PublicKernel[];
  onFilterByPerson?: (name: string) => void;
}> = ({ kernels, onFilterByPerson }) => {
  const [tab, setTab] = useState<'solvers' | 'sponsors'>('solvers');

  const rows = useMemo(() => {
    const m = new Map<string, { n: number; cents: number; shotsK: number }>();
    if (tab === 'solvers') {
      for (const k of kernels) {
        if (k.status !== 'solved' || !k.solvedBy) continue;
        const r = m.get(k.solvedBy) ?? { n: 0, cents: 0, shotsK: 0 };
        r.n += 1;
        r.cents += bountyPayout(k).net;
        m.set(k.solvedBy, r);
      }
    } else {
      for (const k of kernels) {
        for (const b of k.bounties) {
          if (b.state === 'refunded') continue;
          const r = m.get(b.sponsor) ?? { n: 0, cents: 0, shotsK: 0 };
          r.n += 1;
          r.cents += b.amountCents;
          r.shotsK += b.shotsK ?? 0;
          m.set(b.sponsor, r);
        }
      }
    }
    return [...m.entries()]
      .map(([name, stats]) => ({ name, ...stats }))
      .sort((a, b) => b.cents - a.cents || b.n - a.n);
  }, [kernels, tab]);

  const podium = rows.slice(0, 3);
  const runnersUp = rows.slice(3, 8);
  const maxCents = Math.max(100, rows[0]?.cents ?? 100);

  return (
    <section aria-label="Arena leaderboard" className="rounded-xl border border-white/[0.08] bg-[#14161D] p-3.5 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-[#181B24] text-[#ff6e30]">
            <Trophy className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-[15px] sm:text-[15.5px] font-semibold tracking-tight text-white">
              Arena Leaderboard
            </h2>
            <p className="truncate text-[11px] sm:text-[11.5px] text-[#8E94A4]">
              Top provers and bounty sponsors ranked by verified impact
            </p>
          </div>
        </div>

        <Segmented
          ariaLabel="Leaderboard role"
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
        <div className="mt-3 rounded-xl border border-white/[0.07] bg-[#0D0F14] p-4 text-center">
          <p className="text-xs font-medium text-white">
            {tab === 'solvers'
              ? 'No kernels solved yet — claim the #1 podium spot by solving an open bounty!'
              : 'No bounty sponsors recorded yet.'}
          </p>
          {tab === 'solvers' && (
            <button
              type="button"
              onClick={() => setTab('sponsors')}
              className="mt-2 font-mono text-[11px] text-[#ff6e30] hover:text-white"
            >
              View Top Sponsors →
            </button>
          )}
        </div>
      ) : (
        <div className="mt-3 sm:mt-4 space-y-2.5 sm:space-y-3">
          {/* Top-3 Clean Graphite Podium Cards (horizontal snap carousel on phones, 3-up grid on sm+) */}
          <div className="no-scrollbar flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-3 sm:gap-2.5 sm:overflow-visible sm:pb-0">
            {podium.map((entry, idx) => {
              const rank = idx + 1;
              const isChamp = rank === 1;
              const isSecond = rank === 2;
              const sharePct = Math.max(12, Math.round((entry.cents / maxCents) * 100));
              const Icon = isChamp ? Crown : isSecond ? Award : Medal;
              return (
                <button
                  key={entry.name}
                  type="button"
                  onClick={() => onFilterByPerson?.(entry.name)}
                  className={`group relative flex w-[74%] max-w-[250px] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-xl border bg-[#0D0F14] p-3 text-left transition-colors hover:bg-[#171A23] sm:w-auto sm:max-w-none sm:p-3.5 ${
                    isChamp
                      ? 'border-[#ff4d00]/50 shadow-[0_8px_22px_-16px_rgba(255,77,0,0.75)]'
                      : isSecond
                        ? 'border-cyan-400/25'
                        : 'border-white/[0.09]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
                        isChamp ? 'text-[#ff6e30]' : isSecond ? 'text-cyan-300' : 'text-amber-300'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>#{rank}</span>
                    </span>
                    <span className="font-mono text-[10.5px] text-[#8E94A4] tabular-nums">
                      {entry.n}{' '}
                      {tab === 'solvers'
                        ? entry.n === 1
                          ? 'proof'
                          : 'proofs'
                        : entry.n === 1
                          ? 'pledge'
                          : 'pledges'}
                    </span>
                  </div>

                  <div className="mt-2 truncate font-display text-[14.5px] font-semibold text-white">
                    {entry.name}
                  </div>

                  <div className="mt-2 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                    <span className="text-[17px] font-semibold text-white">
                      {entry.cents > 0 ? formatUsdShort(entry.cents) : 'Credit'}
                    </span>
                    {entry.shotsK > 0 && (
                      <span className="text-[10.5px] text-emerald-300">+{entry.shotsK}k shots</span>
                    )}
                  </div>

                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className={`h-full rounded-full ${
                        isChamp
                          ? 'bg-[#ff4d00]'
                          : isSecond
                            ? 'bg-cyan-400'
                            : 'bg-amber-400'
                      }`}
                      style={{ width: `${sharePct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Runners-Up Compact Table */}
          {runnersUp.length > 0 && (
            <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-[#0D0F14] px-3">
              {runnersUp.map((entry, idx) => (
                <button
                  key={entry.name}
                  type="button"
                  onClick={() => onFilterByPerson?.(entry.name)}
                  className="flex w-full items-center gap-3 py-2 text-left transition-colors hover:bg-white/[0.02]"
                >
                  <span className="w-5 font-mono text-[11px] text-[#7E8494] tabular-nums">
                    #{idx + 4}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[#E4E6EE]">
                    {entry.name}
                  </span>
                  <span className="font-mono text-[11px] text-[#8E94A4] tabular-nums">
                    {entry.n} {tab === 'solvers' ? 'win' : 'back'}
                    {entry.n === 1 ? '' : 's'}
                  </span>
                  <span className="w-16 text-right font-mono text-[12px] font-semibold text-white tabular-nums">
                    {entry.cents > 0 ? formatUsdShort(entry.cents) : '—'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

// --- Local Candidates & Claim Keys -------------------------------------------------------------

const CandidatesPanel: React.FC<{
  candidates: KernelCandidate[];
  isSignedIn: boolean;
  onRequireAuth(reason: string): void;
  onClaimed(): void;
}> = ({ candidates, isSignedIn, onRequireAuth, onClaimed }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const claim = async (fp: string) => {
    if (!isSignedIn) {
      onRequireAuth('Sign in to submit a verified run to Kernels of Truth.');
      return;
    }
    setBusy(fp);
    setNote(null);
    try {
      const r = await claimCandidate(fp);
      if (r.outcome === 'known') {
        setNote(`Already recorded${r.kernel ? ` as “${r.kernel.title}”` : ''}. Nothing new was added.`);
      } else if (r.outcome === 'not_a_kernel') {
        setNote('That window no longer counts as a kernel.');
      }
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
        icon={<Sparkles className="h-4 w-4 text-[#ff6e30]" />}
        title={`Your local runs (${candidates.length})`}
        description="Verified Q15 windows sitting on this device until you submit them."
      />
      {candidates.length === 0 ? (
        <p className="mt-2 text-[12px] text-[#7E8494]">
          None yet. Click Hunt on any bounty to run sweeps in 4D Lattice.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-white/[0.06]">
          {candidates.map((c) => (
            <li key={c.fingerprint} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-white tabular-nums">
                  {c.silentPct}% silent · ε{c.envelope.epsQ15}
                </div>
                <div className="truncate font-mono text-[10.5px] text-[#7E8494] tabular-nums">
                  m{c.envelope.maxDeltaQ15} · {c.lanes} lanes · {timeAgo(c.foundAtMs)}
                </div>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button
                  size="sm"
                  variant="primary"
                  busy={busy === c.fingerprint}
                  onClick={() => void claim(c.fingerprint)}
                >
                  Submit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => dismissCandidate(c.fingerprint)}
                  aria-label="Dismiss candidate"
                >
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
      <p>
        Claim keys let this device update your attribution on solved bounties. Export or import anytime.
      </p>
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

// --- Offer Problem Modal ----------------------------------------------------------------------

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
    initialDraft ? { eps: initialDraft.eps, silent: '90', lanes: '64', m: initialDraft.m } : PRESETS[0].t,
  );
  const [amount, setAmount] = useState('100');
  const [license, setLicense] = useState<KernelLicense>('open');
  const [deadline, setDeadline] = useState<'none' | '30' | '90' | '180'>('90');
  const [credit, setCredit] = useState<KernelCreditMode>('anonymous');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cents = amount.trim() === '' ? 0 : Math.round(Number(amount) * 100);
  const centsOk = Number.isFinite(cents) && cents >= 0 && cents <= 10_000_000 && (cents === 0 || cents >= 100);
  const targetOk = Number(t.eps) > 0 && Number(t.silent) >= 1 && Number(t.silent) <= 100 && Number(t.lanes) >= 1;
  const ready = title.trim().length >= 3 && statement.trim().length >= 10 && targetOk && centsOk;
  const split = feeSplit(centsOk ? cents : 0, PLATFORM_FEE_BPS.kernel_bounty);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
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
        tags: tags
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        target: {
          maxEpsQ15: Number(t.eps),
          minSilentPct: Number(t.silent),
          minLanes: Number(t.lanes),
          ...(t.m.trim() ? { maxDeltaQ15: Number(t.m) } : {}),
        },
        bountyCents: cents,
        license,
        deadlineDays: deadline === 'none' ? undefined : Number(deadline),
        credit,
        displayName: displayName ?? undefined,
      });
      onPosted(k);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post this problem.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="wb-lightbox-backdrop fixed inset-0 z-[75] flex items-end justify-center p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offer-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="wb-lightbox-surface w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border-t sm:border p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl focus:outline-none"
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-3">
          <div>
            <h2 id="offer-title" className="font-display text-[17px] font-semibold text-white">
              Offer a Frontier Problem
            </h2>
            <p className="text-[12px] text-[#8E94A4]">
              Anyone can pledge toward your bounty; the first verified Groth16 window wins.
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <form onSubmit={submit} className="mt-4 grid gap-4 md:grid-cols-[1fr_220px]">
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[11.5px] font-medium text-[#A3A8B6]">Title</span>
              <input
                className={INPUT}
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Hold drift under ε ≤ 8 across 64 lanes"
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11.5px] font-medium text-[#A3A8B6]">What a solution shows</span>
              <textarea
                className={`${INPUT} min-h-[70px] resize-y`}
                maxLength={800}
                value={statement}
                onChange={(e) => setStatement(e.target.value)}
                placeholder="Plain words on the problem, and why this envelope proves it."
                required
              />
            </label>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-[#A3A8B6]">Threshold to prove</span>
                <div className="flex gap-1">
                  {PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setT(p.t)}
                      className={`rounded border border-white/[0.08] px-2 py-0.5 text-[10.5px] text-[#8E94A4] hover:border-[#ff4d00] hover:text-white ${FOCUS}`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    ['ε ≤', 'eps', '4'],
                    ['silent ≥ %', 'silent', '85'],
                    ['lanes ≥', 'lanes', '64'],
                    ['m (opt)', 'm', '256'],
                  ] as const
                ).map(([label, key, ph]) => (
                  <label key={key} className="space-y-0.5">
                    <span className="text-[10.5px] text-[#7E8494]">{label}</span>
                    <input
                      className={`${INPUT} py-1.5 font-mono text-[12px]`}
                      inputMode="numeric"
                      value={t[key]}
                      placeholder={ph}
                      onChange={(e) => setT({ ...t, [key]: e.target.value.replace(/\D/g, '') })}
                    />
                  </label>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11.5px] font-medium text-[#A3A8B6]">Bounty pledge (USD)</span>
                <input
                  className={`${INPUT} font-mono`}
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
                  placeholder="0 for credit only"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11.5px] font-medium text-[#A3A8B6]">Deadline</span>
                <select
                  className={INPUT}
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value as 'none' | '30' | '90' | '180')}
                >
                  <option value="30">30 days</option>
                  <option value="90">90 days</option>
                  <option value="180">180 days</option>
                  <option value="none">No deadline</option>
                </select>
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[11.5px] font-medium text-[#A3A8B6]">Tags</span>
                <input
                  className={INPUT}
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="chemistry, error-budget"
                />
              </label>
              <div className="space-y-1">
                <span className="block text-[11.5px] font-medium text-[#A3A8B6]">Posted by</span>
                <CreditPicker value={credit} onChange={setCredit} displayName={displayName} />
              </div>
            </div>
            <fieldset className="space-y-1.5">
              <legend className="text-[11.5px] font-medium text-[#A3A8B6]">Rights on proof</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(['open', 'private_delivery'] as KernelLicense[]).map((l) => (
                  <label
                    key={l}
                    className={`cursor-pointer rounded-lg border p-2.5 transition-colors hover:border-white/25 ${
                      license === l ? 'border-[#ff4d00]/55 bg-[#1C1F2A]' : 'border-white/[0.08] bg-[#0D0F14]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="license"
                      className="sr-only"
                      checked={license === l}
                      onChange={() => setLicense(l)}
                    />
                    <span className="block text-[12.5px] font-medium text-white">{KERNEL_LICENSE_LABEL[l]}</span>
                    <span className="block text-[11px] leading-snug text-[#8E94A4]">{KERNEL_LICENSE_DETAIL[l]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>

          <aside className="space-y-3">
            <div className="rounded-xl border border-white/[0.09] bg-[#0D0F14] p-3">
              <div className="flex items-center justify-between">
                <KernelStatusPill status="open" />
                <span className="font-mono text-[18px] font-semibold text-white tabular-nums">
                  {cents > 0 && centsOk ? formatUsdShort(cents) : '$0'}
                </span>
              </div>
              <div className="mt-2 line-clamp-2 text-[13px] font-semibold text-white">
                {title || 'Your problem'}
              </div>
              <div className="mt-1 line-clamp-3 text-[11.5px] text-[#8E94A4]">
                {statement || 'What the verified window would prove.'}
              </div>
              <div className="mt-2">
                <TargetSpecs
                  target={{
                    maxEpsQ15: Number(t.eps) || 0,
                    minSilentPct: Number(t.silent) || 0,
                    minLanes: Number(t.lanes) || 0,
                    ...(t.m ? { maxDeltaQ15: Number(t.m) } : {}),
                  }}
                />
              </div>
            </div>
            <dl className="space-y-1 rounded-xl border border-white/[0.07] bg-[#0D0F14]/70 p-3 font-mono text-[11.5px] tabular-nums">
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
              Pledges are not charged now. Card-funded bounties are held in escrow and refunded at deadline if unsolved.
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

// --- Celebration Banner -----------------------------------------------------------------------

const HubSolvedBanner: React.FC<{
  discovery: KernelDiscovery;
  displayName: string | null;
  isSignedIn: boolean;
  onClose(): void;
  onView(): void;
}> = ({ discovery, displayName, isSignedIn, onClose, onView }) => {
  const [mode, setMode] = useState<KernelCreditMode>('anonymous');
  const [error, setError] = useState<string | null>(null);
  const payout = bountyPayout(discovery.kernel);
  const allowed = discovery.canUseUsername && Boolean(displayName);
  return (
    <div
      role="status"
      className="kot-motion flex flex-wrap items-center gap-3 rounded-2xl border border-[#ff4d00]/55 bg-[#18151B] p-3.5 shadow-[0_12px_32px_-16px_rgba(255,77,0,0.55)]"
      style={{ animation: 'kot-rise 320ms ease-out both' }}
    >
      <KernelMark size={40} burst />
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-semibold text-white">
          {discovery.outcome === 'solved' ? 'Solved: ' : 'New kernel: '}
          {discovery.kernel.title}
        </div>
        <div className="text-[11.5px] text-[#8E94A4]">
          Groth16 verified
          {payout.gross > 0
            ? ` · ${formatUsd(payout.net)} pledged to you after the ${KERNEL_BOUNTY_FEE_PCT}% fee`
            : ''}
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
          {
            value: 'username',
            label: allowed ? (displayName as string) : isSignedIn ? 'Add a name' : 'Sign in',
            disabled: !allowed,
          },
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

// --- Main Studio-Layout Kernels of Truth Hub --------------------------------------------------

/** Sum of a kernel's bounties in the given states, in cents. */
function bountyCentsIn(k: { bounties?: Array<{ amountCents?: number; state?: string }> | null }, states: string[]): number {
  let total = 0;
  for (const b of k.bounties ?? []) {
    if (b && typeof b.amountCents === 'number' && Number.isFinite(b.amountCents) && states.includes(b.state ?? '')) {
      total += b.amountCents;
    }
  }
  return total;
}

export const KernelsOfTruthView: React.FC<Props> = ({
  isSignedIn,
  displayName,
  onRequireAuth,
  onOpenAudit,
  onHunt,
  onLoadRegime,
  onLaunchMasteryCapability,
  focusKernelId,
}) => {
  const [kernels, setKernels] = useState<PublicKernel[] | null>(null);
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);

  // Knowledge Studio shell state (right dock collapsed by default so main stage stays wide)
  const [stage, setStage] = useState<ArenaStage>('bounties');
  const [indexMode, setIndexMode] = useState<IndexMode>('bounties');
  const [mobileIndexOpen, setMobileIndexOpen] = useState(false);
  const [rightDockOpen, setRightDockOpen] = useState(false);
  const [mobileDockOpen, setMobileDockOpen] = useState(false);

  // Filter / sort / view state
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
      const byId = new Map(list.map((k) => [k.id, k]));
      for (const esc of qpuMarketStore.getSnapshot().market.escrows) {
        const k = byId.get(esc.bountyId);
        if (!k) continue;
        if (k.status === 'solved') qpuMarketStore.settleEscrow(esc.id, 'award');
        else if (typeof k.deadlineMs === 'number' && Date.now() > k.deadlineMs) {
          qpuMarketStore.settleEscrow(esc.id, 'refund');
        }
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
    const off = onKernelDiscovered((d) => {
      setSolvedHere(d);
      void refresh();
    });
    return () => {
      window.clearInterval(t);
      off();
    };
  }, [refresh]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable))
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape') {
        setMobileIndexOpen(false);
        setMobileDockOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const upsert = (k: PublicKernel) =>
    setKernels((prev) =>
      prev ? (prev.some((x) => x.id === k.id) ? prev.map((x) => (x.id === k.id ? k : x)) : [k, ...prev]) : [k],
    );

  const ks = kernels ?? [];
  const counts = useMemo(
    () => ({
      open: ks.filter((k) => k.status === 'open').length,
      in_progress: ks.filter((k) => k.status === 'in_progress').length,
      solved: ks.filter((k) => k.status === 'solved').length,
      // Only money that is really held counts as funded; a pledge is a promise that has not been
      // charged (seed pledges and any made while payments are off), and is shown apart from it.
      pool: ks.filter((k) => k.status !== 'solved').reduce((s, k) => s + bountyCentsIn(k, ['held']), 0),
      pledged: ks.filter((k) => k.status !== 'solved').reduce((s, k) => s + bountyCentsIn(k, ['pledged']), 0),
      awarded: ks.reduce((s, k) => s + bountyCentsIn(k, ['awarded', 'released']), 0),
      solvers: new Set(ks.filter((k) => k.status === 'solved' && k.solvedBy).map((k) => k.solvedBy)).size,
    }),
    [ks],
  );

  const allTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const k of ks) for (const t of k.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([t, count]) => ({ t, count }));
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

  const orbit = useMemo(
    () => [...ks].sort((a, b) => totalPledgedCents(b) - totalPledgedCents(a) || (a.status === 'solved' ? 1 : -1)),
    [ks],
  );

  const focusedKernel = useMemo(
    () => ks.find((k) => k.id === focus) ?? orbit[0] ?? null,
    [ks, focus, orbit],
  );

  const pick = (id: string) => {
    setStage('bounties');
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

  const huntAndOpen = useCallback(
    (candidate: PublicKernel) => {
      if (!isSignedIn) {
        onRequireAuth('Sign in to hunt a kernel bounty.');
        return;
      }
      void (async () => {
        try {
          const updated = await huntKernel(candidate.id);
          upsert(updated);
          onHunt(updated);
        } catch (err) {
          setLoadError(err instanceof Error ? err.message : 'Sign in to hunt this kernel.');
        }
      })();
    },
    [isSignedIn, onRequireAuth, onHunt],
  );

  const handleSurpriseHunt = () => {
    const openPool = ks.filter((k) => k.status !== 'solved');
    if (openPool.length === 0) return;
    const candidate =
      openPool.find((k) => k.id !== focus) ??
      openPool[Math.floor(Math.random() * openPool.length)];
    huntAndOpen(candidate);
  };

  // --- Shared Left Studio Index Rail (mirrors KnowledgeStudioView) ----------------------------

  const renderIndexRail = (isMobileDrawer: boolean) => (
    <div className="flex h-full min-h-0 flex-col bg-[#12141B]">
      {/* Rail Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-3">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-white">Kernels Hub</div>
          <div className="font-mono text-[10.5px] text-[#8C919F] tabular-nums">
            {ks.length} bounties · {counts.solved} solved
          </div>
        </div>
        {isMobileDrawer && (
          <button
            type="button"
            onClick={() => setMobileIndexOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] text-[#9A9AA6] hover:text-white"
            aria-label="Close index drawer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Instant Search + 2-tab Index Switch */}
      <div className="space-y-2 border-b border-white/[0.08] px-3 py-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7D8291]" />
          <input
            ref={isMobileDrawer ? undefined : searchRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bounties, solvers, tags…"
            aria-label="Search Kernels of Truth"
            className="w-full rounded-lg border border-white/[0.09] bg-[#0D0F14] py-1.5 pl-8 pr-7 text-[12px] text-white placeholder-[#6B7080] focus:border-[#ff4d00]/60 focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7D8291] hover:text-white"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[10px] text-[#666B7A]">
              /
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5 text-[11px] font-medium">
          {(
            [
              { id: 'bounties', label: 'Bounties' },
              { id: 'tags', label: 'Topics' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setIndexMode(t.id)}
              className={`rounded-md py-1 whitespace-nowrap transition-colors ${
                indexMode === t.id ? 'bg-[#1F232E] text-white' : 'text-[#8C919F] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Rail Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2.5 space-y-1.5">
        {indexMode === 'bounties' && (
          <>
            {visible.length === 0 ? (
              <p className="px-2 py-4 text-xs text-[#7E8494]">No bounties match your filter.</p>
            ) : (
              visible.map((k) => {
                const isActive = focus === k.id;
                const pool = totalPledgedCents(k);
                return (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => {
                      pick(k.id);
                      if (isMobileDrawer) setMobileIndexOpen(false);
                    }}
                    className={`w-full rounded-lg border px-2.5 py-2 text-left transition-colors ${
                      isActive
                        ? 'border-[#ff4d00]/50 bg-[#1B1E28]'
                        : 'border-white/[0.06] bg-[#14161D] hover:border-white/[0.14] hover:bg-[#171A23]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
                      <span
                        className={
                          k.status === 'solved'
                            ? 'text-emerald-300'
                            : k.status === 'in_progress'
                              ? 'text-amber-300'
                              : 'text-[#ff6e30]'
                        }
                      >
                        {k.status === 'solved' ? 'Solved' : k.status === 'in_progress' ? 'Hunting' : 'Open'}
                      </span>
                      <span className="font-semibold text-white">
                        {pool > 0 ? formatUsdShort(pool) : 'Credit'}
                      </span>
                    </div>
                    <div className="mt-1 line-clamp-2 text-[12px] font-medium leading-snug text-[#E8EAF2]">
                      {k.title}
                    </div>
                    <div className="mt-1 truncate font-mono text-[10px] text-[#7E8494]">
                      {k.postedBy}
                      {k.hunters > 0 ? ` · ${k.hunters} hunting` : ''}
                    </div>
                  </button>
                );
              })
            )}
          </>
        )}

        {indexMode === 'tags' && (
          <div className="space-y-3 px-1">
            <div className="space-y-1">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#7D8291]">Status</div>
              {(
                [
                  { id: 'all', label: `All (${ks.length})` },
                  { id: 'open', label: `Open (${counts.open})` },
                  { id: 'in_progress', label: `Hunting (${counts.in_progress})` },
                  { id: 'solved', label: `Solved (${counts.solved})` },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setFilter(s.id);
                    setStage('bounties');
                    if (isMobileDrawer) setMobileIndexOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    filter === s.id
                      ? 'bg-[#1F232E] text-white border border-white/[0.12]'
                      : 'text-[#9BA1B0] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <span>{s.label}</span>
                </button>
              ))}
            </div>

            {allTags.length > 0 && (
              <div className="space-y-1">
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#7D8291]">Topics</div>
                {allTags.map(({ t, count }) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setTag(tag === t ? null : t);
                      setStage('bounties');
                      if (isMobileDrawer) setMobileIndexOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-mono transition-colors ${
                      tag === t
                        ? 'bg-[#1F232E] text-white border border-[#ff4d00]/45'
                        : 'text-[#9BA1B0] hover:bg-white/[0.04] hover:text-white'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Tag className="h-3 w-3 shrink-0 text-[#8C919F]" />
                      <span>#{t}</span>
                    </span>
                    <span className="text-[10.5px] text-[#7D8291]">{count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quiet Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] px-3.5 py-2.5 font-mono text-[10.5px] text-[#8C919F]">
        <span>Groth16 zero-knowledge</span>
        <button
          type="button"
          onClick={onOpenAudit}
          className="font-sans text-[11px] font-medium text-[#D6DAE6] hover:text-white"
        >
          Receipts →
        </button>
      </div>
    </div>
  );

  // --- Shared Right Studio Dock (Your Runs & Claim Keys) ---------------------------------------

  const renderRightDock = (isMobileDrawer: boolean) => (
    <div className="flex h-full min-h-0 flex-col bg-[#12141B]">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-[12.5px] font-semibold text-white">
          <Crosshair className="h-3.5 w-3.5 text-[#ff6e30]" />
          <span>Run Bench ({candidates.length})</span>
        </div>

        <button
          type="button"
          onClick={() => (isMobileDrawer ? setMobileDockOpen(false) : setRightDockOpen(false))}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] text-[#8C919F] hover:text-white"
          title="Collapse Run Bench Dock"
          aria-label="Collapse Run Bench Dock"
        >
          {isMobileDrawer ? <X className="h-4 w-4" /> : <PanelRightClose className="h-4 w-4" />}
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-3.5 py-3.5">
        {focusedKernel && (
          <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#161922] p-3">
            <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
              <span className="text-[#8C919F]">Spotlight Target</span>
              <span className="font-semibold text-[#ff6e30] tabular-nums">
                {totalPledgedCents(focusedKernel) > 0
                  ? formatUsdShort(totalPledgedCents(focusedKernel))
                  : 'Credit'}
              </span>
            </div>
            <div className="text-[12.5px] font-semibold leading-snug text-white">
              {focusedKernel.title}
            </div>
            {focusedKernel.target && <TargetSpecs target={focusedKernel.target} />}
            <div className="flex items-center gap-1.5 pt-1">
              {focusedKernel.status !== 'solved' && (
                <button
                  type="button"
                  onClick={() => {
                    huntAndOpen(focusedKernel);
                    if (isMobileDrawer) setMobileDockOpen(false);
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#ff4d00] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#ff621f]"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  <span>Hunt in 4D Lattice</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  pick(focusedKernel.id);
                  if (isMobileDrawer) setMobileDockOpen(false);
                }}
                className="rounded-lg border border-white/[0.1] bg-[#0D0F14] px-2.5 py-1.5 text-xs font-medium text-[#D6DAE6] hover:text-white"
              >
                Focus
              </button>
            </div>
          </div>
        )}

        <CandidatesPanel
          candidates={candidates}
          isSignedIn={isSignedIn}
          onRequireAuth={onRequireAuth}
          onClaimed={() => void refresh()}
        />

        <div className="rounded-xl border border-white/[0.08] bg-[#161922] p-3.5">
          <div className="mb-1.5 flex items-center gap-2 text-[12.5px] font-semibold text-white">
            <KeyRound className="h-3.5 w-3.5 text-[#8C919F]" />
            <span>Privacy &amp; Claim Keys</span>
          </div>
          <ClaimKeysTools />
        </div>
      </div>
    </div>
  );

  // --- Full Knowledge Studio Responsive Workspace -----------------------------------------------

  return (
    <div className="flex h-full min-h-0 md:h-[calc(100vh-58px)] w-full min-w-0 flex-col overflow-hidden text-[#F4F5F7]">
      {/* Unified Top Studio Header */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 sm:gap-2 border-b border-white/[0.08] bg-[#12141B] px-2.5 py-1.5 sm:px-4 sm:py-2">
        <div className="flex min-w-0 flex-1 sm:flex-none items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setMobileIndexOpen(true)}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#181B24] px-2.5 text-xs font-medium text-[#D4D6DF] whitespace-nowrap shrink-0 hover:text-white xl:hidden"
            aria-label="Open Kernels index"
          >
            <PanelLeftOpen className="h-3.5 w-3.5 text-[#ff6e30]" />
            <span className="hidden sm:inline">Index</span>
          </button>

          {/* Single-row Arena Stage Switcher */}
          <div
            role="tablist"
            aria-label="Kernels of Truth sections"
            className="no-scrollbar flex min-w-0 flex-1 sm:flex-none items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5"
          >
            {(
              [
                { id: 'bounties', label: `Arena & Bounties (${ks.length})`, short: `Bounties (${ks.length})`, icon: Trophy },
                { id: 'mastery', label: 'Mastery 100', short: 'Mastery', icon: Compass },
                { id: 'runs', label: `Run Bench (${candidates.length})`, short: 'Runs', icon: Crosshair },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = stage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStage(item.id)}
                  className={`flex h-8 items-center gap-1 sm:gap-1.5 rounded-md px-2 sm:px-2.5 text-[11.5px] sm:text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[#1F232E] text-white'
                      : 'text-[#8E94A4] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#ff6e30]' : ''}`} />
                  <span className="hidden sm:inline">{item.label}</span>
                  <span className="sm:hidden">{item.short}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden lg:flex items-center gap-2 font-mono text-[11px] text-[#8C919F] tabular-nums whitespace-nowrap">
            <span className="text-[#ff6e30]" title="Held in escrow, paid to the solver">{formatUsdShort(counts.pool)} funded</span>
            {counts.pledged > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span title="Promised but not charged">{formatUsdShort(counts.pledged)} pledged</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="text-emerald-300">{counts.solved} solved</span>
          </div>

          <button
            type="button"
            onClick={() => offer()}
            className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#ff4d00] px-2.5 sm:px-3 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#ff621f]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Offer Problem</span>
            <span className="sm:hidden">Offer</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (window.innerWidth < 1280) {
                setMobileDockOpen(true);
              } else {
                setRightDockOpen((v) => !v);
              }
            }}
            className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              rightDockOpen
                ? 'border-[#ff4d00]/45 bg-[#1F232E] text-white'
                : 'border-white/[0.09] bg-[#181B24] text-[#D4D6DF] hover:text-white'
            }`}
            title="Toggle Run Bench Dock"
          >
            {rightDockOpen ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Run Bench</span>
          </button>
        </div>
      </div>

      {/* Responsive Workspace Shell */}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Desktop Left Studio Index Rail */}
        <aside className="hidden xl:flex w-[248px] shrink-0 flex-col border-r border-white/[0.08]">
          {renderIndexRail(false)}
        </aside>

        {/* Mobile Left Index Sheet */}
        <MobileBottomSheet
          open={mobileIndexOpen}
          onClose={() => setMobileIndexOpen(false)}
          title="Kernels Hub Index"
          subtitle={`${ks.length} bounties · ${counts.solved} solved`}
          maxHeightClass="max-h-[85dvh]"
        >
          <div className="-mx-4 -my-3.5 flex h-[68dvh] flex-col">
            {renderIndexRail(true)}
          </div>
        </MobileBottomSheet>

        {/* Center Main Stage Canvas */}
        <div className="min-w-0 flex-1 overflow-y-auto px-3 pt-2.5 pb-24 sm:px-5 sm:py-4 lg:px-6">
          <div className="mx-auto w-full max-w-5xl space-y-3 sm:space-y-5">
            {/* Compact Knowledge-Studio Overview Header Strip */}
            <header className="relative overflow-hidden rounded-2xl border border-white/[0.09] bg-gradient-to-br from-[#171A24]/95 via-[#13151D] to-[#111319] p-3.5 sm:p-5">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-14 -top-14 h-36 w-36 rounded-full bg-[#ff4d00]/12 blur-2xl"
              />
              <div className="relative flex flex-col gap-3 sm:gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 max-w-xl">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-[10.5px] sm:text-[11px] uppercase tracking-[0.1em] text-[#8E94A4]">
                      <KernelMark size={15} />
                      <span>Zero-Knowledge Arena</span>
                    </div>
                    <Button
                      size="sm"
                      icon={<Crosshair className="h-3.5 w-3.5 text-[#ff6e30]" />}
                      onClick={handleSurpriseHunt}
                      disabled={counts.open + counts.in_progress === 0}
                      className="sm:hidden shrink-0"
                    >
                      Hunt Top
                    </Button>
                  </div>
                  <h1 className="mt-1 font-display text-[20px] font-semibold leading-tight tracking-tight text-white sm:text-[26px]">
                    Kernels of Truth
                  </h1>
                  <p className="mt-1 line-clamp-2 sm:line-clamp-none text-[12px] sm:text-[12.5px] leading-relaxed text-[#9499A8]">
                    Back open quantum targets, hunt local GPU proofs without exposing your circuit runs, and climb the live bounty leaderboard.
                  </p>
                </div>

                <div className="hidden sm:flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    size="md"
                    icon={<Crosshair className="h-3.5 w-3.5 text-[#ff6e30]" />}
                    onClick={handleSurpriseHunt}
                    disabled={counts.open + counts.in_progress === 0}
                  >
                    Hunt Top Bounty
                  </Button>
                </div>
              </div>

              <dl className="relative mt-3 grid grid-cols-4 gap-1.5 border-t border-white/[0.07] pt-2.5 sm:mt-4 sm:gap-2.5 sm:pt-3.5">
                {[
                  [counts.pool > 0 || counts.pledged === 0 ? 'Funded' : 'Pledged', formatUsdShort(counts.pool > 0 || counts.pledged === 0 ? counts.pool : counts.pledged), 'text-[#ff6e30]'],
                  ['Open', String(counts.open + counts.in_progress), 'text-white'],
                  ['Solved', String(counts.solved), 'text-emerald-300'],
                  ['Awarded', formatUsdShort(counts.awarded), 'text-cyan-300'],
                ].map(([label, val, cls]) => (
                  <div
                    key={label}
                    className="rounded-lg border border-white/[0.07] bg-[#0D0F14]/90 px-2 py-1.5 sm:px-3 sm:py-2"
                  >
                    <dd className={`truncate font-mono text-[13.5px] sm:text-[16px] font-semibold tabular-nums ${cls}`}>
                      {val}
                    </dd>
                    <dt className="truncate text-[10px] sm:text-[10.5px] text-[#8E94A4]">{label}</dt>
                  </div>
                ))}
              </dl>
            </header>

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

            {/* 1. LEADERBOARD PODIUM SECTION */}
            {stage === 'bounties' && (
              <ArenaLeaderboardSection
                kernels={ks}
                onFilterByPerson={(personName) => {
                  setQuery(personName);
                  setFilter('all');
                  setStage('bounties');
                }}
              />
            )}

            {/* 2. ALL LIVE BOUNTIES & VERIFIED KERNELS */}
            {stage === 'bounties' && (
              <section aria-label="All live bounties and verified proofs" className="space-y-3 sm:space-y-3.5">
                <div className="rounded-xl border border-white/[0.08] bg-[#14161D] p-3 sm:p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Flame className="h-4 w-4 text-[#ff6e30]" />
                      <h2 className="font-display text-[15px] sm:text-[15.5px] font-semibold text-white">
                        All Bounties &amp; Proofs
                      </h2>
                      <span className="font-mono text-[11px] text-[#8E94A4] tabular-nums">
                        {visible.length}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 sm:hidden">
                      <div className="relative shrink-0">
                        <ArrowUpDown className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[#8B91A2]" />
                        <select
                          aria-label="Sort bounties"
                          className="h-8 appearance-none rounded-lg border border-white/[0.1] bg-[#0D0F14] pl-6 pr-6 text-xs font-medium text-[#E4E6EE] focus:border-[#ff4d00]/60 focus:outline-none"
                          value={sort}
                          onChange={(e) => setSort(e.target.value as Sort)}
                        >
                          <option value="bounty">Top Pool</option>
                          <option value="newest">Newest</option>
                          <option value="hunted">Most Hunted</option>
                          <option value="closing">Closing</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[#787F92]" />
                      </div>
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

                    <div className="hidden sm:flex flex-wrap items-center gap-2">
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

                      <div className="relative shrink-0">
                        <ArrowUpDown className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8B91A2]" />
                        <select
                          aria-label="Sort bounties"
                          className="h-8 appearance-none rounded-lg border border-white/[0.1] bg-[#0D0F14] pl-8 pr-7 text-xs font-medium text-[#E4E6EE] focus:border-[#ff4d00]/60 focus:outline-none"
                          value={sort}
                          onChange={(e) => setSort(e.target.value as Sort)}
                        >
                          <option value="bounty">Biggest Bounty</option>
                          <option value="newest">Newest</option>
                          <option value="hunted">Most Hunted</option>
                          <option value="closing">Closing Soon</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#787F92]" />
                      </div>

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
                  </div>

                  {/* Mobile status tabs row */}
                  <div className="no-scrollbar mt-2.5 overflow-x-auto sm:hidden">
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
                  </div>

                  {allTags.length > 0 && (
                    <div className="no-scrollbar mt-2.5 flex items-center gap-1.5 overflow-x-auto border-t border-white/[0.06] pt-2 sm:flex-wrap sm:overflow-visible sm:pt-2.5">
                      <span className="shrink-0 font-mono text-[10.5px] text-[#7E8494] mr-0.5">Topics:</span>
                      {allTags.slice(0, 10).map(({ t }) => (
                        <button
                          key={t}
                          type="button"
                          aria-pressed={tag === t}
                          onClick={() => setTag(tag === t ? null : t)}
                          className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10.5px] transition-colors hover:border-white/25 hover:text-white ${FOCUS} ${
                            tag === t
                              ? 'border-[#ff4d00]/55 bg-[#1F232E] text-white'
                              : 'border-white/[0.08] bg-[#0D0F14] text-[#8E94A4]'
                          }`}
                        >
                          #{t}
                        </button>
                      ))}
                      {(tag || query || filter !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setTag(null);
                            setQuery('');
                            setFilter('all');
                          }}
                          className="ml-auto shrink-0 font-mono text-[10.5px] text-[#ff6e30] hover:text-white"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {loadError && <InlineNotice tone="danger">{loadError}</InlineNotice>}

                {kernels === null && !loadError ? (
                  <div className="py-8 text-center font-mono text-xs text-[#8E94A4]" aria-busy="true">
                    Loading live bounties…
                  </div>
                ) : visible.length === 0 ? (
                  <EmptyState
                    icon={<KernelMark size={28} solved={false} />}
                    title={filter === 'solved' ? 'No kernels solved yet' : 'No matching bounties'}
                    body={
                      filter === 'solved'
                        ? 'Run the simulation in 4D Lattice: the first verified window meeting a target solves it.'
                        : 'Try clearing your search, status filter, or topic selection.'
                    }
                  />
                ) : (
                  <div className={layout === 'deck' ? 'grid gap-3.5 md:grid-cols-2' : 'space-y-3'}>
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
                        onLoadRegime={onLoadRegime}
                        onTag={setTag}
                        onClaimed={() => void refresh()}
                      />
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* 3. MASTERY 100 FRONTIER GRID */}
            {stage === 'mastery' && (
              <Mastery100KernelsGrid
                kernels={ks}
                onOfferBounty={(draft) => offer(draft)}
                onHuntKernel={huntAndOpen}
                onPickKernel={pick}
                onLaunchCapability={onLaunchMasteryCapability}
              />
            )}

            {/* 4. ARENA GUIDE (collapsed on Bounties) + LOCAL BENCH & CLAIM KEYS */}
            {stage === 'bounties' && <HowItWorksPanel defaultOpen={false} />}

            {stage === 'runs' && (
              <section aria-label="Local candidates, claim keys, and arena guide" className="space-y-3.5">
                <HowItWorksPanel defaultOpen={true} />

                <div className="grid gap-3.5 md:grid-cols-2">
                  <CandidatesPanel
                    candidates={candidates}
                    isSignedIn={isSignedIn}
                    onRequireAuth={onRequireAuth}
                    onClaimed={() => void refresh()}
                  />
                  <div className="rounded-xl border border-white/[0.08] bg-[#14161D] p-4">
                    <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-white">
                      <Lock className="h-4 w-4 text-[#ff6e30]" />
                      <span>Privacy &amp; Claim Keys</span>
                    </div>
                    <p className="mb-2.5 text-[11.5px] leading-snug text-[#8E94A4]">
                      Claiming sends only your Groth16 proof and committed residual digests. Raw runs and local seeds never leave your machine.
                    </p>
                    <ClaimKeysTools />
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>

        {/* Desktop Right Dock (Collapsed by default; Run Bench & Claim Keys on demand) */}
        {rightDockOpen && (
          <aside className="hidden lg:flex w-[300px] shrink-0 flex-col border-l border-white/[0.08]">
            {renderRightDock(false)}
          </aside>
        )}

        {/* Mobile/Tablet Right Dock Bottom Sheet */}
        <MobileBottomSheet
          open={mobileDockOpen}
          onClose={() => setMobileDockOpen(false)}
          title="Run Bench & Claim Keys"
          subtitle={`${candidates.length} local runs · ${counts.solved} solved`}
          maxHeightClass="max-h-[85dvh]"
        >
          <div className="-mx-4 -my-3.5 flex h-[68dvh] flex-col">
            {renderRightDock(true)}
          </div>
        </MobileBottomSheet>
      </div>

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
