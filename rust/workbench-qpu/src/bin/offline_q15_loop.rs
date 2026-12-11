//! Stage 2 Offline Closed-Loop Q15 CLI Runner & Startup Manifest Gate.

use std::path::Path;
use workbench_qpu::jepa_shard_handler::{JepaShardRequest, JepaShardState};
use workbench_qpu::q15_loader::load_q15_bundle_from_disk;
use workbench_qpu::startup_gate::verify_manifest_lock;

fn main() {
    let root = Path::new(".");
    let manifest_path = root.join("manifest.lock.json");
    if manifest_path.exists() {
        match verify_manifest_lock(root, &manifest_path) {
            Ok(n) => println!("manifest.lock.json verified ({} artifacts)", n),
            Err(err) => {
                eprintln!("FAIL-CLOSED manifest verification error: {}", err);
                std::process::exit(2);
            }
        }
    }

    let weights: Vec<i32> = match load_q15_bundle_from_disk(&root.join("artifacts/q15_i16_le_v1.bin"), None) {
        Ok(bundle) => bundle.weights.iter().take(8).map(|&w| w as i32).collect(),
        Err(_) => vec![16384, 15728, 16384, 14000, 15200, 16900, 14100, 15800],
    };

    let mut state = JepaShardState::new();
    let req = JepaShardRequest {
        q15_wire_format: "i32_v1".into(),
        domain_hash: "0".repeat(64),
        prev_window_hash: "0".repeat(64),
        window_nonce: 1,
        seed_id: 1337,
        eps_q15: 128,
        max_sq_err_q15: 16384,
        min_margin_q15: 512,
        clamp_alpha_q15: 8192,
        sub_eps_drift_cap_q15: 512,
        state_q15: vec![16384, -16384, 8192, -8192, 4096, -4096, 32767, -32768],
        target_q15: vec![16420, -16200, 8240, -8100, 4120, -4050, 32700, -32700],
        weights_q15: weights,
    };

    match state.handle_jepa_shard(&req) {
        Ok(res) => {
            println!(
                "{{\"epistemic_mode\":\"{}\",\"window_nonce\":{},\"digest_hex\":\"{}\",\"sealed_window_hash\":\"{}\"}}",
                res.epistemic_mode, res.window_nonce, res.digest_hex, res.sealed_window_hash
            );
        }
        Err(err) => {
            eprintln!("Offline Q15 loop rejected ({}): {}", err.status_code, err.message);
            std::process::exit(1);
        }
    }
}
