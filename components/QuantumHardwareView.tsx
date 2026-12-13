import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { buildApiHeaders } from '../lib/authHeaders';
import {
  Activity,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Cpu,
  History,
  Info,
  Lock,
  Network,
  Play,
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
import { getWorkbenchSessionId } from '../lib/sessionId';
import { HardwareFrontierPanel } from './HardwareFrontierPanel';
import { QpuPortfolioPanel } from './QpuPortfolioPanel';
import { QpuCardMarketTelemetry } from './QpuCardMarketTelemetry';
import { getVendorBrandMeta, QpuVendorLogo } from './QpuVendorBrand';
import type {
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
    targetTab: 'mesh' | 'compiler',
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
  onNavigateTab: (tab: NavTab) => void;
  onShowToast: (msg: string) => void;
  /** Current Compiler composer circuit, used to score every QPU on the frontier. */
  composerQasm?: string;
  composerShots?: number;
}

type AvailabilityFilter = 'all' | QpuHardwareAvailability;
type ModalityFilter = 'all' | QpuHardwareModality;
type ErrorBandFilter = 'all' | 'ultra_low' | 'sub_half';
type SortMode = 'fidelity' | 'fidelity_desc' | 'qubits' | 'price_low' | 'upcoming_first';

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
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [rationaleOpen, setRationaleOpen] = useState<boolean>(false);
  const [expandedSpecId, setExpandedSpecId] = useState<string | null>(null);
  const [probingProviderId, setProbingProviderId] = useState<string | null>(null);
  const [probingMesh, setProbingMesh] = useState<boolean>(false);
  const [dispatchingTestJob, setDispatchingTestJob] = useState<boolean>(false);
  const [ledgerExpanded, setLedgerExpanded] = useState<boolean>(false);
  const [purchasing, setPurchasing] = useState<boolean>(false);
  const [deployingTarget, setDeployingTarget] = useState<'mesh' | 'compiler' | null>(null);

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
    async (customPrompt?: string, refinementOverride?: JepaRefinementMode) => {
      const queryToRun = (customPrompt ?? problemInput).trim();
      if (!queryToRun) {
        onShowToast('Describe a materials, optimization, chemistry, or QEC problem for JEPA to match.');
        return;
      }
      const nextRefinement = refinementOverride ?? activeRefinement;
      const nextIncludeUpcoming =
        allowance.allowRoadmapQpus &&
        (nextRefinement === 'live_only'
          ? false
          : nextRefinement === 'include_upcoming'
            ? true
            : includeUpcomingInJepa);

      const maxNodesForPlan = Math.min(3, allowance.maxMeshQpus);

      if (customPrompt !== undefined) onChangeProblemInput(customPrompt);
      if (refinementOverride !== undefined) onChangeRefinement(refinementOverride);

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
      if (sortMode === 'fidelity') return a.twoQubitErrorPct - b.twoQubitErrorPct;
      if (sortMode === 'fidelity_desc') return b.twoQubitErrorPct - a.twoQubitErrorPct;
      if (sortMode === 'qubits') return b.physicalQubits - a.physicalQubits;
      if (sortMode === 'price_low') return a.pricing.per1kShotsUsd - b.pricing.per1kShotsUsd;
      if (a.availability !== b.availability) return a.availability === 'upcoming' ? -1 : 1;
      return a.twoQubitErrorPct - b.twoQubitErrorPct;
    });
  }, [availabilityFilter, catalogSearch, errorBandFilter, modalityFilter, sortMode]);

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
      ultraLowErr: QPU_CATALOG_SYSTEMS.filter((s) => s.twoQubitErrorPct <= 0.2).length,
      subHalfErr: QPU_CATALOG_SYSTEMS.filter((s) => s.twoQubitErrorPct <= 0.5).length,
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

  const matchedPreset = useMemo(
    () =>
      QUANTUM_CIRCUIT_PRESETS.find((p) => p.id === jepaRecommendation.recommendedCircuitPresetId) ??
      QUANTUM_CIRCUIT_PRESETS[0],
    [jepaRecommendation.recommendedCircuitPresetId],
  );

  const frontierSources = useMemo(() => {
    const list: Array<{ id: string; label: string; qasm: string }> = [];
    if (composerQasm && composerQasm.trim()) {
      list.push({ id: 'composer', label: 'Your Compiler circuit', qasm: composerQasm });
    }
    list.push({ id: `preset_${matchedPreset.id}`, label: `Matched: ${matchedPreset.name}`, qasm: matchedPreset.qasm });
    for (const p of QUANTUM_CIRCUIT_PRESETS) {
      if (p.id !== matchedPreset.id) list.push({ id: `preset_${p.id}`, label: p.name, qasm: p.qasm });
    }
    return list;
  }, [composerQasm, matchedPreset]);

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
    setDispatchingTestJob(true);
    try {
      const resp = await fetch('/api/qpu/submit', {
        method: 'POST',
        headers: await buildApiHeaders(),
        body: JSON.stringify({
          providerId: primary.providerId,
          backendId: primary.backendId,
          dialect: 'openqasm3',
          program: matchedPreset.qasm,
          shots: 1024,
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
        `${data.job.jobId} -> ${data.job.backendId} · |${data.job.topBitstring ?? '0000'}> · <Z>=${(data.job.expectationZ ?? 0).toFixed(3)}`,
      );
      onShowToast(
        data.settlement
          ? `Dispatched ${matchedPreset.name}: settled $${data.settlement.qpuApiPayoutUsd.toFixed(2)} (75%) to QPU APIs & $${data.settlement.platformFeeUsd.toFixed(2)} (25%) WorkBenchQ`
          : `Dispatched ${matchedPreset.name} to ${data.job.backendId}`,
      );
      await onRefreshServerState();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to execute mesh API dispatch.');
    } finally {
      setDispatchingTestJob(false);
    }
  }, [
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

  const handleDeployToCluster = async (targetTab: 'mesh' | 'compiler') => {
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

  const upsellCopy = useMemo(() => {
    if (!isSignedIn || !memberActive) {
      return {
        eyebrow: '7-Day Free Trial · Starter $29/mo',
        ctaLabel: 'Start 7-Day Free Trial',
        subLabel: `${formatTokenCount(TIER_DEFINITIONS.free.includedMonthlyTokens)} tokens + $${TIER_DEFINITIONS.free.includedQpuApiCreditUsd.toFixed(2)} QPU API pool included`,
      };
    }
    if (allowance.tierId === 'free') {
      return {
        eyebrow: 'Starter Active · Unlock 2027 Fleet',
        ctaLabel: 'Upgrade to Pro ($200/mo)',
        subLabel: 'Pool up to 5 QPUs including Quantinuum Helios & M3',
      };
    }
    if (allowance.tierId === 'pro') {
      return {
        eyebrow: 'Pro Active · Scale Your Mesh',
        ctaLabel: 'Upgrade to Quantum Lab',
        subLabel: 'Pool up to 12 QPUs · 2,000,000 monthly tokens',
      };
    }
    return {
      eyebrow: 'Quantum Lab Active',
      ctaLabel: 'Manage Plan & Quota',
      subLabel: `Up to ${allowance.maxMeshQpus} pooled QPUs · Full 2027 roadmap access`,
    };
  }, [allowance.maxMeshQpus, allowance.tierId, isSignedIn, memberActive]);

  return (
    <div className="space-y-5">
      {/* ===================================================================== */}
      {/* SECTION 1: UPSELL HERO & JEPA SMART HARDWARE MATCHMAKER               */}
      {/* ===================================================================== */}
      <section
        aria-label="Quantum Hardware Matchmaker"
        className="wb-studio-panel relative overflow-hidden rounded-2xl border border-white/[0.1] bg-[#161821]/95 p-5 sm:p-6 space-y-4"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(182,141,118,0.14),transparent_68%)]"
        />

        {/* Hero Top Row: Clear Value Prop + Single Primary Upsell CTA */}
        <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl space-y-2">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-emphasis">
              Multi-Vendor Quantum Compute Cloud
            </div>
            <h1 className="font-display text-2xl sm:text-[28px] font-semibold leading-[1.15] tracking-tight text-white">
              Match your problem to the right quantum processors.
            </h1>
            <p className="text-sm leading-relaxed text-[#A6ACBC]">
              Describe an alloy, battery, QEC, or routing workload. JEPA selects optimal hardware across{' '}
              <span className="font-medium text-white">IBM Quantum, Quantinuum, Google, IonQ &amp; QuEra</span>{' '}
              with a transparent 75% QPU API / 25% WorkBenchQ split.
            </p>
          </div>

          <div className="shrink-0 rounded-xl border border-white/[0.1] bg-[#101218]/90 p-4 lg:w-[320px]">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-mono text-[10.5px] uppercase tracking-wider text-emphasis">
                {upsellCopy.eyebrow}
              </span>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#8B91A2]">
                {allowance.maxMeshQpus} QPU max
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#C8CDD9]">{upsellCopy.subLabel}</p>
            <button
              type="button"
              onClick={onOpenPricing}
              className="mt-3 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-control px-3.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-accent"
            >
              <span>{upsellCopy.ctaLabel}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          </div>
        </div>

        {/* Clean JEPA Prompt Bar & Starter Examples */}
        <div className="relative z-10 space-y-3 border-t border-white/[0.07] pt-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleRunJepaSearch();
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7C8293]" />
              <input
                type="text"
                value={problemInput}
                onChange={(e) => onChangeProblemInput(e.target.value)}
                placeholder="What are you running? e.g. Titanium alloys, Li2S battery chemistry, 240-node QAOA..."
                className="min-h-[44px] w-full rounded-xl border border-white/[0.12] bg-[#101218] pl-10 pr-9 text-sm text-white placeholder:text-[#6E7485] focus:border-accent focus:outline-none"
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
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-control px-5 text-xs sm:text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-accent disabled:opacity-60"
            >
              {jepaLoading ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4 text-emphasis" />
              )}
              <span>{jepaLoading ? 'Matching QPUs...' : 'Find Best QPUs'}</span>
            </button>
          </form>

          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-[#787E8F]">
                Examples
              </span>
              {COMPACT_STARTERS.map((item) => {
                const active = jepaRecommendation.matchedDomain === item.preset.domain;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void handleRunJepaSearch(item.preset.prompt, activeRefinement)}
                    className={`min-h-[32px] shrink-0 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'border-line-strong bg-tint text-white'
                        : 'border-white/[0.08] bg-[#111319] text-[#9BA1B0] hover:border-white/25 hover:text-white'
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
                className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#111319] p-0.5"
              >
                {OPTIMIZE_MODES.map((opt) => {
                  const active = jepaRecommendation.optimizationObjective === opt.mode;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      disabled={jepaLoading}
                      onClick={() => void handleRunJepaSearch(problemInput, opt.mode)}
                      className={`min-h-[28px] shrink-0 rounded-md px-2.5 font-mono text-[11px] whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-cyan-500/20 text-cyan-200'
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
                  void handleRunJepaSearch(
                    problemInput,
                    next ? 'include_upcoming' : 'live_only',
                  );
                }}
                aria-pressed={includeUpcomingInJepa}
                className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  includeUpcomingInJepa && allowance.allowRoadmapQpus
                    ? 'border-amber-400/45 bg-amber-500/12 text-amber-200'
                    : 'border-white/[0.09] bg-[#111319] text-[#9BA1B0] hover:border-white/25 hover:text-white'
                }`}
              >
                {!allowance.allowRoadmapQpus && <Lock className="h-3 w-3 shrink-0 text-emphasis" />}
                <span>{allowance.allowRoadmapQpus ? 'Include 2027 Fleet' : 'Unlock 2027 Fleet · Pro'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Clean Recommended Mesh Result Bar */}
        <div className="relative z-10 rounded-xl border border-white/[0.08] bg-[#101218]/85 p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                <span className="text-cyan-300">{jepaRecommendation.problemCategoryLabel}</span>
                <span className="text-white/20" aria-hidden="true">·</span>
                <span className="text-[#9BA1B0]">
                  {jepaRecommendation.estimatedQubitsNeeded}Q+ · &le;{jepaRecommendation.maxTwoQubitErrorPct.toFixed(2)}% 2Q err
                </span>
                <span className="text-white/20" aria-hidden="true">·</span>
                <span className="text-emphasis">{matchedPreset.name}</span>
              </div>
              <h2 className="font-display text-base font-semibold text-white">
                {jepaRecommendation.headline}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setRationaleOpen((v) => !v)}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#181B24] px-2.5 font-mono text-[11px] text-[#9BA1B0] whitespace-nowrap hover:text-white"
              >
                <Info className="h-3.5 w-3.5 text-cyan-300" />
                <span>Why</span>
                {rationaleOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>

              {assistantHistory.length > 1 && (
                <button
                  type="button"
                  onClick={() => setHistoryOpen((v) => !v)}
                  className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#181B24] px-2.5 font-mono text-[11px] text-[#9BA1B0] whitespace-nowrap hover:text-white"
                >
                  <History className="h-3.5 w-3.5" />
                  <span>History ({assistantHistory.length})</span>
                  {historyOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
              )}

              <button
                type="button"
                disabled={probingMesh}
                onClick={() => void handleProbeSelectedMesh()}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#181B24] px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white disabled:opacity-60"
              >
                <Activity className={`h-3.5 w-3.5 shrink-0 text-emerald-400 ${probingMesh ? 'animate-pulse' : ''}`} />
                <span>{probingMesh ? 'Probing...' : 'Probe APIs'}</span>
              </button>

              <button
                type="button"
                disabled={deployingTarget !== null || selectedSystems.length === 0}
                onClick={() => void handleDeployToCluster('compiler')}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg bg-control px-3.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-accent disabled:opacity-60"
              >
                <span>{deployingTarget === 'compiler' ? 'Opening...' : 'Launch in Compiler'}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>
          </div>

          {rationaleOpen && (
            <div className="border-t border-white/[0.06] pt-2.5 text-xs leading-relaxed text-[#B6BCCB] space-y-1">
              <p>{jepaRecommendation.reasoning}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px] text-[#8B91A2]">
                <span>Ansatz: <strong className="text-white">{jepaRecommendation.recommendedAnsatz}</strong></span>
                <span aria-hidden="true">·</span>
                <span>Topology: <strong className="text-cyan-300">{jepaRecommendation.connectivityRequirement}</strong></span>
              </div>
            </div>
          )}

          {/* Interactive Recommended Role Cards (click to toggle in mesh) */}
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
                  className={`flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors ${
                    isSelected
                      ? 'border-line-strong bg-[#1B1F2C]'
                      : 'border-white/[0.08] bg-[#161821]/90 hover:border-white/25'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <QpuVendorLogo system={sys} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-white">{sys.name}</span>
                        {isSelected && <Check className="h-3 w-3 shrink-0 text-emphasis" />}
                      </div>
                      <div className="truncate font-mono text-[10.5px] text-[#8B91A2] tabular-nums">
                        <span className={brand.textColorClass}>{brand.companyName}</span> · {sys.twoQubitErrorPct}% · {roleInfo.shotSharePct}%
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-emerald-300">
                    {locked ? 'Pro+' : `${roleInfo.fitScore}%`}
                  </span>
                </button>
              );
            })}
          </div>

          {historyOpen && assistantHistory.length > 1 && (
            <div className="grid grid-cols-1 gap-2 border-t border-white/[0.06] pt-2.5 md:grid-cols-3">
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
                  className="rounded-lg border border-white/[0.07] bg-[#161821] px-3 py-2 text-left transition-colors hover:border-white/25"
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

      <HardwareFrontierPanel
        systems={QPU_CATALOG_SYSTEMS}
        selectedIds={selectedIds}
        onToggleSystem={toggleSystemSelection}
        sources={frontierSources}
        defaultShots={composerShots ?? 1024}
        onOpenCompiler={() => onNavigateTab('compiler')}
      />

      {/* ===================================================================== */}
      {/* MAIN SPLIT WORKSPACE: CATALOG CARDS (8 COLS) + STICKY DOCK (4 COLS)   */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* SECTION 2: STREAMLINED FILTER BAR + ANIMATED BRANDED QPU CARDS */}
        <div className="space-y-4 xl:col-span-8">
          <div className="wb-studio-panel flex flex-col gap-3 rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-3">
            {/* Row 1: Availability + Search + Single Sort Control */}
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div
                role="group"
                aria-label="Hardware availability filter"
                className="inline-flex w-fit items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#111319] p-0.5 shrink-0"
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
                      className={`min-h-[32px] rounded-md px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-control text-white'
                          : 'text-[#9BA1B0] hover:text-white'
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
                    className="min-h-[34px] w-full rounded-lg border border-white/[0.1] bg-[#111319] pl-8 pr-7 text-xs text-white placeholder:text-[#6E7485] focus:border-accent focus:outline-none"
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
                  className="min-h-[34px] shrink-0 rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 text-xs text-[#D6DAE6] focus:border-accent focus:outline-none"
                >
                  <option value="fidelity">Sort: Lowest 2Q Err</option>
                  <option value="fidelity_desc">Sort: Highest 2Q Err</option>
                  <option value="qubits">Sort: Most Qubits</option>
                  <option value="price_low">Sort: Lowest Price</option>
                  <option value="upcoming_first">Sort: Roadmap First</option>
                </select>
              </div>
            </div>

            {/* Row 2: Complete Modality Bar + 2Q Error Ceiling */}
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
                          : 'border-white/[0.08] bg-[#111319] text-[#9BA1B0] hover:border-white/25 hover:text-white'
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

              <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
                <span className="text-[10px] uppercase tracking-wider text-[#787E8F]">2Q Cap</span>
                <button
                  type="button"
                  aria-pressed={errorBandFilter === 'ultra_low'}
                  onClick={() =>
                    setErrorBandFilter((prev) => (prev === 'ultra_low' ? 'all' : 'ultra_low'))
                  }
                  className={`inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg border px-2 font-medium whitespace-nowrap transition-colors ${
                    errorBandFilter === 'ultra_low'
                      ? 'border-emerald-400/55 bg-emerald-500/12 text-emerald-200'
                      : 'border-white/[0.08] bg-[#111319] text-[#9BA1B0] hover:border-white/25 hover:text-white'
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
                  className={`inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg border px-2 font-medium whitespace-nowrap transition-colors ${
                    errorBandFilter === 'sub_half'
                      ? 'border-emerald-400/55 bg-emerald-500/12 text-emerald-200'
                      : 'border-white/[0.08] bg-[#111319] text-[#9BA1B0] hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span>&le;0.50%</span>
                </button>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetCatalogFilters}
                    className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg border border-white/[0.08] bg-[#111319] px-2 font-sans text-[11px] font-medium text-[#A8AEBC] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {filteredSystems.length === 0 ? (
            <div className="wb-studio-panel flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-8 text-center text-sm text-[#9BA1B0]">
              <p>
                No quantum computers matched your current modality, availability, or 2Q error filters.
              </p>
              <button
                type="button"
                onClick={resetCatalogFilters}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/[0.14] bg-[#111319] px-3 text-xs font-medium text-white hover:border-accent/60"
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
                        : 'border-white/[0.085] bg-[#181A21]/92 hover:border-white/25'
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
                                  : 'border-white/[0.12] bg-[#111319] text-[#E4E6EC] hover:border-white/30'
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

                        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-white/[0.07] pt-3 font-mono text-[11px] tabular-nums">
                          <div>
                            <dt className="text-[10px] uppercase text-[#787E8F]">Qubits</dt>
                            <dd className="mt-0.5 font-semibold text-white">
                              {sys.physicalQubits.toLocaleString('en-US')}Q{' '}
                              <span className="font-normal text-[#8B91A2]">(~{sys.logicalQubitsEstimate}L)</span>
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[10px] uppercase text-[#787E8F]">2Q Gate Error</dt>
                            <dd className="mt-0.5 font-semibold text-cyan-300">
                              {sys.twoQubitErrorPct.toFixed(2)}%{' '}
                              <span className="font-normal text-[#8B91A2]">({sys.gateTimeLabel})</span>
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[10px] uppercase text-[#787E8F]">Coherence T₁/T₂</dt>
                            <dd className="mt-0.5 text-[#D6DAE6]">
                              {sys.t1Us}µs / {sys.t2Us}µs
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[10px] uppercase text-[#787E8F]">API Wholesale</dt>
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
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-white/[0.12] bg-[#111319] px-2 py-1 text-[10.5px] text-emerald-300 whitespace-nowrap hover:border-emerald-400/50 disabled:opacity-60"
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

        {/* SECTION 3: COMPACT STICKY MESH & 25/75 TOKEN SETTLEMENT DOCK (4 COLS) */}
        <aside className="xl:col-span-4 xl:sticky xl:top-[64px] xl:self-start">
          <section className="wb-studio-panel space-y-2.5 rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-3.5 xl:max-h-[calc(100vh-80px)] xl:overflow-y-auto xl:overscroll-contain">
            {/* Compact Active Subscription Pool Strip */}
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-emphasis">
                  <span className="truncate">{allowance.tierName} Pool</span>
                  <span className="text-white/20" aria-hidden="true">·</span>
                  <span className="text-[#8B91A2] tabular-nums">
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

            {/* Compact Selected Cloud Mesh Summary */}
            <div className="space-y-1.5 border-b border-white/[0.07] pb-2.5">
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="font-medium text-white">
                  Cloud Mesh ({selectedSystems.length}/{allowance.maxMeshQpus})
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
                  Select a QPU card or run Find Best QPUs above.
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

            {/* Compact Token Purchase Mode */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-white">
                  <Coins className="h-3.5 w-3.5 shrink-0 text-emphasis" />
                  <span>Token Settlement</span>
                </span>
                <div className="inline-flex shrink-0 rounded-md border border-white/[0.08] bg-[#111319] p-0.5 text-[10.5px]">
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
                            : 'border-white/[0.08] bg-[#111319] text-[#9BA1B0] hover:border-white/20 hover:text-white'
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

              {/* Compact 25% WorkBenchQ / 75% QPU API Split Visualization */}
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

            {/* Compact Single-Line Action Stack */}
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
                title={`Dispatch ${matchedPreset.name} to ${selectedSystems[0]?.name ?? 'selected mesh'}`}
                className="inline-flex min-h-[32px] w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-3 text-[11.5px] font-semibold text-emerald-200 whitespace-nowrap transition-colors hover:bg-emerald-500/20 disabled:opacity-50"
              >
                <Play className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {dispatchingTestJob ? 'Dispatching...' : `Run API Test · ${matchedPreset.name}`}
                </span>
              </button>

              {lastDispatchSummary && (
                <div className="truncate border-t border-white/[0.06] pt-1.5 font-mono text-[10px] text-emerald-300">
                  {lastDispatchSummary}
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={deployingTarget !== null || selectedSystems.length === 0}
                  onClick={() => void handleDeployToCluster('compiler')}
                  className="inline-flex min-h-[32px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111319] px-2.5 text-[11.5px] font-medium text-[#E4E6EC] whitespace-nowrap hover:border-white/30 disabled:opacity-50"
                >
                  <Cpu className="h-3.5 w-3.5 shrink-0 text-emphasis" />
                  <span>Open Compiler</span>
                </button>
                <button
                  type="button"
                  disabled={deployingTarget !== null || selectedSystems.length === 0}
                  onClick={() => void handleDeployToCluster('mesh')}
                  className="inline-flex min-h-[32px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111319] px-2.5 text-[11.5px] font-medium text-[#E4E6EC] whitespace-nowrap hover:border-white/30 disabled:opacity-50"
                >
                  <Network className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>Launch Mesh</span>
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
