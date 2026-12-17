import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Compass,
  Cpu,
  FlaskConical,
  ListPlus,
  Loader2,
  Sparkles,
  Swords,
  Wrench,
  X,
} from 'lucide-react';
import { Button, Disclosure, EmptyState, Panel, PanelHeader, Segmented, Stat, StatRow } from './neural/NeuralUi';
import type { WikiDomainId, WikiPaperDoc } from '../types/workbench';
import { WIKI_DOMAIN_META, WIKI_DOMAINS } from '../engine/leanWikiEngine';
import type { ArmyCampaignFocus } from '../engine/wikiAgentArmyEngine';
import { liveSseClient, useLiveSseClient } from '../engine/liveSseClient';
import { auth } from '../lib/firebase';
import { isVerifiedAccount } from '../lib/accountTrust';
import { saveAgentMissionCloud } from '../services/firestoreService';

// One definition of a campaign and its steps, shared with the app-level runner.
export {
  MISSION_STEPS,
  type MissionRunRecord,
  type MissionStepId,
  type MissionStepState,
  type MissionTargetMode,
} from '../engine/agentArmyRunner.ts';
import type { MissionRunRecord, MissionStepState, MissionTargetMode } from '../engine/agentArmyRunner.ts';

export interface AgentArmyMissionControlProps {
  running: boolean;
  cancelling?: boolean;
  steps: MissionStepState[];
  history: MissionRunRecord[];
  activeUnits: number;
  generation: number;
  verifiedStreak: number;
  papers: WikiPaperDoc[];
  weakestDomain: WikiDomainId;
  campaignFocus?: ArmyCampaignFocus;
  onChangeFocus?: (focus: ArmyCampaignFocus) => void;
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
  onOpenChipLab?: () => void;
  onResearchTopic: (topic: string) => void;
  rnaHandoffLabel: string | null;
  jepaRecommendation?: {
    title: string;
    reason: string;
    topic: string;
    domain: WikiDomainId;
    kind: 'contradiction' | 'gap' | 'weakest';
  } | null;
}

const STATUS_TONE = {
  pending: 'text-[#8C919F]',
  running: 'text-[#ff6e30]',
  done: 'text-emerald-400',
  failed: 'text-rose-400',
  skipped: 'text-[#6E7382]',
} as const;

export const AgentArmyMissionControl: React.FC<AgentArmyMissionControlProps> = ({
  running,
  cancelling = false,
  steps,
  history,
  activeUnits,
  generation,
  verifiedStreak,
  papers,
  weakestDomain,
  campaignFocus = 'auto_weakest',
  onChangeFocus,
  autoEvolve,
  secondsToNextWrite,
  onToggleAutoEvolve,
  onRunMission,
  onQueueMission,
  onCancelMission,
  onOpenPaper,
  onOpenRnaLab,
  onOpenChipLab,
  onResearchTopic,
  rnaHandoffLabel,
  reports,
  jepaRecommendation = null,
}) => {
  const [mode, setMode] = useState<MissionTargetMode>('weakest');
  const [topic, setTopic] = useState('');
  const [localDomain, setLocalDomain] = useState<WikiDomainId | 'auto'>('auto');
  const [reportId, setReportId] = useState<string>('');
  const sseSnap = useLiveSseClient();
  const [serverBusyId, setServerBusyId] = useState<string | null>(null);
  const [serverFeedback, setServerFeedback] = useState<string | null>(null);

  useEffect(() => {
    void liveSseClient.refreshAgentMissions();
  }, []);

  const handleDispatchServerMission = async () => {
    if (serverBusyId) return;
    setServerBusyId('new');
    setServerFeedback(null);
    try {
      const title =
        topic.trim().length >= 4
          ? topic.trim()
          : `Autonomous ${WIKI_DOMAIN_META[resolvedDomain].label} Lean 4 Audit`;
      const created = await liveSseClient.createServerAgentMission({
        title,
        domain: resolvedDomain,
        autoRun: true,
      });
      if (created) {
        const verifiedUid =
          auth.currentUser && isVerifiedAccount(auth.currentUser) ? auth.currentUser.uid : null;
        if (verifiedUid) {
          void saveAgentMissionCloud(verifiedUid, {
            id: created.id,
            title: created.title,
            domain: created.domain,
            theoremName: created.theoremName,
            status: created.status,
            repairPasses: created.repairPasses,
            attackedAssumptions: created.attackedAssumptions,
            jepaOodBeforeQ15: created.jepaOodBeforeQ15,
            jepaOodAfterQ15: created.jepaOodAfterQ15,
            receiptSha256: created.receiptSha256,
            summary: created.summary,
          });
        }
        setServerFeedback(
          `Verified "${created.theoremName}" (${created.repairPasses} pass · ${created.attackedAssumptions} axioms · OOD ${created.jepaOodBeforeQ15}→${created.jepaOodAfterQ15})`,
        );
      } else {
        setServerFeedback('Unable to dispatch live server mission.');
      }
    } finally {
      setServerBusyId(null);
    }
  };

  const handleReverifyServerMission = async (id: string) => {
    if (serverBusyId) return;
    setServerBusyId(id);
    try {
      const updated = await liveSseClient.runServerAgentMission(id);
      if (updated) {
        setServerFeedback(
          `Re-verified "${updated.theoremName}" · receipt ${updated.receiptSha256.slice(0, 10)}`,
        );
      }
    } finally {
      setServerBusyId(null);
    }
  };

  const handleAttackAssumptions = async () => {
    if (serverBusyId) return;
    setServerBusyId('attack');
    setServerFeedback(null);
    try {
      const res = await liveSseClient.runLeanAssumptionAttack({
        theoremName: `jepa_${resolvedDomain}_bound`,
        leanSource: `theorem jepa_${resolvedDomain}_bound (e d : Int) (he : 0 <= e) (hd : d <= 4096) : e + d <= e + 4096 := by omega`,
        domain: resolvedDomain,
      });
      const count =
        res && Array.isArray((res as { assumptions?: unknown[] }).assumptions)
          ? (res as { assumptions: unknown[] }).assumptions.length
          : 0;
      setServerFeedback(`Adversarial Lean 4 assumption probe completed (${count} assumptions scanned).`);
    } finally {
      setServerBusyId(null);
    }
  };

  // Sync with Army Divisions campaignFocus when provided
  const selectedDomain: WikiDomainId | 'auto' = onChangeFocus
    ? campaignFocus === 'auto_weakest'
      ? 'auto'
      : campaignFocus
    : localDomain;

  const setSelectedDomain = (next: WikiDomainId | 'auto') => {
    if (onChangeFocus) {
      onChangeFocus(next === 'auto' ? 'auto_weakest' : next);
    } else {
      setLocalDomain(next);
    }
  };

  const resolvedDomain: WikiDomainId = selectedDomain === 'auto' ? weakestDomain : selectedDomain;

  useEffect(() => {
    if (reportId && !reports.some((r) => r.id === reportId)) {
      setReportId('');
    }
  }, [reports, reportId]);

  const lastRun = history[0] ?? null;
  const publishedCount = history.filter((h) => h.outcome === 'published').length;
  const successRate = history.length > 0 ? Math.round((publishedCount / history.length) * 100) : null;

  const targetLabel = useMemo(() => {
    if (mode === 'topic') return topic.trim() || 'Enter a research topic';
    if (mode === 'rna') return rnaHandoffLabel ?? 'Synthetic RNA construct';
    if (mode === 'report') {
      const r = reports.find((x) => x.id === reportId) ?? reports[0];
      return r ? r.title : 'Saved research report';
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
    <Panel>
      <PanelHeader
        icon={<Swords className="h-4 w-4" />}
        title="Mission control"
        description="Draft, Lean-verify, distill into JEPA, and publish locally at 0 token cost."
        actions={
          <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
            <span className={`inline-flex items-center gap-1.5 ${running ? 'text-[#ff6e30]' : 'text-emerald-400'}`}>
              {running ? (
                <Activity className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{running ? (cancelling ? 'Stopping…' : 'Executing') : 'Ready'}</span>
            </span>
            <span className="text-[#8E94A4]">{activeUnits} units</span>
            {verifiedStreak > 0 && (
              <span className="hidden sm:inline text-[#8E94A4]">{verifiedStreak} streak</span>
            )}
          </div>
        }
      />

      <div className="mt-3.5 space-y-3.5">
        {/* JEPA Auto-Target Intel Bar */}
        {jepaRecommendation && (
          <div className="wb-studio-reveal flex flex-col gap-2.5 rounded-lg border border-[#ff4d00]/28 bg-[#12141B] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="inline-flex items-center gap-1 font-medium text-[#ff7a3d]">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  JEPA Gen #{generation} Priority Target
                </span>
                <span aria-hidden="true" className="text-white/20">·</span>
                <span className="font-mono text-[10.5px] text-[#8E94A4]">
                  {jepaRecommendation.kind === 'contradiction'
                    ? 'Open Contradiction'
                    : jepaRecommendation.kind === 'gap'
                    ? 'Graph Coverage Gap'
                    : 'Weakest Domain'}
                </span>
              </div>
              <div className="mt-0.5 truncate text-[12.5px] font-medium text-white">
                {jepaRecommendation.title}
              </div>
              <div className="truncate text-[11px] text-[#8E94A4]">{jepaRecommendation.reason}</div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="primary"
                disabled={running}
                icon={<Swords className="h-3 w-3" />}
                onClick={() =>
                  void onRunMission({
                    mode: 'topic',
                    topic: jepaRecommendation.topic,
                    domain: jepaRecommendation.domain,
                  })
                }
              >
                Deploy JEPA Target
              </Button>
              {onQueueMission && (
                <Button
                  size="sm"
                  icon={<ListPlus className="h-3 w-3" />}
                  onClick={() => onQueueMission(jepaRecommendation.topic, jepaRecommendation.domain)}
                >
                  Queue
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Target & Dispatch Toolbar */}
        <section className="flex flex-col gap-2.5 rounded-lg border border-white/[0.08] bg-[#111319] p-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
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
                className="h-8 min-w-[210px] flex-1 sm:flex-initial rounded-lg border border-white/[0.1] bg-[#0B0D12] px-2.5 text-xs text-[#E4E7F0] focus:border-[#ff4d00]/60 focus:outline-none"
              >
                <option value="auto">Auto · {WIKI_DOMAIN_META[weakestDomain].shortLabel} (weakest)</option>
                {WIKI_DOMAINS.map((d) => (
                  <option key={d} value={d}>
                    {WIKI_DOMAIN_META[d].label}
                  </option>
                ))}
              </select>
            )}

            {mode === 'topic' && (
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value.slice(0, 180))}
                placeholder="e.g. qLDPC decoder latency bounds under shot-budget drift"
                className="h-8 min-w-[220px] flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D12] px-3 text-xs text-white placeholder-[#767B8A] focus:border-[#ff4d00]/60 focus:outline-none"
              />
            )}

            {mode === 'report' && (
              reports.length === 0 ? (
                <span className="text-xs text-[#8E94A4]">
                  No saved reports yet — run Deep Research first.
                </span>
              ) : (
                <select
                  value={reportId || reports[0].id}
                  onChange={(e) => setReportId(e.target.value)}
                  aria-label="Research report to formalize"
                  className="h-8 min-w-[220px] flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D12] px-2.5 text-xs text-white focus:border-[#ff4d00]/60 focus:outline-none"
                >
                  {reports.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title.slice(0, 84)} · {r.citations} source(s)
                    </option>
                  ))}
                </select>
              )
            )}

            {mode === 'rna' && (
              <span className="text-xs text-[#9BA1B0]">
                {rnaHandoffLabel ? (
                  <>
                    Construct: <span className="font-medium text-white">{rnaHandoffLabel}</span>
                  </>
                ) : (
                  <>
                    No RNA construct selected.{' '}
                    <button type="button" onClick={onOpenRnaLab} className="font-medium text-[#ff6e30] hover:text-white">
                      Open RNA Lab →
                    </button>
                  </>
                )}
              </span>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {running ? (
              <Button
                size="sm"
                icon={<X className="h-3.5 w-3.5" />}
                disabled={cancelling}
                onClick={onCancelMission}
              >
                {cancelling ? 'Stopping…' : 'Stop after step'}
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
            <Button
              size="sm"
              onClick={onToggleAutoEvolve}
              title="Toggle continuous local auto-evolution"
            >
              {autoEvolve ? `Auto · ${secondsToNextWrite}s` : 'Auto off'}
            </Button>
          </div>
        </section>

        {/* Active Target Summary + 6-Step Horizontal Pipeline */}
        <section className="space-y-2.5">
          {(() => {
            const completedSteps = steps.filter((s) => s.status === 'done').length;
            const runningIdx = steps.findIndex((s) => s.status === 'running');
            const progressPct = Math.round(
              ((completedSteps + (runningIdx >= 0 ? 0.5 : 0)) / Math.max(1, steps.length)) * 100,
            );
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 truncate text-[#8E94A4]">
                    Active target: <span className="font-medium text-[#ECEEF4]">{targetLabel}</span>
                  </div>
                  <div className="flex items-center gap-2.5 font-mono text-[11px] text-[#7E8494] tabular-nums">
                    <span>{papers.length} verified</span>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <span>
                      {completedSteps}/{steps.length} stages
                    </span>
                  </div>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      steps.some((s) => s.status === 'failed')
                        ? 'bg-rose-400'
                        : completedSteps === steps.length && steps.length > 0
                        ? 'bg-emerald-400'
                        : 'bg-[#ff4d00]'
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </>
            );
          })()}

          <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {steps.map((step, idx) => (
              <li
                key={step.id}
                className={`flex min-h-[72px] flex-col rounded-lg border px-3 py-2.5 transition-all duration-200 ${
                  step.status === 'running'
                    ? 'border-[#ff4d00]/55 bg-[#ff4d00]/[0.09] shadow-[0_8px_22px_-14px_rgba(255,77,0,0.6)]'
                    : step.status === 'done'
                    ? 'border-emerald-500/25 bg-emerald-500/[0.05]'
                    : step.status === 'failed'
                    ? 'border-rose-500/30 bg-rose-500/[0.06]'
                    : 'border-white/[0.07] bg-[#111319]'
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
                      <span className="font-mono text-[10px] text-[#7E8494]">0{idx + 1}</span>
                    )}
                  </span>
                  <span className={`text-[12px] font-medium leading-tight ${STATUS_TONE[step.status]}`}>
                    {step.label}
                  </span>
                </div>
                <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-[#8E94A4]">
                  {step.result || step.detail}
                </p>
              </li>
            ))}
          </ol>
        </section>

        {/* Latest Run Metrics + Handoff Actions */}
        <section className="border-t border-white/[0.07] pt-3.5">
          {lastRun ? (
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex-1">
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
              </div>

              {lastRun.outcome === 'published' && lastRun.paperId && (
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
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
                  {onOpenChipLab && (
                    <Button size="sm" icon={<Cpu className="h-3.5 w-3.5" />} onClick={onOpenChipLab}>
                      Chip Lab
                    </Button>
                  )}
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
          <p className="text-xs text-[#8E94A4]">No completed campaigns yet.</p>
        ) : (
          <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
            {history.map((run) => (
              <button
                key={run.id}
                type="button"
                disabled={!run.paperId}
                onClick={() => run.paperId && onOpenPaper(run.paperId)}
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#111319] px-3 py-2 text-left transition-colors enabled:hover:border-[#ff4d00]/50 disabled:opacity-70"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium text-[#E8E9EF]">
                    {run.theoremName ?? run.targetLabel}
                  </span>
                  <span className="block font-mono text-[10.5px] text-[#7E8494] tabular-nums">
                    {new Date(run.startedAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ·{' '}
                    {(run.durationMs / 1000).toFixed(1)}s · Gen #{run.generation ?? '—'}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
                  <span className={run.outcome === 'published' ? 'text-emerald-400' : 'text-amber-400'}>
                    {run.outcome === 'published' ? 'Published' : 'Quarantined'}
                  </span>
                  {run.paperId && <ArrowRight className="h-3.5 w-3.5 text-[#7E8494]" />}
                </span>
              </button>
            ))}
          </div>
        )}
      </Disclosure>
      <Disclosure className="mt-3" title="Live Server Agent Missions & Lean Assumption Probe" summary={`${sseSnap.agentMissions.length} live`}>
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] text-[#8E94A4]">
              SSE Stream: <span className={sseSnap.connectionStatus === 'live' ? 'text-emerald-400' : 'text-amber-300'}>{sseSnap.connectionStatus}</span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="primary"
                busy={serverBusyId === 'new'}
                icon={<Sparkles className="h-3.5 w-3.5" />}
                onClick={() => void handleDispatchServerMission()}
              >
                Run Server Lean Mission
              </Button>
              <Button
                size="sm"
                busy={serverBusyId === 'attack'}
                icon={<Swords className="h-3.5 w-3.5" />}
                onClick={() => void handleAttackAssumptions()}
              >
                Attack Axioms
              </Button>
            </div>
          </div>
          {serverFeedback && (
            <div className="rounded-lg border border-emerald-400/25 bg-emerald-500/[0.06] px-2.5 py-1.5 font-mono text-[11px] text-emerald-300">
              {serverFeedback}
            </div>
          )}
          {sseSnap.agentMissions.length === 0 ? (
            <p className="text-xs text-[#8E94A4]">No server missions yet. Run one to compile, repair, and seal a Lean 4 receipt.</p>
          ) : (
            <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
              {sseSnap.agentMissions.slice(0, 8).map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111319] px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 truncate text-[12px] font-medium text-[#E8E9EF]">
                      {m.ownerKey === 'system' && (
                        <span className="shrink-0 rounded border border-white/[0.12] px-1 font-mono text-[9px] uppercase tracking-wide text-[#9AA0AE]">
                          Example
                        </span>
                      )}
                      <span className="truncate">{m.title}</span>
                    </div>
                    <div className="font-mono text-[10px] text-[#7E8494] tabular-nums">
                      {m.theoremName} · {m.repairPasses} pass
                      {m.attackedAssumptions > 0 ? ` · ${m.attackedAssumptions} axioms` : ''}
                      {m.jepaOodBeforeQ15 > 0 || m.jepaOodAfterQ15 > 0 ? ` · OOD ${m.jepaOodBeforeQ15}→${m.jepaOodAfterQ15}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={`font-mono text-[10.5px] ${
                        m.status === 'verified'
                          ? 'text-emerald-400'
                          : m.status === 'failed'
                          ? 'text-rose-400'
                          : 'text-amber-300'
                      }`}
                    >
                      {m.status}
                    </span>
                    <button
                      type="button"
                      disabled={Boolean(serverBusyId)}
                      onClick={() => void handleReverifyServerMission(m.id)}
                      className="rounded-md border border-white/[0.1] bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-[#C8CCD8] hover:border-[#ff4d00]/55 hover:text-white disabled:opacity-50"
                    >
                      {serverBusyId === m.id ? '…' : 'Re-verify'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Disclosure>
    </Panel>
  );
};
