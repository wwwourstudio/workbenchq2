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
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'qpus', label: 'Hardware', shortLabel: 'Hardware', icon: Cpu },
  { id: 'compiler', label: 'Compiler', shortLabel: 'Compiler', icon: Code2 },
  { id: 'mesh', label: 'Mesh Scale', shortLabel: 'Mesh', icon: Network },
  { id: 'viewport', label: '4D Lattice', shortLabel: '4D Lattice', icon: Box },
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
      {/* Unified Quantum Studio Top Stage Header (matches Kernels Hub pattern) */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 sm:gap-2 border-b border-white/[0.08] bg-[#12141B] px-2.5 py-1.5 sm:px-4 sm:py-2">
        <div className="flex min-w-0 flex-1 sm:flex-none items-center gap-1.5 sm:gap-2">
          <div
            role="tablist"
            aria-label="Quantum Compute stages"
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

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onOpenPricing}
            className="hidden lg:inline-flex items-center gap-2 font-mono text-[11px] text-[#8C919F] tabular-nums whitespace-nowrap transition-colors hover:text-white"
            title="View plan QPU pooling allowance and upgrade options"
          >
            <span className="text-[#ff6e30]">{allowance.tierName}</span>
            <span aria-hidden="true">·</span>
            <span>{allowance.maxMeshQpus} QPU cap</span>
          </button>

          <button
            type="button"
            onClick={onOpenMeshSync}
            className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              syncedNodes.length > 0
                ? 'border-[#ff4d00]/45 bg-[#1F232E] text-white'
                : 'border-white/[0.09] bg-[#181B24] text-[#D4D6DF] hover:text-white'
            }`}
            title="Manage synced QPU fleet and cloud mesh room"
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                syncedNodes.length > 0 ? 'bg-emerald-400' : 'bg-[#6E7485]'
              }`}
            />
            <span className="hidden sm:inline font-mono text-[11.5px] tabular-nums">
              {fleetNodes.length > 0
                ? `${syncedNodes.length}/${fleetNodes.length} QPUs · ${totalFleetQubits.toLocaleString('en-US')}Q`
                : activeMesh
                  ? activeMesh.name
                  : 'No Fleet'}
            </span>
            <span className="sm:hidden font-mono text-[11.5px] tabular-nums">
              {fleetNodes.length > 0 ? `${syncedNodes.length}/${fleetNodes.length}` : 'Mesh'}
            </span>
          </button>
        </div>
      </div>

      {/* Active Studio Stage Content — Equal Top/Bottom & Side Padding */}
      <div
        key={activeTab}
        className="wb-stage-enter mx-auto w-full max-w-[1440px] px-3 py-3 sm:px-6 sm:py-6"
      >
        {children}
      </div>
    </div>
  );
};
