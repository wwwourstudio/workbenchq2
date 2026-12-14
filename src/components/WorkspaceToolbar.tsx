import React, { useState } from 'react';
import {
  Box,
  Command,
  Cpu,
  Download,
  Grid2x2,
  Network,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  StepForward,
} from 'lucide-react';
import { MobileBottomSheet } from './mobile/MobilePrimitives';
import {
  ComputeBackendKind,
  ConnectedQpuNode,
  GateEnvelope,
  StepBatchReport,
} from '../types/workbench';
import { ENVELOPE_PRESETS } from '../engine/leanSpecs';

interface WorkspaceToolbarProps {
  backend: ComputeBackendKind;
  forceCpu: boolean;
  onToggleForceCpu: () => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onStepOnce: () => void;
  onReset: () => void;
  envelope: GateEnvelope;
  onApplyPreset: (preset: 'tight' | 'balanced' | 'throughput') => void;
  onChangeBatchWindow: (w: number) => void;
  viewMode3D: boolean;
  onToggleViewMode: () => void;
  latestReport: StepBatchReport | null;
  onOpenCommandPalette: () => void;
  fleetNodes: ConnectedQpuNode[];
  onOpenQpuConnect: () => void;
  onOpenMeshSync: () => void;
  onExportBundle: () => void;
}

const COMPACT_PRESETS: Array<{ key: 'tight' | 'balanced' | 'throughput'; label: string }> = [
  { key: 'tight', label: 'Tight' },
  { key: 'balanced', label: 'Balanced' },
  { key: 'throughput', label: 'Throughput' },
];

export const WorkspaceToolbar: React.FC<WorkspaceToolbarProps> = ({
  backend,
  forceCpu,
  onToggleForceCpu,
  isPlaying,
  onTogglePlay,
  onStepOnce,
  onReset,
  envelope,
  onApplyPreset,
  onChangeBatchWindow,
  viewMode3D,
  onToggleViewMode,
  latestReport,
  onOpenCommandPalette,
  fleetNodes,
  onOpenQpuConnect,
  onOpenMeshSync,
  onExportBundle,
}) => {
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);

  const activePreset =
    envelope.epsQ15 === ENVELOPE_PRESETS.tight.epsQ15
      ? 'tight'
      : envelope.epsQ15 === ENVELOPE_PRESETS.throughput.epsQ15
        ? 'throughput'
        : 'balanced';

  const isCpuMode = forceCpu || backend === 'cpu';
  const syncedNodes = fleetNodes.filter((n) => n.status === 'synced');
  const totalQubits = syncedNodes.reduce((acc, n) => acc + n.qubitCapacity, 0);
  const presetLabel = COMPACT_PRESETS.find((p) => p.key === activePreset)?.label ?? 'Balanced';

  return (
    <div className="relative border-b border-white/[0.07] bg-[#101218]/95 backdrop-blur-md">
      {/* Compact Mobile Transport Bar (< md) */}
      <div className="flex h-12 items-center justify-between gap-2 px-3 md:hidden">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePlay}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition-colors active:scale-[0.97] ${
              isPlaying
                ? 'bg-[#ff4d00] text-white'
                : 'border border-white/[0.1] bg-[#161922] text-[#E4E6EE]'
            }`}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isPlaying ? 'Live' : 'Paused'}</span>
          </button>
          <button
            type="button"
            onClick={onStepOnce}
            aria-label="Step one tick"
            className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-white/[0.08] bg-[#161922] text-[#C8CDD9] active:scale-[0.97]"
          >
            <StepForward className="h-4 w-4" />
          </button>
          <span className="ml-1 truncate font-mono text-[11px] tabular-nums text-[#8E94A4]">
            {presetLabel} · {envelope.batchWindowTicks}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setMobileControlsOpen(true)}
          className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#161922] px-3 text-xs font-medium text-white active:scale-[0.97]"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#ff6e30]" />
          <span>Controls</span>
        </button>
      </div>

      {/* Desktop Full Toolbar (md+) */}
      <div className="no-scrollbar mx-auto hidden h-[50px] max-w-[1440px] flex-nowrap items-center justify-between gap-3 overflow-x-auto snap-x px-3 pr-8 sm:px-5 text-xs md:flex">
        {/* Left Zone: Unified Transport Dock + Compute Engine + Live Clock */}
        <div className="flex shrink-0 items-center gap-2.5">
          {/* Segmented Transport Dock */}
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#161922] p-0.5">
            <button
              type="button"
              onClick={onTogglePlay}
              className={`snap-start inline-flex h-[30px] items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                isPlaying
                  ? 'bg-control text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                  : 'text-[#D6DAE6] hover:bg-white/[0.06] hover:text-white'
              }`}
              title={isPlaying ? 'Pause simulation stream (Space)' : 'Resume simulation stream (Space)'}
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{isPlaying ? 'Live' : 'Paused'}</span>
            </button>

            <button
              type="button"
              onClick={onStepOnce}
              className="inline-flex h-[30px] items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-[#9BA1B0] hover:bg-white/[0.06] hover:text-white whitespace-nowrap shrink-0 transition-colors"
              title="Advance one tick"
            >
              <StepForward className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Step</span>
            </button>

            <button
              type="button"
              onClick={onReset}
              className="inline-flex h-[30px] items-center justify-center rounded-md px-2 text-[#9BA1B0] hover:bg-white/[0.06] hover:text-white whitespace-nowrap shrink-0 transition-colors"
              title="Reset simulation stream"
              aria-label="Reset simulation stream"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <span className="h-4 w-px shrink-0 bg-white/[0.08]" aria-hidden="true" />

          {/* Compute Engine Toggle */}
          <button
            type="button"
            onClick={onToggleForceCpu}
            className={`inline-flex h-[30px] items-center gap-1.5 rounded-lg border px-2.5 font-mono text-[11px] whitespace-nowrap shrink-0 transition-colors ${
              isCpuMode
                ? 'border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/15'
                : 'border-white/[0.08] bg-[#161922] text-[#D6DAE6] hover:border-white/20 hover:text-white'
            }`}
            title="Switch between WebGPU compute shader and deterministic CPU Q15 kernel"
          >
            <Cpu className={`h-3.5 w-3.5 ${isCpuMode ? 'text-amber-300' : 'text-emerald-400'}`} />
            <span>{isCpuMode ? 'CPU Q15' : 'WebGPU'}</span>
          </button>

          {/* Single Unified QPU Mesh Indicator (no duplicate + Add QPU button) */}
          <button
            type="button"
            onClick={syncedNodes.length > 0 ? onOpenMeshSync : onOpenQpuConnect}
            className="inline-flex h-[30px] items-center gap-1.5 rounded-lg px-2 font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0 text-[#9BA1B0] transition-colors hover:bg-white/[0.05] hover:text-white"
            title={
              syncedNodes.length > 0
                ? 'Manage synced quantum hardware nodes'
                : 'Connect a quantum hardware node'
            }
          >
            <Network
              className={`h-3.5 w-3.5 ${
                syncedNodes.length > 0 ? 'text-emerald-400' : 'text-[#6F7587]'
              }`}
            />
            <span className={syncedNodes.length > 0 ? 'text-emerald-300' : 'text-[#9BA1B0]'}>
              {syncedNodes.length > 0
                ? `${syncedNodes.length} QPU · ${totalQubits}Q`
                : 'Sim Mesh'}
            </span>
          </button>

          {/* Quiet Inline Telemetry Clock */}
          {latestReport && (
            <div className="hidden 2xl:flex items-center gap-1.5 border-l border-white/[0.08] pl-2.5 font-mono text-[11px] tabular-nums text-[#7E8494] whitespace-nowrap">
              <span className="text-[#C8CDD9]">t{latestReport.tick}</span>
              <span aria-hidden="true">·</span>
              <span>{latestReport.executionUs.toFixed(0)} µs</span>
            </div>
          )}
        </div>

        {/* Right Zone: Envelope Mode, Batch Window, 3D/2D Toggle, Export, Command Palette */}
        <div className="flex shrink-0 items-center gap-2">
          {/* Envelope Profile Segmented Control (calm obsidian active state) */}
          <div
            role="group"
            aria-label="Gate envelope preset"
            className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#161922] p-0.5"
          >
            {COMPACT_PRESETS.map((item) => {
              const active = activePreset === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onApplyPreset(item.key)}
                  className={`h-[28px] rounded-md px-2.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                      : 'text-[#8B91A2] hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Batch Window Selector */}
          <div
            role="group"
            aria-label="Batch window ticks"
            className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#161922] p-0.5 font-mono text-[11px]"
          >
            <span className="hidden lg:inline px-1.5 text-[10px] text-[#6E7485]">Window</span>
            {[64, 256, 1024].map((w) => {
              const active = envelope.batchWindowTicks === w;
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => onChangeBatchWindow(w)}
                  className={`h-[28px] rounded-md px-2 tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-200 font-semibold shadow-[inset_0_1px_0_rgba(184,189,197,0.2)]'
                      : 'text-[#8B91A2] hover:text-white'
                  }`}
                >
                  {w}
                </button>
              );
            })}
          </div>

          <span className="h-4 w-px shrink-0 bg-white/[0.08]" aria-hidden="true" />

          {/* Tactile 3D / 2D Spatial Mode Switch */}
          <div
            role="group"
            aria-label="Viewport projection mode"
            className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#161922] p-0.5"
          >
            <button
              type="button"
              onClick={() => {
                if (!viewMode3D) onToggleViewMode();
              }}
              className={`inline-flex h-[28px] items-center gap-1 rounded-md px-2 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                viewMode3D
                  ? 'bg-white/[0.12] text-white'
                  : 'text-[#8B91A2] hover:text-white'
              }`}
              title="3D WebGL Constellation View"
            >
              <Box className="h-3 w-3" />
              <span>3D</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (viewMode3D) onToggleViewMode();
              }}
              className={`inline-flex h-[28px] items-center gap-1 rounded-md px-2 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                !viewMode3D
                  ? 'bg-white/[0.12] text-white'
                  : 'text-[#8B91A2] hover:text-white'
              }`}
              title="2D Matrix Grid View"
            >
              <Grid2x2 className="h-3 w-3" />
              <span>2D</span>
            </button>
          </div>

          {/* Export Bundle */}
          <button
            type="button"
            onClick={onExportBundle}
            className="inline-flex h-[32px] items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#161922] px-2.5 text-[11px] font-medium text-[#D6DAE6] hover:border-white/20 hover:text-white whitespace-nowrap shrink-0 transition-colors"
            title="Export complete formal audit JSON bundle"
          >
            <Download className="h-3.5 w-3.5 text-[#9BA1B0]" />
            <span className="hidden md:inline">Export</span>
          </button>

          {/* Command Palette */}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="hidden sm:inline-flex h-[32px] items-center gap-1 rounded-lg border border-white/[0.08] bg-[#161922] px-2 font-mono text-[11px] text-[#8B91A2] hover:border-white/20 hover:text-white whitespace-nowrap shrink-0 transition-colors"
            title="Command Palette (Ctrl/Cmd + K)"
          >
            <Command className="h-3 w-3" />
            <span>K</span>
          </button>
        </div>
      </div>

      {/* Subtle right-edge scroll fade on tablet */}
      <div
        aria-hidden="true"
        className="pointer-events-none hidden md:block lg:hidden absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#101218] via-[#101218]/80 to-transparent"
      />

      {/* Mobile Simulation & Envelope Controls Bottom Sheet */}
      <MobileBottomSheet
        open={mobileControlsOpen}
        onClose={() => setMobileControlsOpen(false)}
        title="Simulation Controls"
        subtitle={
          latestReport
            ? `Tick ${latestReport.tick} · ${latestReport.executionUs.toFixed(0)} µs · ${isCpuMode ? 'CPU Q15' : 'WebGPU'}`
            : isCpuMode
            ? 'Deterministic CPU Q15 Kernel'
            : 'WebGPU Compute Stream'
        }
      >
        <div className="space-y-4">
          {/* Stream Transport & Engine */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onTogglePlay}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold ${
                isPlaying
                  ? 'bg-[#ff4d00] text-white'
                  : 'border border-white/[0.1] bg-[#181B24] text-white'
              }`}
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={onStepOnce}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#181B24] text-xs font-medium text-[#D6DAE6]"
            >
              <StepForward className="h-4 w-4" />
              <span>Step</span>
            </button>
            <button
              type="button"
              onClick={onReset}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#181B24] text-xs font-medium text-[#D6DAE6]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reset</span>
            </button>
          </div>

          {/* Envelope Preset */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[#8E94A4]">Gate Envelope Profile</div>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-white/[0.08] bg-[#0D1017] p-1">
              {COMPACT_PRESETS.map((item) => {
                const active = activePreset === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onApplyPreset(item.key)}
                    className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors ${
                      active ? 'bg-white/[0.12] text-white' : 'text-[#8B91A2]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Batch Window */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[#8E94A4]">Batch Window (Ticks)</div>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-white/[0.08] bg-[#0D1017] p-1 font-mono text-xs">
              {[64, 256, 1024].map((w) => {
                const active = envelope.batchWindowTicks === w;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => onChangeBatchWindow(w)}
                    className={`min-h-[40px] rounded-lg tabular-nums transition-colors ${
                      active ? 'bg-[#ff4d00]/20 text-white font-semibold' : 'text-[#8B91A2]'
                    }`}
                  >
                    {w}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compute Engine & 3D/2D Mode */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onToggleForceCpu}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#181B24] px-3 font-mono text-xs text-white"
            >
              <Cpu className={`h-4 w-4 ${isCpuMode ? 'text-[#ff6e30]' : 'text-emerald-400'}`} />
              <span>{isCpuMode ? 'CPU Q15' : 'WebGPU'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleViewMode}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#181B24] px-3 text-xs font-medium text-white"
            >
              {viewMode3D ? <Box className="h-4 w-4 text-[#ff6e30]" /> : <Grid2x2 className="h-4 w-4 text-[#ff6e30]" />}
              <span>{viewMode3D ? '3D Lattice' : '2D Matrix'}</span>
            </button>
          </div>

          {/* Mesh, Export, Command Palette */}
          <div className="grid grid-cols-2 gap-2 border-t border-white/[0.08] pt-3">
            <button
              type="button"
              onClick={() => {
                setMobileControlsOpen(false);
                if (syncedNodes.length > 0) onOpenMeshSync();
                else onOpenQpuConnect();
              }}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#181B24] px-3 text-xs font-medium text-[#D6DAE6]"
            >
              <Network className="h-4 w-4 text-emerald-400" />
              <span>{syncedNodes.length > 0 ? `${syncedNodes.length} QPU · ${totalQubits}Q` : 'Connect QPU'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileControlsOpen(false);
                onExportBundle();
              }}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#181B24] px-3 text-xs font-medium text-[#D6DAE6]"
            >
              <Download className="h-4 w-4 text-[#9BA1B0]" />
              <span>Export Audit</span>
            </button>
          </div>
        </div>
      </MobileBottomSheet>
    </div>
  );
};
