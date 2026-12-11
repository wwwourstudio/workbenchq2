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

-- Explicit Tier 1 axiom audit probes (must contain zero sorryAx / Lean.ofReduceBool / Lean.trustCompiler)
#print axioms clampQ15_bounded
#print axioms mulQ15_no_i32_overflow
#print axioms mulQ15_bounded
#print axioms clampStepQ15_bounded
#print axioms ibpReluQ15_sound
#print axioms ibpMulQ15_sound
#print axioms quadratic_error_nonneg
#print axioms subEpsStep_bounded
#print axioms clampedDriftAccum_bounded
#print axioms witness_nonvacuous_envelope
#print axioms witness_nonvacuous_ibp
#print axioms witness_nonvacuous_ibp_mul
#print axioms consumer_closed_loop_transition_safe
#print axioms consumer_subeps_guard_safe
#print axioms boundary_eps_extremes_valid

end Library.ConsumerAudit
