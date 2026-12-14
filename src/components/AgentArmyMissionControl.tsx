import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Compass,
  FlaskConical,
  ListPlus,
  Loader2,
  Swords,
  Wrench,
  X,
} from 'lucide-react';
import { Button, Disclosure, EmptyState, Panel, PanelHeader, Segmented, Stat, StatRow, StatusPill } from './neural/NeuralUi';
import type { WikiDomainId, WikiPaperDoc } from '../types/workbench';
import { WIKI_DOMAIN_META, WIKI_DOMAINS } from '../engine/leanWikiEngine';

// One definition of a campaign and its steps, shared with the app-level runner.
export {
  MISSION_STEPS,
  type MissionRunRecord,
  type MissionStepId,
  type MissionStepState,
  type MissionTargetMode,
} from '../engine/agentArmyRunner.ts';
import { MISSION_STEPS, type MissionRunRecord, type MissionStepState, type MissionTargetMode } from '../engine/agentArmyRunner.ts';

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
  onQueueMission?: (topic: string, domain?: WikiDomainId) => void;
  /** Saved research reports the army can formalize without any new paid call. */
  reports: Array<{ id: string; title: string; citations: number }>;
  onCancelMission: () => void;
  onOpenPaper: (paperId: string) => void;
  onOpenRnaLab: () => void;
  onResearchTopic: (topic: string) => void;
  rnaHandoffLabel: string | null;
}

const STATUS_TONE = {
  pending: 'text-[#767B8A]',
  running: 'text-[#ff6e30]',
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
  onQueueMission,
  onCancelMission,
  onOpenPaper,
  onOpenRnaLab,
  onResearchTopic,
  rnaHandoffLabel,
  reports,
}) => {
  const [mode, setMode] = useState<MissionTargetMode>('weakest');
  const [topic, setTopic] = useState('');
  const [selectedDomain, setSelectedDomain] = useState<WikiDomainId | 'auto'>('auto');
  const [reportId, setReportId] = useState<string>('');

  const resolvedDomain: WikiDomainId = selectedDomain === 'auto' ? weakestDomain : selectedDomain;

  useEffect(() => {
    if (reportId && !reports.some((r) => r.id === reportId)) {
      setReportId('');
    }
  }, [reports, reportId]);

  const lastRun = history[0] ?? null;
  const publishedCount = history.filter((h) => h.outcome === 'published').length;
  const successRate = history.length > 0 ? Math.round((publishedCount / history.length) * 100) : null;

  // Fixed: accurately reflects user-selected domain instead of always displaying weakestDomain
  const targetLabel = useMemo(() => {
    if (mode === 'topic') return topic.trim() || 'your topic';
    if (mode === 'rna') return rnaHandoffLabel ?? 'the current RNA construct';
    if (mode === 'report') {
      const r = reports.find((x) => x.id === reportId) ?? reports[0];
      return r ? r.title : 'a saved research report';
    }
    return selectedDomain === 'auto'
      ? `${WIKI_DOMAIN_META[weakestDomain].label} (weakest coverage)`
      : WIKI_DOMAIN_META[resolvedDomain].label;
  }, [mode, topic, rnaHandoffLabel, selectedDomain, weakestDomain, resolvedDomain, reports, reportId]);

  const canRun =
    !running &&
    (mode !== 'topic' || topic.trim().length >= 4) &&
    (mode !== 'rna' || Boolean(rnaHandoffLabel)) &&
    (mode !== 'report' || reports.length > 0);

  const canQueue =
    Boolean(onQueueMission) &&
    (mode !== 'topic' || topic.trim().length >= 4) &&
    (mode !== 'rna' || Boolean(rnaHandoffLabel)) &&
    (mode !== 'report' || reports.length > 0);

  const handleQueueCurrent = () => {
    if (!onQueueMission) return;
    if (mode === 'topic') {
      onQueueMission(topic.trim(), undefined);
    } else if (mode === 'rna' && rnaHandoffLabel) {
      onQueueMission(`Formalize Q15 RNA bounds for ${rnaHandoffLabel}`, 'materials_lattice');
    } else if (mode === 'report') {
      const r = reports.find((x) => x.id === reportId) ?? reports[0];
      if (r) onQueueMission(`Formalize report: ${r.title}`, undefined);
    } else {
      onQueueMission(`Strengthen verified proof coverage in ${WIKI_DOMAIN_META[resolvedDomain].label}`, resolvedDomain);
    }
  };

  return (
    <Panel className="flex h-full flex-col">
      <PanelHeader
        icon={<Swords className="h-4 w-4" />}
        title="Mission control"
        description="Draft, Lean-verify, distill into JEPA, and file to the Wiki locally (0 tokens)."
        actions={
          <StatusPill tone={running ? 'warning' : verifiedStreak > 0 ? 'positive' : 'neutral'}>
            {running ? 'Running' : `${activeUnits} units`}
          </StatusPill>
        }
      />

      <div className="mt-3.5 space-y-3.5">
        {/* Step 1: Target Picker */}
        <section className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Segmented
              ariaLabel="Mission target"
              size="sm"
              value={mode}
              onChange={(v) => setMode(v)}
              options={[
                { value: 'weakest' as MissionTargetMode, label: 'Domain' },
                { value: 'topic' as MissionTargetMode, label: 'Topic' },
                { value: 'rna' as MissionTargetMode, label: 'RNA' },
                { value: 'report' as MissionTargetMode, label: 'Report' },
              ]}
            />
            {mode === 'weakest' && (
              <select
                value={selectedDomain}
                onChange={(e) => setSelectedDomain(e.target.value as WikiDomainId | 'auto')}
                aria-label="Domain to strengthen"
                className="h-[28px] max-w-[230px] rounded-lg border border-white/[0.1] bg-[#111319] px-2 text-[11.5px] text-[#D6DAE6] focus:border-[#ff4d00]/60 focus:outline-none"
              >
                <option value="auto">Auto · {WIKI_DOMAIN_META[weakestDomain].shortLabel} (weakest)</option>
                {WIKI_DOMAINS.map((d) => (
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
              className="h-8 w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 text-xs text-white placeholder-[#767B8A] focus:border-[#ff4d00]/60 focus:outline-none"
            />
          )}

          {mode === 'report' && (
            <div>
              {reports.length === 0 ? (
                <p className="text-[11.5px] text-[#9499A8]">
                  No saved reports yet. Run Deep Research once and the army can formalize it locally for free.
                </p>
              ) : (
                <select
                  value={reportId || reports[0].id}
                  onChange={(e) => setReportId(e.target.value)}
                  aria-label="Research report to formalize"
                  className="h-8 w-full rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 text-xs text-white focus:border-[#ff4d00]/60 focus:outline-none"
                >
                  {reports.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title.slice(0, 84)} · {r.citations} source(s)
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {mode === 'rna' && (
            <p className="text-[11.5px] text-[#9499A8]">
              {rnaHandoffLabel ? (
                <>
                  Formalize bounds for <span className="text-[#D6DAE4]">{rnaHandoffLabel}</span> and file beside the design.
                </>
              ) : (
                <>
                  No construct in RNA Lab yet.{' '}
                  <button type="button" onClick={onOpenRnaLab} className="text-[#ff6e30] hover:text-white">
                    Design one first →
                  </button>
                </>
              )}
            </p>
          )}
        </section>

        {/* Step 2: Action Controls + Compact 2x3 Pipeline */}
        <section className="border-t border-white/[0.07] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 text-[11.5px] text-[#8E94A4]">
              Target: <span className="font-medium text-[#E2E5EE]">{targetLabel}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {running ? (
                <Button size="sm" icon={<X className="h-3.5 w-3.5" />} onClick={onCancelMission}>
                  Stop after step
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Swords className="h-3.5 w-3.5" />}
                  disabled={!canRun}
                  onClick={() =>
                    void onRunMission({
                      mode,
                      topic: mode === 'topic' ? topic.trim() : undefined,
                      domain: mode === 'weakest' ? resolvedDomain : undefined,
                      reportId: mode === 'report' ? reportId || reports[0]?.id : undefined,
                    })
                  }
                >
                  Deploy now
                </Button>
              )}
              {onQueueMission && (
                <Button
                  size="sm"
                  icon={<ListPlus className="h-3.5 w-3.5" />}
                  disabled={!canQueue}
                  onClick={handleQueueCurrent}
                  title="Add this target to the standing work list"
                >
                  Queue
                </Button>
              )}
              <Button size="sm" onClick={onToggleAutoEvolve}>
                {autoEvolve ? `Auto · ${secondsToNextWrite}s` : 'Auto off'}
              </Button>
            </div>
          </div>

          <ol className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {steps.map((step, idx) => (
              <li
                key={step.id}
                className={`rounded-lg border px-2.5 py-2 transition-colors ${
                  step.status === 'running'
                    ? 'border-[#ff4d00]/55 bg-[#ff4d00]/[0.09]'
                    : step.status === 'done'
                    ? 'border-emerald-500/20 bg-emerald-500/[0.04]'
                    : 'border-white/[0.06] bg-[#111319]'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    {step.status === 'running' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#ff4d00]" />
                    ) : step.status === 'done' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : step.status === 'failed' ? (
                      <X className="h-3.5 w-3.5 text-rose-400" />
                    ) : (
                      <span className="font-mono text-[10px] text-[#6E7382]">{idx + 1}</span>
                    )}
                  </span>
                  <span className={`truncate text-[11.5px] font-medium ${STATUS_TONE[step.status]}`}>
                    {step.label}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-[#8E94A4]">
                  {step.result || step.detail}
                </p>
              </li>
            ))}
          </ol>
        </section>

        {/* Step 3: Latest Result */}
        <section className="border-t border-white/[0.07] pt-3">
          {lastRun ? (
            <div className="space-y-2.5">
              <StatRow cols={4}>
                <Stat
                  label="Last run"
                  value={lastRun.outcome === 'published' ? 'Published' : 'Quarantined'}
                  hint={`${(lastRun.durationMs / 1000).toFixed(1)}s`}
                  tone={lastRun.outcome === 'published' ? 'positive' : 'warning'}
                />
                <Stat label="JEPA gen" value={`#${lastRun.generation ?? generation}`} hint="distilled" />
                <Stat
                  label="OOD error"
                  value={
                    lastRun.oodBefore !== undefined && lastRun.oodAfter !== undefined
                      ? `${lastRun.oodBefore}→${lastRun.oodAfter}`
                      : '—'
                  }
                  hint="Q15"
                  tone={
                    lastRun.oodAfter !== undefined &&
                    lastRun.oodBefore !== undefined &&
                    lastRun.oodAfter < lastRun.oodBefore
                      ? 'positive'
                      : 'neutral'
                  }
                />
                <Stat
                  label="Pass rate"
                  value={successRate !== null ? `${successRate}%` : '—'}
                  hint={`${publishedCount}/${history.length} filed`}
                />
              </StatRow>

              {lastRun.outcome === 'published' && lastRun.paperId && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<BookOpen className="h-3.5 w-3.5" />}
                    onClick={() => onOpenPaper(lastRun.paperId!)}
                  >
                    Open article
                  </Button>
                  <Button
                    size="sm"
                    icon={<Compass className="h-3.5 w-3.5" />}
                    onClick={() => onResearchTopic(`Extend and stress-test ${lastRun.theoremName ?? lastRun.targetLabel}`)}
                  >
                    Deep Research
                  </Button>
                  <Button size="sm" icon={<FlaskConical className="h-3.5 w-3.5" />} onClick={onOpenRnaLab}>
                    RNA Lab
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <EmptyState
              compact
              icon={<Wrench className="h-4 w-4" />}
              title="Ready to deploy"
              body="Deploy a campaign to draft, verify, distill, and publish locally at 0 token cost."
            />
          )}
        </section>
      </div>

      <Disclosure className="mt-3" title="Campaign history" summary={`${history.length} run(s)`}>
        {history.length === 0 ? (
          <p className="text-[11.5px] text-[#8E94A4]">Nothing yet.</p>
        ) : (
          <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
            {history.map((run) => (
              <button
                key={run.id}
                type="button"
                disabled={!run.paperId}
                onClick={() => run.paperId && onOpenPaper(run.paperId)}
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111319] px-2.5 py-1.5 text-left transition-colors enabled:hover:border-[#ff4d00]/50 disabled:opacity-70"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[12px] text-[#E8E9EF]">
                    {run.theoremName ?? run.targetLabel}
                  </span>
                  <span className="block font-mono text-[10px] text-[#7E8494] tabular-nums">
                    {new Date(run.startedAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ·{' '}
                    {(run.durationMs / 1000).toFixed(1)}s · Gen #{run.generation ?? '—'}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <StatusPill tone={run.outcome === 'published' ? 'positive' : 'warning'}>
                    {run.outcome === 'published' ? 'Published' : 'Quarantined'}
                  </StatusPill>
                  {run.paperId && <ArrowRight className="h-3 w-3 text-[#7E8494]" />}
                </span>
              </button>
            ))}
          </div>
        )}
      </Disclosure>

      <p className="mt-auto border-t border-white/[0.07] pt-2.5 text-[11px] text-[#7E8494]">
        {papers.length} verified article{papers.length === 1 ? '' : 's'} · JEPA gen #{generation} · local Q15 deterministic agents
      </p>
    </Panel>
  );
};
