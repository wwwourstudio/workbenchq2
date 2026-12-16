"""Stage 3 Neural LocalAgentFleet, Prioritized Replay Buffer, Online-Trained Q15 Risk MLP,
Pareto Utility Floor, and Atomic Shadow-Weight Promotion/Rollback Gate.

Zero external LLM calls. Emits `artifacts/agent_plan.json` with explicit `epistemic_mode`.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

from q15_core import (
    Q15_MAX,
    Q15_MIN,
    clamp_q15,
    default_risk_mlp_weights,
    ivl_exp_enclosure,
    make_q15_interval,
    mul_q15,
    neural_dispatch_risk_q15,
    ibp_dispatch_risk_q15,
    proved_max_resync_ticks,
)
from semigroup_jepa import MultiHorizonJEPA


@dataclass
class ReplaySample:
    priority_q15: int
    domain_id: str
    obs_t: List[int]
    obs_t1: List[int]
    obs_t4: List[int]
    obs_t16: List[int]
    risk_features_q15: List[int]
    risk_label_q15: int
    specialist_tag: str


class PrioritizedReplayBuffer:
    """Bounded deterministic ring buffer ordered by surprise & stress severity."""

    def __init__(self, capacity: int = 128) -> None:
        self.capacity = capacity
        self.items: List[ReplaySample] = []

    def push(self, sample: ReplaySample) -> None:
        self.items.append(sample)
        self.items.sort(key=lambda s: s.priority_q15, reverse=True)
        if len(self.items) > self.capacity:
            self.items = self.items[: self.capacity]

    def top_k(self, k: int) -> List[ReplaySample]:
        return self.items[: max(0, k)]


@dataclass
class EnvelopeState:
    eps_q15: int = 128
    max_sq_err_q15: int = 8192
    min_margin_q15: int = 512
    clamp_alpha_q15: int = 8192
    sub_eps_drift_cap_q15: int = 512
    max_resync_ticks: int = field(default_factory=lambda: proved_max_resync_ticks(128, 16384))


class LocalAgentFleet:
    """Four local Q15 neural agents + online-trained Zeptoverse 9->16->8->1 Risk MLP."""

    def __init__(
        self,
        jepa: Optional[MultiHorizonJEPA] = None,
        risk_weights_q15: Optional[List[int]] = None,
        pareto_min_silence_pct: float = 55.0,
    ) -> None:
        self.jepa = jepa if jepa is not None else MultiHorizonJEPA()
        self.risk_weights_q15 = (
            list(risk_weights_q15) if risk_weights_q15 is not None else default_risk_mlp_weights()
        )
        self.pareto_min_silence_pct = pareto_min_silence_pct
        self.replay = PrioritizedReplayBuffer(capacity=128)
        self.promotion_history: List[Dict[str, object]] = []

    def surprise_scorer_agent(
        self,
        state_q15: Sequence[int],
        target_q15: Sequence[int],
        eps_q15: int,
        pred_q15: Optional[Sequence[int]] = None,
    ) -> Dict[str, object]:
        """Woken only by Zeptoverse Free-Will non-zero compacted JEPA predictor spikes."""
        baseline = (
            list(pred_q15)
            if pred_q15 is not None
            else [mul_q15(state_q15[i], self.jepa.pred_k1_q15[i % 8]) for i in range(len(state_q15))]
        )
        spikes: List[Tuple[int, int]] = []
        suppressed = 0
        for idx, (p, t) in enumerate(zip(baseline, target_q15)):
            delta = abs(clamp_q15(t - p))
            if delta <= eps_q15:
                suppressed += 1
            else:
                spikes.append((idx, delta))
        total = max(1, len(state_q15))
        silence_pct = round((suppressed / total) * 100.0, 2)
        mean_spike = sum(d for _, d in spikes) // max(1, len(spikes)) if spikes else 0
        return {
            "agent": "SurpriseScorerAgent",
            "epistemic_mode": "numerical_scan",
            "woken": len(spikes) > 0,
            "suppressed_count": suppressed,
            "emitted_spike_count": len(spikes),
            "silence_pct": silence_pct,
            "mean_spike_q15": mean_spike,
            "top_spike_indices": [idx for idx, _ in spikes[:8]],
        }

    def drift_guard_agent(
        self,
        envelope: EnvelopeState,
        sub_eps_accum_q15: Sequence[int],
        mean_sq_err_q15: int,
    ) -> Dict[str, object]:
        """Guards quadratic norm-drift, sub-epsilon stealth accumulation, and sound exp enclosure."""
        peak_accum = max((abs(v) for v in sub_eps_accum_q15), default=0)
        decay_lo = -max(0.01, envelope.eps_q15 / 32768.0 + 0.04)
        decay_hi = -max(0.0, envelope.eps_q15 / 32768.0 - 0.02)
        exp_ivl = ivl_exp_enclosure(decay_lo, decay_hi)
        stealth_alert = peak_accum >= int(envelope.sub_eps_drift_cap_q15 * 0.8)
        sq_alert = mean_sq_err_q15 > envelope.max_sq_err_q15
        return {
            "agent": "DriftGuardAgent",
            "epistemic_mode": "numerical_scan",
            "peak_sub_eps_accum_q15": peak_accum,
            "sub_eps_stealth_alert": stealth_alert,
            "quadratic_drift_alert": sq_alert,
            "exp_enclosure": exp_ivl,
            "recommended_action": "force_resync_and_tighten" if (stealth_alert or sq_alert) else "nominal",
        }

    def gate_envelope_mutator_agent(
        self,
        envelope: EnvelopeState,
        surprise_report: Dict[str, object],
        drift_report: Dict[str, object],
        risk_score_q15: int,
    ) -> Dict[str, object]:
        """Proposes Pareto-admissible envelope updates without collapsing Free-Will silence."""
        silence_pct = float(surprise_report["silence_pct"])
        next_eps = envelope.eps_q15
        next_alpha = envelope.clamp_alpha_q15
        next_cap = envelope.sub_eps_drift_cap_q15
        rationale = "Envelope satisfies Pareto silence floor and risk threshold."

        if drift_report["sub_eps_stealth_alert"]:
            next_cap = clamp_q15(max(128, int(envelope.sub_eps_drift_cap_q15 * 0.8)), 64, Q15_MAX)
            rationale = "Tightened sub_eps_drift_cap_q15 to block cumulative sub-epsilon drift."
        if risk_score_q15 > 21000 and silence_pct > self.pareto_min_silence_pct + 5.0:
            next_eps = clamp_q15(max(32, int(envelope.eps_q15 * 0.9)), 0, Q15_MAX)
            next_alpha = clamp_q15(min(16384, envelope.clamp_alpha_q15 + 512), 1024, Q15_MAX)
            rationale = "Elevated Risk MLP score; tightened eps_q15 while honoring Pareto silence floor."
        elif silence_pct < self.pareto_min_silence_pct:
            # Anti-reward-hacking floor: prevent collapsing eps_q15 -> 0
            next_eps = clamp_q15(min(1024, envelope.eps_q15 + 32), 0, Q15_MAX)
            rationale = "Pareto anti-reward-hacking floor raised eps_q15 to preserve 0-byte Free-Will savings."

        return {
            "agent": "GateEnvelopeMutatorAgent",
            "epistemic_mode": "numerical_scan",
            "pareto_floor_honored": silence_pct >= self.pareto_min_silence_pct or next_eps > envelope.eps_q15,
            "proposed_envelope": {
                "eps_q15": next_eps,
                "max_sq_err_q15": envelope.max_sq_err_q15,
                "min_margin_q15": envelope.min_margin_q15,
                "clamp_alpha_q15": next_alpha,
                "sub_eps_drift_cap_q15": next_cap,
                "max_resync_ticks": envelope.max_resync_ticks,
            },
            "rationale": rationale,
        }

    def symbolic_counterexample_agent(
        self,
        envelope: EnvelopeState,
        ibp_width_q15: int,
        lean_lookup: Optional[object] = None,
    ) -> Dict[str, object]:
        """Synthesizes a zero-stub Lean 4 candidate lemma + witness, deduplicated via LeanGraphLookup."""
        tag = f"cegis_env_eps{envelope.eps_q15}_cap{envelope.sub_eps_drift_cap_q15}"
        already_proved = False
        proved_domains: List[str] = []
        if lean_lookup is not None and hasattr(lean_lookup, "has_theorem"):
            already_proved = bool(lean_lookup.has_theorem(tag))  # type: ignore[attr-defined]
            if hasattr(lean_lookup, "proved_domains"):
                proved_domains = sorted(str(d) for d in lean_lookup.proved_domains())  # type: ignore[attr-defined]
        lemma_source = (
            f"theorem {tag} :\n"
            f"    envelopeValid {{ epsQ15 := {envelope.eps_q15}, maxSqErrQ15 := {envelope.max_sq_err_q15}, "
            f"minMarginQ15 := {envelope.min_margin_q15}, clampAlphaQ15 := {envelope.clamp_alpha_q15}, "
            f"subEpsDriftCapQ15 := {envelope.sub_eps_drift_cap_q15}, maxResyncTicks := {envelope.max_resync_ticks} }} := by\n"
            f"  unfold envelopeValid Q15_MIN Q15_MAX\n"
            f"  omega\n"
        )
        witness_source = (
            f"theorem witness_{tag} : ∃ e : ShardEnvelope, envelopeValid e :=\n"
            f"  ⟨{{ epsQ15 := {envelope.eps_q15}, maxSqErrQ15 := {envelope.max_sq_err_q15}, "
            f"minMarginQ15 := {envelope.min_margin_q15}, clampAlphaQ15 := {envelope.clamp_alpha_q15}, "
            f"subEpsDriftCapQ15 := {envelope.sub_eps_drift_cap_q15}, maxResyncTicks := {envelope.max_resync_ticks} }}, {tag}⟩\n"
        )
        return {
            "agent": "SymbolicCounterexampleAgent",
            "epistemic_mode": "numerical_scan",
            "candidate_lemma_name": tag,
            "already_proved_in_lean": already_proved,
            "known_proved_domains": proved_domains,
            "ibp_width_q15": ibp_width_q15,
            "lemma_source": lemma_source,
            "witness_source": witness_source,
        }

    def train_risk_mlp_shadow(
        self, base_weights: Sequence[int], samples: Sequence[ReplaySample]
    ) -> List[int]:
        """Online 3-layer Q15 ReLU backpropagation on a shadow copy of the 9->16->8->1 Risk MLP."""
        shadow = list(base_weights)
        for sample in samples:
            feats = sample.risk_features_q15
            # Forward pass caching hidden ReLU activations
            h1 = [0] * 16
            for j in range(16):
                acc = int(shadow[144 + j])
                for i in range(9):
                    acc += mul_q15(feats[i], shadow[j * 9 + i])
                h1[j] = clamp_q15(acc, 0, Q15_MAX) if acc > 0 else 0

            h2 = [0] * 8
            for k in range(8):
                acc = int(shadow[288 + k])
                for j in range(16):
                    acc += mul_q15(h1[j], shadow[160 + k * 16 + j])
                h2[k] = clamp_q15(acc, 0, Q15_MAX) if acc > 0 else 0

            pred = neural_dispatch_risk_q15(feats, shadow)
            err = clamp_q15(sample.risk_label_q15 - pred)

            # Backprop Layer 3 (8 -> 1) -> d_h2
            d_h2 = [0] * 8
            for k in range(8):
                w3_k = shadow[296 + k]
                if h2[k] > 0:
                    d_h2[k] = mul_q15(err, w3_k)
                    d_w3 = clamp_q15(mul_q15(err, h2[k]) >> 3, -512, 512)
                    shadow[296 + k] = clamp_q15(w3_k + d_w3)
            shadow[304] = clamp_q15(shadow[304] + clamp_q15(err >> 3, -512, 512))

            # Backprop Layer 2 (16 -> 8) -> d_h1
            d_h1 = [0] * 16
            for k in range(8):
                if h2[k] <= 0:
                    continue
                gk = d_h2[k]
                shadow[288 + k] = clamp_q15(shadow[288 + k] + clamp_q15(gk >> 3, -512, 512))
                for j in range(16):
                    w2_kj = shadow[160 + k * 16 + j]
                    if h1[j] > 0:
                        d_h1[j] = clamp_q15(d_h1[j] + mul_q15(gk, w2_kj))
                        d_w2 = clamp_q15(mul_q15(gk, h1[j]) >> 3, -512, 512)
                        shadow[160 + k * 16 + j] = clamp_q15(w2_kj + d_w2)

            # Backprop Layer 1 (9 -> 16)
            for j in range(16):
                if h1[j] <= 0:
                    continue
                gj = d_h1[j]
                shadow[144 + j] = clamp_q15(shadow[144 + j] + clamp_q15(gj >> 4, -512, 512))
                for i in range(9):
                    d_w1 = clamp_q15(mul_q15(gj, feats[i]) >> 4, -512, 512)
                    shadow[j * 9 + i] = clamp_q15(shadow[j * 9 + i] + d_w1)
        return shadow

    def _risk_mlp_mse(self, weights: Sequence[int], samples: Sequence[ReplaySample]) -> int:
        if not samples:
            return 0
        total = 0
        for s in samples:
            diff = s.risk_label_q15 - neural_dispatch_risk_q15(s.risk_features_q15, weights)
            total += (diff * diff) >> 15
        return total // len(samples)

    def shadow_train_and_promote(
        self,
        ood_eval_fn,
        hall_of_fame_eval_fn,
        batch_latents_obs: Sequence[Sequence[int]],
        ibp_radius_q15: int = 256,
    ) -> Dict[str, object]:
        """Atomic Shadow-Weight Promotion Gate: promotes only if all integrity & strict non-regression checks pass."""
        shadow_jepa = self.jepa.clone()
        top_samples = self.replay.top_k(12)
        for s in top_samples:
            shadow_jepa.train_step_q15(s.obs_t, s.obs_t1, s.obs_t4, s.obs_t16, ibp_radius_q15=ibp_radius_q15)
        shadow_risk = self.train_risk_mlp_shadow(self.risk_weights_q15, top_samples)
        risk_mse_before = self._risk_mlp_mse(self.risk_weights_q15, top_samples)
        risk_mse_after = self._risk_mlp_mse(shadow_risk, top_samples)
        risk_improved_or_equal = risk_mse_after <= risk_mse_before

        latents = [shadow_jepa.encode_online(obs) for obs in batch_latents_obs]
        vicreg = shadow_jepa.evaluate_vicreg_and_gram(latents)
        freivalds = shadow_jepa.freivalds_certify_weights(seed=0x5A455054 + shadow_jepa.step_count)
        ood_before = ood_eval_fn(self.jepa)
        ood_after = ood_eval_fn(shadow_jepa)
        hof_after = hall_of_fame_eval_fn(shadow_jepa)

        ood_breach_ok = float(ood_after["breach_rate"]) <= float(ood_before["breach_rate"])
        ood_mse_before = int(ood_before.get("mean_sq_err_q15", 0))
        ood_mse_after = int(ood_after.get("mean_sq_err_q15", 0))
        ood_mse_ok = ood_mse_after <= ood_mse_before

        promoted = (
            bool(vicreg["healthy"])
            and bool(freivalds["passed"])
            and ood_breach_ok
            and ood_mse_ok
            and bool(hof_after["passed"])
        )

        record = {
            "promoted": promoted,
            "epistemic_mode": "numerical_scan",
            "vicreg_healthy": vicreg["healthy"],
            "freivalds_passed": freivalds["passed"],
            "ood_breach_before": ood_before["breach_rate"],
            "ood_breach_after": ood_after["breach_rate"],
            "ood_mse_before_q15": ood_mse_before,
            "ood_mse_after_q15": ood_mse_after,
            "risk_mse_before_q15": risk_mse_before,
            "risk_mse_after_q15": risk_mse_after,
            "hall_of_fame_passed": hof_after["passed"],
            "action": "promoted_shadow_to_active" if promoted else "rolled_back_to_active",
        }
        if promoted:
            self.jepa = shadow_jepa
            if risk_improved_or_equal:
                self.risk_weights_q15 = shadow_risk
        self.promotion_history.append(record)
        return record

    def build_agent_plan(
        self,
        domain_id: str,
        envelope: EnvelopeState,
        state_q15: Sequence[int],
        target_q15: Sequence[int],
        sub_eps_accum_q15: Sequence[int],
        mean_sq_err_q15: int,
        risk_features_q15: Sequence[int],
        output_path: Optional[Path] = None,
        lean_lookup: Optional[object] = None,
    ) -> Dict[str, object]:
        surprise = self.surprise_scorer_agent(state_q15, target_q15, envelope.eps_q15)
        drift = self.drift_guard_agent(envelope, sub_eps_accum_q15, mean_sq_err_q15)
        risk_q15 = neural_dispatch_risk_q15(risk_features_q15, self.risk_weights_q15)
        risk_boxes = [make_q15_interval(f - 128, f + 128) for f in risk_features_q15]
        risk_ibp = ibp_dispatch_risk_q15(risk_boxes, self.risk_weights_q15)
        mutator = self.gate_envelope_mutator_agent(envelope, surprise, drift, risk_q15)
        ibp_jepa = self.jepa.ibp_horizon_box(state_q15[:8], radius_q15=256)
        symbolic = self.symbolic_counterexample_agent(
            envelope, int(ibp_jepa["max_width_k1_q15"]), lean_lookup=lean_lookup
        )

        plan: Dict[str, object] = {
            "schema_version": "agent_plan_v1",
            "epistemic_mode": "numerical_scan",
            "domain_id": domain_id,
            "zero_external_ai": True,
            "risk_mlp_q15": risk_q15,
            "risk_mlp_ibp_box_q15": [risk_ibp.lo, risk_ibp.hi],
            "agents": [surprise, drift, mutator, symbolic],
        }
        if output_path is not None:
            output_path.parent.mkdir(parents=True, exist_ok=True)
            output_path.write_text(json.dumps(plan, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        return plan
