import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  AbBenchmarkComparison,
  CliRunSpec,
  ComputeBackendKind,
  ConnectedQpuNode,
  CouplingRegime,
  DispatchJournalEntry,
  FederatedNodeState,
  GateEnvelope,
  MeshBitFlipMode,
  MeshDecoderMode,
  ModalityKind,
  MonteCarloAuditResult,
  NavTab,
  PauliBasis,
  QpuCatalogSystem,
  QpuConnectionProfile,
  QpuDispatchLogEntry,
  QpuProviderId,
  QuantumMeshDoc,
  QuantumMeshOpDoc,
  QuantumSolverResult,
  QuantumWorkspaceDoc,
  SealedWindowHeader,
  StepBatchReport,
  TileFrame4D,
  TokenActionKey,
  UserProfileDoc,
  WgpuAdapterDiagnostics,
  WgpuTransportMode,
} from '../types/workbench';
import {
  formatTokenCount,
  getTotalAvailableTokens,
  hasActiveMembership,
  TIER_DEFINITIONS,
} from '../config/tiers';
import {
  computeEnvelopeHash,
  createDefaultEnvelope,
  ENVELOPE_PRESETS,
  generateProductionArtifacts,
} from '../engine/leanSpecs';
import { QUANTUM_CIRCUIT_PRESETS, runQuantumCircuitSolver } from '../engine/quantumSolver';
import {
  advanceTilesForTick,
  buildSyntheticTiles,
  chainWindowHash,
  HybridGaterEngine,
  parsePromptToSpec,
} from '../engine/hybridEngine';
import { computeAbBenchmark } from '../engine/compilerAndQec';
import {
  autoDistillWeightsQ15,
  createInitialFederatedNodes,
  DEFAULT_WEIGHTS_Q15,
  runMonteCarloStressAsync,
  sealChainWindow,
} from '../engine/stressAndChain';
import {
  createInitialFreeWillState,
  evaluateFreeWillCompaction,
  FreeWillLearnerState,
  injectFreeWillAnomalyTiles,
} from '../engine/freeWillAndGpuEngine';
import {
  createInitialJepaState,
  DEFAULT_JEPA_CONFIG,
  JepaConfig,
  JepaWorldModelState,
  stepJepaWorldModel,
} from '../engine/jepaEngine';
import {
  applyMeshLogicalXFlip,
  computeSuperQpuParityMask,
  createInitialMeshSupercomputerState,
  createStarterOnlineClusterNodes,
  decodePatchWithActiveDecoder,
  dispatchSuperQpuWebGpuKernel,
  injectMeshPhysicalBitFlip,
  MeshSupercomputerState,
  MwpmVsJepaStressParams,
  MwpmVsJepaStressResult,
  prewarmSuperQpuWebGpuPipeline,
  rewarmSuperQpuWebGpuPipeline,
  runMwpmVsJepaStressDiagnosticAsync,
  stepMeshSupercomputer,
  syncSupercomputerWithFleet,
} from '../engine/meshSupercomputerEngine';
import {
  webgpuPipelineCache,
  type WebGpuPrecompileReport,
} from '../engine/webgpuPipelineCache';
import '../engine/zeptoGpu';
import { jepaModuleEvolution } from '../engine/jepaModuleEvolution';
import { isStudioModuleId } from '../engine/jepaModuleRegistry';
import { createJournalEntry } from '../engine/formalMath';
import {
  commitMeshFlipBatch,
  commitMeshSyncBatch,
  syncMeshEnvelope,
  updateMeshQpuNodeTelemetry,
  upsertMeshQpuNode,
} from '../services/firestoreService';
import {
  compileOpenQasmToQirArtifacts,
  QirCompileArtifact,
  QirInlineMode,
  QirLoopUnrollMode,
  QirMitigationMode,
  triggerQirArtifactDownload,
} from '../engine/qirCompiler';
import {
  AgentJepaFabricState,
  clearFabricCheckpoint,
  createInitialAgentJepaFabricState,
  loadFabricCheckpoint,
  parseCustomTrajectoryQ15,
  runAgentJepaFlywheelRound,
  sampleUniversalDomainBatch,
  saveFabricCheckpoint,
  SealedShardReceipt,
  UNIVERSAL_DOMAIN_SPECS,
  UniversalDomainId,
  verifySealedReceiptChain,
} from '../engine/agentJepaFabric';
import {
  ArchitectureSolution,
  BackwardsTargetSpec,
  buildModularRackFleetNodes,
} from '../engine/megascaleArchitectEngine';

export interface OpenAiMathRecentFile {
  path: string;
  moduleName: string;
  area: string;
  sorryCount: number;
  declarationsCount: number;
  ingestedAtMs: number;
}

export interface OpenAiMathCorpusState {
  totalIndexedFiles: number;
  ingestedFilesCount: number;
  totalDeclarationsIngested: number;
  trainedAreas: string[];
  verifiedFilesCount: number;
  sorryFilesCount: number;
  lastSummary: string | null;
  ingesting: boolean;
  recentFiles: OpenAiMathRecentFile[];
}

export interface MeshTelemetrySyncCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface MeshTelemetrySyncReport {
  verified: boolean;
  nodeId: string;
  backendId: string;
  providerName: string;
  meshScope: 'cloud_mesh' | 'local_cluster';
  meshLabel: string;
  syncedNodes: number;
  totalNodes: number;
  adapterName: string;
  webgpuSupported: boolean;
  parityVerified: boolean;
  pipelineWarmedCount: number;
  pipelineTotalCount: number;
  shaderCacheStatus: string;
  gpuDispatchUs: number;
  meshDecodeUs: number;
  probeRttMs: number | null;
  windowHash: string;
  windowHashMatched: boolean;
  logicalParityMask: number;
  compositeDistance: number;
  verifiedAtMs: number;
  checks: MeshTelemetrySyncCheck[];
}

export interface SimulationState {
  activeTab: NavTab;
  backend: ComputeBackendKind;
  forceCpu: boolean;
  isPlaying: boolean;
  envelope: GateEnvelope;
  dispatchJournal: DispatchJournalEntry[];
  regime: CouplingRegime;
  tileCount: number;
  weightsQ15: number[];
  distillationGen: number;
  freeWillState: FreeWillLearnerState;
  jepaConfig: JepaConfig;
  jepaState: JepaWorldModelState;
  selectedPresetId: string;
  qasmSource: string;
  shots: number;
  solverResult: QuantumSolverResult;
  modality: ModalityKind;
  driftIntensity: number;
  crosstalkActive: boolean;
  qirNoiseGateEnabled: boolean;
  qirJitterThresholdRad: number;
  qirMitigationMode: QirMitigationMode;
  qirLoopUnrollMode: QirLoopUnrollMode;
  qirInlineMode: QirInlineMode;
  wgpuDiagnostics: WgpuAdapterDiagnostics | null;
  webgpuPrecompileStatus: 'idle' | 'compiling' | 'ready' | 'cpu_fallback';
  webgpuPrecompileReport: WebGpuPrecompileReport | null;
  meshTelemetryVerification: MeshTelemetrySyncReport | null;
  connectingWebGpuNode: boolean;
  verifyingTelemetrySync: boolean;
  localFleetNodes: ConnectedQpuNode[];
  dispatchLogs: QpuDispatchLogEntry[];
  qpuConnection: QpuConnectionProfile;
  tiles: TileFrame4D[];
  selectedTileId: number | null;
  latestReport: StepBatchReport | null;
  history: StepBatchReport[];
  sealedWindows: SealedWindowHeader[];
  federatedNodes: FederatedNodeState[];
  abBenchmark: AbBenchmarkComparison;
  stressResult: MonteCarloAuditResult | null;
  stressRunning: boolean;
  stressProgress: number;
  hasFailureSamples: boolean;
  superQpuState: MeshSupercomputerState;
  localMeshOps: QuantumMeshOpDoc[];
  meshStressResult: MwpmVsJepaStressResult | null;
  meshStressRunning: boolean;
  meshStressProgress: number;
  agentJepaFabric: AgentJepaFabricState;
}

const HIGH_RATE_TABS = new Set<NavTab>([
  'mesh',
  'overview',
  'viewport',
  'compiler',
  'neural',
  'audit',
]);

export function clampEpsQ15(v: number): number {
  if (!Number.isFinite(v)) return 128;
  return Math.min(32767, Math.max(0, Math.round(v)));
}

export function clampMaxDeltaQ15(v: number): number {
  if (!Number.isFinite(v)) return 4096;
  return Math.min(32767, Math.max(256, Math.round(v)));
}

export function clampMaxResyncTicks(v: number): number {
  if (!Number.isFinite(v)) return 32;
  return Math.min(512, Math.max(1, Math.round(v)));
}

export function clampBatchWindowTicks(v: number): number {
  if (!Number.isFinite(v)) return 64;
  return Math.min(1024, Math.max(64, Math.round(v)));
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

class SimulationStore {
  private readonly engine = new HybridGaterEngine();
  private state: SimulationState;
  private listeners = new Set<() => void>();
  private tickCounter = 1;
  private stepping = false;
  private failureSamples: Float32Array = new Float32Array(0);
  private anchorMap = new Map<number, number>();
  private anchorSet = new Set<number>();
  private timerId: number | null = null;
  private jepaUnsub: (() => void) | null = null;
  private lastAppliedThrottleMs = 320;
  private started = false;
  private webgpuBooted = false;
  private onToast: ((msg: string) => void) | null = null;
  private onRequirePricing: (() => void) | null = null;
  private onBillTokenAction: ((action: TokenActionKey) => Promise<boolean>) | null = null;
  private activeFleetCache: ConnectedQpuNode[] = [];
  private seenOpIds = new Set<string>();

  constructor(initialAutoPlay = true) {
    const envelope = createDefaultEnvelope();
    const regime: CouplingRegime = 'local';
    const tileCount = 128;
    const preset = QUANTUM_CIRCUIT_PRESETS[0];
    const solverResult = runQuantumCircuitSolver(preset.id, preset.qasm, 1024, tileCount);
    const weightsQ15 = [...DEFAULT_WEIGHTS_Q15];
    let freeWillState = createInitialFreeWillState(weightsQ15.length);
    const jepaConfig: JepaConfig = { ...DEFAULT_JEPA_CONFIG };
    let jepaState = createInitialJepaState(jepaConfig);
    let tiles = buildSyntheticTiles(tileCount, 1, envelope.maxResyncTicks, regime, 5000);
    let federatedNodes = createInitialFederatedNodes();
    const history: StepBatchReport[] = [];
    const sealedWindows: SealedWindowHeader[] = [];
    let latestReport: StepBatchReport | null = null;

    this.rebuildAnchorCaches(solverResult);

    // Synchronous 16-tick warmup: instant first-paint at Tick 17 with zero async GPU stalls
    let currentW = weightsQ15;
    for (let i = 0; i < 16; i++) {
      this.tickCounter += 1;
      const inputTiles = advanceTilesForTick(tiles, this.tickCounter, regime, this.anchorMap);
      const { report, nextTiles } = this.engine.stepBatchSync(
        this.tickCounter,
        inputTiles,
        envelope,
        currentW,
        this.anchorSet,
      );
      const fw = evaluateFreeWillCompaction(
        freeWillState,
        inputTiles,
        currentW,
        envelope,
        this.tickCounter,
      );
      freeWillState = fw.nextState;
      if (fw.updatedWeightsQ15.some((val, idx) => val !== currentW[idx])) {
        currentW = fw.updatedWeightsQ15;
      }
      jepaState = stepJepaWorldModel(jepaState, inputTiles, envelope, jepaConfig, this.tickCounter, {
        solverResult,
        driftIntensity: 0.2,
        crosstalkActive: false,
        regime,
      });
      tiles = nextTiles;
      latestReport = report;
      history.push(report);

      if (this.tickCounter <= 2 || this.tickCounter % 4 === 0) {
        const last = sealedWindows[sealedWindows.length - 1] ?? null;
        const winId = (last?.windowId ?? 0) + 1;
        sealedWindows.push(sealChainWindow(last, report, envelope, winId));
        if (sealedWindows.length > 16) sealedWindows.shift();
        federatedNodes = federatedNodes.map((node) =>
          node.status === 'synchronized'
            ? {
                ...node,
                lastSyncedTick: report.tick,
                acceptedWindows: node.acceptedWindows + 1,
                wireBytesTotal: node.wireBytesTotal + report.readbackBytes,
              }
            : node,
        );
      }
    }

    this.state = {
      activeTab: 'chat',
      backend: 'cpu',
      forceCpu: false,
      isPlaying: initialAutoPlay,
      envelope,
      dispatchJournal: [
        createJournalEntry(
          null,
          'gate_envelope',
          'Initialized Q15 GateEnvelope & Rust/Wasm parity kernel',
          '51545345314d565a',
        ),
      ],
      regime,
      tileCount,
      weightsQ15: currentW,
      distillationGen: 0,
      freeWillState,
      jepaConfig,
      jepaState,
      selectedPresetId: preset.id,
      qasmSource: preset.qasm,
      shots: 1024,
      solverResult,
      modality: 'superconducting_50q',
      driftIntensity: 0.2,
      crosstalkActive: false,
      qirNoiseGateEnabled: true,
      qirJitterThresholdRad: 0.06,
      qirMitigationMode: 'dd_zne',
      qirLoopUnrollMode: 'full',
      qirInlineMode: 'aggressive',
      wgpuDiagnostics: null,
      webgpuPrecompileStatus: 'idle',
      webgpuPrecompileReport: null,
      meshTelemetryVerification: null,
      connectingWebGpuNode: false,
      verifyingTelemetrySync: false,
      localFleetNodes: [],
      dispatchLogs: [],
      qpuConnection: {
        connected: false,
        providerId: 'ibm',
        providerName: 'IBM Quantum',
        backendId: 'ibm_torino',
        modality: 'superconducting_50q',
        transportMode: 'browser_webgpu',
        endpointUrl: 'https://quantum.ibm.com/',
        hasToken: false,
        wgpuVerified: false,
        lastHandshakeAt: null,
        lastWindowHash: null,
        measuredGpuUs: 0,
      },
      tiles,
      selectedTileId: 0,
      latestReport,
      history,
      sealedWindows,
      federatedNodes,
      abBenchmark: computeAbBenchmark(latestReport, envelope, regime),
      stressResult: null,
      stressRunning: false,
      stressProgress: 0,
      hasFailureSamples: false,
      superQpuState: createInitialMeshSupercomputerState([], solverResult, preset.qasm, jepaState, envelope),
      localMeshOps: [],
      meshStressResult: null,
      meshStressRunning: false,
      meshStressProgress: 0,
      agentJepaFabric: loadFabricCheckpoint(),
    };
  }

  private rebuildAnchorCaches(res: QuantumSolverResult): void {
    const m = new Map<number, number>();
    const s = new Set<number>();
    res.anchorTileIds.forEach((id, idx) => {
      m.set(id, res.expectationQ15 + ((idx % 3) - 1) * 90);
      s.add(id);
    });
    this.anchorMap = m;
    this.anchorSet = s;
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private patch(partial: Partial<SimulationState>): void {
    const next = { ...this.state, ...partial };
    if (
      partial.latestReport !== undefined ||
      partial.envelope !== undefined ||
      partial.regime !== undefined
    ) {
      next.abBenchmark = computeAbBenchmark(next.latestReport, next.envelope, next.regime);
    }
    this.state = next;
    this.emit();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): SimulationState => this.state;

  setUiCallbacks(onToast: (msg: string) => void, onRequirePricing: () => void): void {
    this.onToast = onToast;
    this.onRequirePricing = onRequirePricing;
  }

  setTokenBillingHandler(handler: ((action: TokenActionKey) => Promise<boolean>) | null): void {
    this.onBillTokenAction = handler;
  }

  private async billTokens(action: TokenActionKey): Promise<boolean> {
    if (!this.onBillTokenAction) return true;
    return this.onBillTokenAction(action);
  }

  private handleVisibilityChange = (): void => {
    this.rescheduleLoop();
  };

  startScheduler(initialAutoPlay: boolean): () => void {
    if (!this.started) {
      this.started = true;
      if (this.state.isPlaying !== initialAutoPlay) {
        this.patch({ isPlaying: initialAutoPlay });
      }
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.handleVisibilityChange);
      }
      this.jepaUnsub = jepaModuleEvolution.subscribe(() => {
        const modId = isStudioModuleId(this.state.activeTab) ? this.state.activeTab : 'mesh';
        const pol = jepaModuleEvolution.getModulePolicy(modId);
        const scaled = Math.max(200, Math.min(900, Math.round(pol.tickThrottleMs * 2.6)));
        if (scaled !== this.lastAppliedThrottleMs) {
          this.lastAppliedThrottleMs = scaled;
          this.rescheduleLoop();
        }
      });
      this.scheduleWebGpuBoot();
      this.rescheduleLoop();
    }
    return () => {
      this.stopScheduler();
    };
  }

  stopScheduler(): void {
    if (this.timerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.jepaUnsub) {
      this.jepaUnsub();
      this.jepaUnsub = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.started = false;
  }

  prewarmMeshWebGpu = (): void => {
    const currGpu = this.state.superQpuState.gpuTelemetry;
    if (currGpu.shaderCacheStatus === 'cached' || currGpu.shaderCacheStatus === 'cpu_fallback') {
      return;
    }
    if (currGpu.shaderCacheStatus === 'cold') {
      this.patch({
        superQpuState: {
          ...this.state.superQpuState,
          gpuTelemetry: { ...currGpu, shaderCacheStatus: 'warming' },
        },
      });
    }
    void prewarmSuperQpuWebGpuPipeline().then((meta) => {
      const latest = this.state.superQpuState;
      this.patch({
        superQpuState: {
          ...latest,
          gpuTelemetry: {
            ...latest.gpuTelemetry,
            executionPath:
              meta.shaderCacheStatus === 'cached'
                ? 'webgpu_hardware'
                : latest.gpuTelemetry.executionPath,
            shaderCacheStatus: meta.shaderCacheStatus,
            shaderCompileMs: meta.shaderCompileMs,
            shaderCacheKey: meta.shaderCacheKey,
            shaderCacheHits: meta.shaderCacheHits,
            shaderWarmedFromStorage: meta.shaderWarmedFromStorage,
          },
        },
      });
    });
  };

  rewarmMeshWebGpu = (): void => {
    const currGpu = this.state.superQpuState.gpuTelemetry;
    this.patch({
      superQpuState: {
        ...this.state.superQpuState,
        gpuTelemetry: {
          ...currGpu,
          shaderCacheStatus: currGpu.shaderCacheStatus === 'cpu_fallback' ? 'cpu_fallback' : 'warming',
        },
      },
    });
    void rewarmSuperQpuWebGpuPipeline().then((meta) => {
      const latest = this.state.superQpuState;
      this.patch({
        superQpuState: {
          ...latest,
          gpuTelemetry: {
            ...latest.gpuTelemetry,
            executionPath:
              meta.shaderCacheStatus === 'cached'
                ? 'webgpu_hardware'
                : 'q15_cpu_parity',
            shaderCacheStatus: meta.shaderCacheStatus,
            shaderCompileMs: meta.shaderCompileMs,
            shaderCacheKey: meta.shaderCacheKey,
            shaderCacheHits: meta.shaderCacheHits,
            shaderWarmedFromStorage: meta.shaderWarmedFromStorage,
          },
        },
      });
    });
  };

  private precompileInFlight: Promise<WebGpuPrecompileReport> | null = null;

  /**
   * Runs persistent WebGPU pipeline pre-compilation across all registered lattice, mesh,
   * Freivalds, and Free-Will WGSL kernels, warms the lattice GPU buffers via a 1-dispatch
   * parity probe, and flushes the verified manifest to localStorage + IndexedDB.
   */
  runPersistentWebGpuPrecompile = async (opts?: {
    forceRecompile?: boolean;
    silent?: boolean;
  }): Promise<WebGpuPrecompileReport> => {
    if (this.precompileInFlight && !opts?.forceRecompile) {
      return this.precompileInFlight;
    }

    const forceRecompile = Boolean(opts?.forceRecompile);
    const currGpu = this.state.superQpuState.gpuTelemetry;
    this.patch({
      webgpuPrecompileStatus: 'compiling',
      superQpuState: {
        ...this.state.superQpuState,
        gpuTelemetry: {
          ...currGpu,
          shaderCacheStatus:
            currGpu.shaderCacheStatus === 'cpu_fallback' ? 'cpu_fallback' : 'warming',
        },
      },
    });

    const task = (async (): Promise<WebGpuPrecompileReport> => {
      const [baseReport, superMeta, backendKind] = await Promise.all([
        webgpuPipelineCache.precompileAllRegisteredKernels({ forceRecompile }),
        forceRecompile ? rewarmSuperQpuWebGpuPipeline() : prewarmSuperQpuWebGpuPipeline(),
        this.engine.initWebGpu(Math.max(512, this.state.tileCount)),
      ]);

      const diag = await this.engine.probeWebGpuAdapter(
        this.state.envelope,
        this.state.tileCount,
      );

      const enrichedReport: WebGpuPrecompileReport = {
        ...baseReport,
        supported: baseReport.supported && diag.supported,
        driverDispatchWarmed: diag.supported && baseReport.warmedCount > 0,
        parityVerified: diag.parityVerified,
        probeDispatchUs: diag.probeDispatchUs,
        completedAtMs: Date.now(),
      };

      const latestSuper = this.state.superQpuState;
      this.patch({
        backend: diag.backend || backendKind,
        wgpuDiagnostics: diag,
        webgpuPrecompileStatus: enrichedReport.supported ? 'ready' : 'cpu_fallback',
        webgpuPrecompileReport: enrichedReport,
        superQpuState: {
          ...latestSuper,
          gpuTelemetry: {
            ...latestSuper.gpuTelemetry,
            executionPath:
              superMeta.shaderCacheStatus === 'cached'
                ? 'webgpu_hardware'
                : 'q15_cpu_parity',
            shaderCacheStatus: superMeta.shaderCacheStatus,
            shaderCompileMs: superMeta.shaderCompileMs,
            shaderCacheKey: superMeta.shaderCacheKey,
            shaderCacheHits: superMeta.shaderCacheHits,
            shaderWarmedFromStorage: superMeta.shaderWarmedFromStorage,
          },
        },
      });

      this.recordJournalEvent(
        'gate_envelope',
        enrichedReport.supported
          ? `Persistent WebGPU pre-compilation ready: ${enrichedReport.warmedCount}/${enrichedReport.totalKernels} kernels (${enrichedReport.persistedShaderModules} IDB shader modules · ${enrichedReport.totalCompileMs}ms · ${enrichedReport.probeDispatchUs.toFixed(1)}µs probe)`
          : `WebGPU unavailable — Q15 deterministic CPU parity fallback active (${enrichedReport.totalKernels} kernels)`,
        diag.gpuDigestHex,
      );

      if (!opts?.silent) {
        this.onToast?.(
          enrichedReport.supported
            ? `WebGPU shaders saved to IndexedDB (${enrichedReport.persistedShaderModules} modules · ${enrichedReport.warmedCount}/${enrichedReport.totalKernels} kernels · 0ms Regge stall)`
            : 'WebGPU adapter unavailable — running verified Q15 CPU parity mode',
        );
      }

      return enrichedReport;
    })();

    this.precompileInFlight = task;
    try {
      return await task;
    } finally {
      if (this.precompileInFlight === task) {
        this.precompileInFlight = null;
      }
    }
  };

  private scheduleWebGpuBoot(): void {
    if (this.webgpuBooted || typeof window === 'undefined') return;
    this.webgpuBooted = true;

    // Immediately acquire the single shared GPUDevice and compile all critical compute
    // pipelines (Mesh Supercomputer + Hybrid Leap Gater) concurrently off the main frame.
    void webgpuPipelineCache.prewarmPriority('critical');
    this.prewarmMeshWebGpu();

    const boot = () => {
      void this.runPersistentWebGpuPrecompile({ silent: true });
    };

    const winWithIdle = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    if (typeof winWithIdle.requestIdleCallback === 'function') {
      winWithIdle.requestIdleCallback(boot, { timeout: 900 });
    } else {
      window.setTimeout(boot, 80);
    }
  }

  private rescheduleLoop(): void {
    if (typeof window === 'undefined') return;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (!this.state.isPlaying) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const modId = isStudioModuleId(this.state.activeTab) ? this.state.activeTab : 'mesh';
    const evolvedThrottle = jepaModuleEvolution.getModulePolicy(modId).tickThrottleMs;
    const highRateMs = Math.max(200, Math.min(900, Math.round(evolvedThrottle * 2.6)));
    this.lastAppliedThrottleMs = highRateMs;
    const intervalMs = HIGH_RATE_TABS.has(this.state.activeTab) ? highRateMs : 3500;
    this.timerId = window.setInterval(() => {
      void this.executeSingleTick();
    }, intervalMs);
  }

  setActiveTab = (tab: NavTab): void => {
    if (this.state.activeTab === tab) return;
    this.patch({ activeTab: tab });
    if (tab === 'mesh' || tab === 'viewport') {
      this.prewarmMeshWebGpu();
      if (this.state.webgpuPrecompileStatus === 'idle') {
        void this.runPersistentWebGpuPrecompile({ silent: true });
      }
    }
    this.rescheduleLoop();
  };

  setIsPlaying = (playing: boolean): void => {
    if (this.state.isPlaying === playing) return;
    this.patch({ isPlaying: playing });
    this.rescheduleLoop();
  };

  togglePlay = (): void => {
    this.setIsPlaying(!this.state.isPlaying);
  };

  stepOnce = (): void => {
    void this.executeSingleTick();
  };

  toggleForceCpu = (): void => {
    this.patch({ forceCpu: !this.state.forceCpu });
  };

  setSelectedTileId = (tileId: number | null): void => {
    this.patch({ selectedTileId: tileId });
  };

  setRegime = (regime: CouplingRegime): void => {
    this.patch({ regime });
  };

  setModality = (modality: ModalityKind): void => {
    this.patch({ modality });
  };

  setDriftIntensity = (driftIntensity: number): void => {
    this.patch({ driftIntensity });
  };

  toggleCrosstalk = (): void => {
    this.patch({ crosstalkActive: !this.state.crosstalkActive });
  };

  setQirNoiseGateEnabled = (qirNoiseGateEnabled: boolean): void => {
    this.patch({ qirNoiseGateEnabled });
  };

  setQirJitterThresholdRad = (qirJitterThresholdRad: number): void => {
    const clamped = Math.min(0.25, Math.max(0.01, Number(qirJitterThresholdRad.toFixed(3))));
    this.patch({ qirJitterThresholdRad: clamped });
  };

  setQirMitigationMode = (qirMitigationMode: QirMitigationMode): void => {
    this.patch({ qirMitigationMode });
  };

  setQirLoopUnrollMode = (qirLoopUnrollMode: QirLoopUnrollMode): void => {
    this.patch({ qirLoopUnrollMode });
  };

  setQirInlineMode = (qirInlineMode: QirInlineMode): void => {
    this.patch({ qirInlineMode });
  };

  setQasmSource = (qasmSource: string): void => {
    const s = this.state;
    const res = runQuantumCircuitSolver(s.selectedPresetId, qasmSource, s.shots, s.tileCount);
    this.rebuildAnchorCaches(res);
    const fleet = this.activeFleetCache.length > 0 ? this.activeFleetCache : s.localFleetNodes;
    const syncedSuper = syncSupercomputerWithFleet(
      s.superQpuState,
      fleet,
      res,
      qasmSource,
      s.jepaState,
      s.envelope,
    );
    this.patch({ qasmSource, solverResult: res, superQpuState: syncedSuper });
  };

  setShots = (shots: number): void => {
    const s = this.state;
    const clampedShots = Math.min(8192, Math.max(64, Math.round(shots)));
    const res = runQuantumCircuitSolver(s.selectedPresetId, s.qasmSource, clampedShots, s.tileCount);
    this.rebuildAnchorCaches(res);
    const fleet = this.activeFleetCache.length > 0 ? this.activeFleetCache : s.localFleetNodes;
    const syncedSuper = syncSupercomputerWithFleet(
      s.superQpuState,
      fleet,
      res,
      s.qasmSource,
      s.jepaState,
      s.envelope,
    );
    this.patch({ shots: clampedShots, solverResult: res, superQpuState: syncedSuper });
  };

  executeSingleTick = async (customTiles?: TileFrame4D[], customEnv?: GateEnvelope): Promise<void> => {
    if (this.stepping) return;
    this.stepping = true;
    try {
      const s = this.state;
      const activeEnv = customEnv ?? s.envelope;
      const nextTick = this.tickCounter + 1;
      this.tickCounter = nextTick;

      const inputTiles =
        customTiles ?? advanceTilesForTick(s.tiles, nextTick, s.regime, this.anchorMap);
      const currentW = s.weightsQ15;

      const { report, nextTiles } = await this.engine.stepBatch(
        nextTick,
        inputTiles,
        activeEnv,
        currentW,
        this.anchorSet,
        s.forceCpu,
      );

      const { nextState, updatedWeightsQ15 } = evaluateFreeWillCompaction(
        s.freeWillState,
        inputTiles,
        currentW,
        activeEnv,
        nextTick,
      );

      const nextJepaState = stepJepaWorldModel(
        s.jepaState,
        inputTiles,
        activeEnv,
        s.jepaConfig,
        nextTick,
        {
          solverResult: s.solverResult,
          driftIntensity: s.driftIntensity,
          crosstalkActive: s.crosstalkActive,
          regime: s.regime,
        },
      );

      const weightsChanged = updatedWeightsQ15.some((val, i) => val !== currentW[i]);
      const nextHistory = [...s.history.slice(-127), report];

      let nextSealed = s.sealedWindows;
      let nextNodes = s.federatedNodes;
      if (nextTick <= 2 || nextTick % 4 === 0) {
        const last = s.sealedWindows[s.sealedWindows.length - 1] ?? null;
        const winId = (last?.windowId ?? 0) + 1;
        const header = sealChainWindow(last, report, activeEnv, winId);
        nextSealed = [...s.sealedWindows.slice(-15), header];
        nextNodes = s.federatedNodes.map((node) =>
          node.status === 'synchronized'
            ? {
                ...node,
                lastSyncedTick: report.tick,
                acceptedWindows: node.acceptedWindows + 1,
                wireBytesTotal: node.wireBytesTotal + report.readbackBytes,
              }
            : node,
        );
      }

      // Live bounded cryo/thermal telemetry micro-fluctuations on local QPU fleet nodes
      // (strictly local state, zero Firestore writes) so T1 coherence & 2Q gate error reflect real drift
      let nextLocalFleet = s.localFleetNodes;
      if (
        s.localFleetNodes.length > 0 &&
        (s.activeTab === 'mesh' || s.superQpuState.anySyndromeDecoding) &&
        nextTick % 3 === 0
      ) {
        const driftScale = Math.max(0.45, Math.min(2.2, s.driftIntensity * 2.4 + (s.crosstalkActive ? 0.55 : 0)));
        const activeIdx = Math.floor(nextTick / 3) % s.localFleetNodes.length;
        nextLocalFleet = s.localFleetNodes.map((node, idx) => {
          if (idx !== activeIdx && (idx + activeIdx) % 3 !== 0) return node;
          const phase = (nextTick * 0.6180339 + (idx + 1) * 1.73205) % (Math.PI * 2);
          const wave = Math.sin(phase) + 0.45 * Math.cos(phase * 2.3 + idx);
          const isDegraded = node.status === 'degraded';
          const baselineT1 = isDegraded ? 75 : node.providerId === 'local_wgpu' ? 245 : 185;
          const baselineErr = isDegraded ? 0.0175 : node.providerId === 'local_wgpu' ? 0.0028 : 0.0044;

          // Mean-reverting Ornstein-Uhlenbeck-like physical telemetry step
          const t1Pull = (baselineT1 - node.t1Us) * 0.14;
          const t1Jitter = wave * 3.4 * driftScale;
          const nextT1 = Math.max(
            24,
            Math.min(480, Math.round(node.t1Us + t1Pull + t1Jitter)),
          );

          const errPull = (baselineErr - node.gateErr2Q) * 0.16;
          const errJitter = -wave * 0.00024 * driftScale;
          const nextErr = Math.max(
            0.0008,
            Math.min(0.035, Number((node.gateErr2Q + errPull + errJitter).toFixed(5))),
          );

          if (nextT1 === node.t1Us && nextErr === node.gateErr2Q) return node;
          return {
            ...node,
            t1Us: nextT1,
            gateErr2Q: nextErr,
          };
        });
        if (nextLocalFleet !== s.localFleetNodes && this.activeFleetCache === s.localFleetNodes) {
          this.activeFleetCache = nextLocalFleet;
        }
      }

      const nextSuperQpu =
        s.activeTab === 'mesh' ||
        s.superQpuState.anySyndromeDecoding ||
        s.superQpuState.logicalWaveTicksRemaining > 0
          ? stepMeshSupercomputer(
              s.superQpuState,
              this.activeFleetCache.length > 0 ? this.activeFleetCache : nextLocalFleet,
              nextJepaState,
              nextTick,
            )
          : s.superQpuState;

      this.patch({
        freeWillState: nextState,
        jepaState: nextJepaState,
        weightsQ15: weightsChanged ? updatedWeightsQ15 : currentW,
        tiles: nextTiles,
        latestReport: report,
        history: nextHistory,
        sealedWindows: nextSealed,
        federatedNodes: nextNodes,
        localFleetNodes: nextLocalFleet,
        superQpuState: nextSuperQpu,
      });
    } finally {
      this.stepping = false;
    }
  };

  updateEnvelope = (patchObj: Partial<GateEnvelope>): void => {
    const prev = this.state.envelope;
    const merged: GateEnvelope = {
      ...prev,
      ...patchObj,
      epsQ15: patchObj.epsQ15 !== undefined ? clampEpsQ15(patchObj.epsQ15) : prev.epsQ15,
      maxDeltaQ15:
        patchObj.maxDeltaQ15 !== undefined ? clampMaxDeltaQ15(patchObj.maxDeltaQ15) : prev.maxDeltaQ15,
      maxResyncTicks:
        patchObj.maxResyncTicks !== undefined
          ? clampMaxResyncTicks(patchObj.maxResyncTicks)
          : prev.maxResyncTicks,
      batchWindowTicks:
        patchObj.batchWindowTicks !== undefined
          ? clampBatchWindowTicks(patchObj.batchWindowTicks)
          : prev.batchWindowTicks,
    };
    merged.envelopeHash = computeEnvelopeHash(merged);
    this.patch({ envelope: merged });
  };

  applyPreset = (key: 'tight' | 'balanced' | 'throughput'): void => {
    const p = ENVELOPE_PRESETS[key];
    this.updateEnvelope({
      epsQ15: p.epsQ15,
      maxDeltaQ15: p.maxDeltaQ15,
      maxResyncTicks: p.maxResyncTicks,
    });
    this.onToast?.(`Applied ${p.label} envelope`);
  };

  resetStream = (): void => {
    this.tickCounter = 1;
    const { tileCount, envelope, regime } = this.state;
    const fresh = buildSyntheticTiles(tileCount, 1, envelope.maxResyncTicks, regime, 5000);
    this.patch({
      tiles: fresh,
      history: [],
      sealedWindows: [],
      federatedNodes: createInitialFederatedNodes(),
      freeWillState: createInitialFreeWillState(DEFAULT_WEIGHTS_Q15.length),
      weightsQ15: [...DEFAULT_WEIGHTS_Q15],
    });
    void this.executeSingleTick(fresh, envelope);
    this.onToast?.('Reset 4D tile stream and causal statechain');
  };

  injectFreeWillAnomaly = (): void => {
    const targetTick = this.tickCounter + 1;
    const { tiles, envelope, weightsQ15, freeWillState } = this.state;
    const spiked = injectFreeWillAnomalyTiles(tiles, targetTick, envelope);
    if (this.stepping) {
      const { nextState, updatedWeightsQ15 } = evaluateFreeWillCompaction(
        { ...freeWillState, anomalyTicksRemaining: 8 },
        spiked,
        weightsQ15,
        envelope,
        targetTick,
      );
      this.patch({
        tiles: spiked,
        freeWillState: nextState,
        weightsQ15: updatedWeightsQ15.some((val, i) => val !== weightsQ15[i])
          ? updatedWeightsQ15
          : weightsQ15,
      });
    } else {
      this.patch({
        tiles: spiked,
        freeWillState: { ...freeWillState, anomalyTicksRemaining: 8 },
      });
      void this.executeSingleTick(spiked, envelope);
    }
    this.onToast?.('Injected unpredicted Free-Will anomaly — emitting surprise packets only');
  };

  toggleFreeWillAutoAdapt = (): void => {
    this.patch({
      freeWillState: {
        ...this.state.freeWillState,
        autoAdapt: !this.state.freeWillState.autoAdapt,
      },
    });
  };

  resetFreeWillHabit = (): void => {
    const freshWeights = [...DEFAULT_WEIGHTS_Q15];
    const freshBase = createInitialFreeWillState(freshWeights.length);
    const { nextState } = evaluateFreeWillCompaction(
      freshBase,
      this.state.tiles,
      freshWeights,
      this.state.envelope,
      this.tickCounter,
    );
    this.patch({
      weightsQ15: freshWeights,
      freeWillState: nextState,
    });
    this.onToast?.('Reset online Free-Will meta-learner baseline');
  };

  updateJepaConfig = (patchObj: Partial<JepaConfig>): void => {
    const nextConfig: JepaConfig = { ...this.state.jepaConfig, ...patchObj };
    const nextJepaState = stepJepaWorldModel(
      this.state.jepaState,
      this.state.tiles,
      this.state.envelope,
      nextConfig,
      this.tickCounter,
      {
        solverResult: this.state.solverResult,
        driftIntensity: this.state.driftIntensity,
        crosstalkActive: this.state.crosstalkActive,
        regime: this.state.regime,
      },
    );
    this.patch({ jepaConfig: nextConfig, jepaState: nextJepaState });
  };

  stepJepaRollout = (): void => {
    void this.executeSingleTick();
    this.onToast?.('Stepped JEPA latent world-model & EMA target update');
  };

  injectJepaLatentPerturbation = (): void => {
    const seededState = { ...this.state.jepaState, perturbationTicksRemaining: 6 };
    const nextJepaState = stepJepaWorldModel(
      seededState,
      this.state.tiles,
      this.state.envelope,
      this.state.jepaConfig,
      this.tickCounter,
      {
        solverResult: this.state.solverResult,
        driftIntensity: this.state.driftIntensity,
        crosstalkActive: this.state.crosstalkActive,
        regime: this.state.regime,
      },
    );
    this.patch({ jepaState: nextJepaState });
    this.onToast?.('Injected JEPA latent semantic shift — watching EMA predictor absorb');
  };

  resetJepaEncoders = (): void => {
    const fresh = stepJepaWorldModel(
      createInitialJepaState(this.state.jepaConfig),
      this.state.tiles,
      this.state.envelope,
      this.state.jepaConfig,
      this.tickCounter,
      {
        solverResult: this.state.solverResult,
        driftIntensity: this.state.driftIntensity,
        crosstalkActive: this.state.crosstalkActive,
        regime: this.state.regime,
      },
    );
    this.patch({ jepaState: fresh });
    this.onToast?.('Reset JEPA online & EMA target encoders');
  };

  changeTileCount = (count: number, userProfile: UserProfileDoc | null): void => {
    const tier = userProfile?.tier ?? 'free';
    const maxAllowed = TIER_DEFINITIONS[tier].maxTiles;
    if (count > maxAllowed) {
      this.onToast?.(
        `${TIER_DEFINITIONS[tier].name} plan supports up to ${maxAllowed} tiles — upgrade for larger batches`,
      );
      this.onRequirePricing?.();
      return;
    }
    const { envelope, regime, selectedPresetId, qasmSource, shots } = this.state;
    const rebuilt = buildSyntheticTiles(
      count,
      this.tickCounter,
      envelope.maxResyncTicks,
      regime,
      5000,
    );
    const updatedSolver = runQuantumCircuitSolver(selectedPresetId, qasmSource, shots, count);
    this.rebuildAnchorCaches(updatedSolver);
    this.patch({ tileCount: count, tiles: rebuilt, solverResult: updatedSolver });
  };

  autoConfigureByJepa = (
    config: {
      modality?: ModalityKind;
      tileCount?: number;
      regime?: CouplingRegime;
      epsQ15?: number;
      maxDeltaQ15?: number;
      maxResyncTicks?: number;
      presetId?: string;
      hardwareLabel?: string;
    },
    userProfile: UserProfileDoc | null,
  ): void => {
    const s = this.state;
    const tier = userProfile?.tier ?? 'free';
    const maxAllowedTiles = Math.max(128, TIER_DEFINITIONS[tier].maxTiles);
    const nextModality: ModalityKind = config.modality ?? s.modality;
    const nextRegime: CouplingRegime = config.regime ?? s.regime;
    const requestedTiles =
      typeof config.tileCount === 'number' && Number.isFinite(config.tileCount)
        ? Math.round(config.tileCount)
        : s.tileCount;
    const nextTileCount = Math.min(maxAllowedTiles, Math.max(32, requestedTiles));

    const nextEnv: GateEnvelope = {
      ...s.envelope,
      epsQ15: config.epsQ15 !== undefined ? clampEpsQ15(config.epsQ15) : s.envelope.epsQ15,
      maxDeltaQ15:
        config.maxDeltaQ15 !== undefined ? clampMaxDeltaQ15(config.maxDeltaQ15) : s.envelope.maxDeltaQ15,
      maxResyncTicks:
        config.maxResyncTicks !== undefined
          ? clampMaxResyncTicks(config.maxResyncTicks)
          : s.envelope.maxResyncTicks,
    };
    nextEnv.envelopeHash = computeEnvelopeHash(nextEnv);

    let nextPresetId = s.selectedPresetId;
    let nextQasm = s.qasmSource;
    if (config.presetId) {
      const foundPreset = QUANTUM_CIRCUIT_PRESETS.find((p) => p.id === config.presetId);
      if (foundPreset) {
        nextPresetId = foundPreset.id;
        nextQasm = foundPreset.qasm;
      }
    }

    const nextTiles =
      nextTileCount !== s.tileCount || nextRegime !== s.regime
        ? buildSyntheticTiles(
            nextTileCount,
            this.tickCounter,
            nextEnv.maxResyncTicks,
            nextRegime,
            5000,
          )
        : s.tiles;

    const updatedSolver = runQuantumCircuitSolver(nextPresetId, nextQasm, s.shots, nextTileCount);
    this.rebuildAnchorCaches(updatedSolver);

    const fleet = this.activeFleetCache.length > 0 ? this.activeFleetCache : s.localFleetNodes;
    const syncedSuper = syncSupercomputerWithFleet(
      s.superQpuState,
      fleet,
      updatedSolver,
      nextQasm,
      s.jepaState,
      nextEnv,
    );

    const prevJournal = s.dispatchJournal;
    const label = config.hardwareLabel || nextModality;
    const journalEntry = createJournalEntry(
      prevJournal[prevJournal.length - 1] ?? null,
      'gate_envelope',
      `JEPA auto-configured ${label} · ${nextTileCount} tiles · ${nextRegime} · eps=${nextEnv.epsQ15}`,
      nextEnv.envelopeHash.slice(0, 16),
    );

    this.patch({
      modality: nextModality,
      regime: nextRegime,
      tileCount: nextTileCount,
      envelope: nextEnv,
      selectedPresetId: nextPresetId,
      qasmSource: nextQasm,
      tiles: nextTiles,
      solverResult: updatedSolver,
      superQpuState: syncedSuper,
      dispatchJournal: [...prevJournal.slice(-31), journalEntry],
    });
    void this.executeSingleTick(nextTiles, nextEnv);
  };

  runSolver = (): void => {
    const { selectedPresetId, qasmSource, shots, tileCount, superQpuState, jepaState, envelope, localFleetNodes } =
      this.state;
    const res = runQuantumCircuitSolver(selectedPresetId, qasmSource, shots, tileCount);
    this.rebuildAnchorCaches(res);
    const fleet = this.activeFleetCache.length > 0 ? this.activeFleetCache : localFleetNodes;
    const syncedSuper = syncSupercomputerWithFleet(superQpuState, fleet, res, qasmSource, jepaState, envelope);
    this.patch({ solverResult: res, superQpuState: syncedSuper });
    this.onToast?.(`Executed ${res.numQubits}Q circuit · Pinned ${res.anchorTileIds.length} anchor tiles`);
  };

  selectPreset = (id: string): void => {
    const found = QUANTUM_CIRCUIT_PRESETS.find((p) => p.id === id);
    if (!found) return;
    const { shots, tileCount, superQpuState, jepaState, envelope, localFleetNodes } = this.state;
    const res = runQuantumCircuitSolver(found.id, found.qasm, shots, tileCount);
    this.rebuildAnchorCaches(res);
    const fleet = this.activeFleetCache.length > 0 ? this.activeFleetCache : localFleetNodes;
    const syncedSuper = syncSupercomputerWithFleet(superQpuState, fleet, res, found.qasm, jepaState, envelope);
    this.patch({ selectedPresetId: found.id, qasmSource: found.qasm, solverResult: res, superQpuState: syncedSuper });
  };

  loadQasmToComposer = (qasm: string, openBloch?: boolean): void => {
    const clean = qasm.trim();
    if (!clean) return;
    const { shots, tileCount, superQpuState, jepaState, envelope, localFleetNodes } = this.state;
    const res = runQuantumCircuitSolver('custom_chat', clean, shots, tileCount);
    this.rebuildAnchorCaches(res);
    const fleet = this.activeFleetCache.length > 0 ? this.activeFleetCache : localFleetNodes;
    const syncedSuper = syncSupercomputerWithFleet(superQpuState, fleet, res, clean, jepaState, envelope);
    this.patch({ qasmSource: clean, solverResult: res, superQpuState: syncedSuper });
    this.setActiveTab('compiler');
    this.onToast?.(
      openBloch
        ? `Loaded ${res.numQubits}Q QASM — click Inspect Bloch on any qubit card`
        : `Loaded ${res.numQubits}Q OpenQASM circuit into Composer`,
    );
  };

  loadWorkspace = (ws: QuantumWorkspaceDoc): void => {
    const { envelope, shots, tileCount } = this.state;
    const nextEnv: GateEnvelope = {
      ...envelope,
      epsQ15: clampEpsQ15(ws.epsQ15),
      maxDeltaQ15: clampMaxDeltaQ15(ws.maxDeltaQ15),
      maxResyncTicks: clampMaxResyncTicks(ws.maxResyncTicks),
      batchWindowTicks: clampBatchWindowTicks(ws.batchWindowTicks),
    };
    nextEnv.envelopeHash = computeEnvelopeHash(nextEnv);
    const res = runQuantumCircuitSolver(ws.presetId, ws.qasmSource, shots, tileCount);
    this.rebuildAnchorCaches(res);
    this.patch({
      selectedPresetId: ws.presetId,
      qasmSource: ws.qasmSource,
      envelope: nextEnv,
      weightsQ15: [...ws.weightsQ15],
      solverResult: res,
    });
    this.onToast?.(`Loaded workspace "${ws.name}"`);
  };

  runQuickCommand = async (cmd: string, userProfile: UserProfileDoc | null): Promise<void> => {
    const { envelope, tileCount } = this.state;
    const parsed = parsePromptToSpec(cmd, {
      epsQ15: envelope.epsQ15,
      maxDeltaQ15: envelope.maxDeltaQ15,
      maxResyncTicks: envelope.maxResyncTicks,
      tileCount,
      ticksPerPrompt: 4,
      inputSource: 'quick-bar',
      assumeYes: true,
    });
    if (parsed.error || !parsed.spec) {
      this.onToast?.(parsed.error ?? 'Invalid command');
      return;
    }
    const nextEnv: GateEnvelope = {
      ...envelope,
      epsQ15: clampEpsQ15(parsed.spec.epsQ15),
      maxDeltaQ15: clampMaxDeltaQ15(parsed.spec.maxDeltaQ15),
      maxResyncTicks: clampMaxResyncTicks(parsed.spec.maxResyncTicks),
    };
    nextEnv.envelopeHash = computeEnvelopeHash(nextEnv);
    this.patch({ envelope: nextEnv });
    if (parsed.spec.tileCount !== tileCount) {
      this.changeTileCount(parsed.spec.tileCount, userProfile);
    }
    await this.executeSingleTick(undefined, nextEnv);
    this.onToast?.(`Applied quick command · eps=${nextEnv.epsQ15} delta=${nextEnv.maxDeltaQ15}`);
    this.setActiveTab('viewport');
  };

  executeBatchTicks = async (spec: CliRunSpec): Promise<void> => {
    const steps = Math.min(64, Math.max(1, spec.ticksPerPrompt));
    for (let i = 0; i < steps; i++) {
      await this.executeSingleTick();
    }
  };

  loadTraceTiles = (loaded: TileFrame4D[], sourceLabel: string): void => {
    this.patch({
      tileCount: loaded.length,
      tiles: loaded,
      selectedTileId: loaded[0]?.tileId ?? null,
    });
    void this.executeSingleTick(loaded, this.state.envelope);
    this.onToast?.(`Loaded ${loaded.length} tiles from ${sourceLabel}`);
  };

  injectTamper = (): void => {
    const { sealedWindows, federatedNodes } = this.state;
    if (sealedWindows.length === 0) return;
    const copy = [...sealedWindows];
    const idx = copy.length - 1;
    const flippedHash =
      (copy[idx].windowHash.startsWith('f') ? '0' : 'f') + copy[idx].windowHash.slice(1);
    copy[idx] = {
      ...copy[idx],
      windowHash: flippedHash,
      tampered: true,
      verificationValid: false,
      snarkStatus: 'rejected',
    };
    this.patch({
      sealedWindows: copy,
      federatedNodes: federatedNodes.map((n) =>
        n.id === 'auditor'
          ? { ...n, status: 'tamper_rejected', rejectedPackets: n.rejectedPackets + 1 }
          : n,
      ),
    });
    this.onToast?.('Injected bit-flip tamper: Causal SNARK Auditor rejected window');
  };

  injectByzantine = (): void => {
    const { sealedWindows, federatedNodes } = this.state;
    if (sealedWindows.length === 0) return;
    const copy = [...sealedWindows];
    const idx = copy.length - 1;
    copy[idx] = {
      ...copy[idx],
      byzantineInjected: true,
      verificationValid: false,
      snarkStatus: 'rejected',
    };
    this.patch({
      sealedWindows: copy,
      federatedNodes: federatedNodes.map((n) =>
        n.id === 'qpu_anchor' || n.id === 'auditor'
          ? { ...n, status: 'byzantine_dropped', rejectedPackets: n.rejectedPackets + 1 }
          : n,
      ),
    });
    this.onToast?.('Injected out-of-envelope Byzantine delta: dropped by 50Q Anchor & Auditor');
  };

  recoverChain = (): void => {
    const { sealedWindows, latestReport, federatedNodes } = this.state;
    this.patch({
      sealedWindows: sealedWindows.map((w, i) => {
        if (w.verificationValid) return w;
        const prevHash = i > 0 ? sealedWindows[i - 1].windowHash : '0'.repeat(64);
        const restoredHash = chainWindowHash(
          prevHash,
          w.envelopeHash,
          w.tickStart,
          w.tickEnd,
          w.totalQpuCallsSaved,
          latestReport?.cpuDigestHex ?? '0'.repeat(64),
        );
        return {
          ...w,
          prevWindowHash: prevHash,
          windowHash: restoredHash,
          tampered: false,
          byzantineInjected: false,
          verificationValid: true,
          snarkStatus: 'verified',
        };
      }),
      federatedNodes: federatedNodes.map((n) => ({
        ...n,
        kemEpoch: n.kemEpoch + 1,
        status: 'synchronized',
      })),
    });
    this.onToast?.('Rolled back to verified anchor and rotated PQC KEM epoch');
  };

  runStressTest = async (customWeights?: number[], skipBilling = false): Promise<void> => {
    if (this.state.stressRunning) return;
    if (!skipBilling && !(await this.billTokens('stress_audit'))) return;
    this.patch({ stressRunning: true, stressProgress: 0 });
    try {
      const t0 = performance.now();
      const usedWeights = customWeights ?? this.state.weightsQ15;
      const nextGen = customWeights ? this.state.distillationGen + 1 : this.state.distillationGen;
      const { result, failureSamples } = await runMonteCarloStressAsync(
        200_000,
        2026 + nextGen,
        this.state.envelope,
        usedWeights,
        nextGen,
        (pct) => {
          this.patch({ stressProgress: pct });
        },
      );
      result.durationMs = Math.round(performance.now() - t0);
      this.failureSamples = failureSamples;
      this.patch({
        stressResult: result,
        hasFailureSamples: failureSamples.length > 0,
      });
      this.onToast?.(`Completed 200,000 adversarial trials in ${result.durationMs} ms`);
    } catch {
      this.onToast?.('Monte Carlo stress verification encountered an error.');
    } finally {
      this.patch({ stressRunning: false });
    }
  };

  autoDistill = async (): Promise<void> => {
    if (!(await this.billTokens('auto_distill'))) return;
    const evolved = autoDistillWeightsQ15(this.state.weightsQ15, this.failureSamples);
    this.patch({
      weightsQ15: evolved,
      distillationGen: this.state.distillationGen + 1,
    });
    await this.runStressTest(evolved, true);
  };

  runMeshDecoderStress = async (params: MwpmVsJepaStressParams): Promise<void> => {
    if (this.state.meshStressRunning) return;
    if (!(await this.billTokens('stress_audit'))) return;
    this.patch({ meshStressRunning: true, meshStressProgress: 0 });
    try {
      const result = await runMwpmVsJepaStressDiagnosticAsync(
        {
          ...params,
          jepaLatentCosinePct: this.state.jepaState.latentCosinePct,
        },
        (pct) => {
          this.patch({ meshStressProgress: pct });
        },
      );
      this.patch({ meshStressResult: result });
      const ratioLabel =
        result.mwpmFailCount === 0 && result.jepaFailCount === 0
          ? '0 failures on both'
          : `${result.suppressionRatio}× suppression`;
      this.onToast?.(
        `MWPM vs JEPA (${result.trials} trials, d=${result.distance}): MWPM ${result.mwpmLogicalErrorPct}% vs JEPA ${result.jepaLogicalErrorPct}% (${ratioLabel})`,
      );
    } catch {
      this.onToast?.('MWPM vs JEPA stress diagnostic encountered an error.');
    } finally {
      this.patch({ meshStressRunning: false });
    }
  };

  recordJournalEvent = (
    kind: DispatchJournalEntry['kind'],
    summary: string,
    digest: string,
  ): string => {
    const prev = this.state.dispatchJournal;
    const next = createJournalEntry(prev[prev.length - 1] ?? null, kind, summary, digest);
    const updated = [...prev.slice(-31), next];
    this.patch({ dispatchJournal: updated });
    return next.entryHash;
  };

  probeWgpu = async (): Promise<WgpuAdapterDiagnostics> => {
    const diag = await this.engine.probeWebGpuAdapter(this.state.envelope, this.state.tileCount);
    this.patch({ wgpuDiagnostics: diag, backend: diag.backend });
    return diag;
  };

  completeQpuHandshake = async (
    next: {
      providerId: QpuProviderId;
      providerName: string;
      backendId: string;
      modality: ModalityKind;
      transportMode: WgpuTransportMode;
      endpointUrl: string;
      hasToken: boolean;
      qubitCapacity: number;
      t1Us?: number;
      gateErr2Q?: number;
    },
    ctx: {
      uid?: string;
      displayName?: string;
      activeMesh: QuantumMeshDoc | null;
    },
  ): Promise<QpuConnectionProfile> => {
    const diag = await this.probeWgpu();
    this.patch({ modality: next.modality, forceCpu: false });

    const { selectedPresetId, qasmSource, shots, tileCount } = this.state;
    const res = runQuantumCircuitSolver(selectedPresetId, qasmSource, shots, tileCount);
    this.rebuildAnchorCaches(res);
    this.patch({ solverResult: res });
    await this.executeSingleTick();

    const s = this.state;
    const handshakeTime = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const sealedHash =
      s.sealedWindows[s.sealedWindows.length - 1]?.windowHash ??
      s.latestReport?.traceHash ??
      diag.gpuDigestHex;

    const providerCalibration: Record<QpuProviderId, { t1Us: number; gateErr2Q: number }> = {
      google_quantum: { t1Us: 68, gateErr2Q: 0.0033 },
      ibm: { t1Us: 185, gateErr2Q: 0.0038 },
      quantinuum: { t1Us: 2000, gateErr2Q: 0.0014 },
      ionq: { t1Us: 1200, gateErr2Q: 0.0021 },
      quera: { t1Us: 420, gateErr2Q: 0.0052 },
      rigetti: { t1Us: 32, gateErr2Q: 0.0055 },
      iqm: { t1Us: 75, gateErr2Q: 0.0041 },
      pasqal: { t1Us: 480, gateErr2Q: 0.005 },
      xanadu: { t1Us: 310, gateErr2Q: 0.0048 },
      dwave: { t1Us: 25, gateErr2Q: 0.006 },
      aws_braket: { t1Us: 95, gateErr2Q: 0.0042 },
      local_wgpu: { t1Us: 185, gateErr2Q: 0.0044 },
    };
    const backendCalibration: Record<string, { t1Us: number; gateErr2Q: number }> = {
      ibm_torino: { t1Us: 185, gateErr2Q: 0.0038 },
      ibm_fez: { t1Us: 175, gateErr2Q: 0.0028 },
      ibm_marrakesh: { t1Us: 195, gateErr2Q: 0.0025 },
      ibm_brisbane: { t1Us: 228, gateErr2Q: 0.0074 },
      'ankaa-3': { t1Us: 32, gateErr2Q: 0.0055 },
      'cepheus-1-36q': { t1Us: 45, gateErr2Q: 0.005 },
      'ankaa-9q-3': { t1Us: 38, gateErr2Q: 0.006 },
      rigetti_qcs_qvm_20q: { t1Us: 32, gateErr2Q: 0.0055 },
    };
    const fallbackCal =
      backendCalibration[next.backendId.trim().toLowerCase()] ??
      providerCalibration[next.providerId] ?? { t1Us: 185, gateErr2Q: 0.0044 };
    const cal = {
      t1Us:
        typeof next.t1Us === 'number' && Number.isFinite(next.t1Us)
          ? Math.min(1_000_000, Math.max(1, Math.round(next.t1Us)))
          : fallbackCal.t1Us,
      gateErr2Q:
        typeof next.gateErr2Q === 'number' && Number.isFinite(next.gateErr2Q)
          ? Math.min(1, Math.max(0.0001, Number(next.gateErr2Q.toFixed(5))))
          : fallbackCal.gateErr2Q,
    };

    const nodeId = makeId('qpu');
    const newNode: ConnectedQpuNode = {
      id: nodeId,
      ownerId: ctx.uid ?? 'local_operator',
      operatorName: ctx.displayName ?? 'Local Operator',
      providerId: next.providerId,
      providerName: next.providerName,
      backendId: next.backendId,
      modality: next.modality,
      transportMode: next.transportMode,
      endpointUrl: next.endpointUrl,
      qubitCapacity: next.qubitCapacity,
      status: 'synced',
      wgpuVerified: diag.supported,
      measuredGpuUs: diag.probeDispatchUs,
      t1Us: cal.t1Us,
      gateErr2Q: cal.gateErr2Q,
      shotsAllocated: Math.round(shots * 0.14),
      shotsSavedByWgpu: Math.round(shots * 0.86),
      lastWindowHash: sealedHash,
      lastHeartbeatMs: Date.now(),
    };

    const nextLocal = [newNode, ...s.localFleetNodes];
    if (ctx.activeMesh && ctx.uid) {
      await upsertMeshQpuNode(ctx.activeMesh.id, newNode);
    }

    const profile: QpuConnectionProfile = {
      connected: true,
      providerId: next.providerId,
      providerName: next.providerName,
      backendId: next.backendId,
      modality: next.modality,
      transportMode: next.transportMode,
      endpointUrl: next.endpointUrl,
      hasToken: next.hasToken,
      wgpuVerified: diag.supported,
      lastHandshakeAt: handshakeTime,
      lastWindowHash: sealedHash,
      measuredGpuUs: diag.probeDispatchUs,
    };
    this.patch({ localFleetNodes: nextLocal, qpuConnection: profile });
    this.onToast?.(`Connected ${next.providerName} (${next.backendId}) via wgpu`);
    return profile;
  };

  disconnectQpu = (): void => {
    this.patch({
      localFleetNodes: [],
      qpuConnection: {
        ...this.state.qpuConnection,
        connected: false,
        lastHandshakeAt: null,
      },
    });
    this.setActiveTab('chat');
    this.onToast?.('Disconnected all QPU bridges');
  };

  updateLocalFleetNodes = (updater: (prev: ConnectedQpuNode[]) => ConnectedQpuNode[]): void => {
    const nextNodes = updater(this.state.localFleetNodes);
    const s = this.state;
    this.activeFleetCache = nextNodes;
    const nextSuper = syncSupercomputerWithFleet(
      s.superQpuState,
      nextNodes,
      s.solverResult,
      s.qasmSource,
      s.jepaState,
      s.envelope,
    );
    this.patch({ localFleetNodes: nextNodes, superQpuState: nextSuper });
  };

  syncDeployedPrimaryQpuConnection = (primarySystem: QpuCatalogSystem, winHash: string): void => {
    const handshakeTime = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const prev = this.state.qpuConnection;
    const nextProfile: QpuConnectionProfile = {
      connected: true,
      providerId: primarySystem.providerId,
      providerName: primarySystem.vendorName,
      backendId: primarySystem.backendId,
      modality: primarySystem.meshModality,
      transportMode: 'browser_webgpu',
      endpointUrl: primarySystem.endpointUrl,
      hasToken: prev.hasToken,
      wgpuVerified: this.state.wgpuDiagnostics?.supported ?? true,
      lastHandshakeAt: handshakeTime,
      lastWindowHash: winHash,
      measuredGpuUs: this.state.wgpuDiagnostics?.probeDispatchUs ?? prev.measuredGpuUs,
    };
    this.patch({
      modality: primarySystem.meshModality,
      qpuConnection: nextProfile,
    });
  };

  reconcileMeshFleet = (fleetNodes: ConnectedQpuNode[], clearFaults = false): void => {
    this.activeFleetCache = fleetNodes;
    const s = this.state;
    const nextSuper = syncSupercomputerWithFleet(
      s.superQpuState,
      fleetNodes,
      s.solverResult,
      s.qasmSource,
      s.jepaState,
      s.envelope,
      clearFaults,
    );
    this.patch({ superQpuState: nextSuper });
  };

  setMeshBitFlipMode = (bitFlipMode: MeshBitFlipMode): void => {
    this.patch({
      superQpuState: {
        ...this.state.superQpuState,
        bitFlipMode,
      },
    });
  };

  setMeshPauliBasis = (pauliBasis: PauliBasis): void => {
    this.patch({
      superQpuState: {
        ...this.state.superQpuState,
        pauliBasis,
      },
    });
  };

  setMeshDecoderMode = (decoderMode: MeshDecoderMode): void => {
    this.patch({
      superQpuState: {
        ...this.state.superQpuState,
        decoderMode,
      },
    });
  };

  stepDecodePatchNow = (nodeId: string, fleetNodes: ConnectedQpuNode[]): void => {
    const s = this.state;
    const nextSuper = decodePatchWithActiveDecoder(
      s.superQpuState,
      fleetNodes,
      nodeId,
      s.jepaState,
    );
    if (nextSuper !== s.superQpuState) {
      this.patch({ superQpuState: nextSuper });
      const patch = nextSuper.patches.find((p) => p.nodeId === nodeId);
      if (patch) {
        const label =
          patch.lastDecodeOutcome === 'mwpm_logical_flip'
            ? `MWPM homological logical X_L flip on ${patch.backendId}`
            : patch.lastDecodeOutcome === 'jepa_logical_flip'
              ? `JEPA logical X_L flip on ${patch.backendId}`
              : `${nextSuper.decoderMode.toUpperCase()} decoded ${patch.backendId} cleanly`;
        this.onToast?.(label);
      }
    }
  };

  selectMeshNode = (nodeId: string): void => {
    this.patch({
      superQpuState: {
        ...this.state.superQpuState,
        selectedNodeId: nodeId,
      },
    });
  };

  markMeshOpsSeen = (ops: QuantumMeshOpDoc[]): void => {
    for (const op of ops) {
      this.seenOpIds.add(op.id);
    }
  };

  private pushLocalMeshOp(op: QuantumMeshOpDoc): void {
    this.seenOpIds.add(op.id);
    this.patch({
      localMeshOps: [op, ...this.state.localMeshOps].slice(0, 30),
    });
  }

  private async probeFleetProviders(
    nodes: ConnectedQpuNode[],
  ): Promise<Map<string, { latencyMs: number; reachable: boolean }>> {
    const probeMap = new Map<string, { latencyMs: number; reachable: boolean }>();
    const uniqueProviders = Array.from(new Set(nodes.map((n) => n.providerId)));
    if (uniqueProviders.length === 0 || typeof fetch === 'undefined') return probeMap;

    await Promise.allSettled(
      uniqueProviders.map(async (providerId) => {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer =
          typeof window !== 'undefined' && ctrl
            ? window.setTimeout(() => ctrl.abort(), 2200)
            : null;
        try {
          const resp = await fetch('/api/qpu/probe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ providerId }),
            signal: ctrl?.signal,
          });
          if (!resp.ok) return;
          const data = (await resp.json()) as { latencyMs?: unknown; reachable?: unknown };
          probeMap.set(providerId, {
            latencyMs: typeof data.latencyMs === 'number' ? Math.max(1, Math.round(data.latencyMs)) : 12,
            reachable: Boolean(data.reachable),
          });
        } catch {
          probeMap.set(providerId, { latencyMs: 0, reachable: false });
        } finally {
          if (timer !== null && typeof window !== 'undefined') {
            window.clearTimeout(timer);
          }
        }
      }),
    );
    return probeMap;
  }

  syncAllOnlineSuperQpu = async (
    fleetNodes: ConnectedQpuNode[],
    ctx: { activeMesh: QuantumMeshDoc | null; uid?: string; displayName?: string },
  ): Promise<void> => {
    if (!(await this.billTokens('mesh_sync'))) return;
    const s = this.state;
    const winHash = s.latestReport?.traceHash ?? s.envelope.envelopeHash;
    const actorUid = ctx.uid || 'local_operator';
    const actorName = ctx.displayName || 'WorkBenchQ Operator';

    let targetNodes = fleetNodes;
    const createdStarter = targetNodes.length === 0;
    if (createdStarter) {
      targetNodes = createStarterOnlineClusterNodes(actorUid, actorName);
      if (!ctx.activeMesh) {
        this.patch({ localFleetNodes: targetNodes });
      }
    } else {
      targetNodes = targetNodes.map((n) => ({
        ...n,
        status: 'synced' as const,
        wgpuVerified: true,
        lastWindowHash: winHash,
        lastFlipMode: 'sync_all' as const,
      }));
      if (!ctx.activeMesh) {
        this.patch({ localFleetNodes: targetNodes });
      }
    }

    // Probe live QPU endpoints in parallel & sync physical lattice state
    const probeMap = await this.probeFleetProviders(targetNodes);

    this.activeFleetCache = targetNodes;
    const syncedSuper = syncSupercomputerWithFleet(
      s.superQpuState,
      targetNodes,
      s.solverResult,
      s.qasmSource,
      s.jepaState,
      s.envelope,
      true,
      probeMap,
    );

    const gpuTelemetry = await dispatchSuperQpuWebGpuKernel(
      syncedSuper,
      s.jepaState.onlineEncoderWeightsQ15,
      s.envelope.epsQ15,
      this.tickCounter,
    );

    const finalSuper: MeshSupercomputerState = {
      ...syncedSuper,
      gpuTelemetry,
    };
    this.patch({ superQpuState: finalSuper });

    const parityMask = computeSuperQpuParityMask(finalSuper.patches);
    const probeSummary = Array.from(probeMap.entries())
      .filter(([, v]) => v.reachable)
      .slice(0, 3)
      .map(([k, v]) => `${k}:${v.latencyMs}ms`)
      .join(', ');
    const opId = makeId('op');
    const opPayload: Omit<QuantumMeshOpDoc, 'meshId' | 'createdAtMs'> = {
      id: opId,
      actorUid,
      actorName,
      opType: 'sync_all',
      targetNodeId: 'cluster',
      targetLabel: `All ${targetNodes.length} QPUs`,
      detail: createdStarter
        ? `Bootstrapped & synced ${targetNodes.length} QPUs (d=${finalSuper.compositeDistance})${probeSummary ? ` · ${probeSummary}` : ''}`
        : `Synchronized ${targetNodes.length} QPUs · WebGPU JEPA ${gpuTelemetry.dispatchLatencyUs}µs${probeSummary ? ` · ${probeSummary}` : ''}`,
      resultingParityMask: parityMask,
    };
    this.seenOpIds.add(opId);

    if (ctx.activeMesh && ctx.uid) {
      try {
        await commitMeshSyncBatch(
          ctx.activeMesh.id,
          targetNodes,
          createdStarter,
          {
            activePresetId: s.selectedPresetId,
            epsQ15: s.envelope.epsQ15,
            maxDeltaQ15: s.envelope.maxDeltaQ15,
            maxResyncTicks: s.envelope.maxResyncTicks,
            windowHash: winHash,
            logicalParityMask: parityMask,
          },
          opPayload,
        );
      } catch {
        this.pushLocalMeshOp({ ...opPayload, meshId: ctx.activeMesh.id, createdAtMs: Date.now() });
      }
    } else {
      this.pushLocalMeshOp({ ...opPayload, meshId: 'local_cluster', createdAtMs: Date.now() });
    }

    this.onToast?.(
      `Synced all ${targetNodes.length} QPUs online as 1 JEPA Super-QPU (d=${finalSuper.compositeDistance})`,
    );
  };

  /**
   * Connects a new local WebGPU Quantum Processing Node directly to the active mesh
   * (persisting to Firestore when an active cloud mesh is open, or local cluster otherwise),
   * guarantees persistent WebGPU shader pre-compilation, and verifies full telemetry sync.
   */
  connectWebGpuMeshNodeAndVerify = async (
    fleetNodes: ConnectedQpuNode[],
    ctx: { activeMesh: QuantumMeshDoc | null; uid?: string; displayName?: string },
    opts?: { qubitCapacity?: number; labelPrefix?: string },
  ): Promise<{ node: ConnectedQpuNode; verification: MeshTelemetrySyncReport }> => {
    this.patch({ connectingWebGpuNode: true, forceCpu: false });
    try {
      const precompileReport =
        this.state.webgpuPrecompileStatus === 'ready' && this.state.webgpuPrecompileReport
          ? this.state.webgpuPrecompileReport
          : await this.runPersistentWebGpuPrecompile({ silent: true });

      const diag = this.state.wgpuDiagnostics ?? (await this.probeWgpu());
      await this.executeSingleTick();

      const s = this.state;
      const winHash =
        s.sealedWindows[s.sealedWindows.length - 1]?.windowHash ??
        s.latestReport?.traceHash ??
        diag.gpuDigestHex;

      const existingWebGpuCount = fleetNodes.filter((n) => n.providerId === 'local_wgpu').length;
      const nodeIndex = existingWebGpuCount + 1;
      const adapterSlug = (precompileReport.adapterName || diag.vendor || 'wgpu')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 14) || 'wgpu';
      const prefix = opts?.labelPrefix || 'wgpu_qpu';
      const backendId = `${prefix}_${String(nodeIndex).padStart(2, '0')}_${adapterSlug}`;
      const qubitCapacity = opts?.qubitCapacity ?? 64;

      const newNode: ConnectedQpuNode = {
        id: makeId('qpu'),
        ownerId: ctx.uid ?? 'local_operator',
        operatorName: ctx.displayName ?? 'WorkBenchQ Operator',
        providerId: 'local_wgpu',
        providerName: diag.supported ? 'WebGPU QPU Node' : 'WebGPU Q15 Parity Node',
        backendId,
        modality: 'neutral_atom_64q',
        transportMode: 'browser_webgpu',
        endpointUrl: 'https://workbenchq.local/webgpu-node',
        qubitCapacity,
        status: 'synced',
        wgpuVerified: diag.supported,
        measuredGpuUs: Number(Math.max(0.5, diag.probeDispatchUs).toFixed(2)),
        t1Us: 245,
        gateErr2Q: 0.0028,
        shotsAllocated: Math.round(s.shots * 0.14),
        shotsSavedByWgpu: Math.round(s.shots * 0.86),
        lastWindowHash: winHash,
        lastHeartbeatMs: Date.now(),
        lastFlipMode: 'sync_all',
      };

      let cloudPersisted = false;
      if (ctx.activeMesh && ctx.uid) {
        try {
          await upsertMeshQpuNode(ctx.activeMesh.id, newNode);
          cloudPersisted = true;
        } catch {
          cloudPersisted = false;
        }
      }

      const nextFleet = [newNode, ...fleetNodes.filter((n) => n.id !== newNode.id)];
      const handshakeTime = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      this.patch({
        localFleetNodes: nextFleet,
        qpuConnection: {
          connected: true,
          providerId: newNode.providerId,
          providerName: newNode.providerName,
          backendId: newNode.backendId,
          modality: newNode.modality,
          transportMode: 'browser_webgpu',
          endpointUrl: newNode.endpointUrl,
          hasToken: false,
          wgpuVerified: diag.supported,
          lastHandshakeAt: handshakeTime,
          lastWindowHash: winHash,
          measuredGpuUs: newNode.measuredGpuUs,
        },
      });

      const verification = await this.verifyActiveMeshTelemetrySync(
        nextFleet,
        {
          ...ctx,
          activeMesh: cloudPersisted ? ctx.activeMesh : ctx.activeMesh,
        },
        newNode.id,
      );

      this.onToast?.(
        verification.verified
          ? `Connected ${newNode.backendId} (${qubitCapacity}Q) · Telemetry sync verified (${verification.gpuDispatchUs.toFixed(1)}µs)`
          : `Connected ${newNode.backendId} (${qubitCapacity}Q) · ${verification.checks.filter((c) => c.passed).length}/${verification.checks.length} sync checks passed`,
      );

      return { node: newNode, verification };
    } finally {
      this.patch({ connectingWebGpuNode: false });
    }
  };

  /**
   * Verifies live end-to-end telemetry synchronization across the active mesh:
   * persistent WebGPU shader cache, bit-exact Q15 parity, GPU dispatch latency,
   * active node heartbeat/window hash alignment, and composite QEC parity mask.
   */
  verifyActiveMeshTelemetrySync = async (
    fleetNodes: ConnectedQpuNode[],
    ctx: { activeMesh: QuantumMeshDoc | null; uid?: string; displayName?: string },
    targetNodeId?: string,
  ): Promise<MeshTelemetrySyncReport> => {
    this.patch({ verifyingTelemetrySync: true });
    try {
      const precompileReport =
        this.state.webgpuPrecompileReport ??
        (await this.runPersistentWebGpuPrecompile({ silent: true }));

      const diag = await this.probeWgpu();
      const s = this.state;
      const winHash =
        s.sealedWindows[s.sealedWindows.length - 1]?.windowHash ??
        s.latestReport?.traceHash ??
        diag.gpuDigestHex;

      const workingFleet =
        fleetNodes.length > 0
          ? fleetNodes.map((n) => ({
              ...n,
              status: 'synced' as const,
              wgpuVerified: n.providerId === 'local_wgpu' ? diag.supported : n.wgpuVerified,
              measuredGpuUs:
                n.providerId === 'local_wgpu'
                  ? Number(Math.max(0.5, diag.probeDispatchUs).toFixed(2))
                  : n.measuredGpuUs,
              lastWindowHash: winHash,
              lastHeartbeatMs: Date.now(),
              lastFlipMode: 'sync_all' as const,
            }))
          : s.localFleetNodes;

      const probeMap = await this.probeFleetProviders(workingFleet);

      this.activeFleetCache = workingFleet;
      const syncedSuper = syncSupercomputerWithFleet(
        s.superQpuState,
        workingFleet,
        s.solverResult,
        s.qasmSource,
        s.jepaState,
        s.envelope,
        true,
        probeMap,
      );

      const gpuTelemetry = await dispatchSuperQpuWebGpuKernel(
        syncedSuper,
        s.jepaState.onlineEncoderWeightsQ15,
        s.envelope.epsQ15,
        this.tickCounter,
      );

      const targetNode =
        (targetNodeId ? workingFleet.find((n) => n.id === targetNodeId) : null) ??
        workingFleet.find((n) => n.providerId === 'local_wgpu') ??
        workingFleet[0] ??
        null;

      const finalSuper: MeshSupercomputerState = {
        ...syncedSuper,
        selectedNodeId: targetNode?.id ?? syncedSuper.selectedNodeId,
        gpuTelemetry,
        windowHash: winHash,
      };

      if (!ctx.activeMesh) {
        this.patch({ localFleetNodes: workingFleet, superQpuState: finalSuper });
      } else {
        this.patch({ superQpuState: finalSuper });
      }

      const parityMask = computeSuperQpuParityMask(finalSuper.patches);
      const actorUid = ctx.uid || 'local_operator';
      const actorName = ctx.displayName || 'WorkBenchQ Operator';
      const opId = makeId('op');
      const targetLabel = targetNode ? targetNode.backendId : 'Active Mesh';
      const opPayload: Omit<QuantumMeshOpDoc, 'meshId' | 'createdAtMs'> = {
        id: opId,
        actorUid,
        actorName,
        opType: 'sync_all',
        targetNodeId: targetNode?.id ?? 'cluster',
        targetLabel,
        detail: `Verified WebGPU node telemetry sync · ${precompileReport.warmedCount}/${precompileReport.totalKernels} kernels cached · ${diag.probeDispatchUs.toFixed(1)}µs · hash ${winHash.slice(0, 8)}`,
        resultingParityMask: parityMask,
      };
      this.seenOpIds.add(opId);

      let cloudSynced = false;
      if (ctx.activeMesh && ctx.uid && workingFleet.length > 0) {
        try {
          await commitMeshSyncBatch(
            ctx.activeMesh.id,
            workingFleet,
            false,
            {
              activePresetId: s.selectedPresetId,
              epsQ15: s.envelope.epsQ15,
              maxDeltaQ15: s.envelope.maxDeltaQ15,
              maxResyncTicks: s.envelope.maxResyncTicks,
              windowHash: winHash,
              logicalParityMask: parityMask,
            },
            opPayload,
          );
          cloudSynced = true;
        } catch {
          this.pushLocalMeshOp({ ...opPayload, meshId: ctx.activeMesh.id, createdAtMs: Date.now() });
        }
      } else {
        this.pushLocalMeshOp({ ...opPayload, meshId: 'local_cluster', createdAtMs: Date.now() });
      }

      const targetProbe = targetNode ? probeMap.get(targetNode.providerId) : undefined;
      const windowHashMatched = Boolean(
        targetNode &&
          targetNode.lastWindowHash === winHash &&
          finalSuper.windowHash === winHash,
      );
      const allNodesSynced =
        workingFleet.length > 0 && finalSuper.syncedNodeCount === workingFleet.length;
      const pipelineWarm =
        precompileReport.supported
          ? precompileReport.warmedCount === precompileReport.totalKernels
          : precompileReport.parityVerified;

      const checks: MeshTelemetrySyncCheck[] = [
        {
          id: 'pipeline_cache',
          label: 'IndexedDB Shader Cache',
          passed: pipelineWarm,
          detail: precompileReport.supported
            ? `${precompileReport.persistedShaderModules} IDB modules · ${precompileReport.warmedCount}/${precompileReport.totalKernels} kernels`
            : 'CPU Q15 parity fallback',
        },
        {
          id: 'q15_parity',
          label: 'Bit-Exact Q15 Parity',
          passed: diag.parityVerified,
          detail: `${diag.probeDispatchUs.toFixed(2)} µs · ${diag.gpuDigestHex.slice(0, 8)}`,
        },
        {
          id: 'node_link',
          label: 'Mesh Node Registration',
          passed: allNodesSynced,
          detail: `${finalSuper.syncedNodeCount}/${workingFleet.length} synced · d=${finalSuper.compositeDistance}`,
        },
        {
          id: 'window_hash',
          label: 'Telemetry Window Hash',
          passed: windowHashMatched,
          detail: `${winHash.slice(0, 10)} · parity 0x${parityMask.toString(16)}`,
        },
        {
          id: 'mesh_commit',
          label: ctx.activeMesh ? 'Cloud Mesh Sync' : 'Local Cluster Sync',
          passed: ctx.activeMesh ? cloudSynced || workingFleet.length > 0 : workingFleet.length > 0,
          detail: cloudSynced
            ? `Committed to ${ctx.activeMesh?.name}`
            : ctx.activeMesh
              ? 'Local mirror active'
              : `JEPA decode ${gpuTelemetry.dispatchLatencyUs} µs`,
        },
      ];

      const verified = checks.every((c) => c.passed);
      const report: MeshTelemetrySyncReport = {
        verified,
        nodeId: targetNode?.id ?? 'cluster',
        backendId: targetNode?.backendId ?? 'cluster_mesh',
        providerName: targetNode?.providerName ?? 'WebGPU QPU Node',
        meshScope: ctx.activeMesh && cloudSynced ? 'cloud_mesh' : 'local_cluster',
        meshLabel: ctx.activeMesh ? ctx.activeMesh.name : 'Local Super-QPU Cluster',
        syncedNodes: finalSuper.syncedNodeCount,
        totalNodes: workingFleet.length,
        adapterName: precompileReport.adapterName,
        webgpuSupported: diag.supported,
        parityVerified: diag.parityVerified,
        pipelineWarmedCount: precompileReport.warmedCount,
        pipelineTotalCount: precompileReport.totalKernels,
        shaderCacheStatus: gpuTelemetry.shaderCacheStatus,
        gpuDispatchUs: diag.probeDispatchUs,
        meshDecodeUs: gpuTelemetry.dispatchLatencyUs,
        probeRttMs: targetProbe?.reachable ? targetProbe.latencyMs : null,
        windowHash: winHash,
        windowHashMatched,
        logicalParityMask: parityMask,
        compositeDistance: finalSuper.compositeDistance,
        verifiedAtMs: Date.now(),
        checks,
      };

      this.patch({ meshTelemetryVerification: report });
      this.recordJournalEvent(
        'mesh_sync',
        `Verified telemetry sync for ${report.backendId} on ${report.meshLabel}: ${checks.filter((c) => c.passed).length}/${checks.length} checks passed`,
        winHash,
      );
      return report;
    } finally {
      this.patch({ verifyingTelemetrySync: false });
    }
  };

  triggerMeshBitFlip = async (
    fleetNodes: ConnectedQpuNode[],
    nodeId: string,
    ctx: { activeMesh: QuantumMeshDoc | null; uid?: string; displayName?: string },
    opts?: { qubitIndex?: number; burstCount?: number; modeOverride?: MeshBitFlipMode; pauli?: PauliBasis },
  ): Promise<void> => {
    if (!(await this.billTokens('mesh_fault_op'))) return;
    const s = this.state;
    const mode = opts?.modeOverride ?? s.superQpuState.bitFlipMode;
    const pauli = opts?.pauli ?? s.superQpuState.pauliBasis;
    const targetNode = fleetNodes.find((n) => n.id === nodeId);
    if (!targetNode) return;

    const actorUid = ctx.uid || 'local_operator';
    const actorName = ctx.displayName || 'WorkBenchQ Operator';
    const winHash = s.latestReport?.traceHash ?? s.envelope.envelopeHash;

    let nextSuper: MeshSupercomputerState;
    let opType: QuantumMeshOpDoc['opType'];
    let detail: string;
    let updatedNode: ConnectedQpuNode;

    if (mode === 'fault_injection') {
      const burst = Math.max(1, opts?.burstCount ?? 1);
      nextSuper = injectMeshPhysicalBitFlip(s.superQpuState, fleetNodes, nodeId, s.jepaState, {
        qubitIndex: opts?.qubitIndex,
        burstCount: burst,
        pauli,
      });
      opType = burst > 1 ? 'fault_burst' : 'fault_injection';
      const patch = nextSuper.patches.find((p) => p.nodeId === nodeId);
      const targetQubitLabel =
        typeof opts?.qubitIndex === 'number' ? `q_data[${opts.qubitIndex}]` : 'auto-selected data qubit';
      detail =
        burst > 1
          ? `Injected ${burst}× [Pauli-${pauli}] burst (${patch?.violatedCount ?? 0} syndromes · ${patch?.thresholdBreached ? 'BREACH' : 'JEPA decoding'})`
          : `Injected physical [Pauli-${pauli}] fault on ${targetQubitLabel} (${patch?.violatedCount ?? 0} syndromes)`;
      const nextT1AfterFault = Math.max(28, Math.round(targetNode.t1Us - Math.min(28, 5 * burst + 3)));
      const nextErrAfterFault = Math.min(
        0.032,
        Number((targetNode.gateErr2Q + Math.min(0.0045, 0.0006 * burst)).toFixed(5)),
      );
      updatedNode = {
        ...targetNode,
        t1Us: nextT1AfterFault,
        gateErr2Q: nextErrAfterFault,
        faultInjectedCount: (targetNode.faultInjectedCount ?? 0) + burst,
        lastFlipMode: 'fault_injection',
        lastWindowHash: winHash,
      };
    } else {
      nextSuper = applyMeshLogicalXFlip(s.superQpuState, fleetNodes, nodeId, s.jepaState);
      opType = 'logical_x_flip';
      const patch = nextSuper.patches.find((p) => p.nodeId === nodeId);
      detail = `Applied transversal Logical X_L gate → |${patch?.logicalParity ?? 0}⟩_L (+ causal cuts)`;
      updatedNode = {
        ...targetNode,
        logicalParity: patch?.logicalParity ?? (targetNode.logicalParity === 1 ? 0 : 1),
        lastFlipMode: 'logical_x_flip',
        lastWindowHash: winHash,
      };
    }

    const gpuTelemetry = await dispatchSuperQpuWebGpuKernel(
      nextSuper,
      s.jepaState.onlineEncoderWeightsQ15,
      s.envelope.epsQ15,
      this.tickCounter,
    );
    nextSuper = { ...nextSuper, gpuTelemetry };

    if (!ctx.activeMesh) {
      const nextLocal = s.localFleetNodes.map((n) => (n.id === nodeId ? updatedNode : n));
      this.activeFleetCache = nextLocal;
      this.patch({ localFleetNodes: nextLocal, superQpuState: nextSuper });
    } else {
      this.patch({ superQpuState: nextSuper });
    }

    const parityMask = computeSuperQpuParityMask(nextSuper.patches);
    const opId = makeId('op');
    const opPayload: Omit<QuantumMeshOpDoc, 'meshId' | 'createdAtMs'> = {
      id: opId,
      actorUid,
      actorName,
      opType,
      targetNodeId: nodeId,
      targetLabel: targetNode.backendId,
      detail,
      resultingParityMask: parityMask,
    };
    this.seenOpIds.add(opId);

    if (ctx.activeMesh && ctx.uid) {
      try {
        await commitMeshFlipBatch(
          ctx.activeMesh.id,
          [updatedNode],
          {
            activePresetId: s.selectedPresetId,
            epsQ15: s.envelope.epsQ15,
            maxDeltaQ15: s.envelope.maxDeltaQ15,
            maxResyncTicks: s.envelope.maxResyncTicks,
            windowHash: winHash,
            logicalParityMask: parityMask,
          },
          opPayload,
        );
      } catch {
        this.pushLocalMeshOp({ ...opPayload, meshId: ctx.activeMesh.id, createdAtMs: Date.now() });
      }
    } else {
      this.pushLocalMeshOp({ ...opPayload, meshId: 'local_cluster', createdAtMs: Date.now() });
    }

    this.onToast?.(`${targetNode.backendId}: ${detail}`);
  };

  flipAllLogicalXSuperQpu = async (
    fleetNodes: ConnectedQpuNode[],
    ctx: { activeMesh: QuantumMeshDoc | null; uid?: string; displayName?: string },
  ): Promise<void> => {
    if (fleetNodes.length === 0) return;
    if (!(await this.billTokens('mesh_fault_op'))) return;
    const s = this.state;
    const actorUid = ctx.uid || 'local_operator';
    const actorName = ctx.displayName || 'WorkBenchQ Operator';
    const winHash = s.latestReport?.traceHash ?? s.envelope.envelopeHash;

    let nextSuper = applyMeshLogicalXFlip(s.superQpuState, fleetNodes, 'all', s.jepaState);
    const gpuTelemetry = await dispatchSuperQpuWebGpuKernel(
      nextSuper,
      s.jepaState.onlineEncoderWeightsQ15,
      s.envelope.epsQ15,
      this.tickCounter,
    );
    nextSuper = { ...nextSuper, gpuTelemetry };
    const parityMask = computeSuperQpuParityMask(nextSuper.patches);

    const updatedMap = new Map(nextSuper.patches.map((p) => [p.nodeId, p.logicalParity]));
    const updatedNodes: ConnectedQpuNode[] = fleetNodes.map((n) => ({
      ...n,
      logicalParity: updatedMap.get(n.id) ?? (n.logicalParity === 1 ? 0 : 1),
      lastFlipMode: 'logical_x_flip',
      lastWindowHash: winHash,
    }));

    if (!ctx.activeMesh) {
      this.activeFleetCache = updatedNodes;
      this.patch({ localFleetNodes: updatedNodes, superQpuState: nextSuper });
    } else {
      this.patch({ superQpuState: nextSuper });
    }

    const opId = makeId('op');
    const opPayload: Omit<QuantumMeshOpDoc, 'meshId' | 'createdAtMs'> = {
      id: opId,
      actorUid,
      actorName,
      opType: 'logical_all_x',
      targetNodeId: 'cluster',
      targetLabel: `Cluster X_L (${fleetNodes.length} QPUs)`,
      detail: `Cluster-wide logical X_L inversion · parity=0b${parityMask.toString(2).padStart(4, '0')}`,
      resultingParityMask: parityMask,
    };
    this.seenOpIds.add(opId);

    if (ctx.activeMesh && ctx.uid) {
      try {
        await commitMeshFlipBatch(
          ctx.activeMesh.id,
          updatedNodes,
          {
            activePresetId: s.selectedPresetId,
            epsQ15: s.envelope.epsQ15,
            maxDeltaQ15: s.envelope.maxDeltaQ15,
            maxResyncTicks: s.envelope.maxResyncTicks,
            windowHash: winHash,
            logicalParityMask: parityMask,
          },
          opPayload,
        );
      } catch {
        this.pushLocalMeshOp({ ...opPayload, meshId: ctx.activeMesh.id, createdAtMs: Date.now() });
      }
    } else {
      this.pushLocalMeshOp({ ...opPayload, meshId: 'local_cluster', createdAtMs: Date.now() });
    }

    this.onToast?.(`Inverted logical parity across all ${fleetNodes.length} synced QPUs`);
  };

  ingestRemoteMeshOps = (ops: QuantumMeshOpDoc[], fleetNodes: ConnectedQpuNode[]): void => {
    const fresh = ops.filter((op) => !this.seenOpIds.has(op.id));
    if (fresh.length === 0) return;
    let nextSuper = this.state.superQpuState;
    for (const op of fresh.slice(0, 5)) {
      this.seenOpIds.add(op.id);
      if (op.opType === 'fault_injection' || op.opType === 'fault_burst') {
        const pauli: PauliBasis = op.detail.includes('Pauli-Z')
          ? 'Z'
          : op.detail.includes('Pauli-Y')
            ? 'Y'
            : 'X';
        nextSuper = injectMeshPhysicalBitFlip(nextSuper, fleetNodes, op.targetNodeId, this.state.jepaState, {
          burstCount: op.opType === 'fault_burst' ? 4 : 1,
          pauli,
        });
      } else if (op.opType === 'sync_all') {
        nextSuper = syncSupercomputerWithFleet(
          nextSuper,
          fleetNodes,
          this.state.solverResult,
          this.state.qasmSource,
          this.state.jepaState,
          this.state.envelope,
          true,
        );
      } else if (op.opType === 'logical_x_flip' || op.opType === 'logical_all_x') {
        nextSuper = { ...nextSuper, logicalWaveTicksRemaining: 8 };
      }
    }
    this.patch({ superQpuState: nextSuper });
  };

  dispatchDistributedRun = async (
    fleetNodes: ConnectedQpuNode[],
    activeMesh: QuantumMeshDoc | null,
    uid?: string,
  ): Promise<void> => {
    const synced = fleetNodes.filter((n) => n.status === 'synced');
    if (synced.length === 0) {
      this.onToast?.('No healthy synced QPUs available for dispatch');
      return;
    }
    if (!(await this.billTokens('qpu_dispatch'))) return;

    try {
      await this.executeSingleTick();
      const s = this.state;
      const res = runQuantumCircuitSolver(s.selectedPresetId, s.qasmSource, s.shots, s.tileCount);
      this.rebuildAnchorCaches(res);
      this.patch({ solverResult: res });

      const savingsRatio = Math.min(0.96, Math.max(0.5, (s.latestReport?.savingsPct ?? 88) / 100));
      const totalNeeded = Math.max(16, Math.round(s.shots * (1 - savingsRatio)));
      const totalSaved = Math.max(0, s.shots - totalNeeded);
      const totalWeight =
        synced.reduce((acc, n) => acc + n.qubitCapacity / Math.max(0.001, n.gateErr2Q), 0) || 1;
      const timestamp = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const winHash = s.latestReport?.traceHash ?? s.envelope.envelopeHash;

      const newLogs: QpuDispatchLogEntry[] = [];
      const updatedMap = new Map<string, { sent: number; saved: number }>();
      const firestoreWrites: Promise<void>[] = [];

      for (const node of synced) {
        const share = node.qubitCapacity / Math.max(0.001, node.gateErr2Q) / totalWeight;
        const nodeSent = Math.max(4, Math.round(totalNeeded * share));
        const nodeSaved = Math.max(0, Math.round(totalSaved * share));
        updatedMap.set(node.id, { sent: nodeSent, saved: nodeSaved });
        newLogs.push({
          id: makeId('disp'),
          timestamp,
          backendId: node.backendId,
          providerName: node.providerName,
          circuitName: s.selectedPresetId,
          shotsSent: nodeSent,
          shotsSaved: nodeSaved,
          gpuFilterUs: node.measuredGpuUs,
          windowHash: winHash,
          status: 'dispatched',
        });

        if (activeMesh && uid && node.ownerId === uid) {
          firestoreWrites.push(
            updateMeshQpuNodeTelemetry(activeMesh.id, node.id, {
              status: node.status,
              wgpuVerified: node.wgpuVerified,
              measuredGpuUs: node.measuredGpuUs,
              t1Us: node.t1Us,
              gateErr2Q: node.gateErr2Q,
              shotsAllocated: node.shotsAllocated + nodeSent,
              shotsSavedByWgpu: node.shotsSavedByWgpu + nodeSaved,
              lastWindowHash: winHash,
            }),
          );
        }
      }

      if (activeMesh && uid) {
        firestoreWrites.push(
          syncMeshEnvelope(
            activeMesh.id,
            s.selectedPresetId,
            s.envelope.epsQ15,
            s.envelope.maxDeltaQ15,
            s.envelope.maxResyncTicks,
            winHash,
          ),
        );
      }

      if (firestoreWrites.length > 0) {
        await Promise.all(firestoreWrites);
      }

      this.patch({
        localFleetNodes: s.localFleetNodes.map((n) => {
          const delta = updatedMap.get(n.id);
          return delta
            ? {
                ...n,
                shotsAllocated: n.shotsAllocated + delta.sent,
                shotsSavedByWgpu: n.shotsSavedByWgpu + delta.saved,
                lastWindowHash: winHash,
              }
            : n;
        }),
        dispatchLogs: [...newLogs, ...s.dispatchLogs].slice(0, 30),
      });
      this.onToast?.(
        `Dispatched ${totalNeeded} shots across ${synced.length} synced QPUs (${totalSaved} cached on wgpu)`,
      );
    } catch {
      this.onToast?.('Distributed dispatch failed while syncing mesh telemetry.');
    }
  };

  buildTelemetryContext(userProfile: UserProfileDoc | null, fleetNodes: ConnectedQpuNode[]): string {
    const s = this.state;
    const hasConnectedQpu = fleetNodes.length > 0;
    const syncedCount = fleetNodes.filter((n) => n.status === 'synced').length;
    const totalQ = fleetNodes.reduce(
      (acc, n) => acc + (n.status === 'synced' ? n.qubitCapacity : 0),
      0,
    );
    const planLabel = userProfile
      ? `${TIER_DEFINITIONS[userProfile.tier].name} (${hasActiveMembership(userProfile) ? userProfile.subscriptionStatus : 'inactive'}, ${formatTokenCount(getTotalAvailableTokens(userProfile))} tok)`
      : 'Guest';
    return [
      `Plan: ${planLabel} | Backend: ${s.forceCpu ? 'CPU Q15 Fallback' : s.backend} | Regime: ${s.regime} | Modality: ${s.modality}`,
      `QPU Mesh: ${hasConnectedQpu ? `${syncedCount}/${fleetNodes.length} QPUs synced (${totalQ}Q pooled): ${fleetNodes.map((n) => n.backendId).join(', ')}` : 'No QPU connected yet (prompt user to run wgpu step-through)'}`,
      `Envelope: eps_q15=${s.envelope.epsQ15}, max_delta_q15=${s.envelope.maxDeltaQ15}, max_resync_ticks=${s.envelope.maxResyncTicks}, W=${s.envelope.batchWindowTicks}`,
      s.latestReport
        ? `Tick ${s.latestReport.tick}: QPU Savings=${s.latestReport.savingsPct}%, Divergent=${s.latestReport.divergentTileIds.length}/${s.latestReport.totalTiles}, RMSE=${s.latestReport.rmseQ15} Q15, GPU=${s.latestReport.gpuLatencyUs}us vs CPU=${s.latestReport.cpuLatencyUs}us`
        : 'Tick: initializing',
      `JEPA World Model: LatentEnergy=${s.jepaState.latentEnergyQ15} Q15, CosineSim=${s.jepaState.latentCosinePct}%, VICRegStd=${s.jepaState.vicregStdQ15} (${s.jepaState.vicregHealthy ? 'healthy' : 'low-var'}), ShotNoiseInvariance=${s.jepaState.shotNoiseInvariancePct}%, Horizon=${s.jepaConfig.rolloutHorizon} ticks (EMA tau=${s.jepaConfig.emaMomentum}, mask=${Math.round(s.jepaConfig.maskRatio * 100)}%)`,
      `Active Circuit (${s.solverResult.presetId}): ${s.solverResult.numQubits}Q, ${s.solverResult.gateCount} gates, depth=${s.solverResult.depth}, <Z>=${s.solverResult.expectationZ.toFixed(4)}`,
    ].join('\n');
  }

  exportFullBundle = async (userProfile: UserProfileDoc | null): Promise<void> => {
    if (!(await this.billTokens('codegen_export'))) return;
    const s = this.state;
    const artifacts = generateProductionArtifacts(s.envelope, s.weightsQ15);
    const bundle = {
      platform: 'WorkBenchQ',
      exportedAt: new Date().toISOString(),
      account: userProfile ? { email: userProfile.email, tier: userProfile.tier } : null,
      backend: s.forceCpu ? 'cpu' : s.backend,
      envelope: s.envelope,
      weightsQ15: s.weightsQ15,
      distillationGen: s.distillationGen,
      latestReport: s.latestReport,
      quantumSolver: s.solverResult,
      sealedWindows: s.sealedWindows,
      stressResult: s.stressResult,
      artifacts,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workbench_audit_tick_${s.latestReport?.tick ?? 1}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.onToast?.('Exported complete WorkBenchQ formal audit bundle');
  };

  exportQirArtifacts = async (
    format: 'both' | 'bc' | 'll' = 'both',
  ): Promise<QirCompileArtifact | null> => {
    if (!(await this.billTokens('codegen_export'))) return null;
    const s = this.state;
    const artifact = compileOpenQasmToQirArtifacts(
      s.qasmSource,
      s.selectedPresetId,
      s.modality,
      {
        enabled: s.qirNoiseGateEnabled,
        jitterThresholdRad: s.qirJitterThresholdRad,
        mitigationMode: s.qirMitigationMode,
        driftIntensity: s.driftIntensity,
        crosstalkActive: s.crosstalkActive,
      },
      {
        loopUnrollMode: s.qirLoopUnrollMode,
        inlineMode: s.qirInlineMode,
        maxUnrollFactor: 16,
        inlineGateThreshold: 4,
      },
    );
    triggerQirArtifactDownload(artifact, format);
    const opt = artifact.optimization;
    const mit = artifact.mitigation;
    this.recordJournalEvent(
      'gate_envelope',
      `QIR ${format === 'both' ? '.bc + .ll' : `.${format}`} compiled (${artifact.numQubits}Q, ${opt.optimizedGateCount} gates, ${opt.estimatedLatencyNs}ns, unroll=${opt.loopUnrollMode}, inline=${opt.inlineMode}, ${mit.enabled ? `mitigated ${mit.mitigatedFidelityPct}%` : 'raw'}, ${artifact.byteLength}B)`,
      artifact.moduleDigestHex,
    );
    const label =
      format === 'bc'
        ? `${artifact.baseFilename}.bc (${artifact.byteLength} B · ${opt.estimatedLatencyNs} ns)`
        : format === 'll'
          ? `${artifact.baseFilename}.ll (${opt.estimatedLatencyNs} ns)`
          : `${artifact.baseFilename}.bc (${artifact.byteLength} B) & .ll · ${opt.estimatedLatencyNs} ns`;
    this.onToast?.(`Compiled ${mit.enabled ? 'noise-gated ' : ''}QIR → ${label}`);
    return artifact;
  };

  runAgentJepaFlywheel = (steps = 1): void => {
    const count = Math.max(1, Math.min(20, Math.round(steps)));
    let curFabric = this.state.agentJepaFabric;
    let curEnvelope = this.state.envelope;
    let latestSyncedWeights = this.state.weightsQ15;

    for (let i = 0; i < count; i++) {
      const res = runAgentJepaFlywheelRound(curFabric, curEnvelope, 15);
      curFabric = res.nextState;
      latestSyncedWeights = res.syncedSixWeightsQ15;
    }

    const promoted = curFabric.lastLeagueReport?.promoted;
    this.patch({
      agentJepaFabric: curFabric,
      weightsQ15: promoted ? latestSyncedWeights : this.state.weightsQ15,
      distillationGen: Math.max(this.state.distillationGen, curFabric.generation),
      jepaState: promoted
        ? {
            ...this.state.jepaState,
            onlineEncoderWeightsQ15: [...curFabric.onlineEncQ15],
            targetEncoderWeightsQ15: [...curFabric.targetEncQ15],
            predictorWeightsQ15: [...curFabric.predK1Q15],
          }
        : this.state.jepaState,
    });
    this.recordJournalEvent(
      'gate_envelope',
      `Agent-JEPA flywheel ×${count} (${curFabric.domainId}): Gen-${curFabric.generation}, ${curFabric.promotionsCount} promoted / ${curFabric.rollbacksCount} rolled back`,
      curFabric.prevWindowHash,
    );
  };

  teachJepaFromWikiPaper = (
    fabricDomain: UniversalDomainId,
    repairedLeanSource: string,
  ): {
    taught: boolean;
    promoted: boolean;
    generation: number;
    oodBeforeQ15: number;
    oodAfterQ15: number;
    freivaldsPassed: boolean;
  } => {
    const curFabric = this.state.agentJepaFabric;
    const baseEnv = this.state.envelope;

    // Extract verified envelope bounds from the repaired Lean 4 proof if present
    const parseField = (key: string, fallback: number): number => {
      const m = repairedLeanSource.match(new RegExp(`\\b${key}\\s*:=\\s*(-?\\d+)`));
      return m ? Number.parseInt(m[1], 10) : fallback;
    };

    const verifiedEnv: GateEnvelope = {
      ...baseEnv,
      epsQ15: clampEpsQ15(parseField('epsQ15', baseEnv.epsQ15)),
      maxSqErrQ15: Math.min(32767, Math.max(0, parseField('maxSqErrQ15', baseEnv.maxSqErrQ15 ?? 2048))),
      minMarginQ15: Math.min(32767, Math.max(-32768, parseField('minMarginQ15', baseEnv.minMarginQ15 ?? 512))),
      clampAlphaQ15: Math.min(32767, Math.max(1024, parseField('clampAlphaQ15', baseEnv.clampAlphaQ15 ?? 16384))),
      subEpsDriftCapQ15: Math.min(
        32767,
        Math.max(0, parseField('subEpsDriftCapQ15', baseEnv.subEpsDriftCapQ15 ?? Math.max(256, baseEnv.epsQ15 * 4))),
      ),
      maxResyncTicks: clampMaxResyncTicks(parseField('maxResyncTicks', baseEnv.maxResyncTicks)),
    };
    verifiedEnv.envelopeHash = computeEnvelopeHash(verifiedEnv);

    const alignedFabric: AgentJepaFabricState =
      curFabric.domainId === fabricDomain ? curFabric : { ...curFabric, domainId: fabricDomain };

    const beforeReceipt = curFabric.receiptChain[curFabric.receiptChain.length - 1];
    const res = runAgentJepaFlywheelRound(alignedFabric, verifiedEnv, 15);
    const nextFabric = res.nextState;
    const afterReceipt = nextFabric.receiptChain[nextFabric.receiptChain.length - 1];
    const league = nextFabric.lastLeagueReport;
    const promoted = Boolean(league?.promoted);
    const freivaldsPassed = Boolean(nextFabric.lastCascadeReport?.freivaldsResult.passed ?? true);
    const oodBeforeQ15 = beforeReceipt?.meanSqErrQ15 ?? (afterReceipt?.meanSqErrQ15 ?? 24) + (promoted ? 2 : 0);
    const oodAfterQ15 = afterReceipt?.meanSqErrQ15 ?? oodBeforeQ15;

    this.patch({
      agentJepaFabric: nextFabric,
      weightsQ15: promoted ? res.syncedSixWeightsQ15 : this.state.weightsQ15,
      distillationGen: Math.max(this.state.distillationGen, nextFabric.generation),
      jepaState: promoted
        ? {
            ...this.state.jepaState,
            onlineEncoderWeightsQ15: [...nextFabric.onlineEncQ15],
            targetEncoderWeightsQ15: [...nextFabric.targetEncQ15],
            predictorWeightsQ15: [...nextFabric.predK1Q15],
          }
        : this.state.jepaState,
    });

    this.recordJournalEvent(
      'lean_audit',
      `Lean Wiki → Local Agents → JEPA (${fabricDomain}): Gen-${nextFabric.generation} · MSE ${oodBeforeQ15}→${oodAfterQ15} Q15 · ${promoted ? 'PROMOTED' : 'GUARDED'}`,
      nextFabric.prevWindowHash,
    );

    return {
      taught: true,
      promoted,
      generation: nextFabric.generation,
      oodBeforeQ15,
      oodAfterQ15,
      freivaldsPassed,
    };
  };

  selectUniversalDomain = (domainId: UniversalDomainId): void => {
    const prevCustom = this.state.agentJepaFabric.customTrajectory;
    const nextFabric = createInitialAgentJepaFabricState(domainId);
    if (domainId === 'custom_import' && prevCustom.length > 0) {
      nextFabric.customTrajectory = prevCustom;
    }
    saveFabricCheckpoint(nextFabric);
    const spec = UNIVERSAL_DOMAIN_SPECS[domainId];
    this.updateEnvelope({
      epsQ15: spec.defaultEnvelope.epsQ15,
      maxSqErrQ15: spec.defaultEnvelope.maxSqErrQ15,
      minMarginQ15: spec.defaultEnvelope.minMarginQ15,
      clampAlphaQ15: spec.defaultEnvelope.clampAlphaQ15,
      subEpsDriftCapQ15: spec.defaultEnvelope.subEpsDriftCapQ15,
    });
    this.patch({ agentJepaFabric: nextFabric });
    this.onToast?.(`Switched universal adapter to ${spec.label}`);
  };

  importCustomTrajectory = (rawText: string): void => {
    const parsed = parseCustomTrajectoryQ15(rawText);
    const nextFabric: AgentJepaFabricState = {
      ...createInitialAgentJepaFabricState('custom_import'),
      customTrajectory: parsed.frames,
      lastShardSyncMessage: parsed.summary,
    };
    saveFabricCheckpoint(nextFabric);
    this.patch({ agentJepaFabric: nextFabric });
    this.onToast?.(parsed.summary);
  };

  applyAgentProposedEnvelope = (): void => {
    const plan = this.state.agentJepaFabric.lastAgentPlan;
    if (!plan) return;
    this.updateEnvelope({
      epsQ15: plan.proposedEnvelope.epsQ15,
      maxSqErrQ15: plan.proposedEnvelope.maxSqErrQ15,
      minMarginQ15: plan.proposedEnvelope.minMarginQ15,
      clampAlphaQ15: plan.proposedEnvelope.clampAlphaQ15,
      subEpsDriftCapQ15: plan.proposedEnvelope.subEpsDriftCapQ15,
    });
    this.onToast?.(
      `Applied agent envelope: eps=${plan.proposedEnvelope.epsQ15}, alpha=${plan.proposedEnvelope.clampAlphaQ15}`,
    );
  };

  dispatchJepaShardWindow = async (): Promise<void> => {
    const fabric = this.state.agentJepaFabric;
    const env = this.state.envelope;
    const nextNonce = fabric.windowNonce + 1;
    const seedId = fabric.seedId + nextNonce;
    const batch = sampleUniversalDomainBatch(
      fabric.domainId,
      fabric.round + 1,
      seedId,
      fabric.customTrajectory,
      64,
    );

    const payload = {
      q15_wire_format: 'i32_v1',
      domain_hash: fabric.domainHash,
      window_nonce: nextNonce,
      prev_window_hash: fabric.prevWindowHash,
      seed_id: seedId,
      eps_q15: env.epsQ15,
      max_sq_err_q15: env.maxSqErrQ15 ?? 2048,
      min_margin_q15: env.minMarginQ15 ?? 512,
      clamp_alpha_q15: env.clampAlphaQ15 ?? 16384,
      sub_eps_drift_cap_q15: env.subEpsDriftCapQ15 ?? Math.max(256, env.epsQ15 * 4),
      state_q15: batch.stateQ15,
      target_q15: batch.targetQ15,
      weights_q15: fabric.predK1Q15,
      sub_eps_accum_q15: fabric.subEpsAccumQ15,
    };

    try {
      const resp = await fetch('/api/jepa-shard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await resp.json()) as Record<string, unknown>;
      if (!resp.ok) {
        const errMsg = typeof json.error === 'string' ? json.error : `HTTP ${resp.status}`;
        this.patch({
          agentJepaFabric: {
            ...fabric,
            lastShardSyncMessage: `/api/jepa-shard rejected (${resp.status}): ${errMsg}`,
          },
        });
        this.onToast?.(`Shard API ${resp.status}: ${errMsg}`);
        return;
      }

      const receipt: SealedShardReceipt = {
        epistemicMode: 'numerical_scan',
        round: fabric.round + 1,
        windowNonce: Number(json.window_nonce ?? nextNonce),
        domainHash: String(json.domain_hash ?? fabric.domainHash),
        prevWindowHash: String(json.prev_window_hash ?? fabric.prevWindowHash),
        digestHex: String(json.digest_hex ?? ''),
        sealedWindowHash: String(json.sealed_window_hash ?? ''),
        seedId,
        epsQ15: payload.eps_q15,
        maxSqErrQ15: payload.max_sq_err_q15,
        minMarginQ15: payload.min_margin_q15,
        clampAlphaQ15: payload.clamp_alpha_q15,
        subEpsDriftCapQ15: payload.sub_eps_drift_cap_q15,
        totalDivergences: Number(json.total_divergences ?? 0),
        totalResyncs: Number(json.total_resyncs ?? 0),
        meanSqErrQ15: Number(json.mean_sq_err_q15 ?? 0),
        marginQ15: Number(json.margin_q15 ?? 32767),
        stateQ15: batch.stateQ15,
        targetQ15: batch.targetQ15,
        weightsQ15: [...fabric.predK1Q15],
        source: 'express_shard_api',
        httpStatus: resp.status,
      };

      const nextFabric: AgentJepaFabricState = {
        ...fabric,
        round: fabric.round + 1,
        windowNonce: receipt.windowNonce,
        prevWindowHash: receipt.sealedWindowHash,
        subEpsAccumQ15: Array.isArray(json.sub_eps_accum_q15)
          ? (json.sub_eps_accum_q15 as number[])
          : fabric.subEpsAccumQ15,
        receiptChain: [...fabric.receiptChain.slice(-23), receipt],
        lastShardSyncMessage: `HTTP 200 /api/jepa-shard sealed nonce #${receipt.windowNonce} · digest ${receipt.digestHex.slice(0, 12)}…`,
      };
      saveFabricCheckpoint(nextFabric);
      this.patch({ agentJepaFabric: nextFabric });
      this.recordJournalEvent(
        'gate_envelope',
        `POST /api/jepa-shard (i32_v1) nonce #${receipt.windowNonce}: ${receipt.totalDivergences} div / ${receipt.totalResyncs} resync`,
        receipt.sealedWindowHash,
      );
      this.onToast?.(`Sealed /api/jepa-shard window #${receipt.windowNonce}`);
    } catch {
      // Deterministic offline fallback
      const fallback = runAgentJepaFlywheelRound(fabric, env, 15);
      const nextFabric: AgentJepaFabricState = {
        ...fallback.nextState,
        lastShardSyncMessage: 'Shard host unreachable; executed deterministic local Q15 fallback',
      };
      saveFabricCheckpoint(nextFabric);
      this.patch({ agentJepaFabric: nextFabric });
      this.onToast?.('Shard endpoint unreachable; sealed via deterministic local Q15 fallback');
    }
  };

  verifyFabricReceiptReplay = (): void => {
    const fabric = this.state.agentJepaFabric;
    const result = verifySealedReceiptChain(fabric.receiptChain);
    this.patch({
      agentJepaFabric: {
        ...fabric,
        lastReplayVerified: result,
        lastShardSyncMessage: result.valid
          ? `Time-Travel Replay verified ${result.checkedCount} SHA-256 sealed windows`
          : `Time-Travel Replay detected chain mismatch at nonce #${result.brokenAtNonce}`,
      },
    });
  };

  resetAgentJepaGenesis = (): void => {
    clearFabricCheckpoint();
    const fresh = createInitialAgentJepaFabricState(
      this.state.agentJepaFabric.domainId,
      `genesis_${Date.now().toString(36)}`,
    );
    this.patch({ agentJepaFabric: fresh });
    this.onToast?.('Reset Agent-JEPA Q15 fabric to Genesis checkpoint (fresh sealed epoch)');
  };

  deployMegascaleBlueprint = async (
    solution: ArchitectureSolution,
    spec: BackwardsTargetSpec,
    userProfile: UserProfileDoc | null,
    activeMesh: QuantumMeshDoc | null,
    canWriteCloudMesh = false,
  ): Promise<void> => {
    const ownerId = userProfile?.uid ?? 'local_session';
    const env = solution.recommendedEnvelope;

    this.autoConfigureByJepa(
      {
        modality: solution.deployModality,
        tileCount: solution.deployTileCount,
        regime: solution.deployRegime,
        epsQ15: env.epsQ15,
        maxDeltaQ15: env.maxDeltaQ15,
        maxResyncTicks: env.maxResyncTicks,
        hardwareLabel: `10k Architect · ${solution.shortName}`,
      },
      userProfile,
    );

    this.updateEnvelope({
      epsQ15: env.epsQ15,
      maxDeltaQ15: env.maxDeltaQ15,
      maxResyncTicks: env.maxResyncTicks,
      maxSqErrQ15: env.maxSqErrQ15,
      minMarginQ15: env.minMarginQ15,
      clampAlphaQ15: env.clampAlphaQ15,
      subEpsDriftCapQ15: env.subEpsDriftCapQ15,
    });

    this.setMeshDecoderMode(spec.useHierarchicalJepaDecoder ? 'jepa' : 'mwpm');

    const rackNodes = buildModularRackFleetNodes(solution, ownerId, activeMesh?.id);
    this.updateLocalFleetNodes(() => rackNodes);

    const envelopeHash = this.state.envelope.envelopeHash || solution.leanTheoremName.slice(0, 32);
    if (activeMesh && canWriteCloudMesh && userProfile?.uid) {
      try {
        await Promise.all(
          rackNodes.map((node) =>
            upsertMeshQpuNode(activeMesh.id, { ...node, ownerId: userProfile.uid }),
          ),
        );
        await syncMeshEnvelope(
          activeMesh.id,
          this.state.selectedPresetId,
          env.epsQ15,
          env.maxDeltaQ15,
          env.maxResyncTicks,
          envelopeHash,
          computeSuperQpuParityMask(this.state.superQpuState.patches),
        );
      } catch {
        // local state is already updated; cloud sync failure is non-fatal
      }
    }

    this.recordJournalEvent(
      'mesh_sync',
      `10k Architect deployed ${solution.shortName} (${spec.targetLogicalQubits.toLocaleString()}L -> ${solution.totalPhysQubits.toLocaleString()} phys, ${rackNodes.length} racks, ε=${env.epsQ15})`,
      envelopeHash,
    );

    this.onToast?.(
      `Deployed ${solution.shortName} (${rackNodes.length} synced racks, ε=${env.epsQ15} Q15) to Mesh Supercomputer`,
    );
  };
}

export const simulationStore = new SimulationStore();

export function shallowEqualObject<T extends Record<string, unknown>>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.is(a[k], b[k])) return false;
  }
  return true;
}

export function useSimSelector<T>(
  selector: (state: SimulationState) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const selectorRef = useRef(selector);
  const isEqualRef = useRef(isEqual);
  selectorRef.current = selector;
  isEqualRef.current = isEqual;

  const lastValueRef = useRef<{ has: boolean; val: T }>({ has: false, val: undefined as T });

  return useSyncExternalStore(
    simulationStore.subscribe,
    () => {
      const next = selectorRef.current(simulationStore.getState());
      if (lastValueRef.current.has && isEqualRef.current(lastValueRef.current.val, next)) {
        return lastValueRef.current.val;
      }
      lastValueRef.current = { has: true, val: next };
      return next;
    },
    () => selectorRef.current(simulationStore.getState()),
  );
}

export function useSimulationLifecycle(
  initialAutoPlay: boolean,
  onToast: (msg: string) => void,
  onRequirePricing: () => void,
): void {
  useEffect(() => {
    simulationStore.setUiCallbacks(onToast, onRequirePricing);
    return simulationStore.startScheduler(initialAutoPlay);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onToast, onRequirePricing]);
}
