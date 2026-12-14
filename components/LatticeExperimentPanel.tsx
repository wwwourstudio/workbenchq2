import React, { useState } from 'react';
import { Check, FlaskConical, Loader2, MessageSquare, Play } from 'lucide-react';
import {
  LATTICE_LEVERS,
  type LatticeArmMetrics,
  type LatticeExperimentResult,
  type LatticeLever,
} from '../engine/latticeExperiment';

interface LatticeExperimentPanelProps {
  onRunExperiment: (lever: LatticeLever, ticksPerArm: number) => Promise<LatticeExperimentResult>;
  onApplyLever: (lever: LatticeLever) => void;
  onShareVerdictToChat?: (result: LatticeExperimentResult, verdictSummary: string) => void;
}

const TICK_OPTIONS = [10, 20, 40];

const METRICS: Array<{
  key: keyof LatticeArmMetrics;
  label: string;
  higherIsBetter: boolean;
  fmt: (v: number) => string;
}> = [
  { key: 'savingsPct', label: 'QPU compute saved', higherIsBetter: true, fmt: (v) => `${v.toFixed(1)}%` },
  { key: 'divergentTiles', label: 'Divergent tiles / tick', higherIsBetter: false, fmt: (v) => v.toFixed(1) },
  { key: 'rollbacks', label: 'Rollbacks / tick', higherIsBetter: false, fmt: (v) => v.toFixed(2) },
  { key: 'rmseQ15', label: 'RMSE (Q15)', higherIsBetter: false, fmt: (v) => v.toFixed(1) },
  { key: 'executionUs', label: 'Tick latency', higherIsBetter: false, fmt: (v) => `${v.toFixed(0)} µs` },
];

function verdict(res: LatticeExperimentResult): string {
  const b = res.baseline;
  const t = res.treatment;
  const savings = t.savingsPct - b.savingsPct;
  const rmse = b.rmseQ15 > 0 ? (t.rmseQ15 - b.rmseQ15) / b.rmseQ15 : 0;
  const parts: string[] = [];
  if (Math.abs(savings) >= 0.5) parts.push(`${savings > 0 ? 'saves' : 'costs'} ${Math.abs(savings).toFixed(1)} pts of QPU compute`);
  if (Math.abs(rmse) >= 0.05) parts.push(`${rmse < 0 ? 'cuts' : 'raises'} error by ${Math.abs(rmse * 100).toFixed(0)}%`);
  if (parts.length === 0) return 'No meaningful difference over this window. Try more ticks.';
  const good = savings >= 0 && rmse <= 0.05;
  return `${good ? 'Worth keeping: it' : 'Trade-off: it'} ${parts.join(' and ')}.`;
}

/**
 * A/B experiment lab for the 4D lattice. Runs the live stream for N ticks on current settings,
 * flips one lever, runs N more, and compares. Settings are restored unless the user applies them.
 */
export const LatticeExperimentPanel: React.FC<LatticeExperimentPanelProps> = ({
  onRunExperiment,
  onApplyLever,
  onShareVerdictToChat,
}) => {
  const [lever, setLever] = useState<LatticeLever>('tight_envelope');
  const [ticks, setTicks] = useState(20);
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<LatticeExperimentResult[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [appliedAt, setAppliedAt] = useState<number | null>(null);
  const latest = history[selectedIdx] ?? history[0] ?? null;
  const leverMeta = LATTICE_LEVERS.find((l) => l.id === lever)!;

  const run = async () => {
    setRunning(true);
    try {
      const res = await onRunExperiment(lever, ticks);
      setHistory((prev) => [res, ...prev].slice(0, 5));
      setSelectedIdx(0);
      setAppliedAt(null);
    } finally {
      setRunning(false);
    }
  };

  return (
    <section
      id="lattice-experiment-lab"
      aria-label="Lattice experiment lab"
      className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-emphasis" />
            <h2 className="font-display text-sm font-semibold text-white">Experiment lab</h2>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#8B91A2]">
            Test a hypothesis on the live lattice. Runs {ticks} ticks on current settings, flips one
            lever, runs {ticks} more, and restores baseline unless applied.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Ticks per arm"
            className="inline-flex rounded-lg border border-white/[0.08] bg-[#0F1117] p-0.5 font-mono"
          >
            {TICK_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={ticks === n}
                disabled={running}
                onClick={() => setTicks(n)}
                className={`rounded-md px-2.5 py-1 text-[11px] whitespace-nowrap transition-colors ${
                  ticks === n ? 'bg-tint text-white' : 'text-[#8C919F] hover:text-white'
                }`}
              >
                {n}×2 ticks
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void run()}
            disabled={running}
            className="inline-flex h-[32px] items-center gap-1.5 rounded-lg bg-control px-3.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-accent disabled:opacity-60"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {running ? `Running ${ticks * 2} ticks…` : 'Run A/B test'}
          </button>
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap gap-1.5">
        {LATTICE_LEVERS.map((l) => (
          <button
            key={l.id}
            type="button"
            aria-pressed={lever === l.id}
            disabled={running}
            onClick={() => setLever(l.id)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs whitespace-nowrap transition-colors ${
              lever === l.id
                ? 'border-line-strong bg-tint text-white'
                : 'border-white/[0.08] bg-[#0F1117] text-[#9BA1B0] hover:border-white/25 hover:text-white'
            }`}
          >
            {l.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-[#8B91A2]">
        <span className="font-medium text-[#C8CCD8]">Hypothesis:</span> {leverMeta.hypothesis}
      </p>

      {latest && (
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(240px,1fr)]">
          <div className="overflow-hidden rounded-lg border border-white/[0.07] bg-[#0F1117]">
            <table className="w-full font-mono text-[11.5px] tabular-nums">
              <thead className="border-b border-white/[0.06] bg-[#10131B] text-[11px] text-[#8B91A2]">
                <tr>
                  <th className="px-3 py-2 text-left font-sans font-medium">
                    {LATTICE_LEVERS.find((l) => l.id === latest.lever)?.label}
                  </th>
                  <th className="px-3 py-2 text-right font-sans font-medium">Baseline (A)</th>
                  <th className="px-3 py-2 text-right font-sans font-medium">Treatment (B)</th>
                  <th className="px-3 py-2 text-right font-sans font-medium">Delta</th>
                </tr>
              </thead>
              <tbody>
                {METRICS.map((m) => {
                  const a = latest.baseline[m.key];
                  const b = latest.treatment[m.key];
                  const d = b - a;
                  const rel = Math.abs(a) > 1e-9 ? Math.abs(d / a) : Math.abs(d);
                  const better = m.higherIsBetter ? d > 0 : d < 0;
                  const tone = rel < 0.02 ? 'text-[#8C919F]' : better ? 'text-emerald-300' : 'text-rose-300';
                  return (
                    <tr key={m.key} className="border-t border-white/[0.05]">
                      <td className="px-3 py-2 font-sans text-xs text-[#C8CCD8]">{m.label}</td>
                      <td className="px-3 py-2 text-right text-[#9BA1B0]">{m.fmt(a)}</td>
                      <td className="px-3 py-2 text-right font-medium text-white">{m.fmt(b)}</td>
                      <td className={`px-3 py-2 text-right ${tone}`}>
                        {d >= 0 ? '+' : ''}
                        {m.key === 'savingsPct' ? `${d.toFixed(1)} pts` : m.fmt(d).replace(/^-/, '−')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#0F1117] p-3.5">
            <div>
              <div className="text-xs font-medium text-[#8B91A2]">Experiment verdict</div>
              <p className="mt-1.5 text-sm leading-relaxed text-white">{verdict(latest)}</p>
              <p className="mt-1.5 font-mono text-[11px] tabular-nums text-[#7E8494]">
                {latest.ticksPerArm} ticks per arm · parity{' '}
                {latest.baseline.parityOk + latest.treatment.parityOk}/
                {latest.baseline.ticks + latest.treatment.ticks}
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={appliedAt !== null || latest.lever === 'anomaly_spike'}
                onClick={() => {
                  onApplyLever(latest.lever);
                  setAppliedAt(Date.now());
                }}
                className="inline-flex h-[34px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#13161E] px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-accent/60 hover:text-white disabled:opacity-50"
              >
                {appliedAt !== null ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : null}
                {latest.lever === 'anomaly_spike'
                  ? 'Spikes are one-off (nothing to keep)'
                  : appliedAt !== null
                    ? 'Applied to live lattice'
                    : 'Keep this change'}
              </button>
              {onShareVerdictToChat && (
                <button
                  type="button"
                  onClick={() => onShareVerdictToChat(latest, verdict(latest))}
                  className="inline-flex h-[32px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-transparent px-3 text-xs font-medium text-[#9BA1B0] whitespace-nowrap transition-colors hover:border-white/20 hover:text-white"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Discuss verdict in Chat
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {history.length > 1 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/[0.06] pt-2.5 text-xs text-[#8C919F]">
          <span className="font-medium text-[#7E8494]">Previous runs</span>
          {history.slice(1).map((h, i) => {
            const idx = i + 1;
            const d = h.treatment.savingsPct - h.baseline.savingsPct;
            const label = LATTICE_LEVERS.find((l) => l.id === h.lever)?.label ?? h.lever;
            return (
              <React.Fragment key={h.finishedAt}>
                {i > 0 && <span aria-hidden="true" className="text-white/20">·</span>}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedIdx(idx);
                    setAppliedAt(null);
                  }}
                  className={`font-mono text-[11px] tabular-nums transition-colors hover:text-white ${
                    selectedIdx === idx ? 'text-white underline underline-offset-4' : 'text-[#9BA1B0]'
                  }`}
                >
                  {label} ({d >= 0 ? '+' : ''}
                  {d.toFixed(1)} pts)
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </section>
  );
};
