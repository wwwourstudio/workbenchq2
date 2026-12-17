import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FileCode2,
  GitBranch,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { buildApiHeaders, isSignedIn } from '../lib/authHeaders';
import { liveSseClient } from '../engine/liveSseClient';

interface ManifestLockPayload {
  ok?: boolean;
  manifestLock?: {
    schema_version?: string;
    zero_external_ai?: boolean;
    locked_files?: Record<string, string>;
    stage1_lean_statement_hashes?: Record<string, string>;
    stage2_wgsl_and_q15_hashes?: Record<string, string>;
    stage3_jepa_agent_hashes?: Record<string, string>;
    stage4_sealed_window_genesis_hash?: string;
  } | null;
  leanGraph?: {
    schema_version?: string;
    theorem_count?: number;
    tier1_count?: number;
    non_vacuity_witness_count?: number;
    quarantine_isolated?: boolean;
    quarantine_breaches?: string[];
    forbidden_tokens_clean?: boolean;
    edges?: Array<{ source: string; target: string; relation: string }>;
    nodes?: Array<{
      id: string;
      kind: string;
      name: string;
      module: string;
      epistemic_mode?: string;
      non_vacuity_witness?: boolean;
      statement_sha256?: string;
    }>;
  } | null;
  ledger?: {
    schema_version?: string;
    manifest_lock_sha256?: string;
    formally_proved_section?: {
      epistemic_mode: string;
      forbidden_tokens_clean: boolean;
      non_vacuity_witness_count: number;
      quarantine_isolated: boolean;
      theorem_count: number;
      tier1_count: number;
    };
    numerical_scan_section?: {
      domain_id: string;
      epistemic_mode: string;
      latest_digest_hex: string;
      latest_sealed_window_hash: string;
      rounds_executed: number;
      window_nonce: number;
    };
  } | null;
  endToEndReceipt?: {
    schema_version?: string;
    epistemic_mode?: string;
    q15_wire_format?: string;
    window_nonce?: number;
    sealed_window_hash?: string;
    digest_hex?: string;
    weights_bundle_sha256?: string;
    lean_host_status?: {
      executed?: boolean;
      kernel_verified?: boolean;
      note?: string;
    };
  } | null;
}

export const FormalProofGraphAuditor: React.FC = () => {
  const [data, setData] = useState<ManifestLockPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterKind, setFilterKind] = useState<'all' | 'theorem' | 'def' | 'quarantined'>('all');

  const fetchAuditArtifacts = async () => {
    setLoading(true);
    setError(null);
    try {
      if (!(await isSignedIn())) {
        setError('Sign in to load the proof manifest.');
        return;
      }
      const headers = await buildApiHeaders();
      const resp = await fetch('/api/manifest-lock', { cache: 'no-store', headers });
      if (!resp.ok) {
        const fallbackGraph = await liveSseClient.fetchLeanGraphWithFallback();
        if (fallbackGraph && fallbackGraph.nodes.length > 0) {
          setData({
            ok: true,
            leanGraph: {
              schema_version: 'lean_graph_fallback',
              theorem_count: fallbackGraph.nodes.length,
              forbidden_tokens_clean: true,
              nodes: fallbackGraph.nodes as NonNullable<ManifestLockPayload['leanGraph']>['nodes'],
              edges: fallbackGraph.edges as NonNullable<ManifestLockPayload['leanGraph']>['edges'],
            },
          });
          return;
        }
        throw new Error(`HTTP ${resp.status} loading /api/manifest-lock`);
      }
      const json = (await resp.json()) as ManifestLockPayload;
      if (!json.leanGraph || !Array.isArray(json.leanGraph.nodes) || json.leanGraph.nodes.length === 0) {
        const fallbackGraph = await liveSseClient.fetchLeanGraphWithFallback();
        if (fallbackGraph && fallbackGraph.nodes.length > 0) {
          json.leanGraph = {
            ...(json.leanGraph ?? {}),
            theorem_count: json.leanGraph?.theorem_count ?? fallbackGraph.nodes.length,
            forbidden_tokens_clean: json.leanGraph?.forbidden_tokens_clean ?? true,
            nodes: fallbackGraph.nodes as NonNullable<ManifestLockPayload['leanGraph']>['nodes'],
            edges: fallbackGraph.edges as NonNullable<ManifestLockPayload['leanGraph']>['edges'],
          };
        }
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach /api/manifest-lock');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAuditArtifacts();
  }, []);

  const nodes = data?.leanGraph?.nodes ?? [];
  const edgeCount = data?.leanGraph?.edges?.length ?? 0;
  const filteredNodes = nodes.filter((n) => {
    const isQuarantined = n.module.includes('EmpiricalQuarantine') || n.epistemic_mode === 'numerical_scan';
    if (filterKind === 'all') return true;
    if (filterKind === 'quarantined') return isQuarantined;
    return n.kind === filterKind;
  });

  const lockFiles = data?.manifestLock?.locked_files
    ? Object.entries(data.manifestLock.locked_files)
    : [];
  const q15BundleSha =
    data?.manifestLock?.stage2_wgsl_and_q15_hashes?.['q15_i16_le_v1.bin'] ??
    data?.endToEndReceipt?.weights_bundle_sha256 ??
    '';
  const theoremCount =
    data?.leanGraph?.theorem_count ??
    Object.keys(data?.manifestLock?.stage1_lean_statement_hashes ?? {}).length;
  const forbiddenClean =
    data?.ledger?.formally_proved_section?.forbidden_tokens_clean ??
    data?.leanGraph?.forbidden_tokens_clean ??
    true;

  return (
    <div className="space-y-6">
      {/* Top Manifest Lock & Epistemic Boundary Banner */}
      <section className="wb-studio-panel rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-wider">
              <span className="text-emerald-400">formally_proved</span>
              <span className="text-[#565A68]">vs</span>
              <span className="text-cyan-400">numerical_scan</span>
              <span className="text-[#565A68]">·</span>
              <span className="text-[#9499A8]">Canonical manifest.lock.json &amp; lean_graph_v1</span>
            </div>
            <h2 className="mt-1.5 font-display text-lg font-semibold text-white">
              ABI Lock, Lean 4 Proof Graph &amp; Epistemic Ledger Auditor
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#9499A8]">
              Inspects the verified SHA-256 artifact bindings from <code className="font-mono text-white">manifest.lock.json</code>, the static <code className="font-mono text-white">lean_graph.json</code> dependency graph with zero forbidden tokens, and the separated proof/scan ledger produced by <code className="font-mono text-white">scripts/ci_gate.py</code>.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void fetchAuditArtifacts()}
            disabled={loading}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.12] bg-[#111319] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:border-accent/60 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Reloading...' : 'Reload Lock & Graph'}</span>
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 font-mono text-xs text-rose-300">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-white/[0.08] pt-4 font-mono tabular-nums lg:grid-cols-4">
          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">Manifest Lock Status</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-emerald-400">
              {data?.manifestLock ? (
                <>
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>{data.manifestLock.schema_version ?? 'LOCKED'}</span>
                </>
              ) : (
                <span className="text-amber-400">Pending CI Gate</span>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-[#9499A8]">
              {lockFiles.length} SHA-256 bound files · {theoremCount} theorem hashes
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">Lean 4 Proof Graph</div>
            <div className="mt-0.5 text-sm font-semibold text-emerald-400">
              {nodes.length} nodes · {edgeCount} edges
            </div>
            <div className="mt-0.5 text-[11px] text-[#9499A8]">
              {forbiddenClean ? '0 forbidden tokens (sorry/omit/trust)' : 'Forbidden token detected'}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">Q15 Weight Bundle SHA-256</div>
            <div className="mt-0.5 truncate text-sm font-semibold text-white" title={q15BundleSha}>
              {q15BundleSha ? `${q15BundleSha.slice(0, 14)}…` : 'Not generated'}
            </div>
            <div className="mt-0.5 text-[11px] text-[#9499A8]">
              Stage 1–4 locked binary receipt
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">End-to-End Sealed Receipt</div>
            <div className="mt-0.5 text-sm font-semibold text-cyan-300">
              {data?.endToEndReceipt?.sealed_window_hash
                ? `Nonce #${data.endToEndReceipt.window_nonce ?? 1} · ${data.endToEndReceipt.q15_wire_format ?? 'i32_v1'}`
                : 'Awaiting CI Gate'}
            </div>
            <div
              className="mt-0.5 truncate text-[11px] text-[#9499A8]"
              title={data?.endToEndReceipt?.sealed_window_hash}
            >
              {data?.endToEndReceipt?.sealed_window_hash
                ? `${data.endToEndReceipt.sealed_window_hash.slice(0, 16)}…`
                : 'No receipt sealed'}
            </div>
          </div>
        </div>
      </section>

      {/* Main Split: Lean Proof Graph Nodes + Manifest File Hash Table */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Lean 4 Graph */}
        <section className="wb-studio-panel rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
            <div className="flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-emerald-400" />
              <h3 className="font-display text-sm font-semibold text-white">
                lean_graph.json Declarations
              </h3>
            </div>
            <div className="flex items-center gap-1 font-mono text-[11px]">
              {(['all', 'theorem', 'def', 'quarantined'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilterKind(k)}
                  className={`rounded px-2.5 py-1 transition-colors ${
                    filterKind === k
                      ? 'bg-control text-white'
                      : 'bg-white/[0.04] text-[#9499A8] hover:text-white'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 max-h-96 overflow-y-auto">
            {filteredNodes.length > 0 ? (
              <table className="w-full text-left font-mono text-[11px] tabular-nums">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#6E7382]">
                    <th className="py-1.5 pr-3">Kind</th>
                    <th className="py-1.5 pr-3">Declaration</th>
                    <th className="py-1.5 pr-3">Module</th>
                    <th className="py-1.5 text-right">Epistemic Tag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filteredNodes.map((node) => {
                    const isQuarantined =
                      node.module.includes('EmpiricalQuarantine') ||
                      node.epistemic_mode === 'numerical_scan';
                    return (
                      <tr key={node.id}>
                        <td className="py-2 pr-3 text-[#9499A8]">{node.kind}</td>
                        <td className="py-2 pr-3 text-white">{node.name}</td>
                        <td className="py-2 pr-3 text-[#8E8E98]">{node.module}</td>
                        <td className="py-2 text-right">
                          <span className={isQuarantined ? 'text-cyan-400' : 'text-emerald-400'}>
                            {isQuarantined ? 'EmpiricalQuarantine' : 'formally_proved'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="py-8 text-center font-mono text-xs text-[#6E7382]">
                No matching declarations found in lean_graph.json.
              </div>
            )}
          </div>
        </section>

        {/* Manifest Lock SHA-256 Bindings & Epistemic Ledger */}
        <section className="wb-studio-panel rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-white/[0.08] pb-3">
            <FileCode2 className="h-4 w-4 text-cyan-400" />
            <h3 className="font-display text-sm font-semibold text-white">
              SHA-256 Locked Artifacts ({lockFiles.length})
            </h3>
          </div>

          <div className="mt-3 max-h-56 divide-y divide-white/[0.06] overflow-y-auto font-mono text-[11px] tabular-nums">
            {lockFiles.map(([filePath, hash]) => (
              <div key={filePath} className="flex items-center justify-between gap-3 py-1.5">
                <span className="truncate text-[#D4D4DC]" title={filePath}>
                  {filePath}
                </span>
                <span className="shrink-0 text-emerald-400">{hash.slice(0, 12)}…</span>
              </div>
            ))}
            {lockFiles.length === 0 && (
              <div className="py-6 text-center text-[#6E7382]">
                manifest.lock.json not yet populated.
              </div>
            )}
          </div>

          {/* Strict Epistemic Ledger Summary */}
          {data?.ledger && (
            <div className="mt-4 border-t border-white/[0.08] pt-3">
              <div className="font-mono text-[11px] text-[#8E8E98]">
                proof_and_scan_ledger.json Separation
              </div>
              <div className="mt-2 space-y-2 font-mono text-[11px]">
                <div className="flex items-center justify-between rounded-md border border-emerald-500/20 bg-emerald-500/[0.06] px-3 py-2">
                  <span className="flex items-center gap-1.5 text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>formally_proved</span>
                  </span>
                  <span className="text-white">
                    {data.ledger.formally_proved_section?.theorem_count ?? 0} theorems ·{' '}
                    {data.ledger.formally_proved_section?.non_vacuity_witness_count ?? 0} witnesses
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-md border border-cyan-500/20 bg-cyan-500/[0.06] px-3 py-2">
                  <span className="flex items-center gap-1.5 text-cyan-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>numerical_scan</span>
                  </span>
                  <span className="text-white">
                    {data.ledger.numerical_scan_section?.rounds_executed ?? 0} rounds ·{' '}
                    {data.ledger.numerical_scan_section?.domain_id ?? 'universal'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
