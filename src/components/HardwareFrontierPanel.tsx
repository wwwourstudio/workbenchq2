import React, { useMemo, useState } from 'react';
import { Check, Code2, Sparkles, TrendingUp } from 'lucide-react';
import { profileCircuit, scoreCatalogForCircuit } from '../engine/quantumComputeInsights';
import { QpuVendorLogo } from './QpuVendorBrand';
import type { QpuCatalogSystem, QpuHardwareModality } from '../types/workbench';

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

const MODALITY_SHORT: Record<QpuHardwareModality, string> = {
  superconducting: 'Cryo',
  trapped_ion: 'Ion Trap',
  neutral_atom: 'Neutral Atom',
  photonic: 'Photonic',
  annealing: 'Annealing',
};

function fmtUsd(v: number): string {
  if (v >= 100) return `$${v.toFixed(0)}`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toFixed(3)}`;
}

/**
 * Generates a smooth monotone-style SVG cubic spline path across ordered (x, y) points.
 */
function buildSmoothCurvePath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const midX = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${midX} ${p0.y.toFixed(1)}, ${midX} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

/**
 * Compact, Equal-Height Cost × Fidelity Frontier Line Chart & Best-Value Ranking.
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

  const feasible = useMemo(() => scores.filter((s) => s.feasible), [scores]);
  const ranked = useMemo(
    () => [...feasible].sort((a, b) => b.goodShotsPerUsd - a.goodShotsPerUsd).slice(0, 5),
    [feasible],
  );
  const best = ranked[0];

  const eligibleTopSystems = useMemo(() => {
    const pickCount = Math.min(2, Math.max(1, maxMeshQpus));
    return [...feasible]
      .sort((a, b) => b.goodShotsPerUsd - a.goodShotsPerUsd)
      .map((s) => sysById.get(s.systemId))
      .filter((s): s is QpuCatalogSystem => Boolean(s && (allowRoadmapQpus || s.availability === 'available_now')))
      .slice(0, pickCount);
  }, [allowRoadmapQpus, feasible, maxMeshQpus, sysById]);

  // 2D Cost (X log-scale) vs Pass Fidelity (Y %) chart geometry
  const W = 520;
  const H = 228;
  const padL = 42;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const chart = useMemo(() => {
    if (feasible.length === 0) {
      return {
        points: [],
        frontierPts: [],
        frontierLinePath: '',
        frontierAreaPath: '',
        yLo: 85,
        yHi: 100,
        minCost: 1,
        maxCost: 10,
      };
    }

    const minCost = Math.max(1e-4, Math.min(...feasible.map((s) => s.costPerRunUsd)));
    const maxCost = Math.max(...feasible.map((s) => s.costPerRunUsd), minCost * 2);
    const minPassPct = Math.min(...feasible.map((s) => s.successProbability * 100));
    const yLo = Math.max(0, Math.floor(minPassPct / 5) * 5 - 2);
    const yHi = 100;

    const logMin = Math.log10(minCost);
    const logMax = Math.log10(maxCost);

    const points = feasible
      .map((score) => {
        const sys = sysById.get(score.systemId);
        if (!sys) return null;
        const tx =
          logMax > logMin
            ? (Math.log10(Math.max(score.costPerRunUsd, minCost)) - logMin) / (logMax - logMin)
            : 0.5;
        const passPct = score.successProbability * 100;
        const ty = Math.min(1, Math.max(0, (passPct - yLo) / Math.max(1, yHi - yLo)));
        return {
          score,
          sys,
          passPct,
          x: padL + tx * plotW,
          y: padT + (1 - ty) * plotH,
        };
      })
      .filter((pt): pt is NonNullable<typeof pt> => Boolean(pt));

    const frontierPts = points
      .filter((p) => p.score.onFrontier)
      .sort((a, b) => a.score.costPerRunUsd - b.score.costPerRunUsd);

    const frontierLinePath = buildSmoothCurvePath(frontierPts);
    const baseY = (padT + plotH).toFixed(1);
    const frontierAreaPath =
      frontierPts.length >= 2
        ? `${frontierLinePath} L ${frontierPts[frontierPts.length - 1].x.toFixed(1)} ${baseY} L ${frontierPts[0].x.toFixed(1)} ${baseY} Z`
        : '';

    return { points, frontierPts, frontierLinePath, frontierAreaPath, yLo, yHi, minCost, maxCost };
  }, [feasible, plotH, plotW, sysById]);

  const activePoint =
    (hoverId ? chart.points.find((p) => p.sys.id === hoverId) : null) ??
    chart.points.find((p) => selectedIds.includes(p.sys.id)) ??
    chart.frontierPts[0] ??
    chart.points[0] ??
    null;

  const yTicks = [chart.yLo, (chart.yLo + chart.yHi) / 2, chart.yHi];
  const xTickFracs = [0, 0.5, 1];
  const animKey = `${source?.id ?? 'src'}-${shots}`;

  return (
    <section
      aria-label="Cost and fidelity frontier"
      className="overflow-hidden rounded-xl border border-white/[0.09] bg-gradient-to-b from-[#151824] to-[#0F121A] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] sm:p-4"
    >
      {/* Compact Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <TrendingUp className="h-4 w-4 shrink-0 text-[#ff6e30]" />
          <h2 className="font-display text-[14.5px] font-semibold tracking-tight text-white">
            Cost &amp; Fidelity Frontier
          </h2>
          <span className="hidden font-mono text-[11px] tabular-nums text-[#7E869A] sm:inline">
            {profile.numQubits}Q · {profile.twoQubitGates} 2Q · {shots.toLocaleString('en-US')} shots
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={source?.id}
            onChange={(e) => setSourceId(e.target.value)}
            aria-label="Circuit to score"
            className="h-7 max-w-[185px] rounded-lg border border-white/[0.1] bg-[#090B11] px-2 text-[11.5px] text-[#E4E6EC] focus:border-[#ff4d00]/50 focus:outline-none"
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
            className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#090B11] p-0.5"
          >
            {SHOT_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={shots === n}
                onClick={() => setShots(n)}
                className={`h-6 rounded-md px-2 font-mono text-[10.5px] tabular-nums whitespace-nowrap transition-colors ${
                  shots === n
                    ? 'bg-white/[0.14] text-white font-semibold'
                    : 'text-[#8B91A2] hover:text-white'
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
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#ff4d00]/50 bg-[#ff4d00]/12 px-2.5 text-[11.5px] font-medium text-white whitespace-nowrap transition-colors hover:border-[#ff4d00] hover:bg-[#ff4d00]/22"
            >
              <Sparkles className="h-3 w-3 text-[#ff6e30]" />
              <span>Pick Top {eligibleTopSystems.length}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenCompiler}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#090B11] px-2 text-[11.5px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
          >
            <Code2 className="h-3 w-3 text-[#8B91A2]" />
            <span>Edit</span>
          </button>
        </div>
      </div>

      {/* Equal-Height 2-Column Split: Animated Frontier Line Chart + Compact Value Ranking */}
      <div className="mt-3 grid grid-cols-1 items-stretch gap-3 border-t border-white/[0.07] pt-3 lg:grid-cols-12">
        {/* Left Column: Sleek Animated Line & Area Chart */}
        <div className="flex flex-col justify-between rounded-xl border border-white/[0.07] bg-[#090B11]/90 p-3 lg:col-span-7">
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
            {activePoint ? (
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    selectedIds.includes(activePoint.sys.id) ? 'bg-[#ff4d00]' : 'bg-cyan-400'
                  }`}
                />
                <span className="truncate font-semibold text-white">{activePoint.sys.name}</span>
                <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-emerald-300">
                  {activePoint.passPct.toFixed(1)}% · {fmtUsd(activePoint.score.costPerRunUsd)}
                </span>
              </div>
            ) : (
              <span className="text-[#7E869A]">Fidelity vs Cost Frontier</span>
            )}
            <span className="shrink-0 font-mono text-[10px] text-[#6E7485]">
              {chart.frontierPts.length} Pareto nodes
            </span>
          </div>

          <div className="relative min-h-[200px] flex-1">
            {chart.points.length === 0 ? (
              <div className="flex h-full items-center justify-center font-mono text-xs text-[#7E869A]">
                No gate-based QPUs meet {profile.numQubits}Q requirement
              </div>
            ) : (
              <svg
                key={animKey}
                viewBox={`0 0 ${W} ${H}`}
                preserveAspectRatio="none"
                className="h-full w-full select-none overflow-visible"
                role="img"
                aria-label="Cost per run versus expected circuit fidelity line chart"
              >
                <defs>
                  <linearGradient id={`frontierArea-${animKey}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ff4d00" stopOpacity="0.26" />
                    <stop offset="65%" stopColor="#ff4d00" stopOpacity="0.06" />
                    <stop offset="100%" stopColor="#ff4d00" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id={`frontierStroke-${animKey}`} x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#ff9c6e" />
                    <stop offset="45%" stopColor="#ff4d00" />
                    <stop offset="100%" stopColor="#38bdf8" />
                  </linearGradient>
                </defs>

                {/* Horizontal Grid Lines & Y-Axis Pass % */}
                {yTicks.map((tickVal, idx) => {
                  const ty = (tickVal - chart.yLo) / Math.max(1, chart.yHi - chart.yLo);
                  const y = padT + (1 - ty) * plotH;
                  return (
                    <g key={idx}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={W - padR}
                        y2={y}
                        stroke="rgba(255,255,255,0.06)"
                        strokeDasharray={idx === 0 ? undefined : '3 3'}
                        strokeWidth="1"
                      />
                      <text
                        x={padL - 8}
                        y={y + 3}
                        textAnchor="end"
                        fill="#6F7689"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {Math.round(tickVal)}%
                      </text>
                    </g>
                  );
                })}

                {/* Bottom X-Axis Cost Markers */}
                {xTickFracs.map((f, idx) => {
                  const x = padL + f * plotW;
                  const logCost =
                    Math.log10(chart.minCost) +
                    f * (Math.log10(chart.maxCost) - Math.log10(chart.minCost));
                  const val = Math.pow(10, logCost);
                  return (
                    <text
                      key={idx}
                      x={x}
                      y={H - 6}
                      textAnchor={idx === 0 ? 'start' : idx === xTickFracs.length - 1 ? 'end' : 'middle'}
                      fill="#6F7689"
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {fmtUsd(val)}
                    </text>
                  );
                })}

                {/* Soft Animated Area Gradient under Pareto Curve */}
                {chart.frontierAreaPath && (
                  <path
                    d={chart.frontierAreaPath}
                    fill={`url(#frontierArea-${animKey})`}
                    className="wb-frontier-area"
                  />
                )}

                {/* Animated Smooth Pareto Frontier Curve */}
                {chart.frontierLinePath && (
                  <path
                    d={chart.frontierLinePath}
                    fill="none"
                    stroke={`url(#frontierStroke-${animKey})`}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    pathLength={1}
                    className="wb-frontier-line"
                  />
                )}

                {/* Active / Hovered Crosshair Guide */}
                {activePoint && (
                  <line
                    x1={activePoint.x}
                    y1={padT}
                    x2={activePoint.x}
                    y2={padT + plotH}
                    stroke="rgba(255,255,255,0.16)"
                    strokeDasharray="2 3"
                    strokeWidth="1"
                  />
                )}

                {/* Interactive Hardware Data Points */}
                {chart.points.map((pt) => {
                  const isSelected = selectedIds.includes(pt.sys.id);
                  const isHov = hoverId === pt.sys.id;
                  const isActive = activePoint?.sys.id === pt.sys.id;
                  const r = isHov ? 6 : isSelected ? 5.2 : pt.score.onFrontier ? 4.4 : 3.2;

                  return (
                    <g
                      key={pt.sys.id}
                      onMouseEnter={() => setHoverId(pt.sys.id)}
                      onMouseLeave={() => setHoverId(null)}
                      onClick={() => onToggleSystem(pt.sys)}
                      className="cursor-pointer"
                    >
                      <circle cx={pt.x} cy={pt.y} r={14} fill="transparent" />
                      {(isSelected || isActive) && (
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={r + 4.5}
                          fill="none"
                          stroke={isSelected ? 'rgba(255,77,0,0.45)' : 'rgba(56,189,248,0.4)'}
                          strokeWidth="1.4"
                        />
                      )}
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={r}
                        fill={
                          isSelected
                            ? '#ff4d00'
                            : pt.score.onFrontier
                              ? '#38bdf8'
                              : '#64748B'
                        }
                        stroke="#090B11"
                        strokeWidth="1.5"
                        className="transition-[r,fill] duration-150"
                      />
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        </div>

        {/* Right Column: Equal-Height Ranked Best Value List */}
        <div className="flex flex-col justify-between rounded-xl border border-white/[0.07] bg-[#090B11]/90 p-3 lg:col-span-5">
          <div className="mb-1.5 flex items-center justify-between px-1 text-[11px]">
            <span className="font-semibold text-white">Best Value</span>
            <span className="font-mono text-[10px] text-[#787F92]">good shots / $</span>
          </div>

          <div className="flex flex-1 flex-col justify-between divide-y divide-white/[0.05]">
            {ranked.map((s, idx) => {
              const sys = sysById.get(s.systemId);
              if (!sys) return null;
              const sel = selectedIds.includes(s.systemId);
              const hov = hoverId === s.systemId;
              const rel = best ? s.goodShotsPerUsd / best.goodShotsPerUsd : 0;
              return (
                <button
                  key={s.systemId}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onToggleSystem(sys)}
                  onMouseEnter={() => setHoverId(s.systemId)}
                  onMouseLeave={() => setHoverId(null)}
                  className={`group flex w-full flex-col justify-center rounded-lg px-2 py-1.5 text-left transition-colors duration-150 ${
                    sel
                      ? 'bg-[#ff4d00]/12'
                      : hov
                        ? 'bg-white/[0.05]'
                        : 'hover:bg-white/[0.035]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="w-3.5 shrink-0 font-mono text-[10px] tabular-nums text-[#6E7485]">
                        {idx + 1}
                      </span>
                      <QpuVendorLogo system={sys} size="xs" />
                      <span className="truncate text-[11.5px] font-semibold text-white">
                        {sys.name.replace(/\s*\([^)]*\)/, '')}
                      </span>
                      {sel && <Check className="h-3 w-3 shrink-0 text-[#ff6e30]" />}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-white">
                      {Math.round(s.goodShotsPerUsd).toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2.5 pl-5">
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                      <div
                        className={`h-full rounded-full transition-[width] duration-300 ${
                          sel ? 'bg-[#ff4d00]' : s.onFrontier ? 'bg-cyan-400' : 'bg-[#64748B]'
                        }`}
                        style={{ width: `${Math.max(5, rel * 100)}%` }}
                      />
                    </div>
                    <span className="shrink-0 font-mono text-[9.5px] tabular-nums text-[#838B9E]">
                      {MODALITY_SHORT[sys.hardwareModality]} · {(s.successProbability * 100).toFixed(1)}% · {fmtUsd(s.costPerRunUsd)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
