/**
 * Living knowledge graph for the Knowledge Studio.
 *
 * Everything here is local and deterministic: it reads the papers and reports
 * already in the vault and derives links, contradictions, coverage gaps,
 * claim-level confidence and re-verification staleness. No network calls and no
 * model involved, so it costs nothing and never sends a user's work anywhere.
 */
import type { GateEnvelope, SavedResearchReport, WikiDomainId, WikiPaperDoc } from '../types/workbench.ts';
import { WIKI_DOMAIN_META, WIKI_DOMAINS } from './leanWikiEngine.ts';

/* ------------------------------------------------------------------ *
 * Graph
 * ------------------------------------------------------------------ */

export type GraphNodeKind = 'paper' | 'report' | 'domain';

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  domain?: WikiDomainId;
  /** Verified articles carry their theorem; reports carry their citation count. */
  detail: string;
  weight: number;
}

export type GraphRelation = 'in_domain' | 'derived_from' | 'shares_theorem' | 'contradicts';

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  relation: GraphRelation;
}

export interface GraphContradiction {
  id: string;
  title: string;
  detail: string;
  nodeIds: string[];
  /** A ready-made mission topic that would settle it. */
  suggestedTopic: string;
}

export interface GraphGap {
  domain: WikiDomainId;
  label: string;
  papers: number;
  reason: string;
  suggestedTopic: string;
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  contradictions: GraphContradiction[];
  gaps: GraphGap[];
  domainCounts: Record<string, number>;
}

/** Pull `name <= 123` / `name = 123` style claims out of prose so two papers can be compared. */
function extractNumericClaims(text: string): Map<string, number> {
  const out = new Map<string, number>();
  const re = /\b([a-zA-Z][a-zA-Z0-9_]{2,28})\s*(?:=|==|<=|≤|:=)\s*(-?\d+(?:\.\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const key = m[1].toLowerCase();
    const value = Number(m[2]);
    if (!Number.isFinite(value)) continue;
    if (!out.has(key)) out.set(key, value);
  }
  return out;
}

const CLAIM_KEYS_WORTH_COMPARING = /q15|eps|alpha|margin|drift|bound|tick|cap|ood/i;

export function buildKnowledgeGraph(
  papers: WikiPaperDoc[],
  reports: SavedResearchReport[],
  lineage: Record<string, string>,
): KnowledgeGraph {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const domainCounts: Record<string, number> = {};

  for (const domain of WIKI_DOMAINS) {
    domainCounts[domain] = 0;
  }

  for (const p of papers) {
    domainCounts[p.domain] = (domainCounts[p.domain] ?? 0) + 1;
    nodes.push({
      id: `paper:${p.id}`,
      kind: 'paper',
      label: p.title,
      domain: p.domain,
      detail: `${p.theoremName} · Gen ${p.jepaGeneration}`,
      weight: 1 + Math.min(6, p.citationsCount),
    });
  }

  for (const r of reports) {
    nodes.push({
      id: `report:${r.id}`,
      kind: 'report',
      label: r.title,
      detail: `${r.citations?.length ?? 0} source(s)`,
      weight: 1 + Math.min(4, r.citations?.length ?? 0),
    });
  }

  for (const domain of WIKI_DOMAINS) {
    if ((domainCounts[domain] ?? 0) === 0) continue;
    nodes.push({
      id: `domain:${domain}`,
      kind: 'domain',
      label: WIKI_DOMAIN_META[domain].label,
      domain,
      detail: `${domainCounts[domain]} verified`,
      weight: 2 + Math.min(8, domainCounts[domain]),
    });
  }

  for (const p of papers) {
    if ((domainCounts[p.domain] ?? 0) > 0) {
      edges.push({
        id: `e_dom_${p.id}`,
        source: `paper:${p.id}`,
        target: `domain:${p.domain}`,
        relation: 'in_domain',
      });
    }
  }

  // report -> paper lineage recorded when a report was certified
  for (const [reportId, paperId] of Object.entries(lineage)) {
    const hasReport = reports.some((r) => r.id === reportId || r.interactionId === reportId);
    const hasPaper = papers.some((p) => p.id === paperId);
    if (!hasReport || !hasPaper) continue;
    const reportNode = reports.find((r) => r.id === reportId || r.interactionId === reportId)!;
    edges.push({
      id: `e_lin_${reportId}_${paperId}`,
      source: `report:${reportNode.id}`,
      target: `paper:${paperId}`,
      relation: 'derived_from',
    });
  }

  // Papers proving the same theorem name are linked, and flagged when the
  // statement hash differs — the same name cannot have two statements.
  const contradictions: GraphContradiction[] = [];
  const byTheorem = new Map<string, WikiPaperDoc[]>();
  for (const p of papers) {
    const key = p.theoremName.trim().toLowerCase();
    if (!key) continue;
    (byTheorem.get(key) ?? byTheorem.set(key, []).get(key)!).push(p);
  }
  for (const [theorem, group] of byTheorem) {
    if (group.length < 2) continue;
    for (let i = 1; i < group.length; i += 1) {
      const a = group[i - 1];
      const b = group[i];
      const differs = a.statementSha256 !== b.statementSha256;
      edges.push({
        id: `e_thm_${a.id}_${b.id}`,
        source: `paper:${a.id}`,
        target: `paper:${b.id}`,
        relation: differs ? 'contradicts' : 'shares_theorem',
      });
      if (differs) {
        contradictions.push({
          id: `c_thm_${a.id}_${b.id}`,
          title: `Two statements share the theorem name \`${group[0].theoremName}\``,
          detail: `"${a.title}" commits to ${a.statementSha256.slice(0, 10)}… and "${b.title}" to ${b.statementSha256.slice(0, 10)}…. One name cannot carry two statements — rename one or retire the weaker proof.`,
          nodeIds: [`paper:${a.id}`, `paper:${b.id}`],
          suggestedTopic: `Reconcile the two statements published under ${theorem}`,
        });
      }
    }
  }

  // Numeric claims that disagree across papers in the same domain.
  const claimIndex = new Map<string, Array<{ paper: WikiPaperDoc; value: number }>>();
  for (const p of papers) {
    const text = `${p.abstract} ${p.summaryPoints.join(' ')} ${p.methodology}`;
    for (const [key, value] of extractNumericClaims(text)) {
      if (!CLAIM_KEYS_WORTH_COMPARING.test(key)) continue;
      const bucket = `${p.domain}::${key}`;
      (claimIndex.get(bucket) ?? claimIndex.set(bucket, []).get(bucket)!).push({ paper: p, value });
    }
  }
  for (const [bucket, entries] of claimIndex) {
    if (entries.length < 2) continue;
    const values = entries.map((e) => e.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    if (min === max) continue;
    // Only flag a real disagreement, not two different measurements.
    if (max - min < Math.max(1, Math.abs(min) * 0.25)) continue;
    const [, key] = bucket.split('::');
    const low = entries.find((e) => e.value === min)!;
    const high = entries.find((e) => e.value === max)!;
    if (low.paper.id === high.paper.id) continue;
    const domain = low.paper.domain;
    contradictions.push({
      id: `c_num_${bucket}`,
      title: `\`${key}\` is claimed as ${min} and ${max} in ${WIKI_DOMAIN_META[domain].label}`,
      detail: `"${low.paper.title}" states ${key} = ${min}; "${high.paper.title}" states ${key} = ${max}. Both are Tier-1 verified, so they are proving different things under the same label.`,
      nodeIds: [`paper:${low.paper.id}`, `paper:${high.paper.id}`],
      suggestedTopic: `Settle the ${key} bound for ${WIKI_DOMAIN_META[domain].label}`,
    });
    edges.push({
      id: `e_num_${bucket}`,
      source: `paper:${low.paper.id}`,
      target: `paper:${high.paper.id}`,
      relation: 'contradicts',
    });
  }

  // Coverage gaps: domains with nothing, or well below the median.
  const counts = WIKI_DOMAINS.map((d) => domainCounts[d] ?? 0);
  const sorted = counts.slice().sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const gaps: GraphGap[] = [];
  for (const domain of WIKI_DOMAINS) {
    const n = domainCounts[domain] ?? 0;
    if (n === 0) {
      gaps.push({
        domain,
        label: WIKI_DOMAIN_META[domain].label,
        papers: 0,
        reason: 'No verified article yet — JEPA has nothing to learn from in this domain.',
        suggestedTopic: `Establish a first Tier-1 bound for ${WIKI_DOMAIN_META[domain].label}`,
      });
    } else if (median >= 2 && n < Math.ceil(median / 2)) {
      gaps.push({
        domain,
        label: WIKI_DOMAIN_META[domain].label,
        papers: n,
        reason: `Only ${n} article(s) against a library median of ${median}.`,
        suggestedTopic: `Deepen ${WIKI_DOMAIN_META[domain].label} coverage beyond the existing ${n} result(s)`,
      });
    }
  }

  return { nodes, edges, contradictions, gaps, domainCounts };
}

/* ------------------------------------------------------------------ *
 * Claim-level confidence
 * ------------------------------------------------------------------ */

export type ClaimConfidence = 'proved' | 'checked' | 'sourced' | 'asserted';

export interface ScoredClaim {
  text: string;
  confidence: ClaimConfidence;
  /** Why it earned that badge — shown on hover and under the claim. */
  basis: string;
  /** A citation URL when the claim traces to one. */
  sourceUrl?: string;
  sourceTitle?: string;
}

export const CLAIM_CONFIDENCE_META: Record<
  ClaimConfidence,
  { label: string; tone: 'positive' | 'neutral' | 'warning'; order: number }
> = {
  proved: { label: 'Proved', tone: 'positive', order: 0 },
  checked: { label: 'Checked', tone: 'positive', order: 1 },
  sourced: { label: 'Sourced', tone: 'neutral', order: 2 },
  asserted: { label: 'Asserted', tone: 'warning', order: 3 },
};

/**
 * Grade each claim by what can actually back it:
 * proved  — names the theorem this article certifies;
 * checked — every number in it appears in the verified Lean source;
 * sourced — matches a cited source's title;
 * asserted — nothing local backs it, so it is marked as prose.
 */
export function scoreClaims(
  paper: WikiPaperDoc,
  citations: Array<{ title: string; url: string }> = [],
): ScoredClaim[] {
  const lean = `${paper.leanSource}\n${paper.witnessSource}`.toLowerCase();
  const theorem = paper.theoremName.toLowerCase();

  return paper.summaryPoints.map((text) => {
    const lower = text.toLowerCase();

    if (theorem && lower.includes(theorem)) {
      return {
        text,
        confidence: 'proved' as const,
        basis: `Names \`${paper.theoremName}\`, the theorem this article certifies under Tier-1 axioms.`,
      };
    }

    const numbers = text.match(/-?\d[\d,_.]*/g) ?? [];
    const normalised = numbers.map((n) => n.replace(/[,_]/g, ''));
    if (normalised.length > 0 && normalised.every((n) => lean.includes(n))) {
      return {
        text,
        confidence: 'checked' as const,
        basis: `Every figure in this claim (${normalised.slice(0, 3).join(', ')}) appears in the verified Lean source.`,
      };
    }

    const words = lower.split(/[^a-z0-9]+/).filter((w) => w.length >= 5);
    const match = citations.find((c) => {
      const title = c.title.toLowerCase();
      return words.filter((w) => title.includes(w)).length >= 2;
    });
    if (match) {
      return {
        text,
        confidence: 'sourced' as const,
        basis: `Traced to a cited source: ${match.title}`,
        sourceUrl: match.url,
        sourceTitle: match.title,
      };
    }

    return {
      text,
      confidence: 'asserted' as const,
      basis: 'Nothing in the proof or the citations backs this sentence directly — treat it as summary prose.',
    };
  });
}

/* ------------------------------------------------------------------ *
 * Re-verification: which articles were checked against which envelope
 * ------------------------------------------------------------------ */

const ENV_RECORD_KEY = 'wbq_paper_envelope_v1';

/** Short, stable fingerprint of the envelope an article was certified under. */
export function envelopeFingerprint(envelope: GateEnvelope): string {
  const parts = [
    envelope.epsQ15,
    envelope.maxDeltaQ15,
    envelope.maxResyncTicks,
    envelope.batchWindowTicks,
  ];
  let h = 0x811c9dc5;
  for (const ch of parts.join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function loadEnvelopeRecords(): Record<string, string> {
  try {
    const raw = localStorage.getItem(ENV_RECORD_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

const envelopeRecordListeners = new Set<(records: Record<string, string>) => void>();

export function subscribeEnvelopeRecords(
  listener: (records: Record<string, string>) => void,
): () => void {
  envelopeRecordListeners.add(listener);
  return () => {
    envelopeRecordListeners.delete(listener);
  };
}

export function recordPaperEnvelope(paperId: string, fingerprint: string): Record<string, string> {
  const next = { ...loadEnvelopeRecords(), [paperId]: fingerprint };
  try {
    localStorage.setItem(ENV_RECORD_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable; the record stays in memory for this session
  }
  for (const fn of envelopeRecordListeners) {
    fn(next);
  }
  return next;
}

export interface StalenessReport {
  current: string;
  /** Verified under an envelope that has since changed. */
  stale: WikiPaperDoc[];
  /** Published before re-verification tracking existed. */
  unchecked: WikiPaperDoc[];
  fresh: number;
}

export function assessStaleness(
  papers: WikiPaperDoc[],
  envelope: GateEnvelope,
  records: Record<string, string>,
): StalenessReport {
  const current = envelopeFingerprint(envelope);
  const stale: WikiPaperDoc[] = [];
  const unchecked: WikiPaperDoc[] = [];
  let fresh = 0;
  for (const p of papers) {
    const recorded = records[p.id];
    if (!recorded) unchecked.push(p);
    else if (recorded !== current) stale.push(p);
    else fresh += 1;
  }
  return { current, stale, unchecked, fresh };
}

/* ------------------------------------------------------------------ *
 * Weekly digest
 * ------------------------------------------------------------------ */

export interface DigestMission {
  id: string;
  topic: string;
  domain?: WikiDomainId;
  reason: string;
  priority: 'high' | 'normal';
}

export interface KnowledgeDigest {
  windowDays: number;
  newPapers: WikiPaperDoc[];
  newReports: SavedResearchReport[];
  byDomain: Array<{ domain: WikiDomainId; label: string; count: number }>;
  missions: DigestMission[];
  generatedAtMs: number;
}

/**
 * Build the week's digest from the local vault: what was added, where coverage
 * thinned, what contradicts what, and what needs re-verifying — each turned
 * into a mission the Agent Army can run without any paid call.
 */
export function buildDigest(params: {
  papers: WikiPaperDoc[];
  reports: SavedResearchReport[];
  graph: KnowledgeGraph;
  staleness: StalenessReport;
  windowDays?: number;
  now?: number;
}): KnowledgeDigest {
  const windowDays = params.windowDays ?? 7;
  const now = params.now ?? Date.now();
  const cutoff = now - windowDays * 24 * 60 * 60 * 1000;

  const newPapers = params.papers.filter((p) => (p.updatedAtMs || p.createdAtMs) >= cutoff);
  const newReports = params.reports.filter((r) => (r.updatedAtMs || 0) >= cutoff);

  const counts = new Map<WikiDomainId, number>();
  for (const p of newPapers) counts.set(p.domain, (counts.get(p.domain) ?? 0) + 1);
  const byDomain = [...counts.entries()]
    .map(([domain, count]) => ({ domain, label: WIKI_DOMAIN_META[domain].label, count }))
    .sort((a, b) => b.count - a.count);

  const missions: DigestMission[] = [];
  for (const c of params.graph.contradictions.slice(0, 3)) {
    missions.push({
      id: `dm_${c.id}`,
      topic: c.suggestedTopic,
      reason: c.title,
      priority: 'high',
    });
  }
  for (const g of params.graph.gaps.slice(0, 4)) {
    missions.push({
      id: `dm_gap_${g.domain}`,
      topic: g.suggestedTopic,
      domain: g.domain,
      reason: g.reason,
      priority: g.papers === 0 ? 'high' : 'normal',
    });
  }
  if (params.staleness.stale.length > 0) {
    missions.push({
      id: 'dm_stale',
      topic: `Re-verify ${params.staleness.stale.length} article(s) against the current envelope`,
      reason: 'The workspace envelope changed after these were certified.',
      priority: 'high',
    });
  }

  // A healthy library has no conflicts, gaps or stale proofs — but the army
  // should still have something worth doing. Deepen the thinnest domains.
  if (missions.length === 0) {
    const thinnest = [...WIKI_DOMAINS]
      .map((domain) => ({ domain, n: params.graph.domainCounts[domain] ?? 0 }))
      .sort((a, b) => a.n - b.n || a.domain.localeCompare(b.domain))
      .slice(0, 3);
    for (const { domain, n } of thinnest) {
      missions.push({
        id: `dm_deepen_${domain}`,
        topic: `Prove a sharper bound for ${WIKI_DOMAIN_META[domain].label} than the existing ${n} result(s)`,
        domain,
        reason: `Thinnest coverage in the library (${n} article(s)).`,
        priority: 'normal',
      });
    }
  }

  return { windowDays, newPapers, newReports, byDomain, missions, generatedAtMs: now };
}
