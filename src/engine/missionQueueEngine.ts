/**
 * Mission queue for the Agent Army.
 *
 * The digest already works out what the library needs; this keeps that as a
 * standing work list the local agents drain on their own cadence, so the vault
 * keeps improving while nobody is watching. Queue state lives on the device —
 * it holds topics and outcomes, never research content.
 */
import type { WikiDomainId } from '../types/workbench.ts';
import type { DigestMission, KnowledgeDigest } from './knowledgeGraphEngine.ts';

export type MissionSource =
  | 'digest'
  | 'conflict'
  | 'gap'
  | 'manual'
  | 'auto'
  | 'kernel'
  | 'mastery';

export type QueuedMissionState = 'queued' | 'running' | 'done' | 'failed';

export interface QueuedMission {
  id: string;
  topic: string;
  domain?: WikiDomainId;
  reason: string;
  priority: 'high' | 'normal';
  source: MissionSource;
  state: QueuedMissionState;
  createdAtMs: number;
  startedAtMs?: number;
  finishedAtMs?: number;
  /** Theorem that was filed, when the run published one. */
  theoremName?: string;
  paperId?: string;
  /** Open kernel this mission is aimed at, when it came from the hub. */
  kernelId?: string;
  /** Pledged bounty behind it, in cents. Display only — nothing is claimed here. */
  bountyCents?: number;
}

/** How often the army drains the queue unattended. */
export type MissionCadence = 'off' | 'fast' | 'steady' | 'hourly';

export const MISSION_CADENCE_SECONDS: Record<MissionCadence, number> = {
  off: 0,
  fast: 120,
  steady: 600,
  hourly: 3600,
};

export const MISSION_CADENCE_LABEL: Record<MissionCadence, string> = {
  off: 'Paused',
  fast: 'Every 2 min',
  steady: 'Every 10 min',
  hourly: 'Hourly',
};

export interface MissionQueueState {
  missions: QueuedMission[];
  cadence: MissionCadence;
  /** Top the queue back up from the digest when it runs dry. */
  autoRefill: boolean;
  lastRunAtMs: number;
}

const QUEUE_SLOT = 'workbench_agent_army_queue_v1';

export const EMPTY_QUEUE: MissionQueueState = {
  missions: [],
  cadence: 'off',
  autoRefill: true,
  lastRunAtMs: 0,
};

export function loadMissionQueue(): MissionQueueState {
  try {
    const raw = localStorage.getItem(QUEUE_SLOT);
    if (!raw) return { ...EMPTY_QUEUE };
    const parsed = JSON.parse(raw) as Partial<MissionQueueState>;
    const missions = Array.isArray(parsed.missions) ? parsed.missions.slice(0, 60) : [];
    return {
      // A run interrupted by a reload is queued again rather than left running.
      missions: missions.map((m) => (m.state === 'running' ? { ...m, state: 'queued' as const } : m)),
      cadence: parsed.cadence && parsed.cadence in MISSION_CADENCE_SECONDS ? parsed.cadence : 'off',
      autoRefill: parsed.autoRefill !== false,
      lastRunAtMs: typeof parsed.lastRunAtMs === 'number' ? parsed.lastRunAtMs : 0,
    };
  } catch {
    return { ...EMPTY_QUEUE };
  }
}

export function saveMissionQueue(state: MissionQueueState): void {
  try {
    localStorage.setItem(
      QUEUE_SLOT,
      JSON.stringify({ ...state, missions: state.missions.slice(0, 60) }),
    );
  } catch {
    // storage unavailable; the queue stays in memory for this session
  }
}

function normaliseTopic(topic: string): string {
  return topic.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Add a mission unless an identical topic is already queued or running. */
export function enqueueMission(
  state: MissionQueueState,
  mission: Omit<QueuedMission, 'id' | 'state' | 'createdAtMs'> & { id?: string },
): MissionQueueState {
  const topicKey = normaliseTopic(mission.topic);
  const duplicate = state.missions.some(
    (m) => (m.state === 'queued' || m.state === 'running') && normaliseTopic(m.topic) === topicKey,
  );
  if (duplicate) return state;

  const entry: QueuedMission = {
    id: mission.id ?? `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    topic: mission.topic.slice(0, 200),
    domain: mission.domain,
    reason: mission.reason.slice(0, 220),
    priority: mission.priority,
    source: mission.source,
    state: 'queued',
    createdAtMs: Date.now(),
    kernelId: mission.kernelId,
    bountyCents: mission.bountyCents,
  };
  return { ...state, missions: [...state.missions, entry] };
}

/** Canonical queue ordering: high-priority items first, then oldest first. */
export function sortQueuedMissions(missions: QueuedMission[]): QueuedMission[] {
  return missions
    .slice()
    .sort((a, b) => {
      if (a.state === 'running' && b.state !== 'running') return -1;
      if (b.state === 'running' && a.state !== 'running') return 1;
      const pa = a.priority === 'high' ? 0 : 1;
      const pb = b.priority === 'high' ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return a.createdAtMs - b.createdAtMs;
    });
}

/** High-priority work first, then oldest first. */
export function nextQueuedMission(state: MissionQueueState): QueuedMission | null {
  const queued = sortQueuedMissions(state.missions.filter((m) => m.state === 'queued'));
  return queued[0] ?? null;
}

export function markMissionRunning(state: MissionQueueState, id: string): MissionQueueState {
  return {
    ...state,
    lastRunAtMs: Date.now(),
    missions: state.missions.map((m) =>
      m.id === id ? { ...m, state: 'running' as const, startedAtMs: Date.now() } : m,
    ),
  };
}

export function markMissionFinished(
  state: MissionQueueState,
  id: string,
  outcome: { published: boolean; theoremName?: string; paperId?: string },
): MissionQueueState {
  return {
    ...state,
    missions: state.missions.map((m) =>
      m.id === id
        ? {
            ...m,
            state: outcome.published ? ('done' as const) : ('failed' as const),
            finishedAtMs: Date.now(),
            theoremName: outcome.theoremName,
            paperId: outcome.paperId,
          }
        : m,
    ),
  };
}

export function removeMission(state: MissionQueueState, id: string): MissionQueueState {
  return { ...state, missions: state.missions.filter((m) => m.id !== id) };
}

export function clearFinishedMissions(state: MissionQueueState): MissionQueueState {
  return { ...state, missions: state.missions.filter((m) => m.state === 'queued' || m.state === 'running') };
}

/** Move a queued mission one place towards the front of its canonical queue order. */
export function promoteMission(state: MissionQueueState, id: string): MissionQueueState {
  const queued = sortQueuedMissions(state.missions.filter((m) => m.state === 'queued'));
  const idx = queued.findIndex((m) => m.id === id);
  if (idx <= 0) return state;

  const target = queued[idx];
  const above = queued[idx - 1];
  const nextPriority = above.priority === 'high' ? 'high' : target.priority;
  const nextCreatedAt =
    above.priority === nextPriority
      ? Math.min(target.createdAtMs, above.createdAtMs - 1)
      : target.createdAtMs;

  const updatedQueued = queued.slice();
  updatedQueued[idx] = {
    ...target,
    priority: nextPriority,
    createdAtMs: nextCreatedAt,
  };
  const reordered = sortQueuedMissions(updatedQueued);
  const nonQueued = state.missions.filter((m) => m.state !== 'queued');
  return {
    ...state,
    missions: [...reordered, ...nonQueued],
  };
}

/** Pull the digest's recommendations into the queue, skipping anything already there. */
export function refillFromDigest(
  state: MissionQueueState,
  digest: KnowledgeDigest,
  limit = 6,
): MissionQueueState {
  let next = state;
  let added = 0;
  for (const mission of digest.missions) {
    if (added >= limit) break;
    const before = next.missions.length;
    next = enqueueMission(next, {
      id: `q_${mission.id}`,
      topic: mission.topic,
      domain: mission.domain,
      reason: mission.reason,
      priority: mission.priority,
      source: sourceForDigestMission(mission),
    });
    if (next.missions.length > before) added += 1;
  }
  return next;
}

function sourceForDigestMission(mission: DigestMission): MissionSource {
  if (mission.id.startsWith('dm_gap_')) return 'gap';
  if (mission.id.startsWith('dm_c_')) return 'conflict';
  return 'digest';
}

export interface QueueSchedule {
  /** Seconds until the next unattended run, or null when nothing is scheduled. */
  secondsUntilNextRun: number | null;
  dueNow: boolean;
  queued: number;
  done: number;
  failed: number;
}

export function describeSchedule(state: MissionQueueState, now = Date.now()): QueueSchedule {
  const queued = state.missions.filter((m) => m.state === 'queued').length;
  const done = state.missions.filter((m) => m.state === 'done').length;
  const failed = state.missions.filter((m) => m.state === 'failed').length;
  const period = MISSION_CADENCE_SECONDS[state.cadence];

  if (state.cadence === 'off' || queued === 0) {
    return { secondsUntilNextRun: null, dueNow: false, queued, done, failed };
  }
  const elapsed = (now - state.lastRunAtMs) / 1000;
  const remaining = Math.max(0, Math.ceil(period - elapsed));
  return {
    secondsUntilNextRun: remaining,
    dueNow: remaining <= 0,
    queued,
    done,
    failed,
  };
}
