import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Info,
  Lock,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { PROBLEM_PRESET_PROMPTS, QPU_SYSTEM_BY_ID } from '../engine/qpuCatalogAndPricing';
import { getVendorBrandMeta, QpuVendorLogo } from './QpuVendorBrand';
import type {
  JepaMeshRecommendation,
  JepaRefinementMode,
  QpuCatalogSystem,
} from '../types/workbench';
import type { JepaAssistantTurn } from './QuantumHardwareView';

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

export interface WorkloadMatchmakerDrawerProps {
  open: boolean;
  problemInput: string;
  onChangeProblemInput: (query: string) => void;
  activeOptimizedMode: JepaRefinementMode;
  includeUpcomingInJepa: boolean;
  allowRoadmapQpus: boolean;
  maxMeshQpus: number;
  jepaLoading: boolean;
  jepaRecommendation: JepaMeshRecommendation;
  assistantHistory: JepaAssistantTurn[];
  selectedIds: string[];
  matchedPresetName: string;
  matchedPresetId: string;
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
}

/**
 * Compact, refactored Workload Matchmaker drawer revealed from the catalog toolbar.
 * Matches WorkBenchQ's refined dark-glass Quantum Compute UI with restrained accents.
 */
export const WorkloadMatchmakerDrawer: React.FC<WorkloadMatchmakerDrawerProps> = ({
  open,
  problemInput,
  onChangeProblemInput,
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
}) => {
  const [rationaleOpen, setRationaleOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  return (
    <div
      className={`wb-guide-collapse ${open ? 'wb-guide-collapse--open' : ''}`}
      aria-hidden={!open}
    >
      <div>
        <section
          aria-label="Workload Hardware Matchmaker"
          className="mt-2.5 space-y-3 rounded-xl border border-white/[0.1] bg-gradient-to-br from-[#161924]/95 via-[#11141C]/95 to-[#0D1017]/95 p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
        >
          {/* Row 1: Prompt Search + Priority Segmented Control + 2027 Fleet */}
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void onRunSearch();
              }}
              className="flex min-w-0 flex-1 items-center gap-2"
            >
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#787F92]" />
                <input
                  type="text"
                  value={problemInput}
                  onChange={(e) => onChangeProblemInput(e.target.value)}
                  placeholder="Describe chemistry, QAOA, alloy, or QEC workload…"
                  className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#090B11] pl-8 pr-8 text-xs text-white placeholder:text-[#666D7E] focus:border-white/30 focus:outline-none"
                />
                {problemInput.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onChangeProblemInput('')}
                    aria-label="Clear workload prompt"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#787F92] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={jepaLoading}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-3.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#ff621f] disabled:opacity-60"
              >
                {jepaLoading ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>{jepaLoading ? 'Matching…' : 'Match'}</span>
              </button>
            </form>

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
                      onClick={() => void onRunSearch(problemInput, opt.mode)}
                      className={`h-7 shrink-0 rounded-md px-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-white/[0.14] text-white font-semibold'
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
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                  includeUpcomingInJepa && allowRoadmapQpus
                    ? 'border-cyan-400/45 bg-cyan-500/12 text-cyan-200'
                    : 'border-white/[0.09] bg-[#090B11] text-[#9BA1B0] hover:border-white/25 hover:text-white'
                }`}
              >
                {!allowRoadmapQpus && <Lock className="h-3 w-3 shrink-0 text-[#9BA1B0]" />}
                <span>{allowRoadmapQpus ? '2027 Fleet' : '2027 (Pro)'}</span>
              </button>
            </div>
          </div>

          {/* Row 2: Quick Workload Presets + Matched Summary Controls */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
            <div className="no-scrollbar flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto">
              {COMPACT_STARTERS.map((item) => {
                const active = jepaRecommendation.matchedDomain === item.preset.domain;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void onRunSearch(item.preset.prompt, activeOptimizedMode)}
                    className={`min-h-[32px] sm:min-h-0 h-7 shrink-0 rounded-md border px-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'border-white/30 bg-white/[0.1] text-white'
                        : 'border-white/[0.07] bg-[#090B11] text-[#8E95A6] hover:border-white/20 hover:text-white'
                    }`}
                  >
                    {item.shortLabel}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRationaleOpen((v) => !v)}
                aria-expanded={rationaleOpen}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-[#090B11] px-2 text-[11px] text-[#A2A8B8] hover:border-white/20 hover:text-white"
              >
                <Info className="h-3 w-3 text-cyan-300" />
                <span>Why</span>
                {rationaleOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>

              {assistantHistory.length > 1 && (
                <button
                  type="button"
                  onClick={() => setHistoryOpen((v) => !v)}
                  aria-expanded={historyOpen}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-[#090B11] px-2 text-[11px] text-[#A2A8B8] hover:border-white/20 hover:text-white"
                >
                  <History className="h-3 w-3" />
                  <span>{assistantHistory.length}</span>
                </button>
              )}

              {onScoreCircuit && (
                <button
                  type="button"
                  onClick={onScoreCircuit}
                  className="inline-flex h-7 items-center rounded-md border border-white/[0.08] bg-[#090B11] px-2 text-[11px] text-[#D6DAE6] hover:border-white/25 hover:text-white"
                >
                  Score Circuit
                </button>
              )}

              <button
                type="button"
                onClick={onAskChat}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-[#090B11] px-2 text-[11px] text-[#D6DAE6] hover:border-white/25 hover:text-white"
              >
                <MessageSquare className="h-3 w-3 text-cyan-300" />
                <span>Chat</span>
              </button>
            </div>
          </div>

          {/* Matched Result Header & 3-Card Strip */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0 truncate text-xs font-semibold text-white">
                {jepaRecommendation.headline}
              </div>
              <div className="shrink-0 font-mono text-[10.5px] text-[#8E95A6] tabular-nums">
                <span className="text-cyan-300">{jepaRecommendation.problemCategoryLabel}</span>
                {' · '}
                {jepaRecommendation.estimatedQubitsNeeded}Q+ · ≤
                {jepaRecommendation.maxTwoQubitErrorPct.toFixed(2)}% 2Q · est. $
                {jepaRecommendation.estimatedGrossUsdPerRun.toFixed(2)}/run
              </div>
            </div>

            {rationaleOpen && (
              <div className="space-y-1 rounded-lg border border-white/[0.06] bg-[#090B11] px-3 py-2 text-[11.5px] leading-relaxed text-[#B6BCCB]">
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

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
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
                    className={`flex h-[56px] items-center justify-between gap-2 rounded-lg border px-2.5 text-left transition-colors ${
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

            {historyOpen && assistantHistory.length > 1 && (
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
      </div>
    </div>
  );
};
