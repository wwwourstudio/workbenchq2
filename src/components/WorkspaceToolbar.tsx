import React from 'react';
import {
  Command,
  Download,
  Network,
  Pause,
  Play,
  Plus,
  RotateCcw,
  StepForward,
} from 'lucide-react';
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
  const activePreset =
    envelope.epsQ15 === ENVELOPE_PRESETS.tight.epsQ15
      ? 'tight'
      : envelope.epsQ15 === ENVELOPE_PRESETS.throughput.epsQ15
      ? 'throughput'
      : 'balanced';

  const syncedNodes = fleetNodes.filter((n) => n.status === 'synced');
  const totalQubits = syncedNodes.reduce((acc, n) => acc + n.qubitCapacity, 0);

  return (
    <div className="relative border-b border-white/[0.08] bg-[#15171D]">
      <div className="no-scrollbar mx-auto flex h-12 sm:h-11 max-w-[1440px] flex-nowrap items-center justify-between gap-2.5 sm:gap-3 overflow-x-auto snap-x px-3 pr-7 sm:px-5 text-xs">
        {/* Left: Playback, Compute Backend, Mesh */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onTogglePlay}
              className={`snap-start flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded px-2.5 sm:px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                isPlaying
                  ? 'bg-[#FF5516] text-white'
                  : 'text-[#D4D4DC] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              <span>{isPlaying ? 'Live' : 'Paused'}</span>
            </button>
            <button
              type="button"
              onClick={onStepOnce}
              className="flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded px-2.5 sm:px-2 py-1 text-[11px] font-medium text-[#8E8E98] hover:bg-white/[0.05] hover:text-white whitespace-nowrap shrink-0 transition-colors"
              title="Advance one tick"
            >
              <StepForward className="h-3 w-3" />
              <span>Step</span>
            </button>
            <button
              type="button"
              onClick={onReset}
              className="flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded px-2.5 sm:px-2 py-1 text-[11px] font-medium text-[#8E8E98] hover:bg-white/[0.05] hover:text-white whitespace-nowrap shrink-0 transition-colors"
              title="Reset tick stream"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          </div>

          <span className="h-3.5 w-px shrink-0 bg-white/[0.08]" aria-hidden="true" />

          <button
            type="button"
            onClick={onToggleForceCpu}
            className="flex min-h-[36px] sm:min-h-0 items-center rounded px-2.5 sm:px-2 py-1 font-mono text-[11px] text-[#D4D4DC] hover:bg-white/[0.05] hover:text-white whitespace-nowrap shrink-0 transition-colors"
            title="Toggle between WebGPU compute and deterministic CPU fallback"
          >
            {forceCpu || backend === 'cpu' ? 'CPU Q15' : 'wgpu'}
          </button>

          <span className="h-3.5 w-px shrink-0 bg-white/[0.08]" aria-hidden="true" />

          <button
            type="button"
            onClick={onOpenMeshSync}
            className="flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded px-2.5 sm:px-2 py-1 font-mono text-[11px] text-emerald-400 hover:bg-emerald-500/10 whitespace-nowrap shrink-0 transition-colors tabular-nums"
            title="Manage synced online quantum computers"
          >
            <Network className="h-3 w-3" />
            <span>
              {syncedNodes.length} QPU{syncedNodes.length === 1 ? '' : 's'} · {totalQubits}Q
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenQpuConnect}
            className="flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded px-2.5 sm:px-2 py-1 text-[11px] font-medium text-[#A1A1AA] hover:bg-white/[0.05] hover:text-white whitespace-nowrap shrink-0 transition-colors"
            title="Add QPU node"
          >
            <Plus className="h-3 w-3 text-[#FF5516]" />
            <span>Add QPU</span>
          </button>

          {latestReport && (
            <div className="hidden 2xl:flex items-center gap-2 border-l border-white/[0.08] pl-2 font-mono text-[11px] text-[#8E8E98] tabular-nums whitespace-nowrap">
              <span>T{latestReport.tick}</span>
              <span aria-hidden="true">·</span>
              <span>{latestReport.executionUs.toFixed(1)} µs</span>
            </div>
          )}
        </div>

        {/* Right: Single-line Envelope Presets, Batch Window, View, Export, Palette */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex items-center gap-0.5 rounded bg-white/[0.04] p-0.5">
            {COMPACT_PRESETS.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onApplyPreset(item.key)}
                className={`rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  activePreset === item.key
                    ? 'bg-white text-[#050505]'
                    : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 rounded bg-white/[0.04] p-0.5 font-mono text-[11px]">
            {[64, 256, 1024].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => onChangeBatchWindow(w)}
                className={`rounded px-1.5 py-0.5 tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                  envelope.batchWindowTicks === w
                    ? 'bg-[#FF5516] text-white'
                    : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                W={w}
              </button>
            ))}
          </div>

          <span className="h-3.5 w-px shrink-0 bg-white/[0.08]" aria-hidden="true" />

          <button
            type="button"
            onClick={onToggleViewMode}
            className="rounded px-2 py-1 text-[11px] font-medium text-[#D4D4DC] hover:bg-white/[0.05] hover:text-white whitespace-nowrap shrink-0 transition-colors"
          >
            {viewMode3D ? '3D Lattice' : '2D Lite'}
          </button>

          <button
            type="button"
            onClick={onExportBundle}
            className="flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#D4D4DC] hover:bg-white/[0.05] hover:text-white whitespace-nowrap shrink-0 transition-colors"
            title="Export complete formal audit JSON bundle"
          >
            <Download className="h-3 w-3" />
            <span>Export</span>
          </button>

          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded border border-white/[0.08] px-2.5 sm:px-2 py-0.5 font-mono text-[11px] text-[#8E8E98] hover:border-white/25 hover:text-white whitespace-nowrap shrink-0 transition-colors"
            title="Command Palette (Ctrl/Cmd + K)"
          >
            <Command className="h-3 w-3" />
            <span>K</span>
          </button>
        </div>
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[#15171D] via-[#15171D]/80 to-transparent md:hidden"
      />
    </div>
  );
};
