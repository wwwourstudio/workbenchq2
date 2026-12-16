import Library.Core.Q15Bounds
import Library.NonVacuityAudit
import Library.VerifiedCandidates

/-!
WorkBench Stage 1 Consumer Audit.
Downstream contract imported by Rust/WGSL/Express shard consumers verifying end-to-end
closed-loop Q15 state safety and auditing axioms of every exported theorem.
Notice `Library.EmpiricalQuarantine` is intentionally NOT imported here.
-/

namespace Library.ConsumerAudit

open Library.Core.Q15Bounds
open Library.NonVacuityAudit
open Library.VerifiedCandidates

/-- Closed-loop shard transition preserves signed 16-bit Q15 domain invariants. -/
theorem consumer_closed_loop_transition_safe
    (e : ShardEnvelope) (_he : envelopeValid e) (pred target : Int) :
    Q15_MIN ≤ clampStepQ15 pred target e.clampAlphaQ15 ∧
    clampStepQ15 pred target e.clampAlphaQ15 ≤ Q15_MAX :=
  clampStepQ15_bounded pred target e.clampAlphaQ15

/-- Closed-loop sub-epsilon drift guard remains strictly bounded for any valid envelope. -/
theorem consumer_subeps_guard_safe
    (e : ShardEnvelope) (he : envelopeValid e) (accum residual : Int) :
    -e.subEpsDriftCapQ15 ≤ subEpsStep accum residual e.subEpsDriftCapQ15 ∧
    subEpsStep accum residual e.subEpsDriftCapQ15 ≤ e.subEpsDriftCapQ15 := by
  have hcap : 0 ≤ e.subEpsDriftCapQ15 := by
    unfold envelopeValid at he
    omega
  exact subEpsStep_bounded accum residual e.subEpsDriftCapQ15 hcap

-- Explicit Tier 1 axiom audit probes across every exported theorem
-- (must contain zero sorryAx / Lean.ofReduceBool / Lean.trustCompiler; `export_lean_graph.py --build-log` classifies classical vs constructive)
#print axioms clampQ15_bounded
#print axioms clampQ15_idempotent
#print axioms clampQ15_monotone
#print axioms clampQ15_of_mem
#print axioms clampQ15_sign
#print axioms mulQ15_no_i32_overflow
#print axioms mulQ15_bounded
#print axioms mulQ15_monotone_nonneg
#print axioms mulQ15_antitone_nonpos
#print axioms addQ15_bounded
#print axioms clampStepQ15_bounded
#print axioms clampStepQ15_fixed_point
#print axioms clampStepQ15_between
#print axioms clampStepQ15_contraction
#print axioms clampStepQ15_enter_half
#print axioms clampTo_bounded
#print axioms encodeResidual3_range
#print axioms encodeResidual3_silent
#print axioms decodeResidual3_silent
#print axioms decodeResidual3_bounded
#print axioms applyResidual3_bounded
#print axioms listMinQ15_le_mem
#print axioms mem_le_listMaxQ15
#print axioms committeeSpread_bounds_error
#print axioms golden_closed_loop_digest_exact
#print axioms ibpReluQ15_sound
#print axioms ibpMulQ15_sound
#print axioms quadratic_error_nonneg
#print axioms subEpsStep_bounded
#print axioms clampedDriftAccum_bounded
#print axioms canonicalEnvelope_is_valid
#print axioms canonicalInterval_is_valid
#print axioms canonicalPoint_in_interval
#print axioms witness_nonvacuous_envelope
#print axioms witness_nonvacuous_ibp
#print axioms witness_nonvacuous_spectral_guard
#print axioms witness_nonvacuous_subeps_guard
#print axioms witness_nonvacuous_ibp_mul
#print axioms ibp_box_zero_radius_tight
#print axioms q15_corner_extremes_bounded
#print axioms boundary_eps_extremes_valid
#print axioms consumer_closed_loop_transition_safe
#print axioms consumer_subeps_guard_safe

end Library.ConsumerAudit
