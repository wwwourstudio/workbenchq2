/**
 * Zeptoverse 3-bit residual wire: window witnesses for the Groth16 receipt.
 *
 * The hot path sends one 3-bit code per transition (`encodeResidual3`). Off the hot path, a
 * window of `ZEPTO_WINDOW` transitions is proved with `zk/circuits/zepto_window.circom`: every
 * code is the correct encoding of the true residual, silence only happened inside the eps band,
 * and the receiver's next state is exact. This module builds the circuit input and checks the
 * same relation in plain TypeScript, so a bad window is caught before the prover runs.
 */
import { applyResidual3, clampQ15, encodeResidual3, Q15_MAX, Q15_MIN, RESIDUAL3_SILENT } from './q15.ts';

/** Transitions per receipt; must match `ZeptoWindow(64)` in the circuit. */
export const ZEPTO_WINDOW = 64;

/** One gated transition as the sender saw it. `code` is what went on the wire (0 = silent). */
export interface ZeptoTransition {
  pred: number;
  actual: number;
  code: number;
}

export interface ZeptoEnvelope {
  /** Envelope half-width for residuals, 1..32767. */
  maxDeltaQ15: number;
  /** Silence band: a tick may stay silent only if |actual - pred| <= eps. 0..32767. */
  epsQ15: number;
}

/** The code the gate sends: silent inside the band (unless forced), else the 3-bit residual. */
export function gateResidual3(pred: number, actual: number, env: ZeptoEnvelope, forceSend = false): number {
  const diff = actual - pred;
  if (!forceSend && Math.abs(diff) <= env.epsQ15) return RESIDUAL3_SILENT;
  return encodeResidual3(clampQ15(diff, -env.maxDeltaQ15, env.maxDeltaQ15), env.maxDeltaQ15);
}

const floorDiv = (a: number, b: number) => Math.floor(a / b);
const isInt = (x: number) => Number.isInteger(x);

/** Why a transition does not satisfy the window relation, or null if it does. */
export function checkTransition(t: ZeptoTransition, env: ZeptoEnvelope): string | null {
  const { maxDeltaQ15: m, epsQ15: eps } = env;
  if (![t.pred, t.actual, t.code, m, eps].every(isInt)) return 'non-integer value';
  if (t.pred < Q15_MIN || t.pred > Q15_MAX || t.actual < Q15_MIN || t.actual > Q15_MAX) return 'state outside Q15';
  if (m < 1 || m > Q15_MAX || eps < 0 || eps > Q15_MAX) return 'envelope outside Q15';
  const diff = t.actual - t.pred;
  const dc = clampQ15(diff, -m, m);
  if (t.code === RESIDUAL3_SILENT) {
    if (Math.abs(diff) > eps) return `silent outside the eps band (|${diff}| > ${eps})`;
    return null;
  }
  const expected = encodeResidual3(dc, m);
  if (t.code !== expected) return `code ${t.code} is not the encoding of residual ${dc} (expected ${expected})`;
  return null;
}

/** Fills a short window with silent zero transitions (always valid). */
export function padWindow(ts: ZeptoTransition[]): ZeptoTransition[] {
  if (ts.length > ZEPTO_WINDOW) throw new Error(`window holds at most ${ZEPTO_WINDOW} transitions`);
  return [...ts, ...Array.from({ length: ZEPTO_WINDOW - ts.length }, () => ({ pred: 0, actual: 0, code: 0 }))];
}

export type ZeptoCircuitInput = Record<string, string | string[]>;

/**
 * Circuit input for one window. Throws if any transition breaks the relation, naming it,
 * instead of letting the prover fail on an unsatisfied constraint.
 */
export function buildWindowInput(
  transitions: ZeptoTransition[],
  env: ZeptoEnvelope,
  seq: number,
  salt: bigint,
): { input: ZeptoCircuitInput; next: number[] } {
  const ts = padWindow(transitions);
  const m = env.maxDeltaQ15;
  const cols = { pred: [], actual: [], silent: [], rPlus3: [], rem: [], vOff: [], rem2: [] } as Record<
    string,
    string[]
  >;
  const next: number[] = [];
  ts.forEach((t, i) => {
    const problem = checkTransition(t, env);
    if (problem) throw new Error(`transition ${i}: ${problem}`);
    const dc = clampQ15(t.actual - t.pred, -m, m);
    const r = floorDiv(6 * dc + m, 2 * m); // in [-3, 3] because dc is in [-m, m]
    const rem = 6 * dc + m - 2 * m * r;
    const v = floorDiv(r * m, 3);
    const rem2 = r * m - 3 * v;
    cols.pred.push(String(t.pred));
    cols.actual.push(String(t.actual));
    cols.silent.push(t.code === RESIDUAL3_SILENT ? '1' : '0');
    cols.rPlus3.push(String(r + 3));
    cols.rem.push(String(rem));
    cols.vOff.push(String(v + 32768));
    cols.rem2.push(String(rem2));
    next.push(applyResidual3(t.pred, t.code, m));
  });
  return {
    input: { m: String(m), eps: String(env.epsQ15), seq: String(seq), salt: salt.toString(), ...cols },
    next,
  };
}

/** Order of the Groth16 public signals: circuit outputs first, then public inputs. */
export const ZEPTO_PUBLIC_SIGNALS = ['prevCommit', 'nextCommit', 'codesCommit', 'truthCommit', 'm', 'eps', 'seq'] as const;

export interface ZeptoReceipt {
  seq: number;
  proof: unknown;
  publicSignals: string[];
  provingMs: number;
}

export function receiptField(r: Pick<ZeptoReceipt, 'publicSignals'>, name: (typeof ZEPTO_PUBLIC_SIGNALS)[number]): string {
  return r.publicSignals[ZEPTO_PUBLIC_SIGNALS.indexOf(name)];
}
