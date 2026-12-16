#!/usr/bin/env node
/**
 * Instantiates the Rust-compiled `wasm32-unknown-unknown` binary and checks every
 * `mul` and `step` vector in `artifacts/q15_conformance_v1.txt` against `wb_mul_q15`
 * and `wb_clamp_step_q15`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const wasmPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(root, 'rust/workbench-qpu/target/wasm32-unknown-unknown/release/workbench_qpu.wasm');
const vectorsPath = process.env.Q15_CONFORMANCE_FILE?.trim()
  ? path.resolve(process.env.Q15_CONFORMANCE_FILE.trim())
  : path.resolve(root, 'artifacts', 'q15_conformance_v1.txt');

const wasmBytes = fs.readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(wasmBytes, {});
const exports = instance.exports;

assert.equal(exports.wb_zvm1_magic() >>> 0, 0x314d565a, 'wb_zvm1_magic mismatch');
assert.equal(exports.wb_clamp_q15(40000, -32768, 32767), 32767);
assert.equal(exports.wb_clamp_q15(-40000, -32768, 32767), -32768);

const lines = fs
  .readFileSync(vectorsPath, 'utf-8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));

let mulCount = 0;
let stepCount = 0;
for (const l of lines) {
  if (l.startsWith('mul ')) {
    const [, a, b, expected] = l.split(/\s+/).map(Number);
    assert.equal(exports.wb_mul_q15(a, b), expected, l);
    mulCount += 1;
  } else if (l.startsWith('step ')) {
    const [, p, t, alpha, expected] = l.split(/\s+/).map(Number);
    assert.equal(exports.wb_clamp_step_q15(p, t, alpha), expected, l);
    stepCount += 1;
  }
}

assert.ok(mulCount > 2000 && stepCount > 2000);
console.log(`RUST_WASM32_CONFORMANCE_PASS | wasm=${path.basename(wasmPath)} (${wasmBytes.byteLength}B) | mul=${mulCount} | step=${stepCount}`);
