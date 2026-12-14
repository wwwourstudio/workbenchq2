import React from 'react';
import { Loader2, Swords } from 'lucide-react';
import { useAgentArmyRunner } from '../engine/agentArmyRunner.ts';
import { MISSION_CADENCE_LABEL } from '../engine/missionQueueEngine.ts';

export interface AgentArmyStatusChipProps {
  /** Opens the Agent Army stage. Omitted, the chip is display only. */
  onOpen?: () => void;
}

function countdown(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  return `${m}m`;
}

/**
 * The army keeps working wherever the person is in the app, so it needs to say
 * so outside the Knowledge Studio. Silent when there is nothing running and
 * nothing scheduled.
 */
export const AgentArmyStatusChip: React.FC<AgentArmyStatusChipProps> = ({ onOpen }) => {
  const { running, runningLabel, queue, schedule } = useAgentArmyRunner();

  const armed = queue.cadence !== 'off' && schedule.queued > 0;
  if (!running && !armed) return null;

  const label = running
    ? `Proving: ${(runningLabel ?? 'campaign').slice(0, 28)}`
    : schedule.secondsUntilNextRun !== null
    ? `${schedule.queued} queued · next in ${countdown(schedule.secondsUntilNextRun)}`
    : `${schedule.queued} queued · ${MISSION_CADENCE_LABEL[queue.cadence]}`;

  const title = running
    ? 'The Agent Army is running a campaign on local agents.'
    : `The Agent Army has ${schedule.queued} mission(s) waiting, ${MISSION_CADENCE_LABEL[queue.cadence].toLowerCase()}.`;

  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!onOpen}
      title={title}
      aria-label={title}
      className="hidden items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-white/60 transition-colors hover:border-[#FF5516]/50 hover:text-white/85 disabled:cursor-default disabled:hover:border-white/10 sm:inline-flex"
    >
      {running ? (
        <Loader2 className="h-3 w-3 animate-spin text-[#FF5516]" />
      ) : (
        <Swords className="h-3 w-3" />
      )}
      <span className="max-w-[200px] truncate">{label}</span>
    </button>
  );
};
