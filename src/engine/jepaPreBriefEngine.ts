import type {
  ChatKnowledgeAttachment,
  GateEnvelope,
  SavedResearchReport,
  WikiDomainId,
  WikiPaperDoc,
} from '../types/workbench';
import type { AgentJepaFabricState, UniversalDomainId } from './agentJepaFabric';
import type { JepaWorldModelState } from './jepaEngine';
import type {
  KnowledgeGraph,
  GraphContradiction as KnowledgeContradiction,
  GraphGap as KnowledgeGap,
} from './knowledgeGraphEngine';
import { WIKI_DOMAIN_META, WIKI_DOMAINS } from './leanWikiEngine';

export type JepaPreBriefStrategy =
  | 'novel_gap'
  | 'contradiction_audit'
  | 'extend_verified'
  | 'cross_domain_bridge';

export interface JepaMatchedPaper {
  paper: WikiPaperDoc;
  score: number;
  reason: string;
}

export interface JepaMatchedReport {
  report: SavedResearchReport;
  score: number;
}

export interface JepaPreBrief {
  query: string;
  primaryDomain: WikiDomainId;
  secondaryDomain: WikiDomainId | null;
  domainLabel: string;
  strategy: JepaPreBriefStrategy;
  strategyLabel: string;
  coveragePct: number;
  noveltyScoreQ15: number;
  expectedOodGainQ15: number;
  latentAlignmentPct: number;
  matchedPapers: JepaMatchedPaper[];
  matchedReports: JepaMatchedReport[];
  relevantContradictions: KnowledgeContradiction[];
  relevantGaps: KnowledgeGap[];
  keyConstraints: string[];
  enrichedPrompt: string;
  suggestedFollowupChips: string[];
  attachments: ChatKnowledgeAttachment[];
}

const DOMAIN_KEYWORDS: Record<WikiDomainId, string[]> = {
  q15_core: [
    'q15',
    'fixed-point',
    'fixed point',
    'overflow',
    'saturating',
    'clamp',
    'ibp',
    'interval bound',
    'freivalds',
    'sealed',
    'sha-256',
    'lean',
    'invariant',
    'envelope',
    'residual',
    'benford',
    'axiom',
    'determinis',
  ],
  quantum_control: [
    'qubit',
    'qec',
    'surface code',
    'heavy-hex',
    'heavy hex',
    'stabilizer',
    'syndrome',
    'qldpc',
    'coupler',
    'crosstalk',
    't1',
    't2',
    'fidelity',
    'gate',
    'qasm',
    'openqasm',
    'qpu',
    'transmon',
    'trapped ion',
    'qccd',
    'neutral atom',
    'chip',
    'lattice',
    'cryo',
    'frequency collision',
  ],
  dynamical_physics: [
    'dynamical',
    'semigroup',
    'rollout',
    'oscillator',
    'flux',
    'plasma',
    'turbulence',
    'lyapunov',
    'hamiltonian',
    'attractor',
    'trajectory',
    'pde',
    'ode',
    'entropy',
    'ergodic',
    'thermal',
  ],
  robotics_control: [
    'robot',
    'actuator',
    'torque',
    'kinematic',
    'contact',
    'latency',
    'closed-loop',
    'closed loop',
    'mpc',
    'cbf',
    'safety filter',
    'control barrier',
    'jitter',
    'policy',
    'rl',
  ],
  materials_lattice: [
    'material',
    'crystal',
    'phonon',
    'strain',
    'anneal',
    'silicon',
    'josephson',
    'substrate',
    'rna',
    'mrna',
    'codon',
    'fold',
    'utr',
    'ribosome',
    'motif',
    'oxide',
    'dielectric',
    'chiplet',
  ],
};

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_+.-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

function hashSeedQ15(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 32768;
}

export function classifyQueryDomains(query: string): {
  primary: WikiDomainId;
  secondary: WikiDomainId | null;
  scores: Record<WikiDomainId, number>;
} {
  const lower = query.toLowerCase();
  const scores: Record<WikiDomainId, number> = {
    q15_core: 0,
    quantum_control: 0,
    dynamical_physics: 0,
    robotics_control: 0,
    materials_lattice: 0,
  };

  for (const domain of WIKI_DOMAINS) {
    for (const kw of DOMAIN_KEYWORDS[domain]) {
      if (lower.includes(kw)) {
        scores[domain] += kw.includes(' ') ? 3 : 2;
      }
    }
  }

  // Fallback tie-breaker using deterministic projection if query has no explicit domain keywords
  const sorted = [...WIKI_DOMAINS].sort((a, b) => scores[b] - scores[a]);
  const topScore = scores[sorted[0]];
  if (topScore === 0) {
    return { primary: 'quantum_control', secondary: 'q15_core', scores };
  }
  const second = scores[sorted[1]] >= 2 ? sorted[1] : null;
  return { primary: sorted[0], secondary: second, scores };
}

export function scoreTextOverlap(queryTokens: string[], targetText: string): number {
  if (queryTokens.length === 0) return 0;
  const hay = targetText.toLowerCase();
  let hits = 0;
  for (const tok of queryTokens) {
    if (hay.includes(tok)) hits += 1;
  }
  return hits / Math.max(1, Math.min(8, queryTokens.length));
}

export function buildJepaPreBrief(params: {
  query: string;
  papers: WikiPaperDoc[];
  savedReports?: SavedResearchReport[];
  knowledgeGraph?: KnowledgeGraph | null;
  fabric: AgentJepaFabricState;
  jepaState: JepaWorldModelState;
  envelope: GateEnvelope;
}): JepaPreBrief {
  const cleanQuery = params.query.trim();
  const tokens = tokenize(cleanQuery);
  const { primary, secondary } = classifyQueryDomains(cleanQuery);

  // Encode query deterministically into 8D Q15 latent vector and measure cosine similarity against live JEPA online encoder
  const queryVec = new Array<number>(8);
  const seed = hashSeedQ15(cleanQuery || 'workbenchq');
  let dot = 0;
  let normQ = 0;
  let normEnc = 0;
  for (let d = 0; d < 8; d += 1) {
    const tokenContrib =
      tokens.length > 0
        ? tokens[d % tokens.length].charCodeAt(0) * 180
        : 4096;
    const domainBias = primary === WIKI_DOMAINS[d % WIKI_DOMAINS.length] ? 6144 : 2048;
    const qv = ((seed + tokenContrib + domainBias + d * 977) % 16384) + 8192;
    queryVec[d] = qv;
    const ew = params.fabric.onlineEncQ15[d] ?? params.jepaState.onlineEncoderWeightsQ15[d] ?? 16384;
    dot += qv * ew;
    normQ += qv * qv;
    normEnc += ew * ew;
  }
  const cos = dot / Math.max(1, Math.sqrt(normQ) * Math.sqrt(normEnc));
  const latentAlignmentPct = Number(
    Math.min(99.4, Math.max(48.0, cos * 92 + (params.jepaState.latentCosinePct - 85) * 0.25)).toFixed(1),
  );

  // Match Wiki Papers
  const matchedPapers: JepaMatchedPaper[] = params.papers
    .map((paper) => {
      const hay = `${paper.title} ${paper.abstract} ${paper.theoremName} ${paper.methodology}`;
      const lexical = scoreTextOverlap(tokens, hay);
      const domainBoost =
        paper.domain === primary ? 0.34 : secondary && paper.domain === secondary ? 0.16 : 0;
      const oodGain = Math.max(0, paper.jepaOodBeforeQ15 - paper.jepaOodAfterQ15);
      const score = Number((lexical * 0.66 + domainBoost + Math.min(0.12, oodGain / 250)).toFixed(3));
      const reason =
        lexical >= 0.35
          ? `Direct lexical & theorem overlap (${WIKI_DOMAIN_META[paper.domain].shortLabel})`
          : paper.domain === primary
          ? `Same JEPA domain prior (${WIKI_DOMAIN_META[paper.domain].shortLabel})`
          : `Cross-domain bound (${paper.theoremName})`;
      return { paper, score, reason };
    })
    .filter((entry) => entry.score >= 0.22)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  // Match Saved Reports
  const matchedReports: JepaMatchedReport[] = (params.savedReports ?? [])
    .map((report) => {
      const hay = `${report.title} ${report.prompt} ${report.reportMarkdown.slice(0, 800)}`;
      const score = Number(scoreTextOverlap(tokens, hay).toFixed(3));
      return { report, score };
    })
    .filter((entry) => entry.score >= 0.28)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);

  // Match Knowledge Graph contradictions and gaps
  const allContradictions = params.knowledgeGraph?.contradictions ?? [];
  const relevantContradictions = allContradictions
    .filter((c) => {
      const overlap = scoreTextOverlap(tokens, `${c.title} ${c.detail} ${c.suggestedTopic}`);
      return overlap >= 0.2 || c.suggestedTopic.toLowerCase().includes(WIKI_DOMAIN_META[primary].shortLabel.toLowerCase());
    })
    .slice(0, 2);

  const allGaps = params.knowledgeGraph?.gaps ?? [];
  const relevantGaps = allGaps
    .filter((g) => g.domain === primary || (secondary !== null && g.domain === secondary))
    .slice(0, 2);

  const domainPaperCount = params.papers.filter((p) => p.domain === primary).length;
  const topPaperScore = matchedPapers[0]?.score ?? 0;
  const coveragePct = Math.round(
    Math.min(
      96,
      Math.max(8, domainPaperCount * 14 + topPaperScore * 45 + (matchedReports.length > 0 ? 12 : 0)),
    ),
  );

  // Higher novelty when fewer matching papers exist or open contradictions/gaps are present
  const rawNovelty = Math.round(
    Math.max(
      12,
      Math.min(
        480,
        (1 - Math.min(0.9, topPaperScore)) * 240 +
          relevantContradictions.length * 85 +
          relevantGaps.length * 60 +
          (params.jepaState.latentEnergyQ15 >> 4),
      ),
    ),
  );
  const expectedOodGainQ15 = Math.max(
    4,
    Math.round(rawNovelty * (relevantContradictions.length > 0 ? 0.24 : 0.16)),
  );

  let strategy: JepaPreBriefStrategy = 'extend_verified';
  let strategyLabel = 'Extend Verified Foundation';
  if (relevantContradictions.length > 0) {
    strategy = 'contradiction_audit';
    strategyLabel = 'Resolve Open Graph Contradiction';
  } else if (coveragePct < 38 || relevantGaps.length > 0) {
    strategy = 'novel_gap';
    strategyLabel = 'Target Unexplored Graph Gap';
  } else if (secondary !== null) {
    strategy = 'cross_domain_bridge';
    strategyLabel = `Bridge ${WIKI_DOMAIN_META[primary].shortLabel} × ${WIKI_DOMAIN_META[secondary].shortLabel}`;
  }

  const keyConstraints: string[] = [
    `Live Q15 GateEnvelope: epsQ15=${params.envelope.epsQ15}, clampAlpha=${params.envelope.clampAlphaQ15 ?? 12288}, maxSqErr=${params.envelope.maxSqErrQ15 ?? 2048}, resync=${params.envelope.maxResyncTicks}t`,
    `JEPA State: Gen #${params.fabric.generation} (${params.fabric.domainId}), latent cosine ${params.jepaState.latentCosinePct.toFixed(1)}%, OOD pass ${params.fabric.lastLeagueReport?.oodPassRatePct ?? 100}%`,
  ];

  if (matchedPapers.length > 0) {
    keyConstraints.push(
      `Existing Theorems: ${matchedPapers.map((m) => `${m.paper.theoremName} [${m.paper.statementSha256.slice(0, 8)}]`).join(', ')}`,
    );
  }
  if (relevantContradictions.length > 0) {
    keyConstraints.push(`Open Contradiction: ${relevantContradictions[0].title}`);
  }
  if (relevantGaps.length > 0) {
    keyConstraints.push(`Graph Coverage Gap: ${relevantGaps[0].reason}`);
  }

  const enrichedLines = [
    cleanQuery,
    '',
    '---',
    `[JEPA Pre-Flight Priors · Gen #${params.fabric.generation} · ${WIKI_DOMAIN_META[primary].label} · Strategy: ${strategyLabel}]`,
    ...keyConstraints.map((c) => `- ${c}`),
    matchedPapers.length > 0
      ? '- Requirement: Build strictly on top of the cited Lean 4 theorems above without re-deriving settled Q15 bounds; output testable OpenQASM 3.0 / Lean 4 inequalities or chip-level tradeoffs.'
      : '- Requirement: Establish concrete falsifiable bounds, Lean 4 invariant candidates, and Q15 / hardware error budgets addressing this graph gap.',
  ];
  const enrichedPrompt = cleanQuery ? enrichedLines.join('\n') : '';

  const suggestedFollowupChips: string[] = [];
  if (relevantContradictions.length > 0) {
    suggestedFollowupChips.push(`Audit contradiction: ${relevantContradictions[0].title.slice(0, 56)}`);
  }
  if (matchedPapers[0]) {
    suggestedFollowupChips.push(
      `Stress-test ${matchedPapers[0].paper.theoremName} under tighter epsQ15`,
    );
  }
  if (secondary) {
    suggestedFollowupChips.push(
      `Connect ${WIKI_DOMAIN_META[primary].shortLabel} bounds to ${WIKI_DOMAIN_META[secondary].shortLabel}`,
    );
  } else {
    suggestedFollowupChips.push(
      `Derive a new Lean 4 theorem & OpenQASM benchmark in ${WIKI_DOMAIN_META[primary].shortLabel}`,
    );
  }

  const attachments: ChatKnowledgeAttachment[] = matchedPapers.slice(0, 2).map((m) => ({
    kind: 'wiki',
    id: m.paper.id,
    title: m.paper.title,
    domain: m.paper.domain,
    theoremName: m.paper.theoremName,
    statementSha256: m.paper.statementSha256,
    summary: m.paper.abstract.slice(0, 420),
    citationsCount: m.paper.citationsCount,
  }));

  return {
    query: cleanQuery,
    primaryDomain: primary,
    secondaryDomain: secondary,
    domainLabel: WIKI_DOMAIN_META[primary].label,
    strategy,
    strategyLabel,
    coveragePct,
    noveltyScoreQ15: rawNovelty,
    expectedOodGainQ15,
    latentAlignmentPct,
    matchedPapers,
    matchedReports,
    relevantContradictions,
    relevantGaps,
    keyConstraints,
    enrichedPrompt,
    suggestedFollowupChips: suggestedFollowupChips.slice(0, 3),
    attachments,
  };
}

export function matchJepaLeanDraftSuggestion(params: {
  papers: WikiPaperDoc[];
  knowledgeGraph?: KnowledgeGraph | null;
  envelope: GateEnvelope;
}): {
  title: string;
  domain: WikiDomainId;
  leanSource: string;
  reason: string;
} {
  const contradiction = params.knowledgeGraph?.contradictions[0];
  const gap = params.knowledgeGraph?.gaps[0];
  const targetDomain: WikiDomainId = gap?.domain ?? 'quantum_control';
  const eps = params.envelope.epsQ15;
  const alpha = params.envelope.clampAlphaQ15 ?? 12288;
  const driftCap = params.envelope.subEpsDriftCapQ15 ?? Math.max(256, eps * 4);
  const resync = Math.max(1, params.envelope.maxResyncTicks);

  if (contradiction) {
    const cleanThm = contradiction.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 38);
    return {
      title: `Contradiction Resolution: ${contradiction.title.slice(0, 72)}`,
      domain: targetDomain,
      reason: `Targeting open graph contradiction (${contradiction.title})`,
      leanSource: `import Library.Core.Q15Bounds
open WorkBenchQ.Core

theorem reconcile_${cleanThm || 'graph_invariant'} :
    envelopeValid {
      epsQ15 := ${eps},
      maxSqErrQ15 := ${params.envelope.maxSqErrQ15 ?? 2048},
      minMarginQ15 := ${params.envelope.minMarginQ15 ?? 512},
      clampAlphaQ15 := ${alpha},
      subEpsDriftCapQ15 := ${driftCap},
      maxResyncTicks := ${resync}
    } := by
  decide`,
    };
  }

  return {
    title: `JEPA Gap Theorem: ${WIKI_DOMAIN_META[targetDomain].label}`,
    domain: targetDomain,
    reason: gap ? gap.reason : `Strengthening ${WIKI_DOMAIN_META[targetDomain].shortLabel} coverage`,
    leanSource: `import Library.Core.Q15Bounds
open WorkBenchQ.Core

theorem jepa_gap_${targetDomain}_envelope_bound :
    envelopeValid {
      epsQ15 := ${eps},
      maxSqErrQ15 := ${params.envelope.maxSqErrQ15 ?? 2048},
      minMarginQ15 := ${params.envelope.minMarginQ15 ?? 512},
      clampAlphaQ15 := ${alpha},
      subEpsDriftCapQ15 := ${driftCap},
      maxResyncTicks := ${resync}
    } := by
  decide`,
  };
}
