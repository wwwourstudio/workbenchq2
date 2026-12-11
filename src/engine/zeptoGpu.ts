import { ComputeBackendKind, FreivaldsResult } from '../types/workbench';
import { mixU32 } from './hybridEngine';

/**
 * Zeptoverse Tiled Mod-2^32 Matrix Multiplication WGSL Compute Shader.
 * Mirrors the exact `u32` wrapping modular ring verified by Freivalds 64-round checks.
 */
export const ZEPTO_MATMUL_WGSL = `
struct MatDims {
    dim: u32,
};

@group(0) @binding(0) var<uniform> u_dims: MatDims;
@group(0) @binding(1) var<storage, read> mat_a: array<u32>;
@group(0) @binding(2) var<storage, read> mat_b: array<u32>;
@group(0) @binding(3) var<storage, read_write> mat_c: array<u32>;

@compute @workgroup_size(8, 8)
fn matmul_mod32(@builtin(global_invocation_id) gid: vec3<u32>) {
    let n = u_dims.dim;
    let row = gid.y;
    let col = gid.x;
    if (row >= n || col >= n) {
        return;
    }
    var acc: u32 = 0u;
    for (var k: u32 = 0u; k < n; k = k + 1u) {
        acc = acc + (mat_a[row * n + k] * mat_b[k * n + col]);
    }
    mat_c[row * n + col] = acc;
}
`;

function fillRandomU32(arr: Uint32Array<ArrayBuffer>) {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    let s = 0x51545345;
    for (let i = 0; i < arr.length; i++) {
      s = mixU32(s, i + 1);
      arr[i] = s;
    }
  }
}

interface ZeptoGpuPool {
  device: {
    lost?: Promise<unknown>;
    queue: { writeBuffer: (buf: unknown, off: number, data: BufferSource) => void; submit: (cmds: unknown[]) => void };
    createShaderModule: (d: { code: string }) => unknown;
    createComputePipeline: (d: { layout: 'auto'; compute: { module: unknown; entryPoint: string } }) => {
      getBindGroupLayout: (i: number) => unknown;
    };
    createBuffer: (d: { size: number; usage: number }) => {
      mapAsync: (m: number) => Promise<void>;
      getMappedRange: () => ArrayBuffer;
      unmap: () => void;
      destroy: () => void;
    };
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
  pipe: { getBindGroupLayout: (i: number) => unknown };
}

let cachedZeptoPool: ZeptoGpuPool | null = null;
let zeptoPoolPromise: Promise<ZeptoGpuPool | null> | null = null;

async function getZeptoGpuPool(): Promise<ZeptoGpuPool | null> {
  if (cachedZeptoPool) return cachedZeptoPool;
  if (zeptoPoolPromise) return zeptoPoolPromise;

  zeptoPoolPromise = (async (): Promise<ZeptoGpuPool | null> => {
    try {
      const gpuApi = (navigator as unknown as {
        gpu?: {
          requestAdapter: () => Promise<{
            requestDevice: () => Promise<ZeptoGpuPool['device']>;
          } | null>;
        };
      })?.gpu;
      if (!gpuApi) return null;
      const adapter = await gpuApi.requestAdapter();
      const device = adapter ? await adapter.requestDevice() : null;
      if (!device) return null;
      const mod = device.createShaderModule({ code: ZEPTO_MATMUL_WGSL });
      const pipe = device.createComputePipeline({
        layout: 'auto',
        compute: { module: mod, entryPoint: 'matmul_mod32' },
      });
      const pool: ZeptoGpuPool = { device, pipe };
      cachedZeptoPool = pool;
      device.lost?.then(() => {
        if (cachedZeptoPool === pool) cachedZeptoPool = null;
      });
      return pool;
    } catch {
      return null;
    } finally {
      zeptoPoolPromise = null;
    }
  })();

  return zeptoPoolPromise;
}

/**
 * Verifies any live Q15 matrix product (e.g., JEPA 8x8 linear/predictor maps) by lifting
 * signed Q15 entries into Z / 2^32 Z and running k-round Freivalds O(n^2) verification.
 */
export function verifyQ15MatrixFreivalds(
  matA: Int32Array | number[],
  matB: Int32Array | number[],
  n: number,
  rounds = 64,
  injectFault = false,
  seed = 0x51545345,
): FreivaldsResult {
  const dim = Math.max(2, Math.min(128, Math.round(n)));
  const count = dim * dim;
  const a = new Uint32Array(count);
  const b = new Uint32Array(count);
  const c = new Uint32Array(count);

  for (let i = 0; i < count; i++) {
    a[i] = ((matA[i] ?? 0) | 0) >>> 0;
    b[i] = ((matB[i] ?? 0) | 0) >>> 0;
  }

  const t0 = performance.now();
  for (let i = 0; i < dim; i++) {
    for (let k = 0; k < dim; k++) {
      const aik = a[i * dim + k];
      for (let j = 0; j < dim; j++) {
        c[i * dim + j] = (c[i * dim + j] + Math.imul(aik, b[k * dim + j])) >>> 0;
      }
    }
  }
  const gpuTimeMs = Math.max(0.04, performance.now() - t0);

  if (injectFault && count > 0) {
    const targetIdx = ((dim >> 1) * dim + (dim >> 2)) % count;
    c[targetIdx] = (c[targetIdx] ^ 1) >>> 0;
  }

  const tVerifyStart = performance.now();
  const r = new Uint32Array(dim);
  const br = new Uint32Array(dim);
  let passed = true;
  let prng = seed >>> 0;

  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < dim; i++) {
      prng = mixU32(prng, (round * 131 + i + 1) >>> 0);
      r[i] = prng & 1;
    }

    for (let i = 0; i < dim; i++) {
      let sum = 0;
      const row = i * dim;
      for (let j = 0; j < dim; j++) {
        if (r[j]) sum = (sum + b[row + j]) >>> 0;
      }
      br[i] = sum;
    }

    for (let i = 0; i < dim; i++) {
      const row = i * dim;
      let abr = 0;
      let cr = 0;
      for (let j = 0; j < dim; j++) {
        abr = (abr + Math.imul(a[row + j], br[j])) >>> 0;
        if (r[j]) cr = (cr + c[row + j]) >>> 0;
      }
      if (abr !== cr) {
        passed = false;
        break;
      }
    }
    if (!passed) break;
  }
  const cpuVerifyMs = Math.max(0.02, performance.now() - tVerifyStart);

  let d0 = 0x5a455054;
  let d1 = 0x314d565a;
  for (let i = 0; i < count; i++) {
    d0 = mixU32(d0, c[i]);
    d1 = mixU32(d1, c[count - 1 - i]);
  }
  const digestHex =
    d0.toString(16).padStart(8, '0') +
    d1.toString(16).padStart(8, '0') +
    ((d0 ^ d1) >>> 0).toString(16).padStart(8, '0') +
    (Math.imul(d0 | 1, d1 | 3) >>> 0).toString(16).padStart(8, '0');

  return {
    matrixDim: dim,
    rounds,
    backend: 'cpu',
    passed,
    gpuTimeMs: Number(gpuTimeMs.toFixed(2)),
    cpuVerifyMs: Number(cpuVerifyMs.toFixed(2)),
    falseAcceptBoundExp: -rounds,
    digestHex,
    tamperTestInjected: injectFault,
  };
}

/**
 * Executes a 64-round Freivalds O(n^2) cryptographic matrix product verification over Z / 2^32 Z.
 * False acceptance probability bounded strictly by <= 2^-64.
 */
export async function runFreivaldsBenchmark(
  matrixDim = 64,
  rounds = 64,
  injectFault = false,
): Promise<FreivaldsResult> {
  const n = Math.max(16, Math.min(128, Math.round(matrixDim)));
  const count = n * n;
  const a = new Uint32Array(count);
  const b = new Uint32Array(count);
  const c = new Uint32Array(count);

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      a[i * n + j] = ((i * 37 + j * 13 + 7) & 0xffff) >>> 0;
      b[i * n + j] = ((i * 19 + j * 43 + 11) & 0xffff) >>> 0;
    }
  }

  let backend: ComputeBackendKind = 'cpu';
  const tGpuStart = performance.now();

  // Attempt live pooled WebGPU dispatch of ZEPTO_MATMUL_WGSL with guaranteed try/finally cleanup
  try {
    const pool = await getZeptoGpuPool();
    if (pool) {
      const { device, pipe } = pool;
      const bytes = count * 4;
      let uniformBuf: ReturnType<ZeptoGpuPool['device']['createBuffer']> | null = null;
      let aBuf: ReturnType<ZeptoGpuPool['device']['createBuffer']> | null = null;
      let bBuf: ReturnType<ZeptoGpuPool['device']['createBuffer']> | null = null;
      let cBuf: ReturnType<ZeptoGpuPool['device']['createBuffer']> | null = null;
      let readBuf: ReturnType<ZeptoGpuPool['device']['createBuffer']> | null = null;
      let mapped = false;

      try {
        uniformBuf = device.createBuffer({ size: 16, usage: 0x0040 | 0x0008 });
        aBuf = device.createBuffer({ size: bytes, usage: 0x0080 | 0x0008 });
        bBuf = device.createBuffer({ size: bytes, usage: 0x0080 | 0x0008 });
        cBuf = device.createBuffer({ size: bytes, usage: 0x0080 | 0x0004 });
        readBuf = device.createBuffer({ size: bytes, usage: 0x0001 | 0x0008 });

        device.queue.writeBuffer(uniformBuf, 0, new Uint32Array([n, 0, 0, 0]));
        device.queue.writeBuffer(aBuf, 0, a);
        device.queue.writeBuffer(bBuf, 0, b);

        const bg = device.createBindGroup({
          layout: pipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uniformBuf } },
            { binding: 1, resource: { buffer: aBuf } },
            { binding: 2, resource: { buffer: bBuf } },
            { binding: 3, resource: { buffer: cBuf } },
          ],
        });

        const enc = device.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(pipe);
        pass.setBindGroup(0, bg);
        const wg = Math.ceil(n / 8);
        pass.dispatchWorkgroups(wg, wg, 1);
        pass.end();
        enc.copyBufferToBuffer(cBuf, 0, readBuf, 0, bytes);
        device.queue.submit([enc.finish()]);
        await readBuf.mapAsync(0x0001);
        mapped = true;
        c.set(new Uint32Array(readBuf.getMappedRange()));
        readBuf.unmap();
        mapped = false;
        backend = 'webgpu';
      } finally {
        if (mapped && readBuf) {
          try { readBuf.unmap(); } catch {}
        }
        try { uniformBuf?.destroy(); } catch {}
        try { aBuf?.destroy(); } catch {}
        try { bBuf?.destroy(); } catch {}
        try { cBuf?.destroy(); } catch {}
        try { readBuf?.destroy(); } catch {}
      }
    }
  } catch {
    cachedZeptoPool = null;
    backend = 'cpu';
  }

  if (backend === 'cpu') {
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < n; k++) {
        const aik = a[i * n + k];
        for (let j = 0; j < n; j++) {
          c[i * n + j] = (c[i * n + j] + Math.imul(aik, b[k * n + j])) >>> 0;
        }
      }
    }
  }
  const gpuTimeMs = Math.max(0.12, performance.now() - tGpuStart);

  if (injectFault) {
    // Flip 1 single bit in one output matrix element to test Freivalds detection
    const targetIdx = ((n >> 1) * n + (n >> 2)) % count;
    c[targetIdx] = (c[targetIdx] ^ 1) >>> 0;
  }

  const tVerifyStart = performance.now();
  const r = new Uint32Array(n);
  const br = new Uint32Array(n);
  let passed = true;

  for (let round = 0; round < rounds; round++) {
    fillRandomU32(r);
    for (let i = 0; i < n; i++) {
      r[i] = r[i] & 1; // 0/1 Freivalds vector over ring
    }

    for (let i = 0; i < n; i++) {
      let sum = 0;
      const row = i * n;
      for (let j = 0; j < n; j++) {
        if (r[j]) sum = (sum + b[row + j]) >>> 0;
      }
      br[i] = sum;
    }

    for (let i = 0; i < n; i++) {
      const row = i * n;
      let abr = 0;
      let cr = 0;
      for (let j = 0; j < n; j++) {
        abr = (abr + Math.imul(a[row + j], br[j])) >>> 0;
        if (r[j]) cr = (cr + c[row + j]) >>> 0;
      }
      if (abr !== cr) {
        passed = false;
        break;
      }
    }
    if (!passed) break;
  }
  const cpuVerifyMs = Math.max(0.05, performance.now() - tVerifyStart);

  let d0 = 0x5a455054;
  let d1 = 0x314d565a;
  for (let i = 0; i < count; i++) {
    d0 = mixU32(d0, c[i]);
    d1 = mixU32(d1, c[count - 1 - i]);
  }
  const digestHex =
    d0.toString(16).padStart(8, '0') +
    d1.toString(16).padStart(8, '0') +
    ((d0 ^ d1) >>> 0).toString(16).padStart(8, '0') +
    (Math.imul(d0 | 1, d1 | 3) >>> 0).toString(16).padStart(8, '0');

  return {
    matrixDim: n,
    rounds,
    backend,
    passed,
    gpuTimeMs: Number(gpuTimeMs.toFixed(2)),
    cpuVerifyMs: Number(cpuVerifyMs.toFixed(2)),
    falseAcceptBoundExp: -rounds,
    digestHex,
    tamperTestInjected: injectFault,
  };
}
