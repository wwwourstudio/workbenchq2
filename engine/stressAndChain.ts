import {
  FederatedNodeState,
  GateEnvelope,
  MonteCarloAuditResult,
  MonteCarloRow,
  SealedWindowHeader,
  StepBatchReport,
} from '../types/workbench';
import { chainWindowHash, clampQ15 } from './hybridEngine';

export const DEFAULT_WEIGHTS_Q15 = [17039, 15728, 16384, 8192, 8192, 3277]; // ~[0.52, 0.48, 0.50, 0.25, 0.25, 0.10]

function seededNextGaussian(state: { s: number }): number {
  // Box-Muller using deterministic LCG
  state.s = (state.s * 1664525 + 1013904223) >>> 0;
  const u1 = Math.max(1e-7, state.s / 4294967296);
  state.s = (state.s * 1664525 + 1013904223) >>> 0;
  const u2 = state.s / 4294967296;
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

export async function runMonteCarloStressAsync(
  trials: number,
  seed: number,
  envelope: GateEnvelope,
  weightsQ15: number[],
  generation: number,
  onProgress?: (pct: number) => void,
): Promise<{ result: MonteCarloAuditResult; failureSamples: Float32Array }> {
  const prng = { s: seed >>> 0 };
  const liveThreshNorm = Math.max(0.05, Math.min(0.95, envelope.epsQ15 / 512));
  const thresholds = [0.45, 0.60, 0.75, Number(liveThreshNorm.toFixed(3))];

  const dispatchedCounts = new Int32Array(thresholds.length);
  const criticalFnCounts = new Int32Array(thresholds.length);
  const burstMissCounts = new Int32Array(thresholds.length);
  let totalBursts = 0;

  // Store up to 2,048 failure feature vectors (6 features each) for closed-loop auto-distillation
  const MAX_FAILS = 2048;
  const failureSamples = new Float32Array(MAX_FAILS * 6);
  let failRecorded = 0;

  let sqErrBaseline = 0;
  let sqErrGated = 0;

  const CHUNK = 20000;
  for (let start = 0; start < trials; start += CHUNK) {
    const end = Math.min(trials, start + CHUNK);
    for (let i = start; i < end; i++) {
      prng.s = (prng.s * 1664525 + 1013904223) >>> 0;
      const isBurst = prng.s / 4294967296 < 0.05;
      if (isBurst) totalBursts += 1;

      const scale = isBurst ? 2.2 : 0.35;
      const x0 = seededNextGaussian(prng) * scale;
      const x1 = seededNextGaussian(prng) * scale;
      const x2 = seededNextGaussian(prng) * scale;
      const x3 = seededNextGaussian(prng) * scale;
      const x4 = seededNextGaussian(prng) * scale;
      const x5 = seededNextGaussian(prng) * scale;

      const trueDiv = Math.sqrt(x0 * x0 + x1 * x1 + x2 * x2) + 0.45 * Math.abs(x3 * x4);
      const isCritical = trueDiv >= 0.85;

      // Q15 fixed-point linear dot product matching Stage 3 audit kernel
      const xq0 = clampQ15(Math.round(x0 * 32768));
      const xq1 = clampQ15(Math.round(x1 * 32768));
      const xq2 = clampQ15(Math.round(x2 * 32768));
      const xq3 = clampQ15(Math.round(x3 * 32768));
      const xq4 = clampQ15(Math.round(x4 * 32768));
      const xq5 = clampQ15(Math.round(x5 * 32768));

      const accQ30 =
        xq0 * weightsQ15[0] +
        xq1 * weightsQ15[1] +
        xq2 * weightsQ15[2] +
        xq3 * weightsQ15[3] +
        xq4 * weightsQ15[4] +
        xq5 * weightsQ15[5];
      const predQ15 = clampQ15(accQ30 >> 15) / 32768.0;
      const predDiv = Math.abs(predQ15) * 1.65;

      sqErrBaseline += trueDiv * trueDiv;

      for (let tIdx = 0; tIdx < thresholds.length; tIdx++) {
        const dispatched = predDiv >= thresholds[tIdx];
        if (dispatched) dispatchedCounts[tIdx] += 1;
        else if (isCritical) {
          criticalFnCounts[tIdx] += 1;
          if (isBurst) burstMissCounts[tIdx] += 1;
          if (tIdx === 3 && failRecorded < MAX_FAILS) {
            const off = failRecorded * 6;
            failureSamples[off] = x0;
            failureSamples[off + 1] = x1;
            failureSamples[off + 2] = x2;
            failureSamples[off + 3] = x3;
            failureSamples[off + 4] = x4;
            failureSamples[off + 5] = x5;
            failRecorded += 1;
          }
        }
        if (tIdx === 3) {
          const residualErr = dispatched ? trueDiv * 0.08 : Math.min(trueDiv, envelope.epsQ15 / 32768 + 0.12);
          sqErrGated += residualErr * residualErr;
        }
      }
    }

    if (onProgress) {
      onProgress(Math.round((end / trials) * 100));
    }
    // Yield frame to keep 3D viewport and UI responsive
    await new Promise((r) => setTimeout(r, 0));
  }

  const rows: MonteCarloRow[] = thresholds.map((th, idx) => ({
    threshold: th,
    isLiveEnvelope: idx === 3,
    dispatchRatePct: Number(((dispatchedCounts[idx] / trials) * 100).toFixed(2)),
    criticalFnRatePct: Number(((criticalFnCounts[idx] / trials) * 100).toFixed(2)),
    burstMissRatePct: Number(((burstMissCounts[idx] / Math.max(1, totalBursts)) * 100).toFixed(2)),
  }));

  return {
    result: {
      trials,
      seed,
      generation,
      durationMs: 0,
      weightsQ15: [...weightsQ15],
      rows,
      counterexampleCount: criticalFnCounts[3],
      rmseGated: Number(Math.sqrt(sqErrGated / trials).toFixed(4)),
      rmseBaseline: Number(Math.sqrt(sqErrBaseline / trials).toFixed(4)),
    },
    failureSamples: failureSamples.subarray(0, failRecorded * 6),
  };
}

/**
 * Closed-loop CEGIS-Q15 auto-distiller:
 * Evolves Q15 weights against logged correlated-burst false negatives using bounded
 * signed residual gradients + L2 regularization so weights stay calibrated instead of
 * saturating blindly at 32767.
 */
export function autoDistillWeightsQ15(
  currentWeights: number[],
  failureSamples: Float32Array,
): number[] {
  const next = [...currentWeights];
  const sampleCount = Math.floor(failureSamples.length / 6);
  if (sampleCount === 0) {
    // Zero misses recorded: gently regularize toward balanced L2 norm without blind inflation
    return next.map((w, idx) => {
      const target = DEFAULT_WEIGHTS_Q15[idx] ?? 12288;
      const delta = Math.round((target - w) * 0.08);
      return clampQ15(w + delta, 2048, 28672);
    });
  }

  const grad = new Float64Array(6);
  for (let i = 0; i < sampleCount; i++) {
    const off = i * 6;
    const x0 = failureSamples[off];
    const x1 = failureSamples[off + 1];
    const x2 = failureSamples[off + 2];
    const x3 = failureSamples[off + 3];
    const x4 = failureSamples[off + 4];
    const x5 = failureSamples[off + 5];
    const trueDiv = Math.sqrt(x0 * x0 + x1 * x1 + x2 * x2) + 0.45 * Math.abs(x3 * x4);
    let predDot = 0;
    for (let f = 0; f < 6; f++) {
      predDot += failureSamples[off + f] * ((next[f] ?? 8192) / 32768);
    }
    const predDiv = Math.abs(predDot) * 1.65;
    const marginGap = Math.max(0, trueDiv - predDiv);
    const predSign = predDot >= 0 ? 1 : -1;
    for (let f = 0; f < 6; f++) {
      grad[f] += marginGap * predSign * failureSamples[off + f];
    }
  }

  const lr = 768;
  const l2Decay = 0.025;
  for (let f = 0; f < 6; f++) {
    const avgGrad = grad[f] / sampleCount;
    const step = clampQ15(Math.round(avgGrad * lr - next[f] * l2Decay), -1536, 1536);
    next[f] = clampQ15(next[f] + step, 2048, 28672);
  }

  return next;
}

export function createInitialFederatedNodes(): FederatedNodeState[] {
  return [
    {
      id: 'edge',
      label: 'Edge WebGPU Node',
      role: 'Q15 Predictor & 3-Bit Residual Emitter',
      kemEpoch: 1,
      lastSyncedTick: 0,
      acceptedWindows: 0,
      rejectedPackets: 0,
      wireBytesTotal: 0,
      status: 'synchronized',
    },
    {
      id: 'qpu_anchor',
      label: '50Q QPU Anchor Node',
      role: 'Exact Subspace Solver & Resync Pinning',
      kemEpoch: 1,
      lastSyncedTick: 0,
      acceptedWindows: 0,
      rejectedPackets: 0,
      wireBytesTotal: 0,
      status: 'synchronized',
    },
    {
      id: 'auditor',
      label: 'Causal SNARK Auditor',
      role: 'Async Merkle Verifier & Lean Envelope Lock',
      kemEpoch: 1,
      lastSyncedTick: 0,
      acceptedWindows: 0,
      rejectedPackets: 0,
      wireBytesTotal: 0,
      status: 'synchronized',
    },
  ];
}

export function sealChainWindow(
  prevHeader: SealedWindowHeader | null,
  report: StepBatchReport,
  envelope: GateEnvelope,
  windowId: number,
): SealedWindowHeader {
  const prevHash = prevHeader?.windowHash ?? '0000000000000000000000000000000000000000000000000000000000000000';
  const tickStart = prevHeader ? prevHeader.tickEnd + 1 : Math.max(1, report.tick);
  const tickEnd = Math.max(tickStart, report.tick);
  const windowHash = chainWindowHash(
    prevHash,
    envelope.envelopeHash,
    tickStart,
    tickEnd,
    report.qpuCallsSaved,
    report.gpuDigestHex,
  );

  // Simulate async prover queue depth & bounded try_send backpressure
  const queueDepth = Math.min(8, ((windowId % 4) + (report.divergentTileIds.length > 32 ? 2 : 0)));
  const backpressureActive = queueDepth >= 6;
  const proofLatencyMs = Number((8.4 + (envelope.batchWindowTicks / 64) * 4.2 + report.divergentTileIds.length * 0.08).toFixed(1));

  return {
    windowId,
    tickStart,
    tickEnd,
    batchSizeW: envelope.batchWindowTicks,
    totalQpuCallsSaved: report.qpuCallsSaved,
    prevWindowHash: prevHash,
    windowHash,
    envelopeHash: envelope.envelopeHash,
    queueDepth,
    backpressureActive,
    tampered: false,
    byzantineInjected: false,
    verificationValid: true,
    snarkStatus: 'verified',
    proofLatencyMs,
  };
}
