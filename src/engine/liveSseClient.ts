/**
 * Unified Client Live SSE Bus & Real-Time Telemetry Manager.
 *
 * Connects to `GET /api/jepa/stream`, hydrates live Cryptographic Readiness
 * (`/api/health`, `/api/jepa-shard/health`, `/api/zepto/status`, `/api/manifest-lock`),
 * live QPU fleet calibration (`/api/qpu/telemetry/live`), live server Agent Army missions
 * (`/api/agents/missions`), server 200k NonVacuity audits (`/api/audit/monte-carlo-200k`),
 * Lean repair / assumption attack / graph (`/api/lean-compile-repair`, `/api/lean-attack-assumption`,
 * `/api/lean-graph`), local Wiki research (`/api/wiki-research`), Free-Will 3-bit submissions
 * (`/api/evolution/freewill`), and deterministic 8x8 Q15 MPC plans (`POST /api/jepa/plan`).
 */
import { useSyncExternalStore } from 'react';
import { buildApiHeaders, isSignedIn } from '../lib/authHeaders';
import type { JepaMpcPlanResult } from './jepaMpcPlanner';
import type { GateEnvelope, MonteCarloAuditResult, WikiDomainId } from '../types/workbench';

export type LiveSseTopic = 'jepa' | 'mesh' | 'kernels' | 'market' | 'agents' | 'compiler' | 'audit';

export interface LiveSseClientEvent {
  seq: number;
  tsMs: number;
  topic: LiveSseTopic;
  type: string;
  payload: Record<string, unknown>;
}

export interface LiveQpuTelemetryNodeClient {
  systemId: string;
  providerId: string;
  providerName: string;
  name: string;
  qubits: number;
  modality: string;
  status: 'online' | 'calibrating' | 'degraded' | 'offline';
  twoQubitFidelityPct: number;
  t1Us: number;
  queueDepth: number;
  costPer1kShotsUsd: number;
  paretoScore: number;
  willowBelowThreshold: boolean;
  lambdaSuppression: number;
  updatedAtMs: number;
  /** 'live': status and queue from the provider's API; 'modeled': catalog figures. */
  dataSource?: 'live' | 'modeled';
  live?: { provider: string; status: string; averageQueueSeconds: number | null; degraded: boolean; fetchedAtMs: number };
}

export interface LiveQpuFleetTelemetrySnapshot {
  nodes: LiveQpuTelemetryNodeClient[];
  topParetoSystemId: string;
  willowActiveCount: number;
  generatedAtMs: number;
}

export interface LiveServerAgentMission {
  id: string;
  ownerKey: string;
  title: string;
  domain: WikiDomainId;
  status: 'queued' | 'running' | 'verified' | 'failed';
  prompt: string;
  theoremName: string;
  repairPasses: number;
  attackedAssumptions: number;
  jepaOodBeforeQ15: number;
  jepaOodAfterQ15: number;
  receiptSha256: string;
  summary: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CryptoReadinessSnapshot {
  status: 'loading' | 'verified' | 'partial' | 'offline';
  ed25519KeyId: string | null;
  ed25519PublicKeyPrefix: string | null;
  groth16Ready: boolean;
  groth16Note: string;
  manifestLocked: boolean;
  manifestDigest: string | null;
  shardTrackedDomains: number;
  verifiedAtMs: number | null;
}

export interface ServerNonVacuityCertificate {
  trials: number;
  i32OverflowCount: number;
  lockHashMatched: boolean;
  zeroSorryOnDisk: boolean;
  theoremStatementsMatched: number;
  witnessCount: number;
  leanSourceSha256: string;
  expectedLockSha256: string;
  certificateSha256: string;
  verifiedAtMs: number;
  monteCarlo?: MonteCarloAuditResult;
}

export interface ServerFreeWillReceipt {
  receiptId: string;
  emittedCount: number;
  wireBytes: number;
  causalTag: string;
  receivedAtMs: number;
}

export interface LeanCompileRepairResponse {
  verified: boolean;
  repaired: boolean;
  theoremName: string;
  compilerMode: string;
  passesUsed: number;
  axioms: string[];
  diagnostics: string[];
  repairedSource: string;
  statementSha256: string;
  originalDiagnostics?: string[];
}

export interface WikiResearchHit {
  id: string;
  title: string;
  score: number;
  matchedTerms: string[];
  sha256: string | null;
  url: string;
}

export interface WikiResearchResponse {
  source: string;
  summary: string;
  hits: WikiResearchHit[];
}

export type QpuBenchmarkSuiteId =
  | 'gate_fidelity'
  | 'randomized_bench'
  | 'ghz_entangle'
  | 'active_circuit';

export interface QpuBenchmarkResultRow {
  systemId: string;
  name: string;
  vendorName: string;
  providerId: string;
  backendId: string;
  modality: string;
  physicalQubits: number;
  t1Us: number;
  feasible: boolean;
  dataSource: 'live_api_status' | 'live_gateway_probe' | 'local_calibrated';
  providerConfigured: boolean;
  backendStatus: 'online' | 'calibrating' | 'degraded' | 'offline';
  degraded: boolean;
  liveQueueSeconds: number | null;
  gatewayReachable: boolean;
  gatewayStatus: number;
  gatewayLatencyMs: number;
  gatewayEndpoint: string;
  oneQubitFidelityPct: number;
  twoQubitFidelityPct: number;
  readoutFidelityPct: number;
  circuitSuccessPct: number;
  jepaQueueDriftPct: number;
  driftAdjustedFidelityPct: number;
  goodShotsPerUsd: number;
  costPerRunUsd: number;
  benchmarkScore: number;
}

export interface QpuBenchmarkReport {
  ok: boolean;
  suite: QpuBenchmarkSuiteId;
  shots: number;
  circuitProfile: {
    numQubits: number;
    oneQubitGates: number;
    twoQubitGates: number;
    depth: number;
  };
  solverExpectationZ: number;
  solverTopBitstring: string;
  winnerSystemId: string;
  benchmarkDigestSha256: string;
  ranAtMs: number;
  results: QpuBenchmarkResultRow[];
}

export interface LiveSseClientSnapshot {
  connectionStatus: 'idle' | 'connecting' | 'live' | 'reconnecting';
  lastSeq: number;
  connectedSinceMs: number | null;
  recentEvents: LiveSseClientEvent[];
  cryptoReadiness: CryptoReadinessSnapshot;
  qpuFleetTelemetry: LiveQpuFleetTelemetrySnapshot | null;
  agentMissions: LiveServerAgentMission[];
  latestServerMpcPlan: JepaMpcPlanResult | null;
  latestServerCouplingMatrixQ15: number[] | null;
  latestNonVacuityCertificate: ServerNonVacuityCertificate | null;
  latestFreeWillReceipts: ServerFreeWillReceipt[];
  latestEvolutionEventAtMs: number | null;
  latestBenchmarkSummary: {
    suite: string;
    winnerSystemId: string;
    shots: number;
    benchmarkDigestSha256: string;
    ranAtMs: number;
  } | null;
  latestGymSyncSummary: {
    activeSeed: number | null;
    runCount: number;
    linkCount: number;
    heldOutTransferGainPct: number | null;
    syncDigestSha256: string;
    syncedAtMs: number;
  } | null;
}

type TopicListener = (evt: LiveSseClientEvent) => void;

const MAX_RECENT_EVENTS = 40;
const SSE_EVENT_TYPES = [
  'stream:connected',
  'jepa:plan',
  'jepa:evolution',
  'jepa:freewill',
  'jepa:gym_synced',
  'mesh:telemetry',
  'mesh:willow_deployed',
  'mesh:willow',
  'mesh:heal',
  'mesh:ftqc',
  'qpu:benchmark',
  'lattice:stitched',
  'mesh:stitch',
  'kernels:update',
  'market:book',
  'agents:mission',
  'compiler:batch',
  'audit:certified',
  'audit:monte_carlo',
  'audit:assumption_attack',
  'audit:lean_attack',
];

class LiveSseClientManager {
  private source: EventSource | null = null;
  private reconnectTimer: number | null = null;
  private started = false;
  private listeners = new Set<() => void>();
  private topicListeners = new Map<LiveSseTopic, Set<TopicListener>>();

  private snap: LiveSseClientSnapshot = {
    connectionStatus: 'idle',
    lastSeq: 0,
    connectedSinceMs: null,
    recentEvents: [],
    cryptoReadiness: {
      status: 'loading',
      ed25519KeyId: null,
      ed25519PublicKeyPrefix: null,
      groth16Ready: false,
      groth16Note: 'Probing Groth16 verifier…',
      manifestLocked: false,
      manifestDigest: null,
      shardTrackedDomains: 0,
      verifiedAtMs: null,
    },
    qpuFleetTelemetry: null,
    agentMissions: [],
    latestServerMpcPlan: null,
    latestServerCouplingMatrixQ15: null,
    latestNonVacuityCertificate: null,
    latestFreeWillReceipts: [],
    latestEvolutionEventAtMs: null,
    latestBenchmarkSummary: null,
    latestGymSyncSummary: null,
  };

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): LiveSseClientSnapshot => this.snap;

  onTopic(topic: LiveSseTopic, listener: TopicListener): () => void {
    let set = this.topicListeners.get(topic);
    if (!set) {
      set = new Set();
      this.topicListeners.set(topic, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  }

  private update(patch: Partial<LiveSseClientSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  private handleIncomingEvent(raw: LiveSseClientEvent): void {
    if (!raw || typeof raw !== 'object') return;
    const seq = typeof raw.seq === 'number' ? raw.seq : this.snap.lastSeq;
    const nextEvents =
      raw.type === 'stream:connected'
        ? this.snap.recentEvents
        : [raw, ...this.snap.recentEvents].slice(0, MAX_RECENT_EVENTS);

    const patch: Partial<LiveSseClientSnapshot> = {
      lastSeq: Math.max(this.snap.lastSeq, seq),
      recentEvents: nextEvents,
    };

    if (raw.type === 'mesh:telemetry' && Array.isArray(raw.payload?.nodes)) {
      patch.qpuFleetTelemetry = {
        nodes: raw.payload.nodes as LiveQpuTelemetryNodeClient[],
        topParetoSystemId: String(raw.payload.topParetoSystemId ?? 'google_willow_105q'),
        willowActiveCount: Number(raw.payload.willowActiveCount ?? 2),
        generatedAtMs: raw.tsMs || Date.now(),
      };
    }

    if (raw.type === 'agents:mission' && raw.payload?.mission) {
      const m = raw.payload.mission as LiveServerAgentMission;
      const filtered = this.snap.agentMissions.filter((x) => x.id !== m.id);
      patch.agentMissions = [m, ...filtered].slice(0, 40);
    }

    if (raw.type === 'jepa:evolution') {
      patch.latestEvolutionEventAtMs = raw.tsMs || Date.now();
    }

    if (raw.type === 'jepa:freewill' && typeof raw.payload?.receiptId === 'string') {
      const rec: ServerFreeWillReceipt = {
        receiptId: raw.payload.receiptId,
        emittedCount: Number(raw.payload.emittedCount ?? 0),
        wireBytes: Number(raw.payload.wireBytes ?? 0),
        causalTag: String(raw.payload.causalTag ?? 'hilbert_tick'),
        receivedAtMs: Number(raw.payload.receivedAtMs ?? raw.tsMs ?? Date.now()),
      };
      const existing = this.snap.latestFreeWillReceipts.filter((r) => r.receiptId !== rec.receiptId);
      patch.latestFreeWillReceipts = [rec, ...existing].slice(0, 12);
    }

    if (raw.type === 'audit:certified' && typeof raw.payload?.certificateSha256 === 'string') {
      const prev = this.snap.latestNonVacuityCertificate;
      patch.latestNonVacuityCertificate = {
        trials: Number(raw.payload.trials ?? prev?.trials ?? 200_000),
        i32OverflowCount: Number(raw.payload.i32OverflowCount ?? prev?.i32OverflowCount ?? 0),
        lockHashMatched: Boolean(raw.payload.lockHashMatched ?? prev?.lockHashMatched ?? false),
        zeroSorryOnDisk: prev?.zeroSorryOnDisk ?? Boolean(raw.payload.lockHashMatched),
        theoremStatementsMatched: prev?.theoremStatementsMatched ?? 8,
        witnessCount: prev?.witnessCount ?? 8,
        leanSourceSha256: prev?.leanSourceSha256 ?? '',
        expectedLockSha256: prev?.expectedLockSha256 ?? '',
        certificateSha256: raw.payload.certificateSha256,
        verifiedAtMs: raw.tsMs || Date.now(),
        monteCarlo: prev?.monteCarlo,
      };
    }

    if (raw.type === 'qpu:benchmark' && typeof raw.payload?.winnerSystemId === 'string') {
      patch.latestBenchmarkSummary = {
        suite: String(raw.payload.suite ?? 'gate_fidelity'),
        winnerSystemId: raw.payload.winnerSystemId,
        shots: Number(raw.payload.shots ?? 1024),
        benchmarkDigestSha256: String(raw.payload.benchmarkDigestSha256 ?? ''),
        ranAtMs: Number(raw.payload.ranAtMs ?? raw.tsMs ?? Date.now()),
      };
    }

    if (raw.type === 'jepa:gym_synced' && typeof raw.payload?.syncDigestSha256 === 'string') {
      patch.latestGymSyncSummary = {
        activeSeed: typeof raw.payload.activeSeed === 'number' ? raw.payload.activeSeed : null,
        runCount: Number(raw.payload.runCount ?? 0),
        linkCount: Number(raw.payload.linkCount ?? 0),
        heldOutTransferGainPct:
          typeof raw.payload.heldOutTransferGainPct === 'number' ? raw.payload.heldOutTransferGainPct : null,
        syncDigestSha256: raw.payload.syncDigestSha256,
        syncedAtMs: Number(raw.payload.syncedAtMs ?? raw.tsMs ?? Date.now()),
      };
    }

    this.update(patch);

    const set = this.topicListeners.get(raw.topic);
    if (set) {
      set.forEach((cb) => {
        try {
          cb(raw);
        } catch {
          // isolate subscriber failures
        }
      });
    }
  }

  private openStream(): void {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    if (this.source) {
      this.source.close();
      this.source = null;
    }
    this.update({
      connectionStatus: this.snap.lastSeq > 0 ? 'reconnecting' : 'connecting',
    });

    const url = this.snap.lastSeq > 0 ? `/api/jepa/stream?sinceSeq=${this.snap.lastSeq}` : '/api/jepa/stream';
    const es = new EventSource(url);
    this.source = es;

    es.onopen = () => {
      this.update({
        connectionStatus: 'live',
        connectedSinceMs: Date.now(),
      });
    };

    const onFrame = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as LiveSseClientEvent;
        this.handleIncomingEvent(parsed);
      } catch {
        // ignore malformed frame
      }
    };

    for (const evtType of SSE_EVENT_TYPES) {
      es.addEventListener(evtType, onFrame as EventListener);
    }

    es.onerror = () => {
      if (this.source === es) {
        es.close();
        this.source = null;
      }
      this.update({ connectionStatus: 'reconnecting' });
      if (this.started && this.reconnectTimer === null) {
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          if (this.started) this.openStream();
        }, 3000);
      }
    };
  }

  start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    this.openStream();
    void this.refreshCryptoReadiness();
    void this.refreshQpuTelemetry();
    void this.refreshAgentMissions();
  }

  stop(): void {
    this.started = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.source) {
      this.source.close();
      this.source = null;
    }
    this.update({ connectionStatus: 'idle' });
  }

  async refreshCryptoReadiness(): Promise<CryptoReadinessSnapshot> {
    if (typeof fetch === 'undefined') return this.snap.cryptoReadiness;
    try {
      const headers = await buildApiHeaders();
      const signedIn = await isSignedIn();
      const [healthRes, shardHealthRes, zeptoRes, manifestRes] = await Promise.all([
        fetch('/api/health').catch(() => null),
        fetch('/api/jepa-shard/health').catch(() => null),
        fetch('/api/zepto/status').catch(() => null),
        // The manifest lock needs an account; signed-out visitors skip it instead of getting a 401.
        signedIn
          ? fetch('/api/manifest-lock', {
              method: 'GET',
              headers,
            }).catch(() => null)
          : Promise.resolve(null),
      ]);

      const health = healthRes?.ok ? ((await healthRes.json().catch(() => null)) as Record<string, unknown> | null) : null;
      const shardHealth = shardHealthRes?.ok
        ? ((await shardHealthRes.json().catch(() => null)) as Record<string, unknown> | null)
        : null;
      const zepto = zeptoRes?.ok ? ((await zeptoRes.json().catch(() => null)) as Record<string, unknown> | null) : null;
      const manifest = manifestRes?.ok
        ? ((await manifestRes.json().catch(() => null)) as Record<string, unknown> | null)
        : null;

      const pubKey =
        typeof manifest?.publishedWindowSignerPubkeyHex === 'string'
          ? manifest.publishedWindowSignerPubkeyHex
          : typeof health?.manifestPublicKeyHex === 'string'
            ? health.manifestPublicKeyHex
            : typeof shardHealth?.published_window_signer_pubkey_hex === 'string'
              ? shardHealth.published_window_signer_pubkey_hex
              : null;
      const groth16Ready = Boolean(zepto?.available ?? zepto?.ready ?? zepto?.ok);
      const manifestLocked = Boolean(manifest?.ok && (manifest?.manifestLock || pubKey));
      const manifestLockObj =
        manifest?.manifestLock && typeof manifest.manifestLock === 'object'
          ? (manifest.manifestLock as Record<string, unknown>)
          : null;
      const manifestDigest =
        typeof manifestLockObj?.manifest_sha256 === 'string'
          ? manifestLockObj.manifest_sha256.slice(0, 32)
          : typeof pubKey === 'string'
            ? pubKey.slice(0, 32)
            : null;
      const shardTrackedDomains =
        typeof shardHealth?.tracked_domains === 'number' && Number.isFinite(shardHealth.tracked_domains)
          ? shardHealth.tracked_domains
          : 0;

      const next: CryptoReadinessSnapshot = {
        status: health && (groth16Ready || manifestLocked) ? 'verified' : health ? 'partial' : 'offline',
        ed25519KeyId: pubKey ? `ed25519_${pubKey.slice(0, 8)}` : null,
        ed25519PublicKeyPrefix: pubKey ? `${pubKey.slice(0, 16)}…` : null,
        groth16Ready,
        groth16Note: groth16Ready
          ? `Groth16 BN254 ready (${String(zepto?.window ?? 64)}-lane circuit)`
          : String(zepto?.reason ?? 'Groth16 circuit artifacts pending'),
        manifestLocked,
        manifestDigest,
        shardTrackedDomains,
        verifiedAtMs: Date.now(),
      };
      this.update({ cryptoReadiness: next });
      return next;
    } catch {
      const next: CryptoReadinessSnapshot = {
        ...this.snap.cryptoReadiness,
        status: 'offline',
        verifiedAtMs: Date.now(),
      };
      this.update({ cryptoReadiness: next });
      return next;
    }
  }

  async refreshQpuTelemetry(): Promise<LiveQpuFleetTelemetrySnapshot | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/qpu/telemetry/live', { headers });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        ok?: boolean;
        nodes?: LiveQpuTelemetryNodeClient[];
        topParetoSystemId?: string;
        willowActiveCount?: number;
        generatedAtMs?: number;
      };
      if (!Array.isArray(data.nodes)) return null;
      const snapshot: LiveQpuFleetTelemetrySnapshot = {
        nodes: data.nodes,
        topParetoSystemId: data.topParetoSystemId ?? 'google_willow_105q',
        willowActiveCount: data.willowActiveCount ?? 2,
        generatedAtMs: data.generatedAtMs ?? Date.now(),
      };
      this.update({ qpuFleetTelemetry: snapshot });
      return snapshot;
    } catch {
      return null;
    }
  }

  async refreshAgentMissions(): Promise<LiveServerAgentMission[]> {
    if (typeof fetch === 'undefined') return this.snap.agentMissions;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/agents/missions', { headers });
      if (!res.ok) return this.snap.agentMissions;
      const data = (await res.json()) as { ok?: boolean; missions?: LiveServerAgentMission[] };
      if (Array.isArray(data.missions)) {
        this.update({ agentMissions: data.missions });
        return data.missions;
      }
      return this.snap.agentMissions;
    } catch {
      return this.snap.agentMissions;
    }
  }

  async createServerAgentMission(input: {
    title: string;
    domain?: WikiDomainId;
    prompt?: string;
    theoremName?: string;
    autoRun?: boolean;
  }): Promise<LiveServerAgentMission | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/agents/missions', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { ok?: boolean; mission?: LiveServerAgentMission };
      if (data.mission) {
        const filtered = this.snap.agentMissions.filter((m) => m.id !== data.mission!.id);
        this.update({ agentMissions: [data.mission, ...filtered].slice(0, 40) });
        return data.mission;
      }
      return null;
    } catch {
      return null;
    }
  }

  async runServerAgentMission(id: string): Promise<LiveServerAgentMission | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch(`/api/agents/missions/${encodeURIComponent(id)}/run`, {
        method: 'POST',
        headers,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { ok?: boolean; mission?: LiveServerAgentMission };
      if (data.mission) {
        const filtered = this.snap.agentMissions.filter((m) => m.id !== data.mission!.id);
        this.update({ agentMissions: [data.mission, ...filtered].slice(0, 40) });
        return data.mission;
      }
      return null;
    } catch {
      return null;
    }
  }

  async runServerMpcPlan(input: {
    latentQ15?: number[];
    couplingMatrixQ15?: number[];
    epsQ15?: number;
    maxDeltaQ15?: number;
    horizon?: number;
    telemetrySignals?: {
      meshDriftPct?: number;
      crosstalkPct?: number;
      leanDebtCount?: number;
      batchQueueDepth?: number;
      openKernelsCount?: number;
      marketSpreadPct?: number;
      hilbertFidelityPct?: number;
    };
    universeLaws?: {
      waveFreq: number;
      phaseRate: number;
      waveAmp: number;
      burstMod: number;
      jitter: number;
      zGradient: number;
      coupling: number;
    };
  }): Promise<{ plan: JepaMpcPlanResult; couplingMatrixQ15: number[] } | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/jepa/plan', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        ok?: boolean;
        plan?: JepaMpcPlanResult;
        couplingMatrixQ15?: number[];
      };
      if (data.plan && Array.isArray(data.couplingMatrixQ15)) {
        this.update({
          latestServerMpcPlan: data.plan,
          latestServerCouplingMatrixQ15: data.couplingMatrixQ15,
        });
        return { plan: data.plan, couplingMatrixQ15: data.couplingMatrixQ15 };
      }
      return null;
    } catch {
      return null;
    }
  }

  async runMonteCarloAudit200k(input: {
    trials?: number;
    seed?: number;
    generation?: number;
    envelope: GateEnvelope;
    weightsQ15: number[];
  }): Promise<ServerNonVacuityCertificate | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/audit/monte-carlo-200k', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        ok?: boolean;
        monteCarlo?: MonteCarloAuditResult;
        leanNonVacuity?: {
          witnesses?: unknown[];
          leanSourceSha256?: string;
          expectedLockSha256?: string;
          lockHashMatched?: boolean;
          zeroSorryOnDisk?: boolean;
          theoremStatementsMatched?: number;
        };
        certificateSha256?: string;
        verifiedAtMs?: number;
      };
      if (!json.ok || !json.certificateSha256) return null;
      const cert: ServerNonVacuityCertificate = {
        trials: json.monteCarlo?.trials ?? input.trials ?? 200_000,
        i32OverflowCount: json.monteCarlo?.i32OverflowCount ?? 0,
        lockHashMatched: Boolean(json.leanNonVacuity?.lockHashMatched),
        zeroSorryOnDisk: Boolean(json.leanNonVacuity?.zeroSorryOnDisk),
        theoremStatementsMatched: Number(json.leanNonVacuity?.theoremStatementsMatched ?? 0),
        witnessCount: Array.isArray(json.leanNonVacuity?.witnesses) ? json.leanNonVacuity.witnesses.length : 8,
        leanSourceSha256: String(json.leanNonVacuity?.leanSourceSha256 ?? ''),
        expectedLockSha256: String(json.leanNonVacuity?.expectedLockSha256 ?? ''),
        certificateSha256: json.certificateSha256,
        verifiedAtMs: json.verifiedAtMs ?? Date.now(),
        monteCarlo: json.monteCarlo,
      };
      this.update({ latestNonVacuityCertificate: cert });
      return cert;
    } catch {
      return null;
    }
  }

  async runLeanCompileRepair(input: {
    leanSource: string;
    witnessSource?: string;
    theoremName?: string;
    domain?: string;
    maxIterations?: number;
  }): Promise<LeanCompileRepairResponse | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/lean-compile-repair', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!res.ok) return null;
      return (await res.json()) as LeanCompileRepairResponse;
    } catch {
      return null;
    }
  }

  async runLeanAssumptionAttack(input: {
    leanSource?: string;
    currentLeanSource?: string;
    theoremName: string;
    targetKind?: 'assumption' | 'neural' | 'all';
    targetText?: string;
    allAssumptions?: string[];
    allNeuralIssues?: string[];
    domain?: WikiDomainId;
  }): Promise<Record<string, unknown> | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/lean-attack-assumption', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...input,
          currentLeanSource: input.currentLeanSource ?? input.leanSource,
        }),
      });
      if (!res.ok) return null;
      return (await res.json()) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  async runWikiResearch(input: {
    topic: string;
    theoremContext?: string;
  }): Promise<WikiResearchResponse | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/wiki-research', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!res.ok) return null;
      return (await res.json()) as WikiResearchResponse;
    } catch {
      return null;
    }
  }

  async fetchLeanGraphWithFallback(): Promise<{
    nodes: unknown[];
    edges: unknown[];
    lakeAvailable?: boolean;
    source: 'manifest-lock' | 'lean-graph';
  } | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      if (!(await isSignedIn())) return null;
      const headers = await buildApiHeaders();
      const lockRes = await fetch('/api/manifest-lock', { headers }).catch(() => null);
      if (lockRes?.ok) {
        const lockJson = (await lockRes.json().catch(() => null)) as {
          leanGraph?: { nodes?: unknown[]; edges?: unknown[]; lake_available?: boolean };
        } | null;
        if (lockJson?.leanGraph && Array.isArray(lockJson.leanGraph.nodes)) {
          return {
            nodes: lockJson.leanGraph.nodes,
            edges: Array.isArray(lockJson.leanGraph.edges) ? lockJson.leanGraph.edges : [],
            lakeAvailable: lockJson.leanGraph.lake_available,
            source: 'manifest-lock',
          };
        }
      }
      const graphRes = await fetch('/api/lean-graph', { headers }).catch(() => null);
      if (graphRes?.ok) {
        const graphJson = (await graphRes.json().catch(() => null)) as {
          nodes?: unknown[];
          edges?: unknown[];
          lake_available?: boolean;
        } | null;
        if (graphJson && Array.isArray(graphJson.nodes)) {
          return {
            nodes: graphJson.nodes,
            edges: Array.isArray(graphJson.edges) ? graphJson.edges : [],
            lakeAvailable: graphJson.lake_available,
            source: 'lean-graph',
          };
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  async submitFreeWillFrame(input: {
    seq: number;
    epsQ15: number;
    maxDeltaQ15: number;
    emittedCount: number;
    sparseIdx: number[];
    packedCodesB64: string;
    digestHex: string;
    causalTag?: string;
  }): Promise<ServerFreeWillReceipt | { error: string; rejectedReason?: string } | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/evolution/freewill', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        receiptId?: string;
        emittedCount?: number;
        wireBytes?: number;
        causalTag?: string;
        receivedAtMs?: number;
        error?: string;
        rejectedReason?: string;
      };
      if (!res.ok || !data.ok || !data.receiptId) {
        return {
          error:
            res.status === 401
              ? 'Sign in with a verified email to seal 3-bit Free-Will receipts on server.'
              : (data.error ?? `Free-Will gate rejected frame (HTTP ${res.status}).`),
          rejectedReason: data.rejectedReason,
        };
      }
      const rec: ServerFreeWillReceipt = {
        receiptId: data.receiptId,
        emittedCount: Number(data.emittedCount ?? input.emittedCount),
        wireBytes: Number(data.wireBytes ?? 0),
        causalTag: String(data.causalTag ?? input.causalTag ?? 'hilbert_tick'),
        receivedAtMs: Number(data.receivedAtMs ?? Date.now()),
      };
      const existing = this.snap.latestFreeWillReceipts.filter((r) => r.receiptId !== rec.receiptId);
      this.update({ latestFreeWillReceipts: [rec, ...existing].slice(0, 12) });
      return rec;
    } catch {
      return { error: 'Could not reach /api/evolution/freewill.' };
    }
  }

  async syncUniverseGymResults(input: {
    activeSeed: number | null;
    runs: Array<{
      seed: number;
      code: string;
      name: string;
      regime: 'balanced' | 'chaotic' | 'local';
      ticks: number;
      heldOut: boolean;
      startCurvature: number;
      endCurvature: number;
      startFlatnessPct: number;
      endFlatnessPct: number;
      flatteningPct: number;
      earlyCurvature?: number;
      coldEarlyCurvature?: number;
      transferGainPct?: number;
    }>;
    links: Array<{ seedA: number; seedB: number; correlation: number; codeA: string; codeB: string }>;
    dynamicsPrior?: { coeffs: number[]; period: number; weight: number } | null;
    activeLaws?: {
      waveFreq: number;
      phaseRate: number;
      waveAmp: number;
      burstMod: number;
      jitter: number;
      zGradient: number;
      coupling: number;
    } | null;
  }): Promise<{
    syncDigestSha256: string;
    syncedAtMs: number;
    couplingMatrixQ15?: number[];
  } | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/universe-gym/sync', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        ok?: boolean;
        activeSeed?: number | null;
        runCount?: number;
        linkCount?: number;
        heldOutTransferGainPct?: number | null;
        syncDigestSha256?: string;
        syncedAtMs?: number;
        couplingMatrixQ15?: number[];
      };
      if (!data.ok || !data.syncDigestSha256) return null;
      this.update({
        latestGymSyncSummary: {
          activeSeed: data.activeSeed ?? input.activeSeed,
          runCount: Number(data.runCount ?? input.runs.length),
          linkCount: Number(data.linkCount ?? input.links.length),
          heldOutTransferGainPct: data.heldOutTransferGainPct ?? null,
          syncDigestSha256: data.syncDigestSha256,
          syncedAtMs: Number(data.syncedAtMs ?? Date.now()),
        },
        ...(Array.isArray(data.couplingMatrixQ15)
          ? { latestServerCouplingMatrixQ15: data.couplingMatrixQ15 }
          : {}),
      });
      return {
        syncDigestSha256: data.syncDigestSha256,
        syncedAtMs: Number(data.syncedAtMs ?? Date.now()),
        couplingMatrixQ15: data.couplingMatrixQ15,
      };
    } catch {
      return null;
    }
  }

  async fetchLatestUniverseGym(): Promise<Record<string, unknown> | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/universe-gym/latest', { headers });
      if (!res.ok) return null;
      const data = (await res.json()) as { ok?: boolean; record?: Record<string, unknown> | null };
      return data.record ?? null;
    } catch {
      return null;
    }
  }

  async runQpuBenchmark(input: {
    systemIds: string[];
    suite: QpuBenchmarkSuiteId;
    shots: number;
    circuitQasm?: string;
  }): Promise<QpuBenchmarkReport | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/qpu/benchmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(input),
      });
      if (!res.ok) return null;
      const report = (await res.json()) as QpuBenchmarkReport;
      if (report && Array.isArray(report.results)) {
        this.update({
          latestBenchmarkSummary: {
            suite: report.suite,
            winnerSystemId: report.winnerSystemId,
            shots: report.shots,
            benchmarkDigestSha256: report.benchmarkDigestSha256,
            ranAtMs: report.ranAtMs,
          },
        });
        return report;
      }
      return null;
    } catch {
      return null;
    }
  }
}

export const liveSseClient = new LiveSseClientManager();

export function useLiveSseClient(): LiveSseClientSnapshot {
  return useSyncExternalStore(liveSseClient.subscribe, liveSseClient.getSnapshot, liveSseClient.getSnapshot);
}
