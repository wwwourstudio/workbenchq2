/**
 * Surprise Spacetime: the 4D lattice's "curvature" is where the world model's predictions miss.
 *
 * Each tile's surprise is |actual - predicted| measured in envelope units (1.0 = exactly at ε).
 * Curvature on a link between two spatial neighbours is the mean surprise of its ends, so a flat
 * lattice is one the model already understands, and training the predictor flattens it.
 *
 * "Black holes" are local surprise maxima. Two black holes are ER=EPR-linked when their surprise
 * histories move together (Pearson correlation over the recent frames). This is a classical
 * correlation, used as an ER=EPR-inspired picture: it is not quantum entanglement.
 */
import type { TileFrame4D } from '../types/workbench.ts';
import { clampQ15, decodeResidual3, encodeResidual3, RESIDUAL3_SILENT } from './q15.ts';

export interface SurpriseLink {
  tileA: number;
  tileB: number;
  kind: 'regular' | 'wormhole';
  curvature: number;
}

export interface SurpriseHotspot {
  tileId: number;
  coord: [number, number, number, number];
  surprise: number;
  /** Tile surprise plus the mean of its neighbours: how deep the well is. */
  depth: number;
}

export interface SurpriseFieldReport {
  tileCount: number;
  linkCount: number;
  /** Mean link curvature (envelope units). */
  meanCurvature: number;
  maxCurvature: number;
  /** Sum of link curvature: the discrete action of the field. */
  totalAction: number;
  /** Share of tiles whose surprise is within the envelope (≤ 1.0). */
  flatnessPct: number;
  meanSurpriseQ15: number;
  /** Per-tile surprise in envelope units, in the same order as the input tiles. */
  surprise: number[];
  /** Highest-curvature links first (capped). */
  links: SurpriseLink[];
  hotspots: SurpriseHotspot[];
}

const coordKey = (x: number, y: number, z: number, t: number) => `${x},${y},${z},${t}`;

/**
 * The miss at prediction time. The store records it exactly as `missQ15` after each step.
 * Without that, once a tick is stepped, `predQ15` already holds the corrected
 * prediction and `clampedDeltaQ15` holds what the model actually missed (non-zero only for
 * free-will tiles beyond ε). Before stepping, the miss is `actual - pred`. Take whichever is larger.
 */
export function tileMissQ15(tile: TileFrame4D): number {
  if (tile.missQ15 !== undefined) return tile.missQ15;
  const live = tile.actualQ15 - tile.predQ15;
  return Math.abs(tile.clampedDeltaQ15) > Math.abs(live) ? tile.clampedDeltaQ15 : live;
}

export function tileSurprise(tile: TileFrame4D, epsQ15: number): number {
  return Math.abs(tileMissQ15(tile)) / Math.max(1, epsQ15);
}

/** Spatial neighbours (+x, +y, +z) inside the same time slab, each pair once. */
export function spatialNeighbourPairs(tiles: TileFrame4D[]): Array<[number, number]> {
  const index = new Map<string, number>();
  tiles.forEach((t, i) => index.set(coordKey(t.coord[0], t.coord[1], t.coord[2], t.coord[3]), i));
  const pairs: Array<[number, number]> = [];
  tiles.forEach((t, i) => {
    const [x, y, z, s] = t.coord;
    for (const [dx, dy, dz] of [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]) {
      const j = index.get(coordKey(x + dx, y + dy, z + dz, s));
      if (j !== undefined) pairs.push([i, j]);
    }
  });
  return pairs;
}

export function computeSurpriseField(
  tiles: TileFrame4D[],
  anchorTileIds: number[],
  epsQ15: number,
  opts: { maxLinks?: number; maxHotspots?: number } = {},
): SurpriseFieldReport {
  const maxLinks = opts.maxLinks ?? 16;
  const maxHotspots = opts.maxHotspots ?? 5;
  const anchors = new Set(anchorTileIds);
  const surprise = tiles.map((t) => tileSurprise(t, epsQ15));
  const pairs = spatialNeighbourPairs(tiles);

  const neighbourSum = new Float64Array(tiles.length);
  const neighbourCount = new Uint16Array(tiles.length);
  const links: SurpriseLink[] = [];
  let totalAction = 0;
  let maxCurvature = 0;
  for (const [i, j] of pairs) {
    const curvature = (surprise[i] + surprise[j]) / 2;
    totalAction += curvature;
    if (curvature > maxCurvature) maxCurvature = curvature;
    neighbourSum[i] += surprise[j];
    neighbourSum[j] += surprise[i];
    neighbourCount[i] += 1;
    neighbourCount[j] += 1;
    links.push({
      tileA: tiles[i].tileId,
      tileB: tiles[j].tileId,
      kind: anchors.has(tiles[i].tileId) || anchors.has(tiles[j].tileId) ? 'wormhole' : 'regular',
      curvature: Number(curvature.toFixed(3)),
    });
  }
  links.sort((a, b) => b.curvature - a.curvature);

  // Black holes: tiles at least as surprising as every neighbour, ranked by well depth.
  const candidates: SurpriseHotspot[] = [];
  tiles.forEach((t, i) => {
    const nMean = neighbourCount[i] > 0 ? neighbourSum[i] / neighbourCount[i] : 0;
    if (surprise[i] <= 0 || surprise[i] < nMean) return;
    candidates.push({
      tileId: t.tileId,
      coord: t.coord,
      surprise: Number(surprise[i].toFixed(3)),
      depth: Number((surprise[i] + nMean).toFixed(3)),
    });
  });
  candidates.sort((a, b) => b.depth - a.depth);

  const within = surprise.filter((s) => s <= 1).length;
  const meanSurpriseQ15 = tiles.reduce((acc, t) => acc + Math.abs(tileMissQ15(t)), 0) / Math.max(1, tiles.length);

  return {
    tileCount: tiles.length,
    linkCount: pairs.length,
    meanCurvature: Number((totalAction / Math.max(1, pairs.length)).toFixed(3)),
    maxCurvature: Number(maxCurvature.toFixed(3)),
    totalAction: Number(totalAction.toFixed(3)),
    flatnessPct: Number(((within / Math.max(1, tiles.length)) * 100).toFixed(1)),
    meanSurpriseQ15: Number(meanSurpriseQ15.toFixed(1)),
    surprise,
    links: links.slice(0, maxLinks),
    hotspots: candidates.slice(0, maxHotspots),
  };
}

/** Pearson correlation; 0 when either series is flat or too short. */
export function pearson(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 3) return 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let cov = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma;
    const db = b[i] - mb;
    cov += da * db;
    va += da * da;
    vb += db * db;
  }
  if (va < 1e-12 || vb < 1e-12) return 0;
  return cov / Math.sqrt(va * vb);
}

export interface BlackHoleLink {
  tileA: number;
  tileB: number;
  correlation: number;
}

/**
 * ER=EPR-inspired links between black holes in one universe: pairs of hotspots whose surprise
 * histories (frames = per-tick surprise arrays, oldest first, aligned with `tiles`) correlate.
 */
export function linkBlackHoles(
  frames: number[][],
  tiles: TileFrame4D[],
  hotspotIds: number[],
  minCorrelation = 0.6,
): BlackHoleLink[] {
  const pos = new Map<number, number>();
  tiles.forEach((t, i) => pos.set(t.tileId, i));
  const series = (tileId: number): number[] => {
    const i = pos.get(tileId);
    if (i === undefined) return [];
    return frames.map((f) => f[i] ?? 0);
  };
  const links: BlackHoleLink[] = [];
  for (let a = 0; a < hotspotIds.length; a++) {
    for (let b = a + 1; b < hotspotIds.length; b++) {
      const r = pearson(series(hotspotIds[a]), series(hotspotIds[b]));
      if (Math.abs(r) >= minCorrelation) {
        links.push({ tileA: hotspotIds[a], tileB: hotspotIds[b], correlation: Number(r.toFixed(3)) });
      }
    }
  }
  return links.sort((x, y) => Math.abs(y.correlation) - Math.abs(x.correlation));
}

export interface UniverseLink {
  seedA: number;
  seedB: number;
  correlation: number;
}

/**
 * ER=EPR-inspired links across universes: two universes are linked when their surprise maps
 * (signature = per-tile surprise in tile order) line up. A strong link hints at a shared law.
 */
export function linkUniverses(
  signatures: Array<{ seed: number; signature: number[] }>,
  minCorrelation = 0.5,
): UniverseLink[] {
  const links: UniverseLink[] = [];
  for (let a = 0; a < signatures.length; a++) {
    for (let b = a + 1; b < signatures.length; b++) {
      const r = pearson(signatures[a].signature, signatures[b].signature);
      if (Math.abs(r) >= minCorrelation) {
        links.push({ seedA: signatures[a].seed, seedB: signatures[b].seed, correlation: Number(r.toFixed(3)) });
      }
    }
  }
  return links.sort((x, y) => Math.abs(y.correlation) - Math.abs(x.correlation));
}

/** Curriculum mask: the most surprising share of tiles become JEPA prediction targets. */
export function surpriseTargetIds(tiles: TileFrame4D[], ratio: number): Set<number> {
  const k = Math.max(1, Math.round(tiles.length * ratio));
  const ranked = [...tiles].sort(
    (a, b) => Math.abs(b.actualQ15 - b.predQ15) - Math.abs(a.actualQ15 - a.predQ15),
  );
  return new Set(ranked.slice(0, k).map((t) => t.tileId));
}

/**
 * Predictive free will only: a frame keeps just the tiles the model failed to predict
 * (|actual - pred| > ε), each as its Zeptoverse 3-bit residual code. Known tiles cost nothing.
 * This is the same rule as the free-will compaction and the 3-bit wire, applied to the
 * universe's memory, so history scales with surprise, not with lattice size.
 */
export interface FreeWillFrame {
  /** Tiles in the lattice when the frame was taken. */
  n: number;
  /** Positions (in tile order) of the unpredicted tiles. */
  idx: number[];
  /** Their 3-bit codes, 1..7. */
  codes: number[];
  epsQ15: number;
  maxDeltaQ15: number;
}

export function encodeFreeWillFrame(tiles: TileFrame4D[], epsQ15: number, maxDeltaQ15: number): FreeWillFrame {
  const idx: number[] = [];
  const codes: number[] = [];
  tiles.forEach((t, i) => {
    const diff = tileMissQ15(t);
    if (Math.abs(diff) <= epsQ15) return;
    const code = encodeResidual3(clampQ15(diff, -maxDeltaQ15, maxDeltaQ15), maxDeltaQ15);
    if (code === RESIDUAL3_SILENT) return;
    idx.push(i);
    codes.push(code);
  });
  return { n: tiles.length, idx, codes, epsQ15, maxDeltaQ15 };
}

/** Dense per-tile surprise (envelope units) rebuilt from a free-will frame; known tiles are 0. */
export function decodeFreeWillFrame(frame: FreeWillFrame): number[] {
  const out = new Array<number>(frame.n).fill(0);
  const eps = Math.max(1, frame.epsQ15);
  frame.idx.forEach((i, k) => {
    out[i] = Math.abs(decodeResidual3(frame.codes[k], frame.maxDeltaQ15)) / eps;
  });
  return out;
}

/** Wire size of a free-will frame: 2-byte index + 3-bit code per event, vs 2 bytes per tile dense. */
export function freeWillFrameBytes(frame: FreeWillFrame): { sparse: number; dense: number } {
  return {
    sparse: Math.ceil((frame.idx.length * (16 + 3)) / 8),
    dense: frame.n * 2,
  };
}
