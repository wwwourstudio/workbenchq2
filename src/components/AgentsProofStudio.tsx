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
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'neural', label: 'Neural', shortLabel: 'Neural', icon: BrainCircuit },
  { id: 'audit', label: 'Proofs', shortLabel: 'Proofs', icon: ShieldCheck },
  { id: 'releases', label: 'Releases', shortLabel: 'Releases', icon: History },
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
      {/* Unified Agents & Proof Top Stage Header (matches QuantumComputeStudio pattern) */}
      <div className="border-b border-white/[0.08] bg-[#13151B]/85 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-2.5 py-1.5 sm:px-6 sm:py-2">
          <div
            role="tablist"
            aria-label="Agents and Proof stages"
            className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5"
          >
            {STUDIO_STAGES.map((stage) => {
              const Icon = stage.icon;
              const isActive = activeTab === stage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onSelectTab(stage.id)}
                  className={`flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-[#ff4d00] text-white shadow-[0_0_16px_-4px_rgba(255,77,0,0.65)]'
                      : 'text-[#9BA1B0] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">{stage.label}</span>
                  <span className="sm:hidden">{stage.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Quiet Live Cross-Stage Status & One-Click Stress Trigger */}
          <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
            <button
              type="button"
              onClick={() => onSelectTab('audit')}
              className="hidden sm:inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#181B24] px-2.5 text-[#D4D6DF] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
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
              className="hidden md:inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#181B24] px-2.5 text-[#9BA1B0] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
              title="Open hash-chained Releases & Backups vault"
            >
              <span className={chainValid ? 'text-emerald-400' : 'text-rose-400'}>
                {chainValid ? 'Chain OK' : 'Chain Warn'}
              </span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span className="text-[#D4D6DF]">{releaseCount} saved</span>
            </button>

            <button
              type="button"
              disabled={stressRunning}
              onClick={onQuickRunStress}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#ff4d00]/45 bg-[#ff4d00]/15 px-2.5 font-sans text-xs font-medium text-[#ff9366] whitespace-nowrap transition-colors hover:bg-[#ff4d00] hover:text-white disabled:opacity-60"
              title="Jump to Stress Lab and run 200,000-trial Monte Carlo verification"
            >
              <Zap className="h-3.5 w-3.5 shrink-0" />
              {stressRunning ? (
                <span>Stress {stressProgress}%</span>
              ) : (
                <>
                  <span className="sm:hidden">Stress</span>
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
