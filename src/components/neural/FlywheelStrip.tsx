import React from 'react';
import { Activity, ArrowRight, BrainCircuit, Coins, Gem } from 'lucide-react';
import type { NavTab } from '../../types/workbench';

/**
 * The control room: the surprise → kernels → bounties → model loop, live, on every
 * Agents & Proof page. Each step opens the page that moves it.
 */
export interface FlywheelStripProps {
  surpriseHistory: number[];
  candidates: number;
  solved: number;
  open: number;
  openBountyCents: number;
  openBountyShotsK: number;
  hubOffline: boolean;
  testPassed: number;
  testTotal: number;
  jepaGeneration: number;
  onSelectTab: (tab: NavTab) => void;
  onOpenKernelTests: () => void;
}

function usd(cents: number): string {
  return cents >= 100_000 ? `$${(cents / 100_000).toFixed(1)}k` : `$${Math.round(cents / 100)}`;
}

const Spark: React.FC<{ values: number[] }> = ({ values }) => {
  if (values.length < 2) return null;
  const v = values.slice(-32);
  const max = Math.max(...v, 1e-9);
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * 56},${16 - (x / max) * 14}`).join(' ');
  return (
    <svg width="56" height="18" viewBox="0 0 56 18" aria-hidden="true" className="shrink-0 text-[#8E94A4]">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.25" />
    </svg>
  );
};

const Step: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  detail: React.ReactNode;
  onClick: () => void;
  title: string;
  extra?: React.ReactNode;
}> = ({ icon, label, value, detail, onClick, title, extra }) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    className="group flex min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-white/[0.07] bg-[#14161D]/80 px-3 py-2 text-left transition-colors hover:border-accent/60 hover:bg-white/[0.04]"
  >
    <span className="text-[#7C8293] transition-colors group-hover:text-accent">{icon}</span>
    <span className="min-w-0 flex-1">
      <span className="block text-[10.5px] uppercase tracking-wide text-[#7C8293]">{label}</span>
      <span className="block truncate font-mono text-[13px] font-semibold tabular-nums text-white">{value}</span>
      <span className="block truncate text-[11px] text-[#8E94A4]">{detail}</span>
    </span>
    {extra}
  </button>
);

const Arrow = () => <ArrowRight aria-hidden="true" className="hidden h-3.5 w-3.5 shrink-0 text-white/20 md:block" />;

export const FlywheelStrip: React.FC<FlywheelStripProps> = (p) => {
  const lastSurprise = p.surpriseHistory.length ? p.surpriseHistory[p.surpriseHistory.length - 1] : null;
  const firstSurprise = p.surpriseHistory.length > 1 ? p.surpriseHistory[0] : null;
  const trend =
    lastSurprise !== null && firstSurprise !== null && firstSurprise > 0
      ? Math.round(((lastSurprise - firstSurprise) / firstSurprise) * 100)
      : null;
  return (
    <section aria-label="Discovery loop" className="mx-auto w-full max-w-[1440px] px-4 pt-3 sm:px-6">
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <Step
          icon={<Activity className="h-4 w-4" />}
          label="1 · Surprise"
          value={lastSurprise === null ? '—' : lastSurprise.toFixed(3)}
          detail={
            lastSurprise === null
              ? 'Run the 4D lattice to measure where the model misses'
              : trend === null
                ? 'Mean curvature of misses'
                : `${trend <= 0 ? '' : '+'}${trend}% over ${p.surpriseHistory.length} ticks`
          }
          extra={<Spark values={p.surpriseHistory} />}
          onClick={() => p.onSelectTab('viewport')}
          title="Surprise Spacetime: where the local model's predictions miss. Opens the 4D Lattice."
        />
        <Arrow />
        <Step
          icon={<Gem className="h-4 w-4" />}
          label="2 · Kernels"
          value={`${p.solved} solved`}
          detail={
            p.candidates > 0
              ? `${p.candidates} found on this device, ready to claim`
              : p.hubOffline
                ? 'Hub offline · candidates stay on this device'
                : `${p.open} open to hunt`
          }
          onClick={() => p.onSelectTab('kernels')}
          title="Verified windows become kernels with a Groth16 proof. Only kernels and proofs leave the device."
        />
        <Arrow />
        <Step
          icon={<Coins className="h-4 w-4" />}
          label="3 · Bounties"
          value={usd(p.openBountyCents)}
          detail={p.openBountyShotsK > 0 ? `+ ${p.openBountyShotsK}k QPU shots pledged` : 'pledged on open kernels'}
          onClick={() => p.onSelectTab('kernels')}
          title="Open pledges on unsolved kernels, plus QPU shots escrowed from the marketplace."
        />
        <Arrow />
        <Step
          icon={<BrainCircuit className="h-4 w-4" />}
          label="4 · Model"
          value={p.testTotal ? `${p.testPassed}/${p.testTotal} kernels` : `Gen ${p.jepaGeneration}`}
          detail={p.testTotal ? `Gen ${p.jepaGeneration} · solved kernels as tests` : 'No solved kernels to test yet'}
          onClick={p.onOpenKernelTests}
          title="How many solved kernels the live local model reproduces. Opens the kernel tests in Neural Engine › Guardrails."
        />
      </div>
    </section>
  );
};
