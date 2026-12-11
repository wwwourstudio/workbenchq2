import React, { useMemo, useRef, useState } from 'react';
import {
  CouplingRegime,
  GateEnvelope,
  StepBatchReport,
  TileFrame4D,
  TileStatus,
} from '../types/workbench';
import { CameraPreset, ConstellationCanvas } from './ConstellationCanvas';
import { computeReggeCurvature, verifyErEprMeshIntegrity } from '../engine/formalMath';

interface ViewportViewProps {
  tiles: TileFrame4D[];
  selectedTileId: number | null;
  onSelectTile: (id: number) => void;
  envelope: GateEnvelope;
  onUpdateEnvelope: (patch: Partial<GateEnvelope>) => void;
  regime: CouplingRegime;
  onChangeRegime: (r: CouplingRegime) => void;
  viewMode3D: boolean;
  latestReport: StepBatchReport | null;
  history: StepBatchReport[];
  tileCount: number;
  onChangeTileCount: (count: number) => void;
  crosstalkActive?: boolean;
  driftIntensity?: number;
  circuitDepth?: number;
  gateCount?: number;
}

const FILTER_OPTIONS: Array<{ id: 'all' | TileStatus; label: string }> = [
  { id: 'all', label: 'All Tiles' },
  { id: 'divergent', label: 'Divergent' },
  { id: 'resync', label: 'Resync Due' },
  { id: 'anchored', label: '50Q Anchored' },
  { id: 'rolled_back', label: 'Rolled Back' },
];

const CAMERA_BUTTONS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'perspective', label: 'Perspective' },
  { id: 'top', label: 't-Slab Top' },
  { id: 'front', label: 'Front Lattice' },
  { id: 'reset', label: 'Reset' },
];

const STATUS_BADGE_TONE: Record<TileStatus, string> = {
  nominal: 'text-white',
  divergent: 'text-[#FF5516]',
  resync: 'text-amber-400',
  anchored: 'text-emerald-400',
  rolled_back: 'text-rose-400',
};

export const ViewportView: React.FC<ViewportViewProps> = ({
  tiles,
  selectedTileId,
  onSelectTile,
  envelope,
  onUpdateEnvelope,
  regime,
  onChangeRegime,
  viewMode3D,
  latestReport,
  history,
  tileCount,
  onChangeTileCount,
  crosstalkActive = false,
  driftIntensity = 0,
  circuitDepth = 6,
  gateCount = 12,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | TileStatus>('all');
  const [slabFilter, setSlabFilter] = useState<number | null>(null);
  const [activeCameraPreset, setActiveCameraPreset] = useState<Exclude<CameraPreset, 'reset'>>('perspective');
  const [cameraCommand, setCameraCommand] = useState<{ preset: CameraPreset; seq: number } | null>(null);
  const [showRicciOverlay, setShowRicciOverlay] = useState(false);
  const [hoveredChartIdx, setHoveredChartIdx] = useState<number | null>(null);
  const camSeqRef = useRef(0);

  const selectedTile = useMemo(
    () => tiles.find((t) => t.tileId === selectedTileId) ?? tiles[0] ?? null,
    [tiles, selectedTileId],
  );

  const anchorTiles = useMemo(
    () => tiles.filter((t) => t.status === 'anchored' || t.anchorSourceQubit !== null),
    [tiles],
  );

  const worstTile = useMemo(() => {
    if (tiles.length === 0) return null;
    let best = tiles[0];
    let bestErr = Math.abs(best.actualQ15 - best.predQ15);
    for (let i = 1; i < tiles.length; i++) {
      const err = Math.abs(tiles[i].actualQ15 - tiles[i].predQ15);
      if (err > bestErr) {
        bestErr = err;
        best = tiles[i];
      }
    }
    return best;
  }, [tiles]);

  const availableSlabs = useMemo(() => {
    const set = new Set<number>();
    tiles.forEach((t) => set.add(t.coord[3]));
    return Array.from(set).sort((a, b) => a - b);
  }, [tiles]);

  const effectiveSlabFilter =
    slabFilter !== null && availableSlabs.includes(slabFilter) ? slabFilter : null;

  const statusCounts = useMemo(() => {
    const counts: Record<'all' | TileStatus, number> = {
      all: 0,
      nominal: 0,
      divergent: 0,
      resync: 0,
      anchored: 0,
      rolled_back: 0,
    };
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if (effectiveSlabFilter !== null && t.coord[3] !== effectiveSlabFilter) continue;
      counts.all += 1;
      counts[t.status] += 1;
    }
    return counts;
  }, [tiles, effectiveSlabFilter]);

  const filteredCount = statusCounts[statusFilter];

  const handleSelectNextAnchor = () => {
    if (anchorTiles.length === 0) return;
    const idx = anchorTiles.findIndex((t) => t.tileId === selectedTile?.tileId);
    const next = anchorTiles[(idx + 1) % anchorTiles.length];
    if (next) onSelectTile(next.tileId);
  };

  const handleSelectWorstTile = () => {
    if (!worstTile) return;
    onSelectTile(worstTile.tileId);
  };

  const handleCameraPreset = (preset: CameraPreset) => {
    camSeqRef.current += 1;
    setActiveCameraPreset(preset === 'reset' ? 'perspective' : preset);
    setCameraCommand({ preset, seq: camSeqRef.current });
  };

  const selectedProximity = useMemo(() => {
    if (!selectedTile) return null;
    const res = Math.abs(selectedTile.actualQ15 - selectedTile.predQ15);
    const resRatio = res / Math.max(1, envelope.epsQ15);
    const syncRatio = selectedTile.ticksSinceAnchor / Math.max(1, envelope.maxResyncTicks);
    const pct = Math.round(Math.max(resRatio, syncRatio) * 100);
    const isAnchor =
      selectedTile.status === 'anchored' || selectedTile.anchorSourceQubit !== null;
    return {
      pct,
      isAnchor,
    };
  }, [selectedTile, envelope.epsQ15, envelope.maxResyncTicks]);

  const recentHistory = useMemo(() => history.slice(-32), [history]);
  const inspectedReport =
    hoveredChartIdx !== null && recentHistory[hoveredChartIdx]
      ? recentHistory[hoveredChartIdx]
      : latestReport;

  const liveStepLatencyNs = useMemo(() => {
    const base = 140 + circuitDepth * 32 + gateCount * 6 + Math.round(driftIntensity * 160);
    const crosstalkPenalty = crosstalkActive ? 145 : 0;
    return Math.min(1880, Math.max(120, base + crosstalkPenalty));
  }, [circuitDepth, gateCount, driftIntensity, crosstalkActive]);

  const activeFilterLabel =
    FILTER_OPTIONS.find((f) => f.id === statusFilter)?.label ?? 'Filtered';

  // Chart layout constants (shared by polylines & hover crosshair)
  const chartLeft = 36;
  const chartRight = 632;
  const chartTop = 14;
  const chartBottom = 108;
  const chartSpanX = chartRight - chartLeft;
  const chartSpanY = chartBottom - chartTop;

  const chartPoints = useMemo(() => {
    const n = recentHistory.length;
    if (n === 0) return [];
    return recentHistory.map((r, i) => {
      const x = n === 1 ? chartLeft + chartSpanX / 2 : chartLeft + (i / (n - 1)) * chartSpanX;
      const savingsClamped = Math.min(100, Math.max(0, r.savingsPct));
      const rmseScaled = Math.min(100, Math.max(0, r.rmseQ15 / 10));
      const ySavings = chartBottom - (savingsClamped / 100) * chartSpanY;
      const yRmse = chartBottom - (rmseScaled / 100) * chartSpanY;
      return { x, ySavings, yRmse, report: r };
    });
  }, [recentHistory, chartLeft, chartSpanX, chartBottom, chartSpanY]);

  const savingsLinePoints = useMemo(
    () => chartPoints.map((p) => `${p.x.toFixed(1)},${p.ySavings.toFixed(1)}`).join(' '),
    [chartPoints],
  );

  const savingsAreaPoints = useMemo(() => {
    if (chartPoints.length < 2) return '';
    const first = chartPoints[0];
    const last = chartPoints[chartPoints.length - 1];
    return `${first.x.toFixed(1)},${chartBottom} ${savingsLinePoints} ${last.x.toFixed(1)},${chartBottom}`;
  }, [chartPoints, savingsLinePoints, chartBottom]);

  const rmseLinePoints = useMemo(
    () => chartPoints.map((p) => `${p.x.toFixed(1)},${p.yRmse.toFixed(1)}`).join(' '),
    [chartPoints],
  );

  const handleChartMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (chartPoints.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * 640;
    const ratio = Math.min(1, Math.max(0, (svgX - chartLeft) / chartSpanX));
    const idx = Math.round(ratio * (chartPoints.length - 1));
    setHoveredChartIdx(idx);
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Control & Inspector Column */}
        <aside className="order-2 flex flex-col gap-4 lg:order-1 lg:col-span-4">
          {/* GateEnvelope Tuner */}
          <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-sm font-semibold tracking-tight text-white">
                GateEnvelope Tuner
              </h2>
              <span className="font-mono text-[11px] text-[#8E8E98] tabular-nums">
                Q15 · Lean 4
              </span>
            </div>
            <p className="mt-1 text-xs text-[#8E8E98]">
              Bounds enforced on GPU bitmask pass and formal invariants.
            </p>

            <div className="mt-4 space-y-3.5">
              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#D4D4DC]">eps_q15 (Residual Tolerance)</span>
                  <span className="font-mono text-[#FF5516] tabular-nums">{envelope.epsQ15}</span>
                </div>
                <input
                  type="range"
                  min={16}
                  max={1024}
                  step={16}
                  value={envelope.epsQ15}
                  onChange={(e) => onUpdateEnvelope({ epsQ15: Number(e.target.value) })}
                  className="mt-1 w-full accent-[#FF5516]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#D4D4DC]">max_delta_q15 (Step Clamp)</span>
                  <span className="font-mono text-white tabular-nums">{envelope.maxDeltaQ15}</span>
                </div>
                <input
                  type="range"
                  min={512}
                  max={16384}
                  step={512}
                  value={envelope.maxDeltaQ15}
                  onChange={(e) => onUpdateEnvelope({ maxDeltaQ15: Number(e.target.value) })}
                  className="mt-1 w-full accent-[#FF5516]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#D4D4DC]">max_resync_ticks (Horizon)</span>
                  <span className="font-mono text-white tabular-nums">{envelope.maxResyncTicks}</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={128}
                  step={4}
                  value={envelope.maxResyncTicks}
                  onChange={(e) => onUpdateEnvelope({ maxResyncTicks: Number(e.target.value) })}
                  className="mt-1 w-full accent-[#FF5516]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#D4D4DC]">Active 4D Tiles (5,000 ch)</span>
                  <span className="font-mono text-white tabular-nums">{tileCount}</span>
                </div>
                <input
                  type="range"
                  min={32}
                  max={512}
                  step={32}
                  value={tileCount}
                  onChange={(e) => onChangeTileCount(Number(e.target.value))}
                  className="mt-1 w-full accent-[#FF5516]"
                />
              </div>

              <div className="pt-0.5">
                <div className="mb-1.5 text-xs text-[#D4D4DC]">Entanglement / Coupling Regime</div>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-white/[0.04] p-0.5">
                  {(['local', 'balanced', 'chaotic'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => onChangeRegime(r)}
                      className={`rounded-md py-1.5 text-xs font-medium capitalize whitespace-nowrap transition-colors ${
                        regime === r
                          ? 'bg-[#FF5516] text-white'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Precision Tile Register Inspector */}
          <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="font-display text-sm font-semibold tracking-tight text-white">
                  Tile Register Inspector
                </h2>
                {selectedTile && (
                  <span className="font-mono text-xs text-[#FF5516] tabular-nums">
                    #{selectedTile.tileId}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {worstTile && (
                  <button
                    type="button"
                    onClick={handleSelectWorstTile}
                    title={`Jump to most divergent tile (#${worstTile.tileId})`}
                    className="rounded-md border border-white/[0.1] bg-[#111218] px-2 py-1 font-mono text-[11px] whitespace-nowrap text-[#D4D4DC] transition-colors hover:border-[#FF5516]/60 hover:text-white"
                  >
                    Worst Tile
                  </button>
                )}
                {anchorTiles.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSelectNextAnchor}
                    title="Cycle through 50Q anchored tiles"
                    className="rounded-md border border-white/[0.1] bg-[#111218] px-2 py-1 font-mono text-[11px] whitespace-nowrap text-[#D4D4DC] transition-colors hover:border-[#10B981]/60 hover:text-white"
                  >
                    Next Anchor
                  </button>
                )}
              </div>
            </div>

            {selectedTile ? (
              <div className="mt-3.5 space-y-2 font-mono text-xs tabular-nums">
                {selectedProximity && (
                  <div className="pb-2 border-b border-white/[0.06]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#8E8E98]">
                        Bound Proximity ({selectedProximity.isAnchor ? '50Q Anchor' : 'Tile'})
                      </span>
                      <span
                        className={
                          selectedProximity.pct >= 92
                            ? 'text-[#FF5516]'
                            : selectedProximity.pct >= 65
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                        }
                      >
                        {selectedProximity.pct}%{' '}
                        {selectedProximity.pct >= 92
                          ? '· Near Bound'
                          : selectedProximity.pct >= 65
                          ? '· Drifting'
                          : '· Nominal'}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-sm bg-white/[0.06]">
                      <div
                        className={`h-full transition-all duration-150 ${
                          selectedProximity.pct >= 92
                            ? 'bg-[#FF5516]'
                            : selectedProximity.pct >= 65
                            ? 'bg-amber-400'
                            : 'bg-[#10B981]'
                        }`}
                        style={{ width: `${Math.min(100, selectedProximity.pct)}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex justify-between border-b border-white/[0.05] pb-1.5">
                  <span className="text-[#8E8E98]">4D Slab (x,y,z,t)</span>
                  <span className="text-white">({selectedTile.coord.join(', ')})</span>
                </div>
                <div className="flex justify-between border-b border-white/[0.05] pb-1.5">
                  <span className="text-[#8E8E98]">Classification</span>
                  <span className={STATUS_BADGE_TONE[selectedTile.status]}>
                    {selectedTile.status}
                  </span>
                </div>
                <div className="flex justify-between border-b border-white/[0.05] pb-1.5">
                  <span className="text-[#8E8E98]">actual / pred Q15</span>
                  <span className="text-white">
                    {selectedTile.actualQ15} / {selectedTile.predQ15}
                  </span>
                </div>
                <div className="flex justify-between border-b border-white/[0.05] pb-1.5">
                  <span className="text-[#8E8E98]">Clamped Residual</span>
                  <span className="text-[#FF5516]">{selectedTile.clampedDeltaQ15} Q15</span>
                </div>
                <div className="flex justify-between border-b border-white/[0.05] pb-1.5">
                  <span className="text-[#8E8E98]">3-Bit Wire Packet</span>
                  <span className="text-white">
                    {selectedTile.residualBits3 === 0
                      ? '0b000 (Silent Skip)'
                      : `0b${selectedTile.residualBits3.toString(2).padStart(3, '0')} (Delta)`}
                  </span>
                </div>
                <div className="flex justify-between border-b border-white/[0.05] pb-1.5">
                  <span className="text-[#8E8E98]">ticks_since_anchor</span>
                  <span className="text-white">
                    {selectedTile.ticksSinceAnchor} / {envelope.maxResyncTicks}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8E8E98]">Digital Channel Span</span>
                  <span className="text-white">
                    ch[{selectedTile.channelStart}..{selectedTile.channelStart + selectedTile.channelLen - 1}]
                  </span>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-xs text-[#8E8E98]">
                Click any node in the lattice to inspect registers.
              </p>
            )}
          </div>

          <ReggeTelemetryCard
            tiles={tiles}
            envelope={envelope}
            crosstalkActive={crosstalkActive}
            cycleNs={liveStepLatencyNs}
          />
        </aside>

        {/* Main 3D / 2D Viewport + Speculative Branch-Tree + Telemetry Chart */}
        <div className="order-1 flex flex-col gap-5 lg:order-2 lg:col-span-8">
          <div className="overflow-hidden rounded-xl border border-white/[0.085] bg-[#181A21]/92">
            {/* Stage Filter & Slab Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
              <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
                {FILTER_OPTIONS.map((opt) => {
                  const count = statusCounts[opt.id];
                  const isActive = statusFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStatusFilter(opt.id)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                        isActive
                          ? 'bg-[#FF5516] text-white'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span
                        className={`font-mono text-[10px] tabular-nums ${
                          isActive ? 'text-white/85' : 'text-[#686875]'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {availableSlabs.length > 1 ? (
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#8E8E98]">
                  <span>t-Slab</span>
                  <div className="inline-flex items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
                    <button
                      type="button"
                      onClick={() => setSlabFilter(null)}
                      className={`rounded-md px-2 py-0.5 whitespace-nowrap transition-colors ${
                        effectiveSlabFilter === null
                          ? 'bg-[#FF5516] text-white'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      All
                    </button>
                    {availableSlabs.slice(-4).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSlabFilter(s)}
                        className={`rounded-md px-2 py-0.5 whitespace-nowrap tabular-nums transition-colors ${
                          effectiveSlabFilter === s
                            ? 'bg-[#FF5516] text-white'
                            : 'text-[#8E8E98] hover:text-white'
                        }`}
                      >
                        t={s}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="font-mono text-[11px] text-[#8E8E98] tabular-nums">
                  {availableSlabs.length === 1 ? `Slab t=${availableSlabs[0]} · ` : ''}
                  {filteredCount} / {tiles.length} visible
                </div>
              )}
            </div>

            {/* Unobstructed 3D / 2D Lattice Stage */}
            <div className="relative bg-[#07070A]">
              <ConstellationCanvas
                tiles={tiles}
                selectedTileId={selectedTileId}
                onSelectTile={onSelectTile}
                statusFilter={statusFilter}
                viewMode3D={viewMode3D}
                epsQ15={envelope.epsQ15}
                maxResyncTicks={envelope.maxResyncTicks}
                slabSliceT={effectiveSlabFilter}
                hideInternalHud={true}
                externalCameraCommand={cameraCommand}
                externalRicciOverlay={showRicciOverlay}
                heightClass="h-[440px] xl:h-[500px]"
              />

              {filteredCount === 0 && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#07070A]/80 px-6 text-center">
                  <div className="font-mono text-xs text-[#D4D4DC]">
                    0 tiles match &ldquo;{activeFilterLabel}&rdquo;
                    {effectiveSlabFilter !== null ? ` on slab t=${effectiveSlabFilter}` : ''}
                  </div>
                  <p className="mt-1 max-w-sm text-xs text-[#8E8E98]">
                    All active nodes are currently outside this status filter.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('all');
                      setSlabFilter(null);
                    }}
                    className="mt-3 rounded-md bg-[#FF5516] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
                  >
                    Show All Tiles
                  </button>
                </div>
              )}
            </div>

            {/* External Legend & Camera Control Strip (Zero Canvas Occlusion) */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] bg-[#12141A] px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-[#8E8E98]">
                <span className="inline-flex items-center gap-1.5 text-[#D4D4DC]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D4D4DC]" aria-hidden="true" />
                  Nominal
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#FF5516]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#FF5516]" aria-hidden="true" />
                  Divergent
                </span>
                <span className="inline-flex items-center gap-1.5 text-amber-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                  Resync
                </span>
                <span className="inline-flex items-center gap-1.5 text-emerald-400">
                  <span className="h-1.5 w-1.5 rounded-[2px] bg-emerald-400" aria-hidden="true" />
                  50Q Anchor
                </span>
                <span className="inline-flex items-center gap-1.5 text-rose-400">
                  <span className="h-1.5 w-1.5 rounded-[2px] bg-rose-400" aria-hidden="true" />
                  Rollback
                </span>
              </div>

              {viewMode3D ? (
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                  <div className="inline-flex items-center gap-0.5 rounded-md bg-white/[0.04] p-0.5">
                    {CAMERA_BUTTONS.map((btn) => {
                      const isActive = btn.id !== 'reset' && activeCameraPreset === btn.id;
                      return (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => handleCameraPreset(btn.id)}
                          className={`rounded px-2 py-0.5 whitespace-nowrap transition-colors ${
                            isActive
                              ? 'bg-[#FF5516] text-white'
                              : 'text-[#8E8E98] hover:text-white'
                          }`}
                        >
                          {btn.label}
                        </button>
                      );
                    })}
                  </div>
                  <span className="hidden h-3.5 w-px bg-white/[0.1] sm:inline-block" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => setShowRicciOverlay((v) => !v)}
                    className={`rounded-md border px-2.5 py-0.5 whitespace-nowrap transition-colors ${
                      showRicciOverlay
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        : 'border-white/[0.08] bg-white/[0.02] text-[#8E8E98] hover:text-white'
                    }`}
                  >
                    {showRicciOverlay ? 'Regge Ricci: ON' : 'Regge Ricci'}
                  </button>
                </div>
              ) : (
                <span className="font-mono text-[11px] text-[#8E8E98]">
                  2D Matrix Projection · Click cell to inspect
                </span>
              )}
            </div>

            {/* Top-4 Quantum Speculative Decoding Branch-Tree */}
            <div className="border-t border-white/[0.06] px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-white">
                  Quantum Speculative Decoding (Top-4 Syndrome Futures)
                </span>
                <span className="font-mono text-[11px] text-[#8E8E98] tabular-nums">
                  {latestReport?.rollbackCount ?? 0} slab rollbacks this tick
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {(latestReport?.branches ?? []).map((b) => (
                  <div
                    key={b.branchId}
                    className={`rounded-lg border px-3 py-2.5 font-mono text-[11px] tabular-nums ${
                      b.committed
                        ? 'border-[#10B981]/45 bg-[#0A1410]'
                        : b.rolledBack
                        ? 'border-rose-500/45 bg-[#160B0D]'
                        : 'border-white/[0.07] bg-[#111218]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-white">{b.syndromePattern}</span>
                      <span
                        className={
                          b.committed
                            ? 'text-emerald-400'
                            : b.rolledBack
                            ? 'text-rose-400'
                            : 'text-[#8E8E98]'
                        }
                      >
                        {b.committed ? 'Committed' : b.rolledBack ? 'Rolled Back' : 'Discarded'}
                      </span>
                    </div>
                    <div className="mt-1 text-[#8E8E98]">
                      P={(b.probabilityQ15 / 32768).toFixed(2)} · Save {b.predictedSavingsPct}%
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Interactive Time-Series Telemetry Tray */}
          <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-sm font-semibold text-white">
                    QPU Savings &amp; Bounded Drift Telemetry
                  </h3>
                  {hoveredChartIdx !== null && inspectedReport && (
                    <span className="font-mono text-[11px] text-[#FF5516] tabular-nums">
                      Tick #{inspectedReport.tick}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#8E8E98] tabular-nums">
                  <span>
                    Saved:{' '}
                    <span className="text-white">{inspectedReport?.savingsPct ?? 0}%</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    RMSE:{' '}
                    <span className="text-white">{inspectedReport?.rmseQ15 ?? 0} Q15</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    L_inf:{' '}
                    <span className="text-white">{inspectedReport?.lInfErrQ15 ?? 0} Q15</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Readback: {inspectedReport?.readbackBytes ?? 0} B vs{' '}
                    {inspectedReport?.baselineBytes ?? 0} B
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-4 font-mono text-[11px]">
                <span className="text-[#FF5516]">— QPU Savings %</span>
                <span className="text-emerald-400">— RMSE / 10</span>
              </div>
            </div>

            <div className="mt-3">
              <svg
                viewBox="0 0 640 124"
                className="h-[124px] w-full cursor-crosshair select-none"
                onMouseMove={handleChartMouseMove}
                onMouseLeave={() => setHoveredChartIdx(null)}
                role="img"
                aria-label="QPU savings percentage and RMSE over recent ticks"
              >
                <defs>
                  <linearGradient id="viewportSavingsFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#FF5516" stopOpacity="0.18" />
                    <stop offset="100%" stopColor="#FF5516" stopOpacity="0" />
                  </linearGradient>
                </defs>

                {/* Horizontal Grid & Y-Axis Ticks */}
                {[
                  { pct: 100, y: chartTop },
                  { pct: 50, y: chartTop + chartSpanY / 2 },
                  { pct: 0, y: chartBottom },
                ].map((tick) => (
                  <g key={tick.pct}>
                    <line
                      x1={chartLeft}
                      y1={tick.y}
                      x2={chartRight}
                      y2={tick.y}
                      stroke="rgba(255,255,255,0.06)"
                    />
                    <text
                      x={chartLeft - 6}
                      y={tick.y + 3}
                      textAnchor="end"
                      className="fill-[#71717A] font-mono text-[9px]"
                    >
                      {tick.pct}%
                    </text>
                  </g>
                ))}

                {chartPoints.length > 1 && (
                  <>
                    <polygon points={savingsAreaPoints} fill="url(#viewportSavingsFill)" />
                    <polyline
                      fill="none"
                      stroke="#FF5516"
                      strokeWidth="2"
                      strokeLinejoin="round"
                      points={savingsLinePoints}
                    />
                    <polyline
                      fill="none"
                      stroke="#10B981"
                      strokeWidth="1.75"
                      strokeLinejoin="round"
                      points={rmseLinePoints}
                    />
                  </>
                )}

                {/* Hover Crosshair & Sample Markers */}
                {hoveredChartIdx !== null && chartPoints[hoveredChartIdx] && (
                  <g>
                    <line
                      x1={chartPoints[hoveredChartIdx].x}
                      y1={chartTop}
                      x2={chartPoints[hoveredChartIdx].x}
                      y2={chartBottom}
                      stroke="rgba(255,255,255,0.28)"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx={chartPoints[hoveredChartIdx].x}
                      cy={chartPoints[hoveredChartIdx].ySavings}
                      r="3.5"
                      fill="#FF5516"
                      stroke="#0A0A0D"
                      strokeWidth="1.5"
                    />
                    <circle
                      cx={chartPoints[hoveredChartIdx].x}
                      cy={chartPoints[hoveredChartIdx].yRmse}
                      r="3.5"
                      fill="#10B981"
                      stroke="#0A0A0D"
                      strokeWidth="1.5"
                    />
                  </g>
                )}
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const ReggeTelemetryCard: React.FC<{
  tiles: TileFrame4D[];
  envelope: GateEnvelope;
  crosstalkActive: boolean;
  cycleNs: number;
}> = ({ tiles, envelope, crosstalkActive, cycleNs }) => {
  const anchorIds = useMemo(
    () =>
      tiles
        .filter((t) => t.status === 'anchored' || t.anchorSourceQubit !== null)
        .map((t) => t.tileId),
    [tiles],
  );
  const regge = useMemo(
    () => computeReggeCurvature(tiles, anchorIds, cycleNs),
    [tiles, anchorIds, cycleNs],
  );
  const erEpr = useMemo(
    () => verifyErEprMeshIntegrity(tiles, envelope, crosstalkActive),
    [tiles, envelope, crosstalkActive],
  );

  const horizonLimitNs = regge.zenoHorizonBoundNs * 2;

  return (
    <div className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5 font-mono text-[11px] tabular-nums">
      <div className="flex items-center justify-between gap-2">
        <span className="font-display text-xs font-semibold text-white">
          Regge Curvature &amp; ER=EPR Integrity
        </span>
        <span
          className={
            erEpr.passed && regge.zenoAdmissible ? 'text-emerald-400' : 'text-amber-400'
          }
        >
          {erEpr.passed && regge.zenoAdmissible ? 'Admissible' : 'Residual Drift'}
        </span>
      </div>
      <div className="mt-3 space-y-1.5 text-[#8E8E98]">
        <div className="flex justify-between">
          <span>Regge Action S_R</span>
          <span className="text-white">{regge.totalAction}</span>
        </div>
        <div className="flex justify-between">
          <span>Mean Ricci R_p</span>
          <span className="text-[#FF5516]">{regge.meanRicciScalar}</span>
        </div>
        <div className="flex justify-between">
          <span>ER=EPR 64-Pair Integrity</span>
          <span className={erEpr.passed ? 'text-emerald-400' : 'text-amber-400'}>
            {erEpr.integrityPct}%
            {erEpr.failedPairs > 0 ? ` (${erEpr.failedPairs} fault)` : ''}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Zeno Step Horizon</span>
          <span className={regge.zenoAdmissible ? 'text-white' : 'text-rose-400'}>
            {cycleNs} ns &lt; {horizonLimitNs} ns
          </span>
        </div>
        {crosstalkActive && (
          <div className="pt-1 text-[10px] text-amber-400">
            Crosstalk fault injection active on entangled Bell pairs.
          </div>
        )}
      </div>
    </div>
  );
};
