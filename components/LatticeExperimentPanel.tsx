import React, { useState } from 'react';
import { Check, FlaskConical, Loader2, Play } from 'lucide-react';
import {
  LATTICE_LEVERS,
  type LatticeArmMetrics,
  type LatticeExperimentResult,
  type LatticeLever,
} from '../engine/latticeExperiment';

interface LatticeExperimentPanelProps {
  onRunExperiment: (lever: LatticeLever, ticksPerArm: number) => Promise<LatticeExperimentResult>;
  onApplyLever: (lever: LatticeLever) => void;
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
export const LatticeExperimentPanel: React.FC<LatticeExperimentPanelProps> = ({ onRunExperiment, onApplyLever }) => {
  const [lever, setLever] = useState<LatticeLever>('tight_envelope');
  const [ticks, setTicks] = useState(20);
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<LatticeExperimentResult[]>([]);
  const [appliedAt, setAppliedAt] = useState<number | null>(null);
  const latest = history[0] ?? null;
  const leverMeta = LATTICE_LEVERS.find((l) => l.id === lever)!;

  const run = async () => {
    setRunning(true);
    try {
      const res = await onRunExperiment(lever, ticks);
      setHistory((prev) => [res, ...prev].slice(0, 5));
      setAppliedAt(null);
    } finally {
      setRunning(false);
    }
  };

  return (
    <section aria-label="Lattice experiment lab" className="rounded-xl border border-white/[0.08] bg-[#151820] p-4 sm:p-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-emphasis" />
            <h2 className="text-sm font-semibold text-white">Experiment Lab</h2>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#8B91A2]">
            Test a hypothesis on the live lattice. We run {ticks} ticks on your current settings, flip one
            lever, run {ticks} more, and compare. Your settings come back afterwards unless you apply the change.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Ticks per arm" className="inline-flex rounded-lg border border-white/[0.08] bg-[#101217] p-0.5 font-mono">
            {TICK_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={ticks === n}
                disabled={running}
                onClick={() => setTicks(n)}
                className={`rounded-md px-2 py-1 text-[11px] transition-colors ${
                  ticks === n ? 'bg-tint text-white' : 'text-[#8C919F] hover:text-white'
                }`}
              >
                {n}×2
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void run()}
            disabled={running}
            className="inline-flex items-center gap-1.5 rounded-lg bg-control px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent disabled:opacity-60"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {running ? `Running ${ticks * 2} ticks…` : 'Run A/B'}
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {LATTICE_LEVERS.map((l) => (
          <button
            key={l.id}
            type="button"
            aria-pressed={lever === l.id}
            disabled={running}
            onClick={() => setLever(l.id)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
              lever === l.id
                ? 'border-line-strong bg-tint text-white'
                : 'border-white/[0.08] bg-[#101217] text-[#9BA1B0] hover:border-white/25 hover:text-white'
            }`}
          >
            {l.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11.5px] italic text-[#8B91A2]">Hypothesis: {leverMeta.hypothesis}</p>

      {latest && (
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(220px,1fr)]">
          <div className="overflow-hidden rounded-lg border border-white/[0.06]">
            <table className="w-full font-mono text-[11px] tabular-nums">
              <thead className="bg-[#101217] text-[10px] uppercase tracking-wider text-[#787E8F]">
                <tr>
                  <th className="px-3 py-2 text-left font-normal">
                    {LATTICE_LEVERS.find((l) => l.id === latest.lever)?.label}
                  </th>
                  <th className="px-3 py-2 text-right font-normal">A · before</th>
                  <th className="px-3 py-2 text-right font-normal">B · after</th>
                  <th className="px-3 py-2 text-right font-normal">Δ</th>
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
                      <td className="px-3 py-1.5 font-sans text-xs text-[#B6BCCB]">{m.label}</td>
                      <td className="px-3 py-1.5 text-right text-[#9BA1B0]">{m.fmt(a)}</td>
                      <td className="px-3 py-1.5 text-right text-white">{m.fmt(b)}</td>
                      <td className={`px-3 py-1.5 text-right ${tone}`}>
                        {d >= 0 ? '+' : ''}
                        {m.key === 'savingsPct' ? `${d.toFixed(1)} pts` : m.fmt(d).replace(/^-/, '−')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col justify-between gap-3 rounded-lg border border-white/[0.06] bg-[#101217] p-3">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#787E8F]">Verdict</div>
              <p className="mt-1 text-sm leading-relaxed text-white">{verdict(latest)}</p>
              <p className="mt-1 font-mono text-[10.5px] text-[#6E7485]">
                {latest.ticksPerArm} ticks per arm · parity {latest.baseline.parityOk + latest.treatment.parityOk}/
                {latest.baseline.ticks + latest.treatment.ticks}
              </p>
            </div>
            <button
              type="button"
              disabled={appliedAt !== null || latest.lever === 'anomaly_spike'}
              onClick={() => {
                onApplyLever(latest.lever);
                setAppliedAt(Date.now());
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#151820] px-3 py-1.5 text-xs text-[#D6DAE6] transition-colors hover:border-accent/60 hover:text-white disabled:opacity-50"
            >
              {appliedAt !== null ? <Check className="h-3.5 w-3.5" /> : null}
              {latest.lever === 'anomaly_spike'
                ? 'Spikes are one-off, nothing to keep'
                : appliedAt !== null
                  ? 'Applied to live lattice'
                  : 'Keep this change'}
            </button>
          </div>
        </div>
      )}

      {history.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-2 font-mono text-[10.5px] text-[#8C919F]">
          <span className="uppercase tracking-wider text-[#787E8F]">Earlier</span>
          {history.slice(1).map((h) => {
            const d = h.treatment.savingsPct - h.baseline.savingsPct;
            return (
              <span key={h.finishedAt} className="rounded border border-white/[0.07] px-1.5 py-0.5">
                {LATTICE_LEVERS.find((l) => l.id === h.lever)?.label}: {d >= 0 ? '+' : ''}
                {d.toFixed(1)} pts
              </span>
            );
          })}
        </div>
      )}
    </section>
  );
};
