#!/usr/bin/env python3
"""Live random-seed cross-runtime Q15 conformance check.

Generates a fresh random seed per run (never mutating the committed `artifacts/` files),
prints `Q15_RANDOM_SEED=<seed>` so any failure can be replayed identically, and runs
Python, TypeScript, and (when `cargo` is available and `--skip-rust` is omitted) Rust
against the generated vectors.
"""

from __future__ import annotations

import argparse
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))

from q15_conformance import render_vectors
from q15_core import apply_residual3, clamp_step_q15, decode_residual3, encode_residual3, jepa_batch_closed_loop_cpu, mul_q15


def verify_python(vectors_text: str) -> tuple[int, int, int, int]:
    mul_n = step_n = r3_n = loop_n = 0
    for raw in vectors_text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("mul "):
            _, a, b, out = line.split()
            assert mul_q15(int(a), int(b)) == int(out), line
            mul_n += 1
        elif line.startswith("step "):
            _, p, t, a, out = line.split()
            assert clamp_step_q15(int(p), int(t), int(a)) == int(out), line
            step_n += 1
        elif line.startswith("r3 "):
            _, d, m, pred, code, dec, app = line.split()
            di, mi, pi = int(d), int(m), int(pred)
            assert encode_residual3(di, mi) == int(code), line
            assert decode_residual3(int(code), mi) == int(dec), line
            assert apply_residual3(pi, int(code), mi) == int(app), line
            r3_n += 1
        elif line.startswith("loop "):
            parts = [p.strip() for p in line.split("|")]
            _, seed, eps, max_sq, min_margin, alpha, cap = parts[0].split()
            ints = lambda s: [int(x) for x in s.split(",") if x.strip()]
            out = jepa_batch_closed_loop_cpu(
                state_q15=ints(parts[1]),
                target_q15=ints(parts[2]),
                weights_q15=ints(parts[3]),
                eps_q15=int(eps),
                max_sq_err_q15=int(max_sq),
                min_margin_q15=int(min_margin),
                clamp_alpha_q15=int(alpha),
                sub_eps_drift_cap_q15=int(cap),
                seed_id=int(seed),
            )
            assert out["pred_q15"] == ints(parts[4]), parts[0]
            assert out["sq_err_q15"] == ints(parts[5]), parts[0]
            assert out["sub_eps_accum_q15"] == ints(parts[6]), parts[0]
            assert out["diverge_mask"] == ints(parts[7]), parts[0]
            assert out["resync_mask"] == ints(parts[8]), parts[0]
            assert out["digest_hex"] == parts[9], parts[0]
            loop_n += 1
    return mul_n, step_n, r3_n, loop_n


def main() -> int:
    parser = argparse.ArgumentParser(description="Live cross-runtime Q15 conformance check with fresh random seed.")
    parser.add_argument("--seed", type=int, default=None, help="Explicit seed to reproduce a previous run.")
    parser.add_argument("--skip-rust", action="store_true", help="Skip cargo conformance run.")
    parser.add_argument("--skip-ts", action="store_true", help="Skip TypeScript conformance run.")
    args = parser.parse_args()

    seed = args.seed if args.seed is not None else (secrets.randbits(32) or 1)
    print(f"Q15_RANDOM_SEED={seed}", flush=True)
    text = render_vectors(seed=seed)

    mul_n, step_n, r3_n, loop_n = verify_python(text)
    print(f"Python replay OK (mul={mul_n}, step={step_n}, r3={r3_n}, loop={loop_n})", flush=True)

    with tempfile.NamedTemporaryFile("w", suffix=f"_q15_seed_{seed}.txt", encoding="utf-8", delete=False) as tmp:
        tmp.write(text)
        tmp_path = Path(tmp.name)

    try:
        env = dict(os.environ)
        env["Q15_CONFORMANCE_FILE"] = str(tmp_path)

        if not args.skip_ts:
            npx_bin = shutil.which("npx")
            if not npx_bin:
                print("ERROR: npx not found on PATH for TypeScript replay", file=sys.stderr)
                return 2
            subprocess.run(
                [npx_bin, "tsx", "--test", "server/q15Conformance.test.ts"],
                cwd=str(ROOT),
                env=env,
                check=True,
            )

        if not args.skip_rust:
            cargo_bin = shutil.which("cargo")
            if cargo_bin:
                subprocess.run(
                    [
                        cargo_bin,
                        "test",
                        "--manifest-path",
                        str(ROOT / "rust/workbench-qpu/Cargo.toml"),
                        "--test",
                        "q15_conformance",
                    ],
                    cwd=str(ROOT),
                    env=env,
                    check=True,
                )
            else:
                print("NOTE: cargo not installed; pass --skip-rust locally (CI enforces Rust)", flush=True)
    finally:
        tmp_path.unlink(missing_ok=True)

    print(f"RANDOM_SEED_CONFORMANCE_PASS | seed={seed}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
