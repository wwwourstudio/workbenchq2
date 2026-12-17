import React from 'react';
import {
  Activity,
  Command,
  OctagonX,
  Play,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { hilbertJepaController } from '../engine/hilbertJepaController';
import { useHilbertJepaSnapshot } from './useHilbertJepa';

interface GlobalJepaControlStripProps {
  onOpenCommandConsole: () => void;
  onOpenHilbertInspector: () => void;
  onShowToast?: (msg: string) => void;
}

export const GlobalJepaControlStrip: React.FC<GlobalJepaControlStripProps> = ({
  onOpenCommandConsole,
  onOpenHilbertInspector,
  onShowToast,
}) => {
  const snap = useHilbertJepaSnapshot();
  // Fidelity compares predictions with measured channels; with no measured channel yet the number
  // is a placeholder, so show a dash instead.
  const hasMeasuredSignal = snap.channels.some((c) => c.actualReQ15 !== 0 || c.actualImQ15 !== 0);
  const isHalted = snap.killSwitchEngaged;
  const latestUndo = snap.undoTrail.find((u) => !u.reverted) ?? null;

  const handleToggleKillSwitch = () => {
    const nextEngaged = hilbertJepaController.toggleKillSwitch();
    onShowToast?.(
      nextEngaged
        ? 'JEPA Kill-Switch engaged — autopilot, chains, evolution, and Agent Army halted.'
        : 'JEPA Autopilot resumed.',
    );
  };

  const handleUndo = () => {
    const res = hilbertJepaController.undoLastMove();
    if (res.ok) {
      onShowToast?.(res.message);
    }
  };

  const fidelityTone =
    snap.hilbertFidelityPct >= 92
      ? 'text-emerald-300'
      : snap.hilbertFidelityPct >= 75
        ? 'text-amber-300'
        : 'text-rose-300';

  return (
    <div
      role="region"
      aria-label="JEPA Autopilot and Kill-Switch Controls"
      className={`wb-killswitch-bar shrink-0 px-3 py-1.5 sm:px-4 ${
        isHalted ? 'wb-killswitch-bar--halted' : ''
      }`}
    >
      <div className="relative z-10 flex items-center justify-between gap-3">
        {/* Left: Quiet Live Status + Single Essential Fidelity Readout */}
        <button
          type="button"
          onClick={onOpenHilbertInspector}
          title="Open JEPA Inspector & Hilbert Manifold"
          className="group inline-flex min-w-0 items-center gap-2 text-left text-[11.5px] transition-colors hover:text-white whitespace-nowrap"
        >
          <Activity
            className={`h-3.5 w-3.5 shrink-0 ${
              isHalted
                ? 'text-rose-400'
                : snap.activeChainStatus?.running
                  ? 'text-[#FF7A3D]'
                  : 'text-emerald-400'
            }`}
            aria-hidden="true"
          />
          <span className={`font-medium ${isHalted ? 'text-rose-200' : 'text-[#ECEEF4]'}`}>
            {isHalted
              ? 'JEPA Halted'
              : snap.activeChainStatus?.running
                ? `Running ${snap.activeChainStatus.completedSteps + 1}/${snap.activeChainStatus.totalSteps}`
                : snap.autopilotEnabled
                  ? 'JEPA Autopilot'
                  : 'JEPA Manual'}
          </span>
          <span className="text-white/20" aria-hidden="true">·</span>
          <span className="font-mono text-[11px] tabular-nums text-[#8F96A8]">
            Hilbert{' '}
            {hasMeasuredSignal ? (
              <strong className={`font-semibold ${fidelityTone}`}>{snap.hilbertFidelityPct.toFixed(1)}%</strong>
            ) : (
              <strong className="font-semibold text-[#8F96A8]" title="No measured signal yet: the overlap needs real channel readings">
                —
              </strong>
            )}
          </span>
          {snap.vaultFrames.length > 0 && (
            <>
              <span className="hidden text-white/20 md:inline" aria-hidden="true">·</span>
              <span className="hidden font-mono text-[11px] tabular-nums text-[#7F8699] md:inline">
                {snap.vaultFrames.length} saved
              </span>
            </>
          )}
        </button>

        {/* Right: Minimal Frosted Action Controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenCommandConsole}
            title="Universal JEPA Command Chainer (⌘J)"
            className="wb-jepa-card wb-jepa-card--interactive inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium text-[#E4E7F0] whitespace-nowrap hover:text-white"
          >
            <span className="relative z-10 inline-flex items-center gap-1.5">
              <Command className="h-3 w-3 text-[#FF7A3D]" />
              <span>Chain</span>
              <kbd className="hidden font-mono text-[9.5px] text-[#7E8598] sm:inline">⌘J</kbd>
            </span>
          </button>

          {latestUndo && (
            <button
              type="button"
              onClick={handleUndo}
              title={`Undo: ${latestUndo.label} (⌘⇧Z)`}
              className="wb-jepa-card wb-jepa-card--interactive inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium text-[#D6DAE6] whitespace-nowrap hover:text-white"
            >
              <span className="relative z-10 inline-flex items-center gap-1">
                <RotateCcw className="h-3 w-3 text-[#9BA1B0]" />
                <span>Undo</span>
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenHilbertInspector}
            title="Open JEPA Inspector"
            className="wb-jepa-card wb-jepa-card--interactive inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium text-[#D6DAE6] whitespace-nowrap hover:text-white"
          >
            <span className="relative z-10 inline-flex items-center gap-1.5">
              <SlidersHorizontal className="h-3 w-3 text-[#9BA1B0]" />
              <span className="hidden sm:inline">Inspector</span>
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleKillSwitch}
            aria-pressed={isHalted}
            title="Instant JEPA Kill-Switch (Shift+Esc)"
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
              isHalted
                ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                : 'border-rose-500/35 bg-rose-500/12 text-rose-200 hover:border-rose-400/55 hover:bg-rose-500/20'
            }`}
          >
            {isHalted ? (
              <>
                <Play className="h-3 w-3 shrink-0" />
                <span>Resume</span>
              </>
            ) : (
              <>
                <OctagonX className="h-3 w-3 shrink-0" />
                <span>Kill-Switch</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
