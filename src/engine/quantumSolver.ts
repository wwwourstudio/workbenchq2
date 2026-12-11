import type {
  BlochTraceStep,
  QubitBlochState,
  QuantumCircuitPreset,
  QuantumSolverResult,
} from '../types/workbench.ts';
import { preprocessOpenQasmControlFlow } from './qirCompiler.ts';

export const MAX_SOLVER_QUBITS = 16;

export const QUANTUM_CIRCUIT_PRESETS: QuantumCircuitPreset[] = [
  {
    id: 'qaoa_maxcut_6q',
    name: 'QAOA MaxCut Ring (6Q)',
    category: 'QAOA',
    numQubits: 6,
    description:
      '2-layer alternating cost/mixer ansatz finding maximum cut partitions on a 6-node hardware graph.',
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
    id: 'vqe_h2_4q',
    name: 'VQE H2 Ground-State Ansatz (4Q)',
    category: 'VQE',
    numQubits: 4,
    description:
      'Hardware-efficient UCCSD-inspired variational trial preparing entangled molecular orbitals.',
    qasm: `OPENQASM 3.0;
qubit[4] q;
x q[0]; x q[1];
ry(0.62) q[0]; ry(-0.44) q[1]; ry(0.31) q[2]; ry(-0.28) q[3];
cx q[0], q[1]; cx q[1], q[2]; cx q[2], q[3];
rz(0.54) q[2]; ry(0.41) q[3];
cx q[2], q[3]; cx q[1], q[2];`,
  },
  {
    id: 'ghz_entangle_6q',
    name: 'GHZ Parity Anchor (6Q)',
    category: 'Entanglement',
    numQubits: 6,
    description:
      'Maximal 6-qubit Greenberger-Horne-Zeilinger superposition testing global parity correlation.',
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
    id: 'grover_oracle_5q',
    name: 'Grover Phase Oracle (5Q)',
    category: 'Oracle',
    numQubits: 5,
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
    id: 'surface_d3_8q',
    name: 'Surface-Code d=3 Parity (8Q)',
    category: 'QEC',
    numQubits: 8,
    description:
      'Data + ancilla stabilizer parity extraction gadget preparing syndrome readout for QEC decoding.',
    qasm: `OPENQASM 3.0;
qubit[8] q;
h q[0]; ry(0.24) q[2]; h q[4];
h q[6]; h q[7];
cx q[0], q[6]; cx q[1], q[6]; cx q[2], q[6];
cx q[3], q[7]; cx q[4], q[7]; cx q[5], q[7];
h q[6]; h q[7];`,
  },
  {
    id: 'ghz_16q',
    name: 'Wide Register Entangler (16Q)',
    category: 'Entanglement',
    numQubits: 16,
    description:
      'Full 16-qubit (65,536-state) GHZ ladder + Rzz phase sweep exercising exact vector-chunked statevector execution.',
    qasm: `OPENQASM 3.0;
qubit[16] q;
h q[0];
for int i in [0:14] { cx q[i], q[i+1]; }
rzz(0.35) q[0], q[15];`,
  },
];

interface ParsedOp {
  gate: string;
  targets: number[];
  angle?: number;
  params?: number[];
  rawLabel: string;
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
      maxQubit = Math.max(maxQubit, Math.min(MAX_SOLVER_QUBITS, parseInt(declMatch[1], 10)));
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

    const opMatch = stmt.match(/^([a-zA-Z][a-zA-Z0-9]*)(?:\(\s*([^)]*)\s*\))?\s+(.+)$/);
    if (!opMatch) {
      warnings.push(`Skipped unrecognized line: "${stmt}"`);
      continue;
    }

    const gate = opMatch[1].toLowerCase();
    const params: number[] = [];
    if (opMatch[2] !== undefined) {
      for (const rawPart of opMatch[2].split(',')) {
        const trimmed = rawPart.trim();
        if (!trimmed) continue;
        const parsed = parseQasmAngle(trimmed);
        if (parsed === undefined) {
          warnings.push(`Unsupported angle expression "${trimmed}" on gate ${gate}; defaulted to pi/2`);
          params.push(Math.PI / 2);
        } else {
          params.push(parsed);
        }
      }
    }
    const angle = params[0];
    const argsRaw = opMatch[3].split(',').map((a) => a.trim());
    const targets: number[] = [];

    for (const arg of argsRaw) {
      const qm = arg.match(/(\d+)/);
      if (qm) {
        const qIdx = parseInt(qm[1], 10);
        if (qIdx >= 0 && qIdx < MAX_SOLVER_QUBITS) {
          targets.push(qIdx);
          maxQubit = Math.max(maxQubit, qIdx + 1);
        }
      }
    }

    if (targets.length > 0) {
      ops.push({ gate, targets, angle, params, rawLabel: stmt });
    }
  }

  return {
    numQubits: Math.min(MAX_SOLVER_QUBITS, Math.max(2, maxQubit)),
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

function applyParsedOp(
  op: ParsedOp,
  re: Float64Array,
  im: Float64Array,
  numQubits: number,
  qubitDepth: Int32Array,
  warnings: string[],
): void {
  const dim = 1 << numQubits;
  const invSqrt2 = Math.SQRT1_2;
  const q0 = op.targets[0];
  const q1 = op.targets[1];
  const q2 = op.targets[2];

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
    case 'sdg':
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, 0, -1);
      qubitDepth[q0] += 1;
      break;
    case 't': {
      const c = Math.cos(Math.PI / 4);
      const s = Math.sin(Math.PI / 4);
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, c, s);
      qubitDepth[q0] += 1;
      break;
    }
    case 'tdg': {
      const c = Math.cos(Math.PI / 4);
      const s = Math.sin(Math.PI / 4);
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, c, -s);
      qubitDepth[q0] += 1;
      break;
    }
    case 'sx':
      applySingleQubitMatrix(re, im, numQubits, q0, 0.5, 0.5, 0.5, -0.5, 0.5, -0.5, 0.5, 0.5);
      qubitDepth[q0] += 1;
      break;
    case 'sxdg':
      applySingleQubitMatrix(re, im, numQubits, q0, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, 0.5, -0.5);
      qubitDepth[q0] += 1;
      break;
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
    case 'p':
    case 'u1': {
      const phi = op.angle ?? Math.PI / 2;
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, Math.cos(phi), Math.sin(phi));
      qubitDepth[q0] += 1;
      break;
    }
    case 'u':
    case 'u3': {
      const theta = op.params?.[0] ?? op.angle ?? Math.PI / 2;
      const phi = op.params?.[1] ?? 0;
      const lambda = op.params?.[2] ?? Math.PI;
      const ct = Math.cos(theta / 2);
      const st = Math.sin(theta / 2);
      applySingleQubitMatrix(
        re,
        im,
        numQubits,
        q0,
        ct,
        0,
        -st * Math.cos(lambda),
        -st * Math.sin(lambda),
        st * Math.cos(phi),
        st * Math.sin(phi),
        ct * Math.cos(phi + lambda),
        ct * Math.sin(phi + lambda),
      );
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
    case 'cp':
    case 'cphase': {
      if (q1 === undefined || q0 === q1) break;
      const phi = op.angle ?? Math.PI / 2;
      const c = Math.cos(phi);
      const s = Math.sin(phi);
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
      const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 1;
      qubitDepth[q0] = nextD;
      qubitDepth[q1] = nextD;
      break;
    }
    case 'rxx': {
      if (q1 === undefined || q0 === q1) break;
      const a = (op.angle ?? Math.PI / 2) / 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const b0 = 1 << (numQubits - 1 - q0);
      const b1 = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        if ((i & b0) !== 0) continue;
        const j = i ^ b0 ^ b1;
        const ar = re[i];
        const ai = im[i];
        const br = re[j];
        const bi = im[j];
        // exp(-i a X⊗X) = cos(a)I - i sin(a)(X⊗X)
        re[i] = c * ar + s * bi;
        im[i] = c * ai - s * br;
        re[j] = c * br + s * ai;
        im[j] = c * bi - s * ar;
      }
      const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 2;
      qubitDepth[q0] = nextD;
      qubitDepth[q1] = nextD;
      break;
    }
    case 'ryy': {
      if (q1 === undefined || q0 === q1) break;
      const a = (op.angle ?? Math.PI / 2) / 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const b0 = 1 << (numQubits - 1 - q0);
      const b1 = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        if ((i & b0) !== 0) continue;
        const j = i ^ b0 ^ b1;
        const same = ((i & b1) !== 0) === ((i & b0) !== 0);
        // Same parity bits (00, 11) have YY = -1 -> +i sin(a); opposite parity have YY = +1 -> -i sin(a)
        const sSigned = same ? -s : s;
        const ar = re[i];
        const ai = im[i];
        const br = re[j];
        const bi = im[j];
        re[i] = c * ar + sSigned * bi;
        im[i] = c * ai - sSigned * br;
        re[j] = c * br + sSigned * ai;
        im[j] = c * bi - sSigned * ar;
      }
      const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 2;
      qubitDepth[q0] = nextD;
      qubitDepth[q1] = nextD;
      break;
    }
    case 'rzz': {
      if (q1 === undefined || q0 === q1) break;
      const a = (op.angle ?? Math.PI / 2) / 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const b0 = 1 << (numQubits - 1 - q0);
      const b1 = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        const p0 = (i & b0) !== 0;
        const p1 = (i & b1) !== 0;
        const sinTerm = p0 === p1 ? -s : s;
        const r = re[i];
        const m = im[i];
        re[i] = r * c - m * sinTerm;
        im[i] = r * sinTerm + m * c;
      }
      const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 2;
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
    case 'ccx':
    case 'toffoli': {
      if (q1 === undefined || q2 === undefined || q0 === q1 || q0 === q2 || q1 === q2) break;
      const c0 = 1 << (numQubits - 1 - q0);
      const c1 = 1 << (numQubits - 1 - q1);
      const tBit = 1 << (numQubits - 1 - q2);
      for (let i = 0; i < dim; i++) {
        if ((i & c0) !== 0 && (i & c1) !== 0 && (i & tBit) === 0) {
          const j = i | tBit;
          const tr = re[i];
          const ti = im[i];
          re[i] = re[j];
          im[i] = im[j];
          re[j] = tr;
          im[j] = ti;
        }
      }
      const nextD = Math.max(qubitDepth[q0], qubitDepth[q1], qubitDepth[q2]) + 6;
      qubitDepth[q0] = nextD;
      qubitDepth[q1] = nextD;
      qubitDepth[q2] = nextD;
      break;
    }
    case 'cswap':
    case 'fredkin': {
      if (q1 === undefined || q2 === undefined || q0 === q1 || q0 === q2 || q1 === q2) break;
      const cBit = 1 << (numQubits - 1 - q0);
      const b1 = 1 << (numQubits - 1 - q1);
      const b2 = 1 << (numQubits - 1 - q2);
      for (let i = 0; i < dim; i++) {
        if ((i & cBit) !== 0 && (i & b1) !== 0 && (i & b2) === 0) {
          const j = (i & ~b1) | b2;
          const tr = re[i];
          const ti = im[i];
          re[i] = re[j];
          im[i] = im[j];
          re[j] = tr;
          im[j] = ti;
        }
      }
      const nextD = Math.max(qubitDepth[q0], qubitDepth[q1], qubitDepth[q2]) + 7;
      qubitDepth[q0] = nextD;
      qubitDepth[q1] = nextD;
      qubitDepth[q2] = nextD;
      break;
    }
    default:
      warnings.push(`Unsupported gate "${op.gate}" ignored`);
  }
}

export function computeSingleQubitBlochStates(
  re: Float64Array,
  im: Float64Array,
  numQubits: number,
): QubitBlochState[] {
  const dim = 1 << numQubits;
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
  return qubitStates;
}

function solveInternal(
  presetId: string,
  qasmSource: string,
  shots: number,
  totalTiles: number,
  captureTrace: boolean,
): QuantumSolverResult & { traceSteps: BlochTraceStep[] } {
  const expandedSource = /\b(for|gate)\b/.test(qasmSource)
    ? preprocessOpenQasmControlFlow(qasmSource).expandedQasm
    : qasmSource;
  const { numQubits, ops, warnings } = parseQasm(expandedSource);
  const dim = 1 << numQubits;
  const re = new Float64Array(dim);
  const im = new Float64Array(dim);
  re[0] = 1.0;

  const qubitDepth = new Int32Array(numQubits);
  const traceSteps: BlochTraceStep[] = [];

  if (captureTrace) {
    traceSteps.push({
      stepIndex: 0,
      gateLabel: 'Init |0⟩⊗ⁿ',
      targetQubits: [],
      qubitStates: computeSingleQubitBlochStates(re, im, numQubits),
    });
  }

  const maxTraceSnapshots = 48;
  const strideSnap = Math.max(1, Math.ceil(ops.length / maxTraceSnapshots));

  for (let idx = 0; idx < ops.length; idx++) {
    const op = ops[idx];
    applyParsedOp(op, re, im, numQubits, qubitDepth, warnings);
    if (captureTrace && ((idx + 1) % strideSnap === 0 || idx === ops.length - 1)) {
      traceSteps.push({
        stepIndex: traceSteps.length,
        gateLabel: op.rawLabel.replace(/;$/, ''),
        targetQubits: op.targets,
        qubitStates: computeSingleQubitBlochStates(re, im, numQubits),
      });
    }
  }

  // Exact probabilities, Pauli-Z on q[0], and nearest-neighbor <Z0 Z1> parity expectation
  const probs = new Float64Array(dim);
  let expZ = 0;
  let expZZ = 0;
  const bit0Mask = 1 << (numQubits - 1);
  const bit1Mask = 1 << (numQubits - 2);
  for (let i = 0; i < dim; i++) {
    const p = re[i] * re[i] + im[i] * im[i];
    probs[i] = p;
    const z0 = (i & bit0Mask) === 0 ? 1 : -1;
    const z1 = (i & bit1Mask) === 0 ? 1 : -1;
    expZ += z0 * p;
    expZZ += z0 * z1 * p;
  }

  // Deterministic PRNG shot sampling via exact cumulative probabilities + binary search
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

  // O(dim) top-8 partial selection (avoids allocating 65,536 strings/objects for 16Q circuits)
  const topN = Math.min(8, dim);
  const topIdx = new Int32Array(topN).fill(-1);
  const topProb = new Float64Array(topN).fill(-1);
  for (let i = 0; i < dim; i++) {
    const p = probs[i];
    if (p <= topProb[topN - 1]) continue;
    let pos = topN - 1;
    while (pos > 0 && p > topProb[pos - 1]) {
      topProb[pos] = topProb[pos - 1];
      topIdx[pos] = topIdx[pos - 1];
      pos -= 1;
    }
    topProb[pos] = p;
    topIdx[pos] = i;
  }

  const ranked: Array<{ bitstring: string; probability: number; shotCount: number }> = [];
  for (let k = 0; k < topN; k++) {
    const idx = topIdx[k];
    if (idx < 0) break;
    ranked.push({
      bitstring: idx.toString(2).padStart(numQubits, '0'),
      probability: probs[idx],
      shotCount: counts[idx],
    });
  }

  const depth = Math.max(1, ...Array.from(qubitDepth));
  const expectationQ15 = Math.max(-32768, Math.min(32767, Math.round(expZ * 16384)));

  const safeTotal = Math.max(1, totalTiles);
  const stride = Math.max(1, Math.floor(safeTotal / Math.min(numQubits * 2, 16)));
  const anchorTileIds: number[] = [];
  for (let k = 0; k < Math.min(numQubits * 2, safeTotal); k++) {
    anchorTileIds.push((k * stride) % safeTotal);
  }

  const qubitStates = computeSingleQubitBlochStates(re, im, numQubits);

  return {
    presetId,
    numQubits,
    gateCount: ops.length,
    depth,
    shots,
    expectationZ: expZ,
    expectationZZ: Number(expZZ.toFixed(4)),
    expectationQ15,
    topBitstrings: ranked,
    qubitStates,
    anchorTileIds,
    parseWarnings: warnings,
    traceSteps,
  };
}

export function runQuantumCircuitSolver(
  presetId: string,
  qasmSource: string,
  shots: number,
  totalTiles: number,
): QuantumSolverResult {
  const { traceSteps: _omit, ...result } = solveInternal(presetId, qasmSource, shots, totalTiles, false);
  return result;
}

export function runQuantumCircuitSolverWithTrace(
  presetId: string,
  qasmSource: string,
  shots: number,
  totalTiles: number,
): QuantumSolverResult & { traceSteps: BlochTraceStep[] } {
  return solveInternal(presetId, qasmSource, shots, totalTiles, true);
}
