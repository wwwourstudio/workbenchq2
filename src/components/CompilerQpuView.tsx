import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildApiHeaders } from '../lib/authHeaders';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Cpu,
  Download,
  Eraser,
  FileArchive,
  FileCheck2,
  Globe,
  HelpCircle,
  MessageSquare,
  Network,
  Play,
  Plug,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import {
  AbBenchmarkComparison,
  ChatKnowledgeAttachment,
  CircuitGateKind,
  CircuitGateOp,
  ConnectedQpuNode,
  CouplingRegime,
  DialectKind,
  GateEnvelope,
  ModalityKind,
  NavTab,
  QpuConnectionProfile,
  QpuJobRecord,
  QuantumSolverResult,
  TileFrame4D,
  WgpuAdapterDiagnostics,
} from '../types/workbench';
import {
  filterAndSortQuantumPresets,
  PRESET_CATEGORY_FILTERS,
  QUANTUM_CIRCUIT_PRESETS,
  type QuantumPresetCategoryFilter,
  type QuantumPresetGateFilter,
  type QuantumPresetSortBy,
} from '../engine/quantumSolver';
import { QuantumHeroHeader } from './QuantumHeroHeader';
import {
  computeQecThresholdMetrics,
  generateModalityTopology,
} from '../engine/compilerAndQec';
import {
  computeTwoQubitDensitySummary,
  exportGateSequenceToOpenQasm3,
  gridToOpenQasm,
  parseQasmToGrid,
  synthesizeDragPulseEnvelope,
  transpileCircuitDialect,
  triggerOpenQasm3Download,
  type OpenQasm3ExportOptions,
} from '../engine/transpiler';
import { triggerOpenQasmVerificationZipDownload } from '../engine/openQasmZipExporter';
import {
  compileOpenQasmToQirArtifacts,
  mitigateBitstringDistribution,
  QirCompileArtifact,
  QirInlineMode,
  QirLoopUnrollMode,
  QirMitigationMode,
  triggerQirArtifactDownload,
} from '../engine/qirCompiler';
import {
  computeZeroFluxBalance,
  evaluateDispatchRisk,
  gramDetAndWedge,
  ivlExpQ15,
} from '../engine/formalMath';
import { runFullNeuroQuantumAnalysis } from '../engine/neuralQuantumEngine';
import { QPU_CATALOG_SYSTEMS, QPU_MODALITY_LABELS } from '../engine/qpuCatalogAndPricing';
import { profileCircuit, scoreCatalogForCircuit } from '../engine/quantumComputeInsights';
import { getWorkbenchSessionId } from '../lib/sessionId';
import {
  CircuitLeanProofReport,
  runAutomatedCircuitLeanVerification,
} from '../engine/circuitLeanVerifier';
import { verificationLabel } from '../lib/verificationLabel';

import { OpenQasmExportModal } from './OpenQasmExportModal';
import { CircuitStepDebugger } from './CircuitStepDebugger';
import { MobileAccordion, MobileVisualizerFrame } from './mobile/MobilePrimitives';

import { lazyWithReload } from '../lib/chunkReload.ts';
const BlochSphereModal = lazyWithReload(() =>
  import('./BlochSphereModal').then((m) => ({ default: m.BlochSphereModal })),
);

const DEFAULT_Q15_WEIGHTS = [320, -140, 210, 95];
const GUIDE_DISMISSED_KEY = 'wb_compiler_guide_dismissed_v1';

type CompilerWorkspace = 'circuit' | 'hardware' | 'qec';
type ComposerTool = 'place' | 'erase';
type ReadoutTab = 'shots' | 'qubits' | 'density' | 'pulse';

const PRESET_SORT_OPTIONS: Array<{ id: QuantumPresetSortBy; label: string }> = [
  { id: 'default', label: 'Curated order' },
  { id: 'gates_asc', label: 'Gates: low to high' },
  { id: 'gates_desc', label: 'Gates: high to low' },
  { id: 'err_asc', label: 'Error budget: strict first' },
  { id: 'err_desc', label: 'Error budget: tolerant first' },
];

const PRESET_FILTER_OPTIONS: Array<{ id: QuantumPresetGateFilter; label: string }> = [
  { id: 'all', label: 'All budgets' },
  { id: 'shallow', label: '15 gates or fewer' },
  { id: 'medium', label: 'More than 15 gates' },
  { id: 'strict', label: 'Error budget ≤ 0.5%' },
  { id: 'tolerant', label: 'Error budget ≥ 0.85%' },
];

interface CompilerQpuViewProps {
  selectedPresetId: string;
  qasmSource: string;
  shots: number;
  solverResult: QuantumSolverResult;
  onSelectPreset: (id: string) => void;
  onChangeQasm: (qasm: string) => void;
  onChangeShots: (shots: number) => void;
  onRunSolver: () => void;
  modality: ModalityKind;
  onChangeModality: (m: ModalityKind) => void;
  driftIntensity: number;
  onChangeDrift: (v: number) => void;
  crosstalkActive: boolean;
  onToggleCrosstalk: () => void;
  qirNoiseGateEnabled?: boolean;
  onToggleQirNoiseGate?: (enabled: boolean) => void;
  qirJitterThresholdRad?: number;
  onChangeQirJitterThreshold?: (rad: number) => void;
  qirMitigationMode?: QirMitigationMode;
  onChangeQirMitigationMode?: (mode: QirMitigationMode) => void;
  qirLoopUnrollMode?: QirLoopUnrollMode;
  onChangeQirLoopUnrollMode?: (mode: QirLoopUnrollMode) => void;
  qirInlineMode?: QirInlineMode;
  onChangeQirInlineMode?: (mode: QirInlineMode) => void;
  abBenchmark: AbBenchmarkComparison;
  qpuConnection: QpuConnectionProfile;
  fleetNodes: ConnectedQpuNode[];
  envelope: GateEnvelope;
  regime?: CouplingRegime;
  tileCount?: number;
  webgpuPrecompileStatus?: 'idle' | 'compiling' | 'ready' | 'cpu_fallback';
  tiles: TileFrame4D[];
  weightsQ15?: number[];
  wgpuDiagnostics?: WgpuAdapterDiagnostics | null;
  parityVerified: boolean;
  onAutoConfigureReggeVqe?: () => void;
  onOpenQpuConnect: () => void;
  onOpenMeshSync: () => void;
  onDispatchDistributedRun: () => Promise<void>;
  onRecordJournalEvent: (kind: 'qpu_submit' | 'gate_envelope', summary: string, digest: string) => string;
  onExportQir?: (format?: 'both' | 'bc' | 'll') => Promise<QirCompileArtifact | null>;
  onNavigateNeural?: () => void;
  onNavigateTab?: (tab: NavTab) => void;
  onDiscussInChat?: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
}

const GATE_PALETTE: Array<{ gate: CircuitGateKind; hint: string }> = [
  { gate: 'H', hint: 'Hadamard superposition' },
  { gate: 'X', hint: 'Pauli-X bit flip' },
  { gate: 'Y', hint: 'Pauli-Y rotation' },
  { gate: 'Z', hint: 'Pauli-Z phase flip' },
  { gate: 'S', hint: 'Phase π/2 (Clifford)' },
  { gate: 'T', hint: 'π/8 non-Clifford gate' },
  { gate: 'Rx', hint: 'Parameterized X rotation' },
  { gate: 'Ry', hint: 'Parameterized Y rotation' },
  { gate: 'Rz', hint: 'Virtual-Z phase rotation' },
  { gate: 'CX', hint: 'Controlled-NOT entangler' },
  { gate: 'CZ', hint: 'Controlled-Z phase gate' },
  { gate: 'SWAP', hint: 'Swap two qubit wires' },
];

const ROT_ANGLE_PRESETS: Array<{ label: string; rad: number }> = [
  { label: 'π/4', rad: Math.PI / 4 },
  { label: 'π/2', rad: Math.PI / 2 },
  { label: 'π', rad: Math.PI },
  { label: '-π/4', rad: -Math.PI / 4 },
];

const TWO_QUBIT_GATE_SET = new Set<CircuitGateKind>([
  'CX',
  'CZ',
  'SWAP',
  'CP',
  'Rxx',
  'Ryy',
  'Rzz',
]);
const ROT_GATE_SET = new Set<CircuitGateKind>([
  'Rx',
  'Ry',
  'Rz',
  'P',
  'U1',
  'U',
  'U3',
  'CP',
  'Rxx',
  'Ryy',
  'Rzz',
]);

const MODALITY_SHORT_LABELS: Record<ModalityKind, string> = {
  superconducting_50q: 'Superconducting 50Q',
  trapped_ion_32q: 'Trapped-Ion 32Q',
  neutral_atom_64q: 'Neutral-Atom 64Q',
};

const DIALECT_OPTIONS: Array<{ id: DialectKind; label: string }> = [
  { id: 'openqasm3', label: 'OpenQASM 3.0' },
  { id: 'qir', label: 'LLVM QIR' },
  { id: 'cirq', label: 'Cirq' },
  { id: 'quil', label: 'Quil' },
  { id: 'native', label: 'Native' },
];

const BELL_PAIR_QASM = `OPENQASM 3.0;
qubit[2] q;
h q[0];
cx q[0], q[1];`;

export const CompilerQpuView: React.FC<CompilerQpuViewProps> = ({
  selectedPresetId,
  qasmSource,
  shots,
  solverResult,
  onSelectPreset,
  onChangeQasm,
  onChangeShots,
  onRunSolver,
  modality,
  onChangeModality,
  driftIntensity,
  onChangeDrift,
  crosstalkActive,
  onToggleCrosstalk,
  qirNoiseGateEnabled = true,
  onToggleQirNoiseGate,
  qirJitterThresholdRad = 0.06,
  onChangeQirJitterThreshold,
  qirMitigationMode = 'dd_zne',
  onChangeQirMitigationMode,
  qirLoopUnrollMode = 'full',
  onChangeQirLoopUnrollMode,
  qirInlineMode = 'aggressive',
  onChangeQirInlineMode,
  abBenchmark,
  qpuConnection,
  fleetNodes,
  envelope,
  tiles,
  regime = 'balanced',
  tileCount = tiles.length,
  webgpuPrecompileStatus = 'idle',
  weightsQ15,
  wgpuDiagnostics = null,
  parityVerified,
  onAutoConfigureReggeVqe,
  onOpenQpuConnect,
  onOpenMeshSync,
  onDispatchDistributedRun,
  onRecordJournalEvent,
  onExportQir,
  onNavigateNeural,
  onNavigateTab,
  onDiscussInChat,
}) => {
  const [workspace, setWorkspace] = useState<CompilerWorkspace>('circuit');
  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(GUIDE_DISMISSED_KEY) === 'open';
    } catch {
      return false;
    }
  });
  const [passesExpanded, setPassesExpanded] = useState(true);

  // Composer Grid, History & Selection state
  const [composerTool, setComposerTool] = useState<ComposerTool>('place');
  const [activeGate, setActiveGate] = useState<CircuitGateKind>('H');
  const [activeAngleRad, setActiveAngleRad] = useState<number>(Math.PI / 4);
  const [selectedOpKey, setSelectedOpKey] = useState<string | null>(null);
  const [extraCols, setExtraCols] = useState(0);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [debugStep, setDebugStep] = useState<number | null>(null);
  const [debugPlaying, setDebugPlaying] = useState(false);

  // Dialect, Export & Readout state
  const [dialect, setDialect] = useState<DialectKind>('openqasm3');
  const [readoutTab, setReadoutTab] = useState<ReadoutTab>('shots');
  const [copiedDialect, setCopiedDialect] = useState(false);
  const [exportingQir, setExportingQir] = useState(false);
  const [exportedQirLabel, setExportedQirLabel] = useState<string | null>(null);
  const [exportedZipLabel, setExportedZipLabel] = useState<string | null>(null);
  const [pinnedFeedback, setPinnedFeedback] = useState(false);

  // Hardware & QEC state
  const [physicalErrP, setPhysicalErrP] = useState(0.0055);
  const [codeDistance, setCodeDistance] = useState<3 | 5 | 7>(5);
  const [selectedQubitId, setSelectedQubitId] = useState<number>(0);
  const [blochModalOpen, setBlochModalOpen] = useState(false);
  const [qasmExportModalOpen, setQasmExportModalOpen] = useState(false);

  // Live REST QPU Job Queue
  const [qpuJobs, setQpuJobs] = useState<QpuJobRecord[]>([]);
  const [refreshingJobs, setRefreshingJobs] = useState(false);
  const [submittingJob, setSubmittingJob] = useState(false);
  const [dispatchingFleet, setDispatchingFleet] = useState(false);
  const [jobMessage, setJobMessage] = useState<string | null>(null);
  const [selectedJob, setSelectedJob] = useState<QpuJobRecord | null>(null);

  // Preset algorithm category, gate/error filter, and sorting
  const [presetCategory, setPresetCategory] = useState<QuantumPresetCategoryFilter>('all');
  const [presetSortBy, setPresetSortBy] = useState<QuantumPresetSortBy>('default');
  const [presetFilter, setPresetFilter] = useState<QuantumPresetGateFilter>('all');

  const presetCategoryCounts = useMemo(() => {
    const counts: Record<QuantumPresetCategoryFilter, number> = {
      all: QUANTUM_CIRCUIT_PRESETS.length,
      QAOA: 0,
      VQE: 0,
      Entanglement: 0,
      Oracle: 0,
      QEC: 0,
    };
    for (const preset of QUANTUM_CIRCUIT_PRESETS) {
      counts[preset.category] += 1;
    }
    return counts;
  }, []);

  const visiblePresets = useMemo(
    () =>
      filterAndSortQuantumPresets(QUANTUM_CIRCUIT_PRESETS, {
        categoryFilter: presetCategory,
        gateFilter: presetFilter,
        sortBy: presetSortBy,
      }),
    [presetCategory, presetFilter, presetSortBy],
  );

  const handleSelectPresetCategory = (category: QuantumPresetCategoryFilter) => {
    setPresetCategory(category);
    let nextVisible = filterAndSortQuantumPresets(QUANTUM_CIRCUIT_PRESETS, {
      categoryFilter: category,
      gateFilter: presetFilter,
      sortBy: presetSortBy,
    });
    if (nextVisible.length === 0 && presetFilter !== 'all') {
      setPresetFilter('all');
      nextVisible = filterAndSortQuantumPresets(QUANTUM_CIRCUIT_PRESETS, {
        categoryFilter: category,
        gateFilter: 'all',
        sortBy: presetSortBy,
      });
    }
    if (nextVisible.length > 0 && !nextVisible.some((p) => p.id === selectedPresetId)) {
      setSelectedOpKey(null);
      onSelectPreset(nextVisible[0].id);
    }
  };

  // Proof checks on the compiled circuit: local invariants plus the server's Lean check.
  const [leanAutoVerifyEnabled, setLeanAutoVerifyEnabled] = useState(false);
  const [leanVerifying, setLeanVerifying] = useState(false);
  const [leanProofReport, setLeanProofReport] = useState<CircuitLeanProofReport | null>(null);
  const [leanDetailsExpanded, setLeanDetailsExpanded] = useState(false);
  const [leanSourceOpen, setLeanSourceOpen] = useState(false);
  const leanVerifyAbortRef = useRef<AbortController | null>(null);

  const lastQasmRef = useRef(qasmSource);
  useEffect(() => {
    lastQasmRef.current = qasmSource;
  }, [qasmSource]);

  const toggleGuide = (next: boolean) => {
    setGuideOpen(next);
    try {
      window.localStorage.setItem(GUIDE_DISMISSED_KEY, next ? 'open' : 'closed');
    } catch {
      // Ignore storage failures
    }
  };

  const commitQasmChange = useCallback(
    (nextQasm: string) => {
      if (nextQasm === lastQasmRef.current) return;
      setUndoStack((prev) => [...prev.slice(-29), lastQasmRef.current]);
      setRedoStack([]);
      onChangeQasm(nextQasm);
    },
    [onChangeQasm],
  );

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prevQasm = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-29), qasmSource]);
    setSelectedOpKey(null);
    onChangeQasm(prevQasm);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextQasm = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-29), qasmSource]);
    setSelectedOpKey(null);
    onChangeQasm(nextQasm);
  };

  const activePreset = useMemo(
    () => QUANTUM_CIRCUIT_PRESETS.find((p) => p.id === selectedPresetId) ?? null,
    [selectedPresetId],
  );
  const activePresetName = activePreset?.name ?? 'Custom OpenQASM Circuit';
  const gridData = useMemo(() => parseQasmToGrid(qasmSource), [qasmSource]);
  const opKey = (op: CircuitGateOp) => `${op.col}:${op.qubit}:${op.gate}`;
  const selectedOp = useMemo(
    () => gridData.ops.find((op) => opKey(op) === selectedOpKey) ?? null,
    [gridData.ops, selectedOpKey],
  );

  const transpiled = useMemo(
    () => transpileCircuitDialect(qasmSource, dialect, modality),
    [qasmSource, dialect, modality],
  );
  const qirArtifact = useMemo(
    () =>
      compileOpenQasmToQirArtifacts(
        qasmSource,
        selectedPresetId,
        modality,
        {
          enabled: qirNoiseGateEnabled,
          jitterThresholdRad: qirJitterThresholdRad,
          mitigationMode: qirMitigationMode,
          driftIntensity,
          crosstalkActive,
        },
        {
          loopUnrollMode: qirLoopUnrollMode,
          inlineMode: qirInlineMode,
          maxUnrollFactor: 16,
          inlineGateThreshold: 4,
        },
      ),
    [
      qasmSource,
      selectedPresetId,
      modality,
      qirNoiseGateEnabled,
      qirJitterThresholdRad,
      qirMitigationMode,
      qirLoopUnrollMode,
      qirInlineMode,
      driftIntensity,
      crosstalkActive,
    ],
  );

  const displayBitstrings = useMemo(
    () => mitigateBitstringDistribution(solverResult.topBitstrings, shots, qirArtifact.mitigation),
    [solverResult.topBitstrings, shots, qirArtifact.mitigation],
  );
  const densitySummary = useMemo(() => computeTwoQubitDensitySummary(qasmSource), [qasmSource]);
  const pulseSamples = useMemo(
    () => synthesizeDragPulseEnvelope(solverResult.gateCount, driftIntensity, modality),
    [solverResult.gateCount, driftIntensity, modality],
  );

  const circuitProfile = useMemo(() => profileCircuit(qasmSource), [qasmSource]);
  const catalogScores = useMemo(
    () => scoreCatalogForCircuit(circuitProfile, shots, QPU_CATALOG_SYSTEMS),
    [circuitProfile, shots],
  );
  const rankedHardwareSystems = useMemo(() => {
    const scoreById = new Map(catalogScores.map((s) => [s.systemId, s]));
    return QPU_CATALOG_SYSTEMS.map((sys) => ({
      system: sys,
      score: scoreById.get(sys.id)!,
    }))
      .filter((item) => item.score?.feasible)
      .sort(
        (a, b) =>
          Number(b.score.onFrontier) - Number(a.score.onFrontier) ||
          b.score.successProbability - a.score.successProbability,
      );
  }, [catalogScores]);
  const topHardwareFit = rankedHardwareSystems[0] ?? null;

  const ivlDecoherence = useMemo(
    () => ivlExpQ15(-driftIntensity * 0.22 - 0.04, -driftIntensity * 0.08),
    [driftIntensity],
  );
  const gramReport = useMemo(() => {
    const q0 = solverResult.qubitStates[0];
    const q1 = solverResult.qubitStates[1];
    const u = q0 ? [q0.x, q0.y, q0.z] : [1, 0, 0];
    const v = q1 ? [q1.x, q1.y, q1.z] : [0, 1, 0];
    return gramDetAndWedge(u, v);
  }, [solverResult.qubitStates]);

  const zeroFlux = useMemo(() => {
    const ampSum = pulseSamples.reduce((acc, s) => acc + s.envelopeAbs, 0) * 0.04;
    return computeZeroFluxBalance(tiles, driftIntensity, ampSum);
  }, [tiles, driftIntensity, pulseSamples]);

  const dispatchRisk = useMemo(
    () =>
      evaluateDispatchRisk({
        envelope,
        driftIntensity,
        crosstalkActive,
        gateCount: solverResult.gateCount,
        depth: solverResult.depth,
        expectationZ: solverResult.expectationZ,
        shots,
        parityVerified,
      }),
    [envelope, driftIntensity, crosstalkActive, solverResult, shots, parityVerified],
  );

  const topology = useMemo(
    () => generateModalityTopology(modality, driftIntensity, crosstalkActive, solverResult),
    [modality, driftIntensity, crosstalkActive, solverResult],
  );

  const qecMetrics = useMemo(
    () => computeQecThresholdMetrics(physicalErrP, modality, driftIntensity, codeDistance),
    [physicalErrP, modality, driftIntensity, codeDistance],
  );

  const effectiveWeights = weightsQ15 ?? DEFAULT_Q15_WEIGHTS;
  const inlineNeural = useMemo(
    () =>
      runFullNeuroQuantumAnalysis({
        qasmSource,
        solverResult,
        envelope,
        tiles,
        weightsQ15: effectiveWeights,
        driftIntensity,
        crosstalkActive,
        modality,
        wgpuDiagnostics,
        backendId: qpuConnection.backendId,
      }),
    [
      qasmSource,
      solverResult,
      envelope,
      tiles,
      effectiveWeights,
      driftIntensity,
      crosstalkActive,
      modality,
      wgpuDiagnostics,
      qpuConnection.backendId,
    ],
  );

  const activeQubitNode =
    topology.nodes.find((n) => n.qubitId === selectedQubitId) ?? topology.nodes[0] ?? null;

  const syncedNodes = fleetNodes.filter((n) => n.status === 'synced');
  const pooledQubits = syncedNodes.reduce((acc, n) => acc + n.qubitCapacity, 0);

  const hasActiveJobs = qpuJobs.some(
    (j) => j.status === 'queued' || j.status === 'calibrating' || j.status === 'running',
  );

  const fetchQpuJobs = useCallback(async (signal?: AbortSignal) => {
    setRefreshingJobs(true);
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/qpu/jobs', {
        signal,
        headers,
      });
      if (res.ok) {
        const data = (await res.json()) as { jobs?: QpuJobRecord[] };
        if (Array.isArray(data.jobs)) {
          setQpuJobs(data.jobs);
        }
      }
    } catch {
      // Ignore abort / offline polling errors
    } finally {
      setRefreshingJobs(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchQpuJobs(controller.signal);
    return () => controller.abort();
  }, [fetchQpuJobs]);

  useEffect(() => {
    if (!hasActiveJobs) return;
    let active = true;
    let timerId: number | null = null;
    let abortCtrl: AbortController | null = null;
    const sessionId = getWorkbenchSessionId();

    const pollOnce = async () => {
      if (!active) return;
      if (typeof document !== 'undefined' && document.hidden) {
        timerId = window.setTimeout(() => void pollOnce(), 2500);
        return;
      }
      abortCtrl?.abort();
      abortCtrl = new AbortController();
      try {
        const headers = await buildApiHeaders();
        const res = await fetch('/api/qpu/jobs', {
          signal: abortCtrl.signal,
          headers,
        });
        if (res.ok) {
          const data = (await res.json()) as { jobs?: QpuJobRecord[] };
          if (active && Array.isArray(data.jobs)) {
            setQpuJobs(data.jobs);
          }
        }
      } catch {
        // Silent background poll fallback
      }
      if (active) {
        timerId = window.setTimeout(() => void pollOnce(), 2500);
      }
    };

    timerId = window.setTimeout(() => void pollOnce(), 2500);
    return () => {
      active = false;
      abortCtrl?.abort();
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [hasActiveJobs]);

  const leanVerificationInput = useMemo(
    () => ({
      presetId: selectedPresetId,
      dialect,
      modality,
      qasmSource,
      numQubits: gridData.numQubits,
      ops: gridData.ops,
      transpiled,
      qirArtifact,
      solverResult,
      envelope,
      jitterThresholdRad: qirJitterThresholdRad,
    }),
    [
      selectedPresetId,
      dialect,
      modality,
      qasmSource,
      gridData.numQubits,
      gridData.ops,
      transpiled,
      qirArtifact,
      solverResult,
      envelope,
      qirJitterThresholdRad,
    ],
  );

  const executeCircuitLeanVerification = useCallback(async (): Promise<CircuitLeanProofReport | null> => {
    leanVerifyAbortRef.current?.abort();
    const controller = new AbortController();
    leanVerifyAbortRef.current = controller;
    setLeanVerifying(true);
    try {
      const headers = await buildApiHeaders();
      const report = await runAutomatedCircuitLeanVerification(leanVerificationInput, controller.signal, headers);
      if (!controller.signal.aborted) {
        setLeanProofReport(report);
        setLeanVerifying(false);
      }
      return report;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return null;
      if (!controller.signal.aborted) setLeanVerifying(false);
      return null;
    }
  }, [leanVerificationInput]);

  useEffect(() => {
    if (!leanAutoVerifyEnabled) return;
    const timer = window.setTimeout(() => {
      void executeCircuitLeanVerification();
    }, 260);
    return () => {
      window.clearTimeout(timer);
      leanVerifyAbortRef.current?.abort();
    };
  }, [leanAutoVerifyEnabled, executeCircuitLeanVerification]);

  useEffect(() => () => leanVerifyAbortRef.current?.abort(), []);

  const handleDownloadLeanProof = () => {
    if (!leanProofReport) return;
    const content = [
      leanProofReport.leanSource,
      '',
      leanProofReport.witnessSource,
      '',
      `#print axioms ${leanProofReport.theoremName}`,
      '',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedPresetId}_${dialect}_proof.lean`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const isRotGate = ROT_GATE_SET.has(activeGate);

  const handleCellClick = (qubit: number, col: number, shiftKey: boolean) => {
    const existing = gridData.ops.find(
      (op) => op.col === col && (op.qubit === qubit || op.targetQubit === qubit),
    );

    if (existing) {
      if (composerTool === 'erase' || shiftKey) {
        const nextOps = gridData.ops.filter((op) => op.id !== existing.id);
        setSelectedOpKey(null);
        commitQasmChange(gridToOpenQasm(gridData.numQubits, nextOps));
        return;
      }
      // Select existing gate for inline parameter/target editing
      const key = opKey(existing);
      setSelectedOpKey((prev) => (prev === key ? null : key));
      return;
    }

    if (composerTool === 'erase') return;

    const isTwoQ = TWO_QUBIT_GATE_SET.has(activeGate);
    const targetQubit = isTwoQ ? (qubit + 1) % gridData.numQubits : undefined;
    const nonColliding =
      targetQubit !== undefined
        ? gridData.ops.filter(
            (op) =>
              !(op.col === col && (op.qubit === targetQubit || op.targetQubit === targetQubit)),
          )
        : gridData.ops;

    const newOp: CircuitGateOp = {
      id: `ui_${col}_${qubit}_${Date.now()}`,
      gate: activeGate,
      col,
      qubit,
      targetQubit,
      angleRad: isRotGate ? activeAngleRad : undefined,
    };
    const nextOps = [...nonColliding, newOp];
    setSelectedOpKey(opKey(newOp));
    commitQasmChange(gridToOpenQasm(gridData.numQubits, nextOps));
  };

  const handleUpdateSelectedOp = (patch: Partial<CircuitGateOp>) => {
    if (!selectedOp) return;
    const nextOps = gridData.ops
      .filter((op) => {
        if (op.id === selectedOp.id) return true;
        if (patch.targetQubit !== undefined && op.col === selectedOp.col) {
          return op.qubit !== patch.targetQubit && op.targetQubit !== patch.targetQubit;
        }
        return true;
      })
      .map((op) => (op.id === selectedOp.id ? { ...op, ...patch } : op));
    const updated: CircuitGateOp = { ...selectedOp, ...patch };
    setSelectedOpKey(opKey(updated));
    commitQasmChange(gridToOpenQasm(gridData.numQubits, nextOps));
  };

  const handleRemoveSelectedOp = () => {
    if (!selectedOp) return;
    const nextOps = gridData.ops.filter((op) => op.id !== selectedOp.id);
    setSelectedOpKey(null);
    commitQasmChange(gridToOpenQasm(gridData.numQubits, nextOps));
  };

  const handleDuplicateSelectedOp = () => {
    if (!selectedOp) return;
    const targetCol = selectedOp.col + 1;
    const occupied = new Set(
      gridData.ops
        .filter((op) => op.col === targetCol)
        .flatMap((op) => (op.targetQubit !== undefined ? [op.qubit, op.targetQubit] : [op.qubit])),
    );
    const shiftedOps = occupied.has(selectedOp.qubit) ||
      (selectedOp.targetQubit !== undefined && occupied.has(selectedOp.targetQubit))
      ? gridData.ops.map((op) => (op.col >= targetCol ? { ...op, col: op.col + 1 } : op))
      : gridData.ops;
    const dup: CircuitGateOp = {
      ...selectedOp,
      id: `dup_${targetCol}_${selectedOp.qubit}_${Date.now()}`,
      col: targetCol,
    };
    const nextOps = [...shiftedOps, dup];
    setSelectedOpKey(opKey(dup));
    commitQasmChange(gridToOpenQasm(gridData.numQubits, nextOps));
  };

  const handleAdjustQubitCount = (delta: number) => {
    const nextQubits = Math.min(8, Math.max(2, gridData.numQubits + delta));
    if (nextQubits === gridData.numQubits) return;
    const filteredOps = gridData.ops.filter(
      (op) => op.qubit < nextQubits && (op.targetQubit === undefined || op.targetQubit < nextQubits),
    );
    setSelectedOpKey(null);
    commitQasmChange(gridToOpenQasm(nextQubits, filteredOps));
  };

  const handleClearCircuit = () => {
    setSelectedOpKey(null);
    commitQasmChange(`OPENQASM 3.0;\nqubit[${gridData.numQubits}] q;`);
  };

  const handleFormatOpenQasm = () => {
    commitQasmChange(gridToOpenQasm(gridData.numQubits, gridData.ops));
  };

  const handleRunAndPin = () => {
    onRunSolver();
    setPinnedFeedback(true);
    window.setTimeout(() => setPinnedFeedback(false), 1800);
  };

  const handleSubmitQpuJob = async () => {
    setSubmittingJob(true);
    setJobMessage(null);
    try {
      const jHash = onRecordJournalEvent(
        'qpu_submit',
        `${qpuConnection.backendId} · ${dialect.toUpperCase()} · ${shots} shots (risk ${(dispatchRisk.riskScore * 100).toFixed(0)}%)`,
        envelope.envelopeHash,
      );
      const res = await fetch('/api/qpu/submit', {
        method: 'POST',
        headers: await buildApiHeaders(),
        body: JSON.stringify({
          providerId: qpuConnection.providerId,
          backendId: qpuConnection.backendId,
          dialect,
          program: dialect === 'qir' ? qirArtifact.llvmIrText : transpiled.code,
          shots,
          riskScore: dispatchRisk.riskScore,
          journalHash: jHash,
          expectationZ: solverResult.expectationZ,
          topBitstring: solverResult.topBitstrings[0]?.bitstring ?? '0000',
        }),
      });
      const data = (await res.json()) as { job?: QpuJobRecord; error?: string };
      if (!res.ok || !data.job) {
        setJobMessage(data.error ?? 'Failed to queue QPU job.');
      } else {
        setQpuJobs((prev) => [data.job!, ...prev.slice(0, 14)]);
        setSelectedJob(data.job);
        setJobMessage(`Queued ${data.job.jobId} on ${data.job.backendId}`);
      }
    } catch {
      setJobMessage('Network error submitting job to QPU runner.');
    } finally {
      setSubmittingJob(false);
    }
  };

  const handleFleetDispatch = async () => {
    if (dispatchingFleet) return;
    setDispatchingFleet(true);
    try {
      await onDispatchDistributedRun();
    } finally {
      setDispatchingFleet(false);
    }
  };

  const handleExportQir = async (format: 'both' | 'bc' | 'll' = 'both') => {
    if (exportingQir) return;
    setExportingQir(true);
    try {
      let artifact: QirCompileArtifact | null = null;
      if (onExportQir) {
        artifact = await onExportQir(format);
      } else {
        artifact = qirArtifact;
        triggerQirArtifactDownload(artifact, format);
      }
      if (artifact) {
        const suffix = format === 'both' ? '.bc + .ll' : `.${format}`;
        setExportedQirLabel(`${suffix} (${artifact.byteLength}B)`);
        window.setTimeout(() => setExportedQirLabel(null), 2200);
      }
    } finally {
      setExportingQir(false);
    }
  };

  const handleExportOpenQasmZip = (
    exportOptions?: OpenQasm3ExportOptions,
    filenameSuffix = '',
  ) => {
    const built = triggerOpenQasmVerificationZipDownload({
      presetId: `${selectedPresetId}${filenameSuffix}`,
      circuitName: activePresetName,
      category: activePreset?.category ?? 'Custom',
      qasmSource,
      numQubits: gridData.numQubits,
      ops: gridData.ops,
      dialect,
      modality,
      backendId: qpuConnection.backendId,
      shots,
      transpiled,
      qirArtifact,
      solverResult,
      envelope,
      jitterThresholdRad: qirJitterThresholdRad,
      leanProofReport,
      dispatchRisk,
      densitySummary,
      parityVerified,
      exportOptions,
    });
    setExportedZipLabel(`Saved (${built.zipBytes.length}B)`);
    window.setTimeout(() => setExportedZipLabel(null), 2200);
  };

  const handleDiscussCircuitInChat = () => {
    if (!onDiscussInChat) return;
    const summary = [
      `Active circuit: ${activePresetName} (${solverResult.numQubits} qubits, ${solverResult.gateCount} gates, depth ${solverResult.depth}).`,
      `Target hardware: ${MODALITY_SHORT_LABELS[modality]} (${qpuConnection.backendId}), ${transpiled.estimatedSwaps} SWAPs, QIR latency ${qirArtifact.optimization.estimatedLatencyNs} ns, fidelity ${qirArtifact.mitigation.mitigatedFidelityPct}%.`,
      `Expectation ⟨Z⟩ = ${solverResult.expectationZ.toFixed(3)}, top basis state |${displayBitstrings[0]?.bitstring ?? '0'}⟩.`,
      `OpenQASM 3.0:\n${qasmSource}`,
    ].join('\n');
    onDiscussInChat(
      {
        kind: 'report',
        id: `compiler-${selectedPresetId}-${solverResult.gateCount}`,
        title: `Circuit & QIR: ${activePresetName}`,
        domain: 'Quantum Compiler & QIR',
        theoremName: topology.selectedTemplate.leanTheorem,
        statementSha256: qirArtifact.moduleDigestHex,
        summary,
      },
      `Analyze this ${solverResult.numQubits}Q ${activePresetName} circuit compiled to ${MODALITY_SHORT_LABELS[modality]} (${qirArtifact.optimization.estimatedLatencyNs} ns, ${qirArtifact.mitigation.mitigatedFidelityPct}% mitigated fidelity). Suggest gate or QIR pass improvements and verify the OpenQASM 3.0 structure:\n\`\`\`qasm\n${qasmSource}\n\`\`\``,
    );
  };

  const composerCols = Math.min(24, Math.max(8, gridData.maxCols + 1 + extraCols));

  return (
    <div className="space-y-5">
      {/* ===================================================================== */}
      {/* BOLD EDITORIAL HERO HEADER & STAGE TABS                               */}
      {/* ===================================================================== */}
      <QuantumHeroHeader
        accent="copper"
        meta={
          <>
            <span className="inline-flex items-center gap-1.5 font-mono text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-[#ff4d00]" aria-hidden="true" />
              {activePresetName}
            </span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono text-[#D6DAE6]">
              {solverResult.numQubits}Q · {solverResult.gateCount} ops · d={solverResult.depth}
            </span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono text-cyan-300">{qirArtifact.optimization.estimatedLatencyNs} ns</span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono text-emerald-400">
              {qirArtifact.mitigation.mitigatedFidelityPct}% fidelity
            </span>
          </>
        }
        title="Compiler & QIR Studio"
        subtitle="Compose OpenQASM 3.0, lower to LLVM QIR, and dispatch noise-aware circuits to live QPUs."
        actions={
          <>
            <button
              type="button"
              onClick={() => toggleGuide(!guideOpen)}
              aria-expanded={guideOpen}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                guideOpen
                  ? 'border-[#ff4d00]/50 bg-[#ff4d00]/12 text-white'
                  : 'border-white/[0.12] bg-white/[0.04] text-[#D6DAE6] hover:border-white/25 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5 text-[#ff6e30]" />
              <span>Guide</span>
            </button>

            <button
              type="button"
              onClick={() => handleExportOpenQasmZip()}
              title="Download OpenQASM 3.0 circuit and verification report as a ZIP archive"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-200 whitespace-nowrap transition-colors hover:border-emerald-300/70 hover:bg-emerald-500/20 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
            >
              {exportedZipLabel ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <FileArchive className="h-3.5 w-3.5 text-emerald-300" />
              )}
              <span>{exportedZipLabel ? exportedZipLabel : 'Export .zip'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportQir('both')}
              disabled={exportingQir}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-cyan-300" />
              <span>{exportedQirLabel ? `Saved ${exportedQirLabel}` : 'Export QIR'}</span>
            </button>

            {workspace === 'hardware' ? (
              <button
                type="button"
                onClick={() => void handleSubmitQpuJob()}
                disabled={submittingJob}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#ff4d00] px-4 text-xs font-semibold text-white whitespace-nowrap shadow-[0_8px_24px_-10px_rgba(255,77,0,0.7)] transition-colors hover:bg-[#ff621f] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{submittingJob ? 'Submitting...' : `Submit ${dialect.toUpperCase()}`}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRunAndPin}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#ff4d00] px-4 text-xs font-semibold text-white whitespace-nowrap shadow-[0_8px_24px_-10px_rgba(255,77,0,0.7)] transition-colors hover:bg-[#ff621f]"
              >
                {pinnedFeedback ? <Check className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{pinnedFeedback ? 'Pinned to 4D' : 'Run & Pin'}</span>
              </button>
            )}
          </>
        }
        footer={
          <>
            <nav
              aria-label="Compiler workspaces"
              className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0A0C12]/80 p-1"
            >
              {(
                [
                  { id: 'circuit', step: '01', label: 'Design & Compile' },
                  { id: 'hardware', step: '02', label: 'Target & Queue' },
                  { id: 'qec', step: '03', label: 'Error & Benchmarks' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setWorkspace(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    workspace === tab.id
                      ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                      : 'text-[#9BA1B0] hover:text-white'
                  }`}
                >
                  <span
                    className={`font-mono text-[10px] ${
                      workspace === tab.id ? 'text-[#ff6e30]' : 'opacity-65'
                    }`}
                  >
                    {tab.step}
                  </span>
                  <span>{tab.label}</span>
                </button>
              ))}
            </nav>

            <div className="flex flex-wrap items-center gap-3 text-xs text-[#9BA1B0]">
              <span className="hidden font-mono tabular-nums sm:inline">
                {syncedNodes.length > 0
                  ? `${syncedNodes.length} QPUs (${pooledQubits}Q)`
                  : `Mesh ${tileCount}T · ${regime}`}
              </span>
              {onNavigateTab && (
                <>
                  <span aria-hidden="true" className="hidden text-white/20 sm:inline">·</span>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('qpus')}
                    className="whitespace-nowrap transition-colors hover:text-white"
                  >
                    Hardware Market
                  </button>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('mesh')}
                    className="whitespace-nowrap transition-colors hover:text-white"
                  >
                    Scale to Mesh →
                  </button>
                </>
              )}
            </div>
          </>
        }
      />

      {/* ===================================================================== */}
      {/* COMPACT GLASSMORPHIC EXPANDABLE GUIDE (ORANGE BLURS + ANIMATED BORDER) */}
      {/* ===================================================================== */}
      <section
        aria-label="Compiler workflow guide"
        className={`wb-guide-glass ${guideOpen ? 'wb-guide-glass--expanded' : ''}`}
      >
        <div aria-hidden="true" className="wb-guide-blur-a" />
        <div aria-hidden="true" className="wb-guide-blur-b" />

        <button
          type="button"
          onClick={() => toggleGuide(!guideOpen)}
          aria-expanded={guideOpen}
          className="relative z-10 flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.02]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#ff4d00]/35 bg-[#ff4d00]/15 text-[#ff6e30]">
              <BookOpen className="h-3.5 w-3.5" />
            </span>
            <span className="truncate font-display text-xs font-semibold text-white sm:text-[13px]">
              How to use Compiler &amp; QIR
            </span>
            <span className="hidden truncate font-mono text-[11px] text-[#8E95A6] md:inline">
              · 4-step workflow &amp; quick recipes
            </span>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-[#B6BCCB]">
            <span className="hidden sm:inline">{guideOpen ? 'Collapse' : 'Expand'}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-[#ff6e30] transition-transform duration-200 ${
                guideOpen ? 'rotate-180' : ''
              }`}
            />
          </span>
        </button>

        <div className={`wb-guide-collapse relative z-10 ${guideOpen ? 'wb-guide-collapse--open' : ''}`}>
          <div>
            <div className="space-y-3 border-t border-white/[0.08] px-4 pb-3.5 pt-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setWorkspace('circuit')}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-[#ff4d00]/40 hover:bg-[#131620]"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#ff6e30] tabular-nums">01</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Compose</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Click grid slots to place or tune gates.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setWorkspace('circuit');
                    setDialect('qir');
                    setPassesExpanded(true);
                  }}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-cyan-400/40 hover:bg-[#131620]"
                >
                  <span className="font-mono text-[11px] font-semibold text-cyan-300 tabular-nums">02</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Compile QIR</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Switch dialects &amp; tune noise passes.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setWorkspace('hardware')}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-emerald-400/40 hover:bg-[#131620]"
                >
                  <span className="font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">03</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Route &amp; Queue</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Score QPU fit, drift &amp; submit jobs.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setWorkspace('qec')}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-white/25 hover:bg-[#131620]"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#D4D4DC] tabular-nums">04</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Verify &amp; Pin</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Check QEC distance &amp; pin to 4D mesh.</div>
                  </div>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-mono text-[10.5px] text-[#7D8496]">Recipes:</span>
                <button
                  type="button"
                  onClick={() => {
                    setWorkspace('circuit');
                    setSelectedOpKey(null);
                    commitQasmChange(BELL_PAIR_QASM);
                    setReadoutTab('qubits');
                    setDebugStep(2);
                    setDebugPlaying(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-[#ff4d00]/55 hover:text-white"
                >
                  <Wand2 className="h-3 w-3 text-[#ff6e30]" />
                  <span>2Q Bell Pair</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setWorkspace('circuit');
                    onAutoConfigureReggeVqe?.();
                    onToggleQirNoiseGate?.(true);
                    onChangeQirMitigationMode?.('dd_zne');
                    setDialect('qir');
                    setPassesExpanded(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-cyan-400/50 hover:text-white"
                >
                  <Cpu className="h-3 w-3 text-cyan-300" />
                  <span>VQE H2 + QIR</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setWorkspace('hardware');
                    if (!crosstalkActive) onToggleCrosstalk();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-emerald-400/50 hover:text-white"
                >
                  <Network className="h-3 w-3 text-emerald-400" />
                  <span>Crosstalk Route</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* WORKSPACE 01: DESIGN & COMPILE                                        */}
      {/* ===================================================================== */}
      {workspace === 'circuit' && (
        <div className="space-y-5">
          {/* Interactive Circuit Schematic Composer */}
          <section className="overflow-hidden rounded-xl border border-white/[0.09] bg-[#11141C] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
            {/* Compact Header + Single-Row Control Bar */}
            <div className="flex flex-col gap-2.5 border-b border-white/[0.07] bg-[#141822]/85 px-4 py-3 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex min-w-0 items-center gap-2.5">
                <h2 className="font-display text-sm font-semibold tracking-tight text-white sm:text-[15px]">
                  Circuit Composer
                </h2>
                <span className="rounded-md border border-white/[0.08] bg-[#0B0D13] px-2 py-0.5 font-mono text-[10.5px] text-[#9BA1B0] tabular-nums">
                  {gridData.numQubits}Q · {gridData.ops.length} gates · {composerCols} steps
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <label className="sr-only" htmlFor="compiler-preset-select">
                  Circuit preset
                </label>
                <select
                  id="compiler-preset-select"
                  value={visiblePresets.some((p) => p.id === selectedPresetId) ? selectedPresetId : (visiblePresets[0]?.id ?? selectedPresetId)}
                  onChange={(e) => {
                    setSelectedOpKey(null);
                    onSelectPreset(e.target.value);
                  }}
                  className="h-8 min-w-[180px] flex-1 rounded-lg border border-white/[0.11] bg-[#0B0D13] px-2.5 text-xs text-white focus:border-[#ff4d00] focus:outline-none sm:flex-initial"
                >
                  {visiblePresets.length > 0 ? (
                    visiblePresets.map((p) => (
                      <option key={p.id} value={p.id}>
                        [{p.category}] {p.name} · {p.gateCount} gates · {p.errorThresholdPct}%
                      </option>
                    ))
                  ) : (
                    <option value={selectedPresetId}>No matching presets</option>
                  )}
                </select>

                <label className="sr-only" htmlFor="compiler-preset-sort">
                  Sort presets
                </label>
                <select
                  id="compiler-preset-sort"
                  value={presetSortBy}
                  onChange={(e) => setPresetSortBy(e.target.value as QuantumPresetSortBy)}
                  title="Sort presets"
                  className="h-8 rounded-lg border border-white/[0.11] bg-[#0B0D13] px-2 text-[11px] text-[#D4D4DC] focus:border-[#ff4d00] focus:outline-none"
                >
                  {PRESET_SORT_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <label className="sr-only" htmlFor="compiler-preset-filter">
                  Filter presets by gate budget
                </label>
                <select
                  id="compiler-preset-filter"
                  value={presetFilter}
                  onChange={(e) => setPresetFilter(e.target.value as QuantumPresetGateFilter)}
                  title="Filter presets by gate count or error budget"
                  className="h-8 rounded-lg border border-white/[0.11] bg-[#0B0D13] px-2 text-[11px] text-[#D4D4DC] focus:border-[#ff4d00] focus:outline-none"
                >
                  {PRESET_FILTER_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>

                <div className="inline-flex h-8 items-center rounded-lg border border-white/[0.1] bg-[#0B0D13] font-mono text-[11px] tabular-nums">
                  <button
                    type="button"
                    onClick={() => handleAdjustQubitCount(-1)}
                    disabled={gridData.numQubits <= 2}
                    title="Remove qubit wire"
                    className="px-2 text-[#D4D4DC] hover:text-white disabled:opacity-35"
                  >
                    −Q
                  </button>
                  <span className="border-x border-white/[0.08] px-2 text-[#9BA1B0]">
                    {gridData.numQubits}Q
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAdjustQubitCount(1)}
                    disabled={gridData.numQubits >= 8}
                    title="Add qubit wire"
                    className="px-2 text-[#D4D4DC] hover:text-white disabled:opacity-35"
                  >
                    +Q
                  </button>
                </div>

                <div className="inline-flex h-8 items-center rounded-lg border border-white/[0.1] bg-[#0B0D13]">
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={undoStack.length === 0}
                    title="Undo"
                    className="px-2 text-[#D4D4DC] hover:text-white disabled:opacity-30"
                    aria-label="Undo circuit edit"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleRedo}
                    disabled={redoStack.length === 0}
                    title="Redo"
                    className="border-l border-white/[0.08] px-2 text-[#D4D4DC] hover:text-white disabled:opacity-30"
                    aria-label="Redo circuit edit"
                  >
                    <Redo2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {onAutoConfigureReggeVqe && (
                  <button
                    type="button"
                    onClick={onAutoConfigureReggeVqe}
                    title="Configure 4D Regge mesh and load VQE ansatz"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-950/25 px-2.5 text-xs font-medium text-cyan-200 whitespace-nowrap transition-colors hover:border-cyan-300/60 hover:text-white"
                  >
                    <Cpu className="h-3.5 w-3.5 text-cyan-300" />
                    <span>{webgpuPrecompileStatus === 'compiling' ? 'Warming…' : '4D + VQE'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSelectedOpKey(null);
                    onSelectPreset(selectedPresetId);
                  }}
                  title="Reset to preset"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#0B0D13] px-2 text-xs text-[#9BA1B0] hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handleClearCircuit}
                  title="Clear all gates"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#0B0D13] px-2 text-xs text-[#9BA1B0] hover:border-rose-500/40 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => handleExportOpenQasmZip()}
                  title="One-click export: OpenQASM 3.0 circuit + verification report (.zip)"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-2.5 text-xs font-medium text-emerald-200 whitespace-nowrap transition-colors hover:border-emerald-300/70 hover:bg-emerald-500/20 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                >
                  {exportedZipLabel ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <FileArchive className="h-3.5 w-3.5 text-emerald-300" />
                  )}
                  <span>{exportedZipLabel ? 'ZIP Saved' : 'Export ZIP'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setQasmExportModalOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.14] bg-white/[0.05] px-2.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:border-[#ff4d00]/60 hover:bg-[#ff4d00]/15"
                >
                  <Code2 className="h-3.5 w-3.5 text-[#ff6e30]" />
                  <span>QASM 3.0</span>
                </button>
              </div>
            </div>

            {/* Algorithm Category Filter Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0D1017] px-4 py-2">
              <div
                role="group"
                aria-label="Filter quantum circuit presets by algorithm type"
                className="flex max-w-full items-center gap-1 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                <span className="mr-1 shrink-0 font-mono text-[10.5px] uppercase tracking-wider text-[#7D8496]">
                  Algorithm:
                </span>
                {PRESET_CATEGORY_FILTERS.map((cat) => {
                  const active = presetCategory === cat.id;
                  const count = presetCategoryCounts[cat.id];
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectPresetCategory(cat.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff4d00] ${
                        active
                          ? 'border-[#ff4d00]/60 bg-[#ff4d00]/15 text-white'
                          : 'border-white/[0.08] bg-[#131722] text-[#9BA1B0] hover:border-white/20 hover:text-white'
                      }`}
                    >
                      <span>{cat.label}</span>
                      <span
                        className={`font-mono text-[10px] tabular-nums ${
                          active ? 'text-[#ff8f5c]' : 'text-[#687082]'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activePreset && (
                <p className="hidden truncate font-mono text-[11px] text-[#8E95A6] xl:block">
                  {activePreset.category} · {activePreset.description}
                </p>
              )}
            </div>

            <div className="p-4">
              {/* Family-Grouped Gate Palette + Tool Mode + Angle Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0A0C12] p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setComposerTool('place')}
                      className={`rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                        composerTool === 'place'
                          ? 'bg-white/[0.12] text-white'
                          : 'text-[#8E95A6] hover:text-white'
                      }`}
                    >
                      Place
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerTool('erase')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                        composerTool === 'erase'
                          ? 'bg-rose-500/20 text-rose-200'
                          : 'text-[#8E95A6] hover:text-white'
                      }`}
                    >
                      <Eraser className="h-3 w-3" />
                      <span>Erase</span>
                    </button>
                  </div>

                  <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0A0C12] p-1 font-mono text-xs [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {GATE_PALETTE.map((item, idx) => {
                      const isRot = ROT_GATE_SET.has(item.gate);
                      const isTwoQ = TWO_QUBIT_GATE_SET.has(item.gate);
                      const active = composerTool === 'place' && activeGate === item.gate;
                      const showDivider = idx === 6 || idx === 9;
                      return (
                        <React.Fragment key={item.gate}>
                          {showDivider && (
                            <span
                              aria-hidden="true"
                              className="mx-1 h-4 w-px shrink-0 bg-white/[0.1]"
                            />
                          )}
                          <button
                            type="button"
                            title={item.hint}
                            onClick={() => {
                              setActiveGate(item.gate);
                              setComposerTool('place');
                            }}
                            className={`shrink-0 rounded-md px-2.5 py-1 whitespace-nowrap transition-colors ${
                              active
                                ? isTwoQ
                                  ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/50 font-semibold'
                                  : isRot
                                    ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/50 font-semibold'
                                    : 'bg-[#ff4d00] text-white font-semibold'
                                : isTwoQ
                                  ? 'text-emerald-300/75 hover:bg-white/[0.05] hover:text-emerald-200'
                                  : isRot
                                    ? 'text-cyan-300/75 hover:bg-white/[0.05] hover:text-cyan-200'
                                    : 'text-[#9BA1B0] hover:bg-white/[0.05] hover:text-white'
                            }`}
                          >
                            {item.gate}
                          </button>
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  {isRotGate && composerTool === 'place' && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[#8E95A6]">θ:</span>
                      <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0A0C12] p-0.5">
                        {ROT_ANGLE_PRESETS.map((preset) => {
                          const active = Math.abs(activeAngleRad - preset.rad) < 1e-4;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => setActiveAngleRad(preset.rad)}
                              className={`rounded-md px-2 py-0.5 transition-colors ${
                                active ? 'bg-cyan-500/25 text-cyan-200' : 'text-[#8E95A6] hover:text-white'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <span className="hidden text-[#687082] xl:inline">
                    Shift+Click erases · Click t0…tN to step
                  </span>
                </div>
              </div>

              {/* Inline Selected Gate Inspector */}
              {selectedOp && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#ff4d00]/35 bg-[#19151B] px-3.5 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                    <span className="font-sans font-semibold text-white">
                      {selectedOp.gate} · q[{selectedOp.qubit}] · t{selectedOp.col}
                    </span>

                    {ROT_GATE_SET.has(selectedOp.gate) && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-cyan-300">
                          θ = {(selectedOp.angleRad ?? Math.PI / 2).toFixed(3)} rad
                        </span>
                        <input
                          type="range"
                          min={-Math.PI}
                          max={Math.PI}
                          step={0.05}
                          value={selectedOp.angleRad ?? Math.PI / 2}
                          onChange={(e) =>
                            handleUpdateSelectedOp({ angleRad: Number(e.target.value) })
                          }
                          aria-label="Selected gate rotation angle in radians"
                          className="w-28 accent-cyan-400"
                        />
                        <div className="inline-flex items-center gap-0.5 rounded bg-white/[0.05] p-0.5 text-[11px]">
                          {ROT_ANGLE_PRESETS.map((p) => (
                            <button
                              key={p.label}
                              type="button"
                              onClick={() => handleUpdateSelectedOp({ angleRad: p.rad })}
                              className="rounded px-1.5 py-0.5 text-[#D4D4DC] hover:bg-white/15 hover:text-white"
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedOp.targetQubit !== undefined && (
                      <label className="flex items-center gap-1.5 text-[#D4D4DC]">
                        <span>Target:</span>
                        <select
                          value={selectedOp.targetQubit}
                          onChange={(e) =>
                            handleUpdateSelectedOp({ targetQubit: Number(e.target.value) })
                          }
                          className="rounded border border-white/[0.14] bg-[#0B0D13] px-2 py-0.5 text-xs text-white focus:border-[#ff4d00] focus:outline-none"
                        >
                          {Array.from({ length: gridData.numQubits }, (_, i) => i)
                            .filter((q) => q !== selectedOp.qubit)
                            .map((q) => (
                              <option key={q} value={q}>
                                q[{q}]
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleDuplicateSelectedOp}
                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.12] bg-[#0B0D13] px-2 py-1 text-[11px] font-medium text-[#D4D4DC] hover:text-white"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Duplicate</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveSelectedOp}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Remove</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedOpKey(null)}
                      aria-label="Deselect gate"
                      className="rounded-md p-1 text-[#8E95A6] hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Precision Wire Schematic Canvas */}
              <div className="mt-3.5">
                <MobileVisualizerFrame
                  title="Circuit Composer"
                  subtitle={`${gridData.numQubits}Q · ${gridData.ops.length} gates · ${composerCols} steps`}
                  previewHeightClass="h-[240px]"
                  className="rounded-xl border border-white/[0.08] bg-[#080A0F]"
                >
                  <div className="h-full overflow-auto p-3 sm:p-3.5 font-mono text-[11px] tabular-nums shadow-[inset_0_2px_16px_rgba(0,0,0,0.55)]">
                <div
                  className="space-y-2"
                  style={{ minWidth: `${Math.max(660, composerCols * 58 + 128)}px` }}
                >
                  {/* Step column headers */}
                  <div className="flex items-center gap-2 text-[10px] text-[#6E7587]">
                    <span className="w-12 shrink-0 pl-1">Qubit</span>
                    <div className="flex flex-1 items-center gap-1.5">
                      {Array.from({ length: composerCols }, (_, colIdx) => {
                        const isStepped = debugStep !== null && debugStep === colIdx + 1;
                        return (
                          <button
                            key={colIdx}
                            type="button"
                            onClick={() => {
                              setDebugPlaying(false);
                              setDebugStep(colIdx + 1);
                            }}
                            title={`Inspect statevector after step t${colIdx}`}
                            className={`flex-1 rounded py-0.5 text-center transition-colors ${
                              isStepped
                                ? 'bg-[#ff4d00] text-white font-semibold'
                                : 'hover:bg-white/[0.06] hover:text-white'
                            }`}
                          >
                            t{colIdx}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => setExtraCols((c) => Math.min(8, c + 2))}
                      disabled={composerCols >= 24}
                      title="Append 2 step columns"
                      className="w-[72px] shrink-0 rounded border border-white/[0.1] bg-[#10131C] py-0.5 text-center text-[10px] text-[#9BA1B0] transition-colors hover:border-white/25 hover:text-white disabled:opacity-35"
                    >
                      + Col
                    </button>
                  </div>

                  {/* Wire rows with 2Q vertical span couplers */}
                  <div className="relative space-y-2">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-14 right-[80px] flex items-stretch gap-1.5"
                    >
                      {Array.from({ length: composerCols }, (_, colIdx) => {
                        const col2Q = gridData.ops.filter(
                          (o) => o.col === colIdx && o.targetQubit !== undefined,
                        );
                        return (
                          <div key={colIdx} className="relative flex-1">
                            {col2Q.map((o) => {
                              const minQ = Math.min(o.qubit, o.targetQubit!);
                              const maxQ = Math.max(o.qubit, o.targetQubit!);
                              const topPct = ((minQ + 0.5) / gridData.numQubits) * 100;
                              const heightPct = ((maxQ - minQ) / gridData.numQubits) * 100;
                              return (
                                <div
                                  key={o.id}
                                  className="absolute left-1/2 w-[2px] -translate-x-1/2 bg-gradient-to-b from-[#ff6e30]/75 via-emerald-400/70 to-emerald-400/80"
                                  style={{ top: `${topPct}%`, height: `${heightPct}%` }}
                                />
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>

                    {Array.from({ length: gridData.numQubits }, (_, qIdx) => {
                      const p1Pct = solverResult.qubitStates[qIdx]
                        ? Math.round(solverResult.qubitStates[qIdx].prob1 * 100)
                        : 0;
                      return (
                        <div key={qIdx} className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedQubitId(qIdx);
                              setBlochModalOpen(true);
                            }}
                            title={`Inspect q[${qIdx}] in 3D Bloch gimbal`}
                            className="w-12 shrink-0 rounded-md border border-white/[0.07] bg-[#111520] px-1.5 py-1.5 text-center text-[11px] font-medium text-[#C8CDD9] transition-colors hover:border-cyan-400/45 hover:text-white"
                          >
                            q[{qIdx}]
                          </button>

                          <div className="relative flex flex-1 items-center gap-1.5">
                            <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-gradient-to-r from-white/[0.15] via-white/[0.11] to-white/[0.16]" />
                            {Array.from({ length: composerCols }, (_, colIdx) => {
                              const op = gridData.ops.find(
                                (o) =>
                                  o.col === colIdx &&
                                  (o.qubit === qIdx || o.targetQubit === qIdx || o.secondTargetQubit === qIdx),
                              );
                              const isCtrl = op && op.qubit === qIdx;
                              const isTarget =
                                op && (op.targetQubit === qIdx || op.secondTargetQubit === qIdx);
                              const isRot = Boolean(op && ROT_GATE_SET.has(op.gate));
                              const isSelected = Boolean(op && opKey(op) === selectedOpKey);
                              const targetGlyph =
                                op?.gate === 'CZ' ? 'Z' : op?.gate === 'SWAP' ? '×' : '⊕';
                              const debugFuture = debugStep !== null && colIdx >= debugStep;
                              const debugCurrent = debugStep !== null && colIdx === debugStep - 1;
                              const shortLabel =
                                op && isTarget
                                  ? targetGlyph
                                  : op?.gate;

                              return (
                                <button
                                  key={colIdx}
                                  type="button"
                                  onClick={(e) => handleCellClick(qIdx, colIdx, e.shiftKey)}
                                  title={
                                    op
                                      ? composerTool === 'erase'
                                        ? `Click to erase ${op.gate}`
                                        : `${op.gate}${op.angleRad !== undefined ? `(${op.angleRad.toFixed(2)})` : ''} — click to tune, Shift+Click to erase`
                                      : composerTool === 'place'
                                        ? `Place ${activeGate} on q[${qIdx}] at t${colIdx}`
                                        : `Empty slot at q[${qIdx}], t${colIdx}`
                                  }
                                  className={`relative z-10 flex h-10 flex-1 flex-col items-center justify-center rounded-md border transition-colors ${
                                    debugFuture ? 'opacity-25' : ''
                                  } ${isSelected || (debugCurrent && op) ? 'ring-1 ring-[#ff4d00]' : ''} ${
                                    op
                                      ? isTarget
                                        ? 'border-emerald-400/55 bg-emerald-950/90 text-emerald-200 shadow-[0_2px_10px_-4px_rgba(16,185,129,0.5)]'
                                        : isCtrl && op.targetQubit !== undefined
                                          ? 'border-[#ff4d00]/55 bg-[#241512] text-white shadow-[0_2px_10px_-4px_rgba(255,77,0,0.45)]'
                                          : isRot
                                            ? 'border-cyan-400/40 bg-[#111D28] text-cyan-100 hover:border-cyan-300/75'
                                            : 'border-white/25 bg-[#1A1F2E] text-white hover:border-white/50'
                                      : composerTool === 'place'
                                        ? 'border-transparent bg-transparent text-transparent hover:border-white/20 hover:bg-white/[0.05] hover:text-[#9BA1B0]'
                                        : 'border-transparent bg-transparent text-transparent'
                                  }`}
                                >
                                  <span className="font-semibold leading-none">{op ? shortLabel : '+'}</span>
                                  {op && !isTarget && op.angleRad !== undefined && (
                                    <span className="mt-0.5 text-[9px] leading-none text-cyan-300/85">
                                      {op.angleRad.toFixed(2)}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex w-[72px] shrink-0 items-center justify-end gap-1.5">
                            <div className="h-1.5 w-8 overflow-hidden rounded-full bg-white/[0.08]">
                              <div
                                className="h-full rounded-full bg-cyan-400/85 transition-all duration-150"
                                style={{ width: `${Math.max(4, p1Pct)}%` }}
                              />
                            </div>
                            <span className="w-7 text-right text-[10px] text-[#9BA1B0]">
                              {p1Pct}%
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                  </div>
                </MobileVisualizerFrame>
              </div>

              <CircuitStepDebugger
                qasmSource={qasmSource}
                step={debugStep}
                onStepChange={setDebugStep}
                playing={debugPlaying}
                onPlayingChange={setDebugPlaying}
              />
            </div>
          </section>

          {/* Code & QIR Pipeline (7 cols) + Live Readout & Hardware Fit (5 cols) */}
          <div className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-12">
            {/* Left 7 Cols: Source Code, Multi-Dialect Transpiler & QIR Pass Controls */}
            <div className="xl:col-span-7">
              <MobileAccordion
                title="Source Code & QIR Passes"
                summary={`${dialect.toUpperCase()} · ${qirArtifact.mitigation.mitigatedFidelityPct}% fidelity`}
                defaultOpen={false}
                desktopExpanded
              >
                <section className="rounded-xl border border-white/[0.09] bg-[#11141C] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0A0C12] p-0.5 font-mono text-[11px] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {DIALECT_OPTIONS.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDialect(d.id)}
                      className={`shrink-0 rounded-md px-2.5 py-1 whitespace-nowrap transition-colors ${
                        dialect === d.id
                          ? 'bg-white/[0.13] text-white font-semibold'
                          : 'text-[#8E95A6] hover:text-white'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 font-mono text-[11px]">
                  {dialect === 'openqasm3' && (
                    <button
                      type="button"
                      onClick={handleFormatOpenQasm}
                      title="Format OpenQASM 3.0"
                      className="inline-flex h-7 items-center rounded-md border border-white/[0.1] bg-[#0A0C12] px-2 text-[#D4D4DC] hover:border-white/25 hover:text-white"
                    >
                      Fmt
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const qasm3 = exportGateSequenceToOpenQasm3(
                        gridData.numQubits,
                        gridData.ops,
                        { circuitName: activePresetName },
                      );
                      triggerOpenQasm3Download(qasm3, selectedPresetId);
                    }}
                    title="Download OpenQASM 3.0 (.qasm)"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0A0C12] px-2 text-[#D4D4DC] hover:border-[#ff4d00]/55 hover:text-white"
                  >
                    <Download className="h-3 w-3 text-[#ff6e30]" />
                    <span>.qasm</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportOpenQasmZip()}
                    title="Download OpenQASM 3.0 + verification report (.zip)"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-500/10 px-2 text-emerald-200 hover:border-emerald-300/65 hover:text-white"
                  >
                    <FileArchive className="h-3 w-3 text-emerald-300" />
                    <span>.zip</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportQir('bc')}
                    disabled={exportingQir}
                    title={`Download LLVM QIR Bitcode (${qirArtifact.byteLength} bytes)`}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0A0C12] px-2 text-cyan-300 hover:border-cyan-400/50 disabled:opacity-50"
                  >
                    <Download className="h-3 w-3" />
                    <span>.bc</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportQir('ll')}
                    disabled={exportingQir}
                    title="Download LLVM QIR IR (.ll)"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0A0C12] px-2 text-cyan-300 hover:border-cyan-400/50 disabled:opacity-50"
                  >
                    <Download className="h-3 w-3" />
                    <span>.ll</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const textToCopy = dialect === 'qir' ? qirArtifact.llvmIrText : transpiled.code;
                      navigator.clipboard?.writeText(textToCopy).catch(() => {});
                      setCopiedDialect(true);
                      window.setTimeout(() => setCopiedDialect(false), 1200);
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0A0C12] px-2 text-[#D4D4DC] hover:text-white"
                  >
                    {copiedDialect ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedDialect ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {dialect === 'openqasm3' ? (
                <textarea
                  value={qasmSource}
                  onChange={(e) => commitQasmChange(e.target.value)}
                  rows={8}
                  spellCheck={false}
                  aria-label="OpenQASM 3.0 circuit editor"
                  className="mt-3 w-full rounded-lg border border-white/[0.08] bg-[#080A0F] p-3 font-mono text-xs leading-relaxed text-[#E4E6EE] focus:border-[#ff4d00]/70 focus:outline-none"
                />
              ) : (
                <pre className="mt-3 max-h-[214px] overflow-auto rounded-lg border border-white/[0.08] bg-[#080A0F] p-3 font-mono text-[11.5px] leading-relaxed text-[#D4D4DC]">
                  {dialect === 'qir' ? qirArtifact.llvmIrText : transpiled.code}
                </pre>
              )}

              {solverResult.parseWarnings.length > 0 && (
                <div className="mt-2 font-mono text-[11px] text-amber-400">
                  Parser note: {solverResult.parseWarnings[0]}
                </div>
              )}

              {/* Compilation & Verification Metrics Row */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#8E95A6] tabular-nums">
                <span>
                  {transpiled.logicalGates} → {transpiled.nativeGates} native ·{' '}
                  {transpiled.estimatedSwapSavingsPct > 0
                    ? `${transpiled.estimatedSwaps} SWAPs (−${transpiled.estimatedSwapSavingsPct}%)`
                    : `${transpiled.estimatedSwaps} SWAPs`}{' '}
                  · {qirArtifact.byteLength}B .bc
                </span>
                <span
                  title="Quantum Hoare monotonicity check"
                  className={transpiled.hoareMonotonic ? 'text-emerald-400' : 'text-amber-400'}
                >
                  QHoare: {transpiled.hoarePostExpectation} ≤ {transpiled.hoarePreExpectation}
                </span>
              </div>

              {/* QIR Optimization Passes & Noise Gate */}
              <div className="mt-4 border-t border-white/[0.07] pt-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="text-xs font-semibold text-white">
                      QIR Passes &amp; Noise Gate
                    </span>
                    <span className="font-mono text-[11px] text-cyan-300 tabular-nums">
                      {qirArtifact.optimization.estimatedLatencyNs} ns
                      {qirArtifact.optimization.latencyReductionPct > 0
                        ? ` (−${qirArtifact.optimization.latencyReductionPct}%)`
                        : ''}
                    </span>
                    <span className="text-[#5C6374]" aria-hidden="true">·</span>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        qirNoiseGateEnabled ? 'text-emerald-400' : 'text-[#8E95A6]'
                      }`}
                    >
                      {qirNoiseGateEnabled
                        ? `${qirArtifact.mitigation.mitigatedFidelityPct}% (+${qirArtifact.mitigation.fidelityGainPct}%)`
                        : `Raw ${qirArtifact.mitigation.rawFidelityPct}%`}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={qirNoiseGateEnabled}
                      onClick={() => onToggleQirNoiseGate?.(!qirNoiseGateEnabled)}
                      className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 font-mono text-[11px] whitespace-nowrap transition-colors ${
                        qirNoiseGateEnabled
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/[0.1] bg-[#0A0C12] text-[#8E95A6] hover:text-white'
                      }`}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>{qirNoiseGateEnabled ? 'Noise Gate On' : 'Noise Gate Off'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPassesExpanded((v) => !v)}
                      aria-expanded={passesExpanded}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0A0C12] px-2.5 text-xs text-[#D4D4DC] whitespace-nowrap hover:text-white"
                    >
                      <SlidersHorizontal className="h-3 w-3 text-[#8E95A6]" />
                      <span>{passesExpanded ? 'Hide' : 'Passes'}</span>
                    </button>
                  </div>
                </div>

                {passesExpanded && (
                  <div className="mt-3.5 space-y-3.5 border-t border-white/[0.06] pt-3.5 font-mono text-[11px] tabular-nums">
                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                      <div>
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="text-[#A1A1AA]">Loop Unrolling</span>
                          <span className="text-cyan-300">
                            {qirArtifact.optimization.loopBranchesEliminated > 0
                              ? `-${qirArtifact.optimization.loopBranchesEliminated} branches`
                              : `${qirArtifact.optimization.loopsDetected} loop(s)`}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
                          {(
                            [
                              { id: 'full', label: 'Full' },
                              { id: 'partial_4x', label: '4× Partial' },
                              { id: 'off', label: 'Off' },
                            ] as const
                          ).map((mode) => (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => onChangeQirLoopUnrollMode?.(mode.id)}
                              className={`rounded-md px-2 py-1 whitespace-nowrap transition-colors ${
                                qirLoopUnrollMode === mode.id
                                  ? 'bg-control text-white'
                                  : 'text-[#8E8E98] hover:text-white'
                              }`}
                            >
                              {mode.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="text-[#A1A1AA]">Subcircuit Inlining</span>
                          <span className="text-cyan-300">
                            {qirArtifact.optimization.callFramesEliminated > 0
                              ? `-${qirArtifact.optimization.callFramesEliminated} frames`
                              : `${qirArtifact.optimization.subcircuitsDetected} outlined`}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
                          {(
                            [
                              { id: 'aggressive', label: 'Aggressive' },
                              { id: 'threshold', label: 'Threshold' },
                              { id: 'outlined', label: 'Outlined' },
                            ] as const
                          ).map((mode) => (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => onChangeQirInlineMode?.(mode.id)}
                              className={`rounded-md px-2 py-1 whitespace-nowrap transition-colors ${
                                qirInlineMode === mode.id
                                  ? 'bg-control text-white'
                                  : 'text-[#8E8E98] hover:text-white'
                              }`}
                            >
                              {mode.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {qirNoiseGateEnabled && (
                      <div className="grid grid-cols-1 gap-3.5 border-t border-white/[0.06] pt-3 sm:grid-cols-2">
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-[#A1A1AA]">Jitter Gate Floor</span>
                            <span className="text-emerald-300">
                              {qirJitterThresholdRad.toFixed(2)} rad
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.02}
                            max={0.2}
                            step={0.01}
                            value={qirJitterThresholdRad}
                            onChange={(e) => onChangeQirJitterThreshold?.(Number(e.target.value))}
                            aria-label="Noise gate micro-rotation jitter threshold in radians"
                            className="mt-1.5 w-full accent-emerald-400"
                          />
                        </div>

                        <div>
                          <div className="mb-1.5 flex items-center justify-between">
                            <span className="text-[#A1A1AA]">Mitigation Pass</span>
                            <span className="text-cyan-300">
                              -{qirArtifact.mitigation.jitterGatesFiltered} jitter · +
                              {qirArtifact.mitigation.ddPulsesInserted} DD
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
                            {(
                              [
                                { id: 'dd_zne', label: 'DD + ZNE' },
                                { id: 'dd_only', label: 'DD XY4' },
                                { id: 'zne_only', label: 'ZNE' },
                              ] as const
                            ).map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => onChangeQirMitigationMode?.(m.id)}
                                className={`rounded-md px-2 py-1 whitespace-nowrap transition-colors ${
                                  qirMitigationMode === m.id
                                    ? 'bg-emerald-500/25 text-emerald-200'
                                    : 'text-[#8E8E98] hover:text-white'
                                }`}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#8E8E98]">
                      <span>
                        {qirArtifact.optimization.scheduledLayers} ASAP layers ·{' '}
                        {qirArtifact.optimization.virtualZCount} virtual-Z folded ·{' '}
                        {qirArtifact.optimization.controlOverheadSavedNs > 0
                          ? `saved ${qirArtifact.optimization.controlOverheadSavedNs} ns overhead`
                          : `+${qirArtifact.optimization.remainingControlOverheadNs} ns overhead`}
                      </span>
                      {qirArtifact.optimization.crossBoundaryOptGain > 0 && (
                        <span className="text-emerald-300">
                          +{qirArtifact.optimization.crossBoundaryOptGain} cross-boundary opts
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Proof checks on the compiled circuit */}
              <div className="mt-4 border-t border-white/[0.07] pt-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums">
                    <span className="font-sans text-xs font-medium text-white">Proof checks</span>
                    {leanVerifying ? (
                      <span className="text-[#9BA1B0]">Running circuit checks…</span>
                    ) : leanProofReport ? (
                      <>
                        <span className={leanProofReport.allPassed ? 'text-emerald-400' : 'text-rose-400'}>
                          {leanProofReport.allPassed ? 'Passed' : 'Failed'} {leanProofReport.passedCount}/
                          {leanProofReport.totalCount}
                        </span>
                        <span className="text-[#686875]" aria-hidden="true">·</span>
                        <span
                          className="text-[#9BA1B0]"
                          title={verificationLabel(leanProofReport.compilerMode).detail}
                        >
                          {verificationLabel(leanProofReport.compilerMode).short}
                        </span>
                        <span className="hidden text-[#686875] sm:inline" aria-hidden="true">·</span>
                        <span className="hidden text-[#7C8293] sm:inline">
                          {leanProofReport.statementSha256.slice(0, 10)} · {leanProofReport.compileDurationMs} ms
                        </span>
                      </>
                    ) : (
                      <span className="text-[#8E8E98]">Not run</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={leanAutoVerifyEnabled}
                      onClick={() => setLeanAutoVerifyEnabled((v) => !v)}
                      title="Run the proof checks again whenever the circuit compiles"
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors hover:border-[#FF5516]/50 ${
                        leanAutoVerifyEnabled
                          ? 'border-white/[0.2] bg-white/[0.08] text-white'
                          : 'border-white/[0.1] bg-[#111319] text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{leanAutoVerifyEnabled ? 'Auto on' : 'Auto off'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={leanVerifying}
                      onClick={() => void executeCircuitLeanVerification()}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-white/[0.1] bg-[#111319] px-2.5 py-1 font-mono text-[11px] text-[#D4D4DC] transition-colors hover:border-[#FF5516]/50 hover:text-white disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 shrink-0 ${leanVerifying ? 'animate-spin' : ''}`} />
                      <span>Verify</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeanDetailsExpanded((v) => !v)}
                      aria-expanded={leanDetailsExpanded}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-white/[0.1] bg-[#111319] px-2.5 py-1 text-xs text-[#D4D4DC] hover:text-white"
                    >
                      <span>{leanDetailsExpanded ? 'Hide checks' : 'Show checks'}</span>
                      {leanDetailsExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5 text-[#8E8E98]" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 text-[#8E8E98]" />
                      )}
                    </button>
                  </div>
                </div>

                {leanProofReport && !leanProofReport.allPassed && leanProofReport.diagnostics[0] && (
                  <p className="mt-2.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 font-mono text-[11px] text-rose-200">
                    {leanProofReport.diagnostics[0]}
                  </p>
                )}

                {leanDetailsExpanded && leanProofReport && (
                  <div className="mt-3 space-y-3 border-t border-white/[0.06] pt-3 font-mono text-[11px] tabular-nums">
                    <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.07] bg-[#111319]">
                      {leanProofReport.tests.map((test) => (
                        <div
                          key={test.id}
                          className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className={test.passed ? 'font-semibold text-emerald-400' : 'font-semibold text-rose-400'}>
                                {test.passed ? 'PASS' : 'FAIL'}
                              </span>
                              <span className="font-sans text-xs font-medium text-white">{test.name}</span>
                              <span className="hidden truncate text-[10.5px] text-[#787E8F] md:inline">
                                {test.theoremSymbol}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-[10.5px] text-[#8E93A2]">{test.detail}</div>
                          </div>
                          <div className="shrink-0 text-left sm:text-right">
                            <div className="text-white">{test.observed}</div>
                            <div className="text-[10.5px] text-[#787E8F]">Bound {test.bound}</div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#8E8E98]">
                      <span>
                        Theorem <code className="text-[#D4D4DC]">{leanProofReport.theoremName}</code> · Axioms:{' '}
                        {leanProofReport.axioms.length > 0 ? leanProofReport.axioms.join(', ') : 'none reported'}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setLeanSourceOpen((v) => !v)}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-white/[0.1] bg-[#111319] px-2 py-1 text-[#D4D4DC] hover:border-[#FF5516]/50 hover:text-white"
                        >
                          <Code2 className="h-3 w-3" />
                          <span>{leanSourceOpen ? 'Hide .lean' : 'Show .lean'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadLeanProof}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-white/[0.1] bg-[#111319] px-2 py-1 text-[#D4D4DC] hover:border-[#FF5516]/50 hover:text-white"
                        >
                          <Download className="h-3 w-3" />
                          <span>.lean</span>
                        </button>
                      </div>
                    </div>

                    {leanSourceOpen && (
                      <pre className="max-h-48 overflow-auto rounded-lg border border-white/[0.08] bg-[#0D0F14] p-3 text-[11px] leading-relaxed text-[#D4D4DC]">
                        {`${leanProofReport.leanSource}\n\n${leanProofReport.witnessSource}`}
                      </pre>
                    )}
                  </div>
                )}
              </div>
                </section>
              </MobileAccordion>
            </div>

            {/* Right 5 Cols: Readout, Qubit Bloch Inspector, Hardware Fit & Downstream Handoff */}
            <div className="xl:col-span-5">
              <MobileAccordion
                title="State & Readout"
                summary={`⟨Z⟩ = ${solverResult.expectationZ.toFixed(3)} · ${shots} shots`}
                defaultOpen={true}
                desktopExpanded
              >
                <section className="flex flex-col justify-between rounded-xl border border-white/[0.09] bg-[#11141C] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:p-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-semibold text-white sm:text-[15px]">
                    State &amp; Readout
                  </h2>
                  <span className="font-mono text-xs text-emerald-400 tabular-nums">
                    ⟨Z⟩ = {solverResult.expectationZ.toFixed(3)}{' '}
                    <span className="text-[#7D8496]">({solverResult.expectationQ15} Q15)</span>
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0A0C12] p-0.5 font-mono text-[11px] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {(
                      [
                        { id: 'shots', label: 'Bitstrings' },
                        { id: 'qubits', label: 'Qubits' },
                        { id: 'density', label: 'Density ρ' },
                        { id: 'pulse', label: 'DRAG' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setReadoutTab(t.id)}
                        className={`shrink-0 rounded-md px-2.5 py-1 whitespace-nowrap transition-colors ${
                          readoutTab === t.id
                            ? 'bg-white/[0.13] text-white font-semibold'
                            : 'text-[#8E95A6] hover:text-white'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0A0C12] p-0.5 font-mono text-[11px] tabular-nums">
                    {[256, 1024, 4096].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => onChangeShots(s)}
                        className={`rounded-md px-2 py-1 transition-colors ${
                          shots === s
                            ? 'bg-white text-[#0A0C12] font-semibold'
                            : 'text-[#8E95A6] hover:text-white'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                {readoutTab === 'shots' && (
                  <div className="mt-4 space-y-2.5">
                    {displayBitstrings.slice(0, 6).map((row) => (
                      <div
                        key={row.bitstring}
                        className={`flex items-center gap-2.5 font-mono text-xs tabular-nums ${
                          row.filteredJitter ? 'opacity-45' : ''
                        }`}
                      >
                        <span className="w-20 shrink-0 text-white">|{row.bitstring}⟩</span>
                        <div className="h-2 flex-1 overflow-hidden rounded-sm bg-white/[0.06]">
                          <div
                            className={`h-full transition-all duration-150 ${
                              row.filteredJitter
                                ? 'bg-[#3F3F46]'
                                : qirNoiseGateEnabled
                                  ? 'bg-emerald-400'
                                  : 'bg-accent-muted'
                            }`}
                            style={{
                              width: `${row.filteredJitter ? 2 : Math.max(2, row.probability * 100)}%`,
                            }}
                          />
                        </div>
                        <span className="w-14 shrink-0 text-right text-[#D4D4DC]">
                          {row.filteredJitter ? 'gated' : `${(row.probability * 100).toFixed(1)}%`}
                        </span>
                        <span className="w-12 shrink-0 text-right text-[#6B6B76]">
                          {row.shotCount}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {readoutTab === 'qubits' && (
                  <div className="mt-4 space-y-2.5">
                    <div className="space-y-2 font-mono text-xs tabular-nums">
                      {solverResult.qubitStates.map((qs) => {
                        const entangled = qs.purity < 0.96;
                        return (
                          <button
                            key={qs.qubitId}
                            type="button"
                            onClick={() => {
                              setSelectedQubitId(qs.qubitId);
                              setBlochModalOpen(true);
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg border border-white/[0.06] bg-[#0D0F14] px-3 py-2 text-left transition-colors hover:border-accent/50"
                          >
                            <span className="w-10 shrink-0 text-white">q[{qs.qubitId}]</span>
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                              <div
                                className="h-full bg-accent-muted"
                                style={{ width: `${Math.max(2, qs.prob1 * 100)}%` }}
                              />
                            </div>
                            <span className="w-16 shrink-0 text-right text-[#D4D4DC]">
                              P1 {(qs.prob1 * 100).toFixed(0)}%
                            </span>
                            <span
                              className={`w-20 shrink-0 text-right text-[11px] ${
                                entangled ? 'text-emerald-400' : 'text-[#8E8E98]'
                              }`}
                            >
                              {entangled ? 'Entangled' : 'Pure'}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => setBlochModalOpen(true)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-tint px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-accent"
                    >
                      <Globe className="h-3.5 w-3.5" />
                      <span>Open 3D Bloch Gimbal</span>
                    </button>
                  </div>
                )}

                {readoutTab === 'density' && (
                  <div className="mt-4 space-y-3.5 font-mono text-[11px] tabular-nums">
                    <div className="grid grid-cols-3 gap-2 border-b border-white/[0.06] pb-3">
                      <div>
                        <div className="text-[#8E8E98]">Entropy S(ρ₀)</div>
                        <div className="mt-0.5 text-sm text-white">
                          {densitySummary.vonNeumannEntropyBits} bits
                        </div>
                      </div>
                      <div>
                        <div className="text-[#8E8E98]">Concurrence</div>
                        <div className="mt-0.5 text-sm text-emphasis">
                          {densitySummary.concurrence}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#8E8E98]">Gram Λ² Det</div>
                        <div className="mt-0.5 text-sm text-emerald-400">{gramReport.gramDet}</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-1 rounded-lg bg-[#0D0F14] p-2">
                      {densitySummary.rhoRe.flatMap((row, rIdx) =>
                        row.map((val, cIdx) => (
                          <div
                            key={`${rIdx}-${cIdx}`}
                            className="rounded px-1.5 py-2 text-center text-[11px]"
                            style={{
                              backgroundColor: `rgba(255, 85, 22, ${Math.min(0.65, Math.abs(val) * 0.75)})`,
                              color: Math.abs(val) > 0.25 ? '#FFFFFF' : '#8E8E98',
                            }}
                          >
                            {val.toFixed(2)}
                          </div>
                        )),
                      )}
                    </div>
                  </div>
                )}

                {readoutTab === 'pulse' && (
                  <div className="mt-4 space-y-3 font-mono text-[11px] tabular-nums">
                    <svg
                      viewBox="0 0 360 110"
                      className="h-[110px] w-full rounded-lg border border-white/[0.06] bg-[#0D0F14]"
                    >
                      <line x1="0" y1="55" x2="360" y2="55" stroke="rgba(255,255,255,0.08)" />
                      <polyline
                        fill="none"
                        stroke="#ff4d00"
                        strokeWidth="1.8"
                        points={pulseSamples
                          .map(
                            (p, idx) =>
                              `${(idx / Math.max(1, pulseSamples.length - 1)) * 348 + 6},${55 - p.iAmp * 40}`,
                          )
                          .join(' ')}
                      />
                      <polyline
                        fill="none"
                        stroke="#83A793"
                        strokeWidth="1.5"
                        strokeDasharray="3 3"
                        points={pulseSamples
                          .map(
                            (p, idx) =>
                              `${(idx / Math.max(1, pulseSamples.length - 1)) * 348 + 6},${55 - p.qAmp * 40}`,
                          )
                          .join(' ')}
                      />
                    </svg>
                    <div className="grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3">
                      <div>
                        <div className="text-[#8E8E98]">Decoherence Bound (Ivl.expIv)</div>
                        <div className="mt-0.5 text-white">
                          [{ivlDecoherence.lo.toFixed(4)}, {ivlDecoherence.hi.toFixed(4)}]
                        </div>
                      </div>
                      <div>
                        <div className="text-[#8E8E98]">Zero-Flux Residual</div>
                        <div
                          className={
                            zeroFlux.conservationValid ? 'mt-0.5 text-emerald-400' : 'mt-0.5 text-rose-400'
                          }
                        >
                          {zeroFlux.netFluxResidual} ({zeroFlux.conservationValid ? 'Conserved' : 'Drift'})
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Circuit Hardware Fit + Downstream Stage Handoff */}
              <div className="mt-5 space-y-3 border-t border-white/[0.07] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-medium text-[#8E8E98]">
                      Best QPU Fit for This Circuit
                    </div>
                    {topHardwareFit ? (
                      <div className="mt-0.5 text-xs font-medium text-white">
                        {topHardwareFit.system.name}{' '}
                        <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                          · {(topHardwareFit.score.successProbability * 100).toFixed(1)}% est. success
                        </span>{' '}
                        <span className="font-mono text-[11px] text-[#8E8E98] tabular-nums">
                          · ${topHardwareFit.score.costPerRunUsd.toFixed(2)}/{shots} shots
                        </span>
                      </div>
                    ) : (
                      <div className="mt-0.5 text-xs text-[#9BA1B0]">
                        {circuitProfile.oneQubitGates} 1Q · {circuitProfile.twoQubitGates} 2Q gates · depth {circuitProfile.depth}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setWorkspace('hardware')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emphasis hover:text-white whitespace-nowrap"
                  >
                    <span>Target &amp; Queue</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
                  {onDiscussInChat && (
                    <button
                      type="button"
                      onClick={handleDiscussCircuitInChat}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0D0F14] px-2.5 py-1.5 text-xs text-[#D4D4DC] hover:border-white/25 hover:text-white whitespace-nowrap"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-emphasis" />
                      <span>Discuss in Chat</span>
                    </button>
                  )}

                  {onNavigateTab && (
                    <>
                      <button
                        type="button"
                        onClick={() => onNavigateTab('mesh')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0D0F14] px-2.5 py-1.5 text-xs text-[#D4D4DC] hover:border-white/25 hover:text-white whitespace-nowrap"
                      >
                        <Network className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Scale in Mesh</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onNavigateTab('viewport')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0D0F14] px-2.5 py-1.5 text-xs text-[#D4D4DC] hover:border-white/25 hover:text-white whitespace-nowrap"
                      >
                        <span>4D Lattice</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
                </section>
              </MobileAccordion>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* WORKSPACE 02: HARDWARE TOPOLOGY, CATALOG FIT & LIVE QPU QUEUE         */}
      {/* ===================================================================== */}
      {workspace === 'hardware' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-white/[0.09] bg-[#11141C] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-white sm:text-[15px]">
                  Target Topology &amp; Noise-Aware Router
                </h2>
                <p className="mt-0.5 text-xs text-[#8E95A6]">
                  Live coupler routing around T1/T2 drift and crosstalk patches.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg bg-white/[0.04] p-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {(Object.keys(MODALITY_SHORT_LABELS) as ModalityKind[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onChangeModality(m)}
                      className={`shrink-0 rounded-md px-2.5 py-1.5 sm:py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                        modality === m
                          ? 'bg-control text-white'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      {MODALITY_SHORT_LABELS[m]}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={onOpenMeshSync}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0D0F14] px-3 py-1.5 text-xs font-medium text-[#D4D4DC] whitespace-nowrap transition-colors hover:border-white/30 hover:text-white"
                >
                  <Network className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Online Mesh</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenQpuConnect}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    qpuConnection.connected
                      ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                      : 'border-white/[0.12] bg-[#0D0F14] text-white hover:border-accent'
                  }`}
                >
                  <Plug className="h-3.5 w-3.5" />
                  <span>
                    {qpuConnection.connected ? `Linked: ${qpuConnection.backendId}` : 'Link QPU'}
                  </span>
                </button>
              </div>
            </div>

            {/* Drift & Crosstalk Calibration Controls */}
            <div className="mt-4 grid grid-cols-1 gap-4 border-y border-white/[0.06] py-3.5 md:grid-cols-2">
              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#D4D4DC]">Simulated T1 / T2 Calibration Drift</span>
                  <span className="font-mono text-emphasis tabular-nums">
                    {Math.round(driftIntensity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.9}
                  step={0.05}
                  value={driftIntensity}
                  onChange={(e) => onChangeDrift(Number(e.target.value))}
                  className="mt-1.5 w-full accent-accent-muted"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-[#D4D4DC]">Correlated Crosstalk Patch</div>
                  <div className="font-mono text-[11px] text-[#8E8E98]">
                    Qubits q12..q21 coupler spike
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onToggleCrosstalk}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    crosstalkActive
                      ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                      : 'border-white/[0.1] bg-[#0D0F14] text-[#8E8E98] hover:text-white'
                  }`}
                >
                  {crosstalkActive ? 'Crosstalk Active' : 'Inject Crosstalk'}
                </button>
              </div>
            </div>

            {/* Topology Map + Qubit / Rewrite Template Inspector */}
            <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <div className="rounded-lg border border-white/[0.06] bg-[#0D0F14] p-3">
                  <svg viewBox="0 0 420 220" className="h-[220px] sm:h-[260px] w-full">
                    {topology.edges.map((e, idx) => {
                      const a = topology.nodes[e.from];
                      const b = topology.nodes[e.to];
                      if (!a || !b) return null;
                      return (
                        <line
                          key={idx}
                          x1={26 + a.x * 368}
                          y1={26 + a.y * 168}
                          x2={26 + b.x * 368}
                          y2={26 + b.y * 168}
                          stroke={e.active ? '#ff4d00' : 'rgba(255,255,255,0.12)'}
                          strokeWidth={e.active ? 1.8 : 1}
                        />
                      );
                    })}
                    {topology.nodes.map((node) => {
                      const fill =
                        node.role === 'anchor'
                          ? '#ff4d00'
                          : node.role === 'recycled'
                            ? '#83A793'
                            : node.role === 'noisy'
                              ? '#AA816B'
                              : '#3F3F46';
                      const isSelected = activeQubitNode?.qubitId === node.qubitId;
                      return (
                        <g
                          key={node.qubitId}
                          onClick={() => setSelectedQubitId(node.qubitId)}
                          onDoubleClick={() => {
                            setSelectedQubitId(node.qubitId);
                            setBlochModalOpen(true);
                          }}
                          className="cursor-pointer"
                        >
                          <circle
                            cx={26 + node.x * 368}
                            cy={26 + node.y * 168}
                            r={isSelected ? 8.5 : node.role === 'anchor' ? 7 : 5.5}
                            fill={fill}
                            stroke={isSelected ? '#FFFFFF' : '#050505'}
                            strokeWidth={isSelected ? 2 : 1.25}
                          />
                        </g>
                      );
                    })}
                  </svg>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#8E8E98]">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="text-emphasis">Anchor Subgraph</span>
                    <span className="text-emerald-400">Recycled</span>
                    <span className="text-rose-400">Parked Noisy</span>
                    <span className="text-[#6B6B76]">Idle</span>
                  </div>
                  <span>Click qubit to inspect · Double-click for 3D Bloch</span>
                </div>
              </div>

              <div className="flex flex-col justify-between gap-4 lg:col-span-4">
                {activeQubitNode && (
                  <div className="space-y-2.5 font-mono text-xs tabular-nums">
                    <div className="flex items-baseline justify-between border-b border-white/[0.06] pb-2">
                      <span className="font-display text-sm font-semibold text-white">
                        Physical q[{activeQubitNode.qubitId}]
                      </span>
                      <span className="text-[11px] text-[#8E8E98]">{activeQubitNode.role}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8E8E98]">T1 / T2</span>
                      <span className="text-white">
                        {activeQubitNode.t1Us} µs / {activeQubitNode.t2Us} µs
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8E8E98]">2Q Gate Error</span>
                      <span className="text-white">
                        {(activeQubitNode.gateErr2Q * 100).toFixed(2)}%
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8E8E98]">Health Score</span>
                      <span className="text-white">{activeQubitNode.healthScoreQ15} Q15</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBlochModalOpen(true)}
                      className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-tint px-3 py-2 font-sans text-xs font-medium text-white transition-colors hover:bg-accent"
                    >
                      <Globe className="h-3.5 w-3.5" />
                      <span>Open 3D Bloch Gimbal</span>
                    </button>
                  </div>
                )}

                <div className="border-t border-white/[0.07] pt-3.5 font-mono text-[11px] tabular-nums">
                  <div className="text-emphasis">Lean-Verified Rewrite Template</div>
                  <div className="mt-1 font-sans text-xs font-medium text-white">
                    {topology.selectedTemplate.name}
                  </div>
                  <div className="mt-2 space-y-1 text-[#8E8E98]">
                    <div>Theorem: {topology.selectedTemplate.leanTheorem}</div>
                    <div>
                      SWAPs: {topology.rawSwaps} →{' '}
                      <span className="text-emerald-400">{topology.routedSwaps}</span> (−
                      {topology.selectedTemplate.swapReductionPct}%)
                    </div>
                    <div>
                      Recycled: +{topology.recycledQubits} (Eff. {topology.effectiveCapacity}Q)
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Circuit-to-Catalog Hardware Fit Table */}
          <MobileAccordion
            title={`Hardware Fit · ${activePresetName}`}
            summary={`${circuitProfile.numQubits}Q · ${shots} shots`}
            defaultOpen={false}
            desktopExpanded
          >
          <section className="rounded-xl border border-white/[0.09] bg-[#11141C] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h3 className="font-display text-sm font-semibold text-white">
                  Hardware Fit · {activePresetName}
                </h3>
                <span className="font-mono text-[11px] text-[#8E95A6] tabular-nums">
                  {circuitProfile.numQubits}Q · {circuitProfile.twoQubitGates} 2Q · {shots} shots
                </span>
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('qpus')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emphasis hover:text-white whitespace-nowrap"
                >
                  <span>Full QPU Market</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="mt-3.5 overflow-x-auto">
              <table className="w-full min-w-[600px] text-left font-mono text-[11px] tabular-nums">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                    <th className="py-2 font-sans font-medium">Processor</th>
                    <th className="py-2 font-sans font-medium">Modality</th>
                    <th className="py-2 text-right font-sans font-medium">Est. Success</th>
                    <th className="py-2 text-right font-sans font-medium">Cost / Run</th>
                    <th className="py-2 text-right font-sans font-medium">Good Shots / $</th>
                    <th className="py-2 text-right font-sans font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {rankedHardwareSystems.slice(0, 5).map(({ system, score }) => {
                    const isCurrentModality = modality === system.meshModality;
                    return (
                      <tr key={system.id} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 font-sans text-xs font-medium text-white">
                          {system.name}
                          {score.onFrontier && (
                            <span className="ml-2 font-mono text-[10px] text-emerald-400">
                              Pareto
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 text-[#9BA1B0]">
                          {QPU_MODALITY_LABELS[system.hardwareModality]} · {system.physicalQubits}Q
                        </td>
                        <td className="py-2.5 text-right text-emerald-400">
                          {(score.successProbability * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 text-right text-[#D4D4DC]">
                          ${score.costPerRunUsd.toFixed(2)}
                        </td>
                        <td className="py-2.5 text-right text-[#9BA1B0]">
                          {Math.round(score.goodShotsPerUsd).toLocaleString('en-US')}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => onChangeModality(system.meshModality)}
                            className={`rounded-md px-2.5 py-1 font-sans text-[11px] font-medium transition-colors ${
                              isCurrentModality
                                ? 'bg-control text-white'
                                : 'border border-white/[0.1] bg-[#0D0F14] text-[#D4D4DC] hover:text-white'
                            }`}
                          >
                            {isCurrentModality ? 'Active Topology' : 'Target Modality'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          </MobileAccordion>

          {/* QPU REST Job Queue & Fleet Dispatch */}
          <MobileAccordion
            title="QPU Job Queue & Fleet Dispatch"
            summary={`${qpuJobs.length} jobs · Risk ${(dispatchRisk.riskScore * 100).toFixed(0)}%`}
            defaultOpen={true}
            desktopExpanded
          >
          <section
            className={`wb-telemetry-card rounded-xl border border-white/[0.08] bg-[#13161E] p-3.5 sm:p-5 ${
              submittingJob || dispatchingFleet
                ? 'wb-telemetry-card--pinging'
                : hasActiveJobs
                  ? 'wb-telemetry-card--measuring'
                  : ''
            }`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-emphasis" />
                  <h3 className="font-display text-sm font-semibold text-white">
                    QPU Job Queue &amp; Fleet Dispatch
                  </h3>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] tabular-nums">
                  <span
                    className={
                      dispatchRisk.level === 'high'
                        ? 'text-rose-400'
                        : dispatchRisk.level === 'elevated'
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                    }
                  >
                    Dispatch Risk: {(dispatchRisk.riskScore * 100).toFixed(0)}% (
                    {dispatchRisk.recommendedAction.replace(/_/g, ' ')})
                  </span>
                  <span className="text-[#686875]" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#8E8E98]">{dispatchRisk.reasons.join(' · ')}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void fetchQpuJobs()}
                  disabled={refreshingJobs}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0D0F14] px-3 py-1.5 text-xs font-medium text-[#D4D4DC] hover:text-white disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshingJobs ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleFleetDispatch()}
                  disabled={dispatchingFleet}
                  className="rounded-lg border border-white/[0.12] bg-[#0D0F14] px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:border-accent disabled:opacity-50"
                >
                  {dispatchingFleet
                    ? 'Dispatching...'
                    : `Dispatch ${shots} Shots Across Fleet`}
                </button>
              </div>
            </div>

            {jobMessage && (
              <div className="mt-2.5 font-mono text-[11px] text-emerald-400">{jobMessage}</div>
            )}

            {qpuJobs.length > 0 ? (
              <div className="mt-3.5 space-y-3">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] text-left font-mono text-[11px] tabular-nums">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                        <th className="py-2 font-sans font-medium">Job ID</th>
                        <th className="py-2 font-sans font-medium">Backend</th>
                        <th className="py-2 font-sans font-medium">Dialect</th>
                        <th className="py-2 font-sans font-medium">Execution</th>
                        <th className="py-2 font-sans font-medium">Result ⟨Z⟩</th>
                        <th className="py-2 text-right font-sans font-medium">Shots</th>
                        <th className="py-2 text-right font-sans font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {qpuJobs.slice(0, 8).map((j) => (
                        <tr
                          key={j.jobId}
                          onClick={() => setSelectedJob((prev) => (prev?.jobId === j.jobId ? null : j))}
                          className={`cursor-pointer transition-colors hover:bg-white/[0.03] ${
                            selectedJob?.jobId === j.jobId ? 'bg-white/[0.04]' : ''
                          }`}
                        >
                          <td className="py-2.5 text-white">{j.jobId}</td>
                          <td className="py-2.5 text-[#9BA1B0]">{j.backendId}</td>
                          <td className="py-2.5 text-[#D4D4DC]">{j.dialect}</td>
                          <td className="py-2.5 text-[#8E8E98]">
                            {j.executionMode === 'live_proxy_forwarded' ? 'Live Proxy' : 'Calibrated Sim'}
                          </td>
                          <td className="py-2.5 text-[#D4D4DC]">
                            {j.expectationZ !== undefined ? j.expectationZ.toFixed(3) : '—'}
                            {j.topBitstring ? ` · |${j.topBitstring}⟩` : ''}
                          </td>
                          <td className="py-2.5 text-right text-[#8E8E98]">{j.shots}</td>
                          <td
                            className={`py-2.5 text-right ${
                              j.status === 'completed'
                                ? 'text-emerald-400'
                                : j.status === 'running'
                                  ? 'text-emphasis'
                                  : j.status === 'failed'
                                    ? 'text-rose-400'
                                    : 'text-amber-400'
                            }`}
                          >
                            {j.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {selectedJob && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#0D0F14] px-3.5 py-2.5 font-mono text-[11px] text-[#9BA1B0] tabular-nums">
                    <span>
                      {selectedJob.jobId} · Journal #{selectedJob.journalHash.slice(0, 12)} · Queue est. {selectedJob.estimatedQueueSec}s
                    </span>
                    <span>Submitted {new Date(selectedJob.submittedAt).toLocaleTimeString()}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-3.5 border-t border-white/[0.06] pt-3 font-mono text-[11px] text-[#8E8E98]">
                No jobs queued yet. Click <span className="text-white">Submit {dialect.toUpperCase()}</span> in the top bar to queue on{' '}
                {qpuConnection.backendId}.
              </div>
            )}
          </section>
          </MobileAccordion>
        </div>
      )}

      {/* ===================================================================== */}
      {/* WORKSPACE 03: QEC THRESHOLD CLIFF & LIVE A/B BENCHMARKS               */}
      {/* ===================================================================== */}
      {workspace === 'qec' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="rounded-xl border border-white/[0.09] bg-[#11141C] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:p-5 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-semibold text-white sm:text-[15px]">
                    QEC Threshold Cliff &amp; T-Factory
                  </h2>
                  <p className="mt-0.5 font-mono text-[11px] text-[#8E95A6] tabular-nums">
                    Cycle deadline {qecMetrics.cycleDeadlineNs} ns · p_th {(qecMetrics.thresholdPth * 100).toFixed(2)}%
                  </p>
                </div>
                <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0A0C12] p-0.5 font-mono text-xs">
                  {([3, 5, 7] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setCodeDistance(d)}
                      className={`rounded-md px-2.5 py-1 transition-colors ${
                        codeDistance === d
                          ? 'bg-white/[0.14] text-white font-semibold'
                          : 'text-[#8E95A6] hover:text-white'
                      }`}
                    >
                      d={d}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4">
                <div className="flex flex-wrap justify-between gap-1 text-xs">
                  <span className="text-[#D4D4DC]">Physical Gate Error p</span>
                  <span
                    className={`font-mono tabular-nums ${
                      qecMetrics.aboveThreshold ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    {(physicalErrP * 100).toFixed(2)}% ·{' '}
                    {qecMetrics.aboveThreshold ? 'Above Threshold' : 'Below Threshold'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.002}
                  max={0.02}
                  step={0.0005}
                  value={physicalErrP}
                  onChange={(e) => setPhysicalErrP(Number(e.target.value))}
                  className="mt-1.5 w-full accent-cyan-400"
                />
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3 font-mono text-[11px] tabular-nums">
                {qecMetrics.curves.map((c) => (
                  <button
                    key={c.distance}
                    type="button"
                    onClick={() => setCodeDistance(c.distance)}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      c.distance === codeDistance
                        ? 'border-[#ff4d00]/50 bg-[#ff4d00]/10'
                        : 'border-white/[0.07] bg-[#0A0C12] hover:border-white/20'
                    }`}
                  >
                    <div className="font-semibold text-white">d={c.distance}</div>
                    <div className="mt-1 text-cyan-300">
                      p_L = {c.logicalErrPl.toExponential(2)}
                    </div>
                    <div className="text-[#8E95A6]">{c.physicalQubitsPerLogical} phys/L</div>
                  </button>
                ))}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 border-t border-white/[0.06] pt-4 sm:grid-cols-2 font-mono text-xs tabular-nums">
                <div>
                  <div className="text-[11px] text-[#8E95A6]">Decoder Latency</div>
                  <div className="mt-1 text-white">
                    Speculative:{' '}
                    <span className="text-emerald-400">{qecMetrics.speculativeNetLatencyNs} ns</span>
                  </div>
                  <div className="text-[#8E95A6]">
                    MWPM:{' '}
                    <span className={qecMetrics.backlogDiverging ? 'text-rose-400' : 'text-white'}>
                      {qecMetrics.standardDecoderLatencyNs} ns
                    </span>{' '}
                    / {qecMetrics.cycleDeadlineNs} ns
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#8E95A6]">Magic-State T-Factory</div>
                  <div className="mt-1 text-white">
                    Buffer Ready: {qecMetrics.magicStateBufferPct}%
                  </div>
                  <div className="text-emerald-400">
                    -{qecMetrics.tGateStallEliminatedPct}% stalls
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-white/[0.09] bg-[#11141C] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:p-5 lg:col-span-6">
              <div>
                <h2 className="font-display text-sm font-semibold text-white sm:text-[15px]">
                  Live A/B Benchmark Arena
                </h2>
                <p className="mt-0.5 font-mono text-[11px] text-[#8E95A6]">
                  Baseline vs. QIR gating · {abBenchmark.regime} coupling
                </p>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[420px] text-left font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                      <th className="py-2 font-sans font-medium">Metric</th>
                      <th className="py-2 text-right font-sans font-medium">Baseline</th>
                      <th className="py-2 text-right font-sans font-medium text-emphasis">WorkBenchQ</th>
                      <th className="py-2 text-right font-sans font-medium">Delta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    <tr>
                      <td className="py-3 text-[#D4D4DC]">Execution Latency</td>
                      <td className="py-3 text-right text-[#8E8E98]">
                        {abBenchmark.baselineTimeUs} µs
                      </td>
                      <td className="py-3 text-right text-white">
                        {abBenchmark.workbenchTimeUs} µs
                      </td>
                      <td className="py-3 text-right text-emerald-400">
                        {abBenchmark.speedupFactor}× faster
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 text-[#D4D4DC]">Host Readback / Tick</td>
                      <td className="py-3 text-right text-[#8E8E98]">
                        {abBenchmark.baselineReadbackBytes} B
                      </td>
                      <td className="py-3 text-right text-white">
                        {abBenchmark.workbenchReadbackBytes} B
                      </td>
                      <td className="py-3 text-right text-emerald-400">
                        -{abBenchmark.readbackReductionPct}%
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 text-[#D4D4DC]">QPU Dispatches</td>
                      <td className="py-3 text-right text-[#8E8E98]">
                        {abBenchmark.baselineQpuCalls}
                      </td>
                      <td className="py-3 text-right text-white">
                        {abBenchmark.workbenchQpuCalls}
                      </td>
                      <td className="py-3 text-right text-emerald-400">
                        -{abBenchmark.qpuSavedPct}%
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 text-[#D4D4DC]">Bounded Drift RMSE</td>
                      <td className="py-3 text-right text-[#8E8E98]">
                        {abBenchmark.baselineRmseQ15} Q15
                      </td>
                      <td className="py-3 text-right text-white">
                        {abBenchmark.workbenchRmseQ15} Q15
                      </td>
                      <td className="py-3 text-right text-emerald-400">
                        -{abBenchmark.errorReductionPct}%
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3.5 text-xs text-[#8E8E98]">
                <span>Gating skips redundant host dispatches while preserving p &lt; p_th bounds.</span>
                <div className="flex items-center gap-3">
                  {onNavigateNeural && (
                    <button
                      type="button"
                      onClick={onNavigateNeural}
                      className="font-medium text-emphasis hover:text-white whitespace-nowrap"
                    >
                      Neural Engine →
                    </button>
                  )}
                  {onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab('audit')}
                      className="font-medium text-[#D4D4DC] hover:text-white whitespace-nowrap"
                    >
                      Audit &amp; Sweeps →
                    </button>
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* Resource Footprint & Formal Soundness Summary */}
          <div className="grid grid-cols-2 gap-4 rounded-xl border border-white/[0.08] bg-[#13161E] p-4 font-mono text-[11px] tabular-nums md:grid-cols-5">
            <div>
              <div className="text-[#8E8E98]">SimSelect Engine</div>
              <div className="mt-0.5 text-white">{inlineNeural.simSelect.recommendedLabel}</div>
            </div>
            <div>
              <div className="text-[#8E8E98]">qsim Gate Fusion</div>
              <div className="mt-0.5 text-emphasis">
                -{inlineNeural.qsimFusion.compressionPct}% · {inlineNeural.qsimFusion.avxWgslSpeedupX}×
              </div>
            </div>
            <div>
              <div className="text-[#8E8E98]">Memory Footprint</div>
              <div className="mt-0.5 text-emerald-400">
                {inlineNeural.quantumMemory.statevectorHuman} / {inlineNeural.quantumMemory.wgslQ15Human}
              </div>
            </div>
            <div>
              <div className="text-[#8E8E98]">Qualtran FTQC</div>
              <div className="mt-0.5 text-white">
                {inlineNeural.qualtranBloq.tGateCount} T · {inlineNeural.qualtranBloq.totalLogicalQubits}L
              </div>
            </div>
            <div>
              <div className="text-[#8E8E98]">TorchLean IBP</div>
              <div className="mt-0.5 text-emerald-400">
                {inlineNeural.torchLean.soundnessCertified ? 'Certified' : 'Tight'}
              </div>
            </div>
          </div>
        </div>
      )}

      {blochModalOpen && (
        <Suspense fallback={null}>
          <BlochSphereModal
            open={blochModalOpen}
            onClose={() => setBlochModalOpen(false)}
            qubitStates={solverResult.qubitStates}
            hardwareNodes={topology.nodes}
            selectedQubitId={activeQubitNode?.qubitId ?? 0}
            onSelectQubit={(id) => setSelectedQubitId(id)}
          />
        </Suspense>
      )}

      <OpenQasmExportModal
        open={qasmExportModalOpen}
        onClose={() => setQasmExportModalOpen(false)}
        circuitName={activePresetName}
        presetId={selectedPresetId}
        numQubits={gridData.numQubits}
        ops={gridData.ops}
        onApplyToEditor={(qasm) => {
          commitQasmChange(qasm);
          setDialect('openqasm3');
        }}
        onDownloadZip={(options, suffix) => handleExportOpenQasmZip(options, suffix)}
      />
    </div>
  );
};
