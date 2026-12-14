import crypto from 'crypto';
import express from 'express';
import { PAYG_TOKEN_PACKS, TIER_DEFINITIONS } from '../src/config/tiers.ts';
import {
  QPU_API_PAYOUT_PCT,
  QPU_SYSTEM_BY_ID,
  WORKBENCHQ_PLATFORM_FEE_PCT,
  computeCustomBundlePricing,
  computeRevenueSplitForSystems,
  solveJepaProblemToMesh,
} from '../src/engine/qpuCatalogAndPricing.ts';
import { runQuantumCircuitSolver } from '../src/engine/quantumSolver.ts';
import type {
  JepaRefinementMode,
  ModalityKind,
  QpuProviderId,
  SubscriptionTier,
  TokenPurchaseSettlementReceipt,
} from '../src/types/workbench.ts';
import { authenticateRequest, isVerifiedAccount, requireFirebaseUser } from './firebaseAuth.ts';
import { getSessionScope } from './security.ts';

export interface QpuProviderAllowlistEntry {
  label: string;
  probeUrl: string;
  submitUrl?: string;
  defaultBackend: string;
  modality: ModalityKind;
  authScheme?: 'bearer' | 'apiKey';
  envKey?:
    | 'GOOGLE_QUANTUM_API_KEY'
    | 'IBM_QUANTUM_API_TOKEN'
    | 'QUANTINUUM_API_KEY'
    | 'IONQ_API_KEY'
    | 'RIGETTI_QCS_TOKEN'
    | 'IQM_RESONANCE_TOKEN'
    | 'PASQAL_API_TOKEN'
    | 'XANADU_API_KEY'
    | 'DWAVE_API_TOKEN'
    | 'AWS_BRAKET_API_TOKEN';
}

export function buildQpuProviderAllowlist(port: number): Record<QpuProviderId, QpuProviderAllowlistEntry> {
  return {
    google_quantum: {
      label: 'Google Quantum AI (Willow)',
      probeUrl: 'https://quantumai.google/',
      defaultBackend: 'google_willow_105q',
      modality: 'superconducting_50q',
      authScheme: 'bearer',
      envKey: 'GOOGLE_QUANTUM_API_KEY',
    },
    ibm: {
      label: 'IBM Quantum Runtime',
      probeUrl: 'https://quantum.ibm.com/',
      submitUrl: 'https://api.quantum-computing.ibm.com/runtime/jobs',
      defaultBackend: 'ibm_torino',
      modality: 'superconducting_50q',
      authScheme: 'bearer',
      envKey: 'IBM_QUANTUM_API_TOKEN',
    },
    quantinuum: {
      label: 'Quantinuum System Model H2',
      probeUrl: 'https://www.quantinuum.com/',
      defaultBackend: 'quantinuum_h2_1',
      modality: 'trapped_ion_32q',
      authScheme: 'bearer',
      envKey: 'QUANTINUUM_API_KEY',
    },
    ionq: {
      label: 'IonQ Cloud API',
      probeUrl: 'https://api.ionq.co/',
      submitUrl: 'https://api.ionq.co/v0.3/jobs',
      defaultBackend: 'ionq.qpu.forte-1',
      modality: 'trapped_ion_32q',
      authScheme: 'apiKey',
      envKey: 'IONQ_API_KEY',
    },
    quera: {
      label: 'QuEra Computing',
      probeUrl: 'https://www.quera.com/',
      defaultBackend: 'quera.aquila',
      modality: 'neutral_atom_64q',
    },
    rigetti: {
      label: 'Rigetti QCS',
      probeUrl: 'https://qcs.rigetti.com/',
      defaultBackend: 'ankaa-3',
      modality: 'superconducting_50q',
      authScheme: 'bearer',
      envKey: 'RIGETTI_QCS_TOKEN',
    },
    iqm: {
      label: 'IQM Resonance',
      probeUrl: 'https://resonance.meetiqm.com/',
      defaultBackend: 'iqm_emerald_54q',
      modality: 'superconducting_50q',
      authScheme: 'bearer',
      envKey: 'IQM_RESONANCE_TOKEN',
    },
    pasqal: {
      label: 'Pasqal Cloud',
      probeUrl: 'https://www.pasqal.com/',
      defaultBackend: 'pasqal_fresnel_100q',
      modality: 'neutral_atom_64q',
      authScheme: 'bearer',
      envKey: 'PASQAL_API_TOKEN',
    },
    xanadu: {
      label: 'Xanadu Cloud',
      probeUrl: 'https://www.xanadu.ai/',
      defaultBackend: 'xanadu_borealis_216q',
      modality: 'neutral_atom_64q',
      authScheme: 'apiKey',
      envKey: 'XANADU_API_KEY',
    },
    dwave: {
      label: 'D-Wave Leap',
      probeUrl: 'https://cloud.dwavesys.com/',
      defaultBackend: 'dwave_advantage2_4400q',
      modality: 'superconducting_50q',
      authScheme: 'apiKey',
      envKey: 'DWAVE_API_TOKEN',
    },
    aws_braket: {
      label: 'Amazon Braket',
      probeUrl: 'https://aws.amazon.com/braket/',
      defaultBackend: 'braket_iqm_garnet',
      modality: 'superconducting_50q',
      authScheme: 'bearer',
      envKey: 'AWS_BRAKET_API_TOKEN',
    },
    local_wgpu: {
      label: 'Local WebGPU / Rust Rack',
      probeUrl: `http://localhost:${port}/api/health`,
      defaultBackend: 'wb_wgpu_50q',
      modality: 'superconducting_50q',
    },
  };
}

interface ServerQpuJob {
  sessionId: string;
  jobId: string;
  providerId: QpuProviderId;
  backendId: string;
  dialect: 'openqasm3' | 'cirq' | 'quil' | 'qir' | 'native';
  shots: number;
  createdAtMs: number;
  submittedAt: string;
  estimatedQueueSec: number;
  executionMode: 'dry_run_calibrated' | 'live_proxy_forwarded';
  riskScore: number;
  journalHash: string;
  expectationZ: number;
  topBitstring: string;
}

export function createQpuRouter(
  port: number,
  qpuRateLimiter: express.RequestHandler,
): express.Router {
  const router = express.Router();
  const allowlist = buildQpuProviderAllowlist(port);
  let qpuJobQueue: ServerQpuJob[] = [];
  let settlementLedger: Array<{
    sessionId: string;
    createdAtMs: number;
    receipt: TokenPurchaseSettlementReceipt;
  }> = [];

  const isQpuProviderId = (value: string): value is QpuProviderId =>
    Object.prototype.hasOwnProperty.call(allowlist, value);

  const getServerQpuToken = (providerId: QpuProviderId): string => {
    const envKey = allowlist[providerId]?.envKey;
    if (!envKey) return '';
    const raw = process.env[envKey]?.trim() ?? '';
    return raw.length >= 4 ? raw : '';
  };

  const getConfiguredProvidersMap = (): Record<string, boolean> => {
    const map: Record<string, boolean> = {};
    for (const providerId of Object.keys(allowlist) as QpuProviderId[]) {
      map[providerId] = providerId === 'local_wgpu' ? true : Boolean(getServerQpuToken(providerId));
    }
    return map;
  };

  const sanitizeTier = (raw: unknown): SubscriptionTier =>
    raw === 'pro' || raw === 'lab' ? raw : 'free';

  const recordSettlement = (
    sessionId: string,
    params: {
      kind: 'token_purchase' | 'token_sell' | 'qpu_api_dispatch';
      packId?: string;
      grossUsd: number;
      tokensAmount: number;
      selectedSystemIds: string[];
      problemQuery?: string;
    },
  ): TokenPurchaseSettlementReceipt => {
    const split = computeRevenueSplitForSystems(
      params.grossUsd,
      params.tokensAmount,
      params.selectedSystemIds,
      getConfiguredProvidersMap(),
    );
    const nowMs = Date.now();
    const createdAtIso = new Date(nowMs).toISOString();
    const settlementId = `stl_${crypto.randomBytes(6).toString('hex')}`;
    const settlementHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          settlementId,
          createdAtIso,
          kind: params.kind,
          grossUsd: split.grossUsd,
          tokensAmount: split.tokensAmount,
          selectedSystemIds: params.selectedSystemIds,
        }),
      )
      .digest('hex');

    const receipt: TokenPurchaseSettlementReceipt = {
      settlementId,
      createdAtIso,
      kind: params.kind,
      packId: params.packId,
      tokensAmount: split.tokensAmount,
      grossUsd: split.grossUsd,
      platformFeePct: WORKBENCHQ_PLATFORM_FEE_PCT,
      qpuApiPayoutPct: QPU_API_PAYOUT_PCT,
      platformFeeUsd: split.platformFeeUsd,
      qpuApiPayoutUsd: split.qpuApiPayoutUsd,
      selectedSystemIds: params.selectedSystemIds,
      problemQuery: params.problemQuery,
      providerSplits: split.providerSplits,
      settlementHash,
    };

    const sixHoursAgo = nowMs - 21_600_000;
    settlementLedger = [
      { sessionId, createdAtMs: nowMs, receipt },
      ...settlementLedger.filter((entry) => entry.createdAtMs > sixHoursAgo),
    ].slice(0, 200);
    return receipt;
  };

  router.post('/mesh-select', qpuRateLimiter, (req, res) => {
    const body = req.body as {
      query?: unknown;
      tier?: unknown;
      includeUpcoming?: unknown;
      maxNodes?: unknown;
      refinement?: unknown;
    };
    const query = typeof body?.query === 'string' ? body.query.trim().slice(0, 1000) : '';
    if (!query) {
      res.status(400).json({ error: 'A problem description query is required.' });
      return;
    }

    const tier = sanitizeTier(body?.tier);
    const tierDef = TIER_DEFINITIONS[tier];
    const allowUpcoming = tierDef.allowRoadmapQpus && Boolean(body?.includeUpcoming);
    const requestedNodes = Number(body?.maxNodes);
    const maxNodes = Number.isFinite(requestedNodes)
      ? Math.max(1, Math.min(tierDef.maxMeshQpus, Math.round(requestedNodes)))
      : Math.min(3, tierDef.maxMeshQpus);

    const allowedRefinements: JepaRefinementMode[] = [
      'balanced',
      'lower_cost',
      'max_fidelity',
      'live_only',
      'include_upcoming',
    ];
    let refinement: JepaRefinementMode =
      typeof body?.refinement === 'string' &&
      allowedRefinements.includes(body.refinement as JepaRefinementMode)
        ? (body.refinement as JepaRefinementMode)
        : 'balanced';
    if (refinement === 'include_upcoming' && !tierDef.allowRoadmapQpus) {
      refinement = 'live_only';
    }

    const configuredProviders = getConfiguredProvidersMap();
    const recommendation = solveJepaProblemToMesh(query, {
      includeUpcoming: allowUpcoming,
      maxNodes,
      configuredProviders,
      refinement,
    });

    res.json({
      recommendation,
      configuredProviders,
    });
  });

  router.post('/purchase-tokens', qpuRateLimiter, requireFirebaseUser(), (req, res) => {
    const body = req.body as {
      packId?: unknown;
      tier?: unknown;
      selectedSystemIds?: unknown;
      shotThousands?: unknown;
      problemQuery?: unknown;
      currentPaygBalance?: unknown;
    };

    const tier = sanitizeTier(body?.tier);
    const tierDef = TIER_DEFINITIONS[tier];
    const rawIds = Array.isArray(body?.selectedSystemIds) ? body.selectedSystemIds : [];
    const selectedSystemIds = Array.from(
      new Set(
        rawIds
          .filter((id): id is string => typeof id === 'string')
          .map((id) => id.trim())
          .filter((id) => {
            const sys = QPU_SYSTEM_BY_ID[id];
            if (!sys) return false;
            if (!tierDef.allowRoadmapQpus && sys.availability === 'upcoming') return false;
            return true;
          }),
      ),
    ).slice(0, tierDef.maxMeshQpus);

    if (selectedSystemIds.length === 0) {
      res.status(400).json({ error: 'Select at least one eligible QPU system for settlement.' });
      return;
    }

    const packId = typeof body?.packId === 'string' ? body.packId.trim() : '';
    let grossUsd = 0;
    let tokensAmount = 0;

    if (packId === 'custom_qpu_bundle') {
      const shotsKRaw = Number(body?.shotThousands);
      const shotsK = Number.isFinite(shotsKRaw)
        ? Math.max(1, Math.min(50, Math.round(shotsKRaw)))
        : 4;
      const customPricing = computeCustomBundlePricing(selectedSystemIds, shotsK);
      grossUsd = customPricing.grossUsd;
      tokensAmount = customPricing.tokensAmount;
    } else {
      const pack = PAYG_TOKEN_PACKS.find((p) => p.id === packId);
      if (!pack) {
        res.status(400).json({ error: 'Invalid token pack identifier.' });
        return;
      }
      grossUsd = pack.priceUsd;
      tokensAmount = pack.tokens;
    }

    const sessionId = getSessionScope(req);
    const problemQuery =
      typeof body?.problemQuery === 'string' && body.problemQuery.trim()
        ? body.problemQuery.trim().slice(0, 600)
        : undefined;

    const receipt = recordSettlement(sessionId, {
      kind: 'token_purchase',
      packId,
      grossUsd,
      tokensAmount,
      selectedSystemIds,
      problemQuery,
    });

    const currentBalanceRaw = Number(body?.currentPaygBalance);
    const currentPaygBalance =
      Number.isFinite(currentBalanceRaw) && currentBalanceRaw >= 0
        ? Math.min(100_000_000, Math.round(currentBalanceRaw))
        : 0;

    res.json({
      ok: true,
      receipt,
      nextPaygTokenBalance: currentPaygBalance + receipt.tokensAmount,
    });
  });

  router.post('/sell-tokens', qpuRateLimiter, requireFirebaseUser(), (req, res) => {
    const body = req.body as {
      systemId?: unknown;
      tier?: unknown;
      shotThousands?: unknown;
      currentPaygBalance?: unknown;
      heldShotThousands?: unknown;
    };

    const tier = sanitizeTier(body?.tier);
    const tierDef = TIER_DEFINITIONS[tier];
    const systemId = typeof body?.systemId === 'string' ? body.systemId.trim() : '';
    const sys = QPU_SYSTEM_BY_ID[systemId];
    if (!sys) {
      res.status(400).json({ error: 'Invalid QPU system identifier for sell settlement.' });
      return;
    }
    if (!tierDef.allowRoadmapQpus && sys.availability === 'upcoming') {
      res.status(403).json({ error: 'Roadmap QPU allocations require Pro or Quantum Lab.' });
      return;
    }

    const shotsKRaw = Number(body?.shotThousands);
    const shotsK = Number.isFinite(shotsKRaw)
      ? Math.max(1, Math.min(50, Math.round(shotsKRaw)))
      : 1;

    const currentBalanceRaw = Number(body?.currentPaygBalance);
    const currentPaygBalance =
      Number.isFinite(currentBalanceRaw) && currentBalanceRaw >= 0
        ? Math.min(100_000_000, Math.round(currentBalanceRaw))
        : 0;

    const heldKRaw = Number(body?.heldShotThousands);
    const heldShotThousands =
      Number.isFinite(heldKRaw) && heldKRaw >= 0 ? Math.min(500, Math.round(heldKRaw)) : 0;

    const pricing = computeCustomBundlePricing([sys.id], shotsK);
    const maxPaygShotsK = Math.floor(currentPaygBalance / Math.max(1, sys.pricing.tokensPer1kShots));
    if (shotsK > Math.max(heldShotThousands, maxPaygShotsK)) {
      res.status(400).json({
        error: 'Insufficient QPU shot allocation or PAYG token balance for this sell order.',
      });
      return;
    }

    const sessionId = getSessionScope(req);
    const receipt = recordSettlement(sessionId, {
      kind: 'token_sell',
      packId: `sell_${sys.id}_${shotsK}k`,
      grossUsd: pricing.grossUsd,
      tokensAmount: pricing.tokensAmount,
      selectedSystemIds: [sys.id],
      problemQuery: `Inline spot sell: ${shotsK}k shots on ${sys.name}`,
    });

    const nextPaygTokenBalance = Math.max(0, currentPaygBalance - receipt.tokensAmount);

    res.json({
      ok: true,
      receipt,
      nextPaygTokenBalance,
      netRedemptionUsd: pricing.wholesaleQpuApiUsd,
    });
  });

  router.get('/ledger', qpuRateLimiter, (req, res) => {
    const sessionId = getSessionScope(req);
    if (sessionId === 'anon') {
      res.json({
        receipts: [],
        totals: {
          totalGrossUsd: 0,
          totalPlatformFeeUsd: 0,
          totalQpuApiPayoutUsd: 0,
          receiptCount: 0,
        },
      });
      return;
    }
    const receipts = settlementLedger
      .filter((entry) => entry.sessionId === sessionId)
      .slice(0, 25)
      .map((entry) => entry.receipt);
    const totalGrossUsd =
      Math.round(receipts.reduce((sum, r) => sum + r.grossUsd, 0) * 100) / 100;
    const totalPlatformFeeUsd =
      Math.round(receipts.reduce((sum, r) => sum + r.platformFeeUsd, 0) * 100) / 100;
    const totalQpuApiPayoutUsd =
      Math.round(receipts.reduce((sum, r) => sum + r.qpuApiPayoutUsd, 0) * 100) / 100;

    res.json({
      receipts,
      totals: {
        totalGrossUsd,
        totalPlatformFeeUsd,
        totalQpuApiPayoutUsd,
        receiptCount: receipts.length,
      },
    });
  });

  router.get('/providers', qpuRateLimiter, (_req, res) => {
    const providers = (Object.keys(allowlist) as QpuProviderId[]).map((providerId) => {
      const cfg = allowlist[providerId];
      return {
        providerId,
        label: cfg.label,
        configured: providerId === 'local_wgpu' ? true : Boolean(getServerQpuToken(providerId)),
        defaultBackend: cfg.defaultBackend,
        modality: cfg.modality,
      };
    });
    res.json({ providers });
  });

  router.post('/probe', qpuRateLimiter, async (req, res) => {
    const providerId = typeof req.body?.providerId === 'string' ? req.body.providerId.trim() : '';
    if (!isQpuProviderId(providerId)) {
      res.status(400).json({ error: 'Unsupported cloud provider identifier.' });
      return;
    }
    const entry = allowlist[providerId];

    if (providerId === 'local_wgpu') {
      res.json({
        reachable: true,
        status: 200,
        latencyMs: 1,
        label: entry.label,
        endpoint: entry.probeUrl,
      });
      return;
    }

    const startedAt = performance.now();
    try {
      const response = await fetch(entry.probeUrl, {
        method: 'HEAD',
        redirect: 'error',
        signal: AbortSignal.timeout(3000),
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
      res.json({
        reachable: true,
        status: response.status,
        latencyMs,
        label: entry.label,
        endpoint: entry.probeUrl,
      });
    } catch {
      const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
      res.json({
        reachable: false,
        status: 0,
        latencyMs,
        label: entry.label,
        endpoint: entry.probeUrl,
      });
    }
  });

  router.post('/submit', qpuRateLimiter, async (req, res) => {
    const body = req.body as {
      providerId?: unknown;
      backendId?: unknown;
      dialect?: unknown;
      program?: unknown;
      shots?: unknown;
      riskScore?: unknown;
      journalHash?: unknown;
      expectationZ?: unknown;
      topBitstring?: unknown;
      selectedSystemIds?: unknown;
      problemQuery?: unknown;
    };

    const providerId = typeof body?.providerId === 'string' ? body.providerId.trim() : 'local_wgpu';
    if (!isQpuProviderId(providerId)) {
      res.status(400).json({ error: 'Invalid QPU provider identifier.' });
      return;
    }
    const program = typeof body?.program === 'string' ? body.program.trim() : '';
    if (!program || program.length > 16000) {
      res.status(400).json({ error: 'Transpiled program must be between 1 and 16,000 characters.' });
      return;
    }
    const shotsRaw = Number(body?.shots);
    const shots = Number.isFinite(shotsRaw) ? Math.min(8192, Math.max(64, Math.round(shotsRaw))) : 1024;
    const dialect =
      body?.dialect === 'cirq' || body?.dialect === 'quil' || body?.dialect === 'qir' || body?.dialect === 'native'
        ? body.dialect
        : 'openqasm3';
    const rawBackendId = typeof body?.backendId === 'string' ? body.backendId.trim() : '';
    const backendId = rawBackendId || 'wb_wgpu_50q';
    if (!/^[a-zA-Z0-9._:-]{1,80}$/.test(backendId)) {
      res.status(400).json({ error: 'Invalid QPU backend identifier.' });
      return;
    }

    let executionMode: 'dry_run_calibrated' | 'live_proxy_forwarded' = 'dry_run_calibrated';
    const typedProvider: QpuProviderId = providerId;
    const providerCfg = allowlist[typedProvider];
    const effectiveToken = getServerQpuToken(typedProvider);
    const allowlistedSubmit = providerCfg.submitUrl;

    if (effectiveToken && allowlistedSubmit) {
      // Live dispatch spends the operator's paid provider credentials: only verified,
      // signed-in users may trigger it. Anonymous callers still get the calibrated dry run.
      const caller = await authenticateRequest(req);
      if (!caller || !isVerifiedAccount(caller)) {
        res.status(401).json({
          error: 'Sign in with a verified account to dispatch jobs to live QPU hardware.',
        });
        return;
      }
      try {
        const authHeader =
          providerCfg.authScheme === 'bearer'
            ? `Bearer ${effectiveToken}`
            : `apiKey ${effectiveToken}`;
        const upstreamPayload =
          typedProvider === 'ibm'
            ? {
                program_id: 'sampler',
                backend: backendId,
                params: { pubs: [[program.slice(0, 8000)]], options: { default_shots: shots } },
              }
            : typedProvider === 'rigetti'
            ? {
                quantumProcessorId: backendId,
                numShots: shots,
                quil: program.slice(0, 8000),
              }
            : {
                target: backendId,
                shots,
                input: { format: dialect, body: program.slice(0, 8000) },
              };
        const upstream = await fetch(allowlistedSubmit, {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(upstreamPayload),
          redirect: 'error',
          signal: AbortSignal.timeout(4000),
        });
        if (!upstream.ok) {
          const status = upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502;
          res.status(status).json({
            error: `Upstream QPU provider rejected the dispatch request (HTTP ${upstream.status}).`,
          });
          return;
        }
        executionMode = 'live_proxy_forwarded';
      } catch {
        res.status(502).json({
          error: 'Unable to reach upstream QPU provider endpoint within timeout.',
        });
        return;
      }
    }

    let resolvedExpZ = Number.isFinite(Number(body?.expectationZ)) ? Number(body?.expectationZ) : NaN;
    let resolvedTopBit =
      typeof body?.topBitstring === 'string' && /^[01]{1,16}$/.test(body.topBitstring.trim())
        ? body.topBitstring.trim()
        : '';
    if (!Number.isFinite(resolvedExpZ) || !resolvedTopBit) {
      try {
        const sim = runQuantumCircuitSolver('qpu_submit', program, shots, 64);
        resolvedExpZ = sim.expectationZ;
        resolvedTopBit = sim.topBitstrings[0]?.bitstring ?? '0000';
      } catch {
        resolvedExpZ = 0;
        resolvedTopBit = '0000';
      }
    }

    const sessionId = getSessionScope(req);
    const nowMs = Date.now();
    const job: ServerQpuJob = {
      sessionId,
      jobId: `qpu_${crypto.randomBytes(6).toString('hex')}`,
      providerId: typedProvider,
      backendId,
      dialect,
      shots,
      createdAtMs: nowMs,
      submittedAt: new Date(nowMs).toISOString(),
      estimatedQueueSec: typedProvider === 'local_wgpu' ? 2 : 6,
      executionMode,
      riskScore: Math.max(0, Math.min(1, Number(body?.riskScore) || 0)),
      journalHash:
        typeof body?.journalHash === 'string' && body.journalHash.trim()
          ? body.journalHash.trim().slice(0, 64)
          : '5154534500000000',
      expectationZ: Number(resolvedExpZ.toFixed(4)),
      topBitstring: resolvedTopBit.slice(0, 16),
    };

    const oneHourAgo = nowMs - 3_600_000;
    qpuJobQueue = [job, ...qpuJobQueue.filter((j) => j.createdAtMs > oneHourAgo)].slice(0, 200);

    const validSelectedIds = Array.isArray(body?.selectedSystemIds)
      ? Array.from(
          new Set(
            body.selectedSystemIds
              .filter((id): id is string => typeof id === 'string')
              .map((id) => id.trim())
              .filter((id) => Boolean(QPU_SYSTEM_BY_ID[id])),
          ),
        ).slice(0, 12)
      : [];

    let settlement: TokenPurchaseSettlementReceipt | undefined;
    if (validSelectedIds.length > 0) {
      const dispatchPricing = computeCustomBundlePricing(
        validSelectedIds,
        Math.max(1, Math.round(shots / 1000)),
      );
      const problemQuery =
        typeof body?.problemQuery === 'string' && body.problemQuery.trim()
          ? body.problemQuery.trim().slice(0, 600)
          : undefined;
      settlement = recordSettlement(sessionId, {
        kind: 'qpu_api_dispatch',
        grossUsd: dispatchPricing.grossUsd,
        tokensAmount: dispatchPricing.tokensAmount,
        selectedSystemIds: validSelectedIds,
        problemQuery,
      });
    }

    const { sessionId: _hiddenSession, ...publicJob } = job;
    res.json({
      job: {
        ...publicJob,
        status: 'queued',
      },
      ...(settlement ? { settlement } : {}),
    });
  });

  router.get('/jobs', qpuRateLimiter, (req, res) => {
    const sessionId = getSessionScope(req);
    if (sessionId === 'anon') {
      res.json({ jobs: [] });
      return;
    }
    const now = Date.now();
    const jobs = qpuJobQueue
      .filter((j) => j.sessionId === sessionId)
      .slice(0, 25)
      .map((j) => {
        const elapsedSec = (now - j.createdAtMs) / 1000;
        const status =
          elapsedSec >= j.estimatedQueueSec
            ? 'completed'
            : elapsedSec >= j.estimatedQueueSec * 0.55
            ? 'running'
            : elapsedSec >= 0.8
            ? 'calibrating'
            : 'queued';
        return {
          jobId: j.jobId,
          providerId: j.providerId,
          backendId: j.backendId,
          dialect: j.dialect,
          shots: j.shots,
          status,
          submittedAt: j.submittedAt,
          estimatedQueueSec: j.estimatedQueueSec,
          executionMode: j.executionMode,
          riskScore: j.riskScore,
          journalHash: j.journalHash,
          expectationZ: j.expectationZ,
          topBitstring: j.topBitstring,
        };
      });
    res.json({ jobs });
  });

  return router;
}
