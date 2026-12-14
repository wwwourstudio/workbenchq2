import React from 'react';
import { BrainCircuit, History, ShieldCheck, Zap } from 'lucide-react';
import type { NavTab } from '../types/workbench';

export type AgentsProofTab = 'neural' | 'audit' | 'releases';

interface AgentsProofStudioProps {
  activeTab: AgentsProofTab;
  onSelectTab: (tab: NavTab) => void;
  onQuickRunStress: () => void;
  stressRunning: boolean;
  stressProgress: number;
  jepaGeneration: number;
  releaseCount: number;
  chainValid: boolean;
  leanPassedLabel: string;
  leanAllPassed: boolean;
  /** The live discovery loop (control room) shown under the stage strip. */
  flywheel?: React.ReactNode;
  children: React.ReactNode;
}

const STUDIO_STAGES: Array<{
  id: AgentsProofTab;
  step: number;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'neural', step: 1, label: 'Neural Engine', shortLabel: 'Neural', icon: BrainCircuit },
  { id: 'audit', step: 2, label: 'Proof, Sweeps & Stress', shortLabel: 'Proof & Stress', icon: ShieldCheck },
  { id: 'releases', step: 3, label: 'Releases & Backups', shortLabel: 'Releases', icon: History },
];

export const AgentsProofStudio: React.FC<AgentsProofStudioProps> = ({
  activeTab,
  onSelectTab,
  onQuickRunStress,
  stressRunning,
  stressProgress,
  jepaGeneration,
  releaseCount,
  chainValid,
  leanPassedLabel,
  leanAllPassed,
  flywheel,
  children,
}) => {
  return (
    <div className="flex flex-col">
      {/* Unified Agents & Proof Pipeline Navigation Strip (matches QuantumComputeStudio) */}
      <div className="border-b border-white/[0.07] bg-[#0F1117]/95">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-3 py-1.5 sm:px-6 sm:py-2">
          <nav
            aria-label="Agents and Proof workflow stages"
            className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
          >
            {STUDIO_STAGES.map((stage) => {
              const Icon = stage.icon;
              const isActive = activeTab === stage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => onSelectTab(stage.id)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`inline-flex min-h-[38px] sm:min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? 'border-line-strong bg-control text-white'
                      : 'border-transparent bg-transparent text-[#9BA1B0] hover:border-white/[0.08] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-white' : 'text-[#7C8293]'}`} />
                  <span className="font-mono text-[10.5px] opacity-80">{stage.step}.</span>
                  <span className="hidden lg:inline">{stage.label}</span>
                  <span className="lg:hidden">{stage.shortLabel}</span>
                </button>
              );
            })}
          </nav>

          {/* Quiet Live Cross-Stage Status & One-Click Stress Trigger */}
          <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
            <button
              type="button"
              onClick={() => onSelectTab('audit')}
              className="hidden sm:inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#161922] px-2.5 text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
              title="Open Lean 4 Formal Proof & Audit Verifier"
            >
              <span className={leanAllPassed ? 'text-emerald-400' : 'text-amber-400'}>
                {leanPassedLabel}
              </span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span className="text-[#9BA1B0]">Gen {jepaGeneration}</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('releases')}
              className="hidden md:inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#161922] px-2.5 text-[#9BA1B0] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
              title="Open hash-chained Releases & Backups vault"
            >
              <span className={chainValid ? 'text-emerald-400' : 'text-rose-400'}>
                {chainValid ? 'Chain OK' : 'Chain Warn'}
              </span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span className="text-[#D6DAE6]">{releaseCount} saved</span>
            </button>

            <button
              type="button"
              disabled={stressRunning}
              onClick={onQuickRunStress}
              className="inline-flex min-h-[38px] sm:min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-line-strong bg-tint px-2.5 font-sans text-xs font-medium text-emphasis whitespace-nowrap transition-colors hover:bg-accent hover:text-white disabled:opacity-60"
              title="Jump to Stress Lab and run 200,000-trial Monte Carlo verification"
            >
              <Zap className="h-3.5 w-3.5 shrink-0" />
              {stressRunning ? (
                <span>Stress {stressProgress}%</span>
              ) : (
                <>
                  <span className="sm:hidden">200k Stress</span>
                  <span className="hidden sm:inline">Run 200k Stress</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {flywheel}

      {/* Active Stage Content — Single Canonical Page Frame */}
      <div
        key={activeTab}
        className="wb-stage-enter mx-auto w-full max-w-[1440px] px-3 py-3 sm:px-6 sm:py-6"
      >
        {children}
      </div>
    </div>
  );
};
