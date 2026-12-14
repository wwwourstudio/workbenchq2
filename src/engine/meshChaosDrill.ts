/**
 * Mesh Chaos Drill: a seeded, sandboxed fault storm against a copy of the live
 * mesh supercomputer state. It never touches the live register and never bills
 * tokens; the result is a round-by-round timeline plus a resilience grade.
 */
import type { ConnectedQpuNode, PauliBasis } from '../types/workbench';
import type { JepaWorldModelState } from './jepaEngine';
import {
  injectMeshPhysicalBitFlip,
  stepMeshSupercomputer,
  type MeshSupercomputerState,
} from './meshSupercomputerEngine';

export type ChaosIntensity = 'calm' | 'storm' | 'hurricane';

export const CHAOS_INTENSITY_PROFILES: Record<
  ChaosIntensity,
  { label: string; faultsPerRound: [number, number]; maxBurst: number; decodeTicks: number }
> = {
  calm: { label: 'Calm', faultsPerRound: [1, 1], maxBurst: 1, decodeTicks: 3 },
  storm: { label: 'Storm', faultsPerRound: [1, 2], maxBurst: 2, decodeTicks: 4 },
  hurricane: { label: 'Hurricane', faultsPerRound: [2, 3], maxBurst: 4, decodeTicks: 3 },
};

export interface ChaosDrillFault {
  nodeId: string;
  backendId: string;
  pauli: PauliBasis;
  burst: number;
  qubitIndex: number;
}

export interface ChaosDrillRound {
  round: number;
  faults: ChaosDrillFault[];
  /** Open syndromes right after the faults land, before the decoders run. */
  syndromesPeak: number;
  syndromesAfter: number;
  breachedNodes: number;
  healed: boolean;
  jepaLogicalErrPct: number;
  mwpmLogicalErrPct: number;
}

export interface ChaosDrillResult {
  seed: number;
  intensity: ChaosIntensity;
  rounds: ChaosDrillRound[];
  totalFaults: number;
  healedRounds: number;
  breachRounds: number;
  survivalPct: number;
  meanJepaLogicalErrPct: number;
  meanMwpmLogicalErrPct: number;
  weakestBackendId: string | null;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PAULIS: PauliBasis[] = ['X', 'Z', 'Y'];

export function runMeshChaosDrill(
  initial: MeshSupercomputerState,
  fleetNodes: ConnectedQpuNode[],
  jepaState: JepaWorldModelState,
  options: { rounds: number; intensity: ChaosIntensity; seed?: number },
): ChaosDrillResult {
  const profile = CHAOS_INTENSITY_PROFILES[options.intensity];
  const seed = (options.seed ?? Date.now()) >>> 0;
  const rand = mulberry32(seed);
  const rounds = Math.max(1, Math.min(200, Math.round(options.rounds)));

  let state = initial;
  let tick = initial.tick;
  const out: ChaosDrillRound[] = [];
  const breachesByBackend = new Map<string, number>();
  let totalFaults = 0;

  for (let r = 1; r <= rounds; r++) {
    if (state.patches.length === 0) break;
    const [lo, hi] = profile.faultsPerRound;
    const faultCount = lo + Math.floor(rand() * (hi - lo + 1));
    const faults: ChaosDrillFault[] = [];
    for (let f = 0; f < faultCount; f++) {
      const patch = state.patches[Math.floor(rand() * state.patches.length)];
      const pauli = PAULIS[Math.floor(rand() * PAULIS.length)];
      const burst = 1 + Math.floor(rand() * profile.maxBurst);
      const qubitIndex = Math.floor(rand() * patch.dataQubitCount);
      state = injectMeshPhysicalBitFlip(state, fleetNodes, patch.nodeId, jepaState, {
        qubitIndex,
        burstCount: burst,
        pauli,
      });
      faults.push({ nodeId: patch.nodeId, backendId: patch.backendId, pauli, burst, qubitIndex });
      totalFaults += 1;
    }
    const syndromesPeak = state.patches.reduce((s, p) => s + p.violatedCount, 0);
    for (let t = 0; t < profile.decodeTicks; t++) {
      tick += 1;
      state = stepMeshSupercomputer(state, fleetNodes, jepaState, tick);
    }
    const breached = state.patches.filter((p) => p.thresholdBreached);
    for (const p of breached) {
      breachesByBackend.set(p.backendId, (breachesByBackend.get(p.backendId) ?? 0) + 1);
    }
    const syndromesAfter = state.patches.reduce((s, p) => s + p.violatedCount, 0);
    out.push({
      round: r,
      faults,
      syndromesPeak,
      syndromesAfter,
      breachedNodes: breached.length,
      healed: syndromesAfter === 0 && breached.length === 0,
      jepaLogicalErrPct: state.jepaLogicalErrPct,
      mwpmLogicalErrPct: state.mwpmLogicalErrPct,
    });
  }

  const n = Math.max(1, out.length);
  const healedRounds = out.filter((r) => r.healed).length;
  const breachRounds = out.filter((r) => r.breachedNodes > 0).length;
  const survivalPct = Math.round(((n - breachRounds) / n) * 1000) / 10;
  let weakestBackendId: string | null = null;
  let worst = 0;
  for (const [id, count] of breachesByBackend) {
    if (count > worst) {
      worst = count;
      weakestBackendId = id;
    }
  }
  const grade =
    survivalPct >= 95 ? 'A' : survivalPct >= 85 ? 'B' : survivalPct >= 70 ? 'C' : survivalPct >= 50 ? 'D' : 'F';

  return {
    seed,
    intensity: options.intensity,
    rounds: out,
    totalFaults,
    healedRounds,
    breachRounds,
    survivalPct,
    meanJepaLogicalErrPct: out.reduce((s, r) => s + r.jepaLogicalErrPct, 0) / n,
    meanMwpmLogicalErrPct: out.reduce((s, r) => s + r.mwpmLogicalErrPct, 0) / n,
    weakestBackendId,
    grade,
  };
}
