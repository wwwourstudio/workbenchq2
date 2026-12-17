import React, { useEffect, useRef, useState } from 'react';
import { CloudLightning, Gem, MessageSquare, Play, RotateCcw, ShieldCheck, Shuffle, Zap } from 'lucide-react';
import {
  CHAOS_INTENSITY_PROFILES,
  type ChaosDrillFault,
  type ChaosDrillResult,
  type ChaosIntensity,
} from '../engine/meshChaosDrill';
import { jepaFunctionBus } from '../engine/jepaFunctionBus';
import { buildApiHeaders } from '../lib/authHeaders';
import { submitKernelProposal } from '../services/kernelProposals';

interface MeshChaosDrillPanelProps {
  hasOnlineNodes: boolean;
  onRunDrill: (opts: { rounds: number; intensity: ChaosIntensity; seed: number }) => ChaosDrillResult | null;
  onBootstrap: () => Promise<void>;
  onReplayFault: (fault: ChaosDrillFault) => Promise<void>;
  onShareToChat?: (result: ChaosDrillResult) => void;
}

const ROUND_OPTIONS = [12, 24, 48];
const REVEAL_MS = 2200;

const GRADE_COPY: Record<ChaosDrillResult['grade'], string> = {
  A: 'Fault tolerant. The decoders absorbed the storm.',
  B: 'Resilient, with a few close calls.',
  C: 'Holding, but breaches are creeping in.',
  D: 'Fragile under this load. Consider d=5 or fewer correlated faults.',
  F: 'Overwhelmed. The logical register would not survive this.',
};

/**
 * Chaos Drill: a seeded, sandboxed fault storm across every online QPU. The animation
 * reveals rounds progressively; the live register and token balance are never touched.
 */
export const MeshChaosDrillPanel: React.FC<MeshChaosDrillPanelProps> = ({
  hasOnlineNodes,
  onRunDrill,
  onBootstrap,
  onReplayFault,
  onShareToChat,
}) => {
  const [intensity, setIntensity] = useState<ChaosIntensity>('storm');
  const [rounds, setRounds] = useState<number>(24);
  const [seed, setSeed] = useState<number>(() => Math.floor(Math.random() * 1e6));
  const [result, setResult] = useState<ChaosDrillResult | null>(null);
  const [revealed, setRevealed] = useState(0);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [healing, setHealing] = useState(false);
  const [mintingKernel, setMintingKernel] = useState(false);
  const [synergyNote, setSynergyNote] = useState<string | null>(null);
  const rafRef = useRef<number | null>(null);

  const handleMpcAutoHeal = async () => {
    if (!result || healing) return;
    setHealing(true);
    setSynergyNote(null);
    try {
      const plan = await jepaFunctionBus.runDeterministicMpcPlan({
        meshDriftPct: Math.min(45, Math.max(4, Math.round(100 - result.survivalPct + result.meanJepaLogicalErrPct))),
        crosstalkPct: Math.min(40, Math.round(result.meanMwpmLogicalErrPct * 2)),
      });
      const headers = await buildApiHeaders();
      const hasBearer = Object.keys(headers).some(
        (k) => k.toLowerCase() === 'authorization' && Boolean(headers[k]),
      );
      if (hasBearer) {
        await fetch('/api/mesh/ftqc-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({
            physicalErrorRate: Math.max(0.001, Number((result.meanJepaLogicalErrPct / 1000).toFixed(5))),
            codeDistance: 7,
            decoderMode: 'jepa',
          }),
        }).catch(() => {});
      }
      setSynergyNote(
        `MPC Auto-Heal: ${plan.bestCandidate.label} (−${plan.bestCandidate.energyDropPct}% energy · IBP ${plan.bestCandidate.ibpVerified ? 'verified' : 'clamped'})`,
      );
    } finally {
      setHealing(false);
    }
  };

  const handleMintDriftKernel = async () => {
    if (!result || mintingKernel) return;
    setMintingKernel(true);
    setSynergyNote(null);
    try {
      const worst = result.rounds.reduce((best, r) => (r.syndromesAfter > best.syndromesAfter ? r : best), result.rounds[0]);
      const created = await submitKernelProposal('mesh_chaos_drill', {
        title: `Mesh Chaos Grade ${result.grade} (Seed ${result.seed}) QEC Recovery Bound`.slice(0, 90),
        statement: `Prove Q15 bounded logical error survival (target >= ${Math.min(99, result.survivalPct + 5)}%) after ${result.totalFaults} correlated faults peaking at ${worst?.syndromesPeak ?? 0} syndromes on ${result.weakestBackendId ?? 'multi-QPU mesh'}.`.slice(0, 580),
        tags: ['mesh-chaos', 'qec-auto-heal', `grade-${result.grade.toLowerCase()}`],
        target: {
          maxEpsQ15: 96,
          maxDeltaQ15: 1024,
          minSilentPct: Math.max(50, Math.min(95, Math.round(result.survivalPct))),
          minLanes: 32,
        },
      });
      setSynergyNote(`Minted open kernel "${created.title}" in Kernels of Truth.`);
    } catch (err) {
      setSynergyNote(err instanceof Error ? err.message : 'Unable to mint drift kernel.');
    } finally {
      setMintingKernel(false);
    }
  };

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  const run = () => {
    const res = onRunDrill({ rounds, intensity, seed });
    if (!res) return;
    setResult(res);
    setRevealed(0);
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    const start = performance.now();
    const tick = (now: number) => {
      const frac = Math.min(1, (now - start) / REVEAL_MS);
      setRevealed(Math.ceil(frac * res.rounds.length));
      if (frac < 1) rafRef.current = requestAnimationFrame(tick);
      else rafRef.current = null;
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const done = result !== null && revealed >= result.rounds.length;
  const shown = result ? result.rounds.slice(0, revealed) : [];
  const worstRound = result
    ? [...result.rounds].sort((a, b) => b.breachedNodes - a.breachedNodes || b.syndromesAfter - a.syndromesAfter)[0]
    : null;
  const maxSyn = result
    ? Math.max(1, ...result.rounds.map((r) => Math.max(r.syndromesPeak, r.syndromesAfter)))
    : 1;

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5" aria-label="Chaos drill">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <CloudLightning className="h-4 w-4 text-emphasis shrink-0" />
            <h2 className="text-sm font-semibold text-white">Chaos Drill</h2>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono text-[11px] text-[#8C919F]">
              Sandboxed · Zero token cost · Deterministic seed
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#8C919F]">
            Inject a seeded storm of Pauli X/Y/Z faults and bursts across every synced QPU, watch the
            decoders recover round by round, and grade mesh resilience without mutating your live register.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div role="group" aria-label="Storm intensity" className="inline-flex rounded-lg border border-white/[0.08] bg-[#0F1117] p-0.5">
            {(Object.keys(CHAOS_INTENSITY_PROFILES) as ChaosIntensity[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={intensity === k}
                onClick={() => setIntensity(k)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  intensity === k ? 'bg-tint text-white' : 'text-[#8C919F] hover:text-white'
                }`}
              >
                {CHAOS_INTENSITY_PROFILES[k].label}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Rounds" className="inline-flex rounded-lg border border-white/[0.08] bg-[#0F1117] p-0.5 font-mono tabular-nums">
            {ROUND_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={rounds === n}
                onClick={() => setRounds(n)}
                className={`rounded-md px-2 py-1 text-[11px] transition-colors whitespace-nowrap ${
                  rounds === n ? 'bg-tint text-white' : 'text-[#8C919F] hover:text-white'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0F1117] px-2.5 py-1 font-mono text-[11px] text-[#8C919F]">
            <span>Seed</span>
            <input
              type="number"
              value={seed}
              onChange={(e) => setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              aria-label="Storm seed"
              className="w-20 bg-transparent text-white tabular-nums focus:outline-none"
            />
            <button
              type="button"
              aria-label="Random seed"
              onClick={() => setSeed(Math.floor(Math.random() * 1e6))}
              className="text-[#8C919F] hover:text-white"
            >
              <Shuffle className="h-3 w-3" />
            </button>
          </div>
          {hasOnlineNodes ? (
            <button
              type="button"
              onClick={run}
              className="inline-flex items-center gap-1.5 rounded-lg bg-control px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent whitespace-nowrap shrink-0"
            >
              {result ? <RotateCcw className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {result ? 'Run again' : 'Start storm'}
            </button>
          ) : (
            <button
              type="button"
              disabled={bootstrapping}
              onClick={async () => {
                setBootstrapping(true);
                try {
                  await onBootstrap();
                } finally {
                  setBootstrapping(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-control px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Zap className="h-3.5 w-3.5" />
              {bootstrapping ? 'Syncing QPUs…' : 'Sync Cluster QPUs'}
            </button>
          )}
        </div>
      </div>

      {!result ? (
        <div className="mt-4 rounded-lg border border-dashed border-white/[0.09] bg-[#0F1117] px-4 py-5 text-center text-xs text-[#8C919F]">
          {hasOnlineNodes
            ? 'Choose an intensity and round count, then click Start storm to grade cluster fault tolerance.'
            : 'Sync at least one QPU patch above to run a sandboxed Chaos Drill across the cluster.'}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(240px,0.9fr)]">
          <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] p-3.5">
            <div className="flex items-center justify-between font-mono text-[11px] text-[#8C919F]">
              <span>Round timeline</span>
              <span className="tabular-nums">
                {revealed}/{result.rounds.length} rounds
              </span>
            </div>
            <div className="mt-2 flex h-24 items-end gap-[3px]" role="img" aria-label="Syndromes per round: peak after faults versus residual after decoding">
              {result.rounds.map((r, idx) => {
                const visible = idx < revealed;
                const tone = r.breachedNodes > 0 ? 'bg-rose-400/85' : r.healed ? 'bg-emerald-400/75' : 'bg-[#9BA1B0]/80';
                return (
                  <div
                    key={r.round}
                    className="relative flex h-full flex-1 items-end"
                    title={`Round ${r.round}: ${r.faults.length} fault(s) · ${r.syndromesPeak} syndromes lit → ${r.syndromesAfter} left after decoding · ${r.breachedNodes} breached · JEPA p_L ${r.jepaLogicalErrPct.toFixed(2)}% vs MWPM ${r.mwpmLogicalErrPct.toFixed(2)}%`}
                  >
                    <div
                      className="absolute inset-x-0 bottom-0 rounded-sm bg-white/[0.1] transition-all duration-200"
                      style={{ height: visible ? `${Math.max(4, (r.syndromesPeak / maxSyn) * 100)}%` : '0%' }}
                    />
                    <div
                      className={`relative w-full rounded-sm transition-all duration-200 ${tone}`}
                      style={{ height: visible ? `${Math.max(4, (r.syndromesAfter / maxSyn) * 100)}%` : '0%' }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-3.5 gap-y-1 font-mono text-[10.5px] text-[#8C919F]">
              <span><span className="mr-1.5 inline-block h-2 w-2 rounded-sm bg-emerald-400/75" />Healed</span>
              <span><span className="mr-1.5 inline-block h-2 w-2 rounded-sm bg-[#9BA1B0]/80" />Open syndromes</span>
              <span><span className="mr-1.5 inline-block h-2 w-2 rounded-sm bg-rose-400/85" />Threshold breach</span>
              <span><span className="mr-1.5 inline-block h-2 w-2 rounded-sm bg-white/[0.12]" />Initial defects</span>
            </div>
            <div className="mt-2.5 max-h-28 space-y-1 overflow-y-auto border-t border-white/[0.06] pt-2 font-mono text-[10.5px] text-[#8C919F]">
              {[...shown].reverse().slice(0, 8).map((r) => (
                <div key={r.round} className="flex justify-between gap-2">
                  <span className="truncate">
                    R{r.round} ·{' '}
                    {r.faults.map((f) => `${f.pauli}${f.burst > 1 ? `×${f.burst}` : ''}@${f.backendId}`).join(', ')}
                  </span>
                  <span className={r.breachedNodes > 0 ? 'text-rose-300 shrink-0' : r.healed ? 'text-emerald-300 shrink-0' : 'shrink-0'}>
                    {r.breachedNodes > 0 ? `${r.breachedNodes} breach` : r.healed ? 'healed' : `${r.syndromesAfter} syn`}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#0F1117] p-3.5">
            <div>
              <div className="flex items-baseline justify-between font-mono text-[11px] text-[#8C919F]">
                <span>Resilience grade</span>
                <span className="tabular-nums text-[#6E7485]">Seed {result.seed}</span>
              </div>
              <div className="mt-1 flex items-baseline gap-3">
                <span className={`font-display text-4xl font-semibold ${done ? 'text-white' : 'text-[#6E7485]'}`}>
                  {done ? result.grade : '…'}
                </span>
                <span className="font-mono text-sm tabular-nums text-[#D6DAE6]">
                  {done ? `${result.survivalPct}% survival` : 'Storm in progress'}
                </span>
              </div>
              {done && <p className="mt-1 text-xs leading-relaxed text-[#B6BCCB]">{GRADE_COPY[result.grade]}</p>}
            </div>
            <dl className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
              <div>
                <dt className="text-[#787E8F]">Faults</dt>
                <dd className="text-white">{result.totalFaults}</dd>
              </div>
              <div>
                <dt className="text-[#787E8F]">Healed rounds</dt>
                <dd className="text-white">{result.healedRounds}/{result.rounds.length}</dd>
              </div>
              <div>
                <dt className="text-[#787E8F]">JEPA p_L avg</dt>
                <dd className="text-emerald-300">{result.meanJepaLogicalErrPct.toFixed(2)}%</dd>
              </div>
              <div>
                <dt className="text-[#787E8F]">MWPM p_L avg</dt>
                <dd className="text-[#D6DAE6]">{result.meanMwpmLogicalErrPct.toFixed(2)}%</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#787E8F]">Weakest link</dt>
                <dd className="truncate text-white">{result.weakestBackendId ?? 'None breached'}</dd>
              </div>
            </dl>
            {done && (
              <div className="flex flex-col gap-1.5">
                {worstRound && worstRound.faults[0] && (
                  <button
                    type="button"
                    disabled={replaying}
                    onClick={async () => {
                      setReplaying(true);
                      try {
                        await onReplayFault(worstRound.faults[0]);
                      } finally {
                        setReplaying(false);
                      }
                    }}
                    title="Inject the worst round's first fault into the live mesh (billed like a normal fault)"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#151820] px-3 py-1.5 text-xs text-[#D6DAE6] transition-colors hover:border-accent/60 hover:text-white disabled:opacity-60 whitespace-nowrap"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    {replaying ? 'Injecting…' : `Replay worst fault (R${worstRound.round})`}
                  </button>
                )}
                <button
                  type="button"
                  disabled={healing}
                  onClick={() => void handleMpcAutoHeal()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 hover:text-white disabled:opacity-60 whitespace-nowrap"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {healing ? 'Healing…' : 'MPC Auto-Heal'}
                </button>
                <button
                  type="button"
                  disabled={mintingKernel}
                  onClick={() => void handleMintDriftKernel()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#151820] px-3 py-1.5 text-xs text-[#D6DAE6] transition-colors hover:border-[#ff4d00]/55 hover:text-white disabled:opacity-60 whitespace-nowrap"
                >
                  <Gem className="h-3.5 w-3.5 text-[#ff6e30]" />
                  {mintingKernel ? 'Minting…' : 'Mint Drift Kernel'}
                </button>
                {onShareToChat && (
                  <button
                    type="button"
                    onClick={() => onShareToChat(result)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#151820] px-3 py-1.5 text-xs text-[#C8CCD8] transition-colors hover:text-white whitespace-nowrap"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-emphasis" />
                    Diagnose Grade {result.grade} in Chat
                  </button>
                )}
                {synergyNote && (
                  <div className="rounded-md border border-white/[0.08] bg-black/30 px-2 py-1.5 font-mono text-[10px] leading-snug text-emerald-300">
                    {synergyNote}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
