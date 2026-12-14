import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildApiHeaders } from '../lib/authHeaders';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Cpu,
  HelpCircle,
  History,
  Info,
  Layers,
  Lock,
  MessageSquare,
  Network,
  Play,
  Plug,
  Receipt,
  RefreshCw,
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
  PROBLEM_PRESET_PROMPTS,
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

const HARDWARE_GUIDE_DISMISSED_KEY = 'wb_hardware_guide_dismissed_v1';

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

const COMPACT_STARTERS = [
  { id: 'metals_alloy', shortLabel: 'Metals & Alloys', preset: PROBLEM_PRESET_PROMPTS[0] },
  { id: 'portfolio_qaoa', shortLabel: 'QAOA Routing', preset: PROBLEM_PRESET_PROMPTS[1] },
  { id: 'battery_solid', shortLabel: 'Battery Chem', preset: PROBLEM_PRESET_PROMPTS[2] },
  { id: 'surface_qec', shortLabel: 'Surface QEC', preset: PROBLEM_PRESET_PROMPTS[3] },
];

const OPTIMIZE_MODES: Array<{ mode: JepaRefinementMode; label: string }> = [
  { mode: 'balanced', label: 'Balanced' },
  { mode: 'lower_cost', label: 'Low Cost' },
  { mode: 'max_fidelity', label: 'Max Fidelity' },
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
}) => {
  const allowance = useMemo(
    () => getTierMeshAllowance(userProfile, isSignedIn),
    [isSignedIn, userProfile],
  );
  const tierDef = TIER_DEFINITIONS[allowance.tierId];

  const frontierSectionRef = useRef<HTMLDivElement>(null);
  const catalogSectionRef = useRef<HTMLDivElement>(null);

  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(HARDWARE_GUIDE_DISMISSED_KEY) !== '1';
    } catch {
      return true;
    }
  });

  const handleToggleGuide = useCallback((next: boolean) => {
    setGuideOpen(next);
    try {
      if (next) {
        window.localStorage.removeItem(HARDWARE_GUIDE_DISMISSED_KEY);
      } else {
        window.localStorage.setItem(HARDWARE_GUIDE_DISMISSED_KEY, '1');
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>('all');
  const [modalityFilter, setModalityFilter] = useState<ModalityFilter>('all');
  const [errorBandFilter, setErrorBandFilter] = useState<ErrorBandFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('fidelity');
  const [catalogSearch, setCatalogSearch] = useState('');

  const [jepaLoading, setJepaLoading] = useState<boolean>(false);
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [rationaleOpen, setRationaleOpen] = useState<boolean>(false);
  const [expandedSpecId, setExpandedSpecId] = useState<string | null>(null);
  const [probingProviderId, setProbingProviderId] = useState<string | null>(null);
  const [probingMesh, setProbingMesh] = useState<boolean>(false);
  const [dispatchingTestJob, setDispatchingTestJob] = useState<boolean>(false);
  const [ledgerExpanded, setLedgerExpanded] = useState<boolean>(false);
  const [purchasing, setPurchasing] = useState<boolean>(false);
  const [deployingTarget, setDeployingTarget] = useState<'mesh' | 'compiler' | 'viewport' | null>(null);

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
        onShowToast('Describe a materials, optimization, chemistry, or QEC problem for JEPA to match.');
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
        const resp = await fetch('/api/qpu/mesh-select', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-wb-session-id': getWorkbenchSessionId(),
          },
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
          `${sys.name} (2027 Roadmap) requires Pro ($200/mo) or Quantum Lab. Upgrading unlocks roadmap pooling.`,
        );
        onOpenPricing();
        return;
      }

      if (selectedIds.length >= allowance.maxMeshQpus) {
        onShowToast(
          `${allowance.tierName} allows up to ${allowance.maxMeshQpus} QPUs per mesh. Deselect one or upgrade your plan.`,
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
        `Selected top ${ids.length} Pareto value QPU${ids.length === 1 ? '' : 's'} for ${activeCircuitSource?.label ?? 'active circuit'}.`,
      );
    },
    [
      activeCircuitSource?.label,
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
  const catalogQuickCounts = useMemo(
    () => ({
      superconducting: QPU_CATALOG_SYSTEMS.filter((s) => s.hardwareModality === 'superconducting').length,
      trappedIon: QPU_CATALOG_SYSTEMS.filter((s) => s.hardwareModality === 'trapped_ion').length,
      neutralAtom: QPU_CATALOG_SYSTEMS.filter((s) => s.hardwareModality === 'neutral_atom').length,
      photonic: QPU_CATALOG_SYSTEMS.filter((s) => s.hardwareModality === 'photonic').length,
      annealing: QPU_CATALOG_SYSTEMS.filter((s) => s.hardwareModality === 'annealing').length,
    }),
    [],
  );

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

  const catalogAnimKey = `${availabilityFilter}|${modalityFilter}|${errorBandFilter}|${sortMode}`;

  const handleCardPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    e.currentTarget.style.setProperty('--wb-mx', `${x.toFixed(1)}px`);
    e.currentTarget.style.setProperty('--wb-my', `${y.toFixed(1)}px`);
  }, []);

  const handleCardPointerLeave = useCallback((e: React.PointerEvent<HTMLElement>) => {
    e.currentTarget.style.setProperty('--wb-mx', '72%');
    e.currentTarget.style.setProperty('--wb-my', '12%');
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
              const resp = await fetch('/api/qpu/probe', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-wb-session-id': getWorkbenchSessionId(),
                },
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
            : `Probed ${results.length} QPU API gateways: ${reachableCount}/${results.length} reachable.`,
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
      onShowToast('Select at least one QPU to probe its live API gateway.');
      return;
    }
    await probeProviders(selectedSystems.map((s) => s.providerId));
  }, [onShowToast, probeProviders, selectedSystems]);

  const handleRunCalibratedMeshDispatch = useCallback(async () => {
    if (selectedSystems.length === 0) {
      onShowToast('Select at least one QPU before running a live API test.');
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
          ? `Dispatched ${circuitLabel}: settled $${data.settlement.qpuApiPayoutUsd.toFixed(2)} (75%) to QPU APIs & $${data.settlement.platformFeeUsd.toFixed(2)} (25%) WorkBenchQ`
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

  const planActionLabel = useMemo(() => {
    if (!isSignedIn || !memberActive) return 'Start 7-day trial ($29/mo)';
    if (allowance.tierId === 'free') return 'Upgrade to Pro';
    if (allowance.tierId === 'pro') return 'Upgrade to Quantum Lab';
    return 'Manage plan';
  }, [allowance.tierId, isSignedIn, memberActive]);

  const activeOptimizedMode: JepaRefinementMode =
    jepaRecommendation.optimizationObjective === 'lower_cost' ||
    jepaRecommendation.optimizationObjective === 'max_fidelity'
      ? jepaRecommendation.optimizationObjective
      : 'balanced';

  return (
    <div className="space-y-6">
      {/* ===================================================================== */}
      {/* GLASSMORPHIC HERO HEADER                                              */}
      {/* ===================================================================== */}
      <QuantumHeroHeader
        accent="copper"
        meta={
          <>
            <span className="font-medium text-white">{allowance.tierName}</span>
            <span className="text-white/20" aria-hidden="true">·</span>
            <span className="font-mono">
              {selectedSystems.length}/{allowance.maxMeshQpus} QPUs ({selectedSummary.totalPhysicalQ.toLocaleString('en-US')}Q)
            </span>
            <span className="text-white/20" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onOpenPricing}
              className="font-medium text-emphasis underline-offset-4 hover:underline whitespace-nowrap"
            >
              {planActionLabel}
            </button>
          </>
        }
        title="Hardware & Matchmaker"
        subtitle="Match workloads to real quantum processors and compare cost against fidelity."
        actions={
          <>
            <button
              type="button"
              onClick={() => handleToggleGuide(!guideOpen)}
              aria-expanded={guideOpen}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                guideOpen
                  ? 'border-line-strong bg-tint text-white'
                  : 'border-white/[0.12] bg-white/[0.04] text-[#D6DAE6] hover:border-white/25 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5 text-emphasis" />
              <span>Guide</span>
            </button>

            <button
              type="button"
              disabled={probingMesh}
              onClick={() => void handleProbeSelectedMesh()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-white disabled:opacity-60"
            >
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              <span>{probingMesh ? 'Probing...' : 'Probe APIs'}</span>
            </button>

            <button
              type="button"
              disabled={deployingTarget !== null || selectedSystems.length === 0}
              onClick={() => void handleDeployToCluster('compiler')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-control px-3.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-accent disabled:opacity-55"
            >
              <span>{deployingTarget === 'compiler' ? 'Opening...' : 'Launch in Compiler'}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          </>
        }
        footer={
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9BA1B0]">
              <span>
                {directConfiguredCount > 0
                  ? `${directConfiguredCount} direct API${directConfiguredCount === 1 ? '' : 's'} connected`
                  : 'Cloud queue ready'}
              </span>
              <span className="text-white/20" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{QPU_CATALOG_SYSTEMS.length} calibrated QPUs</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onOpenQpuConnect && (
                <button
                  type="button"
                  onClick={onOpenQpuConnect}
                  className="inline-flex min-h-[30px] items-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.03] px-2.5 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                >
                  <Plug className="h-3.5 w-3.5 text-cyan-300" />
                  <span>Link QPU</span>
                </button>
              )}

              {onOpenMeshSync && (
                <button
                  type="button"
                  onClick={onOpenMeshSync}
                  className="inline-flex min-h-[30px] items-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.03] px-2.5 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                >
                  <Network className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Shared Mesh</span>
                </button>
              )}
            </div>
          </>
        }
      />

      {/* ===================================================================== */}
      {/* GUIDED 4-STEP WORKFLOW BAR                                            */}
      {/* ===================================================================== */}
      {guideOpen && (
        <section
          aria-label="Hardware & Matchmaker workflow guide"
          className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] pb-3">
            <div className="flex items-start gap-2.5">
              <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-emphasis" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  How to use Hardware &amp; Matchmaker
                </h2>
                <p className="mt-0.5 text-xs text-[#949AA8]">
                  Follow these four steps to pick hardware, verify cost vs. error rate on your circuit, and dispatch runs.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleToggleGuide(false)}
              aria-label="Hide workflow guide"
              className="rounded-md p-1 text-[#7C8293] transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-1.5">
              <div className="font-mono text-[11px] font-semibold text-emphasis">01. Match a workload</div>
              <p className="text-xs leading-relaxed text-[#A2A8B8]">
                Type a chemistry, alloy, QAOA, or QEC goal (or pick a starter) to rank fitting QPUs and pair a circuit ansatz.
              </p>
              <button
                type="button"
                onClick={() =>
                  void handleRunJepaSearch(PROBLEM_PRESET_PROMPTS[2].prompt, activeOptimizedMode)
                }
                className="inline-flex items-center gap-1 pt-0.5 text-xs font-medium text-white underline-offset-4 hover:text-emphasis hover:underline"
              >
                <span>Try Battery Chem</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="font-mono text-[11px] font-semibold text-cyan-300">02. Score your circuit</div>
              <p className="text-xs leading-relaxed text-[#A2A8B8]">
                Compare cost per run against error-free shot odds on the Pareto frontier and pick optimal nodes in one click.
              </p>
              <button
                type="button"
                onClick={() =>
                  frontierSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }
                className="inline-flex items-center gap-1 pt-0.5 text-xs font-medium text-white underline-offset-4 hover:text-cyan-300 hover:underline"
              >
                <span>Jump to Frontier</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="font-mono text-[11px] font-semibold text-emerald-300">03. Compare &amp; trade shots</div>
              <p className="text-xs leading-relaxed text-[#A2A8B8]">
                Filter all 12 QPUs by modality or 2Q error, inspect 7-day price/fidelity telemetry, or buy and resell spot shots.
              </p>
              <button
                type="button"
                onClick={() =>
                  catalogSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }
                className="inline-flex items-center gap-1 pt-0.5 text-xs font-medium text-white underline-offset-4 hover:text-emerald-300 hover:underline"
              >
                <span>Browse 12 QPUs</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="font-mono text-[11px] font-semibold text-[#D6DAE6]">04. Probe &amp; launch</div>
              <p className="text-xs leading-relaxed text-[#A2A8B8]">
                Ping live vendor gateways, run a calibrated test shot dispatch, or send your selected mesh to Compiler, Mesh, or Chat.
              </p>
              <button
                type="button"
                onClick={handleSendMatchToChat}
                className="inline-flex items-center gap-1 pt-0.5 text-xs font-medium text-white underline-offset-4 hover:text-emphasis hover:underline"
              >
                <span>Ask Chat about match</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.06] pt-3 text-[11.5px] text-[#8E95A6]">
            <span>
              <strong className="font-medium text-[#D6DAE6]">Fit %</strong> = workload compatibility
            </span>
            <span className="text-white/20" aria-hidden="true">·</span>
            <span>
              <strong className="font-medium text-[#D6DAE6]">Shot Share %</strong> = recommended workload split across selected QPUs
            </span>
            <span className="text-white/20" aria-hidden="true">·</span>
            <span>
              <strong className="font-medium text-[#D6DAE6]">75% / 25% Split</strong> = direct QPU API payout vs. WorkBenchQ platform fee
            </span>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* SECTION 1: JEPA WORKLOAD MATCHMAKER (FLAT SINGLE-ELEVATION PANEL)     */}
      {/* ===================================================================== */}
      <section
        aria-label="Workload Hardware Matchmaker"
        className="rounded-xl border border-white/[0.08] bg-[#13161E] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Workload-to-QPU Matchmaker
            </h2>
            <p className="mt-0.5 text-xs text-[#949AA8]">
              Describe your target simulation or pick a starter prompt to compute hardware fit and shot allocation.
            </p>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-[#7C8293]">
            {includeUpcomingInJepa && allowance.allowRoadmapQpus
              ? 'Searching live + 2027 roadmap fleet'
              : 'Searching live GA hardware'}
          </span>
        </div>

        {/* Prompt Input & Primary Match Action */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleRunJepaSearch();
          }}
          className="flex flex-col gap-2.5 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7C8293]" />
            <input
              type="text"
              value={problemInput}
              onChange={(e) => onChangeProblemInput(e.target.value)}
              placeholder="Describe your workload (e.g., Li2S battery cathode UCCSD, 240-node QAOA routing, distance-7 QEC)..."
              className="min-h-[42px] w-full rounded-lg border border-white/[0.12] bg-[#0D1017] pl-10 pr-10 text-sm text-white placeholder:text-[#6E7485] focus:border-accent focus:outline-none"
            />
            {problemInput.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeProblemInput('')}
                aria-label="Clear problem prompt"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#7C8293] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={jepaLoading}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-lg bg-control px-5 text-xs sm:text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-accent disabled:opacity-60"
          >
            {jepaLoading ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4 text-emphasis" />
            )}
            <span>{jepaLoading ? 'Matching QPUs...' : 'Find Best QPUs'}</span>
          </button>
        </form>

        {/* Starters + Orthogonal Optimization Mode & 2027 Fleet Toggle */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-[#7C8293]">Starters:</span>
            {COMPACT_STARTERS.map((item) => {
              const active = jepaRecommendation.matchedDomain === item.preset.domain;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleRunJepaSearch(item.preset.prompt, activeOptimizedMode)}
                  className={`min-h-[30px] shrink-0 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'border-line-strong bg-tint text-white'
                      : 'border-white/[0.08] bg-[#0D1017] text-[#9BA1B0] hover:border-white/25 hover:text-white'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Optimization priority"
              className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D1017] p-0.5"
            >
              {OPTIMIZE_MODES.map((opt) => {
                const active = activeOptimizedMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    disabled={jepaLoading}
                    onClick={() => void handleRunJepaSearch(problemInput, opt.mode)}
                    className={`min-h-[28px] shrink-0 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-tint text-white'
                        : 'text-[#8B91A2] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                if (!allowance.allowRoadmapQpus) {
                  onShowToast('2027 Roadmap QPUs unlock on Pro ($200/mo) and Quantum Lab.');
                  onOpenPricing();
                  return;
                }
                const next = !includeUpcomingInJepa;
                onChangeIncludeUpcomingInJepa(next);
                void handleRunJepaSearch(problemInput, activeOptimizedMode, next);
              }}
              aria-pressed={includeUpcomingInJepa}
              className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                includeUpcomingInJepa && allowance.allowRoadmapQpus
                  ? 'border-amber-400/45 bg-amber-500/12 text-amber-200'
                  : 'border-white/[0.09] bg-[#0D1017] text-[#9BA1B0] hover:border-white/25 hover:text-white'
              }`}
            >
              {!allowance.allowRoadmapQpus && <Lock className="h-3 w-3 shrink-0 text-emphasis" />}
              <span>
                {allowance.allowRoadmapQpus ? 'Include 2027 Fleet' : '2027 Fleet (Pro)'}
              </span>
            </button>
          </div>
        </div>

        {/* Hairline-Separated Recommendation Result (Flat, Zero Nested Card) */}
        <div className="border-t border-white/[0.07] pt-4 space-y-3.5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums">
                <span className="text-cyan-300">{jepaRecommendation.problemCategoryLabel}</span>
                <span className="text-white/20" aria-hidden="true">·</span>
                <span className="text-[#9BA1B0]">
                  {jepaRecommendation.estimatedQubitsNeeded}Q+ · &le;{jepaRecommendation.maxTwoQubitErrorPct.toFixed(2)}% 2Q err
                </span>
                <span className="text-white/20" aria-hidden="true">·</span>
                <span className="text-emphasis">Paired preset: {matchedPreset.name}</span>
              </div>
              <h3 className="font-display text-base font-semibold text-white">
                {jepaRecommendation.headline}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setRationaleOpen((v) => !v)}
                aria-expanded={rationaleOpen}
                className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#0D1017] px-2.5 text-xs text-[#A2A8B8] whitespace-nowrap hover:border-white/25 hover:text-white"
              >
                <Info className="h-3.5 w-3.5 text-cyan-300" />
                <span>Why it fits</span>
                {rationaleOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>

              {assistantHistory.length > 1 && (
                <button
                  type="button"
                  onClick={() => setHistoryOpen((v) => !v)}
                  aria-expanded={historyOpen}
                  className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#0D1017] px-2.5 text-xs text-[#A2A8B8] whitespace-nowrap hover:border-white/25 hover:text-white"
                >
                  <History className="h-3.5 w-3.5" />
                  <span>History ({assistantHistory.length})</span>
                  {historyOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
              )}

              {onSelectPreset && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectPreset(matchedPreset.id);
                    setActiveCircuitId(`preset_${matchedPreset.id}`);
                    onShowToast(`Loaded "${matchedPreset.name}" into Compiler & Frontier scorer.`);
                  }}
                  className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#0D1017] px-2.5 text-xs text-[#D6DAE6] whitespace-nowrap hover:border-white/25 hover:text-white"
                >
                  <span>Score Paired Circuit</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSendMatchToChat}
                className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#0D1017] px-2.5 text-xs text-[#D6DAE6] whitespace-nowrap hover:border-white/25 hover:text-white"
              >
                <MessageSquare className="h-3.5 w-3.5 text-emphasis" />
                <span>Ask Chat</span>
              </button>
            </div>
          </div>

          {rationaleOpen && (
            <div className="border-t border-white/[0.06] pt-3 text-xs leading-relaxed text-[#B6BCCB] space-y-1.5">
              <p>{jepaRecommendation.reasoning}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#8B91A2]">
                <span>
                  Ansatz: <strong className="text-white">{jepaRecommendation.recommendedAnsatz}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Topology: <strong className="text-cyan-300">{jepaRecommendation.connectivityRequirement}</strong>
                </span>
              </div>
            </div>
          )}

          {/* Recommended QPU Role Toggles */}
          <div>
            <div className="mb-2 flex items-center justify-between text-xs text-[#7C8293]">
              <span>Recommended processors — click any processor to add or remove it from your active mesh</span>
              <span className="hidden sm:inline font-mono text-[11px] tabular-nums">
                Est. ${jepaRecommendation.estimatedGrossUsdPerRun.toFixed(2)} / run
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {jepaRecommendation.systemRoles.slice(0, 3).map((roleInfo) => {
                const sys = QPU_SYSTEM_BY_ID[roleInfo.systemId];
                if (!sys) return null;
                const brand = getVendorBrandMeta(sys);
                const locked = sys.availability === 'upcoming' && !allowance.allowRoadmapQpus;
                const isSelected = selectedIds.includes(sys.id);
                return (
                  <button
                    key={sys.id}
                    type="button"
                    onClick={() => toggleSystemSelection(sys)}
                    aria-pressed={isSelected}
                    className={`flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      isSelected
                        ? 'border-line-strong bg-tint/65'
                        : 'border-white/[0.08] bg-[#0D1017] hover:border-white/25'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <QpuVendorLogo system={sys} size="sm" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-white">{sys.name}</span>
                          {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-emphasis" />}
                        </div>
                        <div className="truncate font-mono text-[10.5px] text-[#8B91A2] tabular-nums">
                          <span className={brand.textColorClass}>{brand.companyName}</span> · {sys.twoQubitErrorPct}% 2Q · {roleInfo.shotSharePct}% share
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <div className="text-[11px] font-semibold text-emerald-300">
                        {locked ? 'Pro+' : `${roleInfo.fitScore}% fit`}
                      </div>
                      <div className="text-[10px] text-[#7C8293]">
                        {isSelected ? 'In mesh' : locked ? 'Locked' : 'Add'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {historyOpen && assistantHistory.length > 1 && (
            <div className="grid grid-cols-1 gap-2 border-t border-white/[0.06] pt-3 md:grid-cols-3">
              {assistantHistory.slice(0, 3).map((turn) => (
                <button
                  key={turn.id}
                  type="button"
                  onClick={() => {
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
                  className="rounded-lg border border-white/[0.07] bg-[#0D1017] px-3 py-2 text-left transition-colors hover:border-white/25"
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-cyan-300 tabular-nums">
                    <span className="truncate">{turn.recommendation.problemCategoryLabel}</span>
                    <span>${turn.recommendation.estimatedGrossUsdPerRun.toFixed(2)}</span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-[#E4E6EC]">{turn.prompt}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 2: CIRCUIT COST VS. FIDELITY FRONTIER                         */}
      {/* ===================================================================== */}
      <div ref={frontierSectionRef}>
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
        />
      </div>

      {/* ===================================================================== */}
      {/* SECTION 3: CATALOG CARDS (8 COLS) + STICKY SETTLEMENT DOCK (4 COLS)   */}
      {/* ===================================================================== */}
      <div ref={catalogSectionRef} className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* LEFT 8 COLS: FILTER BAR + CIRCUIT-SCORED QPU CATALOG CARDS */}
        <div className="space-y-4 xl:col-span-8">
          <div className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#13161E] p-3.5">
            {/* Row 1: Availability + Search + Single Sort Control */}
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div
                role="group"
                aria-label="Hardware availability filter"
                className="inline-flex w-fit shrink-0 items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D1017] p-0.5"
              >
                {(
                  [
                    { key: 'all', label: `All (${QPU_CATALOG_SYSTEMS.length})` },
                    { key: 'available_now', label: `Live (${availableNowCount})` },
                    { key: 'upcoming', label: `2027 Fleet (${upcomingCount})` },
                  ] as const
                ).map((item) => {
                  const active = availabilityFilter === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setAvailabilityFilter(item.key)}
                      className={`min-h-[30px] shrink-0 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        active ? 'bg-control text-white' : 'text-[#9BA1B0] hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-1 items-center gap-2 sm:justify-end">
                <div className="relative min-w-[150px] flex-1 sm:max-w-[240px]">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#787E8F]" />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Filter QPU or vendor..."
                    className="min-h-[34px] w-full rounded-lg border border-white/[0.1] bg-[#0D1017] pl-8 pr-7 text-xs text-white placeholder:text-[#6E7485] focus:border-accent focus:outline-none"
                  />
                  {catalogSearch.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCatalogSearch('')}
                      aria-label="Clear QPU search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#787E8F] hover:text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <select
                  aria-label="Sort quantum computers"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  className="min-h-[34px] shrink-0 rounded-lg border border-white/[0.1] bg-[#0D1017] px-2.5 text-xs text-[#D6DAE6] focus:border-accent focus:outline-none"
                >
                  <option value="circuit_value">Sort: Best Value (Active Circuit)</option>
                  <option value="fidelity">Sort: Lowest 2Q Err</option>
                  <option value="fidelity_desc">Sort: Highest 2Q Err</option>
                  <option value="qubits">Sort: Most Qubits</option>
                  <option value="price_low">Sort: Lowest Price</option>
                  <option value="upcoming_first">Sort: Roadmap First</option>
                </select>
              </div>
            </div>

            {/* Row 2: Modality Bar + 2Q Error Ceiling */}
            <div className="flex flex-col gap-2 border-t border-white/[0.07] pt-2.5 lg:flex-row lg:items-center lg:justify-between">
              <div
                role="group"
                aria-label="Modality filters"
                className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0"
              >
                {(
                  [
                    { key: 'all', label: 'All', count: QPU_CATALOG_SYSTEMS.length },
                    { key: 'superconducting', label: 'Superconducting', count: catalogQuickCounts.superconducting },
                    { key: 'trapped_ion', label: 'Trapped Ion', count: catalogQuickCounts.trappedIon },
                    { key: 'neutral_atom', label: 'Neutral Atom', count: catalogQuickCounts.neutralAtom },
                    { key: 'photonic', label: 'Photonic', count: catalogQuickCounts.photonic },
                    { key: 'annealing', label: 'Annealing', count: catalogQuickCounts.annealing },
                  ] as const
                ).map((item) => {
                  const active = modalityFilter === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setModalityFilter((prev) =>
                          prev === item.key && item.key !== 'all' ? 'all' : item.key,
                        )
                      }
                      className={`inline-flex min-h-[30px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap tabular-nums transition-colors ${
                        active
                          ? 'border-line-strong bg-tint text-white'
                          : 'border-white/[0.08] bg-[#0D1017] text-[#9BA1B0] hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <span>{item.label}</span>
                      <span className={active ? 'text-emphasis' : 'text-[#6E7485]'}>
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums">
                <span className="text-[11px] text-[#787E8F]">2Q error cap:</span>
                <button
                  type="button"
                  aria-pressed={errorBandFilter === 'ultra_low'}
                  onClick={() =>
                    setErrorBandFilter((prev) => (prev === 'ultra_low' ? 'all' : 'ultra_low'))
                  }
                  className={`inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg border px-2 font-mono text-[11px] font-medium whitespace-nowrap transition-colors ${
                    errorBandFilter === 'ultra_low'
                      ? 'border-emerald-400/55 bg-emerald-500/12 text-emerald-200'
                      : 'border-white/[0.08] bg-[#0D1017] text-[#9BA1B0] hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span>&le;0.20%</span>
                </button>
                <button
                  type="button"
                  aria-pressed={errorBandFilter === 'sub_half'}
                  onClick={() =>
                    setErrorBandFilter((prev) => (prev === 'sub_half' ? 'all' : 'sub_half'))
                  }
                  className={`inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg border px-2 font-mono text-[11px] font-medium whitespace-nowrap transition-colors ${
                    errorBandFilter === 'sub_half'
                      ? 'border-emerald-400/55 bg-emerald-500/12 text-emerald-200'
                      : 'border-white/[0.08] bg-[#0D1017] text-[#9BA1B0] hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span>&le;0.50%</span>
                </button>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetCatalogFilters}
                    className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0D1017] px-2 text-[11px] font-medium text-[#A8AEBC] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {filteredSystems.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-[#13161E] p-8 text-center text-sm text-[#9BA1B0]">
              <p>
                No quantum computers matched your current modality, availability, or 2Q error filters.
              </p>
              <button
                type="button"
                onClick={resetCatalogFilters}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/[0.14] bg-[#0D1017] px-3 text-xs font-medium text-white hover:border-accent/60"
              >
                <RotateCcw className="h-3.5 w-3.5 text-emphasis" />
                <span>Reset Quick Filters</span>
              </button>
            </div>
          ) : (
            <div key={catalogAnimKey} className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {filteredSystems.map((sys, idx) => {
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
                const showBeam = isSelected || isProbingNode;
                const specsOpen = expandedSpecId === sys.id;

                const telemetryState: 'probing' | 'live' | 'offline' | 'standby' = isProbingNode
                  ? 'probing'
                  : probe
                    ? probe.reachable
                      ? 'live'
                      : 'offline'
                    : apiLiveConfigured
                      ? 'live'
                      : 'standby';

                const telemetryLabel = isProbingNode
                  ? 'Probing Gateway...'
                  : probe
                    ? probe.reachable
                      ? `Live · HTTP ${probe.status} · ${probe.latencyMs}ms`
                      : `Offline · ${probe.latencyMs}ms`
                    : apiLiveConfigured
                      ? 'Direct API Telemetry'
                      : isSelected
                        ? 'Active Mesh · Queue'
                        : 'Standby · Cloud Queue';

                const telemetryTextClass =
                  telemetryState === 'probing'
                    ? 'text-cyan-300'
                    : telemetryState === 'live'
                      ? 'text-emerald-300'
                      : telemetryState === 'offline'
                        ? 'text-amber-300'
                        : 'text-[#8B91A2]';

                const brand = getVendorBrandMeta(sys);

                return (
                  <article
                    key={sys.id}
                    style={
                      {
                        '--wb-idx': idx,
                        '--wb-brand-rgb': brand.accentRgb,
                      } as React.CSSProperties
                    }
                    onPointerMove={handleCardPointerMove}
                    onPointerLeave={handleCardPointerLeave}
                    className={`wb-qpu-card flex flex-col justify-between rounded-xl border p-4 ${
                      isSelected
                        ? 'wb-qpu-card--selected'
                        : 'border-white/[0.085] bg-[#13161E] hover:border-white/25'
                    } ${isProbingNode ? 'wb-qpu-card--probing' : ''}`}
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-[2px] opacity-75"
                      style={{
                        background: `linear-gradient(90deg, rgba(${brand.accentRgb}, 0.9), rgba(${brand.accentRgb}, 0.15) 65%, transparent)`,
                      }}
                    />

                    {showBeam && <span className="wb-qpu-card__beam" aria-hidden="true" />}

                    <div className="relative z-10 flex h-full flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-3">
                            <QpuVendorLogo system={sys} size="md" className="mt-0.5" />

                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
                                <span className={`font-semibold ${brand.textColorClass}`}>
                                  {brand.companyName}
                                </span>
                                <span className="text-white/20" aria-hidden="true">·</span>
                                <span className={isUpcoming ? 'text-amber-300' : 'text-emerald-300'}>
                                  {sys.releaseWindow}
                                </span>
                                {inJepaMesh && (
                                  <>
                                    <span className="text-white/20" aria-hidden="true">·</span>
                                    <span className="font-semibold text-emphasis">JEPA Match</span>
                                  </>
                                )}
                              </div>

                              <h3 className="mt-0.5 truncate font-display text-base font-semibold text-white">
                                {sys.name}
                              </h3>
                              <p className="truncate text-[11.5px] text-[#9BA1B0]">
                                {QPU_MODALITY_LABELS[sys.hardwareModality]} · {sys.architecture}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleSystemSelection(sys)}
                            aria-pressed={isSelected}
                            className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                              isSelected
                                ? 'border-line-strong bg-control text-white'
                                : lockedByPlan
                                  ? 'border-amber-400/35 bg-amber-500/10 text-amber-200 hover:border-amber-300/60'
                                  : 'border-white/[0.12] bg-[#0D1017] text-[#E4E6EC] hover:border-white/30'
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
                                <span>Unlock Pro</span>
                              </>
                            ) : (
                              <span>Select</span>
                            )}
                          </button>
                        </div>

                        <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[#A8AEBC]">
                          {sys.summary}
                        </p>

                        {/* Projected Active Circuit Compatibility Line */}
                        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2 font-mono text-[10.5px] tabular-nums">
                          <span className="truncate text-[#8B91A2]">
                            Circuit ({activeCircuitProfile.numQubits}Q · {frontierShots >= 1000 ? `${frontierShots / 1024}k` : frontierShots} shots)
                          </span>
                          {circuitScore?.feasible ? (
                            <span className="shrink-0 text-emerald-300">
                              {(circuitScore.successProbability * 100).toFixed(1)}% error-free · $
                              {circuitScore.costPerRunUsd.toFixed(2)}/run
                            </span>
                          ) : sys.hardwareModality === 'annealing' ? (
                            <span className="shrink-0 text-amber-300">QUBO annealer only</span>
                          ) : (
                            <span className="shrink-0 text-amber-300">
                              Needs {activeCircuitProfile.numQubits}Q+ ({sys.physicalQubits}Q)
                            </span>
                          )}
                        </div>

                        <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-white/[0.07] pt-2.5 font-mono text-[11px] tabular-nums">
                          <div>
                            <dt className="text-[10px] text-[#787E8F]">Qubits</dt>
                            <dd className="mt-0.5 font-semibold text-white">
                              {sys.physicalQubits.toLocaleString('en-US')}Q{' '}
                              <span className="font-normal text-[#8B91A2]">(~{sys.logicalQubitsEstimate}L)</span>
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[10px] text-[#787E8F]">2Q Gate Error</dt>
                            <dd className="mt-0.5 font-semibold text-cyan-300">
                              {sys.twoQubitErrorPct.toFixed(2)}%{' '}
                              <span className="font-normal text-[#8B91A2]">({sys.gateTimeLabel})</span>
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[10px] text-[#787E8F]">Coherence T₁/T₂</dt>
                            <dd className="mt-0.5 text-[#D6DAE6]">
                              {sys.t1Us}µs / {sys.t2Us}µs
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[10px] text-[#787E8F]">API Wholesale</dt>
                            <dd className="mt-0.5 font-semibold text-emphasis">
                              ${sys.pricing.per1kShotsUsd.toFixed(2)}/1k · {formatTokenCount(sys.pricing.tokensPer1kShots)} tok
                            </dd>
                          </div>
                        </dl>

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

                        {specsOpen && (
                          <div className="mt-3 space-y-2 border-t border-white/[0.07] pt-2.5 text-[11px]">
                            <div className="grid grid-cols-1 gap-1.5 font-mono text-[#B8BCC8]">
                              <div className="flex justify-between gap-2">
                                <span className="text-[#787E8F]">Connectivity</span>
                                <span className="text-right text-white">{sys.connectivity}</span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-[#787E8F]">Native Gates</span>
                                <span className="text-right text-cyan-200">{sys.nativeGates}</span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-[#787E8F]">Rate Detail</span>
                                <span className="text-right text-emphasis tabular-nums">
                                  ${sys.pricing.perTaskUsd.toFixed(2)} task + ${sys.pricing.perShotUsd.toFixed(4)}/shot
                                </span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-[#787E8F]">Best For</span>
                                <span className="text-right text-[#D6DAE6]">
                                  {sys.bestDomains.map((d) => QPU_DOMAIN_LABELS[d]).join(' · ')}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1 font-mono text-[10.5px]">
                              <span className="truncate text-[#787E8F]">
                                Settlement: {sys.apiSettlementCompany} (75%)
                              </span>
                              <button
                                type="button"
                                disabled={isProbingNode}
                                onClick={() => void probeProviders([sys.providerId], true)}
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-white/[0.12] bg-[#0D1017] px-2 py-1 text-[10.5px] text-emerald-300 whitespace-nowrap hover:border-emerald-400/50 disabled:opacity-60"
                              >
                                <Activity className="h-3 w-3" />
                                <span>{isProbingNode ? 'Probing...' : 'Ping API'}</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5 font-mono text-[10.5px] tabular-nums">
                        <span className={`inline-flex min-w-0 items-center gap-2 ${telemetryTextClass}`}>
                          <span
                            aria-hidden="true"
                            className={`wb-qpu-telemetry-dot wb-qpu-telemetry-dot--${telemetryState}`}
                          >
                            <span className="wb-qpu-telemetry-dot__ring" />
                            <span className="wb-qpu-telemetry-dot__core" />
                          </span>
                          <span className="truncate">{telemetryLabel}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setExpandedSpecId((prev) => (prev === sys.id ? null : sys.id))}
                          className="inline-flex shrink-0 items-center gap-1 text-[#9BA1B0] whitespace-nowrap transition-colors hover:text-white"
                        >
                          <span>{specsOpen ? 'Hide Specs' : 'Specs & Rates'}</span>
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

        {/* RIGHT 4 COLS: STICKY MESH, HELD SHOTS & 25/75 SETTLEMENT DOCK */}
        <aside className="xl:col-span-4 xl:sticky xl:top-[64px] xl:self-start">
          <section className="space-y-3 rounded-xl border border-white/[0.08] bg-[#13161E] p-4 xl:max-h-[calc(100vh-80px)] xl:overflow-y-auto xl:overscroll-contain">
            {/* Active Subscription Pool Strip */}
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-emphasis tabular-nums">
                  <span className="truncate">{allowance.tierName} Pool</span>
                  <span className="text-white/20" aria-hidden="true">·</span>
                  <span className="text-[#8B91A2]">
                    {selectedSystems.length}/{allowance.maxMeshQpus} QPUs
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 font-mono text-xs tabular-nums">
                  <span className="font-semibold text-white">
                    {isSignedIn && userProfile
                      ? `${formatTokenCount(availableUserTokens)} tok`
                      : `${formatTokenCount(tierDef.includedMonthlyTokens)} tok trial`}
                  </span>
                  <span className="text-[10.5px] text-[#8B91A2]">
                    · ${tierDef.includedQpuApiCreditUsd.toFixed(2)}/mo API credit
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenPricing}
                className="inline-flex min-h-[28px] shrink-0 items-center rounded-md border border-line-strong bg-tint px-2.5 text-[11px] font-medium text-[#E8BCA4] whitespace-nowrap transition-colors hover:bg-accent/22 hover:text-white"
              >
                {!memberActive ? 'Start Trial' : 'Plans'}
              </button>
            </div>

            <QpuPortfolioPanel
              isSignedIn={isSignedIn}
              onRunOnHeld={(systems) => {
                onSetSelectedIds(systems.map((s) => s.id));
                void onDeploySelectionToMesh(systems, null, 'mesh');
              }}
              onAfterSync={() => void onRefreshServerState()}
            />

            {/* Selected Cloud Mesh Summary */}
            <div className="space-y-1.5 border-b border-white/[0.07] pb-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">
                  Active Mesh ({selectedSystems.length}/{allowance.maxMeshQpus})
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
                <p className="text-[11px] text-[#787E8F]">
                  Select any QPU card or click a recommendation above.
                </p>
              ) : (
                <>
                  <div className="max-h-24 divide-y divide-white/[0.05] overflow-y-auto pr-0.5">
                    {selectedSystems.map((sys) => (
                      <div
                        key={sys.id}
                        className="flex items-center justify-between gap-1.5 py-1 text-[11.5px]"
                      >
                        <span className="flex min-w-0 items-center gap-1.5 text-[#E4E6EC]">
                          <QpuVendorLogo system={sys} size="xs" />
                          <span className="truncate">{sys.name}</span>
                          <span className="shrink-0 font-mono text-[10px] text-[#787E8F]">
                            {sys.physicalQubits}Q
                          </span>
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] tabular-nums">
                          <span className="text-[#9BA1B0]">${sys.pricing.per1kShotsUsd.toFixed(2)}</span>
                          <button
                            type="button"
                            onClick={() => toggleSystemSelection(sys)}
                            className="text-rose-400 hover:text-rose-300"
                            aria-label={`Remove ${sys.name}`}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 pt-0.5 font-mono text-[10.5px] tabular-nums">
                    <div>
                      <span className="text-[#787E8F]">Pooled </span>
                      <span className="font-semibold text-white">
                        {selectedSummary.totalPhysicalQ.toLocaleString('en-US')}Q
                      </span>
                    </div>
                    <div>
                      <span className="text-[#787E8F]">2Q </span>
                      <span className="font-semibold text-cyan-300">
                        {selectedSummary.avgErr.toFixed(2)}%
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="font-semibold text-emphasis">
                        {formatTokenCount(selectedSummary.per1kRunTokens)}/1k
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Token Purchase Mode */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Coins className="h-3.5 w-3.5 shrink-0 text-emphasis" />
                  <span>Token &amp; Shot Settlement</span>
                </span>
                <div className="inline-flex shrink-0 rounded-md border border-white/[0.08] bg-[#0D1017] p-0.5 text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => onChangeCheckoutMode('pack')}
                    className={`rounded px-2 py-0.5 font-medium whitespace-nowrap transition-colors ${
                      checkoutMode === 'pack' ? 'bg-white text-[#0B0D12]' : 'text-[#8B91A2] hover:text-white'
                    }`}
                  >
                    Packs
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeCheckoutMode('custom')}
                    className={`rounded px-2 py-0.5 font-medium whitespace-nowrap transition-colors ${
                      checkoutMode === 'custom' ? 'bg-white text-[#0B0D12]' : 'text-[#8B91A2] hover:text-white'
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
                        className={`rounded-lg border px-2 py-1.5 text-center transition-colors ${
                          active
                            ? 'border-line-strong bg-tint text-white'
                            : 'border-white/[0.08] bg-[#0D1017] text-[#9BA1B0] hover:border-white/20 hover:text-white'
                        }`}
                      >
                        <div className="font-mono text-[11.5px] font-semibold tabular-nums">
                          {formatTokenCount(pack.tokens)}
                        </div>
                        <div className="font-mono text-[10.5px] font-semibold tabular-nums text-emphasis">
                          ${pack.priceUsd}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-1.5 border-y border-white/[0.07] py-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#C8CDD9]">Shot Volume / QPU</span>
                    <span className="font-mono font-semibold tabular-nums text-white">
                      {(shotThousands * 1000).toLocaleString('en-US')} shots
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={50}
                    value={shotThousands}
                    onChange={(e) => onChangeShotThousands(Number(e.target.value))}
                    aria-label="Shot thousands per selected QPU"
                    className="w-full accent-accent-muted"
                  />
                  <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums text-[#9BA1B0]">
                    <span>APIs: ${customBundlePreview.wholesaleQpuApiUsd.toFixed(2)}</span>
                    <span className="text-cyan-300">
                      +{formatTokenCount(customBundlePreview.tokensAmount)} tok
                    </span>
                  </div>
                </div>
              )}

              {/* 25% WorkBenchQ / 75% QPU API Split Visualization */}
              <div className="space-y-1.5 border-t border-white/[0.07] pt-2">
                <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
                  <span className="truncate text-emphasis">
                    WBQ {WORKBENCHQ_PLATFORM_FEE_PCT}% (${activeSplitPreview.platformFeeUsd.toFixed(2)})
                  </span>
                  <span className="shrink-0 text-emerald-300">
                    QPU APIs {QPU_API_PAYOUT_PCT}% (${activeSplitPreview.qpuApiPayoutUsd.toFixed(2)})
                  </span>
                </div>

                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full bg-accent-muted"
                    style={{ width: `${WORKBENCHQ_PLATFORM_FEE_PCT}%` }}
                  />
                  <div
                    className="h-full bg-emerald-400"
                    style={{ width: `${QPU_API_PAYOUT_PCT}%` }}
                  />
                </div>

                {activeSplitPreview.providerSplits.length === 0 ? (
                  <p className="font-mono text-[10px] text-[#787E8F]">
                    Select a QPU card to view per-vendor 75% routing.
                  </p>
                ) : (
                  <div className="space-y-0.5 font-mono text-[10.5px] leading-tight tabular-nums">
                    {activeSplitPreview.providerSplits.map((split) => (
                      <div
                        key={`${split.providerId}-${split.companyName}`}
                        className="flex items-center justify-between text-[#9BA1B0]"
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

            {/* Action Stack */}
            <div className="space-y-1.5 pt-0.5">
              <button
                type="button"
                disabled={purchasing || selectedIds.length === 0}
                onClick={() => void handleCheckoutTokens()}
                className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg bg-control px-3 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-accent disabled:opacity-55"
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {purchasing
                    ? 'Settling 25/75 Split...'
                    : !isSignedIn
                      ? 'Sign in to Buy QPU Tokens'
                      : `Buy +${formatTokenCount(
                          checkoutMode === 'pack'
                            ? activePack.tokens
                            : customBundlePreview.tokensAmount,
                        )} tok ($${activeSplitPreview.grossUsd.toFixed(2)})`}
                </span>
              </button>

              <button
                type="button"
                disabled={dispatchingTestJob || selectedSystems.length === 0}
                onClick={() => void handleRunCalibratedMeshDispatch()}
                title={`Dispatch ${activeCircuitSource?.label ?? matchedPreset.name} (${frontierShots} shots) to ${selectedSystems[0]?.name ?? 'selected mesh'}`}
                className="inline-flex min-h-[32px] w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-3 text-[11.5px] font-semibold text-emerald-200 whitespace-nowrap transition-colors hover:bg-emerald-500/20 disabled:opacity-50"
              >
                <Play className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {dispatchingTestJob
                    ? 'Dispatching...'
                    : `Run API Test · ${activeCircuitSource?.label ?? matchedPreset.name}`}
                </span>
              </button>

              {lastDispatchSummary && (
                <div className="truncate border-t border-white/[0.06] pt-1.5 font-mono text-[10px] text-emerald-300">
                  {lastDispatchSummary}
                </div>
              )}

              <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                <button
                  type="button"
                  disabled={deployingTarget !== null || selectedSystems.length === 0}
                  onClick={() => void handleDeployToCluster('compiler')}
                  className="inline-flex min-h-[32px] items-center justify-center gap-1 rounded-lg border border-white/[0.12] bg-[#0D1017] px-2 text-[11px] font-medium text-[#E4E6EC] whitespace-nowrap hover:border-white/30 disabled:opacity-50"
                >
                  <Cpu className="h-3.5 w-3.5 shrink-0 text-emphasis" />
                  <span>Compiler</span>
                </button>
                <button
                  type="button"
                  disabled={deployingTarget !== null || selectedSystems.length === 0}
                  onClick={() => void handleDeployToCluster('mesh')}
                  className="inline-flex min-h-[32px] items-center justify-center gap-1 rounded-lg border border-white/[0.12] bg-[#0D1017] px-2 text-[11px] font-medium text-[#E4E6EC] whitespace-nowrap hover:border-white/30 disabled:opacity-50"
                >
                  <Network className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>Mesh</span>
                </button>
                <button
                  type="button"
                  disabled={deployingTarget !== null || selectedSystems.length === 0}
                  onClick={() => void handleDeployToCluster('viewport')}
                  className="inline-flex min-h-[32px] items-center justify-center gap-1 rounded-lg border border-white/[0.12] bg-[#0D1017] px-2 text-[11px] font-medium text-[#E4E6EC] whitespace-nowrap hover:border-white/30 disabled:opacity-50"
                >
                  <Layers className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                  <span>4D Lattice</span>
                </button>
              </div>
            </div>

            {/* Collapsible Settlement Ledger */}
            <div className="border-t border-white/[0.07] pt-2">
              <button
                type="button"
                onClick={() => setLedgerExpanded((v) => !v)}
                className="flex w-full items-center justify-between font-mono text-[10.5px] tabular-nums text-[#9BA1B0] hover:text-white"
              >
                <span className="flex items-center gap-1.5">
                  <Receipt className="h-3 w-3 text-emerald-400" />
                  <span>
                    Settlement Ledger ({ledgerTotals.receiptCount} · ${ledgerTotals.totalGrossUsd.toFixed(2)})
                  </span>
                </span>
                {ledgerExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>

              {ledgerExpanded && (
                <div className="mt-2 space-y-1.5 border-t border-white/[0.06] pt-2">
                  <div className="grid grid-cols-3 gap-2 font-mono text-[10px] tabular-nums">
                    <div>
                      <div className="text-[#787E8F]">Gross</div>
                      <div className="text-white">${ledgerTotals.totalGrossUsd.toFixed(2)}</div>
                    </div>
                    <div>
                      <div className="text-[#787E8F]">WBQ (25%)</div>
                      <div className="text-emphasis">${ledgerTotals.totalPlatformFeeUsd.toFixed(2)}</div>
                    </div>
                    <div>
                      <div className="text-[#787E8F]">APIs (75%)</div>
                      <div className="text-emerald-300">${ledgerTotals.totalQpuApiPayoutUsd.toFixed(2)}</div>
                    </div>
                  </div>

                  {ledgerReceipts.length === 0 ? (
                    <p className="text-[10.5px] text-[#787E8F]">
                      No settlements recorded in this session yet.
                    </p>
                  ) : (
                    <div className="max-h-36 divide-y divide-white/[0.06] overflow-y-auto pr-1">
                      {ledgerReceipts.slice(0, 6).map((rec) => (
                        <div key={rec.settlementId} className="py-1.5 font-mono text-[10px] tabular-nums">
                          <div className="flex items-center justify-between text-white">
                            <span>
                              {rec.kind === 'token_purchase'
                                ? `Token Buy · +${formatTokenCount(rec.tokensAmount)} tok`
                                : rec.kind === 'token_sell'
                                  ? `Spot Sell · -${formatTokenCount(rec.tokensAmount)} tok`
                                  : `API Dispatch · +${formatTokenCount(rec.tokensAmount)} tok`}
                            </span>
                            <span className="text-emphasis">${rec.grossUsd.toFixed(2)}</span>
                          </div>
                          <div className="truncate text-[#787E8F]">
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
    </div>
  );
};
