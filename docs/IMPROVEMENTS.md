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

## Next: close the remaining gaps in "verifiable"

- [ ] **Run the WGSL shaders against the conformance vectors.** The Rust test `wgpu_cpu_parity.rs` never touches a GPU: the crate has no `wgpu` dependency, so the shaders are the one runtime nothing checks. Headless Chromium with WebGPU on SwiftShader runs compute shaders on CPU in CI, so a Playwright test could run `jepa_batch_closed_loop*.wgsl` on the `loop` vectors and compare digests.
- [ ] **Prove the receipt digest in Lean.** Port `mixU32` (with `UInt32`) and the closed loop to Lean, then check the golden digest with `decide`. The digest in every receipt would then be reproduced by the specification itself, not only by four implementations that agree.
- [ ] **Generate the theorem tiers from Lean.** `artifacts/lean_graph.json` reports "Tier 1, no `Classical.choice`" from a text scan. `#print axioms` shows `mulQ15_no_i32_overflow` and others *do* use `Classical.choice` (through `omega`), so the file header's claim is wrong. Emit tiers from the real `#print axioms` output in the Lean CI job.
- [ ] **Delete the remaining Q15 copies.** These modules re-implement pieces of the kernel:
  - `src/engine/agentJepaFabric.ts`, `jepaModuleEvolution.ts`, `jepaEngine.ts`
  - the inline shifts in `meshSupercomputerEngine.ts`
  - `server/leanCompilerRepair.ts` (BigInt)

  Route them through `src/engine/q15.ts` and add an ESLint rule forbidding `>> 15` outside it.
- [ ] **Compile one kernel to WebAssembly.** Build `rust/workbench-qpu` to `wasm32-unknown-unknown` in CI and serve it to the browser. `formalMath.ts` already probes `wb_mul_q15`, so the browser would run the same compiled code the Rust tests check.
- [ ] **Run random seeds per CI run.** Keep the committed vectors fixed, but also generate a fresh seed each run and diff Python, Rust and TypeScript live. Print the seed so any failure can be reproduced.

## Make the trust claims honest

- [ ] **Replace the forgeable "zk receipts".** `computeZkWeightsDigest` and `computeZkCommitmentHex` in `src/engine/neuralQuantumEngine.ts` use a 64-bit non-cryptographic hash. Switch them to SHA-256, which the Rust and server paths already use, and drop the "zk" name until there is a real proof system.
- [ ] **Sign the hash chain.** Sealed windows are chained but unsigned, so anyone who can recompute SHA-256 can forge a new chain. Add an Ed25519 signature per window with a published key, and verify it in `verify_and_resolve_window_hash`.
- [ ] **Remove the fake ZNE.** The `dd_zne` mode in `src/engine/qirCompiler.ts` raises probabilities to the power 1.18 and drops small outcomes. That is sharpening, not zero-noise extrapolation, and it biases results. Either implement real Richardson extrapolation (run at noise scales 1, 3 and 5 by gate folding, then fit) or rename it "display sharpening" and keep it out of any numbers shown as results.
- [ ] **Label the hard-coded chemistry.** The "OpenFermion compiler" in `neuralQuantumEngine.ts` is a fixed table of 4 molecules. Label it "reference Hamiltonians" in the UI.

## Build the spec's subsystems on the real foundation

- [ ] **Turn the stability theorem into a convergence bound.** Extend `clampStepQ15_between` to strict progress: for gains of at least 16384 the gap at least halves, up to rounding. That gives a proved number of ticks to reach `epsQ15`. Use it to set `maxResyncTicks` from the proof instead of by hand.
- [ ] **Committee active learning with bounded disagreement.** Build an ensemble of K Q15 predictors. Compute its spread (max minus min) in Q15, then prove in Lean, by interval propagation, that the spread bounds every member's error. The result is an uncertainty signal you can certify, used to pick which samples to label.
- [ ] **Exact-answer test harness for the statevector simulator.** Before adding IQAE or QSVT, test `quantumSolver.ts` against closed forms: GHZ amplitudes, the QFT of basis states, and Grover success probability `sin²((2k+1)θ)`. Also merge its duplicate in `transpiler.ts`.
- [ ] **Then IQAE.** Iterative amplitude estimation fits the simulator directly and has a known error bound, which can be tested against those closed forms.
- [ ] **Drop the unreachable targets.** The NiO, water and SYK targets in the spec have no code path here. Move them to a "research" section rather than the roadmap.
