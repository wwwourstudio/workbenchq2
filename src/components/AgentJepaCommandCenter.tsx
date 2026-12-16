import React, { useEffect, useRef, useState } from 'react';
import {
  Atom,
  Bot,
  CheckCircle2,
  Cpu,
  Download,
  FileUp,
  FlaskConical,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sigma,
  Sparkles,
  Upload,
  Waves,
  Wrench,
} from 'lucide-react';
import { GateEnvelope, WikiDomainId } from '../types/workbench';
import {
  AgentJepaFabricState,
  encodeQ15WeightBundle,
  packFabricWeights345,
  UNIVERSAL_DOMAIN_SPECS,
  UniversalDomainId,
} from '../engine/agentJepaFabric';
import {
  liveSseClient,
  useLiveSseClient,
  type LiveServerAgentMission,
} from '../engine/liveSseClient';
import {
  Button,
  Disclosure,
  EmptyState,
  InlineNotice,
  Panel,
  PanelHeader,
  HistoryBars,
  Stat,
  StatRow,
  StatusPill,
} from './neural/NeuralUi';

export interface FlywheelRoundPoint {
  round: number;
  ood: number;
  hof: number;
  promoted: boolean;
}

interface AgentJepaCommandCenterProps {
  fabric: AgentJepaFabricState;
  envelope: GateEnvelope;
  flywheelHistory?: FlywheelRoundPoint[];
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
  'openai_math_lean',
  'custom_import',
];

const SAMPLE_TRAJECTORY_CSV =
  '0.12, -0.08, 0.34, 0.05, -0.21, 0.19, 0.04, -0.15\n0.15, -0.05, 0.31, 0.09, -0.18, 0.22, 0.07, -0.11\n0.18, -0.02, 0.28, 0.12, -0.14, 0.25, 0.11, -0.08';

/** Plain-language names for the domain adapters; the technical tag stays visible as a sub-label. */
const DOMAIN_UI: Record<UniversalDomainId, { name: string; icon: React.ReactNode }> = {
  quantum_control: { name: 'Quantum control', icon: <Atom className="h-4 w-4" /> },
  dynamical_physics: { name: 'Dynamical systems', icon: <Waves className="h-4 w-4" /> },
  robotics_control: { name: 'Robotics', icon: <Bot className="h-4 w-4" /> },
  materials_lattice: { name: 'Materials', icon: <FlaskConical className="h-4 w-4" /> },
  openai_math_lean: { name: 'Lean math proofs', icon: <Sigma className="h-4 w-4" /> },
  custom_import: { name: 'Your own data', icon: <FileUp className="h-4 w-4" /> },
};

const WIKI_DOMAIN_MAP: Record<UniversalDomainId, WikiDomainId> = {
  quantum_control: 'quantum_control',
  dynamical_physics: 'dynamical_physics',
  robotics_control: 'robotics_control',
  materials_lattice: 'materials_lattice',
  openai_math_lean: 'q15_core',
  custom_import: 'q15_core',
};

const AUTO_TRAIN_ROUNDS = 20;
const AUTO_TRAIN_INTERVAL_MS = 900;

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const AgentJepaCommandCenter: React.FC<AgentJepaCommandCenterProps> = ({
  fabric,
  envelope,
  flywheelHistory,
  onRunFlywheelRound,
  onSelectDomain,
  onImportCustomTrajectory,
  onDispatchShardApi,
  onVerifyReceiptReplay,
  onResetGenesis,
  onApplyAgentEnvelope,
}) => {
  const sse = useLiveSseClient();
  const [shardBusy, setShardBusy] = useState(false);
  const [shardError, setShardError] = useState<string | null>(null);
  const [customDraft, setCustomDraft] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importOk, setImportOk] = useState(false);
  const [autoRemaining, setAutoRemaining] = useState(0);
  const [envelopeApplied, setEnvelopeApplied] = useState<number | null>(null);
  const [diagnoseBusy, setDiagnoseBusy] = useState(false);
  const [repairMission, setRepairMission] = useState<LiveServerAgentMission | null>(null);
  const [diagnoseError, setDiagnoseError] = useState<string | null>(null);

  const history = flywheelHistory ?? [];
  const activeSpec = UNIVERSAL_DOMAIN_SPECS[fabric.domainId];
  const league = fabric.lastLeagueReport;
  const cascade = fabric.lastCascadeReport;
  const plan = fabric.lastAgentPlan;
  const latestReceipt = fabric.receiptChain[fabric.receiptChain.length - 1] ?? null;
  const failedChecks = fabric.chaosChecks.filter((c) => !c.passed);
  const chaosPassed = fabric.chaosChecks.length - failedChecks.length;
  const hasIntegrityFault =
    failedChecks.length > 0 || fabric.lastReplayVerified?.valid === false;
  const autoTraining = autoRemaining > 0;

  // Auto-train: one round per tick until the budget runs out or the user stops it.
  const runRef = useRef(onRunFlywheelRound);
  runRef.current = onRunFlywheelRound;
  useEffect(() => {
    if (!autoTraining) return;
    const t = window.setTimeout(() => {
      runRef.current(1);
      setAutoRemaining((n) => Math.max(0, n - 1));
    }, AUTO_TRAIN_INTERVAL_MS);
    return () => window.clearTimeout(t);
  }, [autoTraining, autoRemaining]);

  const handleDispatch = async () => {
    setShardBusy(true);
    setShardError(null);
    try {
      await onDispatchShardApi();
    } catch (err) {
      setShardError(err instanceof Error ? err.message : 'Shard dispatch failed');
    } finally {
      setShardBusy(false);
    }
  };

  const handleDiagnoseAndDispatch = async () => {
    if (diagnoseBusy) return;
    setDiagnoseBusy(true);
    setDiagnoseError(null);
    try {
      const reasons: string[] = [];
      if (fabric.lastReplayVerified?.valid === false) {
        reasons.push(`receipt chain mismatch at nonce #${fabric.lastReplayVerified.brokenAtNonce}`);
      }
      for (const chk of failedChecks) {
        reasons.push(`${chk.label}: ${chk.detail}`);
      }
      const mission = await liveSseClient.createServerAgentMission({
        title: `Repair ${DOMAIN_UI[fabric.domainId].name} Gen-${fabric.generation}`,
        domain: WIKI_DOMAIN_MAP[fabric.domainId],
        theoremName: `jepa_flywheel_gen_${fabric.generation}`,
        prompt: `Diagnose and repair JEPA flywheel integrity check (${reasons.join('; ') || 'self-check failure'}) under epsQ15=${envelope.epsQ15}, maxDeltaQ15=${envelope.maxDeltaQ15}.`,
        autoRun: true,
      });
      if (!mission) {
        setDiagnoseError('Could not dispatch repair mission to /api/agents/missions.');
      } else {
        setRepairMission(mission);
      }
    } finally {
      setDiagnoseBusy(false);
    }
  };

  const handleImport = () => {
    setImportError(null);
    setImportOk(false);
    try {
      if (!customDraft.trim()) {
        throw new Error('Paste CSV/JSON rows or load sample CSV first.');
      }
      onImportCustomTrajectory(customDraft);
      setImportOk(true);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to parse trajectory');
    }
  };

  const handleDownloadWeightBundle = () => {
    const weights = packFabricWeights345(fabric);
    const { bytes } = encodeQ15WeightBundle(weights);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    downloadBlob(
      new Blob([copy.buffer], { type: 'application/octet-stream' }),
      `q15_i16_le_v1_gen${fabric.generation}.bin`,
    );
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
    downloadBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
      `agent_plan_round_${fabric.round}.json`,
    );
  };

  const handleReset = () => {
    setAutoRemaining(0);
    setEnvelopeApplied(null);
    setRepairMission(null);
    onResetGenesis();
  };

  const promotedStreak = (() => {
    let n = 0;
    for (let i = history.length - 1; i >= 0 && history[i].promoted; i--) n++;
    return n;
  })();

  const minHistoryOod = history.length > 0 ? Math.max(0, Math.min(...history.map((h) => h.ood)) - 5) : 0;

  return (
    <div className="space-y-5">
      {/* ---------------------------------------------------------- */}
      {/* Steps 1 + 2: choose a domain, then train                     */}
      {/* ---------------------------------------------------------- */}
      <Panel>
        <PanelHeader
          step={1}
          title="Choose what the agent learns"
          description="Each domain feeds a different stream of trajectories into the same local Q15 world model."
        />

        <div role="radiogroup" aria-label="Training domain" className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {DOMAIN_ORDER.map((id) => {
            const spec = UNIVERSAL_DOMAIN_SPECS[id];
            const ui = DOMAIN_UI[id];
            const active = fabric.domainId === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={autoTraining}
                onClick={() => onSelectDomain(id)}
                className={`group flex items-start gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff4d00]/70 disabled:cursor-not-allowed disabled:opacity-60 ${
                  active
                    ? 'border-[#ff4d00]/50 bg-[#ff4d00]/[0.08]'
                    : 'border-white/[0.07] bg-[#111319] hover:border-[#ff4d00]/50'
                }`}
              >
                <span className={`mt-0.5 ${active ? 'text-[#ff6e30]' : 'text-[#8E94A4] group-hover:text-[#ff4d00]'}`}>{ui.icon}</span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="text-[13px] font-medium text-white">{ui.name}</span>
                    <span className="font-mono text-[10px] text-[#6E7382]">{spec.shortTag}</span>
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-snug text-[#8E94A4]">
                    {spec.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {fabric.domainId === 'custom_import' && (
          <div className="mt-4 rounded-lg border border-white/[0.08] bg-[#111319] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[13px] font-medium text-white">Paste your trajectory</div>
                <div className="text-[11.5px] text-[#8E94A4]">
                  One row per time step, comma-separated numbers (CSV) or a JSON array. Values are clamped into Q15.
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  onClick={() => {
                    setCustomDraft(SAMPLE_TRAJECTORY_CSV);
                    setImportError(null);
                    setImportOk(false);
                  }}
                >
                  Load sample CSV
                </Button>
                <Button variant="primary" size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={handleImport}>
                  Load data
                </Button>
              </div>
            </div>
            <textarea
              value={customDraft}
              onChange={(e) => {
                setCustomDraft(e.target.value);
                setImportOk(false);
              }}
              placeholder="Paste CSV rows (e.g. 0.12, -0.08, 0.34, ...) or a JSON matrix..."
              rows={3}
              aria-label="Custom CSV or JSON trajectory rows"
              className="mt-2.5 w-full rounded-md border border-white/[0.08] bg-[#0C0E13] p-2.5 font-mono text-[11px] text-[#D4D4DC] placeholder-[#5B6070] focus:border-[#ff4d00] focus:outline-none"
            />
            {importError && (
              <div className="mt-2">
                <InlineNotice tone="danger" icon={<ShieldAlert className="h-3.5 w-3.5" />}>
                  Couldn't read that data: {importError}
                </InlineNotice>
              </div>
            )}
            {importOk && !importError && (
              <div className="mt-2 text-[11.5px] text-emerald-400">Loaded. Run a round to train on it.</div>
            )}
          </div>
        )}

        <div className="mt-5 border-t border-white/[0.07] pt-5">
          <PanelHeader
            step={2}
            title="Train"
            description="A round trains a challenger, stress-tests it against held-out and Hall-of-Fame cases, and only promotes it if it beats the current model."
          />
          <div className="mt-4 flex flex-wrap items-center gap-2 sm:pl-9">
            <Button
              variant="primary"
              size="lg"
              icon={<Play className="h-4 w-4" />}
              onClick={() => onRunFlywheelRound(1)}
              disabled={autoTraining}
            >
              Run a round
            </Button>
            <Button size="lg" onClick={() => onRunFlywheelRound(5)} disabled={autoTraining}>
              Run 5 rounds
            </Button>
            <Button
              size="lg"
              icon={autoTraining ? <Pause className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
              onClick={() => setAutoRemaining(autoTraining ? 0 : AUTO_TRAIN_ROUNDS)}
              aria-pressed={autoTraining}
            >
              {autoTraining
                ? `Stop auto-train · ${AUTO_TRAIN_ROUNDS - autoRemaining}/${AUTO_TRAIN_ROUNDS}`
                : `Auto-train ${AUTO_TRAIN_ROUNDS} rounds`}
            </Button>
            <div className="ml-auto flex items-center gap-3 font-mono text-[11.5px] tabular-nums text-[#8E94A4]">
              <span>
                Gen <span className="text-white">{fabric.generation}</span> · Round{' '}
                <span className="text-white">{fabric.round}</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                icon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={handleReset}
                title="Reset the flywheel to genesis weights"
              >
                Reset
              </Button>
            </div>
          </div>
          {autoTraining && (
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/[0.06] sm:ml-9" aria-hidden="true">
              <div
                className="h-full bg-[#ff4d00] transition-[width] duration-500"
                style={{ width: `${((AUTO_TRAIN_ROUNDS - autoRemaining) / AUTO_TRAIN_ROUNDS) * 100}%` }}
              />
            </div>
          )}
        </div>
      </Panel>

      {/* ---------------------------------------------------------- */}
      {/* Step 3: review the latest round                              */}
      {/* ---------------------------------------------------------- */}
      <Panel>
        <PanelHeader
          step={3}
          title="Review the result"
          description={league ? `Round ${league.round} on ${DOMAIN_UI[fabric.domainId].name.toLowerCase()}.` : 'Results appear here after your first round.'}
          actions={
            league ? (
              <>
                <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={handleDownloadAgentPlan} title="agent_plan.json">
                  Plan
                </Button>
                <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={handleDownloadWeightBundle} title="q15_i16_le_v1.bin">
                  Weights
                </Button>
              </>
            ) : undefined
          }
        />

        {!league || !cascade ? (
          <div className="mt-4">
            <EmptyState
              icon={<Cpu className="h-6 w-6" />}
              title="No rounds yet"
              body={`The agent is at generation ${fabric.generation}. Run a round to train it on ${DOMAIN_UI[fabric.domainId].name.toLowerCase()} and see whether it earns a promotion.`}
              action={
                <Button variant="primary" icon={<Play className="h-3.5 w-3.5" />} onClick={() => onRunFlywheelRound(1)}>
                  Run first round
                </Button>
              }
            />
          </div>
        ) : (
          <div className="mt-4 space-y-5">
            {/* Decision */}
            <div className="flex flex-wrap items-start gap-3 rounded-lg border border-white/[0.08] bg-[#111319] p-3.5">
              {league.promoted ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
              ) : (
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-white">
                    {league.promoted ? 'Challenger promoted' : 'Challenger held back'}
                  </span>
                  {promotedStreak >= 2 && (
                    <StatusPill tone="positive">{promotedStreak} promotions in a row</StatusPill>
                  )}
                </div>
                <p className="mt-0.5 break-words font-mono text-[11.5px] text-[#9499A8]">{league.decisionReason}</p>
              </div>
            </div>

            {/* Key numbers + trend */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <StatRow>
                  <Stat
                    label="Held-out pass rate"
                    value={`${league.oodPassRatePct}%`}
                    hint="out-of-distribution cases"
                    tone={league.oodPassRatePct >= 90 ? 'positive' : 'warning'}
                  />
                  <Stat
                    label="Hall-of-Fame pass"
                    value={`${league.hallOfFamePassRatePct}%`}
                    hint="past hard cases"
                    tone={league.hallOfFamePassRatePct >= 90 ? 'positive' : 'warning'}
                  />
                  <Stat
                    label="Promotions"
                    value={`${fabric.promotionsCount}`}
                    hint={`${fabric.rollbacksCount} rolled back`}
                  />
                  <Stat
                    label="Weights"
                    value={`${fabric.bundleSha256.slice(0, 8)}…`}
                    hint="345 i16 · SHA-256"
                  />
                </StatRow>
              </div>
              <div className="lg:col-span-4">
                <div className="flex items-baseline justify-between text-[11.5px] text-[#8E94A4]">
                  <span>Held-out pass rate, persisted runs</span>
                  <span className="font-mono">{history.length}</span>
                </div>
                <div className="mt-2">
                  <HistoryBars
                    values={history.map((h) => h.ood)}
                    wins={history.map((h) => h.promoted)}
                    min={minHistoryOod}
                    label="Held-out pass rate per run; solid bars were promoted"
                  />
                </div>
                <div className="mt-1 flex items-center gap-3 text-[10.5px] text-[#6E7382]">
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[#ff4d00]" />promoted</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-white/[0.18]" />held back</span>
                </div>
              </div>
            </div>

            {/* Agent proposal: the main next action after a round */}
            {plan && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#ff4d00]/30 bg-[#ff4d00]/[0.07] p-3.5">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-white">The agents propose a new gate envelope</div>
                  <div className="mt-0.5 font-mono text-[11.5px] tabular-nums text-[#9499A8]">
                    eps {envelope.epsQ15} → {plan.proposedEnvelope.epsQ15} · alpha {plan.proposedEnvelope.clampAlphaQ15} · drift cap{' '}
                    {plan.proposedEnvelope.subEpsDriftCapQ15}
                    <span className={`ml-2 ${plan.paretoFloorSatisfied ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {plan.paretoFloorSatisfied ? 'Pareto floor OK' : 'Floor guard active'}
                    </span>
                  </div>
                </div>
                <Button
                  variant="primary"
                  icon={envelopeApplied === plan.round ? <CheckCircle2 className="h-3.5 w-3.5" /> : undefined}
                  onClick={() => {
                    onApplyAgentEnvelope();
                    setEnvelopeApplied(plan.round);
                  }}
                >
                  {envelopeApplied === plan.round ? 'Applied' : 'Apply envelope'}
                </Button>
              </div>
            )}

            {/* Progressive disclosure: the full detail stays one click away */}
            <div>
              {plan && (
                <Disclosure title="Agent team" summary={`${plan.agents.length} agents · subspaces ${activeSpec.subspaceLabels.length}`}>
                  <div className="divide-y divide-white/[0.06]">
                    {plan.agents.map((ag) => (
                      <div key={ag.name} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-semibold text-white">{ag.name}</div>
                          <div className="text-[11.5px] text-[#8E8E98]">{ag.role}</div>
                        </div>
                        <div className="text-right font-mono text-xs tabular-nums">
                          <div
                            className={
                              ag.verdict === 'alert' ? 'text-amber-400' : ag.verdict === 'adjust' ? 'text-white' : 'text-emerald-400'
                            }
                          >
                            {ag.metricValue}
                          </div>
                          <div className="text-[10.5px] text-[#6E7382]">{ag.metricLabel}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 font-mono text-[11px] text-[#6E7382]">
                    Subspaces: {activeSpec.subspaceLabels.join(' · ')}
                  </div>
                </Disclosure>
              )}

              <Disclosure
                title="Stress league"
                summary={`${league.specialists.filter((s) => s.caughtByGuard).length}/${league.specialists.length} guarded · silence ${league.silenceFloorPct}% · ${league.stealthTripsCaught} stealth trips`}
              >
                <div className="divide-y divide-white/[0.06]">
                  {league.specialists.map((sp) => (
                    <div key={sp.name} className="flex items-center justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <div className="font-mono text-xs text-white">{sp.name}</div>
                        <div className="text-[11.5px] text-[#8E8E98]">{sp.stressKind}</div>
                      </div>
                      <div className="text-right font-mono text-xs tabular-nums">
                        <span className={sp.caughtByGuard ? 'text-emerald-400' : 'text-amber-400'}>
                          {sp.caughtByGuard ? 'Guarded' : 'Monitor'}
                        </span>
                        <div className="text-[10.5px] text-[#6E7382]">peak Δ={sp.worstResidualQ15} Q15</div>
                      </div>
                    </div>
                  ))}
                </div>
              </Disclosure>

              <Disclosure
                title="Proof cascade & math checks"
                summary={`Freivalds ${cascade.freivaldsResult.passed ? 'pass' : 'fail'} · Benford ${cascade.benfordStatus}`}
              >
                <StatRow>
                  <Stat label="Lean-pruned" value={cascade.tier1PrunedByLean} hint="tier 1 theorems" tone="positive" />
                  <Stat label="IBP-certified" value={`${cascade.tier2CertifiedByIbp}/8`} hint={`max width ${cascade.ibpMaxWidthQ15}`} />
                  <Stat
                    label="Gram det / Λ²"
                    value={cascade.gramReport.gramDet.toFixed(4)}
                    tone={cascade.gramReport.cauchySchwarzValid ? 'positive' : 'danger'}
                  />
                  <Stat
                    label="Benford χ²"
                    value={cascade.benfordChiSq}
                    hint={cascade.benfordStatus}
                    tone={cascade.benfordStatus === 'natural' ? 'positive' : 'warning'}
                  />
                  <Stat label="Semigroup k4 Δ" value={cascade.semigroupErrorK4Q15} hint="Q15" />
                  <Stat label="Semigroup k16 Δ" value={cascade.semigroupErrorK16Q15} hint="Q15" />
                  <Stat
                    label="Freivalds"
                    value={cascade.freivaldsResult.passed ? 'Pass' : 'Fail'}
                    hint="2^-64 error bound"
                    tone={cascade.freivaldsResult.passed ? 'positive' : 'danger'}
                  />
                  <Stat
                    label="Test-time adapt"
                    value={`${fabric.ttaStepsUsed}/3`}
                    hint={`${fabric.ttaResetsCount} resets · drift ${fabric.ttaSessionDriftQ15}/4096`}
                  />
                </StatRow>
              </Disclosure>
            </div>
          </div>
        )}
      </Panel>

      {/* ---------------------------------------------------------- */}
      {/* Integrity: receipts, replay, shard dispatch, self-checks      */}
      {/* ---------------------------------------------------------- */}
      <Panel>
        <PanelHeader
          icon={<ShieldCheck className="h-4 w-4" />}
          title="Integrity & sharing"
          description={fabric.lastShardSyncMessage}
          actions={
            <>
              <StatusPill tone={sse.cryptoReadiness.ed25519KeyId ? 'positive' : 'neutral'}>
                {sse.cryptoReadiness.ed25519KeyId ? `Ed25519 ${sse.cryptoReadiness.ed25519KeyId}` : 'Ed25519 local'}
              </StatusPill>
              <StatusPill tone={sse.cryptoReadiness.groth16Ready ? 'positive' : 'warning'}>
                {sse.cryptoReadiness.groth16Ready ? 'Groth16 ready' : 'Groth16 standby'}
              </StatusPill>
              <StatusPill tone={chaosPassed === fabric.chaosChecks.length ? 'positive' : 'danger'}>
                {chaosPassed}/{fabric.chaosChecks.length} self-checks
              </StatusPill>
              {hasIntegrityFault && (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Wrench className="h-3.5 w-3.5" />}
                  busy={diagnoseBusy}
                  onClick={() => void handleDiagnoseAndDispatch()}
                >
                  JEPA Diagnose & Repair
                </Button>
              )}
              <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={onVerifyReceiptReplay}>
                Replay & verify
              </Button>
              <Button size="sm" icon={<Send className="h-3.5 w-3.5" />} onClick={handleDispatch} busy={shardBusy}>
                {shardBusy ? 'Dispatching…' : 'Dispatch shard'}
              </Button>
            </>
          }
        />

        {(fabric.lastReplayVerified || shardError || repairMission || diagnoseError) && (
          <div className="mt-3 space-y-2">
            {fabric.lastReplayVerified && (
              <InlineNotice
                tone={fabric.lastReplayVerified.valid ? 'positive' : 'danger'}
                icon={fabric.lastReplayVerified.valid ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
              >
                {fabric.lastReplayVerified.valid
                  ? `Replayed and verified ${fabric.lastReplayVerified.checkedCount} sealed windows.`
                  : `Receipt chain broken at nonce #${fabric.lastReplayVerified.brokenAtNonce}.`}
              </InlineNotice>
            )}
            {repairMission && (
              <InlineNotice
                tone={repairMission.status === 'failed' ? 'danger' : 'positive'}
                icon={<Wrench className="h-3.5 w-3.5" />}
              >
                Agent Army Mission #{repairMission.id.slice(0, 8)} ({repairMission.status}): {repairMission.summary}
              </InlineNotice>
            )}
            {diagnoseError && (
              <InlineNotice tone="danger" icon={<ShieldAlert className="h-3.5 w-3.5" />}>
                {diagnoseError}
              </InlineNotice>
            )}
            {shardError && (
              <InlineNotice tone="danger" icon={<ShieldAlert className="h-3.5 w-3.5" />}>
                Shard dispatch failed: {shardError}. Your local receipts are unaffected; try again.
              </InlineNotice>
            )}
          </div>
        )}

        <div className="mt-3">
          <Disclosure
            title="Sealed receipts"
            summary={latestReceipt ? `${fabric.receiptChain.length} recorded · head #${latestReceipt.windowNonce}` : 'none yet'}
          >
            {latestReceipt ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[#6E7382]">
                      <th className="py-1.5 pr-3 font-medium">Nonce</th>
                      <th className="py-1.5 pr-3 font-medium">Source</th>
                      <th className="py-1.5 pr-3 font-medium">Div / Resync</th>
                      <th className="py-1.5 pr-3 font-medium">Digest</th>
                      <th className="py-1.5 text-right font-medium">Sealed SHA-256</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {[...fabric.receiptChain]
                      .reverse()
                      .slice(0, 6)
                      .map((r) => (
                        <tr key={`${r.windowNonce}_${r.sealedWindowHash.slice(0, 8)}`}>
                          <td className="py-2 pr-3 text-white">#{r.windowNonce}</td>
                          <td className="py-2 pr-3 text-[#D4D4DC]">{r.source === 'express_shard_api' ? 'HTTP i32_v1' : 'Local Q15'}</td>
                          <td className="py-2 pr-3 text-[#D4D4DC]">
                            {r.totalDivergences} / {r.totalResyncs}
                          </td>
                          <td className="py-2 pr-3 text-[#9499A8]">{r.digestHex.slice(0, 12)}…</td>
                          <td className="py-2 text-right text-emerald-400">{r.sealedWindowHash.slice(0, 14)}…</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState compact title="No sealed windows yet" body="Run a round or dispatch a shard to seal the first window." />
            )}
          </Disclosure>

          <Disclosure title="Fail-closed self-checks" summary={`${chaosPassed}/${fabric.chaosChecks.length} pass`}>
            <div className="divide-y divide-white/[0.06]">
              {fabric.chaosChecks.map((chk) => (
                <div key={chk.id} className="flex items-start justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[12.5px] text-white">
                      {chk.passed ? (
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                      )}
                      <span>{chk.label}</span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10.5px] text-[#8E8E98]" title={chk.detail}>
                      {chk.detail}
                    </div>
                  </div>
                  <span className={`shrink-0 font-mono text-[11px] ${chk.passed ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {chk.passed ? 'Pass' : 'Fail'}
                  </span>
                </div>
              ))}
            </div>
          </Disclosure>
        </div>
      </Panel>
    </div>
  );
};
