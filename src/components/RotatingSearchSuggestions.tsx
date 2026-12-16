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
const STAGGER_MS = 50;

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

/** Combine label + optional relation tag cleanly without duplicate phrases or double ellipses. */
function formatSuggestionExcerpt(label: string, relationTag?: string): string {
  const cleanLabel = label.replace(/\s+/g, ' ').trim();
  const cleanTag = relationTag?.replace(/\s+/g, ' ').trim() ?? '';
  if (!cleanTag) return cleanLabel;
  if (cleanLabel.toLowerCase().includes(cleanTag.toLowerCase())) return cleanLabel;
  return `${cleanLabel} · ${cleanTag}`;
}

/**
 * Single-line excerpt that stays cleanly edge-faded at rest (no abrupt mid-character cuts)
 * and glides smoothly right-to-left on GPU transform while its parent `.wb-idea-card`
 * is hovered or focused.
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
    setOverflowPx(diff > 4 ? diff + 18 : 0);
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
  const durationSec = hasOverflow ? Math.max(4.2, Math.min(13, overflowPx / 38 + 2.2)) : 0;

  return (
    <span
      ref={viewportRef}
      className={`wb-marquee-viewport ${
        hasOverflow ? 'wb-marquee-viewport--overflow' : ''
      } ${className}`}
    >
      <span
        ref={trackRef}
        className={`wb-marquee-track ${hasOverflow ? 'wb-marquee-track--overflow pr-4' : ''}`}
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
 * Titles and 1-line excerpts stay strictly contained with clean edge fades; hovering a card
 * smoothly glides long 1-line text without clipping borders, arrows, or adjacent cards.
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
      <section className="mt-5" aria-label="Suggested prompts">
        <div className="mb-2.5 flex items-center justify-between px-0.5">
          <h2 className="flex items-center gap-1.5 text-[12px] font-medium text-[#9298AA]">
            {userProfile && isPersonalized ? (
              <>
                <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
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
              className="group inline-flex min-h-[30px] items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[#9298AA] whitespace-nowrap transition-colors hover:bg-white/[0.05] hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-40"
            >
              <Shuffle
                key={round}
                className="h-3.5 w-3.5 transition-transform duration-500 group-hover:rotate-180 motion-safe:animate-[wb-pop-in_360ms_both]"
                aria-hidden="true"
              />
              <span>Shuffle</span>
            </button>
          )}
        </div>

        <ul
          className={`grid grid-cols-1 gap-2.5 py-0.5 sm:grid-cols-2 transition-opacity duration-200 ${
            composerHasText ? 'opacity-65 hover:opacity-100' : 'opacity-100'
          }`}
        >
          {visible.map((item, idx) => {
            const Icon = ICON_MAP[item.icon] ?? Compass;
            const displayTitle = formatSuggestionTitle(item.title);
            const excerpt = formatSuggestionExcerpt(item.label, item.relationTag);
            return (
              <li
                key={`${round}-${item.id}`}
                className="wb-rise-in min-w-0"
                style={{ animationDelay: `${idx * STAGGER_MS}ms` }}
              >
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() => onSelectPrompt(item.prompt)}
                  aria-label={`${displayTitle}: ${excerpt}`}
                  className="wb-idea-card group flex min-h-[60px] w-full min-w-0 items-center gap-3 rounded-xl border border-white/[0.09] bg-[#111625]/92 px-3.5 py-3 text-left hover:border-accent/55 hover:bg-[#161D31] focus-visible:border-accent focus-visible:bg-[#161D31] focus-visible:outline-none disabled:opacity-50"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.09] bg-[#192035] text-[#A2AABF] transition-colors duration-150 group-hover:border-accent/45 group-hover:bg-accent/15 group-hover:text-accent group-focus-visible:border-accent/45 group-focus-visible:bg-accent/15 group-focus-visible:text-accent">
                    <Icon className="h-4 w-4" />
                  </span>

                  <span className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
                    <HoverMarqueeLine
                      text={displayTitle}
                      className="text-[13px] font-medium leading-snug text-[#F3F5FA]"
                    />
                    <HoverMarqueeLine
                      text={excerpt}
                      className="text-[11.5px] leading-snug text-[#8D95A9] transition-colors group-hover:text-[#BCC3D4]"
                    />
                  </span>

                  <ArrowUpRight
                    className="wb-idea-arrow h-4 w-4 shrink-0 text-accent opacity-0"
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
