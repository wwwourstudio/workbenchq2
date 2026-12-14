import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Box,
  Camera,
  CheckCircle2,
  Cpu,
  Crosshair,
  Flame,
  GitBranch,
  Grid2x2,
  HelpCircle,
  Layers,
  Maximize2,
  MessageSquare,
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
  X,
  Zap,
} from 'lucide-react';
import {
  computeReggeCurvature,
  verifyErEprMeshIntegrity,
} from '../engine/formalMath';
import type { WebGpuPrecompileReport } from '../engine/webgpuPipelineCache';
import {
  type ChatKnowledgeAttachment,
  ComputeBackendKind,
  CouplingRegime,
  GateEnvelope,
  ModalityKind,
  type NavTab,
  StepBatchReport,
  TileFrame4D,
  TileStatus,
} from '../types/workbench';
import { CameraPreset, ConstellationCanvas } from './ConstellationCanvas';
import { LatticeExperimentPanel } from './LatticeExperimentPanel';
import { QuantumHeroHeader } from './QuantumHeroHeader';
import { MobileAccordion, MobileVisualizerFrame } from './mobile/MobilePrimitives';
import {
  LATTICE_LEVERS,
  type LatticeExperimentResult,
  type LatticeLever,
} from '../engine/latticeExperiment';
import { TelemetrySeriesConfig, WebGpuTelemetryGraph } from './WebGpuTelemetryGraph';
import { SurpriseSpacetimePanel } from './universe/SurpriseSpacetimePanel';
import { UniverseGymPanel } from './universe/UniverseGymPanel';
import type { UniverseGymRun, UniverseSpec } from '../engine/universeGym';
import type { FreeWillFrame, UniverseLink } from '../engine/surpriseSpacetime';

export interface UniverseModelProps {
  universe: UniverseSpec | null;
  gymRuns: UniverseGymRun[];
  universeLinks: UniverseLink[];
  gymRunning: boolean;
  gymProgress: number;
  gymSavedAt?: number | null;
  envelope?: { epsQ15: number; maxDeltaQ15: number };
  surpriseFrames: FreeWillFrame[];
  surpriseHistory: number[];
  dynamicsPredictor?: { enabled: boolean; samples: number; periodTicks: number | null };
  onToggleDynamics?: (enabled: boolean) => void;
  onLoadUniverse: (seed: number | null) => void;
  onRunGym: (opts: { count: number; ticks: number; baseSeed: number }) => void;
}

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
  onRunExperiment?: (lever: LatticeLever, ticksPerArm: number) => Promise<LatticeExperimentResult>;
  onApplyLever?: (lever: LatticeLever) => void;
  wgpuAdapterName: string | null;
  webgpuPrecompileStatus?: 'idle' | 'compiling' | 'ready' | 'cpu_fallback';
  webgpuPrecompileReport?: WebGpuPrecompileReport | null;
  onPrecompileWebGpu?: (forceRecompile?: boolean) => Promise<unknown> | void;
  onConnectWebGpuNodeToMesh?: () => Promise<unknown> | void;
  connectingWebGpuNode?: boolean;
  universeModel?: UniverseModelProps;
  fleetNodesCount?: number;
  fleetOnlineCount?: number;
  activeMeshName?: string | null;
  onNavigateTab?: (tab: NavTab) => void;
  onDiscussInChat?: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
  onShowToast?: (msg: string) => void;
}

type DockTab = 'envelope' | 'inspector' | 'physics' | 'gym';
type TelemetryMode = 'savings' | 'latency' | 'bandwidth';

const GUIDE_DISMISSED_KEY = 'wb_viewport_guide_dismissed_v1';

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

const REGIME_OPTIONS: Array<{ id: CouplingRegime; label: string }> = [
  { id: 'local', label: 'Local' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'chaotic', label: 'Chaotic' },
];

const TILE_COUNT_OPTIONS = [64, 128, 256, 512];

function formatTileStatusLabel(status: TileStatus): string {
  if (status === 'divergent') return 'Divergent';
  if (status === 'resync') return 'Resync';
  if (status === 'anchored') return 'Anchored';
  if (status === 'rolled_back') return 'Rollback';
  return 'Nominal';
}

function tileStatusTone(status: TileStatus): string {
  if (status === 'divergent') return 'text-emphasis';
  if (status === 'resync') return 'text-amber-300';
  if (status === 'anchored') return 'text-emerald-400';
  if (status === 'rolled_back') return 'text-rose-400';
  return 'text-[#9BA1B0]';
}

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
  onRunExperiment,
  onApplyLever,
  wgpuAdapterName,
  webgpuPrecompileStatus = 'idle',
  webgpuPrecompileReport = null,
  onPrecompileWebGpu,
  onConnectWebGpuNodeToMesh,
  connectingWebGpuNode = false,
  universeModel,
  fleetNodesCount = 0,
  fleetOnlineCount = 0,
  activeMeshName = null,
  onNavigateTab,
  onDiscussInChat,
  onShowToast,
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
  const [tileSearchError, setTileSearchError] = useState<string | null>(null);
  const [hoveredBranchIdx, setHoveredBranchIdx] = useState<number | null>(null);
  const [showPipelinePanel, setShowPipelinePanel] = useState<boolean>(false);
  const [showGuide, setShowGuide] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(GUIDE_DISMISSED_KEY) !== '1';
    } catch {
      return true;
    }
  });

  const dismissGuide = useCallback(() => {
    setShowGuide(false);
    try {
      window.localStorage.setItem(GUIDE_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage failures
    }
  }, []);

  const toggleGuide = useCallback(() => {
    setShowGuide((prev) => {
      const next = !prev;
      try {
        if (next) {
          window.localStorage.removeItem(GUIDE_DISMISSED_KEY);
        } else {
          window.localStorage.setItem(GUIDE_DISMISSED_KEY, '1');
        }
      } catch {
        // Ignore storage failures
      }
      return next;
    });
  }, []);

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

  const anchorTileIds = useMemo(
    () =>
      latestReport?.anchoredTileIds ??
      tiles.filter((t) => t.status === 'anchored' || t.anchorSourceQubit !== null).map((t) => t.tileId),
    [tiles, latestReport?.anchoredTileIds],
  );

  const reggeSnapshot = useMemo(
    () => computeReggeCurvature(tiles, anchorTileIds, estimatedCycleNs, envelope.epsQ15),
    [tiles, anchorTileIds, estimatedCycleNs, envelope.epsQ15],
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
          label: 'QPU savings',
          color: '#83A793',
          unit: '%',
          values: telemetryWindow.map((h) => h.savingsPct),
          areaFill: true,
          decimals: 1,
        },
        {
          id: 'divergent',
          label: 'Divergent tiles',
          color: '#ff4d00',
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
          label: 'Active dispatch',
          color: '#B8BDC5',
          unit: ' ms',
          values: telemetryWindow.map((h) => Number((h.executionUs / 1000).toFixed(3))),
          areaFill: true,
          decimals: 2,
        },
        {
          id: 'gpu_ms',
          label: 'GPU pass',
          color: '#ff4d00',
          unit: ' ms',
          values: telemetryWindow.map((h) => Number((h.gpuLatencyUs / 1000).toFixed(3))),
          decimals: 2,
        },
        {
          id: 'cpu_ms',
          label: 'CPU parity',
          color: '#9DA1A9',
          unit: ' ms',
          values: telemetryWindow.map((h) => Number((h.cpuLatencyUs / 1000).toFixed(3))),
          dashed: true,
          decimals: 2,
        },
      ];
    }
    return [
      {
        id: 'uncompacted_kb',
        label: 'Full lattice baseline',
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
        label: 'Compacted readback',
        color: '#9ABFAA',
        unit: ' KB',
        values: telemetryWindow.map((h) => Number((h.readbackBytes / 1024).toFixed(2))),
        areaFill: true,
        decimals: 2,
      },
    ];
  }, [telemetryMode, telemetryWindow]);

  const handleSelectAndFocus = useCallback(
    (tileId: number, focusCamera = false) => {
      onSelectTile(tileId);
      setDockTab('inspector');
      if (focusCamera && viewMode3D) {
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
    if (!cleaned) {
      setTileSearchError('Enter a numeric tile ID.');
      return;
    }
    const targetId = Number(cleaned);
    const match = tiles.find((t) => t.tileId === targetId);
    if (match) {
      handleSelectAndFocus(match.tileId, true);
      setTileSearchInput('');
      setTileSearchError(null);
    } else {
      const maxId = tiles.length > 0 ? tiles[tiles.length - 1].tileId : tileCount - 1;
      setTileSearchError(`Tile #${targetId} not found (0–${maxId}).`);
    }
  };

  useEffect(() => {
    if (!tileSearchError) return;
    const id = window.setTimeout(() => setTileSearchError(null), 3000);
    return () => window.clearTimeout(id);
  }, [tileSearchError]);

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
        onShowToast?.('Saved 4D lattice frame as PNG.');
        window.setTimeout(() => setSnapshotFeedback(null), 2000);
      } catch {
        setSnapshotFeedback('Export failed');
        window.setTimeout(() => setSnapshotFeedback(null), 2000);
      }
    },
    [onShowToast, tick, viewMode3D],
  );

  // Share lattice snapshot, selected tile, or A/B verdict to Chat
  const handleShareLatticeToChat = useCallback(() => {
    if (!onDiscussInChat) return;
    const savingsText = latestReport ? `${latestReport.savingsPct.toFixed(1)}%` : '—';
    const rmseText = latestReport ? `${latestReport.rmseQ15.toFixed(1)} Q15` : '0.0 Q15';
    onDiscussInChat(
      {
        kind: 'report',
        id: `lattice-snapshot-t${tick}`,
        title: `4D Lattice Snapshot · Tick ${tick}`,
        domain: 'quantum',
        summary: `${tileCount} tiles (${effectiveQubits.toLocaleString()}Q eff. on ${activeModalityMeta.label}), ${statusCounts.divergent} divergent, ${savingsText} QPU savings, RMSE ${rmseText}, Regge flatness ${(reggeSnapshot.flatnessPct ?? 0).toFixed(0)}%.`,
      },
      `Review this 4D lattice state at tick ${tick} (${statusCounts.divergent}/${tileCount} divergent, eps_q15=${envelope.epsQ15}, ${savingsText} QPU savings, Regge curvature ${reggeSnapshot.meanRicciScalar.toFixed(2)}). What envelope tuning or QEC strategy would you test next?`,
    );
  }, [
    activeModalityMeta.label,
    effectiveQubits,
    envelope.epsQ15,
    latestReport,
    onDiscussInChat,
    reggeSnapshot.flatnessPct,
    reggeSnapshot.meanRicciScalar,
    statusCounts.divergent,
    tick,
    tileCount,
  ]);

  const handleShareTileToChat = useCallback(() => {
    if (!onDiscussInChat || !selectedTile) return;
    const residual = Math.abs(selectedTile.actualQ15 - selectedTile.predQ15);
    const pct = Math.round((residual / Math.max(1, envelope.epsQ15)) * 100);
    onDiscussInChat(
      {
        kind: 'report',
        id: `lattice-tile-${selectedTile.tileId}-t${tick}`,
        title: `Lattice Tile #${selectedTile.tileId} (${formatTileStatusLabel(selectedTile.status)})`,
        domain: 'quantum',
        summary: `Coord (${selectedTile.coord.join(', ')}) · pred ${selectedTile.predQ15} / actual ${selectedTile.actualQ15} Q15 · |residual| ${residual} (${pct}% of eps_q15=${envelope.epsQ15}) · ${selectedTile.ticksSinceAnchor}/${envelope.maxResyncTicks} ticks since anchor.`,
      },
      `Diagnose Tile #${selectedTile.tileId} at (${selectedTile.coord.join(', ')}): status=${formatTileStatusLabel(selectedTile.status)}, |residual|=${residual} Q15 (${pct}% of eps_q15=${envelope.epsQ15}), ${selectedTile.anchorSourceQubit !== null ? `anchored to QPU qubit #${selectedTile.anchorSourceQubit}` : 'JEPA projected'}. Should I tighten eps_q15, lower max_resync_ticks, or trigger resync?`,
    );
  }, [envelope.epsQ15, envelope.maxResyncTicks, onDiscussInChat, selectedTile, tick]);

  const handleShareExperimentToChat = useCallback(
    (res: LatticeExperimentResult, verdictSummary: string) => {
      if (!onDiscussInChat) return;
      const label = LATTICE_LEVERS.find((l) => l.id === res.lever)?.label ?? res.lever;
      onDiscussInChat(
        {
          kind: 'report',
          id: `lattice-ab-${res.lever}-${res.finishedAt}`,
          title: `4D Lattice A/B: ${label}`,
          domain: 'quantum',
          summary: `${verdictSummary} Savings ${res.baseline.savingsPct.toFixed(1)}% -> ${res.treatment.savingsPct.toFixed(1)}%, RMSE ${res.baseline.rmseQ15.toFixed(1)} -> ${res.treatment.rmseQ15.toFixed(1)} Q15 over ${res.ticksPerArm}x2 ticks.`,
        },
        `Evaluate this 4D lattice A/B experiment ("${label}", ${res.ticksPerArm} ticks/arm): ${verdictSummary} Baseline savings=${res.baseline.savingsPct.toFixed(1)}% (RMSE ${res.baseline.rmseQ15.toFixed(1)}) vs treatment savings=${res.treatment.savingsPct.toFixed(1)}% (RMSE ${res.treatment.rmseQ15.toFixed(1)}). Recommend whether to apply this change or adjust another lever.`,
      );
    },
    [onDiscussInChat],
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

  const scrollToExperimentLab = useCallback(() => {
    const el = document.getElementById('lattice-experiment-lab');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  return (
    <div className="space-y-3.5 sm:space-y-5">
      {/* Row 1: Glassmorphic Hero Header */}
      <QuantumHeroHeader
        accent="slate"
        meta={
          <>
            <span className="font-mono font-medium text-white">Tick {tick}</span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono">{tileCount} tiles</span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span>{activeModalityMeta.label}</span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className={!forceCpu && backend === 'webgpu' ? 'text-cyan-300' : 'text-[#9BA1B0]'}>
              {forceCpu ? 'CPU parity' : backend === 'webgpu' ? 'WebGPU' : 'CPU fallback'}
            </span>
            {fleetOnlineCount > 0 && (
              <>
                <span aria-hidden="true" className="text-white/20">·</span>
                <span className="font-mono">
                  {fleetOnlineCount}/{fleetNodesCount} mesh QPUs
                  {activeMeshName ? ` (${activeMeshName})` : ''}
                </span>
              </>
            )}
          </>
        }
        title="4D Quantum Lattice"
        subtitle="Stream Q15 lattice drift, slice 4D slabs, and A/B test bounds."
        actions={
          <>
            <button
              type="button"
              onClick={toggleGuide}
              aria-expanded={showGuide}
              className={`inline-flex h-[34px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                showGuide
                  ? 'border-line-strong bg-tint text-white'
                  : 'border-white/[0.12] bg-white/[0.04] text-[#D6DAE6] hover:border-white/25 hover:bg-white/[0.08] hover:text-white'
              }`}
              title="Show or hide 4D Lattice workflow guide and shortcuts"
            >
              <HelpCircle className="h-3.5 w-3.5 text-emphasis" />
              <span>Guide</span>
            </button>

            <button
              type="button"
              onClick={onInjectAnomaly}
              className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap shrink-0 transition-colors hover:border-accent/50 hover:bg-white/[0.08] hover:text-accent"
              title="Inject a Q15 phase-drift anomaly into the lattice"
            >
              <Zap className="h-3.5 w-3.5 text-emphasis" />
              <span>Spike</span>
            </button>

            <div
              role="group"
              aria-label="Simulation playback transport"
              className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.1] bg-black/30 p-0.5"
            >
              <button
                type="button"
                onClick={onTogglePlay}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-md px-3 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  isPlaying
                    ? 'bg-control text-white hover:bg-accent'
                    : 'bg-white/[0.12] text-white hover:bg-white/[0.18]'
                }`}
                title="Play or pause 4D lattice ticks (Space)"
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{isPlaying ? 'Pause' : 'Live'}</span>
              </button>
              <button
                type="button"
                onClick={onStepOnce}
                className="inline-flex h-[28px] items-center gap-1 rounded-md px-2 text-xs font-medium text-[#C8CDD9] whitespace-nowrap shrink-0 transition-colors hover:bg-white/[0.08] hover:text-white"
                title="Advance simulation by one tick"
              >
                <SkipForward className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Step</span>
              </button>
              <button
                type="button"
                onClick={onResetStream}
                className="inline-flex h-[28px] items-center justify-center rounded-md px-2 text-[#9BA1B0] whitespace-nowrap shrink-0 transition-colors hover:bg-white/[0.08] hover:text-white"
                title="Reset lattice stream to tick 0"
                aria-label="Reset lattice stream"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        }
        footer={
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Viewport projection mode"
                className="inline-flex items-center gap-0.5 rounded-md border border-white/[0.09] bg-black/25 p-0.5 font-mono text-[11px]"
              >
                <button
                  type="button"
                  aria-pressed={viewMode3D}
                  onClick={() => {
                    if (!viewMode3D) onToggleViewMode3D();
                  }}
                  className={`inline-flex h-[26px] items-center gap-1 rounded px-2 whitespace-nowrap shrink-0 transition-colors ${
                    viewMode3D ? 'bg-white/[0.14] font-semibold text-white' : 'text-[#8B91A2] hover:text-white'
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
                  className={`inline-flex h-[26px] items-center gap-1 rounded px-2 whitespace-nowrap shrink-0 transition-colors ${
                    !viewMode3D ? 'bg-white/[0.14] font-semibold text-white' : 'text-[#8B91A2] hover:text-white'
                  }`}
                >
                  <Grid2x2 className="h-3 w-3" />
                  <span>2D</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setTheaterMode((v) => !v)}
                className={`inline-flex h-[30px] items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  theaterMode
                    ? 'border-line-strong bg-tint text-emphasis'
                    : 'border-white/[0.09] bg-white/[0.03] text-[#D6DAE6] hover:border-white/25 hover:text-white'
                }`}
                title="Toggle full-width stage focus (T)"
              >
                {theaterMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                <span>{theaterMode ? 'Split view' : 'Focus stage'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleForceCpu}
                aria-pressed={!forceCpu && backend === 'webgpu'}
                title={
                  wgpuAdapterName
                    ? `Adapter: ${wgpuAdapterName}. Click to toggle WebGPU vs CPU parity`
                    : 'Toggle WebGPU acceleration vs CPU parity fallback'
                }
                className={`inline-flex h-[30px] items-center gap-1.5 rounded-md border px-2.5 font-mono text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  !forceCpu && backend === 'webgpu'
                    ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/18'
                    : 'border-white/[0.09] bg-white/[0.03] text-[#C8CDD9] hover:border-white/25 hover:text-white'
                }`}
              >
                <Cpu className="h-3.5 w-3.5 shrink-0" />
                <span>{forceCpu ? 'CPU parity' : 'WebGPU'}</span>
              </button>

              {onPrecompileWebGpu && (
                <button
                  type="button"
                  disabled={webgpuPrecompileStatus === 'compiling'}
                  onClick={() => {
                    setShowPipelinePanel((v) => !v);
                    if (webgpuPrecompileStatus !== 'ready') {
                      void onPrecompileWebGpu(false);
                    }
                  }}
                  title="Inspect persistent WebGPU WGSL pipeline cache"
                  className={`inline-flex h-[30px] items-center gap-1.5 rounded-md border px-2.5 font-mono text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-60 ${
                    webgpuPrecompileStatus === 'ready'
                      ? 'border-cyan-400/30 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/18'
                      : webgpuPrecompileStatus === 'compiling'
                        ? 'border-amber-400/35 bg-amber-500/12 text-amber-200'
                        : 'border-white/[0.09] bg-white/[0.03] text-[#D6DAE6] hover:border-cyan-400/45 hover:text-white'
                  }`}
                >
                  <RefreshCw
                    className={`h-3 w-3 shrink-0 ${
                      webgpuPrecompileStatus === 'compiling' ? 'animate-spin text-amber-300' : ''
                    }`}
                  />
                  <span>
                    {webgpuPrecompileStatus === 'compiling'
                      ? 'Warming…'
                      : webgpuPrecompileStatus === 'ready' && webgpuPrecompileReport
                        ? `Cache ${webgpuPrecompileReport.warmedCount}/${webgpuPrecompileReport.totalKernels}`
                        : 'Pipeline cache'}
                  </span>
                </button>
              )}

              {onDiscussInChat && (
                <button
                  type="button"
                  onClick={handleShareLatticeToChat}
                  className="inline-flex h-[30px] items-center gap-1.5 rounded-md border border-white/[0.09] bg-white/[0.03] px-2.5 text-xs font-medium text-[#D6DAE6] whitespace-nowrap shrink-0 transition-colors hover:border-white/25 hover:text-white"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-emphasis" />
                  <span>Discuss</span>
                </button>
              )}
            </div>

            {onNavigateTab && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#9BA1B0]">
                <button
                  type="button"
                  onClick={() => onNavigateTab('compiler')}
                  className="inline-flex items-center gap-1 hover:text-white whitespace-nowrap transition-colors"
                >
                  <span>Compiler</span>
                  <ArrowUpRight className="h-3 w-3 opacity-70" />
                </button>
                <span aria-hidden="true" className="text-white/20">·</span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('mesh')}
                  className="inline-flex items-center gap-1 hover:text-white whitespace-nowrap transition-colors"
                >
                  <span>Mesh</span>
                  <ArrowUpRight className="h-3 w-3 opacity-70" />
                </button>
                <span aria-hidden="true" className="text-white/20">·</span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('qpus')}
                  className="inline-flex items-center gap-1 hover:text-white whitespace-nowrap transition-colors"
                >
                  <span>Hardware</span>
                  <ArrowUpRight className="h-3 w-3 opacity-70" />
                </button>
              </div>
            )}
          </>
        }
        extra={
          (showPipelinePanel || webgpuPrecompileStatus === 'compiling') && (
            <div className="rounded-xl border border-white/[0.08] bg-black/25 px-4 py-3">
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
                              } IDB modules (${(
                                webgpuPrecompileReport.persistedShaderBytes / 1024
                              ).toFixed(1)} KB)`
                            : 'Q15 CPU parity verified'
                        }`
                      : 'Compiling WGSL shader modules…'}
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
                      <span>{connectingWebGpuNode ? 'Connecting…' : 'Attach to Mesh'}</span>
                    </button>
                  )}
                  {onPrecompileWebGpu && (
                    <button
                      type="button"
                      disabled={webgpuPrecompileStatus === 'compiling'}
                      onClick={() => void onPrecompileWebGpu(true)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0F1117] px-2.5 font-mono text-[11px] text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white disabled:opacity-60"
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
                          ? 'L1 + IDB'
                          : 'L1 Warm'
                        : kernel.status === 'storage_warmed'
                          ? 'IDB Hydrated'
                          : kernel.status === 'compiled'
                            ? `IDB Saved ${kernel.compileMs}ms`
                            : kernel.status === 'cpu_fallback'
                              ? 'Q15 CPU'
                              : 'Error';
                    return (
                      <div
                        key={kernel.cacheKey}
                        className="flex items-center justify-between gap-2 bg-[#0F1117] px-3 py-2 font-mono text-[10.5px] tabular-nums"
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
          )
        }
      />

      {/* Collapsible 4-Step Workflow Guide + Glossary + Shortcuts */}
      {showGuide && (
        <section
          aria-label="4D Lattice workflow guide"
          className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                How to use 4D Quantum Lattice
              </h2>
              <p className="mt-0.5 text-xs text-[#8E95A6]">
                A speculative world-model predicts Q15 tile states so hardware only anchors tiles that drift outside the envelope.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissGuide}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-[#0F1117] px-2.5 text-xs text-[#9BA1B0] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
              <span>Dismiss</span>
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] p-3">
              <div className="font-mono text-[11px] font-semibold text-emphasis">01 · Stream & stress drift</div>
              <p className="mt-1 text-xs leading-relaxed text-[#9BA1B0]">
                Run ticks or click <strong className="text-white">Spike</strong> to inject phase drift and observe QPU compute savings vs divergence.
              </p>
            </div>
            <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] p-3">
              <div className="font-mono text-[11px] font-semibold text-white">02 · Slice 4D t-slabs</div>
              <p className="mt-1 text-xs leading-relaxed text-[#9BA1B0]">
                Filter <strong className="text-white">Divergent</strong> or <strong className="text-white">Rollback</strong>, slide <strong className="text-white">4D Explode</strong>, and inspect the watchlist.
              </p>
            </div>
            <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] p-3">
              <div className="font-mono text-[11px] font-semibold text-white">03 · Tune bounds & Ricci</div>
              <p className="mt-1 text-xs leading-relaxed text-[#9BA1B0]">
                Adjust <strong className="text-white">eps_q15</strong> in Envelope or enable the <strong className="text-white">Ricci</strong> overlay in Spacetime to isolate unpredicted wells.
              </p>
            </div>
            <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] p-3">
              <div className="font-mono text-[11px] font-semibold text-white">04 · Prove & hand off</div>
              <p className="mt-1 text-xs leading-relaxed text-[#9BA1B0]">
                Validate changes with an <strong className="text-white">A/B test</strong> below, then send findings to <strong className="text-white">Mesh</strong> or <strong className="text-white">Chat</strong>.
              </p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#7E8494]">Try now:</span>
            <button
              type="button"
              onClick={onInjectAnomaly}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#0F1117] px-2.5 text-xs text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-accent/50 hover:text-white"
            >
              <Zap className="h-3 w-3 text-emphasis" />
              Inject drift spike
            </button>
            <button
              type="button"
              onClick={selectWorstTile}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#0F1117] px-2.5 text-xs text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
            >
              <Flame className="h-3 w-3 text-emphasis" />
              Focus hottest tile
            </button>
            <button
              type="button"
              onClick={() => {
                setDockTab('physics');
                setRicciOverlay(true);
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#0F1117] px-2.5 text-xs text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
            >
              <Activity className="h-3 w-3 text-cyan-300" />
              Inspect Spacetime & Ricci
            </button>
            {onRunExperiment && (
              <button
                type="button"
                onClick={scrollToExperimentLab}
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#0F1117] px-2.5 text-xs text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
              >
                Open Experiment Lab
              </button>
            )}
          </div>

          <div className="mt-3.5 grid grid-cols-1 gap-3 border-t border-white/[0.07] pt-3 text-[11.5px] text-[#8B91A2] md:grid-cols-2">
            <div className="space-y-1">
              <span className="font-medium text-[#C8CCD8]">Glossary:</span>{' '}
              <span>
                <strong className="text-white">Q15</strong> is deterministic signed fixed-point precision (±32,768).{' '}
                <strong className="text-white">eps_q15</strong> sets how far a tile can drift from prediction before requiring hardware resync.{' '}
                <strong className="text-white">50Q Anchor</strong> marks live physical readback tiles.
              </span>
            </div>
            <div className="font-mono text-[11px] text-[#8B91A2] md:text-right">
              <span className="font-sans font-medium text-[#C8CCD8]">Shortcuts:</span>{' '}
              <kbd className="text-white">Space</kbd> Play/Pause · <kbd className="text-white">1/2/3</kbd> Camera ·{' '}
              <kbd className="text-white">F</kbd> Focus · <kbd className="text-white">R</kbd> Reset ·{' '}
              <kbd className="text-white">G</kbd> Ricci · <kbd className="text-white">T</kbd> Focus stage
            </div>
          </div>
        </section>
      )}

      {/* Row 2: Hairline 4-Cell Interactive KPI Rail */}
      <section
        aria-label="4D Lattice live telemetry metrics"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.08] lg:grid-cols-4"
      >
        <button
          type="button"
          onClick={() => setDockTab('envelope')}
          className="group bg-[#13161E] px-3 py-2.5 text-left transition-colors hover:bg-[#171B25] sm:px-4 sm:py-3.5"
          title="Open Envelope controls to scale tile count and modality"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#8E95A6] group-hover:text-[#C8CCD8]">
            <span>Lattice scale</span>
            <span className="font-mono text-[10.5px] text-[#6E7485]">Envelope</span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-xl leading-none font-semibold text-white">
              {effectiveQubits.toLocaleString()}
            </span>
            <span className="text-xs text-[#7E8494]">Q eff.</span>
          </div>
          <div className="mt-1.5 font-mono text-[11px] tabular-nums text-[#858B9D]">
            {tileCount} tiles · {activeModalityMeta.qubits}Q/tile
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTelemetryMode('savings')}
          className="group bg-[#13161E] px-4 py-3.5 text-left transition-colors hover:bg-[#171B25]"
          title="Focus QPU Savings & Drift series in the telemetry graph below"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#8E95A6] group-hover:text-[#C8CCD8]">
            <span>QPU compute saved</span>
            <span className="font-mono text-[10.5px] text-[#6E7485]">Chart</span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 font-mono tabular-nums">
            <span className="text-xl leading-none font-semibold text-emerald-400">
              {latestReport ? latestReport.savingsPct.toFixed(1) : '—'}
            </span>
            <span className="text-xs text-emerald-400/70">%</span>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1 w-14 overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full bg-emerald-400 transition-all duration-300"
                style={{ width: `${savingsPctVal}%` }}
              />
            </div>
            <span className="truncate font-mono text-[11px] tabular-nums text-[#858B9D]">
              {readbackSavedPct > 0 ? `${readbackSavedPct}% less readback` : 'prefix compact'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((prev) => (prev === 'divergent' ? 'all' : 'divergent'))
          }
          className={`group px-4 py-3.5 text-left transition-colors ${
            statusFilter === 'divergent' ? 'bg-[#191E29]' : 'bg-[#13161E] hover:bg-[#171B25]'
          }`}
          title="Filter 4D stage to divergent tiles"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#8E95A6] group-hover:text-[#C8CCD8]">
            <span>Divergent tiles</span>
            <span className={`font-mono text-[10.5px] ${statusFilter === 'divergent' ? 'text-emphasis' : 'text-[#6E7485]'}`}>
              {statusFilter === 'divergent' ? 'Filtered' : 'Filter'}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 font-mono tabular-nums">
            <span
              className={`text-xl leading-none font-semibold ${
                statusCounts.divergent > 0 ? 'text-emphasis' : 'text-white'
              }`}
            >
              {statusCounts.divergent}
            </span>
            <span className="text-xs text-[#7E8494]">/ {tileCount}</span>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1 w-14 overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full bg-accent-muted transition-all duration-300"
                style={{ width: `${divergentPct}%` }}
              />
            </div>
            <span className="truncate font-mono text-[11px] tabular-nums text-[#858B9D]">
              RMSE {latestReport ? latestReport.rmseQ15.toFixed(1) : '0.0'} Q15
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setDockTab('physics')}
          className="group bg-[#13161E] px-4 py-3.5 text-left transition-colors hover:bg-[#171B25]"
          title="Open Surprise Spacetime in the right inspector"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#8E95A6] group-hover:text-[#C8CCD8]">
            <span>Surprise spacetime</span>
            <span className="font-mono text-[10.5px] text-[#6E7485]">Inspect</span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 font-mono tabular-nums">
            <span className="text-xl leading-none font-semibold text-white">
              {(reggeSnapshot.flatnessPct ?? 0).toFixed(0)}
            </span>
            <span className="text-xs text-[#7E8494]">% flat</span>
          </div>
          <div className="mt-1.5 font-mono text-[11px] tabular-nums text-[#858B9D]">
            Curvature {reggeSnapshot.meanRicciScalar.toFixed(2)} · ER=EPR {erEprCheck.integrityPct.toFixed(0)}%
          </div>
        </button>
      </section>

      {/* Row 3: 4D Constellation Stage + Tabbed Precision Inspector */}
      <div
        className={`grid grid-cols-1 items-stretch gap-5 ${
          theaterMode ? 'lg:grid-cols-1' : 'lg:grid-cols-12'
        }`}
      >
        {/* Spatial 3D/2D Stage */}
        <section
          aria-label="4D quantum constellation viewport"
          className={`flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#13161E] ${
            theaterMode ? 'lg:col-span-1' : 'lg:col-span-8'
          }`}
        >
          {/* Stage Top Control Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-[#13161E] px-3.5 py-2.5 sm:px-4">
            {/* Status Filter Tabs */}
            <div
              role="tablist"
              aria-label="Filter lattice tiles by status"
              className="no-scrollbar flex items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.07] bg-[#0F1117] p-0.5"
            >
              {FILTER_OPTIONS.map((opt) => {
                const count = statusCounts[opt.id];
                const isActive = statusFilter === opt.id;
                const countTone =
                  opt.id === 'divergent' && count > 0
                    ? 'text-emphasis'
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
                        ? 'bg-white/[0.11] text-white'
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

            {/* Right: t-Slab Slice + 4D Explode + Tile Jump */}
            <div className="flex flex-wrap items-center gap-2">
              {availableSlabs.length > 1 && (
                <div className="inline-flex items-center gap-1 rounded-md border border-white/[0.07] bg-[#0F1117] px-1.5 py-0.5 font-mono text-[10.5px]">
                  <span className="px-1 text-[#7E8494]">Slab</span>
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
                          ? 'bg-control text-white'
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
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.07] bg-[#0F1117] px-2 py-1 font-mono text-[10.5px] text-[#9AA0B0] tabular-nums"
                >
                  <Layers className="h-3 w-3 text-cyan-400" />
                  <span className="hidden xl:inline">Explode</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(slabExplode * 100)}
                    onChange={(e) => setSlabExplode(Number(e.target.value) / 100)}
                    aria-label="4D temporal slab vertical separation"
                    className="h-1 w-14 cursor-pointer accent-[#B8BDC5]"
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
                  onChange={(e) => {
                    setTileSearchInput(e.target.value);
                    if (tileSearchError) setTileSearchError(null);
                  }}
                  placeholder="Jump #id"
                  aria-label="Jump to tile ID"
                  className={`h-[30px] w-[92px] rounded-md border bg-[#0F1117] pl-6 pr-2 font-mono text-[11px] text-white placeholder:text-[#6E7485] focus:outline-none ${
                    tileSearchError
                      ? 'border-rose-400/60 focus:border-rose-400'
                      : 'border-white/[0.08] focus:border-accent/60'
                  }`}
                />
              </form>
            </div>
          </div>

          {tileSearchError && (
            <div className="flex items-center justify-between border-b border-rose-400/20 bg-rose-500/[0.08] px-4 py-1.5 text-xs text-rose-200">
              <span>{tileSearchError}</span>
              <button
                type="button"
                onClick={() => setTileSearchError(null)}
                className="text-[#C8CCD8] hover:text-white"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Unobstructed 3D WebGL / 2D Matrix Canvas */}
          <MobileVisualizerFrame
            title="4D Quantum Lattice"
            subtitle={`Tick ${tick} · ${tileCount} tiles · ${activeModalityMeta.label}`}
            previewHeightClass="h-[250px]"
            className="flex-1 bg-[#07080C]"
          >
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
                  ? 'h-full md:h-[68vh] md:min-h-[440px]'
                  : 'h-full md:h-[460px] lg:h-[550px]'
              }
            />
          </MobileVisualizerFrame>

          {/* Stage Footer: Legend + Camera Controls + Ricci + Snapshot */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.07] bg-[#13161E] px-3.5 py-2.5 sm:px-4">
            {ricciOverlay ? (
              <div className="flex items-center gap-2 font-mono text-[11px] text-[#9AA0B0]">
                <span className="text-amber-300">Ricci curvature</span>
                <span className="text-[#7E8494]">Flat</span>
                <span
                  aria-hidden="true"
                  className="h-2 w-24 rounded-sm"
                  style={{
                    background:
                      'linear-gradient(90deg, rgb(179,183,191) 0%, rgb(187,146,123) 55%, rgb(184,143,120) 100%)',
                  }}
                />
                <span className="text-emphasis">High deficit</span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#9AA0B0]">
                <span className="inline-flex items-center gap-1.5 text-white">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D4D4DC]" aria-hidden="true" />
                  Nominal
                </span>
                <span className="inline-flex items-center gap-1.5 text-emphasis">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent-muted" aria-hidden="true" />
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

            <div className="flex flex-wrap items-center gap-1 font-mono text-[11px]">
              {viewMode3D && (
                <>
                  {(['perspective', 'top', 'front'] as CameraPreset[]).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => issueCameraCommand(preset)}
                      className={`min-h-[28px] rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                        activeCameraPreset === preset
                          ? 'bg-control font-medium text-white'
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
                    className={`inline-flex min-h-[28px] items-center gap-1 rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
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
                    className={`inline-flex min-h-[28px] items-center gap-1 rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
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
                    className="min-h-[28px] rounded px-2 py-1 text-[#9AA0B0] transition-colors hover:bg-white/[0.06] hover:text-white whitespace-nowrap shrink-0"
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
                className={`min-h-[28px] rounded border px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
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
                title="Download PNG snapshot of the current 4D lattice frame"
                className="inline-flex min-h-[28px] items-center gap-1 rounded border border-white/[0.08] bg-transparent px-2 py-1 text-[#9AA0B0] transition-colors hover:border-white/20 hover:text-white whitespace-nowrap shrink-0"
              >
                <Camera className="h-3 w-3" />
                {snapshotFeedback ?? 'PNG'}
              </button>
            </div>
          </div>
        </section>

        {/* Tabbed Precision Inspector Rail */}
        <aside
          aria-label="Viewport precision inspector and envelope controls"
          className={`flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#13161E] ${
            theaterMode ? 'lg:col-span-1' : 'lg:col-span-4 lg:max-h-[650px]'
          }`}
        >
          {/* Tab Switcher */}
          <div
            role="tablist"
            aria-label="Inspector tabs"
            className={`grid ${universeModel ? 'grid-cols-4' : 'grid-cols-3'} border-b border-white/[0.07] bg-[#13161E]`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === 'inspector'}
              onClick={() => setDockTab('inspector')}
              className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 border-b-2 px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                dockTab === 'inspector'
                  ? 'border-line-strong bg-[#0F1117] text-white'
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
              className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 border-b-2 px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                dockTab === 'envelope'
                  ? 'border-line-strong bg-[#0F1117] text-white'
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
              className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 border-b-2 px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                dockTab === 'physics'
                  ? 'border-line-strong bg-[#0F1117] text-white'
                  : 'border-transparent text-[#8C919F] hover:text-white'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Spacetime
            </button>
            {universeModel && (
              <button
                type="button"
                role="tab"
                aria-selected={dockTab === 'gym'}
                onClick={() => setDockTab('gym')}
                className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 border-b-2 px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  dockTab === 'gym'
                    ? 'border-line-strong bg-[#0F1117] text-white'
                    : 'border-transparent text-[#8C919F] hover:text-white'
                }`}
              >
                <Orbit className="h-3.5 w-3.5" />
                Gym
              </button>
            )}
          </div>

          {/* Tab Panel Content */}
          <div className="flex-1 overflow-y-auto p-4">
            {dockTab === 'inspector' && (
              <div className="space-y-3.5">
                {/* Selected Tile Header & Quick Jump Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-[#8B91A2]">Selected tile register</div>
                    <div className="mt-0.5 flex items-center gap-2 font-mono text-sm font-semibold text-white tabular-nums">
                      <span>{selectedTile ? `Tile #${selectedTile.tileId}` : 'None'}</span>
                      {selectedTile && (
                        <span className={`text-xs font-normal ${tileStatusTone(selectedTile.status)}`}>
                          · {formatTileStatusLabel(selectedTile.status)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={selectWorstTile}
                      className="min-h-[28px] rounded-md border border-white/[0.1] bg-[#0F1117] px-2.5 py-1 text-xs text-[#C8CCD8] hover:border-accent/50 hover:text-white whitespace-nowrap shrink-0"
                    >
                      Worst
                    </button>
                    <button
                      type="button"
                      onClick={selectNextAnchor}
                      className="min-h-[28px] rounded-md border border-white/[0.1] bg-[#0F1117] px-2.5 py-1 text-xs text-emerald-300 hover:border-emerald-400/40 hover:text-emerald-200 whitespace-nowrap shrink-0"
                    >
                      Next anchor
                    </button>
                  </div>
                </div>

                {selectedTile ? (
                  <>
                    {/* Bound Proximity Gauge */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                        <span className="text-[#8C919F]">Envelope bound proximity</span>
                        <span
                          className={
                            boundRatioPct >= 100
                              ? 'font-semibold text-emphasis'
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
                              ? 'bg-accent-muted'
                              : boundRatioPct >= 75
                                ? 'bg-amber-400'
                                : 'bg-emerald-400'
                          }`}
                          style={{ width: `${Math.min(100, boundRatioPct)}%` }}
                        />
                      </div>
                    </div>

                    {/* Flat 2-Col Register Grid */}
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-y border-white/[0.06] py-2.5 font-mono text-[11.5px] tabular-nums">
                      <div>
                        <dt className="text-[10.5px] text-[#7E8494]">4D coord (x,y,z,t)</dt>
                        <dd className="text-white">({selectedTile.coord.join(', ')})</dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-[#7E8494]">Anchor source</dt>
                        <dd className="text-emerald-300">
                          {selectedTile.anchorSourceQubit !== null
                            ? `QPU qubit #${selectedTile.anchorSourceQubit}`
                            : 'JEPA projected'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-[#7E8494]">Predicted / actual</dt>
                        <dd className="text-white">
                          {selectedTile.predQ15} / {selectedTile.actualQ15}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-[#7E8494]">|Residual| Q15</dt>
                        <dd
                          className={
                            selectedResidual > envelope.epsQ15 ? 'font-semibold text-emphasis' : 'text-white'
                          }
                        >
                          {selectedResidual} Q15
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-[#7E8494]">Clamped delta</dt>
                        <dd className="text-white">{selectedTile.clampedDeltaQ15} Q15</dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-[#7E8494]">Resync horizon</dt>
                        <dd className="text-white">
                          {selectedTile.ticksSinceAnchor} / {envelope.maxResyncTicks} ticks
                        </dd>
                      </div>
                    </dl>

                    {/* Tile Handoff Actions */}
                    {(onDiscussInChat || onNavigateTab) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {onDiscussInChat && (
                          <button
                            type="button"
                            onClick={handleShareTileToChat}
                            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#0F1117] px-2.5 text-[11px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                          >
                            <MessageSquare className="h-3 w-3 text-emphasis" />
                            <span>Discuss tile</span>
                          </button>
                        )}
                        {onNavigateTab && (
                          <>
                            <button
                              type="button"
                              onClick={() => onNavigateTab('compiler')}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-[#0F1117] px-2 text-[11px] text-[#9BA1B0] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                            >
                              <span>Compiler</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigateTab('mesh')}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-[#0F1117] px-2 text-[11px] text-[#9BA1B0] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                            >
                              <span>Mesh</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-[#8C919F]">
                    Select any tile in the 4D lattice to inspect its Q15 register.
                  </p>
                )}

                {/* Top-5 Hottest Divergent Tiles Watchlist */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9BA1B0]">
                      <Flame className="h-3.5 w-3.5 text-emphasis" />
                      Top divergent watchlist
                    </span>
                    <span className="text-[11px] text-[#6E7485]">Click row to focus</span>
                  </div>
                  <div className="divide-y divide-white/[0.05] rounded-lg border border-white/[0.07] bg-[#0F1117]">
                    {hotTiles.map(({ tile, residual }) => {
                      const pct = Math.min(100, Math.round((residual / Math.max(1, envelope.epsQ15)) * 100));
                      const isSel = selectedTile?.tileId === tile.tileId;
                      return (
                        <button
                          key={tile.tileId}
                          type="button"
                          onClick={() => handleSelectAndFocus(tile.tileId, true)}
                          className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left font-mono text-[11px] tabular-nums transition-colors ${
                            isSel
                              ? 'bg-tint text-white'
                              : 'text-[#C8CCD8] hover:bg-white/[0.04] hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-semibold text-white">#{tile.tileId}</span>
                            <span className={`font-sans text-[11px] ${tileStatusTone(tile.status)}`}>
                              {formatTileStatusLabel(tile.status)}
                            </span>
                            <span className="truncate text-[10.5px] text-[#7E8494]">
                              ({tile.coord[0]},{tile.coord[1]},{tile.coord[2]},t{tile.coord[3]})
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={residual > envelope.epsQ15 ? 'text-emphasis' : 'text-[#9AA0B0]'}>
                              {residual} Q15
                            </span>
                            <span className="w-8 text-right text-[10.5px] text-[#7E8494]">{pct}%</span>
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
                <div className="space-y-2">
                  <div className="text-xs font-medium text-[#9BA1B0]">
                    Hardware modality & crosstalk
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {MODALITY_OPTIONS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onChangeModality(m.id)}
                        className={`min-h-[34px] rounded-md border px-2 font-mono text-[11px] transition-colors whitespace-nowrap ${
                          modality === m.id
                            ? 'border-line-strong bg-control font-semibold text-white'
                            : 'border-white/[0.08] bg-[#0F1117] text-[#C8CCD8] hover:border-white/20 hover:text-white'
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
                      className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        crosstalkActive
                          ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                          : 'border-white/[0.08] bg-[#0F1117] text-[#9AA0B0] hover:border-white/20 hover:text-white'
                      }`}
                    >
                      <Radio className="h-3.5 w-3.5" />
                      Crosstalk {crosstalkActive ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyPreset('balanced')}
                      className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md border border-white/[0.08] bg-[#0F1117] px-2 text-xs font-medium text-[#D6DAE6] transition-colors hover:border-white/25 hover:text-white whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#8B91A2]" />
                      Reset balanced
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5 border-t border-white/[0.06] pt-3.5">
                  <div className="text-xs font-medium text-[#9BA1B0]">
                    Envelope profile preset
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
                        className={`min-h-[34px] rounded-md border px-2 text-xs whitespace-nowrap transition-colors ${
                          activePresetKey === preset.id
                            ? 'border-line-strong bg-control font-semibold text-white'
                            : 'border-white/[0.08] bg-[#0F1117] text-[#C8CCD8] hover:border-white/20 hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 border-y border-white/[0.06] py-3.5">
                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-[#9AA0B0]">eps_q15 (deviation bound)</span>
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
                      className="w-full cursor-pointer accent-accent-muted"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-[#9AA0B0]">max_delta_q15 (step velocity)</span>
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
                      className="w-full cursor-pointer accent-accent-muted"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-[#9AA0B0]">max_resync_ticks (horizon)</span>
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
                      className="w-full cursor-pointer accent-accent-muted"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-[#9AA0B0]">Hardware drift intensity</span>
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
                      className="w-full cursor-pointer accent-[#B8BDC5]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-[#9BA1B0]">
                    <span>Active 4D tiles</span>
                    <span className="font-mono text-[11px] text-[#7E8494] tabular-nums">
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
                            ? 'border-line-strong bg-control font-semibold text-white'
                            : 'border-white/[0.08] bg-[#0F1117] text-[#9AA0B0] hover:border-white/20 hover:text-white'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[#9BA1B0]">Coupling regime</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {REGIME_OPTIONS.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => onChangeRegime(r.id)}
                        className={`min-h-[34px] rounded-md border text-xs transition-colors ${
                          regime === r.id
                            ? 'border-line-strong bg-control font-semibold text-white'
                            : 'border-white/[0.08] bg-[#0F1117] text-[#9AA0B0] hover:border-white/20 hover:text-white'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Mesh Bridge Status inside Envelope */}
                <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] p-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-white">Mesh fleet bridge</span>
                    <span className="font-mono text-[11px] text-[#8B91A2] tabular-nums">
                      {fleetOnlineCount}/{fleetNodesCount} online
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {onConnectWebGpuNodeToMesh && (
                      <button
                        type="button"
                        disabled={connectingWebGpuNode}
                        onClick={() => void onConnectWebGpuNodeToMesh()}
                        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-cyan-400/35 bg-cyan-500/10 px-2.5 text-[11px] font-medium text-cyan-200 whitespace-nowrap transition-colors hover:bg-cyan-500/20 disabled:opacity-60"
                      >
                        <Network className="h-3 w-3" />
                        <span>{connectingWebGpuNode ? 'Attaching…' : 'Attach WebGPU node'}</span>
                      </button>
                    )}
                    {onNavigateTab && (
                      <button
                        type="button"
                        onClick={() => onNavigateTab('mesh')}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-[#13161E] px-2.5 text-[11px] text-[#C8CCD8] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                      >
                        <span>Open Mesh & QEC</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {dockTab === 'physics' && (
              <SurpriseSpacetimePanel
                tiles={tiles}
                anchorTileIds={anchorTileIds}
                envelope={envelope}
                regge={reggeSnapshot}
                erEprCheck={erEprCheck}
                estimatedCycleNs={estimatedCycleNs}
                surpriseFrames={universeModel?.surpriseFrames ?? []}
                surpriseHistory={universeModel?.surpriseHistory ?? []}
                dynamicsPredictor={universeModel?.dynamicsPredictor}
                onToggleDynamics={universeModel?.onToggleDynamics}
                overlayOn={ricciOverlay}
                onToggleOverlay={() => setRicciOverlay((v) => !v)}
                onSelectTile={(id) => handleSelectAndFocus(id, true)}
              />
            )}

            {dockTab === 'gym' && universeModel && (
              <UniverseGymPanel
                universe={universeModel.universe}
                runs={universeModel.gymRuns}
                links={universeModel.universeLinks}
                running={universeModel.gymRunning}
                progress={universeModel.gymProgress}
                savedAt={universeModel.gymSavedAt ?? null}
                envelope={universeModel.envelope}
                onLoadUniverse={universeModel.onLoadUniverse}
                onRunGym={universeModel.onRunGym}
              />
            )}
          </div>
        </aside>
      </div>

      {/* Row 4: Analytical Telemetry + Speculative Syndrome Futures */}
      <div className="grid grid-cols-1 items-stretch gap-3.5 sm:gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <MobileAccordion
            title="WebGPU Pipeline Telemetry"
            summary={latestReport ? `${latestReport.savingsPct.toFixed(1)}% saved` : 'Live series'}
            defaultOpen={false}
            desktopExpanded
          >
            <section
              aria-label="WebGPU pipeline telemetry graph"
              className="rounded-xl border border-white/[0.08] bg-[#13161E] p-3.5 sm:p-5"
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
              <div className="inline-flex items-center rounded-md border border-white/[0.08] bg-[#0F1117] p-0.5 font-mono text-[10.5px]">
                <button
                  type="button"
                  onClick={() => setTelemetryMode('savings')}
                  className={`rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    telemetryMode === 'savings'
                      ? 'bg-control font-semibold text-white'
                      : 'text-[#8C919F] hover:text-white'
                  }`}
                >
                  Savings & drift
                </button>
                <button
                  type="button"
                  onClick={() => setTelemetryMode('latency')}
                  className={`rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    telemetryMode === 'latency'
                      ? 'bg-control font-semibold text-white'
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
                      ? 'bg-control font-semibold text-white'
                      : 'text-[#8C919F] hover:text-white'
                  }`}
                >
                  Readback
                </button>
              </div>
            }
          />
            </section>
          </MobileAccordion>
        </div>

        <div className="lg:col-span-5">
          <MobileAccordion
            title="Speculative Syndrome Futures"
            summary={`${latestReport?.branches.length ?? 0} branches · ${latestReport?.rollbackCount ?? 0} rollbacks`}
            defaultOpen={false}
            desktopExpanded
          >
            <section
              aria-label="Quantum speculative decoding branches"
              className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#13161E] p-3.5 sm:p-5"
            >
          <div>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-white">
                  <GitBranch className="h-4 w-4 text-emphasis" />
                  Speculative Syndrome Futures
                </h3>
                <p className="mt-0.5 text-xs text-[#8C919F]">
                  Top-4 branch prediction with deterministic Q15 rollback
                </p>
              </div>
              {statusCounts.rolled_back > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setStatusFilter((cur) => (cur === 'rolled_back' ? 'all' : 'rolled_back'))
                  }
                  className={`rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === 'rolled_back'
                      ? 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                      : 'border-rose-400/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                  }`}
                >
                  {statusFilter === 'rolled_back'
                    ? 'Showing rollbacks'
                    : `Filter ${statusCounts.rolled_back} rollback`}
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
                            ? 'border-white/15 bg-[#171B25]'
                            : 'border-white/[0.07] bg-[#0F1117]'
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
                            {br.committed ? 'Committed' : br.rolledBack ? 'Rolled back' : 'Pruned'}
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
              <div className="flex h-[180px] items-center justify-center rounded-lg border border-white/[0.07] bg-[#0F1117] text-xs text-[#8C919F]">
                Press Live or Step to evaluate top-4 syndrome futures…
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 font-mono text-[11px] text-[#7E8494] tabular-nums">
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
          </MobileAccordion>
        </div>
      </div>

      {/* Row 5: Live Lattice Experiment Lab */}
      {onRunExperiment && onApplyLever && (
        <MobileAccordion
          title="Lattice A/B Experiment Lab"
          summary="Compare levers"
          defaultOpen={false}
          desktopExpanded
        >
          <LatticeExperimentPanel
            onRunExperiment={onRunExperiment}
            onApplyLever={onApplyLever}
            onShareVerdictToChat={onDiscussInChat ? handleShareExperimentToChat : undefined}
          />
        </MobileAccordion>
      )}
    </div>
  );
};
