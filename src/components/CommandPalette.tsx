import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Activity, OctagonX, Search, X } from 'lucide-react';
import { hilbertJepaController } from '../engine/hilbertJepaController';
import { jepaFunctionBus } from '../engine/jepaFunctionBus';
import { useHilbertJepaSnapshot } from './useHilbertJepa';

export interface CommandPaletteAction {
  id: string;
  label: string;
  detail: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  actions: CommandPaletteAction[];
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onClose, actions }) => {
  const [query, setQuery] = useState('');
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const busSnap = useSyncExternalStore(
    jepaFunctionBus.subscribe,
    jepaFunctionBus.getSnapshot,
    jepaFunctionBus.getSnapshot,
  );
  const hilbertSnap = useHilbertJepaSnapshot();

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.shiftKey) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const rankedActions = useMemo(() => {
    const predictedMods = new Map<string, number>();
    busSnap.predictedNextActions.forEach((p, idx) => {
      if (!predictedMods.has(p.moduleId)) {
        predictedMods.set(p.moduleId, p.confidencePct + (4 - idx) * 5);
      }
    });

    const jepaBuiltins: CommandPaletteAction[] = [
      {
        id: 'jepa-toggle-killswitch',
        label: hilbertSnap.killSwitchEngaged
          ? 'JEPA: Resume Autopilot'
          : 'JEPA: Engage Kill-Switch',
        detail: hilbertSnap.killSwitchEngaged ? 'Autopilot halted' : 'Halt autopilot & chains',
        run: () => {
          hilbertJepaController.toggleKillSwitch();
        },
      },
      {
        id: 'jepa-sync-backend',
        label: 'JEPA: Sync Backend Evolution',
        detail: `${busSnap.totalInvocations} routed · ${busSnap.backendSyncStatus}`,
        run: () => {
          void jepaFunctionBus.syncWithBackendEvolution();
        },
      },
    ];

    const combined = [...actions, ...jepaBuiltins];
    const q = query.trim().toLowerCase();
    const filtered = combined.filter(
      (a) => a.label.toLowerCase().includes(q) || a.detail.toLowerCase().includes(q),
    );

    if (q.length > 0) return filtered;

    return [...filtered].sort((a, b) => {
      const scoreA =
        Array.from(predictedMods.entries()).reduce(
          (best, [mod, sc]) =>
            a.id.toLowerCase().includes(mod) || a.label.toLowerCase().includes(mod)
              ? Math.max(best, sc)
              : best,
          0,
        ) + (a.id.startsWith('jepa-') ? 12 : 0);
      const scoreB =
        Array.from(predictedMods.entries()).reduce(
          (best, [mod, sc]) =>
            b.id.toLowerCase().includes(mod) || b.label.toLowerCase().includes(mod)
              ? Math.max(best, sc)
              : best,
          0,
        ) + (b.id.startsWith('jepa-') ? 12 : 0);
      return scoreB - scoreA;
    });
  }, [actions, busSnap.backendSyncStatus, busSnap.predictedNextActions, busSnap.totalInvocations, hilbertSnap.killSwitchEngaged, query]);

  if (!open) return null;

  return (
    <div
      className="wb-lightbox-backdrop fixed inset-0 z-50 flex items-start justify-center px-3 pt-4 sm:px-4 sm:pt-[10vh]"
      onClick={onClose}
    >
      <div
        className="wb-lightbox-surface w-full max-w-lg overflow-hidden rounded-2xl border"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
      >
        <div aria-hidden="true" className="wb-modal-blur-a" />
        <div aria-hidden="true" className="wb-modal-blur-b" />

        <div className="relative z-10 flex items-center gap-2.5 border-b border-white/[0.08] bg-[#0D1018]/55 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[#FF7A3D]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to studio, deploy Willow, run chains, or audit..."
            className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder-[#6E7891] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#8E98B0] transition-colors hover:bg-white/[0.07] hover:text-white"
            aria-label="Close command palette"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative z-10 max-h-[68dvh] sm:max-h-80 overflow-y-auto p-2.5 space-y-1">
          {rankedActions.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-[#8E98B0]">
              No matching commands found.
            </div>
          ) : (
            rankedActions.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  jepaFunctionBus.invoke(
                    busSnap.activeModuleId,
                    `palette:${item.id}`,
                    () => item.run(),
                    { summary: `Command Palette: ${item.label}` },
                  );
                  onClose();
                }}
                className="wb-jepa-card wb-jepa-card--interactive flex min-h-[42px] w-full flex-col justify-center gap-0.5 px-3 py-2 text-left sm:min-h-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
              >
                <span className="relative z-10 truncate text-xs font-medium text-white">{item.label}</span>
                <span className="relative z-10 shrink-0 font-mono text-[10.5px] text-[#8E98B0] sm:text-right">{item.detail}</span>
              </button>
            ))
          )}
        </div>

        <div className="relative z-10 flex items-center justify-between gap-2 border-t border-white/[0.08] bg-[#0B0D14]/65 px-4 py-2 font-mono text-[10.5px] text-[#858B9D] tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            {hilbertSnap.killSwitchEngaged ? (
              <OctagonX className="h-3 w-3 text-rose-400" />
            ) : (
              <Activity className="h-3 w-3 text-emerald-400" />
            )}
            <span>{hilbertSnap.killSwitchEngaged ? 'JEPA Halted' : 'JEPA Active'}</span>
            <span className="text-white/20">·</span>
            <span>Hilbert {hilbertSnap.hilbertFidelityPct.toFixed(1)}%</span>
          </span>
          <span className="text-[#6E7588]">⌘J Chains · Esc Close</span>
        </div>
      </div>
    </div>
  );
};
