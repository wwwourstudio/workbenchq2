import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  claimCandidate,
  dismissCandidate,
  listCandidates,
  onCandidatesChanged,
  type KernelCandidate,
} from '../../services/kernelsService.ts';
import { KernelMark } from './KernelBits.tsx';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70';

/**
 * Chat page only: a small chip when a verified run is waiting as a kernel candidate. Claiming it
 * sends the receipt and opens the congratulations moment right here in Chat. Nothing is shared
 * until the user clicks Claim.
 */
export const KernelCandidateChip: React.FC<{ onOpenHub(): void }> = ({ onOpenHub }) => {
  const [candidates, setCandidates] = useState<KernelCandidate[]>(() => listCandidates());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => onCandidatesChanged(setCandidates), []);

  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(null), 5000);
    return () => window.clearTimeout(t);
  }, [note]);

  const best = [...candidates].sort((a, b) => b.silentPct - a.silentPct || a.envelope.epsQ15 - b.envelope.epsQ15)[0];
  if (!best && !note) return null;

  const claim = async () => {
    if (!best) return;
    setBusy(true);
    try {
      const r = await claimCandidate(best.fingerprint);
      if (r.outcome === 'known') setNote(`Already on record${r.kernel ? ` as “${r.kernel.title}”` : ''}.`);
      else if (r.outcome === 'not_a_kernel') setNote('That window no longer counts as a kernel.');
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not claim it.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="status"
      className="kot-motion fixed right-3 top-[4.25rem] z-40 flex max-w-[calc(100vw-1.5rem)] items-center gap-2.5 rounded-xl border border-white/[0.1] bg-[#16181E]/95 py-1.5 pl-2 pr-1.5 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.8)] backdrop-blur md:right-5"
      style={{ animation: 'kot-rise 320ms ease-out both' }}
    >
      <KernelMark size={26} solved={false} />
      {best ? (
        <>
          <button type="button" onClick={onOpenHub} className={`min-w-0 text-left ${FOCUS} rounded`}>
            <span className="block text-[12px] font-medium leading-tight text-white">
              Possible Kernel of Truth{candidates.length > 1 ? ` (+${candidates.length - 1})` : ''}
            </span>
            <span className="block truncate font-mono text-[10.5px] text-[#8E94A4]">
              {best.silentPct}% silent · ε{best.envelope.epsQ15} · m{best.envelope.maxDeltaQ15}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void claim()}
            disabled={busy}
            className={`h-7 rounded-lg border border-line-strong bg-control px-2.5 text-[11.5px] font-medium text-white transition-colors hover:border-accent hover:text-accent disabled:opacity-60 ${FOCUS}`}
          >
            {busy ? 'Verifying…' : 'Claim'}
          </button>
          <button
            type="button"
            aria-label="Dismiss candidate"
            onClick={() => dismissCandidate(best.fingerprint)}
            className={`rounded-md p-1 text-[#7E8494] hover:bg-white/[0.05] hover:text-white ${FOCUS}`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      ) : (
        <span className="pr-2 text-[12px] text-[#A3A8B6]">{note}</span>
      )}
    </div>
  );
};
