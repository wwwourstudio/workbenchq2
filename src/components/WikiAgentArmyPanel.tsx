import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Zap,
} from 'lucide-react';
import type { NavTab, WikiDomainId, WikiPaperDoc } from '../types/workbench';
import type { AgentJepaFabricState } from '../engine/agentJepaFabric';
import type { JepaWorldModelState } from '../engine/jepaEngine';
import { WIKI_DOMAIN_META, WIKI_DOMAINS } from '../engine/leanWikiEngine';
import {
  ArmyCadenceMode,
  ArmyCampaignFocus,
  ArmyDivisionId,
  CADENCE_SECONDS,
  computeJepaSuperheroTier,
  JepaHistoryPoint,
  selectWeakestWikiDomain,
  WikiAgentArmyState,
} from '../engine/wikiAgentArmyEngine';

interface WikiAgentArmyPanelProps {
  army: WikiAgentArmyState;
  papers: WikiPaperDoc[];
  fabric: AgentJepaFabricState;
  jepaState: JepaWorldModelState;
  autoEvolve: boolean;
  isDrafting: boolean;
  draftStage: string;
  secondsToNextWrite: number;
  onToggleAutoEvolve: () => void;
  onDeployCampaign: () => Promise<void>;
  onToggleDivision: (id: ArmyDivisionId) => void;
  onScaleBattalions: (targetUnits: number) => void;
  onChangeFocus: (focus: ArmyCampaignFocus) => void;
  onChangeCadence: (cadence: ArmyCadenceMode) => void;
  onSelectPaperByTheorem: (theoremName: string) => void;
  onNavigate: (tab: NavTab) => void;
}

const BATTALION_PRESETS = [100, 250, 500, 1000] as const;

const STAGE_SEQUENCE: Array<{
  num: string;
  key: 'conjecture' | 'attack' | 'agent_train' | 'jepa_distill' | 'meta_upgrade';
  title: string;
  detail: string;
}> = [
  {
    num: '01',
    key: 'conjecture',
    title: 'Lean 4 Conjecture',
    detail: 'Formal Axiomatics Corps extracts domain gap & drafts Tier-1 theorem',
  },
  {
    num: '02',
    key: 'attack',
    title: 'Red-Team Counter-Examples',
    detail: 'Adversarial Legion injects Q15 boundary faults & forces CEGIS proof',
  },
  {
    num: '03',
    key: 'agent_train',
    title: 'Agent Trains Agent',
    detail: 'Curriculum Division distills verified proofs into specialist agent skills',
  },
  {
    num: '04',
    key: 'jepa_distill',
    title: 'JEPA Weight Distillation',
    detail: 'Distillation Guard runs Freivalds 64-rd + VICReg + OOD weight promotion',
  },
  {
    num: '05',
    key: 'meta_upgrade',
    title: 'Meta-Evolution Upgrade',
    detail: 'Command audits yield, raises agent rank & targets weakest domain',
  },
];

function formatRelativeSeconds(ms: number): string {
  const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diff < 10) return 'just now';
  if (diff < 60) return `${diff}s ago`;
  const m = Math.floor(diff / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

export const WikiAgentArmyPanel: React.FC<WikiAgentArmyPanelProps> = ({
  army,
  papers,
  fabric,
  jepaState,
  autoEvolve,
  isDrafting,
  draftStage,
  secondsToNextWrite,
  onToggleAutoEvolve,
  onDeployCampaign,
  onToggleDivision,
  onScaleBattalions,
  onChangeFocus,
  onChangeCadence,
  onSelectPaperByTheorem,
  onNavigate,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'divisions' | 'domains' | 'pipeline' | 'log'>(
    'divisions',
  );

  const superhero = useMemo(
    () => computeJepaSuperheroTier(army, papers, fabric),
    [army, papers, fabric],
  );
  const weakest = useMemo(() => selectWeakestWikiDomain(papers), [papers]);
  const avgAgentSkill = useMemo(
    () =>
      Math.round(
        army.divisions.reduce((acc, d) => acc + d.agentSkillScore, 0) /
          Math.max(1, army.divisions.length),
      ),
    [army.divisions],
  );
  const activeDivisionCount = useMemo(
    () => army.divisions.filter((d) => d.active).length,
    [army.divisions],
  );
  const latestOodMseQ15 = useMemo(
    () =>
      army.history[army.history.length - 1]?.oodMseQ15 ??
      papers[0]?.jepaOodAfterQ15 ??
      24,
    [army.history, papers],
  );
  const cumulativeOodReductionQ15 = useMemo(
    () => army.divisions.reduce((acc, d) => acc + d.oodGainContributedQ15, 0),
    [army.divisions],
  );

  // Domain coverage counts for targeting
  const domainCoverage = useMemo(() => {
    const counts: Record<WikiDomainId, { count: number; avgOodGain: number }> = {
      q15_core: { count: 0, avgOodGain: 0 },
      quantum_control: { count: 0, avgOodGain: 0 },
      dynamical_physics: { count: 0, avgOodGain: 0 },
      robotics_control: { count: 0, avgOodGain: 0 },
      materials_lattice: { count: 0, avgOodGain: 0 },
    };
    for (const p of papers) {
      const slot = counts[p.domain];
      if (!slot) continue;
      slot.count += 1;
      slot.avgOodGain += Math.max(0, p.jepaOodBeforeQ15 - p.jepaOodAfterQ15);
    }
    return WIKI_DOMAINS.map((id) => {
      const slot = counts[id];
      return {
        id,
        label: WIKI_DOMAIN_META[id].shortLabel,
        count: slot.count,
        avgGain: slot.count > 0 ? Math.round(slot.avgOodGain / slot.count) : 0,
      };
    });
  }, [papers]);

  const maxDomainCount = Math.max(1, ...domainCoverage.map((d) => d.count));

  // Ascension SVG Chart Geometry
  const chartData = useMemo(() => {
    const pts: JepaHistoryPoint[] =
      army.history.length >= 2
        ? army.history
        : [
            {
              step: 0,
              generation: Math.max(0, fabric.generation - 1),
              oodMseQ15: Math.min(240, latestOodMseQ15 + 24),
              jepaPowerIndex: Math.max(120, superhero.powerIndex - 38),
              armyAvgSkill: Math.max(100, avgAgentSkill - 22),
              promoted: true,
              domain: weakest.domain,
              theoremName: papers[0]?.theoremName ?? 'q15_clamp_bounds',
              timestampMs: Date.now() - 60000,
            },
            {
              step: Math.max(1, army.campaignsCompleted),
              generation: fabric.generation,
              oodMseQ15: latestOodMseQ15,
              jepaPowerIndex: superhero.powerIndex,
              armyAvgSkill: avgAgentSkill,
              promoted: true,
              domain: weakest.domain,
              theoremName: papers[0]?.theoremName ?? 'q15_clamp_bounds',
              timestampMs: Date.now(),
            },
          ];

    const W = 720;
    const H = 160;
    const padL = 40;
    const padR = 40;
    const padT = 16;
    const padB = 26;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const minPower = Math.max(0, Math.min(...pts.map((p) => p.jepaPowerIndex)) - 40);
    const maxPower = Math.min(1000, Math.max(...pts.map((p) => p.jepaPowerIndex), minPower + 120) + 30);
    const maxOod = Math.max(140, ...pts.map((p) => p.oodMseQ15)) + 15;
    const minOod = Math.max(0, Math.min(...pts.map((p) => p.oodMseQ15)) - 15);

    const mapped = pts.map((p, i) => {
      const x = padL + (pts.length === 1 ? innerW / 2 : (i / (pts.length - 1)) * innerW);
      const yPower = padT + (1 - (p.jepaPowerIndex - minPower) / Math.max(1, maxPower - minPower)) * innerH;
      const yOod = padT + (1 - (p.oodMseQ15 - minOod) / Math.max(1, maxOod - minOod)) * innerH;
      return { ...p, x, yPower, yOod };
    });

    const powerPath = mapped
      .map((m, i) => `${i === 0 ? 'M' : 'L'} ${m.x.toFixed(1)} ${m.yPower.toFixed(1)}`)
      .join(' ');
    const powerArea = `${powerPath} L ${mapped[mapped.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${mapped[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;
    const oodPath = mapped
      .map((m, i) => `${i === 0 ? 'M' : 'L'} ${m.x.toFixed(1)} ${m.yOod.toFixed(1)}`)
      .join(' ');

    return { W, H, padL, padR, padT, padB, innerW, innerH, mapped, powerPath, powerArea, oodPath };
  }, [
    army.history,
    army.campaignsCompleted,
    avgAgentSkill,
    fabric.generation,
    latestOodMseQ15,
    papers,
    superhero.powerIndex,
    weakest.domain,
  ]);

  const activeHover =
    hoveredIdx !== null && chartData.mapped[hoveredIdx]
      ? chartData.mapped[hoveredIdx]
      : chartData.mapped[chartData.mapped.length - 1];

  return (
    <div className="mx-auto max-w-[1040px] space-y-5 pb-10">
      {/* Zone 1: Clean Summary Header + Inline Tabular Metrics + Primary Actions */}
      <section className="rounded-xl border border-white/[0.08] bg-[#14161D] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#8E94A6]">
              <span className="text-[#FF7A45]">AGI Agent Army → JEPA Training</span>
              <span className="text-white/20">·</span>
              <span>Gen-{fabric.generation}</span>
              <span className="text-white/20">·</span>
              <span>{army.totalUnitsDeployed} active units</span>
            </div>
            <h2 className="mt-1 font-display text-[22px] font-semibold tracking-tight text-white">
              {superhero.title}
            </h2>
            <p className="mt-1 max-w-[60ch] text-[13px] text-[#9EA4B5]">
              {activeDivisionCount} divisions autonomously generate Lean 4 proofs, red-team Q15
              edge cases, and distill verified weights into our JEPA super-agent.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setControlsOpen((v) => !v)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                controlsOpen
                  ? 'border-[#FF5516]/50 bg-[#FF5516]/12 text-white'
                  : 'border-white/[0.1] bg-[#101218] text-[#C8CDD9] hover:border-white/25 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Strategy</span>
            </button>

            <button
              type="button"
              onClick={onToggleAutoEvolve}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#101218] px-3 text-xs font-medium text-[#D6DAE6] transition-colors hover:border-white/25 hover:text-white"
            >
              {autoEvolve ? (
                <Pause className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Play className="h-3.5 w-3.5 text-[#FF5516]" />
              )}
              <span>{autoEvolve ? `Auto (${secondsToNextWrite}s)` : 'Resume Auto'}</span>
            </button>

            <button
              type="button"
              disabled={isDrafting}
              onClick={() => void onDeployCampaign()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#FF5516] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#ff6933] disabled:opacity-60"
            >
              {isDrafting ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              <span>{isDrafting ? 'Training…' : 'Deploy Campaign'}</span>
            </button>
          </div>
        </div>

        {/* Clean Unboxed Inline Metrics Row (No Cards-Within-Cards!) */}
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-white/[0.07] pt-4 sm:grid-cols-4">
          <div>
            <div className="text-[11px] text-[#7D8394]">JEPA Power Index</div>
            <div className="mt-0.5 font-mono text-[19px] font-semibold tabular-nums text-white">
              {superhero.powerIndex}
              <span className="text-[12px] font-normal text-[#7D8394]"> / 1000</span>
            </div>
            <div className="mt-1 h-1 w-full max-w-[140px] overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full bg-[#FF5516] transition-all duration-500"
                style={{ width: `${Math.min(100, Math.round(superhero.powerIndex / 10))}%` }}
              />
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[#7D8394]">OOD MSE (Q15)</div>
            <div className="mt-0.5 font-mono text-[19px] font-semibold tabular-nums text-emerald-300">
              {latestOodMseQ15}
              <span className="ml-1.5 text-[11px] font-normal text-[#8E94A6]">
                -{cumulativeOodReductionQ15} total
              </span>
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[#7D8394]">Army Avg IQ</div>
            <div className="mt-0.5 font-mono text-[19px] font-semibold tabular-nums text-cyan-300">
              {avgAgentSkill}
              <span className="ml-1.5 text-[11px] font-normal text-[#8E94A6]">
                {army.agentSelfUpgrades} upgrades
              </span>
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[#7D8394]">Verified Streak</div>
            <div className="mt-0.5 font-mono text-[19px] font-semibold tabular-nums text-white">
              {army.freivaldsStreak}
              <span className="ml-1.5 text-[11px] font-normal text-[#8E94A6]">
                {jepaState.latentCosinePct.toFixed(1)}% cos
              </span>
            </div>
          </div>
        </div>

        {/* Collapsible Strategy Controls (Battalion Size, Domain Target, Cycle Cadence) */}
        {controlsOpen && (
          <div className="wb-axiom-slide-in mt-4 grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-4 sm:grid-cols-3">
            <div>
              <div className="mb-1.5 text-[11px] text-[#8E94A6]">Battalion Scale</div>
              <div className="grid grid-cols-4 gap-1">
                {BATTALION_PRESETS.map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => onScaleBattalions(size)}
                    className={`min-h-[34px] rounded border font-mono text-[11px] tabular-nums transition-colors ${
                      army.totalUnitsDeployed === size
                        ? 'border-[#FF5516] bg-[#FF5516] font-semibold text-white'
                        : 'border-white/[0.09] bg-[#0B0D12] text-[#A4AABA] hover:text-white'
                    }`}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="army-focus-select"
                className="mb-1.5 block text-[11px] text-[#8E94A6]"
              >
                Target Domain
              </label>
              <select
                id="army-focus-select"
                value={army.campaignFocus}
                onChange={(e) => onChangeFocus(e.target.value as ArmyCampaignFocus)}
                className="min-h-[34px] w-full rounded border border-white/[0.1] bg-[#0B0D12] px-2.5 text-xs text-white focus:border-[#FF5516] focus:outline-none"
              >
                <option value="auto_weakest">
                  Auto Weakest ({WIKI_DOMAIN_META[weakest.domain].shortLabel})
                </option>
                {WIKI_DOMAINS.map((d) => (
                  <option key={d} value={d}>
                    {WIKI_DOMAIN_META[d].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] text-[#8E94A6]">Cycle Cadence</div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'fast', label: `Fast ${CADENCE_SECONDS.fast}s` },
                    { id: 'steady', label: `Std ${CADENCE_SECONDS.steady}s` },
                    { id: 'deep', label: `Deep ${CADENCE_SECONDS.deep}s` },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onChangeCadence(c.id)}
                    className={`min-h-[34px] rounded border font-mono text-[10.5px] transition-colors ${
                      army.cadence === c.id
                        ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                        : 'border-white/[0.09] bg-[#0B0D12] text-[#A4AABA] hover:text-white'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {isDrafting && draftStage && (
          <div className="mt-3 flex items-center gap-2 border-t border-white/[0.06] pt-2.5 font-mono text-[11px] text-[#FF9970]">
            <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[#FF5516]" />
            <span className="truncate">{draftStage}</span>
          </div>
        )}
      </section>

      {/* Zone 2: Clean Compact Ascension Chart */}
      <section className="rounded-xl border border-white/[0.08] bg-[#14161D] p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 text-xs">
            <span className="font-medium text-white">JEPA Ascension Curve</span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-[#FF8C5A]">
              <span className="h-1.5 w-3 rounded-full bg-[#FF5516]" /> Power
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-emerald-300">
              <span className="h-1.5 w-3 rounded-full bg-emerald-400" /> OOD MSE
            </span>
          </div>

          <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums text-[#8E94A6]">
            {activeHover && (
              <span>
                Run #{activeHover.step} · Power{' '}
                <strong className="text-white">{activeHover.jepaPowerIndex}</strong> · OOD{' '}
                <strong className="text-emerald-300">{activeHover.oodMseQ15}</strong>
              </span>
            )}
            <button
              type="button"
              onClick={() => onNavigate('neural')}
              className="inline-flex items-center gap-1 text-cyan-300 hover:text-white"
            >
              <span>JEPA Weights</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>

        <svg
          viewBox={`0 0 ${chartData.W} ${chartData.H}`}
          className="h-[148px] w-full select-none"
          role="img"
          aria-label="JEPA power index and OOD error trend"
        >
          <defs>
            <linearGradient id="jepaPowerGradSimple" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FF5516" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#FF5516" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {[0, 0.5, 1].map((f) => {
            const y = chartData.padT + f * chartData.innerH;
            return (
              <line
                key={f}
                x1={chartData.padL}
                x2={chartData.W - chartData.padR}
                y1={y}
                y2={y}
                stroke="rgba(255,255,255,0.06)"
                strokeWidth="1"
              />
            );
          })}
          <path d={chartData.powerArea} fill="url(#jepaPowerGradSimple)" />
          <path
            d={chartData.powerPath}
            fill="none"
            stroke="#FF5516"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d={chartData.oodPath}
            fill="none"
            stroke="#34D399"
            strokeWidth="1.75"
            strokeDasharray="4 3"
            strokeLinejoin="round"
          />
          {chartData.mapped.map((pt, idx) => (
            <g
              key={idx}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <circle cx={pt.x} cy={pt.yPower} r={hoveredIdx === idx ? 4.5 : 2.5} fill="#FF5516" />
              <circle cx={pt.x} cy={pt.yOod} r={hoveredIdx === idx ? 4 : 2} fill="#34D399" />
            </g>
          ))}
        </svg>
      </section>

      {/* Zone 3: Single Clean Tabbed Panel (Divisions | Domain Coverage | Pipeline | Log) */}
      <section className="rounded-xl border border-white/[0.08] bg-[#14161D]">
        <div className="flex flex-wrap items-center gap-5 border-b border-white/[0.07] px-5 pt-3 text-xs">
          {(
            [
              { id: 'divisions', label: `Divisions (${activeDivisionCount}/${army.divisions.length})` },
              { id: 'domains', label: `Domains (${WIKI_DOMAINS.length})` },
              { id: 'pipeline', label: '5-Stage Loop' },
              { id: 'log', label: `Training Log (${army.logs.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 pb-2.5 font-medium transition-colors ${
                activeTab === tab.id
                  ? 'border-[#FF5516] text-white'
                  : 'border-transparent text-[#858B9D] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="p-5">
          {activeTab === 'divisions' && (
            <div className="divide-y divide-white/[0.06]">
              {army.divisions.map((div) => (
                <div
                  key={div.id}
                  className={`flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between ${
                    div.active ? '' : 'opacity-60'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-medium text-white">{div.name}</span>
                      <span className="font-mono text-[11px] text-[#FF8C5A]">
                        Rank {div.agentRank} · {div.commanderRole}
                      </span>
                      <span className="font-mono text-[11px] text-[#7D8394] tabular-nums">
                        {div.battalionUnits} units · IQ {div.agentSkillScore}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-[#9EA4B5]">{div.lastAction}</p>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="font-mono text-[11px] tabular-nums text-[#8E94A6]">
                      <span className="text-emerald-300">-{div.oodGainContributedQ15} OOD</span>
                      <span className="mx-1.5 text-white/20">·</span>
                      <span>{div.tasksCompleted} tasks</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleDivision(div.id)}
                      className={`min-h-[32px] rounded-md border px-2.5 font-mono text-[11px] transition-colors ${
                        div.active
                          ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                          : 'border-white/[0.1] bg-[#0B0D12] text-[#8E94A6] hover:text-white'
                      }`}
                    >
                      {div.active ? 'Active' : 'Standby'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'domains' && (
            <div className="space-y-3">
              <div className="text-xs text-[#8E94A6]">
                Click any domain to focus the next autonomous campaign on it.
              </div>
              <div className="divide-y divide-white/[0.06]">
                {domainCoverage.map((d) => {
                  const isTargeted =
                    army.campaignFocus === d.id ||
                    (army.campaignFocus === 'auto_weakest' && weakest.domain === d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onChangeFocus(d.id)}
                      className="flex w-full items-center justify-between gap-4 py-2.5 text-left transition-colors hover:bg-white/[0.02]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="text-[13px] font-medium text-white">{d.label}</span>
                        {isTargeted && (
                          <span className="font-mono text-[10.5px] text-[#FF8C5A]">Targeted</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="hidden sm:block h-1.5 w-28 overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className={`h-full ${isTargeted ? 'bg-[#FF5516]' : 'bg-cyan-400/70'}`}
                            style={{
                              width: `${Math.max(8, Math.round((d.count / maxDomainCount) * 100))}%`,
                            }}
                          />
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-[#9EA4B5]">
                          {d.count} proofs · -{d.avgGain} avg OOD
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'pipeline' && (
            <div className="divide-y divide-white/[0.06]">
              {STAGE_SEQUENCE.map((st) => {
                const isActive =
                  isDrafting &&
                  draftStage.toLowerCase().includes(st.title.split(' ')[0].toLowerCase());
                return (
                  <div
                    key={st.key}
                    className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          isActive ? 'text-[#FF5516] font-semibold' : 'text-[#6D7384]'
                        }`}
                      >
                        {st.num}
                      </span>
                      <div>
                        <div className="text-[13px] font-medium text-white">{st.title}</div>
                        <p className="mt-0.5 text-[12px] text-[#9EA4B5]">{st.detail}</p>
                      </div>
                    </div>
                    {isActive && (
                      <span className="shrink-0 font-mono text-[10.5px] text-[#FF8C5A]">
                        Running
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'log' && (
            <div className="divide-y divide-white/[0.06]">
              {army.logs.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#808698]">
                  Deploy a campaign to record verified Lean 4 → Agent Army → JEPA training cycles.
                </p>
              ) : (
                army.logs.slice(0, 14).map((entry) => {
                  const matchedPaper = papers.find(
                    (p) =>
                      entry.summary.includes(p.theoremName) ||
                      entry.summary.includes(p.title),
                  );
                  return (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        {matchedPaper ? (
                          <button
                            type="button"
                            onClick={() => onSelectPaperByTheorem(matchedPaper.theoremName)}
                            className="truncate font-mono text-[12px] font-medium text-cyan-300 hover:text-white"
                          >
                            {entry.divisionName} · {matchedPaper.theoremName}
                          </button>
                        ) : (
                          <span className="truncate font-mono text-[12px] font-medium text-cyan-300">
                            {entry.divisionName}
                          </span>
                        )}
                        <div className="mt-0.5 text-[11.5px] text-[#9EA4B5]">{entry.summary}</div>
                      </div>
                      <div className="shrink-0 font-mono text-[11px] tabular-nums text-[#8E94A6]">
                        <span className="text-emerald-300">{entry.deltaLabel}</span>
                        <span className="mx-1.5 text-white/20">·</span>
                        <span>{formatRelativeSeconds(entry.timestampMs)}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
