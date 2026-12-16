"""Stage 2/3 Canonical Q15 Fixed-Point Arithmetic, Exact IBP, Freivalds, Risk MLP & SHA-256 Sealing.

Bit-exact mirror of `rust/workbench-qpu/src/lib.rs`, `jepa_batch_closed_loop.wgsl`,
`server.ts`, and `src/engine/agentJepaFabric.ts`. Zero external dependencies required.
"""

from __future__ import annotations

import hashlib
import math
import struct
from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Tuple

Q15_MIN = -32768
Q15_MAX = 32767
Q15_HALF = 16384
Q15_BUNDLE_MAGIC = b"Q15W_V01"
U32_MASK = 0xFFFFFFFF


def clamp_q15(x: int, lo: int = Q15_MIN, hi: int = Q15_MAX) -> int:
    if x < lo:
        return lo
    if x > hi:
        return hi
    return int(x)


def mul_q15(a: int, b: int) -> int:
    ca = clamp_q15(a)
    cb = clamp_q15(b)
    return clamp_q15((ca * cb + Q15_HALF) >> 15)


def add_q15(a: int, b: int) -> int:
    return clamp_q15(a + b)


def clamp_step_q15(pred: int, target: int, alpha_q15: int) -> int:
    diff = clamp_q15(target - pred)
    delta = mul_q15(diff, alpha_q15)
    return clamp_q15(pred + delta)


RESIDUAL3_SILENT = 0


def encode_residual3(delta_q15: int, max_delta_q15: int) -> int:
    """Zeptoverse 3-bit residual code (Lean `encodeResidual3`); 0 = silent, 1..7 = levels."""
    d = int(delta_q15)
    if d == 0:
        return RESIDUAL3_SILENT
    m = clamp_q15(max_delta_q15, 1, Q15_MAX)
    dc = clamp_q15(d, -m, m)
    r = (6 * dc + m) // (2 * m)
    return clamp_q15(4 + r, 1, 7)


def decode_residual3(code: int, max_delta_q15: int) -> int:
    """Inverse of `encode_residual3`; always within [-max_delta, max_delta]."""
    k = clamp_q15(code, 0, 7)
    if k == RESIDUAL3_SILENT:
        return 0
    m = clamp_q15(max_delta_q15, 1, Q15_MAX)
    return ((k - 4) * m) // 3


def apply_residual3(pred_q15: int, code: int, max_delta_q15: int) -> int:
    return clamp_q15(clamp_q15(pred_q15) + decode_residual3(code, max_delta_q15))


def sigmoid_q15(x: int) -> int:
    if x <= Q15_MIN:
        return 0
    if x >= Q15_MAX:
        return Q15_MAX
    return clamp_q15(16384 + (x >> 1), 0, Q15_MAX)


def mix_u32(a: int, b: int) -> int:
    x = ((a & U32_MASK) ^ (((b & U32_MASK) * 2654435761) & U32_MASK)) & U32_MASK
    x = ((x ^ (x >> 16)) * 2246822519) & U32_MASK
    x = ((x ^ (x >> 13)) * 3266489917) & U32_MASK
    return (x ^ (x >> 16)) & U32_MASK


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


@dataclass(frozen=True)
class Q15Interval:
    lo: int
    hi: int

    def width(self) -> int:
        return max(0, self.hi - self.lo)


def make_q15_interval(lo: int, hi: int) -> Q15Interval:
    a, b = clamp_q15(lo), clamp_q15(hi)
    return Q15Interval(a, b) if a <= b else Q15Interval(b, a)


def ibp_relu_q15(iv: Q15Interval) -> Q15Interval:
    return Q15Interval(max(0, iv.lo), max(0, iv.hi))


def ibp_affine_q15(inputs: Sequence[Q15Interval], weights: Sequence[int], bias_q15: int) -> Q15Interval:
    """Single-pass exact Q15 Interval Bound Propagation for a dense affine neuron."""
    lo_acc = int(bias_q15)
    hi_acc = int(bias_q15)
    for iv, w in zip(inputs, weights):
        if w >= 0:
            lo_acc += mul_q15(iv.lo, w)
            hi_acc += mul_q15(iv.hi, w)
        else:
            lo_acc += mul_q15(iv.hi, w)
            hi_acc += mul_q15(iv.lo, w)
    return make_q15_interval(lo_acc, hi_acc)


def ivl_exp_enclosure(x_lo: float, x_hi: float) -> Dict[str, object]:
    """Sound scaling-and-squaring outward exponential enclosure over `[-12, 12]`."""
    def bound_point(x: float) -> Tuple[float, float]:
        c = max(-12.0, min(12.0, x))
        k = 0
        r = c
        while abs(r) > 0.5:
            r *= 0.5
            k += 1
        s = 1.0
        term = 1.0
        for n in range(1, 13):
            term *= r / n
            s += term
        rem = 1e-11
        lo = max(0.0, s - rem)
        hi = s + rem
        for _ in range(k):
            lo *= lo
            hi *= hi
        return lo, hi

    a, b = (x_lo, x_hi) if x_lo <= x_hi else (x_hi, x_lo)
    lo_a, _ = bound_point(a)
    _, hi_b = bound_point(b)
    exact = math.exp(0.5 * (a + b))
    return {"lo": lo_a, "hi": hi_b, "exact": exact, "valid": lo_a <= exact <= hi_b}


def gram_det_and_wedge(u: Sequence[float], v: Sequence[float]) -> Dict[str, object]:
    n = min(len(u), len(v))
    uu = sum(u[i] * u[i] for i in range(n))
    vv = sum(v[i] * v[i] for i in range(n))
    uv = sum(u[i] * v[i] for i in range(n))
    gram_det = uu * vv - uv * uv
    wedge_sq = 0.0
    for a in range(n):
        for b in range(a + 1, n):
            w = u[a] * v[b] - u[b] * v[a]
            wedge_sq += w * w
    return {
        "gram_det": round(gram_det, 6),
        "wedge_norm_sq": round(wedge_sq, 6),
        "cauchy_schwarz_valid": gram_det >= -1e-9 and abs(gram_det - wedge_sq) < 1e-4,
        "orthogonality_margin": round(math.sqrt(max(0.0, wedge_sq)), 4),
    }


def freivalds_verify_mod2_32(
    n: int,
    mat_a: Sequence[int],
    mat_b: Sequence[int],
    mat_c: Sequence[int],
    rounds: int = 64,
    seed: int = 0x5A455054,
) -> Dict[str, object]:
    """64-round O(n^2) Freivalds verification over Z / 2^32 Z (false accept <= 2^-64)."""
    s = seed & U32_MASK
    passed = True
    failed_round: Optional[int] = None
    for rnd in range(rounds):
        r = [0] * n
        for i in range(n):
            s = mix_u32(s, rnd * 131 + i + 1)
            r[i] = s & 1
        br = [0] * n
        for i in range(n):
            row = i * n
            acc = 0
            for j in range(n):
                if r[j]:
                    acc = (acc + (mat_b[row + j] & U32_MASK)) & U32_MASK
            br[i] = acc
        for i in range(n):
            row = i * n
            abr = 0
            cr = 0
            for j in range(n):
                abr = (abr + ((mat_a[row + j] & U32_MASK) * br[j])) & U32_MASK
                if r[j]:
                    cr = (cr + (mat_c[row + j] & U32_MASK)) & U32_MASK
            if abr != cr:
                passed = False
                failed_round = rnd
                break
        if not passed:
            break
    return {
        "matrix_dim": n,
        "rounds": rounds,
        "passed": passed,
        "failed_round": failed_round,
        "false_accept_bound_exp": -rounds,
    }


def matmul_mod2_32(n: int, mat_a: Sequence[int], mat_b: Sequence[int]) -> List[int]:
    c = [0] * (n * n)
    for i in range(n):
        for k in range(n):
            aik = mat_a[i * n + k] & U32_MASK
            for j in range(n):
                c[i * n + j] = (c[i * n + j] + aik * (mat_b[k * n + j] & U32_MASK)) & U32_MASK
    return c


def jepa_batch_closed_loop_cpu(
    state_q15: Sequence[int],
    target_q15: Sequence[int],
    weights_q15: Sequence[int],
    eps_q15: int,
    max_sq_err_q15: int,
    min_margin_q15: int,
    clamp_alpha_q15: int,
    sub_eps_drift_cap_q15: int,
    seed_id: int,
    sub_eps_accum_init: Optional[Sequence[int]] = None,
) -> Dict[str, object]:
    """Bit-exact Python mirror of WGSL `jepa_batch_closed_loop` & Rust `jepa_batch_closed_loop_cpu`."""
    n = len(state_q15)
    dim = max(1, len(weights_q15))
    cap = max(0, int(sub_eps_drift_cap_q15))
    mask_words = (n + 31) // 32
    diverge_mask = [0] * mask_words
    resync_mask = [0] * mask_words
    digest_words = [0] * 8
    pred_out = [0] * n
    sq_err_out = [0] * n
    sub_eps_out = list(sub_eps_accum_init) if sub_eps_accum_init is not None else [0] * n

    for idx in range(n):
        s = clamp_q15(int(state_q15[idx]))
        tgt = clamp_q15(int(target_q15[idx]))
        w = clamp_q15(int(weights_q15[idx % dim]))

        pred_raw = mul_q15(s, w)
        next_pred = clamp_step_q15(pred_raw, tgt, clamp_alpha_q15)
        residual = clamp_q15(tgt - next_pred)
        abs_res = -residual if residual < 0 else residual
        sq_err = clamp_q15((residual * residual + Q15_HALF) >> 15, 0, Q15_MAX)
        margin = clamp_q15(Q15_MAX - abs_res)

        next_accum_raw = sub_eps_out[idx] + residual
        sub_eps_tripped = next_accum_raw < -cap or next_accum_raw > cap
        next_accum = 0 if sub_eps_tripped else clamp_q15(next_accum_raw, -cap, cap)

        is_divergent = abs_res > eps_q15
        needs_resync = sq_err > max_sq_err_q15 or margin < min_margin_q15 or sub_eps_tripped

        pred_out[idx] = next_pred
        sq_err_out[idx] = sq_err
        sub_eps_out[idx] = next_accum

        word_idx = idx >> 5
        bit_mask = 1 << (idx & 31)
        if is_divergent:
            diverge_mask[word_idx] |= bit_mask
        if needs_resync:
            resync_mask[word_idx] |= bit_mask

        packed_state = mix_u32(next_pred & U32_MASK, sq_err & U32_MASK)
        flags = (1 if is_divergent else 0) | (2 if needs_resync else 0)
        lane_digest = mix_u32(packed_state ^ flags, ((idx ^ seed_id) + 0x9E3779B9) & U32_MASK)
        digest_words[idx & 7] = (digest_words[idx & 7] ^ lane_digest) & U32_MASK

    digest_hex = "".join(f"{w:08x}" for w in digest_words)
    return {
        "pred_q15": pred_out,
        "sq_err_q15": sq_err_out,
        "sub_eps_accum_q15": sub_eps_out,
        "diverge_mask": diverge_mask,
        "resync_mask": resync_mask,
        "digest_words": digest_words,
        "digest_hex": digest_hex,
    }


def compute_sealed_window_hash(
    prev_window_hash: str,
    domain_hash: str,
    window_nonce: int,
    seed_id: int,
    eps_q15: int,
    max_sq_err_q15: int,
    min_margin_q15: int,
    clamp_alpha_q15: int,
    sub_eps_drift_cap_q15: int,
    digest_hex: str,
) -> str:
    seal_input = (
        f"wb_seal_v1|{prev_window_hash}|{domain_hash}|{window_nonce}|{seed_id}|"
        f"{eps_q15}|{max_sq_err_q15}|{min_margin_q15}|{clamp_alpha_q15}|"
        f"{sub_eps_drift_cap_q15}|{digest_hex}"
    )
    return sha256_hex(seal_input.encode("utf-8"))


def default_risk_mlp_weights() -> List[int]:
    """Deterministic initial weights (len=305) for the unified 9->16->8->1 Q15 Risk MLP."""
    weights: List[int] = []
    # W1: 16 x 9 = 144
    for j in range(16):
        for i in range(9):
            base = (((j * 7 + i * 5) % 11) - 4) * 1024
            if i in (3, 4, 8):
                base += 3200
            weights.append(clamp_q15(base))
    # b1: 16
    for j in range(16):
        weights.append(clamp_q15(-1200 + (j % 4) * 320))
    # W2: 8 x 16 = 128
    for k in range(8):
        for j in range(16):
            weights.append(clamp_q15((((k * 5 + j * 3) % 9) - 3) * 1152))
    # b2: 8
    for k in range(8):
        weights.append(clamp_q15(-512 + (k % 3) * 256))
    # W3: 8
    for k in range(8):
        weights.append(clamp_q15(4096 + (k % 4) * 512))
    # b3: 1
    weights.append(-4096)
    return weights


def neural_dispatch_risk_q15(features_q15: Sequence[int], weights: Sequence[int]) -> int:
    """Bit-exact Python mirror of Rust `neural_dispatch_risk_q15` (9->16->8->1 Q15 MLP)."""
    if len(features_q15) != 9 or len(weights) != 305:
        raise ValueError("Expected 9 Q15 features and 305 Q15 Risk MLP weights")
    h1 = [0] * 16
    for j in range(16):
        acc = int(weights[144 + j])
        for i in range(9):
            acc += mul_q15(features_q15[i], weights[j * 9 + i])
        h1[j] = clamp_q15(acc, 0, Q15_MAX) if acc > 0 else 0
    h2 = [0] * 8
    for k in range(8):
        acc = int(weights[288 + k])
        for j in range(16):
            acc += mul_q15(h1[j], weights[160 + k * 16 + j])
        h2[k] = clamp_q15(acc, 0, Q15_MAX) if acc > 0 else 0
    logit = int(weights[304])
    for k in range(8):
        logit += mul_q15(h2[k], weights[296 + k])
    return sigmoid_q15(clamp_q15(logit))


def ibp_dispatch_risk_q15(
    feature_boxes: Sequence[Q15Interval], weights: Sequence[int]
) -> Q15Interval:
    """Exact single-pass Q15 IBP output interval for the 9->16->8->1 Risk MLP."""
    h1_iv = [
        ibp_relu_q15(ibp_affine_q15(feature_boxes, weights[j * 9 : (j + 1) * 9], weights[144 + j]))
        for j in range(16)
    ]
    h2_iv = [
        ibp_relu_q15(
            ibp_affine_q15(h1_iv, weights[160 + k * 16 : 160 + (k + 1) * 16], weights[288 + k])
        )
        for k in range(8)
    ]
    logit_iv = ibp_affine_q15(h2_iv, weights[296:304], weights[304])
    return Q15Interval(sigmoid_q15(logit_iv.lo), sigmoid_q15(logit_iv.hi))


def encode_q15_bundle(weights: Sequence[int]) -> bytes:
    header = Q15_BUNDLE_MAGIC + struct.pack("<II", 1, len(weights))
    payload = b"".join(struct.pack("<h", clamp_q15(int(w))) for w in weights)
    return header + payload


def decode_q15_bundle(raw: bytes, expected_sha256: Optional[str] = None) -> Tuple[List[int], str]:
    if len(raw) < 16:
        raise ValueError(f"Truncated Q15 bundle: {len(raw)} bytes < 16")
    if raw[:8] != Q15_BUNDLE_MAGIC:
        raise ValueError("Invalid Q15 bundle magic header")
    version, count = struct.unpack("<II", raw[8:16])
    if version != 1:
        raise ValueError(f"Unsupported Q15 bundle version: {version}")
    expected_len = 16 + count * 2
    if len(raw) != expected_len:
        raise ValueError(f"Corrupted Q15 bundle length: expected {expected_len}, got {len(raw)}")
    digest = sha256_hex(raw)
    if expected_sha256 is not None and digest != expected_sha256:
        raise ValueError(f"Q15 bundle SHA-256 mismatch: expected {expected_sha256}, got {digest}")
    weights = list(struct.unpack(f"<{count}h", raw[16:]))
    return weights, digest


def proved_max_resync_ticks(eps_q15: int, alpha_q15: int = Q15_HALF) -> int:
    """Exact worst-case tick count from gap 65535 down to <= eps_q15 (Lean `clampStepQ15_contraction`)."""
    eps = max(1, clamp_q15(eps_q15, 1, Q15_MAX))
    alpha = max(1024, clamp_q15(alpha_q15, 1024, Q15_MAX))
    gap = Q15_MAX - Q15_MIN
    ticks = 0
    while gap > eps and ticks < 256:
        pos_step = mul_q15(clamp_q15(gap), alpha)
        neg_step = -mul_q15(-clamp_q15(gap), alpha)
        worst_step = min(pos_step, neg_step)
        if worst_step <= 0:
            return max(1, ticks) if (gap <= 1 and eps >= 1) else 256
        gap -= worst_step
        ticks += 1
    return max(1, ticks)


def evaluate_q15_committee(member_preds_q15: Sequence[int]) -> Dict[str, object]:
    """Compute interval [lo, hi] and spread = hi - lo for a K-predictor Q15 committee."""
    if not member_preds_q15:
        return {
            "member_predictions_q15": [],
            "lo_q15": 0,
            "hi_q15": 0,
            "mean_q15": 0,
            "spread_q15": 0,
            "certified_max_member_error_q15": 0,
        }
    clamped = [clamp_q15(int(p)) for p in member_preds_q15]
    lo = min(clamped)
    hi = max(clamped)
    spread = max(0, hi - lo)
    return {
        "member_predictions_q15": clamped,
        "lo_q15": lo,
        "hi_q15": hi,
        "mean_q15": clamp_q15(round(sum(clamped) / len(clamped))),
        "spread_q15": spread,
        "certified_max_member_error_q15": spread,
    }


def select_committee_active_samples(
    candidates: Sequence[Tuple[object, Sequence[int]]],
    budget: int,
    min_spread_q15: int = 0,
) -> List[Dict[str, object]]:
    """Select up to `budget` samples ranked by descending Q15 committee disagreement spread."""
    cap = max(0, int(budget))
    if cap == 0:
        return []
    scored = [
        {"id": cid, "committee": evaluate_q15_committee(preds)}
        for cid, preds in candidates
    ]
    filtered = [s for s in scored if int(s["committee"]["spread_q15"]) >= min_spread_q15]  # type: ignore[index]
    filtered.sort(key=lambda s: int(s["committee"]["spread_q15"]), reverse=True)  # type: ignore[index]
    return filtered[:cap]

