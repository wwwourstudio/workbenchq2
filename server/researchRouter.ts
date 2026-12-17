import express from 'express';
import fs from 'fs';
import path from 'path';
import {
  answerJepaResearchFollowup,
  createJepaResearchSession,
  getJepaResearchSession,
  issueResearchContextToken,
  restoreResearchSessionFromToken,
} from './jepaResearchEngine.ts';
import { compileAndAutoRepairLean, detectLakeBinary } from './leanCompilerRepair.ts';
import { searchLocalKnowledgeBm25 } from './localKnowledgeIndex.ts';
import { searchOpenSources, type OpenSourceHit } from './webSources.ts';
import {
  getFirebaseUser,
  requireFirebaseUser,
} from './firebaseAuth.ts';
import { hasConfiguredSigningSecret, signSandboxPayload } from './security.ts';
import {
  createServerEntitlements,
  EntitlementConflictError,
  type ServerEntitlementsService,
} from './serverEntitlements.ts';

const ALLOWED_RESEARCH_AGENTS = new Set([
  'deep-research-preview-04-2026',
  'deep-research-max-preview-04-2026',
  'local-jepa-research-v2',
]);

const TIER_TOKEN_GRANTS: Record<'free' | 'pro' | 'lab', number> = {
  free: 25_000,
  pro: 250_000,
  lab: 2_000_000,
};

const PAYG_PACK_TOKENS: Record<string, number> = {
  pack_50k: 50_000,
  pack_250k: 250_000,
  pack_1m: 1_000_000,
};

const verifiedAuth = requireFirebaseUser({ requireVerifiedEmail: true });

export function createResearchRouter(
  rootDir: string,
  researchRateLimiter: express.RequestHandler,
  openSourceSearch: (query: string) => Promise<OpenSourceHit[]> = (q) => searchOpenSources(q),
  entitlements: ServerEntitlementsService = createServerEntitlements(),
): express.Router {
  const router = express.Router();

  router.post('/research', researchRateLimiter, verifiedAuth, async (req, res) => {
    const ownerKey = getFirebaseUser(res)!.uid;

    const body = req.body as {
      prompt?: unknown;
      agent?: unknown;
      collaborativePlanning?: unknown;
      previousInteractionId?: unknown;
      previousContextToken?: unknown;
      toolScope?: unknown;
    };

    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 8000) {
      res.status(400).json({
        error: 'Research question must be between 1 and 8,000 characters.',
      });
      return;
    }

    const requestedAgent =
      typeof body?.agent === 'string' && ALLOWED_RESEARCH_AGENTS.has(body.agent)
        ? body.agent
        : 'deep-research-preview-04-2026';

    const collaborativePlanning = Boolean(body?.collaborativePlanning);
    const previousInteractionId =
      typeof body?.previousInteractionId === 'string' &&
      /^[a-zA-Z0-9_.\-]{4,200}$/.test(body.previousInteractionId.trim())
        ? body.previousInteractionId.trim()
        : undefined;

    const toolScope =
      body?.toolScope === 'web_only' || body?.toolScope === 'code_only'
        ? body.toolScope
        : 'all';

    if (previousInteractionId) {
      // Another instance, or a restart, may have served the earlier step: the signed context token
      // puts the session back here.
      if (!getJepaResearchSession(previousInteractionId)) {
        restoreResearchSessionFromToken(body?.previousContextToken, ownerKey);
      }
      const candidatePrior = getJepaResearchSession(previousInteractionId);
      if (!candidatePrior || candidatePrior.sessionOwnerKey !== ownerKey) {
        res.status(404).json({ error: 'Prior JEPA research session not found.' });
        return;
      }
    }

    // Open sources (Wikipedia, arXiv) for full reports, unless the run is code-only.
    const openSources =
      !collaborativePlanning && toolScope !== 'code_only' && process.env.RESEARCH_OPEN_SOURCES !== 'off'
        ? await openSourceSearch(prompt).catch(() => [] as OpenSourceHit[])
        : [];

    const session = createJepaResearchSession({
      prompt,
      agent: requestedAgent,
      collaborativePlanning,
      previousInteractionId,
      toolScope,
      sessionOwnerKey: ownerKey,
      rootDir,
      openSources,
    });

    res.json({
      interactionId: session.interactionId,
      contextToken: issueResearchContextToken(session),
      status: session.status,
      agent: session.agent,
      collaborativePlanning: session.collaborativePlanning,
      reportMarkdown: session.reportMarkdown,
      thoughts: session.thoughts,
      searchSteps: session.searchSteps,
      visitedUrls: session.visitedUrls,
      citations: session.citations,
      codeSteps: session.codeSteps,
      images: session.images,
    });
  });

  router.get('/research/:id', researchRateLimiter, verifiedAuth, (req, res) => {
    const ownerKey = getFirebaseUser(res)!.uid;

    const interactionId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!/^[a-zA-Z0-9_.\-]{4,200}$/.test(interactionId)) {
      res.status(400).json({ error: 'Invalid research interaction ID.' });
      return;
    }

    const session = getJepaResearchSession(interactionId);
    const sessionOwner = (session as { sessionOwnerKey?: string } | null)?.sessionOwnerKey;
    if (!session || !sessionOwner || sessionOwner !== ownerKey) {
      res.status(404).json({ error: 'JEPA research session not found.' });
      return;
    }

    res.json({
      interactionId: session.interactionId,
      status: session.status,
      agent: session.agent,
      collaborativePlanning: session.collaborativePlanning,
      reportMarkdown: session.reportMarkdown,
      thoughts: session.thoughts,
      searchSteps: session.searchSteps,
      visitedUrls: session.visitedUrls,
      citations: session.citations,
      codeSteps: session.codeSteps,
      images: session.images,
    });
  });

  router.post('/research/followup', researchRateLimiter, verifiedAuth, (req, res) => {
    const ownerKey = getFirebaseUser(res)!.uid;

    const body = req.body as {
      question?: unknown;
      previousInteractionId?: unknown;
    };

    const question = typeof body?.question === 'string' ? body.question.trim() : '';
    const previousInteractionId =
      typeof body?.previousInteractionId === 'string'
        ? body.previousInteractionId.trim()
        : '';

    if (!question || question.length > 4000) {
      res.status(400).json({
        error: 'Follow-up question must be between 1 and 4,000 characters.',
      });
      return;
    }
    if (!/^[a-zA-Z0-9_.\-]{4,200}$/.test(previousInteractionId)) {
      res.status(400).json({ error: 'Valid previousInteractionId is required.' });
      return;
    }

    if (!getJepaResearchSession(previousInteractionId)) {
      restoreResearchSessionFromToken((req.body as { contextToken?: unknown } | null)?.contextToken, ownerKey);
    }
    const reply = answerJepaResearchFollowup({
      previousInteractionId,
      question,
      sessionOwnerKey: ownerKey,
      rootDir,
    });
    if (!reply) {
      res.status(404).json({ error: 'JEPA research session not found.' });
      return;
    }
    res.json(reply);
  });

  // 100% Local BM25 + Lean AST Wiki Research Endpoint (zero external APIs)
  router.post('/wiki-research', researchRateLimiter, verifiedAuth, (req, res) => {
    const body = req.body as { topic?: unknown; theoremContext?: unknown };
    const topic = typeof body?.topic === 'string' ? body.topic.trim().slice(0, 600) : '';
    const theoremContext =
      typeof body?.theoremContext === 'string' ? body.theoremContext.trim().slice(0, 2000) : '';
    if (!topic) {
      res.status(400).json({ error: 'Wiki research topic is required.' });
      return;
    }

    const hits = searchLocalKnowledgeBm25(rootDir, `${topic} ${theoremContext}`, [], 4);
    let leanDiagnosticsSummary = 'No theorem source attached.';
    if (theoremContext) {
      const check = compileAndAutoRepairLean({
        leanSource: theoremContext,
        witnessSource: '',
        maxIterations: 2,
      });
      leanDiagnosticsSummary = check.verified
        ? `Theorem \`${check.theoremName}\` verified under ${check.compilerMode} (axioms: ${check.axioms.join(', ')}, SHA ${check.statementSha256.slice(0, 12)}).`
        : `Lean AST check flagged ${check.diagnostics.length} diagnostic(s): ${check.diagnostics[0] ?? 'unverified'}.`;
    }

    const bullets = hits.map(
      (h, idx) =>
        `${idx + 1}. **${h.doc.title}** (BM25 score ${h.score}${h.doc.sha256 ? ` · SHA ${h.doc.sha256.slice(0, 10)}` : ''}): ${h.excerpt}`,
    );

    const summary = [
      `### Local Lean + JEPA Wiki Research Brief: ${topic}`,
      ...bullets,
      `- **Theorem Verification Status:** ${leanDiagnosticsSummary}`,
    ].join('\n');

    res.json({
      source: 'local_wiki_research',
      summary,
      hits: hits.map((h) => ({
        id: h.doc.id,
        title: h.doc.title,
        score: h.score,
        matchedTerms: h.matchedTerms,
        sha256: h.doc.sha256 ?? null,
        url: h.doc.url,
      })),
    });
  });

  router.get('/lean-graph', researchRateLimiter, verifiedAuth, (_req, res) => {
    try {
      const graphPath = path.resolve(rootDir, 'artifacts', 'lean_graph.json');
      if (!fs.existsSync(graphPath)) {
        res.status(404).json({ error: 'Lean theorem graph artifact not found.' });
        return;
      }
      const raw = fs.readFileSync(graphPath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      res.setHeader('Cache-Control', 'no-cache');
      res.json({
        ...parsed,
        lake_available: detectLakeBinary(),
      });
    } catch {
      res.status(500).json({ error: 'Failed to load Lean theorem graph.' });
    }
  });

  router.post('/lean-compile-repair', researchRateLimiter, verifiedAuth, (req, res) => {
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    const leanSource = typeof body.leanSource === 'string' ? body.leanSource : '';
    const witnessSource = typeof body.witnessSource === 'string' ? body.witnessSource : '';
    const theoremName = typeof body.theoremName === 'string' ? body.theoremName.slice(0, 96) : undefined;
    const domain = typeof body.domain === 'string' ? body.domain.slice(0, 64) : undefined;
    const maxIterations =
      typeof body.maxIterations === 'number' && Number.isFinite(body.maxIterations)
        ? Math.min(5, Math.max(1, Math.round(body.maxIterations)))
        : 5;

    if (!leanSource.trim() || leanSource.length > 24_000) {
      res.status(400).json({ error: 'leanSource must be a non-empty string under 24,000 characters.' });
      return;
    }
    if (witnessSource.length > 12_000) {
      res.status(400).json({ error: 'witnessSource must be under 12,000 characters.' });
      return;
    }

    const result = compileAndAutoRepairLean({
      theoremName,
      leanSource,
      witnessSource,
      maxIterations,
      domain,
    });

    res.json(result);
  });

  router.post('/billing/sandbox-entitlement', researchRateLimiter, verifiedAuth, async (req, res) => {
    if (!hasConfiguredSigningSecret() && process.env.NODE_ENV === 'production') {
      res.status(503).json({ error: 'Billing signing is not configured on this server.' });
      return;
    }
    if (entitlements.paypalEnabled) {
      res.status(409).json({
        error: 'Live PayPal billing is active. Complete checkout through PayPal to change your plan or buy tokens.',
      });
      return;
    }
    const body = req.body as {
      action?: unknown;
      tier?: unknown;
      billingCycle?: unknown;
      packId?: unknown;
    };

    const action = typeof body?.action === 'string' ? body.action.trim() : '';
    const uid = getFirebaseUser(res)!.uid;
    const issuedAtMs = Date.now();

    try {
      if (action === 'select_plan') {
        const tier = body?.tier === 'pro' || body?.tier === 'lab' ? body.tier : 'free';
        const billingCycle = body?.billingCycle === 'annual' ? 'annual' : 'monthly';
        const updated = await entitlements.applySandboxPlan(uid, tier, billingCycle);
        const entitlement = {
          uid,
          tier: updated.tier,
          billingCycle: updated.billingCycle,
          subscriptionStatus: updated.subscriptionStatus,
          tokenBalance: updated.tokenBalance ?? TIER_TOKEN_GRANTS[updated.tier],
          paygTokenBalance: updated.paygTokenBalance,
          trialEndsAtMs: updated.trialEndsAtMs,
          issuedAtMs,
        };
        res.json({
          ok: true,
          mode: 'sandbox_preview',
          entitlement,
          signature: signSandboxPayload(entitlement),
        });
        return;
      }

      if (action === 'buy_payg') {
        const packId = typeof body?.packId === 'string' ? body.packId.trim() : '';
        const addedTokens = PAYG_PACK_TOKENS[packId];
        if (!addedTokens) {
          res.status(400).json({ error: 'Unknown PAYG token pack identifier.' });
          return;
        }
        const updated = await entitlements.applySandboxPaygPack(uid, addedTokens);
        const entitlement = {
          uid,
          packId,
          addedTokens,
          paygTokenBalance: updated.paygTokenBalance,
          issuedAtMs,
        };
        res.json({
          ok: true,
          mode: 'sandbox_preview',
          entitlement,
          signature: signSandboxPayload(entitlement),
        });
        return;
      }

      if (action === 'cancel') {
        const updated = await entitlements.applySandboxCancel(uid);
        const entitlement = {
          uid,
          tier: updated.tier,
          billingCycle: updated.billingCycle,
          subscriptionStatus: updated.subscriptionStatus,
          tokenBalance: updated.tokenBalance,
          issuedAtMs,
        };
        res.json({
          ok: true,
          mode: 'sandbox_preview',
          entitlement,
          signature: signSandboxPayload(entitlement),
        });
        return;
      }

      res.status(400).json({ error: 'Unsupported billing sandbox action.' });
    } catch (err) {
      if (err instanceof EntitlementConflictError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unable to update billing entitlement.' });
    }
  });

  return router;
}
