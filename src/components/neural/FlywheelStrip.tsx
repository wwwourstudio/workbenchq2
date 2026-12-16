import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  BrainCircuit,
  Check,
  Coins,
  Gem,
  Loader2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useLiveSseClient } from '../../engine/liveSseClient';
import type { GateEnvelope, NavTab } from '../../types/workbench';

export interface MpcSteerPreview {
  epsQ15: number;
  maxDeltaQ15: number;
  maxResyncTicks: number;
  energyDeltaPct: number;
  selectedHorizon: number;
  source: 'server' | 'fallback';
}

export interface FlywheelStripProps {
  surpriseHistory: number[];
  candidates: number;
  solved: number;
  open: number;
  openBountyCents: number;
  openBountyShotsK: number;
  hubOffline: boolean;
  testPassed: number;
  testTotal: number;
  jepaGeneration: number;
  envelope?: GateEnvelope;
  onSelectTab: (tab: NavTab) => void;
  onOpenKernelTests: () => void;
  onRunMpcSteer?: () => Promise<MpcSteerPreview | null>;
  onApplyEnvelope?: (patch: Partial<GateEnvelope>) => void;
}

function usd(cents: number): string {
  return cents >= 100_000 ? `$${(cents / 100_000).toFixed(1)}k` : `$${Math.round(cents / 100)}`;
}

const Spark: React.FC<{ values: number[] }> = ({ values }) => {
  if (values.length < 2) return null;
  const v = values.slice(-28);
  const max = Math.max(...v, 1e-9);
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * 52},${14 - (x / max) * 12}`).join(' ');
  return (
    <svg width="52" height="16" viewBox="0 0 52 16" aria-hidden="true" className="shrink-0 text-[#ff6e30]/80">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.25" />
    </svg>
  );
};

/**
 * Sleek 1px hairline obsidian glass telemetry ribbon bridging the Agents & Proof
 * top chrome with QuantumHeroHeader below. Unifies Surprise -> Kernels -> Bounties -> Model,
 * live SSE stream heartbeat, crypto readiness, and 1-click JEPA MPC counterfactual steering.
 */
export const FlywheelStrip: React.FC<FlywheelStripProps> = (p) => {
  const sse = useLiveSseClient();
  const [steering, setSteering] = useState(false);
  const [preview, setPreview] = useState<MpcSteerPreview | null>(null);
  const [prevApplied, setPrevApplied] = useState<Partial<GateEnvelope> | null>(null);

  const lastSurprise = p.surpriseHistory.length ? p.surpriseHistory[p.surpriseHistory.length - 1] : null;
  const firstSurprise = p.surpriseHistory.length > 1 ? p.surpriseHistory[0] : null;
  const trend =
    lastSurprise !== null && firstSurprise !== null && firstSurprise > 0
      ? Math.round(((lastSurprise - firstSurprise) / firstSurprise) * 100)
      : null;

  const handleSteer = async () => {
    if (!p.onRunMpcSteer || steering) return;
    setSteering(true);
    try {
      const res = await p.onRunMpcSteer();
      if (res) setPreview(res);
    } finally {
      setSteering(false);
    }
  };

  const handleApplySteer = () => {
    if (!preview || !p.onApplyEnvelope) return;
    if (p.envelope) {
      setPrevApplied({
        epsQ15: p.envelope.epsQ15,
        maxDeltaQ15: p.envelope.maxDeltaQ15,
        maxResyncTicks: p.envelope.maxResyncTicks,
      });
    }
    p.onApplyEnvelope({
      epsQ15: preview.epsQ15,
      maxDeltaQ15: preview.maxDeltaQ15,
      maxResyncTicks: preview.maxResyncTicks,
    });
    setPreview(null);
  };

  const handleRevertSteer = () => {
    if (!prevApplied || !p.onApplyEnvelope) return;
    p.onApplyEnvelope(prevApplied);
    setPrevApplied(null);
  };

  const sseLive = sse.connectionStatus === 'live';

  return (
    <section aria-label="Discovery flywheel and JEPA MPC steering" className="mx-auto w-full max-w-[1440px] px-3 pt-3 sm:px-6">
      <div className="wb-flywheel-ribbon overflow-hidden">
        <div className="grid grid-cols-2 divide-y divide-white/[0.06] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          {/* 1 · Surprise */}
          <button
            type="button"
            onClick={() => p.onSelectTab('viewport')}
            title="Surprise Spacetime: mean curvature of misses. Opens 4D Lattice."
            className="group flex min-w-0 items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.03]"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#7E8494]">
                <Activity className="h-3 w-3 text-[#ff4d00]" />
                <span>1 · Surprise</span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-2 font-mono text-[13.5px] font-semibold tabular-nums text-white">
                <span>{lastSurprise === null ? '—' : lastSurprise.toFixed(3)}</span>
                {trend !== null && (
                  <span className={`text-[10.5px] font-normal ${trend <= 0 ? 'text-emerald-300' : 'text-[#ff6e30]'}`}>
                    {trend <= 0 ? '' : '+'}{trend}%
                  </span>
                )}
              </div>
              <div className="truncate text-[11px] text-[#8E94A4]">
                {lastSurprise === null ? 'Run 4D lattice' : `${p.surpriseHistory.length} ticks`}
              </div>
            </div>
            <Spark values={p.surpriseHistory} />
          </button>

          {/* 2 · Kernels */}
          <button
            type="button"
            onClick={() => p.onSelectTab('kernels')}
            title="Verified windows sealed as Groth16 kernels."
            className="group flex min-w-0 items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.03]"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#7E8494]">
                <Gem className="h-3 w-3 text-[#ff4d00]" />
                <span>2 · Kernels</span>
              </div>
              <div className="mt-0.5 font-mono text-[13.5px] font-semibold tabular-nums text-white">
                {p.solved} solved
              </div>
              <div className="truncate text-[11px] text-[#8E94A4]">
                {p.candidates > 0
                  ? `${p.candidates} local ready`
                  : p.hubOffline
                    ? 'Local vault active'
                    : `${p.open} open to hunt`}
              </div>
            </div>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-white/20 transition-transform group-hover:translate-x-0.5 group-hover:text-[#ff4d00]" />
          </button>

          {/* 3 · Bounties */}
          <button
            type="button"
            onClick={() => p.onSelectTab('kernels')}
            title="Pledged bounties & QPU shots escrowed on open kernels."
            className="group flex min-w-0 items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.03]"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#7E8494]">
                <Coins className="h-3 w-3 text-[#ff4d00]" />
                <span>3 · Bounties</span>
              </div>
              <div className="mt-0.5 font-mono text-[13.5px] font-semibold tabular-nums text-white">
                {usd(p.openBountyCents)}
              </div>
              <div className="truncate text-[11px] text-[#8E94A4]">
                {p.openBountyShotsK > 0 ? `+ ${p.openBountyShotsK}k QPU shots` : 'Escrowed on open'}
              </div>
            </div>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-white/20 transition-transform group-hover:translate-x-0.5 group-hover:text-[#ff4d00]" />
          </button>

          {/* 4 · Model */}
          <button
            type="button"
            onClick={p.onOpenKernelTests}
            title="Open solved kernel tests in Neural Engine."
            className="group flex min-w-0 items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.03]"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#7E8494]">
                <BrainCircuit className="h-3 w-3 text-[#ff4d00]" />
                <span>4 · Model</span>
              </div>
              <div className="mt-0.5 font-mono text-[13.5px] font-semibold tabular-nums text-white">
                {p.testTotal ? `${p.testPassed}/${p.testTotal} tests` : `Gen ${p.jepaGeneration}`}
              </div>
              <div className="truncate text-[11px] text-[#8E94A4]">
                {p.testTotal ? `Gen ${p.jepaGeneration} · kernel regression` : 'Run flywheel to train'}
              </div>
            </div>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-white/20 transition-transform group-hover:translate-x-0.5 group-hover:text-[#ff4d00]" />
          </button>
        </div>

        {/* Integrated SSE Telemetry & Counterfactual JEPA MPC Steer Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-[#0D0F15]/75 px-3.5 py-2 font-mono text-[11px] tabular-nums">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[#8E94A4]">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  sseLive ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]' : 'bg-amber-400'
                }`}
              />
              <span className={sseLive ? 'text-emerald-300' : 'text-amber-300'}>
                {sseLive ? `SSE live · #${sse.lastSeq}` : `SSE ${sse.connectionStatus}`}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Crypto{' '}
              <strong className={sse.cryptoReadiness.status === 'verified' ? 'text-white' : 'text-[#A5ACBC]'}>
                {sse.cryptoReadiness.ed25519KeyId ? `Ed25519` : 'local'}
              </strong>
              {sse.cryptoReadiness.groth16Ready ? ' + Groth16' : ''}
            </span>
            {p.envelope && (
              <>
                <span aria-hidden="true" className="hidden md:inline">·</span>
                <span className="hidden md:inline text-[#9BA1B0]">
                  eps={p.envelope.epsQ15} · resync={p.envelope.maxResyncTicks}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {preview ? (
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#ff4d00]/35 bg-[#ff4d00]/10 px-2.5 py-1 text-[11px] text-[#FFD8C7]">
                <span>
                  MPC H={preview.selectedHorizon} · eps→{preview.epsQ15} ({preview.energyDeltaPct >= 0 ? '-' : '+'}{Math.abs(preview.energyDeltaPct)}% E)
                </span>
                <button
                  type="button"
                  onClick={handleApplySteer}
                  className="inline-flex items-center gap-1 rounded bg-[#ff4d00] px-2 py-0.5 text-[10.5px] font-semibold text-white whitespace-nowrap hover:bg-[#ff621f]"
                >
                  <Check className="h-3 w-3" />
                  Apply
                </button>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="rounded px-1.5 py-0.5 text-[10.5px] text-[#A5ACBC] hover:text-white"
                >
                  Dismiss
                </button>
              </div>
            ) : (
              <>
                {prevApplied && p.onApplyEnvelope && (
                  <button
                    type="button"
                    onClick={handleRevertSteer}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#141720] px-2 text-[11px] text-[#C5CAD6] whitespace-nowrap hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Revert steer
                  </button>
                )}
                {p.onRunMpcSteer && (
                  <button
                    type="button"
                    disabled={steering}
                    onClick={handleSteer}
                    title="Ask backend JEPA 8x8 Q15 MPC planner for a counterfactual gate envelope recommendation"
                    className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#ff4d00]/40 bg-[#ff4d00]/12 px-2.5 text-[11px] font-medium text-[#FFD0BA] whitespace-nowrap transition-colors hover:border-[#ff4d00]/75 hover:bg-[#ff4d00]/22 hover:text-white disabled:opacity-50"
                  >
                    {steering ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3 text-[#ff6e30]" />}
                    <span>JEPA Steer</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
