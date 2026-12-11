// WorkBench Stage 2 ABI-Locked Dual-Variant Compute Shader — Portable Workgroup Fallback
// Bit-exact twin of `jepa_batch_closed_loop.wgsl` using `var<workgroup>` binary-tree reduction
// with zero subgroup extension requirement.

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

var<workgroup> wg_div_bits: array<u32, 64>;
var<workgroup> wg_res_bits: array<u32, 64>;

const Q15_MIN: i32 = -32768;
const Q15_MAX: i32 = 32767;

fn clamp_q15(x: i32) -> i32 {
  return clamp(x, Q15_MIN, Q15_MAX);
}

fn mul_q15(a: i32, b: i32) -> i32 {
  let ca = clamp_q15(a);
  let cb = clamp_q15(b);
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
  @builtin(local_invocation_index) lid: u32,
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
  let sq_err = clamp((residual * residual + 16384) >> 15u, 0, Q15_MAX);
  let margin = clamp_q15(Q15_MAX - abs_res);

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

  let bit_pos = idx & 31u;
  wg_div_bits[lid] = select(0u, 1u << bit_pos, is_divergent);
  wg_res_bits[lid] = select(0u, 1u << bit_pos, needs_resync);
  workgroupBarrier();

  // Binary-tree OR reduction per 32-lane half-workgroup
  var stride: u32 = 16u;
  loop {
    if (stride == 0u) { break; }
    if ((lid & 31u) < stride) {
      wg_div_bits[lid] = wg_div_bits[lid] | wg_div_bits[lid + stride];
      wg_res_bits[lid] = wg_res_bits[lid] | wg_res_bits[lid + stride];
    }
    workgroupBarrier();
    stride = stride >> 1u;
  }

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

  if (in_bounds && (lid & 31u) == 0u) {
    let word_idx = idx >> 5u;
    if (wg_div_bits[lid] != 0u) {
      atomicOr(&diverge_mask[word_idx], wg_div_bits[lid]);
    }
    if (wg_res_bits[lid] != 0u) {
      atomicOr(&resync_mask[word_idx], wg_res_bits[lid]);
    }
  }
}
