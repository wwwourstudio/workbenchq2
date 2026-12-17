#!/usr/bin/env node
/**
 * Runs both WGSL compute shaders (`jepa_batch_closed_loop_portable.wgsl` and
 * subgroup `jepa_batch_closed_loop.wgsl` when supported by the adapter) on
 * Headless Chromium WebGPU (SwiftShader) against every `loop` vector in
 * `artifacts/q15_conformance_v1.txt`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const vectorsPath = process.env.Q15_CONFORMANCE_FILE?.trim()
  ? path.resolve(process.env.Q15_CONFORMANCE_FILE.trim())
  : path.resolve(root, 'artifacts', 'q15_conformance_v1.txt');

const portableWgsl = fs.readFileSync(
  path.resolve(root, 'rust/workbench-qpu/shaders/jepa_batch_closed_loop_portable.wgsl'),
  'utf-8',
);
const subgroupWgsl = fs.readFileSync(
  path.resolve(root, 'rust/workbench-qpu/shaders/jepa_batch_closed_loop.wgsl'),
  'utf-8',
);

const ints = (s) => (s.trim() === '' ? [] : s.split(',').map(Number));

const loopVectors = fs
  .readFileSync(vectorsPath, 'utf-8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l.startsWith('loop '))
  .map((l) => {
    const [head, state, target, weights, pred, sqErr, accum, diverge, resync, digest] = l.split('|');
    const [, seed, eps, maxSq, minMargin, alpha, cap] = head.trim().split(/\s+/).map(Number);
    return {
      seed,
      eps,
      maxSq,
      minMargin,
      alpha,
      cap,
      state: ints(state),
      target: ints(target),
      weights: ints(weights),
      expectedPred: ints(pred),
      expectedSqErr: ints(sqErr),
      expectedAccum: ints(accum),
      expectedDiverge: ints(diverge),
      expectedResync: ints(resync),
      expectedDigest: digest.trim(),
    };
  });

assert.ok(loopVectors.length >= 8, `Expected >= 8 loop conformance vectors, got ${loopVectors.length}`);

// Serve a tiny local page on 127.0.0.1 so Chromium treats it as a Secure Context
// (`window.isSecureContext === true`), which is required for `navigator.gpu` to exist.
const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><html><head><title>WGSL Conformance</title></head><body>ok</body></html>');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const pageUrl = `http://127.0.0.1:${port}/`;

const { chromium } = await import('playwright');

const launchArgs = [
  '--enable-unsafe-webgpu',
  '--enable-features=Vulkan',
  '--use-vulkan=swiftshader',
  '--enable-unsafe-swiftshader',
  '--use-angle=swiftshader',
  '--ignore-gpu-blocklist',
  '--disable-gpu-sandbox',
  '--no-sandbox',
];

let browser;
try {
  // Full Chromium (`channel: 'chromium'` -> `--headless=new`) supports Vulkan SwiftShader WebGPU
  // on Linux CI where `chromium_headless_shell` can return a null adapter.
  browser = await chromium.launch({
    headless: true,
    channel: 'chromium',
    args: launchArgs,
  });
} catch {
  browser = await chromium.launch({
    headless: true,
    args: launchArgs,
  });
}

try {
  const page = await browser.newPage();
  await page.goto(pageUrl, { waitUntil: 'domcontentloaded' });

  const result = await page.evaluate(
    async ({ portableCode, subgroupCode, vectors }) => {
      if (!window.isSecureContext) {
        return { ok: false, error: 'Page is not in a secure context; WebGPU requires localhost/HTTPS' };
      }
      if (!navigator.gpu) {
        return { ok: false, error: 'navigator.gpu is unavailable in this Chromium environment' };
      }
      // An adapter can create only one device, so each variant asks for a fresh one.
      const getAdapter = async () =>
        (await navigator.gpu.requestAdapter()) ??
        (await navigator.gpu.requestAdapter({ forceFallbackAdapter: true }));
      const adapter = await getAdapter();
      if (!adapter) {
        return { ok: false, error: 'requestAdapter() returned null (both default and fallback)' };
      }

      const requiredStorageBuffers = 10;
      if (adapter.limits.maxStorageBuffersPerShaderStage < requiredStorageBuffers) {
        return {
          ok: false,
          error: `Adapter maxStorageBuffersPerShaderStage=${adapter.limits.maxStorageBuffersPerShaderStage} < ${requiredStorageBuffers}`,
        };
      }

      const runVariant = async (variantName, shaderCode, requiredFeatures) => {
        const variantAdapter = await getAdapter();
        if (!variantAdapter) {
          throw new Error(`${variantName}: requestAdapter() returned null`);
        }
        const device = await variantAdapter.requestDevice({
          requiredFeatures,
          requiredLimits: {
            maxStorageBuffersPerShaderStage: requiredStorageBuffers,
          },
        });
        device.pushErrorScope('validation');

        const module = device.createShaderModule({ code: shaderCode });
        const compilation = await module.getCompilationInfo();
        const compileErrors = compilation.messages.filter((m) => m.type === 'error');
        if (compileErrors.length > 0) {
          throw new Error(
            `${variantName} WGSL compile failed: ${compileErrors.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join(' | ')}`,
          );
        }

        const pipeline = device.createComputePipeline({
          layout: 'auto',
          compute: { module, entryPoint: 'jepa_batch_closed_loop' },
        });

        let checked = 0;
        for (const v of vectors) {
          const n = v.state.length;
          const maskWords = Math.ceil(n / 32);

          const paramsBuf = device.createBuffer({
            size: 32,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
          });
          const paramsData = new ArrayBuffer(32);
          const pv = new DataView(paramsData);
          pv.setUint32(0, n, true);
          pv.setUint32(4, v.weights.length, true);
          pv.setInt32(8, v.eps, true);
          pv.setInt32(12, v.maxSq, true);
          pv.setInt32(16, v.minMargin, true);
          pv.setInt32(20, v.alpha, true);
          pv.setInt32(24, v.cap, true);
          pv.setUint32(28, v.seed >>> 0, true);
          device.queue.writeBuffer(paramsBuf, 0, paramsData);

          const makeStorage = (typed, usage) => {
            const byteSize = Math.max(16, typed.byteLength);
            const buf = device.createBuffer({ size: byteSize, usage });
            device.queue.writeBuffer(buf, 0, typed.buffer, typed.byteOffset, typed.byteLength);
            return buf;
          };

          const stateBuf = makeStorage(new Int32Array(v.state), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
          const targetBuf = makeStorage(new Int32Array(v.target), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
          const weightsBuf = makeStorage(new Int32Array(v.weights), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
          const accumBuf = makeStorage(
            new Int32Array(n),
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
          );
          const predBuf = makeStorage(
            new Int32Array(n),
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
          );
          const sqErrBuf = makeStorage(
            new Int32Array(n),
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
          );
          const divergeBuf = makeStorage(
            new Uint32Array(maskWords),
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
          );
          const resyncBuf = makeStorage(
            new Uint32Array(maskWords),
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
          );
          const digestBuf = makeStorage(
            new Uint32Array(8),
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
          );

          const readPred = device.createBuffer({ size: Math.max(16, n * 4), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
          const readSq = device.createBuffer({ size: Math.max(16, n * 4), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
          const readAccum = device.createBuffer({ size: Math.max(16, n * 4), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
          const readDiv = device.createBuffer({ size: Math.max(16, maskWords * 4), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
          const readRes = device.createBuffer({ size: Math.max(16, maskWords * 4), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
          const readDig = device.createBuffer({ size: 32, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

          const bindGroup = device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: paramsBuf } },
              { binding: 1, resource: { buffer: stateBuf } },
              { binding: 2, resource: { buffer: targetBuf } },
              { binding: 3, resource: { buffer: weightsBuf } },
              { binding: 4, resource: { buffer: accumBuf } },
              { binding: 5, resource: { buffer: predBuf } },
              { binding: 6, resource: { buffer: sqErrBuf } },
              { binding: 7, resource: { buffer: divergeBuf } },
              { binding: 8, resource: { buffer: resyncBuf } },
              { binding: 9, resource: { buffer: digestBuf } },
            ],
          });

          const enc = device.createCommandEncoder();
          const pass = enc.beginComputePass();
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, bindGroup);
          pass.dispatchWorkgroups(Math.ceil(n / 64));
          pass.end();

          enc.copyBufferToBuffer(predBuf, 0, readPred, 0, n * 4);
          enc.copyBufferToBuffer(sqErrBuf, 0, readSq, 0, n * 4);
          enc.copyBufferToBuffer(accumBuf, 0, readAccum, 0, n * 4);
          enc.copyBufferToBuffer(divergeBuf, 0, readDiv, 0, maskWords * 4);
          enc.copyBufferToBuffer(resyncBuf, 0, readRes, 0, maskWords * 4);
          enc.copyBufferToBuffer(digestBuf, 0, readDig, 0, 32);
          device.queue.submit([enc.finish()]);

          await Promise.all([
            readPred.mapAsync(GPUMapMode.READ),
            readSq.mapAsync(GPUMapMode.READ),
            readAccum.mapAsync(GPUMapMode.READ),
            readDiv.mapAsync(GPUMapMode.READ),
            readRes.mapAsync(GPUMapMode.READ),
            readDig.mapAsync(GPUMapMode.READ),
          ]);

          const gotPred = Array.from(new Int32Array(readPred.getMappedRange(0, n * 4)));
          const gotSq = Array.from(new Int32Array(readSq.getMappedRange(0, n * 4)));
          const gotAccum = Array.from(new Int32Array(readAccum.getMappedRange(0, n * 4)));
          const gotDiv = Array.from(new Uint32Array(readDiv.getMappedRange(0, maskWords * 4)));
          const gotRes = Array.from(new Uint32Array(readRes.getMappedRange(0, maskWords * 4)));
          const gotDigest = Array.from(new Uint32Array(readDig.getMappedRange(0, 32)))
            .map((w) => (w >>> 0).toString(16).padStart(8, '0'))
            .join('');

          for (const rb of [readPred, readSq, readAccum, readDiv, readRes, readDig]) rb.unmap();
          for (const b of [paramsBuf, stateBuf, targetBuf, weightsBuf, accumBuf, predBuf, sqErrBuf, divergeBuf, resyncBuf, digestBuf, readPred, readSq, readAccum, readDiv, readRes, readDig]) {
            b.destroy();
          }

          if (gotDigest !== v.expectedDigest) {
            throw new Error(`${variantName} seed=${v.seed} digest mismatch: got ${gotDigest}, expected ${v.expectedDigest}`);
          }
          if (JSON.stringify(gotPred) !== JSON.stringify(v.expectedPred)) {
            throw new Error(`${variantName} seed=${v.seed} pred mismatch`);
          }
          if (JSON.stringify(gotSq) !== JSON.stringify(v.expectedSqErr)) {
            throw new Error(`${variantName} seed=${v.seed} sq_err mismatch`);
          }
          if (JSON.stringify(gotAccum) !== JSON.stringify(v.expectedAccum)) {
            throw new Error(`${variantName} seed=${v.seed} accum mismatch`);
          }
          if (JSON.stringify(gotDiv) !== JSON.stringify(v.expectedDiverge)) {
            throw new Error(`${variantName} seed=${v.seed} diverge_mask mismatch`);
          }
          if (JSON.stringify(gotRes) !== JSON.stringify(v.expectedResync)) {
            throw new Error(`${variantName} seed=${v.seed} resync_mask mismatch`);
          }
          checked += 1;
        }

        const validationErr = await device.popErrorScope();
        device.destroy();
        if (validationErr) {
          throw new Error(`${variantName} WebGPU validation error: ${validationErr.message}`);
        }
        return checked;
      };

      const portableChecked = await runVariant('portable', portableCode, []);
      let subgroupChecked = 0;
      if (adapter.features.has('subgroups')) {
        subgroupChecked = await runVariant('subgroups', subgroupCode, ['subgroups']);
      }

      return {
        ok: true,
        portableChecked,
        subgroupChecked,
        subgroupsSupported: adapter.features.has('subgroups'),
      };
    },
    { portableCode: portableWgsl, subgroupCode: subgroupWgsl, vectors: loopVectors },
  );

  if (!result.ok) {
    throw new Error(result.error);
  }
  console.log(
    `WGSL_SWIFTSHADER_PASS | portable=${result.portableChecked}/${loopVectors.length} | subgroups=${result.subgroupChecked} (supported=${result.subgroupsSupported})`,
  );
} finally {
  await browser.close();
  server.close();
}
