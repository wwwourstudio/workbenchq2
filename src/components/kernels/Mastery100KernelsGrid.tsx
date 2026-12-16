import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Cpu,
  Crosshair,
  Flame,
  MessageSquare,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { MobileBottomSheet } from '../mobile/MobilePrimitives';
import {
  QUANTUM_MASTERY_CAPABILITIES,
  QUANTUM_MASTERY_DOMAINS,
  QUANTUM_MASTERY_DOMAIN_MAP,
  RESEARCH_LONG_HORIZON_TARGETS,
  buildCapabilityQasm,
  type QuantumMasteryCapability,
  type QuantumMasteryDomainId,
  type QuantumMasteryEra,
  type QuantumMasteryRoadmapStatus,
} from '../../engine/quantumMasteryCatalog';
import { totalPledgedCents, type PublicKernel } from '../../engine/kernelsOfTruth.ts';
import { matchCapabilityToKernel } from '../../engine/armyMissionSources.ts';
import { formatUsdShort } from '../../engine/paymentsCore.ts';
import type { MasteryLaunchTarget } from '../MasteryCatalogStage';

export interface MasteryBountyDraft {
  title: string;
  statement: string;
  tags: string;
  eps: string;
  m: string;
}

export interface Mastery100KernelsGridProps {
  kernels: PublicKernel[];
  onOfferBounty: (draft: MasteryBountyDraft) => void;
  onHuntKernel: (kernel: PublicKernel) => void;
  onPickKernel: (kernelId: string) => void;
  onLaunchCapability?: (cap: QuantumMasteryCapability, target: MasteryLaunchTarget) => void;
}

type MasteryStatus = 'solved' | 'active_bounty' | 'needs_solution';
type StatusFilter = 'all' | MasteryStatus;

interface CapabilityMatch {
  cap: QuantumMasteryCapability;
  status: MasteryStatus;
  matchedKernel: PublicKernel | null;
  bountyCents: number;
}

export const Mastery100KernelsGrid: React.FC<Mastery100KernelsGridProps> = ({
  kernels,
  onOfferBounty,
  onHuntKernel,
  onPickKernel,
  onLaunchCapability,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roadmapFilter, setRoadmapFilter] = useState<QuantumMasteryRoadmapStatus | 'all'>('active_roadmap');
  const [eraFilter, setEraFilter] = useState<'all' | QuantumMasteryEra>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [domainFilter, setDomainFilter] = useState<'all' | QuantumMasteryDomainId>('all');
  const [inspectCap, setInspectCap] = useState<CapabilityMatch | null>(null);
  const [copiedQasm, setCopiedQasm] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const activeMobileFilterCount =
    (eraFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (domainFilter !== 'all' ? 1 : 0);

  // Close modal on Escape
  useEffect(() => {
    if (!inspectCap) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectCap(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspectCap]);

  // Match all 100 capabilities against live kernels
  const enriched = useMemo<CapabilityMatch[]>(() => {
    return QUANTUM_MASTERY_CAPABILITIES.map((cap) => {
      const matched = matchCapabilityToKernel(cap, kernels);
      if (matched && matched.status === 'solved') {
        return {
          cap,
          status: 'solved',
          matchedKernel: matched,
          bountyCents: totalPledgedCents(matched),
        };
      }
      if (matched) {
        return {
          cap,
          status: 'active_bounty',
          matchedKernel: matched,
          bountyCents: totalPledgedCents(matched),
        };
      }
      return {
        cap,
        status: 'needs_solution',
        matchedKernel: null,
        bountyCents: 0,
      };
    });
  }, [kernels]);

  // Aggregate totals across all 100 capabilities
  const totals = useMemo(() => {
    let solved = 0;
    let activeBounty = 0;
    let needsSolution = 0;
    for (const item of enriched) {
      if (item.status === 'solved') solved += 1;
      else if (item.status === 'active_bounty') activeBounty += 1;
      else needsSolution += 1;
    }
    return { solved, activeBounty, needsSolution };
  }, [enriched]);

  // Per-category stats (respecting search & era)
  const categoryStats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const map = new Map<
      QuantumMasteryDomainId,
      { total: number; matched: number; solved: number; activeBounty: number }
    >();
    for (const d of QUANTUM_MASTERY_DOMAINS) {
      map.set(d.id, { total: 0, matched: 0, solved: 0, activeBounty: 0 });
    }
    for (const item of enriched) {
      const entry = map.get(item.cap.domainId);
      if (!entry) continue;
      entry.total += 1;
      if (item.status === 'solved') entry.solved += 1;
      if (item.status === 'active_bounty') entry.activeBounty += 1;

      if (eraFilter !== 'all' && item.cap.era !== eraFilter) continue;
      if (statusFilter !== 'all' && item.status !== statusFilter) continue;
      if (q) {
        const dom = QUANTUM_MASTERY_DOMAIN_MAP[item.cap.domainId];
        const hay = [
          `#${item.cap.number}`,
          item.cap.title,
          item.cap.summary,
          item.cap.algorithm,
          item.cap.formulation,
          item.cap.hardwareLabel,
          dom.label,
          dom.shortLabel,
          ...item.cap.keywords,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) continue;
      }
      entry.matched += 1;
    }
    return map;
  }, [enriched, searchQuery, eraFilter, statusFilter]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enriched.filter((item) => {
      if (roadmapFilter !== 'all' && item.cap.roadmapStatus !== roadmapFilter) return false;
      if (eraFilter !== 'all' && item.cap.era !== eraFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (domainFilter !== 'all' && item.cap.domainId !== domainFilter) return false;
      if (!q) return true;
      const dom = QUANTUM_MASTERY_DOMAIN_MAP[item.cap.domainId];
      const hay = [
        `#${item.cap.number}`,
        item.cap.id,
        item.cap.title,
        item.cap.summary,
        item.cap.algorithm,
        item.cap.formulation,
        item.cap.hardwareLabel,
        dom.label,
        dom.shortLabel,
        ...item.cap.keywords,
        item.matchedKernel?.title ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [enriched, searchQuery, roadmapFilter, eraFilter, statusFilter, domainFilter]);

  const buildDraftFor = (cap: QuantumMasteryCapability): MasteryBountyDraft => {
    const dom = QUANTUM_MASTERY_DOMAIN_MAP[cap.domainId];
    return {
      title: `#${String(cap.number).padStart(2, '0')} ${cap.title}`,
      statement: `${cap.summary} Formulation: ${cap.formulation}. Target ${cap.algorithm} on ${cap.hardwareLabel} (${cap.defaultQubits}Q, ${cap.resourceScaling}).`,
      tags: `mastery-${cap.number}, ${dom.shortLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}, ${cap.qasmArchetype.replace(/_/g, '-')}`,
      eps: String(Math.max(4, Math.min(256, cap.epsQ15))),
      m: String(Math.max(64, Math.min(2048, cap.maxDeltaQ15))),
    };
  };

  const inspectQasm = useMemo(
    () => (inspectCap ? buildCapabilityQasm(inspectCap.cap) : ''),
    [inspectCap],
  );

  const handleCopyQasm = () => {
    if (!inspectQasm) return;
    navigator.clipboard?.writeText(inspectQasm).catch(() => {});
    setCopiedQasm(true);
    window.setTimeout(() => setCopiedQasm(false), 1500);
  };

  return (
    <section aria-label="Mastery 100 frontier targets and bounties" className="space-y-3 sm:space-y-4">
      {/* Section Header + Search + Status / Era Controls */}
      <div className="rounded-xl border border-white/[0.08] bg-[#14161D] p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-[#ff6e30]" />
              <h2 className="font-display text-[15px] font-semibold tracking-tight text-white sm:text-[17px]">
                Mastery 100 Frontier Grid
              </h2>
              <span className="font-mono text-[11px] tabular-nums text-[#8E94A4]">
                {filtered.length}/100 · {totals.solved} solved · {totals.activeBounty} bounties
              </span>
            </div>
            <p className="mt-0.5 hidden sm:block text-[12px] text-[#8E94A4]">
              Benchmark coverage across 10 quantum domains — track solved kernels, hunt live bounties, or sponsor open targets.
            </p>
          </div>

          {/* Desktop Roadmap / Era Switch */}
          <div className="hidden md:flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Roadmap vs Research scope"
              className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5 text-[11px]"
            >
              {(
                [
                  { id: 'active_roadmap', label: 'Active Roadmap' },
                  { id: 'research_horizon', label: 'Research Only' },
                  { id: 'all', label: 'All 100' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={roadmapFilter === opt.id}
                  onClick={() => {
                    setRoadmapFilter(opt.id);
                    if (opt.id === 'active_roadmap' && eraFilter === 'ftqc_2050') setEraFilter('all');
                  }}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                    roadmapFilter === opt.id
                      ? 'bg-[#1F232E] text-white'
                      : 'text-[#8E94A4] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div
              role="tablist"
              aria-label="Mastery era filter"
              className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5 text-[11px]"
            >
              {(
                [
                  { id: 'all', label: 'All Eras' },
                  { id: 'near_term_hybrid', label: 'Near-Term' },
                  { id: 'ftqc_2050', label: '2050 FTQC' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={eraFilter === opt.id}
                  onClick={() => {
                    setEraFilter(opt.id);
                    if (opt.id === 'ftqc_2050') {
                      setRoadmapFilter('research_horizon');
                      setDomainFilter('ftqc_2050_horizon');
                    } else if (opt.id === 'near_term_hybrid' && domainFilter === 'ftqc_2050_horizon') {
                      setDomainFilter('all');
                    }
                  }}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                    eraFilter === opt.id
                      ? 'bg-[#1F232E] text-white'
                      : 'text-[#8E94A4] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Search Input + Mobile Filters Trigger / Desktop Status Bar */}
        <div className="mt-2.5 flex items-center gap-2 sm:mt-3 sm:flex-wrap">
          <div className="relative min-w-0 flex-1 sm:min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8E94A4]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search 100 targets — VQE, Shor, QAOA…"
              aria-label="Search Mastery 100 categories and capabilities"
              className="h-10 sm:h-9 w-full rounded-lg border border-white/[0.09] bg-[#0D0F14] pl-9 pr-8 text-xs text-white placeholder-[#6B7080] focus:border-[#ff4d00]/65 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7E8494] hover:text-white"
                aria-label="Clear Mastery search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Mobile Filters Bottom Sheet Trigger */}
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className={`md:hidden inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
              activeMobileFilterCount > 0
                ? 'border-[#ff4d00]/45 bg-[#1F232E] text-white'
                : 'border-white/[0.09] bg-[#0D0F14] text-[#D4D6DF]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#ff6e30]" />
            <span>Filter{activeMobileFilterCount > 0 ? ` (${activeMobileFilterCount})` : ''}</span>
          </button>

          {/* Desktop Status Filter Bar */}
          <div
            role="radiogroup"
            aria-label="Filter by kernel status"
            className="hidden md:inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5 text-[11px]"
          >
            {(
              [
                { id: 'all', label: `All (${enriched.length})` },
                { id: 'solved', label: `Solved (${totals.solved})` },
                { id: 'active_bounty', label: `Bounties (${totals.activeBounty})` },
                { id: 'needs_solution', label: `Needs Solution (${totals.needsSolution})` },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={statusFilter === s.id}
                onClick={() => setStatusFilter(s.id)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                  statusFilter === s.id
                    ? 'bg-[#1F232E] text-white'
                    : 'text-[#8E94A4] hover:text-white'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Mobile Filters Slide-Up Sheet */}
      <MobileBottomSheet
        open={mobileFiltersOpen}
        onClose={() => setMobileFiltersOpen(false)}
        title="Filter Mastery 100"
        subtitle={`${filtered.length} of 100 targets matching`}
        footer={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEraFilter('all');
                setStatusFilter('all');
                setDomainFilter('all');
              }}
              className="min-h-[44px] flex-1 rounded-xl border border-white/[0.1] bg-[#181B24] text-xs font-medium text-[#D4D6DF]"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="min-h-[44px] flex-1 rounded-xl bg-[#ff4d00] text-xs font-semibold text-white"
            >
              Show {filtered.length} targets
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[#8E94A4]">Era Horizon</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'all', label: 'All 100' },
                  { id: 'near_term_hybrid', label: 'Near-Term' },
                  { id: 'ftqc_2050', label: '2050 FTQC' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setEraFilter(opt.id);
                    if (opt.id === 'ftqc_2050') setDomainFilter('ftqc_2050_horizon');
                    else if (opt.id === 'near_term_hybrid' && domainFilter === 'ftqc_2050_horizon') {
                      setDomainFilter('all');
                    }
                  }}
                  className={`min-h-[42px] rounded-xl border px-2 text-xs font-medium ${
                    eraFilter === opt.id
                      ? 'border-[#ff4d00]/60 bg-[#ff4d00] text-white'
                      : 'border-white/[0.08] bg-[#181B24] text-[#C8CDD9]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[#8E94A4]">Kernel Status</div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'all', label: `All (${enriched.length})` },
                  { id: 'solved', label: `Solved (${totals.solved})` },
                  { id: 'active_bounty', label: `Bounties (${totals.activeBounty})` },
                  { id: 'needs_solution', label: `Open (${totals.needsSolution})` },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStatusFilter(s.id)}
                  className={`min-h-[42px] rounded-xl border px-3 text-xs font-medium ${
                    statusFilter === s.id
                      ? 'border-[#ff4d00]/60 bg-[#ff4d00] text-white'
                      : 'border-white/[0.08] bg-[#181B24] text-[#C8CDD9]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </MobileBottomSheet>

      {/* 10 Searchable Category Cards (Horizontal snap strip on phones, grid on sm+) */}
      <div className="no-scrollbar flex snap-x gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-3 sm:gap-2.5 sm:overflow-visible sm:pb-0 lg:grid-cols-5">
        {QUANTUM_MASTERY_DOMAINS.map((dom) => {
          const stat = categoryStats.get(dom.id) ?? { total: 10, matched: 0, solved: 0, activeBounty: 0 };
          const active = domainFilter === dom.id;
          const progressPct = Math.round(((stat.solved + stat.activeBounty * 0.5) / Math.max(1, stat.total)) * 100);
          return (
            <button
              key={dom.id}
              type="button"
              onClick={() => setDomainFilter(active ? 'all' : dom.id)}
              aria-pressed={active}
              className={`group relative w-[156px] shrink-0 snap-start overflow-hidden rounded-xl border p-2.5 text-left transition-colors sm:w-auto sm:p-3 ${
                active
                  ? 'border-[#ff4d00]/55 bg-[#1B1E28]'
                  : 'border-white/[0.08] bg-[#14161D] hover:border-white/[0.16] hover:bg-[#171A23]'
              } ${stat.matched === 0 && searchQuery ? 'opacity-45' : ''}`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-3 top-0 h-[2px] rounded-b-full bg-[#ff4d00]"
                />
              )}
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums">
                <span className={active ? 'text-[#ff6e30]' : 'text-[#7E8494]'}>
                  {String(dom.index).padStart(2, '0')} · {dom.era === 'ftqc_2050' ? 'FTQC' : 'HYBRID'}
                </span>
                <span className="text-[#c8cdd8]">
                  {stat.matched}/{stat.total}
                </span>
              </div>
              <div className="mt-1 truncate font-display text-[12.5px] sm:text-[13px] font-semibold text-white">
                {dom.shortLabel}
              </div>
              <p className="mt-0.5 line-clamp-1 text-[10.5px] sm:text-[11px] text-[#8E94A4]">
                {dom.tagline}
              </p>
              <div className="mt-2 flex items-center justify-between font-mono text-[10px] tabular-nums text-[#8E94A4]">
                <span className={stat.solved > 0 ? 'text-emerald-400' : ''}>{stat.solved} solved</span>
                <span className={stat.activeBounty > 0 ? 'text-[#ff6e30]' : ''}>
                  {stat.activeBounty} {stat.activeBounty === 1 ? 'bounty' : 'bounties'}
                </span>
              </div>
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    stat.solved > 0 ? 'bg-emerald-400' : 'bg-[#ff4d00]'
                  }`}
                  style={{ width: `${Math.max(4, progressPct)}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Filter Breadcrumb */}
      {(domainFilter !== 'all' || searchQuery || statusFilter !== 'all' || eraFilter !== 'all') && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11.5px] text-[#9499A8]">
          <span>
            Showing <span className="font-mono font-semibold text-white">{filtered.length}</span> targets
            {domainFilter !== 'all' && (
              <>
                {' '}
                in <span className="text-[#ff6e30]">{QUANTUM_MASTERY_DOMAIN_MAP[domainFilter].label}</span>
              </>
            )}
            {searchQuery && (
              <>
                {' '}
                matching <span className="text-white">“{searchQuery}”</span>
              </>
            )}
          </span>
          <button
            type="button"
            onClick={() => {
              setDomainFilter('all');
              setSearchQuery('');
              setStatusFilter('all');
              setEraFilter('all');
            }}
            className="font-mono text-[11px] text-[#ff6e30] hover:text-white"
          >
            Reset all filters
          </button>
        </div>
      )}

      {/* 100 Capabilities Responsive Graphite Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#14161D] p-8 text-center">
          <p className="text-sm font-medium text-white">No Mastery 100 targets match your filters.</p>
          <p className="mt-1 text-xs text-[#8E94A4]">Try clearing your search or switching category/status filters.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {filtered.map((item) => {
            const { cap, status, matchedKernel, bountyCents } = item;
            const dom = QUANTUM_MASTERY_DOMAIN_MAP[cap.domainId];
            return (
              <article
                key={cap.id}
                className={`group flex flex-col justify-between rounded-xl border p-3 sm:p-3.5 transition-colors ${
                  status === 'solved'
                    ? 'border-emerald-400/25 bg-[#14181E] hover:border-emerald-400/40'
                    : status === 'active_bounty'
                      ? 'border-white/[0.12] bg-[#161923] hover:border-[#ff4d00]/45'
                      : 'border-white/[0.08] bg-[#14161D] hover:border-white/[0.16] hover:bg-[#171A23]'
                }`}
              >
                <div>
                  {/* Clean unboxed top metadata row */}
                  <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
                    <span className="truncate text-[#8E94A4]">
                      <span className="text-[#C8CDD8]">#{String(cap.number).padStart(2, '0')}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{dom.shortLabel}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{cap.defaultQubits}Q</span>
                    </span>
                    {status === 'solved' ? (
                      <span className="inline-flex shrink-0 items-center gap-1 font-sans text-[11px] font-medium text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Solved
                      </span>
                    ) : status === 'active_bounty' ? (
                      <span className="inline-flex shrink-0 items-center gap-1 font-sans text-[11px] font-medium text-[#ff6e30]">
                        <Flame className="h-3.5 w-3.5" />
                        {bountyCents > 0 ? `${formatUsdShort(bountyCents)} Bounty` : 'Active Bounty'}
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1 font-sans text-[11px] text-[#8E94A4]">
                        <Target className="h-3 w-3 text-[#7E8494]" />
                        Open target
                      </span>
                    )}
                  </div>

                  {/* Title + 2-line concise description */}
                  <h3 className="mt-1.5 font-display text-[13.5px] sm:text-[14px] font-semibold leading-snug text-white">
                    {cap.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-[#9499A8]">
                    {cap.summary}
                  </p>

                  {/* Clean unboxed technical parameters */}
                  <div className="mt-1.5 sm:mt-2 truncate font-mono text-[10.5px] tabular-nums text-[#7E8494]">
                    {cap.algorithm} · {cap.hardwareLabel} · ε≤{cap.epsQ15} · Δ≤{cap.maxDeltaQ15}
                  </div>
                </div>

                {/* Action Strip */}
                <div className="mt-2.5 sm:mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.07] pt-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {status === 'solved' && matchedKernel ? (
                      <button
                        type="button"
                        onClick={() => onPickKernel(matchedKernel.id)}
                        className="inline-flex h-8 sm:h-7 items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-500/10 px-2.5 text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 hover:text-white"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        View Proof
                      </button>
                    ) : status === 'active_bounty' && matchedKernel ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onHuntKernel(matchedKernel)}
                          className="inline-flex h-8 sm:h-7 items-center gap-1 rounded-md border border-[#ff4d00]/45 bg-[#1F232E] px-2.5 text-[11px] font-medium text-white transition-colors hover:bg-[#ff4d00]"
                        >
                          <Crosshair className="h-3 w-3 text-[#ff6e30]" />
                          Hunt Bounty
                        </button>
                        <button
                          type="button"
                          onClick={() => onPickKernel(matchedKernel.id)}
                          className="inline-flex h-8 sm:h-7 items-center rounded-md border border-white/[0.09] bg-[#0D0F14] px-2 text-[11px] text-[#C8CDD8] hover:border-white/25 hover:text-white"
                        >
                          Details
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOfferBounty(buildDraftFor(cap))}
                        className="inline-flex h-8 sm:h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#1F232E] px-2.5 text-[11px] font-medium text-white transition-colors hover:border-[#ff4d00]/60"
                      >
                        <Plus className="h-3 w-3 text-[#ff6e30]" />
                        Offer Bounty
                      </button>
                    )}

                    {onLaunchCapability && (
                      <button
                        type="button"
                        onClick={() => onLaunchCapability(cap, 'solver')}
                        className="inline-flex h-8 sm:h-7 items-center gap-1 rounded-md border border-white/[0.09] bg-[#0D0F14] px-2 text-[11px] font-medium text-[#D6DAE6] transition-colors hover:border-white/25 hover:text-white"
                        title="Auto-configure 4D Mesh & load OpenQASM 3.0 into Quantum Solver"
                      >
                        <Cpu className="h-3 w-3 text-[#8E94A4]" />
                        Solve
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setInspectCap(item)}
                    className="min-h-[32px] px-1 font-mono text-[10.5px] text-[#8E94A4] transition-colors hover:text-white"
                  >
                    QASM &amp; Spec →
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Research & Long-Horizon Targets (Unreachable Spec Targets Excluded from Active Roadmap) */}
      <div className="rounded-xl border border-white/[0.08] bg-[#14161D] p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-[13.5px] font-semibold text-white">
              Research &amp; Long-Horizon Targets (No Live Code Path)
            </h3>
            <p className="mt-0.5 text-[11.5px] text-[#8E94A4]">
              NiO correlated oxides, Photosystem II water splitting, and SYK scrambling have no live physics solver path and are isolated here instead of the active roadmap.
            </p>
          </div>
          <span className="font-mono text-[10.5px] text-amber-300">
            research_horizon · {RESEARCH_LONG_HORIZON_TARGETS.length} spec targets
          </span>
        </div>
        <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-3">
          {RESEARCH_LONG_HORIZON_TARGETS.map((item) => (
            <div key={item.id} className="rounded-lg border border-white/[0.07] bg-[#0D0F14] p-2.5">
              <div className="font-mono text-[10px] text-amber-300">
                {item.catalogCapabilityNumber ? `#${String(item.catalogCapabilityNumber).padStart(2, '0')} · ` : ''}
                {item.domain}
              </div>
              <div className="mt-0.5 text-xs font-medium text-white">{item.title}</div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#8E94A4]">{item.reason}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Capability Technical & OpenQASM 3.0 Inspector Modal */}
      {inspectCap && (
        <div
          className="wb-lightbox-backdrop fixed inset-0 z-[75] flex items-end justify-center p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mastery-inspect-title"
          onClick={() => setInspectCap(null)}
        >
          <div
            className="wb-lightbox-surface max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl sm:rounded-2xl border-t sm:border p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-mono text-[11px] text-[#ff6e30]">
                  #{String(inspectCap.cap.number).padStart(2, '0')} · {QUANTUM_MASTERY_DOMAIN_MAP[inspectCap.cap.domainId].label} ·{' '}
                  {inspectCap.cap.era === 'ftqc_2050' ? '2050 FTQC Horizon' : 'Near-Term Hybrid'}
                </div>
                <h3 id="mastery-inspect-title" className="mt-1 font-display text-lg font-semibold text-white">
                  {inspectCap.cap.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#A3A8B6]">{inspectCap.cap.summary}</p>
              </div>
              <button
                type="button"
                onClick={() => setInspectCap(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-[#9BA1B0] hover:border-[#ff4d00]/60 hover:text-white"
                aria-label="Close capability inspector"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="relative mt-4 grid grid-cols-2 gap-2.5 rounded-xl border border-white/[0.08] bg-black/35 p-3 font-mono text-[11px] sm:grid-cols-4">
              <div>
                <dt className="text-[#7E8494]">Algorithm</dt>
                <dd className="mt-0.5 truncate text-white">{inspectCap.cap.algorithm}</dd>
              </div>
              <div>
                <dt className="text-[#7E8494]">Hardware</dt>
                <dd className="mt-0.5 truncate text-white">{inspectCap.cap.hardwareLabel}</dd>
              </div>
              <div>
                <dt className="text-[#7E8494]">Q15 Target</dt>
                <dd className="mt-0.5 text-[#ff6e30]">
                  ε≤{inspectCap.cap.epsQ15} · Δ≤{inspectCap.cap.maxDeltaQ15}
                </dd>
              </div>
              <div>
                <dt className="text-[#7E8494]">Scaling</dt>
                <dd className="mt-0.5 truncate text-white">{inspectCap.cap.resourceScaling}</dd>
              </div>
            </dl>

            <div className="relative mt-3 rounded-xl border border-white/[0.08] bg-black/30 p-3">
              <div className="font-mono text-[10.5px] text-[#8E94A4]">Mathematical Formulation</div>
              <p className="mt-1 text-xs leading-relaxed text-[#E2E5EE]">{inspectCap.cap.formulation}</p>
            </div>

            <div className="relative mt-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-mono text-[10.5px] text-[#8E94A4]">
                  OpenQASM 3.0 Template ({inspectCap.cap.defaultQubits}Q)
                </span>
                <button
                  type="button"
                  onClick={handleCopyQasm}
                  className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-1 font-mono text-[10.5px] text-[#D6DAE6] hover:border-[#ff4d00]/55 hover:text-white"
                >
                  {copiedQasm ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  {copiedQasm ? 'Copied' : 'Copy QASM'}
                </button>
              </div>
              <pre className="max-h-52 overflow-auto rounded-xl border border-white/[0.08] bg-[#0a0c12] p-3 font-mono text-[11px] leading-relaxed text-[#D4D6DF]">
                {inspectQasm}
              </pre>
            </div>

            {/* Modal Action Footer */}
            <div className="relative mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3.5">
              <div className="flex flex-wrap items-center gap-2">
                {inspectCap.matchedKernel ? (
                  inspectCap.status === 'solved' ? (
                    <button
                      type="button"
                      onClick={() => {
                        onPickKernel(inspectCap.matchedKernel!.id);
                        setInspectCap(null);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 hover:text-white"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Open Solved Kernel Proof
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onHuntKernel(inspectCap.matchedKernel!);
                        setInspectCap(null);
                      }}
                      className="kot-orange-btn inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                      Hunt Active Bounty
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const draft = buildDraftFor(inspectCap.cap);
                      setInspectCap(null);
                      onOfferBounty(draft);
                    }}
                    className="kot-orange-btn inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Sponsor Bounty on This Target
                  </button>
                )}
              </div>

              {onLaunchCapability && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onLaunchCapability(inspectCap.cap, 'solver');
                      setInspectCap(null);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 text-xs font-medium text-white hover:border-[#ff4d00]/60"
                  >
                    <Cpu className="h-3.5 w-3.5 text-[#ff6e30]" />
                    Solver
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onLaunchCapability(inspectCap.cap, 'research');
                      setInspectCap(null);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 text-xs font-medium text-white hover:border-[#ff4d00]/60"
                  >
                    <Compass className="h-3.5 w-3.5 text-[#ff6e30]" />
                    Deep Research
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onLaunchCapability(inspectCap.cap, 'chat');
                      setInspectCap(null);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 text-xs font-medium text-white hover:border-[#ff4d00]/60"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-[#ff6e30]" />
                    Chat
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
