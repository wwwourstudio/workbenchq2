/**
 * 4D Lattice A/B experiments: run the live stream for N ticks under current settings,
 * apply one lever, run N more ticks, and compare. Pure helpers live here; the store
 * orchestrates the ticks.
 */
import type { StepBatchReport } from '../types/workbench';

export type LatticeLever =
  | 'tight_envelope'
  | 'throughput_envelope'
  | 'chaotic_regime'
  | 'local_regime'
  | 'anomaly_spike';

export const LATTICE_LEVERS: Array<{ id: LatticeLever; label: string; hypothesis: string }> = [
  {
    id: 'tight_envelope',
    label: 'Tighten envelope',
    hypothesis: 'A tighter ε bound should cut RMSE but trigger more resyncs and rollbacks.',
  },
  {
    id: 'throughput_envelope',
    label: 'Throughput envelope',
    hypothesis: 'A looser bound should save more QPU calls at the cost of higher error.',
  },
  {
    id: 'chaotic_regime',
    label: 'Chaotic coupling',
    hypothesis: 'Chaotic coupling should raise divergence and stress the speculative decoder.',
  },
  {
    id: 'local_regime',
    label: 'Local coupling',
    hypothesis: 'Local coupling should calm the lattice and lift savings.',
  },
  {
    id: 'anomaly_spike',
    label: 'Anomaly spike',
    hypothesis: 'A free-will spike should cause a transient divergence the gate must absorb.',
  },
];

export interface LatticeArmMetrics {
  ticks: number;
  savingsPct: number;
  divergentTiles: number;
  rollbacks: number;
  rmseQ15: number;
  executionUs: number;
  parityOk: number;
}

export interface LatticeExperimentResult {
  lever: LatticeLever;
  ticksPerArm: number;
  baseline: LatticeArmMetrics;
  treatment: LatticeArmMetrics;
  kept: boolean;
  finishedAt: number;
}

export function summarizeArm(reports: StepBatchReport[]): LatticeArmMetrics {
  const n = Math.max(1, reports.length);
  const avg = (f: (r: StepBatchReport) => number) => reports.reduce((s, r) => s + f(r), 0) / n;
  return {
    ticks: reports.length,
    savingsPct: avg((r) => r.savingsPct),
    divergentTiles: avg((r) => r.divergentTileIds.length),
    rollbacks: avg((r) => r.rollbackCount),
    rmseQ15: avg((r) => r.rmseQ15),
    executionUs: avg((r) => r.executionUs),
    parityOk: reports.filter((r) => r.parityVerified).length,
  };
}
