import { GateEnvelope } from '../types/workbench';
import { generateProductionArtifacts } from './leanSpecs';
import { generateKernelSource } from './freeWillAndGpuEngine';

export interface RustWorkspaceFile {
  path: string;
  language: 'toml' | 'rust' | 'lean' | 'wgsl' | 'markdown';
  content: string;
}

export function buildRustWorkspaceBundle(
  envelope: GateEnvelope,
  weightsQ15: number[],
): RustWorkspaceFile[] {
  const { leanSpec, rustSpec, wgslShader } = generateProductionArtifacts(envelope, weightsQ15);
  const dp4aCompactorWgsl = generateKernelSource('dp4a_i8x4');
  const dawnSubgroupMatrixWgsl = generateKernelSource('subgroup_matrix_f16');
  const q15TensorContractionWgsl = generateKernelSource('tensor_contraction_q15');

  const cargoToml = `[package]
name = "workbench-qpu"
version = "0.6.0"
edition = "2021"
description = "WorkBenchQ 500x Free-Will Surprisal Compactor, Zero-Copy SIMD128 & WebGPU Kernel Runtime"

[lib]
name = "workbench_qpu"
crate-type = ["cdylib", "rlib"]

[dependencies]
zerocopy = { version = "0.8", features = ["derive"] }

[profile.release]
opt-level = 3
lto = true
codegen-units = 1
panic = "abort"
`;

  const libRs = `//! WorkBenchQ 500x Free-Will Surprisal Compactor + Zero-Copy wasm32 +simd128 Core
//! Live Envelope Hash: ${envelope.envelopeHash}
#![cfg_attr(all(not(test), target_arch = "wasm32"), no_std)]

#[cfg(target_arch = "wasm32")]
use core::arch::wasm32::*;

${rustSpec}

/// 16-byte aligned packet matching \`shaders/free_will_compactor.wgsl\` bit-for-bit.
#[repr(C)]
#[derive(Copy, Clone, Debug, Default)]
pub struct FreeWillSpike {
    pub tile_id: u32,
    pub pred_q15: i32,
    pub actual_q15: i32,
    pub surprise_packed: u32,
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Default)]
pub struct Tile4DPacket {
    pub spatial_err_q15: i32,
    pub temporal_drift_q15: i32,
    pub steps_in_slab: u32,
    pub pad: u32,
}

/// Compile-time saturating Q15 surprise LUT (zero runtime branches).
pub const fn build_surprise_lut() -> [i16; 16] {
    let mut table = [0i16; 16];
    let mut i = 0;
    while i < 16 {
        let delta = (i as i32) * 256;
        table[i] = if delta > 32767 { 32767 } else { delta as i16 };
        i += 1;
    }
    table
}

pub const FREE_WILL_Q15_LUT: [i16; 16] = build_surprise_lut();

#[no_mangle]
pub extern "C" fn wb_zvm1_magic() -> u32 {
    0x314D_565A
}

/// Evaluates whether a lane stays silent (0 emitted bytes) or emits a 12B Free-Will spike
/// and adapts Q15 weight strictly inside Lean-verified bounds [-32768, 32767].
#[no_mangle]
pub extern "C" fn wb_free_will_step(
    pred_q15: i32,
    actual_q15: i32,
    fisher_anchor: u32,
    weight_q15: &mut i32,
) -> u32 {
    let residual = actual_q15.saturating_sub(pred_q15);
    let abs_res = residual.saturating_abs();
    if abs_res <= lean_spec::EPS_Q15 {
        return 0; // Known state: drop silently (0 bytes emitted)
    }
    let sign = if residual >= 0 { 1 } else { -1 };
    let damping = 1i32 + ((fisher_anchor >> 6) as i32);
    let step = (sign * abs_res.min(lean_spec::MAX_DELTA_Q15)) / (16 * damping);
    *weight_q15 = weight_q15.saturating_add(step).clamp(-32768, 32767);
    1
}

/// Portable SIMD / wasm32 +simd128 4-lane surprise residual filter
#[cfg(target_arch = "wasm32")]
#[target_feature(enable = "simd128")]
pub unsafe fn simd128_filter_residuals(pred: v128, actual: v128, eps_q15: i32) -> i32 {
    let diff = i32x4_sub(actual, pred);
    let abs_diff = i32x4_abs(diff);
    let thresh = i32x4_splat(eps_q15);
    let mask = i32x4_gt(abs_diff, thresh);
    i32x4_bitmask(mask)
}
`;

  const readmeMd = `# WorkBenchQ Free-Will Rust + wasm32 +simd128 + Dawn WGSL Bundle

## Build Zero-Copy WebAssembly SIMD128 Core
\`\`\`bash
rustup target add wasm32-unknown-unknown
RUSTFLAGS="-C target-feature=+simd128" cargo build --target wasm32-unknown-unknown --release
\`\`\`

## Included Shaders & Specs
- \`shaders/free_will_compactor.wgsl\`: \`enable subgroups;\` + \`dot4I8Packed\` stream compactor
- \`shaders/dawn_subgroup_matrix.wgsl\`: Google Dawn \`chromium_experimental_subgroup_matrix\` ML adapter
- \`shaders/q15_tensor_contract_tiled.wgsl\`: Tiled 8x8 workgroup-shared Q15 fixed-point tensor contraction shader
- \`lean/GateEnvelopeSpec.lean\`: Verified Q15 interval saturation guardrails
`;

  return [
    { path: 'rust/workbench-qpu/src/lib.rs', language: 'rust', content: libRs },
    { path: 'shaders/free_will_compactor.wgsl', language: 'wgsl', content: dp4aCompactorWgsl },
    { path: 'shaders/dawn_subgroup_matrix.wgsl', language: 'wgsl', content: dawnSubgroupMatrixWgsl },
    { path: 'shaders/q15_tensor_contract_tiled.wgsl', language: 'wgsl', content: q15TensorContractionWgsl },
    { path: 'shaders/gate_packed.wgsl', language: 'wgsl', content: wgslShader },
    { path: 'lean/GateEnvelopeSpec.lean', language: 'lean', content: leanSpec },
    { path: 'rust/workbench-qpu/Cargo.toml', language: 'toml', content: cargoToml },
    { path: 'rust/workbench-qpu/README.md', language: 'markdown', content: readmeMd },
  ];
}
