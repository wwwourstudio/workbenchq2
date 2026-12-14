import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { TileFrame4D } from '../src/types/workbench.ts';
import {
  applyDynamicsForecast,
  createDynamicsPredictor,
  learnedPeriodTicks,
  updateDynamicsPredictor,
} from '../src/engine/dynamicsPredictor.ts';
import { advanceTilesForTick } from '../src/engine/hybridEngine.ts';
import { applyResidual3, encodeResidual3 } from '../src/engine/q15.ts';
import { generateUniverse } from '../src/engine/universeGym.ts';

function lattice(n: number): TileFrame4D[] {
  return Array.from({ length: n }, (_, i) => ({
    tileId: i,
    coord: [i % 4, Math.floor(i / 4) % 4, Math.floor(i / 16), 0] as [number, number, number, number],
    channelStart: 0,
    channelLen: 1,
    actualQ15: 0,
    predQ15: 0,
    clampedDeltaQ15: 0,
    residualBits3: 0,
    spatialErrQ15: 0,
    temporalDriftQ15: 0,
    ticksSinceAnchor: 0,
    activeBranchId: 0,
    anchorSourceQubit: null,
    status: 'nominal' as const,
  }));
}

/** Gate like the engine: silent inside eps, else move the prediction by the 3-bit residual. */
function step(tiles: TileFrame4D[], eps: number, m: number): TileFrame4D[] {
  return tiles.map((t) => {
    const d = t.actualQ15 - t.predQ15;
    if (Math.abs(d) <= eps) return t;
    return { ...t, predQ15: applyResidual3(t.predQ15, encodeResidual3(Math.max(-m, Math.min(m, d)), m), m) };
  });
}

function run(seed: number, ticks: number, usePredictor: boolean): number[] {
  const u = generateUniverse(seed);
  const laws = { ...u.laws, burstMod: 1000, jitter: 0, coupling: 0 };
  let tiles = lattice(64);
  let pred = createDynamicsPredictor(usePredictor);
  const misses: number[] = [];
  for (let t = 1; t <= ticks; t++) {
    const adv = advanceTilesForTick(tiles, t, u.regime, new Map(), laws);
    const raw = adv.map((x) => x.actualQ15 - x.predQ15);
    const input = applyDynamicsForecast(adv, pred);
    misses.push(input.reduce((a, x) => a + Math.abs(x.actualQ15 - x.predQ15), 0) / input.length);
    tiles = step(input, 96, 384);
    pred = updateDynamicsPredictor(pred, raw);
  }
  return misses;
}

describe('Dynamics predictor', () => {
  test('learns a pure sinusoid exactly and reports its period', () => {
    let s = createDynamicsPredictor(true);
    const w = (2 * Math.PI) / 12;
    for (let t = 0; t < 12; t++) {
      s = updateDynamicsPredictor(s, [0, 1, 2, 3].map((i) => Math.round(Math.sin(w * t + i) * 8000)));
    }
    assert.ok(Math.abs(learnedPeriodTicks(s)! - 12) < 0.5, `period ${learnedPeriodTicks(s)}`);
  });

  test('flattens a universe: late misses far smaller than without it', () => {
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    for (const seed of [7, 42, 0x4f2a9c]) {
      const off = avg(run(seed, 40, false).slice(-10));
      const on = avg(run(seed, 40, true).slice(-10));
      assert.ok(on < off * 0.5, `seed ${seed}: with ${on.toFixed(1)} vs without ${off.toFixed(1)}`);
    }
  });

  test('disabled predictor leaves tiles untouched', () => {
    const tiles = lattice(4);
    assert.equal(applyDynamicsForecast(tiles, createDynamicsPredictor(false)), tiles);
  });
});
