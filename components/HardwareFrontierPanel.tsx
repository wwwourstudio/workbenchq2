import React, { useMemo, useState } from 'react';
import { Check, Code2, Crosshair, Sparkles, TrendingUp } from 'lucide-react';
import { profileCircuit, scoreCatalogForCircuit } from '../engine/quantumComputeInsights';
import { HardwareFrontier3D } from './HardwareFrontier3D';
import { MobileVisualizerFrame } from './mobile/MobilePrimitives';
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

function fmtUsd(v: number): string {
  if (v >= 100) return `$${v.toFixed(0)}`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toFixed(3)}`;
}

/**
 * 3D Cost × Fidelity × Scale Pareto frontier for the active circuit across catalog QPUs.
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
    () => [...feasible].sort((a, b) => b.goodShotsPerUsd - a.goodShotsPerUsd).slice(0, 6),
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

  return (
    <section
      aria-label="3D Cost and fidelity frontier"
      className="rounded-2xl border border-white/[0.09] bg-[#11141C] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] sm:p-5"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <TrendingUp className="h-4 w-4 shrink-0 text-cyan-300" />
          <h2 className="font-display text-sm font-semibold text-white sm:text-[15px]">
            3D Cost &amp; Fidelity Frontier
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-[#7C8293]">
            {profile.numQubits}Q · {profile.twoQubitGates} 2Q · depth {profile.depth} · {shots.toLocaleString('en-US')} shots
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={source?.id}
            onChange={(e) => setSourceId(e.target.value)}
            aria-label="Circuit to score"
            className="h-8 max-w-[210px] rounded-lg border border-white/[0.1] bg-[#090B11] px-2.5 text-xs text-[#D6DAE6] focus:border-white/30 focus:outline-none"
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
                className={`h-[26px] rounded-md px-2 font-mono text-[11px] tabular-nums whitespace-nowrap transition-colors ${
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
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.14] bg-white/[0.06] px-2.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:border-[#ff4d00]/60 hover:bg-[#ff4d00]/15"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#ff6e30]" />
              <span>Pick Top {eligibleTopSystems.length}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenCompiler}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#090B11] px-2.5 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
          >
            <Code2 className="h-3.5 w-3.5 text-[#8B91A2]" />
            <span>Edit Circuit</span>
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-1.5">
          <MobileVisualizerFrame
            title="3D Cost & Fidelity Frontier"
            subtitle={`${profile.numQubits}Q · ${shots.toLocaleString('en-US')} shots · Tap beacons`}
            previewHeightClass="h-[240px]"
            className="rounded-xl"
          >
            <HardwareFrontier3D
              feasible={feasible}
              sysById={sysById}
              selectedIds={selectedIds}
              hoveredId={hoverId}
              onHoverId={setHoverId}
              onToggleSystem={onToggleSystem}
            />
          </MobileVisualizerFrame>
          {scores.length > feasible.length && (
            <div className="px-1 font-mono text-[10px] text-[#6E7485]">
              {scores.length - feasible.length} omitted (annealer or &lt;{profile.numQubits}Q)
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between">
          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-[#E4E6EC]">Best Value for Circuit</span>
              <span className="font-mono text-[10.5px] text-[#7C8293]">good shots / $</span>
            </div>

            <div className="divide-y divide-white/[0.06] border-y border-white/[0.06]">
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
                    className={`w-full px-2.5 py-2 text-left transition-colors ${
                      sel
                        ? 'bg-[#ff4d00]/10'
                        : hov
                          ? 'bg-white/[0.04]'
                          : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="w-4 font-mono text-[10.5px] tabular-nums text-[#6E7485]">
                          {idx + 1}.
                        </span>
                        <span className="truncate text-xs font-semibold text-white">{sys.name}</span>
                        {sel && <Check className="h-3.5 w-3.5 shrink-0 text-[#ff6e30]" />}
                        {s.onFrontier && (
                          <span title="On Pareto frontier">
                            <Crosshair className="h-3 w-3 shrink-0 text-cyan-300/80" />
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-white">
                        {Math.round(s.goodShotsPerUsd).toLocaleString('en-US')}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-3">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                        <div
                          className={`h-full rounded-full ${sel ? 'bg-[#ff4d00]' : 'bg-cyan-400/80'}`}
                          style={{ width: `${Math.max(4, rel * 100)}%` }}
                        />
                      </div>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-[#8B91A2]">
                        {(s.successProbability * 100).toFixed(1)}% · {fmtUsd(s.costPerRunUsd)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="mt-2.5 font-mono text-[10px] text-[#6E7485]">
            Click any 3D beacon or ranked row to add/remove it from your active mesh.
          </p>
        </div>
      </div>
    </section>
  );
};
