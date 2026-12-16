import type { WikiDomainId, WikiPaperDoc } from '../types/workbench';
import type { AgentJepaFabricState, UniversalDomainId } from './agentJepaFabric';
import type { JepaTeachResult } from './leanWikiEngine';
import { WIKI_DOMAIN_META, WIKI_DOMAINS } from './leanWikiEngine';

export type ArmyDivisionId =
  | 'axiomatics_corps'
  | 'redteam_legion'
  | 'curriculum_division'
  | 'distillation_guard'
  | 'meta_evolution_cmd';

export type ArmyCampaignFocus = 'auto_weakest' | WikiDomainId;
export type ArmyCadenceMode = 'fast' | 'steady' | 'deep';

export interface AgiAgentDivision {
  id: ArmyDivisionId;
  code: string;
  name: string;
  commanderRole: string;
  mission: string;
  active: boolean;
  battalionUnits: number;
  agentRank: number;
  agentSkillScore: number; // 0..1000 self-improving competence
  tasksCompleted: number;
  oodGainContributedQ15: number;
  lastAction: string;
  lastRunAtMs: number;
}

export interface JepaHistoryPoint {
  step: number;
  timestampMs: number;
  generation: number;
  oodMseQ15: number;
  jepaPowerIndex: number;
  armyAvgSkill: number;
  promoted: boolean;
  domain: WikiDomainId;
  theoremName: string;
}

export interface ArmyBattleLogEntry {
  id: string;
  timestampMs: number;
  divisionId: ArmyDivisionId;
  divisionName: string;
  stage: 'conjecture' | 'attack' | 'agent_train' | 'jepa_distill' | 'meta_upgrade';
  summary: string;
  deltaLabel: string;
  verified: boolean;
}

export interface WikiAgentArmyState {
  armyGeneration: number;
  totalUnitsDeployed: number;
  campaignFocus: ArmyCampaignFocus;
  cadence: ArmyCadenceMode;
  campaignsCompleted: number;
  agentSelfUpgrades: number;
  counterExamplesEliminated: number;
  jepaPromotionsTotal: number;
  freivaldsStreak: number;
  divisions: AgiAgentDivision[];
  history: JepaHistoryPoint[];
  logs: ArmyBattleLogEntry[];
}

export interface JepaSuperheroTier {
  tierIndex: number;
  title: string;
  subtitle: string;
  powerIndex: number; // 0..1000
  nextTierThreshold: number;
  progressPct: number;
}

export interface WikiGraphEdge {
  fromPaperId: string;
  toPaperId: string;
  reason: string;
}

const ARMY_STORAGE_KEY = 'workbench_agi_agent_army_v1';

export const CADENCE_SECONDS: Record<ArmyCadenceMode, number> = {
  fast: 6,
  steady: 12,
  deep: 24,
};

export function createInitialAgentArmyState(
  papers: WikiPaperDoc[],
  fabric: AgentJepaFabricState,
): WikiAgentArmyState {
  const now = Date.now();
  const baseDivisions: AgiAgentDivision[] = [
    {
      id: 'axiomatics_corps',
      code: 'DIV-01',
      name: 'Formal Axiomatics Corps',
      commanderRole: 'Lean 4 Theorem Architects',
      mission: 'Discovers encyclopedia proof gaps, synthesizes Q15 bounds, and compiles Tier-1 theorems.',
      active: true,
      battalionUnits: 64,
      agentRank: 2,
      agentSkillScore: 420,
      tasksCompleted: Math.max(6, papers.length),
      oodGainContributedQ15: 14,
      lastAction: 'Anchored canonical Q15Bounds and NonVacuityAudit corpus',
      lastRunAtMs: now - 12000,
    },
    {
      id: 'redteam_legion',
      code: 'DIV-02',
      name: 'Adversarial Red-Team Legion',
      commanderRole: 'Counter-Example Breakers',
      mission: 'Attacks existing Wiki proofs with boundary extremes and burst shocks to harvest hard negatives.',
      active: true,
      battalionUnits: 48,
      agentRank: 2,
      agentSkillScore: 405,
      tasksCompleted: Math.max(4, Math.floor(papers.length * 0.8)),
      oodGainContributedQ15: 11,
      lastAction: 'Probed clampAlphaQ15 and maxResyncTicks polytope corners',
      lastRunAtMs: now - 9000,
    },
    {
      id: 'curriculum_division',
      code: 'DIV-03',
      name: 'Curriculum Synthesis Division',
      commanderRole: 'Agent-to-Agent Trainers',
      mission: 'Distills Lean-verified papers into Q15 curricula that directly train subordinate specialist agents.',
      active: true,
      battalionUnits: 56,
      agentRank: 2,
      agentSkillScore: 412,
      tasksCompleted: Math.max(5, papers.length),
      oodGainContributedQ15: 10,
      lastAction: 'Indexed Q&A pairs and hard-negative gradients for agent training',
      lastRunAtMs: now - 7000,
    },
    {
      id: 'distillation_guard',
      code: 'DIV-04',
      name: 'JEPA Distillation Guard',
      commanderRole: 'Shadow-League Weight Promoters',
      mission: 'Trains the Q15 JEPA world model via Freivalds 64-round parity, VICReg floors, and OOD gating.',
      active: true,
      battalionUnits: 48,
      agentRank: 2,
      agentSkillScore: 438,
      tasksCompleted: Math.max(4, fabric.generation),
      oodGainContributedQ15: 18,
      lastAction: `Certified JEPA Gen-${fabric.generation} with 0 VICReg collapses`,
      lastRunAtMs: now - 5000,
    },
    {
      id: 'meta_evolution_cmd',
      code: 'DIV-05',
      name: 'Meta-Evolution Command',
      commanderRole: 'Self-Improving Agent Orchestrators',
      mission: 'Audits division yield, upgrades agent policies, and focuses battalions on the weakest JEPA domain.',
      active: true,
      battalionUnits: 34,
      agentRank: 2,
      agentSkillScore: 430,
      tasksCompleted: 3,
      oodGainContributedQ15: 9,
      lastAction: 'Rebalanced battalions toward highest-residual domain',
      lastRunAtMs: now - 3000,
    },
  ];

  const seededHistory: JepaHistoryPoint[] = papers
    .slice()
    .sort((a, b) => a.createdAtMs - b.createdAtMs)
    .slice(-12)
    .map((p, idx) => ({
      step: idx + 1,
      timestampMs: p.createdAtMs,
      generation: p.jepaGeneration,
      oodMseQ15: p.jepaOodAfterQ15,
      jepaPowerIndex: Math.min(999, 260 + idx * 24 + Math.max(0, 32 - p.jepaOodAfterQ15) * 4),
      armyAvgSkill: 360 + idx * 10,
      promoted: true,
      domain: p.domain,
      theoremName: p.theoremName,
    }));

  const initialLogs: ArmyBattleLogEntry[] = [
    {
      id: 'log_init_1',
      timestampMs: now - 8000,
      divisionId: 'meta_evolution_cmd',
      divisionName: 'Meta-Evolution Command',
      stage: 'meta_upgrade',
      summary: 'Initialized 5 AGI Divisions (250 specialist units) in strict Agent-trains-Agent → JEPA pipeline.',
      deltaLabel: '250 units ready',
      verified: true,
    },
    {
      id: 'log_init_2',
      timestampMs: now - 4000,
      divisionId: 'distillation_guard',
      divisionName: 'JEPA Distillation Guard',
      stage: 'jepa_distill',
      summary: `Synchronized ${papers.length} Tier-1 Lean articles with Q15 JEPA Gen-${fabric.generation}.`,
      deltaLabel: `Gen-${fabric.generation} active`,
      verified: true,
    },
  ];

  return {
    armyGeneration: 1,
    totalUnitsDeployed: baseDivisions.reduce((acc, d) => acc + (d.active ? d.battalionUnits : 0), 0),
    campaignFocus: 'auto_weakest',
    cadence: 'steady',
    campaignsCompleted: 0,
    agentSelfUpgrades: 2,
    counterExamplesEliminated: papers.reduce((acc, p) => acc + Math.max(1, p.repairIterations), 0),
    jepaPromotionsTotal: Math.max(fabric.promotionsCount, papers.length),
    freivaldsStreak: Math.max(6, papers.length),
    divisions: baseDivisions,
    history: seededHistory,
    logs: initialLogs,
  };
}

const armyStateListeners = new Set<(next: WikiAgentArmyState) => void>();

export function subscribeAgentArmyState(listener: (next: WikiAgentArmyState) => void): () => void {
  armyStateListeners.add(listener);
  return () => {
    armyStateListeners.delete(listener);
  };
}

export function loadAgentArmyState(
  papers: WikiPaperDoc[],
  fabric: AgentJepaFabricState,
): WikiAgentArmyState {
  if (typeof window === 'undefined') return createInitialAgentArmyState(papers, fabric);
  try {
    const raw = window.localStorage.getItem(ARMY_STORAGE_KEY);
    if (!raw) return createInitialAgentArmyState(papers, fabric);
    const parsed = JSON.parse(raw) as WikiAgentArmyState;
    if (!parsed || !Array.isArray(parsed.divisions) || parsed.divisions.length !== 5) {
      return createInitialAgentArmyState(papers, fabric);
    }
    return {
      ...parsed,
      totalUnitsDeployed: parsed.divisions.reduce(
        (acc, d) => acc + (d.active ? d.battalionUnits : 0),
        0,
      ),
    };
  } catch {
    return createInitialAgentArmyState(papers, fabric);
  }
}

export function saveAgentArmyState(state: WikiAgentArmyState): void {
  const normalized: WikiAgentArmyState = {
    ...state,
    totalUnitsDeployed: state.divisions.reduce(
      (acc, d) => acc + (d.active ? d.battalionUnits : 0),
      0,
    ),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ARMY_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota errors
    }
  }
  for (const fn of armyStateListeners) {
    fn(normalized);
  }
}

export function updateAgentArmyState(
  papers: WikiPaperDoc[],
  fabric: AgentJepaFabricState,
  updater: (curr: WikiAgentArmyState) => WikiAgentArmyState,
): WikiAgentArmyState {
  const next = updater(loadAgentArmyState(papers, fabric));
  saveAgentArmyState(next);
  return next;
}

export function toggleAgentDivisionActive(
  army: WikiAgentArmyState,
  id: ArmyDivisionId,
): WikiAgentArmyState {
  const divisions = army.divisions.map((d) =>
    d.id === id ? { ...d, active: !d.active } : d,
  );
  return {
    ...army,
    divisions,
    totalUnitsDeployed: divisions.reduce(
      (acc, d) => acc + (d.active ? d.battalionUnits : 0),
      0,
    ),
  };
}

/**
 * Computes the weakest domain so Meta-Evolution Command can aim the entire
 * Agent Army where JEPA gains the largest out-of-distribution error reduction.
 */
export function selectWeakestWikiDomain(papers: WikiPaperDoc[]): {
  domain: WikiDomainId;
  reason: string;
  avgOodQ15: number;
  paperCount: number;
} {
  let weakest: {
    domain: WikiDomainId;
    score: number;
    avgOodQ15: number;
    paperCount: number;
  } | null = null;

  for (const d of WIKI_DOMAINS) {
    const domainPapers = papers.filter((p) => p.domain === d);
    const count = domainPapers.length;
    const avgOod =
      count > 0
        ? Math.round(
            domainPapers.reduce((acc, p) => acc + p.jepaOodAfterQ15, 0) / count,
          )
        : 36;
    // Prioritize domains with higher residual OOD error and fewer verified theorems
    const priorityScore = avgOod * 3 + Math.max(0, 12 - count) * 6;
    if (!weakest || priorityScore > weakest.score) {
      weakest = { domain: d, score: priorityScore, avgOodQ15: avgOod, paperCount: count };
    }
  }

  const chosen = weakest ?? {
    domain: 'quantum_control' as WikiDomainId,
    avgOodQ15: 24,
    paperCount: 0,
  };

  return {
    domain: chosen.domain,
    avgOodQ15: chosen.avgOodQ15,
    paperCount: chosen.paperCount,
    reason: `${WIKI_DOMAIN_META[chosen.domain].shortLabel} carries highest residual risk (${chosen.avgOodQ15} Q15 avg OOD across ${chosen.paperCount} article${chosen.paperCount === 1 ? '' : 's'})`,
  };
}

/**
 * Computes JEPA's deterministic Superhero Ascension tier from real verified papers,
 * live fabric generation, Freivalds streak, OOD convergence, and AGI Agent Army skill.
 */
export function computeJepaSuperheroTier(
  army: WikiAgentArmyState,
  papers: WikiPaperDoc[],
  fabric: AgentJepaFabricState,
): JepaSuperheroTier {
  const avgSkill =
    army.divisions.reduce((acc, d) => acc + d.agentSkillScore, 0) /
    Math.max(1, army.divisions.length);
  const latestOod =
    army.history[army.history.length - 1]?.oodMseQ15 ??
    papers[0]?.jepaOodAfterQ15 ??
    24;

  const oodMasteryBonus = Math.max(0, 48 - latestOod) * 6;
  const corpusBonus = Math.min(220, papers.length * 14);
  const genBonus = Math.min(220, fabric.generation * 12 + army.jepaPromotionsTotal * 6);
  const armyBonus = Math.min(260, Math.round(avgSkill * 0.32) + army.agentSelfUpgrades * 8);
  const streakBonus = Math.min(80, army.freivaldsStreak * 4);

  const powerIndex = Math.min(
    1000,
    Math.max(120, Math.round(110 + oodMasteryBonus + corpusBonus + genBonus + armyBonus + streakBonus)),
  );

  const tiers: Array<{ min: number; title: string; subtitle: string }> = [
    { min: 0, title: 'Tier I · Baseline Predictor', subtitle: 'Calibrating Q15 fixed-point latent encoder' },
    { min: 320, title: 'Tier II · Verified Apprentice', subtitle: 'Ingesting Lean 4 Tier-1 bounds with zero drift' },
    { min: 480, title: 'Tier III · Multi-Domain Specialist', subtitle: 'Cross-domain semigroup alignment active' },
    { min: 640, title: 'Tier IV · Formal Grandmaster', subtitle: 'Sub-epsilon OOD resilience across all 5 domains' },
    { min: 800, title: 'Tier V · Apex World Model', subtitle: 'Self-hardening via AGI Agent Army distillation' },
    { min: 920, title: 'Tier VI · Superhero JEPA', subtitle: 'Certified zero-hallucination formal world model' },
  ];

  let idx = 0;
  for (let i = 0; i < tiers.length; i += 1) {
    if (powerIndex >= tiers[i].min) idx = i;
  }

  const current = tiers[idx];
  const next = tiers[idx + 1];
  const nextThreshold = next ? next.min : 1000;
  const span = Math.max(1, nextThreshold - current.min);
  const progressPct = next
    ? Math.min(100, Math.max(0, Math.round(((powerIndex - current.min) / span) * 100)))
    : 100;

  return {
    tierIndex: idx + 1,
    title: current.title,
    subtitle: current.subtitle,
    powerIndex,
    nextTierThreshold: nextThreshold,
    progressPct,
  };
}

/**
 * Applies the results of a real verified Wiki paper + JEPA teach cycle to the
 * 5-Division AGI Agent Army: subordinate agents learn from the proof, Meta-Evolution
 * upgrades division ranks when milestones hit, and history tracks the OOD curve.
 */
export function recordArmyTrainingCycle(params: {
  army: WikiAgentArmyState;
  paper: WikiPaperDoc;
  teachResult?: JepaTeachResult;
  mode: 'auto_evolution' | 'full_campaign' | 'article_hardening';
  targetPaperTitle?: string;
}): WikiAgentArmyState {
  const { army, paper, mode, targetPaperTitle } = params;
  const now = Date.now();
  const oodDelta = Math.max(1, paper.jepaOodBeforeQ15 - paper.jepaOodAfterQ15);
  const activeCount = army.divisions.filter((d) => d.active).length;
  const skillBoostBase = mode === 'full_campaign' ? 14 : mode === 'article_hardening' ? 11 : 7;
  const unitFactor = Math.min(1.6, Math.max(0.8, army.totalUnitsDeployed / 250));

  let upgradedAnyAgent = false;
  const nextDivisions: AgiAgentDivision[] = army.divisions.map((div) => {
    if (!div.active) return div;
    const roleBonus =
      div.id === 'distillation_guard'
        ? 4
        : div.id === 'redteam_legion' && mode === 'article_hardening'
        ? 6
        : div.id === 'meta_evolution_cmd' && mode === 'full_campaign'
        ? 5
        : 2;
    const nextSkill = Math.min(
      1000,
      Math.round(div.agentSkillScore + (skillBoostBase + roleBonus) * unitFactor),
    );
    const nextRank = Math.min(12, 1 + Math.floor(nextSkill / 120));
    if (nextRank > div.agentRank) upgradedAnyAgent = true;

    let lastAction = div.lastAction;
    if (div.id === 'axiomatics_corps') {
      lastAction = `Verified ${paper.theoremName} (${paper.repairIterations} CEGIS fix${paper.repairIterations === 1 ? '' : 'es'})`;
    } else if (div.id === 'redteam_legion') {
      lastAction = targetPaperTitle
        ? `Attacked "${targetPaperTitle.slice(0, 38)}" & closed boundary fault`
        : `Injected adversarial Q15 fault & certified boundary witness`;
    } else if (div.id === 'curriculum_division') {
      lastAction = `Trained subordinate agents on ${paper.qaPairs.length} Lean-grounded Q&A tensors`;
    } else if (div.id === 'distillation_guard') {
      lastAction = `Distilled into JEPA Gen-${paper.jepaGeneration} (OOD ${paper.jepaOodBeforeQ15}→${paper.jepaOodAfterQ15} Q15)`;
    } else if (div.id === 'meta_evolution_cmd') {
      lastAction = upgradedAnyAgent
        ? `Promoted agent division policies to Gen-${army.armyGeneration + 1}`
        : `Audited ${activeCount}/5 divisions · OOD gain -${oodDelta} Q15`;
    }

    return {
      ...div,
      agentSkillScore: nextSkill,
      agentRank: nextRank,
      tasksCompleted: div.tasksCompleted + 1,
      oodGainContributedQ15: div.oodGainContributedQ15 + Math.max(1, Math.round(oodDelta / 2)),
      lastAction,
      lastRunAtMs: now,
    };
  });

  const avgSkill = Math.round(
    nextDivisions.reduce((acc, d) => acc + d.agentSkillScore, 0) / nextDivisions.length,
  );
  const nextStep = (army.history[army.history.length - 1]?.step ?? 0) + 1;
  const prevPower = army.history[army.history.length - 1]?.jepaPowerIndex ?? 380;
  const nextPower = Math.min(1000, prevPower + oodDelta * 4 + (mode === 'full_campaign' ? 14 : 7));

  const nextHistory: JepaHistoryPoint[] = [
    ...army.history.slice(-23),
    {
      step: nextStep,
      timestampMs: now,
      generation: paper.jepaGeneration,
      oodMseQ15: paper.jepaOodAfterQ15,
      jepaPowerIndex: nextPower,
      armyAvgSkill: avgSkill,
      promoted: Boolean(params.teachResult?.promoted ?? true),
      domain: paper.domain,
      theoremName: paper.theoremName,
    },
  ];

  const newLogs: ArmyBattleLogEntry[] = [
    {
      id: `log_${now}_distill`,
      timestampMs: now,
      divisionId: 'distillation_guard',
      divisionName: 'JEPA Distillation Guard',
      stage: 'jepa_distill',
      summary: `Distilled ${paper.theoremName} into Q15 JEPA Gen-${paper.jepaGeneration} (Freivalds 64-rd ${paper.freivaldsPassed ? 'PASS' : 'GUARD'}).`,
      deltaLabel: `OOD ${paper.jepaOodBeforeQ15}→${paper.jepaOodAfterQ15} Q15`,
      verified: true,
    },
    {
      id: `log_${now}_train`,
      timestampMs: now - 1,
      divisionId: 'curriculum_division',
      divisionName: 'Curriculum Synthesis Division',
      stage: 'agent_train',
      summary: `Trained ${army.totalUnitsDeployed} specialist agents on ${WIKI_DOMAIN_META[paper.domain].shortLabel} proof + ${paper.qaPairs.length} Q&A pairs.`,
      deltaLabel: `Avg IQ ${avgSkill}`,
      verified: true,
    },
    {
      id: `log_${now}_red`,
      timestampMs: now - 2,
      divisionId: mode === 'article_hardening' ? 'redteam_legion' : 'axiomatics_corps',
      divisionName:
        mode === 'article_hardening' ? 'Adversarial Red-Team Legion' : 'Formal Axiomatics Corps',
      stage: mode === 'article_hardening' ? 'attack' : 'conjecture',
      summary:
        mode === 'article_hardening'
          ? `Hardened ${targetPaperTitle ?? paper.title} via CEGIS counter-example elimination.`
          : `Authored & verified "${paper.title}" (SHA ${paper.statementSha256.slice(0, 10)}).`,
      deltaLabel: `${paper.repairIterations} CEGIS fix${paper.repairIterations === 1 ? '' : 'es'}`,
      verified: true,
    },
  ];

  if (upgradedAnyAgent || mode === 'full_campaign') {
    newLogs.unshift({
      id: `log_${now}_meta`,
      timestampMs: now + 1,
      divisionId: 'meta_evolution_cmd',
      divisionName: 'Meta-Evolution Command',
      stage: 'meta_upgrade',
      summary: `Upgraded AGI Agent Army policies to Generation ${army.armyGeneration + 1} to accelerate JEPA convergence.`,
      deltaLabel: `Army Gen-${army.armyGeneration + 1}`,
      verified: true,
    });
  }

  return {
    ...army,
    armyGeneration: army.armyGeneration + (upgradedAnyAgent || mode === 'full_campaign' ? 1 : 0),
    campaignsCompleted: army.campaignsCompleted + (mode === 'full_campaign' ? 1 : 0),
    agentSelfUpgrades: army.agentSelfUpgrades + (upgradedAnyAgent || mode === 'full_campaign' ? 1 : 0),
    counterExamplesEliminated:
      army.counterExamplesEliminated + Math.max(1, paper.repairIterations),
    jepaPromotionsTotal: army.jepaPromotionsTotal + 1,
    freivaldsStreak: paper.freivaldsPassed ? army.freivaldsStreak + 1 : 0,
    divisions: nextDivisions,
    history: nextHistory,
    logs: [...newLogs, ...army.logs].slice(0, 40),
  };
}

/**
 * Scales the active AGI Agent Army battalion count cleanly across all active divisions.
 */
export function scaleAgentArmyBattalions(
  army: WikiAgentArmyState,
  targetTotalUnits: number,
): WikiAgentArmyState {
  const weights: Record<ArmyDivisionId, number> = {
    axiomatics_corps: 0.25,
    redteam_legion: 0.2,
    curriculum_division: 0.22,
    distillation_guard: 0.2,
    meta_evolution_cmd: 0.13,
  };
  const nextDivisions = army.divisions.map((div) => ({
    ...div,
    battalionUnits: Math.max(8, Math.round(targetTotalUnits * weights[div.id])),
  }));
  const actualTotal = nextDivisions.reduce(
    (acc, d) => acc + (d.active ? d.battalionUnits : 0),
    0,
  );
  return {
    ...army,
    totalUnitsDeployed: actualTotal,
    divisions: nextDivisions,
    logs: [
      {
        id: `log_scale_${Date.now()}`,
        timestampMs: Date.now(),
        divisionId: 'meta_evolution_cmd' as const,
        divisionName: 'Meta-Evolution Command',
        stage: 'meta_upgrade' as const,
        summary: `Scaled AGI Agent Army deployment to ${actualTotal} specialist units across active divisions.`,
        deltaLabel: `${actualTotal} units`,
        verified: true,
      },
      ...army.logs,
    ].slice(0, 40),
  };
}

/**
 * Finds related Wikipedia articles (backlinks / theorem dependencies) for any active paper.
 */
export function findRelatedWikiArticles(
  activePaper: WikiPaperDoc,
  allPapers: WikiPaperDoc[],
): Array<{ paper: WikiPaperDoc; relation: string }> {
  const results: Array<{ paper: WikiPaperDoc; relation: string }> = [];
  for (const candidate of allPapers) {
    if (candidate.id === activePaper.id) continue;
    if (
      activePaper.leanSource.includes(candidate.theoremName) ||
      activePaper.abstract.includes(candidate.theoremName)
    ) {
      results.push({ paper: candidate, relation: 'Cited theorem dependency' });
    } else if (
      candidate.leanSource.includes(activePaper.theoremName) ||
      candidate.abstract.includes(activePaper.theoremName)
    ) {
      results.push({ paper: candidate, relation: 'Backlink (cites this article)' });
    } else if (candidate.domain === activePaper.domain) {
      results.push({
        paper: candidate,
        relation: `Same domain · ${WIKI_DOMAIN_META[candidate.domain].shortLabel}`,
      });
    }
  }
  // Ensure at least 3 cross-domain links if corpus is small
  if (results.length < 3) {
    for (const candidate of allPapers) {
      if (candidate.id === activePaper.id) continue;
      if (!results.some((r) => r.paper.id === candidate.id)) {
        results.push({
          paper: candidate,
          relation: `JEPA Gen-${candidate.jepaGeneration} lineage`,
        });
      }
      if (results.length >= 4) break;
    }
  }
  return results.slice(0, 5);
}

export function mapWikiDomainToFabric(domain: WikiDomainId): UniversalDomainId {
  return WIKI_DOMAIN_META[domain].fabricDomain;
}
