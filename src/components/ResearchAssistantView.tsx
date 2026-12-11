import React, { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import { createSecureId } from '../lib/cryptoRandom';
import { getWorkbenchSessionId } from '../lib/sessionId';
import {
  ResearchAgentModel,
  ResearchFollowupTurn,
  ResearchInteractionSnapshot,
  ResearchToolScope,
  SavedResearchReport,
  TokenActionKey,
  UserProfileDoc,
} from '../types/workbench';
import { TOKEN_FEE_SCHEDULE } from '../config/tiers';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ResearchAssistantViewProps {
  onShowToast?: (msg: string) => void;
  userProfile?: UserProfileDoc | null;
  savedReports?: SavedResearchReport[];
  onSaveReport?: (report: Omit<SavedResearchReport, 'ownerId' | 'updatedAtMs'>) => Promise<void>;
  onDeleteReport?: (reportId: string) => Promise<void>;
  onDiscussInChat?: (summary: string) => void;
  onLoadQasmToComposer?: (qasm: string) => void;
  onBillTokenAction?: (action: TokenActionKey) => Promise<boolean>;
}

const RESEARCH_PRESETS = [
  {
    title: 'QPU Hardware Benchmarks (2025–2026)',
    subtitle: 'IBM Heron r2 vs IonQ Forte vs QuEra Aquila fidelities & connectivity',
    prompt:
      'Compare the measured two-qubit gate error rates, coherence times (T1/T2), qubit topologies, and recent error-correction milestones across IBM Heron r2, IonQ Forte, QuEra Aquila, and Rigetti Ankaa-3. Include a structured comparison table and cite primary vendor or peer-reviewed sources.',
  },
  {
    title: 'Fault-Tolerant qLDPC & Surface Codes',
    subtitle: 'Break-even thresholds, syndrome extraction latency & decoder scaling',
    prompt:
      'Investigate the latest experimental demonstrations and architectural trade-offs between surface codes and qLDPC codes (including bivariate bicycle codes) for real-time syndrome decoding latency and physical-to-logical qubit overhead.',
  },
  {
    title: 'Lean 4 & Formal Hardware Verification',
    subtitle: 'Theorem proving for quantum compilers & fixed-point DSP/GPU kernels',
    prompt:
      'Survey current industrial and academic uses of Lean 4 and Coq/Rocq for formally verifying quantum circuit compilers, ZX-calculus rewrites, and deterministic fixed-point GPU/DSP kernels.',
  },
  {
    title: 'DeepMind FQC & Ecosystem Audit',
    subtitle: 'Audit google-deepmind/formal-quantum-computation & core JAX/Lean repos',
    prompt:
      'Perform a comprehensive technical audit of https://github.com/google-deepmind/formal-quantum-computation (QuantumComputation, QuantumComputationSpecs, discoveries branch, Lean 4 QHL with classical variables, resource counting) and the broader https://github.com/google-deepmind ecosystem (formal-papers, alphageometry, ferminet, torax, optax, chex, mctx, penzai, mujoco, alphafold3, WeatherNext), detailing architecture, verification guarantees, and gaps.',
  },
];

const REPORT_TEMPLATES = [
  {
    id: 'structured',
    label: 'Executive + Data Table + Citations',
    instruction:
      'Structure the report with: 1. Executive Summary, 2. Comparative Technical Analysis (include a markdown data table), 3. Key Quantitative Findings & Risks, 4. Cited Sources.',
  },
  {
    id: 'literature',
    label: 'Technical Literature Survey',
    instruction:
      'Structure the report as a rigorous literature & engineering survey with methodology comparisons, empirical benchmarks, open limitations, and inline source citations.',
  },
  {
    id: 'brief',
    label: 'Concise Decision Brief',
    instruction:
      'Keep the report crisp and decision-oriented: Summary Verdict, Evidence Matrix, Trade-Offs, and Verified References.',
  },
];

function safeParseCitationDomain(url?: string): string {
  if (!url) return 'Web Source';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Web Source';
  }
}

function normalizeResearchSnapshot(
  raw: Partial<ResearchInteractionSnapshot> | null | undefined,
  fallback: {
    interactionId: string;
    agent: ResearchAgentModel;
    collaborativePlanning: boolean;
  },
): ResearchInteractionSnapshot {
  const rawThoughts = Array.isArray(raw?.thoughts) ? raw.thoughts : [];
  const thoughts = rawThoughts
    .filter((item): item is NonNullable<typeof item> => item !== null && item !== undefined)
    .map((item, idx) => {
      if (typeof item === 'string') {
        return { id: `thought_${idx}`, text: item };
      }
      return {
        id: typeof item.id === 'string' && item.id ? item.id : `thought_${idx}`,
        text: typeof item.text === 'string' ? item.text : '',
      };
    })
    .filter((item) => item.text.length > 0);

  const rawSearchSteps = Array.isArray(raw?.searchSteps) ? raw.searchSteps : [];
  const searchSteps = rawSearchSteps
    .filter((item): item is NonNullable<typeof item> => item !== null && item !== undefined)
    .map((item, idx) => {
      if (typeof item === 'string') {
        return { id: `search_${idx}`, queries: [item] };
      }
      const queries = Array.isArray(item.queries)
        ? item.queries.filter((q): q is string => typeof q === 'string' && q.length > 0)
        : [];
      return {
        id: typeof item.id === 'string' && item.id ? item.id : `search_${idx}`,
        queries,
      };
    })
    .filter((step) => step.queries.length > 0);

  const rawVisited = Array.isArray(raw?.visitedUrls) ? raw.visitedUrls : [];
  const visitedUrls = rawVisited.filter((u): u is string => typeof u === 'string' && u.length > 0);

  const rawCitations = Array.isArray(raw?.citations) ? raw.citations : [];
  const citations = rawCitations
    .filter((c): c is NonNullable<typeof c> => Boolean(c) && typeof c === 'object')
    .map((c, idx) => ({
      title:
        typeof c.title === 'string' && c.title.trim()
          ? c.title
          : safeParseCitationDomain(typeof c.url === 'string' ? c.url : undefined) ||
            `Source ${idx + 1}`,
      url: typeof c.url === 'string' ? c.url : '',
      snippet: typeof c.snippet === 'string' ? c.snippet : undefined,
    }));

  const rawCodeSteps = Array.isArray(raw?.codeSteps) ? raw.codeSteps : [];
  const codeSteps = rawCodeSteps
    .filter((c): c is NonNullable<typeof c> => Boolean(c) && typeof c === 'object')
    .map((c, idx) => ({
      id: typeof c.id === 'string' && c.id ? c.id : `code_${idx}`,
      language: typeof c.language === 'string' ? c.language : undefined,
      code: typeof c.code === 'string' ? c.code : undefined,
      output: typeof c.output === 'string' ? c.output : undefined,
    }));

  const rawImages = Array.isArray(raw?.images) ? raw.images : [];
  const images = rawImages
    .filter((img): img is NonNullable<typeof img> => Boolean(img) && typeof img === 'object')
    .map((img, idx) => ({
      id: typeof img.id === 'string' && img.id ? img.id : `img_${idx}`,
      mimeType: typeof img.mimeType === 'string' && img.mimeType ? img.mimeType : 'image/png',
      data: typeof img.data === 'string' ? img.data : undefined,
      uri: typeof img.uri === 'string' ? img.uri : undefined,
    }));

  return {
    interactionId:
      typeof raw?.interactionId === 'string' && raw.interactionId
        ? raw.interactionId
        : fallback.interactionId,
    status: typeof raw?.status === 'string' && raw.status ? raw.status : 'in_progress',
    agent: fallback.agent,
    collaborativePlanning: fallback.collaborativePlanning,
    reportMarkdown: typeof raw?.reportMarkdown === 'string' ? raw.reportMarkdown : '',
    thoughts,
    searchSteps,
    visitedUrls,
    citations,
    codeSteps,
    images,
    error: typeof raw?.error === 'string' ? raw.error : undefined,
  };
}

const ElapsedTimerText: React.FC<{ active: boolean; startedAtMs: number; prefix?: string }> = memo(
  ({ active, startedAtMs, prefix = '' }) => {
    const [elapsedSec, setElapsedSec] = useState(0);

    useEffect(() => {
      if (!active || startedAtMs <= 0) {
        setElapsedSec(0);
        return;
      }
      const update = () => {
        setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)));
      };
      update();
      const id = window.setInterval(update, 1000);
      return () => window.clearInterval(id);
    }, [active, startedAtMs]);

    if (!active) return null;
    return <>{prefix}{elapsedSec}s</>;
  },
);

ElapsedTimerText.displayName = 'ElapsedTimerText';

export const ResearchAssistantView: React.FC<ResearchAssistantViewProps> = ({
  onShowToast,
  userProfile = null,
  savedReports = [],
  onSaveReport,
  onDeleteReport,
  onDiscussInChat,
  onLoadQasmToComposer,
  onBillTokenAction,
}) => {
  const [question, setQuestion] = useState('');
  const [agentModel, setAgentModel] = useState<ResearchAgentModel>('deep-research-preview-04-2026');
  const [toolScope, setToolScope] = useState<ResearchToolScope>('all');
  const [collaborativePlanning, setCollaborativePlanning] = useState(true);
  const [templateId, setTemplateId] = useState(REPORT_TEMPLATES[0].id);

  const [session, setSession] = useState<ResearchInteractionSnapshot | null>(null);
  const [phase, setPhase] = useState<
    'idle' | 'starting' | 'polling_plan' | 'awaiting_plan_approval' | 'polling_report' | 'completed' | 'failed'
  >('idle');
  const [planFeedback, setPlanFeedback] = useState('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [runStartedAtMs, setRunStartedAtMs] = useState(0);
  const [copiedReport, setCopiedReport] = useState(false);
  const [savingToCloud, setSavingToCloud] = useState(false);

  const [followupInput, setFollowupInput] = useState('');
  const [followupBusy, setFollowupBusy] = useState(false);
  const [followups, setFollowups] = useState<ResearchFollowupTurn[]>([]);
  const [lastFollowupInteractionId, setLastFollowupInteractionId] = useState<string | null>(null);

  // Progressive disclosure states for a calm, uncluttered layout
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  const [traceTab, setTraceTab] = useState<'reasoning' | 'queries' | 'sources'>('reasoning');

  const pollTimerRef = useRef<number | null>(null);
  const activePollIdRef = useRef<string | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);

  const stopPolling = () => {
    activePollIdRef.current = null;
    if (pollAbortRef.current) {
      pollAbortRef.current.abort();
      pollAbortRef.current = null;
    }
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopPolling();
  }, []);

  const startElapsedClock = () => {
    setRunStartedAtMs(Date.now());
  };

  const pollInteraction = async (
    interactionId: string,
    targetMode: 'plan' | 'report',
    usedAgent: ResearchAgentModel,
    isCollabPlan: boolean,
  ) => {
    activePollIdRef.current = interactionId;

    const tick = async () => {
      if (activePollIdRef.current !== interactionId) return;
      if (typeof document !== 'undefined' && document.hidden) {
        pollTimerRef.current = window.setTimeout(() => {
          void tick();
        }, 4500);
        return;
      }

      if (pollAbortRef.current) {
        pollAbortRef.current.abort();
      }
      const controller = new AbortController();
      pollAbortRef.current = controller;

      try {
        const res = await fetch(`/api/research/${encodeURIComponent(interactionId)}`, {
          headers: { 'x-wb-session-id': getWorkbenchSessionId() },
          signal: controller.signal,
        });
        const data = (await res.json()) as Partial<ResearchInteractionSnapshot> & { error?: string };

        if (activePollIdRef.current !== interactionId) return;

        if (!res.ok) {
          throw new Error(data.error || `Research status check failed (${res.status}).`);
        }

        const snapshot = normalizeResearchSnapshot(data, {
          interactionId,
          agent: usedAgent,
          collaborativePlanning: isCollabPlan,
        });

        setSession(snapshot);

        if (snapshot.status === 'completed') {
          stopPolling();
          if (targetMode === 'plan') {
            setPhase('awaiting_plan_approval');
          } else {
            setPhase('completed');
            setLastFollowupInteractionId(snapshot.interactionId);
            onShowToast?.('Compiled autonomous research report');
          }
          return;
        }

        if (snapshot.status === 'failed' || snapshot.status === 'cancelled') {
          stopPolling();
          setPhase('failed');
          setErrorBanner(
            snapshot.error || `Research task ended with status "${snapshot.status}".`,
          );
          return;
        }

        pollTimerRef.current = window.setTimeout(() => {
          void tick();
        }, 4500);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        stopPolling();
        setPhase('failed');
        setErrorBanner(
          err instanceof Error ? err.message : 'Unable to poll autonomous research progress.',
        );
      }
    };

    await tick();
  };

  const handleLaunchResearch = async (overridePrompt?: string) => {
    const prompt = (overridePrompt ?? question).trim();
    if (!prompt) return;

    if (onBillTokenAction) {
      const approved = await onBillTokenAction('research_launch');
      if (!approved) return;
    }

    stopPolling();
    setErrorBanner(null);
    setFollowups([]);
    setLastFollowupInteractionId(null);
    setPlanFeedback('');
    setPhase('starting');
    startElapsedClock();

    const template = REPORT_TEMPLATES.find((t) => t.id === templateId);

    try {
      const res = await fetch('/api/research', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-wb-session-id': getWorkbenchSessionId(),
        },
        body: JSON.stringify({
          prompt,
          agent: agentModel,
          collaborativePlanning,
          toolScope,
          reportFormat: template?.instruction,
        }),
      });
      const data = (await res.json()) as Partial<ResearchInteractionSnapshot> & { error?: string };
      if (!res.ok || !data.interactionId) {
        throw new Error(data.error || `Failed to start Deep Research (${res.status}).`);
      }

      const initialSnapshot = normalizeResearchSnapshot(data, {
        interactionId: data.interactionId,
        agent: agentModel,
        collaborativePlanning,
      });
      setSession(initialSnapshot);

      const targetMode = collaborativePlanning ? 'plan' : 'report';
      setPhase(collaborativePlanning ? 'polling_plan' : 'polling_report');
      await pollInteraction(data.interactionId, targetMode, agentModel, collaborativePlanning);
    } catch (err) {
      stopPolling();
      setPhase('failed');
      setErrorBanner(err instanceof Error ? err.message : 'Unable to start Deep Research.');
    }
  };

  const handleContinuePlan = async (approveAndRun: boolean) => {
    if (!session?.interactionId) return;
    const promptText = approveAndRun
      ? planFeedback.trim() || 'Plan looks good. Proceed with the investigation and compile the full report.'
      : planFeedback.trim();

    if (!approveAndRun && !promptText) return;

    const parentId = session.interactionId;
    stopPolling();
    setErrorBanner(null);
    setPhase('starting');
    startElapsedClock();

    try {
      const res = await fetch('/api/research', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-wb-session-id': getWorkbenchSessionId(),
        },
        body: JSON.stringify({
          prompt: promptText,
          agent: agentModel,
          collaborativePlanning: !approveAndRun,
          previousInteractionId: parentId,
          toolScope,
        }),
      });

      const data = (await res.json()) as Partial<ResearchInteractionSnapshot> & { error?: string };
      if (!res.ok || !data.interactionId) {
        throw new Error(data.error || `Failed to continue research plan (${res.status}).`);
      }

      // Critical: always update active interactionId to newly returned child ID
      const nextSnapshot = normalizeResearchSnapshot(data, {
        interactionId: data.interactionId,
        agent: agentModel,
        collaborativePlanning: !approveAndRun,
      });
      setSession(nextSnapshot);
      if (!approveAndRun) setPlanFeedback('');

      const targetMode = approveAndRun ? 'report' : 'plan';
      setPhase(approveAndRun ? 'polling_report' : 'polling_plan');
      await pollInteraction(data.interactionId, targetMode, agentModel, !approveAndRun);
    } catch (err) {
      stopPolling();
      setPhase('failed');
      setErrorBanner(
        err instanceof Error ? err.message : 'Unable to advance collaborative research plan.',
      );
    }
  };

  const handleAskFollowup = async () => {
    const q = followupInput.trim();
    const prevId = lastFollowupInteractionId || session?.interactionId;
    if (!q || !prevId || followupBusy) return;

    if (onBillTokenAction) {
      const approved = await onBillTokenAction('research_followup');
      if (!approved) return;
    }

    setFollowupInput('');
    const userTurn: ResearchFollowupTurn = {
      id: `rf_u_${Date.now()}`,
      role: 'user',
      content: q,
    };
    setFollowups((prev) => [...prev, userTurn]);
    setFollowupBusy(true);

    try {
      const res = await fetch('/api/research/followup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-wb-session-id': getWorkbenchSessionId(),
        },
        body: JSON.stringify({
          question: q,
          previousInteractionId: prevId,
        }),
      });
      const data = (await res.json()) as {
        interactionId?: string;
        answer?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Follow-up request failed (${res.status}).`);
      }

      if (data.interactionId) {
        setLastFollowupInteractionId(data.interactionId);
      }
      setFollowups((prev) => [
        ...prev,
        {
          id: `rf_a_${Date.now()}`,
          role: 'assistant',
          content: data.answer || 'No additional output returned.',
          interactionId: data.interactionId,
        },
      ]);
    } catch (err) {
      setFollowups((prev) => [
        ...prev,
        {
          id: `rf_e_${Date.now()}`,
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Unable to complete follow-up.',
          error: true,
        },
      ]);
    } finally {
      setFollowupBusy(false);
    }
  };

  const safeSavedReports = Array.isArray(savedReports)
    ? savedReports.filter((rep): rep is SavedResearchReport => Boolean(rep) && typeof rep === 'object')
    : [];
  const safeThoughts = Array.isArray(session?.thoughts) ? session.thoughts.filter(Boolean) : [];
  const safeSearchSteps = Array.isArray(session?.searchSteps) ? session.searchSteps.filter(Boolean) : [];
  const safeCitations = Array.isArray(session?.citations) ? session.citations.filter(Boolean) : [];
  const safeCodeSteps = Array.isArray(session?.codeSteps) ? session.codeSteps.filter(Boolean) : [];
  const safeImages = Array.isArray(session?.images) ? session.images.filter(Boolean) : [];
  const safeFollowups = Array.isArray(followups) ? followups.filter(Boolean) : [];
  const safeInteractionId = typeof session?.interactionId === 'string' ? session.interactionId : '';
  const safeReportMarkdown =
    typeof session?.reportMarkdown === 'string' ? session.reportMarkdown : '';
  const totalSearchQueries = (safeSearchSteps ?? []).reduce(
    (acc, step) =>
      acc +
      (Array.isArray(step?.queries)
        ? step.queries?.length ?? 0
        : typeof step === 'string'
        ? 1
        : 0),
    0,
  );

  const handleCopyMarkdown = () => {
    if (!safeReportMarkdown) return;
    navigator.clipboard?.writeText(safeReportMarkdown).catch(() => {});
    setCopiedReport(true);
    setTimeout(() => setCopiedReport(false), 1500);
  };

  const handleDownloadMarkdown = () => {
    if (!safeReportMarkdown) return;
    const sourcesBlock =
      safeCitations.length > 0
        ? `\n\n---\n\n## Verified Sources\n\n${safeCitations
            .map((c, idx) => `${idx + 1}. [${c?.title ?? `Source ${idx + 1}`}](${c?.url ?? ''})`)
            .join('\n')}`
        : '';
    const content = `${safeReportMarkdown}${sourcesBlock}`;
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workbench_research_${(safeInteractionId || 'report').slice(0, 12)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast?.('Exported research report (.md)');
  };

  const handleSaveCloudReport = async () => {
    if (!session || !safeReportMarkdown) return;
    if (!userProfile || !onSaveReport) {
      onShowToast?.('Sign in with a verified account to save reports to Firestore Cloud Library.');
      return;
    }
    setSavingToCloud(true);
    try {
      const firstHeading = safeReportMarkdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
      const derivedTitle = firstHeading || question.trim().slice(0, 96) || 'Deep Research Report';
      await onSaveReport({
        id: createSecureId('rep'),
        title: derivedTitle.slice(0, 160),
        prompt: question.trim() || derivedTitle,
        agent: session.agent,
        interactionId: safeInteractionId,
        reportMarkdown: safeReportMarkdown,
        citations: safeCitations.slice(0, 50),
      });
    } finally {
      setSavingToCloud(false);
    }
  };

  const handleLoadSavedReport = (rep: SavedResearchReport) => {
    stopPolling();
    setErrorBanner(null);
    const repCitations = Array.isArray(rep?.citations) ? rep.citations : [];
    const repInteractionId = typeof rep?.interactionId === 'string' ? rep.interactionId : rep?.id ?? '';
    const repAgent = rep?.agent ?? 'deep-research-preview-04-2026';
    setQuestion(typeof rep?.prompt === 'string' ? rep.prompt : '');
    setAgentModel(repAgent);
    setFollowups([]);
    setLastFollowupInteractionId(repInteractionId || null);
    setSession(
      normalizeResearchSnapshot(
        {
          interactionId: repInteractionId,
          status: 'completed',
          reportMarkdown: typeof rep?.reportMarkdown === 'string' ? rep.reportMarkdown : '',
          thoughts: [],
          searchSteps: [],
          visitedUrls: repCitations.map((c) => c?.url ?? '').filter(Boolean),
          citations: repCitations,
          codeSteps: [],
          images: [],
        },
        {
          interactionId: repInteractionId,
          agent: repAgent,
          collaborativePlanning: false,
        },
      ),
    );
    setPhase('completed');
    onShowToast?.(`Loaded saved report "${rep?.title || 'Untitled Report'}"`);
  };

  const isRunning = phase === 'starting' || phase === 'polling_plan' || phase === 'polling_report';

  const stageStatus = {
    plan:
      phase === 'polling_plan'
        ? 'active'
        : phase === 'awaiting_plan_approval' || phase === 'polling_report' || phase === 'completed'
        ? 'done'
        : 'idle',
    search:
      (phase === 'polling_report' && safeSearchSteps.length > 0)
        ? 'active'
        : phase === 'completed' || safeCitations.length > 0
        ? 'done'
        : phase === 'polling_report'
        ? 'active'
        : 'idle',
    verify:
      (phase === 'polling_report' && safeCodeSteps.length > 0)
        ? 'active'
        : phase === 'completed'
        ? 'done'
        : 'idle',
    report: phase === 'completed' ? 'done' : phase === 'polling_report' ? 'active' : 'idle',
  } as const;

  const activeTemplateLabel =
    REPORT_TEMPLATES.find((t) => t.id === templateId)?.label ?? 'Executive Brief';
  const activeDepthLabel =
    agentModel === 'deep-research-max-preview-04-2026' ? 'Max Depth' : 'Fast';
  const activeToolLabel =
    toolScope === 'all' ? 'All Tools' : toolScope === 'web_only' ? 'Web Only' : 'Code Only';

  const handleResetSession = () => {
    stopPolling();
    setSession(null);
    setPhase('idle');
    setErrorBanner(null);
    setFollowups([]);
    setLastFollowupInteractionId(null);
    setTraceOpen(false);
  };

  return (
    <div className="mx-auto max-w-[920px] space-y-5 px-4 py-5 sm:px-6 sm:py-7">
      {/* Calm Single-Row Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 shrink-0 text-[#FF5516]" />
            <h1 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-white">
              Deep Research
            </h1>
          </div>
          <p className="mt-0.5 text-xs text-[#8E94A6]">
            Local JEPA + Lean 4 synthesis. Configure depth or load saved briefs anytime.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {safeSavedReports.length > 0 && (
            <button
              type="button"
              onClick={() => setLibraryOpen((v) => !v)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                libraryOpen
                  ? 'border-[#FF5516]/50 bg-[#FF5516]/12 text-white'
                  : 'border-white/[0.1] bg-[#14161D] text-[#C8CDD9] hover:border-white/25 hover:text-white'
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5 text-[#FF5516]" />
              <span>Library ({safeSavedReports.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
              settingsOpen
                ? 'border-[#FF5516]/50 bg-[#FF5516]/12 text-white'
                : 'border-white/[0.1] bg-[#14161D] text-[#C8CDD9] hover:border-white/25 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Options</span>
          </button>

          {session && (
            <button
              type="button"
              onClick={handleResetSession}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/[0.1] bg-[#14161D] px-3 text-xs font-medium text-[#C8CDD9] hover:border-white/25 hover:text-white"
            >
              <Plus className="h-3.5 w-3.5 text-[#FF5516]" />
              <span>New</span>
            </button>
          )}
        </div>
      </header>

      {/* Collapsible Options Drawer (All Agent Depth, Plan Review, Tool Scope & Output Structure controls) */}
      {settingsOpen && (
        <div className="wb-axiom-slide-in rounded-xl border border-white/[0.09] bg-[#14161D] p-4 space-y-3.5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[#8E94A6]">Research Depth</div>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-[#0B0D12] p-1 text-xs">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setAgentModel('deep-research-preview-04-2026')}
                  className={`min-h-[34px] rounded-md px-2.5 font-medium transition-colors ${
                    agentModel === 'deep-research-preview-04-2026'
                      ? 'bg-[#FF5516] text-white'
                      : 'text-[#8E94A6] hover:text-white'
                  }`}
                >
                  Interactive Fast
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setAgentModel('deep-research-max-preview-04-2026')}
                  className={`min-h-[34px] rounded-md px-2.5 font-medium transition-colors ${
                    agentModel === 'deep-research-max-preview-04-2026'
                      ? 'bg-[#FF5516] text-white'
                      : 'text-[#8E94A6] hover:text-white'
                  }`}
                >
                  Max Depth
                </button>
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[#8E94A6]">Execution Flow</div>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setCollaborativePlanning((c) => !c)}
                className={`flex min-h-[42px] w-full items-center justify-between rounded-lg border px-3 text-xs font-medium transition-colors ${
                  collaborativePlanning
                    ? 'border-[#FF5516]/45 bg-[#FF5516]/10 text-white'
                    : 'border-white/[0.08] bg-[#0B0D12] text-[#9EA4B5] hover:text-white'
                }`}
              >
                <span>Plan Review Before Running</span>
                <span className="font-mono text-[11px]">
                  {collaborativePlanning ? 'ON' : 'AUTO-RUN'}
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 border-t border-white/[0.06] pt-3.5 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[#8E94A6]">Tool Scope</div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: 'Search + URLs + Code' },
                    { id: 'web_only', label: 'Web Only' },
                    { id: 'code_only', label: 'Code Only' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setToolScope(opt.id)}
                    className={`min-h-[34px] rounded-md border px-2.5 text-[11.5px] transition-colors ${
                      toolScope === opt.id
                        ? 'border-white/25 bg-white/[0.08] text-white'
                        : 'border-white/[0.07] bg-[#0B0D12] text-[#8E94A6] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="research-template-select"
                className="mb-1.5 block text-[11px] font-medium text-[#8E94A6]"
              >
                Output Structure
              </label>
              <select
                id="research-template-select"
                value={templateId}
                disabled={isRunning}
                onChange={(e) => setTemplateId(e.target.value)}
                className="min-h-[34px] w-full rounded-md border border-white/[0.1] bg-[#0B0D12] px-2.5 py-1.5 text-xs text-white focus:border-[#FF5516] focus:outline-none"
              >
                {REPORT_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Collapsible Cloud Library Drawer */}
      {libraryOpen && safeSavedReports.length > 0 && (
        <div className="wb-axiom-slide-in rounded-xl border border-white/[0.09] bg-[#14161D] p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-white">
              Saved Reports ({safeSavedReports.length})
            </span>
            <span className="font-mono text-[10.5px] text-[#7D8394]">Cloud Synced</span>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {safeSavedReports.map((rep, rIdx) => (
              <div
                key={rep?.id || `saved_rep_${rIdx}`}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0"
              >
                <button
                  type="button"
                  onClick={() => {
                    handleLoadSavedReport(rep);
                    setLibraryOpen(false);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="truncate text-[13px] font-medium text-white hover:text-[#FF8C5A]">
                    {rep?.title || 'Untitled Research Report'}
                  </div>
                  <div className="mt-0.5 font-mono text-[10.5px] text-[#7D8394] tabular-nums">
                    {rep?.citations?.length ?? 0} sources ·{' '}
                    {rep?.updatedAtMs ? new Date(rep.updatedAtMs).toLocaleDateString() : 'Saved'}
                  </div>
                </button>
                {onDeleteReport && rep?.id && (
                  <button
                    type="button"
                    onClick={() => void onDeleteReport(rep.id)}
                    className="rounded p-1.5 text-[#6B7182] hover:text-rose-400"
                    title="Delete saved report"
                    aria-label="Delete saved report"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Clean Unified Prompt Composer */}
      <div className="rounded-2xl border border-white/[0.11] bg-[#161820]/95 p-3.5 sm:p-4">
        <textarea
          rows={session ? 2 : 3}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && question.trim() && !isRunning) {
              e.preventDefault();
              void handleLaunchResearch();
            }
          }}
          placeholder="What would you like to investigate in depth?"
          className="w-full resize-none bg-transparent px-1 py-0.5 text-[14.5px] leading-relaxed text-white placeholder-[#747A8C] focus:outline-none"
        />

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            className="font-mono text-[11px] text-[#858B9D] transition-colors hover:text-white tabular-nums"
            title="Click to adjust research options"
          >
            {activeDepthLabel} · {collaborativePlanning ? 'Plan review' : 'Auto-run'} · {activeToolLabel} · {activeTemplateLabel}
          </button>

          <div className="flex items-center gap-2">
            {isRunning && (
              <button
                type="button"
                onClick={() => {
                  stopPolling();
                  setPhase('idle');
                }}
                className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111319] px-3 text-xs font-medium text-[#D4D4DC] hover:text-white"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </button>
            )}
            <button
              type="button"
              disabled={!question.trim() || isRunning}
              onClick={() => void handleLaunchResearch()}
              className="flex min-h-[36px] items-center gap-2 rounded-lg bg-[#FF5516] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#FF6A33] disabled:bg-white/[0.08] disabled:text-[#6B6B76]"
            >
              {isRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>
                {isRunning
                  ? 'Investigating…'
                  : `Start Research · ${TOKEN_FEE_SCHEDULE.research_launch.tokens.toLocaleString('en-US')} tok`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Quiet Starter Prompts (Only when idle & no active session) */}
      {phase === 'idle' && !session && (
        <div className="space-y-2">
          <div className="px-1 text-[11px] font-medium text-[#7D8394]">Suggested topics</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {RESEARCH_PRESETS.map((preset) => (
              <button
                key={preset.title}
                type="button"
                onClick={() => {
                  setQuestion(preset.prompt);
                  void handleLaunchResearch(preset.prompt);
                }}
                className="rounded-xl border border-white/[0.08] bg-[#14161D]/85 px-3.5 py-3 text-left transition-colors hover:border-white/[0.2] hover:bg-[#191C25]"
              >
                <div className="flex items-center gap-2 text-[12.5px] font-medium text-white">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[#FF5516]" />
                  <span className="truncate">{preset.title}</span>
                </div>
                <p className="mt-1 line-clamp-1 text-[11.5px] text-[#8B91A3]">{preset.subtitle}</p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Error Banner */}
      {errorBanner && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-[#180B0E] px-4 py-3 text-xs text-rose-200">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => void handleLaunchResearch()}
            className="flex items-center gap-1.5 rounded-md border border-rose-400/40 px-2.5 py-1 font-medium text-white hover:bg-rose-500/20"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Active Single-Column Investigation & Report Workspace */}
      {session && (
        <div className="space-y-4">
          {/* Calm Collapsible Investigation Progress Bar (Replaces 5-card cluttered sidebar!) */}
          <div className="rounded-xl border border-white/[0.08] bg-[#14161D]">
            <button
              type="button"
              onClick={() => setTraceOpen((v) => !v)}
              className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.02]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                {traceOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8B91A3]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#8B91A3]" />
                )}
                {phase === 'completed' ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : phase === 'failed' ? (
                  <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-rose-400" />
                ) : phase === 'awaiting_plan_approval' ? (
                  <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
                ) : (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#FF5516]" />
                )}
                <span className="text-[12.5px] font-medium text-white">
                  {isRunning ? (
                    <>
                      {phase === 'polling_plan' ? '1. Planning' : 'Investigating'}
                      <ElapsedTimerText active={isRunning} startedAtMs={runStartedAtMs} prefix=" · " />
                    </>
                  ) : phase === 'awaiting_plan_approval' ? (
                    'Plan ready for approval'
                  ) : phase === 'completed' ? (
                    'Investigation verified'
                  ) : (
                    session.status
                  )}
                </span>

                {/* Compact Inline Pipeline Steps */}
                <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[10.5px] text-[#7D8394]">
                  {(
                    [
                      { key: 'plan', label: 'Plan', state: stageStatus.plan },
                      { key: 'search', label: 'Search', state: stageStatus.search },
                      { key: 'verify', label: 'Verify', state: stageStatus.verify },
                      { key: 'report', label: 'Report', state: stageStatus.report },
                    ] as const
                  ).map((st, idx) => (
                    <React.Fragment key={st.key}>
                      {idx > 0 && <span className="text-white/20">→</span>}
                      <span
                        className={
                          st.state === 'done'
                            ? 'text-emerald-300'
                            : st.state === 'active'
                            ? 'text-[#FF8C5A]'
                            : 'text-[#686E80]'
                        }
                      >
                        {st.label}
                      </span>
                    </React.Fragment>
                  ))}
                </span>
              </div>

              <span className="font-mono text-[11px] text-[#8E94A6] tabular-nums">
                {totalSearchQueries} queries · {safeCitations.length} sources · {safeThoughts.length} steps
              </span>
            </button>

            {traceOpen && (
              <div className="wb-axiom-slide-in border-t border-white/[0.07] px-4 py-3 space-y-3">
                <div className="flex flex-wrap items-center gap-4 border-b border-white/[0.06] pb-2 text-xs">
                  {(
                    [
                      { id: 'reasoning', label: `Reasoning (${safeThoughts.length})`, icon: Sparkles },
                      {
                        id: 'queries',
                        label: `Queries & Code (${totalSearchQueries + safeCodeSteps.length})`,
                        icon: Globe,
                      },
                      { id: 'sources', label: `Sources (${safeCitations.length})`, icon: BookOpen },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setTraceTab(tab.id)}
                        className={`inline-flex items-center gap-1.5 pb-1 font-medium transition-colors ${
                          traceTab === tab.id
                            ? 'text-white underline decoration-[#FF5516] decoration-2 underline-offset-8'
                            : 'text-[#8B91A3] hover:text-white'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {traceTab === 'reasoning' && (
                  <div className="max-h-60 space-y-2 overflow-y-auto text-xs leading-relaxed text-[#B6BCCB]">
                    {safeThoughts.length === 0 ? (
                      <p className="text-[#7D8394]">No reasoning trace recorded yet.</p>
                    ) : (
                      safeThoughts.map((th, idx) => (
                        <div
                          key={typeof th === 'string' ? `th_${idx}` : th?.id || `th_${idx}`}
                          className="rounded-lg border border-white/[0.05] bg-[#0E1016] px-3 py-2"
                        >
                          {typeof th === 'string' ? th : th?.text ?? ''}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {traceTab === 'queries' && (
                  <div className="max-h-64 space-y-2.5 overflow-y-auto font-mono text-[11px]">
                    {safeSearchSteps.length === 0 && safeCodeSteps.length === 0 ? (
                      <p className="font-sans text-xs text-[#7D8394]">
                        No queries or code verification steps recorded yet.
                      </p>
                    ) : (
                      <>
                        {safeSearchSteps.flatMap((step, sIdx) => {
                          const queries = Array.isArray(step?.queries)
                            ? step.queries
                            : typeof step === 'string'
                            ? [step]
                            : [];
                          const stepId =
                            typeof step === 'string' ? `step_${sIdx}` : step?.id || `step_${sIdx}`;
                          return queries.map((q, idx) => (
                            <div
                              key={`${stepId}_${idx}`}
                              className="rounded border border-white/[0.06] bg-[#0E1016] px-2.5 py-1.5 text-[#D4D8E4]"
                            >
                              {q}
                            </div>
                          ));
                        })}
                        {safeCodeSteps.map((cs, cIdx) => (
                          <div
                            key={cs?.id || `code_step_${cIdx}`}
                            className="rounded border border-white/[0.06] bg-[#090B10] p-2.5 text-[#D4D8E4]"
                          >
                            {cs?.code && (
                              <pre className="overflow-x-auto text-[10.5px] text-[#A1A8BA]">
                                <code>{cs.code}</code>
                              </pre>
                            )}
                            {cs?.output && (
                              <div className="mt-1.5 flex items-start gap-1.5 border-t border-white/[0.06] pt-1.5 text-emerald-300">
                                <Code2 className="mt-0.5 h-3 w-3 shrink-0" />
                                <span>{cs.output}</span>
                              </div>
                            )}
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                )}

                {traceTab === 'sources' && (
                  <div className="max-h-64 divide-y divide-white/[0.06] overflow-y-auto">
                    {safeCitations.length === 0 ? (
                      <p className="text-xs text-[#7D8394]">No cited sources recorded yet.</p>
                    ) : (
                      safeCitations.map((src, idx) => {
                        const srcUrl = typeof src?.url === 'string' ? src.url : '';
                        const srcTitle =
                          typeof src?.title === 'string' && src.title.trim()
                            ? src.title
                            : safeParseCitationDomain(srcUrl) || `Source ${idx + 1}`;
                        let safeHref: string | null = null;
                        try {
                          const parsed = new URL(srcUrl);
                          if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                            safeHref = parsed.toString();
                          }
                        } catch {
                          safeHref = null;
                        }
                        return safeHref ? (
                          <a
                            key={`${safeHref}-${idx}`}
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-start justify-between gap-2 py-2 text-xs hover:text-[#FF8C5A]"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-white line-clamp-1">
                                {idx + 1}. {srcTitle}
                              </div>
                              <div className="truncate font-mono text-[10.5px] text-[#7D8394]">
                                {safeHref}
                              </div>
                            </div>
                            <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7D8394]" />
                          </a>
                        ) : (
                          <div key={`${srcUrl}-${idx}`} className="py-2 text-xs">
                            <div className="font-medium text-white">
                              {idx + 1}. {srcTitle}
                            </div>
                            {srcUrl && (
                              <div className="truncate font-mono text-[10.5px] text-[#7D8394]">
                                {srcUrl}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Plan Review Banner (Only when awaiting approval) */}
          {phase === 'awaiting_plan_approval' && (
            <div className="rounded-xl border border-amber-500/35 bg-[#151109] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                  <Terminal className="h-4 w-4" />
                  <span>Review Proposed Plan</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleContinuePlan(true)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#FF5516] px-4 text-xs font-semibold text-white hover:bg-[#FF6A33]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Approve &amp; Compile Report</span>
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={planFeedback}
                  onChange={(e) => setPlanFeedback(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && planFeedback.trim()) {
                      e.preventDefault();
                      void handleContinuePlan(false);
                    }
                  }}
                  placeholder="Optional: adjust scope or add sub-questions…"
                  className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D12] px-3 py-2 text-xs text-white placeholder-[#6B7182] focus:border-[#FF5516] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!planFeedback.trim()}
                  onClick={() => void handleContinuePlan(false)}
                  className="rounded-lg border border-white/[0.12] bg-[#14161D] px-3.5 py-2 text-xs font-medium text-white hover:border-white/30 disabled:opacity-40"
                >
                  Refine
                </button>
              </div>
            </div>
          )}

          {/* Clean Full-Width Compiled Report Surface */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#161820]/95 p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-3.5">
              <div className="flex items-center gap-2">
                {phase === 'completed' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : (
                  <FileText className="h-4 w-4 text-[#FF5516]" />
                )}
                <h2 className="font-display text-base font-semibold text-white">
                  {phase === 'awaiting_plan_approval'
                    ? 'Proposed Investigation Plan'
                    : 'Research Report'}
                </h2>
              </div>

              {safeReportMarkdown && (
                <div className="flex flex-wrap items-center gap-2">
                  {phase === 'completed' && onDiscussInChat && (
                    <button
                      type="button"
                      onClick={() => {
                        const excerpt = safeReportMarkdown.slice(0, 1400);
                        onDiscussInChat(
                          `Solve and auto-configure the quantum computer mesh based on this Deep Research report:\n\nQuestion: ${question}\n\nSummary Excerpt:\n${excerpt}`,
                        );
                      }}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#FF5516] px-3 text-xs font-medium text-white hover:bg-[#FF6A33]"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span>Continue in Chat</span>
                    </button>
                  )}
                  {phase === 'completed' && onSaveReport && (
                    <button
                      type="button"
                      disabled={savingToCloud}
                      onClick={() => void handleSaveCloudReport()}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#111319] px-3 text-xs text-emerald-300 hover:border-emerald-400/40 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{savingToCloud ? 'Saving…' : 'Save'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyMarkdown}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 text-xs text-[#C8CDD9] hover:text-white"
                  >
                    {copiedReport ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedReport ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadMarkdown}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 text-xs text-[#C8CDD9] hover:text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>.md</span>
                  </button>
                </div>
              )}
            </div>

            {safeReportMarkdown ? (
              <article className="mt-5 max-w-[68ch]">
                <MarkdownRenderer
                  markdown={safeReportMarkdown}
                  onLoadQasmToComposer={onLoadQasmToComposer}
                />
              </article>
            ) : (
              <div className="flex flex-col items-center justify-center py-14 text-center">
                <Loader2 className="h-5 w-5 animate-spin text-[#FF5516]" />
                <div className="mt-3 text-sm font-medium text-white">
                  {phase === 'polling_plan'
                    ? 'Drafting research plan…'
                    : 'Synthesizing & verifying report…'}
                </div>
                <div className="mt-1 font-mono text-xs text-[#7D8394] tabular-nums">
                  <ElapsedTimerText active={isRunning} startedAtMs={runStartedAtMs} />
                </div>
              </div>
            )}

            {safeImages.length > 0 && (
              <div className="mt-6 space-y-3 border-t border-white/[0.08] pt-5">
                <div className="text-xs font-semibold text-white">
                  Figures ({safeImages.length})
                </div>
                <div className="grid grid-cols-1 gap-4">
                  {safeImages.map((img, iIdx) => {
                    const src = img?.data
                      ? `data:${img?.mimeType || 'image/png'};base64,${img.data}`
                      : img?.uri;
                    if (!src) return null;
                    return (
                      <div
                        key={img?.id || `fig_${iIdx}`}
                        className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#090B10] p-2"
                      >
                        <img
                          src={src}
                          alt="Research data visualization"
                          referrerPolicy="no-referrer"
                          className="max-h-[420px] w-full object-contain"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Clean Follow-Up Input Bar */}
          {phase === 'completed' && (
            <div className="rounded-xl border border-white/[0.08] bg-[#14161D] p-4 space-y-3">
              {safeFollowups.length > 0 && (
                <div className="space-y-2.5">
                  {safeFollowups.map((turn, fIdx) => (
                    <div
                      key={turn?.id || `followup_${fIdx}`}
                      className={`rounded-lg px-3.5 py-2.5 text-[13px] leading-relaxed ${
                        turn?.role === 'user'
                          ? 'ml-8 border border-white/[0.08] bg-[#1B1E28] text-white'
                          : turn?.error
                          ? 'border border-rose-500/35 bg-[#1C0E12] text-rose-200'
                          : 'border border-white/[0.06] bg-[#0F1117] text-[#D8DCE8]'
                      }`}
                    >
                      {turn?.role === 'user' ? (
                        <div>{turn?.content ?? ''}</div>
                      ) : (
                        <MarkdownRenderer
                          markdown={typeof turn?.content === 'string' ? turn.content : ''}
                          onLoadQasmToComposer={onLoadQasmToComposer}
                          compact={true}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={followupInput}
                  onChange={(e) => setFollowupInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && followupInput.trim()) {
                      e.preventDefault();
                      void handleAskFollowup();
                    }
                  }}
                  placeholder={`Ask a follow-up (${TOKEN_FEE_SCHEDULE.research_followup.unitLabel})…`}
                  className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D12] px-3.5 text-xs text-white placeholder-[#6D7384] focus:border-[#FF5516] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!followupInput.trim() || followupBusy}
                  onClick={() => void handleAskFollowup()}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FF5516] text-white hover:bg-[#FF6A33] disabled:bg-white/[0.08] disabled:text-[#6B6B76]"
                  aria-label="Send follow-up question"
                >
                  {followupBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowUp className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
