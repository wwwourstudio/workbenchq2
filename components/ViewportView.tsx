import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Box,
  Camera,
  CheckCircle2,
  Cpu,
  Crosshair,
  Flame,
  Grid2x2,
  Layers,
  Maximize2,
  Minimize2,
  Network,
  Orbit,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  computeReggeCurvature,
  verifyErEprMeshIntegrity,
} from '../engine/formalMath';
import type { WebGpuPrecompileReport } from '../engine/webgpuPipelineCache';
import {
  ComputeBackendKind,
  CouplingRegime,
  GateEnvelope,
  ModalityKind,
  StepBatchReport,
  TileFrame4D,
  TileStatus,
} from '../types/workbench';
import { CameraPreset, ConstellationCanvas } from './ConstellationCanvas';
import { TelemetrySeriesConfig, WebGpuTelemetryGraph } from './WebGpuTelemetryGraph';

interface ViewportViewProps {
  tiles: TileFrame4D[];
  selectedTileId: number | null;
  onSelectTile: (tileId: number) => void;
  envelope: GateEnvelope;
  onUpdateEnvelope: (patch: Partial<GateEnvelope>) => void;
  onApplyPreset: (key: 'tight' | 'balanced' | 'throughput') => void;
  regime: CouplingRegime;
  onChangeRegime: (regime: CouplingRegime) => void;
  viewMode3D: boolean;
  onToggleViewMode3D: () => void;
  latestReport: StepBatchReport | null;
  history: StepBatchReport[];
  tileCount: number;
  onChangeTileCount: (count: number) => void;
  crosstalkActive: boolean;
  onToggleCrosstalk: () => void;
  driftIntensity: number;
  onChangeDriftIntensity: (val: number) => void;
  circuitDepth: number;
  gateCount: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onStepOnce: () => void;
  onResetStream: () => void;
  tick: number;
  backend: ComputeBackendKind;
  forceCpu: boolean;
  onToggleForceCpu: () => void;
  modality: ModalityKind;
  onChangeModality: (modality: ModalityKind) => void;
  onInjectAnomaly: () => void;
  wgpuAdapterName: string | null;
  webgpuPrecompileStatus?: 'idle' | 'compiling' | 'ready' | 'cpu_fallback';
  webgpuPrecompileReport?: WebGpuPrecompileReport | null;
  onPrecompileWebGpu?: (forceRecompile?: boolean) => Promise<unknown> | void;
  onConnectWebGpuNodeToMesh?: () => Promise<unknown> | void;
  connectingWebGpuNode?: boolean;
}

type DockTab = 'envelope' | 'inspector' | 'physics';
type TelemetryMode = 'savings' | 'latency' | 'bandwidth';

const FILTER_OPTIONS: Array<{ id: 'all' | TileStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'divergent', label: 'Divergent' },
  { id: 'resync', label: 'Resync' },
  { id: 'anchored', label: 'Anchored' },
  { id: 'rolled_back', label: 'Rollback' },
];

const MODALITY_OPTIONS: Array<{ id: ModalityKind; label: string; qubits: number }> = [
  { id: 'superconducting_50q', label: '50Q SC', qubits: 50 },
  { id: 'trapped_ion_32q', label: '32Q Ion', qubits: 32 },
  { id: 'neutral_atom_64q', label: '64Q Atom', qubits: 64 },
];

const REGIME_OPTIONS: CouplingRegime[] = ['local', 'balanced', 'chaotic'];
const TILE_COUNT_OPTIONS = [64, 128, 256, 512];

export const ViewportView: React.FC<ViewportViewProps> = ({
  tiles,
  selectedTileId,
  onSelectTile,
  envelope,
  onUpdateEnvelope,
  onApplyPreset,
  regime,
  onChangeRegime,
  viewMode3D,
  onToggleViewMode3D,
  latestReport,
  history,
  tileCount,
  onChangeTileCount,
  crosstalkActive,
  onToggleCrosstalk,
  driftIntensity,
  onChangeDriftIntensity,
  circuitDepth,
  gateCount,
  isPlaying,
  onTogglePlay,
  onStepOnce,
  onResetStream,
  tick,
  backend,
  forceCpu,
  onToggleForceCpu,
  modality,
  onChangeModality,
  onInjectAnomaly,
  wgpuAdapterName,
  webgpuPrecompileStatus = 'idle',
  webgpuPrecompileReport = null,
  onPrecompileWebGpu,
  onConnectWebGpuNodeToMesh,
  connectingWebGpuNode = false,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | TileStatus>('all');
  const [slabSliceT, setSlabSliceT] = useState<number | null>(null);
  const [slabExplode, setSlabExplode] = useState<number>(0);
  const [autoOrbit, setAutoOrbit] = useState<boolean>(false);
  const [theaterMode, setTheaterMode] = useState<boolean>(false);
  const [dockTab, setDockTab] = useState<DockTab>('inspector');
  const [telemetryMode, setTelemetryMode] = useState<TelemetryMode>('savings');
  const [activeCameraPreset, setActiveCameraPreset] = useState<CameraPreset>('perspective');
  const [cameraCmd, setCameraCmd] = useState<{ preset: CameraPreset; seq: number } | null>(null);
  const [ricciOverlay, setRicciOverlay] = useState<boolean>(false);
  const [snapshotSeq, setSnapshotSeq] = useState<number>(0);
  const [snapshotFeedback, setSnapshotFeedback] = useState<string | null>(null);
  const [tileSearchInput, setTileSearchInput] = useState<string>('');
  const [hoveredBranchIdx, setHoveredBranchIdx] = useState<number | null>(null);
  const [showPipelinePanel, setShowPipelinePanel] = useState<boolean>(false);

  const selectedTile = useMemo(
    () => tiles.find((t) => t.tileId === selectedTileId) ?? tiles[0] ?? null,
    [tiles, selectedTileId],
  );

  const issueCameraCommand = useCallback((preset: CameraPreset) => {
    setActiveCameraPreset(preset === 'reset' ? 'perspective' : preset);
    setCameraCmd((prev) => ({ preset, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const availableSlabs = useMemo(() => {
    const set = new Set<number>();
    for (const t of tiles) set.add(t.coord[3]);
    return Array.from(set).sort((a, b) => a - b);
  }, [tiles]);

  const effectiveSlabT =
    slabSliceT !== null && availableSlabs.includes(slabSliceT) ? slabSliceT : null;

  const statusCounts = useMemo(() => {
    const counts = {
      all: tiles.length,
      nominal: 0,
      divergent: 0,
      resync: 0,
      anchored: 0,
      rolled_back: 0,
    };
    for (const t of tiles) {
      counts[t.status] += 1;
    }
    return counts;
  }, [tiles]);

  // Top-5 hottest tiles sorted by |actualQ15 - predQ15| for instant triage
  const hotTiles = useMemo(() => {
    const scored = tiles.map((t) => ({
      tile: t,
      residual: Math.abs(t.actualQ15 - t.predQ15),
    }));
    scored.sort((a, b) => b.residual - a.residual);
    return scored.slice(0, 5);
  }, [tiles]);

  const estimatedCycleNs = useMemo(
    () => Math.round(180 + circuitDepth * 28 + gateCount * 4 + driftIntensity * 320),
    [circuitDepth, gateCount, driftIntensity],
  );

  const reggeSnapshot = useMemo(
    () =>
      computeReggeCurvature(
        tiles,
        latestReport?.anchoredTileIds ??
          tiles.filter((t) => t.status === 'anchored' || t.anchorSourceQubit !== null).map((t) => t.tileId),
        estimatedCycleNs,
      ),
    [tiles, latestReport?.anchoredTileIds, estimatedCycleNs],
  );

  const erEprCheck = useMemo(
    () => verifyErEprMeshIntegrity(tiles, envelope, crosstalkActive),
    [tiles, envelope, crosstalkActive],
  );

  const activeModalityMeta = useMemo(
    () => MODALITY_OPTIONS.find((m) => m.id === modality) ?? MODALITY_OPTIONS[0],
    [modality],
  );

  const effectiveQubits = tileCount * activeModalityMeta.qubits;

  // Telemetry window & 3-mode series builder
  const telemetryWindow = useMemo(() => history.slice(-120), [history]);
  const telemetryTicks = useMemo(() => telemetryWindow.map((h) => h.tick), [telemetryWindow]);

  const telemetrySeries = useMemo<TelemetrySeriesConfig[]>(() => {
    if (telemetryMode === 'savings') {
      return [
        {
          id: 'savings',
          label: 'QPU Savings',
          color: '#10B981',
          unit: '%',
          values: telemetryWindow.map((h) => h.savingsPct),
          areaFill: true,
          decimals: 1,
        },
        {
          id: 'divergent',
          label: 'Divergent Tiles',
          color: '#FF5516',
          unit: '%',
          values: telemetryWindow.map((h) =>
            h.totalTiles > 0
              ? Number(((h.divergentTileIds.length / h.totalTiles) * 100).toFixed(2))
              : 0,
          ),
          dashed: true,
          decimals: 1,
        },
      ];
    }
    if (telemetryMode === 'latency') {
      return [
        {
          id: 'total_ms',
          label: 'Active Dispatch',
          color: '#22D3EE',
          unit: ' ms',
          values: telemetryWindow.map((h) => Number((h.executionUs / 1000).toFixed(3))),
          areaFill: true,
          decimals: 2,
        },
        {
          id: 'gpu_ms',
          label: 'GPU Pass',
          color: '#FF5516',
          unit: ' ms',
          values: telemetryWindow.map((h) => Number((h.gpuLatencyUs / 1000).toFixed(3))),
          decimals: 2,
        },
        {
          id: 'cpu_ms',
          label: 'CPU Parity',
          color: '#A78BFA',
          unit: ' ms',
          values: telemetryWindow.map((h) => Number((h.cpuLatencyUs / 1000).toFixed(3))),
          dashed: true,
          decimals: 2,
        },
      ];
    }
    // Readback Bandwidth mode: Full Uncompacted vs Compacted Prefix-Sum Readback (KB/tick)
    return [
      {
        id: 'uncompacted_kb',
        label: 'Full Lattice Baseline',
        color: '#6E7485',
        unit: ' KB',
        values: telemetryWindow.map((h) =>
          Number(((h.baselineBytes || h.totalTiles * 32) / 1024).toFixed(2)),
        ),
        dashed: true,
        decimals: 2,
      },
      {
        id: 'compacted_kb',
        label: 'Compacted Readback',
        color: '#34D399',
        unit: ' KB',
        values: telemetryWindow.map((h) => Number((h.readbackBytes / 1024).toFixed(2))),
        areaFill: true,
        decimals: 2,
      },
    ];
  }, [telemetryMode, telemetryWindow]);

  // Actions: select & focus tile
  const handleSelectAndFocus = useCallback(
    (tileId: number, focusCamera = false) => {
      onSelectTile(tileId);
      setDockTab('inspector');
      if (focusCamera && viewMode3D) {
        // Trigger focus on next tick once selectedPos syncs
        window.setTimeout(() => issueCameraCommand('focus'), 30);
      }
    },
    [issueCameraCommand, onSelectTile, viewMode3D],
  );

  const selectWorstTile = useCallback(() => {
    const hottest = hotTiles[0]?.tile;
    if (hottest) {
      handleSelectAndFocus(hottest.tileId, true);
    }
  }, [handleSelectAndFocus, hotTiles]);

  const selectNextAnchor = useCallback(() => {
    const anchors = tiles.filter((t) => t.status === 'anchored' || t.anchorSourceQubit !== null);
    if (anchors.length === 0) return;
    const curIdx = anchors.findIndex((a) => a.tileId === selectedTile?.tileId);
    const next = anchors[(curIdx + 1) % anchors.length];
    handleSelectAndFocus(next.tileId, true);
  }, [handleSelectAndFocus, selectedTile?.tileId, tiles]);

  const handleTileJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tileSearchInput.replace(/[^0-9]/g, '');
    if (!cleaned) return;
    const targetId = Number(cleaned);
    const match = tiles.find((t) => t.tileId === targetId);
    if (match) {
      handleSelectAndFocus(match.tileId, true);
      setTileSearchInput('');
    }
  };

  const handleSnapshotReady = useCallback(
    (dataUrl: string) => {
      try {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `workbenchq-viewport-t${tick}-${viewMode3D ? '3d' : '2d'}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setSnapshotFeedback('Saved PNG');
        window.setTimeout(() => setSnapshotFeedback(null), 2000);
      } catch {
        setSnapshotFeedback('Export failed');
        window.setTimeout(() => setSnapshotFeedback(null), 2000);
      }
    },
    [tick, viewMode3D],
  );

  // Keyboard shortcuts (safely ignored inside form controls)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space') {
        e.preventDefault();
        onTogglePlay();
      } else if (e.key === '1' && viewMode3D) {
        issueCameraCommand('perspective');
      } else if (e.key === '2' && viewMode3D) {
        issueCameraCommand('top');
      } else if (e.key === '3' && viewMode3D) {
        issueCameraCommand('front');
      } else if ((e.key === 'f' || e.key === 'F') && viewMode3D) {
        issueCameraCommand('focus');
      } else if ((e.key === 'r' || e.key === 'R') && viewMode3D) {
        issueCameraCommand('reset');
      } else if (e.key === 'g' || e.key === 'G') {
        setRicciOverlay((v) => !v);
      } else if (e.key === 't' || e.key === 'T') {
        setTheaterMode((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [issueCameraCommand, onTogglePlay, viewMode3D]);

  const selectedResidual = selectedTile ? Math.abs(selectedTile.actualQ15 - selectedTile.predQ15) : 0;
  const boundRatioPct = selectedTile
    ? Math.min(180, Math.round((selectedResidual / Math.max(1, envelope.epsQ15)) * 100))
    : 0;
  const readbackSavedPct =
    latestReport && latestReport.baselineBytes > 0
      ? Math.max(
          0,
          Math.round((1 - latestReport.readbackBytes / latestReport.baselineBytes) * 100),
        )
      : 0;

  const divergentPct = tileCount > 0 ? Math.min(100, Math.round((statusCounts.divergent / tileCount) * 100)) : 0;
  const savingsPctVal = latestReport ? Math.max(0, Math.min(100, latestReport.savingsPct)) : 0;

  const activePresetKey = useMemo<'tight' | 'balanced' | 'throughput' | null>(() => {
    if (envelope.epsQ15 <= 80) return 'tight';
    if (envelope.epsQ15 >= 192) return 'throughput';
    if (envelope.epsQ15 >= 112 && envelope.epsQ15 <= 144) return 'balanced';
    return null;
  }, [envelope.epsQ15]);

  return (
    <div className="space-y-5">
      {/* Row 1: Unified Precision Command Header + Interactive 4-Column Telemetry Rail */}
      <section
        aria-label="4D Lattice controls and live telemetry"
        className="wb-studio-panel overflow-hidden rounded-xl border border-white/[0.085] bg-[#181A21]/92"
      >
        {/* Top Command Band: Title + Quiet Metadata on Left, Wired Playback & Viewport Controls on Right */}
        <div className="flex flex-col gap-3 border-b border-white/[0.07] px-4 py-3.5 sm:px-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h1 className="font-display text-base sm:text-lg font-semibold tracking-tight text-white whitespace-nowrap">
                4D Quantum Lattice
              </h1>
              <span className="font-mono text-[11px] tabular-nums text-[#8B91A2]">
                Tick {tick}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-[#8B91A2]">
              <span className="text-[#D6DAE6]">{activeModalityMeta.label}</span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span>{tileCount} tiles</span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span className="capitalize">{regime} coupling</span>
              <span aria-hidden="true" className="hidden sm:inline text-white/20">·</span>
              <span className="hidden sm:inline text-cyan-300">
                {forceCpu ? 'CPU Parity' : backend === 'webgpu' ? 'WebGPU Active' : 'CPU Fallback'}
              </span>
            </div>
          </div>

          {/* Wired Studio Controls: Transport | 3D/2D | WebGPU/CPU | Modality | Spike | Expand */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Transport Group */}
            <div
              role="group"
              aria-label="Simulation playback transport"
              className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.09] bg-[#111319] p-0.5"
            >
              <button
                type="button"
                onClick={onTogglePlay}
                className={`inline-flex h-[30px] items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  isPlaying
                    ? 'bg-[#FF5516] text-white hover:bg-[#FF6A33]'
                    : 'bg-white/[0.1] text-white hover:bg-white/[0.16]'
                }`}
                title="Play or pause 4D lattice ticks (Space)"
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{isPlaying ? 'Pause' : 'Live'}</span>
              </button>
              <button
                type="button"
                onClick={onStepOnce}
                className="inline-flex h-[30px] items-center gap-1 rounded-md px-2 text-xs font-medium text-[#C8CDD9] whitespace-nowrap shrink-0 transition-colors hover:bg-white/[0.06] hover:text-white"
                title="Advance simulation by one tick"
              >
                <SkipForward className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Step</span>
              </button>
              <button
                type="button"
                onClick={onResetStream}
                className="inline-flex h-[30px] items-center justify-center rounded-md px-2 text-[#9BA1B0] whitespace-nowrap shrink-0 transition-colors hover:bg-white/[0.06] hover:text-white"
                title="Reset lattice stream to tick 0"
                aria-label="Reset lattice stream"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* 3D / 2D Matrix Segmented Toggle */}
            <div
              role="group"
              aria-label="Viewport projection mode"
              className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.09] bg-[#111319] p-0.5 font-mono text-[11px]"
            >
              <button
                type="button"
                aria-pressed={viewMode3D}
                onClick={() => {
                  if (!viewMode3D) onToggleViewMode3D();
                }}
                className={`inline-flex h-[30px] items-center gap-1 rounded-md px-2 whitespace-nowrap shrink-0 transition-colors ${
                  viewMode3D ? 'bg-white/[0.13] font-semibold text-white' : 'text-[#8B91A2] hover:text-white'
                }`}
              >
                <Box className="h-3 w-3" />
                <span>3D</span>
              </button>
              <button
                type="button"
                aria-pressed={!viewMode3D}
                onClick={() => {
                  if (viewMode3D) onToggleViewMode3D();
                }}
                className={`inline-flex h-[30px] items-center gap-1 rounded-md px-2 whitespace-nowrap shrink-0 transition-colors ${
                  !viewMode3D ? 'bg-white/[0.13] font-semibold text-white' : 'text-[#8B91A2] hover:text-white'
                }`}
              >
                <Grid2x2 className="h-3 w-3" />
                <span>2D</span>
              </button>
            </div>

            {/* WebGPU / CPU Compute Toggle */}
            <button
              type="button"
              onClick={onToggleForceCpu}
              aria-pressed={!forceCpu && backend === 'webgpu'}
              title={
                wgpuAdapterName
                  ? `Adapter: ${wgpuAdapterName}. Click to toggle WebGPU vs CPU parity`
                  : 'Toggle WebGPU acceleration vs CPU parity fallback'
              }
              className={`inline-flex h-[32px] items-center gap-1.5 rounded-lg border px-2.5 font-mono text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                !forceCpu && backend === 'webgpu'
                  ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20'
                  : 'border-white/[0.09] bg-[#111319] text-[#C8CDD9] hover:border-white/25 hover:text-white'
              }`}
            >
              <Cpu className="h-3.5 w-3.5 shrink-0" />
              <span>{forceCpu ? 'CPU' : 'WebGPU'}</span>
            </button>

            {/* Persistent WebGPU Pipeline Pre-Compilation Trigger */}
            {onPrecompileWebGpu && (
              <button
                type="button"
                disabled={webgpuPrecompileStatus === 'compiling'}
                onClick={() => {
                  setShowPipelinePanel(true);
                  void onPrecompileWebGpu(webgpuPrecompileStatus === 'ready');
                }}
                title="Run persistent WebGPU WGSL pre-compilation (localStorage + IndexedDB) to eliminate lattice shader stutter"
                className={`inline-flex h-[32px] items-center gap-1.5 rounded-lg border px-2.5 font-mono text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-60 ${
                  webgpuPrecompileStatus === 'ready'
                    ? 'border-cyan-400/35 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/18'
                    : webgpuPrecompileStatus === 'compiling'
                      ? 'border-amber-400/40 bg-amber-500/12 text-amber-200'
                      : 'border-white/[0.09] bg-[#111319] text-[#D6DAE6] hover:border-cyan-400/45 hover:text-white'
                }`}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 shrink-0 ${
                    webgpuPrecompileStatus === 'compiling' ? 'animate-spin text-amber-300' : ''
                  }`}
                />
                <span>
                  {webgpuPrecompileStatus === 'compiling'
                    ? 'Pre-compiling…'
                    : webgpuPrecompileStatus === 'ready' && webgpuPrecompileReport
                      ? `Warm ${webgpuPrecompileReport.warmedCount}/${webgpuPrecompileReport.totalKernels}`
                      : 'Pre-compile'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onInjectAnomaly}
              className="inline-flex h-[32px] items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#111319] px-2.5 text-xs font-medium text-[#D6DAE6] whitespace-nowrap shrink-0 transition-colors hover:border-[#FF5516]/50 hover:text-[#FF9A70]"
              title="Inject a Q15 phase-drift anomaly into the lattice"
            >
              <Zap className="h-3.5 w-3.5 text-[#FF7A45]" />
              <span>Spike</span>
            </button>

            <button
              type="button"
              onClick={() => setTheaterMode((v) => !v)}
              className={`inline-flex h-[32px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                theaterMode
                  ? 'border-[#FF5516]/50 bg-[#FF5516]/15 text-[#FF9A70]'
                  : 'border-white/[0.09] bg-[#111319] text-[#D6DAE6] hover:border-white/25 hover:text-white'
              }`}
              title="Toggle full-width stage focus (T)"
            >
              {theaterMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{theaterMode ? 'Split View' : 'Focus Stage'}</span>
            </button>
          </div>
        </div>

        {/* Bottom Band: Interactive 4-Column Scientific Telemetry Rail */}
        <div className="grid grid-cols-2 divide-y divide-white/[0.06] sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          {/* Metric 1: Lattice Scale */}
          <button
            type="button"
            onClick={() => setDockTab('envelope')}
            className="group px-4 py-3 text-left transition-colors hover:bg-white/[0.02]"
            title="Inspect lattice envelope and tile scale"
          >
            <div className="text-[11px] font-medium text-[#858B9D] group-hover:text-[#B4BAC8]">
              Lattice Scale
            </div>
            <div className="mt-1 flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-[20px] leading-none font-semibold text-white">
                {effectiveQubits.toLocaleString()}
              </span>
              <span className="text-[11px] text-[#7E8494]">Q eff.</span>
            </div>
            <div className="mt-1.5 font-mono text-[11px] tabular-nums text-[#858B9D]">
              {tileCount} tiles · {activeModalityMeta.qubits}Q/tile
            </div>
          </button>

          {/* Metric 2: QPU Compute Saved */}
          <button
            type="button"
            onClick={() => setTelemetryMode('savings')}
            className="group border-l border-white/[0.06] px-4 py-3 text-left transition-colors hover:bg-white/[0.02] lg:border-l-0"
            title="Focus QPU Savings telemetry graph"
          >
            <div className="text-[11px] font-medium text-[#858B9D] group-hover:text-[#B4BAC8]">
              QPU Compute Saved
            </div>
            <div className="mt-1 flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-[20px] leading-none font-semibold text-emerald-400">
                {latestReport ? latestReport.savingsPct.toFixed(1) : '—'}
              </span>
              <span className="text-[11px] text-emerald-400/70">%</span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1 w-14 overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full bg-emerald-400 transition-all duration-300"
                  style={{ width: `${savingsPctVal}%` }}
                />
              </div>
              <span className="truncate font-mono text-[11px] tabular-nums text-[#858B9D]">
                {readbackSavedPct > 0 ? `−${readbackSavedPct}% bus` : 'prefix compact'}
              </span>
            </div>
          </button>

          {/* Metric 3: Divergent Tiles & RMSE */}
          <button
            type="button"
            onClick={() =>
              setStatusFilter((prev) => (prev === 'divergent' ? 'all' : 'divergent'))
            }
            className={`group px-4 py-3 text-left transition-colors hover:bg-white/[0.02] ${
              statusFilter === 'divergent' ? 'bg-[#FF5516]/[0.06]' : ''
            }`}
            title="Filter stage to divergent tiles"
          >
            <div className="text-[11px] font-medium text-[#858B9D] group-hover:text-[#B4BAC8]">
              Divergent Tiles
            </div>
            <div className="mt-1 flex items-baseline gap-1 font-mono tabular-nums">
              <span
                className={`text-[20px] leading-none font-semibold ${
                  statusCounts.divergent > 0 ? 'text-[#FF8C5A]' : 'text-white'
                }`}
              >
                {statusCounts.divergent}
              </span>
              <span className="text-[11px] text-[#7E8494]">/ {tileCount}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1 w-14 overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full bg-[#FF5516] transition-all duration-300"
                  style={{ width: `${divergentPct}%` }}
                />
              </div>
              <span className="truncate font-mono text-[11px] tabular-nums text-[#858B9D]">
                RMSE {latestReport ? latestReport.rmseQ15.toFixed(1) : '0.0'} Q15
              </span>
            </div>
          </button>

          {/* Metric 4: Regge & ER=EPR Integrity */}
          <button
            type="button"
            onClick={() => setDockTab('physics')}
            className="group border-l border-white/[0.06] px-4 py-3 text-left transition-colors hover:bg-white/[0.02] lg:border-l-0"
            title="Inspect Regge curvature and ER=EPR mesh integrity"
          >
            <div className="text-[11px] font-medium text-[#858B9D] group-hover:text-[#B4BAC8]">
              Regge & ER=EPR
            </div>
            <div className="mt-1 flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-[20px] leading-none font-semibold text-white">
                {erEprCheck.integrityPct.toFixed(1)}
              </span>
              <span className="text-[11px] text-[#7E8494]">%</span>
            </div>
            <div className="mt-1.5 font-mono text-[11px] tabular-nums text-[#858B9D]">
              R_p {reggeSnapshot.meanRicciScalar >= 0 ? '+' : ''}
              {reggeSnapshot.meanRicciScalar.toFixed(3)} ·{' '}
              {erEprCheck.integrityPct >= 95 ? 'Nominal' : 'Drift'}
            </div>
          </button>
        </div>

        {/* Collapsible Persistent WebGPU Pipeline Cache Strip */}
        {(showPipelinePanel || webgpuPrecompileStatus === 'compiling') && (
          <div className="border-t border-white/[0.07] bg-[#13161E] px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] tabular-nums">
                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                  <CheckCircle2
                    className={`h-3.5 w-3.5 ${
                      webgpuPrecompileStatus === 'ready'
                        ? 'text-emerald-400'
                        : webgpuPrecompileStatus === 'compiling'
                          ? 'text-amber-300'
                          : 'text-cyan-300'
                    }`}
                  />
                  Persistent WebGPU Pipeline Cache
                </span>
                <span aria-hidden="true" className="text-white/20">·</span>
                <span className="text-[#9BA1B0]">
                  {webgpuPrecompileReport
                    ? `${webgpuPrecompileReport.adapterName} · ${
                        webgpuPrecompileReport.supported
                          ? `${webgpuPrecompileReport.warmedCount}/${webgpuPrecompileReport.totalKernels} kernels warm · ${
                              webgpuPrecompileReport.persistedShaderModules
                            } IDB shader modules (${(
                              webgpuPrecompileReport.persistedShaderBytes / 1024
                            ).toFixed(1)} KB) · ${webgpuPrecompileReport.probeDispatchUs.toFixed(1)} µs probe`
                          : 'Q15 CPU parity verified (WebGPU unavailable)'
                      }`
                    : 'Compiling & saving WGSL shader modules to IndexedDB…'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onConnectWebGpuNodeToMesh && (
                  <button
                    type="button"
                    disabled={connectingWebGpuNode}
                    onClick={() => void onConnectWebGpuNodeToMesh()}
                    className="inline-flex h-7 items-center gap-1.5 rounded-md border border-cyan-400/35 bg-cyan-500/12 px-2.5 text-[11px] font-medium text-cyan-200 whitespace-nowrap transition-colors hover:bg-cyan-500/22 disabled:opacity-60"
                  >
                    <Network className="h-3 w-3" />
                    <span>{connectingWebGpuNode ? 'Connecting Node…' : 'Attach WebGPU Node to Mesh'}</span>
                  </button>
                )}
                {onPrecompileWebGpu && (
                  <button
                    type="button"
                    disabled={webgpuPrecompileStatus === 'compiling'}
                    onClick={() => void onPrecompileWebGpu(true)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#181A21] px-2.5 font-mono text-[11px] text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${webgpuPrecompileStatus === 'compiling' ? 'animate-spin' : ''}`}
                    />
                    <span>Re-compile</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPipelinePanel(false)}
                  className="inline-flex h-7 items-center rounded-md px-2 text-[11px] text-[#858B9D] transition-colors hover:text-white"
                >
                  Hide
                </button>
              </div>
            </div>

            {webgpuPrecompileReport && webgpuPrecompileReport.kernels.length > 0 && (
              <div className="mt-2.5 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-white/[0.07] bg-white/[0.07] sm:grid-cols-2 lg:grid-cols-4">
                {webgpuPrecompileReport.kernels.map((kernel) => {
                  const tone =
                    kernel.status === 'memory_hit' || kernel.status === 'storage_warmed'
                      ? 'text-emerald-400'
                      : kernel.status === 'compiled'
                        ? 'text-cyan-300'
                        : kernel.status === 'cpu_fallback'
                          ? 'text-[#9BA1B0]'
                          : 'text-rose-400';
                  const statusLabel =
                    kernel.status === 'memory_hit'
                      ? kernel.savedToIdbModuleStore
                        ? '● L1 + IDB'
                        : '● L1 Warm'
                      : kernel.status === 'storage_warmed'
                        ? '● IDB Hydrated'
                        : kernel.status === 'compiled'
                          ? `● IDB Saved ${kernel.compileMs}ms`
                          : kernel.status === 'cpu_fallback'
                            ? '● Q15 CPU'
                            : '✖ Error';
                  return (
                    <div
                      key={kernel.cacheKey}
                      className="flex items-center justify-between gap-2 bg-[#111319] px-3 py-2 font-mono text-[10.5px] tabular-nums"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#E4E7EF]">{kernel.label}</div>
                        <div className="truncate text-[10px] text-[#7E8494]">
                          {kernel.entryPoint} · {kernel.sourceHash.slice(0, 11)}
                        </div>
                      </div>
                      <span className={`shrink-0 font-medium ${tone}`}>{statusLabel}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Row 2: Hero 4D Constellation Stage + Tabbed Precision Workbench Rail */}
      <div
        className={`grid grid-cols-1 items-stretch gap-5 ${
          theaterMode ? 'lg:grid-cols-1' : 'lg:grid-cols-12'
        }`}
      >
        {/* Spatial 3D/2D Stage */}
        <section
          aria-label="4D quantum constellation viewport"
          className={`wb-studio-panel flex flex-col overflow-hidden rounded-xl border border-white/[0.085] bg-[#181A21]/92 ${
            theaterMode ? 'lg:col-span-1' : 'lg:col-span-8'
          }`}
        >
          {/* Stage Top Control Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-[#13161E] px-3.5 py-2.5 sm:px-4">
            {/* Calm Segmented Status Filter Tabs with Semantic Count Accents */}
            <div
              role="tablist"
              aria-label="Filter lattice tiles by status"
              className="no-scrollbar flex items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.07] bg-[#0B0D12] p-0.5"
            >
              {FILTER_OPTIONS.map((opt) => {
                const count = statusCounts[opt.id];
                const isActive = statusFilter === opt.id;
                const countTone =
                  opt.id === 'divergent' && count > 0
                    ? 'text-[#FF8C5A]'
                    : opt.id === 'resync' && count > 0
                      ? 'text-cyan-300'
                      : opt.id === 'anchored' && count > 0
                        ? 'text-emerald-300'
                        : opt.id === 'rolled_back' && count > 0
                          ? 'text-rose-300'
                          : isActive
                            ? 'text-[#D6DAE6]'
                            : 'text-[#6E7485]';

                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setStatusFilter(opt.id)}
                    className={`inline-flex h-[28px] items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-white/[0.11] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'text-[#8B91A2] hover:text-white'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className={`font-mono text-[10.5px] tabular-nums ${countTone}`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Right: Quick Tile Search + t-Slab Slice + 4D Explode */}
            <div className="flex flex-wrap items-center gap-2">
              {availableSlabs.length > 1 && (
                <div className="inline-flex items-center gap-1 rounded-md border border-white/[0.07] bg-[#0B0D12] px-1.5 py-0.5 font-mono text-[10.5px]">
                  <span className="px-1 text-[#6E7485]">Slab</span>
                  <button
                    type="button"
                    onClick={() => setSlabSliceT(null)}
                    className={`rounded px-1.5 py-0.5 transition-colors ${
                      effectiveSlabT === null
                        ? 'bg-white/[0.14] text-white'
                        : 'text-[#8C919F] hover:text-white'
                    }`}
                  >
                    All
                  </button>
                  {availableSlabs.slice(0, 6).map((tVal) => (
                    <button
                      key={tVal}
                      type="button"
                      onClick={() => setSlabSliceT(tVal)}
                      className={`rounded px-1.5 py-0.5 transition-colors tabular-nums ${
                        effectiveSlabT === tVal
                          ? 'bg-[#FF5516] text-white'
                          : 'text-[#8C919F] hover:text-white'
                      }`}
                    >
                      t{tVal}
                    </button>
                  ))}
                </div>
              )}

              {viewMode3D && availableSlabs.length > 1 && effectiveSlabT === null && (
                <label
                  title="Explode 4D temporal t-slabs vertically to inspect parallel spacetime layers"
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.07] bg-[#0B0D12] px-2 py-1 font-mono text-[10.5px] text-[#9AA0B0] tabular-nums"
                >
                  <Layers className="h-3 w-3 text-cyan-400" />
                  <span className="hidden xl:inline">4D Explode</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(slabExplode * 100)}
                    onChange={(e) => setSlabExplode(Number(e.target.value) / 100)}
                    aria-label="4D temporal slab vertical separation"
                    className="h-1 w-14 cursor-pointer accent-[#22D3EE]"
                  />
                  <span className="w-7 text-right text-cyan-300">
                    {Math.round(slabExplode * 100)}%
                  </span>
                </label>
              )}

              <form onSubmit={handleTileJumpSubmit} className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2 h-3 w-3 text-[#6E7485]" />
                <input
                  type="text"
                  inputMode="numeric"
                  value={tileSearchInput}
                  onChange={(e) => setTileSearchInput(e.target.value)}
                  placeholder="Jump #id"
                  aria-label="Jump to tile ID"
                  className="h-[30px] w-[86px] rounded-md border border-white/[0.08] bg-[#0B0D12] pl-6 pr-2 font-mono text-[11px] text-white placeholder:text-[#6E7485] focus:border-[#FF5516]/60 focus:outline-none"
                />
              </form>
            </div>
          </div>

          {/* Unobstructed 3D WebGL / 2D Matrix Canvas */}
          <div className="relative flex-1 bg-[#07070A]">
            <ConstellationCanvas
              tiles={tiles}
              selectedTileId={selectedTile?.tileId ?? null}
              onSelectTile={(id) => handleSelectAndFocus(id, false)}
              statusFilter={statusFilter}
              viewMode3D={viewMode3D}
              epsQ15={envelope.epsQ15}
              maxResyncTicks={envelope.maxResyncTicks}
              slabSliceT={effectiveSlabT}
              slabExplode={effectiveSlabT === null ? slabExplode : 0}
              autoOrbit={autoOrbit}
              snapshotSeq={snapshotSeq}
              onSnapshotReady={handleSnapshotReady}
              hideInternalHud
              externalCameraCommand={cameraCmd}
              externalRicciOverlay={ricciOverlay}
              heightClass={
                theaterMode
                  ? 'h-[58vh] sm:h-[66vh] min-h-[440px]'
                  : 'h-[360px] sm:h-[440px] lg:h-[520px]'
              }
            />
          </div>

          {/* Stage Footer: Legend + Camera Controls + Ricci + Snapshot */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.07] bg-[#13161E] px-3.5 py-2.5 sm:px-4">
            {/* Static Legend (switches cleanly between Status and Ricci Heatmap scale) */}
            {ricciOverlay ? (
              <div className="flex items-center gap-2 font-mono text-[10.5px] text-[#9AA0B0]">
                <span className="text-amber-300">Ricci Curvature Scale</span>
                <span className="text-[#6E7485]">Flat</span>
                <span
                  aria-hidden="true"
                  className="h-2 w-24 rounded-sm"
                  style={{
                    background:
                      'linear-gradient(90deg, rgb(46,204,230) 0%, rgb(180,150,115) 55%, rgb(255,90,46) 100%)',
                  }}
                />
                <span className="text-[#FF8C5A]">High Deficit</span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px] text-[#9AA0B0]">
                <span className="inline-flex items-center gap-1.5 text-white">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D4D4DC]" aria-hidden="true" />
                  Nominal
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#FF8C5A]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#FF5516]" aria-hidden="true" />
                  Divergent
                </span>
                <span className="inline-flex items-center gap-1.5 text-amber-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                  Resync
                </span>
                <span className="inline-flex items-center gap-1.5 text-emerald-400">
                  <span className="h-1.5 w-1.5 rotate-45 bg-emerald-400" aria-hidden="true" />
                  50Q Anchor
                </span>
                <span className="inline-flex items-center gap-1.5 text-rose-400">
                  <span className="h-1.5 w-1.5 rounded-[2px] bg-rose-400" aria-hidden="true" />
                  Rollback
                </span>
              </div>
            )}

            {/* Camera Presets + Orbit + Ricci + PNG Export */}
            <div className="flex flex-wrap items-center gap-1 font-mono text-[10.5px]">
              {viewMode3D && (
                <>
                  {(['perspective', 'top', 'front'] as CameraPreset[]).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => issueCameraCommand(preset)}
                      className={`min-h-[30px] rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                        activeCameraPreset === preset
                          ? 'bg-[#FF5516] font-medium text-white'
                          : 'text-[#9AA0B0] hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      {preset === 'top' ? 'Top' : preset === 'front' ? 'Front' : 'Persp'}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => issueCameraCommand('focus')}
                    disabled={!selectedTile}
                    title="Fly camera to selected tile (F)"
                    className={`inline-flex min-h-[30px] items-center gap-1 rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                      activeCameraPreset === 'focus'
                        ? 'bg-white/[0.15] text-white'
                        : 'text-[#9AA0B0] hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                    Focus
                  </button>
                  <button
                    type="button"
                    onClick={() => setAutoOrbit((v) => !v)}
                    title="Toggle smooth camera auto-orbit"
                    className={`inline-flex min-h-[30px] items-center gap-1 rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                      autoOrbit
                        ? 'border border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                        : 'text-[#9AA0B0] hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <Orbit className="h-3 w-3" />
                    Orbit
                  </button>
                  <button
                    type="button"
                    onClick={() => issueCameraCommand('reset')}
                    title="Reset camera angle (R)"
                    className="min-h-[30px] rounded px-2 py-1 text-[#9AA0B0] transition-colors hover:bg-white/[0.06] hover:text-white whitespace-nowrap shrink-0"
                  >
                    Reset
                  </button>
                  <span className="mx-0.5 hidden h-3.5 w-px bg-white/[0.12] sm:inline-block" aria-hidden="true" />
                </>
              )}

              <button
                type="button"
                onClick={() => setRicciOverlay((v) => !v)}
                title="Toggle Regge Ricci curvature heatmap overlay (G)"
                className={`min-h-[30px] rounded border px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                  ricciOverlay
                    ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                    : 'border-white/[0.08] bg-transparent text-[#9AA0B0] hover:border-white/20 hover:text-white'
                }`}
              >
                Ricci {ricciOverlay ? 'ON' : 'OFF'}
              </button>

              <button
                type="button"
                onClick={() => setSnapshotSeq((s) => s + 1)}
                title="Download crisp PNG snapshot of the current 4D lattice frame"
                className="inline-flex min-h-[30px] items-center gap-1 rounded border border-white/[0.08] bg-transparent px-2 py-1 text-[#9AA0B0] transition-colors hover:border-white/20 hover:text-white whitespace-nowrap shrink-0"
              >
                <Camera className="h-3 w-3" />
                {snapshotFeedback ?? 'PNG'}
              </button>

              <button
                type="button"
                onClick={() => setTheaterMode((v) => !v)}
                title="Toggle Theater Mode (T)"
                className={`hidden lg:inline-flex min-h-[30px] items-center gap-1 rounded border px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                  theaterMode
                    ? 'border-[#FF5516]/60 bg-[#FF5516] text-white'
                    : 'border-white/[0.08] bg-transparent text-[#9AA0B0] hover:border-white/20 hover:text-white'
                }`}
              >
                {theaterMode ? (
                  <Minimize2 className="h-3 w-3" />
                ) : (
                  <Maximize2 className="h-3 w-3" />
                )}
                {theaterMode ? 'Exit' : 'Expand'}
              </button>
            </div>
          </div>
        </section>

        {/* Tabbed Precision Workbench Rail (Envelope | Inspector + Hotlist | Physics & QEC) */}
        <aside
          aria-label="Viewport precision inspector and envelope controls"
          className={`wb-studio-panel flex flex-col overflow-hidden rounded-xl border border-white/[0.085] bg-[#181A21]/92 ${
            theaterMode ? 'lg:col-span-1' : 'lg:col-span-4 lg:max-h-[626px]'
          }`}
        >
          {/* 3-Tab Switcher */}
          <div
            role="tablist"
            aria-label="Inspector tabs"
            className="grid grid-cols-3 border-b border-white/[0.07] bg-[#13161E]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === 'inspector'}
              onClick={() => setDockTab('inspector')}
              className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 border-b-2 px-2 font-mono text-[11px] font-medium transition-colors whitespace-nowrap ${
                dockTab === 'inspector'
                  ? 'border-[#FF5516] bg-[#13151B] text-white'
                  : 'border-transparent text-[#8C919F] hover:text-white'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" />
              Inspector
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === 'envelope'}
              onClick={() => setDockTab('envelope')}
              className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 border-b-2 px-2 font-mono text-[11px] font-medium transition-colors whitespace-nowrap ${
                dockTab === 'envelope'
                  ? 'border-[#FF5516] bg-[#13151B] text-white'
                  : 'border-transparent text-[#8C919F] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Envelope
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === 'physics'}
              onClick={() => setDockTab('physics')}
              className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 border-b-2 px-2 font-mono text-[11px] font-medium transition-colors whitespace-nowrap ${
                dockTab === 'physics'
                  ? 'border-[#FF5516] bg-[#13151B] text-white'
                  : 'border-transparent text-[#8C919F] hover:text-white'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Physics
            </button>
          </div>

          {/* Tab Panel Content */}
          <div className="flex-1 overflow-y-auto p-4">
            {dockTab === 'inspector' && (
              <div className="space-y-4">
                {/* Selected Tile Header & Quick Jump Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#7E8494]">
                      Selected Tile Register
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 font-mono text-sm font-semibold text-white tabular-nums">
                      <span>{selectedTile ? `Tile #${selectedTile.tileId}` : 'None'}</span>
                      {selectedTile && (
                        <span
                          className={`text-[11px] font-normal capitalize ${
                            selectedTile.status === 'divergent'
                              ? 'text-[#FF8C5A]'
                              : selectedTile.status === 'anchored'
                              ? 'text-emerald-400'
                              : selectedTile.status === 'resync'
                              ? 'text-amber-300'
                              : selectedTile.status === 'rolled_back'
                              ? 'text-rose-400'
                              : 'text-[#8C919F]'
                          }`}
                        >
                          · {selectedTile.status.replace('_', ' ')}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={selectWorstTile}
                      className="min-h-[30px] rounded-md border border-white/[0.1] bg-[#0B0D12] px-2 py-1 font-mono text-[10.5px] text-[#C8CCD8] hover:border-[#FF5516]/50 hover:text-white whitespace-nowrap shrink-0"
                    >
                      Worst
                    </button>
                    <button
                      type="button"
                      onClick={selectNextAnchor}
                      className="min-h-[30px] rounded-md border border-white/[0.1] bg-[#0B0D12] px-2 py-1 font-mono text-[10.5px] text-emerald-300 hover:border-emerald-400/40 hover:text-emerald-200 whitespace-nowrap shrink-0"
                    >
                      Next 50Q
                    </button>
                  </div>
                </div>

                {selectedTile ? (
                  <>
                    {/* Bound Proximity Gauge */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                        <span className="text-[#8C919F]">Envelope Bound Proximity</span>
                        <span
                          className={
                            boundRatioPct >= 100
                              ? 'font-semibold text-[#FF8C5A]'
                              : boundRatioPct >= 75
                              ? 'text-amber-300'
                              : 'text-emerald-400'
                          }
                        >
                          {boundRatioPct}% of {envelope.epsQ15} Q15
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                        <div
                          className={`h-full transition-all duration-150 ${
                            boundRatioPct >= 100
                              ? 'bg-[#FF5516]'
                              : boundRatioPct >= 75
                              ? 'bg-amber-400'
                              : 'bg-emerald-400'
                          }`}
                          style={{ width: `${Math.min(100, boundRatioPct)}%` }}
                        />
                      </div>
                    </div>

                    {/* Flat 2-Col Key/Value Register Grid */}
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-y border-white/[0.06] py-3 font-mono text-[11.5px] tabular-nums">
                      <div>
                        <dt className="text-[10px] text-[#7E8494]">4D Coord (x,y,z,t)</dt>
                        <dd className="text-white">({selectedTile.coord.join(', ')})</dd>
                      </div>
                      <div>
                        <dt className="text-[10px] text-[#7E8494]">Anchor Source</dt>
                        <dd className="text-emerald-300">
                          {selectedTile.anchorSourceQubit !== null
                            ? `QPU Qubit #${selectedTile.anchorSourceQubit}`
                            : 'JEPA Projected'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] text-[#7E8494]">Predicted / Actual</dt>
                        <dd className="text-white">
                          {selectedTile.predQ15} / {selectedTile.actualQ15}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] text-[#7E8494]">|Residual| Q15</dt>
                        <dd
                          className={
                            selectedResidual > envelope.epsQ15 ? 'font-semibold text-[#FF8C5A]' : 'text-white'
                          }
                        >
                          {selectedResidual} Q15
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] text-[#7E8494]">Clamped Delta</dt>
                        <dd className="text-white">{selectedTile.clampedDeltaQ15} Q15</dd>
                      </div>
                      <div>
                        <dt className="text-[10px] text-[#7E8494]">Resync Horizon</dt>
                        <dd className="text-white">
                          {selectedTile.ticksSinceAnchor} / {envelope.maxResyncTicks} ticks
                        </dd>
                      </div>
                    </dl>
                  </>
                ) : (
                  <p className="font-mono text-xs text-[#8C919F]">
                    Select any tile in the 4D lattice to inspect its Q15 register.
                  </p>
                )}

                {/* Top-5 Hottest Divergent Tiles Live Triage Watchlist */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#7E8494]">
                      <Flame className="h-3 w-3 text-[#FF5516]" />
                      Top Divergent Watchlist
                    </span>
                    <span className="font-mono text-[10px] text-[#6E7485]">Click to focus</span>
                  </div>
                  <div className="divide-y divide-white/[0.05] rounded-lg border border-white/[0.06] bg-[#0D0F14]">
                    {hotTiles.map(({ tile, residual }) => {
                      const pct = Math.min(100, Math.round((residual / Math.max(1, envelope.epsQ15)) * 100));
                      const isSel = selectedTile?.tileId === tile.tileId;
                      return (
                        <button
                          key={tile.tileId}
                          type="button"
                          onClick={() => handleSelectAndFocus(tile.tileId, true)}
                          className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left font-mono text-[11px] tabular-nums transition-colors ${
                            isSel
                              ? 'bg-[#FF5516]/15 text-white'
                              : 'text-[#C8CCD8] hover:bg-white/[0.04] hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-semibold text-white">#{tile.tileId}</span>
                            <span
                              className={`text-[10px] font-medium uppercase ${
                                tile.status === 'divergent'
                                  ? 'text-[#FF8C5A]'
                                  : tile.status === 'resync'
                                  ? 'text-amber-300'
                                  : tile.status === 'rolled_back'
                                  ? 'text-rose-400'
                                  : 'text-emerald-400'
                              }`}
                            >
                              {tile.status === 'divergent'
                                ? 'DIV'
                                : tile.status === 'resync'
                                ? 'RSY'
                                : tile.status === 'rolled_back'
                                ? 'RBK'
                                : 'NOM'}
                            </span>
                            <span className="truncate text-[10px] text-[#6E7485]">
                              ({tile.coord[0]},{tile.coord[1]},{tile.coord[2]},t{tile.coord[3]})
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={
                                residual > envelope.epsQ15 ? 'text-[#FF8C5A]' : 'text-[#9AA0B0]'
                              }
                            >
                              {residual} Q15
                            </span>
                            <span className="w-9 text-right text-[10px] text-[#6E7485]">{pct}%</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {dockTab === 'envelope' && (
              <div className="space-y-4">
                {/* Hardware Modality & Fault Injection (Viewport-specific controls not in global bar) */}
                <div className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#7E8494]">
                    QPU Modality &amp; Stress Injection
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {MODALITY_OPTIONS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onChangeModality(m.id)}
                        className={`min-h-[34px] rounded-md border px-2 font-mono text-[11px] transition-colors whitespace-nowrap ${
                          modality === m.id
                            ? 'border-[#FF5516] bg-[#FF5516] font-semibold text-white'
                            : 'border-white/[0.08] bg-[#0B0D12] text-[#C8CCD8] hover:border-white/20 hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={onToggleCrosstalk}
                      className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md border px-2 font-mono text-[11px] transition-colors whitespace-nowrap ${
                        crosstalkActive
                          ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                          : 'border-white/[0.08] bg-[#0B0D12] text-[#9AA0B0] hover:border-white/20 hover:text-white'
                      }`}
                    >
                      <Radio className="h-3.5 w-3.5" />
                      Crosstalk {crosstalkActive ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={onInjectAnomaly}
                      className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md border border-[#FF5516]/40 bg-[#FF5516]/12 px-2 font-mono text-[11px] font-medium text-[#FF8C5A] transition-colors hover:bg-[#FF5516]/20 hover:text-white whitespace-nowrap"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      Spike Anomaly
                    </button>
                  </div>
                </div>

                {/* Envelope Preset Strip */}
                <div className="space-y-1.5 border-t border-white/[0.06] pt-3.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#7E8494]">
                    Envelope Profile Preset
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'tight', label: 'Tight' },
                        { id: 'balanced', label: 'Balanced' },
                        { id: 'throughput', label: 'Throughput' },
                      ] as const
                    ).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onApplyPreset(preset.id)}
                        className={`min-h-[34px] rounded-md border px-2 font-mono text-[11px] whitespace-nowrap transition-colors ${
                          activePresetKey === preset.id
                            ? 'border-[#FF5516] bg-[#FF5516] font-semibold text-white'
                            : 'border-white/[0.08] bg-[#0B0D12] text-[#C8CCD8] hover:border-white/20 hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live Q15 Bound & Drift Sliders */}
                <div className="space-y-3.5 border-y border-white/[0.06] py-3.5">
                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-[#9AA0B0]">eps_q15 (Deviation Bound)</span>
                      <span className="font-semibold text-white">{envelope.epsQ15}</span>
                    </div>
                    <input
                      type="range"
                      min={24}
                      max={320}
                      step={4}
                      value={envelope.epsQ15}
                      onChange={(e) => onUpdateEnvelope({ epsQ15: Number(e.target.value) })}
                      aria-label="Deviation bound eps_q15"
                      className="w-full cursor-pointer accent-[#FF5516]"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-[#9AA0B0]">max_delta_q15 (Step Velocity)</span>
                      <span className="font-semibold text-white">{envelope.maxDeltaQ15}</span>
                    </div>
                    <input
                      type="range"
                      min={16}
                      max={200}
                      step={4}
                      value={envelope.maxDeltaQ15}
                      onChange={(e) => onUpdateEnvelope({ maxDeltaQ15: Number(e.target.value) })}
                      aria-label="Step velocity max_delta_q15"
                      className="w-full cursor-pointer accent-[#FF5516]"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-[#9AA0B0]">max_resync_ticks (Horizon)</span>
                      <span className="font-semibold text-white">{envelope.maxResyncTicks}</span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={64}
                      step={2}
                      value={envelope.maxResyncTicks}
                      onChange={(e) => onUpdateEnvelope({ maxResyncTicks: Number(e.target.value) })}
                      aria-label="Resync horizon max_resync_ticks"
                      className="w-full cursor-pointer accent-[#FF5516]"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-[#9AA0B0]">Hardware Drift Intensity</span>
                      <span
                        className={`font-semibold ${
                          driftIntensity > 0.65 ? 'text-amber-300' : 'text-cyan-300'
                        }`}
                      >
                        {Math.round(driftIntensity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={Math.round(driftIntensity * 100)}
                      onChange={(e) => onChangeDriftIntensity(Number(e.target.value) / 100)}
                      aria-label="Hardware drift intensity"
                      className="w-full cursor-pointer accent-[#22D3EE]"
                    />
                  </div>
                </div>

                {/* Active 4D Tile Count */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[#7E8494]">
                    <span>Active 4D Tiles</span>
                    <span className="text-[#9AA0B0] tabular-nums">
                      {effectiveQubits.toLocaleString()}Q eff.
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {TILE_COUNT_OPTIONS.map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => onChangeTileCount(cnt)}
                        className={`min-h-[34px] rounded-md border font-mono text-[11px] tabular-nums transition-colors ${
                          tileCount === cnt
                            ? 'border-[#FF5516] bg-[#FF5516] font-semibold text-white'
                            : 'border-white/[0.08] bg-[#0B0D12] text-[#9AA0B0] hover:border-white/20 hover:text-white'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Coupling Regime */}
                <div className="space-y-1.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#7E8494]">
                    Coupling Regime
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {REGIME_OPTIONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => onChangeRegime(r)}
                        className={`min-h-[34px] rounded-md border font-mono text-[11px] capitalize transition-colors ${
                          regime === r
                            ? 'border-[#FF5516] bg-[#FF5516] font-semibold text-white'
                            : 'border-white/[0.08] bg-[#0B0D12] text-[#9AA0B0] hover:border-white/20 hover:text-white'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {dockTab === 'physics' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#7E8494]">
                      Discrete Quantum Geometry
                    </div>
                    <div className="mt-0.5 font-display text-sm font-semibold text-white">
                      Regge Gravity & ER=EPR Monitor
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRicciOverlay((v) => !v)}
                    className={`min-h-[30px] rounded-md border px-2.5 font-mono text-[10.5px] transition-colors whitespace-nowrap shrink-0 ${
                      ricciOverlay
                        ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                        : 'border-white/[0.1] bg-[#0B0D12] text-[#C8CCD8] hover:text-white'
                    }`}
                  >
                    {ricciOverlay ? 'Heatmap ON' : 'Show Heatmap'}
                  </button>
                </div>

                <dl className="divide-y divide-white/[0.06] border-y border-white/[0.06] font-mono text-[11.5px] tabular-nums">
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-[#8C919F]">Regge Action S_R</dt>
                    <dd className="font-semibold text-white">
                      {reggeSnapshot.totalAction.toFixed(3)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-[#8C919F]">Mean Ricci Scalar R_p</dt>
                    <dd
                      className={
                        Math.abs(reggeSnapshot.meanRicciScalar) > 0.35
                          ? 'font-semibold text-amber-300'
                          : 'text-white'
                      }
                    >
                      {reggeSnapshot.meanRicciScalar >= 0 ? '+' : ''}
                      {reggeSnapshot.meanRicciScalar.toFixed(3)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-[#8C919F]">Max Curved Strut</dt>
                    <dd className="text-white">
                      {reggeSnapshot.maxCurvatureCurvedLink.toFixed(3)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-[#8C919F]">ER=EPR Integrity (64 pairs)</dt>
                    <dd
                      className={`font-semibold ${
                        erEprCheck.integrityPct >= 95 ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {erEprCheck.integrityPct.toFixed(1)}% (
                      {erEprCheck.sampledPairs - erEprCheck.failedPairs}/{erEprCheck.sampledPairs})
                    </dd>
                  </div>
                </dl>

                {/* Zeno Step Horizon Meter */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-[#9AA0B0]">Quantum Zeno Cycle Horizon</span>
                    <span
                      className={
                        reggeSnapshot.zenoAdmissible ? 'text-emerald-300' : 'text-rose-400'
                      }
                    >
                      {estimatedCycleNs} / {reggeSnapshot.zenoHorizonBoundNs * 2} ns
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      className={`h-full transition-all ${
                        reggeSnapshot.zenoAdmissible ? 'bg-cyan-400' : 'bg-rose-500'
                      }`}
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (estimatedCycleNs / Math.max(1, reggeSnapshot.zenoHorizonBoundNs * 2)) *
                              100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                  <div className="font-mono text-[10.5px] text-[#7E8494]">
                    {reggeSnapshot.zenoAdmissible
                      ? 'Admissible: QEC feedback cycle stays strictly inside the 2·t₀ Zeno coherence ceiling.'
                      : 'Warning: Cycle latency approaches Zeno ceiling — tighten drift or circuit depth.'}
                  </div>
                </div>

                <div className="rounded-lg border border-white/[0.06] bg-[#0D0F14] p-3 font-mono text-[10.5px] leading-relaxed text-[#8C919F]">
                  <span className="text-white">Wormhole Struts:</span>{' '}
                  {crosstalkActive
                    ? 'Elevated ZZ crosstalk active — orange ER=EPR edges show stressed syndrome transport paths.'
                    : 'Nominal lattice topology — toggle Crosstalk or Spike Anomaly in the top bar to stress curvature.'}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Row 3: Lower Analytical Telemetry Row (WebGPU Telemetry + Speculative Decoding) */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        {/* Left: WebGPU Pipeline Telemetry with 3 analytical views */}
        <section
          aria-label="WebGPU pipeline telemetry graph"
          className="wb-studio-panel rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5 lg:col-span-7"
        >
          <WebGpuTelemetryGraph
            title="WebGPU Pipeline Telemetry"
            subtitle={
              latestReport
                ? `${latestReport.totalTiles} tiles · ${(latestReport.executionUs / 1000).toFixed(2)} ms/tick · ${latestReport.readbackBytes} B compacted`
                : 'Awaiting WebGPU pipeline telemetry frames'
            }
            ticks={telemetryTicks}
            series={telemetrySeries}
            yUnit={
              telemetryMode === 'savings'
                ? '%'
                : telemetryMode === 'latency'
                ? 'ms'
                : 'KB'
            }
            fixedYDomain={telemetryMode === 'savings' ? [0, 100] : undefined}
            height={190}
            defaultSmoothingMode="ema"
            defaultSmoothingStrength={0.62}
            headerRight={
              <div className="inline-flex items-center rounded-md border border-white/[0.08] bg-[#0B0D12] p-0.5 font-mono text-[10.5px]">
                <button
                  type="button"
                  onClick={() => setTelemetryMode('savings')}
                  className={`rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    telemetryMode === 'savings'
                      ? 'bg-[#FF5516] font-semibold text-white'
                      : 'text-[#8C919F] hover:text-white'
                  }`}
                >
                  Savings & Drift
                </button>
                <button
                  type="button"
                  onClick={() => setTelemetryMode('latency')}
                  className={`rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    telemetryMode === 'latency'
                      ? 'bg-[#FF5516] font-semibold text-white'
                      : 'text-[#8C919F] hover:text-white'
                  }`}
                >
                  Latency
                </button>
                <button
                  type="button"
                  onClick={() => setTelemetryMode('bandwidth')}
                  className={`rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    telemetryMode === 'bandwidth'
                      ? 'bg-[#FF5516] font-semibold text-white'
                      : 'text-[#8C919F] hover:text-white'
                  }`}
                >
                  Readback
                </button>
              </div>
            }
          />
        </section>

        {/* Right: Interactive Quantum Speculative Decoding (Top-4 Syndrome Futures) */}
        <section
          aria-label="Quantum speculative decoding branches"
          className="wb-studio-panel flex flex-col justify-between rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5 lg:col-span-5"
        >
          <div>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-white">
                  <Sparkles className="h-3.5 w-3.5 text-[#FF5516]" />
                  Speculative Syndrome Futures
                </h3>
                <p className="mt-0.5 font-mono text-[10.5px] text-[#8C919F]">
                  Top-4 branch prediction with deterministic Q15 rollback
                </p>
              </div>
              {statusCounts.rolled_back > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setStatusFilter((cur) => (cur === 'rolled_back' ? 'all' : 'rolled_back'))
                  }
                  className={`rounded-md border px-2 py-1 font-mono text-[10.5px] transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === 'rolled_back'
                      ? 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                      : 'border-rose-400/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                  }`}
                >
                  {statusFilter === 'rolled_back'
                    ? 'Showing Rollbacks'
                    : `Filter ${statusCounts.rolled_back} Rollback`}
                </button>
              )}
            </div>

            {latestReport && latestReport.branches.length > 0 ? (
              <div className="space-y-2">
                {latestReport.branches.map((br, idx) => {
                  const pct = Math.min(100, Math.round((br.probabilityQ15 / 32768) * 100));
                  const isHovered = hoveredBranchIdx === idx;
                  return (
                    <div
                      key={br.branchId}
                      onMouseEnter={() => setHoveredBranchIdx(idx)}
                      onMouseLeave={() => setHoveredBranchIdx(null)}
                      className={`rounded-lg border px-3 py-2 transition-colors ${
                        br.committed
                          ? 'border-emerald-500/35 bg-emerald-500/[0.06]'
                          : isHovered
                          ? 'border-white/15 bg-white/[0.03]'
                          : 'border-white/[0.06] bg-[#0D0F14]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                        <span className="truncate font-medium text-white">
                          B{br.branchId} · {br.syndromePattern}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[#9AA0B0]">{pct}%</span>
                          <span
                            className={
                              br.committed
                                ? 'font-semibold text-emerald-400'
                                : br.rolledBack
                                ? 'text-rose-400'
                                : 'text-[#6E7485]'
                            }
                          >
                            {br.committed ? 'Committed' : br.rolledBack ? 'Rolled Back' : 'Pruned'}
                          </span>
                        </div>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className={`h-full transition-all duration-200 ${
                            br.committed ? 'bg-emerald-400' : 'bg-[#4B5263]'
                          }`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex h-[180px] items-center justify-center rounded-lg border border-white/[0.06] bg-[#0D0F14] font-mono text-[11px] text-[#8C919F]">
                Press Live or Step to evaluate top-4 syndrome futures…
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 font-mono text-[10.5px] text-[#7E8494] tabular-nums">
            <span>
              Committed:{' '}
              <strong className="text-white">
                {latestReport?.branches.find((b) => b.committed)?.syndromePattern ?? '—'}
              </strong>
            </span>
            <span>
              Rollbacks:{' '}
              <strong
                className={
                  (latestReport?.rollbackCount ?? 0) > 0 ? 'text-rose-400' : 'text-emerald-400'
                }
              >
                {latestReport?.rollbackCount ?? 0}
              </strong>
            </span>
          </div>
        </section>
      </div>

      {/* Subtle Desktop Keyboard Shortcuts Footer */}
      <div className="hidden items-center justify-between border-t border-white/[0.05] pt-2 font-mono text-[10px] text-[#6E7485] lg:flex">
        <span>
          Shortcuts: <kbd className="text-[#9AA0B0]">Space</kbd> Play/Pause ·{' '}
          <kbd className="text-[#9AA0B0]">1/2/3</kbd> Camera ·{' '}
          <kbd className="text-[#9AA0B0]">F</kbd> Focus Tile ·{' '}
          <kbd className="text-[#9AA0B0]">R</kbd> Reset ·{' '}
          <kbd className="text-[#9AA0B0]">G</kbd> Ricci Heatmap ·{' '}
          <kbd className="text-[#9AA0B0]">T</kbd> Theater
        </span>
        <span>Drag to orbit · Scroll to zoom · Click any node to inspect</span>
      </div>
    </div>
  );
};
