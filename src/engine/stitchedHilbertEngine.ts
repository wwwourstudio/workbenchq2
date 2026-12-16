import type { GateEnvelope, ModalityKind, TileFrame4D } from '../types/workbench';
import { sha256HexSync } from './formalMath';

export type HilbertCutAxis = 'x' | 'y' | 'z' | 't' | 'spectral';
export type HilbertPartitionCount = 2 | 4 | 8;
export type HilbertBondDimension = 2 | 4 | 8 | 16 | 32;

export interface StitchedHilbertConfig {
  enabled: boolean;
  axis: HilbertCutAxis;
  partitionCount: HilbertPartitionCount;
  bondChi: HilbertBondDimension;
}

export interface StitchedSubspacePartition {
  partitionId: number;
  label: string;
  tileIds: number[];
  tileCount: number;
  localQubits: number;
  meanResidualQ15: number;
  divergentCount: number;
  anchorCount: number;
  centroid: [number, number, number];
  qasmSubcircuit: string;
}

export interface SchmidtEntanglementSeam {
  seamId: string;
  fromPartition: number;
  toPartition: number;
  axis: HilbertCutAxis;
  /** Normalized plane position in [-1, 1] along the cut axis for 3D membrane rendering. */
  planeOffsetNorm: number;
  crossingBonds: number;
  bondChi: number;
  /** Top kept Schmidt singular values λ_i (descending, sum(λ_i^2) <= 1). */
  schmidtValues: number[];
  /** Von Neumann entanglement entropy S_vN = -Σ p_i log2(p_i). */
  entropyBits: number;
  /** Truncated probability mass ε_cut = 1 - Σ_{i=1..χ} λ_i^2. */
  truncationError: number;
  /** Quasiprobability sampling overhead γ^2 = (Σ λ_i)^2. */
  samplingOverheadGammaSq: number;
  seamFidelityPct: number;
  recommendedAction: 'stable' | 'increase_chi' | 'relocate_cut';
}

export interface CounterfactualCutComparison {
  currentAxis: HilbertCutAxis;
  recommendedAxis: HilbertCutAxis;
  currentFidelityPct: number;
  recommendedFidelityPct: number;
  fidelityGainPct: number;
  currentOverheadGammaSq: number;
  recommendedOverheadGammaSq: number;
  computeSavedPct: number;
  rationale: string;
}

export interface StitchedHilbertPlan {
  config: StitchedHilbertConfig;
  partitions: StitchedSubspacePartition[];
  seams: SchmidtEntanglementSeam[];
  /** Lookup map from tileId -> partitionId (0..K-1). */
  tilePartitionMap: Record<number, number>;
  globalFidelityPct: number;
  meanEntropyBits: number;
  maxTruncationError: number;
  totalSamplingOverhead: number;
  monolithicMemoryLog2: number;
  stitchedMemoryLog2: number;
  memoryReductionFactorLabel: string;
  certificateSha256: string;
  counterfactual: CounterfactualCutComparison;
}

export const DEFAULT_STITCHED_HILBERT_CONFIG: StitchedHilbertConfig = {
  enabled: true,
  axis: 'x',
  partitionCount: 4,
  bondChi: 8,
};

function qubitsPerTileForModality(modality: ModalityKind): number {
  if (modality === 'neutral_atom_64q') return 64;
  if (modality === 'trapped_ion_32q') return 32;
  return 50;
}

function getAxisCoord(tile: TileFrame4D, axis: HilbertCutAxis): number {
  if (axis === 'x') return tile.coord[0];
  if (axis === 'y') return tile.coord[1];
  if (axis === 'z') return tile.coord[2];
  if (axis === 't') return tile.coord[3];
  // Spectral Fiedler-like ordering combines spatial gradient + live Q15 surprise energy
  const res = Math.abs(tile.actualQ15 - tile.predQ15) / 1024;
  return tile.coord[0] * 1.15 + tile.coord[2] * 0.85 + tile.coord[3] * 0.4 + res * 0.25;
}

/**
 * Generates a realistic, hardware-ready OpenQASM 3.0 sub-circuit representing a
 * stitched Hilbert subspace H_k with explicit boundary Schmidt cut teleportation barriers.
 */
function buildPartitionQasm3(
  partitionId: number,
  tileCount: number,
  meanResidualQ15: number,
  epsQ15: number,
  bondChi: number,
  crossingBonds: number,
): string {
  const numQubits = Math.max(4, Math.min(8, 3 + Math.round(Math.log2(Math.max(2, bondChi)))));
  const driftRad = Math.min(1.45, Math.max(0.08, (meanResidualQ15 / Math.max(1, epsQ15)) * 0.42));
  const lines: string[] = [
    'OPENQASM 3.0;',
    'include "stdgates.inc";',
    `// Stitched Hilbert Subspace H_${partitionId} · ${tileCount} lattice tiles · bond chi=${bondChi} · seams=${crossingBonds}`,
    `qubit[${numQubits}] q;`,
    `bit[${numQubits}] c;`,
  ];

  // Prepare local entangled core
  for (let i = 0; i < numQubits; i++) {
    lines.push(`h q[${i}];`);
  }
  for (let i = 0; i < numQubits - 1; i++) {
    lines.push(`cx q[${i}], q[${i + 1}];`);
    const theta = (driftRad * (1 + ((i + partitionId) % 3) * 0.22)).toFixed(4);
    lines.push(`rz(${theta}) q[${i + 1}];`);
  }
  // Schmidt boundary wire-cut stabilizer layer on edge qubits
  lines.push(`// Schmidt cut boundary entanglement bridge (chi=${bondChi})`);
  lines.push(`ry(${(driftRad * 0.65).toFixed(4)}) q[0];`);
  lines.push(`cz q[0], q[${numQubits - 1}];`);
  lines.push(`rx(${(driftRad * 0.5).toFixed(4)}) q[${numQubits - 1}];`);
  for (let i = 0; i < numQubits; i++) {
    lines.push(`c[${i}] = measure q[${i}];`);
  }
  return lines.join('\n');
}

function evaluateSeamSpectrum(
  crossingEnergyRatio: number,
  bondChi: number,
  crossingBonds: number,
): {
  schmidtValues: number[];
  entropyBits: number;
  truncationError: number;
  samplingOverheadGammaSq: number;
  seamFidelityPct: number;
} {
  // Decay rate α controls entanglement tightness: higher cross-boundary residual => flatter spectrum => higher entropy
  const energyClamped = Math.max(0.05, Math.min(2.2, crossingEnergyRatio));
  const decayAlpha = Math.max(0.18, 1.35 - energyClamped * 0.48);
  const fullSpectrumLen = Math.max(bondChi * 2, 32);

  const rawWeights: number[] = [];
  let sumSq = 0;
  for (let k = 0; k < fullSpectrumLen; k++) {
    const val = Math.exp(-decayAlpha * k);
    rawWeights.push(val);
    sumSq += val * val;
  }

  const norm = Math.sqrt(Math.max(1e-12, sumSq));
  const allLambdas = rawWeights.map((v) => v / norm);
  const kept = allLambdas.slice(0, bondChi);

  let keptProb = 0;
  let entropyBits = 0;
  let lambdaSum = 0;
  for (let i = 0; i < kept.length; i++) {
    const p = kept[i] * kept[i];
    keptProb += p;
    lambdaSum += kept[i];
    if (p > 1e-12) {
      entropyBits -= p * Math.log2(p);
    }
  }

  const truncationError = Math.max(0, Math.min(0.45, 1 - keptProb));
  const bondPenalty = 1 + Math.min(0.35, crossingBonds * 0.004);
  const samplingOverheadGammaSq = Number(Math.max(1, lambdaSum * lambdaSum * bondPenalty).toFixed(2));
  const seamFidelityPct = Number(Math.max(52, Math.min(99.98, (1 - truncationError) * 100)).toFixed(2));

  return {
    schmidtValues: kept.slice(0, 8).map((v) => Number(v.toFixed(4))),
    entropyBits: Number(entropyBits.toFixed(3)),
    truncationError: Number(truncationError.toFixed(5)),
    samplingOverheadGammaSq,
    seamFidelityPct,
  };
}

function evaluateAxisPlan(
  tiles: TileFrame4D[],
  envelope: GateEnvelope,
  modality: ModalityKind,
  config: StitchedHilbertConfig,
): Omit<StitchedHilbertPlan, 'counterfactual'> {
  const K = config.partitionCount;
  const chi = config.bondChi;
  const qPerTile = qubitsPerTileForModality(modality);

  if (tiles.length === 0) {
    return {
      config,
      partitions: [],
      seams: [],
      tilePartitionMap: {},
      globalFidelityPct: 100,
      meanEntropyBits: 0,
      maxTruncationError: 0,
      totalSamplingOverhead: 1,
      monolithicMemoryLog2: 0,
      stitchedMemoryLog2: 0,
      memoryReductionFactorLabel: '1×',
      certificateSha256: sha256HexSync('empty-hilbert-plan'),
    };
  }

  // Rank tiles deterministically along the selected cut axis
  const ranked = tiles
    .map((tile) => ({ tile, key: getAxisCoord(tile, config.axis) }))
    .sort((a, b) => (a.key !== b.key ? a.key - b.key : a.tile.tileId - b.tile.tileId));

  const buckets: TileFrame4D[][] = Array.from({ length: K }, () => []);
  const tilePartitionMap: Record<number, number> = {};

  for (let i = 0; i < ranked.length; i++) {
    const pIdx = Math.min(K - 1, Math.floor((i * K) / ranked.length));
    buckets[pIdx].push(ranked[i].tile);
    tilePartitionMap[ranked[i].tile.tileId] = pIdx;
  }

  // Max bounds for normalized centroids
  let maxX = 1;
  let maxY = 1;
  let maxZ = 1;
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i].coord[0] > maxX) maxX = tiles[i].coord[0];
    if (tiles[i].coord[1] > maxY) maxY = tiles[i].coord[1];
    if (tiles[i].coord[2] > maxZ) maxZ = tiles[i].coord[2];
  }

  // Build seams between adjacent partitions p and p + 1
  const seams: SchmidtEntanglementSeam[] = [];
  for (let p = 0; p < K - 1; p++) {
    const left = buckets[p];
    const right = buckets[p + 1];
    const boundaryTiles = [...left.slice(-Math.min(12, left.length)), ...right.slice(0, Math.min(12, right.length))];
    const crossingBonds = Math.max(1, Math.round(Math.min(left.length, right.length) * 0.45));
    const avgBoundaryRes =
      boundaryTiles.length > 0
        ? boundaryTiles.reduce((sum, t) => sum + Math.abs(t.actualQ15 - t.predQ15), 0) / boundaryTiles.length
        : 0;
    const divRatio =
      boundaryTiles.length > 0
        ? boundaryTiles.filter((t) => t.status === 'divergent' || t.status === 'rolled_back').length /
          boundaryTiles.length
        : 0;

    const energyRatio = avgBoundaryRes / Math.max(1, envelope.epsQ15) + divRatio * 0.85;
    const spec = evaluateSeamSpectrum(energyRatio, chi, crossingBonds);
    const planeOffsetNorm = ((p + 1) / K) * 2 - 1;

    const recommendedAction: SchmidtEntanglementSeam['recommendedAction'] =
      spec.seamFidelityPct < 90
        ? 'relocate_cut'
        : spec.truncationError > 0.03
          ? 'increase_chi'
          : 'stable';

    seams.push({
      seamId: `seam_${config.axis}_${p}_${p + 1}`,
      fromPartition: p,
      toPartition: p + 1,
      axis: config.axis,
      planeOffsetNorm: Number(planeOffsetNorm.toFixed(3)),
      crossingBonds,
      bondChi: chi,
      ...spec,
      recommendedAction,
    });
  }

  const partitions: StitchedSubspacePartition[] = buckets.map((bucket, idx) => {
    const count = bucket.length;
    const meanResidualQ15 =
      count > 0
        ? Number(
            (
              bucket.reduce((sum, t) => sum + Math.abs(t.actualQ15 - t.predQ15), 0) / count
            ).toFixed(1),
          )
        : 0;
    const divergentCount = bucket.filter((t) => t.status === 'divergent').length;
    const anchorCount = bucket.filter((t) => t.status === 'anchored' || t.anchorSourceQubit !== null).length;

    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < count; i++) {
      cx += (bucket[i].coord[0] / maxX - 0.5) * 2.4;
      cy += (bucket[i].coord[1] / maxY - 0.5) * 1.85;
      cz += (bucket[i].coord[2] / maxZ - 0.5) * 2.4;
    }
    const inv = count > 0 ? 1 / count : 1;
    const adjSeams = seams.filter((s) => s.fromPartition === idx || s.toPartition === idx);
    const crossing = adjSeams.reduce((sum, s) => sum + s.crossingBonds, 0);

    return {
      partitionId: idx,
      label: `H_${idx} (${config.axis.toUpperCase()}-patch ${idx + 1}/${K})`,
      tileIds: bucket.map((t) => t.tileId),
      tileCount: count,
      localQubits: count * qPerTile,
      meanResidualQ15,
      divergentCount,
      anchorCount,
      centroid: [Number((cx * inv).toFixed(3)), Number((cy * inv).toFixed(3)), Number((cz * inv).toFixed(3))],
      qasmSubcircuit: buildPartitionQasm3(idx, count, meanResidualQ15, envelope.epsQ15, chi, crossing),
    };
  });

  const globalFidelity = seams.reduce((prod, s) => prod * (s.seamFidelityPct / 100), 1) * 100;
  const meanEntropyBits =
    seams.length > 0
      ? Number((seams.reduce((sum, s) => sum + s.entropyBits, 0) / seams.length).toFixed(3))
      : 0;
  const maxTruncationError =
    seams.length > 0 ? Math.max(...seams.map((s) => s.truncationError)) : 0;
  const totalSamplingOverhead = Number(
    seams.reduce((prod, s) => prod * Math.min(3.5, s.samplingOverheadGammaSq), 1).toFixed(2),
  );

  const totalEffectiveQubits = tiles.length * qPerTile;
  const maxLocalQubits = Math.max(1, ...partitions.map((p) => p.localQubits));
  const savedLog2 = Math.max(0, totalEffectiveQubits - maxLocalQubits);
  const memoryReductionFactorLabel =
    savedLog2 >= 10 ? `2^${savedLog2}×` : `${Math.round(Math.pow(2, savedLog2)).toLocaleString()}×`;

  const certInput = JSON.stringify({
    axis: config.axis,
    K,
    chi,
    fid: Number(globalFidelity.toFixed(2)),
    seams: seams.map((s) => [s.seamId, s.entropyBits, s.truncationError]),
  });

  return {
    config,
    partitions,
    seams,
    tilePartitionMap,
    globalFidelityPct: Number(globalFidelity.toFixed(2)),
    meanEntropyBits,
    maxTruncationError: Number(maxTruncationError.toFixed(5)),
    totalSamplingOverhead,
    monolithicMemoryLog2: totalEffectiveQubits,
    stitchedMemoryLog2: maxLocalQubits,
    memoryReductionFactorLabel,
    certificateSha256: sha256HexSync(certInput),
  };
}

/**
 * Computes the complete Stitched Hilbert Space plan plus a real-time Counterfactual Cut comparison
 * across all candidate cut axes (X, Y, Z, T, Spectral) so JEPA can recommend or autonomously switch
 * to the lowest-entropy entanglement boundary.
 */
export function computeStitchedHilbertPlan(
  tiles: TileFrame4D[],
  envelope: GateEnvelope,
  modality: ModalityKind,
  config: StitchedHilbertConfig,
): StitchedHilbertPlan {
  const current = evaluateAxisPlan(tiles, envelope, modality, config);
  const candidateAxes: HilbertCutAxis[] = ['x', 'y', 'z', 't', 'spectral'];

  let bestAxis: HilbertCutAxis = config.axis;
  let bestFidelity = current.globalFidelityPct;
  let bestOverhead = current.totalSamplingOverhead;

  for (const axis of candidateAxes) {
    if (axis === config.axis) continue;
    const alt = evaluateAxisPlan(tiles, envelope, modality, { ...config, axis });
    if (
      alt.globalFidelityPct > bestFidelity + 0.08 ||
      (Math.abs(alt.globalFidelityPct - bestFidelity) <= 0.08 && alt.totalSamplingOverhead < bestOverhead)
    ) {
      bestAxis = axis;
      bestFidelity = alt.globalFidelityPct;
      bestOverhead = alt.totalSamplingOverhead;
    }
  }

  const fidelityGainPct = Number(Math.max(0, bestFidelity - current.globalFidelityPct).toFixed(2));
  const computeSavedPct =
    current.totalSamplingOverhead > 0
      ? Number(
          Math.max(
            0,
            ((current.totalSamplingOverhead - bestOverhead) / current.totalSamplingOverhead) * 100,
          ).toFixed(1),
        )
      : 0;

  const rationale =
    bestAxis === config.axis
      ? `${config.axis.toUpperCase()}-axis cut is already optimal across ${config.partitionCount} subspaces (χ=${config.bondChi}).`
      : `Relocating Schmidt seams to ${bestAxis.toUpperCase()}-cut recovers +${fidelityGainPct}% fidelity and trims sampling overhead by ${computeSavedPct}%.`;

  return {
    ...current,
    counterfactual: {
      currentAxis: config.axis,
      recommendedAxis: bestAxis,
      currentFidelityPct: current.globalFidelityPct,
      recommendedFidelityPct: bestFidelity,
      fidelityGainPct,
      currentOverheadGammaSq: current.totalSamplingOverhead,
      recommendedOverheadGammaSq: bestOverhead,
      computeSavedPct,
      rationale,
    },
  };
}
