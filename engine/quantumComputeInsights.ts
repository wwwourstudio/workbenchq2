/**
 * Quantum Compute insights shared by the Hardware, Compiler and 4D Lattice pages.
 *
 * - scoreCatalogForCircuit: projects the composer circuit onto every catalog QPU
 *   (estimated success probability, cost per run, good shots per dollar) and marks
 *   the cost/fidelity Pareto frontier.
 * - buildCircuitStepTrace: replays the circuit column by column through the exact
 *   statevector solver so the Compiler can scrub through intermediate states.
 */
import type { CircuitGateOp, QpuCatalogSystem, QubitBlochState } from '../types/workbench';
import { gridToOpenQasm, parseQasmToGrid } from './transpiler';
import { runQuantumCircuitSolver } from './quantumSolver';

const TWO_QUBIT_KINDS = new Set(['CX', 'CZ', 'SWAP', 'CP', 'Rxx', 'Ryy', 'Rzz']);
const THREE_QUBIT_KINDS = new Set(['CCX', 'CSWAP']);

export interface CircuitResourceProfile {
  numQubits: number;
  oneQubitGates: number;
  twoQubitGates: number;
  depth: number;
}

export function profileCircuit(qasmSource: string): CircuitResourceProfile {
  const { numQubits, ops } = parseQasmToGrid(qasmSource);
  let oneQ = 0;
  let twoQ = 0;
  let depth = 0;
  for (const op of ops) {
    depth = Math.max(depth, op.col + 1);
    if (THREE_QUBIT_KINDS.has(op.gate)) twoQ += 6; // standard Toffoli/Fredkin decomposition
    else if (op.gate === 'SWAP') twoQ += 3;
    else if (TWO_QUBIT_KINDS.has(op.gate) && op.targetQubit !== undefined) twoQ += 1;
    else oneQ += 1;
  }
  return { numQubits, oneQubitGates: oneQ, twoQubitGates: twoQ, depth };
}

export interface CatalogCircuitScore {
  systemId: string;
  feasible: boolean;
  /** Estimated probability that one shot runs without a gate error (0..1). */
  successProbability: number;
  costPerRunUsd: number;
  /** Error-free shots you can expect per dollar spent. */
  goodShotsPerUsd: number;
  onFrontier: boolean;
}

/**
 * Simple, explainable error model: every 2Q gate succeeds with (1 - e2q), every 1Q gate with
 * (1 - e2q / 10) (1Q errors are typically an order of magnitude lower), and readout of each
 * qubit with (1 - e2q / 2). Good for ranking hardware, not for absolute predictions.
 */
export function scoreCatalogForCircuit(
  profile: CircuitResourceProfile,
  shots: number,
  systems: QpuCatalogSystem[],
): CatalogCircuitScore[] {
  const scored = systems.map((sys) => {
    const e2 = Math.max(0, sys.twoQubitErrorPct) / 100;
    const e1 = e2 / 10;
    const eRead = e2 / 2;
    const successProbability =
      Math.pow(1 - e2, profile.twoQubitGates) *
      Math.pow(1 - e1, profile.oneQubitGates) *
      Math.pow(1 - eRead, profile.numQubits);
    const costPerRunUsd = (Math.max(1, shots) / 1000) * sys.pricing.per1kShotsUsd;
    // Annealers do not run gate-model circuits, so they never belong on a gate-circuit frontier.
    const feasible = sys.physicalQubits >= profile.numQubits && sys.hardwareModality !== 'annealing';
    const goodShotsPerUsd = costPerRunUsd > 0 ? (successProbability * shots) / costPerRunUsd : 0;
    return {
      systemId: sys.id,
      feasible,
      successProbability,
      costPerRunUsd,
      goodShotsPerUsd,
      onFrontier: false,
    };
  });

  // Pareto frontier: no other feasible system is both cheaper (or equal) and more reliable.
  for (const a of scored) {
    if (!a.feasible) continue;
    a.onFrontier = !scored.some(
      (b) =>
        b !== a &&
        b.feasible &&
        b.costPerRunUsd <= a.costPerRunUsd &&
        b.successProbability >= a.successProbability &&
        (b.costPerRunUsd < a.costPerRunUsd || b.successProbability > a.successProbability),
    );
  }
  return scored;
}

export interface CircuitStepSnapshot {
  /** Number of composer columns applied (0 = initial |0…0⟩ state). */
  step: number;
  /** Gates applied in this column. */
  appliedOps: CircuitGateOp[];
  topStates: Array<{ bitstring: string; probability: number }>;
  qubitStates: QubitBlochState[];
  /** Mean single-qubit purity deficit (0 = product state, larger = more entangled). */
  entanglement: number;
}

export interface CircuitStepTrace {
  numQubits: number;
  totalSteps: number;
  snapshots: CircuitStepSnapshot[];
}

export function buildCircuitStepTrace(qasmSource: string): CircuitStepTrace {
  const { numQubits, ops } = parseQasmToGrid(qasmSource);
  const totalSteps = ops.reduce((m, op) => Math.max(m, op.col + 1), 0);
  const snapshots: CircuitStepSnapshot[] = [];
  for (let step = 0; step <= totalSteps; step++) {
    const prefix = ops.filter((op) => op.col < step);
    const res = runQuantumCircuitSolver('step_trace', gridToOpenQasm(numQubits, prefix), 1, 1);
    const entanglement =
      res.qubitStates.reduce((sum, q) => sum + (1 - q.purity), 0) / Math.max(1, res.qubitStates.length);
    snapshots.push({
      step,
      appliedOps: ops.filter((op) => op.col === step - 1),
      topStates: res.topBitstrings
        .filter((b) => b.probability > 1e-6)
        .slice(0, 6)
        .map((b) => ({ bitstring: b.bitstring, probability: b.probability })),
      qubitStates: res.qubitStates,
      entanglement: Number((entanglement * 2).toFixed(4)), // scale 0..0.5 deficit to 0..1
    });
  }
  return { numQubits, totalSteps, snapshots };
}
