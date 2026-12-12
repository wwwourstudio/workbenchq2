import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Check,
  Coins,
  Cpu,
  Layers,
  MessageSquarePlus,
  Network,
  Play,
  Receipt,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  formatTokenCount,
  getTotalAvailableTokens,
  hasActiveMembership,
  PAYG_TOKEN_PACKS,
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

interface QuantumHardwareViewProps {
  userProfile: UserProfileDoc | null;
  isSignedIn: boolean;
  fleetNodes: ConnectedQpuNode[];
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
  onOpenAuth: (reason?: string) => void;
  onOpenPricing: () => void;
  onNavigateTab: (tab: NavTab) => void;
  onShowToast: (msg: string) => void;
}

type AvailabilityFilter = 'all' | QpuHardwareAvailability;
type ModalityFilter = 'all' | QpuHardwareModality;
type SortMode = 'fidelity' | 'qubits' | 'price_low' | 'upcoming_first';

interface JepaAssistantTurn {
  id: string;
  prompt: string;
  refinement: JepaRefinementMode;
  recommendation: JepaMeshRecommendation;
  timestampIso: string;
}

interface ProbeTelemetryResult {
  providerId: string;
  reachable: boolean;
  status: number;
  latencyMs: number;
  endpoint: string;
  checkedAtIso: string;
}

const REFINEMENT_ACTIONS: Array<{ mode: JepaRefinementMode; label: string }> = [
  { mode: 'balanced', label: 'Balanced' },
  { mode: 'lower_cost', label: 'Lower Cost' },
  { mode: 'max_fidelity', label: 'Max Fidelity' },
  { mode: 'live_only', label: 'Live QPUs Only' },
  { mode: 'include_upcoming', label: 'Include 2027 Roadmap' },
];

export const QuantumHardwareView: React.FC<QuantumHardwareViewProps> = ({
  userProfile,
  isSignedIn,
  fleetNodes,
  onDeploySelectionToMesh,
  onPurchaseTokensWithSplit,
  onOpenAuth,
  onOpenPricing,
  onShowToast,
}) => {
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>('all');
  const [modalityFilter, setModalityFilter] = useState<ModalityFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('fidelity');
  const [catalogSearch, setCatalogSearch] = useState('');

  const [selectedIds, setSelectedIds] = useState<string[]>([
    'ibm_marrakesh_156q',
    'quantinuum_h2_1',
    'quera_aquila_256q',
  ]);

  const [problemInput, setProblemInput] = useState<string>(PROBLEM_PRESET_PROMPTS[0].prompt);
  const [includeUpcomingInJepa, setIncludeUpcomingInJepa] = useState<boolean>(true);
  const [activeRefinement, setActiveRefinement] = useState<JepaRefinementMode>('balanced');
  const [jepaLoading, setJepaLoading] = useState<boolean>(false);

  const initialRec = useMemo(
    () =>
      solveJepaProblemToMesh(PROBLEM_PRESET_PROMPTS[0].prompt, {
        includeUpcoming: true,
        maxNodes: 3,
        refinement: 'balanced',
      }),
    [],
  );

  const [jepaRecommendation, setJepaRecommendation] = useState<JepaMeshRecommendation>(initialRec);
  const [assistantHistory, setAssistantHistory] = useState<JepaAssistantTurn[]>(() => [
    {
      id: 'jepa-init',
      prompt: PROBLEM_PRESET_PROMPTS[0].prompt,
      refinement: 'balanced',
      recommendation: initialRec,
      timestampIso: new Date().toISOString(),
    },
  ]);

  const [configuredProviders, setConfiguredProviders] = useState<Record<string, boolean>>({
    local_wgpu: true,
  });
  const [probeResults, setProbeResults] = useState<Record<string, ProbeTelemetryResult>>({});
  const [probingMesh, setProbingMesh] = useState<boolean>(false);
  const [dispatchingTestJob, setDispatchingTestJob] = useState<boolean>(false);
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
  const [purchasing, setPurchasing] = useState<boolean>(false);
  const [deployingMesh, setDeployingMesh] = useState<boolean>(false);

  const refreshServerState = useCallback(async () => {
    const sessionHeaders = { 'x-wb-session-id': getWorkbenchSessionId() };
    try {
      const [catRes, ledgerRes] = await Promise.all([
        fetch('/api/qpu/catalog', { headers: sessionHeaders }),
        fetch('/api/qpu/settlement-ledger', { headers: sessionHeaders }),
      ]);
      if (catRes.ok) {
        const catJson = (await catRes.json()) as {
          configuredProviders?: Record<string, boolean>;
        };
        if (catJson.configuredProviders) {
          setConfiguredProviders(catJson.configuredProviders);
        }
      }
      if (ledgerRes.ok) {
        const lJson = (await ledgerRes.json()) as {
          totals?: {
            totalGrossUsd: number;
            totalPlatformFeeUsd: number;
            totalQpuApiPayoutUsd: number;
            receiptCount: number;
          };
          receipts?: TokenPurchaseSettlementReceipt[];
        };
        if (lJson.totals) setLedgerTotals(lJson.totals);
        if (Array.isArray(lJson.receipts)) setLedgerReceipts(lJson.receipts);
      }
    } catch {
      // keep local catalog & state if offline
    }
  }, []);

  useEffect(() => {
    void refreshServerState();
  }, [refreshServerState]);

  const applyRecommendationResult = useCallback(
    (rec: JepaMeshRecommendation, promptText: string, refinement: JepaRefinementMode) => {
      setJepaRecommendation(rec);
      setSelectedIds(rec.recommendedSystemIds);
      setAssistantHistory((prev) =>
        [
          {
            id: `jepa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            prompt: promptText,
            refinement,
            recommendation: rec,
            timestampIso: new Date().toISOString(),
          },
          ...prev,
        ].slice(0, 6),
      );
    },
    [],
  );

  const handleRunJepaSearch = useCallback(
    async (customPrompt?: string, refinementOverride?: JepaRefinementMode) => {
      const queryToRun = (customPrompt ?? problemInput).trim();
      if (!queryToRun) {
        onShowToast('Describe a materials, optimization, molecular, or QEC problem for JEPA to match.');
        return;
      }
      const nextRefinement = refinementOverride ?? activeRefinement;
      const nextIncludeUpcoming =
        nextRefinement === 'live_only'
          ? false
          : nextRefinement === 'include_upcoming'
            ? true
            : includeUpcomingInJepa;

      if (customPrompt !== undefined) {
        setProblemInput(customPrompt);
      }
      if (refinementOverride !== undefined) {
        setActiveRefinement(refinementOverride);
        if (refinementOverride === 'live_only') setIncludeUpcomingInJepa(false);
        if (refinementOverride === 'include_upcoming') setIncludeUpcomingInJepa(true);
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
            includeUpcoming: nextIncludeUpcoming,
            maxNodes: 3,
            refinement: nextRefinement,
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            recommendation?: JepaMeshRecommendation;
            configuredProviders?: Record<string, boolean>;
          };
          if (data.configuredProviders) {
            setConfiguredProviders(data.configuredProviders);
          }
          if (data.recommendation) {
            applyRecommendationResult(data.recommendation, queryToRun, nextRefinement);
            return;
          }
        }
        const fallback = solveJepaProblemToMesh(queryToRun, {
          includeUpcoming: nextIncludeUpcoming,
          maxNodes: 3,
          configuredProviders,
          refinement: nextRefinement,
        });
        applyRecommendationResult(fallback, queryToRun, nextRefinement);
      } catch {
        const fallback = solveJepaProblemToMesh(queryToRun, {
          includeUpcoming: nextIncludeUpcoming,
          maxNodes: 3,
          configuredProviders,
          refinement: nextRefinement,
        });
        applyRecommendationResult(fallback, queryToRun, nextRefinement);
      } finally {
        setJepaLoading(false);
      }
    },
    [
      activeRefinement,
      applyRecommendationResult,
      configuredProviders,
      includeUpcomingInJepa,
      onShowToast,
      problemInput,
    ],
  );

  const toggleSystemSelection = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }, []);

  const filteredSystems = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const list = QPU_CATALOG_SYSTEMS.filter((sys) => {
      if (availabilityFilter !== 'all' && sys.availability !== availabilityFilter) return false;
      if (modalityFilter !== 'all' && sys.hardwareModality !== modalityFilter) return false;
      if (q) {
        const haystack = [
          sys.name,
          sys.vendorName,
          sys.architecture,
          sys.nativeGates,
          sys.connectivity,
          sys.summary,
          ...sys.bestDomains.map((d) => QPU_DOMAIN_LABELS[d]),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'fidelity') {
        return a.twoQubitErrorPct - b.twoQubitErrorPct;
      }
      if (sortMode === 'qubits') {
        return b.physicalQubits - a.physicalQubits;
      }
      if (sortMode === 'price_low') {
        return a.pricing.per1kShotsUsd - b.pricing.per1kShotsUsd;
      }
      if (a.availability !== b.availability) {
        return a.availability === 'upcoming' ? -1 : 1;
      }
      return a.twoQubitErrorPct - b.twoQubitErrorPct;
    });
  }, [availabilityFilter, catalogSearch, modalityFilter, sortMode]);

  const availableNowCount = useMemo(
    () => QPU_CATALOG_SYSTEMS.filter((s) => s.availability === 'available_now').length,
    [],
  );
  const upcomingCount = useMemo(
    () => QPU_CATALOG_SYSTEMS.filter((s) => s.availability === 'upcoming').length,
    [],
  );

  const selectedSystems = useMemo(
    () =>
      selectedIds
        .map((id) => QPU_SYSTEM_BY_ID[id])
        .filter((s): s is QpuCatalogSystem => Boolean(s)),
    [selectedIds],
  );

  const selectedSummary = useMemo(() => {
    const totalPhysicalQ = selectedSystems.reduce((acc, s) => acc + s.physicalQubits, 0);
    const totalLogicalEst = selectedSystems.reduce((acc, s) => acc + s.logicalQubitsEstimate, 0);
    const avgErr =
      selectedSystems.length > 0
        ? selectedSystems.reduce((acc, s) => acc + s.twoQubitErrorPct, 0) / selectedSystems.length
        : 0;
    const per1kRunUsd = selectedSystems.reduce(
      (acc, s) => acc + s.pricing.perTaskUsd + s.pricing.per1kShotsUsd,
      0,
    );
    const per1kRunTokens = selectedSystems.reduce(
      (acc, s) => acc + s.pricing.tokensPer1kShots,
      0,
    );
    return { totalPhysicalQ, totalLogicalEst, avgErr, per1kRunUsd, per1kRunTokens };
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

  const memberActive = isSignedIn && hasActiveMembership(userProfile);
  const availableUserTokens = getTotalAvailableTokens(userProfile);

  const handleProbeSelectedMesh = useCallback(async () => {
    if (selectedSystems.length === 0) {
      onShowToast('Select at least one QPU to probe its live API gateway.');
      return;
    }
    const uniqueProviders = Array.from(new Set(selectedSystems.map((s) => s.providerId)));
    setProbingMesh(true);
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
              checkedAtIso: new Date().toISOString(),
            } satisfies ProbeTelemetryResult;
          } catch {
            return {
              providerId,
              reachable: false,
              status: 0,
              latencyMs: 0,
              endpoint: '',
              checkedAtIso: new Date().toISOString(),
            } satisfies ProbeTelemetryResult;
          }
        }),
      );
      setProbeResults((prev) => {
        const next = { ...prev };
        for (const r of results) {
          next[r.providerId] = r;
        }
        return next;
      });
      const reachableCount = results.filter((r) => r.reachable).length;
      onShowToast(
        `Probed ${results.length} provider API gateway${results.length === 1 ? '' : 's'}: ${reachableCount}/${results.length} reachable.`,
      );
    } finally {
      setProbingMesh(false);
    }
  }, [onShowToast, selectedSystems]);

  const handleRunCalibratedMeshDispatch = useCallback(async () => {
    if (selectedSystems.length === 0) {
      onShowToast('Select at least one QPU before dispatching a mesh workload.');
      return;
    }
    const primary = selectedSystems[0];
    setDispatchingTestJob(true);
    try {
      const resp = await fetch('/api/qpu/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-wb-session-id': getWorkbenchSessionId(),
        },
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
      setLastDispatchSummary(
        `Job ${data.job.jobId} -> ${data.job.backendId} (${data.job.executionMode.replace(/_/g, ' ')}) · |${data.job.topBitstring ?? '0000'}> · <Z>=${(data.job.expectationZ ?? 0).toFixed(3)}`,
      );
      onShowToast(
        data.settlement
          ? `Dispatched ${matchedPreset.name}: settled $${data.settlement.qpuApiPayoutUsd.toFixed(2)} (75%) to QPU APIs & $${data.settlement.platformFeeUsd.toFixed(2)} (25%) WorkBenchQ`
          : `Dispatched ${matchedPreset.name} to ${data.job.backendId}`,
      );
      await refreshServerState();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to execute mesh API dispatch.');
    } finally {
      setDispatchingTestJob(false);
    }
  }, [jepaRecommendation.query, matchedPreset.name, matchedPreset.qasm, onShowToast, refreshServerState, selectedSystems]);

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
        await refreshServerState();
      }
    } finally {
      setPurchasing(false);
    }
  };

  const handleDeployToCluster = async (targetTab: 'mesh' | 'compiler') => {
    if (selectedSystems.length === 0) {
      onShowToast('Select at least one quantum computer from the catalog first.');
      return;
    }
    setDeployingMesh(true);
    try {
      await onDeploySelectionToMesh(selectedSystems, jepaRecommendation, targetTab);
    } finally {
      setDeployingMesh(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-5 sm:px-6 lg:px-8">
      {/* Page Header Strip */}
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[#FF8C5A]">
            <span>Quantum Matchmaker &amp; Multi-QPU Mesh Selector</span>
            <span className="text-white/25" aria-hidden="true">·</span>
            <span className="text-[#9BA1B0] tabular-nums">
              {availableNowCount} Live · {upcomingCount} Roadmap
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Quantum Hardware &amp; JEPA Mesh Matchmaker
          </h1>
          <p className="max-w-3xl text-xs sm:text-sm text-[#9BA1B0]">
            Ask the JEPA AI assistant to analyze materials science, optimization, or molecular simulation workloads and assemble an optimal multi-QPU cloud mesh. Token purchases and API dispatches settle{' '}
            <span className="font-mono tabular-nums text-white">{QPU_API_PAYOUT_PCT}%</span>{' '}
            directly to quantum API providers and{' '}
            <span className="font-mono tabular-nums text-[#FF8C5A]">{WORKBENCHQ_PLATFORM_FEE_PCT}%</span>{' '}
            to WorkBenchQ.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 border-t border-white/[0.08] pt-3 font-mono text-xs tabular-nums lg:border-t-0 lg:pt-0">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#7C8293]">Active Mesh</div>
            <div className="mt-0.5 text-sm font-semibold text-white">
              {selectedSystems.length} QPUs · {selectedSummary.totalPhysicalQ.toLocaleString('en-US')}Q
            </div>
          </div>
          <div className="h-7 w-px bg-white/[0.08]" aria-hidden="true" />
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#7C8293]">Your Token Pool</div>
            <div className="mt-0.5 text-sm font-semibold text-cyan-300">
              {isSignedIn && userProfile ? `${formatTokenCount(availableUserTokens)} tok` : 'Guest Preview'}
            </div>
          </div>
        </div>
      </header>

      {/* Section 1: JEPA AI Assistant Query Console */}
      <section
        aria-label="JEPA AI Assistant Query Interface"
        className="rounded-xl border border-white/[0.09] bg-[#13151B] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#FF5516]/40 bg-[#FF5516]/12 text-[#FF8C5A]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-semibold text-white">
                JEPA AI Assistant · Problem-to-Mesh Architect
              </h2>
              <p className="text-xs text-[#9BA1B0]">
                Describe your problem (e.g., alloy DFT, battery electrolyte VQE, 500-node QAOA, or &ldquo;under 0.20% error&rdquo;). JEPA extracts circuit tolerances, selects complementary QPUs, and calculates direct 25/75 API token pricing.
              </p>
            </div>
          </div>

          <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 self-start rounded-lg border border-white/[0.08] bg-[#0D0F14] px-3 py-1.5 text-xs text-[#C8CDD9] hover:border-white/20 lg:self-auto whitespace-nowrap shrink-0">
            <input
              type="checkbox"
              checked={includeUpcomingInJepa}
              onChange={(e) => {
                const checked = e.target.checked;
                setIncludeUpcomingInJepa(checked);
                if (!checked && activeRefinement === 'include_upcoming') {
                  setActiveRefinement('live_only');
                }
              }}
              className="h-3.5 w-3.5 accent-[#FF5516]"
            />
            <span>Include upcoming roadmap QPUs</span>
          </label>
        </div>

        {/* Query Form */}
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
              onChange={(e) => setProblemInput(e.target.value)}
              placeholder="Ask JEPA AI — e.g. 'Simulate Li2S solid-state electrolyte under 0.2% 2Q error' or 'Optimize 300-node logistics QAOA'..."
              className="min-h-[44px] w-full rounded-lg border border-white/[0.12] bg-[#0D0F14] pl-10 pr-4 text-sm text-white placeholder:text-[#6E7485] focus:border-[#FF5516] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={jepaLoading}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[#FF5516] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#FF6A33] disabled:opacity-60"
          >
            {jepaLoading ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>{jepaLoading ? 'Analyzing Problem...' : 'Analyze & Match Mesh'}</span>
          </button>
        </form>

        {/* Domain Starters & Follow-Up Constraint Refinements */}
        <div className="flex flex-col gap-2.5 border-t border-white/[0.07] pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono text-[10.5px] uppercase tracking-wider text-[#787E8F]">
              Domain Starters:
            </span>
            {PROBLEM_PRESET_PROMPTS.map((preset) => {
              const isMatched = jepaRecommendation.matchedDomain === preset.domain;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => void handleRunJepaSearch(preset.prompt, 'balanced')}
                  className={`min-h-[34px] rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    isMatched
                      ? 'border-[#FF5516]/60 bg-[#FF5516]/15 text-[#FFB194]'
                      : 'border-white/[0.08] bg-[#0D0F14] text-[#A1A8B8] hover:border-white/20 hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono text-[10.5px] uppercase tracking-wider text-[#787E8F]">
              Refine:
            </span>
            {REFINEMENT_ACTIONS.map((item) => {
              const active = jepaRecommendation.optimizationObjective === item.mode;
              return (
                <button
                  key={item.mode}
                  type="button"
                  disabled={jepaLoading}
                  onClick={() => void handleRunJepaSearch(problemInput, item.mode)}
                  className={`min-h-[32px] rounded-md border px-2.5 py-1 font-mono text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                      : 'border-white/[0.08] bg-[#0D0F14] text-[#9BA1B0] hover:border-white/20 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Structured AI JEPA Problem Analysis & Matched Multi-QPU Mesh */}
        <div className="border-t border-white/[0.08] pt-4 space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-cyan-300">
                <span>JEPA Problem Analysis · {jepaRecommendation.problemCategoryLabel}</span>
                <span className="text-white/25" aria-hidden="true">·</span>
                <span className="text-[#9BA1B0] tabular-nums">
                  {jepaRecommendation.estimatedQubitsNeeded}Q min · &le;{jepaRecommendation.maxTwoQubitErrorPct.toFixed(2)}% 2Q ceiling · {jepaRecommendation.estimatedShotsPerRun.toLocaleString('en-US')} shots
                </span>
              </div>
              <h3 className="font-display text-base sm:text-lg font-semibold text-white">
                {jepaRecommendation.headline}
              </h3>
              <p className="text-xs leading-relaxed text-[#B4BAC8]">
                {jepaRecommendation.reasoning}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={probingMesh}
                onClick={() => void handleProbeSelectedMesh()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/[0.14] bg-[#0D0F14] px-3.5 py-2 text-xs font-medium text-[#E4E6EC] whitespace-nowrap shrink-0 transition-colors hover:border-white/30 disabled:opacity-60"
              >
                <Activity className={`h-3.5 w-3.5 text-emerald-400 ${probingMesh ? 'animate-pulse' : ''}`} />
                <span>{probingMesh ? 'Probing APIs...' : 'Probe Live APIs'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedIds(jepaRecommendation.recommendedSystemIds);
                  onShowToast(`Applied JEPA's ${jepaRecommendation.recommendedSystemIds.length}-QPU recommendation`);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/[0.14] bg-[#0D0F14] px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:border-white/30"
              >
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span>Auto-Select ({jepaRecommendation.recommendedSystemIds.length})</span>
              </button>
              <button
                type="button"
                disabled={deployingMesh}
                onClick={() => void handleDeployToCluster('mesh')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-[#0B0D12] whitespace-nowrap shrink-0 transition-colors hover:bg-[#E4E6EC] disabled:opacity-60"
              >
                <Network className="h-3.5 w-3.5" />
                <span>{deployingMesh ? 'Deploying...' : 'Deploy Mesh & Circuit'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Algorithmic & Q15 Calibration Parameters (Flat Hairline Spec Grid) */}
          <dl className="grid grid-cols-1 gap-3 border-y border-white/[0.07] py-3 font-mono text-[11px] sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-[10px] uppercase text-[#787E8F]">Recommended Ansatz</dt>
              <dd className="mt-0.5 font-semibold text-white">{jepaRecommendation.recommendedAnsatz}</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase text-[#787E8F]">Topology Requirement</dt>
              <dd className="mt-0.5 text-[#D6DAE6]">{jepaRecommendation.connectivityRequirement}</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase text-[#787E8F]">Q15 GateEnvelope Calibration</dt>
              <dd className="mt-0.5 tabular-nums text-cyan-300">
                eps={jepaRecommendation.q15EnvelopeSuggestion.epsQ15} · delta={jepaRecommendation.q15EnvelopeSuggestion.maxDeltaQ15} · resync={jepaRecommendation.q15EnvelopeSuggestion.maxResyncTicks}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase text-[#787E8F]">Matched OpenQASM Template</dt>
              <dd className="mt-0.5 text-[#FF8C5A]">{matchedPreset.name}</dd>
            </div>
          </dl>

          {/* Role Allocation Grid across Recommended QPUs */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {jepaRecommendation.systemRoles.map((roleInfo) => {
              const sys = QPU_SYSTEM_BY_ID[roleInfo.systemId];
              if (!sys) return null;
              const isSelected = selectedIds.includes(sys.id);
              const probe = probeResults[sys.providerId];
              return (
                <div
                  key={sys.id}
                  className={`flex flex-col justify-between rounded-lg border p-3.5 transition-colors ${
                    isSelected
                      ? 'border-[#FF5516]/55 bg-[#101218]'
                      : 'border-white/[0.08] bg-[#0D0F14]'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono text-[10.5px] text-[#9BA1B0]">
                          {sys.vendorName} · {sys.releaseWindow}
                        </div>
                        <div className="text-sm font-semibold text-white">{sys.name}</div>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-emerald-300">
                        {roleInfo.fitScore}% fit
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-[#C8CDD9]">{roleInfo.role}</p>
                  </div>

                  <div className="mt-3 space-y-1 border-t border-white/[0.07] pt-2 font-mono text-[11px] tabular-nums text-[#9BA1B0]">
                    <div className="flex items-center justify-between">
                      <span>{sys.physicalQubits.toLocaleString('en-US')}Q · {sys.twoQubitErrorPct}% 2Q err</span>
                      <span className="text-cyan-300">{roleInfo.shotSharePct}% mesh share</span>
                    </div>
                    {probe && (
                      <div className="flex items-center justify-between text-[10.5px]">
                        <span className="flex items-center gap-1.5">
                          <span
                            className={`inline-block h-1.5 w-1.5 rounded-full ${
                              probe.reachable ? 'bg-emerald-400' : 'bg-amber-400'
                            }`}
                          />
                          <span className={probe.reachable ? 'text-emerald-300' : 'text-amber-300'}>
                            {probe.reachable ? `HTTP ${probe.status} Live` : 'Gateway Unreachable'}
                          </span>
                        </span>
                        <span className="text-[#8B91A2]">{probe.latencyMs} ms</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Run Cost & 25/75 Split Summary + Recent Query Log */}
          <div className="grid grid-cols-2 gap-3 border-t border-white/[0.07] pt-3 font-mono text-xs tabular-nums sm:grid-cols-4">
            <div>
              <div className="text-[10px] uppercase text-[#787E8F]">Est. Run Token Cost</div>
              <div className="mt-0.5 font-semibold text-white">
                {formatTokenCount(jepaRecommendation.estimatedTokensPerRun)} tok / run
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-[#787E8F]">Total API + Mesh Price</div>
              <div className="mt-0.5 font-semibold text-white">
                ${jepaRecommendation.estimatedGrossUsdPerRun.toFixed(2)} / run
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-[#787E8F]">QPU API Companies (75%)</div>
              <div className="mt-0.5 font-semibold text-emerald-300">
                ${jepaRecommendation.qpuApiPayout75Usd.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-[#787E8F]">WorkBenchQ Cut (25%)</div>
              <div className="mt-0.5 font-semibold text-[#FF8C5A]">
                ${jepaRecommendation.platformCut25Usd.toFixed(2)}
              </div>
            </div>
          </div>

          {assistantHistory.length > 1 && (
            <div className="border-t border-white/[0.07] pt-3">
              <div className="mb-2 flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider text-[#787E8F]">
                <MessageSquarePlus className="h-3.5 w-3.5" />
                <span>Recent JEPA Assistant Queries ({assistantHistory.length})</span>
              </div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                {assistantHistory.slice(0, 3).map((turn) => {
                  const isCurrent =
                    turn.recommendation.query === jepaRecommendation.query &&
                    turn.refinement === jepaRecommendation.optimizationObjective;
                  return (
                    <button
                      key={turn.id}
                      type="button"
                      onClick={() => {
                        setProblemInput(turn.prompt);
                        setActiveRefinement(turn.refinement);
                        setJepaRecommendation(turn.recommendation);
                        setSelectedIds(turn.recommendation.recommendedSystemIds);
                      }}
                      className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                        isCurrent
                          ? 'border-[#FF5516]/50 bg-[#0D0F14]'
                          : 'border-white/[0.07] bg-[#0D0F14]/70 hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-cyan-300">
                        <span className="truncate">{turn.recommendation.problemCategoryLabel}</span>
                        <span className="shrink-0 text-[#8B91A2] tabular-nums">
                          ${turn.recommendation.estimatedGrossUsdPerRun.toFixed(2)}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-xs font-medium text-[#E4E6EC]">
                        {turn.prompt}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Main Split Workspace: Left Catalog Grid (8 cols) + Right Checkout & 25/75 Settlement Sidebar (4 cols) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Section 2: Current & Upcoming Quantum Computers Catalog */}
        <div className="space-y-4 xl:col-span-8">
          <div className="rounded-xl border border-white/[0.09] bg-[#13151B] p-4 space-y-3">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div
                role="group"
                aria-label="Hardware availability filter"
                className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-1"
              >
                {(
                  [
                    { key: 'all', label: `All QPUs (${QPU_CATALOG_SYSTEMS.length})` },
                    { key: 'available_now', label: `Available Now (${availableNowCount})` },
                    { key: 'upcoming', label: `Upcoming Roadmap (${upcomingCount})` },
                  ] as const
                ).map((item) => {
                  const active = availabilityFilter === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setAvailabilityFilter(item.key)}
                      className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-[#FF5516] text-white'
                          : 'text-[#9BA1B0] hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[190px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#787E8F]" />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Filter QPU, vendor, gate..."
                    className="min-h-[38px] w-full rounded-lg border border-white/[0.1] bg-[#0D0F14] pl-8 pr-3 text-xs text-white placeholder:text-[#6E7485] focus:border-[#FF5516] focus:outline-none"
                  />
                </div>
                <select
                  aria-label="Sort quantum computers"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  className="min-h-[38px] rounded-lg border border-white/[0.1] bg-[#0D0F14] px-3 text-xs text-[#E4E6EC] focus:border-[#FF5516] focus:outline-none"
                >
                  <option value="fidelity">Sort: Lowest 2Q Error</option>
                  <option value="qubits">Sort: Most Qubits</option>
                  <option value="price_low">Sort: Lowest Price / 1k</option>
                  <option value="upcoming_first">Sort: Upcoming Roadmap First</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2.5">
              <span className="mr-1 font-mono text-[10.5px] uppercase tracking-wider text-[#787E8F]">
                Modality:
              </span>
              {(
                [
                  { key: 'all', label: 'All Architectures' },
                  { key: 'superconducting', label: 'Superconducting' },
                  { key: 'trapped_ion', label: 'Trapped Ion' },
                  { key: 'neutral_atom', label: 'Neutral Atom' },
                  { key: 'photonic', label: 'Photonic' },
                  { key: 'annealing', label: 'Annealing' },
                ] as const
              ).map((mod) => {
                const active = modalityFilter === mod.key;
                return (
                  <button
                    key={mod.key}
                    type="button"
                    onClick={() => setModalityFilter(mod.key)}
                    className={`min-h-[32px] rounded-md border px-2.5 py-1 text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                        : 'border-white/[0.08] bg-[#0D0F14] text-[#9BA1B0] hover:border-white/20 hover:text-white'
                    }`}
                  >
                    {mod.label}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredSystems.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#13151B] p-8 text-center text-sm text-[#9BA1B0]">
              No quantum computers matched your current filters. Clear the search query or switch modality filters.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {filteredSystems.map((sys) => {
                const isSelected = selectedIds.includes(sys.id);
                const apiLiveConfigured = Boolean(configuredProviders[sys.providerId]);
                const isUpcoming = sys.availability === 'upcoming';
                const inJepaMesh = jepaRecommendation.recommendedSystemIds.includes(sys.id);
                const probe = probeResults[sys.providerId];

                return (
                  <article
                    key={sys.id}
                    className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                      isSelected
                        ? 'border-[#FF5516]/65 bg-[#171923]'
                        : 'border-white/[0.08] bg-[#13151B] hover:border-white/20'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                            <span className={isUpcoming ? 'text-amber-300' : 'text-emerald-300'}>
                              {sys.releaseWindow}
                            </span>
                            <span className="text-white/25" aria-hidden="true">·</span>
                            <span className="text-[#9BA1B0]">
                              {QPU_MODALITY_LABELS[sys.hardwareModality]}
                            </span>
                            {inJepaMesh && (
                              <>
                                <span className="text-white/25" aria-hidden="true">·</span>
                                <span className="font-semibold text-[#FF8C5A]">JEPA Match</span>
                              </>
                            )}
                          </div>
                          <h3 className="mt-1 font-display text-base font-semibold text-white">
                            {sys.name}
                          </h3>
                          <p className="text-xs text-[#9BA1B0]">
                            {sys.vendorName} · {sys.architecture}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleSystemSelection(sys.id)}
                          aria-pressed={isSelected}
                          className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                            isSelected
                              ? 'border-[#FF5516] bg-[#FF5516] text-white'
                              : 'border-white/[0.12] bg-[#0D0F14] text-[#E4E6EC] hover:border-white/30'
                          }`}
                        >
                          {isSelected ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              <span>Selected</span>
                            </>
                          ) : (
                            <span>Select</span>
                          )}
                        </button>
                      </div>

                      <p className="mt-2.5 text-xs leading-relaxed text-[#B4BAC8]">
                        {sys.summary}
                      </p>

                      {/* Technical Specs Table (Flat hairline rows instead of nested bordered card) */}
                      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-white/[0.07] pt-3 font-mono text-[11px] tabular-nums">
                        <div>
                          <dt className="text-[10px] uppercase text-[#787E8F]">Qubits (Phys / Log)</dt>
                          <dd className="mt-0.5 font-semibold text-white">
                            {sys.physicalQubits.toLocaleString('en-US')}Q · ~{sys.logicalQubitsEstimate}L
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[10px] uppercase text-[#787E8F]">2Q Gate Error</dt>
                          <dd className="mt-0.5 font-semibold text-cyan-300">
                            {sys.twoQubitErrorPct.toFixed(2)}% ({sys.gateTimeLabel})
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[10px] uppercase text-[#787E8F]">Coherence T₁ / T₂</dt>
                          <dd className="mt-0.5 text-[#D6DAE6]">
                            {sys.t1Us}us / {sys.t2Us}us
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[10px] uppercase text-[#787E8F]">Topology</dt>
                          <dd className="mt-0.5 truncate text-[#D6DAE6]" title={sys.connectivity}>
                            {sys.connectivity}
                          </dd>
                        </div>
                        <div className="col-span-2 border-t border-white/[0.06] pt-1.5">
                          <dt className="text-[10px] uppercase text-[#787E8F]">Native Gate Set</dt>
                          <dd className="mt-0.5 truncate text-[#C8CDD9]" title={sys.nativeGates}>
                            {sys.nativeGates}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {/* Direct Pricing & API Status Footer */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3 font-mono text-xs tabular-nums">
                      <div>
                        <div className="font-semibold text-white">
                          ${sys.pricing.per1kShotsUsd.toFixed(2)} / 1k shots
                          <span className="ml-1.5 font-normal text-[#8B91A2]">
                            (+${sys.pricing.perTaskUsd.toFixed(2)}/task)
                          </span>
                        </div>
                        <div className="text-[11px] text-[#FF8C5A]">
                          {formatTokenCount(sys.pricing.tokensPer1kShots)} WorkBenchQ tok / 1k shots
                        </div>
                      </div>

                      <div className="text-right text-[10.5px]">
                        <div className={apiLiveConfigured ? 'text-emerald-300' : 'text-[#8B91A2]'}>
                          {probe
                            ? `${probe.reachable ? `HTTP ${probe.status}` : 'Offline'} · ${probe.latencyMs}ms`
                            : apiLiveConfigured
                              ? 'Direct Provider Key Ready'
                              : 'Calibrated Cloud Queue'}
                        </div>
                        <div className="text-[#787E8F]">Payout: {sys.apiSettlementCompany}</div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Section 3: Selected Mesh Token Checkout & 25/75 API Settlement Console */}
        <aside className="space-y-4 xl:col-span-4">
          <section className="rounded-xl border border-white/[0.09] bg-[#13151B] p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-white/[0.08] pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  QPU API Token Checkout
                </h2>
                <p className="mt-0.5 text-xs text-[#9BA1B0]">
                  Tokens wire directly into selected quantum APIs ({QPU_API_PAYOUT_PCT}% provider payout · {WORKBENCHQ_PLATFORM_FEE_PCT}% WorkBenchQ cut).
                </p>
              </div>
              <Coins className="h-5 w-5 shrink-0 text-[#FF8C5A]" />
            </div>

            {/* Selected QPUs Summary (Flat hairline block) */}
            <div className="space-y-2.5 border-b border-white/[0.08] pb-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-white">Selected Cloud Mesh ({selectedSystems.length})</span>
                {selectedSystems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="font-mono text-[11px] text-[#8B91A2] hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>

              {selectedSystems.length === 0 ? (
                <p className="text-xs text-[#787E8F]">
                  Select one or more quantum computers on the left, or run JEPA AI Match above.
                </p>
              ) : (
                <>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {selectedSystems.map((sys) => (
                      <div
                        key={sys.id}
                        className="flex items-center justify-between gap-2 text-xs border-b border-white/[0.05] pb-1 last:border-0 last:pb-0"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-medium text-[#E4E6EC]">{sys.name}</span>
                          <span className="ml-1.5 font-mono text-[10.5px] text-[#787E8F]">
                            {sys.physicalQubits}Q
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] tabular-nums">
                          <span className="text-[#9BA1B0]">${sys.pricing.per1kShotsUsd.toFixed(2)}/1k</span>
                          <button
                            type="button"
                            onClick={() => toggleSystemSelection(sys.id)}
                            className="text-rose-400 hover:text-rose-300"
                            aria-label={`Remove ${sys.name}`}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-[11px] tabular-nums">
                    <div>
                      <div className="text-[10px] text-[#787E8F]">Pooled</div>
                      <div className="font-semibold text-white">
                        {selectedSummary.totalPhysicalQ.toLocaleString('en-US')}Q
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#787E8F]">Avg 2Q Err</div>
                      <div className="font-semibold text-cyan-300">
                        {selectedSummary.avgErr.toFixed(2)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#787E8F]">Est. 1k Shots</div>
                      <div className="font-semibold text-[#FF8C5A]">
                        {formatTokenCount(selectedSummary.per1kRunTokens)} tok
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Purchase Mode Switch */}
            <div
              role="group"
              aria-label="Token purchase mode"
              className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-1 text-xs"
            >
              <button
                type="button"
                onClick={() => setCheckoutMode('pack')}
                className={`min-h-[34px] rounded-md font-medium whitespace-nowrap transition-colors ${
                  checkoutMode === 'pack' ? 'bg-white text-[#0B0D12]' : 'text-[#9BA1B0] hover:text-white'
                }`}
              >
                Token Packs
              </button>
              <button
                type="button"
                onClick={() => setCheckoutMode('custom')}
                className={`min-h-[34px] rounded-md font-medium whitespace-nowrap transition-colors ${
                  checkoutMode === 'custom' ? 'bg-white text-[#0B0D12]' : 'text-[#9BA1B0] hover:text-white'
                }`}
              >
                Exact Shot Bundle
              </button>
            </div>

            {checkoutMode === 'pack' ? (
              <div className="space-y-2">
                {PAYG_TOKEN_PACKS.map((pack) => {
                  const active = selectedPackId === pack.id;
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      onClick={() => setSelectedPackId(pack.id)}
                      className={`flex w-full items-center justify-between rounded-lg border p-3 text-left transition-colors ${
                        active
                          ? 'border-[#FF5516] bg-[#FF5516]/10'
                          : 'border-white/[0.08] bg-[#0D0F14] hover:border-white/20'
                      }`}
                    >
                      <div>
                        <div className="font-mono text-xs font-semibold tabular-nums text-white">
                          +{formatTokenCount(pack.tokens)} tokens
                        </div>
                        <div className="text-[11px] text-[#8B91A2]">{pack.ratePer1kUsd}</div>
                      </div>
                      <div className="font-mono text-sm font-semibold tabular-nums text-[#FF8C5A]">
                        ${pack.priceUsd.toFixed(2)}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2.5 border-y border-white/[0.07] py-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#C8CDD9]">Shot Volume per Selected QPU</span>
                  <span className="font-mono font-semibold tabular-nums text-white">
                    {(shotThousands * 1000).toLocaleString('en-US')} shots
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={50}
                  value={shotThousands}
                  onChange={(e) => setShotThousands(Number(e.target.value))}
                  aria-label="Shot thousands per selected QPU"
                  className="w-full accent-[#FF5516]"
                />
                <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-[#9BA1B0]">
                  <span>Wholesale QPU APIs: ${customBundlePreview.wholesaleQpuApiUsd.toFixed(2)}</span>
                  <span className="text-cyan-300">
                    +{formatTokenCount(customBundlePreview.tokensAmount)} tok
                  </span>
                </div>
              </div>
            )}

            {/* Live 25% WorkBenchQ / 75% QPU API Split Visualization */}
            <div className="space-y-2.5 border-t border-white/[0.08] pt-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Direct 25/75 Revenue Split</span>
                <span className="font-mono tabular-nums font-semibold text-white">
                  Total ${activeSplitPreview.grossUsd.toFixed(2)}
                </span>
              </div>

              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full bg-[#FF5516]"
                  style={{ width: `${WORKBENCHQ_PLATFORM_FEE_PCT}%` }}
                  title={`WorkBenchQ Cut: ${WORKBENCHQ_PLATFORM_FEE_PCT}%`}
                />
                <div
                  className="h-full bg-emerald-400"
                  style={{ width: `${QPU_API_PAYOUT_PCT}%` }}
                  title={`Quantum API Companies: ${QPU_API_PAYOUT_PCT}%`}
                />
              </div>

              <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                <span className="text-[#FF8C5A]">
                  WorkBenchQ ({WORKBENCHQ_PLATFORM_FEE_PCT}%): ${activeSplitPreview.platformFeeUsd.toFixed(2)}
                </span>
                <span className="text-emerald-300">
                  Quantum APIs ({QPU_API_PAYOUT_PCT}%): ${activeSplitPreview.qpuApiPayoutUsd.toFixed(2)}
                </span>
              </div>

              <div className="space-y-1 border-t border-white/[0.07] pt-2 font-mono text-[11px] tabular-nums">
                {activeSplitPreview.providerSplits.map((split) => (
                  <div
                    key={`${split.providerId}-${split.companyName}`}
                    className="flex items-center justify-between text-[#C8CDD9]"
                  >
                    <span className="truncate">
                      {split.companyName}{' '}
                      <span className="text-[#787E8F]">({split.weightPct}%)</span>
                    </span>
                    <span className="shrink-0 text-emerald-300">
                      ${split.payoutUsd.toFixed(2)} · {formatTokenCount(split.tokenShare)} tok
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                disabled={purchasing || selectedIds.length === 0}
                onClick={() => void handleCheckoutTokens()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#FF5516] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#FF6A33] disabled:opacity-55"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {purchasing
                    ? 'Settling QPU API Split...'
                    : !isSignedIn
                      ? 'Sign in to Buy QPU Tokens'
                      : `Buy +${formatTokenCount(
                          checkoutMode === 'pack'
                            ? activePack.tokens
                            : customBundlePreview.tokensAmount,
                        )} Tokens ($${activeSplitPreview.grossUsd.toFixed(2)})`}
                </span>
              </button>

              <button
                type="button"
                disabled={dispatchingTestJob || selectedSystems.length === 0}
                onClick={() => void handleRunCalibratedMeshDispatch()}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/20 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>
                  {dispatchingTestJob
                    ? 'Dispatching via /api/qpu/submit...'
                    : `Run Live QPU API Test (${matchedPreset.name})`}
                </span>
              </button>

              {lastDispatchSummary && (
                <div className="border-t border-white/[0.06] pt-2 font-mono text-[10.5px] text-emerald-300">
                  {lastDispatchSummary}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={deployingMesh || selectedSystems.length === 0}
                  onClick={() => void handleDeployToCluster('mesh')}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0D0F14] px-3 py-2 text-xs font-medium text-[#E4E6EC] hover:border-white/30 disabled:opacity-50"
                >
                  <Layers className="h-3.5 w-3.5 text-cyan-300" />
                  <span>Open in Mesh</span>
                </button>
                <button
                  type="button"
                  disabled={deployingMesh || selectedSystems.length === 0}
                  onClick={() => void handleDeployToCluster('compiler')}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0D0F14] px-3 py-2 text-xs font-medium text-[#E4E6EC] hover:border-white/30 disabled:opacity-50"
                >
                  <Cpu className="h-3.5 w-3.5 text-[#FF8C5A]" />
                  <span>Stage in Compiler</span>
                </button>
              </div>
            </div>
          </section>

          {/* Provider API Settlement Ledger */}
          <section className="rounded-xl border border-white/[0.09] bg-[#13151B] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-2.5">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-emerald-400" />
                <h2 className="font-display text-sm font-semibold text-white">
                  QPU API Settlement Ledger
                </h2>
              </div>
              <span className="font-mono text-[11px] tabular-nums text-[#8B91A2]">
                {ledgerTotals.receiptCount} settled
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 border-b border-white/[0.07] pb-2.5 font-mono text-[11px] tabular-nums">
              <div>
                <div className="text-[10px] text-[#787E8F]">Gross</div>
                <div className="font-semibold text-white">${ledgerTotals.totalGrossUsd.toFixed(2)}</div>
              </div>
              <div>
                <div className="text-[10px] text-[#787E8F]">WBQ (25%)</div>
                <div className="font-semibold text-[#FF8C5A]">
                  ${ledgerTotals.totalPlatformFeeUsd.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#787E8F]">QPU APIs (75%)</div>
                <div className="font-semibold text-emerald-300">
                  ${ledgerTotals.totalQpuApiPayoutUsd.toFixed(2)}
                </div>
              </div>
            </div>

            {ledgerReceipts.length === 0 ? (
              <p className="text-xs text-[#787E8F]">
                No token settlements or QPU API dispatches recorded in this session yet. Buy a QPU-wired token pack or run a Live QPU API Test above to inspect 25% / 75% receipts.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.07] max-h-64 overflow-y-auto pr-1">
                {ledgerReceipts.slice(0, 8).map((rec) => (
                  <div
                    key={rec.settlementId}
                    className="py-2.5 first:pt-0 last:pb-0 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-white font-semibold">
                        {rec.kind === 'token_purchase' ? 'Token Pack' : 'QPU Dispatch'} · +{formatTokenCount(rec.tokensAmount)} tok
                      </span>
                      <span className="text-[#FF8C5A]">${rec.grossUsd.toFixed(2)}</span>
                    </div>
                    <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums text-[#9BA1B0]">
                      <span>WBQ 25%: ${rec.platformFeeUsd.toFixed(2)}</span>
                      <span className="text-emerald-300">
                        APIs 75%: ${rec.qpuApiPayoutUsd.toFixed(2)}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-[#8B91A2] truncate">
                      {rec.providerSplits
                        .map((s) => `${s.companyName} ($${s.payoutUsd.toFixed(2)})`)
                        .join(' · ')}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {fleetNodes.length > 0 && (
              <div className="flex items-center justify-between border-t border-white/[0.07] pt-2.5 font-mono text-[11px] text-emerald-300">
                <span className="flex items-center gap-1.5">
                  <Server className="h-3.5 w-3.5" />
                  <span>{fleetNodes.length} QPUs currently synced in cluster</span>
                </span>
                <span className="tabular-nums">
                  {fleetNodes.reduce((acc, n) => acc + n.qubitCapacity, 0).toLocaleString('en-US')}Q
                </span>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
};
