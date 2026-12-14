import React from 'react';
import { Box, Code2, Cpu, Network } from 'lucide-react';
import { getTierMeshAllowance } from '../config/tiers';
import type {
  ConnectedQpuNode,
  NavTab,
  QuantumMeshDoc,
  UserProfileDoc,
} from '../types/workbench';

export type QuantumComputeTab = 'qpus' | 'compiler' | 'mesh' | 'viewport';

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

const STUDIO_STAGES: Array<{
  id: QuantumComputeTab;
  step: number;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'qpus', step: 1, label: 'Hardware & Matchmaker', shortLabel: 'Hardware', icon: Cpu },
  { id: 'compiler', step: 2, label: 'Compiler & QIR', shortLabel: 'Compiler', icon: Code2 },
  { id: 'mesh', step: 3, label: 'Mesh & FTQC Scale', shortLabel: 'Mesh', icon: Network },
  { id: 'viewport', step: 4, label: '4D Lattice', shortLabel: '4D Lattice', icon: Box },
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
  const syncedNodes = fleetNodes.filter((n) => n.status === 'synced');
  const totalFleetQubits = fleetNodes.reduce((sum, n) => sum + n.qubitCapacity, 0);

  return (
    <div className="flex flex-col">
      {/* Unified Zero-Logo Studio Pipeline Navigation Strip */}
      <div className="border-b border-white/[0.07] bg-[#0F1117]/95">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-3 py-1.5 sm:px-6 sm:py-2">
          <nav
            aria-label="Quantum Compute pipeline stages"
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
                  <span className="hidden xl:inline">{stage.label}</span>
                  <span className="xl:hidden">{stage.shortLabel}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
            <button
              type="button"
              onClick={onOpenMeshSync}
              className="inline-flex min-h-[36px] sm:min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#161922] px-2.5 text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
              title="Manage synced QPU fleet and cloud mesh room"
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  syncedNodes.length > 0 ? 'bg-emerald-400' : 'bg-[#6E7485]'
                }`}
              />
              <span>
                {fleetNodes.length > 0
                  ? `${syncedNodes.length}/${fleetNodes.length} QPUs · ${totalFleetQubits.toLocaleString('en-US')}Q`
                  : activeMesh
                    ? activeMesh.name
                    : 'No Fleet Synced'}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenPricing}
              className="hidden sm:inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#161922] px-2.5 text-[#9BA1B0] whitespace-nowrap transition-colors hover:border-accent/50 hover:text-white"
              title="View plan QPU pooling allowance and upgrade options"
            >
              <span className="text-emphasis">{allowance.tierName}</span>
              <span className="text-white/20" aria-hidden="true">·</span>
              <span>{allowance.maxMeshQpus} QPU cap</span>
            </button>
          </div>
        </div>
      </div>

      {/* Active Studio Stage Content — Unified Canonical Page Frame */}
      <div
        key={activeTab}
        className="wb-stage-enter mx-auto w-full max-w-[1440px] px-3 py-3 sm:px-6 sm:py-6"
      >
        {children}
      </div>
    </div>
  );
};
