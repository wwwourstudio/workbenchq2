import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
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
  embeddedInCommandDeck?: boolean;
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
    detail: 'Formal Axiomatics Corps extracts domain gap and drafts Tier-1 theorem.',
  },
  {
    num: '02',
    key: 'attack',
    title: 'Red-Team Counter-Examples',
    detail: 'Adversarial Legion injects Q15 boundary faults and forces CEGIS repair.',
  },
  {
    num: '03',
    key: 'agent_train',
    title: 'Agent Trains Agent',
    detail: 'Curriculum Division distills verified proofs into specialist division skills.',
  },
  {
    num: '04',
    key: 'jepa_distill',
    title: 'JEPA Weight Distillation',
    detail: 'Distillation Guard runs Freivalds 64-rd, VICReg, and OOD weight promotion.',
  },
  {
    num: '05',
    key: 'meta_upgrade',
    title: 'Meta-Evolution Upgrade',
    detail: 'Command audits yield, promotes division rank, and retargets weakest domain.',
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

function inferActiveStage(
  draftStage: string,
): 'conjecture' | 'attack' | 'agent_train' | 'jepa_distill' | 'meta_upgrade' {
  const s = draftStage.toLowerCase();
  if (s.includes('meta') || s.includes('upgrade') || s.includes('promot')) return 'meta_upgrade';
  if (s.includes('jepa') || s.includes('distill') || s.includes('freivalds') || s.includes('teach')) {
    return 'jepa_distill';
  }
  if (s.includes('curriculum') || s.includes('agent')) return 'agent_train';
  if (s.includes('attack') || s.includes('red') || s.includes('cegis') || s.includes('repair')) {
    return 'attack';
  }
  return 'conjecture';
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
  embeddedInCommandDeck = false,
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
  const currentStageKey = useMemo(() => inferActiveStage(draftStage), [draftStage]);
  const currentStageIndex = useMemo(
    () => Math.max(0, STAGE_SEQUENCE.findIndex((s) => s.key === currentStageKey)),
    [currentStageKey],
  );

  const activeTargetLabel = useMemo(() => {
    if (army.campaignFocus === 'auto_weakest') {
      return `Auto (${WIKI_DOMAIN_META[weakest.domain].shortLabel})`;
    }
    return WIKI_DOMAIN_META[army.campaignFocus]?.shortLabel ?? army.campaignFocus;
  }, [army.campaignFocus, weakest.domain]);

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
        fullLabel: WIKI_DOMAIN_META[id].label,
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
              timestampMs: Date.now() - 60000,
              generation: Math.max(0, fabric.generation - 1),
              oodMseQ15: Math.min(240, latestOodMseQ15 + 24),
              jepaPowerIndex: Math.max(120, superhero.powerIndex - 38),
              armyAvgSkill: Math.max(100, avgAgentSkill - 22),
              promoted: true,
              domain: weakest.domain,
              theoremName: papers[0]?.theoremName ?? 'q15_baseline_bound',
            },
            {
              step: Math.max(1, army.campaignsCompleted),
              timestampMs: Date.now(),
              generation: fabric.generation,
              oodMseQ15: latestOodMseQ15,
              jepaPowerIndex: superhero.powerIndex,
              armyAvgSkill: avgAgentSkill,
              promoted: true,
              domain: weakest.domain,
              theoremName: papers[0]?.theoremName ?? 'q15_active_bound',
            },
          ];

    const W = 720;
    const H = 172;
    const padL = 44;
    const padR = 44;
    const padT = 16;
    const padB = 24;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const minPower = Math.max(0, Math.floor((Math.min(...pts.map((p) => p.jepaPowerIndex)) - 40) / 10) * 10);
    const maxPower = Math.min(
      1000,
      Math.ceil((Math.max(...pts.map((p) => p.jepaPowerIndex), minPower + 120) + 30) / 10) * 10,
    );
    const maxOod = Math.ceil((Math.max(120, ...pts.map((p) => p.oodMseQ15)) + 15) / 10) * 10;
    const minOod = Math.max(0, Math.floor((Math.min(...pts.map((p) => p.oodMseQ15)) - 15) / 10) * 10);

    const mapped = pts.map((p, i) => {
      const x = padL + (pts.length === 1 ? innerW / 2 : (i / (pts.length - 1)) * innerW);
      const yPower =
        padT + (1 - (p.jepaPowerIndex - minPower) / Math.max(1, maxPower - minPower)) * innerH;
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

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      innerW,
      innerH,
      minPower,
      maxPower,
      minOod,
      maxOod,
      mapped,
      powerPath,
      powerArea,
      oodPath,
    };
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

  const activePointIdx =
    hoveredIdx !== null && chartData.mapped[hoveredIdx]
      ? hoveredIdx
      : chartData.mapped.length - 1;
  const activeHover = chartData.mapped[activePointIdx];
  const canOpenHoveredTheorem = Boolean(
    activeHover && papers.some((p) => p.theoremName === activeHover.theoremName),
  );

  return (
    <div className="@container mx-auto w-full max-w-[1040px] space-y-4 pb-10">
      {/* Zone 1: Command Summary Header + Container-Aware Action Bar + Tabular KPIs */}
      <section className="rounded-xl border border-white/[0.08] bg-[#14161D] p-4 @[560px]:p-5">
        <div className="flex flex-col gap-4 @[860px]:flex-row @[860px]:items-start @[860px]:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-[#8E94A6]">
              <span className="text-[#FF8C5A]">AGI Agent Army → JEPA Training</span>
              <span aria-hidden="true" className="text-white/20">
                ·
              </span>
              <span>Gen {fabric.generation}</span>
              <span aria-hidden="true" className="text-white/20">
                ·
              </span>
              <span>{army.totalUnitsDeployed.toLocaleString()} active units</span>
              <span aria-hidden="true" className="hidden @[520px]:inline text-white/20">
                ·
              </span>
              <span className="hidden @[520px]:inline text-[#A9B0C2]">
                Target {activeTargetLabel}
              </span>
            </div>

            <h2 className="mt-1.5 font-display text-[21px] @[640px]:text-[24px] leading-tight font-semibold tracking-tight text-white text-balance">
              {superhero.title}
            </h2>

            <p className="mt-1.5 max-w-[64ch] text-[13px] leading-relaxed text-[#9EA4B5]">
              {activeDivisionCount} of {army.divisions.length} divisions autonomously draft Lean 4
              proofs, red-team Q15 edge cases, and distill verified weights into the JEPA
              super-agent.
            </p>
          </div>

          {/* Primary & Secondary Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0 @[860px]:pt-1">
            {!embeddedInCommandDeck && (
              <>
                <button
                  type="button"
                  disabled={isDrafting}
                  onClick={() => void onDeployCampaign()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#FF5516] px-4 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#ff6933] disabled:opacity-60"
                >
                  {isDrafting ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
                  ) : (
                    <Zap className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{isDrafting ? 'Running Campaign…' : 'Deploy Campaign'}</span>
                </button>

                <button
                  type="button"
                  onClick={onToggleAutoEvolve}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    autoEvolve
                      ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/15'
                      : 'border-white/[0.1] bg-[#101218] text-[#D6DAE6] hover:border-white/25 hover:text-white'
                  }`}
                >
                  {autoEvolve ? (
                    <Pause className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Play className="h-3.5 w-3.5 text-[#FF5516] shrink-0" />
                  )}
                  <span className="tabular-nums">
                    {autoEvolve ? `Auto · ${secondsToNextWrite}s` : 'Resume Auto'}
                  </span>
                </button>
              </>
            )}

            <button
              type="button"
              aria-expanded={controlsOpen}
              onClick={() => setControlsOpen((v) => !v)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                controlsOpen
                  ? 'border-[#FF5516]/50 bg-[#FF5516]/12 text-white'
                  : 'border-white/[0.1] bg-[#101218] text-[#C8CDD9] hover:border-white/25 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              <span>{embeddedInCommandDeck ? 'Battalions' : 'Strategy'}</span>
            </button>
          </div>
        </div>

        {/* Clean Unboxed Inline Telemetry Strip (2-col in narrow center pane, 4-col when container >= 660px) */}
        <div className="mt-4 grid grid-cols-2 @[660px]:grid-cols-4 gap-x-5 gap-y-4 border-t border-white/[0.07] pt-4">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-[#858B9D]">JEPA Power Index</div>
            <div className="mt-1 flex items-baseline gap-1 font-mono text-[21px] leading-none font-semibold tabular-nums text-white">
              <span>{superhero.powerIndex}</span>
              <span className="text-[11.5px] font-normal text-[#7D8394]">/ 1000</span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className="h-1 flex-1 max-w-[120px] overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full bg-[#FF5516] transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.round(superhero.powerIndex / 10))}%` }}
                />
              </div>
              <span className="font-mono text-[10.5px] tabular-nums text-[#7D8394]">
                {superhero.progressPct}%
              </span>
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] font-medium text-[#858B9D]">OOD MSE (Q15)</div>
            <div className="mt-1 font-mono text-[21px] leading-none font-semibold tabular-nums text-emerald-300">
              {latestOodMseQ15}
            </div>
            <div className="mt-1.5 font-mono text-[11px] tabular-nums text-[#8E94A6]">
              -{cumulativeOodReductionQ15} Q15 cumulative
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] font-medium text-[#858B9D]">Army Avg IQ</div>
            <div className="mt-1 font-mono text-[21px] leading-none font-semibold tabular-nums text-cyan-300">
              {avgAgentSkill}
            </div>
            <div className="mt-1.5 font-mono text-[11px] tabular-nums text-[#8E94A6]">
              {army.agentSelfUpgrades} self-upgrades
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] font-medium text-[#858B9D]">Verified Streak</div>
            <div className="mt-1 font-mono text-[21px] leading-none font-semibold tabular-nums text-white">
              {army.freivaldsStreak}
            </div>
            <div className="mt-1.5 font-mono text-[11px] tabular-nums text-[#8E94A6]">
              {jepaState.latentCosinePct.toFixed(1)}% latent cos
            </div>
          </div>
        </div>

        {/* Collapsible Strategy Controls (Container-Aware 1-col -> 3-col) */}
        {controlsOpen && (
          <div className="wb-axiom-slide-in mt-4 grid grid-cols-1 @[660px]:grid-cols-3 gap-4 border-t border-white/[0.07] pt-4">
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[#8E94A6]">Battalion Scale</div>
              <div className="grid grid-cols-4 gap-1.5">
                {BATTALION_PRESETS.map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => onScaleBattalions(size)}
                    className={`min-h-[36px] rounded-md border font-mono text-[11px] tabular-nums whitespace-nowrap transition-colors ${
                      army.totalUnitsDeployed === size
                        ? 'border-[#FF5516] bg-[#FF5516] font-semibold text-white'
                        : 'border-white/[0.09] bg-[#0B0D12] text-[#A4AABA] hover:border-white/25 hover:text-white'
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
                className="mb-1.5 block text-[11px] font-medium text-[#8E94A6]"
              >
                Target Domain
              </label>
              <select
                id="army-focus-select"
                value={army.campaignFocus}
                onChange={(e) => onChangeFocus(e.target.value as ArmyCampaignFocus)}
                className="min-h-[36px] w-full rounded-md border border-white/[0.1] bg-[#0B0D12] px-2.5 text-xs text-white focus:border-[#FF5516] focus:outline-none"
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
              <div className="mb-1.5 text-[11px] font-medium text-[#8E94A6]">Cycle Cadence</div>
              <div className="grid grid-cols-3 gap-1.5">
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
                    className={`min-h-[36px] rounded-md border font-mono text-[11px] tabular-nums whitespace-nowrap transition-colors ${
                      army.cadence === c.id
                        ? 'border-cyan-400/60 bg-cyan-500/18 font-semibold text-cyan-200'
                        : 'border-white/[0.09] bg-[#0B0D12] text-[#A4AABA] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Active Campaign Execution Strip */}
        {isDrafting && draftStage && (
          <div className="mt-4 flex items-center gap-2.5 border-t border-white/[0.07] pt-3 font-mono text-[11.5px] text-[#FF9970]">
            <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[#FF5516]" />
            <span className="shrink-0 text-white/80 tabular-nums">
              Stage {String(currentStageIndex + 1).padStart(2, '0')}/05
            </span>
            <span aria-hidden="true" className="text-white/20">
              ·
            </span>
            <span className="min-w-0 truncate">{draftStage}</span>
          </div>
        )}
      </section>

      {/* Zone 2: Calibrated JEPA Ascension Curve */}
      <section className="rounded-xl border border-white/[0.08] bg-[#14161D] p-4 @[560px]:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <h3 className="font-medium text-white">JEPA Ascension Curve</h3>
            <div className="flex items-center gap-3 font-mono text-[10.5px]">
              <span className="inline-flex items-center gap-1.5 text-[#FF8C5A]">
                <span className="h-[2px] w-3.5 bg-[#FF5516]" /> Power
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <span className="h-[2px] w-3.5 border-t-2 border-dashed border-emerald-400" /> OOD
                MSE
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('neural')}
            className="inline-flex items-center gap-1 font-mono text-[11px] text-cyan-300 whitespace-nowrap shrink-0 transition-colors hover:text-white"
          >
            <span>JEPA Weights</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        {/* Interactive Point Readout Bar */}
        {activeHover && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#0D0F14]/80 px-3 py-1.5 font-mono text-[11px] tabular-nums text-[#8E94A6]">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <span className="text-white">Step #{activeHover.step}</span>
              <span aria-hidden="true" className="text-white/20">
                ·
              </span>
              <span>
                Power <strong className="font-semibold text-[#FF8C5A]">{activeHover.jepaPowerIndex}</strong>
              </span>
              <span aria-hidden="true" className="text-white/20">
                ·
              </span>
              <span>
                OOD <strong className="font-semibold text-emerald-300">{activeHover.oodMseQ15}</strong>
              </span>
              <span aria-hidden="true" className="hidden @[560px]:inline text-white/20">
                ·
              </span>
              <span className="hidden @[560px]:inline">Gen {activeHover.generation}</span>
            </div>

            {canOpenHoveredTheorem ? (
              <button
                type="button"
                onClick={() => onSelectPaperByTheorem(activeHover.theoremName)}
                className="inline-flex max-w-full items-center gap-1 text-left text-cyan-300 transition-colors hover:text-white"
              >
                <span className="max-w-[200px] truncate">{activeHover.theoremName}</span>
                <ArrowRight className="h-3 w-3 shrink-0" />
              </button>
            ) : (
              <span className="max-w-[200px] truncate text-[#6F7587]">
                {activeHover.theoremName}
              </span>
            )}
          </div>
        )}

        <div className="mt-2">
          <svg
            viewBox={`0 0 ${chartData.W} ${chartData.H}`}
            className="h-auto max-h-[172px] w-full select-none sm:h-[164px]"
            role="img"
            aria-label="JEPA power index and OOD error trend"
            onMouseLeave={() => setHoveredIdx(null)}
          >
            <defs>
              <linearGradient id="jepaPowerGradSimple" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FF5516" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#FF5516" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal Calibration Grid + Dual Y-Axis Labels */}
            {[0, 0.5, 1].map((f) => {
              const y = chartData.padT + f * chartData.innerH;
              const powerTick = Math.round(
                chartData.maxPower - f * (chartData.maxPower - chartData.minPower),
              );
              const oodTick = Math.round(
                chartData.maxOod - f * (chartData.maxOod - chartData.minOod),
              );
              return (
                <g key={f}>
                  <line
                    x1={chartData.padL}
                    x2={chartData.W - chartData.padR}
                    y1={y}
                    y2={y}
                    stroke="rgba(255,255,255,0.06)"
                    strokeWidth="1"
                  />
                  <text
                    x={chartData.padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="fill-[#747B8E] font-mono text-[10px]"
                  >
                    {powerTick}
                  </text>
                  <text
                    x={chartData.W - chartData.padR + 8}
                    y={y + 3.5}
                    textAnchor="start"
                    className="fill-[#4E9C7F] font-mono text-[10px]"
                  >
                    {oodTick}
                  </text>
                </g>
              );
            })}

            {/* Vertical Crosshair Guide on Active/Hovered Point */}
            {activeHover && (
              <line
                x1={activeHover.x}
                x2={activeHover.x}
                y1={chartData.padT}
                y2={chartData.padT + chartData.innerH}
                stroke="rgba(255,255,255,0.18)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            )}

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

            {/* Data Points + Wide Scrub Hit Bands */}
            {chartData.mapped.map((pt, idx) => {
              const isSelected = idx === activePointIdx;
              const prevX = idx > 0 ? chartData.mapped[idx - 1].x : chartData.padL;
              const nextX =
                idx < chartData.mapped.length - 1
                  ? chartData.mapped[idx + 1].x
                  : chartData.W - chartData.padR;
              const bandLeft = idx === 0 ? chartData.padL : (prevX + pt.x) / 2;
              const bandRight =
                idx === chartData.mapped.length - 1
                  ? chartData.W - chartData.padR
                  : (pt.x + nextX) / 2;

              return (
                <g
                  key={idx}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onClick={() => onSelectPaperByTheorem(pt.theoremName)}
                >
                  <rect
                    x={bandLeft}
                    y={chartData.padT - 4}
                    width={Math.max(12, bandRight - bandLeft)}
                    height={chartData.innerH + 8}
                    fill="transparent"
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.yPower}
                    r={isSelected ? 4.5 : 2.5}
                    fill="#FF5516"
                    stroke={isSelected ? '#14161D' : 'none'}
                    strokeWidth={isSelected ? 1.5 : 0}
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.yOod}
                    r={isSelected ? 4 : 2.25}
                    fill="#34D399"
                    stroke={isSelected ? '#14161D' : 'none'}
                    strokeWidth={isSelected ? 1.5 : 0}
                  />
                </g>
              );
            })}

            {/* X-Axis Start / End Step Labels */}
            {chartData.mapped.length > 0 && (
              <>
                <text
                  x={chartData.padL}
                  y={chartData.H - 6}
                  textAnchor="start"
                  className="fill-[#6E7485] font-mono text-[10px]"
                >
                  Step #{chartData.mapped[0].step}
                </text>
                <text
                  x={chartData.W - chartData.padR}
                  y={chartData.H - 6}
                  textAnchor="end"
                  className="fill-[#6E7485] font-mono text-[10px]"
                >
                  Step #{chartData.mapped[chartData.mapped.length - 1].step}
                </text>
              </>
            )}
          </svg>
        </div>
      </section>

      {/* Zone 3: Single-Row Tabbed Command Console */}
      <section className="rounded-xl border border-white/[0.08] bg-[#14161D]">
        <div
          role="tablist"
          aria-label="Agent Army detail views"
          className="flex items-center gap-5 overflow-x-auto border-b border-white/[0.07] px-4 @[560px]:px-5 pt-3 text-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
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
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 pb-2.5 font-medium whitespace-nowrap shrink-0 transition-colors ${
                activeTab === tab.id
                  ? 'border-[#FF5516] text-white'
                  : 'border-transparent text-[#858B9D] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="p-4 @[560px]:p-5">
          {activeTab === 'divisions' && (
            <div className="divide-y divide-white/[0.06]">
              {army.divisions.map((div) => (
                <div
                  key={div.id}
                  className={`py-3.5 first:pt-0 last:pb-0 transition-opacity ${
                    div.active ? '' : 'opacity-60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <span className="text-[13.5px] font-semibold text-white">{div.name}</span>
                        <span className="font-mono text-[11px] text-[#FF8C5A]">
                          Rank {div.agentRank} · {div.commanderRole}
                        </span>
                      </div>
                      <p className="mt-1 text-[12px] leading-relaxed text-[#9EA4B5]">
                        {div.lastAction}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleDivision(div.id)}
                      className={`min-h-[36px] sm:min-h-[32px] rounded-md border px-3 font-mono text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                        div.active
                          ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                          : 'border-white/[0.1] bg-[#0B0D12] text-[#8E94A6] hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {div.active ? 'Active' : 'Standby'}
                    </button>
                  </div>

                  {/* Clean Tabular Telemetry Footer per Division */}
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-[#858B9D]">
                    <span>{div.battalionUnits} units</span>
                    <span aria-hidden="true" className="text-white/20">
                      ·
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-cyan-300">
                      <span>IQ {div.agentSkillScore}</span>
                      <span className="inline-block h-1 w-12 overflow-hidden rounded-full bg-white/[0.08]">
                        <span
                          className="block h-full bg-cyan-400/80"
                          style={{ width: `${Math.min(100, Math.round(div.agentSkillScore / 10))}%` }}
                        />
                      </span>
                    </span>
                    <span aria-hidden="true" className="text-white/20">
                      ·
                    </span>
                    <span className="text-emerald-300">-{div.oodGainContributedQ15} OOD</span>
                    <span aria-hidden="true" className="text-white/20">
                      ·
                    </span>
                    <span>{div.tasksCompleted} tasks</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'domains' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8E94A6]">
                <span>Select any domain to focus the next autonomous campaign.</span>
                {army.campaignFocus !== 'auto_weakest' && (
                  <button
                    type="button"
                    onClick={() => onChangeFocus('auto_weakest')}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-[#FF8C5A] whitespace-nowrap hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset to Auto Weakest</span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-white/[0.06]">
                {domainCoverage.map((d) => {
                  const isManualTarget = army.campaignFocus === d.id;
                  const isAutoTarget =
                    army.campaignFocus === 'auto_weakest' && weakest.domain === d.id;
                  const isTargeted = isManualTarget || isAutoTarget;
                  return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => onChangeFocus(d.id)}
                        className={`flex w-full items-center justify-between gap-2 sm:gap-4 rounded-md px-2 py-2.5 text-left transition-colors ${
                          isTargeted ? 'bg-[#FF5516]/[0.06]' : 'hover:bg-white/[0.03]'
                        }`}
                      >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-[13px] font-medium text-white">
                          {d.label}
                        </span>
                        {isTargeted && (
                          <span className="font-mono text-[10.5px] whitespace-nowrap shrink-0 text-[#FF8C5A]">
                            {isManualTarget ? 'Pinned Target' : 'Auto Weakest'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="hidden @[480px]:block h-1.5 w-24 overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className={`h-full ${isTargeted ? 'bg-[#FF5516]' : 'bg-cyan-400/70'}`}
                            style={{
                              width: `${Math.max(8, Math.round((d.count / maxDomainCount) * 100))}%`,
                            }}
                          />
                        </div>
                        <span className="font-mono text-[11px] tabular-nums whitespace-nowrap text-[#9EA4B5]">
                          {d.count} proofs · -{d.avgGain} OOD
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
              {STAGE_SEQUENCE.map((st, idx) => {
                const isActive = isDrafting && currentStageKey === st.key;
                const isCompleted = isDrafting && idx < currentStageIndex;
                return (
                  <div
                    key={st.key}
                    className={`flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0 ${
                      isActive ? 'text-white' : ''
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className={`mt-0.5 font-mono text-xs tabular-nums shrink-0 ${
                          isActive
                            ? 'font-semibold text-[#FF5516]'
                            : isCompleted
                              ? 'text-emerald-400'
                              : 'text-[#6D7384]'
                        }`}
                      >
                        {st.num}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-white">{st.title}</div>
                        <p className="mt-0.5 text-[12px] leading-relaxed text-[#9EA4B5]">
                          {st.detail}
                        </p>
                      </div>
                    </div>
                    {isActive ? (
                      <span className="shrink-0 font-mono text-[10.5px] whitespace-nowrap text-[#FF8C5A]">
                        Running
                      </span>
                    ) : isCompleted ? (
                      <span className="shrink-0 font-mono text-[10.5px] whitespace-nowrap text-emerald-400">
                        Verified
                      </span>
                    ) : null}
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
                army.logs.slice(0, 14).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-col gap-1 @[600px]:flex-row @[600px]:items-center @[600px]:justify-between @[600px]:gap-3 py-2.5 first:pt-0 last:pb-0 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[12px] font-medium text-cyan-300">
                        {entry.divisionName}
                      </div>
                      <div className="mt-0.5 text-[11.5px] leading-relaxed text-[#9EA4B5]">
                        {entry.summary}
                      </div>
                    </div>
                    <div className="shrink-0 font-mono text-[11px] tabular-nums whitespace-nowrap text-[#8E94A6]">
                      <span className="text-emerald-300">{entry.deltaLabel}</span>
                      <span aria-hidden="true" className="mx-1.5 text-white/20">
                        ·
                      </span>
                      <span>{formatRelativeSeconds(entry.timestampMs)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
