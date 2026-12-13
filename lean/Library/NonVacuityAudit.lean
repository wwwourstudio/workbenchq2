import Library.Core.Q15Bounds

/-!
WorkBench Stage 1 Non-Vacuity Audit.
Constructs concrete inhabited witnesses proving that the hypotheses of every core theorem
and envelope predicate are satisfiable (never vacuously `False → P`).
-/

namespace Library.NonVacuityAudit

open Library.Core.Q15Bounds

def canonicalEnvelope : ShardEnvelope :=
  { epsQ15 := 128
    maxSqErrQ15 := 16384
    minMarginQ15 := 512
    clampAlphaQ15 := 8192
    subEpsDriftCapQ15 := 512
    maxResyncTicks := 32 }

def canonicalInterval : Q15Interval :=
  { lo := -256, hi := 512 }

theorem canonicalEnvelope_is_valid : envelopeValid canonicalEnvelope := by
  unfold envelopeValid canonicalEnvelope Q15_MIN Q15_MAX
  decide

theorem canonicalInterval_is_valid : canonicalInterval.valid := by
  unfold Q15Interval.valid canonicalInterval Q15_MIN Q15_MAX
  decide

theorem canonicalPoint_in_interval : canonicalInterval.mem 64 := by
  unfold Q15Interval.mem canonicalInterval
  decide

theorem witness_nonvacuous_envelope :
    ∃ e : ShardEnvelope, envelopeValid e :=
  ⟨canonicalEnvelope, canonicalEnvelope_is_valid⟩

theorem witness_nonvacuous_ibp :
    ∃ (iv : Q15Interval) (x : Int), iv.valid ∧ iv.mem x ∧ (ibpReluQ15 iv).mem (reluQ15 x) :=
  ⟨canonicalInterval, 64, canonicalInterval_is_valid, canonicalPoint_in_interval,
   ibpReluQ15_sound 64 canonicalInterval canonicalInterval_is_valid canonicalPoint_in_interval⟩

theorem witness_nonvacuous_spectral_guard :
    ∃ (e : ShardEnvelope) (sqErr margin : Int),
      envelopeValid e ∧ spectralAndQuadraticSafe sqErr margin e := by
  refine ⟨canonicalEnvelope, 1024, 1024, canonicalEnvelope_is_valid, ?_⟩
  unfold spectralAndQuadraticSafe canonicalEnvelope
  decide

theorem witness_nonvacuous_subeps_guard :
    ∃ (accum residual cap : Int),
      0 ≤ cap ∧ -cap ≤ subEpsStep accum residual cap ∧ subEpsStep accum residual cap ≤ cap :=
  ⟨256, 127, 512, by omega, subEpsStep_bounded 256 127 512 (by omega)⟩

theorem witness_nonvacuous_ibp_mul :
    ∃ (iv : Q15Interval) (x w : Int),
      iv.valid ∧ iv.mem x ∧ (ibpMulQ15 iv w).mem (mulQ15 x w) :=
  ⟨canonicalInterval, 64, -16384, canonicalInterval_is_valid, canonicalPoint_in_interval,
   ibpMulQ15_sound 64 (-16384) canonicalInterval canonicalPoint_in_interval⟩

end Library.NonVacuityAudit
