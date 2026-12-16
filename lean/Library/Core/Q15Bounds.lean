/-!
WorkBench Stage 1 Formal Core — Q15 Fixed-Point Arithmetic, Clamped Transitions,
Spectral Margin, Quadratic Drift Guard, Interval Bound Propagation (IBP), and
Signed Cumulative Sub-Epsilon Drift Integrator.

Epistemic mode: formally_proved (Tier 1: pure Lean 4 core, zero Mathlib,
zero sorryAx/ofReduceBool/trustCompiler; proofs using `omega` may rely on `Classical.choice`,
and `python/export_lean_graph.py --build-log` reports the exact `#print axioms` set).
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
  have hb := clampQ15_bounded x
  unfold Q15_MIN Q15_MAX at hb
  generalize clampQ15 x = c at *
  unfold clampQ15 Q15_MIN Q15_MAX
  by_cases h1 : c < -32768 <;> by_cases h2 : c > 32767 <;>
    simp only [h1, h2, if_true, if_false] <;> omega

theorem clampQ15_monotone {x y : Int} (h : x ≤ y) :
    clampQ15 x ≤ clampQ15 y := by
  unfold clampQ15 Q15_MIN Q15_MAX
  by_cases h1 : x < -32768 <;> by_cases h2 : x > 32767 <;>
    by_cases h3 : y < -32768 <;> by_cases h4 : y > 32767 <;>
    simp only [h1, h2, h3, h4, if_true, if_false] <;> omega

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
  unfold ibpReluQ15 Q15Interval.mem Q15Interval.valid at *
  unfold reluQ15 clampQ15 Q15_MIN Q15_MAX at *
  obtain ⟨hlo, hhi⟩ := hmem
  constructor
  · by_cases a1 : iv.lo < 0 <;> by_cases a2 : iv.lo < -32768 <;> by_cases a3 : iv.lo > 32767 <;>
      by_cases b1 : x < 0 <;> by_cases b2 : x < -32768 <;> by_cases b3 : x > 32767 <;>
      simp only [a1, a2, a3, b1, b2, b3, if_true, if_false] <;> omega
  · by_cases a1 : iv.hi < 0 <;> by_cases a2 : iv.hi < -32768 <;> by_cases a3 : iv.hi > 32767 <;>
      by_cases b1 : x < 0 <;> by_cases b2 : x < -32768 <;> by_cases b3 : x > 32767 <;>
      simp only [a1, a2, a3, b1, b2, b3, if_true, if_false] <;> omega

/-- Proves signed cumulative sub-epsilon drift stays strictly inside `[-cap, +cap]` (and resets to 0 on trip). -/
theorem subEpsStep_bounded (accum residual cap : Int) (hcap : 0 ≤ cap) :
    -cap ≤ subEpsStep accum residual cap ∧ subEpsStep accum residual cap ≤ cap := by
  unfold subEpsStep
  dsimp only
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

/-- `clampQ15` is the identity on the Q15 range. -/
theorem clampQ15_of_mem {x : Int} (h : Q15_MIN ≤ x ∧ x ≤ Q15_MAX) : clampQ15 x = x := by
  unfold Q15_MIN Q15_MAX at h
  unfold clampQ15 Q15_MIN Q15_MAX
  by_cases h1 : x < -32768 <;> by_cases h2 : x > 32767 <;>
    simp only [h1, h2, if_true, if_false] <;> omega

/-- Clamping never flips the sign of `x` nor increases its magnitude. -/
theorem clampQ15_sign (x : Int) :
    (0 ≤ x → 0 ≤ clampQ15 x ∧ clampQ15 x ≤ x) ∧ (x ≤ 0 → x ≤ clampQ15 x ∧ clampQ15 x ≤ 0) := by
  unfold clampQ15 Q15_MIN Q15_MAX
  by_cases h1 : x < -32768 <;> by_cases h2 : x > 32767 <;>
    simp only [h1, h2, if_true, if_false] <;> omega

/-- No-overshoot (stability) theorem for the closed-loop predictor update: for in-range
    prediction, target and gain `0 ≤ alphaQ15 ≤ 32767`, one `clampStepQ15` lands between the
    prediction and the target. The predictor therefore never oscillates around or diverges
    from a fixed target, and `|target - step| ≤ |target - pred|`. -/
theorem clampStepQ15_between (pred target alphaQ15 : Int)
    (hp : Q15_MIN ≤ pred ∧ pred ≤ Q15_MAX) (ht : Q15_MIN ≤ target ∧ target ≤ Q15_MAX)
    (ha : 0 ≤ alphaQ15 ∧ alphaQ15 ≤ Q15_MAX) :
    (pred ≤ target →
      pred ≤ clampStepQ15 pred target alphaQ15 ∧ clampStepQ15 pred target alphaQ15 ≤ target) ∧
    (target ≤ pred →
      target ≤ clampStepQ15 pred target alphaQ15 ∧ clampStepQ15 pred target alphaQ15 ≤ pred) := by
  have hsign := clampQ15_sign (target - pred)
  have hdb := clampQ15_bounded (target - pred)
  have haa : clampQ15 alphaQ15 = alphaQ15 :=
    clampQ15_of_mem ⟨by unfold Q15_MIN at *; omega, ha.2⟩
  unfold clampStepQ15 mulQ15
  dsimp only
  generalize clampQ15 (target - pred) = d at *
  have hdd : clampQ15 d = d := clampQ15_of_mem hdb
  rw [hdd, haa]
  unfold Q15_MIN Q15_MAX Q15_HALF Q15_SCALE at *
  have hpos : 0 ≤ d → 0 ≤ d * alphaQ15 ∧ d * alphaQ15 ≤ d * 32767 := by
    intro h
    have h1 : 0 ≤ d * alphaQ15 := Int.mul_nonneg h ha.1
    have h2 : 0 ≤ d * (32767 - alphaQ15) := Int.mul_nonneg h (by omega)
    rw [Int.mul_sub] at h2
    omega
  have hneg : d ≤ 0 → d * 32767 ≤ d * alphaQ15 ∧ d * alphaQ15 ≤ 0 := by
    intro h
    have h1 : 0 ≤ (-d) * alphaQ15 := Int.mul_nonneg (by omega) ha.1
    have h2 : 0 ≤ (-d) * (32767 - alphaQ15) := Int.mul_nonneg (by omega) (by omega)
    rw [Int.neg_mul] at h1
    rw [Int.neg_mul, Int.mul_sub] at h2
    omega
  generalize d * alphaQ15 = p at *
  have hq : (0 ≤ d → 0 ≤ (p + 16384) / 32768 ∧ (p + 16384) / 32768 ≤ d) ∧
      (d ≤ 0 → d ≤ (p + 16384) / 32768 ∧ (p + 16384) / 32768 ≤ 0) := by
    constructor
    · intro h; have := hpos h; omega
    · intro h; have := hneg h; omega
  generalize (p + 16384) / 32768 = q at *
  constructor
  · intro hle
    have hs := hsign.1 (by omega)
    have hqq := hq.1 hs.1
    rw [clampQ15_of_mem (x := q) (by unfold Q15_MIN Q15_MAX; omega),
      clampQ15_of_mem (x := pred + q) (by unfold Q15_MIN Q15_MAX; omega)]
    omega
  · intro hle
    have hs := hsign.2 (by omega)
    have hqq := hq.2 hs.2
    rw [clampQ15_of_mem (x := q) (by unfold Q15_MIN Q15_MAX; omega),
      clampQ15_of_mem (x := pred + q) (by unfold Q15_MIN Q15_MAX; omega)]
    omega

/-! ### Zeptoverse 3-bit residual wire

Code `0` is a silent tick (nothing sent). A non-zero delta is clamped to the envelope
`[-m, m]` and rounded to one of seven levels `(k - 4) * m / 3`, `k ∈ [1, 7]`. Sender and
receiver both advance on the decoded value, so a 3-bit packet is all the receiver needs. -/

/-- Clamp into `[lo, hi]`. -/
def clampTo (lo hi x : Int) : Int :=
  if x < lo then lo else if x > hi then hi else x

theorem clampTo_bounded {lo hi : Int} (h : lo ≤ hi) (x : Int) :
    lo ≤ clampTo lo hi x ∧ clampTo lo hi x ≤ hi := by
  unfold clampTo
  by_cases h1 : x < lo
  · simp only [h1, if_true]; omega
  · by_cases h2 : x > hi
    · simp only [h1, h2, if_true, if_false]; omega
    · simp only [h1, h2, if_false]; omega

/-- 3-bit residual code: `0` silent, `1..7` levels. -/
def encodeResidual3 (d m : Int) : Int :=
  if d = 0 then 0
  else
    let m' := clampTo 1 Q15_MAX m
    let dc := clampTo (-m') m' d
    clampTo 1 7 (4 + (6 * dc + m') / (2 * m'))

/-- Decoded residual for a 3-bit code. -/
def decodeResidual3 (k m : Int) : Int :=
  let k' := clampTo 0 7 k
  if k' = 0 then 0 else ((k' - 4) * clampTo 1 Q15_MAX m) / 3

/-- Receiver step: shared prediction plus decoded packet, saturated to Q15. -/
def applyResidual3 (pred k m : Int) : Int :=
  clampQ15 (clampQ15 pred + decodeResidual3 k m)

/-- Every code fits in 3 bits. -/
theorem encodeResidual3_range (d m : Int) :
    0 ≤ encodeResidual3 d m ∧ encodeResidual3 d m ≤ 7 := by
  unfold encodeResidual3
  by_cases hd : d = 0
  · simp only [hd, if_true]; omega
  · simp only [hd, if_false]
    have := clampTo_bounded (lo := 1) (hi := 7) (by omega)
      (4 + (6 * clampTo (-clampTo 1 Q15_MAX m) (clampTo 1 Q15_MAX m) d + clampTo 1 Q15_MAX m) /
        (2 * clampTo 1 Q15_MAX m))
    omega

/-- A zero residual is never sent, and the silent code decodes to zero. -/
theorem encodeResidual3_silent (m : Int) : encodeResidual3 0 m = 0 := by
  simp [encodeResidual3]

theorem decodeResidual3_silent (m : Int) : decodeResidual3 0 m = 0 := by
  simp [decodeResidual3, clampTo]

/-- A decoded packet never leaves the envelope `[-m, m]` (for an envelope inside Q15). -/
theorem decodeResidual3_bounded (k m : Int) (h1 : 1 ≤ m) (h2 : m ≤ Q15_MAX) :
    -m ≤ decodeResidual3 k m ∧ decodeResidual3 k m ≤ m := by
  unfold decodeResidual3
  have hm : clampTo 1 Q15_MAX m = m := by
    unfold clampTo
    have : ¬ m < 1 := by omega
    have : ¬ m > Q15_MAX := by omega
    simp only [*, if_false]
  rw [hm]
  have hk := clampTo_bounded (lo := 0) (hi := 7) (by omega) k
  generalize clampTo 0 7 k = k' at hk ⊢
  have : k' = 0 ∨ k' = 1 ∨ k' = 2 ∨ k' = 3 ∨ k' = 4 ∨ k' = 5 ∨ k' = 6 ∨ k' = 7 := by omega
  rcases this with h | h | h | h | h | h | h | h <;> subst h <;> simp <;> omega

/-- The receiver's state stays in Q15 whatever packet arrives. -/
theorem applyResidual3_bounded (pred k m : Int) :
    Q15_MIN ≤ applyResidual3 pred k m ∧ applyResidual3 pred k m ≤ Q15_MAX := by
  unfold applyResidual3
  exact clampQ15_bounded _

/-! ### Convergence bound from `clampStepQ15_between` -/

/-- Exact contraction bound: when `|target - pred| ≤ 32767` and `16384 ≤ alphaQ15 ≤ 32767`,
    each `clampStepQ15` halves the residual up to the `+1` asymmetric round-half-up bit;
    for `pred ≤ target` (or `16385 ≤ alphaQ15`) the strict halving `2 * |target - step| ≤ |target - pred|` holds. -/
theorem clampStepQ15_contraction (pred target alphaQ15 : Int)
    (hp : Q15_MIN ≤ pred ∧ pred ≤ Q15_MAX)
    (ht : Q15_MIN ≤ target ∧ target ≤ Q15_MAX)
    (hgap : -Q15_MAX ≤ target - pred ∧ target - pred ≤ Q15_MAX)
    (ha : Q15_HALF ≤ alphaQ15 ∧ alphaQ15 ≤ Q15_MAX) :
    let next := clampStepQ15 pred target alphaQ15
    (pred ≤ target → 2 * (target - next) ≤ target - pred) ∧
    (target ≤ pred → 2 * (next - target) ≤ (pred - target) + 1) := by
  have haa : clampQ15 alphaQ15 = alphaQ15 :=
    clampQ15_of_mem ⟨by unfold Q15_MIN Q15_HALF at *; omega, ha.2⟩
  have hdd : clampQ15 (target - pred) = target - pred :=
    clampQ15_of_mem ⟨by unfold Q15_MIN Q15_MAX at *; omega, hgap.2⟩
  unfold clampStepQ15 mulQ15
  dsimp only
  rw [hdd, haa, hdd]
  unfold Q15_MIN Q15_MAX Q15_HALF Q15_SCALE at *
  have hq_nonneg : 0 ≤ target - pred →
      ((target - pred) * 16384 + 16384) / 32768 ≤ ((target - pred) * alphaQ15 + 16384) / 32768 ∧
      ((target - pred) * alphaQ15 + 16384) / 32768 ≤ target - pred := by
    intro hd
    have h1 : 0 ≤ (target - pred) * (alphaQ15 - 16384) := Int.mul_nonneg hd (by omega)
    have h2 : 0 ≤ (target - pred) * (32767 - alphaQ15) := Int.mul_nonneg hd (by omega)
    rw [Int.mul_sub] at h1 h2
    constructor <;> omega
  have hq_nonpos : target - pred ≤ 0 →
      target - pred ≤ ((target - pred) * alphaQ15 + 16384) / 32768 ∧
      ((target - pred) * alphaQ15 + 16384) / 32768 ≤ ((target - pred) * 16384 + 16384) / 32768 := by
    intro hd
    have h1 : 0 ≤ (-(target - pred)) * (alphaQ15 - 16384) := Int.mul_nonneg (by omega) (by omega)
    have h2 : 0 ≤ (-(target - pred)) * (32767 - alphaQ15) := Int.mul_nonneg (by omega) (by omega)
    rw [Int.neg_mul, Int.mul_sub] at h1 h2
    constructor <;> omega
  constructor
  · intro hle
    have hd : 0 ≤ target - pred := by omega
    obtain ⟨hlo, hhi⟩ := hq_nonneg hd
    have hqc : clampQ15 (((target - pred) * alphaQ15 + 16384) / 32768) =
        ((target - pred) * alphaQ15 + 16384) / 32768 :=
      clampQ15_of_mem (by unfold Q15_MIN Q15_MAX; omega)
    rw [hqc]
    have hstep : clampQ15 (pred + ((target - pred) * alphaQ15 + 16384) / 32768) =
        pred + ((target - pred) * alphaQ15 + 16384) / 32768 :=
      clampQ15_of_mem (by unfold Q15_MIN Q15_MAX; omega)
    rw [hstep]
    omega
  · intro hle
    have hd : target - pred ≤ 0 := by omega
    obtain ⟨hlo, hhi⟩ := hq_nonpos hd
    have hqc : clampQ15 (((target - pred) * alphaQ15 + 16384) / 32768) =
        ((target - pred) * alphaQ15 + 16384) / 32768 :=
      clampQ15_of_mem (by unfold Q15_MIN Q15_MAX; omega)
    rw [hqc]
    have hstep : clampQ15 (pred + ((target - pred) * alphaQ15 + 16384) / 32768) =
        pred + ((target - pred) * alphaQ15 + 16384) / 32768 :=
      clampQ15_of_mem (by unfold Q15_MIN Q15_MAX; omega)
    rw [hstep]
    omega

/-- From any Q15 corner `(pred, target)` (max initial gap 65535), two steps with `alpha ≥ 16384`
    bring the residual inside `[-32767, 32767]` where contraction halves the gap. -/
theorem clampStepQ15_enter_half (pred target alphaQ15 : Int)
    (hp : Q15_MIN ≤ pred ∧ pred ≤ Q15_MAX)
    (ht : Q15_MIN ≤ target ∧ target ≤ Q15_MAX)
    (ha : Q15_HALF ≤ alphaQ15 ∧ alphaQ15 ≤ Q15_MAX) :
    let s1 := clampStepQ15 pred target alphaQ15;
    let s2 := clampStepQ15 s1 target alphaQ15;
    -Q15_MAX ≤ target - s2 ∧ target - s2 ≤ Q15_MAX := by
  have hStepProgress : ∀ p : Int, (Q15_MIN ≤ p ∧ p ≤ Q15_MAX) →
      let next := clampStepQ15 p target alphaQ15;
      (Q15_MAX < target - p → target - next ≤ (target - p) - 16384 ∧ next ≤ target) ∧
      (target - p < -Q15_MAX → (target - p) + 16384 ≤ target - next ∧ target ≤ next) := by
    intro p hpb
    have haa : clampQ15 alphaQ15 = alphaQ15 :=
      clampQ15_of_mem ⟨by unfold Q15_MIN Q15_HALF at *; omega, ha.2⟩
    unfold clampStepQ15 mulQ15
    dsimp only
    rw [haa]
    unfold Q15_MIN Q15_MAX Q15_HALF Q15_SCALE at *
    constructor
    · intro hbig
      have hc : clampQ15 (target - p) = 32767 := by
        unfold clampQ15 Q15_MIN Q15_MAX
        rw [if_neg (by omega), if_pos (by omega)]
      rw [hc]
      have hcc : clampQ15 32767 = 32767 := clampQ15_of_mem (by unfold Q15_MIN Q15_MAX; omega)
      rw [hcc]
      have hm : 0 ≤ 32767 * (alphaQ15 - 16384) := Int.mul_nonneg (by omega) (by omega)
      have hm2 : 0 ≤ 32767 * (32767 - alphaQ15) := Int.mul_nonneg (by omega) (by omega)
      rw [Int.mul_sub] at hm hm2
      have hqc : clampQ15 ((32767 * alphaQ15 + 16384) / 32768) =
          (32767 * alphaQ15 + 16384) / 32768 :=
        clampQ15_of_mem (by unfold Q15_MIN Q15_MAX; omega)
      rw [hqc]
      have hsc : clampQ15 (p + (32767 * alphaQ15 + 16384) / 32768) =
          p + (32767 * alphaQ15 + 16384) / 32768 :=
        clampQ15_of_mem (by unfold Q15_MIN Q15_MAX; omega)
      rw [hsc]
      omega
    · intro hneg
      have hc : clampQ15 (target - p) = -32768 := by
        unfold clampQ15 Q15_MIN Q15_MAX
        split
        · rfl
        · rw [if_neg (by omega)]; omega
      rw [hc]
      have hcc : clampQ15 (-32768) = -32768 := clampQ15_of_mem (by unfold Q15_MIN Q15_MAX; omega)
      rw [hcc]
      have hm : 0 ≤ 32768 * (alphaQ15 - 16384) := Int.mul_nonneg (by omega) (by omega)
      have hm2 : 0 ≤ 32768 * (32767 - alphaQ15) := Int.mul_nonneg (by omega) (by omega)
      rw [Int.mul_sub] at hm hm2
      have hqc : clampQ15 (((-32768) * alphaQ15 + 16384) / 32768) =
          ((-32768) * alphaQ15 + 16384) / 32768 :=
        clampQ15_of_mem (by unfold Q15_MIN Q15_MAX; omega)
      rw [hqc]
      have hsc : clampQ15 (p + ((-32768) * alphaQ15 + 16384) / 32768) =
          p + ((-32768) * alphaQ15 + 16384) / 32768 :=
        clampQ15_of_mem (by unfold Q15_MIN Q15_MAX; omega)
      rw [hsc]
      omega
  dsimp only
  have hs1b := clampStepQ15_bounded pred target alphaQ15
  have h1 := hStepProgress pred hp
  have h2 := hStepProgress (clampStepQ15 pred target alphaQ15) hs1b
  have hbtw1 := clampStepQ15_between pred target alphaQ15 hp ht ⟨by unfold Q15_HALF at *; omega, ha.2⟩
  have hbtw2 := clampStepQ15_between (clampStepQ15 pred target alphaQ15) target alphaQ15 hs1b ht
    ⟨by unfold Q15_HALF at *; omega, ha.2⟩
  unfold Q15_MIN Q15_MAX at *
  by_cases hgt : 32767 < target - pred
  · have ha1 := h1.1 hgt
    by_cases hgt2 : 32767 < target - clampStepQ15 pred target alphaQ15
    · have ha2 := h2.1 hgt2
      omega
    · have hb2 := hbtw2.1 ha1.2
      omega
  · by_cases hlt : target - pred < -32767
    · have ha1 := h1.2 hlt
      by_cases hlt2 : target - clampStepQ15 pred target alphaQ15 < -32767
      · have ha2 := h2.2 hlt2
        omega
      · have hb2 := hbtw2.2 ha1.2
        omega
    · by_cases hord : pred ≤ target
      · have hb1 := hbtw1.1 hord
        have hb2 := hbtw2.1 hb1.2
        omega
      · have hb1 := hbtw1.2 (by omega)
        have hb2 := hbtw2.2 hb1.1
        omega

/-! ### Committee active learning via Q15 interval propagation -/

def listMinQ15 : List Int → Int
  | [] => 0
  | [x] => clampQ15 x
  | x :: xs => min (clampQ15 x) (listMinQ15 xs)

def listMaxQ15 : List Int → Int
  | [] => 0
  | [x] => clampQ15 x
  | x :: xs => max (clampQ15 x) (listMaxQ15 xs)

def committeeInterval (preds : List Int) : Q15Interval :=
  { lo := listMinQ15 preds, hi := listMaxQ15 preds }

def committeeSpreadQ15 (preds : List Int) : Int :=
  let iv := committeeInterval preds
  iv.hi - iv.lo

theorem listMinQ15_le_mem (preds : List Int) (p : Int) (hmem : p ∈ preds) :
    listMinQ15 preds ≤ clampQ15 p := by
  induction preds with
  | nil => cases hmem
  | cons x xs ih =>
    cases xs with
    | nil =>
      simp only [List.mem_singleton] at hmem
      subst hmem
      simp [listMinQ15]
    | cons y ys =>
      simp only [listMinQ15]
      rcases List.mem_cons.mp hmem with rfl | htail
      · exact Int.min_le_left _ _
      · exact Int.le_trans (Int.min_le_right _ _) (ih htail)

theorem mem_le_listMaxQ15 (preds : List Int) (p : Int) (hmem : p ∈ preds) :
    clampQ15 p ≤ listMaxQ15 preds := by
  induction preds with
  | nil => cases hmem
  | cons x xs ih =>
    cases xs with
    | nil =>
      simp only [List.mem_singleton] at hmem
      subst hmem
      simp [listMaxQ15]
    | cons y ys =>
      simp only [listMaxQ15]
      rcases List.mem_cons.mp hmem with rfl | htail
      · exact Int.le_max_left _ _
      · exact Int.le_trans (ih htail) (Int.le_max_right _ _)

/-- Whenever the true target lies in the committee prediction interval `[min, max]`,
    the committee disagreement spread `max - min` upper-bounds every member's error. -/
theorem committeeSpread_bounds_error (preds : List Int) (target : Int)
    (ht : (committeeInterval preds).mem target) :
    ∀ p ∈ preds, -(committeeSpreadQ15 preds) ≤ clampQ15 p - target ∧
      clampQ15 p - target ≤ committeeSpreadQ15 preds := by
  intro p hp
  unfold committeeInterval Q15Interval.mem at ht
  unfold committeeSpreadQ15 committeeInterval
  dsimp only at ht ⊢
  have hlo := listMinQ15_le_mem preds p hp
  have hhi := mem_le_listMaxQ15 preds p hp
  omega

/-! ### Verified receipt digest specification (`mixU32` & closed loop in `UInt32`) -/

def intToU32 (x : Int) : UInt32 :=
  if x < 0 then
    UInt32.ofNat (4294967296 - ((-x).toNat % 4294967296))
  else
    UInt32.ofNat (x.toNat % 4294967296)

def mixU32 (a b : UInt32) : UInt32 :=
  let x0 := a ^^^ (b * (2654435761 : UInt32))
  let x1 := (x0 ^^^ (x0 >>> 16)) * (2246822519 : UInt32)
  let x2 := (x1 ^^^ (x1 >>> 13)) * (3266489917 : UInt32)
  x2 ^^^ (x2 >>> 16)

private def setU32At (xs : List UInt32) (idx : Nat) (f : UInt32 → UInt32) : List UInt32 :=
  match xs, idx with
  | [], _ => []
  | x :: rest, 0 => f x :: rest
  | x :: rest, k + 1 => x :: setU32At rest k f

private def loopDigestAux
    (pairs : List (Int × Int)) (weights : List Int)
    (epsQ15 maxSqErrQ15 minMarginQ15 clampAlphaQ15 cap : Int)
    (seedId : UInt32) (idx : Nat) (accums : List Int) (digest : List UInt32) : List UInt32 :=
  match pairs with
  | [] => digest
  | (sRaw, tRaw) :: rest =>
    let dim := max 1 weights.length
    let w := clampQ15 ((weights.drop (idx % dim)).headD 0)
    let s := clampQ15 sRaw
    let tgt := clampQ15 tRaw
    let nextPred := clampStepQ15 (mulQ15 s w) tgt clampAlphaQ15
    let residual := clampQ15 (tgt - nextPred)
    let absRes := if residual < 0 then -residual else residual
    let sqErr := clampTo 0 Q15_MAX ((residual * residual + Q15_HALF) / Q15_SCALE)
    let margin := clampQ15 (Q15_MAX - absRes)
    let curAcc := accums.headD 0
    let nextAccRaw := curAcc + residual
    let subEpsTripped := decide (nextAccRaw < -cap ∨ nextAccRaw > cap)
    let isDivergent := decide (absRes > epsQ15)
    let needsResync := decide (sqErr > maxSqErrQ15 ∨ margin < minMarginQ15) || subEpsTripped
    let packedState := mixU32 (intToU32 nextPred) (intToU32 sqErr)
    let flags : UInt32 := (if isDivergent then 1 else 0) ||| (if needsResync then 2 else 0)
    let laneDigest := mixU32 (packedState ^^^ flags) ((UInt32.ofNat idx ^^^ seedId) + (0x9e3779b9 : UInt32))
    let nextDigest := setU32At digest (idx % 8) (fun w0 => w0 ^^^ laneDigest)
    loopDigestAux rest weights epsQ15 maxSqErrQ15 minMarginQ15 clampAlphaQ15 cap seedId (idx + 1)
      (accums.drop 1) nextDigest

def jepaBatchClosedLoopDigestWords
    (states targets weights : List Int)
    (epsQ15 maxSqErrQ15 minMarginQ15 clampAlphaQ15 subEpsDriftCapQ15 : Int)
    (seedId : UInt32) (accums : List Int := []) : List UInt32 :=
  let cap := if subEpsDriftCapQ15 < 0 then 0 else subEpsDriftCapQ15
  loopDigestAux (states.zip targets) weights epsQ15 maxSqErrQ15 minMarginQ15 clampAlphaQ15 cap
    seedId 0 accums [0, 0, 0, 0, 0, 0, 0, 0]

/-- Kernel-checked proof that the Lean specification reproduces the canonical golden loop digest. -/
theorem golden_closed_loop_digest_exact :
    jepaBatchClosedLoopDigestWords
      [-32768, -16384, -1, 0, 1, 8192, 16384, 32767]
      [-32000, -16000, 127, 128, -128, 8400, 16500, 32000]
      [29491, 28672, 29184, 28160, 29696, 28416, 28928, 29184]
      128 8192 512 8192 512 (1337 : UInt32) =
    [0x30a57243, 0xd905aa26, 0x49ddf423, 0x1996d4e2,
     0xf9bc4c15, 0x5bc046be, 0x626d3b50, 0xdb37dfda] := by
  decide

end Library.Core.Q15Bounds
