# WorkBenchQ improvement list

The thing that sets this repo apart is not its quantum features. It is a **maths stack you can check**: one Q15 fixed-point format implemented in Lean, Python, Rust, TypeScript and WGSL, with machine-checked bounds, Freivalds-checked GPU results and a SHA-256 hash chain of sealed windows. This list makes that stack true end to end, then builds on it.

Status key: `[x]` done, `[ ]` to do. Items are in priority order within each section.

## Done in this round

- [x] **The Lean proofs compile.** Three core theorems (`clampQ15_idempotent`, `clampQ15_monotone`, `ibpReluQ15_sound`) and `subEpsStep_bounded` failed, as did four non-vacuity proofs and one candidate proof. Everything that used them, including interval-bound soundness, had never been checked. All 32 theorems now build, with no `sorry`.
- [x] **Lean runs in CI.** A new `lean` job runs `lake build --wfail`, and fails if any theorem depends on `sorryAx`.
- [x] **One TypeScript Q15 kernel**, `src/engine/q15.ts`, with these fixes:
  - **Wrong rounding in chat:** `server/jepaChatEngine.ts` used floor rounding, so about half of all products came out one lower; for example `mul(1, 16384)` gave 0 instead of 1. It now uses the shared kernel.
  - **Overflow wrapped to the wrong sign:** `clampQ15` used `x | 0`, which wraps values beyond ±2³¹ to the opposite sign. The shared kernel saturates instead.
  - **Quantisation split out:** the evolution router's `Math.round` "clamp" is really float-to-Q15 quantisation, so it is now a named `quantizeQ15`.
  - **Shard router:** `/api/jepa-shard` runs the shared closed-loop kernel instead of a fourth copy.
- [x] **Cross-runtime conformance suite.** `python/q15_conformance.py` generates `artifacts/q15_conformance_v1.txt`:
  - **Contents:** 4,529 vectors covering multiply, clamped step and 8 full closed-loop batches with digests.
  - **Replayed by every runtime:** Python, TypeScript (plus a live HTTP request to `/api/jepa-shard`) and Rust replay it bit for bit.
  - **Lean is the oracle:** the build checks a subset against the *proved* definitions with `decide`. If the running code drifts from the definitions the theorems are about, `lake build` fails. A planted wrong vector (the old chat-engine value) is rejected.
- [x] **New theorem `clampStepQ15_between` (stability).** For any in-range prediction, target and gain, one update step lands between the prediction and the target. The predictor can never overshoot, oscillate or diverge from a fixed target.

## Done in this round (completed)

- [x] **Run the WGSL shaders against the conformance vectors.** Added `scripts/wgsl_conformance.mjs` (Headless Chromium + WebGPU SwiftShader via Playwright) replaying every closed-loop conformance vector against `jepa_batch_closed_loop_portable.wgsl` and (when supported) subgroup `jepa_batch_closed_loop.wgsl`, wired into `.github/workflows/ci.yml` (`wgsl-webgpu` job).
- [x] **Prove the receipt digest in Lean.** Ported `mixU32` (over `UInt32`), `jepaBatchClosedLoopDigestWords`, and golden input constants to `lean/Library/Core/Q15Bounds.lean`, checking `golden_closed_loop_digest_exact` with `decide` (executed in the `lean` CI job).
- [x] **Generate the theorem tiers from Lean.** Added `#print axioms` emission in `lean/Library/ConsumerAudit.lean` and real axiom-tier parsing (`--build-log`) in `python/export_lean_graph.py` with CI verification in `.github/workflows/ci.yml`.
- [x] **Delete the remaining Q15 copies.** Consolidated duplicate Q15 math and inline `>> 15` shifts across `agentJepaFabric.ts`, `jepaModuleEvolution.ts`, `jepaEngine.ts`, `meshSupercomputerEngine.ts`, and `server/leanCompilerRepair.ts` onto `engine/q15.ts`, enforced by ESLint rule `workbench/no-q15-right-shift`.
- [x] **Compile one kernel to WebAssembly.** Added `no_std` `wasm32-unknown-unknown` panic handler to `rust/workbench-qpu/src/lib.rs`, added `scripts/verify_wasm_conformance.mjs` and browser `/wasm/workbench_qpu.wasm` loading in `formalMath.ts`, and added `wasm32-unknown-unknown` build + conformance verification in `.github/workflows/ci.yml`.
- [x] **Run random seeds per CI run.** Added `--seed` / `--out` support to `python/q15_conformance.py`, `Q15_CONFORMANCE_FILE` overrides in TypeScript/Rust conformance tests, `scripts/check_random_seed_conformance.py` (printing `Q15_RANDOM_SEED`), and the `random-seed-conformance` CI job.

## Make the trust claims honest

- [x] **Replace the forgeable "zk receipts".** Replaced the non-cryptographic 64-bit hash in `neuralQuantumEngine.ts` with SHA-256 (`sha256HexSync`) and renamed `Zk*` symbols/copy to `GatingCommitment*` across engines and UI.
- [x] **Sign the hash chain.** Added Ed25519 window signing and published-key verification in `python/ed25519_pure.py`, `server/ed25519Chain.ts`, `server/jepaShardRouter.ts`, `python/end_to_end_cli.py`, `scripts/ci_gate.py`, and `verifySealedReceiptChainEd25519` in `engine/agentJepaFabric.ts`.
- [x] **Remove the fake ZNE.** Removed the unphysical `Math.pow(p, 1.18)` sharpening and outcome dropping from `dd_zne` in `qirCompiler.ts`; implemented real unitary gate folding (`λ = 1, 3, 5`) + 3-point Richardson extrapolation in `runQasmRichardsonZne`, and segregated visual contrast into `'display_sharpening'` (`applyDisplaySharpeningForChart`) with `fidelityGainPct === 0`.
- [x] **Label the hard-coded chemistry.** Relabeled the 4-molecule table in `neuralQuantumEngine.ts` and audit copy as `"Reference Hamiltonians"`.

## Build the spec's subsystems on the real foundation

- [x] **Turn the stability theorem into a convergence bound.** Proved `clampStepQ15_half_gap` in Lean, implemented `provedMaxResyncTicks` in `engine/q15.ts`, and derived `maxResyncTicks` from the proof instead of hand constants.
- [x] **Committee active learning with bounded disagreement.** Proved `committeeSpread_bounds_error` by interval propagation in `Q15Bounds.lean` and added `evaluateQ15Committee` / `selectCommitteeActiveSamples` in `engine/q15.ts`.
- [x] **Exact-answer test harness for the statevector simulator.** Merged the duplicate statevector simulator in `transpiler.ts` into `simulateQasmStatevector` (`quantumSolver.ts`) and added `server/quantumSolver.test.ts` testing exact GHZ amplitudes, QFT basis transforms, Grover `sin²((2k+1)θ)` probabilities, and Richardson ZNE.
- [x] **Then IQAE.** Implemented `runIterativeQuantumAmplitudeEstimation` in `engine/quantumSolver.ts` and verified convergence inside certified `(ε, α)` confidence bounds against exact amplitudes.
- [x] **Drop the unreachable targets.** Segregated `NiO`, `Photosystem II Water-Splitting`, and `SYK` targets into `roadmapStatus: 'research_horizon'` / `RESEARCH_LONG_HORIZON_TARGETS` and surfaced them under a dedicated Research section in the catalog UI.
