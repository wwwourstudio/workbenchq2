/**
 * Universe Gym: seeded universes for local, self-supervised training of the world model.
 *
 * A seed fixes a universe's regime, drift, crosstalk and its hidden laws (wave frequency and
 * amplitude, burst rate, jitter, a depth gradient and neighbour coupling). The same seed always
 * gives the same universe, so results are reproducible and universes can be shared by seed alone.
 */
import type { CouplingRegime } from '../types/workbench.ts';
import type { UniverseLink } from './surpriseSpacetime.ts';
import { ZEPTO_WINDOW } from './zeptoWire.ts';
import type { KernelProposal } from './kernelsOfTruth.ts';

export interface UniverseLaws {
  /** Spatial frequency of the background wave across tile index. */
  waveFreq: number;
  /** How fast the wave moves per tick. */
  phaseRate: number;
  waveAmp: number;
  /** A burst hits every `burstMod` tiles; smaller means more bursts. */
  burstMod: number;
  jitter: number;
  /** Extra signal per z layer: a hidden law the model can discover. */
  zGradient: number;
  /** Share of the next tile's surprise that leaks into this tile. */
  coupling: number;
}

export interface UniverseSpec {
  seed: number;
  code: string;
  name: string;
  regime: CouplingRegime;
  driftIntensity: number;
  crosstalk: boolean;
  laws: UniverseLaws;
}

export interface UniverseGymRun {
  seed: number;
  code: string;
  name: string;
  regime: CouplingRegime;
  ticks: number;
  heldOut: boolean;
  /** Mean link curvature over the first frames in this universe. */
  startCurvature: number;
  endCurvature: number;
  startFlatnessPct: number;
  endFlatnessPct: number;
  /** Positive = the model flattened this universe's spacetime. */
  flatteningPct: number;
  /** Per-tile surprise at the end of the run, used to link universes. */
  signature: number[];
  /** Mean curvature over the first EARLY_TICKS ticks, with what earlier universes taught. */
  earlyCurvature?: number;
  /** Held-out only: the same universe and ticks with a fresh predictor that learned nothing before. */
  coldEarlyCurvature?: number;
  /** Held-out only: how much lower early curvature is thanks to carried-over learning (+ = helped). */
  transferGainPct?: number;
}

/** Ticks at the start of each universe used to score transfer: before a fresh model can catch up. */
export const EARLY_TICKS = 8;

export interface UniverseGymSummary {
  trained: number;
  heldOut: number;
  meanFlatteningPct: number;
  /** Mean starting curvature on universes the model trained on. */
  trainStartCurvature: number;
  /** Mean starting curvature on held-out universes, met only after training. */
  heldOutStartCurvature: number;
  hardest: UniverseGymRun | null;
  links: UniverseLink[];
  /**
   * Generalization: mean early-curvature reduction on held-out universes from carrying the
   * shared predictor over, versus starting cold. Null when the run has no held-out comparison.
   */
  heldOutTransferGainPct: number | null;
  /** Held-out universes where the carried-over model beat a cold start. */
  transferWins: number;
}

/** Small, fast, seedable PRNG (mulberry32). */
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

export function formatUniverseCode(seed: number): string {
  return `U-${(seed >>> 0).toString(16).toUpperCase().padStart(6, '0').slice(-6)}`;
}

/** Accepts "U-4F2A9C", "4f2a9c" or a decimal number. Returns null when unreadable. */
export function parseUniverseCode(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  const hex = t.replace(/^u-/i, '');
  if (/^[0-9a-f]{1,8}$/i.test(hex) && /[a-f]/i.test(hex)) return parseInt(hex, 16) >>> 0;
  if (/^u-/i.test(t) && /^[0-9a-f]{1,8}$/i.test(hex)) return parseInt(hex, 16) >>> 0;
  if (/^\d{1,10}$/.test(t)) return Number(t) >>> 0;
  return null;
}

const NAME_A = ['Amber', 'Basalt', 'Cobalt', 'Dune', 'Ember', 'Fjord', 'Glacier', 'Harbor', 'Iris', 'Juniper', 'Kestrel', 'Lumen'];
const NAME_B = ['Drift', 'Spiral', 'Lattice', 'Tide', 'Veil', 'Crown', 'Reach', 'Hollow', 'Arc', 'Field', 'Wake', 'Gate'];

export function generateUniverse(seed: number): UniverseSpec {
  const s = seed >>> 0;
  const rnd = mulberry32(s);
  const r = rnd();
  const regime: CouplingRegime = r < 0.34 ? 'local' : r < 0.72 ? 'balanced' : 'chaotic';
  const regimeScale = regime === 'local' ? 0.4 : regime === 'balanced' ? 1 : 3.2;
  const laws: UniverseLaws = {
    waveFreq: Number((0.08 + rnd() * 0.5).toFixed(3)),
    phaseRate: Number((0.15 + rnd() * 0.6).toFixed(3)),
    waveAmp: Math.round(60 + rnd() * 320),
    burstMod: Math.max(3, Math.round((regime === 'chaotic' ? 3 : regime === 'balanced' ? 8 : 16) + rnd() * 6)),
    jitter: Math.round((18 + rnd() * 90) * regimeScale),
    zGradient: Math.round((rnd() - 0.5) * 240),
    coupling: Number((rnd() * 0.45).toFixed(3)),
  };
  return {
    seed: s,
    code: formatUniverseCode(s),
    name: `${NAME_A[Math.floor(rnd() * NAME_A.length)]} ${NAME_B[Math.floor(rnd() * NAME_B.length)]}`,
    regime,
    driftIntensity: Number((0.05 + rnd() * 0.55).toFixed(2)),
    crosstalk: rnd() < 0.3,
    laws,
  };
}

export function randomUniverseSeed(): number {
  return Math.floor(Math.random() * 0xffffff) >>> 0;
}

/** Seeds for a gym run: deterministic from the base seed. Every 4th universe is held out. */
export function gymSeeds(baseSeed: number, count: number): Array<{ seed: number; heldOut: boolean }> {
  const rnd = mulberry32(baseSeed ^ 0x9e3779b9);
  return Array.from({ length: count }, (_, i) => ({
    seed: Math.floor(rnd() * 0xffffff) >>> 0,
    heldOut: i % 4 === 3,
  }));
}

export function summarizeGym(runs: UniverseGymRun[], links: UniverseLink[] = []): UniverseGymSummary {
  const train = runs.filter((r) => !r.heldOut);
  const held = runs.filter((r) => r.heldOut);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const transfer = held.map((r) => r.transferGainPct).filter((g): g is number => typeof g === 'number');
  const hardest = runs.length
    ? runs.reduce((worst, r) => (r.endCurvature > worst.endCurvature ? r : worst), runs[0])
    : null;
  return {
    trained: train.length,
    heldOut: held.length,
    meanFlatteningPct: Number(mean(train.map((r) => r.flatteningPct)).toFixed(1)),
    trainStartCurvature: Number(mean(train.map((r) => r.startCurvature)).toFixed(3)),
    heldOutStartCurvature: Number(mean(held.map((r) => r.startCurvature)).toFixed(3)),
    hardest,
    links,
    heldOutTransferGainPct: transfer.length ? Number(mean(transfer).toFixed(1)) : null,
    transferWins: transfer.filter((g) => g > 0).length,
  };
}

export function transferGainPct(cold: number, warm: number): number {
  return cold > 0 ? Number((((cold - warm) / cold) * 100).toFixed(1)) : 0;
}

/** What the gym keeps across a reload: results only, no lattice state. */
export interface SavedGymRecord {
  version: 1;
  savedAt: number;
  runs: UniverseGymRun[];
  links: UniverseLink[];
}

export function serializeGymRecord(runs: UniverseGymRun[], links: UniverseLink[], savedAt = Date.now()): string {
  const record: SavedGymRecord = { version: 1, savedAt, runs, links };
  return JSON.stringify(record);
}

/** Parse a saved record; anything malformed or from another version comes back as null. */
export function parseGymRecord(raw: string | null): SavedGymRecord | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<SavedGymRecord>;
    if (r.version !== 1 || !Array.isArray(r.runs) || !Array.isArray(r.links) || typeof r.savedAt !== 'number') return null;
    const okRun = (x: unknown) => {
      const v = x as UniverseGymRun;
      return v && typeof v.seed === 'number' && typeof v.code === 'string' && Array.isArray(v.signature);
    };
    if (!r.runs.every(okRun)) return null;
    return { version: 1, savedAt: r.savedAt, runs: r.runs, links: r.links };
  } catch {
    return null;
  }
}

export function describeLaws(laws: UniverseLaws): string {
  return `wave ${laws.waveAmp} @ ${laws.waveFreq} · bursts 1/${laws.burstMod} · jitter ${laws.jitter} · z-grad ${laws.zGradient} · coupling ${laws.coupling}`;
}

/**
 * The run worth turning into an open kernel: the held-out universe the model handled worst
 * (highest end curvature), or the hardest training one when nothing was held out.
 */
export function pickGymProposalRun(runs: UniverseGymRun[]): UniverseGymRun | null {
  const pool = runs.some((r) => r.heldOut) ? runs.filter((r) => r.heldOut) : runs;
  return pool.reduce<UniverseGymRun | null>((worst, r) => (!worst || r.endCurvature > worst.endCurvature ? r : worst), null);
}

/**
 * Turns a gym run into an open kernel challenge: "keep more lanes silent than this model did".
 * Only a summary and the Q15 target go out. The registry checks the target against a Groth16
 * window receipt; it does not yet check which universe the window came from (the code is a tag).
 */
export function gymKernelProposal(
  run: UniverseGymRun,
  envelope: { epsQ15: number; maxDeltaQ15: number },
): KernelProposal {
  const reached = Math.max(0, Math.min(100, run.endFlatnessPct));
  const minSilentPct = Math.max(50, Math.min(100, Math.ceil(reached) + 5));
  const epsQ15 = Math.max(1, Math.min(4096, Math.round(envelope.epsQ15)));
  const maxDeltaQ15 = Math.max(1, Math.min(32767, Math.round(envelope.maxDeltaQ15)));
  const statement =
    `Predict universe ${run.code} (${run.regime}). ${run.heldOut ? 'Held out from training: ' : ''}` +
    `the local rhythm predictor ended at ${reached.toFixed(0)}% flat tiles after ${run.ticks} ticks ` +
    `(curvature ${run.endCurvature.toFixed(2)}). Solve it with a verified ${ZEPTO_WINDOW}-lane window ` +
    `that keeps at least ${minSilentPct}% of lanes silent at eps <= ${epsQ15} Q15. ` +
    `The proof checks the Q15 target; the universe code is a tag, not yet checked by the proof.`;
  return {
    title: `Predict universe ${run.code}`,
    statement,
    target: { maxEpsQ15: epsQ15, minSilentPct, minLanes: ZEPTO_WINDOW, maxDeltaQ15 },
    tags: ['universe-gym', run.code.toLowerCase(), run.regime],
  };
}
