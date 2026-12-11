import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BrainCircuit,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  FlaskConical,
  Layers,
  Lock,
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
import { ivlExpQ15 } from '../engine/formalMath';
import { JepaConfig, JepaWorldModelState } from '../engine/jepaEngine';
import { JepaWorldModelSection } from './JepaWorldModelSection';
import {
  AgentJepaFabricState,
  UniversalDomainId,
} from '../engine/agentJepaFabric';
import { AgentJepaCommandCenter } from './AgentJepaCommandCenter';

interface NeuralEngineViewProps {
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
}

type NeuralWorkspaceTab = 'agent_fabric' | 'predictors' | 'quantumlib' | 'guardrails';

const WORKSPACE_TABS: Array<{ id: NeuralWorkspaceTab; label: string; hint: string }> = [
  { id: 'agent_fabric', label: 'Agent-JEPA Flywheel', hint: 'Universal Q15, League & Shard' },
  { id: 'predictors', label: 'Predictors & WGSL Kernels', hint: 'Free-Will, WebGPU & JEPA' },
  { id: 'quantumlib', label: 'QuantumLib & Compilers', hint: 'SimSelect, qsim, OpenFermion & Qualtran' },
  { id: 'guardrails', label: 'Lean 4 Guardrails & Noise', hint: 'Live Proofs, IBP, ZK & QuantumTwin' },
];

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
];

export const NeuralEngineView: React.FC<NeuralEngineViewProps> = ({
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
}) => {
  const [activeWorkspace, setActiveWorkspace] = useState<NeuralWorkspaceTab>('agent_fabric');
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
  const [copiedWgsl, setCopiedWgsl] = useState(false);
  const [loadedMoleculeTag, setLoadedMoleculeTag] = useState<string | null>(null);
  const [expandedTheoremId, setExpandedTheoremId] = useState<string | null>('clampQ15_bounded');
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

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-5 sm:px-6 sm:py-6">
      {/* Compact Studio Header + Workspace Navigation */}
      <section className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-medium text-[#FF5516]">
              <BrainCircuit className="h-4 w-4" />
              <span>Neuro-Quantum Runtime &amp; Verification Hub</span>
            </div>
            <h1 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-white [text-wrap:balance]">
              Fused WGSL Predictors, QuantumLib &amp; Lean 4 Guardrails
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-[#9499A8]">
              Live WebGPU stream compaction, latent world-model rollouts, compiler resource estimators, and runtime Lean 4 theorem checks bound to your active circuit ({solverResult.numQubits}Q, {solverResult.gateCount} gates).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenCompiler}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111319] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:border-[#FF5516]/60 whitespace-nowrap"
            >
              <span>Open Composer</span>
              <ArrowRight className="h-3.5 w-3.5 text-[#FF5516]" />
            </button>
            <button
              type="button"
              onClick={onRunStressAudit}
              className="flex items-center gap-1.5 rounded-lg bg-[#FF5516] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#FF6A33] whitespace-nowrap"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Run 200k Proof Stress</span>
            </button>
          </div>
        </div>

        {/* Live 4-Metric Telemetry Strip (Unboxed Hairline Dividers) */}
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-white/[0.08] pt-4 font-mono tabular-nums lg:grid-cols-4">
          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">Active WGSL Kernel</div>
            <div className="mt-0.5 truncate text-sm font-semibold text-white" title={kernelBenchmark?.entryPoint}>
              {kernelBenchmark ? `${kernelBenchmark.entryPoint}` : 'Initializing...'}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-[#9499A8]">
              {kernelBenchmark
                ? `${kernelBenchmark.dispatchLatencyUs} µs · ${kernelBenchmark.throughputMultiplier}× · ${kernelBenchmark.executionPath === 'webgpu_hardware' ? 'WebGPU' : 'SIMD128'}`
                : 'Probing adapter'}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">Free-Will Compaction</div>
            <div className="mt-0.5 truncate text-sm font-semibold text-emerald-400">
              {freeWillState.bandwidthSavedPct}% bus saved
            </div>
            <div className="mt-0.5 truncate text-[11px] text-[#9499A8]">
              {freeWillState.lastTickSuppressed} dropped · {freeWillState.lastTickEmitted} spikes
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">JEPA Latent Alignment</div>
            <div className="mt-0.5 truncate text-sm font-semibold text-white">
              {jepaState.latentCosinePct}% cosine
            </div>
            <div className="mt-0.5 truncate text-[11px] text-[#9499A8]">
              Energy {jepaState.latentEnergyQ15} Q15 · {jepaState.torchLeanLatentBoundPct}% bounded
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">Lean 4 Runtime Proofs</div>
            <div
              className={`mt-0.5 truncate text-sm font-semibold ${
                leanSuite.allPassed ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {leanSuite.passedCount}/{leanSuite.totalCount} verified · {leanSuite.sorryAxCount} sorryAx
            </div>
            <div className="mt-0.5 truncate text-[11px] text-[#9499A8]">
              {analysis.eval4d.divergentTileCount}/{analysis.eval4d.scannedTileCount} tiles divergent · {analysis.eval4d.decoderLatencyNs} ns
            </div>
          </div>
        </div>

        {/* Focused 3-Workspace Switcher */}
        <div
          role="tablist"
          aria-label="Neural Engine workspaces"
          className="mt-5 flex flex-wrap items-center gap-1.5 border-t border-white/[0.08] pt-4"
        >
          {WORKSPACE_TABS.map((tab) => {
            const active = activeWorkspace === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveWorkspace(tab.id)}
                className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#FF5516] text-white'
                    : 'bg-white/[0.04] text-[#9499A8] hover:bg-white/[0.07] hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`hidden text-[10.5px] sm:inline ${
                    active ? 'text-white/80' : 'text-[#6E7382]'
                  }`}
                >
                  · {tab.hint}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* =================================================================== */}
      {/* WORKSPACE 1: PREDICTORS & GPU KERNELS                               */}
      {/* =================================================================== */}
      {activeWorkspace === 'predictors' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
            {/* Compute-Only Free Will Compactor */}
            <section className="flex flex-col justify-between rounded-xl border border-white/[0.09] bg-[#181A21]/92 p-5 lg:col-span-6">
              <div>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-medium text-[#FF5516]">
                      <Zap className="h-3.5 w-3.5" />
                      <span>Compute-Only Free Will · Surprisal Stream Compactor</span>
                    </div>
                    <h2 className="mt-1 font-display text-base font-semibold text-white">
                      Drop Known States · Adapt Only On Unpredicted Spikes
                    </h2>
                    <p className="mt-0.5 text-xs text-[#9499A8]">
                      Predictable trajectories stay silent (0 bytes). Deviations beyond ±{envelope.epsQ15} Q15 emit 12B spike packets and update Fisher-shielded Q15 weights.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onInjectFreeWillAnomaly}
                      className="flex items-center gap-1.5 rounded-lg bg-[#FF5516] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#FF6A33] whitespace-nowrap"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Inject Anomaly</span>
                    </button>
                    <button
                      type="button"
                      onClick={onToggleFreeWillAutoAdapt}
                      className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11px] transition-colors whitespace-nowrap ${
                        freeWillState.autoAdapt
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                          : 'border-white/[0.1] bg-[#111319] text-[#9499A8]'
                      }`}
                    >
                      {freeWillState.autoAdapt ? 'Online ML: ON' : 'Online ML: Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={onResetFreeWillHabit}
                      className="rounded-lg border border-white/[0.1] bg-[#111319] p-1.5 text-[#9499A8] hover:text-white"
                      title="Reset Fisher habit baseline"
                      aria-label="Reset Fisher habit baseline"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Live Suppression KPIs */}
                <div className="mt-4 grid grid-cols-2 divide-y divide-white/[0.06] border-y border-white/[0.08] py-3 font-mono text-xs tabular-nums sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                  <div className="py-1 sm:pr-3">
                    <div className="text-[11px] text-[#8C919F]">Known Dropped</div>
                    <div className="mt-0.5 text-base font-semibold text-emerald-400">
                      {freeWillState.lastTickSuppressed}
                    </div>
                    <div className="text-[10.5px] text-[#787D8C]">
                      {freeWillState.suppressedKnownTotal.toLocaleString()} total
                    </div>
                  </div>
                  <div className="py-1 sm:px-3">
                    <div className="text-[11px] text-[#8C919F]">Spikes Emitted</div>
                    <div className="mt-0.5 text-base font-semibold text-[#FF5516]">
                      {freeWillState.lastTickEmitted}
                    </div>
                    <div className="text-[10.5px] text-[#787D8C]">12B / packet</div>
                  </div>
                  <div className="py-1 sm:px-3">
                    <div className="text-[11px] text-[#8C919F]">Bus Saved</div>
                    <div className="mt-0.5 text-base font-semibold text-white">
                      {freeWillState.bandwidthSavedPct}%
                    </div>
                    <div className="text-[10.5px] text-[#787D8C]">vs 64B dense</div>
                  </div>
                  <div className="py-1 sm:pl-3">
                    <div className="text-[11px] text-[#8C919F]">Habit Absorbed</div>
                    <div className="mt-0.5 text-base font-semibold text-emerald-400">
                      {freeWillState.habitConvergenceScore}%
                    </div>
                    <div className="truncate text-[10.5px] text-[#787D8C]">
                      w: {weightsQ15.slice(0, 3).join(', ')}
                    </div>
                  </div>
                </div>
              </div>

              {/* Unpredicted Spike Stream */}
              <div className="mt-4">
                <div className="flex items-center justify-between font-mono text-[11px] text-[#9499A8] tabular-nums">
                  <span>Unpredicted Free-Will Spike Feed</span>
                  <span>mean Δ={freeWillState.lastMeanSurpriseQ15} Q15</span>
                </div>
                {freeWillState.recentSpikes.length === 0 ? (
                  <div className="mt-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-3 font-mono text-xs text-emerald-300">
                    Zero unpredicted spikes — 100% known states suppressed at register boundary.
                  </div>
                ) : (
                  <div className="mt-2 max-h-[190px] divide-y divide-white/[0.06] overflow-y-auto rounded-lg border border-white/[0.07] bg-[#111319] px-3 font-mono text-[11px] tabular-nums">
                    {freeWillState.recentSpikes.slice(0, 8).map((sp) => (
                      <div key={sp.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                        <div className="flex flex-wrap items-center gap-2 text-white">
                          <span className="text-[#FF5516]">T{sp.tick}</span>
                          <span>tile#{sp.tileId}</span>
                          <span className="text-[#8C919F]">
                            {sp.predQ15}→{sp.actualQ15}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span className="text-amber-300">
                            Δ={sp.surpriseDeltaQ15 > 0 ? `+${sp.surpriseDeltaQ15}` : sp.surpriseDeltaQ15}
                          </span>
                          <span
                            className={
                              sp.disposition === 'lean_clamped'
                                ? 'text-amber-400'
                                : sp.disposition === 'fisher_damped'
                                ? 'text-[#9499A8]'
                                : 'text-emerald-400'
                            }
                          >
                            {sp.disposition} · {sp.wireBytes}B
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* WebGPU / Dawn / Rust Neural Kernel Lab */}
            <section
              ref={kernelLabRef}
              className="flex flex-col justify-between rounded-xl border border-white/[0.09] bg-[#181A21]/92 p-5 lg:col-span-6"
            >
              <div>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-medium text-[#FF5516]">
                      <Cpu className="h-3.5 w-3.5" />
                      <span>WebGPU / Dawn / Rust Neural Kernel Lab</span>
                    </div>
                    <h2 className="mt-1 font-display text-base font-semibold text-white">
                      Per-Mode Compute Shader Execution &amp; ABI Parity
                    </h2>
                    <p className="mt-0.5 text-xs text-[#9499A8]">
                      Dispatches distinct WGSL &amp; SIMD-parity kernels per precision mode and verifies zero-copy struct layout.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(kernelWgslCode).catch(() => {});
                        setCopiedWgsl(true);
                        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
                        copyTimerRef.current = window.setTimeout(() => setCopiedWgsl(false), 1400);
                      }}
                      className="flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 py-1.5 font-mono text-[11px] text-[#D4D6DF] hover:text-white whitespace-nowrap"
                    >
                      {copiedWgsl ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedWgsl ? 'Copied' : 'Copy WGSL'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={kernelBusy}
                      onClick={() => void handleRunKernelPass()}
                      className="flex items-center gap-1.5 rounded-lg bg-[#FF5516] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#FF6A33] disabled:opacity-50 whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>{kernelBusy ? 'Running...' : 'Run Kernel Pass'}</span>
                    </button>
                  </div>
                </div>

                {/* Precision Mode Segmented Tabs */}
                <div className="mt-3.5 inline-flex flex-wrap gap-1 rounded-lg bg-white/[0.04] p-1 font-mono text-[11px]">
                  {KERNEL_MODES.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setKernelMode(opt.id);
                        void handleRunKernelPass(opt.id);
                      }}
                      className={`rounded-md px-2.5 py-1 transition-colors whitespace-nowrap ${
                        kernelMode === opt.id
                          ? 'bg-[#FF5516] text-white font-medium'
                          : 'text-[#9499A8] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Live Execution Telemetry */}
                {kernelBenchmark && (
                  <div className="mt-3.5 grid grid-cols-2 divide-y divide-white/[0.06] border-y border-white/[0.08] py-2.5 font-mono text-xs tabular-nums sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                    <div className="py-1 sm:pr-3">
                      <div className="text-[10.5px] text-[#8C919F]">Exec Path</div>
                      <div className="mt-0.5 text-emerald-400">
                        {kernelBenchmark.executionPath === 'webgpu_hardware' ? 'WebGPU Native' : 'SIMD128 Parity'}
                      </div>
                    </div>
                    <div className="py-1 sm:px-3">
                      <div className="text-[10.5px] text-[#8C919F]">Dispatch / Est GPU</div>
                      <div className="mt-0.5 text-white">
                        {kernelBenchmark.dispatchLatencyUs} µs · {kernelBenchmark.gpuTimestampNs} ns
                      </div>
                    </div>
                    <div className="py-1 sm:px-3">
                      <div className="text-[10.5px] text-[#8C919F]">Compaction Gain</div>
                      <div className="mt-0.5 text-[#FF5516]">
                        {kernelBenchmark.throughputMultiplier}× ({kernelBenchmark.compactedSpikes}/{kernelBenchmark.suppressedTiles + kernelBenchmark.compactedSpikes})
                      </div>
                    </div>
                    <div className="py-1 sm:pl-3">
                      <div className="text-[10.5px] text-[#8C919F]">Output Digest</div>
                      <div className="mt-0.5 text-white">{kernelBenchmark.verifiedDigestHex}</div>
                    </div>
                  </div>
                )}

                {/* Adapter & Tint IR Metadata (Clean Unboxed Inline Text) */}
                {dawnCaps && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10.5px] text-[#9499A8]">
                    <span className="text-[#D4D6DF]">Adapter: {dawnCaps.adapterVendor}</span>
                    {dawnCaps.tintIrPasses.slice(0, 3).map((p) => (
                      <React.Fragment key={p.passName}>
                        <span aria-hidden="true">·</span>
                        <span
                          title={p.detail}
                          className={
                            p.status === 'native' || p.status === 'verified'
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                          }
                        >
                          {p.passName.replace('tint::ir::', '')}: {p.status}
                        </span>
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>

              {/* WGSL Source + Mode-Matched Rust #[repr(C)] ABI Table */}
              <div className="mt-3.5 grid grid-cols-1 gap-3 xl:grid-cols-12">
                <pre className="max-h-[180px] overflow-auto rounded-lg border border-white/[0.08] bg-[#111319] p-3 font-mono text-[10.5px] leading-relaxed text-[#D4D6DF] xl:col-span-7">
                  {kernelWgslCode}
                </pre>
                <div className="rounded-lg border border-white/[0.08] bg-[#111319] p-3 font-mono text-[10.5px] tabular-nums xl:col-span-5">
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
                        <span className="shrink-0 text-emerald-400">{f.wgslType}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* JEPA Quantum World Model */}
          <JepaWorldModelSection
            jepaConfig={jepaConfig}
            jepaState={jepaState}
            envelope={envelope}
            onUpdateConfig={onUpdateJepaConfig}
            onStepRollout={onStepJepaRollout}
            onInjectPerturbation={onInjectJepaPerturbation}
            onResetEncoders={onResetJepaEncoders}
            onSelectJepaKernel={() => {
              setKernelMode('jepa_latent_q15');
              void handleRunKernelPass('jepa_latent_q15');
              kernelLabRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* WORKSPACE 2: QUANTUMLIB & COMPILERS                                 */}
      {/* =================================================================== */}
      {activeWorkspace === 'quantumlib' && (
        <div className="space-y-6">
          {/* Row 1: SimSelect + qsim Gate Fusion & NeuralSim / TensorMind / QuantumMemory */}
          <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
            <section className="rounded-xl border border-white/[0.09] bg-[#181A21]/92 p-5 lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    SimSelect Router &amp; Google qsim Gate Fusion
                  </h2>
                  <p className="mt-0.5 text-xs text-[#9499A8]">
                    Click any feasible strategy row to test an override. Adjust virtual width to inspect exact statevector VRAM limits.
                  </p>
                </div>
                <div className="inline-flex rounded-lg bg-white/[0.04] p-0.5 font-mono text-[11px]">
                  {([2, 3, 4] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setQsimMaxFuseSize(k)}
                      className={`rounded px-2.5 py-1 transition-colors whitespace-nowrap ${
                        qsimMaxFuseSize === k ? 'bg-[#FF5516] text-white font-medium' : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      fuse={k}Q
                    </button>
                  ))}
                </div>
              </div>

              {/* Colocated Virtual Circuit Width Control */}
              <div className="mt-4 flex flex-wrap items-center gap-4 border-y border-white/[0.07] py-3">
                <div className="min-w-[200px] flex-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#D4D4DC]">Virtual Circuit Width</span>
                    <span className="font-mono text-[#FF5516] tabular-nums">
                      {effectiveQubitWidth}Q {targetQubitsOverride !== null ? '(override)' : '(synced)'}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={72}
                    step={1}
                    value={Math.max(2, Math.min(72, effectiveQubitWidth))}
                    onChange={(e) => setTargetQubitsOverride(Number(e.target.value))}
                    aria-label="Virtual circuit width in qubits"
                    className="mt-1.5 w-full accent-[#FF5516]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  {targetQubitsOverride !== null && (
                    <button
                      type="button"
                      onClick={() => setTargetQubitsOverride(null)}
                      className="rounded-lg border border-white/[0.12] bg-[#111319] px-2.5 py-1.5 font-mono text-[11px] text-[#D4D6DF] hover:border-[#FF5516]/60 hover:text-white whitespace-nowrap"
                    >
                      Sync to Circuit ({solverResult.numQubits}Q)
                    </button>
                  )}
                  {simMethodOverride !== null && analysis.simSelect.recommendedMethod === simMethodOverride && (
                    <button
                      type="button"
                      onClick={() => setSimMethodOverride(null)}
                      className="rounded-lg border border-white/[0.12] bg-[#111319] px-2.5 py-1.5 font-mono text-[11px] text-[#D4D6DF] hover:border-[#FF5516]/60 hover:text-white whitespace-nowrap"
                    >
                      Auto Route
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                      <th className="py-2 pr-3 font-medium">Simulation Strategy</th>
                      <th className="py-2 pr-3 text-right font-medium">Latency</th>
                      <th className="py-2 pr-3 text-right font-medium">Memory</th>
                      <th className="py-2 pr-3 text-right font-medium">Fidelity</th>
                      <th className="py-2 text-right font-medium">Selection</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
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
                            chosen
                              ? 'bg-[#FF5516]/[0.08]'
                              : m.feasible
                              ? 'cursor-pointer hover:bg-white/[0.03]'
                              : 'opacity-60'
                          }`}
                        >
                          <td className="py-2.5 pr-3 text-white whitespace-nowrap">{m.label}</td>
                          <td className="py-2.5 pr-3 text-right text-[#D4D4DC] whitespace-nowrap">
                            {m.feasible ? `${m.estLatencyMs} ms` : 'Infeasible'}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-[#8E8E98] whitespace-nowrap">{m.estMemoryLabel}</td>
                          <td className="py-2.5 pr-3 text-right text-emerald-400 whitespace-nowrap">{m.fidelityPct}%</td>
                          <td className="py-2.5 text-right whitespace-nowrap">
                            {m.feasible ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSimMethodOverride(isPinned ? null : m.id);
                                }}
                                className={`rounded px-1.5 py-0.5 text-xs transition-colors ${
                                  chosen
                                    ? 'font-semibold text-[#FF5516]'
                                    : 'text-[#8E8E98] hover:text-white'
                                }`}
                              >
                                {chosen ? (isPinned ? 'Pinned' : 'Auto Active') : 'Select'}
                              </button>
                            ) : (
                              <span className="text-[#787D8C]">Blocked</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 grid grid-cols-1 divide-y divide-white/[0.06] border-t border-white/[0.07] pt-3 font-mono text-[11px] tabular-nums sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                <div className="py-1 sm:pr-3">
                  <div className="text-[#8E8E98]">qsim Gate Compression</div>
                  <div className="mt-0.5 text-white">
                    {analysis.qsimFusion.originalGateCount} → {analysis.qsimFusion.fusedBlockCount} blocks (-{analysis.qsimFusion.compressionPct}%)
                  </div>
                </div>
                <div className="py-1 sm:px-3">
                  <div className="text-[#8E8E98]">SIMD / WGSL Speedup</div>
                  <div className="mt-0.5 text-[#FF5516]">{analysis.qsimFusion.avxWgslSpeedupX}×</div>
                </div>
                <div className="py-1 sm:pl-3">
                  <div className="text-[#8E8E98]">Fused Preview</div>
                  <div
                    className="mt-0.5 truncate text-[#D4D4DC]"
                    title={analysis.qsimFusion.previewBlocks.join(' · ')}
                  >
                    {analysis.qsimFusion.previewBlocks.slice(0, 2).join(' · ') || 'Empty circuit'}
                  </div>
                </div>
              </div>

              <p className="mt-2.5 text-xs leading-relaxed text-[#8E8E98]">
                {analysis.simSelect.infeasibilityReason}
              </p>
            </section>

            {/* NeuralSim, TensorMind & QuantumMemory with Colocated Bond Cap Slider */}
            <section className="flex flex-col justify-between rounded-xl border border-white/[0.09] bg-[#181A21]/92 p-5 lg:col-span-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold text-white">
                    NeuralSim, TensorMind &amp; QuantumMemory
                  </h2>
                  <span className="font-mono text-[11px] text-emerald-400">
                    {analysis.neuralSim.activeStrategy}
                  </span>
                </div>

                <div className="mt-3.5 border-y border-white/[0.07] py-3">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#D4D4DC]">TensorMind Bond Cap χ</span>
                    <span className="font-mono text-[#FF5516] tabular-nums">χ={bondCapChi}</span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={128}
                    step={8}
                    value={bondCapChi}
                    onChange={(e) => setBondCapChi(Number(e.target.value))}
                    aria-label="TensorMind MPS bond dimension cap"
                    className="mt-1.5 w-full accent-[#FF5516]"
                  />
                </div>

                <div className="mt-4 space-y-2.5 font-mono text-[11.5px] tabular-nums">
                  <div className="flex justify-between gap-3 border-b border-white/[0.06] pb-2">
                    <span className="text-[#8E8E98]">Exploitable Structure</span>
                    <span className="text-right text-white">{analysis.neuralSim.exploitableStructure}</span>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-white/[0.06] pb-2">
                    <span className="text-[#8E8E98]">Q15 Sparse Gated Skips</span>
                    <span className="text-[#FF5516]">
                      {analysis.neuralSim.q15GatedSkipPct}% ({analysis.neuralSim.approxSpeedupX}×)
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-white/[0.06] pb-2">
                    <span className="text-[#8E8E98]">Contraction FLOPs</span>
                    <span className="text-right text-white">
                      {analysis.tensorMind.neuralFlopsLabel} vs {analysis.tensorMind.naiveFlopsLabel}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-white/[0.06] pb-2">
                    <span className="text-[#8E8E98]">Exact 2^N Statevector RAM</span>
                    <span className={analysis.quantumMemory.fitsStatevectorVram ? 'text-emerald-400' : 'text-rose-400'}>
                      {analysis.quantumMemory.statevectorHuman}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-white/[0.06] pb-2">
                    <span className="text-[#8E8E98]">MPS / WGSL Q15 Arena</span>
                    <span className="text-white">
                      {analysis.quantumMemory.mpsHuman} / {analysis.quantumMemory.wgslQ15Human}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#8E8E98]">Recommended Allocator</span>
                    <span className="text-right text-emerald-400">{analysis.quantumMemory.recommendedAllocator}</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 border-t border-white/[0.07] pt-3 font-mono text-[11px] text-[#8E8E98]">
                Contraction path: {analysis.tensorMind.contractionOrderPreview.join(' -> ')}
              </div>
            </section>
          </div>

          {/* Row 2: OpenFermion Hamiltonian Compiler + Qualtran Bloq & Mixed-Vendor Router */}
          <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
            {/* OpenFermion */}
            <section className="flex flex-col justify-between rounded-xl border border-white/[0.09] bg-[#181A21]/92 p-5 lg:col-span-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FlaskConical className="h-4 w-4 text-[#FF5516]" />
                    <h2 className="font-display text-base font-semibold text-white">
                      OpenFermion Fermionic-to-Qubit Compiler
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadOpenFermion}
                    className="rounded-lg bg-[#FF5516] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#FF6A33] whitespace-nowrap"
                  >
                    {loadedMoleculeTag ? `Loaded ${loadedMoleculeTag}` : 'Load Trotter QASM in Composer'}
                  </button>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg bg-white/[0.04] p-0.5 text-xs">
                    {MOLECULES.map((mol) => (
                      <button
                        key={mol}
                        type="button"
                        onClick={() => setOpenFermionMolecule(mol)}
                        className={`rounded-md px-2.5 py-1 font-mono transition-colors whitespace-nowrap ${
                          openFermionMolecule === mol
                            ? 'bg-[#FF5516] text-white font-medium'
                            : 'text-[#8E8E98] hover:text-white'
                        }`}
                      >
                        {mol}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex rounded-lg bg-white/[0.04] p-0.5 text-[11px]">
                    {TRANSFORMS.map((tr) => (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() => setOpenFermionTransform(tr.id)}
                        className={`rounded-md px-2.5 py-1 transition-colors whitespace-nowrap ${
                          openFermionTransform === tr.id
                            ? 'bg-[#FF5516] text-white font-medium'
                            : 'text-[#8E8E98] hover:text-white'
                        }`}
                      >
                        {tr.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 divide-y divide-white/[0.06] border-y border-white/[0.07] py-3 font-mono text-xs tabular-nums sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                  <div className="py-1 sm:pr-3">
                    <div className="text-[11px] text-[#8E8E98]">Qubits Required</div>
                    <div className="mt-0.5 text-white">{analysis.openFermion.qubitsRequired}Q</div>
                  </div>
                  <div className="py-1 sm:px-3">
                    <div className="text-[11px] text-[#8E8E98]">Pauli Terms</div>
                    <div className="mt-0.5 text-[#FF5516]">{analysis.openFermion.pauliTerms}</div>
                  </div>
                  <div className="py-1 sm:px-3">
                    <div className="text-[11px] text-[#8E8E98]">Max Weight</div>
                    <div className="mt-0.5 text-white">k={analysis.openFermion.maxPauliWeight}</div>
                  </div>
                  <div className="py-1 sm:pl-3">
                    <div className="text-[11px] text-[#8E8E98]">HF Reference</div>
                    <div className="mt-0.5 text-emerald-400">{analysis.openFermion.hartreeFockEnergyHa} Ha</div>
                  </div>
                </div>
              </div>

              <pre className="mt-3 max-h-[195px] overflow-auto rounded-lg border border-white/[0.07] bg-[#111319] p-3 font-mono text-[11px] leading-relaxed text-[#D4D4DC]">
                {analysis.openFermion.trotterQasm}
              </pre>
            </section>

            {/* Qualtran Bloq FTQC Estimator + Live Fleet Mixed-Vendor Router */}
            <section className="flex flex-col justify-between rounded-xl border border-white/[0.09] bg-[#181A21]/92 p-5 lg:col-span-6">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-[#FF5516]" />
                    <h2 className="font-display text-base font-semibold text-white">
                      Qualtran Bloq FTQC Estimator
                    </h2>
                  </div>
                  <span className="font-mono text-[11px] text-[#8E8E98]">Surface Code 2d²</span>
                </div>

                {/* Colocated Surface Code Distance Slider */}
                <div className="mt-3 border-y border-white/[0.07] py-2.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#D4D4DC]">Surface Code Distance d</span>
                    <span className="font-mono text-[#FF5516] tabular-nums">
                      d={analysis.qualtranBloq.codeDistance} ({analysis.qualtranBloq.physicalQubitsPerLogical} phys/logical)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={25}
                    step={2}
                    value={qualtranDistance}
                    onChange={(e) => setQualtranDistance(Number(e.target.value))}
                    aria-label="Surface code distance d"
                    className="mt-1.5 w-full accent-[#FF5516]"
                  />
                </div>

                <div className="mt-3 grid grid-cols-3 divide-x divide-white/[0.06] font-mono text-xs tabular-nums">
                  <div className="pr-3">
                    <div className="text-[11px] text-[#8E8E98]">T-Gate Count</div>
                    <div className="mt-0.5 text-base font-semibold text-white">{analysis.qualtranBloq.tGateCount}</div>
                    <div className="text-[10.5px] text-[#787D8C]">
                      +{analysis.qualtranBloq.rotationSynthesisOverhead} Rot · {analysis.qualtranBloq.toffoliAndBloqs} And
                    </div>
                  </div>
                  <div className="px-3">
                    <div className="text-[11px] text-[#8E8E98]">Logical Qubits</div>
                    <div className="mt-0.5 text-base font-semibold text-[#FF5516]">
                      {analysis.qualtranBloq.totalLogicalQubits}L
                    </div>
                    <div className="text-[10.5px] text-[#787D8C]">
                      {analysis.qualtranBloq.logicalDataQubits} data + {analysis.qualtranBloq.tFactoryAncillas} T-fac
                    </div>
                  </div>
                  <div className="pl-3">
                    <div className="text-[11px] text-[#8E8E98]">Physical Qubits</div>
                    <div className="mt-0.5 text-base font-semibold text-emerald-400">
                      {analysis.qualtranBloq.totalPhysicalQubits.toLocaleString()}
                    </div>
                    <div className="text-[10.5px] text-[#787D8C]">
                      {analysis.qualtranBloq.distillationCycles} cycles
                    </div>
                  </div>
                </div>
              </div>

              {/* Mixed-Vendor Multi-QPU Router (Wired to Live Fleet Nodes) */}
              <div className="mt-5 border-t border-white/[0.08] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Network className="h-3.5 w-3.5 text-[#FF5516]" />
                    <h3 className="text-xs font-semibold text-white">Mixed-Vendor Multi-QPU Router</h3>
                  </div>
                  <span className="font-mono text-[10.5px] text-[#8E8E98]">
                    {fleetNodes.filter((n) => n.status === 'synced').length} synced fleet nodes
                  </span>
                </div>
                <div className="mt-2.5 overflow-x-auto">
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
                          <td className="py-2 pr-3 text-right text-emerald-400">{r.estFidelityPct}%</td>
                          <td className="py-2 text-right whitespace-nowrap text-[#8E8E98]">{r.interconnectLatencyNs} ns</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* WORKSPACE 3: LEAN 4 GUARDRAILS & NOISE PROOF                        */}
      {/* =================================================================== */}
      {activeWorkspace === 'guardrails' && (
        <div className="space-y-6">
          {/* Live Lean 4 Runtime Theorem Suite (Unified with leanSpecs.ts) */}
          <section className="rounded-xl border border-white/[0.09] bg-[#181A21]/92 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-medium text-[#FF5516]">
                  {leanSuite.allPassed ? (
                    <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-amber-400" />
                  )}
                  <span>Live Lean 4 Guardrails &amp; #print axioms Runtime Verifier</span>
                </div>
                <h2 className="mt-1 font-display text-base font-semibold text-white">
                  {leanSuite.passedCount} of {leanSuite.totalCount} Formal Invariants Verified Against Live State
                </h2>
                <p className="mt-0.5 font-mono text-[11px] text-[#9499A8] tabular-nums">
                  Digest 0x{leanSuite.auditDigestHex.slice(0, 16)} · {leanSuite.sorryAxCount} sorryAx · Envelope ±{envelope.epsQ15} / Δmax ±{envelope.maxDeltaQ15} / resync {envelope.maxResyncTicks}t
                </p>
              </div>
              <button
                type="button"
                onClick={onRunStressAudit}
                className="rounded-lg border border-white/[0.12] bg-[#111319] px-3 py-1.5 text-xs font-medium text-white hover:border-[#FF5516]/60 whitespace-nowrap"
              >
                Open Full Formal Audit
              </button>
            </div>

            <div className="mt-4 divide-y divide-white/[0.07] border-t border-white/[0.08]">
              {leanSuite.evaluations.map((ev) => {
                const isOpen = expandedTheoremId === ev.theorem.id;
                return (
                  <div key={ev.theorem.id} className="py-2.5">
                    <button
                      type="button"
                      onClick={() => setExpandedTheoremId(isOpen ? null : ev.theorem.id)}
                      className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <span
                          className={`font-mono text-xs font-semibold ${
                            ev.passed ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {ev.passed ? 'PASS' : 'FAIL'}
                        </span>
                        <span className="text-xs font-medium text-white">{ev.theorem.title}</span>
                        <span className="truncate font-mono text-[11px] text-[#8E8E98]">
                          {ev.theorem.module}.{ev.theorem.name}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5 font-mono text-[11px] tabular-nums">
                        <span className="text-[#D4D6DF]">{ev.observedValue}</span>
                        <span className="hidden sm:inline text-[#787D8C]">{ev.marginText}</span>
                        {isOpen ? (
                          <ChevronUp className="h-3.5 w-3.5 text-[#8E8E98]" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-[#8E8E98]" />
                        )}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="mt-2.5 grid grid-cols-1 gap-3 rounded-lg border border-white/[0.07] bg-[#111319] p-3 lg:grid-cols-12">
                        <div className="space-y-1.5 text-xs lg:col-span-5">
                          <p className="leading-relaxed text-[#B4B8C5]">{ev.theorem.plainSummary}</p>
                          <div className="font-mono text-[11px] text-[#9499A8] tabular-nums">
                            <div>
                              {ev.observedLabel}: <span className="text-white">{ev.observedValue}</span>
                            </div>
                            <div>
                              {ev.boundLabel}: <span className="text-emerald-400">{ev.boundValue}</span>
                            </div>
                            <div className="mt-1 text-cyan-300">{ev.printAxiomsOutput}</div>
                          </div>
                        </div>
                        <pre className="max-h-[140px] overflow-auto rounded border border-white/[0.06] bg-[#0B0D12] p-2.5 font-mono text-[10.5px] leading-relaxed text-[#D4D6DF] lg:col-span-7">
                          {ev.theorem.code}
                        </pre>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Row 2: TorchLean IBP + Worst-Case evaluatetile4d Slab Inspector & ZK-Gating Verifier */}
          <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
            <section className="rounded-xl border border-white/[0.09] bg-[#181A21]/92 p-5 lg:col-span-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-[#FF5516]" />
                  <h2 className="font-display text-base font-semibold text-white">
                    TorchLean IBP &amp; Worst-Case evaluatetile4d
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                  {analysis.eval4d.decoderLatencyNs} ns / 1,000 ns
                </span>
              </div>

              {/* Colocated Perturbation Epsilon Slider */}
              <div className="mt-3.5 border-y border-white/[0.07] py-2.5">
                <div className="flex justify-between text-xs">
                  <span className="text-[#D4D4DC]">TorchLean Perturbation Radius ε</span>
                  <span className="font-mono text-[#FF5516] tabular-nums">ε={epsilonRadius.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.01}
                  max={0.2}
                  step={0.01}
                  value={epsilonRadius}
                  onChange={(e) => setEpsilonRadius(Number(e.target.value))}
                  aria-label="TorchLean perturbation epsilon radius"
                  className="mt-1.5 w-full accent-[#FF5516]"
                />
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4 font-mono text-xs tabular-nums">
                <div className="space-y-1.5 border-r border-white/[0.06] pr-3">
                  <div className="text-[11px] text-[#8E8E98]">TorchLean IBP / CROWN</div>
                  <div className="text-white">
                    Margin [{analysis.torchLean.ibpLowerMarginQ15}, {analysis.torchLean.ibpUpperMarginQ15}] Q15
                  </div>
                  <div className="text-[#FF5516]">
                    CROWN tightness {analysis.torchLean.crownTightnessPct}%
                  </div>
                  <div className={analysis.torchLean.soundnessCertified ? 'text-emerald-400' : 'text-amber-400'}>
                    {analysis.torchLean.soundnessCertified ? 'Q15 Overflow-Free Certified' : 'Margin Tight — Resync Armed'}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-[#8E8E98]">
                    Worst Tile (#{analysis.eval4d.tileId} of {analysis.eval4d.scannedTileCount})
                  </div>
                  <div className="text-white">
                    combined_q15 = {analysis.eval4d.combinedQ15}
                  </div>
                  <div className="text-[#D4D4DC]">
                    steps = {analysis.eval4d.stepsInSlab}/{envelope.maxResyncTicks} · {analysis.eval4d.divergentTileCount} divergent
                  </div>
                  <div className={analysis.eval4d.needsExactOrResync ? 'text-amber-400' : 'text-emerald-400'}>
                    {analysis.eval4d.needsExactOrResync ? 'Exact Resync Triggered' : 'Fast Neural Advance'}
                  </div>
                </div>
              </div>

              {/* Quantum Hoare Logic Spec (Non-Truncated) */}
              <div className="mt-4 border-t border-white/[0.07] pt-3 font-mono text-[11px] text-[#9499A8]">
                <div className="flex items-center justify-between text-xs font-sans">
                  <span className="font-medium text-white">Quantum Hoare Logic Pre/Post Guard</span>
                  <span className={leanSuite.allPassed && analysis.torchLean.soundnessCertified ? 'font-mono text-[11px] text-emerald-400' : 'font-mono text-[11px] text-amber-400'}>
                    {leanSuite.allPassed && analysis.torchLean.soundnessCertified ? 'Certified' : 'Bounded Fallback'}
                  </span>
                </div>
                <div className="mt-1.5 break-all">Pre: {analysis.formalQhl.precondition}</div>
                <div className="mt-0.5 break-all">Post: {analysis.formalQhl.postcondition}</div>
              </div>

              {/* Speculative Decoding Top-K */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-3.5">
                <div>
                  <div className="text-xs font-medium text-white">Quantum Speculative Decoding (Top-K)</div>
                  <div className="font-mono text-[11px] text-[#8E8E98] tabular-nums">
                    Hit rate {analysis.speculativeHitRatePct}% · {analysis.qpuRoundtripHiddenMs} ms QPU roundtrip hidden
                  </div>
                </div>
                <div className="inline-flex rounded-lg bg-white/[0.04] p-0.5 font-mono text-[11px]">
                  {([2, 4, 8, 16] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setSpeculativeK(k)}
                      className={`rounded px-2.5 py-1 transition-colors whitespace-nowrap ${
                        speculativeK === k ? 'bg-[#FF5516] text-white font-medium' : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      K={k}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* ZK-Gating Receipt Verifier & QuantumTwin + Physical Noise Matrix */}
            <section className="flex flex-col justify-between rounded-xl border border-white/[0.09] bg-[#181A21]/92 p-5 lg:col-span-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-[#FF5516]" />
                    <h2 className="font-display text-base font-semibold text-white">
                      ZK-Gating Commitment &amp; QuantumTwin
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={handleVerifyZk}
                    className="rounded-lg border border-white/[0.12] bg-[#111319] px-3 py-1.5 text-xs font-medium text-white hover:border-[#FF5516] whitespace-nowrap"
                  >
                    {activeZkCheck
                      ? activeZkCheck.valid
                        ? 'Re-Verify Commitment'
                        : 'Verification Failed — Retry'
                      : 'Verify SNARK Commitment'}
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-4 font-mono text-xs tabular-nums">
                  <div className="space-y-1.5 border-r border-white/[0.06] pr-3">
                    <div className="text-[11px] text-[#8E8E98]">Succinct Proof (~1.8 KB)</div>
                    <div className="text-white">
                      {analysis.zkReceipt.proofBytes} B · {activeZkCheck ? `${activeZkCheck.verifyMs} ms live` : `${analysis.zkReceipt.verifyMs} ms est`}
                    </div>
                    <div className="break-all text-[10.5px] text-[#FF5516]">
                      0x{analysis.zkReceipt.commitmentHex}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{analysis.zkReceipt.skippedCalls} QPU skips attested</span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] text-[#8E8E98]">QuantumTwin ({analysis.quantumTwin.backendId})</div>
                    <div className="text-white">
                      T1 {analysis.quantumTwin.t1MedianUs} µs · T2 {analysis.quantumTwin.t2MedianUs} µs
                    </div>
                    <div className="text-[#D4D4DC]">
                      2Q Error {analysis.quantumTwin.mean2QErrorPct}% · Health {analysis.quantumTwin.syncHealthPct}%
                    </div>
                    <div className="text-[11px] text-amber-400">
                      Bypassed q[{analysis.selfHealing.bypassedQubits.join(', ')}] (-{analysis.selfHealing.cnotReductionPct}% CNOT)
                    </div>
                  </div>
                </div>

                {activeZkCheck && (
                  <div
                    className={`mt-3 rounded-lg border px-3 py-2 font-mono text-[11px] ${
                      activeZkCheck.valid
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                    }`}
                  >
                    {activeZkCheck.valid ? 'VERIFIED: ' : 'REJECTED: '}
                    {activeZkCheck.reason}
                  </div>
                )}
              </div>

              {/* Five Physical Noise Mitigators */}
              <div className="mt-5 border-t border-white/[0.08] pt-4">
                <h3 className="text-xs font-semibold text-white">Five Physical Noise Mitigators (p &lt; p_th)</h3>
                <div className="mt-2.5 overflow-x-auto">
                  <table className="w-full text-left font-mono text-[11px] tabular-nums">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                        <th className="py-1.5 pr-3 font-medium">Challenge</th>
                        <th className="py-1.5 pr-3 font-medium">Mechanism</th>
                        <th className="py-1.5 text-right font-medium">Telemetry</th>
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
              </div>
            </section>
          </div>
        </div>
      )}

      {activeWorkspace === 'agent_fabric' && (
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
    </div>
  );
};
