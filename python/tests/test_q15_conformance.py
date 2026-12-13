"""Replays `artifacts/q15_conformance_v1.txt` against the Python Q15 core and checks it is fresh."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))

from q15_conformance import render_lean, render_vectors  # noqa: E402
from q15_core import (  # noqa: E402
    apply_residual3,
    clamp_step_q15,
    decode_residual3,
    encode_residual3,
    jepa_batch_closed_loop_cpu,
    mul_q15,
)

VECTORS = ROOT / "artifacts" / "q15_conformance_v1.txt"
LEAN = ROOT / "lean" / "Library" / "Conformance.lean"


def _ints(s: str):
    s = s.strip()
    return [int(x) for x in s.split(",")] if s else []


class Q15ConformanceTests(unittest.TestCase):
    def test_committed_files_are_fresh(self) -> None:
        self.assertEqual(VECTORS.read_text(encoding="utf-8"), render_vectors())
        self.assertEqual(LEAN.read_text(encoding="utf-8"), render_lean())

    def test_replay(self) -> None:
        loops = 0
        for line in VECTORS.read_text(encoding="utf-8").splitlines():
            if not line or line.startswith("#"):
                continue
            if line.startswith("mul "):
                _, a, b, out = line.split()
                self.assertEqual(mul_q15(int(a), int(b)), int(out), line)
            elif line.startswith("step "):
                _, p, t, a, out = line.split()
                self.assertEqual(clamp_step_q15(int(p), int(t), int(a)), int(out), line)
            elif line.startswith("r3 "):
                d, m, pred, code, dec, app = (int(x) for x in line.split()[1:])
                self.assertEqual(encode_residual3(d, m), code, line)
                self.assertEqual(decode_residual3(code, m), dec, line)
                self.assertEqual(apply_residual3(pred, code, m), app, line)
            elif line.startswith("loop "):
                loops += 1
                head, state, target, weights, pred, sq, accum, div, rs, digest = line.split("|")
                seed, eps, max_sq, min_margin, alpha, cap = (int(x) for x in head.split()[1:])
                r = jepa_batch_closed_loop_cpu(
                    state_q15=_ints(state),
                    target_q15=_ints(target),
                    weights_q15=_ints(weights),
                    eps_q15=eps,
                    max_sq_err_q15=max_sq,
                    min_margin_q15=min_margin,
                    clamp_alpha_q15=alpha,
                    sub_eps_drift_cap_q15=cap,
                    seed_id=seed,
                )
                self.assertEqual(r["pred_q15"], _ints(pred))
                self.assertEqual(r["sq_err_q15"], _ints(sq))
                self.assertEqual(r["sub_eps_accum_q15"], _ints(accum))
                self.assertEqual(r["diverge_mask"], _ints(div))
                self.assertEqual(r["resync_mask"], _ints(rs))
                self.assertEqual(r["digest_hex"], digest.strip())
            else:
                self.fail(f"unknown line: {line[:40]}")
        self.assertGreaterEqual(loops, 8)


if __name__ == "__main__":
    unittest.main()
