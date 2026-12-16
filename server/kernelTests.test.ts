import test from 'node:test';
import assert from 'node:assert/strict';
import { modelSilentPct, runKernelTests, testableKernels } from '../src/engine/kernelTests.ts';
import type { PublicKernel } from '../src/engine/kernelsOfTruth.ts';
import { hubTotals } from '../src/services/useKernelHub.ts';

function kernel(over: Partial<PublicKernel> & { eps: number; pct: number }): PublicKernel {
  return {
    id: over.id ?? 'k1',
    title: over.title ?? 'test',
    statement: 's',
    domain: over.domain ?? 'q15_world_model',
    status: over.status ?? 'solved',
    fingerprint: null,
    target: null,
    postedBy: 'WorkBenchQ',
    solvedBy: 'Anonymous',
    hunters: 0,
    proof: {
      snark: 'verified',
      checks: { q15: true, guardrail: true, lean: true },
      envelope: { epsQ15: over.eps, maxDeltaQ15: 2048 },
      silentPct: over.pct,
    },
    bounties: [],
    createdAtMs: 0,
    solvedAtMs: 0,
    tags: [],
    license: 'open',
    deadlineMs: null,
  };
}

test('silent share uses the miss at prediction time when present', () => {
  const tiles = [
    { actualQ15: 100, predQ15: 100, missQ15: 500 },
    { actualQ15: 100, predQ15: 90 },
  ];
  assert.equal(modelSilentPct(tiles, 20), 50);
  assert.equal(modelSilentPct([], 20), 0);
});

test('a model passes a kernel when it is at least as quiet at the kernel eps', () => {
  const tiles = [
    { actualQ15: 0, predQ15: 0 },
    { actualQ15: 0, predQ15: 10 },
    { actualQ15: 0, predQ15: 200 },
    { actualQ15: 0, predQ15: 5 },
  ];
  const r = runKernelTests(
    [kernel({ id: 'a', eps: 16, pct: 75 }), kernel({ id: 'b', eps: 8, pct: 75 }), kernel({ id: 'c', eps: 8, pct: 60, status: 'open' })],
    tiles,
    1,
  );
  assert.equal(r.total, 2);
  assert.deepEqual(r.results.map((x) => [x.kernelId, x.modelPct, x.passed]), [
    ['a', 75, true],
    ['b', 50, false],
  ]);
  assert.equal(r.passRatePct, 50);
});

test('only solved Q15 kernels with a regime are testable; no tiles means no pass', () => {
  assert.equal(testableKernels([kernel({ eps: 8, pct: 60, domain: 'lean_proof' })]).length, 0);
  const r = runKernelTests([kernel({ eps: 8, pct: 0 })], []);
  assert.equal(r.passed, 0);
});

test('hubTotals safely handles undefined, null, or non-iterable kernels without throwing', () => {
  const zero = {
    solved: 0,
    open: 0,
    waitingOnDevice: 0,
    openBountyCents: 0,
    openBountyShotsK: 0,
    awardedCents: 0,
  };
  assert.deepEqual(hubTotals(undefined), zero);
  assert.deepEqual(hubTotals(null), zero);
  assert.deepEqual(hubTotals({ kernels: undefined, candidates: undefined }), zero);
  assert.deepEqual(
    hubTotals({
      kernels: {} as unknown as PublicKernel[],
      candidates: 'bad' as unknown as never[],
    }),
    zero,
  );
  assert.deepEqual(
    hubTotals({
      kernels: [
        { ...kernel({ id: 'open-1', eps: 8, pct: 50, status: 'open' }), bounties: undefined as unknown as [] },
      ],
      candidates: [],
    }),
    { ...zero, open: 1 },
  );
  assert.deepEqual(
    hubTotals({
      kernels: new Set([kernel({ id: 'solved-1', eps: 8, pct: 80, status: 'solved' })]),
      candidates: 'not-a-candidate-list' as unknown as never[],
    }),
    { ...zero, solved: 1 },
  );
});
