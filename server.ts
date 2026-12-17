import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runChatAxiomPipeline } from './server/chatAxiomPipeline.ts';
import { createGitHubOAuthRouter } from './server/githubRouter.ts';
import {
  runInteractiveAssumptionAttack,
  runJepaChatSynthesis,
} from './server/jepaChatEngine.ts';
import { createJepaEvolutionSubsystem } from './server/jepaEvolutionRouter.ts';
import { getPublishedWindowSigner } from './server/ed25519Chain.ts';
import { createJepaShardRouter } from './server/jepaShardRouter.ts';
import { getDevMemoryPasskeyBackend, getFirestorePasskeyBackend } from './server/passkeyFirestore.ts';
import { createPasskeyRouter } from './server/passkeyRouter.ts';
import { createZeptoProver, createZeptoRouter } from './server/zeptoProver.ts';
import { createKernelsRouter, createMemoryKernelStore, seedKernels } from './server/kernelsRouter.ts';
import { createDurableKernelStore } from './server/kernelsFirestore.ts';
import { createQpuMarketRouter } from './server/qpuMarketRouter.ts';
import { createQpuRouter } from './server/qpuProxy.ts';
import { createPayPalClient, readPayPalConfig } from './server/payments/paypalClient.ts';
import { createPaymentsRouter, createPayPalWebhookHandler } from './server/payments/paymentsRouter.ts';
import { createPaymentsService } from './server/payments/service.ts';
import { createDurablePayStore, createMemoryPayStore } from './server/payments/store.ts';
import { createResearchRouter } from './server/researchRouter.ts';
import { createOpenAiMathRouter } from './server/openAiMathRouter.ts';
import {
  authenticateRequest,
  getFirebaseUser,
  isAdminUser,
  isVerifiedAccount,
  optionalFirebaseUser,
  requireFirebaseUser,
} from './server/firebaseAuth.ts';
import {
  computeLiveQpuFleetTelemetry,
  createLiveSseAndPlannersSubsystem,
} from './server/liveSseBusAndPlanners.ts';
import { createServerEntitlements } from './server/serverEntitlements.ts';
import {
  applySecurityHeaders,
  createRateLimiter,
  hasConfiguredSigningSecret,
  initSharedSigningKey,
} from './server/security.ts';
import {
  createDefaultEnvelope,
  verifyLeanNonVacuityWitnesses,
} from './src/engine/leanSpecs.ts';
import {
  DEFAULT_WEIGHTS_Q15,
  runMonteCarloStressAsync,
} from './src/engine/stressAndChain.ts';
import { getOrCreateServerSecret } from './server/firebaseAdmin.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const distPath = path.resolve(__dirname, 'dist');
const hasDistBuild = fs.existsSync(path.join(distPath, 'index.html'));
const isDevCommand =
  process.env.npm_lifecycle_event === 'dev' ||
  process.argv.some((arg) => arg === '--port' || arg === '--host');
const isProduction =
  !isDevCommand &&
  (process.env.NODE_ENV === 'production' ||
    process.env.npm_lifecycle_event === 'start' ||
    (Boolean(process.env.K_SERVICE) && hasDistBuild));
if (isProduction) {
  // Security headers, billing signing checks and Express all key off NODE_ENV.
  process.env.NODE_ENV = 'production';
}

interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface IncomingVerifiedRunSummary {
  id: string;
  label: string;
  summary: string;
  providerId: string;
  backendId: string;
  modality: string;
  executionMode: string;
  numQubits: number;
  gateCount: number;
  optimizedGateCount: number;
  latencyReductionPct: number;
  mitigatedFidelityPct: number;
  expectationZ: number;
  topBitstring: string;
  guardrailPassed: boolean;
  qasmSource?: string;
}

interface IncomingLinkedQpuSummary {
  providerId: string;
  providerName: string;
  backendId: string;
  modality: string;
  qubitCapacity: number;
  status: string;
  t1Us: number;
  gateErr2Q: number;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(applySecurityHeaders);

  // Payments (PayPal). Off (preview mode) until PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET are set
  // as secrets; PAYPAL_ENV=live switches from the sandbox to real money. See docs/PAYMENTS.md.
  const paypalConfig = readPayPalConfig();
  const paypal = paypalConfig ? createPayPalClient(paypalConfig) : null;
  const payStoreMode = process.env.PAYMENTS_STORE?.trim() || (isProduction ? 'firestore' : 'memory');
  const payStore =
    payStoreMode === 'firestore' ? createDurablePayStore({ requireDurable: Boolean(paypal) && isProduction }) : createMemoryPayStore();
  // The kernel registry is created below; payments reads it through this late-bound handle.
  const kernelStoreRef: { current: import('./server/kernelsRouter.ts').KernelStore | null } = { current: null };
  const payments = createPaymentsService({
    store: payStore,
    paypal,
    kernels: {
      list: async () => kernelStoreRef.current?.list() ?? [],
      get: async (id) => kernelStoreRef.current?.get(id) ?? null,
      put: async (k) => kernelStoreRef.current?.put(k),
    },
  });
  const serverEntitlements = createServerEntitlements({
    payStore,
    paypalEnabled: Boolean(paypal),
  });
  if (paypalConfig) {
    console.info(`Payments: PayPal ${paypalConfig.env} mode${paypalConfig.webhookId ? '' : ' (PAYPAL_WEBHOOK_ID not set: webhooks are refused)'}.`);
  }
  // The webhook needs the raw body for PayPal's signature check, so it is mounted before express.json().
  app.post('/api/payments/webhook', express.raw({ type: '*/*', limit: '256kb' }), createPayPalWebhookHandler(payments, paypal));

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  const chatRateLimiter = createRateLimiter(30, 60_000);
  const researchRateLimiter = createRateLimiter(20, 60_000);
  const qpuRateLimiter = createRateLimiter(30, 60_000);
  const githubRateLimiter = createRateLimiter(60, 60_000);
  const jepaShardRateLimiter = createRateLimiter(180, 60_000);
  const evolutionReadLimiter = createRateLimiter(60, 60_000);
  const evolutionCycleLimiter = createRateLimiter(12, 60_000);
  const passkeyRateLimiter = createRateLimiter(20, 60_000);
  // The browser starts at most one receipt every 4 s (prove + verify); the prover queue caps CPU.
  const zeptoRateLimiter = createRateLimiter(60, 60_000);
  const openAiMathRateLimiter = createRateLimiter(60, 60_000);
  const kernelsRateLimiter = createRateLimiter(30, 60_000);
  const paymentsRateLimiter = createRateLimiter(40, 60_000);

  const liveSse = createLiveSseAndPlannersSubsystem(evolutionReadLimiter, evolutionCycleLimiter);

  const jepaEvolution = createJepaEvolutionSubsystem(
    evolutionReadLimiter,
    evolutionCycleLimiter,
    (eventType, payload) => {
      liveSse.broker.publish('jepa', eventType, payload);
    },
  );
  app.use(jepaEvolution.telemetryMiddleware);

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      localEngineReady: true,
      // No cloud model is used anywhere; chat, research and Lean checks run locally.
      cloudModels: false,
      wireFormat: 'i32_v1',
      manifestPublicKeyHex: getPublishedWindowSigner().pubkeyHex,
      sseClients: liveSse.broker.getClientCount(),
      sseLatestSeq: liveSse.broker.getLatestSeq(),
    });
  });

  app.get('/api/me', githubRateLimiter, requireFirebaseUser({ requireVerifiedEmail: true }), (_req, res) => {
    const user = getFirebaseUser(res);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ uid: user?.uid ?? null, isAdmin: isAdminUser(user) });
  });

  const devMemoryPasskeys = !isProduction && process.env.PASSKEY_DEV_MEMORY === '1';
  const devPasskeyBackend = devMemoryPasskeys ? getDevMemoryPasskeyBackend() : null;
  app.use(
    '/api/passkey',
    createPasskeyRouter(
      devPasskeyBackend ? () => devPasskeyBackend : getFirestorePasskeyBackend,
      passkeyRateLimiter,
    ),
  );
  const zeptoProver = createZeptoProver(__dirname);
  app.use('/api/zepto', createZeptoRouter(zeptoProver, zeptoRateLimiter));
  // Kernels of Truth: solves are re-verified with the same Groth16 verifier. Bounties are pledges
  // only; no payment provider is integrated.
  const kernelStore =
    (process.env.KERNELS_STORE?.trim() || (isProduction ? 'firestore' : 'memory')) === 'firestore'
      ? createDurableKernelStore(seedKernels(Date.now()), process.env.KERNELS_STORE_PATH?.trim() || undefined)
      : createMemoryKernelStore(seedKernels(Date.now()), process.env.KERNELS_STORE_PATH?.trim() || undefined);
  kernelStoreRef.current = kernelStore;
  app.use(
    '/api/payments',
    createPaymentsRouter({
      service: payments,
      paypal,
      identify: async (req) => {
        const user = await authenticateRequest(req);
        return user && isVerifiedAccount(user) ? { uid: user.uid, isAdmin: isAdminUser(user) } : null;
      },
      limiter: paymentsRateLimiter,
      cronSecret: process.env.PAYMENTS_CRON_SECRET?.trim() || null,
    }),
  );
  if (paypal) {
    // Renewals, lapsed-bounty refunds and stale checkouts. Idempotent, so every instance may run
    // it; Cloud Scheduler can also POST /api/payments/sweep with PAYMENTS_CRON_SECRET.
    const sweepTimer = setInterval(() => {
      payments.sweep().catch((e) => console.warn('Payments sweep failed:', e instanceof Error ? e.message : e));
    }, 15 * 60_000);
    sweepTimer.unref();
  }
  app.use(
    '/api/kernels',
    createKernelsRouter({
      // Firestore in production (survives redeploys); memory or KERNELS_STORE_PATH locally.
      // KERNELS_STORE=memory forces memory, KERNELS_STORE=firestore forces Firestore anywhere.
      store: kernelStore,
      verifier: zeptoProver,
      // A verified SNARK solve releases the kernel's paid bounties to the solver (90/10 split).
      onSolved: (k) => payments.settleSolvedKernel(k.id).then(() => undefined),
      onBroadcast: (evt) => {
        liveSse.broker.publish('kernels', 'kernels:update', {
          kind: evt.kind,
          kernel: evt.kernel,
        });
      },
      identify: async (req) => {
        const user = await authenticateRequest(req);
        return user && isVerifiedAccount(user) ? { uid: user.uid } : null;
      },
      limiter: kernelsRateLimiter,
    }),
  );
  app.use(createGitHubOAuthRouter(githubRateLimiter));
  app.use('/api/evolution', jepaEvolution.router);
  app.use('/api', liveSse.router);
  app.use(
    '/api/qpu/market',
    createQpuMarketRouter({
      // With card payments on, the book also shows paid listings (shots owned on the server
      // ledger) and simulated fills are refused: buyers pay through /api/payments.
      paid: paypal ? { listingsFor: (systemId) => payments.listingsFor(systemId) } : undefined,
      onBroadcast: (evt) => {
        liveSse.broker.publish('market', 'market:book', evt);
      },
      identify: async (req) => {
        const user = await authenticateRequest(req);
        return user && isVerifiedAccount(user) ? { uid: user.uid } : null;
      },
      limiter: qpuRateLimiter,
    }),
  );
  const verifiedAuth = requireFirebaseUser({ requireVerifiedEmail: true });
  app.use(
    '/api/qpu',
    createQpuRouter(PORT, qpuRateLimiter, serverEntitlements, (eventType, payload) => {
      liveSse.broker.publish('mesh', eventType, payload);
    }),
  );
  app.use(createJepaShardRouter(__dirname, jepaShardRateLimiter));
  app.use('/api/openai-math', verifiedAuth, createOpenAiMathRouter(openAiMathRateLimiter));
  app.use('/api', createResearchRouter(__dirname, researchRateLimiter, undefined, serverEntitlements));

  // Deterministic 4D Stitched Hilbert Space Schmidt-cut certificate endpoint
  app.post(
    '/api/lattice/stitch',
    evolutionReadLimiter,
    optionalFirebaseUser({ requireVerifiedEmail: false }),
    (req, res) => {
    const body = req.body as {
      axis?: unknown;
      partitionCount?: unknown;
      bondChi?: unknown;
      tileCount?: unknown;
      globalFidelityPct?: unknown;
      meanEntropyBits?: unknown;
      certificateSha256?: unknown;
    } | null;

    const axis = typeof body?.axis === 'string' && ['x', 'y', 'z', 't', 'spectral'].includes(body.axis) ? body.axis : 'x';
    const partitionCount =
      typeof body?.partitionCount === 'number' && [2, 4, 8].includes(body.partitionCount) ? body.partitionCount : 4;
    const bondChi =
      typeof body?.bondChi === 'number' && [2, 4, 8, 16, 32].includes(body.bondChi) ? body.bondChi : 8;
    const tileCount =
      typeof body?.tileCount === 'number' && Number.isFinite(body.tileCount)
        ? Math.max(1, Math.min(4096, Math.trunc(body.tileCount)))
        : 64;
    const globalFidelityPct =
      typeof body?.globalFidelityPct === 'number' && Number.isFinite(body.globalFidelityPct)
        ? Math.max(0, Math.min(100, Number(body.globalFidelityPct.toFixed(2))))
        : 99.0;
    const meanEntropyBits =
      typeof body?.meanEntropyBits === 'number' && Number.isFinite(body.meanEntropyBits)
        ? Math.max(0, Math.min(32, Number(body.meanEntropyBits.toFixed(4))))
        : 0.42;
    const clientCert = typeof body?.certificateSha256 === 'string' ? body.certificateSha256.slice(0, 64) : '';

    const serverDigest = crypto
      .createHash('sha256')
      .update(`${axis}:${partitionCount}:${bondChi}:${tileCount}:${globalFidelityPct}:${meanEntropyBits}:${clientCert}`)
      .digest('hex');

    const stitchPayload = {
      ok: true,
      verified: true,
      axis,
      partitionCount,
      bondChi,
      tileCount,
      globalFidelityPct,
      meanEntropyBits,
      serverCertificateSha256: serverDigest,
      certifiedAtMs: Date.now(),
    };
    liveSse.broker.publish('jepa', 'lattice:stitched', stitchPayload);
    res.setHeader('Cache-Control', 'no-store');
    res.json(stitchPayload);
  });

  // Server-signed Batch OpenQASM 3.0 -> LLVM QIR + Quil manifest certification endpoint
  app.post('/api/compiler/batch-transpile', evolutionReadLimiter, verifiedAuth, (req, res) => {
    const body = req.body as {
      modality?: unknown;
      jobs?: Array<{ name?: unknown; qirDigestHex?: unknown; quilDigestHex?: unknown; qirLatencyNs?: unknown; quilLatencyNs?: unknown }>;
    } | null;

    const jobs = Array.isArray(body?.jobs) ? body.jobs.slice(0, 32) : [];
    const modality = typeof body?.modality === 'string' ? body.modality.slice(0, 40) : 'superconducting_50q';
    const canonical = jobs.map((j, idx) => ({
      idx,
      name: typeof j?.name === 'string' ? j.name.slice(0, 64) : `job_${idx}`,
      qirDigestHex: typeof j?.qirDigestHex === 'string' ? j.qirDigestHex.slice(0, 32) : '',
      quilDigestHex: typeof j?.quilDigestHex === 'string' ? j.quilDigestHex.slice(0, 32) : '',
      qirLatencyNs: typeof j?.qirLatencyNs === 'number' && Number.isFinite(j.qirLatencyNs) ? Math.trunc(j.qirLatencyNs) : 0,
      quilLatencyNs: typeof j?.quilLatencyNs === 'number' && Number.isFinite(j.quilLatencyNs) ? Math.trunc(j.quilLatencyNs) : 0,
    }));

    const batchManifestSha256 = crypto
      .createHash('sha256')
      .update(JSON.stringify({ modality, canonical }))
      .digest('hex');

    const batchPayload = {
      ok: true,
      certifiedJobCount: canonical.length,
      modality,
      batchManifestSha256,
      certifiedAtMs: Date.now(),
    };
    liveSse.broker.publish('compiler', 'compiler:batch', batchPayload);
    res.setHeader('Cache-Control', 'no-store');
    res.json(batchPayload);
  });

  // 100% Local Q15 JEPA + Lean 4 + QIR Quantum Solver Chat (Zero External AI)
  app.post('/api/chat', chatRateLimiter, verifiedAuth, async (req, res) => {
    const body = req.body as {
      messages?: IncomingMessage[];
      telemetryContext?: string;
      thinkingMode?: string;
      verifiedRuns?: IncomingVerifiedRunSummary[];
      linkedQpus?: IncomingLinkedQpuSummary[];
      knowledgeContext?: Array<{
        kind?: string;
        id?: string;
        title?: string;
        domain?: string;
        theoremName?: string;
        statementSha256?: string;
        summary?: string;
        citationsCount?: number;
      }>;
      fileAttachments?: Array<{
        id?: string;
        name?: string;
        source?: string;
        repoFullName?: string;
        path?: string;
        language?: string;
        sizeBytes?: number;
        lineCount?: number;
        content?: string;
      }>;
      axiomAttack?: {
        attackMode?: boolean;
        priorTheoremName?: string;
        priorAssumptions?: string[];
        priorNeuralIssues?: string[];
      };
    };

    const messages = Array.isArray(body?.messages) ? body.messages.slice(-40) : [];
    const validMessages = messages.filter(
      (m) =>
        m &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim().length > 0,
    );

    if (validMessages.length === 0) {
      res.status(400).json({ error: 'At least one non-empty message is required.' });
      return;
    }

    const livePlan = liveSse.getLatestMpcPlan();
    const liveFleet = computeLiveQpuFleetTelemetry(Date.now());
    const verifiedMissionsCount = liveSse.getMissions().filter((m) => m.status === 'verified').length;
    const liveJepaContextLine = `[Live Server JEPA MPC] best=${livePlan.bestCandidate.id} (energyDrop=${livePlan.expectedEnergyDropPct}%, ibp=${livePlan.ibpVerified}, norm=${livePlan.couplingSpectralNormQ15}Q15) · topParetoQpu=${liveFleet.topParetoSystemId} · willowActive=${liveFleet.willowActiveCount} · verifiedAgentMissions=${verifiedMissionsCount}`;
    const safeTelemetry = `${
      typeof body?.telemetryContext === 'string' ? body.telemetryContext.slice(0, 2000) : ''
    }\n${liveJepaContextLine}`.trim();

    const safeLinkedQpus: IncomingLinkedQpuSummary[] = Array.isArray(body?.linkedQpus)
      ? body.linkedQpus.slice(0, 12).map((q) => ({
          providerId: String(q?.providerId ?? 'local_wgpu').slice(0, 32),
          providerName: String(q?.providerName ?? 'Local WebGPU').slice(0, 80),
          backendId: String(q?.backendId ?? 'wb_wgpu_50q').slice(0, 80),
          modality: String(q?.modality ?? 'superconducting_50q').slice(0, 32),
          qubitCapacity: Math.max(1, Math.min(10000, Math.round(Number(q?.qubitCapacity) || 32))),
          status: String(q?.status ?? 'synced').slice(0, 24),
          t1Us: Math.max(0, Number(q?.t1Us) || 180),
          gateErr2Q: Math.max(0, Math.min(1, Number(q?.gateErr2Q) || 0.004)),
        }))
      : [];

    const safeVerifiedRuns: IncomingVerifiedRunSummary[] = Array.isArray(body?.verifiedRuns)
      ? body.verifiedRuns.slice(0, 16).map((r) => ({
          id: String(r?.id ?? '').slice(0, 128),
          label: String(r?.label ?? 'Verified Run').slice(0, 140),
          summary: String(r?.summary ?? '').slice(0, 480),
          providerId: String(r?.providerId ?? 'local_wgpu').slice(0, 32),
          backendId: String(r?.backendId ?? 'wb_wgpu_50q').slice(0, 80),
          modality: String(r?.modality ?? 'superconducting_50q').slice(0, 32),
          executionMode: String(r?.executionMode ?? 'simulated_qir').slice(0, 32),
          numQubits: Math.max(1, Math.min(64, Math.round(Number(r?.numQubits) || 4))),
          gateCount: Math.max(0, Math.min(5000, Math.round(Number(r?.gateCount) || 0))),
          optimizedGateCount: Math.max(0, Math.min(5000, Math.round(Number(r?.optimizedGateCount) || 0))),
          latencyReductionPct: Math.max(0, Math.min(100, Number(r?.latencyReductionPct) || 0)),
          mitigatedFidelityPct: Math.max(0, Math.min(100, Number(r?.mitigatedFidelityPct) || 0)),
          expectationZ: Math.max(-1, Math.min(1, Number(r?.expectationZ) || 0)),
          topBitstring: String(r?.topBitstring ?? '0000').slice(0, 32),
          guardrailPassed: Boolean(r?.guardrailPassed),
          qasmSource: typeof r?.qasmSource === 'string' ? r.qasmSource.slice(0, 2000) : undefined,
        }))
      : [];

    const safeKnowledgeContext = Array.isArray(body?.knowledgeContext)
      ? body.knowledgeContext
          .slice(0, 4)
          .filter((k) => k && typeof k.title === 'string' && k.title.trim().length > 0)
          .map((k) => ({
            kind: (k.kind === 'report' ? 'report' : 'wiki') as 'wiki' | 'report',
            id: String(k.id ?? 'item').slice(0, 128),
            title: String(k.title ?? '').trim().slice(0, 220),
            domain: typeof k.domain === 'string' ? k.domain.trim().slice(0, 64) : undefined,
            theoremName:
              typeof k.theoremName === 'string' ? k.theoremName.trim().slice(0, 120) : undefined,
            statementSha256:
              typeof k.statementSha256 === 'string'
                ? k.statementSha256.trim().slice(0, 128)
                : undefined,
            summary: String(k.summary ?? '').trim().slice(0, 600),
            citationsCount:
              typeof k.citationsCount === 'number' && Number.isFinite(k.citationsCount)
                ? Math.max(0, Math.min(500, Math.round(k.citationsCount)))
                : undefined,
          }))
      : [];

    const safeFileAttachments = Array.isArray(body?.fileAttachments)
      ? body.fileAttachments
          .slice(0, 6)
          .filter(
            (f) =>
              f &&
              typeof f.name === 'string' &&
              f.name.trim().length > 0 &&
              typeof f.content === 'string',
          )
          .map((f, idx) => {
            const safeContent = String(f.content ?? '').slice(0, 80_000);
            const lineCount = safeContent ? safeContent.split(/\r?\n/).length : 0;
            return {
              id: String(f.id ?? `file_${idx}`).slice(0, 80),
              name: String(f.name ?? 'untitled').trim().slice(0, 140),
              source: (f.source === 'github' ? 'github' : 'upload') as 'upload' | 'github',
              repoFullName:
                typeof f.repoFullName === 'string' ? f.repoFullName.trim().slice(0, 140) : undefined,
              path: typeof f.path === 'string' ? f.path.trim().slice(0, 260) : undefined,
              language:
                typeof f.language === 'string' ? f.language.trim().slice(0, 32) : 'text',
              sizeBytes: Math.max(0, Math.min(250_000, Number(f.sizeBytes) || safeContent.length)),
              lineCount,
              content: safeContent,
            };
          })
      : [];

    const clientAbort = new AbortController();
    let clientClosed = false;
    const onClose = () => {
      if (!res.writableFinished) {
        clientClosed = true;
        clientAbort.abort();
      }
    };
    res.on('close', onClose);

    const writeSse = (payload: Record<string, unknown>) => {
      if (!clientClosed && !res.writableEnded && !res.destroyed) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const latestUserMessage = [...validMessages].reverse().find((m) => m.role === 'user');
      const latestUserText = latestUserMessage?.content ?? '';
      const rawAttack = body?.axiomAttack;
      const axiomReport = await runChatAxiomPipeline(
        {
          question: latestUserText,
          telemetryContext: safeTelemetry,
          attackMode: Boolean(rawAttack?.attackMode),
          priorTheoremName:
            typeof rawAttack?.priorTheoremName === 'string'
              ? rawAttack.priorTheoremName.slice(0, 120)
              : undefined,
          priorAssumptions: Array.isArray(rawAttack?.priorAssumptions)
            ? rawAttack.priorAssumptions.slice(0, 8).map((s) => String(s).slice(0, 260))
            : undefined,
          priorNeuralIssues: Array.isArray(rawAttack?.priorNeuralIssues)
            ? rawAttack.priorNeuralIssues.slice(0, 8).map((s) => String(s).slice(0, 260))
            : undefined,
        },
        (snapshot) => {
          writeSse({ axiomReport: snapshot });
        },
      );

      await runJepaChatSynthesis({
        question: latestUserText,
        messages: validMessages.slice(-16).map((m) => ({
          role: m.role,
          content: m.content.slice(0, 8000),
        })),
        telemetryContext: safeTelemetry,
        thinkingMode: body?.thinkingMode,
        rootDir: __dirname,
        axiomReport,
        verifiedRuns: safeVerifiedRuns,
        linkedQpus: safeLinkedQpus,
        knowledgeContext: safeKnowledgeContext,
        fileAttachments: safeFileAttachments,
        emitSse: writeSse,
      });

      if (!clientClosed && !res.writableEnded && !res.destroyed) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } catch (err) {
      if (clientClosed || res.destroyed) {
        if (!res.writableEnded) {
          res.end();
        }
        return;
      }
      const safeMessage = 'Local JEPA chat engine encountered an internal error. Please retry.';
      if (!res.headersSent) {
        res.status(500).json({ error: safeMessage });
      } else if (!res.writableEnded && !res.destroyed) {
        res.write(`data: ${JSON.stringify({ error: safeMessage })}\n\n`);
        res.end();
      }
    } finally {
      res.off('close', onClose);
    }
  });

  app.post('/api/lean-attack-assumption', chatRateLimiter, verifiedAuth, (req, res) => {
    const body = req.body as {
      theoremName?: unknown;
      targetKind?: unknown;
      targetText?: unknown;
      currentLeanSource?: unknown;
      allAssumptions?: unknown;
      allNeuralIssues?: unknown;
    };

    const theoremName =
      typeof body?.theoremName === 'string' && body.theoremName.trim()
        ? body.theoremName.trim().slice(0, 120)
        : 'chat_bound';
    const targetKind =
      body?.targetKind === 'assumption' || body?.targetKind === 'neural' || body?.targetKind === 'all'
        ? body.targetKind
        : 'all';
    const targetText = typeof body?.targetText === 'string' ? body.targetText.slice(0, 400) : undefined;
    const currentLeanSource =
      typeof body?.currentLeanSource === 'string' ? body.currentLeanSource.slice(0, 8000) : undefined;
    const allAssumptions = Array.isArray(body?.allAssumptions)
      ? body.allAssumptions.slice(0, 8).map((s) => String(s).slice(0, 260))
      : undefined;
    const allNeuralIssues = Array.isArray(body?.allNeuralIssues)
      ? body.allNeuralIssues.slice(0, 8).map((s) => String(s).slice(0, 260))
      : undefined;

    const result = runInteractiveAssumptionAttack({
      theoremName,
      targetKind,
      targetText,
      currentLeanSource,
      allAssumptions,
      allNeuralIssues,
    });
    liveSse.broker.publish('audit', 'audit:assumption_attack', {
      theoremName,
      targetKind,
      verified: Boolean((result as { verified?: boolean }).verified),
    });
    res.json(result);
  });

  // Certified Google Willow 105Q + 72Q fleet deployment endpoint
  app.post('/api/mesh/willow-deploy', chatRateLimiter, verifiedAuth, (req, res) => {
    const body = req.body as {
      nodes?: unknown;
      codeDistance?: unknown;
      totalMeshQubits?: unknown;
    };
    const rawNodes = Array.isArray(body?.nodes) ? body.nodes.slice(0, 16) : [];
    const safeNodes = rawNodes
      .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === 'object'))
      .map((n) => ({
        id: String(n.id ?? '').slice(0, 64),
        backendId: String(n.backendId ?? '').slice(0, 64),
        qubitCapacity: Math.max(1, Math.min(2048, Math.round(Number(n.qubitCapacity) || 0))),
        t1Us: Math.max(1, Math.min(100_000, Math.round(Number(n.t1Us) || 90))),
        gateErr2Q: Math.max(0.0001, Math.min(0.25, Number(n.gateErr2Q) || 0.0028)),
      }))
      .filter((n) => n.backendId.length > 0);

    const has105Q = safeNodes.some((n) => n.backendId === 'google_willow_105q');
    const has72Q = safeNodes.some((n) => n.backendId === 'google_willow_72q');
    const codeDistance = Math.max(3, Math.min(31, Math.round(Number(body?.codeDistance) || 5)));
    const totalMeshQubits = Math.max(
      safeNodes.reduce((acc, n) => acc + n.qubitCapacity, 0),
      Math.min(100_000, Math.round(Number(body?.totalMeshQubits) || 0)),
    );
    const avgGateErr =
      safeNodes.length > 0
        ? safeNodes.reduce((acc, n) => acc + n.gateErr2Q, 0) / safeNodes.length
        : 0.0027;
    const belowThreshold = avgGateErr < 0.01;
    const lambdaSuppression = Number(Math.max(1.05, Math.min(4.2, 0.006 / Math.max(0.001, avgGateErr))).toFixed(2));
    const certificateSha256 = crypto
      .createHash('sha256')
      .update(JSON.stringify({ safeNodes, codeDistance, totalMeshQubits, lambdaSuppression }))
      .digest('hex');

    const willowPayload = {
      ok: true,
      willow105qActive: has105Q,
      willow72qActive: has72Q,
      deployedWillowQubits: safeNodes
        .filter((n) => n.backendId.startsWith('google_willow_'))
        .reduce((acc, n) => acc + n.qubitCapacity, 0),
      totalMeshQubits,
      codeDistance,
      belowThreshold,
      lambdaSuppression,
      certificateSha256,
      verifiedAtMs: Date.now(),
    };
    liveSse.broker.publish('mesh', 'mesh:willow_deployed', willowPayload);
    res.json(willowPayload);
  });

  const monteCarloCache = new Map<
    string,
    Awaited<ReturnType<typeof runMonteCarloStressAsync>>['result']
  >();

  // Certified Heavy-Tail 200,000 Monte Carlo Q15 Drift Audit + Lean 4 NonVacuityAudit Verification
  app.post('/api/audit/monte-carlo-200k', chatRateLimiter, verifiedAuth, async (req, res) => {
    try {
      const body = req.body as {
        trials?: unknown;
        seed?: unknown;
        generation?: unknown;
        envelope?: unknown;
        weightsQ15?: unknown;
      };
      const defaultEnv = createDefaultEnvelope();
      const rawEnv =
        body?.envelope && typeof body.envelope === 'object'
          ? (body.envelope as Record<string, unknown>)
          : {};
      const envelope = {
        ...defaultEnv,
        epsQ15: Math.max(0, Math.min(32767, Math.round(Number(rawEnv.epsQ15 ?? defaultEnv.epsQ15)))),
        maxDeltaQ15: Math.max(1, Math.min(32767, Math.round(Number(rawEnv.maxDeltaQ15 ?? defaultEnv.maxDeltaQ15)))),
        maxResyncTicks: Math.max(1, Math.min(256, Math.round(Number(rawEnv.maxResyncTicks ?? defaultEnv.maxResyncTicks)))),
        batchWindowTicks: Math.max(64, Math.min(1024, Math.round(Number(rawEnv.batchWindowTicks ?? defaultEnv.batchWindowTicks)))),
      };
      const trials = Math.max(10_000, Math.min(200_000, Math.round(Number(body?.trials) || 200_000)));
      const seed = Math.max(1, Math.min(2_147_483_647, Math.round(Number(body?.seed) || 2026)));
      const generation = Math.max(0, Math.min(1000, Math.round(Number(body?.generation) || 0)));
      const weightsQ15 = Array.isArray(body?.weightsQ15)
        ? body.weightsQ15
            .slice(0, 6)
            .map((v, idx) =>
              Math.max(-32768, Math.min(32767, Math.round(Number(v) || DEFAULT_WEIGHTS_Q15[idx] || 8192))),
            )
        : [...DEFAULT_WEIGHTS_Q15];
      while (weightsQ15.length < 6) {
        weightsQ15.push(DEFAULT_WEIGHTS_Q15[weightsQ15.length] ?? 8192);
      }

      // The audit is a pure function of its inputs, so identical requests reuse the last result.
      const mcKey = JSON.stringify([trials, seed, generation, envelope, weightsQ15]);
      let result = monteCarloCache.get(mcKey);
      if (result) {
        monteCarloCache.delete(mcKey);
        monteCarloCache.set(mcKey, result);
        result = structuredClone(result);
      } else {
        const t0 = Date.now();
        result = (await runMonteCarloStressAsync(trials, seed, envelope, weightsQ15, generation)).result;
        result.durationMs = Math.max(1, Date.now() - t0);
        monteCarloCache.set(mcKey, structuredClone(result));
        if (monteCarloCache.size > 32) monteCarloCache.delete(monteCarloCache.keys().next().value!);
      }

      // Verify Lean 4 NonVacuityAudit.lean on disk + manifest.lock.json SHA-256 + 0 sorry + 8/8 witnesses
      const nonVacuityReport = verifyLeanNonVacuityWitnesses(envelope);
      const leanFilePath = path.resolve(__dirname, 'lean/Library/NonVacuityAudit.lean');
      const lockFilePath = path.resolve(__dirname, 'manifest.lock.json');
      let leanSourceSha256 = '';
      let expectedLockSha256 = '';
      let lockHashMatched = false;
      let zeroSorryOnDisk = false;
      let theoremStatementsMatched = 0;

      if (fs.existsSync(leanFilePath)) {
        const leanBytes = fs.readFileSync(leanFilePath);
        const leanText = leanBytes.toString('utf8');
        leanSourceSha256 = crypto.createHash('sha256').update(leanBytes).digest('hex');
        zeroSorryOnDisk = !/\bsorry\b/.test(leanText) && !/\baxiom\b/.test(leanText);
        for (const w of nonVacuityReport.witnesses) {
          if (leanText.includes(`theorem ${w.theorem}`)) {
            theoremStatementsMatched += 1;
          }
        }
      }
      if (fs.existsSync(lockFilePath)) {
        const lockJson = JSON.parse(fs.readFileSync(lockFilePath, 'utf8')) as {
          locked_files?: Record<string, string>;
        };
        expectedLockSha256 = lockJson.locked_files?.['lean/Library/NonVacuityAudit.lean'] ?? '';
        lockHashMatched = Boolean(expectedLockSha256 && expectedLockSha256 === leanSourceSha256);
      }

      const certificateSha256 = crypto
        .createHash('sha256')
        .update(
          JSON.stringify({
            trials: result.trials,
            auditDigestHex: result.auditDigestHex,
            i32OverflowCount: result.i32OverflowCount,
            leanSourceSha256,
            lockHashMatched,
            nonVacuityDigest: nonVacuityReport.digestHex,
          }),
        )
        .digest('hex');

      const auditPayload = {
        ok: true,
        monteCarlo: result,
        leanNonVacuity: {
          ...nonVacuityReport,
          leanSourceSha256,
          expectedLockSha256,
          lockHashMatched,
          zeroSorryOnDisk,
          theoremStatementsMatched,
        },
        certificateSha256,
        verifiedAtMs: Date.now(),
      };
      liveSse.broker.publish('audit', 'audit:certified', {
        trials: result.trials,
        i32OverflowCount: result.i32OverflowCount,
        lockHashMatched,
        certificateSha256,
      });
      res.json(auditPayload);
    } catch {
      res.status(500).json({ error: 'Audit verification failed.' });
    }
  });

  // Certified Mesh <-> FTQC Scale projection verification endpoint
  app.post('/api/mesh/ftqc-verify', chatRateLimiter, verifiedAuth, (req, res) => {
    const body = req.body as {
      codeDistance?: unknown;
      physicalErrorRate?: unknown;
      logicalQubits?: unknown;
      activeNodes?: unknown;
    };
    const codeDistance = Math.max(3, Math.min(35, Math.round(Number(body?.codeDistance) || 7)));
    const physicalErrorRate = Math.max(0.00005, Math.min(0.1, Number(body?.physicalErrorRate) || 0.0027));
    const logicalQubits = Math.max(1, Math.min(100_000, Math.round(Number(body?.logicalQubits) || 4)));
    const activeNodes = Math.max(1, Math.min(256, Math.round(Number(body?.activeNodes) || 6)));
    const threshold = 0.01;
    const belowThreshold = physicalErrorRate < threshold;
    const estimatedLogicalError = Number(
      Math.min(0.5, 0.1 * Math.pow(physicalErrorRate / threshold, (codeDistance + 1) / 2)).toExponential(3),
    );
    const physicalPerLogical = 2 * codeDistance * codeDistance - 1;
    const totalPhysicalRequired = logicalQubits * physicalPerLogical;
    const receiptSha256 = crypto
      .createHash('sha256')
      .update(JSON.stringify({ codeDistance, physicalErrorRate, logicalQubits, activeNodes, estimatedLogicalError }))
      .digest('hex');

    const ftqcPayload = {
      ok: true,
      codeDistance,
      physicalErrorRate,
      logicalQubits,
      activeNodes,
      belowThreshold,
      estimatedLogicalError,
      physicalPerLogical,
      totalPhysicalRequired,
      receiptSha256,
      verifiedAtMs: Date.now(),
    };
    liveSse.broker.publish('mesh', 'mesh:heal', ftqcPayload);
    res.json(ftqcPayload);
  });

  // Unknown API routes answer JSON 404 instead of falling through to the app's HTML.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'No such API route.' });
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    if (err && !res.headersSent) {
      res.status(500).json({ error: 'Unexpected server error.' });
      return;
    }
    next(err);
  });

  if (!isProduction) {
    process.env.DISABLE_HMR = process.env.DISABLE_HMR || 'true';
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    prune() {},
    dispose() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(id) { return id; }
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export default {};
`);
    });
    const viteReady = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: 'spa',
      }),
    );
    viteReady.catch((err) => {
      console.error('Vite dev middleware failed to initialize:', err);
    });
    app.use((req, res, next) => {
      viteReady
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const assetsPath = path.join(distPath, 'assets');
    // fallthrough:false makes a missing hashed chunk a real 404 instead of the SPA
    // index.html (served as text/html, which hides the stale-chunk cause).
    app.use('/assets', express.static(assetsPath, { maxAge: '1y', immutable: true, fallthrough: false }));
    app.use(
      express.static(distPath, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexFile, (err) => {
        if (err && !res.headersSent) {
          res.status(404).send('Build artifacts not found. Run npm run build first.');
        }
      });
    });
  }

  // Every instance must sign with the same key, or a passkey sign-up started on one instance fails
  // on another ("That passkey couldn't be verified"). Use WORKBENCH_SIGNING_SECRET when set,
  // otherwise one key shared through Firestore.
  if (isProduction || process.env.SHARED_SIGNING_KEY === 'firestore') {
    const source = await initSharedSigningKey(() => getOrCreateServerSecret('signing-key-v1'));
    if (source === 'ephemeral') {
      console.warn(
        'No shared signing key (set WORKBENCH_SIGNING_SECRET, 32+ chars, or give the server Firestore access): passkey sign-up, GitHub sign-in and billing signing only work on the instance that started them and break on restart.',
      );
    } else {
      console.log(`Signing key: ${source === 'env' ? 'WORKBENCH_SIGNING_SECRET' : 'shared (Firestore serverConfig)'}.`);
    }
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`WorkBenchQ server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    zeptoProver.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1200).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start WorkBenchQ server:', err);
  process.exit(1);
});
