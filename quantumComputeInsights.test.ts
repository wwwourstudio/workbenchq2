import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildCircuitStepTrace,
  profileCircuit,
  scoreCatalogForCircuit,
} from '../src/engine/quantumComputeInsights.ts';
import { runMeshChaosDrill } from '../src/engine/meshChaosDrill.ts';
import {
  createInitialMeshSupercomputerState,
  createStarterOnlineClusterNodes,
} from '../src/engine/meshSupercomputerEngine.ts';
import { createInitialJepaState } from '../src/engine/jepaEngine.ts';
import { runQuantumCircuitSolver } from '../src/engine/quantumSolver.ts';
import { QPU_CATALOG_SYSTEMS } from '../src/engine/qpuCatalogAndPricing.ts';
import { ENVELOPE_PRESETS } from '../src/engine/leanSpecs.ts';

const BELL = 'OPENQASM 3.0;\nqubit[2] q;\nh q[0];\ncx q[0], q[1];';

test('step trace walks a Bell circuit from |00> to an entangled pair', () => {
  const trace = buildCircuitStepTrace(BELL);
  assert.equal(trace.totalSteps, 2);
  assert.equal(trace.snapshots.length, 3);
  assert.equal(trace.snapshots[0].topStates[0].bitstring, '00');
  assert.ok(Math.abs(trace.snapshots[0].topStates[0].probability - 1) < 1e-9);
  assert.equal(trace.snapshots[0].entanglement, 0);
  const last = trace.snapshots[2];
  const bits = last.topStates.map((s) => s.bitstring).sort();
  assert.deepEqual(bits, ['00', '11']);
  assert.ok(last.entanglement > 0.9, `expected maximal entanglement, got ${last.entanglement}`);
});

test('catalog scoring ranks lower error higher and marks a Pareto frontier', () => {
  const profile = profileCircuit(BELL);
  assert.equal(profile.twoQubitGates, 1);
  assert.equal(profile.oneQubitGates, 1);
  const scores = scoreCatalogForCircuit(profile, 1000, QPU_CATALOG_SYSTEMS);
  assert.equal(scores.length, QPU_CATALOG_SYSTEMS.length);
  assert.ok(scores.some((s) => s.onFrontier));
  for (const s of scores) {
    assert.ok(s.successProbability > 0 && s.successProbability <= 1);
    if (s.onFrontier) assert.ok(s.feasible);
  }
  const byId = new Map(QPU_CATALOG_SYSTEMS.map((sys) => [sys.id, sys]));
  const sorted = [...scores].sort(
    (a, b) => byId.get(a.systemId)!.twoQubitErrorPct - byId.get(b.systemId)!.twoQubitErrorPct,
  );
  assert.ok(sorted[0].successProbability >= sorted[sorted.length - 1].successProbability);
});

test('chaos drill is deterministic for a seed and reports a grade', () => {
  const nodes = createStarterOnlineClusterNodes();
  const jepa = createInitialJepaState();
  const qasm = 'OPENQASM 3.0;\nqubit[4] q;\nh q[0];\ncx q[0], q[1];\ncx q[2], q[3];';
  const solver = runQuantumCircuitSolver('t', qasm, 256, 16);
  const env = { ...ENVELOPE_PRESETS.balanced, envelopeHash: 'test' } as unknown as Parameters<
    typeof createInitialMeshSupercomputerState
  >[4];
  const initial = createInitialMeshSupercomputerState(nodes, solver, qasm, jepa, env);
  const a = runMeshChaosDrill(initial, nodes, jepa, { rounds: 12, intensity: 'storm', seed: 7 });
  const b = runMeshChaosDrill(initial, nodes, jepa, { rounds: 12, intensity: 'storm', seed: 7 });
  assert.deepEqual(a, b);
  if (initial.patches.length > 0) {
    assert.equal(a.rounds.length, 12);
    assert.ok(a.totalFaults >= 12);
  }
  assert.ok(['A', 'B', 'C', 'D', 'F'].includes(a.grade));
  assert.ok(a.survivalPct >= 0 && a.survivalPct <= 100);
});
