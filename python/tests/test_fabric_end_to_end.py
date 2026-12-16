"""Stage 1-4 Automated Test Suite (`unittest` & `pytest` compatible)."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))

from ceiling_and_robustness import (
    ProofCoverageIndex,
    RobustnessStressLeague,
    benford_leading_digit_audit,
    combined_discovery_loop,
)
from end_to_end_cli import dispatch_jepa_shard, verify_and_resolve_window_hash
from export_lean_graph import export_lean_graph, find_forbidden_tokens
from local_agents import EnvelopeState
from promote_candidate_lemmas import (
    export_proof_coverage_from_axioms,
    parse_axiom_probe_output,
    promote_candidate_lemma,
)
from q15_core import (
    Q15_MAX,
    Q15_MIN,
    clamp_step_q15,
    decode_q15_bundle,
    default_risk_mlp_weights,
    encode_q15_bundle,
    freivalds_verify_mod2_32,
    ibp_dispatch_risk_q15,
    ivl_exp_enclosure,
    make_q15_interval,
    matmul_mod2_32,
    mul_q15,
    neural_dispatch_risk_q15,
)
from semigroup_jepa import MultiHorizonJEPA, TestTimeJEPAAdapter


class Stage1LeanAndPromotionTests(unittest.TestCase):
    def test_lean_graph_exports_clean_with_zero_forbidden_tokens(self) -> None:
        graph = export_lean_graph(ROOT / "lean")
        self.assertEqual(graph["schema_version"], "lean_graph_v1")
        self.assertTrue(graph["forbidden_tokens_clean"])
        self.assertTrue(graph["quarantine_isolated"])
        self.assertGreaterEqual(int(graph["theorem_count"]), 10)
        self.assertGreaterEqual(int(graph["non_vacuity_witness_count"]), 4)

    def test_promotion_gate_rejects_sorry_and_native_decide(self) -> None:
        bad = promote_candidate_lemma(
            "bad_lemma",
            "theorem bad_lemma : True := by sorry",
            "'bad_lemma' depends on axioms: [sorryAx]",
            "theorem witness_bad : True := trivial",
        )
        self.assertFalse(bad["promoted"])
        self.assertIn("native_decide", find_forbidden_tokens("theorem x : 1 = 1 := by native_decide"))

    def test_promotion_gate_accepts_clean_tier1_lemma(self) -> None:
        good = promote_candidate_lemma(
            "clean_q15_bound",
            "theorem clean_q15_bound : (0 : Int) ≤ 128 := by omega",
            "'clean_q15_bound' depends on axioms: [propext, Quot.sound]",
            "theorem witness_clean : ∃ x : Int, 0 ≤ x := ⟨128, by omega⟩",
            require_tier1=True,
        )
        self.assertTrue(good["promoted"])
        self.assertEqual(good["epistemic_mode"], "formally_proved")
        cov = export_proof_coverage_from_axioms(
            parse_axiom_probe_output("'t1' depends on axioms: [Classical.choice]"),
            require_tier1=True,
        )
        self.assertFalse(cov["all_passed"])


class Stage2Q15ParityAndChaosTests(unittest.TestCase):
    def test_q15_extremes_and_exp_enclosure_soundness(self) -> None:
        self.assertEqual(mul_q15(Q15_MIN, Q15_MIN), Q15_MAX)
        self.assertEqual(mul_q15(Q15_MAX, Q15_MAX), 32766)
        self.assertEqual(clamp_step_q15(Q15_MIN, Q15_MAX, 8192), -24576)
        for x in (-12.0, -8.0, -4.0, 0.0, 4.0, 8.0, 12.0):
            iv = ivl_exp_enclosure(x - 0.05, x + 0.05)
            self.assertTrue(iv["valid"], f"Failed exp enclosure at x={x}: {iv}")

    def test_q15_bundle_codec_and_chaos_rejection(self) -> None:
        weights = default_risk_mlp_weights()
        raw = encode_q15_bundle(weights)
        decoded, sha = decode_q15_bundle(raw)
        self.assertEqual(decoded, weights)
        with self.assertRaises(ValueError):
            decode_q15_bundle(raw[:-2])
        with self.assertRaises(ValueError):
            decode_q15_bundle(raw, expected_sha256="0" * 64)
        self.assertEqual(len(sha), 64)

    def test_risk_mlp_ibp_encloses_exact_point_eval(self) -> None:
        weights = default_risk_mlp_weights()
        feats = [2048, 8192, 4096, 12000, 16384, 6000, 5000, 10000, 0]
        exact = neural_dispatch_risk_q15(feats, weights)
        boxes = [make_q15_interval(f - 128, f + 128) for f in feats]
        iv = ibp_dispatch_risk_q15(boxes, weights)
        self.assertLessEqual(iv.lo, exact)
        self.assertLessEqual(exact, iv.hi)

    def test_freivalds_catches_one_bit_fault(self) -> None:
        a = [1, 2, 3, 4]
        b = [5, 6, 7, 8]
        c = matmul_mod2_32(2, a, b)
        self.assertTrue(freivalds_verify_mod2_32(2, a, b, c, rounds=64)["passed"])
        c[2] ^= 1
        self.assertFalse(freivalds_verify_mod2_32(2, a, b, c, rounds=64)["passed"])


class Stage3And4AgentJepaAndReceiptTests(unittest.TestCase):
    def test_semigroup_jepa_tta_budget_and_freivalds(self) -> None:
        jepa = MultiHorizonJEPA()
        self.assertTrue(jepa.freivalds_certify_weights()["passed"])
        tta = TestTimeJEPAAdapter(base_model=jepa, max_steps=3, max_delta_q15=512, cumulative_drift_cap_q15=2048)
        obs = [8192, -8192, 12000, -12000, 4096, -4096, 16000, -16000]
        tgt = [9000, -7000, 13000, -11000, 5000, -3000, 16500, -15000]
        for _ in range(3):
            tta.adapt_step(obs, tgt)
        fourth = tta.adapt_step(obs, tgt)
        self.assertFalse(fourth["adapted"])

    def test_discovery_loop_and_time_travel_receipt_replay(self) -> None:
        graph = export_lean_graph(ROOT / "lean")
        summary = combined_discovery_loop(graph, domain_id="robotics_control", rounds=2, seed_id=4242)
        env = summary["final_envelope"]
        state = [16384, -16384, 8192, -8192, 4096, -4096, 32767, -32768]
        target = [16450, -16200, 8250, -8050, 4120, -4010, 32700, -32700]
        weights = summary["jepa"].pred_k1_q15
        res = dispatch_jepa_shard(
            endpoint_url=None,
            domain_hash="b" * 64,
            prev_window_hash="0" * 64,
            window_nonce=1,
            seed_id=4242,
            eps_q15=int(env["eps_q15"]),
            max_sq_err_q15=int(env["max_sq_err_q15"]),
            min_margin_q15=int(env["min_margin_q15"]),
            clamp_alpha_q15=int(env["clamp_alpha_q15"]),
            sub_eps_drift_cap_q15=int(env["sub_eps_drift_cap_q15"]),
            state_q15=state,
            target_q15=target,
            weights_q15=weights,
        )
        receipt = {
            "domain_hash": res["domain_hash"],
            "prev_window_hash": res["prev_window_hash"],
            "window_nonce": res["window_nonce"],
            "seed_id": res["seed_id"],
            "envelope": env,
            "state_q15": state,
            "target_q15": target,
            "weights_q15": weights,
            "digest_hex": res["digest_hex"],
            "sealed_window_hash": res["sealed_window_hash"],
            "signer_pubkey_hex": res["signer_pubkey_hex"],
            "window_sig_hex": res["window_sig_hex"],
        }
        check = verify_and_resolve_window_hash(
            receipt, expected_pubkey_hex=str(res["signer_pubkey_hex"])
        )
        self.assertTrue(check["valid"])
        self.assertTrue(check["signature_valid"])

        # Tamper 1 character -> must fail closed
        tampered = dict(receipt, digest_hex="f" * 64)
        self.assertFalse(verify_and_resolve_window_hash(tampered)["valid"])

        # Forge/flip 1 bit of Ed25519 signature -> must fail closed even if digest & seal match
        bad_sig_char = "0" if str(res["window_sig_hex"])[0] != "0" else "1"
        tampered_sig = dict(receipt, window_sig_hex=bad_sig_char + str(res["window_sig_hex"])[1:])
        sig_check = verify_and_resolve_window_hash(tampered_sig)
        self.assertFalse(sig_check["valid"])
        self.assertFalse(sig_check["signature_valid"])

        # Missing signature -> must fail closed
        unsigned = {k: v for k, v in receipt.items() if k not in ("signer_pubkey_hex", "window_sig_hex")}
        self.assertFalse(verify_and_resolve_window_hash(unsigned)["valid"])

        # Benford audit smoke test
        bf = benford_leading_digit_audit([123, 245, 312, 489, 512, 198, 165, 290, 740, 812])
        self.assertEqual(bf["epistemic_mode"], "numerical_scan")
        self.assertEqual(bf["sample_count"], 10)

    def test_audit_regressions_lean_gate_jepa_sign_mlp_backprop_and_ood_rollback(self) -> None:
        from export_lean_graph import strip_lean_comments
        from local_agents import LocalAgentFleet, ReplaySample

        # 1. Nested Lean block comment stripping cannot hide forbidden tokens
        nested = "/- outer /- inner -/ still comment -/ theorem bad : True := by sorry"
        self.assertIn("sorry", find_forbidden_tokens(nested))
        self.assertEqual(strip_lean_comments("/- a /- b -/ c -/ ok").strip(), "ok")

        # 2. Promotion gate rejects unrelated-symbol axiom probe & raw `axiom` injection
        unrelated_probe = promote_candidate_lemma(
            "target_lemma",
            "theorem target_lemma : (0 : Int) ≤ 1 := by omega",
            "'some_other_theorem' depends on axioms: [propext]",
            "theorem witness_target : ∃ x : Int, 0 ≤ x := ⟨1, by omega⟩",
        )
        self.assertFalse(unrelated_probe["promoted"])

        raw_axiom = promote_candidate_lemma(
            "sneaky_lemma",
            "axiom bogus : False\ntheorem sneaky_lemma : False := bogus",
            "'sneaky_lemma' depends on axioms: [propext]",
            "theorem witness_sneaky : True := trivial",
        )
        self.assertFalse(raw_axiom["promoted"])

        # 3. Negative-input Semigroup-JEPA training genuinely reduces prediction error (sign bug check)
        jepa = MultiHorizonJEPA()
        obs_neg = [-16384] * 8
        # True dynamics: decay factor 0.65 -> ~21299 Q15
        obs_t1 = [mul_q15(x, 21299) for x in obs_neg]
        obs_t4 = [mul_q15(x, 5849) for x in obs_neg]
        obs_t16 = [mul_q15(x, 128) for x in obs_neg]
        z0_before = jepa.encode_online(obs_neg)
        zt1_before = jepa.encode_target(obs_t1)
        p1_before = jepa.predict_horizon(z0_before, 1)
        err_before = sum(abs(zt1_before[i] - p1_before[i]) for i in range(8))
        for _ in range(12):
            jepa.train_step_q15(obs_neg, obs_t1, obs_t4, obs_t16, ibp_radius_q15=128, lr=0.12)
        z0_after = jepa.encode_online(obs_neg)
        zt1_after = jepa.encode_target(obs_t1)
        p1_after = jepa.predict_horizon(z0_after, 1)
        err_after = sum(abs(zt1_after[i] - p1_after[i]) for i in range(8))
        self.assertLess(err_after, err_before)

        # 4. Risk MLP 3-layer backprop reduces MSE without cloning hidden neurons identically
        fleet = LocalAgentFleet()
        samples = [
            ReplaySample(
                priority_q15=8192,
                domain_id="quantum_control",
                obs_t=[4096] * 8,
                obs_t1=[3800] * 8,
                obs_t4=[3000] * 8,
                obs_t16=[1200] * 8,
                risk_features_q15=[4096, 8192, 4096, 20000, 16384, 12000, 8192, 16384, 0],
                risk_label_q15=28000,
                specialist_tag="ibp_corner_sign_flip",
            ),
            ReplaySample(
                priority_q15=4096,
                domain_id="quantum_control",
                obs_t=[2048] * 8,
                obs_t1=[1900] * 8,
                obs_t4=[1500] * 8,
                obs_t16=[600] * 8,
                risk_features_q15=[1024, 4096, 2048, 1024, 0, 1024, 1024, 2048, 0],
                risk_label_q15=4096,
                specialist_tag="nominal",
            ),
        ]
        mse_before = fleet._risk_mlp_mse(fleet.risk_weights_q15, samples)
        w = list(fleet.risk_weights_q15)
        for _ in range(15):
            w = fleet.train_risk_mlp_shadow(w, samples)
        mse_after = fleet._risk_mlp_mse(w, samples)
        self.assertLess(mse_after, mse_before)
        # Verify layer-1 hidden neurons stay distinct (no identical-gradient cloning)
        row0 = w[0:9]
        row1 = w[9:18]
        self.assertNotEqual(row0, row1)

        # 5. Strict OOD regression causes atomic rollback
        fleet2 = LocalAgentFleet()
        for s in samples:
            fleet2.replay.push(s)
        calls = {"n": 0}

        def regressing_ood(_model):
            calls["n"] += 1
            return {"breach_rate": 0.0, "mean_sq_err_q15": 100 if calls["n"] == 1 else 120}

        promo = fleet2.shadow_train_and_promote(
            ood_eval_fn=regressing_ood,
            hall_of_fame_eval_fn=lambda _m: {"passed": True},
            batch_latents_obs=[[8192, -8192, 12000, -12000, 16000, -16000, 6000, -6000],
                               [-8192, 8192, -12000, 12000, -16000, 16000, -6000, 6000]],
        )
        self.assertFalse(promo["promoted"])
        self.assertEqual(promo["action"], "rolled_back_to_active")

    def test_lean_build_log_axiom_tiers_and_convergence_and_committee(self) -> None:
        import tempfile
        from export_lean_graph import parse_lean_build_log
        from q15_core import (
            clamp_step_q15,
            evaluate_q15_committee,
            proved_max_resync_ticks,
            select_committee_active_samples,
        )

        # 1. Distinguish tier1_constructive vs tier1_classical vs unverified from real `#print axioms`
        sample_log = "\n".join([
            "'Library.Core.Q15Bounds.clampQ15_bounded' depends on axioms: [propext, Quot.sound]",
            "'Library.Core.Q15Bounds.mulQ15_no_i32_overflow' depends on axioms: [propext, Classical.choice, Quot.sound]",
            "'Library.VerifiedCandidates.q15_corner_extremes_bounded' depends on axioms: [propext, sorryAx]",
        ])
        parsed = parse_lean_build_log(sample_log)
        self.assertIn("clampQ15_bounded", parsed)
        with tempfile.TemporaryDirectory() as tmp:
            log_file = Path(tmp) / "build.log"
            log_file.write_text(sample_log, encoding="utf-8")
            graph = export_lean_graph(ROOT / "lean", build_log_path=log_file)
            self.assertEqual(graph["axiom_audit_mode"], "lean_print_axioms")
            by_name = {n["name"]: n for n in graph["nodes"]}  # type: ignore[index]
            self.assertEqual(by_name["clampQ15_bounded"]["axiom_tier"], "tier1_constructive")
            self.assertFalse(by_name["clampQ15_bounded"]["classical_choice_used"])
            self.assertEqual(by_name["mulQ15_no_i32_overflow"]["axiom_tier"], "tier1_classical")
            self.assertTrue(by_name["mulQ15_no_i32_overflow"]["classical_choice_used"])
            self.assertEqual(by_name["q15_corner_extremes_bounded"]["axiom_tier"], "unverified")
            self.assertEqual(by_name["clampQ15_monotone"]["axiom_tier"], "unaudited_static")

        # 2. Proved max_resync_ticks bound brings worst-case corners within eps in <= ticks steps
        for eps in (1, 64, 128, 320, 1024):
            for alpha in (16384, 24576, 32767):
                budget = proved_max_resync_ticks(eps, alpha)
                for pred, tgt in ((Q15_MIN, Q15_MAX), (Q15_MAX, Q15_MIN)):
                    cur = pred
                    for _ in range(budget):
                        cur = clamp_step_q15(cur, tgt, alpha)
                    self.assertLessEqual(abs(tgt - cur), eps)

        # 3. Committee interval & spread-bounds-error theorem + active sample selection
        preds = [4096, 8192, 6400]
        target = 5200
        comm = evaluate_q15_committee(preds)
        self.assertEqual(comm["lo_q15"], 4096)
        self.assertEqual(comm["hi_q15"], 8192)
        self.assertEqual(comm["spread_q15"], 4096)
        for p in preds:
            self.assertLessEqual(abs(p - target), int(comm["spread_q15"]))  # type: ignore[arg-type]

        picked = select_committee_active_samples(
            [("low_spread", [100, 110, 105]), ("high_spread", [-4000, 2000, 100]), ("mid_spread", [0, 500, 250])],
            budget=2,
            min_spread_q15=100,
        )
        self.assertEqual([item["id"] for item in picked], ["high_spread", "mid_spread"])


if __name__ == "__main__":
    unittest.main()
