//! Stage 4 Shard Handler (`POST /api/jepa-shard` `i32_v1` & `GET /health` protocol core).
//!
//! Enforces strict Q15 bounds, DoS batch/dim caps, bounded per-domain monotonic `window_nonce`
//! returning `409 Conflict` on replay/stale requests (atomic commit only after validation),
//! and SHA-256 `SealedWindowHeader` chaining.

use crate::startup_gate::sha256_hex;
use crate::{jepa_batch_closed_loop_cpu, ShardParams, Q15_MAX, Q15_MIN};
use std::collections::{HashMap, VecDeque};

pub const MAX_SHARD_BATCH: usize = 4096;
pub const MAX_SHARD_DIM: usize = 64;
pub const MAX_TRACKED_DOMAINS: usize = 512;

#[derive(Clone, Debug)]
pub struct JepaShardRequest {
    pub q15_wire_format: String,
    pub domain_hash: String,
    pub prev_window_hash: String,
    pub window_nonce: u64,
    pub seed_id: u32,
    pub eps_q15: i32,
    pub max_sq_err_q15: i32,
    pub min_margin_q15: i32,
    pub clamp_alpha_q15: i32,
    pub sub_eps_drift_cap_q15: i32,
    pub state_q15: Vec<i32>,
    pub target_q15: Vec<i32>,
    pub weights_q15: Vec<i32>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct JepaShardResponse {
    pub status_code: u16,
    pub epistemic_mode: &'static str,
    pub domain_hash: String,
    pub window_nonce: u64,
    pub pred_q15: Vec<i32>,
    pub sq_err_q15: Vec<i32>,
    pub diverge_mask: Vec<u32>,
    pub resync_mask: Vec<u32>,
    pub digest_hex: String,
    pub sealed_window_hash: String,
}

#[derive(Debug, PartialEq, Eq)]
pub struct ShardError {
    pub status_code: u16,
    pub message: String,
}

pub struct JepaShardState {
    domain_nonces: HashMap<String, (u64, String)>,
    domain_order: VecDeque<String>,
}

impl Default for JepaShardState {
    fn default() -> Self {
        Self::new()
    }
}

impl JepaShardState {
    pub fn new() -> Self {
        Self {
            domain_nonces: HashMap::new(),
            domain_order: VecDeque::new(),
        }
    }

    pub fn health_json(&self) -> String {
        format!(
            "{{\"ok\":true,\"service\":\"workbench-jepa-shard\",\"wire_format\":\"i32_v1\",\"tracked_domains\":{}}}",
            self.domain_nonces.len()
        )
    }

    pub fn handle_jepa_shard(&mut self, req: &JepaShardRequest) -> Result<JepaShardResponse, ShardError> {
        if req.q15_wire_format != "i32_v1" {
            return Err(ShardError {
                status_code: 400,
                message: "q15_wire_format must be 'i32_v1'".into(),
            });
        }
        if req.domain_hash.len() != 64 || !req.domain_hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(ShardError {
                status_code: 400,
                message: "domain_hash must be a 64-character hex string".into(),
            });
        }
        if req.prev_window_hash.len() != 64
            || !req.prev_window_hash.chars().all(|c| c.is_ascii_hexdigit())
        {
            return Err(ShardError {
                status_code: 400,
                message: "prev_window_hash must be a 64-character hex string".into(),
            });
        }
        if req.eps_q15 < 0 || req.eps_q15 > Q15_MAX {
            return Err(ShardError {
                status_code: 400,
                message: "eps_q15 must be in [0, 32767]".into(),
            });
        }
        if req.max_sq_err_q15 < 0 || req.max_sq_err_q15 > Q15_MAX {
            return Err(ShardError {
                status_code: 400,
                message: "max_sq_err_q15 must be in [0, 32767]".into(),
            });
        }
        if req.min_margin_q15 < Q15_MIN || req.min_margin_q15 > Q15_MAX {
            return Err(ShardError {
                status_code: 400,
                message: "min_margin_q15 must be in [-32768, 32767]".into(),
            });
        }
        if req.clamp_alpha_q15 < 0 || req.clamp_alpha_q15 > Q15_MAX {
            return Err(ShardError {
                status_code: 400,
                message: "clamp_alpha_q15 must be in [0, 32767]".into(),
            });
        }
        if req.sub_eps_drift_cap_q15 < 0 || req.sub_eps_drift_cap_q15 > Q15_MAX {
            return Err(ShardError {
                status_code: 400,
                message: "sub_eps_drift_cap_q15 must be in [0, 32767]".into(),
            });
        }
        let n = req.state_q15.len();
        if n == 0 || n > MAX_SHARD_BATCH || req.target_q15.len() != n {
            return Err(ShardError {
                status_code: 400,
                message: "state_q15 and target_q15 must have matching length in 1..=4096".into(),
            });
        }
        if req.weights_q15.is_empty() || req.weights_q15.len() > MAX_SHARD_DIM {
            return Err(ShardError {
                status_code: 400,
                message: "weights_q15 length must be in 1..=64".into(),
            });
        }
        for &v in req
            .state_q15
            .iter()
            .chain(req.target_q15.iter())
            .chain(req.weights_q15.iter())
        {
            if v < Q15_MIN || v > Q15_MAX {
                return Err(ShardError {
                    status_code: 400,
                    message: "All Q15 vector entries must be in [-32768, 32767]".into(),
                });
            }
        }

        // Monotonic per-domain nonce & SealedWindowHeader chain enforcement -> 409 Conflict
        if let Some((last_nonce, last_hash)) = self.domain_nonces.get(&req.domain_hash) {
            if req.window_nonce <= *last_nonce {
                return Err(ShardError {
                    status_code: 409,
                    message: format!(
                        "Stale or replayed window_nonce {} (last committed: {})",
                        req.window_nonce, last_nonce
                    ),
                });
            }
            if req.prev_window_hash.to_ascii_lowercase() != *last_hash {
                return Err(ShardError {
                    status_code: 409,
                    message: "Broken SealedWindowHeader chain: prev_window_hash mismatch".into(),
                });
            }
        }

        let params = ShardParams {
            batch_size: n as u32,
            dim: req.weights_q15.len() as u32,
            eps_q15: req.eps_q15,
            max_sq_err_q15: req.max_sq_err_q15,
            min_margin_q15: req.min_margin_q15,
            clamp_alpha_q15: req.clamp_alpha_q15,
            sub_eps_drift_cap_q15: req.sub_eps_drift_cap_q15,
            seed_id: req.seed_id,
        };

        let mut sub_eps_accum = vec![0_i32; n];
        let mut pred_out = vec![0_i32; n];
        let mut sq_err_out = vec![0_i32; n];
        let mask_words = (n + 31) / 32;
        let mut diverge_mask = vec![0_u32; mask_words];
        let mut resync_mask = vec![0_u32; mask_words];
        let mut digest_words = [0_u32; 8];

        jepa_batch_closed_loop_cpu(
            params,
            &req.state_q15,
            &req.target_q15,
            &req.weights_q15,
            &mut sub_eps_accum,
            &mut pred_out,
            &mut sq_err_out,
            &mut diverge_mask,
            &mut resync_mask,
            &mut digest_words,
        );

        let mut digest_hex = String::with_capacity(64);
        for w in digest_words {
            digest_hex.push_str(&format!("{:08x}", w));
        }

        let seal_input = format!(
            "wb_seal_v1|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}",
            req.prev_window_hash,
            req.domain_hash,
            req.window_nonce,
            req.seed_id,
            req.eps_q15,
            req.max_sq_err_q15,
            req.min_margin_q15,
            req.clamp_alpha_q15,
            req.sub_eps_drift_cap_q15,
            digest_hex
        );
        let sealed_window_hash = sha256_hex(seal_input.as_bytes());

        // Atomic nonce commit with bounded LRU eviction
        if !self.domain_nonces.contains_key(&req.domain_hash) {
            if self.domain_order.len() >= MAX_TRACKED_DOMAINS {
                if let Some(oldest) = self.domain_order.pop_front() {
                    self.domain_nonces.remove(&oldest);
                }
            }
            self.domain_order.push_back(req.domain_hash.clone());
        }
        self.domain_nonces.insert(
            req.domain_hash.clone(),
            (req.window_nonce, sealed_window_hash.clone()),
        );

        Ok(JepaShardResponse {
            status_code: 200,
            epistemic_mode: "numerical_scan",
            domain_hash: req.domain_hash.clone(),
            window_nonce: req.window_nonce,
            pred_q15: pred_out,
            sq_err_q15: sq_err_out,
            diverge_mask,
            resync_mask,
            digest_hex,
            sealed_window_hash,
        })
    }
}
