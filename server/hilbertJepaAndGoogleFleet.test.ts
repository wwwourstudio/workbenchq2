import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { setFirebaseKeyResolverForTesting } from './firebaseAuth.ts';
import {
  applyZeptoSaveFrameToVector,
  computeHilbertOverlapFidelityPct,
  decodeFrameCodesForDisplay,
  HilbertJepaController,
  packZepto3BitCodes,
  parseNaturalCommandChain,
  unpackZepto3BitCodes,
  type HilbertChannelInput,
} from '../src/engine/hilbertJepaController.ts';
import { QPU_CATALOG_SYSTEMS, QPU_SYSTEM_BY_ID } from '../src/engine/qpuCatalogAndPricing.ts';
import { scoreCatalogForCircuit } from '../src/engine/quantumComputeInsights.ts';
import { createJepaEvolutionSubsystem } from './jepaEvolutionRouter.ts';
import { createQpuRouter } from './qpuProxy.ts';

const passThroughLimiter: express.RequestHandler = (_req, _res, next) => next();

function makeStableChannels(reBase = 16384, imBase = 4096): HilbertChannelInput[] {
  return [
    { id: 'mesh_0', kind: 'mesh_node', label: 'Google Willow 105Q', reQ15: reBase, imQ15: imBase },
    { id: 'cut_0_1', kind: 'entanglement_cut', label: 'Bell Bridge 0↔1', reQ15: 12000, imQ15: -3000 },
    { id: 'circuit_0', kind: 'circuit', label: 'Surface Code d=7', reQ15: 20000, imQ15: 1024 },
    { id: 'studio_qpus', kind: 'studio', label: 'QPU Hardware Studio', reQ15: 14000, imQ15: 2048 },
  ];
}

describe('Zeptoverse 3-bit packing & Hilbert-Space JEPA free-will gate', () => {
  test('packZepto3BitCodes / unpackZepto3BitCodes round-trips bit-exact for all 3-bit codes', () => {
    const codes = [1, 2, 3, 4, 5, 6, 7, 7, 1, 5, 3, 6, 2, 4, 1];
    const packed = packZepto3BitCodes(codes);
    assert.equal(packed.length, Math.ceil((codes.length * 3) / 8));
    const unpacked = unpackZepto3BitCodes(packed, codes.length);
    assert.deepEqual(unpacked, codes);
  });

  test('strict Free-Will-Only Gate emits 0 frames on predicted ticks and emits ONLY codes 1..7 on spikes', () => {
    const ctrl = new HilbertJepaController();
    ctrl.setAutopilotEnabled(false);

    // Warm up on identical stable channels: tick 1 establishes baseline, subsequent ticks are 100% predicted
    const stable = makeStableChannels();
    ctrl.evaluateHilbertState(stable, 'warmup');
    const baselineVaultCount = ctrl.getSnapshot().vaultFrames.length;

    let silentFrameCount = 0;
    for (let t = 0; t < 6; t++) {
      const frame = ctrl.evaluateHilbertState(stable, 'steady_tick');
      if (frame !== null) silentFrameCount += 1;
    }
    assert.equal(silentFrameCount, 0, 'Expected/predicted ticks must emit zero free-will frames');
    assert.equal(ctrl.getSnapshot().vaultFrames.length, baselineVaultCount);
    assert.ok(ctrl.getSnapshot().totalSilentTicksSkipped >= 6);

    // Inject an unexpected free-will jump on mesh_0
    const spiked = makeStableChannels(24576, -8192);
    const emitted = ctrl.evaluateHilbertState(spiked, 'freewill_spike');
    assert.ok(emitted !== null, 'Unexpected Hilbert spike must emit a Zeptoverse 3-bit save frame');
    assert.ok(emitted.emittedCount > 0);
    assert.ok(emitted.hilbertFidelityPct >= 0 && emitted.hilbertFidelityPct <= 100);

    const decoded = decodeFrameCodesForDisplay(emitted);
    assert.equal(decoded.length, emitted.emittedCount);
    for (const entry of decoded) {
      assert.ok(entry.code3 >= 1 && entry.code3 <= 7, `Silent code 0 must never appear in saved 3-bit stream (got ${entry.code3})`);
    }

    // Reconstruct vector via applyZeptoSaveFrameToVector
    const baseVec = [16384, 4096, 12000, -3000, 20000, 1024, 14000, 2048];
    const reconstructed = applyZeptoSaveFrameToVector(baseVec, emitted);
    assert.equal(reconstructed.length, baseVec.length);
    assert.notDeepEqual(reconstructed, baseVec);

    // Fidelity helper stays cleanly bounded in [0, 100]
    const fid = computeHilbertOverlapFidelityPct([
      { actualReQ15: 16384, actualImQ15: 4096, predReQ15: 16384, predImQ15: 4096 },
      { actualReQ15: 12000, actualImQ15: -3000, predReQ15: 12000, predImQ15: -3000 },
    ]);
    assert.ok(fid >= 99.9 && fid <= 100);
  });

  test('shouldAllowFreeWillSubmission blocks zero/sub-eps residuals and permits spikes', () => {
    const ctrl = new HilbertJepaController();
    ctrl.setEnvelope(256, 2048);

    const quiet = ctrl.shouldAllowFreeWillSubmission([0, 40, -120, 200]);
    assert.equal(quiet.allowed, false);
    assert.equal(quiet.emittedCodes.length, 0);

    const loud = ctrl.shouldAllowFreeWillSubmission([10, 1500, -100, -1800]);
    assert.equal(loud.allowed, true);
    assert.equal(loud.emittedCodes.length, 2);
    assert.ok(loud.emittedCodes.every((c) => c >= 1 && c <= 7));
  });

  test('periodic rhythm-prior silencing absorbs steady oscillation once learned', () => {
    const ctrl = new HilbertJepaController();
    ctrl.setAutopilotEnabled(false);
    ctrl.setRhythmSilencing(true);
    ctrl.setEnvelope(220, 2048);

    // Feed a clean period-2 oscillation so the rhythm offset locks in
    let lateEmissions = 0;
    for (let t = 0; t < 16; t++) {
      const wave = t % 2 === 0 ? 180 : -180;
      const frame = ctrl.evaluateHilbertState(makeStableChannels(16384 + wave, 4096), 'periodic');
      if (t >= 10 && frame !== null) lateEmissions += 1;
    }
    assert.equal(lateEmissions, 0, 'Steady periodic oscillation should be silenced after rhythm-prior lock');
  });

  test('Kill-Switch halts autopilot atomically and command chains support full Undo rollback', async () => {
    const ctrl = new HilbertJepaController();
    let killSwitchCallbackFired = 0;
    let stateVal = 0;

    ctrl.registerCallbacks({
      onKillSwitch: (engaged) => {
        if (engaged) killSwitchCallbackFired += 1;
      },
      executeCommand: async (step) => {
        const prev = stateVal;
        stateVal += 10;
        return {
          summary: `${step.command}:${prev}->${stateVal}`,
          undo: () => {
            stateVal = prev;
          },
        };
      },
    });

    const steps = parseNaturalCommandChain('deploy google willow then run 200k stress then seal zk');
    assert.ok(steps.length >= 3, `Expected >= 3 parsed steps, got ${steps.length}`);
    assert.ok(steps.some((s) => s.command === 'deploy_google_willow_mesh'));
    assert.ok(steps.some((s) => s.command === 'run_stress_audit'));
    assert.ok(steps.some((s) => s.command === 'seal_groth16_receipt'));

    const res = await ctrl.executeCommandChain('Test Multi-Studio Chain', steps, 'chain');
    assert.equal(res.ok, true);
    assert.equal(stateVal, steps.length * 10);

    const undone = ctrl.undoLastMove();
    assert.equal(undone.ok, true);
    assert.equal(stateVal, 0, 'Undo trail must restore prior workspace state in reverse order');

    ctrl.engageKillSwitch();
    assert.equal(ctrl.getSnapshot().killSwitchEngaged, true);
    assert.equal(ctrl.getSnapshot().autopilotEnabled, false);
    assert.equal(killSwitchCallbackFired, 1);

    const blockedAutopilot = await ctrl.executeCommandChain('Autopilot Move', steps.slice(0, 1), 'autopilot');
    assert.equal(blockedAutopilot.ok, false);

    ctrl.resumeFromKillSwitch();
    assert.equal(ctrl.getSnapshot().killSwitchEngaged, false);
  });
});

describe('Google Quantum AI Willow / Sycamore / Bristlecone / Roadmap catalog', () => {
  const EXPECTED_GOOGLE_IDS = [
    'google_willow_105q',
    'google_willow_72q',
    'google_sycamore_70q',
    'google_sycamore_53q',
    'google_bristlecone_72q',
    'google_milestone3_1000q',
    'google_milestone4_10000q',
    'google_milestone6_1m',
  ];

  test('contains all 8 Google Quantum AI processors and ranks them in Pareto circuit scoring', () => {
    const googleSystems = QPU_CATALOG_SYSTEMS.filter((s) => s.providerId === 'google_quantum');
    assert.equal(googleSystems.length, EXPECTED_GOOGLE_IDS.length);
    for (const id of EXPECTED_GOOGLE_IDS) {
      assert.ok(QPU_SYSTEM_BY_ID[id], `Missing Google Quantum AI system ${id}`);
      assert.equal(QPU_SYSTEM_BY_ID[id].vendorName, 'Google Quantum AI');
    }

    const scores = scoreCatalogForCircuit(
      { numQubits: 50, oneQubitGates: 40, twoQubitGates: 80, depth: 24 },
      2048,
      QPU_CATALOG_SYSTEMS,
    );
    const willowScore = scores.find((s) => s.systemId === 'google_willow_105q');
    assert.ok(willowScore, 'Willow 105Q must appear in circuit fit scores');
    assert.equal(willowScore.feasible, true);
    assert.ok(willowScore.successProbability > 0);
  });
});

describe('Server routes: /api/qpu/provider-inquiry & /api/evolution/freewill', () => {
  let baseUrl = '';
  let server: ReturnType<express.Express['listen']>;
  let authToken = '';
  let privateKey: CryptoKey;

  before(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'hilbert-test-key', alg: 'RS256' };
    setFirebaseKeyResolverForTesting(createLocalJWKSet({ keys: [jwk] }));
    const nowSec = Math.floor(Date.now() / 1000);
    authToken = await new SignJWT({
      email: 'hilbert-test@example.com',
      email_verified: true,
      auth_time: nowSec - 10,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'hilbert-test-key' })
      .setIssuer(`https://securetoken.google.com/${firebaseConfig.projectId}`)
      .setAudience(firebaseConfig.projectId)
      .setSubject('hilbert-test-uid')
      .setIssuedAt(nowSec - 10)
      .setExpirationTime(nowSec + 3600)
      .sign(privateKey);

    const app = express();
    app.use(express.json());
    app.use('/api/qpu', createQpuRouter(3000, passThroughLimiter));
    const evolution = createJepaEvolutionSubsystem(passThroughLimiter, passThroughLimiter);
    app.use('/api/evolution', evolution.router);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  test('POST /api/qpu/provider-inquiry validates inputs and returns mailto:wwwourstudio@gmail.com receipt', async () => {
    const badRes = await fetch(`${baseUrl}/api/qpu/provider-inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyName: '',
        contactName: 'Ada',
        contactEmail: 'not-an-email',
        processorName: 'AlphaQ-128',
      }),
    });
    assert.equal(badRes.status, 400);

    const badUrlRes = await fetch(`${baseUrl}/api/qpu/provider-inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyName: 'Helios Quantum Labs',
        contactName: 'Dr. Rivera',
        contactEmail: 'rivera@helios-quantum.example',
        websiteUrl: 'javascript:alert(1)',
        processorName: 'Helios-128',
      }),
    });
    assert.equal(badUrlRes.status, 400);

    const okRes = await fetch(`${baseUrl}/api/qpu/provider-inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyName: 'Helios Quantum Labs',
        contactName: 'Dr. Rivera',
        contactEmail: 'rivera@helios-quantum.example',
        websiteUrl: 'https://helios-quantum.example/api',
        processorName: 'Helios-128 Superconducting',
        modality: 'superconducting',
        availability: 'available_now',
        physicalQubits: 128,
        twoQubitErrorPct: 0.28,
        t1Us: 195,
        nativeGates: 'CZ, PhasedXZ',
        notes: 'Ready for WorkBenchQ REST proxy integration.',
        liveBenchmarkSummary: 'Fit 91/100 · Fidelity 96.4%',
      }),
    });
    assert.equal(okRes.status, 201);
    const data = (await okRes.json()) as {
      ok: boolean;
      receiptId: string;
      contactEmailTarget: string;
      mailtoUrl: string;
      briefText: string;
    };
    assert.equal(data.ok, true);
    assert.match(data.receiptId, /^qpu_inq_/);
    assert.equal(data.contactEmailTarget, 'wwwourstudio@gmail.com');
    assert.ok(data.mailtoUrl.startsWith('mailto:wwwourstudio@gmail.com?'));
    assert.ok(data.briefText.includes('Helios Quantum Labs'));
    assert.ok(data.briefText.includes('Helios-128 Superconducting'));
  });

  test('POST /api/evolution/freewill requires sign-in and enforces strict Free-Will-Only Gate (rejects silent/code-0, accepts codes 1..7)', async () => {
    const unauthRes = await fetch(`${baseUrl}/api/evolution/freewill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seq: 0, emittedCount: 0, sparseIdx: [], packedCodesB64: '' }),
    });
    assert.equal(unauthRes.status, 401);

    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    };

    const silentRes = await fetch(`${baseUrl}/api/evolution/freewill`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        seq: 1,
        emittedCount: 0,
        sparseIdx: [],
        packedCodesB64: '',
      }),
    });
    assert.equal(silentRes.status, 400);
    const silentJson = (await silentRes.json()) as { rejectedReason?: string };
    assert.equal(silentJson.rejectedReason, 'silent_frame_blocked');

    const badCodeBytes = packZepto3BitCodes([3, 0, 5]);
    const zeroCodeRes = await fetch(`${baseUrl}/api/evolution/freewill`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        seq: 2,
        emittedCount: 3,
        sparseIdx: [0, 2, 5],
        packedCodesB64: Buffer.from(badCodeBytes).toString('base64'),
      }),
    });
    assert.equal(zeroCodeRes.status, 400);
    const zeroJson = (await zeroCodeRes.json()) as { rejectedReason?: string };
    assert.equal(zeroJson.rejectedReason, 'silent_code_in_packet');

    const goodBytes = packZepto3BitCodes([2, 6, 4]);
    const okRes = await fetch(`${baseUrl}/api/evolution/freewill`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        seq: 3,
        epsQ15: 220,
        maxDeltaQ15: 2048,
        emittedCount: 3,
        sparseIdx: [0, 1, 4],
        packedCodesB64: Buffer.from(goodBytes).toString('base64'),
        digestHex: 'deadbeef',
        causalTag: 'hilbert_test_spike',
      }),
    });
    assert.equal(okRes.status, 200);
    const okJson = (await okRes.json()) as { ok: boolean; accepted: boolean; emittedCount: number; receiptId: string };
    assert.equal(okJson.ok, true);
    assert.equal(okJson.accepted, true);
    assert.equal(okJson.emittedCount, 3);
    assert.match(okJson.receiptId, /^fw_/);
  });
});
