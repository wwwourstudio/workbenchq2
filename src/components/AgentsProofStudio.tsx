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
      {/* Unified Agents & Proof Top Stage Header (matches Kernels Hub pattern) */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 sm:gap-2 border-b border-white/[0.08] bg-[#12141B] px-2.5 py-1.5 sm:px-4 sm:py-2">
        <div className="flex min-w-0 flex-1 sm:flex-none items-center gap-1.5 sm:gap-2">
          <div
            role="tablist"
            aria-label="Agents and Proof stages"
            className="no-scrollbar flex min-w-0 flex-1 sm:flex-none items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5"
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
                  className={`flex h-8 items-center gap-1 sm:gap-1.5 rounded-md px-2 sm:px-2.5 text-[11.5px] sm:text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'bg-[#1F232E] text-white'
                      : 'text-[#8E94A4] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-[#ff6e30]' : ''}`} />
                  <span className="hidden sm:inline">{stage.label}</span>
                  <span className="sm:hidden">{stage.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Quiet Live Cross-Stage Status & Primary Stress Action */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden lg:flex items-center gap-2 font-mono text-[11px] text-[#8C919F] tabular-nums whitespace-nowrap">
            <button
              type="button"
              onClick={() => onSelectTab('audit')}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-white"
              title="Open Lean 4 Formal Proof & Audit Verifier"
            >
              <span className={leanAllPassed ? 'text-emerald-300' : 'text-[#ff6e30]'}>
                {leanPassedLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span>Gen {jepaGeneration}</span>
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onSelectTab('releases')}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-white"
              title="Open hash-chained Releases & Backups vault"
            >
              <span className={chainValid ? 'text-emerald-300' : 'text-rose-400'}>
                {chainValid ? 'Chain OK' : 'Chain Warn'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{releaseCount} saved</span>
            </button>
          </div>

          <button
            type="button"
            disabled={stressRunning}
            onClick={onQuickRunStress}
            className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#ff4d00] px-2.5 sm:px-3 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#ff621f] disabled:opacity-60"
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

      {flywheel}

      {/* Active Stage Content — Single Canonical Page Frame */}
      <div
        key={activeTab}
        className="wb-stage-enter mx-auto w-full max-w-[1440px] space-y-4 px-3 py-3 sm:space-y-6 sm:px-6 sm:py-6"
      >
        {children}
      </div>
    </div>
  );
};
