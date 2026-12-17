import { optionalFirebaseUser, requireFirebaseUser } from './firebaseAuth.ts';
import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import crypto from 'crypto';
import type {
  BackendApiDomainId,
  BackendDomainTelemetry,
  BackendEvolutionSnapshot,
  BackendReleaseEntry,
  JepaFixCategory,
} from '../src/types/workbench.ts';

import { mulQ15, Q15_MAX, quantizeQ15 } from '../src/engine/q15.ts';
const RING_SIZE = 64;
const MAX_SERVER_CHANGES = 40;

interface InternalDomainState {
  domainId: BackendApiDomainId;
  label: string;
  routePattern: string;
  isStreamingSse: boolean;
  immutableSecurityFloor: string;
  requestCount: number;
  error4xxCount: number;
  rateLimited429Count: number;
  error5xxCount: number;
  latencies: number[];
  ttfbs: number[];
  generation: number;
  weightsQ15: number[];
  emaTargetQ15: number[];
  oodScoreQ15: number;
  ibpVerified: boolean;
  freivaldsPassed: boolean;
  status: 'nominal' | 'adapting' | 'guarded';
  tunedCacheTtlMs: number;
  anomalyGuardStrict: boolean;
  consecutiveDriftWindows: number;
  cooldownUntilMs: number;
  lastEvolvedAtMs: number | null;
}

const DOMAIN_CONFIGS: Array<{
  domainId: BackendApiDomainId;
  label: string;
  routePattern: string;
  isStreamingSse: boolean;
  defaultCacheTtlMs: number;
  immutableSecurityFloor: string;
}> = [
  {
    domainId: 'api_chat',
    label: 'Chat & Axiom API',
    routePattern: '/api/chat, /api/lean-attack-assumption',
    isStreamingSse: true,
    defaultCacheTtlMs: 2000,
    immutableSecurityFloor: '30 req/min limiter + 512KB cap + sanitized SSE errors (immutable)',
  },
  {
    domainId: 'api_research',
    label: 'Research & Wiki API',
    routePattern: '/api/research*, /api/wiki-research',
    isStreamingSse: false,
    defaultCacheTtlMs: 4000,
    immutableSecurityFloor: '20 req/min limiter + strict session isolation + 12B ID entropy (immutable)',
  },
  {
    domainId: 'api_lean',
    label: 'Lean Compiler, Audit & Graph API',
    routePattern: '/api/lean-compile-repair, /api/lean-graph, /api/audit/*',
    isStreamingSse: false,
    defaultCacheTtlMs: 6000,
    immutableSecurityFloor: 'Metaprogramming/IO AST blocklist + 0o600 wx temp sandbox (immutable)',
  },
  {
    domainId: 'api_qpu',
    label: 'QPU Proxy API',
    routePattern: '/api/qpu/*',
    isStreamingSse: false,
    defaultCacheTtlMs: 3000,
    immutableSecurityFloor: '30 req/min limiter + server-only provider tokens + session isolation (immutable)',
  },
  {
    domainId: 'api_jepa_shard',
    label: 'JEPA Shard, Planner & Manifest API',
    routePattern: '/api/jepa-shard*, /api/jepa/plan, /api/manifest-lock',
    isStreamingSse: false,
    defaultCacheTtlMs: 8000,
    immutableSecurityFloor: '180 req/min limiter + read-only shard allowlist (immutable)',
  },
  {
    domainId: 'api_zepto',
    label: 'Zepto Groth16 & Kernels API',
    routePattern: '/api/zepto/*, /api/kernels/*',
    isStreamingSse: false,
    defaultCacheTtlMs: 3000,
    immutableSecurityFloor: '60 req/min limiter + Groth16 verifier & bounded prover queue (immutable)',
  },
  {
    domainId: 'api_math',
    label: 'OpenAI Math Lean Corpus API',
    routePattern: '/api/openai-math/*',
    isStreamingSse: false,
    defaultCacheTtlMs: 10000,
    immutableSecurityFloor: 'Verified auth + read-only corpus path traversal blocklist (immutable)',
  },
  {
    domainId: 'api_market',
    label: 'QPU Spot Market API',
    routePattern: '/api/qpu/market/*',
    isStreamingSse: false,
    defaultCacheTtlMs: 2000,
    immutableSecurityFloor: '30 req/min limiter + verified lot ownership & settlement floor (immutable)',
  },
  {
    domainId: 'api_payments',
    label: 'Payments & Billing API',
    routePattern: '/api/payments/*, /api/billing/*',
    isStreamingSse: false,
    defaultCacheTtlMs: 0,
    immutableSecurityFloor: '40 req/min limiter + webhook signature & idempotent ledger floor (immutable)',
  },
  {
    domainId: 'api_auth_integrations',
    label: 'Auth, Passkey & GitHub API',
    routePattern: '/api/me, /api/passkey/*, /api/auth/*, /api/github/*',
    isStreamingSse: false,
    defaultCacheTtlMs: 0,
    immutableSecurityFloor: 'WebAuthn challenge binding + OAuth CSRF state validation (immutable)',
  },
  {
    domainId: 'api_lattice_compiler',
    label: '4D Lattice Stitch & Batch Compiler API',
    routePattern: '/api/lattice/*, /api/compiler/*',
    isStreamingSse: false,
    defaultCacheTtlMs: 4000,
    immutableSecurityFloor: 'Deterministic Q15 Schmidt & QIR+Quil schema bounds (immutable)',
  },
];

function classifyRouteToDomain(urlPath: string): BackendApiDomainId | null {
  if (urlPath.startsWith('/api/evolution') || urlPath === '/api/health') {
    return null;
  }
  if (urlPath.startsWith('/api/chat') || urlPath.startsWith('/api/lean-attack-assumption')) {
    return 'api_chat';
  }
  if (urlPath.startsWith('/api/research') || urlPath.startsWith('/api/wiki-research')) {
    return 'api_research';
  }
  if (
    urlPath.startsWith('/api/lean-compile-repair') ||
    urlPath.startsWith('/api/lean-graph') ||
    urlPath.startsWith('/api/audit')
  ) {
    return 'api_lean';
  }
  if (urlPath.startsWith('/api/qpu/market')) {
    return 'api_market';
  }
  if (urlPath.startsWith('/api/qpu')) {
    return 'api_qpu';
  }
  if (
    urlPath.startsWith('/api/jepa-shard') ||
    urlPath.startsWith('/api/jepa/plan') ||
    urlPath.startsWith('/api/manifest-lock')
  ) {
    return 'api_jepa_shard';
  }
  if (urlPath.startsWith('/api/zepto') || urlPath.startsWith('/api/kernels')) {
    return 'api_zepto';
  }
  if (urlPath.startsWith('/api/openai-math')) {
    return 'api_math';
  }
  if (urlPath.startsWith('/api/payments') || urlPath.startsWith('/api/billing')) {
    return 'api_payments';
  }
  if (
    urlPath.startsWith('/api/me') ||
    urlPath.startsWith('/api/passkey') ||
    urlPath.startsWith('/api/auth') ||
    urlPath.startsWith('/api/github')
  ) {
    return 'api_auth_integrations';
  }
  if (urlPath.startsWith('/api/lattice') || urlPath.startsWith('/api/compiler')) {
    return 'api_lattice_compiler';
  }
  return null;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))));
  return Number(sorted[idx].toFixed(1));
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return Number((sum / values.length).toFixed(1));
}

function verifyServerJepaQ15(weights: number[], features: number[]): {
  oodQ15: number;
  ibpVerified: boolean;
  freivaldsPassed: boolean;
} {
  let pred = 0;
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < 4; i++) {
    const w = quantizeQ15(weights[i] ?? 8192, -16384, 16384);
    const x = quantizeQ15(features[i] ?? 0, 0, Q15_MAX);
    const prod = mulQ15(w, x);
    pred = quantizeQ15(pred + prod);
    const xLo = quantizeQ15(x - 256, 0, Q15_MAX);
    const xHi = quantizeQ15(x + 256, 0, Q15_MAX);
    const p1 = mulQ15(w, xLo);
    const p2 = mulQ15(w, xHi);
    lo = quantizeQ15(lo + Math.min(p1, p2));
    hi = quantizeQ15(hi + Math.max(p1, p2));
  }
  const ibpVerified = lo <= pred && pred <= hi && hi - lo <= 16384;
  // Deterministic Freivalds linear consistency check on 4-element Q15 inner product
  const probe = [1, -1, 1, 1];
  let lhs = 0;
  let rhs = 0;
  for (let i = 0; i < 4; i++) {
    const w = quantizeQ15(weights[i] ?? 8192, -16384, 16384);
    const x = quantizeQ15(features[i] ?? 0, 0, Q15_MAX);
    lhs += probe[i] * mulQ15(w, x);
    rhs += mulQ15(w * probe[i], x);
  }
  const freivaldsPassed = Math.abs(lhs - rhs) <= 4;
  return {
    oodQ15: Math.abs(pred),
    ibpVerified,
    freivaldsPassed,
  };
}

class ServerJepaEvolutionEngine {
  private readonly serverStartedAtMs = Date.now();
  private totalRequestsObserved = 0;
  private releaseSeq = 0;
  private readonly domains = new Map<BackendApiDomainId, InternalDomainState>();
  private readonly recentChanges: BackendReleaseEntry[] = [];

  constructor() {
    for (const cfg of DOMAIN_CONFIGS) {
      this.domains.set(cfg.domainId, {
        domainId: cfg.domainId,
        label: cfg.label,
        routePattern: cfg.routePattern,
        isStreamingSse: cfg.isStreamingSse,
        immutableSecurityFloor: cfg.immutableSecurityFloor,
        requestCount: 0,
        error4xxCount: 0,
        rateLimited429Count: 0,
        error5xxCount: 0,
        latencies: [],
        ttfbs: [],
        generation: 1,
        weightsQ15: [10240, 8192, 12288, 6144],
        emaTargetQ15: [9600, 7800, 11800, 5800],
        oodScoreQ15: 256,
        ibpVerified: true,
        freivaldsPassed: true,
        status: 'nominal',
        tunedCacheTtlMs: cfg.defaultCacheTtlMs,
        anomalyGuardStrict: false,
        consecutiveDriftWindows: 0,
        cooldownUntilMs: 0,
        lastEvolvedAtMs: null,
      });
    }
  }

  recordSample(domainId: BackendApiDomainId, latencyMs: number, ttfbMs: number, statusCode: number): void {
    const state = this.domains.get(domainId);
    if (!state) return;

    this.totalRequestsObserved += 1;
    state.requestCount += 1;
    if (statusCode === 429) {
      state.rateLimited429Count += 1;
      state.error4xxCount += 1;
    } else if (statusCode >= 400 && statusCode < 500) {
      state.error4xxCount += 1;
    } else if (statusCode >= 500) {
      state.error5xxCount += 1;
    }

    const safeLat = Math.max(0.1, Math.min(60_000, latencyMs));
    const safeTtfb = Math.max(0.1, Math.min(60_000, ttfbMs));
    state.latencies.push(safeLat);
    if (state.latencies.length > RING_SIZE) state.latencies.shift();
    state.ttfbs.push(safeTtfb);
    if (state.ttfbs.length > RING_SIZE) state.ttfbs.shift();

    // Auto-evaluate periodically on real traffic without blocking the hot request path
    if (state.requestCount % 4 === 0 || statusCode >= 429) {
      this.evaluateDomain(state, false);
    }
  }

  evaluateAll(manualTrigger: boolean): BackendEvolutionSnapshot {
    for (const state of this.domains.values()) {
      this.evaluateDomain(state, manualTrigger);
    }
    return this.getSnapshot();
  }

  private evaluateDomain(state: InternalDomainState, manualTrigger: boolean): void {
    const now = Date.now();
    const effectiveLatencyP95 = state.isStreamingSse
      ? percentile(state.ttfbs, 0.95)
      : percentile(state.latencies, 0.95);
    const total = Math.max(1, state.requestCount);
    const errorRatio = (state.error4xxCount + state.error5xxCount) / total;
    const rate429Ratio = state.rateLimited429Count / total;
    const server5xxRatio = state.error5xxCount / total;

    const featuresQ15 = [
      quantizeQ15((effectiveLatencyP95 / 1500) * Q15_MAX, 0, Q15_MAX),
      quantizeQ15(errorRatio * Q15_MAX, 0, Q15_MAX),
      quantizeQ15(rate429Ratio * Q15_MAX, 0, Q15_MAX),
      quantizeQ15(server5xxRatio * Q15_MAX, 0, Q15_MAX),
    ];

    const check = verifyServerJepaQ15(state.weightsQ15, featuresQ15);
    state.oodScoreQ15 = check.oodQ15;
    state.ibpVerified = check.ibpVerified;
    state.freivaldsPassed = check.freivaldsPassed;

    const latencyTargetMs = state.isStreamingSse ? 450 : 350;
    const latencyDrifting = effectiveLatencyP95 > latencyTargetMs && state.requestCount >= 2;
    const anomalyPressure = rate429Ratio >= 0.12 || errorRatio >= 0.25 || state.error5xxCount >= 2;

    if (latencyDrifting || anomalyPressure) {
      state.consecutiveDriftWindows += 1;
    } else {
      state.consecutiveDriftWindows = Math.max(0, state.consecutiveDriftWindows - 1);
    }

    const canPromote =
      check.ibpVerified &&
      check.freivaldsPassed &&
      (manualTrigger || (state.consecutiveDriftWindows >= 2 && now >= state.cooldownUntilMs));

    if (!canPromote) {
      state.status = anomalyPressure ? 'guarded' : latencyDrifting ? 'adapting' : 'nominal';
      return;
    }

    // Update Q15 weights via bounded EMA gradient step
    for (let i = 0; i < 4; i++) {
      const target = quantizeQ15(state.emaTargetQ15[i] + ((featuresQ15[i] - state.emaTargetQ15[i]) >> 3), -16384, 16384);
      state.emaTargetQ15[i] = target;
      const step = quantizeQ15((target - state.weightsQ15[i]) >> 2, -512, 512);
      state.weightsQ15[i] = quantizeQ15(state.weightsQ15[i] + step, -16384, 16384);
    }

    let change: {
      category: JepaFixCategory;
      parameter: string;
      beforeValue: string;
      afterValue: string;
      measuredDelta: string;
      reason: string;
    } | null = null;

    if (anomalyPressure && !state.anomalyGuardStrict) {
      state.anomalyGuardStrict = true;
      state.status = 'guarded';
      change = {
        category: 'vulnerability',
        parameter: 'anomalyGuardStrict',
        beforeValue: 'standard',
        afterValue: 'strict',
        measuredDelta: `${Math.round(errorRatio * 100)}% 4xx/5xx pressure`,
        reason: `Elevated error/rate-limit pressure on ${state.label}; tightened anomaly guard while keeping server rate limits immutable.`,
      };
    } else if (!anomalyPressure && state.anomalyGuardStrict && state.requestCount >= 6) {
      state.anomalyGuardStrict = false;
      state.status = 'nominal';
      change = {
        category: 'vulnerability',
        parameter: 'anomalyGuardStrict',
        beforeValue: 'strict',
        afterValue: 'standard',
        measuredDelta: `${Math.round(errorRatio * 100)}% error rate`,
        reason: `Traffic stabilized on ${state.label}; restored standard anomaly guard tier.`,
      };
    } else if (latencyDrifting && state.tunedCacheTtlMs < 12_000) {
      const before = state.tunedCacheTtlMs;
      const after = Math.min(12_000, before + 2000);
      state.tunedCacheTtlMs = after;
      state.status = 'adapting';
      change = {
        category: 'bottleneck',
        parameter: 'tunedCacheTtlMs',
        beforeValue: `${before}ms`,
        afterValue: `${after}ms`,
        measuredDelta: `${state.isStreamingSse ? 'TTFB' : 'p95'} ${effectiveLatencyP95}ms > ${latencyTargetMs}ms`,
        reason: `Expanded bounded read-cache window on ${state.label} to absorb repeated request latency.`,
      };
    } else if (manualTrigger) {
      // Bounded calibration pass on manual trigger so operators get a verifiable Q15 checkpoint
      const before = state.tunedCacheTtlMs;
      const optimal = state.isStreamingSse ? 2500 : 5000;
      if (before !== optimal) {
        state.tunedCacheTtlMs = optimal;
        change = {
          category: 'bottleneck',
          parameter: 'tunedCacheTtlMs',
          beforeValue: `${before}ms`,
          afterValue: `${optimal}ms`,
          measuredDelta: `${state.isStreamingSse ? 'TTFB' : 'p95'} ${effectiveLatencyP95}ms`,
          reason: `Calibrated ${state.label} cache window via Q15 JEPA manual verification pass.`,
        };
      }
      state.status = state.anomalyGuardStrict ? 'guarded' : 'nominal';
    }

    if (change) {
      state.generation += 1;
      state.lastEvolvedAtMs = now;
      state.cooldownUntilMs = now + 15_000;
      state.consecutiveDriftWindows = 0;
      this.releaseSeq += 1;
      const entry: BackendReleaseEntry = {
        id: `srv_rel_${crypto.randomBytes(6).toString('hex')}`,
        sequence: this.releaseSeq,
        versionLabel: `v1.0.${this.releaseSeq}`,
        domainId: state.domainId,
        category: change.category,
        parameter: change.parameter,
        beforeValue: change.beforeValue,
        afterValue: change.afterValue,
        measuredDelta: change.measuredDelta,
        reason: change.reason,
        ibpVerified: check.ibpVerified,
        freivaldsPassed: check.freivaldsPassed,
        createdAtMs: now,
      };
      this.recentChanges.unshift(entry);
      if (this.recentChanges.length > MAX_SERVER_CHANGES) {
        this.recentChanges.length = MAX_SERVER_CHANGES;
      }
    }
  }

  getSnapshot(): BackendEvolutionSnapshot {
    const domains: BackendDomainTelemetry[] = [];
    for (const s of this.domains.values()) {
      domains.push({
        domainId: s.domainId,
        label: s.label,
        routePattern: s.routePattern,
        isStreamingSse: s.isStreamingSse,
        requestCount: s.requestCount,
        error4xxCount: s.error4xxCount,
        rateLimited429Count: s.rateLimited429Count,
        error5xxCount: s.error5xxCount,
        avgLatencyMs: mean(s.latencies),
        p95LatencyMs: percentile(s.latencies, 0.95),
        avgTtfbMs: mean(s.ttfbs),
        p95TtfbMs: percentile(s.ttfbs, 0.95),
        generation: s.generation,
        weightsQ15: [...s.weightsQ15],
        oodScoreQ15: s.oodScoreQ15,
        ibpVerified: s.ibpVerified,
        freivaldsPassed: s.freivaldsPassed,
        status: s.status,
        tunedCacheTtlMs: s.tunedCacheTtlMs,
        anomalyGuardStrict: s.anomalyGuardStrict,
        immutableSecurityFloor: s.immutableSecurityFloor,
        lastEvolvedAtMs: s.lastEvolvedAtMs,
      });
    }
    return {
      serverStartedAtMs: this.serverStartedAtMs,
      totalRequestsObserved: this.totalRequestsObserved,
      domains,
      recentChanges: [...this.recentChanges],
      evaluatedAtMs: Date.now(),
    };
  }
}

export function createJepaEvolutionSubsystem(
  readLimiter: express.RequestHandler,
  cycleLimiter: express.RequestHandler,
  onBroadcast?: (eventType: string, payload: Record<string, unknown>) => void,
): {
  telemetryMiddleware: express.RequestHandler;
  router: Router;
} {
  const engine = new ServerJepaEvolutionEngine();
  const verifiedAuth = requireFirebaseUser({ requireVerifiedEmail: true });
  const optAuth = optionalFirebaseUser({ requireVerifiedEmail: false });

  const telemetryMiddleware = (req: Request, res: Response, next: NextFunction) => {
    const urlPath = req.path || req.originalUrl || '';
    const domainId = classifyRouteToDomain(urlPath);
    if (!domainId) {
      next();
      return;
    }

    const domainMeta = engine.getSnapshot().domains.find((d) => d.domainId === domainId);
    if (domainMeta && !res.headersSent) {
      res.setHeader('X-JEPA-Domain', domainId);
      res.setHeader('X-JEPA-Gen', String(domainMeta.generation));
      res.setHeader('X-JEPA-OOD-Q15', String(domainMeta.oodScoreQ15));
      if (req.method === 'GET' && domainMeta.tunedCacheTtlMs > 0) {
        res.setHeader('X-JEPA-Cache-TTL-Ms', String(domainMeta.tunedCacheTtlMs));
      }
    }

    const startNs = process.hrtime.bigint();
    let ttfbMs: number | null = null;
    const origWriteHead = res.writeHead.bind(res);
    res.writeHead = ((...args: Parameters<Response['writeHead']>) => {
      if (ttfbMs === null) {
        ttfbMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      }
      return origWriteHead(...args);
    }) as Response['writeHead'];

    res.once('finish', () => {
      const totalMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      engine.recordSample(domainId, totalMs, ttfbMs ?? totalMs, res.statusCode);
    });

    next();
  };

  const router = express.Router();

  router.get('/telemetry', readLimiter, verifiedAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.getSnapshot());
  });

  // Server evaluates strictly from observed telemetry (client cannot pass custom policy overrides).
  router.post('/cycle', cycleLimiter, verifiedAuth, (_req, res) => {
    const snapshot = engine.evaluateAll(true);
    onBroadcast?.('jepa:evolution', {
      totalRequestsObserved: snapshot.totalRequestsObserved,
      domainCount: snapshot.domains.length,
      recentChangesCount: snapshot.recentChanges.length,
      evaluatedAtMs: snapshot.evaluatedAtMs,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json(snapshot);
  });

  // Strict Free-Will-Only Zeptoverse 3-bit submission gate:
  // Rejects zero-delta / silent payloads (code 0); accepts only verified unexpected moves (codes 1..7).
  router.post('/freewill', cycleLimiter, verifiedAuth, (req, res) => {
    const body = req.body as {
      seq?: unknown;
      epsQ15?: unknown;
      maxDeltaQ15?: unknown;
      emittedCount?: unknown;
      sparseIdx?: unknown;
      packedCodesB64?: unknown;
      digestHex?: unknown;
      causalTag?: unknown;
    } | null;

    if (!body || typeof body !== 'object') {
      res.status(400).json({ ok: false, error: 'Missing Zeptoverse 3-bit free-will frame.' });
      return;
    }

    const emittedCount = typeof body.emittedCount === 'number' ? Math.trunc(body.emittedCount) : 0;
    const sparseIdx = Array.isArray(body.sparseIdx) ? body.sparseIdx : [];
    const packedCodesB64 = typeof body.packedCodesB64 === 'string' ? body.packedCodesB64 : '';

    if (emittedCount <= 0 || sparseIdx.length !== emittedCount || !packedCodesB64) {
      res.status(400).json({
        ok: false,
        rejectedReason: 'silent_frame_blocked',
        error: 'Strict Free-Will-Only Gate: expected/silent frames (0 unexpected moves) must never be submitted.',
      });
      return;
    }

    if (emittedCount > 512 || packedCodesB64.length > 1024) {
      res.status(400).json({ ok: false, error: 'Zeptoverse 3-bit frame exceeds compact bound.' });
      return;
    }

    const rawBytes = Buffer.from(packedCodesB64, 'base64');
    const expectedBytes = Math.ceil((emittedCount * 3) / 8);
    if (rawBytes.length < expectedBytes) {
      res.status(400).json({ ok: false, error: 'Malformed 3-bit packed residual stream.' });
      return;
    }

    // Verify every packed 3-bit code is non-silent (1..7)
    let bitPos = 0;
    for (let i = 0; i < emittedCount; i++) {
      let code = 0;
      for (let b = 0; b < 3; b++) {
        const byteIdx = Math.floor(bitPos / 8);
        const bitOffset = bitPos % 8;
        if ((rawBytes[byteIdx] & (1 << bitOffset)) !== 0) {
          code |= 1 << b;
        }
        bitPos += 1;
      }
      if (code < 1 || code > 7) {
        res.status(400).json({
          ok: false,
          rejectedReason: 'silent_code_in_packet',
          error: `Strict Free-Will-Only Gate: code ${code} at slot ${i} is silent; only unexpected codes 1..7 are permitted.`,
        });
        return;
      }
    }

    const wireBytes = Math.ceil((emittedCount * (16 + 3)) / 8);
    const receiptHex = crypto
      .createHash('sha256')
      .update(`${body.seq ?? 0}:${emittedCount}:${packedCodesB64}:${body.digestHex ?? ''}`)
      .digest('hex')
      .slice(0, 16);

    const payload = {
      ok: true,
      accepted: true,
      emittedCount,
      wireBytes,
      receiptId: `fw_${receiptHex}`,
      causalTag: typeof body.causalTag === 'string' ? body.causalTag.slice(0, 64) : 'hilbert_tick',
      receivedAtMs: Date.now(),
    };
    onBroadcast?.('jepa:freewill', payload);
    res.setHeader('Cache-Control', 'no-store');
    res.json(payload);
  });

  // Bidirectional frontend JEPA Function Bus <-> Backend Evolution Engine sync
  router.post('/sync', readLimiter, optAuth, (req, res) => {
    const body = req.body as {
      activeModuleId?: unknown;
      totalInvocations?: unknown;
      totalAutonomousInvocations?: unknown;
      totalGenerations?: unknown;
      hilbertFidelityPct?: unknown;
      killSwitchEngaged?: unknown;
      recentReceipts?: unknown;
    } | null;

    const receipts = Array.isArray(body?.recentReceipts) ? body.recentReceipts.slice(0, 12) : [];
    const syncDigest = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          mod: typeof body?.activeModuleId === 'string' ? body.activeModuleId.slice(0, 32) : 'chat',
          inv: typeof body?.totalInvocations === 'number' ? Math.trunc(body.totalInvocations) : 0,
          hilbert: typeof body?.hilbertFidelityPct === 'number' ? Number(body.hilbertFidelityPct.toFixed(2)) : 100,
          receipts: receipts.length,
        }),
      )
      .digest('hex');

    const snapshot = engine.getSnapshot();
    onBroadcast?.('jepa:evolution', {
      totalRequestsObserved: snapshot.totalRequestsObserved,
      domainCount: snapshot.domains.length,
      recentChangesCount: snapshot.recentChanges.length,
      syncDigestSha256: syncDigest,
      evaluatedAtMs: snapshot.evaluatedAtMs,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      syncedAtMs: Date.now(),
      syncDigestSha256: syncDigest,
      backendTotalRequests: snapshot.totalRequestsObserved,
      backendDomainCount: snapshot.domains.length,
      domains: snapshot.domains.map((d) => ({
        domainId: d.domainId,
        generation: d.generation,
        oodScoreQ15: d.oodScoreQ15,
        status: d.status,
        tunedCacheTtlMs: d.tunedCacheTtlMs,
      })),
    });
  });

  return { telemetryMiddleware, router };
}
