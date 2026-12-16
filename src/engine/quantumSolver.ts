import type { QubitBlochState, QuantumCircuitPreset, QuantumSolverResult } from '../types/workbench.ts';
import { preprocessOpenQasmControlFlow } from './qirCompiler.ts';

export type QuantumPresetCategory = QuantumCircuitPreset['category'];
export type QuantumPresetCategoryFilter = 'all' | QuantumPresetCategory;
export type QuantumPresetSortBy = 'default' | 'gates_asc' | 'gates_desc' | 'err_asc' | 'err_desc';
export type QuantumPresetGateFilter = 'all' | 'shallow' | 'medium' | 'strict' | 'tolerant';

export const PRESET_CATEGORY_FILTERS: Array<{
  id: QuantumPresetCategoryFilter;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'QAOA', label: 'QAOA' },
  { id: 'VQE', label: 'VQE' },
  { id: 'Entanglement', label: 'Entanglement' },
  { id: 'Oracle', label: 'Oracle' },
  { id: 'QEC', label: 'QEC' },
];

export const QUANTUM_CIRCUIT_PRESETS: QuantumCircuitPreset[] = [
  {
    id: 'qaoa_maxcut_6q',
    name: 'QAOA MaxCut Ring (6Q)',
    category: 'QAOA',
    numQubits: 6,
    gateCount: 27,
    errorThresholdPct: 0.45,
    description: '2-layer alternating cost/mixer ansatz finding maximum cut partitions on a 6-node hardware graph.',
    qasm: `OPENQASM 3.0;
qubit[6] q;
h q[0]; h q[1]; h q[2]; h q[3]; h q[4]; h q[5];
cx q[0], q[1]; rz(0.78) q[1]; cx q[0], q[1];
cx q[1], q[2]; rz(0.78) q[2]; cx q[1], q[2];
cx q[2], q[3]; rz(0.78) q[3]; cx q[2], q[3];
cx q[3], q[4]; rz(0.78) q[4]; cx q[3], q[4];
cx q[4], q[5]; rz(0.78) q[5]; cx q[4], q[5];
rx(1.15) q[0]; rx(1.15) q[1]; rx(1.15) q[2]; rx(1.15) q[3]; rx(1.15) q[4]; rx(1.15) q[5];`,
  },
  {
    id: 'qaoa_ising_4q',
    name: 'QAOA Transverse Ising Chain (4Q)',
    category: 'QAOA',
    numQubits: 4,
    gateCount: 14,
    errorThresholdPct: 0.65,
    description: 'Compact 4-qubit ZZ cost + Rx transverse mixer variational circuit for spin-chain ground energy.',
    qasm: `OPENQASM 3.0;
qubit[4] q;
h q[0]; h q[1]; h q[2]; h q[3];
cx q[0], q[1]; rz(0.64) q[1]; cx q[0], q[1];
cx q[2], q[3]; rz(0.64) q[3]; cx q[2], q[3];
rx(0.92) q[0]; rx(0.92) q[1]; rx(0.92) q[2]; rx(0.92) q[3];`,
  },
  {
    id: 'vqe_h2_4q',
    name: 'VQE H2 Ground-State Ansatz (4Q)',
    category: 'VQE',
    numQubits: 4,
    gateCount: 13,
    errorThresholdPct: 0.85,
    description: 'Hardware-efficient UCCSD-inspired variational trial preparing entangled molecular orbitals.',
    qasm: `OPENQASM 3.0;
qubit[4] q;
x q[0]; x q[1];
ry(0.62) q[0]; ry(-0.44) q[1]; ry(0.31) q[2]; ry(-0.28) q[3];
cx q[0], q[1]; cx q[1], q[2]; cx q[2], q[3];
rz(0.54) q[2]; ry(0.41) q[3];
cx q[2], q[3]; cx q[1], q[2];`,
  },
  {
    id: 'vqe_lih_6q',
    name: 'VQE LiH Active-Space Ansatz (6Q)',
    category: 'VQE',
    numQubits: 6,
    gateCount: 18,
    errorThresholdPct: 0.55,
    description: 'Linear-entangling Ry/Rz hardware-efficient ansatz modeling lithium hydride valence orbitals.',
    qasm: `OPENQASM 3.0;
qubit[6] q;
x q[0]; x q[1];
ry(0.51) q[0]; ry(-0.37) q[1]; ry(0.42) q[2]; ry(-0.29) q[3]; ry(0.24) q[4]; ry(-0.18) q[5];
cx q[0], q[1]; cx q[1], q[2]; cx q[2], q[3]; cx q[3], q[4]; cx q[4], q[5];
rz(0.48) q[2]; rz(-0.36) q[4];
cx q[3], q[4]; cx q[1], q[2]; cx q[0], q[1];`,
  },
  {
    id: 'ghz_entangle_6q',
    name: 'GHZ Parity Anchor (6Q)',
    category: 'Entanglement',
    numQubits: 6,
    gateCount: 6,
    errorThresholdPct: 1.25,
    description: 'Maximal 6-qubit Greenberger-Horne-Zeilinger superposition testing global parity correlation.',
    qasm: `OPENQASM 3.0;
qubit[6] q;
h q[0];
cx q[0], q[1];
cx q[1], q[2];
cx q[2], q[3];
cx q[3], q[4];
cx q[4], q[5];`,
  },
  {
    id: 'bell_teleport_3q',
    name: 'Bell Resource & Teleport Link (3Q)',
    category: 'Entanglement',
    numQubits: 3,
    gateCount: 5,
    errorThresholdPct: 1.5,
    description: 'Prepares a Bell pair between q[1], q[2] and couples payload qubit q[0] in the Bell basis.',
    qasm: `OPENQASM 3.0;
qubit[3] q;
ry(0.78) q[0];
h q[1];
cx q[1], q[2];
cx q[0], q[1];
h q[0];`,
  },
  {
    id: 'grover_oracle_5q',
    name: 'Grover Phase Oracle (5Q)',
    category: 'Oracle',
    numQubits: 5,
    gateCount: 29,
    errorThresholdPct: 0.35,
    description: 'Marked-state phase flip and diffusion amplification across a 32-state register.',
    qasm: `OPENQASM 3.0;
qubit[5] q;
h q[0]; h q[1]; h q[2]; h q[3]; h q[4];
z q[4]; cz q[0], q[4]; cz q[2], q[4];
h q[0]; h q[1]; h q[2]; h q[3]; h q[4];
x q[0]; x q[1]; x q[2]; x q[3]; x q[4];
cz q[0], q[4];
x q[0]; x q[1]; x q[2]; x q[3]; x q[4];
h q[0]; h q[1]; h q[2]; h q[3]; h q[4];`,
  },
  {
    id: 'bernstein_vazirani_4q',
    name: 'Bernstein-Vazirani Hidden Parity (4Q)',
    category: 'Oracle',
    numQubits: 4,
    gateCount: 10,
    errorThresholdPct: 0.75,
    description: 'Single-query phase-kickback oracle recovering hidden bitstring s=101 via Hadamard interference.',
    qasm: `OPENQASM 3.0;
qubit[4] q;
x q[3];
h q[0]; h q[1]; h q[2]; h q[3];
cx q[0], q[3]; cx q[2], q[3];
h q[0]; h q[1]; h q[2];`,
  },
  {
    id: 'surface_d3_8q',
    name: 'Surface-Code d=3 Parity (8Q)',
    category: 'QEC',
    numQubits: 8,
    gateCount: 13,
    errorThresholdPct: 1.0,
    description: 'Data + ancilla stabilizer parity extraction gadget preparing syndrome readout for QEC decoding.',
    qasm: `OPENQASM 3.0;
qubit[8] q;
h q[0]; ry(0.24) q[2]; h q[4];
h q[6]; h q[7];
cx q[0], q[6]; cx q[1], q[6]; cx q[2], q[6];
cx q[3], q[7]; cx q[4], q[7]; cx q[5], q[7];
h q[6]; h q[7];`,
  },
  {
    id: 'bitflip_code_5q',
    name: '3-Qubit Bit-Flip Parity Code (5Q)',
    category: 'QEC',
    numQubits: 5,
    gateCount: 7,
    errorThresholdPct: 1.15,
    description: 'Encodes one logical qubit across q[0..2] with Z0Z1 and Z1Z2 parity syndrome ancillas q[3..4].',
    qasm: `OPENQASM 3.0;
qubit[5] q;
ry(0.35) q[0];
cx q[0], q[1]; cx q[0], q[2];
cx q[0], q[3]; cx q[1], q[3];
cx q[1], q[4]; cx q[2], q[4];`,
  },
];

export function filterAndSortQuantumPresets(
  presets: QuantumCircuitPreset[],
  options: {
    categoryFilter: QuantumPresetCategoryFilter;
    gateFilter?: QuantumPresetGateFilter;
    sortBy?: QuantumPresetSortBy;
  },
): QuantumCircuitPreset[] {
  const { categoryFilter, gateFilter = 'all', sortBy = 'default' } = options;
  const filtered = presets.filter((preset) => {
    if (categoryFilter !== 'all' && preset.category !== categoryFilter) {
      return false;
    }
    if (gateFilter === 'shallow') return preset.gateCount <= 15;
    if (gateFilter === 'medium') return preset.gateCount > 15;
    if (gateFilter === 'strict') return preset.errorThresholdPct <= 0.5;
    if (gateFilter === 'tolerant') return preset.errorThresholdPct >= 0.85;
    return true;
  });

  if (sortBy === 'default') return filtered;
  return [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'gates_asc':
        return a.gateCount - b.gateCount || a.errorThresholdPct - b.errorThresholdPct;
      case 'gates_desc':
        return b.gateCount - a.gateCount || a.errorThresholdPct - b.errorThresholdPct;
      case 'err_asc':
        return a.errorThresholdPct - b.errorThresholdPct || a.gateCount - b.gateCount;
      case 'err_desc':
        return b.errorThresholdPct - a.errorThresholdPct || a.gateCount - b.gateCount;
      default:
        return 0;
    }
  });
}

export interface ParsedQasmOp {
  gate: string;
  targets: number[];
  angle?: number;
  params?: number[];
}

export interface StatevectorSimulationOutput {
  numQubits: number;
  dim: number;
  ops: ParsedQasmOp[];
  re: Float64Array;
  im: Float64Array;
  probs: Float64Array;
  depth: number;
  expectationZ: number;
  warnings: string[];
}

export interface ZneRichardsonResult {
  noiseScaleFactors: [1, 3, 5];
  richardsonCoeffs: [number, number, number];
  foldedGateCounts: { scale1: number; scale3: number; scale5: number };
  idealExpectationZ: number;
  expectationByScale: { scale1: number; scale3: number; scale5: number };
  extrapolatedExpectationZ: number;
  noisyProbabilitiesScale1: Float64Array;
  extrapolatedProbabilities: Float64Array;
  simulationMode: 'exact_density_depolarizing' | 'monte_carlo_pauli';
}

export interface IqaeRoundRecord {
  round: number;
  k: number;
  shots: number;
  observedHits: number;
  pHat: number;
  pLower: number;
  pUpper: number;
  thetaLower: number;
  thetaUpper: number;
  ampLower: number;
  ampUpper: number;
}

export interface IqaeResult {
  numQubits: number;
  estimatedAmplitude: number;
  lowerBound: number;
  upperBound: number;
  thetaEstimate: number;
  thetaLower: number;
  thetaUpper: number;
  exactAmplitude: number;
  absError: number;
  epsilon: number;
  alpha: number;
  withinTolerance: boolean;
  withinConfidenceInterval: boolean;
  numOracleQueries: number;
  rounds: number;
  history: IqaeRoundRecord[];
}

export function parseQasmAngle(raw?: string): number | undefined {
  if (raw === undefined) return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, '');
  if (!cleaned) return undefined;
  const numeric = Number(cleaned);
  if (Number.isFinite(numeric)) return numeric;

  // Support standard OpenQASM pi expressions without eval: [+-]?(coeff*)?pi(/div)?
  const piMatch = cleaned.match(/^([+-]?(?:\d*\.?\d+)?)(\*?)pi(?:\/(\d*\.?\d+))?$/);
  if (!piMatch) return undefined;

  let coeff = 1;
  if (piMatch[1] === '-') coeff = -1;
  else if (piMatch[1] && piMatch[1] !== '+') coeff = Number(piMatch[1]);
  const div = piMatch[3] ? Number(piMatch[3]) : 1;
  if (!Number.isFinite(coeff) || !Number.isFinite(div) || div === 0) return undefined;
  return (coeff * Math.PI) / div;
}

export function parseQasm(qasmText: string): { numQubits: number; ops: ParsedQasmOp[]; warnings: string[] } {
  const warnings: string[] = [];
  let maxQubit = 1;
  const ops: ParsedQasmOp[] = [];

  const statements = qasmText
    .replace(/\r/g, '')
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('//') && !s.startsWith('OPENQASM'));

  for (const stmt of statements) {
    const declMatch = stmt.match(/^(?:qubit|qreg)\s*\[\s*(\d+)\s*\]/i);
    if (declMatch) {
      maxQubit = Math.max(maxQubit, Math.min(10, parseInt(declMatch[1], 10)));
      continue;
    }

    if (
      /^include\s+/i.test(stmt) ||
      /^(?:bit|creg)\s*(?:\[\s*\d+\s*\])?\s+/i.test(stmt) ||
      /^barrier\b/i.test(stmt) ||
      /^measure\b/i.test(stmt) ||
      /=\s*measure\b/i.test(stmt)
    ) {
      continue;
    }

    const opMatch = stmt.match(/^([a-zA-Z0-9]+)(?:\(\s*([^)]+)\s*\))?\s+(.+)$/);
    if (!opMatch) {
      warnings.push(`Skipped unrecognized line: "${stmt}"`);
      continue;
    }

    const gate = opMatch[1].toLowerCase();
    let angle: number | undefined;
    let params: number[] | undefined;
    if (opMatch[2] !== undefined) {
      const parts = opMatch[2].split(',').map((p) => parseQasmAngle(p));
      if (parts.some((p) => p === undefined)) {
        warnings.push(`Unsupported angle expression "${opMatch[2]}" on gate ${gate}; defaulted to pi/2`);
      }
      params = parts.map((p) => (p === undefined ? Math.PI / 2 : p));
      angle = params[0];
    }

    const argsRaw = opMatch[3].split(',').map((a) => a.trim());
    const targets: number[] = [];

    for (const arg of argsRaw) {
      const qm = arg.match(/(\d+)/);
      if (qm) {
        const qIdx = parseInt(qm[1], 10);
        if (qIdx >= 0 && qIdx < 10) {
          targets.push(qIdx);
          maxQubit = Math.max(maxQubit, qIdx + 1);
        }
      }
    }

    if (targets.length > 0) {
      ops.push({ gate, targets, angle, params });
    }
  }

  return {
    numQubits: Math.min(10, Math.max(2, maxQubit)),
    ops,
    warnings,
  };
}

function applySingleQubitMatrix(
  re: Float64Array,
  im: Float64Array,
  numQubits: number,
  target: number,
  u00r: number,
  u00i: number,
  u01r: number,
  u01i: number,
  u10r: number,
  u10i: number,
  u11r: number,
  u11i: number,
) {
  const n = 1 << numQubits;
  const bit = 1 << (numQubits - 1 - target);
  for (let i = 0; i < n; i++) {
    if ((i & bit) !== 0) continue;
    const j = i | bit;
    const ar = re[i];
    const ai = im[i];
    const br = re[j];
    const bi = im[j];

    re[i] = u00r * ar - u00i * ai + (u01r * br - u01i * bi);
    im[i] = u00r * ai + u00i * ar + (u01r * bi + u01i * br);
    re[j] = u10r * ar - u10i * ai + (u11r * br - u11i * bi);
    im[j] = u10r * ai + u10i * ar + (u11r * bi + u11i * br);
  }
}

export function applyParsedOpToStatevector(
  re: Float64Array,
  im: Float64Array,
  numQubits: number,
  op: ParsedQasmOp,
  qubitDepth?: Int32Array,
  warnings?: string[],
): void {
  const dim = 1 << numQubits;
  const invSqrt2 = Math.SQRT1_2;
  const q0 = op.targets[0];
  const q1 = op.targets[1];
  const q2 = op.targets[2];
  if (q0 === undefined || q0 < 0 || q0 >= numQubits) return;

  switch (op.gate) {
    case 'h':
      applySingleQubitMatrix(re, im, numQubits, q0, invSqrt2, 0, invSqrt2, 0, invSqrt2, 0, -invSqrt2, 0);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    case 'x':
      applySingleQubitMatrix(re, im, numQubits, q0, 0, 0, 1, 0, 1, 0, 0, 0);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    case 'y':
      applySingleQubitMatrix(re, im, numQubits, q0, 0, 0, 0, -1, 0, 1, 0, 0);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    case 'z':
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, -1, 0);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    case 's':
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, 0, 1);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    case 'sdg':
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, 0, -1);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    case 't': {
      const c = Math.cos(Math.PI / 4);
      const s = Math.sin(Math.PI / 4);
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, c, s);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'tdg': {
      const c = Math.cos(Math.PI / 4);
      const s = Math.sin(Math.PI / 4);
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, c, -s);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'rx': {
      const theta = op.angle ?? Math.PI / 2;
      const c = Math.cos(theta / 2);
      const s = Math.sin(theta / 2);
      applySingleQubitMatrix(re, im, numQubits, q0, c, 0, 0, -s, 0, -s, c, 0);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'ry': {
      const theta = op.angle ?? Math.PI / 2;
      const c = Math.cos(theta / 2);
      const s = Math.sin(theta / 2);
      applySingleQubitMatrix(re, im, numQubits, q0, c, 0, -s, 0, s, 0, c, 0);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'rz': {
      const theta = op.angle ?? Math.PI / 2;
      const c = Math.cos(theta / 2);
      const s = Math.sin(theta / 2);
      applySingleQubitMatrix(re, im, numQubits, q0, c, -s, 0, 0, 0, 0, c, s);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'p':
    case 'u1': {
      const theta = op.angle ?? Math.PI / 2;
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, Math.cos(theta), Math.sin(theta));
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'u':
    case 'u3': {
      const theta = op.params?.[0] ?? op.angle ?? Math.PI / 2;
      const phi = op.params?.[1] ?? 0;
      const lam = op.params?.[2] ?? 0;
      const c = Math.cos(theta / 2);
      const s = Math.sin(theta / 2);
      applySingleQubitMatrix(
        re,
        im,
        numQubits,
        q0,
        c,
        0,
        -Math.cos(lam) * s,
        -Math.sin(lam) * s,
        Math.cos(phi) * s,
        Math.sin(phi) * s,
        Math.cos(phi + lam) * c,
        Math.sin(phi + lam) * c,
      );
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'cx':
    case 'cnot': {
      if (q1 === undefined || q0 === q1 || q1 < 0 || q1 >= numQubits) break;
      const ctrlBit = 1 << (numQubits - 1 - q0);
      const targBit = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        if ((i & ctrlBit) !== 0 && (i & targBit) === 0) {
          const j = i | targBit;
          const tr = re[i];
          const ti = im[i];
          re[i] = re[j];
          im[i] = im[j];
          re[j] = tr;
          im[j] = ti;
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 1;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
      }
      break;
    }
    case 'cz': {
      if (q1 === undefined || q0 === q1 || q1 < 0 || q1 >= numQubits) break;
      const ctrlBit = 1 << (numQubits - 1 - q0);
      const targBit = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        if ((i & ctrlBit) !== 0 && (i & targBit) !== 0) {
          re[i] = -re[i];
          im[i] = -im[i];
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 1;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
      }
      break;
    }
    case 'cp': {
      if (q1 === undefined || q0 === q1 || q1 < 0 || q1 >= numQubits) break;
      const theta = op.angle ?? Math.PI / 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const ctrlBit = 1 << (numQubits - 1 - q0);
      const targBit = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        if ((i & ctrlBit) !== 0 && (i & targBit) !== 0) {
          const r = re[i];
          const m = im[i];
          re[i] = r * c - m * s;
          im[i] = r * s + m * c;
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 1;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
      }
      break;
    }
    case 'swap': {
      if (q1 === undefined || q0 === q1 || q1 < 0 || q1 >= numQubits) break;
      const b0 = 1 << (numQubits - 1 - q0);
      const b1 = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        const has0 = (i & b0) !== 0;
        const has1 = (i & b1) !== 0;
        if (has0 && !has1) {
          const j = (i ^ b0) | b1;
          const tr = re[i];
          const ti = im[i];
          re[i] = re[j];
          im[i] = im[j];
          re[j] = tr;
          im[j] = ti;
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 3;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
      }
      break;
    }
    case 'rzz': {
      if (q1 === undefined || q0 === q1 || q1 < 0 || q1 >= numQubits) break;
      const half = (op.angle ?? Math.PI / 2) / 2;
      const c = Math.cos(half);
      const s = Math.sin(half);
      const b0 = 1 << (numQubits - 1 - q0);
      const b1 = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        const parity = ((i & b0) !== 0 ? 1 : 0) ^ ((i & b1) !== 0 ? 1 : 0);
        const phaseSin = parity === 0 ? -s : s;
        const r = re[i];
        const m = im[i];
        re[i] = r * c - m * phaseSin;
        im[i] = r * phaseSin + m * c;
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 2;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
      }
      break;
    }
    case 'rxx': {
      if (q1 === undefined || q0 === q1 || q1 < 0 || q1 >= numQubits) break;
      const half = (op.angle ?? Math.PI / 2) / 2;
      const c = Math.cos(half);
      const s = Math.sin(half);
      const b0 = 1 << (numQubits - 1 - q0);
      const b1 = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        const j = i ^ b0 ^ b1;
        if (i < j) {
          const ar = re[i];
          const ai = im[i];
          const br = re[j];
          const bi = im[j];
          re[i] = c * ar + s * bi;
          im[i] = c * ai - s * br;
          re[j] = c * br + s * ai;
          im[j] = c * bi - s * ar;
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 2;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
      }
      break;
    }
    case 'ryy': {
      if (q1 === undefined || q0 === q1 || q1 < 0 || q1 >= numQubits) break;
      const half = (op.angle ?? Math.PI / 2) / 2;
      const c = Math.cos(half);
      const s = Math.sin(half);
      const b0 = 1 << (numQubits - 1 - q0);
      const b1 = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        const j = i ^ b0 ^ b1;
        if (i < j) {
          const same = ((i & b0) !== 0) === ((i & b1) !== 0);
          const sign = same ? 1 : -1;
          const ar = re[i];
          const ai = im[i];
          const br = re[j];
          const bi = im[j];
          // |00>,|11> (same): c*a + i*s*b; |01>,|10> (!same): c*a - i*s*b
          re[i] = c * ar - sign * s * bi;
          im[i] = c * ai + sign * s * br;
          re[j] = c * br - sign * s * ai;
          im[j] = c * bi + sign * s * ar;
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 2;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
      }
      break;
    }
    case 'ccx':
    case 'toffoli': {
      if (q1 === undefined || q2 === undefined || q0 === q1 || q1 === q2 || q0 === q2) break;
      const b0 = 1 << (numQubits - 1 - q0);
      const b1 = 1 << (numQubits - 1 - q1);
      const b2 = 1 << (numQubits - 1 - q2);
      for (let i = 0; i < dim; i++) {
        if ((i & b0) !== 0 && (i & b1) !== 0 && (i & b2) === 0) {
          const j = i | b2;
          const tr = re[i];
          const ti = im[i];
          re[i] = re[j];
          im[i] = im[j];
          re[j] = tr;
          im[j] = ti;
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1], qubitDepth[q2]) + 3;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
        qubitDepth[q2] = nextD;
      }
      break;
    }
    case 'cswap':
    case 'fredkin': {
      if (q1 === undefined || q2 === undefined || q0 === q1 || q1 === q2 || q0 === q2) break;
      const b0 = 1 << (numQubits - 1 - q0);
      const b1 = 1 << (numQubits - 1 - q1);
      const b2 = 1 << (numQubits - 1 - q2);
      for (let i = 0; i < dim; i++) {
        if ((i & b0) !== 0 && (i & b1) !== 0 && (i & b2) === 0) {
          const j = (i ^ b1) | b2;
          const tr = re[i];
          const ti = im[i];
          re[i] = re[j];
          im[i] = im[j];
          re[j] = tr;
          im[j] = ti;
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1], qubitDepth[q2]) + 3;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
        qubitDepth[q2] = nextD;
      }
      break;
    }
    default:
      warnings?.push(`Unsupported gate "${op.gate}" ignored`);
  }
}

export function simulateStatevectorOps(
  numQubits: number,
  ops: ParsedQasmOp[],
  warnings: string[] = [],
): StatevectorSimulationOutput {
  const safeQubits = Math.min(10, Math.max(2, numQubits));
  const dim = 1 << safeQubits;
  const re = new Float64Array(dim);
  const im = new Float64Array(dim);
  re[0] = 1.0;

  const qubitDepth = new Int32Array(safeQubits);
  const localWarnings = [...warnings];

  for (const op of ops) {
    applyParsedOpToStatevector(re, im, safeQubits, op, qubitDepth, localWarnings);
  }

  const probs = new Float64Array(dim);
  let expectationZ = 0;
  for (let i = 0; i < dim; i++) {
    const p = re[i] * re[i] + im[i] * im[i];
    probs[i] = p;
    const zSign = (i & (1 << (safeQubits - 1))) === 0 ? 1 : -1;
    expectationZ += zSign * p;
  }

  return {
    numQubits: safeQubits,
    dim,
    ops,
    re,
    im,
    probs,
    depth: Math.max(1, ...Array.from(qubitDepth)),
    expectationZ,
    warnings: localWarnings,
  };
}

export function simulateQasmStatevector(qasmSource: string): StatevectorSimulationOutput {
  const expandedSource =
    /\b(for|gate)\b/.test(qasmSource)
      ? preprocessOpenQasmControlFlow(qasmSource).expandedQasm
      : qasmSource;
  const { numQubits, ops, warnings } = parseQasm(expandedSource);
  return simulateStatevectorOps(numQubits, ops, warnings);
}

export function inverseQasmOp(op: ParsedQasmOp): ParsedQasmOp {
  switch (op.gate) {
    case 's':
      return { ...op, gate: 'sdg' };
    case 'sdg':
      return { ...op, gate: 's' };
    case 't':
      return { ...op, gate: 'tdg' };
    case 'tdg':
      return { ...op, gate: 't' };
    case 'rx':
    case 'ry':
    case 'rz':
    case 'p':
    case 'u1':
    case 'cp':
    case 'rxx':
    case 'ryy':
    case 'rzz': {
      const negAngle = -(op.angle ?? Math.PI / 2);
      return { ...op, angle: negAngle, params: [negAngle] };
    }
    case 'u':
    case 'u3': {
      const theta = op.params?.[0] ?? op.angle ?? Math.PI / 2;
      const phi = op.params?.[1] ?? 0;
      const lam = op.params?.[2] ?? 0;
      return { ...op, angle: -theta, params: [-theta, -lam, -phi] };
    }
    default:
      // Self-inverse gates: h, x, y, z, cx, cnot, cz, swap, ccx, toffoli, cswap, fredkin
      return { ...op, targets: [...op.targets] };
  }
}

/**
 * Unitary gate folding for Zero-Noise Extrapolation at odd noise scale factors λ ∈ {1, 3, 5}:
 * λ=1: G, λ=3: G · G† · G, λ=5: G · (G† · G)^2.
 */
export function foldQasmOpsForScale(ops: ParsedQasmOp[], scaleFactor: 1 | 3 | 5): ParsedQasmOp[] {
  if (scaleFactor === 1) return ops;
  const repeats = (scaleFactor - 1) >> 1;
  const folded: ParsedQasmOp[] = [];
  for (const op of ops) {
    folded.push(op);
    const inv = inverseQasmOp(op);
    for (let r = 0; r < repeats; r++) {
      folded.push(inv);
      folded.push(op);
    }
  }
  return folded;
}

function getUnitary2x2For1QGate(op: ParsedQasmOp): [number, number, number, number, number, number, number, number] {
  const invS2 = Math.SQRT1_2;
  switch (op.gate) {
    case 'h':
      return [invS2, 0, invS2, 0, invS2, 0, -invS2, 0];
    case 'x':
      return [0, 0, 1, 0, 1, 0, 0, 0];
    case 'y':
      return [0, 0, 0, -1, 0, 1, 0, 0];
    case 'z':
      return [1, 0, 0, 0, 0, 0, -1, 0];
    case 's':
      return [1, 0, 0, 0, 0, 0, 0, 1];
    case 'sdg':
      return [1, 0, 0, 0, 0, 0, 0, -1];
    case 't': {
      const c = Math.cos(Math.PI / 4);
      const s = Math.sin(Math.PI / 4);
      return [1, 0, 0, 0, 0, 0, c, s];
    }
    case 'tdg': {
      const c = Math.cos(Math.PI / 4);
      const s = Math.sin(Math.PI / 4);
      return [1, 0, 0, 0, 0, 0, c, -s];
    }
    case 'rx': {
      const a = (op.angle ?? Math.PI / 2) / 2;
      return [Math.cos(a), 0, 0, -Math.sin(a), 0, -Math.sin(a), Math.cos(a), 0];
    }
    case 'ry': {
      const a = (op.angle ?? Math.PI / 2) / 2;
      return [Math.cos(a), 0, -Math.sin(a), 0, Math.sin(a), 0, Math.cos(a), 0];
    }
    case 'rz': {
      const a = (op.angle ?? Math.PI / 2) / 2;
      return [Math.cos(a), -Math.sin(a), 0, 0, 0, 0, Math.cos(a), Math.sin(a)];
    }
    case 'p':
    case 'u1': {
      const a = op.angle ?? Math.PI / 2;
      return [1, 0, 0, 0, 0, 0, Math.cos(a), Math.sin(a)];
    }
    case 'u':
    case 'u3': {
      const theta = op.params?.[0] ?? op.angle ?? Math.PI / 2;
      const phi = op.params?.[1] ?? 0;
      const lam = op.params?.[2] ?? 0;
      const c = Math.cos(theta / 2);
      const s = Math.sin(theta / 2);
      return [
        c,
        0,
        -Math.cos(lam) * s,
        -Math.sin(lam) * s,
        Math.cos(phi) * s,
        Math.sin(phi) * s,
        Math.cos(phi + lam) * c,
        Math.sin(phi + lam) * c,
      ];
    }
    default:
      return [1, 0, 0, 0, 0, 0, 1, 0];
  }
}

function applySingleQubitDepolarizingToDensity(
  rhoRe: Float64Array,
  rhoIm: Float64Array,
  numQubits: number,
  target: number,
  p: number,
): void {
  if (p <= 0) return;
  const dim = 1 << numQubits;
  const bit = 1 << (numQubits - 1 - target);
  const keep = 1 - p;
  const w = p / 3;
  // Exact 1Q depolarizing Kraus map: (1-p)*rho + (p/3)*(X rho X + Y rho Y + Z rho Z)
  const copyRe = new Float64Array(rhoRe);
  const copyIm = new Float64Array(rhoIm);

  for (let r = 0; r < dim; r++) {
    const rFlip = r ^ bit;
    const rSign = (r & bit) === 0 ? 1 : -1;
    for (let c = 0; c < dim; c++) {
      const cFlip = c ^ bit;
      const cSign = (c & bit) === 0 ? 1 : -1;
      const idx = r * dim + c;
      const flipIdx = rFlip * dim + cFlip;
      // X rho X = copy[rFlip, cFlip]
      // Y rho Y = (rSign * cSign) * copy[rFlip, cFlip]   (since Y|0>=i|1>, Y|1>=-i|0> -> (+i)*(-i)=+1 on off-diag, (-i)*(-i)=-1 wait:
      // Y_{1,0} = i, Y_{0,1} = -i. (Y rho Y)_{r,c} = Y_{r,rFlip} rho_{rFlip,cFlip} Y^\dagger_{cFlip,c} = (i*rSign) * rho * (-i*cSign) = (rSign*cSign) rho_{rFlip,cFlip})
      // Wait: Y_{0,1} = -i (r=0 => -i), Y_{1,0} = +i (r=1 => +i), so Y_{r,rFlip} = i * (-1)^(1 + (r>>bit)&1) = -i * rSign.
      // And (Y^\dagger)_{cFlip, c} = Y_{c, cFlip}^* = (+i * cSign). Product = (-i * i) * rSign * cSign = + rSign * cSign!
      // Z rho Z = (rSign * cSign) * copy[r, c]
      const sign = rSign * cSign;
      const xRe = copyRe[flipIdx];
      const xIm = copyIm[flipIdx];
      const yRe = sign * xRe;
      const yIm = sign * xIm;
      const zRe = sign * copyRe[idx];
      const zIm = sign * copyIm[idx];

      rhoRe[idx] = keep * copyRe[idx] + w * (xRe + yRe + zRe);
      rhoIm[idx] = keep * copyIm[idx] + w * (xIm + yIm + zIm);
    }
  }
}

function simulateExactDepolarizingDensity(
  numQubits: number,
  ops: ParsedQasmOp[],
  err1Q: number,
  err2Q: number,
): Float64Array {
  const dim = 1 << numQubits;
  const rhoRe = new Float64Array(dim * dim);
  const rhoIm = new Float64Array(dim * dim);
  rhoRe[0] = 1.0;

  const tmpRe = new Float64Array(dim * dim);
  const tmpIm = new Float64Array(dim * dim);

  const applyLeft1Q = (
    srcRe: Float64Array,
    srcIm: Float64Array,
    dstRe: Float64Array,
    dstIm: Float64Array,
    q: number,
    u: [number, number, number, number, number, number, number, number],
  ) => {
    const bit = 1 << (numQubits - 1 - q);
    const [u00r, u00i, u01r, u01i, u10r, u10i, u11r, u11i] = u;
    for (let r = 0; r < dim; r++) {
      if ((r & bit) !== 0) continue;
      const r1 = r | bit;
      for (let c = 0; c < dim; c++) {
        const i0 = r * dim + c;
        const i1 = r1 * dim + c;
        const ar = srcRe[i0];
        const ai = srcIm[i0];
        const br = srcRe[i1];
        const bi = srcIm[i1];
        dstRe[i0] = u00r * ar - u00i * ai + (u01r * br - u01i * bi);
        dstIm[i0] = u00r * ai + u00i * ar + (u01r * bi + u01i * br);
        dstRe[i1] = u10r * ar - u10i * ai + (u11r * br - u11i * bi);
        dstIm[i1] = u10r * ai + u10i * ar + (u11r * bi + u11i * br);
      }
    }
  };

  const applyRight1QDagger = (
    srcRe: Float64Array,
    srcIm: Float64Array,
    dstRe: Float64Array,
    dstIm: Float64Array,
    q: number,
    u: [number, number, number, number, number, number, number, number],
  ) => {
    const bit = 1 << (numQubits - 1 - q);
    const [u00r, u00i, u01r, u01i, u10r, u10i, u11r, u11i] = u;
    // Right multiply by U^\dagger => col c maps with conj(U): (U^\dagger)_{k, c} = conj(U_{c, k})
    // new[r, c0] = src[r, c0]*conj(u00) + src[r, c1]*conj(u01)
    // new[r, c1] = src[r, c0]*conj(u10) + src[r, c1]*conj(u11)
    for (let r = 0; r < dim; r++) {
      const rowBase = r * dim;
      for (let c = 0; c < dim; c++) {
        if ((c & bit) !== 0) continue;
        const c1 = c | bit;
        const i0 = rowBase + c;
        const i1 = rowBase + c1;
        const ar = srcRe[i0];
        const ai = srcIm[i0];
        const br = srcRe[i1];
        const bi = srcIm[i1];
        dstRe[i0] = ar * u00r + ai * u00i + (br * u01r + bi * u01i);
        dstIm[i0] = ai * u00r - ar * u00i + (bi * u01r - br * u01i);
        dstRe[i1] = ar * u10r + ai * u10i + (br * u11r + bi * u11i);
        dstIm[i1] = ai * u10r - ar * u10i + (bi * u11r - br * u11i);
      }
    }
  };

  const permuteBasis = (perm: Int32Array) => {
    tmpRe.set(rhoRe);
    tmpIm.set(rhoIm);
    for (let r = 0; r < dim; r++) {
      const pr = perm[r];
      const dstRow = pr * dim;
      const srcRow = r * dim;
      for (let c = 0; c < dim; c++) {
        const pc = perm[c];
        rhoRe[dstRow + pc] = tmpRe[srcRow + c];
        rhoIm[dstRow + pc] = tmpIm[srcRow + c];
      }
    }
  };

  const applyDiagonalPhases = (diagRe: Float64Array, diagIm: Float64Array) => {
    for (let r = 0; r < dim; r++) {
      const dr = diagRe[r];
      const di = diagIm[r];
      const rowBase = r * dim;
      for (let c = 0; c < dim; c++) {
        // rho'[r, c] = diag[r] * rho[r, c] * conj(diag[c])
        const cr = diagRe[c];
        const ci = -diagIm[c];
        const mr = dr * cr - di * ci;
        const mi = dr * ci + di * cr;
        const rr = rhoRe[rowBase + c];
        const ri = rhoIm[rowBase + c];
        rhoRe[rowBase + c] = rr * mr - ri * mi;
        rhoIm[rowBase + c] = rr * mi + ri * mr;
      }
    }
  };

  for (const op of ops) {
    const q0 = op.targets[0];
    const q1 = op.targets[1];
    const q2 = op.targets[2];
    if (q0 === undefined || q0 < 0 || q0 >= numQubits) continue;

    if (q1 === undefined) {
      const u = getUnitary2x2For1QGate(op);
      applyLeft1Q(rhoRe, rhoIm, tmpRe, tmpIm, q0, u);
      applyRight1QDagger(tmpRe, tmpIm, rhoRe, rhoIm, q0, u);
      applySingleQubitDepolarizingToDensity(rhoRe, rhoIm, numQubits, q0, err1Q);
    } else if (q1 >= 0 && q1 < numQubits && q0 !== q1) {
      if (op.gate === 'cx' || op.gate === 'cnot') {
        const b0 = 1 << (numQubits - 1 - q0);
        const b1 = 1 << (numQubits - 1 - q1);
        const perm = new Int32Array(dim);
        for (let i = 0; i < dim; i++) perm[i] = (i & b0) !== 0 ? i ^ b1 : i;
        permuteBasis(perm);
      } else if (op.gate === 'swap') {
        const b0 = 1 << (numQubits - 1 - q0);
        const b1 = 1 << (numQubits - 1 - q1);
        const perm = new Int32Array(dim);
        for (let i = 0; i < dim; i++) {
          const has0 = (i & b0) !== 0;
          const has1 = (i & b1) !== 0;
          perm[i] = has0 !== has1 ? i ^ b0 ^ b1 : i;
        }
        permuteBasis(perm);
      } else if (op.gate === 'cz') {
        const b0 = 1 << (numQubits - 1 - q0);
        const b1 = 1 << (numQubits - 1 - q1);
        const dr = new Float64Array(dim).fill(1);
        const di = new Float64Array(dim);
        for (let i = 0; i < dim; i++) {
          if ((i & b0) !== 0 && (i & b1) !== 0) dr[i] = -1;
        }
        applyDiagonalPhases(dr, di);
      } else if (op.gate === 'cp') {
        const theta = op.angle ?? Math.PI / 2;
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        const b0 = 1 << (numQubits - 1 - q0);
        const b1 = 1 << (numQubits - 1 - q1);
        const dr = new Float64Array(dim).fill(1);
        const di = new Float64Array(dim);
        for (let i = 0; i < dim; i++) {
          if ((i & b0) !== 0 && (i & b1) !== 0) {
            dr[i] = c;
            di[i] = s;
          }
        }
        applyDiagonalPhases(dr, di);
      } else if (op.gate === 'rzz') {
        const half = (op.angle ?? Math.PI / 2) / 2;
        const c = Math.cos(half);
        const s = Math.sin(half);
        const b0 = 1 << (numQubits - 1 - q0);
        const b1 = 1 << (numQubits - 1 - q1);
        const dr = new Float64Array(dim);
        const di = new Float64Array(dim);
        for (let i = 0; i < dim; i++) {
          const parity = ((i & b0) !== 0 ? 1 : 0) ^ ((i & b1) !== 0 ? 1 : 0);
          dr[i] = c;
          di[i] = parity === 0 ? -s : s;
        }
        applyDiagonalPhases(dr, di);
      } else if (op.gate === 'ccx' && q2 !== undefined) {
        const b0 = 1 << (numQubits - 1 - q0);
        const b1 = 1 << (numQubits - 1 - q1);
        const b2 = 1 << (numQubits - 1 - q2);
        const perm = new Int32Array(dim);
        for (let i = 0; i < dim; i++) perm[i] = (i & b0) !== 0 && (i & b1) !== 0 ? i ^ b2 : i;
        permuteBasis(perm);
      }
      const pEach = 1 - Math.sqrt(Math.max(0, 1 - err2Q));
      applySingleQubitDepolarizingToDensity(rhoRe, rhoIm, numQubits, q0, pEach);
      applySingleQubitDepolarizingToDensity(rhoRe, rhoIm, numQubits, q1, pEach);
    }
  }

  const probs = new Float64Array(dim);
  for (let i = 0; i < dim; i++) {
    probs[i] = Math.max(0, rhoRe[i * dim + i]);
  }
  return probs;
}

function simulateNoisyTrajectories(
  numQubits: number,
  ops: ParsedQasmOp[],
  err1Q: number,
  err2Q: number,
  trajectories = 96,
): Float64Array {
  const dim = 1 << numQubits;
  const avgProbs = new Float64Array(dim);
  const paulis = ['x', 'y', 'z'];

  let rng = 0x9e3779b9;
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  for (let t = 0; t < trajectories; t++) {
    const re = new Float64Array(dim);
    const im = new Float64Array(dim);
    re[0] = 1.0;
    for (const op of ops) {
      applyParsedOpToStatevector(re, im, numQubits, op);
      const isMulti = op.targets.length >= 2;
      const pErr = isMulti ? err2Q : err1Q;
      for (const q of op.targets) {
        if (q >= numQubits) continue;
        const pQ = isMulti ? 1 - Math.sqrt(Math.max(0, 1 - pErr)) : pErr;
        if (nextRand() < pQ) {
          const pGate = paulis[Math.floor(nextRand() * 3)]!;
          applyParsedOpToStatevector(re, im, numQubits, { gate: pGate, targets: [q] });
        }
      }
    }
    for (let i = 0; i < dim; i++) {
      avgProbs[i] += re[i] * re[i] + im[i] * im[i];
    }
  }
  for (let i = 0; i < dim; i++) avgProbs[i] /= trajectories;
  return avgProbs;
}

function computeExpectationZFromProbs(probs: Float64Array, numQubits: number): number {
  const msbBit = 1 << (numQubits - 1);
  let expZ = 0;
  for (let i = 0; i < probs.length; i++) {
    expZ += ((i & msbBit) === 0 ? 1 : -1) * probs[i];
  }
  return expZ;
}

/**
 * Genuine 3-point Richardson Zero-Noise Extrapolation (ZNE) at unitary gate-folding scales λ ∈ {1, 3, 5}.
 * Uses exact depolarizing density-matrix evolution for n ≤ 6 qubits (or deterministic Pauli trajectories
 * for wider registers), then fits E(λ → 0) = (15/8)E(1) − (5/4)E(3) + (3/8)E(5).
 */
export function runQasmRichardsonZne(
  qasmSource: string,
  options: { err1Q?: number; err2Q?: number } = {},
): ZneRichardsonResult {
  const err1Q = options.err1Q ?? 0.008;
  const err2Q = options.err2Q ?? 0.028;

  const ideal = simulateQasmStatevector(qasmSource);
  const { numQubits, dim, ops } = ideal;
  const hasUnsupportedDensityGate = ops.some((o) => o.gate === 'rxx' || o.gate === 'ryy' || o.gate === 'cswap');
  const useExactDensity = numQubits <= 6 && !hasUnsupportedDensityGate;

  const ops1 = foldQasmOpsForScale(ops, 1);
  const ops3 = foldQasmOpsForScale(ops, 3);
  const ops5 = foldQasmOpsForScale(ops, 5);

  const runScale = (folded: ParsedQasmOp[]) =>
    useExactDensity
      ? simulateExactDepolarizingDensity(numQubits, folded, err1Q, err2Q)
      : simulateNoisyTrajectories(numQubits, folded, err1Q, err2Q);

  const p1 = runScale(ops1);
  const p3 = runScale(ops3);
  const p5 = runScale(ops5);

  const e1 = computeExpectationZFromProbs(p1, numQubits);
  const e3 = computeExpectationZFromProbs(p3, numQubits);
  const e5 = computeExpectationZFromProbs(p5, numQubits);

  // 3-point Lagrange Richardson extrapolation for nodes λ = [1, 3, 5] evaluated at λ = 0:
  // L1(0) = 15/8 = 1.875, L3(0) = -5/4 = -1.25, L5(0) = 3/8 = 0.375
  const c1 = 15 / 8;
  const c3 = -5 / 4;
  const c5 = 3 / 8;

  const rawExtrapolatedZ = c1 * e1 + c3 * e3 + c5 * e5;
  const extrapolatedExpectationZ = Math.max(-1, Math.min(1, rawExtrapolatedZ));

  // Project Richardson-extrapolated probabilities cleanly onto the simplex P(x) ≥ 0, ∑P(x) = 1
  const extrapolatedProbabilities = new Float64Array(dim);
  let sum = 0;
  for (let i = 0; i < dim; i++) {
    const val = Math.max(0, c1 * p1[i] + c3 * p3[i] + c5 * p5[i]);
    extrapolatedProbabilities[i] = val;
    sum += val;
  }
  if (sum > 1e-12) {
    for (let i = 0; i < dim; i++) extrapolatedProbabilities[i] /= sum;
  } else {
    extrapolatedProbabilities.set(p1);
  }

  return {
    noiseScaleFactors: [1, 3, 5],
    richardsonCoeffs: [c1, c3, c5],
    foldedGateCounts: {
      scale1: ops1.length,
      scale3: ops3.length,
      scale5: ops5.length,
    },
    idealExpectationZ: ideal.expectationZ,
    expectationByScale: {
      scale1: e1,
      scale3: e3,
      scale5: e5,
    },
    extrapolatedExpectationZ,
    noisyProbabilitiesScale1: p1,
    extrapolatedProbabilities,
    simulationMode: useExactDensity ? 'exact_density_depolarizing' : 'monte_carlo_pauli',
  };
}

/**
 * Iterative Quantum Amplitude Estimation (IQAE, Grinko et al. 2021) backed by the exact
 * statevector simulator. Constructs Grover iterates Q^k A |0> where Q = -A S_0 A† S_χ
 * and maintains Chernoff-Hoeffding confidence bounds [thetaLower, thetaUpper] until
 * the target amplitude interval half-width reaches <= epsilon.
 */
export function runIterativeQuantumAmplitudeEstimation(params: {
  numQubits: number;
  statePrepOps: ParsedQasmOp[];
  isGoodState: (basisIndex: number) => boolean;
  epsilon?: number;
  alpha?: number;
  maxRounds?: number;
  seed?: number;
}): IqaeResult {
  const numQubits = Math.min(10, Math.max(2, params.numQubits));
  const epsilon = Math.max(1e-4, Math.min(0.25, params.epsilon ?? 0.02));
  const alpha = Math.max(1e-4, Math.min(0.5, params.alpha ?? 0.05));
  const maxRounds = params.maxRounds ?? 20;
  const dim = 1 << numQubits;

  const inversePrepOps = params.statePrepOps.map(inverseQasmOp).reverse();

  const applyGroverPower = (k: number): number => {
    const re = new Float64Array(dim);
    const im = new Float64Array(dim);
    re[0] = 1.0;

    // |ψ> = A |0>
    for (const op of params.statePrepOps) {
      applyParsedOpToStatevector(re, im, numQubits, op);
    }

    for (let iter = 0; iter < k; iter++) {
      // S_χ: flip phase of good states
      for (let i = 0; i < dim; i++) {
        if (params.isGoodState(i)) {
          re[i] = -re[i];
          im[i] = -im[i];
        }
      }
      // A†
      for (const op of inversePrepOps) {
        applyParsedOpToStatevector(re, im, numQubits, op);
      }
      // (2|0><0| - I): keep index 0, negate all non-zero indices
      for (let i = 1; i < dim; i++) {
        re[i] = -re[i];
        im[i] = -im[i];
      }
      // A
      for (const op of params.statePrepOps) {
        applyParsedOpToStatevector(re, im, numQubits, op);
      }
    }

    let goodProb = 0;
    for (let i = 0; i < dim; i++) {
      if (params.isGoodState(i)) {
        goodProb += re[i] * re[i] + im[i] * im[i];
      }
    }
    return Math.max(0, Math.min(1, goodProb));
  };

  const exactAmplitude = applyGroverPower(0);
  let thetaLower = 0;
  let thetaUpper = Math.PI / 2;

  let rng = (params.seed ?? 0x49514145) >>> 0;
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  const twoPi = Math.PI * 2;
  const mod2Pi = (x: number) => ((x % twoPi) + twoPi) % twoPi;

  const findNextK = (kPrev: number, tl: number, tu: number): { k: number; upHalf: boolean } => {
    const Kmax = Math.max(1, Math.floor(Math.PI / Math.max(1e-6, tu - tl)));
    const maxFactor = Math.floor((4 * Kmax + 2) / (4 * kPrev + 2));
    for (let k = Math.min(Kmax, Math.max(kPrev + 1, kPrev * Math.max(2, Math.min(4, maxFactor)))); k >= kPrev; k--) {
      const m = 4 * k + 2;
      const thMin = m * tl;
      const thMax = m * tu;
      if (thMax - thMin > Math.PI - 1e-9) continue;
      const a = mod2Pi(thMin);
      const b = mod2Pi(thMax);
      // Either [a, b] lies strictly inside [0, pi] (non-wrapping) or strictly inside [pi, 2pi]
      if (a <= b && b <= Math.PI + 1e-9) {
        return { k, upHalf: true };
      }
      if (a >= Math.PI - 1e-9 && a <= b) {
        return { k, upHalf: false };
      }
    }
    return { k: kPrev, upHalf: mod2Pi((4 * kPrev + 2) * ((tl + tu) / 2)) <= Math.PI };
  };

  const perRoundShots = Math.max(128, Math.ceil((2 * Math.log((2 * maxRounds) / alpha)) / 0.01));
  const ciEps = Math.sqrt(Math.log((2 * maxRounds) / alpha) / (2 * perRoundShots));

  let kCurrent = 0;
  let numOracleQueries = 0;
  const history: IqaeRoundRecord[] = [];

  for (let round = 1; round <= maxRounds; round++) {
    const ampLower = Math.sin(thetaLower) ** 2;
    const ampUpper = Math.sin(thetaUpper) ** 2;
    if ((ampUpper - ampLower) / 2 <= epsilon) break;

    const nextChoice = round === 1 ? { k: 0, upHalf: true } : findNextK(kCurrent, thetaLower, thetaUpper);
    kCurrent = nextChoice.k;
    const m = 4 * kCurrent + 2; // cos((4k+2) * theta) = 1 - 2*P(good | k)

    const pTrue = applyGroverPower(kCurrent);
    let hits = 0;
    for (let s = 0; s < perRoundShots; s++) {
      if (nextRand() < pTrue) hits += 1;
    }
    numOracleQueries += (2 * kCurrent + 1) * perRoundShots;

    const pHat = hits / perRoundShots;
    const pLower = Math.max(0, pHat - ciEps);
    const pUpper = Math.min(1, pHat + ciEps);

    // Invert cos(phi) = 1 - 2*p where phi = m * theta
    const phiA = Math.acos(Math.max(-1, Math.min(1, 1 - 2 * pLower)));
    const phiB = Math.acos(Math.max(-1, Math.min(1, 1 - 2 * pUpper)));
    // On [0, pi], phiA <= phiB (p increases -> 1-2p decreases -> acos increases)
    // On [pi, 2pi], phi = 2pi - acos(...) so flipped: 2pi - phiB <= 2pi - phiA
    const baseThetaMid = (thetaLower + thetaUpper) / 2;
    const period = Math.floor((m * baseThetaMid) / twoPi);
    let candLower: number;
    let candUpper: number;
    if (nextChoice.upHalf) {
      candLower = (period * twoPi + phiA) / m;
      candUpper = (period * twoPi + phiB) / m;
    } else {
      candLower = (period * twoPi + (twoPi - phiB)) / m;
      candUpper = (period * twoPi + (twoPi - phiA)) / m;
    }

    // Intersect cleanly when overlapping; clamp to [0, pi/2]
    const nextL = Math.max(0, Math.max(thetaLower, candLower));
    const nextU = Math.min(Math.PI / 2, Math.min(thetaUpper, candUpper));
    if (nextL <= nextU) {
      thetaLower = nextL;
      thetaUpper = nextU;
    }

    history.push({
      round,
      k: kCurrent,
      shots: perRoundShots,
      observedHits: hits,
      pHat,
      pLower,
      pUpper,
      thetaLower,
      thetaUpper,
      ampLower: Math.sin(thetaLower) ** 2,
      ampUpper: Math.sin(thetaUpper) ** 2,
    });
  }

  const lowerBound = Math.sin(thetaLower) ** 2;
  const upperBound = Math.sin(thetaUpper) ** 2;
  const thetaEstimate = (thetaLower + thetaUpper) / 2;
  const estimatedAmplitude = Math.sin(thetaEstimate) ** 2;
  const absError = Math.abs(estimatedAmplitude - exactAmplitude);

  return {
    numQubits,
    estimatedAmplitude,
    lowerBound,
    upperBound,
    thetaEstimate,
    thetaLower,
    thetaUpper,
    exactAmplitude,
    absError,
    epsilon,
    alpha,
    withinTolerance: absError <= epsilon,
    withinConfidenceInterval: exactAmplitude >= lowerBound - 1e-12 && exactAmplitude <= upperBound + 1e-12,
    numOracleQueries,
    rounds: history.length,
    history,
  };
}

export function runQuantumCircuitSolver(
  presetId: string,
  qasmSource: string,
  shots: number,
  totalTiles: number,
): QuantumSolverResult {
  const sim = simulateQasmStatevector(qasmSource);
  const { numQubits, dim, ops, re, im, probs, depth, expectationZ, warnings } = sim;

  // Deterministic PRNG shot sampling from exact Born probabilities
  const counts = new Int32Array(dim);
  const cdf = new Float64Array(dim);
  let acc = 0;
  for (let i = 0; i < dim; i++) {
    acc += probs[i];
    cdf[i] = acc;
  }
  cdf[dim - 1] = 1.0;

  let seed = 0x20261208 ^ (ops.length * 2654435761);
  for (let s = 0; s < shots; s++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const u = seed / 4294967296;
    let lo = 0;
    let hi = dim - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cdf[mid] < u) lo = mid + 1;
      else hi = mid;
    }
    counts[lo] += 1;
  }

  const ranked = Array.from({ length: dim }, (_, i) => ({
    bitstring: i.toString(2).padStart(numQubits, '0'),
    probability: probs[i],
    shotCount: counts[i],
  }))
    .sort((a, b) => b.probability - a.probability)
    .slice(0, 8);

  const expectationQ15 = Math.max(-32768, Math.min(32767, Math.round(expectationZ * 16384)));

  // Pin anchor tiles in the 4D lattice evenly around the active quantum register
  const safeTotal = Math.max(1, totalTiles);
  const stride = Math.max(1, Math.floor(safeTotal / Math.min(numQubits * 2, 16)));
  const anchorTileIds: number[] = [];
  for (let k = 0; k < Math.min(numQubits * 2, safeTotal); k++) {
    anchorTileIds.push((k * stride) % safeTotal);
  }

  // Exact single-qubit reduced density matrix (partial trace) for Bloch sphere inspection
  const qubitStates: QubitBlochState[] = [];
  for (let q = 0; q < numQubits; q++) {
    const bit = 1 << (numQubits - 1 - q);
    let rho00 = 0;
    let rho11 = 0;
    let rho01Re = 0;
    let rho01Im = 0;

    for (let i = 0; i < dim; i++) {
      if ((i & bit) === 0) {
        const j = i | bit;
        rho00 += re[i] * re[i] + im[i] * im[i];
        rho11 += re[j] * re[j] + im[j] * im[j];
        rho01Re += re[i] * re[j] + im[i] * im[j];
        rho01Im += im[i] * re[j] - re[i] * im[j];
      }
    }

    const bx = Math.max(-1, Math.min(1, 2 * rho01Re));
    const by = Math.max(-1, Math.min(1, -2 * rho01Im));
    const bz = Math.max(-1, Math.min(1, rho00 - rho11));
    const blochRadius = Math.min(1, Math.sqrt(bx * bx + by * by + bz * bz));
    const purity = Math.min(1, Math.max(0.5, (1 + bx * bx + by * by + bz * bz) / 2));

    const thetaRad =
      blochRadius > 1e-6
        ? Math.acos(Math.max(-1, Math.min(1, bz / blochRadius)))
        : rho11 > rho00
        ? Math.PI
        : 0;
    const phiRad = Math.abs(bx) < 1e-6 && Math.abs(by) < 1e-6 ? 0 : Math.atan2(by, bx);

    qubitStates.push({
      qubitId: q,
      x: Number(bx.toFixed(4)),
      y: Number(by.toFixed(4)),
      z: Number(bz.toFixed(4)),
      thetaRad: Number(thetaRad.toFixed(4)),
      phiRad: Number(phiRad.toFixed(4)),
      prob0: Number(rho00.toFixed(4)),
      prob1: Number(rho11.toFixed(4)),
      alphaMag: Number(Math.sqrt(Math.max(0, rho00)).toFixed(4)),
      betaMag: Number(Math.sqrt(Math.max(0, rho11)).toFixed(4)),
      purity: Number(purity.toFixed(4)),
      blochRadius: Number(blochRadius.toFixed(4)),
    });
  }

  return {
    presetId,
    numQubits,
    gateCount: ops.length,
    depth,
    shots,
    expectationZ,
    expectationQ15,
    topBitstrings: ranked,
    qubitStates,
    anchorTileIds,
    parseWarnings: warnings,
  };
}
