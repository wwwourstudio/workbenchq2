/**
 * Clifford fast path: an exact stabilizer simulator (Aaronson–Gottesman tableau, bit-packed).
 *
 * Circuits made only of Clifford gates (H, S, S†, X, Y, Z, CX, CZ, SWAP, and rotations by
 * multiples of π/2) are simulated exactly in polynomial time: memory grows as n², not 2ⁿ, so a
 * browser handles thousands of qubits. This is the Gottesman–Knill theorem. Non-Clifford gates
 * (T, arbitrary angles) are what make circuits hard, and are refused here.
 */

export class StabilizerTableau {
  readonly n: number;
  private readonly words: number;
  /** Rows 0..n-1 destabilizers, n..2n-1 stabilizers, 2n scratch. Each row packs n bits. */
  private readonly x: Uint32Array;
  private readonly z: Uint32Array;
  private readonly r: Uint8Array;

  constructor(n: number) {
    if (!Number.isInteger(n) || n < 1) throw new Error('need at least one qubit');
    this.n = n;
    this.words = (n + 31) >>> 5;
    const rows = 2 * n + 1;
    this.x = new Uint32Array(rows * this.words);
    this.z = new Uint32Array(rows * this.words);
    this.r = new Uint8Array(rows);
    for (let i = 0; i < n; i++) {
      this.setBit(this.x, i, i, 1); // destabilizer i = X_i
      this.setBit(this.z, n + i, i, 1); // stabilizer i = Z_i  (state |0…0⟩)
    }
  }

  clone(): StabilizerTableau {
    const t = Object.create(StabilizerTableau.prototype) as StabilizerTableau;
    Object.assign(t, { n: this.n, words: this.words, x: this.x.slice(), z: this.z.slice(), r: this.r.slice() });
    return t;
  }

  private getBit(arr: Uint32Array, row: number, q: number): number {
    return (arr[row * this.words + (q >>> 5)] >>> (q & 31)) & 1;
  }

  private setBit(arr: Uint32Array, row: number, q: number, v: number): void {
    const idx = row * this.words + (q >>> 5);
    const m = 1 << (q & 31);
    arr[idx] = v ? arr[idx] | m : arr[idx] & ~m;
  }

  private check(q: number): void {
    if (!Number.isInteger(q) || q < 0 || q >= this.n) throw new Error(`qubit ${q} out of range`);
  }

  h(a: number): void {
    this.check(a);
    const w = a >>> 5;
    const m = 1 << (a & 31);
    for (let i = 0; i < 2 * this.n; i++) {
      const idx = i * this.words + w;
      const xb = this.x[idx] & m;
      const zb = this.z[idx] & m;
      if (xb && zb) this.r[i] ^= 1;
      this.x[idx] = (this.x[idx] & ~m) | zb;
      this.z[idx] = (this.z[idx] & ~m) | xb;
    }
  }

  s(a: number): void {
    this.check(a);
    const w = a >>> 5;
    const m = 1 << (a & 31);
    for (let i = 0; i < 2 * this.n; i++) {
      const idx = i * this.words + w;
      const xb = this.x[idx] & m;
      if (xb && this.z[idx] & m) this.r[i] ^= 1;
      if (xb) this.z[idx] ^= m;
    }
  }

  sdg(a: number): void {
    this.s(a);
    this.s(a);
    this.s(a);
  }

  /** Pauli X/Y/Z only flip signs of rows that anticommute with them. */
  x_(a: number): void {
    this.check(a);
    for (let i = 0; i < 2 * this.n; i++) if (this.getBit(this.z, i, a)) this.r[i] ^= 1;
  }

  y(a: number): void {
    this.check(a);
    for (let i = 0; i < 2 * this.n; i++) if (this.getBit(this.z, i, a) ^ this.getBit(this.x, i, a)) this.r[i] ^= 1;
  }

  zGate(a: number): void {
    this.check(a);
    for (let i = 0; i < 2 * this.n; i++) if (this.getBit(this.x, i, a)) this.r[i] ^= 1;
  }

  cx(a: number, b: number): void {
    this.check(a);
    this.check(b);
    if (a === b) throw new Error('cx needs two different qubits');
    for (let i = 0; i < 2 * this.n; i++) {
      const xa = this.getBit(this.x, i, a);
      const za = this.getBit(this.z, i, a);
      const xb = this.getBit(this.x, i, b);
      const zb = this.getBit(this.z, i, b);
      if (xa & zb & (xb ^ za ^ 1)) this.r[i] ^= 1;
      if (xa) this.setBit(this.x, i, b, xb ^ 1);
      if (zb) this.setBit(this.z, i, a, za ^ 1);
    }
  }

  cz(a: number, b: number): void {
    this.h(b);
    this.cx(a, b);
    this.h(b);
  }

  swap(a: number, b: number): void {
    this.cx(a, b);
    this.cx(b, a);
    this.cx(a, b);
  }

  /** Phase exponent sum g over all qubits for row h · row i, via packed bit masks. */
  private gSum(h: number, i: number): number {
    let sum = 0;
    const W = this.words;
    for (let w = 0; w < W; w++) {
      const x1 = this.x[i * W + w];
      const z1 = this.z[i * W + w];
      const x2 = this.x[h * W + w];
      const z2 = this.z[h * W + w];
      const Y = x1 & z1;
      const X = x1 & ~z1;
      const Z = ~x1 & z1;
      const pos = (Y & z2 & ~x2) | (X & z2 & x2) | (Z & x2 & ~z2);
      const neg = (Y & x2 & ~z2) | (X & z2 & ~x2) | (Z & x2 & z2);
      sum += popcount(pos) - popcount(neg);
    }
    return sum;
  }

  /** Row h ← row h · row i (with phase). */
  private rowsum(h: number, i: number): void {
    const total = 2 * this.r[h] + 2 * this.r[i] + this.gSum(h, i);
    this.r[h] = ((total % 4) + 4) % 4 === 0 ? 0 : 1;
    const W = this.words;
    for (let w = 0; w < W; w++) {
      this.x[h * W + w] ^= this.x[i * W + w];
      this.z[h * W + w] ^= this.z[i * W + w];
    }
  }

  private copyRow(dst: number, src: number): void {
    const W = this.words;
    this.x.copyWithin(dst * W, src * W, src * W + W);
    this.z.copyWithin(dst * W, src * W, src * W + W);
    this.r[dst] = this.r[src];
  }

  private clearRow(row: number): void {
    const W = this.words;
    this.x.fill(0, row * W, row * W + W);
    this.z.fill(0, row * W, row * W + W);
    this.r[row] = 0;
  }

  /**
   * Basis of the linear part of the measurement support. Outcomes of a stabilizer state are
   * uniform over x0 ⊕ span(X-parts of the stabilizer generators); Gaussian elimination over GF(2)
   * gives an independent basis whose size k is the number of random bits. Each row packs n bits.
   */
  xSupportBasis(): Uint32Array[] {
    const W = this.words;
    const rows: Uint32Array[] = [];
    for (let i = this.n; i < 2 * this.n; i++) rows.push(this.x.slice(i * W, i * W + W));
    const basis: Uint32Array[] = [];
    for (let col = 0; col < this.n && rows.length > 0; col++) {
      const w = col >>> 5;
      const m = 1 << (col & 31);
      const pivot = rows.findIndex((r) => (r[w] & m) !== 0);
      if (pivot < 0) continue;
      const pr = rows[pivot];
      rows.splice(pivot, 1);
      for (const r of rows) if (r[w] & m) for (let k = 0; k < W; k++) r[k] ^= pr[k];
      basis.push(pr);
    }
    return basis;
  }

  /** True when measuring qubit a has a fixed outcome. */
  isDeterministic(a: number): boolean {
    this.check(a);
    for (let p = this.n; p < 2 * this.n; p++) if (this.getBit(this.x, p, a)) return false;
    return true;
  }

  /** Measure qubit a in Z; `rand` supplies the coin for random outcomes. Collapses the state. */
  measure(a: number, rand: () => number = Math.random): 0 | 1 {
    this.check(a);
    const n = this.n;
    let p = -1;
    for (let i = n; i < 2 * n; i++) {
      if (this.getBit(this.x, i, a)) {
        p = i;
        break;
      }
    }
    if (p >= 0) {
      for (let i = 0; i < 2 * n; i++) {
        if (i !== p && this.getBit(this.x, i, a)) this.rowsum(i, p);
      }
      this.copyRow(p - n, p);
      this.clearRow(p);
      const outcome = rand() < 0.5 ? 0 : 1;
      this.r[p] = outcome;
      this.setBit(this.z, p, a, 1);
      return outcome as 0 | 1;
    }
    const scratch = 2 * n;
    this.clearRow(scratch);
    for (let i = 0; i < n; i++) {
      if (this.getBit(this.x, i, a)) this.rowsum(scratch, i + n);
    }
    return this.r[scratch] as 0 | 1;
  }
}

function popcount(v: number): number {
  let x = v >>> 0;
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}
