import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, test } from 'node:test';
import express from 'express';
import { primeIonqStatus, resetIonqStatusForTesting } from './ionqLiveStatus.ts';
import { createQpuRouter } from './qpuProxy.ts';
import { createServerEntitlements } from './serverEntitlements.ts';

describe('POST /api/qpu/benchmark', () => {
  let server: ReturnType<express.Application['listen']>;
  let baseUrl = '';
  const broadcasts: Array<{ eventType: string; payload: Record<string, unknown> }> = [];
  const originalFetch = globalThis.fetch;

  before(async () => {
    const app = express();
    app.use(express.json());
    const pass: express.RequestHandler = (_req, _res, next) => next();
    app.use(
      '/api/qpu',
      createQpuRouter(3000, pass, createServerEntitlements(), (eventType, payload) => {
        broadcasts.push({ eventType, payload });
      }),
    );
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // Stub outbound HTTPS gateway HEAD probes cleanly for hermetic test runs while
    // forwarding localhost test requests to real Node fetch.
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) {
        return originalFetch(input, init);
      }
      if (url.includes('quantumai.google') || url.includes('quantum.ibm.com') || url.includes('api.ionq.co')) {
        return new Response(null, { status: 200 });
      }
      return new Response(null, { status: 503 });
    }) as typeof fetch;
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    resetIonqStatusForTesting();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    broadcasts.length = 0;
    resetIonqStatusForTesting();
  });

  test('evaluates multiple QPU benchmarks with IonQ live API overlay and SSE broadcast', async () => {
    await primeIonqStatus(async () =>
      new Response(
        JSON.stringify([
          {
            backend: 'qpu.forte-enterprise-1',
            status: 'available',
            qubits: 36,
            average_queue_time: 1200,
            degraded: false,
            last_updated: '2026-12-17T12:00:00Z',
          },
        ]),
        { status: 200 },
      ),
    );

    const res = await fetch(`${baseUrl}/api/qpu/benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemIds: ['google_willow_105q', 'ionq_forte_enterprise_36q', 'ibm_marrakesh_156q', 'unknown_fake_qpu'],
        suite: 'gate_fidelity',
        shots: 2048,
      }),
    });

    assert.equal(res.status, 200);
    const json = (await res.json()) as {
      ok: boolean;
      suite: string;
      shots: number;
      winnerSystemId: string;
      benchmarkDigestSha256: string;
      solverTopBitstring: string;
      results: Array<{
        systemId: string;
        dataSource: string;
        liveQueueSeconds: number | null;
        gatewayReachable: boolean;
        oneQubitFidelityPct: number;
        twoQubitFidelityPct: number;
        readoutFidelityPct: number;
        jepaQueueDriftPct: number;
        driftAdjustedFidelityPct: number;
        benchmarkScore: number;
      }>;
    };

    assert.equal(json.ok, true);
    assert.equal(json.suite, 'gate_fidelity');
    assert.equal(json.shots, 2048);
    assert.equal(json.results.length, 3);
    assert.match(json.benchmarkDigestSha256, /^[a-f0-9]{64}$/);
    assert.ok(json.winnerSystemId.length > 0);
    assert.ok(json.solverTopBitstring.length >= 2);

    const ionqRow = json.results.find((r) => r.systemId === 'ionq_forte_enterprise_36q');
    assert.ok(ionqRow);
    assert.equal(ionqRow.dataSource, 'live_api_status');
    assert.equal(ionqRow.liveQueueSeconds, 1200);
    assert.ok(ionqRow.jepaQueueDriftPct > 0);
    assert.ok(ionqRow.driftAdjustedFidelityPct <= 100);

    const willowRow = json.results.find((r) => r.systemId === 'google_willow_105q');
    assert.ok(willowRow);
    assert.equal(willowRow.dataSource, 'live_gateway_probe');
    assert.equal(willowRow.gatewayReachable, true);

    assert.equal(broadcasts.length, 1);
    assert.equal(broadcasts[0].eventType, 'qpu:benchmark');
    assert.equal(broadcasts[0].payload.winnerSystemId, json.winnerSystemId);
  });

  test('supports active_circuit QASM evaluation and clamps shots bounds', async () => {
    const res = await fetch(`${baseUrl}/api/qpu/benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemIds: ['quantinuum_h2_1', 'google_willow_105q'],
        suite: 'active_circuit',
        shots: 999999,
        circuitQasm: 'OPENQASM 3.0;\nqubit[4] q;\nh q[0];\ncx q[0], q[1];\ncx q[1], q[2];\ncx q[2], q[3];',
      }),
    });

    assert.equal(res.status, 200);
    const json = (await res.json()) as {
      ok: boolean;
      suite: string;
      shots: number;
      circuitProfile: { numQubits: number; twoQubitGates: number };
      results: Array<{ systemId: string; feasible: boolean; benchmarkScore: number }>;
    };

    assert.equal(json.ok, true);
    assert.equal(json.suite, 'active_circuit');
    assert.equal(json.shots, 16384);
    assert.equal(json.circuitProfile.numQubits, 4);
    assert.equal(json.circuitProfile.twoQubitGates, 3);
    assert.equal(json.results.length, 2);
    assert.ok(json.results.every((r) => r.feasible && r.benchmarkScore > 0));
  });
});
