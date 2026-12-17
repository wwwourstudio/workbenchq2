/**
 * The Agent Army's runner, lifted out of the Knowledge Studio page.
 *
 * The queue used to live inside the Knowledge Studio component, so leaving the
 * page stopped the army mid-campaign. This owns the queue, the live campaign
 * steps and the run history at module level instead: it keeps running while the
 * person is anywhere else in the app, and the Knowledge Studio simply renders
 * whatever state it finds here when they come back.
 *
 * It holds no research content — topics, outcomes and theorem names only — and
 * it runs nothing itself. The app registers an executor built from the local
 * Lean/JEPA engines, so there is still no cloud model anywhere in this loop.
 */
import { useSyncExternalStore } from 'react';
import type { WikiDomainId, WikiPaperDoc } from '../types/workbench.ts';
import type { KnowledgeDigest } from './knowledgeGraphEngine.ts';
import {
  clearFinishedMissions,
  describeSchedule,
  enqueueMission,
  loadMissionQueue,
  markMissionFinished,
  markMissionRunning,
  nextQueuedMission,
  promoteMission,
  refillFromDigest,
  removeMission,
  saveMissionQueue,
  type MissionCadence,
  type MissionQueueState,
  type MissionSource,
  type QueueSchedule,
} from './missionQueueEngine.ts';
import type { SourcedMission } from './armyMissionSources.ts';

export type MissionStepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

export type MissionStepId = 'scope' | 'research' | 'formalize' | 'verify' | 'distill' | 'file';

export interface MissionStepState {
  id: MissionStepId;
  label: string;
  detail: string;
  status: MissionStepStatus;
  result?: string;
}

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

export type MissionTargetMode = 'weakest' | 'topic' | 'rna' | 'report';

export interface MissionRequest {
  mode: MissionTargetMode;
  topic?: string;
  domain?: WikiDomainId;
  reportId?: string;
  /** What to call this campaign in the history. */
  label?: string;
}

/**
 * What the app plugs in: one full campaign, start to finish. It reports its own
 * progress through `onStep` and resolves with the filed paper, or null when the
 * Tier-1 gate quarantined it.
 */
export type MissionExecutor = (
  request: MissionRequest,
  ctx: {
    onStep: (id: MissionStepId, status: MissionStepStatus, result?: string) => void;
    cancelled: () => boolean;
  },
) => Promise<WikiPaperDoc | null>;

export const MISSION_STEPS: Omit<MissionStepState, 'status'>[] = [
  { id: 'scope', label: 'Pick target', detail: 'Choose weakest domain or typed topic.' },
  { id: 'research', label: 'Gather evidence', detail: 'Pull related theorems & prior reports.' },
  { id: 'formalize', label: 'Draft proof', detail: 'Write Pure Lean 4 Core theorem + witness.' },
  { id: 'verify', label: 'Verify Tier-1', detail: 'Compile, auto-repair, reject any sorry.' },
  { id: 'distill', label: 'Train JEPA', detail: 'Distill verified proof into Q15 weights.' },
  { id: 'file', label: 'File to Wiki', detail: 'Publish article & link into library.' },
];

const HISTORY_SLOT = 'workbench_agent_army_missions_v1';

function loadHistory(): MissionRunRecord[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_SLOT) ?? '[]') as MissionRunRecord[];
    return Array.isArray(raw) ? raw.slice(0, 50) : [];
  } catch {
    return [];
  }
}

function saveHistory(history: MissionRunRecord[]): void {
  try {
    localStorage.setItem(HISTORY_SLOT, JSON.stringify(history.slice(0, 50)));
  } catch {
    // storage unavailable; history stays in memory for this session
  }
}

function freshSteps(): MissionStepState[] {
  return MISSION_STEPS.map((m) => ({ ...m, status: 'pending' as const }));
}

export interface AgentArmyRunnerState {
  queue: MissionQueueState;
  schedule: QueueSchedule;
  steps: MissionStepState[];
  running: boolean;
  cancelling: boolean;
  /** What the running campaign is aimed at, for status shown outside the studio. */
  runningLabel: string | null;
  history: MissionRunRecord[];
  /** True once the app has plugged in an executor; before that nothing can run. */
  ready: boolean;
}

class AgentArmyRunner {
  private listeners = new Set<() => void>();
  private executor: MissionExecutor | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private cancelRequested = false;
  private digest: KnowledgeDigest | null = null;
  private state: AgentArmyRunnerState;

  constructor() {
    const queue = loadMissionQueue();
    this.state = {
      queue,
      schedule: describeSchedule(queue),
      steps: freshSteps(),
      running: false,
      cancelling: false,
      runningLabel: null,
      history: loadHistory(),
      ready: false,
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): AgentArmyRunnerState => this.state;

  private emit(patch: Partial<AgentArmyRunnerState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  private setQueue(next: MissionQueueState): void {
    saveMissionQueue(next);
    this.emit({ queue: next, schedule: describeSchedule(next) });
  }

  /** The app calls this once with a campaign runner built from the local engines. */
  registerExecutor(executor: MissionExecutor): void {
    this.executor = executor;
    this.emit({ ready: true });
    this.startHeartbeat();
  }

  /** The digest changes as the library does; the runner keeps the latest one. */
  setDigest(digest: KnowledgeDigest): void {
    this.digest = digest;
  }

  private startHeartbeat(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => {
      // Keeps the countdown honest even when nothing runs, but only re-renders subscribers
      // when the schedule actually changed (with the cadence off it never does).
      const schedule = describeSchedule(this.state.queue);
      const prev = this.state.schedule;
      if (
        schedule.secondsUntilNextRun !== prev.secondsUntilNextRun ||
        schedule.dueNow !== prev.dueNow ||
        schedule.queued !== prev.queued ||
        schedule.done !== prev.done ||
        schedule.failed !== prev.failed
      ) {
        this.emit({ schedule });
      }
      void this.tick();
    }, 1000);
  }

  private async tick(): Promise<void> {
    const { queue, running } = this.state;
    if (running || queue.cadence === 'off') return;
    if (!describeSchedule(queue).dueNow) return;
    await this.runNext();
  }

  // --- queue controls -------------------------------------------------------

  setCadence(cadence: MissionCadence): void {
    this.setQueue({ ...this.state.queue, cadence, lastRunAtMs: Date.now() });
  }

  toggleAutoRefill(): void {
    this.setQueue({ ...this.state.queue, autoRefill: !this.state.queue.autoRefill });
  }

  /** Returns how many were actually added, so the caller can say so honestly. */
  refillFromDigest(digest?: KnowledgeDigest): number {
    const use = digest ?? this.digest;
    if (!use) return 0;
    const before = this.state.queue.missions.length;
    const next = refillFromDigest(this.state.queue, use);
    this.setQueue(next);
    return next.missions.length - before;
  }

  /** Bring in open kernels and Mastery 100 bounties. Returns how many were added. */
  addSourcedMissions(missions: SourcedMission[], source: MissionSource): number {
    let next = this.state.queue;
    const before = next.missions.length;
    for (const m of missions) {
      next = enqueueMission(next, {
        id: `q_${m.id}`,
        topic: m.topic,
        domain: m.domain,
        reason: m.reason,
        priority: m.priority,
        source,
        kernelId: m.kernelId,
        bountyCents: m.bountyCents,
      });
    }
    this.setQueue(next);
    return next.missions.length - before;
  }

  enqueue(args: {
    topic: string;
    domain?: WikiDomainId;
    reason: string;
    priority: 'high' | 'normal';
    source: MissionSource;
  }): boolean {
    const before = this.state.queue.missions.length;
    const next = enqueueMission(this.state.queue, args);
    if (next === this.state.queue || next.missions.length === before) return false;
    this.setQueue(next);
    return true;
  }

  promote(id: string): void {
    this.setQueue(promoteMission(this.state.queue, id));
  }

  remove(id: string): void {
    this.setQueue(removeMission(this.state.queue, id));
  }

  clearFinished(): void {
    this.setQueue(clearFinishedMissions(this.state.queue));
  }

  cancelRunning(): void {
    if (!this.state.running || this.cancelRequested) return;
    this.cancelRequested = true;
    this.emit({ cancelling: true });
  }

  // --- running --------------------------------------------------------------

  /** Pop the next queued mission and run it. Resolves false when there was none. */
  async runNext(): Promise<boolean> {
    if (this.state.running || !this.executor) return false;
    let next = nextQueuedMission(this.state.queue);
    if (!next && this.state.queue.autoRefill && this.digest) {
      const added = this.refillFromDigest();
      if (added > 0) next = nextQueuedMission(this.state.queue);
    }
    if (!next) return false;
    this.setQueue(markMissionRunning(this.state.queue, next.id));
    const paper = await this.runMission({
      mode: 'topic',
      topic: next.topic,
      domain: next.domain,
      label: next.topic.slice(0, 60),
    });
    this.setQueue(
      markMissionFinished(this.state.queue, next.id, {
        published: Boolean(paper),
        theoremName: paper?.theoremName,
        paperId: paper?.id,
      }),
    );
    return true;
  }

  /** Run one campaign now, queue or no queue. */
  async runMission(request: MissionRequest): Promise<WikiPaperDoc | null> {
    if (this.state.running || !this.executor) return null;
    this.cancelRequested = false;
    const startedAtMs = Date.now();
    const label = request.label ?? request.topic ?? 'campaign';
    this.emit({ running: true, cancelling: false, runningLabel: label, steps: freshSteps() });

    const onStep = (id: string, status: MissionStepStatus, result?: string) => {
      this.emit({
        steps: this.state.steps.map((s) =>
          s.id === id ? { ...s, status, result: result ?? s.result } : s,
        ),
      });
    };

    try {
      const paper = await this.executor(request, {
        onStep,
        cancelled: () => this.cancelRequested,
      });
      const record: MissionRunRecord = paper
        ? {
            id: `m_${startedAtMs}`,
            startedAtMs,
            targetLabel: label,
            outcome: 'published',
            theoremName: paper.theoremName,
            paperId: paper.id,
            generation: paper.jepaGeneration,
            oodBefore: paper.jepaOodBeforeQ15,
            oodAfter: paper.jepaOodAfterQ15,
            durationMs: Date.now() - startedAtMs,
          }
        : {
            id: `m_${startedAtMs}`,
            startedAtMs,
            targetLabel: label,
            outcome: 'quarantined',
            durationMs: Date.now() - startedAtMs,
          };
      const history = [record, ...this.state.history].slice(0, 50);
      saveHistory(history);
      this.emit({ history });
      return paper;
    } catch {
      // A failed campaign must never wedge the runner: the next tick tries again.
      return null;
    } finally {
      this.cancelRequested = false;
      this.emit({ running: false, cancelling: false, runningLabel: null });
    }
  }
}

export const agentArmyRunner = new AgentArmyRunner();

export function useAgentArmyRunner(): AgentArmyRunnerState {
  return useSyncExternalStore(
    agentArmyRunner.subscribe,
    agentArmyRunner.getSnapshot,
    agentArmyRunner.getSnapshot,
  );
}
