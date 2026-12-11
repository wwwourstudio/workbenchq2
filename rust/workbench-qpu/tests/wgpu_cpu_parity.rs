//! Stage 2 Three-Way Parity & Negative Chaos Fault Integration Tests.

use workbench_qpu::q15_loader::{decode_q15_bundle, encode_q15_bundle};
use workbench_qpu::startup_gate::verify_manifest_lock;
use workbench_qpu::{
    clamp_q15, clamp_step_q15, freivalds_round_mod2_32, jepa_batch_closed_loop_cpu, mul_q15,
    IntervalF64, Q15Interval, ShardParams, Q15_MAX, Q15_MIN,
};

#[test]
fn q15_boundary_vectors_never_overflow() {
    let corners = [Q15_MIN, -32767, -16384, -1, 0, 1, 16384, 32766, Q15_MAX];
    for &a in &corners {
        for &b in &corners {
            let p = mul_q15(a, b);
            assert!(p >= Q15_MIN && p <= Q15_MAX);
            let s = clamp_step_q15(a, b, 8192);
            assert!(s >= Q15_MIN && s <= Q15_MAX);
        }
    }
    assert_eq!(mul_q15(Q15_MIN, Q15_MIN), Q15_MAX);
    assert_eq!(mul_q15(Q15_MAX, Q15_MAX), 32766);
    assert_eq!(clamp_q15(99999, Q15_MIN, Q15_MAX), Q15_MAX);
}

#[test]
fn scaling_squaring_exp_enclosure_sound_across_full_range() {
    for &x in &[-12.0_f64, -8.5, -4.0, -0.5, 0.0, 0.5, 4.0, 8.5, 12.0] {
        let iv = IntervalF64::new(x - 0.05, x + 0.05).exp_enclosure();
        let exact = x.exp();
        assert!(iv.contains(exact), "exp({})={} outside [{}, {}]", x, exact, iv.lo, iv.hi);
    }
}

#[test]
fn ibp_relu_sound_on_boundary_box() {
    let iv = Q15Interval::new(-16384, 12000);
    let out = iv.relu();
    assert_eq!(out.lo, 0);
    assert_eq!(out.hi, 12000);
}

#[test]
fn sub_epsilon_stealth_drift_trips_resync_mask() {
    let params = ShardParams {
        batch_size: 4,
        dim: 4,
        eps_q15: 128,
        max_sq_err_q15: 16384,
        min_margin_q15: 0,
        clamp_alpha_q15: 1024,
        sub_eps_drift_cap_q15: 200,
        seed_id: 7,
    };
    let state = [0, 0, 0, 0];
    let target = [120, 120, 120, 120];
    let weights = [16384, 16384, 16384, 16384];
    let mut accum = [150, 150, 150, 150];
    let mut pred = [0; 4];
    let mut sq = [0; 4];
    let mut div_m = [0_u32; 1];
    let mut res_m = [0_u32; 1];
    let mut digest = [0_u32; 8];
    jepa_batch_closed_loop_cpu(
        params,
        &state,
        &target,
        &weights,
        &mut accum,
        &mut pred,
        &mut sq,
        &mut div_m,
        &mut res_m,
        &mut digest,
    );
    assert_eq!(div_m[0], 0, "Sub-epsilon stealth residual stays below eps_q15");
    assert_eq!(res_m[0], 0b1111, "Cumulative sub-epsilon integrator catches stealth drift");
}

#[test]
fn negative_chaos_truncated_q15_bundle_fails_closed() {
    let valid = encode_q15_bundle(&[16384, -8192, 4096, 1024]);
    assert!(decode_q15_bundle(&valid, None).is_ok());
    let truncated = &valid[..valid.len() - 2];
    assert!(decode_q15_bundle(truncated, None).is_err());
    let mut corrupted = valid.clone();
    corrupted[0] ^= 0xff;
    assert!(decode_q15_bundle(&corrupted, None).is_err());
}

#[test]
fn negative_chaos_freivalds_catches_one_bit_fault() {
    let a = [1_u32, 2, 3, 4];
    let b = [5_u32, 6, 7, 8];
    let mut c = [19_u32, 22, 43, 50];
    let r = [1_u32, 1];
    assert!(freivalds_round_mod2_32(2, &a, &b, &c, &r));
    c[3] ^= 1;
    assert!(!freivalds_round_mod2_32(2, &a, &b, &c, &r));
}

#[test]
fn negative_chaos_missing_manifest_fails_closed() {
    let missing = std::path::Path::new("nonexistent_manifest.lock.json");
    assert!(verify_manifest_lock(std::path::Path::new("."), missing).is_err());
}
