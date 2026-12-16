/**
 * Canonical Q15 fixed-point kernel for TypeScript (browser and server).
 *
 * This is the single TypeScript implementation of the arithmetic specified in
 * `lean/Library/Core/Q15Bounds.lean`. Every TypeScript caller imports from here;
 * do not re-implement these functions elsewhere.
 *
 * Parity with Lean, Python (`python/q15_core.py`), Rust (`rust/workbench-qpu/src/lib.rs`)
 * and WGSL is checked by `artifacts/q15_conformance_v1.txt`, which every runtime's test
 * suite replays (see `server/q15Conformance.test.ts`).
 *
 * Contract: integer inputs, Q15 state and targets in [-32768, 32767], gains in [0, 32767].
 */

export const Q15_MIN = -32768;
export const Q15_MAX = 32767;
export const Q15_HALF = 16384;

/**
 * Saturating clamp of an integer into [lo, hi] (Lean `clampQ15`).
 * Non-integers truncate toward zero; NaN maps to 0; ±Infinity saturates.
 * Unlike `x | 0`, values beyond ±2^31 saturate instead of wrapping.
 */
export function clampQ15(x: number, lo = Q15_MIN, hi = Q15_MAX): number {
  if (Number.isNaN(x)) return lo <= 0 && 0 <= hi ? 0 : lo;
  const xi = Math.trunc(x);
  if (xi < lo) return lo;
  if (xi > hi) return hi;
  return xi === 0 ? 0 : xi; // normalise -0
}

/**
 * Float-to-Q15 quantisation: round to nearest (ties toward +∞, like `Math.round`), then
 * saturate. Use this for converting real-valued ratios; use `clampQ15` for Q15 integers.
 */
export function quantizeQ15(x: number, lo = Q15_MIN, hi = Q15_MAX): number {
  return clampQ15(Math.round(x), lo, hi);
}

/** Pre-clamped, round-half-up, saturating Q15 product (Lean `mulQ15`). */
export function mulQ15(a: number, b: number): number {
  const ca = clampQ15(a);
  const cb = clampQ15(b);
  // |ca*cb + HALF| <= 2^30 + 2^14 < 2^31 (Lean `mulQ15_no_i32_overflow`), so `>>` is exact floor division.
  return clampQ15((ca * cb + Q15_HALF) >> 15);
}

/** Saturating Q15 addition (Lean `addQ15`). */
export function addQ15(a: number, b: number): number {
  return clampQ15(a + b);
}

/** Clamped affine step of `pred` toward `target` with gain `alphaQ15` (Lean `clampStepQ15`). */
export function clampStepQ15(pred: number, target: number, alphaQ15: number): number {
  const cp = clampQ15(pred);
  const ct = clampQ15(target);
  const ca = clampQ15(alphaQ15, 0, Q15_MAX);
  const diff = clampQ15(ct - cp);
  return clampQ15(cp + mulQ15(diff, ca));
}

/** 32-bit avalanche mixer shared with WGSL/Rust/Python digests. */
export function mixU32(a: number, b: number): number {
  let x = ((a >>> 0) ^ Math.imul(b >>> 0, 2654435761)) >>> 0;
  x = Math.imul((x ^ (x >>> 16)) >>> 0, 2246822519) >>> 0;
  x = Math.imul((x ^ (x >>> 13)) >>> 0, 3266489917) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

/** Floor division for a positive divisor (Lean `Int` `/`, Python `//`, Rust `div_euclid`). */
function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

/** Code 0 means "nothing sent" (silent tick); codes 1..7 carry a residual. */
export const RESIDUAL3_SILENT = 0;

/**
 * Zeptoverse 3-bit residual codec (Lean `encodeResidual3` / `decodeResidual3`).
 *
 * A non-zero delta is clamped to the envelope [-maxDelta, maxDelta] and rounded to one of
 * seven levels, `floor((code - 4) * maxDelta / 3)` for code 1..7, i.e. -maxDelta, -2/3, -1/3,
 * 0, +1/3, +2/3 of the envelope. Sender and receiver both advance on the *decoded* value, so
 * they stay bit-identical; the rounding error stays in the next tick's residual and is sent
 * then (error feedback) instead of being lost. Integer-only, so it is also a SNARK circuit.
 */
export function encodeResidual3(deltaQ15: number, maxDeltaQ15: number): number {
  const d = Math.trunc(deltaQ15);
  if (d === 0) return RESIDUAL3_SILENT;
  const m = clampQ15(maxDeltaQ15, 1, Q15_MAX);
  const dc = clampQ15(d, -m, m);
  // round(3*dc/m), ties up, lands in [-3, 3] for dc in [-m, m]; the clamp only guards the contract.
  const r = floorDiv(6 * dc + m, 2 * m);
  return clampQ15(4 + r, 1, 7);
}

/** Inverse of `encodeResidual3`; always within [-maxDelta, maxDelta] (Lean `decodeResidual3_bounded`). */
export function decodeResidual3(code: number, maxDeltaQ15: number): number {
  const k = clampQ15(code, 0, 7);
  if (k === RESIDUAL3_SILENT) return 0;
  const m = clampQ15(maxDeltaQ15, 1, Q15_MAX);
  return floorDiv((k - 4) * m, 3) + 0;
}

/** One receiver step: apply a 3-bit packet to the shared prediction. */
export function applyResidual3(predQ15: number, code: number, maxDeltaQ15: number): number {
  return clampQ15(clampQ15(predQ15) + decodeResidual3(code, maxDeltaQ15));
}

export interface ShardEnvelopeQ15 {
  epsQ15: number;
  maxSqErrQ15: number;
  minMarginQ15: number;
  clampAlphaQ15: number;
  subEpsDriftCapQ15: number;
  seedId: number;
}

export interface ClosedLoopLane {
  idx: number;
  target: number;
  nextPred: number;
  absRes: number;
  sqErr: number;
  margin: number;
  isDivergent: boolean;
  needsResync: boolean;
}

export interface ClosedLoopResult {
  predQ15: number[];
  sqErrQ15: number[];
  subEpsAccumQ15: number[];
  divergeMask: number[];
  resyncMask: number[];
  digestWords: number[];
  digestHex: string;
}

/**
 * Bit-exact CPU mirror of WGSL `jepa_batch_closed_loop`, Rust `jepa_batch_closed_loop_cpu`
 * and Python `jepa_batch_closed_loop_cpu`. `onLane` lets callers gather statistics
 * without duplicating the kernel.
 */
export function jepaBatchClosedLoopCpu(
  stateQ15: readonly number[],
  targetQ15: readonly number[],
  weightsQ15: readonly number[],
  env: ShardEnvelopeQ15,
  subEpsAccumInit?: readonly number[],
  onLane?: (lane: ClosedLoopLane) => void,
): ClosedLoopResult {
  const n = stateQ15.length;
  const dim = Math.max(1, weightsQ15.length);
  const cap = Math.max(0, Math.trunc(env.subEpsDriftCapQ15));
  const maskWords = Math.ceil(n / 32);
  const divergeMask = new Array<number>(maskWords).fill(0);
  const resyncMask = new Array<number>(maskWords).fill(0);
  const digestWords = new Array<number>(8).fill(0);
  const predQ15 = new Array<number>(n).fill(0);
  const sqErrQ15 = new Array<number>(n).fill(0);
  const subEpsAccumQ15 =
    subEpsAccumInit && subEpsAccumInit.length === n ? [...subEpsAccumInit] : new Array<number>(n).fill(0);
  const seed = env.seedId >>> 0;

  for (let idx = 0; idx < n; idx++) {
    const s = clampQ15(stateQ15[idx]);
    const tgt = clampQ15(targetQ15[idx]);
    const w = clampQ15(weightsQ15[idx % dim] ?? 0);

    const nextPred = clampStepQ15(mulQ15(s, w), tgt, env.clampAlphaQ15);
    const residual = clampQ15(tgt - nextPred);
    const absRes = residual < 0 ? -residual : residual;
    const sqErr = clampQ15((residual * residual + Q15_HALF) >> 15, 0, Q15_MAX);
    const margin = clampQ15(Q15_MAX - absRes);

    const nextAccumRaw = subEpsAccumQ15[idx] + residual;
    const subEpsTripped = nextAccumRaw < -cap || nextAccumRaw > cap;
    const nextAccum = subEpsTripped ? 0 : clampQ15(nextAccumRaw, -cap, cap);

    const isDivergent = absRes > env.epsQ15;
    const needsResync = sqErr > env.maxSqErrQ15 || margin < env.minMarginQ15 || subEpsTripped;

    predQ15[idx] = nextPred;
    sqErrQ15[idx] = sqErr;
    subEpsAccumQ15[idx] = nextAccum;

    const wordIdx = idx >> 5;
    const bitMask = (1 << (idx & 31)) >>> 0;
    if (isDivergent) divergeMask[wordIdx] = (divergeMask[wordIdx] | bitMask) >>> 0;
    if (needsResync) resyncMask[wordIdx] = (resyncMask[wordIdx] | bitMask) >>> 0;

    const packedState = mixU32(nextPred >>> 0, sqErr >>> 0);
    const flags = (isDivergent ? 1 : 0) | (needsResync ? 2 : 0);
    const laneDigest = mixU32((packedState ^ flags) >>> 0, ((idx ^ seed) + 0x9e3779b9) >>> 0);
    digestWords[idx & 7] = (digestWords[idx & 7] ^ laneDigest) >>> 0;

    onLane?.({ idx, target: tgt, nextPred, absRes, sqErr, margin, isDivergent, needsResync });
  }

  const digestHex = digestWords.map((w) => (w >>> 0).toString(16).padStart(8, '0')).join('');
  return { predQ15, sqErrQ15, subEpsAccumQ15, divergeMask, resyncMask, digestWords, digestHex };
}

/**
 * Exact BigInt Q15 arithmetic matching `Lean` `Library.Core.Q15Bounds` for unbounded AST evaluation
 * in `server/leanCompilerRepair.ts` without duplicating Q15 logic outside `engine/q15.ts`.
 */
export const Q15_MIN_BIG = -32768n;
export const Q15_MAX_BIG = 32767n;
export const Q15_SCALE_BIG = 32768n;
export const Q15_HALF_BIG = 16384n;

export function floorDivBigInt(a: bigint, b: bigint): bigint {
  if (b === 0n) return 0n;
  const q = a / b;
  const r = a % b;
  if (r !== 0n && (r < 0n) !== (b < 0n)) return q - 1n;
  return q;
}

export function clampQ15Big(x: bigint): bigint {
  if (x < Q15_MIN_BIG) return Q15_MIN_BIG;
  if (x > Q15_MAX_BIG) return Q15_MAX_BIG;
  return x;
}

export function mulQ15Big(a: bigint, b: bigint): bigint {
  const ca = clampQ15Big(a);
  const cb = clampQ15Big(b);
  return clampQ15Big(floorDivBigInt(ca * cb + Q15_HALF_BIG, Q15_SCALE_BIG));
}

export function clampStepQ15Big(pred: bigint, target: bigint, alpha: bigint): bigint {
  const diff = clampQ15Big(target - pred);
  const delta = mulQ15Big(diff, alpha);
  return clampQ15Big(pred + delta);
}

/**
 * Proved worst-case number of `clampStepQ15` ticks required to contract from any
 * `(pred, target) ∈ [-32768, 32767]²` (max initial gap 65535) down to `|target - pred| ≤ epsQ15`.
 *
 * Matches Lean `provedMaxResyncTicks` / `clampStepQ15_half_gap`:
 * for `alphaQ15 ≥ 16384`, at most 2 steps reduce gap `65535 → ≤ 32767`, and each
 * subsequent step at least halves the gap (`2 * |target - step| ≤ |target - pred|`).
 */
export function provedMaxResyncTicks(epsQ15: number, alphaQ15 = Q15_HALF): number {
  const eps = Math.max(1, clampQ15(epsQ15, 1, Q15_MAX));
  const alpha = Math.max(1024, clampQ15(alphaQ15, 1024, Q15_MAX));
  let gap = Q15_MAX - Q15_MIN; // 65535 worst-case gap
  let ticks = 0;
  while (gap > eps && ticks < 256) {
    const posStep = mulQ15(clampQ15(gap), alpha);
    const negStep = -mulQ15(-clampQ15(gap), alpha);
    const worstStep = Math.min(posStep, negStep);
    if (worstStep <= 0) {
      // At gap === 1 and alpha === 16384, negative rounding holds gap at 1 unless eps >= 1
      return gap <= 1 && eps >= 1 ? Math.max(1, ticks) : 256;
    }
    gap -= worstStep;
    ticks += 1;
  }
  return Math.max(1, ticks);
}

export interface Q15CommitteeEvaluation {
  memberPredictionsQ15: number[];
  loQ15: number;
  hiQ15: number;
  meanQ15: number;
  /** Interval width `hiQ15 - loQ15`. By interval propagation, whenever `target ∈ [loQ15, hiQ15]`, every member's error `|pred_k - target| ≤ spreadQ15`. */
  spreadQ15: number;
  certifiedMaxMemberErrorQ15: number;
}

/**
 * Evaluates a committee of K Q15 predictors and computes its certified disagreement spread.
 * Matches Lean `committeeSpreadQ15` and theorem `committeeSpread_bounds_error`.
 */
export function evaluateQ15Committee(memberPredictionsQ15: readonly number[]): Q15CommitteeEvaluation {
  if (memberPredictionsQ15.length === 0) {
    return {
      memberPredictionsQ15: [],
      loQ15: 0,
      hiQ15: 0,
      meanQ15: 0,
      spreadQ15: 0,
      certifiedMaxMemberErrorQ15: 0,
    };
  }
  const clamped = memberPredictionsQ15.map((p) => clampQ15(p));
  let lo = Q15_MAX;
  let hi = Q15_MIN;
  let sum = 0;
  for (const p of clamped) {
    if (p < lo) lo = p;
    if (p > hi) hi = p;
    sum += p;
  }
  const spread = Math.max(0, hi - lo);
  return {
    memberPredictionsQ15: clamped,
    loQ15: lo,
    hiQ15: hi,
    meanQ15: clampQ15(Math.round(sum / clamped.length)),
    spreadQ15: spread,
    certifiedMaxMemberErrorQ15: spread,
  };
}

export interface CommitteeActiveSample<T = number> {
  id: T;
  committee: Q15CommitteeEvaluation;
}

/**
 * Active-learning sample selector ranked strictly by descending certified Q15 committee spread.
 */
export function selectCommitteeActiveSamples<T>(
  candidates: ReadonlyArray<{ id: T; memberPredictionsQ15: readonly number[] }>,
  budget: number,
  minSpreadQ15 = 0,
): Array<CommitteeActiveSample<T>> {
  const cap = Math.max(0, Math.trunc(budget));
  if (cap === 0) return [];
  return candidates
    .map((c) => ({
      id: c.id,
      committee: evaluateQ15Committee(c.memberPredictionsQ15),
    }))
    .filter((item) => item.committee.spreadQ15 >= minSpreadQ15)
    .sort((a, b) => b.committee.spreadQ15 - a.committee.spreadQ15)
    .slice(0, cap);
}

