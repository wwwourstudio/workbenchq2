import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { verificationLabel } from '../lib/verificationLabel';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  FilePlus2,
  GitBranch,
  List,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
  Swords,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { buildApiHeaders } from '../lib/authHeaders';
import {
  GateEnvelope,
  NavTab,
  StepBatchReport,
  UserProfileDoc,
  WikiChatMessage,
  WikiDomainId,
  WikiPaperDoc,
  WikiSortMode,
} from '../types/workbench';
import type { AgentJepaFabricState, UniversalDomainId } from '../engine/agentJepaFabric';
import type { JepaWorldModelState } from '../engine/jepaEngine';
import {
  compileAndRepairLeanApi,
  draftVerifyAndTeachPaper,
  formatPaperBibTeX,
  formatPaperMarkdown,
  generateArticleQaEntry,
  JepaTeachResult,
  LeanCompileRepairResponse,
  processLocalWikiChat,
  sortWikiPapers,
  WIKI_DOMAIN_META,
  WIKI_DOMAINS,
} from '../engine/leanWikiEngine';
import {
  ArmyCadenceMode,
  ArmyCampaignFocus,
  ArmyDivisionId,
  CADENCE_SECONDS,
  computeJepaSuperheroTier,
  findRelatedWikiArticles,
  loadAgentArmyState,
  recordArmyTrainingCycle,
  saveAgentArmyState,
  scaleAgentArmyBattalions,
  selectWeakestWikiDomain,
  WikiAgentArmyState,
} from '../engine/wikiAgentArmyEngine';
import { WikiAgentArmyPanel } from './WikiAgentArmyPanel';

interface LeanWikiViewProps {
  papers: WikiPaperDoc[];
  onPublishPaper: (paper: WikiPaperDoc) => Promise<void>;
  onUpdatePaper: (paper: WikiPaperDoc) => void;
  onDeletePaper: (paperId: string) => Promise<void>;
  onTeachJepa: (domain: UniversalDomainId, repairedLean: string) => JepaTeachResult;
  envelope: GateEnvelope;
  jepaState: JepaWorldModelState;
  fabric: AgentJepaFabricState;
  latestReport: StepBatchReport | null;
  userProfile: UserProfileDoc | null;
  cloudSynced: boolean;
  onNavigate: (tab: NavTab) => void;
}

const MAX_AUTO_PAPERS = 80;

const BROKEN_REPAIRABLE_LEAN = `import Library.Core.Q15Bounds
open WorkBenchQ.Core

theorem wiki_stress_broken_draft :
    envelopeValid {
      epsQ15 := 144,
      maxSqErrQ15 := 2048,
      minMarginQ15 := 512,
      clampAlphaQ15 := 12,
      subEpsDriftCapQ15 := 576,
      maxResyncTicks := 0
    } := by
  nlinarith
  sorry`;

const UNSOUND_QUARANTINE_LEAN = `import Library.Core.Q15Bounds
open WorkBenchQ.Core

theorem unsound_contradiction_attempt : 0 = 1 := by
  sorry`;

function formatTimeAgo(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 15) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export const LeanWikiView: React.FC<LeanWikiViewProps> = ({
  papers,
  onPublishPaper,
  onUpdatePaper,
  onDeletePaper,
  onTeachJepa,
  envelope,
  jepaState,
  fabric,
  latestReport,
  userProfile,
  cloudSynced,
  onNavigate,
}) => {
  const [workspaceMode, setWorkspaceMode] = useState<'article' | 'army' | 'compiler'>('article');
  const [searchQuery, setSearchQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState<WikiDomainId | 'all'>('all');
  const [sortMode, setSortMode] = useState<WikiSortMode>('newest');
  const [indexMode, setIndexMode] = useState<'articles' | 'qa' | 'graph'>('articles');
  const [mobileIndexOpen, setMobileIndexOpen] = useState(false);
  const [mobileInfoboxOpen, setMobileInfoboxOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);

  const [selectedPaperId, setSelectedPaperId] = useState<string>(papers[0]?.id ?? '');
  const [expandedQaIds, setExpandedQaIds] = useState<Record<string, boolean>>({});
  const [showProofCode, setShowProofCode] = useState<boolean>(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // In-article user Q&A input
  const [articleQuestion, setArticleQuestion] = useState('');

  // AGI Agent Army persistent state (trains own agents -> trains JEPA)
  const [army, setArmy] = useState<WikiAgentArmyState>(() => loadAgentArmyState(papers, fabric));

  useEffect(() => {
    saveAgentArmyState(army);
  }, [army]);

  // Continuous Self-Writing & Self-Improving Engine state
  const [autoEvolve, setAutoEvolve] = useState<boolean>(true);
  const [isDrafting, setIsDrafting] = useState<boolean>(false);
  const [draftStage, setDraftStage] = useState<string>('');
  const [secondsToNextWrite, setSecondsToNextWrite] = useState<number>(
    CADENCE_SECONDS[army.cadence],
  );
  const [evolveEpoch, setEvolveEpoch] = useState<number>(papers.length + 1);
  const [latestPublishedPaper, setLatestPublishedPaper] = useState<WikiPaperDoc | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Compiler & Self-Repair Studio state
  const [studioLeanSource, setStudioLeanSource] = useState<string>(BROKEN_REPAIRABLE_LEAN);
  const [studioWitnessSource, setStudioWitnessSource] = useState<string>('');
  const [studioTitle, setStudioTitle] = useState<string>(
    'Auto-Repaired Q15 Envelope Bound Certification',
  );
  const [studioDomain, setStudioDomain] = useState<WikiDomainId>('quantum_control');
  const [studioRunning, setStudioRunning] = useState<boolean>(false);
  const [studioResult, setStudioResult] = useState<LeanCompileRepairResponse | null>(null);

  // Local Wiki Agent Chat state (slide-over drawer)
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<WikiChatMessage[]>([
    {
      id: 'wiki_welcome',
      role: 'assistant',
      content:
        'Local Wiki & AGI Agent Army Assistant ready (100% deterministic Q15 · zero external LLM required). Ask about any verified theorem, sort or filter articles, say **"Deploy army campaign"**, or say **"Write a paper on surface-code crosstalk"** to compile, verify, train our agents, and distill into JEPA.',
      createdAtMs: Date.now(),
    },
  ]);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const draftingRef = useRef<boolean>(false);
  const articleTopRef = useRef<HTMLDivElement | null>(null);

  // Keyboard shortcut `/` to focus encyclopedia search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      if (e.key === 'Escape') {
        setMobileIndexOpen(false);
        setChatDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Keep selectedPaperId valid when papers list changes
  useEffect(() => {
    if (papers.length === 0) return;
    if (!papers.some((p) => p.id === selectedPaperId)) {
      setSelectedPaperId(papers[0].id);
    }
  }, [papers, selectedPaperId]);

  const filteredPapers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const byDomain =
      domainFilter === 'all' ? papers : papers.filter((p) => p.domain === domainFilter);
    const bySearch = !q
      ? byDomain
      : byDomain.filter((p) => {
          const qaBlob = p.qaPairs.map((item) => `${item.question} ${item.answer}`).join(' ');
          return `${p.title} ${p.abstract} ${p.theoremName} ${p.domain} ${qaBlob}`
            .toLowerCase()
            .includes(q);
        });
    return sortWikiPapers(bySearch, sortMode);
  }, [papers, domainFilter, searchQuery, sortMode]);

  const allQaEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = filteredPapers.flatMap((paper) =>
      paper.qaPairs.map((qa) => ({
        ...qa,
        paperId: paper.id,
        paperTitle: paper.title,
        domain: paper.domain,
        shaPrefix: paper.statementSha256.slice(0, 10),
      })),
    );
    if (!q) return list;
    return list.filter((item) =>
      `${item.question} ${item.answer} ${item.citedTheorem} ${item.paperTitle}`
        .toLowerCase()
        .includes(q),
    );
  }, [filteredPapers, searchQuery]);

  const activePaper = useMemo(
    () => papers.find((p) => p.id === selectedPaperId) ?? filteredPapers[0] ?? papers[0] ?? null,
    [papers, selectedPaperId, filteredPapers],
  );

  const relatedArticles = useMemo(
    () => (activePaper ? findRelatedWikiArticles(activePaper, papers) : []),
    [activePaper, papers],
  );

  const totalQaCount = useMemo(
    () => papers.reduce((acc, p) => acc + p.qaPairs.length, 0),
    [papers],
  );

  const weakestDomainInfo = useMemo(() => selectWeakestWikiDomain(papers), [papers]);
  const superheroTier = useMemo(
    () => computeJepaSuperheroTier(army, papers, fabric),
    [army, papers, fabric],
  );

  const activeTargetDomain: WikiDomainId =
    army.campaignFocus === 'auto_weakest' ? weakestDomainInfo.domain : army.campaignFocus;

  const handleDraftAndVerify = useCallback(
    async (opts?: {
      topic?: string;
      domainOverride?: WikiDomainId;
      exerciseAutoRepair?: boolean;
      focusNewPaper?: boolean;
      mode?: 'auto_evolution' | 'full_campaign' | 'article_hardening';
      targetPaperTitle?: string;
    }) => {
      if (draftingRef.current) return null;
      draftingRef.current = true;
      setIsDrafting(true);
      const nextSeq = evolveEpoch;
      setEvolveEpoch((prev) => prev + 1);

      const resolvedDomain = opts?.domainOverride ?? activeTargetDomain;
      const runMode = opts?.mode ?? 'auto_evolution';

      try {
        setDraftStage(
          `DIV-01 Axiomatics Corps drafting ${WIKI_DOMAIN_META[resolvedDomain].shortLabel} Lean 4 theorem…`,
        );
        await new Promise((r) => setTimeout(r, 180));

        setDraftStage('DIV-02 Red-Team Legion probing counter-examples & CEGIS repair…');
        const { paper, compileResult, teachResult } = await draftVerifyAndTeachPaper({
          ownerId: userProfile?.uid ?? 'local_operator',
          topic: opts?.topic,
          domainOverride: resolvedDomain,
          seq: nextSeq,
          envelope,
          jepaState,
          fabric,
          latestReport,
          exerciseAutoRepair: opts?.exerciseAutoRepair ?? true,
          onTeachJepa,
        });

        if (!paper) {
          setStatusNotice(
            `Quarantined unverified draft (${compileResult.diagnostics[0] ?? 'failed Tier-1 gate'}). Nothing added to Wiki.`,
          );
          return null;
        }

        setDraftStage('DIV-03 Curriculum Division training specialist agents…');
        await new Promise((r) => setTimeout(r, 150));

        setDraftStage(`DIV-04 Distillation Guard promoting JEPA Gen-${paper.jepaGeneration}…`);
        await onPublishPaper(paper);

        setArmy((prev) =>
          recordArmyTrainingCycle({
            army: prev,
            paper,
            teachResult,
            mode: runMode,
            targetPaperTitle: opts?.targetPaperTitle,
          }),
        );

        setLatestPublishedPaper(paper);
        setSecondsToNextWrite(CADENCE_SECONDS[army.cadence]);

        if (opts?.focusNewPaper) {
          setSelectedPaperId(paper.id);
          setWorkspaceMode('article');
        }
        return paper;
      } finally {
        draftingRef.current = false;
        setIsDrafting(false);
        setDraftStage('');
      }
    },
    [
      activeTargetDomain,
      army.cadence,
      envelope,
      evolveEpoch,
      fabric,
      jepaState,
      latestReport,
      onPublishPaper,
      onTeachJepa,
      userProfile?.uid,
    ],
  );

  // Continuous visible self-writing + AGI Agent Army -> JEPA training loop
  useEffect(() => {
    if (!autoEvolve) return;
    if (papers.length >= MAX_AUTO_PAPERS) return;

    const tick = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (draftingRef.current) return;

      setSecondsToNextWrite((prev) => {
        if (prev <= 1) {
          void handleDraftAndVerify({
            focusNewPaper: false,
            mode: 'auto_evolution',
            exerciseAutoRepair: true,
          });
          return CADENCE_SECONDS[army.cadence];
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(tick);
  }, [army.cadence, autoEvolve, handleDraftAndVerify, papers.length]);

  useEffect(() => {
    if (chatDrawerOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [chatMessages, chatDrawerOpen]);

  const handleSelectArticle = (paperId: string) => {
    setSelectedPaperId(paperId);
    setWorkspaceMode('article');
    setMobileIndexOpen(false);
    articleTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSelectPaperByTheorem = (theoremName: string) => {
    const match = papers.find((p) => p.theoremName === theoremName);
    if (match) {
      handleSelectArticle(match.id);
    }
  };

  const handleDeployFullCampaign = async () => {
    const published = await handleDraftAndVerify({
      domainOverride: activeTargetDomain,
      exerciseAutoRepair: true,
      focusNewPaper: false,
      mode: 'full_campaign',
    });
    if (published) {
      setStatusNotice(
        `Campaign complete: ${published.theoremName} verified, ${army.totalUnitsDeployed} agents upgraded, JEPA Gen-${published.jepaGeneration} OOD ${published.jepaOodBeforeQ15}→${published.jepaOodAfterQ15} Q15.`,
      );
    }
  };

  const handleAttackAndHardenArticle = async (target: WikiPaperDoc) => {
    const published = await handleDraftAndVerify({
      topic: `Hardened Counter-Example Bound for ${target.theoremName}`,
      domainOverride: target.domain,
      exerciseAutoRepair: true,
      focusNewPaper: true,
      mode: 'article_hardening',
      targetPaperTitle: target.title,
    });
    if (published) {
      setStatusNotice(
        `Red-Team Legion hardened ${target.theoremName} into ${published.theoremName} and distilled gain into JEPA Gen-${published.jepaGeneration}.`,
      );
    }
  };

  const handleAddArticleQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePaper || !articleQuestion.trim()) return;
    const qaEntry = generateArticleQaEntry(activePaper, articleQuestion);
    const updated: WikiPaperDoc = {
      ...activePaper,
      qaPairs: [qaEntry, ...activePaper.qaPairs],
      citationsCount: activePaper.citationsCount + 1,
      updatedAtMs: Date.now(),
    };
    onUpdatePaper(updated);
    setArticleQuestion('');
    setStatusNotice(`Indexed new Lean-grounded Q&A under ${activePaper.theoremName}.`);
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      setStatusNotice('Clipboard access unavailable in this browser frame.');
    }
  };

  const handleRunStudioCompile = async () => {
    if (studioRunning) return;
    setStudioRunning(true);
    try {
      const res = await compileAndRepairLeanApi({
        leanSource: studioLeanSource,
        witnessSource: studioWitnessSource,
        maxIterations: 5,
        domain: studioDomain,
      });
      setStudioResult(res);
      if (res.verified) {
        setStudioLeanSource(res.repairedLeanSource);
        setStudioWitnessSource(res.repairedWitnessSource);
      }
    } finally {
      setStudioRunning(false);
    }
  };

  const handlePublishStudioPaper = async () => {
    if (!studioResult || !studioResult.verified) return;
    const teachResult = onTeachJepa(
      WIKI_DOMAIN_META[studioDomain].fabricDomain,
      studioResult.repairedLeanSource,
    );
    const now = Date.now();
    const newPaper: WikiPaperDoc = {
      id: `wiki_studio_${now.toString(36)}`,
      ownerId: userProfile?.uid ?? 'local_operator',
      title: studioTitle.trim() || `Verified Proof: ${studioResult.theoremName}`,
      domain: studioDomain,
      abstract: `Custom Lean 4 specification compiled through the Hybrid Auto-Repair Studio (${studioResult.repairIterations} CEGIS repair pass${studioResult.repairIterations === 1 ? '' : 'es'}) with Tier 1 axioms only and distilled through our AGI Agent Army into the live Q15 JEPA curriculum.`,
      methodology: `Direct formal submission verified by ${studioResult.compilerMode === 'lean4_kernel' ? 'native Lean 4 kernel' : 'Pure Lean 4 Core AST + Q15 bound verifier'} with SHA-256 commitment ${studioResult.statementSha256.slice(0, 16)}.`,
      empiricalTelemetry: `Compile duration ${studioResult.compileDurationMs} ms · JEPA Gen-${teachResult.generation} · OOD MSE ${teachResult.oodBeforeQ15}→${teachResult.oodAfterQ15} Q15.`,
      summaryPoints: [
        `Formally verified theorem \`${studioResult.theoremName}\` under Tier 1 axioms (\`propext\`, \`Quot.sound\`).`,
        `Auto-repair loop resolved all diagnostics in ${studioResult.repairIterations} pass${studioResult.repairIterations === 1 ? '' : 'es'}.`,
        `Trained AGI Agent Army & distilled into JEPA Gen-${teachResult.generation} with Freivalds ${teachResult.freivaldsPassed ? 'PASS' : 'GUARDED'}.`,
      ],
      theoremName: studioResult.theoremName,
      leanSource: studioResult.repairedLeanSource,
      witnessSource: studioResult.repairedWitnessSource,
      statementSha256: studioResult.statementSha256,
      axiomTier: 'tier1',
      compilerMode: studioResult.compilerMode,
      repairIterations: studioResult.repairIterations,
      repairLog: studioResult.repairLog,
      qaPairs: [
        {
          id: `qa_studio_${now}_1`,
          question: `What did the Lean Auto-Repair Studio verify for \`${studioResult.theoremName}\`?`,
          answer: `It verified the theorem and its concrete NonVacuityAudit witness with zero forbidden tokens (\`sorry\`, \`native_decide\`, raw \`axiom\`) and Tier 1 axioms only, then trained our AGI Agent Army to distill its Q15 bounds into JEPA.`,
          citedTheorem: studioResult.theoremName,
        },
      ],
      jepaTaught: teachResult.taught,
      jepaGeneration: teachResult.generation,
      jepaOodBeforeQ15: teachResult.oodBeforeQ15,
      jepaOodAfterQ15: teachResult.oodAfterQ15,
      freivaldsPassed: teachResult.freivaldsPassed,
      citationsCount: 1,
      createdAtMs: now,
      updatedAtMs: now,
    };

    await onPublishPaper(newPaper);
    setArmy((prev) =>
      recordArmyTrainingCycle({
        army: prev,
        paper: newPaper,
        teachResult,
        mode: 'full_campaign',
      }),
    );
    setSelectedPaperId(newPaper.id);
    setWorkspaceMode('article');
    setStatusNotice(
      `Published ${newPaper.theoremName}, upgraded AGI Agent Army, and taught JEPA Gen-${teachResult.generation}.`,
    );
  };

  const handleReteachActivePaper = () => {
    if (!activePaper) return;
    const teachResult = onTeachJepa(
      WIKI_DOMAIN_META[activePaper.domain].fabricDomain,
      activePaper.leanSource,
    );
    const updated: WikiPaperDoc = {
      ...activePaper,
      jepaTaught: true,
      jepaGeneration: teachResult.generation,
      jepaOodBeforeQ15: teachResult.oodBeforeQ15,
      jepaOodAfterQ15: teachResult.oodAfterQ15,
      freivaldsPassed: teachResult.freivaldsPassed,
      citationsCount: activePaper.citationsCount + 1,
      updatedAtMs: Date.now(),
    };
    onUpdatePaper(updated);
    setArmy((prev) =>
      recordArmyTrainingCycle({
        army: prev,
        paper: updated,
        teachResult,
        mode: 'auto_evolution',
      }),
    );
    setStatusNotice(
      `Re-taught Agent Army & JEPA from ${activePaper.theoremName} · Gen-${teachResult.generation} · OOD ${teachResult.oodBeforeQ15}→${teachResult.oodAfterQ15} Q15.`,
    );
  };

  const submitChatPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean) return;
    setChatInput('');

    const userMsg: WikiChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: clean,
      createdAtMs: Date.now(),
    };
    setChatMessages((prev) => [...prev.slice(-24), userMsg]);

    if (/\b(deploy|run|launch)\b.*\b(army|campaign|divisions|jepa)\b/i.test(clean)) {
      const published = await handleDraftAndVerify({
        domainOverride: activeTargetDomain,
        exerciseAutoRepair: true,
        focusNewPaper: false,
        mode: 'full_campaign',
      });
      setChatMessages((prev) => [
        ...prev.slice(-24),
        {
          id: `a_camp_${Date.now()}`,
          role: 'assistant',
          content: published
            ? `Full 5-Division AGI Agent Army campaign completed.\n\n• **Verified Theorem:** \`${published.theoremName}\` (${WIKI_DOMAIN_META[published.domain].shortLabel} · ${published.repairIterations} CEGIS repair${published.repairIterations === 1 ? '' : 's'})\n• **JEPA Ascension:** Gen-${published.jepaGeneration} · OOD MSE ${published.jepaOodBeforeQ15}→${published.jepaOodAfterQ15} Q15 · Power Index ${superheroTier.powerIndex}/1000`
            : 'Campaign draft was quarantined by the Lean 4 Tier-1 gate.',
          createdAtMs: Date.now(),
          citedPaperIds: published ? [published.id] : [],
          actionNote: published
            ? `Army Campaign · JEPA Gen-${published.jepaGeneration}`
            : 'Quarantined',
        },
      ]);
      return;
    }

    const result = processLocalWikiChat({
      prompt: clean,
      papers,
      activePaper,
    });

    if (result.nextSortMode) setSortMode(result.nextSortMode);
    if (result.nextDomainFilter) setDomainFilter(result.nextDomainFilter);
    if (result.selectPaperId) {
      setSelectedPaperId(result.selectPaperId);
      setWorkspaceMode('article');
    }

    const replyId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    setChatMessages((prev) => [
      ...prev.slice(-24),
      {
        id: replyId,
        role: 'assistant',
        content: result.reply,
        createdAtMs: Date.now(),
        citedPaperIds: result.citedPaperIds,
        actionNote: result.actionNote,
      },
    ]);

    if (result.requestDraftTopic) {
      const published = await handleDraftAndVerify({
        topic: result.requestDraftTopic,
        domainOverride: result.requestDraftDomain,
        exerciseAutoRepair: true,
        focusNewPaper: true,
        mode: 'full_campaign',
      });
      setChatMessages((prev) => [
        ...prev.slice(-24),
        {
          id: `a_done_${Date.now()}`,
          role: 'assistant',
          content: published
            ? `Published **${published.title}**.\n\n• **Theorem:** \`${published.theoremName}\` (Tier 1 · ${published.repairIterations} repair pass${published.repairIterations === 1 ? '' : 'es'} · SHA \`${published.statementSha256.slice(0, 12)}\`)\n• **JEPA:** Gen-${published.jepaGeneration} · OOD MSE ${published.jepaOodBeforeQ15}→${published.jepaOodAfterQ15} Q15 · Freivalds ${published.freivaldsPassed ? 'PASS' : 'GUARDED'}\n• **Q&A Added:** ${published.qaPairs.length} Lean-grounded answers indexed.`
            : 'Candidate draft failed the Lean 4 Tier-1 gate and was quarantined.',
          createdAtMs: Date.now(),
          citedPaperIds: published ? [published.id] : [],
          actionNote: published
            ? `Published & taught JEPA Gen-${published.jepaGeneration}`
            : 'Quarantined draft',
        },
      ]);
    }
  };

  const isSeededPaper = (id: string) =>
    id.startsWith('wiki_q15_') ||
    id.startsWith('wiki_quantum_') ||
    id.startsWith('wiki_ibp_') ||
    id.startsWith('wiki_semigroup_') ||
    id.startsWith('wiki_materials_') ||
    id.startsWith('wiki_quadratic_');

  const renderIndexRailContent = () => (
    <div className="flex h-full min-w-0 flex-col">
      {/* Clean Index Mode Switcher */}
      <div className="grid grid-cols-3 border-b border-white/[0.08] px-2 pt-1.5">
        {(
          [
            { id: 'articles', label: `Articles (${filteredPapers.length})` },
            { id: 'qa', label: `Q&A (${allQaEntries.length})` },
            { id: 'graph', label: 'Lineage' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setIndexMode(tab.id)}
            className={`min-h-[36px] border-b-2 px-1 pb-2 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
              indexMode === tab.id
                ? 'border-line-strong text-white'
                : 'border-transparent text-[#858B9C] hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Unboxed Category Filters & Sort */}
      <div className="space-y-2 border-b border-white/[0.07] px-3 py-2.5">
        <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11.5px]">
          <button
            type="button"
            onClick={() => setDomainFilter('all')}
            className={`transition-colors ${
              domainFilter === 'all'
                ? 'font-semibold text-emphasis underline underline-offset-4'
                : 'text-[#8B91A3] hover:text-white'
            }`}
          >
            All
          </button>
          {WIKI_DOMAINS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDomainFilter(d)}
              className={`transition-colors ${
                domainFilter === d
                  ? 'font-semibold text-emphasis underline underline-offset-4'
                  : 'text-[#8B91A3] hover:text-white'
              }`}
            >
              {WIKI_DOMAIN_META[d].shortLabel}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2">
          <label htmlFor="wiki-sort-select" className="text-[11px] text-[#7A8092]">
            Sort
          </label>
          <select
            id="wiki-sort-select"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as WikiSortMode)}
            className="min-h-[32px] min-w-0 flex-1 rounded border border-white/[0.09] bg-[#0B0D12] px-2 py-1 text-[11.5px] text-[#D8DCE8] focus:border-accent/60 focus:outline-none"
          >
            <option value="newest">Newest verified</option>
            <option value="jepa_impact">Highest JEPA OOD gain</option>
            <option value="citations">Most cited</option>
            <option value="repairs">Most CEGIS repairs</option>
          </select>
        </div>
      </div>

      {/* Index Body */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden py-1">
        {indexMode === 'articles' ? (
          filteredPapers.length === 0 ? (
            <p className="px-4 py-8 text-center text-[12px] text-[#808698]">
              No verified articles match this filter.
            </p>
          ) : (
            <nav aria-label="Encyclopedia articles" className="divide-y divide-white/[0.04]">
              {filteredPapers.map((paper) => {
                const selected = activePaper?.id === paper.id && workspaceMode === 'article';
                const isJustPublished = latestPublishedPaper?.id === paper.id;
                const oodDelta = Math.max(0, paper.jepaOodBeforeQ15 - paper.jepaOodAfterQ15);
                return (
                  <button
                    key={paper.id}
                    type="button"
                    onClick={() => handleSelectArticle(paper.id)}
                    className={`group flex w-full min-w-0 flex-col px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'bg-white/[0.07] text-white'
                        : 'text-[#CDD1DC] hover:bg-white/[0.03] hover:text-white'
                    }`}
                  >
                    <span
                      className={`w-full line-clamp-2 break-words text-[12.5px] leading-snug ${
                        selected ? 'font-semibold text-white' : 'font-normal'
                      }`}
                    >
                      {paper.title}
                    </span>
                    <div className="mt-1 flex w-full min-w-0 items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums text-[#7C8295]">
                      <span className="truncate">
                        {WIKI_DOMAIN_META[paper.domain].shortLabel} · Gen-{paper.jepaGeneration}
                        {oodDelta > 0 ? ` · -${oodDelta} OOD` : ''}
                      </span>
                      {isJustPublished ? (
                        <span className="shrink-0 text-emerald-300">New</span>
                      ) : (
                        <span className="shrink-0">{paper.qaPairs.length} Q&amp;A</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </nav>
          )
        ) : indexMode === 'qa' ? (
          allQaEntries.length === 0 ? (
            <p className="px-4 py-8 text-center text-[12px] text-[#808698]">
              No verified Q&amp;A entries match this search.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {allQaEntries.map((item) => {
                const open = Boolean(expandedQaIds[item.id]);
                return (
                  <div key={item.id} className="min-w-0 px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedQaIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                      }
                      className="flex w-full min-w-0 items-start gap-1.5 text-left"
                    >
                      {open ? (
                        <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emphasis" />
                      ) : (
                        <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7A8092]" />
                      )}
                      <span className="min-w-0 flex-1 break-words text-[12px] leading-snug text-[#DCE0EB]">
                        {item.question}
                      </span>
                    </button>
                    {open && (
                      <div className="mt-2 space-y-1.5 pl-5 text-[12px] leading-relaxed text-[#B6BCCB]">
                        <p className="break-words">{item.answer}</p>
                        <button
                          type="button"
                          onClick={() => handleSelectArticle(item.paperId)}
                          className="inline-flex items-center gap-1 font-mono text-[10.5px] text-cyan-300 hover:text-white"
                        >
                          <span>Open article</span>
                          <ArrowRight className="h-3 w-3 shrink-0" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : (
          /* Proof Lineage / Cross-Reference Knowledge Graph */
          <div className="space-y-3 px-3 py-3">
            <div className="text-[11.5px] leading-relaxed text-[#9298AA]">
              Theorem dependency links and backlinks connected to the active article.
            </div>
            {activePaper ? (
              <div className="space-y-2">
                <div className="rounded-lg border border-white/[0.1] bg-[#161923] p-2.5">
                  <div className="font-mono text-[10px] text-emphasis">Active Anchor</div>
                  <div className="mt-0.5 break-all font-mono text-[11.5px] font-medium text-white">
                    {activePaper.theoremName}
                  </div>
                </div>
                <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.07] bg-[#0F1117]">
                  {relatedArticles.map(({ paper, relation }) => (
                    <button
                      key={paper.id}
                      type="button"
                      onClick={() => handleSelectArticle(paper.id)}
                      className="flex w-full min-w-0 flex-col px-2.5 py-2 text-left transition-colors hover:bg-white/[0.04]"
                    >
                      <span className="truncate font-mono text-[11px] text-cyan-300">
                        {paper.theoremName}
                      </span>
                      <span className="mt-0.5 truncate text-[11.5px] text-[#D3D7E3]">
                        {paper.title}
                      </span>
                      <span className="mt-0.5 font-mono text-[10px] text-[#7D8396]">
                        {relation}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-[12px] text-[#808698]">Select an article to view its lineage.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col overflow-x-clip px-3 py-2.5 sm:px-6 sm:py-4">
      {/* Compact Unified Wikipedia Masthead (Desktop 3-Zone + Compact Mobile) */}
      <header className="flex flex-col gap-2.5 border-b border-white/[0.1] pb-3">
        <div className="flex items-center justify-between gap-3">
          {/* Zone 1: Clean Title & Unboxed Metadata */}
          <div className="flex min-w-0 items-center gap-2.5">
            <BookOpen className="h-5 w-5 shrink-0 text-emphasis" />
            <div className="min-w-0">
              <h1 className="truncate text-[17px] font-semibold tracking-tight text-white sm:text-[18px]">
                Lean Scientific Wiki
              </h1>
              <p className="truncate font-mono text-[11px] tabular-nums text-[#858B9D]">
                {papers.length} articles · {totalQaCount} Q&amp;A · JEPA {superheroTier.powerIndex}
                /1000 · Gen-{fabric.generation} · {cloudSynced ? 'Synced' : 'Local'}
              </p>
            </div>
          </div>

          {/* Zone 2 (Desktop): Clean Segmented Workspace Switcher */}
          <nav
            aria-label="Wiki workspace views"
            className="hidden items-center gap-1 rounded-lg border border-white/[0.09] bg-[#11131A] p-1 lg:flex"
          >
            {(
              [
                { id: 'article', label: 'Encyclopedia', icon: BookOpen },
                { id: 'army', label: `AGI Agent Army (${army.totalUnitsDeployed})`, icon: Shield },
                { id: 'compiler', label: 'Lean Compiler', icon: Wrench },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = workspaceMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setWorkspaceMode(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-control text-white'
                      : 'text-[#A6ACBF] hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Desktop Search + Chat / Mobile Compact Buttons */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative hidden w-[230px] xl:block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#767C8E]" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search wiki… (/)"
                aria-label="Search Lean Scientific Wiki"
                className="w-full rounded-lg border border-white/[0.1] bg-[#111319] py-1.5 pl-8 pr-2.5 text-[12px] text-white placeholder-[#6D7384] focus:border-accent/60 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setMobileIndexOpen(true)}
              aria-label="Open encyclopedia index"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#14161D] px-3 text-[12px] font-medium text-white lg:hidden"
            >
              <List className="h-4 w-4 text-emphasis" />
              <span>Index</span>
            </button>

            <button
              type="button"
              onClick={() => setChatDrawerOpen(true)}
              className="inline-flex min-h-[42px] lg:min-h-[36px] items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#14161D] px-3 text-[12px] font-medium text-[#D6DAE6] transition-colors hover:border-accent/60 hover:text-white whitespace-nowrap shrink-0"
            >
              <MessageSquare className="h-3.5 w-3.5 text-emphasis" />
              <span>Wiki Chat</span>
            </button>
          </div>
        </div>

        {/* Mobile / Compact Tablet Navigation Row (Single-Line, >=42px Touch Targets) */}
        <div className="flex flex-col gap-2 lg:hidden">
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.09] bg-[#11131A] p-1">
            {(
              [
                { id: 'article', label: 'Read' },
                { id: 'army', label: `Army (${army.totalUnitsDeployed})` },
                { id: 'compiler', label: 'Compiler' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setWorkspaceMode(item.id)}
                className={`min-h-[38px] rounded-md px-2 text-[12px] font-medium transition-colors whitespace-nowrap ${
                  workspaceMode === item.id
                    ? 'bg-control text-white'
                    : 'text-[#A0A7B9] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {workspaceMode === 'article' && (
            <div className="relative w-full">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#767C8E]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search theorems, articles, Q&A…"
                aria-label="Search Lean Scientific Wiki"
                className="min-h-[40px] w-full rounded-lg border border-white/[0.1] bg-[#111319] py-2 pl-8 pr-3 text-[13px] text-white placeholder-[#6D7384] focus:border-accent/60 focus:outline-none"
              />
            </div>
          )}
        </div>
      </header>

      {/* Quiet Live Self-Improving Agent Army -> JEPA Ribbon */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#11131A] px-3 py-2 text-[12px]">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              isDrafting ? 'bg-accent-muted' : autoEvolve ? 'bg-emerald-400' : 'bg-[#686E80]'
            }`}
          />
          {isDrafting ? (
            <span className="truncate font-mono text-[11.5px] text-emphasis">
              {draftStage || 'AGI Agent Army compiling & distilling into JEPA…'}
            </span>
          ) : autoEvolve ? (
            <span className="truncate text-[#C6CBD8]">
              <span className="font-mono text-[11px] tabular-nums text-emerald-300">
                Live Self-Training · {secondsToNextWrite}s
              </span>
              <span className="mx-1.5 text-[#585E70]">·</span>
              <span className="text-[#9FA6B8]">
                Target: {WIKI_DOMAIN_META[activeTargetDomain].shortLabel} · {superheroTier.title}
              </span>
            </span>
          ) : (
            <span className="truncate text-[#8E94A6]">
              Autonomous Agent Army training paused · {superheroTier.title}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {latestPublishedPaper &&
            latestPublishedPaper.id !== activePaper?.id &&
            workspaceMode === 'article' && (
              <button
                type="button"
                onClick={() => handleSelectArticle(latestPublishedPaper.id)}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-300 hover:text-white whitespace-nowrap"
              >
                <span>New article</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            )}

          <button
            type="button"
            onClick={() => setAutoEvolve((v) => !v)}
            className="inline-flex min-h-[32px] items-center gap-1 rounded border border-white/[0.1] bg-[#171A23] px-2.5 py-1 font-mono text-[11px] text-[#D4D8E4] hover:border-white/[0.22] hover:text-white whitespace-nowrap"
          >
            {autoEvolve ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            <span>{autoEvolve ? 'Pause' : 'Resume'}</span>
          </button>

          <button
            type="button"
            disabled={isDrafting}
            onClick={() => void handleDraftAndVerify({ focusNewPaper: true, mode: 'full_campaign' })}
            className="inline-flex min-h-[32px] items-center gap-1 rounded bg-control px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-accent disabled:opacity-60 whitespace-nowrap"
          >
            {isDrafting ? (
              <RefreshCw className="h-3 w-3 animate-spin" />
            ) : (
              <FilePlus2 className="h-3 w-3" />
            )}
            <span>Write Now</span>
          </button>
        </div>
      </div>

      {statusNotice && (
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-emerald-400/25 bg-emerald-500/[0.07] px-3.5 py-2 font-mono text-[11.5px] text-emerald-100">
          <span className="min-w-0 break-words">{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="shrink-0 text-emerald-300 hover:text-white"
            aria-label="Dismiss notice"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Workspace */}
      {workspaceMode === 'army' ? (
        <div className="mt-4">
          <WikiAgentArmyPanel
            army={army}
            papers={papers}
            fabric={fabric}
            jepaState={jepaState}
            autoEvolve={autoEvolve}
            isDrafting={isDrafting}
            draftStage={draftStage}
            secondsToNextWrite={secondsToNextWrite}
            onToggleAutoEvolve={() => setAutoEvolve((v) => !v)}
            onDeployCampaign={handleDeployFullCampaign}
            onToggleDivision={(id: ArmyDivisionId) =>
              setArmy((prev) => {
                const nextDivs = prev.divisions.map((d) =>
                  d.id === id ? { ...d, active: !d.active } : d,
                );
                return {
                  ...prev,
                  divisions: nextDivs,
                  totalUnitsDeployed: nextDivs.reduce(
                    (acc, d) => acc + (d.active ? d.battalionUnits : 0),
                    0,
                  ),
                };
              })
            }
            onScaleBattalions={(units: number) =>
              setArmy((prev) => scaleAgentArmyBattalions(prev, units))
            }
            onChangeFocus={(focus: ArmyCampaignFocus) =>
              setArmy((prev) => ({ ...prev, campaignFocus: focus }))
            }
            onChangeCadence={(cadence: ArmyCadenceMode) => {
              setArmy((prev) => ({ ...prev, cadence }));
              setSecondsToNextWrite(CADENCE_SECONDS[cadence]);
            }}
            onSelectPaperByTheorem={handleSelectPaperByTheorem}
            onNavigate={onNavigate}
          />
        </div>
      ) : (
        /* 2-Column Wikipedia Body (Left Sticky Rail + Spacious Reading / Compiler Stage) */
        <div className="mt-4 flex min-w-0 flex-1 items-start gap-6 lg:gap-8">
          {/* Desktop Sticky Encyclopedia Index */}
          <aside className="hidden lg:sticky lg:top-[72px] lg:flex lg:h-[calc(100vh-155px)] lg:w-[272px] lg:shrink-0 lg:flex-col lg:border-r lg:border-white/[0.08] lg:pr-2">
            {/* Compact Desktop Search inside Rail for < xl screens */}
            <div className="relative mb-2 px-2 xl:hidden">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#767C8E]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter articles…"
                aria-label="Filter encyclopedia articles"
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D12] py-1.5 pl-7 pr-2.5 text-[12px] text-white placeholder-[#6D7384] focus:border-accent/60 focus:outline-none"
              />
            </div>
            {renderIndexRailContent()}
          </aside>

          <main ref={articleTopRef} className="min-w-0 flex-1 pb-12">
            {workspaceMode === 'compiler' ? (
              /* Hybrid Lean 4 Compiler & CEGIS Auto-Repair Studio */
              <article className="max-w-[920px] space-y-5">
                <div className="border-b border-white/[0.12] pb-3.5">
                  <div className="font-mono text-[11px] text-[#858B9D]">
                    Lean Scientific Wiki · Verification Gate
                  </div>
                  <h2 className="mt-1 text-[22px] font-semibold tracking-tight text-white sm:text-[26px]">
                    Lean 4 Compiler &amp; CEGIS Auto-Repair Studio
                  </h2>
                  <p className="mt-1 text-[13.5px] leading-relaxed text-[#9EA4B5]">
                    Every candidate theorem must clear Pure Lean 4 Core Tier-1 axioms and a
                    concrete non-vacuity witness before publishing to the Wiki or training our AGI
                    Agent Army and JEPA.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setStudioLeanSource(BROKEN_REPAIRABLE_LEAN);
                      setStudioWitnessSource('');
                      setStudioTitle('Self-Repaired Q15 Sub-Epsilon Envelope Certification');
                      setStudioResult(null);
                    }}
                    className="min-h-[38px] rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-[12px] font-medium text-amber-200 hover:bg-amber-500/20"
                  >
                    Load Broken Draft (Auto-Repairable)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStudioLeanSource(UNSOUND_QUARANTINE_LEAN);
                      setStudioWitnessSource('');
                      setStudioTitle('Unsound Goal Quarantine Test');
                      setStudioResult(null);
                    }}
                    className="min-h-[38px] rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-[12px] font-medium text-rose-200 hover:bg-rose-500/20"
                  >
                    Test Unsound Proof (Quarantine)
                  </button>
                  {activePaper && (
                    <button
                      type="button"
                      onClick={() => {
                        setStudioLeanSource(activePaper.leanSource);
                        setStudioWitnessSource(activePaper.witnessSource);
                        setStudioTitle(activePaper.title);
                        setStudioDomain(activePaper.domain);
                        setStudioResult(null);
                      }}
                      className="min-h-[38px] rounded-lg border border-white/[0.12] bg-[#14161D] px-3 py-1.5 text-[12px] text-[#D2D6E2] hover:text-white"
                    >
                      Load Current Article
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11.5px] font-medium text-[#9EA4B5]">
                      Article Title
                    </label>
                    <input
                      type="text"
                      value={studioTitle}
                      onChange={(e) => setStudioTitle(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-2 text-[13px] text-white focus:border-accent/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-[#9EA4B5]">
                      Domain
                    </label>
                    <select
                      value={studioDomain}
                      onChange={(e) => setStudioDomain(e.target.value as WikiDomainId)}
                      className="min-h-[40px] w-full rounded-lg border border-white/[0.1] bg-[#111319] px-2.5 py-2 text-[13px] text-white focus:border-accent/60 focus:outline-none"
                    >
                      {WIKI_DOMAINS.map((d) => (
                        <option key={d} value={d}>
                          {WIKI_DOMAIN_META[d].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-[#9EA4B5]">
                      Lean 4 Theorem Source
                    </label>
                    <textarea
                      value={studioLeanSource}
                      onChange={(e) => setStudioLeanSource(e.target.value)}
                      rows={11}
                      spellCheck={false}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D12] p-3 font-mono text-[12px] leading-relaxed text-[#E3E6F0] focus:border-cyan-400/50 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-[#9EA4B5]">
                      NonVacuityAudit Witness (auto-synthesized if empty)
                    </label>
                    <textarea
                      value={studioWitnessSource}
                      onChange={(e) => setStudioWitnessSource(e.target.value)}
                      rows={11}
                      spellCheck={false}
                      placeholder="Leave blank to let CEGIS synthesize and verify a concrete witness…"
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D12] p-3 font-mono text-[12px] leading-relaxed text-[#D8DCE8] placeholder-[#5F6576] focus:border-cyan-400/50 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={studioRunning}
                    onClick={() => void handleRunStudioCompile()}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/20 px-4 py-2 text-[12.5px] font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-60"
                  >
                    {studioRunning ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Code2 className="h-3.5 w-3.5" />
                    )}
                    <span>{studioRunning ? 'Compiling & Repairing…' : 'Compile & Auto-Repair'}</span>
                  </button>

                  {studioResult?.verified && (
                    <button
                      type="button"
                      onClick={() => void handlePublishStudioPaper()}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-control px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-accent"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Publish to Wiki &amp; Train Agent Army + JEPA</span>
                    </button>
                  )}
                </div>

                {studioResult && (
                  <div
                    className={`space-y-3 rounded-lg border p-4 ${
                      studioResult.verified
                        ? 'border-emerald-400/30 bg-emerald-500/[0.06]'
                        : 'border-rose-400/35 bg-rose-500/[0.07]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {studioResult.verified ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        ) : (
                          <ShieldAlert className="h-4 w-4 text-rose-400" />
                        )}
                        <span className="text-[13.5px] font-semibold text-white">
                          {studioResult.verified
                            ? `${verificationLabel(studioResult.compilerMode).short} (${studioResult.theoremName})`
                            : 'Quarantined — Failed Lean 4 Gate'}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-[#A6ACBD]">
                        {studioResult.compileDurationMs} ms · SHA{' '}
                        {studioResult.statementSha256.slice(0, 12)}
                      </span>
                    </div>

                    <div className="divide-y divide-white/[0.06] rounded border border-white/[0.08] bg-[#0F1117]">
                      {studioResult.repairLog.map((step) => (
                        <div key={step.pass} className="p-2.5 text-[11.5px]">
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                            <span className={step.passed ? 'text-emerald-300' : 'text-amber-300'}>
                              Pass {step.pass} · {step.passed ? 'PASS' : 'REPAIRING'}
                            </span>
                            <span className="text-[#8E94A6]">{step.appliedFix}</span>
                          </div>
                          {step.diagnostics.length > 0 && (
                            <ul className="mt-1.5 space-y-0.5 font-mono text-[10.5px] text-rose-200/90">
                              {step.diagnostics.map((d, idx) => (
                                <li key={idx}>• {d}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            ) : activePaper ? (
              /* Authentic Wikipedia / nLab Editorial Article Layout */
              <article className="max-w-[920px]">
                {/* Editorial Masthead */}
                <div className="border-b border-white/[0.12] pb-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#8B91A3]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>Lean Scientific Wiki</span>
                      <span className="text-[#5C6273]">/</span>
                      <button
                        type="button"
                        onClick={() => setDomainFilter(activePaper.domain)}
                        className="text-[#D2D6E2] hover:text-accent"
                      >
                        {WIKI_DOMAIN_META[activePaper.domain].label}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-[11.5px]">
                      <button
                        type="button"
                        disabled={isDrafting}
                        onClick={() => void handleAttackAndHardenArticle(activePaper)}
                        className="inline-flex items-center gap-1 font-medium text-emphasis hover:text-white disabled:opacity-50"
                      >
                        <Swords className="h-3.5 w-3.5" />
                        <span>Attack &amp; Harden</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleReteachActivePaper}
                        className="inline-flex items-center gap-1 text-cyan-300 hover:text-white"
                      >
                        <Cpu className="h-3.5 w-3.5" />
                        <span>Teach JEPA</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStudioLeanSource(activePaper.leanSource);
                          setStudioWitnessSource(activePaper.witnessSource);
                          setStudioTitle(activePaper.title);
                          setStudioDomain(activePaper.domain);
                          setStudioResult(null);
                          setWorkspaceMode('compiler');
                        }}
                        className="inline-flex items-center gap-1 text-[#A7ADBE] hover:text-white"
                      >
                        <Wrench className="h-3.5 w-3.5" />
                        <span>Compiler</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyText('bibtex', formatPaperBibTeX(activePaper))}
                        className="inline-flex items-center gap-1 text-[#A7ADBE] hover:text-white"
                      >
                        {copiedKey === 'bibtex' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedKey === 'bibtex' ? 'Copied' : 'BibTeX'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText('markdown', formatPaperMarkdown(activePaper))
                        }
                        className="hidden sm:inline-flex items-center gap-1 text-[#A7ADBE] hover:text-white"
                      >
                        {copiedKey === 'markdown' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedKey === 'markdown' ? 'Copied' : 'Markdown'}</span>
                      </button>
                      {!isSeededPaper(activePaper.id) && (
                        <button
                          type="button"
                          onClick={() => void onDeletePaper(activePaper.id)}
                          className="inline-flex items-center gap-1 text-rose-300/80 hover:text-rose-200"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <h1 className="mt-2 break-words text-[22px] font-semibold leading-[1.22] tracking-[-0.02em] text-white sm:text-[29px] [text-wrap:balance]">
                    {activePaper.title}
                  </h1>

                  <p className="mt-1.5 text-[12px] text-[#858B9E]">
                    From the Lean-Verified Scientific Encyclopedia · Updated{' '}
                    {formatTimeAgo(activePaper.updatedAtMs)} · Certified with Tier-1 axioms (
                    <code className="font-mono text-[#B9C0D2]">propext</code>,{' '}
                    <code className="font-mono text-[#B9C0D2]">Quot.sound</code>) · Trained JEPA
                    Gen-{activePaper.jepaGeneration}
                  </p>
                </div>

                {/* Article Body with Desktop Right-Floated Infobox & Mobile Collapsible Infobox */}
                <div className="mt-4">
                  {/* Mobile Collapsible Infobox Toggle (keeps lead abstract immediately visible!) */}
                  <div className="mb-3 lg:hidden">
                    <button
                      type="button"
                      onClick={() => setMobileInfoboxOpen((v) => !v)}
                      className="flex min-h-[42px] w-full items-center justify-between rounded-lg border border-white/[0.1] bg-[#13151C] px-3.5 py-2 text-[12px]"
                    >
                      <span className="font-medium text-white">
                        Formal Certificate ·{' '}
                        <span className="font-mono text-emerald-300">Tier 1 Pass</span> · Gen-
                        {activePaper.jepaGeneration}
                      </span>
                      {mobileInfoboxOpen ? (
                        <ChevronDown className="h-4 w-4 text-[#9EA4B5]" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-[#9EA4B5]" />
                      )}
                    </button>
                  </div>

                  {/* Classic Wikipedia Infobox */}
                  <aside
                    className={`${
                      mobileInfoboxOpen ? 'block' : 'hidden'
                    } mb-5 w-full rounded-lg border border-white/[0.1] bg-[#13151C] text-[12px] lg:float-right lg:mb-4 lg:ml-6 lg:block lg:w-[276px]`}
                  >
                    <div className="flex items-center justify-between border-b border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5">
                      <span className="font-semibold text-white">Formal Certificate</span>
                      <span className="font-mono text-[10.5px] text-emerald-300">
                        ✓ TIER 1 PASS
                      </span>
                    </div>
                    <dl className="divide-y divide-white/[0.06] px-3.5">
                      <div className="py-2">
                        <dt className="font-mono text-[10px] text-[#7D8394]">Theorem</dt>
                        <dd className="mt-0.5 break-all font-mono text-[11px] text-[#E3E7F2]">
                          {activePaper.theoremName}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 py-2">
                        <dt className="text-[#858B9D]">SHA-256</dt>
                        <dd className="font-mono text-[11px] tabular-nums text-[#D4D8E4]">
                          {activePaper.statementSha256.slice(0, 12)}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 py-2">
                        <dt className="text-[#858B9D]">Verifier</dt>
                        <dd className="font-mono text-[11px] text-[#D4D8E4]">
                          <span title={verificationLabel(activePaper.compilerMode).detail}>
                            {verificationLabel(activePaper.compilerMode).short}
                          </span>
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 py-2">
                        <dt className="text-[#858B9D]">JEPA Taught</dt>
                        <dd className="font-mono text-[11px] tabular-nums text-white">
                          Gen-{activePaper.jepaGeneration}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 py-2">
                        <dt className="text-[#858B9D]">OOD MSE (Q15)</dt>
                        <dd className="font-mono text-[11px] tabular-nums text-emerald-300">
                          {activePaper.jepaOodBeforeQ15} → {activePaper.jepaOodAfterQ15}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 py-2">
                        <dt className="text-[#858B9D]">Freivalds 64-Rd</dt>
                        <dd className="font-mono text-[11px] text-cyan-300">
                          {activePaper.freivaldsPassed ? 'PASS' : 'GUARDED'}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 py-2">
                        <dt className="text-[#858B9D]">CEGIS Repairs</dt>
                        <dd className="font-mono text-[11px] tabular-nums text-[#D4D8E4]">
                          {activePaper.repairIterations} pass
                          {activePaper.repairIterations === 1 ? '' : 'es'}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 py-2">
                        <dt className="text-[#858B9D]">Citations</dt>
                        <dd className="font-mono text-[11px] tabular-nums text-[#D4D8E4]">
                          {activePaper.citationsCount}
                        </dd>
                      </div>
                    </dl>
                    <div className="space-y-1 border-t border-white/[0.08] px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => setWorkspaceMode('army')}
                        className="inline-flex w-full items-center justify-between text-[11.5px] text-emphasis hover:text-white"
                      >
                        <span>Open AGI Agent Army ({army.totalUnitsDeployed})</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('neural')}
                        className="inline-flex w-full items-center justify-between text-[11.5px] text-[#9EA4B5] hover:text-white"
                      >
                        <span>Inspect JEPA Weights</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </aside>

                  {/* Lead Abstract */}
                  <p className="text-[15px] leading-[1.72] text-[#E2E5EE]">{activePaper.abstract}</p>

                  {/* Wikipedia Table of Contents */}
                  <nav
                    aria-label="Article contents"
                    className="my-5 inline-block min-w-[230px] rounded-lg border border-white/[0.09] bg-[#13151C] px-4 py-3 text-[12.5px]"
                  >
                    <div className="mb-1.5 font-semibold text-white">Contents</div>
                    <ol className="space-y-1 text-[#B2B7BE]">
                      <li>
                        <a href="#wiki-sec-findings" className="hover:text-white hover:underline">
                          1 Key Findings
                        </a>
                      </li>
                      <li>
                        <a href="#wiki-sec-methodology" className="hover:text-white hover:underline">
                          2 Methodology &amp; Telemetry
                        </a>
                      </li>
                      <li>
                        <a href="#wiki-sec-proof" className="hover:text-white hover:underline">
                          3 Formal Lean 4 Proof &amp; Witness
                        </a>
                      </li>
                      {activePaper.repairLog.length > 0 && (
                        <li>
                          <a href="#wiki-sec-repairs" className="hover:text-white hover:underline">
                            4 CEGIS Auto-Repair Log
                          </a>
                        </li>
                      )}
                      <li>
                        <a href="#wiki-sec-qa" className="hover:text-white hover:underline">
                          {activePaper.repairLog.length > 0 ? '5' : '4'} Questions &amp; Answers (
                          {activePaper.qaPairs.length})
                        </a>
                      </li>
                      <li>
                        <a href="#wiki-sec-lineage" className="hover:text-white hover:underline">
                          {activePaper.repairLog.length > 0 ? '6' : '5'} Related Theorems &amp;
                          Backlinks
                        </a>
                      </li>
                    </ol>
                  </nav>

                  {/* Section 1: Key Findings */}
                  <section id="wiki-sec-findings" className="mt-6">
                    <h2 className="border-b border-white/[0.09] pb-1.5 text-[18px] font-semibold tracking-tight text-white">
                      1. Key Findings
                    </h2>
                    <ul className="mt-3 list-disc space-y-2 pl-5 text-[14.5px] leading-[1.68] text-[#D7DBE6]">
                      {activePaper.summaryPoints.map((pt, idx) => (
                        <li key={idx} className="break-words">
                          {pt}
                        </li>
                      ))}
                    </ul>
                  </section>

                  {/* Section 2: Methodology & Telemetry */}
                  <section id="wiki-sec-methodology" className="mt-7">
                    <h2 className="border-b border-white/[0.09] pb-1.5 text-[18px] font-semibold tracking-tight text-white">
                      2. Methodology &amp; Empirical Telemetry
                    </h2>
                    <p className="mt-3 text-[14.5px] leading-[1.7] text-[#D7DBE6]">
                      {activePaper.methodology}
                    </p>
                    <p className="mt-2.5 font-mono text-[12px] leading-relaxed text-[#9FA6B8]">
                      {activePaper.empiricalTelemetry}
                    </p>
                  </section>

                  {/* Section 3: Formal Lean 4 Proof & Concrete Witness */}
                  <section id="wiki-sec-proof" className="clear-both mt-7">
                    <div className="flex items-center justify-between border-b border-white/[0.09] pb-1.5">
                      <h2 className="text-[18px] font-semibold tracking-tight text-white">
                        3. Formal Lean 4 Proof &amp; NonVacuity Witness
                      </h2>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyText(
                              'lean',
                              `${activePaper.leanSource}\n\n${activePaper.witnessSource}`,
                            )
                          }
                          className="font-mono text-[11px] text-cyan-300 hover:text-white"
                        >
                          {copiedKey === 'lean' ? 'Copied Lean' : 'Copy Lean'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowProofCode((v) => !v)}
                          className="font-mono text-[11px] text-[#9EA4B5] hover:text-white"
                        >
                          {showProofCode ? 'Collapse' : 'Expand'}
                        </button>
                      </div>
                    </div>

                    {showProofCode && (
                      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
                        <div className="min-w-0">
                          <div className="mb-1.5 font-mono text-[11px] text-[#7D8394]">
                            Verified Theorem
                          </div>
                          <pre className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0B0D12] p-3.5 font-mono text-[11.5px] leading-relaxed text-[#E3E7F2]">
                            {activePaper.leanSource}
                          </pre>
                        </div>
                        <div className="min-w-0">
                          <div className="mb-1.5 font-mono text-[11px] text-[#7D8394]">
                            NonVacuityAudit Concrete Witness
                          </div>
                          <pre className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0B0D12] p-3.5 font-mono text-[11.5px] leading-relaxed text-[#C4CBE0]">
                            {activePaper.witnessSource}
                          </pre>
                        </div>
                      </div>
                    )}
                  </section>

                  {/* Section 4: CEGIS Auto-Repair Log */}
                  {activePaper.repairLog.length > 0 && (
                    <section id="wiki-sec-repairs" className="mt-7">
                      <h2 className="border-b border-white/[0.09] pb-1.5 text-[18px] font-semibold tracking-tight text-white">
                        4. CEGIS Auto-Repair Log
                      </h2>
                      <div className="mt-3 divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#111319]">
                        {activePaper.repairLog.map((step) => (
                          <div
                            key={step.pass}
                            className="flex flex-wrap items-baseline justify-between gap-2 px-3.5 py-2.5 font-mono text-[11.5px]"
                          >
                            <span className={step.passed ? 'text-emerald-300' : 'text-amber-300'}>
                              Pass {step.pass} · {step.passed ? 'PASS' : 'REPAIRED'}
                            </span>
                            <span className="min-w-0 break-words text-[#B5BCCB]">
                              {step.appliedFix}
                            </span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Section 5: Interactive Questions & Answers */}
                  <section id="wiki-sec-qa" className="mt-7">
                    <h2 className="border-b border-white/[0.09] pb-1.5 text-[18px] font-semibold tracking-tight text-white">
                      {activePaper.repairLog.length > 0 ? '5.' : '4.'} Verified Questions &amp;
                      Answers
                    </h2>

                    {/* Ask & Append New Verified Q&A directly inside the article */}
                    <form
                      onSubmit={handleAddArticleQuestion}
                      className="mt-3 flex flex-col gap-2 sm:flex-row"
                    >
                      <input
                        type="text"
                        value={articleQuestion}
                        onChange={(e) => setArticleQuestion(e.target.value)}
                        placeholder={`Ask a question grounded in ${activePaper.theoremName}…`}
                        className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D12] px-3 py-2 text-[13px] text-white placeholder-[#6D7384] focus:border-accent/60 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!articleQuestion.trim()}
                        className="min-h-[40px] shrink-0 rounded-lg border border-white/[0.12] bg-[#171A23] px-4 py-2 text-[12.5px] font-medium text-white transition-colors hover:border-accent/60 disabled:opacity-45 whitespace-nowrap"
                      >
                        Add Verified Q&amp;A
                      </button>
                    </form>

                    <div className="mt-3 divide-y divide-white/[0.07]">
                      {activePaper.qaPairs.map((qa) => (
                        <div key={qa.id} className="py-3.5 first:pt-1">
                          <h3 className="text-[14.5px] font-medium leading-snug text-white">
                            {qa.question}
                          </h3>
                          <p className="mt-1.5 text-[14px] leading-[1.68] text-[#C8CDD9]">
                            {qa.answer}
                          </p>
                          <div className="mt-1.5 font-mono text-[11px] text-[#7D8496]">
                            Cited theorem:{' '}
                            <span className="text-cyan-300/90">{qa.citedTheorem}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Section 6: Related Theorems & Cross-Reference Backlinks */}
                  {relatedArticles.length > 0 && (
                    <section id="wiki-sec-lineage" className="mt-8 border-t border-white/[0.1] pt-5">
                      <div className="flex items-center gap-2 text-[14px] font-semibold text-white">
                        <GitBranch className="h-4 w-4 text-emphasis" />
                        <span>Related Theorems &amp; Proof Backlinks</span>
                      </div>
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {relatedArticles.map(({ paper, relation }) => (
                          <button
                            key={paper.id}
                            type="button"
                            onClick={() => handleSelectArticle(paper.id)}
                            className="flex min-w-0 flex-col rounded-lg border border-white/[0.08] bg-[#11131A] px-3.5 py-2.5 text-left transition-colors hover:border-white/[0.2] hover:bg-[#161923]"
                          >
                            <span className="w-full truncate text-[13px] font-medium text-white">
                              {paper.title}
                            </span>
                            <span className="mt-1 font-mono text-[10.5px] tabular-nums text-[#838A9D]">
                              {paper.theoremName} · {relation}
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              </article>
            ) : (
              <div className="py-16 text-center text-[14px] text-[#8D93A4]">
                Select an article from the index or click Write Now to compile a Lean-verified
                entry.
              </div>
            )}
          </main>
        </div>
      )}

      {/* Mobile Slide-Over Encyclopedia Index Drawer */}
      {mobileIndexOpen && (
        <div
          className="wb-lightbox-backdrop fixed inset-0 z-50 flex justify-start lg:hidden"
          onClick={() => setMobileIndexOpen(false)}
        >
          <aside
            className="wb-lightbox-surface flex h-full w-[86vw] max-w-[340px] flex-col border-r shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.09] px-3.5 py-3">
              <div className="text-[14px] font-semibold text-white">Encyclopedia Index</div>
              <button
                type="button"
                onClick={() => setMobileIndexOpen(false)}
                aria-label="Close Encyclopedia Index"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-[#9BA1B2] hover:bg-white/[0.06] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">{renderIndexRailContent()}</div>
          </aside>
        </div>
      )}

      {/* Slide-Over Local Wiki Agent + local Wiki Research drawer */}
      {chatDrawerOpen && (
        <div
          className="wb-lightbox-backdrop fixed inset-0 z-50 flex justify-end"
          onClick={() => setChatDrawerOpen(false)}
        >
          <aside
            className="wb-lightbox-surface flex h-full w-full max-w-[420px] flex-col border-l shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.09] px-4 py-3">
              <div>
                <h2 className="text-[14px] font-semibold text-white">Wiki &amp; Agent Army Chat</h2>
                <p className="font-mono text-[10.5px] text-[#858B9D]">
                  100% local Q15 engine · Wiki Research runs on local sources
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChatDrawerOpen(false)}
                aria-label="Close Wiki Chat"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-[#9BA1B2] hover:bg-white/[0.06] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 border-b border-white/[0.07] px-4 py-2.5">
              {[
                'Deploy army campaign',
                'Sort by JEPA impact',
                activePaper ? `Summarize ${activePaper.theoremName}` : 'Summarize latest',
                'Write a paper on surface-code crosstalk',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => void submitChatPrompt(preset)}
                  className="min-h-[32px] rounded border border-white/[0.1] bg-[#181B24] px-2.5 py-1 text-[11px] text-[#CFD3DF] transition-colors hover:border-accent/50 hover:text-white"
                >
                  {preset}
                </button>
              ))}
              {activePaper && (
                <button
                  type="button"
                  onClick={async () => {
                    const topic = activePaper.title;
                    setChatMessages((prev) => [
                      ...prev.slice(-24),
                      {
                        id: `u_wr_${Date.now()}`,
                        role: 'user',
                        content: `Wiki Research Brief: ${topic}`,
                        createdAtMs: Date.now(),
                      },
                    ]);
                    try {
                      const headers = await buildApiHeaders();
                      const res = await fetch('/api/wiki-research', {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({
                          topic,
                          theoremContext: activePaper.leanSource,
                        }),
                      });
                      const data = (await res.json()) as { source?: string; summary?: string };
                      setChatMessages((prev) => [
                        ...prev.slice(-24),
                        {
                          id: `a_wr_${Date.now()}`,
                          role: 'assistant',
                          content: data.summary || 'Wiki research brief completed.',
                          createdAtMs: Date.now(),
                          actionNote:
                            'Local Wiki Research',
                        },
                      ]);
                    } catch {
                      setChatMessages((prev) => [
                        ...prev.slice(-24),
                        {
                          id: `a_wr_err_${Date.now()}`,
                          role: 'assistant',
                          content:
                            'Unable to reach Wiki Research endpoint; local Lean archive remains active.',
                          createdAtMs: Date.now(),
                        },
                      ]);
                    }
                  }}
                  className="min-h-[32px] rounded border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20"
                >
                  Wiki Research Brief (local)
                </button>
              )}
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-lg px-3 py-2.5 text-[12.5px] leading-relaxed ${
                    msg.role === 'user'
                      ? 'ml-6 border border-line-strong bg-tint text-white'
                      : 'border border-white/[0.08] bg-[#171A23] text-[#D7DBE6]'
                  }`}
                >
                  <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                  {msg.actionNote && (
                    <div className="mt-1.5 font-mono text-[10.5px] text-emerald-300">
                      {msg.actionNote}
                    </div>
                  )}
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitChatPrompt(chatInput);
              }}
              className="border-t border-white/[0.09] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask, deploy army campaign, or draft Lean paper…"
                  className="min-h-[42px] min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0B0D12] px-3 py-2 text-[13px] text-white placeholder-[#6D7384] focus:border-accent/60 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send wiki prompt"
                  className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg bg-control text-white hover:bg-accent"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </div>
  );
};
