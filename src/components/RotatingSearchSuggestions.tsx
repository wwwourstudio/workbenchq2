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
const STAGGER_MS = 70;

/**
 * Starter prompts under the empty chat. Cards stay put until the person asks for new ones
 * (Shuffle) or their research history changes: content that swaps itself under the cursor
 * is hard to read and easy to mis-click.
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
    // Rebuild the pool only when the history that feeds it meaningfully changes.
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

    // `round` re-keys the cards so each new set plays its entrance once.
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
          <h2 className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#8B91A2]">
            {userProfile && isPersonalized ? (
              <>
                <Sparkles className="h-3 w-3 text-emphasis" aria-hidden="true" />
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
              className="group inline-flex min-h-[30px] items-center gap-1.5 rounded-lg px-2 text-[11.5px] font-medium text-[#8B91A2] transition-colors hover:bg-white/[0.05] hover:text-white disabled:opacity-40"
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
          className={`-mx-3.5 flex snap-x snap-mandatory scroll-px-3.5 gap-2.5 overflow-x-auto px-3.5 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 [&::-webkit-scrollbar]:hidden transition-opacity duration-300 ${
            composerHasText ? 'opacity-55 hover:opacity-100' : ''
          }`}
        >
          {visible.map((item, idx) => {
            const Icon = ICON_MAP[item.icon] ?? Compass;
            return (
              <li
                key={`${round}-${item.id}`}
                className="wb-rise-in w-[78%] shrink-0 snap-start sm:w-auto"
                style={{ animationDelay: `${idx * STAGGER_MS}ms` }}
              >
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() => onSelectPrompt(item.prompt)}
                  className="wb-idea-card group relative flex h-full w-full items-start gap-3 rounded-2xl border border-white/[0.08] bg-[#14171F]/90 p-3.5 text-left hover:border-accent/40 hover:bg-[#181B25] focus-visible:border-accent/70 focus-visible:outline-none disabled:opacity-50"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-tint text-emphasis transition-colors group-hover:bg-accent/15">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 pr-4">
                    <span className="block text-[13.5px] font-medium leading-snug text-white">{item.title}</span>
                    <span className="mt-0.5 line-clamp-2 block text-[12px] leading-snug text-[#949AAA]">
                      {item.label}
                    </span>
                    {item.relationTag && (
                      <span className="mt-2 inline-block max-w-full truncate rounded-md bg-white/[0.05] px-1.5 py-0.5 text-[10.5px] text-[#8D93A3]">
                        {item.relationTag}
                      </span>
                    )}
                  </span>
                  <ArrowUpRight
                    className="wb-idea-arrow absolute right-3 top-3 h-3.5 w-3.5 text-emphasis opacity-0"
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
