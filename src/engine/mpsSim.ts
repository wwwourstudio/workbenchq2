/**
 * Chain-tiled Hilbert space: a matrix product state (MPS) simulator.
 *
 * Each qubit is a tile on a chain; neighbouring tiles share a bond whose size is the Schmidt rank
 * across that border. Memory grows with the bonds, not with 2ⁿ, so low-entanglement circuits of
 * hundreds of qubits fit. Bonds are capped; anything cut off is reported as discarded weight, so
 * the result says whether it is exact or approximate. Scramblers grow every bond and hit the cap.
 */

export const MPS_DEFAULT_MAX_BOND = 64;
const SVD_TOL = 1e-12;

/** Complex matrix in row-major split storage. */
interface CMat {
  rows: number;
  cols: number;
  re: Float64Array;
  im: Float64Array;
}

/** 2×2 or 4×4 gate in row-major split storage. 4×4 basis index is (sFirst << 1) | sSecond. */
export interface GateMatrix {
  size: 2 | 4;
  re: Float64Array;
  im: Float64Array;
}

interface Site {
  l: number;
  r: number;
  /** Index (l * 2 + s) * r + rr. */
  re: Float64Array;
  im: Float64Array;
}

export class MatrixProductState {
  readonly n: number;
  readonly maxBond: number;
  private sites: Site[];
  /** site → logical qubit and back, changed by the swap network. */
  private siteOf: Int32Array;
  private qubitAt: Int32Array;
  /** Product of kept weight over every truncation; 1 means exact. */
  fidelityEstimate = 1;
  get discardedWeight(): number {
    return 1 - this.fidelityEstimate;
  }
  maxBondSeen = 1;

  constructor(n: number, maxBond = MPS_DEFAULT_MAX_BOND) {
    if (!Number.isInteger(n) || n < 1) throw new Error('need at least one qubit');
    this.n = n;
    this.maxBond = maxBond;
    this.sites = Array.from({ length: n }, () => {
      const re = new Float64Array(2);
      re[0] = 1;
      return { l: 1, r: 1, re, im: new Float64Array(2) };
    });
    this.siteOf = Int32Array.from({ length: n }, (_, i) => i);
    this.qubitAt = Int32Array.from({ length: n }, (_, i) => i);
  }

  bondDims(): number[] {
    return this.sites.slice(0, -1).map((s) => s.r);
  }

  apply1(q: number, g: GateMatrix): void {
    const site = this.sites[this.siteOf[q]];
    const { l, r, re, im } = site;
    for (let a = 0; a < l; a++)
      for (let c = 0; c < r; c++) {
        const i0 = (a * 2) * r + c;
        const i1 = (a * 2 + 1) * r + c;
        const xr = re[i0], xi = im[i0], yr = re[i1], yi = im[i1];
        re[i0] = g.re[0] * xr - g.im[0] * xi + g.re[1] * yr - g.im[1] * yi;
        im[i0] = g.re[0] * xi + g.im[0] * xr + g.re[1] * yi + g.im[1] * yr;
        re[i1] = g.re[2] * xr - g.im[2] * xi + g.re[3] * yr - g.im[3] * yi;
        im[i1] = g.re[2] * xi + g.im[2] * xr + g.re[3] * yi + g.im[3] * yr;
      }
  }

  /** Two-qubit gate; qubits are moved next to each other with swaps first. */
  apply2(qa: number, qb: number, g: GateMatrix): void {
    if (qa === qb) throw new Error('two-qubit gate needs two different qubits');
    // Bring qb next to qa by swapping it along the chain, then swap it back afterwards so the
    // chain keeps the layout the planner chose (otherwise every long gate scrambles the order).
    const moves: number[] = [];
    while (Math.abs(this.siteOf[qa] - this.siteOf[qb]) > 1) {
      const sb = this.siteOf[qb];
      const step = this.siteOf[qa] > sb ? 1 : -1;
      const left = Math.min(sb, sb + step);
      this.swapSites(left);
      moves.push(left);
    }
    const sa = this.siteOf[qa];
    const sb = this.siteOf[qb];
    // If qa sits on the right, reorder the gate so its first index is the left site.
    this.applyAdjacent(Math.min(sa, sb), sa < sb ? g : swapGateOrder(g));
    for (let k = moves.length - 1; k >= 0; k--) this.swapSites(moves[k]);
  }

  private swapSites(left: number): void {
    this.applyAdjacent(left, SWAP_GATE);
    const qL = this.qubitAt[left];
    const qR = this.qubitAt[left + 1];
    this.qubitAt[left] = qR;
    this.qubitAt[left + 1] = qL;
    this.siteOf[qR] = left;
    this.siteOf[qL] = left + 1;
  }

  private applyAdjacent(i: number, g: GateMatrix): void {
    const A = this.sites[i];
    const B = this.sites[i + 1];
    const l = A.l;
    const m = A.r;
    const r = B.r;
    // theta[(a*2+s1), (s2*r+c)] = Σ_k A[a,s1,k] B[k,s2,c]
    const rows = l * 2;
    const cols = 2 * r;
    const tRe = new Float64Array(rows * cols);
    const tIm = new Float64Array(rows * cols);
    for (let a = 0; a < l; a++)
      for (let s1 = 0; s1 < 2; s1++)
        for (let k = 0; k < m; k++) {
          const ai = (a * 2 + s1) * m + k;
          const ar = A.re[ai], aim = A.im[ai];
          if (ar === 0 && aim === 0) continue;
          for (let s2 = 0; s2 < 2; s2++)
            for (let c = 0; c < r; c++) {
              const bi = (k * 2 + s2) * r + c;
              const ti = (a * 2 + s1) * cols + s2 * r + c;
              tRe[ti] += ar * B.re[bi] - aim * B.im[bi];
              tIm[ti] += ar * B.im[bi] + aim * B.re[bi];
            }
        }
    // Apply the gate on (s1, s2).
    for (let a = 0; a < l; a++)
      for (let c = 0; c < r; c++) {
        const vr = [0, 0, 0, 0];
        const vi = [0, 0, 0, 0];
        for (let s = 0; s < 4; s++) {
          const ti = (a * 2 + (s >> 1)) * cols + (s & 1) * r + c;
          vr[s] = tRe[ti];
          vi[s] = tIm[ti];
        }
        for (let o = 0; o < 4; o++) {
          let sr = 0, si = 0;
          for (let s = 0; s < 4; s++) {
            const gr = g.re[o * 4 + s], gi = g.im[o * 4 + s];
            sr += gr * vr[s] - gi * vi[s];
            si += gr * vi[s] + gi * vr[s];
          }
          const ti = (a * 2 + (o >> 1)) * cols + (o & 1) * r + c;
          tRe[ti] = sr;
          tIm[ti] = si;
        }
      }
    const { U, S, V } = svd({ rows, cols, re: tRe, im: tIm });
    // Keep singular values above tolerance, up to the bond cap.
    const total = S.reduce((x, s) => x + s * s, 0);
    let keep = 0;
    const smax = S[0] ?? 0;
    while (keep < S.length && S[keep] > SVD_TOL * Math.max(1, smax)) keep++;
    keep = Math.max(1, keep);
    if (keep > this.maxBond) {
      let dropped = 0;
      for (let k = this.maxBond; k < keep; k++) dropped += S[k] * S[k];
      if (total > 0) this.fidelityEstimate *= 1 - dropped / total;
      keep = this.maxBond;
    }
    let kept = 0;
    for (let k = 0; k < keep; k++) kept += S[k] * S[k];
    const renorm = kept > 0 ? Math.sqrt(total / kept) : 1;
    this.maxBondSeen = Math.max(this.maxBondSeen, keep);
    // A' = U[:, :keep]  (shape l,2,keep);  B' = S V† (shape keep,2,r)
    const nA: Site = { l, r: keep, re: new Float64Array(rows * keep), im: new Float64Array(rows * keep) };
    for (let row = 0; row < rows; row++)
      for (let k = 0; k < keep; k++) {
        nA.re[row * keep + k] = U.re[row * U.cols + k];
        nA.im[row * keep + k] = U.im[row * U.cols + k];
      }
    const nB: Site = { l: keep, r, re: new Float64Array(keep * cols), im: new Float64Array(keep * cols) };
    for (let k = 0; k < keep; k++) {
      const s = S[k] * renorm;
      for (let col = 0; col < cols; col++) {
        // V† [k, col] = conj(V[col, k])
        nB.re[k * cols + col] = s * V.re[col * V.cols + k];
        nB.im[k * cols + col] = -s * V.im[col * V.cols + k];
      }
    }
    this.sites[i] = nA;
    this.sites[i + 1] = nB;
  }

  /**
   * Draw samples. Returns bitstrings with logical qubit 0 as the last character (matching the
   * other simulators' big-endian display).
   */
  sample(shots: number, rand: () => number): string[] {
    const n = this.n;
    // Right environments: R[i] is (l_i × l_i), R[n] = [1].
    const R: CMat[] = new Array(n + 1);
    R[n] = { rows: 1, cols: 1, re: Float64Array.of(1), im: new Float64Array(1) };
    for (let i = n - 1; i >= 0; i--) {
      const S = this.sites[i];
      const next = R[i + 1];
      const env: CMat = { rows: S.l, cols: S.l, re: new Float64Array(S.l * S.l), im: new Float64Array(S.l * S.l) };
      // tmp[a, s, r'] = Σ_r A[a,s,r] next[r, r']
      const tRe = new Float64Array(S.l * 2 * S.r);
      const tIm = new Float64Array(S.l * 2 * S.r);
      for (let as = 0; as < S.l * 2; as++)
        for (let r = 0; r < S.r; r++) {
          const ar = S.re[as * S.r + r], ai = S.im[as * S.r + r];
          if (ar === 0 && ai === 0) continue;
          for (let r2 = 0; r2 < S.r; r2++) {
            const nr = next.re[r * S.r + r2], ni = next.im[r * S.r + r2];
            tRe[as * S.r + r2] += ar * nr - ai * ni;
            tIm[as * S.r + r2] += ar * ni + ai * nr;
          }
        }
      // env[a, a'] = Σ_{s, r'} tmp[a,s,r'] conj(A[a',s,r'])
      for (let a = 0; a < S.l; a++)
        for (let a2 = 0; a2 < S.l; a2++) {
          let sr = 0, si = 0;
          for (let s = 0; s < 2; s++)
            for (let r2 = 0; r2 < S.r; r2++) {
              const x = (a * 2 + s) * S.r + r2;
              const y = (a2 * 2 + s) * S.r + r2;
              sr += tRe[x] * S.re[y] + tIm[x] * S.im[y];
              si += tIm[x] * S.re[y] - tRe[x] * S.im[y];
            }
          env.re[a * S.l + a2] = sr;
          env.im[a * S.l + a2] = si;
        }
      R[i] = env;
    }
    const out: string[] = [];
    const bitsByQubit = new Uint8Array(n);
    for (let shot = 0; shot < shots; shot++) {
      let Lre = Float64Array.of(1);
      let Lim = new Float64Array(1);
      for (let i = 0; i < n; i++) {
        const S = this.sites[i];
        const env = R[i + 1];
        const vs: Array<{ re: Float64Array; im: Float64Array; p: number }> = [];
        for (let s = 0; s < 2; s++) {
          const vr = new Float64Array(S.r);
          const vi = new Float64Array(S.r);
          for (let a = 0; a < S.l; a++) {
            const lr = Lre[a], li = Lim[a];
            if (lr === 0 && li === 0) continue;
            for (let r = 0; r < S.r; r++) {
              const ar = S.re[(a * 2 + s) * S.r + r], ai = S.im[(a * 2 + s) * S.r + r];
              vr[r] += lr * ar - li * ai;
              vi[r] += lr * ai + li * ar;
            }
          }
          // p = v env v†
          let p = 0;
          for (let r = 0; r < S.r; r++)
            for (let r2 = 0; r2 < S.r; r2++) {
              const er = env.re[r * S.r + r2], ei = env.im[r * S.r + r2];
              // v[r] * env[r,r2] * conj(v[r2]) real part
              const xr = vr[r] * er - vi[r] * ei;
              const xi = vr[r] * ei + vi[r] * er;
              p += xr * vr[r2] + xi * vi[r2];
            }
          vs.push({ re: vr, im: vi, p: Math.max(0, p) });
        }
        const tot = vs[0].p + vs[1].p;
        const s = tot <= 0 ? 0 : rand() * tot < vs[0].p ? 0 : 1;
        const norm = Math.sqrt(vs[s].p) || 1;
        Lre = vs[s].re.map((x) => x / norm);
        Lim = vs[s].im.map((x) => x / norm);
        bitsByQubit[this.qubitAt[i]] = s;
      }
      let str = '';
      for (let q = n - 1; q >= 0; q--) str += bitsByQubit[q];
      out.push(str);
    }
    return out;
  }
}

// ---------------------------------------------------------------------------------------------
// Gates
// ---------------------------------------------------------------------------------------------

function gm(size: 2 | 4, entries: Array<[number, number]>): GateMatrix {
  const re = new Float64Array(size * size);
  const im = new Float64Array(size * size);
  entries.forEach(([r, i], k) => {
    re[k] = r;
    im[k] = i;
  });
  return { size, re, im };
}

const SWAP_GATE = gm(4, [[1, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [1, 0], [0, 0], [0, 0], [1, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [1, 0]]);

function swapGateOrder(g: GateMatrix): GateMatrix {
  const perm = [0, 2, 1, 3];
  const re = new Float64Array(16);
  const im = new Float64Array(16);
  for (let o = 0; o < 4; o++)
    for (let s = 0; s < 4; s++) {
      re[perm[o] * 4 + perm[s]] = g.re[o * 4 + s];
      im[perm[o] * 4 + perm[s]] = g.im[o * 4 + s];
    }
  return { size: 4, re, im };
}

const diag4 = (phases: number[]): GateMatrix => {
  const re = new Float64Array(16);
  const im = new Float64Array(16);
  phases.forEach((ph, k) => {
    re[k * 5] = Math.cos(ph);
    im[k * 5] = Math.sin(ph);
  });
  return { size: 4, re, im };
};

/** Matrix for a gate name, or undefined if the MPS executor does not support it. */
export function mpsGateMatrix(gate: string, angle = 0): GateMatrix | undefined {
  const r2 = Math.SQRT1_2;
  const ph = (t: number) => gm(2, [[1, 0], [0, 0], [0, 0], [Math.cos(t), Math.sin(t)]]);
  const c = Math.cos(angle / 2), s = Math.sin(angle / 2);
  switch (gate) {
    case 'h': return gm(2, [[r2, 0], [r2, 0], [r2, 0], [-r2, 0]]);
    case 'x': return gm(2, [[0, 0], [1, 0], [1, 0], [0, 0]]);
    case 'y': return gm(2, [[0, 0], [0, -1], [0, 1], [0, 0]]);
    case 'z': return ph(Math.PI);
    case 's': return ph(Math.PI / 2);
    case 'sdg': return ph(-Math.PI / 2);
    case 't': return ph(Math.PI / 4);
    case 'tdg': return ph(-Math.PI / 4);
    case 'id': case 'i': return gm(2, [[1, 0], [0, 0], [0, 0], [1, 0]]);
    case 'sx': return gm(2, [[0.5, 0.5], [0.5, -0.5], [0.5, -0.5], [0.5, 0.5]]);
    case 'sxdg': return gm(2, [[0.5, -0.5], [0.5, 0.5], [0.5, 0.5], [0.5, -0.5]]);
    case 'rx': return gm(2, [[c, 0], [0, -s], [0, -s], [c, 0]]);
    case 'ry': return gm(2, [[c, 0], [-s, 0], [s, 0], [c, 0]]);
    case 'rz': return gm(2, [[c, -s], [0, 0], [0, 0], [c, s]]);
    case 'p': case 'u1': case 'phase': return ph(angle);
    case 'cx': case 'cnot':
      return gm(4, [[1, 0], [0, 0], [0, 0], [0, 0], [0, 0], [1, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [1, 0], [0, 0], [0, 0], [1, 0], [0, 0]]);
    case 'cz': return diag4([0, 0, 0, Math.PI]);
    case 'cp': case 'cphase': case 'cu1': return diag4([0, 0, 0, angle]);
    case 'crz': return diag4([0, 0, -angle / 2, angle / 2]);
    case 'swap': return SWAP_GATE;
    default: return undefined;
  }
}

// ---------------------------------------------------------------------------------------------
// One-sided Jacobi SVD for complex matrices (Hestenes). Small matrices only (≤ a few hundred).
// ---------------------------------------------------------------------------------------------

function svd(A: CMat): { U: CMat; S: number[]; V: CMat } {
  // Work on the orientation with fewer columns, then transpose back if needed.
  if (A.cols > A.rows) {
    const At = conjTranspose(A);
    const { U, S, V } = svd(At);
    // A† = U S V†  ⇒  A = V S U†
    return { U: V, S, V: U };
  }
  const m = A.rows;
  const n = A.cols;
  const re = A.re.slice();
  const im = A.im.slice();
  const vRe = new Float64Array(n * n);
  const vIm = new Float64Array(n * n);
  for (let i = 0; i < n; i++) vRe[i * n + i] = 1;
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n - 1; p++)
      for (let q = p + 1; q < n; q++) {
        let alpha = 0, beta = 0, gr = 0, gi = 0;
        for (let k = 0; k < m; k++) {
          const pr = re[k * n + p], pi = im[k * n + p];
          const qr = re[k * n + q], qi = im[k * n + q];
          alpha += pr * pr + pi * pi;
          beta += qr * qr + qi * qi;
          // γ = a_p† a_q
          gr += pr * qr + pi * qi;
          gi += pr * qi - pi * qr;
        }
        const g = Math.hypot(gr, gi);
        if (g === 0 || g <= 1e-15 * Math.sqrt(alpha * beta)) continue;
        off = Math.max(off, g / Math.sqrt(alpha * beta));
        // Phase so the off-diagonal is real: b = e^{-iφ} a_q.
        const cph = gr / g, sph = gi / g;
        const zeta = (beta - alpha) / (2 * g);
        const t = Math.sign(zeta || 1) / (Math.abs(zeta) + Math.sqrt(1 + zeta * zeta));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = c * t;
        const rot = (xr: Float64Array, xi: Float64Array, rows: number, stride: number) => {
          for (let k = 0; k < rows; k++) {
            const pr = xr[k * stride + p], pi = xi[k * stride + p];
            const qr0 = xr[k * stride + q], qi0 = xi[k * stride + q];
            // b = e^{-iφ} q
            const br = qr0 * cph + qi0 * sph;
            const bi = qi0 * cph - qr0 * sph;
            xr[k * stride + p] = c * pr - s * br;
            xi[k * stride + p] = c * pi - s * bi;
            xr[k * stride + q] = s * pr + c * br;
            xi[k * stride + q] = s * pi + c * bi;
          }
        };
        rot(re, im, m, n);
        rot(vRe, vIm, n, n);
      }
    if (off < 1e-14) break;
  }
  const norms = Array.from({ length: n }, (_, j) => {
    let s = 0;
    for (let k = 0; k < m; k++) s += re[k * n + j] ** 2 + im[k * n + j] ** 2;
    return Math.sqrt(s);
  });
  const order = norms.map((_, j) => j).sort((a, b) => norms[b] - norms[a]);
  const U: CMat = { rows: m, cols: n, re: new Float64Array(m * n), im: new Float64Array(m * n) };
  const V: CMat = { rows: n, cols: n, re: new Float64Array(n * n), im: new Float64Array(n * n) };
  const S: number[] = [];
  order.forEach((j, col) => {
    const sv = norms[j];
    S.push(sv);
    for (let k = 0; k < m; k++) {
      U.re[k * n + col] = sv > 0 ? re[k * n + j] / sv : 0;
      U.im[k * n + col] = sv > 0 ? im[k * n + j] / sv : 0;
    }
    for (let k = 0; k < n; k++) {
      V.re[k * n + col] = vRe[k * n + j];
      V.im[k * n + col] = vIm[k * n + j];
    }
  });
  return { U, S, V };
}

function conjTranspose(A: CMat): CMat {
  const out: CMat = { rows: A.cols, cols: A.rows, re: new Float64Array(A.re.length), im: new Float64Array(A.im.length) };
  for (let i = 0; i < A.rows; i++)
    for (let j = 0; j < A.cols; j++) {
      out.re[j * A.rows + i] = A.re[i * A.cols + j];
      out.im[j * A.rows + i] = -A.im[i * A.cols + j];
    }
  return out;
}

export const __test = { svd };
