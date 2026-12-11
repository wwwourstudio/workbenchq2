//! Stage 2 Fail-Closed Q15 Little-Endian Binary Weight Loader (`q15_i16_le_v1.bin`).

use crate::startup_gate::sha256_hex;
use std::fs;
use std::path::Path;

pub const Q15_BUNDLE_MAGIC: [u8; 8] = *b"Q15W_V01";
pub const Q15_HEADER_BYTES: usize = 16;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Q15WeightBundle {
    pub version: u32,
    pub weights: Vec<i16>,
    pub sha256: String,
}

/// Encode `i16` weights into canonical `q15_i16_le_v1.bin` bytes (`Q15W_V01` + version + count + LE i16 payload).
pub fn encode_q15_bundle(weights: &[i16]) -> Vec<u8> {
    let mut buf = Vec::with_capacity(Q15_HEADER_BYTES + weights.len() * 2);
    buf.extend_from_slice(&Q15_BUNDLE_MAGIC);
    buf.extend_from_slice(&1_u32.to_le_bytes());
    buf.extend_from_slice(&(weights.len() as u32).to_le_bytes());
    for &w in weights {
        buf.extend_from_slice(&w.to_le_bytes());
    }
    buf
}

/// Fail-closed decoder verifying magic header, version, exact payload byte length, and optional SHA-256.
pub fn decode_q15_bundle(bytes: &[u8], expected_sha256: Option<&str>) -> Result<Q15WeightBundle, String> {
    if bytes.len() < Q15_HEADER_BYTES {
        return Err(format!("Truncated Q15 bundle: {} bytes < 16 byte header", bytes.len()));
    }
    if bytes[0..8] != Q15_BUNDLE_MAGIC {
        return Err("Invalid Q15 bundle magic header (expected Q15W_V01)".into());
    }
    let version = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]);
    if version != 1 {
        return Err(format!("Unsupported Q15 bundle version: {}", version));
    }
    let count = u32::from_le_bytes([bytes[12], bytes[13], bytes[14], bytes[15]]) as usize;
    let expected_len = Q15_HEADER_BYTES + count * 2;
    if bytes.len() != expected_len {
        return Err(format!(
            "Corrupted/truncated Q15 payload: expected {} bytes for {} weights, got {}",
            expected_len,
            count,
            bytes.len()
        ));
    }
    let digest = sha256_hex(bytes);
    if let Some(exp) = expected_sha256 {
        if digest != exp {
            return Err(format!("Q15 bundle SHA-256 mismatch: expected {}, got {}", exp, digest));
        }
    }
    let mut weights = Vec::with_capacity(count);
    for chunk in bytes[Q15_HEADER_BYTES..].chunks_exact(2) {
        weights.push(i16::from_le_bytes([chunk[0], chunk[1]]));
    }
    Ok(Q15WeightBundle {
        version,
        weights,
        sha256: digest,
    })
}

pub fn load_q15_bundle_from_disk(bin_path: &Path, expected_sha256: Option<&str>) -> Result<Q15WeightBundle, String> {
    let bytes = fs::read(bin_path).map_err(|e| format!("Cannot read {:?}: {}", bin_path, e))?;
    decode_q15_bundle(&bytes, expected_sha256)
}
