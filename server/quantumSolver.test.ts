import test from 'node:test';
import assert from 'node:assert/strict';

import {
  simulateQasmStatevector,
  runIterativeQuantumAmplitudeEstimation,
  runQasmRichardsonZne,
  type ParsedQasmOp,
} from '../src/engine/quantumSolver.ts';
import { computeTwoQubitDensitySummary } from '../src/engine/transpiler.ts';

function buildGhzQasm(n: number): string {
  const lines = ['OPENQASM 3.0;', `qubit[${n}] q;`, 'h q[0];'];
  for (let i = 0; i < n - 1; i++) {
    lines.push(`cx q[${i}], q[${i + 1}];`);
  }
  return lines.join('\n');
}

function buildQftOnBasisStateQasm(n: number, basisIndex: number): string {
  const lines = ['OPENQASM 3.0;', `qubit[${n}] q;`];
  // Encode basisIndex with q[0] = MSB
  for (let q = 0; q < n; q++) {
    const bit = 1 << (n - 1 - q);
    if ((basisIndex & bit) !== 0) {
      lines.push(`x q[${q}];`);
    }
  }
  // Standard QFT on big-endian qubit indices q[0..n-1]
  for (let target = 0; target < n; target++) {
    lines.push(`h q[${target}];`);
    for (let ctrl = target + 1; ctrl < n; ctrl++) {
      const k = ctrl - target + 1;
      const angle = (2 * Math.PI) / (1 << k);
      lines.push(`cp(${angle}) q[${ctrl}], q[${target}];`);
    }
  }
  for (let i = 0; i < Math.floor(n / 2); i++) {
    lines.push(`swap q[${i}], q[${n - 1 - i}];`);
  }
  return lines.join('\n');
}

function buildGrover3QubitQasm(iterations: number): string {
  // 3-qubit Grover search marking |111> via exact CCZ (= H q[2]; CCX q[0],q[1],q[2]; H q[2])
  const lines = ['OPENQASM 3.0;', 'qubit[3] q;', 'h q[0]; h q[1]; h q[2];'];
  for (let iter = 0; iter < iterations; iter++) {
    // Oracle marking |111>
    lines.push('h q[2]; ccx q[0], q[1], q[2]; h q[2];');
    // Diffusion operator (2|s><s| - I)
    lines.push('h q[0]; h q[1]; h q[2];');
    lines.push('x q[0]; x q[1]; x q[2];');
    lines.push('h q[2]; ccx q[0], q[1], q[2]; h q[2];');
    lines.push('x q[0]; x q[1]; x q[2];');
    lines.push('h q[0]; h q[1]; h q[2];');
  }
  return lines.join('\n');
}

test('exact GHZ statevector amplitudes match (|0...0> + |1...1>)/sqrt(2) for n=2..5', () => {
  for (const n of [2, 3, 4, 5]) {
    const sim = simulateQasmStatevector(buildGhzQasm(n));
    const dim = 1 << n;
    const invS2 = Math.SQRT1_2;
    assert.equal(sim.numQubits, n);
    assert.equal(sim.dim, dim);
    for (let i = 0; i < dim; i++) {
      const expectedRe = i === 0 || i === dim - 1 ? invS2 : 0;
      assert.ok(
        Math.abs(sim.re[i] - expectedRe) < 1e-12,
        `n=${n} idx=${i} re mismatch: got ${sim.re[i]}, expected ${expectedRe}`,
      );
      assert.ok(Math.abs(sim.im[i]) < 1e-12, `n=${n} idx=${i} im mismatch: got ${sim.im[i]}`);
    }
  }
});

test('exact QFT of basis states |j> matches (1/sqrt(N))*exp(2*pi*i*j*k/N)', () => {
  for (const [n, basisJ] of [
    [3, 5],
    [4, 11],
  ] as const) {
    const sim = simulateQasmStatevector(buildQftOnBasisStateQasm(n, basisJ));
    const dim = 1 << n;
    const norm = 1 / Math.sqrt(dim);
    for (let k = 0; k < dim; k++) {
      const phase = (2 * Math.PI * basisJ * k) / dim;
      const expRe = norm * Math.cos(phase);
      const expIm = norm * Math.sin(phase);
      assert.ok(
        Math.abs(sim.re[k] - expRe) < 1e-11,
        `QFT n=${n} j=${basisJ} k=${k} re: got ${sim.re[k]}, expected ${expRe}`,
      );
      assert.ok(
        Math.abs(sim.im[k] - expIm) < 1e-11,
        `QFT n=${n} j=${basisJ} k=${k} im: got ${sim.im[k]}, expected ${expIm}`,
      );
    }
  }
});

test('exact Grover search success probability matches sin^2((2k+1)*theta) for k=1..3', () => {
  const N = 8; // 3 qubits, 1 marked state |111> (idx 7)
  const theta = Math.asin(1 / Math.sqrt(N));
  for (const k of [1, 2, 3]) {
    const sim = simulateQasmStatevector(buildGrover3QubitQasm(k));
    const exactProb = Math.sin((2 * k + 1) * theta) ** 2;
    assert.ok(
      Math.abs(sim.probs[7] - exactProb) < 1e-12,
      `Grover k=${k} prob mismatch: got ${sim.probs[7]}, expected ${exactProb}`,
    );
  }
});

test('transpiler computeTwoQubitDensitySummary merges with quantumSolver cleanly', () => {
  const bellQasm = 'OPENQASM 3.0;\nqubit[2] q;\nh q[0];\ncx q[0], q[1];';
  const summary = computeTwoQubitDensitySummary(bellQasm);

  assert.equal(summary.purity, 1);
  assert.equal(summary.vonNeumannEntropyBits, 1);
  assert.equal(summary.concurrence, 1);

  const productQasm = 'OPENQASM 3.0;\nqubit[2] q;\nh q[0];\nx q[1];';
  const prod = computeTwoQubitDensitySummary(productQasm);
  assert.equal(prod.vonNeumannEntropyBits, 0);
  assert.equal(prod.concurrence, 0);
});

test('Iterative Quantum Amplitude Estimation (IQAE) converges to exact amplitudes within certified epsilon', () => {
  // 1. Uniform 3-qubit state with 1 marked state => a = 1/8 = 0.125
  const h3: ParsedQasmOp[] = [
    { gate: 'h', targets: [0] },
    { gate: 'h', targets: [1] },
    { gate: 'h', targets: [2] },
  ];
  const res1 = runIterativeQuantumAmplitudeEstimation({
    numQubits: 3,
    statePrepOps: h3,
    isGoodState: (idx) => idx === 5,
    epsilon: 0.015,
    alpha: 0.05,
    seed: 101,
  });
  assert.ok(Math.abs(res1.exactAmplitude - 0.125) < 1e-12);
  assert.ok(res1.withinTolerance, `IQAE 1/8 err=${res1.absError} > eps=${res1.epsilon}`);
  assert.ok(res1.withinConfidenceInterval, 'exact 1/8 must lie inside IQAE interval');

  // 2. Uniform 4-qubit state with 3 marked states => a = 3/16 = 0.1875
  const h4: ParsedQasmOp[] = [
    { gate: 'h', targets: [0] },
    { gate: 'h', targets: [1] },
    { gate: 'h', targets: [2] },
    { gate: 'h', targets: [3] },
  ];
  const res2 = runIterativeQuantumAmplitudeEstimation({
    numQubits: 4,
    statePrepOps: h4,
    isGoodState: (idx) => idx === 2 || idx === 7 || idx === 13,
    epsilon: 0.015,
    alpha: 0.05,
    seed: 202,
  });
  assert.ok(Math.abs(res2.exactAmplitude - 3 / 16) < 1e-12);
  assert.ok(res2.withinTolerance, `IQAE 3/16 err=${res2.absError} > eps=${res2.epsilon}`);
  assert.ok(res2.withinConfidenceInterval, 'exact 3/16 must lie inside IQAE interval');

  // 3. Rotation state ry(2*0.41) q[0] => good state q[0]==1 has exact amplitude sin^2(0.41)
  const thetaTarget = 0.41;
  const rotOps: ParsedQasmOp[] = [
    { gate: 'ry', targets: [0], angle: 2 * thetaTarget, params: [2 * thetaTarget] },
    { gate: 'h', targets: [1] },
  ];
  const res3 = runIterativeQuantumAmplitudeEstimation({
    numQubits: 2,
    statePrepOps: rotOps,
    isGoodState: (idx) => (idx & 2) !== 0, // q[0] is MSB bit 2 for n=2
    epsilon: 0.015,
    alpha: 0.05,
    seed: 303,
  });
  const expectedAmp = Math.sin(thetaTarget) ** 2;
  assert.ok(Math.abs(res3.exactAmplitude - expectedAmp) < 1e-12);
  assert.ok(res3.withinTolerance, `IQAE rot err=${res3.absError} > eps=${res3.epsilon}`);
  assert.ok(res3.withinConfidenceInterval, 'exact sin^2(0.41) must lie inside IQAE interval');
});

test('Richardson ZNE gate folding (lambda=1,3,5) outperforms unmitigated scale-1 circuit', () => {
  const bellQasm = 'OPENQASM 3.0;\nqubit[2] q;\nh q[0];\ncx q[0], q[1];';
  const zne = runQasmRichardsonZne(bellQasm, { err1Q: 0.015, err2Q: 0.045 });
  assert.deepEqual(zne.noiseScaleFactors, [1, 3, 5]);
  assert.equal(zne.foldedGateCounts.scale3, zne.foldedGateCounts.scale1 * 3);
  assert.equal(zne.foldedGateCounts.scale5, zne.foldedGateCounts.scale1 * 5);

  const rawErr = Math.abs(zne.expectationByScale.scale1 - zne.idealExpectationZ);
  const zneErr = Math.abs(zne.extrapolatedExpectationZ - zne.idealExpectationZ);
  assert.ok(
    zneErr < rawErr || zneErr < 1e-3,
    `Expected Richardson ZNE error (${zneErr}) < raw scale-1 error (${rawErr})`,
  );
});
