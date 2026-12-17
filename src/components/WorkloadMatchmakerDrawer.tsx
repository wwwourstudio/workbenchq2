import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Info,
  Lock,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { PROBLEM_PRESET_PROMPTS, QPU_SYSTEM_BY_ID } from '../engine/qpuCatalogAndPricing';
import { getVendorBrandMeta, QpuVendorLogo } from './QpuVendorBrand';
import type {
  JepaMeshRecommendation,
  JepaRefinementMode,
  QpuCatalogSystem,
  QpuHardwareAvailability,
  QpuHardwareModality,
} from '../types/workbench';
import type { JepaAssistantTurn } from './QuantumHardwareView';

export type CatalogSortMode =
  | 'jepa_predicted'
  | 'circuit_value'
  | 'fidelity'
  | 'qubits'
  | 'price_low'
  | 'upcoming_first';

export type CatalogAvailabilityFilter = 'all' | QpuHardwareAvailability;
export type CatalogModalityFilter = 'all' | QpuHardwareModality;
export type CatalogErrorBandFilter = 'all' | 'ultra_low' | 'sub_half';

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

export interface QuantumCatalogCommandBarProps {
  catalogSearch: string;
  onChangeCatalogSearch: (q: string) => void;
  sortMode: CatalogSortMode;
  onChangeSortMode: (mode: CatalogSortMode) => void;
  sortOptions: ReadonlyArray<{ key: CatalogSortMode; label: string }>;
  problemInput: string;
  activeOptimizedMode: JepaRefinementMode;
  includeUpcomingInJepa: boolean;
  allowRoadmapQpus: boolean;
  jepaLoading: boolean;
  jepaRecommendation: JepaMeshRecommendation;
  assistantHistory: JepaAssistantTurn[];
  selectedIds: string[];
  matchedPresetName: string;
  onRunSearch: (
    customPrompt?: string,
    refinementOverride?: JepaRefinementMode,
    includeUpcomingOverride?: boolean,
  ) => Promise<void>;
  onToggleUpcoming: () => void;
  onToggleSystem: (sys: QpuCatalogSystem) => void;
  onApplyHistoryTurn: (turn: JepaAssistantTurn) => void;
  onScoreCircuit?: () => void;
  onAskChat: () => void;
  modalityFilter: CatalogModalityFilter;
  onChangeModalityFilter: (m: CatalogModalityFilter) => void;
  modalityBaseCounts: Record<CatalogModalityFilter, number>;
  vendorFilter: string;
  onChangeVendorFilter: (v: string) => void;
  vendorFacets: Array<{ vendorName: string; count: number }>;
  totalCatalogCount: number;
  availabilityFilter: CatalogAvailabilityFilter;
  onChangeAvailabilityFilter: (a: CatalogAvailabilityFilter) => void;
  errorBandFilter: CatalogErrorBandFilter;
  onToggleErrorBand: () => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  jepaNextLabel: string;
  jepaNextDetail: string;
  mpcPlanning: boolean;
  mpcActionLabel?: string;
  onRunMpcPlan: () => void;
  onApplyPredictedAction: () => void;
}

/**
 * Unified Smart Search, Compact Sort Dropdown & Auto-Apply 1-Row Workload Matchmaker Bar.
 * Consolidates search, sort, JEPA matchmaker, presets, hardware filters, and predictive action
 * into a single calm glassmorphic command panel without dropping any capability.
 */
export const WorkloadMatchmakerDrawer: React.FC<QuantumCatalogCommandBarProps> = ({
  catalogSearch,
  onChangeCatalogSearch,
  sortMode,
  onChangeSortMode,
  sortOptions,
  problemInput,
  activeOptimizedMode,
  includeUpcomingInJepa,
  allowRoadmapQpus,
  jepaLoading,
  jepaRecommendation,
  assistantHistory,
  selectedIds,
  matchedPresetName,
  onRunSearch,
  onToggleUpcoming,
  onToggleSystem,
  onApplyHistoryTurn,
  onScoreCircuit,
  onAskChat,
  modalityFilter,
  onChangeModalityFilter,
  modalityBaseCounts,
  vendorFilter,
  onChangeVendorFilter,
  vendorFacets,
  totalCatalogCount,
  availabilityFilter,
  onChangeAvailabilityFilter,
  errorBandFilter,
  onToggleErrorBand,
  hasActiveFilters,
  onResetFilters,
  jepaNextLabel,
  jepaNextDetail,
  mpcPlanning,
  mpcActionLabel,
  onRunMpcPlan,
  onApplyPredictedAction,
}) => {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [detailDrawer, setDetailDrawer] = useState<'none' | 'why' | 'picks' | 'history'>('none');

  const toggleDetail = (panel: 'why' | 'picks' | 'history') => {
    setDetailDrawer((prev) => (prev === panel ? 'none' : panel));
  };

  const activeFilterCount =
    (modalityFilter !== 'all' ? 1 : 0) +
    (vendorFilter !== 'all' ? 1 : 0) +
    (availabilityFilter !== 'all' ? 1 : 0) +
    (errorBandFilter !== 'all' ? 1 : 0);

  const handleSmartSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const typed = catalogSearch.trim();
    const promptToMatch = typed.length > 0 ? typed : problemInput;
    if (typed.length > 0) {
      onChangeCatalogSearch('');
    }
    void onRunSearch(promptToMatch, activeOptimizedMode);
  };

  return (
    <section
      aria-label="Quantum catalog search, sort, and workload matchmaker"
      className="rounded-2xl border border-white/[0.085] bg-gradient-to-br from-[#171B25]/92 via-[#12151E]/95 to-[#0E1017]/96 p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_16px_38px_-24px_rgba(0,0,0,0.85)] backdrop-blur-xl"
    >
      <div className="space-y-2.5">
        {/* Row 1: Single Smart Search + Match Bar + Compact Sort Dropdown + Filter Toggle */}
        <form onSubmit={handleSmartSubmit} className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#787F92]" />
            <input
              type="text"
              value={catalogSearch}
              onChange={(e) => onChangeCatalogSearch(e.target.value)}
              placeholder="Filter QPU, vendor, gate set — or describe workload & Match…"
              aria-label="Search QPUs or enter workload prompt"
              className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] pl-8.5 pr-8 text-xs text-white placeholder:text-[#666D7E] transition-colors focus:border-[#ff4d00]/60 focus:outline-none"
            />
            {catalogSearch.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeCatalogSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#787F92] transition-colors hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={jepaLoading}
            title="Match workload prompt to top quantum processors with JEPA"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-3.5 text-xs font-semibold text-white whitespace-nowrap shadow-[0_6px_18px_-8px_rgba(255,77,0,0.7)] transition-colors hover:bg-[#ff621f] disabled:opacity-60"
          >
            {jepaLoading ? (
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{jepaLoading ? 'Matching…' : 'Match'}</span>
          </button>

          {/* Compact Sort Dropdown */}
          <div className="relative shrink-0">
            <select
              aria-label="Sort quantum computers"
              value={sortMode}
              onChange={(e) => onChangeSortMode(e.target.value as CatalogSortMode)}
              className="h-9 appearance-none rounded-lg border border-white/[0.1] bg-[#090B11] pl-3 pr-7 text-xs font-medium text-[#E4E6EE] transition-colors hover:border-white/25 focus:border-[#ff4d00]/60 focus:outline-none"
            >
              {sortOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  Sort: {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#787F92]" />
          </div>

          <button
            type="button"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((v) => !v)}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
              filtersOpen || activeFilterCount > 0
                ? 'border-white/25 bg-white/[0.08] text-white'
                : 'border-white/[0.1] bg-[#090B11] text-[#9BA1B0] hover:border-white/25 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#8B91A2]" />
            <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
          </button>
        </form>

        {/* Row 2: Compact 1-Row Matchmaker Controls (Workload Starters + Auto-Apply Priority Pills + 2027 Fleet) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
          <div className="no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto">
            {COMPACT_STARTERS.map((item) => {
              const active = jepaRecommendation.matchedDomain === item.preset.domain;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={jepaLoading}
                  onClick={() => {
                    onChangeCatalogSearch('');
                    void onRunSearch(item.preset.prompt, activeOptimizedMode);
                  }}
                  className={`h-7 shrink-0 rounded-md border px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'border-white/25 bg-white/[0.11] text-white'
                      : 'border-white/[0.07] bg-[#090B11] text-[#8E95A6] hover:border-white/20 hover:text-white'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div
              role="group"
              aria-label="Optimization priority"
              className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#090B11] p-0.5"
            >
              {OPTIMIZE_MODES.map((opt) => {
                const active = activeOptimizedMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    disabled={jepaLoading}
                    aria-pressed={active}
                    onClick={() => {
                      onChangeCatalogSearch('');
                      void onRunSearch(problemInput, opt.mode);
                    }}
                    className={`h-6 shrink-0 rounded px-2 text-[11px] font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-white/[0.14] font-semibold text-white'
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
              onClick={onToggleUpcoming}
              aria-pressed={includeUpcomingInJepa}
              className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium whitespace-nowrap transition-colors ${
                includeUpcomingInJepa && allowRoadmapQpus
                  ? 'border-cyan-400/45 bg-cyan-500/12 text-cyan-200'
                  : 'border-white/[0.08] bg-[#090B11] text-[#9BA1B0] hover:border-white/25 hover:text-white'
              }`}
            >
              {!allowRoadmapQpus && <Lock className="h-3 w-3 shrink-0 text-[#9BA1B0]" />}
              <span>{allowRoadmapQpus ? '2027 Fleet' : '2027 (Pro)'}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Hardware Filter Strip (Modality, Vendor, Availability, 2Q Error Cap) */}
        <div
          className={`wb-guide-collapse ${filtersOpen ? 'wb-guide-collapse--open' : ''}`}
          aria-hidden={!filtersOpen}
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
              <div
                role="tablist"
                aria-label="Filter hardware systems by modality"
                className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto"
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
                      onClick={() => onChangeModalityFilter(tab.key)}
                      onKeyDown={(e) => {
                        let nextIdx: number | null = null;
                        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
                        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
                        else if (e.key === 'Home') nextIdx = 0;
                        else if (e.key === 'End') nextIdx = tabs.length - 1;
                        if (nextIdx === null) return;
                        e.preventDefault();
                        onChangeModalityFilter(tabs[nextIdx].key);
                        const tabEls = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                        tabEls?.[nextIdx]?.focus();
                      }}
                      className={`relative inline-flex h-8 shrink-0 items-center gap-1.5 px-2.5 text-xs font-medium whitespace-nowrap tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#ff4d00]/70 ${
                        active ? 'font-semibold text-white' : 'text-[#8E95A6] hover:text-white'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span className={`font-mono text-[10.5px] ${active ? 'text-[#ff6e30]' : 'text-[#666D7E]'}`}>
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

              <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                <div className="relative">
                  <select
                    aria-label="Filter by hardware vendor"
                    value={vendorFilter}
                    onChange={(e) => onChangeVendorFilter(e.target.value)}
                    className="h-7 appearance-none rounded-md border border-white/[0.09] bg-[#090B11] pl-2.5 pr-6 text-[11px] font-medium text-[#D6DAE6] focus:border-[#ff4d00]/60 focus:outline-none"
                  >
                    <option value="all">All Vendors ({totalCatalogCount})</option>
                    {vendorFacets.map((f) => (
                      <option key={f.vendorName} value={f.vendorName}>
                        {f.vendorName} ({f.count})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[#787F92]" />
                </div>

                <div
                  role="group"
                  aria-label="Hardware availability filter"
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-white/[0.08] bg-[#090B11] p-0.5"
                >
                  {(
                    [
                      { key: 'all', label: 'All' },
                      { key: 'available_now', label: 'Live' },
                      { key: 'upcoming', label: '2027' },
                    ] as const
                  ).map((item) => {
                    const active = availabilityFilter === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => onChangeAvailabilityFilter(item.key)}
                        className={`h-6 shrink-0 rounded px-2 text-[11px] font-medium whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-white/[0.14] font-semibold text-white'
                            : 'text-[#8E95A6] hover:text-white'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  aria-pressed={errorBandFilter === 'ultra_low'}
                  onClick={onToggleErrorBand}
                  className={`inline-flex h-7 shrink-0 items-center rounded-md border px-2 font-mono text-[11px] font-medium whitespace-nowrap transition-colors ${
                    errorBandFilter === 'ultra_low'
                      ? 'border-emerald-400/55 bg-emerald-500/14 text-emerald-200'
                      : 'border-white/[0.08] bg-[#090B11] text-[#8E95A6] hover:border-white/25 hover:text-white'
                  }`}
                >
                  &le;0.2% 2Q
                </button>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={onResetFilters}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-white/[0.09] bg-[#090B11] px-2 text-[11px] font-medium text-[#A8AEBC] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Row 3: Contextual Match Summary + Secondary Actions + Calm JEPA Next Action */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-[11px]">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-medium text-white">
              {jepaRecommendation.problemCategoryLabel}
            </span>
            <span className="text-white/20" aria-hidden="true">·</span>
            <span className="font-mono text-[10.5px] tabular-nums text-[#8E95A6]">
              {jepaRecommendation.estimatedQubitsNeeded}Q+ · &le;{jepaRecommendation.maxTwoQubitErrorPct.toFixed(2)}% · ${jepaRecommendation.estimatedGrossUsdPerRun.toFixed(2)}/run
            </span>
            <span className="hidden text-white/20 md:inline" aria-hidden="true">·</span>
            <span className="hidden min-w-0 truncate text-[#9BA1B0] md:inline">
              Next: <strong className="font-medium text-[#DCE2EE]">{jepaNextLabel}</strong>
              {jepaNextDetail ? ` · ${jepaNextDetail}` : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => toggleDetail('picks')}
              aria-expanded={detailDrawer === 'picks'}
              className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] whitespace-nowrap transition-colors ${
                detailDrawer === 'picks'
                  ? 'border-white/25 bg-white/[0.1] text-white'
                  : 'border-white/[0.08] bg-[#090B11] text-[#A2A8B8] hover:border-white/25 hover:text-white'
              }`}
            >
              <span>Picks ({Math.min(3, jepaRecommendation.systemRoles.length)})</span>
              {detailDrawer === 'picks' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </button>

            <button
              type="button"
              onClick={() => toggleDetail('why')}
              aria-expanded={detailDrawer === 'why'}
              className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] whitespace-nowrap transition-colors ${
                detailDrawer === 'why'
                  ? 'border-white/25 bg-white/[0.1] text-white'
                  : 'border-white/[0.08] bg-[#090B11] text-[#A2A8B8] hover:border-white/25 hover:text-white'
              }`}
            >
              <Info className="h-3 w-3 text-cyan-300" />
              <span>Why</span>
            </button>

            {assistantHistory.length > 1 && (
              <button
                type="button"
                onClick={() => toggleDetail('history')}
                aria-expanded={detailDrawer === 'history'}
                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] whitespace-nowrap transition-colors ${
                  detailDrawer === 'history'
                    ? 'border-white/25 bg-white/[0.1] text-white'
                    : 'border-white/[0.08] bg-[#090B11] text-[#A2A8B8] hover:border-white/25 hover:text-white'
                }`}
              >
                <History className="h-3 w-3" />
                <span>{assistantHistory.length}</span>
              </button>
            )}

            {onScoreCircuit && (
              <button
                type="button"
                onClick={onScoreCircuit}
                className="inline-flex h-7 items-center rounded-md border border-white/[0.08] bg-[#090B11] px-2 text-[11px] text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
              >
                Score Circuit
              </button>
            )}

            <button
              type="button"
              onClick={onAskChat}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-[#090B11] px-2 text-[11px] text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
            >
              <MessageSquare className="h-3 w-3 text-cyan-300" />
              <span>Chat</span>
            </button>

            <button
              type="button"
              disabled={mpcPlanning}
              onClick={onRunMpcPlan}
              title="Run 8x8 Q15 JEPA MPC planner against live fleet & spread"
              className="inline-flex h-7 items-center rounded-md border border-white/[0.08] bg-[#090B11] px-2 font-mono text-[10.5px] text-[#B8C0D0] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white disabled:opacity-60"
            >
              {mpcPlanning ? 'Planning…' : mpcActionLabel ?? 'MPC Plan'}
            </button>

            <button
              type="button"
              onClick={onApplyPredictedAction}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#ff4d00]/50 bg-[#ff4d00]/14 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#ff4d00]/24"
            >
              <span>Apply</span>
              <ArrowRight className="h-3 w-3 shrink-0 text-[#ff7a3d]" />
            </button>
          </div>
        </div>

        {/* Progressive Secondary Disclosures (Picks / Why / History) */}
        {detailDrawer === 'picks' && (
          <div className="grid grid-cols-1 gap-2 border-t border-white/[0.06] pt-2 sm:grid-cols-3">
            {jepaRecommendation.systemRoles.slice(0, 3).map((roleInfo) => {
              const sys = QPU_SYSTEM_BY_ID[roleInfo.systemId];
              if (!sys) return null;
              const brand = getVendorBrandMeta(sys);
              const locked = sys.availability === 'upcoming' && !allowRoadmapQpus;
              const isSelected = selectedIds.includes(sys.id);
              return (
                <button
                  key={sys.id}
                  type="button"
                  onClick={() => onToggleSystem(sys)}
                  aria-pressed={isSelected}
                  className={`flex h-[54px] items-center justify-between gap-2 rounded-lg border px-2.5 text-left transition-colors ${
                    isSelected
                      ? 'border-[#ff4d00]/55 bg-[#ff4d00]/10'
                      : 'border-white/[0.08] bg-[#090B11] hover:border-white/25'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <QpuVendorLogo system={sys} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="truncate text-xs font-semibold text-white">{sys.name}</span>
                        {isSelected && <Check className="h-3 w-3 shrink-0 text-[#ff6e30]" />}
                      </div>
                      <div className="truncate font-mono text-[10px] text-[#8B91A2] tabular-nums">
                        <span className={brand.textColorClass}>{brand.companyName}</span> · {sys.twoQubitErrorPct}% · {roleInfo.shotSharePct}%
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <div className="text-[11px] font-semibold text-emerald-300">
                      {locked ? 'Pro+' : `${roleInfo.fitScore}%`}
                    </div>
                    <div className="text-[9.5px] text-[#787F92]">
                      {isSelected ? 'Active' : locked ? 'Locked' : 'Add'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {detailDrawer === 'why' && (
          <div className="space-y-1 border-t border-white/[0.06] pt-2 text-[11.5px] leading-relaxed text-[#B6BCCB]">
            <div className="font-semibold text-white">{jepaRecommendation.headline}</div>
            <p>{jepaRecommendation.reasoning}</p>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[10px] text-[#8B91A2]">
              <span>Ansatz: <strong className="text-white">{jepaRecommendation.recommendedAnsatz}</strong></span>
              <span>·</span>
              <span>Topology: <strong className="text-cyan-300">{jepaRecommendation.connectivityRequirement}</strong></span>
              <span>·</span>
              <span>Preset: <strong className="text-white">{matchedPresetName}</strong></span>
            </div>
          </div>
        )}

        {detailDrawer === 'history' && assistantHistory.length > 1 && (
          <div className="grid grid-cols-1 gap-2 border-t border-white/[0.06] pt-2 md:grid-cols-3">
            {assistantHistory.slice(0, 3).map((turn) => (
              <button
                key={turn.id}
                type="button"
                onClick={() => onApplyHistoryTurn(turn)}
                className="rounded-lg border border-white/[0.07] bg-[#090B11] px-2.5 py-1.5 text-left transition-colors hover:border-white/25"
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-cyan-300 tabular-nums">
                  <span className="truncate">{turn.recommendation.problemCategoryLabel}</span>
                  <span>${turn.recommendation.estimatedGrossUsdPerRun.toFixed(2)}</span>
                </div>
                <div className="mt-0.5 truncate text-[11.5px] text-[#E4E6EC]">{turn.prompt}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
