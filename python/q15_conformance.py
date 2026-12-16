"""Cross-runtime Q15 conformance vectors.

Generates one deterministic vector file, `artifacts/q15_conformance_v1.txt`, that every
runtime replays bit-for-bit:

* Python  - `python/tests/test_q15_conformance.py`
* TypeScript - `server/q15Conformance.test.ts` (canonical kernel `src/engine/q15.ts`)
* Rust    - `rust/workbench-qpu/tests/q15_conformance.rs`
* Lean    - `lean/Library/Conformance.lean`: a subset of the same vectors as `example ... := by decide`,
  so `lake build` fails if the *proved* definitions in `Library/Core/Q15Bounds.lean` disagree with
  the code that runs.

Vectors stay inside the documented contract: Q15 operands in [-32768, 32767], gains in [0, 32767].

Line format (whitespace separated, `#` starts a comment):
  mul  <a> <b> <out>
  step <pred> <target> <alpha> <out>
  r3   <delta> <max_delta> <pred> <code> <decoded> <applied>   (Zeptoverse 3-bit residual wire)
  loop <seed> <eps> <max_sq> <min_margin> <alpha> <cap> | <state,..> | <target,..> | <weights,..>
       | <pred,..> | <sq_err,..> | <accum,..> | <diverge,..> | <resync,..> | <digest_hex>
"""

from __future__ import annotations

from pathlib import Path
from typing import Iterator, List, Tuple

from q15_core import (
    Q15_MAX,
    Q15_MIN,
    apply_residual3,
    clamp_step_q15,
    decode_residual3,
    encode_residual3,
    jepa_batch_closed_loop_cpu,
    mul_q15,
)

SCHEMA = "q15_conformance_v1"
CORNERS = [Q15_MIN, -32767, -16385, -16384, -16383, -2, -1, 0, 1, 2, 16383, 16384, 16385, 32766, Q15_MAX]
ALPHAS = [0, 1, 1024, 8192, 16384, 32767]
LEAN_RANDOM_MUL = 120
LEAN_RANDOM_STEP = 120
LEAN_RANDOM_R3 = 120
R3_ENVELOPES = [1, 2, 3, 5, 6, 64, 100, 512, 1000, 4096, 32767]


class SplitMix32:
    """Tiny deterministic PRNG (portable, independent of Python's `random`)."""

    def __init__(self, seed: int) -> None:
        self.state = seed & 0xFFFFFFFF

    def next_u32(self) -> int:
        self.state = (self.state + 0x9E3779B9) & 0xFFFFFFFF
        z = self.state
        z = ((z ^ (z >> 16)) * 0x85EBCA6B) & 0xFFFFFFFF
        z = ((z ^ (z >> 13)) * 0xC2B2AE35) & 0xFFFFFFFF
        return z ^ (z >> 16)

    def q15(self) -> int:
        return (self.next_u32() & 0xFFFF) - 32768

    def gain(self) -> int:
        return self.next_u32() & 0x7FFF

    def below(self, n: int) -> int:
        return self.next_u32() % n


def mul_cases(seed: int = 0xC0FFEE) -> Tuple[List[Tuple[int, int, int]], List[Tuple[int, int, int]]]:
    corners = [(a, b, mul_q15(a, b)) for a in CORNERS for b in CORNERS]
    rng = SplitMix32(seed)
    rand = []
    for _ in range(2000):
        a, b = rng.q15(), rng.q15()
        rand.append((a, b, mul_q15(a, b)))
    return corners, rand


def step_cases(seed: int = 0xBEEF) -> Tuple[List[Tuple[int, int, int, int]], List[Tuple[int, int, int, int]]]:
    corner_vals = [Q15_MIN, -16384, -1, 0, 1, 16384, Q15_MAX]
    corners = [
        (p, t, a, clamp_step_q15(p, t, a)) for p in corner_vals for t in corner_vals for a in ALPHAS
    ]
    rng = SplitMix32(seed)
    rand = []
    for _ in range(2000):
        p, t, a = rng.q15(), rng.q15(), rng.gain()
        rand.append((p, t, a, clamp_step_q15(p, t, a)))
    return corners, rand


R3Case = Tuple[int, int, int, int, int, int]


def r3_case(d: int, m: int, pred: int) -> R3Case:
    code = encode_residual3(d, m)
    return (d, m, pred, code, decode_residual3(code, m), apply_residual3(pred, code, m))


def r3_cases(seed: int = 0x3B17) -> Tuple[List[R3Case], List[R3Case]]:
    corners = []
    for m in R3_ENVELOPES:
        ds = sorted({0, 1, -1, m, -m, m + 1, -m - 1, m // 2, -(m // 2), m // 3, -(m // 3), m // 6, -(m // 6)})
        for d in ds:
            for pred in (Q15_MIN, 0, Q15_MAX):
                corners.append(r3_case(d, m, pred))
    rng = SplitMix32(seed)
    rand = []
    for _ in range(2000):
        m = 1 + rng.below(Q15_MAX)
        d = rng.below(4 * m + 1) - 2 * m
        rand.append(r3_case(d, m, rng.q15()))
    return corners, rand


def loop_cases(seed: int = 0x5EED) -> Iterator[str]:
    golden = (
        dict(seed=1337, eps=128, max_sq=8192, min_margin=512, alpha=8192, cap=512),
        [Q15_MIN, -16384, -1, 0, 1, 8192, 16384, Q15_MAX],
        [-32000, -16000, 127, 128, -128, 8400, 16500, 32000],
        [29491, 28672, 29184, 28160, 29696, 28416, 28928, 29184],
    )
    cases = [golden]
    rng = SplitMix32(seed)
    for n in (1, 7, 32, 33, 64, 100, 257):
        dim = 1 + rng.below(8)
        env = dict(
            seed=rng.next_u32(),
            eps=rng.gain(),
            max_sq=rng.gain(),
            min_margin=rng.q15(),
            alpha=rng.gain(),
            cap=rng.gain() >> 4,
        )
        cases.append(
            (env, [rng.q15() for _ in range(n)], [rng.q15() for _ in range(n)], [rng.q15() for _ in range(dim)])
        )
    for env, state, target, weights in cases:
        out = jepa_batch_closed_loop_cpu(
            state_q15=state,
            target_q15=target,
            weights_q15=weights,
            eps_q15=env["eps"],
            max_sq_err_q15=env["max_sq"],
            min_margin_q15=env["min_margin"],
            clamp_alpha_q15=env["alpha"],
            sub_eps_drift_cap_q15=env["cap"],
            seed_id=env["seed"],
        )
        csv = lambda xs: ",".join(str(int(x)) for x in xs)  # noqa: E731
        head = " ".join(str(env[k]) for k in ("seed", "eps", "max_sq", "min_margin", "alpha", "cap"))
        yield " | ".join(
            [
                f"loop {head}",
                csv(state),
                csv(target),
                csv(weights),
                csv(out["pred_q15"]),
                csv(out["sq_err_q15"]),
                csv(out["sub_eps_accum_q15"]),
                csv(out["diverge_mask"]),
                csv(out["resync_mask"]),
                str(out["digest_hex"]),
            ]
        )


def render_vectors(seed: int | None = None) -> str:
    if seed is None:
        mul_s, step_s, r3_s, loop_s = 0xC0FFEE, 0xBEEF, 0x3B17, 0x5EED
    else:
        base = SplitMix32(seed)
        mul_s, step_s, r3_s, loop_s = base.next_u32(), base.next_u32(), base.next_u32(), base.next_u32()
    mc, mr = mul_cases(mul_s)
    sc, sr = step_cases(step_s)
    lines = [
        f"# {SCHEMA}: generated by python/q15_conformance.py (seed={seed if seed is not None else 'default'})",
        "# Replayed by Python, TypeScript, Rust and (subset) Lean. See module docstring for the format.",
    ]
    lines += [f"mul {a} {b} {o}" for a, b, o in mc + mr]
    lines += [f"step {p} {t} {a} {o}" for p, t, a, o in sc + sr]
    rc, rr = r3_cases(r3_s)
    lines += [f"r3 {' '.join(str(x) for x in c)}" for c in rc + rr]
    lines += list(loop_cases(loop_s))
    return "\n".join(lines) + "\n"


def _lean_int(x: int) -> str:
    return f"({x})" if x < 0 else str(x)


def render_lean() -> str:
    mc, mr = mul_cases()
    sc, sr = step_cases()
    out = [
        "import Library.Core.Q15Bounds",
        "",
        "/-!",
        "Q15 conformance: generated by `python/q15_conformance.py` - do not edit by hand.",
        "",
        "Each `example` evaluates the *proved* definitions from `Library.Core.Q15Bounds` in the kernel",
        "(`decide`) on vectors taken from `artifacts/q15_conformance_v1.txt`, the same file the Python,",
        "TypeScript and Rust test suites replay. If the runtime arithmetic ever drifts from the",
        "specification the theorems are about, `lake build` fails.",
        "-/",
        "",
        "namespace Library.Conformance",
        "",
        "open Library.Core.Q15Bounds",
        "",
    ]
    for a, b, o in mc + mr[:LEAN_RANDOM_MUL]:
        out.append(f"example : mulQ15 {_lean_int(a)} {_lean_int(b)} = {_lean_int(o)} := by decide")
    out.append("")
    for p, t, a, o in sc + sr[:LEAN_RANDOM_STEP]:
        out.append(
            f"example : clampStepQ15 {_lean_int(p)} {_lean_int(t)} {_lean_int(a)} = {_lean_int(o)} := by decide"
        )
    out.append("")
    rc, rr = r3_cases()
    for d, m, pred, code, dec, app in rc + rr[:LEAN_RANDOM_R3]:
        L = _lean_int
        out.append(f"example : encodeResidual3 {L(d)} {L(m)} = {L(code)} := by decide")
        out.append(f"example : decodeResidual3 {L(code)} {L(m)} = {L(dec)} := by decide")
        out.append(f"example : applyResidual3 {L(pred)} {L(code)} {L(m)} = {L(app)} := by decide")
    out += ["", "end Library.Conformance", ""]
    return "\n".join(out)


def write_conformance(root: Path) -> Tuple[Path, Path]:
    vec_path = root / "artifacts" / "q15_conformance_v1.txt"
    lean_path = root / "lean" / "Library" / "Conformance.lean"
    vec_path.write_text(render_vectors(), encoding="utf-8")
    lean_path.write_text(render_lean(), encoding="utf-8")
    return vec_path, lean_path


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Generate Q15 cross-runtime conformance vectors.")
    parser.add_argument("--seed", type=int, default=None, help="Optional PRNG seed for live CI conformance runs.")
    parser.add_argument("--out", type=Path, default=None, help="Write vectors to a custom path without touching Lean.")
    args = parser.parse_args()

    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(render_vectors(seed=args.seed), encoding="utf-8")
        print(args.out)
    else:
        for p in write_conformance(Path(__file__).resolve().parents[1]):
            print(p)
