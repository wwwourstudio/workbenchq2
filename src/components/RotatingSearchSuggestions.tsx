import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
const TITLE_MAX_CHARS = 38;
const EXCERPT_MAX_CHARS = 48;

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

/** Truncate cleanly to a fixed character budget and append "..." without hover scrolling. */
function truncateWithEllipsis(text: string, maxChars: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  const slice = normalized.slice(0, maxChars).trimEnd();
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxChars * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[.,;:·\-–—]+$/, '').trimEnd()}...`;
}

/**
 * Compact glassmorphic starter cards under the empty chat composer.
 * Titles and excerpts stay statically truncated to a crisp character budget with "..."
 * and zero hover marquee scrolling.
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
      <section className="mt-4 sm:mt-5" aria-label="Suggested prompts">
        <div className="mb-2 flex items-center justify-between px-0.5">
          <h2 className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#8C92A4]">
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
              className="group inline-flex min-h-[28px] items-center gap-1.5 rounded-lg px-2 text-[11.5px] font-medium text-[#8C92A4] whitespace-nowrap transition-colors hover:bg-white/[0.05] hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-40"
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
          className={`grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-2.5 py-0.5 transition-opacity duration-200 ${
            composerHasText ? 'opacity-65 hover:opacity-100' : 'opacity-100'
          }`}
        >
          {visible.map((item, idx) => {
            const Icon = ICON_MAP[item.icon] ?? Compass;
            const fullTitle = formatSuggestionTitle(item.title);
            const fullExcerpt = formatSuggestionExcerpt(item.label, item.relationTag);
            const shortTitle = truncateWithEllipsis(fullTitle, TITLE_MAX_CHARS);
            const shortExcerpt = truncateWithEllipsis(fullExcerpt, EXCERPT_MAX_CHARS);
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
                  title={`${fullTitle} — ${fullExcerpt}`}
                  aria-label={`${fullTitle}: ${fullExcerpt}`}
                  className="wb-idea-card group flex min-h-[56px] sm:min-h-[60px] w-full min-w-0 items-center gap-3 rounded-xl border border-white/[0.08] px-3 py-2.5 sm:px-3.5 sm:py-3 text-left focus-visible:outline-none disabled:opacity-50"
                >
                  <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#1A1D26]/90 text-[#9EA4B8] transition-colors duration-150 group-hover:border-[#ff4d00]/45 group-hover:bg-[#ff4d00]/14 group-hover:text-[#ff7a3d] group-focus-visible:border-[#ff4d00]/45 group-focus-visible:bg-[#ff4d00]/14 group-focus-visible:text-[#ff7a3d]">
                    <Icon className="h-4 w-4" />
                  </span>

                  <span className="relative z-10 flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
                    <span className="truncate text-[13px] font-medium leading-snug text-[#F3F5FA]">
                      {shortTitle}
                    </span>
                    <span className="truncate text-[11.5px] leading-snug text-[#888E9F] transition-colors group-hover:text-[#B9C0D2]">
                      {shortExcerpt}
                    </span>
                  </span>

                  <ArrowUpRight
                    className="wb-idea-arrow relative z-10 h-4 w-4 shrink-0 text-[#ff6e30] opacity-0"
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
