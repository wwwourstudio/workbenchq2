import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  Layers,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { GateEnvelope } from '../types/workbench';
import {
  AgentJepaFabricState,
  encodeQ15WeightBundle,
  packFabricWeights345,
  UNIVERSAL_DOMAIN_SPECS,
  UniversalDomainId,
} from '../engine/agentJepaFabric';

interface AgentJepaCommandCenterProps {
  fabric: AgentJepaFabricState;
  envelope: GateEnvelope;
  onRunFlywheelRound: (steps?: number) => void;
  onSelectDomain: (domainId: UniversalDomainId) => void;
  onImportCustomTrajectory: (rawText: string) => void;
  onDispatchShardApi: () => Promise<void>;
  onVerifyReceiptReplay: () => void;
  onResetGenesis: () => void;
  onApplyAgentEnvelope: () => void;
}

const DOMAIN_ORDER: UniversalDomainId[] = [
  'quantum_control',
  'dynamical_physics',
  'robotics_control',
  'materials_lattice',
  'custom_import',
];

export const AgentJepaCommandCenter: React.FC<AgentJepaCommandCenterProps> = ({
  fabric,
  envelope,
  onRunFlywheelRound,
  onSelectDomain,
  onImportCustomTrajectory,
  onDispatchShardApi,
  onVerifyReceiptReplay,
  onResetGenesis,
  onApplyAgentEnvelope,
}) => {
  const [shardBusy, setShardBusy] = useState(false);
  const [customDraft, setCustomDraft] = useState(
    '0.12, -0.08, 0.34, 0.05, -0.21, 0.19, 0.04, -0.15\n0.15, -0.05, 0.31, 0.09, -0.18, 0.22, 0.07, -0.11\n0.18, -0.02, 0.28, 0.12, -0.14, 0.25, 0.11, -0.08',
  );
  const [importError, setImportError] = useState<string | null>(null);

  const activeSpec = UNIVERSAL_DOMAIN_SPECS[fabric.domainId];

  const handleDispatch = async () => {
    setShardBusy(true);
    try {
      await onDispatchShardApi();
    } finally {
      setShardBusy(false);
    }
  };

  const handleImport = () => {
    setImportError(null);
    try {
      onImportCustomTrajectory(customDraft);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to parse trajectory');
    }
  };

  const handleDownloadWeightBundle = () => {
    const weights = packFabricWeights345(fabric);
    const { bytes } = encodeQ15WeightBundle(weights);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `q15_i16_le_v1_gen${fabric.generation}.bin`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadAgentPlan = () => {
    const payload = {
      epistemic_mode: 'numerical_scan',
      domain_id: fabric.domainId,
      domain_hash: fabric.domainHash,
      generation: fabric.generation,
      bundle_sha256: fabric.bundleSha256,
      envelope,
      agent_plan: fabric.lastAgentPlan,
      robustness_league: fabric.lastLeagueReport,
      ceiling_cascade: fabric.lastCascadeReport,
      receipt_chain_head: fabric.receiptChain[fabric.receiptChain.length - 1] ?? null,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agent_plan_round_${fabric.round}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const latestReceipt = fabric.receiptChain[fabric.receiptChain.length - 1] ?? null;

  return (
    <div className="space-y-6">
      {/* Header & Control Strip */}
      <section className="rounded-xl border border-white/[0.08] bg-[#161820] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-wider">
              <span className="text-cyan-400">epistemic_mode: numerical_scan</span>
              <span className="text-[#565A68]">·</span>
              <span className="text-[#9499A8]">Zero External AI · Local Q15 Integer Fabric</span>
            </div>
            <h2 className="mt-1.5 font-display text-lg font-semibold text-white">
              Universal Semigroup-JEPA, 4-Agent Fleet &amp; Robustness Stress League
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#9499A8]">
              {activeSpec.description} Every weight update runs in saturating Q15 integer arithmetic, is stress-tested against Held-Out OOD shocks and a frozen Hall-of-Fame corpus, and promotes atomically or rolls back cleanly.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onRunFlywheelRound(1)}
              className="flex items-center gap-1.5 rounded-lg bg-[#FF5516] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#FF6A33] whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Run Flywheel Round</span>
            </button>
            <button
              type="button"
              onClick={() => onRunFlywheelRound(5)}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111319] px-3 py-2 text-xs font-medium text-white transition-colors hover:border-[#FF5516]/60 whitespace-nowrap"
            >
              <Activity className="h-3.5 w-3.5 text-[#FF5516]" />
              <span>Run 5 Rounds</span>
            </button>
            <button
              type="button"
              onClick={handleDispatch}
              disabled={shardBusy}
              className="flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-300 transition-colors hover:bg-cyan-500/20 disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{shardBusy ? 'Dispatching...' : 'Dispatch /api/jepa-shard'}</span>
            </button>
            <button
              type="button"
              onClick={onResetGenesis}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-2 text-xs font-medium text-[#9499A8] transition-colors hover:text-white whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Genesis Reset</span>
            </button>
          </div>
        </div>

        {/* Universal Pluggable Domain Selector */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-white/[0.08] pt-4">
          <span className="mr-2 font-mono text-[11px] uppercase tracking-wider text-[#6E7382]">
            Domain Adapter
          </span>
          {DOMAIN_ORDER.map((id) => {
            const spec = UNIVERSAL_DOMAIN_SPECS[id];
            const active = fabric.domainId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectDomain(id)}
                className={`rounded-md px-3 py-1.5 font-mono text-[11px] transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#111319] font-semibold'
                    : 'bg-white/[0.04] text-[#9499A8] hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                {spec.shortTag}
              </button>
            );
          })}
        </div>

        {/* Custom Q15 Trajectory Importer */}
        {fabric.domainId === 'custom_import' && (
          <div className="mt-4 rounded-lg border border-white/[0.08] bg-[#111319] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-white">
                Custom Trajectory Import (CSV or JSON numeric rows → saturating Q15 observables)
              </div>
              <button
                type="button"
                onClick={handleImport}
                className="flex items-center gap-1.5 rounded-md bg-[#FF5516] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#FF6A33]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Load into Q15 Adapter</span>
              </button>
            </div>
            <textarea
              value={customDraft}
              onChange={(e) => setCustomDraft(e.target.value)}
              rows={3}
              aria-label="Custom CSV or JSON trajectory rows"
              className="mt-2.5 w-full rounded-md border border-white/[0.08] bg-[#0C0E13] p-2.5 font-mono text-[11px] text-[#D4D4DC] focus:border-[#FF5516] focus:outline-none"
            />
            {importError && (
              <div className="mt-1.5 font-mono text-[11px] text-rose-400">{importError}</div>
            )}
          </div>
        )}

        {/* Unboxed 5-Metric Strip */}
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-white/[0.08] pt-4 font-mono tabular-nums lg:grid-cols-5">
          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">Flywheel Generation</div>
            <div className="mt-0.5 text-sm font-semibold text-white">
              Gen-{fabric.generation} · R{fabric.round}
            </div>
            <div className="mt-0.5 text-[11px] text-[#9499A8]">
              {fabric.promotionsCount} promoted · {fabric.rollbacksCount} rolled back
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">Shadow League OOD / HoF</div>
            <div className="mt-0.5 text-sm font-semibold text-emerald-400">
              {fabric.lastLeagueReport
                ? `${fabric.lastLeagueReport.oodPassRatePct}% OOD · ${fabric.lastLeagueReport.hallOfFamePassRatePct}% HoF`
                : 'Awaiting Round'}
            </div>
            <div className="mt-0.5 text-[11px] text-[#9499A8]">
              {fabric.lastLeagueReport
                ? `Silence ${fabric.lastLeagueReport.silenceFloorPct}% · ${fabric.lastLeagueReport.stealthTripsCaught} stealth trips`
                : 'Frozen Hall-of-Fame ready'}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">Semigroup &amp; IBP Box</div>
            <div className="mt-0.5 text-sm font-semibold text-cyan-300">
              {fabric.lastCascadeReport
                ? `k4 Δ=${fabric.lastCascadeReport.semigroupErrorK4Q15} · IBP ${fabric.lastCascadeReport.ibpMaxWidthQ15}`
                : 'k ∈ {1,4,16} ready'}
            </div>
            <div className="mt-0.5 text-[11px] text-[#9499A8]">
              {fabric.lastCascadeReport
                ? `k16 Δ=${fabric.lastCascadeReport.semigroupErrorK16Q15} · Freivalds ${fabric.lastCascadeReport.freivaldsResult.passed ? '2^-64 PASS' : 'FAIL'}`
                : '4-Subspace factorized JEPA'}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">Budget-Capped TTA</div>
            <div className="mt-0.5 text-sm font-semibold text-white">
              {fabric.ttaStepsUsed}/3 steps · {fabric.ttaResetsCount} resets
            </div>
            <div className="mt-0.5 text-[11px] text-[#9499A8]">
              Session drift {fabric.ttaSessionDriftQ15} / 4096 Q15
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-[#8E8E98]">Q15W_V01 Weight Bundle</div>
            <div className="mt-0.5 truncate text-sm font-semibold text-white" title={fabric.bundleSha256}>
              {fabric.bundleSha256.slice(0, 14)}…
            </div>
            <div className="mt-0.5 text-[11px] text-[#9499A8]">
              345 i16 weights · Nonce #{fabric.windowNonce}
            </div>
          </div>
        </div>
      </section>

      {/* Main 12-Col Grid: 4-Agent Fleet + Robustness League & Cascade */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 6 cols: Local 4-Agent Fleet & Proposed Envelope */}
        <section className="rounded-xl border border-white/[0.08] bg-[#161820] p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
            <div>
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-cyan-400">
                LocalAgentFleet · numerical_scan
              </div>
              <h3 className="mt-0.5 font-display text-sm font-semibold text-white">
                4-Agent Autonomous Coordinator &amp; Pareto Envelope
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {fabric.lastAgentPlan && (
                <button
                  type="button"
                  onClick={onApplyAgentEnvelope}
                  className="rounded-md border border-[#FF5516]/40 bg-[#FF5516]/10 px-2.5 py-1 text-[11px] font-medium text-[#FF8855] hover:bg-[#FF5516]/20"
                >
                  Apply Proposed Envelope
                </button>
              )}
              <button
                type="button"
                onClick={handleDownloadAgentPlan}
                className="flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#111319] px-2.5 py-1 text-[11px] text-[#D4D4DC] hover:text-white"
              >
                <Download className="h-3 w-3" />
                <span>agent_plan.json</span>
              </button>
            </div>
          </div>

          {fabric.lastAgentPlan ? (
            <div className="mt-3 space-y-3">
              <div className="divide-y divide-white/[0.06]">
                {fabric.lastAgentPlan.agents.map((ag) => (
                  <div key={ag.name} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold text-white">{ag.name}</div>
                      <div className="text-[11px] text-[#8E8E98]">{ag.role}</div>
                    </div>
                    <div className="text-right font-mono text-xs tabular-nums">
                      <div
                        className={
                          ag.verdict === 'alert'
                            ? 'text-amber-400'
                            : ag.verdict === 'adjust'
                            ? 'text-cyan-300'
                            : 'text-emerald-400'
                        }
                      >
                        {ag.metricValue}
                      </div>
                      <div className="text-[10.5px] text-[#6E7382]">{ag.metricLabel}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-lg border border-white/[0.07] bg-[#111319] p-3 font-mono text-[11px] tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[#9499A8]">
                  <span>
                    Proposed: eps={fabric.lastAgentPlan.proposedEnvelope.epsQ15} · alpha=
                    {fabric.lastAgentPlan.proposedEnvelope.clampAlphaQ15} · drift_cap=
                    {fabric.lastAgentPlan.proposedEnvelope.subEpsDriftCapQ15}
                  </span>
                  <span
                    className={
                      fabric.lastAgentPlan.paretoFloorSatisfied ? 'text-emerald-400' : 'text-amber-400'
                    }
                  >
                    {fabric.lastAgentPlan.paretoFloorSatisfied ? 'Pareto Floor OK' : 'Floor Guard Active'}
                  </span>
                </div>
                <div className="mt-1.5 text-[10.5px] text-[#6E7382]">
                  Subspaces: {activeSpec.subspaceLabels.join(' · ')}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-6 text-center font-mono text-xs text-[#8E8E98]">
              Click <span className="text-white">Run Flywheel Round</span> to execute the 4-Agent local coordinator.
            </div>
          )}
        </section>

        {/* Right 6 cols: Robustness Stress League & 4-Tier Cascade */}
        <section className="rounded-xl border border-white/[0.08] bg-[#161820] p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
            <div>
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-cyan-400">
                RobustnessStressLeague · Atomic Promotion Gate
              </div>
              <h3 className="mt-0.5 font-display text-sm font-semibold text-white">
                4-Specialist Stress League &amp; 4-Tier Proof-Guided Cascade
              </h3>
            </div>
            <button
              type="button"
              onClick={handleDownloadWeightBundle}
              className="flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#111319] px-2.5 py-1 text-[11px] text-[#D4D4DC] hover:text-white"
            >
              <Download className="h-3 w-3" />
              <span>q15_i16_le_v1.bin</span>
            </button>
          </div>

          {fabric.lastLeagueReport && fabric.lastCascadeReport ? (
            <div className="mt-3 space-y-3">
              <div className="flex items-start gap-2 rounded-lg border border-white/[0.07] bg-[#111319] p-3 text-xs">
                {fabric.lastLeagueReport.promoted ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                )}
                <div className="min-w-0">
                  <div className="font-mono text-[11px] text-white">
                    {fabric.lastLeagueReport.decisionReason}
                  </div>
                </div>
              </div>

              <div className="divide-y divide-white/[0.06]">
                {fabric.lastLeagueReport.specialists.map((sp) => (
                  <div key={sp.name} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs text-white">{sp.name}</div>
                      <div className="text-[11px] text-[#8E8E98]">{sp.stressKind}</div>
                    </div>
                    <div className="text-right font-mono text-xs tabular-nums">
                      <span className={sp.caughtByGuard ? 'text-emerald-400' : 'text-amber-400'}>
                        {sp.caughtByGuard ? 'GUARDED' : 'MONITOR'}
                      </span>
                      <div className="text-[10.5px] text-[#6E7382]">
                        peak Δ={sp.worstResidualQ15} Q15
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-white/[0.08] pt-3 font-mono text-[11px] tabular-nums sm:grid-cols-4">
                <div>
                  <div className="text-[#6E7382]">Tier 1 Lean Pruned</div>
                  <div className="text-emerald-400">{fabric.lastCascadeReport.tier1PrunedByLean} theorems</div>
                </div>
                <div>
                  <div className="text-[#6E7382]">Tier 2 IBP Boxes</div>
                  <div className="text-cyan-300">{fabric.lastCascadeReport.tier2CertifiedByIbp}/8 sound</div>
                </div>
                <div>
                  <div className="text-[#6E7382]">Gram Det / Λ²</div>
                  <div className={fabric.lastCascadeReport.gramReport.cauchySchwarzValid ? 'text-emerald-400' : 'text-rose-400'}>
                    {fabric.lastCascadeReport.gramReport.gramDet.toFixed(4)}
                  </div>
                </div>
                <div>
                  <div className="text-[#6E7382]">Benford χ²</div>
                  <div className={fabric.lastCascadeReport.benfordStatus === 'natural' ? 'text-emerald-400' : 'text-amber-400'}>
                    {fabric.lastCascadeReport.benfordChiSq} ({fabric.lastCascadeReport.benfordStatus})
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-6 text-center font-mono text-xs text-[#8E8E98]">
              Run a flywheel round to inspect OOD stress specialists, Hall-of-Fame regression checks, and 4-Tier Cascade telemetry.
            </div>
          )}
        </section>
      </div>

      {/* Bottom Row: SealedWindowHeader Chain + 1-Click Time-Travel Replay + Chaos Self-Tests */}
      <section className="rounded-xl border border-white/[0.08] bg-[#161820] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
          <div>
            <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wider text-cyan-400">
              <Layers className="h-3.5 w-3.5" />
              <span>/api/jepa-shard (i32_v1) · SHA-256 SealedWindowHeader Chain</span>
            </div>
            <div className="mt-0.5 text-xs text-[#9499A8]">{fabric.lastShardSyncMessage}</div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onVerifyReceiptReplay}
              className="flex items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>1-Click Time-Travel Replay</span>
            </button>
            {fabric.lastReplayVerified && (
              <span
                className={`font-mono text-xs ${
                  fabric.lastReplayVerified.valid ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {fabric.lastReplayVerified.valid
                  ? `Verified ${fabric.lastReplayVerified.checkedCount} sealed windows`
                  : `Chain broken at nonce #${fabric.lastReplayVerified.brokenAtNonce}`}
              </span>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="font-mono text-[11px] text-[#8E8E98]">
              Latest Sealed Receipts ({fabric.receiptChain.length} recorded)
            </div>
            {latestReceipt ? (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[#6E7382]">
                      <th className="py-1.5 pr-3">Nonce</th>
                      <th className="py-1.5 pr-3">Source</th>
                      <th className="py-1.5 pr-3">Div / Resync</th>
                      <th className="py-1.5 pr-3">Digest Hex</th>
                      <th className="py-1.5 text-right">Sealed SHA-256</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {[...fabric.receiptChain].reverse().slice(0, 6).map((r) => (
                      <tr key={`${r.windowNonce}_${r.sealedWindowHash.slice(0, 8)}`}>
                        <td className="py-2 pr-3 text-white">#{r.windowNonce}</td>
                        <td className="py-2 pr-3 text-cyan-300">
                          {r.source === 'express_shard_api' ? 'HTTP i32_v1' : 'Local Q15'}
                        </td>
                        <td className="py-2 pr-3 text-[#D4D4DC]">
                          {r.totalDivergences} / {r.totalResyncs}
                        </td>
                        <td className="py-2 pr-3 text-[#9499A8]">{r.digestHex.slice(0, 12)}…</td>
                        <td className="py-2 text-right text-emerald-400">
                          {r.sealedWindowHash.slice(0, 14)}…
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mt-2 font-mono text-xs text-[#6E7382]">
                No sealed windows yet. Run a flywheel round or dispatch `/api/jepa-shard`.
              </div>
            )}
          </div>

          <div className="lg:col-span-5">
            <div className="font-mono text-[11px] text-[#8E8E98]">
              Fail-Closed Negative Chaos Self-Checks ({fabric.chaosChecks.filter((c) => c.passed).length}/
              {fabric.chaosChecks.length} pass)
            </div>
            <div className="mt-2 divide-y divide-white/[0.06]">
              {fabric.chaosChecks.map((chk) => (
                <div key={chk.id} className="flex items-start justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-mono text-[11px] text-white">
                      {chk.passed ? (
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                      )}
                      <span>{chk.label}</span>
                    </div>
                    <div className="mt-0.5 truncate text-[10.5px] text-[#8E8E98]" title={chk.detail}>
                      {chk.detail}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-[11px] ${
                      chk.passed ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {chk.passed ? 'PASS' : 'FAIL'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
