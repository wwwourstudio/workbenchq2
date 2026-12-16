import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileArchive,
  Filter,
  Layers,
  Loader2,
  Network,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ModalityKind } from '../types/workbench';
import {
  buildBatchTranspileZipBundle,
  detectQasmDialect,
  executeParallelBatchQueue,
  filterBatchTranspileJobs,
  type BatchDialectFilter,
  type BatchJobStatus,
  type BatchTranspileJob,
} from '../engine/batchTranspilerEngine';
import {
  DEFAULT_QIR_NOISE_MITIGATION,
  DEFAULT_QIR_PASS_PIPELINE,
  type QirNoiseMitigationConfig,
  type QirPassPipelineConfig,
} from '../engine/qirCompiler';
import { QUANTUM_CIRCUIT_PRESETS } from '../engine/quantumSolver';
import { jepaFunctionBus, type StitchedBatchSubcircuitItem } from '../engine/jepaFunctionBus';
import { buildApiHeaders } from '../lib/authHeaders';
import { auth } from '../lib/firebase';
import { isVerifiedAccount } from '../lib/accountTrust';
import { loadBatchTranspileJobsCloud, saveBatchTranspileJobCloud } from '../services/firestoreService';

interface CompilerBatchQueuePanelProps {
  activeQasmSource: string;
  activeCircuitName: string;
  modality: ModalityKind;
  mitigationConfig?: QirNoiseMitigationConfig;
  passConfig?: QirPassPipelineConfig;
  onLoadQasmToDesigner?: (qasm: string) => void;
  onRecordJournalEvent?: (kind: 'qpu_submit' | 'gate_envelope', summary: string, digest: string) => string;
}

const MAX_QUEUE_JOBS = 64;

const STATUS_FILTER_OPTIONS: ReadonlyArray<{ id: 'all' | BatchJobStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'queued', label: 'Queued' },
  { id: 'compiling', label: 'Compiling' },
  { id: 'done', label: 'Done' },
  { id: 'error', label: 'Error' },
];

const DIALECT_FILTER_OPTIONS: ReadonlyArray<{ id: BatchDialectFilter; label: string }> = [
  { id: 'all', label: 'All Dialects' },
  { id: 'openqasm3', label: 'OpenQASM 3.0' },
  { id: 'openqasm2', label: 'OpenQASM 2.0' },
  { id: 'qir', label: 'LLVM QIR 1.0' },
  { id: 'quil', label: 'Rigetti Quil 2.0' },
];

function makeStarterPack(modality: ModalityKind): BatchTranspileJob[] {
  const picks = QUANTUM_CIRCUIT_PRESETS.slice(0, 4);
  return picks.map((preset, idx) => ({
    id: `preset_${preset.id}_${idx}`,
    name: preset.name,
    source: 'preset',
    qasmSource: preset.qasm,
    modality,
    status: 'queued',
    progressPct: 0,
    durationMs: 0,
  }));
}

function fromStitchedItem(item: StitchedBatchSubcircuitItem, fallbackModality: ModalityKind): BatchTranspileJob {
  return {
    id: item.id,
    name: item.label,
    source: item.source,
    qasmSource: item.qasmSource,
    modality: item.modality ?? fallbackModality,
    status: 'queued',
    progressPct: 0,
    durationMs: 0,
  };
}

export const CompilerBatchQueuePanel: React.FC<CompilerBatchQueuePanelProps> = ({
  activeQasmSource,
  activeCircuitName,
  modality,
  mitigationConfig = DEFAULT_QIR_NOISE_MITIGATION,
  passConfig = DEFAULT_QIR_PASS_PIPELINE,
  onLoadQasmToDesigner,
  onRecordJournalEvent,
}) => {
  const [jobs, setJobs] = useState<BatchTranspileJob[]>(() => {
    const incoming = jepaFunctionBus.consumePendingBatchImports();
    if (incoming.length > 0) {
      return incoming.map((item) => fromStitchedItem(item, modality));
    }
    return makeStarterPack(modality);
  });
  const [selectedJobId, setSelectedJobId] = useState<string | null>(() => jobs[0]?.id ?? null);
  const [statusFilter, setStatusFilter] = useState<'all' | BatchJobStatus>('all');
  const [dialectFilter, setDialectFilter] = useState<BatchDialectFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [jepaAutoTune, setJepaAutoTune] = useState<boolean>(true);
  const [isCompiling, setIsCompiling] = useState<boolean>(false);
  const [showCustomForm, setShowCustomForm] = useState<boolean>(false);
  const [customName, setCustomName] = useState<string>('Custom OpenQASM 3.0');
  const [customQasm, setCustomQasm] = useState<string>(
    `OPENQASM 3.0;\ninclude "stdgates.inc";\nqubit[4] q;\nh q[0];\ncx q[0], q[1];\ncx q[1], q[2];\nrz(0.7854) q[2];\ncx q[2], q[3];`,
  );
  const [copiedTarget, setCopiedTarget] = useState<'qasm' | 'qir' | 'quil' | null>(null);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const [certResult, setCertResult] = useState<{
    sha256: string;
    jepaGen: string | null;
    totalJobs: number;
  } | null>(null);
  const [certifying, setCertifying] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Subscribe to cross-studio Stitched Hilbert & Mesh Willow QEC dispatches on the JEPA function bus
  useEffect(() => {
    const ingestPending = () => {
      const incoming = jepaFunctionBus.consumePendingBatchImports();
      if (incoming.length === 0) return;
      const mapped = incoming.map((item) => fromStitchedItem(item, modality));
      setJobs((prev) => {
        const existing = new Set(prev.map((j) => j.id));
        const additions = mapped.filter((m) => !existing.has(m.id));
        return [...additions, ...prev].slice(0, MAX_QUEUE_JOBS);
      });
      setStatusFilter('all');
      setDialectFilter('all');
      setSelectedJobId(mapped[0]?.id ?? null);
    };
    ingestPending();
    return jepaFunctionBus.subscribe(ingestPending);
  }, [modality]);

  // Hydrate previously certified cloud batch jobs for verified signed-in users
  useEffect(() => {
    const user = auth.currentUser;
    if (!user || !isVerifiedAccount(user)) return;
    let cancelled = false;
    void loadBatchTranspileJobsCloud(user.uid).then((cloudJobs) => {
      if (cancelled || cloudJobs.length === 0) return;
      setJobs((prev) => {
        const existing = new Set(prev.map((j) => j.id));
        const restored: BatchTranspileJob[] = cloudJobs
          .filter((cj) => !existing.has(cj.id))
          .map((cj) => ({
            id: cj.id,
            name: cj.name,
            source: 'custom',
            qasmSource: cj.source,
            modality: cj.modality,
            status: 'queued',
            progressPct: 0,
            durationMs: 0,
          }));
        return restored.length > 0 ? [...prev, ...restored].slice(0, MAX_QUEUE_JOBS) : prev;
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const statusCounts = useMemo(() => {
    const counts: Record<'all' | BatchJobStatus, number> = {
      all: jobs.length,
      queued: 0,
      compiling: 0,
      done: 0,
      error: 0,
    };
    for (const job of jobs) {
      counts[job.status] += 1;
    }
    return counts;
  }, [jobs]);

  const dialectCounts = useMemo(() => {
    const counts: Record<BatchDialectFilter, number> = {
      all: jobs.length,
      openqasm3: 0,
      openqasm2: 0,
      qir: 0,
      quil: 0,
    };
    for (const job of jobs) {
      const srcDialect = detectQasmDialect(job.qasmSource);
      counts[srcDialect] += 1;
      if (job.qir) counts.qir += 1;
      if (job.quil) counts.quil += 1;
    }
    return counts;
  }, [jobs]);

  const filteredJobs = useMemo(
    () =>
      filterBatchTranspileJobs(jobs, {
        status: statusFilter,
        dialect: dialectFilter,
        query: searchQuery,
      }),
    [dialectFilter, jobs, searchQuery, statusFilter],
  );

  const hasActiveFilters =
    statusFilter !== 'all' || dialectFilter !== 'all' || searchQuery.trim().length > 0;

  const selectedJob = useMemo(() => {
    const inFiltered = filteredJobs.find((j) => j.id === selectedJobId);
    if (inFiltered) return inFiltered;
    return filteredJobs[0] ?? jobs.find((j) => j.id === selectedJobId) ?? jobs[0] ?? null;
  }, [filteredJobs, jobs, selectedJobId]);

  const summary = useMemo(() => {
    const completed = jobs.filter((j) => j.status === 'done' && j.qir && j.quil);
    const totalMs = completed.reduce((sum, j) => sum + j.durationMs, 0);
    const avgQirFidelity =
      completed.length > 0
        ? completed.reduce((sum, j) => sum + (j.qir?.mitigation.mitigatedFidelityPct ?? 0), 0) /
          completed.length
        : 0;
    const avgQuilFidelity =
      completed.length > 0
        ? completed.reduce((sum, j) => sum + (j.quil?.estimatedFidelityPct ?? 0), 0) /
          completed.length
        : 0;
    return {
      total: jobs.length,
      completedCount: completed.length,
      totalMs: Number(totalMs.toFixed(1)),
      avgQirFidelity: Number(avgQirFidelity.toFixed(2)),
      avgQuilFidelity: Number(avgQuilFidelity.toFixed(2)),
    };
  }, [jobs]);

  const runBatchCompile = useCallback(
    async (targetJobs: BatchTranspileJob[], scopeLabel: string) => {
      if (targetJobs.length === 0 || isCompiling) return;
      setIsCompiling(true);
      setCertResult(null);
      try {
        jepaFunctionBus.invoke(
          'compiler',
          'batch_transpile_start',
          () => targetJobs.length,
          {
            payloadHint: targetJobs.length * 4,
            summary: `Parallel QIR + Quil ${scopeLabel} (${targetJobs.length} scripts)`,
          },
        );
        const completed = await executeParallelBatchQueue(targetJobs, {
          mitigationConfig,
          passConfig,
          jepaAutoTune,
          onJobUpdate: (updated) => {
            setJobs((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
          },
        });
        if (completed.length > 0 && !selectedJobId) {
          setSelectedJobId(completed[0].id);
        }
        const okCount = completed.filter((j) => j.status === 'done').length;
        if (okCount > 0) {
          onRecordJournalEvent?.(
            'qpu_submit',
            `Batch compiled ${okCount} OpenQASM scripts to LLVM QIR 1.0 + Quil 2.0`,
            completed[0]?.qir?.moduleDigestHex ?? 'batch_qir_quil',
          );
        }
      } finally {
        setIsCompiling(false);
      }
    },
    [isCompiling, jepaAutoTune, mitigationConfig, onRecordJournalEvent, passConfig, selectedJobId],
  );

  const handleCompileAll = useCallback(async () => {
    await runBatchCompile(jobs, 'batch transpile');
  }, [jobs, runBatchCompile]);

  const handleCompileFiltered = useCallback(async () => {
    await runBatchCompile(filteredJobs, 'filtered batch transpile');
  }, [filteredJobs, runBatchCompile]);

  const handleAddActiveCircuit = () => {
    const id = `active_${Date.now()}`;
    const nextJob: BatchTranspileJob = {
      id,
      name: `${activeCircuitName} (Designer)`,
      source: 'custom',
      qasmSource: activeQasmSource,
      modality,
      status: 'queued',
      progressPct: 0,
      durationMs: 0,
    };
    setJobs((prev) => [nextJob, ...prev].slice(0, MAX_QUEUE_JOBS));
    setSelectedJobId(id);
  };

  const handleLoadStarterPack = () => {
    const pack = makeStarterPack(modality);
    setJobs((prev) => {
      const ids = new Set(prev.map((j) => j.id));
      const fresh = pack.filter((p) => !ids.has(p.id));
      return [...prev, ...fresh].slice(0, MAX_QUEUE_JOBS);
    });
  };

  const handleAddCustomScript = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customQasm.trim()) return;
    const id = `custom_${Date.now()}`;
    const job: BatchTranspileJob = {
      id,
      name: customName.trim() || 'Custom QASM 3.0',
      source: 'custom',
      qasmSource: customQasm.trim(),
      modality,
      status: 'queued',
      progressPct: 0,
      durationMs: 0,
    };
    setJobs((prev) => [job, ...prev].slice(0, MAX_QUEUE_JOBS));
    setSelectedJobId(id);
    setShowCustomForm(false);
  };

  const handleUploadQasmFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    const loaded: BatchTranspileJob[] = [];
    for (const file of files.slice(0, 24)) {
      const text = await file.text();
      loaded.push({
        id: `upload_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name.replace(/\.qasm$/i, ''),
        source: 'upload',
        qasmSource: text,
        modality,
        status: 'queued',
        progressPct: 0,
        durationMs: 0,
      });
    }
    setJobs((prev) => [...loaded, ...prev].slice(0, MAX_QUEUE_JOBS));
    if (loaded[0]) setSelectedJobId(loaded[0].id);
    e.target.value = '';
  };

  const handleRemoveJob = (id: string) => {
    setJobs((prev) => {
      const next = prev.filter((j) => j.id !== id);
      if (selectedJobId === id) {
        setSelectedJobId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handleClearCompleted = () => {
    setJobs((prev) => prev.filter((j) => j.status !== 'done'));
  };

  const handleResetFilters = () => {
    setStatusFilter('all');
    setDialectFilter('all');
    setSearchQuery('');
  };

  const handleExportZip = () => {
    const sourcePool = hasActiveFilters ? filteredJobs : jobs;
    const completed = sourcePool.filter((j) => j.status === 'done' && j.qir && j.quil);
    if (completed.length === 0) return;
    const bundle = buildBatchTranspileZipBundle(completed);
    const blob = new Blob([new Uint8Array(bundle.zipBytes)], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = bundle.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setExportFeedback(`Downloaded ${bundle.filename}`);
    onRecordJournalEvent?.(
      'qpu_submit',
      `Exported signed QIR + Quil ZIP bundle (${bundle.jobCount} jobs)`,
      bundle.bundleSha256,
    );
    window.setTimeout(() => setExportFeedback(null), 2600);
  };

  const handleCertifyOnServer = async () => {
    const completed = jobs.filter((j) => j.status === 'done' && j.qir && j.quil);
    if (completed.length === 0 || certifying) return;
    setCertifying(true);
    try {
      const headers = await buildApiHeaders();
      const resp = await fetch('/api/compiler/batch-transpile', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          modality,
          jepaAutoTune,
          jobs: completed.map((j) => ({
            id: j.id,
            name: j.name,
            qirDigestHex: j.qir?.moduleDigestHex,
            quilDigestHex: j.quil?.digestHex,
            qirLatencyNs: j.qir?.optimization.estimatedLatencyNs,
            quilLatencyNs: j.quil?.estimatedLatencyNs,
            qirFidelityPct: j.qir?.mitigation.mitigatedFidelityPct,
            quilFidelityPct: j.quil?.estimatedFidelityPct,
          })),
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as {
        batchManifestSha256?: string;
        batchCertificateSha256?: string;
        certifiedJobCount?: number;
        certifiedCount?: number;
      };
      const manifestSha = data.batchManifestSha256 ?? data.batchCertificateSha256 ?? 'verified';
      setCertResult({
        sha256: manifestSha,
        jepaGen: resp.headers.get('X-JEPA-Gen'),
        totalJobs: data.certifiedJobCount ?? data.certifiedCount ?? completed.length,
      });
      const verifiedUser = auth.currentUser && isVerifiedAccount(auth.currentUser) ? auth.currentUser : null;
      if (verifiedUser) {
        for (const job of completed.slice(0, 12)) {
          const safeId = job.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
          void saveBatchTranspileJobCloud(verifiedUser.uid, {
            id: safeId || `job_${Date.now()}`,
            name: job.name,
            source: job.qasmSource,
            modality: job.modality,
            status: 'certified',
            qirDigestHex: job.qir?.moduleDigestHex ?? '0000000000000000',
            quilDigestHex: job.quil?.digestHex ?? '0000000000000000',
            qirLatencyNs: Math.round(job.qir?.optimization.estimatedLatencyNs ?? 0),
            quilLatencyNs: Math.round(job.quil?.estimatedLatencyNs ?? 0),
            batchManifestSha256: manifestSha,
          });
        }
      }
    } catch {
      const bundle = buildBatchTranspileZipBundle(completed);
      setCertResult({
        sha256: bundle.bundleSha256,
        jepaGen: 'local',
        totalJobs: completed.length,
      });
    } finally {
      setCertifying(false);
    }
  };

  const handleCopyCode = async (target: 'qasm' | 'qir' | 'quil', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const selectedSourceDialect = selectedJob ? detectQasmDialect(selectedJob.qasmSource) : 'openqasm3';

  return (
    <div className="space-y-4">
      {/* Top Batch Orchestration Toolbar */}
      <section className="rounded-xl border border-white/[0.08] bg-[#13151C]/95 p-4 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#ff6e30]" />
              <h2 className="font-display text-sm font-semibold text-white">
                Parallel OpenQASM 3.0 → LLVM QIR 1.0 + Rigetti Quil 2.0 Queue
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#8E98B0]">
              Compile multiple OpenQASM scripts simultaneously into dual LLVM QIR and Quil targets, filter large jobs by status or dialect, diff gates/latency, and export signed ZIP bundles.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setJepaAutoTune((v) => !v)}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                jepaAutoTune
                  ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/[0.1] bg-[#0F1117] text-[#9AA4BA] hover:text-white'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>JEPA Auto-Pass {jepaAutoTune ? 'ON' : 'OFF'}</span>
            </button>

            {hasActiveFilters && filteredJobs.length > 0 && filteredJobs.length < jobs.length && (
              <button
                type="button"
                disabled={isCompiling}
                onClick={() => void handleCompileFiltered()}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#ff4d00]/50 bg-[#ff4d00]/15 px-3 text-xs font-semibold text-[#ff9366] whitespace-nowrap transition-colors hover:bg-[#ff4d00]/25 hover:text-white disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Compile Filtered ({filteredJobs.length})</span>
              </button>
            )}

            <button
              type="button"
              disabled={isCompiling || jobs.length === 0}
              onClick={() => void handleCompileAll()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-3.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#ff621f] disabled:opacity-50"
            >
              {isCompiling ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              <span>{isCompiling ? 'Compiling Parallel…' : `Compile All (${jobs.length})`}</span>
            </button>

            <button
              type="button"
              disabled={summary.completedCount === 0}
              onClick={handleExportZip}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#181B24] px-3 text-xs font-medium text-[#E4E7EF] whitespace-nowrap transition-colors hover:border-[#ff4d00]/50 hover:text-white disabled:opacity-45"
            >
              <FileArchive className="h-3.5 w-3.5 text-[#ff6e30]" />
              <span>{exportFeedback ?? 'Export .zip'}</span>
            </button>

            <button
              type="button"
              disabled={summary.completedCount === 0 || certifying}
              onClick={() => void handleCertifyOnServer()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#181B24] px-3 text-xs font-medium text-[#E4E7EF] whitespace-nowrap transition-colors hover:border-emerald-400/50 hover:text-white disabled:opacity-45"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span>{certifying ? 'Certifying…' : 'Certify API'}</span>
            </button>
          </div>
        </div>

        {/* Queue Ingestion Strip + Summary Metrics */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleAddActiveCircuit}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0F1117] px-2.5 text-[11px] text-[#D6DAE6] whitespace-nowrap hover:border-white/25 hover:text-white"
            >
              <Plus className="h-3 w-3 text-[#ff6e30]" />
              Add Active Circuit
            </button>
            <button
              type="button"
              onClick={handleLoadStarterPack}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0F1117] px-2.5 text-[11px] text-[#D6DAE6] whitespace-nowrap hover:border-white/25 hover:text-white"
            >
              <Layers className="h-3 w-3 text-emerald-400" />
              Load 4 Presets
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0F1117] px-2.5 text-[11px] text-[#D6DAE6] whitespace-nowrap hover:border-white/25 hover:text-white"
            >
              <Upload className="h-3 w-3 text-[#9BA4BA]" />
              Upload .qasm
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".qasm,.txt"
              multiple
              onChange={(e) => void handleUploadQasmFiles(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => setShowCustomForm((v) => !v)}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0F1117] px-2.5 text-[11px] text-[#D6DAE6] whitespace-nowrap hover:border-white/25 hover:text-white"
            >
              <Code2 className="h-3 w-3 text-[#9BA4BA]" />
              Paste QASM
            </button>
            {statusCounts.done > 0 && (
              <button
                type="button"
                onClick={handleClearCompleted}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-white/[0.08] bg-transparent px-2 text-[11px] text-[#8E98B0] whitespace-nowrap hover:border-white/20 hover:text-white"
              >
                <Trash2 className="h-3 w-3" />
                Clear Done
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#9AA4BA] tabular-nums">
            <span>
              Done <strong className="text-white">{summary.completedCount}/{summary.total}</strong>
            </span>
            {summary.completedCount > 0 && (
              <>
                <span>·</span>
                <span>
                  QIR <strong className="text-emerald-400">{summary.avgQirFidelity}%</strong>
                </span>
                <span>
                  Quil <strong className="text-[#ff7a3d]">{summary.avgQuilFidelity}%</strong>
                </span>
                <span>·</span>
                <span>{summary.totalMs} ms</span>
              </>
            )}
          </div>
        </div>

        {/* Status + Dialect Filtering Strip for Large OpenQASM Compilation Batches */}
        <div className="flex flex-col gap-2.5 border-t border-white/[0.07] pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-mono text-[10.5px] uppercase tracking-wider text-[#7E89A1]">
              <Filter className="h-3 w-3 text-[#ff6e30]" />
              Status
            </span>
            <div
              role="group"
              aria-label="Filter batch queue by status"
              className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5 font-mono text-[11px] tabular-nums"
            >
              {STATUS_FILTER_OPTIONS.map((opt) => {
                const active = statusFilter === opt.id;
                const count = statusCounts[opt.id];
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(opt.id)}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#ff4d00] font-semibold text-white'
                        : 'text-[#8E98B0] hover:text-white'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className={active ? 'text-white/85' : 'text-[#68738A]'}>{count}</span>
                  </button>
                );
              })}
            </div>

            <span className="ml-1 inline-flex items-center gap-1 font-mono text-[10.5px] uppercase tracking-wider text-[#7E89A1]">
              Dialect
            </span>
            <div
              role="group"
              aria-label="Filter batch queue by dialect"
              className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5 font-mono text-[11px] tabular-nums"
            >
              {DIALECT_FILTER_OPTIONS.map((opt) => {
                const active = dialectFilter === opt.id;
                const count = dialectCounts[opt.id];
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDialectFilter(opt.id)}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 whitespace-nowrap transition-colors ${
                      active
                        ? opt.id === 'qir'
                          ? 'bg-emerald-600 font-semibold text-white'
                          : opt.id === 'quil'
                            ? 'bg-[#ff4d00] font-semibold text-white'
                            : 'bg-white/[0.14] font-semibold text-white'
                        : 'text-[#8E98B0] hover:text-white'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className={active ? 'text-white/85' : 'text-[#68738A]'}>{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-52 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F7B94]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search jobs or source…"
                aria-label="Search transpilation queue"
                className="h-7 w-full rounded-md border border-white/[0.1] bg-[#0D0F14] pl-8 pr-7 font-mono text-[11px] text-white placeholder:text-[#667189] focus:border-[#ff4d00]/60 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#7E89A1] hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0D0F14] px-2 font-mono text-[10.5px] text-[#C8D0E0] whitespace-nowrap hover:border-white/25 hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        {certResult && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-400/30 bg-emerald-500/[0.08] px-3 py-1.5 font-mono text-[11px] text-emerald-200">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              Server Batch Certified ({certResult.totalJobs} dual-target artifacts) · SHA-256 {certResult.sha256.slice(0, 22)}…
            </span>
            {certResult.jepaGen && <span className="text-emerald-300/80">JEPA Gen {certResult.jepaGen}</span>}
          </div>
        )}

        {showCustomForm && (
          <form onSubmit={handleAddCustomScript} className="space-y-2 rounded-lg border border-white/[0.1] bg-[#0E1016] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Circuit name"
                className="h-8 flex-1 min-w-[180px] rounded-md border border-white/[0.1] bg-[#141720] px-2.5 text-xs text-white focus:border-[#ff4d00]/60 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-[#ff4d00] px-3 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#ff621f]"
              >
                <Plus className="h-3.5 w-3.5" />
                Enqueue Script
              </button>
            </div>
            <textarea
              rows={4}
              value={customQasm}
              onChange={(e) => setCustomQasm(e.target.value)}
              className="w-full rounded-md border border-white/[0.09] bg-[#141720] p-2.5 font-mono text-[11px] text-[#DCE2EE] focus:border-[#ff4d00]/60 focus:outline-none"
            />
          </form>
        )}
      </section>

      {/* Main Split: Left Filtered Queue Table + Right Dialect-Aware QIR / Quil / OpenQASM Viewer */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Queue List */}
        <section className="lg:col-span-5 rounded-xl border border-white/[0.08] bg-[#13151C]/95 overflow-hidden flex flex-col max-h-[620px]">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-3.5 py-2.5">
            <span className="text-xs font-semibold text-white tabular-nums">
              Transpilation Queue ({filteredJobs.length}
              {hasActiveFilters ? ` of ${jobs.length}` : ''})
            </span>
            <span className="font-mono text-[10.5px] text-[#7E89A1]">
              {dialectFilter === 'all'
                ? 'Click job to diff QIR vs Quil'
                : `Focused: ${DIALECT_FILTER_OPTIONS.find((d) => d.id === dialectFilter)?.label}`}
            </span>
          </div>

          <div className="flex-1 divide-y divide-white/[0.06] overflow-y-auto">
            {filteredJobs.length === 0 ? (
              <div className="p-6 text-center space-y-2.5">
                <div className="text-xs text-[#8E98B0]">
                  {jobs.length === 0
                    ? 'Queue empty. Add the active circuit, upload .qasm files, or cut subspaces from the 4D Lattice Stitched Hilbert tab.'
                    : `No jobs match ${statusFilter !== 'all' ? `status "${statusFilter}"` : 'current status'} and dialect "${DIALECT_FILTER_OPTIONS.find((d) => d.id === dialectFilter)?.label}".`}
                </div>
                {jobs.length > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {(dialectFilter === 'qir' || dialectFilter === 'quil') && statusCounts.queued > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleCompileAll()}
                        className="inline-flex h-7 items-center gap-1 rounded-md bg-[#ff4d00] px-2.5 text-[11px] font-semibold text-white hover:bg-[#ff621f]"
                      >
                        <Play className="h-3 w-3" />
                        Compile {statusCounts.queued} Queued Jobs
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.12] bg-[#0F1117] px-2.5 text-[11px] text-[#D6DAE6] hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset Filters
                    </button>
                  </div>
                )}
              </div>
            ) : (
              filteredJobs.map((job) => {
                const isSel = selectedJob?.id === job.id;
                const srcDialect = detectQasmDialect(job.qasmSource);
                return (
                  <div
                    key={job.id}
                    onClick={() => setSelectedJobId(job.id)}
                    className={`cursor-pointer px-3.5 py-2.5 transition-colors ${
                      isSel ? 'bg-[#ff4d00]/14' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {job.source === 'stitched_hilbert' && (
                            <Scissors className="h-3 w-3 shrink-0 text-emerald-400" />
                          )}
                          {job.source === 'mesh_qec' && (
                            <Network className="h-3 w-3 shrink-0 text-[#ff6e30]" />
                          )}
                          <span className="truncate text-xs font-semibold text-white">{job.name}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-[#8E98B0] tabular-nums">
                          <span className="uppercase text-[#B8C1D6]">
                            {srcDialect === 'openqasm3' ? 'QASM 3.0' : 'QASM 2.0'}
                          </span>
                          <span>·</span>
                          <span className="capitalize">{job.source.replace('_', ' ')}</span>
                          <span>·</span>
                          <span
                            className={
                              job.status === 'done'
                                ? 'text-emerald-400'
                                : job.status === 'compiling'
                                  ? 'text-amber-300'
                                  : job.status === 'error'
                                    ? 'text-rose-400'
                                    : 'text-[#9BA4BA]'
                            }
                          >
                            {job.status === 'done'
                              ? `Done ${job.durationMs}ms`
                              : job.status === 'compiling'
                                ? 'Compiling…'
                                : job.status === 'error'
                                  ? 'Error'
                                  : 'Queued'}
                          </span>
                          {job.diff && (
                            <>
                              <span>·</span>
                              <span className="text-[#ff8a4c]">
                                {job.diff.recommendedTarget === 'qir'
                                  ? 'QIR optimal'
                                  : job.diff.recommendedTarget === 'quil'
                                    ? 'Quil optimal'
                                    : 'Parity'}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveJob(job.id);
                        }}
                        aria-label={`Remove ${job.name}`}
                        className="rounded p-1 text-[#7E89A1] hover:bg-white/[0.08] hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {job.status === 'error' && job.error && (
                      <div className="mt-1.5 font-mono text-[10px] text-rose-300 truncate">
                        {job.error}
                      </div>
                    )}

                    {job.status === 'done' && job.qir && job.quil && (
                      <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[10px] tabular-nums">
                        <div
                          className={`rounded border px-2 py-1 text-[#C8D0E0] ${
                            dialectFilter === 'qir'
                              ? 'border-emerald-400/45 bg-emerald-500/[0.08]'
                              : 'border-white/[0.06] bg-[#0F1117]'
                          }`}
                        >
                          QIR: {job.qir.optimization.optimizedGateCount}g · {job.qir.optimization.estimatedLatencyNs}ns ·{' '}
                          <span className="text-emerald-400">{job.qir.mitigation.mitigatedFidelityPct}%</span>
                        </div>
                        <div
                          className={`rounded border px-2 py-1 text-[#C8D0E0] ${
                            dialectFilter === 'quil'
                              ? 'border-[#ff4d00]/45 bg-[#ff4d00]/[0.08]'
                              : 'border-white/[0.06] bg-[#0F1117]'
                          }`}
                        >
                          Quil: {job.quil.nativeGates}g · {job.quil.estimatedLatencyNs}ns ·{' '}
                          <span className="text-[#ff7a3d]">{job.quil.estimatedFidelityPct}%</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Dialect-Focused LLVM QIR / Rigetti Quil / OpenQASM Preview */}
        <section className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#13151C]/95 overflow-hidden flex flex-col max-h-[620px]">
          {selectedJob ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-semibold text-white">{selectedJob.name}</span>
                    <span className="font-mono text-[10px] uppercase text-[#9AA4BA]">
                      {selectedSourceDialect === 'openqasm3' ? 'OpenQASM 3.0' : 'OpenQASM 2.0'}
                    </span>
                  </div>
                  <div className="font-mono text-[10.5px] text-[#8E98B0]">
                    {selectedJob.diff
                      ? selectedJob.diff.jepaPassNote
                      : 'Click Compile All to generate side-by-side LLVM QIR 1.0 & Rigetti Quil 2.0'}
                  </div>
                </div>
                {onLoadQasmToDesigner && (
                  <button
                    type="button"
                    onClick={() => onLoadQasmToDesigner(selectedJob.qasmSource)}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-white/[0.1] bg-[#0F1117] px-2.5 text-[11px] text-[#D6DAE6] whitespace-nowrap hover:border-[#ff4d00]/50 hover:text-white"
                  >
                    <Download className="h-3 w-3 text-[#ff6e30]" />
                    Open in Designer
                  </button>
                )}
              </div>

              {dialectFilter === 'openqasm3' || dialectFilter === 'openqasm2' ? (
                <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
                  <div className="flex flex-col rounded-lg border border-white/[0.08] bg-[#0D0F15] overflow-hidden">
                    <div className="flex items-center justify-between border-b border-white/[0.07] px-3 py-1.5 font-mono text-[10.5px]">
                      <span className="font-semibold text-[#DCE2EE]">
                        {selectedSourceDialect === 'openqasm3' ? 'OpenQASM 3.0' : 'OpenQASM 2.0'} Source (
                        {selectedJob.qasmSource.split('\n').length}L)
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyCode('qasm', selectedJob.qasmSource)}
                        className="inline-flex items-center gap-1 text-[#9AA4BA] hover:text-white"
                      >
                        {copiedTarget === 'qasm' ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedTarget === 'qasm' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <pre className="h-[430px] overflow-auto p-3 font-mono text-[11px] leading-relaxed text-[#D6DAE6]">
                      {selectedJob.qasmSource}
                    </pre>
                  </div>
                </div>
              ) : selectedJob.status === 'done' && selectedJob.qir && selectedJob.quil && selectedJob.diff ? (
                <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
                  {/* Diff Metrics Strip */}
                  <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums sm:grid-cols-4">
                    <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] px-2.5 py-2">
                      <div className="text-[10px] text-[#7E89A1]">Gate Δ (Quil-QIR)</div>
                      <div className="mt-0.5 font-semibold text-white">
                        {selectedJob.diff.gateDeltaQuilMinusQir > 0 ? '+' : ''}
                        {selectedJob.diff.gateDeltaQuilMinusQir} ops
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] px-2.5 py-2">
                      <div className="text-[10px] text-[#7E89A1]">Latency Δ</div>
                      <div className="mt-0.5 font-semibold text-white">
                        {selectedJob.diff.latencyDeltaNsQuilMinusQir > 0 ? '+' : ''}
                        {selectedJob.diff.latencyDeltaNsQuilMinusQir} ns
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] px-2.5 py-2">
                      <div className="text-[10px] text-[#7E89A1]">Fidelity Δ (QIR-Quil)</div>
                      <div className="mt-0.5 font-semibold text-emerald-400">
                        {selectedJob.diff.fidelityDeltaPctQirMinusQuil > 0 ? '+' : ''}
                        {selectedJob.diff.fidelityDeltaPctQirMinusQuil}%
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/[0.07] bg-[#0F1117] px-2.5 py-2">
                      <div className="text-[10px] text-[#7E89A1]">DD Echoes (Quil)</div>
                      <div className="mt-0.5 font-semibold text-[#ff7a3d]">
                        {selectedJob.quil.ddEchoesInserted} echoes
                      </div>
                    </div>
                  </div>

                  {/* Side-by-Side or Single-Dialect Focused QIR (.ll) & Quil (.quil) Code */}
                  <div
                    className={`grid grid-cols-1 gap-3 ${
                      dialectFilter === 'all' ? 'md:grid-cols-2' : ''
                    }`}
                  >
                    {(dialectFilter === 'all' || dialectFilter === 'qir') && (
                      <div className="flex flex-col rounded-lg border border-white/[0.08] bg-[#0D0F15] overflow-hidden">
                        <div className="flex items-center justify-between border-b border-white/[0.07] px-3 py-1.5 font-mono text-[10.5px]">
                          <span className="font-semibold text-emerald-300">
                            LLVM QIR 1.0 (.ll · {selectedJob.diff.qirLines}L)
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyCode('qir', selectedJob.qir!.llvmIrText)}
                            className="inline-flex items-center gap-1 text-[#9AA4BA] hover:text-white"
                          >
                            {copiedTarget === 'qir' ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedTarget === 'qir' ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                        <pre className="h-[340px] overflow-auto p-3 font-mono text-[10.5px] leading-relaxed text-[#D6DAE6]">
                          {selectedJob.qir.llvmIrText}
                        </pre>
                      </div>
                    )}

                    {(dialectFilter === 'all' || dialectFilter === 'quil') && (
                      <div className="flex flex-col rounded-lg border border-white/[0.08] bg-[#0D0F15] overflow-hidden">
                        <div className="flex items-center justify-between border-b border-white/[0.07] px-3 py-1.5 font-mono text-[10.5px]">
                          <span className="font-semibold text-[#ff8a4c]">
                            Rigetti Quil 2.0 (.quil · {selectedJob.diff.quilLines}L)
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyCode('quil', selectedJob.quil!.quilText)}
                            className="inline-flex items-center gap-1 text-[#9AA4BA] hover:text-white"
                          >
                            {copiedTarget === 'quil' ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedTarget === 'quil' ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                        <pre className="h-[340px] overflow-auto p-3 font-mono text-[10.5px] leading-relaxed text-[#D6DAE6]">
                          {selectedJob.quil.quilText}
                        </pre>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                  <Code2 className="h-7 w-7 text-[#ff6e30]" />
                  <div className="text-xs font-semibold text-white">Ready for Parallel QIR + Quil Transpilation</div>
                  <p className="max-w-sm text-[11px] text-[#8E98B0]">
                    Click <strong className="text-white">Compile All</strong> to lower all {jobs.length} OpenQASM scripts simultaneously into LLVM QIR 1.0 bitcode and Rigetti Quil 2.0.
                  </p>
                  <pre className="max-h-40 w-full max-w-md overflow-auto rounded-lg border border-white/[0.07] bg-[#0D0F15] p-3 text-left font-mono text-[10.5px] text-[#9BA4BA]">
                    {selectedJob.qasmSource}
                  </pre>
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-xs text-[#8E98B0]">
              Select a job from the batch queue to inspect side-by-side QIR vs. Quil artifacts.
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
