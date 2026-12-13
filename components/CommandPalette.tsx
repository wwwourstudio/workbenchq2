import React, { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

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

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filtered = actions.filter(
    (a) => a.label.toLowerCase().includes(q) || a.detail.toLowerCase().includes(q),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 px-3 pt-4 backdrop-blur-xs sm:px-4 sm:pt-24"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl sm:rounded-lg border border-white/[0.14] bg-[#0B0B0E] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        <div className="flex items-center gap-2 border-b border-white/[0.08] px-3.5 py-2.5 sm:px-4 sm:py-3">
          <Search className="h-4 w-4 shrink-0 text-[#8E8E98]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to view, apply envelope preset, or run verification..."
            className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder-[#6B6B76] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
            aria-label="Close command palette"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[68dvh] sm:max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-[#8E8E98]">
              No matching commands found.
            </div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.run();
                  onClose();
                }}
                className="flex min-h-[44px] w-full flex-col justify-center gap-0.5 rounded-lg px-3 py-2 text-left transition-colors hover:bg-white/[0.06] sm:min-h-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:py-2.5"
              >
                <span className="text-xs font-medium text-white">{item.label}</span>
                <span className="font-mono text-[11px] text-[#8E8E98] sm:text-right">{item.detail}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
