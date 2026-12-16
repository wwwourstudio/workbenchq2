import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cpu,
  Crosshair,
  Flame,
  GitBranch,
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
  Scissors,
  Search,
  ShieldCheck,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  computeReggeCurvature,
  verifyErEprMeshIntegrity,
} from '../engine/formalMath';
import {
  computeStitchedHilbertPlan,
  DEFAULT_STITCHED_HILBERT_CONFIG,
  type HilbertBondDimension,
  type HilbertCutAxis,
  type HilbertPartitionCount,
  type StitchedHilbertConfig,
  type StitchedHilbertPlan,
} from '../engine/stitchedHilbertEngine';
import { jepaFunctionBus } from '../engine/jepaFunctionBus';
import { useModulePolicy } from './JepaModuleShell';
import { buildApiHeaders } from '../lib/authHeaders';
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
  dynamicsPredictor?: {
    enabled: boolean;
    samples: number;
    periodTicks: number | null;
    prior?: { savedAt: number; samples: number; periodTicks: number | null; inUse: boolean } | null;
  };
  onToggleDynamics?: (enabled: boolean) => void;
  onUseDynamicsPrior?: (use: boolean) => void;
  onForgetDynamicsPrior?: () => void;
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
  onSyncStitchedToMesh?: (plan: StitchedHilbertPlan) => void;
}

type DockTab = 'envelope' | 'inspector' | 'hilbert' | 'physics' | 'gym';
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

const TILE_COUNT_OPTIONS = [64, 128, 256, 512, 1024, 2048];

function formatTileStatusLabel(status: TileStatus): string {
  if (status === 'divergent') return 'Divergent';
  if (status === 'resync') return 'Resync';
  if (status === 'anchored') return 'Anchored';
  if (status === 'rolled_back') return 'Rollback';
  return 'Nominal';
}

function tileStatusTone(status: TileStatus): string {
  if (status === 'divergent') return 'text-[#ff6e30]';
  if (status === 'resync') return 'text-amber-300';
  if (status === 'anchored') return 'text-emerald-400';
  if (status === 'rolled_back') return 'text-rose-400';
  return 'text-[#9BA4BA]';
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
  onSyncStitchedToMesh,
}) => {
  const viewportPolicy = useModulePolicy('viewport');
  const [statusFilter, setStatusFilter] = useState<'all' | TileStatus>('all');
  const [slabSliceT, setSlabSliceT] = useState<number | null>(null);
  const [slabExplode, setSlabExplode] = useState<number>(0);
  const [autoOrbit, setAutoOrbit] = useState<boolean>(false);
  const [theaterMode, setTheaterMode] = useState<boolean>(false);
  const [dockTab, setDockTab] = useState<DockTab>('inspector');
  const [telemetryMode, setTelemetryMode] = useState<TelemetryMode>('savings');
  const [activeCameraPreset, setActiveCameraPreset] = useState<CameraPreset | null>('perspective');
  const [cameraCmd, setCameraCmd] = useState<{ preset: CameraPreset; seq: number } | null>(null);
  const [ricciOverlay, setRicciOverlay] = useState<boolean>(false);
  const [showSchmidtSeams, setShowSchmidtSeams] = useState<boolean>(true);
  const [hilbertConfig, setHilbertConfig] = useState<StitchedHilbertConfig>(DEFAULT_STITCHED_HILBERT_CONFIG);
  const [stitchCertResult, setStitchCertResult] = useState<{
    sha256: string;
    jepaGen: string | null;
    verifiedAtMs: number;
  } | null>(null);
  const [stitchCertLoading, setStitchCertLoading] = useState<boolean>(false);
  const [frameHistory, setFrameHistory] = useState<Array<{ tick: number; tiles: TileFrame4D[] }>>([]);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const [snapshotSeq, setSnapshotSeq] = useState<number>(0);
  const [snapshotFeedback, setSnapshotFeedback] = useState<string | null>(null);
  const [tileSearchInput, setTileSearchInput] = useState<string>('');
  const [tileSearchError, setTileSearchError] = useState<string | null>(null);
  const [hoveredBranchIdx, setHoveredBranchIdx] = useState<number | null>(null);
  const [showPipelinePanel, setShowPipelinePanel] = useState<boolean>(false);
  const [showGuide, setShowGuide] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(GUIDE_DISMISSED_KEY) === 'open';
    } catch {
      return false;
    }
  });

  // 24-tick 4D Causal Time-Scrub ring buffer
  useEffect(() => {
    if (tiles.length === 0) return;
    setFrameHistory((prev) => {
      if (prev.length > 0 && prev[prev.length - 1].tick === tick) return prev;
      const next = [...prev, { tick, tiles: tiles.slice() }];
      return next.length > 24 ? next.slice(next.length - 24) : next;
    });
  }, [tick, tiles]);

  const activeFrame =
    scrubIndex !== null && frameHistory[scrubIndex] ? frameHistory[scrubIndex] : null;
  const activeTiles = activeFrame ? activeFrame.tiles : tiles;
  const activeTick = activeFrame ? activeFrame.tick : tick;

  const stitchedPlan = useMemo(
    () => computeStitchedHilbertPlan(activeTiles, envelope, modality, hilbertConfig),
    [activeTiles, envelope, modality, hilbertConfig],
  );

  const toggleGuide = useCallback((next?: boolean) => {
    setShowGuide((prev) => {
      const target = typeof next === 'boolean' ? next : !prev;
      try {
        window.localStorage.setItem(GUIDE_DISMISSED_KEY, target ? 'open' : 'closed');
      } catch {
        // Ignore storage failures
      }
      return target;
    });
  }, []);

  const selectedTile = useMemo(
    () => activeTiles.find((t) => t.tileId === selectedTileId) ?? activeTiles[0] ?? null,
    [activeTiles, selectedTileId],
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

  // Top-5 hottest tiles sorted by |actualQ15 - predQ15|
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

  const telemetryWindow = useMemo(() => history.slice(-120), [history]);
  const telemetryTicks = useMemo(() => telemetryWindow.map((h) => h.tick), [telemetryWindow]);

  const telemetrySeries = useMemo<TelemetrySeriesConfig[]>(() => {
    if (telemetryMode === 'savings') {
      return [
        {
          id: 'savings',
          label: 'QPU savings',
          color: '#34D399',
          unit: '%',
          values: telemetryWindow.map((h) => h.savingsPct),
          areaFill: true,
          decimals: 1,
        },
        {
          id: 'divergent',
          label: 'Divergent',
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
          label: 'Dispatch',
          color: '#CBD5E1',
          unit: ' ms',
          values: telemetryWindow.map((h) => Number((h.executionUs / 1000).toFixed(3))),
          areaFill: true,
          decimals: 2,
        },
        {
          id: 'gpu_ms',
          label: 'GPU',
          color: '#ff4d00',
          unit: ' ms',
          values: telemetryWindow.map((h) => Number((h.gpuLatencyUs / 1000).toFixed(3))),
          decimals: 2,
        },
        {
          id: 'cpu_ms',
          label: 'CPU parity',
          color: '#94A3B8',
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
        label: 'Dense baseline',
        color: '#64748B',
        unit: ' KB',
        values: telemetryWindow.map((h) =>
          Number(((h.baselineBytes || h.totalTiles * 32) / 1024).toFixed(2)),
        ),
        dashed: true,
        decimals: 2,
      },
      {
        id: 'compacted_kb',
        label: 'Compacted',
        color: '#34D399',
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
        a.download = `workbenchq-lattice-t${tick}-${viewMode3D ? '3d' : '2d'}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setSnapshotFeedback('Saved PNG');
        onShowToast?.('Saved 4D lattice frame as PNG.');
        window.setTimeout(() => setSnapshotFeedback(null), 2000);
      } catch {
        setSnapshotFeedback('Failed');
        window.setTimeout(() => setSnapshotFeedback(null), 2000);
      }
    },
    [onShowToast, tick, viewMode3D],
  );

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

  const handleSendStitchedToCompiler = useCallback(() => {
    const items = stitchedPlan.partitions.map((part) => {
      const adjSeam = stitchedPlan.seams.find(
        (s) => s.fromPartition === part.partitionId || s.toPartition === part.partitionId,
      );
      return {
        id: `hilbert_${stitchedPlan.config.axis}_p${part.partitionId}_t${activeTick}`,
        label: `${part.label} · χ=${stitchedPlan.config.bondChi}`,
        source: 'stitched_hilbert' as const,
        qasmSource: part.qasmSubcircuit,
        modality,
        partitionIndex: part.partitionId,
        bondChi: stitchedPlan.config.bondChi,
        seamFidelityPct: adjSeam?.seamFidelityPct ?? stitchedPlan.globalFidelityPct,
        createdAtMs: Date.now(),
      };
    });
    jepaFunctionBus.enqueueBatchSubcircuits(items);
    onShowToast?.(
      `Cut ${items.length} Stitched Hilbert sub-circuits and queued them for parallel QIR + Quil compilation.`,
    );
    onNavigateTab?.('compiler');
  }, [activeTick, modality, onNavigateTab, onShowToast, stitchedPlan]);

  const handleSyncStitchedToMesh = useCallback(() => {
    onSyncStitchedToMesh?.(stitchedPlan);
    onShowToast?.(
      `Synced ${stitchedPlan.partitions.length} Hilbert subspaces (${stitchedPlan.globalFidelityPct}% fidelity) to Multi-QPU Mesh.`,
    );
    onNavigateTab?.('mesh');
  }, [onNavigateTab, onShowToast, onSyncStitchedToMesh, stitchedPlan]);

  const handleCertifyStitchOnServer = useCallback(async () => {
    setStitchCertLoading(true);
    try {
      const headers = await buildApiHeaders();
      const resp = await fetch('/api/lattice/stitch', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          axis: stitchedPlan.config.axis,
          partitionCount: stitchedPlan.config.partitionCount,
          bondChi: stitchedPlan.config.bondChi,
          tileCount: activeTiles.length,
          globalFidelityPct: stitchedPlan.globalFidelityPct,
          meanEntropyBits: stitchedPlan.meanEntropyBits,
          maxTruncationError: stitchedPlan.maxTruncationError,
          seams: stitchedPlan.seams.map((s) => ({
            seamId: s.seamId,
            entropyBits: s.entropyBits,
            truncationError: s.truncationError,
            seamFidelityPct: s.seamFidelityPct,
          })),
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as { certificateSha256?: string };
      setStitchCertResult({
        sha256: data.certificateSha256 ?? stitchedPlan.certificateSha256,
        jepaGen: resp.headers.get('X-JEPA-Gen'),
        verifiedAtMs: Date.now(),
      });
      onShowToast?.('Stitched Hilbert MPS certificate verified on backend.');
    } catch {
      setStitchCertResult({
        sha256: stitchedPlan.certificateSha256,
        jepaGen: 'local',
        verifiedAtMs: Date.now(),
      });
      onShowToast?.('Certified Stitched Hilbert MPS hash locally.');
    } finally {
      setStitchCertLoading(false);
    }
  }, [activeTiles.length, onShowToast, stitchedPlan]);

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

  // Keyboard shortcuts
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
    ? Math.round((selectedResidual / Math.max(1, envelope.epsQ15)) * 100)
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
    if (envelope.epsQ15 <= 64 && envelope.maxDeltaQ15 <= 2048 && envelope.maxResyncTicks <= 16) return 'tight';
    if (envelope.epsQ15 === 128 && envelope.maxDeltaQ15 === 4096 && envelope.maxResyncTicks === 32) return 'balanced';
    if (envelope.epsQ15 >= 320 && envelope.maxDeltaQ15 >= 6144) return 'throughput';
    return null;
  }, [envelope.epsQ15, envelope.maxDeltaQ15, envelope.maxResyncTicks]);

  const scrollToExperimentLab = useCallback(() => {
    const el = document.getElementById('lattice-experiment-lab');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* ===================================================================== */}
      {/* COMPACT HERO HEADER                                                   */}
      {/* ===================================================================== */}
      <QuantumHeroHeader
        accent="copper"
        meta={
          <>
            <span className="inline-flex items-center gap-1.5 font-mono font-medium text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-[#ff4d00]" aria-hidden="true" />
              Tick {tick}
            </span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono text-[#D6DAE6]">{tileCount} tiles</span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono text-[#D6DAE6]">{activeModalityMeta.label}</span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className={!forceCpu && backend === 'webgpu' ? 'font-mono text-emerald-400' : 'font-mono text-[#9BA4BA]'}>
              {forceCpu ? 'CPU parity' : backend === 'webgpu' ? 'WebGPU' : 'CPU'}
            </span>
            {fleetOnlineCount > 0 && (
              <>
                <span aria-hidden="true" className="text-white/20">·</span>
                <span className="font-mono text-emerald-400">
                  {fleetOnlineCount}/{fleetNodesCount} QPUs
                  {activeMeshName ? ` · ${activeMeshName}` : ''}
                </span>
              </>
            )}
          </>
        }
        title="4D Quantum Lattice"
        subtitle="Stream Q15 lattice drift, slice 4D slabs, and test speculative QPU bounds."
        actions={
          <>
            <button
              type="button"
              onClick={onInjectAnomaly}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-[#ff4d00]/55 hover:text-white"
              title="Inject a Q15 phase-drift spike"
            >
              <Zap className="h-3.5 w-3.5 text-[#ff6e30]" />
              <span>Spike</span>
            </button>

            <button
              type="button"
              onClick={onStepOnce}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
              title="Step simulation 1 tick"
            >
              <SkipForward className="h-3.5 w-3.5 text-[#DCE2EE]" />
              <span>Step</span>
            </button>

            <button
              type="button"
              onClick={onResetStream}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.04] text-[#C8CDD9] transition-colors hover:border-white/25 hover:text-white"
              title="Reset stream to tick 1"
              aria-label="Reset stream"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-4 text-xs font-semibold text-white whitespace-nowrap shadow-[0_8px_24px_-10px_rgba(255,77,0,0.75)] transition-colors hover:bg-[#ff621f]"
              title="Play or pause stream (Space)"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Live'}</span>
            </button>
          </>
        }
        footer={
          <>
            <nav
              aria-label="Viewport projection mode"
              className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14]/90 p-0.5"
            >
              <button
                type="button"
                aria-pressed={viewMode3D}
                onClick={() => {
                  if (!viewMode3D) onToggleViewMode3D();
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  viewMode3D
                    ? 'bg-[#ff4d00] text-white shadow-[0_0_16px_-4px_rgba(255,77,0,0.65)]'
                    : 'text-[#9BA1B0] hover:text-white'
                }`}
              >
                <span>3D Lattice</span>
              </button>
              <button
                type="button"
                aria-pressed={!viewMode3D}
                onClick={() => {
                  if (viewMode3D) onToggleViewMode3D();
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  !viewMode3D
                    ? 'bg-[#ff4d00] text-white shadow-[0_0_16px_-4px_rgba(255,77,0,0.65)]'
                    : 'text-[#9BA1B0] hover:text-white'
                }`}
              >
                <span>2D Slabs</span>
              </button>
            </nav>

            <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#9BA4BA]">
              <button
                type="button"
                onClick={() => setTheaterMode((v) => !v)}
                className={`hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  theaterMode ? 'text-[#ff6e30]' : 'hover:text-white'
                }`}
                title="Toggle full-width stage focus (T)"
              >
                {theaterMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                <span>{theaterMode ? 'Split view' : 'Focus stage'}</span>
              </button>

              <span aria-hidden="true" className="hidden text-white/20 sm:inline">·</span>
              <button
                type="button"
                onClick={onToggleForceCpu}
                aria-pressed={!forceCpu && backend === 'webgpu'}
                title={
                  wgpuAdapterName
                    ? `Adapter: ${wgpuAdapterName}. Toggle WebGPU vs CPU parity`
                    : 'Toggle WebGPU vs CPU parity'
                }
                className={`inline-flex items-center gap-1.5 font-mono text-[11px] whitespace-nowrap transition-colors ${
                  !forceCpu && backend === 'webgpu' ? 'text-emerald-300 hover:text-emerald-200' : 'hover:text-white'
                }`}
              >
                <Cpu className="h-3.5 w-3.5 shrink-0" />
                <span>{forceCpu ? 'CPU parity' : 'WebGPU'}</span>
              </button>

              {onPrecompileWebGpu && (
                <>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <button
                    type="button"
                    disabled={webgpuPrecompileStatus === 'compiling'}
                    onClick={() => {
                      setShowPipelinePanel((v) => !v);
                      if (webgpuPrecompileStatus !== 'ready') {
                        void onPrecompileWebGpu(false);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 font-mono text-[11px] whitespace-nowrap transition-colors disabled:opacity-60 ${
                      webgpuPrecompileStatus === 'ready'
                        ? 'text-emerald-300 hover:text-emerald-200'
                        : webgpuPrecompileStatus === 'compiling'
                          ? 'text-amber-300'
                          : 'hover:text-white'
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
                          ? `WGSL ${webgpuPrecompileReport.warmedCount}/${webgpuPrecompileReport.totalKernels}`
                          : 'WGSL Cache'}
                    </span>
                  </button>
                </>
              )}

              {onDiscussInChat && (
                <>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <button
                    type="button"
                    onClick={handleShareLatticeToChat}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap transition-colors hover:text-white"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-[#ff6e30]" />
                    <span>Discuss</span>
                  </button>
                </>
              )}
            </div>
          </>
        }
        extra={
          (showPipelinePanel || webgpuPrecompileStatus === 'compiling') && (
            <div className="wb-lattice-subcard px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] tabular-nums">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                    <CheckCircle2
                      className={`h-3.5 w-3.5 ${
                        webgpuPrecompileStatus === 'ready'
                          ? 'text-emerald-400'
                          : webgpuPrecompileStatus === 'compiling'
                            ? 'text-amber-300'
                            : 'text-[#DCE2EE]'
                      }`}
                    />
                    WebGPU WGSL Cache
                  </span>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <span className="text-[#9BA4BA]">
                    {webgpuPrecompileReport
                      ? `${webgpuPrecompileReport.adapterName} · ${
                          webgpuPrecompileReport.supported
                            ? `${webgpuPrecompileReport.warmedCount}/${webgpuPrecompileReport.totalKernels} warm · ${(
                                webgpuPrecompileReport.persistedShaderBytes / 1024
                              ).toFixed(1)} KB IDB`
                            : 'Q15 CPU parity active'
                        }`
                      : 'Compiling shader modules…'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onConnectWebGpuNodeToMesh && (
                    <button
                      type="button"
                      disabled={connectingWebGpuNode}
                      onClick={() => void onConnectWebGpuNodeToMesh()}
                      className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#ff4d00]/45 bg-[#ff4d00]/14 px-2.5 text-[11px] font-medium text-white whitespace-nowrap transition-colors hover:bg-[#ff4d00]/25 disabled:opacity-60"
                    >
                      <Network className="h-3 w-3 text-[#ff6e30]" />
                      <span>{connectingWebGpuNode ? 'Attaching…' : 'Attach GPU'}</span>
                    </button>
                  )}
                  {onPrecompileWebGpu && (
                    <button
                      type="button"
                      disabled={webgpuPrecompileStatus === 'compiling'}
                      onClick={() => void onPrecompileWebGpu(true)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#12141B] px-2.5 font-mono text-[11px] text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${webgpuPrecompileStatus === 'compiling' ? 'animate-spin' : ''}`}
                      />
                      <span>Re-warm</span>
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
                          ? 'text-[#ff7a3d]'
                          : kernel.status === 'cpu_fallback'
                            ? 'text-[#9BA4BA]'
                            : 'text-rose-400';
                    const statusLabel =
                      kernel.status === 'memory_hit'
                        ? 'L1 Warm'
                        : kernel.status === 'storage_warmed'
                          ? 'IDB Warm'
                          : kernel.status === 'compiled'
                            ? `${kernel.compileMs}ms`
                            : kernel.status === 'cpu_fallback'
                              ? 'CPU Q15'
                              : 'Error';
                    return (
                      <div
                        key={kernel.cacheKey}
                        className="flex items-center justify-between gap-2 bg-[#12141B] px-3 py-1.5 font-mono text-[10.5px] tabular-nums"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[#E4E7EF]">{kernel.label}</div>
                          <div className="truncate text-[10px] text-[#7E89A1]">{kernel.entryPoint}</div>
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

      {/* ===================================================================== */}
      {/* COLLAPSED-DEFAULT GLASSMORPHIC WORKFLOW GUIDE                         */}
      {/* ===================================================================== */}
      <section
        aria-label="4D Lattice workflow guide"
        className={`wb-guide-glass ${showGuide ? 'wb-guide-glass--expanded' : ''}`}
      >
        <div aria-hidden="true" className="wb-guide-blur-a" />
        <div aria-hidden="true" className="wb-guide-blur-b" />

        <button
          type="button"
          onClick={() => toggleGuide()}
          aria-expanded={showGuide}
          className="relative z-10 flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.02]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#ff4d00]/35 bg-[#ff4d00]/15 text-[#ff6e30]">
              <BookOpen className="h-3.5 w-3.5" />
            </span>
            <span className="truncate font-display text-xs font-semibold text-white sm:text-[13px]">
              Lattice Workflow &amp; Shortcuts
            </span>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-[#B6BCCB]">
            <span className="hidden sm:inline">{showGuide ? 'Hide' : 'Expand'}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-[#ff6e30] transition-transform duration-200 ${
                showGuide ? 'rotate-180' : ''
              }`}
            />
          </span>
        </button>

        <div className={`wb-guide-collapse relative z-10 ${showGuide ? 'wb-guide-collapse--open' : ''}`}>
          <div>
            <div className="space-y-2.5 border-t border-white/[0.08] px-4 pb-3.5 pt-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <button
                  type="button"
                  onClick={onInjectAnomaly}
                  className="wb-lattice-subcard flex items-center gap-2.5 px-3 py-2 text-left transition-colors hover:border-[#ff4d00]/45"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#ff6e30] tabular-nums">01</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Inject Drift Spike</div>
                    <div className="truncate text-[11px] text-[#8E98B0]">Test envelope clamp reaction.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={selectWorstTile}
                  className="wb-lattice-subcard flex items-center gap-2.5 px-3 py-2 text-left transition-colors hover:border-[#ff4d00]/45"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#DCE2EE] tabular-nums">02</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Focus Peak Tile</div>
                    <div className="truncate text-[11px] text-[#8E98B0]">Jump camera to max residual.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDockTab('physics');
                    setRicciOverlay(true);
                  }}
                  className="wb-lattice-subcard flex items-center gap-2.5 px-3 py-2 text-left transition-colors hover:border-emerald-400/45"
                >
                  <span className="font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">03</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Inspect Ricci Curvature</div>
                    <div className="truncate text-[11px] text-[#8E98B0]">Overlay prediction error field.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={scrollToExperimentLab}
                  className="wb-lattice-subcard flex items-center gap-2.5 px-3 py-2 text-left transition-colors hover:border-white/30"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#D4D4DC] tabular-nums">04</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Run A/B Experiment</div>
                    <div className="truncate text-[11px] text-[#8E98B0]">Benchmark tuning levers live.</div>
                  </div>
                </button>
              </div>

              <div className="hidden flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-[#7E89A1] lg:flex">
                <span>Space Play · 1/2/3 Camera · F Focus · R Reset · G Ricci · T Theater</span>
                <span>Drag Explode slider to separate 4D temporal t-slabs vertically</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* 4-CELL INTERACTIVE KPI RAIL                                           */}
      {/* ===================================================================== */}
      <section
        aria-label="4D Lattice live telemetry metrics"
        className="wb-lattice-glass grid grid-cols-2 gap-px overflow-hidden bg-white/[0.08] lg:grid-cols-4"
      >
        <button
          type="button"
          onClick={() => setDockTab('envelope')}
          className="group bg-[#13151A] px-3 py-2.5 text-left transition-colors hover:bg-[#191C24] sm:px-4 sm:py-3.5"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#8E98B0] group-hover:text-white">
            <span>Lattice scale</span>
            <span className="font-mono text-[10.5px] text-[#758099]">Tune</span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 font-mono tabular-nums">
            <span className="text-lg sm:text-xl leading-none font-semibold text-white">
              {effectiveQubits.toLocaleString()}
            </span>
            <span className="text-xs text-[#7E89A1]">Q eff.</span>
          </div>
          <div className="mt-1.5 truncate font-mono text-[11px] tabular-nums text-[#858F9E]">
            {tileCount} tiles · {activeModalityMeta.qubits}Q/tile
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTelemetryMode('savings')}
          className="group bg-[#13151A] px-3 py-2.5 text-left transition-colors hover:bg-[#191C24] sm:px-4 sm:py-3.5"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#8E98B0] group-hover:text-white">
            <span>QPU compute saved</span>
            <span className="font-mono text-[10.5px] text-[#758099]">Chart</span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 font-mono tabular-nums">
            <span className="text-lg sm:text-xl leading-none font-semibold text-emerald-400">
              {latestReport ? latestReport.savingsPct.toFixed(1) : '—'}
            </span>
            <span className="text-xs text-emerald-400/70">%</span>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1 w-12 sm:w-14 overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full bg-emerald-400 transition-all duration-300"
                style={{ width: `${savingsPctVal}%` }}
              />
            </div>
            <span className="truncate font-mono text-[11px] tabular-nums text-[#858F9E]">
              {readbackSavedPct > 0 ? `-${readbackSavedPct}% IO` : 'prefix compact'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((prev) => (prev === 'divergent' ? 'all' : 'divergent'))
          }
          className={`group px-3 py-2.5 text-left transition-colors sm:px-4 sm:py-3.5 ${
            statusFilter === 'divergent' ? 'bg-[#1C1F2A]' : 'bg-[#13151A] hover:bg-[#191C24]'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#8E98B0] group-hover:text-white">
            <span>Divergent</span>
            <span className={`font-mono text-[10.5px] ${statusFilter === 'divergent' ? 'text-[#ff6e30]' : 'text-[#758099]'}`}>
              {statusFilter === 'divergent' ? 'Filtered' : 'Filter'}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 font-mono tabular-nums">
            <span
              className={`text-lg sm:text-xl leading-none font-semibold ${
                statusCounts.divergent > 0 ? 'text-[#ff6e30]' : 'text-white'
              }`}
            >
              {statusCounts.divergent}
            </span>
            <span className="text-xs text-[#7E89A1]">/ {tileCount}</span>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1 w-12 sm:w-14 overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full bg-[#ff4d00] transition-all duration-300"
                style={{ width: `${divergentPct}%` }}
              />
            </div>
            <span className="truncate font-mono text-[11px] tabular-nums text-[#858F9E]">
              RMSE {latestReport ? latestReport.rmseQ15.toFixed(1) : '0.0'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setDockTab('physics')}
          className="group bg-[#13151A] px-3 py-2.5 text-left transition-colors hover:bg-[#191C24] sm:px-4 sm:py-3.5"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#8E98B0] group-hover:text-white">
            <span>Spacetime</span>
            <span className="font-mono text-[10.5px] text-[#758099]">Inspect</span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 font-mono tabular-nums">
            <span className="text-lg sm:text-xl leading-none font-semibold text-white">
              {(reggeSnapshot.flatnessPct ?? 0).toFixed(0)}
            </span>
            <span className="text-xs text-[#7E89A1]">% flat</span>
          </div>
          <div className="mt-1.5 truncate font-mono text-[11px] tabular-nums text-[#858F9E]">
            Ricci {reggeSnapshot.meanRicciScalar.toFixed(2)} · Mesh {erEprCheck.integrityPct.toFixed(0)}%
          </div>
        </button>
      </section>

      {/* ===================================================================== */}
      {/* 4D CONSTELLATION STAGE + PRECISION INSPECTOR                          */}
      {/* ===================================================================== */}
      <div
        className={`grid grid-cols-1 items-stretch gap-4 sm:gap-5 ${
          theaterMode ? 'lg:grid-cols-1' : 'lg:grid-cols-12'
        }`}
      >
        {/* Spatial 3D/2D Stage */}
        <section
          aria-label="4D quantum constellation viewport"
          className={`wb-lattice-glass flex flex-col overflow-hidden ${
            theaterMode ? 'lg:col-span-1' : 'lg:col-span-8'
          }`}
        >
          {/* Stage Top Control Bar */}
          <div className="flex flex-col gap-2 border-b border-white/[0.08] bg-[#12141B]/90 px-3 py-2.5 sm:px-4 xl:flex-row xl:items-center xl:justify-between">
            {/* Status Filter Tabs */}
            <div
              role="tablist"
              aria-label="Filter lattice tiles by status"
              className="no-scrollbar flex items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5"
            >
              {FILTER_OPTIONS.map((opt) => {
                const count = statusCounts[opt.id];
                const isActive = statusFilter === opt.id;
                const countTone =
                  opt.id === 'divergent' && count > 0
                    ? 'text-[#ff6e30]'
                    : opt.id === 'resync' && count > 0
                      ? 'text-amber-300'
                      : opt.id === 'anchored' && count > 0
                        ? 'text-emerald-300'
                        : opt.id === 'rolled_back' && count > 0
                          ? 'text-rose-300'
                          : isActive
                            ? 'text-white'
                            : 'text-[#758099]';

                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setStatusFilter(opt.id)}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-[#ff4d00]/22 text-white border border-[#ff4d00]/45'
                        : 'text-[#8B95A8] hover:text-white border border-transparent'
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
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              {availableSlabs.length > 1 && (
                <div className="no-scrollbar inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-md border border-white/[0.08] bg-[#0D0F14] px-1.5 py-0.5 font-mono text-[10.5px]">
                  <span className="px-1 text-[#7E89A1]">Slab</span>
                  <button
                    type="button"
                    onClick={() => setSlabSliceT(null)}
                    className={`rounded px-1.5 py-0.5 transition-colors ${
                      effectiveSlabT === null
                        ? 'bg-white/[0.14] text-white'
                        : 'text-[#8C95A8] hover:text-white'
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
                          ? 'bg-[#ff4d00] text-white'
                          : 'text-[#8C95A8] hover:text-white'
                      }`}
                    >
                      t{tVal}
                    </button>
                  ))}
                </div>
              )}

              {viewMode3D && availableSlabs.length > 1 && effectiveSlabT === null && (
                <label
                  title="Explode 4D temporal t-slabs vertically"
                  className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#0D0F14] px-2 font-mono text-[10.5px] text-[#9AA4BA] tabular-nums"
                >
                  <Layers className="h-3 w-3 text-[#ff6e30]" />
                  <span className="hidden sm:inline">Explode</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={2}
                    value={Math.round(slabExplode * 100)}
                    onChange={(e) => setSlabExplode(Number(e.target.value) / 100)}
                    aria-label="4D temporal slab separation"
                    className="h-1 w-14 cursor-pointer accent-[#ff4d00]"
                  />
                  <span className="w-7 text-right text-[#ff6e30]">
                    {Math.round(slabExplode * 100)}%
                  </span>
                </label>
              )}

              <form onSubmit={handleTileJumpSubmit} className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2 h-3 w-3 text-[#6E7891]" />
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
                  className={`h-7 w-[86px] rounded-md border bg-[#0D0F14] pl-6 pr-2 font-mono text-[11px] text-white placeholder:text-[#6E7891] focus:outline-none ${
                    tileSearchError
                      ? 'border-rose-400/60 focus:border-rose-400'
                      : 'border-white/[0.08] focus:border-[#ff4d00]/65'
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
            previewHeightClass="h-[270px]"
            className="flex-1 bg-[#0F1117]"
            fullscreenControls={
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onInjectAnomaly}
                  aria-label="Inject drift spike"
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-white/[0.12] bg-[#181B24] px-2.5 text-[11px] text-white"
                >
                  <Zap className="h-3.5 w-3.5 text-[#ff6e30]" />
                  <span className="hidden xs:inline">Spike</span>
                </button>
                <button
                  type="button"
                  onClick={onStepOnce}
                  aria-label="Step one tick"
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-white/[0.12] bg-[#181B24] px-2.5 text-[11px] text-white"
                >
                  <SkipForward className="h-3.5 w-3.5 text-[#D1D6E4]" />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pause stream' : 'Play stream'}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#ff4d00] px-3 text-[11px] font-semibold text-white"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
              </div>
            }
          >
            <ConstellationCanvas
              tiles={activeTiles}
              selectedTileId={selectedTile?.tileId ?? null}
              onSelectTile={(id) => handleSelectAndFocus(id, false)}
              statusFilter={statusFilter}
              viewMode3D={viewMode3D}
              epsQ15={envelope.epsQ15}
              maxResyncTicks={envelope.maxResyncTicks}
              slabSliceT={effectiveSlabT}
              slabExplode={effectiveSlabT === null ? slabExplode : 0}
              autoOrbit={autoOrbit && viewportPolicy.motionMode !== 'reduced'}
              snapshotSeq={snapshotSeq}
              onSnapshotReady={handleSnapshotReady}
              onUserInteract={() => setActiveCameraPreset(null)}
              hideInternalHud
              externalCameraCommand={cameraCmd}
              externalRicciOverlay={ricciOverlay}
              stitchedPlan={stitchedPlan}
              showSchmidtSeams={showSchmidtSeams}
              heightClass={
                theaterMode
                  ? 'h-full md:h-[64vh] md:min-h-[440px]'
                  : 'h-full md:h-[460px] lg:h-[550px]'
              }
            />
          </MobileVisualizerFrame>

          {/* 4D Causal Time-Scrub Strip (24-tick rolling replay buffer) */}
          {frameHistory.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-[#0F1219]/95 px-3 py-1.5 font-mono text-[10.5px] text-[#9AA4BA] sm:px-4">
              <div className="flex items-center gap-2">
                <Clock className="h-3 w-3 text-[#ff6e30]" />
                <span className="text-white/90">4D Causal Scrub</span>
                <span className={scrubIndex === null ? 'text-emerald-400' : 'text-amber-300'}>
                  {scrubIndex === null ? `LIVE · t${activeTick}` : `REPLAY · t${activeTick}`}
                </span>
              </div>
              <div className="flex flex-1 items-center gap-2 max-w-xs sm:max-w-sm">
                <input
                  type="range"
                  min={0}
                  max={frameHistory.length - 1}
                  value={scrubIndex === null ? frameHistory.length - 1 : scrubIndex}
                  onChange={(e) => {
                    const idx = Number(e.target.value);
                    setScrubIndex(idx >= frameHistory.length - 1 ? null : idx);
                  }}
                  aria-label="4D causal time scrub"
                  className="h-1 flex-1 cursor-pointer accent-[#ff4d00]"
                />
                {scrubIndex !== null && (
                  <button
                    type="button"
                    onClick={() => setScrubIndex(null)}
                    className="rounded border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/25"
                  >
                    Live
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Stage Footer: Unified Legend + Camera Controls + Ricci + PNG */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#12141B]/90 px-3 py-2.5 sm:px-4">
            {ricciOverlay ? (
              <div className="flex items-center gap-2 font-mono text-[11px] text-[#9AA4BA]">
                <span className="text-[#C8D0E0]">Flat</span>
                <span
                  aria-hidden="true"
                  className="h-2 w-24 rounded-sm"
                  style={{
                    background:
                      'linear-gradient(90deg, #64748B 0%, #94A3B8 45%, #FF4D00 100%)',
                  }}
                />
                <span className="text-[#ff6e30]">High surprise</span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#9AA4BA]">
                <span className="inline-flex items-center gap-1.5 text-slate-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-300" aria-hidden="true" />
                  Nominal
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#ff6e30]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#ff4d00]" aria-hidden="true" />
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

            <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto font-mono text-[11px]">
              {viewMode3D && (
                <>
                  {(['perspective', 'top', 'front'] as CameraPreset[]).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => issueCameraCommand(preset)}
                      className={`min-h-[28px] rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                        activeCameraPreset === preset
                          ? 'bg-[#ff4d00] font-medium text-white'
                          : 'text-[#9AA4BA] hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      {preset === 'top' ? 'Top' : preset === 'front' ? 'Front' : 'Persp'}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => issueCameraCommand('focus')}
                    disabled={!selectedTile}
                    title="Focus selected tile (F)"
                    className={`inline-flex min-h-[28px] items-center gap-1 rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                      activeCameraPreset === 'focus'
                        ? 'bg-white/[0.15] text-white'
                        : 'text-[#9AA4BA] hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                    Focus
                  </button>
                  <button
                    type="button"
                    onClick={() => setAutoOrbit((v) => !v)}
                    title="Toggle camera auto-orbit"
                    className={`inline-flex min-h-[28px] items-center gap-1 rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                      autoOrbit
                        ? 'border border-[#ff4d00]/45 bg-[#ff4d00]/16 text-[#ff935e]'
                        : 'text-[#9AA4BA] hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <Orbit className="h-3 w-3" />
                    Orbit
                  </button>
                  <button
                    type="button"
                    onClick={() => issueCameraCommand('reset')}
                    title="Reset camera (R)"
                    className="min-h-[28px] rounded px-2 py-1 text-[#9AA4BA] transition-colors hover:bg-white/[0.06] hover:text-white whitespace-nowrap shrink-0"
                  >
                    Reset
                  </button>
                  <span className="mx-0.5 hidden h-3.5 w-px bg-white/[0.12] sm:inline-block" aria-hidden="true" />
                </>
              )}

              <button
                type="button"
                onClick={() => setShowSchmidtSeams((v) => !v)}
                title="Toggle 3D Stitched Hilbert Schmidt seam membranes"
                className={`min-h-[28px] rounded border px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                  showSchmidtSeams
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/[0.08] bg-transparent text-[#9AA4BA] hover:border-white/20 hover:text-white'
                }`}
              >
                Seams {showSchmidtSeams ? 'ON' : 'OFF'}
              </button>

              <button
                type="button"
                onClick={() => setRicciOverlay((v) => !v)}
                title="Toggle Ricci curvature heatmap (G)"
                className={`min-h-[28px] rounded border px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                  ricciOverlay
                    ? 'border-[#ff4d00]/55 bg-[#ff4d00]/20 text-[#ff8a4c]'
                    : 'border-white/[0.08] bg-transparent text-[#9AA4BA] hover:border-white/20 hover:text-white'
                }`}
              >
                Ricci {ricciOverlay ? 'ON' : 'OFF'}
              </button>

              <button
                type="button"
                onClick={() => setSnapshotSeq((s) => s + 1)}
                title="Download PNG snapshot"
                className="inline-flex min-h-[28px] items-center gap-1 rounded border border-white/[0.08] bg-transparent px-2 py-1 text-[#9AA4BA] transition-colors hover:border-white/20 hover:text-white whitespace-nowrap shrink-0"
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
          className={`wb-lattice-glass flex flex-col overflow-hidden ${
            theaterMode ? 'lg:col-span-1 lg:max-h-[540px]' : 'lg:col-span-4 lg:h-[678px]'
          }`}
        >
          {/* Tab Switcher */}
          <div
            role="tablist"
            aria-label="Inspector tabs"
            className="no-scrollbar flex items-center overflow-x-auto border-b border-white/[0.08] bg-[#12141B]/90"
          >
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === 'inspector'}
              onClick={() => setDockTab('inspector')}
              className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1 border-b-2 px-2 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                dockTab === 'inspector'
                  ? 'border-[#ff4d00] bg-white/[0.04] text-white'
                  : 'border-transparent text-[#8E98B0] hover:text-white'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5 shrink-0" />
              <span>Tile</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === 'hilbert'}
              onClick={() => setDockTab('hilbert')}
              className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1 border-b-2 px-2 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                dockTab === 'hilbert'
                  ? 'border-[#ff4d00] bg-white/[0.04] text-white'
                  : 'border-transparent text-[#8E98B0] hover:text-white'
              }`}
            >
              <Scissors className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>Hilbert</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === 'envelope'}
              onClick={() => setDockTab('envelope')}
              className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1 border-b-2 px-2 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                dockTab === 'envelope'
                  ? 'border-[#ff4d00] bg-white/[0.04] text-white'
                  : 'border-transparent text-[#8E98B0] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              <span>Bounds</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === 'physics'}
              onClick={() => setDockTab('physics')}
              className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1 border-b-2 px-2 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                dockTab === 'physics'
                  ? 'border-[#ff4d00] bg-white/[0.04] text-white'
                  : 'border-transparent text-[#8E98B0] hover:text-white'
              }`}
            >
              <Activity className="h-3.5 w-3.5 shrink-0" />
              <span>Ricci</span>
            </button>
            {universeModel && (
              <button
                type="button"
                role="tab"
                aria-selected={dockTab === 'gym'}
                onClick={() => setDockTab('gym')}
                className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1 border-b-2 px-2 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                  dockTab === 'gym'
                    ? 'border-[#ff4d00] bg-white/[0.04] text-white'
                    : 'border-transparent text-[#8E98B0] hover:text-white'
                }`}
              >
                <Orbit className="h-3.5 w-3.5 shrink-0" />
                <span>Gym</span>
              </button>
            )}
          </div>

          {/* Tab Panel Content */}
          <div className="flex-1 overflow-y-auto p-3.5 sm:p-4">
            {dockTab === 'hilbert' && (
              <div className="space-y-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Scissors className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Stitched Hilbert Space</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#8E98B0]">
                      MPS Schmidt seams · {stitchedPlan.memoryReductionFactorLabel} state compression
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowSchmidtSeams((v) => !v)}
                    className={`rounded-md border px-2 py-1 font-mono text-[10.5px] transition-colors ${
                      showSchmidtSeams
                        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/[0.1] bg-[#111319] text-[#9AA4BA]'
                    }`}
                  >
                    3D Seams {showSchmidtSeams ? 'ON' : 'OFF'}
                  </button>
                </div>

                {/* Live Fidelity / Entropy / Overhead Summary */}
                <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums">
                  <div className="wb-lattice-subcard px-2.5 py-2">
                    <div className="text-[10px] text-[#7E89A1]">Fidelity</div>
                    <div className="mt-0.5 text-sm font-semibold text-emerald-400">
                      {stitchedPlan.globalFidelityPct.toFixed(1)}%
                    </div>
                  </div>
                  <div className="wb-lattice-subcard px-2.5 py-2">
                    <div className="text-[10px] text-[#7E89A1]">Mean S_vN</div>
                    <div className="mt-0.5 text-sm font-semibold text-white">
                      {stitchedPlan.meanEntropyBits.toFixed(2)} b
                    </div>
                  </div>
                  <div className="wb-lattice-subcard px-2.5 py-2">
                    <div className="text-[10px] text-[#7E89A1]">Overhead γ²</div>
                    <div className="mt-0.5 text-sm font-semibold text-[#ff7a3d]">
                      {stitchedPlan.totalSamplingOverhead.toFixed(2)}×
                    </div>
                  </div>
                </div>

                {/* Partition Controls: K, Bond χ, Cut Axis */}
                <div className="space-y-2.5 border-y border-white/[0.07] py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#9BA4BA]">Subspaces (K)</span>
                    <div className="grid grid-cols-3 gap-1">
                      {([2, 4, 8] as HilbertPartitionCount[]).map((k) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setHilbertConfig((c) => ({ ...c, partitionCount: k }))}
                          className={`rounded border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                            hilbertConfig.partitionCount === k
                              ? 'border-[#ff4d00]/65 bg-[#ff4d00]/20 font-semibold text-white'
                              : 'border-white/[0.08] bg-[#111319] text-[#9AA4BA] hover:text-white'
                          }`}
                        >
                          K={k}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#9BA4BA]">Bond dim (χ)</span>
                    <div className="grid grid-cols-5 gap-1">
                      {([2, 4, 8, 16, 32] as HilbertBondDimension[]).map((chi) => (
                        <button
                          key={chi}
                          type="button"
                          onClick={() => setHilbertConfig((c) => ({ ...c, bondChi: chi }))}
                          className={`rounded border px-1.5 py-1 font-mono text-[10.5px] transition-colors ${
                            hilbertConfig.bondChi === chi
                              ? 'border-emerald-400/60 bg-emerald-500/18 font-semibold text-emerald-200'
                              : 'border-white/[0.08] bg-[#111319] text-[#9AA4BA] hover:text-white'
                          }`}
                        >
                          {chi}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[11px] font-medium text-[#9BA4BA]">Cut axis</span>
                    <div className="grid grid-cols-5 gap-1">
                      {(['x', 'y', 'z', 't', 'spectral'] as HilbertCutAxis[]).map((ax) => (
                        <button
                          key={ax}
                          type="button"
                          onClick={() => setHilbertConfig((c) => ({ ...c, axis: ax }))}
                          className={`rounded border px-1.5 py-1 font-mono text-[10.5px] uppercase transition-colors ${
                            hilbertConfig.axis === ax
                              ? 'border-[#ff4d00]/65 bg-[#ff4d00]/20 font-semibold text-white'
                              : 'border-white/[0.08] bg-[#111319] text-[#9AA4BA] hover:text-white'
                          }`}
                        >
                          {ax === 'spectral' ? 'Spec' : ax}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Counterfactual Cut Simulator */}
                <div className="rounded-lg border border-white/[0.09] bg-[#11141D] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white">
                      <Sparkles className="h-3.5 w-3.5 text-[#ff6e30]" />
                      JEPA Counterfactual Cut
                    </span>
                    <span className="font-mono text-[10.5px] text-emerald-400">
                      {stitchedPlan.counterfactual.recommendedAxis.toUpperCase()}-axis
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[#9AA4BA]">
                    {stitchedPlan.counterfactual.rationale}
                  </p>
                  {stitchedPlan.counterfactual.recommendedAxis !== hilbertConfig.axis && (
                    <button
                      type="button"
                      onClick={() =>
                        setHilbertConfig((c) => ({
                          ...c,
                          axis: stitchedPlan.counterfactual.recommendedAxis,
                        }))
                      }
                      className="w-full rounded-md border border-[#ff4d00]/50 bg-[#ff4d00]/16 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#ff4d00]/28"
                    >
                      Apply {stitchedPlan.counterfactual.recommendedAxis.toUpperCase()}-Cut (+
                      {stitchedPlan.counterfactual.fidelityGainPct}% fidelity)
                    </button>
                  )}
                </div>

                {/* Schmidt Singular-Value Spectra per Seam */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[10.5px] text-[#8E98B0]">
                    <span>Schmidt Seams ({stitchedPlan.seams.length})</span>
                    <span>max ε_cut {stitchedPlan.maxTruncationError.toExponential(1)}</span>
                  </div>
                  <div className="space-y-1.5">
                    {stitchedPlan.seams.slice(0, 4).map((seam) => {
                      const tone =
                        seam.recommendedAction === 'stable'
                          ? 'text-emerald-400'
                          : seam.recommendedAction === 'increase_chi'
                            ? 'text-amber-300'
                            : 'text-[#ff6e30]';
                      return (
                        <div key={seam.seamId} className="wb-lattice-subcard px-2.5 py-2 space-y-1.5">
                          <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums">
                            <span className="text-white">
                              H_{seam.fromPartition} ↔ H_{seam.toPartition}
                            </span>
                            <span className={tone}>
                              {seam.seamFidelityPct.toFixed(1)}% · S={seam.entropyBits.toFixed(2)}b
                            </span>
                          </div>
                          <div className="flex h-6 items-end gap-1">
                            {seam.schmidtValues.map((lam, idx) => (
                              <div
                                key={idx}
                                title={`λ_${idx + 1} = ${lam}`}
                                className="flex-1 rounded-t bg-gradient-to-t from-emerald-500/40 to-[#ff6e30]/85"
                                style={{ height: `${Math.max(10, Math.round(lam * 100))}%` }}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Cross-Studio Synergy Dispatch Actions */}
                <div className="space-y-1.5 border-t border-white/[0.07] pt-3">
                  <button
                    type="button"
                    onClick={handleSendStitchedToCompiler}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#ff4d00] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#ff621f]"
                  >
                    <Scissors className="h-3.5 w-3.5" />
                    <span>Cut &amp; Send {stitchedPlan.partitions.length} Sub-Circuits to Batch Compiler</span>
                  </button>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={handleSyncStitchedToMesh}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#12151E] px-2.5 py-2 text-[11px] font-medium text-[#DCE2EE] transition-colors hover:border-emerald-400/50 hover:text-white"
                    >
                      <Network className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Sync to Mesh</span>
                    </button>

                    <button
                      type="button"
                      disabled={stitchCertLoading}
                      onClick={() => void handleCertifyStitchOnServer()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#12151E] px-2.5 py-2 text-[11px] font-medium text-[#DCE2EE] transition-colors hover:border-[#ff4d00]/50 hover:text-white disabled:opacity-60"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-[#ff6e30]" />
                      <span>{stitchCertLoading ? 'Certifying…' : 'Certify API'}</span>
                    </button>
                  </div>

                  {stitchCertResult && (
                    <div className="rounded-md border border-emerald-400/25 bg-emerald-500/[0.08] px-2.5 py-1.5 font-mono text-[10px] text-emerald-200">
                      SHA-256 {stitchCertResult.sha256.slice(0, 20)}…
                      {stitchCertResult.jepaGen ? ` · JEPA Gen ${stitchCertResult.jepaGen}` : ''}
                    </div>
                  )}
                </div>
              </div>
            )}
            {dockTab === 'inspector' && (
              <div className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-medium text-[#8E98B0]">Selected tile</div>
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
                      className="min-h-[28px] rounded-md border border-white/[0.1] bg-[#111319] px-2.5 py-1 text-xs text-[#C8CCD8] hover:border-[#ff4d00]/55 hover:text-white whitespace-nowrap shrink-0"
                    >
                      Worst
                    </button>
                    <button
                      type="button"
                      onClick={selectNextAnchor}
                      className="min-h-[28px] rounded-md border border-white/[0.1] bg-[#111319] px-2.5 py-1 text-xs text-emerald-300 hover:border-emerald-400/45 hover:text-emerald-200 whitespace-nowrap shrink-0"
                    >
                      Next anchor
                    </button>
                  </div>
                </div>

                {selectedTile ? (
                  <>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                        <span className="text-[#8E98B0]">Envelope saturation</span>
                        <span
                          className={
                            boundRatioPct >= 100
                              ? 'font-semibold text-[#ff6e30]'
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
                              ? 'bg-[#ff4d00]'
                              : boundRatioPct >= 75
                                ? 'bg-amber-400'
                                : 'bg-emerald-400'
                          }`}
                          style={{ width: `${Math.min(100, boundRatioPct)}%` }}
                        />
                      </div>
                    </div>

                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-y border-white/[0.07] py-2.5 font-mono text-[11.5px] tabular-nums">
                      <div>
                        <dt className="text-[10.5px] text-[#7E89A1]">4D coord (x,y,z,t)</dt>
                        <dd className="text-white">({selectedTile.coord.join(', ')})</dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-[#7E89A1]">Anchor source</dt>
                        <dd className="text-emerald-300">
                          {selectedTile.anchorSourceQubit !== null
                            ? `QPU #${selectedTile.anchorSourceQubit}`
                            : 'JEPA projected'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-[#7E89A1]">Pred / Actual</dt>
                        <dd className="text-white">
                          {selectedTile.predQ15} / {selectedTile.actualQ15}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-[#7E89A1]">|Residual| Q15</dt>
                        <dd
                          className={
                            selectedResidual > envelope.epsQ15 ? 'font-semibold text-[#ff6e30]' : 'text-white'
                          }
                        >
                          {selectedResidual} Q15
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-[#7E89A1]">Clamped delta</dt>
                        <dd className="text-white">{selectedTile.clampedDeltaQ15} Q15</dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-[#7E89A1]">Resync horizon</dt>
                        <dd className="text-white">
                          {selectedTile.ticksSinceAnchor} / {envelope.maxResyncTicks} ticks
                        </dd>
                      </div>
                    </dl>

                    {onDiscussInChat && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleShareTileToChat}
                          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#111319] px-2.5 text-[11px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-[#ff4d00]/50 hover:text-white"
                        >
                          <MessageSquare className="h-3 w-3 text-[#ff6e30]" />
                          <span>Discuss tile</span>
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-[#8E98B0]">
                    Select a tile in the viewport to inspect its register.
                  </p>
                )}

                {/* Top-5 Hottest Tiles Watchlist */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9BA4BA]">
                      <Flame className="h-3.5 w-3.5 text-[#ff6e30]" />
                      Hot tiles
                    </span>
                    <span className="text-[10.5px] text-[#78829A]">Click to focus</span>
                  </div>
                  <div className="wb-lattice-subcard divide-y divide-white/[0.05]">
                    {hotTiles.map(({ tile, residual }) => {
                      const pct = Math.round((residual / Math.max(1, envelope.epsQ15)) * 100);
                      const isSel = selectedTile?.tileId === tile.tileId;
                      return (
                        <button
                          key={tile.tileId}
                          type="button"
                          onClick={() => handleSelectAndFocus(tile.tileId, true)}
                          className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left font-mono text-[11px] tabular-nums transition-colors ${
                            isSel
                              ? 'bg-[#ff4d00]/16 text-white'
                              : 'text-[#C8CCD8] hover:bg-white/[0.04] hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-white">#{tile.tileId}</span>
                            <span className={`font-sans text-[11px] ${tileStatusTone(tile.status)}`}>
                              {formatTileStatusLabel(tile.status)}
                            </span>
                            <span className="truncate text-[10.5px] text-[#7E89A1]">
                              ({tile.coord[0]},{tile.coord[1]},{tile.coord[2]},t{tile.coord[3]})
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={residual > envelope.epsQ15 ? 'text-[#ff6e30]' : 'text-[#9AA4BA]'}>
                              {residual}
                            </span>
                            <span className="w-10 text-right text-[10.5px] text-[#7E89A1]">{pct}%</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {dockTab === 'envelope' && (
              <div className="space-y-3.5">
                <div className="space-y-2">
                  <div className="text-xs font-medium text-[#9BA4BA]">Modality &amp; crosstalk</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {MODALITY_OPTIONS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onChangeModality(m.id)}
                        className={`min-h-[34px] rounded-md border px-2 font-mono text-[11px] transition-colors whitespace-nowrap ${
                          modality === m.id
                            ? 'border-[#ff4d00]/65 bg-[#ff4d00]/20 font-semibold text-white'
                            : 'border-white/[0.08] bg-[#111319] text-[#C8CCD8] hover:border-white/25 hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={onToggleCrosstalk}
                    className={`inline-flex w-full min-h-[34px] items-center justify-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      crosstalkActive
                        ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                        : 'border-white/[0.08] bg-[#111319] text-[#9AA4BA] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    <Radio className="h-3.5 w-3.5" />
                    Crosstalk {crosstalkActive ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="space-y-1.5 border-t border-white/[0.06] pt-3">
                  <div className="text-xs font-medium text-[#9BA4BA]">Envelope preset</div>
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
                            ? 'border-[#ff4d00]/65 bg-[#ff4d00]/20 font-semibold text-white'
                            : 'border-white/[0.08] bg-[#111319] text-[#C8CCD8] hover:border-white/25 hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 border-y border-white/[0.06] py-3">
                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-[#9AA4BA]">eps_q15 (deviation bound)</span>
                      <span className="font-semibold text-white">{envelope.epsQ15}</span>
                    </div>
                    <input
                      type="range"
                      min={24}
                      max={384}
                      step={8}
                      value={envelope.epsQ15}
                      onChange={(e) => onUpdateEnvelope({ epsQ15: Number(e.target.value) })}
                      aria-label="Deviation bound eps_q15"
                      className="w-full cursor-pointer accent-[#ff4d00]"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-[#9AA4BA]">max_delta_q15 (step clamp)</span>
                      <span className="font-semibold text-white">{envelope.maxDeltaQ15}</span>
                    </div>
                    <input
                      type="range"
                      min={256}
                      max={8192}
                      step={128}
                      value={Math.min(8192, Math.max(256, envelope.maxDeltaQ15))}
                      onChange={(e) => onUpdateEnvelope({ maxDeltaQ15: Number(e.target.value) })}
                      aria-label="Step clamp max_delta_q15"
                      className="w-full cursor-pointer accent-[#ff4d00]"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-[#9AA4BA]">max_resync_ticks (horizon)</span>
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
                      className="w-full cursor-pointer accent-[#ff4d00]"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-[#9AA4BA]">Drift intensity</span>
                      <span
                        className={`font-semibold ${
                          driftIntensity > 0.65 ? 'text-[#ff6e30]' : 'text-[#DCE2EE]'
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
                      className="w-full cursor-pointer accent-[#ff4d00]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-[#9BA4BA]">
                    <span>Active 4D tiles</span>
                    <span className="font-mono text-[11px] text-[#7E89A1] tabular-nums">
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
                            ? 'border-[#ff4d00]/65 bg-[#ff4d00]/20 font-semibold text-white'
                            : 'border-white/[0.08] bg-[#111319] text-[#9AA4BA] hover:border-white/25 hover:text-white'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[#9BA4BA]">Coupling regime</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {REGIME_OPTIONS.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => onChangeRegime(r.id)}
                        className={`min-h-[34px] rounded-md border text-xs transition-colors ${
                          regime === r.id
                            ? 'border-[#ff4d00]/65 bg-[#ff4d00]/20 font-semibold text-white'
                            : 'border-white/[0.08] bg-[#111319] text-[#9AA4BA] hover:border-white/25 hover:text-white'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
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
                onUseDynamicsPrior={universeModel?.onUseDynamicsPrior}
                onForgetDynamicsPrior={universeModel?.onForgetDynamicsPrior}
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

      {/* ===================================================================== */}
      {/* TELEMETRY + SPECULATIVE SYNDROME FUTURES                              */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 items-stretch gap-4 sm:gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <MobileAccordion
            title="Pipeline Telemetry"
            summary={latestReport ? `${latestReport.savingsPct.toFixed(1)}% saved` : 'Live series'}
            defaultOpen={false}
            desktopExpanded
          >
            <section
              aria-label="WebGPU pipeline telemetry graph"
              className="wb-lattice-glass h-full p-3.5 sm:p-5"
            >
              <WebGpuTelemetryGraph
                title="Pipeline Telemetry"
                subtitle={
                  latestReport
                    ? `${latestReport.totalTiles} tiles · ${(latestReport.executionUs / 1000).toFixed(2)} ms · ${latestReport.readbackBytes} B`
                    : 'Awaiting frames'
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
                          ? 'bg-[#ff4d00] font-semibold text-white'
                          : 'text-[#8E98B0] hover:text-white'
                      }`}
                    >
                      Savings
                    </button>
                    <button
                      type="button"
                      onClick={() => setTelemetryMode('latency')}
                      className={`rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                        telemetryMode === 'latency'
                          ? 'bg-[#ff4d00] font-semibold text-white'
                          : 'text-[#8E98B0] hover:text-white'
                      }`}
                    >
                      Latency
                    </button>
                    <button
                      type="button"
                      onClick={() => setTelemetryMode('bandwidth')}
                      className={`rounded px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                        telemetryMode === 'bandwidth'
                          ? 'bg-[#ff4d00] font-semibold text-white'
                          : 'text-[#8E98B0] hover:text-white'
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
            title="Syndrome Futures"
            summary={`${latestReport?.branches.length ?? 0} branches · ${latestReport?.rollbackCount ?? 0} rollbacks`}
            defaultOpen={false}
            desktopExpanded
          >
            <section
              aria-label="Quantum speculative decoding branches"
              className="wb-lattice-glass flex h-full flex-col justify-between p-3.5 sm:p-5"
            >
              <div>
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-white">
                      <GitBranch className="h-4 w-4 text-[#ff6e30]" />
                      Syndrome Futures
                    </h3>
                    <p className="mt-0.5 text-xs text-[#8E98B0]">
                      Top-4 speculative branches with Q15 rollback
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
                        : `Filter ${statusCounts.rolled_back}`}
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
                              ? 'border-emerald-500/35 bg-emerald-500/[0.08]'
                              : isHovered
                                ? 'border-white/20 bg-[#1A1D27]'
                                : 'border-white/[0.07] bg-[#0F1117]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                            <span className="truncate font-medium text-white">
                              B{br.branchId} · {br.syndromePattern}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[#9AA4BA]">{pct}%</span>
                              <span
                                className={
                                  br.committed
                                    ? 'font-semibold text-emerald-400'
                                    : br.rolledBack
                                      ? 'text-rose-400'
                                      : 'text-[#758099]'
                                }
                              >
                                {br.committed ? 'Committed' : br.rolledBack ? 'Rolled back' : 'Pruned'}
                              </span>
                            </div>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                              className={`h-full transition-all duration-200 ${
                                br.committed ? 'bg-emerald-400' : 'bg-[#475569]'
                              }`}
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="wb-lattice-subcard flex h-[180px] items-center justify-center text-xs text-[#8E98B0]">
                    Press Live or Step to evaluate syndrome branches.
                  </div>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5 font-mono text-[11px] text-[#7E89A1] tabular-nums">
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

      {/* ===================================================================== */}
      {/* A/B EXPERIMENT LAB                                                    */}
      {/* ===================================================================== */}
      {onRunExperiment && onApplyLever && (
        <MobileAccordion
          title="A/B Experiment Lab"
          summary="Compare tuning levers"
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
