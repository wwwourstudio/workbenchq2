import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCircuitLeanVerificationSpec,
  type CircuitLeanProofReport,
} from '../src/engine/circuitLeanVerifier.ts';
import {
  buildOpenQasmVerificationZip,
  type OpenQasmVerificationReportPayload,
} from '../src/engine/openQasmZipExporter.ts';
import { compileOpenQasmToQirArtifacts } from '../src/engine/qirCompiler.ts';
import {
  filterAndSortQuantumPresets,
  PRESET_CATEGORY_FILTERS,
  QUANTUM_CIRCUIT_PRESETS,
  runQuantumCircuitSolver,
} from '../src/engine/quantumSolver.ts';
import { parseQasmToGrid, transpileCircuitDialect } from '../src/engine/transpiler.ts';
import { buildZipArchive, computeCrc32 } from '../src/engine/zipArchive.ts';
import type { GateEnvelope } from '../src/types/workbench.ts';

function parseStoredZipEntries(zipBytes: Uint8Array): Map<string, { crc32: number; text: string }> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map<string, { crc32: number; text: string }>();

  // Verify End of Central Directory signature at tail (22 bytes, no comment)
  const eocdOffset = zipBytes.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50, 'EOCD signature mismatch');
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    assert.equal(view.getUint32(cursor, true), 0x02014b50, 'Central Directory signature mismatch');
    const crc32 = view.getUint32(cursor + 16, true);
    const compSize = view.getUint32(cursor + 20, true);
    const uncompSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(zipBytes.subarray(cursor + 46, cursor + 46 + nameLen));

    assert.equal(view.getUint32(localOffset, true), 0x04034b50, 'Local header signature mismatch');
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    assert.equal(compSize, uncompSize);
    const payload = zipBytes.subarray(dataStart, dataStart + uncompSize);
    assert.equal(computeCrc32(payload), crc32, `CRC-32 mismatch for ${name}`);

    entries.set(name, { crc32, text: decoder.decode(payload) });
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

test('buildZipArchive produces valid PKZIP headers and CRC-32 checksums', () => {
  const bytes = buildZipArchive([
    { name: 'hello.txt', content: 'OPENQASM 3.0;\nqubit[2] q;' },
    { name: '/nested/../sub/check.json', content: '{"ok":true,"psi":"|Φ+⟩"}' },
  ]);

  const parsed = parseStoredZipEntries(bytes);
  assert.equal(parsed.size, 2);
  assert.equal(parsed.get('hello.txt')?.text, 'OPENQASM 3.0;\nqubit[2] q;');
  assert.equal(parsed.get('nested/sub/check.json')?.text, '{"ok":true,"psi":"|Φ+⟩"}');
});

test('buildOpenQasmVerificationZip packages OpenQASM 3.0, JSON report, Markdown, and Lean proof', () => {
  const preset = QUANTUM_CIRCUIT_PRESETS[0];
  const grid = parseQasmToGrid(preset.qasm);
  const transpiled = transpileCircuitDialect(preset.qasm, 'openqasm3', 'superconducting_50q');
  const qirArtifact = compileOpenQasmToQirArtifacts(preset.qasm, preset.id, 'superconducting_50q');
  const solverResult = runQuantumCircuitSolver(preset.id, preset.qasm, 1024, 64);
  const envelope: GateEnvelope = {
    epsQ15: 512,
    maxDeltaQ15: 2048,
    maxResyncTicks: 16,
    maxActiveExactSlots: 8,
    batchWindowTicks: 8,
    envelopeHash: '0123456789abcdef0123456789abcdef',
  };

  const built = buildOpenQasmVerificationZip({
    presetId: preset.id,
    circuitName: preset.name,
    category: preset.category,
    qasmSource: preset.qasm,
    numQubits: grid.numQubits,
    ops: grid.ops,
    dialect: 'openqasm3',
    modality: 'superconducting_50q',
    backendId: 'ibm_marrakesh_156q',
    shots: 1024,
    transpiled,
    qirArtifact,
    solverResult,
    envelope,
    jitterThresholdRad: 0.06,
    exportedAtIso: '2026-12-15T18:00:00.000Z',
  });

  const entries = parseStoredZipEntries(built.zipBytes);
  assert.ok(entries.has(`${preset.id}.qasm`));
  assert.ok(entries.has('verification-report.json'));
  assert.ok(entries.has('VERIFICATION_REPORT.md'));
  assert.ok(entries.has(`${preset.id}_proof.lean`));

  const qasmText = entries.get(`${preset.id}.qasm`)!.text;
  assert.match(qasmText, /OPENQASM 3\.0;/);
  assert.match(qasmText, /include "stdgates\.inc";/);
  assert.match(qasmText, /c = measure q;/);

  const report = JSON.parse(
    entries.get('verification-report.json')!.text,
  ) as OpenQasmVerificationReportPayload;
  assert.equal(report.circuit.presetId, preset.id);
  assert.equal(report.circuit.category, 'QAOA');
  assert.equal(report.formalVerification.status, 'local_invariants_passed');
  assert.equal(report.formalVerification.passedCount, 4);
  assert.equal(report.formalVerification.totalCount, 4);

  const spec = buildCircuitLeanVerificationSpec({
    presetId: preset.id,
    dialect: 'openqasm3',
    modality: 'superconducting_50q',
    qasmSource: preset.qasm,
    numQubits: grid.numQubits,
    ops: grid.ops,
    transpiled,
    qirArtifact,
    solverResult,
    envelope,
    jitterThresholdRad: 0.06,
  });

  const leanReport: CircuitLeanProofReport = {
    presetId: preset.id,
    dialect: 'openqasm3',
    modality: 'superconducting_50q',
    pipelineKey: spec.pipelineKey,
    status: 'verified',
    allPassed: true,
    passedCount: 5,
    totalCount: 5,
    tests: [
      ...spec.localTests,
      {
        id: 'lean4_kernel_compile',
        name: 'Lean 4 Theorem & Non-Vacuity Witness',
        category: 'kernel',
        theoremSymbol: spec.theoremName,
        passed: true,
        observed: 'lake kernel · propext',
        bound: 'Tier-1 axioms · 0 sorryAx',
        detail: 'SHA abc123 · 18 ms · 0 repair passes',
      },
    ],
    theoremName: spec.theoremName,
    leanSource: spec.leanSource,
    witnessSource: spec.witnessSource,
    compilerMode: 'lean4_kernel',
    axioms: ['propext'],
    sorryAxCount: 0,
    statementSha256: 'abc123def456',
    compileDurationMs: 18,
    repairIterations: 0,
    diagnostics: [],
    verifiedAtMs: 1700000000000,
  };

  const verifiedZip = buildOpenQasmVerificationZip({
    presetId: preset.id,
    circuitName: preset.name,
    category: preset.category,
    qasmSource: preset.qasm,
    numQubits: grid.numQubits,
    ops: grid.ops,
    dialect: 'openqasm3',
    modality: 'superconducting_50q',
    backendId: 'ibm_marrakesh_156q',
    shots: 1024,
    transpiled,
    qirArtifact,
    solverResult,
    envelope,
    jitterThresholdRad: 0.06,
    leanProofReport: leanReport,
  });
  const verifiedEntries = parseStoredZipEntries(verifiedZip.zipBytes);
  const verifiedPayload = JSON.parse(
    verifiedEntries.get('verification-report.json')!.text,
  ) as OpenQasmVerificationReportPayload;
  assert.equal(verifiedPayload.formalVerification.status, 'verified');
  assert.equal(verifiedPayload.formalVerification.leanKernelExecuted, true);
  assert.equal(verifiedPayload.formalVerification.passedCount, 5);
  assert.equal(verifiedPayload.formalVerification.statementSha256, 'abc123def456');
});

test('all presets simulate cleanly and category filters sort circuits by algorithm type', () => {
  for (const preset of QUANTUM_CIRCUIT_PRESETS) {
    const solver = runQuantumCircuitSolver(preset.id, preset.qasm, 512, 64);
    const grid = parseQasmToGrid(preset.qasm);
    assert.equal(solver.parseWarnings.length, 0, `${preset.id} had parse warnings`);
    assert.equal(solver.numQubits, preset.numQubits, `${preset.id} qubit mismatch`);
    assert.equal(grid.ops.length, preset.gateCount, `${preset.id} gate count mismatch`);
  }

  for (const cat of PRESET_CATEGORY_FILTERS) {
    const filtered = filterAndSortQuantumPresets(QUANTUM_CIRCUIT_PRESETS, {
      categoryFilter: cat.id,
    });
    if (cat.id === 'all') {
      assert.equal(filtered.length, QUANTUM_CIRCUIT_PRESETS.length);
    } else {
      assert.ok(filtered.length >= 2, `Category ${cat.id} should have at least 2 presets`);
      assert.ok(filtered.every((p) => p.category === cat.id));
    }
  }

  const vqeAsc = filterAndSortQuantumPresets(QUANTUM_CIRCUIT_PRESETS, {
    categoryFilter: 'VQE',
    sortBy: 'gates_asc',
  });
  assert.equal(vqeAsc[0].id, 'vqe_h2_4q');
  assert.equal(vqeAsc[1].id, 'vqe_lih_6q');
});
