/**
 * Surprise-routed simulation: split a circuit into the parts the browser can run exactly and
 * the parts that truly need a QPU.
 *
 * 1. Parse QASM with no 10-qubit cap (loops unrolled, registers flattened).
 * 2. Split into independent components (qubits that never share a gate). Exact, free win.
 * 3. Route each component:
 *    - stabilizer: only Clifford gates → exact tableau sim, thousands of qubits (Gottesman–Knill).
 *    - dense: small enough for a statevector in browser memory (≤ DENSE_MAX_QUBITS).
 *    - tiled: an auto-tiling plan (chain / grid / cube / 4D lattice) keeps the border cost low
 *      enough to fit. This is a plan with a memory estimate; the browser does not run it yet.
 *    - qpu: none of the above fits. Only these components are billed as QPU shots.
 *
 * Tiling cannot beat the wall for scramblers: when gates cross every border, the border cost
 * equals the qubit count, and the planner says so.
 */

import { StabilizerTableau } from './stabilizerSim.ts';
import { preprocessOpenQasmControlFlow } from './qirCompiler.ts';
import { MatrixProductState, MPS_DEFAULT_MAX_BOND, mpsGateMatrix } from './mpsSim.ts';

export const ROUTER_MAX_QUBITS = 100_000;
export const ROUTER_MAX_OPS = 400_000;
export const DENSE_MAX_QUBITS = 20;
/** Peak tiled cost (bits) that still fits a browser tab: 2^26 complex amplitudes ≈ 1 GB. */
export const TILED_MAX_BITS = 26;
/** Chain border bits up to which the browser runs the matrix product state (bond ≤ 2^10 before the cap). */
export const MPS_RUN_MAX_BITS = 10;
/** Above this truncated weight the tiled answer is not trusted and the part goes to the QPU. */
export const MPS_MAX_DISCARD = 0.01;

export interface RouterOp {
  gate: string;
  qubits: number[];
  angle?: number;
}

export interface ParsedRouterCircuit {
  numQubits: number;
  ops: RouterOp[];
  warnings: string[];
  /**
   * Qubits with mid-circuit measurement, reset or classically controlled gates. The browser
   * routes assume every qubit is measured once at the end, so these go to the QPU.
   */
  midCircuitQubits: number[];
}

export type RouteKind = 'stabilizer' | 'dense' | 'tiled' | 'qpu';
export type TilingGeometry = 'chain' | 'grid' | 'cube' | 'lattice4d';

export interface TilingPlan {
  geometry: TilingGeometry;
  dims: number;
  tileQubits: number;
  tiles: number;
  /** Largest number of bits a border must carry along the best sweep axis. */
  borderBits: number;
  /** borderBits + tileQubits: log2 of the amplitudes held at the worst moment. */
  peakBits: number;
  feasible: boolean;
  /** Border bits of the plain chain (one qubit per tile): log2 of the largest MPS bond needed. */
  chainBorderBits: number;
}

export interface ComponentReport {
  id: number;
  qubits: number[];
  gateCount: number;
  twoQubitGates: number;
  nonCliffordGates: number;
  route: RouteKind;
  reason: string;
  plan?: TilingPlan;
  /** Exact results when the browser ran it. */
  entropyBits?: number;
  topOutcomes?: Array<{ bits: string; count: number }>;
  shotsRun?: number;
  runMs?: number;
  /** Tiled only: whether the browser actually ran it (false = plan only). */
  executed?: boolean;
  /** Tiled only: the largest bond the matrix product state used, and the weight it cut off. */
  maxBond?: number;
  discardedWeight?: number;
}

export interface RouterReport {
  numQubits: number;
  totalGates: number;
  components: ComponentReport[];
  idleQubits: number;
  browserQubits: number;
  qpuQubits: number;
  /** Share of qubits the browser handled exactly or planned locally (0–100). */
  browserSharePct: number;
  shotsRequested: number;
  /** QPU shots needed: shots × QPU-routed components (independent parts batch in parallel). */
  qpuShots: number;
  /** QPU shots a naive "send everything" plan would bill. */
  naiveQpuShots: number;
  warnings: string[];
  runMs: number;
}

// ---------------------------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------------------------

const HALF_PI = Math.PI / 2;

export function parseRouterAngle(raw?: string): number | undefined {
  if (raw === undefined) return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, '');
  if (!cleaned) return undefined;
  const numeric = Number(cleaned);
  if (Number.isFinite(numeric)) return numeric;
  const m = cleaned.match(/^([+-]?(?:\d*\.?\d+)?)(\*?)(?:pi|π)(?:\/(\d*\.?\d+))?$/);
  if (!m) return undefined;
  let coeff = 1;
  if (m[1] === '-') coeff = -1;
  else if (m[1] && m[1] !== '+') coeff = Number(m[1]);
  const div = m[3] ? Number(m[3]) : 1;
  if (!Number.isFinite(coeff) || !Number.isFinite(div) || div === 0) return undefined;
  return (coeff * Math.PI) / div;
}

/** Integer arithmetic on + - * and parentheses, with no eval. */
function evalIntExpr(expr: string): number | undefined {
  const s = expr.replace(/\s+/g, '');
  if (!/^[\d+\-*()]+$/.test(s)) return undefined;
  let pos = 0;
  const parseExpr = (): number | undefined => {
    let v = parseTerm();
    while (v !== undefined && (s[pos] === '+' || s[pos] === '-')) {
      const op = s[pos++];
      const r = parseTerm();
      if (r === undefined) return undefined;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  const parseTerm = (): number | undefined => {
    let v = parseFactor();
    while (v !== undefined && s[pos] === '*') {
      pos++;
      const r = parseFactor();
      if (r === undefined) return undefined;
      v *= r;
    }
    return v;
  };
  const parseFactor = (): number | undefined => {
    if (s[pos] === '-') {
      pos++;
      const f = parseFactor();
      return f === undefined ? undefined : -f;
    }
    if (s[pos] === '(') {
      pos++;
      const v = parseExpr();
      if (s[pos] !== ')') return undefined;
      pos++;
      return v;
    }
    const m = s.slice(pos).match(/^\d+/);
    if (!m) return undefined;
    pos += m[0].length;
    return Number(m[0]);
  };
  const v = parseExpr();
  return pos === s.length ? v : undefined;
}

/** Substitute a loop variable inside every [...] index or range, then fold the arithmetic. */
function substituteIndex(body: string, v: string, value: number): string {
  const varRe = new RegExp(`\\b${v}\\b`, 'g');
  return body.replace(/\[([^\]]+)\]/g, (whole, inner: string) => {
    if (!new RegExp(`\\b${v}\\b`).test(inner)) return whole;
    const parts = inner.split(':').map((part) => {
      const replaced = part.replace(varRe, `(${value})`);
      const val = evalIntExpr(replaced);
      return val === undefined ? replaced : String(val);
    });
    return `[${parts.join(':')}]`;
  });
}

/**
 * Unroll `for uint i in [a:b] { … }` and `[a:step:b]` (inclusive), outermost first so inner
 * ranges may use outer variables. Limited only by the op budget.
 */
function unrollForLoops(src: string, warnings: string[]): string {
  const headRe = /for\s+(?:u?int(?:\[\d+\])?\s+)?([a-zA-Z_]\w*)\s+in\s+\[([^\]]*)\]\s*\{/;
  let out = src;
  let budget = ROUTER_MAX_OPS * 2;
  for (let guard = 0; guard < 100_000; guard++) {
    const m = headRe.exec(out);
    if (!m) break;
    const open = m.index + m[0].length - 1;
    let depth = 0;
    let close = -1;
    for (let k = open; k < out.length; k++) {
      if (out[k] === '{') depth++;
      else if (out[k] === '}' && --depth === 0) {
        close = k;
        break;
      }
    }
    if (close < 0) {
      warnings.push('Unclosed for loop; skipped the rest');
      return out.slice(0, m.index);
    }
    const body = out.slice(open + 1, close);
    const bounds = m[2].split(':').map((b) => evalIntExpr(b));
    const [start, step, end] = bounds.length === 3 ? bounds : [bounds[0], 1, bounds[1]];
    const parts: string[] = [];
    if (start === undefined || end === undefined || step === undefined || step === 0 || bounds.length < 2) {
      warnings.push(`Could not unroll loop over ${m[1]} in [${m[2]}]; skipped it`);
    } else {
      for (let i = start; step > 0 ? i <= end : i >= end; i += step) {
        if (--budget < 0) {
          warnings.push(`Loop unrolling stopped at ${ROUTER_MAX_OPS * 2} iterations`);
          break;
        }
        parts.push(substituteIndex(body, m[1], i));
      }
    }
    out = out.slice(0, m.index) + parts.join(';\n') + ';' + out.slice(close + 1);
  }
  return out;
}

export function parseRouterCircuit(qasm: string): ParsedRouterCircuit {
  const warnings: string[] = [];
  let src = qasm.replace(/\r/g, '').replace(/\/\/[^\n]*/g, '');
  src = unrollForLoops(src, warnings);
  if (/\bgate\s+[a-zA-Z_]/.test(src)) src = preprocessOpenQasmControlFlow(src).expandedQasm;

  const registers = new Map<string, { offset: number; size: number }>();
  let numQubits = 0;
  const ops: RouterOp[] = [];
  const measured = new Set<number>();
  const mid = new Set<number>();
  const statements = src
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^OPENQASM\b/i.test(s));

  const resolve = (arg: string): number[] | undefined => {
    const idx = arg.match(/^([a-zA-Z_]\w*)\s*\[\s*(\d+)\s*\]$/);
    if (idx) {
      const reg = registers.get(idx[1]);
      const i = Number(idx[2]);
      if (reg) return i < reg.size ? [reg.offset + i] : undefined;
      if (registers.size === 0) {
        // Bare q[i] with no declaration: grow an implicit register.
        numQubits = Math.max(numQubits, i + 1);
        return [i];
      }
      return undefined;
    }
    const whole = arg.match(/^([a-zA-Z_]\w*)$/);
    if (whole) {
      const reg = registers.get(whole[1]);
      if (reg) return Array.from({ length: reg.size }, (_, k) => reg.offset + k);
    }
    return undefined;
  };

  for (const stmt of statements) {
    const decl =
      stmt.match(/^qubit\s*\[\s*(\d+)\s*\]\s*([a-zA-Z_]\w*)$/i) ??
      stmt.match(/^qreg\s+([a-zA-Z_]\w*)\s*\[\s*(\d+)\s*\]$/i);
    if (decl) {
      const isQreg = /^qreg/i.test(stmt);
      const name = isQreg ? decl[1] : decl[2];
      const size = Number(isQreg ? decl[2] : decl[1]);
      if (numQubits + size > ROUTER_MAX_QUBITS) {
        warnings.push(`Register ${name} would pass ${ROUTER_MAX_QUBITS} qubits; skipped it`);
        continue;
      }
      registers.set(name, { offset: numQubits, size });
      numQubits += size;
      continue;
    }
    if (/^include\s+/i.test(stmt) || /^(?:bit|creg)\b/i.test(stmt) || /^barrier\b/i.test(stmt)) {
      continue;
    }
    // Measurement: `measure q[0] -> c[0]`, `c[0] = measure q[0]`, `measure q`.
    const meas = stmt.match(/^measure\s+(.+?)(?:\s*->.*)?$/i) ?? stmt.match(/=\s*measure\s+(.+)$/i);
    if (meas) {
      for (const q of resolve(meas[1].trim()) ?? []) measured.add(q);
      continue;
    }
    const reset = stmt.match(/^reset\s+(.+)$/i);
    if (reset) {
      for (const q of resolve(reset[1].trim()) ?? []) mid.add(q);
      continue;
    }
    const cond = stmt.match(/^if\s*\(.*?\)\s*(.+)$/i);
    if (cond) {
      // Classically controlled gate: mark its qubits; the browser routes cannot branch on outcomes.
      const target = cond[1].match(/\s(.+)$/);
      for (const a of target ? target[1].split(',') : []) for (const q of resolve(a.trim()) ?? []) mid.add(q);
      continue;
    }
    const m = stmt.match(/^([a-zA-Z_]\w*)(?:\s*\(\s*([^)]*)\s*\))?\s+(.+)$/);
    if (!m) {
      warnings.push(`Skipped unrecognized line: "${stmt.slice(0, 60)}"`);
      continue;
    }
    const gate = m[1].toLowerCase();
    const params = m[2] === undefined ? [] : m[2].split(',').map((x) => parseRouterAngle(x));
    const angle = params[0];
    if (params.some((x) => x === undefined)) {
      warnings.push(`Unsupported angle "${m[2]}" on ${gate}; treated as a non-Clifford angle`);
    }
    const args = m[3].split(',').map((a) => a.trim());
    const resolved = args.map(resolve);
    if (resolved.some((r) => r === undefined)) {
      warnings.push(`Skipped ${gate}: unknown or out-of-range qubit in "${m[3].slice(0, 40)}"`);
      continue;
    }
    const lists = resolved as number[][];
    const width = Math.max(...lists.map((l) => l.length));
    // Broadcast: `h q;` applies to each qubit; `cx a, b;` over whole registers pairs them up.
    for (let k = 0; k < width; k++) {
      const qubits = lists.map((l) => (l.length === 1 ? l[0] : l[k]));
      if (qubits.some((q) => q === undefined) || new Set(qubits).size !== qubits.length) {
        warnings.push(`Skipped ${gate}: repeated or mismatched qubits`);
        break;
      }
      for (const q of qubits) if (measured.has(q)) mid.add(q);
      for (const op of expandGate(gate, qubits, params)) ops.push(op);
      if (ops.length >= ROUTER_MAX_OPS) {
        warnings.push(`Stopped at ${ROUTER_MAX_OPS} gates`);
        return { numQubits, ops, warnings, midCircuitQubits: [...mid].sort((a, b) => a - b) };
      }
    }
  }
  if (mid.size > 0) {
    warnings.push(`${mid.size} qubit${mid.size === 1 ? ' has' : 's have'} mid-circuit measurement, reset or classically controlled gates; their parts go to the QPU`);
  }
  return { numQubits, ops, warnings, midCircuitQubits: [...mid].sort((a, b) => a - b) };
}

/**
 * Rewrite u/u2/u3 into rotations so the Clifford check and every executor understand them:
 * U(θ, φ, λ) = Rz(φ) · Ry(θ) · Rz(λ) up to a global phase, applied in time order rz(λ), ry(θ), rz(φ).
 */
function expandGate(gate: string, qubits: number[], params: Array<number | undefined>): RouterOp[] {
  const p = (i: number) => params[i] ?? Number.NaN;
  if ((gate === 'u' || gate === 'u3') && params.length === 3) {
    return [
      { gate: 'rz', qubits, angle: p(2) },
      { gate: 'ry', qubits, angle: p(0) },
      { gate: 'rz', qubits, angle: p(1) },
    ];
  }
  if (gate === 'u2' && params.length === 2) {
    return [
      { gate: 'rz', qubits, angle: p(1) },
      { gate: 'ry', qubits, angle: HALF_PI },
      { gate: 'rz', qubits, angle: p(0) },
    ];
  }
  return [{ gate, qubits, angle: params.length > 0 ? p(0) : undefined }];
}

// ---------------------------------------------------------------------------------------------
// Clifford classification
// ---------------------------------------------------------------------------------------------

const CLIFFORD_FIXED = new Set(['h', 'x', 'y', 'z', 's', 'sdg', 'id', 'i', 'cx', 'cnot', 'cz', 'swap', 'sx', 'sxdg']);
const ROTATIONS = new Set(['rx', 'ry', 'rz', 'p', 'u1', 'phase']);

/** Quarter turns k for an angle that is a multiple of π/2, else undefined. */
export function quarterTurns(angle: number | undefined): number | undefined {
  if (angle === undefined || !Number.isFinite(angle)) return undefined;
  const k = angle / HALF_PI;
  const r = Math.round(k);
  return Math.abs(k - r) < 1e-9 ? ((r % 4) + 4) % 4 : undefined;
}

export function isCliffordOp(op: RouterOp): boolean {
  if (CLIFFORD_FIXED.has(op.gate)) return true;
  if (ROTATIONS.has(op.gate)) return quarterTurns(op.angle) !== undefined;
  return false;
}

/** Apply a Clifford op to a tableau. `local` maps global qubit ids to tableau indices. */
function applyClifford(t: StabilizerTableau, op: RouterOp, local: (q: number) => number): void {
  const a = local(op.qubits[0]);
  const b = op.qubits.length > 1 ? local(op.qubits[1]) : -1;
  const sPow = (q: number, k: number) => {
    for (let i = 0; i < k; i++) t.s(q);
  };
  switch (op.gate) {
    case 'h':
      t.h(a);
      return;
    case 'x':
      t.x_(a);
      return;
    case 'y':
      t.y(a);
      return;
    case 'z':
      t.zGate(a);
      return;
    case 's':
      t.s(a);
      return;
    case 'sdg':
      t.sdg(a);
      return;
    case 'id':
    case 'i':
      return;
    case 'sx': // √X = H S H (up to global phase)
      t.h(a);
      t.s(a);
      t.h(a);
      return;
    case 'sxdg':
      t.h(a);
      t.sdg(a);
      t.h(a);
      return;
    case 'cx':
    case 'cnot':
      t.cx(a, b);
      return;
    case 'cz':
      t.cz(a, b);
      return;
    case 'swap':
      t.swap(a, b);
      return;
    case 'rz':
    case 'p':
    case 'u1':
    case 'phase':
      sPow(a, quarterTurns(op.angle) ?? 0); // Rz(kπ/2) = S^k up to global phase
      return;
    case 'rx': // Rx = H Rz H
      t.h(a);
      sPow(a, quarterTurns(op.angle) ?? 0);
      t.h(a);
      return;
    case 'ry': {
      // Ry(θ) = S Rx(θ) S†, so in time order: S†, H, S^k, H, S.
      t.sdg(a);
      t.h(a);
      sPow(a, quarterTurns(op.angle) ?? 0);
      t.h(a);
      t.s(a);
      return;
    }
    default:
      throw new Error(`not a Clifford gate: ${op.gate}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------------------------

export function splitComponents(numQubits: number, ops: RouterOp[]): { groups: number[][]; opsByGroup: RouterOp[][]; idle: number } {
  const parent = new Int32Array(numQubits);
  for (let i = 0; i < numQubits; i++) parent[i] = i;
  const find = (v: number): number => {
    while (parent[v] !== v) {
      parent[v] = parent[parent[v]];
      v = parent[v];
    }
    return v;
  };
  const touched = new Uint8Array(numQubits);
  for (const op of ops) {
    for (const q of op.qubits) touched[q] = 1;
    for (let k = 1; k < op.qubits.length; k++) {
      const ra = find(op.qubits[0]);
      const rb = find(op.qubits[k]);
      if (ra !== rb) parent[ra] = rb;
    }
  }
  const index = new Map<number, number>();
  const groups: number[][] = [];
  let idle = 0;
  for (let q = 0; q < numQubits; q++) {
    if (!touched[q]) {
      idle++;
      continue;
    }
    const root = find(q);
    let g = index.get(root);
    if (g === undefined) {
      g = groups.length;
      index.set(root, g);
      groups.push([]);
    }
    groups[g].push(q);
  }
  const opsByGroup: RouterOp[][] = groups.map(() => []);
  for (const op of ops) opsByGroup[index.get(find(op.qubits[0]))!].push(op);
  return { groups, opsByGroup, idle };
}

// ---------------------------------------------------------------------------------------------
// Auto-tiling planner
// ---------------------------------------------------------------------------------------------

const GEOMETRIES: Array<{ geometry: TilingGeometry; dims: number }> = [
  { geometry: 'chain', dims: 1 },
  { geometry: 'grid', dims: 2 },
  { geometry: 'cube', dims: 3 },
  { geometry: 'lattice4d', dims: 4 },
];

/** Order qubits so that neighbours in the coupling graph sit close together (BFS from a low-degree end). */
export function couplingOrder(qubits: number[], ops: RouterOp[]): number[] {
  const adj = new Map<number, Set<number>>();
  for (const q of qubits) adj.set(q, new Set());
  for (const op of ops) {
    for (let i = 0; i < op.qubits.length; i++)
      for (let j = i + 1; j < op.qubits.length; j++) {
        adj.get(op.qubits[i])?.add(op.qubits[j]);
        adj.get(op.qubits[j])?.add(op.qubits[i]);
      }
  }
  const seen = new Set<number>();
  const order: number[] = [];
  const byDegree = [...qubits].sort((a, b) => adj.get(a)!.size - adj.get(b)!.size || a - b);
  for (const start of byDegree) {
    if (seen.has(start)) continue;
    const queue = [start];
    seen.add(start);
    for (let h = 0; h < queue.length; h++) {
      const v = queue[h];
      order.push(v);
      const next = [...adj.get(v)!].filter((u) => !seen.has(u)).sort((a, b) => a - b);
      for (const u of next) {
        seen.add(u);
        queue.push(u);
      }
    }
  }
  return order;
}

/**
 * Lay the ordered qubits into tiles of k on a d-dimensional lattice and sweep each axis.
 * A border's cost is the bits carried by gates crossing it (CX/CZ carry 1 bit of Schmidt rank,
 * other two-qubit gates 2), capped by the qubits on the smaller side. Sweeping slab by slab holds
 * a slab's tensor: its left border + right border + its own qubits, minimized over the sweep axis.
 * This is a cost model for choosing a layout, not a proof of the optimal contraction.
 */
export function planTiling(qubits: number[], ops: RouterOp[]): TilingPlan {
  const m = qubits.length;
  const order = couplingOrder(qubits, ops);
  const pos = new Map<number, number>();
  order.forEach((q, i) => pos.set(q, i));
  const pairs: Array<{ a: number; b: number; bits: number }> = [];
  for (const op of ops) {
    if (op.qubits.length < 2) continue;
    const bits = op.gate === 'cx' || op.gate === 'cnot' || op.gate === 'cz' ? 1 : 2;
    for (let i = 1; i < op.qubits.length; i++) pairs.push({ a: pos.get(op.qubits[0])!, b: pos.get(op.qubits[i])!, bits });
  }
  let best: TilingPlan | undefined;
  let chainBorderBits = m;
  const tileSizes = [1, 2, 4, 8, 12, 16].filter((k) => k <= Math.max(1, m));
  for (const { geometry, dims } of GEOMETRIES) {
    for (const k of tileSizes) {
      const tiles = Math.ceil(m / k);
      const side = Math.max(1, Math.ceil(Math.pow(tiles, 1 / dims) - 1e-9));
      if (dims > 1 && side < 2) continue;
      const coord = (p: number, axis: number) => Math.floor(Math.floor(p / k) / Math.pow(side, axis)) % side;
      let borderBits = m;
      let peakBits = m;
      for (let axis = 0; axis < dims; axis++) {
        const cut = new Float64Array(side + 1);
        const slab = new Float64Array(side);
        for (let p = 0; p < m; p++) slab[coord(p, axis)]++;
        for (const { a, b, bits } of pairs) {
          const ca = coord(a, axis);
          const cb = coord(b, axis);
          if (ca === cb) continue;
          const lo = Math.min(ca, cb);
          const hi = Math.max(ca, cb);
          cut[lo + 1] += bits; // difference array: borders lo+1 … hi
          cut[hi + 1] -= bits;
        }
        // border[c] sits between slab c-1 and slab c; the two ends carry nothing.
        const border = new Float64Array(side + 1);
        let run = 0;
        let worst = 0;
        let left = slab[0];
        for (let c = 1; c < side; c++) {
          run += cut[c];
          // Schmidt rank across a border is also capped by the qubits on its smaller side.
          border[c] = Math.min(run, left, m - left);
          worst = Math.max(worst, border[c]);
          left += slab[c];
        }
        // A slab's tensor carries its left border, its right border and its own qubits.
        let peak = 0;
        for (let c = 0; c < side; c++) peak = Math.max(peak, border[c] + border[c + 1] + slab[c]);
        peak = Math.min(m, peak);
        if (peak < peakBits || (peak === peakBits && worst < borderBits)) {
          peakBits = peak;
          borderBits = worst;
        }
      }
      if (dims === 1 && k === 1) chainBorderBits = borderBits;
      const plan: TilingPlan = { geometry, dims, tileQubits: k, tiles, borderBits, peakBits, feasible: peakBits <= TILED_MAX_BITS, chainBorderBits: 0 };
      if (!best || plan.peakBits < best.peakBits || (plan.peakBits === best.peakBits && plan.dims < best.dims)) best = plan;
    }
  }
  const chosen = best ?? { geometry: 'chain' as const, dims: 1, tileQubits: m, tiles: 1, borderBits: 0, peakBits: m, feasible: m <= TILED_MAX_BITS, chainBorderBits: 0 };
  return { ...chosen, chainBorderBits };
}

// ---------------------------------------------------------------------------------------------
// Dense executor (small components)
// ---------------------------------------------------------------------------------------------

const DENSE_GATES = new Set([...CLIFFORD_FIXED, ...ROTATIONS, 't', 'tdg', 'ccx', 'toffoli', 'crz', 'cp', 'cphase', 'cu1']);

export function denseSupports(op: RouterOp): boolean {
  return DENSE_GATES.has(op.gate) && (!ROTATIONS.has(op.gate) || Number.isFinite(op.angle ?? Number.NaN));
}

/** Statevector run. Qubit j of `qubits` is bit j of the basis index. Returns the probability vector. */
export function runDense(qubits: number[], ops: RouterOp[]): Float64Array {
  const n = qubits.length;
  if (n > DENSE_MAX_QUBITS) throw new Error(`dense run needs ≤ ${DENSE_MAX_QUBITS} qubits`);
  const local = new Map<number, number>();
  qubits.forEach((q, i) => local.set(q, i));
  const dim = 1 << n;
  const re = new Float64Array(dim);
  const im = new Float64Array(dim);
  re[0] = 1;
  const one = (t: number, ar: number, ai: number, br: number, bi: number, cr: number, ci: number, dr: number, di: number) => {
    const bit = 1 << t;
    for (let i = 0; i < dim; i++) {
      if (i & bit) continue;
      const j = i | bit;
      const xr = re[i], xi = im[i], yr = re[j], yi = im[j];
      re[i] = ar * xr - ai * xi + br * yr - bi * yi;
      im[i] = ar * xi + ai * xr + br * yi + bi * yr;
      re[j] = cr * xr - ci * xi + dr * yr - di * yi;
      im[j] = cr * xi + ci * xr + dr * yi + di * yr;
    }
  };
  const phase = (mask: number, th: number) => {
    const c = Math.cos(th), s = Math.sin(th);
    for (let i = 0; i < dim; i++) {
      if ((i & mask) !== mask) continue;
      const xr = re[i], xi = im[i];
      re[i] = c * xr - s * xi;
      im[i] = c * xi + s * xr;
    }
  };
  const r2 = Math.SQRT1_2;
  for (const op of ops) {
    const a = local.get(op.qubits[0])!;
    const b = op.qubits.length > 1 ? local.get(op.qubits[1])! : -1;
    const th = op.angle ?? 0;
    switch (op.gate) {
      case 'h': one(a, r2, 0, r2, 0, r2, 0, -r2, 0); break;
      case 'x': one(a, 0, 0, 1, 0, 1, 0, 0, 0); break;
      case 'y': one(a, 0, 0, 0, -1, 0, 1, 0, 0); break;
      case 'z': phase(1 << a, Math.PI); break;
      case 's': phase(1 << a, HALF_PI); break;
      case 'sdg': phase(1 << a, -HALF_PI); break;
      case 't': phase(1 << a, Math.PI / 4); break;
      case 'tdg': phase(1 << a, -Math.PI / 4); break;
      case 'id': case 'i': break;
      case 'sx': one(a, 0.5, 0.5, 0.5, -0.5, 0.5, -0.5, 0.5, 0.5); break;
      case 'sxdg': one(a, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, 0.5, -0.5); break;
      case 'rx': { const c = Math.cos(th / 2), s = Math.sin(th / 2); one(a, c, 0, 0, -s, 0, -s, c, 0); break; }
      case 'ry': { const c = Math.cos(th / 2), s = Math.sin(th / 2); one(a, c, 0, -s, 0, s, 0, c, 0); break; }
      case 'rz': { const c = Math.cos(th / 2), s = Math.sin(th / 2); one(a, c, -s, 0, 0, 0, 0, c, s); break; }
      case 'p': case 'u1': case 'phase': phase(1 << a, th); break;
      case 'cz': phase((1 << a) | (1 << b), Math.PI); break;
      case 'cp': case 'cphase': case 'cu1': phase((1 << a) | (1 << b), th); break;
      case 'crz': {
        // diag(1, 1, e^{-iθ/2}, e^{iθ/2}) on (control a, target b)
        const ca = 1 << a, cb = 1 << b;
        for (let i = 0; i < dim; i++) {
          if (!(i & ca)) continue;
          const ang = i & cb ? th / 2 : -th / 2;
          const c = Math.cos(ang), s = Math.sin(ang), xr = re[i], xi = im[i];
          re[i] = c * xr - s * xi;
          im[i] = c * xi + s * xr;
        }
        break;
      }
      case 'cx': case 'cnot': case 'ccx': case 'toffoli': case 'swap': {
        if (op.gate === 'swap') {
          const ma = 1 << a, mb = 1 << b;
          for (let i = 0; i < dim; i++) {
            if ((i & ma) && !(i & mb)) {
              const j = (i & ~ma) | mb;
              [re[i], re[j]] = [re[j], re[i]];
              [im[i], im[j]] = [im[j], im[i]];
            }
          }
          break;
        }
        const controls = op.qubits.slice(0, -1).map((q) => 1 << local.get(q)!).reduce((x, y) => x | y, 0);
        const tb = 1 << local.get(op.qubits[op.qubits.length - 1])!;
        for (let i = 0; i < dim; i++) {
          if ((i & controls) !== controls || i & tb) continue;
          const j = i | tb;
          [re[i], re[j]] = [re[j], re[i]];
          [im[i], im[j]] = [im[j], im[i]];
        }
        break;
      }
      default:
        throw new Error(`dense executor does not know ${op.gate}`);
    }
  }
  const probs = new Float64Array(dim);
  for (let i = 0; i < dim; i++) probs[i] = re[i] * re[i] + im[i] * im[i];
  return probs;
}

// ---------------------------------------------------------------------------------------------
// Sampling helpers
// ---------------------------------------------------------------------------------------------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shortBits(bits: string): string {
  return bits.length <= 40 ? bits : `${bits.slice(0, 18)}…${bits.slice(-18)} (${bits.length})`;
}

function topCounts(samples: string[], limit = 4): Array<{ bits: string; count: number }> {
  const counts = new Map<string, number>();
  for (const s of samples) counts.set(s, (counts.get(s) ?? 0) + 1);
  return [...counts.entries()]
    .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))
    .slice(0, limit)
    .map(([bits, count]) => ({ bits: shortBits(bits), count }));
}

/**
 * Sample a stabilizer state exactly. Outcomes are uniform over x0 ⊕ span(b1…bk): one
 * measurement pass gives a point x0 in the support, and row-reducing the X-parts of the
 * stabilizer generators gives the basis. After that, every shot is k random XORs, so any
 * number of shots costs almost nothing, even for thousands of qubits.
 */
export function sampleStabilizer(
  tab: StabilizerTableau,
  shots: number,
  rand: () => number,
): { samples: string[]; entropyBits: number } {
  const n = tab.n;
  const W = (n + 31) >>> 5;
  const copy = tab.clone();
  const x0 = new Uint32Array(W);
  for (let i = 0; i < n; i++) if (copy.measure(i, () => 0.25)) x0[i >>> 5] |= 1 << (i & 31);
  const basis = tab.xSupportBasis();
  const samples: string[] = [];
  const chars = new Array<string>(n);
  for (let s = 0; s < shots; s++) {
    const bits = x0.slice();
    for (const b of basis) if (rand() < 0.5) for (let k = 0; k < W; k++) bits[k] ^= b[k];
    for (let i = 0; i < n; i++) chars[n - 1 - i] = (bits[i >>> 5] >>> (i & 31)) & 1 ? '1' : '0';
    samples.push(chars.join(''));
  }
  return { samples, entropyBits: basis.length };
}

// ---------------------------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------------------------

export function routeCircuit(qasm: string, options: { shots?: number; seed?: number; execute?: boolean } = {}): RouterReport {
  const t0 = nowMs();
  const shots = Math.max(1, Math.min(4096, Math.floor(options.shots ?? 256)));
  const execute = options.execute ?? true;
  const rand = mulberry32(options.seed ?? 0x5eed);
  const parsed = parseRouterCircuit(qasm);
  const warnings = [...parsed.warnings];
  const { groups, opsByGroup, idle } = splitComponents(parsed.numQubits, parsed.ops);
  const midSet = new Set(parsed.midCircuitQubits);

  const components: ComponentReport[] = groups.map((qubits, id) => {
    const ops = opsByGroup[id];
    const nonClifford = ops.filter((op) => !isCliffordOp(op)).length;
    const twoQubit = ops.filter((op) => op.qubits.length > 1).length;
    const base = { id, qubits, gateCount: ops.length, twoQubitGates: twoQubit, nonCliffordGates: nonClifford };
    const tStart = nowMs();

    if (qubits.some((q) => midSet.has(q))) {
      return {
        ...base,
        route: 'qpu',
        reason: 'Mid-circuit measurement, reset or a classically controlled gate: the browser routes assume one measurement at the end, so this part needs a QPU',
        runMs: Math.round(nowMs() - tStart),
      };
    }

    if (nonClifford === 0) {
      const report: ComponentReport = {
        ...base,
        route: 'stabilizer',
        reason: `Only Clifford gates, so the tableau simulates all ${qubits.length} qubits exactly`,
      };
      if (execute) {
        const local = new Map<number, number>();
        qubits.forEach((q, i) => local.set(q, i));
        const tab = new StabilizerTableau(qubits.length);
        for (const op of ops) applyClifford(tab, op, (q) => local.get(q)!);
        const sampled = sampleStabilizer(tab, shots, rand);
        report.entropyBits = sampled.entropyBits;
        report.topOutcomes = topCounts(sampled.samples);
        report.shotsRun = sampled.samples.length;
        if (sampled.samples.length < shots) warnings.push(`Part ${id + 1}: sampled ${sampled.samples.length} of ${shots} shots to keep the tab responsive`);
      }
      report.runMs = Math.round(nowMs() - tStart);
      return report;
    }

    const unsupported = ops.find((op) => !denseSupports(op));
    if (qubits.length <= DENSE_MAX_QUBITS && !unsupported) {
      const report: ComponentReport = {
        ...base,
        route: 'dense',
        reason: `${nonClifford} non-Clifford gate${nonClifford === 1 ? '' : 's'}, but ${qubits.length} qubits fit a statevector (${formatBytes(16 * 2 ** qubits.length)})`,
      };
      if (execute) {
        const probs = runDense(qubits, ops);
        const cdf = new Float64Array(probs.length);
        let acc = 0;
        let h = 0;
        for (let i = 0; i < probs.length; i++) {
          acc += probs[i];
          cdf[i] = acc;
          if (probs[i] > 1e-15) h -= probs[i] * Math.log2(probs[i]);
        }
        const samples: string[] = [];
        for (let s = 0; s < shots; s++) {
          const u = rand() * acc;
          let lo = 0;
          let hi = cdf.length - 1;
          while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (cdf[mid] < u) lo = mid + 1;
            else hi = mid;
          }
          samples.push(lo.toString(2).padStart(qubits.length, '0'));
        }
        report.entropyBits = Math.round(h * 100) / 100;
        report.topOutcomes = topCounts(samples);
        report.shotsRun = shots;
      }
      report.runMs = Math.round(nowMs() - tStart);
      return report;
    }

    const plan = planTiling(qubits, ops);
    const mpsReady = ops.every((op) => op.qubits.length <= 2 && mpsGateMatrix(op.gate, op.angle ?? 0) !== undefined);
    if (mpsReady && plan.chainBorderBits <= MPS_RUN_MAX_BITS) {
      const report: ComponentReport = {
        ...base,
        route: 'tiled',
        plan,
        executed: execute,
        reason: `${qubits.length} qubits is too many for a statevector, but on a chain of tiles no border carries more than ${plan.chainBorderBits} bit${plan.chainBorderBits === 1 ? '' : 's'}, so the matrix product state runs it`,
      };
      if (execute) {
        const local = new Map<number, number>();
        const order = couplingOrder(qubits, ops);
        order.forEach((q, i) => local.set(q, i));
        const mps = new MatrixProductState(qubits.length, MPS_DEFAULT_MAX_BOND);
        for (const op of ops) {
          const g = mpsGateMatrix(op.gate, op.angle ?? 0)!;
          if (op.qubits.length === 1) mps.apply1(local.get(op.qubits[0])!, g);
          else mps.apply2(local.get(op.qubits[0])!, local.get(op.qubits[1])!, g);
        }
        // Samples come back in chain order; put them back in the component's qubit order.
        const raw = mps.sample(shots, rand);
        const samples = raw.map((str) => {
          const m = order.length;
          let out = '';
          for (let i = m - 1; i >= 0; i--) out += str[m - 1 - local.get(qubits[i])!];
          return out;
        });
        report.topOutcomes = topCounts(samples);
        report.shotsRun = shots;
        report.maxBond = mps.maxBondSeen;
        report.discardedWeight = mps.discardedWeight;
        if (mps.discardedWeight > MPS_MAX_DISCARD) {
          // Surprise: the tiles could not hold it. Hand it to the QPU instead of returning a bad answer.
          return {
            ...base,
            route: 'qpu',
            plan,
            maxBond: mps.maxBondSeen,
            discardedWeight: mps.discardedWeight,
            reason: `Tried chain tiles, but bonds hit the cap of ${MPS_DEFAULT_MAX_BOND} and fidelity fell to ${(100 * (1 - mps.discardedWeight)).toFixed(1)}%, so this part needs a QPU`,
            runMs: Math.round(nowMs() - tStart),
          };
        }
        if (mps.discardedWeight > 1e-9) {
          report.reason += `. Bonds hit the cap of ${MPS_DEFAULT_MAX_BOND}, so this is approximate (fidelity ≈ ${(100 * (1 - mps.discardedWeight)).toFixed(2)}%)`;
        }
      }
      report.runMs = Math.round(nowMs() - tStart);
      return report;
    }
    if (plan.feasible) {
      return {
        ...base,
        route: 'tiled',
        plan,
        executed: false,
        reason: `A ${geometryLabel(plan.geometry)} of ${plan.tiles} tiles would keep the peak at 2^${plan.peakBits} amplitudes. Plan only: the browser runs chain tiles today, not ${geometryLabel(plan.geometry)} contraction`,
        runMs: Math.round(nowMs() - tStart),
      };
    }
    return {
      ...base,
      route: 'qpu',
      plan,
      reason: unsupported && qubits.length <= DENSE_MAX_QUBITS
        ? `Gate ${unsupported.gate} has no browser executor yet`
        : `Gates cross every border (best tiling, a ${geometryLabel(plan.geometry)}, still needs 2^${plan.peakBits} amplitudes), so this part needs a QPU`,
      runMs: Math.round(nowMs() - tStart),
    };
  });

  const qpuParts = components.filter((c) => c.route === 'qpu');
  const qpuQubits = qpuParts.reduce((s, c) => s + c.qubits.length, 0);
  const activeQubits = parsed.numQubits - idle;
  const browserQubits = activeQubits - qpuQubits;
  return {
    numQubits: parsed.numQubits,
    totalGates: parsed.ops.length,
    components,
    idleQubits: idle,
    browserQubits,
    qpuQubits,
    browserSharePct: activeQubits === 0 ? 100 : Math.round((browserQubits / activeQubits) * 1000) / 10,
    shotsRequested: shots,
    qpuShots: qpuParts.length === 0 ? 0 : shots,
    naiveQpuShots: activeQubits === 0 ? 0 : shots,
    warnings,
    runMs: Math.round(nowMs() - t0),
  };
}

export function geometryLabel(g: TilingGeometry): string {
  return g === 'chain' ? 'chain' : g === 'grid' ? '2D grid' : g === 'cube' ? '3D cube' : '4D lattice';
}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let v = bytes;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v >= 10 || u === 0 ? Math.round(v) : v.toFixed(1)} ${units[u]}`;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

// ---------------------------------------------------------------------------------------------
// Example circuits for the panel
// ---------------------------------------------------------------------------------------------

export const ROUTER_EXAMPLES: Array<{ id: string; label: string; blurb: string; qasm: string }> = [
  {
    id: 'ghz1000',
    label: '1,000-qubit GHZ',
    blurb: 'All Clifford, so the tableau runs it exactly. A statevector would need 2^1000 amplitudes.',
    qasm: `OPENQASM 3.0;
qubit[1000] q;
h q[0];
for uint i in [0:998] { cx q[i], q[i+1]; }`,
  },
  {
    id: 'mixed',
    label: 'Mixed batch',
    blurb: '500-qubit Clifford code block, a 12-qubit T-gate kernel and a 40-qubit scrambler side by side.',
    qasm: `OPENQASM 3.0;
qubit[500] code;
qubit[12] kern;
qubit[40] scr;
// 1. Clifford encoder: exact in the browser
h code;
for uint i in [0:498] { cz code[i], code[i+1]; }
// 2. Small non-Clifford kernel: dense statevector
h kern;
for uint i in [0:10] { cx kern[i], kern[i+1]; t kern[i+1]; }
// 3. All-to-all scrambler: no tiling helps, goes to the QPU
for uint i in [0:39] { h scr[i]; t scr[i]; }
for uint i in [0:38] { for uint j in [i+1:39] { crz(0.3) scr[i], scr[j]; } }`,
  },
  {
    id: 'chain60',
    label: '60-qubit chain',
    blurb: 'T gates on a nearest-neighbour chain: too big for a statevector, but the chain tiling keeps borders thin.',
    qasm: `OPENQASM 3.0;
qubit[60] q;
for uint i in [0:59] { h q[i]; t q[i]; }
for uint i in [0:58] { cx q[i], q[i+1]; }
for uint i in [0:59] { rx(0.4) q[i]; }`,
  },
  {
    id: 'grid36',
    label: '6×6 grid, 36 qubits',
    blurb: 'T gates and nearest-neighbour CZ on a grid. 36 qubits would need 1 TB as a statevector; tiles run it exactly.',
    qasm: `OPENQASM 3.0;
qubit[36] q;
h q;
t q;
cz q[0], q[1];
cz q[0], q[6];
cz q[1], q[2];
cz q[1], q[7];
cz q[2], q[3];
cz q[2], q[8];
cz q[3], q[4];
cz q[3], q[9];
cz q[4], q[5];
cz q[4], q[10];
cz q[5], q[11];
cz q[6], q[7];
cz q[6], q[12];
cz q[7], q[8];
cz q[7], q[13];
cz q[8], q[9];
cz q[8], q[14];
cz q[9], q[10];
cz q[9], q[15];
cz q[10], q[11];
cz q[10], q[16];
cz q[11], q[17];
cz q[12], q[13];
cz q[12], q[18];
cz q[13], q[14];
cz q[13], q[19];
cz q[14], q[15];
cz q[14], q[20];
cz q[15], q[16];
cz q[15], q[21];
cz q[16], q[17];
cz q[16], q[22];
cz q[17], q[23];
cz q[18], q[19];
cz q[18], q[24];
cz q[19], q[20];
cz q[19], q[25];
cz q[20], q[21];
cz q[20], q[26];
cz q[21], q[22];
cz q[21], q[27];
cz q[22], q[23];
cz q[22], q[28];
cz q[23], q[29];
cz q[24], q[25];
cz q[24], q[30];
cz q[25], q[26];
cz q[25], q[31];
cz q[26], q[27];
cz q[26], q[32];
cz q[27], q[28];
cz q[27], q[33];
cz q[28], q[29];
cz q[28], q[34];
cz q[29], q[35];
cz q[30], q[31];
cz q[31], q[32];
cz q[32], q[33];
cz q[33], q[34];
cz q[34], q[35];
rx(0.3) q;`,
  },
];
