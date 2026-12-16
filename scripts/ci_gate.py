#!/usr/bin/env python3
"""WorkBench Stage 1-4 Executable Dependency-Ordered CI Gate (`scripts/ci_gate.py`).

Executes in strict Stage 1 -> Stage 2 -> Stage 3 -> Stage 4 order:
1. Stage 1: Scans Lean 4 core for zero forbidden tokens & quarantine isolation; emits `artifacts/lean_graph.json`.
2. Stage 2: Generates canonical `artifacts/q15_i16_le_v1.bin` + `.meta.json` and `artifacts/q15_golden_vectors.json`.
3. Stage 3: Runs Proof-Guided Ceiling-Breaker + 4-Specialist Robustness League + Shadow Promotion; emits `artifacts/agent_plan.json`.
4. Stage 4: Dispatches deterministic shard window, verifies time-travel receipt replay, emits
   `artifacts/end_to_end_receipt.json`, `artifacts/proof_and_scan_ledger.json`, and `manifest.lock.json`,
   and runs the full automated test suite. Exits non-zero on ANY failure.
"""

from __future__ import annotations

import hashlib
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))

from ceiling_and_robustness import combined_discovery_loop
from end_to_end_cli import (
    dispatch_jepa_shard,
    verify_and_resolve_window_hash,
    write_proof_and_scan_ledger,
)
from export_lean_graph import export_lean_graph
from promote_candidate_lemmas import run_lean4checker_if_available
from q15_conformance import write_conformance
from q15_core import (
    Q15_MAX,
    Q15_MIN,
    decode_q15_bundle,
    encode_q15_bundle,
    jepa_batch_closed_loop_cpu,
    sha256_hex,
)


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> int:
    artifacts_dir = ROOT / "artifacts"
    artifacts_dir.mkdir(parents=True, exist_ok=True)

    # --- STAGE 0: Cross-runtime Q15 conformance vectors (+ generated Lean kernel checks) ---
    # Written first so Stage 1 scans and hashes the generated `lean/Library/Conformance.lean`.
    write_conformance(ROOT)

    # --- STAGE 1: Lean 4 Formal Core & Graph Export ---
    lean_graph_path = artifacts_dir / "lean_graph.json"
    lean_graph = export_lean_graph(ROOT / "lean", lean_graph_path)
    if not lean_graph["forbidden_tokens_clean"]:
        print(f"STAGE 1 FAILED: Forbidden Lean tokens detected: {lean_graph['forbidden_violations']}", file=sys.stderr)
        return 1
    if not lean_graph["quarantine_isolated"]:
        print(f"STAGE 1 FAILED: EmpiricalQuarantine leaked into core: {lean_graph['quarantine_breaches']}", file=sys.stderr)
        return 1
    lean_host_status = run_lean4checker_if_available(ROOT / "lean")

    # --- STAGE 3 (feeds canonical trained weights into Stage 2 bundle) ---
    discovery = combined_discovery_loop(lean_graph, domain_id="quantum_control", rounds=3, seed_id=1337)
    jepa = discovery["jepa"]
    risk_weights = discovery["risk_weights_q15"]
    env = discovery["final_envelope"]

    agent_plan_path = artifacts_dir / "agent_plan.json"
    agent_plan_path.write_text(json.dumps(discovery["agent_plan"], indent=2, sort_keys=True) + "\n", encoding="utf-8")

    # --- STAGE 2: Canonical Q15 Binary Bundle & Cross-Runtime Golden Vectors ---
    # Pack: 8 online_enc + 8 target_enc + 8 pred_k1 + 8 pred_k4 + 8 pred_k16 + 305 risk_mlp = 345 i16 weights
    packed_weights = (
        list(jepa.online_enc_q15)
        + list(jepa.target_enc_q15)
        + list(jepa.pred_k1_q15)
        + list(jepa.pred_k4_q15)
        + list(jepa.pred_k16_q15)
        + list(risk_weights)
    )
    bundle_bytes = encode_q15_bundle(packed_weights)
    bundle_sha = sha256_hex(bundle_bytes)
    bundle_path = artifacts_dir / "q15_i16_le_v1.bin"
    bundle_meta_path = artifacts_dir / "q15_i16_le_v1.meta.json"
    bundle_path.write_bytes(bundle_bytes)
    bundle_meta = {
        "format": "q15_i16_le_v1",
        "version": 1,
        "epistemic_mode": "numerical_scan",
        "weight_count": len(packed_weights),
        "byte_length": len(bundle_bytes),
        "layout": {
            "online_enc_q15": [0, 8],
            "target_enc_q15": [8, 16],
            "pred_k1_q15": [16, 24],
            "pred_k4_q15": [24, 32],
            "pred_k16_q15": [32, 40],
            "risk_mlp_q15": [40, 345],
        },
        "sha256": bundle_sha,
    }
    bundle_meta_path.write_text(json.dumps(bundle_meta, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    decoded, check_sha = decode_q15_bundle(bundle_path.read_bytes(), expected_sha256=bundle_sha)
    if decoded != packed_weights or check_sha != bundle_sha:
        print("STAGE 2 FAILED: Q15 bundle round-trip verification failed", file=sys.stderr)
        return 2

    golden_state = [Q15_MIN, -16384, -1, 0, 1, 8192, 16384, Q15_MAX]
    golden_target = [-32000, -16000, 127, 128, -128, 8400, 16500, 32000]
    golden_weights = list(jepa.pred_k1_q15)
    golden_out = jepa_batch_closed_loop_cpu(
        state_q15=golden_state,
        target_q15=golden_target,
        weights_q15=golden_weights,
        eps_q15=128,
        max_sq_err_q15=8192,
        min_margin_q15=512,
        clamp_alpha_q15=8192,
        sub_eps_drift_cap_q15=512,
        seed_id=1337,
    )
    golden_path = artifacts_dir / "q15_golden_vectors.json"
    golden_path.write_text(
        json.dumps(
            {
                "schema_version": "q15_golden_v1",
                "epistemic_mode": "numerical_scan",
                "envelope": {
                    "eps_q15": 128,
                    "max_sq_err_q15": 8192,
                    "min_margin_q15": 512,
                    "clamp_alpha_q15": 8192,
                    "sub_eps_drift_cap_q15": 512,
                    "seed_id": 1337,
                },
                "state_q15": golden_state,
                "target_q15": golden_target,
                "weights_q15": golden_weights,
                "expected": golden_out,
            },
            indent=2,
            sort_keys=True,
        )
        + "\n",
        encoding="utf-8",
    )

    # --- STAGE 4: Sealed Window Receipt, Time-Travel Verification & Manifest Lock ---
    domain_hash = sha256_hex(b"workbench_universal_domain:quantum_control")
    genesis_prev = "0" * 64
    shard_res = dispatch_jepa_shard(
        endpoint_url=None,
        domain_hash=domain_hash,
        prev_window_hash=genesis_prev,
        window_nonce=1,
        seed_id=1337,
        eps_q15=int(env["eps_q15"]),
        max_sq_err_q15=int(env["max_sq_err_q15"]),
        min_margin_q15=int(env["min_margin_q15"]),
        clamp_alpha_q15=int(env["clamp_alpha_q15"]),
        sub_eps_drift_cap_q15=int(env["sub_eps_drift_cap_q15"]),
        state_q15=golden_state,
        target_q15=golden_target,
        weights_q15=golden_weights,
    )
    receipt = {
        "schema_version": "end_to_end_receipt_v1",
        "epistemic_mode": "numerical_scan",
        "q15_wire_format": "i32_v1",
        "domain_id": "quantum_control",
        "domain_hash": domain_hash,
        "prev_window_hash": genesis_prev,
        "window_nonce": 1,
        "seed_id": 1337,
        "envelope": env,
        "state_q15": golden_state,
        "target_q15": golden_target,
        "weights_q15": golden_weights,
        "weights_bundle_sha256": bundle_sha,
        "pred_q15": shard_res["pred_q15"],
        "sq_err_q15": shard_res["sq_err_q15"],
        "diverge_mask": shard_res["diverge_mask"],
        "resync_mask": shard_res["resync_mask"],
        "digest_hex": shard_res["digest_hex"],
        "sealed_window_hash": shard_res["sealed_window_hash"],
        "signer_pubkey_hex": shard_res["signer_pubkey_hex"],
        "window_sig_hex": shard_res["window_sig_hex"],
        "lean_host_status": lean_host_status,
    }
    replay_check = verify_and_resolve_window_hash(
        receipt, expected_pubkey_hex=str(shard_res["signer_pubkey_hex"])
    )
    if not replay_check["valid"]:
        print(f"STAGE 4 FAILED: Time-travel receipt verification failed: {replay_check}", file=sys.stderr)
        return 4
    receipt_path = artifacts_dir / "end_to_end_receipt.json"
    receipt_path.write_text(json.dumps(receipt, indent=2, sort_keys=True) + "\n", encoding="utf-8")

    # Canonical Stage 1-4 `manifest.lock.json`
    locked_files = [
        "lean/Library/Core/Q15Bounds.lean",
        "lean/Library/NonVacuityAudit.lean",
        "lean/Library/EmpiricalQuarantine.lean",
        "lean/Library/VerifiedCandidates.lean",
        "lean/Library/ConsumerAudit.lean",
        "lean/Library/Conformance.lean",
        "artifacts/q15_conformance_v1.txt",
        "rust/workbench-qpu/shaders/jepa_batch_closed_loop.wgsl",
        "rust/workbench-qpu/shaders/jepa_batch_closed_loop_portable.wgsl",
        "artifacts/lean_graph.json",
        "artifacts/q15_i16_le_v1.bin",
        "artifacts/q15_i16_le_v1.meta.json",
        "artifacts/agent_plan.json",
        "artifacts/q15_golden_vectors.json",
        "artifacts/end_to_end_receipt.json",
    ]
    file_hashes = {rel: sha256_file(ROOT / rel) for rel in locked_files}
    manifest_lock = {
        "schema_version": "manifest_lock_v1",
        "zero_external_ai": True,
        "published_window_signer_pubkey_hex": shard_res["signer_pubkey_hex"],
        "stage1_lean_statement_hashes": lean_graph["statement_hashes"],
        "stage2_wgsl_and_q15_hashes": {
            "jepa_batch_closed_loop.wgsl": file_hashes["rust/workbench-qpu/shaders/jepa_batch_closed_loop.wgsl"],
            "jepa_batch_closed_loop_portable.wgsl": file_hashes["rust/workbench-qpu/shaders/jepa_batch_closed_loop_portable.wgsl"],
            "q15_i16_le_v1.bin": file_hashes["artifacts/q15_i16_le_v1.bin"],
        },
        "stage3_jepa_agent_hashes": {
            "agent_plan.json": file_hashes["artifacts/agent_plan.json"],
            "q15_golden_vectors.json": file_hashes["artifacts/q15_golden_vectors.json"],
        },
        "stage4_sealed_window_genesis_hash": receipt["sealed_window_hash"],
        "locked_files": file_hashes,
    }
    manifest_path = ROOT / "manifest.lock.json"
    manifest_path.write_text(json.dumps(manifest_lock, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    manifest_sha = sha256_file(manifest_path)

    write_proof_and_scan_ledger(
        lean_graph=lean_graph,
        receipt=receipt,
        discovery_summary=discovery,
        manifest_lock_sha256=manifest_sha,
        output_path=artifacts_dir / "proof_and_scan_ledger.json",
    )

    # --- Execute Automated Test Suite ---
    suite = unittest.defaultTestLoader.discover(str(ROOT / "python" / "tests"), pattern="test_*.py")
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    if not result.wasSuccessful():
        return 5

    print(
        f"CI_GATE_PASS | theorems={lean_graph['theorem_count']} | "
        f"manifest_sha256={manifest_sha[:16]} | sealed_genesis={str(receipt['sealed_window_hash'])[:16]}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
