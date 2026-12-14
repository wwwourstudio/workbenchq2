import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeFreeWillDigestCpu } from '../src/engine/freeWillAndGpuEngine.ts';
import { clampQ15, mixU32 } from '../src/engine/q15.ts';
import type { TileFrame4D } from '../src/types/workbench.ts';

const tiles = Array.from({ length: 40 }, (_, i) => ({
  tileId: i,
  predQ15: ((i * 977) % 20000) - 10000,
  actualQ15: ((i * 1531) % 22000) - 11000,
})) as unknown as TileFrame4D[];
const weights = Array.from({ length: 7 }, (_, i) => (i * 4099) % 3000 - 1500);
const envelope = { epsQ15: 128, maxDeltaQ15: 4096 } as Parameters<typeof computeFreeWillDigestCpu>[2];

test('free-will digest covers every flagged tile, independent of the order the GPU writes them', () => {
  const cpu = computeFreeWillDigestCpu(tiles, weights, envelope, 'lut2_q15');
  // Reference: XOR of mix(index, clamped residual) over all flagged tiles, in reverse order.
  let ref = 0;
  let flagged = 0;
  for (let i = tiles.length - 1; i >= 0; i--) {
    const t = tiles[i];
    const w = weights[i % weights.length];
    const pred = clampQ15(t.predQ15 + (w >= 0 ? 1 : -1) * (Math.abs(w) > 128 ? 1 : 0) * 24, -32768, 32767);
    const res = t.actualQ15 - pred;
    if (Math.abs(res) > envelope.epsQ15) {
      flagged++;
      ref = (ref ^ mixU32(i, clampQ15(res, -envelope.maxDeltaQ15, envelope.maxDeltaQ15) >>> 0)) >>> 0;
    }
  }
  assert.ok(flagged > 16, 'more spikes than the old 16-entry sample');
  assert.equal(cpu.compacted, flagged);
  assert.equal(cpu.suppressed, tiles.length - flagged);
  assert.equal(cpu.xorDigest, ref);
});
