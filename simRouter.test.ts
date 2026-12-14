import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { StabilizerTableau } from '../src/engine/stabilizerSim.ts';
import { MatrixProductState, mpsGateMatrix } from '../src/engine/mpsSim.ts';
import {
  ROUTER_EXAMPLES,
  isCliffordOp,
  mulberry32,
  parseRouterCircuit,
  planTiling,
  routeCircuit,
  runDense,
  sampleStabilizer,
  type RouterOp,
} from '../src/engine/simRouter.ts';

const CLIFFORD_1Q = ['h', 's', 'sdg', 'x', 'y', 'z', 'sx'];
const CLIFFORD_2Q = ['cx', 'cz', 'swap'];

function randomOps(n: number, count: number, seed: number, clifford: boolean): RouterOp[] {
  const rnd = mulberry32(seed);
  const ops: RouterOp[] = [];
  for (let g = 0; g < count; g++) {
    if (rnd() < 0.5) {
      const pool = clifford ? [...CLIFFORD_1Q, 'rx', 'ry', 'rz'] : ['h', 't', 'rx', 'ry', 's', 'sx', 'tdg'];
      const gate = pool[Math.floor(rnd() * pool.length)];
      const angle = clifford ? (Math.floor(rnd() * 4) * Math.PI) / 2 : rnd() * 3;
      ops.push({ gate, qubits: [Math.floor(rnd() * n)], angle });
    } else {
      const a = Math.floor(rnd() * n);
      let b = Math.floor(rnd() * n);
      if (a === b) b = (a + 1) % n;
      const pool = clifford ? CLIFFORD_2Q : [...CLIFFORD_2Q, 'crz', 'cp'];
      ops.push({ gate: pool[Math.floor(rnd() * pool.length)], qubits: [a, b], angle: rnd() * 3 });
    }
  }
  return ops;
}

/** Bitstring (qubit 0 last) → index with bit j = qubit j, matching runDense. */
const toIndex = (bits: string) => parseInt(bits, 2);

describe('Clifford fast path: stabilizer tableau', () => {
  test('Bell pair outcomes are always equal, and X makes a deterministic 1', () => {
    const rnd = mulberry32(1);
    for (let shot = 0; shot < 50; shot++) {
      const t = new StabilizerTableau(2);
      t.h(0);
      t.cx(0, 1);
      assert.equal(t.isDeterministic(0), false);
      const a = t.measure(0, rnd);
      assert.equal(t.isDeterministic(1), true);
      assert.equal(t.measure(1, rnd), a);
    }
    const x = new StabilizerTableau(3);
    x.x_(2);
    x.h(1);
    x.h(1);
    assert.equal(x.measure(2), 1);
    assert.equal(x.measure(1), 0);
  });

  test('random Clifford circuits match the exact statevector: same support, uniform over 2^k outcomes', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const n = 6;
      const ops = randomOps(n, 40, seed, true);
      assert.ok(ops.every(isCliffordOp));
      const qubits = [...Array(n).keys()];
      const probs = runDense(qubits, ops);
      const support = [...probs].filter((p) => p > 1e-9);
      const route = routeCircuit(
        `qubit[${n}] q;\n` +
          ops.map((op) => `${op.gate}${op.angle !== undefined && /^r/.test(op.gate) ? `(${op.angle})` : ''} ${op.qubits.map((q) => `q[${q}]`).join(', ')};`).join('\n') +
          // touch every qubit so they land in one report
          `\n${qubits.map((q) => `id q[${q}];`).join('\n')}`,
        { shots: 10 },
      );
      assert.ok(route.components.every((c) => c.route === 'stabilizer'));
      // Tableau on the whole register, compared outcome by outcome.
      const tab = new StabilizerTableau(n);
      for (const op of ops) {
        const t = tab as unknown as Record<string, (a: number, b?: number) => void>;
        const k = op.angle !== undefined ? Math.round(op.angle / (Math.PI / 2)) % 4 : 0;
        const q = op.qubits[0];
        switch (op.gate) {
          case 'x': t.x_(q); break;
          case 'z': t.zGate(q); break;
          case 'sx': tab.h(q); tab.s(q); tab.h(q); break;
          case 'rz': for (let i = 0; i < k; i++) tab.s(q); break;
          case 'rx': tab.h(q); for (let i = 0; i < k; i++) tab.s(q); tab.h(q); break;
          case 'ry': tab.sdg(q); tab.h(q); for (let i = 0; i < k; i++) tab.s(q); tab.h(q); tab.s(q); break;
          default: t[op.gate](q, op.qubits[1]);
        }
      }
      const { samples, entropyBits } = sampleStabilizer(tab, 400, mulberry32(seed));
      assert.equal(2 ** entropyBits, support.length, `seed ${seed}: support size`);
      for (const p of support) assert.ok(Math.abs(p - 1 / support.length) < 1e-9, `seed ${seed}: uniform`);
      for (const s of samples) assert.ok(probs[toIndex(s)] > 1e-9, `seed ${seed}: sampled an impossible outcome ${s}`);
    }
  });

  test('a 1,000-qubit GHZ state runs in the browser budget and only gives all-0 or all-1', () => {
    const start = Date.now();
    const report = routeCircuit(ROUTER_EXAMPLES.find((e) => e.id === 'ghz1000')!.qasm, { shots: 64 });
    const elapsed = Date.now() - start;
    assert.equal(report.numQubits, 1000);
    const c = report.components[0];
    assert.equal(c.route, 'stabilizer');
    assert.equal(c.entropyBits, 1);
    assert.equal(c.shotsRun, 64);
    for (const o of c.topOutcomes!) assert.ok(/^0+…0+ \(1000\)$/.test(o.bits) || /^1+…1+ \(1000\)$/.test(o.bits), o.bits);
    assert.ok(elapsed < 5000, `took ${elapsed} ms`);
  });
});

describe('Chain tiles: matrix product state', () => {
  test('random non-Clifford circuits (with long-range gates) match the exact statevector', () => {
    for (const seed of [3, 8, 21]) {
      const n = 6;
      const ops = randomOps(n, 50, seed, false);
      const probs = runDense([...Array(n).keys()], ops);
      const mps = new MatrixProductState(n, 64);
      for (const op of ops) {
        const g = mpsGateMatrix(op.gate, op.angle ?? 0)!;
        if (op.qubits.length === 1) mps.apply1(op.qubits[0], g);
        else mps.apply2(op.qubits[0], op.qubits[1], g);
      }
      assert.equal(mps.discardedWeight, 0);
      const shots = 60000;
      const counts = new Float64Array(1 << n);
      for (const s of mps.sample(shots, mulberry32(seed))) counts[toIndex(s)]++;
      let tv = 0;
      for (let i = 0; i < counts.length; i++) tv += Math.abs(counts[i] / shots - probs[i]);
      assert.ok(tv / 2 < 0.03, `seed ${seed}: total variation ${tv / 2}`);
    }
  });

  test('a 6×6 grid (36 qubits, 1 TB as a statevector) runs exactly on tiles', () => {
    const report = routeCircuit(ROUTER_EXAMPLES.find((e) => e.id === 'grid36')!.qasm, { shots: 32 });
    const c = report.components[0];
    assert.equal(c.route, 'tiled');
    assert.equal(c.executed, true);
    assert.equal(c.discardedWeight, 0);
    assert.equal(c.shotsRun, 32);
  });
});

describe('Router: parse, split, plan, route', () => {
  test('parser has no 10-qubit cap and unrolls nested loops that use the outer variable', () => {
    const p = parseRouterCircuit(`OPENQASM 3.0;
qubit[30] a;
qreg b[5];
h a;
for uint i in [0:3] { for uint j in [i+1:4] { cz b[i], b[j]; } }
cx a[29], b[4];`);
    assert.equal(p.numQubits, 35);
    assert.equal(p.ops.filter((o) => o.gate === 'h').length, 30);
    assert.equal(p.ops.filter((o) => o.gate === 'cz').length, 10);
    assert.deepEqual(p.ops.at(-1)!.qubits, [29, 34]);
    assert.deepEqual(p.warnings, []);
  });

  test('the mixed batch splits into exact browser parts and one QPU part', () => {
    const report = routeCircuit(ROUTER_EXAMPLES.find((e) => e.id === 'mixed')!.qasm, { shots: 100 });
    const routes = report.components.map((c) => `${c.route}:${c.qubits.length}`).sort();
    assert.deepEqual(routes, ['dense:12', 'qpu:40', 'stabilizer:500']);
    assert.equal(report.qpuQubits, 40);
    assert.equal(report.browserQubits, 512);
    assert.equal(report.qpuShots, 100);
    assert.ok(report.browserSharePct > 90);
  });

  test('planner: a chain keeps borders thin, an all-to-all scrambler is not feasible in any geometry', () => {
    const chain = parseRouterCircuit(`qubit[50] q;\nfor uint i in [0:48] { cx q[i], q[i+1]; }`);
    const plan = planTiling([...Array(50).keys()], chain.ops);
    assert.equal(plan.chainBorderBits, 1);
    assert.ok(plan.feasible);
    const all = parseRouterCircuit(`qubit[40] q;\nfor uint i in [0:38] { for uint j in [i+1:39] { crz(0.3) q[i], q[j]; } }`);
    const bad = planTiling([...Array(40).keys()], all.ops);
    assert.equal(bad.feasible, false);
  });

  test('a 500-qubit random graph state gets every requested shot, with 500 random bits', () => {
    const report = routeCircuit(ROUTER_EXAMPLES.find((e) => e.id === 'mixed')!.qasm, { shots: 1024 });
    const stab = report.components.find((c) => c.route === 'stabilizer')!;
    assert.equal(stab.qubits.length, 500);
    assert.equal(stab.entropyBits, 500);
    assert.equal(stab.shotsRun, 1024);
    assert.ok(!report.warnings.some((w) => /sampled/.test(w)));
  });

  test('u3 and u2 are rewritten into rotations: a u3 that is really H stays on the exact Clifford path', () => {
    const r = routeCircuit(`qubit[300] q;\nu3(pi/2, 0, pi) q[0];\nfor uint i in [0:298] { cx q[i], q[i+1]; }`, { shots: 64 });
    assert.equal(r.components[0].route, 'stabilizer');
    assert.equal(r.components[0].entropyBits, 1);
    // A generic u3 matches the statevector of rz·ry·rz.
    const p = parseRouterCircuit('qubit[1] q;\nu3(0.7, 0.2, -1.1) q[0];');
    assert.deepEqual(p.ops.map((o) => o.gate), ['rz', 'ry', 'rz']);
    const probs = runDense([0], p.ops);
    assert.ok(Math.abs(probs[1] - Math.sin(0.35) ** 2) < 1e-12);
  });

  test('mid-circuit measurement, reset and if send only the affected part to the QPU', () => {
    const r = routeCircuit(`qubit[4] q;\nbit[4] c;\nh q[0];\ncx q[0], q[1];\nc[0] = measure q[0];\nx q[0];\nh q[2];\ncx q[2], q[3];`, { shots: 16 });
    const byQubit = new Map(r.components.map((c) => [c.qubits[0], c.route]));
    assert.equal(byQubit.get(0), 'qpu');
    assert.equal(byQubit.get(2), 'stabilizer');
    assert.ok(r.warnings.some((w) => /mid-circuit/.test(w)));
    // Measuring only at the end is fine.
    const end = routeCircuit(`qubit[2] q;\nh q[0];\ncx q[0], q[1];\nmeasure q[0] -> c[0];\nmeasure q[1] -> c[1];`);
    assert.equal(end.components[0].route, 'stabilizer');
  });

  test('a fully Clifford batch bills no QPU shots', () => {
    const report = routeCircuit(`qubit[200] q;\nh q;\nfor uint i in [0:198] { cz q[i], q[i+1]; }`, { shots: 50 });
    assert.equal(report.qpuShots, 0);
    assert.equal(report.naiveQpuShots, 50);
  });
});
