import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useQpuMarket } from '../store/qpuMarketStore';
import {
  ChatKnowledgeAttachment,
  CliRunSpec,
  ConnectedQpuNode,
  JepaMeshRecommendation,
  JepaRefinementMode,
  KnowledgeStudioStage,
  ModalityKind,
  NavTab,
  PaygTokenPack,
  QpuCatalogSystem,
  QpuConnectionProfile,
  QpuProviderId,
  QuantumMeshDoc,
  QuantumMeshOpDoc,
  QuantumWorkspaceDoc,
  SavedResearchReport,
  TokenActionKey,
  TokenPurchaseSettlementReceipt,
  UserProfileDoc,
  UserWorkspacePrefs,
  WgpuTransportMode,
  WikiPaperDoc,
} from '../types/workbench';
import type { User } from 'firebase/auth';
import { shallowEqualObject, simulationStore, useSimSelector } from '../store/simulationStore';
import {
  PROBLEM_PRESET_PROMPTS,
  QPU_SYSTEM_BY_ID,
  solveJepaProblemToMesh,
} from '../engine/qpuCatalogAndPricing';
import { evaluateLeanVerificationSuite, leanSuiteLabel } from '../engine/leanSpecs';
import { ivlExpQ15 } from '../engine/formalMath';
import { buildApiHeaders } from '../lib/authHeaders';
import { getWorkbenchSessionId } from '../lib/sessionId';
import { TopBar } from './TopBar';
import { WorkspaceToolbar } from './WorkspaceToolbar';
import { AccountSettingsView } from './AccountSettingsView';
import { AgentsProofStudio, type AgentsProofTab } from './AgentsProofStudio';
import type { AuditSubTab } from './AuditStressView';
import { importWithReload, isChunkLoadError } from '../lib/chunkReload.ts';
import { FlywheelStrip } from './neural/FlywheelStrip';
import { hubTotals, useKernelHub } from '../services/useKernelHub.ts';
import { runKernelTests } from '../engine/kernelTests.ts';
import { requestNeuralWorkspace } from '../lib/neuralWorkspaceBus.ts';
import type { LocalChatMessage } from './ChatFirstView';
import type { ImportedMeshTelemetrySignal } from './MegascaleArchitectView';
import type { JepaAssistantTurn, ProbeTelemetryResult } from './QuantumHardwareView';
import type {
  ArchitectureSolution,
  BackwardsTargetSpec,
} from '../engine/megascaleArchitectEngine';

async function retryImport<T>(loader: () => Promise<T>): Promise<T> {
  const delays = [300, 700, 1200, 1800, 2500];
  for (let i = 0; i <= delays.length; i += 1) {
    try {
      return await loader();
    } catch (err) {
      // A missing hashed chunk means a newer build was deployed: retrying the
      // same URL can't help, so reload once to fetch the new index.html.
      if (isChunkLoadError(err) && i >= 1) return importWithReload(() => Promise.reject(err));
      if (i === delays.length) throw err;
      await new Promise((resolve) => globalThis.setTimeout(resolve, delays[i]));
    }
  }
  return loader();
}

const KnowledgeStudioView = lazy(() =>
  retryImport(() =>
    import('./KnowledgeStudioView').then((m) => ({ default: m.KnowledgeStudioView })),
  ),
);
const LeanWikiView = lazy(() =>
  retryImport(() => import('./LeanWikiView').then((m) => ({ default: m.LeanWikiView }))),
);
const ViewportView = lazy(() =>
  retryImport(() => import('./ViewportView').then((m) => ({ default: m.ViewportView }))),
);
const CompilerQpuView = lazy(() =>
  retryImport(() => import('./CompilerQpuView').then((m) => ({ default: m.CompilerQpuView }))),
);
const NeuralEngineView = lazy(() =>
  retryImport(() => import('./NeuralEngineView').then((m) => ({ default: m.NeuralEngineView }))),
);
const MeshSupercomputerView = lazy(() =>
  retryImport(() =>
    import('./MeshSupercomputerView').then((m) => ({ default: m.MeshSupercomputerView })),
  ),
);
const MegascaleArchitectView = lazy(() =>
  retryImport(() =>
    import('./MegascaleArchitectView').then((m) => ({ default: m.MegascaleArchitectView })),
  ),
);
const SweepsCliView = lazy(() =>
  retryImport(() => import('./SweepsCliView').then((m) => ({ default: m.SweepsCliView }))),
);
const AuditStressView = lazy(() =>
  retryImport(() => import('./AuditStressView').then((m) => ({ default: m.AuditStressView }))),
);
const ResearchAssistantView = lazy(() =>
  retryImport(() =>
    import('./ResearchAssistantView').then((m) => ({ default: m.ResearchAssistantView })),
  ),
);
const QpuConnectWizardModal = lazy(() =>
  retryImport(() =>
    import('./QpuConnectWizardModal').then((m) => ({ default: m.QpuConnectWizardModal })),
  ),
);
const MultiQpuMeshModal = lazy(() =>
  retryImport(() =>
    import('./MultiQpuMeshModal').then((m) => ({ default: m.MultiQpuMeshModal })),
  ),
);
const QuantumHardwareView = lazy(() =>
  retryImport(() =>
    import('./QuantumHardwareView').then((m) => ({ default: m.QuantumHardwareView })),
  ),
);


export const ConnectedTopBar: React.FC<{
  onSelectTab: (tab: NavTab) => void;
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  onOpenQpuConnect: () => void;
  onOpenMeshSync: () => void;
  userProfile: UserProfileDoc | null;
  authReady: boolean;
  onOpenAuth: (mode: 'signin' | 'signup') => void;
  onSignOut: () => void;
  onOpenPricing: () => void;
  onOpenAgentArmy?: () => void;
}> = ({
  onSelectTab,
  activeMesh,
  meshNodes,
  onOpenQpuConnect,
  onOpenMeshSync,
  userProfile,
  authReady,
  onOpenAuth,
  onSignOut,
  onOpenPricing,
  onOpenAgentArmy,
}) => {
  const localFleetNodes = useSimSelector((s) => s.localFleetNodes);
  const fleetNodes = activeMesh ? meshNodes : localFleetNodes;
  const connectedQpuCount = fleetNodes.filter((n) => n.status === 'synced').length;

  return (
    <TopBar
      onSelectTab={onSelectTab}
      hasConnectedQpu={fleetNodes.length > 0}
      connectedQpuCount={connectedQpuCount}
      onOpenQpuConnect={onOpenQpuConnect}
      onOpenMeshSync={onOpenMeshSync}
      userProfile={userProfile}
      authReady={authReady}
      onOpenAuth={onOpenAuth}
      onSignOut={onSignOut}
      onOpenPricing={onOpenPricing}
      onOpenAgentArmy={onOpenAgentArmy}
    />
  );
};

export const ConnectedWorkspaceToolbar: React.FC<{
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  viewMode3D: boolean;
  onToggleViewMode: () => void;
  onOpenCommandPalette: () => void;
  onOpenQpuConnect: () => void;
  onOpenMeshSync: () => void;
  userProfile: UserProfileDoc | null;
}> = ({
  activeMesh,
  meshNodes,
  viewMode3D,
  onToggleViewMode,
  onOpenCommandPalette,
  onOpenQpuConnect,
  onOpenMeshSync,
  userProfile,
}) => {
  const slice = useSimSelector(
    (s) => ({
      backend: s.backend,
      forceCpu: s.forceCpu,
      isPlaying: s.isPlaying,
      envelope: s.envelope,
      latestReport: s.latestReport,
      localFleetNodes: s.localFleetNodes,
    }),
    shallowEqualObject,
  );
  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;

  return (
    <WorkspaceToolbar
      backend={slice.backend}
      forceCpu={slice.forceCpu}
      onToggleForceCpu={simulationStore.toggleForceCpu}
      isPlaying={slice.isPlaying}
      onTogglePlay={simulationStore.togglePlay}
      onStepOnce={() => void simulationStore.executeSingleTick()}
      onReset={simulationStore.resetStream}
      envelope={slice.envelope}
      onApplyPreset={simulationStore.applyPreset}
      onChangeBatchWindow={(w) => simulationStore.updateEnvelope({ batchWindowTicks: w })}
      viewMode3D={viewMode3D}
      onToggleViewMode={onToggleViewMode}
      latestReport={slice.latestReport}
      onOpenCommandPalette={onOpenCommandPalette}
      fleetNodes={fleetNodes}
      onOpenQpuConnect={onOpenQpuConnect}
      onOpenMeshSync={onOpenMeshSync}
      onExportBundle={() => simulationStore.exportFullBundle(userProfile)}
    />
  );
};

export const ConnectedKnowledgeStudioTab: React.FC<{
  userProfile: UserProfileDoc | null;
  onNavigate: (tab: NavTab) => void;
  wikiPapers: WikiPaperDoc[];
  savedReports: SavedResearchReport[];
  stage: KnowledgeStudioStage;
  onChangeStage: (stage: KnowledgeStudioStage) => void;
  selectedPaperId: string;
  onSelectPaperId: (paperId: string) => void;
  onPublishWikiPaper: (paper: WikiPaperDoc) => Promise<void>;
  onUpdateWikiPaper: (paper: WikiPaperDoc) => void;
  onDeleteWikiPaper: (paperId: string) => Promise<void>;
  onSaveReport: (report: Omit<SavedResearchReport, 'ownerId' | 'updatedAtMs'>) => Promise<void>;
  onDeleteReport: (reportId: string) => Promise<void>;
  cloudSynced: boolean;
  onShowToast: (msg: string) => void;
  onBillTokenAction?: (action: TokenActionKey) => Promise<boolean>;
  chatMessages: LocalChatMessage[];
  chatStreaming: boolean;
  onSendGroundedChat: (prompt: string, attachments: ChatKnowledgeAttachment[]) => Promise<void>;
  onStopChatStreaming: () => void;
  onOpenChatWithAttachment: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
}> = ({
  userProfile,
  onNavigate,
  wikiPapers,
  savedReports,
  stage,
  onChangeStage,
  selectedPaperId,
  onSelectPaperId,
  onPublishWikiPaper,
  onUpdateWikiPaper,
  onDeleteWikiPaper,
  onSaveReport,
  onDeleteReport,
  cloudSynced,
  onShowToast,
  onBillTokenAction,
  chatMessages,
  chatStreaming,
  onSendGroundedChat,
  onStopChatStreaming,
  onOpenChatWithAttachment,
}) => {
  const slice = useSimSelector(
    (s) => ({
      envelope: s.envelope,
      jepaState: s.jepaState,
      agentJepaFabric: s.agentJepaFabric,
      latestReport: s.latestReport,
    }),
    shallowEqualObject,
  );

  return (
    <Suspense fallback={null}>
      <KnowledgeStudioView
        papers={wikiPapers}
        savedReports={savedReports}
        stage={stage}
        onChangeStage={onChangeStage}
        selectedPaperId={selectedPaperId}
        onSelectPaperId={onSelectPaperId}
        onPublishPaper={onPublishWikiPaper}
        onUpdatePaper={onUpdateWikiPaper}
        onDeletePaper={onDeleteWikiPaper}
        onSaveReport={onSaveReport}
        onDeleteReport={onDeleteReport}
        onTeachJepa={simulationStore.teachJepaFromWikiPaper}
        envelope={slice.envelope}
        jepaState={slice.jepaState}
        fabric={slice.agentJepaFabric}
        latestReport={slice.latestReport}
        userProfile={userProfile}
        cloudSynced={cloudSynced}
        onNavigate={onNavigate}
        onShowToast={onShowToast}
        onBillTokenAction={onBillTokenAction}
        onLoadQasmToComposer={(qasm) => simulationStore.loadQasmToComposer(qasm, false)}
        onApplyEnvelope={(patch) => simulationStore.updateEnvelope(patch)}
        chatMessages={chatMessages}
        chatStreaming={chatStreaming}
        onSendGroundedChat={onSendGroundedChat}
        onStopChatStreaming={onStopChatStreaming}
        onOpenChatWithAttachment={onOpenChatWithAttachment}
      />
    </Suspense>
  );
};

export const ConnectedOverviewTab: React.FC<{
  userProfile: UserProfileDoc | null;
  onNavigate: (tab: NavTab) => void;
  wikiPapers: WikiPaperDoc[];
  onPublishWikiPaper: (paper: WikiPaperDoc) => Promise<void>;
  onUpdateWikiPaper: (paper: WikiPaperDoc) => void;
  onDeleteWikiPaper: (paperId: string) => Promise<void>;
  cloudSynced: boolean;
}> = ({
  userProfile,
  onNavigate,
  wikiPapers,
  onPublishWikiPaper,
  onUpdateWikiPaper,
  onDeleteWikiPaper,
  cloudSynced,
}) => {
  const slice = useSimSelector(
    (s) => ({
      envelope: s.envelope,
      jepaState: s.jepaState,
      agentJepaFabric: s.agentJepaFabric,
      latestReport: s.latestReport,
    }),
    shallowEqualObject,
  );

  return (
    <Suspense fallback={null}>
      <LeanWikiView
        papers={wikiPapers}
        onPublishPaper={onPublishWikiPaper}
        onUpdatePaper={onUpdateWikiPaper}
        onDeletePaper={onDeleteWikiPaper}
        onTeachJepa={simulationStore.teachJepaFromWikiPaper}
        envelope={slice.envelope}
        jepaState={slice.jepaState}
        fabric={slice.agentJepaFabric}
        latestReport={slice.latestReport}
        userProfile={userProfile}
        cloudSynced={cloudSynced}
        onNavigate={onNavigate}
      />
    </Suspense>
  );
};

export const ConnectedViewportTab: React.FC<{
  userProfile: UserProfileDoc | null;
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  viewMode3D: boolean;
  onToggleViewMode3D: () => void;
  onNavigateTab: (tab: NavTab) => void;
  onDiscussInChat?: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
  onShowToast?: (msg: string) => void;
}> = ({
  userProfile,
  activeMesh,
  meshNodes,
  viewMode3D,
  onToggleViewMode3D,
  onNavigateTab,
  onDiscussInChat,
  onShowToast,
}) => {
  const slice = useSimSelector(
    (s) => ({
      tiles: s.tiles,
      selectedTileId: s.selectedTileId,
      envelope: s.envelope,
      regime: s.regime,
      latestReport: s.latestReport,
      history: s.history,
      tileCount: s.tileCount,
      crosstalkActive: s.crosstalkActive,
      driftIntensity: s.driftIntensity,
      circuitDepth: s.solverResult.depth,
      gateCount: s.solverResult.gateCount,
      isPlaying: s.isPlaying,
      backend: s.backend,
      forceCpu: s.forceCpu,
      modality: s.modality,
      wgpuDiagnostics: s.wgpuDiagnostics,
      webgpuPrecompileStatus: s.webgpuPrecompileStatus,
      webgpuPrecompileReport: s.webgpuPrecompileReport,
      connectingWebGpuNode: s.connectingWebGpuNode,
      universe: s.universe,
      universeGymRuns: s.universeGymRuns,
      universeLinks: s.universeLinks,
      universeGymRunning: s.universeGymRunning,
      universeGymProgress: s.universeGymProgress,
      universeGymSavedAt: s.universeGymSavedAt,
      surpriseFrames: s.surpriseFrames,
      surpriseHistory: s.surpriseHistory,
      dynamicsPredictor: s.dynamicsPredictor,
      localFleetNodes: s.localFleetNodes,
    }),
    shallowEqualObject,
  );

  useEffect(() => {
    if (slice.webgpuPrecompileStatus === 'idle') {
      void simulationStore.runPersistentWebGpuPrecompile({ silent: true });
    }
  }, [slice.webgpuPrecompileStatus]);

  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;
  const fleetOnlineCount = fleetNodes.filter((n) => n.status === 'synced').length;
  const wgpuAdapterName = slice.wgpuDiagnostics
    ? [slice.wgpuDiagnostics.vendor, slice.wgpuDiagnostics.device]
        .filter((v) => v && v !== 'unknown')
        .join(' ') || slice.wgpuDiagnostics.description || null
    : null;

  return (
    <Suspense fallback={null}>
      <ViewportView
        tiles={slice.tiles}
        selectedTileId={slice.selectedTileId}
        onSelectTile={simulationStore.setSelectedTileId}
        envelope={slice.envelope}
        onUpdateEnvelope={simulationStore.updateEnvelope}
        onApplyPreset={simulationStore.applyPreset}
        regime={slice.regime}
        onChangeRegime={simulationStore.setRegime}
        viewMode3D={viewMode3D}
        onToggleViewMode3D={onToggleViewMode3D}
        latestReport={slice.latestReport}
        history={slice.history}
        tileCount={slice.tileCount}
        onChangeTileCount={(count) => simulationStore.changeTileCount(count, userProfile)}
        crosstalkActive={slice.crosstalkActive}
        onToggleCrosstalk={simulationStore.toggleCrosstalk}
        driftIntensity={slice.driftIntensity}
        onChangeDriftIntensity={simulationStore.setDriftIntensity}
        circuitDepth={slice.circuitDepth}
        gateCount={slice.gateCount}
        isPlaying={slice.isPlaying}
        onTogglePlay={simulationStore.togglePlay}
        onStepOnce={simulationStore.stepOnce}
        onResetStream={simulationStore.resetStream}
        tick={slice.latestReport?.tick ?? 0}
        backend={slice.backend}
        forceCpu={slice.forceCpu}
        onToggleForceCpu={simulationStore.toggleForceCpu}
        modality={slice.modality}
        onChangeModality={simulationStore.setModality}
        onInjectAnomaly={simulationStore.injectFreeWillAnomaly}
        onRunExperiment={(lever, ticks) => simulationStore.runLatticeExperiment(lever, ticks)}
        onApplyLever={simulationStore.applyLatticeLever}
        wgpuAdapterName={wgpuAdapterName}
        webgpuPrecompileStatus={slice.webgpuPrecompileStatus}
        webgpuPrecompileReport={slice.webgpuPrecompileReport}
        onPrecompileWebGpu={(forceRecompile) =>
          simulationStore.runPersistentWebGpuPrecompile({ forceRecompile })
        }
        fleetNodesCount={fleetNodes.length}
        fleetOnlineCount={fleetOnlineCount}
        activeMeshName={activeMesh?.name ?? null}
        onNavigateTab={onNavigateTab}
        onDiscussInChat={onDiscussInChat}
        onShowToast={onShowToast}
        onSyncStitchedToMesh={(plan) =>
          simulationStore.syncStitchedHilbertToMesh({
            axis: plan.config.axis,
            partitionCount: plan.config.partitionCount,
            bondChi: plan.config.bondChi,
            globalFidelityPct: plan.globalFidelityPct,
          })
        }
        connectingWebGpuNode={slice.connectingWebGpuNode}
        universeModel={{
          universe: slice.universe,
          gymRuns: slice.universeGymRuns,
          universeLinks: slice.universeLinks,
          gymRunning: slice.universeGymRunning,
          gymProgress: slice.universeGymProgress,
          gymSavedAt: slice.universeGymSavedAt,
          envelope: slice.envelope,
          surpriseFrames: slice.surpriseFrames,
          surpriseHistory: slice.surpriseHistory,
          dynamicsPredictor: slice.dynamicsPredictor,
          onToggleDynamics: simulationStore.setDynamicsPredictorEnabled,
          onUseDynamicsPrior: simulationStore.setUseDynamicsPrior,
          onForgetDynamicsPrior: simulationStore.clearDynamicsPrior,
          onLoadUniverse: (seed) => simulationStore.loadUniverse(seed),
          onRunGym: (opts) => void simulationStore.runUniverseGym(opts),
        }}
        onConnectWebGpuNodeToMesh={async () => {
          await simulationStore.connectWebGpuMeshNodeAndVerify(fleetNodes, {
            activeMesh,
            uid: userProfile?.uid,
            displayName: userProfile?.displayName,
          });
          onNavigateTab('mesh');
        }}
      />
    </Suspense>
  );
};

export const ConnectedQuantumHardwareTab: React.FC<{
  userProfile: UserProfileDoc | null;
  isSignedIn: boolean;
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  onDeploySelectionToMesh: (
    selectedSystems: QpuCatalogSystem[],
    recommendation: JepaMeshRecommendation | null,
    targetTab: 'mesh' | 'compiler' | 'viewport',
  ) => Promise<void>;
  onPurchaseTokensWithSplit: (params: {
    packId: string;
    selectedSystemIds: string[];
    shotThousands?: number;
    problemQuery?: string;
  }) => Promise<TokenPurchaseSettlementReceipt | null>;
  onSellTokensWithSplit: (params: {
    systemId: string;
    shotThousands: number;
    heldShotThousands: number;
  }) => Promise<{ receipt: TokenPurchaseSettlementReceipt; netRedemptionUsd: number } | null>;
  onOpenAuth: (reason?: string) => void;
  onOpenPricing: () => void;
  onOpenQpuConnect?: () => void;
  onOpenMeshSync?: () => void;
  onDiscussInChat?: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
  onNavigateTab: (tab: NavTab) => void;
  onShowToast: (msg: string) => void;
  requestedVendorFilter?: { vendor: string; seq: number } | null;
  openListQpuSeq?: number;
  onPreviewCustomSystemInMesh?: (previewSystem: QpuCatalogSystem) => void;
}> = ({
  userProfile,
  isSignedIn,
  activeMesh,
  meshNodes,
  onDeploySelectionToMesh,
  onPurchaseTokensWithSplit,
  onSellTokensWithSplit,
  onOpenAuth,
  onOpenPricing,
  onOpenQpuConnect,
  onOpenMeshSync,
  onDiscussInChat,
  onNavigateTab,
  onShowToast,
  requestedVendorFilter,
  openListQpuSeq,
  onPreviewCustomSystemInMesh,
}) => {
  const localFleetNodes = useSimSelector((s) => s.localFleetNodes);
  const composerQasm = useSimSelector((s) => s.qasmSource);
  const composerShots = useSimSelector((s) => s.shots);
  const fleetNodes = activeMesh ? meshNodes : localFleetNodes;

  const [selectedIds, setSelectedIds] = useState<string[]>([
    'ibm_marrakesh_156q',
    'quantinuum_h2_1',
  ]);
  const [problemInput, setProblemInput] = useState<string>(PROBLEM_PRESET_PROMPTS[0].prompt);
  const [activeRefinement, setActiveRefinement] = useState<JepaRefinementMode>('balanced');
  const [includeUpcomingInJepa, setIncludeUpcomingInJepa] = useState<boolean>(false);
  const [configuredProviders, setConfiguredProviders] = useState<Record<string, boolean>>({});
  const [jepaRecommendation, setJepaRecommendation] = useState<JepaMeshRecommendation>(() =>
    solveJepaProblemToMesh(PROBLEM_PRESET_PROMPTS[0].prompt, {
      includeUpcoming: false,
      maxNodes: 2,
      configuredProviders: {},
      refinement: 'balanced',
    }),
  );
  const [assistantHistory, setAssistantHistory] = useState<JepaAssistantTurn[]>(() => [
    {
      id: 'init_turn',
      prompt: PROBLEM_PRESET_PROMPTS[0].prompt,
      refinement: 'balanced',
      recommendation: solveJepaProblemToMesh(PROBLEM_PRESET_PROMPTS[0].prompt, {
        includeUpcoming: false,
        maxNodes: 2,
        configuredProviders: {},
        refinement: 'balanced',
      }),
    },
  ]);
  const [probeResults, setProbeResults] = useState<Record<string, ProbeTelemetryResult>>({});
  const [lastDispatchSummary, setLastDispatchSummary] = useState<string | null>(null);
  const [ledgerReceipts, setLedgerReceipts] = useState<TokenPurchaseSettlementReceipt[]>([]);
  const [ledgerTotals, setLedgerTotals] = useState({
    totalGrossUsd: 0,
    totalPlatformFeeUsd: 0,
    totalQpuApiPayoutUsd: 0,
    receiptCount: 0,
  });
  const [checkoutMode, setCheckoutMode] = useState<'pack' | 'custom'>('pack');
  const [selectedPackId, setSelectedPackId] = useState<string>('pack_50k');
  const [shotThousands, setShotThousands] = useState<number>(4);
  // Holdings now live in the shared QPU market ledger (src/store/qpuMarketStore.ts).
  const { market: qpuMarket } = useQpuMarket();
  const heldShotsBySystem = useMemo(() => {
    const out: Record<string, number> = {};
    for (const lot of qpuMarket.lots) out[lot.systemId] = (out[lot.systemId] ?? 0) + lot.shots / 1000;
    return out;
  }, [qpuMarket.lots]);
  // Spot buys and sells settle through the ledger itself; nothing to adjust here.
  const handleAdjustHeldShots = useCallback((_systemId: string, _deltaK: number) => undefined, []);

  const handleApplyRecommendation = useCallback(
    (
      rec: JepaMeshRecommendation,
      promptText: string,
      refinement: JepaRefinementMode,
      allowRoadmapQpus: boolean,
      maxMeshQpus: number,
    ) => {
      setJepaRecommendation(rec);
      const filteredIds = rec.recommendedSystemIds
        .filter((id) => {
          const sys = QPU_SYSTEM_BY_ID[id];
          if (!sys) return false;
          if (!allowRoadmapQpus && sys.availability === 'upcoming') return false;
          return true;
        })
        .slice(0, maxMeshQpus);
      if (filteredIds.length > 0) {
        setSelectedIds(filteredIds);
      }
      setAssistantHistory((prev) => {
        const turn: JepaAssistantTurn = {
          id: `turn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          prompt: promptText,
          refinement,
          recommendation: rec,
        };
        const deduped = prev.filter(
          (t) => !(t.prompt === promptText && t.refinement === refinement),
        );
        return [turn, ...deduped].slice(0, 8);
      });
    },
    [],
  );

  const handleMergeProbeResults = useCallback((results: ProbeTelemetryResult[]) => {
    setProbeResults((prev) => {
      const next = { ...prev };
      for (const item of results) {
        next[item.providerId] = item;
      }
      return next;
    });
  }, []);

  const handleRefreshServerState = useCallback(async () => {
    try {
      const headers = await buildApiHeaders();
      const [provResp, ledgerResp] = await Promise.all([
        fetch('/api/qpu/providers', { headers }),
        fetch('/api/qpu/ledger', { headers }),
      ]);
      if (provResp.ok) {
        const provData = (await provResp.json()) as {
          providers?: Array<{ providerId: string; configured: boolean }>;
        };
        if (Array.isArray(provData.providers)) {
          const map: Record<string, boolean> = {};
          for (const p of provData.providers) {
            map[p.providerId] = Boolean(p.configured);
          }
          setConfiguredProviders(map);
        }
      }
      if (ledgerResp.ok) {
        const ledgerData = (await ledgerResp.json()) as {
          receipts?: TokenPurchaseSettlementReceipt[];
          totals?: {
            totalGrossUsd: number;
            totalPlatformFeeUsd: number;
            totalQpuApiPayoutUsd: number;
            receiptCount: number;
          };
        };
        if (Array.isArray(ledgerData.receipts)) {
          setLedgerReceipts(ledgerData.receipts);
        }
        if (ledgerData.totals) {
          setLedgerTotals(ledgerData.totals);
        }
      }
    } catch {
      // keep existing local state on network hiccup
    }
  }, []);

  return (
    <Suspense fallback={null}>
      <QuantumHardwareView
        userProfile={userProfile}
        isSignedIn={isSignedIn}
        fleetNodes={fleetNodes}
        selectedIds={selectedIds}
        onSetSelectedIds={setSelectedIds}
        problemInput={problemInput}
        onChangeProblemInput={setProblemInput}
        activeRefinement={activeRefinement}
        onChangeRefinement={setActiveRefinement}
        includeUpcomingInJepa={includeUpcomingInJepa}
        onChangeIncludeUpcomingInJepa={setIncludeUpcomingInJepa}
        jepaRecommendation={jepaRecommendation}
        assistantHistory={assistantHistory}
        onApplyRecommendation={handleApplyRecommendation}
        configuredProviders={configuredProviders}
        onSetConfiguredProviders={setConfiguredProviders}
        probeResults={probeResults}
        onMergeProbeResults={handleMergeProbeResults}
        lastDispatchSummary={lastDispatchSummary}
        onSetLastDispatchSummary={setLastDispatchSummary}
        ledgerReceipts={ledgerReceipts}
        ledgerTotals={ledgerTotals}
        checkoutMode={checkoutMode}
        onChangeCheckoutMode={setCheckoutMode}
        selectedPackId={selectedPackId}
        onChangeSelectedPackId={setSelectedPackId}
        shotThousands={shotThousands}
        onChangeShotThousands={setShotThousands}
        onRefreshServerState={handleRefreshServerState}
        onDeploySelectionToMesh={onDeploySelectionToMesh}
        onPurchaseTokensWithSplit={onPurchaseTokensWithSplit}
        onSellTokensWithSplit={onSellTokensWithSplit}
        heldShotsBySystem={heldShotsBySystem}
        onAdjustHeldShots={handleAdjustHeldShots}
        onOpenAuth={onOpenAuth}
        onOpenPricing={onOpenPricing}
        onOpenQpuConnect={onOpenQpuConnect}
        onOpenMeshSync={onOpenMeshSync}
        onDiscussInChat={onDiscussInChat}
        onSelectPreset={simulationStore.selectPreset}
        onNavigateTab={onNavigateTab}
        onShowToast={onShowToast}
        composerQasm={composerQasm}
        composerShots={composerShots}
        requestedVendorFilter={requestedVendorFilter}
        openListQpuSeq={openListQpuSeq}
        onPreviewCustomSystemInMesh={onPreviewCustomSystemInMesh}
      />
    </Suspense>
  );
};

export const ConnectedCompilerTab: React.FC<{
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  onOpenQpuConnect?: () => void;
  onOpenMeshSync: () => void;
  onDispatchDistributedRun: () => Promise<void>;
  onNavigateNeural: () => void;
  onNavigateTab?: (tab: NavTab) => void;
  onDiscussInChat?: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
}> = ({
  activeMesh,
  meshNodes,
  onOpenQpuConnect,
  onOpenMeshSync,
  onDispatchDistributedRun,
  onNavigateNeural,
  onNavigateTab,
  onDiscussInChat,
}) => {
  const slice = useSimSelector(
    (s) => ({
      selectedPresetId: s.selectedPresetId,
      qasmSource: s.qasmSource,
      shots: s.shots,
      solverResult: s.solverResult,
      modality: s.modality,
      driftIntensity: s.driftIntensity,
      crosstalkActive: s.crosstalkActive,
      qirNoiseGateEnabled: s.qirNoiseGateEnabled,
      qirJitterThresholdRad: s.qirJitterThresholdRad,
      qirMitigationMode: s.qirMitigationMode,
      qirLoopUnrollMode: s.qirLoopUnrollMode,
      qirInlineMode: s.qirInlineMode,
      abBenchmark: s.abBenchmark,
      qpuConnection: s.qpuConnection,
      localFleetNodes: s.localFleetNodes,
      envelope: s.envelope,
      regime: s.regime,
      tileCount: s.tileCount,
      webgpuPrecompileStatus: s.webgpuPrecompileStatus,
      tiles: s.tiles,
      weightsQ15: s.weightsQ15,
      wgpuDiagnostics: s.wgpuDiagnostics,
      parityVerified: s.latestReport?.parityVerified ?? true,
    }),
    shallowEqualObject,
  );
  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;

  return (
    <Suspense fallback={null}>
      <CompilerQpuView
        selectedPresetId={slice.selectedPresetId}
        qasmSource={slice.qasmSource}
        shots={slice.shots}
        solverResult={slice.solverResult}
        onSelectPreset={simulationStore.selectPreset}
        onChangeQasm={simulationStore.setQasmSource}
        onChangeShots={simulationStore.setShots}
        onRunSolver={simulationStore.runSolver}
        modality={slice.modality}
        onChangeModality={simulationStore.setModality}
        driftIntensity={slice.driftIntensity}
        onChangeDrift={simulationStore.setDriftIntensity}
        crosstalkActive={slice.crosstalkActive}
        onToggleCrosstalk={simulationStore.toggleCrosstalk}
        qirNoiseGateEnabled={slice.qirNoiseGateEnabled}
        onToggleQirNoiseGate={simulationStore.setQirNoiseGateEnabled}
        qirJitterThresholdRad={slice.qirJitterThresholdRad}
        onChangeQirJitterThreshold={simulationStore.setQirJitterThresholdRad}
        qirMitigationMode={slice.qirMitigationMode}
        onChangeQirMitigationMode={simulationStore.setQirMitigationMode}
        qirLoopUnrollMode={slice.qirLoopUnrollMode}
        onChangeQirLoopUnrollMode={simulationStore.setQirLoopUnrollMode}
        qirInlineMode={slice.qirInlineMode}
        onChangeQirInlineMode={simulationStore.setQirInlineMode}
        abBenchmark={slice.abBenchmark}
        qpuConnection={slice.qpuConnection}
        fleetNodes={fleetNodes}
        envelope={slice.envelope}
        regime={slice.regime}
        tileCount={slice.tileCount}
        webgpuPrecompileStatus={slice.webgpuPrecompileStatus}
        tiles={slice.tiles}
        weightsQ15={slice.weightsQ15}
        wgpuDiagnostics={slice.wgpuDiagnostics}
        parityVerified={slice.parityVerified}
        onAutoConfigureReggeVqe={() => simulationStore.autoConfigureReggeVqeSolver(null)}
        onOpenQpuConnect={onOpenQpuConnect ?? (() => simulationStore.setActiveTab('qpus'))}
        onOpenMeshSync={onOpenMeshSync}
        onDispatchDistributedRun={onDispatchDistributedRun}
        onRecordJournalEvent={simulationStore.recordJournalEvent}
        onExportQir={simulationStore.exportQirArtifacts}
        onNavigateNeural={onNavigateNeural}
        onNavigateTab={onNavigateTab}
        onDiscussInChat={onDiscussInChat}
      />
    </Suspense>
  );
};

export const ConnectedAgentsProofStudio: React.FC<{
  activeTab: AgentsProofTab;
  onSelectTab: (tab: NavTab) => void;
  onQuickRunStress: () => void;
  releaseCount: number;
  chainValid: boolean;
  children: React.ReactNode;
}> = ({
  activeTab,
  onSelectTab,
  onQuickRunStress,
  releaseCount,
  chainValid,
  children,
}) => {
  const slice = useSimSelector(
    (s) => ({
      stressRunning: s.stressRunning,
      stressProgress: s.stressProgress,
      jepaGeneration: s.agentJepaFabric.generation,
      surpriseHistory: s.surpriseHistory,
      envelope: s.envelope,
      tiles: s.tiles,
      weightsQ15: s.weightsQ15,
      sealedWindows: s.sealedWindows,
      depth: s.solverResult.depth,
      gateCount: s.solverResult.gateCount,
    }),
    shallowEqualObject,
  );

  const hub = useKernelHub();
  const totals = useMemo(() => hubTotals(hub), [hub]);
  const kernelTests = useMemo(() => runKernelTests(hub.kernels, slice.tiles), [hub.kernels, slice.tiles]);

  const leanSummary = useMemo(() => {
    const bsdInterval = ivlExpQ15(
      -slice.envelope.epsQ15 / 32768 - 0.04,
      -slice.envelope.epsQ15 / 32768 + 0.04,
    );
    const suite = evaluateLeanVerificationSuite({
      envelope: slice.envelope,
      tiles: slice.tiles,
      weightsQ15: slice.weightsQ15,
      sealedWindows: slice.sealedWindows,
      depth: slice.depth,
      gateCount: slice.gateCount,
      bsdInterval,
    });
    return {
      label: leanSuiteLabel(suite),
      allPassed: suite.allPassed,
    };
  }, [
    slice.envelope,
    slice.tiles,
    slice.weightsQ15,
    slice.sealedWindows,
    slice.depth,
    slice.gateCount,
  ]);

  return (
    <AgentsProofStudio
      activeTab={activeTab}
      onSelectTab={onSelectTab}
      onQuickRunStress={onQuickRunStress}
      stressRunning={slice.stressRunning}
      stressProgress={slice.stressProgress}
      jepaGeneration={slice.jepaGeneration}
      releaseCount={releaseCount}
      chainValid={chainValid}
      leanPassedLabel={leanSummary.label}
      leanAllPassed={leanSummary.allPassed}
      flywheel={
        <FlywheelStrip
          surpriseHistory={slice.surpriseHistory}
          candidates={totals.waitingOnDevice}
          solved={totals.solved}
          open={totals.open}
          openBountyCents={totals.openBountyCents}
          openBountyShotsK={totals.openBountyShotsK}
          hubOffline={hub.offline}
          testPassed={kernelTests.passed}
          testTotal={kernelTests.total}
          jepaGeneration={slice.jepaGeneration}
          envelope={slice.envelope}
          onRunMpcSteer={simulationStore.runFlywheelMpcSteer}
          onApplyEnvelope={simulationStore.updateEnvelope}
          onSelectTab={onSelectTab}
          onOpenKernelTests={() => {
            requestNeuralWorkspace('guardrails');
            onSelectTab('neural');
          }}
        />
      }
    >
      {children}
    </AgentsProofStudio>
  );
};

export const ConnectedNeuralTab: React.FC<{
  activeMesh?: QuantumMeshDoc | null;
  meshNodes?: ConnectedQpuNode[];
  onOpenCompiler: () => void;
  onRunStressAudit: () => void;
  onOpenFormalAudit?: () => void;
  onOpenKernels?: () => void;
}> = ({ activeMesh, meshNodes = [], onOpenCompiler, onRunStressAudit, onOpenFormalAudit, onOpenKernels }) => {
  const slice = useSimSelector(
    (s) => ({
      qasmSource: s.qasmSource,
      solverResult: s.solverResult,
      envelope: s.envelope,
      tiles: s.tiles,
      weightsQ15: s.weightsQ15,
      sealedWindows: s.sealedWindows,
      localFleetNodes: s.localFleetNodes,
      driftIntensity: s.driftIntensity,
      crosstalkActive: s.crosstalkActive,
      modality: s.modality,
      backendId: s.qpuConnection.backendId,
      wgpuDiagnostics: s.wgpuDiagnostics,
      freeWillState: s.freeWillState,
      jepaConfig: s.jepaConfig,
      jepaState: s.jepaState,
      agentJepaFabric: s.agentJepaFabric,
      openAiMathCorpus: s.openAiMathCorpus,
      flywheelHistory: s.flywheelHistory,
    }),
    shallowEqualObject,
  );
  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;

  return (
    <Suspense fallback={null}>
      <NeuralEngineView
        qasmSource={slice.qasmSource}
        solverResult={slice.solverResult}
        envelope={slice.envelope}
        tiles={slice.tiles}
        weightsQ15={slice.weightsQ15}
        sealedWindows={slice.sealedWindows}
        fleetNodes={fleetNodes}
        driftIntensity={slice.driftIntensity}
        crosstalkActive={slice.crosstalkActive}
        modality={slice.modality}
        backendId={slice.backendId}
        wgpuDiagnostics={slice.wgpuDiagnostics}
        freeWillState={slice.freeWillState}
        jepaConfig={slice.jepaConfig}
        jepaState={slice.jepaState}
        agentJepaFabric={slice.agentJepaFabric}
        openAiMathCorpus={slice.openAiMathCorpus}
        flywheelHistory={slice.flywheelHistory}
        onCatalogMeta={simulationStore.setOpenAiMathCatalogMeta}
        onIngestOpenAiMath={simulationStore.ingestOpenAiMathBatch}
        onUpdateJepaConfig={simulationStore.updateJepaConfig}
        onStepJepaRollout={simulationStore.stepJepaRollout}
        onInjectJepaPerturbation={simulationStore.injectJepaLatentPerturbation}
        onResetJepaEncoders={simulationStore.resetJepaEncoders}
        onInjectFreeWillAnomaly={simulationStore.injectFreeWillAnomaly}
        onToggleFreeWillAutoAdapt={simulationStore.toggleFreeWillAutoAdapt}
        onResetFreeWillHabit={simulationStore.resetFreeWillHabit}
        onRunAgentJepaFlywheel={simulationStore.runAgentJepaFlywheel}
        onSelectUniversalDomain={simulationStore.selectUniversalDomain}
        onImportCustomTrajectory={simulationStore.importCustomTrajectory}
        onDispatchJepaShardWindow={simulationStore.dispatchJepaShardWindow}
        onVerifyFabricReceiptReplay={simulationStore.verifyFabricReceiptReplay}
        onResetAgentJepaGenesis={simulationStore.resetAgentJepaGenesis}
        onApplyAgentProposedEnvelope={simulationStore.applyAgentProposedEnvelope}
        onLoadQasmToComposer={simulationStore.loadQasmToComposer}
        onOpenCompiler={onOpenCompiler}
        onRunStressAudit={onRunStressAudit}
        onOpenFormalAudit={onOpenFormalAudit}
        onOpenKernels={onOpenKernels}
      />
    </Suspense>
  );
};

export const ConnectedMeshTab: React.FC<{
  userProfile: UserProfileDoc | null;
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  cloudMeshOps: QuantumMeshOpDoc[];
  onOpenQpuWizard: () => void;
  onOpenMeshSync: () => void;
  onOpenCompiler: () => void;
  onNavigateTab?: (tab: NavTab) => void;
  onDeployFtqcToMesh?: (solution: ArchitectureSolution, spec: BackwardsTargetSpec) => Promise<void>;
  onPublishWikiPaper?: (paper: WikiPaperDoc) => Promise<void>;
  onOpenPublishedWikiPaper?: (paperId: string) => void;
  onLoadQasmToCompiler?: (qasm: string) => void;
  onDiscussInChat?: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
  onShowToast?: (msg: string) => void;
}> = ({
  userProfile,
  activeMesh,
  meshNodes,
  cloudMeshOps,
  onOpenQpuWizard,
  onOpenMeshSync,
  onOpenCompiler,
  onNavigateTab,
  onDeployFtqcToMesh,
  onPublishWikiPaper,
  onOpenPublishedWikiPaper,
  onLoadQasmToCompiler,
  onDiscussInChat,
  onShowToast,
}) => {
  const slice = useSimSelector(
    (s) => ({
      localFleetNodes: s.localFleetNodes,
      localMeshOps: s.localMeshOps,
      superQpuState: s.superQpuState,
      envelope: s.envelope,
      solverResult: s.solverResult,
      weightsQ15: s.weightsQ15,
      mcStressResult: s.stressResult,
      mcStressRunning: s.stressRunning,
      mcStressProgress: s.stressProgress,
      meshStressResult: s.meshStressResult,
      meshStressRunning: s.meshStressRunning,
      meshStressProgress: s.meshStressProgress,
      webgpuPrecompileStatus: s.webgpuPrecompileStatus,
      webgpuPrecompileReport: s.webgpuPrecompileReport,
      meshTelemetryVerification: s.meshTelemetryVerification,
      connectingWebGpuNode: s.connectingWebGpuNode,
      verifyingTelemetrySync: s.verifyingTelemetrySync,
    }),
    shallowEqualObject,
  );
  useEffect(() => {
    simulationStore.prewarmMeshWebGpu();
    if (slice.webgpuPrecompileStatus === 'idle') {
      void simulationStore.runPersistentWebGpuPrecompile({ silent: true });
    }
  }, [slice.webgpuPrecompileStatus]);

  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;
  const ops = activeMesh && cloudMeshOps.length > 0 ? cloudMeshOps : slice.localMeshOps;
  const ctx = {
    activeMesh,
    uid: userProfile?.uid,
    displayName: userProfile?.displayName,
  };

  return (
    <Suspense fallback={null}>
      <MeshSupercomputerView
        userProfile={userProfile}
        activeMesh={activeMesh}
        fleetNodes={fleetNodes}
        meshOps={ops}
        superState={slice.superQpuState}
        envelope={slice.envelope}
        weightsQ15={slice.weightsQ15}
        solverResult={slice.solverResult}
        onChangeBitFlipMode={simulationStore.setMeshBitFlipMode}
        onChangePauliBasis={simulationStore.setMeshPauliBasis}
        onChangeDecoderMode={simulationStore.setMeshDecoderMode}
        onStepDecodeNow={(nodeId) => simulationStore.stepDecodePatchNow(nodeId, fleetNodes)}
        onSelectNode={simulationStore.selectMeshNode}
        onSyncAllOnline={() => simulationStore.syncAllOnlineSuperQpu(fleetNodes, ctx)}
        onDeployWillowFleet={() => simulationStore.deployGoogleWillowFleet(fleetNodes, ctx)}
        onTriggerBitFlip={(nodeId, flipOpts) =>
          simulationStore.triggerMeshBitFlip(fleetNodes, nodeId, ctx, flipOpts)
        }
        onFlipAllLogicalX={() => simulationStore.flipAllLogicalXSuperQpu(fleetNodes, ctx)}
        onRunChaosDrill={(drillOpts) => simulationStore.runMeshChaosDrill(fleetNodes, drillOpts)}
        onOpenQpuWizard={onOpenQpuWizard}
        onOpenMeshSync={onOpenMeshSync}
        onOpenCompiler={onOpenCompiler}
        onNavigateTab={onNavigateTab}
        stressResult={slice.meshStressResult}
        stressRunning={slice.meshStressRunning}
        stressProgress={slice.meshStressProgress}
        onRunDecoderStress={simulationStore.runMeshDecoderStress}
        mcStressResult={slice.mcStressResult}
        mcStressRunning={slice.mcStressRunning}
        mcStressProgress={slice.mcStressProgress}
        onRunMonteCarlo200k={() => simulationStore.runStressTest(undefined, true)}
        onRewarmShaderCache={simulationStore.rewarmMeshWebGpu}
        webgpuPrecompileStatus={slice.webgpuPrecompileStatus}
        webgpuPrecompileReport={slice.webgpuPrecompileReport}
        meshTelemetryVerification={slice.meshTelemetryVerification}
        connectingWebGpuNode={slice.connectingWebGpuNode}
        verifyingTelemetrySync={slice.verifyingTelemetrySync}
        onPrecompileWebGpu={(forceRecompile) =>
          simulationStore.runPersistentWebGpuPrecompile({ forceRecompile })
        }
        onConnectWebGpuNode={() => simulationStore.connectWebGpuMeshNodeAndVerify(fleetNodes, ctx)}
        onVerifyTelemetrySync={() => simulationStore.verifyActiveMeshTelemetrySync(fleetNodes, ctx)}
        onDeployFtqcToMesh={onDeployFtqcToMesh}
        onPublishWikiPaper={onPublishWikiPaper}
        onOpenPublishedWikiPaper={onOpenPublishedWikiPaper}
        onTeachJepa={simulationStore.teachJepaFromWikiPaper}
        onLoadQasmToCompiler={onLoadQasmToCompiler}
        onDiscussInChat={onDiscussInChat}
        onShowToast={onShowToast}
      />
    </Suspense>
  );
};

export const ConnectedArchitectTab: React.FC<{
  userProfile: UserProfileDoc | null;
  importedMeshSignal?: ImportedMeshTelemetrySignal | null;
  onDeployToMesh: (solution: ArchitectureSolution, spec: BackwardsTargetSpec) => Promise<void>;
  onPublishWikiPaper: (paper: WikiPaperDoc) => Promise<void>;
  onOpenPublishedWikiPaper: (paperId: string) => void;
  onLoadQasmToCompiler: (qasm: string) => void;
  onDiscussInChat: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
  onShowToast: (msg: string) => void;
}> = ({
  userProfile,
  importedMeshSignal,
  onDeployToMesh,
  onPublishWikiPaper,
  onOpenPublishedWikiPaper,
  onLoadQasmToCompiler,
  onDiscussInChat,
  onShowToast,
}) => {
  const envelope = useSimSelector((s) => s.envelope);

  return (
    <Suspense fallback={null}>
      <MegascaleArchitectView
        userProfile={userProfile}
        liveEnvelope={envelope}
        importedMeshSignal={importedMeshSignal}
        onDeployToMesh={onDeployToMesh}
        onPublishWikiPaper={onPublishWikiPaper}
        onOpenPublishedWikiPaper={onOpenPublishedWikiPaper}
        onTeachJepa={simulationStore.teachJepaFromWikiPaper}
        onLoadQasmToCompiler={onLoadQasmToCompiler}
        onDiscussInChat={onDiscussInChat}
        onShowToast={onShowToast}
      />
    </Suspense>
  );
};

export const ConnectedSweepsTab: React.FC = () => {
  const slice = useSimSelector(
    (s) => ({
      tiles: s.tiles,
      envelope: s.envelope,
      weightsQ15: s.weightsQ15,
      sealedWindows: s.sealedWindows,
    }),
    shallowEqualObject,
  );

  const handleApplyEnvelope = useCallback(
    (eps: number, delta: number, resync: number) => {
      simulationStore.updateEnvelope({
        epsQ15: eps,
        maxDeltaQ15: delta,
        maxResyncTicks: resync,
      });
    },
    [],
  );

  const handleExecuteBatch = useCallback(
    (spec: CliRunSpec) => simulationStore.executeBatchTicks(spec),
    [],
  );

  return (
    <Suspense fallback={null}>
      <SweepsCliView
        tiles={slice.tiles}
        envelope={slice.envelope}
        weightsQ15={slice.weightsQ15}
        sealedWindows={slice.sealedWindows}
        onApplyEnvelope={handleApplyEnvelope}
        onExecuteBatchTicks={handleExecuteBatch}
        onLoadTraceTiles={simulationStore.loadTraceTiles}
      />
    </Suspense>
  );
};

export const ConnectedAuditTab: React.FC<{
  userProfile?: UserProfileDoc | null;
  requestedSubTab?: { tab: AuditSubTab; seq: number } | null;
  onOpenCompiler?: () => void;
}> = ({ userProfile = null, requestedSubTab = null, onOpenCompiler }) => {
  const slice = useSimSelector(
    (s) => ({
      envelope: s.envelope,
      tiles: s.tiles,
      dispatchJournal: s.dispatchJournal,
      sealedWindows: s.sealedWindows,
      federatedNodes: s.federatedNodes,
      weightsQ15: s.weightsQ15,
      distillationGen: s.distillationGen,
      stressResult: s.stressResult,
      stressRunning: s.stressRunning,
      stressProgress: s.stressProgress,
      hasFailureSamples: s.hasFailureSamples,
      qasmSource: s.qasmSource,
      numQubits: s.solverResult.numQubits,
      gateCount: s.solverResult.gateCount,
      depth: s.solverResult.depth,
      lastNonVacuityCertificate: s.lastNonVacuityCertificate,
    }),
    shallowEqualObject,
  );

  const handleApplySweepEnvelope = useCallback(
    (epsQ15: number, maxDeltaQ15: number, maxResyncTicks: number) => {
      simulationStore.updateEnvelope({ epsQ15, maxDeltaQ15, maxResyncTicks });
    },
    [],
  );

  const handleExecuteBatchTicks = useCallback(
    (spec: CliRunSpec) => simulationStore.executeBatchTicks(spec),
    [],
  );

  return (
    <Suspense fallback={null}>
      <AuditStressView
        envelope={slice.envelope}
        onUpdateEnvelope={simulationStore.updateEnvelope}
        onApplyPreset={simulationStore.applyPreset}
        tiles={slice.tiles}
        dispatchJournal={slice.dispatchJournal}
        onRecordJournalEvent={simulationStore.recordJournalEvent}
        sealedWindows={slice.sealedWindows}
        federatedNodes={slice.federatedNodes}
        onInjectTamper={simulationStore.injectTamper}
        onInjectByzantine={simulationStore.injectByzantine}
        onRecoverChain={simulationStore.recoverChain}
        weightsQ15={slice.weightsQ15}
        distillationGen={slice.distillationGen}
        stressResult={slice.stressResult}
        stressRunning={slice.stressRunning}
        stressProgress={slice.stressProgress}
        onRunStressTest={() => simulationStore.runStressTest()}
        onAutoDistill={simulationStore.autoDistill}
        hasFailureSamples={slice.hasFailureSamples}
        qasmSource={slice.qasmSource}
        numQubits={slice.numQubits}
        gateCount={slice.gateCount}
        depth={slice.depth}
        onApplySweepEnvelope={handleApplySweepEnvelope}
        onChangeTileCount={(count) => simulationStore.changeTileCount(count, userProfile)}
        onExecuteBatchTicks={handleExecuteBatchTicks}
        onLoadTraceTiles={simulationStore.loadTraceTiles}
        onResetTrace={simulationStore.resetStream}
        requestedSubTab={requestedSubTab}
        onOpenCompiler={onOpenCompiler}
        lastNonVacuityCertificate={slice.lastNonVacuityCertificate}
      />
    </Suspense>
  );
};

export const ConnectedAccountTab: React.FC<{
  firebaseUser: User | null;
  userProfile: UserProfileDoc | null;
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  ownedMeshes: QuantumMeshDoc[];
  savedWorkspaces: QuantumWorkspaceDoc[];
  prefs: UserWorkspacePrefs;
  onUpdatePrefs: (patch: Partial<UserWorkspacePrefs>) => void;
  onResetPrefs: () => void;
  onUpdateDisplayName: (name: string) => Promise<void>;
  onSendVerification: () => Promise<void>;
  onReloadAuthUser: () => Promise<void>;
  onSendPasswordReset: (email: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onOpenPricing: () => void;
  onOpenQpuConnect: () => void;
  onOpenMeshSync: () => void;
  onSelectMesh: (m: QuantumMeshDoc | null) => void;
  onToggleNodeDrift: (nodeId: string) => Promise<void>;
  onRemoveNode: (nodeId: string) => Promise<void>;
  onSaveWorkspace: (name: string) => Promise<void>;
  onDeleteWorkspace?: (workspaceId: string) => Promise<void>;
  onLoadWorkspace: (ws: QuantumWorkspaceDoc) => void;
  onBuyPaygTokens?: (pack: PaygTokenPack) => Promise<void>;
  onCancelMembership?: () => Promise<void>;
  isSandboxBilling?: boolean;
}> = (props) => {
  const slice = useSimSelector(
    (s) => ({
      wgpuDiagnostics: s.wgpuDiagnostics,
      backend: s.backend,
      forceCpu: s.forceCpu,
      localFleetNodes: s.localFleetNodes,
      envelope: s.envelope,
      regime: s.regime,
      modality: s.modality,
      tileCount: s.tileCount,
    }),
    shallowEqualObject,
  );
  const fleetNodes = props.activeMesh ? props.meshNodes : slice.localFleetNodes;

  return (
    <AccountSettingsView
      firebaseUser={props.firebaseUser}
      userProfile={props.userProfile}
      wgpuDiagnostics={slice.wgpuDiagnostics}
      backend={slice.backend}
      forceCpu={slice.forceCpu}
      onToggleForceCpu={simulationStore.toggleForceCpu}
      onProbeWgpu={simulationStore.probeWgpu}
      fleetNodes={fleetNodes}
      activeMesh={props.activeMesh}
      ownedMeshes={props.ownedMeshes}
      savedWorkspaces={props.savedWorkspaces}
      envelope={slice.envelope}
      onUpdateEnvelope={simulationStore.updateEnvelope}
      onApplyPreset={simulationStore.applyPreset}
      regime={slice.regime}
      onChangeRegime={simulationStore.setRegime}
      modality={slice.modality}
      onChangeModality={simulationStore.setModality}
      tileCount={slice.tileCount}
      onChangeTileCount={(count) => simulationStore.changeTileCount(count, props.userProfile)}
      prefs={props.prefs}
      onUpdatePrefs={props.onUpdatePrefs}
      onResetPrefs={props.onResetPrefs}
      onUpdateDisplayName={props.onUpdateDisplayName}
      onSendVerification={props.onSendVerification}
      onReloadAuthUser={props.onReloadAuthUser}
      onSendPasswordReset={props.onSendPasswordReset}
      onSignOut={props.onSignOut}
      onOpenPricing={props.onOpenPricing}
      onOpenQpuConnect={props.onOpenQpuConnect}
      onOpenMeshSync={props.onOpenMeshSync}
      onSelectMesh={props.onSelectMesh}
      onToggleNodeDrift={props.onToggleNodeDrift}
      onRemoveNode={props.onRemoveNode}
      onSaveWorkspace={props.onSaveWorkspace}
      onDeleteWorkspace={props.onDeleteWorkspace}
      onLoadWorkspace={props.onLoadWorkspace}
      onBuyPaygTokens={props.onBuyPaygTokens}
      onCancelMembership={props.onCancelMembership}
      isSandboxBilling={props.isSandboxBilling}
    />
  );
};

export const ConnectedResearchTab: React.FC<{
  onShowToast: (msg: string) => void;
  userProfile: UserProfileDoc | null;
  savedReports: SavedResearchReport[];
  onSaveReport: (report: Omit<SavedResearchReport, 'ownerId' | 'updatedAtMs'>) => Promise<void>;
  onDeleteReport: (reportId: string) => Promise<void>;
  onDiscussInChat: (summary: string) => void;
  onBillTokenAction?: (action: TokenActionKey) => Promise<boolean>;
}> = (props) => (
  <Suspense fallback={null}>
    <ResearchAssistantView
      onShowToast={props.onShowToast}
      userProfile={props.userProfile}
      savedReports={props.savedReports}
      onSaveReport={props.onSaveReport}
      onDeleteReport={props.onDeleteReport}
      onDiscussInChat={props.onDiscussInChat}
      onLoadQasmToComposer={(qasm) => simulationStore.loadQasmToComposer(qasm, false)}
      onBillTokenAction={props.onBillTokenAction}
    />
  </Suspense>
);

export const ConnectedQpuWizardModal: React.FC<{
  open: boolean;
  onClose: () => void;
  activeMesh: QuantumMeshDoc | null;
  meshNodes: ConnectedQpuNode[];
  onNavigateTab?: (tab: NavTab) => void;
  onCompleteHandshake: (next: {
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
  }) => Promise<QpuConnectionProfile>;
  onDisconnect: () => void;
}> = ({ open, onClose, activeMesh, meshNodes, onNavigateTab, onCompleteHandshake, onDisconnect }) => {
  const slice = useSimSelector(
    (s) => ({
      wgpuDiagnostics: s.wgpuDiagnostics,
      envelope: s.envelope,
      tileCount: s.tileCount,
      solverResult: s.solverResult,
      modality: s.modality,
      qpuConnection: s.qpuConnection,
      localFleetNodes: s.localFleetNodes,
    }),
    shallowEqualObject,
  );
  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;

  return (
    <Suspense fallback={null}>
      <QpuConnectWizardModal
        open={open}
        onClose={onClose}
        diagnostics={slice.wgpuDiagnostics}
        onProbeWgpu={simulationStore.probeWgpu}
        envelope={slice.envelope}
        onUpdateEnvelope={simulationStore.updateEnvelope}
        tileCount={slice.tileCount}
        solverResult={slice.solverResult}
        modality={slice.modality}
        onChangeModality={simulationStore.setModality}
        connection={slice.qpuConnection}
        connectedCount={fleetNodes.length}
        fleetNodes={fleetNodes}
        onNavigateTab={onNavigateTab}
        onCompleteHandshake={onCompleteHandshake}
        onDisconnect={onDisconnect}
      />
    </Suspense>
  );
};

export const ConnectedMeshModal: React.FC<{
  open: boolean;
  onClose: () => void;
  userProfile: UserProfileDoc | null;
  activeMesh: QuantumMeshDoc | null;
  ownedMeshes: QuantumMeshDoc[];
  meshNodes: ConnectedQpuNode[];
  onOpenQpuWizard: () => void;
  onOpenAuth: (reason?: string) => void;
  onCreateOnlineMesh: (name: string) => Promise<void>;
  onJoinOnlineMesh: (meshId: string, joinCode: string) => Promise<void>;
  onSelectOwnedMesh: (mesh: QuantumMeshDoc | null) => void;
  onDispatchDistributedRun: () => Promise<void>;
  onToggleNodeDrift: (nodeId: string) => Promise<void>;
  onRemoveNode: (nodeId: string) => Promise<void>;
  onAddHeldSystemsToFleet?: (systemIds: string[]) => void;
}> = ({
  open,
  onClose,
  userProfile,
  activeMesh,
  ownedMeshes,
  meshNodes,
  onAddHeldSystemsToFleet,
  onOpenQpuWizard,
  onOpenAuth,
  onCreateOnlineMesh,
  onJoinOnlineMesh,
  onSelectOwnedMesh,
  onDispatchDistributedRun,
  onToggleNodeDrift,
  onRemoveNode,
}) => {
  const slice = useSimSelector(
    (s) => ({
      localFleetNodes: s.localFleetNodes,
      dispatchLogs: s.dispatchLogs,
      envelope: s.envelope,
      solverResult: s.solverResult,
    }),
    shallowEqualObject,
  );
  const fleetNodes = activeMesh ? meshNodes : slice.localFleetNodes;

  return (
    <Suspense fallback={null}>
      <MultiQpuMeshModal
        open={open}
        onClose={onClose}
        userProfile={userProfile}
        activeMesh={activeMesh}
        ownedMeshes={ownedMeshes}
        fleetNodes={fleetNodes}
        dispatchLogs={slice.dispatchLogs}
        envelope={slice.envelope}
        solverResult={slice.solverResult}
        onOpenQpuWizard={onOpenQpuWizard}
        onOpenAuth={onOpenAuth}
        onCreateOnlineMesh={onCreateOnlineMesh}
        onJoinOnlineMesh={onJoinOnlineMesh}
        onSelectOwnedMesh={onSelectOwnedMesh}
        onDispatchDistributedRun={onDispatchDistributedRun}
        onToggleNodeDrift={onToggleNodeDrift}
        onRemoveNode={onRemoveNode}
        onAddHeldSystemsToFleet={onAddHeldSystemsToFleet}
      />
    </Suspense>
  );
};
