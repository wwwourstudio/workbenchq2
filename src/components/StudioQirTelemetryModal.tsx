import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Code2,
  Copy,
  Download,
  Maximize2,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  shallowEqualObject,
  simulationStore,
  useSimSelector,
} from '../store/simulationStore';
import {
  compileOpenQasmToQirArtifacts,
  QirInlineMode,
  QirLoopUnrollMode,
  QirMitigationMode,
  triggerQirArtifactDownload,
} from '../engine/qirCompiler';
import { ModalityKind } from '../types/workbench';
import { TelemetrySeriesConfig, WebGpuTelemetryGraph } from './WebGpuTelemetryGraph';

const MODALITY_LABELS: Record<ModalityKind, string> = {
  superconducting_50q: 'Superconducting 50Q',
  trapped_ion_32q: 'Trapped-Ion 32Q',
  neutral_atom_64q: 'Neutral-Atom 64Q',
};

export interface StudioPanelExpandButtonProps {
  onClick: () => void;
  label?: string;
  compact?: boolean;
  title?: string;
}

export const StudioPanelExpandButton: React.FC<StudioPanelExpandButtonProps> = ({
  onClick,
  label = 'QIR & Telemetry',
  compact = false,
  title = 'Expand studio panel into full QIR pipeline metrics & live telemetry charts',
}) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    aria-label={title}
    className={
      compact
        ? 'inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#111319] px-2 text-[11px] font-medium text-[#C8CDD8] transition-colors hover:border-cyan-400/50 hover:text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60'
        : 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 text-xs font-medium text-[#D6DAE4] transition-colors hover:border-cyan-400/50 hover:text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60'
    }
  >
    <Maximize2 className={compact ? 'h-3 w-3 text-cyan-300' : 'h-3.5 w-3.5 text-cyan-300'} />
    <span>{label}</span>
  </button>
);

export interface StudioQirTelemetryModalProps {
  open: boolean;
  onClose: () => void;
  panelTitle: string;
  onOpenCompiler?: () => void;
}

export const StudioQirTelemetryModal: React.FC<StudioQirTelemetryModalProps> = ({
  open,
  onClose,
  panelTitle,
  onOpenCompiler,
}) => {
  const [detailTab, setDetailTab] = useState<'pipeline' | 'llvm_ir'>('pipeline');
  const [copiedIr, setCopiedIr] = useState(false);

  const slice = useSimSelector(
    (s) => ({
      selectedPresetId: s.selectedPresetId,
      qasmSource: s.qasmSource,
      modality: s.modality,
      driftIntensity: s.driftIntensity,
      crosstalkActive: s.crosstalkActive,
      qirNoiseGateEnabled: s.qirNoiseGateEnabled,
      qirJitterThresholdRad: s.qirJitterThresholdRad,
      qirMitigationMode: s.qirMitigationMode,
      qirLoopUnrollMode: s.qirLoopUnrollMode,
      qirInlineMode: s.qirInlineMode,
      history: s.history,
      latestReport: s.latestReport,
      envelope: s.envelope,
      abBenchmark: s.abBenchmark,
      backend: s.backend,
      solverResult: s.solverResult,
      wgpuDiagnostics: s.wgpuDiagnostics,
    }),
    shallowEqualObject,
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const qirArtifact = useMemo(() => {
    if (!open) return null;
    return compileOpenQasmToQirArtifacts(
      slice.qasmSource,
      slice.selectedPresetId,
      slice.modality,
      {
        enabled: slice.qirNoiseGateEnabled,
        jitterThresholdRad: slice.qirJitterThresholdRad,
        mitigationMode: slice.qirMitigationMode,
        driftIntensity: slice.driftIntensity,
        crosstalkActive: slice.crosstalkActive,
      },
      {
        loopUnrollMode: slice.qirLoopUnrollMode,
        inlineMode: slice.qirInlineMode,
      },
    );
  }, [
    open,
    slice.crosstalkActive,
    slice.driftIntensity,
    slice.modality,
    slice.qasmSource,
    slice.qirInlineMode,
    slice.qirJitterThresholdRad,
    slice.qirLoopUnrollMode,
    slice.qirMitigationMode,
    slice.qirNoiseGateEnabled,
    slice.selectedPresetId,
  ]);

  const telemetryData = useMemo(() => {
    if (!open) {
      return {
        ticks: [] as number[],
        latencySeries: [] as TelemetrySeriesConfig[],
        savingsSeries: [] as TelemetrySeriesConfig[],
        errorSeries: [] as TelemetrySeriesConfig[],
      };
    }

    const frames = slice.history.slice(-64);
    const ticks = frames.map((r) => r.tick);

    const latencySeries: TelemetrySeriesConfig[] = [
      {
        id: 'gpu_exec',
        label: slice.backend === 'webgpu' ? 'WebGPU Dispatch' : 'Q15 Kernel',
        color: '#38BDF8',
        unit: ' µs',
        decimals: 0,
        areaFill: true,
        values: frames.map((r) => Math.max(1, Math.round(r.gpuMeasured ? r.gpuLatencyUs : r.executionUs))),
      },
      {
        id: 'cpu_ref',
        label: 'CPU Baseline',
        color: '#F59E0B',
        unit: ' µs',
        decimals: 0,
        dashed: true,
        values: frames.map((r) => Math.max(1, Math.round(r.cpuLatencyUs || r.baselineExecutionUs))),
      },
    ];

    const savingsSeries: TelemetrySeriesConfig[] = [
      {
        id: 'qpu_saved',
        label: 'QPU Calls Saved',
        color: '#34D399',
        unit: '%',
        decimals: 1,
        areaFill: true,
        values: frames.map((r) => Number(r.savingsPct.toFixed(1))),
      },
      {
        id: 'silent_wire',
        label: 'Silent 3-Bit Wire',
        color: '#94A3B8',
        unit: '%',
        decimals: 1,
        values: frames.map((r) => Number(r.silentWirePct.toFixed(1))),
      },
    ];

    const errorSeries: TelemetrySeriesConfig[] = [
      {
        id: 'rmse_q15',
        label: 'RMSE (Q15)',
        color: '#A78BFA',
        unit: ' Q15',
        decimals: 0,
        areaFill: true,
        values: frames.map((r) => Math.round(r.rmseQ15)),
      },
      {
        id: 'linf_q15',
        label: 'L∞ Residual (Q15)',
        color: '#FB7185',
        unit: ' Q15',
        decimals: 0,
        dashed: true,
        values: frames.map((r) => Math.round(r.lInfErrQ15)),
      },
    ];

    return { ticks, latencySeries, savingsSeries, errorSeries };
  }, [open, slice.backend, slice.history]);

  if (!open || !qirArtifact) return null;

  const opt = qirArtifact.optimization;
  const mit = qirArtifact.mitigation;
  const compressionRatioPct =
    opt.unoptimizedBitcodeBytes > 0
      ? Math.max(0, Math.round((1 - qirArtifact.byteLength / opt.unoptimizedBitcodeBytes) * 100))
      : 0;

  const passStages = [
    {
      stage: '1. Frontend Parse',
      metric: `${opt.rawGateCount} logical gates`,
      delta: `${qirArtifact.numQubits}Q · depth ${slice.solverResult.depth}`,
      tone: 'text-white',
    },
    {
      stage: '2. Loop Unrolling',
      metric: `${opt.loopsUnrolled}/${opt.loopsDetected} loops (${opt.loopUnrollMode})`,
      delta: opt.loopBranchesEliminated > 0 ? `-${opt.loopBranchesEliminated} branches` : `${opt.unrolledIterations} iters`,
      tone: opt.loopBranchesEliminated > 0 ? 'text-cyan-300' : 'text-[#9AA0B0]',
    },
    {
      stage: '3. Subcircuit Inlining',
      metric: `${opt.subcircuitsInlined}/${opt.subcircuitsDetected} gadgets (${opt.inlineMode})`,
      delta: opt.callFramesEliminated > 0 ? `-${opt.callFramesEliminated} frames` : '0 frames removed',
      tone: opt.callFramesEliminated > 0 ? 'text-cyan-300' : 'text-[#9AA0B0]',
    },
    {
      stage: '4. Cancel & Rotation Fuse',
      metric: `${opt.optimizedGateCount} optimized ops`,
      delta: `-${opt.gatesEliminated} gates · ${opt.rotationsFused} fused`,
      tone: opt.gatesEliminated + opt.rotationsFused > 0 ? 'text-emerald-300' : 'text-[#9AA0B0]',
    },
    {
      stage: '5. Virtual-Z Folding',
      metric: `${opt.virtualZCount} zero-cost Z rotations`,
      delta: `${opt.scheduledLayers} ASAP layers`,
      tone: opt.virtualZCount > 0 ? 'text-emerald-300' : 'text-[#9AA0B0]',
    },
    {
      stage: '6. Noise Gate & XY4 DD',
      metric: mit.enabled ? `${mit.mitigationMode.toUpperCase()} (${mit.jitterThresholdRad} rad)` : 'Bypassed',
      delta: mit.enabled
        ? `-${mit.jitterGatesFiltered} jitter · +${mit.ddPulsesInserted} DD · +${mit.fidelityGainPct}% fid`
        : `Raw ${mit.rawFidelityPct}% fid`,
      tone: mit.enabled ? 'text-emerald-300' : 'text-amber-300',
    },
    {
      stage: '7. LLVM Bitcode Encode',
      metric: `${qirArtifact.byteLength} B .bc (${compressionRatioPct}% compact)`,
      delta: `${qirArtifact.intrinsicCount} QIS intrinsics · ${opt.abbreviatedRecords} abbrev`,
      tone: 'text-cyan-300',
    },
  ];

  const handleCopyIr = () => {
    navigator.clipboard?.writeText(qirArtifact.llvmIrText).catch(() => {});
    setCopiedIr(true);
    window.setTimeout(() => setCopiedIr(false), 1400);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-qir-modal-title"
      className="wb-lightbox-backdrop fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="wb-lightbox-surface relative flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border">
        <div aria-hidden="true" className="wb-modal-blur-a" />
        <div aria-hidden="true" className="wb-modal-blur-b" />

        {/* Modal Header */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0D1018]/50 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-[#8C92A4]">
              <span className="inline-flex items-center gap-1.5 text-cyan-300">
                <Activity className="h-3.5 w-3.5" />
                <span>{panelTitle}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>{MODALITY_LABELS[slice.modality]}</span>
              <span aria-hidden="true">·</span>
              <span>Digest {qirArtifact.moduleDigestHex.slice(0, 10)}</span>
              {slice.wgpuDiagnostics?.supported && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-300">WebGPU Active</span>
                </>
              )}
            </div>
            <h2
              id="studio-qir-modal-title"
              className="mt-0.5 font-display text-lg font-semibold tracking-tight text-white"
            >
              QIR Pipeline Metrics &amp; Live Telemetry
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => triggerQirArtifactDownload(qirArtifact, 'bc')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0D0F14] px-2.5 font-mono text-[11px] text-cyan-300 transition-colors hover:border-cyan-400/50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>.bc ({qirArtifact.byteLength} B)</span>
            </button>

            <button
              type="button"
              onClick={() => triggerQirArtifactDownload(qirArtifact, 'll')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0D0F14] px-2.5 font-mono text-[11px] text-[#D6DAE4] transition-colors hover:border-white/25 hover:text-white whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>.ll</span>
            </button>

            {onOpenCompiler && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCompiler();
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-control px-3 text-xs font-medium text-white transition-colors hover:bg-accent whitespace-nowrap"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>Open Compiler &amp; QIR</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close QIR pipeline modal"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#0D0F14] text-[#9BA1B0] transition-colors hover:border-white/25 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* 6-Cell Hairline QIR Pipeline Summary */}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.08] font-mono tabular-nums sm:grid-cols-3 lg:grid-cols-6">
            <div className="bg-[#161922] px-3.5 py-3">
              <div className="text-[11px] text-[#8E94A4]">QIR Latency</div>
              <div className="mt-0.5 text-sm font-semibold text-cyan-300">
                {opt.estimatedLatencyNs} ns
              </div>
              <div className="mt-0.5 text-[10.5px] text-[#8C919F]">
                -{opt.latencyReductionPct}% vs {opt.baselineLatencyNs} ns
              </div>
            </div>

            <div className="bg-[#161922] px-3.5 py-3">
              <div className="text-[11px] text-[#8E94A4]">Gate Reduction</div>
              <div className="mt-0.5 text-sm font-semibold text-white">
                {opt.rawGateCount} → {opt.optimizedGateCount}
              </div>
              <div className="mt-0.5 text-[10.5px] text-emerald-300">
                -{opt.gatesEliminated} elim · {opt.rotationsFused} fused
              </div>
            </div>

            <div className="bg-[#161922] px-3.5 py-3">
              <div className="text-[11px] text-[#8E94A4]">Mitigated Fidelity</div>
              <div className="mt-0.5 text-sm font-semibold text-emerald-400">
                {mit.enabled ? `${mit.mitigatedFidelityPct}%` : `${mit.rawFidelityPct}%`}
              </div>
              <div className="mt-0.5 text-[10.5px] text-[#8C919F]">
                {mit.enabled ? `+${mit.fidelityGainPct}% · ${mit.jitterRejectionDb} dB` : 'Noise gate off'}
              </div>
            </div>

            <div className="bg-[#161922] px-3.5 py-3">
              <div className="text-[11px] text-[#8E94A4]">Virtual-Z &amp; Schedule</div>
              <div className="mt-0.5 text-sm font-semibold text-white">
                {opt.virtualZCount} vZ · {opt.scheduledLayers}L
              </div>
              <div className="mt-0.5 text-[10.5px] text-[#8C919F]">
                {opt.crossBoundaryOptGain > 0 ? `+${opt.crossBoundaryOptGain} cross-boundary` : 'ASAP schedule'}
              </div>
            </div>

            <div className="bg-[#161922] px-3.5 py-3">
              <div className="text-[11px] text-[#8E94A4]">Control Overhead</div>
              <div className="mt-0.5 text-sm font-semibold text-cyan-300">
                -{opt.controlOverheadSavedNs} ns
              </div>
              <div className="mt-0.5 text-[10.5px] text-[#8C919F]">
                -{opt.loopBranchesEliminated} br · -{opt.callFramesEliminated} frames
              </div>
            </div>

            <div className="bg-[#161922] px-3.5 py-3">
              <div className="text-[11px] text-[#8E94A4]">LLVM Bitcode</div>
              <div className="mt-0.5 text-sm font-semibold text-white">
                {qirArtifact.byteLength} B
              </div>
              <div className="mt-0.5 text-[10.5px] text-[#8C919F]">
                {compressionRatioPct}% compact · {qirArtifact.intrinsicCount} QIS
              </div>
            </div>
          </div>

          {/* Interactive Live QIR Pass Tuning Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#161922]/80 px-4 py-3 font-mono text-[11px]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 font-sans text-xs font-medium text-white">
                <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-300" />
                Live QIR Pass Controls
              </span>

              <button
                type="button"
                role="switch"
                aria-checked={slice.qirNoiseGateEnabled}
                onClick={() => simulationStore.setQirNoiseGateEnabled(!slice.qirNoiseGateEnabled)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 transition-colors ${
                  slice.qirNoiseGateEnabled
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/[0.1] bg-[#0D0F14] text-[#8E8E98] hover:text-white'
                }`}
              >
                <ShieldCheck className="h-3 w-3" />
                <span>Noise Gate {slice.qirNoiseGateEnabled ? 'On' : 'Off'}</span>
              </button>

              <div className="flex items-center gap-1 rounded-md bg-white/[0.04] p-0.5">
                {(
                  [
                    { id: 'full', label: 'Unroll Full' },
                    { id: 'partial_4x', label: '4×' },
                    { id: 'off', label: 'Off' },
                  ] as Array<{ id: QirLoopUnrollMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => simulationStore.setQirLoopUnrollMode(m.id)}
                    className={`rounded px-2 py-0.5 transition-colors ${
                      slice.qirLoopUnrollMode === m.id
                        ? 'bg-control text-white'
                        : 'text-[#8E94A4] hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 rounded-md bg-white/[0.04] p-0.5">
                {(
                  [
                    { id: 'aggressive', label: 'Inline Aggr' },
                    { id: 'threshold', label: 'Thresh' },
                    { id: 'outlined', label: 'Outlined' },
                  ] as Array<{ id: QirInlineMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => simulationStore.setQirInlineMode(m.id)}
                    className={`rounded px-2 py-0.5 transition-colors ${
                      slice.qirInlineMode === m.id
                        ? 'bg-control text-white'
                        : 'text-[#8E94A4] hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {slice.qirNoiseGateEnabled && (
                <div className="flex items-center gap-1 rounded-md bg-white/[0.04] p-0.5">
                  {(
                    [
                      { id: 'dd_zne', label: 'DD+ZNE (1,3,5)' },
                      { id: 'dd_only', label: 'DD XY4' },
                      { id: 'zne_only', label: 'ZNE Fold' },
                      { id: 'display_sharpening', label: 'Display Only' },
                    ] as Array<{ id: QirMitigationMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => simulationStore.setQirMitigationMode(m.id)}
                      className={`rounded px-2 py-0.5 transition-colors ${
                        slice.qirMitigationMode === m.id
                          ? 'bg-emerald-500/25 text-emerald-200'
                          : 'text-[#8E94A4] hover:text-white'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1 rounded-md bg-white/[0.04] p-0.5">
              {(
                [
                  { id: 'trapped_ion_32q', label: 'Ion 32Q' },
                  { id: 'superconducting_50q', label: 'SC 50Q' },
                  { id: 'neutral_atom_64q', label: 'Atom 64Q' },
                ] as Array<{ id: ModalityKind; label: string }>
              ).map((mod) => (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => simulationStore.setModality(mod.id)}
                  className={`rounded px-2 py-0.5 transition-colors ${
                    slice.modality === mod.id
                      ? 'bg-white/[0.14] text-white'
                      : 'text-[#8E94A4] hover:text-white'
                  }`}
                >
                  {mod.label}
                </button>
              ))}
            </div>
          </div>

          {/* Live Interactive Telemetry Charts (2-Up Grid) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-white/[0.08] bg-[#161922]/90 p-4">
              <WebGpuTelemetryGraph
                title="Dispatch & Kernel Latency (µs)"
                subtitle={`Last ${telemetryData.ticks.length} ticks · A/B speedup ${slice.abBenchmark.speedupFactor.toFixed(1)}× vs CPU baseline`}
                ticks={telemetryData.ticks}
                series={telemetryData.latencySeries}
                yUnit="µs"
                height={180}
                compact
              />
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#161922]/90 p-4">
              <WebGpuTelemetryGraph
                title="QPU Compute Saved & Silent 3-Bit Wire (%)"
                subtitle={`Readback cut ${slice.abBenchmark.readbackReductionPct}% · eps=${slice.envelope.epsQ15} Q15`}
                ticks={telemetryData.ticks}
                series={telemetryData.savingsSeries}
                yUnit="%"
                fixedYDomain={[0, 100]}
                height={180}
                compact
              />
            </div>
          </div>

          {/* Error Telemetry Chart + QIR Stage-by-Stage Waterfall */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="rounded-xl border border-white/[0.08] bg-[#161922]/90 p-4 lg:col-span-5">
              <WebGpuTelemetryGraph
                title="Q15 Envelope Residual & RMSE"
                subtitle={`Clamp ±${slice.envelope.maxDeltaQ15} Q15 · max resync ${slice.envelope.maxResyncTicks}t`}
                ticks={telemetryData.ticks}
                series={telemetryData.errorSeries}
                height={196}
                compact
              />
            </div>

            <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#161922]/90 p-4 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-2.5">
                <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5 font-mono text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDetailTab('pipeline')}
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      detailTab === 'pipeline'
                        ? 'bg-control text-white'
                        : 'text-[#8E94A4] hover:text-white'
                    }`}
                  >
                    QIR Pass Waterfall
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('llvm_ir')}
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      detailTab === 'llvm_ir'
                        ? 'bg-control text-white'
                        : 'text-[#8E94A4] hover:text-white'
                    }`}
                  >
                    LLVM QIR 1.0 IR
                  </button>
                </div>

                {detailTab === 'llvm_ir' ? (
                  <button
                    type="button"
                    onClick={handleCopyIr}
                    className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#0D0F14] px-2.5 py-1 font-mono text-[11px] text-[#D4D4DC] hover:text-white"
                  >
                    {copiedIr ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedIr ? 'Copied IR' : 'Copy IR'}</span>
                  </button>
                ) : (
                  <span className="font-mono text-[11px] tabular-nums text-[#8E94A4]">
                    {opt.unoptimizedBitcodeBytes} B → {qirArtifact.byteLength} B
                  </span>
                )}
              </div>

              {detailTab === 'pipeline' ? (
                <div className="mt-2.5 overflow-x-auto">
                  <table className="w-full text-left font-mono text-[11.5px] tabular-nums">
                    <thead>
                      <tr className="border-b border-white/[0.07] text-[#7E8494]">
                        <th className="py-1.5 font-medium">Pipeline Pass</th>
                        <th className="py-1.5 font-medium">Output State</th>
                        <th className="py-1.5 text-right font-medium">Delta / Impact</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {passStages.map((row) => (
                        <tr key={row.stage} className="hover:bg-white/[0.02]">
                          <td className="py-2 text-[#D4D4DC] whitespace-nowrap">{row.stage}</td>
                          <td className="py-2 text-white">{row.metric}</td>
                          <td className={`py-2 text-right whitespace-nowrap ${row.tone}`}>
                            {row.delta}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <pre className="mt-2.5 max-h-[245px] flex-1 overflow-auto rounded-lg border border-white/[0.07] bg-[#0D0F14] p-3 font-mono text-[11px] leading-relaxed text-[#D4D8E4]">
                  {qirArtifact.llvmIrText}
                </pre>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
