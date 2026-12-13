//! Stage 4 Rust Shard Integration Tests (strict i32_v1 validation + 409 Conflict nonce replay).

use workbench_qpu::jepa_shard_handler::{JepaShardRequest, JepaShardState};

fn sample_request(nonce: u64) -> JepaShardRequest {
    JepaShardRequest {
        q15_wire_format: "i32_v1".into(),
        domain_hash: "a".repeat(64),
        prev_window_hash: "0".repeat(64),
        window_nonce: nonce,
        seed_id: 42,
        eps_q15: 128,
        max_sq_err_q15: 16384,
        min_margin_q15: 512,
        clamp_alpha_q15: 8192,
        sub_eps_drift_cap_q15: 512,
        state_q15: vec![16384, -16384, 8192, -32768],
        target_q15: vec![16400, -16000, 8200, 32767],
        weights_q15: vec![16384, 15728, 16384, 14000],
    }
}

#[test]
fn shard_accepts_monotonic_nonce_and_rejects_replay_with_409() {
    let mut state = JepaShardState::new();
    let res1 = state.handle_jepa_shard(&sample_request(1)).expect("nonce 1 should succeed");
    assert_eq!(res1.status_code, 200);
    assert_eq!(res1.epistemic_mode, "numerical_scan");
    assert_eq!(res1.digest_hex.len(), 64);
    assert_eq!(res1.sealed_window_hash.len(), 64);

    let replay = state.handle_jepa_shard(&sample_request(1)).unwrap_err();
    assert_eq!(replay.status_code, 409);

    let stale = state.handle_jepa_shard(&sample_request(0)).unwrap_err();
    assert_eq!(stale.status_code, 409);

    // Window 2 must chain from window 1's sealed hash (SealedWindowHeader chain).
    let mut next = sample_request(2);
    next.prev_window_hash = res1.sealed_window_hash.clone();
    let res2 = state.handle_jepa_shard(&next).expect("nonce 2 should succeed");
    assert_eq!(res2.status_code, 200);
    assert_ne!(res1.sealed_window_hash, res2.sealed_window_hash);
}

#[test]
fn malformed_request_does_not_poison_nonce() {
    let mut state = JepaShardState::new();
    let mut bad = sample_request(1);
    bad.eps_q15 = 99999;
    let err = state.handle_jepa_shard(&bad).unwrap_err();
    assert_eq!(err.status_code, 400);
    assert!(state.handle_jepa_shard(&sample_request(1)).is_ok());
}
