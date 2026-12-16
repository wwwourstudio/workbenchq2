import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Network,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  ConnectedQpuNode,
  GateEnvelope,
  QpuDispatchLogEntry,
  QuantumMeshDoc,
  QuantumSolverResult,
  UserProfileDoc,
} from '../types/workbench';
import { useNodeTelemetryFlashes } from '../hooks/useNodeTelemetryFlashes';
import { QPU_SYSTEM_BY_ID } from '../engine/qpuCatalogAndPricing';
import { summarizeHoldings, systemIdForBackend } from '../engine/qpuMarket';
import { useQpuMarket } from '../store/qpuMarketStore';
import { simulationStore } from '../store/simulationStore';
import { buildApiHeaders } from '../lib/authHeaders';

interface MultiQpuMeshModalProps {
  open: boolean;
  onClose: () => void;
  userProfile: UserProfileDoc | null;
  activeMesh: QuantumMeshDoc | null;
  ownedMeshes: QuantumMeshDoc[];
  fleetNodes: ConnectedQpuNode[];
  dispatchLogs: QpuDispatchLogEntry[];
  envelope: GateEnvelope;
  solverResult: QuantumSolverResult;
  onOpenQpuWizard: () => void;
  onOpenAuth: (reason: string) => void;
  onCreateOnlineMesh: (name: string) => Promise<void>;
  onJoinOnlineMesh: (meshId: string, joinCode: string) => Promise<void>;
  onSelectOwnedMesh: (mesh: QuantumMeshDoc) => void;
  onDispatchDistributedRun: () => Promise<void>;
  onToggleNodeDrift: (nodeId: string) => Promise<void>;
  onRemoveNode: (nodeId: string) => Promise<void>;
  /** Add catalog QPUs you hold shots on straight into the fleet (no wizard needed). */
  onAddHeldSystemsToFleet?: (systemIds: string[]) => void;
}

export const MultiQpuMeshModal: React.FC<MultiQpuMeshModalProps> = ({
  open,
  onClose,
  userProfile,
  activeMesh,
  ownedMeshes,
  fleetNodes,
  dispatchLogs,
  envelope,
  solverResult,
  onOpenQpuWizard,
  onOpenAuth,
  onCreateOnlineMesh,
  onJoinOnlineMesh,
  onSelectOwnedMesh,
  onDispatchDistributedRun,
  onToggleNodeDrift,
  onRemoveNode,
  onAddHeldSystemsToFleet,
}) => {
  const [newMeshName, setNewMeshName] = useState('');
  const { market } = useQpuMarket();
  const holdings = useMemo(() => summarizeHoldings(market), [market]);
  const heldBySystem = useMemo(() => new Map(holdings.map((h) => [h.systemId, h.available])), [holdings]);
  const fleetSystemIds = useMemo(
    () => new Set(fleetNodes.map((n) => systemIdForBackend(n.backendId, n.providerId)).filter(Boolean) as string[]),
    [fleetNodes],
  );
  const heldNotInFleet = holdings.filter((h) => h.available > 0 && !fleetSystemIds.has(h.systemId));
  const unfundedNodes = fleetNodes.filter((n) => {
    const sid = systemIdForBackend(n.backendId, n.providerId);
    return n.status === 'synced' && (!sid || (heldBySystem.get(sid) ?? 0) <= 0);
  }).length;
  const totalHeldInFleet = [...fleetSystemIds].reduce((a, id) => a + (heldBySystem.get(id) ?? 0), 0);
  // Same-named meshes were indistinguishable; dedupe by id and suggest a unique default name.
  const uniqueMeshes = useMemo(() => {
    const seen = new Set<string>();
    return ownedMeshes.filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
  }, [ownedMeshes]);
  const suggestedMeshName = useMemo(() => {
    const names = new Set(uniqueMeshes.map((m) => m.name.trim().toLowerCase()));
    let i = uniqueMeshes.length + 1;
    while (names.has(`qpu cluster ${i}`)) i++;
    return `QPU Cluster ${i}`;
  }, [uniqueMeshes]);
  const nameCounts = useMemo(() => {
    const c = new Map<string, number>();
    uniqueMeshes.forEach((m) => c.set(m.name, (c.get(m.name) ?? 0) + 1));
    return c;
  }, [uniqueMeshes]);
  const [joinMeshId, setJoinMeshId] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [meshBusy, setMeshBusy] = useState(false);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [dispatchSettled, setDispatchSettled] = useState(false);
  const [pingingNodeId, setPingingNodeId] = useState<string | null>(null);
  const [nodePingSettled, setNodePingSettled] = useState(false);
  const [nodePingResult, setNodePingResult] = useState<{
    nodeId: string;
    backendId: string;
    providerName: string;
    reachable: boolean;
    status: number;
    latencyMs: number;
    detail: string;
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [meshError, setMeshError] = useState<string | null>(null);
  const [willowBusy, setWillowBusy] = useState(false);
  const [ftqcVerifyBusy, setFtqcVerifyBusy] = useState(false);
  const [certNote, setCertNote] = useState<string | null>(null);
  const settleTimersRef = useRef<{ dispatch?: number; ping?: number }>({});

  const willowFullActive = useMemo(
    () =>
      fleetNodes.some((n) => n.backendId === 'google_willow_105q' && n.status === 'synced') &&
      fleetNodes.some((n) => n.backendId === 'google_willow_72q' && n.status === 'synced'),
    [fleetNodes],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.shiftKey) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleDeployWillowQuick = async () => {
    if (willowBusy) return;
    setWillowBusy(true);
    setMeshError(null);
    try {
      const res = await simulationStore.deployGoogleWillowFleet(fleetNodes, {
        activeMesh,
        uid: userProfile?.uid,
        displayName: userProfile?.displayName,
      });
      setCertNote(
        res.certificateSha256
          ? `Google Willow 105Q + 72Q live · cert ${res.certificateSha256.slice(0, 10)}`
          : 'Google Willow 105Q + 72Q deployed into active mesh.',
      );
    } catch {
      setMeshError('Could not deploy Google Willow fleet.');
    } finally {
      setWillowBusy(false);
    }
  };

  const handleVerifyFtqcQuick = async () => {
    if (ftqcVerifyBusy) return;
    setFtqcVerifyBusy(true);
    setMeshError(null);
    try {
      const totalQ = fleetNodes.reduce((acc, n) => acc + n.qubitCapacity, 0);
      const headers = await buildApiHeaders();
      const resp = await fetch('/api/mesh/ftqc-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          compositeDistance: totalQ >= 177 ? 7 : 5,
          logicalQubits: Math.max(1, Math.floor(totalQ / 49)),
          totalPhysicalQubits: totalQ,
          physicalErrorRate: 0.0028,
          threshold: 0.01,
          decoderMode: 'jepa',
        }),
      });
      const payload = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        belowThreshold?: boolean;
        receiptSha256?: string;
        estimatedLogicalError?: number;
      };
      if (resp.ok && payload.ok) {
        setCertNote(
          `FTQC ${payload.belowThreshold ? 'below threshold' : 'checked'} · εL=${(payload.estimatedLogicalError ?? 0).toExponential(2)} · ${String(payload.receiptSha256 ?? '').slice(0, 10)}`,
        );
      } else {
        setMeshError('FTQC verification failed.');
      }
    } catch {
      setMeshError('Could not reach /api/mesh/ftqc-verify.');
    } finally {
      setFtqcVerifyBusy(false);
    }
  };

  useEffect(() => {
    return () => {
      window.clearTimeout(settleTimersRef.current.dispatch);
      window.clearTimeout(settleTimersRef.current.ping);
    };
  }, []);

  const stats = useMemo(() => {
    const synced = fleetNodes.filter((n) => n.status === 'synced');
    const totalQubits = synced.reduce((acc, n) => acc + n.qubitCapacity, 0);
    const totalShotsSent = fleetNodes.reduce((acc, n) => acc + n.shotsAllocated, 0);
    const totalShotsSaved = fleetNodes.reduce((acc, n) => acc + n.shotsSavedByWgpu, 0);
    const avgGpuUs =
      fleetNodes.length > 0
        ? fleetNodes.reduce((acc, n) => acc + n.measuredGpuUs, 0) / fleetNodes.length
        : 0;
    return {
      syncedCount: synced.length,
      totalCount: fleetNodes.length,
      totalQubits,
      totalShotsSent,
      totalShotsSaved,
      avgGpuUs,
    };
  }, [fleetNodes]);

  const { nodeFlashes, fleetSummary } = useNodeTelemetryFlashes(fleetNodes);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  const handleCreateMesh = async () => {
    if (!userProfile) {
      onOpenAuth('Sign in or create an account to create a live online Multi-QPU Mesh.');
      return;
    }
    const name = newMeshName.trim() || suggestedMeshName;
    if (uniqueMeshes.some((m) => m.name.trim().toLowerCase() === name.toLowerCase())) {
      setMeshError(`You already have a mesh named "${name}". Select it below or pick another name.`);
      return;
    }
    setMeshBusy(true);
    setMeshError(null);
    try {
      await onCreateOnlineMesh(name);
      setNewMeshName('');
    } catch (err) {
      setMeshError(err instanceof Error ? err.message : 'Unable to create online mesh.');
    } finally {
      setMeshBusy(false);
    }
  };

  const handleJoinMesh = async () => {
    if (!userProfile) {
      onOpenAuth('Sign in or create an account to join a shared online Multi-QPU Mesh.');
      return;
    }
    if (!joinMeshId.trim() || !joinCode.trim()) {
      setMeshError('Enter both Mesh ID and Join Code.');
      return;
    }
    setMeshBusy(true);
    setMeshError(null);
    try {
      await onJoinOnlineMesh(joinMeshId.trim(), joinCode.trim());
      setJoinMeshId('');
      setJoinCode('');
    } catch {
      setMeshError('Mesh ID or Join Code did not match an active online cluster.');
    } finally {
      setMeshBusy(false);
    }
  };

  const handleRunDistributed = async () => {
    setDispatchSettled(false);
    setDispatchBusy(true);
    try {
      await onDispatchDistributedRun();
      window.clearTimeout(settleTimersRef.current.dispatch);
      setDispatchSettled(true);
      settleTimersRef.current.dispatch = window.setTimeout(() => setDispatchSettled(false), 850);
    } finally {
      setDispatchBusy(false);
    }
  };

  const handlePingMeshQpu = async (node: ConnectedQpuNode) => {
    setNodePingSettled(false);
    setPingingNodeId(node.id);
    const t0 = performance.now();
    try {
      const headers = await buildApiHeaders();
      const resp = await fetch('/api/qpu/probe', {
        method: 'POST',
        headers,
        body: JSON.stringify({ providerId: node.providerId }),
      });
      const data = (await resp.json()) as {
        reachable?: boolean;
        status?: number;
        latencyMs?: number;
        label?: string;
      };
      const fallbackMs = Math.max(1, Math.round(performance.now() - t0));
      const latencyMs = typeof data.latencyMs === 'number' ? data.latencyMs : fallbackMs;
      const status = typeof data.status === 'number' ? data.status : 0;
      const reachable = Boolean(data.reachable);
      setNodePingResult({
        nodeId: node.id,
        backendId: node.backendId,
        providerName: data.label ?? node.providerName,
        reachable,
        status,
        latencyMs,
        detail: reachable
          ? `${node.backendId} responded HTTP ${status} in ${latencyMs} ms · WGPU pre-gate (${node.measuredGpuUs.toFixed(2)} µs) aligned`
          : `${node.backendId} probe timed out (${latencyMs} ms) — mesh shots stay buffered on WebGPU`,
      });
    } catch {
      const fallbackMs = Math.max(1, Math.round(performance.now() - t0));
      setNodePingResult({
        nodeId: node.id,
        backendId: node.backendId,
        providerName: node.providerName,
        reachable: false,
        status: 0,
        latencyMs: fallbackMs,
        detail: `Network error pinging ${node.backendId} via /api/qpu/probe.`,
      });
    } finally {
      setPingingNodeId(null);
      window.clearTimeout(settleTimersRef.current.ping);
      setNodePingSettled(true);
      settleTimersRef.current.ping = window.setTimeout(() => setNodePingSettled(false), 850);
    }
  };

  const copyInvite = () => {
    if (!activeMesh) return;
    const text = `WorkBenchQ Multi-QPU Mesh\nMesh ID: ${activeMesh.id}\nJoin Code: ${activeMesh.joinCode}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 1600);
  };

  return (
    <div
      className="wb-lightbox-backdrop fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:px-4 sm:py-6"
      role="dialog"
      aria-modal="true"
      aria-label="Multi-QPU Online Sync Mesh"
      onClick={onClose}
    >
      <div
        className="wb-lightbox-surface flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl border shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div aria-hidden="true" className="wb-modal-blur-a" />
        <div aria-hidden="true" className="wb-modal-blur-b" />

        {/* Header */}
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-3 sm:gap-4 border-b border-white/[0.08] bg-[#0D1018]/50 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base sm:text-lg font-semibold text-white">
              Multi-QPU Online Sync &amp; Shot Orchestrator
            </h2>
            <p className="mt-0.5 text-xs text-[#8E95A7]">
              Synchronize quantum processors online, deploy Willow 105Q+72Q, and certify FTQC thresholds.
            </p>
          </div>
          <div className="flex w-full sm:w-auto shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={willowBusy}
              onClick={() => void handleDeployWillowQuick()}
              className={`wb-jepa-card wb-jepa-card--interactive flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                willowFullActive ? 'text-emerald-300' : 'text-[#FFD0B8]'
              }`}
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[#FF7A3D]" />
                <span>{willowBusy ? 'Deploying…' : willowFullActive ? 'Willow 105Q+72Q Live' : 'Deploy Willow'}</span>
              </span>
            </button>
            <button
              type="button"
              disabled={ftqcVerifyBusy}
              onClick={() => void handleVerifyFtqcQuick()}
              className="wb-jepa-card wb-jepa-card--interactive flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#DCE2EE] hover:text-white whitespace-nowrap"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                <span>{ftqcVerifyBusy ? 'Verifying…' : 'Verify FTQC'}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenQpuWizard();
              }}
              className="wb-jepa-card wb-jepa-card--interactive flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <Plus className="h-3.5 w-3.5 text-[#FF7A3D]" />
                <span>Add QPU</span>
              </span>
            </button>
            <button
              type="button"
              disabled={dispatchBusy || stats.syncedCount === 0}
              onClick={() => void handleRunDistributed()}
              className="wb-orange-cta flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-45"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{dispatchBusy ? 'Syncing…' : 'Dispatch'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="ml-auto sm:ml-0 flex h-8 w-8 items-center justify-center rounded-lg text-[#9BA1B0] transition-colors hover:bg-white/[0.07] hover:text-white"
              aria-label="Close multi-QPU sync"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {certNote && (
          <div className="relative z-10 flex items-center justify-between gap-2 border-b border-emerald-400/20 bg-emerald-500/10 px-6 py-2 font-mono text-[11px] text-emerald-200">
            <span className="truncate">{certNote}</span>
            <button
              type="button"
              onClick={() => setCertNote(null)}
              className="shrink-0 text-emerald-200/70 hover:text-white"
              aria-label="Dismiss verification notice"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="relative z-10 flex-1 space-y-4 sm:space-y-6 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {/* Cluster KPI Strip */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 font-mono text-xs tabular-nums sm:grid-cols-4">
            <div
              className={`wb-telemetry-card wb-telemetry-flash-card rounded-lg border border-white/[0.08] bg-[#111116] p-3.5 ${
                dispatchBusy || pingingNodeId
                  ? 'wb-telemetry-card--pinging'
                  : dispatchSettled
                  ? 'wb-telemetry-card--settled'
                  : fleetSummary.flash
                  ? `wb-telemetry-flash-card--${fleetSummary.flash.tone}`
                  : ''
              }`}
            >
              {fleetSummary.flash && (
                <span
                  key={`modal-fleet-1-${fleetSummary.flash.seq}`}
                  aria-hidden="true"
                  className={`wb-telemetry-flash-overlay wb-telemetry-flash-overlay--${fleetSummary.flash.tone}`}
                />
              )}
              <div className="relative z-10 text-[11px] text-[#8E8E98]">Synced Online QPUs</div>
              <div className="relative z-10 mt-1 text-lg font-semibold text-white">
                {stats.syncedCount} / {stats.totalCount}
              </div>
              <div className="relative z-10 mt-0.5 text-[11px] text-emerald-400">
                {activeMesh ? `Cloud Mesh: ${activeMesh.name}` : 'Local Multi-QPU Fleet'}
              </div>
            </div>

            <div
              className={`wb-telemetry-card rounded-lg border border-white/[0.08] bg-[#111116] p-3.5 ${
                dispatchBusy || pingingNodeId
                  ? 'wb-telemetry-card--pinging'
                  : dispatchSettled
                  ? 'wb-telemetry-card--settled'
                  : ''
              }`}
            >
              <div className="text-[11px] text-[#8E8E98]">Pooled Qubit Capacity</div>
              <div className="mt-1 text-lg font-semibold text-white">{stats.totalQubits}Q</div>
              <div className="mt-0.5 text-[11px] text-[#8E8E98]">
                Active circuit: {solverResult.numQubits}Q ({solverResult.presetId})
              </div>
            </div>

            <div
              className={`wb-telemetry-card wb-telemetry-flash-card rounded-lg border border-white/[0.08] bg-[#111116] p-3.5 ${
                dispatchBusy || pingingNodeId
                  ? 'wb-telemetry-card--pinging'
                  : dispatchSettled
                  ? 'wb-telemetry-card--settled'
                  : fleetSummary.flash
                  ? `wb-telemetry-flash-card--${fleetSummary.flash.tone}`
                  : ''
              }`}
            >
              {fleetSummary.flash && (
                <span
                  key={`modal-fleet-coherence-${fleetSummary.flash.seq}`}
                  aria-hidden="true"
                  className={`wb-telemetry-flash-overlay wb-telemetry-flash-overlay--${fleetSummary.flash.tone}`}
                />
              )}
              <div className="relative z-10 flex items-center justify-between gap-1 text-[11px] text-[#8E8E98]">
                <span>Mean T1 / 2Q Error</span>
                {fleetSummary.flash && fleetSummary.flash.t1DeltaUs !== 0 && (
                  <span
                    key={`mft1d-${fleetSummary.flash.seq}`}
                    className={`wb-delta-pop text-[10px] font-medium ${
                      fleetSummary.flash.t1Tone === 'improve' ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {fleetSummary.flash.t1DeltaUs > 0 ? '+' : ''}
                    {fleetSummary.flash.t1DeltaUs.toFixed(0)}µs
                  </span>
                )}
              </div>
              <div className="relative z-10 mt-1 flex items-baseline gap-2 text-lg font-semibold text-white">
                <span
                  key={fleetSummary.flash?.t1Tone ? `mft1-${fleetSummary.flash.seq}` : 'mft1-idle'}
                  className={
                    fleetSummary.flash?.t1Tone === 'improve'
                      ? 'wb-metric-flash-improve text-emerald-300'
                      : fleetSummary.flash?.t1Tone === 'degrade'
                        ? 'wb-metric-flash-degrade text-rose-300'
                        : ''
                  }
                >
                  {fleetNodes.length > 0 ? `${Math.round(fleetSummary.meanT1Us)}µs` : '—'}
                </span>
                <span className="text-xs font-normal text-[#6B6B76]">/</span>
                <span
                  key={fleetSummary.flash?.errTone ? `mferr-${fleetSummary.flash.seq}` : 'mferr-idle'}
                  className={`text-sm ${
                    fleetSummary.flash?.errTone === 'improve'
                      ? 'wb-metric-flash-improve text-emerald-300'
                      : fleetSummary.flash?.errTone === 'degrade'
                        ? 'wb-metric-flash-degrade text-rose-300'
                        : 'text-emerald-400'
                  }`}
                >
                  {fleetNodes.length > 0 ? `${(fleetSummary.meanGateErr2Q * 100).toFixed(2)}%` : '—'}
                </span>
              </div>
              <div className="relative z-10 mt-0.5 text-[11px] text-[#8E8E98]">
                {stats.totalShotsSaved.toLocaleString()} shots saved · {stats.totalShotsSent.toLocaleString()} sent
              </div>
            </div>

            <div
              className={`wb-telemetry-card rounded-lg border border-white/[0.08] bg-[#111116] p-3.5 ${
                dispatchBusy || pingingNodeId
                  ? 'wb-telemetry-card--pinging'
                  : dispatchSettled
                  ? 'wb-telemetry-card--settled'
                  : ''
              }`}
            >
              <div className="text-[11px] text-[#8E8E98]">Mean wgpu Pre-Gate</div>
              <div className="mt-1 text-lg font-semibold text-emphasis">
                {stats.avgGpuUs.toFixed(2)} µs
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#8E8E98]">
                Env eps={envelope.epsQ15} · W={envelope.batchWindowTicks}
              </div>
            </div>
          </div>

          {/* Real-Time Cloud Mesh Sync Controls */}
          <div className="rounded-lg border border-white/[0.08] bg-[#08080B] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Network className="h-4 w-4 text-emphasis" />
                <div>
                  <div className="text-xs font-semibold text-white">
                    Live Cloud Cluster Sync (Cross-Device &amp; Multi-Operator)
                  </div>
                  <div className="text-[11px] text-[#8E8E98]">
                    Create or join a shared Mesh ID so separate browsers, teams, and local wgpu rigs sync QPU state in real time.
                  </div>
                </div>
              </div>

              {activeMesh && (
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <span className="rounded border border-emerald-500/30 bg-emerald-950/20 px-2.5 py-1 text-emerald-300">
                    ID: {activeMesh.id} · Code: {activeMesh.joinCode}
                  </span>
                  <button
                    type="button"
                    onClick={copyInvite}
                    className="flex items-center gap-1 rounded border border-white/[0.1] bg-[#141418] px-2.5 py-1 text-white hover:border-accent"
                  >
                    {copiedInvite ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedInvite ? 'Copied' : 'Copy Invite'}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newMeshName}
                  onChange={(e) => setNewMeshName(e.target.value)}
                  placeholder={suggestedMeshName}
                  className="min-w-0 flex-1 rounded border border-white/[0.1] bg-[#111116] px-3 py-1.5 text-xs text-white focus:border-accent focus:outline-none"
                />
                <button
                  type="button"
                  disabled={meshBusy}
                  onClick={() => void handleCreateMesh()}
                  className="shrink-0 rounded bg-white px-3.5 py-1.5 text-xs font-semibold text-[#050505] hover:bg-[#E4E4EA] disabled:opacity-50"
                >
                  Create Live Mesh
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={joinMeshId}
                  onChange={(e) => setJoinMeshId(e.target.value)}
                  placeholder="Mesh ID (mesh_...)"
                  className="min-h-[38px] sm:min-h-0 min-w-0 flex-1 rounded border border-white/[0.1] bg-[#111116] px-2.5 py-1.5 font-mono text-xs text-white focus:border-accent focus:outline-none"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                    placeholder="Code"
                    className="min-h-[38px] sm:min-h-0 flex-1 sm:w-24 sm:flex-initial rounded border border-white/[0.1] bg-[#111116] px-2.5 py-1.5 font-mono text-xs text-white focus:border-accent focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={meshBusy}
                    onClick={() => void handleJoinMesh()}
                    className="min-h-[38px] sm:min-h-0 shrink-0 rounded border border-white/[0.14] bg-[#141418] px-3.5 py-1.5 text-xs font-medium text-white hover:border-accent disabled:opacity-50"
                  >
                    Join
                  </button>
                </div>
              </div>
            </div>

            {uniqueMeshes.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10.5px] text-[#6B6B76]">Your Meshes:</span>
                {uniqueMeshes.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectOwnedMesh(m)}
                    className={`rounded px-2.5 py-1 font-mono text-[11px] transition-colors ${
                      activeMesh?.id === m.id
                        ? 'bg-control text-white'
                        : 'border border-white/[0.08] bg-[#111116] text-[#A1A1AA] hover:text-white'
                    }`}
                    title={`Mesh ${m.id} · code ${m.joinCode}`}
                  >
                    {m.name}
                    {(nameCounts.get(m.name) ?? 0) > 1 && (
                      <span className="ml-1 text-[#6B6B76]">·{m.id.slice(-4)}</span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {meshError && <div className="mt-2 text-xs text-rose-400">{meshError}</div>}
          </div>

          {/* Connected Quantum Computers Table */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">
                Connected Quantum Computers ({fleetNodes.length})
              </h3>
              <span className="font-mono text-[11px] text-[#8E8E98]">
                Circuit cuts &amp; shots balance automatically across healthy nodes
              </span>
            </div>

            {/* Holdings link: dispatch spends shots you bought on the QPU market first */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#0E0E12] px-3 py-2 font-mono text-[11px] text-[#A1A1AA]">
              <span>
                {totalHeldInFleet > 0 ? (
                  <>
                    <span className="text-white">{totalHeldInFleet.toLocaleString()}</span> held shots fund this fleet
                    {unfundedNodes > 0 && (
                      <span className="text-amber-300">
                        {' · '}
                        {unfundedNodes} node{unfundedNodes === 1 ? '' : 's'} without shots bill tokens
                      </span>
                    )}
                  </>
                ) : holdings.length > 0 ? (
                  'Your held shots are on QPUs that are not in this fleet yet.'
                ) : (
                  'No held shots. Dispatch bills platform tokens; buy shots on Hardware to run cheaper and resell leftovers.'
                )}
              </span>
              {heldNotInFleet.length > 0 && onAddHeldSystemsToFleet && (
                <span className="flex flex-wrap items-center gap-1.5">
                  {heldNotInFleet.slice(0, 4).map((h) => (
                    <button
                      key={h.systemId}
                      type="button"
                      onClick={() => onAddHeldSystemsToFleet([h.systemId])}
                      className="rounded border border-white/[0.12] bg-[#141418] px-2 py-0.5 text-white hover:border-accent"
                    >
                      <Plus className="mr-1 inline h-3 w-3" />
                      {QPU_SYSTEM_BY_ID[h.systemId]?.name ?? h.systemId} · {(h.available / 1000).toFixed(h.available % 1000 ? 1 : 0)}k
                    </button>
                  ))}
                </span>
              )}
            </div>

            {(pingingNodeId || nodePingResult) && (
              <div
                className={`wb-telemetry-card mb-3 rounded-lg border px-4 py-2.5 text-xs ${
                  pingingNodeId
                    ? 'wb-telemetry-card--pinging border-line-strong bg-[#17110F] text-[#F4F5F7]'
                    : nodePingResult?.reachable
                    ? `border-emerald-500/40 bg-emerald-950/20 text-emerald-200 ${
                        nodePingSettled ? 'wb-telemetry-card--settled' : ''
                      }`
                    : `border-amber-500/40 bg-amber-950/20 text-amber-200 ${
                        nodePingSettled
                          ? 'wb-telemetry-card--settled wb-telemetry-card--settled-warn'
                          : ''
                      }`
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium">
                    {pingingNodeId ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin text-emphasis" />
                    ) : nodePingResult?.reachable ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
                    )}
                    <span>
                      {pingingNodeId
                        ? `Pinging External QPU (${fleetNodes.find((n) => n.id === pingingNodeId)?.backendId ?? 'Node'})`
                        : `${nodePingResult?.providerName} (${nodePingResult?.backendId}) · ${
                            nodePingResult?.reachable ? 'Reachable' : 'Timeout / Unreachable'
                          }`}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-[#D4D4DC]">
                    {pingingNodeId ? (
                      <span className="text-emphasis">Measuring RTT...</span>
                    ) : (
                      <>
                        {nodePingResult && nodePingResult.status > 0 && `HTTP ${nodePingResult.status} · `}
                        <span className="text-white">{nodePingResult?.latencyMs} ms</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="mt-1 font-mono text-[11px] text-[#A1A1AA]">
                  {pingingNodeId
                    ? 'Probing external QPU gateway & WGPU pre-gate telemetry...'
                    : nodePingResult?.detail}
                </div>
              </div>
            )}

            <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#111116]">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[11px] text-[#8E8E98]">
                    <th className="px-4 py-2.5 font-medium">Backend / Provider</th>
                    <th className="px-3 py-2.5 font-medium">Operator</th>
                    <th className="px-3 py-2.5 text-right font-medium">Qubits</th>
                    <th className="px-3 py-2.5 text-right font-medium">T1 / 2Q Err</th>
                    <th className="px-3 py-2.5 text-right font-medium">wgpu µs</th>
                    <th className="px-3 py-2.5 text-right font-medium">Shots (Sent / Saved)</th>
                    <th className="px-3 py-2.5 text-right font-medium">Held</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {fleetNodes.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-4 py-6 text-center text-[11.5px] text-[#8E8E98]">
                        No quantum computers in this fleet yet.{' '}
                        {heldNotInFleet.length > 0 && onAddHeldSystemsToFleet ? (
                          <button
                            type="button"
                            onClick={() => onAddHeldSystemsToFleet(heldNotInFleet.map((h) => h.systemId))}
                            className="text-white underline decoration-white/30 underline-offset-2 hover:text-accent"
                          >
                            Add the {heldNotInFleet.length} QPU{heldNotInFleet.length === 1 ? '' : 's'} you hold shots on
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenQpuWizard();
                            }}
                            className="text-white underline decoration-white/30 underline-offset-2 hover:text-accent"
                          >
                            Connect one with the WebGPU wizard
                          </button>
                        )}
                      </td>
                    </tr>
                  )}
                  {fleetNodes.map((node) => {
                    const flash = nodeFlashes[node.id];
                    return (
                    <tr
                      key={node.id}
                      className={`transition-colors hover:bg-white/[0.02] ${
                        flash?.tone === 'improve'
                          ? 'bg-emerald-500/[0.045]'
                          : flash?.tone === 'degrade'
                            ? 'bg-rose-500/[0.055]'
                            : ''
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-white">{node.backendId}</div>
                        <div className="text-[10.5px] text-[#8E8E98]">
                          {node.providerName} · {node.transportMode === 'browser_webgpu' ? 'WebGPU' : 'wgpu-rs'}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-[#D4D4DC]">{node.operatorName}</td>
                      <td className="px-3 py-3 text-right text-white">{node.qubitCapacity}Q</td>
                      <td className="wb-telemetry-flash-card px-3 py-3 text-right text-[#A1A1AA]">
                        {flash && (
                          <span
                            key={`row-flash-${node.id}-${flash.seq}`}
                            aria-hidden="true"
                            className={`wb-telemetry-flash-overlay wb-telemetry-flash-overlay--${flash.tone}`}
                          />
                        )}
                        <div className="relative z-10 inline-flex items-baseline justify-end gap-1">
                          <span
                            key={flash?.t1Tone ? `rt1-${node.id}-${flash.seq}` : `rt1-${node.id}`}
                            className={
                              flash?.t1Tone === 'improve'
                                ? 'wb-metric-flash-improve font-medium text-emerald-300'
                                : flash?.t1Tone === 'degrade'
                                  ? 'wb-metric-flash-degrade font-medium text-rose-300'
                                  : ''
                            }
                          >
                            {node.t1Us.toFixed(0)}µs
                          </span>
                          <span className="text-[#6B6B76]">/</span>
                          <span
                            key={flash?.errTone ? `rerr-${node.id}-${flash.seq}` : `rerr-${node.id}`}
                            className={
                              flash?.errTone === 'improve'
                                ? 'wb-metric-flash-improve font-medium text-emerald-300'
                                : flash?.errTone === 'degrade'
                                  ? 'wb-metric-flash-degrade font-medium text-rose-300'
                                  : ''
                            }
                          >
                            {(node.gateErr2Q * 100).toFixed(2)}%
                          </span>
                        </div>
                        {flash && (flash.t1DeltaUs !== 0 || flash.errDeltaPct !== 0) && (
                          <div
                            key={`rdelta-${node.id}-${flash.seq}`}
                            className="wb-delta-pop relative z-10 mt-0.5 block text-[10px]"
                          >
                            {flash.t1DeltaUs !== 0 && (
                              <span
                                className={
                                  flash.t1Tone === 'improve' ? 'text-emerald-400' : 'text-amber-300'
                                }
                              >
                                {flash.t1DeltaUs > 0 ? '+' : ''}
                                {flash.t1DeltaUs.toFixed(0)}µs
                              </span>
                            )}
                            {flash.t1DeltaUs !== 0 && flash.errDeltaPct !== 0 && (
                              <span className="mx-1 text-[#6B6B76]">·</span>
                            )}
                            {flash.errDeltaPct !== 0 && (
                              <span
                                className={
                                  flash.errTone === 'improve' ? 'text-emerald-400' : 'text-rose-300'
                                }
                              >
                                {flash.errDeltaPct > 0 ? '+' : ''}
                                {flash.errDeltaPct.toFixed(2)}%
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right text-emphasis">
                        {node.measuredGpuUs.toFixed(2)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <span className="text-white">{node.shotsAllocated}</span>
                        <span className="text-[#6B6B76]"> / </span>
                        <span className="text-emerald-400">{node.shotsSavedByWgpu}</span>
                      </td>
                      <td className="px-3 py-3 text-right">
                        {(() => {
                          const sid = systemIdForBackend(node.backendId, node.providerId);
                          const held = sid ? heldBySystem.get(sid) ?? 0 : 0;
                          return held > 0 ? (
                            <span className="text-white">{held.toLocaleString()}</span>
                          ) : (
                            <span className="text-[#6B6B76]" title="Dispatch to this node bills platform tokens">tokens</span>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={
                            node.status === 'synced'
                              ? 'text-emerald-400'
                              : node.status === 'degraded'
                              ? 'text-amber-400'
                              : 'text-[#8E8E98]'
                          }
                        >
                          {node.status === 'synced'
                            ? 'Synced'
                            : node.status === 'degraded'
                            ? 'Drift Rerouted'
                            : node.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={pingingNodeId === node.id}
                            onClick={() => void handlePingMeshQpu(node)}
                            title="Ping external QPU gateway telemetry"
                            className="rounded border border-white/[0.1] px-2 py-1 text-[10.5px] text-[#D4D4DC] transition-colors hover:border-accent hover:text-white disabled:opacity-50"
                          >
                            <Activity className="mr-1 inline h-3 w-3 text-emphasis" />
                            {pingingNodeId === node.id ? 'Pinging...' : 'Ping'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void onToggleNodeDrift(node.id)}
                            title={
                              node.status === 'synced'
                                ? 'Simulate drift & failover shots to healthy QPUs'
                                : 'Recalibrate and restore node to sync'
                            }
                            className="rounded border border-white/[0.1] px-2 py-1 text-[10.5px] text-[#D4D4DC] hover:border-accent hover:text-white"
                          >
                            <RefreshCw className="inline h-3 w-3 mr-1" />
                            {node.status === 'synced' ? 'Failover' : 'Recalibrate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void onRemoveNode(node.id)}
                            title="Remove QPU node"
                            className="rounded border border-white/[0.1] p-1 text-[#8E8E98] hover:border-rose-500/40 hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Live Shot Dispatch & Queue Ledger */}
          <div>
            <div className="mb-2 flex items-center gap-2">
              <Activity className="h-3.5 w-3.5 text-emphasis" />
              <h3 className="font-display text-sm font-semibold text-white">
                Recent Hardware Shot Queue &amp; Dispatch Ledger
              </h3>
            </div>
            <div className="max-h-44 overflow-y-auto rounded-lg border border-white/[0.08] bg-[#070709] p-3 font-mono text-[11px] tabular-nums">
              {dispatchLogs.length === 0 ? (
                <div className="py-3 text-center text-[#6B6B76]">
                  Click &ldquo;Sync &amp; Dispatch Shots&rdquo; to distribute OpenQASM 3.0 partitions across synced QPUs.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {dispatchLogs.slice(0, 12).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.04] pb-1.5 last:border-none"
                    >
                      <div className="flex items-center gap-2 text-[#D4D4DC]">
                        <span className="text-[#6B6B76]">{entry.timestamp}</span>
                        <span className="text-white">{entry.backendId}</span>
                        <span className="text-[#8E8E98]">({entry.circuitName})</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span>{entry.shotsSent} shots sent</span>
                        {typeof entry.fundedShots === 'number' && (
                          <span className={entry.fundedShots > 0 ? 'text-white' : 'text-[#6B6B76]'}>
                            {entry.fundedShots > 0 ? `${entry.fundedShots} from holdings` : 'tokens'}
                          </span>
                        )}
                        <span className="text-emerald-400">{entry.shotsSaved} cached on wgpu</span>
                        <span className="text-[#6B6B76]">{entry.windowHash.slice(0, 10)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#070709] px-4 py-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-3.5">
          <div className="font-mono text-[11px] text-[#8E8E98] tabular-nums">
            {stats.syncedCount} synced QPU{stats.syncedCount === 1 ? '' : 's'} · {stats.totalQubits}Q pooled
            {activeMesh ? ` · Live Mesh ${activeMesh.id}` : ''}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] sm:min-h-0 rounded-lg border border-white/[0.16] bg-[#141418] px-4 py-1.5 text-xs font-medium text-white transition-colors hover:border-white/35 hover:bg-[#1B1B22]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
