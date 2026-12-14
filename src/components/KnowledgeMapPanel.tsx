import React, { useMemo, useState } from 'react';
import { AlertTriangle, Compass, Network, RefreshCw, Sparkles } from 'lucide-react';
import { Button, Disclosure, EmptyState, Panel, PanelHeader, Segmented, Stat, StatRow, StatusPill } from './neural/NeuralUi';
import type { KnowledgeDigest, KnowledgeGraph, StalenessReport } from '../engine/knowledgeGraphEngine';
import type { WikiDomainId } from '../types/workbench';

type MapTab = 'map' | 'conflicts' | 'gaps' | 'digest';

interface Placed {
  id: string;
  x: number;
  y: number;
  r: number;
  kind: 'paper' | 'report' | 'domain';
  label: string;
  detail: string;
  flagged: boolean;
}

/**
 * Deterministic radial layout: domain hubs on an inner ring, their articles on
 * an outer arc, reports on the rim. No physics, so the map looks the same every
 * time you open it and nothing jitters.
 */
function layout(graph: KnowledgeGraph, width: number, height: number): Placed[] {
  const cx = width / 2;
  const cy = height / 2;
  const flagged = new Set(graph.contradictions.flatMap((c) => c.nodeIds));

  const domains = graph.nodes.filter((n) => n.kind === 'domain');
  const placed: Placed[] = [];
  const domainAngle = new Map<string, number>();

  domains.forEach((d, i) => {
    const angle = (i / Math.max(1, domains.length)) * Math.PI * 2 - Math.PI / 2;
    domainAngle.set(d.id, angle);
    placed.push({
      id: d.id,
      x: cx + Math.cos(angle) * (Math.min(cx, cy) * 0.42),
      y: cy + Math.sin(angle) * (Math.min(cx, cy) * 0.42),
      r: 7 + Math.min(7, d.weight * 0.5),
      kind: 'domain',
      label: d.label,
      detail: d.detail,
      flagged: false,
    });
  });

  const perDomain = new Map<string, number>();
  for (const node of graph.nodes) {
    if (node.kind !== 'paper') continue;
    const domainId = `domain:${node.domain}`;
    const base = domainAngle.get(domainId) ?? 0;
    const index = perDomain.get(domainId) ?? 0;
    perDomain.set(domainId, index + 1);
    const spread = ((index % 7) - 3) * 0.16;
    const ring = Math.min(cx, cy) * (0.72 + (Math.floor(index / 7) % 3) * 0.1);
    const angle = base + spread;
    placed.push({
      id: node.id,
      x: cx + Math.cos(angle) * ring,
      y: cy + Math.sin(angle) * ring,
      r: 3.5 + Math.min(4, node.weight * 0.4),
      kind: 'paper',
      label: node.label,
      detail: node.detail,
      flagged: flagged.has(node.id),
    });
  }

  const reports = graph.nodes.filter((n) => n.kind === 'report');
  reports.forEach((node, i) => {
    const angle = (i / Math.max(1, reports.length)) * Math.PI * 2 - Math.PI / 2 + 0.08;
    placed.push({
      id: node.id,
      x: cx + Math.cos(angle) * (Math.min(cx, cy) * 0.97),
      y: cy + Math.sin(angle) * (Math.min(cx, cy) * 0.97),
      r: 3,
      kind: 'report',
      label: node.label,
      detail: node.detail,
      flagged: false,
    });
  });

  return placed;
}

export interface KnowledgeMapPanelProps {
  graph: KnowledgeGraph;
  staleness: StalenessReport;
  digest: KnowledgeDigest;
  reverifying: boolean;
  onQueueMission: (topic: string, domain?: WikiDomainId) => void;
  onOpenNode: (nodeId: string) => void;
  onReverifyStale: () => void;
}

export const KnowledgeMapPanel: React.FC<KnowledgeMapPanelProps> = ({
  graph,
  staleness,
  digest,
  reverifying,
  onQueueMission,
  onOpenNode,
  onReverifyStale,
}) => {
  const [tab, setTab] = useState<MapTab>('map');
  const [hover, setHover] = useState<Placed | null>(null);

  const W = 760;
  const H = 320;
  const placed = useMemo(() => layout(graph, W, H), [graph]);
  const byId = useMemo(() => new Map(placed.map((p) => [p.id, p])), [placed]);

  const issueCount = graph.contradictions.length + graph.gaps.length;
  const needsReverify = staleness.stale.length;

  return (
    <Panel>
      <PanelHeader
        icon={<Network className="h-4 w-4" />}
        title="Knowledge map"
        description="Everything verified so far, how it connects, and where it disagrees with itself or runs thin. Built locally from your own vault."
        actions={
          <StatusPill tone={issueCount === 0 ? 'positive' : 'warning'}>
            {issueCount === 0 ? 'No open issues' : `${issueCount} to look at`}
          </StatusPill>
        }
      />

      <div className="mt-3">
        <Segmented
          ariaLabel="Knowledge map view"
          value={tab}
          onChange={(v) => setTab(v)}
          options={[
            { value: 'map' as MapTab, label: 'Map' },
            { value: 'conflicts' as MapTab, label: `Conflicts${graph.contradictions.length ? ` · ${graph.contradictions.length}` : ''}` },
            { value: 'gaps' as MapTab, label: `Gaps${graph.gaps.length ? ` · ${graph.gaps.length}` : ''}` },
            { value: 'digest' as MapTab, label: 'Digest' },
          ]}
        />
      </div>

      {tab === 'map' && (
        <div className="mt-3">
          {placed.length === 0 ? (
            <EmptyState
              compact
              title="Nothing on the map yet"
              body="Verify an article and it will appear here, linked to its domain."
            />
          ) : (
            <>
              <svg
                viewBox={`0 0 ${W} ${H}`}
                width="100%"
                height={H}
                role="img"
                aria-label={`Knowledge map with ${placed.length} nodes and ${graph.edges.length} links`}
              >
                {graph.edges.map((e) => {
                  const a = byId.get(e.source);
                  const b = byId.get(e.target);
                  if (!a || !b) return null;
                  const conflict = e.relation === 'contradicts';
                  return (
                    <line
                      key={e.id}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={conflict ? 'rgba(244,113,113,0.55)' : 'rgba(255,255,255,0.1)'}
                      strokeWidth={conflict ? 1.4 : 1}
                      strokeDasharray={e.relation === 'derived_from' ? '3 3' : undefined}
                    />
                  );
                })}
                {placed
                  .filter((p) => p.kind === 'domain')
                  .map((p) => (
                    <text
                      key={`t_${p.id}`}
                      x={p.x}
                      y={p.y - p.r - 5}
                      textAnchor="middle"
                      fontSize="9"
                      fill="rgba(200,205,216,0.75)"
                      fontFamily="ui-monospace, monospace"
                    >
                      {p.label.length > 22 ? `${p.label.slice(0, 21)}…` : p.label}
                    </text>
                  ))}
                {placed.map((p) => (
                  <circle
                    key={p.id}
                    cx={p.x}
                    cy={p.y}
                    r={p.r}
                    fill={
                      p.flagged
                        ? 'rgba(244,113,113,0.85)'
                        : p.kind === 'domain'
                        ? 'rgba(168,131,111,0.85)'
                        : p.kind === 'paper'
                        ? 'rgba(210,212,218,0.8)'
                        : 'rgba(140,145,159,0.65)'
                    }
                    stroke="rgba(13,15,20,0.9)"
                    strokeWidth="1"
                    style={{ cursor: p.kind === 'domain' ? 'default' : 'pointer' }}
                    onMouseEnter={() => setHover(p)}
                    onMouseLeave={() => setHover((h) => (h?.id === p.id ? null : h))}
                    onClick={() => p.kind !== 'domain' && onOpenNode(p.id)}
                  />
                ))}
              </svg>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-2">
                <span className="min-w-0 truncate text-[12px] text-[#C8CDD8]">
                  {hover ? (
                    <>
                      {hover.label} <span className="text-[#7E8494]">· {hover.detail}</span>
                    </>
                  ) : (
                    'Hover a node to identify it; click an article to open it.'
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-3 font-mono text-[10.5px] text-[#7E8494]">
                  <span>● domain</span>
                  <span>● article</span>
                  <span className="text-rose-400">● conflicting</span>
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'conflicts' && (
        <div className="mt-3 space-y-2">
          {graph.contradictions.length === 0 ? (
            <EmptyState
              compact
              title="Nothing contradicts itself"
              body="No two verified articles claim the same theorem with different statements, or the same quantity with different values."
            />
          ) : (
            graph.contradictions.map((c) => (
              <div key={c.id} className="rounded-lg border border-rose-500/25 bg-rose-500/[0.06] p-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-[#ECEEF4]">{c.title}</div>
                    <p className="mt-1 text-[12px] leading-relaxed text-[#9499A8]">{c.detail}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Button size="sm" icon={<Sparkles className="h-3.5 w-3.5" />} onClick={() => onQueueMission(c.suggestedTopic)}>
                        Send to the army
                      </Button>
                      {c.nodeIds.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onOpenNode(id)}
                          className="text-[11.5px] text-emphasis hover:text-white"
                        >
                          Open {byId.get(id)?.label.slice(0, 32) ?? 'article'}…
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'gaps' && (
        <div className="mt-3 space-y-2">
          {graph.gaps.length === 0 ? (
            <EmptyState compact title="Coverage is even" body="No domain is far behind the rest of the library." />
          ) : (
            graph.gaps.map((g) => (
              <div
                key={g.domain}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111319] px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-[#E8E9EF]">{g.label}</div>
                  <div className="text-[11.5px] text-[#8E94A4]">{g.reason}</div>
                </div>
                <Button size="sm" icon={<Compass className="h-3.5 w-3.5" />} onClick={() => onQueueMission(g.suggestedTopic, g.domain)}>
                  Queue a campaign
                </Button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'digest' && (
        <div className="mt-3 space-y-3">
          <StatRow cols={4}>
            <Stat label={`New in ${digest.windowDays} days`} value={digest.newPapers.length} hint="verified articles" />
            <Stat label="New reports" value={digest.newReports.length} hint="research drafts" />
            <Stat
              label="Needs re-verifying"
              value={needsReverify}
              hint={`${staleness.fresh} current · ${staleness.unchecked.length} unchecked`}
              tone={needsReverify > 0 ? 'warning' : 'positive'}
            />
            <Stat label="Queued missions" value={digest.missions.length} hint="all local, 0 tokens" />
          </StatRow>

          {needsReverify > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-[#ECEEF4]">
                  The workspace envelope changed since {needsReverify} article(s) were certified
                </div>
                <div className="text-[11.5px] text-[#9499A8]">
                  Current fingerprint {staleness.current}. Re-verification recompiles each proof — no tokens.
                </div>
              </div>
              <Button
                icon={<RefreshCw className="h-3.5 w-3.5" />}
                busy={reverifying}
                onClick={onReverifyStale}
              >
                Re-verify them
              </Button>
            </div>
          )}

          {digest.byDomain.length > 0 && (
            <div className="rounded-lg border border-white/[0.07] bg-[#111319] p-3">
              <div className="font-mono text-[10.5px] text-[#7E8494]">Where the week went</div>
              <div className="mt-2 space-y-1.5">
                {digest.byDomain.map((d) => (
                  <div key={d.domain} className="flex items-center gap-2">
                    <span className="w-44 shrink-0 truncate text-[12px] text-[#C8CDD8]">{d.label}</span>
                    <span
                      className="h-2 rounded-sm bg-accent-muted/70"
                      style={{ width: `${Math.min(100, d.count * 18)}%` }}
                    />
                    <span className="font-mono text-[11px] text-[#7E8494] tabular-nums">{d.count}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="font-mono text-[10.5px] text-[#7E8494]">Missions the digest recommends</div>
            {digest.missions.length === 0 ? (
              <p className="text-[12px] text-[#8E94A4]">Nothing outstanding — the library is consistent and evenly covered.</p>
            ) : (
              digest.missions.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111319] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] text-[#E8E9EF]">{m.topic}</div>
                    <div className="truncate text-[11px] text-[#8E94A4]">{m.reason}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {m.priority === 'high' && <StatusPill tone="warning">High</StatusPill>}
                    <Button size="sm" onClick={() => onQueueMission(m.topic, m.domain)}>
                      Run it
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>

          <Disclosure title="What a digest is" summary="local, weekly">
            <p className="text-[12px] leading-relaxed text-[#9499A8]">
              The digest is derived from your own vault every time you open it — what was added in the last{' '}
              {digest.windowDays} days, which domains thinned out, what contradicts what, and which proofs
              predate the current envelope. Nothing is uploaded and no model is called; each line becomes a
              campaign the local agents can run for free.
            </p>
          </Disclosure>
        </div>
      )}
    </Panel>
  );
};
