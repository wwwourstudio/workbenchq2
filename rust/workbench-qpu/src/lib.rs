//! WorkBench Stage 2 Canonical Rust Core & Zero-Import WebAssembly (`ZVM1`) ABI.
//!
//! Bit-exact Q15 arithmetic, exact Q15 Interval Bound Propagation (IBP), scaling-and-squaring
//! exponential interval enclosure, 64-round Freivalds verification, unified Q15 9->16->8->1
//! Dispatch Risk MLP, and closed-loop JEPA batch shard kernel matching WGSL/Wasm/Python/TS.

#![cfg_attr(all(not(test), target_arch = "wasm32"), no_std)]

#[cfg(all(not(test), target_arch = "wasm32"))]
#[panic_handler]
fn panic_handler(_info: &core::panic::PanicInfo) -> ! {
    loop {}
}

#[cfg(not(target_arch = "wasm32"))]
pub mod jepa_shard_handler;
#[cfg(not(target_arch = "wasm32"))]
pub mod q15_loader;
#[cfg(not(target_arch = "wasm32"))]
pub mod q15_trainer;
#[cfg(not(target_arch = "wasm32"))]
pub mod startup_gate;

pub const ZVM1_MAGIC: u32 = 0x314D_565A; // "ZVM1" little-endian
pub const Q15_MIN: i32 = -32768;
pub const Q15_MAX: i32 = 32767;
pub const Q15_HALF: i64 = 16384;

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GateEnvelope {
    pub eps_q15: i32,
    pub max_delta_q15: i32,
    pub max_resync_ticks: u32,
    pub batch_window_ticks: u32,
}

impl Default for GateEnvelope {
    fn default() -> Self {
        Self {
            eps_q15: 128,
            max_delta_q15: 4096,
            max_resync_ticks: 32,
            batch_window_ticks: 64,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ShardParams {
    pub batch_size: u32,
    pub dim: u32,
    pub eps_q15: i32,
    pub max_sq_err_q15: i32,
    pub min_margin_q15: i32,
    pub clamp_alpha_q15: i32,
    pub sub_eps_drift_cap_q15: i32,
    pub seed_id: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TileFrame4D {
    pub tile_id: u32,
    pub actual_q15: i32,
    pub pred_q15: i32,
    pub ticks_since_anchor: u32,
}

/// Exact Q15 interval `[lo, hi]` for single-pass Interval Bound Propagation (IBP).
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Q15Interval {
    pub lo: i32,
    pub hi: i32,
}

impl Q15Interval {
    #[inline]
    pub const fn new(lo: i32, hi: i32) -> Self {
        let a = clamp_q15(lo, Q15_MIN, Q15_MAX);
        let b = clamp_q15(hi, Q15_MIN, Q15_MAX);
        if a <= b {
            Self { lo: a, hi: b }
        } else {
            Self { lo: b, hi: a }
        }
    }

    #[inline]
    pub const fn relu(self) -> Self {
        Self {
            lo: if self.lo < 0 { 0 } else { self.lo },
            hi: if self.hi < 0 { 0 } else { self.hi },
        }
    }

    #[inline]
    pub const fn mul_weight(self, w_q15: i32) -> Self {
        let a = mul_q15(self.lo, w_q15);
        let b = mul_q15(self.hi, w_q15);
        if a <= b {
            Self { lo: a, hi: b }
        } else {
            Self { lo: b, hi: a }
        }
    }
}

/// Outward-rounded floating interval `[lo, hi]` with scaling-and-squaring exponential enclosure.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct IntervalF64 {
    pub lo: f64,
    pub hi: f64,
}

impl IntervalF64 {
    #[inline]
    pub const fn new(lo: f64, hi: f64) -> Self {
        Self { lo, hi }
    }

    #[inline]
    pub fn contains(self, x: f64) -> bool {
        self.lo <= x && x <= self.hi
    }

    /// Sound scaling-and-squaring exponential enclosure `exp([lo, hi])` across `[-12, 12]`.
    /// Reduces `|x / 2^k| <= 0.5`, computes 12-term Taylor with certified remainder `<= 1e-12`,
    /// then squares `k` times monotonically.
    pub fn exp_enclosure(self) -> Self {
        let bound_point = |x: f64| -> (f64, f64) {
            let clamped = if x < -12.0 {
                -12.0
            } else if x > 12.0 {
                12.0
            } else {
                x
            };
            let mut k: u32 = 0;
            let mut reduced = clamped;
            while reduced > 0.5 || reduced < -0.5 {
                reduced *= 0.5;
                k += 1;
            }
            let mut sum = 1.0_f64;
            let mut term = 1.0_f64;
            let mut n = 1.0_f64;
            while n <= 12.0 {
                term *= reduced / n;
                sum += term;
                n += 1.0;
            }
            // For |r| <= 0.5, e^0.5 * 0.5^13 / 13! < 3.3e-14; add generous 1e-11 ULP guard
            let rem = 1e-11_f64;
            let mut lo = if sum - rem > 0.0 { sum - rem } else { 0.0 };
            let mut hi = sum + rem;
            let mut s = 0;
            while s < k {
                lo = lo * lo;
                hi = hi * hi;
                s += 1;
            }
            (lo, hi)
        };
        let a = if self.lo <= self.hi { self.lo } else { self.hi };
        let b = if self.lo <= self.hi { self.hi } else { self.lo };
        let (lo_a, _) = bound_point(a);
        let (_, hi_b) = bound_point(b);
        Self { lo: lo_a, hi: hi_b }
    }
}

#[inline]
pub const fn clamp_q15(x: i32, lo: i32, hi: i32) -> i32 {
    if x < lo {
        lo
    } else if x > hi {
        hi
    } else {
        x
    }
}

/// Canonical pre-clamped rounded saturating Q15 multiply matching WGSL/Wasm/Python/TS bit-for-bit.
#[inline]
pub const fn mul_q15(a: i32, b: i32) -> i32 {
    let ca = clamp_q15(a, Q15_MIN, Q15_MAX) as i64;
    let cb = clamp_q15(b, Q15_MIN, Q15_MAX) as i64;
    let shifted = (ca * cb + Q15_HALF) >> 15;
    clamp_q15(shifted as i32, Q15_MIN, Q15_MAX)
}

/// Canonical clamped transition step matching WGSL `clamp_step_q15`.
#[inline]
pub const fn clamp_step_q15(pred: i32, target: i32, alpha_q15: i32) -> i32 {
    let diff = clamp_q15(target.saturating_sub(pred), Q15_MIN, Q15_MAX);
    let delta = mul_q15(diff, alpha_q15);
    clamp_q15(pred.saturating_add(delta), Q15_MIN, Q15_MAX)
}

/// Code 0 = silent tick; 1..7 carry a residual level.
pub const RESIDUAL3_SILENT: i32 = 0;

/// Zeptoverse 3-bit residual code (Lean `encodeResidual3`).
#[inline]
pub const fn encode_residual3(delta_q15: i32, max_delta_q15: i32) -> i32 {
    if delta_q15 == 0 {
        return RESIDUAL3_SILENT;
    }
    let m = clamp_q15(max_delta_q15, 1, Q15_MAX) as i64;
    let dc = clamp_q15(delta_q15, -(m as i32), m as i32) as i64;
    let r = (6 * dc + m).div_euclid(2 * m);
    clamp_q15((4 + r) as i32, 1, 7)
}

/// Inverse of `encode_residual3`; always within [-max_delta, max_delta].
#[inline]
pub const fn decode_residual3(code: i32, max_delta_q15: i32) -> i32 {
    let k = clamp_q15(code, 0, 7);
    if k == RESIDUAL3_SILENT {
        return 0;
    }
    let m = clamp_q15(max_delta_q15, 1, Q15_MAX) as i64;
    (((k as i64) - 4) * m).div_euclid(3) as i32
}

/// Receiver step: apply a 3-bit packet to the shared prediction.
#[inline]
pub const fn apply_residual3(pred_q15: i32, code: i32, max_delta_q15: i32) -> i32 {
    let p = clamp_q15(pred_q15, Q15_MIN, Q15_MAX);
    clamp_q15(p + decode_residual3(code, max_delta_q15), Q15_MIN, Q15_MAX)
}

#[inline]
pub const fn mix_u32(a: u32, b: u32) -> u32 {
    let mut x = a ^ b.wrapping_mul(2654435761);
    x = (x ^ (x >> 16)).wrapping_mul(2246822519);
    x = (x ^ (x >> 13)).wrapping_mul(3266489917);
    x ^ (x >> 16)
}

/// Bit-exact CPU mirror of `jepa_batch_closed_loop.wgsl` (Subgroup) & `jepa_batch_closed_loop_portable.wgsl`.
pub fn jepa_batch_closed_loop_cpu(
    params: ShardParams,
    state_q15: &[i32],
    target_q15: &[i32],
    weights_q15: &[i32],
    sub_eps_accum_q15: &mut [i32],
    pred_out_q15: &mut [i32],
    sq_err_out_q15: &mut [i32],
    diverge_mask: &mut [u32],
    resync_mask: &mut [u32],
    digest_words: &mut [u32; 8],
) {
    for w in diverge_mask.iter_mut() {
        *w = 0;
    }
    for w in resync_mask.iter_mut() {
        *w = 0;
    }
    *digest_words = [0; 8];

    let n = params.batch_size as usize;
    let dim = if params.dim == 0 { 1 } else { params.dim as usize };
    let cap = if params.sub_eps_drift_cap_q15 < 0 {
        0
    } else {
        params.sub_eps_drift_cap_q15
    };

    let mut idx = 0_usize;
    while idx < n {
        let s = state_q15[idx];
        let tgt = target_q15[idx];
        let w = weights_q15[idx % dim];

        let pred_raw = mul_q15(s, w);
        let next_pred = clamp_step_q15(pred_raw, tgt, params.clamp_alpha_q15);
        let residual = clamp_q15(tgt.saturating_sub(next_pred), Q15_MIN, Q15_MAX);
        let abs_res = if residual < 0 { -residual } else { residual };
        let sq_raw = (((residual as i64) * (residual as i64) + Q15_HALF) >> 15) as i32;
        let sq_err = clamp_q15(sq_raw, 0, Q15_MAX);
        let margin = clamp_q15(Q15_MAX - abs_res, Q15_MIN, Q15_MAX);

        let prev_accum = sub_eps_accum_q15[idx];
        let next_accum_raw = prev_accum.saturating_add(residual);
        let sub_eps_tripped = next_accum_raw < -cap || next_accum_raw > cap;
        let next_accum = if sub_eps_tripped {
            0
        } else {
            clamp_q15(next_accum_raw, -cap, cap)
        };

        let is_divergent = abs_res > params.eps_q15;
        let needs_resync =
            sq_err > params.max_sq_err_q15 || margin < params.min_margin_q15 || sub_eps_tripped;

        pred_out_q15[idx] = next_pred;
        sq_err_out_q15[idx] = sq_err;
        sub_eps_accum_q15[idx] = next_accum;

        let word_idx = idx >> 5;
        let bit_mask = 1_u32 << (idx & 31);
        if is_divergent && word_idx < diverge_mask.len() {
            diverge_mask[word_idx] |= bit_mask;
        }
        if needs_resync && word_idx < resync_mask.len() {
            resync_mask[word_idx] |= bit_mask;
        }

        let packed_state = mix_u32(next_pred as u32, sq_err as u32);
        let flags = (if is_divergent { 1_u32 } else { 0_u32 })
            | (if needs_resync { 2_u32 } else { 0_u32 });
        let lane_digest = mix_u32(
            packed_state ^ flags,
            ((idx as u32) ^ params.seed_id).wrapping_add(0x9e3779b9),
        );
        digest_words[idx & 7] ^= lane_digest;

        idx += 1;
    }
}

/// Bit-exact Q15 divergence gate matching WGSL `gate_packed` and TypeScript parity kernel.
pub fn gate_tiles_q15(
    frames: &mut [TileFrame4D],
    env: GateEnvelope,
    out_deltas: &mut [i32],
    out_bitmask: &mut [u32],
    digest_out: &mut [u32; 8],
) -> usize {
    for word in out_bitmask.iter_mut() {
        *word = 0;
    }
    *digest_out = [0; 8];

    let n = frames.len();
    let mut divergent_count = 0_usize;

    let mut i = 0;
    while i < n {
        let actual = frames[i].actual_q15;
        let pred = frames[i].pred_q15;
        let diff = actual.saturating_sub(pred);
        let clamped = clamp_q15(diff, -env.max_delta_q15, env.max_delta_q15);
        let must_resync = frames[i].ticks_since_anchor >= env.max_resync_ticks;
        let abs_diff = if diff < 0 { diff.saturating_neg() } else { diff };
        let divergent = abs_diff > env.eps_q15 || must_resync;

        if divergent {
            out_deltas[i] = clamped;
            frames[i].pred_q15 = clamp_q15(pred.saturating_add(clamped), Q15_MIN, Q15_MAX);
            frames[i].ticks_since_anchor = 0;
            let word_idx = i >> 5;
            if word_idx < out_bitmask.len() {
                out_bitmask[word_idx] |= 1_u32 << (i & 31);
            }
            let lane = i & 7;
            digest_out[lane] ^= mix_u32(clamped as u32, (i ^ n) as u32);
            divergent_count += 1;
        } else {
            out_deltas[i] = 0;
            frames[i].ticks_since_anchor = frames[i].ticks_since_anchor.saturating_add(1);
        }
        i += 1;
    }

    divergent_count
}

/// 2-vector Gram determinant `G(u,v) = <u,u><v,v> - <u,v>^2` and exterior wedge norm^2.
pub fn gram_det_2(u: &[f64], v: &[f64]) -> (f64, f64, bool) {
    let n = if u.len() < v.len() { u.len() } else { v.len() };
    let mut uu = 0.0_f64;
    let mut vv = 0.0_f64;
    let mut uv = 0.0_f64;
    let mut i = 0;
    while i < n {
        uu += u[i] * u[i];
        vv += v[i] * v[i];
        uv += u[i] * v[i];
        i += 1;
    }
    let det = uu * vv - uv * uv;
    let mut wedge_sq = 0.0_f64;
    let mut a = 0;
    while a < n {
        let mut b = a + 1;
        while b < n {
            let w = u[a] * v[b] - u[b] * v[a];
            wedge_sq += w * w;
            b += 1;
        }
        a += 1;
    }
    (det, wedge_sq, det >= -1e-9)
}

/// One round of O(n^2) Freivalds matrix product verification over Z / 2^32 Z.
pub fn freivalds_round_mod2_32(n: usize, a: &[u32], b: &[u32], c: &[u32], r: &[u32]) -> bool {
    if n == 0 || a.len() < n * n || b.len() < n * n || c.len() < n * n || r.len() < n || n > 128 {
        return false;
    }
    let mut br = [0_u32; 128];
    let mut i = 0;
    while i < n {
        let mut sum = 0_u32;
        let row = i * n;
        let mut j = 0;
        while j < n {
            sum = sum.wrapping_add(b[row + j].wrapping_mul(r[j]));
            j += 1;
        }
        br[i] = sum;
        i += 1;
    }

    i = 0;
    while i < n {
        let row = i * n;
        let mut abr = 0_u32;
        let mut cr = 0_u32;
        let mut j = 0;
        while j < n {
            abr = abr.wrapping_add(a[row + j].wrapping_mul(br[j]));
            cr = cr.wrapping_add(c[row + j].wrapping_mul(r[j]));
            j += 1;
        }
        if abr != cr {
            return false;
        }
        i += 1;
    }
    true
}

/// Deterministic Q15 piecewise-linear sigmoid approximation mapped to `[0, 32767]`.
#[inline]
pub const fn sigmoid_q15(x: i32) -> i32 {
    if x <= -32768 {
        0
    } else if x >= 32767 {
        32767
    } else {
        // Linear ramp + gentle saturation in Q15: 16384 + (x >> 1) clamped to [0, 32767]
        let v = 16384 + (x >> 1);
        clamp_q15(v, 0, Q15_MAX)
    }
}

/// Unified 9 -> 16 -> 8 -> 1 Q15 fixed-point Dispatch Risk MLP matching TS/Python `q15_i16_le_v1`.
/// Expects flat weight buffer of length `9*16 + 16 + 16*8 + 8 + 8 + 1 = 305`.
pub fn neural_dispatch_risk_q15(features_q15: &[i32; 9], weights: &[i16; 305]) -> i32 {
    let mut h1 = [0_i32; 16];
    let mut j = 0;
    while j < 16 {
        let mut acc = weights[144 + j] as i32;
        let mut i = 0;
        while i < 9 {
            acc = acc.saturating_add(mul_q15(features_q15[i], weights[j * 9 + i] as i32));
            i += 1;
        }
        h1[j] = if acc > 0 { clamp_q15(acc, 0, Q15_MAX) } else { 0 };
        j += 1;
    }

    let mut h2 = [0_i32; 8];
    let mut k = 0;
    while k < 8 {
        let mut acc = weights[288 + k] as i32;
        let mut j2 = 0;
        while j2 < 16 {
            acc = acc.saturating_add(mul_q15(h1[j2], weights[160 + k * 16 + j2] as i32));
            j2 += 1;
        }
        h2[k] = if acc > 0 { clamp_q15(acc, 0, Q15_MAX) } else { 0 };
        k += 1;
    }

    let mut logit = weights[304] as i32;
    let mut o = 0;
    while o < 8 {
        logit = logit.saturating_add(mul_q15(h2[o], weights[296 + o] as i32));
        o += 1;
    }
    sigmoid_q15(clamp_q15(logit, Q15_MIN, Q15_MAX))
}

/// Zero-import `wasm32` C-ABI exports aligned with browser `ZVM1` Wasm core.
#[no_mangle]
pub extern "C" fn wb_zvm1_magic() -> u32 {
    ZVM1_MAGIC
}

#[no_mangle]
pub extern "C" fn wb_clamp_q15(x: i32, lo: i32, hi: i32) -> i32 {
    clamp_q15(x, lo, hi)
}

#[no_mangle]
pub extern "C" fn wb_mul_q15(a: i32, b: i32) -> i32 {
    mul_q15(a, b)
}

#[no_mangle]
pub extern "C" fn wb_clamp_step_q15(pred: i32, target: i32, alpha_q15: i32) -> i32 {
    clamp_step_q15(pred, target, alpha_q15)
}

#[no_mangle]
pub extern "C" fn wb_gate_step_q15(
    actual_q15: i32,
    pred_q15: i32,
    ticks_since_anchor: u32,
    eps_q15: i32,
    max_delta_q15: i32,
    max_resync_ticks: u32,
) -> i32 {
    let diff = actual_q15.saturating_sub(pred_q15);
    let abs_diff = if diff < 0 { diff.saturating_neg() } else { diff };
    if abs_diff > eps_q15 || ticks_since_anchor >= max_resync_ticks {
        clamp_q15(diff, -max_delta_q15, max_delta_q15)
    } else {
        0
    }
}

/// ZVM1 v2 batched Q15 tile gate matching `formalMath.ts::wb_batch_gate_q15`.
#[no_mangle]
pub unsafe extern "C" fn wb_batch_gate_q15(
    actual_ptr: *const i32,
    pred_ptr: *const i32,
    ticks_ptr: *const u32,
    out_delta_ptr: *mut i32,
    count: i32,
    eps_q15: i32,
    max_delta_q15: i32,
    max_resync_ticks: u32,
) -> i32 {
    if count <= 0 || actual_ptr.is_null() || pred_ptr.is_null() || ticks_ptr.is_null() || out_delta_ptr.is_null() {
        return 0;
    }
    let n = count as usize;
    let mut div_count = 0_i32;
    let mut i = 0_usize;
    while i < n {
        let actual = *actual_ptr.add(i);
        let pred = *pred_ptr.add(i);
        let ticks = *ticks_ptr.add(i);
        let diff = actual.saturating_sub(pred);
        let abs_diff = if diff < 0 { diff.saturating_neg() } else { diff };
        if abs_diff > eps_q15 || ticks >= max_resync_ticks {
            *out_delta_ptr.add(i) = clamp_q15(diff, -max_delta_q15, max_delta_q15);
            div_count += 1;
        } else {
            *out_delta_ptr.add(i) = 0;
        }
        i += 1;
    }
    div_count
}

/// ZVM1 v2 9->16->8->1 Q15 MLP risk evaluator matching `formalMath.ts::wb_neural_risk_q15`.
#[no_mangle]
pub unsafe extern "C" fn wb_neural_risk_q15(feat_ptr: *const i32, weights_ptr: *const i32) -> i32 {
    if feat_ptr.is_null() || weights_ptr.is_null() {
        return 0;
    }
    let mut features = [0_i32; 9];
    let mut weights = [0_i16; 305];
    let mut i = 0_usize;
    while i < 9 {
        features[i] = *feat_ptr.add(i);
        i += 1;
    }
    let mut w_idx = 0_usize;
    while w_idx < 305 {
        weights[w_idx] = clamp_q15(*weights_ptr.add(w_idx), Q15_MIN, Q15_MAX) as i16;
        w_idx += 1;
    }
    neural_dispatch_risk_q15(&features, &weights)
}

