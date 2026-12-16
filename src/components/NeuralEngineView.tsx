import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Atom,
  BrainCircuit,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  FlaskConical,
  Gauge,
  Layers,
  Lock,
  Loader2,
  Network,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  ConnectedQpuNode,
  GateEnvelope,
  ModalityKind,
  QuantumSolverResult,
  SealedWindowHeader,
  TileFrame4D,
  WgpuAdapterDiagnostics,
} from '../types/workbench';
import {
  OpenFermionMoleculeId,
  OpenFermionTransformId,
  SimMethodId,
  ZkVerificationResult,
  runFullNeuroQuantumAnalysis,
  verifyZkGatingReceipt,
} from '../engine/neuralQuantumEngine';
import {
  DawnCapabilityReport,
  FreeWillLearnerState,
  KernelBenchmarkResult,
  KernelPrecisionMode,
  generateKernelSource,
  getKernelAbiLayout,
  probeDawnAndWebGpuCapabilities,
  runFreeWillKernelBenchmark,
} from '../engine/freeWillAndGpuEngine';
import { evaluateLeanVerificationSuite } from '../engine/leanSpecs';
import {
  Q15TensorContractionPassResult,
  runQ15TensorContractionPass,
} from '../engine/q15TensorContractionGpu';
import { ivlExpQ15 } from '../engine/formalMath';
import { JepaConfig, JepaWorldModelState } from '../engine/jepaEngine';
import { JepaWorldModelSection } from './JepaWorldModelSection';
import {
  AgentJepaFabricState,
  UniversalDomainId,
} from '../engine/agentJepaFabric';
import { AgentJepaCommandCenter } from './AgentJepaCommandCenter';
import { OpenAiMathJepaPanel } from './OpenAiMathJepaPanel';
import { SimRouterPanel } from './neural/SimRouterPanel';
import type { OpenAiMathCorpusState } from '../store/simulationStore';
import { KernelTestsPanel } from './neural/KernelTestsPanel';
import { onNeuralWorkspaceRequest, takePendingNeuralWorkspace } from '../lib/neuralWorkspaceBus.ts';
import {
  Button,
  CodeBlock,
  Disclosure,
  EmptyState,
  InlineNotice,
  Panel,
  PanelHeader,
  Segmented,
  SliderField,
  Stat,
  StatRow,
  StatusPill,
  Tone,
  toneText,
} from './neural/NeuralUi';
import {
  StudioPanelExpandButton,
  StudioQirTelemetryModal,
} from './StudioQirTelemetryModal';

interface NeuralEngineViewProps {
  /** Opens the Kernels of Truth hub. */
  onOpenKernels?: () => void;
  qasmSource: string;
  solverResult: QuantumSolverResult;
  envelope: GateEnvelope;
  tiles: TileFrame4D[];
  weightsQ15: number[];
  sealedWindows?: SealedWindowHeader[];
  fleetNodes?: ConnectedQpuNode[];
  driftIntensity: number;
  crosstalkActive: boolean;
  modality: ModalityKind;
  backendId: string;
  wgpuDiagnostics: WgpuAdapterDiagnostics | null;
  freeWillState: FreeWillLearnerState;
  jepaConfig: JepaConfig;
  jepaState: JepaWorldModelState;
  agentJepaFabric: AgentJepaFabricState;
  openAiMathCorpus: OpenAiMathCorpusState;
  onIngestOpenAiMath: React.ComponentProps<typeof OpenAiMathJepaPanel>['onIngestBatch'];
  onUpdateJepaConfig: (patch: Partial<JepaConfig>) => void;
  onStepJepaRollout: () => void;
  onInjectJepaPerturbation: () => void;
  onResetJepaEncoders: () => void;
  onInjectFreeWillAnomaly: () => void;
  onToggleFreeWillAutoAdapt: () => void;
  onResetFreeWillHabit: () => void;
  onRunAgentJepaFlywheel: (steps?: number) => void;
  onSelectUniversalDomain: (domainId: UniversalDomainId) => void;
  onImportCustomTrajectory: (rawText: string) => void;
  onDispatchJepaShardWindow: () => Promise<void>;
  onVerifyFabricReceiptReplay: () => void;
  onResetAgentJepaGenesis: () => void;
  onApplyAgentProposedEnvelope: () => void;
  onLoadQasmToComposer: (qasm: string, openBloch?: boolean) => void;
  onOpenCompiler: () => void;
  onRunStressAudit: () => void;
  onOpenFormalAudit?: () => void;
}

type NeuralWorkspaceTab = 'train' | 'world_model' | 'kernels' | 'guardrails' | 'simulate';

const WORKSPACE_TABS: Array<{ id: NeuralWorkspaceTab; label: string; blurb: string; icon: React.ReactNode }> = [
  { id: 'train', label: 'Train', blurb: 'Teach a local agent and promote it only when it wins', icon: <BrainCircuit className="h-3.5 w-3.5" /> },
  { id: 'world_model', label: 'World model', blurb: 'Predict quantum state in latent space', icon: <Layers className="h-3.5 w-3.5" /> },
  { id: 'kernels', label: 'GPU kernels', blurb: 'Stream compaction and GPU kernel benchmarks', icon: <Cpu className="h-3.5 w-3.5" /> },
  { id: 'guardrails', label: 'Guardrails', blurb: 'Robustness bounds, SHA-256 attestations and noise checks', icon: <ShieldCheck className="h-3.5 w-3.5" /> },
  { id: 'simulate', label: 'Simulate', blurb: 'Route circuits in-browser, load reference Hamiltonians, estimate fault tolerance', icon: <Atom className="h-3.5 w-3.5" /> },
];

// Remember the last workspace for the session so returning to the page lands where you left off.
let lastWorkspace: NeuralWorkspaceTab = 'train';

const MOLECULES: OpenFermionMoleculeId[] = ['H2', 'LiH', 'BeH2', 'Hubbard-2x2'];
const TRANSFORMS: Array<{ id: OpenFermionTransformId; label: string }> = [
  { id: 'jordan_wigner', label: 'Jordan-Wigner' },
  { id: 'bravyi_kitaev', label: 'Bravyi-Kitaev' },
  { id: 'parity', label: 'Parity (-2Q)' },
];

const KERNEL_MODES: Array<{ id: KernelPrecisionMode; label: string }> = [
  { id: 'dp4a_i8x4', label: 'DP4a (i8×4)' },
  { id: 'subgroup_matrix_f16', label: 'Subgroup Matrix (f16)' },
  { id: 'jepa_latent_q15', label: 'JEPA Latent (Q15)' },
  { id: 'lut2_q15', label: '2-Bit LUT (Q15)' },
  { id: 'tensor_contraction_q15', label: 'Tensor contraction (Q15)' },
];

export const NeuralEngineView: React.FC<NeuralEngineViewProps> = ({
  onOpenKernels,
  qasmSource,
  solverResult,
  envelope,
  tiles,
  weightsQ15,
  sealedWindows = [],
  fleetNodes = [],
  driftIntensity,
  crosstalkActive,
  modality,
  backendId,
  wgpuDiagnostics,
  freeWillState,
  jepaConfig,
  jepaState,
  agentJepaFabric,
  openAiMathCorpus,
  onIngestOpenAiMath,
  onUpdateJepaConfig,
  onStepJepaRollout,
  onInjectJepaPerturbation,
  onResetJepaEncoders,
  onInjectFreeWillAnomaly,
  onToggleFreeWillAutoAdapt,
  onResetFreeWillHabit,
  onRunAgentJepaFlywheel,
  onSelectUniversalDomain,
  onImportCustomTrajectory,
  onDispatchJepaShardWindow,
  onVerifyFabricReceiptReplay,
  onResetAgentJepaGenesis,
  onApplyAgentProposedEnvelope,
  onLoadQasmToComposer,
  onOpenCompiler,
  onRunStressAudit,
  onOpenFormalAudit,
}) => {
  const [activeWorkspace, setActiveWorkspaceState] = useState<NeuralWorkspaceTab>(() => {
    const requested = takePendingNeuralWorkspace();
    if (requested) lastWorkspace = requested;
    return lastWorkspace;
  });
  useEffect(
    () =>
      onNeuralWorkspaceRequest((tab) => {
        lastWorkspace = tab;
        setActiveWorkspaceState(tab);
      }),
    [],
  );
  const [qirModalOpen, setQirModalOpen] = useState(false);
  const setActiveWorkspace = (tab: NeuralWorkspaceTab) => {
    lastWorkspace = tab;
    setActiveWorkspaceState(tab);
  };
  const [targetQubitsOverride, setTargetQubitsOverride] = useState<number | null>(null);
  const [simMethodOverride, setSimMethodOverride] = useState<SimMethodId | null>(null);
  const [epsilonRadius, setEpsilonRadius] = useState<number>(0.04);
  const [bondCapChi, setBondCapChi] = useState<number>(32);
  const [speculativeK, setSpeculativeK] = useState<2 | 4 | 8 | 16>(4);
  const [qsimMaxFuseSize, setQsimMaxFuseSize] = useState<2 | 3 | 4>(3);
  const [qualtranDistance, setQualtranDistance] = useState<number>(11);
  const [openFermionMolecule, setOpenFermionMolecule] = useState<OpenFermionMoleculeId>('H2');
  const [openFermionTransform, setOpenFermionTransform] = useState<OpenFermionTransformId>('jordan_wigner');

  const [kernelMode, setKernelMode] = useState<KernelPrecisionMode>('dp4a_i8x4');
  const [dawnCaps, setDawnCaps] = useState<DawnCapabilityReport | null>(null);
  const [kernelBenchmark, setKernelBenchmark] = useState<KernelBenchmarkResult | null>(null);
  const [kernelBusy, setKernelBusy] = useState(false);
  const [tensorContractResult, setTensorContractResult] = useState<Q15TensorContractionPassResult | null>(null);
  const [tensorContractBusy, setTensorContractBusy] = useState(false);
  const [copiedWgsl, setCopiedWgsl] = useState(false);
  const [loadedMoleculeTag, setLoadedMoleculeTag] = useState<string | null>(null);
  const [zkVerification, setZkVerification] = useState<{
    receiptId: string;
    result: ZkVerificationResult;
  } | null>(null);

  const kernelLabRef = useRef<HTMLElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const loadTimerRef = useRef<number | null>(null);
  const latestTilesRef = useRef(tiles);
  const latestWeightsRef = useRef(weightsQ15);
  const latestEnvelopeRef = useRef(envelope);
  latestTilesRef.current = tiles;
  latestWeightsRef.current = weightsQ15;
  latestEnvelopeRef.current = envelope;

  useEffect(() => {
    let active = true;
    void probeDawnAndWebGpuCapabilities().then((caps) => {
      if (active) setDawnCaps(caps);
    });
    return () => {
      active = false;
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (loadTimerRef.current !== null) window.clearTimeout(loadTimerRef.current);
    };
  }, []);

  // Keep kernel benchmark synchronized with live kernel mode, envelope, tile count, and Free-Will ticks
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void runFreeWillKernelBenchmark(
        latestTilesRef.current,
        latestWeightsRef.current,
        latestEnvelopeRef.current,
        kernelMode,
      ).then((res) => {
        if (active) setKernelBenchmark(res);
      });
    }, 60);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [kernelMode, envelope.envelopeHash, tiles.length, freeWillState.tick, freeWillState.lastTickEmitted]);

  const effectiveQubitWidth = targetQubitsOverride ?? solverResult.numQubits;
  const kernelWgslCode = useMemo(() => generateKernelSource(kernelMode), [kernelMode]);
  const kernelAbi = useMemo(() => getKernelAbiLayout(kernelMode), [kernelMode]);

  const handleRunKernelPass = async (overrideMode?: KernelPrecisionMode) => {
    const modeToRun = overrideMode ?? kernelMode;
    setKernelBusy(true);
    try {
      const res = await runFreeWillKernelBenchmark(tiles, weightsQ15, envelope, modeToRun);
      setKernelBenchmark(res);
    } finally {
      setKernelBusy(false);
    }
  };

  const handleRunTensorContractionPass = async () => {
    setTensorContractBusy(true);
    try {
      const res = await runQ15TensorContractionPass({
        tiles,
        weightsQ15,
        envelope,
        numQubits: effectiveQubitWidth,
        bondCapChi,
        gateCount: solverResult.gateCount,
      });
      setTensorContractResult(res);
    } finally {
      setTensorContractBusy(false);
    }
  };

  const analysis = useMemo(
    () =>
      runFullNeuroQuantumAnalysis({
        qasmSource,
        solverResult,
        envelope,
        tiles,
        weightsQ15,
        driftIntensity,
        crosstalkActive,
        modality,
        wgpuDiagnostics,
        targetQubitsOverride: effectiveQubitWidth,
        epsilonRadius,
        bondCapChi,
        speculativeK,
        backendId,
        qsimMaxFuseSize,
        qualtranDistance,
        openFermionMolecule,
        openFermionTransform,
        fleetNodes,
        simMethodOverride,
      }),
    [
      qasmSource,
      solverResult,
      envelope,
      tiles,
      weightsQ15,
      driftIntensity,
      crosstalkActive,
      modality,
      wgpuDiagnostics,
      effectiveQubitWidth,
      epsilonRadius,
      bondCapChi,
      speculativeK,
      backendId,
      qsimMaxFuseSize,
      qualtranDistance,
      openFermionMolecule,
      openFermionTransform,
      fleetNodes,
      simMethodOverride,
    ],
  );

  // Unified live Lean 4 runtime proof verification (same engine as Audit tab)
  const leanSuite = useMemo(() => {
    const decayLo = Math.max(0.005, driftIntensity * 0.25);
    const decayHi = decayLo + Math.max(0.01, epsilonRadius);
    const bsdInterval = ivlExpQ15(-decayHi, -decayLo);
    return evaluateLeanVerificationSuite({
      envelope,
      tiles,
      weightsQ15,
      sealedWindows,
      depth: solverResult.depth,
      gateCount: solverResult.gateCount,
      bsdInterval,
    });
  }, [envelope, tiles, weightsQ15, sealedWindows, solverResult.depth, solverResult.gateCount, driftIntensity, epsilonRadius]);

  const activeZkCheck =
    zkVerification && zkVerification.receiptId === analysis.zkReceipt.receiptId
      ? zkVerification.result
      : null;

  const handleVerifyZk = () => {
    const result = verifyZkGatingReceipt(analysis.zkReceipt, envelope, weightsQ15);
    setZkVerification({ receiptId: analysis.zkReceipt.receiptId, result });
  };

  const handleLoadOpenFermion = () => {
    onLoadQasmToComposer(analysis.openFermion.trotterQasm, false);
    const tag = `${analysis.openFermion.molecule} (${analysis.openFermion.qubitsRequired}Q)`;
    setLoadedMoleculeTag(tag);
    if (loadTimerRef.current !== null) window.clearTimeout(loadTimerRef.current);
    loadTimerRef.current = window.setTimeout(() => setLoadedMoleculeTag(null), 2200);
  };

  const proofsTone: Tone = leanSuite.allPassed ? 'positive' : 'warning';
  const openProofs = onOpenFormalAudit ?? onRunStressAudit;
  const recommendedSim = analysis.simSelect.methodScores.find((m) => m.id === analysis.simSelect.recommendedMethod);
  const syncedFleet = fleetNodes.filter((n) => n.status === 'synced').length;
  const activeTabMeta = WORKSPACE_TABS.find((t) => t.id === activeWorkspace) ?? WORKSPACE_TABS[0];

  const handleCopyWgsl = () => {
    navigator.clipboard?.writeText(kernelWgslCode).catch(() => {});
    setCopiedWgsl(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedWgsl(false), 1400);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const idx = WORKSPACE_TABS.findIndex((t) => t.id === activeWorkspace);
    const next = (idx + (e.key === 'ArrowRight' ? 1 : -1) + WORKSPACE_TABS.length) % WORKSPACE_TABS.length;
    setActiveWorkspace(WORKSPACE_TABS[next].id);
    const el = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next];
    el?.focus();
  };

  /* Health chips: one glance at the whole engine; each jumps to where you can act on it. */
  const healthChips: Array<{ label: string; value: string; tone: Tone; onClick: () => void; title: string }> = [
    {
      label: 'Kernel',
      value: kernelBenchmark ? `${kernelBenchmark.dispatchLatencyUs} µs · ${kernelBenchmark.throughputMultiplier}×` : 'Probing…',
      tone: 'neutral',
      onClick: () => setActiveWorkspace('kernels'),
      title: kernelBenchmark ? `${kernelBenchmark.entryPoint} on ${kernelBenchmark.executionPath === 'webgpu_hardware' ? 'WebGPU' : 'SIMD128'}` : 'Probing GPU adapter',
    },
    {
      label: 'Bus saved',
      value: `${freeWillState.bandwidthSavedPct}%`,
      tone: 'positive',
      onClick: () => setActiveWorkspace('kernels'),
      title: `${freeWillState.lastTickSuppressed} dropped · ${freeWillState.lastTickEmitted} spikes`,
    },
    {
      label: 'Latent match',
      value: `${jepaState.latentCosinePct}%`,
      tone: jepaState.latentCosinePct >= 90 ? 'positive' : 'warning',
      onClick: () => setActiveWorkspace('world_model'),
      title: `Energy ${jepaState.latentEnergyQ15} Q15 · ${jepaState.torchLeanLatentBoundPct}% bounded`,
    },
    {
      label: 'Proofs',
      value: `${leanSuite.passedCount}/${leanSuite.totalCount}`,
      tone: proofsTone,
      onClick: openProofs,
      title: `${leanSuite.ciProvedCount} proved in CI by lake build; ${leanSuite.passedCount}/${leanSuite.totalCount} live checks pass · ${leanSuite.sorryAxCount} sorryAx · ${analysis.eval4d.divergentTileCount}/${analysis.eval4d.scannedTileCount} divergent · ${analysis.eval4d.decoderLatencyNs} ns. Opens the proof verifier.`,
    },
  ];

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* ================================================================= */}
      {/* Header: what this is, health at a glance, and where to go          */}
      {/* ================================================================= */}
      <section className="wb-studio-panel rounded-xl border border-white/[0.08] bg-[#161820]/94">
        <div className="flex flex-col gap-2.5 sm:gap-3 px-3.5 pt-3 pb-2.5 sm:px-4 sm:pt-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h1 className="font-display text-base font-semibold tracking-tight text-white">Neural Engine</h1>
              <span className="font-mono text-[11px] tabular-nums text-[#7E8494]">
                {solverResult.numQubits}Q · {solverResult.gateCount} gates · eps {envelope.epsQ15}
              </span>
            </div>
            <p className="mt-0.5 line-clamp-2 sm:line-clamp-none text-[12px] text-[#9499A8]">
              Train small on-device models that predict your quantum system, then verify they stay inside proven Q15 bounds.
            </p>
          </div>

          <div className="no-scrollbar flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0">
            {healthChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={chip.onClick}
                title={chip.title}
                className="group inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111319] px-2.5 py-1.5 sm:py-1 text-left whitespace-nowrap transition-colors hover:border-[#ff4d00]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff4d00]/70"
              >
                <span className="text-[11px] text-[#7E8494] group-hover:text-[#B8BCC8]">{chip.label}</span>
                <span className={`font-mono text-[11.5px] font-semibold tabular-nums ${toneText(chip.tone)}`}>{chip.value}</span>
              </button>
            ))}
            <StudioPanelExpandButton compact onClick={() => setQirModalOpen(true)} />
            <Button size="sm" variant="primary" onClick={onOpenCompiler} className="ml-0.5 shrink-0">
              Composer
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <div className="flex items-end justify-between gap-2 border-t border-white/[0.06] px-2.5 sm:px-4">
          <div
            role="tablist"
            aria-label="Neural Engine workspaces"
            onKeyDown={handleTabKeyDown}
            className="no-scrollbar -mb-px flex flex-nowrap sm:flex-wrap items-center overflow-x-auto"
          >
            {WORKSPACE_TABS.map((tab) => {
              const active = activeWorkspace === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`neural-tab-${tab.id}`}
                  aria-selected={active}
                  aria-controls="neural-tabpanel"
                  tabIndex={active ? 0 : -1}
                  onClick={() => setActiveWorkspace(tab.id)}
                  title={tab.blurb}
                  className={`inline-flex min-h-[40px] sm:min-h-0 shrink-0 items-center gap-1.5 border-b-2 px-2.5 sm:px-3 py-2 text-[12px] sm:text-[12.5px] font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ff4d00]/70 ${
                    active
                      ? 'border-[#ff4d00] text-white'
                      : 'border-transparent text-[#8E94A4] hover:border-[#ff4d00]/50 hover:text-white'
                  }`}
                >
                  <span className={active ? 'text-[#ff4d00]' : 'text-[#6E7382]'}>{tab.icon}</span>
                  {tab.label}
                </button>
              );
            })}
          </div>
          <span className="hidden pb-2 text-[11.5px] text-[#7E8494] md:block">{activeTabMeta.blurb}</span>
        </div>
      </section>

      <div role="tabpanel" id="neural-tabpanel" aria-labelledby={`neural-tab-${activeWorkspace}`}>
        {/* ================================================================= */}
        {/* TRAIN                                                             */}
        {/* ================================================================= */}
        {activeWorkspace === 'train' && (
          <AgentJepaCommandCenter
            fabric={agentJepaFabric}
            envelope={envelope}
            onRunFlywheelRound={onRunAgentJepaFlywheel}
            onSelectDomain={onSelectUniversalDomain}
            onImportCustomTrajectory={onImportCustomTrajectory}
            onDispatchShardApi={onDispatchJepaShardWindow}
            onVerifyReceiptReplay={onVerifyFabricReceiptReplay}
            onResetGenesis={onResetAgentJepaGenesis}
            onApplyAgentEnvelope={onApplyAgentProposedEnvelope}
          />
        )}
        {activeWorkspace === 'train' && agentJepaFabric.domainId === 'openai_math_lean' && (
          <div className="mt-5">
            <OpenAiMathJepaPanel corpus={openAiMathCorpus} fabric={agentJepaFabric} onIngestBatch={onIngestOpenAiMath} />
          </div>
        )}

        {/* ================================================================= */}
        {/* WORLD MODEL                                                       */}
        {/* ================================================================= */}
        {activeWorkspace === 'world_model' && (
          <JepaWorldModelSection
            jepaConfig={jepaConfig}
            jepaState={jepaState}
            envelope={envelope}
            onUpdateConfig={onUpdateJepaConfig}
            onStepRollout={onStepJepaRollout}
            onInjectPerturbation={onInjectJepaPerturbation}
            onResetEncoders={onResetJepaEncoders}
            onSelectJepaKernel={() => {
              setActiveWorkspace('kernels');
              setKernelMode('jepa_latent_q15');
              void handleRunKernelPass('jepa_latent_q15');
              window.setTimeout(() => kernelLabRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
            }}
          />
        )}

        {/* ================================================================= */}
        {/* KERNELS                                                           */}
        {/* ================================================================= */}
        {activeWorkspace === 'kernels' && (
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
            {/* Free-Will stream compaction */}
            <Panel>
              <PanelHeader
                icon={<Zap className="h-4 w-4" />}
                title="Stream compaction"
                description={`Predictable states are dropped at the register (0 bytes). Only surprises beyond ±${envelope.epsQ15} Q15 are sent as 12-byte spikes and learned from.`}
              />

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button variant="primary" icon={<Sparkles className="h-3.5 w-3.5" />} onClick={onInjectFreeWillAnomaly}>
                  Inject anomaly
                </Button>
                <Button
                  onClick={onToggleFreeWillAutoAdapt}
                  aria-pressed={freeWillState.autoAdapt}
                  icon={
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 rounded-full ${freeWillState.autoAdapt ? 'bg-emerald-400' : 'bg-[#6E7382]'}`}
                    />
                  }
                >
                  Online learning {freeWillState.autoAdapt ? 'on' : 'paused'}
                </Button>
                <Button
                  variant="ghost"
                  icon={<RotateCcw className="h-3.5 w-3.5" />}
                  onClick={onResetFreeWillHabit}
                  title="Reset Fisher habit baseline"
                  aria-label="Reset Fisher habit baseline"
                >
                  Reset baseline
                </Button>
              </div>

              <div className="mt-5">
                <StatRow>
                  <Stat
                    label="Dropped (known)"
                    value={freeWillState.lastTickSuppressed}
                    hint={`${freeWillState.suppressedKnownTotal.toLocaleString()} total`}
                    tone="positive"
                  />
                  <Stat label="Spikes sent" value={freeWillState.lastTickEmitted} hint="12 B each" />
                  <Stat label="Bus saved" value={`${freeWillState.bandwidthSavedPct}%`} hint="vs 64 B dense" tone="positive" />
                  <Stat
                    label="Habit learned"
                    value={`${freeWillState.habitConvergenceScore}%`}
                    hint={`w ${weightsQ15.slice(0, 3).join(', ')}`}
                  />
                </StatRow>
              </div>

              <div className="mt-5">
                <div className="flex items-center justify-between text-[12px] text-[#8E94A4]">
                  <span>Latest surprises</span>
                  <span className="font-mono tabular-nums">mean Δ {freeWillState.lastMeanSurpriseQ15} Q15</span>
                </div>
                {freeWillState.recentSpikes.length === 0 ? (
                  <div className="mt-2">
                    <EmptyState
                      compact
                      icon={<CheckCircle2 className="h-5 w-5 text-emerald-400" />}
                      title="Nothing surprising right now"
                      body="Every state matched the prediction and was dropped. Inject an anomaly to watch the compactor react."
                    />
                  </div>
                ) : (
                  <SpikeList spikes={freeWillState.recentSpikes} />
                )}
              </div>
            </Panel>

            {/* GPU kernel lab */}
            <Panel innerRef={kernelLabRef}>
              <PanelHeader
                icon={<Cpu className="h-4 w-4" />}
                title="GPU kernel lab"
                description="Run the compaction kernel in a precision mode and check its output digest and memory layout match the Rust side."
              />

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Segmented
                  ariaLabel="Kernel precision mode"
                  mono
                  size="sm"
                  value={kernelMode}
                  onChange={(id) => {
                    setKernelMode(id);
                    void handleRunKernelPass(id);
                  }}
                  options={KERNEL_MODES.map((m) => ({ value: m.id, label: m.label }))}
                />
                <Button variant="primary" icon={<Play className="h-3.5 w-3.5" />} busy={kernelBusy} onClick={() => void handleRunKernelPass()}>
                  {kernelBusy ? 'Running…' : 'Run kernel'}
                </Button>
              </div>

              <div className="mt-5">
                {kernelBenchmark ? (
                  <StatRow>
                    <Stat
                      label="Runs on"
                      value={kernelBenchmark.executionPath === 'webgpu_hardware' ? 'WebGPU' : 'SIMD128'}
                      hint={kernelBenchmark.executionPath === 'webgpu_hardware' ? 'native GPU' : 'CPU parity path'}
                      tone="positive"
                    />
                    <Stat
                      label="Dispatch"
                      value={`${kernelBenchmark.dispatchLatencyUs} µs`}
                      hint={`est. GPU ${kernelBenchmark.gpuTimestampNs} ns`}
                    />
                    <Stat
                      label="Speed-up"
                      value={`${kernelBenchmark.throughputMultiplier}×`}
                      hint={`${kernelBenchmark.compactedSpikes}/${kernelBenchmark.suppressedTiles + kernelBenchmark.compactedSpikes} kept`}
                    />
                    <Stat label="Output digest" value={kernelBenchmark.verifiedDigestHex} hint={kernelBenchmark.entryPoint} />
                  </StatRow>
                ) : (
                  <div className="flex items-center gap-2 rounded-lg border border-dashed border-white/[0.1] px-4 py-6 text-[13px] text-[#9499A8]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Probing the GPU adapter and running the first pass…
                  </div>
                )}
              </div>

              <div className="mt-4">
                <Disclosure
                  title="WGSL source & Rust ABI"
                  summary={`${kernelAbi.structName} · ${kernelAbi.strideBytes} B`}
                >
                  <div className="mb-2 flex justify-end">
                    <Button
                      size="sm"
                      icon={copiedWgsl ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      onClick={handleCopyWgsl}
                    >
                      {copiedWgsl ? 'Copied' : 'Copy WGSL'}
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 2xl:grid-cols-12">
                    <CodeBlock className="2xl:col-span-7">{kernelWgslCode}</CodeBlock>
                    <div className="rounded-lg border border-white/[0.07] bg-[#111319] p-3 font-mono text-[11px] tabular-nums 2xl:col-span-5">
                      <div className="mb-2 text-[#8C919F]">
                        #[repr(C)] {kernelAbi.structName} ({kernelAbi.strideBytes}B)
                      </div>
                      <div className="space-y-1.5">
                        {kernelAbi.fields.map((f) => (
                          <div
                            key={f.field}
                            className="flex items-center justify-between gap-2 border-b border-white/[0.05] pb-1 last:border-b-0 last:pb-0"
                          >
                            <span className="truncate text-white" title={`${f.field} (${f.rustType})`}>
                              +{f.offsetBytes}B {f.field}
                            </span>
                            <span className="shrink-0 text-[#9499A8]">{f.wgslType}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </Disclosure>
                {dawnCaps && (
                  <Disclosure title="Adapter & compiler passes" summary={dawnCaps.adapterVendor}>
                    <div className="divide-y divide-white/[0.06] font-mono text-[11px]">
                      {dawnCaps.tintIrPasses.map((p) => (
                        <div key={p.passName} className="flex items-start justify-between gap-3 py-1.5" title={p.detail}>
                          <span className="min-w-0 truncate text-[#D4D6DF]">{p.passName.replace('tint::ir::', '')}</span>
                          <span
                            className={
                              p.status === 'native' || p.status === 'verified' ? 'shrink-0 text-emerald-400' : 'shrink-0 text-amber-400'
                            }
                          >
                            {p.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </Disclosure>
                )}
              </div>
            </Panel>

            {/* Tiled Q15 tensor contraction */}
            <Panel>
              <PanelHeader
                icon={<Layers className="h-4 w-4" />}
                title="Tensor contraction pass"
                description={`Contracts bond tensors built from the live tiles (χ ≤ ${bondCapChi}) with an 8×8 shared-memory WGSL shader, skipping gate-pruned multiplies, and checks the result bit for bit against the CPU.`}
              />

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  icon={<Play className="h-3.5 w-3.5" />}
                  busy={tensorContractBusy}
                  onClick={() => void handleRunTensorContractionPass()}
                >
                  Run contraction
                </Button>
                <Button
                  icon={<ArrowRight className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setKernelMode('tensor_contraction_q15');
                    void handleRunKernelPass('tensor_contraction_q15');
                    window.requestAnimationFrame(() => {
                      kernelLabRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    });
                  }}
                >
                  Inspect shader
                </Button>
              </div>

              <div className="mt-4">
                {tensorContractResult ? (
                  <StatRow cols={2}>
                    <Stat
                      label="Shape"
                      value={`${tensorContractResult.rows}×${tensorContractResult.innerK} · ${tensorContractResult.innerK}×${tensorContractResult.cols}`}
                      hint={`${tensorContractResult.workgroupsX}×${tensorContractResult.workgroupsY} workgroups · ${tensorContractResult.sharedMemBytesPerWg} B shared`}
                    />
                    <Stat
                      label="Multiplies skipped"
                      value={`${tensorContractResult.skipSavingsPct}% (${tensorContractResult.speedupX}×)`}
                      hint={`${tensorContractResult.executedMacs.toLocaleString()} of ${tensorContractResult.totalMacs.toLocaleString()} run`}
                    />
                    <Stat
                      label="Dispatch"
                      value={`${tensorContractResult.dispatchLatencyUs} µs`}
                      tone={tensorContractResult.parityDriftQ15 === 0 ? 'positive' : 'warning'}
                      hint={`${
                        tensorContractResult.executionPath === 'webgpu_hardware'
                          ? tensorContractResult.pipelineCacheHit
                            ? 'WebGPU (cached pipeline)'
                            : 'WebGPU'
                          : 'CPU fallback'
                      } · drift ${tensorContractResult.parityDriftQ15} Q15`}
                    />
                    <Stat
                      label="Digest"
                      value={tensorContractResult.digestHex}
                      hint={`${tensorContractResult.clampedCount} Q15 saturations`}
                    />
                  </StatRow>
                ) : (
                  <p className="text-[12px] text-[#8E94A4]">
                    Not run yet. On a browser without WebGPU it runs the same arithmetic on the CPU and says so.
                  </p>
                )}
              </div>
            </Panel>
          </div>
        )}

        {/* ================================================================= */}
        {/* GUARDRAILS                                                        */}
        {/* ================================================================= */}
        {activeWorkspace === 'guardrails' && (
          <div className="space-y-5">
            <KernelTestsPanel onOpenHub={onOpenKernels} />
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#181A21]/92 px-5 py-3.5">
              <div className="flex items-center gap-3">
                {leanSuite.allPassed && analysis.torchLean.soundnessCertified ? (
                  <ShieldCheck className="h-5 w-5 text-emerald-400" />
                ) : (
                  <ShieldAlert className="h-5 w-5 text-amber-400" />
                )}
                <div>
                  <div className="text-sm font-semibold text-white">
                    {leanSuite.allPassed && analysis.torchLean.soundnessCertified
                      ? 'All guardrails hold'
                      : 'Running on the bounded fallback'}
                  </div>
                  <div className="font-mono text-[11.5px] tabular-nums text-[#9499A8]">
                    {leanSuite.ciProvedCount} proved in CI · {leanSuite.passedCount}/{leanSuite.totalCount} live checks · {leanSuite.sorryAxCount} sorryAx ·{' '}
                    {analysis.torchLean.soundnessCertified ? 'Q15 overflow-free' : 'margin tight, resync armed'}
                  </div>
                </div>
              </div>
              <Button onClick={openProofs}>
                Open proof verifier
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>

            <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
              {/* TorchLean robustness */}
              <Panel>
                <PanelHeader
                  icon={<Gauge className="h-4 w-4" />}
                  title="Robustness bounds"
                  description="How far can inputs be nudged before the model's answer could change? Widen ε to stress it."
                  actions={
                    <StatusPill tone={analysis.torchLean.soundnessCertified ? 'positive' : 'warning'}>
                      {analysis.torchLean.soundnessCertified ? 'Certified' : 'Tight margin'}
                    </StatusPill>
                  }
                />
                <div className="mt-4">
                  <SliderField
                    label="Perturbation radius ε"
                    valueLabel={`ε = ${epsilonRadius.toFixed(2)}`}
                    min={0.01}
                    max={0.2}
                    step={0.01}
                    value={epsilonRadius}
                    onChange={setEpsilonRadius}
                    ariaLabel="TorchLean perturbation epsilon radius"
                  />
                </div>
                <div className="mt-5">
                  <StatRow>
                    <Stat
                      label="IBP margin"
                      value={`${analysis.torchLean.ibpLowerMarginQ15}…${analysis.torchLean.ibpUpperMarginQ15}`}
                      hint="Q15 lower…upper"
                    />
                    <Stat label="CROWN tightness" value={`${analysis.torchLean.crownTightnessPct}%`} />
                    <Stat
                      label={`Worst tile #${analysis.eval4d.tileId}`}
                      value={analysis.eval4d.combinedQ15}
                      hint={`steps ${analysis.eval4d.stepsInSlab}/${envelope.maxResyncTicks}`}
                      tone={analysis.eval4d.needsExactOrResync ? 'warning' : 'positive'}
                    />
                    <Stat
                      label="Decoder"
                      value={`${analysis.eval4d.decoderLatencyNs} ns`}
                      hint={analysis.eval4d.needsExactOrResync ? 'exact resync' : 'fast advance'}
                    />
                  </StatRow>
                </div>

                <div className="mt-5">
                  <Disclosure
                    title="Hoare-logic pre/post conditions"
                    summary={leanSuite.allPassed && analysis.torchLean.soundnessCertified ? 'certified' : 'bounded fallback'}
                  >
                    <div className="space-y-1.5 break-all font-mono text-[11px] text-[#9499A8]">
                      <div>
                        <span className="text-[#6E7382]">Pre </span>
                        {analysis.formalQhl.precondition}
                      </div>
                      <div>
                        <span className="text-[#6E7382]">Post </span>
                        {analysis.formalQhl.postcondition}
                      </div>
                    </div>
                  </Disclosure>
                  <Disclosure
                    title="Speculative decoding"
                    summary={`K=${speculativeK} · ${analysis.speculativeHitRatePct}% hits · ${analysis.qpuRoundtripHiddenMs} ms hidden`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-[12.5px] text-[#9499A8]">
                        Guess the next K results while the QPU round-trip is in flight.
                      </p>
                      <Segmented
                        ariaLabel="Speculative decoding top-K"
                        mono
                        size="sm"
                        value={speculativeK}
                        onChange={setSpeculativeK}
                        options={([2, 4, 8, 16] as const).map((k) => ({ value: k, label: `K=${k}` }))}
                      />
                    </div>
                  </Disclosure>
                </div>
              </Panel>

              {/* SHA-256 gating attestation + QuantumTwin */}
              <Panel>
                <PanelHeader
                  icon={<Lock className="h-4 w-4" />}
                  title="SHA-256 gating attestation"
                  description="A deterministic SHA-256 commitment over the live Q15 weights and safety envelope proving skipped QPU calls stayed inside bounds."
                  actions={
                    <Button size="sm" variant="primary" onClick={handleVerifyZk}>
                      {activeZkCheck ? (activeZkCheck.valid ? 'Re-verify SHA-256' : 'Retry verification') : 'Verify digest'}
                    </Button>
                  }
                />

                {activeZkCheck && (
                  <div className="mt-3">
                    <InlineNotice
                      tone={activeZkCheck.valid ? 'positive' : 'danger'}
                      icon={activeZkCheck.valid ? <CheckCircle2 className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
                    >
                      <span className="font-semibold">{activeZkCheck.valid ? 'Verified. ' : 'Rejected. '}</span>
                      {activeZkCheck.reason}
                    </InlineNotice>
                  </div>
                )}

                <div className="mt-5">
                  <StatRow>
                    <Stat
                      label="Digest"
                      value="SHA-256"
                      hint={activeZkCheck ? `${activeZkCheck.verifyMs} ms live` : `${analysis.zkReceipt.verifyMs} ms est.`}
                    />
                    <Stat label="QPU calls skipped" value={analysis.zkReceipt.skippedCalls} hint="attested" tone="positive" />
                    <Stat
                      label={`Twin · ${analysis.quantumTwin.backendId}`}
                      value={`${analysis.quantumTwin.syncHealthPct}%`}
                      hint={`T1 ${analysis.quantumTwin.t1MedianUs} µs · T2 ${analysis.quantumTwin.t2MedianUs} µs`}
                    />
                    <Stat
                      label="2-qubit error"
                      value={`${analysis.quantumTwin.mean2QErrorPct}%`}
                      hint={`bypass q[${analysis.selfHealing.bypassedQubits.join(', ')}] −${analysis.selfHealing.cnotReductionPct}% CNOT`}
                      tone="warning"
                    />
                  </StatRow>
                </div>
                <div className="mt-3 truncate font-mono text-[10.5px] text-[#6E7382]" title={`0x${analysis.zkReceipt.commitmentHex}`}>
                  commitment 0x{analysis.zkReceipt.commitmentHex}
                </div>

                <div className="mt-4">
                  <Disclosure
                    title="Noise mitigators"
                    summary={`${analysis.noiseMitigators.filter((r) => r.status !== 'critical' && r.status !== 'advisory').length}/${analysis.noiseMitigators.length} nominal`}
                  >
                    <div className="overflow-x-auto">
                      <table className="w-full text-left font-mono text-[11px] tabular-nums">
                        <thead>
                          <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                            <th className="py-1.5 pr-3 font-medium">Challenge</th>
                            <th className="py-1.5 pr-3 font-medium">Mechanism</th>
                            <th className="py-1.5 text-right font-medium">Live</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {analysis.noiseMitigators.map((row) => (
                            <tr key={row.challenge}>
                              <td className="py-2 pr-3 align-top text-white">{row.challenge}</td>
                              <td className="py-2 pr-3 align-top text-[#8E8E98]">{row.mechanism}</td>
                              <td
                                className={`py-2 text-right align-top ${
                                  row.status === 'critical'
                                    ? 'text-rose-400'
                                    : row.status === 'advisory'
                                    ? 'text-amber-400'
                                    : 'text-emerald-400'
                                }`}
                              >
                                {row.liveMetric}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Disclosure>
                </div>
              </Panel>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* SIMULATE                                                          */}
        {/* ================================================================= */}
        {activeWorkspace === 'simulate' && (
          <div className="space-y-4">
            <SimRouterPanel
              composerQasm={qasmSource}
              onLoadQasmToComposer={(qasm) => onLoadQasmToComposer(qasm, false)}
            />
            <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
              {/* SimSelect */}
              <Panel className="xl:col-span-7">
                <PanelHeader
                  step={1}
                  title="Pick a simulator"
                  description="Estimates for every strategy at any width. Click a row to pin one, or let it choose."
                />

                {recommendedSim && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-strong bg-tint p-3.5">
                    <div className="min-w-0">
                      <div className="text-[11.5px] text-[#8E94A4]">
                        {simMethodOverride === recommendedSim.id ? 'Pinned' : 'Recommended'}
                      </div>
                      <div className="text-[15px] font-semibold text-white">{recommendedSim.label}</div>
                      <div className="font-mono text-[11.5px] tabular-nums text-[#9499A8]">
                        {recommendedSim.estLatencyMs} ms · {recommendedSim.estMemoryLabel} · {recommendedSim.fidelityPct}% fidelity
                      </div>
                    </div>
                    {simMethodOverride !== null && (
                      <Button size="sm" onClick={() => setSimMethodOverride(null)}>
                        Back to auto
                      </Button>
                    )}
                  </div>
                )}

                <div className="mt-4">
                  <SliderField
                    label="Circuit width"
                    valueLabel={`${effectiveQubitWidth} qubits ${targetQubitsOverride !== null ? '(what-if)' : '(from circuit)'}`}
                    hint="Drag to see when exact simulation stops fitting in memory."
                    min={2}
                    max={72}
                    step={1}
                    value={Math.max(2, Math.min(72, effectiveQubitWidth))}
                    onChange={setTargetQubitsOverride}
                    ariaLabel="Virtual circuit width in qubits"
                  />
                  {targetQubitsOverride !== null && (
                    <div className="mt-2">
                      <Button size="sm" variant="ghost" icon={<RotateCcw className="h-3 w-3" />} onClick={() => setTargetQubitsOverride(null)}>
                        Sync to circuit ({solverResult.numQubits} qubits)
                      </Button>
                    </div>
                  )}
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-[11.5px] text-[#8E8E98]">
                        <th className="py-2 pr-3 font-medium">Strategy</th>
                        <th className="py-2 pr-3 text-right font-medium">Latency</th>
                        <th className="py-2 pr-3 text-right font-medium">Memory</th>
                        <th className="py-2 pr-3 text-right font-medium">Fidelity</th>
                        <th className="py-2 text-right font-medium" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] font-mono">
                      {analysis.simSelect.methodScores.map((m) => {
                        const chosen = m.id === analysis.simSelect.recommendedMethod;
                        const isPinned = chosen && simMethodOverride === m.id;
                        return (
                          <tr
                            key={m.id}
                            onClick={() => {
                              if (m.feasible) setSimMethodOverride(isPinned ? null : m.id);
                            }}
                            className={`transition-colors ${
                              chosen ? 'bg-tint' : m.feasible ? 'cursor-pointer hover:bg-white/[0.03]' : 'opacity-50'
                            }`}
                          >
                            <td className="py-2.5 pr-3 pl-2 whitespace-nowrap text-white">{m.label}</td>
                            <td className="py-2.5 pr-3 text-right whitespace-nowrap text-[#D4D4DC]">
                              {m.feasible ? `${m.estLatencyMs} ms` : 'Too big'}
                            </td>
                            <td className="py-2.5 pr-3 text-right whitespace-nowrap text-[#8E8E98]">{m.estMemoryLabel}</td>
                            <td className="py-2.5 pr-3 text-right whitespace-nowrap text-[#D4D4DC]">{m.fidelityPct}%</td>
                            <td className="py-2.5 pr-2 text-right whitespace-nowrap">
                              {m.feasible ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSimMethodOverride(isPinned ? null : m.id);
                                  }}
                                  className={`rounded px-1.5 py-0.5 font-sans text-xs transition-colors hover:text-accent ${
                                    chosen ? 'font-semibold text-white' : 'text-[#8E8E98]'
                                  }`}
                                >
                                  {chosen ? (isPinned ? 'Pinned' : 'Active') : 'Use'}
                                </button>
                              ) : (
                                <span className="font-sans text-[#6E7382]">Blocked</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2.5 text-[12px] leading-relaxed text-[#8E8E98]">{analysis.simSelect.infeasibilityReason}</p>

                <div className="mt-3">
                  <Disclosure
                    title="Gate fusion (qsim)"
                    summary={`${analysis.qsimFusion.originalGateCount} → ${analysis.qsimFusion.fusedBlockCount} blocks · ${analysis.qsimFusion.avxWgslSpeedupX}×`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-[12.5px] text-[#9499A8]">Largest fused block</span>
                      <Segmented
                        ariaLabel="qsim max fuse size"
                        mono
                        size="sm"
                        value={qsimMaxFuseSize}
                        onChange={setQsimMaxFuseSize}
                        options={([2, 3, 4] as const).map((k) => ({ value: k, label: `${k} qubits` }))}
                      />
                    </div>
                    <div className="mt-4">
                      <StatRow cols={3}>
                        <Stat
                          label="Compression"
                          value={`−${analysis.qsimFusion.compressionPct}%`}
                          hint={`${analysis.qsimFusion.originalGateCount} → ${analysis.qsimFusion.fusedBlockCount} blocks`}
                        />
                        <Stat label="SIMD / WGSL speed-up" value={`${analysis.qsimFusion.avxWgslSpeedupX}×`} />
                        <Stat
                          label="Preview"
                          value={analysis.qsimFusion.previewBlocks[0] ?? 'Empty circuit'}
                          hint={analysis.qsimFusion.previewBlocks.slice(1, 3).join(' · ')}
                        />
                      </StatRow>
                    </div>
                  </Disclosure>
                </div>
              </Panel>

              {/* Memory & tensor networks */}
              <Panel className="xl:col-span-5">
                <PanelHeader
                  step={2}
                  title="Memory & tensor networks"
                  description="Will it fit, and how much structure can the neural simulator exploit?"
                  actions={<StatusPill tone="neutral">{analysis.neuralSim.activeStrategy}</StatusPill>}
                />
                <div className="mt-4">
                  <StatRow cols={2}>
                    <Stat
                      label="Exact statevector"
                      value={analysis.quantumMemory.statevectorHuman}
                      hint={analysis.quantumMemory.fitsStatevectorVram ? 'fits in VRAM' : 'does not fit'}
                      tone={analysis.quantumMemory.fitsStatevectorVram ? 'positive' : 'danger'}
                    />
                    <Stat
                      label="Sparse skips"
                      value={`${analysis.neuralSim.q15GatedSkipPct}%`}
                      hint={`${analysis.neuralSim.approxSpeedupX}× faster`}
                    />
                  </StatRow>
                </div>
                <div className="mt-4">
                  <SliderField
                    label="Bond cap χ"
                    valueLabel={`χ = ${bondCapChi}`}
                    hint="Higher keeps more entanglement, costs more memory."
                    min={8}
                    max={128}
                    step={8}
                    value={bondCapChi}
                    onChange={setBondCapChi}
                    ariaLabel="TensorMind MPS bond dimension cap"
                  />
                </div>
                <dl className="mt-4 space-y-2 text-[12px]">
                  {[
                    ['Structure', analysis.neuralSim.exploitableStructure],
                    ['Contraction cost', `${analysis.tensorMind.neuralFlopsLabel} vs ${analysis.tensorMind.naiveFlopsLabel}`],
                    ['MPS / WGSL arena', `${analysis.quantumMemory.mpsHuman} / ${analysis.quantumMemory.wgslQ15Human}`],
                    ['Allocator', analysis.quantumMemory.recommendedAllocator],
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-3 border-b border-white/[0.05] pb-2 last:border-b-0">
                      <dt className="shrink-0 text-[#8E94A4]">{k}</dt>
                      <dd className="text-right font-mono text-[11.5px] text-white">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-2">
                  <Disclosure title="Contraction path" summary={`${analysis.tensorMind.contractionOrderPreview.length} steps`}>
                    <div className="font-mono text-[11px] text-[#9499A8]">
                      {analysis.tensorMind.contractionOrderPreview.join(' → ')}
                    </div>
                  </Disclosure>
                </div>
              </Panel>
            </div>

            <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
              {/* Reference Hamiltonians (4 Molecules) */}
              <Panel>
                <PanelHeader
                  icon={<FlaskConical className="h-4 w-4" />}
                  title="Reference Hamiltonians (4 molecules)"
                  description="Pre-tabulated H2, LiH, BeH2, and 2×2 Hubbard reference mappings that emit a ready-to-run Trotter circuit."
                  actions={
                    <Button
                      size="sm"
                      variant="primary"
                      icon={loadedMoleculeTag ? <Check className="h-3.5 w-3.5" /> : undefined}
                      onClick={handleLoadOpenFermion}
                    >
                      {loadedMoleculeTag ? `Loaded ${loadedMoleculeTag}` : 'Open in Composer'}
                    </Button>
                  }
                />
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Segmented
                    ariaLabel="Molecule"
                    mono
                    value={openFermionMolecule}
                    onChange={setOpenFermionMolecule}
                    options={MOLECULES.map((m) => ({ value: m, label: m }))}
                  />
                  <Segmented
                    ariaLabel="Fermion-to-qubit encoding"
                    size="sm"
                    value={openFermionTransform}
                    onChange={setOpenFermionTransform}
                    options={TRANSFORMS.map((t) => ({ value: t.id, label: t.label }))}
                  />
                </div>
                <div className="mt-5">
                  <StatRow>
                    <Stat label="Qubits" value={analysis.openFermion.qubitsRequired} />
                    <Stat label="Pauli terms" value={analysis.openFermion.pauliTerms} />
                    <Stat label="Max weight" value={`k=${analysis.openFermion.maxPauliWeight}`} />
                    <Stat label="HF energy" value={`${analysis.openFermion.hartreeFockEnergyHa}`} hint="Hartree" />
                  </StatRow>
                </div>
                <div className="mt-4">
                  <Disclosure title="Trotter QASM" summary="OpenQASM 3">
                    <CodeBlock maxHeight={240}>{analysis.openFermion.trotterQasm}</CodeBlock>
                  </Disclosure>
                </div>
              </Panel>

              {/* Qualtran */}
              <Panel>
                <PanelHeader
                  icon={<Layers className="h-4 w-4" />}
                  title="Fault-tolerant estimate"
                  description="What it would take to run this circuit on an error-corrected surface-code machine."
                />
                <div className="mt-4">
                  <SliderField
                    label="Code distance d"
                    valueLabel={`d = ${analysis.qualtranBloq.codeDistance} · ${analysis.qualtranBloq.physicalQubitsPerLogical} phys/logical`}
                    min={5}
                    max={25}
                    step={2}
                    value={qualtranDistance}
                    onChange={setQualtranDistance}
                    ariaLabel="Surface code distance d"
                  />
                </div>
                <div className="mt-5">
                  <StatRow cols={3}>
                    <Stat
                      label="T gates"
                      value={analysis.qualtranBloq.tGateCount}
                      hint={`+${analysis.qualtranBloq.rotationSynthesisOverhead} rot · ${analysis.qualtranBloq.toffoliAndBloqs} And`}
                    />
                    <Stat
                      label="Logical qubits"
                      value={analysis.qualtranBloq.totalLogicalQubits}
                      hint={`${analysis.qualtranBloq.logicalDataQubits} data + ${analysis.qualtranBloq.tFactoryAncillas} factory`}
                    />
                    <Stat
                      label="Physical qubits"
                      value={analysis.qualtranBloq.totalPhysicalQubits.toLocaleString()}
                      hint={`${analysis.qualtranBloq.distillationCycles} cycles`}
                    />
                  </StatRow>
                </div>
                <div className="mt-4">
                  <Disclosure
                    title={
                      <span className="inline-flex items-center gap-1.5">
                        <Network className="h-3.5 w-3.5 text-[#8E94A4]" />
                        Multi-QPU routing
                      </span>
                    }
                    summary={`${analysis.mixedVendorRoutes.length} subcircuits · ${syncedFleet} synced nodes`}
                  >
                    <div className="overflow-x-auto">
                      <table className="w-full text-left font-mono text-[11px] tabular-nums">
                        <thead>
                          <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                            <th className="py-1.5 pr-3 font-medium">Subcircuit</th>
                            <th className="py-1.5 pr-3 font-medium">Target</th>
                            <th className="py-1.5 pr-3 text-right font-medium">Fidelity</th>
                            <th className="py-1.5 text-right font-medium">Link</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {analysis.mixedVendorRoutes.map((r) => (
                            <tr key={r.subcircuitLabel}>
                              <td className="py-2 pr-3 text-white">{r.subcircuitLabel}</td>
                              <td className="py-2 pr-3 text-[#D4D4DC]">{r.assignedModality}</td>
                              <td className="py-2 pr-3 text-right text-[#D4D4DC]">{r.estFidelityPct}%</td>
                              <td className="py-2 text-right whitespace-nowrap text-[#8E8E98]">{r.interconnectLatencyNs} ns</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {syncedFleet === 0 && (
                      <p className="mt-2 text-[11.5px] text-[#7E8494]">
                        No fleet nodes are synced, so routes use baseline targets. Connect QPUs in Quantum Compute to route live.
                      </p>
                    )}
                  </Disclosure>
                </div>
              </Panel>
            </div>
          </div>
        )}
      </div>

      <StudioQirTelemetryModal
        open={qirModalOpen}
        onClose={() => setQirModalOpen(false)}
        panelTitle="Neural Engine"
        onOpenCompiler={onOpenCompiler}
      />
    </div>
  );
};

/* Recent spikes: the newest few are always visible, the rest one click away. */
const SpikeList: React.FC<{ spikes: FreeWillLearnerState['recentSpikes'] }> = ({ spikes }) => {
  const shown = spikes.slice(0, 4);
  const rest = spikes.slice(4, 12);
  const row = (sp: FreeWillLearnerState['recentSpikes'][number]) => (
    <div key={sp.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
      <div className="flex flex-wrap items-center gap-2 text-white">
        <span className="text-[#8E94A4]">T{sp.tick}</span>
        <span>tile {sp.tileId}</span>
        <span className="text-[#7E8494]">
          {sp.predQ15} → {sp.actualQ15}
        </span>
      </div>
      <div className="flex items-center gap-2.5">
        <span className="text-[#D4D6DF]">Δ {sp.surpriseDeltaQ15 > 0 ? `+${sp.surpriseDeltaQ15}` : sp.surpriseDeltaQ15}</span>
        <span
          className={
            sp.disposition === 'lean_clamped'
              ? 'text-amber-400'
              : sp.disposition === 'fisher_damped'
              ? 'text-[#9499A8]'
              : 'text-emerald-400'
          }
        >
          {sp.disposition.replace(/_/g, ' ')} · {sp.wireBytes}B
        </span>
      </div>
    </div>
  );
  return (
    <div className="mt-2 rounded-lg border border-white/[0.07] bg-[#111319] px-3 font-mono text-[11px] tabular-nums">
      <div className="divide-y divide-white/[0.06]">{shown.map(row)}</div>
      {rest.length > 0 && (
        <Disclosure title={<span className="font-sans text-[12px]">{rest.length} more</span>}>
          <div className="divide-y divide-white/[0.06]">{rest.map(row)}</div>
        </Disclosure>
      )}
    </div>
  );
};
