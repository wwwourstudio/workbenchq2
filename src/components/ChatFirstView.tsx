import React, { Suspense, memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithReload } from '../lib/chunkReload.ts';

import { LocalModelAnswer, LocalModelToggle } from './chat/LocalModelChatBits';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Command,
  Compass,
  Copy,
  Cpu,
  ExternalLink,
  FileCode2,
  FolderOpen,
  Github,
  Loader2,
  Menu,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  Square,
  Swords,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ChatAxiomAttackPrompt,
  ChatAxiomVerificationReport,
  ChatKnowledgeAttachment,
  ChatResearchCardRef,
  ChatThreadDoc,
  ChatToolTraceItem,
  ComputeBackendKind,
  ConnectedQpuNode,
  CouplingRegime,
  KnowledgeStudioStage,
  ModalityKind,
  NavTab,
  QuantumMeshDoc,
  QuantumWorkspaceDoc,
  SavedResearchReport,
  StepBatchReport,
  SubscriptionTier,
  UserProfileDoc,
  VerifiedQuantumRunDoc,
  WgpuAdapterDiagnostics,
  WikiPaperDoc,
} from '../types/workbench';
import {
  formatTokenCount,
  getTotalAvailableTokens,
  getTrialDaysRemaining,
  hasActiveMembership,
  TIER_DEFINITIONS,
  TOKEN_FEE_SCHEDULE,
} from '../config/tiers';
import { shallowEqualObject, useSimSelector } from '../store/simulationStore';
import {
  parseChatResearchRef,
  researchReportToAttachment,
  stripChatResearchRef,
  wikiPaperToAttachment,
} from '../engine/knowledgeBridge';
import { MarkdownRenderer } from './MarkdownRenderer';
import {
  ACCEPTED_UPLOAD_EXTENSIONS,
  ChatRunnableFileAttachment,
  MAX_ATTACHED_FILES,
  readLocalFilesForChat,
} from '../types/chatAttachments';
import { RotatingSearchSuggestions } from './RotatingSearchSuggestions';
import { buildApiHeaders } from '../lib/authHeaders';
import { buildJepaPreBrief } from '../engine/jepaPreBriefEngine';

const ChatWorkspacePickerModal = lazyWithReload(() =>
  import('./ChatWorkspacePickerModal').then((m) => ({ default: m.ChatWorkspacePickerModal })),
);

export interface ParsedWorkBenchAction {
  type:
    | 'auto_configure_mesh'
    | 'set_envelope'
    | 'select_preset'
    | 'navigate'
    | 'run_stress'
    | 'open_qpu_connect';
  modality?: ModalityKind;
  hardwareLabel?: string;
  nodeQubits?: number;
  activeTiles?: number;
  effectiveQubits?: number;
  regime?: CouplingRegime;
  rationale?: string;
  epsQ15?: number;
  maxDeltaQ15?: number;
  maxResyncTicks?: number;
  presetId?: string;
  tab?: NavTab;
}

export interface ChatAxiomAttackPayload {
  attackMode?: boolean;
  priorTheoremName?: string;
  priorAssumptions?: string[];
  priorNeuralIssues?: string[];
}

export interface LocalChatMessageFileSummary {
  id: string;
  name: string;
  source: 'upload' | 'github';
  repoFullName?: string;
  language: string;
  lineCount: number;
}

export interface LocalChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  action?: ParsedWorkBenchAction | null;
  axiomReport?: ChatAxiomVerificationReport;
  toolTraces?: ChatToolTraceItem[];
  verifiedRuns?: VerifiedQuantumRunDoc[];
  researchRef?: ChatResearchCardRef | null;
  attachedFiles?: LocalChatMessageFileSummary[];
  error?: boolean;
  /** Plain-language answer from the small model running on this device. `content` stays the engine answer. */
  localModel?: {
    modelId: string;
    label: string;
    text: string;
    status: 'loading' | 'streaming' | 'done' | 'error';
    detail?: string;
  };
}

interface ChatFirstViewProps {
  userProfile: UserProfileDoc | null;
  threads: ChatThreadDoc[];
  activeThreadId: string | null;
  messages: LocalChatMessage[];
  workspaces: QuantumWorkspaceDoc[];
  guestTokensUsed: number;
  guestTokenLimit: number;
  telemetryContext?: string;
  onSelectThread: (threadId: string) => Promise<void>;
  onNewThread: () => void;
  onDeleteThread: (threadId: string) => Promise<void>;
  onRenameThread?: (threadId: string, newTitle: string) => Promise<void>;
  onSendMessage: (
    text: string,
    includeTelemetry: boolean,
    thinkingMode?: 'low' | 'medium' | 'high',
    axiomAttack?: ChatAxiomAttackPayload,
    knowledgeContext?: ChatKnowledgeAttachment[],
    fileAttachments?: ChatRunnableFileAttachment[],
  ) => Promise<void>;
  onStopStreaming: () => void;
  streaming: boolean;
  onOpenAuth: (reason?: string) => void;
  onOpenPricing: () => void;
  onSaveWorkspace: (name: string) => Promise<void>;
  onRenameWorkspace?: (workspaceId: string, newName: string) => Promise<void>;
  onDeleteWorkspace?: (workspaceId: string) => Promise<void>;
  onLoadWorkspace: (ws: QuantumWorkspaceDoc) => void;
  verifiedRuns?: VerifiedQuantumRunDoc[];
  onDeleteVerifiedRun?: (runId: string) => Promise<void>;
  onNavigateTab: (tab: NavTab) => void;
  onLoadQasmToComposer?: (qasm: string, openBloch?: boolean) => void;
  fleetNodes: ConnectedQpuNode[];
  activeMesh?: QuantumMeshDoc | null;
  onOpenQpuConnect: () => void;
  onOpenMeshSync?: () => void;
  backend?: ComputeBackendKind;
  latestReport?: StepBatchReport | null;
  wgpuDiagnostics?: WgpuAdapterDiagnostics | null;
  onOpenCommandPalette: () => void;
  defaultIncludeTelemetry?: boolean;
  // Seamless Knowledge Studio integration
  wikiPapers?: WikiPaperDoc[];
  savedReports?: SavedResearchReport[];
  attachedKnowledge?: ChatKnowledgeAttachment[];
  onChangeAttachedKnowledge?: (next: ChatKnowledgeAttachment[]) => void;
  prefillDraft?: { text: string; seq: number } | null;
  onRunInlineResearch?: (prompt: string) => Promise<void>;
  onOpenKnowledgeStudio?: (opts: {
    stage?: KnowledgeStudioStage;
    reportId?: string;
    paperId?: string;
    prefillPrompt?: string;
  }) => void;
  onFormalizeToWiki?: (source: {
    title: string;
    prompt: string;
    markdown: string;
    reportId?: string;
  }) => Promise<void>;
}

const DEPTH_OPTIONS: Array<{
  id: 'low' | 'medium' | 'high';
  shortLabel: string;
  mobileLabel: string;
  costLabel: string;
}> = [
  { id: 'low', shortLabel: 'Fast', mobileLabel: 'Fast', costLabel: '150t' },
  { id: 'medium', shortLabel: 'Balanced', mobileLabel: 'Bal', costLabel: '350t' },
  { id: 'high', shortLabel: 'Deep', mobileLabel: 'Deep', costLabel: '800t' },
];

function formatRelativeTime(ms?: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/**
 * Topic-matched follow-ups. The question decides the topic: answers carry boilerplate
 * (hardware names, Lean, Q15) that would otherwise pick the same set every time.
 */
function deriveFollowupPrompts(question: string, answer: string, hasConnectedQpu: boolean): string[] {
  const fromQuestion = followupsFor(question.toLowerCase());
  if (fromQuestion) return fromQuestion;
  return followupsFor(answer.slice(0, 600).toLowerCase()) ?? genericFollowups(hasConnectedQpu);
}

function followupsFor(lower: string): string[] | null {
  if (lower.includes('cancer') || lower.includes('kras') || lower.includes('neoantigen') || lower.includes('oncology')) {
    return [
      'Design a VQE active-space circuit for KRAS G12D covalent pocket binding',
      'Model a 90-day adaptive two-drug schedule to trap resistant subclones',
      'Formulate personalized mRNA neoantigen selection as a 6-qubit QAOA workload',
    ];
  }
  if (lower.includes('superconduct') || lower.includes('battery') || lower.includes('catalyst') || lower.includes('crystal')) {
    return [
      'Compile a 4-qubit VQE Hamiltonian circuit for active-space electron correlation',
      'Map the finite-temperature phonon stability and degradation bounds',
      'Compare superconducting vs trapped-ion mesh nodes for this material simulation',
    ];
  }
  if (lower.includes('openqasm') || lower.includes('qaoa') || lower.includes('cirq') || lower.includes('circuit')) {
    return [
      'Transpile this circuit and check QIR gate-reduction speedup',
      'Estimate surface-code logical footprint at distance d=11',
      'Explain how JEPA Q15 gating cuts redundant QPU shots on this workload',
    ];
  }
  if (lower.includes('torchlean') || lower.includes('q15') || lower.includes('envelope') || lower.includes('lean')) {
    return [
      'Run the 200k Monte Carlo burst audit and check IBP margins',
      'Compare tight eps_q15=64 against throughput eps_q15=512',
      'Show how 64-round Freivalds parity locks WebGPU and CPU weights',
    ];
  }
  return null;
}

function genericFollowups(hasConnectedQpu: boolean): string[] {
  return hasConnectedQpu
    ? [
        'Tighten eps_q15 to 64 and measure projected QPU shot savings',
        'Design a concrete quantum simulation circuit for this problem',
        'Inspect mixed-vendor routing across our linked quantum mesh nodes',
      ]
    : [
        'Design a concrete VQE or QAOA circuit for this problem',
        'Break down the formal safety bounds and failure edge cases',
        'Explain how our JEPA world model predicts long-horizon system dynamics',
      ];
}

interface CounterExampleWitness {
  id: string;
  parameter: string;
  adversarialValue: string;
  failureMode: string;
  repairedBound: string;
  eliminated: boolean;
}

interface InteractiveAttackRunnerResult {
  ok: boolean;
  theoremName: string;
  isolatedLemmaName: string;
  targetKind: 'assumption' | 'neural' | 'all';
  targetSummary: string;
  statementSha256: string;
  compilerMode: 'lean4_kernel' | 'hybrid_ast_verifier';
  verified: boolean;
  sorrysIsolated: number;
  sorrysEliminated: number;
  repairIterations: number;
  counterExamples: CounterExampleWitness[];
  isolatedSorrySource: string;
  hardenedLeanSource: string;
  hardenedWitnessSource: string;
  jepaOodBeforeQ15: number;
  jepaOodAfterQ15: number;
  freivaldsPassed: boolean;
}

interface ChatAxiomVerificationPanelProps {
  report: ChatAxiomVerificationReport;
  toolTraces?: ChatToolTraceItem[];
  hasAnswer: boolean;
  isStreamingMsg: boolean;
  disabled: boolean;
  onRunAttackPrompt: (prompt: ChatAxiomAttackPrompt, report: ChatAxiomVerificationReport) => void;
}

const ChatAxiomVerificationPanel: React.FC<ChatAxiomVerificationPanelProps> = memo(
  ({ report, toolTraces = [], hasAnswer, isStreamingMsg, disabled, onRunAttackPrompt }) => {
    const [expanded, setExpanded] = useState(false);
    const [showLeanProof, setShowLeanProof] = useState(false);
    const [attackRunningKey, setAttackRunningKey] = useState<string | null>(null);
    const [attackStageLabel, setAttackStageLabel] = useState<string>('');
    const [attackError, setAttackError] = useState<string | null>(null);
    const [attackResult, setAttackResult] = useState<InteractiveAttackRunnerResult | null>(null);
    const [dischargedKeys, setDischargedKeys] = useState<Record<string, boolean>>({});
    const [showIsolatedDiff, setShowIsolatedDiff] = useState(false);

    const safeTodos = useMemo(() => (Array.isArray(report?.todos) ? report.todos : []), [report?.todos]);
    const safeAxioms = useMemo(() => (Array.isArray(report?.axioms) ? report.axioms : []), [report?.axioms]);
    const safeSorrys = useMemo(() => (Array.isArray(report?.sorrys) ? report.sorrys : []), [report?.sorrys]);
    const safeAssumptions = useMemo(
      () => (Array.isArray(report?.assumptions) ? report.assumptions : []),
      [report?.assumptions],
    );
    const safeNeuralIssues = useMemo(
      () => (Array.isArray(report?.neuralNetIssues) ? report.neuralNetIssues : []),
      [report?.neuralNetIssues],
    );
    const safeAttackPrompts = useMemo(
      () => (Array.isArray(report?.attackPrompts) ? report.attackPrompts : []),
      [report?.attackPrompts],
    );
    const safeToolTraces = useMemo(() => (Array.isArray(toolTraces) ? toolTraces : []), [toolTraces]);

    const remainingAssumptions = useMemo(
      () => safeAssumptions.filter((_, idx) => !dischargedKeys[`a_${idx}`] && !dischargedKeys.all),
      [safeAssumptions, dischargedKeys],
    );
    const remainingNeuralIssues = useMemo(
      () => safeNeuralIssues.filter((_, idx) => !dischargedKeys[`n_${idx}`] && !dischargedKeys.all),
      [safeNeuralIssues, dischargedKeys],
    );

    const isComplete = report?.phase === 'complete';
    const allDischargedInPlace =
      isComplete &&
      remainingAssumptions.length === 0 &&
      remainingNeuralIssues.length === 0 &&
      (safeAssumptions.length > 0 || safeNeuralIssues.length > 0);
    const isPerfect = report?.verdict === 'perfect_pass' || allDischargedInPlace;
    const hasAssumptions = !isPerfect && report?.verdict === 'pass_with_assumptions';
    const isPass = isPerfect || hasAssumptions;

    const totalOpenChecks = remainingAssumptions.length + remainingNeuralIssues.length;
    const activeLeanSource = attackResult?.hardenedLeanSource || report?.leanSource || '';
    const activeWitnessSource = attackResult?.hardenedWitnessSource || report?.witnessSource || '';
    const activeTheoremName = attackResult?.theoremName || report?.theoremName || 'chat_bound';
    const activeSha = attackResult?.statementSha256 || report?.statementSha256 || '';

    // Derive clean 3-stage Thinking -> Planning -> Solving progression
    const extractDone = safeTodos.some((t) => t.id === 'todo_extract' && t.status !== 'pending' && t.status !== 'creating');
    const axiomsDone = safeTodos.some((t) => t.id === 'todo_axioms' && t.status !== 'pending' && t.status !== 'creating');
    const thinkingState: 'active' | 'done' = extractDone || isComplete ? 'done' : 'active';
    const planningState: 'pending' | 'active' | 'done' =
      isComplete || axiomsDone ? 'done' : extractDone ? 'active' : 'pending';
    const solvingState: 'pending' | 'active' | 'done' =
      isComplete && hasAnswer && !isStreamingMsg
        ? 'done'
        : isComplete || axiomsDone
        ? 'active'
        : 'pending';

    const groupedPhases = useMemo(() => {
      const thinkingItems = safeTodos.filter((t) => t.id === 'todo_extract' || t.id === 'todo_assumptions');
      const planningItems = safeTodos.filter((t) => t.id === 'todo_axioms' || t.id === 'todo_witness' || t.id === 'todo_neural');
      return [
        {
          id: 'phase_thinking',
          stepLabel: '1. Thinking',
          summary: 'Decomposed problem variables and audited domain premises',
          items: thinkingItems,
        },
        {
          id: 'phase_planning',
          stepLabel: '2. Planning',
          summary: 'Planned JEPA latent rollout, Quantum Mesh routing, and Tier-1 Lean 4 proof',
          items: planningItems,
        },
        {
          id: 'phase_solving',
          stepLabel: '3. Solving',
          summary:
            safeToolTraces.length > 0
              ? `Executed ${safeToolTraces.length} Quantum Mesh solver pass${safeToolTraces.length === 1 ? '' : 'es'} and synthesized response`
              : 'Verified formal bounds and synthesized detailed natural-language solution',
          items: [],
        },
      ];
    }, [safeTodos, safeToolTraces.length]);

    const activeStageStatusText = useMemo(() => {
      if (thinkingState === 'active') return 'Analyzing problem structure & formal constraints…';
      if (planningState === 'active') return 'Planning JEPA world-model rollout & Lean 4 proof…';
      const runningTool = safeToolTraces.find((t) => t.status === 'running');
      if (runningTool) return `${runningTool.title}…`;
      if (solvingState === 'active') return 'Synthesizing detailed Quantum Mesh solution…';
      return '';
    }, [thinkingState, planningState, solvingState, safeToolTraces]);

    const runInPlaceAttack = useCallback(
      async (
        key: string,
        targetKind: 'assumption' | 'neural' | 'all',
        targetText?: string,
      ) => {
        if (attackRunningKey) return;
        setExpanded(true);
        setAttackError(null);
        setAttackRunningKey(key);
        setAttackStageLabel('Isolating open premise…');
        try {
          await new Promise((r) => setTimeout(r, 130));
          setAttackStageLabel('Generating Q15 boundary counter-examples…');
          const headers = await buildApiHeaders();
          const res = await fetch('/api/lean-attack-assumption', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              theoremName: activeTheoremName,
              targetKind,
              targetText,
              currentLeanSource: activeLeanSource,
              allAssumptions: remainingAssumptions,
              allNeuralIssues: remainingNeuralIssues,
            }),
          });
          if (!res.ok) {
            const errBody = (await res.json().catch(() => ({}))) as { error?: string };
            setAttackError(errBody.error || `Proof hardening failed (${res.status}).`);
            return;
          }
          setAttackStageLabel('Verifying CEGIS repair & NonVacuity witness…');
          const data = (await res.json()) as InteractiveAttackRunnerResult;
          setAttackResult(data);
          if (data.verified) {
            setDischargedKeys((prev) =>
              targetKind === 'all' ? { ...prev, all: true } : { ...prev, [key]: true },
            );
          }
        } catch {
          setAttackError('Unable to reach the Lean 4 hardening verifier right now.');
        } finally {
          setAttackRunningKey(null);
          setAttackStageLabel('');
        }
      },
      [
        activeLeanSource,
        activeTheoremName,
        attackRunningKey,
        remainingAssumptions,
        remainingNeuralIssues,
      ],
    );

    const isWorking = !isComplete || !hasAnswer || isStreamingMsg;

    const phases: Array<{ id: string; label: string; state: 'pending' | 'active' | 'done' }> = [
      { id: 'think', label: '1. Thinking', state: thinkingState },
      { id: 'plan', label: '2. Planning', state: planningState },
      { id: 'solve', label: '3. Solving', state: solvingState },
    ];

    return (
      <div className="mb-3.5">
        {/* Clean Single-Surface Thinking -> Planning -> Solving Strip */}
        <div
          className={`overflow-hidden rounded-xl border transition-colors duration-300 ${
            isWorking
              ? 'border-white/[0.11] bg-[#12141B]/90'
              : isPerfect
                ? 'border-emerald-400/20 bg-emerald-400/[0.04]'
                : isPass
                  ? 'border-amber-300/18 bg-[#14161E]/90'
                  : 'border-rose-400/25 bg-rose-500/[0.05]'
          }`}
        >
          {isWorking ? (
            <div className="px-3.5 py-3" role="status" aria-live="polite">
              {/* Three-step progress: each segment fills as its phase finishes. */}
              <div className="grid grid-cols-3 gap-1.5" aria-hidden="true">
                {phases.map((phase) => (
                  <div key={phase.id} className="relative h-1 overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      className={`absolute inset-y-0 left-0 rounded-full transition-[width,background-color] duration-700 ease-[cubic-bezier(.2,.8,.2,1)] ${
                        phase.state === 'done'
                          ? 'w-full bg-emerald-400'
                          : phase.state === 'active'
                            ? 'w-full bg-tint'
                            : 'w-0 bg-transparent'
                      }`}
                    />
                    {phase.state === 'active' && <div className="wb-phase-sweep absolute inset-y-0 w-1/2 rounded-full" />}
                  </div>
                ))}
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5 text-[11.5px]">
                {phases.map((phase) => (
                  <div key={phase.id} className="flex min-w-0 items-center gap-1.5">
                    {phase.state === 'done' ? (
                      <Check className="wb-pop-in h-3 w-3 shrink-0 text-emerald-400" strokeWidth={3} />
                    ) : phase.state === 'active' ? (
                      <span className="relative flex h-2 w-2 shrink-0">
                        <span className="absolute inset-0 rounded-full bg-accent-muted opacity-60 motion-safe:animate-ping" />
                        <span className="relative h-2 w-2 rounded-full bg-accent-muted" />
                      </span>
                    ) : (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/20" />
                    )}
                    <span
                      className={`truncate ${
                        phase.state === 'active'
                          ? 'font-medium text-white'
                          : phase.state === 'done'
                            ? 'text-[#B5BBC9]'
                            : 'text-[#666C7C]'
                      }`}
                    >
                      {phase.label.replace(/^\d\.\s*/, '')}
                    </span>
                  </div>
                ))}
              </div>
              {activeStageStatusText && (
                <div key={activeStageStatusText} className="wb-phase-status-fade mt-2 truncate text-[12px]">
                  <span className="wb-text-shimmer">{activeStageStatusText}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5 sm:px-2.5">
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                className="group flex min-h-[36px] min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 text-left transition-colors hover:bg-white/[0.03]"
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                    isPerfect
                      ? 'bg-emerald-400/15 text-emerald-300'
                      : isPass
                        ? 'bg-amber-300/12 text-amber-200'
                        : 'bg-rose-400/15 text-rose-300'
                  }`}
                  aria-hidden="true"
                >
                  {isPass ? <ShieldCheck className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                </span>
                <span className="flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-2.5">
                  <span className="text-[12.5px] font-semibold text-[#ECEEF3] whitespace-nowrap">
                    {isPerfect ? 'Proof checked' : isPass ? 'Proof checked, with open items' : 'Verification flagged'}
                  </span>
                  <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[11px] tabular-nums text-[#9BA3B6]">
                    <span>Lean 4</span>
                    {remainingAssumptions.length > 0 && (
                      <>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span className="text-amber-200/90">
                          {remainingAssumptions.length} assumption{remainingAssumptions.length === 1 ? '' : 's'}
                        </span>
                      </>
                    )}
                    {remainingNeuralIssues.length > 0 && (
                      <>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span className="text-[#C8D0E0]">
                          {remainingNeuralIssues.length} model check{remainingNeuralIssues.length === 1 ? '' : 's'}
                        </span>
                      </>
                    )}
                    {totalOpenChecks === 0 && isPass && (
                      <>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span className="text-emerald-300">0 open</span>
                      </>
                    )}
                    {safeToolTraces.length > 0 && (
                      <>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span>
                          {safeToolTraces.length} mesh run{safeToolTraces.length === 1 ? '' : 's'}
                        </span>
                      </>
                    )}
                  </span>
                </span>
                <ChevronDown
                  className={`ml-auto h-4 w-4 shrink-0 text-[#7D8394] transition-transform duration-300 group-hover:text-white ${
                    expanded ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {totalOpenChecks > 0 && (
                <button
                  type="button"
                  disabled={Boolean(attackRunningKey)}
                  onClick={() => void runInPlaceAttack('all', 'all')}
                  title="Try to remove the open assumptions by finding counter-examples and repairing the proof"
                  className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-line-strong bg-tint px-2.5 text-[11.5px] font-medium text-emphasis whitespace-nowrap transition-colors hover:border-accent/60 hover:bg-accent/20 hover:text-white disabled:opacity-50"
                >
                  {attackRunningKey === 'all' ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Swords className="h-3 w-3" />
                  )}
                  <span>{attackRunningKey === 'all' ? 'Hardening…' : 'Harden proof'}</span>
                </button>
              )}
            </div>
          )}

          {/* Expandable Step-by-Step Thinking -> Planning -> Solving & Lean 4 Proof Drawer */}
          {expanded && isComplete && (
            <div className="wb-axiom-slide-in space-y-3 border-t border-white/[0.07] bg-[#0D0F14] px-3 py-3 text-[12px]">
              {/* Quiet Unboxed Formal Audit Line + Proof Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9096A6]">
                <div className="flex flex-wrap items-center gap-1.5 font-mono tabular-nums">
                  <span className="text-emerald-300">
                    {safeAxioms.length > 0 ? safeAxioms.join(', ') : 'Tier-1'}
                  </span>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <span>{safeSorrys.length} sorrys</span>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <span className={remainingAssumptions.length === 0 ? 'text-emerald-300' : 'text-amber-300'}>
                    {remainingAssumptions.length} assumptions
                  </span>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <span className={remainingNeuralIssues.length === 0 ? 'text-emerald-300' : 'text-[#ff7a3d]'}>
                    {remainingNeuralIssues.length === 0 ? 'Freivalds PASS' : `${remainingNeuralIssues.length} JEPA check`}
                  </span>
                  {activeSha && (
                    <>
                      <span aria-hidden="true" className="text-white/20">·</span>
                      <span>{activeSha.slice(0, 8)}</span>
                    </>
                  )}
                </div>

                {activeLeanSource && (
                  <button
                    type="button"
                    onClick={() => setShowLeanProof((v) => !v)}
                    className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-[#14161D] px-2 py-0.5 font-mono text-[10.5px] text-[#C6CAD6] transition-colors hover:border-white/25 hover:text-white"
                  >
                    <Code2 className="h-3 w-3 text-[#C8D0E0]" />
                    <span>{showLeanProof ? 'Hide Lean' : 'View Lean'}</span>
                  </button>
                )}
              </div>

              {/* Clean 3-Stage Thinking -> Planning -> Solving Breakdown */}
              <div className="space-y-2">
                {groupedPhases.map((phaseGroup, gIdx) => (
                  <div
                    key={phaseGroup.id}
                    style={{ animationDelay: `${gIdx * 45}ms` }}
                    className="wb-axiom-slide-in rounded-md border border-white/[0.06] bg-[#11131A] px-2.5 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[11.5px] font-medium text-white">
                        <span className="wb-green-dot-pulse h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        <span>{phaseGroup.stepLabel}</span>
                      </div>
                      <span className="truncate text-[10.5px] text-[#7D8394]">
                        {phaseGroup.summary}
                      </span>
                    </div>

                    {phaseGroup.items.length > 0 && (
                      <div className="mt-1.5 space-y-1 border-t border-white/[0.05] pt-1.5">
                        {phaseGroup.items.map((item) => {
                          const stepDischarged =
                            allDischargedInPlace && (item.id === 'todo_assumptions' || item.id === 'todo_neural');
                          const effectiveStatus = stepDischarged ? 'repaired' : item.status;
                          return (
                            <div
                              key={item.id}
                              className="flex items-start justify-between gap-2 text-[11px]"
                            >
                              <div className="flex min-w-0 items-start gap-2">
                                <span className="mt-1 flex h-2.5 w-2.5 shrink-0 items-center justify-center">
                                  {effectiveStatus === 'flagged' ? (
                                    <AlertTriangle className="h-2.5 w-2.5 text-amber-400" />
                                  ) : (
                                    <Check className="h-2.5 w-2.5 text-emerald-400" />
                                  )}
                                </span>
                                <span className={effectiveStatus === 'flagged' ? 'text-amber-100/90' : 'text-[#C8CDD9]'}>
                                  {stepDischarged
                                    ? item.id === 'todo_assumptions'
                                      ? 'Discharged all assumptions & sorrys via counter-example attack'
                                      : 'Resolved JEPA neural-net drift · Freivalds 64-rd PASS'
                                    : item.title}
                                </span>
                              </div>
                              <span className="hidden sm:inline shrink-0 max-w-[130px] truncate font-mono text-[10px] text-[#787F90]">
                                {item.leanSymbol}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Mesh Tool Traces (if any ran) */}
              {safeToolTraces.length > 0 && (
                <div className="space-y-1">
                  {safeToolTraces.map((trace) => (
                    <div
                      key={trace.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-[#11131A] px-2.5 py-1.5 font-mono text-[10.5px]"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Check className="h-3 w-3 shrink-0 text-emerald-400" />
                        <span className="truncate text-[#E6E8F0]">{trace.title}</span>
                      </div>
                      <span className="truncate text-[#8C919F]">{trace.detail}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Interactive Assumption & JEPA Counter-Example Attack List */}
              {(safeAssumptions.length > 0 || safeNeuralIssues.length > 0) && (
                <div className="space-y-1.5">
                  {safeAssumptions.map((assumption, idx) => {
                    const key = `a_${idx}`;
                    const solved = Boolean(dischargedKeys[key] || dischargedKeys.all);
                    const running = attackRunningKey === key;
                    return (
                      <div
                        key={key}
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 rounded-md border px-2.5 py-1.5 text-[11.5px] ${
                          solved
                            ? 'border-emerald-500/20 bg-emerald-500/[0.04]'
                            : 'border-white/[0.08] bg-[#11131A]'
                        }`}
                      >
                        <div className="flex min-w-0 items-start gap-2">
                          <span
                            className={`mt-0.5 shrink-0 font-mono text-[9.5px] uppercase ${
                              solved ? 'text-emerald-300' : 'text-amber-300'
                            }`}
                          >
                            {solved ? 'Proved' : 'Premise'}
                          </span>
                          <span
                            className={`min-w-0 break-words leading-snug ${
                              solved ? 'text-[#7F8699] line-through' : 'text-[#DCE0EC]'
                            }`}
                          >
                            {assumption}
                          </span>
                        </div>
                        {!solved && (
                          <button
                            type="button"
                            disabled={Boolean(attackRunningKey)}
                            onClick={() => void runInPlaceAttack(key, 'assumption', assumption)}
                            className="inline-flex shrink-0 items-center justify-center gap-1 rounded border border-line-strong bg-tint px-2 py-1 font-mono text-[10.5px] font-medium text-emphasis whitespace-nowrap transition-colors hover:bg-accent hover:text-white disabled:opacity-50"
                          >
                            {running ? <Loader2 className="h-3 w-3 animate-spin" /> : <Swords className="h-3 w-3" />}
                            <span>{running ? 'Attacking…' : 'Isolate & Attack'}</span>
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {safeNeuralIssues.map((issue, idx) => {
                    const key = `n_${idx}`;
                    const solved = Boolean(dischargedKeys[key] || dischargedKeys.all);
                    const running = attackRunningKey === key;
                    return (
                      <div
                        key={key}
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 rounded-md border px-2.5 py-1.5 text-[11.5px] ${
                          solved
                            ? 'border-emerald-500/20 bg-emerald-500/[0.04]'
                            : 'border-white/[0.08] bg-[#11131A]'
                        }`}
                      >
                        <div className="flex min-w-0 items-start gap-2">
                          <span
                            className={`mt-0.5 shrink-0 font-mono text-[9.5px] uppercase ${
                              solved ? 'text-emerald-300' : 'text-[#ff7a3d]'
                            }`}
                          >
                            {solved ? 'Locked' : 'JEPA'}
                          </span>
                          <span
                            className={`min-w-0 break-words leading-snug ${
                              solved ? 'text-[#7F8699] line-through' : 'text-[#DCE0EC]'
                            }`}
                          >
                            {issue}
                          </span>
                        </div>
                        {!solved && (
                          <button
                            type="button"
                            disabled={Boolean(attackRunningKey)}
                            onClick={() => void runInPlaceAttack(key, 'neural', issue)}
                            className="inline-flex shrink-0 items-center justify-center gap-1 rounded border border-[#ff4d00]/35 bg-[#ff4d00]/12 px-2 py-1 font-mono text-[10.5px] font-medium text-[#ff9a68] whitespace-nowrap transition-colors hover:bg-[#ff4d00]/24 hover:text-white disabled:opacity-50"
                          >
                            {running ? <Loader2 className="h-3 w-3 animate-spin" /> : <Swords className="h-3 w-3" />}
                            <span>{running ? 'Testing…' : 'Test OOD'}</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Live Attack Progress */}
              {attackRunningKey && (
                <div className="wb-axiom-slide-in flex items-center gap-2 rounded-md border border-line-strong bg-tint px-2.5 py-1.5 font-mono text-[11px] text-[#E7BBA3]">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emphasis" />
                  <span className="truncate">{attackStageLabel || 'Running counter-example search…'}</span>
                </div>
              )}

              {attackError && (
                <div className="wb-axiom-slide-in flex items-center justify-between gap-2 rounded-md border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
                  <span className="min-w-0 break-words">{attackError}</span>
                  <button
                    type="button"
                    onClick={() => setAttackError(null)}
                    className="shrink-0 text-rose-300 hover:text-white"
                    aria-label="Dismiss error"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Counter-Example Attack Output */}
              {attackResult && (
                <div className="wb-axiom-slide-in rounded-md border border-emerald-500/25 bg-[#0A0C10] p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-[11px] font-medium text-emerald-300">
                      <span className="wb-green-dot-pulse h-2 w-2 rounded-full bg-emerald-400" />
                      <span>
                        Eliminated {attackResult.counterExamples?.length ?? 0} counter-example
                        {(attackResult.counterExamples?.length ?? 0) === 1 ? '' : 's'} · 0 sorrys
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums text-[#8F96A8]">
                      <span>OOD {attackResult.jepaOodBeforeQ15}→{attackResult.jepaOodAfterQ15} Q15</span>
                      <button
                        type="button"
                        onClick={() => setShowIsolatedDiff((v) => !v)}
                        className="text-[#ff7a3d] hover:text-white"
                      >
                        {showIsolatedDiff ? 'Hide diff' : 'Inspect diff'}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    {(attackResult.counterExamples ?? []).map((cx) => (
                      <div
                        key={cx.id}
                        className="rounded border border-white/[0.06] bg-[#12151D] px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10.5px]">
                          <span className="text-white">
                            {cx.parameter} = <span className="text-rose-300">{cx.adversarialValue}</span>
                          </span>
                          <span className="text-emerald-300">Eliminated</span>
                        </div>
                        <div className="mt-0.5 text-[#9AA0B2]">{cx.failureMode}</div>
                        <div className="mt-0.5 font-mono text-[10px] text-emerald-300/90">
                          Repaired: {cx.repairedBound}
                        </div>
                      </div>
                    ))}
                  </div>
                  {showIsolatedDiff && (
                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                      <div className="min-w-0">
                        <div className="mb-1 font-mono text-[10px] text-rose-300">
                          Isolated sorry ({attackResult.isolatedLemmaName})
                        </div>
                        <pre className="overflow-x-auto rounded border border-rose-500/20 bg-[#140E11] p-2 font-mono text-[10.5px] text-rose-200/90">
                          {attackResult.isolatedSorrySource}
                        </pre>
                      </div>
                      <div className="min-w-0">
                        <div className="mb-1 font-mono text-[10px] text-emerald-300">
                          Hardened Tier-1 proof ({attackResult.theoremName})
                        </div>
                        <pre className="overflow-x-auto rounded border border-emerald-500/20 bg-[#0D1512] p-2 font-mono text-[10.5px] text-emerald-200/95">
                          {attackResult.hardenedLeanSource}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Lean 4 Source Code Viewer */}
              {showLeanProof && activeLeanSource && (
                <div className="wb-axiom-slide-in space-y-2">
                  <pre className="overflow-x-auto rounded-md border border-white/[0.07] bg-[#090B10] p-2.5 font-mono text-[11px] leading-relaxed text-[#D8DCE8]">
                    {activeLeanSource}
                  </pre>
                  {activeWitnessSource && (
                    <pre className="overflow-x-auto rounded-md border border-white/[0.07] bg-[#090B10] p-2.5 font-mono text-[11px] leading-relaxed text-[#A8B0C2]">
                      {activeWitnessSource}
                    </pre>
                  )}
                </div>
              )}

              {/* Quiet Secondary Follow-up Audit Links (inside expanded drawer only) */}
              {safeAttackPrompts.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.06] pt-2 text-[11px]">
                  {safeAttackPrompts.map((ap) => (
                    <button
                      key={ap.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => onRunAttackPrompt(ap, report)}
                      className="inline-flex items-center gap-1 text-[#9AA0B2] transition-colors hover:text-white disabled:opacity-50"
                    >
                      {ap.kind === 'attack_all' ? (
                        <ShieldCheck className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Search className="h-3 w-3 text-emphasis" />
                      )}
                      <span>{ap.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  },
);
ChatAxiomVerificationPanel.displayName = 'ChatAxiomVerificationPanel';

interface ChatMessageRowProps {
  msg: LocalChatMessage;
  isLatestMessage: boolean;
  precedingUserPrompt: string | null;
  isCopied: boolean;
  streaming: boolean;
  hasSignedInProfile: boolean;
  hasConnectedQpu: boolean;
  onCopy: (id: string, cleanContent: string) => void;
  onRetryPrompt: (prompt: string) => void;
  onRunAttackPrompt: (prompt: ChatAxiomAttackPrompt, report: ChatAxiomVerificationReport) => void;
  onEditUserPrompt: (prompt: string) => void;
  onOpenQpuConnect: () => void;
  onNavigateTab: (tab: NavTab) => void;
  onLoadQasmToComposer?: (qasm: string, openBloch?: boolean) => void;
  onRunInlineResearch?: (prompt: string) => Promise<void>;
  onOpenKnowledgeStudio?: (opts: {
    stage?: KnowledgeStudioStage;
    reportId?: string;
    paperId?: string;
    prefillPrompt?: string;
  }) => void;
  onFormalizeToWiki?: (source: {
    title: string;
    prompt: string;
    markdown: string;
    reportId?: string;
  }) => Promise<void>;
}

/** While a reply streams, close a half-received ``` block so it renders as code, not raw backticks. */
function closeOpenFences(markdown: string): string {
  const fences = markdown.match(/^```/gm)?.length ?? 0;
  return fences % 2 === 1 ? `${markdown}\n\`\`\`` : markdown;
}

const ChatMessageRow: React.FC<ChatMessageRowProps> = memo(
  ({
    msg,
    isLatestMessage,
    precedingUserPrompt,
    isCopied,
    streaming,
    hasSignedInProfile,
    hasConnectedQpu,
    onCopy,
    onRetryPrompt,
    onRunAttackPrompt,
    onEditUserPrompt,
    onOpenQpuConnect,
    onNavigateTab,
    onLoadQasmToComposer,
    onRunInlineResearch,
    onOpenKnowledgeStudio,
    onFormalizeToWiki,
  }) => {
    const [formalizing, setFormalizing] = useState(false);

    const parsedResearchRef = useMemo(
      () => msg.researchRef ?? parseChatResearchRef(msg.content ?? ''),
      [msg.researchRef, msg.content],
    );

    const cleanMarkdown = useMemo(
      () =>
        stripChatResearchRef(
          (msg.content ?? '').replace(/\[\[WB_ACTION:[\s\S]*?\]\]/g, ''),
        ).trim(),
      [msg.content],
    );

    if (msg.role === 'user') {
      return (
        <div className="wb-chat-msg-enter group flex flex-col items-end">
          {msg.attachedFiles && msg.attachedFiles.length > 0 && (
            <div className="mb-1.5 flex max-w-[92%] flex-wrap justify-end gap-1.5 sm:max-w-[82%]">
              {msg.attachedFiles.map((file) => (
                <span
                  key={file.id}
                  className="inline-flex max-w-[220px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#141720] px-2.5 py-1 font-mono text-[11px] text-[#C6CBD8]"
                >
                  {file.source === 'github' ? (
                    <Github className="h-3 w-3 shrink-0 text-[#989EAE]" />
                  ) : (
                    <FileCode2 className="h-3 w-3 shrink-0 text-emphasis" />
                  )}
                  <span className="truncate">{file.name}</span>
                  <span className="shrink-0 text-[10px] text-[#787D8C]">{file.lineCount}L</span>
                </span>
              ))}
            </div>
          )}
          <div className="max-w-[92%] sm:max-w-[78%] rounded-2xl rounded-tr-sm border border-white/[0.09] bg-[#1A1D26] px-4 py-2.5 text-[14px] sm:text-[15px] leading-relaxed text-[#F5F7FC] break-words shadow-[0_8px_24px_-16px_rgba(3,5,10,0.85)]">
            {msg.content}
          </div>
          {!streaming && (
            <button
              type="button"
              onClick={() => onEditUserPrompt(msg.content)}
              className="mt-1 flex min-h-[30px] sm:min-h-0 items-center gap-1 rounded px-2 py-0.5 font-mono text-[10.5px] text-[#787D8C] opacity-75 transition-opacity hover:text-white lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100"
              title="Edit in composer"
            >
              <Pencil className="h-3 w-3" />
              <span>Edit</span>
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="wb-chat-msg-enter flex flex-col items-start">
        <div className="w-full min-w-0">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[11.5px] font-medium text-[#C9CDD8]">
              <span
                aria-hidden="true"
                className={`flex h-5 w-5 items-center justify-center rounded-md bg-gradient-to-br from-accent-muted to-accent-muted text-white shadow-[0_0_0_1px_rgba(255,255,255,0.08)] ${
                  streaming && isLatestMessage ? 'wb-mark-breathe' : ''
                }`}
              >
                <Sparkles className="h-3 w-3" />
              </span>
              JEPA Quantum Mesh
            </span>
          </div>

          <div
            className={`p-3.5 sm:p-5 text-[14px] sm:text-[14.5px] ${
              msg.error
                ? 'rounded-2xl border border-rose-500/40 bg-[#241217] text-rose-200'
                : streaming && isLatestMessage
                  ? 'wb-chat-box wb-chat-box--thinking text-[#E8EAF0]'
                  : 'wb-chat-reply-glass text-[#E8EAF0]'
            }`}
          >
            {streaming && isLatestMessage && !msg.error && (
              <div aria-hidden="true" className="wb-chat-ambient">
                <div className="wb-chat-blur-a" />
                <div className="wb-chat-blur-b" />
                <div className="wb-chat-blur-c" />
              </div>
            )}
            <div className="relative z-10">
            {/* Clean Collapsible Thinking -> Planning -> Solving & Lean 4 Verification Bar */}
            {msg.axiomReport && !msg.error && (
              <ChatAxiomVerificationPanel
                report={msg.axiomReport}
                toolTraces={msg.toolTraces}
                hasAnswer={Boolean(cleanMarkdown)}
                isStreamingMsg={streaming && isLatestMessage}
                disabled={streaming}
                onRunAttackPrompt={onRunAttackPrompt}
              />
            )}

            {/* Standalone tool traces only if no axiomReport exists */}
            {!msg.axiomReport && msg.toolTraces && msg.toolTraces.length > 0 && (
              <div className="mb-3 space-y-1.5 border-b border-white/[0.07] pb-3">
                {msg.toolTraces.map((trace) => (
                  <div
                    key={trace.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#111319] px-2.5 py-1.5 font-mono text-[11px]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {trace.status === 'running' ? (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-emphasis" />
                      ) : trace.status === 'error' ? (
                        <X className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                      ) : (
                        <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      )}
                      <span className="truncate font-medium text-white">{trace.title}</span>
                    </div>
                    <span className="truncate text-[10.5px] text-[#8C919F]">{trace.detail}</span>
                  </div>
                ))}
              </div>
            )}

            {msg.localModel && !msg.error && (
              <LocalModelAnswer
                local={msg.localModel}
                renderMarkdown={(md) => (
                  <div className="wb-chat-prose-fade w-full">
                    <MarkdownRenderer markdown={closeOpenFences(md)} onLoadQasmToComposer={onLoadQasmToComposer} />
                  </div>
                )}
              />
            )}

            {cleanMarkdown && msg.localModel && !msg.error ? (
              <details className="group" open={msg.localModel.status === 'error'}>
                <summary className="cursor-pointer select-none font-mono text-[10.5px] text-[#8C919F] hover:text-white">
                  Engine answer (verifier record)
                </summary>
                <div className="wb-chat-prose-fade mt-2 w-full">
                  <MarkdownRenderer markdown={cleanMarkdown} onLoadQasmToComposer={onLoadQasmToComposer} />
                </div>
              </details>
            ) : cleanMarkdown ? (
              <div className="wb-chat-prose-fade w-full">
                <MarkdownRenderer
                  markdown={
                    streaming && isLatestMessage ? closeOpenFences(cleanMarkdown) : cleanMarkdown
                  }
                  onLoadQasmToComposer={onLoadQasmToComposer}
                />
                {streaming && isLatestMessage && (
                  <span aria-hidden="true" className="wb-stream-cursor" />
                )}
              </div>
            ) : !msg.axiomReport ? (
              <div className="wb-phase-status-fade flex items-center gap-2 text-[13px] text-[#8C919F]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emphasis" />
                <span>Thinking, planning, and solving…</span>
              </div>
            ) : null}

            {msg.verifiedRuns && msg.verifiedRuns.length > 0 && (
              <div className="mt-3 space-y-2 border-t border-white/[0.07] pt-3">
                {msg.verifiedRuns.map((run) => (
                  <div
                    key={run.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2 font-mono text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-emerald-300">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                        <span className="font-semibold text-white">{run.label}</span>
                        <span className="text-[10px] text-emerald-300/90">Saved to Memory</span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-[#9A9AA6] tabular-nums">
                        {run.backendId} · {run.numQubits}Q · {run.mitigatedFidelityPct}% fid · -{run.latencyReductionPct}% lat · ⟨Z⟩={(Number(run.expectationZ) || 0).toFixed(3)} · |{run.topBitstring}⟩
                      </div>
                    </div>
                    {onLoadQasmToComposer && (
                      <button
                        type="button"
                        onClick={() => {
                          onLoadQasmToComposer(run.qasmSource, true);
                          onNavigateTab('compiler');
                        }}
                        className="shrink-0 rounded-md border border-white/15 bg-[#111319] px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:border-accent/60 hover:text-accent"
                      >
                        Load in Compiler
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {msg.error && precedingUserPrompt && !streaming && (
              <div className="mt-3 flex items-center justify-end border-t border-rose-500/25 pt-2.5">
                <button
                  type="button"
                  onClick={() => onRetryPrompt(precedingUserPrompt)}
                  className="flex items-center gap-1.5 rounded-md bg-control px-3 py-1.5 text-xs font-medium text-white hover:bg-accent"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Retry Prompt</span>
                </button>
              </div>
            )}

            {msg.action && msg.action.type === 'auto_configure_mesh' ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5 text-[11.5px]">
                <span className="flex min-w-0 items-center gap-2 font-mono text-[11px] text-emerald-300/95">
                  <span className="wb-green-dot-pulse h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                  <span className="truncate">
                    JEPA tuned {msg.action.hardwareLabel || msg.action.modality} ×{' '}
                    {msg.action.activeTiles ?? 128} tiles
                    {msg.action.effectiveQubits
                      ? ` (${msg.action.effectiveQubits.toLocaleString()}Q eff.)`
                      : ''}
                    {typeof msg.action.epsQ15 === 'number' ? ` · eps ${msg.action.epsQ15}` : ''}
                  </span>
                </span>
                {hasSignedInProfile && msg.action.tab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab(msg.action!.tab!)}
                    className="shrink-0 font-mono text-[10.5px] text-[#9AA0B2] transition-colors hover:text-white"
                  >
                    Inspect mesh →
                  </button>
                )}
              </div>
            ) : (
              msg.action &&
              hasSignedInProfile && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
                  <span className="flex items-center gap-1.5 font-mono text-[11px] text-emerald-400">
                    <Activity className="h-3.5 w-3.5" />
                    {msg.action.type === 'open_qpu_connect' || !hasConnectedQpu
                      ? 'Ready to configure QPU bridge'
                      : 'Applied to live workspace'}
                  </span>
                  {msg.action.type === 'open_qpu_connect' || !hasConnectedQpu ? (
                    <button
                      type="button"
                      onClick={onOpenQpuConnect}
                      className="rounded-lg bg-control px-3 py-1.5 text-[11.5px] font-medium text-white hover:bg-accent"
                    >
                      Link QPU
                    </button>
                  ) : (
                    msg.action.tab && (
                      <button
                        type="button"
                        onClick={() => onNavigateTab(msg.action!.tab!)}
                        className="rounded-lg border border-white/[0.12] bg-[#111319] px-2.5 py-1 text-[11px] font-medium text-[#D4D8E4] hover:border-white/25 hover:text-white"
                      >
                        Inspect in {msg.action.tab}
                      </button>
                    )
                  )}
                </div>
              )
            )}
            {/* Inline Deep Research Card (persisted via [[WB_RESEARCH_REF:...]]) */}
            {parsedResearchRef && (
              <div className="mt-3 rounded-lg border border-white/[0.1] bg-[#111319] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {parsedResearchRef.status === 'running' ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emphasis" />
                    ) : (
                      <Compass className="h-3.5 w-3.5 shrink-0 text-emphasis" />
                    )}
                    <span className="truncate text-[12.5px] font-semibold text-white">
                      {parsedResearchRef.title}
                    </span>
                  </div>
                  <span className="font-mono text-[10.5px] text-[#8C919F] tabular-nums whitespace-nowrap">
                    {parsedResearchRef.status === 'running'
                      ? 'Synthesizing…'
                      : parsedResearchRef.publishedPaperId
                      ? 'Published to Wiki'
                      : `${parsedResearchRef.citationsCount} citations`}
                  </span>
                </div>
                {parsedResearchRef.theoremName && (
                  <div className="mt-1 font-mono text-[11px] text-[#D8DCE8]">
                    Theorem: {parsedResearchRef.theoremName}
                  </div>
                )}
                {parsedResearchRef.summaryExcerpt && (
                  <p className="mt-1.5 text-[12px] leading-relaxed text-[#B6BCCB]">
                    {parsedResearchRef.summaryExcerpt}
                  </p>
                )}
                {parsedResearchRef.status === 'completed' && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-2.5">
                    {onOpenKnowledgeStudio && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenKnowledgeStudio({
                            stage: parsedResearchRef.publishedPaperId ? 'article' : 'research',
                            reportId: parsedResearchRef.reportId,
                            paperId: parsedResearchRef.publishedPaperId,
                          })
                        }
                        className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#181B24] px-2.5 text-[11.5px] font-medium text-white whitespace-nowrap hover:border-accent/60"
                      >
                        <ExternalLink className="h-3 w-3 text-emphasis" />
                        <span>
                          {parsedResearchRef.publishedPaperId
                            ? 'Open Verified Wiki Article'
                            : 'Open in Knowledge Studio'}
                        </span>
                      </button>
                    )}
                    {!parsedResearchRef.publishedPaperId && onFormalizeToWiki && (
                      <button
                        type="button"
                        disabled={formalizing}
                        onClick={async () => {
                          setFormalizing(true);
                          try {
                            await onFormalizeToWiki({
                              title: parsedResearchRef.title,
                              prompt: parsedResearchRef.prompt,
                              markdown: cleanMarkdown || parsedResearchRef.summaryExcerpt,
                              reportId: parsedResearchRef.reportId,
                            });
                          } finally {
                            setFormalizing(false);
                          }
                        }}
                        className="flex h-8 items-center gap-1.5 rounded-lg bg-control px-3 text-[11.5px] font-medium text-white whitespace-nowrap hover:bg-accent disabled:opacity-50"
                      >
                        {formalizing ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <ShieldCheck className="h-3 w-3" />
                        )}
                        <span>{formalizing ? 'Verifying…' : 'Verify & Publish to Wiki'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            </div>
          </div>

          {/* Post Footer Actions: Deep Research, Formalize to Wiki, Regenerate & Copy */}
          {((precedingUserPrompt && !streaming && (msg.content || msg.error)) ||
            (cleanMarkdown && !msg.error)) && (
            <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1 px-0.5">
              {cleanMarkdown && !msg.error && !streaming && onRunInlineResearch && (
                <button
                  type="button"
                  onClick={() =>
                    void onRunInlineResearch(
                      precedingUserPrompt
                        ? `Deep technical research and formal verification for: ${precedingUserPrompt}`
                        : `Deep technical research on: ${cleanMarkdown.slice(0, 180)}`,
                    )
                  }
                  className="flex min-h-[30px] sm:min-h-0 items-center gap-1 rounded-md px-2 py-1 font-mono text-[11px] text-[#8E8E98] whitespace-nowrap transition-colors hover:bg-white/[0.05] hover:text-accent"
                  title="Run Deep Research from this answer"
                >
                  <Compass className="h-3 w-3" />
                  <span>Deep Research</span>
                </button>
              )}
              {cleanMarkdown && !msg.error && !streaming && onFormalizeToWiki && !parsedResearchRef && (
                <button
                  type="button"
                  disabled={formalizing}
                  onClick={async () => {
                    setFormalizing(true);
                    try {
                      await onFormalizeToWiki({
                        title: (precedingUserPrompt || 'Chat Formal Verification Study').slice(0, 140),
                        prompt: precedingUserPrompt || 'Chat formalization',
                        markdown: cleanMarkdown,
                      });
                    } finally {
                      setFormalizing(false);
                    }
                  }}
                  className="flex min-h-[30px] sm:min-h-0 items-center gap-1 rounded-md px-2 py-1 font-mono text-[11px] text-[#8E8E98] whitespace-nowrap transition-colors hover:bg-white/[0.05] hover:text-emerald-400 disabled:opacity-50"
                  title="Lean 4 verify and publish to Knowledge Studio Wiki"
                >
                  {formalizing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <BookOpen className="h-3 w-3" />
                  )}
                  <span>{formalizing ? 'Verifying…' : 'Formalize to Wiki'}</span>
                </button>
              )}
              {precedingUserPrompt && !streaming && (msg.content || msg.error) && (
                <button
                  type="button"
                  onClick={() => onRetryPrompt(precedingUserPrompt)}
                  className="flex min-h-[30px] sm:min-h-0 items-center gap-1 rounded-md px-2 py-1 font-mono text-[11px] text-[#8E8E98] whitespace-nowrap transition-colors hover:bg-white/[0.05] hover:text-white"
                  title={msg.error ? 'Retry failed prompt' : 'Regenerate response'}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>{msg.error ? 'Retry' : 'Regenerate'}</span>
                </button>
              )}
              {cleanMarkdown && !msg.error && (
                <button
                  type="button"
                  onClick={() => onCopy(msg.id, cleanMarkdown)}
                  className="flex min-h-[30px] sm:min-h-0 items-center gap-1 rounded-md px-2 py-1 font-mono text-[11px] text-[#8E8E98] whitespace-nowrap transition-colors hover:bg-white/[0.05] hover:text-white"
                >
                  {isCopied ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{isCopied ? 'Copied' : 'Copy'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  },
);

ChatMessageRow.displayName = 'ChatMessageRow';

export const ChatFirstView: React.FC<ChatFirstViewProps> = ({
  userProfile,
  threads,
  activeThreadId,
  messages,
  workspaces,
  guestTokensUsed,
  guestTokenLimit,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  onRenameThread,
  onSendMessage,
  onStopStreaming,
  streaming,
  onOpenAuth,
  onOpenPricing,
  onSaveWorkspace,
  onRenameWorkspace,
  onDeleteWorkspace,
  onLoadWorkspace,
  verifiedRuns = [],
  onDeleteVerifiedRun,
  onNavigateTab,
  onLoadQasmToComposer,
  fleetNodes,
  activeMesh,
  onOpenQpuConnect,
  onOpenCommandPalette,
  defaultIncludeTelemetry = true,
  wikiPapers = [],
  savedReports = [],
  attachedKnowledge = [],
  onChangeAttachedKnowledge,
  prefillDraft,
  onRunInlineResearch,
  onOpenKnowledgeStudio,
  onFormalizeToWiki,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [input, setInput] = useState('');
  const [includeTelemetry, setIncludeTelemetry] = useState(defaultIncludeTelemetry);
  const [thinkingMode, setThinkingMode] = useState<'low' | 'medium' | 'high'>('medium');
  const [composerMode, setComposerMode] = useState<'chat' | 'research'>('chat');
  const [citePickerOpen, setCitePickerOpen] = useState(false);
  const [citeQuery, setCiteQuery] = useState('');
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [settingsPopoverOpen, setSettingsPopoverOpen] = useState(false);
  const [workspacePickerOpen, setWorkspacePickerOpen] = useState(false);
  const [workspacePickerMounted, setWorkspacePickerMounted] = useState(false);
  if (workspacePickerOpen && !workspacePickerMounted) setWorkspacePickerMounted(true);
  const [workspacePickerTab, setWorkspacePickerTab] = useState<'upload' | 'github'>('github');
  const [attachedFiles, setAttachedFiles] = useState<ChatRunnableFileAttachment[]>([]);
  const [composerDragOver, setComposerDragOver] = useState(false);
  const [jepaEnrichEnabled, setJepaEnrichEnabled] = useState(false);
  const [fileUploadNotice, setFileUploadNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [wsName, setWsName] = useState('');
  const [savingWs, setSavingWs] = useState(false);
  const [threadQuery, setThreadQuery] = useState('');
  const [showAllWorkspaces, setShowAllWorkspaces] = useState(false);
  const [showAllMemory, setShowAllMemory] = useState(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  // Inline rename states (header conversation title, sidebar conversation row, saved workspace row)
  const [editingHeaderTitle, setEditingHeaderTitle] = useState(false);
  const [headerTitleDraft, setHeaderTitleDraft] = useState('');
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [threadTitleDraft, setThreadTitleDraft] = useState('');
  const [editingWorkspaceId, setEditingWorkspaceId] = useState<string | null>(null);
  const [workspaceNameDraft, setWorkspaceNameDraft] = useState('');
  const [renamingBusy, setRenamingBusy] = useState(false);
  const skipBlurCommitRef = useRef(false);
  const citePopoverRef = useRef<HTMLDivElement | null>(null);
  const attachMenuRef = useRef<HTMLDivElement | null>(null);
  const settingsPopoverRef = useRef<HTMLDivElement | null>(null);
  const quickFileInputRef = useRef<HTMLInputElement | null>(null);

  const copyTimerRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // Pull lightweight live workspace summary + JEPA world-model pointers for 0-token Pre-Chat brief
  const liveCtx = useSimSelector(
    (s) => ({
      epsQ15: s.envelope.epsQ15,
      numQubits: s.solverResult.numQubits,
      modality: s.modality,
      tileCount: s.tileCount,
      regime: s.regime,
      backend: s.backend,
      envelope: s.envelope,
      jepaState: s.jepaState,
      fabric: s.agentJepaFabric,
    }),
    shallowEqualObject,
  );

  // The brief scans every saved paper and report: compute it from a deferred copy of the input so
  // React can keep each keystroke responsive and catch the brief up in the background.
  const deferredInput = useDeferredValue(input);
  const chatJepaBrief = useMemo(() => {
    const q = deferredInput.trim();
    if (q.length < 10) return null;
    return buildJepaPreBrief({
      query: q,
      papers: wikiPapers,
      savedReports,
      fabric: liveCtx.fabric,
      jepaState: liveCtx.jepaState,
      envelope: liveCtx.envelope,
    });
  }, [deferredInput, wikiPapers, savedReports, liveCtx.fabric, liveCtx.jepaState, liveCtx.envelope]);

  const unattachedJepaCitations = useMemo(() => {
    if (!chatJepaBrief) return [];
    return chatJepaBrief.attachments.filter(
      (att) => !attachedKnowledge.some((existing) => existing.kind === att.kind && existing.id === att.id),
    );
  }, [chatJepaBrief, attachedKnowledge]);

  const isChipRelatedQuery = useMemo(() => {
    if (!chatJepaBrief) return false;
    return /\b(chip|coupler|cryo|transmon|fluxonium|heavy[- ]?hex|qldpc|asic|floorplan|yield|die|crosstalk)\b/i.test(
      chatJepaBrief.query,
    );
  }, [chatJepaBrief]);

  const handleAutoCiteJepa = useCallback(() => {
    if (!onChangeAttachedKnowledge || unattachedJepaCitations.length === 0) return;
    const merged = [...attachedKnowledge];
    for (const att of unattachedJepaCitations) {
      if (merged.length >= 4) break;
      if (!merged.some((x) => x.kind === att.kind && x.id === att.id)) {
        merged.push(att);
      }
    }
    onChangeAttachedKnowledge(merged);
  }, [onChangeAttachedKnowledge, unattachedJepaCitations, attachedKnowledge]);

  useEffect(() => {
    setIncludeTelemetry(defaultIncludeTelemetry);
  }, [defaultIncludeTelemetry]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileDrawerOpen]);

  const handleCopyMessage = useCallback((id: string, cleanContent: string) => {
    navigator.clipboard?.writeText(cleanContent).catch(() => {});
    setCopiedId(id);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId((curr) => (curr === id ? null : curr));
    }, 1400);
  }, []);

  const handleScrollMessages = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollToBottom(distFromBottom > 200);
  }, []);

  const scrollToLatest = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setShowScrollToBottom(false);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (!streaming || distFromBottom < 260) {
        el.scrollTop = el.scrollHeight;
        setShowScrollToBottom(false);
      }
    });
  }, [messages, streaming]);

  // Only auto-focus on desktop fine-pointer devices so mobile doesn't pop up the keyboard
  useEffect(() => {
    setEditingHeaderTitle(false);
    if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches) {
      inputRef.current?.focus();
    }
  }, [activeThreadId]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(136, Math.max(26, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > 136 ? 'auto' : 'hidden';
  }, [input]);

  const activeTier: SubscriptionTier = userProfile?.tier ?? 'free';
  const tierDef = TIER_DEFINITIONS[activeTier];
  const memberActive = hasActiveMembership(userProfile);
  const trialDaysLeft = getTrialDaysRemaining(userProfile);
  const availableTokens = userProfile
    ? getTotalAvailableTokens(userProfile)
    : Math.max(0, guestTokenLimit - guestTokensUsed);
  const includedPool = userProfile ? tierDef.includedMonthlyTokens : guestTokenLimit;
  const activeChatAction =
    thinkingMode === 'low' ? 'chat_low' : thinkingMode === 'high' ? 'chat_high' : 'chat_medium';
  const activeTurnFee = TOKEN_FEE_SCHEDULE[activeChatAction].tokens;
  const guestLowTokens = !userProfile && availableTokens <= Math.round(guestTokenLimit * 0.4);

  const hasConnectedQpu = fleetNodes.length > 0;
  const contextSummary = useMemo(() => {
    const modalityMeta =
      liveCtx.modality === 'trapped_ion_32q'
        ? { label: 'Trapped-Ion 32Q', q: 32 }
        : liveCtx.modality === 'neutral_atom_64q'
        ? { label: 'Neutral-Atom 64Q', q: 64 }
        : { label: 'Superconducting 50Q', q: 50 };
    const effectiveQ = modalityMeta.q * liveCtx.tileCount;
    const parts = [
      `JEPA Auto: ${modalityMeta.label} × ${liveCtx.tileCount} tiles (${effectiveQ.toLocaleString()}Q eff.)`,
      `eps ${liveCtx.epsQ15}`,
      hasConnectedQpu
        ? `${fleetNodes.length} QPU${fleetNodes.length > 1 ? 's' : ''}`
        : liveCtx.backend === 'webgpu'
        ? 'WebGPU'
        : 'Q15 CPU',
    ];
    if (activeMesh?.name) parts.push(activeMesh.name);
    return parts.join(' · ');
  }, [
    liveCtx.modality,
    liveCtx.tileCount,
    liveCtx.epsQ15,
    liveCtx.backend,
    hasConnectedQpu,
    fleetNodes.length,
    activeMesh?.name,
  ]);

  const activeThreadTitle = useMemo(() => {
    if (!activeThreadId) return 'New chat';
    return threads.find((t) => t.id === activeThreadId)?.title ?? 'Conversation';
  }, [activeThreadId, threads]);

  const filteredThreads = useMemo(() => {
    const q = threadQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => t.title.toLowerCase().includes(q));
  }, [threads, threadQuery]);

  const visibleWorkspaces = showAllWorkspaces ? workspaces : workspaces.slice(0, 5);

  // Apply incoming prefill draft from Knowledge Studio handoff
  useEffect(() => {
    if (prefillDraft?.text) {
      setInput(prefillDraft.text);
      setComposerMode('chat');
      inputRef.current?.focus();
    }
  }, [prefillDraft?.seq, prefillDraft?.text]);

  // Dismiss composer popovers on outside click or Escape
  useEffect(() => {
    if (!citePickerOpen && !attachMenuOpen && !settingsPopoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (citePickerOpen && citePopoverRef.current && !citePopoverRef.current.contains(target)) {
        setCitePickerOpen(false);
      }
      if (attachMenuOpen && attachMenuRef.current && !attachMenuRef.current.contains(target)) {
        setAttachMenuOpen(false);
      }
      if (
        settingsPopoverOpen &&
        settingsPopoverRef.current &&
        !settingsPopoverRef.current.contains(target)
      ) {
        setSettingsPopoverOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCitePickerOpen(false);
        setAttachMenuOpen(false);
        setSettingsPopoverOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [citePickerOpen, attachMenuOpen, settingsPopoverOpen]);

  const handleAddRunnableFiles = useCallback((incoming: ChatRunnableFileAttachment[]) => {
    if (incoming.length === 0) return;
    setFileUploadNotice(null);
    setAttachedFiles((prev) => {
      const next = [...prev];
      for (const item of incoming) {
        if (next.length >= MAX_ATTACHED_FILES) break;
        const dup = next.some(
          (f) =>
            f.source === item.source &&
            f.name === item.name &&
            f.repoFullName === item.repoFullName &&
            f.path === item.path,
        );
        if (!dup) next.push(item);
      }
      return next;
    });
  }, []);

  const handleRemoveRunnableFile = useCallback((id: string) => {
    setAttachedFiles((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const handleQuickLocalUpload = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files || files.length === 0) return;
      const { accepted, errors } = await readLocalFilesForChat(files, attachedFiles.length);
      if (accepted.length > 0) handleAddRunnableFiles(accepted);
      setFileUploadNotice(errors.length > 0 ? errors[0] : null);
    },
    [attachedFiles.length, handleAddRunnableFiles],
  );

  const knowledgePickerItems = useMemo<ChatKnowledgeAttachment[]>(() => {
    const q = citeQuery.trim().toLowerCase();
    const all: ChatKnowledgeAttachment[] = [
      ...savedReports.map((r) => researchReportToAttachment(r)),
      ...wikiPapers.map((p) => wikiPaperToAttachment(p)),
    ];
    if (!q) return all.slice(0, 24);
    return all
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          (item.theoremName && item.theoremName.toLowerCase().includes(q)) ||
          (item.domain && item.domain.toLowerCase().includes(q)),
      )
      .slice(0, 24);
  }, [wikiPapers, savedReports, citeQuery]);

  const toggleKnowledgeAttachment = useCallback(
    (item: ChatKnowledgeAttachment) => {
      if (!onChangeAttachedKnowledge) return;
      const exists = attachedKnowledge.some((a) => a.kind === item.kind && a.id === item.id);
      if (exists) {
        onChangeAttachedKnowledge(
          attachedKnowledge.filter((a) => !(a.kind === item.kind && a.id === item.id)),
        );
      } else {
        onChangeAttachedKnowledge([...attachedKnowledge.slice(-3), item]);
      }
    },
    [attachedKnowledge, onChangeAttachedKnowledge],
  );

  const submitPrompt = useCallback(
    async (
      overrideText?: string,
      axiomAttack?: ChatAxiomAttackPayload,
      overrideFiles?: ChatRunnableFileAttachment[],
    ) => {
      const filesToSend = overrideFiles ?? attachedFiles;
      const rawText = (overrideText ?? input).trim();
      const txt =
        rawText ||
        (filesToSend.length > 0
          ? `Run and analyze ${filesToSend.map((f) => f.name).join(', ')}.`
          : '');
      if (!txt || streaming) return;
      // The on-screen brief may still be catching up with the last keystrokes (deferred): never
      // enrich with a brief built for different text.
      const sendBrief =
        chatJepaBrief && chatJepaBrief.query === rawText
          ? chatJepaBrief
          : rawText.length >= 10
            ? buildJepaPreBrief({
                query: rawText,
                papers: wikiPapers,
                savedReports,
                fabric: liveCtx.fabric,
                jepaState: liveCtx.jepaState,
                envelope: liveCtx.envelope,
              })
            : null;
      const shouldEnrich = Boolean(jepaEnrichEnabled && !overrideText && !axiomAttack && sendBrief);
      const effectivePrompt = shouldEnrich && sendBrief ? sendBrief.enrichedPrompt : txt;
      const effectiveKnowledge = (() => {
        if (!shouldEnrich || !sendBrief) return attachedKnowledge;
        const merged = [...attachedKnowledge];
        for (const att of sendBrief.attachments) {
          if (merged.length >= 4) break;
          if (!merged.some((x) => x.kind === att.kind && x.id === att.id)) {
            merged.push(att);
          }
        }
        return merged;
      })();
      if (!overrideText) setInput('');
      if (!overrideFiles && attachedFiles.length > 0) setAttachedFiles([]);
      setFileUploadNotice(null);
      setCitePickerOpen(false);
      setAttachMenuOpen(false);
      setSettingsPopoverOpen(false);
      if (!axiomAttack && filesToSend.length === 0 && composerMode === 'research' && onRunInlineResearch) {
        await onRunInlineResearch(effectivePrompt);
        return;
      }
      await onSendMessage(
        effectivePrompt,
        includeTelemetry,
        thinkingMode,
        axiomAttack,
        effectiveKnowledge.length > 0 ? effectiveKnowledge : undefined,
        filesToSend.length > 0 ? filesToSend : undefined,
      );
    },
    [
      attachedFiles,
      input,
      streaming,
      jepaEnrichEnabled,
      chatJepaBrief,
      wikiPapers,
      savedReports,
      liveCtx.fabric,
      liveCtx.jepaState,
      liveCtx.envelope,
      composerMode,
      onRunInlineResearch,
      onSendMessage,
      includeTelemetry,
      thinkingMode,
      attachedKnowledge,
    ],
  );

  const handleRunFilesImmediately = useCallback(
    (files: ChatRunnableFileAttachment[]) => {
      if (files.length === 0 || streaming) return;
      const names = files.map((f) => f.name).join(', ');
      const hasQasm = files.some((f) => f.kind === 'qasm');
      const hasLean = files.some((f) => f.kind === 'lean');
      const defaultPrompt = hasQasm
        ? `Compile and execute ${names} through QIR optimization and exact statevector simulation.`
        : hasLean
        ? `Verify ${names} with the Lean 4 formal checker and report axioms or gaps.`
        : `Run and analyze ${names} and summarize key findings.`;
      void submitPrompt(defaultPrompt, undefined, files);
    },
    [streaming, submitPrompt],
  );

  const handleRunAttackPrompt = useCallback(
    (attackPrompt: ChatAxiomAttackPrompt, report: ChatAxiomVerificationReport) => {
      if (streaming) return;
      const isFullAttack = attackPrompt.kind === 'attack_all';
      void onSendMessage(
        attackPrompt.prompt,
        includeTelemetry,
        isFullAttack ? 'high' : thinkingMode,
        {
          attackMode: isFullAttack,
          priorTheoremName: report.theoremName,
          priorAssumptions: report.assumptions,
          priorNeuralIssues: report.neuralNetIssues,
        },
      );
    },
    [includeTelemetry, onSendMessage, streaming, thinkingMode],
  );

  const handleEditUserPrompt = useCallback((prompt: string) => {
    setInput(prompt);
    inputRef.current?.focus();
  }, []);

  const handleSaveWs = async () => {
    const clean =
      wsName.trim() ||
      `Workspace ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    setSavingWs(true);
    try {
      await onSaveWorkspace(clean);
      setWsName('');
    } finally {
      setSavingWs(false);
    }
  };

  const startHeaderTitleEdit = () => {
    if (!activeThreadId || !onRenameThread) return;
    setEditingThreadId(null);
    setEditingWorkspaceId(null);
    setHeaderTitleDraft(activeThreadTitle);
    setEditingHeaderTitle(true);
  };

  const commitHeaderTitleEdit = async () => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    const targetId = activeThreadId;
    const clean = headerTitleDraft.trim().slice(0, 160);
    setEditingHeaderTitle(false);
    if (!targetId || !onRenameThread || !clean || clean === activeThreadTitle) return;
    setRenamingBusy(true);
    try {
      await onRenameThread(targetId, clean);
    } finally {
      setRenamingBusy(false);
    }
  };

  const startSidebarThreadEdit = (t: ChatThreadDoc) => {
    if (!onRenameThread) return;
    setEditingHeaderTitle(false);
    setEditingWorkspaceId(null);
    setEditingThreadId(t.id);
    setThreadTitleDraft(t.title);
  };

  const commitSidebarThreadEdit = async (t: ChatThreadDoc) => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    const clean = threadTitleDraft.trim().slice(0, 160);
    setEditingThreadId(null);
    if (!onRenameThread || !clean || clean === t.title) return;
    setRenamingBusy(true);
    try {
      await onRenameThread(t.id, clean);
    } finally {
      setRenamingBusy(false);
    }
  };

  const startWorkspaceNameEdit = (ws: QuantumWorkspaceDoc) => {
    if (!onRenameWorkspace) return;
    setEditingHeaderTitle(false);
    setEditingThreadId(null);
    setEditingWorkspaceId(ws.id);
    setWorkspaceNameDraft(ws.name);
  };

  const commitWorkspaceNameEdit = async (ws: QuantumWorkspaceDoc) => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    const clean = workspaceNameDraft.trim().slice(0, 120);
    setEditingWorkspaceId(null);
    if (!onRenameWorkspace || !clean || clean === ws.name) return;
    setRenamingBusy(true);
    try {
      await onRenameWorkspace(ws.id, clean);
    } finally {
      setRenamingBusy(false);
    }
  };

  const hasMessages = messages.length > 0;
  const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
  const showFollowupRow = Boolean(
    !streaming && lastMsg && lastMsg.role === 'assistant' && lastMsg.content && !lastMsg.error,
  );
  const followupPrompts = useMemo(
    () => {
      if (!lastMsg) return [];
      const lastQuestion = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
      return deriveFollowupPrompts(lastQuestion, lastMsg.content, hasConnectedQpu);
    },
    [lastMsg, messages, hasConnectedQpu],
  );

  // Shared sidebar body used by both desktop rail and mobile slide-over drawer
  const renderRailContent = (isMobileDrawer: boolean) => (
    <>
      <div className="flex items-center gap-2 p-3.5">
        <button
          type="button"
          onClick={() => {
            if (streaming) onStopStreaming();
            onNewThread();
            if (isMobileDrawer) setMobileDrawerOpen(false);
          }}
          className="flex min-h-[40px] sm:min-h-0 flex-1 items-center gap-2 rounded-lg border border-white/[0.09] bg-[#181B24] px-3 py-2 text-xs font-medium text-white transition-colors duration-150 hover:border-[#ff4d00]/45 hover:bg-[#1F232F]"
        >
          <Plus className="h-3.5 w-3.5 text-emphasis" />
          <span>New chat</span>
        </button>
        {isMobileDrawer && (
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Close threads drawer"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-[#191B22] text-[#9A9AA6] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-3">
        <div className="mb-2 flex items-center justify-between px-1.5">
          <span className="text-[11px] font-medium text-[#7D8291]">
            Conversations ({threads.length})
          </span>
        </div>

        {threads.length > 3 && (
          <div className="relative mb-2 px-0.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B6B76]" />
            <input
              type="text"
              value={threadQuery}
              onChange={(e) => setThreadQuery(e.target.value)}
              placeholder="Filter threads..."
              className="w-full rounded-lg border border-white/[0.08] bg-[#0B0C10] py-1.5 pl-8 pr-2.5 text-[11.5px] text-white placeholder-[#5C6070] focus:border-accent focus:outline-none"
            />
          </div>
        )}

        {filteredThreads.length === 0 ? (
          <div className="px-1.5 py-2 text-xs text-[#6B6F7D]">
            {threads.length === 0 ? 'No saved threads yet.' : 'No matching conversations.'}
          </div>
        ) : (
          <div className="space-y-0.5">
            {filteredThreads.map((t) => {
              const active = activeThreadId === t.id;
              const relTime = formatRelativeTime(t.updatedAtMs);
              const isEditingThis = editingThreadId === t.id;
              return (
                <div
                  key={t.id}
                  className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                    active
                      ? 'bg-white/[0.08] text-white'
                      : 'text-[#8E8E98] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  {isEditingThis ? (
                    <div className="flex min-w-0 flex-1 items-center gap-1">
                      <input
                        type="text"
                        autoFocus
                        maxLength={160}
                        disabled={renamingBusy}
                        value={threadTitleDraft}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setThreadTitleDraft(e.target.value)}
                        onBlur={() => void commitSidebarThreadEdit(t)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void commitSidebarThreadEdit(t);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            skipBlurCommitRef.current = true;
                            setEditingThreadId(null);
                          }
                        }}
                        aria-label={`Rename conversation ${t.title}`}
                        className="min-w-0 flex-1 rounded-md border border-line-strong bg-[#0B0C10] px-2 py-1 text-xs text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => void commitSidebarThreadEdit(t)}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-emerald-400 hover:bg-white/[0.06]"
                        title="Save name"
                        aria-label="Save conversation name"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          skipBlurCommitRef.current = true;
                          setEditingThreadId(null);
                        }}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
                        title="Cancel rename"
                        aria-label="Cancel rename"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (streaming) onStopStreaming();
                          void onSelectThread(t.id);
                          if (isMobileDrawer) setMobileDrawerOpen(false);
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          startSidebarThreadEdit(t);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        title={`${t.title} (double-click or use pencil to rename)`}
                      >
                        <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#6B6B76]" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{t.title}</div>
                          {relTime && (
                            <div className="mt-0.5 font-mono text-[10px] text-[#6B6F7D] tabular-nums">
                              {relTime}
                            </div>
                          )}
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-0.5">
                        {onRenameThread && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              startSidebarThreadEdit(t);
                            }}
                            className="flex h-9 w-9 md:h-7 md:w-7 shrink-0 items-center justify-center rounded-md text-[#6B6B76] opacity-80 transition-opacity hover:bg-white/[0.06] hover:text-white md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:opacity-100"
                            title="Rename conversation"
                            aria-label={`Rename ${t.title}`}
                          >
                            <Pencil className="h-3.5 w-3.5 md:h-3 md:w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeleteThread(t.id)}
                          className="flex h-9 w-9 md:h-7 md:w-7 shrink-0 items-center justify-center rounded-md text-[#6B6B76] opacity-80 transition-opacity hover:bg-white/[0.06] hover:text-rose-400 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:opacity-100"
                          title="Delete thread"
                          aria-label={`Delete ${t.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Saved Quantum Workspaces */}
        <div className="mt-4 border-t border-white/[0.06] pt-3.5">
          <div className="mb-2 flex items-center justify-between px-1.5 text-[11px] font-medium text-[#7D8291]">
            <span>Saved Workspaces</span>
            {workspaces.length > 0 && (
              <span className="font-mono text-[10.5px] tabular-nums">{workspaces.length}</span>
            )}
          </div>
          <div className="flex gap-1.5 px-0.5">
            <input
              type="text"
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveWs();
                }
              }}
              placeholder="Snapshot name..."
              className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#0B0B0F] px-2.5 py-2 text-[11.5px] text-white placeholder-[#52525B] focus:border-accent focus:outline-none"
            />
            <button
              type="button"
              disabled={savingWs}
              onClick={() => void handleSaveWs()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.09] bg-[#111116] text-[#D4D4DC] hover:border-white/25 hover:text-white"
              title="Save active OpenQASM & GateEnvelope"
              aria-label="Save workspace snapshot"
            >
              <Save className="h-3.5 w-3.5" />
            </button>
          </div>
          {visibleWorkspaces.length > 0 && (
            <div className="mt-2 space-y-0.5">
              {visibleWorkspaces.map((ws) => {
                const isEditingWs = editingWorkspaceId === ws.id;
                return (
                  <div
                    key={ws.id}
                    className="group flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11.5px] text-[#8E8E98] transition-colors hover:bg-white/[0.04] hover:text-white"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onLoadWorkspace(ws);
                        if (isMobileDrawer) setMobileDrawerOpen(false);
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-emphasis hover:bg-white/[0.06]"
                      title={`Load ${ws.name}`}
                      aria-label={`Load workspace ${ws.name}`}
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                    </button>

                    {isEditingWs ? (
                      <div className="flex min-w-0 flex-1 items-center gap-1">
                        <input
                          type="text"
                          autoFocus
                          maxLength={120}
                          disabled={renamingBusy}
                          value={workspaceNameDraft}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setWorkspaceNameDraft(e.target.value)}
                          onBlur={() => void commitWorkspaceNameEdit(ws)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void commitWorkspaceNameEdit(ws);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              skipBlurCommitRef.current = true;
                              setEditingWorkspaceId(null);
                            }
                          }}
                          aria-label={`Rename workspace ${ws.name}`}
                          className="min-w-0 flex-1 rounded-md border border-line-strong bg-[#0B0C10] px-2 py-1 text-[11.5px] text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => void commitWorkspaceNameEdit(ws)}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-emerald-400 hover:bg-white/[0.06]"
                          title="Save workspace name"
                          aria-label="Save workspace name"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            skipBlurCommitRef.current = true;
                            setEditingWorkspaceId(null);
                          }}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
                          title="Cancel rename"
                          aria-label="Cancel rename"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            if (onRenameWorkspace) {
                              startWorkspaceNameEdit(ws);
                            } else {
                              onLoadWorkspace(ws);
                              if (isMobileDrawer) setMobileDrawerOpen(false);
                            }
                          }}
                          className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-0.5 text-left transition-colors hover:bg-white/[0.04] hover:text-white"
                          title={onRenameWorkspace ? 'Click to rename workspace' : `Load ${ws.name}`}
                        >
                          <span className="truncate">{ws.name}</span>
                          {onRenameWorkspace && (
                            <Pencil className="h-2.5 w-2.5 shrink-0 text-[#6B6B76] opacity-60 transition-opacity group-hover:opacity-100" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onLoadWorkspace(ws);
                            if (isMobileDrawer) setMobileDrawerOpen(false);
                          }}
                          className="shrink-0 rounded-md px-1.5 py-1 font-mono text-[10px] text-[#8E8E98] transition-colors hover:bg-white/[0.08] hover:text-white"
                          title={`Load ${ws.name}`}
                        >
                          Load
                        </button>
                        {onDeleteWorkspace && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onDeleteWorkspace(ws.id);
                            }}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#6B6B76] opacity-75 transition-opacity hover:bg-white/[0.06] hover:text-rose-400 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:opacity-100"
                            title={`Delete ${ws.name}`}
                            aria-label={`Delete workspace ${ws.name}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
              {workspaces.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllWorkspaces((v) => !v)}
                  className="mt-1 w-full rounded-md px-2.5 py-1.5 text-left font-mono text-[10.5px] text-[#9A9AA6] hover:bg-white/[0.04] hover:text-white"
                >
                  {showAllWorkspaces
                    ? 'Show fewer'
                    : `Show all ${workspaces.length} workspaces`}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Verified Experience Memory (AI Learning Priors) */}
        <div className="mt-5 border-t border-white/[0.06] pt-4">
          <div className="mb-2 flex items-center justify-between px-1.5">
            <span className="text-[11px] font-medium text-[#8C919F]">Verified Memory</span>
            <span className="font-mono text-[10px] text-emerald-400 tabular-nums">
              {verifiedRuns.length}
            </span>
          </div>
          {verifiedRuns.length > 0 && (
            <div className="space-y-1">
              {(showAllMemory ? verifiedRuns : verifiedRuns.slice(0, 4)).map((run) => (
                <div
                  key={run.id}
                  className="group flex items-start justify-between gap-1.5 rounded-lg px-2 py-1.5 text-[11.5px] text-[#C8CBD4] transition-colors hover:bg-white/[0.05]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (onLoadQasmToComposer) {
                        onLoadQasmToComposer(run.qasmSource, true);
                        onNavigateTab('compiler');
                        if (isMobileDrawer) setMobileDrawerOpen(false);
                      }
                    }}
                    className="min-w-0 flex-1 text-left"
                    title="Load verified circuit into Compiler"
                  >
                    <div className="flex items-center gap-1.5">
                      <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-400" />
                      <span className="truncate font-medium text-white">{run.label}</span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-[#8C919F] tabular-nums">
                      {run.numQubits}Q · {run.mitigatedFidelityPct}% fid · -{run.latencyReductionPct}% lat
                    </div>
                  </button>
                  {onDeleteVerifiedRun && (
                    <button
                      type="button"
                      onClick={() => void onDeleteVerifiedRun(run.id)}
                      className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#6F7484] opacity-70 transition-opacity hover:bg-white/[0.06] hover:text-rose-400 md:opacity-0 md:group-hover:opacity-100"
                      title="Remove from memory"
                      aria-label={`Remove ${run.label} from verified memory`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
              {verifiedRuns.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllMemory((v) => !v)}
                  className="mt-1 w-full rounded-md px-2 py-1 text-left font-mono text-[10.5px] text-[#9A9AA6] hover:bg-white/[0.04] hover:text-white"
                >
                  {showAllMemory ? 'Show fewer' : `Show all ${verifiedRuns.length} verified runs`}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Billing & Token Summary */}
      <div className="border-t border-white/[0.06] px-4 py-3.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[#D4D4DC]">
            {tierDef.name}
            {trialDaysLeft > 0 ? ` (${trialDaysLeft}d trial)` : !memberActive ? ' (Inactive)' : ''}
          </span>
          <span className="font-mono text-[11px] text-[#ff7a3d] tabular-nums">
            {formatTokenCount(availableTokens)} tok
          </span>
        </div>
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
          <div
            className="h-full bg-accent-muted transition-all duration-300"
            style={{
              width: `${Math.min(100, (availableTokens / Math.max(1, includedPool)) * 100)}%`,
            }}
          />
        </div>
        <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-[#7D8291] tabular-nums">
          <span>{formatTokenCount(userProfile?.paygTokenBalance ?? 0)} PAYG</span>
          <span>{formatTokenCount(userProfile?.tokensUsed ?? 0)} used</span>
        </div>
        <button
          type="button"
          onClick={() => {
            onOpenPricing();
            if (isMobileDrawer) setMobileDrawerOpen(false);
          }}
          className="mt-3 w-full rounded-lg border border-white/[0.09] bg-[#0E0E13] py-2 text-[11.5px] font-medium text-white transition-colors hover:border-accent/60 hover:bg-[#14141A]"
        >
          {memberActive ? 'Add PAYG Tokens / Plan' : 'Activate Membership'}
        </button>
      </div>
    </>
  );

  const activeDepthOption =
    DEPTH_OPTIONS.find((d) => d.id === thinkingMode) ?? DEPTH_OPTIONS[1];
  const canSubmit = Boolean(input.trim() || attachedFiles.length > 0);

  // Sleek, uncluttered responsive composer (zero horizontal scrollbars on mobile, iPad, or desktop)
  const renderUnifiedComposer = (variant: 'hero' | 'docked') => {
    const popoverPos = variant === 'hero' ? 'top-full mt-2' : 'bottom-full mb-2';
    return (
    <div className="relative w-full">
      {/* Hidden quick local upload input */}
      <input
        ref={quickFileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_UPLOAD_EXTENSIONS}
        className="hidden"
        onChange={(e) => {
          void handleQuickLocalUpload(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Cite Knowledge Searchable Popover */}
      {citePickerOpen && (
        <div
          ref={citePopoverRef}
          className={`absolute left-0 z-30 ${popoverPos} w-full max-w-[420px] rounded-xl border border-white/[0.12] bg-[#151720] p-3 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.88)]`}
        >
          <div className="flex items-center justify-between gap-2 pb-2">
            <span className="text-xs font-semibold text-white">
              Cite Verified Wiki &amp; Research ({attachedKnowledge.length}/4)
            </span>
            <button
              type="button"
              onClick={() => setCitePickerOpen(false)}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#8C919F] hover:bg-white/[0.06] hover:text-white"
              aria-label="Close knowledge picker"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#767B8A]" />
            <input
              type="text"
              autoFocus
              value={citeQuery}
              onChange={(e) => setCiteQuery(e.target.value)}
              placeholder="Filter theorems, papers, or saved reports…"
              className="min-h-[36px] w-full rounded-lg border border-white/[0.09] bg-[#0D0F14] py-1.5 pl-8 pr-2.5 text-xs text-white placeholder-[#767B8A] focus:border-accent/60 focus:outline-none"
            />
          </div>
          <div className="mt-2 max-h-[220px] space-y-1 overflow-y-auto">
            {knowledgePickerItems.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#8C919F]">
                No matching Wiki papers or Research reports.
              </p>
            ) : (
              knowledgePickerItems.map((item) => {
                const selected = attachedKnowledge.some(
                  (a) => a.kind === item.kind && a.id === item.id,
                );
                return (
                  <button
                    key={`${item.kind}_${item.id}`}
                    type="button"
                    onClick={() => toggleKnowledgeAttachment(item)}
                    className={`flex min-h-[42px] w-full items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? 'border-line-strong bg-tint text-white'
                        : 'border-transparent hover:border-white/[0.08] hover:bg-white/[0.03] text-[#D8DCE6]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-medium">{item.title}</div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-[#8C919F]">
                        <span className={item.kind === 'wiki' ? 'text-emerald-400' : 'text-amber-400'}>
                          {item.kind === 'wiki' ? 'Verified Wiki' : 'Research Report'}
                        </span>
                        {item.theoremName ? ` · ${item.theoremName}` : ''}
                      </div>
                    </div>
                    {selected && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emphasis" />}
                  </button>
                );
              })
            )}
          </div>
          {onOpenKnowledgeStudio && (
            <div className="mt-2 flex items-center justify-between border-t border-white/[0.07] pt-2">
              <span className="font-mono text-[10px] text-[#7D8291]">
                Grounded knowledge citations
              </span>
              <button
                type="button"
                onClick={() => {
                  setCitePickerOpen(false);
                  onOpenKnowledgeStudio({ stage: 'article' });
                }}
                className="text-[11px] font-medium text-emphasis hover:text-white"
              >
                Open Studio →
              </button>
            </div>
          )}
        </div>
      )}

      {/* + Add Menu Popover (Upload / GitHub / Cite) */}
      {attachMenuOpen && (
        <div
          ref={attachMenuRef}
          className={`absolute left-0 z-30 ${popoverPos} w-64 rounded-xl border border-white/[0.12] bg-[#151720] p-1.5 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.88)]`}
        >
          <button
            type="button"
            onClick={() => {
              setAttachMenuOpen(false);
              quickFileInputRef.current?.click();
            }}
            className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#E4E7F0] transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <Upload className="h-4 w-4 shrink-0 text-emphasis" />
            <div className="min-w-0">
              <div>Upload files to run</div>
              <div className="text-[10.5px] font-normal text-[#828898]">QASM, Lean 4, Python, JSON</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => {
              setAttachMenuOpen(false);
              setWorkspacePickerTab('github');
              setWorkspacePickerOpen(true);
            }}
            className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#E4E7F0] transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <Github className="h-4 w-4 shrink-0 text-white" />
            <div className="min-w-0">
              <div>Connect GitHub repo</div>
              <div className="text-[10.5px] font-normal text-[#828898]">Import &amp; run repo files</div>
            </div>
          </button>
          {onChangeAttachedKnowledge && (
            <button
              type="button"
              onClick={() => {
                setAttachMenuOpen(false);
                setCitePickerOpen(true);
              }}
              className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#E4E7F0] transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <BookOpen className="h-4 w-4 shrink-0 text-emerald-400" />
              <div className="min-w-0">
                <div>Cite Wiki &amp; Research</div>
                <div className="text-[10.5px] font-normal text-[#828898]">
                  {attachedKnowledge.length > 0
                    ? `${attachedKnowledge.length} source${attachedKnowledge.length === 1 ? '' : 's'} attached`
                    : 'Ground answers in proofs'}
                </div>
              </div>
            </button>
          )}
        </div>
      )}

      {/* Compact Run Settings Popover (Depth + Live Context + Token Quota) */}
      {settingsPopoverOpen && (
        <div
          ref={settingsPopoverRef}
          className={`absolute right-0 z-30 ${popoverPos} max-h-[min(70vh,520px)] w-[296px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-white/[0.12] bg-[#151720] p-3.5 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.88)]`}
        >
          <div className="text-[11px] font-medium text-[#8C919F]">Reasoning depth</div>
          <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg border border-white/[0.08] bg-[#0D0F15] p-0.5">
            {DEPTH_OPTIONS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setThinkingMode(m.id)}
                className={`flex min-h-[36px] flex-col items-center justify-center rounded-md px-2 py-1 text-center transition-colors ${
                  thinkingMode === m.id
                    ? 'bg-control text-white'
                    : 'text-[#9A9FA8] hover:text-white'
                }`}
              >
                <span className="text-[11.5px] font-medium leading-tight">{m.shortLabel}</span>
                <span className="font-mono text-[10px] opacity-80">{m.costLabel}</span>
              </button>
            ))}
          </div>

          <LocalModelToggle />

          <div className="mt-3.5 border-t border-white/[0.07] pt-3">
            <button
              type="button"
              onClick={() => setIncludeTelemetry((t) => !t)}
              className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-1 text-left"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-white">Live workspace context</div>
                <div className="mt-0.5 truncate font-mono text-[10px] text-[#8C919F]">
                  {contextSummary}
                </div>
              </div>
              <span
                className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                  includeTelemetry ? 'bg-accent-muted' : 'bg-white/[0.14]'
                }`}
              >
                <span
                  className={`h-4 w-4 rounded-full bg-white transition-transform ${
                    includeTelemetry ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-white/[0.07] pt-2.5 font-mono text-[10.5px] text-[#8C919F] tabular-nums">
            <span>
              {userProfile ? tierDef.name : 'Guest'} · {formatTokenCount(availableTokens)} tok
            </span>
            <span>
              {composerMode === 'research'
                ? `${TOKEN_FEE_SCHEDULE.research_launch.tokens}t/run`
                : `${activeTurnFee}t/turn`}
            </span>
          </div>
        </div>
      )}

      {/* Main Composer Card (supports Drag & Drop anywhere on card) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setComposerDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setComposerDragOver(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setComposerDragOver(false);
          void handleQuickLocalUpload(e.dataTransfer.files);
        }}
        className={`wb-chat-box ${
          streaming ? 'wb-chat-box--thinking' : ''
        } ${
          composerDragOver ? 'wb-chat-box--drag' : ''
        } ${
          variant === 'hero'
            ? 'p-3 sm:p-4'
            : 'p-2.5 sm:p-3.5'
        }`}
      >
        {/* Ambient GPU-only radial glows (strictly contained to prevent backdrop flicker) */}
        <div aria-hidden="true" className="wb-chat-ambient">
          <div className="wb-chat-blur-a" />
          <div className="wb-chat-blur-b" />
          <div className="wb-chat-blur-c" />
        </div>

        <div className="relative z-10">
        {/* Attached Runnable Files & Cited Knowledge Strip (shown only when populated) */}
        {(attachedFiles.length > 0 || attachedKnowledge.length > 0) && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            {attachedFiles.map((file) => (
              <div
                key={file.id}
                className="flex max-w-[260px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0F1118] px-2.5 py-1 text-[11.5px] text-[#E8EAF0]"
              >
                {file.source === 'github' ? (
                  <Github className="h-3.5 w-3.5 shrink-0 text-[#9FA5B5]" />
                ) : (
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 text-emphasis" />
                )}
                <span className="truncate font-mono text-[11px]">{file.name}</span>
                {file.kind === 'qasm' && onLoadQasmToComposer && (
                  <button
                    type="button"
                    onClick={() => {
                      onLoadQasmToComposer(file.content, false);
                      onNavigateTab('compiler');
                    }}
                    className="shrink-0 rounded px-1 text-[10px] font-medium text-emphasis hover:bg-white/[0.06] hover:text-white"
                    title="Open in Quantum Compiler"
                  >
                    Compiler
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleRunFilesImmediately([file])}
                  disabled={streaming}
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-emerald-400 hover:bg-white/[0.07] disabled:opacity-40"
                  title={`Run ${file.name} now`}
                  aria-label={`Run ${file.name}`}
                >
                  <Play className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveRunnableFile(file.id)}
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[#7D8291] hover:bg-white/[0.07] hover:text-white"
                  aria-label={`Remove ${file.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}

            {attachedKnowledge.map((item) => (
              <div
                key={`${item.kind}_${item.id}`}
                className="flex max-w-[230px] items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11.5px] text-emerald-200"
              >
                {item.kind === 'wiki' ? (
                  <BookOpen className="h-3 w-3 shrink-0 text-emerald-400" />
                ) : (
                  <Compass className="h-3 w-3 shrink-0 text-emphasis" />
                )}
                <span className="truncate">{item.title}</span>
                {onChangeAttachedKnowledge && (
                  <button
                    type="button"
                    onClick={() => toggleKnowledgeAttachment(item)}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-emerald-300/80 hover:text-white"
                    aria-label={`Remove ${item.title}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {fileUploadNotice && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11.5px] text-amber-200">
            <span className="truncate">{fileUploadNotice}</span>
            <button
              type="button"
              onClick={() => setFileUploadNotice(null)}
              className="shrink-0 text-amber-300 hover:text-white"
              aria-label="Dismiss notice"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Live 0-token JEPA Pre-Chat Intelligence Strip */}
        {chatJepaBrief && !streaming && (
          <div className="wb-studio-reveal mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#111319]/90 px-2.5 py-1.5 text-[11px]">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="inline-flex items-center gap-1 font-medium text-[#ff7a3d] whitespace-nowrap">
                <Sparkles className="h-3 w-3 shrink-0" />
                JEPA Gen #{liveCtx.fabric.generation}
              </span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span className="truncate text-[#D8DCE6]">{chatJepaBrief.strategyLabel}</span>
              <span aria-hidden="true" className="hidden sm:inline text-white/20">·</span>
              <span className="hidden sm:inline font-mono text-[10.5px] text-[#8E94A4] tabular-nums">
                Align {chatJepaBrief.latentAlignmentPct}% · Cov {chatJepaBrief.coveragePct}%
              </span>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {onChangeAttachedKnowledge && unattachedJepaCitations.length > 0 && (
                <button
                  type="button"
                  onClick={handleAutoCiteJepa}
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 font-mono text-[10.5px] font-medium text-emerald-300 whitespace-nowrap transition-colors hover:bg-emerald-500/20 hover:text-white"
                  title="Attach top matching Verified Wiki theorems before sending"
                >
                  <BookOpen className="h-3 w-3" />
                  <span>Auto-Cite (+{unattachedJepaCitations.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setJepaEnrichEnabled((v) => !v)}
                aria-pressed={jepaEnrichEnabled}
                className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 font-mono text-[10.5px] font-medium whitespace-nowrap transition-colors ${
                  jepaEnrichEnabled
                    ? 'border-[#ff4d00]/55 bg-[#ff4d00]/18 text-white'
                    : 'border-white/[0.1] bg-[#181B24] text-[#B8BECD] hover:border-white/25 hover:text-white'
                }`}
                title="Inject live JEPA Q15 envelope bounds & verified theorem constraints into your prompt"
              >
                <Sparkles className="h-3 w-3 text-[#ff7a3d]" />
                <span>{jepaEnrichEnabled ? 'JEPA Priors ON' : 'Enrich w/ JEPA'}</span>
              </button>
              {onOpenKnowledgeStudio && isChipRelatedQuery && (
                <button
                  type="button"
                  onClick={() => onOpenKnowledgeStudio({ stage: 'chip' })}
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-white/[0.1] bg-[#181B24] px-2 font-mono text-[10.5px] text-[#C8CDD8] whitespace-nowrap transition-colors hover:border-[#ff4d00]/45 hover:text-white"
                  title="Open Quantum & Q15 Chip Design Lab"
                >
                  <Cpu className="h-3 w-3 text-[#ff7a3d]" />
                  <span>Chip Lab</span>
                </button>
              )}
            </div>
          </div>
        )}

        <textarea
          ref={inputRef}
          rows={variant === 'hero' ? 2 : 1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void submitPrompt();
            }
          }}
          placeholder={
            composerDragOver
              ? 'Drop files here to attach and run…'
              : composerMode === 'research'
              ? 'Enter a deep technical topic to investigate…'
              : variant === 'hero'
              ? 'Ask anything, drop a file to run, or import from GitHub…'
              : 'Ask a follow-up or drop a file…'
          }
          className="block max-h-[144px] w-full resize-none overflow-hidden bg-transparent px-1 py-0.5 text-[15px] leading-relaxed text-white placeholder-[#7C8292] focus:outline-none"
        />

        {/* Sleek Single-Row Bottom Action Bar — Zero Horizontal Overflow on Any Viewport */}
        <div className="mt-2 flex items-center justify-between gap-1.5 sm:mt-2.5 sm:gap-2">
          <div className="flex min-w-0 items-center gap-1 sm:gap-1.5">
            {/* Unified + Menu (Upload files, Connect GitHub repo, Cite Wiki & Research) */}
            <button
              type="button"
              onClick={() => {
                setCitePickerOpen(false);
                setSettingsPopoverOpen(false);
                setAttachMenuOpen((v) => !v);
              }}
              aria-label="Attach files, GitHub repo, or citations"
              title="Upload files, connect GitHub, or cite Wiki"
              className={`flex h-10 w-10 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                attachMenuOpen || attachedFiles.length > 0 || attachedKnowledge.length > 0
                  ? 'border-[#ff4d00]/55 bg-[#ff4d00]/16 text-emphasis'
                  : 'border-white/[0.11] bg-[#111319]/80 text-[#B4BCD0] hover:border-white/25 hover:text-white'
              }`}
            >
              <Plus className="h-4 w-4" />
            </button>

            {/* Clean Chat | Research Switch */}
            {onRunInlineResearch && (
              <div
                className="inline-flex h-9 sm:h-8 shrink-0 items-center rounded-lg border border-white/[0.1] bg-[#0D0F14]/85 p-0.5 text-[11.5px]"
                role="group"
                aria-label="Composer mode"
              >
                <button
                  type="button"
                  onClick={() => setComposerMode('chat')}
                  className={`flex h-full items-center gap-1 rounded-md px-2.5 font-medium whitespace-nowrap transition-colors ${
                    composerMode === 'chat'
                      ? 'bg-[#1F232E] text-white shadow-sm'
                      : 'text-[#8E96AB] hover:text-white'
                  }`}
                >
                  <span>Chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => setComposerMode('research')}
                  className={`flex h-full items-center gap-1 rounded-md px-2.5 font-medium whitespace-nowrap transition-colors ${
                    composerMode === 'research'
                      ? 'bg-[#ff4d00] text-white shadow-[0_0_14px_-4px_rgba(255,77,0,0.65)]'
                      : 'text-[#8E96AB] hover:text-white'
                  }`}
                >
                  <Compass className="h-3 w-3 hidden sm:inline" />
                  <span>Research</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Compact Depth & Context Settings Trigger */}
            {composerMode === 'chat' && (
              <button
                type="button"
                onClick={() => {
                  setAttachMenuOpen(false);
                  setCitePickerOpen(false);
                  setSettingsPopoverOpen((v) => !v);
                }}
                aria-label="Configure reasoning depth and workspace context"
                className={`flex h-10 sm:h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                  settingsPopoverOpen
                    ? 'border-[#ff4d00]/55 bg-[#ff4d00]/16 text-white'
                    : 'border-white/[0.11] bg-[#111319]/80 text-[#B4BCD0] hover:border-white/25 hover:text-white'
                }`}
              >
                <Sliders className="h-3 w-3 shrink-0 text-emphasis" />
                <span>{activeDepthOption.shortLabel}</span>
                <ChevronDown className="h-3 w-3 opacity-70" />
              </button>
            )}

            {streaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                aria-label="Stop generating"
                title="Stop generating"
                className="flex h-10 w-10 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white text-[#080B14] shadow-[0_6px_18px_-6px_rgba(255,255,255,0.45)] transition-colors hover:bg-[#E4E8F2]"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => void submitPrompt()}
                aria-label={composerMode === 'research' ? 'Run inline Deep Research' : 'Send message'}
                title={composerMode === 'research' ? 'Run inline Deep Research' : 'Send message'}
                className="flex h-10 w-10 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-[#ff4d00] text-white shadow-[0_6px_20px_-6px_rgba(255,77,0,0.72)] transition-colors duration-150 hover:bg-[#ff621f] disabled:bg-white/[0.08] disabled:text-[#6B6B76] disabled:shadow-none"
              >
                {composerMode === 'research' ? (
                  <Sparkles className="h-4 w-4" />
                ) : (
                  <ArrowUp className="h-4 w-4" />
                )}
              </button>
            )}
          </div>
        </div>
        </div>
      </div>

      {/* Subtle Single-Line Quota Hint (no duplication) */}
      <div className="mt-2 flex items-center justify-between gap-2 px-1 text-[11px] text-[#7D8291]">
        <span className="truncate font-mono tabular-nums">
          {userProfile
            ? `${tierDef.name}${trialDaysLeft > 0 ? ` · ${trialDaysLeft}d trial` : ''} · ${formatTokenCount(availableTokens)} tok`
            : `Guest · ${formatTokenCount(availableTokens)} free tok`}
          {composerMode === 'research'
            ? ` · ${TOKEN_FEE_SCHEDULE.research_launch.tokens}t/research`
            : ''}
        </span>
        {guestLowTokens ? (
          <button
            type="button"
            onClick={() =>
              onOpenAuth('Sign in to unlock your full monthly token balance and save chat threads.')
            }
            className="shrink-0 font-medium text-emphasis hover:text-white"
          >
            Sign in for more
          </button>
        ) : (
          <span className="hidden sm:inline shrink-0 text-[#6F7585]">
            Drop files or press Enter to send
          </span>
        )}
      </div>
    </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-1 bg-transparent text-[#F4F5F7]">
      {/* Desktop & Landscape iPad Left Thread & Saved Workspaces Rail */}
      {(userProfile || threads.length > 0) && sidebarOpen && (
        <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-white/[0.08] bg-[#13151A]/95">
          {renderRailContent(false)}
        </aside>
      )}

      {/* Mobile & Portrait iPad Slide-Over Drawer for Threads, Workspaces & Plan */}
      {(userProfile || threads.length > 0) && mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Conversations and workspaces"
        >
          <div
            className="wb-lightbox-backdrop fixed inset-0"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="wb-lightbox-surface relative z-10 flex h-full w-[84vw] max-w-[320px] flex-col border-r pb-[env(safe-area-inset-bottom)] shadow-2xl">
            {renderRailContent(true)}
          </aside>
        </div>
      )}

      {/* Main Studio Chat Canvas */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Clean Minimal Chat Sub-Header */}
        <div className="flex min-h-[44px] items-center justify-between gap-2 border-b border-white/[0.08] bg-[#12141B]/95 px-3 py-1.5 sm:px-5 sm:py-2">
          <div className="flex min-w-0 items-center gap-2">
            {userProfile || threads.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(true)}
                  className="flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#181B24] px-2.5 text-xs font-medium text-[#D4D4DC] transition-colors hover:border-white/20 hover:text-white lg:hidden"
                  aria-label="Open conversations and workspaces"
                >
                  <Menu className="h-3.5 w-3.5" />
                  <span>Threads</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarOpen((s) => !s)}
                  className="hidden lg:flex h-8 items-center gap-2 rounded-lg px-2 text-xs text-[#8E8E98] transition-colors hover:bg-white/[0.05] hover:text-white"
                  title="Toggle threads panel"
                  aria-label="Toggle sidebar"
                >
                  <Menu className="h-3.5 w-3.5" />
                  <span>{sidebarOpen ? 'Hide threads' : 'Threads'}</span>
                </button>
              </>
            ) : (
              <span className="truncate text-xs font-medium text-[#9A9AA6]">
                WorkBenchQ Chat
              </span>
            )}

            {hasMessages && (
              <>
                <span aria-hidden="true" className="text-white/20">·</span>
                {editingHeaderTitle && activeThreadId && onRenameThread ? (
                  <div className="flex min-w-0 items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      maxLength={160}
                      disabled={renamingBusy}
                      value={headerTitleDraft}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => setHeaderTitleDraft(e.target.value)}
                      onBlur={() => void commitHeaderTitleEdit()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void commitHeaderTitleEdit();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          skipBlurCommitRef.current = true;
                          setEditingHeaderTitle(false);
                        }
                      }}
                      aria-label="Rename active conversation"
                      className="w-[150px] sm:w-[260px] md:w-[340px] rounded-md border border-line-strong bg-[#0B0C10] px-2 py-1 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void commitHeaderTitleEdit()}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-emerald-400 hover:bg-white/[0.06]"
                      title="Save conversation name"
                      aria-label="Save conversation name"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        skipBlurCommitRef.current = true;
                        setEditingHeaderTitle(false);
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
                      title="Cancel rename"
                      aria-label="Cancel rename"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : activeThreadId && onRenameThread ? (
                  <button
                    type="button"
                    onClick={startHeaderTitleEdit}
                    className="group flex min-w-0 max-w-[150px] sm:max-w-[280px] md:max-w-[360px] items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-xs text-[#9A9AA6] transition-colors hover:bg-white/[0.05] hover:text-white"
                    title="Click to rename conversation"
                  >
                    <span className="truncate">{activeThreadTitle}</span>
                    <Pencil className="h-3 w-3 shrink-0 text-[#6B6B76] opacity-70 transition-opacity group-hover:text-accent group-hover:opacity-100" />
                  </button>
                ) : (
                  <span className="truncate text-xs text-[#9A9AA6] max-w-[140px] sm:max-w-[240px]">
                    {activeThreadTitle}
                  </span>
                )}
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {hasMessages && (
              <button
                type="button"
                onClick={() => {
                  if (streaming) onStopStreaming();
                  onNewThread();
                }}
                className="flex h-9 lg:h-8 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#181B24] px-2.5 text-xs font-medium text-[#D4D8E4] whitespace-nowrap transition-colors hover:border-[#ff4d00]/45 hover:bg-[#1F232F] hover:text-white"
              >
                <Plus className="h-3.5 w-3.5 text-emphasis" />
                <span>New</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="hidden sm:flex h-8 items-center gap-1 rounded-lg border border-white/[0.08] bg-[#14161D] px-2.5 font-mono text-[11px] text-[#8E93A4] transition-colors hover:border-white/20 hover:text-white"
              title="Command Palette (Cmd/Ctrl+K)"
            >
              <Command className="h-3 w-3" />
              <span>K</span>
            </button>
          </div>
        </div>

        {!hasMessages ? (
          <div className="flex flex-1 flex-col overflow-y-auto px-3 py-5 sm:px-6 sm:py-10">
            <div className="mx-auto my-auto w-full max-w-4xl">
              <h1 className="text-center font-display text-[24px] font-semibold leading-[1.14] tracking-[-0.03em] text-white sm:text-[38px] [text-wrap:balance]">
                What problem should we solve?
              </h1>
              <p className="hidden sm:block mt-2 text-center text-[14.5px] text-[#9297A8]">
                {hasConnectedQpu && userProfile
                  ? 'JEPA Quantum Mesh Super-Agent across your connected QPUs.'
                  : 'JEPA Quantum Mesh Super-Agent with Lean 4 formal verification.'}
              </p>

              <div className="mt-4 sm:mt-7">{renderUnifiedComposer('hero')}</div>

              {/* Rotating Research Suggestions: related topics for signed-in users, randomized prompts for visitors */}
              <RotatingSearchSuggestions
                userProfile={userProfile}
                hasConnectedQpu={hasConnectedQpu}
                fleetNodes={fleetNodes}
                threads={threads}
                wikiPapers={wikiPapers}
                savedReports={savedReports}
                workspaces={workspaces}
                verifiedRuns={verifiedRuns}
                streaming={streaming}
                composerHasText={input.trim().length > 0}
                onSelectPrompt={(prompt) => void submitPrompt(prompt)}
              />
            </div>
          </div>
        ) : (
          <>
            <div
              ref={scrollRef}
              onScroll={handleScrollMessages}
              className="relative flex-1 overflow-y-auto px-2.5 py-3 sm:px-6 sm:py-6"
            >
              <div className="mx-auto w-full max-w-5xl space-y-3 sm:space-y-6">
                {messages.map((msg, idx) => {
                  let precedingUserPrompt: string | null = null;
                  if (msg.role === 'assistant') {
                    for (let j = idx - 1; j >= 0; j--) {
                      if (messages[j].role === 'user') {
                        precedingUserPrompt = messages[j].content;
                        break;
                      }
                    }
                  }
                  return (
                    <ChatMessageRow
                      key={msg.id}
                      msg={msg}
                      isLatestMessage={idx === messages.length - 1}
                      precedingUserPrompt={precedingUserPrompt}
                      isCopied={copiedId === msg.id}
                      streaming={streaming}
                      hasSignedInProfile={Boolean(userProfile)}
                      hasConnectedQpu={hasConnectedQpu}
                      onCopy={handleCopyMessage}
                      onRetryPrompt={(prompt) => void submitPrompt(prompt)}
                      onRunAttackPrompt={handleRunAttackPrompt}
                      onEditUserPrompt={handleEditUserPrompt}
                      onOpenQpuConnect={onOpenQpuConnect}
                      onNavigateTab={onNavigateTab}
                      onLoadQasmToComposer={onLoadQasmToComposer}
                      onRunInlineResearch={onRunInlineResearch}
                      onOpenKnowledgeStudio={onOpenKnowledgeStudio}
                      onFormalizeToWiki={onFormalizeToWiki}
                    />
                  );
                })}

                {/* Contextual Follow-up Suggested Prompts beneath last completed reply */}
                {showFollowupRow && followupPrompts.length > 0 && (
                  <div className="pt-0.5" aria-label="Suggested next questions">
                    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-[#8C919F]">
                      <Sparkles className="h-3 w-3 text-emphasis" aria-hidden="true" />
                      Ask next
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {followupPrompts.map((suggestion, i) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => void submitPrompt(suggestion)}
                          style={{ animationDelay: `${120 + i * 70}ms` }}
                          className="wb-rise-in wb-idea-card group flex min-h-[38px] items-center gap-2 rounded-xl border border-white/[0.08] bg-[#13151A]/95 px-3.5 py-2 text-left text-[12.5px] text-[#D4D8E5] transition-colors hover:border-[#ff4d00]/50 hover:bg-[#191C24] hover:text-white"
                        >
                          <span>{suggestion}</span>
                          <ArrowUp className="wb-idea-arrow h-3.5 w-3.5 shrink-0 rotate-45 text-emphasis opacity-55" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Floating Jump-to-Latest Button when Scrolled Up */}
            {showScrollToBottom && (
              <div className="pointer-events-none absolute inset-x-0 bottom-[118px] sm:bottom-[152px] z-20 flex justify-center px-4">
                <button
                  type="button"
                  onClick={scrollToLatest}
                  className="pointer-events-auto flex min-h-[36px] sm:min-h-0 items-center gap-1.5 rounded-full border border-white/[0.14] bg-[#14161D]/95 px-3.5 py-1.5 text-xs font-medium text-white shadow-[0_12px_28px_-8px_rgba(0,0,0,0.85)] transition-colors hover:border-[#ff4d00]/60 hover:bg-[#1C1F2B]"
                >
                  <ArrowDown className="h-3.5 w-3.5 text-emphasis" />
                  <span>Jump to latest</span>
                </button>
              </div>
            )}

            {/* Bottom Docked Compact Unified Composer (no nested backdrop-blur around .wb-chat-box) */}
            <div className="border-t border-white/[0.08] bg-[#0E1016]/96 px-2.5 py-2.5 sm:px-6 sm:py-3">
              <div className="mx-auto w-full max-w-5xl">{renderUnifiedComposer('docked')}</div>
            </div>
          </>
        )}
      </div>

      {/* Responsive GitHub OAuth & File Upload Picker Modal / Bottom Sheet */}
      {workspacePickerMounted && (
        <Suspense fallback={null}>
      <ChatWorkspacePickerModal
        open={workspacePickerOpen}
        initialTab={workspacePickerTab}
        attachedFiles={attachedFiles}
        onClose={() => setWorkspacePickerOpen(false)}
        onAddFiles={handleAddRunnableFiles}
        onRemoveFile={handleRemoveRunnableFile}
        onRunFilesNow={handleRunFilesImmediately}
      />
        </Suspense>
      )}
    </div>
  );
};
