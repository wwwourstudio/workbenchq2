import React, { useEffect, useMemo, useRef, useState } from 'react';
import { readReleaseKernelScores } from '../engine/kernelTests.ts';
import {
  Archive,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  Download,
  FileText,
  GitCompare,
  HelpCircle,
  Layers,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  JepaAnyModuleId,
  JepaFixCategory,
  JepaReleaseSnapshot,
  JepaReleaseTrigger,
  ModulePolicy,
  StudioModuleId,
} from '../types/workbench';
import {
  isStudioModuleId,
  jepaModuleEvolution,
  MAX_CANARY_WINDOW_SEC,
  MIN_CANARY_WINDOW_SEC,
} from '../engine/jepaModuleEvolution';
import {
  BACKEND_API_DOMAIN_IDS,
  MODULE_DISPLAY_NAMES,
  STUDIO_MODULE_IDS,
} from '../engine/jepaModuleRegistry';
import { liveSseClient, useLiveSseClient } from '../engine/liveSseClient';
import { useJepaEvolutionSnapshot } from './JepaModuleShell';
import { SleekAccordion } from './neural/NeuralUi';
import {
  StudioPanelExpandButton,
  StudioQirTelemetryModal,
} from './StudioQirTelemetryModal';
import { QuantumHeroHeader } from './QuantumHeroHeader';

const RELEASES_GUIDE_STORAGE_KEY = 'wb_releases_guide_dismissed_v1';

export interface JepaReleasesViewProps {
  onInspectModule?: (moduleId: StudioModuleId) => void;
  onNavigateModule?: (moduleId: StudioModuleId) => void;
}

type ReleasesWorkspaceMode = 'snapshots' | 'fleet';
type CategoryFilter = 'all' | JepaFixCategory | 'safety';
type StageTab = 'changelist' | 'vs_live' | 'compare_pair' | 'modules' | 'json';

const TRIGGER_LABELS: Record<JepaReleaseTrigger, string> = {
  auto_evolution: 'Auto Evolution',
  canary_auto_revert: 'Canary Auto-Revert',
  manual_backup: 'Manual Backup',
  rollback_restore: 'Restore',
  pre_restore_safety: 'Pre-Restore Safety',
  fault_recovery: 'Fault Recovery',
  imported_backup: 'Imported Backup',
};

const CATEGORY_LABELS: Record<JepaFixCategory, string> = {
  ui_ux: 'UI / UX',
  bottleneck: 'Bottleneck',
  vulnerability: 'Security',
};

function formatTimestamp(ms: number): string {
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return String(ms);
  }
}

function formatKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function downloadJsonFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parsePolicyValue(
  param: keyof ModulePolicy,
  raw: string,
): ModulePolicy[keyof ModulePolicy] {
  if (param === 'density') return raw === 'compact' ? 'compact' : 'comfortable';
  if (param === 'motionMode') return raw === 'reduced' ? 'reduced' : 'normal';
  if (param === 'collapseSecondaryPanels' || param === 'prewarmWebGpu' || param === 'strictSanitizer') {
    return raw === 'true';
  }
  return Number(raw);
}

export const JepaReleasesView: React.FC<JepaReleasesViewProps> = ({
  onInspectModule,
  onNavigateModule,
}) => {
  const snapshot = useJepaEvolutionSnapshot();
  const sse = useLiveSseClient();
  const [workspaceMode, setWorkspaceMode] = useState<ReleasesWorkspaceMode>('snapshots');
  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(RELEASES_GUIDE_STORAGE_KEY) === 'open';
    } catch {
      return false;
    }
  });
  const toggleGuide = (next: boolean) => {
    setGuideOpen(next);
    try {
      window.localStorage.setItem(RELEASES_GUIDE_STORAGE_KEY, next ? 'open' : 'closed');
    } catch {
      // ignore storage quota errors
    }
  };
  const [vaultMenuOpen, setVaultMenuOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [moduleFilter, setModuleFilter] = useState<'all' | JepaAnyModuleId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedReleaseId, setSelectedReleaseId] = useState<string | null>(
    snapshot.releases[0]?.id ?? null,
  );
  const [compareTargetId, setCompareTargetId] = useState<string | null>(
    snapshot.releases[1]?.id ?? snapshot.releases[0]?.id ?? null,
  );
  const [stageTab, setStageTab] = useState<StageTab>('changelist');
  const [backupLabel, setBackupLabel] = useState('');
  const [showBackupInput, setShowBackupInput] = useState(false);
  const [editingSummary, setEditingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState('');
  const [selectedCherryModules, setSelectedCherryModules] = useState<StudioModuleId[]>([]);
  const [serverCyclePending, setServerCyclePending] = useState(false);
  const [chainDiagnosePending, setChainDiagnosePending] = useState(false);
  const [copiedFlag, setCopiedFlag] = useState<'sha' | 'md' | 'json' | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | null
    | { kind: 'restore_full'; releaseId: string }
    | { kind: 'restore_selected'; releaseId: string }
    | { kind: 'restore_module'; releaseId: string; moduleId: StudioModuleId }
    | { kind: 'delete_release'; releaseId: string }
    | { kind: 'reset_baseline' }
  >(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [qirModalTitle, setQirModalTitle] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const vaultMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!vaultMenuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (vaultMenuRef.current && !vaultMenuRef.current.contains(ev.target as Node)) {
        setVaultMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [vaultMenuOpen]);

  const filteredReleases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snapshot.releases.filter((rel) => {
      if (categoryFilter === 'safety') {
        const isSafety =
          rel.trigger === 'pre_restore_safety' ||
          rel.trigger === 'canary_auto_revert' ||
          rel.trigger === 'fault_recovery' ||
          rel.trigger === 'rollback_restore';
        if (!isSafety) return false;
      } else if (categoryFilter !== 'all') {
        const hasCat = rel.changes.some((c) => c.category === categoryFilter);
        if (!hasCat) return false;
      }

      if (moduleFilter !== 'all') {
        const touchesMod =
          rel.changes.some((c) => c.moduleId === moduleFilter) ||
          (rel.changeCount === 0 && moduleFilter in rel.backupSnapshot);
        if (!touchesMod) return false;
      }

      if (q) {
        const hay = [
          rel.versionLabel,
          rel.summary,
          rel.integritySha256,
          TRIGGER_LABELS[rel.trigger],
          ...rel.changes.map((c) => `${c.moduleId} ${c.parameter} ${c.reason}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot.releases, categoryFilter, moduleFilter, searchQuery]);

  const selectedRelease: JepaReleaseSnapshot | null = useMemo(() => {
    if (selectedReleaseId) {
      const exact = filteredReleases.find((r) => r.id === selectedReleaseId);
      if (exact) return exact;
      const inAll = snapshot.releases.find((r) => r.id === selectedReleaseId);
      if (inAll) return inAll;
    }
    return filteredReleases[0] ?? snapshot.releases[0] ?? null;
  }, [filteredReleases, snapshot.releases, selectedReleaseId]);

  const resolvedCompareTarget: JepaReleaseSnapshot | null = useMemo(() => {
    if (!selectedRelease) return null;
    if (compareTargetId && compareTargetId !== selectedRelease.id) {
      const found = snapshot.releases.find((r) => r.id === compareTargetId);
      if (found) return found;
    }
    const fallback = snapshot.releases.find((r) => r.id !== selectedRelease.id) ?? selectedRelease;
    return fallback;
  }, [compareTargetId, selectedRelease, snapshot.releases]);

  useEffect(() => {
    setEditingSummary(false);
    setSelectedCherryModules([]);
  }, [selectedRelease?.id]);

  // Fixed stale-dependency bug: recompute whenever snapshot.modules or selectedRelease changes
  const liveDiffRows = useMemo(() => {
    if (!selectedRelease) return [];
    return jepaModuleEvolution.computeDiffAgainstLive(selectedRelease.id);
  }, [selectedRelease, snapshot.modules, snapshot.totalGenerations, snapshot.activeReleaseId]);

  const diffsByModule = useMemo(() => {
    const counts = new Map<StudioModuleId, number>();
    for (const row of liveDiffRows) {
      counts.set(row.moduleId, (counts.get(row.moduleId) ?? 0) + 1);
    }
    return counts;
  }, [liveDiffRows]);

  const pairDiff = useMemo(() => {
    if (!selectedRelease || !resolvedCompareTarget) {
      return { policyDiffs: [], weightDrifts: [] };
    }
    return jepaModuleEvolution.computeDiffBetweenReleases(
      resolvedCompareTarget.id,
      selectedRelease.id,
    );
  }, [selectedRelease, resolvedCompareTarget]);

  const ledgerStats = useMemo(() => {
    let uiUx = 0;
    let bottlenecks = 0;
    let security = 0;
    let safetyEvents = 0;
    let pinned = 0;
    for (const rel of snapshot.releases) {
      if (rel.pinned) pinned += 1;
      if (
        rel.trigger === 'canary_auto_revert' ||
        rel.trigger === 'fault_recovery' ||
        rel.trigger === 'pre_restore_safety'
      ) {
        safetyEvents += 1;
      }
      for (const c of rel.changes) {
        if (c.category === 'ui_ux') uiUx += 1;
        else if (c.category === 'bottleneck') bottlenecks += 1;
        else if (c.category === 'vulnerability') security += 1;
      }
    }
    const activeCanaries = STUDIO_MODULE_IDS.filter(
      (id) => snapshot.modules[id].canary?.active,
    ).length;
    const serverGens =
      snapshot.backendTelemetry?.domains.reduce((sum, d) => sum + d.generation, 0) ?? 0;
    return { uiUx, bottlenecks, security, safetyEvents, pinned, activeCanaries, serverGens };
  }, [snapshot.releases, snapshot.modules, snapshot.backendTelemetry]);

  const copyText = (kind: 'sha' | 'md' | 'json', text: string, successMsg: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text).then(() => {
        setCopiedFlag(kind);
        setFeedback({ tone: 'ok', text: successMsg });
        window.setTimeout(() => setCopiedFlag((c) => (c === kind ? null : c)), 1800);
      });
    }
  };

  const handleCreateBackup = (e: React.FormEvent) => {
    e.preventDefault();
    const rel = jepaModuleEvolution.createManualBackup(backupLabel);
    setSelectedReleaseId(rel.id);
    setBackupLabel('');
    setShowBackupInput(false);
    setFeedback({
      tone: 'ok',
      text: `Sealed pinned backup ${rel.versionLabel} (${rel.integritySha256.slice(0, 12)}).`,
    });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const result = jepaModuleEvolution.importBackupJson(text);
    if (!result.ok || !result.importedRelease) {
      setFeedback({ tone: 'err', text: result.error ?? 'Import failed.' });
      return;
    }
    setSelectedReleaseId(result.importedRelease.id);
    setStageTab('vs_live');
    setFeedback({
      tone: 'ok',
      text: `Imported ${result.importedRelease.versionLabel} with verified SHA-256. Review Compare vs. Live before restoring.`,
    });
  };

  const handleRunAudit = () => {
    const res = jepaModuleEvolution.runFullIntegrityAudit();
    if (res.valid) {
      setFeedback({
        tone: 'ok',
        text: `Cryptographic SHA-256 audit passed: ${res.verifiedCount}/${res.totalCount} releases & parent links verified in ${res.durationMs}ms.`,
      });
    } else {
      setFeedback({
        tone: 'err',
        text: `Integrity warning: ${res.brokenIds.length} release(s) failed SHA-256 verification.`,
      });
    }
  };

  const handleServerCycle = async () => {
    if (serverCyclePending) return;
    setServerCyclePending(true);
    const res = await jepaModuleEvolution.triggerBackendEvolutionCycle();
    setServerCyclePending(false);
    if (!res.ok) {
      setFeedback({ tone: 'err', text: res.error ?? 'Server evaluation failed.' });
    } else {
      setFeedback({
        tone: 'ok',
        text:
          res.changesCount > 0
            ? `Express JEPA recorded ${res.changesCount} new server-side autonomous change${res.changesCount === 1 ? '' : 's'}.`
            : 'Express JEPA evaluated all 11 API domains — all routes nominal within immutable security floors.',
      });
    }
  };

  const handleSync11Domains = async () => {
    if (serverCyclePending) return;
    setServerCyclePending(true);
    await Promise.all([
      jepaModuleEvolution.fetchBackendTelemetry(),
      liveSseClient.refreshAgentMissions(),
    ]);
    setServerCyclePending(false);
    setFeedback({
      tone: 'ok',
      text: 'Synchronized all 11 Express API domain telemetries & server Agent Army missions.',
    });
  };

  const handleDiagnoseChain = async () => {
    if (chainDiagnosePending) return;
    setChainDiagnosePending(true);
    const mission = await liveSseClient.createServerAgentMission({
      title: `Audit Release Hash Chain (${snapshot.chainBrokenAtId ?? 'head'})`,
      domain: 'q15_core',
      prompt: `Hash chain break flagged at release ${snapshot.chainBrokenAtId ?? 'unknown'}. Verify canonical SHA-256 parent links across ${snapshot.releases.length} snapshots.`,
      autoRun: true,
    });
    setChainDiagnosePending(false);
    setFeedback(
      mission
        ? {
            tone: 'ok',
            text: `JEPA Agent Army mission #${mission.id.slice(0, 8)} ${mission.status} — inspecting chain break ${snapshot.chainBrokenAtId ?? 'head'}.`,
          }
        : {
            tone: 'err',
            text: 'Could not reach /api/agents/missions — inspect Compare vs. Live locally.',
          },
    );
  };

  const toggleCherryModule = (modId: StudioModuleId) => {
    setSelectedCherryModules((prev) =>
      prev.includes(modId) ? prev.filter((id) => id !== modId) : [...prev, modId],
    );
  };

  // Kernel test pass rate per release, recorded on this device while each release was active.
  const kernelScores = useMemo(() => readReleaseKernelScores(), [snapshot.activeReleaseId, snapshot.releases.length]);
  const storagePct = Math.min(100, Math.round((snapshot.storageBytesUsed / 524_288) * 100));
  const selectedReleaseIdx = useMemo(
    () => (selectedRelease ? snapshot.releases.findIndex((r) => r.id === selectedRelease.id) : -1),
    [selectedRelease, snapshot.releases],
  );
  const newerRelease = selectedReleaseIdx > 0 ? snapshot.releases[selectedReleaseIdx - 1] : null;
  const olderRelease =
    selectedReleaseIdx >= 0 && selectedReleaseIdx < snapshot.releases.length - 1
      ? snapshot.releases[selectedReleaseIdx + 1]
      : null;

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleImportFile}
        className="hidden"
      />

      {/* ===================================================================== */}
      {/* BOLD EDITORIAL HERO HEADER & STAGE TABS (matches CompilerQpuView)     */}
      {/* ===================================================================== */}
      <QuantumHeroHeader
        accent="copper"
        meta={
          <>
            <span className="inline-flex items-center gap-1.5 font-mono text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-[#ff4d00]" aria-hidden="true" />
              {snapshot.releases.length} releases ({ledgerStats.pinned} pinned)
            </span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className={`font-mono ${snapshot.chainValid ? 'text-emerald-400' : 'text-rose-400'}`}>
              {snapshot.chainValid ? 'SHA-256 Verified' : 'Integrity Warning'}
            </span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono text-cyan-300">
              {snapshot.totalGenerations} gens
            </span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className={`font-mono ${snapshot.autoEvolveEnabled ? 'text-emerald-400' : 'text-amber-400'}`}>
              Auto-Evolve {snapshot.autoEvolveEnabled ? 'Active' : 'Paused'}
            </span>
          </>
        }
        title="Releases & Backups"
        subtitle="Hash-chained snapshots of every autonomous UI/UX, bottleneck, canary, and security policy update."
        actions={
          <>
            <button
              type="button"
              onClick={() => toggleGuide(!guideOpen)}
              aria-expanded={guideOpen}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                guideOpen
                  ? 'border-[#ff4d00]/50 bg-[#ff4d00]/12 text-white'
                  : 'border-white/[0.12] bg-white/[0.04] text-[#D6DAE6] hover:border-white/25 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5 text-[#ff6e30]" />
              <span>Guide</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const res = jepaModuleEvolution.runManualEvolutionCycle();
                if (res.release) {
                  setWorkspaceMode('snapshots');
                  setSelectedReleaseId(res.release.id);
                  setStageTab('changelist');
                  setFeedback({
                    tone: 'ok',
                    text: `Sealed atomic release ${res.release.versionLabel} with ${res.changesCount} verified Q15 policy calibrations.`,
                  });
                } else {
                  setFeedback({
                    tone: 'ok',
                    text: 'Evaluated all 11 studio modules — already at optimal Q15 calibration.',
                  });
                }
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-medium text-[#D6DAE6] transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-white whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5 text-cyan-300" />
              <span>Evolve All</span>
            </button>

            {/* Compact Vault Tools Popover */}
            <div ref={vaultMenuRef} className="relative z-20">
              <button
                type="button"
                aria-expanded={vaultMenuOpen}
                aria-haspopup="menu"
                onClick={() => setVaultMenuOpen((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-medium text-[#D6DAE6] transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-white whitespace-nowrap shrink-0"
              >
                <span className={`h-1.5 w-1.5 rounded-full ${snapshot.autoEvolveEnabled ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                <span>Vault Tools</span>
                <ChevronDown className="h-3.5 w-3.5 text-[#8E94A4]" />
              </button>

              {vaultMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 z-30 mt-1.5 w-56 rounded-xl border border-white/[0.12] bg-[#141720] p-1.5 shadow-2xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      jepaModuleEvolution.setGlobalAutoEvolve(!snapshot.autoEvolveEnabled);
                      setVaultMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs text-[#DCE0EA] hover:bg-white/[0.06]"
                  >
                    <span className="inline-flex items-center gap-2">
                      {snapshot.autoEvolveEnabled ? (
                        <Pause className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Play className="h-3.5 w-3.5 text-amber-400" />
                      )}
                      <span>Auto-Evolve</span>
                    </span>
                    <span className={`font-mono text-[10.5px] ${snapshot.autoEvolveEnabled ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {snapshot.autoEvolveEnabled ? 'Active' : 'Paused'}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleRunAudit();
                      setVaultMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-[#DCE0EA] hover:bg-white/[0.06]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-emphasis" />
                    <span>Verify All SHA-256</span>
                  </button>

                  <div className="my-1 border-t border-white/[0.07]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setVaultMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-[#DCE0EA] hover:bg-white/[0.06]"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#9BA1B0]" />
                    <span>Import Backup JSON</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      downloadJsonFile(
                        `workbenchq-jepa-ledger-${new Date().toISOString().slice(0, 10)}.json`,
                        jepaModuleEvolution.exportLedgerJson(),
                      );
                      setFeedback({ tone: 'ok', text: 'Exported complete hash-chained release ledger JSON.' });
                      setVaultMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-[#DCE0EA] hover:bg-white/[0.06]"
                  >
                    <Download className="h-3.5 w-3.5 text-[#9BA1B0]" />
                    <span>Export Full Ledger</span>
                  </button>

                  <div className="my-1 border-t border-white/[0.07]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setConfirmAction({ kind: 'reset_baseline' });
                      setVaultMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-rose-300 hover:bg-rose-500/10"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset All to Baseline</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setWorkspaceMode('snapshots');
                setShowBackupInput((v) => !v);
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#ff4d00] px-4 text-xs font-semibold text-white whitespace-nowrap shadow-[0_8px_24px_-10px_rgba(255,77,0,0.7)] transition-colors hover:bg-[#ff621f] shrink-0"
            >
              <Archive className="h-3.5 w-3.5" />
              <span>Create Backup</span>
            </button>
          </>
        }
        footer={
          <>
            <nav
              role="tablist"
              aria-label="Releases and Fleet workspaces"
              className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0A0C12]/80 p-1"
            >
              {(
                [
                  { id: 'snapshots', step: '01', label: 'Snapshots & Restore' },
                  { id: 'fleet', step: '02', label: 'Live Fleet & APIs' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={workspaceMode === tab.id}
                  onClick={() => setWorkspaceMode(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    workspaceMode === tab.id
                      ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                      : 'text-[#9BA1B0] hover:text-white'
                  }`}
                >
                  <span
                    className={`font-mono text-[10px] ${
                      workspaceMode === tab.id ? 'text-[#ff6e30]' : 'opacity-65'
                    }`}
                  >
                    {tab.step}
                  </span>
                  <span>{tab.label}</span>
                </button>
              ))}
            </nav>

            <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#9BA1B0]">
              <span className="hidden font-mono tabular-nums sm:inline">
                {formatKb(snapshot.storageBytesUsed)} / 512 KB · {snapshot.canaryWindowSec}s canary
              </span>
              <StudioPanelExpandButton
                compact
                onClick={() => setQirModalTitle('Releases & Backups')}
              />
            </div>
          </>
        }
        extra={
          <div
            aria-label="Ledger Health and Vault Overview"
            className="grid grid-cols-2 gap-4 border-t border-white/[0.08] pt-3 xl:grid-cols-4"
          >
            <div className="flex min-w-0 flex-col justify-between gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#8E94A4]">Hash Chain Integrity</span>
                <button
                  type="button"
                  onClick={handleRunAudit}
                  className="font-mono text-[11px] text-emphasis transition-colors hover:text-accent"
                >
                  Verify All
                </button>
              </div>
              <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                <span className={`text-sm font-semibold ${snapshot.chainValid ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {snapshot.chainValid ? 'Verified' : 'Warning'}
                </span>
                <span className="text-[11px] text-[#8E94A4]">
                  {snapshot.releases.filter((r) => r.hashVerified).length}/{snapshot.releases.length} intact
                </span>
              </div>
            </div>

            <div className="flex min-w-0 flex-col justify-between gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#8E94A4]">Backup Vault</span>
                <span
                  className="font-mono text-[11px] tabular-nums text-[#A5AAB8]"
                  title="Size of the genome and release history stored on this device. A backup file can be restored up to 512 KB."
                >
                  {formatKb(snapshot.storageBytesUsed)} · 512 KB limit
                </span>
              </div>
              <div className="space-y-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className={`h-full transition-[width] duration-300 ${
                      storagePct > 85 ? 'bg-rose-400' : storagePct > 65 ? 'bg-amber-400' : 'bg-accent-muted'
                    }`}
                    style={{ width: `${Math.max(3, storagePct)}%` }}
                  />
                </div>
                <div className="truncate font-mono text-[10.5px] text-[#858B9C]">
                  {snapshot.cloudSyncNote ?? 'Local vault active'}
                </div>
              </div>
            </div>

            <div className="flex min-w-0 flex-col justify-between gap-1.5">
              <span className="text-[11px] font-medium text-[#8E94A4]">Recorded Ledger Repairs</span>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-mono text-xs tabular-nums">
                <span className="text-cyan-300">{ledgerStats.uiUx} UI</span>
                <span className="text-[#565C6E]">·</span>
                <span className="text-amber-300">{ledgerStats.bottlenecks} Perf</span>
                <span className="text-[#565C6E]">·</span>
                <span className="text-rose-300">{ledgerStats.security} Sec</span>
                <span className="text-[#565C6E]">·</span>
                <span className="text-[#B4BAC8]">{ledgerStats.safetyEvents} Safety</span>
              </div>
            </div>

            <div className="flex min-w-0 flex-col justify-between gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#8E94A4]">Canary Auto-Revert</span>
                <span className="font-mono text-xs font-semibold tabular-nums text-emphasis">
                  {snapshot.canaryWindowSec}s
                </span>
              </div>
              <div className="space-y-1">
                <input
                  type="range"
                  aria-label="Canary auto-revert timeout in seconds"
                  min={MIN_CANARY_WINDOW_SEC}
                  max={MAX_CANARY_WINDOW_SEC}
                  step={1}
                  value={snapshot.canaryWindowSec}
                  onChange={(e) => {
                    jepaModuleEvolution.setCanaryWindowSec(Number(e.target.value));
                  }}
                  className="h-1.5 w-full cursor-pointer accent-accent-muted"
                />
                <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums text-[#7E8494]">
                  <span>{MIN_CANARY_WINDOW_SEC}s</span>
                  <span className="text-[#A5AAB8]">
                    {snapshot.totalGenerations} gens ·{' '}
                    {ledgerStats.activeCanaries > 0
                      ? `${ledgerStats.activeCanaries} canary`
                      : `${ledgerStats.serverGens} API gens`}
                  </span>
                  <span>{MAX_CANARY_WINDOW_SEC}s</span>
                </div>
              </div>
            </div>
          </div>
        }
      />

      {/* ===================================================================== */}
      {/* COMPACT GLASSMORPHIC EXPANDABLE GUIDE (matches CompilerQpuView)       */}
      {/* ===================================================================== */}
      <section
        aria-label="Releases and backups workflow guide"
        className={`wb-guide-glass ${guideOpen ? 'wb-guide-glass--expanded' : ''}`}
      >
        <div aria-hidden="true" className="wb-guide-blur-a" />
        <div aria-hidden="true" className="wb-guide-blur-b" />

        <button
          type="button"
          onClick={() => toggleGuide(!guideOpen)}
          aria-expanded={guideOpen}
          className="relative z-10 flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.02]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#ff4d00]/35 bg-[#ff4d00]/15 text-[#ff6e30]">
              <BookOpen className="h-3.5 w-3.5" />
            </span>
            <span className="truncate font-display text-xs font-semibold text-white sm:text-[13px]">
              How to use Releases &amp; Backups
            </span>
            <span className="hidden truncate font-mono text-[11px] text-[#8E95A6] md:inline">
              · 4-step workflow &amp; quick recipes
            </span>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-[#B6BCCB]">
            <span className="hidden sm:inline">{guideOpen ? 'Collapse' : 'Expand'}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-[#ff6e30] transition-transform duration-200 ${
                guideOpen ? 'rotate-180' : ''
              }`}
            />
          </span>
        </button>

        <div className={`wb-guide-collapse relative z-10 ${guideOpen ? 'wb-guide-collapse--open' : ''}`}>
          <div>
            <div className="space-y-3 border-t border-white/[0.08] px-4 pb-3.5 pt-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceMode('snapshots');
                    setShowBackupInput(true);
                  }}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-[#ff4d00]/40 hover:bg-[#131620]"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#ff6e30] tabular-nums">01</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Create Backup</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Seal a pinned SHA-256 snapshot of all 11 modules.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceMode('snapshots');
                    setStageTab('vs_live');
                  }}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-cyan-400/40 hover:bg-[#131620]"
                >
                  <span className="font-mono text-[11px] font-semibold text-cyan-300 tabular-nums">02</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Compare &amp; Diff</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Inspect policy diffs vs. live or cherry-pick restore.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleRunAudit}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-emerald-400/40 hover:bg-[#131620]"
                >
                  <span className="font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">03</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Verify Chain</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Audit every SHA-256 hash and parent link.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setWorkspaceMode('fleet')}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-white/25 hover:bg-[#131620]"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#D4D4DC] tabular-nums">04</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Live Fleet</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Monitor Express JEPA cycles &amp; canary policies.</div>
                  </div>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-mono text-[10.5px] text-[#7D8496]">Recipes:</span>
                <button
                  type="button"
                  onClick={handleRunAudit}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-[#ff4d00]/55 hover:text-white"
                >
                  <ShieldCheck className="h-3 w-3 text-[#ff6e30]" />
                  <span>Verify All SHA-256</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    downloadJsonFile(
                      `workbenchq-jepa-ledger-${new Date().toISOString().slice(0, 10)}.json`,
                      jepaModuleEvolution.exportLedgerJson(),
                    );
                    setFeedback({ tone: 'ok', text: 'Exported complete hash-chained release ledger JSON.' });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-cyan-400/50 hover:text-white"
                >
                  <Download className="h-3 w-3 text-cyan-300" />
                  <span>Export Full Ledger</span>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-emerald-400/50 hover:text-white"
                >
                  <Upload className="h-3 w-3 text-emerald-400" />
                  <span>Import Backup JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => setWorkspaceMode('fleet')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-white/30 hover:text-white"
                >
                  <Cpu className="h-3 w-3 text-[#B6BCCB]" />
                  <span>Open Live Fleet</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Inline Baseline Reset Confirmation Banner */}
      {confirmAction?.kind === 'reset_baseline' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/[0.08] px-4 py-3 text-xs text-rose-200">
          <span>
            Reset all 11 studio modules to baseline defaults? A safety backup of your current state is automatically sealed first.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const rel = jepaModuleEvolution.resetAllModulesToBaseline();
                setSelectedReleaseId(rel.id);
                setWorkspaceMode('snapshots');
                setConfirmAction(null);
                setFeedback({
                  tone: 'ok',
                  text: `Reset all 11 modules to baseline defaults (${rel.versionLabel}). A safety backup was saved automatically.`,
                });
              }}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
            >
              Confirm Baseline Reset
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction(null)}
              className="rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs text-[#D6DAE4] hover:text-white"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Inline Create Backup Form */}
      {showBackupInput && (
        <form
          onSubmit={handleCreateBackup}
          className="flex flex-col gap-2 rounded-xl border border-white/[0.1] bg-[#181A21] p-3.5 sm:flex-row sm:items-center"
        >
          <input
            type="text"
            value={backupLabel}
            onChange={(e) => setBackupLabel(e.target.value)}
            maxLength={140}
            placeholder="Optional milestone label (e.g., Pre-QAOA sweep calibrated snapshot)"
            className="flex-1 rounded-lg border border-white/[0.1] bg-[#111318] px-3 py-2 text-xs text-white placeholder-[#6D7384] focus:border-accent focus:outline-none"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="rounded-lg bg-control px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent whitespace-nowrap"
            >
              Seal Pinned Backup
            </button>
            <button
              type="button"
              onClick={() => setShowBackupInput(false)}
              className="rounded-lg border border-white/[0.1] px-3 py-2 text-xs text-[#A5AAB8] hover:text-white"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Integrity Warning & 1-Click JEPA Chain Diagnostics */}
      {!snapshot.chainValid && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/[0.08] px-4 py-3 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
            <span>
              SHA-256 parent chain integrity mismatch{snapshot.chainBrokenAtId ? ` near release ${snapshot.chainBrokenAtId.slice(0, 12)}` : ''}. Dispatch JEPA diagnostics or run a local re-audit.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={chainDiagnosePending}
              onClick={() => void handleDiagnoseChain()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#ff4d00] px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#ff621f] disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{chainDiagnosePending ? 'Diagnosing...' : 'JEPA Diagnose Chain'}</span>
            </button>
            <button
              type="button"
              onClick={handleRunAudit}
              className="rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs text-[#D6DAE4] hover:text-white whitespace-nowrap"
            >
              Verify All
            </button>
          </div>
        </div>
      )}

      {/* Status Notices */}
      {(feedback || snapshot.storageNotice) && (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs ${
            feedback?.tone === 'err'
              ? 'border-rose-500/30 bg-rose-500/[0.08] text-rose-300'
              : 'border-emerald-500/25 bg-emerald-500/[0.07] text-emerald-300'
          }`}
        >
          <span>{feedback?.text ?? snapshot.storageNotice}</span>
          {feedback && (
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="shrink-0 font-mono text-[11px] opacity-75 hover:opacity-100"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* WORKSPACE 1: SNAPSHOTS & RESTORE                                      */}
      {/* ===================================================================== */}
      {workspaceMode === 'snapshots' && (
        <div className="space-y-4">
          {/* Compact Filter & Search Bar */}
          <div className="flex flex-col gap-2.5 rounded-xl border border-white/[0.08] bg-[#161820] px-3 py-2.5 md:flex-row md:items-center md:justify-between">
            <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto font-mono text-xs">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'ui_ux', label: 'UI / UX' },
                  { id: 'bottleneck', label: 'Bottlenecks' },
                  { id: 'vulnerability', label: 'Security' },
                  { id: 'safety', label: 'Safety' },
                ] as Array<{ id: CategoryFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    categoryFilter === tab.id
                      ? 'bg-white/[0.12] text-white'
                      : 'text-[#8D93A3] hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
              <select
                aria-label="Filter releases by module"
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value as 'all' | JepaAnyModuleId)}
                className="min-h-[38px] sm:min-h-0 w-full sm:w-auto rounded-lg border border-white/[0.1] bg-[#111318] px-2.5 py-1.5 text-xs text-[#DCE0EA] focus:border-accent focus:outline-none"
              >
                <option value="all">All Modules &amp; APIs</option>
                {STUDIO_MODULE_IDS.map((id) => (
                  <option key={id} value={id}>
                    {MODULE_DISPLAY_NAMES[id]}
                  </option>
                ))}
                {BACKEND_API_DOMAIN_IDS.map((id) => (
                  <option key={id} value={id}>
                    {MODULE_DISPLAY_NAMES[id]}
                  </option>
                ))}
              </select>

              <div className="relative w-full sm:w-auto">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F7586]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search version, hash, param..."
                  className="min-h-[38px] sm:min-h-0 w-full sm:w-52 rounded-lg border border-white/[0.1] bg-[#111318] py-1.5 pl-8 pr-3 text-xs text-white placeholder-[#6D7384] focus:border-accent focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Asymmetric Two-Column Precision Workspace */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Column: Automatic Release & Backup Timeline */}
            <section
              aria-label="Automatic Release Timeline"
              className="wb-studio-panel lg:col-span-5 flex flex-col rounded-xl border border-white/[0.085] bg-[#181A21]/92"
            >
          <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
            <h2 className="text-xs font-semibold text-[#D6DAE4]">
              Release &amp; Backup Timeline
            </h2>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] tabular-nums text-[#7E8494]">
                {filteredReleases.length} shown
              </span>
              <StudioPanelExpandButton
                compact
                label="QIR"
                onClick={() => setQirModalTitle('Release & Backup Timeline')}
              />
            </div>
          </div>

          <div className="max-h-[300px] lg:max-h-[720px] divide-y divide-white/[0.06] overflow-y-auto">
            {filteredReleases.length === 0 ? (
              <div className="px-4 py-12 text-center space-y-2">
                <p className="text-xs text-[#888E9F]">No releases match the current filter.</p>
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all');
                    setModuleFilter('all');
                    setSearchQuery('');
                  }}
                  className="font-mono text-[11px] text-emphasis hover:text-accent"
                >
                  Clear all filters
                </button>
              </div>
            ) : (
              filteredReleases.map((rel) => {
                const isSelected = selectedRelease?.id === rel.id;
                const isActive = snapshot.activeReleaseId === rel.id;
                return (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => {
                      setSelectedReleaseId(rel.id);
                      setConfirmAction(null);
                    }}
                    className={`w-full px-4 py-3.5 text-left transition-colors ${
                      isSelected
                        ? 'bg-white/[0.07] ring-1 ring-inset ring-line-strong'
                        : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-white">{rel.versionLabel}</span>
                        <span className="text-[#565C6E]">·</span>
                        <span className="truncate text-[11px] text-[#8A90A0]">
                          {TRIGGER_LABELS[rel.trigger]}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[11px]">
                        {rel.pinned && <span className="text-amber-400">Pinned</span>}
                        {isActive && <span className="text-emerald-400">Active</span>}
                        {rel.status === 'auto_reverted' && (
                          <span className="text-rose-400">Auto-Reverted</span>
                        )}
                      </div>
                    </div>

                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#CFD4E0]">
                      {rel.summary}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums text-[#757B8C]">
                      <span>{formatTimestamp(rel.createdAtMs)}</span>
                      <span>
                        {kernelScores[rel.id] && (
                          <span
                            className="mr-1.5 text-[#A5AAB8]"
                            title="Solved kernels this release's live model reproduced when it was active (Neural Engine › Guardrails › Kernel tests)"
                          >
                            {kernelScores[rel.id].passed}/{kernelScores[rel.id].total} kernels ·
                          </span>
                        )}
                        {rel.changeCount} {rel.changeCount === 1 ? 'change' : 'changes'} ·{' '}
                        {rel.integritySha256.slice(0, 8)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Column: Transparent Diff, Comparison & Restore Stage */}
        <section
          aria-label="Release Diff and Restore Stage"
          className="wb-studio-panel lg:col-span-7 flex flex-col rounded-xl border border-white/[0.085] bg-[#181A21]/92"
        >
          {!selectedRelease ? (
            <div className="flex flex-1 items-center justify-center p-10 text-sm text-[#8E94A4]">
              Select a release from the timeline to inspect its changelist and backup snapshot.
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-white/[0.08]">
              {/* Selected Release Header & Actions */}
              <div className="p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
                      <span className="text-base font-semibold text-white">
                        {selectedRelease.versionLabel}
                      </span>
                      <span className="text-[#565C6E]">·</span>
                      <span className="text-[#9FA5B4]">{TRIGGER_LABELS[selectedRelease.trigger]}</span>
                      <span className="text-[#565C6E]">·</span>
                      <span className={selectedRelease.hashVerified ? 'text-emerald-400' : 'text-rose-400'}>
                        {selectedRelease.hashVerified ? 'SHA-256 Verified' : 'Hash Mismatch'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {/* Compact Parent-Child Lineage Stepper */}
                      <div className="inline-flex items-center rounded-md border border-white/[0.09] bg-[#111318] font-mono text-[10.5px]">
                        <button
                          type="button"
                          disabled={!olderRelease}
                          onClick={() => {
                            if (olderRelease) {
                              setSelectedReleaseId(olderRelease.id);
                              setConfirmAction(null);
                            }
                          }}
                          title={olderRelease ? `Jump to parent ${olderRelease.versionLabel}` : 'Oldest snapshot'}
                          className="inline-flex items-center gap-0.5 px-2 py-1 text-[#AEB4C2] hover:text-white disabled:opacity-30"
                        >
                          <ChevronLeft className="h-3 w-3" />
                          <span>Parent</span>
                        </button>
                        <span className="h-3.5 w-px bg-white/[0.08]" aria-hidden="true" />
                        <button
                          type="button"
                          disabled={!newerRelease}
                          onClick={() => {
                            if (newerRelease) {
                              setSelectedReleaseId(newerRelease.id);
                              setConfirmAction(null);
                            }
                          }}
                          title={newerRelease ? `Jump to child ${newerRelease.versionLabel}` : 'Latest snapshot'}
                          className="inline-flex items-center gap-0.5 px-2 py-1 text-[#AEB4C2] hover:text-white disabled:opacity-30"
                        >
                          <span>Next</span>
                          <ChevronRight className="h-3 w-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          copyText(
                            'sha',
                            selectedRelease.integritySha256,
                            `Copied full SHA-256 digest for ${selectedRelease.versionLabel}.`,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-white/[0.09] bg-[#111318] px-2 py-1 font-mono text-[10.5px] text-[#AEB4C2] transition-colors hover:border-white/[0.2] hover:text-white"
                      >
                        {copiedFlag === 'sha' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        SHA
                      </button>
                      <StudioPanelExpandButton
                        compact
                        label="QIR"
                        onClick={() => setQirModalTitle(`Release ${selectedRelease.versionLabel}`)}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          copyText(
                            'md',
                            jepaModuleEvolution.exportReleaseMarkdown(selectedRelease.id),
                            `Copied Markdown release notes for ${selectedRelease.versionLabel}.`,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-white/[0.09] bg-[#111318] px-2 py-1 font-mono text-[10.5px] text-[#AEB4C2] transition-colors hover:border-white/[0.2] hover:text-white"
                      >
                        {copiedFlag === 'md' ? <Check className="h-3 w-3 text-emerald-400" /> : <FileText className="h-3 w-3" />}
                        Copy MD
                      </button>
                    </div>
                  </div>

                  {/* Editable Summary Note */}
                  {editingSummary ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (jepaModuleEvolution.updateReleaseSummary(selectedRelease.id, summaryDraft)) {
                          setFeedback({ tone: 'ok', text: `Updated annotation for ${selectedRelease.versionLabel} (SHA-256 unchanged).` });
                        }
                        setEditingSummary(false);
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={summaryDraft}
                        onChange={(e) => setSummaryDraft(e.target.value)}
                        maxLength={180}
                        autoFocus
                        className="flex-1 rounded-lg border border-line-strong bg-[#111318] px-2.5 py-1.5 text-xs text-white focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-md bg-control px-2.5 py-1.5 text-xs font-semibold text-white"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingSummary(false)}
                        className="rounded-md border border-white/[0.1] px-2 py-1.5 text-xs text-[#9EA4B3]"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm leading-relaxed text-[#DCE0EA]">
                        {selectedRelease.summary}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSummaryDraft(selectedRelease.summary);
                          setEditingSummary(true);
                        }}
                        title="Annotate release note"
                        aria-label="Edit release annotation"
                        className="mt-0.5 shrink-0 rounded p-1 text-[#787E8F] transition-colors hover:bg-white/[0.06] hover:text-white"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums text-[#787E8F]">
                    <span>Sealed {formatTimestamp(selectedRelease.createdAtMs)}</span>
                    <span className="text-[#565C6E]">·</span>
                    <span>
                      Digest <span className="text-[#AEB4C2]">{selectedRelease.integritySha256.slice(0, 16)}</span>
                    </span>
                    <span className="text-[#565C6E]">·</span>
                    <span>
                      Parent <span className="text-[#AEB4C2]">{selectedRelease.parentSha256.slice(0, 12)}</span>
                    </span>
                  </div>
                </div>

                {/* Primary Release Action Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  {confirmAction?.kind === 'restore_full' &&
                  confirmAction.releaseId === selectedRelease.id ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line-strong bg-tint px-3 py-2">
                      <span className="text-xs text-[#F1C7B0]">
                        Saves a pre-restore safety backup, then updates{' '}
                        <strong>{liveDiffRows.length}</strong> differing{' '}
                        {liveDiffRows.length === 1 ? 'policy' : 'policies'} across all 11 modules:
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const res = jepaModuleEvolution.restoreFullRelease(selectedRelease.id);
                          setConfirmAction(null);
                          if (res.ok && res.restoredRelease) {
                            setSelectedReleaseId(res.restoredRelease.id);
                            setFeedback({
                              tone: 'ok',
                              text: `Restored full workspace from ${selectedRelease.versionLabel}. Safety backup saved automatically.`,
                            });
                          } else {
                            setFeedback({ tone: 'err', text: res.error ?? 'Restore failed.' });
                          }
                        }}
                        className="rounded-md bg-control px-2.5 py-1 text-xs font-semibold text-white hover:bg-accent"
                      >
                        Confirm Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction(null)}
                        className="rounded-md border border-white/[0.12] px-2 py-1 text-xs text-[#D6DAE4] hover:text-white"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!selectedRelease.hashVerified}
                      onClick={() =>
                        setConfirmAction({ kind: 'restore_full', releaseId: selectedRelease.id })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-control px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restore Full Release
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => jepaModuleEvolution.togglePinRelease(selectedRelease.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.11] bg-[#111318] px-3 py-2 text-xs font-medium text-[#D6DAE4] transition-colors hover:border-white/[0.22] hover:text-white whitespace-nowrap"
                  >
                    {selectedRelease.pinned ? (
                      <>
                        <PinOff className="h-3.5 w-3.5 text-amber-400" />
                        Unpin
                      </>
                    ) : (
                      <>
                        <Pin className="h-3.5 w-3.5" />
                        Pin Milestone
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      downloadJsonFile(
                        `workbenchq-backup-${selectedRelease.versionLabel}.json`,
                        jepaModuleEvolution.exportLedgerJson(selectedRelease.id),
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.11] bg-[#111318] px-3 py-2 text-xs font-medium text-[#D6DAE4] transition-colors hover:border-white/[0.22] hover:text-white whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download JSON
                  </button>

                  {confirmAction?.kind === 'delete_release' &&
                  confirmAction.releaseId === selectedRelease.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const res = jepaModuleEvolution.deleteUnpinnedRelease(selectedRelease.id);
                          setConfirmAction(null);
                          if (res.ok) {
                            setSelectedReleaseId(null);
                            setFeedback({ tone: 'ok', text: `Deleted unpinned release ${selectedRelease.versionLabel}.` });
                          } else {
                            setFeedback({ tone: 'err', text: res.error ?? 'Delete failed.' });
                          }
                        }}
                        className="rounded-lg bg-rose-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction(null)}
                        className="rounded-lg border border-white/[0.1] px-2 py-2 text-xs text-[#A5AAB8] hover:text-white"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={
                        selectedRelease.pinned || selectedRelease.id === snapshot.activeReleaseId
                      }
                      title={
                        selectedRelease.pinned
                          ? 'Unpin this backup before deleting'
                          : selectedRelease.id === snapshot.activeReleaseId
                          ? 'Active release cannot be deleted'
                          : 'Delete unpinned backup'
                      }
                      onClick={() =>
                        setConfirmAction({ kind: 'delete_release', releaseId: selectedRelease.id })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#111318] px-3 py-2 text-xs text-[#9EA4B3] transition-colors hover:border-rose-500/40 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-35 whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  )}
                </div>
              </div>

              {/* 5-Mode Inspection & Selective Restore Stage */}
              <div className="p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
                  <div className="no-scrollbar flex flex-nowrap items-center gap-4 overflow-x-auto text-xs font-medium">
                    <button
                      type="button"
                      onClick={() => setStageTab('changelist')}
                      className={`border-b-2 pb-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        stageTab === 'changelist'
                          ? 'border-line-strong text-white'
                          : 'border-transparent text-[#8D93A3] hover:text-white'
                      }`}
                    >
                      Changelist ({selectedRelease.changes.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setStageTab('vs_live')}
                      className={`inline-flex items-center gap-1.5 border-b-2 pb-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        stageTab === 'vs_live'
                          ? 'border-line-strong text-white'
                          : 'border-transparent text-[#8D93A3] hover:text-white'
                      }`}
                    >
                      <GitCompare className="h-3.5 w-3.5" />
                      vs. Live ({liveDiffRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setStageTab('compare_pair')}
                      className={`border-b-2 pb-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        stageTab === 'compare_pair'
                          ? 'border-line-strong text-white'
                          : 'border-transparent text-[#8D93A3] hover:text-white'
                      }`}
                    >
                      Compare
                    </button>
                    <button
                      type="button"
                      onClick={() => setStageTab('modules')}
                      className={`inline-flex items-center gap-1 border-b-2 pb-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        stageTab === 'modules'
                          ? 'border-line-strong text-white'
                          : 'border-transparent text-[#8D93A3] hover:text-white'
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      Restore Modules ({STUDIO_MODULE_IDS.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setStageTab('json')}
                      className={`inline-flex items-center gap-1 border-b-2 pb-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        stageTab === 'json'
                          ? 'border-line-strong text-white'
                          : 'border-transparent text-[#8D93A3] hover:text-white'
                      }`}
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      JSON
                    </button>
                  </div>

                  <div className="flex items-center gap-3 font-mono text-[11px]">
                    <span className={selectedRelease.ibpVerified ? 'text-emerald-400' : 'text-rose-400'}>
                      IBP {selectedRelease.ibpVerified ? 'Verified' : 'Failed'}
                    </span>
                    <span className={selectedRelease.freivaldsPassed ? 'text-emerald-400' : 'text-rose-400'}>
                      Freivalds {selectedRelease.freivaldsPassed ? 'Pass' : 'Fail'}
                    </span>
                  </div>
                </div>

                {/* Tab 1: Release Changelist */}
                {stageTab === 'changelist' && (
                  selectedRelease.changes.length === 0 ? (
                    <div className="rounded-lg border border-white/[0.07] bg-[#111318] px-4 py-4 text-xs leading-relaxed text-[#959BA9]">
                      Point-in-time checkpoint backup containing frozen Q15 weights and active policies for all 11 studio modules (no inline delta mutations). Switch to <strong className="text-white">vs. Live</strong> or <strong className="text-white">Release Diff</strong> to inspect exact differences.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#111318]">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-white/[0.08] font-mono text-[10.5px] text-[#787E8F]">
                            <th className="px-3 py-2 font-medium">Module</th>
                            <th className="px-3 py-2 font-medium">Category</th>
                            <th className="px-3 py-2 font-medium">Parameter</th>
                            <th className="px-3 py-2 font-medium">Before → After</th>
                            <th className="px-3 py-2 font-medium">Delta</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {selectedRelease.changes.map((c, i) => (
                            <tr key={`${c.moduleId}_${c.parameter}_${i}`} className="align-top hover:bg-white/[0.02]">
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                {onInspectModule && isStudioModuleId(c.moduleId) ? (
                                  <button
                                    type="button"
                                    onClick={() => onInspectModule(c.moduleId as StudioModuleId)}
                                    className="font-medium text-white underline-offset-2 hover:text-accent hover:underline"
                                  >
                                    {MODULE_DISPLAY_NAMES[c.moduleId]}
                                  </button>
                                ) : (
                                  <span className="font-medium text-white">
                                    {MODULE_DISPLAY_NAMES[c.moduleId]}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 font-mono text-[11px] whitespace-nowrap">
                                <span
                                  className={
                                    c.category === 'vulnerability'
                                      ? 'text-rose-400'
                                      : c.category === 'bottleneck'
                                      ? 'text-amber-300'
                                      : 'text-cyan-300'
                                  }
                                >
                                  {CATEGORY_LABELS[c.category]}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 font-mono text-[11px] text-[#CBD0DC]">
                                <div>{c.parameter}</div>
                                <div className="mt-0.5 font-sans text-[11px] text-[#83899B] max-w-xs">
                                  {c.reason}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 font-mono text-[11px] tabular-nums whitespace-nowrap">
                                <span className="text-[#8E94A4]">{c.beforeValue}</span>
                                <span className="mx-1.5 text-emphasis">→</span>
                                <span className="text-white">{c.afterValue}</span>
                              </td>
                              <td className="px-3 py-2.5 font-mono text-[11px] tabular-nums text-[#9FA5B4] whitespace-nowrap">
                                {c.measuredDelta}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                )}

                {/* Tab 2: Compare vs. Live with 1-click Single Parameter Revert */}
                {stageTab === 'vs_live' && (
                  liveDiffRows.length === 0 ? (
                    <div className="flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-4 py-3.5 text-xs text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      Current live workspace policies match {selectedRelease.versionLabel} identically.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#111318]">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-white/[0.08] font-mono text-[10.5px] text-[#787E8F]">
                            <th className="px-3 py-2 font-medium">Module</th>
                            <th className="px-3 py-2 font-medium">Parameter</th>
                            <th className="px-3 py-2 font-medium">Live Now → In {selectedRelease.versionLabel}</th>
                            <th className="px-3 py-2 text-right font-medium">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06] font-mono text-[11px] tabular-nums">
                          {liveDiffRows.map((row, idx) => (
                            <tr key={`${row.moduleId}_${row.parameter}_${idx}`} className="hover:bg-white/[0.02]">
                              <td className="px-3 py-2 font-sans text-xs text-white whitespace-nowrap">
                                {MODULE_DISPLAY_NAMES[row.moduleId]}
                              </td>
                              <td className="px-3 py-2 text-[#A7ADBC] whitespace-nowrap">{row.parameter}</td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span className="text-amber-300">{row.liveValue}</span>
                                <span className="mx-1.5 text-emphasis">→</span>
                                <span className="text-emerald-300">{row.releaseValue}</span>
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={!selectedRelease.hashVerified}
                                  onClick={() => {
                                    const parsedVal = parsePolicyValue(row.parameter, row.releaseValue);
                                    const res = jepaModuleEvolution.updateModulePolicy(
                                      row.moduleId,
                                      { [row.parameter]: parsedVal } as Partial<ModulePolicy>,
                                      `Reverted ${row.parameter} to ${selectedRelease.versionLabel} value (${row.releaseValue}).`,
                                    );
                                    if (res.ok) {
                                      setFeedback({
                                        tone: 'ok',
                                        text: `Applied ${row.parameter}=${row.releaseValue} to ${MODULE_DISPLAY_NAMES[row.moduleId]}.`,
                                      });
                                    }
                                  }}
                                  className="text-[11px] text-emphasis transition-colors hover:text-accent disabled:opacity-40"
                                >
                                  Apply Value
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                )}

                {/* Tab 3: Release vs. Release Pair Diff (Policies + Q15 Weight Drift) */}
                {stageTab === 'compare_pair' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#111318] px-3 py-2 text-xs">
                      <span className="text-[#9EA4B3]">
                        Comparing base snapshot against <strong className="font-mono text-white">{selectedRelease.versionLabel}</strong>
                      </span>
                      <select
                        aria-label="Choose comparison baseline release"
                        value={resolvedCompareTarget?.id ?? ''}
                        onChange={(e) => setCompareTargetId(e.target.value)}
                        className="rounded-md border border-white/[0.12] bg-[#181A21] px-2.5 py-1 font-mono text-[11px] text-white focus:border-accent focus:outline-none"
                      >
                        {snapshot.releases.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.versionLabel} · {TRIGGER_LABELS[r.trigger]}
                          </option>
                        ))}
                      </select>
                    </div>

                    {pairDiff.policyDiffs.length === 0 && pairDiff.weightDrifts.length === 0 ? (
                      <div className="rounded-lg border border-white/[0.07] bg-[#111318] px-4 py-4 text-xs text-[#959BA9]">
                        No policy or Q15 neural weight divergence between{' '}
                        <span className="font-mono text-white">{resolvedCompareTarget?.versionLabel}</span> and{' '}
                        <span className="font-mono text-white">{selectedRelease.versionLabel}</span>.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {pairDiff.policyDiffs.length > 0 && (
                          <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#111318]">
                            <table className="w-full text-left text-xs">
                              <thead>
                                <tr className="border-b border-white/[0.08] font-mono text-[10.5px] text-[#787E8F]">
                                  <th className="px-3 py-2 font-medium">Module</th>
                                  <th className="px-3 py-2 font-medium">Policy</th>
                                  <th className="px-3 py-2 font-medium">
                                    {resolvedCompareTarget?.versionLabel} → {selectedRelease.versionLabel}
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/[0.06] font-mono text-[11px] tabular-nums">
                                {pairDiff.policyDiffs.map((d, idx) => (
                                  <tr key={`${d.moduleId}_${d.parameter}_${idx}`}>
                                    <td className="px-3 py-2 font-sans text-xs text-white">
                                      {MODULE_DISPLAY_NAMES[d.moduleId]}
                                    </td>
                                    <td className="px-3 py-2 text-[#A7ADBC]">{d.parameter}</td>
                                    <td className="px-3 py-2">
                                      <span className="text-[#8E94A4]">{d.valueA}</span>
                                      <span className="mx-1.5 text-emphasis">→</span>
                                      <span className="text-white">{d.valueB}</span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {pairDiff.weightDrifts.length > 0 && (
                          <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#111318]">
                            <table className="w-full text-left text-xs">
                              <thead>
                                <tr className="border-b border-white/[0.08] font-mono text-[10.5px] text-[#787E8F]">
                                  <th className="px-3 py-2 font-medium">Q15 Genome Drift</th>
                                  <th className="px-3 py-2 font-medium">Gen</th>
                                  <th className="px-3 py-2 text-right font-medium">L1 Weight Δ (Q15)</th>
                                  <th className="px-3 py-2 text-right font-medium">Max Dim Δ</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/[0.06] font-mono text-[11px] tabular-nums">
                                {pairDiff.weightDrifts.map((w) => (
                                  <tr key={w.moduleId}>
                                    <td className="px-3 py-2 font-sans text-xs text-white">
                                      {MODULE_DISPLAY_NAMES[w.moduleId]}
                                    </td>
                                    <td className="px-3 py-2 text-[#A7ADBC]">
                                      {w.genA} → {w.genB}
                                    </td>
                                    <td className="px-3 py-2 text-right text-cyan-300">
                                      {w.l1DriftQ15.toLocaleString()}
                                    </td>
                                    <td className="px-3 py-2 text-right text-[#D6DAE4]">
                                      ±{w.maxDeltaQ15}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 4: Canonical JSON Payload */}
                {stageTab === 'json' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between font-mono text-[11px] text-[#858B9C]">
                      <span>Canonical SHA-256 hashed backup payload ({formatKb(selectedRelease.snapshotPayloadJson.length)})</span>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(
                            'json',
                            jepaModuleEvolution.exportLedgerJson(selectedRelease.id),
                            `Copied JSON payload for ${selectedRelease.versionLabel}.`,
                          )
                        }
                        className="inline-flex items-center gap-1 text-emphasis hover:text-accent"
                      >
                        {copiedFlag === 'json' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        Copy JSON
                      </button>
                    </div>
                    <pre className="max-h-64 overflow-auto rounded-lg border border-white/[0.08] bg-[#0E1015] p-3 font-mono text-[11px] leading-relaxed text-[#B8BECB]">
                      {JSON.stringify(
                        {
                          versionLabel: selectedRelease.versionLabel,
                          sequence: selectedRelease.sequence,
                          trigger: selectedRelease.trigger,
                          integritySha256: selectedRelease.integritySha256,
                          parentSha256: selectedRelease.parentSha256,
                          changes: selectedRelease.changes,
                          backupSnapshot: selectedRelease.backupSnapshot,
                        },
                        null,
                        2,
                      )}
                    </pre>
                  </div>
                )}
                {/* Tab 4: Multi-Select Cherry-Pick Module Backup Matrix */}
                {stageTab === 'modules' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-[#8E94A4]">
                        Select modules to cherry-pick from {selectedRelease.versionLabel} (seals a safety backup first).
                      </p>

                      <div className="flex flex-wrap items-center gap-2">
                        {liveDiffRows.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedCherryModules(Array.from(diffsByModule.keys()))}
                            className="font-mono text-[11px] text-[#AEB4C2] transition-colors hover:text-white"
                          >
                            Select Changed ({diffsByModule.size})
                          </button>
                        )}
                        {selectedCherryModules.length > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => setSelectedCherryModules([])}
                              className="font-mono text-[11px] text-[#7E8494] hover:text-white"
                            >
                              Clear
                            </button>
                            {confirmAction?.kind === 'restore_selected' &&
                            confirmAction.releaseId === selectedRelease.id ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = jepaModuleEvolution.restoreModulesFromRelease(
                                      selectedRelease.id,
                                      selectedCherryModules,
                                    );
                                    setConfirmAction(null);
                                    setSelectedCherryModules([]);
                                    if (res.ok && res.restoredRelease) {
                                      setSelectedReleaseId(res.restoredRelease.id);
                                      setFeedback({
                                        tone: 'ok',
                                        text: `Cherry-picked ${selectedCherryModules.length} modules from ${selectedRelease.versionLabel}.`,
                                      });
                                    } else {
                                      setFeedback({ tone: 'err', text: res.error ?? 'Selective restore failed.' });
                                    }
                                  }}
                                  className="rounded-md bg-control px-2.5 py-1 text-[11px] font-semibold text-white"
                                >
                                  Confirm ({selectedCherryModules.length})
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmAction(null)}
                                  className="rounded-md border border-white/[0.12] px-2 py-1 text-[11px] text-[#9EA4B3]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={!selectedRelease.hashVerified}
                                onClick={() =>
                                  setConfirmAction({
                                    kind: 'restore_selected',
                                    releaseId: selectedRelease.id,
                                  })
                                }
                                className="rounded-md bg-control px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-accent disabled:opacity-40"
                              >
                                Restore Selected ({selectedCherryModules.length})
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {STUDIO_MODULE_IDS.map((modId) => {
                        const entry = selectedRelease.backupSnapshot[modId];
                        if (!entry) return null;
                        const modDiffCount = diffsByModule.get(modId) ?? 0;
                        const checked = selectedCherryModules.includes(modId);
                        const confirmingThis =
                          confirmAction?.kind === 'restore_module' &&
                          confirmAction.releaseId === selectedRelease.id &&
                          confirmAction.moduleId === modId;

                        return (
                          <div
                            key={modId}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors ${
                              checked
                                ? 'border-line-strong bg-tint'
                                : 'border-white/[0.07] bg-[#111318]'
                            }`}
                          >
                            <div className="flex min-w-0 items-start gap-2.5">
                              <input
                                type="checkbox"
                                aria-label={`Select ${MODULE_DISPLAY_NAMES[modId]} for cherry-pick restore`}
                                checked={checked}
                                onChange={() => toggleCherryModule(modId)}
                                className="mt-1 h-3.5 w-3.5 shrink-0 cursor-pointer accent-accent-muted"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="truncate text-xs font-medium text-white">
                                    {MODULE_DISPLAY_NAMES[modId]}
                                  </span>
                                  {modDiffCount > 0 && (
                                    <span className="shrink-0 font-mono text-[10px] text-amber-300">
                                      {modDiffCount} Δ
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-[10.5px] tabular-nums text-[#7E8494]">
                                  Gen {entry.generation} · {entry.policy.density} · {entry.policy.tickThrottleMs}ms
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              {onNavigateModule && (
                                <button
                                  type="button"
                                  onClick={() => onNavigateModule(modId)}
                                  title={`Open ${MODULE_DISPLAY_NAMES[modId]}`}
                                  aria-label={`Open ${MODULE_DISPLAY_NAMES[modId]}`}
                                  className="flex h-6 w-6 items-center justify-center rounded text-[#7E8494] transition-colors hover:bg-white/[0.06] hover:text-white"
                                >
                                  <ArrowUpRight className="h-3.5 w-3.5" />
                                </button>
                              )}

                              {onInspectModule && (
                                <button
                                  type="button"
                                  onClick={() => onInspectModule(modId)}
                                  title={`Inspect ${MODULE_DISPLAY_NAMES[modId]} in JEPA slideout`}
                                  aria-label={`Inspect ${MODULE_DISPLAY_NAMES[modId]}`}
                                  className="flex h-6 w-6 items-center justify-center rounded text-[#7E8494] transition-colors hover:bg-white/[0.06] hover:text-white"
                                >
                                  <Sliders className="h-3 w-3" />
                                </button>
                              )}

                              {confirmingThis ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const res = jepaModuleEvolution.restoreModuleFromRelease(
                                        selectedRelease.id,
                                        modId,
                                      );
                                      setConfirmAction(null);
                                      if (res.ok && res.restoredRelease) {
                                        setSelectedReleaseId(res.restoredRelease.id);
                                        setFeedback({
                                          tone: 'ok',
                                          text: `Restored ${MODULE_DISPLAY_NAMES[modId]} from ${selectedRelease.versionLabel}.`,
                                        });
                                      } else {
                                        setFeedback({ tone: 'err', text: res.error ?? 'Module restore failed.' });
                                      }
                                    }}
                                    className="rounded bg-control px-2 py-1 text-[10.5px] font-semibold text-white"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmAction(null)}
                                    className="rounded border border-white/[0.12] px-1.5 py-1 text-[10.5px] text-[#9EA4B3]"
                                  >
                                    No
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={!selectedRelease.hashVerified}
                                  onClick={() =>
                                    setConfirmAction({
                                      kind: 'restore_module',
                                      releaseId: selectedRelease.id,
                                      moduleId: modId,
                                    })
                                  }
                                  className="pl-1 font-mono text-[11px] text-[#A2A8B7] transition-colors hover:text-accent disabled:opacity-35"
                                >
                                  Restore
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Auto-Sealed Verification Receipts & Live 3-Bit SSE Receipts */}
      <SleekAccordion
        title="Auto-Sealed Verification Checkpoints & 3-Bit Receipts"
        subtitle="Cross-page proofs sealed into Releases from 200k Stress, Lean Theorems, Kernel Tests & Free-Will 3-bit frames."
        meta={`${snapshot.verificationReceipts.length} sealed · ${sse.latestFreeWillReceipts.length} live frames`}
        defaultOpen={false}
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[#8E94A4]">
              Verified Milestone Seals ({snapshot.verificationReceipts.length})
            </div>
            {snapshot.verificationReceipts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-white/[0.1] bg-[#111318] px-4 py-5 text-center text-xs text-[#8E94A4]">
                Run a 200k Stress audit, Flywheel round, or Free-Will frame to automatically seal verification certificates here.
              </div>
            ) : (
              <div className="max-h-60 divide-y divide-white/[0.06] overflow-y-auto rounded-lg border border-white/[0.08] bg-[#111318] font-mono text-[11px] tabular-nums">
                {snapshot.verificationReceipts.slice(0, 12).map((rec) => (
                  <div key={rec.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <div className="truncate font-sans text-xs font-medium text-white">{rec.title}</div>
                      <div className="truncate text-[10.5px] text-[#8E94A4]">
                        {rec.kind} · {rec.measuredDelta}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-emerald-400">{rec.versionLabel ?? 'Sealed'}</div>
                      <div className="text-[10.5px] text-[#787E8F]">{rec.certificateSha256.slice(0, 10)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[#8E94A4]">
              Live Free-Will 3-Bit SSE Receipts ({sse.latestFreeWillReceipts.length})
            </div>
            {sse.latestFreeWillReceipts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-white/[0.1] bg-[#111318] px-4 py-5 text-center text-xs text-[#8E94A4]">
                Submit a 3-bit encoded residual frame from Neural Engine › Stream Compaction to observe live server receipts.
              </div>
            ) : (
              <div className="max-h-60 divide-y divide-white/[0.06] overflow-y-auto rounded-lg border border-white/[0.08] bg-[#111318] font-mono text-[11px] tabular-nums">
                {sse.latestFreeWillReceipts.map((fw) => (
                  <div key={fw.receiptId} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <div className="truncate text-white">Receipt {fw.receiptId}</div>
                      <div className="truncate text-[10.5px] text-[#8E94A4]">
                        {fw.emittedCount} deltas · {fw.wireBytes} B wire · {fw.causalTag}
                      </div>
                    </div>
                    <span className="shrink-0 text-cyan-300">{formatTimestamp(fw.receivedAtMs)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </SleekAccordion>
        </div>
      )}

      {/* ===================================================================== */}
      {/* WORKSPACE 2: LIVE FLEET POLICIES & BACKEND EXPRESS APIs               */}
      {/* ===================================================================== */}
      {workspaceMode === 'fleet' && (
        <div className="space-y-5">
          {/* Live 11-Module Policy Matrix (with wired Open & Inspect JEPA controls) */}
          <section className="wb-studio-panel rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Live Studio Module Policies ({STUDIO_MODULE_IDS.length} Modules)
                </h2>
                <p className="mt-0.5 text-xs text-[#959BA9]">
                  Inspect live Q15 JEPA policies, canary watchers, or jump directly to any module workspace.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-[11px] tabular-nums text-[#8E94A4]">
                  {snapshot.totalGenerations} total gens · {ledgerStats.activeCanaries} active {ledgerStats.activeCanaries === 1 ? 'canary' : 'canaries'}
                </span>
                <StudioPanelExpandButton
                  compact
                  onClick={() => setQirModalTitle('Live Studio Module Policies')}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {STUDIO_MODULE_IDS.map((modId) => {
                const modState = snapshot.modules[modId];
                const canaryActive = Boolean(modState.canary?.active);
                return (
                  <div
                    key={modId}
                    className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#111318] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs font-medium text-white">
                          {MODULE_DISPLAY_NAMES[modId]}
                        </span>
                        {canaryActive && (
                          <span className="font-mono text-[10px] text-amber-300">Canary</span>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-[#858B9C]">
                        Gen {modState.generation} · {modState.policy.density} · {modState.policy.tickThrottleMs}ms · w{modState.policy.renderWindowSize}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {onInspectModule && (
                        <button
                          type="button"
                          onClick={() => onInspectModule(modId)}
                          className="inline-flex items-center gap-1 rounded-md border border-white/[0.09] bg-[#161922] px-2 py-1 text-[11px] text-[#C8CDD8] hover:border-accent/60 hover:text-white"
                        >
                          <Sliders className="h-3 w-3" />
                          <span>JEPA</span>
                        </button>
                      )}
                      {onNavigateModule && (
                        <button
                          type="button"
                          onClick={() => onNavigateModule(modId)}
                          className="inline-flex items-center gap-0.5 rounded-md border border-white/[0.09] bg-[#161922] px-2 py-1 text-[11px] text-emphasis hover:border-accent/60 hover:text-white"
                        >
                          <span>Open</span>
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Unified Backend Express API Evolution & Immutable Security Floor Panel */}
          <section className="wb-studio-panel rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Backend Express API Telemetry &amp; Server Changelist
                </h2>
                <p className="text-xs text-[#959BA9]">
                  Server-side Q15 JEPA profiles TTFB on SSE streams and completion latency on JSON routes while enforcing immutable rate limits and sandbox floors.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 self-start">
                <span className="font-mono text-[11px] tabular-nums text-[#8E94A4] mr-1">
                  {sse.agentMissions.length} server missions
                </span>
                <button
                  type="button"
                  disabled={serverCyclePending}
                  onClick={() => void handleSync11Domains()}
                  className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-white/[0.11] bg-[#111318] px-3 text-xs font-medium text-[#D6DAE4] transition-colors hover:border-white/[0.22] hover:text-white disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 text-cyan-300 ${serverCyclePending ? 'animate-spin' : ''}`} />
                  <span>Sync 11 Domains</span>
                </button>
                <button
                  type="button"
                  disabled={serverCyclePending}
                  onClick={() => void handleServerCycle()}
                  className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-white/[0.11] bg-[#111318] px-3 text-xs font-medium text-[#D6DAE4] transition-colors hover:border-white/[0.22] hover:text-white disabled:opacity-50 whitespace-nowrap"
                >
                  <Cpu className={`h-3.5 w-3.5 text-emphasis ${serverCyclePending ? 'animate-spin' : ''}`} />
                  {serverCyclePending ? 'Evaluating...' : 'Run Server Cycle'}
                </button>
                <StudioPanelExpandButton
                  compact
                  onClick={() => setQirModalTitle('Backend Express API Telemetry')}
                />
              </div>
            </div>

        {snapshot.backendTelemetry ? (
          <>
            <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#111318]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] font-mono text-[10.5px] text-[#787E8F]">
                    <th className="px-3 py-2 font-medium">API Domain</th>
                    <th className="px-3 py-2 font-medium">Traffic &amp; Errors</th>
                    <th className="px-3 py-2 font-medium">Latency / TTFB p95</th>
                    <th className="px-3 py-2 font-medium">Tuned Cache</th>
                    <th className="px-3 py-2 font-medium">Gen / State</th>
                    <th className="px-3 py-2 font-medium">Immutable Security Floor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] font-mono text-[11px] tabular-nums">
                  {snapshot.backendTelemetry.domains.map((dom) => {
                    const p95 = dom.isStreamingSse ? dom.p95TtfbMs : dom.p95LatencyMs;
                    const loadPct = Math.min(100, Math.round((p95 / 600) * 100));
                    return (
                      <tr key={dom.domainId} className="hover:bg-white/[0.02]">
                        <td className="px-3 py-2.5 font-sans text-xs font-medium text-white whitespace-nowrap">
                          {dom.label}
                        </td>
                        <td className="px-3 py-2.5 text-[#B4BAC8] whitespace-nowrap">
                          {dom.requestCount} req · {dom.error4xxCount} 4xx · {dom.error5xxCount} 5xx ·{' '}
                          <span className={dom.rateLimited429Count > 0 ? 'text-amber-300' : ''}>
                            {dom.rateLimited429Count} 429
                          </span>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="text-white">
                              {dom.isStreamingSse ? `TTFB ${dom.p95TtfbMs}ms` : `${dom.p95LatencyMs}ms`}
                            </span>
                            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-white/[0.08]">
                              <div
                                className={`h-full ${
                                  loadPct > 80 ? 'bg-rose-400' : loadPct > 50 ? 'bg-amber-400' : 'bg-emerald-400'
                                }`}
                                style={{ width: `${Math.max(4, loadPct)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[#B4BAC8] whitespace-nowrap">
                          {dom.tunedCacheTtlMs}ms
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="text-white">Gen {dom.generation}</span> ·{' '}
                          <span
                            className={
                              dom.status === 'nominal'
                                ? 'text-emerald-400'
                                : dom.status === 'guarded'
                                ? 'text-amber-400'
                                : 'text-cyan-300'
                            }
                          >
                            {dom.status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-sans text-[11px] text-emerald-400/85">
                          <span className="inline-flex items-center gap-1">
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                            {dom.immutableSecurityFloor}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {snapshot.backendTelemetry.recentChanges.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[#8E94A4]">
                  Recent Server-Side Autonomous Changes ({snapshot.backendTelemetry.recentChanges.length})
                </div>
                <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#111318]">
                  {snapshot.backendTelemetry.recentChanges.slice(0, 6).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-col gap-1 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                        <span className="text-emphasis">{entry.versionLabel}</span>
                        <span className="text-white">{MODULE_DISPLAY_NAMES[entry.domainId]}</span>
                        <span className="text-[#8E94A4]">
                          {entry.parameter}: {entry.beforeValue} → {entry.afterValue}
                        </span>
                      </div>
                      <span className="font-mono text-[10.5px] tabular-nums text-[#787E8F]">
                        {entry.measuredDelta} · {formatTimestamp(entry.createdAtMs)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#111318] px-3.5 py-3 text-xs text-[#959BA9]">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            Connecting to Express `/api/evolution/telemetry`...
          </div>
        )}
      </section>
        </div>
      )}

      <StudioQirTelemetryModal
        open={qirModalTitle !== null}
        onClose={() => setQirModalTitle(null)}
        panelTitle={qirModalTitle ?? 'Releases & Backups'}
        onOpenCompiler={onNavigateModule ? () => onNavigateModule('compiler') : undefined}
      />
    </div>
  );
};
