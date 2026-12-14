import React from 'react';
import { ArrowUp, Check, Clock, Coins, ListTodo, Loader2, Play, RefreshCw, Trash2, X } from 'lucide-react';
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
  manual: 'Queued',
  auto: 'Auto',
  kernel: 'Open kernel',
  mastery: 'Mastery 100',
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
  /** Pull open kernels and Mastery 100 bounties in as missions. */
  onPullBounties?: () => void;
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
  onPullBounties,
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
    <Panel className="flex h-full flex-col">
      <PanelHeader
        icon={<ListTodo className="h-4 w-4" />}
        title="Standing work list"
        description="Drained automatically on your chosen cadence (0 tokens)."
        actions={
          <StatusPill tone={queue.cadence === 'off' ? 'neutral' : running ? 'warning' : 'positive'}>
            {running
              ? 'Running'
              : queue.cadence === 'off'
              ? 'Paused'
              : schedule.secondsUntilNextRun !== null
              ? `Next ${formatCountdown(schedule.secondsUntilNextRun)}`
              : 'Idle'}
          </StatusPill>
        }
      />

      <div className="mt-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Segmented
            ariaLabel="Unattended run cadence"
            size="sm"
            value={queue.cadence}
            onChange={(v) => onSetCadence(v)}
            options={(['off', 'fast', 'steady', 'hourly'] as MissionCadence[]).map((c) => ({
              value: c,
              label: MISSION_CADENCE_LABEL[c],
            }))}
          />
          <Button
            size="sm"
            variant="primary"
            icon={<Play className="h-3.5 w-3.5" />}
            disabled={running || schedule.queued === 0}
            onClick={onRunNext}
          >
            Run next
          </Button>
          <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={onRefillFromDigest}>
            Fill digest
          </Button>
          {onPullBounties && (
            <Button
              size="sm"
              icon={<Coins className="h-3.5 w-3.5" />}
              onClick={onPullBounties}
              title="Queue open Kernels of Truth and Mastery 100 capabilities that have a bounty behind them"
            >
              Take bounties
            </Button>
          )}
        </div>

        <StatRow cols={3}>
          <Stat label="Queued" value={schedule.queued} />
          <Stat label="Published" value={schedule.done} tone={schedule.done > 0 ? 'positive' : 'neutral'} />
          <Stat label="Quarantined" value={schedule.failed} tone={schedule.failed > 0 ? 'warning' : 'neutral'} />
        </StatRow>

        <label className="flex items-center gap-2 rounded-lg border border-white/[0.06] bg-[#111319] px-2.5 py-2 text-[11.5px] text-[#D6DAE4]">
          <input
            type="checkbox"
            checked={queue.autoRefill}
            onChange={onToggleAutoRefill}
            className="accent-[#ff4d00]"
          />
          <span className="truncate">Auto-refill from digest when queue empties</span>
        </label>

        <div>
          <div className="flex items-center justify-between font-mono text-[10.5px] text-[#7E8494]">
            <span>Up next</span>
            <span className="tabular-nums">{queued.length}</span>
          </div>
          <div className="mt-1.5 max-h-[250px] space-y-1.5 overflow-y-auto pr-0.5">
            {queued.length === 0 ? (
              <EmptyState
                compact
                icon={<Clock className="h-4 w-4" />}
                title="Queue empty"
                body="Fill from digest or queue a domain from the 3D constellation."
              />
            ) : (
              queued.map((m, idx) => (
                <div
                  key={m.id}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                    m.state === 'running'
                      ? 'border-[#ff4d00]/55 bg-[#ff4d00]/[0.09]'
                      : 'border-white/[0.07] bg-[#111319]'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                      {m.state === 'running' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#ff4d00]" />
                      ) : (
                        <span className="font-mono text-[10.5px] text-[#6E7382]">{idx + 1}</span>
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[12px] text-[#E8E9EF]">{m.topic}</span>
                      <span className="block truncate text-[10.5px] text-[#8E94A4]">
                        {SOURCE_LABEL[m.source]} · {m.reason}
                      </span>
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {m.bountyCents ? (
                      // The money already says this one matters, so no "High" beside it.
                      <StatusPill tone="positive">
                        ${(m.bountyCents / 100).toFixed(m.bountyCents % 100 === 0 ? 0 : 2)}
                      </StatusPill>
                    ) : (
                      m.priority === 'high' && <StatusPill tone="warning">High</StatusPill>
                    )}
                    {m.state === 'queued' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onPromote(m.id)}
                          disabled={idx === 0}
                          className="flex h-6 w-6 items-center justify-center rounded text-[#6F7484] hover:bg-white/[0.06] hover:text-white disabled:opacity-30"
                          aria-label={`Move "${m.topic}" up`}
                          title="Move up"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemove(m.id)}
                          className="flex h-6 w-6 items-center justify-center rounded text-[#6F7484] hover:bg-white/[0.06] hover:text-rose-400"
                          aria-label={`Remove "${m.topic}" from the queue`}
                          title="Remove"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <Disclosure title="Finished missions" summary={`${finished.length}`}>
          {finished.length === 0 ? (
            <p className="text-[11.5px] text-[#8E94A4]">Nothing has run from the queue yet.</p>
          ) : (
            <>
              <div className="max-h-40 space-y-1 overflow-y-auto pr-0.5">
                {finished.slice(0, 20).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled={!m.paperId}
                    onClick={() => m.paperId && onOpenPaper(m.paperId)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111319] px-2.5 py-1.5 text-left transition-colors enabled:hover:border-[#ff4d00]/50 disabled:opacity-70"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[12px] text-[#E8E9EF]">
                        {m.theoremName ?? m.topic}
                      </span>
                      <span className="block truncate font-mono text-[10px] text-[#7E8494] tabular-nums">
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
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                          <Check className="h-3 w-3" /> Filed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-amber-400">
                          <X className="h-3 w-3" /> Held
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
