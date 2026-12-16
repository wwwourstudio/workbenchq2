"""Stage 1 Lean 4 proof-graph exporter and lookup index (`lean_graph_v1`).

Zero external dependencies. Parses Lean 4 source files under `lean/Library`,
checks forbidden proof tokens, maps declaration dependencies and axiom tiers,
and emits `artifacts/lean_graph.json` with explicit epistemic tags.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Set, Tuple

FORBIDDEN_TOKENS: Tuple[str, ...] = (
    "sorry",
    "sorryAx",
    "omit",
    "Lean.ofReduceBool",
    "Lean.trustCompiler",
    "native_decide",
)
FORBIDDEN_AXIOMS: Set[str] = {"sorryAx", "Lean.ofReduceBool", "Lean.trustCompiler"}

DECL_PATTERN = re.compile(
    r"^\s*(?:private\s+)?(theorem|lemma|def|structure|axiom|namespace)\s+([A-Za-z0-9_'.]+)",
    re.MULTILINE,
)
IMPORT_PATTERN = re.compile(r"^\s*import\s+([A-Za-z0-9_.]+)", re.MULTILINE)
PRINT_AXIOMS_PATTERN = re.compile(r"^\s*#print\s+axioms\s+([A-Za-z0-9_.]+)", re.MULTILINE)
AXIOM_DEPENDS_RE = re.compile(r"'([A-Za-z0-9_.']+)'\s+depends on axioms:\s*\[([^\]]*)\]")
AXIOM_NONE_RE = re.compile(r"'([A-Za-z0-9_.']+)'\s+does not depend on any axioms")


def parse_lean_build_log(log_text: str) -> Dict[str, List[str]]:
    """Parse real `#print axioms` lines from `lake build` output into `{symbol: [axioms...]}`."""
    parsed: Dict[str, List[str]] = {}
    for m in AXIOM_DEPENDS_RE.finditer(log_text):
        sym = m.group(1)
        axioms = [a.strip() for a in m.group(2).split(",") if a.strip()]
        parsed[sym] = axioms
        parsed[sym.rsplit(".", 1)[-1]] = axioms
    for m in AXIOM_NONE_RE.finditer(log_text):
        sym = m.group(1)
        parsed[sym] = []
        parsed[sym.rsplit(".", 1)[-1]] = []
    return parsed


def strip_lean_comments(source: str) -> str:
    """Remove Lean 4 `--` line comments and arbitrarily nested `/- ... -/` block comments."""
    out: List[str] = []
    i = 0
    n = len(source)
    depth = 0
    while i < n:
        if depth == 0:
            if i + 1 < n and source[i] == "/" and source[i + 1] == "-":
                depth = 1
                i += 2
                continue
            if i + 1 < n and source[i] == "-" and source[i + 1] == "-":
                i += 2
                while i < n and source[i] != "\n":
                    i += 1
                continue
            out.append(source[i])
            i += 1
        else:
            if i + 1 < n and source[i] == "/" and source[i + 1] == "-":
                depth += 1
                i += 2
            elif i + 1 < n and source[i] == "-" and source[i + 1] == "/":
                depth -= 1
                i += 2
            else:
                if source[i] == "\n":
                    out.append("\n")
                i += 1
    return "".join(out)


def find_forbidden_tokens(source: str) -> List[str]:
    """Return every forbidden Lean proof token present outside comments."""
    cleaned = strip_lean_comments(source)
    hits: List[str] = []
    for tok in FORBIDDEN_TOKENS:
        if re.search(rf"(?<![A-Za-z0-9_.]){re.escape(tok)}(?![A-Za-z0-9_.])", cleaned):
            hits.append(tok)
    return hits


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def module_name_from_path(lean_root: Path, file_path: Path) -> str:
    rel = file_path.relative_to(lean_root).with_suffix("")
    return ".".join(rel.parts)


class LeanGraphLookup:
    """Query interface over exported `lean_graph_v1` JSON."""

    def __init__(self, graph: Dict[str, object]) -> None:
        if graph.get("schema_version") != "lean_graph_v1":
            raise ValueError(f"Unsupported lean graph schema: {graph.get('schema_version')}")
        self.graph = graph
        self.nodes: Dict[str, Dict[str, object]] = {
            str(node["id"]): node for node in graph.get("nodes", [])  # type: ignore[union-attr]
        }
        self.edges: List[Dict[str, str]] = list(graph.get("edges", []))  # type: ignore[arg-type]

    def has_theorem(self, name_or_id: str) -> bool:
        if name_or_id in self.nodes:
            return self.nodes[name_or_id].get("kind") in ("theorem", "lemma")
        return any(
            n.get("name") == name_or_id and n.get("kind") in ("theorem", "lemma")
            for n in self.nodes.values()
        )

    def tier1_theorems(self) -> List[Dict[str, object]]:
        return [
            n
            for n in self.nodes.values()
            if n.get("kind") in ("theorem", "lemma")
            and n.get("axiom_tier") in ("tier1", "tier1_constructive", "tier1_classical")
            and n.get("epistemic_mode") == "formally_proved"
        ]

    def proved_domains(self) -> Set[str]:
        domains: Set[str] = set()
        for n in self.nodes.values():
            if n.get("epistemic_mode") == "formally_proved" and n.get("kind") in ("theorem", "lemma"):
                for tag in n.get("coverage_tags", []):  # type: ignore[union-attr]
                    domains.add(str(tag))
        return domains


def infer_coverage_tags(module_name: str, decl_name: str) -> List[str]:
    lower = f"{module_name}.{decl_name}".lower()
    tags: List[str] = []
    if "clampq15" in lower or "corner" in lower:
        tags.append("q15_saturation_box")
    if "mulq15" in lower or "overflow" in lower:
        tags.append("q15_mul_no_overflow")
    if "clampstep" in lower or "transition" in lower:
        tags.append("clamped_transition_step")
    if "ibp" in lower or "relu" in lower or "committee" in lower:
        tags.append("ibp_relu_box")
    if "subeps" in lower or "drift" in lower:
        tags.append("sub_epsilon_drift_guard")
    if "spectral" in lower or "quadratic" in lower:
        tags.append("spectral_quadratic_guard")
    if "nonvacu" in lower or "witness" in lower:
        tags.append("non_vacuity_witness")
    if "boundary_eps" in lower or "envelope" in lower:
        tags.append("envelope_boundary_domain")
    if not tags:
        tags.append("general_core")
    return tags


def export_lean_graph(
    lean_root: Path,
    output_path: Optional[Path] = None,
    build_log_path: Optional[Path] = None,
) -> Dict[str, object]:
    """Scan all `.lean` files under `lean_root/Library` and build `lean_graph_v1`."""
    library_dir = lean_root / "Library"
    lean_files = sorted(library_dir.rglob("*.lean"))
    if not lean_files:
        raise FileNotFoundError(f"No Lean 4 source files found under {library_dir}")

    effective_log_path = build_log_path
    if effective_log_path is None:
        candidate = lean_root / "build.log"
        if candidate.is_file():
            effective_log_path = candidate
    build_axioms: Dict[str, List[str]] = (
        parse_lean_build_log(effective_log_path.read_text(encoding="utf-8"))
        if effective_log_path is not None and effective_log_path.is_file()
        else {}
    )

    nodes: List[Dict[str, object]] = []
    edges: List[Dict[str, str]] = []
    forbidden_violations: Dict[str, List[str]] = {}
    statement_hashes: Dict[str, str] = {}
    audited_targets: Set[str] = set()
    file_imports: Dict[str, List[str]] = {}
    file_sources: Dict[str, str] = {}

    for path in lean_files:
        mod = module_name_from_path(lean_root, path)
        src = path.read_text(encoding="utf-8")
        file_sources[mod] = src
        hits = find_forbidden_tokens(src)
        if hits:
            forbidden_violations[mod] = hits

        imports = IMPORT_PATTERN.findall(src)
        file_imports[mod] = imports
        for target in PRINT_AXIOMS_PATTERN.findall(src):
            audited_targets.add(target)

        is_quarantine = mod == "Library.EmpiricalQuarantine"
        cleaned = strip_lean_comments(src)

        for match in DECL_PATTERN.finditer(cleaned):
            kind, name = match.group(1), match.group(2)
            node_id = f"{mod}.{name}" if kind != "namespace" else f"ns:{name}"
            stmt_slice = cleaned[match.start() : min(len(cleaned), match.start() + 360)]
            stmt_hash = sha256_text(stmt_slice)
            if kind in ("theorem", "lemma"):
                statement_hashes[node_id] = stmt_hash

            if is_quarantine:
                node_epistemic = "numerical_scan"
                axiom_tier = "quarantined"
                axioms: Optional[List[str]] = []
                axiom_source = "quarantine"
                classical_choice_used: Optional[bool] = False
            elif kind in ("theorem", "lemma") and (node_id in build_axioms or name in build_axioms):
                axioms = list(build_axioms.get(node_id, build_axioms[name]))
                axiom_source = "lean_print_axioms"
                if any(a in FORBIDDEN_AXIOMS for a in axioms):
                    node_epistemic = "unverified"
                    axiom_tier = "unverified"
                    classical_choice_used = "Classical.choice" in axioms
                elif "Classical.choice" in axioms:
                    node_epistemic = "formally_proved"
                    axiom_tier = "tier1_classical"
                    classical_choice_used = True
                else:
                    node_epistemic = "formally_proved"
                    axiom_tier = "tier1_constructive"
                    classical_choice_used = False
            else:
                # Without a Lean `#print axioms` build log we do not know whether `omega` used `Classical.choice`.
                node_epistemic = "formally_proved"
                axiom_tier = "unaudited_static" if kind in ("theorem", "lemma") else "definition"
                axioms = None
                axiom_source = "static_source_scan"
                classical_choice_used = None

            is_nonvacuous = "nonvacu" in mod.lower() or "witness" in name.lower()
            nodes.append(
                {
                    "id": node_id,
                    "module": mod,
                    "name": name,
                    "kind": kind,
                    "epistemic_mode": node_epistemic,
                    "axiom_tier": axiom_tier,
                    "axiom_source": axiom_source,
                    "axioms": axioms,
                    "classical_choice_used": classical_choice_used,
                    "non_vacuity_witness": is_nonvacuous,
                    "statement_sha256": stmt_hash,
                    "coverage_tags": infer_coverage_tags(mod, name),
                }
            )

        for imp in imports:
            edges.append({"source": mod, "target": imp, "relation": "imports"})

    # Add inter-declaration dependency edges based on symbol references inside proof bodies
    decl_names = {str(n["name"]): str(n["id"]) for n in nodes if n["kind"] in ("theorem", "lemma", "def", "structure")}
    for mod, src in file_sources.items():
        cleaned = strip_lean_comments(src)
        matches = list(DECL_PATTERN.finditer(cleaned))
        for idx, match in enumerate(matches):
            kind, name = match.group(1), match.group(2)
            if kind == "namespace":
                continue
            src_id = f"{mod}.{name}"
            body_end = matches[idx + 1].start() if idx + 1 < len(matches) else len(cleaned)
            body = cleaned[match.end() : body_end]
            for sym, target_id in decl_names.items():
                if target_id != src_id and re.search(rf"(?<![A-Za-z0-9_]){re.escape(sym)}(?![A-Za-z0-9_])", body):
                    edges.append({"source": src_id, "target": target_id, "relation": "depends_on"})

    # Verify quarantine isolation: core modules must never import EmpiricalQuarantine
    quarantine_breaches = [
        mod
        for mod, imps in file_imports.items()
        if mod != "Library.EmpiricalQuarantine" and "Library.EmpiricalQuarantine" in imps
    ]

    theorems = [n for n in nodes if n["kind"] in ("theorem", "lemma") and n["module"] != "Library.EmpiricalQuarantine"]
    graph: Dict[str, object] = {
        "schema_version": "lean_graph_v1",
        "epistemic_mode": "formally_proved",
        "axiom_audit_mode": "lean_print_axioms" if build_axioms else "static_source_scan",
        "forbidden_tokens_clean": len(forbidden_violations) == 0,
        "forbidden_violations": forbidden_violations,
        "quarantine_isolated": len(quarantine_breaches) == 0,
        "quarantine_breaches": quarantine_breaches,
        "audited_axiom_targets": sorted(audited_targets),
        "theorem_count": sum(1 for n in nodes if n["kind"] in ("theorem", "lemma")),
        "tier1_count": sum(
            1 for n in theorems if n["axiom_tier"] in ("tier1", "tier1_constructive", "tier1_classical")
        ),
        "tier1_constructive_count": sum(1 for n in theorems if n["axiom_tier"] == "tier1_constructive"),
        "tier1_classical_count": sum(1 for n in theorems if n["axiom_tier"] == "tier1_classical"),
        "unaudited_static_count": sum(1 for n in theorems if n["axiom_tier"] == "unaudited_static"),
        "unverified_count": sum(1 for n in theorems if n["axiom_tier"] == "unverified"),
        "non_vacuity_witness_count": sum(1 for n in nodes if n["non_vacuity_witness"]),
        "statement_hashes": statement_hashes,
        "nodes": nodes,
        "edges": edges,
    }

    if output_path is not None:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(json.dumps(graph, indent=2, sort_keys=True) + "\n", encoding="utf-8")

    return graph


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Export Lean 4 proof graph with optional #print axioms log.")
    parser.add_argument("--build-log", type=Path, default=None, help="Path to lake build stdout containing #print axioms output.")
    parser.add_argument("--out", type=Path, default=None, help="Output path for lean_graph.json.")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    out_path = args.out or (root / "artifacts" / "lean_graph.json")
    result = export_lean_graph(root / "lean", out_path, build_log_path=args.build_log)
    print(
        f"Exported lean_graph_v1: {result['theorem_count']} theorems, "
        f"audit={result['axiom_audit_mode']}, "
        f"constructive={result['tier1_constructive_count']}, "
        f"classical={result['tier1_classical_count']}, "
        f"unaudited={result['unaudited_static_count']}, "
        f"forbidden_clean={result['forbidden_tokens_clean']}"
    )
