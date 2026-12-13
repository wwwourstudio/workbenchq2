import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Code2,
  Compass,
  Cpu,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Swords,
} from 'lucide-react';
import {
  ChatThreadDoc,
  ConnectedQpuNode,
  QuantumWorkspaceDoc,
  SavedResearchReport,
  UserProfileDoc,
  VerifiedQuantumRunDoc,
  WikiPaperDoc,
} from '../types/workbench';
import {
  buildSearchSuggestionPool,
  SearchSuggestionItem,
  SuggestionIconKey,
} from '../engine/searchSuggestionEngine';

interface RotatingSearchSuggestionsProps {
  userProfile: UserProfileDoc | null;
  hasConnectedQpu: boolean;
  fleetNodes?: ConnectedQpuNode[];
  threads: ChatThreadDoc[];
  wikiPapers?: WikiPaperDoc[];
  savedReports?: SavedResearchReport[];
  workspaces?: QuantumWorkspaceDoc[];
  verifiedRuns?: VerifiedQuantumRunDoc[];
  streaming: boolean;
  composerHasText?: boolean;
  onSelectPrompt: (prompt: string) => void;
}

type CardPhase = 'initial' | 'visible' | 'exiting' | 'entering';

interface SlotState {
  item: SearchSuggestionItem;
  phase: CardPhase;
}

const ICON_MAP: Record<SuggestionIconKey, React.ComponentType<{ className?: string }>> = {
  shield: ShieldCheck,
  cpu: Cpu,
  sliders: Sliders,
  sparkles: Sparkles,
  compass: Compass,
  activity: Activity,
  book: BookOpen,
  code: Code2,
  swords: Swords,
};

const SLOT_COUNT = 2;
const FADE_OUT_MS = 420;
const VISITOR_ROTATE_INTERVAL_MS = 3800;
const LOGGED_IN_ROTATE_INTERVAL_MS = 4800;

export const RotatingSearchSuggestions: React.FC<RotatingSearchSuggestionsProps> = memo(
  ({
    userProfile,
    hasConnectedQpu,
    fleetNodes,
    threads,
    wikiPapers,
    savedReports,
    workspaces,
    verifiedRuns,
    streaming,
    composerHasText = false,
    onSelectPrompt,
  }) => {
    // Build a stable signature for user history so we only rebuild the pool when meaningful data changes
    const historyFingerprint = useMemo(() => {
      const uid = userProfile?.uid ?? 'guest';
      const threadSig = threads
        .slice(0, 6)
        .map((t) => `${t.id}:${t.title}`)
        .join('|');
      const reportSig = (savedReports ?? [])
        .slice(0, 4)
        .map((r) => `${r.id}:${r.title}`)
        .join('|');
      const paperSig = (wikiPapers ?? [])
        .slice(0, 4)
        .map((p) => `${p.id}:${p.domain}:${p.title}`)
        .join('|');
      const wsSig = (workspaces ?? [])
        .slice(0, 3)
        .map((w) => `${w.id}:${w.name}`)
        .join('|');
      const runSig = (verifiedRuns ?? [])
        .slice(0, 3)
        .map((v) => `${v.id}:${v.label}`)
        .join('|');
      return `${uid}::${hasConnectedQpu ? '1' : '0'}::${threadSig}::${reportSig}::${paperSig}::${wsSig}::${runSig}`;
    }, [
      userProfile?.uid,
      hasConnectedQpu,
      threads,
      savedReports,
      wikiPapers,
      workspaces,
      verifiedRuns,
    ]);

    const { items: pool, isPersonalized } = useMemo(
      () =>
        buildSearchSuggestionPool({
          userProfile,
          hasConnectedQpu,
          fleetNodes,
          threads,
          wikiPapers,
          savedReports,
          workspaces,
          verifiedRuns,
        }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [historyFingerprint],
    );

    const [slots, setSlots] = useState<SlotState[]>(() =>
      pool.slice(0, SLOT_COUNT).map((item) => ({ item, phase: 'initial' })),
    );
    const [isHovering, setIsHovering] = useState(false);
    const [isFocused, setIsFocused] = useState(false);
    const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

    const poolRef = useRef<SearchSuggestionItem[]>(pool);
    const cursorRef = useRef<number>(SLOT_COUNT);
    const nextSlotRef = useRef<number>(0);
    const timersRef = useRef<number[]>([]);
    const prevFingerprintRef = useRef<string>(historyFingerprint);

    poolRef.current = pool;

    useEffect(() => {
      if (typeof window === 'undefined' || !window.matchMedia) return;
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      const update = () => setPrefersReducedMotion(mq.matches);
      update();
      mq.addEventListener?.('change', update);
      return () => mq.removeEventListener?.('change', update);
    }, []);

    const clearPendingTimers = useCallback(() => {
      for (const id of timersRef.current) {
        window.clearTimeout(id);
      }
      timersRef.current = [];
    }, []);

    useEffect(() => () => clearPendingTimers(), [clearPendingTimers]);

    // Pick next item from pool that isn't currently displayed in another slot
    const pickNextItem = useCallback((excludeIds: Set<string>): SearchSuggestionItem | null => {
      const currentPool = poolRef.current;
      if (currentPool.length === 0) return null;
      for (let attempt = 0; attempt < currentPool.length; attempt++) {
        const idx = cursorRef.current % currentPool.length;
        cursorRef.current = (cursorRef.current + 1) % currentPool.length;
        const candidate = currentPool[idx];
        if (!excludeIds.has(candidate.id)) {
          return candidate;
        }
      }
      return currentPool[0];
    }, []);

    // Smoothly fade out a single slot, swap its item, and fade it back in
    const transitionSlot = useCallback(
      (slotIndex: number, explicitItem?: SearchSuggestionItem) => {
        setSlots((prev) =>
          prev.map((slot, idx) =>
            idx === slotIndex ? { ...slot, phase: 'exiting' } : slot,
          ),
        );

        const swapTimer = window.setTimeout(() => {
          setSlots((prev) => {
            const exclude = new Set(prev.map((s) => s.item.id));
            const replacement = explicitItem ?? pickNextItem(exclude);
            if (!replacement) {
              return prev.map((s, idx) =>
                idx === slotIndex ? { ...s, phase: 'visible' } : s,
              );
            }
            return prev.map((s, idx) =>
              idx === slotIndex ? { item: replacement, phase: 'entering' } : s,
            );
          });

          // Wait two animation frames so the browser commits the 'entering' opacity:0 state before fading in
          const revealTimer = window.setTimeout(() => {
            window.requestAnimationFrame(() => {
              setSlots((prev) =>
                prev.map((s, idx) =>
                  idx === slotIndex ? { ...s, phase: 'visible' } : s,
                ),
              );
            });
          }, 24);
          timersRef.current.push(revealTimer);
        }, FADE_OUT_MS);

        timersRef.current.push(swapTimer);
      },
      [pickNextItem],
    );

    // When user logs in or their research history arrives, smoothly crossfade cards into the refreshed pool
    useEffect(() => {
      if (prevFingerprintRef.current === historyFingerprint) return;
      prevFingerprintRef.current = historyFingerprint;
      clearPendingTimers();
      cursorRef.current = SLOT_COUNT;
      nextSlotRef.current = 0;

      const freshPair = pool.slice(0, SLOT_COUNT);
      if (freshPair.length === 0) return;

      freshPair.forEach((item, idx) => {
        const delayTimer = window.setTimeout(() => {
          transitionSlot(idx, item);
        }, idx * 140);
        timersRef.current.push(delayTimer);
      });
    }, [historyFingerprint, pool, clearPendingTimers, transitionSlot]);

    // Auto-rotate cards one slot at a time with gentle staggered crossfade
    const paused = isHovering || isFocused || streaming || composerHasText || prefersReducedMotion;

    useEffect(() => {
      if (paused || pool.length <= SLOT_COUNT) return;
      const intervalMs = userProfile
        ? LOGGED_IN_ROTATE_INTERVAL_MS
        : VISITOR_ROTATE_INTERVAL_MS;

      const intervalId = window.setInterval(() => {
        const slotIdx = nextSlotRef.current % SLOT_COUNT;
        nextSlotRef.current = (slotIdx + 1) % SLOT_COUNT;
        transitionSlot(slotIdx);
      }, intervalMs);

      return () => window.clearInterval(intervalId);
    }, [paused, pool.length, userProfile, transitionSlot]);

    const handleManualShuffle = useCallback(() => {
      if (poolRef.current.length <= SLOT_COUNT) return;
      clearPendingTimers();
      for (let i = 0; i < SLOT_COUNT; i++) {
        const staggerTimer = window.setTimeout(() => {
          transitionSlot(i);
        }, i * 110);
        timersRef.current.push(staggerTimer);
      }
    }, [clearPendingTimers, transitionSlot]);

    const handleBlurCapture = useCallback((e: React.FocusEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setIsFocused(false);
      }
    }, []);

    return (
      <div
        className="mt-4"
        onMouseEnter={() => setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
        onFocusCapture={() => setIsFocused(true)}
        onBlurCapture={handleBlurCapture}
      >
        {/* Quiet unboxed context header + manual cycle control */}
        <div className="mb-2 flex items-center justify-between px-0.5 text-[11px] text-[#7D8291]">
          <span className="truncate">
            {userProfile && isPersonalized
              ? 'Related to your research'
              : 'Suggested research prompts'}
          </span>
          {pool.length > SLOT_COUNT && (
            <button
              type="button"
              onClick={handleManualShuffle}
              disabled={streaming}
              className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#8B91A2] whitespace-nowrap shrink-0 transition-colors hover:bg-white/[0.05] hover:text-white disabled:opacity-40"
              title="Show more research suggestions"
            >
              <RefreshCw className="h-3 w-3" />
              <span>More ideas</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {slots.map((slot, idx) => {
            const { item, phase } = slot;
            const Icon = ICON_MAP[item.icon] ?? Compass;
            const phaseClass =
              phase === 'exiting'
                ? 'wb-suggestion-card--exiting'
                : phase === 'entering'
                  ? 'wb-suggestion-card--entering'
                  : phase === 'initial'
                    ? 'wb-suggestion-card--initial'
                    : 'wb-suggestion-card--visible';

            const delayClass = phase === 'initial' && idx > 0 ? 'wb-suggestion-card--initial-delay' : '';

            return (
              <button
                key={`suggestion-slot-${idx}`}
                type="button"
                disabled={streaming}
                onClick={() => onSelectPrompt(item.prompt)}
                className={`wb-suggestion-card ${phaseClass} ${delayClass} flex min-h-[82px] flex-col justify-between rounded-xl border border-white/[0.09] bg-[#161922]/85 px-3.5 py-3 text-left hover:border-white/20 hover:bg-[#1B1F2B] focus-visible:border-[#FF5516]/60 focus-visible:outline-none disabled:opacity-50`}
              >
                <div>
                  <div className="flex items-center gap-2 text-[13px] font-medium text-white">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[#FF5516]" />
                    <span className="truncate">{item.title}</span>
                  </div>
                  <div className="mt-1 line-clamp-1 text-[11.5px] leading-snug text-[#9499A8]">
                    {item.label}
                  </div>
                </div>
                {item.relationTag && (
                  <div className="mt-1.5 truncate font-mono text-[10px] text-[#6E7487]">
                    {item.relationTag}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  },
);

RotatingSearchSuggestions.displayName = 'RotatingSearchSuggestions';
