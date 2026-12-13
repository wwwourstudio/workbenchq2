#!/usr/bin/env python3
"""Writes zk/artifacts/manifest.json: hashes of the Zeptoverse circuit and its Groth16 keys."""
import hashlib
import json
import os
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
ART = ROOT / "zk" / "artifacts"
FILES = {
    "circuit": "zk/circuits/zepto_window.circom",
    "wasm": "zk/artifacts/zepto_window.wasm",
    "proving": "zk/artifacts/zepto_window.zkey",
    "verifying": "zk/artifacts/zepto_window.vkey.json",
}


def sha256(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    src = (ROOT / FILES["circuit"]).read_text()
    window = int(re.search(r"ZeptoWindow\((\d+)\)", src.split("component main")[1]).group(1))
    vkey = json.loads((ROOT / FILES["verifying"]).read_text())
    previous = {}
    if (ART / "manifest.json").exists():
        previous = json.loads((ART / "manifest.json").read_text())
    manifest = {
        "circuit": "ZeptoWindow",
        "window": window,
        "protocol": vkey["protocol"],
        "curve": vkey["curve"],
        "public_signals": ["prevCommit", "nextCommit", "codesCommit", "truthCommit", "m", "eps", "seq"],
        "n_public": vkey["nPublic"],
        "constraints": int(os.environ.get("CONSTRAINTS", previous.get("constraints", 0))),
        "ceremony": os.environ.get("CEREMONY", previous.get("ceremony", "unknown")),
        "sha256": {k: sha256(ROOT / v) for k, v in FILES.items()},
    }
    (ART / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
