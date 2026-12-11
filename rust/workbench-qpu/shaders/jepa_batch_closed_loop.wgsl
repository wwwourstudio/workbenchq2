// WorkBench Stage 2 ABI-Locked Dual-Variant Compute Shader — Subgroup Fast Path
// Strict 4-byte storage ABI (i32/u32), uniform-wave branchless select before subgroup ops,
// saturating Q15 arithmetic matching Rust/Wasm/Python/TS bit-for-bit, and lane-ordered
// commutative 8-word canonical digest.
enable subgroups;

struct ShardParams {
  batch_size: u32,
  dim: u32,
  eps_q15: i32,
  max_sq_err_q15: i32,
  min_margin_q15: i32,
  clamp_alpha_q15: i32,
  sub_eps_drift_cap_q15: i32,
  seed_id: u32,
};

@group(0) @binding(0) var<storage, read> params: ShardParams;
@group(0) @binding(1) var<storage, read> state_q15: array<i32>;
@group(0) @binding(2) var<storage, read> target_q15: array<i32>;
@group(0) @binding(3) var<storage, read> weights_q15: array<i32>;
@group(0) @binding(4) var<storage, read_write> sub_eps_accum_q15: array<i32>;
@group(0) @binding(5) var<storage, read_write> pred_out_q15: array<i32>;
@group(0) @binding(6) var<storage, read_write> sq_err_out_q15: array<i32>;
@group(0) @binding(7) var<storage, read_write> diverge_mask: array<atomic<u32>>;
@group(0) @binding(8) var<storage, read_write> resync_mask: array<atomic<u32>>;
@group(0) @binding(9) var<storage, read_write> digest_words: array<atomic<u32>, 8>;

const Q15_MIN: i32 = -32768;
const Q15_MAX: i32 = 32767;

fn clamp_q15(x: i32) -> i32 {
  return clamp(x, Q15_MIN, Q15_MAX);
}

fn mul_q15(a: i32, b: i32) -> i32 {
  let ca = clamp_q15(a);
  let cb = clamp_q15(b);
  // Lean-proved: ca * cb + 16384 fits strictly inside signed i32
  let prod = ca * cb + 16384;
  return clamp_q15(prod >> 15u);
}

fn clamp_step_q15(pred: i32, target: i32, alpha_q15: i32) -> i32 {
  let diff = clamp_q15(target - pred);
  let delta = mul_q15(diff, alpha_q15);
  return clamp_q15(pred + delta);
}

fn mix_u32(a: u32, b: u32) -> u32 {
  var x = a ^ (b * 2654435761u);
  x = (x ^ (x >> 16u)) * 2246822519u;
  x = (x ^ (x >> 13u)) * 3266489917u;
  return x ^ (x >> 16u);
}

@compute @workgroup_size(64, 1, 1)
fn jepa_batch_closed_loop(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(subgroup_invocation_id) sg_lane: u32,
) {
  let idx = gid.x;
  let in_bounds = idx < params.batch_size;
  let safe_idx = select(0u, idx, in_bounds);

  let s = state_q15[safe_idx];
  let tgt = target_q15[safe_idx];
  let w = weights_q15[safe_idx % max(1u, params.dim)];

  let pred_raw = mul_q15(s, w);
  let next_pred = clamp_step_q15(pred_raw, tgt, params.clamp_alpha_q15);
  let residual = clamp_q15(tgt - next_pred);
  let abs_res = select(residual, -residual, residual < 0);
  // Scaled quadratic drift metric in Q15 range: (residual^2 + 16384) >> 15
  let sq_err = clamp((residual * residual + 16384) >> 15u, 0, Q15_MAX);
  let margin = clamp_q15(Q15_MAX - abs_res);

  // Signed cumulative sub-epsilon drift integrator defeats stealth drift below eps_q15
  let prev_accum = sub_eps_accum_q15[safe_idx];
  let next_accum_raw = prev_accum + residual;
  let sub_eps_tripped = (next_accum_raw < -params.sub_eps_drift_cap_q15) ||
                        (next_accum_raw > params.sub_eps_drift_cap_q15);
  let next_accum = select(
    clamp(next_accum_raw, -params.sub_eps_drift_cap_q15, params.sub_eps_drift_cap_q15),
    0,
    sub_eps_tripped
  );

  let is_divergent = in_bounds && (abs_res > params.eps_q15);
  let needs_resync = in_bounds && (
    (sq_err > params.max_sq_err_q15) ||
    (margin < params.min_margin_q15) ||
    sub_eps_tripped
  );

  // Uniform-wave branchless bitmask aggregation before any early return
  let bit_pos = idx & 31u;
  let div_bit = select(0u, 1u << bit_pos, is_divergent);
  let res_bit = select(0u, 1u << bit_pos, needs_resync);
  let wave_div = subgroupOr(div_bit);
  let wave_res = subgroupOr(res_bit);

  // Canonical lane-indexed digest fold (order-independent across GPU/CPU/Wasm)
  let packed_state = mix_u32(bitcast<u32>(next_pred), bitcast<u32>(sq_err));
  let flags = select(0u, 1u, is_divergent) | select(0u, 2u, needs_resync);
  let lane_digest = select(
    0u,
    mix_u32(packed_state ^ flags, (idx ^ params.seed_id) + 0x9e3779b9u),
    in_bounds
  );

  if (in_bounds) {
    pred_out_q15[idx] = next_pred;
    sq_err_out_q15[idx] = sq_err;
    sub_eps_accum_q15[idx] = next_accum;
    atomicXor(&digest_words[idx & 7u], lane_digest);
  }

  // First lane of each 32-lane word commits wave mask cleanly
  if (in_bounds && ((sg_lane & 31u) == 0u || bit_pos == 0u)) {
    let word_idx = idx >> 5u;
    if (wave_div != 0u) {
      atomicOr(&diverge_mask[word_idx], wave_div);
    }
    if (wave_res != 0u) {
      atomicOr(&resync_mask[word_idx], wave_res);
    }
  }
}
