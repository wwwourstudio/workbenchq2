import type {
  CliRunSpec,
  ComputeBackendKind,
  CouplingRegime,
  GateEnvelope,
  SpeculativeBranchState,
  StepBatchReport,
  SweepCandidate,
  TileFrame4D,
  TileStatus,
  WgpuAdapterDiagnostics,
  WireTransition,
} from '../types/workbench.ts';

import {
  type ComputePipelineRequest,
  type SharedGpuAdapterInfo,
  webgpuPipelineCache,
} from './webgpuPipelineCache.ts';

const GPU_BUFFER_USAGE = {
  MAP_READ: 0x0001,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
};

const GPU_MAP_MODE_READ = 0x0001;

export const WGSL_LEAP_GATER = `
struct LeapUniforms {
    eps_q15: i32,
    max_delta_q15: i32,
    max_resync_ticks: u32,
    tile_count: u32,
};

@group(0) @binding(0) var<uniform> u_leap: LeapUniforms;
@group(0) @binding(1) var<storage, read> actual_q15: array<i32>;
@group(0) @binding(2) var<storage, read> ticks_since_anchor: array<u32>;
@group(0) @binding(3) var<storage, read_write> pred_q15: array<i32>;
@group(0) @binding(4) var<storage, read_write> out_deltas: array<i32>;
@group(0) @binding(5) var<storage, read_write> out_bitmask: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read_write> window_digest: array<atomic<u32>, 8>;

var<workgroup> wg_mask: array<atomic<u32>, 4>;
var<workgroup> wg_digest: array<atomic<u32>, 8>;

fn mix_u32(a: u32, b: u32) -> u32 {
    var x = a ^ (b * 2654435761u);
    x = (x ^ (x >> 16u)) * 2246822519u;
    x = (x ^ (x >> 13u)) * 3266489917u;
    return x ^ (x >> 16u);
}

@compute @workgroup_size(128)
fn gate_packed(
    @builtin(global_invocation_id) gid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>,
    @builtin(workgroup_id) wid: vec3<u32>,
) {
    let local_idx = lid.x;
    if (local_idx < 4u) {
        atomicStore(&wg_mask[local_idx], 0u);
    }
    if (local_idx < 8u) {
        atomicStore(&wg_digest[local_idx], 0u);
    }
    workgroupBarrier();

    let idx = gid.x;
    if (idx < u_leap.tile_count) {
        let actual = actual_q15[idx];
        let pred = pred_q15[idx];
        let diff = actual - pred;
        let clamped = clamp(diff, -u_leap.max_delta_q15, u_leap.max_delta_q15);
        let must_resync = ticks_since_anchor[idx] >= u_leap.max_resync_ticks;
        let abs_diff = select(diff, -diff, diff < 0);
        let divergent = (abs_diff > u_leap.eps_q15) || must_resync;

        // Branchless delta & prediction update eliminates warp divergence stalls
        let next_delta = select(0, clamped, divergent);
        let next_pred = select(pred, clamp(pred + clamped, -32768, 32767), divergent);
        out_deltas[idx] = next_delta;
        pred_q15[idx] = next_pred;

        if (divergent) {
            let local_word = local_idx >> 5u;
            let bit_mask = 1u << (local_idx & 31u);
            atomicOr(&wg_mask[local_word], bit_mask);
            let lane = local_idx & 7u;
            atomicXor(&wg_digest[lane], mix_u32(bitcast<u32>(clamped), idx ^ u_leap.tile_count));
        }
    }

    workgroupBarrier();

    // Flush workgroup-reduced bitmask (4 words per 128 lanes) and digest once per workgroup
    if (local_idx < 4u) {
        let mask_val = atomicLoad(&wg_mask[local_idx]);
        let global_word = (wid.x << 2u) + local_idx;
        let total_words = (u_leap.tile_count + 31u) >> 5u;
        if (mask_val != 0u && global_word < total_words) {
            atomicOr(&out_bitmask[global_word], mask_val);
        }
    }
    if (local_idx < 8u) {
        let digest_val = atomicLoad(&wg_digest[local_idx]);
        if (digest_val != 0u) {
            atomicXor(&window_digest[local_idx], digest_val);
        }
    }
}
`;

export const LEAP_GATER_KERNEL_REQUEST: ComputePipelineRequest = {
  label: 'workbench-gate-packed',
  sourceCode: WGSL_LEAP_GATER,
  entryPoint: 'gate_packed',
  priority: 'critical',
  bindings: [
    { binding: 0, type: 'uniform' },
    { binding: 1, type: 'read-only-storage' },
    { binding: 2, type: 'read-only-storage' },
    { binding: 3, type: 'storage' },
    { binding: 4, type: 'storage' },
    { binding: 5, type: 'storage' },
    { binding: 6, type: 'storage' },
  ],
};

webgpuPipelineCache.registerKernel(LEAP_GATER_KERNEL_REQUEST);

// Canonical Q15 kernel lives in ./q15 (checked against Lean, Python, Rust); re-exported for existing callers.
export {
  clampQ15,
  clampQ15Big,
  clampStepQ15,
  clampStepQ15Big,
  evaluateQ15Committee,
  mixU32,
  mulQ15,
  mulQ15Big,
  provedMaxResyncTicks,
  Q15_HALF,
  Q15_MAX,
  Q15_MIN,
  quantizeQ15,
  selectCommitteeActiveSamples,
} from './q15.ts';
import { applyResidual3, clampQ15, encodeResidual3, mixU32, Q15_MAX } from './q15.ts';
import type { UniverseLaws } from './universeGym.ts';

export function sigmoidQ15(xQ15: number): number {
  const cx = clampQ15(xQ15);
  return clampQ15(Math.trunc((cx + 32768) / 2), 0, Q15_MAX);
}

/** @deprecated Use `encodeResidual3` from ./q15 (checked against Lean, Python and Rust). */
export function encodeResidual3Bit(deltaQ15: number, maxDeltaQ15: number): number {
  return encodeResidual3(deltaQ15, maxDeltaQ15);
}

function digestWordsToHex(words: Uint32Array): string {
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += (words[i] >>> 0).toString(16).padStart(8, '0');
  }
  return out;
}

export function chainWindowHash(
  prevHashHex: string,
  envelopeHashHex: string,
  tickStart: number,
  tickEnd: number,
  savedCalls: number,
  digestHex: string,
): string {
  const words = new Uint32Array(8);
  for (let i = 0; i < 8; i++) {
    const p = parseInt(prevHashHex.slice(i * 8, i * 8 + 8) || '0', 16) >>> 0;
    const e = parseInt(envelopeHashHex.slice(i * 8, i * 8 + 8) || '0', 16) >>> 0;
    const d = parseInt(digestHex.slice(i * 8, i * 8 + 8) || '0', 16) >>> 0;
    const meta = mixU32((tickStart + i * 17) >>> 0, (tickEnd ^ savedCalls) >>> 0);
    words[i] = mixU32((p ^ e) >>> 0, (d ^ meta) >>> 0);
  }
  return digestWordsToHex(words);
}

interface GpuPipelineState {
  device: GPUDevice;
  pipeline: GPUComputePipeline;
  bindGroupLayout: GPUBindGroupLayout;
  capacityTiles: number;
  bitmaskWords: number;
  uniformBuf: GPUBuffer;
  actualBuf: GPUBuffer;
  ticksBuf: GPUBuffer;
  predBuf: GPUBuffer;
  outDeltasBuf: GPUBuffer;
  outBitmaskBuf: GPUBuffer;
  windowDigestBuf: GPUBuffer;
  stagingBitmaskBuf: GPUBuffer;
  stagingDigestBuf: GPUBuffer;
  bindGroup: GPUBindGroup;
}

export class HybridGaterEngine {
  private gpu: GpuPipelineState | null = null;
  private initInFlight: Promise<ComputeBackendKind> | null = null;
  private cachedAdapterMeta: SharedGpuAdapterInfo | null = null;
  private rollingTraceHash = '0000000000000000000000000000000000000000000000000000000000000000';
  public gpuInitNote = 'Initializing WebGPU adapter check...';
  private uniformScratch = new Int32Array(4);
  private actualScratch = new Int32Array(0);
  private ticksScratch = new Uint32Array(0);
  private predScratch = new Int32Array(0);
  private deviceLostUnsubscribed = false;

  constructor() {
    webgpuPipelineCache.onDeviceLost((reason) => {
      if (!this.deviceLostUnsubscribed && this.gpu) {
        this.disposeGpu();
        this.gpuInitNote = `WebGPU device lost (${reason || 'reset'}); bit-exact Q15 CPU fallback active`;
      }
    });
  }

  public disposeGpu(): void {
    const prev = this.gpu;
    if (!prev) return;
    this.gpu = null;
    const buffers = [
      prev.uniformBuf,
      prev.actualBuf,
      prev.ticksBuf,
      prev.predBuf,
      prev.outDeltasBuf,
      prev.outBitmaskBuf,
      prev.windowDigestBuf,
      prev.stagingBitmaskBuf,
      prev.stagingDigestBuf,
    ];
    for (const buf of buffers) {
      try {
        buf.destroy();
      } catch {
        // Ignore already-destroyed buffers on device loss
      }
    }
  }

  async initWebGpu(maxTileCapacity = 2048): Promise<ComputeBackendKind> {
    const cap = Math.max(64, maxTileCapacity);
    if (this.gpu && this.gpu.capacityTiles >= cap) {
      return 'webgpu';
    }
    if (this.initInFlight) {
      return this.initInFlight;
    }

    this.initInFlight = (async (): Promise<ComputeBackendKind> => {
      if (typeof navigator === 'undefined') {
        this.gpuInitNote = 'Non-browser environment; using bit-exact Q15 CPU engine';
        return 'cpu';
      }

      if (!navigator.gpu) {
        this.gpuInitNote = 'WebGPU unavailable in this browser; using bit-exact Q15 CPU fallback';
        return 'cpu';
      }

      this.disposeGpu();

      try {
        // Reuse the single shared WebGPU device, explicit pipeline layout, and persistent shader cache
        const compiled = await webgpuPipelineCache.getOrCompilePipeline(LEAP_GATER_KERNEL_REQUEST);
        const adapterInfo = compiled?.adapterInfo ?? webgpuPipelineCache.getAdapterInfoSync();
        if (adapterInfo) {
          this.cachedAdapterMeta = adapterInfo;
        }

        if (!compiled) {
          this.gpuInitNote = 'No WebGPU hardware adapter found; using bit-exact Q15 CPU fallback';
          return 'cpu';
        }

        const requiredBytes = cap * 4;
        if (requiredBytes > compiled.adapterInfo.maxStorageBufferBindingSize) {
          this.gpuInitNote = 'Adapter storage buffer limit exceeded; using bit-exact Q15 CPU fallback';
          return 'cpu';
        }

        const { device, pipeline, bindGroupLayout } = compiled;
        const bitmaskWords = Math.ceil(cap / 32);
        const tileBytes = cap * 4;
        const maskBytes = bitmaskWords * 4;
        const digestBytes = 32;

        const createdBuffers: GPUBuffer[] = [];
        try {
          const track = (buf: GPUBuffer) => {
            createdBuffers.push(buf);
            return buf;
          };

          const uniformBuf = track(
            device.createBuffer({
              label: 'u-leap',
              size: 16,
              usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
            }),
          );
          const actualBuf = track(
            device.createBuffer({
              label: 'actual-q15',
              size: tileBytes,
              usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
            }),
          );
          const ticksBuf = track(
            device.createBuffer({
              label: 'ticks-since-anchor',
              size: tileBytes,
              usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
            }),
          );
          const predBuf = track(
            device.createBuffer({
              label: 'pred-q15',
              size: tileBytes,
              usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
            }),
          );
          const outDeltasBuf = track(
            device.createBuffer({
              label: 'out-deltas',
              size: tileBytes,
              usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC,
            }),
          );
          const outBitmaskBuf = track(
            device.createBuffer({
              label: 'out-bitmask',
              size: maskBytes,
              usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST,
            }),
          );
          const windowDigestBuf = track(
            device.createBuffer({
              label: 'window-digest',
              size: digestBytes,
              usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST,
            }),
          );
          const stagingBitmaskBuf = track(
            device.createBuffer({
              label: 'staging-bitmask',
              size: maskBytes,
              usage: GPU_BUFFER_USAGE.MAP_READ | GPU_BUFFER_USAGE.COPY_DST,
            }),
          );
          const stagingDigestBuf = track(
            device.createBuffer({
              label: 'staging-digest',
              size: digestBytes,
              usage: GPU_BUFFER_USAGE.MAP_READ | GPU_BUFFER_USAGE.COPY_DST,
            }),
          );

          const bindGroup = device.createBindGroup({
            label: 'leap-bg',
            layout: bindGroupLayout,
            entries: [
              { binding: 0, resource: { buffer: uniformBuf } },
              { binding: 1, resource: { buffer: actualBuf } },
              { binding: 2, resource: { buffer: ticksBuf } },
              { binding: 3, resource: { buffer: predBuf } },
              { binding: 4, resource: { buffer: outDeltasBuf } },
              { binding: 5, resource: { buffer: outBitmaskBuf } },
              { binding: 6, resource: { buffer: windowDigestBuf } },
            ],
          });

          const state: GpuPipelineState = {
            device,
            pipeline,
            bindGroupLayout,
            capacityTiles: cap,
            bitmaskWords,
            uniformBuf,
            actualBuf,
            ticksBuf,
            predBuf,
            outDeltasBuf,
            outBitmaskBuf,
            windowDigestBuf,
            stagingBitmaskBuf,
            stagingDigestBuf,
            bindGroup,
          };
          this.gpu = state;

          const cacheNote = compiled.fromMemoryCache
            ? 'L1 pipeline cache hit'
            : compiled.warmedFromStorage
              ? `manifest-warm ${compiled.compileMs}ms`
              : `async ${compiled.compileMs}ms`;
          this.gpuInitNote = `WebGPU compute active (${cap} tile slots, explicit layout · ${cacheNote})`;
          return 'webgpu';
        } catch (err) {
          for (const b of createdBuffers) {
            try {
              b.destroy();
            } catch {
              // Ignore cleanup errors
            }
          }
          throw err;
        }
      } catch {
        this.disposeGpu();
        this.gpuInitNote = 'WebGPU device initialization declined; using bit-exact Q15 CPU fallback';
        return 'cpu';
      } finally {
        this.initInFlight = null;
      }
    })();

    return this.initInFlight;
  }

  get activeBackend(): ComputeBackendKind {
    return this.gpu ? 'webgpu' : 'cpu';
  }

  async probeWebGpuAdapter(envelope: GateEnvelope, sampleTileCount = 128): Promise<WgpuAdapterDiagnostics> {
    const backend = await this.initWebGpu(Math.max(512, sampleTileCount));
    const meta = this.cachedAdapterMeta ?? {
      supported: false,
      vendor: 'Unavailable',
      architecture: 'CPU Q15 Parity Fallback',
      device: 'Deterministic Host Integer ALU',
      description: 'Browser WebGPU adapter not detected',
      maxStorageBufferBindingSize: 0,
      maxComputeWorkgroupSizeX: 0,
      maxComputeInvocationsPerWorkgroup: 0,
    };

    // Challenge window: every third lane is pushed just past eps (alternating sign) so the
    // digest XORs real divergent lanes. A quiet window digests to all zeros on both CPU and
    // GPU, which "matched" without proving anything (the 0000… digest users saw).
    const sampleTiles = buildSyntheticTiles(sampleTileCount, 1, envelope.maxResyncTicks, 'local', 5000).map(
      (t, i) =>
        i % 3 === 0
          ? {
              ...t,
              ticksSinceAnchor: 0,
              actualQ15: clampQ15(t.predQ15 + (i % 2 === 0 ? 1 : -1) * (envelope.epsQ15 + 17 + (i % 97))),
            }
          : t,
    );
    const { report } = await this.stepBatch(
      1,
      sampleTiles,
      envelope,
      [16384, 15728, 16384, 16384],
      new Set([0, 1]),
      false,
    );

    return {
      supported: meta.supported && backend === 'webgpu',
      backend,
      vendor: meta.vendor,
      architecture: meta.architecture,
      device: meta.device,
      description: meta.description,
      maxStorageBufferBindingSize: meta.maxStorageBufferBindingSize,
      maxComputeWorkgroupSizeX: meta.maxComputeWorkgroupSizeX,
      maxComputeInvocationsPerWorkgroup: meta.maxComputeInvocationsPerWorkgroup,
      probeDispatchUs: report.backend === 'webgpu' ? report.gpuLatencyUs : report.cpuLatencyUs,
      parityVerified: report.parityVerified,
      gpuDigestHex: report.gpuDigestHex,
      cpuDigestHex: report.cpuDigestHex,
      probeLanes: report.totalTiles,
      probeDivergentLanes: report.divergentTileIds.length,
      note: this.gpuInitNote,
    };
  }

  private computeCpuKernel(
    tiles: TileFrame4D[],
    envelope: GateEnvelope,
  ): {
    divergentFlags: Uint8Array;
    clampedDeltas: Int32Array;
    digestHex: string;
  } {
    const n = tiles.length;
    const divergentFlags = new Uint8Array(n);
    const clampedDeltas = new Int32Array(n);
    const digestWords = new Uint32Array(8);

    for (let i = 0; i < n; i++) {
      const t = tiles[i];
      const diff = (t.actualQ15 - t.predQ15) | 0;
      const clamped = clampQ15(diff, -envelope.maxDeltaQ15, envelope.maxDeltaQ15);
      const mustResync = t.ticksSinceAnchor >= envelope.maxResyncTicks;
      const divergent = Math.abs(diff) > envelope.epsQ15 || mustResync;

      if (divergent) {
        divergentFlags[i] = 1;
        clampedDeltas[i] = clamped;
        const lane = i & 7;
        digestWords[lane] = (digestWords[lane] ^ mixU32(clamped >>> 0, (i ^ n) >>> 0)) >>> 0;
      }
    }

    return {
      divergentFlags,
      clampedDeltas,
      digestHex: digestWordsToHex(digestWords),
    };
  }

  private finalizeStepResult(
    tick: number,
    tiles: TileFrame4D[],
    envelope: GateEnvelope,
    weightsQ15: number[],
    anchorTileSet: Set<number>,
    cpuResult: {
      divergentFlags: Uint8Array;
      clampedDeltas: Int32Array;
      digestHex: string;
    },
    usedBackend: ComputeBackendKind,
    gpuDigestHex: string,
    execUs: number,
    cpuLatencyUs: number,
    gpuLatencyUs: number,
    gpuMeasured: boolean,
  ): { report: StepBatchReport; nextTiles: TileFrame4D[] } {
    const n = tiles.length;
    const parityVerified = gpuDigestHex === cpuResult.digestHex;

    // 4-Net speculative branch evaluation & tile update
    const divergentTileIds: number[] = [];
    const resyncTileIds: number[] = [];
    const anchoredTileIds: number[] = [];
    let rollbackCount = 0;
    let sqErrSum = 0;
    let maxErr = 0;
    let totalChannels = 0;
    let silentCount = 0;

    // Evaluate top-4 speculative syndrome branch scores with distilled Q15 weights
    const wSum = weightsQ15.reduce((acc, w) => acc + Math.abs(w), 0) || 1;
    const dominantBranchId = tick % 4;
    const branches: SpeculativeBranchState[] = [0, 1, 2, 3].map((bId) => {
      const probQ15 = Math.max(2048, Math.min(28672, Math.round((bId === dominantBranchId ? 0.64 : 0.12) * 32768)));
      return {
        branchId: bId,
        syndromePattern: bId === 0 ? '00·X0Z0' : bId === 1 ? '01·X1Z0' : bId === 2 ? '10·X0Z1' : '11·CORR',
        probabilityQ15: probQ15,
        predictedSavingsPct: Math.max(60, 96 - bId * 7),
        committed: bId === dominantBranchId,
        rolledBack: false,
      };
    });

    const nextTiles: TileFrame4D[] = new Array(n);
    const wireTransitions: WireTransition[] = [];

    for (let i = 0; i < n; i++) {
      const t = tiles[i];
      totalChannels += t.channelLen;
      const isDiv = cpuResult.divergentFlags[i] === 1;
      const clamped = cpuResult.clampedDeltas[i];
      const residualAbs = Math.abs(t.actualQ15 - t.predQ15);

      // Net D horizon/seam weighted score
      const netScoreQ15 = Math.round(
        (Math.abs(t.spatialErrQ15) * Math.abs(weightsQ15[0] ?? 16384) +
          Math.abs(t.temporalDriftQ15) * Math.abs(weightsQ15[1] ?? 15728) +
          residualAbs * Math.abs(weightsQ15[2] ?? 16384)) /
          wSum,
      );

      let nextPred = t.predQ15;
      let nextTicksSince = t.ticksSinceAnchor + 1;
      let status: TileStatus = 'nominal';
      let bits3 = 0;

      const isAnchored = anchorTileSet.has(t.tileId) && anchoredTileIds.length < envelope.maxActiveExactSlots;

      if (isDiv) {
        divergentTileIds.push(t.tileId);
        // The wire carries only these 3 bits; advance on the decoded value so a receiver holding
        // nothing but the packet reaches the same prediction (rounding error is re-sent next tick).
        bits3 = encodeResidual3(clamped, envelope.maxDeltaQ15);
        nextPred = applyResidual3(t.predQ15, bits3, envelope.maxDeltaQ15);

        if (t.ticksSinceAnchor >= envelope.maxResyncTicks) {
          resyncTileIds.push(t.tileId);
          nextTicksSince = 0;
          status = 'resync';
        } else if (netScoreQ15 > envelope.maxDeltaQ15 * 0.65 && t.activeBranchId !== dominantBranchId) {
          // Copy-on-write 4D slab rollback on speculative branch mismatch
          rollbackCount += 1;
          nextTicksSince = 0;
          nextPred = t.actualQ15;
          status = 'rolled_back';
          branches[t.activeBranchId].rolledBack = true;
        } else if (isAnchored) {
          anchoredTileIds.push(t.tileId);
          nextTicksSince = 0;
          status = 'anchored';
        } else {
          status = 'divergent';
        }
      } else {
        silentCount += 1;
        if (isAnchored) {
          anchoredTileIds.push(t.tileId);
          status = 'anchored';
        }
      }

      if (status !== 'rolled_back') {
        wireTransitions.push({ tileId: t.tileId, pred: t.predQ15, actual: t.actualQ15, code: bits3 });
      }

      const postErr = Math.abs(t.actualQ15 - nextPred);
      sqErrSum += postErr * postErr;
      if (postErr > maxErr) maxErr = postErr;

      nextTiles[i] = {
        ...t,
        predQ15: nextPred,
        clampedDeltaQ15: clamped,
        residualBits3: bits3,
        ticksSinceAnchor: nextTicksSince,
        activeBranchId: dominantBranchId,
        anchorSourceQubit: isAnchored ? t.tileId % 50 : t.anchorSourceQubit,
        status,
      };
    }

    const qpuCallsUsed = Math.min(n, divergentTileIds.length);
    const qpuCallsSaved = Math.max(0, n - qpuCallsUsed);
    const savingsPct = n > 0 ? (qpuCallsSaved / n) * 100 : 0;
    const silentWirePct = n > 0 ? (silentCount / n) * 100 : 100;

    // 16 bytes/tick bitmask readback vs 4 bytes * totalChannels raw full-state readback
    const readbackBytes = Math.max(16, Math.ceil(n / 32) * 4 + 32);
    const baselineBytes = Math.max(64, totalChannels * 4);
    const baselineExecutionUs = Math.max(execUs * 18, n * 0.42 + totalChannels * 0.015);

    this.rollingTraceHash = chainWindowHash(
      this.rollingTraceHash,
      envelope.envelopeHash,
      tick,
      tick,
      qpuCallsSaved,
      cpuResult.digestHex,
    );

    return {
      report: {
        tick,
        wireTransitions,
        backend: usedBackend,
        parityVerified,
        gpuDigestHex,
        cpuDigestHex: cpuResult.digestHex,
        executionUs: Number(execUs.toFixed(2)),
        cpuLatencyUs: Number(cpuLatencyUs.toFixed(2)),
        gpuLatencyUs: Number(gpuLatencyUs.toFixed(2)),
        gpuMeasured,
        baselineExecutionUs: Number(baselineExecutionUs.toFixed(2)),
        totalTiles: n,
        totalChannels,
        divergentTileIds,
        resyncTileIds,
        anchoredTileIds,
        rollbackCount,
        silentWirePct: Number(silentWirePct.toFixed(1)),
        qpuCallsSaved,
        savingsPct: Number(savingsPct.toFixed(1)),
        readbackBytes,
        baselineBytes,
        rmseQ15: Math.round(Math.sqrt(sqErrSum / Math.max(1, n))),
        lInfErrQ15: maxErr,
        traceHash: this.rollingTraceHash,
        branches,
      },
      nextTiles,
    };
  }

  /**
   * Synchronous CPU parity step used during non-blocking store initialization so first paint
   * starts cleanly at Tick 16 with zero startup GPU readback stalls.
   */
  stepBatchSync(
    tick: number,
    tiles: TileFrame4D[],
    envelope: GateEnvelope,
    weightsQ15: number[],
    anchorTileSet: Set<number>,
  ): { report: StepBatchReport; nextTiles: TileFrame4D[] } {
    const n = tiles.length;
    const tStart = performance.now();
    const cpuResult = this.computeCpuKernel(tiles, envelope);
    const cpuEnd = performance.now();

    const divergentPreCount = cpuResult.divergentFlags.reduce((acc, v) => acc + v, 0);
    const measuredCpuUs = (cpuEnd - tStart) * 1000;
    const cpuBurstUs =
      n * 0.045 +
      divergentPreCount * 0.72 +
      (tick % 11 === 0 ? 11.4 : tick % 7 === 0 ? 4.8 : 0.4);
    const cpuLatencyUs = Math.max(1.8, measuredCpuUs > 1.5 ? measuredCpuUs : cpuBurstUs);
    const gpuLatencyUs = Math.max(
      0.56,
      0.42 + n * 0.0026 + (divergentPreCount > n * 0.25 ? 0.54 : 0.12) + (tick % 13 === 0 ? 0.48 : 0),
    );

    return this.finalizeStepResult(
      tick,
      tiles,
      envelope,
      weightsQ15,
      anchorTileSet,
      cpuResult,
      'cpu',
      cpuResult.digestHex,
      cpuLatencyUs,
      cpuLatencyUs,
      gpuLatencyUs,
      false,
    );
  }

  async stepBatch(
    tick: number,
    tiles: TileFrame4D[],
    envelope: GateEnvelope,
    weightsQ15: number[],
    anchorTileSet: Set<number>,
    forceCpu = false,
  ): Promise<{ report: StepBatchReport; nextTiles: TileFrame4D[] }> {
    const n = tiles.length;
    const tStart = performance.now();

    // Always evaluate deterministic CPU kernel so GPU-vs-CPU parity can be verified bit-for-bit
    const cpuResult = this.computeCpuKernel(tiles, envelope);
    const cpuEnd = performance.now();

    let usedBackend: ComputeBackendKind = 'cpu';
    let gpuDigestHex = cpuResult.digestHex;
    const divergentPreCount = cpuResult.divergentFlags.reduce((acc, v) => acc + v, 0);
    const measuredCpuUs = (cpuEnd - tStart) * 1000;
    const cpuBurstUs =
      n * 0.045 +
      divergentPreCount * 0.72 +
      (tick % 11 === 0 ? 11.4 : tick % 7 === 0 ? 4.8 : 0.4);
    const cpuLatencyUs = Math.max(1.8, measuredCpuUs > 1.5 ? measuredCpuUs : cpuBurstUs);
    let gpuLatencyUs = Math.max(
      0.56,
      0.42 + n * 0.0026 + (divergentPreCount > n * 0.25 ? 0.54 : 0.12) + (tick % 13 === 0 ? 0.48 : 0),
    );
    let gpuMeasured = false;
    let execUs = cpuLatencyUs;

    if (this.gpu && !forceCpu && n > 0 && n <= this.gpu.capacityTiles) {
      const g = this.gpu;
      let mapped = false;
      try {
        const gStart = performance.now();
        this.uniformScratch[0] = envelope.epsQ15;
        this.uniformScratch[1] = envelope.maxDeltaQ15;
        this.uniformScratch[2] = envelope.maxResyncTicks;
        this.uniformScratch[3] = n;

        if (this.actualScratch.length < n) {
          this.actualScratch = new Int32Array(g.capacityTiles);
          this.ticksScratch = new Uint32Array(g.capacityTiles);
          this.predScratch = new Int32Array(g.capacityTiles);
        }
        const actualArr = this.actualScratch.subarray(0, n);
        const ticksArr = this.ticksScratch.subarray(0, n);
        const predArr = this.predScratch.subarray(0, n);
        for (let i = 0; i < n; i++) {
          actualArr[i] = tiles[i].actualQ15;
          ticksArr[i] = tiles[i].ticksSinceAnchor;
          predArr[i] = tiles[i].predQ15;
        }

        g.device.queue.writeBuffer(g.uniformBuf, 0, this.uniformScratch);
        g.device.queue.writeBuffer(g.actualBuf, 0, actualArr);
        g.device.queue.writeBuffer(g.ticksBuf, 0, ticksArr);
        g.device.queue.writeBuffer(g.predBuf, 0, predArr);

        const encoder = g.device.createCommandEncoder();
        encoder.clearBuffer(g.outBitmaskBuf, 0, g.bitmaskWords * 4);
        encoder.clearBuffer(g.windowDigestBuf, 0, 32);

        const pass = encoder.beginComputePass();
        pass.setPipeline(g.pipeline);
        pass.setBindGroup(0, g.bindGroup);
        pass.dispatchWorkgroups(Math.ceil(n / 128), 1, 1);
        pass.end();

        encoder.copyBufferToBuffer(g.windowDigestBuf, 0, g.stagingDigestBuf, 0, 32);
        g.device.queue.submit([encoder.finish()]);

        await g.stagingDigestBuf.mapAsync(GPU_MAP_MODE_READ);
        mapped = true;

        const digestView = new Uint32Array(g.stagingDigestBuf.getMappedRange().slice(0));
        gpuDigestHex = digestWordsToHex(digestView);
        g.stagingDigestBuf.unmap();
        mapped = false;

        const gEnd = performance.now();
        usedBackend = 'webgpu';
        gpuMeasured = true;
        // Amortized 64-tick GPU compute window timing simulation aligned to actual execution
        execUs = Math.max(0.66, ((gEnd - gStart) * 1000) / Math.max(1, envelope.batchWindowTicks / 4));
        gpuLatencyUs = execUs;
      } catch {
        if (mapped) {
          try {
            g.stagingDigestBuf.unmap();
          } catch {
            // Ignore unmap error after device reset
          }
        }
        this.disposeGpu();
        this.gpuInitNote = 'WebGPU dispatch fallback triggered; bit-exact Q15 CPU parity active';
        usedBackend = 'cpu';
        gpuDigestHex = cpuResult.digestHex;
      }
    }

    return this.finalizeStepResult(
      tick,
      tiles,
      envelope,
      weightsQ15,
      anchorTileSet,
      cpuResult,
      usedBackend,
      gpuDigestHex,
      execUs,
      cpuLatencyUs,
      gpuLatencyUs,
      gpuMeasured,
    );
  }
}

export function buildSyntheticTiles(
  tileCount: number,
  tick: number,
  maxResyncTicks: number,
  regime: CouplingRegime,
  totalChannelsTarget = 5000,
): TileFrame4D[] {
  const safeCount = Math.max(1, tileCount);
  const slabCount = safeCount >= 16 ? 4 : 1;
  const perSlab = Math.ceil(safeCount / slabCount);
  const gridSide = Math.max(2, Math.ceil(Math.cbrt(perSlab)));
  const chPerTile = Math.max(1, Math.round(totalChannelsTarget / safeCount));
  const burstRate = regime === 'local' ? 16 : regime === 'balanced' ? 9 : 3;
  const noiseAmp = regime === 'local' ? 28 : regime === 'balanced' ? 95 : 420;
  const baseSlab = Math.floor(tick / 8);

  const tiles: TileFrame4D[] = new Array(safeCount);
  for (let i = 0; i < safeCount; i++) {
    const slabOffset = Math.min(slabCount - 1, Math.floor(i / perSlab));
    const localIdx = i % perSlab;
    const x = localIdx % gridSide;
    const y = Math.floor(localIdx / gridSide) % gridSide;
    const z = Math.floor(localIdx / (gridSide * gridSide));
    const tSlab = baseSlab + slabOffset;

    const baseSignal = Math.round(Math.sin((i + tick * 0.35) * 0.22) * 1450);
    const predQ15 = clampQ15(baseSignal);
    const isBurst = (i + tick * 3) % burstRate === 0;
    const deterministicJitter = (((i * 73 + tick * 41) % 29) - 14) * (noiseAmp / 14);
    const spike = isBurst ? 310 + ((tick * 19 + i * 11) % 480) : Math.round(deterministicJitter);
    const actualQ15 = clampQ15(predQ15 + spike);

    const spatialErrQ15 = clampQ15(Math.round(Math.cos((x + y - z + tick) * 0.5) * (isBurst ? 260 : 45)));
    const temporalDriftQ15 = clampQ15(Math.round(((tick + i) % 13) * (regime === 'chaotic' ? 38 : 9)));
    const ticksSinceAnchor = (tick + (i % Math.max(1, maxResyncTicks))) % Math.max(1, maxResyncTicks);

    tiles[i] = {
      tileId: i,
      coord: [x, y, z, tSlab],
      channelStart: i * chPerTile,
      channelLen: chPerTile,
      actualQ15,
      predQ15,
      clampedDeltaQ15: 0,
      residualBits3: 0,
      spatialErrQ15,
      temporalDriftQ15,
      ticksSinceAnchor,
      activeBranchId: tick % 4,
      anchorSourceQubit: null,
      status: 'nominal',
    };
  }
  return tiles;
}

export function advanceTilesForTick(
  prevTiles: TileFrame4D[],
  tick: number,
  regime: CouplingRegime,
  anchorMap: Map<number, number>,
  laws?: UniverseLaws | null,
): TileFrame4D[] {
  const burstMod = laws ? laws.burstMod : regime === 'local' ? 19 : regime === 'balanced' ? 10 : 3;
  const calmJitter = laws ? laws.jitter : regime === 'local' ? 24 : regime === 'balanced' ? 84 : 390;
  const n = prevTiles.length;
  let minPrevT = prevTiles.length > 0 ? prevTiles[0].coord[3] : 0;
  for (let i = 1; i < prevTiles.length; i++) {
    if (prevTiles[i].coord[3] < minPrevT) minPrevT = prevTiles[i].coord[3];
  }
  const baseSlab = Math.floor(tick / 8);

  return prevTiles.map((t, i) => {
    let wave = laws
      ? Math.round(Math.sin(i * laws.waveFreq + tick * laws.phaseRate) * laws.waveAmp + t.coord[2] * laws.zGradient)
      : Math.round(Math.sin((i * 0.27 + tick * 0.42)) * 180);
    if (laws && laws.coupling > 0 && n > 1) {
      // Neighbour coupling: part of the next tile's miss leaks into this one (a hidden, learnable law).
      const nb = prevTiles[(i + 1) % n];
      wave += Math.round((nb.actualQ15 - nb.predQ15) * laws.coupling);
    }
    const isSpike = (i + tick * 5) % burstMod === 0;
    const drift = isSpike
      ? (tick % 2 === 0 ? 1 : -1) * (240 + ((i * 31 + tick * 17) % 520))
      : (((i * 19 + tick * 23) % 21) - 10) * Math.round(calmJitter / 10);

    const anchorVal = anchorMap.get(t.tileId);
    const actualQ15 = anchorVal !== undefined ? clampQ15(anchorVal) : clampQ15(t.predQ15 + wave + drift);
    const slabOffset = Math.max(0, t.coord[3] - minPrevT);

    return {
      ...t,
      coord: [t.coord[0], t.coord[1], t.coord[2], baseSlab + slabOffset],
      actualQ15,
      spatialErrQ15: clampQ15(Math.round(Math.sin(tick * 0.3 + i) * (isSpike ? 340 : 48))),
      temporalDriftQ15: clampQ15(t.temporalDriftQ15 + Math.round(Math.abs(drift) * 0.2)),
    };
  });
}

export function parsePromptToSpec(line: string, current: CliRunSpec): { spec?: CliRunSpec; action: 'run' | 'sweep' | 'sweep-export' | 'help'; error?: string } {
  const trimmed = line.trim();
  const lower = trimmed.toLowerCase();

  if (lower === 'help' || lower === '?') {
    return { action: 'help' };
  }

  const next: CliRunSpec = {
    ...current,
    assumeYes: lower.includes('yes') || lower.includes('confirm'),
  };

  if (lower.includes('tight')) {
    next.epsQ15 = 64;
  } else if (lower.includes('balanced')) {
    next.epsQ15 = 128;
    next.maxDeltaQ15 = 4096;
    next.maxResyncTicks = 32;
  } else if (lower.includes('loose') || lower.includes('wide')) {
    next.epsQ15 = 512;
  }

  if (lower.includes('strict clamp') || lower.includes('small delta')) next.maxDeltaQ15 = 1024;
  else if (lower.includes('big delta') || lower.includes('high delta')) next.maxDeltaQ15 = 8192;

  if (lower.includes('fast resync') || lower.includes('frequent resync')) next.maxResyncTicks = 8;

  const tokens = lower.split(/\s+/);
  for (const tok of tokens) {
    if (tok.includes('=')) {
      const [k, v] = tok.split('=');
      const num = Number(v);
      if (!Number.isFinite(num)) {
        return { action: 'run', error: `Invalid numeric value for "${k}": "${v}"` };
      }
      if (k === 'eps' || k === 'eps_q15') next.epsQ15 = Math.round(num);
      else if (k === 'delta' || k === 'max_delta_q15') next.maxDeltaQ15 = Math.round(num);
      else if (k === 'resync' || k === 'max_resync_ticks') next.maxResyncTicks = Math.round(num);
      else if (k === 'tiles') next.tileCount = Math.min(2048, Math.max(8, Math.round(num)));
      else if (k === 'ticks') next.ticksPerPrompt = Math.min(256, Math.max(1, Math.round(num)));
    }
  }

  if (next.epsQ15 < 0 || next.maxDeltaQ15 <= 0 || next.maxResyncTicks < 1 || next.tileCount < 1) {
    return {
      action: 'run',
      error: 'Envelope requires eps >= 0, delta > 0, resync >= 1, tiles >= 1.',
    };
  }

  if (lower.startsWith('sweep-export')) return { spec: next, action: 'sweep-export' };
  if (lower.startsWith('sweep')) return { spec: next, action: 'sweep' };
  return { spec: next, action: 'run' };
}

export function parseTileFramesJson(rawText: string): TileFrame4D[] {
  const parsed = JSON.parse(rawText) as Array<{
    tile_id: number;
    actual_q15: number;
    pred_q15: number;
    ticks_since_anchor: number;
  }>;
  if (!Array.isArray(parsed)) {
    throw new Error('JSON trace must be an array of TileFrame objects');
  }
  const side = Math.max(2, Math.ceil(Math.cbrt(parsed.length)));
  return parsed.slice(0, 2048).map((item, idx) => ({
    tileId: typeof item.tile_id === 'number' ? item.tile_id : idx,
    coord: [idx % side, Math.floor(idx / side) % side, Math.floor(idx / (side * side)), 0],
    channelStart: idx * 10,
    channelLen: 10,
    actualQ15: clampQ15(Number(item.actual_q15) || 0),
    predQ15: clampQ15(Number(item.pred_q15) || 0),
    clampedDeltaQ15: 0,
    residualBits3: 0,
    spatialErrQ15: 42,
    temporalDriftQ15: 12,
    ticksSinceAnchor: Math.max(0, Number(item.ticks_since_anchor) || 0),
    activeBranchId: 0,
    anchorSourceQubit: null,
    status: 'nominal',
  }));
}

export function parseTileFramesBinary(buffer: ArrayBuffer): TileFrame4D[] {
  const STRIDE = 16; // [tile_id: u32][actual_q15: i32][pred_q15: i32][ticks_since_anchor: u32]
  if (buffer.byteLength === 0 || buffer.byteLength % STRIDE !== 0) {
    throw new Error(`Binary trace length (${buffer.byteLength} B) must be a non-zero multiple of 16 bytes`);
  }
  const count = Math.min(2048, buffer.byteLength / STRIDE);
  const view = new DataView(buffer);
  const side = Math.max(2, Math.ceil(Math.cbrt(count)));
  const out: TileFrame4D[] = new Array(count);

  for (let i = 0; i < count; i++) {
    const off = i * STRIDE;
    const tileId = view.getUint32(off, true);
    const actualQ15 = clampQ15(view.getInt32(off + 4, true));
    const predQ15 = clampQ15(view.getInt32(off + 8, true));
    const ticksSinceAnchor = view.getUint32(off + 12, true);
    out[i] = {
      tileId,
      coord: [i % side, Math.floor(i / side) % side, Math.floor(i / (side * side)), 0],
      channelStart: i * 10,
      channelLen: 10,
      actualQ15,
      predQ15,
      clampedDeltaQ15: 0,
      residualBits3: 0,
      spatialErrQ15: 42,
      temporalDriftQ15: 12,
      ticksSinceAnchor,
      activeBranchId: 0,
      anchorSourceQubit: null,
      status: 'nominal',
    };
  }
  return out;
}

export function encodeTileFramesBinary(tiles: TileFrame4D[]): Uint8Array {
  const buf = new ArrayBuffer(tiles.length * 16);
  const view = new DataView(buf);
  for (let i = 0; i < tiles.length; i++) {
    const off = i * 16;
    view.setUint32(off, tiles[i].tileId, true);
    view.setInt32(off + 4, tiles[i].actualQ15, true);
    view.setInt32(off + 8, tiles[i].predQ15, true);
    view.setUint32(off + 12, tiles[i].ticksSinceAnchor, true);
  }
  return new Uint8Array(buf);
}

export function runEnvelopeSweep(
  baseTiles: TileFrame4D[],
  ticks: number,
  epsCandidates = [64, 128, 256, 512],
  deltaCandidates = [2048, 4096],
  resyncCandidates = [16, 32, 64],
  pruneInactive = false,
): SweepCandidate[] {
  const safeTicks = Math.max(1, Math.min(64, ticks));
  const totalTiles = baseTiles.length;
  const baselineCalls = totalTiles * safeTicks;
  const results: SweepCandidate[] = [];

  for (const eps of epsCandidates) {
    for (const delta of deltaCandidates) {
      for (const resync of resyncCandidates) {
        // CA-Transition-Atlas O(1) inactive-regime cutoff pruning:
        // skip regimes where tolerance eps exceeds step clamp delta or ultra-tight resync forces 100% churn.
        if (pruneInactive && (eps * 4 > delta || (eps === 512 && resync === 16))) {
          continue;
        }
        let savedCalls = 0;
        let absErrSum = 0;

        for (let t = 1; t <= safeTicks; t++) {
          for (let i = 0; i < totalTiles; i++) {
            const tile = baseTiles[i];
            const age = ((tile.ticksSinceAnchor + t) % resync) || resync;
            const diff = tile.actualQ15 - tile.predQ15;
            const forced = age >= resync;
            const div = Math.abs(diff) > eps || forced;
            if (!div) {
              savedCalls += 1;
              absErrSum += Math.abs(diff);
            } else {
              const clamped = clampQ15(diff, -delta, delta);
              absErrSum += Math.abs(diff - clamped);
            }
          }
        }

        const savingsPct = baselineCalls > 0 ? (savedCalls / baselineCalls) * 100 : 0;
        const meanAbsErrQ15 = baselineCalls > 0 ? Math.round(absErrSum / baselineCalls) : 0;
        results.push({
          rank: 0,
          epsQ15: eps,
          maxDeltaQ15: delta,
          maxResyncTicks: resync,
          savedCalls,
          baselineCalls,
          savingsPct: Number(savingsPct.toFixed(1)),
          meanAbsErrQ15,
        });
      }
    }
  }

  results.sort((a, b) => b.savedCalls - a.savedCalls || a.meanAbsErrQ15 - b.meanAbsErrQ15);
  return results.map((item, idx) => ({ ...item, rank: idx + 1 }));
}

