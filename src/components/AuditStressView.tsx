import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  HelpCircle,
  Lock,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  CliRunSpec,
  DispatchJournalEntry,
  FederatedNodeState,
  FreivaldsResult,
  GateEnvelope,
  LeanTheoremCategory,
  MonteCarloAuditResult,
  SealedWindowHeader,
  TileFrame4D,
} from '../types/workbench';
import {
  ENVELOPE_PRESETS,
  LEAN_THEOREMS,
  evaluateLeanVerificationSuite,
  generateProductionArtifacts,
  leanCiProof,
} from '../engine/leanSpecs';
import {
  computeLocalKummerWitnesses,
  gramDetAndWedge,
  ivlExpQ15,
  tailSeriesRemainder,
  verifyConnectedChain,
  verifyErEprMeshIntegrity,
  verifyJournalChain,
  verifyWasmCoreParity,
} from '../engine/formalMath';
import { runFreivaldsBenchmark } from '../engine/zeptoGpu';
import {
  DEEPMIND_ECOSYSTEM_REPOS,
  DeepMindDomainCategory,
  runDeepMindFqcAudit,
} from '../engine/deepmindAudit';
import { FormalProofGraphAuditor } from './FormalProofGraphAuditor';
import { SweepsCliPanel } from './SweepsCliPanel';
import {
  StudioPanelExpandButton,
  StudioQirTelemetryModal,
} from './StudioQirTelemetryModal';
import {
  liveSseClient,
  useLiveSseClient,
  type LeanCompileRepairResponse,
  type ServerNonVacuityCertificate,
  type WikiResearchResponse,
} from '../engine/liveSseClient';
import { SleekAccordion } from './neural/NeuralUi';
import { QuantumHeroHeader } from './QuantumHeroHeader';

const AUDIT_GUIDE_STORAGE_KEY = 'wb_audit_guide_dismissed_v1';


/** Text for a window's Groth16 receipt; only `verified` means a proof checked. */
function snarkStatusLabel(w: SealedWindowHeader): string {
  switch (w.snarkStatus) {
    case 'verified':
      return `Verified · ${w.snarkLanes ?? 0} lanes · ${w.proofLatencyMs} ms`;
    case 'proving':
      return 'Proving…';
    case 'rejected':
      return w.snarkNote ? `Rejected · ${w.snarkNote}` : w.tampered ? 'Rejected · hash mismatch' : 'Rejected';
    case 'skipped':
      return 'Not sampled';
    default:
      return 'No prover';
  }
}

export type AuditSubTab = 'proofs' | 'stress' | 'sweeps';
type ProofSubMode = 'theorems' | 'graph';
type StressSubMode = 'monte_carlo' | 'kernels' | 'deepmind';
type LeanInspectorTab = 'proof_axioms' | 'bounds_sandbox' | 'lean_artifact';

interface AuditStressViewProps {
  envelope: GateEnvelope;
  onUpdateEnvelope?: (patch: Partial<GateEnvelope>) => void;
  onApplyPreset?: (key: 'tight' | 'balanced' | 'throughput') => void;
  tiles?: TileFrame4D[];
  dispatchJournal?: DispatchJournalEntry[];
  onRecordJournalEvent?: (
    kind: DispatchJournalEntry['kind'],
    summary: string,
    digest: string,
  ) => string;
  sealedWindows: SealedWindowHeader[];
  federatedNodes: FederatedNodeState[];
  onInjectTamper: () => void;
  onInjectByzantine: () => void;
  onRecoverChain: () => void;
  weightsQ15: number[];
  distillationGen: number;
  stressResult: MonteCarloAuditResult | null;
  stressRunning: boolean;
  stressProgress: number;
  onRunStressTest: () => Promise<void>;
  onAutoDistill: () => Promise<void>;
  hasFailureSamples: boolean;
  qasmSource?: string;
  numQubits?: number;
  gateCount?: number;
  depth?: number;
  onApplySweepEnvelope?: (epsQ15: number, maxDeltaQ15: number, maxResyncTicks: number) => void;
  onChangeTileCount?: (count: number) => void;
  onExecuteBatchTicks?: (spec: CliRunSpec) => Promise<void>;
  onLoadTraceTiles?: (loaded: TileFrame4D[], sourceLabel: string) => void;
  onResetTrace?: () => void;
  requestedSubTab?: { tab: AuditSubTab; seq: number } | null;
  onOpenCompiler?: () => void;
  lastNonVacuityCertificate?: ServerNonVacuityCertificate | null;
}

const CATEGORY_LABELS: Record<'all' | LeanTheoremCategory, string> = {
  all: 'All Theorems',
  q15_bounds: 'Q15 Bounds',
  closed_loop: 'Closed-Loop',
  analysis: 'Interval & Analysis',
};

export const AuditStressView: React.FC<AuditStressViewProps> = ({
  envelope,
  onUpdateEnvelope,
  onApplyPreset,
  tiles = [],
  dispatchJournal = [],
  onRecordJournalEvent,
  sealedWindows,
  federatedNodes,
  onInjectTamper,
  onInjectByzantine,
  onRecoverChain,
  weightsQ15,
  distillationGen,
  stressResult,
  stressRunning,
  stressProgress,
  onRunStressTest,
  onAutoDistill,
  hasFailureSamples,
  qasmSource = '',
  numQubits = 6,
  gateCount = 12,
  depth = 5,
  onApplySweepEnvelope,
  onChangeTileCount,
  onExecuteBatchTicks,
  onLoadTraceTiles,
  onResetTrace,
  requestedSubTab = null,
  onOpenCompiler,
  lastNonVacuityCertificate = null,
}) => {
  const sse = useLiveSseClient();
  const effectiveNonVacuityCert = lastNonVacuityCertificate ?? sse.latestNonVacuityCertificate;
  // Consolidated 3-stage verification tabs + clean sub-mode toggles
  const [activeSubTab, setActiveSubTab] = useState<AuditSubTab>(() =>
    requestedSubTab?.tab ?? (stressRunning ? 'stress' : 'proofs'),
  );
  const [proofMode, setProofMode] = useState<ProofSubMode>('theorems');
  const [stressMode, setStressMode] = useState<StressSubMode>('monte_carlo');
  const [qirModalTitle, setQirModalTitle] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(AUDIT_GUIDE_STORAGE_KEY) === 'open';
    } catch {
      return false;
    }
  });
  const toggleGuide = (next: boolean) => {
    setGuideOpen(next);
    try {
      window.localStorage.setItem(AUDIT_GUIDE_STORAGE_KEY, next ? 'open' : 'closed');
    } catch {
      // ignore storage quota errors
    }
  };
  const prevStressRunningRef = useRef(stressRunning);

  useEffect(() => {
    if (!requestedSubTab) return;
    setActiveSubTab(requestedSubTab.tab);
    if (requestedSubTab.tab === 'stress') {
      setStressMode('monte_carlo');
    } else if (requestedSubTab.tab === 'proofs') {
      setProofMode('theorems');
    }
  }, [requestedSubTab?.seq, requestedSubTab?.tab]);

  useEffect(() => {
    if (stressRunning && !prevStressRunningRef.current) {
      setActiveSubTab('stress');
      setStressMode('monte_carlo');
    }
    prevStressRunningRef.current = stressRunning;
  }, [stressRunning]);

  // Lean 4 Formal Bounds & #print axioms state
  const [selectedTheoremId, setSelectedTheoremId] = useState(LEAN_THEOREMS[0].id);
  const [theoremCategory, setTheoremCategory] = useState<'all' | LeanTheoremCategory>('all');
  const [inspectorTab, setInspectorTab] = useState<LeanInspectorTab>('proof_axioms');
  const [injectSorryFault, setInjectSorryFault] = useState(false);
  const [probeRawDelta, setProbeRawDelta] = useState<number | null>(null);
  const [probeInput, setProbeInput] = useState('');
  const [lastAuditRun, setLastAuditRun] = useState<{
    timestamp: string;
    passedCount: number;
    totalCount: number;
    sorryAxCount: number;
    digest: string;
  } | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<'theorem' | 'artifact' | null>(null);

  // JEPA Formal Verification & Repair state
  const [jepaDiagBusy, setJepaDiagBusy] = useState<'repair' | 'attack' | 'wiki' | 'mission' | null>(null);
  const [leanRepairResult, setLeanRepairResult] = useState<LeanCompileRepairResponse | null>(null);
  const [attackResult, setAttackResult] = useState<Record<string, unknown> | null>(null);
  const [wikiResult, setWikiResult] = useState<WikiResearchResponse | null>(null);
  const [jepaMissionNotice, setJepaMissionNotice] = useState<string | null>(null);

  // Wasm / Freivalds / Kernel / DeepMind state
  const [wasmParity, setWasmParity] = useState<{
    ready: boolean;
    magicHex: string;
    clampParity: boolean;
  } | null>(null);
  const [freivaldsResult, setFreivaldsResult] = useState<FreivaldsResult | null>(null);
  const [freivaldsBusy, setFreivaldsBusy] = useState(false);
  const [freivaldsTamper, setFreivaldsTamper] = useState(false);
  const [erEprFault, setErEprFault] = useState(false);
  const [journalTamperSeq, setJournalTamperSeq] = useState<number | null>(null);
  const [dmCategory, setDmCategory] = useState<DeepMindDomainCategory>('all');
  const [dmQuery, setDmQuery] = useState('');

  useEffect(() => {
    void verifyWasmCoreParity().then(setWasmParity);
    void runFreivaldsBenchmark(64, 64, false).then(setFreivaldsResult);
  }, []);

  const bsdIvl = useMemo(
    () => ivlExpQ15(-envelope.epsQ15 / 32768 - 0.04, -envelope.epsQ15 / 32768 + 0.04),
    [envelope.epsQ15],
  );

  // Live Lean 4 Formal Bounds + #print axioms evaluation wired to live store telemetry
  const leanSuite = useMemo(
    () =>
      evaluateLeanVerificationSuite({
        envelope,
        tiles,
        weightsQ15,
        sealedWindows,
        depth,
        gateCount,
        bsdInterval: bsdIvl,
        probeRawDelta,
        injectSorryTheoremId: injectSorryFault ? selectedTheoremId : null,
      }),
    [
      envelope,
      tiles,
      weightsQ15,
      sealedWindows,
      depth,
      gateCount,
      bsdIvl,
      probeRawDelta,
      injectSorryFault,
      selectedTheoremId,
    ],
  );

  const filteredEvaluations = useMemo(() => {
    if (theoremCategory === 'all') return leanSuite.evaluations;
    return leanSuite.evaluations.filter((ev) => ev.theorem.category === theoremCategory);
  }, [leanSuite.evaluations, theoremCategory]);

  const activeEvaluation = useMemo(
    () =>
      leanSuite.evaluations.find((ev) => ev.theorem.id === selectedTheoremId) ??
      leanSuite.evaluations[0],
    [leanSuite.evaluations, selectedTheoremId],
  );

  const generatedLeanArtifact = useMemo(
    () => generateProductionArtifacts(envelope, weightsQ15).leanSpec,
    [envelope, weightsQ15],
  );

  const anyFaultActive = sealedWindows.some((w) => !w.verificationValid);

  const displayedJournal = useMemo(() => {
    if (!journalTamperSeq) return dispatchJournal;
    return dispatchJournal.map((entry) =>
      entry.seq === journalTamperSeq
        ? {
            ...entry,
            summary: `${entry.summary} [TAMPERED]`,
            entryHash: `deadbeef${entry.entryHash.slice(8)}`,
          }
        : entry,
    );
  }, [dispatchJournal, journalTamperSeq]);

  const journalCheck = useMemo(() => verifyJournalChain(displayedJournal), [displayedJournal]);

  // Live kernel certificates wired to real weights, envelope, and sealed windows
  const gramReport = useMemo(() => {
    const u = weightsQ15.slice(0, 4).map((w) => w / 32768);
    const v = weightsQ15.slice(4, 8).map((w) => w / 32768);
    const safeU = u.length === 4 ? u : [0.85, 0.42, 0.19, 0.24];
    const safeV = v.length === 4 ? v : [0.21, 0.78, -0.34, 0.49];
    return gramDetAndWedge(safeU, safeV);
  }, [weightsQ15]);

  const tailReport = useMemo(
    () =>
      tailSeriesRemainder(
        Math.min(0.85, Math.max(0.15, envelope.epsQ15 / 1024 + 0.28)),
        Math.max(8, Math.min(64, Math.round(envelope.maxResyncTicks / 2))),
      ),
    [envelope.epsQ15, envelope.maxResyncTicks],
  );

  const kummerWitnesses = useMemo(
    () => computeLocalKummerWitnesses(envelope.envelopeHash),
    [envelope.envelopeHash],
  );

  const rhChain = useMemo(() => {
    const valid = sealedWindows.filter((w) => w.verificationValid);
    if (valid.length === 0) {
      return null;
    }
    return verifyConnectedChain(valid.map((w) => [w.tickStart, w.tickEnd + 1]));
  }, [sealedWindows]);

  const erEprAudit = useMemo(
    () => verifyErEprMeshIntegrity(tiles, envelope, erEprFault),
    [tiles, envelope, erEprFault],
  );

  const deepmindAudit = useMemo(
    () =>
      runDeepMindFqcAudit({
        envelope,
        theorems: LEAN_THEOREMS,
        qasmSource,
        numQubits,
        gateCount,
        depth,
      }),
    [envelope, qasmSource, numQubits, gateCount, depth],
  );

  const filteredDeepmindRepos = useMemo(() => {
    const q = dmQuery.trim().toLowerCase();
    return DEEPMIND_ECOSYSTEM_REPOS.filter((r) => {
      if (dmCategory !== 'all' && r.category !== dmCategory) return false;
      if (!q) return true;
      return (
        r.repo.toLowerCase().includes(q) ||
        r.primaryStack.toLowerCase().includes(q) ||
        r.workbenchMapping.toLowerCase().includes(q) ||
        r.auditFinding.toLowerCase().includes(q)
      );
    });
  }, [dmCategory, dmQuery]);

  // Wired Lean 4 Actions
  const handleRunLeanAudit = () => {
    const ts = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setLastAuditRun({
      timestamp: ts,
      passedCount: leanSuite.passedCount,
      totalCount: leanSuite.totalCount,
      sorryAxCount: leanSuite.sorryAxCount,
      digest: leanSuite.auditDigestHex,
    });
    onRecordJournalEvent?.(
      'lean_audit',
      `Proof audit: ${leanSuite.ciProvedCount} proved in CI, ${leanSuite.passedCount}/${leanSuite.totalCount} live checks pass · ${leanSuite.sorryAxCount} sorryAx · eps=${envelope.epsQ15} clamp=±${envelope.maxDeltaQ15}`,
      leanSuite.auditDigestHex,
    );
  };

  const handleCopyText = async (text: string, target: 'theorem' | 'artifact') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget((cur) => (cur === target ? null : cur)), 1800);
    } catch {
      // Clipboard may be restricted in iframe sandboxes
    }
  };

  const handleDownloadLeanSpec = () => {
    const blob = new Blob([generatedLeanArtifact], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `QTS_GateEnvelopeSpec_${envelope.envelopeHash.slice(0, 8)}.lean`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onRecordJournalEvent?.(
      'lean_audit',
      `Exported QTS_GateEnvelopeSpec_${envelope.envelopeHash.slice(0, 8)}.lean (${weightsQ15.length} Q15 weights)`,
      envelope.envelopeHash,
    );
  };

  const handleApplyProbe = (val: number | null) => {
    setProbeRawDelta(val);
    if (val !== null) {
      setProbeInput(String(val));
    }
  };

  const handleRunFreivalds = async (injectFault: boolean) => {
    setFreivaldsBusy(true);
    setFreivaldsTamper(injectFault);
    try {
      const res = await runFreivaldsBenchmark(64, 64, injectFault);
      setFreivaldsResult(res);
      onRecordJournalEvent?.(
        'freivalds_audit',
        `64-round Freivalds check ${res.passed ? 'PASSED' : 'REJECTED 1-BIT TAMPER'} (${res.backend.toUpperCase()})`,
        res.digestHex,
      );
    } finally {
      setFreivaldsBusy(false);
    }
  };

  const handleJepaLeanRepair = async () => {
    if (jepaDiagBusy) return;
    setJepaDiagBusy('repair');
    setJepaMissionNotice(null);
    const leanSource = injectSorryFault
      ? `${activeEvaluation.theorem.code}\n  sorry`
      : activeEvaluation.theorem.code;
    const res = await liveSseClient.runLeanCompileRepair({
      leanSource,
      theoremName: activeEvaluation.theorem.name,
      domain: activeEvaluation.theorem.category,
      maxIterations: 3,
    });
    setLeanRepairResult(res);
    if (res) {
      onRecordJournalEvent?.(
        'lean_audit',
        `JEPA Lean compile-repair on ${activeEvaluation.theorem.name}: ${res.verified ? 'VERIFIED' : 'DIAGNOSTIC'} (${res.passesUsed} passes)`,
        res.statementSha256 || leanSuite.auditDigestHex,
      );
    }
    setJepaDiagBusy(null);
  };

  const handleAttackAssumptions = async () => {
    if (jepaDiagBusy) return;
    setJepaDiagBusy('attack');
    const res = await liveSseClient.runLeanAssumptionAttack({
      currentLeanSource: activeEvaluation.theorem.code,
      theoremName: activeEvaluation.theorem.name,
      targetKind: 'all',
      allAssumptions: activeEvaluation.effectiveAxioms,
    });
    setAttackResult(res);
    setJepaDiagBusy(null);
  };

  const handleWikiContext = async () => {
    if (jepaDiagBusy) return;
    setJepaDiagBusy('wiki');
    const res = await liveSseClient.runWikiResearch({
      topic: `${activeEvaluation.theorem.title} ${activeEvaluation.theorem.name}`,
      theoremContext: activeEvaluation.theorem.statement,
    });
    setWikiResult(res);
    setJepaDiagBusy(null);
  };

  const handleDispatchRepairMission = async () => {
    if (jepaDiagBusy) return;
    setJepaDiagBusy('mission');
    const mission = await liveSseClient.createServerAgentMission({
      title: `Repair ${activeEvaluation.theorem.module}.${activeEvaluation.theorem.name}`,
      theoremName: activeEvaluation.theorem.name,
      domain: 'q15_core',
      prompt: activeEvaluation.axiomClean
        ? `Verify runtime witness bounds for ${activeEvaluation.theorem.name}: ${activeEvaluation.marginText}`
        : `Eliminate injected sorryAx fault and verify pure Lean 4 proof for ${activeEvaluation.theorem.name}`,
      autoRun: true,
    });
    setJepaMissionNotice(
      mission
        ? `Agent Army mission #${mission.id.slice(0, 8)} ${mission.status} · ${mission.summary || 'Queued for verification'}`
        : 'Server Agent Army endpoint offline — local theorem diagnostics remain active.',
    );
    setJepaDiagBusy(null);
  };

  const clampedProbeQ15 =
    probeRawDelta !== null
      ? Math.max(-32768, Math.min(32767, Math.round(probeRawDelta)))
      : null;
  const clampedProbeEnv =
    probeRawDelta !== null
      ? Math.max(-envelope.maxDeltaQ15, Math.min(envelope.maxDeltaQ15, Math.round(probeRawDelta)))
      : null;

  return (
    <div className="space-y-5">
      {/* ===================================================================== */}
      {/* BOLD EDITORIAL HERO HEADER & STAGE TABS (matches CompilerQpuView)     */}
      {/* ===================================================================== */}
      <QuantumHeroHeader
        accent="copper"
        meta={
          <>
            <span className="inline-flex items-center gap-1.5 font-mono text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-[#ff4d00]" aria-hidden="true" />
              Envelope {envelope.envelopeHash.slice(0, 10)}
            </span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono text-[#D6DAE6]">
              eps={envelope.epsQ15} · clamp=±{envelope.maxDeltaQ15}
            </span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className={`font-mono ${leanSuite.allPassed ? 'text-emerald-400' : 'text-rose-400'}`}>
              {leanSuite.ciProvedCount} CI proved · {leanSuite.passedCount}/{leanSuite.totalCount} live
            </span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="font-mono text-cyan-300">
              FQC {deepmindAudit.overallScorePct}%
            </span>
          </>
        }
        title="Proof, Sweeps & Stress"
        subtitle="Verify Lean 4 theorems, run 200k adversarial stress & statechain audits, and sweep Q15 envelopes."
        actions={
          <>
            <button
              type="button"
              onClick={() => toggleGuide(!guideOpen)}
              aria-expanded={guideOpen}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                guideOpen
                  ? 'border-[#ff4d00]/50 bg-[#ff4d00]/12 text-white'
                  : 'border-white/[0.12] bg-white/[0.04] text-[#D6DAE6] hover:border-white/25 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5 text-[#ff6e30]" />
              <span>Guide</span>
            </button>

            <StudioPanelExpandButton
              compact
              onClick={() => setQirModalTitle('Proof, Sweeps & Stress')}
            />

            {activeSubTab === 'proofs' ? (
              <button
                type="button"
                onClick={handleRunLeanAudit}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#ff4d00] px-4 text-xs font-semibold text-white whitespace-nowrap shadow-[0_8px_24px_-10px_rgba(255,77,0,0.7)] transition-colors hover:bg-[#ff621f]"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Run Axiom Audit</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={stressRunning}
                onClick={() => {
                  setActiveSubTab('stress');
                  setStressMode('monte_carlo');
                  void onRunStressTest();
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#ff4d00] px-4 text-xs font-semibold text-white whitespace-nowrap shadow-[0_8px_24px_-10px_rgba(255,77,0,0.7)] transition-colors hover:bg-[#ff621f] disabled:opacity-60"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>{stressRunning ? `Stress ${stressProgress}%` : 'Run 200k Stress'}</span>
              </button>
            )}
          </>
        }
        footer={
          <>
            <nav
              role="tablist"
              aria-label="Proof and verification workspaces"
              className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0A0C12]/80 p-1"
            >
              {(
                [
                  { id: 'proofs', step: '01', label: 'Formal Proofs' },
                  {
                    id: 'stress',
                    step: '02',
                    label: stressRunning ? `Stress (${stressProgress}%)` : 'Stress & Integrity',
                  },
                  { id: 'sweeps', step: '03', label: 'Sweeps & CLI' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeSubTab === tab.id}
                  onClick={() => setActiveSubTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    activeSubTab === tab.id
                      ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                      : 'text-[#9BA1B0] hover:text-white'
                  }`}
                >
                  <span
                    className={`font-mono text-[10px] ${
                      activeSubTab === tab.id ? 'text-[#ff6e30]' : 'opacity-65'
                    }`}
                  >
                    {tab.step}
                  </span>
                  <span>{tab.label}</span>
                </button>
              ))}
            </nav>

            <div className="flex flex-wrap items-center gap-3 text-xs text-[#9BA1B0]">
              <span className="hidden font-mono tabular-nums sm:inline">
                {sealedWindows.length} windows · Gen {distillationGen}
              </span>
              {onOpenCompiler && (
                <>
                  <span aria-hidden="true" className="hidden text-white/20 sm:inline">·</span>
                  <button
                    type="button"
                    onClick={onOpenCompiler}
                    className="whitespace-nowrap transition-colors hover:text-white"
                  >
                    Open Compiler →
                  </button>
                </>
              )}
            </div>
          </>
        }
        extra={
          <div className="grid grid-cols-2 gap-4 border-t border-white/[0.08] pt-3 font-mono tabular-nums lg:grid-cols-4">
            <div className="min-w-0">
              <div className="text-[11px] text-[#8E8E98]">Theorems</div>
              <div
                className={`mt-0.5 truncate text-sm font-semibold ${leanSuite.allPassed ? 'text-emerald-400' : 'text-rose-400'}`}
                title="Proved in CI = a matching theorem in lean/Library/Core/Q15Bounds.lean is built by lake build on every push. Live check = the statement's runtime witness holds on the current state; its Lean source is shown but not compiled."
              >
                {leanSuite.ciProvedCount} proved in CI
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#9499A8]">
                {leanSuite.passedCount}/{leanSuite.totalCount} live checks · {leanSuite.sorryAxCount} sorryAx
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-[#8E8E98]">Federated Statechain</div>
              <div className={`mt-0.5 truncate text-sm font-semibold ${anyFaultActive ? 'text-rose-400' : 'text-emerald-400'}`}>
                {anyFaultActive
                  ? `Fault · ${federatedNodes.filter((n) => n.status === 'synchronized').length}/${federatedNodes.length} synced`
                  : `${federatedNodes.filter((n) => n.status === 'synchronized').length}/${federatedNodes.length} Synced`}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#9499A8]">
                {sealedWindows.length} sealed windows · Gen {distillationGen}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-[#8E8E98]">200k Stress &amp; Freivalds</div>
              <div className="mt-0.5 truncate text-sm font-semibold text-white">
                {stressRunning
                  ? `Running ${stressProgress}%`
                  : stressResult
                  ? `${stressResult.rmseBaseline} → ${stressResult.rmseGated} RMSE`
                  : 'Ready to run'}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#9499A8]">
                Freivalds {freivaldsResult ? (freivaldsResult.passed ? '≤ 2⁻⁶⁴ OK' : 'Tamper caught') : 'Checking'}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-[#8E8E98]">SEQ:HASH Journal</div>
              <div className={`mt-0.5 truncate text-sm font-semibold ${journalCheck.valid ? 'text-white' : 'text-rose-400'}`}>
                {displayedJournal.length} entries · {journalCheck.valid ? 'Intact' : 'Tampered'}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#9499A8]">
                FQC Readiness {deepmindAudit.overallScorePct}%
              </div>
            </div>
          </div>
        }
      />

      {/* ===================================================================== */}
      {/* COMPACT GLASSMORPHIC EXPANDABLE GUIDE (matches CompilerQpuView)       */}
      {/* ===================================================================== */}
      <section
        aria-label="Proof and stress workflow guide"
        className={`wb-guide-glass ${guideOpen ? 'wb-guide-glass--expanded' : ''}`}
      >
        <div aria-hidden="true" className="wb-guide-blur-a" />
        <div aria-hidden="true" className="wb-guide-blur-b" />

        <button
          type="button"
          onClick={() => toggleGuide(!guideOpen)}
          aria-expanded={guideOpen}
          className="relative z-10 flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.02]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#ff4d00]/35 bg-[#ff4d00]/15 text-[#ff6e30]">
              <BookOpen className="h-3.5 w-3.5" />
            </span>
            <span className="truncate font-display text-xs font-semibold text-white sm:text-[13px]">
              How to use Proofs &amp; Stress
            </span>
            <span className="hidden truncate font-mono text-[11px] text-[#8E95A6] md:inline">
              · 4-step workflow &amp; quick recipes
            </span>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-[#B6BCCB]">
            <span className="hidden sm:inline">{guideOpen ? 'Collapse' : 'Expand'}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-[#ff6e30] transition-transform duration-200 ${
                guideOpen ? 'rotate-180' : ''
              }`}
            />
          </span>
        </button>

        <div className={`wb-guide-collapse relative z-10 ${guideOpen ? 'wb-guide-collapse--open' : ''}`}>
          <div>
            <div className="space-y-3 border-t border-white/[0.08] px-4 pb-3.5 pt-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('proofs');
                    setProofMode('theorems');
                  }}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-[#ff4d00]/40 hover:bg-[#131620]"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#ff6e30] tabular-nums">01</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Axiom Verifier</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Inspect Lean 4 proofs &amp; #print axioms.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('proofs');
                    setProofMode('graph');
                  }}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-cyan-400/40 hover:bg-[#131620]"
                >
                  <span className="font-mono text-[11px] font-semibold text-cyan-300 tabular-nums">02</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Proof Graph</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Audit dependency DAGs &amp; lock status.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('stress');
                    setStressMode('monte_carlo');
                  }}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-emerald-400/40 hover:bg-[#131620]"
                >
                  <span className="font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">03</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">200k Stress</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Run Monte Carlo, Freivalds &amp; tamper drills.</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSubTab('sweeps')}
                  className="group flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#0B0D13]/75 px-3 py-2 text-left transition-colors hover:border-white/25 hover:bg-[#131620]"
                >
                  <span className="font-mono text-[11px] font-semibold text-[#D4D4DC] tabular-nums">04</span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">Envelope Sweeps</div>
                    <div className="truncate text-[11px] text-[#8E95A6]">Sweep eps/clamp bounds &amp; batch traces.</div>
                  </div>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-mono text-[10.5px] text-[#7D8496]">Recipes:</span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('proofs');
                    setProofMode('theorems');
                    handleRunLeanAudit();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-[#ff4d00]/55 hover:text-white"
                >
                  <Play className="h-3 w-3 text-[#ff6e30]" />
                  <span>Run Axiom Audit</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('proofs');
                    setProofMode('theorems');
                    setInjectSorryFault((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-rose-400/50 hover:text-white"
                >
                  <AlertTriangle className="h-3 w-3 text-rose-400" />
                  <span>{injectSorryFault ? 'Clear sorryAx Fault' : 'Test sorryAx Guard'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadLeanSpec}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-cyan-400/50 hover:text-white"
                >
                  <Download className="h-3 w-3 text-cyan-300" />
                  <span>Export .lean</span>
                </button>

                <button
                  type="button"
                  disabled={stressRunning}
                  onClick={() => {
                    setActiveSubTab('stress');
                    setStressMode('monte_carlo');
                    void onRunStressTest();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0B0D13]/85 px-2.5 py-1 text-[11.5px] font-medium text-[#E4E4EA] whitespace-nowrap transition-colors hover:border-emerald-400/50 hover:text-white disabled:opacity-50"
                >
                  <Zap className="h-3 w-3 text-emerald-400" />
                  <span>Run 200k Stress</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* TAB 1: FORMAL PROOFS (THEOREM VERIFIER + PROOF GRAPH & LOCK)          */}
      {/* ===================================================================== */}
      {activeSubTab === 'proofs' && (
        <div className="space-y-5">
          {/* Clean Inline Sub-Mode Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#14161D] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setProofMode('theorems')}
                className={`rounded-md px-3 py-1.5 font-medium whitespace-nowrap transition-colors ${
                  proofMode === 'theorems'
                    ? 'bg-white/[0.11] text-white'
                    : 'text-[#8E93A4] hover:text-white'
                }`}
              >
                Lean 4 Theorem Verifier ({leanSuite.totalCount})
              </button>
              <button
                type="button"
                onClick={() => setProofMode('graph')}
                className={`rounded-md px-3 py-1.5 font-medium whitespace-nowrap transition-colors ${
                  proofMode === 'graph'
                    ? 'bg-white/[0.11] text-white'
                    : 'text-[#8E93A4] hover:text-white'
                }`}
              >
                Proof Graph &amp; Lock
              </button>
            </div>

            {proofMode === 'theorems' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleRunLeanAudit}
                  className="inline-flex h-[34px] items-center gap-1.5 rounded-lg bg-control px-3 text-xs font-medium text-white whitespace-nowrap shrink-0 hover:bg-accent transition-colors"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Run Axiom Audit</span>
                </button>

                <button
                  type="button"
                  onClick={() => setInjectSorryFault((v) => !v)}
                  className={`inline-flex h-[34px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    injectSorryFault
                      ? 'border-rose-500/60 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                      : 'border-white/[0.11] bg-[#111319] text-[#D4D4DC] hover:border-white/25 hover:text-white'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>{injectSorryFault ? 'Clear sorryAx Fault' : 'Test sorryAx Guard'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadLeanSpec}
                  className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-white/[0.11] bg-[#111319] px-3 text-xs font-medium text-[#D4D4DC] whitespace-nowrap shrink-0 hover:border-white/25 hover:text-white transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export .lean</span>
                </button>
              </div>
            )}
          </div>

          {proofMode === 'graph' ? (
            <FormalProofGraphAuditor />
          ) : (
            <div className="space-y-4">
              {lastAuditRun && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-4 py-2 font-mono text-xs text-emerald-300 tabular-nums">
                  <span>
                    Axiom audit logged to dispatch journal at {lastAuditRun.timestamp}: {lastAuditRun.passedCount}/{lastAuditRun.totalCount} live checks pass · {lastAuditRun.sorryAxCount} sorryAx
                  </span>
                  <span className="text-[11px] text-emerald-200/80">
                    0x{lastAuditRun.digest.slice(0, 16)}
                  </span>
                </div>
              )}

              {/* 2-Column Asymmetric Scientific Console */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
            {/* LEFT COLUMN (5 cols): Scannable Theorem List + Global #print axioms Footprint */}
            <div className="rounded-xl border border-white/[0.085] bg-[#161820] lg:col-span-5">
              {/* Category Filter Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-3 sm:px-5 sm:py-3.5">
                <span className="text-xs font-semibold text-white">Formal Theorems</span>
                <div className="no-scrollbar flex flex-nowrap sm:flex-wrap items-center gap-1 overflow-x-auto">
                  {(['all', 'q15_bounds', 'closed_loop', 'analysis'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setTheoremCategory(cat)}
                      className={`rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                        theoremCategory === cat
                          ? 'bg-white/[0.12] text-white'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      {cat === 'all' ? `All (${leanSuite.totalCount})` : CATEGORY_LABELS[cat]}
                    </button>
                  ))}
                </div>
              </div>

              {/* Clean Hairline Theorem Rows */}
              <div className="max-h-[280px] lg:max-h-none divide-y divide-white/[0.06] overflow-y-auto">
                {filteredEvaluations.map((ev) => {
                  const isSelected = ev.theorem.id === activeEvaluation.theorem.id;
                  const axiomSummary = !ev.axiomClean
                    ? 'sorryAx!'
                    : ev.effectiveAxioms.length === 0
                    ? '0 axioms (pure)'
                    : `${ev.effectiveAxioms.length} std ${ev.effectiveAxioms.length === 1 ? 'axiom' : 'axioms'}`;

                  return (
                    <button
                      key={ev.theorem.id}
                      type="button"
                      onClick={() => setSelectedTheoremId(ev.theorem.id)}
                      className={`w-full px-5 py-3.5 text-left transition-colors ${
                        isSelected ? 'bg-white/[0.06]' : 'hover:bg-white/[0.025]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-sm font-medium ${
                                isSelected ? 'text-white' : 'text-[#E4E4EC]'
                              }`}
                            >
                              {ev.theorem.title}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[11px] text-[#8E8E98]">
                            {ev.theorem.module} · {ev.theorem.name}
                          </div>
                        </div>

                        <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
                          <div className={ev.passed ? 'text-emerald-400' : 'text-rose-400'}>
                            {ev.passed ? (leanCiProof(ev.theorem.id) ? 'CI PROOF' : 'LIVE CHECK') : 'FAIL'}
                          </div>
                          <div
                            className={`mt-0.5 text-[10.5px] ${
                              !ev.axiomClean ? 'text-rose-400 font-semibold' : 'text-[#8E8E98]'
                            }`}
                          >
                            {axiomSummary}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Global #print axioms Footprint Ledger */}
              <div className="border-t border-white/[0.08] p-3 sm:p-4">
                <SleekAccordion
                  title="Global #print axioms Footprint"
                  meta={`${leanSuite.totalCount} checked · ${leanSuite.sorryAxCount} sorryAx`}
                  defaultOpen={false}
                >
                  <div className="divide-y divide-white/[0.06] font-mono text-[11px] tabular-nums">
                    {leanSuite.axiomLedger.map((ax) => {
                      const isViolation = !ax.allowed && ax.usedByCount > 0;
                      return (
                        <div
                          key={ax.name}
                          className="flex items-center justify-between gap-3 py-2"
                        >
                          <div className="min-w-0">
                            <div
                              className={
                                isViolation
                                  ? 'font-semibold text-rose-400'
                                  : ax.allowed
                                  ? 'text-white'
                                  : 'text-emerald-400'
                              }
                            >
                              {ax.name}
                            </div>
                            <div className="truncate font-sans text-[11px] text-[#8E8E98]">
                              {ax.role}
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div
                              className={
                                isViolation
                                  ? 'font-semibold text-rose-400'
                                  : !ax.allowed
                                  ? 'text-emerald-400'
                                  : 'text-[#D4D4DC]'
                              }
                            >
                              {isViolation
                                ? `BLOCKED (${ax.usedByCount})`
                                : !ax.allowed
                                ? '0 Detected'
                                : `${ax.usedByCount}/${leanSuite.totalCount}`}
                            </div>
                            <div className="text-[10px] text-[#6B6B76]">
                              {ax.allowed ? 'Standard' : 'Forbidden'}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </SleekAccordion>
              </div>
            </div>

            {/* RIGHT COLUMN (7 cols): Active Theorem Witness, Proof & #print axioms, Live Bounds Sandbox */}
            <div className="rounded-xl border border-white/[0.085] bg-[#161820] lg:col-span-7">
              {/* Selected Theorem Title & Plain-English Guarantee */}
              <div className="border-b border-white/[0.08] px-3.5 py-4 sm:px-6 sm:py-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-[11px] text-emphasis">
                      {activeEvaluation.theorem.module}.{activeEvaluation.theorem.name}
                    </div>
                    <h3 className="mt-1 font-display text-base sm:text-lg font-semibold text-white">
                      {activeEvaluation.theorem.title}
                    </h3>
                  </div>

                  <div className="text-right font-mono text-xs tabular-nums">
                    <span
                      className={
                        activeEvaluation.passed ? 'text-emerald-400' : 'text-rose-400'
                      }
                    >
                      {activeEvaluation.passed
                        ? leanCiProof(activeEvaluation.theorem.id)
                          ? `✓ Proved in CI (${leanCiProof(activeEvaluation.theorem.id)!.theorem}) · live witness holds`
                          : '✓ Live witness holds · Lean source not compiled'
                        : !activeEvaluation.axiomClean
                        ? '✕ Rejected: sorryAx Detected'
                        : '✕ Runtime Witness Violation'}
                    </span>
                  </div>
                </div>

                <p className="mt-2 max-w-2xl text-xs leading-relaxed text-[#A1A1AA]">
                  {activeEvaluation.theorem.plainSummary}
                </p>

                {/* Live Runtime Witness Readout (3-column hairline grid) */}
                <div className="mt-4 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.08] sm:grid-cols-3 font-mono tabular-nums">
                  <div className="bg-[#111319] px-3.5 py-2.5 sm:px-4 sm:py-3">
                    <div className="text-[10.5px] text-[#8E8E98]">
                      {activeEvaluation.observedLabel}
                    </div>
                    <div className="mt-1 text-sm font-semibold text-white">
                      {activeEvaluation.observedValue}
                    </div>
                  </div>
                  <div className="bg-[#111319] px-3.5 py-2.5 sm:px-4 sm:py-3">
                    <div className="text-[10.5px] text-[#8E8E98]">
                      {activeEvaluation.boundLabel}
                    </div>
                    <div className="mt-1 text-sm font-semibold text-[#D4D4DC]">
                      {activeEvaluation.boundValue}
                    </div>
                  </div>
                  <div className="bg-[#111319] px-3.5 py-2.5 sm:px-4 sm:py-3">
                    <div className="text-[10.5px] text-[#8E8E98]">Live Margin &amp; Axiom Gate</div>
                    <div
                      className={`mt-1 text-xs font-medium ${
                        activeEvaluation.passed ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {activeEvaluation.marginText}
                    </div>
                  </div>
                </div>
              </div>

              {/* Inspector Mode Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.08] px-3.5 py-2.5 sm:px-6 sm:py-3">
                <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto">
                  {(
                    [
                      { id: 'proof_axioms', label: 'Proof & #print axioms' },
                      { id: 'bounds_sandbox', label: 'Live Bounds & Sandbox' },
                      { id: 'lean_artifact', label: 'Generated .lean Spec' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setInspectorTab(t.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        inspectorTab === t.id
                          ? 'bg-white/[0.1] text-white'
                          : 'text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {inspectorTab === 'proof_axioms' && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        `${activeEvaluation.theorem.code}\n\n#print axioms ${activeEvaluation.theorem.module}.${activeEvaluation.theorem.name}`,
                        'theorem',
                      )
                    }
                    className="flex items-center gap-1.5 text-xs text-[#9A9AA6] hover:text-white transition-colors"
                  >
                    {copiedTarget === 'theorem' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedTarget === 'theorem' ? 'Copied' : 'Copy Proof'}</span>
                  </button>
                )}

                {inspectorTab === 'lean_artifact' && (
                  <button
                    type="button"
                    onClick={() => void handleCopyText(generatedLeanArtifact, 'artifact')}
                    className="flex items-center gap-1.5 text-xs text-[#9A9AA6] hover:text-white transition-colors"
                  >
                    {copiedTarget === 'artifact' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedTarget === 'artifact' ? 'Copied .lean' : 'Copy .lean'}</span>
                  </button>
                )}
              </div>

              {/* INSPECTOR PANEL A: Proof & #print axioms Console */}
              {inspectorTab === 'proof_axioms' && (
                <div className="space-y-5 px-6 py-5">
                  <div>
                    <div className="text-[11px] font-medium text-[#8E8E98]">
                      Formal Proposition
                    </div>
                    <div className="mt-1.5 rounded-lg border border-white/[0.06] bg-[#101218] px-4 py-2.5 font-mono text-xs text-white">
                      {activeEvaluation.theorem.statement}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[11px] text-[#8E8E98]">
                      <span className="font-medium">Lean 4 Proof Source</span>
                      <span className="font-mono">
                        Tactic:{' '}
                        {activeEvaluation.theorem.tacticClass === 'kernel_omega'
                          ? 'omega / decide (kernel-pure)'
                          : activeEvaluation.theorem.tacticClass === 'induction_nlinarith'
                          ? 'induction + nlinarith'
                          : 'Mathlib real analysis'}
                      </span>
                    </div>
                    <pre className="mt-1.5 overflow-x-auto rounded-lg border border-white/[0.06] bg-[#101218] p-4 font-mono text-xs leading-relaxed text-[#D4D4DC]">
                      {activeEvaluation.theorem.code}
                    </pre>
                  </div>

                  {/* Live #print axioms Output Console */}
                  <div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#8E8E98]">
                        #print axioms Verification Output
                      </span>
                      <span
                        className={`font-mono ${
                          activeEvaluation.axiomClean ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {activeEvaluation.axiomClean ? '0 sorryAx · Sound' : '1 sorryAx · UNSOUND'}
                      </span>
                    </div>
                    <div
                      className={`mt-1.5 rounded-lg border p-4 font-mono text-xs leading-relaxed ${
                        activeEvaluation.axiomClean
                          ? 'border-emerald-500/25 bg-[#0E1513] text-emerald-300'
                          : 'border-rose-500/45 bg-[#1B0E11] text-rose-300'
                      }`}
                    >
                      <div className="text-[#8E8E98]">
                        #print axioms {activeEvaluation.theorem.module}.
                        {activeEvaluation.theorem.name}
                      </div>
                      <div className="mt-1.5 text-white">
                        {activeEvaluation.printAxiomsOutput}
                      </div>
                      <div className="mt-2 text-[11px] text-[#A1A1AA]">
                        {activeEvaluation.axiomClean
                          ? activeEvaluation.effectiveAxioms.length === 0
                            ? 'Constructive kernel-pure proof — zero classical axioms and zero sorryAx.'
                            : 'Uses only standard Lean 4 / Mathlib core axioms with zero sorryAx.'
                          : 'Fault injected: sorryAx detected in proof dependency tree. Runtime gate rejects deployment until proved.'}
                      </div>
                    </div>
                  </div>

                  {/* JEPA Lean Verification, Assumption Attack & Wiki Research Bar */}
                  <div className="rounded-lg border border-white/[0.08] bg-[#111319] p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                        <Sparkles className="h-3.5 w-3.5 text-[#ff6e30]" />
                        <span>JEPA Proof Diagnostics &amp; Grounded Research</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={jepaDiagBusy !== null}
                          onClick={() => void handleJepaLeanRepair()}
                          className="inline-flex h-[30px] items-center gap-1.5 rounded-md border border-white/[0.11] bg-[#171A22] px-2.5 text-[11.5px] font-medium text-white whitespace-nowrap hover:border-[#ff4d00]/60 disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3 w-3 text-[#ff6e30] ${jepaDiagBusy === 'repair' ? 'animate-spin' : ''}`} />
                          <span>{jepaDiagBusy === 'repair' ? 'Compiling...' : 'JEPA Compile & Repair'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={jepaDiagBusy !== null}
                          onClick={() => void handleAttackAssumptions()}
                          className="inline-flex h-[30px] items-center gap-1.5 rounded-md border border-white/[0.11] bg-[#171A22] px-2.5 text-[11.5px] font-medium text-[#D6DAE6] whitespace-nowrap hover:border-amber-400/50 hover:text-white disabled:opacity-50"
                        >
                          <AlertTriangle className="h-3 w-3 text-amber-400" />
                          <span>{jepaDiagBusy === 'attack' ? 'Probing...' : 'Attack Assumptions'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={jepaDiagBusy !== null}
                          onClick={() => void handleWikiContext()}
                          className="inline-flex h-[30px] items-center gap-1.5 rounded-md border border-white/[0.11] bg-[#171A22] px-2.5 text-[11.5px] font-medium text-[#D6DAE6] whitespace-nowrap hover:border-cyan-400/50 hover:text-white disabled:opacity-50"
                        >
                          <BookOpen className="h-3 w-3 text-cyan-300" />
                          <span>{jepaDiagBusy === 'wiki' ? 'Searching...' : 'Wiki Context'}</span>
                        </button>
                        {(!activeEvaluation.passed || !activeEvaluation.axiomClean) && (
                          <button
                            type="button"
                            disabled={jepaDiagBusy !== null}
                            onClick={() => void handleDispatchRepairMission()}
                            className="inline-flex h-[30px] items-center gap-1.5 rounded-md bg-[#ff4d00] px-2.5 text-[11.5px] font-semibold text-white whitespace-nowrap hover:bg-[#ff621f] disabled:opacity-50"
                          >
                            <Zap className="h-3 w-3" />
                            <span>{jepaDiagBusy === 'mission' ? 'Dispatching...' : 'Dispatch Repair Mission'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {jepaMissionNotice && (
                      <div className="flex items-center justify-between gap-2 rounded border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 font-mono text-[11px] text-emerald-300">
                        <span>{jepaMissionNotice}</span>
                        <button type="button" onClick={() => setJepaMissionNotice(null)} className="text-[10.5px] opacity-80 hover:opacity-100">Dismiss</button>
                      </div>
                    )}

                    {leanRepairResult && (
                      <div className="rounded border border-white/[0.08] bg-[#0D0F14] p-3 font-mono text-[11px] space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className={leanRepairResult.verified ? 'text-emerald-400 font-semibold' : 'text-amber-300 font-semibold'}>
                            {leanRepairResult.verified ? '✓ Lean Compile Verified' : 'Compiler Diagnostic'} · {leanRepairResult.compilerMode} · {leanRepairResult.passesUsed} pass(es)
                          </span>
                          <button type="button" onClick={() => setLeanRepairResult(null)} className="text-[#8E94A4] hover:text-white">Dismiss</button>
                        </div>
                        {leanRepairResult.diagnostics.length > 0 && (
                          <div className="text-[#9BA1B0] truncate">{leanRepairResult.diagnostics.slice(0, 2).join(' · ')}</div>
                        )}
                        {leanRepairResult.statementSha256 && (
                          <div className="text-[#7E8494]">SHA-256: {leanRepairResult.statementSha256.slice(0, 24)}…</div>
                        )}
                      </div>
                    )}

                    {attackResult && (
                      <div className="rounded border border-amber-500/25 bg-amber-500/[0.06] p-3 font-mono text-[11px] space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-amber-300 font-semibold">Assumption Attack Report</span>
                          <button type="button" onClick={() => setAttackResult(null)} className="text-[#8E94A4] hover:text-white">Dismiss</button>
                        </div>
                        <div className="text-[#D4D4DC] whitespace-pre-wrap break-words max-h-28 overflow-y-auto">
                          {String(attackResult.summary ?? attackResult.verdict ?? JSON.stringify(attackResult).slice(0, 260))}
                        </div>
                      </div>
                    )}

                    {wikiResult && (
                      <div className="rounded border border-cyan-500/25 bg-cyan-500/[0.06] p-3 text-xs space-y-1.5">
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                          <span className="text-cyan-300 font-semibold">Wiki Research ({wikiResult.source})</span>
                          <button type="button" onClick={() => setWikiResult(null)} className="text-[#8E94A4] hover:text-white">Dismiss</button>
                        </div>
                        <p className="text-[#D4D4DC]">{wikiResult.summary}</p>
                        {wikiResult.hits.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1 font-mono text-[10.5px] text-[#9BA1B0]">
                            {wikiResult.hits.slice(0, 3).map((h) => (
                              <span key={h.id} className="rounded border border-white/[0.08] bg-[#0D0F14] px-2 py-0.5 text-white">
                                {h.title}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* INSPECTOR PANEL B: Live Envelope Bounds Calibration & Counterexample Sandbox */}
              {inspectorTab === 'bounds_sandbox' && (
                <div className="space-y-6 px-6 py-5">
                  {/* Certified Preset Selector */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs font-medium text-white">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-emphasis" />
                      <span>Live Q15 Gate Envelope Calibration</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['tight', 'balanced', 'throughput'] as const).map((presetKey) => {
                        const p = ENVELOPE_PRESETS[presetKey];
                        const isMatch =
                          envelope.epsQ15 === p.epsQ15 &&
                          envelope.maxDeltaQ15 === p.maxDeltaQ15 &&
                          envelope.maxResyncTicks === p.maxResyncTicks;
                        return (
                          <button
                            key={presetKey}
                            type="button"
                            onClick={() => onApplyPreset?.(presetKey)}
                            className={`rounded-md border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                              isMatch
                                ? 'border-line-strong bg-tint text-white'
                                : 'border-white/[0.1] bg-[#111319] text-[#9A9AA6] hover:text-white'
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Wired Envelope Sliders */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 font-mono text-xs tabular-nums">
                    <label className="block space-y-1.5">
                      <div className="flex justify-between">
                        <span className="font-sans text-xs text-[#A1A1AA]">
                          Divergence Threshold (epsQ15)
                        </span>
                        <span className="text-white">{envelope.epsQ15}</span>
                      </div>
                      <input
                        type="range"
                        min={16}
                        max={2048}
                        step={16}
                        value={envelope.epsQ15}
                        onChange={(e) =>
                          onUpdateEnvelope?.({ epsQ15: Number(e.target.value) })
                        }
                        className="w-full accent-accent-muted"
                      />
                      <div className="flex justify-between text-[10.5px] text-[#6B6B76]">
                        <span>eps_nonneg</span>
                        <span className="text-emerald-400">0 ≤ {envelope.epsQ15} ≤ 32767</span>
                      </div>
                    </label>

                    <label className="block space-y-1.5">
                      <div className="flex justify-between">
                        <span className="font-sans text-xs text-[#A1A1AA]">
                          Step Clamp Ceiling (maxDeltaQ15)
                        </span>
                        <span className="text-white">±{envelope.maxDeltaQ15}</span>
                      </div>
                      <input
                        type="range"
                        min={256}
                        max={16384}
                        step={256}
                        value={envelope.maxDeltaQ15}
                        onChange={(e) =>
                          onUpdateEnvelope?.({ maxDeltaQ15: Number(e.target.value) })
                        }
                        className="w-full accent-accent-muted"
                      />
                      <div className="flex justify-between text-[10.5px] text-[#6B6B76]">
                        <span>max_delta_pos_q15</span>
                        <span className="text-emerald-400">
                          0 &lt; {envelope.maxDeltaQ15} ≤ 32767
                        </span>
                      </div>
                    </label>

                    <label className="block space-y-1.5">
                      <div className="flex justify-between">
                        <span className="font-sans text-xs text-[#A1A1AA]">
                          Anchor Resync Horizon (ticks)
                        </span>
                        <span className="text-white">{envelope.maxResyncTicks} ticks</span>
                      </div>
                      <input
                        type="range"
                        min={4}
                        max={128}
                        step={4}
                        value={envelope.maxResyncTicks}
                        onChange={(e) =>
                          onUpdateEnvelope?.({ maxResyncTicks: Number(e.target.value) })
                        }
                        className="w-full accent-accent-muted"
                      />
                      <div className="flex justify-between text-[10.5px] text-[#6B6B76]">
                        <span>resync_horizon_pos</span>
                        <span className="text-emerald-400">
                          1 ≤ {envelope.maxResyncTicks} ≤ 256
                        </span>
                      </div>
                    </label>

                    <label className="block space-y-1.5">
                      <div className="flex justify-between">
                        <span className="font-sans text-xs text-[#A1A1AA]">
                          Sealed Batch Window (ticks)
                        </span>
                        <span className="text-white">{envelope.batchWindowTicks} ticks</span>
                      </div>
                      <input
                        type="range"
                        min={64}
                        max={1024}
                        step={64}
                        value={envelope.batchWindowTicks}
                        onChange={(e) =>
                          onUpdateEnvelope?.({ batchWindowTicks: Number(e.target.value) })
                        }
                        className="w-full accent-accent-muted"
                      />
                      <div className="flex justify-between text-[10.5px] text-[#6B6B76]">
                        <span>batch_window_clamped</span>
                        <span className="text-emerald-400">
                          64 ≤ {envelope.batchWindowTicks} ≤ 1024
                        </span>
                      </div>
                    </label>
                  </div>

                  {/* Interactive Delta Clamp Counterexample Probe */}
                  <div className="border-t border-white/[0.08] pt-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-white">
                          Interactive Counterexample Probe (clampQ15 &amp; clampToEnvelope)
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#8E8E98]">
                          Inject an extreme raw integer impulse to verify saturation holds under your active bounds.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-[11px]">
                        {[50000, -45000, 8192].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => handleApplyProbe(preset)}
                            className="rounded border border-white/[0.1] bg-[#111319] px-2 py-1 text-[#D4D4DC] hover:border-accent hover:text-white"
                          >
                            {preset > 0 ? `+${preset}` : preset}
                          </button>
                        ))}
                        {probeRawDelta !== null && (
                          <button
                            type="button"
                            onClick={() => handleApplyProbe(null)}
                            className="rounded border border-white/[0.1] px-2 py-1 text-[#8E8E98] hover:text-white"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <input
                        type="number"
                        value={probeInput}
                        placeholder="e.g. 50000"
                        onChange={(e) => {
                          setProbeInput(e.target.value);
                          const parsed = Number(e.target.value);
                          if (e.target.value.trim() !== '' && Number.isFinite(parsed)) {
                            setProbeRawDelta(parsed);
                          }
                        }}
                        className="w-36 rounded-md border border-white/[0.12] bg-[#101218] px-3 py-1.5 font-mono text-xs text-white placeholder-[#5E6474] focus:border-accent focus:outline-none tabular-nums"
                        aria-label="Raw delta integer probe"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const parsed = Number(probeInput);
                          if (Number.isFinite(parsed)) handleApplyProbe(parsed);
                        }}
                        className="rounded-md bg-white/[0.1] px-3 py-1.5 text-xs font-medium text-white hover:bg-white/[0.16]"
                      >
                        Evaluate Probe
                      </button>

                      {probeRawDelta !== null && (
                        <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
                          <span className="text-[#8E8E98]">clampQ15 →</span>
                          <span className="text-emerald-400">{clampedProbeQ15}</span>
                          <span aria-hidden="true" className="text-[#6B6B76]">·</span>
                          <span className="text-[#8E8E98]">clampToEnvelope →</span>
                          <span className="text-emerald-400">{clampedProbeEnv}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* INSPECTOR PANEL C: Generated Compilable .lean Specification */}
              {inspectorTab === 'lean_artifact' && (
                <div className="space-y-4 px-6 py-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8E8E98]">
                    <span>
                      Synthesized live from active Q15 envelope &amp; distilled weights (Gen{' '}
                      {distillationGen}).
                    </span>
                    <span className="font-mono text-[11px] text-[#D4D4DC]">
                      Verify offline: <code className="text-white">lake build QTS.GateEnvelopeSpec</code>
                    </span>
                  </div>
                  <pre className="max-h-[380px] overflow-auto rounded-lg border border-white/[0.06] bg-[#101218] p-4 font-mono text-[11.5px] leading-relaxed text-[#D4D4DC]">
                    {generatedLeanArtifact}
                  </pre>
                </div>
              )}
            </div>
          </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: STRESS & INTEGRITY (200K STRESS, STATECHAIN, KERNELS, FQC)     */}
      {/* ===================================================================== */}
      {activeSubTab === 'stress' && (
        <div className="space-y-5">
          {/* Clean Inline Sub-Mode Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="no-scrollbar inline-flex items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#14161D] p-0.5 text-xs">
              {(
                [
                  { id: 'monte_carlo', label: '200k Stress & Statechain' },
                  { id: 'kernels', label: 'Kernel Parity & Certificates' },
                  { id: 'deepmind', label: `DeepMind FQC Audit (${deepmindAudit.overallScorePct}%)` },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setStressMode(m.id)}
                  className={`rounded-md px-3 py-1.5 font-medium whitespace-nowrap shrink-0 transition-colors ${
                    stressMode === m.id
                      ? 'bg-white/[0.11] text-white'
                      : 'text-[#8E93A4] hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {stressMode === 'monte_carlo' && (
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-[#8E8E98]">
                <span>Gen {distillationGen} weights</span>
                <span aria-hidden="true">·</span>
                <span className={anyFaultActive ? 'text-rose-400' : 'text-emerald-400'}>
                  {anyFaultActive ? 'Statechain fault active' : 'All 3 nodes synchronized'}
                </span>
              </div>
            )}
          </div>

          {stressMode === 'monte_carlo' && (
            <div className="space-y-5">
              {/* 200,000-Trial Heavy-Tail Monte Carlo Lab + Closed-Loop Auto-Distiller (Promoted First) */}
              <div className="wb-studio-panel rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-3.5 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-white">
                      200,000-Trial Adversarial Stress Test &amp; Closed-Loop Q15 Auto-Distiller
                    </h2>
                    <p className="mt-0.5 text-xs text-[#8E8E98]">
                      Simulates 95% nominal Gaussian + 5% correlated multi-qubit burst shocks, then retrains clamped w_q15 weights against logged misses.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={stressRunning}
                      onClick={() => void onRunStressTest()}
                      className="inline-flex h-[34px] items-center gap-1.5 rounded-lg bg-white px-3.5 text-xs font-medium text-[#050505] whitespace-nowrap shrink-0 hover:bg-[#E4E4EA] disabled:opacity-50"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      <span>
                        {stressRunning ? `Running (${stressProgress}%)` : 'Run 200k Stress Test'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={stressRunning || !hasFailureSamples}
                      onClick={() => void onAutoDistill()}
                      className="inline-flex h-[34px] items-center rounded-lg bg-control px-3.5 text-xs font-medium text-white whitespace-nowrap shrink-0 hover:bg-accent disabled:opacity-40"
                    >
                      Auto-Distill &amp; Re-Verify (Gen {distillationGen})
                    </button>

                    <StudioPanelExpandButton
                      compact
                      onClick={() => setQirModalTitle('200k Adversarial Stress & Distiller')}
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/[0.06] bg-[#111319] px-4 py-2.5 font-mono text-[11px] tabular-nums">
                  <span className="text-[#8E8E98]">
                    Active Net D Weights w_q15 (Gen {distillationGen}, Lean-clamped [-32768, 32767]):
                  </span>
                  <span className="text-white">[{weightsQ15.join(', ')}]</span>
                </div>

                {stressRunning && (
                  <div className="mt-4 h-1.5 w-full overflow-hidden rounded bg-[#141418]">
                    <div
                      className="h-full bg-accent-muted transition-all duration-150"
                      style={{ width: `${stressProgress}%` }}
                    />
                  </div>
                )}

                {stressResult ? (
                  <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
                    <div className="overflow-x-auto lg:col-span-8">
                      <table className="w-full text-left font-mono text-xs tabular-nums">
                        <thead>
                          <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                            <th className="py-2 font-medium">Threshold</th>
                            <th className="py-2 text-right font-medium">Dispatched %</th>
                            <th className="py-2 text-right font-medium">Critical False-Neg %</th>
                            <th className="py-2 text-right font-medium">Correlated-Burst Miss %</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {stressResult.rows.map((r) => (
                            <tr
                              key={r.threshold}
                              className={r.isLiveEnvelope ? 'bg-tint' : ''}
                            >
                              <td className="py-2.5 text-white">
                                {r.threshold.toFixed(3)}{' '}
                                {r.isLiveEnvelope && (
                                  <span className="text-emphasis">(Live eps={envelope.epsQ15})</span>
                                )}
                              </td>
                              <td className="py-2.5 text-right text-[#D4D4DC]">
                                {r.dispatchRatePct}%
                              </td>
                              <td
                                className={`py-2.5 text-right ${
                                  r.criticalFnRatePct > 3 ? 'text-amber-400' : 'text-emerald-400'
                                }`}
                              >
                                {r.criticalFnRatePct}%
                              </td>
                              <td
                                className={`py-2.5 text-right ${
                                  r.burstMissRatePct > 4 ? 'text-rose-400' : 'text-emerald-400'
                                }`}
                              >
                                {r.burstMissRatePct}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-col justify-between rounded-lg border border-white/[0.06] bg-[#111319] p-4 font-mono text-xs tabular-nums lg:col-span-4">
                      <div className="space-y-2">
                        <div className="text-emphasis">200k Adversarial Summary</div>
                        <div className="flex justify-between">
                          <span className="text-[#8E8E98]">Trials / Seed</span>
                          <span className="text-white">
                            {stressResult.trials.toLocaleString()} / {stressResult.seed}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#8E8E98]">Logged Counterexamples</span>
                          <span className="text-white">
                            {stressResult.counterexampleCount.toLocaleString()}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#8E8E98]">RMSE (Baseline → Gated)</span>
                          <span className="text-emerald-400">
                            {stressResult.rmseBaseline} → {stressResult.rmseGated}
                          </span>
                        </div>
                      </div>
                      <div className="mt-3 border-t border-white/[0.06] pt-2.5 font-sans text-[11px] text-[#8E8E98]">
                        Click Auto-Distill to evolve w_q15 weights directly against these logged burst failures.
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 rounded-lg border border-white/[0.06] bg-[#111319] p-5 text-center text-xs text-[#8E98A8]">
                    Click Run 200k Stress Test to execute 200,000 heavy-tail trials and harvest counterexamples for auto-distillation.
                  </div>
                )}

                {effectiveNonVacuityCert && (
                  <div className="mt-4 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-3 font-mono text-[11px] tabular-nums">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>Disk NonVacuity SHA-256 Lock Certificate</span>
                      </span>
                      <span className="text-[#A1A1AA]">
                        {effectiveNonVacuityCert.trials.toLocaleString()} trials · {effectiveNonVacuityCert.i32OverflowCount} i32 overflows
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[#D4D4DC]">
                      <span>Lock Match: <strong className={effectiveNonVacuityCert.lockHashMatched ? 'text-emerald-400' : 'text-amber-300'}>{effectiveNonVacuityCert.lockHashMatched ? 'TRUE' : 'PENDING'}</strong></span>
                      <span className="text-white/20">·</span>
                      <span>Disk sorry: <strong className={effectiveNonVacuityCert.zeroSorryOnDisk ? 'text-emerald-400' : 'text-rose-400'}>{effectiveNonVacuityCert.zeroSorryOnDisk ? '0 (Clean)' : 'Detected'}</strong></span>
                      <span className="text-white/20">·</span>
                      <span>Theorems matched: <strong className="text-white">{effectiveNonVacuityCert.theoremStatementsMatched}</strong></span>
                      <span className="text-white/20">·</span>
                      <span className="truncate text-[#8E94A4]" title={effectiveNonVacuityCert.certificateSha256}>
                        Cert {effectiveNonVacuityCert.certificateSha256.slice(0, 16)}…
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* 3-Node Federated Causal Statechain + Fault Injection */}
              <SleekAccordion
                title="3-Node Federated Causal PQC Statechain"
                subtitle="Hybrid KEM session epochs · 0-bit silent steps · 3-bit residual delta verification."
                meta={
                  <span className={anyFaultActive ? 'text-rose-400' : 'text-emerald-400'}>
                    {anyFaultActive
                      ? 'Fault detected'
                      : `${federatedNodes.filter((n) => n.status === 'synchronized').length}/${federatedNodes.length} synced`}
                  </span>
                }
                defaultOpen={true}
                actions={
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={onInjectTamper}
                      className="inline-flex h-[30px] items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 text-xs font-medium text-rose-300 whitespace-nowrap hover:bg-rose-500/20"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>Bit-Flip Tamper</span>
                    </button>
                    <button
                      type="button"
                      onClick={onInjectByzantine}
                      className="inline-flex h-[30px] items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 text-xs font-medium text-amber-300 whitespace-nowrap hover:bg-amber-500/20"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>Byzantine Delta</span>
                    </button>
                    {anyFaultActive && (
                      <button
                        type="button"
                        onClick={onRecoverChain}
                        className="inline-flex h-[30px] items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-medium text-white whitespace-nowrap hover:bg-emerald-500"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Rollback &amp; Recover</span>
                      </button>
                    )}
                    <StudioPanelExpandButton
                      compact
                      onClick={() => setQirModalTitle('3-Node Federated Statechain')}
                    />
                  </div>
                }
              >
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {federatedNodes.map((node) => {
                    const bad = node.status !== 'synchronized';
                    return (
                      <div
                        key={node.id}
                        className={`rounded-lg border p-3.5 font-mono text-[11px] tabular-nums ${
                          bad
                            ? 'border-rose-500/60 bg-[#180B0E]'
                            : 'border-white/[0.08] bg-[#111319]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-sans text-xs font-medium text-white">
                            {node.label}
                          </span>
                          <span className={bad ? 'text-rose-400' : 'text-emerald-400'}>
                            {node.status === 'synchronized'
                              ? 'Synced'
                              : node.status === 'tamper_rejected'
                              ? 'Tamper Rejected'
                              : 'Byzantine Dropped'}
                          </span>
                        </div>
                        <div className="mt-1 font-sans text-[11px] text-[#8E8E98]">{node.role}</div>
                        <div className="mt-2.5 space-y-1 text-[#D4D4DC]">
                          <div>
                            KEM Epoch: #{node.kemEpoch} · Tick {node.lastSyncedTick}
                          </div>
                          <div>
                            Windows: {node.acceptedWindows} ok · {node.rejectedPackets} dropped
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 max-h-[260px] overflow-y-auto">
                  <table className="w-full text-left font-mono text-[11px] tabular-nums">
                    <thead className="sticky top-0 bg-[#181A21]">
                      <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                        <th className="py-2 font-medium">Window</th>
                        <th className="py-2 font-medium">Ticks</th>
                        <th className="py-2 font-medium">Prev → Window Hash</th>
                        <th className="py-2 text-right font-medium">Queue / W</th>
                        <th className="py-2 text-right font-medium" title="Groth16 receipt over the window's 3-bit lanes">
                          Groth16 receipt
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {sealedWindows
                        .slice()
                        .reverse()
                        .map((w) => (
                          <tr
                            key={w.windowId}
                            className={!w.verificationValid ? 'bg-rose-500/10' : 'hover:bg-white/[0.02]'}
                          >
                            <td className="py-2 text-white">#{w.windowId}</td>
                            <td className="py-2 text-[#D4D4DC]">
                              {w.tickStart}..{w.tickEnd}
                            </td>
                            <td className="py-2 text-[#8E8E98]">
                              {w.prevWindowHash.slice(0, 8)} →{' '}
                              <span className={w.verificationValid ? 'text-white' : 'text-rose-400'}>
                                {w.windowHash.slice(0, 12)}
                              </span>
                            </td>
                            <td className="py-2 text-right text-[#8E8E98]">
                              {w.queueDepth}/8 · W={w.batchSizeW}
                              {w.backpressureActive ? ' (Backpressure)' : ''}
                            </td>
                            <td className="py-2 text-right">
                              <span
                                title={w.snarkNote}
                                className={
                                  w.snarkStatus === 'verified'
                                    ? 'text-emerald-400'
                                    : w.snarkStatus === 'rejected'
                                    ? 'text-rose-400'
                                    : w.snarkStatus === 'proving'
                                    ? 'text-amber-300'
                                    : 'text-[#8E8E98]'
                                }
                              >
                                {snarkStatusLabel(w)}
                              </span>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </SleekAccordion>
            </div>
          )}

          {stressMode === 'kernels' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Left: Live Wasm Parity + Freivalds + SEQ:HASH Journal */}
              <div className="wb-studio-panel space-y-4 rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5 lg:col-span-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Cpu className="h-4 w-4 text-emphasis" />
                      <h2 className="font-display text-base font-semibold text-white">
                        Rust/Wasm Parity &amp; 64-Round Freivalds Audit
                      </h2>
                    </div>
                    <p className="mt-0.5 text-xs text-[#8E8E98]">
                      Browser WebAssembly Q15 parity + O(n²) mod-2³² matrix verification (soundness ≤ 2⁻⁶⁴).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={freivaldsBusy}
                      onClick={() => void handleRunFreivalds(false)}
                      className="rounded-lg border border-white/[0.14] bg-[#111319] px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap hover:border-accent disabled:opacity-50"
                    >
                      {freivaldsBusy && !freivaldsTamper ? 'Verifying...' : 'Run 64-Round Verify'}
                    </button>
                  <button
                    type="button"
                    disabled={freivaldsBusy}
                    onClick={() => void handleRunFreivalds(true)}
                    className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    Inject 1-Bit Tamper
                  </button>
                  <StudioPanelExpandButton
                    compact
                    onClick={() => setQirModalTitle('Rust/Wasm Parity & Freivalds')}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.08] font-mono text-[11px] tabular-nums sm:grid-cols-4">
                <div className="bg-[#111319] p-3">
                  <div className="text-[#6B6B76]">Wasm Magic</div>
                  <div className="mt-1 text-white">{wasmParity?.magicHex ?? '0x314D565A'}</div>
                </div>
                <div className="bg-[#111319] p-3">
                  <div className="text-[#6B6B76]">Q15 Clamp Parity</div>
                  <div
                    className={`mt-1 ${
                      wasmParity?.clampParity ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {wasmParity?.clampParity ? 'Bit-Exact' : 'Checking'}
                  </div>
                </div>
                <div className="bg-[#111319] p-3">
                  <div className="text-[#6B6B76]">Freivalds Status</div>
                  <div
                    className={`mt-1 font-semibold ${
                      freivaldsResult?.passed ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {freivaldsResult
                      ? freivaldsResult.passed
                        ? 'VERIFIED'
                        : 'TAMPER REJECTED'
                      : '...'}
                  </div>
                </div>
                <div className="bg-[#111319] p-3">
                  <div className="text-[#6B6B76]">False-Accept Bound</div>
                  <div className="mt-1 text-white">
                    ≤ 2^{freivaldsResult?.falseAcceptBoundExp ?? -64}
                  </div>
                </div>
              </div>

              {freivaldsResult && (
                <div className="rounded border border-white/[0.06] bg-[#111319] p-3 font-mono text-[11px] text-[#D4D4DC] tabular-nums">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span>
                      Backend:{' '}
                      <strong className="text-white">
                        {freivaldsResult.backend.toUpperCase()}
                      </strong>{' '}
                      ({freivaldsResult.matrixDim}×{freivaldsResult.matrixDim} mod 2³²)
                    </span>
                    <span>
                      Matmul: {freivaldsResult.gpuTimeMs} ms · 64-Round Verify:{' '}
                      {freivaldsResult.cpuVerifyMs} ms
                    </span>
                  </div>
                  <div className="mt-1.5 truncate text-[#8E8E98]">
                    Digest: {freivaldsResult.digestHex}
                  </div>
                </div>
              )}

              {/* SEQ:HASH Tamper-Evident Journal */}
              <div className="border-t border-white/[0.08] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    <Lock className="h-3.5 w-3.5 text-emphasis" />
                    <span>SEQ:HASH Dispatch Journal ({displayedJournal.length} entries)</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className={journalCheck.valid ? 'text-emerald-400' : 'text-rose-400'}>
                      {journalCheck.valid
                        ? 'Chain Valid'
                        : `Broken at SEQ #${journalCheck.brokenAtSeq}`}
                    </span>
                    {displayedJournal.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setJournalTamperSeq((s) => (s ? null : displayedJournal[0].seq))
                        }
                        className="rounded border border-white/[0.12] px-2 py-0.5 text-[10.5px] text-[#D4D4DC] hover:text-white"
                      >
                        {journalTamperSeq ? 'Restore Hash' : 'Simulate Tamper'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-2.5 max-h-44 space-y-1.5 overflow-y-auto font-mono text-[10.5px] tabular-nums">
                  {displayedJournal
                    .slice(-6)
                    .reverse()
                    .map((entry) => (
                      <div
                        key={`${entry.seq}_${entry.entryHash}`}
                        className={`rounded border px-3 py-2 ${
                          journalTamperSeq === entry.seq
                            ? 'border-rose-500/60 bg-rose-950/25 text-rose-200'
                            : 'border-white/[0.06] bg-[#111319] text-[#D4D4DC]'
                        }`}
                      >
                        <div className="flex justify-between gap-2">
                          <span className="text-white">
                            SEQ #{entry.seq} · {entry.kind}
                          </span>
                          <span className="text-[#8E8E98]">
                            {entry.entryHash.slice(0, 16)}...
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[#8E8E98]">{entry.summary}</div>
                      </div>
                    ))}
                </div>
              </div>
            </div>

            {/* Right: Live BSD / UnifiedRH / QTS Formal Certificate Readout */}
            <div className="space-y-4 rounded-xl border border-white/[0.085] bg-[#161820] p-5 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Live Kernel Certificates (BSD · UnifiedRH · QTS)
                  </h2>
                  <p className="mt-0.5 text-xs text-[#8E8E98]">
                    Computed live from active Q15 weights, envelope decay, sealed window spans &amp; ER=EPR tile links.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setErEprFault((f) => !f)}
                  className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                    erEprFault
                      ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                      : 'border-white/[0.12] bg-[#111319] text-[#D4D4DC] hover:text-white'
                  }`}
                >
                  {erEprFault ? 'Clear Bell Fault' : 'Test ER=EPR Fault'}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.08] font-mono text-[11px] sm:grid-cols-2 tabular-nums">
                <div className="bg-[#111319] p-3">
                  <div className="text-emphasis">BSD Ivl.expIv Interval Enclosure</div>
                  <div className="mt-1 text-white">
                    [{bsdIvl.lo}, {bsdIvl.hi}]
                  </div>
                  <div className="mt-0.5 text-[#8E8E98]">
                    Exact: {bsdIvl.exact} · Valid: {bsdIvl.valid ? 'TRUE' : 'FALSE'}
                  </div>
                </div>

                <div className="bg-[#111319] p-3">
                  <div className="text-emphasis">Live Weights Gram Det &amp; Λ²</div>
                  <div className="mt-1 text-white">
                    det={gramReport.gramDet} · ‖u∧v‖²={gramReport.wedgeNormSq}
                  </div>
                  <div className="mt-0.5 text-emerald-400">
                    Cauchy-Schwarz: {gramReport.cauchySchwarzValid ? 'VALID' : 'VIOLATED'}
                  </div>
                </div>

                <div className="bg-[#111319] p-3">
                  <div className="text-emphasis">Geometric / Abc Tail Remainder</div>
                  <div className="mt-1 text-white">r^K/(1-r) = {tailReport.geometricTail}</div>
                  <div className="mt-0.5 text-[#8E8E98]">
                    Abc subpoly = {tailReport.abcSubpolyBound}
                  </div>
                </div>

                <div className="bg-[#111319] p-3">
                  <div className="text-emphasis">UnifiedRH Live Chain Cover</div>
                  {rhChain ? (
                    <>
                      <div className="mt-1 text-white">
                        Span [{rhChain.totalSpan[0]}, {rhChain.totalSpan[1]}]
                      </div>
                      <div className={rhChain.valid ? 'mt-0.5 text-emerald-400' : 'mt-0.5 text-rose-400'}>
                        Uncovered Gaps: {rhChain.gaps.length} ({rhChain.valid ? 'CONTIGUOUS' : 'GAP'})
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-[#8E94A4]">Awaiting sealed windows</div>
                      <div className="mt-0.5 text-[#6E7382]">
                        Seal live stream windows to verify contiguous cover
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div
                className={`rounded-lg border p-3.5 font-mono text-[11px] tabular-nums ${
                  erEprAudit.passed
                    ? 'border-emerald-500/35 bg-emerald-950/15'
                    : 'border-rose-500/50 bg-rose-950/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">QTS ER=EPR 64-Pair Spot Audit</span>
                  <span className={erEprAudit.passed ? 'text-emerald-400' : 'text-rose-400'}>
                    {erEprAudit.integrityPct}% ({erEprAudit.sampledPairs - erEprAudit.failedPairs}/
                    {erEprAudit.sampledPairs} pairs valid)
                  </span>
                </div>
                <div className="mt-1 text-[#A1A1AA]">
                  Worst residual: {erEprAudit.worstResidualQ15} Q15 (maxDelta={envelope.maxDeltaQ15})
                </div>
              </div>

              <div className="rounded-lg border border-white/[0.06] bg-[#111319] p-3">
                <div className="mb-2 font-mono text-[10.5px] text-[#8E8E98]">
                  GF(p) Multi-Prime Kummer Witnesses ({envelope.envelopeHash.slice(0, 12)})
                </div>
                <div className="grid grid-cols-3 gap-1.5 font-mono text-[10.5px] sm:grid-cols-6 tabular-nums">
                  {kummerWitnesses.map((kw) => (
                    <div
                      key={kw.prime}
                      className="rounded border border-white/[0.06] bg-[#0D0D12] px-2 py-1 text-center"
                    >
                      <div className="text-[#8E8E98]">p={kw.prime}</div>
                      <div className="text-white">r={kw.residue}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
          )}

          {/* Google DeepMind formal-quantum-computation & Open-Source Ecosystem Audit */}
          {stressMode === 'deepmind' && (
            <div className="wb-studio-panel space-y-5 rounded-xl border border-white/[0.085] bg-[#181A21]/92 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Google DeepMind formal-quantum-computation &amp; Ecosystem Audit
                </h2>
                <p className="mt-0.5 text-xs text-[#8E8E98]">
                  Live audit against QuantumComputation (QHL + classical variables), QuantumComputationSpecs, and open-source github.com/google-deepmind repositories.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums text-[#D4D4DC]">
                <span className="text-emerald-400">{deepmindAudit.alignedCount} Aligned</span>
                <span aria-hidden="true" className="text-[#6B6B76]">·</span>
                <span className="text-emphasis">{deepmindAudit.partialCount} Partial Port</span>
                <span aria-hidden="true" className="text-[#6B6B76]">·</span>
                <span className="text-amber-400">{deepmindAudit.advisoryCount} Advisory</span>
                <span aria-hidden="true" className="text-[#6B6B76]">·</span>
                <span className="text-white">Readiness {deepmindAudit.overallScorePct}%</span>
                <StudioPanelExpandButton
                  compact
                  onClick={() => setQirModalTitle('DeepMind FQC Ecosystem Audit')}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {deepmindAudit.fqcChecks.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-white/[0.07] bg-[#111319] p-3 font-mono text-[11px] tabular-nums"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-emphasis">{item.module}</span>
                    <span
                      className={`flex shrink-0 items-center gap-1 ${
                        item.status === 'pass' ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {item.status === 'pass' ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" />
                      )}
                      <span>{item.status === 'pass' ? 'PASS' : 'ADVISORY'}</span>
                    </span>
                  </div>
                  <div className="mt-1.5 font-sans text-xs font-medium text-white">
                    {item.check}
                  </div>
                  <div className="mt-1 text-[10.5px] leading-snug text-[#8E8E98]">
                    {item.evidence}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
              <div className="no-scrollbar flex w-full sm:w-auto flex-nowrap sm:flex-wrap items-center gap-1 overflow-x-auto rounded-lg bg-white/[0.04] p-1">
                {(
                  [
                    { id: 'all', label: `All (${DEEPMIND_ECOSYSTEM_REPOS.length})` },
                    { id: 'formal_lean', label: 'Formal / Lean 4' },
                    { id: 'quantum_physics', label: 'Quantum & Physics' },
                    { id: 'jax_neural', label: 'JAX Neural Core' },
                    { id: 'science_agents', label: 'Frontier & Agents' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDmCategory(tab.id)}
                    className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      dmCategory === tab.id
                        ? 'bg-control text-white'
                        : 'text-[#8E8E98] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B6B76]" />
                <input
                  type="text"
                  value={dmQuery}
                  onChange={(e) => setDmQuery(e.target.value)}
                  placeholder="Filter repos, stacks, or findings..."
                  className="w-full rounded-lg border border-white/[0.1] bg-[#111319] py-1.5 pl-8 pr-3 text-xs text-white placeholder-[#6B6B76] focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            <div className="max-h-[420px] overflow-auto rounded-lg border border-white/[0.08] bg-[#111319]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-[#141720]">
                  <tr className="border-b border-white/[0.08] text-[11px] text-[#8E8E98]">
                    <th className="px-4 py-2.5 font-medium">Repository</th>
                    <th className="px-3 py-2.5 font-medium">Stack &amp; Domain</th>
                    <th className="px-3 py-2.5 font-medium">Verification Standard</th>
                    <th className="px-3 py-2.5 font-medium">Audit Finding &amp; WorkBenchQ Mapping</th>
                    <th className="px-4 py-2.5 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filteredDeepmindRepos.map((item) => (
                    <tr key={item.repo} className="align-top hover:bg-white/[0.02]">
                      <td className="px-4 py-3 font-mono text-[11px]">
                        {/^https?:\/\//i.test(item.url) ? (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-white hover:text-accent"
                          >
                            <span>{item.repo.replace('google-deepmind/', '')}</span>
                            <ExternalLink className="h-3 w-3 shrink-0 text-[#8E8E98]" />
                          </a>
                        ) : (
                          <span className="font-medium text-white">
                            {item.repo.replace('google-deepmind/', '')}
                          </span>
                        )}
                        <div className="mt-0.5 text-[10.5px] text-[#6B6B76]">
                          {item.categoryLabel}
                        </div>
                      </td>
                      <td className="px-3 py-3 font-mono text-[11px] text-[#D4D4DC]">
                        {item.primaryStack}
                      </td>
                      <td className="px-3 py-3 text-[11.5px] leading-snug text-[#A1A1AA]">
                        {item.verificationStandard}
                      </td>
                      <td className="px-3 py-3 text-[11.5px] leading-snug">
                        <div className="text-white">{item.workbenchMapping}</div>
                        <div className="mt-1 text-[#8E8E98]">{item.auditFinding}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[11px] whitespace-nowrap">
                        <span
                          className={
                            item.auditStatus === 'aligned'
                              ? 'text-emerald-400'
                              : item.auditStatus === 'partial_port'
                              ? 'text-emphasis'
                              : 'text-amber-400'
                          }
                        >
                          {item.auditStatus === 'aligned'
                            ? 'Aligned'
                            : item.auditStatus === 'partial_port'
                            ? 'Partial Port'
                            : 'Advisory'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          )}
        </div>
      )}

      {activeSubTab === 'sweeps' && (
        <SweepsCliPanel
          tiles={tiles}
          envelope={envelope}
          weightsQ15={weightsQ15}
          sealedWindows={sealedWindows}
          onApplyEnvelope={(epsQ15, maxDeltaQ15, maxResyncTicks) => {
            if (onApplySweepEnvelope) {
              onApplySweepEnvelope(epsQ15, maxDeltaQ15, maxResyncTicks);
            } else {
              onUpdateEnvelope?.({ epsQ15, maxDeltaQ15, maxResyncTicks });
            }
          }}
          onApplyPreset={(key) => onApplyPreset?.(key)}
          onChangeTileCount={(count) => onChangeTileCount?.(count)}
          onExecuteBatchTicks={async (spec) => {
            await onExecuteBatchTicks?.(spec);
          }}
          onLoadTraceTiles={(loaded, label) => onLoadTraceTiles?.(loaded, label)}
          onResetTrace={() => onResetTrace?.()}
        />
      )}

      <StudioQirTelemetryModal
        open={qirModalTitle !== null}
        onClose={() => setQirModalTitle(null)}
        panelTitle={qirModalTitle ?? 'Proof, Sweeps & Stress'}
        onOpenCompiler={onOpenCompiler}
      />
    </div>
  );
};
