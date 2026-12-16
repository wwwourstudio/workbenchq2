import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { gateResidual3, type ZeptoEnvelope, type ZeptoTransition } from '../src/engine/zeptoWire.ts';
import { createKernelsRouter, createMemoryKernelStore, newKernel, seedKernels } from './kernelsRouter.ts';
import { createZeptoProver } from './zeptoProver.ts';

/**
 * Kernels of Truth registry against the real Groth16 prover and verifier: a run can only solve or
 * discover a kernel with a receipt that verifies, credit is the solver's choice, and bounties are
 * pledges that never charge anything.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env: ZeptoEnvelope = { maxDeltaQ15: 384, epsQ15: 96 };

/** A window where `silent` of `lanes` lanes are predicted within eps and the rest are far off. */
function window(lanes: number, silent: number, offset = 0, e: ZeptoEnvelope = env): ZeptoTransition[] {
  return Array.from({ length: lanes }, (_, i) => {
    const pred = 1000 + 37 * i + offset;
    const actual = i < silent ? pred + 40 : pred + 900;
    return { pred, actual, code: gateResidual3(pred, actual, e) };
  });
}

describe('Kernels of Truth registry', () => {
  const prover = createZeptoProver(root);
  let base = '';
  let server: ReturnType<express.Express['listen']>;
  let signedIn: string | null = null;

  before(async () => {
    const app = express();
    app.use(
      '/api/kernels',
      createKernelsRouter({
        store: createMemoryKernelStore([
          ...seedKernels(1_000),
          // An easy open kernel at the test envelope, so a 32-lane test window can solve it.
          newKernel(
            {
              id: 'kot-test-silent90-eps96',
              title: '90% silent at ε ≤ 96',
              statement: 'Test target at the default envelope.',
              domain: 'q15_world_model',
              target: { maxEpsQ15: 96, minSilentPct: 90, minLanes: 32 },
              postedBy: 'WorkBenchQ',
              bounties: [
                { id: 'b0', amountCents: 1000, sponsor: 'WorkBenchQ', createdAtMs: 1_000, state: 'pledged', payment: { provider: null, charged: false } },
              ],
            },
            1_000,
          ),
        ]),
        verifier: prover,
        identify: async () => (signedIn ? { uid: signedIn } : null),
        limiter: (_req, _res, next) => next(),
      }),
    );
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/kernels`;
  });
  after(() => {
    server.close();
    prover.close();
  });

  const post = async (url: string, body: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json()) as Record<string, any> };
  };

  async function receiptFor(ts: ZeptoTransition[], seq: number, e: ZeptoEnvelope = env) {
    const r = await prover.prove({ seq, envelope: e, transitions: ts });
    return {
      proof: r.proof,
      publicSignals: r.publicSignals,
      envelope: e,
      seq,
      prevStates: ts.map((t) => t.pred),
      codes: ts.map((t) => t.code),
      checks: { guardrail: true },
    };
  }

  test('lists the seeded open kernels without any user ids', async () => {
    const res = await fetch(base);
    const { kernels } = (await res.json()) as { kernels: Record<string, unknown>[] };
    assert.equal(kernels.length, 4);
    assert.ok(kernels.every((k) => k.status === 'open'));
    const json = JSON.stringify(kernels);
    for (const field of ['solverUid', 'posterUid', 'claimSecretHash', 'hunterSeen', 'receiptDigest']) {
      assert.ok(!json.includes(field), `${field} must not be public`);
    }
  });

  test('hunting marks a kernel in progress', async () => {
    assert.equal((await post('/kot-test-silent90-eps96/hunt', {}, { 'x-wb-session-id': 'session-a' })).status, 401);
    signedIn = 'uid-hunter';
    const { status, data } = await post('/kot-test-silent90-eps96/hunt', {}, { 'x-wb-session-id': 'session-a' });
    assert.equal(status, 200);
    assert.equal(data.kernel.status, 'in_progress');
    assert.equal(data.kernel.hunters, 1);
    signedIn = null;
  });

  test('bounties need sign-in, are range-checked, and are never charged', async () => {
    signedIn = null;
    assert.equal((await post('/kot-test-silent90-eps96/bounties', { amountCents: 5000 })).status, 401);
    signedIn = 'uid-sponsor';
    assert.equal((await post('/kot-test-silent90-eps96/bounties', { amountCents: 50 })).status, 400);
    const ok = await post('/kot-test-silent90-eps96/bounties', { amountCents: 5000, credit: 'username', displayName: 'Ada' });
    assert.equal(ok.status, 201);
    assert.deepEqual(ok.data.bounty.payment, { provider: null, charged: false });
    assert.equal(ok.data.bounty.sponsor, 'Ada');
    assert.equal(ok.data.bounty.state, 'pledged');
    // Compute bounty: shots alone are allowed, and range-checked.
    const shots = await post('/kot-test-silent90-eps96/bounties', { shotsK: 5, lotId: 'lot_abc123' });
    assert.equal(shots.status, 201);
    assert.equal(shots.data.bounty.shotsK, 5);
    assert.equal(shots.data.bounty.lotId, 'lot_abc123');
    assert.equal(shots.data.bounty.amountCents, 0);
    assert.equal((await post('/kot-test-silent90-eps96/bounties', { shotsK: 0 })).status, 400);
    assert.equal((await post('/kot-test-silent90-eps96/bounties', { shotsK: 501 })).status, 400);
    assert.equal((await post('/kot-test-silent90-eps96/bounties', { amountCents: 0 })).status, 400);
    signedIn = null;
  });

  test('a forged receipt solves nothing', async () => {
    signedIn = 'uid-forger';
    const claim = await receiptFor(window(32, 32), 1);
    const forged = [...claim.publicSignals];
    forged[1] = (BigInt(forged[1]) + 1n).toString();
    const res = await post('/claim', { ...claim, publicSignals: forged });
    assert.equal(res.status, 422);
    const listed = (await (await fetch(base)).json()) as { kernels: { status: string }[] };
    assert.ok(listed.kernels.every((k) => k.status !== 'solved'));
    signedIn = null;
  });

  test('a mostly-noisy window is not a kernel', async () => {
    signedIn = 'uid-solver';
    const res = await post('/claim', await receiptFor(window(32, 8), 2));
    assert.equal(res.data.outcome, 'not_a_kernel');
    signedIn = null;
  });

  test('a verified receipt solves the matching open kernel, awards its bounties, and the solver picks credit', async () => {
    signedIn = 'uid-solver';
    const claim = await receiptFor(window(32, 32), 3);
    const res = await post('/claim', claim);
    assert.equal(res.status, 201);
    assert.equal(res.data.outcome, 'solved');
    assert.equal(res.data.kernel.id, 'kot-test-silent90-eps96');
    assert.equal(res.data.kernel.status, 'solved');
    assert.equal(res.data.kernel.solvedBy, 'Anonymous', 'anonymous until the solver chooses');
    assert.equal(res.data.kernel.proof.snark, 'verified');
    assert.ok(res.data.kernel.bounties.every((b: { state: string }) => b.state === 'awarded'));
    assert.equal(res.data.canUseUsername, true);

    // Replaying the same receipt is refused.
    assert.equal((await post('/claim', claim)).status, 409);

    // Someone without the claim secret (and not the solving account) cannot set the credit.
    signedIn = null;
    assert.equal((await post('/kot-test-silent90-eps96/credit', { claimSecret: 'nope', mode: 'anonymous' })).status, 403);
    // A different signed-in user with the secret still cannot put a name on it.
    signedIn = 'uid-other';
    const stolen = await post('/kot-test-silent90-eps96/credit', { claimSecret: res.data.claimSecret, mode: 'username', displayName: 'Mallory' });
    assert.equal(stolen.status, 401);
    signedIn = 'uid-solver';
    const named = await post('/kot-test-silent90-eps96/credit', { claimSecret: res.data.claimSecret, mode: 'username', displayName: 'Nathan' });
    assert.equal(named.data.kernel.solvedBy, 'Nathan');
    const anon = await post('/kot-test-silent90-eps96/credit', { claimSecret: res.data.claimSecret, mode: 'anonymous' });
    assert.equal(anon.data.kernel.solvedBy, 'Anonymous');
    // The solving account can change credit without this browser's claim key (cleared storage, new device).
    const fromAccount = await post('/kot-test-silent90-eps96/credit', { mode: 'username', displayName: 'Nathan' });
    assert.equal(fromAccount.status, 200);
    assert.equal(fromAccount.data.kernel.solvedBy, 'Nathan');
    const mine = (await (await fetch(`${base}/mine`)).json()) as { solved: string[] };
    assert.deepEqual(mine.solved, ['kot-test-silent90-eps96']);
    signedIn = null;

    assert.equal((await post('/kot-test-silent90-eps96/bounties', { amountCents: 5000 }, {})).status, 401);
  });

  test('a regime no kernel targets becomes a new discovered kernel, then is known', async () => {
    signedIn = 'uid-discoverer';
    // At eps 96 the 100%-silent solve above covers every lower bucket, so nothing new is recorded there.
    const covered = await post('/claim', await receiptFor(window(32, 24, 5), 4));
    assert.equal(covered.data.outcome, 'known');
    // eps 64 is tighter than any solved kernel: 24 of 32 silent = 75% is a new kernel in the 70% bucket.
    const tight: ZeptoEnvelope = { maxDeltaQ15: 384, epsQ15: 64 };
    const res = await post('/claim', await receiptFor(window(32, 24, 5, tight), 5, tight));
    assert.equal(res.status, 201);
    assert.equal(res.data.outcome, 'discovered');
    assert.equal(res.data.kernel.fingerprint, 'q15/m384/eps64/silent70');
    assert.equal(res.data.canUseUsername, true, 'signed-in solvers can pick username credit');
    const again = await post('/claim', await receiptFor(window(32, 24, 9, tight), 6, tight));
    assert.equal(again.data.outcome, 'known');
    // 20 of 32 = 62% at the same clamp and eps: the 70% kernel covers it, so it is not a near-duplicate.
    const weaker = await post('/claim', await receiptFor(window(32, 20, 13, tight), 7, tight));
    assert.equal(weaker.data.outcome, 'known');
    assert.equal(weaker.data.kernel.fingerprint, 'q15/m384/eps64/silent70');
    signedIn = null;
  });

  test('seed targets are out of reach of the default envelope', () => {
    for (const k of seedKernels(0)) {
      assert.ok(k.target && k.target.maxEpsQ15 <= 16 && k.target.minLanes === 64 && k.target.minSilentPct >= 85, k.id);
    }
  });

  test('posting an open kernel needs sign-in and a valid target', async () => {
    const body = { title: 'Tight window', statement: 'Keep 95% silent at eps 32 on 64 lanes.', target: { maxEpsQ15: 32, minSilentPct: 95, minLanes: 64 } };
    assert.equal((await post('', body)).status, 401);
    signedIn = 'uid-poster';
    assert.equal((await post('', { ...body, target: { maxEpsQ15: 32, minSilentPct: 10, minLanes: 64 } })).status, 400);
    const ok = await post('', { ...body, credit: 'username', displayName: 'Grace' });
    assert.equal(ok.status, 201);
    assert.equal(ok.data.kernel.postedBy, 'Grace');
    assert.equal(ok.data.kernel.status, 'open');
    signedIn = null;
  });

  test('posting with tags, rights, a deadline and an opening bounty is one step, and nothing is charged', async () => {
    signedIn = 'uid-sponsor-2';
    const body = {
      title: 'Sponsored window',
      statement: 'Keep 93% silent at eps 24 on 64 lanes.',
      target: { maxEpsQ15: 24, minSilentPct: 93, minLanes: 64 },
      tags: ['World Model', 'compression!', 'x'],
      license: 'private_delivery',
      deadlineDays: 30,
      bountyCents: 12_500,
      credit: 'username',
      displayName: 'Lin',
    };
    assert.equal((await post('', { ...body, deadlineDays: 3 })).status, 400);
    assert.equal((await post('', { ...body, bountyCents: 5 })).status, 400);
    const ok = await post('', body);
    assert.equal(ok.status, 201);
    const k = ok.data.kernel;
    assert.deepEqual(k.tags, ['world-model', 'compression']);
    assert.equal(k.license, 'private_delivery');
    assert.ok(k.deadlineMs > Date.now() + 29 * 86_400_000);
    assert.equal(k.bounties.length, 1);
    assert.equal(k.bounties[0].sponsor, 'Lin');
    assert.equal(k.bounties[0].amountCents, 12_500);
    assert.deepEqual(k.bounties[0].payment, { provider: null, charged: false });
    signedIn = null;
  });

  test('kernels stored before tags, rights and deadlines existed list with defaults', async () => {
    const { kernels } = (await (await fetch(base)).json()) as { kernels: Record<string, any>[] };
    const seed = kernels.find((k) => k.id === 'kot-test-silent90-eps96');
    assert.ok(Array.isArray(seed?.tags));
    assert.equal(seed?.license, 'open');
    assert.ok(seed && 'deadlineMs' in seed);
  });
});

describe('Kernels of Truth bounty deadlines', () => {
  test('pledges lapse after an unsolved deadline and no new pledge is taken', async () => {
    const app = express();
    const lapsed = newKernel(
      {
        id: 'kot-lapsed',
        title: 'Lapsed',
        statement: 'Deadline passed.',
        domain: 'q15_world_model',
        target: { maxEpsQ15: 8, minSilentPct: 99, minLanes: 64 },
        deadlineMs: 5_000,
        bounties: [{ id: 'b', amountCents: 900, sponsor: 'Ada', createdAtMs: 1_000, state: 'pledged', payment: { provider: null, charged: false } }],
      },
      1_000,
    );
    app.use(
      '/api/kernels',
      createKernelsRouter({
        store: createMemoryKernelStore([lapsed]),
        verifier: { verify: async () => ({ accepted: false }) } as never,
        identify: async () => ({ uid: 'u' }),
        limiter: (_req, _res, next) => next(),
        now: () => 10_000,
      }),
    );
    const srv = app.listen(0);
    await new Promise((r) => srv.once('listening', r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/kernels`;
    try {
      const { kernels } = (await (await fetch(url)).json()) as { kernels: Record<string, any>[] };
      assert.equal(kernels[0].bounties[0].state, 'refunded');
      const res = await fetch(`${url}/kot-lapsed/bounties`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountCents: 500 }),
      });
      assert.equal(res.status, 409);
    } finally {
      srv.close();
    }
  });

  test('fee split: the platform keeps 10% of a bounty pool, rounded down', async () => {
    const { feeSplit, PLATFORM_FEE_BPS } = await import('../src/engine/paymentsCore.ts');
    const { bountyPayout, totalPledgedCents } = await import('../src/engine/kernelsOfTruth.ts');
    assert.deepEqual(feeSplit(12_345, PLATFORM_FEE_BPS.kernel_bounty), { gross: 12_345, fee: 1_234, net: 11_111 });
    const bounties = [
      { amountCents: 10_000, state: 'awarded' },
      { amountCents: 5_000, state: 'refunded' },
    ] as never;
    assert.equal(totalPledgedCents({ bounties }), 10_000);
    assert.deepEqual(bountyPayout({ bounties }), { gross: 10_000, fee: 1_000, net: 9_000 });
  });
});
