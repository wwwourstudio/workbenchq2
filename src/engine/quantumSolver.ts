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

interface ParsedOp {
  gate: string;
  targets: number[];
  angle?: number;
}

function parseQasmAngle(raw?: string): number | undefined {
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

function parseQasm(qasmText: string): { numQubits: number; ops: ParsedOp[]; warnings: string[] } {
  const warnings: string[] = [];
  let maxQubit = 1;
  const ops: ParsedOp[] = [];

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

    const opMatch = stmt.match(/^([a-zA-Z]+)(?:\(\s*([^)]+)\s*\))?\s+(.+)$/);
    if (!opMatch) {
      warnings.push(`Skipped unrecognized line: "${stmt}"`);
      continue;
    }

    const gate = opMatch[1].toLowerCase();
    const angle = parseQasmAngle(opMatch[2]);
    if (opMatch[2] !== undefined && angle === undefined) {
      warnings.push(`Unsupported angle expression "${opMatch[2]}" on gate ${gate}; defaulted to pi/2`);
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
      ops.push({ gate, targets, angle });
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

export function runQuantumCircuitSolver(
  presetId: string,
  qasmSource: string,
  shots: number,
  totalTiles: number,
): QuantumSolverResult {
  const expandedSource =
    /\b(for|gate)\b/.test(qasmSource)
      ? preprocessOpenQasmControlFlow(qasmSource).expandedQasm
      : qasmSource;
  const { numQubits, ops, warnings } = parseQasm(expandedSource);
  const dim = 1 << numQubits;
  const re = new Float64Array(dim);
  const im = new Float64Array(dim);
  re[0] = 1.0;

  const invSqrt2 = Math.SQRT1_2;
  const qubitDepth = new Int32Array(numQubits);

  for (const op of ops) {
    const q0 = op.targets[0];
    const q1 = op.targets[1];

    switch (op.gate) {
      case 'h':
        applySingleQubitMatrix(re, im, numQubits, q0, invSqrt2, 0, invSqrt2, 0, invSqrt2, 0, -invSqrt2, 0);
        qubitDepth[q0] += 1;
        break;
      case 'x':
        applySingleQubitMatrix(re, im, numQubits, q0, 0, 0, 1, 0, 1, 0, 0, 0);
        qubitDepth[q0] += 1;
        break;
      case 'y':
        applySingleQubitMatrix(re, im, numQubits, q0, 0, 0, 0, -1, 0, 1, 0, 0);
        qubitDepth[q0] += 1;
        break;
      case 'z':
        applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, -1, 0);
        qubitDepth[q0] += 1;
        break;
      case 's':
        applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, 0, 1);
        qubitDepth[q0] += 1;
        break;
      case 't': {
        const c = Math.cos(Math.PI / 4);
        const s = Math.sin(Math.PI / 4);
        applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, c, s);
        qubitDepth[q0] += 1;
        break;
      }
      case 'rx': {
        const theta = op.angle ?? Math.PI / 2;
        const c = Math.cos(theta / 2);
        const s = Math.sin(theta / 2);
        applySingleQubitMatrix(re, im, numQubits, q0, c, 0, 0, -s, 0, -s, c, 0);
        qubitDepth[q0] += 1;
        break;
      }
      case 'ry': {
        const theta = op.angle ?? Math.PI / 2;
        const c = Math.cos(theta / 2);
        const s = Math.sin(theta / 2);
        applySingleQubitMatrix(re, im, numQubits, q0, c, 0, -s, 0, s, 0, c, 0);
        qubitDepth[q0] += 1;
        break;
      }
      case 'rz': {
        const theta = op.angle ?? Math.PI / 2;
        const c = Math.cos(theta / 2);
        const s = Math.sin(theta / 2);
        applySingleQubitMatrix(re, im, numQubits, q0, c, -s, 0, 0, 0, 0, c, s);
        qubitDepth[q0] += 1;
        break;
      }
      case 'cx':
      case 'cnot': {
        if (q1 === undefined || q0 === q1) break;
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
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 1;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
        break;
      }
      case 'cz': {
        if (q1 === undefined || q0 === q1) break;
        const ctrlBit = 1 << (numQubits - 1 - q0);
        const targBit = 1 << (numQubits - 1 - q1);
        for (let i = 0; i < dim; i++) {
          if ((i & ctrlBit) !== 0 && (i & targBit) !== 0) {
            re[i] = -re[i];
            im[i] = -im[i];
          }
        }
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 1;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
        break;
      }
      case 'swap': {
        if (q1 === undefined || q0 === q1) break;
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
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 3;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
        break;
      }
      default:
        warnings.push(`Unsupported gate "${op.gate}" ignored`);
    }
  }

  // Exact probabilities & Pauli-Z expectation on q[0]..q[n-1] parity
  const probs = new Float64Array(dim);
  let expZ = 0;
  for (let i = 0; i < dim; i++) {
    const p = re[i] * re[i] + im[i] * im[i];
    probs[i] = p;
    // Parity of bit 0 (first qubit) & overall parity blend for non-trivial readout
    const zSign = (i & (1 << (numQubits - 1))) === 0 ? 1 : -1;
    expZ += zSign * p;
  }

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

  const depth = Math.max(1, ...Array.from(qubitDepth));
  const expectationQ15 = Math.max(-32768, Math.min(32767, Math.round(expZ * 16384)));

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
        // psi_i * conj(psi_j) = (re[i] + i*im[i]) * (re[j] - i*im[j])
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
    expectationZ: expZ,
    expectationQ15,
    topBitstrings: ranked,
    qubitStates,
    anchorTileIds,
    parseWarnings: warnings,
  };
}
