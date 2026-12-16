/**
 * Dynamics predictor for the 4D lattice: learns the rhythm of each universe online.
 *
 * The base predictor only carries the last corrected value forward, so every tick it misses the
 * whole wave. Here we fit one shared third-order recurrence on those misses,
 *   miss_t ≈ a1 · miss_{t-1} + a2 · miss_{t-2} + a3 · miss_{t-3},
 * by recursive least squares with forgetting. A sinusoid plus a constant offset obeys it exactly
 * (a1 = 1 + 2cos ω, a2 = −a1, a3 = 1), so a universe's hidden wave and depth gradient become
 * predictable within a few ticks, while bursts and jitter stay as genuine free-will surprise.
 * Pure, deterministic, local.
 */
import type { TileFrame4D } from '../types/workbench';
import { clampQ15 } from './q15';

export const PREDICTOR_ORDER = 3;
export const PREDICTOR_FORGET = 0.85;

export interface DynamicsPredictorState {
  enabled: boolean;
  /** Recurrence coefficients a1..a3. */
  coeffs: number[];
  /** Forgetting-weighted normal equations: XᵀX (row-major 3x3) and Xᵀy. */
  xtx: number[];
  xty: number[];
  samples: number;
  /** Per-tile miss history, newest first: history[k][i] = miss of tile i, k+1 ticks back. */
  history: number[][];
}

export function createDynamicsPredictor(enabled = true): DynamicsPredictorState {
  return {
    enabled,
    coeffs: new Array(PREDICTOR_ORDER).fill(0),
    xtx: new Array(PREDICTOR_ORDER * PREDICTOR_ORDER).fill(0),
    xty: new Array(PREDICTOR_ORDER).fill(0),
    samples: 0,
    history: [],
  };
}

function ready(state: DynamicsPredictorState, n: number): boolean {
  return (
    state.enabled &&
    state.samples >= 2 &&
    state.history.length === PREDICTOR_ORDER &&
    state.history.every((h) => h.length === n)
  );
}

/** Forecast of the next miss for tile i (0 until enough history exists). */
export function forecastMiss(state: DynamicsPredictorState, i: number): number {
  if (!ready(state, state.history[0]?.length ?? -1)) return 0;
  let f = 0;
  for (let k = 0; k < PREDICTOR_ORDER; k++) f += state.coeffs[k] * state.history[k][i];
  return f;
}

/**
 * Shift each tile's prediction by the forecast miss, before the gate compares it with `actual`.
 * Tiles keep their identity; only `predQ15` moves.
 */
export function applyDynamicsForecast(tiles: TileFrame4D[], state: DynamicsPredictorState): TileFrame4D[] {
  if (!ready(state, tiles.length)) return tiles;
  return tiles.map((t, i) => {
    const f = Math.round(forecastMiss(state, i));
    return f === 0 ? t : { ...t, predQ15: clampQ15(t.predQ15 + f) };
  });
}

/** Solve a 3x3 system by Gaussian elimination with partial pivoting; null if singular. */
function solve3(a: number[], b: number[]): number[] | null {
  const m = [
    [a[0], a[1], a[2], b[0]],
    [a[3], a[4], a[5], b[1]],
    [a[6], a[7], a[8], b[2]],
  ];
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-14) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k];
    }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}

/**
 * Learn from this tick. `rawMiss[i]` is what the base predictor would have missed
 * (actual − carried prediction, before any forecast): the series the recurrence models.
 */
export function updateDynamicsPredictor(state: DynamicsPredictorState, rawMiss: number[]): DynamicsPredictorState {
  const n = rawMiss.length;
  const historyFits = state.history.length === PREDICTOR_ORDER && state.history.every((h) => h.length === n);
  const nextHistory = [[...rawMiss], ...state.history.filter((h) => h.length === n)].slice(0, PREDICTOR_ORDER);
  if (!historyFits) {
    // Keep the sample count: 0 for a fresh predictor, the prior's count after carryOverDynamics.
    return { ...state, history: nextHistory };
  }
  const lam = PREDICTOR_FORGET;
  const xtx = state.xtx.map((v) => v * lam);
  const xty = state.xty.map((v) => v * lam);
  const scale = 1 / 32768;
  const x = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < PREDICTOR_ORDER; k++) x[k] = state.history[k][i] * scale;
    const y = rawMiss[i] * scale;
    for (let r = 0; r < PREDICTOR_ORDER; r++) {
      xty[r] += x[r] * y;
      for (let c = 0; c < PREDICTOR_ORDER; c++) xtx[r * PREDICTOR_ORDER + c] += x[r] * x[c];
    }
  }
  // A small ridge keeps the solve stable when the lattice is quiet.
  const ridge = 1e-7 * n;
  const reg = xtx.map((v, idx) => (idx % (PREDICTOR_ORDER + 1) === 0 ? v + ridge : v));
  const sol = solve3(reg, xty);
  const coeffs = sol && sol.every(Number.isFinite) ? sol.map((v) => Math.max(-4, Math.min(4, v))) : state.coeffs;
  return { ...state, coeffs, xtx, xty, samples: state.samples + 1, history: nextHistory };
}

/**
 * Period of the learned rhythm in ticks: the angle of the complex root pair of the recurrence's
 * characteristic polynomial z³ − a1·z² − a2·z − a3. Null when no oscillation is learned.
 */
export function learnedPeriodTicks(state: DynamicsPredictorState): number | null {
  if (state.samples < 3) return null;
  const [a1, a2, a3] = state.coeffs;
  const p = (z: number) => z * z * z - a1 * z * z - a2 * z - a3;
  const dp = (z: number) => 3 * z * z - 2 * a1 * z - a2;
  // One real root by Newton from a few starts, then deflate to a quadratic.
  let r = NaN;
  for (const start of [1, -1, 0.5, 2, -2]) {
    let z = start;
    for (let k = 0; k < 60; k++) {
      const d = dp(z);
      if (Math.abs(d) < 1e-12) break;
      z -= p(z) / d;
    }
    if (Math.abs(p(z)) < 1e-9) {
      r = z;
      break;
    }
  }
  if (!Number.isFinite(r)) return null;
  // z³ − a1 z² − a2 z − a3 = (z − r)(z² + b z + c)
  const b = r - a1;
  const c = b * r - a2;
  const disc = b * b - 4 * c;
  if (disc >= 0) return null;
  const omega = Math.atan2(Math.sqrt(-disc) / 2, -b / 2);
  return omega > 1e-3 ? Number(((2 * Math.PI) / omega).toFixed(1)) : null;
}

/** Weight the carried-over normal equations keep, so a new universe's own data soon dominates. */
export const CARRY_OVER_WEIGHT = 0.3;

/**
 * Start a new universe from what earlier universes taught: keep the learned recurrence as a
 * prior (down-weighted normal equations), drop the per-tile history (different tiles, different
 * universe). Forecasts start as soon as three ticks of history exist, using the prior instead
 * of waiting for this universe to fit from zero.
 */
export function carryOverDynamics(trained: DynamicsPredictorState): DynamicsPredictorState {
  return {
    enabled: trained.enabled,
    coeffs: [...trained.coeffs],
    xtx: trained.xtx.map((v) => v * CARRY_OVER_WEIGHT),
    xty: trained.xty.map((v) => v * CARRY_OVER_WEIGHT),
    samples: Math.min(trained.samples, 2),
    history: [],
  };
}

export interface SavedDynamicsPrior {
  version: 1;
  savedAt: number;
  samples: number;
  coeffs: number[];
  xtx: number[];
  xty: number[];
}

export function serializeDynamicsPrior(state: DynamicsPredictorState, savedAt = Date.now()): string {
  const payload: SavedDynamicsPrior = {
    version: 1,
    savedAt,
    samples: state.samples,
    coeffs: state.coeffs.slice(0, PREDICTOR_ORDER),
    xtx: state.xtx.slice(0, PREDICTOR_ORDER * PREDICTOR_ORDER),
    xty: state.xty.slice(0, PREDICTOR_ORDER),
  };
  return JSON.stringify(payload);
}

export function parseDynamicsPrior(raw: string | null | undefined): SavedDynamicsPrior | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SavedDynamicsPrior>;
    if (
      parsed.version !== 1 ||
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt) ||
      typeof parsed.samples !== 'number' ||
      !Number.isFinite(parsed.samples) ||
      !Array.isArray(parsed.coeffs) ||
      parsed.coeffs.length !== PREDICTOR_ORDER ||
      !Array.isArray(parsed.xtx) ||
      parsed.xtx.length !== PREDICTOR_ORDER * PREDICTOR_ORDER ||
      !Array.isArray(parsed.xty) ||
      parsed.xty.length !== PREDICTOR_ORDER
    ) {
      return null;
    }
    const allFinite = (arr: unknown[]): arr is number[] =>
      arr.every((v) => typeof v === 'number' && Number.isFinite(v));
    if (!allFinite(parsed.coeffs) || !allFinite(parsed.xtx) || !allFinite(parsed.xty)) {
      return null;
    }
    return {
      version: 1,
      savedAt: parsed.savedAt,
      samples: Math.max(0, Math.floor(parsed.samples)),
      coeffs: parsed.coeffs.map((v) => Math.max(-4, Math.min(4, v))),
      xtx: [...parsed.xtx],
      xty: [...parsed.xty],
    };
  } catch {
    return null;
  }
}

export function dynamicsFromPrior(prior: SavedDynamicsPrior, enabled = true): DynamicsPredictorState {
  return carryOverDynamics({
    enabled,
    coeffs: [...prior.coeffs],
    xtx: [...prior.xtx],
    xty: [...prior.xty],
    samples: Math.max(3, prior.samples),
    history: [],
  });
}
