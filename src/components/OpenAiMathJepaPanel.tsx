import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  ExternalLink,
  FileCode2,
  Loader2,
  Play,
  Search,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { AgentJepaFabricState } from '../engine/agentJepaFabric';
import type { OpenAiMathCorpusState } from '../store/simulationStore';
import { buildApiHeaders } from '../lib/authHeaders';
import { liveSseClient, type WikiResearchResponse } from '../engine/liveSseClient';

type CatalogKind = 'formalized' | 'comparator' | 'oai_modules' | 'all';

interface CatalogAreaStat {
  area: string;
  fileCount: number;
  sha: string;
}

interface CatalogRow {
  path: string;
  area: string;
  kind: 'formalized' | 'comparator' | 'oai_module' | 'lean_file';
  title: string;
  declaration?: string;
  paperUrl?: string;
  comparatorConfig?: string;
}

interface CatalogResponse {
  repo: string;
  branch: string;
  summary: {
    totalLeanFiles: number;
    areaCount: number;
    comparatorChallengeCount: number;
    oaiTopModulesCount: number;
    formalizedPapersCount: number;
    formalizedDeclarationsCount: number;
  };
  areaStats: CatalogAreaStat[];
  totalMatched: number;
  offset: number;
  limit: number;
  items: CatalogRow[];
}

interface FileArtifactResponse {
  path: string;
  area: string;
  moduleName: string;
  rawSource: string;
  lineCount: number;
  byteCount: number;
  imports: string[];
  declarations: Array<{ kind: string; name: string }>;
  sorryCount: number;
  axiomMentions: string[];
  hasComparatorHeader: boolean;
  q15TrajectoryMatrix: number[][];
  q15SignatureHex: string;
  sha256: string;
  githubUrl: string;
}

interface OpenAiMathJepaPanelProps {
  corpus: OpenAiMathCorpusState;
  fabric: AgentJepaFabricState;
  onCatalogMeta?: (totalFiles: number, areaCount: number) => void;
  onIngestBatch: (opts: {
    paths?: string[];
    area?: string;
    kind?: string;
    limit?: number;
  }) => Promise<{
    ok: boolean;
    ingestedCount: number;
    verifiedCount: number;
    sorryCount: number;
    totalDeclarations: number;
    promoted: boolean;
    generation: number;
    error?: string;
  }>;
}

const KIND_TABS: Array<{ id: CatalogKind; label: string; count: (s: CatalogResponse['summary'] | undefined) => number | undefined }> = [
  { id: 'formalized', label: 'Formalized results', count: (s) => s?.formalizedDeclarationsCount },
  { id: 'comparator', label: 'Comparator challenges', count: (s) => s?.comparatorChallengeCount },
  { id: 'oai_modules', label: 'OAI modules', count: (s) => s?.oaiTopModulesCount },
  { id: 'all', label: 'All Lean files', count: (s) => s?.totalLeanFiles },
];

function isSafeHttpsUrl(raw: string | undefined): raw is string {
  return typeof raw === 'string' && /^https:\/\/[^\s]+$/i.test(raw);
}

export const OpenAiMathJepaPanel: React.FC<OpenAiMathJepaPanelProps> = ({
  corpus,
  fabric,
  onCatalogMeta,
  onIngestBatch,
}) => {
  const [kind, setKind] = useState<CatalogKind>('formalized');
  const [area, setArea] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedQuery, setDebouncedQuery] = useState<string>('');
  const [offset, setOffset] = useState<number>(0);
  const limit = 20;

  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [catalogLoading, setCatalogLoading] = useState<boolean>(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState<CatalogRow | null>(null);
  const [fileArtifact, setFileArtifact] = useState<FileArtifactResponse | null>(null);
  const [fileLoading, setFileLoading] = useState<boolean>(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [curriculumBusy, setCurriculumBusy] = useState<boolean>(false);
  const [wikiBusy, setWikiBusy] = useState<boolean>(false);
  const [wikiResult, setWikiResult] = useState<WikiResearchResponse | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
      setOffset(0);
    }, 220);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const qs = new URLSearchParams({
        kind,
        area,
        q: debouncedQuery,
        offset: String(offset),
        limit: String(limit),
      });
      const headers = await buildApiHeaders();
      const resp = await fetch(`/api/openai-math/catalog?${qs.toString()}`, { headers });
      const json = (await resp.json()) as CatalogResponse & { error?: string };
      if (!resp.ok) {
        throw new Error(json.error || `Catalog HTTP ${resp.status}`);
      }
      setCatalog(json);
      if (json.summary) {
        onCatalogMeta?.(json.summary.totalLeanFiles, json.summary.areaCount);
      }
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Unable to load openai/math catalog');
    } finally {
      setCatalogLoading(false);
    }
  }, [kind, area, debouncedQuery, offset, onCatalogMeta]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const handleInspectFile = useCallback(async (row: CatalogRow) => {
    setSelectedPath(row.path);
    setSelectedRow(row);
    setFileLoading(true);
    setFileError(null);
    try {
      const headers = await buildApiHeaders();
      const resp = await fetch(
        `/api/openai-math/file?path=${encodeURIComponent(row.path)}`,
        { headers },
      );
      const json = (await resp.json()) as FileArtifactResponse & { error?: string };
      if (!resp.ok) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }
      setFileArtifact(json);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Failed to load Lean file source');
      setFileArtifact(null);
    } finally {
      setFileLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedPath && catalog?.items && catalog.items.length > 0) {
      void handleInspectFile(catalog.items[0]);
    }
  }, [catalog, selectedPath, handleInspectFile]);

  const handleTrainCurriculum = async () => {
    setCurriculumBusy(true);
    try {
      await onIngestBatch({ kind: 'formalized', limit: 8 });
      await onIngestBatch({ area: 'ComparatorChallenges', limit: 8 });
      await onIngestBatch({ kind: 'oai_modules', limit: 8 });
    } finally {
      setCurriculumBusy(false);
    }
  };

  const handleWikiSearch = async () => {
    if (!fileArtifact || wikiBusy) return;
    setWikiBusy(true);
    try {
      const declNames = fileArtifact.declarations
        .slice(0, 4)
        .map((d) => `${d.kind} ${d.name}`)
        .join(', ');
      const res = await liveSseClient.runWikiResearch({
        topic: `${fileArtifact.moduleName} (${fileArtifact.area})`,
        theoremContext: declNames || fileArtifact.rawSource.slice(0, 320),
      });
      setWikiResult(res);
    } finally {
      setWikiBusy(false);
    }
  };

  const totalMatched = catalog?.totalMatched ?? 0;
  const pageEnd = Math.min(totalMatched, offset + limit);
  const summary = catalog?.summary;
  const totalFilesDisplay = summary?.totalLeanFiles ?? (corpus.totalIndexedFiles > 0 ? corpus.totalIndexedFiles : null);
  const areasDisplay = summary?.areaCount ?? (corpus.totalAreasCount !== null && corpus.totalAreasCount > 0 ? corpus.totalAreasCount : null);

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#161820] p-5 space-y-5">
      {/* Header & Training Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#9499A8]">
            <BookOpen className="h-3.5 w-3.5 text-emphasis" />
            <span className="text-emphasis">github.com/openai/math (main)</span>
            <span aria-hidden="true">·</span>
            <span>Q15 Trajectory Distillation</span>
          </div>
          <h2 className="mt-1.5 font-display text-lg font-semibold text-white">
            OpenAI Math Lean 4 Formal Proof Corpus in JEPA
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#9499A8]">
            Browse {totalFilesDisplay !== null ? totalFilesDisplay.toLocaleString() : 'indexed'} Lean 4
            proof modules across {areasDisplay !== null ? areasDisplay : 'all'} domains, inspect theorem declarations and{' '}
            <code className="font-mono text-white/85">sorry</code> status live, and train the Q15
            Agent-JEPA flywheel on structural dependency trajectories.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={corpus.ingesting || curriculumBusy}
            onClick={() =>
              void onIngestBatch({
                area: area !== 'all' ? area : undefined,
                kind,
                limit: 8,
              })
            }
            className="flex items-center gap-1.5 rounded-lg bg-control px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent disabled:opacity-50 whitespace-nowrap"
          >
            {corpus.ingesting && !curriculumBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            <span>
              {area !== 'all' ? `Train JEPA on ${area} (8)` : 'Train Domain Batch (8)'}
            </span>
          </button>

          <button
            type="button"
            disabled={corpus.ingesting || curriculumBusy}
            onClick={() =>
              void onIngestBatch({
                area: area !== 'all' ? area : undefined,
                kind,
                limit: 20,
              })
            }
            className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111319] px-3 py-2 text-xs font-medium text-white transition-colors hover:border-accent/60 disabled:opacity-50 whitespace-nowrap"
          >
            <FileCode2 className="h-3.5 w-3.5 text-cyan-300" />
            <span>Deep Batch (20)</span>
          </button>

          <button
            type="button"
            disabled={corpus.ingesting || curriculumBusy}
            onClick={() => void handleTrainCurriculum()}
            className="flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20 disabled:opacity-50 whitespace-nowrap"
          >
            {curriculumBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>Train All-Domain Curriculum</span>
          </button>
        </div>
      </div>

      {/* 4-Metric Unboxed Corpus Strip */}
      <div className="grid grid-cols-2 gap-4 border-y border-white/[0.08] py-3.5 font-mono tabular-nums lg:grid-cols-4">
        <div className="min-w-0">
          <div className="text-[11px] text-[#8E8E98]">Indexed Lean 4 Corpus</div>
          <div className="mt-0.5 text-sm font-semibold text-white">
            {totalFilesDisplay !== null ? `${totalFilesDisplay.toLocaleString()} .lean files` : 'Loading index…'}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-[#9499A8]">
            {areasDisplay ?? '—'} domains · {summary?.oaiTopModulesCount !== undefined ? summary.oaiTopModulesCount.toLocaleString() : '—'} OAI modules
          </div>
        </div>

        <div className="min-w-0">
          <div className="text-[11px] text-[#8E8E98]">Ingested Into JEPA</div>
          <div className="mt-0.5 text-sm font-semibold text-cyan-300">
            {corpus.ingestedFilesCount.toLocaleString()} files trained
          </div>
          <div className="mt-0.5 truncate text-[11px] text-[#9499A8]">
            {corpus.totalDeclarationsIngested.toLocaleString()} theorems &amp; defs ·{' '}
            {corpus.trainedAreas.length} areas
          </div>
        </div>

        <div className="min-w-0">
          <div className="text-[11px] text-[#8E8E98]">Verification Hygiene</div>
          <div className="mt-0.5 text-sm font-semibold text-emerald-400">
            {corpus.verifiedFilesCount} sorry-free · {corpus.sorryFilesCount} open
          </div>
          <div className="mt-0.5 truncate text-[11px] text-[#9499A8]">
            {summary?.comparatorChallengeCount !== undefined ? summary.comparatorChallengeCount.toLocaleString() : '—'} Comparator ·{' '}
            {summary?.formalizedPapersCount !== undefined ? summary.formalizedPapersCount.toLocaleString() : '—'} papers
          </div>
        </div>

        <div className="min-w-0">
          <div className="text-[11px] text-[#8E8E98]">Agent-JEPA State</div>
          <div className="mt-0.5 text-sm font-semibold text-white">
            Gen-{fabric.generation} · {fabric.domainId}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-[#9499A8]">
            {corpus.lastSummary ?? 'Select a file or batch to distill Lean 4 proofs into Q15'}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="OpenAI Math Lean views"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-[#111319] p-1"
        >
          {KIND_TABS.map((tab) => {
            const active = kind === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setKind(tab.id);
                  setOffset(0);
                }}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active ? 'bg-control text-white' : 'text-[#9499A8] hover:text-white'
                }`}
              >
                {tab.label}
                {tab.count(summary) !== undefined ? ` (${tab.count(summary)!.toLocaleString()})` : ''}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={area}
            onChange={(e) => {
              setArea(e.target.value);
              setOffset(0);
            }}
            aria-label="Filter by mathematics domain"
            className="rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-1.5 font-mono text-xs text-white focus:border-accent focus:outline-none"
          >
            <option value="all">
              {areasDisplay !== null ? `All ${areasDisplay} Domains + Challenges` : 'All Domains + Challenges'}
            </option>
            <option value="ComparatorChallenges">
              ComparatorChallenges{summary?.comparatorChallengeCount !== undefined ? ` (${summary.comparatorChallengeCount.toLocaleString()})` : ''}
            </option>
            {(catalog?.areaStats ?? []).map((st) => (
              <option key={st.area} value={st.area}>
                {st.area} ({st.fileCount.toLocaleString()})
              </option>
            ))}
          </select>

          <div className="relative w-60 sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B6B76]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search theorems, paths, topics..."
              aria-label="Search OpenAI Math Lean files"
              className="w-full rounded-lg border border-white/[0.1] bg-[#111319] py-1.5 pl-8 pr-3 text-xs text-white placeholder-[#6B6B76] focus:border-accent focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Main Split: Indexed File Browser (5 cols) + Live Lean 4 AST & Q15 Inspector (7 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Paginated Catalog List */}
        <div className="flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#111319] lg:col-span-5">
          <div>
            <div className="flex items-center justify-between border-b border-white/[0.07] px-3.5 py-2.5 font-mono text-[11px] text-[#8E93A2] tabular-nums">
              <span>
                {catalogLoading
                  ? 'Querying index...'
                  : `${totalMatched.toLocaleString()} matching .lean modules`}
              </span>
              {totalMatched > 0 && (
                <span>
                  {offset + 1}–{pageEnd}
                </span>
              )}
            </div>

            {catalogError ? (
              <div className="p-4 text-xs text-rose-400">{catalogError}</div>
            ) : (catalog?.items ?? []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#8E93A2]">
                {catalogLoading
                  ? 'Loading OpenAI Math Lean catalog...'
                  : 'No Lean files matched your current filter.'}
              </div>
            ) : (
              <div className="max-h-[420px] divide-y divide-white/[0.05] overflow-y-auto">
                {(catalog?.items ?? []).map((item) => {
                  const isSel = selectedPath === item.path;
                  return (
                    <button
                      key={`${item.path}_${item.declaration ?? ''}`}
                      type="button"
                      onClick={() => void handleInspectFile(item)}
                      className={`w-full px-3.5 py-2.5 text-left transition-colors ${
                        isSel ? 'bg-tint' : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-medium text-white">
                          {item.title}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[#8E93A2]">
                          {item.area}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10.5px] text-[#7E8494]">
                        {item.path}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-white/[0.07] px-3.5 py-2 font-mono text-[11px] tabular-nums">
            <button
              type="button"
              disabled={offset === 0 || catalogLoading}
              onClick={() => setOffset((o) => Math.max(0, o - limit))}
              className="inline-flex items-center gap-1 rounded border border-white/[0.1] px-2.5 py-1 text-[#D4D6DF] hover:text-white disabled:opacity-40"
            >
              <ChevronLeft className="h-3 w-3" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={offset + limit >= totalMatched || catalogLoading}
              onClick={() => setOffset((o) => o + limit)}
              className="inline-flex items-center gap-1 rounded border border-white/[0.1] px-2.5 py-1 text-[#D4D6DF] hover:text-white disabled:opacity-40"
            >
              <span>Next</span>
              <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Right: Live File Viewer + Q15 Embedding + Single-File JEPA Training */}
        <div className="flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#111319] p-4 lg:col-span-7">
          {fileLoading ? (
            <div className="flex h-72 items-center justify-center gap-2 font-mono text-xs text-[#9499A8]">
              <Loader2 className="h-4 w-4 animate-spin text-emphasis" />
              <span>Fetching raw Lean 4 source from openai/math...</span>
            </div>
          ) : fileError ? (
            <div className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-4 text-xs text-rose-300">
              {fileError}
            </div>
          ) : fileArtifact ? (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.07] pb-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#9499A8]">
                    <Code2 className="h-3.5 w-3.5 text-emphasis" />
                    <span className="truncate text-white">{fileArtifact.moduleName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{fileArtifact.area}</span>
                    <span aria-hidden="true">·</span>
                    <span>{fileArtifact.lineCount} lines</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                    {fileArtifact.sorryCount === 0 ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>0 sorry (Complete Proof)</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-400">
                        <ShieldAlert className="h-3 w-3" />
                        <span>{fileArtifact.sorryCount} sorry placeholders</span>
                      </span>
                    )}
                    <span className="text-[#8E93A2]">
                      {fileArtifact.imports.length} imports · {fileArtifact.declarations.length}{' '}
                      declarations
                    </span>
                    <span className="text-cyan-300">Q15 0x{fileArtifact.q15SignatureHex}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isSafeHttpsUrl(fileArtifact.githubUrl) && (
                    <a
                      href={fileArtifact.githubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#161820] px-2.5 py-1.5 font-mono text-[11px] text-[#D4D6DF] hover:text-white whitespace-nowrap"
                    >
                      <span>GitHub</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {isSafeHttpsUrl(selectedRow?.paperUrl) && (
                    <a
                      href={selectedRow.paperUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#161820] px-2.5 py-1.5 font-mono text-[11px] text-cyan-300 hover:text-cyan-200 whitespace-nowrap"
                    >
                      <span>Paper</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={wikiBusy}
                    onClick={() => void handleWikiSearch()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] bg-[#161820] px-2.5 py-1.5 text-xs font-medium text-[#DCE0EC] hover:border-cyan-400/50 hover:text-white disabled:opacity-50 whitespace-nowrap"
                  >
                    {wikiBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <BookOpen className="h-3 w-3 text-cyan-300" />}
                    <span>Wiki Context</span>
                  </button>
                  <button
                    type="button"
                    disabled={corpus.ingesting}
                    onClick={() => void onIngestBatch({ paths: [fileArtifact.path], limit: 1 })}
                    className="inline-flex items-center gap-1.5 rounded-md bg-control px-3 py-1.5 text-xs font-medium text-white hover:bg-accent disabled:opacity-50 whitespace-nowrap"
                  >
                    <Play className="h-3 w-3" />
                    <span>Train JEPA on This File</span>
                  </button>
                </div>
              </div>

              {wikiResult && (
                <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/[0.05] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-cyan-300">
                    <span>Verified Wiki &amp; Research Hits ({wikiResult.hits.length})</span>
                    <button
                      type="button"
                      onClick={() => setWikiResult(null)}
                      className="text-[#8E94A4] hover:text-white"
                    >
                      Dismiss
                    </button>
                  </div>
                  <p className="mt-1 text-[11.5px] text-[#C8CDD8]">{wikiResult.summary}</p>
                  {wikiResult.hits.length > 0 && (
                    <div className="mt-2 space-y-1 font-mono text-[11px]">
                      {wikiResult.hits.slice(0, 3).map((hit) => (
                        <div key={hit.id} className="flex items-center justify-between gap-2 text-[#9BA1B0]">
                          <span className="truncate text-white">{hit.title}</span>
                          <span className="shrink-0 text-cyan-300">{hit.score.toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {fileArtifact.declarations.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10.5px] text-[#9499A8]">
                  <span className="text-[#6E7382]">Declarations:</span>
                  {fileArtifact.declarations.slice(0, 8).map((d, idx) => (
                    <React.Fragment key={`${d.kind}_${d.name}_${idx}`}>
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <span className="text-white/90">
                        <span className="text-cyan-300">{d.kind}</span> {d.name}
                      </span>
                    </React.Fragment>
                  ))}
                </div>
              )}

              <pre className="max-h-[300px] overflow-auto rounded-lg border border-white/[0.07] bg-[#0B0D12] p-3.5 font-mono text-[11px] leading-relaxed text-[#D8DCE8]">
                {fileArtifact.rawSource}
              </pre>
            </div>
          ) : (
            <div className="flex h-72 items-center justify-center text-xs text-[#8E93A2]">
              Select any Lean 4 module on the left to inspect source and distill Q15 trajectories.
            </div>
          )}

          {corpus.recentFiles.length > 0 && (
            <div className="mt-4 border-t border-white/[0.07] pt-3">
              <div className="mb-1.5 font-mono text-[10.5px] text-[#8E93A2]">
                Recently Distilled Into JEPA ({corpus.recentFiles.length})
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10.5px] tabular-nums">
                {corpus.recentFiles.slice(0, 8).map((rf) => (
                  <span key={rf.path} className="text-[#D4D6DF]">
                    {rf.moduleName.replace(/^OAI\./, '')}{' '}
                    <span className={rf.sorryCount === 0 ? 'text-emerald-400' : 'text-amber-400'}>
                      ({rf.declarationsCount}d)
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
