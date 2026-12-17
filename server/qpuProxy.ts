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
import { profileCircuit } from '../src/engine/quantumComputeInsights.ts';
import type {
  JepaRefinementMode,
  ModalityKind,
  QpuProviderId,
  SubscriptionTier,
  TokenPurchaseSettlementReceipt,
} from '../src/types/workbench.ts';
import {
  authenticateRequest,
  getFirebaseUser,
  isVerifiedAccount,
  optionalFirebaseUser,
  requireFirebaseUser,
} from './firebaseAuth.ts';
import { getIonqStatus } from './ionqLiveStatus.ts';
import {
  createServerEntitlements,
  EntitlementConflictError,
  type ServerEntitlementsService,
} from './serverEntitlements.ts';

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
  ownerUid: string;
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

export interface QpuProviderInquiryRecord {
  receiptId: string;
  submittedAtIso: string;
  companyName: string;
  contactName: string;
  contactEmail: string;
  websiteUrl: string;
  processorName: string;
  modality: 'superconducting' | 'trapped_ion' | 'neutral_atom' | 'photonic' | 'annealing';
  availability: 'available_now' | 'private_beta' | 'upcoming';
  physicalQubits: number;
  twoQubitErrorPct: number;
  t1Us: number;
  nativeGates: string;
  notes: string;
  liveBenchmarkSummary: string;
}

const ONBOARDING_CONTACT_EMAIL = 'wwwourstudio@gmail.com';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_INQUIRY_MODALITIES = new Set([
  'superconducting',
  'trapped_ion',
  'neutral_atom',
  'photonic',
  'annealing',
]);
const ALLOWED_INQUIRY_AVAILABILITIES = new Set(['available_now', 'private_beta', 'upcoming']);

export function buildProviderInquiryMailto(record: QpuProviderInquiryRecord): {
  mailtoUrl: string;
  briefText: string;
} {
  const subject = `WorkBenchQ Hardware Onboarding: ${record.companyName} — ${record.processorName}`;
  const briefLines = [
    `WorkBenchQ QPU Listing Request (Receipt: ${record.receiptId})`,
    `Submitted: ${record.submittedAtIso}`,
    '',
    `Company / Lab: ${record.companyName}`,
    `Contact: ${record.contactName} <${record.contactEmail}>`,
    `Website / API Docs: ${record.websiteUrl || 'N/A'}`,
    '',
    `Processor: ${record.processorName}`,
    `Modality: ${record.modality}`,
    `Availability: ${record.availability}`,
    `Physical Qubits: ${record.physicalQubits}`,
    `2Q Gate Error: ${record.twoQubitErrorPct}%`,
    `T1 Coherence: ${record.t1Us} us`,
    `Native Gates: ${record.nativeGates || 'N/A'}`,
    '',
    `Live JEPA & Pareto Preview: ${record.liveBenchmarkSummary || 'Not attached'}`,
    '',
    `Integration Notes:`,
    record.notes || 'None provided.',
  ];
  const briefText = briefLines.join('\n');
  const mailtoUrl = `mailto:${ONBOARDING_CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(briefText)}`;
  return { mailtoUrl, briefText };
}

export function createQpuRouter(
  port: number,
  qpuRateLimiter: express.RequestHandler,
  entitlements: ServerEntitlementsService = createServerEntitlements(),
  onBroadcast?: (eventType: string, payload: Record<string, unknown>) => void,
): express.Router {
  const router = express.Router();
  const optAuth = optionalFirebaseUser({ requireVerifiedEmail: false });
  let providerInquiries: QpuProviderInquiryRecord[] = [];

  // Public, rate-limited hardware vendor onboarding inquiry endpoint (accessible to guest hardware labs)
  router.post('/provider-inquiry', qpuRateLimiter, (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const cleanText = (v: unknown, maxLen: number): string =>
      typeof v === 'string' ? v.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen) : '';
    const cleanMultiline = (v: unknown, maxLen: number): string =>
      typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, maxLen) : '';

    const companyName = cleanText(body.companyName, 120);
    const contactName = cleanText(body.contactName, 120);
    const contactEmail = cleanText(body.contactEmail, 160);
    const websiteUrl = cleanText(body.websiteUrl, 240);
    const processorName = cleanText(body.processorName, 120);
    const nativeGates = cleanText(body.nativeGates, 160);
    const notes = cleanMultiline(body.notes, 1500);
    const liveBenchmarkSummary = cleanText(body.liveBenchmarkSummary, 320);

    const rawModality = cleanText(body.modality, 32);
    const modality = (
      ALLOWED_INQUIRY_MODALITIES.has(rawModality) ? rawModality : 'superconducting'
    ) as QpuProviderInquiryRecord['modality'];

    const rawAvailability = cleanText(body.availability, 32);
    const availability = (
      ALLOWED_INQUIRY_AVAILABILITIES.has(rawAvailability) ? rawAvailability : 'available_now'
    ) as QpuProviderInquiryRecord['availability'];

    const physicalQubits = Math.max(
      1,
      Math.min(10_000_000, Math.round(Number(body.physicalQubits) || 0)),
    );
    const twoQubitErrorPct = Math.max(
      0.0001,
      Math.min(25, Number(body.twoQubitErrorPct) || 0.35),
    );
    const t1Us = Math.max(0.1, Math.min(10_000_000, Number(body.t1Us) || 100));

    if (companyName.length < 2) {
      res.status(400).json({ error: 'Company or lab name is required (min 2 characters).' });
      return;
    }
    if (contactName.length < 2) {
      res.status(400).json({ error: 'Contact name is required (min 2 characters).' });
      return;
    }
    if (!EMAIL_RE.test(contactEmail)) {
      res.status(400).json({ error: 'Please enter a valid work email address.' });
      return;
    }
    if (processorName.length < 2) {
      res.status(400).json({ error: 'Processor name is required.' });
      return;
    }
    if (websiteUrl && !/^https?:\/\//i.test(websiteUrl)) {
      res.status(400).json({ error: 'Website / API Docs URL must start with http:// or https://.' });
      return;
    }

    const receiptId = `qpu_inq_${crypto.randomBytes(5).toString('hex')}`;
    const submittedAtIso = new Date().toISOString();
    const record: QpuProviderInquiryRecord = {
      receiptId,
      submittedAtIso,
      companyName,
      contactName,
      contactEmail,
      websiteUrl,
      processorName,
      modality,
      availability,
      physicalQubits,
      twoQubitErrorPct: Number(twoQubitErrorPct.toFixed(4)),
      t1Us: Number(t1Us.toFixed(2)),
      nativeGates,
      notes,
      liveBenchmarkSummary,
    };

    providerInquiries = [record, ...providerInquiries].slice(0, 100);
    const { mailtoUrl, briefText } = buildProviderInquiryMailto(record);

    // Optional server-side webhook relay if configured in env
    const webhookUrl = process.env.QPU_ONBOARDING_WEBHOOK_URL?.trim();
    if (webhookUrl && /^https:\/\//i.test(webhookUrl)) {
      void fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'qpu_provider_inquiry', record }),
      }).catch(() => undefined);
    }

    res.status(201).json({
      ok: true,
      receiptId,
      submittedAtIso,
      contactEmailTarget: ONBOARDING_CONTACT_EMAIL,
      mailtoUrl,
      briefText,
      record,
    });
  });

  const verifiedAuth = requireFirebaseUser({ requireVerifiedEmail: true });
  const allowlist = buildQpuProviderAllowlist(port);
  let qpuJobQueue: ServerQpuJob[] = [];
  let settlementLedger: Array<{
    ownerUid: string;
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

  const recordSettlement = (
    ownerUid: string,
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
      { ownerUid, createdAtMs: nowMs, receipt },
      ...settlementLedger.filter((entry) => entry.createdAtMs > sixHoursAgo),
    ].slice(0, 200);
    return receipt;
  };

  router.post('/mesh-select', qpuRateLimiter, async (req, res) => {
    const body = req.body as {
      query?: unknown;
      includeUpcoming?: unknown;
      maxNodes?: unknown;
      refinement?: unknown;
    };
    const query = typeof body?.query === 'string' ? body.query.trim().slice(0, 1000) : '';
    if (!query) {
      res.status(400).json({ error: 'A problem description query is required.' });
      return;
    }

    const authUser = await authenticateRequest(req).catch(() => null);
    const tierDef = isVerifiedAccount(authUser)
      ? TIER_DEFINITIONS[(await entitlements.getEntitlement(authUser!.uid)).tier]
      : TIER_DEFINITIONS.free;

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

  router.post('/purchase-tokens', qpuRateLimiter, verifiedAuth, async (req, res) => {
    const body = req.body as {
      packId?: unknown;
      selectedSystemIds?: unknown;
      shotThousands?: unknown;
      problemQuery?: unknown;
    };

    const uid = getFirebaseUser(res)!.uid;
    const ent = await entitlements.getEntitlement(uid);
    if (ent.subscriptionStatus === 'canceled') {
      res.status(403).json({ error: 'An active or trialing membership is required before purchasing QPU tokens.' });
      return;
    }

    const tierDef = TIER_DEFINITIONS[ent.tier];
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
    let customShotsK = 0;

    if (packId === 'custom_qpu_bundle') {
      const shotsKRaw = Number(body?.shotThousands);
      const shotsK = Number.isFinite(shotsKRaw)
        ? Math.max(1, Math.min(50, Math.round(shotsKRaw)))
        : 4;
      customShotsK = shotsK;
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

    try {
      const updated = await entitlements.recordTokenPurchase(uid, {
        tokensAdded: tokensAmount,
        customShotsK,
        systemIds: selectedSystemIds,
      });
      const problemQuery =
        typeof body?.problemQuery === 'string' && body.problemQuery.trim()
          ? body.problemQuery.trim().slice(0, 600)
          : undefined;

      const receipt = recordSettlement(uid, {
        kind: 'token_purchase',
        packId,
        grossUsd,
        tokensAmount,
        selectedSystemIds,
        problemQuery,
      });

      res.json({
        ok: true,
        receipt,
        nextPaygTokenBalance: updated.paygTokenBalance,
      });
    } catch (err) {
      if (err instanceof EntitlementConflictError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unable to settle token purchase right now.' });
    }
  });

  router.post('/sell-tokens', qpuRateLimiter, verifiedAuth, async (req, res) => {
    const body = req.body as {
      systemId?: unknown;
      shotThousands?: unknown;
    };

    const uid = getFirebaseUser(res)!.uid;
    const ent = await entitlements.getEntitlement(uid);
    const tierDef = TIER_DEFINITIONS[ent.tier];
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

    const pricing = computeCustomBundlePricing([sys.id], shotsK);
    const sellResult = await entitlements.recordTokenSell(uid, {
      systemId: sys.id,
      shotsK,
      tokensPer1kShots: sys.pricing.tokensPer1kShots,
      tokensAmount: pricing.tokensAmount,
    });
    if (!sellResult.ok) {
      res.status(entitlements.paypalEnabled ? 409 : 400).json({
        error: sellResult.error,
      });
      return;
    }

    const receipt = recordSettlement(uid, {
      kind: 'token_sell',
      packId: `sell_${sys.id}_${shotsK}k`,
      grossUsd: pricing.grossUsd,
      tokensAmount: pricing.tokensAmount,
      selectedSystemIds: [sys.id],
      problemQuery: `Inline spot sell: ${shotsK}k shots on ${sys.name}`,
    });

    res.json({
      ok: true,
      receipt,
      nextPaygTokenBalance: sellResult.entitlement.paygTokenBalance,
      netRedemptionUsd: pricing.wholesaleQpuApiUsd,
    });
  });

  router.get('/ledger', qpuRateLimiter, verifiedAuth, (req, res) => {
    const uid = getFirebaseUser(res)!.uid;
    const receipts = settlementLedger
      .filter((entry) => entry.ownerUid === uid)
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

  router.get('/providers', qpuRateLimiter, verifiedAuth, (_req, res) => {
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

  router.post('/submit', qpuRateLimiter, verifiedAuth, async (req, res) => {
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

    const ownerUid = getFirebaseUser(res)!.uid;
    const nowMs = Date.now();
    const job: ServerQpuJob = {
      ownerUid,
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
      settlement = recordSettlement(ownerUid, {
        kind: 'qpu_api_dispatch',
        grossUsd: dispatchPricing.grossUsd,
        tokensAmount: dispatchPricing.tokensAmount,
        selectedSystemIds: validSelectedIds,
        problemQuery,
      });
    }

    const { ownerUid: _hiddenOwner, ...publicJob } = job;
    res.json({
      job: {
        ...publicJob,
        status: 'queued',
      },
      ...(settlement ? { settlement } : {}),
    });
  });

  router.get('/jobs', qpuRateLimiter, verifiedAuth, (_req, res) => {
    const uid = getFirebaseUser(res)!.uid;
    const now = Date.now();
    const jobs = qpuJobQueue
      .filter((j) => j.ownerUid === uid)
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

  // Live Hardware Benchmarking Suite: probes QPU gateways, merges IonQ live API telemetry,
  // evaluates 1Q/2Q gate fidelity, readout fidelity, circuit success & JEPA queue-drift decay.
  router.post('/benchmark', qpuRateLimiter, optAuth, async (req, res) => {
    const body = (req.body ?? {}) as {
      systemIds?: unknown;
      suite?: unknown;
      shots?: unknown;
      circuitQasm?: unknown;
    };

    const allowedSuites = new Set(['gate_fidelity', 'randomized_bench', 'ghz_entangle', 'active_circuit']);
    const suite =
      typeof body.suite === 'string' && allowedSuites.has(body.suite.trim())
        ? (body.suite.trim() as 'gate_fidelity' | 'randomized_bench' | 'ghz_entangle' | 'active_circuit')
        : 'gate_fidelity';

    const shotsRaw = Number(body.shots);
    const shots = Number.isFinite(shotsRaw) ? Math.min(16384, Math.max(64, Math.round(shotsRaw))) : 1024;

    const requestedIds = Array.isArray(body.systemIds)
      ? Array.from(
          new Set(
            body.systemIds
              .filter((id): id is string => typeof id === 'string')
              .map((id) => id.trim())
              .filter((id) => Boolean(QPU_SYSTEM_BY_ID[id])),
          ),
        ).slice(0, 8)
      : [];
    const targetIds =
      requestedIds.length > 0
        ? requestedIds
        : ['google_willow_105q', 'ibm_marrakesh_156q', 'ionq_forte_enterprise_36q', 'quantinuum_h2_1'];

    const SUITE_QASM: Record<'gate_fidelity' | 'randomized_bench' | 'ghz_entangle', string> = {
      gate_fidelity: `OPENQASM 3.0;\nqubit[2] q;\nh q[0];\ncx q[0], q[1];\nrz(1.5708) q[0];\nx q[1];\ncx q[0], q[1];`,
      randomized_bench: `OPENQASM 3.0;\nqubit[3] q;\nh q[0];\ns q[1];\ncx q[0], q[1];\nh q[1];\ncx q[1], q[2];\nrz(0.7854) q[2];\ncx q[1], q[2];\ncx q[0], q[1];\nh q[0];`,
      ghz_entangle: `OPENQASM 3.0;\nqubit[5] q;\nh q[0];\ncx q[0], q[1];\ncx q[1], q[2];\ncx q[2], q[3];\ncx q[3], q[4];`,
    };
    const rawCustomQasm = typeof body.circuitQasm === 'string' ? body.circuitQasm.trim().slice(0, 12000) : '';
    const effectiveQasm =
      suite === 'active_circuit' && rawCustomQasm.length > 0 ? rawCustomQasm : SUITE_QASM[suite === 'active_circuit' ? 'gate_fidelity' : suite];

    const profile = profileCircuit(effectiveQasm);
    let solverExpZ = 0;
    let solverTopBitstring = '00';
    try {
      const sim = runQuantumCircuitSolver(`bench_${suite}`, effectiveQasm, shots, 64);
      solverExpZ = sim.expectationZ;
      solverTopBitstring = sim.topBitstrings[0]?.bitstring ?? '00';
    } catch {
      solverExpZ = 0;
      solverTopBitstring = '00';
    }

    const signedInUser = getFirebaseUser(res);
    const uniqueProviderIds = Array.from(
      new Set(targetIds.map((id) => QPU_SYSTEM_BY_ID[id]?.providerId).filter((p): p is QpuProviderId => Boolean(p))),
    );

    const probeMap = new Map<string, { reachable: boolean; status: number; latencyMs: number; endpoint: string }>();
    await Promise.all(
      uniqueProviderIds.map(async (pid) => {
        const cfg = allowlist[pid];
        if (!cfg) return;
        if (pid === 'local_wgpu') {
          probeMap.set(pid, { reachable: true, status: 200, latencyMs: 1, endpoint: cfg.probeUrl });
          return;
        }
        const startedAt = performance.now();
        try {
          const resp = await fetch(cfg.probeUrl, {
            method: 'HEAD',
            redirect: 'error',
            signal: AbortSignal.timeout(2500),
          });
          probeMap.set(pid, {
            reachable: true,
            status: resp.status,
            latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
            endpoint: cfg.probeUrl,
          });
        } catch {
          probeMap.set(pid, {
            reachable: false,
            status: 0,
            latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
            endpoint: cfg.probeUrl,
          });
        }
      }),
    );

    const ionq = getIonqStatus();
    const ranAtMs = Date.now();
    const isAnnealerWarning = (modality: string) => modality === 'annealing';

    const results = targetIds
      .map((id) => {
        const sys = QPU_SYSTEM_BY_ID[id]!;
        const probe = probeMap.get(sys.providerId) ?? { reachable: false, status: 0, latencyMs: 0, endpoint: '' };
        const providerConfigured = Boolean(signedInUser && (sys.providerId === 'local_wgpu' || getServerQpuToken(sys.providerId)));

        let liveQueueSeconds: number | null = null;
        let degraded = false;
        let backendStatus: 'online' | 'calibrating' | 'degraded' | 'offline' = 'online';
        let dataSource: 'live_api_status' | 'live_gateway_probe' | 'local_calibrated' =
          sys.providerId === 'local_wgpu' ? 'local_calibrated' : probe.reachable ? 'live_gateway_probe' : 'local_calibrated';

        if (sys.providerId === 'ionq' && ionq) {
          const backendName = String(sys.backendId ?? '').replace(/^ionq\./, '');
          const liveBackend = ionq.backends.get(backendName);
          if (liveBackend) {
            dataSource = 'live_api_status';
            liveQueueSeconds = liveBackend.averageQueueSeconds;
            degraded = liveBackend.degraded;
            const avail = liveBackend.status === 'available' || liveBackend.status === 'running';
            backendStatus = !avail ? (liveBackend.status === 'calibrating' ? 'calibrating' : 'offline') : degraded ? 'degraded' : 'online';
          }
        }

        const feasible = sys.physicalQubits >= profile.numQubits && !isAnnealerWarning(sys.hardwareModality);
        const e2 = Math.max(0.0001, sys.twoQubitErrorPct / 100);
        const e1 = e2 / 10;
        const eRead = e2 / 2;

        const oneQubitFidelityPct = Number(((1 - e1) * 100).toFixed(4));
        const twoQubitFidelityPct = Number(((1 - e2) * 100).toFixed(3));
        const readoutFidelityPct = Number(((1 - eRead) * 100).toFixed(3));

        const rawCircuitSuccess = feasible
          ? Math.pow(1 - e2, profile.twoQubitGates) *
            Math.pow(1 - e1, profile.oneQubitGates) *
            Math.pow(1 - eRead, profile.numQubits)
          : 0;
        const circuitSuccessPct = Number((rawCircuitSuccess * 100).toFixed(2));

        // JEPA predicts thermal/calibration drift relative to T1 and queue wait (modeled + IonQ live queue)
        const waitSecForDrift = liveQueueSeconds ?? (sys.providerId === 'local_wgpu' ? 1 : 90);
        const t1Norm = Math.max(25, sys.t1Us);
        const jepaQueueDriftPct = Number(
          Math.min(3.5, (waitSecForDrift / 3600) * (120 / t1Norm) * (degraded ? 1.85 : 0.65)).toFixed(3),
        );
        const driftAdjustedFidelityPct = Number(Math.max(0, circuitSuccessPct - jepaQueueDriftPct).toFixed(2));

        const costPerRunUsd = Math.max(0.001, (shots / 1000) * sys.pricing.per1kShotsUsd);
        const goodShotsPerUsd = feasible ? Number(((rawCircuitSuccess * shots) / costPerRunUsd).toFixed(1)) : 0;

        const connectivityBonus = sys.hardwareModality === 'trapped_ion' || sys.hardwareModality === 'neutral_atom' ? 3.5 : 1.5;
        const gatewayBonus = probe.reachable ? Math.max(0, 4 - probe.latencyMs / 250) : 0;
        const penalty = !feasible ? 50 : degraded ? 14 : backendStatus === 'offline' ? 30 : 0;
        const benchmarkScore = Number(
          Math.max(
            0,
            Math.min(
              99.9,
              driftAdjustedFidelityPct * 0.62 +
                twoQubitFidelityPct * 0.28 +
                Math.min(10, Math.log10(goodShotsPerUsd + 1) * 2.8) +
                connectivityBonus +
                gatewayBonus -
                penalty,
            ),
          ).toFixed(2),
        );

        return {
          systemId: sys.id,
          name: sys.name,
          vendorName: sys.vendorName,
          providerId: sys.providerId,
          backendId: sys.backendId,
          modality: sys.hardwareModality,
          physicalQubits: sys.physicalQubits,
          t1Us: sys.t1Us,
          feasible,
          dataSource,
          providerConfigured,
          backendStatus,
          degraded,
          liveQueueSeconds,
          gatewayReachable: probe.reachable,
          gatewayStatus: probe.status,
          gatewayLatencyMs: probe.latencyMs,
          gatewayEndpoint: probe.endpoint,
          oneQubitFidelityPct,
          twoQubitFidelityPct,
          readoutFidelityPct,
          circuitSuccessPct,
          jepaQueueDriftPct,
          driftAdjustedFidelityPct,
          goodShotsPerUsd,
          costPerRunUsd: Number(costPerRunUsd.toFixed(3)),
          benchmarkScore,
        };
      })
      .sort((a, b) => b.benchmarkScore - a.benchmarkScore);

    const winnerSystemId = results[0]?.systemId ?? targetIds[0];
    const benchmarkDigestSha256 = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          suite,
          shots,
          profile,
          results: results.map((r) => [r.systemId, r.gatewayStatus, r.driftAdjustedFidelityPct, r.benchmarkScore]),
        }),
      )
      .digest('hex');

    const payload = {
      ok: true,
      suite,
      shots,
      circuitProfile: profile,
      solverExpectationZ: Number(solverExpZ.toFixed(4)),
      solverTopBitstring,
      winnerSystemId,
      benchmarkDigestSha256,
      ranAtMs,
      results,
    };

    onBroadcast?.('qpu:benchmark', {
      suite,
      shots,
      winnerSystemId,
      targetCount: results.length,
      benchmarkDigestSha256,
      ranAtMs,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json(payload);
  });

  return router;
}
