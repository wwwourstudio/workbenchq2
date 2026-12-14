/**
 * Universe Gym: seeded universes for local, self-supervised training of the world model.
 *
 * A seed fixes a universe's regime, drift, crosstalk and its hidden laws (wave frequency and
 * amplitude, burst rate, jitter, a depth gradient and neighbour coupling). The same seed always
 * gives the same universe, so results are reproducible and universes can be shared by seed alone.
 */
import type { CouplingRegime } from '../types/workbench';
import type { UniverseLink } from './surpriseSpacetime';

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
}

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
  };
}

export function describeLaws(laws: UniverseLaws): string {
  return `wave ${laws.waveAmp} @ ${laws.waveFreq} · bursts 1/${laws.burstMod} · jitter ${laws.jitter} · z-grad ${laws.zGradient} · coupling ${laws.coupling}`;
}
