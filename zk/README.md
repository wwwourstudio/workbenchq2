# Zeptoverse 3-bit wire: Groth16 window receipts

The hot path sends one 3-bit code per lane per tick (`encodeResidual3` in `src/engine/q15.ts`,
proved in range in `lean/Library/Core/Q15Bounds.lean`, and matched across TS, Python and Rust by
`artifacts/q15_conformance_v1.txt`). Off the hot path, the server proves windows of 64 lanes with
`circuits/zepto_window.circom`. A window counts as final only when its receipt verifies.

## What one receipt proves

The public signals are `prevCommit, nextCommit, codesCommit, truthCommit, m, eps, seq`. A valid
proof means the prover knows `pred[64]`, `actual[64]` and a salt such that, for every lane:

- `pred` and `actual` are Q15 values.
- The lane is silent (code 0) only if `|actual - pred| <= eps`.
- Otherwise its code is exactly `encodeResidual3(clamp(actual - pred, -m, m), m)`.
- The next state is `applyResidual3(pred, code, m)`, the value a receiver rebuilds from the packet alone.

The commitments are Poseidon hashes of the packed `pred`, next states, codes, and `actual` plus
the salt. They tie the proof to one window.

## What a receiver checks

`createZeptoProver().verify` (and `POST /api/zepto/verify`) needs only what a receiver already
has: its own states, the 3-bit packets it received, the envelope and the sequence number. It
accepts the window only if all of these hold:

1. The Groth16 proof verifies.
2. `m`, `eps` and `seq` are the ones expected.
3. `codesCommit` matches the packets received.
4. `prevCommit` matches the receiver's own states.
5. `nextCommit` matches the states the receiver derives from (4) and (3).

The true states and the salt never leave the sender.

## In the app

At each sealed window, the browser sends the sealing tick's 3-bit lanes (up to 64; rollback
lanes resync exactly and are not on the 3-bit wire) to `POST /api/zepto/prove`. It then runs the
receiver check. One receipt is in flight at a time, at most one starts every 4 s, and the server
queues at most two more. Every other window is shown as **Not sampled**, never as verified. The
chaos controls use the real verifier:

- **Tamper** forges a receipt's public signal, and the pairing check rejects it.
- **Byzantine** asks the prover to certify a packet that lies about a residual, and the witness
  check refuses it.
- **Recover** re-checks the original receipts.

Proving takes about 0.7 s per window (15,276 constraints) in a separate process
(`server/zeptoWorker.mjs`), so it never blocks the web server.

## Keys: development only

`artifacts/zepto_window.zkey` comes from a **local single-party** powers-of-tau and phase-2
ceremony (see `artifacts/manifest.json`). Whoever ran it could forge proofs. Before relying on
these receipts outside development, rebuild with a public phase-1 file and a multi-party phase 2:

```bash
PTAU=/path/to/powersOfTau28_hez_final_15.ptau scripts/build_zepto_circuit.sh
```

Rebuilding needs circom 2.2.x. CI needs only the committed artifacts: `server/zeptoSnark.test.ts`
proves, verifies, forges and chains real windows on every run.
