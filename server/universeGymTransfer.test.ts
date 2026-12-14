import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  CARRY_OVER_WEIGHT,
  carryOverDynamics,
  createDynamicsPredictor,
  updateDynamicsPredictor,
} from '../src/engine/dynamicsPredictor.ts';
import {
  gymKernelProposal,
  parseGymRecord,
  pickGymProposalRun,
  serializeGymRecord,
  summarizeGym,
  transferGainPct,
  type UniverseGymRun,
} from '../src/engine/universeGym.ts';
import { checkKernelProposal, proposalSourceTag } from '../src/engine/kernelsOfTruth.ts';

function trained() {
  let s = createDynamicsPredictor(true);
  for (let t = 0; t < 40; t++) {
    s = updateDynamicsPredictor(s, [Math.round(800 * Math.sin((2 * Math.PI * t) / 12)), 50]);
  }
  return s;
}

function gymRun(over: Partial<UniverseGymRun> = {}): UniverseGymRun {
  return {
    seed: 7,
    code: 'U-000007',
    name: 'Test',
    regime: 'mixed',
    ticks: 24,
    heldOut: false,
    startCurvature: 2,
    endCurvature: 1,
    startFlatnessPct: 40,
    endFlatnessPct: 72.4,
    flatteningPct: 50,
    signature: [0, 1, 0.5],
    ...over,
  } as UniverseGymRun;
}

describe('carry-over predictor', () => {
  test('keeps learned coefficients, damps the evidence and clears history', () => {
    const t = trained();
    const c = carryOverDynamics(t);
    assert.deepEqual(c.coeffs, t.coeffs);
    assert.equal(c.history.length, 0);
    assert.ok(c.samples <= 2);
    assert.ok(Math.abs(c.xty[0] - t.xty[0] * CARRY_OVER_WEIGHT) < 1e-9);
  });

  test('a carried prior forecasts as soon as history refills (no cold restart)', () => {
    let c = carryOverDynamics(trained());
    const before = c.samples;
    c = updateDynamicsPredictor(c, [100, 50]);
    assert.ok(c.samples >= before, 'samples must not reset while history refills');
  });

  test('transfer gain is the % drop in early miss versus cold', () => {
    assert.equal(transferGainPct(10, 8), 20);
    assert.equal(transferGainPct(10, 12), -20);
    assert.equal(transferGainPct(0, 5), 0);
  });

  test('summary reports held-out transfer and wins', () => {
    const runs = [
      gymRun({ seed: 1 }),
      gymRun({ seed: 2, heldOut: true, transferGainPct: 20 }),
      gymRun({ seed: 3, heldOut: true, transferGainPct: -10 }),
    ];
    const s = summarizeGym(runs, []);
    assert.equal(s.heldOutTransferGainPct, 5);
    assert.equal(s.transferWins, 1);
    assert.equal(summarizeGym([gymRun()], []).heldOutTransferGainPct, null);
  });
});

describe('gym record persistence', () => {
  test('round-trips runs and links', () => {
    const runs = [gymRun(), gymRun({ seed: 9, heldOut: true, transferGainPct: 12 })];
    const links = [{ a: 7, b: 9, strength: 0.8 }] as never[];
    const rec = parseGymRecord(serializeGymRecord(runs, links, 123));
    assert.ok(rec);
    assert.equal(rec.savedAt, 123);
    assert.deepEqual(rec.runs, runs);
    assert.deepEqual(rec.links, links);
  });

  test('rejects bad input instead of throwing', () => {
    for (const bad of [null, '', 'not json', '{}', '{"version":2,"runs":[],"links":[]}', '{"version":1,"runs":[{"seed":"x"}],"links":[]}']) {
      assert.equal(parseGymRecord(bad), null, String(bad));
    }
  });
});

describe('Propose as kernel (shared submission path)', () => {
  test('picks the worst held-out universe', () => {
    const runs = [
      gymRun({ seed: 1, endCurvature: 9 }),
      gymRun({ seed: 2, heldOut: true, endCurvature: 1 }),
      gymRun({ seed: 3, heldOut: true, endCurvature: 3 }),
    ];
    assert.equal(pickGymProposalRun(runs)?.seed, 3);
    assert.equal(pickGymProposalRun([gymRun({ seed: 4 })])?.seed, 4);
    assert.equal(pickGymProposalRun([]), null);
  });

  test('builds a proposal the shared validator (and the server) accepts', () => {
    const p = gymKernelProposal(gymRun({ heldOut: true }), { epsQ15: 96, maxDeltaQ15: 384 });
    const checked = checkKernelProposal({ ...p, tags: [proposalSourceTag('universe_gym'), ...p.tags] });
    assert.ok(checked.ok, checked.ok ? '' : checked.error);
    assert.equal(checked.proposal.target.minSilentPct, 78);
    assert.equal(checked.proposal.target.maxEpsQ15, 96);
    assert.ok(checked.proposal.tags.includes('from-universe-gym'));
    assert.ok(checked.proposal.tags.includes('u-000007'));
    // Only the summary leaves the device: no signature, seed list or tile states.
    assert.ok(!('signature' in checked.proposal));
  });

  test('target floor is 50% silent and ceiling 100%', () => {
    const lo = gymKernelProposal(gymRun({ endFlatnessPct: 3 }), { epsQ15: 96, maxDeltaQ15: 384 });
    const hi = gymKernelProposal(gymRun({ endFlatnessPct: 99.5 }), { epsQ15: 96, maxDeltaQ15: 384 });
    assert.equal(lo.target.minSilentPct, 50);
    assert.equal(hi.target.minSilentPct, 100);
  });

  test('validator rejects a bad target', () => {
    const r = checkKernelProposal({ title: 'Valid title', statement: 'A long enough statement.', target: { maxEpsQ15: 0, minSilentPct: 40, minLanes: 1 } });
    assert.equal(r.ok, false);
  });
});
