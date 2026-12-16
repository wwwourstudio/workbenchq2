import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { buildApiHeaders } from '../lib/authHeaders';
import {
  Activity,
  ArrowRight,
  ArrowUpDown,
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Cpu,
  Layers,
  Lock,
  Network,
  Play,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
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
import { getWorkbenchSessionId } from '../lib/sessionId';
import { HardwareFrontierPanel, type FrontierCircuitSource } from './HardwareFrontierPanel';
import { QpuPortfolioPanel } from './QpuPortfolioPanel';
import { QpuCardMarketTelemetry } from './QpuCardMarketTelemetry';
import { QuantumHeroHeader } from './QuantumHeroHeader';
import { getVendorBrandMeta, QpuVendorLogo } from './QpuVendorBrand';
import { WorkloadMatchmakerDrawer } from './WorkloadMatchmakerDrawer';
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
}

type AvailabilityFilter = 'all' | QpuHardwareAvailability;
type ModalityFilter = 'all' | QpuHardwareModality;
type ErrorBandFilter = 'all' | 'ultra_low' | 'sub_half';
type SortMode =
  | 'circuit_value'
  | 'fidelity'
  | 'fidelity_desc'
  | 'qubits'
  | 'price_low'
  | 'upcoming_first';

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
  onDiscussInChat,
  onSelectPreset,
  onNavigateTab,
  onShowToast,
  composerQasm,
  composerShots,
}) => {
  const allowance = useMemo(
    () => getTierMeshAllowance(userProfile, isSignedIn),
    [isSignedIn, userProfile],
  );
  const tierDef = TIER_DEFINITIONS[allowance.tierId];

  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>('all');
  const [modalityFilter, setModalityFilter] = useState<ModalityFilter>('all');
  const [errorBandFilter, setErrorBandFilter] = useState<ErrorBandFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('fidelity');
  const [catalogSearch, setCatalogSearch] = useState('');

  const [jepaLoading, setJepaLoading] = useState<boolean>(false);
  const [matchmakerOpen, setMatchmakerOpen] = useState<boolean>(false);
  const [frontierExpanded, setFrontierExpanded] = useState<boolean>(false);
  const [splitDetailsOpen, setSplitDetailsOpen] = useState<boolean>(false);
  const [portfolioOpen, setPortfolioOpen] = useState<boolean>(false);
  const [expandedSpecId, setExpandedSpecId] = useState<string | null>(null);
  const [probingProviderId, setProbingProviderId] = useState<string | null>(null);
  const [probingMesh, setProbingMesh] = useState<boolean>(false);
  const [dispatchingTestJob, setDispatchingTestJob] = useState<boolean>(false);
  const [ledgerExpanded, setLedgerExpanded] = useState<boolean>(false);
  const [purchasing, setPurchasing] = useState<boolean>(false);
  const [deployingTarget, setDeployingTarget] = useState<'mesh' | 'compiler' | 'viewport' | null>(null);
  const [mobileCheckoutOpen, setMobileCheckoutOpen] = useState<boolean>(false);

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
    void onRefreshServerState();
  }, [onRefreshServerState]);

  const handleRunJepaSearch = useCallback(
    async (
      customPrompt?: string,
      refinementOverride?: JepaRefinementMode,
      includeUpcomingOverride?: boolean,
    ) => {
      const queryToRun = (customPrompt ?? problemInput).trim();
      if (!queryToRun) {
        onShowToast('Describe a materials, optimization, chemistry, or QEC problem to match.');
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
            onApplyRecommendation(
              data.recommendation,
              queryToRun,
              nextRefinement,
              allowance.allowRoadmapQpus,
              allowance.maxMeshQpus,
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
        onSetSelectedIds((prev) => prev.filter((item) => item !== sys.id));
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

      onSetSelectedIds((prev) => [...prev, sys.id]);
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
      onSetSelectedIds(ids);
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

  const filteredSystems = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const list = QPU_CATALOG_SYSTEMS.filter((sys) => {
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
      if (sortMode === 'circuit_value') {
        const sa = circuitScoreMap.get(a.id);
        const sb = circuitScoreMap.get(b.id);
        const fa = sa?.feasible ? 1 : 0;
        const fb = sb?.feasible ? 1 : 0;
        if (fa !== fb) return fb - fa;
        return (sb?.goodShotsPerUsd ?? 0) - (sa?.goodShotsPerUsd ?? 0);
      }
      if (sortMode === 'fidelity') return a.twoQubitErrorPct - b.twoQubitErrorPct;
      if (sortMode === 'fidelity_desc') return b.twoQubitErrorPct - a.twoQubitErrorPct;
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
    modalityFilter,
    sortMode,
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
  }, [availabilityFilter, catalogSearch, errorBandFilter]);

  const hasActiveFilters =
    availabilityFilter !== 'all' ||
    modalityFilter !== 'all' ||
    errorBandFilter !== 'all' ||
    sortMode !== 'fidelity' ||
    catalogSearch.trim().length > 0;

  const resetCatalogFilters = useCallback(() => {
    setAvailabilityFilter('all');
    setModalityFilter('all');
    setErrorBandFilter('all');
    setSortMode('fidelity');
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
              const data = (await resp.json()) as {
                reachable?: boolean;
                status?: number;
                latencyMs?: number;
                endpoint?: string;
              };
              return {
                providerId,
                reachable: Boolean(data.reachable),
                status: Number(data.status ?? 0),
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
      onSetLastDispatchSummary(
        `${data.job.jobId} -> ${data.job.backendId} (${frontierShots} shots) · |${data.job.topBitstring ?? '0000'}> · <Z>=${(data.job.expectationZ ?? 0).toFixed(3)}`,
      );
      onShowToast(
        data.settlement
          ? `Dispatched ${circuitLabel}: settled $${data.settlement.qpuApiPayoutUsd.toFixed(2)} (75%) to APIs & $${data.settlement.platformFeeUsd.toFixed(2)} (25%) WBQ`
          : `Dispatched ${circuitLabel} (${frontierShots} shots) to ${data.job.backendId}`,
      );
      await onRefreshServerState();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to execute mesh API dispatch.');
    } finally {
      setDispatchingTestJob(false);
    }
  }, [
    activeCircuitSource?.label,
    activeCircuitSource?.qasm,
    frontierShots,
    jepaRecommendation.query,
    matchedPreset.name,
    matchedPreset.qasm,
    onRefreshServerState,
    onSetLastDispatchSummary,
    onShowToast,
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

  const handleDeployToCluster = async (targetTab: 'mesh' | 'compiler' | 'viewport') => {
    if (selectedSystems.length === 0) {
      onShowToast('Select at least one quantum computer from the catalog first.');
      return;
    }
    setDeployingTarget(targetTab);
    try {
      await onDeploySelectionToMesh(selectedSystems, jepaRecommendation, targetTab);
    } finally {
      setDeployingTarget(null);
    }
  };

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

  return (
    <div className="space-y-3.5 sm:space-y-5">
      {/* ===================================================================== */}
      {/* BOLD CONVERSION-FOCUSED HARDWARE MARKETPLACE HERO                     */}
      {/* ===================================================================== */}
      <QuantumHeroHeader
        accent="copper"
        meta={
          <>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              {availableNowCount} Live QPUs
            </span>
            <span className="text-white/20" aria-hidden="true">·</span>
            <span className="font-mono text-[11px] text-[#A2A8B8]">
              {upcomingCount} 2027 Roadmap
            </span>
            {directConfiguredCount > 0 && (
              <>
                <span className="text-white/20" aria-hidden="true">·</span>
                <span className="font-mono text-[11px] text-cyan-300">
                  {directConfiguredCount} Direct API Linked
                </span>
              </>
            )}
          </>
        }
        title="Quantum Compute Marketplace"
        subtitle="Deploy calibrated physical qubits across leading superconducting, trapped-ion, and neutral-atom fleets with live circuit scoring and transparent 75% direct provider settlement."
        actions={
          <>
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
                <span className="text-xs font-normal text-cyan-300">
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
      />

      {/* ===================================================================== */}
      {/* QPU CATALOG (8 COLS) + ULTRA-COMPACT CHECKOUT SIDEBAR (4 COLS)        */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-12">
        <div className="min-w-0 space-y-3.5 xl:col-span-8">
          {/* Compact Mobile Mesh & Checkout Bar (triggers slide-up checkout sheet on < xl) */}
          <div className="flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.1] bg-[#11141C] px-3 py-2.5 xl:hidden">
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

          {/* Compact Cost & Fidelity Frontier Line Chart above Sort & Cards */}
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

          {/* Sleek Search / Sort / Availability / Matchmaker Toolbar */}
          <div className="rounded-xl border border-white/[0.09] bg-gradient-to-b from-[#151824] to-[#0F121A] p-3 shadow-[0_14px_34px_-22px_rgba(0,0,0,0.8)]">
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[180px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#787F92]" />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Filter QPU, vendor, or modality…"
                    className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] pl-8.5 pr-8 text-xs text-white placeholder:text-[#666D7E] transition-colors focus:border-[#ff4d00]/60 focus:outline-none"
                  />
                  {catalogSearch.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCatalogSearch('')}
                      aria-label="Clear QPU search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#787F92] transition-colors hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="relative shrink-0">
                  <ArrowUpDown className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8B91A2]" />
                  <select
                    aria-label="Sort quantum computers"
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SortMode)}
                    className="h-9 appearance-none rounded-lg border border-white/[0.1] bg-[#090B11] pl-8 pr-8 text-xs font-medium text-[#E4E6EE] transition-colors hover:border-white/25 focus:border-[#ff4d00]/60 focus:outline-none"
                  >
                    <option value="circuit_value">Best Value</option>
                    <option value="fidelity">Lowest 2Q Error</option>
                    <option value="fidelity_desc">Highest 2Q Error</option>
                    <option value="qubits">Most Qubits</option>
                    <option value="price_low">Lowest Price</option>
                    <option value="upcoming_first">2027 Roadmap</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#787F92]" />
                </div>

                <button
                  type="button"
                  aria-expanded={matchmakerOpen}
                  onClick={() => setMatchmakerOpen((v) => !v)}
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    matchmakerOpen
                      ? 'border-[#ff4d00]/60 bg-[#ff4d00]/14 text-white shadow-[0_6px_18px_-10px_rgba(255,77,0,0.7)]'
                      : 'border-white/[0.12] bg-[#090B11] text-[#E4E6EC] hover:border-[#ff4d00]/40 hover:text-white'
                  }`}
                >
                  <Sparkles className={`h-3.5 w-3.5 shrink-0 ${matchmakerOpen ? 'text-[#ff6e30]' : 'text-cyan-300'}`} />
                  <span>Matchmaker</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 text-[#8B91A2] transition-transform duration-200 ${
                      matchmakerOpen ? 'rotate-180 text-white' : ''
                    }`}
                  />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                <div
                  role="group"
                  aria-label="Hardware availability filter"
                  className="inline-flex w-fit shrink-0 items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#090B11] p-0.5"
                >
                  {(
                    [
                      { key: 'all', label: `All ${QPU_CATALOG_SYSTEMS.length}` },
                      { key: 'available_now', label: `Live ${availableNowCount}` },
                      { key: 'upcoming', label: `2027 ${upcomingCount}` },
                    ] as const
                  ).map((item) => {
                    const active = availabilityFilter === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setAvailabilityFilter(item.key)}
                        className={`h-7 shrink-0 rounded-md px-2.5 text-xs font-medium whitespace-nowrap tabular-nums transition-colors ${
                          active
                            ? 'bg-white/[0.14] text-white font-semibold'
                            : 'text-[#8E95A6] hover:text-white'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums">
                  <span className="text-[11px] text-[#787F92]">2Q err cap</span>
                  <button
                    type="button"
                    aria-pressed={errorBandFilter === 'ultra_low'}
                    onClick={() =>
                      setErrorBandFilter((prev) => (prev === 'ultra_low' ? 'all' : 'ultra_low'))
                    }
                    className={`inline-flex h-7 shrink-0 items-center rounded-md border px-2.5 font-mono text-[11px] font-medium whitespace-nowrap transition-colors ${
                      errorBandFilter === 'ultra_low'
                        ? 'border-emerald-400/55 bg-emerald-500/14 text-emerald-200'
                        : 'border-white/[0.08] bg-[#090B11] text-[#8E95A6] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    &le;0.20%
                  </button>
                  <button
                    type="button"
                    aria-pressed={errorBandFilter === 'sub_half'}
                    onClick={() =>
                      setErrorBandFilter((prev) => (prev === 'sub_half' ? 'all' : 'sub_half'))
                    }
                    className={`inline-flex h-7 shrink-0 items-center rounded-md border px-2.5 font-mono text-[11px] font-medium whitespace-nowrap transition-colors ${
                      errorBandFilter === 'sub_half'
                        ? 'border-emerald-400/55 bg-emerald-500/14 text-emerald-200'
                        : 'border-white/[0.08] bg-[#090B11] text-[#8E95A6] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    &le;0.50%
                  </button>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetCatalogFilters}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-white/[0.09] bg-[#090B11] px-2.5 text-[11px] font-medium text-[#A8AEBC] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Expandable Refactored Workload Matchmaker Drawer */}
            <WorkloadMatchmakerDrawer
              open={matchmakerOpen}
              problemInput={problemInput}
              onChangeProblemInput={onChangeProblemInput}
              activeOptimizedMode={activeOptimizedMode}
              includeUpcomingInJepa={includeUpcomingInJepa}
              allowRoadmapQpus={allowance.allowRoadmapQpus}
              maxMeshQpus={allowance.maxMeshQpus}
              jepaLoading={jepaLoading}
              jepaRecommendation={jepaRecommendation}
              assistantHistory={assistantHistory}
              selectedIds={selectedIds}
              matchedPresetName={matchedPreset.name}
              matchedPresetId={matchedPreset.id}
              onRunSearch={handleRunJepaSearch}
              onToggleUpcoming={() => {
                if (!allowance.allowRoadmapQpus) {
                  onShowToast('2027 Roadmap QPUs unlock on Pro ($200/mo) and Quantum Lab.');
                  onOpenPricing();
                  return;
                }
                const next = !includeUpcomingInJepa;
                onChangeIncludeUpcomingInJepa(next);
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
            />
          </div>

          {/* Modality Category Filter Tabs directly above the QPU Matchmaker Card Grid */}
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.08]">
            <div
              role="tablist"
              aria-label="Filter hardware systems by modality"
              className="no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto"
            >
              {(
                [
                  { key: 'all', label: 'All', count: modalityBaseCounts.all },
                  { key: 'superconducting', label: 'Superconducting', count: modalityBaseCounts.superconducting },
                  { key: 'neutral_atom', label: 'Neutral Atom', count: modalityBaseCounts.neutral_atom },
                  { key: 'trapped_ion', label: 'Ion Trap', count: modalityBaseCounts.trapped_ion },
                  { key: 'photonic', label: 'Photonic', count: modalityBaseCounts.photonic },
                  { key: 'annealing', label: 'Annealing', count: modalityBaseCounts.annealing },
                ] as const
              ).map((tab, idx, tabs) => {
                const active = modalityFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    tabIndex={active ? 0 : -1}
                    aria-selected={active}
                    onClick={() => setModalityFilter(tab.key)}
                    onKeyDown={(e) => {
                      let nextIdx: number | null = null;
                      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
                      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
                      else if (e.key === 'Home') nextIdx = 0;
                      else if (e.key === 'End') nextIdx = tabs.length - 1;
                      if (nextIdx === null) return;
                      e.preventDefault();
                      setModalityFilter(tabs[nextIdx].key);
                      const tabEls = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                      tabEls?.[nextIdx]?.focus();
                    }}
                    className={`relative inline-flex min-h-[42px] sm:min-h-[38px] shrink-0 items-center gap-1.5 px-3 text-xs font-medium whitespace-nowrap tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#ff4d00]/70 ${
                      active
                        ? 'text-white font-semibold'
                        : 'text-[#8E95A6] hover:text-white'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className={`font-mono text-[11px] ${active ? 'text-[#ff6e30]' : 'text-[#666D7E]'}`}>
                      {tab.count}
                    </span>
                    {active && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-[#ff4d00]"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <span className="hidden shrink-0 font-mono text-[11px] tabular-nums text-[#787F92] sm:inline-block">
              {filteredSystems.length} {filteredSystems.length === 1 ? 'system' : 'systems'}
            </span>
          </div>

          {filteredSystems.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-[#11141C] p-8 text-center text-sm text-[#9BA1B0]">
              <p>No processors match your current filters.</p>
              <button
                type="button"
                onClick={resetCatalogFilters}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.14] bg-[#090B11] px-3 text-xs font-medium text-white hover:border-white/30"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Filters</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 items-stretch gap-3.5 md:grid-cols-2">
              {filteredSystems.map((sys) => {
                const isSelected = selectedIds.includes(sys.id);
                const apiLiveConfigured = Boolean(configuredProviders[sys.providerId]);
                const isUpcoming = sys.availability === 'upcoming';
                const lockedByPlan = isUpcoming && !allowance.allowRoadmapQpus;
                const inJepaMesh = jepaRecommendation.recommendedSystemIds.includes(sys.id);
                const circuitScore = circuitScoreMap.get(sys.id);
                const probe = probeResults[sys.providerId];
                const isProbingNode =
                  (probingMesh && (isSelected || inJepaMesh)) ||
                  probingProviderId === sys.providerId;
                const specsOpen = expandedSpecId === sys.id;
                const brand = getVendorBrandMeta(sys);

                const dotColor = isProbingNode
                  ? 'bg-cyan-400'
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
                      : isSelected
                        ? 'In active mesh'
                        : 'Cloud queue';

                return (
                  <article
                    key={sys.id}
                    className={`wb-qpu-card flex h-full min-w-0 flex-col justify-between rounded-xl border p-4 ${
                      isSelected
                        ? 'wb-qpu-card--selected'
                        : 'border-white/[0.08] hover:border-white/[0.18]'
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-x-4 top-0 h-[1.5px] rounded-full ${
                        isSelected
                          ? 'bg-gradient-to-r from-transparent via-[#ff6e30]/80 to-transparent'
                          : 'bg-gradient-to-r from-transparent via-white/15 to-transparent'
                      }`}
                    />
                    <div className="min-w-0">
                      {/* Row 1: Processor Identity & Clean Select Action */}
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <QpuVendorLogo system={sys} size="sm" />
                          <div className="min-w-0">
                            <h3 className="truncate font-display text-[14.5px] font-semibold tracking-[-0.01em] text-white">
                              {sys.name}
                            </h3>
                            <div className="mt-0.5 flex items-center gap-1.5 truncate font-mono text-[10.5px] text-[#8B91A2]">
                              <span className={`shrink-0 ${brand.textColorClass}`}>{brand.companyName}</span>
                              <span className="text-white/20" aria-hidden="true">·</span>
                              <span className="truncate">{QPU_MODALITY_LABELS[sys.hardwareModality]}</span>
                              {inJepaMesh && (
                                <>
                                  <span className="text-white/20" aria-hidden="true">·</span>
                                  <span className="shrink-0 font-semibold text-cyan-300">Match</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleSystemSelection(sys)}
                          aria-pressed={isSelected}
                          className={`inline-flex h-[30px] shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                            isSelected
                              ? 'border-[#ff4d00] bg-[#ff4d00] text-white hover:bg-[#ff621f]'
                              : lockedByPlan
                                ? 'border-white/[0.12] bg-white/[0.04] text-[#A2A8B8] hover:border-white/25 hover:text-white'
                                : 'border-white/[0.12] bg-white/[0.04] text-[#E4E6EC] hover:border-white/30 hover:bg-white/[0.08] hover:text-white'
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

                      {/* Row 2: Crisp 4-Cell Tabular Spec Grid */}
                      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-white/[0.06] pt-2.5 font-mono text-[11px] tabular-nums">
                        <div className="min-w-0">
                          <dt className="text-[10px] text-[#787F92]">Qubits</dt>
                          <dd className="mt-0.5 truncate font-semibold text-white">
                            {sys.physicalQubits.toLocaleString('en-US')}Q{' '}
                            <span className="font-normal text-[#787F92]">(~{sys.logicalQubitsEstimate}L)</span>
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-[10px] text-[#787F92]">2Q Error</dt>
                          <dd className="mt-0.5 truncate font-semibold text-cyan-300">
                            {sys.twoQubitErrorPct.toFixed(2)}%{' '}
                            <span className="font-normal text-[#787F92]">· {sys.t1Us}µs</span>
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-[10px] text-[#787F92]">
                            Circuit ({activeCircuitProfile.numQubits}Q)
                          </dt>
                          <dd className="mt-0.5 truncate">
                            {circuitScore?.feasible ? (
                              <span className="font-semibold text-emerald-300">
                                {(circuitScore.successProbability * 100).toFixed(1)}% · ${circuitScore.costPerRunUsd.toFixed(2)}
                              </span>
                            ) : sys.hardwareModality === 'annealing' ? (
                              <span className="text-[#8B91A2]">QUBO annealer</span>
                            ) : (
                              <span className="text-[#9BA1B0]">Needs {activeCircuitProfile.numQubits}Q+</span>
                            )}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-[10px] text-[#787F92]">Spot / 1k</dt>
                          <dd className="mt-0.5 truncate font-semibold text-white">
                            ${sys.pricing.per1kShotsUsd.toFixed(2)}
                            <span className="font-normal text-[#787F92]"> / 1k</span>
                          </dd>
                        </div>
                      </dl>

                      {/* Row 3: Always-Visible 7d Spot/Error Chart + Compact Trade Strip */}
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

                      {/* On-Demand Detailed Specs (smooth collapse) */}
                      <div
                        className={`wb-guide-collapse ${specsOpen ? 'wb-guide-collapse--open' : ''}`}
                        aria-hidden={!specsOpen}
                      >
                        <div>
                          <div className="mt-2.5 space-y-2 border-t border-white/[0.06] pt-2.5 text-[11px]">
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
                                <span className="text-right text-cyan-200">{sys.nativeGates}</span>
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
                                {sys.apiSettlementCompany} (75% payout)
                              </span>
                              <button
                                type="button"
                                disabled={isProbingNode}
                                onClick={() => void probeProviders([sys.providerId], true)}
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-white/[0.12] bg-[#090B11] px-2 py-0.5 text-[10.5px] text-emerald-300 whitespace-nowrap hover:border-emerald-400/50 disabled:opacity-60"
                              >
                                <Activity className="h-3 w-3" />
                                <span>{isProbingNode ? 'Probing…' : 'Ping API'}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Footer: Gateway Status & Specs Disclosure */}
                    <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2 font-mono text-[10px] tabular-nums text-[#8B91A2]">
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />
                        <span className="truncate">{gatewayLabel}</span>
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
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT 4 COLS: ULTRA-COMPACT, ZERO-OVERFLOW CHECKOUT SIDEBAR (Desktop) */}
        <aside className="hidden min-w-0 xl:block xl:col-span-4 xl:sticky xl:top-[64px] xl:self-start">
          <section className="min-w-0 overflow-hidden space-y-3 rounded-xl border border-white/[0.1] bg-gradient-to-b from-[#151824] to-[#0F121A] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] xl:max-h-[calc(100vh-84px)] xl:overflow-y-auto xl:overscroll-contain">
            {/* Compact Plan & Balance Header */}
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                  <span className="truncate font-semibold text-white">{allowance.tierName}</span>
                  <span className="text-white/20" aria-hidden="true">·</span>
                  <span className="shrink-0 text-cyan-300">
                    {isSignedIn && userProfile
                      ? `${formatTokenCount(availableUserTokens)} tok`
                      : `${formatTokenCount(tierDef.includedMonthlyTokens)} trial`}
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[10px] text-[#7C8293] tabular-nums">
                  ${tierDef.includedQpuApiCreditUsd.toFixed(2)}/mo API credit · up to {allowance.maxMeshQpus} QPUs
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenPricing}
                className="inline-flex h-7 shrink-0 items-center rounded-md border border-white/[0.12] bg-white/[0.05] px-2.5 text-[11px] font-medium text-[#E4E6EC] whitespace-nowrap transition-colors hover:border-white/25 hover:bg-white/[0.1] hover:text-white"
              >
                {!memberActive ? 'Start Trial' : 'Plans'}
              </button>
            </div>

            {/* Active Mesh List */}
            <div className="space-y-1.5 border-b border-white/[0.07] pb-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white">
                  Active Mesh{' '}
                  <span className="font-mono text-[11px] font-normal text-[#8B91A2]">
                    ({selectedSystems.length}/{allowance.maxMeshQpus})
                  </span>
                </span>
                {selectedSystems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSetSelectedIds([])}
                    className="font-mono text-[10.5px] text-[#8B91A2] hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>

              {selectedSystems.length === 0 ? (
                <p className="text-[11px] text-[#787F92]">
                  Select a processor card to build your compute mesh.
                </p>
              ) : (
                <>
                  <div className="max-h-24 divide-y divide-white/[0.05] overflow-y-auto">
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

                  <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#090B11] px-2.5 py-1.5 font-mono text-[10.5px] tabular-nums">
                    <span className="truncate text-[#8B91A2]">
                      <strong className="text-white">{selectedSummary.totalPhysicalQ.toLocaleString('en-US')}Q</strong>
                      {' · '}
                      <span className="text-cyan-300">{selectedSummary.avgErr.toFixed(2)}% 2Q</span>
                    </span>
                    <span className="shrink-0 font-semibold text-white">
                      {formatTokenCount(selectedSummary.per1kRunTokens)}/1k
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* Compact Token Settlement */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-white">
                  <Coins className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                  <span className="truncate">Settlement</span>
                </span>
                <div className="inline-flex shrink-0 rounded-md border border-white/[0.08] bg-[#090B11] p-0.5 text-[10.5px]">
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
                          active
                            ? 'border-[#ff4d00]/60 bg-[#ff4d00]/12 text-white'
                            : 'border-white/[0.07] bg-[#090B11] text-[#8E95A6] hover:border-white/20 hover:text-white'
                        }`}
                      >
                        <div className="truncate font-mono text-[11px] font-semibold tabular-nums">
                          {formatTokenCount(pack.tokens)}
                        </div>
                        <div className={`font-mono text-[10.5px] tabular-nums ${active ? 'text-emerald-300 font-semibold' : 'text-[#7C8293]'}`}>
                          ${pack.priceUsd}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-1.5 rounded-lg border border-white/[0.06] bg-[#090B11] px-2.5 py-2">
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
                    <span className="text-cyan-300">
                      +{formatTokenCount(customBundlePreview.tokensAmount)} tok
                    </span>
                  </div>
                </div>
              )}

              {/* Compact 25/75 Split Bar + On-Demand Provider Breakdown */}
              <div className="space-y-1.5 pt-0.5">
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

                {activeSplitPreview.providerSplits.length > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setSplitDetailsOpen((v) => !v)}
                      className="flex w-full items-center justify-between font-mono text-[10px] text-[#787F92] transition-colors hover:text-[#D6DAE6]"
                    >
                      <span>Provider split ({activeSplitPreview.providerSplits.length})</span>
                      {splitDetailsOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    </button>
                    {splitDetailsOpen && (
                      <div className="mt-1 space-y-0.5 rounded-md border border-white/[0.06] bg-[#090B11] px-2 py-1.5 font-mono text-[10px] tabular-nums">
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
                )}
              </div>
            </div>

            {/* Primary Checkout & Dispatch Stack */}
            <div className="space-y-1.5 pt-0.5">
              <button
                type="button"
                disabled={purchasing || selectedIds.length === 0}
                onClick={() => void handleCheckoutTokens()}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#ff4d00] px-3 text-xs font-semibold text-white whitespace-nowrap shadow-[0_8px_22px_-8px_rgba(255,77,0,0.65)] transition-colors hover:bg-[#ff621f] disabled:opacity-55"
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
                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2.5 text-[11px] font-medium text-emerald-200 whitespace-nowrap transition-colors hover:bg-emerald-500/18 disabled:opacity-50"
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
                <button
                  type="button"
                  disabled={deployingTarget !== null || selectedSystems.length === 0}
                  onClick={() => void handleDeployToCluster('compiler')}
                  className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-white/[0.09] bg-[#090B11] px-1.5 text-[11px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
                >
                  <Cpu className="h-3 w-3 shrink-0 text-[#9BA1B0]" />
                  <span className="truncate">Compiler</span>
                </button>
                <button
                  type="button"
                  disabled={deployingTarget !== null || selectedSystems.length === 0}
                  onClick={() => void handleDeployToCluster('mesh')}
                  className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-white/[0.09] bg-[#090B11] px-1.5 text-[11px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
                >
                  <Network className="h-3 w-3 shrink-0 text-emerald-400" />
                  <span className="truncate">Mesh</span>
                </button>
                <button
                  type="button"
                  disabled={deployingTarget !== null || selectedSystems.length === 0}
                  onClick={() => void handleDeployToCluster('viewport')}
                  className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-white/[0.09] bg-[#090B11] px-1.5 text-[11px] font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
                >
                  <Layers className="h-3 w-3 shrink-0 text-cyan-300" />
                  <span className="truncate">4D</span>
                </button>
              </div>
            </div>

            {/* Collapsible Held QPU Shots Portfolio */}
            <div className="border-t border-white/[0.07] pt-2">
              <button
                type="button"
                onClick={() => setPortfolioOpen((v) => !v)}
                aria-expanded={portfolioOpen}
                className="flex w-full items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums text-[#9BA1B0] hover:text-white"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Briefcase className="h-3 w-3 shrink-0 text-cyan-300" />
                  <span className="truncate">
                    My QPU Shots{totalHeldShotsK > 0 ? ` (${totalHeldShotsK}k held)` : ''}
                  </span>
                </span>
                {portfolioOpen ? <ChevronUp className="h-3.5 w-3.5 shrink-0" /> : <ChevronDown className="h-3.5 w-3.5 shrink-0" />}
              </button>

              {portfolioOpen && (
                <div className="mt-2">
                  <QpuPortfolioPanel
                    isSignedIn={isSignedIn}
                    onRunOnHeld={(systems) => {
                      onSetSelectedIds(systems.map((s) => s.id));
                      void onDeploySelectionToMesh(systems, null, 'mesh');
                    }}
                    onAfterSync={() => void onRefreshServerState()}
                  />
                </div>
              )}
            </div>

            {/* Collapsible Settlement Ledger */}
            <div className="border-t border-white/[0.07] pt-2">
              <button
                type="button"
                onClick={() => setLedgerExpanded((v) => !v)}
                aria-expanded={ledgerExpanded}
                className="flex w-full items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums text-[#9BA1B0] hover:text-white"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Receipt className="h-3 w-3 shrink-0 text-emerald-400" />
                  <span className="truncate">
                    Ledger ({ledgerTotals.receiptCount} · ${ledgerTotals.totalGrossUsd.toFixed(2)})
                  </span>
                </span>
                {ledgerExpanded ? <ChevronUp className="h-3.5 w-3.5 shrink-0" /> : <ChevronDown className="h-3.5 w-3.5 shrink-0" />}
              </button>

              {ledgerExpanded && (
                <div className="mt-2 space-y-1.5 border-t border-white/[0.06] pt-2">
                  <div className="grid grid-cols-3 gap-2 font-mono text-[10px] tabular-nums">
                    <div>
                      <div className="text-[#787F92]">Gross</div>
                      <div className="text-white">${ledgerTotals.totalGrossUsd.toFixed(2)}</div>
                    </div>
                    <div>
                      <div className="text-[#787F92]">WBQ (25%)</div>
                      <div className="text-[#D6DAE6]">${ledgerTotals.totalPlatformFeeUsd.toFixed(2)}</div>
                    </div>
                    <div>
                      <div className="text-[#787F92]">APIs (75%)</div>
                      <div className="text-emerald-300">${ledgerTotals.totalQpuApiPayoutUsd.toFixed(2)}</div>
                    </div>
                  </div>

                  {ledgerReceipts.length === 0 ? (
                    <p className="text-[10.5px] text-[#787F92]">
                      No settlements recorded in this session yet.
                    </p>
                  ) : (
                    <div className="max-h-36 divide-y divide-white/[0.06] overflow-y-auto pr-1">
                      {ledgerReceipts.slice(0, 6).map((rec) => (
                        <div key={rec.settlementId} className="py-1.5 font-mono text-[10px] tabular-nums">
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
                    </div>
                  )}

                  {fleetNodes.length > 0 && (
                    <div className="pt-0.5 font-mono text-[10px] text-emerald-300 tabular-nums">
                      Synced fleet: {fleetNodes.length} QPUs ·{' '}
                      {fleetNodes.reduce((acc, n) => acc + n.qubitCapacity, 0).toLocaleString('en-US')}Q
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Mobile & Tablet Slide-Up Mesh & Checkout Sheet */}
      <MobileBottomSheet
        open={mobileCheckoutOpen}
        onClose={() => setMobileCheckoutOpen(false)}
        title="Active Mesh & Checkout"
        subtitle={`${selectedSystems.length}/${allowance.maxMeshQpus} QPUs · ${selectedSummary.totalPhysicalQ.toLocaleString('en-US')}Q`}
      >
        <div className="space-y-3.5">
          {/* Compact Plan & Balance Header */}
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                <span className="truncate font-semibold text-white">{allowance.tierName}</span>
                <span className="text-white/20" aria-hidden="true">·</span>
                <span className="shrink-0 text-cyan-300">
                  {isSignedIn && userProfile
                    ? `${formatTokenCount(availableUserTokens)} tok`
                    : `${formatTokenCount(tierDef.includedMonthlyTokens)} trial`}
                </span>
              </div>
              <div className="mt-0.5 truncate font-mono text-[10px] text-[#7C8293] tabular-nums">
                ${tierDef.includedQpuApiCreditUsd.toFixed(2)}/mo API credit · up to {allowance.maxMeshQpus} QPUs
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileCheckoutOpen(false);
                onOpenPricing();
              }}
              className="inline-flex min-h-[36px] shrink-0 items-center rounded-md border border-white/[0.12] bg-white/[0.05] px-3 text-xs font-medium text-[#E4E6EC] whitespace-nowrap transition-colors hover:border-white/25 hover:bg-white/[0.1] hover:text-white"
            >
              {!memberActive ? 'Start Trial' : 'Plans'}
            </button>
          </div>

          {/* Active Mesh List */}
          <div className="space-y-1.5 border-b border-white/[0.07] pb-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-white">
                Active Mesh ({selectedSystems.length}/{allowance.maxMeshQpus})
              </span>
              {selectedSystems.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSetSelectedIds([])}
                  className="font-mono text-[11px] text-[#8B91A2] hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>

            {selectedSystems.length === 0 ? (
              <p className="text-xs text-[#787F92]">
                Select a processor card to build your compute mesh.
              </p>
            ) : (
              <>
                <div className="divide-y divide-white/[0.05]">
                  {selectedSystems.map((sys) => (
                    <div
                      key={sys.id}
                      className="flex min-w-0 items-center justify-between gap-2 py-1.5 text-xs"
                    >
                      <span className="flex min-w-0 items-center gap-1.5 text-[#E4E6EC]">
                        <QpuVendorLogo system={sys} size="xs" />
                        <span className="truncate">{sys.name}</span>
                      </span>
                      <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
                        <span className="text-[#8B91A2]">${sys.pricing.per1kShotsUsd.toFixed(2)}</span>
                        <button
                          type="button"
                          onClick={() => toggleSystemSelection(sys)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded text-[#787F92] transition-colors hover:bg-white/[0.06] hover:text-rose-300"
                          aria-label={`Remove ${sys.name}`}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#090B11] px-2.5 py-2 font-mono text-[11px] tabular-nums">
                  <span className="truncate text-[#8B91A2]">
                    <strong className="text-white">{selectedSummary.totalPhysicalQ.toLocaleString('en-US')}Q</strong>
                    {' · '}
                    <span className="text-cyan-300">{selectedSummary.avgErr.toFixed(2)}% 2Q</span>
                  </span>
                  <span className="shrink-0 font-semibold text-white">
                    {formatTokenCount(selectedSummary.per1kRunTokens)}/1k
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Token Settlement */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Coins className="h-3.5 w-3.5 text-cyan-300" />
                <span>Settlement</span>
              </span>
              <div className="inline-flex shrink-0 rounded-md border border-white/[0.08] bg-[#090B11] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => onChangeCheckoutMode('pack')}
                  className={`rounded px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                    checkoutMode === 'pack' ? 'bg-white/[0.14] text-white' : 'text-[#8B91A2] hover:text-white'
                  }`}
                >
                  Packs
                </button>
                <button
                  type="button"
                  onClick={() => onChangeCheckoutMode('custom')}
                  className={`rounded px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                    checkoutMode === 'custom' ? 'bg-white/[0.14] text-white' : 'text-[#8B91A2] hover:text-white'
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
                      className={`min-h-[48px] rounded-lg border px-1.5 py-1.5 text-center transition-colors duration-150 ${
                        active
                          ? 'border-[#ff4d00]/60 bg-[#ff4d00]/12 text-white'
                          : 'border-white/[0.07] bg-[#090B11] text-[#8E95A6] hover:border-white/20 hover:text-white'
                      }`}
                    >
                      <div className="truncate font-mono text-[11px] font-semibold tabular-nums">
                        {formatTokenCount(pack.tokens)}
                      </div>
                      <div className={`font-mono text-[11px] tabular-nums ${active ? 'text-emerald-300 font-semibold' : 'text-[#7C8293]'}`}>
                        ${pack.priceUsd}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2 rounded-lg border border-white/[0.06] bg-[#090B11] px-3 py-2.5">
                <div className="flex items-center justify-between text-xs">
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
                <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums text-[#8B91A2]">
                  <span>API: ${customBundlePreview.wholesaleQpuApiUsd.toFixed(2)}</span>
                  <span className="text-cyan-300">+{formatTokenCount(customBundlePreview.tokensAmount)} tok</span>
                </div>
              </div>
            )}

            <div className="space-y-1.5 pt-0.5">
              <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
                <span className="text-[#9BA1B0]">
                  WBQ {WORKBENCHQ_PLATFORM_FEE_PCT}% (${activeSplitPreview.platformFeeUsd.toFixed(2)})
                </span>
                <span className="text-emerald-300">
                  QPU {QPU_API_PAYOUT_PCT}% (${activeSplitPreview.qpuApiPayoutUsd.toFixed(2)})
                </span>
              </div>
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div className="h-full bg-white/40 transition-[width] duration-200" style={{ width: `${WORKBENCHQ_PLATFORM_FEE_PCT}%` }} />
                <div className="h-full bg-emerald-400 transition-[width] duration-200" style={{ width: `${QPU_API_PAYOUT_PCT}%` }} />
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={purchasing || selectedIds.length === 0}
              onClick={() => void handleCheckoutTokens()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#ff4d00] px-3 text-xs font-semibold text-white whitespace-nowrap shadow-[0_8px_22px_-8px_rgba(255,77,0,0.65)] transition-colors hover:bg-[#ff621f] disabled:opacity-55"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {purchasing
                  ? 'Settling 25/75…'
                  : !isSignedIn
                    ? 'Sign in to Buy Tokens'
                    : `Buy +${formatTokenCount(
                        checkoutMode === 'pack' ? activePack.tokens : customBundlePreview.tokensAmount,
                      )} tok · $${activeSplitPreview.grossUsd.toFixed(2)}`}
              </span>
            </button>

            <button
              type="button"
              disabled={dispatchingTestJob || selectedSystems.length === 0}
              onClick={() => void handleRunCalibratedMeshDispatch()}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-200 whitespace-nowrap transition-colors hover:bg-emerald-500/18 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {dispatchingTestJob ? 'Dispatching…' : `Run API Test · ${activeCircuitSource?.label ?? matchedPreset.name}`}
              </span>
            </button>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={deployingTarget !== null || selectedSystems.length === 0}
                onClick={() => {
                  setMobileCheckoutOpen(false);
                  void handleDeployToCluster('compiler');
                }}
                className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-white/[0.09] bg-[#090B11] px-2 text-xs font-medium text-[#D6DAE6]"
              >
                <Cpu className="h-3.5 w-3.5 text-[#9BA1B0]" />
                <span>Compiler</span>
              </button>
              <button
                type="button"
                disabled={deployingTarget !== null || selectedSystems.length === 0}
                onClick={() => {
                  setMobileCheckoutOpen(false);
                  void handleDeployToCluster('mesh');
                }}
                className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-white/[0.09] bg-[#090B11] px-2 text-xs font-medium text-[#D6DAE6]"
              >
                <Network className="h-3.5 w-3.5 text-emerald-400" />
                <span>Mesh</span>
              </button>
              <button
                type="button"
                disabled={deployingTarget !== null || selectedSystems.length === 0}
                onClick={() => {
                  setMobileCheckoutOpen(false);
                  void handleDeployToCluster('viewport');
                }}
                className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-white/[0.09] bg-[#090B11] px-2 text-xs font-medium text-[#D6DAE6]"
              >
                <Layers className="h-3.5 w-3.5 text-cyan-300" />
                <span>4D</span>
              </button>
            </div>
          </div>

          {/* Held Shots Portfolio & Ledger */}
          <div className="border-t border-white/[0.07] pt-2.5">
            <button
              type="button"
              onClick={() => setPortfolioOpen((v) => !v)}
              aria-expanded={portfolioOpen}
              className="flex min-h-[38px] w-full items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-[#9BA1B0] hover:text-white"
            >
              <span className="flex items-center gap-1.5">
                <Briefcase className="h-3.5 w-3.5 text-cyan-300" />
                <span>My QPU Shots{totalHeldShotsK > 0 ? ` (${totalHeldShotsK}k held)` : ''}</span>
              </span>
              {portfolioOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {portfolioOpen && (
              <div className="mt-2">
                <QpuPortfolioPanel
                  isSignedIn={isSignedIn}
                  onRunOnHeld={(systems) => {
                    setMobileCheckoutOpen(false);
                    onSetSelectedIds(systems.map((s) => s.id));
                    void onDeploySelectionToMesh(systems, null, 'mesh');
                  }}
                  onAfterSync={() => void onRefreshServerState()}
                />
              </div>
            )}
          </div>

          <div className="border-t border-white/[0.07] pt-2.5">
            <button
              type="button"
              onClick={() => setLedgerExpanded((v) => !v)}
              aria-expanded={ledgerExpanded}
              className="flex min-h-[38px] w-full items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-[#9BA1B0] hover:text-white"
            >
              <span className="flex items-center gap-1.5">
                <Receipt className="h-3.5 w-3.5 text-emerald-400" />
                <span>Ledger ({ledgerTotals.receiptCount} · ${ledgerTotals.totalGrossUsd.toFixed(2)})</span>
              </span>
              {ledgerExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {ledgerExpanded && (
              <div className="mt-2 space-y-1.5 border-t border-white/[0.06] pt-2">
                <div className="grid grid-cols-3 gap-2 font-mono text-[10.5px] tabular-nums">
                  <div>
                    <div className="text-[#787F92]">Gross</div>
                    <div className="text-white">${ledgerTotals.totalGrossUsd.toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-[#787F92]">WBQ (25%)</div>
                    <div className="text-[#D6DAE6]">${ledgerTotals.totalPlatformFeeUsd.toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-[#787F92]">APIs (75%)</div>
                    <div className="text-emerald-300">${ledgerTotals.totalQpuApiPayoutUsd.toFixed(2)}</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </MobileBottomSheet>
    </div>
  );
};
