import React, { useCallback, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Cpu,
  Gauge,
  Lock,
  MessageSquare,
  Play,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { hilbertJepaController } from '../engine/hilbertJepaController';
import { jepaFunctionBus } from '../engine/jepaFunctionBus';
import {
  liveSseClient,
  useLiveSseClient,
  type QpuBenchmarkReport,
  type QpuBenchmarkResultRow,
  type QpuBenchmarkSuiteId,
} from '../engine/liveSseClient';
import { QPU_MODALITY_LABELS, QPU_SYSTEM_BY_ID } from '../engine/qpuCatalogAndPricing';
import type { CircuitResourceProfile } from '../engine/quantumComputeInsights';
import type { ChatKnowledgeAttachment, QpuCatalogSystem } from '../types/workbench';
import type { JepaMarketplaceForecast } from '../engine/jepaMarketPredictor';

interface HardwareBenchmarkSuitePanelProps {
  systems: QpuCatalogSystem[];
  selectedIds: string[];
  maxMeshQpus: number;
  allowRoadmapQpus: boolean;
  onSetSelectedIds: (updater: string[] | ((prev: string[]) => string[])) => void;
  activeCircuitLabel: string;
  activeCircuitQasm: string;
  activeCircuitProfile: CircuitResourceProfile;
  shots: number;
  onChangeShots: (shots: number) => void;
  configuredProviders: Record<string, boolean>;
  jepaForecast: JepaMarketplaceForecast;
  isSignedIn: boolean;
  onOpenAuth: (reason?: string) => void;
  onOpenPricing: () => void;
  onLaunchCompilerWithSystem: (system: QpuCatalogSystem) => Promise<void> | void;
  onRunCalibratedApiJob: () => Promise<void>;
  onDiscussInChat?: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
  onShowToast: (msg: string) => void;
}

const SUITE_OPTIONS: ReadonlyArray<{
  id: QpuBenchmarkSuiteId;
  label: string;
  shortDesc: string;
}> = [
  {
    id: 'gate_fidelity',
    label: 'Gate Fidelity',
    shortDesc: '1Q/2Q gate & readout error calibration against active hardware telemetry',
  },
  {
    id: 'randomized_bench',
    label: 'Randomized Bench',
    shortDesc: 'Deep Clifford decay probe across high-depth layers & T1 coherence window',
  },
  {
    id: 'ghz_entangle',
    label: 'GHZ Scaling',
    shortDesc: 'Multi-qubit entanglement survival & readout scaling across target topology',
  },
  {
    id: 'active_circuit',
    label: 'Active Circuit',
    shortDesc: 'Exact solver expectation <Z> + circuit gate error on your Composer QASM',
  },
];

const SHOT_OPTIONS = [256, 1024, 4096] as const;

const FRONTIER_PRESET_IDS = [
  'google_willow_105q',
  'ibm_marrakesh_156q',
  'ibm_torino_133q',
  'quantinuum_h2_1',
  'ionq_forte_enterprise_36q',
  'quera_aquila_256q',
];

const MODALITY_MIX_IDS = [
  'google_willow_105q',
  'quantinuum_h2_1',
  'ionq_forte_enterprise_36q',
  'quera_aquila_256q',
  'ibm_marrakesh_156q',
  'xanadu_borealis_216q',
];

function formatQueueSeconds(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  if (seconds < 90) return `${Math.max(0, Math.round(seconds))}s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)}m`;
  return `${(seconds / 3600).toFixed(1)}h`;
}

function formatDataSourceLabel(source: QpuBenchmarkResultRow['dataSource']): string {
  if (source === 'live_api_status') return 'IonQ Live API';
  if (source === 'live_gateway_probe') return 'Live HTTP';
  return 'Calibrated';
}

export const HardwareBenchmarkSuitePanel: React.FC<HardwareBenchmarkSuitePanelProps> = ({
  systems,
  selectedIds,
  maxMeshQpus,
  allowRoadmapQpus,
  onSetSelectedIds,
  activeCircuitLabel,
  activeCircuitQasm,
  activeCircuitProfile,
  shots,
  onChangeShots,
  configuredProviders,
  jepaForecast,
  isSignedIn,
  onOpenAuth,
  onOpenPricing,
  onLaunchCompilerWithSystem,
  onRunCalibratedApiJob,
  onDiscussInChat,
  onShowToast,
}) => {
  const liveSse = useLiveSseClient();

  const [suite, setSuite] = useState<QpuBenchmarkSuiteId>('gate_fidelity');
  const [targetIds, setTargetIds] = useState<string[]>(() => {
    const base = selectedIds.length > 0 ? selectedIds : ['ibm_marrakesh_156q', 'quantinuum_h2_1'];
    const merged = Array.from(new Set([...base, ...FRONTIER_PRESET_IDS])).slice(0, 6);
    return merged;
  });
  const [running, setRunning] = useState<boolean>(false);
  const [tuningWinner, setTuningWinner] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [report, setReport] = useState<QpuBenchmarkReport | null>(null);
  const [showReceiptDetails, setShowReceiptDetails] = useState<boolean>(false);
  const [showTargetPicker, setShowTargetPicker] = useState<boolean>(false);
  const [jepaTuneVerdict, setJepaTuneVerdict] = useState<string | null>(null);

  const benchmarkableSystems = useMemo(
    () => systems.filter((s) => s.hardwareModality !== 'annealing'),
    [systems],
  );

  const targetSystems = useMemo(
    () =>
      targetIds
        .map((id) => QPU_SYSTEM_BY_ID[id])
        .filter((s): s is QpuCatalogSystem => Boolean(s)),
    [targetIds],
  );

  const applyPresetTargets = useCallback(
    (preset: 'mesh' | 'frontier' | 'ionq_willow' | 'modality') => {
      if (preset === 'mesh') {
        const next = selectedIds.filter((id) => QPU_SYSTEM_BY_ID[id]?.hardwareModality !== 'annealing');
        setTargetIds(next.length > 0 ? next.slice(0, 8) : FRONTIER_PRESET_IDS.slice(0, 4));
      } else if (preset === 'frontier') {
        setTargetIds(FRONTIER_PRESET_IDS.filter((id) => Boolean(QPU_SYSTEM_BY_ID[id])).slice(0, 6));
      } else if (preset === 'ionq_willow') {
        setTargetIds(
          ['google_willow_105q', 'google_willow_72q', 'ionq_forte_enterprise_36q', 'quantinuum_h2_1', 'ibm_marrakesh_156q'].filter(
            (id) => Boolean(QPU_SYSTEM_BY_ID[id]),
          ),
        );
      } else {
        setTargetIds(MODALITY_MIX_IDS.filter((id) => Boolean(QPU_SYSTEM_BY_ID[id])).slice(0, 6));
      }
    },
    [selectedIds],
  );

  const toggleTargetId = useCallback(
    (id: string) => {
      setTargetIds((prev) => {
        if (prev.includes(id)) {
          if (prev.length <= 1) {
            onShowToast('Keep at least one QPU target in the benchmark matrix.');
            return prev;
          }
          return prev.filter((item) => item !== id);
        }
        if (prev.length >= 8) {
          onShowToast('Maximum 8 QPUs per concurrent benchmark matrix.');
          return prev;
        }
        return [...prev, id];
      });
    },
    [onShowToast],
  );

  const handleRunBenchmark = useCallback(async () => {
    if (targetIds.length === 0) {
      onShowToast('Select at least one QPU target before running the benchmark.');
      return;
    }
    setRunning(true);
    setErrorMsg(null);
    try {
      const res = await liveSseClient.runQpuBenchmark({
        systemIds: targetIds,
        suite,
        shots,
        circuitQasm: suite === 'active_circuit' ? activeCircuitQasm : undefined,
      });
      if (!res) {
        setErrorMsg('Benchmark request failed. Check server connectivity and retry.');
        onShowToast('Hardware benchmark failed to complete.');
        return;
      }
      setReport(res);
      setJepaTuneVerdict(null);
      const winnerRow = res.results.find((r) => r.systemId === res.winnerSystemId) ?? res.results[0];
      jepaFunctionBus.invoke(
        'qpus',
        `benchmark:${res.suite}`,
        () => res.winnerSystemId,
        {
          payloadHint: res.results.length,
          summary: `Benchmarked ${res.results.length} QPUs (${res.suite}) · Winner ${winnerRow?.name ?? res.winnerSystemId}`,
        },
      );
      onShowToast(
        winnerRow
          ? `Benchmark complete: ${winnerRow.name} leads (${winnerRow.driftAdjustedFidelityPct.toFixed(2)}% drift-adj, score ${winnerRow.benchmarkScore}).`
          : `Benchmark complete across ${res.results.length} QPUs.`,
      );
    } finally {
      setRunning(false);
    }
  }, [activeCircuitQasm, onShowToast, shots, suite, targetIds]);

  const handleJepaAutoSelectAndTune = useCallback(async () => {
    if (!report || report.results.length === 0) return;
    setTuningWinner(true);
    try {
      const eligible = report.results.filter((row) => {
        const sys = QPU_SYSTEM_BY_ID[row.systemId];
        if (!sys) return false;
        if (sys.availability === 'upcoming' && !allowRoadmapQpus) return false;
        return row.feasible;
      });
      const pool = eligible.length > 0 ? eligible : report.results;
      const topSelections = pool.slice(0, Math.max(1, maxMeshQpus));
      const topIds = topSelections.map((r) => r.systemId);
      const winner = topSelections[0];

      onSetSelectedIds(topIds);

      const meanDriftPct =
        topSelections.reduce((acc, row) => acc + row.jepaQueueDriftPct, 0) /
        Math.max(1, topSelections.length);
      const mean2QErrPct = Math.max(0.05, 100 - winner.twoQubitFidelityPct);

      const telemetrySignals = {
        meshDriftPct: Number((meanDriftPct + mean2QErrPct * 1.4).toFixed(2)),
        crosstalkPct: Number((mean2QErrPct * 3.2).toFixed(2)),
        marketSpreadPct: jepaForecast.marketSpreadPct,
        openKernelsCount: topIds.length,
      };

      const serverMpc = await liveSseClient.runServerMpcPlan({ telemetrySignals });
      const plan = serverMpc?.plan ?? (await jepaFunctionBus.runDeterministicMpcPlan(telemetrySignals));

      const nextEpsQ15 = Math.max(
        64,
        Math.min(320, Math.round(96 + mean2QErrPct * 140 + meanDriftPct * 4.5)),
      );
      const nextMaxDeltaQ15 = Math.max(1024, Math.min(4096, Math.round(nextEpsQ15 * 14)));
      hilbertJepaController.setEnvelope(nextEpsQ15, nextMaxDeltaQ15);

      const verdict = `Selected ${topSelections.map((s) => s.name).join(' + ')} · ε tuned to ${nextEpsQ15} Q15 (${plan.bestCandidate.shortLabel}, ΔE ${plan.expectedEnergyDropPct.toFixed(1)}%)`;
      setJepaTuneVerdict(verdict);
      jepaFunctionBus.invoke(
        'qpus',
        'benchmark_jepa_tune',
        () => topIds.join(','),
        { payloadHint: nextEpsQ15, summary: verdict },
      );
      onShowToast(verdict);
    } finally {
      setTuningWinner(false);
    }
  }, [
    allowRoadmapQpus,
    jepaForecast.marketSpreadPct,
    maxMeshQpus,
    onSetSelectedIds,
    onShowToast,
    report,
  ]);

  const handleSendReportToChat = useCallback(() => {
    if (!report || report.results.length === 0) return;
    if (!onDiscussInChat) return;
    const topRows = report.results.slice(0, 5);
    const lines = topRows
      .map(
        (r, idx) =>
          `${idx + 1}. ${r.name} (${formatDataSourceLabel(r.dataSource)}, HTTP ${r.gatewayStatus || 'Local'} ${r.gatewayLatencyMs}ms): 1Q ${r.oneQubitFidelityPct.toFixed(3)}%, 2Q ${r.twoQubitFidelityPct.toFixed(2)}%, Circuit ${r.circuitSuccessPct.toFixed(1)}%, Drift-Adj ${r.driftAdjustedFidelityPct.toFixed(1)}%, Score ${r.benchmarkScore}`,
      )
      .join('\n');
    const summary = [
      `Hardware Benchmark Suite: ${report.suite} (${report.shots} shots)`,
      `Circuit Profile: ${report.circuitProfile.numQubits}Q, ${report.circuitProfile.oneQubitGates} 1Q gates, ${report.circuitProfile.twoQubitGates} 2Q gates, depth ${report.circuitProfile.depth}`,
      `Exact Solver <Z>=${report.solverExpectationZ.toFixed(4)} · |${report.solverTopBitstring}>`,
      `SHA-256 Receipt: ${report.benchmarkDigestSha256}`,
      lines,
    ].join('\n');

    onDiscussInChat(
      {
        id: `qpu_bench_${report.ranAtMs}`,
        kind: 'report',
        title: `Hardware Benchmark · ${report.suite} (${topRows[0]?.name ?? 'Mesh'})`,
        summary,
        domain: 'Hardware Benchmarking',
      },
      `Analyze my live hardware benchmark (${report.suite}, ${report.shots} shots). ${topRows[0]?.name ?? 'Top QPU'} scored ${topRows[0]?.benchmarkScore ?? 0} with ${topRows[0]?.driftAdjustedFidelityPct.toFixed(2) ?? 0}% JEPA drift-adjusted fidelity. Should I apply ZNE/dynamical decoupling or rebalance the mesh?`,
    );
  }, [onDiscussInChat, report]);

  const activeSuiteMeta =
    SUITE_OPTIONS.find((opt) => opt.id === suite) ?? SUITE_OPTIONS[0];

  const liveSourceCount = useMemo(() => {
    if (!report) return 0;
    return report.results.filter((r) => r.dataSource !== 'local_calibrated').length;
  }, [report]);

  const winnerRow = useMemo(() => {
    if (!report || report.results.length === 0) return null;
    return (
      report.results.find((r) => r.systemId === report.winnerSystemId) ??
      report.results[0]
    );
  }, [report]);

  const directKeysCount = useMemo(
    () => Object.values(configuredProviders).filter(Boolean).length,
    [configuredProviders],
  );

  return (
    <div className="space-y-4">
      {/* Control Ribbon: Suite + Shots + Target Presets + Run Action */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#13151A] p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#9BA1B0] tabular-nums">
              <span className="font-semibold text-white">Live Endpoint Fidelity Bench</span>
              <span className="text-white/20" aria-hidden="true">·</span>
              <span>{targetIds.length} targets</span>
              <span className="text-white/20" aria-hidden="true">·</span>
              <span>{directKeysCount} direct API keys</span>
              {liveSse.latestBenchmarkSummary && (
                <>
                  <span className="text-white/20" aria-hidden="true">·</span>
                  <span className="text-emerald-300">
                    SSE last winner: {QPU_SYSTEM_BY_ID[liveSse.latestBenchmarkSummary.winnerSystemId]?.name ?? liveSse.latestBenchmarkSummary.winnerSystemId}
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-[#9AA4BA]">{activeSuiteMeta.shortDesc}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowTargetPicker((v) => !v)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0D0F14] px-3 text-xs font-medium text-[#E4E6EC] whitespace-nowrap shrink-0 transition-colors hover:border-white/25 hover:text-white"
            >
              <Cpu className="h-3.5 w-3.5 text-[#ff8f59]" />
              <span>Targets ({targetIds.length})</span>
              {showTargetPicker ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              disabled={running}
              onClick={() => void handleRunBenchmark()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-4 text-xs font-semibold text-white whitespace-nowrap shrink-0 shadow-[0_8px_24px_-8px_rgba(255,77,0,0.65)] transition-colors hover:bg-[#ff621f] disabled:opacity-55"
            >
              <Play className="h-3.5 w-3.5 shrink-0" />
              <span>{running ? 'Benchmarking…' : 'Run Live Benchmark'}</span>
            </button>
          </div>
        </div>

        {/* Single-line Suite Tabs + Shots + Quick Presets */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
          <div
            role="tablist"
            aria-label="Benchmark protocol suite"
            className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5"
          >
            {SUITE_OPTIONS.map((opt) => {
              const active = suite === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSuite(opt.id)}
                  className={`inline-flex h-7 items-center rounded-md px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[#ff4d00] text-white'
                      : 'text-[#9AA4BA] hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
            <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5 font-mono text-[11px] tabular-nums">
              {SHOT_OPTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onChangeShots(s)}
                  className={`h-7 rounded-md px-2 whitespace-nowrap shrink-0 transition-colors ${
                    shots === s
                      ? 'bg-white/[0.14] font-semibold text-white'
                      : 'text-[#8B91A2] hover:text-white'
                  }`}
                >
                  {s}s
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 font-mono text-[11px]">
              <button
                type="button"
                onClick={() => applyPresetTargets('mesh')}
                className="h-7 rounded-md border border-white/[0.08] bg-[#0D0F14] px-2 text-[#C8D0E0] whitespace-nowrap shrink-0 transition-colors hover:border-white/25 hover:text-white"
              >
                Selected Mesh
              </button>
              <button
                type="button"
                onClick={() => applyPresetTargets('frontier')}
                className="h-7 rounded-md border border-white/[0.08] bg-[#0D0F14] px-2 text-[#C8D0E0] whitespace-nowrap shrink-0 transition-colors hover:border-white/25 hover:text-white"
              >
                Frontier Leaders
              </button>
              <button
                type="button"
                onClick={() => applyPresetTargets('ionq_willow')}
                className="h-7 rounded-md border border-white/[0.08] bg-[#0D0F14] px-2 text-[#C8D0E0] whitespace-nowrap shrink-0 transition-colors hover:border-white/25 hover:text-white"
              >
                IonQ + Willow
              </button>
              <button
                type="button"
                onClick={() => applyPresetTargets('modality')}
                className="h-7 rounded-md border border-white/[0.08] bg-[#0D0F14] px-2 text-[#C8D0E0] whitespace-nowrap shrink-0 transition-colors hover:border-white/25 hover:text-white"
              >
                Modality Mix
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible QPU Target Picker Matrix */}
        {showTargetPicker && (
          <div className="mt-3 border-t border-white/[0.06] pt-3">
            <div className="mb-2 flex items-center justify-between text-[11px] text-[#8B91A2]">
              <span>Toggle up to 8 processors to include in the concurrent gateway &amp; fidelity sweep</span>
              <span className="font-mono tabular-nums text-white">{targetIds.length} / 8 active</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {benchmarkableSystems.map((sys) => {
                const active = targetIds.includes(sys.id);
                return (
                  <button
                    key={sys.id}
                    type="button"
                    onClick={() => toggleTargetId(sys.id)}
                    aria-pressed={active}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 font-mono text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'border-[#ff4d00]/65 bg-[#ff4d00]/18 text-white'
                        : 'border-white/[0.08] bg-[#0D0F14] text-[#9BA1B0] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    <span>{sys.name}</span>
                    <span className="text-[10px] text-[#7D8496]">{sys.physicalQubits}Q</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {errorMsg && (
        <div className="flex items-center justify-between rounded-xl border border-rose-400/35 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-200 hover:text-white whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Clean Empty State vs Live Benchmark Results Matrix */}
      {!report ? (
        <section className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/[0.08] bg-[#13151A] px-6 py-12 text-center">
          <Gauge className="h-7 w-7 text-[#ff6e30]" />
          <div className="max-w-lg space-y-1">
            <h2 className="font-display text-base font-semibold text-white">
              Ready to probe live QPU gateways and score hardware fidelity
            </h2>
            <p className="text-xs leading-relaxed text-[#9AA4BA]">
              Tests HTTP reachability &amp; RTT latency against provider endpoints, fetches IonQ live queue &amp; degradation telemetry, and evaluates{' '}
              <span className="font-mono text-[#D6DAE6]">
                {suite === 'active_circuit'
                  ? `${activeCircuitLabel} (${activeCircuitProfile.numQubits}Q, ${activeCircuitProfile.twoQubitGates} 2Q gates)`
                  : activeSuiteMeta.label}
              </span>{' '}
              with JEPA queue-drift adjustment across {targetSystems.length} selected processors.
            </p>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRunBenchmark()}
            className="mt-1 inline-flex h-9 items-center gap-2 rounded-lg bg-[#ff4d00] px-5 text-xs font-semibold text-white whitespace-nowrap shrink-0 shadow-[0_8px_24px_-8px_rgba(255,77,0,0.65)] transition-colors hover:bg-[#ff621f] disabled:opacity-55"
          >
            <Play className="h-3.5 w-3.5 shrink-0" />
            <span>{running ? 'Running Hardware Probe…' : 'Run Live Benchmark'}</span>
          </button>
        </section>
      ) : (
        <>
          {/* Winner Summary + JEPA Synergy & Calibration Action Strip */}
          {winnerRow && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#13151A] p-4 sm:p-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span className="font-semibold text-emerald-300">Top Ranked · {winnerRow.name}</span>
                    <span className="text-white/20" aria-hidden="true">·</span>
                    <span className="text-white">{winnerRow.driftAdjustedFidelityPct.toFixed(2)}% drift-adjusted</span>
                    <span className="text-white/20" aria-hidden="true">·</span>
                    <span className="text-[#9AA4BA]">Score {winnerRow.benchmarkScore}/100</span>
                    <span className="text-white/20" aria-hidden="true">·</span>
                    <span className="text-[#9AA4BA]">
                      {liveSourceCount > 0
                        ? `${liveSourceCount}/${report.results.length} live endpoint responses`
                        : 'Gateway RTT probe + calibrated gate physics'}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-[#8B91A2] tabular-nums">
                    Exact solver &lt;Z&gt;={report.solverExpectationZ.toFixed(4)} · |{report.solverTopBitstring}&gt; · Circuit {report.circuitProfile.numQubits}Q / {report.circuitProfile.twoQubitGates} 2Q gates / depth {report.circuitProfile.depth}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={tuningWinner}
                    onClick={() => void handleJepaAutoSelectAndTune()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#ff4d00] px-3 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#ff621f] disabled:opacity-55"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    <span>{tuningWinner ? 'Tuning JEPA…' : 'JEPA Select Winner & Tune'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!isSignedIn) {
                        onOpenAuth('Sign in to dispatch a live API calibration job on the winning QPU.');
                        return;
                      }
                      void onRunCalibratedApiJob();
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0D0F14] px-3 text-xs font-medium text-[#E4E6EC] whitespace-nowrap shrink-0 transition-colors hover:border-emerald-400/50 hover:text-white"
                  >
                    <Activity className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    <span>{isSignedIn ? 'Dispatch API Test' : 'Sign in for Live Job'}</span>
                  </button>

                  {onDiscussInChat && (
                    <button
                      type="button"
                      onClick={handleSendReportToChat}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0D0F14] px-3 text-xs font-medium text-[#E4E6EC] whitespace-nowrap shrink-0 transition-colors hover:border-[#ff4d00]/50 hover:text-white"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-[#ff6e30] shrink-0" />
                      <span>Send to Chat</span>
                    </button>
                  )}
                </div>
              </div>

              {jepaTuneVerdict && (
                <div className="mt-3 border-t border-white/[0.06] pt-2.5 font-mono text-[11px] text-emerald-300 tabular-nums">
                  {jepaTuneVerdict}
                </div>
              )}
            </section>
          )}

          {/* Tabular Live Benchmark Matrix */}
          <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#13151A]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-left font-mono text-[11.5px] tabular-nums">
                <thead>
                  <tr className="border-b border-white/[0.08] bg-[#0E1016] text-[10.5px] font-medium text-[#7E89A1]">
                    <th className="px-4 py-2.5">Processor</th>
                    <th className="px-3 py-2.5">Source</th>
                    <th className="px-3 py-2.5">Gateway</th>
                    <th className="px-3 py-2.5 text-right">1Q Fid</th>
                    <th className="px-3 py-2.5 text-right">2Q Fid</th>
                    <th className="px-3 py-2.5 text-right">Readout</th>
                    <th className="px-3 py-2.5 text-right">Circuit %</th>
                    <th className="px-3 py-2.5 text-right">JEPA Drift</th>
                    <th className="px-3 py-2.5 text-right">Drift-Adj %</th>
                    <th className="px-3 py-2.5 text-right">Good/$</th>
                    <th className="px-3 py-2.5 text-right">Score</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {report.results.map((row) => {
                    const sys = QPU_SYSTEM_BY_ID[row.systemId];
                    const isWinner = row.systemId === report.winnerSystemId;
                    const isSelected = selectedIds.includes(row.systemId);
                    const isUpcomingLocked = sys?.availability === 'upcoming' && !allowRoadmapQpus;

                    return (
                      <tr
                        key={row.systemId}
                        className={`transition-colors ${
                          isWinner ? 'bg-[#ff4d00]/[0.06]' : 'hover:bg-white/[0.025]'
                        }`}
                      >
                        <td className="px-4 py-2.5">
                          <div className="font-sans text-xs font-semibold text-white">
                            {row.name}
                          </div>
                          <div className="text-[10px] text-[#8B91A2]">
                            {row.vendorName} · {QPU_MODALITY_LABELS[sys?.hardwareModality ?? 'superconducting']} · {row.physicalQubits}Q
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={
                              row.dataSource === 'live_api_status'
                                ? 'text-emerald-300'
                                : row.dataSource === 'live_gateway_probe'
                                  ? 'text-sky-300'
                                  : 'text-[#9AA4BA]'
                            }
                          >
                            {formatDataSourceLabel(row.dataSource)}
                          </span>
                          {row.liveQueueSeconds !== null && (
                            <div className="text-[10px] text-[#7E89A1]">
                              Queue {formatQueueSeconds(row.liveQueueSeconds)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {row.gatewayReachable ? (
                            <span className="text-emerald-300">
                              HTTP {row.gatewayStatus} · {row.gatewayLatencyMs}ms
                            </span>
                          ) : (
                            <span className="text-[#8B91A2]">
                              {row.gatewayStatus > 0 ? `HTTP ${row.gatewayStatus}` : 'Calibrated'} · {row.gatewayLatencyMs}ms
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#D6DAE6]">
                          {row.oneQubitFidelityPct.toFixed(3)}%
                        </td>
                        <td className="px-3 py-2.5 text-right text-white">
                          {row.twoQubitFidelityPct.toFixed(2)}%
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#C8D0E0]">
                          {row.readoutFidelityPct.toFixed(2)}%
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#E4E6EC]">
                          {row.feasible ? `${row.circuitSuccessPct.toFixed(1)}%` : 'Too small'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-amber-300">
                          -{row.jepaQueueDriftPct.toFixed(2)}%
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-semibold ${
                            isWinner ? 'text-emerald-300' : 'text-white'
                          }`}
                        >
                          {row.feasible ? `${row.driftAdjustedFidelityPct.toFixed(1)}%` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#C8D0E0]">
                          {row.feasible ? row.goodShotsPerUsd.toFixed(1) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-white">
                          {row.benchmarkScore}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (!sys) return;
                                if (isUpcomingLocked) {
                                  onShowToast(`${sys.name} requires Pro ($200/mo) or Quantum Lab.`);
                                  onOpenPricing();
                                  return;
                                }
                                onSetSelectedIds((prev) => {
                                  if (prev.includes(sys.id)) return prev.filter((x) => x !== sys.id);
                                  if (prev.length >= maxMeshQpus) {
                                    return [...prev.slice(0, maxMeshQpus - 1), sys.id];
                                  }
                                  return [...prev, sys.id];
                                });
                              }}
                              className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[10.5px] whitespace-nowrap shrink-0 transition-colors ${
                                isSelected
                                  ? 'border-[#ff4d00] bg-[#ff4d00] text-white'
                                  : 'border-white/[0.12] bg-[#0D0F14] text-[#D6DAE6] hover:border-white/25 hover:text-white'
                              }`}
                            >
                              {isUpcomingLocked && <Lock className="h-3 w-3 shrink-0" />}
                              <span>{isSelected ? 'Selected' : 'Select'}</span>
                            </button>
                            {sys && (
                              <button
                                type="button"
                                onClick={() => void onLaunchCompilerWithSystem(sys)}
                                className="inline-flex h-7 items-center gap-1 rounded border border-white/[0.12] bg-[#0D0F14] px-2 text-[10.5px] text-[#D6DAE6] whitespace-nowrap shrink-0 transition-colors hover:border-[#ff4d00]/50 hover:text-white"
                              >
                                <span>Compile</span>
                                <ArrowRight className="h-3 w-3 shrink-0" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Empirical Comparison Bars & Expandable SHA-256 Audit Receipt */}
          <section className="rounded-2xl border border-white/[0.08] bg-[#13151A] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h3 className="font-display text-sm font-semibold text-white">
                  Raw Circuit Survival vs. JEPA Drift-Adjusted Fidelity
                </h3>
                <p className="text-[11px] text-[#8B91A2]">
                  Solid slate shows calibrated gate error decay; foreground fill shows projected survival after queue wait &amp; thermal drift.
                </p>
              </div>
              <button
                type="button"
                aria-expanded={showReceiptDetails}
                onClick={() => setShowReceiptDetails((v) => !v)}
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0D0F14] px-2.5 font-mono text-[11px] text-[#C8D0E0] whitespace-nowrap shrink-0 hover:border-white/25 hover:text-white"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                <span>Digest {report.benchmarkDigestSha256.slice(0, 12)}…</span>
                {showReceiptDetails ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            </div>

            <div className="mt-3.5 space-y-2.5 font-mono text-[11px] tabular-nums">
              {report.results.map((row) => {
                const rawPct = Math.max(0, Math.min(100, row.circuitSuccessPct));
                const adjPct = Math.max(0, Math.min(100, row.driftAdjustedFidelityPct));
                const isWinner = row.systemId === report.winnerSystemId;
                return (
                  <div key={row.systemId} className="grid grid-cols-12 items-center gap-2">
                    <div className="col-span-4 truncate text-[#DCE2EE] sm:col-span-3">{row.name}</div>
                    <div className="col-span-5 sm:col-span-7">
                      <div className="relative h-2.5 w-full overflow-hidden rounded-sm bg-white/[0.06]">
                        <div
                          className="absolute inset-y-0 left-0 bg-slate-500/45"
                          style={{ width: `${rawPct}%` }}
                        />
                        <div
                          className={`absolute inset-y-0 left-0 ${
                            isWinner ? 'bg-emerald-400' : 'bg-[#ff4d00]'
                          }`}
                          style={{ width: `${adjPct}%` }}
                        />
                      </div>
                    </div>
                    <div className="col-span-3 text-right text-[#C8D0E0] sm:col-span-2">
                      {adjPct.toFixed(1)}% <span className="text-[#787F92]">({row.gatewayLatencyMs}ms)</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {showReceiptDetails && (
              <div className="mt-3.5 space-y-1.5 border-t border-white/[0.07] pt-3 font-mono text-[10.5px] text-[#9AA4BA] tabular-nums">
                <div>SHA-256 Digest: <span className="text-white">{report.benchmarkDigestSha256}</span></div>
                <div>
                  Exact Solver Expectation &lt;Z&gt;: <span className="text-white">{report.solverExpectationZ.toFixed(6)}</span> · Most likely state <span className="text-emerald-300">|{report.solverTopBitstring}&gt;</span>
                </div>
                <div>
                  Circuit Resource Profile: {report.circuitProfile.numQubits}Q · {report.circuitProfile.oneQubitGates} 1Q · {report.circuitProfile.twoQubitGates} 2Q · depth {report.circuitProfile.depth} · {report.shots} shots
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
