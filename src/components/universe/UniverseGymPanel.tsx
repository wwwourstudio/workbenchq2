import React, { useMemo, useState } from 'react';
import { Cloud, Dices, Dumbbell, Gem, Link2, LogIn, RotateCcw, Sparkles } from 'lucide-react';
import {
  describeLaws,
  gymKernelProposal,
  parseUniverseCode,
  pickGymProposalRun,
  randomUniverseSeed,
  summarizeGym,
  type UniverseGymRun,
  type UniverseSpec,
} from '../../engine/universeGym';
import type { UniverseLink } from '../../engine/surpriseSpacetime';
import { jepaFunctionBus } from '../../engine/jepaFunctionBus';
import { useLiveSseClient } from '../../engine/liveSseClient';
import { Button, Segmented } from '../neural/NeuralUi';
import { submitKernelProposal } from '../../services/kernelProposals';

interface UniverseGymPanelProps {
  universe: UniverseSpec | null;
  runs: UniverseGymRun[];
  links: UniverseLink[];
  running: boolean;
  progress: number;
  /** When these results were saved on this device (null = not saved). */
  savedAt?: number | null;
  /** The live envelope; a proposed kernel's target uses its eps and clamp. */
  envelope?: { epsQ15: number; maxDeltaQ15: number };
  onLoadUniverse: (seed: number | null) => void;
  onRunGym: (opts: { count: number; ticks: number; baseSeed: number }) => void;
  onSyncGym?: () => Promise<boolean>;
}

const COUNT_OPTIONS = [4, 8, 16] as const;
const TICK_OPTIONS = [12, 24, 48] as const;

export const UniverseGymPanel: React.FC<UniverseGymPanelProps> = ({
  universe,
  runs,
  links,
  running,
  progress,
  savedAt = null,
  envelope,
  onLoadUniverse,
  onRunGym,
  onSyncGym,
}) => {
  const sse = useLiveSseClient();
  const [codeInput, setCodeInput] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [count, setCount] = useState<(typeof COUNT_OPTIONS)[number]>(8);
  const [ticks, setTicks] = useState<(typeof TICK_OPTIONS)[number]>(24);

  const summary = useMemo(() => summarizeGym(runs, links), [runs, links]);
  const codeBySeed = useMemo(() => new Map(runs.map((r) => [r.seed, r.code])), [runs]);
  const proposalRun = useMemo(() => pickGymProposalRun(runs), [runs]);
  const [proposing, setProposing] = useState(false);
  const [proposalNote, setProposalNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [warmStarting, setWarmStarting] = useState(false);
  const [warmStartNote, setWarmStartNote] = useState<string | null>(null);
  const [syncingServer, setSyncingServer] = useState(false);
  const [syncStatusNote, setSyncStatusNote] = useState<string | null>(null);

  const handleWarmStartJepa = async () => {
    if (!universe || warmStarting) return;
    setWarmStarting(true);
    try {
      const plan = await jepaFunctionBus.applyUniverseLawWarmStart(universe.laws, universe.seed);
      setWarmStartNote(
        `JEPA 8×8 warm-started (${universe.code}) → ${plan.bestCandidate.shortLabel} (−${plan.bestCandidate.energyDropPct.toFixed(1)}% ΔE)`,
      );
    } finally {
      setWarmStarting(false);
    }
  };

  const handleSyncToServer = async () => {
    if (!onSyncGym || syncingServer) return;
    setSyncingServer(true);
    setSyncStatusNote(null);
    try {
      const ok = await onSyncGym();
      setSyncStatusNote(ok ? 'Synced Gym runs & priors to server MPC.' : 'Sync failed — check network.');
    } finally {
      setSyncingServer(false);
    }
  };

  const proposeKernel = async () => {
    if (!proposalRun || !envelope || proposing) return;
    setProposing(true);
    setProposalNote(null);
    try {
      const k = await submitKernelProposal('universe_gym', gymKernelProposal(proposalRun, envelope));
      setProposalNote({ ok: true, text: `Posted "${k.title}" as an open kernel in Kernels of Truth.` });
    } catch (err) {
      setProposalNote({ ok: false, text: err instanceof Error ? err.message : 'Could not post the kernel.' });
    } finally {
      setProposing(false);
    }
  };

  const loadFromInput = () => {
    const seed = parseUniverseCode(codeInput);
    if (seed === null) {
      setCodeError('Use a code like U-4F2A9C or a number.');
      return;
    }
    setCodeError(null);
    onLoadUniverse(seed);
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-display text-sm font-semibold text-white">Universe Gym</div>
          <p className="mt-0.5 text-[11px] leading-snug text-[#8C919F]">
            Each seed has hidden physical laws. Train across universes, warm-start JEPA 8×8, and sync priors live.
          </p>
        </div>
        {sse.latestGymSyncSummary && (
          <span
            className="shrink-0 rounded border border-emerald-400/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9.5px] text-emerald-300"
            title={`Digest ${sse.latestGymSyncSummary.syncDigestSha256}`}
          >
            SHA {sse.latestGymSyncSummary.syncDigestSha256.slice(0, 6)}
          </span>
        )}
      </div>

      <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-[#8E94A4]">Current environment</div>
            <div className="truncate text-[13px] font-semibold text-white">
              {universe ? universe.name : 'Default universe'}
              {universe && (
                <span className="ml-2 font-mono text-[11px] font-normal text-[#9AA0B0]">{universe.code}</span>
              )}
            </div>
          </div>
          {universe && (
            <Button
              size="sm"
              variant="ghost"
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => onLoadUniverse(null)}
              disabled={running}
            >
              Default
            </Button>
          )}
        </div>
        {universe && (
          <div className="mt-2 font-mono text-[10.5px] leading-relaxed text-[#7E8494]">
            {universe.regime} · drift {universe.driftIntensity} · crosstalk {universe.crosstalk ? 'on' : 'off'}
            <br />
            {describeLaws(universe.laws)}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadFromInput()}
            placeholder="U-4F2A9C"
            aria-label="Universe code"
            className="h-7 w-24 rounded-md border border-white/[0.1] bg-[#13161E] px-2 font-mono text-[11px] text-white placeholder:text-[#5E6372] focus:border-accent focus:outline-none"
          />
          <Button size="sm" icon={<LogIn className="h-3.5 w-3.5" />} onClick={loadFromInput} disabled={running}>
            Enter
          </Button>
          <Button
            size="sm"
            icon={<Dices className="h-3.5 w-3.5" />}
            onClick={() => onLoadUniverse(randomUniverseSeed())}
            disabled={running}
          >
            New seed
          </Button>
          {universe && (
            <Button
              size="sm"
              busy={warmStarting}
              icon={<Sparkles className="h-3.5 w-3.5 text-[#ff6e30]" />}
              onClick={() => void handleWarmStartJepa()}
              disabled={running}
            >
              Warm JEPA 8×8
            </Button>
          )}
        </div>
        {warmStartNote && <div className="mt-1.5 font-mono text-[10px] text-emerald-300">{warmStartNote}</div>}
        {codeError && <div className="mt-1.5 text-[11px] text-rose-300">{codeError}</div>}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            ariaLabel="Universes per run"
            size="sm"
            mono
            value={count}
            onChange={(v) => setCount(v)}
            options={COUNT_OPTIONS.map((c) => ({ value: c, label: `${c} univ` }))}
          />
          <Segmented
            ariaLabel="Ticks per universe"
            size="sm"
            mono
            value={ticks}
            onChange={(v) => setTicks(v)}
            options={TICK_OPTIONS.map((t) => ({ value: t, label: `${t}t` }))}
          />
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            className="flex-1"
            icon={<Dumbbell className="h-3.5 w-3.5" />}
            busy={running}
            onClick={() => onRunGym({ count, ticks, baseSeed: universe?.seed ?? randomUniverseSeed() })}
          >
            {running ? `Training… ${progress}%` : 'Run Universe Gym'}
          </Button>
          {onSyncGym && runs.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              busy={syncingServer}
              icon={<Cloud className="h-3.5 w-3.5 text-sky-400" />}
              onClick={() => void handleSyncToServer()}
              disabled={running}
              title="Persist Gym transfer runs and seed server Q15 MPC coupling matrix"
            >
              Sync
            </Button>
          )}
        </div>
        {running && (
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
            <div className="h-full bg-[#ff4d00] transition-all" style={{ width: `${progress}%` }} />
          </div>
        )}
        {syncStatusNote && <div className="font-mono text-[10px] text-sky-300">{syncStatusNote}</div>}
        <p className="text-[10.5px] text-[#7E8494]">
          Every 4th universe is held out (cold vs carried-over predictor) to measure true generalization.
        </p>
      </div>

      {runs.length > 0 && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-white/[0.07] bg-[#0F1117] p-2.5">
            <div>
              <div className="text-[10.5px] text-[#8E94A4]">Flattened</div>
              <div className="font-mono text-base font-semibold tabular-nums text-white">
                {summary.meanFlatteningPct >= 0 ? '' : '+'}
                {Math.abs(summary.meanFlatteningPct).toFixed(0)}%
              </div>
              <div className="font-mono text-[10px] text-[#7E8494]">mean training</div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#8E94A4]">Zero-shot</div>
              <div className="font-mono text-base font-semibold tabular-nums text-white">
                {summary.heldOut ? summary.heldOutStartCurvature.toFixed(2) : '—'}
              </div>
              <div className="font-mono text-[10px] text-[#7E8494]">vs {summary.trainStartCurvature.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#8E94A4]">Carry-over</div>
              <div className="font-mono text-base font-semibold tabular-nums text-emerald-300">
                {summary.heldOutTransferGainPct === null
                  ? '—'
                  : `${summary.heldOutTransferGainPct >= 0 ? '−' : '+'}${Math.abs(summary.heldOutTransferGainPct).toFixed(0)}%`}
              </div>
              <div className="font-mono text-[10px] text-[#7E8494]">
                {summary.heldOutTransferGainPct === null
                  ? 'enable predictor'
                  : `${summary.transferWins}/${summary.heldOut} better`}
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#8E94A4]">Hardest</div>
              <div className="truncate font-mono text-[12px] font-semibold text-white">
                {summary.hardest?.code ?? '—'}
              </div>
              <div className="font-mono text-[10px] text-[#7E8494]">
                {summary.hardest?.endCurvature.toFixed(2)} end
              </div>
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto rounded-md border border-white/[0.07] bg-[#0F1117]">
            <table className="w-full font-mono text-[11px] tabular-nums">
              <thead className="sticky top-0 border-b border-white/[0.06] bg-[#11141C] text-[#7E89A1]">
                <tr>
                  <th className="px-2 py-1.5 text-left font-normal">Universe</th>
                  <th className="px-2 py-1.5 text-right font-normal">Curv</th>
                  <th className="px-2 py-1.5 text-right font-normal">Δ</th>
                  <th className="px-2 py-1.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {runs.map((r) => (
                  <tr key={r.seed} className={universe?.seed === r.seed ? 'bg-[#ff4d00]/10' : undefined}>
                    <td className="px-2 py-1.5 text-[#C8CCD8]">
                      {r.code}
                      <span className="ml-1 text-[#7E8494]">· {r.regime}</span>
                      {r.heldOut && <span className="ml-1 text-[10px] text-amber-300">· held</span>}
                      {typeof r.transferGainPct === 'number' && (
                        <span className="ml-1 text-[10px] text-emerald-300">
                          · {r.transferGainPct >= 0 ? '−' : '+'}
                          {Math.abs(r.transferGainPct).toFixed(0)}%
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right text-white">
                      {r.startCurvature.toFixed(2)}→{r.endCurvature.toFixed(2)}
                    </td>
                    <td className="px-2 py-1.5 text-right text-[#B4BAC8]">
                      {r.flatteningPct >= 0 ? '−' : '+'}
                      {Math.abs(r.flatteningPct).toFixed(0)}%
                    </td>
                    <td className="px-1.5 py-1 text-right">
                      <button
                        type="button"
                        onClick={() => onLoadUniverse(r.seed)}
                        disabled={running}
                        className="rounded px-1.5 py-0.5 text-[10.5px] text-[#9AA0B0] hover:text-[#ff6e30] disabled:opacity-40"
                      >
                        Enter
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-1.5 rounded-md border border-white/[0.07] bg-[#0F1117] p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 text-[11px] text-[#C8CCD8]">
                {proposalRun ? (
                  <>
                    Hardest {proposalRun.heldOut ? 'held-out ' : ''}:{' '}
                    <span className="font-mono text-white">{proposalRun.code}</span>
                  </>
                ) : (
                  'No universe to propose yet.'
                )}
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void proposeKernel()}
                disabled={!proposalRun || !envelope || proposing || running}
              >
                <Gem className="h-3 w-3" />
                {proposing ? 'Posting…' : 'Propose as kernel'}
              </Button>
            </div>
            {proposalNote && (
              <p role="status" className={`text-[10.5px] ${proposalNote.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
                {proposalNote.text}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[9.5px] text-[#6E7484]">
              {savedAt !== null && <span>Local save {new Date(savedAt).toLocaleTimeString()}</span>}
              {sse.latestGymSyncSummary && (
                <span>
                  Server sync {sse.latestGymSyncSummary.runCount} runs ·{' '}
                  {new Date(sse.latestGymSyncSummary.syncedAtMs).toLocaleTimeString()}
                </span>
              )}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-white">
                <Link2 className="h-3.5 w-3.5 text-sky-400" />
                Linked universes (ER=EPR)
              </div>
              <span className="font-mono text-[10px] text-[#7E8494]">Click to load · |r| ≥ 0.5</span>
            </div>
            {links.length === 0 ? (
              <div className="rounded-md border border-white/[0.07] bg-[#0F1117] px-3 py-2 font-mono text-[10.5px] text-[#7E8494]">
                {running ? 'Links compute once sweep finishes.' : 'No shared surprise geometry yet.'}
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.05] rounded-md border border-white/[0.07] bg-[#0F1117]">
                {links.slice(0, 6).map((l) => (
                  <li
                    key={`${l.seedA}-${l.seedB}`}
                    className="flex items-center justify-between px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                  >
                    <div className="flex items-center gap-1.5 text-[#C8CCD8]">
                      <button
                        type="button"
                        disabled={running}
                        onClick={() => onLoadUniverse(l.seedA)}
                        className="rounded px-1 py-0.5 text-sky-300 transition-colors hover:bg-sky-500/15 hover:text-white disabled:opacity-40"
                      >
                        {codeBySeed.get(l.seedA)}
                      </button>
                      <span className="text-[#6E7891]">⟷</span>
                      <button
                        type="button"
                        disabled={running}
                        onClick={() => onLoadUniverse(l.seedB)}
                        className="rounded px-1 py-0.5 text-sky-300 transition-colors hover:bg-sky-500/15 hover:text-white disabled:opacity-40"
                      >
                        {codeBySeed.get(l.seedB)}
                      </button>
                    </div>
                    <span className="text-white">r = {l.correlation.toFixed(2)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
