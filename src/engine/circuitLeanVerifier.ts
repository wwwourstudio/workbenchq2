import type {
  CircuitGateOp,
  DialectKind,
  GateEnvelope,
  ModalityKind,
  QuantumSolverResult,
  TranspiledProgram,
} from '../types/workbench';
import type { QirCompileArtifact } from './qirCompiler';

export interface CircuitLeanTestCase {
  id: string;
  name: string;
  category: 'hoare' | 'zeno' | 'topology' | 'mitigation' | 'kernel';
  theoremSymbol: string;
  passed: boolean;
  observed: string;
  bound: string;
  detail: string;
}

export interface CircuitLeanProofReport {
  presetId: string;
  dialect: DialectKind;
  modality: ModalityKind;
  pipelineKey: string;
  status: 'verifying' | 'verified' | 'failed';
  allPassed: boolean;
  passedCount: number;
  totalCount: number;
  tests: CircuitLeanTestCase[];
  theoremName: string;
  leanSource: string;
  witnessSource: string;
  compilerMode: 'lean4_kernel' | 'hybrid_ast_verifier';
  axioms: string[];
  sorryAxCount: number;
  statementSha256: string;
  compileDurationMs: number;
  repairIterations: number;
  diagnostics: string[];
  verifiedAtMs: number;
}

export interface CircuitLeanVerificationInput {
  presetId: string;
  dialect: DialectKind;
  modality: ModalityKind;
  qasmSource: string;
  numQubits: number;
  ops: CircuitGateOp[];
  transpiled: TranspiledProgram;
  qirArtifact: QirCompileArtifact;
  solverResult: QuantumSolverResult;
  envelope: GateEnvelope;
  jitterThresholdRad: number;
}

export interface CircuitLeanVerificationSpec {
  pipelineKey: string;
  theoremName: string;
  leanSource: string;
  witnessSource: string;
  localTests: CircuitLeanTestCase[];
}

function sanitizeIdentifier(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || 'custom_circuit';
}

function getZenoHorizonNs(modality: ModalityKind): number {
  if (modality === 'trapped_ion_32q') return 60_000;
  if (modality === 'neutral_atom_64q') return 25_000;
  return 12_000;
}

function fnv1aHex(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `0x${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export function buildCircuitLeanVerificationSpec(
  input: CircuitLeanVerificationInput,
): CircuitLeanVerificationSpec {
  const {
    presetId,
    dialect,
    modality,
    qasmSource,
    numQubits,
    ops,
    transpiled,
    qirArtifact,
    solverResult,
    envelope,
    jitterThresholdRad,
  } = input;

  const safePreset = sanitizeIdentifier(presetId);
  const theoremName = `circuit_compile_${safePreset}_${dialect}_verified`;
  const pipelineKey = [
    presetId,
    dialect,
    modality,
    fnv1aHex(qasmSource),
    qirArtifact.moduleDigestHex,
    qirArtifact.optimization.estimatedLatencyNs,
    qirArtifact.mitigation.mitigatedFidelityPct,
    envelope.envelopeHash.slice(0, 12),
  ].join(':');

  // Test 1: Quantum Hoare expectation contraction across dialect transpilation
  const hoarePreQ15 = Math.round(transpiled.hoarePreExpectation * 32768);
  const hoarePostQ15 = Math.round(transpiled.hoarePostExpectation * 32768);
  const hoarePassed =
    transpiled.hoareMonotonic &&
    transpiled.hoarePostExpectation <= transpiled.hoarePreExpectation &&
    hoarePostQ15 <= hoarePreQ15;

  // Test 2: QIR latency strictly bounded under modality Zeno coherence ceiling
  const estLatencyNs = Math.max(0, Math.round(qirArtifact.optimization.estimatedLatencyNs));
  const zenoHorizonNs = getZenoHorizonNs(modality);
  const zenoPassed = estLatencyNs > 0 && estLatencyNs < zenoHorizonNs;

  // Test 3: Qubit register bounds, valid 2Q operands, zero parse warnings, & Q15 ⟨Z⟩ saturation
  let maxWireIdx = -1;
  let outOfBoundsWires = 0;
  let selfEntanglingOps = 0;
  for (const op of ops) {
    if (op.qubit > maxWireIdx) maxWireIdx = op.qubit;
    if (op.qubit < 0 || op.qubit >= numQubits) outOfBoundsWires += 1;
    if (op.targetQubit !== undefined) {
      if (op.targetQubit > maxWireIdx) maxWireIdx = op.targetQubit;
      if (op.targetQubit < 0 || op.targetQubit >= numQubits) outOfBoundsWires += 1;
      if (op.targetQubit === op.qubit) selfEntanglingOps += 1;
    }
  }
  const expQ15 = Math.round(solverResult.expectationQ15);
  const maxWirePlus1 = maxWireIdx + 1;
  const parseWarningsCount = solverResult.parseWarnings.length;
  const topologyPassed =
    numQubits >= 1 &&
    numQubits <= 64 &&
    outOfBoundsWires === 0 &&
    selfEntanglingOps === 0 &&
    parseWarningsCount === 0 &&
    expQ15 >= -32768 &&
    expQ15 <= 32767;

  // Test 4: QIR noise-gate jitter floor & mitigation monotonicity
  const rawFidQ15 = Math.round((qirArtifact.mitigation.rawFidelityPct / 100) * 32768);
  const mitigatedFidQ15 = Math.round((qirArtifact.mitigation.mitigatedFidelityPct / 100) * 32768);
  const effectiveMitigatedQ15 = qirArtifact.mitigation.enabled ? mitigatedFidQ15 : rawFidQ15;
  const mitigationPassed =
    jitterThresholdRad >= 0 &&
    jitterThresholdRad <= 0.35 &&
    rawFidQ15 >= 0 &&
    effectiveMitigatedQ15 >= rawFidQ15;

  const localTests: CircuitLeanTestCase[] = [
    {
      id: 'qhoare_monotonicity',
      name: 'Quantum Hoare Contraction',
      category: 'hoare',
      theoremSymbol: `QHoare.${dialect}_post_le_pre`,
      passed: hoarePassed,
      observed: `${transpiled.hoarePostExpectation.toFixed(4)} (${hoarePostQ15} Q15)`,
      bound: `≤ ${transpiled.hoarePreExpectation.toFixed(4)} (${hoarePreQ15} Q15)`,
      detail: `${transpiled.logicalGates} logical → ${transpiled.nativeGates} native gates (-${transpiled.estimatedSwapSavingsPct}% SWAPs)`,
    },
    {
      id: 'qir_zeno_horizon',
      name: 'QIR Zeno Coherence Horizon',
      category: 'zeno',
      theoremSymbol: 'QTS.SpacetimeTruss.zenoTime_sublinear',
      passed: zenoPassed,
      observed: `${estLatencyNs.toLocaleString('en-US')} ns`,
      bound: `< ${zenoHorizonNs.toLocaleString('en-US')} ns`,
      detail: `${qirArtifact.optimization.scheduledLayers} ASAP layers · ${qirArtifact.optimization.rotationsFused} fused · ${qirArtifact.optimization.virtualZCount} virt-Z`,
    },
    {
      id: 'qasm_wire_q15_bounds',
      name: 'Wire Topology & Q15 Saturation',
      category: 'topology',
      theoremSymbol: 'Library.Core.Q15Bounds.clampQ15_bounded',
      passed: topologyPassed,
      observed: `${numQubits}Q · max wire ${Math.max(0, maxWireIdx)} · ⟨Z⟩=${expQ15} Q15`,
      bound: `wires < ${numQubits} · [-32768, 32767]`,
      detail:
        parseWarningsCount > 0
          ? solverResult.parseWarnings[0]
          : `${ops.length} ops checked · 0 OOB wires · 0 self-loops`,
    },
    {
      id: 'qir_noise_mitigation',
      name: 'Noise Gate & DD+ZNE Monotonicity',
      category: 'mitigation',
      theoremSymbol: 'QIR.NoiseGate.mitigated_ge_raw',
      passed: mitigationPassed,
      observed: `${qirArtifact.mitigation.mitigatedFidelityPct.toFixed(2)}% (raw ${qirArtifact.mitigation.rawFidelityPct.toFixed(2)}%)`,
      bound: `≥ ${qirArtifact.mitigation.rawFidelityPct.toFixed(2)}% · θ ≤ 0.35 rad`,
      detail: qirArtifact.mitigation.enabled
        ? `-${qirArtifact.mitigation.jitterGatesFiltered} jitter gates · +${qirArtifact.mitigation.ddPulsesInserted} DD pulses`
        : 'Noise gate bypassed (raw fidelity baseline)',
    },
  ];

  // Encode concrete arithmetic proof obligations into Pure Lean 4 Core
  const minQubitsOk = parseWarningsCount === 0 && selfEntanglingOps === 0 ? 1 : 9999;
  const effectiveMaxWire = outOfBoundsWires === 0 ? maxWirePlus1 : numQubits + outOfBoundsWires;

  const leanSource = `-- Automated Circuit Compilation Proof Target (${dialect.toUpperCase()} / ${modality})
-- QIR Digest: ${qirArtifact.moduleDigestHex} · Envelope: ${envelope.envelopeHash.slice(0, 16)}
import Library.Core.Q15Bounds
open Library.Core.Q15Bounds

theorem ${theoremName} :
    ${hoarePostQ15} ≤ ${hoarePreQ15} ∧
    ${estLatencyNs} < ${zenoHorizonNs} ∧
    ${minQubitsOk} ≤ ${numQubits} ∧ ${numQubits} ≤ 64 ∧
    ${effectiveMaxWire} ≤ ${numQubits} ∧
    ${rawFidQ15} ≤ ${effectiveMitigatedQ15} ∧
    -32768 ≤ ${expQ15} ∧ ${expQ15} ≤ 32767 := by
  omega`;

  const eps = Math.min(32767, Math.max(0, Math.round(envelope.epsQ15)));
  const maxSq = Math.min(32767, Math.max(0, Math.round(envelope.maxSqErrQ15 ?? 2048)));
  const minMargin = Math.min(32767, Math.max(-32768, Math.round(envelope.minMarginQ15 ?? 512)));
  const alpha = Math.min(32767, Math.max(1024, Math.round(envelope.clampAlphaQ15 ?? 16384)));
  const driftCap = Math.min(
    32767,
    Math.max(0, Math.round(envelope.subEpsDriftCapQ15 ?? Math.min(32767, eps * 4))),
  );
  const resync = Math.min(512, Math.max(1, Math.round(envelope.maxResyncTicks)));

  const witnessSource = `theorem witness_${theoremName}_nonvacuous :
    envelopeValid {
      epsQ15 := ${eps},
      maxSqErrQ15 := ${maxSq},
      minMarginQ15 := ${minMargin},
      clampAlphaQ15 := ${alpha},
      subEpsDriftCapQ15 := ${driftCap},
      maxResyncTicks := ${resync}
    } := by
  unfold envelopeValid Q15_MIN Q15_MAX
  omega`;

  return {
    pipelineKey,
    theoremName,
    leanSource,
    witnessSource,
    localTests,
  };
}

interface LeanCompileRepairApiResponse {
  verified: boolean;
  quarantined: boolean;
  compilerMode: 'lean4_kernel' | 'hybrid_ast_verifier';
  theoremName: string;
  axiomTier: 'tier1' | 'rejected';
  axioms: string[];
  statementSha256: string;
  repairedLeanSource: string;
  repairedWitnessSource: string;
  repairIterations: number;
  diagnostics: string[];
  compileDurationMs: number;
}

export async function runAutomatedCircuitLeanVerification(
  input: CircuitLeanVerificationInput,
  signal?: AbortSignal,
  headers: Record<string, string> = { 'Content-Type': 'application/json' },
): Promise<CircuitLeanProofReport> {
  const spec = buildCircuitLeanVerificationSpec(input);
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  let apiRes: LeanCompileRepairApiResponse | null = null;
  let apiError: string | null = null;

  try {
    const res = await fetch('/api/lean-compile-repair', {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        theoremName: spec.theoremName,
        leanSource: spec.leanSource,
        witnessSource: spec.witnessSource,
        domain: 'quantum_circuit_compiler',
        maxIterations: 2,
      }),
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      apiError =
        res.status === 401 || res.status === 403
          ? 'Sign in with a verified email to run the Lean check'
          : errBody.error ?? `Verifier HTTP ${res.status}`;
    } else {
      apiRes = (await res.json()) as LeanCompileRepairApiResponse;
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    apiError = err instanceof Error ? err.message : 'Unable to reach Lean 4 compiler endpoint';
  }

  const elapsedMs = Math.max(
    1,
    Math.round(
      apiRes?.compileDurationMs ??
        ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
    ),
  );

  const kernelPassed = Boolean(apiRes?.verified && apiRes.axiomTier === 'tier1');
  const kernelTest: CircuitLeanTestCase = {
    id: 'lean4_kernel_compile',
    name: 'Lean 4 Theorem & Non-Vacuity Witness',
    category: 'kernel',
    theoremSymbol: apiRes?.theoremName ?? spec.theoremName,
    passed: kernelPassed,
    observed: apiRes
      ? kernelPassed
        ? `${apiRes.compilerMode === 'lean4_kernel' ? 'lake kernel' : 'Pure AST'} · ${apiRes.axioms.join(', ')}`
        : apiRes.diagnostics[0] ?? 'Proof check failed'
      : apiError ?? 'Verifier unreachable',
    bound: 'Tier-1 axioms · 0 sorryAx',
    detail: apiRes
      ? `SHA ${apiRes.statementSha256.slice(0, 12)} · ${elapsedMs} ms · ${apiRes.repairIterations} repair passes`
      : 'Ensure Express dev server is running `/api/lean-compile-repair`',
  };

  const tests = [...spec.localTests, kernelTest];
  const passedCount = tests.filter((t) => t.passed).length;
  const allPassed = passedCount === tests.length;
  const diagnostics = [
    ...(apiRes?.diagnostics ?? []),
    ...(apiError ? [apiError] : []),
    ...spec.localTests.filter((t) => !t.passed).map((t) => `${t.name}: ${t.observed} (expected ${t.bound})`),
  ];

  return {
    presetId: input.presetId,
    dialect: input.dialect,
    modality: input.modality,
    pipelineKey: spec.pipelineKey,
    status: allPassed ? 'verified' : 'failed',
    allPassed,
    passedCount,
    totalCount: tests.length,
    tests,
    theoremName: apiRes?.theoremName ?? spec.theoremName,
    leanSource: apiRes?.repairedLeanSource ?? spec.leanSource,
    witnessSource: apiRes?.repairedWitnessSource ?? spec.witnessSource,
    compilerMode: apiRes?.compilerMode ?? 'hybrid_ast_verifier',
    axioms: apiRes?.axioms ?? [],
    sorryAxCount: apiRes?.verified ? 0 : 1,
    statementSha256: apiRes?.statementSha256 ?? fnv1aHex(spec.leanSource),
    compileDurationMs: elapsedMs,
    repairIterations: apiRes?.repairIterations ?? 0,
    diagnostics,
    verifiedAtMs: Date.now(),
  };
}
