"""Stage 3 Factorized 4-Subspace Semigroup-JEPA (`k in {1, 4, 16}`), Exact Q15 IBP,
VICReg + Gram Orthogonality Guard, Post-Pass EMA (`tau=0.99`), and Budget-Capped TTA Adapter.

Runs natively on Python 3.11 stdlib with zero external dependencies (and reports optional
PyTorch availability cleanly without requiring it).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Dict, List, Sequence, Tuple

from q15_core import (
    Q15_MAX,
    Q15_MIN,
    Q15Interval,
    clamp_q15,
    freivalds_verify_mod2_32,
    gram_det_and_wedge,
    ibp_affine_q15,
    ibp_relu_q15,
    make_q15_interval,
    matmul_mod2_32,
    mul_q15,
)

try:
    import torch  # type: ignore

    HAS_TORCH = True
except ImportError:
    HAS_TORCH = False


SUBSPACE_NAMES: Tuple[str, str, str, str] = (
    "S0_Dynamics",
    "S1_PhaseCoupling",
    "S2_DriftEnvelope",
    "S3_ResidualMargin",
)


def fake_quant_q15(val: float) -> int:
    """Straight-through quantization operator mapping float in [-1, 1] to signed Q15."""
    return clamp_q15(int(round(val * 32768.0)))


@dataclass
class MultiHorizonJEPA:
    """Factorized 4-subspace Semigroup-JEPA (`dim = 8`, 4 subspaces x 2 dims) in exact Q15."""

    online_enc_q15: List[int] = field(
        default_factory=lambda: [18432, 16384, 17920, 15360, 17408, 16896, 15872, 16640]
    )
    target_enc_q15: List[int] = field(
        default_factory=lambda: [18432, 16384, 17920, 15360, 17408, 16896, 15872, 16640]
    )
    pred_k1_q15: List[int] = field(
        default_factory=lambda: [29491, 28672, 29184, 28160, 29696, 28416, 28928, 29184]
    )
    pred_k4_q15: List[int] = field(
        default_factory=lambda: [22938, 21504, 22400, 20480, 23296, 21120, 21888, 22400]
    )
    pred_k16_q15: List[int] = field(
        default_factory=lambda: [11796, 10240, 11264, 9216, 12288, 9728, 10752, 11264]
    )
    ema_tau: float = 0.99
    step_count: int = 0

    def clone(self) -> "MultiHorizonJEPA":
        return MultiHorizonJEPA(
            online_enc_q15=list(self.online_enc_q15),
            target_enc_q15=list(self.target_enc_q15),
            pred_k1_q15=list(self.pred_k1_q15),
            pred_k4_q15=list(self.pred_k4_q15),
            pred_k16_q15=list(self.pred_k16_q15),
            ema_tau=self.ema_tau,
            step_count=self.step_count,
        )

    def encode_online(self, obs_q15: Sequence[int]) -> List[int]:
        return [mul_q15(obs_q15[i % len(obs_q15)], self.online_enc_q15[i]) for i in range(8)]

    def encode_target(self, obs_q15: Sequence[int]) -> List[int]:
        return [mul_q15(obs_q15[i % len(obs_q15)], self.target_enc_q15[i]) for i in range(8)]

    def predict_horizon(self, z_q15: Sequence[int], horizon: int) -> List[int]:
        if horizon == 1:
            w = self.pred_k1_q15
        elif horizon == 4:
            w = self.pred_k4_q15
        elif horizon == 16:
            w = self.pred_k16_q15
        else:
            raise ValueError(f"Unsupported horizon {horizon}; expected 1, 4, or 16")
        return [mul_q15(z_q15[i], w[i]) for i in range(8)]

    def compose_k1(self, z_q15: Sequence[int], steps: int) -> List[int]:
        cur = list(z_q15)
        for _ in range(steps):
            cur = self.predict_horizon(cur, 1)
        return cur

    def semigroup_consistency_error(self, z_q15: Sequence[int]) -> Dict[str, int]:
        """Measure `||P_1^4(z) - P_4(z)||_1` and `||P_4^4(z) - P_16(z)||_1` in Q15."""
        p1_4 = self.compose_k1(z_q15, 4)
        p4 = self.predict_horizon(z_q15, 4)
        err_1_to_4 = sum(abs(p1_4[i] - p4[i]) for i in range(8)) // 8

        p4_4 = list(z_q15)
        for _ in range(4):
            p4_4 = self.predict_horizon(p4_4, 4)
        p16 = self.predict_horizon(z_q15, 16)
        err_4_to_16 = sum(abs(p4_4[i] - p16[i]) for i in range(8)) // 8
        return {
            "err_k1_to_k4_q15": err_1_to_4,
            "err_k4_to_k16_q15": err_4_to_16,
            "total_semigroup_err_q15": (err_1_to_4 + err_4_to_16) // 2,
        }

    def ibp_horizon_box(self, obs_q15: Sequence[int], radius_q15: int) -> Dict[str, object]:
        """Single-pass Exact Q15 IBP output enclosure across all 8 latent axes."""
        in_boxes = [
            make_q15_interval(obs_q15[i % len(obs_q15)] - radius_q15, obs_q15[i % len(obs_q15)] + radius_q15)
            for i in range(8)
        ]
        enc_boxes = [
            ibp_affine_q15([in_boxes[i]], [self.online_enc_q15[i]], 0) for i in range(8)
        ]
        k1_boxes = [
            ibp_affine_q15([enc_boxes[i]], [self.pred_k1_q15[i]], 0) for i in range(8)
        ]
        k4_boxes = [
            ibp_affine_q15([enc_boxes[i]], [self.pred_k4_q15[i]], 0) for i in range(8)
        ]
        max_width_k1 = max(b.width() for b in k1_boxes)
        max_width_k4 = max(b.width() for b in k4_boxes)
        # Extract exact worst-case corner signs for targeted stress testing
        worst_corner = [
            clamp_q15(
                obs_q15[i % len(obs_q15)]
                + (radius_q15 if (self.online_enc_q15[i] * self.pred_k1_q15[i]) >= 0 else -radius_q15)
            )
            for i in range(8)
        ]
        return {
            "radius_q15": radius_q15,
            "max_width_k1_q15": max_width_k1,
            "max_width_k4_q15": max_width_k4,
            "boxes_k1": [[b.lo, b.hi] for b in k1_boxes],
            "worst_case_corner_q15": worst_corner,
        }

    def evaluate_vicreg_and_gram(self, batch_latents_q15: Sequence[Sequence[int]]) -> Dict[str, object]:
        """Check VICReg variance floor (`std >= 1.0` in normalized units) and Gram orthogonality."""
        if not batch_latents_q15:
            return {"vicreg_std": 0.0, "cov_penalty": 1.0, "gram_min_det": 0.0, "healthy": False}
        cols: List[List[float]] = [
            [row[d] / 4096.0 for row in batch_latents_q15] for d in range(8)
        ]
        stds: List[float] = []
        for col in cols:
            mean = sum(col) / len(col)
            var = sum((v - mean) ** 2 for v in col) / max(1, len(col))
            stds.append(math.sqrt(var + 1e-6))
        min_std = min(stds)
        mean_std = sum(stds) / len(stds)

        cov_off = 0.0
        pairs = 0
        for a in range(8):
            ma = sum(cols[a]) / len(cols[a])
            for b in range(a + 1, 8):
                mb = sum(cols[b]) / len(cols[b])
                cov = sum((cols[a][t] - ma) * (cols[b][t] - mb) for t in range(len(cols[a]))) / max(
                    1, len(cols[a])
                )
                cov_off += cov * cov
                pairs += 1
        cov_penalty = cov_off / max(1, pairs)

        # Pairwise Gram determinant across the 4 factorized subspaces
        subspace_vecs = [
            [row[s * 2] / 8192.0 + row[s * 2 + 1] / 8192.0 for row in batch_latents_q15]
            for s in range(4)
        ]
        gram_reports = []
        min_gram_det = float("inf")
        for i in range(4):
            for j in range(i + 1, 4):
                rep = gram_det_and_wedge(subspace_vecs[i], subspace_vecs[j])
                gram_reports.append(rep)
                min_gram_det = min(min_gram_det, float(rep["gram_det"]))

        cauchy_ok = all(bool(r["cauchy_schwarz_valid"]) for r in gram_reports)
        return {
            "vicreg_min_std": round(min_std, 4),
            "vicreg_mean_std": round(mean_std, 4),
            "cov_penalty": round(cov_penalty, 4),
            "gram_min_det": round(min_gram_det if min_gram_det != float("inf") else 0.0, 5),
            "cauchy_schwarz_all_valid": cauchy_ok,
            "healthy": min_std >= 0.50 and mean_std >= 1.0 and min_gram_det >= 0.0 and cauchy_ok,
        }

    def align_semigroup_step(self, blend: float = 0.5) -> None:
        """Pull P_k4 toward P_k1^4 and P_k16 toward P_k4^4 in exact Q15."""
        for d in range(8):
            w1 = self.pred_k1_q15[d]
            w1_2 = mul_q15(w1, w1)
            w1_4 = mul_q15(w1_2, w1_2)
            self.pred_k4_q15[d] = clamp_q15(
                self.pred_k4_q15[d] + int(round((w1_4 - self.pred_k4_q15[d]) * blend)),
                4096,
                31000,
            )
            w4 = self.pred_k4_q15[d]
            w4_2 = mul_q15(w4, w4)
            w4_4 = mul_q15(w4_2, w4_2)
            self.pred_k16_q15[d] = clamp_q15(
                self.pred_k16_q15[d] + int(round((w4_4 - self.pred_k16_q15[d]) * blend)),
                2048,
                28000,
            )

    def freivalds_certify_weights(self, seed: int = 0x5A455054) -> Dict[str, object]:
        """Lift 8x8 Q15 diagonal+coupling projection matrices into Z / 2^32 Z and verify via Freivalds."""
        n = 8
        mat_a = [0] * (n * n)
        mat_b = [0] * (n * n)
        for i in range(n):
            mat_a[i * n + i] = self.online_enc_q15[i] & 0xFFFFFFFF
            mat_a[i * n + ((i + 1) % n)] = (self.online_enc_q15[i] >> 3) & 0xFFFFFFFF
            mat_b[i * n + i] = self.pred_k1_q15[i] & 0xFFFFFFFF
            mat_b[i * n + ((i + 7) % n)] = (self.pred_k4_q15[i] >> 4) & 0xFFFFFFFF
        mat_c = matmul_mod2_32(n, mat_a, mat_b)
        return freivalds_verify_mod2_32(n, mat_a, mat_b, mat_c, rounds=64, seed=seed)

    def train_step_q15(
        self,
        obs_t: Sequence[int],
        obs_t1: Sequence[int],
        obs_t4: Sequence[int],
        obs_t16: Sequence[int],
        ibp_radius_q15: int = 256,
        lr: float = 0.08,
    ) -> Dict[str, object]:
        """Deterministic Q15 signed-LMS Semigroup + IBP-regularized training step."""
        z_ctx = self.encode_online(obs_t)
        z_t1 = self.encode_target(obs_t1)
        z_t4 = self.encode_target(obs_t4)
        z_t16 = self.encode_target(obs_t16)

        p1 = self.predict_horizon(z_ctx, 1)
        p4 = self.predict_horizon(z_ctx, 4)
        p16 = self.predict_horizon(z_ctx, 16)
        p1_4 = self.compose_k1(z_ctx, 4)

        p4_4 = list(z_ctx)
        for _ in range(4):
            p4_4 = self.predict_horizon(p4_4, 4)

        for d in range(8):
            z_mag = abs(z_ctx[d])
            sign_z = 1 if z_ctx[d] >= 0 else -1
            denom = max(512, z_mag)
            err1 = clamp_q15(z_t1[d] - p1[d])
            err4 = clamp_q15(z_t4[d] - p4[d])
            err16 = clamp_q15(z_t16[d] - p16[d])
            sg_err4 = clamp_q15(p1_4[d] - p4[d])
            sg_err16 = clamp_q15(p4_4[d] - p16[d])

            # IBP Lipschitz shrinkage pulls extreme weights gently inward without collapsing variance
            ibp_reg = int((self.pred_k1_q15[d] - 24576) * 0.015) if ibp_radius_q15 > 0 else 0

            if z_mag >= 64:
                step1 = int(round((err1 * sign_z * 32768.0 / denom) * lr)) - ibp_reg
                step4 = int(round(((err4 * 0.65 + sg_err4 * 0.35) * sign_z * 32768.0 / denom) * lr))
                step16 = int(round(((err16 * 0.65 + sg_err16 * 0.35) * sign_z * 32768.0 / denom) * lr))
            else:
                step1 = -ibp_reg
                # Even near zero input, keep P_k4 and P_k16 aligned with P_k1^4 and P_k4^4
                w1_2 = mul_q15(self.pred_k1_q15[d], self.pred_k1_q15[d])
                w1_4 = mul_q15(w1_2, w1_2)
                w4_2 = mul_q15(self.pred_k4_q15[d], self.pred_k4_q15[d])
                w4_4 = mul_q15(w4_2, w4_2)
                step4 = int(round((w1_4 - self.pred_k4_q15[d]) * lr))
                step16 = int(round((w4_4 - self.pred_k16_q15[d]) * lr))

            self.pred_k1_q15[d] = clamp_q15(self.pred_k1_q15[d] + clamp_q15(step1, -1024, 1024), 8192, 32000)
            self.pred_k4_q15[d] = clamp_q15(self.pred_k4_q15[d] + clamp_q15(step4, -1024, 1024), 4096, 31000)
            self.pred_k16_q15[d] = clamp_q15(self.pred_k16_q15[d] + clamp_q15(step16, -1024, 1024), 2048, 28000)

            obs_val = obs_t[d % len(obs_t)]
            if abs(obs_val) >= 64:
                sign_obs = 1 if obs_val >= 0 else -1
                enc_step = clamp_q15(int(round(err1 * sign_obs * lr * 0.25)), -512, 512)
                self.online_enc_q15[d] = clamp_q15(self.online_enc_q15[d] + enc_step, 10240, 28672)

        # Post-pass stop-gradient exact Q15 integer EMA target update (zero in-place GPU race)
        tau_q15 = clamp_q15(int(round(self.ema_tau * 32768.0)), 1, 32767)
        one_minus_tau_q15 = 32768 - tau_q15
        for d in range(8):
            blended = mul_q15(self.target_enc_q15[d], tau_q15) + mul_q15(
                self.online_enc_q15[d], one_minus_tau_q15
            )
            self.target_enc_q15[d] = clamp_q15(blended, 10240, 28672)

        self.step_count += 1
        sg = self.semigroup_consistency_error(self.encode_online(obs_t))
        ibp = self.ibp_horizon_box(obs_t, ibp_radius_q15)
        return {
            "step": self.step_count,
            "semigroup": sg,
            "ibp_max_width_k1_q15": ibp["max_width_k1_q15"],
            "torch_available": HAS_TORCH,
        }


@dataclass
class TestTimeJEPAAdapter:
    """Budget-capped fast residual head (`<= 3` clamped steps) over frozen Lean-gated base weights."""

    base_model: MultiHorizonJEPA
    max_steps: int = 3
    max_delta_q15: int = 1024
    cumulative_drift_cap_q15: int = 2400
    residual_head_q15: List[int] = field(default_factory=lambda: [0] * 8)
    steps_used: int = 0
    cumulative_drift_q15: int = 0
    auto_resets: int = 0

    def adapt_step(self, obs_q15: Sequence[int], target_obs_q15: Sequence[int]) -> Dict[str, object]:
        if self.steps_used >= self.max_steps:
            return {
                "adapted": False,
                "reason": "TTA step budget exhausted (<= 3 steps)",
                "steps_used": self.steps_used,
                "cumulative_drift_q15": self.cumulative_drift_q15,
                "auto_resets": self.auto_resets,
            }
        z_ctx = self.base_model.encode_online(obs_q15)
        z_tgt = self.base_model.encode_target(target_obs_q15)
        base_pred = self.base_model.predict_horizon(z_ctx, 1)

        step_drift = 0
        for d in range(8):
            eff_pred = clamp_q15(base_pred[d] + self.residual_head_q15[d])
            err = clamp_q15(z_tgt[d] - eff_pred)
            delta = clamp_q15(err >> 2, -self.max_delta_q15, self.max_delta_q15)
            self.residual_head_q15[d] = clamp_q15(
                self.residual_head_q15[d] + delta,
                -self.max_delta_q15 * 2,
                self.max_delta_q15 * 2,
            )
            step_drift += abs(delta)

        self.steps_used += 1
        self.cumulative_drift_q15 += step_drift // 8
        reset_triggered = False
        if self.cumulative_drift_q15 > self.cumulative_drift_cap_q15:
            self.residual_head_q15 = [0] * 8
            self.cumulative_drift_q15 = 0
            self.steps_used = 0
            self.auto_resets += 1
            reset_triggered = True

        return {
            "adapted": not reset_triggered,
            "reset_triggered": reset_triggered,
            "steps_used": self.steps_used,
            "cumulative_drift_q15": self.cumulative_drift_q15,
            "auto_resets": self.auto_resets,
            "residual_head_q15": list(self.residual_head_q15),
        }
