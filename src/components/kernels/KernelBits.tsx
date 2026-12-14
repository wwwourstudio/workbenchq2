import React from 'react';
import { Check, Minus } from 'lucide-react';
import {
  KERNEL_DOMAIN_LABEL,
  KERNEL_STATUS_LABEL,
  type KernelStatus,
  type PublicKernel,
} from '../../engine/kernelsOfTruth.ts';
import { StatusPill, type Tone } from '../neural/NeuralUi.tsx';

export const STATUS_TONE: Record<KernelStatus, Tone> = {
  open: 'neutral',
  in_progress: 'warning',
  solved: 'positive',
};

export const KernelStatusPill: React.FC<{ status: KernelStatus }> = ({ status }) => (
  <StatusPill tone={STATUS_TONE[status]}>{KERNEL_STATUS_LABEL[status]}</StatusPill>
);

export const DomainChip: React.FC<{ domain: PublicKernel['domain'] }> = ({ domain }) => (
  <span className="inline-flex items-center rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10.5px] text-[#A3A8B6]">
    {KERNEL_DOMAIN_LABEL[domain]}
  </span>
);

const CheckRow: React.FC<{ ok: boolean; label: string; detail: string }> = ({ ok, label, detail }) => (
  <li className="flex items-start gap-2">
    <span
      aria-hidden="true"
      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
        ok ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-white/10 text-[#6B7080]'
      }`}
    >
      {ok ? <Check className="h-2.5 w-2.5" /> : <Minus className="h-2.5 w-2.5" />}
    </span>
    <span className="min-w-0">
      <span className={`text-[12.5px] font-medium ${ok ? 'text-fg' : 'text-[#7E8494]'}`}>{label}</span>
      <span className="block text-[11.5px] leading-snug text-[#8E94A4]">{detail}</span>
    </span>
  </li>
);

/** The three checks behind a solved kernel, in plain words. */
export const ProofChecks: React.FC<{ kernel: PublicKernel; compact?: boolean }> = ({ kernel, compact }) => {
  const p = kernel.proof;
  const verified = p.snark === 'verified';
  return (
    <ul className={`grid gap-2 ${compact ? '' : 'sm:grid-cols-3'}`}>
      <CheckRow
        ok={verified && p.checks.q15}
        label="SNARK verified"
        detail={
          verified
            ? `Groth16 receipt, ${p.lanes} lanes, ${p.silentPct}% silent at ε=${p.envelope?.epsQ15}`
            : 'No receipt yet'
        }
      />
      <CheckRow
        ok={verified && p.checks.guardrail}
        label="Guardrail passed"
        detail={verified ? 'No tamper, no Byzantine packet, hash chain intact' : 'Checked when solved'}
      />
      <CheckRow
        ok={verified && p.checks.lean}
        label="Codec proved in Lean"
        detail={
          verified
            ? 'The residual codec is proved once in Q15Bounds.lean and built in CI. This kernel itself is not Lean-checked.'
            : 'Checked when solved'
        }
      />
    </ul>
  );
};

export function shortHash(x: string | undefined, n = 10): string {
  if (!x) return '—';
  const hex = BigInt(x).toString(16);
  return `0x${hex.slice(0, n)}…`;
}

export function timeAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** Counts from 0 to `to` once, easing out. Jumps straight there when motion is reduced. */
export function useCountUp(to: number, ms = 900, delayMs = 0): number {
  const [v, setV] = React.useState(0);
  React.useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setV(to);
      return;
    }
    let raf = 0;
    let start = 0;
    const tick = (t: number) => {
      if (!start) start = t;
      const p = Math.min(1, Math.max(0, (t - start - delayMs) / ms));
      setV(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms, delayMs]);
  return v;
}

/**
 * The kernel mark: a faceted hexagon. `burst` plays the arrival (spin in, shock rings);
 * `size` is the box in px.
 */
export const KernelMark: React.FC<{ size?: number; burst?: boolean; solved?: boolean; className?: string }> = ({
  size = 64,
  burst = false,
  solved = true,
  className = '',
}) => (
  <div className={`relative ${className}`} style={{ width: size, height: size }} aria-hidden="true">
    {burst &&
      [0, 180, 360].map((d) => (
        <span
          key={d}
          className="kot-motion absolute inset-0 rounded-full border border-[#d2d4da]/50 opacity-0"
          style={{ animation: `kot-ring 1100ms cubic-bezier(.2,.7,.2,1) ${d}ms both` }}
        />
      ))}
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={burst ? 'kot-motion' : ''}
      style={burst ? { animation: 'kot-core-in 640ms cubic-bezier(.2,.9,.25,1.2) both' } : undefined}
    >
      <polygon points="32,3 57,17.5 57,46.5 32,61 7,46.5 7,17.5" fill={solved ? '#24262c' : '#1b1d23'} stroke={solved ? '#d2d4da' : '#5a5f6c'} strokeWidth="1.6" />
      <polygon points="32,14 47,22.5 47,41.5 32,50 17,41.5 17,22.5" fill={solved ? '#30333b' : '#22242a'} stroke={solved ? '#9499a8' : '#43464f'} strokeWidth="1" />
      <path d="M32 3 L32 14 M57 17.5 L47 22.5 M57 46.5 L47 41.5 M32 61 L32 50 M7 46.5 L17 41.5 M7 17.5 L17 22.5" stroke={solved ? '#6b7080' : '#3a3d45'} strokeWidth="1" />
      <polygon points="32,22 40,27 40,37 32,42 24,37 24,27" fill={solved ? '#ff4d00' : '#43464f'} />
      <polygon points="32,22 40,27 32,32 24,27" fill={solved ? '#ff9c6e' : '#5a5f6c'} opacity=".9" />
    </svg>
  </div>
);
