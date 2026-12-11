/-!
WorkBench Stage 1 Formal Core — Q15 Fixed-Point Arithmetic, Clamped Transitions,
Spectral Margin, Quadratic Drift Guard, Interval Bound Propagation (IBP), and
Signed Cumulative Sub-Epsilon Drift Integrator.

Epistemic mode: formally_proved (Tier 1: pure Lean 4 core, zero Mathlib,
zero forbidden tokens, no Classical.choice).
-/

namespace Library.Core.Q15Bounds

def Q15_MIN : Int := -32768
def Q15_MAX : Int := 32767
def Q15_SCALE : Int := 32768
def Q15_HALF : Int := 16384
def I32_MIN : Int := -2147483648
def I32_MAX : Int := 2147483647

/-- Saturating clamp into signed 16-bit Q15 domain `[-32768, 32767]`. -/
def clampQ15 (x : Int) : Int :=
  if x < Q15_MIN then Q15_MIN
  else if x > Q15_MAX then Q15_MAX
  else x

/-- Pre-clamped rounded saturating Q15 product matching WGSL/Rust/Wasm/Python/TS bit-for-bit. -/
def mulQ15 (a b : Int) : Int :=
  let ca := clampQ15 a
  let cb := clampQ15 b
  clampQ15 ((ca * cb + Q15_HALF) / Q15_SCALE)

/-- Saturating Q15 addition. -/
def addQ15 (a b : Int) : Int :=
  clampQ15 (a + b)

/-- Clamped affine step toward target with blending gain `alphaQ15` in `[1024, 32767]`. -/
def clampStepQ15 (pred target alphaQ15 : Int) : Int :=
  let diff := clampQ15 (target - pred)
  let delta := mulQ15 diff alphaQ15
  clampQ15 (pred + delta)

/-- Envelope contract enforced by `/api/jepa-shard` (`i32_v1`) and WGSL kernels. -/
structure ShardEnvelope where
  epsQ15 : Int
  maxSqErrQ15 : Int
  minMarginQ15 : Int
  clampAlphaQ15 : Int
  subEpsDriftCapQ15 : Int
  maxResyncTicks : Nat
  deriving Repr, DecidableEq

/-- Admissibility predicate for a shard envelope. -/
def envelopeValid (e : ShardEnvelope) : Prop :=
  0 ≤ e.epsQ15 ∧ e.epsQ15 ≤ Q15_MAX ∧
  0 ≤ e.maxSqErrQ15 ∧
  Q15_MIN ≤ e.minMarginQ15 ∧ e.minMarginQ15 ≤ Q15_MAX ∧
  1024 ≤ e.clampAlphaQ15 ∧ e.clampAlphaQ15 ≤ Q15_MAX ∧
  0 ≤ e.subEpsDriftCapQ15 ∧ e.subEpsDriftCapQ15 ≤ Q15_MAX ∧
  1 ≤ e.maxResyncTicks

/-- Exact Q15 interval box `[lo, hi]` for single-pass Interval Bound Propagation (IBP). -/
structure Q15Interval where
  lo : Int
  hi : Int
  deriving Repr, DecidableEq

def Q15Interval.valid (iv : Q15Interval) : Prop :=
  Q15_MIN ≤ iv.lo ∧ iv.lo ≤ iv.hi ∧ iv.hi ≤ Q15_MAX

def Q15Interval.mem (x : Int) (iv : Q15Interval) : Prop :=
  iv.lo ≤ x ∧ x ≤ iv.hi

/-- Monotone Q15 ReLU lifted onto intervals. -/
def reluQ15 (x : Int) : Int :=
  if x < 0 then 0 else clampQ15 x

def ibpReluQ15 (iv : Q15Interval) : Q15Interval :=
  { lo := reluQ15 iv.lo, hi := reluQ15 iv.hi }

/-- Exact Q15 interval multiplication lifted onto intervals (sign-aware). -/
def ibpMulQ15 (iv : Q15Interval) (w : Int) : Q15Interval :=
  if 0 ≤ w then
    { lo := mulQ15 iv.lo w, hi := mulQ15 iv.hi w }
  else
    { lo := mulQ15 iv.hi w, hi := mulQ15 iv.lo w }

/-- Signed cumulative sub-epsilon drift integrator defeating stealth drift below `epsQ15`.
    Resets accumulator to `0` on trip, matching WGSL/Rust/Python/Express/TS bit-for-bit. -/
def subEpsStep (accum residual cap : Int) : Int :=
  let next := accum + residual
  if next < -cap ∨ next > cap then 0
  else next

def subEpsTriggersResync (accum residual cap : Int) : Bool :=
  let next := accum + residual
  decide (next < -cap ∨ next > cap)

theorem clampQ15_bounded (x : Int) :
    Q15_MIN ≤ clampQ15 x ∧ clampQ15 x ≤ Q15_MAX := by
  unfold clampQ15 Q15_MIN Q15_MAX
  split
  · omega
  · split <;> omega

theorem clampQ15_idempotent (x : Int) :
    clampQ15 (clampQ15 x) = clampQ15 x := by
  unfold clampQ15 Q15_MIN Q15_MAX
  split
  · simp
  · split
    · simp
    · split
      · omega
      · split <;> omega

theorem clampQ15_monotone {x y : Int} (h : x ≤ y) :
    clampQ15 x ≤ clampQ15 y := by
  unfold clampQ15 Q15_MIN Q15_MAX
  split <;> split <;> try omega
  all_goals (split <;> omega)

/-- Proves pre-clamped Q15 product + rounding bias never overflows signed 32-bit WGSL `i32`.
    Pure Lean 4 core proof without Mathlib `nlinarith`. -/
theorem mulQ15_no_i32_overflow (a b : Int) :
    I32_MIN ≤ clampQ15 a * clampQ15 b + Q15_HALF ∧
    clampQ15 a * clampQ15 b + Q15_HALF ≤ I32_MAX := by
  have ha := clampQ15_bounded a
  have hb := clampQ15_bounded b
  unfold Q15_MIN Q15_MAX Q15_HALF I32_MIN I32_MAX at *
  have hpp : 0 ≤ (clampQ15 a + 32768) * (clampQ15 b + 32768) :=
    Int.mul_nonneg (by omega) (by omega)
  have hmm : 0 ≤ (32768 - clampQ15 a) * (32768 - clampQ15 b) :=
    Int.mul_nonneg (by omega) (by omega)
  have hpm : 0 ≤ (clampQ15 a + 32768) * (32768 - clampQ15 b) :=
    Int.mul_nonneg (by omega) (by omega)
  have hmp : 0 ≤ (32768 - clampQ15 a) * (clampQ15 b + 32768) :=
    Int.mul_nonneg (by omega) (by omega)
  simp only [Int.add_mul, Int.mul_add, Int.sub_mul, Int.mul_sub] at hpp hmm hpm hmp
  constructor <;> omega

theorem mulQ15_bounded (a b : Int) :
    Q15_MIN ≤ mulQ15 a b ∧ mulQ15 a b ≤ Q15_MAX := by
  unfold mulQ15
  exact clampQ15_bounded _

theorem mulQ15_monotone_nonneg {x y w : Int} (hxy : x ≤ y) (hw : 0 ≤ w) :
    mulQ15 x w ≤ mulQ15 y w := by
  unfold mulQ15
  have hcxy : clampQ15 x ≤ clampQ15 y := clampQ15_monotone hxy
  have hcw : 0 ≤ clampQ15 w := by
    unfold clampQ15 Q15_MIN Q15_MAX
    split
    · omega
    · split <;> omega
  have hprod : clampQ15 x * clampQ15 w ≤ clampQ15 y * clampQ15 w := by
    have hdiff : 0 ≤ (clampQ15 y - clampQ15 x) * clampQ15 w :=
      Int.mul_nonneg (by omega) hcw
    rw [Int.sub_mul] at hdiff
    omega
  apply clampQ15_monotone
  unfold Q15_HALF Q15_SCALE
  omega

theorem mulQ15_antitone_nonpos {x y w : Int} (hxy : x ≤ y) (hw : w ≤ 0) :
    mulQ15 y w ≤ mulQ15 x w := by
  unfold mulQ15
  have hcxy : clampQ15 x ≤ clampQ15 y := clampQ15_monotone hxy
  have hcw : 0 ≤ -clampQ15 w := by
    unfold clampQ15 Q15_MIN Q15_MAX
    split
    · omega
    · split <;> omega
  have hprod : clampQ15 y * clampQ15 w ≤ clampQ15 x * clampQ15 w := by
    have hdiff : 0 ≤ (clampQ15 y - clampQ15 x) * (-clampQ15 w) :=
      Int.mul_nonneg (by omega) hcw
    rw [Int.mul_neg, Int.sub_mul] at hdiff
    omega
  apply clampQ15_monotone
  unfold Q15_HALF Q15_SCALE
  omega

theorem ibpMulQ15_sound (x w : Int) (iv : Q15Interval) (hmem : iv.mem x) :
    (ibpMulQ15 iv w).mem (mulQ15 x w) := by
  unfold ibpMulQ15 Q15Interval.mem at *
  split
  · rename_i hw
    exact ⟨mulQ15_monotone_nonneg hmem.1 hw, mulQ15_monotone_nonneg hmem.2 hw⟩
  · rename_i hw
    have hwn : w ≤ 0 := by omega
    exact ⟨mulQ15_antitone_nonpos hmem.2 hwn, mulQ15_antitone_nonpos hmem.1 hwn⟩

theorem addQ15_bounded (a b : Int) :
    Q15_MIN ≤ addQ15 a b ∧ addQ15 a b ≤ Q15_MAX := by
  unfold addQ15
  exact clampQ15_bounded _

theorem clampStepQ15_bounded (pred target alphaQ15 : Int) :
    Q15_MIN ≤ clampStepQ15 pred target alphaQ15 ∧
    clampStepQ15 pred target alphaQ15 ≤ Q15_MAX := by
  unfold clampStepQ15
  exact clampQ15_bounded _

theorem clampStepQ15_fixed_point (pred alphaQ15 : Int)
    (hpred : Q15_MIN ≤ pred ∧ pred ≤ Q15_MAX) :
    clampStepQ15 pred pred alphaQ15 = pred := by
  unfold clampStepQ15 mulQ15 clampQ15 Q15_MIN Q15_MAX Q15_HALF Q15_SCALE at *
  have hzero : pred - pred = 0 := by omega
  rw [hzero]
  simp
  split
  · omega
  · split <;> omega

/-- Spectral margin & quadratic norm-drift safety gate. -/
def spectralAndQuadraticSafe (sqErrQ15 marginQ15 : Int) (e : ShardEnvelope) : Prop :=
  0 ≤ sqErrQ15 ∧ sqErrQ15 ≤ e.maxSqErrQ15 ∧ marginQ15 ≥ e.minMarginQ15

theorem quadratic_error_nonneg (actual pred : Int) :
    0 ≤ (actual - pred) * (actual - pred) :=
  if h : 0 ≤ actual - pred then
    Int.mul_nonneg h h
  else by
    have hneg : 0 ≤ -(actual - pred) := by omega
    have hsq : 0 ≤ (-(actual - pred)) * (-(actual - pred)) := Int.mul_nonneg hneg hneg
    simpa [Int.neg_mul, Int.mul_neg, Int.neg_neg] using hsq

theorem ibpReluQ15_sound (x : Int) (iv : Q15Interval)
    (hvalid : iv.valid) (hmem : iv.mem x) :
    (ibpReluQ15 iv).mem (reluQ15 x) := by
  unfold ibpReluQ15 Q15Interval.mem Q15Interval.valid reluQ15 clampQ15 Q15_MIN Q15_MAX at *
  constructor
  · split
    · split <;> omega
    · split
      · omega
      · split <;> split <;> try omega
        all_goals (split <;> omega)
  · split
    · split <;> omega
    · split
      · omega
      · split <;> split <;> try omega
        all_goals (split <;> omega)

/-- Proves signed cumulative sub-epsilon drift stays strictly inside `[-cap, +cap]` (and resets to 0 on trip). -/
theorem subEpsStep_bounded (accum residual cap : Int) (hcap : 0 ≤ cap) :
    -cap ≤ subEpsStep accum residual cap ∧ subEpsStep accum residual cap ≤ cap := by
  unfold subEpsStep
  split <;> omega

/-- Bounded multi-tick drift ceiling: N clamped steps of size at most `maxDelta` cannot exceed `N * maxDelta`. -/
def clampedDriftAccum (maxDelta : Int) : List Int → Int
  | [] => 0
  | d :: ds =>
      let c := if d < -maxDelta then -maxDelta else if d > maxDelta then maxDelta else d
      c + clampedDriftAccum maxDelta ds

theorem clampedDriftAccum_bounded (maxDelta : Int) (hnonneg : 0 ≤ maxDelta) (ds : List Int) :
    -(ds.length : Int) * maxDelta ≤ clampedDriftAccum maxDelta ds ∧
    clampedDriftAccum maxDelta ds ≤ (ds.length : Int) * maxDelta := by
  induction ds with
  | nil =>
      simp [clampedDriftAccum]
  | cons d rest ih =>
      simp only [clampedDriftAccum, List.length_cons]
      have hlen : ((rest.length + 1 : Nat) : Int) = (rest.length : Int) + 1 := by omega
      rw [hlen, Int.neg_mul, Int.add_mul, Int.one_mul]
      rw [Int.neg_mul] at ih
      split
      · constructor <;> omega
      · split
        · constructor <;> omega
        · constructor <;> omega

end Library.Core.Q15Bounds
