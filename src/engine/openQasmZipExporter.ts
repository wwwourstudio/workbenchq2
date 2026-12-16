import type {
  CircuitGateOp,
  DensityMatrixSummary,
  DialectKind,
  DispatchRiskAssessment,
  GateEnvelope,
  ModalityKind,
  QuantumCircuitPreset,
  QuantumSolverResult,
  TranspiledProgram,
} from '../types/workbench.ts';
import {
  buildCircuitLeanVerificationSpec,
  type CircuitLeanProofReport,
  type CircuitLeanTestCase,
} from './circuitLeanVerifier.ts';
import type { QirCompileArtifact } from './qirCompiler.ts';
import {
  computeTwoQubitDensitySummary,
  exportGateSequenceToOpenQasm3,
  type OpenQasm3ExportOptions,
} from './transpiler.ts';
import { buildZipArchive, type ZipArchiveEntryInput } from './zipArchive.ts';

export interface OpenQasmVerificationExportInput {
  presetId: string;
  circuitName: string;
  category?: QuantumCircuitPreset['category'] | 'Custom';
  qasmSource: string;
  numQubits: number;
  ops: CircuitGateOp[];
  dialect: DialectKind;
  modality: ModalityKind;
  backendId?: string;
  shots: number;
  transpiled: TranspiledProgram;
  qirArtifact: QirCompileArtifact;
  solverResult: QuantumSolverResult;
  envelope: GateEnvelope;
  jitterThresholdRad: number;
  leanProofReport?: CircuitLeanProofReport | null;
  dispatchRisk?: DispatchRiskAssessment;
  densitySummary?: DensityMatrixSummary;
  parityVerified?: boolean;
  exportOptions?: OpenQasm3ExportOptions;
  exportedAtIso?: string;
}

export interface OpenQasmVerificationReportPayload {
  schemaVersion: '1.0';
  exportedAt: string;
  circuit: {
    presetId: string;
    name: string;
    category: string;
    numQubits: number;
    gateCount: number;
    depth: number;
    shots: number;
    qasmFilename: string;
    leanFilename: string;
  };
  compilation: {
    dialect: DialectKind;
    modality: ModalityKind;
    backendId: string;
    logicalGates: number;
    nativeGates: number;
    estimatedSwaps: number;
    estimatedSwapSavingsPct: number;
    hoarePreExpectation: number;
    hoarePostExpectation: number;
    hoareMonotonic: boolean;
    qirModuleDigestHex: string;
    qirBitcodeBytes: number;
    estimatedLatencyNs: number;
    latencyReductionPct: number;
    mitigatedFidelityPct: number;
    rawFidelityPct: number;
    noiseGateEnabled: boolean;
  };
  simulation: {
    expectationZ: number;
    expectationQ15: number;
    parseWarnings: string[];
    topBitstrings: QuantumSolverResult['topBitstrings'];
    twoQubitDensitySummary: {
      purity: number;
      vonNeumannEntropyBits: number;
      concurrence: number;
    };
  };
  formalVerification: {
    status: 'verified' | 'local_invariants_passed' | 'failed';
    leanKernelExecuted: boolean;
    compilerMode: 'lean4_kernel' | 'hybrid_ast_verifier' | 'local_invariant_check';
    pipelineKey: string;
    theoremName: string;
    passedCount: number;
    totalCount: number;
    allChecksPassed: boolean;
    axioms: string[];
    sorryAxCount: number | null;
    statementSha256: string | null;
    compileDurationMs: number | null;
    repairIterations: number | null;
    diagnostics: string[];
    tests: CircuitLeanTestCase[];
  };
  hardwareAndEnvelope: {
    envelopeHash: string;
    epsQ15: number;
    maxDeltaQ15: number;
    maxResyncTicks: number;
    parityVerified: boolean | null;
    dispatchRisk: {
      level: DispatchRiskAssessment['level'];
      riskScore: number;
      recommendedAction: DispatchRiskAssessment['recommendedAction'];
      reasons: string[];
    } | null;
  };
}

export interface BuiltOpenQasmVerificationZip {
  zipBytes: Uint8Array;
  zipFilename: string;
  qasmFilename: string;
  leanFilename: string;
  qasmString: string;
  report: OpenQasmVerificationReportPayload;
  reportMarkdown: string;
  entries: ZipArchiveEntryInput[];
}

export function sanitizeExportFilenameBase(raw: string): string {
  const safe = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return safe || 'workbench_circuit';
}

function buildMarkdownReport(report: OpenQasmVerificationReportPayload): string {
  const statusLabel =
    report.formalVerification.status === 'verified'
      ? 'VERIFIED (Local Invariants + Lean 4 Check)'
      : report.formalVerification.status === 'local_invariants_passed'
      ? 'LOCAL INVARIANTS PASSED (Lean 4 Server Check Not Run)'
      : 'FAILED';

  const lines: string[] = [
    `# OpenQASM 3.0 Circuit & Verification Report`,
    ``,
    `- **Circuit**: ${report.circuit.name} (\`${report.circuit.presetId}\`)`,
    `- **Algorithm Category**: ${report.circuit.category}`,
    `- **Exported At**: ${report.exportedAt}`,
    `- **OpenQASM File**: \`${report.circuit.qasmFilename}\``,
    `- **Lean 4 Proof File**: \`${report.circuit.leanFilename}\``,
    ``,
    `## Verification Summary`,
    ``,
    `- **Status**: ${statusLabel}`,
    `- **Checks Passed**: ${report.formalVerification.passedCount}/${report.formalVerification.totalCount}`,
    `- **Theorem**: \`${report.formalVerification.theoremName}\``,
    `- **Pipeline Key**: \`${report.formalVerification.pipelineKey}\``,
    report.formalVerification.statementSha256
      ? `- **Lean Statement SHA-256**: \`${report.formalVerification.statementSha256}\``
      : `- **Lean Server Check**: Run "Verify" in Compiler & QIR Studio for kernel SHA-256 attestation.`,
    ``,
    `| Check | Category | Result | Observed | Bound | Detail |`,
    `| --- | --- | --- | --- | --- | --- |`,
    ...report.formalVerification.tests.map(
      (t) =>
        `| ${t.name} | ${t.category} | ${t.passed ? 'PASS' : 'FAIL'} | ${t.observed} | ${t.bound} | ${t.detail} |`,
    ),
    ``,
    `## Compilation & Hardware Telemetry`,
    ``,
    `- **Dialect**: \`${report.compilation.dialect}\` -> **Target**: \`${report.compilation.modality}\` (${report.compilation.backendId})`,
    `- **Gates**: ${report.compilation.logicalGates} logical -> ${report.compilation.nativeGates} native (${report.compilation.estimatedSwaps} SWAPs, -${report.compilation.estimatedSwapSavingsPct}% SWAP savings)`,
    `- **Quantum Hoare Monotonicity**: ${report.compilation.hoarePostExpectation} <= ${report.compilation.hoarePreExpectation} (${report.compilation.hoareMonotonic ? 'PASS' : 'FAIL'})`,
    `- **QIR Latency & Mitigation**: ${report.compilation.estimatedLatencyNs} ns (-${report.compilation.latencyReductionPct}%) · Fidelity ${report.compilation.mitigatedFidelityPct}% (raw ${report.compilation.rawFidelityPct}%)`,
    `- **QIR Bitcode**: \`${report.compilation.qirModuleDigestHex}\` (${report.compilation.qirBitcodeBytes} bytes)`,
    ``,
    `## Statevector Simulation Readout (${report.circuit.shots} shots)`,
    ``,
    `- **Expectation ⟨Z⟩**: ${report.simulation.expectationZ.toFixed(4)} (${report.simulation.expectationQ15} Q15)`,
    `- **2Q Subsystem Purity / Entropy / Concurrence**: ${report.simulation.twoQubitDensitySummary.purity} / ${report.simulation.twoQubitDensitySummary.vonNeumannEntropyBits} bits / ${report.simulation.twoQubitDensitySummary.concurrence}`,
    ``,
    `Top measured basis states:`,
    ...report.simulation.topBitstrings
      .slice(0, 6)
      .map(
        (b) =>
          `- \`|${b.bitstring}⟩\`: ${(b.probability * 100).toFixed(2)}% (${b.shotCount} shots)`,
      ),
    ``,
    `## Gate Envelope`,
    ``,
    `- **Envelope Hash**: \`${report.hardwareAndEnvelope.envelopeHash}\``,
    `- **Parameters**: epsQ15=${report.hardwareAndEnvelope.epsQ15}, maxDeltaQ15=${report.hardwareAndEnvelope.maxDeltaQ15}, maxResyncTicks=${report.hardwareAndEnvelope.maxResyncTicks}`,
  ];

  if (report.hardwareAndEnvelope.dispatchRisk) {
    lines.push(
      `- **Dispatch Risk**: ${report.hardwareAndEnvelope.dispatchRisk.level} (${(report.hardwareAndEnvelope.dispatchRisk.riskScore * 100).toFixed(0)}%, action: \`${report.hardwareAndEnvelope.dispatchRisk.recommendedAction}\`)`,
    );
  }

  if (report.formalVerification.diagnostics.length > 0) {
    lines.push('', '## Diagnostics', '');
    for (const d of report.formalVerification.diagnostics) {
      lines.push(`- ${d}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

export function buildOpenQasmVerificationZip(
  input: OpenQasmVerificationExportInput,
): BuiltOpenQasmVerificationZip {
  const safeBase = sanitizeExportFilenameBase(input.presetId || input.circuitName);
  const qasmFilename = `${safeBase}.qasm`;
  const leanFilename = `${safeBase}_proof.lean`;
  const zipFilename = `${safeBase}_openqasm3_verified.zip`;
  const exportedAt = input.exportedAtIso ?? new Date().toISOString();

  const qasmString = `${exportGateSequenceToOpenQasm3(input.numQubits, input.ops, {
    circuitName: input.circuitName,
    includeStdGates: true,
    includeMeasurements: true,
    symbolicPiAngles: true,
    includeMetadataHeader: true,
    ...(input.exportOptions ?? {}),
  })}\n`;

  const spec = buildCircuitLeanVerificationSpec({
    presetId: input.presetId,
    dialect: input.dialect,
    modality: input.modality,
    qasmSource: input.qasmSource,
    numQubits: input.numQubits,
    ops: input.ops,
    transpiled: input.transpiled,
    qirArtifact: input.qirArtifact,
    solverResult: input.solverResult,
    envelope: input.envelope,
    jitterThresholdRad: input.jitterThresholdRad,
  });

  const matchingKernelReport =
    input.leanProofReport && input.leanProofReport.pipelineKey === spec.pipelineKey
      ? input.leanProofReport
      : null;

  const tests = matchingKernelReport ? matchingKernelReport.tests : spec.localTests;
  const passedCount = tests.filter((t) => t.passed).length;
  const allPassed = passedCount === tests.length;
  const status: OpenQasmVerificationReportPayload['formalVerification']['status'] =
    matchingKernelReport
      ? matchingKernelReport.allPassed
        ? 'verified'
        : 'failed'
      : allPassed
      ? 'local_invariants_passed'
      : 'failed';

  const density = input.densitySummary ?? computeTwoQubitDensitySummary(input.qasmSource);
  const localFailures = spec.localTests
    .filter((t) => !t.passed)
    .map((t) => `${t.name}: ${t.observed} (expected ${t.bound})`);

  const report: OpenQasmVerificationReportPayload = {
    schemaVersion: '1.0',
    exportedAt,
    circuit: {
      presetId: input.presetId,
      name: input.circuitName,
      category: input.category ?? 'Custom',
      numQubits: input.numQubits,
      gateCount: input.ops.length,
      depth: input.solverResult.depth,
      shots: input.shots,
      qasmFilename,
      leanFilename,
    },
    compilation: {
      dialect: input.dialect,
      modality: input.modality,
      backendId: input.backendId ?? 'local_simulator',
      logicalGates: input.transpiled.logicalGates,
      nativeGates: input.transpiled.nativeGates,
      estimatedSwaps: input.transpiled.estimatedSwaps,
      estimatedSwapSavingsPct: input.transpiled.estimatedSwapSavingsPct,
      hoarePreExpectation: input.transpiled.hoarePreExpectation,
      hoarePostExpectation: input.transpiled.hoarePostExpectation,
      hoareMonotonic: input.transpiled.hoareMonotonic,
      qirModuleDigestHex: input.qirArtifact.moduleDigestHex,
      qirBitcodeBytes: input.qirArtifact.byteLength,
      estimatedLatencyNs: input.qirArtifact.optimization.estimatedLatencyNs,
      latencyReductionPct: input.qirArtifact.optimization.latencyReductionPct,
      mitigatedFidelityPct: input.qirArtifact.mitigation.mitigatedFidelityPct,
      rawFidelityPct: input.qirArtifact.mitigation.rawFidelityPct,
      noiseGateEnabled: input.qirArtifact.mitigation.enabled,
    },
    simulation: {
      expectationZ: input.solverResult.expectationZ,
      expectationQ15: input.solverResult.expectationQ15,
      parseWarnings: input.solverResult.parseWarnings,
      topBitstrings: input.solverResult.topBitstrings,
      twoQubitDensitySummary: {
        purity: density.purity,
        vonNeumannEntropyBits: density.vonNeumannEntropyBits,
        concurrence: density.concurrence,
      },
    },
    formalVerification: {
      status,
      leanKernelExecuted: Boolean(matchingKernelReport),
      compilerMode: matchingKernelReport ? matchingKernelReport.compilerMode : 'local_invariant_check',
      pipelineKey: spec.pipelineKey,
      theoremName: matchingKernelReport?.theoremName ?? spec.theoremName,
      passedCount,
      totalCount: tests.length,
      allChecksPassed: allPassed,
      axioms: matchingKernelReport?.axioms ?? [],
      sorryAxCount: matchingKernelReport ? matchingKernelReport.sorryAxCount : null,
      statementSha256: matchingKernelReport?.statementSha256 ?? null,
      compileDurationMs: matchingKernelReport?.compileDurationMs ?? null,
      repairIterations: matchingKernelReport?.repairIterations ?? null,
      diagnostics: matchingKernelReport ? matchingKernelReport.diagnostics : localFailures,
      tests,
    },
    hardwareAndEnvelope: {
      envelopeHash: input.envelope.envelopeHash,
      epsQ15: input.envelope.epsQ15,
      maxDeltaQ15: input.envelope.maxDeltaQ15,
      maxResyncTicks: input.envelope.maxResyncTicks,
      parityVerified: input.parityVerified ?? null,
      dispatchRisk: input.dispatchRisk
        ? {
            level: input.dispatchRisk.level,
            riskScore: input.dispatchRisk.riskScore,
            recommendedAction: input.dispatchRisk.recommendedAction,
            reasons: input.dispatchRisk.reasons,
          }
        : null,
    },
  };

  const reportMarkdown = buildMarkdownReport(report);
  const leanText = `${matchingKernelReport?.leanSource ?? spec.leanSource}\n\n${matchingKernelReport?.witnessSource ?? spec.witnessSource}\n\n#print axioms ${report.formalVerification.theoremName}\n`;
  const modifiedAt = new Date(exportedAt);

  const entries: ZipArchiveEntryInput[] = [
    { name: qasmFilename, content: qasmString, modifiedAt },
    { name: 'verification-report.json', content: `${JSON.stringify(report, null, 2)}\n`, modifiedAt },
    { name: 'VERIFICATION_REPORT.md', content: reportMarkdown, modifiedAt },
    { name: leanFilename, content: leanText, modifiedAt },
  ];

  const zipBytes = buildZipArchive(entries);
  return {
    zipBytes,
    zipFilename,
    qasmFilename,
    leanFilename,
    qasmString,
    report,
    reportMarkdown,
    entries,
  };
}

export function triggerOpenQasmVerificationZipDownload(
  input: OpenQasmVerificationExportInput,
): BuiltOpenQasmVerificationZip {
  const built = buildOpenQasmVerificationZip(input);
  const blobCopy = new Uint8Array(built.zipBytes);
  const blob = new Blob([blobCopy], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = built.zipFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return built;
}
