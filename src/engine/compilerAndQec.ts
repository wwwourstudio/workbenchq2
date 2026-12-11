import {
  AbBenchmarkComparison,
  CouplerEdge,
  CouplingRegime,
  GateEnvelope,
  ModalityKind,
  QuantumSolverResult,
  QubitNode,
  StepBatchReport,
  VerifiedRewriteTemplate,
} from '../types/workbench';
import { VERIFIED_REWRITE_TABLE } from './leanSpecs';

export interface ModalityProfile {
  id: ModalityKind;
  label: string;
  qubitCount: number;
  connectivity: string;
  baseCycleNs: number;
  baseSwapOverhead: number;
  pThreshold: number;
}

export const MODALITY_PROFILES: Record<ModalityKind, ModalityProfile> = {
  superconducting_50q: {
    id: 'superconducting_50q',
    label: 'Superconducting 50Q Heavy-Hex',
    qubitCount: 50,
    connectivity: 'Degree 2–3 Heavy-Hex Lattice',
    baseCycleNs: 1000,
    baseSwapOverhead: 3.4,
    pThreshold: 0.01,
  },
  trapped_ion_32q: {
    id: 'trapped_ion_32q',
    label: 'Trapped-Ion 32Q All-to-All',
    qubitCount: 32,
    connectivity: 'All-to-All Shuttle Zone',
    baseCycleNs: 12000,
    baseSwapOverhead: 1.0,
    pThreshold: 0.014,
  },
  neutral_atom_64q: {
    id: 'neutral_atom_64q',
    label: 'Neutral-Atom 64Q Zoned',
    qubitCount: 64,
    connectivity: 'Zoned Rydberg Optical Array',
    baseCycleNs: 4500,
    baseSwapOverhead: 1.6,
    pThreshold: 0.011,
  },
};

export function generateModalityTopology(
  modality: ModalityKind,
  driftIntensity: number, // 0..1
  crosstalkActive: boolean,
  solverResult: QuantumSolverResult,
): {
  nodes: QubitNode[];
  edges: CouplerEdge[];
  selectedTemplate: VerifiedRewriteTemplate;
  rawSwaps: number;
  routedSwaps: number;
  recycledQubits: number;
  effectiveCapacity: number;
} {
  const profile = MODALITY_PROFILES[modality];
  const count = profile.qubitCount;
  const cols = modality === 'superconducting_50q' ? 10 : modality === 'trapped_ion_32q' ? 8 : 8;
  const rows = Math.ceil(count / cols);

  const nodes: QubitNode[] = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = (c + (r % 2 === 1 && modality === 'superconducting_50q' ? 0.35 : 0)) / cols;
    const y = r / Math.max(1, rows - 1);

    const baseT1 = modality === 'trapped_ion_32q' ? 6200 : modality === 'neutral_atom_64q' ? 2400 : 125;
    const baseT2 = modality === 'trapped_ion_32q' ? 4100 : modality === 'neutral_atom_64q' ? 1600 : 95;
    const jitter = Math.sin(i * 1.93 + driftIntensity * 4.7) * 0.25;
    const isCrosstalkHotspot = crosstalkActive && i >= 12 && i <= 21;

    const t1Us = Math.max(12, Math.round(baseT1 * (1 - driftIntensity * 0.45 + jitter) * (isCrosstalkHotspot ? 0.55 : 1)));
    const t2Us = Math.max(10, Math.round(baseT2 * (1 - driftIntensity * 0.5 + jitter) * (isCrosstalkHotspot ? 0.5 : 1)));
    const gateErr2Q = Number(
      Math.min(0.06, (0.0032 + driftIntensity * 0.0085 + (isCrosstalkHotspot ? 0.014 : 0) + (i % 7) * 0.0005)).toFixed(4),
    );
    const readoutErr = Number(
      Math.min(0.08, (0.009 + driftIntensity * 0.015 + (isCrosstalkHotspot ? 0.018 : 0))).toFixed(4),
    );

    const healthFloat = Math.max(0, Math.min(1, 1 - gateErr2Q * 18 - readoutErr * 6));
    const healthScoreQ15 = Math.round(healthFloat * 32767);

    nodes.push({
      qubitId: i,
      x,
      y,
      t1Us,
      t2Us,
      gateErr2Q,
      readoutErr,
      healthScoreQ15,
      role: 'idle',
    });
  }

  // Rank healthiest qubits for active anchor slots + recycled ancilla slots
  const ranked = [...nodes].sort((a, b) => b.healthScoreQ15 - a.healthScoreQ15);
  const anchorNeed = Math.min(count, Math.max(4, solverResult.numQubits));
  const recycleCount = Math.min(count - anchorNeed, Math.max(2, Math.floor(solverResult.depth / 2)));

  for (let k = 0; k < ranked.length; k++) {
    const q = nodes[ranked[k].qubitId];
    if (k < anchorNeed) q.role = 'anchor';
    else if (k < anchorNeed + recycleCount) q.role = 'recycled';
    else if (q.healthScoreQ15 < 21000) q.role = 'noisy';
    else q.role = 'idle';
  }

  const edges: CouplerEdge[] = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    if (c + 1 < cols && i + 1 < count) {
      const fid = 1 - (nodes[i].gateErr2Q + nodes[i + 1].gateErr2Q) / 2;
      edges.push({
        from: i,
        to: i + 1,
        fidelity: Number(fid.toFixed(4)),
        active: nodes[i].role === 'anchor' && nodes[i + 1].role === 'anchor',
      });
    }
    if (r + 1 < rows && i + cols < count) {
      // Heavy-hex drops alternating vertical bridges
      if (modality !== 'superconducting_50q' || (c + r) % 2 === 0) {
        const fid = 1 - (nodes[i].gateErr2Q + nodes[i + cols].gateErr2Q) / 2;
        edges.push({
          from: i,
          to: i + cols,
          fidelity: Number(fid.toFixed(4)),
          active: nodes[i].role === 'anchor' && nodes[i + cols].role === 'anchor',
        });
      }
    }
  }

  // Pick Lean-verified rewrite template based on live noise + crosstalk
  const tplIdx = crosstalkActive ? 2 : driftIntensity > 0.45 ? 3 : solverResult.gateCount > 16 ? 0 : 1;
  const selectedTemplate = VERIFIED_REWRITE_TABLE[tplIdx];

  const rawSwaps = Math.max(0, Math.round(solverResult.gateCount * profile.baseSwapOverhead * 0.45));
  const routedSwaps = Math.max(0, Math.round(rawSwaps * (1 - selectedTemplate.swapReductionPct / 100)));
  const effectiveCapacity = count + recycleCount * 2;

  return {
    nodes,
    edges,
    selectedTemplate,
    rawSwaps,
    routedSwaps,
    recycledQubits: recycleCount,
    effectiveCapacity,
  };
}

export interface QecCliffMetrics {
  physicalErrRateP: number;
  thresholdPth: number;
  aboveThreshold: boolean;
  curves: Array<{
    distance: 3 | 5 | 7;
    logicalErrPl: number;
    physicalQubitsPerLogical: number;
  }>;
  standardDecoderLatencyNs: number;
  speculativeNetLatencyNs: number;
  cycleDeadlineNs: number;
  backlogDiverging: boolean;
  magicStateBufferPct: number;
  tGateStallEliminatedPct: number;
}

export function computeQecThresholdMetrics(
  physicalErrRateP: number,
  modality: ModalityKind,
  driftIntensity: number,
  codeDistance: 3 | 5 | 7,
): QecCliffMetrics {
  const profile = MODALITY_PROFILES[modality];
  const thresholdPth = profile.pThreshold;
  const aboveThreshold = physicalErrRateP >= thresholdPth;
  const ratio = physicalErrRateP / thresholdPth;

  const distances: Array<3 | 5 | 7> = [3, 5, 7];
  const curves = distances.map((d) => {
    // Topological scaling p_L ~ 0.08 * (p / p_th)^((d + 1) / 2)
    const exp = (d + 1) / 2;
    const rawPl = 0.08 * Math.pow(ratio, exp);
    const logicalErrPl = Math.min(0.5, Math.max(1e-7, rawPl));
    const physicalQubitsPerLogical = 2 * d * d - 1;
    return { distance: d, logicalErrPl, physicalQubitsPerLogical };
  });

  const cycleDeadlineNs = profile.baseCycleNs;
  const distanceFactor = codeDistance === 3 ? 1.0 : codeDistance === 5 ? 1.55 : 2.35;
  const standardDecoderLatencyNs = Math.round(cycleDeadlineNs * (0.72 + driftIntensity * 0.65) * distanceFactor);
  const speculativeNetLatencyNs = Math.round(cycleDeadlineNs * (0.42 + driftIntensity * 0.22) * (0.9 + distanceFactor * 0.12));
  const backlogDiverging = standardDecoderLatencyNs > cycleDeadlineNs;

  const magicStateBufferPct = Math.max(24, Math.min(99, Math.round(96 - driftIntensity * 34 - (aboveThreshold ? 22 : 0))));
  const tGateStallEliminatedPct = Math.max(45, Math.min(94, Math.round(89 - driftIntensity * 28)));

  return {
    physicalErrRateP,
    thresholdPth,
    aboveThreshold,
    curves,
    standardDecoderLatencyNs,
    speculativeNetLatencyNs,
    cycleDeadlineNs,
    backlogDiverging,
    magicStateBufferPct,
    tGateStallEliminatedPct,
  };
}

export function computeAbBenchmark(
  report: StepBatchReport | null,
  envelope: GateEnvelope,
  regime: CouplingRegime,
): AbBenchmarkComparison {
  const baselineQpuCalls = report?.totalTiles ?? 128;
  const workbenchQpuCalls = report ? report.divergentTileIds.length : Math.round(baselineQpuCalls * 0.08);
  const qpuSavedPct = baselineQpuCalls > 0 ? ((baselineQpuCalls - workbenchQpuCalls) / baselineQpuCalls) * 100 : 0;

  const baselineTimeUs = report?.baselineExecutionUs ?? 168.4;
  const workbenchTimeUs = report?.executionUs ?? 0.92;
  const speedupFactor = workbenchTimeUs > 0 ? baselineTimeUs / workbenchTimeUs : 1;

  const baselineReadbackBytes = report?.baselineBytes ?? 20000;
  const workbenchReadbackBytes = report?.readbackBytes ?? 48;
  const readbackReductionPct =
    baselineReadbackBytes > 0 ? ((baselineReadbackBytes - workbenchReadbackBytes) / baselineReadbackBytes) * 100 : 0;

  // Un-gated uniform baseline accumulates drift proportional to resync horizon & coupling chaos
  const chaosScale = regime === 'local' ? 1.0 : regime === 'balanced' ? 1.45 : 2.1;
  const workbenchRmseQ15 = report?.rmseQ15 ?? 62;
  const baselineRmseQ15 = Math.max(
    workbenchRmseQ15 + 40,
    Math.round(envelope.maxDeltaQ15 * 0.24 * chaosScale + envelope.epsQ15 * 1.4),
  );
  const errorReductionPct =
    baselineRmseQ15 > 0 ? ((baselineRmseQ15 - workbenchRmseQ15) / baselineRmseQ15) * 100 : 0;

  return {
    regime,
    baselineTimeUs: Number(baselineTimeUs.toFixed(2)),
    workbenchTimeUs: Number(workbenchTimeUs.toFixed(2)),
    speedupFactor: Number(speedupFactor.toFixed(1)),
    baselineReadbackBytes,
    workbenchReadbackBytes,
    readbackReductionPct: Number(readbackReductionPct.toFixed(2)),
    baselineQpuCalls,
    workbenchQpuCalls,
    qpuSavedPct: Number(qpuSavedPct.toFixed(1)),
    baselineRmseQ15,
    workbenchRmseQ15,
    errorReductionPct: Number(Math.max(0, errorReductionPct).toFixed(1)),
  };
}
