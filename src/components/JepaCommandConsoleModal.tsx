import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Command,
  OctagonX,
  Play,
  RotateCcw,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  COMMAND_CHAIN_RECIPES,
  UNIVERSAL_COMMAND_CATALOG,
  hilbertJepaController,
  parseNaturalCommandChain,
  type JepaCommandCatalogItem,
  type UniversalCommandStep,
} from '../engine/hilbertJepaController';
import { useHilbertJepaSnapshot } from './useHilbertJepa';

interface JepaCommandConsoleModalProps {
  open: boolean;
  onClose: () => void;
  onShowToast?: (msg: string) => void;
}

type ChainCategoryFilter = 'all' | JepaCommandCatalogItem['category'];

const CATEGORY_TABS: Array<{ id: ChainCategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'Google Willow & Hardware', label: 'Willow & QPU' },
  { id: 'Hilbert Mesh & 3-Bit', label: 'Hilbert' },
  { id: 'Compiler & Proofs', label: 'Compiler & Audit' },
  { id: 'Navigation', label: 'Studios' },
];

export const JepaCommandConsoleModal: React.FC<JepaCommandConsoleModalProps> = ({
  open,
  onClose,
  onShowToast,
}) => {
  const snap = useHilbertJepaSnapshot();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ChainCategoryFilter>('all');
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.shiftKey) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const parsedSteps = useMemo<UniversalCommandStep[]>(() => {
    if (!query.trim()) return [];
    return parseNaturalCommandChain(query);
  }, [query]);

  const filteredCatalog = useMemo(() => {
    const q = query.trim().toLowerCase();
    return UNIVERSAL_COMMAND_CATALOG.filter((cmd) => {
      if (category !== 'all' && cmd.category !== category) return false;
      if (!q) return true;
      return `${cmd.label} ${cmd.detail} ${cmd.command} ${cmd.category}`.toLowerCase().includes(q);
    });
  }, [category, query]);

  const reversibleUndoCount = useMemo(
    () => snap.undoTrail.filter((u) => !u.reverted).length,
    [snap.undoTrail],
  );

  if (!open) return null;

  const runSteps = async (title: string, steps: readonly UniversalCommandStep[]) => {
    if (steps.length === 0) {
      setFeedback('Type a chain (e.g. "deploy willow then batch qir then certify 200k").');
      return;
    }
    setRunning(true);
    setFeedback(null);
    try {
      const result = await hilbertJepaController.executeCommandChain(title, steps, 'chain');
      if (result.ok) {
        onShowToast?.(
          `Executed ${result.executedCount} step${result.executedCount === 1 ? '' : 's'}: ${title}`,
        );
        setQuery('');
        onClose();
      } else {
        setFeedback(result.message);
      }
    } finally {
      setRunning(false);
    }
  };

  const toStep = (item: JepaCommandCatalogItem): UniversalCommandStep => ({
    id: `cat_${item.id}_${Date.now()}`,
    command: item.command,
    label: item.label,
    detail: item.detail,
    targetTab: item.targetTab,
    params: item.params,
  });

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedSteps.length > 0) {
      void runSteps(query.trim(), parsedSteps);
      return;
    }
    if (filteredCatalog.length > 0) {
      const first = filteredCatalog[0];
      void runSteps(first.label, [toStep(first)]);
    }
  };

  return (
    <div
      className="wb-lightbox-backdrop fixed inset-0 z-50 flex items-start justify-center px-3 pt-[7vh] sm:px-4"
      role="dialog"
      aria-modal="true"
      aria-label="JEPA Command Chainer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="wb-lightbox-surface flex max-h-[82dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border text-[#E8EBF2]">
        {/* Ambient Drifting Gradient Blurs (matches unified lightbox system) */}
        <div aria-hidden="true" className="wb-modal-blur-a" />
        <div aria-hidden="true" className="wb-modal-blur-b" />

        {/* Clean Single-Row Glass Search & Chain Bar */}
        <form
          onSubmit={handleSubmitForm}
          className="relative z-10 flex items-center gap-2.5 border-b border-white/[0.08] bg-[#0D1018]/55 px-4 py-3.5"
        >
          <Command className="h-4 w-4 shrink-0 text-[#FF7A3D]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Chain commands (e.g. "deploy willow then batch qir then certify 200k")'
            className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-[#6E7588] focus:outline-none"
          />
          {parsedSteps.length > 0 && (
            <button
              type="submit"
              disabled={running}
              className="wb-orange-cta inline-flex h-7.5 shrink-0 items-center gap-1 rounded-lg px-3 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-50"
            >
              <Play className="h-3 w-3 shrink-0" />
              <span>Run {parsedSteps.length}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close JEPA Command Console"
            className="inline-flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg text-[#8E95A7] transition-colors hover:bg-white/[0.07] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </form>

        {/* Kill-Switch Notice (only shown when halted) */}
        {snap.killSwitchEngaged && (
          <div className="relative z-10 flex items-center justify-between gap-3 border-b border-rose-500/30 bg-rose-500/12 px-4 py-2 text-xs text-rose-200">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <OctagonX className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              <span className="truncate">Autopilot halted — manual chains remain available.</span>
            </span>
            <button
              type="button"
              onClick={() => {
                hilbertJepaController.resumeFromKillSwitch();
                onShowToast?.('JEPA Autopilot resumed.');
              }}
              className="shrink-0 rounded-md border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30 whitespace-nowrap"
            >
              Resume
            </button>
          </div>
        )}

        {/* Parsed Multi-Step Preview */}
        {parsedSteps.length > 0 && (
          <div className="relative z-10 border-b border-white/[0.08] bg-white/[0.025] px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              {parsedSteps.map((step, idx) => (
                <React.Fragment key={step.id}>
                  <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#0B0D14]/80 px-2 py-1 text-[#ECEEF4]">
                    <span className="text-[#FF7A3D]">{idx + 1}.</span>
                    <span>{step.label}</span>
                  </span>
                  {idx < parsedSteps.length - 1 && (
                    <ArrowRight className="h-3 w-3 shrink-0 text-[#666D7E]" />
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>
        )}

        {feedback && (
          <div className="relative z-10 border-b border-amber-400/25 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
            {feedback}
          </div>
        )}

        {/* Scrollable Content — Zero Horizontal Overflow */}
        <div className="relative z-10 flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 space-y-4">
          {/* Curated 1-Click Cross-Studio Recipes */}
          {!query.trim() && category === 'all' && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-medium text-[#C8D0E0]">Quick Workflows</h3>
                <span className="text-[11px] text-[#787F92]">1-click multi-studio chains</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {COMMAND_CHAIN_RECIPES.map((recipe) => (
                  <button
                    key={recipe.id}
                    type="button"
                    disabled={running}
                    onClick={() => void runSteps(recipe.title, recipe.steps)}
                    className="wb-jepa-card wb-jepa-card--interactive flex min-w-0 flex-col justify-between p-3.5 text-left disabled:opacity-50"
                  >
                    <div className="relative z-10 flex min-w-0 items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-white">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#FF7A3D]" />
                        <span className="truncate">{recipe.title}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-[#858B9D]">
                        {recipe.steps.length} steps
                      </span>
                    </div>
                    <p className="relative z-10 mt-1.5 line-clamp-2 text-[11.5px] leading-snug text-[#949CAE]">
                      {recipe.summary}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Category Filter + Clean Action List */}
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Filter command categories"
                className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0A0C12]/75 p-0.5 text-[11px] font-medium"
              >
                {CATEGORY_TABS.map((t) => {
                  const active = category === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setCategory(t.id)}
                      className={`shrink-0 rounded-md px-2.5 py-1 transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#1F2433] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                          : 'text-[#8B91A2] hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
              <span className="font-mono text-[10.5px] tabular-nums text-[#787F92]">
                {filteredCatalog.length} actions
              </span>
            </div>

            {filteredCatalog.length === 0 ? (
              <div className="wb-jepa-card px-4 py-6 text-center text-xs text-[#8E95A7]">
                <span className="relative z-10">No matching commands. Press Enter to parse as a custom chain.</span>
              </div>
            ) : (
              <div className="space-y-1.5">
                {filteredCatalog.map((cmd) => (
                  <button
                    key={cmd.id}
                    type="button"
                    disabled={running}
                    onClick={() => void runSteps(cmd.label, [toStep(cmd)])}
                    className="wb-jepa-card wb-jepa-card--interactive flex w-full min-w-0 items-center justify-between gap-3 px-3.5 py-2.5 text-left disabled:opacity-50"
                  >
                    <div className="relative z-10 min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-white">{cmd.label}</div>
                      <div className="mt-0.5 truncate text-[11px] text-[#8E95A7]">{cmd.detail}</div>
                    </div>
                    <span className="relative z-10 inline-flex shrink-0 items-center gap-1 font-mono text-[10.5px] text-[#9AA2B5]">
                      {cmd.command !== 'nav_tab' && <Zap className="h-3 w-3 text-[#FF7A3D]" />}
                      <span>Run</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Quiet Minimal Footer */}
        <div className="relative z-10 flex items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0B0D14]/65 px-4 py-2.5 font-mono text-[10.5px] tabular-nums text-[#858B9D]">
          <div className="flex items-center gap-2">
            <span>Hilbert {snap.hilbertFidelityPct.toFixed(1)}%</span>
            {reversibleUndoCount > 0 && (
              <>
                <span className="text-white/20">·</span>
                <button
                  type="button"
                  onClick={() => {
                    const res = hilbertJepaController.undoLastMove();
                    if (res.ok) onShowToast?.(res.message);
                  }}
                  className="inline-flex items-center gap-1 text-[#DCE2EE] hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Undo ({reversibleUndoCount})</span>
                </button>
              </>
            )}
          </div>
          <span className="text-[#6E7588]">Shift+Esc Kill-Switch · Esc Close</span>
        </div>
      </div>
    </div>
  );
};
