import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Compass, Network, RefreshCw, Sparkles } from 'lucide-react';
import { Button, Disclosure, EmptyState, Panel, PanelHeader, Segmented, Stat, StatRow } from './neural/NeuralUi';
import type { KnowledgeDigest, KnowledgeGraph, StalenessReport } from '../engine/knowledgeGraphEngine';
import type { WikiDomainId } from '../types/workbench';
import { KnowledgeMap3D } from './KnowledgeMap3D';
import { MobileVisualizerFrame } from './mobile/MobilePrimitives';

type MapTab = 'map' | 'conflicts' | 'gaps' | 'digest';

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

  const nodeLabelById = useMemo(
    () => new Map(graph.nodes.map((n) => [n.id, n.label])),
    [graph.nodes],
  );

  const issueCount = graph.contradictions.length + graph.gaps.length;
  const needsReverify = staleness.stale.length;

  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PanelHeader
          icon={<Network className="h-4 w-4" />}
          title="3D Knowledge Constellation"
          description={`${graph.nodes.length} nodes · ${graph.edges.length} links — explore verified articles, domain hubs, conflicts, and coverage gaps.`}
        />
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 font-mono text-[11px] whitespace-nowrap ${
              issueCount === 0 ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {issueCount === 0 ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>
              {issueCount === 0 ? 'Balanced graph' : `${issueCount} open issue${issueCount === 1 ? '' : 's'}`}
            </span>
          </span>
          <Segmented
            ariaLabel="Knowledge map view"
            size="sm"
            value={tab}
            onChange={(v) => setTab(v)}
            options={[
              { value: 'map' as MapTab, label: '3D Map' },
              {
                value: 'conflicts' as MapTab,
                label: `Conflicts${graph.contradictions.length ? ` · ${graph.contradictions.length}` : ''}`,
              },
              {
                value: 'gaps' as MapTab,
                label: `Gaps${graph.gaps.length ? ` · ${graph.gaps.length}` : ''}`,
              },
              { value: 'digest' as MapTab, label: 'Digest' },
            ]}
          />
        </div>
      </div>

      {tab === 'map' && (
        <div className="wb-studio-reveal mt-3.5">
          {graph.nodes.length === 0 ? (
            <EmptyState
              compact
              title="Nothing on the map yet"
              body="Verify an article and it will appear in the 3D constellation, linked to its domain hub."
            />
          ) : (
            <MobileVisualizerFrame
              title="3D Knowledge Constellation"
              subtitle={`${graph.nodes.length} nodes · ${graph.edges.length} links`}
              previewHeightClass="h-[280px]"
            >
              <KnowledgeMap3D
                graph={graph}
                onOpenNode={onOpenNode}
                onQueueDomain={(domain, label) =>
                  onQueueMission(`Strengthen verified proof coverage in ${label}`, domain)
                }
              />
            </MobileVisualizerFrame>
          )}
        </div>
      )}

      {tab === 'conflicts' && (
        <div className="wb-studio-reveal mt-3.5 space-y-2">
          {graph.contradictions.length === 0 ? (
            <EmptyState
              compact
              title="Nothing contradicts itself"
              body="No two verified articles claim the same theorem with different statements, or the same quantity with different values."
            />
          ) : (
            graph.contradictions.map((c) => (
              <div key={c.id} className="wb-studio-card rounded-lg border border-rose-500/25 bg-rose-500/[0.06] p-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-[#ECEEF4]">{c.title}</div>
                    <p className="mt-0.5 text-[12px] leading-snug text-[#9499A8]">{c.detail}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                      <Button
                        size="sm"
                        variant="primary"
                        icon={<Sparkles className="h-3.5 w-3.5" />}
                        onClick={() => onQueueMission(c.suggestedTopic)}
                      >
                        Send to the army
                      </Button>
                      {c.nodeIds.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onOpenNode(id)}
                          className="text-[11.5px] text-[#ff6e30] hover:text-white"
                        >
                          Open {(nodeLabelById.get(id) ?? 'article').slice(0, 36)}…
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
        <div className="wb-studio-reveal mt-3.5 grid grid-cols-1 gap-2 md:grid-cols-2">
          {graph.gaps.length === 0 ? (
            <div className="md:col-span-2">
              <EmptyState compact title="Coverage is even" body="No domain is far behind the rest of the library." />
            </div>
          ) : (
            graph.gaps.map((g) => (
              <div
                key={g.domain}
                className="wb-studio-card flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-white/[0.07] bg-[#111319] px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium text-[#E8E9EF]">{g.label}</div>
                  <div className="text-[11px] text-[#8E94A4]">{g.reason}</div>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Compass className="h-3.5 w-3.5" />}
                  onClick={() => onQueueMission(g.suggestedTopic, g.domain)}
                >
                  Queue campaign
                </Button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'digest' && (
        <div className="mt-3.5 space-y-3">
          <StatRow cols={4}>
            <Stat label={`New in ${digest.windowDays}d`} value={digest.newPapers.length} hint="verified articles" />
            <Stat label="New reports" value={digest.newReports.length} hint="research drafts" />
            <Stat
              label="Needs re-verify"
              value={needsReverify}
              hint={`${staleness.fresh} current · ${staleness.unchecked.length} unchecked`}
              tone={needsReverify > 0 ? 'warning' : 'positive'}
            />
            <Stat label="Digest targets" value={digest.missions.length} hint="all local, 0 tokens" />
          </StatRow>

          {needsReverify > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-[#ECEEF4]">
                  Workspace envelope changed since {needsReverify} article(s) were certified
                </div>
                <div className="text-[11px] text-[#9499A8]">
                  Fingerprint {staleness.current}. Local re-verification uses 0 tokens.
                </div>
              </div>
              <Button
                size="sm"
                variant="primary"
                icon={<RefreshCw className="h-3.5 w-3.5" />}
                busy={reverifying}
                onClick={onReverifyStale}
              >
                Re-verify all
              </Button>
            </div>
          )}

          {digest.byDomain.length > 0 && (
            <div className="rounded-lg border border-white/[0.07] bg-[#111319] p-3">
              <div className="font-mono text-[10.5px] text-[#7E8494]">Domain coverage this week</div>
              <div className="mt-2 space-y-1.5">
                {digest.byDomain.map((d) => (
                  <div key={d.domain} className="flex items-center gap-2.5">
                    <span className="w-44 shrink-0 truncate text-[12px] text-[#C8CDD8]">{d.label}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-white/[0.05]">
                      <div
                        className="h-full rounded-sm bg-gradient-to-r from-[#ff4d00] to-[#ff8547]"
                        style={{ width: `${Math.min(100, d.count * 18)}%` }}
                      />
                    </div>
                    <span className="w-8 text-right font-mono text-[11px] text-[#8E94A4] tabular-nums">{d.count}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="font-mono text-[10.5px] text-[#7E8494]">Recommended local missions</div>
            {digest.missions.length === 0 ? (
              <p className="text-[12px] text-[#8E94A4]">Nothing outstanding — the library is consistent and evenly covered.</p>
            ) : (
              digest.missions.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-white/[0.07] bg-[#111319] px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-medium text-[#E8E9EF]">{m.topic}</div>
                    <div className="truncate text-[11px] text-[#8E94A4]">{m.reason}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    {m.priority === 'high' && (
                      <span className="font-mono text-[10.5px] text-amber-400">High</span>
                    )}
                    <Button size="sm" onClick={() => onQueueMission(m.topic, m.domain)}>
                      Queue
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>

          <Disclosure title="How the local digest works" summary="zero tokens">
            <p className="text-[11.5px] leading-relaxed text-[#9499A8]">
              Derived locally from your vault over the last {digest.windowDays} days — tracking new proofs, thin domains,
              contradictions, and proofs predating the current envelope. Every item can be queued for local Q15 agents at 0 token cost.
            </p>
          </Disclosure>
        </div>
      )}
    </Panel>
  );
};
