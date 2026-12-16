"""Stage 4 End-to-End Shard CLI Client, Deterministic Offline Fallback, Time-Travel Receipt
Replay Verifier, and Combined Proof & Scan Ledger Generator.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from pathlib import Path
from typing import Dict, List, Optional, Sequence

from ed25519_pure import (
    published_window_signer_pubkey_hex,
    sign_sealed_window,
    verify_sealed_window_signature,
)
from q15_core import (
    compute_sealed_window_hash,
    jepa_batch_closed_loop_cpu,
    sha256_hex,
)


def dispatch_jepa_shard(
    endpoint_url: Optional[str],
    domain_hash: str,
    prev_window_hash: str,
    window_nonce: int,
    seed_id: int,
    eps_q15: int,
    max_sq_err_q15: int,
    min_margin_q15: int,
    clamp_alpha_q15: int,
    sub_eps_drift_cap_q15: int,
    state_q15: Sequence[int],
    target_q15: Sequence[int],
    weights_q15: Sequence[int],
    timeout_sec: float = 2.0,
) -> Dict[str, object]:
    """Dispatch `POST /api/jepa-shard` (`i32_v1`) with deterministic offline fallback."""
    payload = {
        "q15_wire_format": "i32_v1",
        "domain_hash": domain_hash,
        "prev_window_hash": prev_window_hash,
        "window_nonce": window_nonce,
        "seed_id": seed_id,
        "eps_q15": eps_q15,
        "max_sq_err_q15": max_sq_err_q15,
        "min_margin_q15": min_margin_q15,
        "clamp_alpha_q15": clamp_alpha_q15,
        "sub_eps_drift_cap_q15": sub_eps_drift_cap_q15,
        "state_q15": list(state_q15),
        "target_q15": list(target_q15),
        "weights_q15": list(weights_q15),
    }

    if endpoint_url:
        try:
            req = urllib.request.Request(
                endpoint_url,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
                body = json.loads(resp.read().decode("utf-8"))
                body["transport"] = "remote_http_shard"
                return body
        except (urllib.error.URLError, TimeoutError, OSError, ValueError):
            pass

    # Deterministic bit-exact offline fallback
    local_res = jepa_batch_closed_loop_cpu(
        state_q15=state_q15,
        target_q15=target_q15,
        weights_q15=weights_q15,
        eps_q15=eps_q15,
        max_sq_err_q15=max_sq_err_q15,
        min_margin_q15=min_margin_q15,
        clamp_alpha_q15=clamp_alpha_q15,
        sub_eps_drift_cap_q15=sub_eps_drift_cap_q15,
        seed_id=seed_id,
    )
    sealed_hash = compute_sealed_window_hash(
        prev_window_hash=prev_window_hash,
        domain_hash=domain_hash,
        window_nonce=window_nonce,
        seed_id=seed_id,
        eps_q15=eps_q15,
        max_sq_err_q15=max_sq_err_q15,
        min_margin_q15=min_margin_q15,
        clamp_alpha_q15=clamp_alpha_q15,
        sub_eps_drift_cap_q15=sub_eps_drift_cap_q15,
        digest_hex=str(local_res["digest_hex"]),
    )
    signer_pubkey_hex, window_sig_hex = sign_sealed_window(
        sealed_window_hash=sealed_hash,
        window_nonce=window_nonce,
        domain_hash=domain_hash,
    )
    return {
        "status": 200,
        "transport": "offline_deterministic_fallback",
        "epistemic_mode": "numerical_scan",
        "q15_wire_format": "i32_v1",
        "domain_hash": domain_hash,
        "prev_window_hash": prev_window_hash,
        "window_nonce": window_nonce,
        "seed_id": seed_id,
        "pred_q15": local_res["pred_q15"],
        "sq_err_q15": local_res["sq_err_q15"],
        "diverge_mask": local_res["diverge_mask"],
        "resync_mask": local_res["resync_mask"],
        "digest_hex": local_res["digest_hex"],
        "sealed_window_hash": sealed_hash,
        "signer_pubkey_hex": signer_pubkey_hex,
        "window_sig_hex": window_sig_hex,
    }


def verify_and_resolve_window_hash(
    receipt: Dict[str, object],
    expected_pubkey_hex: Optional[str] = None,
) -> Dict[str, object]:
    """Time-Travel Receipt Replay Verifier: re-executes Q15 kernel, hash seal, and Ed25519 signature."""
    env = receipt["envelope"]  # type: ignore[index]
    recomputed = jepa_batch_closed_loop_cpu(
        state_q15=receipt["state_q15"],  # type: ignore[arg-type]
        target_q15=receipt["target_q15"],  # type: ignore[arg-type]
        weights_q15=receipt["weights_q15"],  # type: ignore[arg-type]
        eps_q15=int(env["eps_q15"]),  # type: ignore[index]
        max_sq_err_q15=int(env["max_sq_err_q15"]),  # type: ignore[index]
        min_margin_q15=int(env["min_margin_q15"]),  # type: ignore[index]
        clamp_alpha_q15=int(env["clamp_alpha_q15"]),  # type: ignore[index]
        sub_eps_drift_cap_q15=int(env["sub_eps_drift_cap_q15"]),  # type: ignore[index]
        seed_id=int(receipt["seed_id"]),  # type: ignore[arg-type]
    )
    expected_seal = compute_sealed_window_hash(
        prev_window_hash=str(receipt["prev_window_hash"]),
        domain_hash=str(receipt["domain_hash"]),
        window_nonce=int(receipt["window_nonce"]),  # type: ignore[arg-type]
        seed_id=int(receipt["seed_id"]),  # type: ignore[arg-type]
        eps_q15=int(env["eps_q15"]),  # type: ignore[index]
        max_sq_err_q15=int(env["max_sq_err_q15"]),  # type: ignore[index]
        min_margin_q15=int(env["min_margin_q15"]),  # type: ignore[index]
        clamp_alpha_q15=int(env["clamp_alpha_q15"]),  # type: ignore[index]
        sub_eps_drift_cap_q15=int(env["sub_eps_drift_cap_q15"]),  # type: ignore[index]
        digest_hex=str(recomputed["digest_hex"]),
    )
    digest_match = str(recomputed["digest_hex"]) == str(receipt["digest_hex"])
    seal_match = expected_seal == str(receipt["sealed_window_hash"])
    pubkey_hex = str(receipt.get("signer_pubkey_hex") or "")
    sig_hex = str(receipt.get("window_sig_hex") or "")
    pubkey_allowed = (
        expected_pubkey_hex is None or pubkey_hex.lower() == expected_pubkey_hex.lower()
    )
    signature_valid = pubkey_allowed and verify_sealed_window_signature(
        sealed_window_hash=expected_seal,
        window_nonce=int(receipt["window_nonce"]),  # type: ignore[arg-type]
        domain_hash=str(receipt["domain_hash"]),
        pubkey_hex=pubkey_hex,
        sig_hex=sig_hex,
    )
    return {
        "valid": digest_match and seal_match and signature_valid,
        "digest_match": digest_match,
        "seal_match": seal_match,
        "signature_valid": signature_valid,
        "signer_pubkey_hex": pubkey_hex,
        "recomputed_digest_hex": recomputed["digest_hex"],
        "recomputed_sealed_window_hash": expected_seal,
    }


def write_proof_and_scan_ledger(
    lean_graph: Dict[str, object],
    receipt: Dict[str, object],
    discovery_summary: Dict[str, object],
    manifest_lock_sha256: str,
    output_path: Path,
) -> Dict[str, object]:
    """Emit `proof_and_scan_ledger.json` with explicit separation of proved vs scanned claims."""
    ledger = {
        "schema_version": "proof_and_scan_ledger_v1",
        "manifest_lock_sha256": manifest_lock_sha256,
        "formally_proved_section": {
            "epistemic_mode": "formally_proved",
            "theorem_count": lean_graph["theorem_count"],
            "tier1_count": lean_graph["tier1_count"],
            "non_vacuity_witness_count": lean_graph["non_vacuity_witness_count"],
            "forbidden_tokens_clean": lean_graph["forbidden_tokens_clean"],
            "quarantine_isolated": lean_graph["quarantine_isolated"],
        },
        "numerical_scan_section": {
            "epistemic_mode": "numerical_scan",
            "domain_id": discovery_summary["domain_id"],
            "rounds_executed": len(discovery_summary["rounds"]),  # type: ignore[arg-type]
            "latest_sealed_window_hash": receipt["sealed_window_hash"],
            "latest_window_sig_hex": receipt.get("window_sig_hex", ""),
            "published_window_signer_pubkey_hex": receipt.get(
                "signer_pubkey_hex", published_window_signer_pubkey_hex()
            ),
            "latest_digest_hex": receipt["digest_hex"],
            "window_nonce": receipt["window_nonce"],
        },
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(ledger, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return ledger
