import React, { useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  Cpu,
  MessageSquare,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  QUANTUM_MASTERY_CAPABILITIES,
  QUANTUM_MASTERY_DOMAINS,
  QUANTUM_MASTERY_DOMAIN_MAP,
  RESEARCH_LONG_HORIZON_TARGETS,
  QuantumMasteryCapability,
  QuantumMasteryDomainId,
  QuantumMasteryEra,
  QuantumMasteryRoadmapStatus,
  buildCapabilityQasm,
} from '../engine/quantumMasteryCatalog';

export type MasteryLaunchTarget = 'research' | 'solver' | 'chat';

export interface MasteryCatalogStageProps {
  onLaunchCapability: (
    cap: QuantumMasteryCapability,
    target: MasteryLaunchTarget,
  ) => void;
}

export const MasteryCatalogStage: React.FC<MasteryCatalogStageProps> = ({
  onLaunchCapability,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roadmapFilter, setRoadmapFilter] = useState<QuantumMasteryRoadmapStatus | 'all'>('active_roadmap');
  const [eraFilter, setEraFilter] = useState<'all' | QuantumMasteryEra>('all');
  const [domainFilter, setDomainFilter] = useState<'all' | QuantumMasteryDomainId>('all');
  const [selectedId, setSelectedId] = useState<string>(QUANTUM_MASTERY_CAPABILITIES[0].id);
  const [copiedQasm, setCopiedQasm] = useState(false);

  const filteredCapabilities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return QUANTUM_MASTERY_CAPABILITIES.filter((cap) => {
      if (roadmapFilter !== 'all' && cap.roadmapStatus !== roadmapFilter) return false;
      if (eraFilter !== 'all' && cap.era !== eraFilter) return false;
      if (domainFilter !== 'all' && cap.domainId !== domainFilter) return false;
      if (!q) return true;
      const domain = QUANTUM_MASTERY_DOMAIN_MAP[cap.domainId];
      const hay = [
        `#${cap.number}`,
        cap.id,
        cap.title,
        cap.summary,
        cap.algorithm,
        cap.formulation,
        cap.resourceScaling,
        cap.hardwareLabel,
        domain.label,
        ...cap.keywords,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [searchQuery, roadmapFilter, eraFilter, domainFilter]);

  const activeCap = useMemo(() => {
    const found = filteredCapabilities.find((c) => c.id === selectedId);
    return found ?? filteredCapabilities[0] ?? QUANTUM_MASTERY_CAPABILITIES[0];
  }, [filteredCapabilities, selectedId]);

  const activeDomain = QUANTUM_MASTERY_DOMAIN_MAP[activeCap.domainId];
  const activeQasm = useMemo(() => buildCapabilityQasm(activeCap), [activeCap]);

  const domainCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    const q = searchQuery.trim().toLowerCase();
    for (const cap of QUANTUM_MASTERY_CAPABILITIES) {
      if (eraFilter !== 'all' && cap.era !== eraFilter) continue;
      if (q) {
        const domain = QUANTUM_MASTERY_DOMAIN_MAP[cap.domainId];
        const hay = `${cap.number} ${cap.title} ${cap.summary} ${cap.algorithm} ${cap.formulation} ${domain.label} ${cap.keywords.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      counts[cap.domainId] = (counts[cap.domainId] ?? 0) + 1;
    }
    return counts;
  }, [searchQuery, eraFilter]);

  const handleCopyQasm = () => {
    navigator.clipboard?.writeText(activeQasm).catch(() => {});
    setCopiedQasm(true);
    window.setTimeout(() => setCopiedQasm(false), 1600);
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      {/* Header & Search/Era Controls */}
      <div className="rounded-xl border border-white/[0.08] bg-[#151821] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-emphasis" />
              <h1 className="font-display text-lg font-semibold tracking-tight text-white sm:text-xl">
                Quantum Mastery Atlas
              </h1>
              <span className="font-mono text-xs text-[#8C919F] tabular-nums">
                {filteredCapabilities.length} / 100
              </span>
            </div>
            <p className="mt-1 text-xs text-[#9BA1B0]">
              Select any capability to auto-configure the 4D Quantum Mesh, load its OpenQASM 3.0 circuit, and launch Deep Research, Exact Solver, or Chat.
            </p>
          </div>

          {/* Roadmap Scope + Era Switch */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Roadmap vs Research scope"
              className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5 text-xs"
            >
              {(
                [
                  { id: 'active_roadmap', label: 'Active Roadmap (88)' },
                  { id: 'research_horizon', label: 'Research (NiO · Water · SYK · 2050)' },
                  { id: 'all', label: 'All 100' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={roadmapFilter === item.id}
                  onClick={() => {
                    setRoadmapFilter(item.id);
                    if (item.id === 'active_roadmap' && eraFilter === 'ftqc_2050') {
                      setEraFilter('all');
                    }
                  }}
                  className={`rounded-md px-2.5 py-1.5 font-medium whitespace-nowrap transition-colors ${
                    roadmapFilter === item.id
                      ? 'bg-control text-white'
                      : 'text-[#9BA1B0] hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div
              role="tablist"
              aria-label="Quantum era filter"
              className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5 text-xs"
            >
              {(
                [
                  { id: 'all', label: 'All Eras' },
                  { id: 'near_term_hybrid', label: 'Near-Term' },
                  { id: 'ftqc_2050', label: '2050 FTQC' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={eraFilter === item.id}
                  onClick={() => {
                    setEraFilter(item.id);
                    if (item.id === 'ftqc_2050') {
                      setRoadmapFilter('research_horizon');
                      setDomainFilter('ftqc_2050_horizon');
                    } else if (domainFilter === 'ftqc_2050_horizon' && item.id === 'near_term_hybrid') {
                      setDomainFilter('all');
                    }
                  }}
                  className={`rounded-md px-2.5 py-1.5 font-medium whitespace-nowrap transition-colors ${
                    eraFilter === item.id
                      ? 'bg-control text-white'
                      : 'text-[#9BA1B0] hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Search + Domain Filter Strip */}
        <div className="mt-3.5 space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7D8291]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search all 100 capabilities — VQE, nitrogenase, amyloid-beta, cuprate, anyons, Max-Cut, QAE, Shor, ZNE, QCD…"
              aria-label="Search 100 quantum capabilities"
              className="w-full rounded-lg border border-white/[0.09] bg-[#0D0F14] py-2 pl-9 pr-8 text-xs text-white placeholder-[#767B8A] focus:border-accent/60 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7D8291] hover:text-white"
                aria-label="Clear capability search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* 10 Domain Filter Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDomainFilter('all')}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                domainFilter === 'all'
                  ? 'border-line-strong bg-tint text-white'
                  : 'border-white/[0.08] bg-[#0D0F14] text-[#9BA1B0] hover:border-white/[0.16] hover:text-white'
              }`}
            >
              All Domains
            </button>
            {QUANTUM_MASTERY_DOMAINS.map((domain) => {
              const count = domainCounts[domain.id] ?? 0;
              const active = domainFilter === domain.id;
              return (
                <button
                  key={domain.id}
                  type="button"
                  onClick={() => setDomainFilter(active ? 'all' : domain.id)}
                  className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'border-line-strong bg-tint text-white'
                      : 'border-white/[0.08] bg-[#0D0F14] text-[#9BA1B0] hover:border-white/[0.16] hover:text-white'
                  }`}
                >
                  <span className="font-mono text-[10px] text-[#7D8291] tabular-nums">
                    {String(domain.index).padStart(2, '0')}
                  </span>
                  <span>{domain.shortLabel}</span>
                  <span className="font-mono text-[10px] text-[#7D8291] tabular-nums">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Split: Capability Index + Technical Inspector */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Scrollable Numbered Capability List */}
        <div className="lg:col-span-5 overflow-hidden rounded-xl border border-white/[0.08] bg-[#13151B]">
          <div className="flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2.5">
            <span className="font-mono text-[11px] uppercase tracking-wider text-[#8C919F]">
              Capability Index
            </span>
            <span className="font-mono text-[11px] text-[#7D8291] tabular-nums">
              {filteredCapabilities.length} matched
            </span>
          </div>

          {filteredCapabilities.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-xs text-[#9BA1B0]">
                No capabilities match "{searchQuery}".
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setEraFilter('all');
                  setDomainFilter('all');
                }}
                className="mt-3 rounded-lg border border-white/[0.1] bg-[#181B24] px-3 py-1.5 text-xs font-medium text-white hover:border-accent/60"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="max-h-[640px] divide-y divide-white/[0.05] overflow-y-auto">
              {filteredCapabilities.map((cap) => {
                const isSelected = cap.id === activeCap.id;
                const dom = QUANTUM_MASTERY_DOMAIN_MAP[cap.domainId];
                return (
                  <button
                    key={cap.id}
                    type="button"
                    onClick={() => setSelectedId(cap.id)}
                    className={`w-full px-3.5 py-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-[#1D212C]'
                        : 'hover:bg-white/[0.025]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                          isSelected ? 'text-emphasis' : 'text-[#6F7585]'
                        }`}
                      >
                        {String(cap.number).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[12.5px] font-medium leading-snug ${
                              isSelected ? 'text-white' : 'text-[#DFE2EB]'
                            }`}
                          >
                            {cap.title}
                          </span>
                          {cap.era === 'ftqc_2050' && (
                            <span className="shrink-0 font-mono text-[10px] text-cyan-300">
                              2050
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10.5px] text-[#8C919F]">
                          <span>{dom.shortLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{cap.algorithm}</span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Technical Inspector & 1-Click Auto-Configure Launchers */}
        <div className="lg:col-span-7 flex flex-col rounded-xl border border-white/[0.08] bg-[#151821] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#9BA1B0]">
                <span className="text-emphasis font-semibold tabular-nums">
                  CAPABILITY #{String(activeCap.number).padStart(2, '0')}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeDomain.label}</span>
                <span aria-hidden="true">·</span>
                <span className={activeCap.era === 'ftqc_2050' ? 'text-cyan-300' : 'text-emerald-300'}>
                  {activeCap.era === 'ftqc_2050' ? '2050 Mature FTQC' : 'Near-Term Hybrid'}
                </span>
              </div>
              <h2 className="mt-1.5 font-display text-lg font-semibold tracking-tight text-white sm:text-xl">
                {activeCap.title}
              </h2>
            </div>
          </div>

          <p className="mt-3 text-[13.5px] leading-relaxed text-[#D4D6DF]">
            {activeCap.summary}
          </p>

          {/* 3 Direct Auto-Configure & Launch Actions */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onLaunchCapability(activeCap, 'research')}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-control px-3.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-accent"
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Run Deep Research</span>
            </button>
            <button
              type="button"
              onClick={() => onLaunchCapability(activeCap, 'solver')}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#1C202B] px-3.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:border-accent/60 hover:bg-[#222736]"
            >
              <Cpu className="h-3.5 w-3.5 text-emphasis" />
              <span>Open in Quantum Solver</span>
            </button>
            <button
              type="button"
              onClick={() => onLaunchCapability(activeCap, 'chat')}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0D0F14] px-3.5 text-xs font-medium text-[#DFE2EB] whitespace-nowrap transition-colors hover:border-white/[0.24] hover:text-white"
            >
              <MessageSquare className="h-3.5 w-3.5 text-[#9BA1B0]" />
              <span>Ask in Chat</span>
            </button>
          </div>

          {/* Specification Matrix */}
          <div className="mt-4 overflow-hidden rounded-lg border border-white/[0.08] bg-[#0D0F14]">
            <dl className="divide-y divide-white/[0.06] text-xs">
              <div className="grid grid-cols-1 gap-1 px-3.5 py-2.5 sm:grid-cols-12 sm:gap-3">
                <dt className="font-mono text-[11px] text-[#8C919F] sm:col-span-4">
                  Algorithm / Ansatz
                </dt>
                <dd className="font-medium text-white sm:col-span-8">
                  {activeCap.algorithm}
                </dd>
              </div>
              <div className="grid grid-cols-1 gap-1 px-3.5 py-2.5 sm:grid-cols-12 sm:gap-3">
                <dt className="font-mono text-[11px] text-[#8C919F] sm:col-span-4">
                  Formulation
                </dt>
                <dd className="font-mono text-[11.5px] leading-relaxed text-[#E4E6F0] sm:col-span-8">
                  {activeCap.formulation}
                </dd>
              </div>
              <div className="grid grid-cols-1 gap-1 px-3.5 py-2.5 sm:grid-cols-12 sm:gap-3">
                <dt className="font-mono text-[11px] text-[#8C919F] sm:col-span-4">
                  Resource Scaling
                </dt>
                <dd className="leading-relaxed text-[#D4D6DF] sm:col-span-8">
                  {activeCap.resourceScaling}
                </dd>
              </div>
              <div className="grid grid-cols-1 gap-1 px-3.5 py-2.5 sm:grid-cols-12 sm:gap-3">
                <dt className="font-mono text-[11px] text-[#8C919F] sm:col-span-4">
                  Auto 4D Mesh Config
                </dt>
                <dd className="font-mono text-[11.5px] text-cyan-200 tabular-nums sm:col-span-8">
                  {activeCap.hardwareLabel} · {activeCap.tileCount} tiles · {activeCap.regime} · eps={activeCap.epsQ15} · resync≤{activeCap.maxResyncTicks}
                </dd>
              </div>
            </dl>
          </div>

          {/* Executable OpenQASM 3.0 Preview */}
          <div className="mt-4 overflow-hidden rounded-lg border border-white/[0.08] bg-[#07080C]">
            <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#0D0E14] px-3 py-1.5 font-mono text-[11px]">
              <span className="text-[#8E8E98]">
                openqasm 3.0 · {activeCap.defaultQubits}Q executable kernel ({activeCap.qasmArchetype})
              </span>
              <button
                type="button"
                onClick={handleCopyQasm}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[#9A9AA6] transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                {copiedQasm ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedQasm ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="max-h-[220px] overflow-auto p-3.5 font-mono text-[11.5px] leading-relaxed text-[#E4E4EA]">
              <code>{activeQasm}</code>
            </pre>
          </div>
        </div>
      </div>

      {/* Research & Long-Horizon Targets (No Live Code Path) */}
      <div className="rounded-xl border border-white/[0.08] bg-[#13151B] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-white">
              Research &amp; Long-Horizon Targets (No Live Code Path)
            </h2>
            <p className="mt-0.5 text-xs text-[#8C919F]">
              Spec targets excluded from the active solver roadmap because they lack a live physics solver code path.
            </p>
          </div>
          <span className="font-mono text-[11px] text-amber-300">
            research_horizon · {RESEARCH_LONG_HORIZON_TARGETS.length} spec targets
          </span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {RESEARCH_LONG_HORIZON_TARGETS.map((item) => (
            <div key={item.id} className="rounded-lg border border-white/[0.08] bg-[#0D0F14] p-3">
              <div className="font-mono text-[10.5px] text-amber-300">
                {item.catalogCapabilityNumber ? `#${String(item.catalogCapabilityNumber).padStart(2, '0')} · ` : ''}
                {item.domain}
              </div>
              <div className="mt-1 text-xs font-medium text-white">{item.title}</div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#8C919F]">{item.reason}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default MasteryCatalogStage;
