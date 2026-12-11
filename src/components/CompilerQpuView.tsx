import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Cpu,
  Download,
  Globe,
  Network,
  Play,
  Plug,
  RotateCcw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  AbBenchmarkComparison,
  CircuitGateKind,
  CircuitGateOp,
  ConnectedQpuNode,
  DialectKind,
  GateEnvelope,
  ModalityKind,
  QpuConnectionProfile,
  QpuJobRecord,
  QuantumSolverResult,
  TileFrame4D,
  WgpuAdapterDiagnostics,
} from '../types/workbench';
import { QUANTUM_CIRCUIT_PRESETS, runQuantumCircuitSolverWithTrace } from '../engine/quantumSolver';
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
} from '../engine/transpiler';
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
import { getWorkbenchSessionId } from '../lib/sessionId';

import { OpenQasmExportModal } from './OpenQasmExportModal';

const BlochSphereModal = lazy(() =>
  import('./BlochSphereModal').then((m) => ({ default: m.BlochSphereModal })),
);

const DEFAULT_Q15_WEIGHTS = [320, -140, 210, 95];

type CompilerWorkspace = 'circuit' | 'hardware' | 'qec';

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
  tiles: TileFrame4D[];
  weightsQ15?: number[];
  wgpuDiagnostics?: WgpuAdapterDiagnostics | null;
  parityVerified: boolean;
  onOpenQpuConnect: () => void;
  onOpenMeshSync: () => void;
  onDispatchDistributedRun: () => Promise<void>;
  onRecordJournalEvent: (kind: 'qpu_submit' | 'gate_envelope', summary: string, digest: string) => string;
  onExportQir?: (format?: 'both' | 'bc' | 'll') => Promise<QirCompileArtifact | null>;
  onNavigateNeural?: () => void;
}

const GATE_PALETTE: CircuitGateKind[] = [
  'H',
  'X',
  'Y',
  'Z',
  'S',
  'Sdg',
  'T',
  'Tdg',
  'SX',
  'Rx',
  'Ry',
  'Rz',
  'U3',
  'CX',
  'CZ',
  'CP',
  'Rzz',
  'SWAP',
  'CCX',
];

const ROT_ANGLE_PRESETS: Array<{ label: string; rad: number }> = [
  { label: 'π/4', rad: Math.PI / 4 },
  { label: 'π/2', rad: Math.PI / 2 },
  { label: 'π', rad: Math.PI },
  { label: '-π/4', rad: -Math.PI / 4 },
];

const MODALITY_SHORT_LABELS: Record<ModalityKind, string> = {
  superconducting_50q: 'Superconducting 50Q',
  trapped_ion_32q: 'Trapped-Ion 32Q',
  neutral_atom_64q: 'Neutral-Atom 64Q',
};

const DIALECT_OPTIONS: Array<{ id: DialectKind; label: string }> = [
  { id: 'openqasm3', label: 'OpenQASM 3.0' },
  { id: 'cirq', label: 'Cirq' },
  { id: 'quil', label: 'Quil' },
  { id: 'qir', label: 'LLVM QIR' },
  { id: 'native', label: 'Native Basis' },
];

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
  weightsQ15,
  wgpuDiagnostics = null,
  parityVerified,
  onOpenQpuConnect,
  onOpenMeshSync,
  onDispatchDistributedRun,
  onRecordJournalEvent,
  onExportQir,
  onNavigateNeural,
}) => {
  const [workspace, setWorkspace] = useState<CompilerWorkspace>('circuit');
  const [passesExpanded, setPassesExpanded] = useState(false);

  // Composer Grid & Transpiler state
  const [activeGate, setActiveGate] = useState<CircuitGateKind>('H');
  const [activeAngleRad, setActiveAngleRad] = useState<number>(Math.PI / 4);
  const [dialect, setDialect] = useState<DialectKind>('openqasm3');
  const [telemetryTab, setTelemetryTab] = useState<'shots' | 'density' | 'pulse'>('shots');
  const [copiedDialect, setCopiedDialect] = useState(false);
  const [exportingQir, setExportingQir] = useState(false);
  const [exportedQirLabel, setExportedQirLabel] = useState<string | null>(null);

  // Hardware & QEC state
  const [physicalErrP, setPhysicalErrP] = useState(0.0055);
  const [codeDistance, setCodeDistance] = useState<3 | 5 | 7>(5);
  const [selectedQubitId, setSelectedQubitId] = useState<number>(0);
  const [blochModalOpen, setBlochModalOpen] = useState(false);
  const [qasmExportModalOpen, setQasmExportModalOpen] = useState(false);

  // Live REST QPU Job Queue
  const [qpuJobs, setQpuJobs] = useState<QpuJobRecord[]>([]);
  const [submittingJob, setSubmittingJob] = useState(false);
  const [dispatchingFleet, setDispatchingFleet] = useState(false);
  const [jobMessage, setJobMessage] = useState<string | null>(null);

  const activePresetName = useMemo(
    () =>
      QUANTUM_CIRCUIT_PRESETS.find((p) => p.id === selectedPresetId)?.name ??
      selectedPresetId,
    [selectedPresetId],
  );
  const gridData = useMemo(() => parseQasmToGrid(qasmSource), [qasmSource]);
  const blochTrace = useMemo(
    () =>
      blochModalOpen
        ? runQuantumCircuitSolverWithTrace(selectedPresetId, qasmSource, shots, tiles.length).traceSteps
        : [],
    [blochModalOpen, selectedPresetId, qasmSource, shots, tiles.length],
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

  // Initial QPU job fetch on mount
  useEffect(() => {
    const controller = new AbortController();
    const sessionId = getWorkbenchSessionId();
    void fetch('/api/qpu/jobs', {
      signal: controller.signal,
      headers: { 'x-wb-session-id': sessionId },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { jobs?: QpuJobRecord[] } | null) => {
        if (!controller.signal.aborted && data && Array.isArray(data.jobs)) {
          setQpuJobs(data.jobs);
        }
      })
      .catch(() => {
        // Ignore abort / network errors on initial hydration
      });
    return () => controller.abort();
  }, []);

  // Poll QPU job queue only while active jobs exist and tab is visible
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
        const res = await fetch('/api/qpu/jobs', {
          signal: abortCtrl.signal,
          headers: { 'x-wb-session-id': sessionId },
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

  const isRotGate =
    activeGate === 'Rx' ||
    activeGate === 'Ry' ||
    activeGate === 'Rz' ||
    activeGate === 'P' ||
    activeGate === 'U1' ||
    activeGate === 'U' ||
    activeGate === 'U3' ||
    activeGate === 'CP' ||
    activeGate === 'Rxx' ||
    activeGate === 'Ryy' ||
    activeGate === 'Rzz';

  const handleToggleGridCell = (qubit: number, col: number) => {
    const existing = gridData.ops.find(
      (op) =>
        op.col === col &&
        (op.qubit === qubit || op.targetQubit === qubit || op.secondTargetQubit === qubit),
    );
    let nextOps: CircuitGateOp[];
    if (existing) {
      nextOps = gridData.ops.filter((op) => op.id !== existing.id);
    } else {
      const isThreeQ =
        (activeGate === 'CCX' || activeGate === 'CSWAP') && gridData.numQubits >= 3;
      const isTwoQ =
        activeGate === 'CX' ||
        activeGate === 'CZ' ||
        activeGate === 'SWAP' ||
        activeGate === 'CP' ||
        activeGate === 'Rxx' ||
        activeGate === 'Ryy' ||
        activeGate === 'Rzz';
      const targetQubit =
        isThreeQ || isTwoQ ? (qubit + 1) % gridData.numQubits : undefined;
      const secondTargetQubit = isThreeQ ? (qubit + 2) % gridData.numQubits : undefined;

      const occupied = new Set<number>([qubit]);
      if (targetQubit !== undefined) occupied.add(targetQubit);
      if (secondTargetQubit !== undefined) occupied.add(secondTargetQubit);

      const nonColliding = gridData.ops.filter(
        (op) =>
          !(
            op.col === col &&
            (occupied.has(op.qubit) ||
              (op.targetQubit !== undefined && occupied.has(op.targetQubit)) ||
              (op.secondTargetQubit !== undefined && occupied.has(op.secondTargetQubit)))
          ),
      );
      nextOps = [
        ...nonColliding,
        {
          id: `ui_${col}_${qubit}_${Date.now()}`,
          gate: activeGate,
          col,
          qubit,
          targetQubit,
          secondTargetQubit,
          angleRad: isRotGate ? activeAngleRad : undefined,
          params:
            activeGate === 'U3' || activeGate === 'U'
              ? [activeAngleRad, Number((activeAngleRad * 0.5).toFixed(4)), Number((-activeAngleRad * 0.5).toFixed(4))]
              : undefined,
        },
      ];
    }
    onChangeQasm(gridToOpenQasm(gridData.numQubits, nextOps));
  };

  const handleAdjustQubitCount = (delta: number) => {
    const nextQubits = Math.min(16, Math.max(2, gridData.numQubits + delta));
    if (nextQubits === gridData.numQubits) return;
    const filteredOps = gridData.ops.filter(
      (op) =>
        op.qubit < nextQubits &&
        (op.targetQubit === undefined || op.targetQubit < nextQubits) &&
        (op.secondTargetQubit === undefined || op.secondTargetQubit < nextQubits),
    );
    onChangeQasm(gridToOpenQasm(nextQubits, filteredOps));
  };

  const handleClearCircuit = () => {
    onChangeQasm(`OPENQASM 3.0;\nqubit[${gridData.numQubits}] q;`);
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
        headers: {
          'Content-Type': 'application/json',
          'x-wb-session-id': getWorkbenchSessionId(),
        },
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
        setJobMessage(`Queued ${data.job.jobId} (${data.job.executionMode.replace(/_/g, ' ')})`);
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

  const composerCols = Math.min(24, Math.max(8, gridData.maxCols + 1));

  return (
    <div className="mx-auto max-w-[1440px] space-y-5 px-4 py-4 sm:px-6 sm:py-5">
      {/* Calm Workspace Switcher & Primary Action Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
        <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-white/[0.04] p-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(
            [
              { id: 'circuit', label: 'Circuit & Transpiler' },
              { id: 'hardware', label: 'Hardware & Queue' },
              { id: 'qec', label: 'QEC & Benchmarks' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setWorkspace(tab.id)}
              className={`shrink-0 rounded-md px-3 py-2 sm:py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                workspace === tab.id
                  ? 'bg-[#FF5516] text-white'
                  : 'text-[#8E8E98] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
          <div className="hidden items-center gap-2 font-mono text-[11px] text-[#8E8E98] tabular-nums lg:flex">
            <span>{solverResult.numQubits}Q</span>
            <span aria-hidden="true">·</span>
            <span>{solverResult.gateCount} gates</span>
            <span aria-hidden="true">·</span>
            <span className="text-cyan-300">{qirArtifact.optimization.estimatedLatencyNs} ns</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-400">
              {syncedNodes.length} QPU{syncedNodes.length === 1 ? '' : 's'} ({pooledQubits}Q)
            </span>
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto">
            {workspace === 'circuit' && (
              <>
                <button
                  type="button"
                  onClick={() => void handleExportQir('both')}
                  disabled={exportingQir}
                  className="flex flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#12141A] px-3 py-2 sm:py-1.5 text-xs font-medium text-[#D4D4DC] whitespace-nowrap transition-colors hover:border-cyan-400/50 hover:text-white disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5 text-cyan-300" />
                  <span>{exportedQirLabel ? `Saved ${exportedQirLabel}` : 'Export QIR'}</span>
                </button>
                <button
                  type="button"
                  onClick={onRunSolver}
                  className="flex flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg bg-[#FF5516] px-3.5 py-2 sm:py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#FF6A33]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Execute &amp; Pin</span>
                </button>
              </>
            )}

            {workspace === 'hardware' && (
              <>
                <button
                  type="button"
                  onClick={onOpenMeshSync}
                  className="flex flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#12141A] px-3 py-2 sm:py-1.5 text-xs font-medium text-[#D4D4DC] whitespace-nowrap transition-colors hover:border-white/30 hover:text-white"
                >
                  <Network className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Online Mesh</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSubmitQpuJob()}
                  disabled={submittingJob}
                  className="flex flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg bg-[#FF5516] px-3.5 py-2 sm:py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#FF6A33] disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{submittingJob ? 'Submitting...' : `Submit ${dialect.toUpperCase()}`}</span>
                </button>
              </>
            )}

            {workspace === 'qec' && onNavigateNeural && (
              <button
                type="button"
                onClick={onNavigateNeural}
                className="flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#12141A] px-3 py-2 sm:py-1.5 text-xs font-medium text-[#D4D4DC] whitespace-nowrap transition-colors hover:border-[#FF5516]/60 hover:text-white"
              >
                <span>Open Neural Engine</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* WORKSPACE 1: CIRCUIT COMPOSER, DIALECT TRANSPILER & MEASUREMENT       */}
      {/* ===================================================================== */}
      {workspace === 'circuit' && (
        <div className="space-y-5">
          {/* Interactive Visual Quantum Circuit Composer */}
          <section className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="font-display text-sm sm:text-base font-semibold text-white">
                  Circuit Composer
                </h2>
                <p className="mt-0.5 text-xs text-[#8E8E98]">
                  Tap any wire slot to place or remove gates; changes sync live to OpenQASM 3.0 and QIR.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor="compiler-preset-select">
                  Circuit preset
                </label>
                <select
                  id="compiler-preset-select"
                  value={selectedPresetId}
                  onChange={(e) => onSelectPreset(e.target.value)}
                  className="min-w-[190px] flex-1 sm:flex-initial rounded-lg border border-white/[0.12] bg-[#111319] px-3 py-1.5 text-xs text-white focus:border-[#FF5516] focus:outline-none"
                >
                  {QUANTUM_CIRCUIT_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>

                <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-[#111319] font-mono text-[11px] tabular-nums">
                  <button
                    type="button"
                    onClick={() => handleAdjustQubitCount(-1)}
                    disabled={gridData.numQubits <= 2}
                    title="Remove qubit wire"
                    className="px-2.5 py-1.5 text-[#D4D4DC] hover:text-white disabled:opacity-35"
                  >
                    −Q
                  </button>
                  <span className="border-x border-white/[0.08] px-2 py-1.5 text-[#8E8E98]">
                    {gridData.numQubits}Q
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAdjustQubitCount(1)}
                    disabled={gridData.numQubits >= 16}
                    title="Add qubit wire"
                    className="px-2.5 py-1.5 text-[#D4D4DC] hover:text-white disabled:opacity-35"
                  >
                    +Q
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectPreset(selectedPresetId)}
                  title="Reset to selected preset"
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 py-1.5 text-xs text-[#8E8E98] hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Reset</span>
                </button>

                <button
                  type="button"
                  onClick={handleClearCircuit}
                  title="Clear all gates"
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 py-1.5 text-xs text-[#8E8E98] hover:border-rose-500/40 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Clear</span>
                </button>

                <button
                  type="button"
                  onClick={() => setQasmExportModalOpen(true)}
                  title="Export selected gate sequence to OpenQASM 3.0 string or .qasm file"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF5516]/45 bg-[#1B120E] px-3 py-1.5 text-xs font-medium text-[#FF8C61] whitespace-nowrap transition-colors hover:border-[#FF5516] hover:bg-[#FF5516] hover:text-white"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  <span>Export QASM 3.0</span>
                </button>
              </div>
            </div>

            {/* Gate Palette + Contextual Rotation Angle Picker */}
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-white/[0.04] p-1 font-mono text-xs [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {GATE_PALETTE.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setActiveGate(g)}
                    className={`shrink-0 rounded-md px-2.5 py-1.5 sm:py-1 transition-colors whitespace-nowrap ${
                      activeGate === g
                        ? 'bg-[#FF5516] text-white'
                        : 'text-[#8E8E98] hover:text-white'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>

              {isRotGate && (
                <div className="flex items-center gap-1.5 font-mono text-[11px]">
                  <span className="text-[#8E8E98]">θ =</span>
                  <div className="inline-flex items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
                    {ROT_ANGLE_PRESETS.map((preset) => {
                      const active = Math.abs(activeAngleRad - preset.rad) < 1e-4;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setActiveAngleRad(preset.rad)}
                          className={`rounded-md px-2 py-1 transition-colors ${
                            active ? 'bg-[#FF5516] text-white' : 'text-[#8E8E98] hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Scrollable Wire Grid */}
            <div className="mt-3.5 overflow-x-auto rounded-lg border border-white/[0.06] bg-[#111319] p-3 font-mono text-[11px] tabular-nums">
              <div
                className="space-y-2"
                style={{ minWidth: `${Math.max(620, composerCols * 54 + 56)}px` }}
              >
                {/* Step column indices */}
                <div className="flex items-center gap-2 text-[10px] text-[#686875]">
                  <span className="w-10 shrink-0">Wire</span>
                  <div className="flex flex-1 items-center gap-1.5">
                    {Array.from({ length: composerCols }, (_, colIdx) => (
                      <span key={colIdx} className="flex-1 text-center">
                        t{colIdx}
                      </span>
                    ))}
                  </div>
                </div>

                {Array.from({ length: gridData.numQubits }, (_, qIdx) => (
                  <div key={qIdx} className="flex items-center gap-2">
                    <span className="w-10 shrink-0 text-[#8E8E98]">q[{qIdx}]</span>
                    <div className="relative flex flex-1 items-center gap-1.5">
                      <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/[0.12]" />
                      {Array.from({ length: composerCols }, (_, colIdx) => {
                        const op = gridData.ops.find(
                          (o) =>
                            o.col === colIdx &&
                            (o.qubit === qIdx || o.targetQubit === qIdx || o.secondTargetQubit === qIdx),
                        );
                        const isCtrl = op && op.qubit === qIdx;
                        const isTarget = op && op.targetQubit === qIdx;
                        const isSecondTarget = op && op.secondTargetQubit === qIdx;
                        const targetGlyph =
                          op?.gate === 'CZ'
                            ? 'Z'
                            : op?.gate === 'CP'
                            ? 'P'
                            : op?.gate === 'Rzz'
                            ? 'ZZ'
                            : op?.gate === 'SWAP' || op?.gate === 'CSWAP'
                            ? '×'
                            : op?.gate === 'CCX'
                            ? isSecondTarget
                              ? '⊕'
                              : '●'
                            : '⊕';
                        const hasTargetHighlight = Boolean(isTarget || isSecondTarget);
                        return (
                          <button
                            key={colIdx}
                            type="button"
                            onClick={() => handleToggleGridCell(qIdx, colIdx)}
                            title={
                              op
                                ? `Click to remove ${op.gate}${op.angleRad !== undefined ? `(${op.angleRad.toFixed(2)})` : ''}`
                                : `Place ${activeGate} at q[${qIdx}], step t${colIdx}`
                            }
                            className={`relative z-10 flex h-10 sm:h-8 flex-1 items-center justify-center rounded border transition-colors ${
                              op
                                ? hasTargetHighlight
                                  ? 'border-emerald-500/60 bg-emerald-950/75 text-emerald-300'
                                  : isCtrl && op.targetQubit !== undefined
                                  ? 'border-[#FF5516] bg-[#FF5516]/25 text-white'
                                  : 'border-white/25 bg-[#181A22] text-white hover:border-rose-400'
                                : 'border-transparent bg-transparent text-transparent hover:border-white/20 hover:bg-white/[0.04] hover:text-[#8E8E98]'
                            }`}
                          >
                            {op ? (hasTargetHighlight ? targetGlyph : op.gate) : '+'}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Code & Transpiler (Left) + Execution Readout (Right) */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* Dialect Studio & Progressive QIR Pipeline */}
            <section className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5 xl:col-span-7">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg bg-white/[0.04] p-0.5 font-mono text-[11px] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {DIALECT_OPTIONS.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDialect(d.id)}
                      className={`shrink-0 rounded-md px-2.5 py-1.5 sm:py-1 whitespace-nowrap transition-colors ${
                        dialect === d.id
                          ? 'bg-[#FF5516] text-white'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 font-mono text-[11px]">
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
                    className="inline-flex items-center gap-1 rounded-md border border-[#FF5516]/35 bg-[#111319] px-2.5 py-1.5 sm:py-1 text-[#FF8C61] hover:border-[#FF5516] hover:text-white"
                  >
                    <Download className="h-3 w-3" />
                    <span>.qasm</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportQir('bc')}
                    disabled={exportingQir}
                    title={`Download LLVM QIR Bitcode (${qirArtifact.byteLength} bytes)`}
                    className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#111319] px-2.5 py-1.5 sm:py-1 text-cyan-300 hover:border-cyan-400/50 disabled:opacity-50"
                  >
                    <Download className="h-3 w-3" />
                    <span>.bc</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportQir('ll')}
                    disabled={exportingQir}
                    title="Download LLVM QIR IR (.ll)"
                    className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#111319] px-2.5 py-1.5 sm:py-1 text-cyan-300 hover:border-cyan-400/50 disabled:opacity-50"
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
                    className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#111319] px-2.5 py-1.5 sm:py-1 text-[#D4D4DC] hover:text-white"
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
                  onChange={(e) => onChangeQasm(e.target.value)}
                  rows={8}
                  spellCheck={false}
                  aria-label="OpenQASM 3.0 circuit editor"
                  className="mt-3 w-full rounded-lg border border-white/[0.08] bg-[#111319] p-3 font-mono text-xs leading-relaxed text-[#E4E4EA] focus:border-[#FF5516] focus:outline-none"
                />
              ) : (
                <pre className="mt-3 max-h-[210px] overflow-auto rounded-lg border border-white/[0.08] bg-[#111319] p-3 font-mono text-[11.5px] leading-relaxed text-[#D4D4DC]">
                  {dialect === 'qir' ? qirArtifact.llvmIrText : transpiled.code}
                </pre>
              )}

              {solverResult.parseWarnings.length > 0 && (
                <div className="mt-2 font-mono text-[11px] text-amber-400">
                  Parser note: {solverResult.parseWarnings[0]}
                </div>
              )}

              {/* Quiet Transpiler & Quantum Hoare Summary */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#8E8E98] tabular-nums">
                <span>
                  {transpiled.logicalGates} → {transpiled.nativeGates} native gates · -
                  {transpiled.estimatedSwapSavingsPct}% SWAPs · {qirArtifact.byteLength} B .bc
                </span>
                <span className={transpiled.hoareMonotonic ? 'text-emerald-400' : 'text-amber-400'}>
                  QHoare {transpiled.hoarePostExpectation} ≤ {transpiled.hoarePreExpectation}
                </span>
              </div>

              {/* Clean Progressive-Disclosure QIR Pass & Noise Mitigation Strip */}
              <div className="mt-4 border-t border-white/[0.07] pt-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] tabular-nums">
                    <span className="font-sans text-xs font-medium text-white">
                      QIR Passes &amp; Noise Gate
                    </span>
                    <span className="text-cyan-300">
                      {qirArtifact.optimization.estimatedLatencyNs} ns
                      {qirArtifact.optimization.latencyReductionPct > 0
                        ? ` (-${qirArtifact.optimization.latencyReductionPct}%)`
                        : ''}
                    </span>
                    <span className="text-[#686875]" aria-hidden="true">
                      ·
                    </span>
                    <span className={qirNoiseGateEnabled ? 'text-emerald-400' : 'text-[#8E8E98]'}>
                      {qirNoiseGateEnabled
                        ? `Fidelity ${qirArtifact.mitigation.mitigatedFidelityPct}% (+${qirArtifact.mitigation.fidelityGainPct}%)`
                        : `Raw ${qirArtifact.mitigation.rawFidelityPct}%`}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={qirNoiseGateEnabled}
                      onClick={() => onToggleQirNoiseGate?.(!qirNoiseGateEnabled)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors whitespace-nowrap ${
                        qirNoiseGateEnabled
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/[0.1] bg-[#111319] text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>{qirNoiseGateEnabled ? 'Mitigation On' : 'Mitigation Off'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPassesExpanded((v) => !v)}
                      aria-expanded={passesExpanded}
                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#111319] px-2.5 py-1 text-xs text-[#D4D4DC] hover:text-white whitespace-nowrap"
                    >
                      <SlidersHorizontal className="h-3 w-3 text-[#8E8E98]" />
                      <span>Configure</span>
                      {passesExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5 text-[#8E8E98]" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 text-[#8E8E98]" />
                      )}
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
                              className={`rounded-md px-2 py-1.5 sm:py-1 whitespace-nowrap transition-colors ${
                                qirLoopUnrollMode === mode.id
                                  ? 'bg-[#FF5516] text-white'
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
                              className={`rounded-md px-2 py-1.5 sm:py-1 whitespace-nowrap transition-colors ${
                                qirInlineMode === mode.id
                                  ? 'bg-[#FF5516] text-white'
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
                                className={`rounded-md px-2 py-1.5 sm:py-1 whitespace-nowrap transition-colors ${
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
                        {qirArtifact.optimization.virtualZCount} virt-Z ·{' '}
                        {qirArtifact.optimization.controlOverheadSavedNs > 0
                          ? `saved ${qirArtifact.optimization.controlOverheadSavedNs} ns control overhead`
                          : `+${qirArtifact.optimization.remainingControlOverheadNs} ns control overhead`}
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
            </section>

            {/* Measurement, Reduced Density & DRAG Pulse Readout */}
            <section className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5 xl:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm sm:text-base font-semibold text-white">
                  State &amp; Readout
                </h2>
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-xs text-emerald-400 tabular-nums">
                    ⟨Z⟩ = {solverResult.expectationZ.toFixed(3)} ({solverResult.expectationQ15} Q15)
                  </span>
                  <button
                    type="button"
                    onClick={() => setBlochModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#FF5516]/45 bg-[#FF5516]/12 px-2 py-1 font-mono text-[11px] text-[#FF8C61] hover:bg-[#FF5516] hover:text-white transition-colors"
                  >
                    <Globe className="h-3 w-3" />
                    <span>3D Bloch</span>
                  </button>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5 font-mono text-[11px]">
                  {(
                    [
                      { id: 'shots', label: 'Bitstrings' },
                      { id: 'density', label: 'Density ρ' },
                      { id: 'pulse', label: 'DRAG Pulse' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTelemetryTab(t.id)}
                      className={`rounded-md px-2.5 py-1.5 sm:py-1 whitespace-nowrap transition-colors ${
                        telemetryTab === t.id
                          ? 'bg-[#FF5516] text-white'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5 font-mono text-[11px] tabular-nums">
                  {[256, 1024, 4096].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => onChangeShots(s)}
                      className={`rounded-md px-2 py-1.5 sm:py-1 transition-colors ${
                        shots === s ? 'bg-white text-[#0A0A0D] font-medium' : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {telemetryTab === 'shots' && (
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
                              : 'bg-[#FF5516]'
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

              {telemetryTab === 'density' && (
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
                      <div className="mt-0.5 text-sm text-[#FF5516]">
                        {densitySummary.concurrence}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#8E8E98]">Gram Λ² Det</div>
                      <div className="mt-0.5 text-sm text-emerald-400">{gramReport.gramDet}</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-1 rounded-lg bg-[#111319] p-2">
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

              {telemetryTab === 'pulse' && (
                <div className="mt-4 space-y-3 font-mono text-[11px] tabular-nums">
                  <svg
                    viewBox="0 0 360 110"
                    className="h-[110px] w-full rounded-lg border border-white/[0.06] bg-[#111319]"
                  >
                    <line x1="0" y1="55" x2="360" y2="55" stroke="rgba(255,255,255,0.08)" />
                    <polyline
                      fill="none"
                      stroke="#FF5516"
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
                      stroke="#10B981"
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
                      <div className="text-[#8E8E98]">BSD Ivl.expIv Bounds</div>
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
            </section>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* WORKSPACE 2: HARDWARE TOPOLOGY, NOISE ROUTING & LIVE QPU QUEUE        */}
      {/* ===================================================================== */}
      {workspace === 'hardware' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="font-display text-sm sm:text-base font-semibold text-white">
                  Hardware Topology &amp; Self-Healing Router
                </h2>
                <p className="mt-0.5 text-xs text-[#8E8E98]">
                  Routes around T1/T2 drift and coupler crosstalk using Lean 4 equivalence templates.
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
                          ? 'bg-[#FF5516] text-white'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      {MODALITY_SHORT_LABELS[m]}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={onOpenQpuConnect}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    qpuConnection.connected
                      ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                      : 'border-white/[0.12] bg-[#111319] text-white hover:border-[#FF5516]'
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
                  <span className="text-[#D4D4DC]">Live T1 / T2 Calibration Drift</span>
                  <span className="font-mono text-[#FF5516] tabular-nums">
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
                  className="mt-1.5 w-full accent-[#FF5516]"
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
                  className={`rounded-lg border px-3 py-2 sm:py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    crosstalkActive
                      ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                      : 'border-white/[0.1] bg-[#111319] text-[#8E8E98] hover:text-white'
                  }`}
                >
                  {crosstalkActive ? 'Crosstalk Active' : 'Inject Crosstalk'}
                </button>
              </div>
            </div>

            {/* Topology Map + Qubit/Template Inspector */}
            <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <div className="rounded-lg border border-white/[0.06] bg-[#111319] p-3">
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
                          stroke={e.active ? '#FF5516' : 'rgba(255,255,255,0.12)'}
                          strokeWidth={e.active ? 1.8 : 1}
                        />
                      );
                    })}
                    {topology.nodes.map((node) => {
                      const fill =
                        node.role === 'anchor'
                          ? '#FF5516'
                          : node.role === 'recycled'
                          ? '#10B981'
                          : node.role === 'noisy'
                          ? '#EF4444'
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
                    <span className="text-[#FF5516]">Anchor Subgraph</span>
                    <span className="text-emerald-400">Recycled</span>
                    <span className="text-rose-400">Parked Noisy</span>
                    <span className="text-[#6B6B76]">Idle</span>
                  </div>
                  <span>Tap a qubit to inspect</span>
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
                      className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#FF5516]/60 bg-[#FF5516]/15 px-3 py-2 font-sans text-xs font-medium text-white transition-colors hover:bg-[#FF5516]"
                    >
                      <Globe className="h-3.5 w-3.5" />
                      <span>Open 3D Bloch Gimbal</span>
                    </button>
                  </div>
                )}

                <div className="border-t border-white/[0.07] pt-3.5 font-mono text-[11px] tabular-nums">
                  <div className="text-[#FF5516]">Lean-Verified Rewrite Template</div>
                  <div className="mt-1 font-sans text-xs font-medium text-white">
                    {topology.selectedTemplate.name}
                  </div>
                  <div className="mt-2 space-y-1 text-[#8E8E98]">
                    <div>Theorem: {topology.selectedTemplate.leanTheorem}</div>
                    <div>
                      SWAPs: {topology.rawSwaps} →{' '}
                      <span className="text-emerald-400">{topology.routedSwaps}</span> (-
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

          {/* QPU REST Job Queue & Fleet Dispatch */}
          <section
            className={`wb-telemetry-card rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5 ${
              submittingJob || dispatchingFleet
                ? 'wb-telemetry-card--pinging'
                : qpuJobs.some((j) => j.status === 'running' || j.status === 'queued')
                ? 'wb-telemetry-card--measuring'
                : ''
            }`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-[#FF5516]" />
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
                    MLP Risk: {(dispatchRisk.riskScore * 100).toFixed(0)}% (
                    {dispatchRisk.recommendedAction})
                  </span>
                  <span className="text-[#686875]" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#8E8E98]">{dispatchRisk.reasons.join(' · ')}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleFleetDispatch()}
                disabled={dispatchingFleet}
                className="w-full sm:w-auto rounded-lg border border-white/[0.12] bg-[#111319] px-3.5 py-2 sm:py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:border-[#FF5516] disabled:opacity-50"
              >
                {dispatchingFleet
                  ? 'Dispatching...'
                  : `Dispatch ${shots} Shots Across Fleet`}
              </button>
            </div>

            {jobMessage && (
              <div className="mt-2.5 font-mono text-[11px] text-emerald-400">{jobMessage}</div>
            )}

            {qpuJobs.length > 0 ? (
              <div className="mt-3.5 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                      <th className="py-2 font-medium">Job ID</th>
                      <th className="py-2 font-medium">Backend</th>
                      <th className="py-2 font-medium">Dialect</th>
                      <th className="py-2 text-right font-medium">Shots</th>
                      <th className="py-2 text-right font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {qpuJobs.slice(0, 8).map((j) => (
                      <tr key={j.jobId}>
                        <td className="py-2 text-white">{j.jobId}</td>
                        <td className="py-2 text-[#8E8E98]">{j.backendId}</td>
                        <td className="py-2 text-[#D4D4DC]">{j.dialect}</td>
                        <td className="py-2 text-right text-[#8E8E98]">{j.shots}</td>
                        <td
                          className={`py-2 text-right ${
                            j.status === 'completed'
                              ? 'text-emerald-400'
                              : j.status === 'running'
                              ? 'text-[#FF5516]'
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
            ) : (
              <div className="mt-3.5 border-t border-white/[0.06] pt-3 font-mono text-[11px] text-[#8E8E98]">
                No jobs queued yet. Click Submit {dialect.toUpperCase()} above to run on{' '}
                {qpuConnection.backendId}.
              </div>
            )}
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* WORKSPACE 3: QEC THRESHOLD CLIFF & LIVE A/B BENCHMARKS                */}
      {/* ===================================================================== */}
      {workspace === 'qec' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm sm:text-base font-semibold text-white">
                    QEC Threshold Cliff &amp; T-Factory
                  </h2>
                  <p className="mt-0.5 text-xs text-[#8E8E98]">
                    Surface-code distance scaling vs. {qecMetrics.cycleDeadlineNs} ns cycle deadline.
                  </p>
                </div>
                <div className="inline-flex items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5 font-mono text-xs">
                  {([3, 5, 7] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setCodeDistance(d)}
                      className={`rounded-md px-2.5 py-1.5 sm:py-1 transition-colors ${
                        codeDistance === d
                          ? 'bg-[#FF5516] text-white'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      d={d}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4">
                <div className="flex flex-wrap justify-between gap-1 text-xs">
                  <span className="text-[#D4D4DC]">
                    Physical Error p (p_th = {(qecMetrics.thresholdPth * 100).toFixed(2)}%)
                  </span>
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
                  className="mt-1.5 w-full accent-[#FF5516]"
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
                        ? 'border-[#FF5516]/60 bg-[#FF5516]/[0.07]'
                        : 'border-white/[0.06] bg-[#111319] hover:border-white/20'
                    }`}
                  >
                    <div className="text-white">Distance d={c.distance}</div>
                    <div className="mt-1 text-[#FF5516]">
                      p_L = {c.logicalErrPl.toExponential(2)}
                    </div>
                    <div className="text-[#8E8E98]">{c.physicalQubitsPerLogical} phys/logical</div>
                  </button>
                ))}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 border-t border-white/[0.06] pt-4 sm:grid-cols-2 font-mono text-xs tabular-nums">
                <div>
                  <div className="text-[11px] text-[#8E8E98]">Decoder Latency vs. Deadline</div>
                  <div className="mt-1 text-white">
                    Speculative:{' '}
                    <span className="text-emerald-400">{qecMetrics.speculativeNetLatencyNs} ns</span>
                  </div>
                  <div className="text-[#8E8E98]">
                    MWPM:{' '}
                    <span className={qecMetrics.backlogDiverging ? 'text-rose-400' : 'text-white'}>
                      {qecMetrics.standardDecoderLatencyNs} ns
                    </span>{' '}
                    / {qecMetrics.cycleDeadlineNs} ns
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#8E8E98]">Magic-State T-Factory</div>
                  <div className="mt-1 text-white">
                    Buffer Ready: {qecMetrics.magicStateBufferPct}%
                  </div>
                  <div className="text-emerald-400">
                    -{qecMetrics.tGateStallEliminatedPct}% teleportation stalls
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 sm:p-5 lg:col-span-6">
              <div>
                <h2 className="font-display text-sm sm:text-base font-semibold text-white">
                  Live A/B Benchmark Arena
                </h2>
                <p className="mt-0.5 text-xs text-[#8E8E98]">
                  Un-gated baseline vs. WorkBench 500x on active {abBenchmark.regime} coupling workload.
                </p>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[420px] text-left font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                      <th className="py-2 font-medium">Metric</th>
                      <th className="py-2 text-right font-medium">Baseline</th>
                      <th className="py-2 text-right font-medium text-[#FF5516]">WorkBench</th>
                      <th className="py-2 text-right font-medium">Delta</th>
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

              <p className="mt-4 border-t border-white/[0.06] pt-3 text-xs text-[#8E8E98]">
                Gating eliminates redundant host-device dispatches; physical fidelity remains bounded
                by hardware T1/T2 and p &lt; p_th.
              </p>
            </section>
          </div>

          {/* Compact Neural & Resource Summary Strip */}
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-4 font-mono text-[11px] tabular-nums md:grid-cols-5">
            <div>
              <div className="text-[#8E8E98]">SimSelect</div>
              <div className="mt-0.5 text-white">{inlineNeural.simSelect.recommendedLabel}</div>
            </div>
            <div>
              <div className="text-[#8E8E98]">qsim Fusion</div>
              <div className="mt-0.5 text-[#FF5516]">
                -{inlineNeural.qsimFusion.compressionPct}% · {inlineNeural.qsimFusion.avxWgslSpeedupX}×
              </div>
            </div>
            <div>
              <div className="text-[#8E8E98]">QuantumMemory</div>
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
            traceSteps={blochTrace}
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
          onChangeQasm(qasm);
          setDialect('openqasm3');
        }}
      />
    </div>
  );
};
