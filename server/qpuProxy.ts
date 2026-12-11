import crypto from 'crypto';
import express from 'express';
import { runQuantumCircuitSolver } from '../src/engine/quantumSolver.ts';
import type { ModalityKind, QpuProviderId } from '../src/types/workbench.ts';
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

  const isQpuProviderId = (value: string): value is QpuProviderId =>
    Object.prototype.hasOwnProperty.call(allowlist, value);

  const getServerQpuToken = (providerId: QpuProviderId): string => {
    const envKey = allowlist[providerId]?.envKey;
    if (!envKey) return '';
    const raw = process.env[envKey]?.trim() ?? '';
    return raw.length >= 4 ? raw : '';
  };

  router.get('/providers', (_req, res) => {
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
      callerToken?: unknown;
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
    const callerToken = typeof body?.callerToken === 'string' ? body.callerToken.trim() : '';
    if (callerToken && !/^[\x21-\x7E]{4,512}$/.test(callerToken)) {
      res.status(400).json({ error: 'Invalid QPU caller token format.' });
      return;
    }

    const typedProvider: QpuProviderId = providerId;
    const providerCfg = allowlist[typedProvider];
    const effectiveToken = callerToken || getServerQpuToken(typedProvider);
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

    const { sessionId: _hiddenSession, ...publicJob } = job;
    res.json({
      job: {
        ...publicJob,
        status: 'queued',
      },
    });
  });

  router.get('/jobs', (req, res) => {
    const sessionId = getSessionScope(req);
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
