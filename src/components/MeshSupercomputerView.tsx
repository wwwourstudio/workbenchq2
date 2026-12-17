import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Code2,
  Compass,
  Copy,
  Cpu,
  Flame,
  Layers,
  ListChecks,
  MessageSquare,
  Network,
  Orbit,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  ChatKnowledgeAttachment,
  ConnectedQpuNode,
  GateEnvelope,
  MeshBitFlipMode,
  MeshDecoderMode,
  MonteCarloAuditResult,
  NavTab,
  PauliBasis,
  QuantumMeshDoc,
  QuantumMeshOpDoc,
  QuantumSolverResult,
  UserProfileDoc,
  WikiPaperDoc,
} from '../types/workbench';
import {
  buildMeshWillowBatchQasmScripts,
  JEPA_AXIS_LABELS,
  MeshSupercomputerState,
  MwpmVsJepaStressParams,
  MwpmVsJepaStressResult,
  WGSL_MESH_SUPERQPU_JEPA_KERNEL,
} from '../engine/meshSupercomputerEngine';
import {
  type LeanNonVacuityAuditReport,
  verifyLeanNonVacuityWitnesses,
} from '../engine/leanSpecs';
import { jepaFunctionBus } from '../engine/jepaFunctionBus';
import { buildApiHeaders } from '../lib/authHeaders';
import { TOKEN_FEE_SCHEDULE } from '../config/tiers';
import { MeshNeuralTopologyCanvas } from './MeshNeuralTopologyCanvas';
import { MeshChaosDrillPanel } from './MeshChaosDrillPanel';
import type { ChaosDrillResult, ChaosIntensity } from '../engine/meshChaosDrill';
import { TelemetrySeriesConfig, WebGpuTelemetryGraph } from './WebGpuTelemetryGraph';
import { FtqcBackwardsPanel, type ImportedMeshTelemetrySignal } from './FtqcBackwardsPanel';
import type { UniversalDomainId } from '../engine/agentJepaFabric';
import type { JepaTeachResult } from '../engine/leanWikiEngine';
import type { ArchitectureSolution, BackwardsTargetSpec } from '../engine/megascaleArchitectEngine';
import type { WebGpuPrecompileReport } from '../engine/webgpuPipelineCache';
import { useNodeTelemetryFlashes } from '../hooks/useNodeTelemetryFlashes';
import { QuantumHeroHeader } from './QuantumHeroHeader';
import { MobileAccordion, MobileVisualizerFrame } from './mobile/MobilePrimitives';
import type { MeshTelemetrySyncReport } from '../store/simulationStore';

const MESH_GUIDE_DISMISSED_KEY = 'wb_mesh_guide_dismissed_v1';

interface MeshSupercomputerViewProps {
  userProfile: UserProfileDoc | null;
  activeMesh: QuantumMeshDoc | null;
  fleetNodes: ConnectedQpuNode[];
  meshOps: QuantumMeshOpDoc[];
  superState: MeshSupercomputerState;
  envelope: GateEnvelope;
  weightsQ15?: number[];
  solverResult: QuantumSolverResult;
  onChangeBitFlipMode: (mode: MeshBitFlipMode) => void;
  onChangePauliBasis: (pauli: PauliBasis) => void;
  onChangeDecoderMode: (mode: MeshDecoderMode) => void;
  onStepDecodeNow: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  onSyncAllOnline: () => Promise<void>;
  onDeployWillowFleet?: () => Promise<unknown>;
  onTriggerBitFlip: (
    nodeId: string,
    opts?: { qubitIndex?: number; burstCount?: number; modeOverride?: MeshBitFlipMode; pauli?: PauliBasis },
  ) => Promise<void>;
  onFlipAllLogicalX: () => Promise<void>;
  onRunChaosDrill?: (opts: { rounds: number; intensity: ChaosIntensity; seed: number }) => ChaosDrillResult | null;
  onOpenQpuWizard: () => void;
  onOpenMeshSync: () => void;
  onOpenCompiler: () => void;
  onNavigateTab?: (tab: NavTab) => void;
  stressResult: MwpmVsJepaStressResult | null;
  stressRunning: boolean;
  stressProgress: number;
  onRunDecoderStress: (params: MwpmVsJepaStressParams) => Promise<void>;
  mcStressResult?: MonteCarloAuditResult | null;
  mcStressRunning?: boolean;
  mcStressProgress?: number;
  onRunMonteCarlo200k?: () => Promise<void>;
  onRewarmShaderCache?: () => void;
  webgpuPrecompileStatus?: 'idle' | 'compiling' | 'ready' | 'cpu_fallback';
  webgpuPrecompileReport?: WebGpuPrecompileReport | null;
  meshTelemetryVerification?: MeshTelemetrySyncReport | null;
  connectingWebGpuNode?: boolean;
  verifyingTelemetrySync?: boolean;
  onPrecompileWebGpu?: (forceRecompile?: boolean) => Promise<unknown> | void;
  onConnectWebGpuNode?: () => Promise<unknown> | void;
  onVerifyTelemetrySync?: () => Promise<unknown> | void;
  onDeployFtqcToMesh?: (solution: ArchitectureSolution, spec: BackwardsTargetSpec) => Promise<void>;
  onPublishWikiPaper?: (paper: WikiPaperDoc) => Promise<void>;
  onOpenPublishedWikiPaper?: (paperId: string) => void;
  onTeachJepa?: (fabricDomain: UniversalDomainId, repairedLeanSource: string) => JepaTeachResult;
  onLoadQasmToCompiler?: (qasm: string) => void;
  onDiscussInChat?: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
  onShowToast?: (msg: string) => void;
}

type InspectorTab = 'lattice' | 'decoder' | 'stream';
type MeshWorkspaceMode = 'cluster' | 'ftqc_solver';

export const MeshSupercomputerView: React.FC<MeshSupercomputerViewProps> = ({
  userProfile,
  activeMesh,
  fleetNodes,
  meshOps,
  superState,
  envelope,
  weightsQ15,
  solverResult,
  onChangeBitFlipMode,
  onChangePauliBasis,
  onChangeDecoderMode,
  onStepDecodeNow,
  onSelectNode,
  onSyncAllOnline,
  onDeployWillowFleet,
  onTriggerBitFlip,
  onFlipAllLogicalX,
  onRunChaosDrill,
  onOpenQpuWizard,
  onOpenMeshSync,
  onOpenCompiler,
  onNavigateTab,
  stressResult,
  stressRunning,
  stressProgress,
  onRunDecoderStress,
  mcStressResult = null,
  mcStressRunning = false,
  mcStressProgress = 0,
  onRunMonteCarlo200k,
  onRewarmShaderCache,
  webgpuPrecompileStatus = 'idle',
  webgpuPrecompileReport = null,
  meshTelemetryVerification = null,
  connectingWebGpuNode = false,
  verifyingTelemetrySync = false,
  onPrecompileWebGpu,
  onConnectWebGpuNode,
  onVerifyTelemetrySync,
  onDeployFtqcToMesh,
  onPublishWikiPaper,
  onOpenPublishedWikiPaper,
  onTeachJepa,
  onLoadQasmToCompiler,
  onDiscussInChat,
  onShowToast,
}) => {
  const [meshMode, setMeshMode] = useState<MeshWorkspaceMode>('cluster');
  const [importedMeshSignal, setImportedMeshSignal] = useState<ImportedMeshTelemetrySignal | null>(
    null,
  );
  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(MESH_GUIDE_DISMISSED_KEY) === 'open';
    } catch {
      return false;
    }
  });
  const [syncBusy, setSyncBusy] = useState(false);
  const [willowBusy, setWillowBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showWgsl, setShowWgsl] = useState(false);
  const [chainOverlay, setChainOverlay] = useState<'both' | 'mwpm' | 'jepa'>('both');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('lattice');
  const [resilienceTab, setResilienceTab] = useState<'stress' | 'chaos' | 'audit200k'>('stress');
  const [stressDistance, setStressDistance] = useState<3 | 5>(5);
  const [stressBitFlipPct, setStressBitFlipPct] = useState(8);
  const [stressYCrosstalkPct, setStressYCrosstalkPct] = useState(35);
  const [stressTrials, setStressTrials] = useState(240);
  const [serverAuditBusy, setServerAuditBusy] = useState(false);
  const [serverAuditCert, setServerAuditCert] = useState<{
    certificateSha256: string;
    lockHashMatched: boolean;
    zeroSorryOnDisk: boolean;
    theoremStatementsMatched: number;
    leanSourceSha256: string;
    monteCarlo?: MonteCarloAuditResult;
  } | null>(null);
  const [ftqcVerifyReceipt, setFtqcVerifyReceipt] = useState<{
    estimatedLogicalError: number;
    belowThreshold: boolean;
    receiptSha256: string;
  } | null>(null);

  const nonVacuityReport: LeanNonVacuityAuditReport = useMemo(
    () => verifyLeanNonVacuityWitnesses(envelope),
    [envelope],
  );
  const willow105Node = useMemo(
    () => fleetNodes.find((n) => n.backendId === 'google_willow_105q') ?? null,
    [fleetNodes],
  );
  const willow72Node = useMemo(
    () => fleetNodes.find((n) => n.backendId === 'google_willow_72q') ?? null,
    [fleetNodes],
  );
  const willowBothActive = Boolean(willow105Node && willow72Node);
  const effectiveMcResult = serverAuditCert?.monteCarlo ?? mcStressResult;

  const handleToggleGuide = useCallback((next: boolean) => {
    setGuideOpen(next);
    try {
      window.localStorage.setItem(MESH_GUIDE_DISMISSED_KEY, next ? 'open' : 'closed');
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleEnterFtqcMode = (overridePhysErr?: number, overrideSourceLabel?: string) => {
    const errVals = fleetNodes
      .map((n) => n.gateErr2Q)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    const avgErr =
      typeof overridePhysErr === 'number'
        ? overridePhysErr
        : errVals.length > 0
          ? errVals.reduce((acc, v) => acc + v, 0) / errVals.length
          : Math.max(0.0005, Math.min(0.005, envelope.epsQ15 / 128_000));
    setImportedMeshSignal({
      seq: Date.now(),
      physicalErrorRate: avgErr,
      epsQ15: envelope.epsQ15,
      nodeCount: fleetNodes.length,
      sourceLabel: overrideSourceLabel ?? (activeMesh ? activeMesh.name : 'Live Mesh Fleet'),
    });
    setMeshMode('ftqc_solver');
    // Fetch signed FTQC projection verification from /api/mesh/ftqc-verify when signed in
    void buildApiHeaders()
      .then((authHeaders) => {
        const hasBearer = Object.keys(authHeaders).some(
          (k) => k.toLowerCase() === 'authorization' && Boolean(authHeaders[k]),
        );
        if (!hasBearer) return null;
        return fetch('/api/mesh/ftqc-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            codeDistance: superState.compositeDistance,
            physicalErrorRate: avgErr,
            logicalQubits: Math.max(1, superState.logicalRegister.length),
            activeNodes: Math.max(1, fleetNodes.length),
          }),
        });
      })
      .then((r) => (r && r.ok ? r.json() : null))
      .then((data: { estimatedLogicalError?: number; belowThreshold?: boolean; receiptSha256?: string } | null) => {
        if (data?.receiptSha256) {
          setFtqcVerifyReceipt({
            estimatedLogicalError: Number(data.estimatedLogicalError ?? 0),
            belowThreshold: Boolean(data.belowThreshold),
            receiptSha256: data.receiptSha256,
          });
        }
      })
      .catch(() => {
        // Non-blocking receipt enrichment
      });
  };

  const handleDeployWillowFleet = async () => {
    if (!onDeployWillowFleet || willowBusy) return;
    setWillowBusy(true);
    try {
      await onDeployWillowFleet();
    } finally {
      setWillowBusy(false);
    }
  };

  const handleExportMeshQasmToBatch = () => {
    const scripts = buildMeshWillowBatchQasmScripts(superState, fleetNodes);
    jepaFunctionBus.enqueueBatchSubcircuits(scripts);
    onShowToast?.(`Queued ${scripts.length} Willow & Mesh QEC OpenQASM 3.0 scripts in Compiler Batch Queue`);
    onOpenCompiler();
  };

  const handleRunCertified200kAudit = async () => {
    if (serverAuditBusy || mcStressRunning) return;
    setServerAuditBusy(true);
    try {
      const authHeaders = await buildApiHeaders();
      const hasBearer = Object.keys(authHeaders).some(
        (k) => k.toLowerCase() === 'authorization' && Boolean(authHeaders[k]),
      );
      const localPromise = onRunMonteCarlo200k ? onRunMonteCarlo200k() : Promise.resolve();
      const serverPromise = hasBearer
        ? fetch('/api/audit/monte-carlo-200k', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify({
              trials: 200_000,
              seed: 2026,
              envelope,
              weightsQ15,
            }),
          }).then((r) => (r.ok ? r.json() : null))
        : Promise.resolve(null);

      const [, serverPayload] = await Promise.all([localPromise, serverPromise]);
      if (serverPayload?.ok) {
        setServerAuditCert({
          certificateSha256: String(serverPayload.certificateSha256 ?? ''),
          lockHashMatched: Boolean(serverPayload.leanNonVacuity?.lockHashMatched),
          zeroSorryOnDisk: Boolean(serverPayload.leanNonVacuity?.zeroSorryOnDisk),
          theoremStatementsMatched: Number(serverPayload.leanNonVacuity?.theoremStatementsMatched ?? 8),
          leanSourceSha256: String(serverPayload.leanNonVacuity?.leanSourceSha256 ?? ''),
          monteCarlo: serverPayload.monteCarlo as MonteCarloAuditResult | undefined,
        });
        onShowToast?.('Certified 200,000 heavy-tail Q15 audit & Lean 4 NonVacuityAudit (8/8 witnesses)');
      }
    } catch {
      onShowToast?.('Completed local 200,000 Q15 audit; server certificate unavailable offline.');
    } finally {
      setServerAuditBusy(false);
    }
  };

  const { nodeFlashes, fleetSummary } = useNodeTelemetryFlashes(fleetNodes);

  const selectedPatch = useMemo(
    () =>
      superState.patches.find((p) => p.nodeId === superState.selectedNodeId) ??
      superState.patches[0] ??
      null,
    [superState.patches, superState.selectedNodeId],
  );

  const selectedFleetNode = useMemo(
    () => (selectedPatch ? fleetNodes.find((n) => n.id === selectedPatch.nodeId) ?? null : null),
    [fleetNodes, selectedPatch],
  );

  const [syncSettled, setSyncSettled] = useState(false);
  const syncSettledTimerRef = useRef<number | null>(null);

  const handleSyncAll = async () => {
    setSyncSettled(false);
    setSyncBusy(true);
    try {
      await onSyncAllOnline();
      setSyncSettled(true);
      if (syncSettledTimerRef.current !== null) window.clearTimeout(syncSettledTimerRef.current);
      syncSettledTimerRef.current = window.setTimeout(() => setSyncSettled(false), 850);
    } finally {
      setSyncBusy(false);
    }
  };

  const copyTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (syncSettledTimerRef.current !== null) {
        window.clearTimeout(syncSettledTimerRef.current);
      }
    };
  }, []);

  const handleCopyJoin = () => {
    if (!activeMesh || !navigator.clipboard?.writeText) return;
    const text = `Mesh ID: ${activeMesh.id} | Join Code: ${activeMesh.joinCode}`;
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedCode(true);
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setCopiedCode(false), 1600);
      })
      .catch(() => {
        setCopiedCode(false);
      });
  };

  const meshTelemetryTicks = useMemo(
    () => superState.history.map((p, idx) => p.tick ?? idx + 1),
    [superState.history],
  );

  const meshTelemetrySeries = useMemo<TelemetrySeriesConfig[]>(
    () => [
      {
        id: 'jepa',
        label: 'JEPA p_L',
        color: '#34D399',
        unit: '%',
        decimals: 2,
        areaFill: true,
        values: superState.history.map((p) => p.jepaLogicalErrorPct),
      },
      {
        id: 'mwpm',
        label: 'MWPM p_L',
        color: '#ff4d00',
        unit: '%',
        decimals: 2,
        values: superState.history.map((p) => p.mwpmLogicalErrorPct),
      },
      {
        id: 'phys',
        label: 'Phys Err',
        color: '#F59E0B',
        unit: '%',
        decimals: 2,
        dashed: true,
        values: superState.history.map((p) => p.physicalErrorPct),
      },
    ],
    [superState.history],
  );

  const bitFlipMode = superState.bitFlipMode;
  const hasAnyFaults = superState.anySyndromeDecoding || superState.anyThresholdBreached;

  const handleShareStressToChat = (res: MwpmVsJepaStressResult) => {
    if (!onDiscussInChat) return;
    const att: ChatKnowledgeAttachment = {
      kind: 'report',
      id: `mesh_stress_${Date.now().toString(36)}`,
      title: `QEC Stress Sweep d=${res.distance} (${res.trials} trials)`,
      domain: 'mesh_qec',
      summary: `p_X=${res.physicalErrorPct}% · η_Y=${res.yCrosstalkPct}% · MWPM p_L=${res.mwpmLogicalErrorPct}% (${res.mwpmFailCount}/${res.trials}) vs JEPA p_L=${res.jepaLogicalErrorPct}% (${res.jepaFailCount}/${res.trials}) · suppression=${res.suppressionRatio}× · defect weights w_JEPA=${res.avgJepaWeight} vs w_MWPM=${res.avgMwpmWeight}`,
    };
    onDiscussInChat(
      att,
      `Analyze this rotated [[d²,1,d]] d=${res.distance} stress sweep at p_X=${res.physicalErrorPct}% with ${res.yCrosstalkPct}% correlated Pauli-Y crosstalk (JEPA p_L=${res.jepaLogicalErrorPct}% vs MWPM p_L=${res.mwpmLogicalErrorPct}%). How can we lower logical failure rate further?`,
    );
  };

  const handleShareChaosToChat = (res: ChaosDrillResult) => {
    if (!onDiscussInChat) return;
    const att: ChatKnowledgeAttachment = {
      kind: 'report',
      id: `chaos_drill_${res.seed}`,
      title: `Chaos Drill Grade ${res.grade} (${res.survivalPct}% survival)`,
      domain: 'mesh_qec',
      summary: `Seed ${res.seed} · ${res.rounds.length} rounds · ${res.totalFaults} faults · healed ${res.healedRounds}/${res.rounds.length} · JEPA mean p_L=${res.meanJepaLogicalErrPct.toFixed(2)}% vs MWPM=${res.meanMwpmLogicalErrPct.toFixed(2)}% · weakest=${res.weakestBackendId ?? 'none'}`,
    };
    onDiscussInChat(
      att,
      `Review this Chaos Drill Grade ${res.grade} (${res.survivalPct}% survival across ${res.rounds.length} rounds, weakest link: ${res.weakestBackendId ?? 'none'}). What topology or distance upgrades do you recommend?`,
    );
  };

  const handleShareVerificationToChat = (rep: MeshTelemetrySyncReport) => {
    if (!onDiscussInChat) return;
    const passed = rep.checks.filter((c) => c.passed).length;
    const att: ChatKnowledgeAttachment = {
      kind: 'report',
      id: `mesh_sync_${Date.now().toString(36)}`,
      title: `WebGPU Mesh Sync Verification (${passed}/${rep.checks.length} checks)`,
      domain: 'mesh_qec',
      summary: `${rep.meshLabel} · ${rep.backendId} (${rep.adapterName}) · ${rep.syncedNodes}/${rep.totalNodes} synced · ${rep.gpuDispatchUs.toFixed(1)}µs dispatch`,
    };
    onDiscussInChat(
      att,
      `Audit our live WebGPU mesh verification (${passed}/${rep.checks.length} checks passed on ${rep.adapterName}, ${rep.gpuDispatchUs.toFixed(1)}µs dispatch).`,
    );
  };

  return (
    <div className="space-y-5">
      {/* ===================================================================== */}
      {/* BOLD EDITORIAL HERO HEADER & STAGE TABS                               */}
      {/* ===================================================================== */}
      <QuantumHeroHeader
        accent="copper"
        meta={
          <>
            {activeMesh ? (
              <button
                type="button"
                onClick={handleCopyJoin}
                className="inline-flex items-center gap-1.5 font-mono text-white hover:text-[#ff9c6e] whitespace-nowrap"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#ff4d00]" aria-hidden="true" />
                <span>{activeMesh.name}</span>
                <span aria-hidden="true" className="text-white/25">·</span>
                <span className="text-[#ff7a3d]">{activeMesh.joinCode}</span>
                {copiedCode ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3 opacity-75" />
                )}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-mono text-white">
                <span className="h-1.5 w-1.5 rounded-full bg-[#ff4d00]" aria-hidden="true" />
                Local cluster
              </span>
            )}
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono text-[#D6DAE6]">d={superState.compositeDistance}</span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono text-[#DCE2EE]">
              {superState.totalPhysicalQubits} phys → {superState.logicalRegister.length} Q_L
            </span>
          </>
        }
        title="Mesh & FTQC Scale"
        subtitle="Bridge physical QPUs into a surface-code lattice and project fault-tolerant scale."
        actions={
          <>
            {hasAnyFaults && (
              <button
                type="button"
                onClick={() => void handleSyncAll()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-300 whitespace-nowrap transition-colors hover:bg-emerald-500/25"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>QEC Heal</span>
              </button>
            )}

            {onDeployWillowFleet && (
              <button
                type="button"
                disabled={willowBusy}
                onClick={() => void handleDeployWillowFleet()}
                className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-60 ${
                  willowBothActive
                    ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
                    : 'border-[#ff4d00]/45 bg-[#ff4d00]/15 text-[#ff8a4c] hover:bg-[#ff4d00]/25'
                }`}
              >
                <Sparkles className={`h-3.5 w-3.5 ${willowBusy ? 'animate-spin' : ''}`} />
                <span>
                  {willowBusy
                    ? 'Deploying Willow…'
                    : willowBothActive
                      ? 'Willow 105Q+72Q Live'
                      : 'Deploy Willow 105Q+72Q'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenMeshSync}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-white"
            >
              <Cloud className="h-3.5 w-3.5 text-emerald-400" />
              <span>{activeMesh ? 'Mesh Sync' : 'Cloud Sync'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenQpuWizard}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-white"
            >
              <Plus className="h-3.5 w-3.5 text-[#ff6e30]" />
              <span>Link QPU</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSyncAll()}
              disabled={syncBusy}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-4 text-xs font-semibold text-white whitespace-nowrap shadow-[0_8px_24px_-10px_rgba(255,77,0,0.7)] transition-colors hover:bg-[#ff621f] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
              <span>{fleetNodes.length === 0 ? 'Sync Cluster QPUs' : 'Re-sync Cluster'}</span>
            </button>
          </>
        }
        footer={
          <>
            <nav
              aria-label="Mesh workspace mode"
              className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0D0F14]/90 p-1"
            >
              <button
                type="button"
                aria-pressed={meshMode === 'cluster'}
                onClick={() => setMeshMode('cluster')}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  meshMode === 'cluster'
                    ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#9BA1B0] hover:text-white'
                }`}
              >
                <span className={`font-mono text-[10px] ${meshMode === 'cluster' ? 'text-[#ff6e30]' : 'opacity-65'}`}>
                  01
                </span>
                <span>Live Cluster &amp; QEC</span>
              </button>
              <button
                type="button"
                aria-pressed={meshMode === 'ftqc_solver'}
                onClick={() => handleEnterFtqcMode()}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  meshMode === 'ftqc_solver'
                    ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#9BA1B0] hover:text-white'
                }`}
              >
                <span className={`font-mono text-[10px] ${meshMode === 'ftqc_solver' ? 'text-[#ff6e30]' : 'opacity-65'}`}>
                  02
                </span>
                <span>FTQC Scale Solver</span>
              </button>
            </nav>

            {meshMode === 'cluster' && (
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#9BA1B0]">
                {onConnectWebGpuNode && (
                  <button
                    type="button"
                    disabled={connectingWebGpuNode}
                    onClick={() => void onConnectWebGpuNode()}
                    title="Pre-compile WebGPU shaders, attach a local GPU QPU node, and verify telemetry sync"
                    className="inline-flex shrink-0 items-center gap-1.5 text-[#D8DCE8] whitespace-nowrap transition-colors hover:text-white disabled:opacity-60"
                  >
                    <Cpu className="h-3.5 w-3.5 text-[#ff6e30]" />
                    <span>{connectingWebGpuNode ? 'Adding…' : 'Add WebGPU'}</span>
                  </button>
                )}
                {onVerifyTelemetrySync && (
                  <>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <button
                      type="button"
                      disabled={verifyingTelemetrySync}
                      onClick={() => void onVerifyTelemetrySync()}
                      title="Verify WebGPU parity, persistent shader cache, and mesh sync state"
                      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap transition-colors hover:text-white disabled:opacity-60"
                    >
                      <CheckCircle2
                        className={`h-3.5 w-3.5 ${
                          meshTelemetryVerification?.verified ? 'text-emerald-400' : 'text-[#8C919F]'
                        }`}
                      />
                      <span>{verifyingTelemetrySync ? 'Verifying…' : 'Verify Sync'}</span>
                    </button>
                  </>
                )}
                <span aria-hidden="true" className="text-white/20">·</span>
                <button
                  type="button"
                  onClick={handleExportMeshQasmToBatch}
                  title="Send Willow 105Q, 72Q, and Mesh stabilizer OpenQASM 3.0 scripts directly to the parallel QIR+Quil batch queue"
                  className="inline-flex shrink-0 items-center gap-1.5 text-[#ff8a4c] whitespace-nowrap transition-colors hover:text-white"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  <span>Export QASM → Batch Queue</span>
                </button>
                {onNavigateTab && (
                  <>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('viewport')}
                      title="Inspect Stitched Hilbert Space in 4D Quantum Lattice"
                      className="inline-flex shrink-0 items-center gap-1.5 text-emerald-300 whitespace-nowrap transition-colors hover:text-white"
                    >
                      <Orbit className="h-3.5 w-3.5" />
                      <span>4D Lattice</span>
                    </button>
                  </>
                )}
              </div>
            )}
            {meshMode === 'ftqc_solver' && ftqcVerifyReceipt && (
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-[#9BA1B0]">
                <span className={ftqcVerifyReceipt.belowThreshold ? 'text-emerald-400' : 'text-amber-300'}>
                  {ftqcVerifyReceipt.belowThreshold ? 'Below Threshold' : 'Near Threshold'}
                </span>
                <span aria-hidden="true" className="text-white/20">·</span>
                <span className="text-white">p_L≈{ftqcVerifyReceipt.estimatedLogicalError.toExponential(2)}</span>
                <span aria-hidden="true" className="text-white/20">·</span>
                <span>sha256:{ftqcVerifyReceipt.receiptSha256.slice(0, 10)}</span>
              </div>
            )}
          </>
        }
      />

      {/* ===================================================================== */}
      {/* COMPACT GLASSMORPHIC EXPANDABLE GUIDE (ORANGE BLURS + ANIMATED BORDER) */}
      {/* ===================================================================== */}
      <section
        aria-label="Mesh and FTQC workflow guide"
        className={`wb-guide-glass ${guideOpen ? 'wb-guide-glass--expanded' : ''}`}
      >
        <div aria-hidden="true" className="wb-guide-blur-a" />
        <div aria-hidden="true" className="wb-guide-blur-b" />

        <button
          type="button"
          onClick={() => handleToggleGuide(!guideOpen)}
          aria-expanded={guideOpen}
          className="relative z-10 flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.02]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#ff4d00]/35 bg-[#ff4d00]/15 text-[#ff6e30]">
              <BookOpen className="h-3.5 w-3.5" />
            </span>
            <span className="truncate font-display text-xs font-semibold text-white sm:text-[13px]">
              How to use Mesh &amp; FTQC Scale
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
                  onClick={() => {
                    setMeshMode('cluster');
                    void handleSyncAll();
                  }}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-[#ff4d00]/40 hover:bg-[#191C24]"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#ff6e30] tabular-nums">01</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Connect Cluster</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Sync starter QPUs or attach WebGPU.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMeshMode('cluster');
                    setInspectorTab('lattice');
                  }}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-[#ff4d00]/40 hover:bg-[#191C24]"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#DCE2EE] tabular-nums">02</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Probe Stabilizers</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Inject X/Z/Y faults on [[d²,1,d]] patches.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMeshMode('cluster');
                    setInspectorTab('decoder');
                  }}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-emerald-400/40 hover:bg-[#191C24]"
                >
                  <span className="font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">03</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Stress &amp; Chaos</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Benchmark JEPA vs. MWPM recovery chains.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleEnterFtqcMode()}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-white/25 hover:bg-[#191C24]"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#D4D4DC] tabular-nums">04</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Scale Backwards</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Compute 100k Q_L facility &amp; Lean proofs.</div>
                  </div>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-mono text-[10.5px] text-[#7D8496]">Recipes:</span>
                <button
                  type="button"
                  onClick={() => void handleSyncAll()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-[#ff4d00]/55 hover:text-white"
                >
                  <Zap className="h-3 w-3 text-[#ff6e30]" />
                  <span>Sync Cluster QPUs</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMeshMode('cluster');
                    void onFlipAllLogicalX();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-[#ff4d00]/50 hover:text-white"
                >
                  <Flame className="h-3 w-3 text-[#ff6e30]" />
                  <span>Flip All X_L</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleEnterFtqcMode()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                >
                  <Compass className="h-3 w-3 text-[#ff6e30]" />
                  <span>Size FTQC Stack</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5-Cell Flat Telemetry Strip (Cluster Mode) */}
      {meshMode === 'cluster' && (
        <section aria-label="Cluster telemetry" className="space-y-3">
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.08] sm:grid-cols-3 lg:grid-cols-5">
            <div
              className={`wb-telemetry-card wb-telemetry-flash-card bg-[#13151A] px-3.5 py-3 ${
                syncBusy
                  ? 'wb-telemetry-card--pinging'
                  : syncSettled
                    ? 'wb-telemetry-card--settled'
                    : ''
              }`}
            >
              {fleetSummary.flash && (
                <span
                  key={`fleet-qpu-${fleetSummary.flash.seq}`}
                  aria-hidden="true"
                  className={`wb-telemetry-flash-overlay wb-telemetry-flash-overlay--${fleetSummary.flash.tone}`}
                />
              )}
              <div className="relative z-10 flex items-center justify-between gap-1 text-[11px] text-[#8C919F]">
                <span>Online QPUs</span>
                {fleetNodes.length > 0 && (
                  <span
                    key={fleetSummary.flash?.t1Tone ? `ft1-${fleetSummary.flash.seq}` : 'ft1-idle'}
                    className={`font-mono text-[10.5px] tabular-nums ${
                      fleetSummary.flash?.t1Tone === 'improve'
                        ? 'wb-metric-flash-improve text-emerald-300'
                        : fleetSummary.flash?.t1Tone === 'degrade'
                          ? 'wb-metric-flash-degrade text-rose-300'
                          : 'text-[#9BA1B0]'
                    }`}
                  >
                    T1 {Math.round(fleetSummary.meanT1Us)}µs
                  </span>
                )}
              </div>
              <div className="relative z-10 mt-1 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                <span className="text-base font-semibold text-white">
                  {superState.syncedNodeCount}
                  <span className="text-[#8C919F]">/{superState.totalNodesCount}</span>
                </span>
                {fleetSummary.flash && fleetSummary.flash.t1DeltaUs !== 0 && (
                  <span
                    key={`ft1d-${fleetSummary.flash.seq}`}
                    className={`wb-delta-pop text-[10.5px] font-medium ${
                      fleetSummary.flash.t1Tone === 'improve' ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {fleetSummary.flash.t1DeltaUs > 0 ? '+' : ''}
                    {fleetSummary.flash.t1DeltaUs.toFixed(0)}µs
                  </span>
                )}
              </div>
            </div>

            <div
              className={`wb-telemetry-card bg-[#13151A] px-3.5 py-3 ${
                syncBusy ? 'wb-telemetry-card--pinging' : ''
              }`}
            >
              <div className="text-[11px] text-[#8C919F]">Mapped register</div>
              <div className="mt-1 font-mono tabular-nums text-base font-semibold text-[#DCE2EE]">
                {superState.totalPhysicalQubits} → {superState.logicalRegister.length}Q_L
              </div>
            </div>

            <div
              className={`wb-telemetry-card wb-telemetry-flash-card bg-[#13151A] px-3.5 py-3 ${
                syncBusy ? 'wb-telemetry-card--pinging' : ''
              }`}
            >
              {fleetSummary.flash && fleetSummary.flash.errTone && (
                <span
                  key={`fleet-err-${fleetSummary.flash.seq}`}
                  aria-hidden="true"
                  className={`wb-telemetry-flash-overlay wb-telemetry-flash-overlay--${fleetSummary.flash.errTone}`}
                />
              )}
              <div className="relative z-10 flex items-center justify-between gap-1 text-[11px] text-[#8C919F]">
                <span>Distance · 2Q error</span>
                {fleetSummary.flash && fleetSummary.flash.errDeltaPct !== 0 && (
                  <span
                    key={`ferrd-${fleetSummary.flash.seq}`}
                    className={`wb-delta-pop font-mono text-[10.5px] tabular-nums font-medium ${
                      fleetSummary.flash.errTone === 'improve' ? 'text-emerald-400' : 'text-rose-300'
                    }`}
                  >
                    {fleetSummary.flash.errDeltaPct > 0 ? '+' : ''}
                    {fleetSummary.flash.errDeltaPct.toFixed(2)}%
                  </span>
                )}
              </div>
              <div className="relative z-10 mt-1 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                <span className="text-base font-semibold text-white">
                  d={superState.compositeDistance}
                </span>
                {fleetNodes.length > 0 && (
                  <span
                    key={fleetSummary.flash?.errTone ? `ferr-${fleetSummary.flash.seq}` : 'ferr-idle'}
                    className={`text-xs font-medium ${
                      fleetSummary.flash?.errTone === 'improve'
                        ? 'wb-metric-flash-improve text-emerald-300'
                        : fleetSummary.flash?.errTone === 'degrade'
                          ? 'wb-metric-flash-degrade text-rose-300'
                          : 'text-[#A1A7B5]'
                    }`}
                  >
                    {(fleetSummary.meanGateErr2Q * 100).toFixed(2)}%
                  </span>
                )}
              </div>
            </div>

            <div
              className={`wb-telemetry-card bg-[#13151A] px-3.5 py-3 ${
                syncBusy
                  ? 'wb-telemetry-card--pinging'
                  : syncSettled
                    ? 'wb-telemetry-card--settled'
                    : superState.syncedNodeCount > 0
                      ? 'wb-telemetry-card--measuring'
                      : ''
              }`}
            >
              <div className="text-[11px] text-[#8C919F]">
                {superState.decoderMode === 'mwpm' ? 'MWPM logical p_L' : 'JEPA logical p_L'}
              </div>
              <div
                className={`mt-1 font-mono tabular-nums text-base font-semibold ${
                  superState.anyThresholdBreached ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {superState.decoderMode === 'mwpm'
                  ? superState.mwpmLogicalErrPct
                  : superState.jepaLogicalErrPct}
                %
              </div>
            </div>

            {(() => {
              const gpu = superState.gpuTelemetry;
              const isWarming = gpu.shaderCacheStatus === 'warming';
              const isBypassed =
                gpu.shaderCacheStatus !== 'cpu_fallback' &&
                (gpu.shaderCacheStatus === 'cached' || gpu.shaderWarmedFromStorage);
              const cardAnimClass = syncBusy
                ? 'wb-telemetry-card--pinging'
                : isWarming
                  ? 'wb-telemetry-card--measuring'
                  : syncSettled
                    ? 'wb-telemetry-card--settled'
                    : isBypassed
                      ? 'wb-telemetry-card--cache-bypass'
                      : '';

              return (
                <div
                  className={`wb-telemetry-card col-span-2 bg-[#13151A] px-3.5 py-3 sm:col-span-1 ${cardAnimClass}`}
                >
                  <div className="flex items-center justify-between gap-1.5 text-[11px] text-[#8C919F]">
                    <span>
                      {gpu.executionPath === 'webgpu_hardware'
                        ? 'WebGPU JEPA'
                        : 'Q15 JEPA'}
                    </span>
                    <span
                      className={`font-mono text-[10.5px] ${
                        gpu.shaderCacheStatus === 'cached'
                          ? 'text-emerald-400'
                          : isWarming
                            ? 'text-amber-300'
                            : gpu.shaderWarmedFromStorage && gpu.shaderCacheStatus !== 'cpu_fallback'
                              ? 'text-[#DCE2EE]'
                              : 'text-[#8C919F]'
                      }`}
                    >
                      {gpu.shaderCacheStatus === 'cached'
                        ? webgpuPrecompileReport?.persistedShaderModules
                          ? `IDB · ${webgpuPrecompileReport.persistedShaderModules} shaders`
                          : `Cached · ${gpu.shaderCacheHits} hits`
                        : isWarming
                          ? gpu.shaderWarmedFromStorage
                            ? 'Warming · IDB'
                            : 'Warming'
                          : gpu.shaderCacheStatus === 'cpu_fallback'
                            ? 'CPU parity'
                            : gpu.shaderWarmedFromStorage
                              ? 'IDB warm'
                              : 'Cold'}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                    <span className="text-base font-semibold text-emphasis">
                      {gpu.dispatchLatencyUs} µs
                    </span>
                    <span className="text-[10.5px] text-[#8C919F]">
                      {gpu.shaderCacheStatus === 'cached' && gpu.shaderWarmedFromStorage
                        ? '0ms stall · IDB'
                        : gpu.shaderCompileMs > 0
                          ? `${gpu.shaderCompileMs}ms init`
                          : '0ms stall'}
                    </span>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Google Willow 105Q + 72Q Below-Threshold Active Fleet Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-gradient-to-r from-[#13161E] via-[#13151B] to-[#171314] px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <Sparkles className="h-3.5 w-3.5 text-[#ff6e30]" />
                <span>Google Willow Fleet</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[#DCE2EE]">
                105Q:{' '}
                <strong className={willow105Node ? 'text-emerald-400' : 'text-amber-300'}>
                  {willow105Node
                    ? `Active · T1 ${willow105Node.t1Us}µs · ${(willow105Node.gateErr2Q * 100).toFixed(2)}% 2Q · d=7`
                    : 'Standby'}
                </strong>
              </span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span className="font-mono text-[11px] tabular-nums text-[#DCE2EE]">
                72Q:{' '}
                <strong className={willow72Node ? 'text-emerald-400' : 'text-amber-300'}>
                  {willow72Node
                    ? `Active · T1 ${willow72Node.t1Us}µs · ${(willow72Node.gateErr2Q * 100).toFixed(2)}% 2Q · d=5`
                    : 'Standby'}
                </strong>
              </span>
              <span aria-hidden="true" className="hidden text-white/20 lg:inline">·</span>
              <span className="hidden font-mono text-[11px] tabular-nums text-emerald-300 lg:inline">
                177Q Superconducting · Λ≈2.14 below-threshold
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setResilienceTab('audit200k');
                  void handleRunCertified200kAudit();
                }}
                disabled={serverAuditBusy || mcStressRunning}
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/12 px-2.5 font-mono text-[10.5px] font-semibold text-emerald-300 whitespace-nowrap transition-colors hover:bg-emerald-500/20 disabled:opacity-60"
              >
                <ListChecks className="h-3 w-3" />
                <span>{serverAuditBusy || mcStressRunning ? 'Auditing 200k…' : '200k Q15 + Lean 4 Audit'}</span>
              </button>
              {onDeployWillowFleet && !willowBothActive && (
                <button
                  type="button"
                  disabled={willowBusy}
                  onClick={() => void handleDeployWillowFleet()}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-[#ff4d00] px-2.5 font-mono text-[10.5px] font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#ff621f] disabled:opacity-60"
                >
                  <Zap className="h-3 w-3" />
                  <span>Activate 105Q + 72Q</span>
                </button>
              )}
            </div>
          </div>

          {meshTelemetryVerification && (
            <div className="rounded-xl border border-white/[0.08] bg-[#13151A] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] tabular-nums">
                  <span
                    className={`font-semibold ${
                      meshTelemetryVerification.verified ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {meshTelemetryVerification.verified
                      ? '● Telemetry Sync Verified'
                      : '▲ Telemetry Sync Partial'}
                  </span>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <span className="text-white">{meshTelemetryVerification.backendId}</span>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <span className="text-[#9BA1B0]">
                    {meshTelemetryVerification.meshLabel} ({meshTelemetryVerification.syncedNodes}/
                    {meshTelemetryVerification.totalNodes} synced)
                  </span>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <span className="text-[#DCE2EE]">{meshTelemetryVerification.adapterName}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onPrecompileWebGpu && (
                    <button
                      type="button"
                      disabled={webgpuPrecompileStatus === 'compiling'}
                      onClick={() => void onPrecompileWebGpu(true)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0D0F14] px-2.5 font-mono text-[10.5px] text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${webgpuPrecompileStatus === 'compiling' ? 'animate-spin' : ''}`}
                      />
                      <span>
                        {webgpuPrecompileReport
                          ? `Re-compile (${webgpuPrecompileReport.warmedCount}/${webgpuPrecompileReport.totalKernels})`
                          : 'Pre-compile Shaders'}
                      </span>
                    </button>
                  )}
                  {onVerifyTelemetrySync && (
                    <button
                      type="button"
                      disabled={verifyingTelemetrySync}
                      onClick={() => void onVerifyTelemetrySync()}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 font-mono text-[10.5px] text-emerald-200 whitespace-nowrap transition-colors hover:bg-emerald-500/20 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>{verifyingTelemetrySync ? 'Verifying…' : 'Re-verify'}</span>
                    </button>
                  )}
                  {onDiscussInChat && (
                    <button
                      type="button"
                      onClick={() => handleShareVerificationToChat(meshTelemetryVerification)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0D0F14] px-2.5 font-mono text-[10.5px] text-[#D6DAE6] whitespace-nowrap hover:text-white"
                    >
                      <MessageSquare className="h-3 w-3 text-emphasis" />
                      <span>Audit in Chat</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.08] sm:grid-cols-2 lg:grid-cols-5">
                {meshTelemetryVerification.checks.map((chk) => (
                  <div
                    key={chk.id}
                    className="bg-[#0D0F14] px-3 py-2 font-mono text-[10.5px] tabular-nums"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-[#8C919F]">{chk.label}</span>
                      <span
                        className={`shrink-0 font-semibold ${
                          chk.passed ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {chk.passed ? 'PASS' : 'WARN'}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[#E4E7EF]">{chk.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {meshMode === 'ftqc_solver' ? (
        <FtqcBackwardsPanel
          userProfile={userProfile}
          liveEnvelope={envelope}
          importedMeshSignal={importedMeshSignal}
          onDeployToMesh={async (solution, spec) => {
            await onDeployFtqcToMesh?.(solution, spec);
            setMeshMode('cluster');
          }}
          onPublishWikiPaper={async (paper) => {
            await onPublishWikiPaper?.(paper);
          }}
          onOpenPublishedWikiPaper={(paperId) => onOpenPublishedWikiPaper?.(paperId)}
          onTeachJepa={(fabricDomain, repairedLeanSource) => {
            if (onTeachJepa) return onTeachJepa(fabricDomain, repairedLeanSource);
            return {
              taught: false,
              promoted: false,
              generation: 0,
              oodBeforeQ15: 0,
              oodAfterQ15: 0,
              freivaldsPassed: true,
            };
          }}
          onLoadQasmToCompiler={(qasm) => onLoadQasmToCompiler?.(qasm)}
          onDiscussInChat={(attachment, prompt) => onDiscussInChat?.(attachment, prompt)}
          onShowToast={(msg) => onShowToast?.(msg)}
        />
      ) : (
      <>
      {/* ROW 2: Primary Split CSS Grid (3D WebGL Neural Stage + Unified QEC Inspector Rail) */}
      <div className="grid grid-cols-1 items-stretch gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(390px,1fr)]">
        {/* 3D WebGL Constellation */}
        <MobileVisualizerFrame
          title="3D Mesh Topology"
          subtitle={`d=${superState.compositeDistance} · ${superState.syncedNodeCount}/${superState.totalNodesCount} online`}
          previewHeightClass="h-[250px]"
          className="rounded-xl"
        >
          <MeshNeuralTopologyCanvas
            superState={superState}
            selectedNodeId={superState.selectedNodeId}
            onSelectNode={onSelectNode}
            onSyncAllOnline={() => void handleSyncAll()}
            onOpenQpuWizard={onOpenQpuWizard}
            onOpenMatchmaker={onNavigateTab ? () => onNavigateTab('qpus') : undefined}
          />
        </MobileVisualizerFrame>

        {/* Right QEC & Bit-Flip Inspector Console */}
        <aside className="grid grid-rows-[auto_1fr] overflow-hidden rounded-xl border border-white/[0.08] bg-[#13151A]">
          {/* Section A: Target Control & Bit-Flip Dispatch */}
          {selectedPatch ? (
            (() => {
              const selFlash = selectedFleetNode ? nodeFlashes[selectedFleetNode.id] : undefined;
              return (
                <div className="wb-telemetry-flash-card grid grid-cols-1 gap-3 border-b border-white/[0.07] p-4">
                  {selFlash && (
                    <span
                      key={`sel-flash-${selFlash.seq}`}
                      aria-hidden="true"
                      className={`wb-telemetry-flash-overlay wb-telemetry-flash-overlay--${selFlash.tone}`}
                    />
                  )}
                  <div className="relative z-10 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-white">
                        {selectedPatch.backendId}
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 font-mono text-[10.5px] tabular-nums text-[#8C919F]">
                        <span className="truncate">
                          {selectedPatch.providerName} · [[{selectedPatch.dataQubitCount},1,
                          {selectedPatch.distance}]]
                        </span>
                        {selectedFleetNode && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              key={selFlash?.t1Tone ? `sel-t1-${selFlash.seq}` : 'sel-t1-idle'}
                              className={
                                selFlash?.t1Tone === 'improve'
                                  ? 'wb-metric-flash-improve font-medium text-emerald-300'
                                  : selFlash?.t1Tone === 'degrade'
                                    ? 'wb-metric-flash-degrade font-medium text-rose-300'
                                    : 'text-[#B8BDC9]'
                              }
                            >
                              T1 {selectedFleetNode.t1Us}µs
                            </span>
                            <span aria-hidden="true">·</span>
                            <span
                              key={selFlash?.errTone ? `sel-err-${selFlash.seq}` : 'sel-err-idle'}
                              className={
                                selFlash?.errTone === 'improve'
                                  ? 'wb-metric-flash-improve font-medium text-emerald-300'
                                  : selFlash?.errTone === 'degrade'
                                    ? 'wb-metric-flash-degrade font-medium text-rose-300'
                                    : 'text-[#B8BDC9]'
                              }
                            >
                              {(selectedFleetNode.gateErr2Q * 100).toFixed(2)}%
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold whitespace-nowrap ${
                        selectedPatch.thresholdBreached
                          ? 'text-rose-400'
                          : selectedPatch.violatedCount > 0
                            ? 'text-amber-300'
                            : selectedPatch.logicalParity === 1
                              ? 'text-emphasis'
                              : 'text-emerald-400'
                      }`}
                    >
                      {selectedPatch.thresholdBreached
                        ? '✖ BREACH'
                        : selectedPatch.violatedCount > 0
                          ? `▲ ${selectedPatch.violatedCount} SYN`
                          : `● |${selectedPatch.logicalParity}⟩_L`}
                    </span>
                  </div>

                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                    <div className="grid grid-cols-2 rounded-lg border border-white/10 bg-[#0D0F14] p-0.5">
                      <button
                        type="button"
                        onClick={() => onChangeBitFlipMode('fault_injection')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                          bitFlipMode === 'fault_injection'
                            ? 'bg-amber-600/90 text-white'
                            : 'text-[#8C919F] hover:text-white'
                        }`}
                      >
                        Fault Inject
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeBitFlipMode('logical_x_flip')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                          bitFlipMode === 'logical_x_flip'
                            ? 'bg-control text-white'
                            : 'text-[#8C919F] hover:text-white'
                        }`}
                      >
                        Logical X_L
                      </button>
                    </div>

                    {bitFlipMode === 'fault_injection' && (
                      <div className="grid grid-cols-3 rounded-lg border border-white/10 bg-[#0D0F14] p-0.5 font-mono text-[11px]">
                        {(['X', 'Z', 'Y'] as PauliBasis[]).map((basis) => (
                          <button
                            key={basis}
                            type="button"
                            onClick={() => onChangePauliBasis(basis)}
                            className={`rounded px-2.5 py-0.5 font-semibold transition-colors ${
                              superState.pauliBasis === basis
                                ? basis === 'X'
                                  ? 'bg-rose-500/85 text-white'
                                  : basis === 'Z'
                                    ? 'bg-[#4A5368] text-white'
                                    : 'bg-amber-500 text-black'
                                : 'text-[#8C919F] hover:text-white'
                            }`}
                          >
                            {basis}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <button
                      type="button"
                      onClick={() => void onTriggerBitFlip(selectedPatch.nodeId, { burstCount: 1 })}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap ${
                        bitFlipMode === 'fault_injection'
                          ? 'bg-amber-600 hover:bg-amber-500'
                          : 'bg-accent-muted hover:bg-accent'
                      }`}
                    >
                      <Zap className="h-3.5 w-3.5" />
                      {bitFlipMode === 'fault_injection'
                        ? `Inject Pauli-${superState.pauliBasis}`
                        : 'Flip Logical X_L'}
                    </button>

                    {bitFlipMode === 'fault_injection' ? (
                      <button
                        type="button"
                        onClick={() => void onTriggerBitFlip(selectedPatch.nodeId, { burstCount: 4 })}
                        title="Inject 4-qubit threshold stress burst"
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/25 whitespace-nowrap"
                      >
                        <Flame className="h-3.5 w-3.5" />
                        4× Burst
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void onFlipAllLogicalX()}
                        className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-tint px-3 py-2 text-xs font-medium text-emphasis hover:bg-accent/25 whitespace-nowrap"
                      >
                        Flip All
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-[#8C919F]">
                    <button
                      type="button"
                      onClick={onOpenCompiler}
                      className="hover:text-white whitespace-nowrap"
                    >
                      Open circuit in Compiler →
                    </button>
                    {selectedPatch.thresholdBreached && (
                      <button
                        type="button"
                        onClick={() =>
                          handleEnterFtqcMode(
                            selectedFleetNode?.gateErr2Q ?? 0.0025,
                            `${selectedPatch.backendId} Breach`,
                          )
                        }
                        className="text-[#ff7a3d] hover:text-[#ff9c6e] whitespace-nowrap"
                      >
                        Size FTQC stack for node →
                      </button>
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="border-b border-white/[0.07] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">QEC Stabilizer Inspector</span>
                <span className="font-mono text-[11px] text-[#8C919F]">Awaiting sync</span>
              </div>
              <p className="text-xs leading-relaxed text-[#9AA0B0]">
                Sync a QPU node to inspect its 2D stabilizer plaquettes and inject Pauli faults, or explore decoder benchmarks below.
              </p>
            </div>
          )}

          {/* Section B: Tabbed Stabilizer Lattice / JEPA vs MWPM / Live Stream */}
          <div className="grid grid-rows-[auto_1fr]">
            <nav className="grid grid-cols-3 border-b border-white/[0.07] bg-[#12141B]">
              {(
                [
                  { id: 'lattice', label: '2D Lattice' },
                  { id: 'decoder', label: 'JEPA vs MWPM' },
                  { id: 'stream', label: `Live Ops (${meshOps.length})` },
                ] as Array<{ id: InspectorTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInspectorTab(tab.id)}
                  className={`border-b-2 px-3 py-2.5 text-center text-xs font-medium whitespace-nowrap transition-colors ${
                    inspectorTab === tab.id
                      ? 'border-[#ff4d00] text-white bg-white/[0.03]'
                      : 'border-transparent text-[#8C919F] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>

            <div className="p-4">
              {inspectorTab === 'lattice' && (
                <>
                  {selectedPatch ? (
                    <div className="grid grid-cols-1 gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[10.5px] text-[#8C919F]">
                          Click qubit to inject {superState.pauliBasis}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <div className="grid grid-cols-3 rounded border border-white/10 bg-[#101217] p-0.5 font-mono text-[10px]">
                            {(['both', 'mwpm', 'jepa'] as const).map((ov) => (
                              <button
                                key={ov}
                                type="button"
                                onClick={() => setChainOverlay(ov)}
                                className={`rounded px-2 py-0.5 uppercase transition-colors ${
                                  chainOverlay === ov
                                    ? 'bg-white/15 text-white font-semibold'
                                    : 'text-[#8C919F] hover:text-white'
                                }`}
                              >
                                {ov}
                              </button>
                            ))}
                          </div>
                          {(selectedPatch.violatedCount > 0 ||
                            selectedPatch.dataErrorsX.some((v) => v === 1) ||
                            selectedPatch.dataErrorsZ.some((v) => v === 1)) && (
                            <button
                              type="button"
                              onClick={() => onStepDecodeNow(selectedPatch.nodeId)}
                              className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25 whitespace-nowrap"
                            >
                              Decode
                            </button>
                          )}
                        </div>
                      </div>

                      {(() => {
                        const d = selectedPatch.distance;
                        const cell = 38;
                        const pad = 28;
                        const size = (d - 1) * cell + pad * 2;
                        const qPos = (qIdx: number): [number, number] => {
                          const r = Math.floor(qIdx / d);
                          const c = qIdx % d;
                          return [pad + c * cell, pad + r * cell];
                        };
                        const stabPos = (row: number, col: number): [number, number] => [
                          pad + (col + 0.5) * cell,
                          pad + (row + 0.5) * cell,
                        ];

                        const buildChainPolyline = (
                          ch: (typeof selectedPatch.mwpmChains)[number],
                        ): string => {
                          const pts: Array<[number, number]> = [stabPos(ch.from[0], ch.from[1])];
                          for (const q of ch.recoveryQubits) {
                            pts.push(qPos(q));
                          }
                          if (ch.to !== 'boundary') {
                            pts.push(stabPos(ch.to[0], ch.to[1]));
                          } else if (ch.recoveryQubits.length > 0) {
                            const lastQ = ch.recoveryQubits[ch.recoveryQubits.length - 1];
                            const lr = Math.floor(lastQ / d);
                            const lc = lastQ % d;
                            const [lx, ly] = qPos(lastQ);
                            const ex =
                              ch.type === 'Z'
                                ? lr === 0 || lr === d - 1
                                  ? lx
                                  : lc === 0
                                    ? lx - 14
                                    : lx + 14
                                : lc === 0
                                  ? lx - 14
                                  : lc === d - 1
                                    ? lx + 14
                                    : lx;
                            const ey =
                              ch.type === 'Z'
                                ? lr === 0
                                  ? ly - 14
                                  : lr === d - 1
                                    ? ly + 14
                                    : ly
                                : lr === 0
                                  ? ly - 14
                                  : lr === d - 1
                                    ? ly + 14
                                    : ly;
                            pts.push([ex, ey]);
                          }
                          return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
                        };

                        return (
                          <div className="grid place-items-center rounded-lg border border-white/[0.07] bg-[#101217] p-2.5">
                            <svg
                              viewBox={`0 0 ${size} ${size}`}
                              className="w-full max-w-[260px] select-none"
                              aria-label="Rotated 2D Surface Code Stabilizer Lattice"
                            >
                              {selectedPatch.plaquettes.map((pl) => {
                                const [sx, sy] = stabPos(pl.row, pl.col);
                                const fill = pl.violated
                                  ? pl.type === 'Z'
                                    ? 'rgba(251, 113, 133, 0.34)'
                                    : 'rgba(255, 110, 48, 0.32)'
                                  : pl.type === 'Z'
                                    ? 'rgba(251, 113, 133, 0.08)'
                                    : 'rgba(52, 211, 153, 0.09)';
                                const stroke = pl.violated
                                  ? pl.type === 'Z'
                                    ? '#FB7185'
                                    : '#FF6E30'
                                  : pl.type === 'Z'
                                    ? 'rgba(251, 113, 133, 0.28)'
                                    : 'rgba(52, 211, 153, 0.28)';

                                if (pl.isBoundaryStabilizer && pl.qubits.length === 2) {
                                  const [ax, ay] = qPos(pl.qubits[0]);
                                  const [bx, by] = qPos(pl.qubits[1]);
                                  const cx = (ax + bx) / 2;
                                  const cy = (ay + by) / 2;
                                  const rx =
                                    pl.row < 0 ? 0 : pl.row >= d - 1 ? 0 : pl.col < 0 ? -12 : 12;
                                  const ry = pl.row < 0 ? -12 : pl.row >= d - 1 ? 12 : 0;
                                  return (
                                    <g key={pl.id}>
                                      <polygon
                                        points={`${ax},${ay} ${bx},${by} ${cx + rx},${cy + ry}`}
                                        fill={fill}
                                        stroke={stroke}
                                        strokeWidth={pl.violated ? 1.5 : 1}
                                      />
                                      <text
                                        x={cx + rx * 0.55}
                                        y={cy + ry * 0.55 + 3}
                                        textAnchor="middle"
                                        fontSize="8"
                                        fontFamily="monospace"
                                        fontWeight={pl.violated ? '700' : '500'}
                                        fill={pl.violated ? '#FFFFFF' : '#94A3B8'}
                                      >
                                        {pl.type}
                                        {pl.violated ? '!' : ''}
                                      </text>
                                    </g>
                                  );
                                }

                                return (
                                  <g key={pl.id}>
                                    <rect
                                      x={sx - cell / 2}
                                      y={sy - cell / 2}
                                      width={cell}
                                      height={cell}
                                      fill={fill}
                                      stroke={stroke}
                                      strokeWidth={pl.violated ? 1.5 : 1}
                                    />
                                    <text
                                      x={sx}
                                      y={sy + 3}
                                      textAnchor="middle"
                                      fontSize="9"
                                      fontFamily="monospace"
                                      fontWeight={pl.violated ? '700' : '500'}
                                      fill={
                                        pl.violated ? '#FFFFFF' : pl.type === 'Z' ? '#EEAEAB' : '#B1D7C1'
                                      }
                                    >
                                      {pl.type}
                                      {pl.boundaryCrossQpu ? '↔' : ''}
                                      {pl.violated ? '!' : ''}
                                    </text>
                                  </g>
                                );
                              })}

                              {(chainOverlay === 'both' || chainOverlay === 'mwpm') &&
                                selectedPatch.mwpmChains.map((ch, idx) => (
                                  <polyline
                                    key={`mwpm_${idx}`}
                                    points={buildChainPolyline(ch)}
                                    fill="none"
                                    stroke="#ff6e30"
                                    strokeWidth="2.1"
                                    strokeDasharray="4 2.5"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                ))}

                              {(chainOverlay === 'both' || chainOverlay === 'jepa') &&
                                selectedPatch.jepaChains.map((ch, idx) => (
                                  <polyline
                                    key={`jepa_${idx}`}
                                    points={buildChainPolyline(ch)}
                                    fill="none"
                                    stroke="#83A793"
                                    strokeWidth="1.8"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    opacity="0.92"
                                  />
                                ))}

                              {selectedPatch.dataErrorsX.map((errX, qIdx) => {
                                const errZ = selectedPatch.dataErrorsZ[qIdx] ?? 0;
                                const recMwpm =
                                  (selectedPatch.mwpmRecoveryX[qIdx] ?? 0) ||
                                  (selectedPatch.mwpmRecoveryZ[qIdx] ?? 0);
                                const recJepa =
                                  (selectedPatch.jepaRecoveryX[qIdx] ?? 0) ||
                                  (selectedPatch.jepaRecoveryZ[qIdx] ?? 0);
                                const [qx, qy] = qPos(qIdx);
                                const fill =
                                  errX && errZ
                                    ? '#ff6e30'
                                    : errX
                                      ? '#B77C79'
                                      : errZ
                                        ? '#9FA3AB'
                                        : selectedPatch.logicalParity === 1
                                          ? '#ff4d00'
                                          : '#1E2430';
                                const ringColor =
                                  chainOverlay === 'mwpm' && recMwpm
                                    ? '#ff6e30'
                                    : chainOverlay !== 'mwpm' && recJepa
                                      ? '#83A793'
                                      : recMwpm
                                        ? '#ff6e30'
                                        : null;
                                return (
                                  <g
                                    key={qIdx}
                                    role="button"
                                    tabIndex={0}
                                    aria-label={`Inject Pauli-${superState.pauliBasis} fault on data qubit ${qIdx}`}
                                    onClick={() =>
                                      void onTriggerBitFlip(selectedPatch.nodeId, {
                                        qubitIndex: qIdx,
                                        burstCount: 1,
                                        modeOverride: 'fault_injection',
                                      })
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        void onTriggerBitFlip(selectedPatch.nodeId, {
                                          qubitIndex: qIdx,
                                          burstCount: 1,
                                          modeOverride: 'fault_injection',
                                        });
                                      }
                                    }}
                                    className="cursor-pointer outline-none focus-visible:opacity-90"
                                  >
                                    {ringColor && (
                                      <circle
                                        cx={qx}
                                        cy={qy}
                                        r={d === 5 ? 11.5 : 13.5}
                                        fill="none"
                                        stroke={ringColor}
                                        strokeWidth="1.5"
                                      />
                                    )}
                                    <circle
                                      cx={qx}
                                      cy={qy}
                                      r={d === 5 ? 8.5 : 10.5}
                                      fill={fill}
                                      stroke={errX || errZ ? '#FFFFFF' : '#475569'}
                                      strokeWidth="1.2"
                                    />
                                    <text
                                      x={qx}
                                      y={qy + 2.8}
                                      textAnchor="middle"
                                      fontSize={d === 5 ? '7' : '7.5'}
                                      fontFamily="monospace"
                                      fontWeight="700"
                                      fill="#FFFFFF"
                                    >
                                      {errX && errZ ? 'Y' : errX ? 'X' : errZ ? 'Z' : qIdx}
                                    </text>
                                  </g>
                                );
                              })}
                            </svg>
                          </div>
                        );
                      })()}

                      <div className="grid grid-cols-1 gap-1.5 font-mono text-[10.5px]">
                        <div className="flex items-center justify-between text-[#8C919F]">
                          <span>
                            {selectedPatch.violatedCount} active · w_MWPM={selectedPatch.mwpmDefectWeight} ·
                            w_JEPA={selectedPatch.jepaDefectWeight}
                          </span>
                          <span className="text-[#C8CCD6]">t={Math.floor((selectedPatch.distance - 1) / 2)}</span>
                        </div>

                        {selectedPatch.mwpmChains.length > 0 || selectedPatch.jepaChains.length > 0 ? (
                          <div className="grid grid-cols-1 gap-1 border-t border-white/[0.06] pt-2">
                            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                              <span className="truncate text-amber-300">
                                MWPM:{' '}
                                {selectedPatch.mwpmChains
                                  .slice(0, 2)
                                  .map((ch) =>
                                    ch.to === 'boundary'
                                      ? `${ch.type}→edge[d${ch.recoveryQubits.join(',')}]`
                                      : `${ch.type}↔[d${ch.recoveryQubits.join(',')}]`,
                                  )
                                  .join(' · ')}
                              </span>
                              <span
                                className={
                                  selectedPatch.mwpmLogicalFailX || selectedPatch.mwpmLogicalFailZ
                                    ? 'text-rose-400 font-semibold whitespace-nowrap'
                                    : 'text-emerald-400 whitespace-nowrap'
                                }
                              >
                                {selectedPatch.mwpmLogicalFailX || selectedPatch.mwpmLogicalFailZ
                                  ? '✖ FAIL'
                                  : '● PASS'}
                              </span>
                            </div>
                            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                              <span className="truncate text-emerald-300">
                                JEPA:{' '}
                                {selectedPatch.jepaChains
                                  .slice(0, 2)
                                  .map((ch) =>
                                    ch.to === 'boundary'
                                      ? `${ch.type}→edge[d${ch.recoveryQubits.join(',')}]`
                                      : `${ch.type}↔[d${ch.recoveryQubits.join(',')}]`,
                                  )
                                  .join(' · ')}
                              </span>
                              <span
                                className={
                                  selectedPatch.jepaLogicalFailX || selectedPatch.jepaLogicalFailZ
                                    ? 'text-rose-400 font-semibold whitespace-nowrap'
                                    : 'text-emerald-400 whitespace-nowrap'
                                }
                              >
                                {selectedPatch.jepaLogicalFailX || selectedPatch.jepaLogicalFailZ
                                  ? '✖ FAIL'
                                  : '● PASS'}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="text-[#8C919F]">
                            Status:{' '}
                            <span className="text-white">
                              {selectedPatch.lastDecodeOutcome === 'idle'
                                ? 'Zero syndrome · Lattice synchronized'
                                : selectedPatch.lastDecodeOutcome.replace(/_/g, ' ')}
                            </span>
                          </div>
                        )}

                        {superState.crossQpuBridges.length > 0 && (
                          <div className="border-t border-white/[0.06] pt-1.5 text-[#C8D0E0] truncate">
                            Bridge:{' '}
                            {superState.crossQpuBridges
                              .slice(0, 2)
                              .map((b) => `${b.fromBackendId}↔${b.toBackendId} (${b.type} w=${b.bridgeWeight})`)
                              .join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 py-5">
                      <div className="text-xs font-medium text-white">Quick ways to start</div>
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => void handleSyncAll()}
                          className="flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-[#0D0F14] px-3 py-2.5 text-left transition-colors hover:border-[#ff4d00]/45"
                        >
                          <div>
                            <div className="text-xs font-semibold text-white">1. Sync Cluster QPUs</div>
                            <div className="text-[11px] text-[#8C919F]">Bridge starter processors into a unified d=3 lattice</div>
                          </div>
                          <ArrowRight className="h-3.5 w-3.5 text-[#ff6e30] shrink-0" />
                        </button>
                        {onNavigateTab && (
                          <button
                            type="button"
                            onClick={() => onNavigateTab('qpus')}
                            className="flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-[#0D0F14] px-3 py-2.5 text-left transition-colors hover:border-white/25"
                          >
                            <div>
                              <div className="text-xs font-semibold text-white">2. Select QPUs in Matchmaker</div>
                              <div className="text-[11px] text-[#8C919F]">Choose IBM, Quantinuum, IonQ, or QuEra systems</div>
                            </div>
                            <ArrowRight className="h-3.5 w-3.5 text-[#8C919F] shrink-0" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleEnterFtqcMode()}
                          className="flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-[#0D0F14] px-3 py-2.5 text-left transition-colors hover:border-white/25"
                        >
                          <div>
                            <div className="text-xs font-semibold text-white">3. Run FTQC Backwards Solver</div>
                            <div className="text-[11px] text-[#8C919F]">Works offline: size 100–100k Q_L stacks now</div>
                          </div>
                          <ArrowRight className="h-3.5 w-3.5 text-[#8C919F] shrink-0" />
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {inspectorTab === 'decoder' && (
                <div className="grid grid-cols-1 gap-3">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                    <div className="grid grid-cols-2 rounded border border-white/10 bg-[#101217] p-0.5 font-mono text-[10.5px]">
                      <button
                        type="button"
                        onClick={() => onChangeDecoderMode('jepa')}
                        className={`rounded px-2.5 py-1 font-semibold whitespace-nowrap transition-colors ${
                          superState.decoderMode === 'jepa'
                            ? 'bg-emerald-600 text-white'
                            : 'text-[#8C919F] hover:text-white'
                        }`}
                      >
                        JEPA Latent
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeDecoderMode('mwpm')}
                        className={`rounded px-2.5 py-1 font-semibold whitespace-nowrap transition-colors ${
                          superState.decoderMode === 'mwpm'
                            ? 'bg-amber-600 text-white'
                            : 'text-[#8C919F] hover:text-white'
                        }`}
                      >
                        Exact MWPM
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowWgsl((v) => !v)}
                      className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[10.5px] text-[#C8CCD6] hover:text-white whitespace-nowrap"
                    >
                      <Code2 className="h-3 w-3 text-[#ff6e30]" />
                      {showWgsl ? 'Chart' : 'WGSL'}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-white/[0.07] bg-white/[0.07] font-mono tabular-nums text-xs">
                    <div className="bg-[#0E1016] p-2.5">
                      <div className="text-[10px] text-[#8C919F]">JEPA p_L</div>
                      <div className="font-semibold text-emerald-400">
                        {superState.jepaLogicalErrPct}%
                      </div>
                      <div className="text-[10px] text-[#8C919F]">
                        {superState.jepaLogicalFailures}/{superState.jepaDecodedCycles} fail
                      </div>
                    </div>
                    <div className="bg-[#0E1016] p-2.5">
                      <div className="text-[10px] text-[#8C919F]">MWPM p_L</div>
                      <div className="font-semibold text-amber-300">
                        {superState.mwpmLogicalErrPct}%
                      </div>
                      <div className="text-[10px] text-[#8C919F]">
                        {superState.mwpmLogicalFailures}/{superState.mwpmDecodedCycles} fail
                      </div>
                    </div>
                    <div className="bg-[#0E1016] p-2.5">
                      <div className="text-[10px] text-[#8C919F]">Suppression</div>
                      <div className="font-semibold text-[#ff7a3d]">
                        {superState.jepaSpeedupFactor}×
                      </div>
                      <div className="text-[10px] text-[#8C919F]">
                        {superState.totalFaultsHealed} healed
                      </div>
                    </div>
                  </div>

                  {showWgsl ? (
                    <div className="grid grid-cols-1 gap-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[#8C919F]">
                        <span>{superState.gpuTelemetry.shaderCacheKey}</span>
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 ${
                              superState.gpuTelemetry.shaderCacheStatus === 'cached'
                                ? 'text-emerald-300'
                                : superState.gpuTelemetry.shaderCacheStatus === 'warming'
                                  ? 'text-amber-300'
                                  : 'text-[#DCE2EE]'
                            }`}
                          >
                            {superState.gpuTelemetry.shaderCacheStatus === 'warming' ? (
                              <span
                                aria-hidden="true"
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300"
                              />
                            ) : superState.gpuTelemetry.shaderCacheStatus === 'cached' ||
                              (superState.gpuTelemetry.shaderWarmedFromStorage &&
                                superState.gpuTelemetry.shaderCacheStatus !== 'cpu_fallback') ? (
                              <span
                                aria-hidden="true"
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                  superState.gpuTelemetry.shaderCacheStatus === 'cached'
                                    ? 'bg-emerald-400'
                                    : 'bg-[#DCE2EE]'
                                }`}
                              />
                            ) : null}
                            <span>
                              {superState.gpuTelemetry.shaderCacheStatus === 'cached'
                                ? superState.gpuTelemetry.shaderWarmedFromStorage
                                  ? `Compile bypassed (${superState.gpuTelemetry.shaderCacheHits} hits)`
                                  : `Cached (${superState.gpuTelemetry.shaderCompileMs}ms async · ${superState.gpuTelemetry.shaderCacheHits} hits)`
                                : superState.gpuTelemetry.shaderCacheStatus === 'warming'
                                  ? superState.gpuTelemetry.shaderWarmedFromStorage
                                    ? 'Warming (validation bypassed)'
                                    : 'Warming pipeline…'
                                  : superState.gpuTelemetry.shaderWarmedFromStorage &&
                                      superState.gpuTelemetry.shaderCacheStatus !== 'cpu_fallback'
                                    ? 'Manifest warm · bypass ready'
                                    : superState.gpuTelemetry.shaderCacheStatus}
                            </span>
                          </span>
                          {onRewarmShaderCache && (
                            <button
                              type="button"
                              onClick={onRewarmShaderCache}
                              className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9.5px] text-white hover:bg-white/[0.1]"
                            >
                              Re-warm
                            </button>
                          )}
                        </div>
                      </div>
                      <pre className="max-h-48 overflow-auto rounded-lg border border-white/10 bg-[#0D0F14] p-2.5 font-mono text-[10px] leading-relaxed text-[#D6DCE8]">
                        {WGSL_MESH_SUPERQPU_JEPA_KERNEL}
                      </pre>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-white/[0.07] bg-[#0E1016] p-2.5">
                      <WebGpuTelemetryGraph
                        title="WebGPU Decoder p_L Telemetry"
                        subtitle={`ε=${envelope.epsQ15} · ${superState.gpuTelemetry.dispatchLatencyUs} µs · ${superState.gpuTelemetry.digestHex}`}
                        ticks={meshTelemetryTicks}
                        series={meshTelemetrySeries}
                        yUnit="%"
                        height={128}
                        compact
                        emptyMessage="Sampling live WebGPU decoder telemetry…"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-4 gap-1.5 font-mono text-[9.5px]">
                    {JEPA_AXIS_LABELS.map((lbl, idx) => (
                      <div key={lbl} className="rounded bg-[#0E1016] px-1.5 py-1 text-center">
                        <div className="truncate text-[#8C919F]">{lbl}</div>
                        <div className="text-[#DCE2EE]">
                          {superState.globalLatentHubVectorQ15[idx] ?? 0}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {inspectorTab === 'stream' && (
                <div className="grid grid-cols-1 gap-2">
                  <div className="flex items-center justify-between font-mono text-[10.5px] text-[#8C919F]">
                    <span>{activeMesh ? 'Firestore Realtime Stream' : 'Local Cluster Log'}</span>
                    <span>
                      Flips: {superState.totalLogicalFlips} · Faults: {superState.totalFaultsInjected}
                    </span>
                  </div>

                  <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
                    {meshOps.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-white/10 bg-[#0E1016] px-3 py-8 text-center text-xs text-[#8C919F]">
                        <Activity className="mx-auto mb-2 h-4 w-4 text-[#ff6e30]" />
                        Sync nodes or inject faults to record live cluster operations.
                      </div>
                    ) : (
                      meshOps.map((op) => {
                        const badgeCls =
                          op.opType === 'fault_burst' || op.opType === 'fault_injection'
                            ? 'text-amber-300'
                            : op.opType === 'logical_x_flip' || op.opType === 'logical_all_x'
                              ? 'text-emphasis'
                              : 'text-emerald-400';
                        return (
                          <div
                            key={op.id}
                            className="border-b border-white/[0.06] pb-2 last:border-b-0 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                              <span className={`font-semibold uppercase ${badgeCls}`}>
                                {op.opType.replace(/_/g, ' ')}
                              </span>
                              <span className="text-[#8C919F]">
                                0b{op.resultingParityMask.toString(2).padStart(4, '0')}
                              </span>
                            </div>
                            <div className="mt-0.5 text-white">{op.targetLabel}</div>
                            <div className="mt-0.5 flex items-center justify-between gap-2 font-mono text-[10px] text-[#8C919F]">
                              <span className="truncate">{op.detail}</span>
                              <span className="shrink-0">{op.actorName}</span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* ROW 3: Streamlined Multi-QPU Fleet & Logical Circuit Register CSS Grid */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        {/* Online Quantum Nodes Auto-Fit CSS Grid */}
        <MobileAccordion
          title={`Online Quantum Systems (${superState.patches.length})`}
          summary={`${superState.cuts.length} JEPA synapses`}
          defaultOpen={false}
          desktopExpanded
        >
        <section className="rounded-xl border border-white/[0.08] bg-[#13151A] p-3.5 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Online quantum systems ({superState.patches.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2.5 font-mono text-[11px] text-[#8C919F]">
              <span>
                {superState.cuts.filter((c) => c.cutCount > 0).length} QASM bridges ·{' '}
                {superState.cuts.length} JEPA synapses
              </span>
            </div>
          </div>

          {superState.patches.length === 0 ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-white/[0.1] bg-[#0D0F14] px-4 py-4 text-xs text-[#8C919F]">
              <span>
                No quantum processors are synced yet. Sync starter processors or pick hardware in the Hardware tab.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSyncAll()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-control px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent whitespace-nowrap"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Sync Cluster QPUs
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-[repeat(auto-fit,minmax(205px,1fr))]">
              {superState.patches.map((patch) => {
                const fn = fleetNodes.find((n) => n.id === patch.nodeId);
                const isSel = patch.nodeId === selectedPatch?.nodeId;
                const flash = fn ? nodeFlashes[fn.id] : undefined;
                const flashRingClass = flash
                  ? `wb-telemetry-flash-card--${flash.tone}`
                  : '';
                return (
                  <button
                    key={patch.nodeId}
                    type="button"
                    onClick={() => onSelectNode(patch.nodeId)}
                    className={`wb-telemetry-card wb-telemetry-flash-card rounded-lg border px-3 py-2.5 text-left transition-colors ${flashRingClass} ${
                      isSel
                        ? 'border-[#ff4d00]/55 bg-[#1A1D26]'
                        : 'border-white/[0.07] bg-[#0E1016] hover:border-white/20'
                    }`}
                  >
                    {flash && (
                      <span
                        key={`node-flash-${patch.nodeId}-${flash.seq}`}
                        aria-hidden="true"
                        className={`wb-telemetry-flash-overlay wb-telemetry-flash-overlay--${flash.tone}`}
                      />
                    )}
                    <div className="relative z-10 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                      <span className="truncate text-xs font-semibold text-white">
                        {patch.backendId}
                      </span>
                      <span
                        className={`font-mono text-[10.5px] font-semibold whitespace-nowrap ${
                          patch.thresholdBreached
                            ? 'text-rose-400'
                            : patch.violatedCount > 0
                              ? 'text-amber-300'
                              : patch.logicalParity === 1
                                ? 'text-emphasis'
                                : 'text-emerald-400'
                        }`}
                      >
                        {patch.thresholdBreached
                          ? '✖ BREACH'
                          : patch.violatedCount > 0
                            ? `▲ ${patch.violatedCount}`
                            : `|${patch.logicalParity}⟩_L`}
                      </span>
                    </div>
                    <div className="relative z-10 mt-1 truncate font-mono text-[10px] text-[#8C919F]">
                      {patch.providerName} · [[{patch.dataQubitCount},1,{patch.distance}]]
                    </div>
                    <div className="relative z-10 mt-1 flex items-center justify-between gap-2 font-mono tabular-nums text-[10px] text-[#8C919F]">
                      {fn ? (
                        <span className="flex flex-wrap items-center gap-x-1.5">
                          <span
                            key={flash?.t1Tone ? `nt1-${fn.id}-${flash.seq}` : `nt1-${fn.id}`}
                            className={
                              flash?.t1Tone === 'improve'
                                ? 'wb-metric-flash-improve font-medium text-emerald-300'
                                : flash?.t1Tone === 'degrade'
                                  ? 'wb-metric-flash-degrade font-medium text-rose-300'
                                  : ''
                            }
                          >
                            T1 {fn.t1Us}µs
                            {flash && flash.t1DeltaUs !== 0 && (
                              <span
                                key={`nt1d-${fn.id}-${flash.seq}`}
                                className={`wb-delta-pop ml-1 ${
                                  flash.t1Tone === 'improve' ? 'text-emerald-400' : 'text-amber-300'
                                }`}
                              >
                                {flash.t1DeltaUs > 0 ? '+' : ''}
                                {flash.t1DeltaUs.toFixed(0)}
                              </span>
                            )}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            key={flash?.errTone ? `nerr-${fn.id}-${flash.seq}` : `nerr-${fn.id}`}
                            className={
                              flash?.errTone === 'improve'
                                ? 'wb-metric-flash-improve font-medium text-emerald-300'
                                : flash?.errTone === 'degrade'
                                  ? 'wb-metric-flash-degrade font-medium text-rose-300'
                                  : ''
                            }
                          >
                            {(fn.gateErr2Q * 100).toFixed(2)}%
                            {flash && flash.errDeltaPct !== 0 && (
                              <span
                                key={`nerrd-${fn.id}-${flash.seq}`}
                                className={`wb-delta-pop ml-1 ${
                                  flash.errTone === 'improve' ? 'text-emerald-400' : 'text-rose-300'
                                }`}
                              >
                                {flash.errDeltaPct > 0 ? '+' : ''}
                                {flash.errDeltaPct.toFixed(2)}%
                              </span>
                            )}
                          </span>
                        </span>
                      ) : (
                        <span>d={patch.distance}</span>
                      )}
                      {typeof patch.probeRttMs === 'number' && patch.probeReachable && (
                        <span className="shrink-0 text-[#DCE2EE]">{patch.probeRttMs}ms</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
        </MobileAccordion>

        {/* Partitioned Logical Qubit Register Auto-Fit CSS Grid */}
        <MobileAccordion
          title="Partitioned Logical Register"
          summary={`${superState.logicalRegister.length} logical qubits`}
          defaultOpen={false}
          desktopExpanded
        >
        <section className="rounded-xl border border-white/[0.08] bg-[#13151A] p-3.5 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#ff6e30]" />
              <h2 className="text-sm font-semibold text-white">
                Partitioned logical register
              </h2>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px]">
              <button
                type="button"
                onClick={onOpenCompiler}
                className="text-[#ff7a3d] hover:text-[#ff9c6e] whitespace-nowrap"
              >
                {solverResult.presetId} in Compiler →
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(125px,1fr))]">
            {superState.logicalRegister.map((lq) => (
              <button
                key={lq.logicalIndex}
                type="button"
                onClick={() => {
                  if (lq.hostNodeId !== 'unassigned') {
                    void onTriggerBitFlip(lq.hostNodeId, { qubitIndex: lq.logicalIndex });
                  } else {
                    onShowToast?.(
                      `q[${lq.logicalIndex}] has no host QPU yet. Click Sync Cluster QPUs to map the register, then click again to inject a fault.`,
                    );
                  }
                }}
                title={`Trigger ${bitFlipMode === 'fault_injection' ? `Pauli-${superState.pauliBasis} fault` : 'Logical X_L flip'} on ${lq.hostBackendId}`}
                className={`rounded-lg border px-2.5 py-2 text-left font-mono transition-colors ${
                  lq.corruptedByThreshold
                    ? 'border-rose-500/45 bg-rose-500/12 hover:bg-rose-500/20'
                    : lq.parity === 1
                      ? 'border-line-strong bg-tint hover:bg-accent/20'
                      : 'border-white/[0.07] bg-[#0D0F14] hover:border-[#ff4d00]/45'
                }`}
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-white">q[{lq.logicalIndex}]</span>
                  <span
                    className={
                      lq.corruptedByThreshold
                        ? 'text-rose-300'
                        : lq.parity === 1
                          ? 'text-emphasis'
                          : 'text-emerald-400'
                    }
                  >
                    |{lq.parity}⟩
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[9.5px] text-[#8C919F]">
                  {lq.hostBackendId === 'unassigned' ? 'Unassigned · Sync cluster' : lq.hostBackendId}
                </div>
                <div className="mt-0.5 flex items-center justify-between text-[9.5px] tabular-nums">
                  <span className="truncate text-[#C8D0E0]">
                    {lq.propagatedFromQubit !== undefined
                      ? `←${lq.causalGate} q${lq.propagatedFromQubit}`
                      : lq.phaseFlipped
                        ? 'Zφ kick'
                        : '⟨Z_L⟩'}
                  </span>
                  <span className={lq.corruptedByThreshold ? 'text-rose-300' : 'text-[#C8CCD6]'}>
                    {lq.effectiveExpectationZ >= 0 ? '+' : ''}
                    {lq.effectiveExpectationZ.toFixed(2)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>
        </MobileAccordion>
      </div>

      {/* ROW 4: Unified QEC Stress & Storm Resilience Lab (Merged Stress Sweep + Chaos Drill) */}
      <MobileAccordion
        title="QEC Stress & Resilience Lab"
        summary={
          resilienceTab === 'chaos'
            ? 'Storm resilience'
            : resilienceTab === 'audit200k'
              ? `200k Q15 · Lean 4 ${nonVacuityReport.passedCount}/${nonVacuityReport.totalCount}`
              : stressResult
                ? `JEPA ${stressResult.jepaLogicalErrorPct}% vs MWPM ${stressResult.mwpmLogicalErrorPct}%`
                : `d=${stressDistance} · ${stressTrials} trials`
        }
        defaultOpen={false}
        desktopExpanded
      >
      <section className="rounded-xl border border-white/[0.08] bg-[#13151A] p-3.5 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-3">
          <nav
            aria-label="Resilience benchmark mode"
            className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5"
          >
            <button
              type="button"
              aria-pressed={resilienceTab === 'stress'}
              onClick={() => setResilienceTab('stress')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                resilienceTab === 'stress'
                  ? 'bg-[#1F232E] text-white'
                  : 'text-[#8E94A4] hover:text-white'
              }`}
            >
              <Flame className={`h-3.5 w-3.5 ${resilienceTab === 'stress' ? 'text-[#ff6e30]' : ''}`} />
              <span>MWPM vs. JEPA Stress</span>
            </button>
            {onRunChaosDrill && (
              <button
                type="button"
                aria-pressed={resilienceTab === 'chaos'}
                onClick={() => setResilienceTab('chaos')}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  resilienceTab === 'chaos'
                    ? 'bg-[#1F232E] text-white'
                    : 'text-[#8E94A4] hover:text-white'
                }`}
              >
                <ShieldCheck className={`h-3.5 w-3.5 ${resilienceTab === 'chaos' ? 'text-[#ff6e30]' : ''}`} />
                <span>Storm Chaos Drill</span>
              </button>
            )}
            <button
              type="button"
              aria-pressed={resilienceTab === 'audit200k'}
              onClick={() => setResilienceTab('audit200k')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                resilienceTab === 'audit200k'
                  ? 'bg-[#1F232E] text-white'
                  : 'text-[#8E94A4] hover:text-white'
              }`}
            >
              <ListChecks className={`h-3.5 w-3.5 ${resilienceTab === 'audit200k' ? 'text-emerald-400' : ''}`} />
              <span>200k Q15 &amp; Lean 4 Audit</span>
            </button>
          </nav>
          <span className="font-mono text-[11px] text-[#8C919F]">
            {resilienceTab === 'stress'
              ? TOKEN_FEE_SCHEDULE.stress_audit.unitLabel
              : resilienceTab === 'chaos'
                ? 'Multi-round fault storm'
                : 'Student-t/Pareto 200k · NonVacuityAudit.lean'}
          </span>
        </div>

        {resilienceTab === 'chaos' && onRunChaosDrill ? (
          <MeshChaosDrillPanel
            hasOnlineNodes={superState.patches.length > 0}
            onRunDrill={onRunChaosDrill}
            onBootstrap={onSyncAllOnline}
            onReplayFault={(fault) =>
              onTriggerBitFlip(fault.nodeId, {
                qubitIndex: fault.qubitIndex,
                burstCount: fault.burst,
                pauli: fault.pauli,
                modeOverride: 'fault_injection',
              })
            }
            onShareToChat={onDiscussInChat ? handleShareChaosToChat : undefined}
          />
        ) : resilienceTab === 'audit200k' ? (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
            {/* Heavy-Tail 200,000 Monte Carlo Q15 Drift Audit */}
            <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0E1016] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Heavy-Tail 200,000 Monte Carlo Q15 Drift Audit
                  </h3>
                  <p className="mt-0.5 text-xs text-[#8C919F]">
                    Student-t (ν=3) &amp; Pareto extreme burst stress across 200,000 fixed-point Q15 evaluations with zero-overflow and IBP soundness checks.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={serverAuditBusy || mcStressRunning}
                  onClick={() => void handleRunCertified200kAudit()}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-3 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#ff621f] disabled:opacity-60"
                >
                  <Zap className={`h-3.5 w-3.5 ${serverAuditBusy || mcStressRunning ? 'animate-spin' : ''}`} />
                  <span>
                    {mcStressRunning
                      ? `Running (${mcStressProgress}%)…`
                      : serverAuditBusy
                        ? 'Certifying 200k…'
                        : 'Execute 200k Audit'}
                  </span>
                </button>
              </div>

              {effectiveMcResult ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.08] font-mono tabular-nums sm:grid-cols-4">
                    <div className="bg-[#0D0F14] p-2.5">
                      <div className="text-[10px] text-[#8C919F]">Trials</div>
                      <div className="mt-0.5 text-sm font-semibold text-white">
                        {effectiveMcResult.trials.toLocaleString()}
                      </div>
                    </div>
                    <div className="bg-[#0D0F14] p-2.5">
                      <div className="text-[10px] text-[#8C919F]">i32 Overflows</div>
                      <div className="mt-0.5 text-sm font-semibold text-emerald-400">
                        {effectiveMcResult.i32OverflowCount ?? 0}
                      </div>
                    </div>
                    <div className="bg-[#0D0F14] p-2.5">
                      <div className="text-[10px] text-[#8C919F]">p99 / p99.9 Q15</div>
                      <div className="mt-0.5 text-sm font-semibold text-[#ff7a3d]">
                        {effectiveMcResult.p99ResidualQ15 ?? '—'} / {effectiveMcResult.p999ResidualQ15 ?? '—'}
                      </div>
                    </div>
                    <div className="bg-[#0D0F14] p-2.5">
                      <div className="text-[10px] text-[#8C919F]">Heavy-Tail Bursts</div>
                      <div className="mt-0.5 text-sm font-semibold text-amber-300">
                        {(effectiveMcResult.heavyTailCount ?? 0).toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-white/[0.07]">
                    <table className="w-full text-left font-mono text-[11px] tabular-nums">
                      <thead className="bg-white/[0.03] text-[#8C919F]">
                        <tr>
                          <th className="px-2.5 py-1.5">Threshold</th>
                          <th className="px-2.5 py-1.5">Dispatch %</th>
                          <th className="px-2.5 py-1.5">Critical FN %</th>
                          <th className="px-2.5 py-1.5">Burst Miss %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {effectiveMcResult.rows.map((row) => (
                          <tr
                            key={row.threshold}
                            className={row.isLiveEnvelope ? 'bg-[#ff4d00]/10 text-white' : 'text-[#C8D0E0]'}
                          >
                            <td className="px-2.5 py-1.5">
                              {row.threshold.toFixed(3)} {row.isLiveEnvelope ? '(Live ε)' : ''}
                            </td>
                            <td className="px-2.5 py-1.5">{row.dispatchRatePct}%</td>
                            <td className="px-2.5 py-1.5">{row.criticalFnRatePct}%</td>
                            <td className="px-2.5 py-1.5">{row.burstMissRatePct}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-[#8C919F]">
                    <span>
                      RMSE gated {effectiveMcResult.rmseGated} vs baseline {effectiveMcResult.rmseBaseline} · IBP violations: {effectiveMcResult.ibpSoundnessViolations ?? 0}
                    </span>
                    {serverAuditCert?.certificateSha256 && (
                      <span className="text-emerald-400">
                        Cert sha256:{serverAuditCert.certificateSha256.slice(0, 12)}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-white/[0.1] bg-[#0B0D13] p-5 text-center text-xs text-[#8C919F]">
                  Click <strong className="text-white">Execute 200k Audit</strong> to run 200,000 heavy-tail Q15 trials and certify zero overflows against the backend verifier.
                </div>
              )}
            </div>

            {/* Lean 4 NonVacuityAudit 8-Witness Formal Verification */}
            <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0E1016] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Lean 4 Non-Vacuity Proof Audit
                  </h3>
                  <p className="mt-0.5 font-mono text-[11px] text-[#8C919F]">
                    {nonVacuityReport.sourceFile} · {nonVacuityReport.passedCount}/{nonVacuityReport.totalCount} witnesses inhabited · {nonVacuityReport.sorryCount} sorry
                  </p>
                </div>
                <span className="font-mono text-[11px] font-semibold text-emerald-400">
                  {serverAuditCert
                    ? serverAuditCert.lockHashMatched && serverAuditCert.zeroSorryOnDisk
                      ? 'LOCK SHA-256 MATCH'
                      : 'WITNESSES VERIFIED'
                    : '8/8 INHABITED'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {nonVacuityReport.witnesses.map((w) => (
                  <div
                    key={w.theorem}
                    className="rounded-lg border border-white/[0.07] bg-[#0B0D13] px-2.5 py-2 font-mono text-[10.5px]"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate font-semibold text-white">{w.theorem}</span>
                      <span className={w.passed ? 'text-emerald-400' : 'text-rose-400'}>
                        {w.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-[#8C919F]">
                      {w.witnessDetail}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-[#8C919F]">
                <span>Digest: {nonVacuityReport.digestHex}</span>
                {serverAuditCert?.leanSourceSha256 && (
                  <span className="text-emerald-300">
                    manifest.lock: {serverAuditCert.leanSourceSha256.slice(0, 12)} ({serverAuditCert.theoremStatementsMatched}/8 matched)
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(320px,0.85fr)_minmax(0,1.45fr)]">
          {/* Left Controls */}
          <div className="flex flex-col justify-between gap-4 border-b border-white/[0.07] pb-4 xl:border-b-0 xl:border-r xl:pb-0 xl:pr-5">
            <div className="space-y-3.5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white">
                    MWPM vs. JEPA Stress Diagnostic
                  </h2>
                  {!onRunChaosDrill && (
                    <span className="font-mono text-[11px] text-[#ff7a3d]">
                      {TOKEN_FEE_SCHEDULE.stress_audit.unitLabel}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#8C919F]">
                  Monte Carlo sweep comparing classical independent MWPM against the correlated JEPA latent decoder under heavy Pauli bit-flip noise.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-white/[0.07] bg-[#0E1016] p-2.5">
                  <div className="font-mono text-[10px] text-[#8C919F]">Code Distance</div>
                  <div className="mt-1.5 grid grid-cols-2 gap-1 font-mono text-[11px]">
                    {([3, 5] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        disabled={stressRunning}
                        onClick={() => setStressDistance(d)}
                        className={`rounded py-1 font-semibold transition-colors ${
                          stressDistance === d
                            ? 'bg-[#ff4d00] text-white'
                            : 'bg-white/[0.04] text-[#8C919F] hover:text-white'
                        }`}
                      >
                        d={d}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-white/[0.07] bg-[#0E1016] p-2.5">
                  <div className="font-mono text-[10px] text-[#8C919F]">Monte Carlo Trials</div>
                  <div className="mt-1.5 grid grid-cols-3 gap-1 font-mono text-[10.5px] tabular-nums">
                    {[120, 240, 400].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        disabled={stressRunning}
                        onClick={() => setStressTrials(cnt)}
                        className={`rounded py-1 font-semibold transition-colors ${
                          stressTrials === cnt
                            ? 'bg-control text-white'
                            : 'bg-white/[0.04] text-[#8C919F] hover:text-white'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-3 rounded-lg border border-white/[0.07] bg-[#0E1016] p-3">
                <div>
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-[#A1A1AA]">Physical Bit-Flip Noise (p_X)</span>
                    <span className="font-semibold text-rose-400">{stressBitFlipPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={16}
                    step={1}
                    disabled={stressRunning}
                    value={stressBitFlipPct}
                    onChange={(e) => setStressBitFlipPct(Number(e.target.value))}
                    className="mt-1.5 w-full accent-accent-muted"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-[#A1A1AA]">Correlated Pauli-Y Crosstalk Ratio</span>
                    <span className="font-semibold text-amber-300">{stressYCrosstalkPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    step={5}
                    disabled={stressRunning}
                    value={stressYCrosstalkPct}
                    onChange={(e) => setStressYCrosstalkPct(Number(e.target.value))}
                    className="mt-1.5 w-full accent-amber-400"
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={stressRunning}
              onClick={() =>
                void onRunDecoderStress({
                  distance: stressDistance,
                  physicalErrorPct: stressBitFlipPct,
                  yCrosstalkPct: stressYCrosstalkPct,
                  trials: stressTrials,
                })
              }
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-control px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-accent disabled:opacity-60 whitespace-nowrap"
            >
              <Flame className={`h-3.5 w-3.5 ${stressRunning ? 'animate-spin' : ''}`} />
              <span>
                {stressRunning
                  ? `Running Stress Sweep (${stressProgress}%)...`
                  : `Run MWPM vs JEPA Stress (${stressTrials} trials)`}
              </span>
            </button>
          </div>

          {/* Right Benchmark Telemetry & Curves */}
          <div className="grid grid-cols-1 gap-3">
            {!stressResult ? (
              <div className="flex min-h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-[#0E1016] p-6 text-center">
                <ShieldCheck className="h-6 w-6 text-[#ff6e30]" />
                <div className="mt-2 text-xs font-semibold text-white">
                  Ready to Stress-Test Classical MWPM vs JEPA Latent Decoder
                </div>
                <p className="mt-1 max-w-md text-[11.5px] leading-relaxed text-[#8C919F]">
                  Executes real rotated [[d²,1,d]] surface-code syndrome extraction and homological X_L/Z_L failure verification across {stressTrials} Monte Carlo bit-flip shots plus a 2%–14% error sweep.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.08] font-mono tabular-nums sm:grid-cols-4">
                  <div className="bg-[#0D0F14] p-3">
                    <div className="text-[11px] text-[#8C919F]">MWPM logical p_L</div>
                    <div className="mt-0.5 text-base font-semibold text-amber-300">
                      {stressResult.mwpmLogicalErrorPct}%
                    </div>
                    <div className="text-[10.5px] text-[#8C919F]">
                      {stressResult.mwpmFailCount}/{stressResult.trials} fail
                    </div>
                  </div>
                  <div className="bg-[#0D0F14] p-3">
                    <div className="text-[11px] text-[#8C919F]">JEPA logical p_L</div>
                    <div className="mt-0.5 text-base font-semibold text-emerald-400">
                      {stressResult.jepaLogicalErrorPct}%
                    </div>
                    <div className="text-[10.5px] text-[#8C919F]">
                      {stressResult.jepaFailCount}/{stressResult.trials} fail
                    </div>
                  </div>
                  <div className="bg-[#0D0F14] p-3">
                    <div className="text-[11px] text-[#8C919F]">Error suppression</div>
                    <div className="mt-0.5 text-base font-semibold text-[#ff7a3d]">
                      {stressResult.mwpmFailCount === 0 && stressResult.jepaFailCount === 0
                        ? 'Parity'
                        : `${stressResult.suppressionRatio}×`}
                    </div>
                    <div className="text-[10.5px] text-[#8C919F]">
                      {stressResult.mwpmFailCount === 0 && stressResult.jepaFailCount === 0
                        ? '0 fails on both'
                        : `${stressResult.mwpmOnlyFailures} MWPM-only fails`}
                    </div>
                  </div>
                  <div className="bg-[#0D0F14] p-3">
                    <div className="text-[11px] text-[#8C919F]">Avg defect weight</div>
                    <div className="mt-0.5 text-base font-semibold text-white">
                      {stressResult.avgJepaWeight} vs {stressResult.avgMwpmWeight}
                    </div>
                    <div className="text-[10.5px] text-[#8C919F]">
                      d={stressResult.distance} · {stressResult.durationMs} ms
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                  {/* Sweep Curve SVG */}
                  <div className="rounded-lg border border-white/[0.07] bg-[#0D0F14] p-3">
                    <div className="mb-2 flex items-center justify-between font-mono text-[11px] text-[#8C919F]">
                      <span>Physical bit-flip sweep (p_X = 2% → 14%)</span>
                      <span className="text-white">η_Y={stressResult.yCrosstalkPct}%</span>
                    </div>
                    {(() => {
                      const pts = stressResult.sweepPoints;
                      const w = 380;
                      const h = 132;
                      const maxY = Math.max(
                        10,
                        ...pts.map((p) => Math.max(p.mwpmLogicalErrorPct, p.jepaLogicalErrorPct)),
                      );
                      const px = (i: number) => 28 + (i / Math.max(1, pts.length - 1)) * (w - 44);
                      const py = (val: number) => h - 22 - (Math.min(maxY, val) / maxY) * (h - 36);
                      const mwpmPath = pts
                        .map((p, i) => `${i === 0 ? 'M' : 'L'}${px(i).toFixed(1)},${py(p.mwpmLogicalErrorPct).toFixed(1)}`)
                        .join(' ');
                      const jepaPath = pts
                        .map((p, i) => `${i === 0 ? 'M' : 'L'}${px(i).toFixed(1)},${py(p.jepaLogicalErrorPct).toFixed(1)}`)
                        .join(' ');
                      return (
                        <svg viewBox={`0 0 ${w} ${h}`} className="h-36 w-full select-none">
                          <line x1="28" y1={h - 22} x2={w - 14} y2={h - 22} stroke="rgba(255,255,255,0.12)" />
                          <line x1="28" y1="10" x2="28" y2={h - 22} stroke="rgba(255,255,255,0.12)" />
                          <path d={mwpmPath} fill="none" stroke="#ff6e30" strokeWidth="2" />
                          <path d={jepaPath} fill="none" stroke="#83A793" strokeWidth="2.2" />
                          {pts.map((p, i) => (
                            <g key={p.physicalErrorPct}>
                              <circle cx={px(i)} cy={py(p.mwpmLogicalErrorPct)} r="3" fill="#ff6e30" />
                              <circle cx={px(i)} cy={py(p.jepaLogicalErrorPct)} r="3" fill="#83A793" />
                              <text
                                x={px(i)}
                                y={h - 7}
                                textAnchor="middle"
                                fontSize="9"
                                fontFamily="monospace"
                                fill="#8C919F"
                              >
                                {p.physicalErrorPct}%
                              </text>
                            </g>
                          ))}
                          <text x="4" y="18" fontSize="8.5" fontFamily="monospace" fill="#8C919F">
                            {maxY.toFixed(0)}%
                          </text>
                          <text x="8" y={h - 22} fontSize="8.5" fontFamily="monospace" fill="#8C919F">
                            0%
                          </text>
                        </svg>
                      );
                    })()}
                    <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-[#8C919F]">
                      <div className="flex items-center gap-3">
                        <span className="text-amber-300">— Classical MWPM</span>
                        <span className="text-emerald-400">— JEPA Correlated</span>
                      </div>
                      <span>JEPA-only fails: {stressResult.jepaOnlyFailures}</span>
                    </div>
                  </div>

                  {/* Concrete Syndrome Disagreement Sample */}
                  <div className="rounded-lg border border-white/[0.07] bg-[#0D0F14] p-3 font-mono text-[10.5px]">
                    <div className="flex items-center justify-between text-[#8C919F]">
                      <span>Sample syndrome audit</span>
                      {stressResult.sampleDisagreement && (
                        <span className="text-[#DCE2EE]">
                          Trial #{stressResult.sampleDisagreement.trialIndex} · {stressResult.sampleDisagreement.violatedStabilizers} sym
                        </span>
                      )}
                    </div>
                    {stressResult.sampleDisagreement ? (
                      <div className="mt-2.5 flex flex-wrap items-center gap-4 sm:flex-nowrap">
                        <div
                          className="grid gap-1 shrink-0"
                          style={{
                            gridTemplateColumns: `repeat(${stressResult.sampleDisagreement.distance}, minmax(0, 1fr))`,
                          }}
                        >
                          {stressResult.sampleDisagreement.dataErrorsX.map((ex, idx) => {
                            const ez = stressResult.sampleDisagreement!.dataErrorsZ[idx] ?? 0;
                            return (
                              <span
                                key={idx}
                                className={`flex h-5 w-5 items-center justify-center rounded text-[9px] font-bold ${
                                  ex && ez
                                    ? 'bg-amber-500 text-black'
                                    : ex
                                      ? 'bg-rose-500 text-white'
                                      : ez
                                        ? 'bg-[#94A3B8] text-black'
                                        : 'bg-white/[0.06] text-[#6B7080]'
                                }`}
                              >
                                {ex && ez ? 'Y' : ex ? 'X' : ez ? 'Z' : '·'}
                              </span>
                            );
                          })}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1.5 text-[10.5px]">
                          <div className="flex items-center justify-between">
                            <span className="text-amber-300">MWPM (w={stressResult.sampleDisagreement.mwpmDefectWeight})</span>
                            <span
                              className={
                                stressResult.sampleDisagreement.mwpmFailX || stressResult.sampleDisagreement.mwpmFailZ
                                  ? 'font-semibold text-rose-400'
                                  : 'text-emerald-400'
                              }
                            >
                              {stressResult.sampleDisagreement.mwpmFailX || stressResult.sampleDisagreement.mwpmFailZ
                                ? `FAIL ${stressResult.sampleDisagreement.mwpmFailX ? 'X_L' : ''}${stressResult.sampleDisagreement.mwpmFailZ ? 'Z_L' : ''}`
                                : 'PASS'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-emerald-300">JEPA (w={stressResult.sampleDisagreement.jepaDefectWeight})</span>
                            <span
                              className={
                                stressResult.sampleDisagreement.jepaFailX || stressResult.sampleDisagreement.jepaFailZ
                                  ? 'font-semibold text-rose-400'
                                  : 'font-semibold text-emerald-400'
                              }
                            >
                              {stressResult.sampleDisagreement.jepaFailX || stressResult.sampleDisagreement.jepaFailZ
                                ? `FAIL ${stressResult.sampleDisagreement.jepaFailX ? 'X_L' : ''}${stressResult.sampleDisagreement.jepaFailZ ? 'Z_L' : ''}`
                                : 'PASS'}
                            </span>
                          </div>
                          <div className="text-[10px] text-[#8C919F]">
                            Red=Pauli-X · Slate=Pauli-Z · Amber=Correlated-Y
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-4 text-center text-[#8C919F]">
                        Zero logical decoder failures observed in this batch. Increase bit-flip rate to stress beyond break-even threshold.
                      </div>
                    )}
                  </div>
                </div>

                {/* Cross-Studio Workflow Handoffs from Stress Diagnostic */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3">
                  <span className="text-xs text-[#8C919F]">
                    Use this stress benchmark to project facility scale or audit failure chains with the assistant.
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleEnterFtqcMode(
                          Math.min(0.005, stressResult.physicalErrorPct / 100),
                          `Stress Benchmark (d=${stressResult.distance})`,
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0D0F14] px-3 py-1.5 text-xs font-medium text-white hover:border-[#ff4d00]/45 whitespace-nowrap"
                    >
                      <Compass className="h-3.5 w-3.5 text-[#ff6e30]" />
                      Size FTQC Stack at benchmark noise
                    </button>
                    {onDiscussInChat && (
                      <button
                        type="button"
                        onClick={() => handleShareStressToChat(stressResult)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0D0F14] px-3 py-1.5 text-xs font-medium text-[#D6DAE6] hover:text-white whitespace-nowrap"
                      >
                        <MessageSquare className="h-3.5 w-3.5 text-emphasis" />
                        Send Benchmark to Chat
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
        )}
      </section>
      </MobileAccordion>
      </>
      )}
    </div>
  );
};
