import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import path from 'path';
import { fileURLToPath } from 'url';
import { clampQ15 } from '../src/engine/q15.ts';
import { buildWindowInput, gateResidual3, ZEPTO_WINDOW, type ZeptoTransition } from '../src/engine/zeptoWire.ts';
import { createZeptoProver, ZeptoBusyError } from './zeptoProver.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { maxDeltaQ15: 512, epsQ15: 24 };

/** A sender tracking a drifting signal: every lane advances on the decoded residual only. */
function senderWindow(start: number[], tick: number): { ts: ZeptoTransition[]; preds: number[] } {
  const ts = start.map((pred, i) => {
    const actual = clampQ15(Math.round(9000 * Math.sin((tick + i) / 7) + 700 * Math.cos(i * tick)));
    return { pred, actual, code: gateResidual3(pred, actual, env) };
  });
  return { ts, preds: start };
}

describe('Zeptoverse 3-bit wire: Groth16 window receipts', () => {
  const prover = createZeptoProver(root);
  after(() => prover.close());

  test('artifacts are present', () => {
    assert.equal(prover.available, true, 'run scripts/build_zepto_circuit.sh');
  });

  test('witness builder refuses a code the codec would not emit, naming the lane', () => {
    const { ts } = senderWindow(Array(8).fill(0), 3);
    const lane = ts.findIndex((t) => t.code !== 0);
    assert.ok(lane >= 0);
    const bad = ts.map((t, i) => (i === lane ? { ...t, code: t.code === 7 ? 1 : 7 } : t));
    assert.throws(() => buildWindowInput(bad, env, 0, 1n), new RegExp(`transition ${lane}`));
    const silentButFar = ts.map((t, i) => (i === lane ? { ...t, code: 0 } : t));
    assert.throws(() => buildWindowInput(silentButFar, env, 0, 1n), /transition/);
  });

  test('a window proves, a receiver with only the packets accepts it, and the next window chains', async () => {
    let states = Array(ZEPTO_WINDOW).fill(0) as number[];
    let lastNextCommit: string | null = null;
    for (let seq = 0; seq < 2; seq++) {
      const { ts } = senderWindow(states, seq * 5 + 1);
      const res = await prover.prove({ seq, envelope: env, transitions: ts });
      assert.equal(res.publicSignals.length, 7);
      const check = await prover.verify({
        proof: res.proof,
        publicSignals: res.publicSignals,
        envelope: env,
        seq,
        prevStates: states,
        codes: ts.map((t) => t.code),
      });
      assert.deepEqual(
        { ...check, next: undefined },
        { proofValid: true, envelopeMatches: true, codesMatch: true, prevMatches: true, nextMatches: true, accepted: true, next: undefined },
      );
      if (lastNextCommit) assert.equal(res.publicSignals[0], lastNextCommit, 'prevCommit chains to the last nextCommit');
      lastNextCommit = res.publicSignals[1];
      states = check.next;

      if (seq === 0) {
        // Tamper with a public signal: the pairing check fails.
        const forged = [...res.publicSignals];
        forged[1] = (BigInt(forged[1]) + 1n).toString();
        const t = await prover.verify({ ...res, publicSignals: forged, envelope: env, seq, prevStates: ts.map((x) => x.pred), codes: ts.map((x) => x.code) });
        assert.equal(t.proofValid, false);
        assert.equal(t.accepted, false);
        // A valid proof replayed against a different packet stream is refused.
        const codes = ts.map((x) => x.code);
        codes[0] = codes[0] === 4 ? 5 : 4;
        const r = await prover.verify({ ...res, envelope: env, seq, prevStates: ts.map((x) => x.pred), codes });
        assert.equal(r.proofValid, true);
        assert.equal(r.codesMatch, false);
        assert.equal(r.accepted, false);
        // ...and against the wrong sequence number.
        const s = await prover.verify({ ...res, envelope: env, seq: seq + 9, prevStates: ts.map((x) => x.pred), codes: ts.map((x) => x.code) });
        assert.equal(s.accepted, false);
      }
    }
  });

  test('over capacity, windows are refused instead of queued', async () => {
    const small = createZeptoProver(root, { maxQueued: 0 });
    const { ts } = senderWindow(Array(4).fill(0), 2);
    const first = small.prove({ seq: 0, envelope: env, transitions: ts });
    await assert.rejects(small.prove({ seq: 1, envelope: env, transitions: ts }), ZeptoBusyError);
    await first;
    small.close();
  });
});
