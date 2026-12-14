import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Code2,
  Compass,
  Cpu,
  Shuffle,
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

const CARD_COUNT = 4;
const STAGGER_MS = 55;

/** Clean raw snake_case Lean/wiki identifiers into crisp human-readable card titles. */
function formatSuggestionTitle(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.includes('_')) return trimmed;
  return trimmed
    .replace(/\bwiki_([a-z0-9_]+)\b/gi, (_, rest: string) =>
      rest
        .split('_')
        .filter(Boolean)
        .map((part) => (part.length <= 3 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)))
        .join(' '),
    )
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Single-line excerpt that stays cleanly truncated at rest and glides smoothly
 * right-to-left while its parent `.wb-idea-card` is hovered or focused.
 */
const HoverMarqueeLine: React.FC<{ text: string; className?: string }> = ({ text, className = '' }) => {
  const viewportRef = useRef<HTMLSpanElement>(null);
  const trackRef = useRef<HTMLSpanElement>(null);
  const [overflowPx, setOverflowPx] = useState(0);

  const measure = useCallback(() => {
    const vp = viewportRef.current;
    const tr = trackRef.current;
    if (!vp || !tr) return;
    const diff = Math.ceil(tr.scrollWidth - vp.clientWidth);
    setOverflowPx(diff > 4 ? diff + 12 : 0);
  }, []);

  useLayoutEffect(() => {
    measure();
    const vp = viewportRef.current;
    if (!vp || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(vp);
    return () => ro.disconnect();
  }, [measure, text]);

  const hasOverflow = overflowPx > 0;
  const durationSec = hasOverflow ? Math.max(3.6, Math.min(14, overflowPx / 42 + 1.8)) : 0;

  return (
    <span
      ref={viewportRef}
      className={`wb-marquee-viewport block w-full min-w-0 ${
        hasOverflow ? 'wb-marquee-viewport--overflow' : ''
      } ${className}`}
    >
      <span
        ref={trackRef}
        className={`wb-marquee-track ${
          hasOverflow
            ? 'wb-marquee-track--overflow overflow-hidden text-ellipsis group-hover:overflow-visible group-hover:text-clip group-focus-visible:overflow-visible group-focus-visible:text-clip'
            : 'truncate'
        }`}
        style={
          hasOverflow
            ? ({
                '--wb-marquee-dist': `-${overflowPx}px`,
                '--wb-marquee-dur': `${durationSec.toFixed(2)}s`,
              } as React.CSSProperties)
            : undefined
        }
      >
        {text}
      </span>
    </span>
  );
};

/**
 * Compact starter cards under the empty chat.
 * Titles and 1-line excerpts stay strictly contained; hovering a card scrolls long
 * 1-line excerpts right-to-left without shifting layout.
 */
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
    const historyFingerprint = useMemo(() => {
      const uid = userProfile?.uid ?? 'guest';
      const sig = <T,>(list: T[] | undefined, n: number, f: (x: T) => string) =>
        (list ?? []).slice(0, n).map(f).join('|');
      return [
        uid,
        hasConnectedQpu ? '1' : '0',
        sig(threads, 6, (t) => `${t.id}:${t.title}`),
        sig(savedReports, 4, (r) => `${r.id}:${r.title}`),
        sig(wikiPapers, 4, (p) => `${p.id}:${p.domain}:${p.title}`),
        sig(workspaces, 3, (w) => `${w.id}:${w.name}`),
        sig(verifiedRuns, 3, (v) => `${v.id}:${v.label}`),
      ].join('::');
    }, [userProfile?.uid, hasConnectedQpu, threads, savedReports, wikiPapers, workspaces, verifiedRuns]);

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

    const [round, setRound] = useState(0);
    const [offset, setOffset] = useState(0);
    const lastFingerprint = useRef(historyFingerprint);
    useEffect(() => {
      if (lastFingerprint.current === historyFingerprint) return;
      lastFingerprint.current = historyFingerprint;
      setOffset(0);
      setRound((r) => r + 1);
    }, [historyFingerprint]);

    const visible = useMemo(() => {
      if (pool.length <= CARD_COUNT) return pool;
      return Array.from({ length: CARD_COUNT }, (_, i) => pool[(offset + i) % pool.length]);
    }, [pool, offset]);

    const canShuffle = pool.length > CARD_COUNT;
    const shuffle = useCallback(() => {
      if (!canShuffle) return;
      setOffset((o) => (o + CARD_COUNT) % pool.length);
      setRound((r) => r + 1);
    }, [canShuffle, pool.length]);

    if (visible.length === 0) return null;

    return (
      <section className="mt-4" aria-label="Suggested prompts">
        <div className="mb-2 flex items-center justify-between px-0.5">
          <h2 className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#8B91A2]">
            {userProfile && isPersonalized ? (
              <>
                <Sparkles className="h-3 w-3 text-accent" aria-hidden="true" />
                Picked from your research
              </>
            ) : (
              'Try one of these'
            )}
          </h2>
          {canShuffle && (
            <button
              type="button"
              onClick={shuffle}
              disabled={streaming}
              className="group inline-flex min-h-[28px] items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium text-[#8B91A2] transition-colors hover:bg-white/[0.05] hover:text-accent disabled:opacity-40"
            >
              <Shuffle
                key={round}
                className="h-3 w-3 transition-transform duration-500 group-hover:rotate-180 motion-safe:animate-[wb-pop-in_360ms_both]"
                aria-hidden="true"
              />
              Shuffle
            </button>
          )}
        </div>

        <ul
          className={`-mx-3.5 flex snap-x snap-mandatory scroll-px-3.5 gap-2 overflow-x-auto px-3.5 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 [&::-webkit-scrollbar]:hidden transition-opacity duration-300 ${
            composerHasText ? 'opacity-55 hover:opacity-100' : ''
          }`}
        >
          {visible.map((item, idx) => {
            const Icon = ICON_MAP[item.icon] ?? Compass;
            const displayTitle = formatSuggestionTitle(item.title);
            const excerpt = item.relationTag
              ? `${item.label} · ${item.relationTag}`
              : item.label;
            return (
              <li
                key={`${round}-${item.id}`}
                className="wb-rise-in min-w-0 w-[82%] shrink-0 snap-start overflow-hidden sm:w-auto"
                style={{ animationDelay: `${idx * STAGGER_MS}ms` }}
              >
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() => onSelectPrompt(item.prompt)}
                  title={`${displayTitle} — ${item.label}`}
                  className="wb-idea-card group relative flex w-full min-w-0 max-w-full items-center gap-2.5 overflow-hidden rounded-xl border border-white/[0.08] bg-[#14161D]/95 px-3 py-2.5 text-left hover:border-accent/55 hover:bg-[#191C25] focus-visible:border-accent focus-visible:outline-none disabled:opacity-50"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#1D202A] text-[#A2A8B8] transition-colors group-hover:border-accent/45 group-hover:bg-accent/15 group-hover:text-accent">
                    <Icon className="h-3.5 w-3.5" />
                  </span>

                  <span className="min-w-0 flex-1 overflow-hidden pr-4">
                    <HoverMarqueeLine
                      text={displayTitle}
                      className="text-[12.5px] font-medium leading-tight text-white"
                    />
                    <HoverMarqueeLine
                      text={excerpt}
                      className="mt-0.5 text-[11.5px] leading-tight text-[#8B91A2] group-hover:text-[#B4BAC8]"
                    />
                  </span>

                  <ArrowUpRight
                    className="wb-idea-arrow absolute right-2.5 top-2.5 h-3.5 w-3.5 text-accent opacity-0"
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );
  },
);

RotatingSearchSuggestions.displayName = 'RotatingSearchSuggestions';
