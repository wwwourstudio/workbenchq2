import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  Check,
  ChevronDown,
  CloudUpload,
  Command,
  Cpu,
  Download,
  History,
  Lock,
  OctagonX,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type { ModulePolicy, StudioModuleId } from '../types/workbench';
import {
  DiagnosticProbeKind,
  jepaModuleEvolution,
} from '../engine/jepaModuleEvolution';
import {
  decodeFrameCodesForDisplay,
  hilbertJepaController,
} from '../engine/hilbertJepaController';
import {
  MODULE_DISPLAY_NAMES,
  STUDIO_MODULE_IDS,
  STUDIO_MODULE_REGISTRY,
} from '../engine/jepaModuleRegistry';
import { buildApiHeaders } from '../lib/authHeaders';
import { useJepaEvolutionSnapshot } from './JepaModuleShell';
import { useHilbertJepaSnapshot } from './useHilbertJepa';

export type JepaInspectorTab = 'telemetry' | 'hilbert' | 'chains' | 'policy' | 'fleet';
type SimplifiedTab = 'hilbert' | 'controls' | 'fleet';

function mapInitialTab(tab: JepaInspectorTab): SimplifiedTab {
  if (tab === 'fleet') return 'fleet';
  if (tab === 'telemetry' || tab === 'policy') return 'controls';
  return 'hilbert';
}

interface JepaInspectorDrawerProps {
  open: boolean;
  moduleId: StudioModuleId;
  initialView?: JepaInspectorTab;
  onSelectModule: (moduleId: StudioModuleId) => void;
  onNavigateModule?: (moduleId: StudioModuleId) => void;
  onOpenCommandConsole?: () => void;
  onClose: () => void;
  onOpenReleases: () => void;
}

function formatAge(ms: number | null): string {
  if (!ms) return 'Never';
  const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  return `${Math.round(min / 60)}h ago`;
}

export const JepaInspectorDrawer: React.FC<JepaInspectorDrawerProps> = ({
  open,
  moduleId,
  initialView = 'hilbert',
  onSelectModule,
  onNavigateModule,
  onOpenCommandConsole,
  onClose,
  onOpenReleases,
}) => {
  const snapshot = useJepaEvolutionSnapshot();
  const hilbert = useHilbertJepaSnapshot();
  const [tab, setTab] = useState<SimplifiedTab>(() => mapInitialTab(initialView));
  const [fleetScope, setFleetScope] = useState<'studio' | 'backend'>('studio');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [fleetSearch, setFleetSearch] = useState('');
  const [serverCyclePending, setServerCyclePending] = useState(false);
  const [sealingZk, setSealingZk] = useState(false);
  const [syncingFreeWill, setSyncingFreeWill] = useState(false);
  const [policyExpanded, setPolicyExpanded] = useState(false);
  const [undoExpanded, setUndoExpanded] = useState(false);
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());

  useEffect(() => {
    if (open) {
      setTab(mapInitialTab(initialView));
      if (initialView === 'policy') setPolicyExpanded(true);
      if (initialView === 'chains') setUndoExpanded(true);
    }
  }, [initialView, open]);

  const mod = snapshot.modules[moduleId];
  const desc = STUDIO_MODULE_REGISTRY[moduleId];
  const [draftPolicy, setDraftPolicy] = useState<ModulePolicy>(mod.policy);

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

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.shiftKey) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    setNowTickMs(Date.now());
    const id = window.setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open]);

  useEffect(() => {
    setNotice(null);
  }, [moduleId, open]);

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
  const isModuleAutoActive = mod.autoEvolveEnabled && snapshot.autoEvolveEnabled;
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
  const reversibleUndos = hilbert.undoTrail.filter((u) => !u.reverted);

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
    setNotice({
      tone: 'ok',
      text:
        res.changesCount > 0
          ? `Applied ${res.changesCount} policy change${res.changesCount === 1 ? '' : 's'}.`
          : 'No policy changes to apply.',
    });
  };

  const handleResetModuleDefaults = () => {
    const res = jepaModuleEvolution.updateModulePolicy(
      moduleId,
      desc.defaultPolicy,
      `Restored baseline defaults for ${desc.label}.`,
    );
    if (res.ok) {
      setDraftPolicy(desc.defaultPolicy);
      setNotice({ tone: 'ok', text: `Restored ${desc.shortLabel} defaults.` });
    }
  };

  const handleSyncFreeWillBackend = async () => {
    if (syncingFreeWill) return;
    setSyncingFreeWill(true);
    try {
      const residuals = hilbert.channels.flatMap((ch) => [ch.residualReQ15, ch.residualImQ15]);
      const gate = hilbertJepaController.shouldAllowFreeWillSubmission(residuals);
      if (!gate.allowed) {
        setNotice({
          tone: 'ok',
          text: '0 unexpected deltas — Free-Will Gate held back 0B (click Inject Move first to test sync).',
        });
        return;
      }
      const headers = await buildApiHeaders();
      const resp = await fetch('/api/evolution/freewill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          moduleId,
          epsQ15: hilbert.epsQ15,
          maxDeltaQ15: hilbert.maxDeltaQ15,
          sparseIdx: gate.sparseIdx,
          codes3Bit: gate.emittedCodes,
          hilbertFidelityPct: hilbert.hilbertFidelityPct,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        accepted?: boolean;
        wireBytes?: number;
        error?: string;
        message?: string;
      };
      if (!resp.ok) {
        setNotice({ tone: 'err', text: data.error ?? 'Free-will sync rejected by server.' });
        return;
      }
      setNotice({
        tone: 'ok',
        text:
          data.message ??
          `Synced ${gate.emittedCodes.length} free-will 3-bit codes (${data.wireBytes ?? gate.wireBytes}B) to backend.`,
      });
    } catch {
      setNotice({ tone: 'err', text: 'Could not reach /api/evolution/freewill.' });
    } finally {
      setSyncingFreeWill(false);
    }
  };

  const handleServerCycle = async () => {
    if (serverCyclePending) return;
    setServerCyclePending(true);
    const res = await jepaModuleEvolution.triggerBackendEvolutionCycle();
    setServerCyclePending(false);
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Server check failed.' });
    } else {
      setNotice({
        tone: 'ok',
        text:
          res.changesCount > 0
            ? `Server JEPA applied ${res.changesCount} tuning update${res.changesCount === 1 ? '' : 's'}.`
            : 'All API domains nominal within guardrails.',
      });
    }
  };

  return (
    <div
      className="wb-jepa-backdrop fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="JEPA Inspector"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="wb-jepa-drawer flex h-full w-full max-w-[420px] flex-col text-[#F4F5F7]">
        {/* Ambient Drifting Gradient Blurs */}
        <div aria-hidden="true" className="wb-jepa-blur-a" />
        <div aria-hidden="true" className="wb-jepa-blur-b" />

        {/* Clean Minimal Header */}
        <header className="relative z-10 shrink-0 border-b border-white/[0.08] bg-[#0F121A]/50 px-4 pt-4 pb-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-semibold tracking-tight text-white">
                  JEPA Inspector
                </h2>
                <span className="font-mono text-[11px] tabular-nums text-[#8F96A8]">
                  {activeRelease?.versionLabel ?? 'v1.0.1'}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-[#8E95A7]">
                {hilbert.killSwitchEngaged
                  ? 'Kill-Switch active · autopilot halted'
                  : `${MODULE_DISPLAY_NAMES[moduleId]} · Hilbert ${hilbert.hilbertFidelityPct.toFixed(1)}%`}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const engaged = hilbertJepaController.toggleKillSwitch();
                  setNotice({
                    tone: engaged ? 'err' : 'ok',
                    text: engaged ? 'Kill-Switch engaged.' : 'Autopilot resumed.',
                  });
                }}
                title="Toggle JEPA Kill-Switch (Shift+Esc)"
                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  hilbert.killSwitchEngaged
                    ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                    : 'border-rose-500/35 bg-rose-500/12 text-rose-200 hover:bg-rose-500/22'
                }`}
              >
                {hilbert.killSwitchEngaged ? (
                  <>
                    <Play className="h-3 w-3" />
                    <span>Resume</span>
                  </>
                ) : (
                  <>
                    <OctagonX className="h-3 w-3" />
                    <span>Halt</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close JEPA inspector"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-[#9BA1B0] transition-colors hover:border-white/[0.12] hover:bg-white/[0.07] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Streamlined 3-Tab Segmented Navigation + Chain Shortcut */}
          <div className="flex items-center justify-between gap-2">
            <nav
              aria-label="JEPA Inspector sections"
              className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0A0C12]/80 p-0.5 text-[11.5px] font-medium"
            >
              {(
                [
                  { id: 'hilbert', label: 'Hilbert', icon: Sparkles },
                  { id: 'controls', label: 'Controls', icon: Sliders },
                  { id: 'fleet', label: 'Fleet', icon: Cpu },
                ] as const
              ).map(({ id, label, icon: TabIcon }) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTab(id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#1F2433] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                        : 'text-[#8D93A3] hover:text-white'
                    }`}
                  >
                    <TabIcon className={`h-3 w-3 ${active ? 'text-[#ff7a3d]' : ''}`} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2">
              {onOpenCommandConsole && (
                <button
                  type="button"
                  onClick={onOpenCommandConsole}
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-[#ff7a3d] transition-colors hover:text-[#ff9c6e] whitespace-nowrap"
                >
                  <Command className="h-3 w-3" />
                  <span>Chains</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenReleases();
                }}
                title="View JEPA Release History"
                className="inline-flex items-center gap-1 font-mono text-[11px] text-[#8E95A7] transition-colors hover:text-white whitespace-nowrap"
              >
                <History className="h-3 w-3" />
                <span>{snapshot.releases.length}</span>
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable Content */}
        <div className="relative z-10 flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {notice && (
            <div
              className={`wb-jepa-tab-enter flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11.5px] ${
                notice.tone === 'err'
                  ? 'border-rose-500/35 bg-rose-500/[0.1] text-rose-200'
                  : 'border-emerald-500/30 bg-emerald-500/[0.1] text-emerald-200'
              }`}
            >
              <span className="min-w-0 leading-snug">{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="shrink-0 text-white/60 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 1: HILBERT & 3-BIT VAULT (CLEAN, FOCUSED)                   */}
          {/* =============================================================== */}
          {tab === 'hilbert' && (
            <div key="tab-hilbert" className="wb-jepa-tab-enter space-y-4">
              {/* Quiet Unboxed Metric Summary */}
              <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-[#8F96A8]">
                <span>
                  Fidelity <strong className="text-emerald-300">{hilbert.hilbertFidelityPct.toFixed(1)}%</strong>
                </span>
                <span className="text-white/15">·</span>
                <span>
                  3-Bit Saved <strong className="text-white">{hilbert.bandwidthSavedPct.toFixed(1)}%</strong>
                </span>
                <span className="text-white/15">·</span>
                <span>
                  Silent <strong className="text-[#FF7A3D]">{hilbert.totalSilentTicksSkipped}</strong>
                </span>
              </div>

              {/* Clean Complex Phase Constellation */}
              <div className="wb-jepa-card p-3.5">
                <div className="relative z-10 flex items-center gap-4">
                  <svg
                    viewBox="0 0 160 160"
                    className="h-32 w-32 shrink-0"
                    role="img"
                    aria-label="Hilbert-space Q15 complex phase constellation"
                  >
                    <circle cx="80" cy="80" r="68" fill="rgba(9,11,17,0.72)" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
                    <circle cx="80" cy="80" r="44" fill="none" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                    <circle cx="80" cy="80" r="22" fill="none" stroke="rgba(255,255,255,0.06)" strokeDasharray="2 3" />
                    <line x1="12" y1="80" x2="148" y2="80" stroke="rgba(255,255,255,0.08)" />
                    <line x1="80" y1="12" x2="80" y2="148" stroke="rgba(255,255,255,0.08)" />
                    {hilbert.channels.slice(0, 18).map((ch) => {
                      const px = 80 + (ch.predReQ15 / 32768) * 62;
                      const py = 80 - (ch.predImQ15 / 32768) * 62;
                      const ax = 80 + (ch.actualReQ15 / 32768) * 62;
                      const ay = 80 - (ch.actualImQ15 / 32768) * 62;
                      const color =
                        ch.kind === 'mesh_node'
                          ? '#FF7A3D'
                          : ch.kind === 'entanglement_cut'
                            ? '#34D399'
                            : '#94A3B8';
                      return (
                        <g key={ch.id}>
                          {!ch.silent && (
                            <line x1={px} y1={py} x2={ax} y2={ay} stroke="#FF4D00" strokeWidth="1.4" strokeDasharray="2 2" />
                          )}
                          <circle cx={ax} cy={ay} r={ch.silent ? 2.5 : 3.8} fill={ch.silent ? color : '#FF4D00'}>
                            <title>{`${ch.label} (${ch.silent ? '0-bit silent' : `free-will c=${ch.codeRe}/${ch.codeIm}`})`}</title>
                          </circle>
                        </g>
                      );
                    })}
                  </svg>

                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div>
                      <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums">
                        <span className="text-[#9BA2B4]">Free-Will ε</span>
                        <span className="font-semibold text-[#ff7a3d]">{hilbert.epsQ15} Q15</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Hilbert free-will epsilon threshold Q15"
                        min={16}
                        max={1024}
                        step={16}
                        value={hilbert.epsQ15}
                        onChange={(e) => hilbertJepaController.setEnvelope(Number(e.target.value))}
                        className="mt-1.5 h-1.5 w-full cursor-pointer accent-[#ff4d00]"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-[#C8D0E0]">Rhythm Silencing</span>
                      <button
                        type="button"
                        onClick={() => hilbertJepaController.setRhythmSilencing(!hilbert.rhythmSilencingEnabled)}
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                          hilbert.rhythmSilencingEnabled
                            ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                            : 'border-white/[0.12] bg-[#0D0F14] text-[#8E95A7]'
                        }`}
                      >
                        {hilbert.rhythmSilencingEnabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Primary + Wired Endpoint Actions */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void hilbertJepaController.executeCommandChain(
                      'Inject Unexpected Move',
                      [
                        {
                          id: `inj_${Date.now()}`,
                          command: 'inject_freewill_anomaly',
                          label: 'Inject Free-Will Spike',
                          detail: 'Perturb Hilbert phase > ε',
                        },
                      ],
                      'manual',
                    );
                    setNotice({ tone: 'ok', text: 'Injected free-will move (> ε).' });
                  }}
                  className="wb-orange-cta inline-flex h-8.5 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-white whitespace-nowrap"
                >
                  <Zap className="h-3 w-3 shrink-0" />
                  <span>Inject Move</span>
                </button>

                <button
                  type="button"
                  disabled={sealingZk}
                  onClick={async () => {
                    setSealingZk(true);
                    const res = await hilbertJepaController.sealGroth16Receipt();
                    setSealingZk(false);
                    setNotice({ tone: res.ok ? 'ok' : 'err', text: res.message });
                  }}
                  className="wb-jepa-card wb-jepa-card--interactive inline-flex h-8.5 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#DCE2EE] hover:text-white whitespace-nowrap disabled:opacity-50"
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    <ShieldCheck className="h-3 w-3 text-emerald-400" />
                    <span>{sealingZk ? 'Proving…' : `Seal ZK (${hilbert.pendingZkTransitionsCount})`}</span>
                  </span>
                </button>

                <button
                  type="button"
                  disabled={syncingFreeWill}
                  onClick={() => void handleSyncFreeWillBackend()}
                  title="Submit sparse 3-bit residuals to /api/evolution/freewill"
                  className="wb-jepa-card wb-jepa-card--interactive inline-flex h-8.5 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#DCE2EE] hover:text-white whitespace-nowrap disabled:opacity-50"
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    <CloudUpload className="h-3 w-3 text-[#FF7A3D]" />
                    <span>{syncingFreeWill ? 'Syncing…' : 'Sync 3b'}</span>
                  </span>
                </button>
              </div>

              {hilbert.lastZkReceiptNote && (
                <p className="font-mono text-[10.5px] leading-relaxed text-[#9AA2B5]">
                  {hilbert.lastZkReceiptNote}
                </p>
              )}

              {/* Compact 3-Bit Vault */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-medium text-[#D8DCE6]">
                    3-Bit Save Vault ({hilbert.vaultFrames.length})
                  </h3>
                  {hilbert.vaultFrames.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([hilbertJepaController.exportZeptoVaultJson()], {
                          type: 'application/json',
                        });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `workbenchq-zepto-3bit-vault-${Date.now()}.json`;
                        a.click();
                        URL.revokeObjectURL(url);
                        setNotice({ tone: 'ok', text: 'Exported 3-bit vault JSON.' });
                      }}
                      className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#9AA2B5] hover:text-white"
                    >
                      <Download className="h-3 w-3" />
                      <span>Export</span>
                    </button>
                  )}
                </div>

                {hilbert.vaultFrames.length === 0 ? (
                  <div className="wb-jepa-card px-3.5 py-3 text-[11.5px] leading-relaxed text-[#8E95A7]">
                    <span className="relative z-10">
                      Workspace is 100% predicted (0B written). Click <strong className="text-white">Inject Move</strong> to record a sparse 3-bit frame.
                    </span>
                  </div>
                ) : (
                  <div className="wb-jepa-card divide-y divide-white/[0.06]">
                    {hilbert.vaultFrames.slice(0, 4).map((frame) => {
                      const decodedCount = decodeFrameCodesForDisplay(frame).length;
                      return (
                        <div
                          key={frame.id}
                          className="relative z-10 flex items-center justify-between gap-2 px-3.5 py-2.5 font-mono text-[10.5px] tabular-nums"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-white">
                              Frame #{frame.seq} · {decodedCount}×3b ({frame.zeptoWireBytes}B)
                            </div>
                            <div className="mt-0.5 text-[10px] text-[#858B9D]">
                              -{frame.compressionSavedPct}% wire · ZK {frame.zkStatus}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const res = hilbertJepaController.restoreZeptoFrame(frame.id);
                              setNotice({ tone: res.ok ? 'ok' : 'err', text: res.message });
                            }}
                            className="shrink-0 rounded-md border border-white/[0.12] bg-white/[0.04] px-2 py-1 text-[10px] text-[#DCE2EE] hover:border-[#FF4D00]/55 hover:text-white"
                          >
                            Restore
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Collapsible Reversible Undo Trail */}
              <section className="border-t border-white/[0.07] pt-3">
                <button
                  type="button"
                  onClick={() => setUndoExpanded((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium text-[#C8D0E0] hover:text-white"
                >
                  <span>Undo Trail ({reversibleUndos.length})</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[#8E95A7] transition-transform ${
                      undoExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {undoExpanded && (
                  <div className="mt-2 space-y-1.5">
                    {reversibleUndos.length === 0 ? (
                      <p className="text-[11px] text-[#7E8598]">No recent reversible actions.</p>
                    ) : (
                      reversibleUndos.slice(0, 5).map((entry) => (
                        <div
                          key={entry.id}
                          className="wb-jepa-card flex items-center justify-between gap-2 px-3 py-2 text-[11px]"
                        >
                          <div className="relative z-10 min-w-0">
                            <div className="truncate font-medium text-white">{entry.label}</div>
                            <div className="truncate font-mono text-[10px] text-[#858B9D]">
                              {entry.source} · {formatAge(entry.atMs)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const res = hilbertJepaController.undoEntry(entry.id);
                              setNotice({ tone: res.ok ? 'ok' : 'err', text: res.message });
                            }}
                            className="relative z-10 inline-flex shrink-0 items-center gap-1 rounded-md border border-white/[0.12] bg-white/[0.04] px-2 py-1 font-mono text-[10px] text-[#DCE2EE] hover:border-[#FF4D00]/55 hover:text-white"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Undo</span>
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 2: MODULE CONTROLS & POLICY                                 */}
          {/* =============================================================== */}
          {tab === 'controls' && (
            <div key="tab-controls" className="wb-jepa-tab-enter space-y-4">
              {/* Module Switcher + Open Jump */}
              <div className="flex items-center gap-2">
                <select
                  aria-label="Select studio module"
                  value={moduleId}
                  onChange={(e) => onSelectModule(e.target.value as StudioModuleId)}
                  className="min-w-0 flex-1 truncate rounded-lg border border-white/[0.1] bg-[#141722]/90 px-2.5 py-2 text-xs font-medium text-white focus:border-[#ff4d00]/70 focus:outline-none"
                >
                  {STUDIO_MODULE_IDS.map((id) => (
                    <option key={id} value={id} className="bg-[#12141B] text-white">
                      {MODULE_DISPLAY_NAMES[id]} · Gen {snapshot.modules[id].generation}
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
                    className="wb-jepa-card wb-jepa-card--interactive inline-flex h-[34px] shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#DCE2EE] hover:text-white"
                  >
                    <span className="relative z-10 inline-flex items-center gap-1">
                      <span>Open</span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-[#ff7a3d]" />
                    </span>
                  </button>
                )}
              </div>

              {/* Active Canary Banner */}
              {mod.canary?.active && (
                <div className="wb-jepa-card wb-jepa-card--active p-3 text-xs space-y-2">
                  <div className="relative z-10 flex items-center justify-between font-mono text-[11px] text-amber-300">
                    <span>Canary · {mod.canary.parameter}</span>
                    <span className="tabular-nums font-semibold">{canaryRemainingSec}s</span>
                  </div>
                  <div className="relative z-10 h-1.5 w-full overflow-hidden rounded-full bg-black/45">
                    <div
                      className="h-full bg-gradient-to-r from-[#ff4d00] to-amber-400 transition-[width] duration-500"
                      style={{ width: `${canaryProgressPct}%` }}
                    />
                  </div>
                  <div className="relative z-10 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (jepaModuleEvolution.forcePromoteCanary(moduleId)) {
                          setNotice({ tone: 'ok', text: `Locked in ${mod.canary?.parameter}.` });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                    >
                      <Check className="h-3 w-3" />
                      <span>Lock In</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (jepaModuleEvolution.abortCanary(moduleId)) {
                          setNotice({ tone: 'ok', text: `Reverted ${desc.shortLabel} canary.` });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Revert</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Primary Module Actions */}
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const res = jepaModuleEvolution.runManualEvolutionCycle(moduleId);
                    setNotice({
                      tone: 'ok',
                      text: res.release
                        ? `Evolved ${desc.shortLabel} (${res.release.versionLabel})`
                        : `${desc.shortLabel} already optimal.`,
                    });
                  }}
                  className="wb-orange-cta inline-flex h-8.5 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-white whitespace-nowrap"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Evolve</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !mod.autoEvolveEnabled;
                    jepaModuleEvolution.setModuleAutoEvolve(moduleId, next);
                    setNotice({ tone: 'ok', text: next ? 'Resumed auto-evolve.' : 'Paused auto-evolve.' });
                  }}
                  className="wb-jepa-card wb-jepa-card--interactive inline-flex h-8.5 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#DCE2EE] hover:text-white whitespace-nowrap"
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    {isModuleAutoActive ? <Pause className="h-3 w-3 text-[#ff7a3d]" /> : <Play className="h-3 w-3 text-emerald-400" />}
                    <span>{isModuleAutoActive ? 'Pause' : 'Resume'}</span>
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!mod.previousPolicy}
                  onClick={() => {
                    if (jepaModuleEvolution.rollbackModuleGeneration(moduleId)) {
                      setNotice({ tone: 'ok', text: `Rolled back ${desc.shortLabel}.` });
                    }
                  }}
                  className="wb-jepa-card wb-jepa-card--interactive inline-flex h-8.5 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#DCE2EE] hover:text-white disabled:opacity-40 whitespace-nowrap"
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    <RotateCcw className="h-3 w-3 text-[#9AA2B5]" />
                    <span>Undo</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const rel = jepaModuleEvolution.createManualBackup(`Checkpoint from ${desc.shortLabel}`);
                    setNotice({ tone: 'ok', text: `Pinned backup ${rel.versionLabel}.` });
                  }}
                  className="wb-jepa-card wb-jepa-card--interactive inline-flex h-8.5 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#DCE2EE] hover:text-white whitespace-nowrap"
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    <Archive className="h-3 w-3 text-[#9AA2B5]" />
                    <span>Backup</span>
                  </span>
                </button>
              </div>

              {/* Clean Metric Readout */}
              <div className="wb-jepa-card grid grid-cols-3 divide-x divide-white/[0.06] font-mono text-[11px] tabular-nums">
                <div className="relative z-10 px-3 py-2.5">
                  <div className="text-[10px] text-[#7E8598]">Commit p95</div>
                  <div className="mt-0.5 font-semibold text-white">{mod.metrics.p95CommitMs}ms</div>
                </div>
                <div className="relative z-10 px-3 py-2.5">
                  <div className="text-[10px] text-[#7E8598]">GPU Warm</div>
                  <div className="mt-0.5 font-semibold text-emerald-300">{mod.metrics.gpuWarmHitRatePct}%</div>
                </div>
                <div className="relative z-10 px-3 py-2.5">
                  <div className="text-[10px] text-[#7E8598]">Guardrails</div>
                  <div className="mt-0.5 font-semibold text-emerald-300">
                    {mod.ibpVerified && mod.freivaldsPassed ? 'Verified' : 'Check'}
                  </div>
                </div>
              </div>

              {/* Diagnostic Probes */}
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { kind: 'latency_spike', label: 'Latency Probe', tone: 'text-amber-300' },
                    { kind: 'layout_overflow', label: 'Layout Probe', tone: 'text-[#ff7a3d]' },
                    { kind: 'payload_threat', label: 'Security Probe', tone: 'text-rose-300' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.kind}
                    type="button"
                    onClick={() => handleRunProbe(p.kind)}
                    className="wb-jepa-card wb-jepa-card--interactive px-2.5 py-2 text-left text-[11px] font-medium text-white"
                  >
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <Zap className={`h-3 w-3 shrink-0 ${p.tone}`} />
                      <span className="truncate">{p.label.split(' ')[0]}</span>
                    </span>
                  </button>
                ))}
              </div>

              {/* Collapsible Policy Tuning */}
              <section className="border-t border-white/[0.07] pt-3">
                <button
                  type="button"
                  onClick={() => setPolicyExpanded((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium text-[#C8D0E0] hover:text-white"
                >
                  <span className="inline-flex items-center gap-2">
                    <span>Policy Tuning</span>
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-400">
                      <Lock className="h-2.5 w-2.5" />
                      Sanitizer locked
                    </span>
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[#8E95A7] transition-transform ${
                      policyExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {policyExpanded && (
                  <div className="mt-3 space-y-2.5">
                    <div className="wb-jepa-card divide-y divide-white/[0.06] text-xs">
                      <div className="relative z-10 flex items-center justify-between px-3 py-2">
                        <span className="text-[11.5px] text-[#D8DCE6]">Density</span>
                        <div className="flex items-center gap-0.5 rounded-md border border-white/[0.07] bg-[#0D0F16] p-0.5 font-mono text-[10.5px]">
                          {(['comfortable', 'compact'] as const).map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setDraftPolicy((p) => ({ ...p, density: opt }))}
                              className={`rounded px-2 py-0.5 capitalize ${
                                draftPolicy.density === opt ? 'bg-[#ff4d00] text-white' : 'text-[#8E95A7]'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="relative z-10 flex items-center justify-between px-3 py-2">
                        <span className="text-[11.5px] text-[#D8DCE6]">WebGPU Warmup</span>
                        <button
                          type="button"
                          onClick={() => setDraftPolicy((p) => ({ ...p, prewarmWebGpu: !p.prewarmWebGpu }))}
                          className={`rounded-md border px-2.5 py-0.5 font-mono text-[10.5px] ${
                            draftPolicy.prewarmWebGpu
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-white/[0.1] bg-[#0D0F16] text-[#9AA1B2]'
                          }`}
                        >
                          {draftPolicy.prewarmWebGpu ? 'Priority' : 'Lazy'}
                        </button>
                      </div>
                      <div className="relative z-10 px-3 py-2">
                        <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums">
                          <span className="text-[#9BA2B4]">Throttle</span>
                          <span className="text-[#ff7a3d]">{draftPolicy.tickThrottleMs}ms</span>
                        </div>
                        <input
                          type="range"
                          aria-label="tickThrottleMs"
                          min={60}
                          max={400}
                          step={10}
                          value={draftPolicy.tickThrottleMs}
                          onChange={(e) => setDraftPolicy((p) => ({ ...p, tickThrottleMs: Number(e.target.value) }))}
                          className="mt-1 h-1.5 w-full cursor-pointer accent-[#ff4d00]"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleResetModuleDefaults}
                        className="font-mono text-[10.5px] text-[#8E95A7] hover:text-white"
                      >
                        Reset defaults
                      </button>
                      {policyDirtyKeys.length > 0 && (
                        <button
                          type="button"
                          onClick={handleApplyPolicyDraft}
                          className="wb-orange-cta rounded-md px-3 py-1 text-[11px] font-semibold text-white"
                        >
                          Apply ({policyDirtyKeys.length})
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 3: FLEET & API DOMAINS                                      */}
          {/* =============================================================== */}
          {tab === 'fleet' && (
            <div key="tab-fleet" className="wb-jepa-tab-enter space-y-3.5">
              <div className="wb-jepa-card flex items-center justify-between gap-2 px-3.5 py-2.5">
                <div className="relative z-10 min-w-0">
                  <div className="text-xs font-semibold text-white">Auto-Evolve Fleet</div>
                  <div className="truncate text-[10.5px] text-[#8E95A7]">
                    {snapshot.autoEvolveEnabled ? `${snapshot.totalGenerations} generations` : 'Paused globally'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => jepaModuleEvolution.setGlobalAutoEvolve(!snapshot.autoEvolveEnabled)}
                  className={`relative z-10 shrink-0 rounded-lg px-3 py-1 text-[11px] font-semibold ${
                    snapshot.autoEvolveEnabled
                      ? 'wb-orange-cta text-white'
                      : 'border border-white/[0.14] bg-[#161922] text-[#D4D8E2]'
                  }`}
                >
                  {snapshot.autoEvolveEnabled ? 'Active' : 'Paused'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0A0C12]/80 p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => setFleetScope('studio')}
                    className={`rounded-md px-2.5 py-1 ${fleetScope === 'studio' ? 'bg-[#1F2433] text-white' : 'text-[#8D93A3]'}`}
                  >
                    Studios ({STUDIO_MODULE_IDS.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFleetScope('backend')}
                    className={`rounded-md px-2.5 py-1 ${fleetScope === 'backend' ? 'bg-[#1F2433] text-white' : 'text-[#8D93A3]'}`}
                  >
                    APIs ({snapshot.backendTelemetry?.domains.length ?? 5})
                  </button>
                </div>

                {fleetScope === 'studio' ? (
                  <div className="relative flex-1 max-w-[170px]">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[#6F7586]" />
                    <input
                      type="text"
                      value={fleetSearch}
                      onChange={(e) => setFleetSearch(e.target.value)}
                      placeholder="Filter..."
                      aria-label="Filter studio modules"
                      className="h-7 w-full rounded-lg border border-white/[0.09] bg-[#12141C]/90 pl-7 pr-2 text-[11px] text-white placeholder-[#6D7384] focus:border-[#ff4d00]/70 focus:outline-none"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={serverCyclePending}
                    onClick={() => void handleServerCycle()}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-[#ff7a3d] hover:text-[#ff9c6e] disabled:opacity-50"
                  >
                    <Cpu className={`h-3 w-3 ${serverCyclePending ? 'animate-spin' : ''}`} />
                    <span>{serverCyclePending ? 'Checking…' : 'Evaluate API'}</span>
                  </button>
                )}
              </div>

              {fleetScope === 'studio' ? (
                <div className="space-y-1.5">
                  {filteredModules.map((id) => {
                    const m = snapshot.modules[id];
                    const selected = id === moduleId;
                    return (
                      <div
                        key={id}
                        className={`wb-jepa-card wb-jepa-card--interactive flex items-center justify-between gap-2 px-3 py-2 text-xs ${
                          selected ? 'wb-jepa-card--active' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectModule(id);
                            setTab('controls');
                          }}
                          className="relative z-10 min-w-0 flex-1 text-left"
                        >
                          <div className="truncate font-medium text-white">{MODULE_DISPLAY_NAMES[id]}</div>
                          <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#858B9D]">
                            G{m.generation} · {m.metrics.p95CommitMs}ms · {m.status}
                          </div>
                        </button>
                        {onNavigateModule && (
                          <button
                            type="button"
                            onClick={() => {
                              onNavigateModule(id);
                              onClose();
                            }}
                            aria-label={`Open ${MODULE_DISPLAY_NAMES[id]}`}
                            className="relative z-10 flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] text-[#8E94A4] hover:border-[#ff4d00]/50 hover:text-white"
                          >
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : !snapshot.backendTelemetry ? (
                <div className="wb-jepa-card px-3.5 py-3 text-xs text-[#8E95A7]">
                  <span className="relative z-10">Connecting to API telemetry…</span>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {snapshot.backendTelemetry.domains.map((dom) => (
                    <div key={dom.domainId} className="wb-jepa-card px-3 py-2 text-xs">
                      <div className="relative z-10 flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-white">{dom.label}</span>
                        <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-emerald-300">
                          {dom.status}
                        </span>
                      </div>
                      <div className="relative z-10 mt-0.5 font-mono text-[10px] tabular-nums text-[#858B9D]">
                        {dom.requestCount} req · {dom.isStreamingSse ? `TTFB ${dom.p95TtfbMs}ms` : `p95 ${dom.p95LatencyMs}ms`}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Clean Minimal Footer */}
        <footer className="relative z-10 flex shrink-0 items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0D0F16]/65 px-4 py-2.5 font-mono text-[10.5px] text-[#8E95A7]">
          <span className="truncate">{snapshot.cloudSyncNote ?? 'Local vault'}</span>
          <span className={`shrink-0 ${snapshot.chainValid ? 'text-emerald-400' : 'text-rose-400'}`}>
            {snapshot.chainValid ? 'Chain Verified' : 'Chain Warning'}
          </span>
        </footer>
      </aside>
    </div>
  );
};
