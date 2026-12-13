import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Compass,
  FlaskConical,
  Loader2,
  Swords,
  Wrench,
  X,
} from 'lucide-react';
import { Button, Disclosure, EmptyState, Panel, PanelHeader, Segmented, Stat, StatRow, StatusPill } from './neural/NeuralUi';
import type { WikiDomainId, WikiPaperDoc } from '../types/workbench';
import { WIKI_DOMAIN_META, WIKI_DOMAINS } from '../engine/leanWikiEngine';

export type MissionTargetMode = 'weakest' | 'topic' | 'rna' | 'report';

export type MissionStepId = 'scope' | 'research' | 'formalize' | 'verify' | 'distill' | 'file';

export interface MissionStepState {
  id: MissionStepId;
  label: string;
  detail: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped';
  result?: string;
}

export const MISSION_STEPS: Array<{ id: MissionStepId; label: string; detail: string }> = [
  { id: 'scope', label: 'Pick the target', detail: 'Choose the weakest domain, or take the topic you typed.' },
  { id: 'research', label: 'Gather evidence', detail: 'Local agents pull related theorems and prior reports.' },
  { id: 'formalize', label: 'Draft the proof', detail: 'Write a Pure Lean 4 Core theorem with a concrete witness.' },
  { id: 'verify', label: 'Verify under Tier-1', detail: 'Compile, auto-repair, and reject anything with a sorry.' },
  { id: 'distill', label: 'Train JEPA', detail: 'Distill the verified proof into local Q15 weights.' },
  { id: 'file', label: 'File to the Wiki', detail: 'Publish the article and link it into the library.' },
];

export interface MissionRunRecord {
  id: string;
  startedAtMs: number;
  targetLabel: string;
  outcome: 'published' | 'quarantined';
  theoremName?: string;
  paperId?: string;
  generation?: number;
  oodBefore?: number;
  oodAfter?: number;
  durationMs: number;
}

export interface AgentArmyMissionControlProps {
  running: boolean;
  steps: MissionStepState[];
  history: MissionRunRecord[];
  activeUnits: number;
  generation: number;
  verifiedStreak: number;
  papers: WikiPaperDoc[];
  weakestDomain: WikiDomainId;
  autoEvolve: boolean;
  secondsToNextWrite: number;
  onToggleAutoEvolve: () => void;
  onRunMission: (opts: {
    mode: MissionTargetMode;
    topic?: string;
    domain?: WikiDomainId;
    reportId?: string;
  }) => Promise<unknown>;
  /** Saved research reports the army can formalize without any new paid call. */
  reports: Array<{ id: string; title: string; citations: number }>;
  onCancelMission: () => void;
  onOpenPaper: (paperId: string) => void;
  onOpenRnaLab: () => void;
  onResearchTopic: (topic: string) => void;
  rnaHandoffLabel: string | null;
}

const STATUS_TONE = {
  pending: 'text-[#6E7382]',
  running: 'text-emphasis',
  done: 'text-emerald-400',
  failed: 'text-rose-400',
  skipped: 'text-[#6E7382]',
} as const;

export const AgentArmyMissionControl: React.FC<AgentArmyMissionControlProps> = ({
  running,
  steps,
  history,
  activeUnits,
  generation,
  verifiedStreak,
  papers,
  weakestDomain,
  autoEvolve,
  secondsToNextWrite,
  onToggleAutoEvolve,
  onRunMission,
  onCancelMission,
  onOpenPaper,
  onOpenRnaLab,
  onResearchTopic,
  rnaHandoffLabel,
  reports,
}) => {
  const [mode, setMode] = useState<MissionTargetMode>('weakest');
  const [topic, setTopic] = useState('');
  const [domain, setDomain] = useState<WikiDomainId>(weakestDomain);
  const [reportId, setReportId] = useState<string>('');

  const lastRun = history[0] ?? null;
  const publishedCount = history.filter((h) => h.outcome === 'published').length;
  const successRate = history.length > 0 ? Math.round((publishedCount / history.length) * 100) : null;

  const targetLabel = useMemo(() => {
    if (mode === 'topic') return topic.trim() || 'your topic';
    if (mode === 'rna') return rnaHandoffLabel ?? 'the current RNA construct';
    if (mode === 'report') {
      const r = reports.find((x) => x.id === reportId) ?? reports[0];
      return r ? r.title : 'a saved research report';
    }
    return `${WIKI_DOMAIN_META[weakestDomain].label} (weakest coverage)`;
  }, [mode, topic, rnaHandoffLabel, weakestDomain, reports, reportId]);

  const canRun =
    !running &&
    (mode !== 'topic' || topic.trim().length >= 4) &&
    (mode !== 'rna' || Boolean(rnaHandoffLabel)) &&
    (mode !== 'report' || reports.length > 0);

  return (
    <div className="space-y-4">
      <Panel>
        <PanelHeader
          icon={<Swords className="h-4 w-4" />}
          title="Mission control"
          description="One run takes a target all the way from evidence to a verified, published article — and trains JEPA on the way. Local agents only, 0 tokens."
          actions={
            <StatusPill tone={running ? 'warning' : verifiedStreak > 0 ? 'positive' : 'neutral'}>
              {running ? 'Campaign running' : `${activeUnits} units ready`}
            </StatusPill>
          }
        />

        <div className="mt-4 space-y-4">
          <section>
            <div className="text-[12.5px] font-medium text-[#D6DAE4]">1 · What should the army work on?</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Segmented
                ariaLabel="Mission target"
                value={mode}
                onChange={(v) => setMode(v)}
                options={[
                  { value: 'weakest' as MissionTargetMode, label: 'Weakest domain' },
                  { value: 'topic' as MissionTargetMode, label: 'My topic' },
                  { value: 'rna' as MissionTargetMode, label: 'RNA construct' },
                  { value: 'report' as MissionTargetMode, label: 'A saved report' },
                ]}
              />
              {mode === 'weakest' && (
                <select
                  value={domain}
                  onChange={(e) => setDomain(e.target.value as WikiDomainId)}
                  aria-label="Domain to strengthen"
                  className="h-[30px] rounded-lg border border-white/[0.1] bg-[#111319] px-2 text-[11.5px] text-[#D6DAE6] focus:border-accent/60 focus:outline-none"
                >
                  <option value={weakestDomain}>Auto · {WIKI_DOMAIN_META[weakestDomain].shortLabel}</option>
                  {WIKI_DOMAINS.filter((d) => d !== weakestDomain).map((d) => (
                    <option key={d} value={d}>
                      {WIKI_DOMAIN_META[d].label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {mode === 'topic' && (
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value.slice(0, 180))}
                placeholder="e.g. qLDPC decoder latency bounds under shot-budget drift"
                className="mt-2 h-9 w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 text-xs text-white placeholder-[#767B8A] focus:border-accent/60 focus:outline-none"
              />
            )}

            {mode === 'report' && (
              <div className="mt-2">
                {reports.length === 0 ? (
                  <p className="text-[12px] text-[#9499A8]">
                    No saved reports yet. Run Deep Research once and the army can formalize it from then on —
                    no further paid calls.
                  </p>
                ) : (
                  <>
                    <select
                      value={reportId || reports[0].id}
                      onChange={(e) => setReportId(e.target.value)}
                      aria-label="Research report to formalize"
                      className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 text-xs text-white focus:border-accent/60 focus:outline-none"
                    >
                      {reports.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title.slice(0, 90)} · {r.citations} source(s)
                        </option>
                      ))}
                    </select>
                    <p className="mt-1.5 text-[11.5px] text-[#8E94A4]">
                      Turns research you already paid for into a Lean proof, verifies it and files it — the
                      rest of the chain is free and runs locally.
                    </p>
                  </>
                )}
              </div>
            )}

            {mode === 'rna' && (
              <p className="mt-2 text-[12px] text-[#9499A8]">
                {rnaHandoffLabel ? (
                  <>
                    The army will formalize bounds for <span className="text-[#D6DAE4]">{rnaHandoffLabel}</span>{' '}
                    and file the result beside the design.
                  </>
                ) : (
                  <>
                    No construct in the RNA Lab yet.{' '}
                    <button type="button" onClick={onOpenRnaLab} className="text-emphasis hover:text-white">
                      Design one first →
                    </button>
                  </>
                )}
              </p>
            )}
          </section>

          <section className="border-t border-white/[0.07] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[12.5px] font-medium text-[#D6DAE4]">2 · Run the campaign</div>
              <div className="flex flex-wrap items-center gap-2">
                {running ? (
                  <Button icon={<X className="h-3.5 w-3.5" />} onClick={onCancelMission}>
                    Stop after this step
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="lg"
                    icon={<Swords className="h-4 w-4" />}
                    disabled={!canRun}
                    onClick={() =>
                      void onRunMission({
                        mode,
                        topic: mode === 'topic' ? topic.trim() : undefined,
                        domain: mode === 'weakest' ? domain : undefined,
                        reportId:
                          mode === 'report' ? reportId || reports[0]?.id : undefined,
                      })
                    }
                  >
                    Deploy campaign
                  </Button>
                )}
                <Button onClick={onToggleAutoEvolve}>
                  {autoEvolve ? `Auto-run on · next in ${secondsToNextWrite}s` : 'Auto-run off'}
                </Button>
              </div>
            </div>
            <p className="mt-1.5 text-[12px] text-[#8E94A4]">
              Target: <span className="text-[#C8CDD8]">{targetLabel}</span>
            </p>

            <ol className="mt-3 space-y-0.5">
              {steps.map((step, idx) => (
                <li
                  key={step.id}
                  className={`flex items-start gap-3 rounded-lg px-2.5 py-2 ${
                    step.status === 'running' ? 'bg-tint/70' : ''
                  }`}
                >
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
                    {step.status === 'running' ? (
                      <Loader2 className="h-4 w-4 animate-spin text-emphasis" />
                    ) : step.status === 'done' ? (
                      <Check className="h-4 w-4 text-emerald-400" />
                    ) : step.status === 'failed' ? (
                      <X className="h-4 w-4 text-rose-400" />
                    ) : (
                      <span className="font-mono text-[11px] text-[#6E7382]">{idx + 1}</span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`text-[12.5px] font-medium ${STATUS_TONE[step.status]}`}>{step.label}</span>
                    <span className="block text-[11.5px] leading-relaxed text-[#8E94A4]">
                      {step.result || step.detail}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section className="border-t border-white/[0.07] pt-4">
            <div className="text-[12.5px] font-medium text-[#D6DAE4]">3 · What came out</div>
            {lastRun ? (
              <div className="mt-3 space-y-3">
                <StatRow cols={4}>
                  <Stat
                    label="Last run"
                    value={lastRun.outcome === 'published' ? 'Published' : 'Quarantined'}
                    hint={`${(lastRun.durationMs / 1000).toFixed(1)}s · ${lastRun.targetLabel}`}
                    tone={lastRun.outcome === 'published' ? 'positive' : 'warning'}
                  />
                  <Stat label="JEPA generation" value={`#${lastRun.generation ?? generation}`} hint="after distillation" />
                  <Stat
                    label="OOD error"
                    value={
                      lastRun.oodBefore !== undefined && lastRun.oodAfter !== undefined
                        ? `${lastRun.oodBefore} → ${lastRun.oodAfter}`
                        : '—'
                    }
                    hint="Q15, lower is better"
                    tone={
                      lastRun.oodAfter !== undefined &&
                      lastRun.oodBefore !== undefined &&
                      lastRun.oodAfter < lastRun.oodBefore
                        ? 'positive'
                        : 'neutral'
                    }
                  />
                  <Stat
                    label="Campaigns verified"
                    value={successRate !== null ? `${successRate}%` : '—'}
                    hint={`${publishedCount} of ${history.length} published`}
                  />
                </StatRow>

                {lastRun.outcome === 'published' && lastRun.paperId && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3">
                    <Button
                      variant="primary"
                      icon={<BookOpen className="h-3.5 w-3.5" />}
                      onClick={() => onOpenPaper(lastRun.paperId!)}
                    >
                      Open the article
                    </Button>
                    <Button
                      icon={<Compass className="h-3.5 w-3.5" />}
                      onClick={() => onResearchTopic(`Extend and stress-test ${lastRun.theoremName ?? lastRun.targetLabel}`)}
                    >
                      Deep Research it
                    </Button>
                    <Button icon={<FlaskConical className="h-3.5 w-3.5" />} onClick={onOpenRnaLab}>
                      Take it to the RNA Lab
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <EmptyState
                compact
                icon={<Wrench className="h-5 w-5" />}
                title="No campaign run yet"
                body="Deploy a campaign and the army will draft, verify, distill and file an article without spending any tokens."
              />
            )}
          </section>
        </div>

        <Disclosure className="mt-4" title="Campaign history" summary={`${history.length} run(s) saved on this device`}>
          {history.length === 0 ? (
            <p className="text-[12px] text-[#8E94A4]">Nothing yet.</p>
          ) : (
            <div className="space-y-1.5">
              {history.map((run) => (
                <button
                  key={run.id}
                  type="button"
                  disabled={!run.paperId}
                  onClick={() => run.paperId && onOpenPaper(run.paperId)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111319] px-3 py-2 text-left transition-colors enabled:hover:border-accent/50 disabled:opacity-70"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[12.5px] text-[#E8E9EF]">
                      {run.theoremName ?? run.targetLabel}
                    </span>
                    <span className="block font-mono text-[10.5px] text-[#7E8494] tabular-nums">
                      {new Date(run.startedAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ·{' '}
                      {(run.durationMs / 1000).toFixed(1)}s · Gen #{run.generation ?? '—'}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <StatusPill tone={run.outcome === 'published' ? 'positive' : 'warning'}>
                      {run.outcome === 'published' ? 'Published' : 'Quarantined'}
                    </StatusPill>
                    {run.paperId && <ArrowRight className="h-3.5 w-3.5 text-[#7E8494]" />}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Disclosure>

        <p className="mt-3 border-t border-white/[0.07] pt-3 text-[11.5px] leading-relaxed text-[#8E94A4]">
          Every step above runs on local deterministic Q15 agents, so a campaign costs 0 tokens. The library now
          holds {papers.length} verified article{papers.length === 1 ? '' : 's'} at JEPA generation #{generation}.
        </p>
      </Panel>
    </div>
  );
};
