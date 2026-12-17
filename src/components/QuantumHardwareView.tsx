import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { buildApiHeaders } from '../lib/authHeaders';
import {
  Activity,
  ArrowRight,
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Cpu,
  Gauge,
  KeyRound,
  Layers,
  Lock,
  Network,
  Play,
  Plus,
  Receipt,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import {
  formatTokenCount,
  getTierMeshAllowance,
  getTotalAvailableTokens,
  hasActiveMembership,
  PAYG_TOKEN_PACKS,
  TIER_DEFINITIONS,
} from '../config/tiers';
import {
  QPU_API_PAYOUT_PCT,
  QPU_CATALOG_SYSTEMS,
  QPU_DOMAIN_LABELS,
  QPU_MODALITY_LABELS,
  QPU_SYSTEM_BY_ID,
  WORKBENCHQ_PLATFORM_FEE_PCT,
  computeCustomBundlePricing,
  computeRevenueSplitForSystems,
  solveJepaProblemToMesh,
} from '../engine/qpuCatalogAndPricing';
import { QUANTUM_CIRCUIT_PRESETS } from '../engine/quantumSolver';
import {
  profileCircuit,
  scoreCatalogForCircuit,
  type CatalogCircuitScore,
} from '../engine/quantumComputeInsights';
import { jepaFunctionBus } from '../engine/jepaFunctionBus';
import { buildJepaMarketplaceForecast } from '../engine/jepaMarketPredictor';
import { liveSseClient, useLiveSseClient } from '../engine/liveSseClient';
import { HardwareFrontierPanel, type FrontierCircuitSource } from './HardwareFrontierPanel';
import { HardwareBenchmarkSuitePanel } from './HardwareBenchmarkSuitePanel';
import { QpuPortfolioPanel } from './QpuPortfolioPanel';
import { QpuCardMarketTelemetry } from './QpuCardMarketTelemetry';
import { QuantumHeroHeader } from './QuantumHeroHeader';
import { getVendorBrandMeta, QpuVendorLogo } from './QpuVendorBrand';
import { WorkloadMatchmakerDrawer } from './WorkloadMatchmakerDrawer';
import { ListYourQpuModal } from './ListYourQpuModal';
import { MobileBottomSheet } from './mobile/MobilePrimitives';
import type {
  ChatKnowledgeAttachment,
  ConnectedQpuNode,
  JepaMeshRecommendation,
  JepaRefinementMode,
  NavTab,
  QpuCatalogSystem,
  QpuHardwareAvailability,
  QpuHardwareModality,
  TokenPurchaseSettlementReceipt,
  UserProfileDoc,
} from '../types/workbench';

/** Provider queue wait, readable: "45s", "12m", "3.5h", "2.1d". */
function formatQueueWait(seconds: number): string {
  if (seconds < 90) return `${Math.max(0, Math.round(seconds))}s`;
  if (seconds < 90 * 60) return `${Math.round(seconds / 60)}m`;
  if (seconds < 48 * 3600) return `${(seconds / 3600).toFixed(1)}h`;
  return `${(seconds / 86400).toFixed(1)}d`;
}

export interface JepaAssistantTurn {
  id: string;
  prompt: string;
  refinement: JepaRefinementMode;
  recommendation: JepaMeshRecommendation;
}

export interface ProbeTelemetryResult {
  providerId: string;
  reachable: boolean;
  status: number;
  latencyMs: number;
  endpoint: string;
}

interface ServerQpuJobRecord {
  jobId: string;
  providerId: string;
  backendId: string;
  shots: number;
  status: string;
  executionMode: string;
  expectationZ?: number;
  topBitstring?: string;
  createdAtMs: number;
}

interface QuantumHardwareViewProps {
  userProfile: UserProfileDoc | null;
  isSignedIn: boolean;
  fleetNodes: ConnectedQpuNode[];
  selectedIds: string[];
  onSetSelectedIds: (updater: string[] | ((prev: string[]) => string[])) => void;
  problemInput: string;
  onChangeProblemInput: (query: string) => void;
  activeRefinement: JepaRefinementMode;
  onChangeRefinement: (mode: JepaRefinementMode) => void;
  includeUpcomingInJepa: boolean;
  onChangeIncludeUpcomingInJepa: (include: boolean) => void;
  jepaRecommendation: JepaMeshRecommendation;
  assistantHistory: JepaAssistantTurn[];
  onApplyRecommendation: (
    rec: JepaMeshRecommendation,
    promptText: string,
    refinement: JepaRefinementMode,
    allowRoadmapQpus: boolean,
    maxMeshQpus: number,
  ) => void;
  configuredProviders: Record<string, boolean>;
  onSetConfiguredProviders: (map: Record<string, boolean>) => void;
  probeResults: Record<string, ProbeTelemetryResult>;
  onMergeProbeResults: (results: ProbeTelemetryResult[]) => void;
  lastDispatchSummary: string | null;
  onSetLastDispatchSummary: (summary: string | null) => void;
  ledgerReceipts: TokenPurchaseSettlementReceipt[];
  ledgerTotals: {
    totalGrossUsd: number;
    totalPlatformFeeUsd: number;
    totalQpuApiPayoutUsd: number;
    receiptCount: number;
  };
  checkoutMode: 'pack' | 'custom';
  onChangeCheckoutMode: (mode: 'pack' | 'custom') => void;
  selectedPackId: string;
  onChangeSelectedPackId: (packId: string) => void;
  shotThousands: number;
  onChangeShotThousands: (shotsK: number) => void;
  onRefreshServerState: () => Promise<void>;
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
  heldShotsBySystem: Record<string, number>;
  onAdjustHeldShots: (systemId: string, deltaK: number) => void;
  onOpenAuth: (reason?: string) => void;
  onOpenPricing: () => void;
  onOpenQpuConnect?: () => void;
  onOpenMeshSync?: () => void;
  onDiscussInChat?: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
  onSelectPreset?: (presetId: string) => void;
  onNavigateTab: (tab: NavTab) => void;
  onShowToast: (msg: string) => void;
  /** Current Compiler composer circuit, used to score every QPU on the frontier & catalog. */
  composerQasm?: string;
  composerShots?: number;
  /** External JEPA command-bus control hooks */
  requestedVendorFilter?: { vendor: string; seq: number } | null;
  openListQpuSeq?: number;
  onPreviewCustomSystemInMesh?: (previewSystem: QpuCatalogSystem) => void;
}

type AvailabilityFilter = 'all' | QpuHardwareAvailability;
type ModalityFilter = 'all' | QpuHardwareModality;
type ErrorBandFilter = 'all' | 'ultra_low' | 'sub_half';
type SortMode =
  | 'jepa_predicted'
  | 'circuit_value'
  | 'fidelity'
  | 'qubits'
  | 'price_low'
  | 'upcoming_first';
type SidebarDockTab = 'cart' | 'held' | 'ledger';

const SORT_OPTIONS: ReadonlyArray<{ key: SortMode; label: string; shortLabel: string }> = [
  { key: 'jepa_predicted', label: 'For You · JEPA', shortLabel: 'JEPA Match' },
  { key: 'circuit_value', label: 'Best Value', shortLabel: 'Best Value' },
  { key: 'fidelity', label: 'Lowest Error', shortLabel: 'Lowest 2Q' },
  { key: 'qubits', label: 'Most Qubits', shortLabel: 'Most Q' },
  { key: 'price_low', label: 'Lowest Price', shortLabel: 'Lowest $' },
  { key: 'upcoming_first', label: '2027 Roadmap', shortLabel: '2027' },
];

export const QuantumHardwareView: React.FC<QuantumHardwareViewProps> = ({
  userProfile,
  isSignedIn,
  fleetNodes,
  selectedIds,
  onSetSelectedIds,
  problemInput,
  onChangeProblemInput,
  activeRefinement,
  onChangeRefinement,
  includeUpcomingInJepa,
  onChangeIncludeUpcomingInJepa,
  jepaRecommendation,
  assistantHistory,
  onApplyRecommendation,
  configuredProviders,
  onSetConfiguredProviders,
  probeResults,
  onMergeProbeResults,
  lastDispatchSummary,
  onSetLastDispatchSummary,
  ledgerReceipts,
  ledgerTotals,
  checkoutMode,
  onChangeCheckoutMode,
  selectedPackId,
  onChangeSelectedPackId,
  shotThousands,
  onChangeShotThousands,
  onRefreshServerState,
  onDeploySelectionToMesh,
  onPurchaseTokensWithSplit,
  onSellTokensWithSplit,
  heldShotsBySystem,
  onAdjustHeldShots,
  onOpenAuth,
  onOpenPricing,
  onOpenQpuConnect,
  onOpenMeshSync,
  onDiscussInChat,
  onSelectPreset,
  onNavigateTab,
  onShowToast,
  composerQasm,
  composerShots,
  requestedVendorFilter,
  openListQpuSeq,
  onPreviewCustomSystemInMesh,
}) => {
  const allowance = useMemo(
    () => getTierMeshAllowance(userProfile, isSignedIn),
    [isSignedIn, userProfile],
  );
  const tierDef = TIER_DEFINITIONS[allowance.tierId];

  const liveSse = useLiveSseClient();
  const busSnap = useSyncExternalStore(
    jepaFunctionBus.subscribe,
    jepaFunctionBus.getSnapshot,
    jepaFunctionBus.getSnapshot,
  );

  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>('all');
  const [modalityFilter, setModalityFilter] = useState<ModalityFilter>('all');
  const [vendorFilter, setVendorFilter] = useState<string>('all');
  const [errorBandFilter, setErrorBandFilter] = useState<ErrorBandFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('jepa_predicted');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [listQpuModalOpen, setListQpuModalOpen] = useState<boolean>(false);
  const [hardwareTab, setHardwareTab] = useState<'marketplace' | 'benchmark'>('marketplace');

  const [sidebarTab, setSidebarTab] = useState<SidebarDockTab>('cart');
  const [serverJobs, setServerJobs] = useState<ServerQpuJobRecord[]>([]);
  const [mpcPlanning, setMpcPlanning] = useState<boolean>(false);

  useEffect(() => {
    liveSseClient.start();
  }, []);

  useEffect(() => {
    if (requestedVendorFilter && requestedVendorFilter.seq > 0) {
      setVendorFilter(requestedVendorFilter.vendor);
      setAvailabilityFilter('all');
      setModalityFilter('all');
      setErrorBandFilter('all');
    }
  }, [requestedVendorFilter]);

  useEffect(() => {
    if (openListQpuSeq && openListQpuSeq > 0) {
      setListQpuModalOpen(true);
    }
  }, [openListQpuSeq]);

  const [jepaLoading, setJepaLoading] = useState<boolean>(false);
  const [frontierExpanded, setFrontierExpanded] = useState<boolean>(false);
  const [splitDetailsOpen, setSplitDetailsOpen] = useState<boolean>(false);
  const [expandedSpecId, setExpandedSpecId] = useState<string | null>(null);
  const [probingProviderId, setProbingProviderId] = useState<string | null>(null);
  const [probingMesh, setProbingMesh] = useState<boolean>(false);
  const [dispatchingTestJob, setDispatchingTestJob] = useState<boolean>(false);
  const [purchasing, setPurchasing] = useState<boolean>(false);
  const [deployingTarget, setDeployingTarget] = useState<'mesh' | 'compiler' | 'viewport' | null>(null);
  const [deployingCardKey, setDeployingCardKey] = useState<string | null>(null);
  const [mobileCheckoutOpen, setMobileCheckoutOpen] = useState<boolean>(false);

  const refreshServerJobs = useCallback(async () => {
    if (!isSignedIn) {
      setServerJobs([]);
      return;
    }
    try {
      const headers = await buildApiHeaders();
      const resp = await fetch('/api/qpu/jobs', { headers });
      if (!resp.ok) return;
      const data = (await resp.json()) as { jobs?: ServerQpuJobRecord[] };
      if (Array.isArray(data.jobs)) {
        setServerJobs(data.jobs.slice(0, 10));
      }
    } catch {
      // ignore background job fetch error
    }
  }, [isSignedIn]);

  const matchedPreset = useMemo(
    () =>
      QUANTUM_CIRCUIT_PRESETS.find((p) => p.id === jepaRecommendation.recommendedCircuitPresetId) ??
      QUANTUM_CIRCUIT_PRESETS[0],
    [jepaRecommendation.recommendedCircuitPresetId],
  );

  const frontierSources = useMemo<FrontierCircuitSource[]>(() => {
    const list: FrontierCircuitSource[] = [];
    if (composerQasm && composerQasm.trim()) {
      list.push({ id: 'composer', label: 'Your Compiler circuit', qasm: composerQasm });
    }
    list.push({
      id: `preset_${matchedPreset.id}`,
      label: `Matched: ${matchedPreset.name}`,
      qasm: matchedPreset.qasm,
    });
    for (const p of QUANTUM_CIRCUIT_PRESETS) {
      if (p.id !== matchedPreset.id) {
        list.push({ id: `preset_${p.id}`, label: p.name, qasm: p.qasm });
      }
    }
    return list;
  }, [composerQasm, matchedPreset]);

  const [activeCircuitId, setActiveCircuitId] = useState<string>(
    composerQasm && composerQasm.trim() ? 'composer' : `preset_${matchedPreset.id}`,
  );
  const [frontierShots, setFrontierShots] = useState<number>(() => {
    const base = composerShots ?? 1024;
    return [256, 1024, 4096, 16384].includes(base) ? base : 1024;
  });

  const activeCircuitSource = useMemo(
    () => frontierSources.find((s) => s.id === activeCircuitId) ?? frontierSources[0],
    [activeCircuitId, frontierSources],
  );

  const activeCircuitProfile = useMemo(
    () => profileCircuit(activeCircuitSource?.qasm ?? ''),
    [activeCircuitSource?.qasm],
  );

  const circuitScores = useMemo(
    () => scoreCatalogForCircuit(activeCircuitProfile, frontierShots, QPU_CATALOG_SYSTEMS),
    [activeCircuitProfile, frontierShots],
  );

  const circuitScoreMap = useMemo(() => {
    const map = new Map<string, CatalogCircuitScore>();
    for (const s of circuitScores) map.set(s.systemId, s);
    return map;
  }, [circuitScores]);

  const jepaForecast = useMemo(
    () =>
      buildJepaMarketplaceForecast({
        systems: QPU_CATALOG_SYSTEMS,
        selectedIds,
        jepaRecommendation,
        circuitScoreMap,
        liveTelemetry: liveSse.qpuFleetTelemetry,
        busSnapshot: busSnap,
        heldShotsBySystem,
        allowRoadmapQpus: allowance.allowRoadmapQpus,
        maxMeshQpus: allowance.maxMeshQpus,
        configuredProviders,
        lastDispatchSummary,
      }),
    [
      allowance.allowRoadmapQpus,
      allowance.maxMeshQpus,
      busSnap,
      circuitScoreMap,
      configuredProviders,
      heldShotsBySystem,
      jepaRecommendation,
      lastDispatchSummary,
      liveSse.qpuFleetTelemetry,
      selectedIds,
    ],
  );

  // Keep selected QPUs aligned with subscription tier cap & roadmap rules
  useEffect(() => {
    onSetSelectedIds((prev) => {
      const eligible = prev.filter((id) => {
        const sys = QPU_SYSTEM_BY_ID[id];
        if (!sys) return false;
        if (!allowance.allowRoadmapQpus && sys.availability === 'upcoming') return false;
        return true;
      });
      const clamped = eligible.slice(0, allowance.maxMeshQpus);
      if (clamped.length === 0) {
        return ['ibm_marrakesh_156q', 'quantinuum_h2_1'].slice(0, allowance.maxMeshQpus);
      }
      if (
        clamped.length === prev.length &&
        clamped.every((id, index) => id === prev[index])
      ) {
        return prev;
      }
      return clamped;
    });
  }, [allowance.allowRoadmapQpus, allowance.maxMeshQpus, onSetSelectedIds]);

  useEffect(() => {
    if (!allowance.allowRoadmapQpus && includeUpcomingInJepa) {
      onChangeIncludeUpcomingInJepa(false);
    }
  }, [allowance.allowRoadmapQpus, includeUpcomingInJepa, onChangeIncludeUpcomingInJepa]);

  useEffect(() => {
    if (!isSignedIn) return;
    void onRefreshServerState();
    void refreshServerJobs();
  }, [isSignedIn, onRefreshServerState, refreshServerJobs]);

  const handleRunJepaSearch = useCallback(
    async (
      customPrompt?: string,
      refinementOverride?: JepaRefinementMode,
      includeUpcomingOverride?: boolean,
    ) => {
      const queryToRun = (customPrompt ?? problemInput).trim();
      if (!queryToRun) {
        onShowToast('Describe a chemistry, optimization, or QEC workload to match.');
        return;
      }

      const rawRefinement = refinementOverride ?? activeRefinement;
      const nextRefinement: JepaRefinementMode =
        rawRefinement === 'live_only' || rawRefinement === 'include_upcoming'
          ? 'balanced'
          : rawRefinement;
      const nextIncludeUpcoming =
        allowance.allowRoadmapQpus &&
        (includeUpcomingOverride ??
          (rawRefinement === 'live_only'
            ? false
            : rawRefinement === 'include_upcoming'
              ? true
              : includeUpcomingInJepa));

      const maxNodesForPlan = Math.min(3, allowance.maxMeshQpus);

      if (customPrompt !== undefined) onChangeProblemInput(customPrompt);
      if (refinementOverride !== undefined && nextRefinement !== activeRefinement) {
        onChangeRefinement(nextRefinement);
      }
      if (includeUpcomingOverride !== undefined) {
        onChangeIncludeUpcomingInJepa(nextIncludeUpcoming);
      }

      setJepaLoading(true);
      try {
        const headers = await buildApiHeaders();
        const resp = await fetch('/api/qpu/mesh-select', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            query: queryToRun,
            tier: allowance.tierId,
            includeUpcoming: nextIncludeUpcoming,
            maxNodes: maxNodesForPlan,
            refinement: nextRefinement,
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            recommendation?: JepaMeshRecommendation;
            configuredProviders?: Record<string, boolean>;
          };
          if (data.configuredProviders) {
            onSetConfiguredProviders(data.configuredProviders);
          }
          if (data.recommendation) {
            jepaFunctionBus.invoke(
              'qpus',
              `matchmaker:${data.recommendation.matchedDomain}`,
              () =>
                onApplyRecommendation(
                  data.recommendation!,
                  queryToRun,
                  nextRefinement,
                  allowance.allowRoadmapQpus,
                  allowance.maxMeshQpus,
                ),
              { summary: `JEPA matched ${data.recommendation.recommendedSystemIds.length} QPUs` },
            );
            return;
          }
        }
        const fallback = solveJepaProblemToMesh(queryToRun, {
          includeUpcoming: nextIncludeUpcoming,
          maxNodes: maxNodesForPlan,
          configuredProviders,
          refinement: nextRefinement,
        });
        onApplyRecommendation(
          fallback,
          queryToRun,
          nextRefinement,
          allowance.allowRoadmapQpus,
          allowance.maxMeshQpus,
        );
      } catch {
        const fallback = solveJepaProblemToMesh(queryToRun, {
          includeUpcoming: nextIncludeUpcoming,
          maxNodes: maxNodesForPlan,
          configuredProviders,
          refinement: nextRefinement,
        });
        onApplyRecommendation(
          fallback,
          queryToRun,
          nextRefinement,
          allowance.allowRoadmapQpus,
          allowance.maxMeshQpus,
        );
      } finally {
        setJepaLoading(false);
      }
    },
    [
      activeRefinement,
      allowance.allowRoadmapQpus,
      allowance.maxMeshQpus,
      allowance.tierId,
      configuredProviders,
      includeUpcomingInJepa,
      onApplyRecommendation,
      onChangeIncludeUpcomingInJepa,
      onChangeProblemInput,
      onChangeRefinement,
      onSetConfiguredProviders,
      onShowToast,
      problemInput,
    ],
  );

  const toggleSystemSelection = useCallback(
    (sys: QpuCatalogSystem) => {
      const currentlySelected = selectedIds.includes(sys.id);
      if (currentlySelected) {
        jepaFunctionBus.invoke(
          'qpus',
          `deselect_qpu:${sys.id}`,
          () => onSetSelectedIds((prev) => prev.filter((item) => item !== sys.id)),
          { summary: `Removed ${sys.name} from mesh` },
        );
        return;
      }

      if (sys.availability === 'upcoming' && !allowance.allowRoadmapQpus) {
        onShowToast(
          `${sys.name} (2027 Roadmap) requires Pro ($200/mo) or Quantum Lab.`,
        );
        onOpenPricing();
        return;
      }

      if (selectedIds.length >= allowance.maxMeshQpus) {
        onShowToast(
          `${allowance.tierName} allows up to ${allowance.maxMeshQpus} QPUs per mesh. Deselect one or upgrade.`,
        );
        onOpenPricing();
        return;
      }

      jepaFunctionBus.invoke(
        'qpus',
        `select_qpu:${sys.id}`,
        () => onSetSelectedIds((prev) => [...prev, sys.id]),
        { payloadHint: sys.physicalQubits, summary: `Added ${sys.name} to mesh` },
      );
    },
    [
      allowance.allowRoadmapQpus,
      allowance.maxMeshQpus,
      allowance.tierName,
      onOpenPricing,
      onSetSelectedIds,
      onShowToast,
      selectedIds,
    ],
  );

  const handleSelectBestSystems = useCallback(
    (systems: QpuCatalogSystem[]) => {
      const ids = systems
        .filter((s) => allowance.allowRoadmapQpus || s.availability === 'available_now')
        .slice(0, allowance.maxMeshQpus)
        .map((s) => s.id);
      if (ids.length === 0) return;
      jepaFunctionBus.invoke(
        'qpus',
        'select_pareto_top',
        () => onSetSelectedIds(ids),
        { summary: `Selected top ${ids.length} Pareto QPUs` },
      );
      onShowToast(
        `Selected top ${ids.length} Pareto value QPU${ids.length === 1 ? '' : 's'}.`,
      );
    },
    [
      allowance.allowRoadmapQpus,
      allowance.maxMeshQpus,
      onSetSelectedIds,
      onShowToast,
    ],
  );

  const handleRunParetoMpcPlan = useCallback(async () => {
    setMpcPlanning(true);
    try {
      const plan = await jepaFunctionBus.runDeterministicMpcPlan({
        marketSpreadPct: jepaForecast.marketSpreadPct,
        openKernelsCount: selectedIds.length,
        batchQueueDepth: busSnap.pendingBatchImports.length,
      });
      onShowToast(
        `JEPA MPC · ${plan.bestCandidate.shortLabel} (${plan.expectedEnergyDropPct.toFixed(1)}% ΔE · ${plan.ibpVerified ? 'IBP verified' : 'margin watch'})`,
      );
    } finally {
      setMpcPlanning(false);
    }
  }, [busSnap.pendingBatchImports.length, jepaForecast.marketSpreadPct, onShowToast, selectedIds.length]);

  const vendorFacets = useMemo(() => {
    const counts = new Map<string, number>();
    for (const sys of QPU_CATALOG_SYSTEMS) {
      counts.set(sys.vendorName, (counts.get(sys.vendorName) ?? 0) + 1);
    }
    const entries = Array.from(counts.entries()).sort((a, b) => {
      if (a[0] === 'Google Quantum AI') return -1;
      if (b[0] === 'Google Quantum AI') return 1;
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    });
    return entries.map(([vendorName, count]) => ({ vendorName, count }));
  }, []);

  const filteredSystems = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const list = QPU_CATALOG_SYSTEMS.filter((sys) => {
      if (vendorFilter !== 'all' && sys.vendorName !== vendorFilter) return false;
      if (availabilityFilter !== 'all' && sys.availability !== availabilityFilter) return false;
      if (modalityFilter !== 'all' && sys.hardwareModality !== modalityFilter) return false;
      if (errorBandFilter === 'ultra_low' && sys.twoQubitErrorPct > 0.2) return false;
      if (errorBandFilter === 'sub_half' && sys.twoQubitErrorPct > 0.5) return false;
      if (q) {
        const haystack = [
          sys.name,
          sys.vendorName,
          sys.architecture,
          sys.nativeGates,
          sys.connectivity,
          ...sys.bestDomains.map((d) => QPU_DOMAIN_LABELS[d]),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'jepa_predicted') {
        const pa = jepaForecast.predictionsBySystem.get(a.id)?.scoreQ15 ?? 0;
        const pb = jepaForecast.predictionsBySystem.get(b.id)?.scoreQ15 ?? 0;
        if (pb !== pa) return pb - pa;
        return a.twoQubitErrorPct - b.twoQubitErrorPct;
      }
      if (sortMode === 'circuit_value') {
        const sa = circuitScoreMap.get(a.id);
        const sb = circuitScoreMap.get(b.id);
        const fa = sa?.feasible ? 1 : 0;
        const fb = sb?.feasible ? 1 : 0;
        if (fa !== fb) return fb - fa;
        return (sb?.goodShotsPerUsd ?? 0) - (sa?.goodShotsPerUsd ?? 0);
      }
      if (sortMode === 'fidelity') return a.twoQubitErrorPct - b.twoQubitErrorPct;
      if (sortMode === 'qubits') return b.physicalQubits - a.physicalQubits;
      if (sortMode === 'price_low') return a.pricing.per1kShotsUsd - b.pricing.per1kShotsUsd;
      if (a.availability !== b.availability) return a.availability === 'upcoming' ? -1 : 1;
      return a.twoQubitErrorPct - b.twoQubitErrorPct;
    });
  }, [
    availabilityFilter,
    catalogSearch,
    circuitScoreMap,
    errorBandFilter,
    jepaForecast.predictionsBySystem,
    modalityFilter,
    sortMode,
    vendorFilter,
  ]);

  const availableNowCount = useMemo(
    () => QPU_CATALOG_SYSTEMS.filter((s) => s.availability === 'available_now').length,
    [],
  );
  const upcomingCount = useMemo(
    () => QPU_CATALOG_SYSTEMS.filter((s) => s.availability === 'upcoming').length,
    [],
  );
  const modalityBaseCounts = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const base = QPU_CATALOG_SYSTEMS.filter((sys) => {
      if (vendorFilter !== 'all' && sys.vendorName !== vendorFilter) return false;
      if (availabilityFilter !== 'all' && sys.availability !== availabilityFilter) return false;
      if (errorBandFilter === 'ultra_low' && sys.twoQubitErrorPct > 0.2) return false;
      if (errorBandFilter === 'sub_half' && sys.twoQubitErrorPct > 0.5) return false;
      if (q) {
        const haystack = [
          sys.name,
          sys.vendorName,
          sys.architecture,
          sys.nativeGates,
          sys.connectivity,
          ...sys.bestDomains.map((d) => QPU_DOMAIN_LABELS[d]),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    return {
      all: base.length,
      superconducting: base.filter((s) => s.hardwareModality === 'superconducting').length,
      neutral_atom: base.filter((s) => s.hardwareModality === 'neutral_atom').length,
      trapped_ion: base.filter((s) => s.hardwareModality === 'trapped_ion').length,
      photonic: base.filter((s) => s.hardwareModality === 'photonic').length,
      annealing: base.filter((s) => s.hardwareModality === 'annealing').length,
    };
  }, [availabilityFilter, catalogSearch, errorBandFilter, vendorFilter]);

  const hasActiveFilters =
    vendorFilter !== 'all' ||
    availabilityFilter !== 'all' ||
    modalityFilter !== 'all' ||
    errorBandFilter !== 'all' ||
    sortMode !== 'jepa_predicted' ||
    catalogSearch.trim().length > 0;

  const resetCatalogFilters = useCallback(() => {
    setVendorFilter('all');
    setAvailabilityFilter('all');
    setModalityFilter('all');
    setErrorBandFilter('all');
    setSortMode('jepa_predicted');
    setCatalogSearch('');
  }, []);

  const selectedSystems = useMemo(
    () =>
      selectedIds
        .map((id) => QPU_SYSTEM_BY_ID[id])
        .filter((s): s is QpuCatalogSystem => Boolean(s)),
    [selectedIds],
  );

  const selectedSummary = useMemo(() => {
    const totalPhysicalQ = selectedSystems.reduce((acc, s) => acc + s.physicalQubits, 0);
    const avgErr =
      selectedSystems.length > 0
        ? selectedSystems.reduce((acc, s) => acc + s.twoQubitErrorPct, 0) / selectedSystems.length
        : 0;
    const per1kRunTokens = selectedSystems.reduce(
      (acc, s) => acc + s.pricing.tokensPer1kShots,
      0,
    );
    return { totalPhysicalQ, avgErr, per1kRunTokens };
  }, [selectedSystems]);

  const lowestTwoQubitErr = useMemo(
    () => Math.min(...QPU_CATALOG_SYSTEMS.map((s) => s.twoQubitErrorPct)),
    [],
  );

  const totalHeldShotsK = useMemo(
    () => Object.values(heldShotsBySystem).reduce((acc, v) => acc + (v > 0 ? v : 0), 0),
    [heldShotsBySystem],
  );

  const directConfiguredCount = useMemo(
    () => Object.values(configuredProviders).filter(Boolean).length,
    [configuredProviders],
  );

  const activePack = useMemo(
    () => PAYG_TOKEN_PACKS.find((p) => p.id === selectedPackId) ?? PAYG_TOKEN_PACKS[0],
    [selectedPackId],
  );

  const customBundlePreview = useMemo(
    () => computeCustomBundlePricing(selectedIds, shotThousands),
    [selectedIds, shotThousands],
  );

  const activeSplitPreview = useMemo(() => {
    const grossUsd = checkoutMode === 'pack' ? activePack.priceUsd : customBundlePreview.grossUsd;
    const tokens =
      checkoutMode === 'pack' ? activePack.tokens : customBundlePreview.tokensAmount;
    return computeRevenueSplitForSystems(grossUsd, tokens, selectedIds, configuredProviders);
  }, [activePack, checkoutMode, configuredProviders, customBundlePreview, selectedIds]);

  const memberActive = isSignedIn && hasActiveMembership(userProfile);
  const availableUserTokens = getTotalAvailableTokens(userProfile);

  const probeProviders = useCallback(
    async (providerIds: string[], singleMode = false) => {
      const uniqueProviders = Array.from(new Set(providerIds));
      if (uniqueProviders.length === 0) return;
      if (singleMode) {
        setProbingProviderId(uniqueProviders[0]);
      } else {
        setProbingMesh(true);
      }
      try {
        const results = await Promise.all(
          uniqueProviders.map(async (providerId) => {
            try {
              const headers = await buildApiHeaders();
              const resp = await fetch('/api/qpu/probe', {
                method: 'POST',
                headers,
                body: JSON.stringify({ providerId }),
              });
              const data = (await resp.json().catch(() => ({}))) as {
                reachable?: boolean;
                status?: number;
                latencyMs?: number;
                endpoint?: string;
              };
              if (!resp.ok) {
                return {
                  providerId,
                  reachable: false,
                  status: resp.status,
                  latencyMs: 0,
                  endpoint: String(data.endpoint ?? ''),
                } satisfies ProbeTelemetryResult;
              }
              return {
                providerId,
                reachable: Boolean(data.reachable),
                status: Number(data.status ?? resp.status),
                latencyMs: Number(data.latencyMs ?? 0),
                endpoint: String(data.endpoint ?? ''),
              } satisfies ProbeTelemetryResult;
            } catch {
              return {
                providerId,
                reachable: false,
                status: 0,
                latencyMs: 0,
                endpoint: '',
              } satisfies ProbeTelemetryResult;
            }
          }),
        );
        onMergeProbeResults(results);
        jepaFunctionBus.invoke(
          'qpus',
          `probe:${uniqueProviders.join(',')}`,
          () => results.length,
          { summary: `Probed ${results.length} QPU gateway(s)` },
        );
        const reachableCount = results.filter((r) => r.reachable).length;
        onShowToast(
          results.length === 1
            ? `${results[0].providerId}: ${results[0].reachable ? `HTTP ${results[0].status} (${results[0].latencyMs}ms)` : 'unreachable'}`
            : `Probed ${results.length} gateways: ${reachableCount}/${results.length} reachable.`,
        );
      } finally {
        setProbingProviderId(null);
        setProbingMesh(false);
      }
    },
    [onMergeProbeResults, onShowToast],
  );

  const handleProbeSelectedMesh = useCallback(async () => {
    if (selectedSystems.length === 0) {
      onShowToast('Select at least one QPU to probe its API gateway.');
      return;
    }
    await probeProviders(selectedSystems.map((s) => s.providerId));
  }, [onShowToast, probeProviders, selectedSystems]);

  const handleRunCalibratedMeshDispatch = useCallback(async () => {
    if (!isSignedIn) {
      onOpenAuth('Sign in to run a calibrated API test and record your 25/75 settlement receipt.');
      return;
    }
    if (selectedSystems.length === 0) {
      onShowToast('Select at least one QPU before running an API test.');
      return;
    }
    const primary = selectedSystems[0];
    const programQasm = activeCircuitSource?.qasm || matchedPreset.qasm;
    const circuitLabel = activeCircuitSource?.label || matchedPreset.name;

    setDispatchingTestJob(true);
    try {
      const resp = await fetch('/api/qpu/submit', {
        method: 'POST',
        headers: await buildApiHeaders(),
        body: JSON.stringify({
          providerId: primary.providerId,
          backendId: primary.backendId,
          dialect: 'openqasm3',
          program: programQasm,
          shots: frontierShots,
          selectedSystemIds: selectedSystems.map((s) => s.id),
          problemQuery: jepaRecommendation.query,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        error?: string;
        job?: {
          jobId: string;
          backendId: string;
          executionMode: string;
          expectationZ?: number;
          topBitstring?: string;
        };
        settlement?: TokenPurchaseSettlementReceipt;
      };
      if (!resp.ok || !data.job) {
        throw new Error(data.error || 'Mesh QPU API dispatch failed.');
      }
      jepaFunctionBus.invoke(
        'qpus',
        `dispatch:${primary.id}`,
        () => data.job!.jobId,
        { payloadHint: frontierShots, summary: `Dispatched ${circuitLabel} to ${data.job.backendId}` },
      );
      onSetLastDispatchSummary(
        `${data.job.jobId} -> ${data.job.backendId} (${frontierShots} shots) · |${data.job.topBitstring ?? '0000'}> · <Z>=${(data.job.expectationZ ?? 0).toFixed(3)}`,
      );
      onShowToast(
        data.settlement
          ? `Dispatched ${circuitLabel}: settled $${data.settlement.qpuApiPayoutUsd.toFixed(2)} (75%) to APIs & $${data.settlement.platformFeeUsd.toFixed(2)} (25%) WBQ`
          : `Dispatched ${circuitLabel} (${frontierShots} shots) to ${data.job.backendId}`,
      );
      await Promise.all([onRefreshServerState(), refreshServerJobs()]);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to execute mesh API dispatch.');
    } finally {
      setDispatchingTestJob(false);
    }
  }, [
    activeCircuitSource?.label,
    activeCircuitSource?.qasm,
    frontierShots,
    isSignedIn,
    jepaRecommendation.query,
    matchedPreset.name,
    matchedPreset.qasm,
    onOpenAuth,
    onRefreshServerState,
    onSetLastDispatchSummary,
    onShowToast,
    refreshServerJobs,
    selectedSystems,
  ]);

  const handleCheckoutTokens = async () => {
    if (!isSignedIn || !userProfile) {
      onOpenAuth('Sign in or start your 7-day Starter trial to purchase QPU-wired tokens.');
      return;
    }
    if (!memberActive) {
      onShowToast('An active or 7-day trialing plan is required before buying token packs.');
      onOpenPricing();
      return;
    }
    if (selectedIds.length === 0) {
      onShowToast('Select at least one quantum computer to allocate QPU API settlement.');
      return;
    }

    setPurchasing(true);
    try {
      const receipt = await onPurchaseTokensWithSplit({
        packId: checkoutMode === 'pack' ? activePack.id : 'custom_qpu_bundle',
        selectedSystemIds: selectedIds,
        shotThousands: checkoutMode === 'custom' ? shotThousands : undefined,
        problemQuery: jepaRecommendation?.query,
      });
      if (receipt) {
        jepaFunctionBus.invoke(
          'qpus',
          'checkout_tokens',
          () => receipt.settlementId,
          { payloadHint: Math.round(receipt.grossUsd), summary: `Settled $${receipt.grossUsd.toFixed(2)} 25/75 token split` },
        );
        await onRefreshServerState();
      }
    } finally {
      setPurchasing(false);
    }
  };

  const handleInlineBuyForSystem = useCallback(
    async (sys: QpuCatalogSystem, qtyK: number): Promise<TokenPurchaseSettlementReceipt | null> => {
      const receipt = await onPurchaseTokensWithSplit({
        packId: 'custom_qpu_bundle',
        selectedSystemIds: [sys.id],
        shotThousands: qtyK,
        problemQuery: `Inline spot buy: ${qtyK}k shots on ${sys.name}`,
      });
      if (receipt) {
        onAdjustHeldShots(sys.id, qtyK);
        await onRefreshServerState();
      }
      return receipt;
    },
    [onAdjustHeldShots, onPurchaseTokensWithSplit, onRefreshServerState],
  );

  const handleInlineSellForSystem = useCallback(
    async (
      sys: QpuCatalogSystem,
      qtyK: number,
      heldK: number,
    ): Promise<{ receipt: TokenPurchaseSettlementReceipt; netRedemptionUsd: number } | null> => {
      const result = await onSellTokensWithSplit({
        systemId: sys.id,
        shotThousands: qtyK,
        heldShotThousands: heldK,
      });
      if (result) {
        onAdjustHeldShots(sys.id, -qtyK);
        await onRefreshServerState();
      }
      return result;
    },
    [onAdjustHeldShots, onRefreshServerState, onSellTokensWithSplit],
  );

  const handleDeployToCluster = useCallback(
    async (targetTab: 'mesh' | 'compiler' | 'viewport') => {
      if (selectedSystems.length === 0) {
        onShowToast('Select at least one quantum computer from the catalog first.');
        return;
      }
      setDeployingTarget(targetTab);
      try {
        jepaFunctionBus.invoke(
          'qpus',
          `deploy:${targetTab}`,
          () => selectedSystems.length,
          { summary: `Deploy ${selectedSystems.length} QPUs to ${targetTab}` },
        );
        await onDeploySelectionToMesh(selectedSystems, jepaRecommendation, targetTab);
      } finally {
        setDeployingTarget(null);
      }
    },
    [jepaRecommendation, onDeploySelectionToMesh, onShowToast, selectedSystems],
  );

  const handleQuickLaunchSystem = useCallback(
    async (sys: QpuCatalogSystem, targetTab: 'mesh' | 'compiler' | 'viewport') => {
      if (sys.availability === 'upcoming' && !allowance.allowRoadmapQpus) {
        onShowToast(
          `${sys.name} (2027 Roadmap) requires Pro ($200/mo) or Quantum Lab.`,
        );
        onOpenPricing();
        return;
      }

      const cardKey = `${sys.id}:${targetTab}`;
      setDeployingCardKey(cardKey);
      try {
        if (!selectedIds.includes(sys.id) && selectedIds.length < allowance.maxMeshQpus) {
          onSetSelectedIds((prev) => (prev.includes(sys.id) ? prev : [...prev, sys.id]));
        }
        const targetSystems = [sys, ...selectedSystems.filter((s) => s.id !== sys.id)].slice(
          0,
          Math.max(1, allowance.maxMeshQpus),
        );
        jepaFunctionBus.invoke(
          'qpus',
          `quick_${targetTab}:${sys.id}`,
          () => targetSystems.length,
          { payloadHint: sys.physicalQubits, summary: `Quick launch ${sys.name} in ${targetTab}` },
        );
        await onDeploySelectionToMesh(targetSystems, jepaRecommendation, targetTab);
      } finally {
        setDeployingCardKey(null);
      }
    },
    [
      allowance.allowRoadmapQpus,
      allowance.maxMeshQpus,
      jepaRecommendation,
      onDeploySelectionToMesh,
      onOpenPricing,
      onSetSelectedIds,
      onShowToast,
      selectedIds,
      selectedSystems,
    ],
  );

  const handleRunPredictedAction = useCallback(() => {
    const act = jepaForecast.nextWorkflowAction;
    if (act.kind === 'add_qpu' && act.system) {
      toggleSystemSelection(act.system);
      return;
    }
    if (act.kind === 'run_test') {
      void handleRunCalibratedMeshDispatch();
      return;
    }
    if (act.targetTab) {
      void handleDeployToCluster(act.targetTab);
    }
  }, [
    handleDeployToCluster,
    handleRunCalibratedMeshDispatch,
    jepaForecast.nextWorkflowAction,
    toggleSystemSelection,
  ]);

  const handleSendMatchToChat = useCallback(() => {
    if (!onDiscussInChat) {
      onNavigateTab('chat');
      return;
    }
    const selectionLine = selectedSystems
      .map((s) => `${s.name} (${s.physicalQubits}Q, ${s.twoQubitErrorPct}% 2Q err, $${s.pricing.per1kShotsUsd.toFixed(2)}/1k)`)
      .join('; ');
    const summary = [
      `Workload: ${jepaRecommendation.problemCategoryLabel} — ${jepaRecommendation.query}`,
      `Recommended Mesh: ${jepaRecommendation.headline}`,
      `Selected QPUs (${selectedSystems.length}/${allowance.maxMeshQpus}): ${selectionLine || 'None'}`,
      `Active Circuit: ${activeCircuitSource?.label ?? matchedPreset.name} (${activeCircuitProfile.numQubits}Q, ${activeCircuitProfile.twoQubitGates} 2Q gates, depth ${activeCircuitProfile.depth}, ${frontierShots} shots)`,
      `Rationale: ${jepaRecommendation.reasoning}`,
    ].join('\n');

    onDiscussInChat(
      {
        id: `hw_match_${Date.now()}`,
        kind: 'report',
        title: `Hardware Match · ${jepaRecommendation.problemCategoryLabel}`,
        summary,
        domain: 'Hardware & Matchmaker',
      },
      `Review my selected quantum hardware mesh (${selectedSystems.map((s) => s.name).join(' + ')}) for "${jepaRecommendation.query}". Should I adjust circuit depth, error mitigation, or QPU mix before dispatching ${frontierShots} shots?`,
    );
  }, [
    activeCircuitProfile.depth,
    activeCircuitProfile.numQubits,
    activeCircuitProfile.twoQubitGates,
    activeCircuitSource?.label,
    allowance.maxMeshQpus,
    frontierShots,
    jepaRecommendation.headline,
    jepaRecommendation.problemCategoryLabel,
    jepaRecommendation.query,
    jepaRecommendation.reasoning,
    matchedPreset.name,
    onDiscussInChat,
    onNavigateTab,
    selectedSystems,
  ]);

  const activeOptimizedMode: JepaRefinementMode =
    jepaRecommendation.optimizationObjective === 'lower_cost' ||
    jepaRecommendation.optimizationObjective === 'max_fidelity'
      ? jepaRecommendation.optimizationObjective
      : 'balanced';

  const topPromotedId = useMemo(() => {
    if (sortMode === 'jepa_predicted') {
      return jepaForecast.rankedSystemIds[0] ?? null;
    }
    return liveSse.qpuFleetTelemetry?.topParetoSystemId ?? jepaForecast.rankedSystemIds[0] ?? null;
  }, [jepaForecast.rankedSystemIds, liveSse.qpuFleetTelemetry?.topParetoSystemId, sortMode]);

  const renderSidebarDock = (isMobile: boolean) => {
    const closeIfMobile = () => {
      if (isMobile) setMobileCheckoutOpen(false);
    };
    const predictedNext = jepaForecast.nextWorkflowAction;

    return (
      <div className={isMobile ? 'space-y-3' : 'space-y-2.5'}>
        {/* Unified Plan & Balance Header + 3-Tab Switcher (keeps desktop cart above fold) */}
        <div className="space-y-2 border-b border-white/[0.07] pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                <span className="truncate font-semibold text-white">{allowance.tierName}</span>
                <span className="text-white/20" aria-hidden="true">·</span>
                <span className="shrink-0 text-[#ff7a3d]">
                  {isSignedIn && userProfile
                    ? `${formatTokenCount(availableUserTokens)} tok`
                    : `${formatTokenCount(tierDef.includedMonthlyTokens)} trial`}
                </span>
              </div>
              <div className="mt-0.5 truncate font-mono text-[10px] text-[#7C8293] tabular-nums">
                ${tierDef.includedQpuApiCreditUsd.toFixed(2)}/mo API credit · {allowance.maxMeshQpus} QPU cap
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                closeIfMobile();
                onOpenPricing();
              }}
              className={`inline-flex shrink-0 items-center rounded-md border border-white/[0.11] bg-white/[0.05] text-[#E4E6EC] whitespace-nowrap transition-colors hover:border-white/25 hover:bg-white/[0.1] hover:text-white ${
                isMobile ? 'min-h-[34px] px-3 text-xs font-medium' : 'h-7 px-2.5 text-[11px] font-medium'
              }`}
            >
              {!memberActive ? 'Start Trial' : 'Plans'}
            </button>
          </div>

          {/* 3-Tab Studio Cart Navigation */}
          <div
            role="tablist"
            aria-label="Checkout dock sections"
            className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.07] bg-[#0B0D13] p-0.5 text-[11px]"
          >
            {(
              [
                {
                  id: 'cart' as const,
                  label: `Cart (${selectedSystems.length})`,
                  icon: ShoppingBag,
                },
                {
                  id: 'held' as const,
                  label: totalHeldShotsK > 0 ? `Held (${totalHeldShotsK}k)` : 'Held',
                  icon: Briefcase,
                },
                {
                  id: 'ledger' as const,
                  label: ledgerTotals.receiptCount > 0 ? `Ledger (${ledgerTotals.receiptCount})` : 'Ledger',
                  icon: Receipt,
                },
              ] as const
            ).map(({ id, label, icon: TabIcon }) => {
              const active = sidebarTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSidebarTab(id)}
                  className={`inline-flex h-7 items-center justify-center gap-1 rounded-md px-1.5 font-medium whitespace-nowrap tabular-nums transition-colors ${
                    active
                      ? 'bg-white/[0.13] text-white font-semibold'
                      : 'text-[#8B91A2] hover:text-white'
                  }`}
                >
                  <TabIcon className={`h-3 w-3 shrink-0 ${active ? 'text-[#ff7a3d]' : ''}`} />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* TAB 1: COMPACT 3-STEP CART WORKFLOW (Fits Cleanly Above Fold) */}
        {sidebarTab === 'cart' && (
          <div className="space-y-2.5">
            {/* Step 1: Active Mesh */}
            <div className="space-y-1.5 border-b border-white/[0.07] pb-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white">
                  1 · Active Mesh{' '}
                  <span className="font-mono text-[10.5px] font-normal text-[#8B91A2]">
                    ({selectedSystems.length}/{allowance.maxMeshQpus})
                  </span>
                </span>
                <div className="flex items-center gap-2 font-mono text-[10.5px]">
                  {onOpenMeshSync && (
                    <button
                      type="button"
                      onClick={() => {
                        closeIfMobile();
                        onOpenMeshSync();
                      }}
                      className="text-[#8B91A2] transition-colors hover:text-white"
                    >
                      Sync
                    </button>
                  )}
                  {selectedSystems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onSetSelectedIds([])}
                      className="text-[#8B91A2] transition-colors hover:text-white"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {selectedSystems.length === 0 ? (
                <p className="text-[11px] text-[#787F92]">
                  Select any processor card to allocate compute &amp; 75% API payout.
                </p>
              ) : (
                <>
                  <div className="divide-y divide-white/[0.05]">
                    {selectedSystems.map((sys) => (
                      <div
                        key={sys.id}
                        className="flex min-w-0 items-center justify-between gap-2 py-1 text-[11.5px]"
                      >
                        <span className="flex min-w-0 items-center gap-1.5 text-[#E4E6EC]">
                          <QpuVendorLogo system={sys} size="xs" />
                          <span className="truncate">{sys.name}</span>
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] tabular-nums">
                          <span className="text-[#8B91A2]">${sys.pricing.per1kShotsUsd.toFixed(2)}</span>
                          <button
                            type="button"
                            onClick={() => toggleSystemSelection(sys)}
                            className="px-0.5 text-[#787F92] transition-colors hover:text-rose-300"
                            aria-label={`Remove ${sys.name}`}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#0B0D13] px-2.5 py-1.5 font-mono text-[10.5px] tabular-nums">
                    <span className="truncate text-[#8B91A2]">
                      <strong className="text-white">{selectedSummary.totalPhysicalQ.toLocaleString('en-US')}Q</strong>
                      {' · '}
                      <span className="text-[#DCE2EE]">{selectedSummary.avgErr.toFixed(2)}% 2Q</span>
                    </span>
                    <span className="shrink-0 font-semibold text-white">
                      {formatTokenCount(selectedSummary.per1kRunTokens)}/1k
                    </span>
                  </div>
                </>
              )}

              {/* Calm JEPA Suggested Next Addition when mesh has open slot */}
              {jepaForecast.topPredictedToAdd && (
                <button
                  type="button"
                  onClick={() => toggleSystemSelection(jepaForecast.topPredictedToAdd!.system)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#ff4d00]/25 bg-[#ff4d00]/[0.07] px-2.5 py-1.5 text-left transition-colors hover:border-[#ff4d00]/50 hover:bg-[#ff4d00]/[0.12]"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Sparkles className="h-3 w-3 shrink-0 text-[#ff7a3d]" />
                    <span className="truncate text-[11px] font-medium text-white">
                      Add {jepaForecast.topPredictedToAdd.system.name.replace(/\s*\([^)]*\)/, '')}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-[#ff9b6b]">
                    {jepaForecast.topPredictedToAdd.affinityPct}% fit
                  </span>
                </button>
              )}
            </div>

            {/* Step 2: Settlement (Packs / Custom Shots + 25/75 Split) */}
            <div className="space-y-1.5 border-b border-white/[0.07] pb-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-white">
                  <Coins className="h-3.5 w-3.5 shrink-0 text-[#ff7a3d]" />
                  <span className="truncate">2 · Settlement</span>
                </span>
                <div className="inline-flex shrink-0 rounded-md border border-white/[0.08] bg-[#0B0D13] p-0.5 text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => onChangeCheckoutMode('pack')}
                    className={`rounded px-2 py-0.5 font-medium whitespace-nowrap transition-colors ${
                      checkoutMode === 'pack'
                        ? 'bg-white/[0.14] text-white'
                        : 'text-[#8B91A2] hover:text-white'
                    }`}
                  >
                    Packs
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeCheckoutMode('custom')}
                    className={`rounded px-2 py-0.5 font-medium whitespace-nowrap transition-colors ${
                      checkoutMode === 'custom'
                        ? 'bg-white/[0.14] text-white'
                        : 'text-[#8B91A2] hover:text-white'
                    }`}
                  >
                    Shots
                  </button>
                </div>
              </div>

              {checkoutMode === 'pack' ? (
                <div className="grid grid-cols-3 gap-1.5">
                  {PAYG_TOKEN_PACKS.map((pack) => {
                    const active = selectedPackId === pack.id;
                    return (
                      <button
                        key={pack.id}
                        type="button"
                        onClick={() => onChangeSelectedPackId(pack.id)}
                        className={`min-w-0 rounded-lg border px-1.5 py-1.5 text-center transition-colors duration-150 ${
                          isMobile ? 'min-h-[46px]' : ''
                        } ${
                          active
                            ? 'border-[#ff4d00]/65 bg-[#ff4d00]/14 text-white'
                            : 'border-white/[0.07] bg-[#0B0D13] text-[#8E95A6] hover:border-white/20 hover:text-white'
                        }`}
                      >
                        <div className="truncate font-mono text-[11px] font-semibold tabular-nums">
                          {formatTokenCount(pack.tokens)}
                        </div>
                        <div
                          className={`font-mono text-[10.5px] tabular-nums ${
                            active ? 'font-semibold text-emerald-300' : 'text-[#7C8293]'
                          }`}
                        >
                          ${pack.priceUsd}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-1 rounded-lg border border-white/[0.07] bg-[#0B0D13] px-2.5 py-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#9BA1B0]">Shots / QPU</span>
                    <span className="font-mono font-semibold tabular-nums text-white">
                      {(shotThousands * 1000).toLocaleString('en-US')}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={50}
                    value={shotThousands}
                    onChange={(e) => onChangeShotThousands(Number(e.target.value))}
                    aria-label="Shot thousands per selected QPU"
                    className="w-full accent-[#ff4d00]"
                  />
                  <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-[#8B91A2]">
                    <span>API: ${customBundlePreview.wholesaleQpuApiUsd.toFixed(2)}</span>
                    <span className="text-[#ff7a3d]">
                      +{formatTokenCount(customBundlePreview.tokensAmount)} tok
                    </span>
                  </div>
                </div>
              )}

              {/* Slim 25/75 Split Bar + Compact Provider Breakdown Toggle */}
              <div className="space-y-1 pt-0.5">
                <div className="flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums">
                  <span className="truncate text-[#9BA1B0]">
                    WBQ {WORKBENCHQ_PLATFORM_FEE_PCT}% (${activeSplitPreview.platformFeeUsd.toFixed(2)})
                  </span>
                  <span className="shrink-0 text-emerald-300">
                    QPU {QPU_API_PAYOUT_PCT}% (${activeSplitPreview.qpuApiPayoutUsd.toFixed(2)})
                  </span>
                </div>

                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full bg-white/40 transition-[width] duration-200"
                    style={{ width: `${WORKBENCHQ_PLATFORM_FEE_PCT}%` }}
                  />
                  <div
                    className="h-full bg-emerald-400 transition-[width] duration-200"
                    style={{ width: `${QPU_API_PAYOUT_PCT}%` }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[#787F92]">
                  {activeSplitPreview.providerSplits.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setSplitDetailsOpen((v) => !v)}
                      className="inline-flex items-center gap-1 transition-colors hover:text-[#D6DAE6]"
                    >
                      <span>Split ({activeSplitPreview.providerSplits.length})</span>
                      {splitDetailsOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    </button>
                  ) : (
                    <span>25/75 split ready</span>
                  )}
                  {onOpenQpuConnect && (
                    <button
                      type="button"
                      onClick={() => {
                        closeIfMobile();
                        onOpenQpuConnect();
                      }}
                      className="inline-flex items-center gap-1 transition-colors hover:text-white"
                    >
                      <KeyRound className="h-2.5 w-2.5" />
                      <span>API Keys</span>
                    </button>
                  )}
                </div>

                {splitDetailsOpen && activeSplitPreview.providerSplits.length > 0 && (
                  <div className="space-y-0.5 rounded-md border border-white/[0.06] bg-[#0B0D13] px-2 py-1.5 font-mono text-[10px] tabular-nums">
                    {activeSplitPreview.providerSplits.map((split) => (
                      <div
                        key={`${split.providerId}-${split.companyName}`}
                        className="flex items-center justify-between gap-2 text-[#9BA1B0]"
                      >
                        <span className="truncate">
                          {split.companyName} ({split.weightPct}%)
                        </span>
                        <span className="shrink-0 text-emerald-300">
                          ${split.payoutUsd.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Step 3: Execute & Launch */}
            <div className="space-y-1.5">
              <button
                type="button"
                disabled={purchasing || selectedIds.length === 0}
                onClick={() => void handleCheckoutTokens()}
                className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#ff4d00] px-3 text-xs font-semibold text-white whitespace-nowrap shadow-[0_8px_22px_-8px_rgba(255,77,0,0.65)] transition-colors hover:bg-[#ff621f] disabled:opacity-55 ${
                  isMobile ? 'min-h-[44px]' : 'h-9'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {purchasing
                    ? 'Settling 25/75…'
                    : !isSignedIn
                      ? 'Sign in to Buy Tokens'
                      : `Buy +${formatTokenCount(
                          checkoutMode === 'pack'
                            ? activePack.tokens
                            : customBundlePreview.tokensAmount,
                        )} tok · $${activeSplitPreview.grossUsd.toFixed(2)}`}
                </span>
              </button>

              <button
                type="button"
                disabled={dispatchingTestJob || selectedSystems.length === 0}
                onClick={() => void handleRunCalibratedMeshDispatch()}
                title={`Dispatch ${activeCircuitSource?.label ?? matchedPreset.name} (${frontierShots} shots) to ${selectedSystems[0]?.name ?? 'selected mesh'}`}
                className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2.5 font-medium text-emerald-200 whitespace-nowrap transition-colors hover:bg-emerald-500/18 disabled:opacity-50 ${
                  isMobile ? 'min-h-[40px] text-xs' : 'h-8 text-[11px]'
                }`}
              >
                <Play className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {dispatchingTestJob
                    ? 'Dispatching…'
                    : `Run API Test · ${activeCircuitSource?.label ?? matchedPreset.name}`}
                </span>
              </button>

              {lastDispatchSummary && (
                <div className="truncate rounded-md border border-emerald-400/20 bg-emerald-500/[0.06] px-2 py-1 font-mono text-[10px] text-emerald-300">
                  {lastDispatchSummary}
                </div>
              )}

              <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                {(
                  [
                    { target: 'compiler' as const, label: 'Compiler', icon: Cpu, iconColor: 'text-[#9BA1B0]' },
                    { target: 'mesh' as const, label: 'Mesh', icon: Network, iconColor: 'text-emerald-400' },
                    { target: 'viewport' as const, label: '4D', icon: Layers, iconColor: 'text-[#ff7a3d]' },
                  ] as const
                ).map(({ target, label, icon: TargetIcon, iconColor }) => {
                  const isPredicted = predictedNext.targetTab === target;
                  return (
                    <button
                      key={target}
                      type="button"
                      disabled={deployingTarget !== null || selectedSystems.length === 0}
                      onClick={() => {
                        closeIfMobile();
                        void handleDeployToCluster(target);
                      }}
                      className={`inline-flex min-w-0 items-center justify-center gap-1 rounded-lg border px-1.5 font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${
                        isMobile ? 'min-h-[40px] text-xs' : 'h-8 text-[11px]'
                      } ${
                        isPredicted
                          ? 'border-[#ff4d00]/45 bg-[#ff4d00]/10 text-white hover:border-[#ff4d00]'
                          : 'border-white/[0.08] bg-[#0B0D13] text-[#D6DAE6] hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <TargetIcon className={`h-3 w-3 shrink-0 ${iconColor}`} />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: HELD QPU SHOTS PORTFOLIO */}
        {sidebarTab === 'held' && (
          <div className="space-y-2.5">
            <QpuPortfolioPanel
              isSignedIn={isSignedIn}
              onRunOnHeld={(systems) => {
                closeIfMobile();
                onSetSelectedIds(systems.map((s) => s.id));
                void onDeploySelectionToMesh(systems, null, 'mesh');
              }}
              onAfterSync={() => void onRefreshServerState()}
            />

            <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-[#8B91A2] tabular-nums">
              <span>
                {fleetNodes.length > 0
                  ? `Synced fleet: ${fleetNodes.length} QPUs · ${fleetNodes.reduce((acc, n) => acc + n.qubitCapacity, 0).toLocaleString('en-US')}Q`
                  : 'No external mesh fleet synced yet'}
              </span>
              {onOpenMeshSync && (
                <button
                  type="button"
                  onClick={() => {
                    closeIfMobile();
                    onOpenMeshSync();
                  }}
                  className="shrink-0 text-[#ff7a3d] hover:underline"
                >
                  Manage
                </button>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: SETTLEMENT LEDGER & RECENT API DISPATCH JOBS */}
        {sidebarTab === 'ledger' && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-white/[0.07] bg-[#0B0D13] px-2.5 py-2 font-mono text-[10px] tabular-nums">
              <div>
                <div className="text-[#787F92]">Gross</div>
                <div className="font-semibold text-white">${ledgerTotals.totalGrossUsd.toFixed(2)}</div>
              </div>
              <div>
                <div className="text-[#787F92]">WBQ 25%</div>
                <div className="text-[#D6DAE6]">${ledgerTotals.totalPlatformFeeUsd.toFixed(2)}</div>
              </div>
              <div>
                <div className="text-[#787F92]">APIs 75%</div>
                <div className="font-semibold text-emerald-300">
                  ${ledgerTotals.totalQpuApiPayoutUsd.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="max-h-[280px] space-y-2 overflow-y-auto pr-1">
              {ledgerReceipts.length === 0 && serverJobs.length === 0 ? (
                <p className="py-4 text-center text-[11px] text-[#787F92]">
                  No settlements or API dispatches recorded in this session yet.
                </p>
              ) : (
                <>
                  {ledgerReceipts.slice(0, 6).map((rec) => (
                    <div
                      key={rec.settlementId}
                      className="border-b border-white/[0.06] pb-1.5 font-mono text-[10px] tabular-nums"
                    >
                      <div className="flex items-center justify-between gap-2 text-white">
                        <span className="truncate">
                          {rec.kind === 'token_purchase'
                            ? `Token Buy · +${formatTokenCount(rec.tokensAmount)} tok`
                            : rec.kind === 'token_sell'
                              ? `Spot Sell · -${formatTokenCount(rec.tokensAmount)} tok`
                              : `API Dispatch · +${formatTokenCount(rec.tokensAmount)} tok`}
                        </span>
                        <span className="shrink-0 text-emerald-300">${rec.grossUsd.toFixed(2)}</span>
                      </div>
                      <div className="truncate text-[#787F92]">
                        {rec.providerSplits
                          .map((s) => `${s.companyName} ($${s.payoutUsd.toFixed(2)})`)
                          .join(' · ')}
                      </div>
                    </div>
                  ))}

                  {serverJobs.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#787F92]">
                        Recent API Jobs ({serverJobs.length})
                      </div>
                      {serverJobs.slice(0, 4).map((job) => (
                        <div
                          key={job.jobId}
                          className="flex items-center justify-between gap-2 rounded-md border border-white/[0.05] bg-[#0B0D13] px-2 py-1 font-mono text-[10px] tabular-nums"
                        >
                          <span className="truncate text-[#D6DAE6]">
                            {job.backendId} · {job.shots}s
                          </span>
                          <span className="shrink-0 text-emerald-300">
                            {job.topBitstring ? `|${job.topBitstring}>` : job.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const liveTelemetryActive = Boolean(liveSse.qpuFleetTelemetry?.nodes?.length);
  const liveApiNodeCount = liveSse.qpuFleetTelemetry?.nodes?.filter((n) => n.dataSource === 'live').length ?? 0;

  return (
    <div className="space-y-4">
      {/* ===================================================================== */}
      {/* STREAMLINED MARKETPLACE HERO                                          */}
      {/* ===================================================================== */}
      <QuantumHeroHeader
        accent="copper"
        meta={
          <>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              {availableNowCount} QPUs available
            </span>
            <span className="text-white/20" aria-hidden="true">·</span>
            <span className="font-mono text-[11px] text-[#A2A8B8]">
              {upcomingCount} 2027 Roadmap
            </span>
            {liveTelemetryActive && (
              <>
                <span className="text-white/20" aria-hidden="true">·</span>
                <span
                  className="font-mono text-[11px] text-[#DCE2EE]"
                  title="Live: status and queue from the provider's own API. Modeled: catalog figures until you connect that provider's API key."
                >
                  {liveApiNodeCount > 0 ? `${liveApiNodeCount} live from provider API · rest modeled` : 'Modeled telemetry'}
                </span>
              </>
            )}
            {onOpenQpuConnect && (
              <>
                <span className="text-white/20" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onOpenQpuConnect}
                  className="font-mono text-[11px] text-[#ff9b6b] transition-colors hover:text-white"
                >
                  {directConfiguredCount > 0 ? `${directConfiguredCount} Direct API` : 'Connect API'}
                </button>
              </>
            )}
          </>
        }
        title="Quantum Compute Marketplace"
        subtitle="Calibrated superconducting, ion-trap, and neutral-atom processors with live circuit scoring and 75% direct provider settlement."
        actions={
          <>
            <button
              type="button"
              onClick={() => setListQpuModalOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-medium text-[#E4E6EC] whitespace-nowrap transition-colors hover:border-[#FF4D00]/45 hover:bg-white/[0.08] hover:text-white"
            >
              <Plus className="h-3.5 w-3.5 text-[#FF7A3D]" />
              <span>List Your QPU</span>
            </button>

            <button
              type="button"
              disabled={probingMesh}
              onClick={() => void handleProbeSelectedMesh()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3.5 text-xs font-medium text-[#E4E6EC] whitespace-nowrap transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-white disabled:opacity-60"
            >
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              <span>{probingMesh ? 'Probing…' : 'Probe APIs'}</span>
            </button>

            <button
              type="button"
              disabled={deployingTarget !== null || selectedSystems.length === 0}
              onClick={() => void handleDeployToCluster('compiler')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-4 text-xs font-semibold text-white whitespace-nowrap shadow-[0_8px_24px_-8px_rgba(255,77,0,0.65)] transition-colors hover:bg-[#ff621f] disabled:opacity-55"
            >
              <span>{deployingTarget === 'compiler' ? 'Opening…' : 'Launch Compiler'}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          </>
        }
        footer={
          <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="min-w-0">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#7C8293]">
                Active Mesh
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-white">
                {selectedSystems.length}/{allowance.maxMeshQpus}{' '}
                <span className="text-xs font-normal text-[#8B91A2]">processors</span>
              </div>
            </div>
            <div className="min-w-0">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#7C8293]">
                Pooled Capacity
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-white">
                {selectedSummary.totalPhysicalQ.toLocaleString('en-US')}Q{' '}
                <span className="text-xs font-normal text-[#C8D0E0]">
                  {selectedSummary.avgErr > 0 ? `· ${selectedSummary.avgErr.toFixed(2)}% 2Q` : ''}
                </span>
              </div>
            </div>
            <div className="min-w-0">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#7C8293]">
                Best Fleet Fidelity
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-emerald-300">
                {(100 - lowestTwoQubitErr).toFixed(2)}%{' '}
                <span className="text-xs font-normal text-[#8B91A2]">({lowestTwoQubitErr.toFixed(2)}% err)</span>
              </div>
            </div>
            <div className="min-w-0">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#7C8293]">
                Direct API Split
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-white">
                {QPU_API_PAYOUT_PCT}% QPU{' '}
                <span className="text-xs font-normal text-[#8B91A2]">/ {WORKBENCHQ_PLATFORM_FEE_PCT}% WBQ</span>
              </div>
            </div>
          </div>
        }
        extra={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Quantum Hardware sections"
              className="no-scrollbar inline-flex items-center gap-1 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0D0F14]/90 p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={hardwareTab === 'marketplace'}
                onClick={() => setHardwareTab('marketplace')}
                className={`inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  hardwareTab === 'marketplace'
                    ? 'bg-[#ff4d00] text-white'
                    : 'text-[#9AA4BA] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                <span>Marketplace &amp; Matchmaker</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={hardwareTab === 'benchmark'}
                onClick={() => setHardwareTab('benchmark')}
                className={`inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  hardwareTab === 'benchmark'
                    ? 'bg-[#ff4d00] text-white'
                    : 'text-[#9AA4BA] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <Gauge className="h-3.5 w-3.5 shrink-0" />
                <span>Hardware Benchmarking Suite</span>
              </button>
            </div>
          </div>
        }
      />

      {hardwareTab === 'benchmark' ? (
        <HardwareBenchmarkSuitePanel
          systems={QPU_CATALOG_SYSTEMS}
          selectedIds={selectedIds}
          maxMeshQpus={allowance.maxMeshQpus}
          allowRoadmapQpus={allowance.allowRoadmapQpus}
          onSetSelectedIds={onSetSelectedIds}
          activeCircuitLabel={activeCircuitSource?.label ?? matchedPreset.name}
          activeCircuitQasm={activeCircuitSource?.qasm ?? matchedPreset.qasm}
          activeCircuitProfile={activeCircuitProfile}
          shots={frontierShots}
          onChangeShots={setFrontierShots}
          configuredProviders={configuredProviders}
          jepaForecast={jepaForecast}
          isSignedIn={isSignedIn}
          onOpenAuth={onOpenAuth}
          onOpenPricing={onOpenPricing}
          onLaunchCompilerWithSystem={(sys) => handleQuickLaunchSystem(sys, 'compiler')}
          onRunCalibratedApiJob={handleRunCalibratedMeshDispatch}
          onDiscussInChat={onDiscussInChat}
          onShowToast={onShowToast}
        />
      ) : (
        /* ===================================================================== */
        /* QPU CATALOG (8 COLS) + ABOVE-THE-FOLD TABBED CHECKOUT SIDEBAR (4 COLS) */
        /* ===================================================================== */
        <div className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-12">
        <div className="min-w-0 space-y-3.5 xl:col-span-8">
          {/* Compact Mobile Mesh & Checkout Bar (triggers slide-up checkout sheet on < xl) */}
          <div className="flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.08] bg-[#13151A] px-3 py-2.5 xl:hidden">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Coins className="h-3.5 w-3.5 shrink-0 text-[#ff6e30]" />
                <span className="truncate">
                  Mesh {selectedSystems.length}/{allowance.maxMeshQpus} · {selectedSummary.totalPhysicalQ.toLocaleString('en-US')}Q
                </span>
              </div>
              <div className="mt-0.5 truncate font-mono text-[10.5px] tabular-nums text-[#8B91A2]">
                ${activeSplitPreview.grossUsd.toFixed(2)} · {formatTokenCount(availableUserTokens)} tok bal
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileCheckoutOpen(true)}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-3.5 text-xs font-semibold text-white whitespace-nowrap shadow-[0_6px_18px_-6px_rgba(255,77,0,0.65)] transition-colors hover:bg-[#ff621f]"
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>Checkout</span>
            </button>
          </div>

          {/* Collapsible Cost & Fidelity Frontier */}
          <HardwareFrontierPanel
            systems={QPU_CATALOG_SYSTEMS}
            selectedIds={selectedIds}
            onToggleSystem={toggleSystemSelection}
            onSelectBestSystems={handleSelectBestSystems}
            sources={frontierSources}
            activeSourceId={activeCircuitSource?.id}
            onChangeSourceId={setActiveCircuitId}
            shots={frontierShots}
            onChangeShots={setFrontierShots}
            defaultShots={composerShots ?? 1024}
            maxMeshQpus={allowance.maxMeshQpus}
            allowRoadmapQpus={allowance.allowRoadmapQpus}
            onOpenCompiler={() => onNavigateTab('compiler')}
            expanded={frontierExpanded}
            onExpandedChange={setFrontierExpanded}
          />

          {/* Unified Single Smart Search, Match Bar, Compact Sort Dropdown & Contextual JEPA Strip */}
          <WorkloadMatchmakerDrawer
            catalogSearch={catalogSearch}
            onChangeCatalogSearch={setCatalogSearch}
            sortMode={sortMode}
            onChangeSortMode={(nextMode) => {
              setSortMode(nextMode);
              jepaFunctionBus.invoke('qpus', `sort:${nextMode}`, () => nextMode, {
                silent: true,
              });
            }}
            sortOptions={SORT_OPTIONS}
            problemInput={problemInput}
            activeOptimizedMode={activeOptimizedMode}
            includeUpcomingInJepa={includeUpcomingInJepa}
            allowRoadmapQpus={allowance.allowRoadmapQpus}
            jepaLoading={jepaLoading}
            jepaRecommendation={jepaRecommendation}
            assistantHistory={assistantHistory}
            selectedIds={selectedIds}
            matchedPresetName={matchedPreset.name}
            onRunSearch={async (customPrompt, refinementOverride, includeUpcomingOverride) => {
              setSortMode('jepa_predicted');
              await handleRunJepaSearch(customPrompt, refinementOverride, includeUpcomingOverride);
            }}
            onToggleUpcoming={() => {
              if (!allowance.allowRoadmapQpus) {
                onShowToast('2027 Roadmap QPUs unlock on Pro ($200/mo) and Quantum Lab.');
                onOpenPricing();
                return;
              }
              const next = !includeUpcomingInJepa;
              onChangeIncludeUpcomingInJepa(next);
              setSortMode('jepa_predicted');
              void handleRunJepaSearch(problemInput, activeOptimizedMode, next);
            }}
            onToggleSystem={toggleSystemSelection}
            onApplyHistoryTurn={(turn) => {
              onChangeProblemInput(turn.prompt);
              onChangeRefinement(turn.refinement);
              onApplyRecommendation(
                turn.recommendation,
                turn.prompt,
                turn.refinement,
                allowance.allowRoadmapQpus,
                allowance.maxMeshQpus,
              );
              setSortMode('jepa_predicted');
            }}
            onScoreCircuit={
              onSelectPreset
                ? () => {
                    onSelectPreset(matchedPreset.id);
                    setActiveCircuitId(`preset_${matchedPreset.id}`);
                    setFrontierExpanded(true);
                    onShowToast(`Loaded "${matchedPreset.name}" into Compiler & Frontier.`);
                  }
                : undefined
            }
            onAskChat={handleSendMatchToChat}
            modalityFilter={modalityFilter}
            onChangeModalityFilter={setModalityFilter}
            modalityBaseCounts={modalityBaseCounts}
            vendorFilter={vendorFilter}
            onChangeVendorFilter={setVendorFilter}
            vendorFacets={vendorFacets}
            totalCatalogCount={QPU_CATALOG_SYSTEMS.length}
            availabilityFilter={availabilityFilter}
            onChangeAvailabilityFilter={setAvailabilityFilter}
            errorBandFilter={errorBandFilter}
            onToggleErrorBand={() =>
              setErrorBandFilter((prev) => (prev === 'ultra_low' ? 'all' : 'ultra_low'))
            }
            hasActiveFilters={hasActiveFilters}
            onResetFilters={resetCatalogFilters}
            jepaNextLabel={jepaForecast.nextWorkflowAction.label}
            jepaNextDetail={jepaForecast.nextWorkflowAction.detail}
            mpcPlanning={mpcPlanning}
            mpcActionLabel={jepaForecast.mpcActionLabel ?? undefined}
            onRunMpcPlan={() => void handleRunParetoMpcPlan()}
            onApplyPredictedAction={handleRunPredictedAction}
          />

          {/* TALLER GLASSMORPHIC QPU PROCESSOR CARDS */}
          {filteredSystems.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/[0.08] bg-[#13151A] p-8 text-center text-sm text-[#9BA1B0]">
              <p>No processors match your current filters.</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {catalogSearch.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const q = catalogSearch.trim();
                      setCatalogSearch('');
                      setSortMode('jepa_predicted');
                      void handleRunJepaSearch(q, activeOptimizedMode);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-3 text-xs font-semibold text-white hover:bg-[#ff621f]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Match &ldquo;{catalogSearch.trim().slice(0, 28)}&rdquo; with JEPA</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={resetCatalogFilters}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.14] bg-[#0D0F14] px-3 text-xs font-medium text-white hover:border-white/30"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Filters</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2">
              {filteredSystems.map((sys) => {
                const isSelected = selectedIds.includes(sys.id);
                const apiLiveConfigured = Boolean(configuredProviders[sys.providerId]);
                const isUpcoming = sys.availability === 'upcoming';
                const lockedByPlan = isUpcoming && !allowance.allowRoadmapQpus;
                const inJepaMesh = jepaRecommendation.recommendedSystemIds.includes(sys.id);
                const circuitScore = circuitScoreMap.get(sys.id);
                const prediction = jepaForecast.predictionsBySystem.get(sys.id);
                const liveNode = prediction?.liveNode;
                const isPromoted =
                  sys.id === topPromotedId ||
                  inJepaMesh ||
                  liveSse.qpuFleetTelemetry?.topParetoSystemId === sys.id;
                const probe = probeResults[sys.providerId];
                const isProbingNode =
                  (probingMesh && (isSelected || inJepaMesh)) ||
                  probingProviderId === sys.providerId;
                const specsOpen = expandedSpecId === sys.id;
                const brand = getVendorBrandMeta(sys);

                const effective2QErrPct = liveNode
                  ? Math.max(0.01, Number((100 - liveNode.twoQubitFidelityPct).toFixed(2)))
                  : sys.twoQubitErrorPct;
                const effectiveT1Us = liveNode ? Math.round(liveNode.t1Us) : sys.t1Us;

                const dotColor = isProbingNode
                  ? 'bg-[#ff6e30]'
                  : probe
                    ? probe.reachable
                      ? 'bg-emerald-400'
                      : 'bg-amber-400'
                    : apiLiveConfigured
                      ? 'bg-emerald-400'
                      : isSelected
                        ? 'bg-[#ff4d00]'
                        : 'bg-[#5A6070]';

                const gatewayLabel = isProbingNode
                  ? 'Probing gateway…'
                  : probe
                    ? probe.reachable
                      ? `HTTP ${probe.status} · ${probe.latencyMs}ms`
                      : `Offline · ${probe.latencyMs}ms`
                    : apiLiveConfigured
                      ? 'Direct API'
                      : liveNode
                        ? liveNode.dataSource === 'live'
                          ? `${liveNode.status === 'online' ? 'Live' : liveNode.status} · ${liveNode.live?.provider ?? 'provider API'}${
                              liveNode.live?.averageQueueSeconds != null ? ` · ${formatQueueWait(liveNode.live.averageQueueSeconds)} queue` : ''
                            }`
                          : `Modeled · Q:${liveNode.queueDepth}`
                        : isSelected
                          ? 'In active mesh'
                          : 'Cloud queue';

                const isQuickBusy = deployingCardKey !== null || deployingTarget !== null;

                return (
                  <article
                    key={sys.id}
                    className={`wb-qpu-card flex h-full min-h-[436px] min-w-0 flex-col justify-between rounded-2xl border p-5 ${
                      isSelected
                        ? 'wb-qpu-card--selected'
                        : isPromoted
                          ? 'wb-qpu-card--promoted'
                          : ''
                    }`}
                  >
                    {/* Hover-Animated Radial Gradient Blurs */}
                    <span className="wb-qpu-blur-a" aria-hidden="true" />
                    <span className="wb-qpu-blur-b" aria-hidden="true" />
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-x-6 top-0 z-10 h-[1.5px] rounded-full ${
                        isSelected
                          ? 'bg-gradient-to-r from-transparent via-[#ff6e30]/85 to-transparent'
                          : isPromoted
                            ? 'bg-gradient-to-r from-transparent via-emerald-300/50 to-transparent'
                            : 'bg-gradient-to-r from-transparent via-white/15 to-transparent'
                      }`}
                    />

                    <div className="relative z-10 min-w-0">
                      {/* Row 1: Processor Identity & Clean Select Action */}
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <QpuVendorLogo system={sys} size="md" />
                          <div className="min-w-0">
                            <h3 className="truncate font-display text-[15px] font-semibold tracking-[-0.015em] text-white">
                              {sys.name}
                            </h3>
                            <div className="mt-0.5 flex items-center gap-1.5 truncate font-mono text-[10.5px] text-[#8B91A2] tabular-nums">
                              <span className={`shrink-0 ${brand.textColorClass}`}>{brand.companyName}</span>
                              <span className="text-white/20" aria-hidden="true">·</span>
                              <span className="truncate">{QPU_MODALITY_LABELS[sys.hardwareModality]}</span>
                              {prediction && (
                                <>
                                  <span className="text-white/20" aria-hidden="true">·</span>
                                  <span
                                    className={`shrink-0 font-semibold ${
                                      sys.id === topPromotedId
                                        ? 'text-emerald-300'
                                        : inJepaMesh
                                          ? 'text-[#ff8f59]'
                                          : 'text-[#C8D0E0]'
                                    }`}
                                  >
                                    JEPA {prediction.affinityPct}%
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleSystemSelection(sys)}
                          aria-pressed={isSelected}
                          className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                            isSelected
                              ? 'border-[#ff4d00] bg-[#ff4d00] text-white hover:bg-[#ff621f]'
                              : lockedByPlan
                                ? 'border-white/[0.12] bg-white/[0.04] text-[#A2A8B8] hover:border-white/25 hover:text-white'
                                : 'border-white/[0.12] bg-white/[0.05] text-[#E4E6EC] hover:border-white/30 hover:bg-white/[0.1] hover:text-white'
                          }`}
                        >
                          {isSelected ? (
                            <>
                              <Check className="h-3.5 w-3.5 shrink-0" />
                              <span>Selected</span>
                            </>
                          ) : lockedByPlan ? (
                            <>
                              <Lock className="h-3 w-3 shrink-0" />
                              <span>Pro</span>
                            </>
                          ) : (
                            <span>Select</span>
                          )}
                        </button>
                      </div>

                      {/* Row 2: Crisp 2x2 Calibration Grid with Stronger Metric Hierarchy */}
                      <dl className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-white/[0.06] pt-3 font-mono tabular-nums">
                        <div className="min-w-0">
                          <dt className="text-[10px] font-medium tracking-[0.02em] text-[#7D8496]">Qubits</dt>
                          <dd className="mt-0.5 truncate text-[13px] font-semibold text-white">
                            {sys.physicalQubits.toLocaleString('en-US')}Q{' '}
                            <span className="text-[11px] font-normal text-[#8B91A2]">~{sys.logicalQubitsEstimate}L</span>
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-[10px] font-medium tracking-[0.02em] text-[#7D8496]">2Q Error · T₁</dt>
                          <dd className="mt-0.5 truncate text-[13px] font-semibold text-[#E8EAF0]">
                            {effective2QErrPct.toFixed(2)}%{' '}
                            <span className="text-[11px] font-normal text-[#8B91A2]">· {effectiveT1Us}µs</span>
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-[10px] font-medium tracking-[0.02em] text-[#7D8496]">
                            Circuit ({activeCircuitProfile.numQubits}Q)
                          </dt>
                          <dd className="mt-0.5 truncate text-[13px]">
                            {circuitScore?.feasible ? (
                              <span className="font-semibold text-emerald-300">
                                {(circuitScore.successProbability * 100).toFixed(1)}%{' '}
                                <span className="text-[11px] font-normal text-[#9ADBC4]">
                                  · ${circuitScore.costPerRunUsd.toFixed(2)}
                                </span>
                              </span>
                            ) : sys.hardwareModality === 'annealing' ? (
                              <span className="text-[11.5px] font-medium text-[#8B91A2]">QUBO annealer</span>
                            ) : (
                              <span className="text-[11.5px] font-medium text-[#9BA1B0]">
                                Needs {activeCircuitProfile.numQubits}Q+
                              </span>
                            )}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-[10px] font-medium tracking-[0.02em] text-[#7D8496]">Spot / 1k</dt>
                          <dd className="mt-0.5 truncate text-[13px] font-semibold text-white">
                            ${sys.pricing.per1kShotsUsd.toFixed(2)}
                            <span className="text-[11px] font-normal text-[#8B91A2]">
                              {liveNode ? ` · Pareto ${Math.round(liveNode.paretoScore)}` : ' / 1k'}
                            </span>
                          </dd>
                        </div>
                      </dl>

                      {/* Row 3: 7d Spot/Error Sparkline + Inline Market Trade Strip */}
                      <QpuCardMarketTelemetry
                        system={sys}
                        isSignedIn={isSignedIn}
                        memberActive={memberActive}
                        lockedByPlan={lockedByPlan}
                        paygTokenBalance={userProfile?.paygTokenBalance ?? 0}
                        heldShotThousands={heldShotsBySystem[sys.id] ?? 0}
                        onBuyInline={handleInlineBuyForSystem}
                        onSellInline={handleInlineSellForSystem}
                        onOpenAuth={onOpenAuth}
                        onOpenPricing={onOpenPricing}
                        onAfterTrade={() => void onRefreshServerState()}
                      />

                      {/* On-Demand Detailed Specs */}
                      <div
                        className={`wb-guide-collapse ${specsOpen ? 'wb-guide-collapse--open' : ''}`}
                        aria-hidden={!specsOpen}
                      >
                        <div>
                          <div className="mt-3 space-y-2 border-t border-white/[0.06] pt-3 text-[11px]">
                            <p className="leading-relaxed text-[#A8AEBC]">{sys.summary}</p>
                            <div className="space-y-1 font-mono text-[10.5px] text-[#B8BCC8]">
                              <div className="flex justify-between gap-2">
                                <span className="text-[#787F92]">Architecture</span>
                                <span className="text-right text-white">{sys.architecture} · {sys.releaseWindow}</span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-[#787F92]">Connectivity</span>
                                <span className="text-right text-white">{sys.connectivity}</span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-[#787F92]">Native Gates</span>
                                <span className="text-right text-[#DCE2EE]">{sys.nativeGates}</span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-[#787F92]">Task + Shot</span>
                                <span className="text-right text-[#E4E6EC] tabular-nums">
                                  ${sys.pricing.perTaskUsd.toFixed(2)} + ${sys.pricing.perShotUsd.toFixed(4)}/shot
                                </span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-[#787F92]">Best For</span>
                                <span className="text-right text-[#D6DAE6]">
                                  {sys.bestDomains.map((d) => QPU_DOMAIN_LABELS[d]).join(' · ')}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1 font-mono text-[10px]">
                              <span className="truncate text-[#787F92]">
                                Settlement · {sys.apiSettlementCompany} (75% payout)
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Inline Quick-Actions + Card Footer */}
                    <div className="relative z-10 mt-3.5 space-y-2.5">
                      <div
                        className="grid grid-cols-4 gap-1.5"
                        role="group"
                        aria-label={`Quick actions for ${sys.name}`}
                      >
                        <button
                          type="button"
                          disabled={isQuickBusy}
                          onClick={() => void handleQuickLaunchSystem(sys, 'compiler')}
                          title={lockedByPlan ? 'Pro required for 2027 roadmap QPUs' : `Compile circuit targeting ${sys.name}`}
                          className="inline-flex h-7 min-w-0 items-center justify-center gap-1 rounded-lg border border-white/[0.09] bg-white/[0.03] px-1.5 font-mono text-[10.5px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-[#ff4d00]/45 hover:bg-[#ff4d00]/12 hover:text-white disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          <Cpu className="h-3 w-3 shrink-0 text-[#ff8f59]" />
                          <span>{deployingCardKey === `${sys.id}:compiler` ? 'Opening…' : 'Compile'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isQuickBusy}
                          onClick={() => void handleQuickLaunchSystem(sys, 'mesh')}
                          title={lockedByPlan ? 'Pro required for 2027 roadmap QPUs' : `Route ${sys.name} into Quantum Mesh`}
                          className="inline-flex h-7 min-w-0 items-center justify-center gap-1 rounded-lg border border-white/[0.09] bg-white/[0.03] px-1.5 font-mono text-[10.5px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-sky-400/45 hover:bg-sky-400/12 hover:text-white disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          <Network className="h-3 w-3 shrink-0 text-sky-300" />
                          <span>{deployingCardKey === `${sys.id}:mesh` ? 'Routing…' : 'Mesh'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isQuickBusy}
                          onClick={() => void handleQuickLaunchSystem(sys, 'viewport')}
                          title={lockedByPlan ? 'Pro required for 2027 roadmap QPUs' : `Inspect ${sys.name} in 4D Viewport`}
                          className="inline-flex h-7 min-w-0 items-center justify-center gap-1 rounded-lg border border-white/[0.09] bg-white/[0.03] px-1.5 font-mono text-[10.5px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-violet-400/45 hover:bg-violet-400/12 hover:text-white disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          <Layers className="h-3 w-3 shrink-0 text-violet-300" />
                          <span>{deployingCardKey === `${sys.id}:viewport` ? 'Loading…' : '4D'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isProbingNode}
                          onClick={() => void probeProviders([sys.providerId], true)}
                          title={`Probe ${brand.companyName} gateway latency`}
                          className="inline-flex h-7 min-w-0 items-center justify-center gap-1 rounded-lg border border-white/[0.09] bg-white/[0.03] px-1.5 font-mono text-[10.5px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-emerald-400/45 hover:bg-emerald-400/12 hover:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          <Activity className="h-3 w-3 shrink-0 text-emerald-300" />
                          <span>{isProbingNode ? 'Pinging…' : 'Ping'}</span>
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 font-mono text-[10px] tabular-nums text-[#8B91A2]">
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />
                          <span className="truncate">{gatewayLabel}</span>
                          {prediction && (
                            <>
                              <span className="text-white/20" aria-hidden="true">·</span>
                              <span className="truncate text-[#9BA1B0]">{prediction.reason}</span>
                            </>
                          )}
                        </span>
                        <button
                          type="button"
                          aria-expanded={specsOpen}
                          onClick={() => setExpandedSpecId((prev) => (prev === sys.id ? null : sys.id))}
                          className="inline-flex shrink-0 items-center gap-1 text-[#9BA1B0] whitespace-nowrap transition-colors hover:text-white"
                        >
                          <span>{specsOpen ? 'Hide Specs' : 'Specs'}</span>
                          {specsOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT 4 COLS: ABOVE-THE-FOLD TABBED GLASSMORPHIC CHECKOUT SIDEBAR (Zero Outer Vertical Scroll) */}
        <aside className="hidden min-w-0 xl:block xl:col-span-4 xl:sticky xl:top-[64px] xl:self-start">
          <section className="wb-cart-glass min-w-0 rounded-2xl p-4">
            {renderSidebarDock(false)}
          </section>
        </aside>
      </div>
      )}

      {/* Mobile & Tablet Slide-Up Mesh & Checkout Sheet */}
      <MobileBottomSheet
        open={mobileCheckoutOpen}
        onClose={() => setMobileCheckoutOpen(false)}
        title="Active Mesh & Checkout"
        subtitle={`${selectedSystems.length}/${allowance.maxMeshQpus} QPUs · ${selectedSummary.totalPhysicalQ.toLocaleString('en-US')}Q`}
      >
        {renderSidebarDock(true)}
      </MobileBottomSheet>

      {/* Partner Hardware Onboarding & Live JEPA Benchmark Modal */}
      <ListYourQpuModal
        open={listQpuModalOpen}
        onClose={() => setListQpuModalOpen(false)}
        activeCircuitProfile={activeCircuitProfile}
        activeCircuitLabel={activeCircuitSource?.label ?? matchedPreset.name}
        shots={frontierShots}
        onPreviewInMesh={onPreviewCustomSystemInMesh}
        onShowToast={onShowToast}
      />
    </div>
  );
};
