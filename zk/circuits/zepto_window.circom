pragma circom 2.1.6;

// Zeptoverse 3-bit residual window: one Groth16 receipt for W gated transitions.
//
// For every transition the proof shows, without revealing the true state:
//   1. pred and actual are Q15 integers;
//   2. dc = clamp(actual - pred, -m, m)                       (the envelope clamp);
//   3. either the tick was silent (code 0), which is only allowed when |actual - pred| <= eps,
//      or code = encodeResidual3(dc, m) in 1..7               (Lean `encodeResidual3`);
//   4. next = clampQ15(pred + decodeResidual3(code, m))       (Lean `applyResidual3`).
// Public: m, eps, seq and Poseidon commitments to pred, next, the codes, and (salted) actual.
//
// Integer facts used below: all magnitudes stay under 2^20, far below the BN254 field size, so
// every field equation here is also an equation over the integers.

include "../../node_modules/circomlib/circuits/comparators.circom";
include "../../node_modules/circomlib/circuits/bitify.circom";
include "../../node_modules/circomlib/circuits/poseidon.circom";

// x is an integer in [-2^(n-1), 2^(n-1)).
template SignedRange(n) {
    signal input x;
    component b = Num2Bits(n);
    b.in <== x + (1 << (n - 1));
}

// a < b for signed a, b in [-2^(n-1), 2^(n-1)).
template SLessThan(n) {
    signal input a;
    signal input b;
    signal output out;
    component lt = LessThan(n);
    lt.in[0] <== a + (1 << (n - 1));
    lt.in[1] <== b + (1 << (n - 1));
    out <== lt.out;
}

// y = clamp(x, lo, hi) for signed values below 2^(n-1) in magnitude, lo <= hi.
template SClamp(n) {
    signal input x;
    signal input lo;
    signal input hi;
    signal output y;
    component below = SLessThan(n);
    below.a <== x;
    below.b <== lo;
    component above = SLessThan(n);
    above.a <== hi;
    above.b <== x;
    signal t1 <== below.out * (lo - x);
    signal t2 <== above.out * (hi - x);
    y <== x + t1 + t2;
}

template ZeptoLane() {
    signal input m;
    signal input eps;
    signal input pred;
    signal input actual;
    // Prover hints, all constrained below.
    signal input silent;   // 1 = nothing sent this tick
    signal input rPlus3;   // round(3*dc/m) + 3, in 0..6
    signal input rem;      // 6*dc + m - 2*m*r, in [0, 2m)
    signal input vOff;     // decoded level + 32768
    signal input rem2;     // r*m - 3*v, in 0..2
    signal output code;
    signal output next;

    component pr = SignedRange(16);
    pr.x <== pred;
    component ar = SignedRange(16);
    ar.x <== actual;

    signal diff <== actual - pred;

    // 2. Envelope clamp.
    component cl = SClamp(18);
    cl.x <== diff;
    cl.lo <== -m;
    cl.hi <== m;
    signal dc <== cl.y;

    // 3a. Silence is only allowed inside the eps band, and a zero residual is always silent.
    silent * (silent - 1) === 0;
    component overHi = SLessThan(18);
    overHi.a <== eps;
    overHi.b <== diff;
    silent * overHi.out === 0;
    component overLo = SLessThan(18);
    overLo.a <== diff;
    overLo.b <== -eps;
    silent * overLo.out === 0;
    component isZero = IsZero();
    isZero.in <== dc;
    isZero.out * (1 - silent) === 0;

    // 3b. r = floor((6*dc + m) / (2*m)), proved by quotient and remainder.
    component rBits = Num2Bits(3);
    rBits.in <== rPlus3;
    component rMax = LessThan(3);
    rMax.in[0] <== rPlus3;
    rMax.in[1] <== 7;
    rMax.out === 1;
    signal r <== rPlus3 - 3;
    signal mr <== m * r;
    6 * dc + m === 2 * mr + rem;
    component remBits = Num2Bits(16);
    remBits.in <== rem;
    component remMax = LessThan(17);
    remMax.in[0] <== rem;
    remMax.in[1] <== 2 * m;
    remMax.out === 1;

    code <== (1 - silent) * (rPlus3 + 1);

    // 4. v = floor(r*m / 3), then the receiver step.
    component vBits = Num2Bits(16);
    vBits.in <== vOff;
    signal v <== vOff - 32768;
    mr === 3 * v + rem2;
    component rem2Bits = Num2Bits(2);
    rem2Bits.in <== rem2;
    component rem2Max = LessThan(2);
    rem2Max.in[0] <== rem2;
    rem2Max.in[1] <== 3;
    rem2Max.out === 1;

    signal vEff <== (1 - silent) * v;
    component sat = SClamp(18);
    sat.x <== pred + vEff;
    sat.lo <== -32768;
    sat.hi <== 32767;
    next <== sat.y;
}

// Packs up to 15 Q15 values (offset to 16-bit unsigned) into one field element.
template PackQ15(k) {
    signal input xs[k];
    signal output out;
    var acc = 0;
    for (var j = 0; j < k; j++) {
        acc += (xs[j] + 32768) * (1 << (16 * j));
    }
    out <== acc;
}

// Packs up to 16 three-bit codes into one field element.
template Pack3(k) {
    signal input xs[k];
    signal output out;
    var acc = 0;
    for (var j = 0; j < k; j++) {
        acc += xs[j] * (1 << (3 * j));
    }
    out <== acc;
}

template ZeptoWindow(W) {
    signal input m;
    signal input eps;
    signal input seq;
    signal input salt;
    signal input pred[W];
    signal input actual[W];
    signal input silent[W];
    signal input rPlus3[W];
    signal input rem[W];
    signal input vOff[W];
    signal input rem2[W];

    signal output prevCommit;
    signal output nextCommit;
    signal output codesCommit;
    signal output truthCommit;

    // Envelope inside Q15: 1 <= m <= 32767, 0 <= eps <= 32767.
    component mBits = Num2Bits(15);
    mBits.in <== m - 1;
    component epsBits = Num2Bits(15);
    epsBits.in <== eps;
    signal seqSq <== seq * seq; // bind seq into the constraint system

    component lane[W];
    signal code[W];
    signal next[W];
    for (var i = 0; i < W; i++) {
        lane[i] = ZeptoLane();
        lane[i].m <== m;
        lane[i].eps <== eps;
        lane[i].pred <== pred[i];
        lane[i].actual <== actual[i];
        lane[i].silent <== silent[i];
        lane[i].rPlus3 <== rPlus3[i];
        lane[i].rem <== rem[i];
        lane[i].vOff <== vOff[i];
        lane[i].rem2 <== rem2[i];
        code[i] <== lane[i].code;
        next[i] <== lane[i].next;
    }

    var SP = (W + 14) \ 15; // state packs
    var CP = (W + 15) \ 16; // code packs
    component pPack[SP];
    component nPack[SP];
    component aPack[SP];
    component prevH = Poseidon(SP);
    component nextH = Poseidon(SP);
    component truthH = Poseidon(SP + 1);
    for (var p = 0; p < SP; p++) {
        var k = (W - 15 * p) < 15 ? (W - 15 * p) : 15;
        pPack[p] = PackQ15(k);
        nPack[p] = PackQ15(k);
        aPack[p] = PackQ15(k);
        for (var j = 0; j < k; j++) {
            pPack[p].xs[j] <== pred[15 * p + j];
            nPack[p].xs[j] <== next[15 * p + j];
            aPack[p].xs[j] <== actual[15 * p + j];
        }
        prevH.inputs[p] <== pPack[p].out;
        nextH.inputs[p] <== nPack[p].out;
        truthH.inputs[p] <== aPack[p].out;
    }
    truthH.inputs[SP] <== salt;

    component cPack[CP];
    component codesH = Poseidon(CP);
    for (var p = 0; p < CP; p++) {
        var k = (W - 16 * p) < 16 ? (W - 16 * p) : 16;
        cPack[p] = Pack3(k);
        for (var j = 0; j < k; j++) {
            cPack[p].xs[j] <== code[16 * p + j];
        }
        codesH.inputs[p] <== cPack[p].out;
    }

    prevCommit <== prevH.out;
    nextCommit <== nextH.out;
    codesCommit <== codesH.out;
    truthCommit <== truthH.out;
}

component main {public [m, eps, seq]} = ZeptoWindow(64);
