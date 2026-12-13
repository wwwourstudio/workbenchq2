import Library.Core.Q15Bounds

/-!
WorkBench Stage 1 Verified Candidate Lemmas.
Target module for CEGIS candidate lemmas promoted through `python/promote_candidate_lemmas.py`
after forbidden-token filtering, two-tier axiom auditing, and non-vacuity witness checks.
-/

namespace Library.VerifiedCandidates

open Library.Core.Q15Bounds

/-- Tightened Q15 box admissibility certificate promoted from exact IBP evaluation. -/
theorem ibp_box_zero_radius_tight (x : Int) (hx : Q15_MIN ≤ x ∧ x ≤ Q15_MAX) :
    let iv : Q15Interval := { lo := x, hi := x }
    iv.valid ∧ (ibpReluQ15 iv).mem (reluQ15 x) := by
  have hv : ({ lo := x, hi := x } : Q15Interval).valid := by
    unfold Q15Interval.valid
    exact ⟨hx.1, Int.le_refl x, hx.2⟩
  have hm : ({ lo := x, hi := x } : Q15Interval).mem x := ⟨Int.le_refl x, Int.le_refl x⟩
  exact ⟨hv, ibpReluQ15_sound x { lo := x, hi := x } hv hm⟩

/-- Saturation corner invariance at Q15 extremes `-32768` and `32767`. -/
theorem q15_corner_extremes_bounded :
    Q15_MIN ≤ mulQ15 Q15_MIN Q15_MIN ∧ mulQ15 Q15_MIN Q15_MIN ≤ Q15_MAX ∧
    Q15_MIN ≤ mulQ15 Q15_MAX Q15_MAX ∧ mulQ15 Q15_MAX Q15_MAX ≤ Q15_MAX := by
  exact ⟨(mulQ15_bounded Q15_MIN Q15_MIN).1,
         (mulQ15_bounded Q15_MIN Q15_MIN).2,
         (mulQ15_bounded Q15_MAX Q15_MAX).1,
         (mulQ15_bounded Q15_MAX Q15_MAX).2⟩

/-- Boundary eps_q15 = 0 and eps_q15 = 32767 both satisfy envelope validity. -/
theorem boundary_eps_extremes_valid :
    envelopeValid
      { epsQ15 := 0, maxSqErrQ15 := 4096, minMarginQ15 := 0,
        clampAlphaQ15 := 4096, subEpsDriftCapQ15 := 256, maxResyncTicks := 16 } ∧
    envelopeValid
      { epsQ15 := Q15_MAX, maxSqErrQ15 := 4096, minMarginQ15 := 0,
        clampAlphaQ15 := 4096, subEpsDriftCapQ15 := 256, maxResyncTicks := 16 } := by
  unfold envelopeValid Q15_MIN Q15_MAX
  constructor <;> decide

end Library.VerifiedCandidates
