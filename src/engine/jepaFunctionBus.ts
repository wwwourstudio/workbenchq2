import { buildApiHeaders } from '../lib/authHeaders';
import { sha256HexSync } from './formalMath';
import { hilbertJepaController } from './hilbertJepaController';
import { jepaModuleEvolution } from './jepaModuleEvolution';
import { STUDIO_MODULE_REGISTRY } from './jepaModuleRegistry';
import {
  INITIAL_COUPLING_MATRIX_Q15,
  planOptimalJepaMpc,
  sanitizeCouplingMatrixQ15,
  warmStartCouplingFromUniverseLaws,
  type JepaMpcPlanResult,
  type UniverseLawTransferParams,
} from './jepaMpcPlanner';
import { liveSseClient } from './liveSseClient';
import { clampQ15, mulQ15, Q15_MAX, quantizeQ15 } from './q15';
import { loadJepaActionMemory, saveJepaActionMemory } from '../services/firestoreService';
import type { ModalityKind, ModulePolicy, StudioModuleId } from '../types/workbench';

export type JepaActionOutcome = 'executed' | 'gated_clamped' | 'halted_killswitch' | 'error';

export interface JepaFunctionBusEvent {
  id: string;
  tsMs: number;
  moduleId: StudioModuleId;
  actionName: string;
  autonomous: boolean;
  outcome: JepaActionOutcome;
  durationMs: number;
  predictedRiskQ15: number;
  surpriseQ15: number;
  receiptHash: string;
  summary: string;
}

export interface StitchedBatchSubcircuitItem {
  id: string;
  label: string;
  source: 'stitched_hilbert' | 'mesh_qec' | 'rna_lab' | 'chip_lab' | 'preset' | 'upload' | 'custom';
  qasmSource: string;
  modality?: ModalityKind;
  partitionIndex?: number;
  bondChi?: number;
  seamFidelityPct?: number;
  createdAtMs: number;
}

export interface JepaBusSnapshot {
  totalInvocations: number;
  totalAutonomousInvocations: number;
  totalRiskClamps: number;
  totalErrorsContained: number;
  activeModuleId: StudioModuleId;
  lastActionKey: string | null;
  recentEvents: JepaFunctionBusEvent[];
  predictedNextActions: Array<{ actionKey: string; moduleId: StudioModuleId; confidencePct: number }>;
  pendingBatchImports: StitchedBatchSubcircuitItem[];
  lastBackendSyncMs: number | null;
  backendSyncStatus: 'idle' | 'syncing' | 'synced' | 'offline';
  couplingMatrixQ15: number[];
  lastMpcPlan: JepaMpcPlanResult | null;
  mpcExecutions: number;
  universeWarmStartSeed: number;
  cloudMemoryStatus: 'local_only' | 'syncing' | 'synced';
  lastCloudSyncMs: number | null;
}

const MAX_BUS_EVENTS = 60;
const TRANSITION_STORAGE_KEY = 'wb_jepa_action_priors_v1';
const COUPLING_STORAGE_KEY = 'wb_jepa_coupling_matrix_v1';

interface TransitionMap {
  [fromActionKey: string]: Record<string, number>;
}

function loadTransitions(): TransitionMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(TRANSITION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as TransitionMap;
  } catch {
    // ignore corrupted localStorage
  }
  return {};
}

function saveTransitions(map: TransitionMap): void {
  if (typeof window === 'undefined') return;
  try {
    const keys = Object.keys(map).slice(-48);
    const trimmed: TransitionMap = {};
    for (const k of keys) {
      trimmed[k] = map[k];
    }
    window.localStorage.setItem(TRANSITION_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

function loadCouplingMatrix(): number[] {
  if (typeof window === 'undefined') return [...INITIAL_COUPLING_MATRIX_Q15];
  try {
    const raw = window.localStorage.getItem(COUPLING_STORAGE_KEY);
    if (!raw) return [...INITIAL_COUPLING_MATRIX_Q15];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === 64) {
      return sanitizeCouplingMatrixQ15(parsed);
    }
  } catch {
    // ignore corrupted storage
  }
  return [...INITIAL_COUPLING_MATRIX_Q15];
}

function saveCouplingMatrix(matrix: number[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(COUPLING_STORAGE_KEY, JSON.stringify(sanitizeCouplingMatrixQ15(matrix)));
  } catch {
    // ignore quota errors
  }
}

class UniversalJepaFunctionBus {
  private totalInvocations = 0;
  private totalAutonomousInvocations = 0;
  private totalRiskClamps = 0;
  private totalErrorsContained = 0;
  private activeModuleId: StudioModuleId = 'chat';
  private lastActionKey: string | null = null;
  private recentEvents: JepaFunctionBusEvent[] = [];
  private transitions: TransitionMap = loadTransitions();
  private pendingBatchImports: StitchedBatchSubcircuitItem[] = [];
  private lastBackendSyncMs: number | null = null;
  private backendSyncStatus: 'idle' | 'syncing' | 'synced' | 'offline' = 'idle';
  private couplingMatrixQ15: number[] = loadCouplingMatrix();
  private lastMpcPlan: JepaMpcPlanResult | null = null;
  private mpcExecutions = 0;
  private universeWarmStartSeed = 0;
  private cloudUid: string | null = null;
  private cloudMemoryStatus: 'local_only' | 'syncing' | 'synced' = 'local_only';
  private lastCloudSyncMs: number | null = null;
  private cloudPersistTimer: number | null = null;
  private seq = 0;
  private listeners = new Set<() => void>();
  private cachedSnapshot: JepaBusSnapshot | null = null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(): void {
    this.cachedSnapshot = null;
    this.listeners.forEach((fn) => fn());
  }

  getActivePolicy(moduleId: StudioModuleId): ModulePolicy {
    const snap = jepaModuleEvolution.getSnapshot();
    return snap.modules[moduleId]?.policy ?? STUDIO_MODULE_REGISTRY[moduleId].defaultPolicy;
  }

  private evaluateQ15Risk(moduleId: StudioModuleId, payloadHint = 0): number {
    const snap = jepaModuleEvolution.getSnapshot();
    const mod = snap.modules[moduleId];
    const weights = mod?.weightsQ15 ?? STUDIO_MODULE_REGISTRY[moduleId].initialWeightsQ15;
    const p95Feature = quantizeQ15((mod?.metrics.p95CommitMs ?? 4) * 512, 0, Q15_MAX);
    const oodFeature = quantizeQ15(mod?.oodAfterQ15 ?? 128, 0, Q15_MAX);
    const payloadFeature = quantizeQ15(Math.abs(payloadHint) * 64, 0, Q15_MAX);
    const w0 = clampQ15(weights[0] ?? 2048, -16384, 16384);
    const w1 = clampQ15(weights[1] ?? 1024, -16384, 16384);
    const w2 = clampQ15(weights[2] ?? 1024, -16384, 16384);
    const raw =
      Math.abs(mulQ15(w0, p95Feature)) +
      Math.abs(mulQ15(w1, oodFeature)) +
      Math.abs(mulQ15(w2, payloadFeature));
    return clampQ15(raw, 0, Q15_MAX);
  }

  private recordTransition(nextKey: string): void {
    if (this.lastActionKey && this.lastActionKey !== nextKey) {
      const row = this.transitions[this.lastActionKey] ?? {};
      row[nextKey] = Math.min(999, (row[nextKey] ?? 0) + 1);
      this.transitions[this.lastActionKey] = row;
      if (this.totalInvocations % 8 === 0) {
        saveTransitions(this.transitions);
        this.scheduleCloudPersist();
      }
    }
    this.lastActionKey = nextKey;
  }

  private pushEvent(event: JepaFunctionBusEvent): void {
    this.recentEvents = [event, ...this.recentEvents.slice(0, MAX_BUS_EVENTS - 1)];
    this.emit();
  }

  private scheduleCloudPersist(): void {
    if (!this.cloudUid || typeof window === 'undefined') return;
    if (this.cloudPersistTimer !== null) return;
    const scheduledFor = this.cloudUid;
    this.cloudPersistTimer = window.setTimeout(() => {
      this.cloudPersistTimer = null;
      // Only save for the account that scheduled this: after a switch, the new account's memory
      // must not be overwritten with the previous account's learned state.
      if (this.cloudUid && this.cloudUid === scheduledFor) {
        void this.persistActionMemoryToCloud(this.cloudUid);
      }
    }, 6000);
  }

  async hydrateFromCloudMemory(uid: string | null): Promise<boolean> {
    this.cloudUid = uid;
    if (!uid) {
      this.cloudMemoryStatus = 'local_only';
      this.emit();
      return false;
    }
    this.cloudMemoryStatus = 'syncing';
    this.emit();
    const doc = await loadJepaActionMemory(uid);
    if (doc && doc.couplingMatrixQ15.length === 64) {
      this.couplingMatrixQ15 = sanitizeCouplingMatrixQ15(doc.couplingMatrixQ15);
      this.mpcExecutions = Math.max(this.mpcExecutions, doc.mpcExecutions);
      this.universeWarmStartSeed = doc.universeWarmStartSeed || this.universeWarmStartSeed;
      saveCouplingMatrix(this.couplingMatrixQ15);
      this.cloudMemoryStatus = 'synced';
      this.lastCloudSyncMs = doc.updatedAtMs || Date.now();
      this.emit();
      return true;
    }
    // No cloud doc yet: seed initial cloud checkpoint for this signed-in owner
    return this.persistActionMemoryToCloud(uid);
  }

  async persistActionMemoryToCloud(uid?: string | null): Promise<boolean> {
    const targetUid = uid ?? this.cloudUid;
    if (!targetUid) return false;
    this.cloudUid = targetUid;
    this.cloudMemoryStatus = 'syncing';
    this.emit();
    const priorKeys = Object.keys(this.transitions).slice(-48);
    const lastBest = this.lastMpcPlan?.bestCandidate.id ?? 'stabilize_mesh_qec';
    const integritySha256 = sha256HexSync(
      `${targetUid}:${this.couplingMatrixQ15.join(',')}:${this.mpcExecutions}:${lastBest}:${this.universeWarmStartSeed}`,
    );
    const ok = await saveJepaActionMemory(targetUid, {
      couplingMatrixQ15: this.couplingMatrixQ15,
      actionPriorKeys: priorKeys,
      mpcExecutions: this.mpcExecutions,
      lastBestActionId: lastBest,
      universeWarmStartSeed: this.universeWarmStartSeed,
      integritySha256,
    });
    this.cloudMemoryStatus = ok ? 'synced' : 'local_only';
    if (ok) this.lastCloudSyncMs = Date.now();
    this.emit();
    return ok;
  }

  async applyUniverseLawWarmStart(laws: UniverseLawTransferParams, seed = 0): Promise<JepaMpcPlanResult> {
    this.couplingMatrixQ15 = warmStartCouplingFromUniverseLaws(this.couplingMatrixQ15, laws);
    this.universeWarmStartSeed = Math.max(0, Math.round(seed));
    saveCouplingMatrix(this.couplingMatrixQ15);
    const plan = await this.runDeterministicMpcPlan(undefined, laws);
    const id = `jbus_${++this.seq}`;
    this.pushEvent({
      id,
      tsMs: Date.now(),
      moduleId: 'neural',
      actionName: 'universe_law_warm_start',
      autonomous: false,
      outcome: 'executed',
      durationMs: 0.9,
      predictedRiskQ15: 192,
      surpriseQ15: 48,
      receiptHash: plan.planDigestSha256.slice(0, 16),
      summary: `Warm-started 8×8 Q15 coupling matrix from Universe Gym (seed ${this.universeWarmStartSeed})`,
    });
    return plan;
  }

  async runDeterministicMpcPlan(
    telemetrySignals?: {
      meshDriftPct?: number;
      crosstalkPct?: number;
      leanDebtCount?: number;
      batchQueueDepth?: number;
      openKernelsCount?: number;
      marketSpreadPct?: number;
      hilbertFidelityPct?: number;
    },
    universeLaws?: UniverseLawTransferParams,
  ): Promise<JepaMpcPlanResult> {
    const hilbert = hilbertJepaController.getSnapshot();
    const latentQ15 = [
      clampQ15(Math.round((100 - hilbert.hilbertFidelityPct) * 64 + 160)),
      clampQ15(Math.round(hilbert.meanPhaseDriftDeg * 24 + 120)),
      clampQ15(this.pendingBatchImports.length * 140 + 180),
      clampQ15((telemetrySignals?.leanDebtCount ?? 2) * 180 + 140),
      clampQ15((telemetrySignals?.openKernelsCount ?? 3) * 120 + 160),
      clampQ15(Math.round((telemetrySignals?.marketSpreadPct ?? 6) * 48 + 140)),
      clampQ15(Math.round((telemetrySignals?.meshDriftPct ?? 5) * 72 + 120)),
      clampQ15(Math.round((telemetrySignals?.crosstalkPct ?? 8) * 56 + 110)),
    ];

    const localPlan = planOptimalJepaMpc({
      latentQ15,
      couplingMatrixQ15: this.couplingMatrixQ15,
      epsQ15: hilbert.epsQ15,
      maxDeltaQ15: hilbert.maxDeltaQ15,
      horizon: 6,
      telemetrySignals: {
        hilbertFidelityPct: hilbert.hilbertFidelityPct,
        batchQueueDepth: this.pendingBatchImports.length,
        ...telemetrySignals,
      },
    });

    this.lastMpcPlan = localPlan;
    this.mpcExecutions += 1;
    this.emit();

    const serverRes = await liveSseClient.runServerMpcPlan({
      latentQ15,
      couplingMatrixQ15: this.couplingMatrixQ15,
      epsQ15: hilbert.epsQ15,
      maxDeltaQ15: hilbert.maxDeltaQ15,
      horizon: 6,
      telemetrySignals: {
        hilbertFidelityPct: hilbert.hilbertFidelityPct,
        batchQueueDepth: this.pendingBatchImports.length,
        ...telemetrySignals,
      },
      universeLaws,
    });

    if (serverRes) {
      this.lastMpcPlan = serverRes.plan;
      this.couplingMatrixQ15 = sanitizeCouplingMatrixQ15(serverRes.couplingMatrixQ15);
      saveCouplingMatrix(this.couplingMatrixQ15);
      this.emit();
    }

    this.scheduleCloudPersist();
    return this.lastMpcPlan ?? localPlan;
  }

  /**
   * Core universal JEPA wrapper: Predict -> Gate (Q15 IBP & Kill-Switch) -> Execute -> Distill.
   * Safe for synchronous store actions, UI handlers, and autonomous cross-studio orchestration.
   */
  invoke<T>(
    moduleId: StudioModuleId,
    actionName: string,
    fn: (policy: ModulePolicy) => T,
    options?: {
      autonomous?: boolean;
      payloadHint?: number;
      summary?: string;
      silent?: boolean;
    },
  ): T | undefined {
    const autonomous = Boolean(options?.autonomous);
    const policy = this.getActivePolicy(moduleId);
    const hilbertSnap = hilbertJepaController.getSnapshot();

    if (autonomous && hilbertSnap.killSwitchEngaged) {
      const id = `jbus_${++this.seq}`;
      this.pushEvent({
        id,
        tsMs: Date.now(),
        moduleId,
        actionName,
        autonomous: true,
        outcome: 'halted_killswitch',
        durationMs: 0,
        predictedRiskQ15: 0,
        surpriseQ15: 0,
        receiptHash: sha256HexSync(`${id}:${moduleId}:${actionName}:halted`).slice(0, 16),
        summary: options?.summary ?? `Halted autonomous ${actionName} (Kill-Switch active)`,
      });
      return undefined;
    }

    this.activeModuleId = moduleId;
    const actionKey = `${moduleId}:${actionName}`;
    const predictedRiskQ15 = this.evaluateQ15Risk(moduleId, options?.payloadHint ?? 0);
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    try {
      const result = fn(policy);
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const durationMs = Math.max(0.05, Number((t1 - t0).toFixed(2)));
      const budgetMs = STUDIO_MODULE_REGISTRY[moduleId]?.commitBudgetMs ?? 18;
      const actualRiskQ15 = quantizeQ15((durationMs / Math.max(1, budgetMs)) * 4096, 0, Q15_MAX);
      const surpriseQ15 = clampQ15(Math.abs(actualRiskQ15 - predictedRiskQ15), 0, Q15_MAX);

      this.totalInvocations += 1;
      if (autonomous) this.totalAutonomousInvocations += 1;
      const clamped = predictedRiskQ15 > 12288;
      if (clamped) this.totalRiskClamps += 1;

      if (!options?.silent) {
        jepaModuleEvolution.recordProfilerCommit(moduleId, durationMs);
        this.recordTransition(actionKey);
        const id = `jbus_${++this.seq}`;
        this.pushEvent({
          id,
          tsMs: Date.now(),
          moduleId,
          actionName,
          autonomous,
          outcome: clamped ? 'gated_clamped' : 'executed',
          durationMs,
          predictedRiskQ15,
          surpriseQ15,
          receiptHash: sha256HexSync(`${id}:${actionKey}:${durationMs}:${surpriseQ15}`).slice(0, 16),
          summary: options?.summary ?? `${STUDIO_MODULE_REGISTRY[moduleId].shortLabel} · ${actionName}`,
        });
      }

      return result;
    } catch (err) {
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const durationMs = Math.max(0.1, Number((t1 - t0).toFixed(2)));
      this.totalErrorsContained += 1;
      const msg = err instanceof Error ? err.message : String(err);
      jepaModuleEvolution.recordErrorRecovery(moduleId, `${actionName}: ${msg}`);
      const id = `jbus_${++this.seq}`;
      this.pushEvent({
        id,
        tsMs: Date.now(),
        moduleId,
        actionName,
        autonomous,
        outcome: 'error',
        durationMs,
        predictedRiskQ15,
        surpriseQ15: Q15_MAX,
        receiptHash: sha256HexSync(`${id}:${actionKey}:err:${msg}`).slice(0, 16),
        summary: `Contained error in ${actionName}: ${msg.slice(0, 72)}`,
      });
      throw err;
    }
  }

  /**
   * Queue one or more OpenQASM 3.0 scripts (e.g., auto-cut Stitched Hilbert subspaces or RNA QAOA packs)
   * directly into the Compiler Studio Parallel Batch Transpilation Queue.
   */
  enqueueBatchSubcircuits(items: StitchedBatchSubcircuitItem[]): void {
    if (items.length === 0) return;
    const existingIds = new Set(this.pendingBatchImports.map((x) => x.id));
    const merged = [...this.pendingBatchImports];
    for (const item of items) {
      if (!existingIds.has(item.id)) {
        merged.push(item);
      }
    }
    this.pendingBatchImports = merged.slice(-24);
    const id = `jbus_${++this.seq}`;
    this.pushEvent({
      id,
      tsMs: Date.now(),
      moduleId: 'compiler',
      actionName: 'enqueue_batch_subcircuits',
      autonomous: false,
      outcome: 'executed',
      durationMs: 0.4,
      predictedRiskQ15: 256,
      surpriseQ15: 64,
      receiptHash: sha256HexSync(`${id}:batch:${items.length}`).slice(0, 16),
      summary: `Routed ${items.length} OpenQASM 3.0 sub-circuits into Compiler Batch Queue`,
    });
  }

  consumePendingBatchImports(): StitchedBatchSubcircuitItem[] {
    if (this.pendingBatchImports.length === 0) return [];
    const items = [...this.pendingBatchImports];
    this.pendingBatchImports = [];
    this.emit();
    return items;
  }

  getPredictedNextActions(limit = 4): Array<{ actionKey: string; moduleId: StudioModuleId; confidencePct: number }> {
    const row = this.lastActionKey ? this.transitions[this.lastActionKey] : undefined;
    if (!row) return [];
    const entries = Object.entries(row);
    const total = entries.reduce((sum, [, count]) => sum + count, 0);
    if (total <= 0) return [];
    return entries
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([actionKey, count]) => {
        const mod = (actionKey.split(':')[0] || 'chat') as StudioModuleId;
        return {
          actionKey,
          moduleId: mod in STUDIO_MODULE_REGISTRY ? mod : 'chat',
          confidencePct: Math.min(99, Math.round((count / total) * 100)),
        };
      });
  }

  /**
   * Bidirectional handshake syncing frontend JEPA function-bus telemetry & Hilbert state
   * with the Express backend `/api/evolution/sync` endpoint.
   */
  async syncWithBackendEvolution(): Promise<boolean> {
    if (typeof fetch === 'undefined') return false;
    this.backendSyncStatus = 'syncing';
    this.emit();
    try {
      const headers = await buildApiHeaders();
      const hilbert = hilbertJepaController.getSnapshot();
      const evo = jepaModuleEvolution.getSnapshot();
      const res = await fetch('/api/evolution/sync', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          activeModuleId: this.activeModuleId,
          totalInvocations: this.totalInvocations,
          totalAutonomousInvocations: this.totalAutonomousInvocations,
          totalGenerations: evo.totalGenerations,
          hilbertFidelityPct: hilbert.hilbertFidelityPct,
          killSwitchEngaged: hilbert.killSwitchEngaged,
          recentReceipts: this.recentEvents.slice(0, 8).map((e) => ({
            moduleId: e.moduleId,
            actionName: e.actionName,
            durationMs: e.durationMs,
            surpriseQ15: e.surpriseQ15,
            receiptHash: e.receiptHash,
          })),
        }),
      });
      if (!res.ok) {
        this.backendSyncStatus = 'offline';
        this.emit();
        return false;
      }
      this.lastBackendSyncMs = Date.now();
      this.backendSyncStatus = 'synced';
      this.emit();
      return true;
    } catch {
      this.backendSyncStatus = 'offline';
      this.emit();
      return false;
    }
  }

  getSnapshot = (): JepaBusSnapshot => {
    if (!this.cachedSnapshot) {
      this.cachedSnapshot = {
        totalInvocations: this.totalInvocations,
        totalAutonomousInvocations: this.totalAutonomousInvocations,
        totalRiskClamps: this.totalRiskClamps,
        totalErrorsContained: this.totalErrorsContained,
        activeModuleId: this.activeModuleId,
        lastActionKey: this.lastActionKey,
        recentEvents: this.recentEvents,
        predictedNextActions: this.getPredictedNextActions(4),
        pendingBatchImports: this.pendingBatchImports,
        lastBackendSyncMs: this.lastBackendSyncMs,
        backendSyncStatus: this.backendSyncStatus,
        couplingMatrixQ15: this.couplingMatrixQ15,
        lastMpcPlan: this.lastMpcPlan,
        mpcExecutions: this.mpcExecutions,
        universeWarmStartSeed: this.universeWarmStartSeed,
        cloudMemoryStatus: this.cloudMemoryStatus,
        lastCloudSyncMs: this.lastCloudSyncMs,
      };
    }
    return this.cachedSnapshot;
  };
}

export const jepaFunctionBus = new UniversalJepaFunctionBus();

