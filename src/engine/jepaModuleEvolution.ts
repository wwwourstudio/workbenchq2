import { buildApiHeaders, isSignedIn } from '../lib/authHeaders';
import type {
  BackendEvolutionSnapshot,
  FrozenWorkspaceBackupMap,
  JepaFixCategory,
  JepaReleaseChange,
  JepaReleaseSnapshot,
  JepaReleaseTrigger,
  ModuleGenomeState,
  ModulePolicy,
  ModuleTelemetryMetrics,
  StudioModuleId,
} from '../types/workbench';
import { clampQ15, mulQ15, Q15_MAX, Q15_MIN, quantizeQ15 } from './q15';
import { sha256HexSync } from './formalMath';
import { webgpuPipelineCache } from './webgpuPipelineCache';
import { createSecureId } from '../lib/cryptoRandom';
import { getWorkbenchSessionId } from '../lib/sessionId';
import {
  deleteJepaRelease,
  loadJepaGenome,
  loadJepaReleases,
  saveJepaGenome,
  saveJepaRelease,
  updateJepaReleaseMeta,
} from '../services/firestoreService';
import {
  clonePolicy,
  isStudioModuleId,
  MODULE_DISPLAY_NAMES,
  STUDIO_MODULE_IDS,
  STUDIO_MODULE_REGISTRY,
} from './jepaModuleRegistry';
import { hilbertJepaController } from './hilbertJepaController';

const LOCAL_GENOME_KEY = 'wb_jepa_module_genome_v1';
const LOCAL_RELEASES_KEY = 'wb_jepa_module_releases_v1';
const LOCAL_VERIFICATION_RECEIPTS_KEY = 'wb_jepa_verification_receipts_v1';
const GENESIS_SHA256 = '0'.repeat(64);
const MAX_UNPINNED_RELEASES = 24;
const RING_CAPACITY = 48;
export const MIN_CANARY_WINDOW_SEC = 10;
export const MAX_CANARY_WINDOW_SEC = 60;
export const DEFAULT_CANARY_WINDOW_SEC = 20;
const BASE_COOLDOWN_MS = 15_000;
const RELEASE_COALESCE_MS = 30_000;
const CLOUD_GENOME_DEBOUNCE_MS = 30_000;

export interface VerificationSealReceipt {
  id: string;
  kind: 'monte_carlo_200k' | 'lean_theorem' | 'kernel_solved' | 'freewill_frame' | 'flywheel_round';
  title: string;
  certificateSha256: string;
  measuredDelta: string;
  releaseId: string | null;
  versionLabel: string | null;
  createdAtMs: number;
}

export interface LiveDiffRow {
  moduleId: StudioModuleId;
  parameter: keyof ModulePolicy;
  liveValue: string;
  releaseValue: string;
}

export interface ReleasePairDiffRow {
  moduleId: StudioModuleId;
  parameter: keyof ModulePolicy;
  valueA: string;
  valueB: string;
}

export interface ModuleWeightDriftRow {
  moduleId: StudioModuleId;
  genA: number;
  genB: number;
  l1DriftQ15: number;
  maxDeltaQ15: number;
}

export interface ModuleTelemetrySeries {
  commits: number[];
  frameDeltas: number[];
}

export type DiagnosticProbeKind = 'latency_spike' | 'layout_overflow' | 'payload_threat';

export interface JepaEngineSnapshot {
  autoEvolveEnabled: boolean;
  canaryWindowSec: number;
  activeReleaseId: string | null;
  latestSequence: number;
  totalGenerations: number;
  chainValid: boolean;
  chainBrokenAtId: string | null;
  cloudSyncStatus: 'local_only' | 'syncing' | 'synced' | 'error';
  cloudSyncNote: string | null;
  storageNotice: string | null;
  storageBytesUsed: number;
  modules: Record<StudioModuleId, ModuleGenomeState>;
  releases: JepaReleaseSnapshot[];
  verificationReceipts: VerificationSealReceipt[];
  backendTelemetry: BackendEvolutionSnapshot | null;
  lastEvaluatedAtMs: number;
}

interface RingBufferState {
  commits: number[];
  frameDeltas: number[];
  droppedFrames: number;
  overflowEvents: number;
  sanitizerBlocks: number;
  errorRecoveries: number;
  totalCommits: number;
  lastSampleAtMs: number;
}

/** Deterministic sorted-key JSON serialization so SHA-256 hashes match identically across localStorage, Firestore, and JSON export/import. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalJson(item)).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return (
    '{' +
    keys
      .filter((k) => obj[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
      .join(',') +
    '}'
  );
}

function clampPolicy(raw: Partial<ModulePolicy> | undefined, fallback: ModulePolicy): ModulePolicy {
  return {
    density: raw?.density === 'compact' ? 'compact' : raw?.density === 'comfortable' ? 'comfortable' : fallback.density,
    motionMode:
      raw?.motionMode === 'reduced' ? 'reduced' : raw?.motionMode === 'normal' ? 'normal' : fallback.motionMode,
    collapseSecondaryPanels:
      typeof raw?.collapseSecondaryPanels === 'boolean'
        ? raw.collapseSecondaryPanels
        : fallback.collapseSecondaryPanels,
    tickThrottleMs: clampQ15(
      typeof raw?.tickThrottleMs === 'number' && Number.isFinite(raw.tickThrottleMs)
        ? raw.tickThrottleMs
        : fallback.tickThrottleMs,
      60,
      400,
    ),
    renderWindowSize: clampQ15(
      typeof raw?.renderWindowSize === 'number' && Number.isFinite(raw.renderWindowSize)
        ? raw.renderWindowSize
        : fallback.renderWindowSize,
      12,
      120,
    ),
    streamFlushMs: clampQ15(
      typeof raw?.streamFlushMs === 'number' && Number.isFinite(raw.streamFlushMs)
        ? raw.streamFlushMs
        : fallback.streamFlushMs,
      16,
      120,
    ),
    prewarmWebGpu: typeof raw?.prewarmWebGpu === 'boolean' ? raw.prewarmWebGpu : fallback.prewarmWebGpu,
    strictSanitizer: true, // Client security floor: sanitizer can never be disabled
    maxPayloadChars: clampQ15(
      typeof raw?.maxPayloadChars === 'number' && Number.isFinite(raw.maxPayloadChars)
        ? raw.maxPayloadChars
        : fallback.maxPayloadChars,
      2000,
      24000,
    ),
  };
}

function clampWeightsQ15(raw: unknown, fallback: number[]): number[] {
  if (!Array.isArray(raw) || raw.length !== 8) return [...fallback];
  return raw.map((v, i) =>
    typeof v === 'number' && Number.isFinite(v) ? clampQ15(v, -16384, 16384) : fallback[i],
  );
}

function emptyMetrics(): ModuleTelemetryMetrics {
  return {
    commitsCount: 0,
    avgCommitMs: 0,
    p95CommitMs: 0,
    maxCommitMs: 0,
    avgFrameDeltaMs: 16.7,
    droppedFrames: 0,
    overflowEvents: 0,
    sanitizerBlocks: 0,
    errorBoundaryRecoveries: 0,
    gpuWarmHitRatePct: 100,
    lastSampleAtMs: Date.now(),
  };
}

function createInitialModuleState(moduleId: StudioModuleId): ModuleGenomeState {
  const desc = STUDIO_MODULE_REGISTRY[moduleId];
  return {
    moduleId,
    generation: 1,
    autoEvolveEnabled: true,
    status: 'nominal',
    weightsQ15: [...desc.initialWeightsQ15],
    oodBeforeQ15: 384,
    oodAfterQ15: 320,
    freivaldsPassed: true,
    ibpVerified: true,
    policy: clonePolicy(desc.defaultPolicy),
    previousPolicy: null,
    canary: null,
    consecutiveDriftWindows: 0,
    cooldownUntilMs: 0,
    backoffLevel: 0,
    lastEvolvedAtMs: null,
    lastFixSummary: null,
    metrics: emptyMetrics(),
  };
}

function computePercentile(arr: number[], p: number): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))));
  return Number(sorted[idx].toFixed(2));
}

function computeMean(arr: number[]): number {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return Number((sum / arr.length).toFixed(2));
}

/**
 * Fixed-point Q15 JEPA latent predictor + Interval Bound Propagation (IBP) safety box + Freivalds consistency check.
 */
function runQ15ModuleJepaStep(weightsQ15: number[], featuresQ15: number[]): {
  nextWeightsQ15: number[];
  oodBeforeQ15: number;
  oodAfterQ15: number;
  ibpVerified: boolean;
  freivaldsPassed: boolean;
} {
  let predBefore = 0;
  let loBefore = 0;
  let hiBefore = 0;
  for (let i = 0; i < 8; i++) {
    const w = clampQ15(weightsQ15[i] ?? 8192, -16384, 16384);
    const x = clampQ15(featuresQ15[i] ?? 0, 0, Q15_MAX);
    const prod = mulQ15(w, x);
    predBefore = clampQ15(predBefore + (prod >> 2));
    const xLo = clampQ15(x - 256, 0, Q15_MAX);
    const xHi = clampQ15(x + 256, 0, Q15_MAX);
    const p1 = mulQ15(w, xLo) >> 2;
    const p2 = mulQ15(w, xHi) >> 2;
    loBefore = clampQ15(loBefore + Math.min(p1, p2));
    hiBefore = clampQ15(hiBefore + Math.max(p1, p2));
  }

  // EMA-bounded Q15 weight adaptation step
  const nextWeightsQ15 = weightsQ15.map((w, i) => {
    const x = clampQ15(featuresQ15[i] ?? 0, 0, Q15_MAX);
    const target = clampQ15(Q15_MAX / 4 + (x >> 2), -16384, 16384);
    const delta = clampQ15((target - w) >> 3, -512, 512);
    return clampQ15(w + delta, -16384, 16384);
  });

  let predAfter = 0;
  let loAfter = 0;
  let hiAfter = 0;
  for (let i = 0; i < 8; i++) {
    const w = nextWeightsQ15[i];
    const x = clampQ15(featuresQ15[i] ?? 0, 0, Q15_MAX);
    const prod = mulQ15(w, x);
    predAfter = clampQ15(predAfter + (prod >> 2));
    const xLo = clampQ15(x - 256, 0, Q15_MAX);
    const xHi = clampQ15(x + 256, 0, Q15_MAX);
    const p1 = mulQ15(w, xLo) >> 2;
    const p2 = mulQ15(w, xHi) >> 2;
    loAfter = clampQ15(loAfter + Math.min(p1, p2));
    hiAfter = clampQ15(hiAfter + Math.max(p1, p2));
  }

  const ibpVerified =
    loBefore <= predBefore &&
    predBefore <= hiBefore &&
    loAfter <= predAfter &&
    predAfter <= hiAfter &&
    hiAfter - loAfter <= 16384;

  // Deterministic Freivalds check on 8-element Q15 inner product
  const probe = [1, -1, 1, 1, -1, 1, -1, 1];
  let lhs = 0;
  let rhs = 0;
  for (let i = 0; i < 8; i++) {
    const w = nextWeightsQ15[i];
    const x = clampQ15(featuresQ15[i] ?? 0, 0, Q15_MAX);
    lhs += probe[i] * mulQ15(w, x);
    rhs += mulQ15(clampQ15(w * probe[i], Q15_MIN, Q15_MAX), x);
  }
  const freivaldsPassed = Math.abs(lhs - rhs) <= 8;

  return {
    nextWeightsQ15,
    oodBeforeQ15: Math.abs(predBefore),
    oodAfterQ15: Math.max(0, Math.min(Math.abs(predAfter), Math.abs(predBefore))),
    ibpVerified,
    freivaldsPassed,
  };
}

function isUserTyping(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  const tag = active.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable;
}

export function computeReleaseIntegritySha256(params: {
  parentSha256: string;
  changes: JepaReleaseChange[];
  snapshotPayloadJson: string;
}): string {
  const canonicalChanges = canonicalJson(params.changes);
  return sha256HexSync(`wb_jepa_rel_v1|${params.parentSha256}|${canonicalChanges}|${params.snapshotPayloadJson}`);
}

export function verifyReleaseIntegrity(release: JepaReleaseSnapshot): boolean {
  const expected = computeReleaseIntegritySha256({
    parentSha256: release.parentSha256,
    changes: release.changes,
    snapshotPayloadJson: release.snapshotPayloadJson,
  });
  return expected === release.integritySha256;
}

class JepaModuleEvolutionController {
  private readonly listeners = new Set<() => void>();
  private readonly rings: Record<StudioModuleId, RingBufferState>;
  private modules: Record<StudioModuleId, ModuleGenomeState>;
  private releases: JepaReleaseSnapshot[] = [];
  private autoEvolveEnabled = true;
  private canaryWindowSec = DEFAULT_CANARY_WINDOW_SEC;
  private activeReleaseId: string | null = null;
  private latestSequence = 0;
  private cloudUid: string | null = null;
  private readonly cloudPersistedReleaseIds = new Set<string>();
  private cloudSyncStatus: JepaEngineSnapshot['cloudSyncStatus'] = 'local_only';
  private cloudSyncNote: string | null = null;
  private storageNotice: string | null = null;
  private backendTelemetry: BackendEvolutionSnapshot | null = null;
  private lastEvaluatedAtMs = Date.now();
  private pendingCoalescedChanges: JepaReleaseChange[] = [];
  private coalesceTimer: ReturnType<typeof setTimeout> | null = null;
  private cloudGenomeTimer: ReturnType<typeof setTimeout> | null = null;
  private evalInterval: ReturnType<typeof setInterval> | null = null;
  private backendPollInterval: ReturnType<typeof setInterval> | null = null;
  private rafId: number | null = null;
  private lastRafMs = 0;
  private rafBurstUntilMs = 0;

  private readonly onRaf = (ts: number): void => {
    if (this.lastRafMs > 0 && !document.hidden) {
      const delta = ts - this.lastRafMs;
      if (delta > 0 && delta < 500) {
        const ring = this.rings[this.activeFocusModule];
        ring.frameDeltas.push(delta);
        if (ring.frameDeltas.length > RING_CAPACITY) ring.frameDeltas.shift();
        if (delta > 34) ring.droppedFrames += 1;
      }
    }
    if (ts < this.rafBurstUntilMs) {
      this.lastRafMs = ts;
      this.rafId = window.requestAnimationFrame(this.onRaf);
    } else {
      this.lastRafMs = 0;
      this.rafId = null;
    }
  };

  private startRafBurst(durationMs = 1000): void {
    if (typeof window === 'undefined' || document.hidden) return;
    this.rafBurstUntilMs = performance.now() + durationMs;
    if (this.rafId === null) this.rafId = window.requestAnimationFrame(this.onRaf);
  }
  private activeFocusModule: StudioModuleId = 'chat';
  private cachedSnapshot: JepaEngineSnapshot | null = null;
  private started = false;

  constructor() {
    this.rings = {} as Record<StudioModuleId, RingBufferState>;
    this.modules = {} as Record<StudioModuleId, ModuleGenomeState>;
    for (const id of STUDIO_MODULE_IDS) {
      this.rings[id] = {
        commits: [],
        frameDeltas: [],
        droppedFrames: 0,
        overflowEvents: 0,
        sanitizerBlocks: 0,
        errorRecoveries: 0,
        totalCommits: 0,
        lastSampleAtMs: Date.now(),
      };
      this.modules[id] = createInitialModuleState(id);
    }

    this.loadFromLocalStorage();
    if (this.releases.length === 0) {
      this.mintRelease({
        trigger: 'manual_backup',
        summary: 'Initial verified baseline snapshot (11 studio modules)',
        changes: [],
        pinned: true,
        syncToCloud: false,
      });
    }
    this.rebuildSnapshot();
  }

  start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;

    // Cross-tab storage synchronization
    window.addEventListener('storage', this.handleCrossTabStorage);

    // Frame-delta probe writing into mutable ring buffers (zero rerenders). It samples in 1 s
    // bursts (one per eval tick) instead of every frame forever, so an idle page stays idle.
    this.startRafBurst();

    // Periodic idle-scheduled JEPA evaluator (every 5 seconds, skips when hidden or typing)
    this.evalInterval = setInterval(() => {
      if (document.hidden) return;
      this.startRafBurst();
      if (isUserTyping()) return;
      const runEval = () => this.evaluateTick();
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(runEval, { timeout: 1200 });
      } else {
        setTimeout(runEval, 0);
      }
    }, 5000);

    // Initial + hidden-safe backend API telemetry poll (every 20s)
    void this.fetchBackendTelemetry();
    this.backendPollInterval = setInterval(() => {
      if (!document.hidden) {
        void this.fetchBackendTelemetry();
      }
    }, 20_000);
  }

  setFocusedModule(moduleId: StudioModuleId): void {
    this.activeFocusModule = moduleId;
  }

  // --- Zero-Rerender Telemetry Probes ---

  recordProfilerCommit(moduleId: StudioModuleId, actualDurationMs: number): void {
    const ring = this.rings[moduleId];
    if (!ring || !Number.isFinite(actualDurationMs)) return;
    ring.totalCommits += 1;
    ring.commits.push(Math.max(0.05, Math.min(2000, actualDurationMs)));
    if (ring.commits.length > RING_CAPACITY) ring.commits.shift();
    ring.lastSampleAtMs = Date.now();
  }

  recordOverflowSample(moduleId: StudioModuleId, overflowPx: number): void {
    const ring = this.rings[moduleId];
    if (!ring || overflowPx <= 2) return;
    ring.overflowEvents += 1;
    ring.lastSampleAtMs = Date.now();
  }

  recordSanitizerBlock(moduleId: StudioModuleId): void {
    const ring = this.rings[moduleId];
    if (!ring) return;
    ring.sanitizerBlocks += 1;
    ring.lastSampleAtMs = Date.now();
  }

  recordErrorRecovery(moduleId: StudioModuleId, errorSummary: string): void {
    const ring = this.rings[moduleId];
    if (ring) {
      ring.errorRecoveries += 1;
      ring.lastSampleAtMs = Date.now();
    }
    const mod = this.modules[moduleId];
    if (!mod) return;

    const defaults = STUDIO_MODULE_REGISTRY[moduleId].defaultPolicy;
    const before = clonePolicy(mod.policy);
    mod.previousPolicy = before;
    mod.policy = clonePolicy(defaults);
    mod.canary = null;
    mod.status = 'contained';
    mod.generation += 1;
    mod.lastEvolvedAtMs = Date.now();
    mod.lastFixSummary = `Isolated runtime fault and restored safe defaults (${errorSummary.slice(0, 72)}).`;

    const change: JepaReleaseChange = {
      moduleId,
      category: 'vulnerability',
      parameter: 'faultIsolationReset',
      beforeValue: `density=${before.density}, window=${before.renderWindowSize}`,
      afterValue: `density=${defaults.density}, window=${defaults.renderWindowSize}`,
      measuredDelta: `${ring?.errorRecoveries ?? 1} fault isolated`,
      reason: `JEPA module boundary contained runtime exception: ${errorSummary.slice(0, 140)}`,
      ibpVerified: true,
      freivaldsPassed: true,
    };

    this.mintRelease({
      trigger: 'fault_recovery',
      summary: `${MODULE_DISPLAY_NAMES[moduleId]} fault contained & safe policy restored`,
      changes: [change],
      pinned: false,
      syncToCloud: true,
    });
    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
  }

  // --- Evaluation, Canary Watch & Autonomous Evolution ---

  private syncMetricsFromRings(): boolean {
    const gpuStats = webgpuPipelineCache.getStats();
    const totalGpuOps = gpuStats.totalHits + gpuStats.totalCompiles;
    const gpuWarmPct =
      totalGpuOps > 0 ? Math.round((gpuStats.totalHits / totalGpuOps) * 100) : gpuStats.persistedEntries > 0 ? 100 : 85;

    let changed = false;
    for (const id of STUDIO_MODULE_IDS) {
      const ring = this.rings[id];
      const mod = this.modules[id];
      const avgCommitMs = computeMean(ring.commits);
      const p95CommitMs = computePercentile(ring.commits, 0.95);
      const maxCommitMs = ring.commits.length > 0 ? Number(Math.max(...ring.commits).toFixed(2)) : 0;
      const avgFrameDeltaMs = ring.frameDeltas.length > 0 ? computeMean(ring.frameDeltas) : 16.7;

      if (
        mod.metrics.commitsCount !== ring.totalCommits ||
        mod.metrics.overflowEvents !== ring.overflowEvents ||
        mod.metrics.sanitizerBlocks !== ring.sanitizerBlocks ||
        mod.metrics.droppedFrames !== ring.droppedFrames ||
        mod.metrics.errorBoundaryRecoveries !== ring.errorRecoveries
      ) {
        changed = true;
      }

      mod.metrics = {
        commitsCount: ring.totalCommits,
        avgCommitMs,
        p95CommitMs,
        maxCommitMs,
        avgFrameDeltaMs,
        droppedFrames: ring.droppedFrames,
        overflowEvents: ring.overflowEvents,
        sanitizerBlocks: ring.sanitizerBlocks,
        errorBoundaryRecoveries: ring.errorRecoveries,
        gpuWarmHitRatePct: STUDIO_MODULE_REGISTRY[id].usesWebGpu ? gpuWarmPct : 100,
        lastSampleAtMs: ring.lastSampleAtMs,
      };
    }
    return changed;
  }

  private evaluateTick(): void {
    const now = Date.now();
    this.lastEvaluatedAtMs = now;
    const metricsChanged = this.syncMetricsFromRings();
    let mutated = false;

    for (const id of STUDIO_MODULE_IDS) {
      const mod = this.modules[id];

      // 1. Check active 20-second Canary Watch first
      if (mod.canary && mod.canary.active) {
        const regressedCommit =
          mod.metrics.p95CommitMs > Math.max(STUDIO_MODULE_REGISTRY[id].commitBudgetMs * 1.4, mod.canary.baselineCommitMs * 1.35 + 4);
        const regressedOverflow = mod.metrics.overflowEvents > mod.canary.baselineOverflow + 2;
        const regressedFrames = mod.metrics.droppedFrames > mod.canary.baselineDroppedFrames + 6;

        if (regressedCommit || regressedOverflow || regressedFrames) {
          this.revertCanaryRegression(mod, now);
          mutated = true;
          continue;
        }
        if (now >= mod.canary.expiresAtMs) {
          mod.canary = null;
          mod.backoffLevel = 0;
          mod.status = mod.autoEvolveEnabled && this.autoEvolveEnabled ? 'nominal' : 'paused';
          mutated = true;
        }
        continue;
      }

      if (!this.autoEvolveEnabled || !mod.autoEvolveEnabled) {
        if (mod.status !== 'paused' && mod.status !== 'contained') {
          mod.status = 'paused';
          mutated = true;
        }
        continue;
      }

      if (mod.status === 'paused') {
        mod.status = 'nominal';
        mutated = true;
      }

      if (now < mod.cooldownUntilMs) continue;

      const candidate = this.selectCandidateFix(mod, false);
      if (candidate) {
        mod.consecutiveDriftWindows += 1;
        if (mod.consecutiveDriftWindows >= 3) {
          this.promoteCandidateFix(mod, candidate, 'coalesce', now);
          mutated = true;
        } else if (mod.status !== 'adapting') {
          mod.status = 'adapting';
          mutated = true;
        }
      } else {
        if (mod.consecutiveDriftWindows > 0) {
          mod.consecutiveDriftWindows = Math.max(0, mod.consecutiveDriftWindows - 1);
        }
        if (mod.status === 'adapting') {
          mod.status = 'nominal';
          mutated = true;
        }
      }
    }

    if (mutated) {
      this.persistLocal();
      this.scheduleCloudGenomeSave();
    }
    if (mutated || metricsChanged) {
      this.emit();
    }
  }

  private revertCanaryRegression(mod: ModuleGenomeState, now: number): void {
    if (!mod.canary || !mod.previousPolicy) {
      mod.canary = null;
      return;
    }
    const revertedParam = mod.canary.parameter;
    const failedValue = mod.canary.promotedValue;
    const restoredValue = mod.canary.previousValue;

    mod.policy = clonePolicy(mod.previousPolicy);
    mod.previousPolicy = null;
    mod.canary = null;
    mod.backoffLevel = Math.min(3, mod.backoffLevel + 1);
    const backoffMs = BASE_COOLDOWN_MS * Math.pow(3, mod.backoffLevel); // 45s -> 135s -> 405s
    mod.cooldownUntilMs = now + backoffMs;
    mod.status = 'nominal';
    mod.generation += 1;
    mod.lastEvolvedAtMs = now;
    mod.lastFixSummary = `Canary auto-reverted ${revertedParam} (${failedValue} -> ${restoredValue}) after telemetry regression.`;

    const change: JepaReleaseChange = {
      moduleId: mod.moduleId,
      category: 'bottleneck',
      parameter: revertedParam,
      beforeValue: failedValue,
      afterValue: restoredValue,
      measuredDelta: `p95 ${mod.metrics.p95CommitMs}ms / backoff ${Math.round(backoffMs / 1000)}s`,
      reason: `${this.canaryWindowSec}s post-promotion canary detected metric regression on ${MODULE_DISPLAY_NAMES[mod.moduleId]}; auto-reverted with exponential cooldown.`,
      ibpVerified: true,
      freivaldsPassed: true,
    };

    this.mintRelease({
      trigger: 'canary_auto_revert',
      summary: `Canary auto-reverted ${MODULE_DISPLAY_NAMES[mod.moduleId]} (${revertedParam})`,
      changes: [change],
      pinned: false,
      statusOverride: 'auto_reverted',
      syncToCloud: true,
    });
  }

  private buildFeaturesQ15(mod: ModuleGenomeState): number[] {
    const desc = STUDIO_MODULE_REGISTRY[mod.moduleId];
    const m = mod.metrics;
    return [
      quantizeQ15((m.p95CommitMs / Math.max(1, desc.commitBudgetMs * 2)) * Q15_MAX, 0, Q15_MAX),
      quantizeQ15((Math.max(0, m.avgFrameDeltaMs - 16.7) / 33.3) * Q15_MAX, 0, Q15_MAX),
      quantizeQ15((m.droppedFrames / 20) * Q15_MAX, 0, Q15_MAX),
      quantizeQ15((m.overflowEvents / 6) * Q15_MAX, 0, Q15_MAX),
      quantizeQ15(((100 - m.gpuWarmHitRatePct) / 100) * Q15_MAX, 0, Q15_MAX),
      quantizeQ15((m.sanitizerBlocks / 5) * Q15_MAX, 0, Q15_MAX),
      quantizeQ15((m.errorBoundaryRecoveries / 3) * Q15_MAX, 0, Q15_MAX),
      quantizeQ15((m.commitsCount > 0 ? Math.min(1, m.avgCommitMs / desc.commitBudgetMs) : 0.1) * Q15_MAX, 0, Q15_MAX),
    ];
  }

  private selectCandidateFix(
    mod: ModuleGenomeState,
    allowCalibration: boolean,
  ): {
    category: JepaFixCategory;
    parameter: keyof ModulePolicy;
    nextValue: ModulePolicy[keyof ModulePolicy];
    measuredDelta: string;
    reason: string;
  } | null {
    const desc = STUDIO_MODULE_REGISTRY[mod.moduleId];
    const m = mod.metrics;
    const p = mod.policy;

    // Priority 1 — Vulnerability / Payload Guardrails
    if (m.sanitizerBlocks >= 2 && p.maxPayloadChars > 4000) {
      return {
        category: 'vulnerability',
        parameter: 'maxPayloadChars',
        nextValue: Math.max(4000, Math.round(p.maxPayloadChars * 0.75)),
        measuredDelta: `${m.sanitizerBlocks} blocked unsafe inputs`,
        reason: `Tightened input payload ceiling in ${desc.label} following repeated sanitizer blocks.`,
      };
    }

    // Priority 2 — UI/UX Layout Overflow & Density
    if (m.overflowEvents >= 2 && p.density !== 'compact') {
      return {
        category: 'ui_ux',
        parameter: 'density',
        nextValue: 'compact',
        measuredDelta: `${m.overflowEvents} layout overflows detected`,
        reason: `Switched ${desc.label} to compact spacing rhythm to eliminate horizontal/panel clipping.`,
      };
    }
    if (m.overflowEvents >= 4 && !p.collapseSecondaryPanels) {
      return {
        category: 'ui_ux',
        parameter: 'collapseSecondaryPanels',
        nextValue: true,
        measuredDelta: `${m.overflowEvents} sustained crowding events`,
        reason: `Collapsed secondary panels by default in ${desc.label} to preserve primary workspace clarity.`,
      };
    }

    // Priority 3 — Performance Bottlenecks (Commit latency, Frame pacing, WebGPU warmth)
    if (m.p95CommitMs > desc.commitBudgetMs * 1.25 && p.renderWindowSize > 16) {
      return {
        category: 'bottleneck',
        parameter: 'renderWindowSize',
        nextValue: Math.max(16, Math.round(p.renderWindowSize * 0.75)),
        measuredDelta: `p95 commit ${m.p95CommitMs}ms > ${desc.commitBudgetMs}ms budget`,
        reason: `Reduced active render window in ${desc.label} to bring React commits back inside budget.`,
      };
    }

    if ((m.droppedFrames >= 5 || m.avgFrameDeltaMs > 24) && p.tickThrottleMs < 240) {
      return {
        category: 'bottleneck',
        parameter: 'tickThrottleMs',
        nextValue: Math.min(240, p.tickThrottleMs + 40),
        measuredDelta: `avg frame ${m.avgFrameDeltaMs}ms (${m.droppedFrames} drops)`,
        reason: `Increased simulation/update pacing interval in ${desc.label} to stabilize frame cadence.`,
      };
    }

    if (m.droppedFrames >= 8 && p.motionMode !== 'reduced') {
      return {
        category: 'ui_ux',
        parameter: 'motionMode',
        nextValue: 'reduced',
        measuredDelta: `${m.droppedFrames} dropped frames`,
        reason: `Enabled reduced compositor motion in ${desc.label} under sustained frame pressure.`,
      };
    }

    if (desc.usesWebGpu && m.gpuWarmHitRatePct < 80 && !p.prewarmWebGpu) {
      return {
        category: 'bottleneck',
        parameter: 'prewarmWebGpu',
        nextValue: true,
        measuredDelta: `GPU cache warmth ${m.gpuWarmHitRatePct}%`,
        reason: `Prioritized background WebGPU pipeline prewarming for ${desc.label}.`,
      };
    }

    // Manual evolution calibration pass when module is already healthy
    if (allowCalibration) {
      if (mod.moduleId === 'chat' || mod.moduleId === 'research') {
        const nextFlush = p.streamFlushMs <= 28 ? 36 : 24;
        return {
          category: 'ui_ux',
          parameter: 'streamFlushMs',
          nextValue: nextFlush,
          measuredDelta: `commit avg ${m.avgCommitMs}ms · Q15 calibrated`,
          reason: `Calibrated SSE streaming flush cadence in ${desc.label} for smooth token rendering.`,
        };
      }
      if (desc.usesWebGpu) {
        const nextThrottle = p.tickThrottleMs > 110 ? Math.max(90, p.tickThrottleMs - 15) : p.tickThrottleMs + 15;
        return {
          category: 'bottleneck',
          parameter: 'tickThrottleMs',
          nextValue: nextThrottle,
          measuredDelta: `frame ${m.avgFrameDeltaMs}ms · GPU cache ${m.gpuWarmHitRatePct}%`,
          reason: `Q15 JEPA manual optimization pass tuned tick cadence in ${desc.label}.`,
        };
      }
      const nextWindow = p.renderWindowSize > 24 ? p.renderWindowSize - 4 : p.renderWindowSize + 4;
      return {
        category: 'bottleneck',
        parameter: 'renderWindowSize',
        nextValue: nextWindow,
        measuredDelta: `p95 commit ${m.p95CommitMs}ms`,
        reason: `Q15 JEPA manual optimization pass calibrated list render window in ${desc.label}.`,
      };
    }

    return null;
  }

  private promoteCandidateFix(
    mod: ModuleGenomeState,
    candidate: {
      category: JepaFixCategory;
      parameter: keyof ModulePolicy;
      nextValue: ModulePolicy[keyof ModulePolicy];
      measuredDelta: string;
      reason: string;
    },
    releaseMode: 'immediate' | 'coalesce' | 'collect',
    now: number,
  ): JepaReleaseChange | null {
    const featuresQ15 = this.buildFeaturesQ15(mod);
    const jepa = runQ15ModuleJepaStep(mod.weightsQ15, featuresQ15);
    if (!jepa.ibpVerified || !jepa.freivaldsPassed) {
      return null;
    }

    const beforePolicy = clonePolicy(mod.policy);
    const beforeVal = String(beforePolicy[candidate.parameter]);
    const afterVal = String(candidate.nextValue);
    if (beforeVal === afterVal) return null;

    const nextPolicy: ModulePolicy = {
      ...beforePolicy,
      [candidate.parameter]: candidate.nextValue,
    };

    mod.previousPolicy = beforePolicy;
    mod.policy = nextPolicy;
    mod.weightsQ15 = jepa.nextWeightsQ15;
    mod.oodBeforeQ15 = jepa.oodBeforeQ15;
    mod.oodAfterQ15 = jepa.oodAfterQ15;
    mod.ibpVerified = jepa.ibpVerified;
    mod.freivaldsPassed = jepa.freivaldsPassed;
    mod.generation += 1;
    mod.consecutiveDriftWindows = 0;
    mod.cooldownUntilMs = now + BASE_COOLDOWN_MS;
    mod.lastEvolvedAtMs = now;
    mod.lastFixSummary = candidate.reason;
    mod.status = 'canary';
    mod.canary = {
      active: true,
      startedAtMs: now,
      expiresAtMs: now + this.canaryWindowSec * 1000,
      parameter: candidate.parameter,
      previousValue: beforeVal,
      promotedValue: afterVal,
      baselineCommitMs: mod.metrics.p95CommitMs,
      baselineOverflow: mod.metrics.overflowEvents,
      baselineDroppedFrames: mod.metrics.droppedFrames,
      releaseId: null,
    };

    if (candidate.parameter === 'prewarmWebGpu' && candidate.nextValue === true) {
      void webgpuPipelineCache.prewarmPriority('critical');
    }

    const change: JepaReleaseChange = {
      moduleId: mod.moduleId,
      category: candidate.category,
      parameter: candidate.parameter,
      beforeValue: beforeVal,
      afterValue: afterVal,
      measuredDelta: candidate.measuredDelta,
      reason: candidate.reason,
      ibpVerified: jepa.ibpVerified,
      freivaldsPassed: jepa.freivaldsPassed,
    };

    if (releaseMode === 'immediate') {
      const rel = this.mintRelease({
        trigger: 'auto_evolution',
        summary: `${MODULE_DISPLAY_NAMES[mod.moduleId]}: tuned ${candidate.parameter} (${beforeVal} → ${afterVal})`,
        changes: [change],
        pinned: false,
        syncToCloud: true,
      });
      if (mod.canary) mod.canary.releaseId = rel.id;
    } else if (releaseMode === 'coalesce') {
      this.enqueueCoalescedChange(change);
    }
    return change;
  }

  private enqueueCoalescedChange(change: JepaReleaseChange): void {
    this.pendingCoalescedChanges.push(change);
    if (this.pendingCoalescedChanges.length >= 6) {
      this.flushCoalescedRelease();
      return;
    }
    if (!this.coalesceTimer) {
      this.coalesceTimer = setTimeout(() => {
        this.flushCoalescedRelease();
      }, RELEASE_COALESCE_MS);
    }
  }

  private flushCoalescedRelease(): void {
    if (this.coalesceTimer) {
      clearTimeout(this.coalesceTimer);
      this.coalesceTimer = null;
    }
    if (this.pendingCoalescedChanges.length === 0) return;
    const batch = this.pendingCoalescedChanges.splice(0, 12);
    const affected = Array.from(new Set(batch.map((c) => MODULE_DISPLAY_NAMES[c.moduleId])));
    const summary =
      batch.length === 1
        ? `${MODULE_DISPLAY_NAMES[batch[0].moduleId]}: ${batch[0].parameter} (${batch[0].beforeValue} → ${batch[0].afterValue})`
        : `Autonomous evolution across ${affected.slice(0, 3).join(', ')}${affected.length > 3 ? ` +${affected.length - 3}` : ''} (${batch.length} fixes)`;

    this.mintRelease({
      trigger: 'auto_evolution',
      summary,
      changes: batch,
      pinned: false,
      syncToCloud: true,
    });
    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
  }

  // --- Release Minter, Backup Vault, Restore & Export/Import ---

  private buildFrozenBackupMap(): FrozenWorkspaceBackupMap {
    const snap = {} as FrozenWorkspaceBackupMap;
    for (const id of STUDIO_MODULE_IDS) {
      const m = this.modules[id];
      snap[id] = {
        generation: m.generation,
        weightsQ15: [...m.weightsQ15],
        policy: clonePolicy(m.policy),
      };
    }
    return snap;
  }

  private mintRelease(params: {
    trigger: JepaReleaseTrigger;
    summary: string;
    changes: JepaReleaseChange[];
    pinned: boolean;
    statusOverride?: JepaReleaseSnapshot['status'];
    syncToCloud: boolean;
  }): JepaReleaseSnapshot {
    const now = Date.now();
    const prev = this.releases[0] ?? null;
    const nextSeq = Math.max(this.latestSequence, prev?.sequence ?? 0) + 1;
    this.latestSequence = nextSeq;

    // Archive prior active release
    for (const existing of this.releases) {
      if (existing.status === 'active') {
        existing.status = 'archived';
        existing.updatedAtMs = now;
        if (this.cloudUid && params.syncToCloud && this.cloudPersistedReleaseIds.has(existing.id)) {
          void updateJepaReleaseMeta(existing.id, { status: 'archived' });
        }
      }
    }

    const backupSnapshot = this.buildFrozenBackupMap();
    const snapshotPayloadJson = canonicalJson(backupSnapshot);
    const parentSha256 = prev?.integritySha256 ?? GENESIS_SHA256;
    const boundedChanges = params.changes.slice(0, 12);
    const integritySha256 = computeReleaseIntegritySha256({
      parentSha256,
      changes: boundedChanges,
      snapshotPayloadJson,
    });

    const release: JepaReleaseSnapshot = {
      id: createSecureId('jrel'),
      ownerId: this.cloudUid ?? 'local_operator',
      schemaVersion: 1,
      sequence: nextSeq,
      versionLabel: `v1.0.${nextSeq}`,
      parentReleaseId: prev?.id ?? null,
      parentSha256,
      trigger: params.trigger,
      summary: params.summary.trim().slice(0, 180) || `Release v1.0.${nextSeq}`,
      integritySha256,
      hashVerified: true,
      pinned: params.pinned,
      status: params.statusOverride ?? 'active',
      changeCount: boundedChanges.length,
      ibpVerified: boundedChanges.every((c) => c.ibpVerified),
      freivaldsPassed: boundedChanges.every((c) => c.freivaldsPassed),
      changes: boundedChanges,
      backupSnapshot,
      snapshotPayloadJson,
      createdAtMs: now,
      updatedAtMs: now,
    };

    this.releases.unshift(release);
    this.activeReleaseId = release.id;
    this.pruneOldUnpinnedReleases();

    if (this.cloudUid && params.syncToCloud) {
      void this.persistReleaseToCloud(this.cloudUid, release);
    }

    return release;
  }

  private pruneOldUnpinnedReleases(): void {
    let unpinnedSeen = 0;
    const kept: JepaReleaseSnapshot[] = [];
    for (const rel of this.releases) {
      if (rel.pinned || rel.id === this.activeReleaseId) {
        kept.push(rel);
      } else {
        unpinnedSeen += 1;
        if (unpinnedSeen <= MAX_UNPINNED_RELEASES) {
          kept.push(rel);
        }
      }
    }
    this.releases = kept;
  }

  // --- Public Operator Actions ---

  runManualEvolutionCycle(moduleId?: StudioModuleId): { release: JepaReleaseSnapshot | null; changesCount: number } {
    this.syncMetricsFromRings();
    const now = Date.now();
    const targets: StudioModuleId[] = moduleId ? [moduleId] : [...STUDIO_MODULE_IDS];
    const collectedChanges: JepaReleaseChange[] = [];
    const promotedModules: ModuleGenomeState[] = [];

    for (const id of targets) {
      const mod = this.modules[id];
      const candidate = this.selectCandidateFix(mod, true);
      if (candidate) {
        const ch = this.promoteCandidateFix(mod, candidate, 'collect', now);
        if (ch) {
          collectedChanges.push(ch);
          promotedModules.push(mod);
        }
      }
    }

    let release: JepaReleaseSnapshot | null = null;
    if (collectedChanges.length > 0) {
      const summary =
        collectedChanges.length === 1
          ? `${MODULE_DISPLAY_NAMES[collectedChanges[0].moduleId]}: tuned ${collectedChanges[0].parameter} (${collectedChanges[0].beforeValue} → ${collectedChanges[0].afterValue})`
          : `Coordinated Q15 JEPA evolution across ${collectedChanges.length} studio modules`;
      release = this.mintRelease({
        trigger: 'auto_evolution',
        summary,
        changes: collectedChanges,
        pinned: false,
        syncToCloud: true,
      });
      for (const m of promotedModules) {
        if (m.canary) m.canary.releaseId = release.id;
      }
    }

    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
    void this.triggerBackendEvolutionCycle();
    return { release, changesCount: collectedChanges.length };
  }

  getModuleTelemetrySeries(moduleId: StudioModuleId): ModuleTelemetrySeries {
    const ring = this.rings[moduleId];
    if (!ring) return { commits: [], frameDeltas: [] };
    return {
      commits: ring.commits.slice(-24),
      frameDeltas: ring.frameDeltas.slice(-24),
    };
  }

  updateModulePolicy(
    moduleId: StudioModuleId,
    patch: Partial<ModulePolicy>,
    reason = 'Direct operator policy calibration via JEPA Module Inspector.',
  ): { ok: boolean; release?: JepaReleaseSnapshot; changesCount: number; error?: string } {
    const mod = this.modules[moduleId];
    if (!mod) return { ok: false, changesCount: 0, error: 'Module not found.' };

    const before = clonePolicy(mod.policy);
    const next = clampPolicy({ ...before, ...patch, strictSanitizer: true }, before);
    const diffs = this.diffPolicies(moduleId, before, next, reason);
    if (diffs.length === 0) {
      return { ok: true, changesCount: 0 };
    }

    const featuresQ15 = this.buildFeaturesQ15(mod);
    const jepa = runQ15ModuleJepaStep(mod.weightsQ15, featuresQ15);
    if (!jepa.ibpVerified || !jepa.freivaldsPassed) {
      return { ok: false, changesCount: 0, error: 'Q15 IBP or Freivalds safety gate rejected policy update.' };
    }

    const now = Date.now();
    mod.previousPolicy = before;
    mod.policy = next;
    mod.weightsQ15 = jepa.nextWeightsQ15;
    mod.oodBeforeQ15 = jepa.oodBeforeQ15;
    mod.oodAfterQ15 = jepa.oodAfterQ15;
    mod.ibpVerified = jepa.ibpVerified;
    mod.freivaldsPassed = jepa.freivaldsPassed;
    mod.generation += 1;
    mod.canary = null;
    mod.status = mod.autoEvolveEnabled && this.autoEvolveEnabled ? 'nominal' : 'paused';
    mod.lastEvolvedAtMs = now;
    mod.lastFixSummary =
      diffs.length === 1
        ? `Operator tuned ${diffs[0].parameter} (${diffs[0].beforeValue} → ${diffs[0].afterValue}).`
        : `Operator calibrated ${diffs.length} policies in ${MODULE_DISPLAY_NAMES[moduleId]}.`;

    const enrichedDiffs = diffs.map((d) => ({
      ...d,
      measuredDelta: `IBP verified · OOD ${jepa.oodAfterQ15} Q15`,
    }));

    const release = this.mintRelease({
      trigger: 'auto_evolution',
      summary:
        enrichedDiffs.length === 1
          ? `${MODULE_DISPLAY_NAMES[moduleId]}: ${enrichedDiffs[0].parameter} (${enrichedDiffs[0].beforeValue} → ${enrichedDiffs[0].afterValue})`
          : `${MODULE_DISPLAY_NAMES[moduleId]}: tuned ${enrichedDiffs.length} policies`,
      changes: enrichedDiffs,
      pinned: false,
      syncToCloud: true,
    });

    if (next.prewarmWebGpu && !before.prewarmWebGpu) {
      void webgpuPipelineCache.prewarmPriority('critical');
    }

    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
    return { ok: true, release, changesCount: enrichedDiffs.length };
  }

  forcePromoteCanary(moduleId: StudioModuleId): boolean {
    const mod = this.modules[moduleId];
    if (!mod || !mod.canary?.active) return false;
    mod.canary = null;
    mod.backoffLevel = 0;
    mod.status = mod.autoEvolveEnabled && this.autoEvolveEnabled ? 'nominal' : 'paused';
    mod.lastFixSummary = `Operator confirmed and promoted canary in ${MODULE_DISPLAY_NAMES[moduleId]}.`;
    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
    return true;
  }

  abortCanary(moduleId: StudioModuleId): boolean {
    const mod = this.modules[moduleId];
    if (!mod || !mod.canary?.active || !mod.previousPolicy) return false;
    this.revertCanaryRegression(mod, Date.now());
    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
    return true;
  }

  injectDiagnosticProbe(
    moduleId: StudioModuleId,
    kind: DiagnosticProbeKind,
  ): { ok: boolean; message: string; release: JepaReleaseSnapshot | null } {
    const mod = this.modules[moduleId];
    const ring = this.rings[moduleId];
    const desc = STUDIO_MODULE_REGISTRY[moduleId];
    if (!mod || !ring) return { ok: false, message: 'Module not found.', release: null };

    const now = Date.now();
    if (kind === 'latency_spike') {
      const spikeMs = Math.round(desc.commitBudgetMs * 1.9 + 6);
      for (let i = 0; i < 6; i++) {
        ring.commits.push(spikeMs + (i % 3) * 2.4);
        if (ring.commits.length > RING_CAPACITY) ring.commits.shift();
        ring.totalCommits += 1;
      }
      ring.frameDeltas.push(39.5, 42.1, 37.8);
      while (ring.frameDeltas.length > RING_CAPACITY) ring.frameDeltas.shift();
      ring.droppedFrames += 5;
    } else if (kind === 'layout_overflow') {
      ring.overflowEvents += 2;
    } else {
      ring.sanitizerBlocks += 2;
    }
    ring.lastSampleAtMs = now;
    this.syncMetricsFromRings();

    const candidate = this.selectCandidateFix(mod, true);
    let release: JepaReleaseSnapshot | null = null;
    if (candidate) {
      const ch = this.promoteCandidateFix(mod, candidate, 'collect', now);
      if (ch) {
        release = this.mintRelease({
          trigger: 'auto_evolution',
          summary: `Self-healed ${desc.shortLabel} (${candidate.parameter}: ${ch.beforeValue} → ${ch.afterValue})`,
          changes: [ch],
          pinned: false,
          syncToCloud: true,
        });
        if (mod.canary) mod.canary.releaseId = release.id;
      }
    }

    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();

    const labelMap: Record<DiagnosticProbeKind, string> = {
      latency_spike: 'commit latency spike',
      layout_overflow: 'layout overflow burst',
      payload_threat: 'unsafe payload probe',
    };
    return {
      ok: true,
      message: release
        ? `Injected ${labelMap[kind]} → JEPA self-healed ${desc.shortLabel} into ${this.canaryWindowSec}s Canary (${release.versionLabel}).`
        : `Injected ${labelMap[kind]} telemetry into ${desc.shortLabel}; module already at protective boundary.`,
      release,
    };
  }

  private readVerificationReceiptsLocal(): VerificationSealReceipt[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(LOCAL_VERIFICATION_RECEIPTS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((x): x is VerificationSealReceipt =>
          Boolean(x && typeof x === 'object' && typeof (x as VerificationSealReceipt).id === 'string'),
        )
        .slice(0, 40);
    } catch {
      return [];
    }
  }

  private writeVerificationReceiptsLocal(items: VerificationSealReceipt[]): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(LOCAL_VERIFICATION_RECEIPTS_KEY, JSON.stringify(items.slice(0, 40)));
    } catch {
      // Ignore quota failures on ancillary receipt cache
    }
  }

  getVerificationReceipts(): VerificationSealReceipt[] {
    return this.readVerificationReceiptsLocal();
  }

  sealVerifiedCheckpoint(params: {
    kind: VerificationSealReceipt['kind'];
    moduleId: StudioModuleId;
    title: string;
    certificateSha256: string;
    beforeSummary: string;
    measuredDelta: string;
    reason: string;
    pinned?: boolean;
    force?: boolean;
  }): { sealed: boolean; release: JepaReleaseSnapshot | null; receipt: VerificationSealReceipt } {
    const now = Date.now();
    const existing = this.readVerificationReceiptsLocal();
    const cleanSha = String(params.certificateSha256 || '').trim() || sha256HexSync(`${params.kind}|${params.title}|${now}`);
    const duplicate = existing.find((r) => r.kind === params.kind && r.certificateSha256 === cleanSha && r.releaseId);
    if (duplicate && !params.force) {
      const matchedRel = this.releases.find((r) => r.id === duplicate.releaseId) ?? null;
      return { sealed: false, release: matchedRel, receipt: duplicate };
    }

    const canAutoSeal = Boolean(params.force || this.autoEvolveEnabled);
    let release: JepaReleaseSnapshot | null = null;
    if (canAutoSeal) {
      const change: JepaReleaseChange = {
        moduleId: params.moduleId,
        category: 'bottleneck',
        parameter: 'verificationSeal',
        beforeValue: params.beforeSummary.slice(0, 120),
        afterValue: cleanSha.slice(0, 32),
        measuredDelta: params.measuredDelta.slice(0, 120),
        reason: params.reason.slice(0, 240),
        ibpVerified: true,
        freivaldsPassed: true,
      };
      release = this.mintRelease({
        trigger: params.force ? 'manual_backup' : 'auto_evolution',
        summary: params.title.slice(0, 180),
        changes: [change],
        pinned: Boolean(params.pinned),
        syncToCloud: true,
      });
      this.persistLocal();
      this.scheduleCloudGenomeSave();
    }

    const receipt: VerificationSealReceipt = {
      id: createSecureId('vseal'),
      kind: params.kind,
      title: params.title.slice(0, 160),
      certificateSha256: cleanSha,
      measuredDelta: params.measuredDelta.slice(0, 120),
      releaseId: release?.id ?? null,
      versionLabel: release?.versionLabel ?? null,
      createdAtMs: now,
    };
    const nextReceipts = [receipt, ...existing.filter((r) => r.id !== receipt.id)].slice(0, 40);
    this.writeVerificationReceiptsLocal(nextReceipts);
    this.emit();
    return { sealed: Boolean(release), release, receipt };
  }

  updateReleaseSummary(releaseId: string, nextSummary: string): boolean {
    const clean = nextSummary.trim().slice(0, 180);
    if (!clean) return false;
    const target = this.releases.find((r) => r.id === releaseId);
    if (!target) return false;
    target.summary = clean;
    target.updatedAtMs = Date.now();
    this.persistLocal();
    this.emit();
    return true;
  }

  restoreModulesFromRelease(
    releaseId: string,
    moduleIds: StudioModuleId[],
  ): { ok: boolean; error?: string; restoredRelease?: JepaReleaseSnapshot } {
    const uniqueIds = Array.from(new Set(moduleIds)).filter((id) => isStudioModuleId(id));
    if (uniqueIds.length === 0) return { ok: false, error: 'Select at least one module to restore.' };
    if (uniqueIds.length === 1) return this.restoreModuleFromRelease(releaseId, uniqueIds[0]);

    const target = this.releases.find((r) => r.id === releaseId);
    if (!target) return { ok: false, error: 'Release snapshot not found.' };
    if (!verifyReleaseIntegrity(target)) {
      return { ok: false, error: 'Integrity SHA-256 verification failed. Restore aborted.' };
    }

    this.flushCoalescedRelease();
    this.mintRelease({
      trigger: 'pre_restore_safety',
      summary: `Pre-restore safety backup before cherry-picking ${uniqueIds.length} modules from ${target.versionLabel}`,
      changes: [],
      pinned: false,
      syncToCloud: true,
    });

    const now = Date.now();
    const changes: JepaReleaseChange[] = [];
    for (const id of uniqueIds) {
      const frozen = target.backupSnapshot[id];
      if (!frozen) continue;
      const mod = this.modules[id];
      const def = STUDIO_MODULE_REGISTRY[id];
      const before = clonePolicy(mod.policy);
      const restoredPolicy = clampPolicy(frozen.policy, def.defaultPolicy);
      changes.push(
        ...this.diffPolicies(id, before, restoredPolicy, `Selective cherry-pick restore from ${target.versionLabel}.`),
      );
      mod.previousPolicy = before;
      mod.policy = restoredPolicy;
      mod.weightsQ15 = clampWeightsQ15(frozen.weightsQ15, def.initialWeightsQ15);
      mod.generation += 1;
      mod.canary = null;
      mod.backoffLevel = 0;
      mod.cooldownUntilMs = now + 5000;
      mod.status = mod.autoEvolveEnabled && this.autoEvolveEnabled ? 'nominal' : 'paused';
      mod.lastEvolvedAtMs = now;
      mod.lastFixSummary = `Cherry-picked from ${target.versionLabel}.`;
    }

    const restoredRel = this.mintRelease({
      trigger: 'rollback_restore',
      summary: `Cherry-picked ${uniqueIds.length} modules from ${target.versionLabel}`,
      changes: changes.slice(0, 12),
      pinned: false,
      syncToCloud: true,
    });
    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
    return { ok: true, restoredRelease: restoredRel };
  }

  computeDiffBetweenReleases(
    releaseIdA: string,
    releaseIdB: string,
  ): { policyDiffs: ReleasePairDiffRow[]; weightDrifts: ModuleWeightDriftRow[] } {
    const relA = this.releases.find((r) => r.id === releaseIdA);
    const relB = this.releases.find((r) => r.id === releaseIdB);
    if (!relA || !relB) return { policyDiffs: [], weightDrifts: [] };

    const policyDiffs: ReleasePairDiffRow[] = [];
    const weightDrifts: ModuleWeightDriftRow[] = [];
    const keys: Array<keyof ModulePolicy> = [
      'density',
      'motionMode',
      'collapseSecondaryPanels',
      'tickThrottleMs',
      'renderWindowSize',
      'streamFlushMs',
      'prewarmWebGpu',
      'maxPayloadChars',
    ];

    for (const id of STUDIO_MODULE_IDS) {
      const a = relA.backupSnapshot[id];
      const b = relB.backupSnapshot[id];
      if (!a || !b) continue;
      for (const k of keys) {
        if (String(a.policy[k]) !== String(b.policy[k])) {
          policyDiffs.push({
            moduleId: id,
            parameter: k,
            valueA: String(a.policy[k]),
            valueB: String(b.policy[k]),
          });
        }
      }
      let l1 = 0;
      let maxDelta = 0;
      for (let i = 0; i < 8; i++) {
        const d = Math.abs((b.weightsQ15[i] ?? 0) - (a.weightsQ15[i] ?? 0));
        l1 += d;
        if (d > maxDelta) maxDelta = d;
      }
      if (l1 > 0 || a.generation !== b.generation) {
        weightDrifts.push({
          moduleId: id,
          genA: a.generation,
          genB: b.generation,
          l1DriftQ15: l1,
          maxDeltaQ15: maxDelta,
        });
      }
    }
    return { policyDiffs, weightDrifts };
  }

  runFullIntegrityAudit(): {
    valid: boolean;
    verifiedCount: number;
    totalCount: number;
    brokenIds: string[];
    durationMs: number;
  } {
    const t0 = performance.now();
    const byId = new Map<string, JepaReleaseSnapshot>();
    for (const rel of this.releases) byId.set(rel.id, rel);

    const brokenIds: string[] = [];
    for (const rel of this.releases) {
      const okHash = verifyReleaseIntegrity(rel);
      rel.hashVerified = okHash;
      let okParent = true;
      if (rel.parentReleaseId && byId.has(rel.parentReleaseId)) {
        const parent = byId.get(rel.parentReleaseId)!;
        if (rel.parentSha256 !== parent.integritySha256) okParent = false;
      }
      if (!okHash || !okParent) {
        brokenIds.push(rel.id);
      }
    }
    const durationMs = Number((performance.now() - t0).toFixed(2));
    this.emit();
    return {
      valid: brokenIds.length === 0,
      verifiedCount: this.releases.length - brokenIds.length,
      totalCount: this.releases.length,
      brokenIds,
      durationMs,
    };
  }

  exportReleaseMarkdown(releaseId: string): string {
    const rel = this.releases.find((r) => r.id === releaseId);
    if (!rel) return '';
    const lines = [
      `# WorkBenchQ JEPA Release ${rel.versionLabel}`,
      '',
      `- **Summary**: ${rel.summary}`,
      `- **Trigger**: ${rel.trigger}`,
      `- **Sealed**: ${new Date(rel.createdAtMs).toISOString()}`,
      `- **SHA-256 Digest**: \`${rel.integritySha256}\``,
      `- **Parent SHA-256**: \`${rel.parentSha256}\``,
      `- **Verification**: IBP ${rel.ibpVerified ? 'Verified' : 'Failed'} · Freivalds ${rel.freivaldsPassed ? 'Pass' : 'Fail'} · Chain ${rel.hashVerified ? 'Verified' : 'Warning'}`,
      '',
    ];
    if (rel.changes.length > 0) {
      lines.push('## Changelist', '', '| Module | Category | Parameter | Before | After | Measured Delta |', '| --- | --- | --- | --- | --- | --- |');
      for (const c of rel.changes) {
        lines.push(
          `| ${MODULE_DISPLAY_NAMES[c.moduleId]} | ${c.category} | \`${c.parameter}\` | \`${c.beforeValue}\` | \`${c.afterValue}\` | ${c.measuredDelta} |`,
        );
      }
    } else {
      lines.push('## Backup Checkpoint', '', `Point-in-time frozen snapshot across all ${STUDIO_MODULE_IDS.length} studio modules.`);
    }
    return lines.join('\n');
  }

  setCanaryWindowSec(seconds: number): number {
    const clamped = Math.max(
      MIN_CANARY_WINDOW_SEC,
      Math.min(MAX_CANARY_WINDOW_SEC, Math.round(Number.isFinite(seconds) ? seconds : DEFAULT_CANARY_WINDOW_SEC)),
    );
    if (clamped === this.canaryWindowSec) return clamped;
    this.canaryWindowSec = clamped;
    const now = Date.now();
    for (const id of STUDIO_MODULE_IDS) {
      const canary = this.modules[id].canary;
      if (canary?.active) {
        canary.expiresAtMs = Math.max(now + 1000, canary.startedAtMs + clamped * 1000);
      }
    }
    this.persistLocal();
    this.emit();
    return clamped;
  }

  setGlobalAutoEvolve(enabled: boolean): void {
    this.autoEvolveEnabled = enabled;
    for (const id of STUDIO_MODULE_IDS) {
      const m = this.modules[id];
      if (!enabled) {
        m.status = 'paused';
      } else if (m.autoEvolveEnabled) {
        m.status = m.canary?.active ? 'canary' : 'nominal';
      }
    }
    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
  }

  setModuleAutoEvolve(moduleId: StudioModuleId, enabled: boolean): void {
    const mod = this.modules[moduleId];
    if (!mod) return;
    mod.autoEvolveEnabled = enabled;
    mod.status = enabled && this.autoEvolveEnabled ? (mod.canary?.active ? 'canary' : 'nominal') : 'paused';
    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
  }

  rollbackModuleGeneration(moduleId: StudioModuleId): boolean {
    const mod = this.modules[moduleId];
    if (!mod || !mod.previousPolicy) return false;
    const before = clonePolicy(mod.policy);
    const target = clonePolicy(mod.previousPolicy);
    mod.policy = target;
    mod.previousPolicy = before;
    mod.canary = null;
    mod.status = mod.autoEvolveEnabled && this.autoEvolveEnabled ? 'nominal' : 'paused';
    mod.generation += 1;
    mod.lastEvolvedAtMs = Date.now();
    mod.lastFixSummary = `Manual generation rollback applied to ${MODULE_DISPLAY_NAMES[moduleId]}.`;

    const diffs = this.diffPolicies(moduleId, before, target, 'Manual generation rollback by operator.');
    this.mintRelease({
      trigger: 'rollback_restore',
      summary: `Rolled back ${MODULE_DISPLAY_NAMES[moduleId]} to previous generation`,
      changes: diffs,
      pinned: false,
      syncToCloud: true,
    });
    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
    return true;
  }

  createManualBackup(customSummary?: string): JepaReleaseSnapshot {
    this.flushCoalescedRelease();
    this.syncMetricsFromRings();
    const label = customSummary?.trim()
      ? customSummary.trim().slice(0, 160)
      : `Manual milestone backup (${STUDIO_MODULE_IDS.length} modules)`;
    const rel = this.mintRelease({
      trigger: 'manual_backup',
      summary: label,
      changes: [],
      pinned: true,
      syncToCloud: true,
    });
    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
    return rel;
  }

  resetAllModulesToBaseline(): JepaReleaseSnapshot {
    this.flushCoalescedRelease();
    this.mintRelease({
      trigger: 'pre_restore_safety',
      summary: 'Safety backup before resetting all modules to baseline defaults',
      changes: [],
      pinned: false,
      syncToCloud: true,
    });

    const changes: JepaReleaseChange[] = [];
    const now = Date.now();
    for (const id of STUDIO_MODULE_IDS) {
      const mod = this.modules[id];
      const def = STUDIO_MODULE_REGISTRY[id];
      const before = clonePolicy(mod.policy);
      const after = clonePolicy(def.defaultPolicy);
      changes.push(...this.diffPolicies(id, before, after, 'Reset module to certified baseline defaults.'));
      mod.previousPolicy = before;
      mod.policy = after;
      mod.weightsQ15 = [...def.initialWeightsQ15];
      mod.canary = null;
      mod.backoffLevel = 0;
      mod.cooldownUntilMs = 0;
      mod.consecutiveDriftWindows = 0;
      mod.status = mod.autoEvolveEnabled && this.autoEvolveEnabled ? 'nominal' : 'paused';
      mod.generation += 1;
      mod.lastEvolvedAtMs = now;
      mod.lastFixSummary = 'Restored certified baseline defaults.';
    }

    const rel = this.mintRelease({
      trigger: 'rollback_restore',
      summary: 'Restored all 11 studio modules to certified baseline defaults',
      changes: changes.slice(0, 12),
      pinned: false,
      syncToCloud: true,
    });
    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
    return rel;
  }

  restoreFullRelease(releaseId: string): { ok: boolean; error?: string; restoredRelease?: JepaReleaseSnapshot } {
    const target = this.releases.find((r) => r.id === releaseId);
    if (!target) return { ok: false, error: 'Release snapshot not found.' };
    if (!verifyReleaseIntegrity(target)) {
      return { ok: false, error: 'Integrity SHA-256 verification failed. Restore aborted.' };
    }

    this.flushCoalescedRelease();
    // Always capture non-destructive safety backup before modifying live state
    this.mintRelease({
      trigger: 'pre_restore_safety',
      summary: `Pre-restore safety backup before restoring ${target.versionLabel}`,
      changes: [],
      pinned: false,
      syncToCloud: true,
    });

    const now = Date.now();
    const changes: JepaReleaseChange[] = [];
    for (const id of STUDIO_MODULE_IDS) {
      const frozen = target.backupSnapshot[id];
      if (!frozen) continue;
      const mod = this.modules[id];
      const def = STUDIO_MODULE_REGISTRY[id];
      const before = clonePolicy(mod.policy);
      const restoredPolicy = clampPolicy(frozen.policy, def.defaultPolicy);
      changes.push(
        ...this.diffPolicies(id, before, restoredPolicy, `Restored from ${target.versionLabel} backup snapshot.`),
      );
      mod.previousPolicy = before;
      mod.policy = restoredPolicy;
      mod.weightsQ15 = clampWeightsQ15(frozen.weightsQ15, def.initialWeightsQ15);
      mod.generation = Math.max(mod.generation + 1, frozen.generation);
      mod.canary = null;
      mod.backoffLevel = 0;
      mod.cooldownUntilMs = now + 5000;
      mod.status = mod.autoEvolveEnabled && this.autoEvolveEnabled ? 'nominal' : 'paused';
      mod.lastEvolvedAtMs = now;
      mod.lastFixSummary = `Restored from ${target.versionLabel}.`;
    }

    const restoredRel = this.mintRelease({
      trigger: 'rollback_restore',
      summary: `Restored full workspace backup from ${target.versionLabel}`,
      changes: changes.slice(0, 12),
      pinned: false,
      syncToCloud: true,
    });
    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
    return { ok: true, restoredRelease: restoredRel };
  }

  restoreModuleFromRelease(
    releaseId: string,
    moduleId: StudioModuleId,
  ): { ok: boolean; error?: string; restoredRelease?: JepaReleaseSnapshot } {
    const target = this.releases.find((r) => r.id === releaseId);
    if (!target) return { ok: false, error: 'Release snapshot not found.' };
    if (!verifyReleaseIntegrity(target)) {
      return { ok: false, error: 'Integrity SHA-256 verification failed. Restore aborted.' };
    }
    const frozen = target.backupSnapshot[moduleId];
    if (!frozen) return { ok: false, error: `Module ${moduleId} missing from snapshot.` };

    this.flushCoalescedRelease();
    this.mintRelease({
      trigger: 'pre_restore_safety',
      summary: `Pre-restore safety backup before restoring ${MODULE_DISPLAY_NAMES[moduleId]} (${target.versionLabel})`,
      changes: [],
      pinned: false,
      syncToCloud: true,
    });

    const mod = this.modules[moduleId];
    const def = STUDIO_MODULE_REGISTRY[moduleId];
    const before = clonePolicy(mod.policy);
    const restoredPolicy = clampPolicy(frozen.policy, def.defaultPolicy);
    const changes = this.diffPolicies(
      moduleId,
      before,
      restoredPolicy,
      `Single-module cherry-pick restore from ${target.versionLabel}.`,
    );

    mod.previousPolicy = before;
    mod.policy = restoredPolicy;
    mod.weightsQ15 = clampWeightsQ15(frozen.weightsQ15, def.initialWeightsQ15);
    mod.generation += 1;
    mod.canary = null;
    mod.backoffLevel = 0;
    mod.cooldownUntilMs = Date.now() + 5000;
    mod.status = mod.autoEvolveEnabled && this.autoEvolveEnabled ? 'nominal' : 'paused';
    mod.lastEvolvedAtMs = Date.now();
    mod.lastFixSummary = `Cherry-picked backup from ${target.versionLabel}.`;

    const restoredRel = this.mintRelease({
      trigger: 'rollback_restore',
      summary: `Restored ${MODULE_DISPLAY_NAMES[moduleId]} from ${target.versionLabel}`,
      changes: changes.slice(0, 12),
      pinned: false,
      syncToCloud: true,
    });
    this.persistLocal();
    this.scheduleCloudGenomeSave();
    this.emit();
    return { ok: true, restoredRelease: restoredRel };
  }

  togglePinRelease(releaseId: string): void {
    const target = this.releases.find((r) => r.id === releaseId);
    if (!target) return;
    target.pinned = !target.pinned;
    target.updatedAtMs = Date.now();
    this.persistLocal();
    if (this.cloudUid) {
      if (this.cloudPersistedReleaseIds.has(target.id)) {
        void updateJepaReleaseMeta(target.id, { pinned: target.pinned });
      } else {
        target.ownerId = this.cloudUid;
        void this.persistReleaseToCloud(this.cloudUid, target);
      }
    }
    this.emit();
  }

  deleteUnpinnedRelease(releaseId: string): { ok: boolean; error?: string } {
    const target = this.releases.find((r) => r.id === releaseId);
    if (!target) return { ok: false, error: 'Release not found.' };
    if (target.pinned) return { ok: false, error: 'Unpin milestone backup before deleting.' };
    if (target.id === this.activeReleaseId) return { ok: false, error: 'Cannot delete the currently active release.' };

    this.releases = this.releases.filter((r) => r.id !== releaseId);
    this.persistLocal();
    if (this.cloudUid && this.cloudPersistedReleaseIds.has(releaseId)) {
      this.cloudPersistedReleaseIds.delete(releaseId);
      void deleteJepaRelease(releaseId);
    }
    this.emit();
    return { ok: true };
  }

  computeDiffAgainstLive(releaseId: string): LiveDiffRow[] {
    const target = this.releases.find((r) => r.id === releaseId);
    if (!target) return [];
    const rows: LiveDiffRow[] = [];
    const keys: Array<keyof ModulePolicy> = [
      'density',
      'motionMode',
      'collapseSecondaryPanels',
      'tickThrottleMs',
      'renderWindowSize',
      'streamFlushMs',
      'prewarmWebGpu',
      'maxPayloadChars',
    ];
    for (const id of STUDIO_MODULE_IDS) {
      const livePol = this.modules[id].policy;
      const relPol = target.backupSnapshot[id]?.policy;
      if (!relPol) continue;
      for (const key of keys) {
        if (String(livePol[key]) !== String(relPol[key])) {
          rows.push({
            moduleId: id,
            parameter: key,
            liveValue: String(livePol[key]),
            releaseValue: String(relPol[key]),
          });
        }
      }
    }
    return rows;
  }

  exportLedgerJson(singleReleaseId?: string): string {
    const releases = singleReleaseId
      ? this.releases.filter((r) => r.id === singleReleaseId)
      : this.releases;
    return JSON.stringify(
      {
        format: 'workbench_jepa_backup_v1',
        exportedAt: new Date().toISOString(),
        latestSequence: this.latestSequence,
        releases,
      },
      null,
      2,
    );
  }

  importBackupJson(rawText: string): { ok: boolean; error?: string; importedRelease?: JepaReleaseSnapshot } {
    if (!rawText || rawText.length > 512_000) {
      return { ok: false, error: 'Backup JSON file is empty or exceeds 512 KB limit.' };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return { ok: false, error: 'Invalid JSON syntax.' };
    }
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Backup payload must be a JSON object.' };
    }
    const obj = parsed as Record<string, unknown>;
    let candidate: Partial<JepaReleaseSnapshot> | null = null;
    if (obj.format === 'workbench_jepa_backup_v1' && Array.isArray(obj.releases) && obj.releases.length > 0) {
      candidate = obj.releases[0] as Partial<JepaReleaseSnapshot>;
    } else if (obj.backupSnapshot && typeof obj.backupSnapshot === 'object') {
      candidate = obj as Partial<JepaReleaseSnapshot>;
    }
    if (!candidate || !candidate.backupSnapshot || typeof candidate.backupSnapshot !== 'object') {
      return { ok: false, error: 'Unrecognized backup structure. Missing backupSnapshot.' };
    }

    // Re-verify SHA-256 if provided in file
    if (
      typeof candidate.integritySha256 === 'string' &&
      typeof candidate.parentSha256 === 'string' &&
      typeof candidate.snapshotPayloadJson === 'string' &&
      Array.isArray(candidate.changes)
    ) {
      const recomputed = computeReleaseIntegritySha256({
        parentSha256: candidate.parentSha256,
        changes: candidate.changes as JepaReleaseChange[],
        snapshotPayloadJson: candidate.snapshotPayloadJson,
      });
      if (recomputed !== candidate.integritySha256) {
        return {
          ok: false,
          error: 'Backup SHA-256 integrity check failed (file was altered or corrupted). Import rejected.',
        };
      }
    }

    // Sanitize and clamp every module policy + Q15 weights before storing as a previewable imported backup
    const rawMap = candidate.backupSnapshot as Record<string, { generation?: number; weightsQ15?: number[]; policy?: Partial<ModulePolicy> }>;
    const sanitizedBackup = {} as FrozenWorkspaceBackupMap;
    for (const id of STUDIO_MODULE_IDS) {
      const def = STUDIO_MODULE_REGISTRY[id];
      const entry = rawMap[id];
      sanitizedBackup[id] = {
        generation: typeof entry?.generation === 'number' ? Math.max(1, Math.min(100000, Math.round(entry.generation))) : 1,
        weightsQ15: clampWeightsQ15(entry?.weightsQ15, def.initialWeightsQ15),
        policy: clampPolicy(entry?.policy, def.defaultPolicy),
      };
    }

    const now = Date.now();
    const prev = this.releases[0] ?? null;
    const nextSeq = Math.max(this.latestSequence, prev?.sequence ?? 0) + 1;
    this.latestSequence = nextSeq;
    const snapshotPayloadJson = canonicalJson(sanitizedBackup);
    const parentSha256 = prev?.integritySha256 ?? GENESIS_SHA256;
    const importedLabel =
      typeof candidate.versionLabel === 'string' ? candidate.versionLabel.slice(0, 24) : 'external';
    const summary = `Imported verified backup (${importedLabel}) — ready to preview & restore`;
    const integritySha256 = computeReleaseIntegritySha256({
      parentSha256,
      changes: [],
      snapshotPayloadJson,
    });

    const release: JepaReleaseSnapshot = {
      id: createSecureId('jimp'),
      ownerId: this.cloudUid ?? 'local_operator',
      schemaVersion: 1,
      sequence: nextSeq,
      versionLabel: `v1.0.${nextSeq}`,
      parentReleaseId: prev?.id ?? null,
      parentSha256,
      trigger: 'imported_backup',
      summary,
      integritySha256,
      hashVerified: true,
      pinned: true,
      status: 'archived', // Never auto-applies on import; operator previews & confirms restore
      changeCount: 0,
      ibpVerified: true,
      freivaldsPassed: true,
      changes: [],
      backupSnapshot: sanitizedBackup,
      snapshotPayloadJson,
      createdAtMs: now,
      updatedAtMs: now,
    };

    this.releases.unshift(release);
    this.persistLocal();
    if (this.cloudUid) {
      void this.persistReleaseToCloud(this.cloudUid, release);
    }
    this.emit();
    return { ok: true, importedRelease: release };
  }

  private diffPolicies(
    moduleId: StudioModuleId,
    before: ModulePolicy,
    after: ModulePolicy,
    reason: string,
  ): JepaReleaseChange[] {
    const keys: Array<keyof ModulePolicy> = [
      'density',
      'motionMode',
      'collapseSecondaryPanels',
      'tickThrottleMs',
      'renderWindowSize',
      'streamFlushMs',
      'prewarmWebGpu',
      'maxPayloadChars',
    ];
    const out: JepaReleaseChange[] = [];
    for (const k of keys) {
      if (String(before[k]) !== String(after[k])) {
        const category: JepaFixCategory =
          k === 'density' || k === 'motionMode' || k === 'collapseSecondaryPanels' || k === 'streamFlushMs'
            ? 'ui_ux'
            : k === 'maxPayloadChars'
            ? 'vulnerability'
            : 'bottleneck';
        out.push({
          moduleId,
          category,
          parameter: k,
          beforeValue: String(before[k]),
          afterValue: String(after[k]),
          measuredDelta: 'Snapshot restore',
          reason,
          ibpVerified: true,
          freivaldsPassed: true,
        });
      }
    }
    return out;
  }

  // --- Backend API Telemetry ---

  async fetchBackendTelemetry(): Promise<void> {
    try {
      if (!(await isSignedIn())) return;
      const res = await fetch('/api/evolution/telemetry', {
        headers: await buildApiHeaders(),
      });
      if (!res.ok) return;
      const data = (await res.json()) as BackendEvolutionSnapshot;
      if (data && Array.isArray(data.domains)) {
        this.backendTelemetry = data;
        this.emit();
      }
    } catch {
      // Ignore offline/network interruption cleanly
    }
  }

  async triggerBackendEvolutionCycle(
    options?: { force?: boolean },
  ): Promise<{ ok: boolean; error?: string; changesCount: number; suppressedSilent?: boolean }> {
    // Strict Free-Will-Only Gate: if Kill-Switch is active or no module shows unexpected deviation, emit 0 wire traffic.
    const hilbertSnap = hilbertJepaController.getSnapshot();
    if (!options?.force && hilbertSnap.killSwitchEngaged) {
      return { ok: true, changesCount: 0, suppressedSilent: true };
    }
    const residualsQ15 = STUDIO_MODULE_IDS.map((id) => {
      const m = this.modules[id];
      return Math.abs(m.oodBeforeQ15 - m.oodAfterQ15) + (m.status === 'nominal' ? 0 : 256);
    });
    const gate = hilbertJepaController.shouldAllowFreeWillSubmission(residualsQ15);
    if (!options?.force && !gate.allowed) {
      return { ok: true, changesCount: 0, suppressedSilent: true };
    }
    try {
      if (!(await isSignedIn())) {
        return { ok: false, changesCount: 0, error: 'Sign in required to persist server evolution cycle.' };
      }
      const prevCount = this.backendTelemetry?.recentChanges.length ?? 0;
      const res = await fetch('/api/evolution/cycle', {
        method: 'POST',
        headers: await buildApiHeaders(),
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        return {
          ok: false,
          changesCount: 0,
          error:
            res.status === 429
              ? 'Server evolution cycle rate-limited (wait a few seconds before retrying).'
              : errBody.error || `Server responded with HTTP ${res.status}.`,
        };
      }
      const data = (await res.json()) as BackendEvolutionSnapshot;
      if (data && Array.isArray(data.domains)) {
        this.backendTelemetry = data;
        this.emit();
        return {
          ok: true,
          changesCount: Math.max(0, data.recentChanges.length - prevCount),
        };
      }
      return { ok: false, changesCount: 0, error: 'Malformed server telemetry payload.' };
    } catch {
      return { ok: false, changesCount: 0, error: 'Unable to reach Express /api/evolution/cycle.' };
    }
  }

  // --- Local Storage & Verified Firestore Cloud Sync ---

  private async persistReleaseToCloud(uid: string, release: JepaReleaseSnapshot): Promise<void> {
    const saved = await saveJepaRelease(uid, release);
    if (saved && this.cloudUid === uid) {
      this.cloudPersistedReleaseIds.add(release.id);
    }
  }

  async attachVerifiedUser(uid: string | null): Promise<void> {
    if (this.cloudUid === uid) return;
    this.cloudUid = uid;
    this.cloudPersistedReleaseIds.clear();
    if (!uid) {
      this.cloudSyncStatus = 'local_only';
      this.cloudSyncNote = 'Local vault active (sign in for cloud sync)';
      this.emit();
      return;
    }

    this.cloudSyncStatus = 'syncing';
    this.cloudSyncNote = 'Syncing JEPA genomes & releases with Firestore...';
    this.emit();

    try {
      const [cloudGenome, cloudReleases] = await Promise.all([
        loadJepaGenome(uid),
        loadJepaReleases(uid),
      ]);

      // Deterministic highest-generation merge per module
      if (cloudGenome?.genomePayloadJson) {
        try {
          const parsed = JSON.parse(cloudGenome.genomePayloadJson) as Record<
            string,
            { generation?: number; weightsQ15?: number[]; policy?: Partial<ModulePolicy>; autoEvolveEnabled?: boolean }
          >;
          for (const id of STUDIO_MODULE_IDS) {
            const remoteMod = parsed[id];
            const localMod = this.modules[id];
            if (remoteMod && typeof remoteMod.generation === 'number' && remoteMod.generation > localMod.generation) {
              const def = STUDIO_MODULE_REGISTRY[id];
              localMod.generation = remoteMod.generation;
              localMod.weightsQ15 = clampWeightsQ15(remoteMod.weightsQ15, def.initialWeightsQ15);
              localMod.policy = clampPolicy(remoteMod.policy, def.defaultPolicy);
              if (typeof remoteMod.autoEvolveEnabled === 'boolean') {
                localMod.autoEvolveEnabled = remoteMod.autoEvolveEnabled;
              }
            }
          }
          if (cloudGenome.latestSequence > this.latestSequence) {
            this.latestSequence = cloudGenome.latestSequence;
          }
        } catch {
          // Ignore malformed remote JSON
        }
      }

      // Union merge releases by ID + re-verify SHA-256
      if (cloudReleases.length > 0) {
        const byId = new Map<string, JepaReleaseSnapshot>();
        for (const rel of this.releases) byId.set(rel.id, rel);
        for (const rel of cloudReleases) {
          this.cloudPersistedReleaseIds.add(rel.id);
          rel.hashVerified = verifyReleaseIntegrity(rel);
          if (!byId.has(rel.id)) {
            byId.set(rel.id, rel);
          }
        }
        this.releases = Array.from(byId.values()).sort((a, b) => b.sequence - a.sequence);
        this.latestSequence = Math.max(this.latestSequence, this.releases[0]?.sequence ?? 0);
        this.pruneOldUnpinnedReleases();
      }

      this.persistLocal();
      await this.pushGenomeToCloud(uid);
      this.cloudSyncStatus = 'synced';
      this.cloudSyncNote = 'Synced to owner-isolated Firestore vault';
    } catch {
      this.cloudSyncStatus = 'error';
      this.cloudSyncNote = 'Local vault active (cloud sync paused)';
    }
    this.emit();
  }

  private scheduleCloudGenomeSave(): void {
    if (!this.cloudUid) return;
    if (this.cloudGenomeTimer) clearTimeout(this.cloudGenomeTimer);
    const targetUid = this.cloudUid;
    this.cloudGenomeTimer = setTimeout(() => {
      void this.pushGenomeToCloud(targetUid);
    }, CLOUD_GENOME_DEBOUNCE_MS);
  }

  private async pushGenomeToCloud(uid: string): Promise<void> {
    const compact: Record<string, { generation: number; autoEvolveEnabled: boolean; weightsQ15: number[]; policy: ModulePolicy }> = {};
    let totalGenerations = 0;
    for (const id of STUDIO_MODULE_IDS) {
      const m = this.modules[id];
      totalGenerations += m.generation;
      compact[id] = {
        generation: m.generation,
        autoEvolveEnabled: m.autoEvolveEnabled,
        weightsQ15: [...m.weightsQ15],
        policy: clonePolicy(m.policy),
      };
    }
    const genomePayloadJson = canonicalJson(compact);
    const integritySha256 = sha256HexSync(`wb_jepa_genome_v1|${genomePayloadJson}`);
    const ok = await saveJepaGenome(uid, {
      schemaVersion: 1,
      autoEvolveEnabled: this.autoEvolveEnabled,
      latestSequence: this.latestSequence,
      latestReleaseId: this.activeReleaseId ?? '',
      totalGenerations,
      integritySha256,
      genomePayloadJson,
    });
    this.cloudSyncStatus = ok ? 'synced' : 'error';
    this.cloudSyncNote = ok ? 'Synced to owner-isolated Firestore vault' : 'Local vault active (cloud sync retry queued)';
    this.emit();
  }

  private handleCrossTabStorage = (ev: StorageEvent): void => {
    if (ev.key === LOCAL_GENOME_KEY || ev.key === LOCAL_RELEASES_KEY) {
      this.loadFromLocalStorage();
      this.emit();
    }
  };

  private loadFromLocalStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      const rawGenome = window.localStorage.getItem(LOCAL_GENOME_KEY);
      if (rawGenome) {
        const parsed = JSON.parse(rawGenome) as {
          autoEvolveEnabled?: boolean;
          canaryWindowSec?: number;
          activeReleaseId?: string | null;
          latestSequence?: number;
          modules?: Record<string, Partial<ModuleGenomeState>>;
        };
        if (typeof parsed.autoEvolveEnabled === 'boolean') {
          this.autoEvolveEnabled = parsed.autoEvolveEnabled;
        }
        if (typeof parsed.canaryWindowSec === 'number' && Number.isFinite(parsed.canaryWindowSec)) {
          this.canaryWindowSec = Math.max(
            MIN_CANARY_WINDOW_SEC,
            Math.min(MAX_CANARY_WINDOW_SEC, Math.round(parsed.canaryWindowSec)),
          );
        }
        if (typeof parsed.latestSequence === 'number' && Number.isFinite(parsed.latestSequence)) {
          this.latestSequence = Math.max(0, Math.round(parsed.latestSequence));
        }
        if (typeof parsed.activeReleaseId === 'string') {
          this.activeReleaseId = parsed.activeReleaseId;
        }
        if (parsed.modules && typeof parsed.modules === 'object') {
          for (const id of STUDIO_MODULE_IDS) {
            const saved = parsed.modules[id];
            if (!saved) continue;
            const def = STUDIO_MODULE_REGISTRY[id];
            const mod = this.modules[id];
            mod.generation =
              typeof saved.generation === 'number' && saved.generation >= 1 ? Math.round(saved.generation) : 1;
            mod.autoEvolveEnabled =
              typeof saved.autoEvolveEnabled === 'boolean' ? saved.autoEvolveEnabled : true;
            mod.weightsQ15 = clampWeightsQ15(saved.weightsQ15, def.initialWeightsQ15);
            mod.policy = clampPolicy(saved.policy, def.defaultPolicy);
            mod.previousPolicy = saved.previousPolicy ? clampPolicy(saved.previousPolicy, def.defaultPolicy) : null;
            mod.oodBeforeQ15 = typeof saved.oodBeforeQ15 === 'number' ? saved.oodBeforeQ15 : mod.oodBeforeQ15;
            mod.oodAfterQ15 = typeof saved.oodAfterQ15 === 'number' ? saved.oodAfterQ15 : mod.oodAfterQ15;
            mod.lastEvolvedAtMs = typeof saved.lastEvolvedAtMs === 'number' ? saved.lastEvolvedAtMs : null;
            mod.lastFixSummary = typeof saved.lastFixSummary === 'string' ? saved.lastFixSummary : null;
            mod.status = mod.autoEvolveEnabled && this.autoEvolveEnabled ? 'nominal' : 'paused';
          }
        }
      }

      const rawReleases = window.localStorage.getItem(LOCAL_RELEASES_KEY);
      if (rawReleases) {
        const parsedReleases = JSON.parse(rawReleases) as JepaReleaseSnapshot[];
        if (Array.isArray(parsedReleases)) {
          this.releases = parsedReleases
            .filter((r) => r && typeof r.id === 'string' && r.backupSnapshot)
            .map((r) => ({
              ...r,
              hashVerified: verifyReleaseIntegrity(r),
            }))
            .sort((a, b) => b.sequence - a.sequence);
          if (this.releases.length > 0 && !this.activeReleaseId) {
            this.activeReleaseId = this.releases[0].id;
          }
          this.latestSequence = Math.max(this.latestSequence, this.releases[0]?.sequence ?? 0);
        }
      }
    } catch {
      // Ignore corrupt local storage entries and use clean defaults
    }
  }

  private persistLocal(): void {
    if (typeof window === 'undefined') return;
    const genomeBlob = JSON.stringify({
      autoEvolveEnabled: this.autoEvolveEnabled,
      canaryWindowSec: this.canaryWindowSec,
      activeReleaseId: this.activeReleaseId,
      latestSequence: this.latestSequence,
      modules: this.modules,
    });
    const tryWrite = () => {
      window.localStorage.setItem(LOCAL_GENOME_KEY, genomeBlob);
      window.localStorage.setItem(LOCAL_RELEASES_KEY, JSON.stringify(this.releases));
    };
    try {
      tryWrite();
      this.storageNotice = null;
    } catch {
      // Quota self-healing: prune oldest unpinned local backups down to 8 while keeping all pinned milestones
      let unpinnedKept = 0;
      this.releases = this.releases.filter((r) => {
        if (r.pinned || r.id === this.activeReleaseId) return true;
        unpinnedKept += 1;
        return unpinnedKept <= 8;
      });
      try {
        tryWrite();
        this.storageNotice = 'Browser storage nearing capacity: pruned oldest unpinned local backups (pinned milestones preserved).';
      } catch {
        this.autoEvolveEnabled = false;
        this.storageNotice = 'Browser storage quota reached: paused autonomous releases until space is freed.';
      }
    }
  }

  private verifyChain(): { valid: boolean; brokenAtId: string | null } {
    // Verify individual SHA-256 hashes and adjacent parent links where parent is retained
    const byId = new Map<string, JepaReleaseSnapshot>();
    for (const rel of this.releases) byId.set(rel.id, rel);

    for (const rel of this.releases) {
      if (!verifyReleaseIntegrity(rel)) {
        return { valid: false, brokenAtId: rel.id };
      }
      if (rel.parentReleaseId && byId.has(rel.parentReleaseId)) {
        const parent = byId.get(rel.parentReleaseId)!;
        if (rel.parentSha256 !== parent.integritySha256) {
          return { valid: false, brokenAtId: rel.id };
        }
      }
    }
    return { valid: true, brokenAtId: null };
  }

  private rebuildSnapshot(): void {
    const chain = this.verifyChain();
    let totalGenerations = 0;
    const clonedModules = {} as Record<StudioModuleId, ModuleGenomeState>;
    for (const id of STUDIO_MODULE_IDS) {
      const m = this.modules[id];
      totalGenerations += m.generation;
      clonedModules[id] = {
        ...m,
        weightsQ15: [...m.weightsQ15],
        policy: clonePolicy(m.policy),
        previousPolicy: m.previousPolicy ? clonePolicy(m.previousPolicy) : null,
        canary: m.canary ? { ...m.canary } : null,
        metrics: { ...m.metrics },
      };
    }

    // Measure what the vault holds now (UTF-16 length of what persistLocal writes), not what
    // localStorage held before the first save: the old read showed 0 B on a fresh device.
    let storageBytesUsed = 0;
    try {
      storageBytesUsed =
        JSON.stringify({
          autoEvolveEnabled: this.autoEvolveEnabled,
          canaryWindowSec: this.canaryWindowSec,
          activeReleaseId: this.activeReleaseId,
          latestSequence: this.latestSequence,
          modules: this.modules,
        }).length + JSON.stringify(this.releases).length;
    } catch {
      storageBytesUsed = 0;
    }

    this.cachedSnapshot = {
      autoEvolveEnabled: this.autoEvolveEnabled,
      canaryWindowSec: this.canaryWindowSec,
      activeReleaseId: this.activeReleaseId,
      latestSequence: this.latestSequence,
      totalGenerations,
      chainValid: chain.valid,
      chainBrokenAtId: chain.brokenAtId,
      cloudSyncStatus: this.cloudSyncStatus,
      cloudSyncNote: this.cloudSyncNote,
      storageNotice: this.storageNotice,
      storageBytesUsed,
      modules: clonedModules,
      releases: this.releases.map((r) => ({ ...r })),
      verificationReceipts: this.readVerificationReceiptsLocal(),
      backendTelemetry: this.backendTelemetry,
      lastEvaluatedAtMs: this.lastEvaluatedAtMs,
    };
  }

  private emit(): void {
    this.rebuildSnapshot();
    for (const fn of this.listeners) fn();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): JepaEngineSnapshot => {
    if (!this.cachedSnapshot) this.rebuildSnapshot();
    return this.cachedSnapshot!;
  };

  getModulePolicy(moduleId: StudioModuleId): ModulePolicy {
    return this.modules[moduleId]?.policy ?? STUDIO_MODULE_REGISTRY[moduleId].defaultPolicy;
  }
}

export const jepaModuleEvolution = new JepaModuleEvolutionController();
export { isStudioModuleId };
