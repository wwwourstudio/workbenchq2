import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { PublicKernel } from '../../engine/kernelsOfTruth.ts';
import {
  claimCandidate,
  dismissCandidate,
  evaluateCandidateAgainstRegistry,
  listCandidates,
  listKernels,
  onCandidatesChanged,
  pruneCoveredCandidates,
  type KernelCandidate,
} from '../../services/kernelsService.ts';
import { KernelMark } from './KernelBits.tsx';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70';

/**
 * Floating banner shown only when a verified local window is genuinely claimable against the
 * live Kernels of Truth registry (solves an open kernel or uncovers an unrecorded regime).
 * Docked bottom-right so it never covers headers or hero headlines.
 */
export const KernelCandidateChip: React.FC<{ onOpenHub(): void }> = ({ onOpenHub }) => {
  const [candidates, setCandidates] = useState<KernelCandidate[]>(() => listCandidates());
  const [registry, setRegistry] = useState<PublicKernel[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const lastFetchRef = useRef<number>(0);

  useEffect(() => onCandidatesChanged(setCandidates), []);

  // Verify local candidates against the live registry so already-recorded warmup regimes never spam the UI.
  useEffect(() => {
    if (candidates.length === 0) return;
    const now = Date.now();
    if (registry !== null && now - lastFetchRef.current < 15_000) return;
    let cancelled = false;
    lastFetchRef.current = now;
    void listKernels()
      .then((kernels) => {
        if (cancelled) return;
        setRegistry(kernels);
        pruneCoveredCandidates(kernels);
      })
      .catch(() => {
        /* Stay quiet if registry cannot be reached yet */
      });
    return () => {
      cancelled = true;
    };
  }, [candidates.length, registry]);

  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(null), 5000);
    return () => window.clearTimeout(t);
  }, [note]);

  const claimableEntries = useMemo(() => {
    if (!registry) return [];
    return candidates
      .map((candidate) => ({
        candidate,
        ...evaluateCandidateAgainstRegistry(candidate, registry),
      }))
      .filter((entry) => entry.claimable)
      .sort((a, b) => {
        // Prioritize candidates that solve an open bounty/kernel target
        if (Boolean(a.matchedTarget) !== Boolean(b.matchedTarget)) {
          return a.matchedTarget ? -1 : 1;
        }
        return (
          b.candidate.silentPct - a.candidate.silentPct ||
          a.candidate.envelope.epsQ15 - b.candidate.envelope.epsQ15
        );
      });
  }, [candidates, registry]);

  const top = claimableEntries[0] ?? null;
  if (!top && !note) return null;

  const claim = async () => {
    if (!top) return;
    setBusy(true);
    try {
      const r = await claimCandidate(top.candidate.fingerprint);
      if (r.outcome === 'known') {
        setNote(`Already on record${r.kernel ? ` as “${r.kernel.title}”` : ''}.`);
      } else if (r.outcome === 'not_a_kernel') {
        setNote('That window no longer counts as a kernel.');
      }
      // Refresh registry snapshot after claiming
      void listKernels()
        .then((kernels) => {
          setRegistry(kernels);
          pruneCoveredCandidates(kernels);
        })
        .catch(() => {});
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not claim it.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="kot-motion fixed bottom-4 right-4 z-40 flex max-w-[min(420px,calc(100vw-2rem))] items-center gap-2.5 rounded-xl border border-accent/40 bg-[#15171E]/95 py-2 pl-2.5 pr-2 shadow-[0_14px_38px_-14px_rgba(0,0,0,0.85)] backdrop-blur-md"
      style={{ animation: 'kot-rise 260ms cubic-bezier(0.16, 1, 0.3, 1) both' }}
    >
      <KernelMark size={26} solved={Boolean(top?.matchedTarget)} />
      {top ? (
        <>
          <button type="button" onClick={onOpenHub} className={`min-w-0 flex-1 text-left ${FOCUS} rounded`}>
            <span className="block truncate text-[12px] font-semibold leading-tight text-white">
              {top.matchedTarget
                ? `Solves: ${top.matchedTarget.title}`
                : `Possible Kernel of Truth${claimableEntries.length > 1 ? ` (+${claimableEntries.length - 1})` : ''}`}
            </span>
            <span className="block truncate font-mono text-[10.5px] tabular-nums text-[#9BA1B0]">
              <span className="text-accent">{top.candidate.silentPct}% silent</span> · ε{top.candidate.envelope.epsQ15} · m{top.candidate.envelope.maxDeltaQ15}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void claim()}
            disabled={busy}
            className={`h-7 shrink-0 rounded-lg bg-accent px-3 text-[11.5px] font-semibold text-white transition-colors hover:bg-orange-400 disabled:opacity-60 ${FOCUS}`}
          >
            {busy ? 'Verifying…' : 'Claim'}
          </button>
          <button
            type="button"
            aria-label="Dismiss candidate"
            onClick={() => dismissCandidate(top.candidate.fingerprint)}
            className={`shrink-0 rounded-md p-1 text-[#7E8494] transition-colors hover:bg-white/[0.06] hover:text-white ${FOCUS}`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      ) : (
        <span className="pr-2 text-[12px] text-[#C8CDD9]">{note}</span>
      )}
    </div>
  );
};
