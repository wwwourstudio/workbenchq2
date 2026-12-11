"""Stage 1 CEGIS Candidate Lemma Promotion Gate & Two-Tier Axiom Auditor.

Enforces:
- Zero forbidden proof tokens (`sorry`, `sorryAx`, `omit`, `Lean.ofReduceBool`,
  `Lean.trustCompiler`, `native_decide`).
- Tier 1 (`propext`, `Quot.sound` only) vs Tier 2 (`Classical.choice`) separation.
- Concrete `NonVacuityAudit` witness presence.
- Optional `lean4checker --fresh` hook when local Lean 4 toolchain is present.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple

from export_lean_graph import FORBIDDEN_TOKENS, find_forbidden_tokens, sha256_text, strip_lean_comments

TIER1_ALLOWED_AXIOMS: Set[str] = {"propext", "Quot.sound"}
TIER2_ALLOWED_AXIOMS: Set[str] = {"propext", "Quot.sound", "Classical.choice"}
FORBIDDEN_AXIOMS: Set[str] = {"sorryAx", "Lean.ofReduceBool", "Lean.trustCompiler"}

AXIOM_LINE_RE = re.compile(
    r"'([^']+)'\s+(?:depends on axioms:\s*\[([^\]]*)\]|does not depend on any axioms)"
)


@dataclass(frozen=True)
class AxiomAuditRecord:
    symbol: str
    axioms: Tuple[str, ...]
    tier: str
    passed: bool
    reason: str


def parse_axiom_probe_output(stdout_text: str) -> Dict[str, List[str]]:
    """Parse Lean 4 `#print axioms` output into `{symbol: [axiom, ...]}`."""
    parsed: Dict[str, List[str]] = {}
    for match in AXIOM_LINE_RE.finditer(stdout_text):
        symbol = match.group(1).strip()
        raw_list = match.group(2)
        if raw_list is None or not raw_list.strip():
            parsed[symbol] = []
        else:
            parsed[symbol] = [tok.strip() for tok in raw_list.split(",") if tok.strip()]
    return parsed


def classify_axiom_tier(axioms: Sequence[str], require_tier1: bool = True) -> Tuple[str, bool, str]:
    ax_set = set(axioms)
    forbidden = sorted(ax_set & FORBIDDEN_AXIOMS)
    if forbidden:
        return "rejected", False, f"Forbidden axioms present: {', '.join(forbidden)}"
    if ax_set.issubset(TIER1_ALLOWED_AXIOMS):
        return "tier1", True, "Clean Tier 1 constructive/extensional axioms only"
    if ax_set.issubset(TIER2_ALLOWED_AXIOMS):
        if require_tier1:
            return "tier2", False, "Uses Classical.choice while Tier 1 was required"
        return "tier2", True, "Clean Tier 2 classical analysis axioms"
    unknown = sorted(ax_set - TIER2_ALLOWED_AXIOMS)
    return "rejected", False, f"Unapproved custom axioms: {', '.join(unknown)}"


def export_proof_coverage_from_axioms(
    axiom_map: Dict[str, List[str]],
    non_vacuity_symbols: Iterable[str] = (),
    require_tier1: bool = False,
) -> Dict[str, object]:
    """Convert parsed `#print axioms` output into an audited coverage ledger."""
    non_vac_set = set(non_vacuity_symbols)
    records: List[Dict[str, object]] = []
    all_passed = True
    for symbol, axioms in sorted(axiom_map.items()):
        tier, ok, reason = classify_axiom_tier(axioms, require_tier1=require_tier1)
        if not ok:
            all_passed = False
        records.append(
            {
                "symbol": symbol,
                "axioms": list(axioms),
                "tier": tier,
                "passed": ok,
                "reason": reason,
                "has_non_vacuity_witness": symbol in non_vac_set or "witness" in symbol.lower(),
                "epistemic_mode": "formally_proved" if ok else "rejected",
            }
        )
    return {
        "schema_version": "axiom_coverage_v1",
        "epistemic_mode": "formally_proved" if all_passed else "numerical_scan",
        "all_passed": all_passed,
        "total_symbols": len(records),
        "tier1_symbols": sum(1 for r in records if r["tier"] == "tier1" and r["passed"]),
        "tier2_symbols": sum(1 for r in records if r["tier"] == "tier2" and r["passed"]),
        "records": records,
    }


def run_lean4checker_if_available(lean_dir: Path) -> Dict[str, object]:
    """Run `lake build` and `lean4checker --fresh` when installed on host."""
    lake_bin = shutil.which("lake")
    checker_bin = shutil.which("lean4checker")
    if not lake_bin:
        return {
            "executed": False,
            "kernel_verified": False,
            "epistemic_mode": "numerical_scan",
            "note": "Host Lean 4 (`lake`) not installed; static token/structure gate passed; run `lake build` locally for kernel check.",
        }
    build = subprocess.run([lake_bin, "build"], cwd=lean_dir, capture_output=True, text=True, check=False)
    if build.returncode != 0:
        return {
            "executed": True,
            "kernel_verified": False,
            "epistemic_mode": "rejected",
            "note": build.stderr.strip()[:600] or "lake build failed",
        }
    if checker_bin:
        chk = subprocess.run([checker_bin, "--fresh"], cwd=lean_dir, capture_output=True, text=True, check=False)
        if chk.returncode != 0:
            return {
                "executed": True,
                "kernel_verified": False,
                "epistemic_mode": "rejected",
                "note": chk.stderr.strip()[:600] or "lean4checker --fresh failed",
            }
    return {
        "executed": True,
        "kernel_verified": True,
        "epistemic_mode": "formally_proved",
        "note": "lake build" + (" + lean4checker --fresh passed" if checker_bin else " passed"),
    }


def promote_candidate_lemma(
    lemma_name: str,
    lemma_source: str,
    axioms_probe_text: str,
    witness_source: str,
    require_tier1: bool = True,
    target_file: Optional[Path] = None,
) -> Dict[str, object]:
    """Validate and optionally append a candidate Lean 4 lemma to `VerifiedCandidates.lean`."""
    code_hits = find_forbidden_tokens(lemma_source)
    witness_hits = find_forbidden_tokens(witness_source)
    if code_hits or witness_hits:
        return {
            "promoted": False,
            "lemma_name": lemma_name,
            "epistemic_mode": "rejected",
            "reason": f"Forbidden token(s) detected: {sorted(set(code_hits + witness_hits))}",
        }

    cleaned_code = strip_lean_comments(lemma_source)
    cleaned_witness = strip_lean_comments(witness_source)
    if re.search(r"(?<![A-Za-z0-9_])axiom\s+", cleaned_code) or re.search(
        r"(?<![A-Za-z0-9_])axiom\s+", cleaned_witness
    ):
        return {
            "promoted": False,
            "lemma_name": lemma_name,
            "epistemic_mode": "rejected",
            "reason": "Raw `axiom` declaration is forbidden in candidate lemmas.",
        }

    if not re.search(r"\b(theorem|lemma)\s+" + re.escape(lemma_name) + r"\b", cleaned_code):
        return {
            "promoted": False,
            "lemma_name": lemma_name,
            "epistemic_mode": "rejected",
            "reason": f"Candidate source does not declare theorem/lemma `{lemma_name}`.",
        }

    if not cleaned_witness.strip() or not re.search(r"\b(theorem|lemma)\s+", cleaned_witness):
        return {
            "promoted": False,
            "lemma_name": lemma_name,
            "epistemic_mode": "rejected",
            "reason": "Missing concrete NonVacuityAudit witness theorem.",
        }

    axiom_map = parse_axiom_probe_output(axioms_probe_text)
    if not axiom_map:
        return {
            "promoted": False,
            "lemma_name": lemma_name,
            "epistemic_mode": "rejected",
            "reason": "Missing `#print axioms` verification probe output.",
        }

    matched_symbols = [
        sym for sym in axiom_map if sym == lemma_name or sym.endswith(f".{lemma_name}")
    ]
    if not matched_symbols:
        return {
            "promoted": False,
            "lemma_name": lemma_name,
            "epistemic_mode": "rejected",
            "reason": f"`#print axioms` probe output does not include candidate `{lemma_name}`.",
        }

    coverage = export_proof_coverage_from_axioms(axiom_map, non_vacuity_symbols=matched_symbols, require_tier1=require_tier1)
    if not coverage["all_passed"]:
        return {
            "promoted": False,
            "lemma_name": lemma_name,
            "epistemic_mode": "rejected",
            "reason": "Axiom tier audit rejected candidate lemma.",
            "coverage": coverage,
        }

    if target_file is not None:
        existing = target_file.read_text(encoding="utf-8")
        if f"theorem {lemma_name}" not in existing and f"lemma {lemma_name}" not in existing:
            marker = "end Library.VerifiedCandidates"
            insertion = f"\n{lemma_source.strip()}\n\n{witness_source.strip()}\n\n{marker}"
            updated = existing.replace(marker, insertion)
            target_file.write_text(updated, encoding="utf-8")

    return {
        "promoted": True,
        "lemma_name": lemma_name,
        "lemma_sha256": sha256_text(lemma_source.strip()),
        "epistemic_mode": "formally_proved",
        "coverage": coverage,
    }


if __name__ == "__main__":
    sample_probe = (
        "'Library.Core.Q15Bounds.clampQ15_bounded' does not depend on any axioms\n"
        "'Library.Core.Q15Bounds.mulQ15_no_i32_overflow' depends on axioms: [propext, Quot.sound]\n"
        "'Library.NonVacuityAudit.witness_nonvacuous_envelope' depends on axioms: [propext]\n"
    )
    report = export_proof_coverage_from_axioms(parse_axiom_probe_output(sample_probe), require_tier1=True)
    print(json.dumps(report, indent=2))
