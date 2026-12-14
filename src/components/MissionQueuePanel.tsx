import React from 'react';
import { ArrowUp, Check, Clock, ListTodo, Loader2, Play, RefreshCw, Trash2, X } from 'lucide-react';
import { Button, Disclosure, EmptyState, Panel, PanelHeader, Segmented, Stat, StatRow, StatusPill } from './neural/NeuralUi';
import {
  MISSION_CADENCE_LABEL,
  type MissionCadence,
  type MissionQueueState,
  type QueuedMission,
  type QueueSchedule,
} from '../engine/missionQueueEngine';

const SOURCE_LABEL: Record<QueuedMission['source'], string> = {
  digest: 'Digest',
  conflict: 'Conflict',
  gap: 'Coverage gap',
  manual: 'You queued it',
  auto: 'Auto',
};

function formatCountdown(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}

export interface MissionQueuePanelProps {
  queue: MissionQueueState;
  schedule: QueueSchedule;
  running: boolean;
  onSetCadence: (cadence: MissionCadence) => void;
  onToggleAutoRefill: () => void;
  onRefillFromDigest: () => void;
  onRunNext: () => void;
  onPromote: (id: string) => void;
  onRemove: (id: string) => void;
  onClearFinished: () => void;
  onOpenPaper: (paperId: string) => void;
}

export const MissionQueuePanel: React.FC<MissionQueuePanelProps> = ({
  queue,
  schedule,
  running,
  onSetCadence,
  onToggleAutoRefill,
  onRefillFromDigest,
  onRunNext,
  onPromote,
  onRemove,
  onClearFinished,
  onOpenPaper,
}) => {
  const queued = queue.missions.filter((m) => m.state === 'queued' || m.state === 'running');
  const finished = queue.missions
    .filter((m) => m.state === 'done' || m.state === 'failed')
    .slice()
    .sort((a, b) => (b.finishedAtMs ?? 0) - (a.finishedAtMs ?? 0));

  return (
    <Panel>
      <PanelHeader
        icon={<ListTodo className="h-4 w-4" />}
        title="Standing work list"
        description="The army drains this on its own cadence, so the library keeps improving while you're away. Local agents only, 0 tokens."
        actions={
          <StatusPill tone={queue.cadence === 'off' ? 'neutral' : running ? 'warning' : 'positive'}>
            {running
              ? 'Running a mission'
              : queue.cadence === 'off'
              ? 'Paused'
              : schedule.secondsUntilNextRun !== null
              ? `Next in ${formatCountdown(schedule.secondsUntilNextRun)}`
              : 'Idle — queue empty'}
          </StatusPill>
        }
      />

      <div className="mt-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            ariaLabel="Unattended run cadence"
            value={queue.cadence}
            onChange={(v) => onSetCadence(v)}
            options={(['off', 'fast', 'steady', 'hourly'] as MissionCadence[]).map((c) => ({
              value: c,
              label: MISSION_CADENCE_LABEL[c],
            }))}
          />
          <Button
            icon={<Play className="h-3.5 w-3.5" />}
            disabled={running || schedule.queued === 0}
            onClick={onRunNext}
          >
            Run the next one now
          </Button>
          <Button icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={onRefillFromDigest}>
            Fill from digest
          </Button>
        </div>

        <StatRow cols={4}>
          <Stat label="Queued" value={schedule.queued} hint="waiting to run" />
          <Stat label="Published" value={schedule.done} hint="articles filed" tone={schedule.done > 0 ? 'positive' : 'neutral'} />
          <Stat
            label="Quarantined"
            value={schedule.failed}
            hint="rejected by the Tier-1 gate"
            tone={schedule.failed > 0 ? 'warning' : 'neutral'}
          />
          <Stat
            label="Cadence"
            value={MISSION_CADENCE_LABEL[queue.cadence]}
            hint={queue.autoRefill ? 'refills from the digest' : 'manual top-up'}
          />
        </StatRow>

        <label className="flex items-start gap-2.5 text-[12.5px] text-[#D6DAE4]">
          <input
            type="checkbox"
            checked={queue.autoRefill}
            onChange={onToggleAutoRefill}
            className="mt-0.5 accent-accent-muted"
          />
          <span>
            Keep the list topped up
            <span className="block text-[11px] text-[#8E94A4]">
              When the queue runs dry, pull in whatever the digest currently recommends — conflicts first,
              then coverage gaps.
            </span>
          </span>
        </label>

        <div>
          <div className="font-mono text-[10.5px] text-[#7E8494]">Up next</div>
          <div className="mt-2 space-y-1.5">
            {queued.length === 0 ? (
              <EmptyState
                compact
                icon={<Clock className="h-5 w-5" />}
                title="Nothing queued"
                body="Fill from the digest, or send a conflict or gap over from the knowledge map."
              />
            ) : (
              queued.map((m, idx) => (
                <div
                  key={m.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                    m.state === 'running'
                      ? 'border-line-strong bg-tint/70'
                      : 'border-white/[0.07] bg-[#111319]'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
                      {m.state === 'running' ? (
                        <Loader2 className="h-4 w-4 animate-spin text-emphasis" />
                      ) : (
                        <span className="font-mono text-[11px] text-[#6E7382]">{idx + 1}</span>
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px] text-[#E8E9EF]">{m.topic}</span>
                      <span className="block truncate text-[11px] text-[#8E94A4]">
                        {SOURCE_LABEL[m.source]} · {m.reason}
                      </span>
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {m.priority === 'high' && <StatusPill tone="warning">High</StatusPill>}
                    {m.state === 'queued' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onPromote(m.id)}
                          disabled={idx === 0}
                          className="flex h-7 w-7 items-center justify-center rounded text-[#6F7484] hover:bg-white/[0.06] hover:text-white disabled:opacity-30"
                          aria-label={`Move "${m.topic}" up`}
                          title="Move up"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemove(m.id)}
                          className="flex h-7 w-7 items-center justify-center rounded text-[#6F7484] hover:bg-white/[0.06] hover:text-rose-400"
                          aria-label={`Remove "${m.topic}" from the queue`}
                          title="Remove"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <Disclosure title="Finished missions" summary={`${finished.length} this device`}>
          {finished.length === 0 ? (
            <p className="text-[12px] text-[#8E94A4]">Nothing has run from the queue yet.</p>
          ) : (
            <>
              <div className="space-y-1.5">
                {finished.slice(0, 20).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled={!m.paperId}
                    onClick={() => m.paperId && onOpenPaper(m.paperId)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111319] px-3 py-2 text-left transition-colors enabled:hover:border-accent/50 disabled:opacity-70"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px] text-[#E8E9EF]">
                        {m.theoremName ?? m.topic}
                      </span>
                      <span className="block truncate font-mono text-[10.5px] text-[#7E8494] tabular-nums">
                        {m.finishedAtMs
                          ? new Date(m.finishedAtMs).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '—'}{' '}
                        · {SOURCE_LABEL[m.source]}
                      </span>
                    </span>
                    <span className="shrink-0">
                      {m.state === 'done' ? (
                        <span className="inline-flex items-center gap-1 text-[11.5px] text-emerald-400">
                          <Check className="h-3.5 w-3.5" /> Published
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11.5px] text-amber-400">
                          <X className="h-3.5 w-3.5" /> Quarantined
                        </span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-2">
                <Button size="sm" onClick={onClearFinished}>
                  Clear finished
                </Button>
              </div>
            </>
          )}
        </Disclosure>
      </div>
    </Panel>
  );
};
