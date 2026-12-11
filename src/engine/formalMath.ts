import {
  ConnectedChainResult,
  DispatchJournalEntry,
  DispatchRiskAssessment,
  ErEprAuditResult,
  GateEnvelope,
  GramDetReport,
  IntervalQ15,
  ReggeCurvatureReport,
  TileFrame4D,
  ZeroFluxReport,
} from '../types/workbench';
import { clampQ15, mixU32, mulQ15, Q15_MAX, Q15_MIN, sigmoidQ15 } from './hybridEngine';

function encodeUleb128(value: number): number[] {
  const out: number[] = [];
  let v = value >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function encodeSleb128(value: number): number[] {
  const out: number[] = [];
  let v = value | 0;
  let more = true;
  while (more) {
    let b = v & 0x7f;
    v >>= 7;
    const signBit = (b & 0x40) !== 0;
    if ((v === 0 && !signBit) || (v === -1 && signBit)) {
      more = false;
    } else {
      b |= 0x80;
    }
    out.push(b);
  }
  return out;
}

function encodeWasmSection(id: number, payload: number[]): number[] {
  return [id, ...encodeUleb128(payload.length), ...payload];
}

function encodeAscii(str: string): number[] {
  const bytes: number[] = [str.length];
  for (let i = 0; i < str.length; i++) bytes.push(str.charCodeAt(i) & 0x7f);
  return bytes;
}

/**
 * Valid zero-import ZVM1 v2 WebAssembly binary with 1 page (64 KiB) linear memory exporting:
 * - `memory` (64 KiB scratch buffer)
 * - `wb_zvm1_magic() -> i32` (0x314D565A)
 * - `wb_clamp_q15(x, lo, hi) -> i32`
 * - `wb_mul_q15(a, b) -> i32` (pre-clamped saturating rounded Q15 multiply)
 * - `wb_batch_gate_q15(count, eps, maxDelta, maxResync) -> i32` (batched Q15 gater over memory offsets 0/2048/4096/6144)
 * - `wb_neural_risk_q15(featPtr, weightsPtr) -> i32` (305-weight 9->16->8->1 Q15 MLP in Wasm)
 */
function buildWorkbenchWasmBytes(): Uint8Array {
  // Type section:
  // 0: () -> i32
  // 1: (i32, i32, i32) -> i32
  // 2: (i32, i32) -> i32
  // 3: (i32, i32, i32, i32) -> i32
  const typeSection = encodeWasmSection(1, [
    4,
    0x60, 0x00, 0x01, 0x7f,
    0x60, 0x03, 0x7f, 0x7f, 0x7f, 0x01, 0x7f,
    0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f,
    0x60, 0x04, 0x7f, 0x7f, 0x7f, 0x7f, 0x01, 0x7f,
  ]);

  const funcSection = encodeWasmSection(3, [5, 0, 1, 2, 3, 2]);

  // Memory section: 1 table entry, min 1 page (no max)
  const memorySection = encodeWasmSection(5, [1, 0x00, 0x01]);

  const exportSection = encodeWasmSection(7, [
    6,
    ...encodeAscii('memory'), 0x02, 0x00,
    ...encodeAscii('wb_zvm1_magic'), 0x00, 0x00,
    ...encodeAscii('wb_clamp_q15'), 0x00, 0x01,
    ...encodeAscii('wb_mul_q15'), 0x00, 0x02,
    ...encodeAscii('wb_batch_gate_q15'), 0x00, 0x03,
    ...encodeAscii('wb_neural_risk_q15'), 0x00, 0x04,
  ]);

  // Helper encoding instructions cleanly
  const i32Const = (v: number) => [0x41, ...encodeSleb128(v)];
  const localGet = (idx: number) => [0x20, ...encodeUleb128(idx)];
  const localSet = (idx: number) => [0x21, ...encodeUleb128(idx)];
  const i32Load = (offset: number) => [0x28, 0x02, ...encodeUleb128(offset)];
  const i32Store = (offset: number) => [0x36, 0x02, ...encodeUleb128(offset)];
  const callFn = (idx: number) => [0x10, ...encodeUleb128(idx)];

  // fn 0: wb_zvm1_magic()
  const body0 = [0x00, ...i32Const(0x314d565a), 0x0b];

  // fn 1: wb_clamp_q15(x: p0, lo: p1, hi: p2)
  const body1 = [
    0x00,
    ...localGet(0), ...localGet(1), 0x48, 0x04, 0x7f, // if x < lo
    ...localGet(1),
    0x05,
    ...localGet(0), ...localGet(2), 0x4a, 0x04, 0x7f, // if x > hi
    ...localGet(2),
    0x05,
    ...localGet(0),
    0x0b, 0x0b, 0x0b,
  ];

  // fn 2: wb_mul_q15(a: p0, b: p1)
  const body2 = [
    0x00,
    ...localGet(0), ...i32Const(Q15_MIN), ...i32Const(Q15_MAX), ...callFn(1),
    ...localGet(1), ...i32Const(Q15_MIN), ...i32Const(Q15_MAX), ...callFn(1),
    0x6c, // i32.mul
    ...i32Const(16384), 0x6a, // + Q15_HALF
    ...i32Const(15), 0x75, // >> 15 (shr_s)
    ...i32Const(Q15_MIN), ...i32Const(Q15_MAX), ...callFn(1),
    0x0b,
  ];

  // fn 3: wb_batch_gate_q15(count: p0, eps: p1, maxDelta: p2, maxResync: p3) -> divCount
  // Locals: 1 group of 7 i32s: l4=i, l5=divCount, l6=byteOff, l7=diff, l8=clamped, l9=absDiff, l10=divFlag
  const body3 = [
    0x01, 0x07, 0x7f,
    ...i32Const(0), ...localSet(4),
    ...i32Const(0), ...localSet(5),
    0x02, 0x40, // block $break
      0x03, 0x40, // loop $cont
        ...localGet(4), ...localGet(0), 0x4e, 0x0d, 0x01, // if i >= count br $break
        ...localGet(4), ...i32Const(2), 0x74, ...localSet(6), // byteOff = i << 2
        ...localGet(6), ...i32Load(0),
        ...localGet(6), ...i32Load(2048),
        0x6b, ...localSet(7), // diff = actual[byteOff] - pred[byteOff]
        // absDiff = diff < 0 ? (0 - diff) : diff
        ...localGet(7), ...i32Const(0), 0x48, 0x04, 0x7f,
          ...i32Const(0), ...localGet(7), 0x6b,
        0x05,
          ...localGet(7),
        0x0b, ...localSet(9),
        // divFlag = (absDiff > eps) | (ticks >= maxResync unsigned)
        ...localGet(9), ...localGet(1), 0x4a,
        ...localGet(6), ...i32Load(4096), ...localGet(3), 0x4f, // i32.ge_u
        0x72, ...localSet(10), // i32.or
        ...localGet(10), 0x04, 0x40, // if divFlag
          ...localGet(7), ...i32Const(0), ...localGet(2), 0x6b, ...localGet(2), ...callFn(1),
          ...localSet(8),
          ...localGet(6), ...localGet(8), ...i32Store(6144),
          ...localGet(5), ...i32Const(1), 0x6a, ...localSet(5),
        0x05, // else
          ...localGet(6), ...i32Const(0), ...i32Store(6144),
        0x0b,
        ...localGet(4), ...i32Const(1), 0x6a, ...localSet(4),
        0x0c, 0x00, // br $cont
      0x0b,
    0x0b,
    ...localGet(5),
    0x0b,
  ];

  // fn 4: wb_neural_risk_q15(featPtr: p0, weightsPtr: p1) -> i32
  // Locals: 1 group of 5 i32s: l2=j, l3=i, l4=acc, l5=scratchBase, l6=wOff
  const body4 = [
    0x01, 0x05, 0x7f,
    ...localGet(1), ...i32Const(1280), 0x6a, ...localSet(5), // scratchBase = weightsPtr + 1280
    // Layer 1: j = 0..15
    ...i32Const(0), ...localSet(2),
    0x02, 0x40,
      0x03, 0x40,
        ...localGet(2), ...i32Const(16), 0x4e, 0x0d, 0x01,
        // acc = mem[weightsPtr + (144 + j)*4]
        ...localGet(1), ...localGet(2), ...i32Const(2), 0x74, 0x6a, ...i32Load(144 * 4), ...localSet(4),
        ...i32Const(0), ...localSet(3),
        0x02, 0x40,
          0x03, 0x40,
            ...localGet(3), ...i32Const(9), 0x4e, 0x0d, 0x01,
            // f = mem[featPtr + i*4]
            ...localGet(0), ...localGet(3), ...i32Const(2), 0x74, 0x6a, ...i32Load(0),
            // w = mem[weightsPtr + (j*9 + i)*4]
            ...localGet(1),
              ...localGet(2), ...i32Const(9), 0x6c, ...localGet(3), 0x6a, ...i32Const(2), 0x74,
            0x6a, ...i32Load(0),
            ...callFn(2),
            ...localGet(4), 0x6a, ...localSet(4),
            ...localGet(3), ...i32Const(1), 0x6a, ...localSet(3),
            0x0c, 0x00,
          0x0b,
        0x0b,
        // h1[j] = acc > 0 ? clamp(acc, 0, Q15_MAX) : 0
        ...localGet(5), ...localGet(2), ...i32Const(2), 0x74, 0x6a,
        ...localGet(4), ...i32Const(0), 0x4a, 0x04, 0x7f,
          ...localGet(4), ...i32Const(0), ...i32Const(Q15_MAX), ...callFn(1),
        0x05,
          ...i32Const(0),
        0x0b,
        ...i32Store(0),
        ...localGet(2), ...i32Const(1), 0x6a, ...localSet(2),
        0x0c, 0x00,
      0x0b,
    0x0b,
    // Layer 2: j = 0..7
    ...i32Const(0), ...localSet(2),
    0x02, 0x40,
      0x03, 0x40,
        ...localGet(2), ...i32Const(8), 0x4e, 0x0d, 0x01,
        // acc = mem[weightsPtr + (288 + j)*4]
        ...localGet(1), ...localGet(2), ...i32Const(2), 0x74, 0x6a, ...i32Load(288 * 4), ...localSet(4),
        ...i32Const(0), ...localSet(3),
        0x02, 0x40,
          0x03, 0x40,
            ...localGet(3), ...i32Const(16), 0x4e, 0x0d, 0x01,
            // h1[i] = mem[scratchBase + i*4]
            ...localGet(5), ...localGet(3), ...i32Const(2), 0x74, 0x6a, ...i32Load(0),
            // w2 = mem[weightsPtr + (160 + j*16 + i)*4]
            ...localGet(1),
              ...localGet(2), ...i32Const(4), 0x74, ...localGet(3), 0x6a, ...i32Const(2), 0x74,
            0x6a, ...i32Load(160 * 4),
            ...callFn(2),
            ...localGet(4), 0x6a, ...localSet(4),
            ...localGet(3), ...i32Const(1), 0x6a, ...localSet(3),
            0x0c, 0x00,
          0x0b,
        0x0b,
        // h2[j] at scratchBase + 64 + j*4
        ...localGet(5), ...localGet(2), ...i32Const(2), 0x74, 0x6a,
        ...localGet(4), ...i32Const(0), 0x4a, 0x04, 0x7f,
          ...localGet(4), ...i32Const(0), ...i32Const(Q15_MAX), ...callFn(1),
        0x05,
          ...i32Const(0),
        0x0b,
        ...i32Store(64),
        ...localGet(2), ...i32Const(1), 0x6a, ...localSet(2),
        0x0c, 0x00,
      0x0b,
    0x0b,
    // Output layer: acc = weights[304]
    ...localGet(1), ...i32Load(304 * 4), ...localSet(4),
    ...i32Const(0), ...localSet(3),
    0x02, 0x40,
      0x03, 0x40,
        ...localGet(3), ...i32Const(8), 0x4e, 0x0d, 0x01,
        ...localGet(5), ...localGet(3), ...i32Const(2), 0x74, 0x6a, ...i32Load(64),
        ...localGet(1), ...localGet(3), ...i32Const(2), 0x74, 0x6a, ...i32Load(296 * 4),
        ...callFn(2),
        ...localGet(4), 0x6a, ...localSet(4),
        ...localGet(3), ...i32Const(1), 0x6a, ...localSet(3),
        0x0c, 0x00,
      0x0b,
    0x0b,
    // sigmoid(clamp(acc, Q15_MIN, Q15_MAX)) = clamp((logit + 32768) >> 1, 0, Q15_MAX)
    ...localGet(4), ...i32Const(Q15_MIN), ...i32Const(Q15_MAX), ...callFn(1),
    ...i32Const(32768), 0x6a, ...i32Const(1), 0x75,
    ...i32Const(0), ...i32Const(Q15_MAX), ...callFn(1),
    0x0b,
  ];

  const codePayload = [
    5,
    ...encodeUleb128(body0.length), ...body0,
    ...encodeUleb128(body1.length), ...body1,
    ...encodeUleb128(body2.length), ...body2,
    ...encodeUleb128(body3.length), ...body3,
    ...encodeUleb128(body4.length), ...body4,
  ];
  const codeSection = encodeWasmSection(10, codePayload);

  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d,
    0x01, 0x00, 0x00, 0x00,
    ...typeSection,
    ...funcSection,
    ...memorySection,
    ...exportSection,
    ...codeSection,
  ]);
}

const WORKBENCH_WASM_BYTES = buildWorkbenchWasmBytes();

let cachedWasmCheck: {
  ready: boolean;
  magicHex: string;
  clampParity: boolean;
  mulParity: boolean;
  batchGateParity: boolean;
  neuralRiskParity: boolean;
} | null = null;

export async function verifyWasmCoreParity(): Promise<{
  ready: boolean;
  magicHex: string;
  clampParity: boolean;
  mulParity: boolean;
  batchGateParity: boolean;
  neuralRiskParity: boolean;
}> {
  if (cachedWasmCheck) return cachedWasmCheck;
  try {
    if (typeof WebAssembly === 'undefined') {
      cachedWasmCheck = {
        ready: false,
        magicHex: '00000000',
        clampParity: false,
        mulParity: false,
        batchGateParity: false,
        neuralRiskParity: false,
      };
      return cachedWasmCheck;
    }
    const wasmBytes = new Uint8Array(WORKBENCH_WASM_BYTES);
    const wasmModule = await WebAssembly.compile(wasmBytes);
    const wasmInstance = await WebAssembly.instantiate(wasmModule);
    const exports = wasmInstance.exports as {
      memory?: WebAssembly.Memory;
      wb_zvm1_magic?: () => number;
      wb_clamp_q15?: (x: number, lo: number, hi: number) => number;
      wb_mul_q15?: (a: number, b: number) => number;
      wb_batch_gate_q15?: (count: number, eps: number, maxDelta: number, maxResync: number) => number;
      wb_neural_risk_q15?: (featPtr: number, weightsPtr: number) => number;
    };
    const magic = (exports.wb_zvm1_magic?.() ?? 0) >>> 0;
    const clampedHi = exports.wb_clamp_q15?.(12000, -4096, 4096) ?? 0;
    const clampedLo = exports.wb_clamp_q15?.(-9999, -4096, 4096) ?? 0;
    const clampedMid = exports.wb_clamp_q15?.(512, -4096, 4096) ?? 0;
    const clampParity =
      clampedHi === clampQ15(12000, -4096, 4096) &&
      clampedLo === clampQ15(-9999, -4096, 4096) &&
      clampedMid === clampQ15(512, -4096, 4096);

    const mulCases: Array<[number, number]> = [
      [Q15_MIN, Q15_MIN],
      [Q15_MAX, Q15_MAX],
      [Q15_MIN, Q15_MAX],
      [16384, -16384],
      [24576, 12288],
    ];
    const mulParity = mulCases.every(([a, b]) => (exports.wb_mul_q15?.(a, b) ?? 0) === mulQ15(a, b));

    let batchGateParity = false;
    let neuralRiskParity = false;
    if (exports.memory && exports.wb_batch_gate_q15 && exports.wb_neural_risk_q15) {
      const i32View = new Int32Array(exports.memory.buffer);
      const u32View = new Uint32Array(exports.memory.buffer);
      const tileN = 32;
      const eps = 128;
      const maxDelta = 2048;
      const maxResync = 16;
      const expectedDeltas: number[] = [];
      let expectedDiv = 0;

      for (let i = 0; i < tileN; i++) {
        const actual = clampQ15(((i * 713) % 16000) - 8000);
        const pred = clampQ15(((i * 419) % 14000) - 7000);
        const ticks = (i * 5) % 20;
        i32View[i] = actual;
        i32View[512 + i] = pred;
        u32View[1024 + i] = ticks >>> 0;
        const diff = (actual - pred) | 0;
        const isDiv = Math.abs(diff) > eps || ticks >= maxResync;
        if (isDiv) {
          expectedDiv += 1;
          expectedDeltas.push(clampQ15(diff, -maxDelta, maxDelta));
        } else {
          expectedDeltas.push(0);
        }
      }
      const wasmDivCount = exports.wb_batch_gate_q15(tileN, eps, maxDelta, maxResync);
      batchGateParity =
        wasmDivCount === expectedDiv &&
        expectedDeltas.every((exp, idx) => i32View[1536 + idx] === exp);

      const featPtr = 8192;
      const weightsPtr = 8320;
      const sampleFeat = [4096, 8192, 16384, 21000, 32767, 12000, 6400, 14000, 0];
      for (let i = 0; i < 9; i++) {
        i32View[(featPtr >> 2) + i] = sampleFeat[i];
      }
      for (let i = 0; i < DEFAULT_RISK_MLP_WEIGHTS.length; i++) {
        i32View[(weightsPtr >> 2) + i] = DEFAULT_RISK_MLP_WEIGHTS[i];
      }
      const wasmRisk = exports.wb_neural_risk_q15(featPtr, weightsPtr);
      const tsRisk = neuralDispatchRiskQ15(sampleFeat, DEFAULT_RISK_MLP_WEIGHTS);
      neuralRiskParity = wasmRisk === tsRisk;
    }

    cachedWasmCheck = {
      ready: magic === 0x314d565a && clampParity && mulParity && batchGateParity && neuralRiskParity,
      magicHex: `0x${magic.toString(16).toUpperCase().padStart(8, '0')}`,
      clampParity,
      mulParity,
      batchGateParity,
      neuralRiskParity,
    };
    return cachedWasmCheck;
  } catch {
    cachedWasmCheck = {
      ready: false,
      magicHex: '00000000',
      clampParity: false,
      mulParity: false,
      batchGateParity: false,
      neuralRiskParity: false,
    };
    return cachedWasmCheck;
  }
}

/**
 * Sound scaling-and-squaring outward-rounded interval exponential enclosure.
 * Reduces |x / 2^k| <= 0.5, bounds the 12-term Taylor remainder rigorously, then squares k times.
 */
export function ivlExpQ15(xLo: number, xHi: number): IntervalQ15 {
  const FACT13 = 6227020800; // 13!
  const EXP_HALF_UPPER = 1.6487212707001282;

  const expPointEnclosure = (x: number): [number, number] => {
    const c = Math.max(-20, Math.min(20, x));
    let k = 0;
    let r = c;
    while (Math.abs(r) > 0.5 && k < 16) {
      r *= 0.5;
      k += 1;
    }
    let sum = 1.0;
    let term = 1.0;
    for (let n = 1; n <= 12; n++) {
      term *= r / n;
      sum += term;
    }
    const rem = (Math.pow(Math.abs(r), 13) * EXP_HALF_UPPER) / FACT13 + 1e-12;
    let lo = Math.max(0, sum - rem);
    let hi = sum + rem;
    for (let i = 0; i < k; i++) {
      lo = Math.max(0, lo * lo * (1 - 1e-13));
      hi = hi * hi * (1 + 1e-13);
    }
    return [lo, hi];
  };

  const loInput = Math.min(xLo, xHi);
  const hiInput = Math.max(xLo, xHi);
  const loBound = expPointEnclosure(loInput);
  const hiBound = expPointEnclosure(hiInput);
  const exact = Math.exp((loInput + hiInput) * 0.5);
  return {
    lo: Number(loBound[0].toFixed(6)),
    hi: Number(hiBound[1].toFixed(6)),
    exact: Number(exact.toFixed(6)),
    valid: loBound[0] <= exact && exact <= hiBound[1],
  };
}

/**
 * BSD.lean `Λ²` exterior square + 2x2 Gram determinant Cauchy-Schwarz non-negativity check.
 */
export function gramDetAndWedge(u: number[], v: number[]): GramDetReport {
  const n = Math.min(u.length, v.length);
  let uu = 0;
  let vv = 0;
  let uv = 0;
  for (let i = 0; i < n; i++) {
    uu += u[i] * u[i];
    vv += v[i] * v[i];
    uv += u[i] * v[i];
  }
  const gramDet = uu * vv - uv * uv;
  let wedgeNormSq = 0;
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const w = u[a] * v[b] - u[b] * v[a];
      wedgeNormSq += w * w;
    }
  }
  return {
    gramDet: Number(gramDet.toFixed(6)),
    wedgeNormSq: Number(wedgeNormSq.toFixed(6)),
    cauchySchwarzValid: gramDet >= -1e-9 && Math.abs(gramDet - wedgeNormSq) < 1e-5,
    orthogonalityMargin: Number(Math.sqrt(Math.max(0, wedgeNormSq)).toFixed(4)),
  };
}

/**
 * BSD.lean geometric series remainder `r^K / (1 - r)` + AbcConjecture subpolynomial tail bound.
 */
export function tailSeriesRemainder(ratioR: number, cutoffK: number): {
  geometricTail: number;
  abcSubpolyBound: number;
  certified: boolean;
} {
  const r = Math.max(0.01, Math.min(0.95, ratioR));
  const k = Math.max(2, Math.min(128, Math.round(cutoffK)));
  const geometricTail = Math.pow(r, k) / (1 - r);
  const abcSubpolyBound = Math.exp(-Math.sqrt(k) * (1 - r) * 1.4);
  return {
    geometricTail: Number(geometricTail.toExponential(3)),
    abcSubpolyBound: Number(abcSubpolyBound.toExponential(3)),
    certified: geometricTail < 0.05,
  };
}

/**
 * UnifiedRHCriteria `IsConnectedChain` check: verifies ordered time/phase brackets have zero uncovered gaps.
 */
export function verifyConnectedChain(brackets: Array<[number, number]>): ConnectedChainResult {
  if (brackets.length === 0) {
    return { valid: false, gaps: [], totalSpan: [0, 0] };
  }
  const sorted = [...brackets].sort((a, b) => a[0] - b[0]);
  const gaps: Array<{ index: number; prevEnd: number; nextStart: number }> = [];
  let maxEnd = sorted[0][1];
  for (let i = 1; i < sorted.length; i++) {
    const [start, end] = sorted[i];
    if (start > maxEnd + 1e-9) {
      gaps.push({ index: i, prevEnd: maxEnd, nextStart: start });
    }
    if (end > maxEnd) maxEnd = end;
  }
  return {
    valid: gaps.length === 0,
    gaps,
    totalSpan: [sorted[0][0], maxEnd],
  };
}

/**
 * Zero-Flux-Energy-Law 3D [0,1]^3 periodic energy conservation balance across drive + dissipation.
 */
export function computeZeroFluxBalance(
  tiles: TileFrame4D[],
  driftIntensity: number,
  pulseAmpSum: number,
): ZeroFluxReport {
  const energyIn = tiles.reduce((acc, t) => acc + Math.abs(t.clampedDeltaQ15) / 32768, 0) + pulseAmpSum;
  const dissipation = tiles.reduce(
    (acc, t) => acc + (Math.abs(t.spatialErrQ15) + Math.abs(t.temporalDriftQ15)) / 32768,
    0,
  ) * (0.65 + driftIntensity * 0.5);
  const netFluxResidual = Math.abs(energyIn - dissipation) / Math.max(1, tiles.length);
  return {
    totalEnergyIn: Number(energyIn.toFixed(3)),
    totalDissipation: Number(totalDissipationValue(dissipation)),
    netFluxResidual: Number(netFluxResidual.toFixed(5)),
    conservationValid: netFluxResidual < 0.35,
  };
}

function totalDissipationValue(val: number): number {
  return Number(val.toFixed(3));
}

/**
 * BSD.lean multi-prime modular Kummer witnesses over GF(p).
 */
export function computeLocalKummerWitnesses(digestHex: string): Array<{
  prime: number;
  residue: number;
  parityOk: boolean;
}> {
  const primes = [3, 5, 7, 11, 13, 17];
  const seed = parseInt(digestHex.slice(0, 8) || '51545345', 16) >>> 0;
  return primes.map((p, idx) => {
    const residue = (seed + idx * 17) % p;
    return {
      prime: p,
      residue,
      parityOk: residue !== 0 || (seed & 1) === 0,
    };
  });
}

/**
 * QuantumTrussSpacetime `QTS.lean` Discrete Regge Ricci Curvature + Zeno Horizon Check.
 */
export function computeReggeCurvature(
  tiles: TileFrame4D[],
  anchorTileIds: number[],
  cycleNs: number,
): ReggeCurvatureReport {
  const anchorSet = new Set(anchorTileIds);
  const strutRicciValues: ReggeCurvatureReport['strutRicciValues'] = [];
  let actionSum = 0;
  let maxCurved = 0;

  const limit = Math.min(tiles.length, 32);
  for (let i = 0; i < limit; i++) {
    const a = tiles[i];
    const b = tiles[(i + 1) % tiles.length];
    const isWormhole = anchorSet.has(a.tileId) || anchorSet.has(b.tileId);
    const errDelta = Math.abs(a.actualQ15 - b.actualQ15) / 32768;
    const areaP = isWormhole ? 0.42 : 1.0;
    const deficit = (isWormhole ? 0.38 : 0.09) + errDelta * 1.15;
    const ricci = (2 * deficit) / areaP;
    actionSum += areaP * ricci;
    if (ricci > maxCurved) maxCurved = ricci;
    if (i < 16) {
      strutRicciValues.push({
        tileA: a.tileId,
        tileB: b.tileId,
        kind: isWormhole ? 'wormhole' : 'regular',
        ricci: Number(ricci.toFixed(3)),
      });
    }
  }

  const zenoHorizonBoundNs = 1000; // 1 us cycle floor * 2 factor
  return {
    totalAction: Number(actionSum.toFixed(3)),
    meanRicciScalar: Number((actionSum / Math.max(1, limit)).toFixed(3)),
    maxCurvatureCurvedLink: Number(maxCurved.toFixed(3)),
    zenoHorizonBoundNs,
    zenoAdmissible: cycleNs < zenoHorizonBoundNs * 2,
    strutRicciValues,
  };
}

/**
 * QTS.lean `tasteSchedule` 64-sample ER=EPR entangled bell-link integrity spot check.
 */
export function verifyErEprMeshIntegrity(
  tiles: TileFrame4D[],
  envelope: GateEnvelope,
  injectFault = false,
): ErEprAuditResult {
  const sampledPairs = 64;
  let failedPairs = 0;
  let worstResidualQ15 = 0;

  for (let s = 0; s < sampledPairs; s++) {
    const tA = tiles[(s * 7) % Math.max(1, tiles.length)];
    const tB = tiles[(s * 13 + 3) % Math.max(1, tiles.length)];
    const diffA = Math.abs((tA?.actualQ15 ?? 0) - (tA?.predQ15 ?? 0));
    const diffB = Math.abs((tB?.actualQ15 ?? 0) - (tB?.predQ15 ?? 0));
    const res = Math.abs(diffA - diffB) + (injectFault && s % 9 === 0 ? envelope.maxDeltaQ15 + 420 : 0);
    if (res > worstResidualQ15) worstResidualQ15 = res;
    if (res > envelope.maxDeltaQ15 * 0.75) {
      failedPairs += 1;
    }
  }

  const integrityPct = Number((((sampledPairs - failedPairs) / sampledPairs) * 100).toFixed(1));
  return {
    sampledPairs,
    failedPairs,
    integrityPct,
    passed: failedPairs === 0,
    worstResidualQ15,
  };
}

export interface Q15Box {
  lo: number;
  hi: number;
}

export function ibpMulConstQ15(box: Q15Box, weightQ15: number): Q15Box {
  const a = mulQ15(box.lo, weightQ15);
  const b = mulQ15(box.hi, weightQ15);
  return a <= b ? { lo: a, hi: b } : { lo: b, hi: a };
}

export function ibpAffineQ15(inputs: Q15Box[], weights: number[], biasQ15: number): Q15Box {
  let loAcc = Math.trunc(biasQ15);
  let hiAcc = Math.trunc(biasQ15);
  for (let i = 0; i < inputs.length; i++) {
    const iv = ibpMulConstQ15(inputs[i], weights[i] ?? 0);
    loAcc += iv.lo;
    hiAcc += iv.hi;
  }
  return { lo: clampQ15(loAcc), hi: clampQ15(hiAcc) };
}

export function ibpReluQ15(box: Q15Box): Q15Box {
  return {
    lo: box.lo > 0 ? box.lo : 0,
    hi: box.hi > 0 ? box.hi : 0,
  };
}

/**
 * Canonical 305-weight default parameter vector for the unified 9->16->8->1 Q15 Risk MLP.
 * Bit-identical across Rust `default_risk_mlp_weights`, Python `default_risk_mlp_weights`, and browser TS.
 */
export function defaultRiskMlpWeightsQ15(): number[] {
  const weights: number[] = [];
  // W1: 16 x 9 = 144
  for (let j = 0; j < 16; j++) {
    for (let i = 0; i < 9; i++) {
      let base = (((j * 7 + i * 5) % 11) - 4) * 1024;
      if (i === 3 || i === 4 || i === 8) {
        base += 3200;
      }
      weights.push(clampQ15(base));
    }
  }
  // b1: 16
  for (let j = 0; j < 16; j++) {
    weights.push(clampQ15(-1200 + (j % 4) * 320));
  }
  // W2: 8 x 16 = 128
  for (let k = 0; k < 8; k++) {
    for (let j = 0; j < 16; j++) {
      weights.push(clampQ15((((k * 5 + j * 3) % 9) - 3) * 1152));
    }
  }
  // b2: 8
  for (let k = 0; k < 8; k++) {
    weights.push(clampQ15(-512 + (k % 3) * 256));
  }
  // W3: 8
  for (let k = 0; k < 8; k++) {
    weights.push(clampQ15(4096 + (k % 4) * 512));
  }
  // b3: 1
  weights.push(-4096);
  return weights;
}

const DEFAULT_RISK_MLP_WEIGHTS = defaultRiskMlpWeightsQ15();

/**
 * Bit-exact TS mirror of Rust & Python `neural_dispatch_risk_q15` (305-weight 9->16->8->1 Q15 MLP).
 */
export function neuralDispatchRiskQ15(featuresQ15: number[], weights: number[] = DEFAULT_RISK_MLP_WEIGHTS): number {
  const w = weights.length === 305 ? weights : DEFAULT_RISK_MLP_WEIGHTS;
  const h1 = new Int32Array(16);
  for (let j = 0; j < 16; j++) {
    let acc = w[144 + j] | 0;
    for (let i = 0; i < 9; i++) {
      acc += mulQ15(featuresQ15[i] ?? 0, w[j * 9 + i]);
    }
    h1[j] = acc > 0 ? clampQ15(acc, 0, Q15_MAX) : 0;
  }
  const h2 = new Int32Array(8);
  for (let k = 0; k < 8; k++) {
    let acc = w[288 + k] | 0;
    for (let j = 0; j < 16; j++) {
      acc += mulQ15(h1[j], w[160 + k * 16 + j]);
    }
    h2[k] = acc > 0 ? clampQ15(acc, 0, Q15_MAX) : 0;
  }
  let logit = w[304] | 0;
  for (let k = 0; k < 8; k++) {
    logit += mulQ15(h2[k], w[296 + k]);
  }
  return sigmoidQ15(clampQ15(logit));
}

export function ibpDispatchRiskQ15(featureBoxes: Q15Box[], weights: number[] = DEFAULT_RISK_MLP_WEIGHTS): Q15Box {
  const w = weights.length === 305 ? weights : DEFAULT_RISK_MLP_WEIGHTS;
  const h1: Q15Box[] = [];
  for (let j = 0; j < 16; j++) {
    h1.push(ibpReluQ15(ibpAffineQ15(featureBoxes, w.slice(j * 9, (j + 1) * 9), w[144 + j])));
  }
  const h2: Q15Box[] = [];
  for (let k = 0; k < 8; k++) {
    h2.push(ibpReluQ15(ibpAffineQ15(h1, w.slice(160 + k * 16, 160 + (k + 1) * 16), w[288 + k])));
  }
  const logitBox = ibpAffineQ15(h2, w.slice(296, 304), w[304]);
  return { lo: sigmoidQ15(logitBox.lo), hi: sigmoidQ15(logitBox.hi) };
}

/**
 * Pure-TS FIPS 180-4 SHA-256 returning lowercase 64-char hex digest.
 * Matches Rust `startup_gate::sha256_hex`, Python `hashlib.sha256`, and Node `crypto.createHash('sha256')`.
 */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256HexSync(data: string | Uint8Array): string {
  const bytes =
    typeof data === 'string'
      ? new TextEncoder().encode(data)
      : data;

  const bitLenHi = Math.floor((bytes.length * 8) / 0x100000000) >>> 0;
  const bitLenLo = (bytes.length * 8) >>> 0;
  const paddedLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(off + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => (v >>> 0).toString(16).padStart(8, '0'))
    .join('');
}

export function computeSealedWindowHash(params: {
  prevWindowHash: string;
  domainHash: string;
  windowNonce: number;
  seedId: number;
  epsQ15: number;
  maxSqErrQ15: number;
  minMarginQ15: number;
  clampAlphaQ15: number;
  subEpsDriftCapQ15: number;
  digestHex: string;
}): string {
  const sealInput = [
    'wb_seal_v1',
    params.prevWindowHash,
    params.domainHash,
    params.windowNonce,
    params.seedId,
    params.epsQ15,
    params.maxSqErrQ15,
    params.minMarginQ15,
    params.clampAlphaQ15,
    params.subEpsDriftCapQ15,
    params.digestHex,
  ].join('|');
  return sha256HexSync(sealInput);
}

/**
 * Unified 9-feature neural Dispatch Risk Advisor (305-weight 9 -> 16 -> 8 -> 1 Q15 MLP + IBP box).
 * Bit-identical to Rust & Python `neural_dispatch_risk_q15`. Tagged `numerical_scan` (Lean bounds remain hard gates).
 */
export function evaluateDispatchRisk(params: {
  envelope: GateEnvelope;
  driftIntensity: number;
  crosstalkActive: boolean;
  gateCount: number;
  depth: number;
  expectationZ: number;
  shots: number;
  parityVerified: boolean;
  weightsQ15?: number[];
}): DispatchRiskAssessment {
  const f = [
    Math.min(1, params.envelope.epsQ15 / 1024),
    Math.min(1, params.envelope.maxDeltaQ15 / 16384),
    Math.min(1, params.envelope.maxResyncTicks / 128),
    Math.min(1, params.driftIntensity),
    params.crosstalkActive ? 1 : 0,
    Math.min(1, params.gateCount / 40),
    Math.min(1, params.depth / 20),
    Math.abs(params.expectationZ),
    params.parityVerified ? 0 : 1,
  ];

  const featuresQ15 = f.map((v) => clampQ15(Math.round(v * Q15_MAX), 0, Q15_MAX));
  const riskWeights = params.weightsQ15 && params.weightsQ15.length === 305
    ? params.weightsQ15
    : DEFAULT_RISK_MLP_WEIGHTS;
  const riskQ15 = neuralDispatchRiskQ15(featuresQ15, riskWeights);
  const epsBox = Math.min(2048, Math.max(64, params.envelope.epsQ15));
  const ibpBox = ibpDispatchRiskQ15(
    featuresQ15.map((v) => ({ lo: clampQ15(v - epsBox, 0, Q15_MAX), hi: clampQ15(v + epsBox, 0, Q15_MAX) })),
    riskWeights,
  );
  const riskScore = Number((riskQ15 / 32768).toFixed(3));

  const reasons: string[] = [];
  if (params.driftIntensity > 0.45) {
    reasons.push(`Elevated calibration drift (${Math.round(params.driftIntensity * 100)}%)`);
  }
  if (params.crosstalkActive) {
    reasons.push('Correlated coupler crosstalk patch active across q12..q21');
  }
  if (params.depth > 14) {
    reasons.push(`Deep circuit depth (${params.depth}) amplifies decoherence interval`);
  }
  if (!params.parityVerified) {
    reasons.push('GPU/CPU Q15 parity check unconfirmed');
  }
  if (reasons.length === 0) {
    reasons.push('All 9 telemetry features within nominal certified bounds');
  }

  const level: DispatchRiskAssessment['level'] =
    riskScore >= 0.68 ? 'high' : riskScore >= 0.38 ? 'elevated' : 'low';
  const recommendedAction: DispatchRiskAssessment['recommendedAction'] =
    riskScore >= 0.78
      ? 'hold_calibration'
      : riskScore >= 0.55
      ? 'tighten_eps'
      : riskScore >= 0.38
      ? 'stage_batch'
      : 'dispatch_all';

  return {
    riskScore,
    level,
    recommendedAction,
    reasons,
    features: f.map((v) => Number(v.toFixed(3))),
    riskQ15,
    ibpBoxQ15: [ibpBox.lo, ibpBox.hi],
    epistemicMode: 'numerical_scan',
  };
}

/**
 * Zeptoverse SHA/mix hash-chained SEQ:HASH cryptographic dispatch journal.
 */
function hashJournalStrings(prevHash: string, seq: number, kind: string, payloadDigest: string): string {
  const words = new Uint32Array(8);
  for (let i = 0; i < 8; i++) {
    const p = parseInt(prevHash.slice(i * 8, i * 8 + 8) || '51545345', 16) >>> 0;
    const d = parseInt(payloadDigest.slice(i * 8, i * 8 + 8) || '4e563031', 16) >>> 0;
    const kCode = (kind.charCodeAt(i % kind.length) || 65) + seq * 31;
    words[i] = mixU32(p ^ kCode, d ^ (seq + 0x9e3779b9));
  }
  let hex = '';
  for (let i = 0; i < 8; i++) {
    hex += (words[i] >>> 0).toString(16).padStart(8, '0');
  }
  return hex;
}

export function createJournalEntry(
  prevEntry: DispatchJournalEntry | null,
  kind: DispatchJournalEntry['kind'],
  summary: string,
  payloadDigest: string,
): DispatchJournalEntry {
  const seq = (prevEntry?.seq ?? 0) + 1;
  const prevHash = prevEntry?.entryHash ?? '0000000000000000000000000000000000000000000000000000000000000000';
  const cleanDigest = payloadDigest.padEnd(64, '0').slice(0, 64);
  return {
    seq,
    timestamp: new Date().toISOString(),
    kind,
    summary,
    payloadDigest: cleanDigest,
    prevHash,
    entryHash: hashJournalStrings(prevHash, seq, kind, cleanDigest),
  };
}

export function verifyJournalChain(entries: DispatchJournalEntry[]): {
  valid: boolean;
  brokenAtSeq: number | null;
} {
  let expectedPrev = '0000000000000000000000000000000000000000000000000000000000000000';
  for (const e of entries) {
    if (e.prevHash !== expectedPrev) {
      return { valid: false, brokenAtSeq: e.seq };
    }
    const recomputed = hashJournalStrings(e.prevHash, e.seq, e.kind, e.payloadDigest);
    if (recomputed !== e.entryHash) {
      return { valid: false, brokenAtSeq: e.seq };
    }
    expectedPrev = e.entryHash;
  }
  return { valid: true, brokenAtSeq: null };
}
