//! Stage 2 Deterministic Q15 Straight-Through Trainer & Bundle Exporter (`q15_i16_le_v1.bin`).

use crate::q15_loader::{encode_q15_bundle, Q15WeightBundle};
use crate::startup_gate::sha256_hex;
use crate::{clamp_q15, mul_q15, Q15_MAX, Q15_MIN};
use std::fs;
use std::path::Path;

/// Train Q15 weights with deterministic saturating gradient descent + IBP width regularization.
pub fn train_q15_weights(
    initial_weights: &[i16],
    states_q15: &[i32],
    targets_q15: &[i32],
    epochs: usize,
    lr_shift: u32,
) -> Vec<i16> {
    let mut weights: Vec<i32> = initial_weights.iter().map(|&w| w as i32).collect();
    if weights.is_empty() || states_q15.is_empty() || states_q15.len() != targets_q15.len() {
        return initial_weights.to_vec();
    }
    let dim = weights.len();
    for _ in 0..epochs {
        for idx in 0..states_q15.len() {
            let slot = idx % dim;
            let s = clamp_q15(states_q15[idx], Q15_MIN, Q15_MAX);
            let t = clamp_q15(targets_q15[idx], Q15_MIN, Q15_MAX);
            let pred = mul_q15(s, weights[slot]);
            let err = clamp_q15(t - pred, Q15_MIN, Q15_MAX);
            let grad = mul_q15(err, s);
            // Small weight-magnitude decay shrinks IBP interval width
            let ibp_reg = weights[slot] >> 9;
            let step = (grad >> lr_shift) - ibp_reg;
            weights[slot] = clamp_q15(weights[slot].saturating_add(step), Q15_MIN, Q15_MAX);
        }
    }
    weights.into_iter().map(|w| w as i16).collect()
}

pub fn save_q15_bundle(bin_path: &Path, meta_path: &Path, weights: &[i16]) -> Result<Q15WeightBundle, String> {
    let bytes = encode_q15_bundle(weights);
    let digest = sha256_hex(&bytes);
    if let Some(parent) = bin_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating {:?}: {}", parent, e))?;
    }
    fs::write(bin_path, &bytes).map_err(|e| format!("Failed writing {:?}: {}", bin_path, e))?;
    let meta = format!(
        "{{\n  \"format\": \"q15_i16_le_v1\",\n  \"version\": 1,\n  \"weight_count\": {},\n  \"byte_length\": {},\n  \"sha256\": \"{}\",\n  \"epistemic_mode\": \"numerical_scan\"\n}}\n",
        weights.len(),
        bytes.len(),
        digest
    );
    fs::write(meta_path, meta).map_err(|e| format!("Failed writing {:?}: {}", meta_path, e))?;
    Ok(Q15WeightBundle {
        version: 1,
        weights: weights.to_vec(),
        sha256: digest,
    })
}
