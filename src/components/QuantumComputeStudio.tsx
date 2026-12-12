import React from 'react';
import {
  ArrowRight,
  Box,
  Compass,
  Cpu,
  Network,
  Server,
} from 'lucide-react';
import {
  formatTokenCount,
  getTierMeshAllowance,
  getTotalAvailableTokens,
} from '../config/tiers';
import type {
  ConnectedQpuNode,
  NavTab,
  QuantumMeshDoc,
  UserProfileDoc,
} from '../types/workbench';

export type QuantumComputeTab = 'qpus' | 'compiler' | 'mesh' | 'viewport' | 'architect';

interface QuantumComputeStudioProps {
  activeTab: QuantumComputeTab;
  onSelectTab: (tab: NavTab) => void;
  userProfile: UserProfileDoc | null;
  isSignedIn: boolean;
  activeMesh: QuantumMeshDoc | null;
  fleetNodes: ConnectedQpuNode[];
  onOpenMeshSync: () => void;
  onOpenPricing: () => void;
  children: React.ReactNode;
}

const QUANTUM_STAGES: Array<{
  id: 'qpus' | 'compiler' | 'mesh' | 'architect';
  stepLabel: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  matchTabs: QuantumComputeTab[];
}> = [
  {
    id: 'qpus',
    stepLabel: '1',
    label: 'Matchmaker & Hardware',
    shortLabel: 'Matchmaker',
    icon: Server,
    matchTabs: ['qpus'],
  },
  {
    id: 'compiler',
    stepLabel: '2',
    label: 'Circuit & Compiler',
    shortLabel: 'Compiler',
    icon: Cpu,
    matchTabs: ['compiler'],
  },
  {
    id: 'mesh',
    stepLabel: '3',
    label: 'Live Mesh & 4D',
    shortLabel: 'Mesh & 4D',
    icon: Network,
    matchTabs: ['mesh', 'viewport'],
  },
  {
    id: 'architect',
    stepLabel: '4',
    label: '10k Architect',
    shortLabel: '10k Arch',
    icon: Compass,
    matchTabs: ['architect'],
  },
];

export const QuantumComputeStudio: React.FC<QuantumComputeStudioProps> = ({
  activeTab,
  onSelectTab,
  userProfile,
  isSignedIn,
  activeMesh,
  fleetNodes,
  onOpenMeshSync,
  onOpenPricing,
  children,
}) => {
  const allowance = getTierMeshAllowance(userProfile, isSignedIn);
  const availableTokens = getTotalAvailableTokens(userProfile);
  const syncedNodes = fleetNodes.filter((n) => n.status === 'synced');
  const pooledQubits = syncedNodes.reduce((sum, n) => sum + n.qubitCapacity, 0);

  const isMeshOrViewport = activeTab === 'mesh' || activeTab === 'viewport';

  const nextAction: { label: string; target: NavTab } | null =
    activeTab === 'qpus'
      ? { label: 'Open Compiler', target: 'compiler' }
      : activeTab === 'compiler'
        ? { label: 'Launch Live Mesh', target: 'mesh' }
        : activeTab === 'mesh'
          ? { label: 'Open 4D View', target: 'viewport' }
          : activeTab === 'viewport'
            ? { label: 'Scale to 10k', target: 'architect' }
            : null;

  return (
    <div className="flex flex-col">
      {/* Unified Quantum Compute Navigation & Plan Bar */}
      <div className="border-b border-white/[0.08] bg-[#13151B]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1560px] flex-wrap items-center justify-between gap-2.5 px-3 py-2 sm:px-6">
          {/* Left: 4-Stage Linear Quantum Workflow */}
          <div className="flex min-w-0 items-center gap-2 overflow-x-auto no-scrollbar">
            <nav
              aria-label="Quantum Compute stages"
              className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0B0D12] p-0.5"
            >
              {QUANTUM_STAGES.map((stage) => {
                const Icon = stage.icon;
                const active = stage.matchTabs.includes(activeTab);
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => onSelectTab(stage.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-[#FF5516] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                        : 'text-[#9BA1B0] hover:bg-white/[0.05] hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">
                      {stage.stepLabel}. {stage.label}
                    </span>
                    <span className="sm:hidden">
                      {stage.stepLabel}. {stage.shortLabel}
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Sub-mode switch inside Stage 3 (eliminates separate Mesh vs Viewport page hopping) */}
            {isMeshOrViewport && (
              <div
                role="group"
                aria-label="Mesh & 4D sub-view"
                className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0B0D12] p-0.5"
              >
                <button
                  type="button"
                  onClick={() => onSelectTab('mesh')}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-md px-2.5 text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    activeTab === 'mesh'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-[#8B91A2] hover:text-white'
                  }`}
                >
                  <Network className="h-3 w-3 text-emerald-400" />
                  <span>Cluster &amp; QEC</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectTab('viewport')}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-md px-2.5 text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    activeTab === 'viewport'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-[#8B91A2] hover:text-white'
                  }`}
                >
                  <Box className="h-3 w-3 text-cyan-300" />
                  <span>4D Lattice</span>
                </button>
              </div>
            )}
          </div>

          {/* Right: Integrated Plan Entitlement, Shared Mesh Fleet & Next Step */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenPricing}
              className="inline-flex min-h-[34px] items-center gap-2 rounded-lg border border-white/[0.09] bg-[#181B24] px-2.5 font-mono text-[11px] tabular-nums text-[#C8CDD9] whitespace-nowrap shrink-0 transition-colors hover:border-[#FF5516]/50 hover:text-white"
              title="Manage subscription plan, QPU mesh quota & PAYG tokens"
            >
              <span className="text-[#FF8C5A] font-semibold">{allowance.tierName}</span>
              <span className="text-white/20" aria-hidden="true">·</span>
              <span>
                {syncedNodes.length}/{allowance.maxMeshQpus} QPUs
              </span>
              {isSignedIn && userProfile && (
                <>
                  <span className="hidden md:inline text-white/20" aria-hidden="true">·</span>
                  <span className="hidden md:inline text-cyan-300">
                    {formatTokenCount(availableTokens)} tok
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenMeshSync}
              className="hidden sm:inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#181B24] px-2.5 font-mono text-[11px] tabular-nums text-[#D6DAE6] whitespace-nowrap shrink-0 transition-colors hover:border-emerald-400/45 hover:text-white"
              title="Open Multi-QPU cluster sync & join dialog"
            >
              <Network
                className={`h-3.5 w-3.5 ${
                  syncedNodes.length > 0 ? 'text-emerald-400' : 'text-[#7C8293]'
                }`}
              />
              <span>
                {activeMesh ? activeMesh.name : 'Fleet'} · {pooledQubits.toLocaleString('en-US')}Q
              </span>
            </button>

            {nextAction && (
              <button
                type="button"
                onClick={() => onSelectTab(nextAction.target)}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-white/[0.14] bg-white/[0.06] px-2.5 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:border-white/30 hover:bg-white/[0.11]"
              >
                <span>{nextAction.label}</span>
                <ArrowRight className="h-3.5 w-3.5 text-[#FF8C5A]" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Active Stage Canvas */}
      <div key={activeTab} className="wb-stage-enter">
        {children}
      </div>
    </div>
  );
};
