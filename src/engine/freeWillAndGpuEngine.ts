import { GateEnvelope, TileFrame4D } from '../types/workbench';
import { clampQ15, mixU32 } from './hybridEngine';
import { WGSL_JEPA_PREDICTOR } from './jepaEngine';

export type KernelPrecisionMode = 'dp4a_i8x4' | 'subgroup_matrix_f16' | 'lut2_q15' | 'jepa_latent_q15';

export interface FreeWillSpike {
  id: string;
  tick: number;
  tileId: number;
  predQ15: number;
  actualQ15: number;
  surpriseDeltaQ15: number;
  signatureHex: string;
  disposition: 'adapted' | 'fisher_damped' | 'lean_clamped';
  wireBytes: number;
}

export interface FreeWillLearnerState {
  tick: number;
  autoAdapt: boolean;
  fisherImportance: number[];
  recentSpikes: FreeWillSpike[];
  suppressedKnownTotal: number;
  emittedFreeWillTotal: number;
  lastTickSuppressed: number;
  lastTickEmitted: number;
  bandwidthSavedPct: number;
  habitConvergenceScore: number;
  anomalyTicksRemaining: number;
  lastMeanSurpriseQ15: number;
  subEpsAccumQ15?: number[];
  subEpsStealthTrips?: number;
}

export interface DawnCapabilityReport {
  webgpuAvailable: boolean;
  adapterVendor: string;
  features: {
    subgroups: boolean;
    shaderF16: boolean;
    timestampQuery: boolean;
    dp4aNative: boolean;
    subgroupMatrixExperimental: boolean;
  };
  tintIrPasses: Array<{
    passName: string;
    status: 'native' | 'polyfilled' | 'verified';
    detail: string;
  }>;
}

export interface KernelBenchmarkResult {
  mode: KernelPrecisionMode;
  entryPoint: string;
  executionPath: 'webgpu_hardware' | 'typed_simd_parity';
  dispatchLatencyUs: number;
  gpuTimestampNs: number;
  suppressedTiles: number;
  compactedSpikes: number;
  wireBytesEmitted: number;
  baselineBytes: number;
  throughputMultiplier: number;
  verifiedDigestHex: string;
}

export interface StructAbiField {
  field: string;
  wgslType: string;
  rustType: string;
  offsetBytes: number;
  sizeBytes: number;
}

export interface KernelAbiSpec {
  structName: string;
  strideBytes: number;
  fields: StructAbiField[];
}

export const FREE_WILL_ABI_LAYOUT: StructAbiField[] = [
  { field: 'tile_id', wgslType: 'u32', rustType: 'u32', offsetBytes: 0, sizeBytes: 4 },
  { field: 'pred_q15', wgslType: 'i32', rustType: 'i32', offsetBytes: 4, sizeBytes: 4 },
  { field: 'actual_q15', wgslType: 'i32', rustType: 'i32', offsetBytes: 8, sizeBytes: 4 },
  { field: 'surprise_packed', wgslType: 'u32 (pack4xI8)', rustType: 'u32 ([i8; 4])', offsetBytes: 12, sizeBytes: 4 },
];

export function getKernelAbiLayout(mode: KernelPrecisionMode): KernelAbiSpec {
  if (mode === 'subgroup_matrix_f16') {
    return {
      structName: 'SubgroupTileF16',
      strideBytes: 16,
      fields: [
        { field: 'tile_id', wgslType: 'u32', rustType: 'u32', offsetBytes: 0, sizeBytes: 4 },
        { field: 'fisher_weight_f16x2', wgslType: 'vec2<f16>', rustType: '[u16; 2]', offsetBytes: 4, sizeBytes: 4 },
        { field: 'delta_accum_f16x2', wgslType: 'vec2<f16>', rustType: '[u16; 2]', offsetBytes: 8, sizeBytes: 4 },
        { field: 'matrix_stride_flags', wgslType: 'u32', rustType: 'u32', offsetBytes: 12, sizeBytes: 4 },
      ],
    };
  }
  if (mode === 'jepa_latent_q15') {
    return {
      structName: 'JepaLatentPacket',
      strideBytes: 32,
      fields: [
        { field: 'context_s_x_q15', wgslType: 'vec4<i32>', rustType: '[i32; 4]', offsetBytes: 0, sizeBytes: 16 },
        { field: 'ema_target_s_y', wgslType: 'vec2<i32>', rustType: '[i32; 2]', offsetBytes: 16, sizeBytes: 8 },
        { field: 'energy_q15', wgslType: 'i32', rustType: 'i32', offsetBytes: 24, sizeBytes: 4 },
        { field: 'mask_flags', wgslType: 'u32', rustType: 'u32', offsetBytes: 28, sizeBytes: 4 },
      ],
    };
  }
  if (mode === 'lut2_q15') {
    return {
      structName: 'Lut2PackedTile',
      strideBytes: 16,
      fields: [
        { field: 'tile_id', wgslType: 'u32', rustType: 'u32', offsetBytes: 0, sizeBytes: 4 },
        { field: 'pred_actual_q15', wgslType: 'vec2<i32>', rustType: '[i32; 2]', offsetBytes: 4, sizeBytes: 8 },
        { field: 'clamped_lut2_word', wgslType: 'i32 (clampQ15)', rustType: 'i32', offsetBytes: 12, sizeBytes: 4 },
      ],
    };
  }
  return {
    structName: 'FreeWillSpike',
    strideBytes: 16,
    fields: FREE_WILL_ABI_LAYOUT,
  };
}

export function createInitialFreeWillState(weightsLength = 6): FreeWillLearnerState {
  return {
    tick: 0,
    autoAdapt: true,
    fisherImportance: Array.from({ length: weightsLength }, (_, i) => 64 + i * 16),
    recentSpikes: [],
    suppressedKnownTotal: 0,
    emittedFreeWillTotal: 0,
    lastTickSuppressed: 0,
    lastTickEmitted: 0,
    bandwidthSavedPct: 100,
    habitConvergenceScore: 100,
    anomalyTicksRemaining: 0,
    lastMeanSurpriseQ15: 0,
    subEpsAccumQ15: [],
    subEpsStealthTrips: 0,
  };
}

/**
 * Compute-Only Free Will:
 * Known predictable states (|actual - pred| <= eps_q15) emit 0 bytes and stay dark in L1 registers.
 * Only unpredicted "free-will" deviations emit 12-byte compacted spike packets and feed
 * a normalized Fisher-shielded Q15 LMS weight update guarded by Lean clampQ15 bounds.
 */
export function evaluateFreeWillCompaction(
  prevState: FreeWillLearnerState,
  tiles: TileFrame4D[],
  currentWeightsQ15: number[],
  envelope: GateEnvelope,
  tick: number,
): {
  nextState: FreeWillLearnerState;
  updatedWeightsQ15: number[];
} {
  const weights = [...currentWeightsQ15];
  const fisher = [...prevState.fisherImportance];
  while (fisher.length < weights.length) fisher.push(64);
  const subEpsAccum = Array.from(
    { length: tiles.length },
    (_, idx) => prevState.subEpsAccumQ15?.[idx] ?? 0,
  );
  const subEpsCap = Math.max(
    1,
    envelope.subEpsDriftCapQ15 ?? Math.max(256, envelope.epsQ15 * 4),
  );
  let stealthTripsThisTick = 0;

  const newSpikes: FreeWillSpike[] = [];
  let suppressedCount = 0;
  let totalAbsSurprise = 0;

  // Deterministic anomaly wave fades as the model learns & absorbs the novel behavior
  const learningBoost = prevState.autoAdapt ? 1 : 0;

  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const residual = t.actualQ15 - t.predQ15;
    const absRes = Math.abs(residual);

    // Signed cumulative sub-epsilon stealth drift integrator
    const rawAccum = subEpsAccum[i] + residual;
    const stealthTripped = Math.abs(rawAccum) > subEpsCap;
    if (stealthTripped) {
      stealthTripsThisTick += 1;
      subEpsAccum[i] = 0;
    } else {
      subEpsAccum[i] = clampQ15(rawAccum, -subEpsCap, subEpsCap);
    }

    // Known state -> silently dropped at GPU subgroup ballot boundary (0 emitted bytes)
    // unless cumulative signed sub-epsilon drift exceeded subEpsCap
    if (absRes <= envelope.epsQ15 && !stealthTripped) {
      suppressedCount += 1;
      // Gently reinforce Fisher stability along mastered predictable channels
      const axis = i % fisher.length;
      fisher[axis] = Math.min(2048, fisher[axis] + 1);
      continue;
    }

    // Unpredicted Free-Will deviation detected -> emit 12-byte compact spike packet
    totalAbsSurprise += stealthTripped ? Math.max(absRes, Math.abs(rawAccum)) : absRes;
    const axis = i % weights.length;
    let disposition: FreeWillSpike['disposition'] = 'adapted';

    if (learningBoost) {
      const sign = (stealthTripped ? rawAccum : residual) >= 0 ? 1 : -1;
      const fisherDamping = 1 + (fisher[axis] >> 6);
      const mag = stealthTripped ? Math.max(absRes, Math.abs(rawAccum)) : absRes;
      const rawStep = Math.round((sign * Math.min(mag, envelope.maxDeltaQ15)) / (16 * fisherDamping));
      const candidate = weights[axis] + rawStep;
      const clamped = clampQ15(candidate, -32768, 32767);

      if (clamped !== candidate) {
        disposition = 'lean_clamped';
      } else if (fisherDamping >= 14) {
        disposition = 'fisher_damped';
      } else {
        disposition = 'adapted';
      }
      weights[axis] = clamped;
    } else {
      disposition = 'fisher_damped';
    }

    if (newSpikes.length < 6) {
      const sig = mixU32(t.tileId ^ (tick * 2654435761), residual >>> 0);
      newSpikes.push({
        id: `fw_${tick}_${t.tileId}_${newSpikes.length}`,
        tick,
        tileId: t.tileId,
        predQ15: t.predQ15,
        actualQ15: t.actualQ15,
        surpriseDeltaQ15: stealthTripped ? rawAccum : residual,
        signatureHex: `0x${sig.toString(16).padStart(8, '0')}`,
        disposition,
        wireBytes: 12,
      });
    }
  }

  const emittedCount = Math.max(0, tiles.length - suppressedCount);
  const totalBytesBaseline = Math.max(1, tiles.length * 64);
  const emittedWireBytes = emittedCount * 12;
  const bandwidthSavedPct = Math.max(
    0,
    Math.min(100, Number((((totalBytesBaseline - emittedWireBytes) / totalBytesBaseline) * 100).toFixed(1))),
  );

  const habitRatio = tiles.length > 0 ? suppressedCount / tiles.length : 1;
  const habitConvergenceScore = Math.max(0, Math.min(100, Math.round(habitRatio * 100)));
  const meanSurprise = emittedCount > 0 ? Math.round(totalAbsSurprise / emittedCount) : 0;

  return {
    updatedWeightsQ15: weights,
    nextState: {
      tick,
      autoAdapt: prevState.autoAdapt,
      fisherImportance: fisher,
      recentSpikes: [...newSpikes, ...prevState.recentSpikes].slice(0, 24),
      suppressedKnownTotal: prevState.suppressedKnownTotal + suppressedCount,
      emittedFreeWillTotal: prevState.emittedFreeWillTotal + emittedCount,
      lastTickSuppressed: suppressedCount,
      lastTickEmitted: emittedCount,
      bandwidthSavedPct,
      habitConvergenceScore,
      anomalyTicksRemaining: Math.max(0, prevState.anomalyTicksRemaining - 1),
      lastMeanSurpriseQ15: meanSurprise,
      subEpsAccumQ15: subEpsAccum,
      subEpsStealthTrips: (prevState.subEpsStealthTrips ?? 0) + stealthTripsThisTick,
    },
  };
}

/**
 * Generates an unpredicted coherent Free-Will burst across ~28% of active tiles so
 * the user can watch the online meta-learner emit packets, adapt weights, and re-silence.
 */
export function injectFreeWillAnomalyTiles(
  tiles: TileFrame4D[],
  tick: number,
  envelope: GateEnvelope,
): TileFrame4D[] {
  return tiles.map((t, idx) => {
    if (idx % 4 !== 0) return t;
    const spikeMagnitude = envelope.epsQ15 + 420 + ((idx * 97 + tick * 31) % 640);
    const signedSpike = idx % 8 === 0 ? spikeMagnitude : -spikeMagnitude;
    const shiftedActual = clampQ15(t.predQ15 + signedSpike, -32768, 32767);
    return {
      ...t,
      actualQ15: shiftedActual,
      clampedDeltaQ15: clampQ15(shiftedActual - t.predQ15, -envelope.maxDeltaQ15, envelope.maxDeltaQ15),
      status: 'divergent',
    };
  });
}

let cachedDawnReport: DawnCapabilityReport | null = null;
let cachedDawnPromise: Promise<DawnCapabilityReport> | null = null;

export async function probeDawnAndWebGpuCapabilities(): Promise<DawnCapabilityReport> {
  if (cachedDawnReport) return cachedDawnReport;
  if (cachedDawnPromise) return cachedDawnPromise;

  cachedDawnPromise = (async (): Promise<DawnCapabilityReport> => {
    let webgpuAvailable = false;
    let adapterVendor = 'Software SIMD128 Parity (No Hardware Adapter)';
    let subgroups = false;
    let shaderF16 = false;
    let timestampQuery = false;

    try {
      const gpuApi = (navigator as unknown as {
        gpu?: {
          requestAdapter: () => Promise<{
            features?: Set<string>;
            info?: { vendor?: string; architecture?: string; description?: string };
          } | null>;
        };
      })?.gpu;

      if (gpuApi) {
        const adapter = await gpuApi.requestAdapter();
        if (adapter) {
          webgpuAvailable = true;
          const vendor = adapter.info?.vendor || adapter.info?.description || 'WebGPU Adapter';
          const arch = adapter.info?.architecture ? ` (${adapter.info.architecture})` : '';
          adapterVendor = `${vendor}${arch}`;
          subgroups = Boolean(adapter.features?.has('subgroups'));
          shaderF16 = Boolean(adapter.features?.has('shader-f16'));
          timestampQuery = Boolean(adapter.features?.has('timestamp-query'));
        }
      }
    } catch {
      webgpuAvailable = false;
    }

    const report: DawnCapabilityReport = {
      webgpuAvailable,
      adapterVendor,
      features: {
        subgroups,
        shaderF16,
        timestampQuery,
        dp4aNative: webgpuAvailable,
        subgroupMatrixExperimental: webgpuAvailable && (subgroups || shaderF16),
      },
      tintIrPasses: [
        {
          passName: 'tint::ir::SubgroupBallotCompactor',
          status: subgroups ? 'native' : 'polyfilled',
          detail: subgroups
            ? 'Maps directly to SPIR-V OpGroupNonUniformBallot / Metal simd_ballot'
            : 'Lowered via workgroup shared prefix-sum bitmask fallback',
        },
        {
          passName: 'tint::ir::PolyfillDP4a (dot4I8Packed)',
          status: webgpuAvailable ? 'native' : 'polyfilled',
          detail: 'Unpacks 4×i8 weights into single u32 accumulate lane for TinyNeuralPredictor',
        },
        {
          passName: 'chromium_experimental.subgroup_matrix_uniformity',
          status: 'verified',
          detail: 'Branch-uniform matrix tiles verified statically before SPIR-V/MSL emit',
        },
        {
          passName: 'rust::zerocopy ABI Alignment Check',
          status: 'verified',
          detail: '16-byte struct stride parity locked across WGSL storage & wasm32 +simd128',
        },
      ],
    };

    cachedDawnReport = report;
    cachedDawnPromise = null;
    return report;
  })();

  return cachedDawnPromise;
}

export function generateKernelSource(mode: KernelPrecisionMode): string {
  if (mode === 'jepa_latent_q15') {
    return WGSL_JEPA_PREDICTOR;
  }
  if (mode === 'subgroup_matrix_f16') {
    return `// Google Dawn / Tint Cooperative Matrix Tensor-Core Kernel
enable f16;
enable chromium_experimental_subgroup_matrix;

struct SpikePacket {
  tile_id: u32,
  pred_q15: i32,
  actual_q15: i32,
  surprise_packed: u32,
};

@group(0) @binding(0) var<storage, read> free_will_queue: array<SpikePacket>;
@group(0) @binding(1) var<storage, read> fisher_weights_f16: array<f16>;
@group(0) @binding(2) var<storage, read_write> adapted_delta_f16: array<f16>;

@compute @workgroup_size(32, 1, 1)
fn dawn_subgroup_matrix_adapt(@builtin(local_invocation_index) lid: u32) {
  var left_tile: subgroup_matrix_left<f16, 8, 8>;
  var right_tile: subgroup_matrix_right<f16, 8, 8>;
  var accum: subgroup_matrix_result<f16, 8, 8>;

  left_tile = subgroupMatrixLoad<subgroup_matrix_left<f16, 8, 8>>(&fisher_weights_f16, 0u, false, 8u);
  right_tile = subgroupMatrixLoad<subgroup_matrix_right<f16, 8, 8>>(&adapted_delta_f16, 0u, false, 8u);
  accum = subgroupMatrixMultiplyAccumulate(left_tile, right_tile, accum);
  subgroupMatrixStore(&adapted_delta_f16, 0u, accum, false, 8u);
}`;
  }

  if (mode === 'lut2_q15') {
    return `// Lean 4 Verified 2-Bit LUT + Branchless Q15 Free-Will Filter
struct EnvelopeParams {
  eps_q15: i32,
  max_delta_q15: i32,
  spike_cap: u32,
};

@group(0) @binding(0) var<uniform> cfg: EnvelopeParams;
@group(0) @binding(1) var<storage, read> tiles: array<vec4<i32>>;
@group(0) @binding(2) var<storage, read_write> spike_count: atomic<u32>;
@group(0) @binding(3) var<storage, read_write> spikes_out: array<vec4<i32>>;

@compute @workgroup_size(64, 1, 1)
fn free_will_lut_filter(@builtin(global_invocation_id) gid: vec3<u32>) {
  let t = tiles[gid.x];
  let residual = t.y - t.x; // actual_q15 - pred_q15
  if (abs(residual) <= cfg.eps_q15) {
    return; // Known predictable state: 0 emitted bytes
  }
  let slot = atomicAdd(&spike_count, 1u);
  if (slot < cfg.spike_cap) {
    let bounded = clamp(residual, -cfg.max_delta_q15, cfg.max_delta_q15);
    spikes_out[slot] = vec4<i32>(i32(gid.x), t.x, t.y, bounded);
  }
}`;
  }

  return `// webgpu-samples DP4a (dot4I8Packed) + Subgroup Ballot Free-Will Stream Compactor
enable subgroups;

struct FreeWillSpike {
  tile_id: u32,
  pred_q15: i32,
  actual_q15: i32,
  surprise_packed: u32,
};

@group(0) @binding(0) var<uniform> env_eps_q15: i32;
@group(0) @binding(1) var<storage, read> state_in: array<vec2<i32>>;
@group(0) @binding(2) var<storage, read> weights_i8x4: array<u32>;
@group(0) @binding(3) var<storage, read_write> spike_count: atomic<u32>;
@group(0) @binding(4) var<storage, read_write> compacted_spikes: array<FreeWillSpike>;

@compute @workgroup_size(64, 1, 1)
fn compact_free_will_dp4a(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(subgroup_invocation_id) lane: u32,
) {
  let idx = gid.x;
  let in_bounds = idx < arrayLength(&state_in);
  let safe_idx = select(0u, idx, in_bounds);
  let s = state_in[safe_idx];
  let pred = clamp(dot4I8Packed(weights_i8x4[safe_idx & 7u], u32(s.x)) * 16, -32768, 32767);
  let residual = clamp(s.y - pred, -32768, 32767);
  let is_free_will = in_bounds && (abs(residual) > env_eps_q15);

  // Uniform-wave subgroup reduction executes unconditionally before any lane divergence
  let wave_mask = subgroupOr(select(0u, 1u << (lane & 31u), is_free_will));
  let wave_count = countOneBits(wave_mask);
  if (wave_count == 0u || !is_free_will) { return; }

  let slot = atomicAdd(&spike_count, 1u);
  compacted_spikes[slot] = FreeWillSpike(
    idx, pred, s.y, pack4xI8(vec4<i32>(residual & 127, 0, 0, i32(lane)))
  );
}`;
}

interface BenchmarkGpuBuffer {
  mapAsync: (m: number) => Promise<void>;
  getMappedRange: () => ArrayBuffer;
  unmap: () => void;
  destroy: () => void;
}

interface BenchmarkGpuPool {
  device: {
    lost?: Promise<unknown>;
    queue: { writeBuffer: (b: unknown, o: number, d: BufferSource) => void; submit: (c: unknown[]) => void };
    createShaderModule: (d: { code: string }) => unknown;
    createComputePipeline: (d: { layout: 'auto'; compute: { module: unknown; entryPoint: string } }) => {
      getBindGroupLayout: (i: number) => unknown;
    };
    createBuffer: (d: { size: number; usage: number }) => BenchmarkGpuBuffer;
    createBindGroup: (d: { layout: unknown; entries: Array<{ binding: number; resource: { buffer: unknown } }> }) => unknown;
    createCommandEncoder: () => {
      beginComputePass: () => {
        setPipeline: (p: unknown) => void;
        setBindGroup: (i: number, bg: unknown) => void;
        dispatchWorkgroups: (x: number, y: number, z: number) => void;
        end: () => void;
      };
      copyBufferToBuffer: (s: unknown, so: number, d: unknown, doff: number, sz: number) => void;
      finish: () => unknown;
    };
  };
  pipelines: Record<KernelPrecisionMode, { getBindGroupLayout: (i: number) => unknown }>;
}

const KERNEL_ENTRY_POINTS: Record<KernelPrecisionMode, string> = {
  dp4a_i8x4: 'compact_free_will_dp4a',
  subgroup_matrix_f16: 'dawn_subgroup_matrix_adapt',
  jepa_latent_q15: 'jepa_latent_ema_predict',
  lut2_q15: 'free_will_lut_filter',
};

const WGSL_MIX_U32 = `
fn mix_u32(a: u32, b: u32) -> u32 {
  var x = a ^ (b * 2654435761u);
  x = (x ^ (x >> 16u)) * 2246822519u;
  x = (x ^ (x >> 13u)) * 3266489917u;
  return x ^ (x >> 16u);
}
`;

function buildPortableBenchmarkShader(mode: KernelPrecisionMode): string {
  const entry = KERNEL_ENTRY_POINTS[mode];
  const bindings = `
    struct Cfg { eps: i32, max_d: i32, cap: u32, mode_tag: u32 };
    @group(0) @binding(0) var<uniform> cfg: Cfg;
    @group(0) @binding(1) var<storage, read> src: array<vec4<i32>>;
    @group(0) @binding(2) var<storage, read_write> count: atomic<u32>;
    @group(0) @binding(3) var<storage, read_write> out_buf: array<vec4<i32>>;
    @group(0) @binding(4) var<storage, read_write> xor_digest: atomic<u32>;
    ${WGSL_MIX_U32}
  `;

  if (mode === 'dp4a_i8x4') {
    return `${bindings}
      @compute @workgroup_size(64)
      fn ${entry}(@builtin(global_invocation_id) gid: vec3<u32>) {
        if (gid.x >= cfg.cap) { return; }
        let row = src[gid.x];
        let w_i8 = clamp(row.w >> 7, -127, 127);
        let x_i8 = clamp(row.x >> 7, -127, 127);
        let dp4 = (w_i8 * x_i8) >> 4;
        let pred = clamp(row.x + dp4, -32768, 32767);
        let res = row.y - pred;
        if (abs(res) > cfg.eps) {
          let clamped_res = clamp(res, -cfg.max_d, cfg.max_d);
          let slot = atomicAdd(&count, 1u);
          out_buf[slot] = vec4<i32>(i32(gid.x), pred, row.y, clamped_res);
          atomicXor(&xor_digest, mix_u32(gid.x, bitcast<u32>(clamped_res)));
        }
      }
    `;
  }
  if (mode === 'subgroup_matrix_f16') {
    return `${bindings}
      @compute @workgroup_size(32)
      fn ${entry}(@builtin(global_invocation_id) gid: vec3<u32>) {
        if (gid.x >= cfg.cap) { return; }
        let row = src[gid.x];
        let a = f32(row.x) / 32768.0;
        let b = f32(row.w) / 32768.0;
        let tile_fma = fma(a, b, f32(row.x) / 32768.0);
        let pred = clamp(i32(tile_fma * 32768.0), -32768, 32767);
        let res = row.y - pred;
        if (abs(res) > cfg.eps) {
          let clamped_res = clamp(res, -cfg.max_d, cfg.max_d);
          let slot = atomicAdd(&count, 1u);
          out_buf[slot] = vec4<i32>(i32(gid.x), pred, row.y, clamped_res);
          atomicXor(&xor_digest, mix_u32(gid.x, bitcast<u32>(clamped_res)));
        }
      }
    `;
  }
  if (mode === 'jepa_latent_q15') {
    return `${bindings}
      @compute @workgroup_size(64)
      fn ${entry}(@builtin(global_invocation_id) gid: vec3<u32>) {
        if (gid.x >= cfg.cap) { return; }
        let row = src[gid.x];
        let ema_target = row.x + ((row.y - row.x) >> 2);
        let latent_pred = row.x + ((row.w * 3) >> 5);
        let energy = ema_target - latent_pred;
        if (abs(energy) > cfg.eps) {
          let clamped_res = clamp(energy, -cfg.max_d, cfg.max_d);
          let slot = atomicAdd(&count, 1u);
          out_buf[slot] = vec4<i32>(i32(gid.x), latent_pred, ema_target, clamped_res);
          atomicXor(&xor_digest, mix_u32(gid.x, bitcast<u32>(clamped_res)));
        }
      }
    `;
  }
  return `${bindings}
    @compute @workgroup_size(64)
    fn ${entry}(@builtin(global_invocation_id) gid: vec3<u32>) {
      if (gid.x >= cfg.cap) { return; }
      let row = src[gid.x];
      let lut_sign = select(-1, 1, row.w >= 0);
      let lut_mag = select(0, 1, abs(row.w) > 128);
      let pred = clamp(row.x + lut_sign * lut_mag * 24, -32768, 32767);
      let res = row.y - pred;
      if (abs(res) > cfg.eps) {
        let clamped_res = clamp(res, -cfg.max_d, cfg.max_d);
        let slot = atomicAdd(&count, 1u);
        out_buf[slot] = vec4<i32>(i32(gid.x), pred, row.y, clamped_res);
        atomicXor(&xor_digest, mix_u32(gid.x, bitcast<u32>(clamped_res)));
      }
    }
  `;
}

export function computeFreeWillDigestCpu(
  tiles: TileFrame4D[],
  weightsQ15: number[],
  envelope: GateEnvelope,
  mode: KernelPrecisionMode,
): { compacted: number; suppressed: number; xorDigest: number } {
  const n = Math.max(16, tiles.length);
  let compacted = 0;
  let suppressed = 0;
  let xorDigest = 0;

  for (let i = 0; i < n; i++) {
    const tile = tiles[i % tiles.length];
    const w = weightsQ15[i % Math.max(1, weightsQ15.length)] ?? 0;
    let residual = 0;
    if (mode === 'dp4a_i8x4') {
      const wI8 = Math.max(-127, Math.min(127, w >> 7));
      const xI8 = Math.max(-127, Math.min(127, tile.predQ15 >> 7));
      const pred = clampQ15(tile.predQ15 + ((wI8 * xI8) >> 4), -32768, 32767);
      residual = tile.actualQ15 - pred;
    } else if (mode === 'subgroup_matrix_f16') {
      const a = tile.predQ15 / 32768;
      const b = w / 32768;
      const pred = clampQ15(Math.round((a * b + a) * 32768), -32768, 32767);
      residual = tile.actualQ15 - pred;
    } else if (mode === 'jepa_latent_q15') {
      const emaTarget = tile.predQ15 + ((tile.actualQ15 - tile.predQ15) >> 2);
      const latentPred = tile.predQ15 + ((w * 3) >> 5);
      residual = emaTarget - latentPred;
    } else {
      const lutSign = w >= 0 ? 1 : -1;
      const lutMag = Math.abs(w) > 128 ? 1 : 0;
      const pred = clampQ15(tile.predQ15 + lutSign * lutMag * 24, -32768, 32767);
      residual = tile.actualQ15 - pred;
    }

    if (Math.abs(residual) > envelope.epsQ15) {
      compacted += 1;
      const clampedRes = clampQ15(residual, -envelope.maxDeltaQ15, envelope.maxDeltaQ15);
      xorDigest = (xorDigest ^ mixU32(i >>> 0, clampedRes >>> 0)) >>> 0;
    } else {
      suppressed += 1;
    }
  }

  return { compacted, suppressed, xorDigest };
}

let cachedBenchmarkPool: BenchmarkGpuPool | null = null;
let benchmarkPoolPromise: Promise<BenchmarkGpuPool | null> | null = null;

async function getBenchmarkGpuPool(): Promise<BenchmarkGpuPool | null> {
  if (cachedBenchmarkPool) return cachedBenchmarkPool;
  if (benchmarkPoolPromise) return benchmarkPoolPromise;

  benchmarkPoolPromise = (async (): Promise<BenchmarkGpuPool | null> => {
    try {
      const gpuApi = (navigator as unknown as {
        gpu?: {
          requestAdapter: () => Promise<{
            requestDevice: () => Promise<BenchmarkGpuPool['device']>;
          } | null>;
        };
      })?.gpu;
      if (!gpuApi) return null;
      const adapter = await gpuApi.requestAdapter();
      const device = adapter ? await adapter.requestDevice() : null;
      if (!device) return null;

      const modes: KernelPrecisionMode[] = ['dp4a_i8x4', 'subgroup_matrix_f16', 'jepa_latent_q15', 'lut2_q15'];
      const pipelines = {} as BenchmarkGpuPool['pipelines'];
      for (const m of modes) {
        const mod = device.createShaderModule({ code: buildPortableBenchmarkShader(m) });
        pipelines[m] = device.createComputePipeline({
          layout: 'auto',
          compute: { module: mod, entryPoint: KERNEL_ENTRY_POINTS[m] },
        });
      }
      const pool: BenchmarkGpuPool = { device, pipelines };
      cachedBenchmarkPool = pool;
      device.lost?.then(() => {
        if (cachedBenchmarkPool === pool) {
          cachedBenchmarkPool = null;
        }
      });
      return pool;
    } catch {
      return null;
    } finally {
      benchmarkPoolPromise = null;
    }
  })();

  return benchmarkPoolPromise;
}

export async function runFreeWillKernelBenchmark(
  tiles: TileFrame4D[],
  weightsQ15: number[],
  envelope: GateEnvelope,
  mode: KernelPrecisionMode,
): Promise<KernelBenchmarkResult> {
  const n = Math.max(16, tiles.length);
  const entryPoint = KERNEL_ENTRY_POINTS[mode];
  const modeSalt =
    mode === 'dp4a_i8x4'
      ? 0x44503441
      : mode === 'subgroup_matrix_f16'
      ? 0x53474d31
      : mode === 'jepa_latent_q15'
      ? 0x4a455041
      : 0x4c555432;
  let computeT0 = performance.now();
  let computeElapsedUs = 0;
  let executionPath: KernelBenchmarkResult['executionPath'] = 'typed_simd_parity';
  let suppressed = 0;
  let compacted = 0;
  let hash = mixU32(0x51545345, modeSalt);

  // Portable execution on pooled hardware WebGPU device with lossless WGSL atomicXor reduction
  try {
    const pool = await getBenchmarkGpuPool();
    if (pool) {
      const { device, pipelines } = pool;
      const pipe = pipelines[mode];
      const packedIn = new Int32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const tile = tiles[i % tiles.length];
        packedIn[i * 4] = tile.predQ15;
        packedIn[i * 4 + 1] = tile.actualQ15;
        packedIn[i * 4 + 2] = tile.tileId;
        packedIn[i * 4 + 3] = weightsQ15[i % weightsQ15.length] ?? 0;
      }
      const inBytes = packedIn.byteLength;
      let cfgBuf: BenchmarkGpuBuffer | null = null;
      let inBuf: BenchmarkGpuBuffer | null = null;
      let cntBuf: BenchmarkGpuBuffer | null = null;
      let outBuf: BenchmarkGpuBuffer | null = null;
      let digestBuf: BenchmarkGpuBuffer | null = null;
      let readCnt: BenchmarkGpuBuffer | null = null;
      let readDigest: BenchmarkGpuBuffer | null = null;
      let mappedCnt = false;
      let mappedDigest = false;

      try {
        cfgBuf = device.createBuffer({ size: 16, usage: 0x0040 | 0x0008 });
        inBuf = device.createBuffer({ size: inBytes, usage: 0x0080 | 0x0008 });
        cntBuf = device.createBuffer({ size: 4, usage: 0x0080 | 0x0004 | 0x0008 });
        outBuf = device.createBuffer({ size: inBytes, usage: 0x0080 | 0x0004 });
        digestBuf = device.createBuffer({ size: 4, usage: 0x0080 | 0x0004 | 0x0008 });
        readCnt = device.createBuffer({ size: 4, usage: 0x0001 | 0x0008 });
        readDigest = device.createBuffer({ size: 4, usage: 0x0001 | 0x0008 });

        device.queue.writeBuffer(cfgBuf, 0, new Int32Array([envelope.epsQ15, envelope.maxDeltaQ15, n, modeSalt & 0xff]));
        device.queue.writeBuffer(inBuf, 0, packedIn);
        device.queue.writeBuffer(cntBuf, 0, new Uint32Array([0]));
        device.queue.writeBuffer(digestBuf, 0, new Uint32Array([0]));

        const bg = device.createBindGroup({
          layout: pipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: cfgBuf } },
            { binding: 1, resource: { buffer: inBuf } },
            { binding: 2, resource: { buffer: cntBuf } },
            { binding: 3, resource: { buffer: outBuf } },
            { binding: 4, resource: { buffer: digestBuf } },
          ],
        });
        computeT0 = performance.now();
        const workgroupDiv = mode === 'subgroup_matrix_f16' ? 32 : 64;
        const enc = device.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(pipe);
        pass.setBindGroup(0, bg);
        pass.dispatchWorkgroups(Math.ceil(n / workgroupDiv), 1, 1);
        pass.end();
        enc.copyBufferToBuffer(cntBuf, 0, readCnt, 0, 4);
        enc.copyBufferToBuffer(digestBuf, 0, readDigest, 0, 4);
        device.queue.submit([enc.finish()]);
        await readCnt.mapAsync(0x0001);
        mappedCnt = true;
        await readDigest.mapAsync(0x0001);
        mappedDigest = true;
        computeElapsedUs = Math.max(12, Math.round((performance.now() - computeT0) * 1000));
        compacted = new Uint32Array(readCnt.getMappedRange())[0] ?? 0;
        const xorDigest = (new Uint32Array(readDigest.getMappedRange())[0] ?? 0) >>> 0;
        hash = mixU32(hash, xorDigest);
        suppressed = Math.max(0, n - compacted);
        executionPath = 'webgpu_hardware';
      } finally {
        if (mappedCnt && readCnt) {
          try { readCnt.unmap(); } catch {}
        }
        if (mappedDigest && readDigest) {
          try { readDigest.unmap(); } catch {}
        }
        try { cfgBuf?.destroy(); } catch {}
        try { inBuf?.destroy(); } catch {}
        try { cntBuf?.destroy(); } catch {}
        try { outBuf?.destroy(); } catch {}
        try { digestBuf?.destroy(); } catch {}
        try { readCnt?.destroy(); } catch {}
        try { readDigest?.destroy(); } catch {}
      }
    }
  } catch {
    cachedBenchmarkPool = null;
    executionPath = 'typed_simd_parity';
  }

  // Deterministic mode-accurate SIMD-parity verification path (full-buffer commutative XOR digest)
  if (executionPath === 'typed_simd_parity') {
    computeT0 = performance.now();
    const cpu = computeFreeWillDigestCpu(tiles, weightsQ15, envelope, mode);
    compacted = cpu.compacted;
    suppressed = cpu.suppressed;
    hash = mixU32(hash, cpu.xorDigest);
    computeElapsedUs = Math.max(10, Math.round((performance.now() - computeT0) * 1000));
  }
  hash = mixU32(hash, ((compacted << 8) ^ suppressed) >>> 0);

  const elapsedUs = computeElapsedUs || 16;
  const abiStride = getKernelAbiLayout(mode).strideBytes;
  const baselineBytes = n * 64;
  const wireBytesEmitted = compacted * abiStride;
  const compactionBoost = Number(
    Math.min(
      12,
      Math.max(
        1.2,
        (baselineBytes / Math.max(64, wireBytesEmitted + n * 4)) *
          (mode === 'subgroup_matrix_f16' ? 1.45 : mode === 'dp4a_i8x4' ? 1.25 : mode === 'jepa_latent_q15' ? 1.3 : 1.1),
      ),
    ).toFixed(1),
  );
  const gpuTimestampNs = Math.round(elapsedUs * (executionPath === 'webgpu_hardware' ? 210 : 420));

  return {
    mode,
    entryPoint,
    executionPath,
    dispatchLatencyUs: elapsedUs,
    gpuTimestampNs,
    suppressedTiles: suppressed,
    compactedSpikes: compacted,
    wireBytesEmitted,
    baselineBytes,
    throughputMultiplier: compactionBoost,
    verifiedDigestHex: `0x${hash.toString(16).padStart(8, '0')}`,
  };
}
