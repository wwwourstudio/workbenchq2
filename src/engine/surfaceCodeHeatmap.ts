import type {
  ComputeBackendKind,
  GateEnvelope,
  TileFrame4D,
} from '../types/workbench';
import type { MeshSupercomputerState } from './meshSupercomputerEngine';

export const TOTAL_LOGICAL_QUBITS_10K = 10_000;

export interface TileSurfaceSyndromeMetrics {
  tileId: number;
  logicalQubitStart: number;
  logicalQubitEnd: number;
  logicalQubitCount: number;
  faultRate: number; // 0..1 normalized fault pressure
  xSyndromes: number;
  zSyndromes: number;
  faultyQubitsInTile: number;
  wgpuPulseWeight: number; // 0..1 trigger intensity for vertex connection pulses
  patchLabel: string;
}

export interface SurfaceCodeHeatmapResult {
  totalLogicalQubits: number;
  faultyLogicalQubits: number;
  meanFaultRatePct: number;
  peakFaultRatePct: number;
  activeXSyndromes: number;
  activeZSyndromes: number;
  wgpuSyndromeTriggered: boolean;
  wgpuPulseIntensity: number; // 0..1
  wgpuExecutionLabel: string;
  perTile: TileSurfaceSyndromeMetrics[];
}

/**
 * Maps normalized fault density (0..1) into an RGB [0..1] triple suitable for
 * surface-code error heat maps in Three.js and 2D Canvas:
 *  0.00 -> Cool emerald/teal (#0EA5A4)
 *  0.35 -> Amber elevation (#F59E0B)
 *  0.70 -> Hot plasma orange (#FF5516)
 *  1.00 -> Fault threshold breach crimson (#EF4444)
 */
export function sampleSurfaceHeatRgb(faultRate: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, Number.isFinite(faultRate) ? faultRate : 0));
  if (t < 0.35) {
    const k = t / 0.35;
    return [
      0.055 + (0.96 - 0.055) * k,
      0.647 + (0.62 - 0.647) * k,
      0.643 + (0.043 - 0.643) * k,
    ];
  }
  if (t < 0.7) {
    const k = (t - 0.35) / 0.35;
    return [
      0.96 + (1.0 - 0.96) * k,
      0.62 + (0.333 - 0.62) * k,
      0.043 + (0.086 - 0.043) * k,
    ];
  }
  const k = (t - 0.7) / 0.3;
  return [
    1.0 + (0.937 - 1.0) * k,
    0.333 + (0.267 - 0.333) * k,
    0.086 + (0.267 - 0.086) * k,
  ];
}

export function sampleSurfaceHeatCss(faultRate: number): string {
  const [r, g, b] = sampleSurfaceHeatRgb(faultRate);
  return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
}

export function computeSurfaceCode10kHeatmap(params: {
  tiles: TileFrame4D[];
  envelope: GateEnvelope;
  crosstalkActive?: boolean;
  driftIntensity?: number;
  backend?: ComputeBackendKind;
  forceCpu?: boolean;
  wgpuSupported?: boolean;
  superQpuState?: MeshSupercomputerState | null;
  syndromeBurstBoost?: number;
}): SurfaceCodeHeatmapResult {
  const tiles = params.tiles;
  const n = tiles.length;
  if (n === 0) {
    return {
      totalLogicalQubits: TOTAL_LOGICAL_QUBITS_10K,
      faultyLogicalQubits: 0,
      meanFaultRatePct: 0,
      peakFaultRatePct: 0,
      activeXSyndromes: 0,
      activeZSyndromes: 0,
      wgpuSyndromeTriggered: false,
      wgpuPulseIntensity: 0,
      wgpuExecutionLabel: 'Wgpu Standby',
      perTile: [],
    };
  }

  const eps = Math.max(1, params.envelope.epsQ15);
  const maxResync = Math.max(1, params.envelope.maxResyncTicks);
  const driftBias = Math.min(1, Math.max(0, params.driftIntensity ?? 0));
  const crosstalkBoost = params.crosstalkActive ? 0.22 : 0;
  const burstBoost = Math.min(1, Math.max(0, params.syndromeBurstBoost ?? 0));

  const wgpuPathActive =
    !params.forceCpu &&
    (params.backend === 'webgpu' ||
      Boolean(params.wgpuSupported) ||
      params.superQpuState?.gpuTelemetry.executionPath === 'webgpu_hardware');

  const gpuTelem = params.superQpuState?.gpuTelemetry;
  const patches = params.superQpuState?.patches ?? [];
  const totalPatchViolations = patches.reduce((sum, p) => sum + p.violatedCount, 0);
  const gpuViolationSignal =
    totalPatchViolations > 0
      ? Math.min(1, totalPatchViolations / 24)
      : params.superQpuState?.anySyndromeDecoding
        ? 0.45
        : 0;

  const basePerTile = Math.floor(TOTAL_LOGICAL_QUBITS_10K / n);
  const remainder = TOTAL_LOGICAL_QUBITS_10K % n;

  const perTile = new Array<TileSurfaceSyndromeMetrics>(n);
  let cursor = 0;
  let totalFaultyLogical = 0;
  let totalX = 0;
  let totalZ = 0;
  let sumFault = 0;
  let peakFault = 0;
  let wgpuTriggeredCount = 0;

  for (let i = 0; i < n; i += 1) {
    const t = tiles[i];
    const lqCount = basePerTile + (i < remainder ? 1 : 0);
    const lqStart = cursor;
    const lqEnd = cursor + lqCount - 1;
    cursor += lqCount;

    const absDiff = Math.abs(t.actualQ15 - t.predQ15);
    const errNorm = Math.min(1, absDiff / (eps * 2.2));
    const ageNorm = Math.min(1, t.ticksSinceAnchor / maxResync);
    const spatialNorm = Math.min(1, Math.abs(t.spatialErrQ15 ?? 0) / (eps * 3));

    const patch = patches.length > 0 ? patches[i % patches.length] : null;
    const patchViolNorm = patch
      ? Math.min(1, patch.violatedCount / Math.max(1, patch.plaquettes.length * 0.25))
      : 0;

    const statusBase =
      t.status === 'rolled_back'
        ? 0.65
        : t.status === 'divergent'
          ? 0.42
          : t.status === 'resync'
            ? 0.24
            : 0.04;

    // Combine Q15 state drift, patch stabilizer violations, crosstalk, and manual Wgpu syndrome burst
    const deterministicWave = burstBoost > 0.01
      ? burstBoost * (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(i * 0.73 + (t.ticksSinceAnchor ?? 0) * 0.41)))
      : 0;

    const rawFault =
      statusBase +
      errNorm * 0.34 +
      ageNorm * 0.14 +
      spatialNorm * 0.18 +
      patchViolNorm * 0.28 +
      driftBias * 0.24 +
      crosstalkBoost +
      deterministicWave;

    const faultRate = Math.min(1, Math.max(0.01, rawFault));
    sumFault += faultRate;
    if (faultRate > peakFault) peakFault = faultRate;

    // Split physical stabilizer faults deterministically into X & Z syndromes for this LQ slice
    const sectorWeight = Math.max(1, Math.round(lqCount * 0.12));
    const phaseBias = ((t.tileId * 17 + (t.anchorSourceQubit ?? i) * 31) & 7) / 8;
    const xSyndromes = Math.round(faultRate * sectorWeight * (0.45 + 0.4 * phaseBias));
    const zSyndromes = Math.round(faultRate * sectorWeight * (0.45 + 0.4 * (1 - phaseBias)));
    totalX += xSyndromes;
    totalZ += zSyndromes;

    // Approximate logical qubits impacted above sub-threshold baseline
    const faultyInTile = Math.min(
      lqCount,
      Math.max(
        t.status === 'divergent' || t.status === 'rolled_back' ? 1 : 0,
        Math.round(Math.max(0, faultRate - 0.12) * lqCount * 0.38),
      ),
    );
    totalFaultyLogical += faultyInTile;

    const activeTrigger =
      t.status === 'divergent' ||
      t.status === 'rolled_back' ||
      t.status === 'resync' ||
      faultRate >= 0.32 ||
      burstBoost > 0.08 ||
      (patch?.violatedCount ?? 0) > 0;

    const wgpuPulseWeight = activeTrigger
      ? Math.min(1, Math.max(0.28, faultRate * 0.85 + burstBoost * 0.65 + gpuViolationSignal * 0.35))
      : 0;

    if (activeTrigger) wgpuTriggeredCount += 1;

    perTile[i] = {
      tileId: t.tileId,
      logicalQubitStart: lqStart,
      logicalQubitEnd: lqEnd,
      logicalQubitCount: lqCount,
      faultRate,
      xSyndromes,
      zSyndromes,
      faultyQubitsInTile: faultyInTile,
      wgpuPulseWeight,
      patchLabel: patch?.backendId ?? `Tile ${t.tileId}`,
    };
  }

  const wgpuSyndromeTriggered =
    (wgpuPathActive || burstBoost > 0.05) && (wgpuTriggeredCount > 0 || burstBoost > 0.05);
  const meanFault = sumFault / n;
  const wgpuPulseIntensity = wgpuSyndromeTriggered
    ? Math.min(1, Math.max(0.32, meanFault * 1.15 + burstBoost * 0.75 + gpuViolationSignal * 0.4))
    : 0;

  let wgpuExecutionLabel = 'Wgpu Standby';
  if (params.forceCpu && wgpuTriggeredCount > 0) {
    wgpuExecutionLabel = 'CPU Parity · Syndrome Hold';
  } else if (wgpuSyndromeTriggered) {
    wgpuExecutionLabel =
      burstBoost > 0.1
        ? 'Wgpu QEC Burst Active'
        : `Wgpu QEC Pulsing (${wgpuTriggeredCount} sectors)`;
  } else if (wgpuPathActive) {
    wgpuExecutionLabel = 'Wgpu QEC Armed';
  }

  return {
    totalLogicalQubits: TOTAL_LOGICAL_QUBITS_10K,
    faultyLogicalQubits: totalFaultyLogical,
    meanFaultRatePct: Number((meanFault * 100).toFixed(2)),
    peakFaultRatePct: Number((peakFault * 100).toFixed(1)),
    activeXSyndromes: totalX,
    activeZSyndromes: totalZ,
    wgpuSyndromeTriggered,
    wgpuPulseIntensity,
    wgpuExecutionLabel,
    perTile,
  };
}
