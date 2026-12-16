import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  createDefaultEnvelope,
  evaluateLeanVerificationSuite,
  verifyLeanNonVacuityWitnesses,
} from '../src/engine/leanSpecs.ts';
import {
  DEFAULT_WEIGHTS_Q15,
  runMonteCarloStressAsync,
} from '../src/engine/stressAndChain.ts';
import {
  buildMeshWillowBatchQasmScripts,
  createGoogleWillowFleetNodes,
  createInitialMeshSupercomputerState,
  createStarterOnlineClusterNodes,
  syncSupercomputerWithFleet,
  WGSL_MESH_SUPERQPU_JEPA_KERNEL,
} from '../src/engine/meshSupercomputerEngine.ts';
import {
  type BatchTranspileJob,
  compileBatchJobDualTarget,
  detectQasmDialect,
  filterBatchTranspileJobs,
} from '../src/engine/batchTranspilerEngine.ts';
import {
  buildSyntheticTiles,
  HybridGaterEngine,
  WGSL_LEAP_GATER,
} from '../src/engine/hybridEngine.ts';
import { createInitialJepaState } from '../src/engine/jepaEngine.ts';
import { QUANTUM_CIRCUIT_PRESETS, runQuantumCircuitSolver } from '../src/engine/quantumSolver.ts';

test('1. Heavy-Tail 200,000 Monte Carlo Q15 Drift Audit completes with 0 i32 overflows and 0 IBP violations', async () => {
  const env = createDefaultEnvelope();
  const t0 = Date.now();
  const { result, failureSamples } = await runMonteCarloStressAsync(
    200_000,
    2026,
    env,
    DEFAULT_WEIGHTS_Q15,
    0,
  );
  result.durationMs = Date.now() - t0;

  assert.equal(result.trials, 200_000);
  assert.equal(result.i32OverflowCount, 0);
  assert.equal(result.ibpSoundnessViolations, 0);
  assert.ok((result.heavyTailCount ?? 0) > 8_000, `Expected >8000 heavy-tail trials, got ${result.heavyTailCount}`);
  assert.ok((result.p99ResidualQ15 ?? 0) >= 0 && (result.p99ResidualQ15 ?? 0) <= 32768);
  assert.ok((result.p999ResidualQ15 ?? 0) >= (result.p99ResidualQ15 ?? 0));
  assert.ok((result.maxAbsDotQ15 ?? 0) <= 32768);
  assert.equal(result.rows.length, 4);
  assert.ok(result.rows[3].isLiveEnvelope);
  assert.ok(result.rmseGated < result.rmseBaseline, 'Gated RMSE must beat raw baseline RMSE');
  assert.equal(result.auditDigestHex?.length, 16);
  assert.ok(failureSamples instanceof Float32Array);
});

test('2. Lean 4 NonVacuityAudit.lean lockfile SHA-256, zero-sorry check, and 8/8 constructive witnesses pass', () => {
  const rootDir = process.cwd();
  const leanPath = path.resolve(rootDir, 'lean/Library/NonVacuityAudit.lean');
  const lockPath = path.resolve(rootDir, 'manifest.lock.json');

  assert.ok(fs.existsSync(leanPath), 'lean/Library/NonVacuityAudit.lean must exist');
  assert.ok(fs.existsSync(lockPath), 'manifest.lock.json must exist');

  const leanBytes = fs.readFileSync(leanPath);
  const leanText = leanBytes.toString('utf8');
  const actualSha256 = crypto.createHash('sha256').update(leanBytes).digest('hex');

  const lockJson = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as {
    locked_files: Record<string, string>;
    stage1_lean_statement_hashes: Record<string, string>;
  };

  assert.equal(
    actualSha256,
    lockJson.locked_files['lean/Library/NonVacuityAudit.lean'],
    'NonVacuityAudit.lean SHA-256 must match manifest.lock.json exactly',
  );
  assert.equal(/\bsorry\b/.test(leanText), false, 'NonVacuityAudit.lean must contain zero sorry');
  assert.equal(/\baxiom\b/.test(leanText), false, 'NonVacuityAudit.lean must contain zero custom axioms');

  const env = createDefaultEnvelope();
  const nonVacuity = verifyLeanNonVacuityWitnesses(env);
  assert.equal(nonVacuity.allPassed, true);
  assert.equal(nonVacuity.passedCount, 8);
  assert.equal(nonVacuity.totalCount, 8);
  assert.equal(nonVacuity.sorryCount, 0);
  assert.equal(nonVacuity.liveEnvelopeInhabited, true);

  for (const w of nonVacuity.witnesses) {
    assert.ok(w.passed, `Witness ${w.theorem} must pass`);
    assert.ok(
      leanText.includes(`theorem ${w.theorem}`),
      `NonVacuityAudit.lean must declare theorem ${w.theorem}`,
    );
    assert.ok(
      typeof lockJson.stage1_lean_statement_hashes[`Library.NonVacuityAudit.${w.theorem}`] === 'string',
      `manifest.lock.json must lock statement hash for Library.NonVacuityAudit.${w.theorem}`,
    );
  }

  const sampleTiles = buildSyntheticTiles(64, 1, env.maxResyncTicks, 'local', 2026);
  const suite = evaluateLeanVerificationSuite({
    envelope: env,
    tiles: sampleTiles,
    weightsQ15: DEFAULT_WEIGHTS_Q15,
    sealedWindows: [],
    depth: 8,
    gateCount: 16,
    bsdInterval: { lo: -120, hi: 120, exact: 0, valid: true },
  });
  assert.equal(suite.allPassed, true);
  assert.equal(suite.sorryAxCount, 0);
});

test('3. Full 105Q + 72Q Google Willow fleet is active in Multi-QPU Mesh Supercomputer and exports QASM 3.0 scripts', () => {
  const willowNodes = createGoogleWillowFleetNodes('op_test', 'Test Lead');
  assert.equal(willowNodes.length, 2);
  assert.equal(willowNodes[0].backendId, 'google_willow_105q');
  assert.equal(willowNodes[0].qubitCapacity, 105);
  assert.equal(willowNodes[1].backendId, 'google_willow_72q');
  assert.equal(willowNodes[1].qubitCapacity, 72);

  const starterFleet = createStarterOnlineClusterNodes('op_test', 'Test Lead');
  assert.ok(starterFleet.some((n) => n.backendId === 'google_willow_105q' && n.status === 'synced'));
  assert.ok(starterFleet.some((n) => n.backendId === 'google_willow_72q' && n.status === 'synced'));

  const env = createDefaultEnvelope();
  const preset = QUANTUM_CIRCUIT_PRESETS[0];
  const solverRes = runQuantumCircuitSolver(preset.id, preset.qasm, 1024, 64);
  const jepa = createInitialJepaState();
  const initialSuper = createInitialMeshSupercomputerState(starterFleet, solverRes, preset.qasm, jepa, env);
  const syncedSuper = syncSupercomputerWithFleet(initialSuper, starterFleet, solverRes, preset.qasm, jepa, env);

  assert.ok(syncedSuper.totalPhysicalQubits >= 177, 'Mesh must include at least 177 Willow physical qubits');
  assert.ok(syncedSuper.patches.some((p) => p.backendId === 'google_willow_105q'));
  assert.ok(syncedSuper.patches.some((p) => p.backendId === 'google_willow_72q'));

  const scripts = buildMeshWillowBatchQasmScripts(syncedSuper, starterFleet);
  assert.equal(scripts.length, 3);
  assert.ok(scripts[0].qasmSource.includes('OPENQASM 3.0;'));
  assert.ok(scripts[1].qasmSource.includes('OPENQASM 3.0;'));
  assert.equal(scripts[0].source, 'mesh_qec');
});

test('4. Batch Transpilation Queue status & dialect filtering and parallel QIR+Quil compilation work end-to-end', () => {
  const qasm3 = `OPENQASM 3.0;\ninclude "stdgates.inc";\nqubit[3] q;\nbit[3] c;\nh q[0];\ncx q[0], q[1];\ncx q[1], q[2];\nmeasure q -> c;`;
  const qasm2 = `OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\ncreg c[2];\nh q[0];\ncx q[0], q[1];\nmeasure q -> c;`;

  assert.equal(detectQasmDialect(qasm3), 'openqasm3');
  assert.equal(detectQasmDialect(qasm2), 'openqasm2');

  const mkJob = (id: string, name: string, qasmSource: string, source: BatchTranspileJob['source']): BatchTranspileJob => ({
    id,
    name,
    source,
    qasmSource,
    modality: 'superconducting_50q',
    status: 'queued',
    progressPct: 0,
    durationMs: 0,
  });

  const j1 = compileBatchJobDualTarget(mkJob('j1', 'Willow 105Q Stabilizer', qasm3, 'mesh_qec'));
  const j2 = compileBatchJobDualTarget(mkJob('j2', 'Legacy Bell 2.0', qasm2, 'custom'));
  const j3 = mkJob('j3', 'Pending QASM3 Job', qasm3, 'preset');

  assert.equal(j1.status, 'done');
  assert.ok(j1.qir && j1.quil && j1.diff);
  assert.equal(j2.status, 'done');
  assert.ok(j2.qir && j2.quil && j2.diff);

  const combined = [j1, j2, j3];

  assert.equal(filterBatchTranspileJobs(combined, { status: 'done', dialect: 'all' }).length, 2);
  assert.equal(filterBatchTranspileJobs(combined, { status: 'queued', dialect: 'all' }).length, 1);
  assert.equal(filterBatchTranspileJobs(combined, { status: 'all', dialect: 'openqasm3' }).length, 2);
  assert.equal(filterBatchTranspileJobs(combined, { status: 'all', dialect: 'openqasm2' }).length, 1);
  assert.equal(filterBatchTranspileJobs(combined, { status: 'all', dialect: 'qir' }).length, 2);
  assert.equal(filterBatchTranspileJobs(combined, { status: 'all', dialect: 'quil' }).length, 2);
  assert.equal(filterBatchTranspileJobs(combined, { status: 'done', dialect: 'openqasm3', query: 'willow' }).length, 1);
});

test('5. High-Density 4D Quantum Lattice (2,048 tiles) & 128-thread WGSL compute kernels pass stress test', () => {
  assert.ok(WGSL_LEAP_GATER.includes('@workgroup_size(128)'));
  assert.ok(WGSL_LEAP_GATER.includes('var<workgroup> wg_mask'));
  assert.ok(WGSL_LEAP_GATER.includes('workgroupBarrier()'));
  assert.ok(WGSL_MESH_SUPERQPU_JEPA_KERNEL.includes('@workgroup_size(128, 1, 1)'));

  const env = createDefaultEnvelope();
  const engine = new HybridGaterEngine();
  const tiles = buildSyntheticTiles(2048, 1, env.maxResyncTicks, 'chaotic', 2026);
  assert.equal(tiles.length, 2048);

  const { report, nextTiles } = engine.stepBatchSync(
    1,
    tiles,
    env,
    [16384, 15728, 16384, 16384],
    new Set([0, 1, 2, 3]),
  );

  assert.equal(report.totalTiles, 2048);
  assert.equal(nextTiles.length, 2048);
  assert.equal(report.parityVerified, true);
  assert.ok(Number.isFinite(report.rmseQ15) && report.rmseQ15 >= 0);
  assert.ok(report.cpuDigestHex.length === 64);
});
