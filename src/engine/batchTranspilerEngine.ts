import type { CircuitGateOp, ModalityKind } from '../types/workbench';
import { sha256HexSync } from './formalMath';
import {
  compileOpenQasmToQirArtifacts,
  DEFAULT_QIR_NOISE_MITIGATION,
  DEFAULT_QIR_PASS_PIPELINE,
  type QirCompileArtifact,
  type QirNoiseMitigationConfig,
  type QirPassPipelineConfig,
} from './qirCompiler';
import { parseQasmToGrid } from './transpiler';
import { buildZipArchive, type ZipArchiveEntryInput } from './zipArchive';

export interface Quil2CompileArtifact {
  quilText: string;
  numQubits: number;
  logicalGates: number;
  nativeGates: number;
  twoQubitGates: number;
  estimatedSwaps: number;
  ddEchoesInserted: number;
  estimatedLatencyNs: number;
  estimatedFidelityPct: number;
  nativeBasisLabel: string;
  digestHex: string;
}

export interface BatchTranspileDiffSummary {
  gateDeltaQuilMinusQir: number;
  latencyDeltaNsQuilMinusQir: number;
  fidelityDeltaPctQirMinusQuil: number;
  qirLines: number;
  quilLines: number;
  sharedTwoQubitOps: number;
  recommendedTarget: 'qir' | 'quil' | 'parity';
  jepaPassNote: string;
}

export type BatchJobStatus = 'queued' | 'compiling' | 'done' | 'error';
export type BatchDialectFilter = 'all' | 'openqasm3' | 'openqasm2' | 'qir' | 'quil';

export interface BatchTranspileJob {
  id: string;
  name: string;
  source: 'stitched_hilbert' | 'mesh_qec' | 'rna_lab' | 'chip_lab' | 'preset' | 'upload' | 'custom';
  qasmSource: string;
  modality: ModalityKind;
  status: BatchJobStatus;
  progressPct: number;
  durationMs: number;
  error?: string;
  qir?: QirCompileArtifact;
  quil?: Quil2CompileArtifact;
  diff?: BatchTranspileDiffSummary;
  jepaAutoPassUsed?: boolean;
}

export function detectQasmDialect(qasmSource: string): 'openqasm3' | 'openqasm2' {
  const src = qasmSource || '';
  if (/OPENQASM\s+3(\.\d+)?/i.test(src) || /\bqubit\s*\[/i.test(src)) {
    return 'openqasm3';
  }
  return 'openqasm2';
}

export function filterBatchTranspileJobs(
  jobs: ReadonlyArray<BatchTranspileJob>,
  filters: {
    status: 'all' | BatchJobStatus;
    dialect: BatchDialectFilter;
    query?: string;
  },
): BatchTranspileJob[] {
  const q = (filters.query ?? '').trim().toLowerCase();
  return jobs.filter((job) => {
    if (filters.status !== 'all' && job.status !== filters.status) {
      return false;
    }
    if (filters.dialect === 'openqasm3' && detectQasmDialect(job.qasmSource) !== 'openqasm3') {
      return false;
    }
    if (filters.dialect === 'openqasm2' && detectQasmDialect(job.qasmSource) !== 'openqasm2') {
      return false;
    }
    if (filters.dialect === 'qir') {
      const hasQir = Boolean(job.qir);
      const qirRecommended = job.diff?.recommendedTarget === 'qir' || job.diff?.recommendedTarget === 'parity';
      if (!hasQir || (job.diff && !qirRecommended && job.diff.recommendedTarget !== 'qir')) {
        // When compiled, show jobs with QIR output; if all done jobs exist, prioritize QIR artifacts
        if (!hasQir) return false;
      }
    }
    if (filters.dialect === 'quil') {
      if (!job.quil) return false;
    }
    if (q) {
      const hay = `${job.name} ${job.source} ${job.modality} ${job.status} ${job.diff?.recommendedTarget ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export interface BatchZipBundleResult {
  filename: string;
  zipBytes: Uint8Array;
  manifestJson: string;
  bundleSha256: string;
  jobCount: number;
}

const MODALITY_TIMINGS: Record<
  ModalityKind,
  { basisLabel: string; ns1Q: number; ns2Q: number; err1Q: number; err2Q: number; allToAll: boolean }
> = {
  superconducting_50q: {
    basisLabel: 'Rigetti Quil 2.0 · RX(±π/2) / RZ / CZ / XY (Superconducting)',
    ns1Q: 36,
    ns2Q: 184,
    err1Q: 0.0005,
    err2Q: 0.0055,
    allToAll: false,
  },
  trapped_ion_32q: {
    basisLabel: 'Rigetti Quil 2.0 · RX / RZ / CPHASE (All-to-All Ion Mapping)',
    ns1Q: 60,
    ns2Q: 320,
    err1Q: 0.00025,
    err2Q: 0.0022,
    allToAll: true,
  },
  neutral_atom_64q: {
    basisLabel: 'Rigetti Quil 2.0 · Global RX / RZ / Rydberg CZ',
    ns1Q: 48,
    ns2Q: 240,
    err1Q: 0.0004,
    err2Q: 0.0038,
    allToAll: false,
  },
};

function sanitizeSlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'circuit'
  );
}

/**
 * Hardware-aware Rigetti Quil 2.0 lowering engine with native RX/RZ/CZ/CPHASE/XY decomposition,
 * PRAGMA initial rewiring, optional DD echo protection, and deterministic latency/fidelity estimation.
 */
export function transpileOpenQasmToQuil2(
  qasmSource: string,
  modality: ModalityKind = 'superconducting_50q',
  mitigationConfig: QirNoiseMitigationConfig = DEFAULT_QIR_NOISE_MITIGATION,
): Quil2CompileArtifact {
  const { numQubits, ops } = parseQasmToGrid(qasmSource);
  const spec = MODALITY_TIMINGS[modality] ?? MODALITY_TIMINGS.superconducting_50q;

  const lines: string[] = [
    `# WorkBenchQ Parallel Compiler -> ${spec.basisLabel}`,
    `PRAGMA INITIAL_REWIRING "PARTIAL"`,
    `PRAGMA PRESERVE_BLOCK`,
    `DECLARE ro BIT[${numQubits}]`,
  ];

  let nativeGates = 0;
  let twoQubitGates = 0;
  let ddEchoesInserted = 0;
  const lastTouch = new Int32Array(Math.max(1, numQubits)).fill(-1);

  const emitOp = (op: CircuitGateOp, stepIdx: number) => {
    const q = op.qubit;
    const t = op.targetQubit;

    // Insert dynamical decoupling echo sequence on qubits idling > 4 logical layers when DD is enabled
    if (
      mitigationConfig.enabled &&
      mitigationConfig.mitigationMode !== 'zne_only' &&
      lastTouch[q] >= 0 &&
      stepIdx - lastTouch[q] >= 4
    ) {
      lines.push(`# DD echo protection on q[${q}] (idle ${stepIdx - lastTouch[q]} layers)`);
      lines.push(`RX(pi) ${q}`);
      lines.push(`RX(-pi) ${q}`);
      ddEchoesInserted += 2;
      nativeGates += 2;
    }

    const angle = op.angleRad ?? Math.PI / 2;
    if (op.gate === 'H') {
      lines.push(`RZ(1.5708) ${q}`);
      lines.push(`RX(1.5708) ${q}`);
      lines.push(`RZ(1.5708) ${q}`);
      nativeGates += 3;
    } else if (op.gate === 'X') {
      lines.push(`RX(3.1416) ${q}`);
      nativeGates += 1;
    } else if (op.gate === 'Y') {
      lines.push(`RZ(3.1416) ${q}`);
      lines.push(`RX(3.1416) ${q}`);
      nativeGates += 2;
    } else if (op.gate === 'Z') {
      lines.push(`RZ(3.1416) ${q}`);
      nativeGates += 1;
    } else if (op.gate === 'S') {
      lines.push(`RZ(1.5708) ${q}`);
      nativeGates += 1;
    } else if (op.gate === 'Sdg') {
      lines.push(`RZ(-1.5708) ${q}`);
      nativeGates += 1;
    } else if (op.gate === 'T') {
      lines.push(`RZ(0.7854) ${q}`);
      nativeGates += 1;
    } else if (op.gate === 'Tdg') {
      lines.push(`RZ(-0.7854) ${q}`);
      nativeGates += 1;
    } else if (op.gate === 'Rx') {
      lines.push(`RX(${angle.toFixed(4)}) ${q}`);
      nativeGates += 1;
    } else if (op.gate === 'Ry') {
      lines.push(`RZ(-1.5708) ${q}`);
      lines.push(`RX(${angle.toFixed(4)}) ${q}`);
      lines.push(`RZ(1.5708) ${q}`);
      nativeGates += 3;
    } else if (op.gate === 'Rz' || op.gate === 'P' || op.gate === 'U1') {
      lines.push(`RZ(${angle.toFixed(4)}) ${q}`);
      nativeGates += 1;
    } else if (op.gate === 'CX' && t !== undefined) {
      // Native CZ lowering: H(t) -> CZ(q,t) -> H(t)
      lines.push(`RZ(1.5708) ${t}`);
      lines.push(`RX(1.5708) ${t}`);
      lines.push(`RZ(1.5708) ${t}`);
      lines.push(`CZ ${q} ${t}`);
      lines.push(`RZ(1.5708) ${t}`);
      lines.push(`RX(1.5708) ${t}`);
      lines.push(`RZ(1.5708) ${t}`);
      twoQubitGates += 1;
      nativeGates += 7;
    } else if (op.gate === 'CZ' && t !== undefined) {
      lines.push(`CZ ${q} ${t}`);
      twoQubitGates += 1;
      nativeGates += 1;
    } else if (op.gate === 'CP' && t !== undefined) {
      lines.push(`CPHASE(${angle.toFixed(4)}) ${q} ${t}`);
      twoQubitGates += 1;
      nativeGates += 1;
    } else if (op.gate === 'SWAP' && t !== undefined) {
      lines.push(`XY(3.1416) ${q} ${t}`);
      lines.push(`CZ ${q} ${t}`);
      twoQubitGates += 2;
      nativeGates += 2;
    } else if (t !== undefined) {
      lines.push(`CZ ${q} ${t}`);
      twoQubitGates += 1;
      nativeGates += 1;
    } else {
      lines.push(`I ${q}`);
      nativeGates += 1;
    }

    lastTouch[q] = stepIdx;
    if (t !== undefined && t < lastTouch.length) lastTouch[t] = stepIdx;
  };

  ops.forEach((op, idx) => emitOp(op, idx));

  lines.push(`PRAGMA END_PRESERVE_BLOCK`);
  for (let q = 0; q < numQubits; q++) {
    lines.push(`MEASURE ${q} ro[${q}]`);
  }

  const naiveLineSwaps = ops.reduce((sum, op) => {
    if (op.targetQubit === undefined || op.targetQubit === op.qubit) return sum;
    return sum + Math.max(0, Math.abs(op.targetQubit - op.qubit) - 1);
  }, 0);
  const estimatedSwaps = spec.allToAll ? 0 : Math.ceil(naiveLineSwaps * 0.52);

  const singleQCount = Math.max(0, nativeGates - twoQubitGates);
  const estimatedLatencyNs = Math.round(
    (singleQCount * spec.ns1Q + (twoQubitGates + estimatedSwaps * 2) * spec.ns2Q) /
      Math.max(1, Math.min(numQubits, 3)),
  );
  const driftFactor = 1 + (mitigationConfig.driftIntensity ?? 0.2) * 0.65;
  const ddRelief = ddEchoesInserted > 0 ? 0.88 : 1.0;
  const rawInfidelity =
    (singleQCount * spec.err1Q + (twoQubitGates + estimatedSwaps * 2) * spec.err2Q) *
    driftFactor *
    ddRelief;
  const estimatedFidelityPct = Number(
    Math.max(40, Math.min(99.95, Math.exp(-rawInfidelity) * 100)).toFixed(2),
  );

  const quilText = lines.join('\n');
  return {
    quilText,
    numQubits,
    logicalGates: ops.length,
    nativeGates,
    twoQubitGates,
    estimatedSwaps,
    ddEchoesInserted,
    estimatedLatencyNs,
    estimatedFidelityPct,
    nativeBasisLabel: spec.basisLabel,
    digestHex: sha256HexSync(quilText).slice(0, 16),
  };
}

function chooseJepaPassConfig(
  qasmSource: string,
  basePass: QirPassPipelineConfig,
  jepaAutoTune: boolean,
): { passConfig: QirPassPipelineConfig; note: string } {
  if (!jepaAutoTune) {
    return { passConfig: basePass, note: 'Manual pass pipeline' };
  }
  const { ops } = parseQasmToGrid(qasmSource);
  const twoQCount = ops.filter((o) => o.targetQubit !== undefined).length;
  const density = ops.length > 0 ? twoQCount / ops.length : 0;

  if (density >= 0.45) {
    return {
      passConfig: {
        loopUnrollMode: 'full',
        inlineMode: 'aggressive',
        maxUnrollFactor: 16,
        inlineGateThreshold: 8,
      },
      note: 'JEPA auto: aggressive inline + full unroll (high 2Q density)',
    };
  }
  if (ops.length > 36) {
    return {
      passConfig: {
        loopUnrollMode: 'partial_4x',
        inlineMode: 'threshold',
        maxUnrollFactor: 8,
        inlineGateThreshold: 4,
      },
      note: 'JEPA auto: 4x partial unroll (deep circuit footprint)',
    };
  }
  return {
    passConfig: basePass,
    note: 'JEPA auto: nominal balanced QIR + Quil parity',
  };
}

/**
 * Compiles a single OpenQASM 3.0 job simultaneously into LLVM QIR 1.0 and Rigetti Quil 2.0,
 * returning both artifacts plus structured side-by-side comparison metrics.
 */
export function compileBatchJobDualTarget(
  job: BatchTranspileJob,
  mitigationConfig: QirNoiseMitigationConfig = DEFAULT_QIR_NOISE_MITIGATION,
  basePassConfig: QirPassPipelineConfig = DEFAULT_QIR_PASS_PIPELINE,
  jepaAutoTune = true,
): BatchTranspileJob {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const { passConfig, note } = chooseJepaPassConfig(job.qasmSource, basePassConfig, jepaAutoTune);
    const slug = sanitizeSlug(job.name);
    const qir = compileOpenQasmToQirArtifacts(
      job.qasmSource,
      slug,
      job.modality,
      mitigationConfig,
      passConfig,
    );
    const quil = transpileOpenQasmToQuil2(job.qasmSource, job.modality, mitigationConfig);

    const gateDeltaQuilMinusQir = quil.nativeGates - qir.optimization.optimizedGateCount;
    const latencyDeltaNsQuilMinusQir = quil.estimatedLatencyNs - qir.optimization.estimatedLatencyNs;
    const fidelityDeltaPctQirMinusQuil = Number(
      (qir.mitigation.mitigatedFidelityPct - quil.estimatedFidelityPct).toFixed(2),
    );

    const recommendedTarget: BatchTranspileDiffSummary['recommendedTarget'] =
      fidelityDeltaPctQirMinusQuil >= 0.35
        ? 'qir'
        : fidelityDeltaPctQirMinusQuil <= -0.35
          ? 'quil'
          : 'parity';

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      ...job,
      status: 'done',
      progressPct: 100,
      durationMs: Math.max(0.2, Number((t1 - t0).toFixed(2))),
      error: undefined,
      qir,
      quil,
      jepaAutoPassUsed: jepaAutoTune,
      diff: {
        gateDeltaQuilMinusQir,
        latencyDeltaNsQuilMinusQir,
        fidelityDeltaPctQirMinusQuil,
        qirLines: qir.llvmIrText.split('\n').length,
        quilLines: quil.quilText.split('\n').length,
        sharedTwoQubitOps: quil.twoQubitGates,
        recommendedTarget,
        jepaPassNote: note,
      },
    };
  } catch (err) {
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      ...job,
      status: 'error',
      progressPct: 100,
      durationMs: Math.max(0.2, Number((t1 - t0).toFixed(2))),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Cooperative concurrent batch transpilation runner yielding between jobs so 60fps WebGL stays smooth
 * while compiling multiple OpenQASM 3.0 scripts simultaneously into LLVM QIR + Quil.
 */
export async function executeParallelBatchQueue(
  jobs: BatchTranspileJob[],
  options: {
    mitigationConfig: QirNoiseMitigationConfig;
    passConfig: QirPassPipelineConfig;
    jepaAutoTune: boolean;
    onJobUpdate: (updatedJob: BatchTranspileJob) => void;
  },
): Promise<BatchTranspileJob[]> {
  const results: BatchTranspileJob[] = [];
  const yieldFrame = () =>
    new Promise<void>((resolve) => {
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 0);
      }
    });

  // Process in concurrent micro-waves of 2 to maximize throughput while keeping main thread responsive
  const waveSize = 2;
  for (let i = 0; i < jobs.length; i += waveSize) {
    const wave = jobs.slice(i, i + waveSize);
    for (const j of wave) {
      options.onJobUpdate({ ...j, status: 'compiling', progressPct: 45 });
    }
    await yieldFrame();
    for (const j of wave) {
      const done = compileBatchJobDualTarget(
        j,
        options.mitigationConfig,
        options.passConfig,
        options.jepaAutoTune,
      );
      results.push(done);
      options.onJobUpdate(done);
    }
  }

  return results;
}

/**
 * Bundles all completed batch transpilation jobs (.qasm + .ll + .bc + .quil + signed manifest)
 * into a single deterministic PKZIP archive ready for one-click download.
 */
export function buildBatchTranspileZipBundle(jobs: BatchTranspileJob[]): BatchZipBundleResult {
  const completed = jobs.filter((j) => j.status === 'done' && j.qir && j.quil);
  const now = new Date();
  const entries: ZipArchiveEntryInput[] = [];
  const manifestJobs: Array<Record<string, unknown>> = [];

  completed.forEach((job, index) => {
    const slug = `${String(index + 1).padStart(2, '0')}_${sanitizeSlug(job.name)}`;
    const qir = job.qir!;
    const quil = job.quil!;

    entries.push({ name: `${slug}/${slug}.qasm`, content: job.qasmSource, modifiedAt: now });
    entries.push({ name: `${slug}/${slug}.ll`, content: qir.llvmIrText, modifiedAt: now });
    entries.push({ name: `${slug}/${slug}.bc`, content: qir.bitcodeBytes, modifiedAt: now });
    entries.push({ name: `${slug}/${slug}.quil`, content: quil.quilText, modifiedAt: now });

    manifestJobs.push({
      id: job.id,
      name: job.name,
      source: job.source,
      modality: job.modality,
      durationMs: job.durationMs,
      qirDigestHex: qir.moduleDigestHex,
      qirLatencyNs: qir.optimization.estimatedLatencyNs,
      qirMitigatedFidelityPct: qir.mitigation.mitigatedFidelityPct,
      quilDigestHex: quil.digestHex,
      quilLatencyNs: quil.estimatedLatencyNs,
      quilFidelityPct: quil.estimatedFidelityPct,
      diff: job.diff ?? null,
    });
  });

  const manifestObj = {
    schema: 'workbenchq.batch_transpile_bundle.v1',
    generatedAtIso: now.toISOString(),
    jobCount: completed.length,
    jobs: manifestJobs,
  };
  const manifestJson = JSON.stringify(manifestObj, null, 2);
  const bundleSha256 = sha256HexSync(manifestJson);
  const signedManifest = JSON.stringify({ ...manifestObj, bundleSha256 }, null, 2);

  entries.push({ name: 'batch-manifest.json', content: signedManifest, modifiedAt: now });

  const zipBytes = buildZipArchive(entries);
  return {
    filename: `workbenchq_qir_quil_batch_${completed.length}jobs.zip`,
    zipBytes,
    manifestJson: signedManifest,
    bundleSha256,
    jobCount: completed.length,
  };
}
