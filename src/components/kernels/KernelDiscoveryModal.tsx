import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Lock, X } from 'lucide-react';
import { bountyPayout, type KernelCreditMode, type PublicKernel } from '../../engine/kernelsOfTruth.ts';
import { formatUsdShort } from '../../engine/paymentsCore.ts';
import { setKernelCredit, type KernelDiscovery } from '../../services/kernelsService.ts';
import { Button, Segmented } from '../neural/NeuralUi.tsx';
import { KernelMark, useCountUp } from './KernelBits.tsx';
import { KernelConfetti } from './KernelConfetti.tsx';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70';

/** One headline number that counts up. */
const BigStat: React.FC<{ value: number; format(n: number): string; label: string; delay: number }> = ({ value, format, label, delay }) => {
  const v = useCountUp(value, 900, delay);
  return (
    <div className="kot-motion min-w-0 text-center" style={{ animation: `kot-rise 360ms ease-out ${delay}ms both` }}>
      <div className="font-mono text-[22px] font-semibold tabular-nums leading-none text-white">{format(v)}</div>
      <div className="mt-1 truncate text-[10.5px] uppercase tracking-[0.12em] text-[#7E8494]">{label}</div>
    </div>
  );
};

const CHECKS: Array<[keyof PublicKernel['proof']['checks'] | 'snark', string]> = [
  ['snark', 'SNARK'],
  ['guardrail', 'Guardrail'],
  ['lean', 'Lean codec'],
];

/**
 * The congratulations moment, kept short: the kernel mark lands, the proof checks tick in, the
 * numbers count up, and the solver picks how they are credited. Shown on the Chat page only.
 */
export const KernelCelebration: React.FC<{
  discovery: KernelDiscovery;
  displayName: string | null;
  onDone(openHub: boolean): void;
  onRequireAuth(): void;
  /** Where the mark sits, so the burst can start there. */
  onMarkPlaced?(p: { x: number; y: number }): void;
}> = ({ discovery, displayName, onDone, onRequireAuth, onMarkPlaced }) => {
  const { kernel, outcome, canUseUsername, claimSecret } = discovery;
  const usernameAllowed = canUseUsername && Boolean(displayName);
  const [mode, setMode] = useState<KernelCreditMode>('anonymous');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const markRef = useRef<HTMLDivElement | null>(null);
  const payout = bountyPayout(kernel);
  const solved = outcome === 'solved';

  useLayoutEffect(() => {
    const r = markRef.current?.getBoundingClientRect();
    if (r) onMarkPlaced?.({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = async (openHub: boolean) => {
    setBusy(true);
    setError(null);
    try {
      // Credit starts anonymous on the server; only send a change when the user asks for their name.
      if (mode === 'username') await setKernelCredit(kernel.id, claimSecret, 'username', displayName ?? undefined);
      onDone(openHub);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your credit choice.');
      setBusy(false);
    }
  };

  return (
    <div className="text-center">
      <div ref={markRef} className="relative mx-auto h-[84px] w-[84px]">
        <KernelMark size={84} burst />
        <span
          className="kot-motion absolute -right-9 top-1 rounded-md border border-[#d2d4da]/70 bg-[#121318] px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.18em] text-[#e4e5e9]"
          style={{ animation: 'kot-stamp 420ms cubic-bezier(.2,.9,.3,1.3) 520ms both' }}
        >
          VERIFIED
        </span>
      </div>

      <p className="kot-motion mt-4 font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#8E94A4]" style={{ animation: 'kot-rise 320ms ease-out 200ms both' }}>
        Kernel of Truth
      </p>
      <h2
        id="kernel-discovery-title"
        className="kot-motion mt-1 font-display text-[26px] font-semibold leading-tight tracking-tight text-white"
        style={{ animation: 'kot-rise 360ms ease-out 260ms both' }}
      >
        {solved ? 'You cracked it.' : 'First to find it.'}
      </h2>
      <p className="kot-motion mt-1 font-mono text-[12.5px] text-[#A3A8B6]" style={{ animation: 'kot-rise 360ms ease-out 320ms both' }}>
        {kernel.title}
      </p>

      <div className="mt-5 grid grid-cols-3 gap-2 rounded-xl border border-white/[0.08] bg-[#181A21] px-2 py-3.5">
        <BigStat value={kernel.proof.silentPct ?? 0} format={(n) => `${n}%`} label="silent" delay={420} />
        <BigStat value={kernel.proof.lanes ?? 0} format={(n) => `${n}`} label="lanes" delay={500} />
        {payout.gross > 0 ? (
          <BigStat value={payout.net} format={formatUsdShort} label="bounty to you" delay={580} />
        ) : (
          <BigStat value={kernel.proof.envelope?.epsQ15 ?? 0} format={(n) => `ε${n}`} label="error budget" delay={580} />
        )}
      </div>

      <ul className="mt-3 flex flex-wrap justify-center gap-1.5" aria-label="Proof checks">
        {CHECKS.map(([key, label], i) => {
          const ok = key === 'snark' ? kernel.proof.snark === 'verified' : kernel.proof.checks[key];
          return (
            <li
              key={key}
              className="kot-motion inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.03] px-2 py-0.5 text-[11.5px] text-[#D6DAE4]"
              style={{ animation: `kot-rise 280ms ease-out ${700 + i * 110}ms both` }}
            >
              <Check className={`h-3 w-3 ${ok ? 'text-emerald-300' : 'text-[#6B7080]'}`} />
              {label}
            </li>
          );
        })}
      </ul>

      {payout.gross > 0 && (
        <p className="mt-2 text-[11px] text-[#7E8494]">
          {formatUsdShort(payout.gross)} pledged, {formatUsdShort(payout.fee)} platform fee. Card-funded bounties are paid to your WorkBenchQ balance; pledges are not charged.
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[12px] text-[#A3A8B6]">
        <span>Credit as</span>
        <Segmented
          ariaLabel="Credit"
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'anonymous', label: 'Anonymous' },
            { value: 'username', label: usernameAllowed ? (displayName as string) : 'My name', disabled: !usernameAllowed },
          ]}
        />
        {!canUseUsername && (
          <button type="button" onClick={onRequireAuth} className={`text-[11.5px] underline decoration-white/20 underline-offset-2 hover:text-accent ${FOCUS}`}>
            Sign in for name credit
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-2 text-[12px] text-rose-300">
          {error}
        </p>
      )}

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button variant="ghost" onClick={() => void finish(false)} disabled={busy}>
          Done
        </Button>
        <Button variant="primary" onClick={() => void finish(true)} busy={busy} icon={<ArrowRight className="h-3.5 w-3.5" />}>
          See it in the hub
        </Button>
      </div>

      <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-[#7E8494]">
        <Lock className="h-3 w-3 shrink-0" />
        Only the proof left this device. Your run stayed here.
      </p>
    </div>
  );
};

interface Props {
  discovery: KernelDiscovery;
  /** Name shown when the user picks their username. */
  displayName: string | null;
  onClose(): void;
  onOpenHub(kernelId: string): void;
  onRequireAuth(): void;
}

export const KernelDiscoveryModal: React.FC<Props> = ({ discovery, displayName, onClose, onOpenHub, onRequireAuth }) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <>
      {origin && <KernelConfetti burstKey={discovery.kernel.id} origin={origin} />}
      <div className="wb-lightbox-backdrop fixed inset-0 z-[60] flex items-center justify-center p-4" onClick={onClose}>
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="kernel-discovery-title"
          onClick={(e) => e.stopPropagation()}
          className="kot-motion wb-lightbox-surface relative max-h-[96dvh] w-full max-w-[380px] overflow-hidden overflow-y-auto rounded-2xl border px-5 pb-5 pt-7 outline-none motion-safe:animate-[wb-sheet-in_260ms_cubic-bezier(.2,.8,.2,1)]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
          >
            <div className="wb-modal-blur-a" />
            <div className="wb-modal-blur-b" />
          </div>
          {/* One light sweep across the card as it lands. */}
          <span
            aria-hidden="true"
            className="kot-motion pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/[0.06] to-transparent"
            style={{ animation: 'kot-sweep 900ms ease-out 300ms both' }}
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`absolute right-3 top-3 z-10 rounded-md p-1.5 text-[#8E94A4] hover:bg-white/[0.05] hover:text-white ${FOCUS}`}
          >
            <X className="h-4 w-4" />
          </button>
          <KernelCelebration
            discovery={discovery}
            displayName={displayName}
            onMarkPlaced={setOrigin}
            onRequireAuth={onRequireAuth}
            onDone={(openHub) => {
              if (openHub) onOpenHub(discovery.kernel.id);
              onClose();
            }}
          />
        </div>
      </div>
    </>
  );
};
