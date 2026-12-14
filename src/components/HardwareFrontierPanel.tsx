import React, { useMemo, useState } from 'react';
import { Check, Code2, Crosshair, Sparkles, TrendingUp } from 'lucide-react';
import { profileCircuit, scoreCatalogForCircuit } from '../engine/quantumComputeInsights';
import type { QpuCatalogSystem } from '../types/workbench';

export interface FrontierCircuitSource {
  id: string;
  label: string;
  qasm: string;
}

interface HardwareFrontierPanelProps {
  systems: QpuCatalogSystem[];
  selectedIds: string[];
  onToggleSystem: (sys: QpuCatalogSystem) => void;
  onSelectBestSystems?: (systems: QpuCatalogSystem[]) => void;
  sources: FrontierCircuitSource[];
  activeSourceId?: string;
  onChangeSourceId?: (sourceId: string) => void;
  shots?: number;
  onChangeShots?: (shots: number) => void;
  defaultShots: number;
  maxMeshQpus?: number;
  allowRoadmapQpus?: boolean;
  onOpenCompiler: () => void;
}

const SHOT_OPTIONS = [256, 1024, 4096, 16384];

const W = 520;
const H = 250;
const PAD = { l: 44, r: 14, t: 16, b: 30 };

function fmtUsd(v: number): string {
  if (v >= 100) return `$${v.toFixed(0)}`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toFixed(3)}`;
}

/**
 * Cost / fidelity frontier for the active circuit across every catalog QPU.
 * Click any scatter point or ranked row to toggle that processor in the mesh.
 */
export const HardwareFrontierPanel: React.FC<HardwareFrontierPanelProps> = ({
  systems,
  selectedIds,
  onToggleSystem,
  onSelectBestSystems,
  sources,
  activeSourceId,
  onChangeSourceId,
  shots: controlledShots,
  onChangeShots,
  defaultShots,
  maxMeshQpus = 2,
  allowRoadmapQpus = false,
  onOpenCompiler,
}) => {
  const [uncontrolledSourceId, setUncontrolledSourceId] = useState<string>(sources[0]?.id ?? '');
  const [uncontrolledShots, setUncontrolledShots] = useState<number>(
    SHOT_OPTIONS.includes(defaultShots) ? defaultShots : 1024,
  );
  const [hoverId, setHoverId] = useState<string | null>(null);

  const sourceId = activeSourceId ?? uncontrolledSourceId;
  const setSourceId = (id: string) => {
    setUncontrolledSourceId(id);
    onChangeSourceId?.(id);
  };

  const shots = controlledShots ?? uncontrolledShots;
  const setShots = (n: number) => {
    setUncontrolledShots(n);
    onChangeShots?.(n);
  };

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

  const eligibleTopSystems = useMemo(() => {
    const pickCount = Math.min(2, Math.max(1, maxMeshQpus));
    return [...feasible]
      .sort((a, b) => b.goodShotsPerUsd - a.goodShotsPerUsd)
      .map((s) => sysById.get(s.systemId))
      .filter((s): s is QpuCatalogSystem => Boolean(s && (allowRoadmapQpus || s.availability === 'available_now')))
      .slice(0, pickCount);
  }, [allowRoadmapQpus, feasible, maxMeshQpus, sysById]);

  const xTicks: number[] = [];
  for (let e = Math.floor(Math.log10(minCost)); e <= Math.ceil(Math.log10(maxCost)); e++) {
    const v = Math.pow(10, e);
    if (v >= minCost * 0.999 && v <= maxCost * 1.001) xTicks.push(v);
  }
  const yTicks = [yLo, yLo + (1 - yLo) / 2, 1];

  return (
    <section
      aria-label="Cost and fidelity frontier"
      className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <TrendingUp className="h-4 w-4 text-emphasis" />
            <h2 className="font-display text-base font-semibold text-white">
              Circuit Cost &amp; Fidelity Frontier
            </h2>
            <span className="font-mono text-[11px] tabular-nums text-[#7C8293]">
              {profile.numQubits}Q · {profile.twoQubitGates} 2Q · {profile.oneQubitGates} 1Q · depth {profile.depth} · {shots.toLocaleString('en-US')} shots
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#949AA8]">
            Projects error-free shot probability against cost per run for your active circuit. Dashed processors sit on the Pareto frontier—click any point or row to add or remove it from your mesh.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={source?.id}
            onChange={(e) => setSourceId(e.target.value)}
            aria-label="Circuit to score"
            className="min-h-[34px] max-w-[240px] rounded-lg border border-white/[0.1] bg-[#0D1017] px-2.5 text-xs text-[#D6DAE6] focus:border-accent focus:outline-none"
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
            className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D1017] p-0.5"
          >
            {SHOT_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={shots === n}
                onClick={() => setShots(n)}
                className={`min-h-[28px] rounded-md px-2 font-mono text-[11px] tabular-nums whitespace-nowrap transition-colors ${
                  shots === n ? 'bg-tint text-white' : 'text-[#8B91A2] hover:text-white'
                }`}
              >
                {n >= 1000 ? `${n / 1024}k` : n}
              </button>
            ))}
          </div>

          {onSelectBestSystems && eligibleTopSystems.length > 0 && (
            <button
              type="button"
              onClick={() => onSelectBestSystems(eligibleTopSystems)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-line-strong bg-tint px-3 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-control"
            >
              <Sparkles className="h-3.5 w-3.5 text-emphasis" />
              <span>Pick Top {eligibleTopSystems.length} Value</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenCompiler}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0D1017] px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
          >
            <Code2 className="h-3.5 w-3.5 text-emphasis" />
            <span>Edit in Compiler</span>
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-5 border-t border-white/[0.07] pt-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="relative rounded-lg border border-white/[0.06] bg-[#0D1017] p-2.5">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full"
            role="img"
            aria-label="Scatter of QPUs by cost and success probability"
          >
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
            <text x={W - PAD.r} y={H - 4} textAnchor="end" className="fill-[#7C8293] font-mono text-[9px]">
              cost per run (log) →
            </text>
            <text x={PAD.l} y={PAD.t - 5} className="fill-[#7C8293] font-mono text-[9px]">
              ↑ error-free shot
            </text>
            {frontier.length > 1 && (
              <polyline
                points={frontier.map((s) => `${xOf(s.costPerRunUsd)},${yOf(s.successProbability)}`).join(' ')}
                fill="none"
                stroke="var(--color-accent-muted)"
                strokeWidth={1.35}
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
                  {sel && <circle cx={cx} cy={cy} r={8.5} fill="none" stroke="var(--color-accent)" strokeWidth={1.35} />}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={hov ? 5.5 : 4.5}
                    fill={sel ? 'var(--color-accent)' : s.onFrontier ? '#D2D4DA' : 'transparent'}
                    stroke={hov ? 'var(--color-accent)' : s.onFrontier ? '#D2D4DA' : '#6E7485'}
                    strokeWidth={1.5}
                  />
                </g>
              );
            })}
          </svg>
          {hovered && hoveredSys && (
            <div className="pointer-events-none absolute bottom-11 right-4 rounded-lg border border-white/[0.12] bg-[#0B0D13]/95 px-2.5 py-2 font-mono text-[10.5px] tabular-nums text-[#B6BCCB] shadow-lg">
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
            <div className="px-1 pt-1 font-mono text-[10.5px] text-[#6E7485]">
              {scores.length - feasible.length} QPU{scores.length - feasible.length === 1 ? '' : 's'} omitted (annealers or fewer than {profile.numQubits}Q).
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between space-y-2.5">
          <div className="flex items-center justify-between text-xs text-[#949AA8]">
            <span className="font-medium text-[#D6DAE6]">Best value for this circuit</span>
            <span className="font-mono text-[11px] text-[#7C8293]">good shots / $</span>
          </div>

          <div className="divide-y divide-white/[0.06] border-y border-white/[0.06]">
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
                  className={`w-full px-2 py-2.5 text-left transition-colors ${
                    sel ? 'bg-tint/60' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="w-4 font-mono text-[11px] tabular-nums text-[#6E7485]">{idx + 1}.</span>
                      <span className="truncate text-xs font-semibold text-white">{sys.name}</span>
                      {sel && <Check className="h-3.5 w-3.5 shrink-0 text-emphasis" />}
                      {s.onFrontier && (
                        <span title="On the cost/fidelity frontier">
                          <Crosshair className="h-3 w-3 shrink-0 text-[#8B91A2]" />
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 font-mono text-[11.5px] font-semibold tabular-nums text-[#E4E6EC]">
                      {Math.round(s.goodShotsPerUsd).toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-3">
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                      <div className="h-full bg-accent-muted" style={{ width: `${Math.max(4, rel * 100)}%` }} />
                    </div>
                    <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[#8B91A2]">
                      {(s.successProbability * 100).toFixed(1)}% · {fmtUsd(s.costPerRunUsd)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] leading-relaxed text-[#7C8293]">
            Estimated using 2Q success (1 − e₂), 1Q (1 − e₂/10), and readout (1 − e₂/2). Useful for comparing processors on the same circuit.
          </p>
        </div>
      </div>
    </section>
  );
};
