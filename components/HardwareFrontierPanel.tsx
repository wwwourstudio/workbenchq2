import React, { useMemo, useState } from 'react';
import { Check, Code2, Crosshair, TrendingUp } from 'lucide-react';
import { profileCircuit, scoreCatalogForCircuit } from '../engine/quantumComputeInsights';
import type { QpuCatalogSystem } from '../types/workbench';

interface CircuitSource {
  id: string;
  label: string;
  qasm: string;
}

interface HardwareFrontierPanelProps {
  systems: QpuCatalogSystem[];
  selectedIds: string[];
  onToggleSystem: (sys: QpuCatalogSystem) => void;
  sources: CircuitSource[];
  defaultShots: number;
  onOpenCompiler: () => void;
}

const SHOT_OPTIONS = [256, 1024, 4096, 16384];

const W = 520;
const H = 260;
const PAD = { l: 44, r: 14, t: 14, b: 30 };

function fmtUsd(v: number): string {
  if (v >= 100) return `$${v.toFixed(0)}`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toFixed(3)}`;
}

/**
 * Cost / fidelity frontier for the current circuit across every catalog QPU.
 * Click a point (or a row) to add or remove that QPU from the mesh selection.
 */
export const HardwareFrontierPanel: React.FC<HardwareFrontierPanelProps> = ({
  systems,
  selectedIds,
  onToggleSystem,
  sources,
  defaultShots,
  onOpenCompiler,
}) => {
  const [sourceId, setSourceId] = useState<string>(sources[0]?.id ?? '');
  const [shots, setShots] = useState<number>(
    SHOT_OPTIONS.includes(defaultShots) ? defaultShots : 1024,
  );
  const [hoverId, setHoverId] = useState<string | null>(null);

  const source = sources.find((s) => s.id === sourceId) ?? sources[0];
  const profile = useMemo(() => profileCircuit(source?.qasm ?? ''), [source?.qasm]);
  const scores = useMemo(
    () => scoreCatalogForCircuit(profile, shots, systems),
    [profile, shots, systems],
  );
  const sysById = useMemo(() => new Map(systems.map((s) => [s.id, s])), [systems]);

  const feasible = scores.filter((s) => s.feasible);
  const minCost = Math.max(1e-4, Math.min(...feasible.map((s) => s.costPerRunUsd), 1));
  const maxCost = Math.max(...feasible.map((s) => s.costPerRunUsd), minCost * 10);
  const minP = Math.min(...feasible.map((s) => s.successProbability), 0.9);
  const yLo = Math.max(0, Math.floor(minP * 20) / 20 - 0.05);

  const xOf = (cost: number) => {
    const a = Math.log10(minCost);
    const b = Math.log10(maxCost);
    const t = b > a ? (Math.log10(Math.max(cost, minCost)) - a) / (b - a) : 0.5;
    return PAD.l + t * (W - PAD.l - PAD.r);
  };
  const yOf = (p: number) => PAD.t + (1 - (p - yLo) / Math.max(1e-6, 1 - yLo)) * (H - PAD.t - PAD.b);

  const frontier = feasible
    .filter((s) => s.onFrontier)
    .sort((a, b) => a.costPerRunUsd - b.costPerRunUsd);
  const ranked = [...feasible].sort((a, b) => b.goodShotsPerUsd - a.goodShotsPerUsd).slice(0, 5);
  const best = ranked[0];
  const hovered = hoverId ? scores.find((s) => s.systemId === hoverId) : null;
  const hoveredSys = hovered ? sysById.get(hovered.systemId) : null;

  const xTicks: number[] = [];
  for (let e = Math.floor(Math.log10(minCost)); e <= Math.ceil(Math.log10(maxCost)); e++) {
    const v = Math.pow(10, e);
    if (v >= minCost * 0.999 && v <= maxCost * 1.001) xTicks.push(v);
  }
  const yTicks = [yLo, yLo + (1 - yLo) / 2, 1];

  return (
    <section
      aria-label="Cost and fidelity frontier"
      className="wb-studio-panel rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emphasis" />
            <h2 className="text-sm font-semibold text-white">Cost vs. fidelity frontier</h2>
          </div>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-[#8B91A2]">
            Every QPU scored on your actual circuit: chance a shot runs error-free against cost per
            run. Points on the line are the best trade-offs. Click a point to add it to your mesh.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={source?.id}
            onChange={(e) => setSourceId(e.target.value)}
            aria-label="Circuit to score"
            className="min-h-[32px] max-w-[260px] rounded-lg border border-white/[0.1] bg-[#111319] px-2 text-xs text-[#D6DAE6] focus:border-accent focus:outline-none"
          >
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <div
            role="group"
            aria-label="Shots per run"
            className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#111319] p-0.5"
          >
            {SHOT_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={shots === n}
                onClick={() => setShots(n)}
                className={`min-h-[26px] rounded-md px-2 font-mono text-[11px] transition-colors ${
                  shots === n ? 'bg-tint text-white' : 'text-[#8B91A2] hover:text-white'
                }`}
              >
                {n >= 1000 ? `${n / 1024}k` : n}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onOpenCompiler}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#111319] px-2.5 text-xs text-[#9BA1B0] transition-colors hover:border-accent/60 hover:text-white"
          >
            <Code2 className="h-3.5 w-3.5" />
            Edit circuit
          </button>
        </div>
      </div>

      <div className="mt-2 font-mono text-[10.5px] tabular-nums text-[#7C8293]">
        {profile.numQubits}Q · {profile.twoQubitGates} two-qubit · {profile.oneQubitGates} single-qubit ·
        depth {profile.depth} · {shots.toLocaleString('en-US')} shots
      </div>

      <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="relative rounded-lg border border-white/[0.06] bg-[#111319] p-2">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Scatter of QPUs by cost and success probability">
            {yTicks.map((v) => (
              <g key={`y-${v}`}>
                <line x1={PAD.l} x2={W - PAD.r} y1={yOf(v)} y2={yOf(v)} stroke="rgba(255,255,255,0.06)" />
                <text x={PAD.l - 6} y={yOf(v) + 3} textAnchor="end" className="fill-[#6E7485] font-mono text-[9px]">
                  {(v * 100).toFixed(0)}%
                </text>
              </g>
            ))}
            {xTicks.map((v) => (
              <g key={`x-${v}`}>
                <line x1={xOf(v)} x2={xOf(v)} y1={PAD.t} y2={H - PAD.b} stroke="rgba(255,255,255,0.04)" />
                <text x={xOf(v)} y={H - PAD.b + 14} textAnchor="middle" className="fill-[#6E7485] font-mono text-[9px]">
                  {fmtUsd(v)}
                </text>
              </g>
            ))}
            <text x={W - PAD.r} y={H - 4} textAnchor="end" className="fill-[#6E7485] font-mono text-[9px]">
              cost per run (log) →
            </text>
            <text x={PAD.l} y={PAD.t - 4} className="fill-[#6E7485] font-mono text-[9px]">
              ↑ error-free shot
            </text>
            {frontier.length > 1 && (
              <polyline
                points={frontier.map((s) => `${xOf(s.costPerRunUsd)},${yOf(s.successProbability)}`).join(' ')}
                fill="none"
                stroke="var(--color-accent-muted)"
                strokeWidth={1.25}
                strokeDasharray="4 3"
              />
            )}
            {feasible.map((s) => {
              const sel = selectedIds.includes(s.systemId);
              const hov = hoverId === s.systemId;
              const cx = xOf(s.costPerRunUsd);
              const cy = yOf(s.successProbability);
              return (
                <g
                  key={s.systemId}
                  role="button"
                  tabIndex={0}
                  aria-label={`${sysById.get(s.systemId)?.name ?? s.systemId}: ${(s.successProbability * 100).toFixed(1)}% at ${fmtUsd(s.costPerRunUsd)} per run`}
                  aria-pressed={sel}
                  className="cursor-pointer outline-none"
                  onMouseEnter={() => setHoverId(s.systemId)}
                  onMouseLeave={() => setHoverId(null)}
                  onFocus={() => setHoverId(s.systemId)}
                  onBlur={() => setHoverId(null)}
                  onClick={() => {
                    const sys = sysById.get(s.systemId);
                    if (sys) onToggleSystem(sys);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      const sys = sysById.get(s.systemId);
                      if (sys) onToggleSystem(sys);
                    }
                  }}
                >
                  <circle cx={cx} cy={cy} r={12} fill="transparent" />
                  {sel && <circle cx={cx} cy={cy} r={8.5} fill="none" stroke="#D2D4DA" strokeWidth={1.25} />}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={hov ? 5.5 : 4.5}
                    fill={s.onFrontier ? '#D2D4DA' : 'transparent'}
                    stroke={hov ? 'var(--color-accent)' : s.onFrontier ? '#D2D4DA' : '#6E7485'}
                    strokeWidth={1.5}
                  />
                </g>
              );
            })}
          </svg>
          {hovered && hoveredSys && (
            <div className="pointer-events-none absolute bottom-12 right-4 rounded-lg border border-white/[0.1] bg-[#0F1117]/95 px-2.5 py-2 font-mono text-[10.5px] tabular-nums text-[#B6BCCB] shadow-lg">
              <div className="mb-0.5 font-sans text-xs font-semibold text-white">{hoveredSys.name}</div>
              <div>{(hovered.successProbability * 100).toFixed(2)}% error-free shot</div>
              <div>{fmtUsd(hovered.costPerRunUsd)} / run · {hoveredSys.twoQubitErrorPct}% 2Q err</div>
              <div>{Math.round(hovered.goodShotsPerUsd).toLocaleString('en-US')} good shots / $</div>
              <div className="mt-0.5 text-[#7C8293]">
                {selectedIds.includes(hovered.systemId) ? 'Click to remove from mesh' : 'Click to add to mesh'}
              </div>
            </div>
          )}
          {scores.length > feasible.length && (
            <div className="px-1 pt-1 font-mono text-[10px] text-[#6E7485]">
              {scores.length - feasible.length} QPU{scores.length - feasible.length === 1 ? '' : 's'} hidden: annealers or too few qubits for this circuit
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[#787E8F]">
            <span>Best value for this circuit</span>
            <span>good shots / $</span>
          </div>
          {ranked.map((s, idx) => {
            const sys = sysById.get(s.systemId);
            if (!sys) return null;
            const sel = selectedIds.includes(s.systemId);
            const rel = best ? s.goodShotsPerUsd / best.goodShotsPerUsd : 0;
            return (
              <button
                key={s.systemId}
                type="button"
                aria-pressed={sel}
                onClick={() => onToggleSystem(sys)}
                onMouseEnter={() => setHoverId(s.systemId)}
                onMouseLeave={() => setHoverId(null)}
                className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                  sel
                    ? 'border-line-strong bg-tint'
                    : 'border-white/[0.07] bg-[#111319] hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="font-mono text-[10.5px] text-[#6E7485]">{idx + 1}</span>
                    <span className="truncate text-xs font-semibold text-white">{sys.name}</span>
                    {sel && <Check className="h-3 w-3 shrink-0 text-emphasis" />}
                    {s.onFrontier && (
                      <span title="On the cost/fidelity frontier">
                        <Crosshair className="h-3 w-3 shrink-0 text-[#8B91A2]" />
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#D6DAE6]">
                    {Math.round(s.goodShotsPerUsd).toLocaleString('en-US')}
                  </span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                  <div className="h-full bg-accent-muted" style={{ width: `${Math.max(4, rel * 100)}%` }} />
                </div>
                <div className="mt-1 flex justify-between font-mono text-[10px] tabular-nums text-[#7C8293]">
                  <span>{(s.successProbability * 100).toFixed(1)}% error-free</span>
                  <span>{fmtUsd(s.costPerRunUsd)} / run</span>
                </div>
              </button>
            );
          })}
          <p className="pt-1 text-[10.5px] leading-relaxed text-[#6E7485]">
            Model: each 2Q gate succeeds with 1 − e₂, 1Q gates with 1 − e₂/10, readout with 1 − e₂/2.
            Good for ranking hardware, not an absolute prediction.
          </p>
        </div>
      </div>
    </section>
  );
};
