import 'dotenv/config';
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
  requireFirebaseUser,
} from './server/firebaseAuth.ts';
import { createServerEntitlements } from './server/serverEntitlements.ts';
import {
  applySecurityHeaders,
  createRateLimiter,
  hasConfiguredSigningSecret,
} from './server/security.ts';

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
    hasDistBuild);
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

  const jepaEvolution = createJepaEvolutionSubsystem(evolutionReadLimiter, evolutionCycleLimiter);
  app.use(jepaEvolution.telemetryMiddleware);

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      localEngineReady: true,
      // No cloud model is used anywhere; chat, research and Lean checks run locally.
      cloudModels: false,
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
      identify: async (req) => {
        const user = await authenticateRequest(req);
        return user && isVerifiedAccount(user) ? { uid: user.uid } : null;
      },
      limiter: kernelsRateLimiter,
    }),
  );
  app.use(createGitHubOAuthRouter(githubRateLimiter));
  app.use('/api/evolution', jepaEvolution.router);
  app.use(
    '/api/qpu/market',
    createQpuMarketRouter({
      // With card payments on, the book also shows paid listings (shots owned on the server
      // ledger) and simulated fills are refused: buyers pay through /api/payments.
      paid: paypal ? { listingsFor: (systemId) => payments.listingsFor(systemId) } : undefined,
      identify: async (req) => {
        const user = await authenticateRequest(req);
        return user && isVerifiedAccount(user) ? { uid: user.uid } : null;
      },
      limiter: qpuRateLimiter,
    }),
  );
  app.use('/api/qpu', createQpuRouter(PORT, qpuRateLimiter, serverEntitlements));
  app.use(createJepaShardRouter(__dirname, jepaShardRateLimiter));
  app.use('/api/openai-math', requireFirebaseUser({ requireVerifiedEmail: true }), createOpenAiMathRouter(openAiMathRateLimiter));
  app.use('/api', createResearchRouter(__dirname, researchRateLimiter, undefined, serverEntitlements));

  // 100% Local Q15 JEPA + Lean 4 + QIR Quantum Solver Chat (Zero External AI)
  app.post('/api/chat', chatRateLimiter, requireFirebaseUser({ requireVerifiedEmail: true }), async (req, res) => {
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

    const safeTelemetry =
      typeof body?.telemetryContext === 'string' ? body.telemetryContext.slice(0, 2400) : '';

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

  app.post('/api/lean-attack-assumption', chatRateLimiter, requireFirebaseUser({ requireVerifiedEmail: true }), (req, res) => {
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
    res.json(result);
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

  if (isProduction && !hasConfiguredSigningSecret()) {
    console.warn(
      'WORKBENCH_SIGNING_SECRET is not set (32+ chars). Sandbox billing signing is disabled.',
    );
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
