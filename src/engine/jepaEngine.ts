import { CouplingRegime, GateEnvelope, QuantumSolverResult, TileFrame4D } from '../types/workbench';
import { clampQ15 } from './q15';
import { surpriseTargetIds } from './surpriseSpacetime';
import {
  INITIAL_COUPLING_MATRIX_Q15,
  planOptimalJepaMpc,
  sanitizeCouplingMatrixQ15,
  stepCoupledLatentQ15,
  updateCouplingMatrixFromResidual,
  type JepaMpcPlanResult,
} from './jepaMpcPlanner';

export const JEPA_LATENT_DIM = 8;

export const JEPA_AXIS_LABELS = [
  'ReggeCurv',
  'PhaseGrad',
  'Entangle',
  'ZenoMargin',
  'DriftVel',
  'Crosstalk',
  'Syndrome',
  'CliffordMix',
] as const;

/**
 * How target patches are chosen:
 * - blocks: rotating 4-tile id blocks (the original scheme)
 * - spacetime: tubes of space held hidden across several time slabs (video-JEPA style)
 * - surprise: curriculum, the most surprising tiles become targets
 */
export type JepaMaskMode = 'blocks' | 'spacetime' | 'surprise';

export interface JepaConfig {
  maskRatio: 0.25 | 0.5 | 0.75;
  maskMode?: JepaMaskMode;
  emaMomentum: 0.99 | 0.996 | 0.999;
  rolloutHorizon: number;
  collapseFloorQ15: number;
}

export interface JepaRolloutStep {
  stepOffset: number;
  predictedEnergyQ15: number;
  targetNormQ15: number;
  boundQ15: number;
  withinBound: boolean;
}

export interface JepaHistoryPoint {
  tick: number;
  latentEnergyQ15: number;
  rawResidualQ15: number;
}

export interface JepaWorldModelState {
  tick: number;
  onlineEncoderWeightsQ15: number[];
  targetEncoderWeightsQ15: number[];
  predictorWeightsQ15: number[];
  contextLatentQ15: number[];
  predictedLatentQ15: number[];
  targetLatentQ15: number[];
  latentEnergyQ15: number;
  latentCosinePct: number;
  vicregStdQ15: number;
  vicregCovariancePenalty: number;
  vicregHealthy: boolean;
  shotNoiseInvariancePct: number;
  torchLeanLatentBoundPct: number;
  contextPatchCount: number;
  targetPatchCount: number;
  patchMaskBitmap: number[];
  rolloutSteps: JepaRolloutStep[];
  energyHistory: JepaHistoryPoint[];
  perturbationTicksRemaining: number;
  /** 8x8 row-major Q15 cross-channel latent coupling matrix (64 bounded int16 entries) */
  couplingMatrixQ15: number[];
  /** Latest deterministic multi-candidate MPC horizon rollout plan */
  lastMpcPlan: JepaMpcPlanResult | null;
}

export const DEFAULT_JEPA_CONFIG: JepaConfig = {
  maskRatio: 0.5,
  emaMomentum: 0.996,
  rolloutHorizon: 6,
  collapseFloorQ15: 320,
  maskMode: 'spacetime',
};

const INITIAL_ONLINE_WEIGHTS = [16384, 14800, 17920, 13400, 15200, 16900, 14100, 15800];
const INITIAL_PREDICTOR_WEIGHTS = [15900, 14600, 16800, 14200, 15100, 16200, 14900, 15600];

export const WGSL_JEPA_PREDICTOR = `// WorkBenchQ Q15 Joint-Embedding Predictive Architecture (JEPA) Kernel
// Encodes unmasked context tiles -> predicts masked target embeddings s_y_hat = P_phi(s_x, z)
// Zero pixel/statevector reconstruction; weights are read-only during dispatch (EMA runs post-pass).
struct JepaUniforms {
  ema_tau_q15: i32,
  eps_latent_q15: i32,
  horizon_steps: u32,
  patch_count: u32,
};

@group(0) @binding(0) var<uniform> u_jepa: JepaUniforms;
@group(0) @binding(1) var<storage, read> context_s_x: array<vec4<i32>>;
@group(0) @binding(2) var<storage, read> action_z: array<vec4<i32>>;
@group(0) @binding(3) var<storage, read> online_theta: array<i32>;
@group(0) @binding(4) var<storage, read> ema_target_theta: array<i32>;
@group(0) @binding(5) var<storage, read_write> pred_s_y: array<vec4<i32>>;
@group(0) @binding(6) var<storage, read_write> latent_energy_out: array<i32>;

fn mul_q15_vec4(a: vec4<i32>, b_scalar: i32) -> vec4<i32> {
  let ca = clamp(a, vec4<i32>(-32768), vec4<i32>(32767));
  let cb = clamp(b_scalar, -32768, 32767);
  let prod = (ca * vec4<i32>(cb) + vec4<i32>(16384)) >> vec4<u32>(15u);
  return clamp(prod, vec4<i32>(-32768), vec4<i32>(32767));
}

@compute @workgroup_size(64, 1, 1)
fn jepa_latent_ema_predict(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= u_jepa.patch_count) { return; }

  let sx = context_s_x[idx];
  let z = action_z[idx];
  let axis = idx & 7u;
  let w_online = online_theta[axis];
  let w_target = ema_target_theta[axis];

  // Action-conditioned Q15 latent transition P_phi(s_x, z) with rounded saturating mul_q15
  let s_hat = clamp(mul_q15_vec4(sx, w_online) + (z >> vec4<u32>(2u)), vec4<i32>(-32768), vec4<i32>(32767));
  let s_ema = mul_q15_vec4(sx, w_target);
  pred_s_y[idx] = s_hat;

  let diff = abs(s_ema - s_hat);
  let energy = (diff.x + diff.y + diff.z + diff.w) >> 2u;
  latent_energy_out[idx] = select(0, energy, energy > u_jepa.eps_latent_q15);
}`;

export function createInitialJepaState(config: JepaConfig = DEFAULT_JEPA_CONFIG): JepaWorldModelState {
  const zero8 = Array.from({ length: JEPA_LATENT_DIM }, () => 0);
  return {
    tick: 0,
    onlineEncoderWeightsQ15: [...INITIAL_ONLINE_WEIGHTS],
    targetEncoderWeightsQ15: [...INITIAL_ONLINE_WEIGHTS],
    predictorWeightsQ15: [...INITIAL_PREDICTOR_WEIGHTS],
    contextLatentQ15: [...zero8],
    predictedLatentQ15: [...zero8],
    targetLatentQ15: [...zero8],
    latentEnergyQ15: 0,
    latentCosinePct: 100,
    vicregStdQ15: 920,
    vicregCovariancePenalty: 0.04,
    vicregHealthy: true,
    shotNoiseInvariancePct: 96.4,
    torchLeanLatentBoundPct: 100,
    contextPatchCount: 16,
    targetPatchCount: Math.max(1, Math.round(32 * config.maskRatio)),
    patchMaskBitmap: Array.from({ length: 32 }, (_, i) => (i % 2 === 0 ? 0 : 1)),
    rolloutSteps: [],
    energyHistory: [],
    perturbationTicksRemaining: 0,
    couplingMatrixQ15: [...INITIAL_COUPLING_MATRIX_Q15],
    lastMpcPlan: null,
  };
}

function encodeLatentPatchFeature(
  tiles: TileFrame4D[],
  weightsQ15: number[],
  actionConditionZ: number[],
  includeMaskedTargets: boolean,
  isTarget: (t: TileFrame4D) => boolean,
): { latent: number[]; count: number } {
  const accum = new Float64Array(JEPA_LATENT_DIM);
  let count = 0;

  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const isTargetPatch = isTarget(t);
    if (isTargetPatch !== includeMaskedTargets) continue;

    count += 1;
    // JEPA smooth latent projection: combines spatial error, temporal gradient, & anchor signal
    // while damping high-frequency single-tile shot jitter
    const baseSignal = (t.predQ15 * 0.65 + t.actualQ15 * 0.35);
    const smoothSpatial = t.spatialErrQ15 * 0.85;
    const smoothTemporal = t.temporalDriftQ15 * 0.9;
    const curNorm = Math.sin((t.tileId + 1) * 0.37) * 480;

    accum[0] += smoothSpatial * 1.15 + curNorm; // ReggeCurv
    accum[1] += smoothTemporal * 1.35 + t.clampedDeltaQ15 * 0.55; // PhaseGrad
    accum[2] += baseSignal * 0.75 + (t.anchorSourceQubit !== null || t.status === 'anchored' ? 950 : -120); // Entangle
    accum[3] += (2400 - t.ticksSinceAnchor * 42) + actionConditionZ[3] * 0.25; // ZenoMargin
    accum[4] += (t.actualQ15 - t.predQ15) * 0.6 + actionConditionZ[4] * 0.3; // DriftVel
    accum[5] += (t.status === 'divergent' ? 1450 : 180) + actionConditionZ[5] * 0.4; // Crosstalk
    accum[6] += Math.abs(t.clampedDeltaQ15) * 0.85 + actionConditionZ[6] * 0.2; // Syndrome
    accum[7] += t.predQ15 * 0.5 + actionConditionZ[7] * 0.35; // CliffordMix
  }

  const safeDiv = Math.max(1, count);
  const latent = new Array<number>(JEPA_LATENT_DIM);
  for (let d = 0; d < JEPA_LATENT_DIM; d++) {
    const meanVal = accum[d] / safeDiv;
    const wNorm = (weightsQ15[d] ?? 16384) / 16384;
    latent[d] = clampQ15(Math.round(meanVal * wNorm), -32767, 32767);
  }
  return { latent, count };
}

export function stepJepaWorldModel(
  prev: JepaWorldModelState,
  tiles: TileFrame4D[],
  envelope: GateEnvelope,
  config: JepaConfig,
  tick: number,
  params: {
    solverResult: QuantumSolverResult;
    driftIntensity: number;
    crosstalkActive: boolean;
    regime: CouplingRegime;
  },
): JepaWorldModelState {
  const maskMod = 4;
  const maskThreshold = config.maskRatio === 0.25 ? 1 : config.maskRatio === 0.75 ? 3 : 2;
  const phase = Math.floor(tick / 4);
  const mode: JepaMaskMode = config.maskMode ?? 'blocks';
  const surpriseTargets = mode === 'surprise' ? surpriseTargetIds(tiles, maskThreshold / maskMod) : null;
  // Spacetime tubes keep the same 2x2x1 region hidden for 16 ticks (two time slabs).
  const tubePhase = Math.floor(tick / 16);
  const isTarget = (t: TileFrame4D): boolean => {
    if (surpriseTargets) return surpriseTargets.has(t.tileId);
    if (mode === 'spacetime') {
      const region = (t.coord[0] >> 1) + (t.coord[1] >> 1) * 3 + t.coord[2] * 5 + tubePhase;
      return region % maskMod < maskThreshold;
    }
    return ((t.tileId >> 2) + (phase & 3)) % maskMod < maskThreshold;
  };

  const actionZ = [
    Math.round(params.solverResult.expectationQ15 * 0.18),
    Math.round(params.solverResult.depth * 36),
    Math.round(params.solverResult.numQubits * 48),
    Math.round(envelope.maxResyncTicks * 18),
    Math.round(params.driftIntensity * 1650),
    params.crosstalkActive ? 1480 : 140,
    Math.round(params.solverResult.gateCount * 14),
    params.regime === 'chaotic' ? 920 : params.regime === 'balanced' ? 480 : 180,
  ];

  // 1. Encode context tiles (M_x) via Online Encoder E_theta
  const ctxRes = encodeLatentPatchFeature(
    tiles,
    prev.onlineEncoderWeightsQ15,
    actionZ,
    false,
    isTarget,
  );

  // 2. Encode masked target tiles (M_y) via EMA Target Encoder E_theta_bar (stop-gradient)
  const tgtRes = encodeLatentPatchFeature(
    tiles,
    prev.targetEncoderWeightsQ15,
    actionZ,
    true,
    isTarget,
  );

  // 3. Predict target latent s_y_hat = P_phi(s_x, z)
  const predictedLatent = new Array<number>(JEPA_LATENT_DIM);
  const nextOnlineW = [...prev.onlineEncoderWeightsQ15];
  const nextTargetW = [...prev.targetEncoderWeightsQ15];
  const nextPredW = [...prev.predictorWeightsQ15];

  let absDiffSum = 0;
  let dotProduct = 0;
  let normPredSq = 0;
  let normTgtSq = 0;
  let rawResidualSum = 0;

  for (let i = 0; i < tiles.length; i++) {
    rawResidualSum += Math.abs(tiles[i].actualQ15 - tiles[i].predQ15);
  }
  const meanRawResidualQ15 = tiles.length > 0 ? Math.round(rawResidualSum / tiles.length) : 0;

  const shiftPerturb = prev.perturbationTicksRemaining > 0 ? prev.perturbationTicksRemaining * 165 : 0;

  for (let d = 0; d < JEPA_LATENT_DIM; d++) {
    const phi = nextPredW[d] / 16384;
    const crossNeighbor = ctxRes.latent[(d + 1) % JEPA_LATENT_DIM] * 0.08;
    const actionLift = actionZ[d] * 0.22;
    const predVal = clampQ15(
      Math.round(ctxRes.latent[d] * phi + crossNeighbor + actionLift),
      -32767,
      32767,
    );
    predictedLatent[d] = predVal;

    if (shiftPerturb > 0 && (d === 0 || d === 4 || d === 5)) {
      tgtRes.latent[d] = clampQ15(tgtRes.latent[d] + (d % 2 === 0 ? shiftPerturb : -shiftPerturb));
    }

    const err = tgtRes.latent[d] - predVal;
    absDiffSum += Math.abs(err);
    dotProduct += predVal * tgtRes.latent[d];
    normPredSq += predVal * predVal;
    normTgtSq += tgtRes.latent[d] * tgtRes.latent[d];

    // Online encoder & predictor bounded gradient step (clamped to preserve Q15 invariance)
    const boundedErr = clampQ15(err, -envelope.maxDeltaQ15, envelope.maxDeltaQ15);
    const step = Math.round(boundedErr * 0.045);
    nextPredW[d] = clampQ15(nextPredW[d] + step, 8192, 24576);
    nextOnlineW[d] = clampQ15(nextOnlineW[d] + Math.round(step * 0.5), 8192, 24576);

    // Stop-gradient EMA update: theta_bar = tau * theta_bar + (1 - tau) * theta
    nextTargetW[d] = clampQ15(
      Math.round(config.emaMomentum * nextTargetW[d] + (1 - config.emaMomentum) * nextOnlineW[d]),
      8192,
      24576,
    );
  }

  const latentEnergyQ15 = Math.round(absDiffSum / JEPA_LATENT_DIM);
  const denom = Math.sqrt(Math.max(1, normPredSq)) * Math.sqrt(Math.max(1, normTgtSq));
  const cosine = denom > 0 ? Math.max(-1, Math.min(1, dotProduct / denom)) : 1;
  const latentCosinePct = Number((((cosine + 1) * 50)).toFixed(1));

  // VICReg variance & covariance collapse check across the 8 latent dimensions
  let meanLatent = 0;
  for (let d = 0; d < JEPA_LATENT_DIM; d++) meanLatent += predictedLatent[d];
  meanLatent /= JEPA_LATENT_DIM;

  let varSum = 0;
  let covOffDiag = 0;
  for (let d = 0; d < JEPA_LATENT_DIM; d++) {
    const centered = predictedLatent[d] - meanLatent;
    varSum += centered * centered;
    const neighbor = predictedLatent[(d + 1) % JEPA_LATENT_DIM] - meanLatent;
    covOffDiag += Math.abs(centered * neighbor);
  }
  const vicregStdQ15 = Math.round(Math.sqrt(varSum / JEPA_LATENT_DIM));
  const vicregCovariancePenalty = Number(
    Math.min(1, covOffDiag / Math.max(1, varSum * 2)).toFixed(3),
  );
  const vicregHealthy = vicregStdQ15 >= config.collapseFloorQ15;

  const shotNoiseInvariancePct = Number(
    Math.max(
      64,
      Math.min(
        99.4,
        100 - (latentEnergyQ15 / Math.max(64, meanRawResidualQ15 + envelope.epsQ15)) * 28,
      ),
    ).toFixed(1),
  );

  // Build 32-patch visual mask bitmap (0 = context, 1 = masked target, 2 = high-energy patch)
  const patchMaskBitmap = new Array<number>(32);
  let targetPatchCount = 0;
  let contextPatchCount = 0;
  const patchAnomalyCutoff = envelope.epsQ15 * 1.4;
  for (let p = 0; p < 32; p++) {
    // Each of the 32 visual patches samples one tile and shows that tile's real mask state.
    const sampleTile = tiles[Math.floor((p * tiles.length) / 32) % Math.max(1, tiles.length)];
    const patchIsTarget = sampleTile ? isTarget(sampleTile) : (p + (phase & 3)) % maskMod < maskThreshold;
    if (patchIsTarget) {
      targetPatchCount += 1;
      const patchErr = sampleTile ? Math.abs(sampleTile.actualQ15 - sampleTile.predQ15) : 0;
      patchMaskBitmap[p] = patchErr > patchAnomalyCutoff || shiftPerturb > 0 ? 2 : 1;
    } else {
      contextPatchCount += 1;
      patchMaskBitmap[p] = 0;
    }
  }

  // Multi-step latent horizon rollout (t+1 .. t+H) bounded by TorchLean latent tube
  const horizon = Math.max(1, Math.min(8, config.rolloutHorizon));
  const rolloutSteps: JepaRolloutStep[] = [];
  const baseBoundQ15 = Math.round(envelope.epsQ15 * 2.25);
  let withinBoundCount = 0;

  let rollingEnergy = latentEnergyQ15;
  for (let h = 1; h <= horizon; h++) {
    // Exponential contraction under EMA predictor + slight action uncertainty growth
    const stepDrift = Math.round((params.driftIntensity * 42 + (params.crosstalkActive ? 36 : 8)) * h);
    rollingEnergy = Math.max(
      12,
      Math.round(rollingEnergy * (0.91 - (1 - config.emaMomentum) * 2) + stepDrift),
    );
    const stepBound = Math.round(baseBoundQ15 * (1 + h * 0.08));
    const withinBound = rollingEnergy <= stepBound;
    if (withinBound) withinBoundCount += 1;
    rolloutSteps.push({
      stepOffset: h,
      predictedEnergyQ15: rollingEnergy,
      targetNormQ15: Math.round(Math.sqrt(normTgtSq / JEPA_LATENT_DIM)),
      boundQ15: stepBound,
      withinBound,
    });
  }

  const torchLeanLatentBoundPct = Math.round((withinBoundCount / horizon) * 100);

  const nextHistory: JepaHistoryPoint[] = [
    ...prev.energyHistory.slice(-23),
    {
      tick,
      latentEnergyQ15,
      rawResidualQ15: meanRawResidualQ15,
    },
  ];

  // Evolve the 8x8 Q15 coupled latent transition matrix and compute MPC candidate rollouts
  const nextCouplingMatrixQ15 = updateCouplingMatrixFromResidual(
    prev.couplingMatrixQ15,
    ctxRes.latent,
    tgtRes.latent,
    predictedLatent,
    envelope.maxDeltaQ15,
  );
  const residualVecQ15 = predictedLatent.map((p, idx) =>
    clampQ15((tgtRes.latent[idx] ?? 0) - p, -32767, 32767),
  );
  const coupledNext = stepCoupledLatentQ15(residualVecQ15, nextCouplingMatrixQ15, actionZ, envelope.maxDeltaQ15);
  const lastMpcPlan =
    tick % 3 === 0 || !prev.lastMpcPlan
      ? planOptimalJepaMpc({
          latentQ15: coupledNext,
          couplingMatrixQ15: nextCouplingMatrixQ15,
          epsQ15: envelope.epsQ15,
          maxDeltaQ15: envelope.maxDeltaQ15,
          horizon,
          telemetrySignals: {
            meshDriftPct: Math.min(100, Math.round(params.driftIntensity * 65)),
            crosstalkPct: params.crosstalkActive ? 42 : 6,
            hilbertFidelityPct: latentCosinePct,
          },
        })
      : prev.lastMpcPlan;

  return {
    tick,
    onlineEncoderWeightsQ15: nextOnlineW,
    targetEncoderWeightsQ15: nextTargetW,
    predictorWeightsQ15: nextPredW,
    contextLatentQ15: ctxRes.latent,
    predictedLatentQ15: predictedLatent,
    targetLatentQ15: tgtRes.latent,
    latentEnergyQ15,
    latentCosinePct,
    vicregStdQ15,
    vicregCovariancePenalty,
    vicregHealthy,
    shotNoiseInvariancePct,
    torchLeanLatentBoundPct,
    contextPatchCount,
    targetPatchCount,
    patchMaskBitmap,
    rolloutSteps,
    energyHistory: nextHistory,
    perturbationTicksRemaining: Math.max(0, prev.perturbationTicksRemaining - 1),
    couplingMatrixQ15: nextCouplingMatrixQ15,
    lastMpcPlan,
  };
}

export function applyCouplingWarmStartToJepaState(
  prev: JepaWorldModelState,
  nextCouplingMatrixQ15: number[],
): JepaWorldModelState {
  const sanitized = sanitizeCouplingMatrixQ15(nextCouplingMatrixQ15);
  return {
    ...prev,
    couplingMatrixQ15: sanitized,
  };
}
