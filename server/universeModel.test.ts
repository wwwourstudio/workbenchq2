import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { TileFrame4D } from '../src/types/workbench.ts';
import {
  computeSurpriseField,
  decodeFreeWillFrame,
  encodeFreeWillFrame,
  freeWillFrameBytes,
  linkBlackHoles,
  linkUniverses,
  pearson,
  spatialNeighbourPairs,
  surpriseTargetIds,
} from '../src/engine/surpriseSpacetime.ts';
import {
  formatUniverseCode,
  generateUniverse,
  gymSeeds,
  parseUniverseCode,
  summarizeGym,
} from '../src/engine/universeGym.ts';
import { advanceTilesForTick } from '../src/engine/hybridEngine.ts';
import { computeReggeCurvature } from '../src/engine/formalMath.ts';

function grid(side: number, miss: (i: number) => number): TileFrame4D[] {
  const tiles: TileFrame4D[] = [];
  for (let i = 0; i < side * side * side; i++) {
    tiles.push({
      tileId: i,
      coord: [i % side, Math.floor(i / side) % side, Math.floor(i / (side * side)), 0],
      channelStart: 0,
      channelLen: 1,
      actualQ15: 1000 + miss(i),
      predQ15: 1000,
      clampedDeltaQ15: 0,
      residualBits3: 0,
      spatialErrQ15: 0,
      temporalDriftQ15: 0,
      ticksSinceAnchor: 0,
      activeBranchId: 0,
      anchorSourceQubit: null,
      status: 'nominal',
    });
  }
  return tiles;
}

describe('Surprise Spacetime', () => {
  test('a perfectly predicted lattice is flat', () => {
    const f = computeSurpriseField(grid(4, () => 0), [], 96);
    assert.equal(f.meanCurvature, 0);
    assert.equal(f.flatnessPct, 100);
    assert.equal(f.hotspots.length, 0);
    // 4x4x4 grid: 3 * 4 * 4 * 3 neighbour pairs
    assert.equal(f.linkCount, 144);
  });

  test('curvature tracks prediction error and finds the black hole', () => {
    const f = computeSurpriseField(grid(4, (i) => (i === 21 ? 960 : 0)), [], 96);
    assert.ok(f.meanCurvature > 0);
    assert.equal(f.hotspots[0].tileId, 21);
    assert.equal(f.hotspots[0].surprise, 10);
    assert.ok(f.flatnessPct < 100);
  });

  test('covers the whole lattice, not just the first 32 tiles', () => {
    const tiles = grid(6, (i) => (i === 200 ? 960 : 0));
    const f = computeSurpriseField(tiles, [], 96);
    assert.equal(f.hotspots[0].tileId, 200);
    assert.equal(spatialNeighbourPairs(tiles).length, 3 * 6 * 6 * 5);
  });

  test('Regge report is the surprise field and links to anchors are wormholes', () => {
    const tiles = grid(4, (i) => (i === 0 ? 480 : 0));
    const r = computeReggeCurvature(tiles, [0], 500, 96);
    assert.equal(r.flatnessPct, computeSurpriseField(tiles, [0], 96).flatnessPct);
    assert.equal(r.strutRicciValues[0].kind, 'wormhole');
    assert.ok(r.zenoAdmissible);
  });

  test('after a step, the miss at prediction time still counts', () => {
    // Stepped tile: prediction already corrected, clampedDelta keeps what the model missed.
    const tiles = grid(2, () => 0);
    tiles[3] = { ...tiles[3], clampedDeltaQ15: -384 };
    const f = computeSurpriseField(tiles, [], 96);
    assert.equal(f.hotspots[0].tileId, 3);
    assert.equal(f.hotspots[0].surprise, 4);
    assert.equal(encodeFreeWillFrame(tiles, 96, 384).idx.length, 1);
  });

  test('surprise curriculum picks the worst-predicted tiles', () => {
    const ids = surpriseTargetIds(grid(4, (i) => (i < 8 ? 500 + i : 0)), 0.125);
    assert.deepEqual([...ids].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('Predictive free will frames', () => {
  test('known tiles cost nothing; unpredicted tiles become 3-bit codes', () => {
    const tiles = grid(4, (i) => (i % 16 === 0 ? 384 : i % 2 === 0 ? 50 : 0));
    const frame = encodeFreeWillFrame(tiles, 96, 384);
    assert.equal(frame.idx.length, 4);
    assert.ok(frame.codes.every((c) => c >= 1 && c <= 7));
    const dense = decodeFreeWillFrame(frame);
    assert.equal(dense.length, 64);
    assert.equal(dense[0], 4); // decoded +384 / eps 96
    assert.equal(dense[2], 0); // within eps: silent
    const bytes = freeWillFrameBytes(frame);
    assert.ok(bytes.sparse < bytes.dense / 10);
  });
});

describe('ER=EPR links', () => {
  test('pearson basics', () => {
    assert.equal(Number(pearson([1, 2, 3, 4], [2, 4, 6, 8]).toFixed(6)), 1);
    assert.equal(Number(pearson([1, 2, 3, 4], [8, 6, 4, 2]).toFixed(6)), -1);
    assert.equal(pearson([1, 1, 1], [1, 2, 3]), 0);
  });

  test('black holes that surprise together are linked, independent ones are not', () => {
    const tiles = grid(2, () => 0);
    const frames = [0, 1, 2, 3, 4, 5].map((k) => {
      const f = new Array(8).fill(0);
      f[0] = k % 2 ? 3 : 1;
      f[5] = k % 2 ? 2.9 : 1.1;
      f[7] = [1, 1, 4, 4, 1, 4][k];
      return f;
    });
    const links = linkBlackHoles(frames, tiles, [0, 5, 7]);
    assert.equal(links.length, 1);
    assert.deepEqual([links[0].tileA, links[0].tileB], [0, 5]);
  });

  test('universes with the same surprise map are linked', () => {
    const a = [0, 0, 3, 0, 1, 0];
    const links = linkUniverses([
      { seed: 1, signature: a },
      { seed: 2, signature: a.map((x) => x * 2) },
      { seed: 3, signature: [1, 0, 0, 2, 0, 0] },
    ]);
    assert.equal(links.length, 1);
    assert.deepEqual([links[0].seedA, links[0].seedB], [1, 2]);
  });
});

describe('Universe Gym', () => {
  test('same seed, same universe; codes round-trip', () => {
    const u = generateUniverse(0x4f2a9c);
    assert.deepEqual(generateUniverse(0x4f2a9c), u);
    assert.equal(u.code, 'U-4F2A9C');
    assert.equal(parseUniverseCode('U-4F2A9C'), 0x4f2a9c);
    assert.equal(parseUniverseCode('4f2a9c'), 0x4f2a9c);
    assert.equal(parseUniverseCode('12345'), 12345);
    assert.equal(parseUniverseCode('not a seed'), null);
    assert.equal(formatUniverseCode(255), 'U-0000FF');
    assert.notDeepEqual(generateUniverse(1).laws, generateUniverse(2).laws);
  });

  test('every 4th gym universe is held out, deterministically', () => {
    const seeds = gymSeeds(7, 8);
    assert.deepEqual(seeds, gymSeeds(7, 8));
    assert.deepEqual(seeds.map((s) => s.heldOut), [false, false, false, true, false, false, false, true]);
  });

  test('universe laws change the tile dynamics and stay deterministic', () => {
    const base = grid(4, () => 0);
    const u = generateUniverse(42);
    const a = advanceTilesForTick(base, 5, u.regime, new Map(), u.laws);
    const b = advanceTilesForTick(base, 5, u.regime, new Map(), u.laws);
    const def = advanceTilesForTick(base, 5, u.regime, new Map());
    assert.deepEqual(a, b);
    assert.notDeepEqual(
      a.map((t) => t.actualQ15),
      def.map((t) => t.actualQ15),
    );
  });

  test('summary separates training and held-out universes', () => {
    const run = (seed: number, heldOut: boolean, start: number, end: number) => ({
      seed,
      code: formatUniverseCode(seed),
      name: 'x',
      regime: 'balanced' as const,
      ticks: 12,
      heldOut,
      startCurvature: start,
      endCurvature: end,
      startFlatnessPct: 0,
      endFlatnessPct: 0,
      flatteningPct: ((start - end) / start) * 100,
      signature: [],
    });
    const s = summarizeGym([run(1, false, 2, 1), run(2, false, 4, 1), run(3, true, 1.5, 1.2)]);
    assert.equal(s.trained, 2);
    assert.equal(s.heldOut, 1);
    assert.equal(s.trainStartCurvature, 3);
    assert.equal(s.heldOutStartCurvature, 1.5);
    assert.equal(s.meanFlatteningPct, 62.5);
    assert.equal(s.hardest?.seed, 3);
  });
});
