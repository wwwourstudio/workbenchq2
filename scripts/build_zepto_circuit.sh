#!/usr/bin/env bash
# Rebuilds the Zeptoverse 3-bit window circuit and its Groth16 keys into zk/artifacts/.
#
# Needs circom 2.2.x on PATH (cargo install --git https://github.com/iden3/circom --tag v2.2.2)
# and `bun install` for snarkjs + circomlib.
#
# PTAU: a powers-of-tau file with at least 2^15 constraints. Pass a public ceremony file
# (e.g. powersOfTau28_hez_final_15.ptau) for anything beyond development. Without one, this
# script makes a local single-party ceremony: anyone holding its toxic waste could forge
# proofs, so keys built that way are for development only.
set -euo pipefail
cd "$(dirname "$0")/.."

PTAU="${PTAU:-}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
SNARKJS="npx snarkjs"

circom zk/circuits/zepto_window.circom --r1cs --wasm --O2 -l node_modules -o zk/build
$SNARKJS r1cs info zk/build/zepto_window.r1cs | tee "$WORK/info.txt"
CONSTRAINTS="$(grep -o "# of Constraints: [0-9]*" "$WORK/info.txt" | grep -o "[0-9]*$")"

if [ -z "$PTAU" ]; then
  echo "No PTAU given: running a local single-party ceremony (development keys only)." >&2
  $SNARKJS powersoftau new bn128 15 "$WORK/pot_0.ptau"
  $SNARKJS powersoftau contribute "$WORK/pot_0.ptau" "$WORK/pot_1.ptau" --name=dev -e="$(head -c 32 /dev/urandom | base64)"
  $SNARKJS powersoftau prepare phase2 "$WORK/pot_1.ptau" "$WORK/pot_final.ptau"
  PTAU="$WORK/pot_final.ptau"
  CEREMONY="local single-party (development only)"
else
  CEREMONY="phase 1: $(basename "$PTAU"); phase 2: single contribution"
fi

$SNARKJS groth16 setup zk/build/zepto_window.r1cs "$PTAU" "$WORK/zw_0.zkey"
$SNARKJS zkey contribute "$WORK/zw_0.zkey" zk/artifacts/zepto_window.zkey --name=workbench -e="$(head -c 32 /dev/urandom | base64)"
$SNARKJS zkey export verificationkey zk/artifacts/zepto_window.zkey zk/artifacts/zepto_window.vkey.json
cp zk/build/zepto_window_js/zepto_window.wasm zk/artifacts/zepto_window.wasm

CONSTRAINTS="$CONSTRAINTS" CEREMONY="$CEREMONY" python3 scripts/zepto_manifest.py
