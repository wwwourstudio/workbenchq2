import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowUpRight,
  Check,
  Cpu,
  History,
  Lock,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sliders,
  X,
  Zap,
} from 'lucide-react';
import type { ModulePolicy, StudioModuleId } from '../types/workbench';
import {
  DiagnosticProbeKind,
  jepaModuleEvolution,
} from '../engine/jepaModuleEvolution';
import {
  MODULE_DISPLAY_NAMES,
  STUDIO_MODULE_IDS,
  STUDIO_MODULE_REGISTRY,
} from '../engine/jepaModuleRegistry';
import { useJepaEvolutionSnapshot } from './JepaModuleShell';

interface JepaInspectorDrawerProps {
  open: boolean;
  moduleId: StudioModuleId;
  onSelectModule: (moduleId: StudioModuleId) => void;
  onNavigateModule?: (moduleId: StudioModuleId) => void;
  onClose: () => void;
  onOpenReleases: () => void;
}

const Q15_WEIGHT_LABELS = [
  'Commit p95',
  'Frame Δ',
  'Drops',
  'Overflow',
  'GPU Cold',
  'Sanitizer',
  'Faults',
  'Commit Avg',
];

function formatAge(ms: number | null): string {
  if (!ms) return 'Never';
  const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  return `${Math.round(min / 60)}h ago`;
}

interface SparklineProps {
  values: number[];
  threshold: number;
  unit: string;
  stroke: string;
  label: string;
  currentText: string;
  budgetText: string;
}

const TelemetrySparkline: React.FC<SparklineProps> = ({
  values,
  threshold,
  unit,
  stroke,
  label,
  currentText,
  budgetText,
}) => {
  const width = 200;
  const height = 46;
  const samples = values.length > 0 ? values : [0];
  const maxVal = Math.max(threshold * 1.35, ...samples, 1);
  const thresholdY = Math.max(3, Math.min(height - 3, height - (threshold / maxVal) * (height - 6) - 3));

  const points = samples
    .map((v, idx) => {
      const x = samples.length === 1 ? width - 4 : (idx / (samples.length - 1)) * (width - 8) + 4;
      const y = height - (Math.min(maxVal, Math.max(0, v)) / maxVal) * (height - 8) - 4;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const areaPath =
    samples.length > 1
      ? `M 4,${height - 2} L ${points.replace(/ /g, ' L ')} L ${width - 4},${height - 2} Z`
      : '';

  return (
    <div className="bg-[#111318] p-3">
      <div className="flex items-baseline justify-between gap-2 font-mono text-[10.5px]">
        <span className="text-[#858B9C]">{label}</span>
        <span className="tabular-nums text-[#707687]">{budgetText}</span>
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-2 font-mono text-sm tabular-nums text-white">
        <span>{currentText}</span>
        <span className="text-[10px] text-[#6E7485]">
          {values.length > 0 ? `${values.length} samples (${unit})` : 'awaiting samples'}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 h-11 w-full overflow-visible"
        role="img"
        aria-label={`${label} sparkline`}
      >
        <line
          x1="0"
          y1={thresholdY}
          x2={width}
          y2={thresholdY}
          stroke="rgba(255, 85, 22, 0.45)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        {areaPath && <path d={areaPath} fill={stroke} fillOpacity="0.11" />}
        {samples.length > 1 ? (
          <polyline
            fill="none"
            stroke={stroke}
            strokeWidth="1.6"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={points}
          />
        ) : (
          <line
            x1="4"
            y1={height - 6}
            x2={width - 4}
            y2={height - 6}
            stroke={stroke}
            strokeOpacity="0.45"
            strokeWidth="1.4"
          />
        )}
      </svg>
    </div>
  );
};

export const JepaInspectorDrawer: React.FC<JepaInspectorDrawerProps> = ({
  open,
  moduleId,
  onSelectModule,
  onNavigateModule,
  onClose,
  onOpenReleases,
}) => {
  const snapshot = useJepaEvolutionSnapshot();
  const [view, setView] = useState<'telemetry' | 'policy' | 'fleet'>('telemetry');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [fleetSearch, setFleetSearch] = useState('');
  const [serverCyclePending, setServerCyclePending] = useState(false);
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());

  const mod = snapshot.modules[moduleId];
  const desc = STUDIO_MODULE_REGISTRY[moduleId];
  const [draftPolicy, setDraftPolicy] = useState<ModulePolicy>(mod.policy);

  // Sync policy draft when module changes or live policy evolves
  useEffect(() => {
    setDraftPolicy(mod.policy);
  }, [
    moduleId,
    mod.generation,
    mod.policy.density,
    mod.policy.motionMode,
    mod.policy.collapseSecondaryPanels,
    mod.policy.tickThrottleMs,
    mod.policy.renderWindowSize,
    mod.policy.streamFlushMs,
    mod.policy.prewarmWebGpu,
    mod.policy.maxPayloadChars,
  ]);

  // Escape key closes drawer
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Live 1s countdown & telemetry refresh while open
  useEffect(() => {
    if (!open) return;
    setNowTickMs(Date.now());
    const id = window.setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open]);

  useEffect(() => {
    setNotice(null);
  }, [moduleId, open]);

  const series = useMemo(
    () => jepaModuleEvolution.getModuleTelemetrySeries(moduleId),
    [moduleId, snapshot.lastEvaluatedAtMs, mod.metrics.commitsCount, nowTickMs],
  );

  const policyDirtyKeys = useMemo(() => {
    const keys: Array<keyof ModulePolicy> = [
      'density',
      'motionMode',
      'collapseSecondaryPanels',
      'tickThrottleMs',
      'renderWindowSize',
      'streamFlushMs',
      'prewarmWebGpu',
      'maxPayloadChars',
    ];
    return keys.filter((k) => String(draftPolicy[k]) !== String(mod.policy[k]));
  }, [draftPolicy, mod.policy]);

  const filteredModules = useMemo(() => {
    const q = fleetSearch.trim().toLowerCase();
    if (!q) return STUDIO_MODULE_IDS;
    return STUDIO_MODULE_IDS.filter((id) => {
      const d = STUDIO_MODULE_REGISTRY[id];
      return (
        d.label.toLowerCase().includes(q) ||
        d.shortLabel.toLowerCase().includes(q) ||
        id.toLowerCase().includes(q)
      );
    });
  }, [fleetSearch]);

  if (!open) return null;

  const activeRelease = snapshot.releases[0];
  const canaryTotalMs = mod.canary
    ? Math.max(1000, mod.canary.expiresAtMs - mod.canary.startedAtMs)
    : snapshot.canaryWindowSec * 1000;
  const canaryRemainingMs = mod.canary?.active
    ? Math.max(0, mod.canary.expiresAtMs - nowTickMs)
    : 0;
  const canaryRemainingSec = Math.ceil(canaryRemainingMs / 1000);
  const canaryProgressPct = mod.canary?.active
    ? Math.min(100, Math.max(0, ((canaryTotalMs - canaryRemainingMs) / canaryTotalMs) * 100))
    : 0;

  const moduleHistory = snapshot.releases
    .flatMap((rel) =>
      rel.changes
        .filter((c) => c.moduleId === moduleId)
        .map((c) => ({ rel, change: c })),
    )
    .slice(0, 6);

  const commitBudgetPct = Math.min(
    100,
    Math.round((mod.metrics.p95CommitMs / Math.max(1, desc.commitBudgetMs)) * 100),
  );

  const handleRunProbe = (kind: DiagnosticProbeKind) => {
    const res = jepaModuleEvolution.injectDiagnosticProbe(moduleId, kind);
    setNotice({ tone: res.ok ? 'ok' : 'err', text: res.message });
  };

  const handleApplyPolicyDraft = () => {
    const res = jepaModuleEvolution.updateModulePolicy(moduleId, draftPolicy);
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Policy update rejected.' });
      return;
    }
    if (res.changesCount === 0) {
      setNotice({ tone: 'ok', text: 'No policy changes to apply.' });
      return;
    }
    setNotice({
      tone: 'ok',
      text: `Applied ${res.changesCount} verified policy ${res.changesCount === 1 ? 'change' : 'changes'} (${res.release?.versionLabel ?? 'sealed'}).`,
    });
  };

  const handleResetModuleDefaults = () => {
    const res = jepaModuleEvolution.updateModulePolicy(
      moduleId,
      desc.defaultPolicy,
      `Restored certified baseline defaults for ${desc.label}.`,
    );
    if (res.ok) {
      setDraftPolicy(desc.defaultPolicy);
      setNotice({
        tone: 'ok',
        text:
          res.changesCount > 0
            ? `Restored ${desc.shortLabel} defaults (${res.release?.versionLabel ?? 'sealed'}).`
            : `${desc.shortLabel} is already at certified baseline defaults.`,
      });
    }
  };

  const handleServerCycle = async () => {
    if (serverCyclePending) return;
    setServerCyclePending(true);
    const res = await jepaModuleEvolution.triggerBackendEvolutionCycle();
    setServerCyclePending(false);
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Server evaluation failed.' });
    } else {
      setNotice({
        tone: 'ok',
        text:
          res.changesCount > 0
            ? `Express Q15 JEPA recorded ${res.changesCount} new server-side tuning change${res.changesCount === 1 ? '' : 's'}.`
            : 'Express Q15 JEPA evaluated all 5 API domains — all nominal within guardrails.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="JEPA Neural Module Inspector"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="wb-drawer-enter flex h-full w-full max-w-[500px] flex-col border-l border-white/[0.1] bg-[#14161D] text-[#F4F5F7] shadow-2xl">
        {/* Header with Module Switcher & View Jump */}
        <div className="border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-[#8E94A4]">
                <span>JEPA Module Inspector</span>
                <span className="text-[#565C6E]">·</span>
                <span className="text-[#FF8654]">{activeRelease?.versionLabel ?? 'v1.0.1'}</span>
                <span className="text-[#565C6E]">·</span>
                <span
                  className={
                    mod.status === 'nominal'
                      ? 'text-emerald-400'
                      : mod.status === 'canary' || mod.status === 'adapting'
                      ? 'text-amber-400'
                      : mod.status === 'contained'
                      ? 'text-rose-400'
                      : 'text-[#8E94A4]'
                  }
                >
                  {mod.status}
                </span>
              </div>

              <div className="mt-1.5 flex items-center gap-2">
                <select
                  aria-label="Select studio module to inspect"
                  value={moduleId}
                  onChange={(e) => onSelectModule(e.target.value as StudioModuleId)}
                  className="min-w-0 flex-1 truncate rounded-lg border border-white/[0.1] bg-[#1B1E27] px-2.5 py-1.5 font-display text-sm font-semibold text-white focus:border-[#FF5516] focus:outline-none"
                >
                  {STUDIO_MODULE_IDS.map((id) => (
                    <option key={id} value={id}>
                      {MODULE_DISPLAY_NAMES[id]} (Gen {snapshot.modules[id].generation})
                    </option>
                  ))}
                </select>

                {onNavigateModule && (
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateModule(moduleId);
                      onClose();
                    }}
                    title={`Switch workspace to ${desc.label}`}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#1B1E27] px-2.5 text-xs font-medium text-[#D6DAE4] transition-colors hover:border-white/[0.22] hover:text-white whitespace-nowrap"
                  >
                    <span>Open</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close JEPA inspector"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9A9FA8] transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-5 pt-2.5">
          <div className="flex items-center gap-4 text-xs font-medium">
            <button
              type="button"
              onClick={() => setView('telemetry')}
              className={`inline-flex items-center gap-1.5 border-b-2 pb-2 transition-colors whitespace-nowrap ${
                view === 'telemetry'
                  ? 'border-[#FF5516] text-white'
                  : 'border-transparent text-[#8D93A3] hover:text-white'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Telemetry
            </button>
            <button
              type="button"
              onClick={() => setView('policy')}
              className={`inline-flex items-center gap-1.5 border-b-2 pb-2 transition-colors whitespace-nowrap ${
                view === 'policy'
                  ? 'border-[#FF5516] text-white'
                  : 'border-transparent text-[#8D93A3] hover:text-white'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              Policy &amp; Genome
              {policyDirtyKeys.length > 0 && (
                <span className="font-mono text-[10px] text-[#FF8654]">({policyDirtyKeys.length})</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setView('fleet')}
              className={`border-b-2 pb-2 transition-colors whitespace-nowrap ${
                view === 'fleet'
                  ? 'border-[#FF5516] text-white'
                  : 'border-transparent text-[#8D93A3] hover:text-white'
              }`}
            >
              Fleet ({STUDIO_MODULE_IDS.length + 5})
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenReleases();
            }}
            className="inline-flex items-center gap-1.5 pb-2 font-mono text-[11px] text-[#FF8654] transition-colors hover:text-[#FF5516] whitespace-nowrap"
          >
            <History className="h-3.5 w-3.5" />
            Releases ({snapshot.releases.length})
          </button>
        </div>

        {/* Scrollable Body (generous bottom padding prevents clipping behind footer) */}
        <div className="flex-1 overflow-y-auto px-5 py-4 pb-8 space-y-5">
          {notice && (
            <div
              className={`flex items-start justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                notice.tone === 'err'
                  ? 'border-rose-500/30 bg-rose-500/[0.08] text-rose-300'
                  : 'border-emerald-500/25 bg-emerald-500/[0.08] text-emerald-300'
              }`}
            >
              <span className="leading-relaxed">{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="shrink-0 font-mono text-[10.5px] opacity-75 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          )}

          {view === 'telemetry' && (
            <>
              {/* Module Context & Verification Proof Strip */}
              <div className="space-y-2">
                <p className="text-xs leading-relaxed text-[#A5AAB8]">{desc.description}</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-[#8F95A5]">
                  <span>
                    Gen <strong className="text-white">{mod.generation}</strong>
                  </span>
                  <span className="text-[#565C6E]">·</span>
                  <span>
                    OOD <strong className="text-white">{mod.oodBeforeQ15}</strong> →{' '}
                    <strong className="text-emerald-400">{mod.oodAfterQ15}</strong> Q15
                  </span>
                  <span className="text-[#565C6E]">·</span>
                  <span className={mod.ibpVerified ? 'text-emerald-400' : 'text-rose-400'}>
                    IBP {mod.ibpVerified ? 'Verified' : 'Flagged'}
                  </span>
                  <span className="text-[#565C6E]">·</span>
                  <span className={mod.freivaldsPassed ? 'text-emerald-400' : 'text-rose-400'}>
                    Freivalds {mod.freivaldsPassed ? 'Pass' : 'Fail'}
                  </span>
                </div>
              </div>

              {/* Live 20s Canary Watch Bar with Direct Lock/Abort Controls */}
              {mod.canary?.active && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.07] p-3.5 text-xs space-y-2.5">
                  <div className="flex items-center justify-between font-mono text-[11px] text-amber-300">
                    <span>Canary Verification Watch</span>
                    <span className="tabular-nums font-semibold">{canaryRemainingSec}s remaining</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/40">
                    <div
                      className="h-full bg-amber-400 transition-[width] duration-500"
                      style={{ width: `${canaryProgressPct}%` }}
                    />
                  </div>
                  <p className="text-[#D8DCE6] leading-relaxed">
                    Monitoring <code className="font-mono text-amber-200">{mod.canary.parameter}</code> (
                    {mod.canary.previousValue} → {mod.canary.promotedValue}). Auto-reverts if real telemetry regresses.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (jepaModuleEvolution.forcePromoteCanary(moduleId)) {
                          setNotice({ tone: 'ok', text: `Locked in ${mod.canary?.parameter} canary promotion.` });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-500"
                    >
                      <Check className="h-3 w-3" />
                      Confirm &amp; Lock In
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (jepaModuleEvolution.abortCanary(moduleId)) {
                          setNotice({ tone: 'ok', text: `Aborted canary and reverted ${desc.shortLabel} cleanly.` });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-200 transition-colors hover:bg-rose-500/20"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Abort &amp; Revert
                    </button>
                  </div>
                </div>
              )}

              {/* Primary Control Grid */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const res = jepaModuleEvolution.runManualEvolutionCycle(moduleId);
                    setNotice({
                      tone: 'ok',
                      text: res.release
                        ? `Evolved ${desc.shortLabel} into ${snapshot.canaryWindowSec}s Canary (${res.release.versionLabel}).`
                        : `Evaluated ${desc.shortLabel} — operating at optimal Q15 calibration.`,
                    });
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#FF5516] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#ff6933]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Evolve Now
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !mod.autoEvolveEnabled;
                    jepaModuleEvolution.setModuleAutoEvolve(moduleId, next);
                    setNotice({
                      tone: 'ok',
                      text: next
                        ? `Autonomous evolution resumed for ${desc.shortLabel}.`
                        : `Autonomous evolution paused for ${desc.shortLabel}.`,
                    });
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/[0.1] bg-[#111318] px-3 py-2 text-xs font-medium text-[#D6DAE4] transition-colors hover:border-white/[0.2] hover:text-white"
                >
                  {mod.autoEvolveEnabled && snapshot.autoEvolveEnabled ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      Pause Module
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      Resume Module
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={!mod.previousPolicy}
                  onClick={() => {
                    const ok = jepaModuleEvolution.rollbackModuleGeneration(moduleId);
                    if (ok) {
                      setNotice({ tone: 'ok', text: `Rolled back ${desc.shortLabel} to previous generation.` });
                    }
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/[0.1] bg-[#111318] px-3 py-2 text-xs font-medium text-[#D6DAE4] transition-colors hover:border-white/[0.2] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Rollback Gen
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const rel = jepaModuleEvolution.createManualBackup(`Pinned checkpoint from ${desc.shortLabel}`);
                    setNotice({ tone: 'ok', text: `Sealed pinned backup ${rel.versionLabel}.` });
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/[0.1] bg-[#111318] px-3 py-2 text-xs font-medium text-[#D6DAE4] transition-colors hover:border-white/[0.2] hover:text-white"
                >
                  <Archive className="h-3.5 w-3.5" />
                  Pin Backup
                </button>
              </div>

              {/* Live SVG Sparklines + Telemetry Readout */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#D6DAE4]">Live Measured Telemetry</h3>
                  <span className="font-mono text-[10.5px] tabular-nums text-[#7E8494]">
                    Budget load: {commitBudgetPct}%
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.06]">
                  <TelemetrySparkline
                    values={series.commits}
                    threshold={desc.commitBudgetMs}
                    unit="ms"
                    stroke={mod.metrics.p95CommitMs > desc.commitBudgetMs ? '#F59E0B' : '#34D399'}
                    label="Commit p95"
                    currentText={`${mod.metrics.p95CommitMs}ms`}
                    budgetText={`budget ${desc.commitBudgetMs}ms`}
                  />
                  <TelemetrySparkline
                    values={series.frameDeltas}
                    threshold={24}
                    unit="ms"
                    stroke={mod.metrics.avgFrameDeltaMs > 24 ? '#F59E0B' : '#38BDF8'}
                    label="Frame Delta"
                    currentText={`${mod.metrics.avgFrameDeltaMs}ms`}
                    budgetText={`drops ${mod.metrics.droppedFrames}`}
                  />
                  <div className="bg-[#111318] px-3 py-2.5 font-mono text-xs tabular-nums">
                    <div className="text-[10.5px] text-[#7E8494]">Overflow / Faults</div>
                    <div className="mt-0.5 text-white">
                      {mod.metrics.overflowEvents}{' '}
                      <span className="text-[#707687]">/ {mod.metrics.errorBoundaryRecoveries} isolated</span>
                    </div>
                  </div>
                  <div className="bg-[#111318] px-3 py-2.5 font-mono text-xs tabular-nums">
                    <div className="text-[10.5px] text-[#7E8494]">GPU Warm / Sanitizer</div>
                    <div className="mt-0.5 text-white">
                      {mod.metrics.gpuWarmHitRatePct}%{' '}
                      <span className="text-[#707687]">/ {mod.metrics.sanitizerBlocks} blk</span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Live Self-Healing Stress Probe */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#D6DAE4]">Self-Healing Diagnostic Probe</h3>
                  <span className="font-mono text-[10.5px] text-[#7E8494]">Live Q15 response test</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleRunProbe('latency_spike')}
                    className="flex flex-col items-start gap-1 rounded-lg border border-white/[0.09] bg-[#111318] px-2.5 py-2 text-left transition-colors hover:border-amber-400/50 hover:bg-white/[0.04]"
                  >
                    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-amber-300">
                      <Zap className="h-3 w-3" />
                      Latency
                    </span>
                    <span className="text-[11px] text-[#A5AAB8]">Commit spike</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRunProbe('layout_overflow')}
                    className="flex flex-col items-start gap-1 rounded-lg border border-white/[0.09] bg-[#111318] px-2.5 py-2 text-left transition-colors hover:border-cyan-400/50 hover:bg-white/[0.04]"
                  >
                    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-cyan-300">
                      <Zap className="h-3 w-3" />
                      UI / UX
                    </span>
                    <span className="text-[11px] text-[#A5AAB8]">Layout clip</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRunProbe('payload_threat')}
                    className="flex flex-col items-start gap-1 rounded-lg border border-white/[0.09] bg-[#111318] px-2.5 py-2 text-left transition-colors hover:border-rose-400/50 hover:bg-white/[0.04]"
                  >
                    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-rose-300">
                      <Zap className="h-3 w-3" />
                      Security
                    </span>
                    <span className="text-[11px] text-[#A5AAB8]">Payload burst</span>
                  </button>
                </div>
              </section>

              {/* Recent Module Changelist */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#D6DAE4]">Recent Module Changes</h3>
                  <span className="font-mono text-[10.5px] tabular-nums text-[#7E8494]">
                    Last evolved: {formatAge(mod.lastEvolvedAtMs)}
                  </span>
                </div>
                {moduleHistory.length === 0 ? (
                  <p className="rounded-lg border border-white/[0.07] bg-[#111318] px-3.5 py-3 text-xs leading-relaxed text-[#888E9F]">
                    Module is within nominal budgets. Trigger <strong className="text-white">Evolve Now</strong> or run a diagnostic probe above to observe verified Q15 policy promotion.
                  </p>
                ) : (
                  <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#111318]">
                    {moduleHistory.map(({ rel, change }, idx) => (
                      <div key={`${rel.id}_${idx}`} className="p-3 text-xs">
                        <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                          <span className="text-[#FF8654]">{rel.versionLabel}</span>
                          <span className="text-[#8E94A4]">{change.parameter}</span>
                        </div>
                        <div className="mt-1 font-mono text-[11.5px] tabular-nums text-white">
                          <span className="text-[#8E94A4]">{change.beforeValue}</span>
                          <span className="mx-1.5 text-[#FF8654]">→</span>
                          <span>{change.afterValue}</span>
                        </div>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-[#9A9FA8]">{change.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {view === 'policy' && (
            <>
              {/* Interactive Bounded Policy Workbench */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-semibold text-[#D6DAE4]">Interactive Policy Tuner</h3>
                    <p className="text-[11px] text-[#858B9C]">
                      Every adjustment is IBP-clamped and sealed into the hash-chained ledger.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetModuleDefaults}
                    className="font-mono text-[11px] text-[#8E94A4] transition-colors hover:text-white"
                  >
                    Reset defaults
                  </button>
                </div>

                <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#111318] text-xs">
                  {/* Density segmented control */}
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div>
                      <div className="font-mono text-[11.5px] text-white">density</div>
                      <div className="text-[10.5px] text-[#7E8494]">Layout spacing rhythm</div>
                    </div>
                    <div className="flex items-center gap-1 rounded-md bg-[#1A1D26] p-0.5 font-mono text-[11px]">
                      {(['comfortable', 'compact'] as const).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setDraftPolicy((p) => ({ ...p, density: opt }))}
                          className={`rounded px-2.5 py-1 transition-colors ${
                            draftPolicy.density === opt
                              ? 'bg-[#FF5516] text-white'
                              : 'text-[#9096A6] hover:text-white'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Motion mode */}
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div>
                      <div className="font-mono text-[11.5px] text-white">motionMode</div>
                      <div className="text-[10.5px] text-[#7E8494]">Compositor transitions</div>
                    </div>
                    <div className="flex items-center gap-1 rounded-md bg-[#1A1D26] p-0.5 font-mono text-[11px]">
                      {(['normal', 'reduced'] as const).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setDraftPolicy((p) => ({ ...p, motionMode: opt }))}
                          className={`rounded px-2.5 py-1 transition-colors ${
                            draftPolicy.motionMode === opt
                              ? 'bg-[#FF5516] text-white'
                              : 'text-[#9096A6] hover:text-white'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Collapse Secondary Panels */}
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div>
                      <div className="font-mono text-[11.5px] text-white">collapseSecondaryPanels</div>
                      <div className="text-[10.5px] text-[#7E8494]">Auto-fold side diagnostics</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftPolicy((p) => ({
                          ...p,
                          collapseSecondaryPanels: !p.collapseSecondaryPanels,
                        }))
                      }
                      className={`rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                        draftPolicy.collapseSecondaryPanels
                          ? 'border-[#FF5516]/60 bg-[#FF5516]/15 text-[#FF9B73]'
                          : 'border-white/[0.1] bg-[#1A1D26] text-[#9096A6] hover:text-white'
                      }`}
                    >
                      {draftPolicy.collapseSecondaryPanels ? 'collapsed' : 'expanded'}
                    </button>
                  </div>

                  {/* Prewarm WebGPU */}
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div>
                      <div className="font-mono text-[11.5px] text-white">prewarmWebGpu</div>
                      <div className="text-[10.5px] text-[#7E8494]">Priority shader cache warmup</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftPolicy((p) => ({ ...p, prewarmWebGpu: !p.prewarmWebGpu }))
                      }
                      className={`rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                        draftPolicy.prewarmWebGpu
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/[0.1] bg-[#1A1D26] text-[#9096A6] hover:text-white'
                      }`}
                    >
                      {draftPolicy.prewarmWebGpu ? 'enabled' : 'lazy'}
                    </button>
                  </div>

                  {/* tickThrottleMs slider */}
                  <div className="space-y-1.5 px-3.5 py-2.5">
                    <div className="flex items-center justify-between font-mono text-[11.5px] tabular-nums">
                      <span className="text-white">tickThrottleMs</span>
                      <span className="text-[#FF8654]">
                        {draftPolicy.tickThrottleMs}ms{' '}
                        <span className="text-[#6E7485]">[60–400]</span>
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="tickThrottleMs"
                      min={60}
                      max={400}
                      step={10}
                      value={draftPolicy.tickThrottleMs}
                      onChange={(e) =>
                        setDraftPolicy((p) => ({ ...p, tickThrottleMs: Number(e.target.value) }))
                      }
                      className="h-1.5 w-full cursor-pointer accent-[#FF5516]"
                    />
                  </div>

                  {/* renderWindowSize slider */}
                  <div className="space-y-1.5 px-3.5 py-2.5">
                    <div className="flex items-center justify-between font-mono text-[11.5px] tabular-nums">
                      <span className="text-white">renderWindowSize</span>
                      <span className="text-[#FF8654]">
                        {draftPolicy.renderWindowSize} rows{' '}
                        <span className="text-[#6E7485]">[12–120]</span>
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="renderWindowSize"
                      min={12}
                      max={120}
                      step={4}
                      value={draftPolicy.renderWindowSize}
                      onChange={(e) =>
                        setDraftPolicy((p) => ({ ...p, renderWindowSize: Number(e.target.value) }))
                      }
                      className="h-1.5 w-full cursor-pointer accent-[#FF5516]"
                    />
                  </div>

                  {/* streamFlushMs slider */}
                  <div className="space-y-1.5 px-3.5 py-2.5">
                    <div className="flex items-center justify-between font-mono text-[11.5px] tabular-nums">
                      <span className="text-white">streamFlushMs</span>
                      <span className="text-[#FF8654]">
                        {draftPolicy.streamFlushMs}ms{' '}
                        <span className="text-[#6E7485]">[16–120]</span>
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="streamFlushMs"
                      min={16}
                      max={120}
                      step={4}
                      value={draftPolicy.streamFlushMs}
                      onChange={(e) =>
                        setDraftPolicy((p) => ({ ...p, streamFlushMs: Number(e.target.value) }))
                      }
                      className="h-1.5 w-full cursor-pointer accent-[#FF5516]"
                    />
                  </div>

                  {/* maxPayloadChars slider */}
                  <div className="space-y-1.5 px-3.5 py-2.5">
                    <div className="flex items-center justify-between font-mono text-[11.5px] tabular-nums">
                      <span className="text-white">maxPayloadChars</span>
                      <span className="text-[#FF8654]">
                        {draftPolicy.maxPayloadChars.toLocaleString()}{' '}
                        <span className="text-[#6E7485]">[2k–24k]</span>
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="maxPayloadChars"
                      min={2000}
                      max={24000}
                      step={500}
                      value={draftPolicy.maxPayloadChars}
                      onChange={(e) =>
                        setDraftPolicy((p) => ({ ...p, maxPayloadChars: Number(e.target.value) }))
                      }
                      className="h-1.5 w-full cursor-pointer accent-[#FF5516]"
                    />
                  </div>

                  {/* Immutable Security Floor */}
                  <div className="flex items-center justify-between px-3.5 py-2.5 font-mono text-[11.5px]">
                    <span className="inline-flex items-center gap-1.5 text-[#9EA4B3]">
                      <Lock className="h-3.5 w-3.5 text-emerald-400" />
                      strictSanitizer
                    </span>
                    <span className="text-emerald-400">enforced (immutable floor)</span>
                  </div>
                </div>

                {/* Apply / Discard Sticky Action Bar */}
                {policyDirtyKeys.length > 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[#FF5516]/40 bg-[#FF5516]/10 px-3.5 py-2.5">
                    <span className="font-mono text-[11px] text-[#FFD3C2]">
                      {policyDirtyKeys.length} unsaved {policyDirtyKeys.length === 1 ? 'change' : 'changes'}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDraftPolicy(mod.policy)}
                        className="rounded-md border border-white/[0.15] px-2.5 py-1 text-xs text-[#D6DAE4] hover:text-white"
                      >
                        Discard
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyPolicyDraft}
                        className="rounded-md bg-[#FF5516] px-3 py-1 text-xs font-semibold text-white hover:bg-[#ff6a33]"
                      >
                        Apply &amp; Seal
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* Q15 8-Dimension Neural Genome Visualizer */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#D6DAE4]">Q15 Neural Weight Vector (8D)</h3>
                  <span className="font-mono text-[10.5px] tabular-nums text-[#7E8494]">
                    Box [-16384, +16384]
                  </span>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#111318] p-3.5 space-y-2">
                  {mod.weightsQ15.map((w, idx) => {
                    const normPct = Math.min(100, Math.round((Math.abs(w) / 16384) * 100));
                    const positive = w >= 0;
                    return (
                      <div key={idx} className="grid grid-cols-12 items-center gap-2 font-mono text-[10.5px] tabular-nums">
                        <span className="col-span-3 truncate text-[#8E94A4]">
                          {Q15_WEIGHT_LABELS[idx] ?? `w${idx}`}
                        </span>
                        <div className="col-span-6 relative flex h-2 items-center rounded-full bg-white/[0.06] overflow-hidden">
                          <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/[0.15]" />
                          <div
                            className={`absolute top-0 bottom-0 rounded-full ${
                              positive ? 'bg-[#FF5516]' : 'bg-cyan-400'
                            }`}
                            style={{
                              left: positive ? '50%' : `${50 - normPct / 2}%`,
                              width: `${normPct / 2}%`,
                            }}
                          />
                        </div>
                        <span className="col-span-3 text-right text-[#D6DAE4]">
                          {w > 0 ? `+${w}` : w}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}

          {view === 'fleet' && (
            <>
              {/* Global Autonomy Control */}
              <div className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#111318] px-3.5 py-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">Global Autonomous Evolution</div>
                  <div className="text-[11px] text-[#8E94A4]">
                    {snapshot.autoEvolveEnabled
                      ? 'Continuous idle Q15 JEPA active across all 11 modules'
                      : 'Paused globally (observation & manual backups remain active)'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => jepaModuleEvolution.setGlobalAutoEvolve(!snapshot.autoEvolveEnabled)}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    snapshot.autoEvolveEnabled
                      ? 'bg-[#FF5516] text-white hover:bg-[#ff6a33]'
                      : 'border border-white/[0.14] bg-[#181A21] text-[#D4D8E2] hover:text-white'
                  }`}
                >
                  {snapshot.autoEvolveEnabled ? 'Active' : 'Paused'}
                </button>
              </div>

              {/* Search Fleet */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F7586]" />
                <input
                  type="text"
                  value={fleetSearch}
                  onChange={(e) => setFleetSearch(e.target.value)}
                  placeholder="Filter 11 studio modules..."
                  className="w-full rounded-lg border border-white/[0.1] bg-[#111318] py-2 pl-8 pr-3 text-xs text-white placeholder-[#6D7384] focus:border-[#FF5516] focus:outline-none"
                />
              </div>

              {/* 11 Studio Modules */}
              <section className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#D6DAE4]">
                    Studio Modules ({filteredModules.length}/{STUDIO_MODULE_IDS.length})
                  </h3>
                  <span className="font-mono text-[10.5px] tabular-nums text-[#7E8494]">
                    Total {snapshot.totalGenerations} gens
                  </span>
                </div>
                <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#111318]">
                  {filteredModules.map((id) => {
                    const m = snapshot.modules[id];
                    const d = STUDIO_MODULE_REGISTRY[id];
                    const selected = id === moduleId;
                    const loadPct = Math.min(100, Math.round((m.metrics.p95CommitMs / Math.max(1, d.commitBudgetMs)) * 100));
                    return (
                      <div
                        key={id}
                        className={`flex items-center justify-between gap-2 px-3 py-2.5 text-xs transition-colors hover:bg-white/[0.04] ${
                          selected ? 'bg-white/[0.06]' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectModule(id);
                            setView('telemetry');
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium text-white">
                              {MODULE_DISPLAY_NAMES[id]}
                            </span>
                            {selected && (
                              <span className="font-mono text-[10px] text-[#FF8654]">Inspecting</span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center gap-2 font-mono text-[10.5px] tabular-nums text-[#7E8494]">
                            <span>
                              p95 {m.metrics.p95CommitMs}ms / {d.commitBudgetMs}ms
                            </span>
                            <div className="h-1 w-14 overflow-hidden rounded-full bg-white/[0.08]">
                              <div
                                className={`h-full ${
                                  loadPct > 90 ? 'bg-rose-400' : loadPct > 70 ? 'bg-amber-400' : 'bg-emerald-400'
                                }`}
                                style={{ width: `${Math.max(4, loadPct)}%` }}
                              />
                            </div>
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-2">
                          <div className="text-right font-mono text-[11px] tabular-nums">
                            <div className="text-[#D2D6E2]">Gen {m.generation}</div>
                            <div
                              className={
                                m.status === 'nominal'
                                  ? 'text-emerald-400'
                                  : m.status === 'canary' || m.status === 'adapting'
                                  ? 'text-amber-400'
                                  : m.status === 'contained'
                                  ? 'text-rose-400'
                                  : 'text-[#7A8091]'
                              }
                            >
                              {m.status}
                            </div>
                          </div>
                          {onNavigateModule && (
                            <button
                              type="button"
                              onClick={() => {
                                onNavigateModule(id);
                                onClose();
                              }}
                              aria-label={`Open ${MODULE_DISPLAY_NAMES[id]} view`}
                              title={`Open ${MODULE_DISPLAY_NAMES[id]}`}
                              className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] text-[#8E94A4] transition-colors hover:border-white/[0.2] hover:text-white"
                            >
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 5 Backend Express API Domains */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#D6DAE4]">
                    Backend Express API Domains (5)
                  </h3>
                  <button
                    type="button"
                    disabled={serverCyclePending}
                    onClick={() => void handleServerCycle()}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#FF8654] transition-colors hover:text-[#FF5516] disabled:opacity-50"
                  >
                    <Cpu className={`h-3 w-3 ${serverCyclePending ? 'animate-spin' : ''}`} />
                    {serverCyclePending ? 'Evaluating...' : 'Evaluate Server'}
                  </button>
                </div>
                {!snapshot.backendTelemetry ? (
                  <p className="rounded-lg border border-white/[0.08] bg-[#111318] px-3 py-2.5 text-xs text-[#8E94A4]">
                    Connecting to Express API telemetry...
                  </p>
                ) : (
                  <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#111318]">
                    {snapshot.backendTelemetry.domains.map((dom) => (
                      <div key={dom.domainId} className="px-3 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-white">{dom.label}</span>
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#D2D6E2]">
                            Gen {dom.generation} ·{' '}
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
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 font-mono text-[10.5px] tabular-nums text-[#83899B]">
                          <span>{dom.requestCount} req</span>
                          <span>
                            {dom.isStreamingSse ? `TTFB p95 ${dom.p95TtfbMs}ms` : `p95 ${dom.p95LatencyMs}ms`}
                          </span>
                          <span>cache {dom.tunedCacheTtlMs}ms</span>
                          <span>429: {dom.rateLimited429Count}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-1 text-[10.5px] text-emerald-400/85">
                          <ShieldCheck className="h-3 w-3 shrink-0" />
                          <span className="truncate">{dom.immutableSecurityFloor}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/[0.08] bg-[#101217] px-5 py-3 font-mono text-[11px] text-[#8E94A4]">
          <span className="truncate">{snapshot.cloudSyncNote ?? 'Local vault active'}</span>
          <span className={`shrink-0 ${snapshot.chainValid ? 'text-emerald-400' : 'text-rose-400'}`}>
            {snapshot.chainValid ? 'Chain Verified' : 'Chain Warning'}
          </span>
        </div>
      </aside>
    </div>
  );
};
