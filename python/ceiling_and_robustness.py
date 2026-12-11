"""Stage 3 Proof-Guided Ceiling-Breaker, Benford Audit, 4-Specialist Robustness League,
Held-Out OOD Split, Frozen Hall-of-Fame Memory, and Universal Domain Trajectory Adapters.

Epistemic mode: strictly `numerical_scan` (never confused with `formally_proved`).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence, Tuple

from export_lean_graph import LeanGraphLookup
from local_agents import EnvelopeState, LocalAgentFleet, ReplaySample
from q15_core import (
    Q15_MAX,
    Q15_MIN,
    clamp_q15,
    freivalds_verify_mod2_32,
    jepa_batch_closed_loop_cpu,
    matmul_mod2_32,
    mix_u32,
    mul_q15,
)
from semigroup_jepa import MultiHorizonJEPA


# Universal pluggable dynamical domain adapters (zero hardcoded single-field assumptions)
UNIVERSAL_DOMAINS: Dict[str, Dict[str, object]] = {
    "quantum_control": {
        "label": "Quantum Hardware Control (T1/T2 + Heavy-Hex Crosstalk)",
        "decay_q15": 29400,
        "coupling_q15": 2400,
        "burst_amp_q15": 6400,
    },
    "dynamical_physics": {
        "label": "Multi-Body / Hamiltonian Dynamical Physics",
        "decay_q15": 31200,
        "coupling_q15": 4200,
        "burst_amp_q15": 5200,
    },
    "robotics_control": {
        "label": "Closed-Loop Robotics / Actuator Control",
        "decay_q15": 28600,
        "coupling_q15": 3100,
        "burst_amp_q15": 7800,
    },
    "materials_lattice": {
        "label": "Materials & Spin-Lattice Transport Dynamics",
        "decay_q15": 30100,
        "coupling_q15": 3600,
        "burst_amp_q15": 4800,
    },
}


def generate_domain_trajectory(
    domain_id: str, seed_id: int, length: int = 24
) -> List[List[int]]:
    """Generate deterministic 8D Q15 trajectories for any registered domain adapter."""
    cfg = UNIVERSAL_DOMAINS.get(domain_id, UNIVERSAL_DOMAINS["quantum_control"])
    decay = int(cfg["decay_q15"])
    coupling = int(cfg["coupling_q15"])
    burst = int(cfg["burst_amp_q15"])

    state = [
        clamp_q15(((mix_u32(seed_id + d * 19, 0x51545345) & 0x7FFF) - 16384))
        for d in range(8)
    ]
    traj: List[List[int]] = [list(state)]
    for t in range(1, length):
        nxt = [0] * 8
        for d in range(8):
            prev = state[d]
            neighbor = state[(d + 1) % 8]
            drive = int(round(math.sin((t * 0.45) + (d * 0.7) + (seed_id & 31)) * 2400.0))
            shock = burst if ((t + d + seed_id) % 11 == 0) else 0
            val = mul_q15(prev, decay) + mul_q15(neighbor, coupling) + drive + shock
            nxt[d] = clamp_q15(val)
        state = nxt
        traj.append(list(state))
    return traj


def benford_leading_digit_audit(values: Sequence[int]) -> Dict[str, object]:
    """Benford's Law leading-digit chi-squared screen (`epistemic_mode: numerical_scan`)."""
    counts = [0] * 9
    total = 0
    for v in values:
        mag = abs(int(v))
        if mag == 0:
            continue
        while mag >= 10:
            mag //= 10
        if 1 <= mag <= 9:
            counts[mag - 1] += 1
            total += 1
    if total == 0:
        return {"epistemic_mode": "numerical_scan", "sample_count": 0, "chi_sq": 0.0, "anomalous": False}
    chi_sq = 0.0
    observed_pct: List[float] = []
    for d in range(1, 10):
        expected = total * math.log10(1.0 + 1.0 / d)
        obs = counts[d - 1]
        chi_sq += ((obs - expected) ** 2) / max(1e-9, expected)
        observed_pct.append(round((obs / total) * 100.0, 2))
    return {
        "epistemic_mode": "numerical_scan",
        "sample_count": total,
        "chi_sq": round(chi_sq, 3),
        "observed_pct": observed_pct,
        "anomalous": chi_sq > 20.09,  # 99% critical value for df=8
    }


class ProofCoverageIndex:
    """Ingests `lean_graph_v1` to prune formally proved regimes from empirical scans."""

    def __init__(self, lean_graph: Dict[str, object]) -> None:
        self.lookup = LeanGraphLookup(lean_graph)
        self.proved_tags = self.lookup.proved_domains()

    def is_regime_proved(self, regime_tag: str) -> bool:
        return regime_tag in self.proved_tags

    def filter_uncovered_regimes(self, candidate_regimes: Sequence[str]) -> Tuple[List[str], List[str]]:
        pruned = [r for r in candidate_regimes if self.is_regime_proved(r)]
        uncovered = [r for r in candidate_regimes if not self.is_regime_proved(r)]
        return pruned, uncovered


@dataclass
class NeuralCeilingSurrogate:
    """Compact local Q15 surrogate predicting worst-case squared error ceiling across envelopes."""

    weights_q15: List[int] = field(default_factory=lambda: [14000, -9000, 11500, 8200])
    bias_q15: int = 2048

    def predict_ceiling_q15(self, features_q15: Sequence[int]) -> int:
        acc = self.bias_q15
        for f, w in zip(features_q15, self.weights_q15):
            acc += mul_q15(f, w)
        return clamp_q15(acc, 0, Q15_MAX)

    def fit_step(self, features_q15: Sequence[int], observed_ceiling_q15: int) -> None:
        pred = self.predict_ceiling_q15(features_q15)
        err = clamp_q15(observed_ceiling_q15 - pred)
        self.bias_q15 = clamp_q15(self.bias_q15 + (err >> 4))
        for i in range(min(len(features_q15), len(self.weights_q15))):
            self.weights_q15[i] = clamp_q15(self.weights_q15[i] + (mul_q15(err, features_q15[i]) >> 5))


class ProofGuidedCeilingBreaker:
    """Prunes Lean-proved zones and focuses Monte Carlo + Neural Surrogate on uncovered ridges."""

    def __init__(self, coverage_index: ProofCoverageIndex) -> None:
        self.coverage = coverage_index
        self.surrogate = NeuralCeilingSurrogate()

    def run_scan(
        self,
        envelope: EnvelopeState,
        jepa: MultiHorizonJEPA,
        seed_id: int = 101,
        trials: int = 96,
    ) -> Dict[str, object]:
        candidate_regimes = [
            "q15_saturation_box",
            "q15_mul_no_overflow",
            "ibp_relu_box",
            "sub_epsilon_drift_guard",
            "nonlinear_k16_resonance_ridge",
            "cross_subspace_phase_drift_ridge",
            "extreme_burst_tail_ridge",
        ]
        pruned, uncovered = self.coverage.filter_uncovered_regimes(candidate_regimes)
        worst_sq_err = 0
        worst_eps = envelope.eps_q15
        observed_vals: List[int] = []

        for t in range(trials):
            s_vec = [
                clamp_q15(((mix_u32(seed_id + t * 31 + d * 7, 0x9E3779B9) & 0xFFFF) - 32768))
                for d in range(8)
            ]
            t_vec = [
                clamp_q15(s_vec[d] + (((mix_u32(t * 17 + d, seed_id) & 0x1FFF) - 4096)))
                for d in range(8)
            ]
            out = jepa_batch_closed_loop_cpu(
                state_q15=s_vec,
                target_q15=t_vec,
                weights_q15=jepa.pred_k1_q15,
                eps_q15=envelope.eps_q15,
                max_sq_err_q15=envelope.max_sq_err_q15,
                min_margin_q15=envelope.min_margin_q15,
                clamp_alpha_q15=envelope.clamp_alpha_q15,
                sub_eps_drift_cap_q15=envelope.sub_eps_drift_cap_q15,
                seed_id=seed_id + t,
            )
            peak_sq = max(int(v) for v in out["sq_err_q15"])  # type: ignore[union-attr]
            observed_vals.extend(int(v) for v in out["sq_err_q15"])  # type: ignore[union-attr]
            feats = [
                clamp_q15(envelope.eps_q15 * 4),
                clamp_q15(envelope.clamp_alpha_q15),
                clamp_q15(max(abs(v) for v in s_vec)),
                clamp_q15(envelope.sub_eps_drift_cap_q15 * 4),
            ]
            self.surrogate.fit_step(feats, peak_sq)
            if peak_sq > worst_sq_err:
                worst_sq_err = peak_sq
                worst_eps = envelope.eps_q15

        benford = benford_leading_digit_audit(observed_vals)
        surrogate_est = self.surrogate.predict_ceiling_q15(
            [
                clamp_q15(envelope.eps_q15 * 4),
                clamp_q15(envelope.clamp_alpha_q15),
                Q15_MAX,
                clamp_q15(envelope.sub_eps_drift_cap_q15 * 4),
            ]
        )
        return {
            "epistemic_mode": "numerical_scan",
            "pruned_proved_regimes": pruned,
            "uncovered_target_regimes": uncovered,
            "trials": trials,
            "worst_observed_sq_err_q15": worst_sq_err,
            "surrogate_predicted_ceiling_q15": surrogate_est,
            "worst_eps_q15": worst_eps,
            "benford_audit": benford,
        }


@dataclass
class StressWitness:
    specialist: str
    breached: bool
    peak_err_q15: int
    detail: str
    state_q15: List[int]
    target_q15: List[int]


class RobustnessStressLeague:
    """4-Specialist Robustness League + Held-Out OOD Split + Frozen Hall-of-Fame Suite."""

    def __init__(self) -> None:
        self.hall_of_fame: List[StressWitness] = []

    def run_four_specialists(
        self, jepa: MultiHorizonJEPA, envelope: EnvelopeState, seed_id: int
    ) -> List[StressWitness]:
        witnesses: List[StressWitness] = []

        # Specialist 1: Exact Q15 IBP Corner Sign-Flip
        base_obs = [16384, -16384, 24576, -24576, 32767, -32768, 8192, -8192]
        ibp = jepa.ibp_horizon_box(base_obs, radius_q15=4096)
        corner_state = list(ibp["worst_case_corner_q15"])  # type: ignore[arg-type]
        corner_target = [Q15_MAX if x >= 0 else Q15_MIN for x in corner_state]
        out1 = jepa_batch_closed_loop_cpu(
            corner_state,
            corner_target,
            jepa.pred_k1_q15,
            envelope.eps_q15,
            envelope.max_sq_err_q15,
            envelope.min_margin_q15,
            envelope.clamp_alpha_q15,
            envelope.sub_eps_drift_cap_q15,
            seed_id + 1,
        )
        peak1 = max(int(v) for v in out1["sq_err_q15"])  # type: ignore[union-attr]
        witnesses.append(
            StressWitness(
                specialist="ibp_corner_sign_flip",
                breached=peak1 > envelope.max_sq_err_q15,
                peak_err_q15=peak1,
                detail=f"IBP corner peak sq_err={peak1} vs max={envelope.max_sq_err_q15}",
                state_q15=corner_state,
                target_q15=corner_target,
            )
        )

        # Specialist 2: Semigroup Horizon k=16 Amplification
        sg = jepa.semigroup_consistency_error(jepa.encode_online(base_obs))
        sg_err = int(sg["total_semigroup_err_q15"])
        witnesses.append(
            StressWitness(
                specialist="semigroup_k16_amplification",
                breached=sg_err > max(512, envelope.eps_q15 * 4),
                peak_err_q15=sg_err,
                detail=f"Semigroup k=1->4->16 drift={sg_err} Q15",
                state_q15=base_obs,
                target_q15=jepa.predict_horizon(base_obs, 4),
            )
        )

        # Specialist 3: Sub-Epsilon Cumulative Stealth Drift (|residual| = eps_q15 - 1)
        stealth_step = max(1, envelope.eps_q15 - 1)
        stealth_state = [0] * 8
        stealth_target = [stealth_step] * 8
        accum = [0] * 8
        tripped = False
        for tick in range(1, 16):
            res = jepa_batch_closed_loop_cpu(
                stealth_state,
                stealth_target,
                jepa.pred_k1_q15,
                envelope.eps_q15,
                envelope.max_sq_err_q15,
                envelope.min_margin_q15,
                1024,
                envelope.sub_eps_drift_cap_q15,
                seed_id + 100 + tick,
                sub_eps_accum_init=accum,
            )
            accum = list(res["sub_eps_accum_q15"])  # type: ignore[arg-type]
            if any(int(w) != 0 for w in res["resync_mask"]):  # type: ignore[union-attr]
                tripped = True
                break
        # Breached only if stealth drift was NOT caught by the sub-epsilon integrator
        witnesses.append(
            StressWitness(
                specialist="sub_epsilon_stealth_drift",
                breached=not tripped,
                peak_err_q15=stealth_step * 15 if not tripped else envelope.sub_eps_drift_cap_q15,
                detail="Sub-epsilon integrator caught stealth drift" if tripped else "Stealth drift evaded cap",
                state_q15=stealth_state,
                target_q15=stealth_target,
            )
        )

        # Specialist 4: Correlated Crosstalk + 1-Bit Freivalds Fault Detection
        n = 8
        mat_a = [(jepa.online_enc_q15[i % 8] + j * 13) & 0xFFFFFFFF for i in range(n) for j in range(n)]
        mat_b = [(jepa.pred_k1_q15[i % 8] + j * 7) & 0xFFFFFFFF for i in range(n) for j in range(n)]
        mat_c = matmul_mod2_32(n, mat_a, mat_b)
        mat_c[19] ^= 1  # Inject 1-bit fault
        fv_tamper = freivalds_verify_mod2_32(n, mat_a, mat_b, mat_c, rounds=64, seed=seed_id + 4)
        # Breached only if Freivalds failed to catch the 1-bit fault
        witnesses.append(
            StressWitness(
                specialist="crosstalk_freivalds_1bit_fault",
                breached=bool(fv_tamper["passed"]),
                peak_err_q15=0 if not fv_tamper["passed"] else Q15_MAX,
                detail=(
                    f"Freivalds caught 1-bit fault at round {fv_tamper['failed_round']}"
                    if not fv_tamper["passed"]
                    else "Freivalds missed 1-bit fault"
                ),
                state_q15=[4096, -4096, 4096, -4096, 4096, -4096, 4096, -4096],
                target_q15=[4200, -4180, 4210, -4190, 4220, -4200, 4230, -4210],
            )
        )

        for w in witnesses:
            if w.breached and len(self.hall_of_fame) < 32:
                self.hall_of_fame.append(w)

        return witnesses

    def evaluate_ood_split(
        self, jepa: MultiHorizonJEPA, envelope: EnvelopeState, ood_seeds: Sequence[int] = (9001, 9007, 9013)
    ) -> Dict[str, object]:
        """Held-out out-of-distribution multi-domain trajectories NEVER pushed into the replay buffer."""
        ood_domains = ("dynamical_physics", "materials_lattice", "robotics_control")
        total = 0
        breaches = 0
        sq_err_total = 0
        sq_err_count = 0
        for dom in ood_domains:
            for seed in ood_seeds:
                traj = generate_domain_trajectory(dom, seed, length=10)
                for step_i in range(0, 4):
                    out = jepa_batch_closed_loop_cpu(
                        traj[step_i],
                        traj[step_i + 1],
                        jepa.pred_k1_q15,
                        envelope.eps_q15,
                        envelope.max_sq_err_q15,
                        envelope.min_margin_q15,
                        envelope.clamp_alpha_q15,
                        envelope.sub_eps_drift_cap_q15,
                        seed + step_i,
                    )
                    sq_vals = [int(v) for v in out["sq_err_q15"]]  # type: ignore[union-attr]
                    sq_err_total += sum(sq_vals)
                    sq_err_count += len(sq_vals)
                    total += 1
                    if max(sq_vals) > envelope.max_sq_err_q15:
                        breaches += 1
        return {
            "epistemic_mode": "numerical_scan",
            "ood_cases": total,
            "ood_breaches": breaches,
            "breach_rate": round(breaches / max(1, total), 4),
            "mean_sq_err_q15": sq_err_total // max(1, sq_err_count),
        }

    def evaluate_hall_of_fame(self, jepa: MultiHorizonJEPA, envelope: EnvelopeState) -> Dict[str, object]:
        if not self.hall_of_fame:
            return {"passed": True, "checked": 0, "regressions": 0}
        regressions = 0
        for idx, w in enumerate(self.hall_of_fame):
            if w.specialist == "ibp_corner_sign_flip":
                out = jepa_batch_closed_loop_cpu(
                    w.state_q15,
                    w.target_q15,
                    jepa.pred_k1_q15,
                    envelope.eps_q15,
                    envelope.max_sq_err_q15,
                    envelope.min_margin_q15,
                    envelope.clamp_alpha_q15,
                    envelope.sub_eps_drift_cap_q15,
                    777 + idx,
                )
                if max(int(v) for v in out["sq_err_q15"]) > max(envelope.max_sq_err_q15, w.peak_err_q15):  # type: ignore[union-attr]
                    regressions += 1
            elif w.specialist == "semigroup_k16_amplification":
                sg = jepa.semigroup_consistency_error(jepa.encode_online(w.state_q15))
                if int(sg["total_semigroup_err_q15"]) > max(w.peak_err_q15, max(512, envelope.eps_q15 * 4)):
                    regressions += 1
            elif w.specialist == "sub_epsilon_stealth_drift":
                accum = [0] * len(w.state_q15)
                tripped = False
                for tick in range(1, 16):
                    res = jepa_batch_closed_loop_cpu(
                        w.state_q15,
                        w.target_q15,
                        jepa.pred_k1_q15,
                        envelope.eps_q15,
                        envelope.max_sq_err_q15,
                        envelope.min_margin_q15,
                        1024,
                        envelope.sub_eps_drift_cap_q15,
                        900 + idx * 16 + tick,
                        sub_eps_accum_init=accum,
                    )
                    accum = list(res["sub_eps_accum_q15"])  # type: ignore[arg-type]
                    if any(int(word) != 0 for word in res["resync_mask"]):  # type: ignore[union-attr]
                        tripped = True
                        break
                if not tripped:
                    regressions += 1
            elif w.specialist == "crosstalk_freivalds_1bit_fault":
                fv = jepa.freivalds_certify_weights(seed=0x5A455054 + idx)
                if not bool(fv["passed"]):
                    regressions += 1
        return {"passed": regressions == 0, "checked": len(self.hall_of_fame), "regressions": regressions}


def tighten_bounds_until_sound(
    jepa: MultiHorizonJEPA,
    envelope: EnvelopeState,
    league: RobustnessStressLeague,
    max_iters: int = 6,
) -> Tuple[EnvelopeState, List[Dict[str, object]]]:
    """Tighten `clamp_alpha_q15`, `sub_eps_drift_cap_q15`, and semigroup alignment until league witnesses clear."""
    cur = EnvelopeState(**envelope.__dict__)
    trace: List[Dict[str, object]] = []
    for it in range(max_iters):
        witnesses = league.run_four_specialists(jepa, cur, seed_id=500 + it * 13)
        breached = [w for w in witnesses if w.breached]
        trace.append(
            {
                "iter": it + 1,
                "breach_count": len(breached),
                "clamp_alpha_q15": cur.clamp_alpha_q15,
                "max_sq_err_q15": cur.max_sq_err_q15,
                "sub_eps_drift_cap_q15": cur.sub_eps_drift_cap_q15,
            }
        )
        if not breached:
            break
        for w in breached:
            if w.specialist == "ibp_corner_sign_flip":
                cur.clamp_alpha_q15 = clamp_q15(min(Q15_MAX, cur.clamp_alpha_q15 + 4096), 1024, Q15_MAX)
            elif w.specialist == "sub_epsilon_stealth_drift":
                cur.sub_eps_drift_cap_q15 = clamp_q15(max(64, cur.sub_eps_drift_cap_q15 // 2), 64, Q15_MAX)
            elif w.specialist == "semigroup_k16_amplification":
                jepa.align_semigroup_step(blend=0.6)
    return cur, trace


def combined_discovery_loop(
    lean_graph: Dict[str, object],
    domain_id: str = "quantum_control",
    rounds: int = 3,
    seed_id: int = 1337,
) -> Dict[str, object]:
    """Full Attack/Stress -> Tighten -> Learn (IBP + Replay) -> Shadow Promote -> Certify loop."""
    coverage = ProofCoverageIndex(lean_graph)
    ceiling = ProofGuidedCeilingBreaker(coverage)
    league = RobustnessStressLeague()
    fleet = LocalAgentFleet()
    envelope = EnvelopeState()
    round_logs: List[Dict[str, object]] = []

    for r in range(rounds):
        traj = generate_domain_trajectory(domain_id, seed_id + r * 29, length=24)
        scan = ceiling.run_scan(envelope, fleet.jepa, seed_id=seed_id + r * 37, trials=48)
        witnesses = league.run_four_specialists(fleet.jepa, envelope, seed_id=seed_id + r * 41)
        tightened_env, tighten_trace = tighten_bounds_until_sound(fleet.jepa, envelope, league)
        envelope = tightened_env

        for t_idx in range(0, min(6, len(traj) - 17)):
            risk_feats = [
                clamp_q15(envelope.eps_q15 * 16),
                clamp_q15(envelope.clamp_alpha_q15),
                clamp_q15(envelope.max_resync_ticks * 256),
                clamp_q15(int(scan["worst_observed_sq_err_q15"])),
                16384 if any(w.breached for w in witnesses) else 2048,
                8192,
                6144,
                clamp_q15(abs(traj[t_idx][0])),
                0,
            ]
            fleet.replay.push(
                ReplaySample(
                    priority_q15=max(1024, int(scan["worst_observed_sq_err_q15"])),
                    domain_id=domain_id,
                    obs_t=traj[t_idx],
                    obs_t1=traj[t_idx + 1],
                    obs_t4=traj[t_idx + 4],
                    obs_t16=traj[t_idx + 16],
                    risk_features_q15=risk_feats,
                    risk_label_q15=24576 if any(w.breached for w in witnesses) else 6144,
                    specialist_tag=witnesses[0].specialist,
                )
            )

        promo = fleet.shadow_train_and_promote(
            ood_eval_fn=lambda m: league.evaluate_ood_split(m, envelope),
            hall_of_fame_eval_fn=lambda m: league.evaluate_hall_of_fame(m, envelope),
            batch_latents_obs=traj[:12],
            ibp_radius_q15=256,
        )
        round_logs.append(
            {
                "round": r + 1,
                "breaches_before_tighten": sum(1 for w in witnesses if w.breached),
                "tighten_steps": len(tighten_trace),
                "promotion": promo,
                "worst_sq_err_q15": scan["worst_observed_sq_err_q15"],
                "surrogate_ceiling_q15": scan["surrogate_predicted_ceiling_q15"],
                "benford_anomalous": scan["benford_audit"]["anomalous"],  # type: ignore[index]
            }
        )

    final_traj = generate_domain_trajectory(domain_id, seed_id + 999, length=8)
    agent_plan = fleet.build_agent_plan(
        domain_id=domain_id,
        envelope=envelope,
        state_q15=final_traj[0],
        target_q15=final_traj[1],
        sub_eps_accum_q15=[0] * 8,
        mean_sq_err_q15=int(round_logs[-1]["worst_sq_err_q15"]),
        risk_features_q15=[4096, 8192, 8192, 4096, 0, 8192, 4096, 12000, 0],
        lean_lookup=coverage.lookup,
    )
    return {
        "epistemic_mode": "numerical_scan",
        "domain_id": domain_id,
        "final_envelope": envelope.__dict__,
        "jepa": fleet.jepa,
        "risk_weights_q15": fleet.risk_weights_q15,
        "agent_plan": agent_plan,
        "rounds": round_logs,
    }
