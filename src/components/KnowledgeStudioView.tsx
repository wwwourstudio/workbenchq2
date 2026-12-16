import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LocalResearchFilesBar } from './research/LocalResearchFilesBar';
import {
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Compass,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  GitBranch,
  Globe,
  List,
  Loader2,
  MessageSquare,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Swords,
  FlaskConical,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  ChatKnowledgeAttachment,
  GateEnvelope,
  KnowledgeStudioStage,
  NavTab,
  ResearchAgentModel,
  ResearchToolScope,
  SavedResearchReport,
  StepBatchReport,
  TokenActionKey,
  UserProfileDoc,
  WikiChatMessage,
  WikiDomainId,
  WikiPaperDoc,
  WikiSortMode,
} from '../types/workbench';
import type { AgentJepaFabricState, UniversalDomainId } from '../engine/agentJepaFabric';
import type { JepaWorldModelState } from '../engine/jepaEngine';
import { TOKEN_FEE_SCHEDULE } from '../config/tiers';
import {
  compileAndRepairLeanApi,
  draftVerifyAndTeachPaper,
  fetchLeanTheoremGraphApi,
  formatPaperBibTeX,
  formatPaperMarkdown,
  generateArticleQaEntry,
  JepaTeachResult,
  LeanCompileRepairResponse,
  LeanGraphStatusSummary,
  parseEnvelopeFromPaperWitness,
  processLocalWikiChat,
  sortWikiPapers,
  synthesizeBenchmarkQasmFromPaper,
  WIKI_DOMAIN_META,
  WIKI_DOMAINS,
} from '../engine/leanWikiEngine';
import {
  ArmyCadenceMode,
  ArmyCampaignFocus,
  ArmyDivisionId,
  CADENCE_SECONDS,
  findRelatedWikiArticles,
  loadAgentArmyState,
  recordArmyTrainingCycle,
  scaleAgentArmyBattalions,
  selectWeakestWikiDomain,
  subscribeAgentArmyState,
  toggleAgentDivisionActive,
  updateAgentArmyState,
  WikiAgentArmyState,
} from '../engine/wikiAgentArmyEngine';
import {
  deriveReportTitle,
  extractQasmFromMarkdown,
  extractShaFromMarkdown,
  extractTheoremNameFromMarkdown,
  findPublishedPaperForReport,
  findSourceReportForPaper,
  formalizeSourceToWikiPaper,
  KNOWLEDGE_REPORT_TEMPLATES,
  KNOWLEDGE_RESEARCH_PRESETS,
  knowledgeResearchStore,
  linkReportToWikiPaper,
  loadReportWikiLineage,
  researchReportToAttachment,
  safeParseCitationDomain,
  useKnowledgeResearchSnapshot,
  wikiPaperToAttachment,
} from '../engine/knowledgeBridge';
import { AgentArmyMissionControl } from './AgentArmyMissionControl';
import { KnowledgeChipLabView, type ChipDesignHandoff } from './KnowledgeChipLabView';
import { KnowledgeRnaLabView } from './KnowledgeRnaLabView';
import { KnowledgeMapPanel } from './KnowledgeMapPanel';
import { buildJepaPreBrief, matchJepaLeanDraftSuggestion } from '../engine/jepaPreBriefEngine';
import {
  agentArmyRunner,
  useAgentArmyRunner,
  type MissionTargetMode,
} from '../engine/agentArmyRunner.ts';
import { MissionQueuePanel } from './MissionQueuePanel';
import {
  missionsFromKernels,
  missionsFromMasteryBounties,
} from '../engine/armyMissionSources.ts';
import { listKernels } from '../services/kernelsService.ts';
import { MISSION_CADENCE_LABEL, type MissionSource } from '../engine/missionQueueEngine';
import {
  assessStaleness,
  buildDigest,
  buildKnowledgeGraph,
  CLAIM_CONFIDENCE_META,
  envelopeFingerprint,
  loadEnvelopeRecords,
  recordPaperEnvelope,
  scoreClaims,
  subscribeEnvelopeRecords,
} from '../engine/knowledgeGraphEngine';
import { Disclosure } from './neural/NeuralUi';
import type { RnaOrganismId } from '../engine/rnaDesignEngine';
import type { LocalChatMessage } from './ChatFirstView';
import { MarkdownRenderer } from './MarkdownRenderer';
import { WikiAgentArmyPanel } from './WikiAgentArmyPanel';
import { MobileBottomSheet } from './mobile/MobilePrimitives';
import { QuantumHeroHeader } from './QuantumHeroHeader';
import { StudioExpandableGuide } from './StudioExpandableGuide';

import { verificationLabel } from '../lib/verificationLabel';

export interface KnowledgeStudioViewProps {
  papers: WikiPaperDoc[];
  savedReports: SavedResearchReport[];
  stage: KnowledgeStudioStage;
  onChangeStage: (stage: KnowledgeStudioStage) => void;
  selectedPaperId: string;
  onSelectPaperId: (paperId: string) => void;
  onPublishPaper: (paper: WikiPaperDoc) => Promise<void>;
  onUpdatePaper: (paper: WikiPaperDoc) => void;
  onDeletePaper: (paperId: string) => Promise<void>;
  onSaveReport: (report: Omit<SavedResearchReport, 'ownerId' | 'updatedAtMs'>) => Promise<void>;
  onDeleteReport: (reportId: string) => Promise<void>;
  onTeachJepa: (domain: UniversalDomainId, repairedLean: string) => JepaTeachResult;
  envelope: GateEnvelope;
  jepaState: JepaWorldModelState;
  fabric: AgentJepaFabricState;
  latestReport: StepBatchReport | null;
  userProfile: UserProfileDoc | null;
  cloudSynced: boolean;
  onNavigate: (tab: NavTab) => void;
  onShowToast: (msg: string) => void;
  onBillTokenAction?: (action: TokenActionKey) => Promise<boolean>;
  onLoadQasmToComposer: (qasm: string) => void;
  onApplyEnvelope?: (patch: Partial<GateEnvelope>) => void;
  // Shared Studio Chat bridge
  chatMessages: LocalChatMessage[];
  chatStreaming: boolean;
  onSendGroundedChat: (prompt: string, attachments: ChatKnowledgeAttachment[]) => Promise<void>;
  onStopChatStreaming: () => void;
  onOpenChatWithAttachment: (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => void;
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

type UnifiedLibraryEntry =
  | {
      kind: 'wiki';
      id: string;
      title: string;
      updatedAtMs: number;
      citationsCount: number;
      paper: WikiPaperDoc;
    }
  | {
      kind: 'report';
      id: string;
      title: string;
      updatedAtMs: number;
      citationsCount: number;
      report: SavedResearchReport;
      publishedPaper: WikiPaperDoc | null;
    };

export const KnowledgeStudioView: React.FC<KnowledgeStudioViewProps> = ({
  papers,
  savedReports,
  stage: rawStage,
  onChangeStage,
  selectedPaperId,
  onSelectPaperId,
  onPublishPaper,
  onUpdatePaper,
  onDeletePaper,
  onSaveReport,
  onDeleteReport,
  onTeachJepa,
  envelope,
  jepaState,
  fabric,
  latestReport,
  userProfile,
  cloudSynced,
  onNavigate,
  onShowToast,
  onBillTokenAction,
  onLoadQasmToComposer,
  onApplyEnvelope,
  chatMessages,
  chatStreaming,
  onSendGroundedChat,
  onStopChatStreaming,
  onOpenChatWithAttachment,
}) => {
  const research = useKnowledgeResearchSnapshot();
  const stage: KnowledgeStudioStage =
    rawStage === 'research' ||
    rawStage === 'article' ||
    rawStage === 'compiler' ||
    rawStage === 'army' ||
    rawStage === 'chip' ||
    rawStage === 'rna'
      ? rawStage
      : 'article';

  // Left Unified Library Rail state
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'wiki' | 'report'>('all');
  const [indexMode, setIndexMode] = useState<'library' | 'qa' | 'graph'>('library');
  const [searchQuery, setSearchQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState<WikiDomainId | 'all'>('all');
  const [sortMode, setSortMode] = useState<WikiSortMode>('newest');
  const [mobileLibraryOpen, setMobileLibraryOpen] = useState(false);

  // Right Docked Copilot & Inspector state
  const [rightDockOpen, setRightDockOpen] = useState(true);
  const [mobileDockOpen, setMobileDockOpen] = useState(false);
  const [isXlDesktop, setIsXlDesktop] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 1280,
  );
  const [rightTab, setRightTab] = useState<'copilot' | 'inspector'>('copilot');
  const [copilotMode, setCopilotMode] = useState<'studio_chat' | 'followup' | 'local_q15'>('studio_chat');
  const [copilotInput, setCopilotInput] = useState('');
  const [localMessages, setLocalMessages] = useState<WikiChatMessage[]>([
    {
      id: 'ks_local_welcome',
      role: 'assistant',
      content:
        'Deterministic Local Q15 Copilot active (0 tokens). Ask about any verified theorem, sort or filter the library, say **"Deploy army campaign"**, or say **"Write a paper on qLDPC decoders"** to compile, verify, and distill into JEPA.',
      createdAtMs: Date.now(),
    },
  ]);

  // Report -> Wiki lineage & publishing state
  const [lineage, setLineage] = useState<Record<string, string>>(() => loadReportWikiLineage());
  const [promotingToWiki, setPromotingToWiki] = useState(false);
  const [showResearchOptions, setShowResearchOptions] = useState(false);
  const [showResearchTrace, setShowResearchTrace] = useState(true);
  const [inlineFollowupInput, setInlineFollowupInput] = useState('');

  // Article Reader state
  const [showProofCode, setShowProofCode] = useState(false);
  const [showRepairTrace, setShowRepairTrace] = useState(false);
  const [expandedQaIds, setExpandedQaIds] = useState<Record<string, boolean>>({});
  const [articleQuestion, setArticleQuestion] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [leanGraphStatus, setLeanGraphStatus] = useState<LeanGraphStatusSummary | null>(null);

  // AGI Agent Army & Continuous Self-Writing state
  const [army, setArmy] = useState<WikiAgentArmyState>(() => loadAgentArmyState(papers, fabric));
  const [autoEvolve, setAutoEvolve] = useState<boolean>(false);
  const [isDrafting, setIsDrafting] = useState<boolean>(false);
  const [draftStage, setDraftStage] = useState<string>('');
  const [secondsToNextWrite, setSecondsToNextWrite] = useState<number>(
    CADENCE_SECONDS[army.cadence],
  );
  const [evolveEpoch, setEvolveEpoch] = useState<number>(papers.length + 1);
  const draftingRef = useRef<boolean>(false);

  // Lean 4 Compiler & Self-Repair Studio state
  const [studioLeanSource, setStudioLeanSource] = useState<string>(BROKEN_REPAIRABLE_LEAN);
  const [studioWitnessSource, setStudioWitnessSource] = useState<string>('');
  const [studioTitle, setStudioTitle] = useState<string>(
    'Auto-Repaired Q15 Envelope Bound Certification',
  );
  const [studioDomain, setStudioDomain] = useState<WikiDomainId>('quantum_control');
  const [studioRunning, setStudioRunning] = useState<boolean>(false);
  const [studioResult, setStudioResult] = useState<LeanCompileRepairResponse | null>(null);

  // Agent Army mission control. The army lives at app level now, so a campaign
  // keeps running after you leave this page: this page reads and drives it.
  const runner = useAgentArmyRunner();
  const { queue, schedule } = runner;
  const missionSteps = runner.steps;
  const missionRunning = runner.running;
  const missionHistory = runner.history;

  // RNA Lab state
  const [rnaCertifying, setRnaCertifying] = useState(false);
  const [rnaHandoff, setRnaHandoff] = useState<{
    name: string;
    protein: string;
    organism: RnaOrganismId;
    seq: number;
  } | null>(null);
  const [rnaDesignLabel, setRnaDesignLabel] = useState<string | null>(null);

  // Chip Design Lab state
  const [chipCertifying, setChipCertifying] = useState(false);
  const [chipHandoff, setChipHandoff] = useState<ChipDesignHandoff | null>(null);

  // Living knowledge graph / re-verification
  const [envelopeRecords, setEnvelopeRecords] = useState<Record<string, string>>(() =>
    loadEnvelopeRecords(),
  );
  const [reverifying, setReverifying] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const copilotEndRef = useRef<HTMLDivElement | null>(null);

  const activePaper = useMemo(
    () => papers.find((p) => p.id === selectedPaperId) ?? papers[0] ?? null,
    [papers, selectedPaperId],
  );

  const activeSavedReport = useMemo(() => {
    if (research.activeReportId) {
      const found = savedReports.find((r) => r.id === research.activeReportId);
      if (found) return found;
    }
    if (research.session?.interactionId) {
      const found = savedReports.find((r) => r.interactionId === research.session?.interactionId);
      if (found) return found;
    }
    return null;
  }, [research.activeReportId, research.session?.interactionId, savedReports]);

  const activeResearchPublishedPaper = useMemo(() => {
    if (!research.session?.reportMarkdown) return null;
    return findPublishedPaperForReport(
      {
        id: research.activeReportId || research.session.interactionId,
        interactionId: research.session.interactionId,
        reportMarkdown: research.session.reportMarkdown,
      },
      papers,
      lineage,
    );
  }, [research.activeReportId, research.session, papers, lineage]);

  const activeResearchQasm = useMemo(
    () => (research.session?.reportMarkdown ? extractQasmFromMarkdown(research.session.reportMarkdown) : null),
    [research.session?.reportMarkdown],
  );

  const isResearchRunning =
    research.phase === 'starting' ||
    research.phase === 'polling_plan' ||
    research.phase === 'polling_report';

  // Active grounded document for Copilot & Inspector
  const activeGroundedAttachment: ChatKnowledgeAttachment | null = useMemo(() => {
    if (stage === 'research' && research.session?.reportMarkdown) {
      if (activeSavedReport) return researchReportToAttachment(activeSavedReport);
      return researchReportToAttachment({
        id: research.activeReportId || research.session.interactionId,
        ownerId: userProfile?.uid ?? 'local_session',
        title: deriveReportTitle(research.session.reportMarkdown, research.question),
        prompt: research.question,
        agent: research.session.agent,
        interactionId: research.session.interactionId,
        reportMarkdown: research.session.reportMarkdown,
        citations: research.session.citations,
        updatedAtMs: Date.now(),
      });
    }
    if (activePaper) return wikiPaperToAttachment(activePaper);
    return null;
  }, [stage, research.session, research.activeReportId, research.question, activeSavedReport, activePaper, userProfile?.uid]);

  // Unified Library items (Verified Wiki Papers + Research Reports)
  const unifiedEntries = useMemo<UnifiedLibraryEntry[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const sortedPapers = sortWikiPapers(papers, sortMode);

    const wikiEntries: UnifiedLibraryEntry[] = sortedPapers
      .filter((p) => (domainFilter === 'all' ? true : p.domain === domainFilter))
      .filter((p) => {
        if (!q) return true;
        return (
          p.title.toLowerCase().includes(q) ||
          p.abstract.toLowerCase().includes(q) ||
          p.theoremName.toLowerCase().includes(q) ||
          WIKI_DOMAIN_META[p.domain].label.toLowerCase().includes(q)
        );
      })
      .map((paper) => ({
        kind: 'wiki',
        id: paper.id,
        title: paper.title,
        updatedAtMs: paper.updatedAtMs || paper.createdAtMs,
        citationsCount: paper.citationsCount,
        paper,
      }));

    const reportEntries: UnifiedLibraryEntry[] = savedReports
      .filter((r) => {
        if (!q) return true;
        return (
          r.title.toLowerCase().includes(q) ||
          r.prompt.toLowerCase().includes(q) ||
          r.reportMarkdown.toLowerCase().includes(q)
        );
      })
      .map((report) => ({
        kind: 'report',
        id: report.id,
        title: report.title,
        updatedAtMs: report.updatedAtMs || Date.now(),
        citationsCount: report.citations?.length ?? 0,
        report,
        publishedPaper: findPublishedPaperForReport(report, papers, lineage),
      }));

    const combined: UnifiedLibraryEntry[] =
      libraryFilter === 'wiki'
        ? wikiEntries
        : libraryFilter === 'report'
        ? reportEntries
        : [...reportEntries, ...wikiEntries];

    if (libraryFilter === 'all') {
      return combined.sort((a, b) => {
        if (sortMode === 'citations') {
          return b.citationsCount - a.citationsCount || b.updatedAtMs - a.updatedAtMs;
        }
        return b.updatedAtMs - a.updatedAtMs;
      });
    }
    return combined;
  }, [papers, savedReports, searchQuery, domainFilter, sortMode, libraryFilter, lineage]);

  const allQaEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const out: Array<{ paper: WikiPaperDoc; qa: WikiPaperDoc['qaPairs'][number] }> = [];
    for (const p of papers) {
      for (const qa of p.qaPairs) {
        if (
          !q ||
          qa.question.toLowerCase().includes(q) ||
          qa.answer.toLowerCase().includes(q) ||
          qa.citedTheorem.toLowerCase().includes(q)
        ) {
          out.push({ paper: p, qa });
        }
      }
    }
    return out;
  }, [papers, searchQuery]);

  const knowledgeGraph = useMemo(
    () => buildKnowledgeGraph(papers, savedReports, lineage),
    [papers, savedReports, lineage],
  );

  const staleness = useMemo(
    () => assessStaleness(papers, envelope, envelopeRecords),
    [papers, envelope, envelopeRecords],
  );

  const digest = useMemo(
    () => buildDigest({ papers, reports: savedReports, graph: knowledgeGraph, staleness }),
    [papers, savedReports, knowledgeGraph, staleness],
  );

  // Live 0-token JEPA Pre-Flight Brief for Deep Research queries
  const researchJepaBrief = useMemo(() => {
    const q = research.question.trim();
    if (q.length < 8) return null;
    return buildJepaPreBrief({
      query: q,
      papers,
      savedReports,
      knowledgeGraph,
      fabric,
      jepaState,
      envelope,
    });
  }, [research.question, papers, savedReports, knowledgeGraph, fabric, jepaState, envelope]);

  // Highest-leverage JEPA Auto-Target for Agent Army
  const armyJepaRecommendation = useMemo(() => {
    const contradiction = knowledgeGraph.contradictions[0];
    if (contradiction) {
      return {
        title: contradiction.title,
        reason: contradiction.detail,
        topic: contradiction.suggestedTopic,
        domain: selectWeakestWikiDomain(papers).domain,
        kind: 'contradiction' as const,
      };
    }
    const gap = knowledgeGraph.gaps[0];
    if (gap) {
      return {
        title: `Expand ${gap.label} proof coverage`,
        reason: gap.reason,
        topic: gap.suggestedTopic,
        domain: gap.domain,
        kind: 'gap' as const,
      };
    }
    const weakest = selectWeakestWikiDomain(papers);
    return {
      title: `Strengthen ${WIKI_DOMAIN_META[weakest.domain].label}`,
      reason: `Lowest theorem density (${weakest.paperCount} verified) · high expected JEPA OOD reduction.`,
      topic: `Derive tighter Q15 stability bounds for ${WIKI_DOMAIN_META[weakest.domain].label}`,
      domain: weakest.domain,
      kind: 'weakest' as const,
    };
  }, [knowledgeGraph, papers]);

  const activeClaims = useMemo(
    () => (activePaper ? scoreClaims(activePaper, research.session?.citations ?? []) : []),
    [activePaper, research.session?.citations],
  );

  const activePaperStale = useMemo(() => {
    if (!activePaper) return false;
    return staleness.stale.some((p) => p.id === activePaper.id);
  }, [activePaper, staleness.stale]);

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (libraryFilter !== 'all') n += 1;
    if (domainFilter !== 'all') n += 1;
    if (sortMode !== 'newest') n += 1;
    return n;
  }, [libraryFilter, domainFilter, sortMode]);

  const relatedPapers = useMemo(() => {
    if (!activePaper) return [];
    return findRelatedWikiArticles(activePaper, papers);
  }, [activePaper, papers]);

  const sourceReportForActivePaper = useMemo(() => {
    if (!activePaper) return null;
    return findSourceReportForPaper(activePaper, savedReports, lineage);
  }, [activePaper, savedReports, lineage]);

  const activePaperWitnessEnvelope = useMemo(() => {
    if (!activePaper) return null;
    return parseEnvelopeFromPaperWitness(activePaper);
  }, [activePaper]);

  /** Remember which envelope an article was certified under, for re-verification. */
  const markCertified = useCallback(
    (paperId: string, overrideEnvelope?: GateEnvelope) => {
      setEnvelopeRecords(recordPaperEnvelope(paperId, envelopeFingerprint(overrideEnvelope ?? envelope)));
    },
    [envelope],
  );

  const copyText = useCallback(
    (key: string, value: string, label: string) => {
      navigator.clipboard?.writeText(value).catch(() => {});
      setCopiedKey(key);
      onShowToast(`Copied ${label}`);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600);
    },
    [onShowToast],
  );

  const applyArmyUpdate = useCallback(
    (updater: (prev: WikiAgentArmyState) => WikiAgentArmyState) => {
      const next = updateAgentArmyState(papers, fabric, updater);
      setArmy(next);
    },
    [papers, fabric],
  );

  // Autonomous Verified Paper Drafting (Agent Army / Local Q15 command)
  const triggerAutonomousPaperWrite = useCallback(
    async (opts?: {
      topic?: string;
      domainOverride?: WikiDomainId;
      exerciseAutoRepair?: boolean;
      /** Mission control reports its own progress, so skip the toast + stage jump. */
      silent?: boolean;
    }) => {
      if (draftingRef.current || agentArmyRunner.getSnapshot().running) return null;
      draftingRef.current = true;
      setIsDrafting(true);
      setDraftStage('Synthesizing Pure Lean 4 Core candidate…');

      try {
        const domainChoice =
          opts?.domainOverride ??
          (opts?.topic
            ? undefined
            : army.campaignFocus === 'auto_weakest'
            ? selectWeakestWikiDomain(papers).domain
            : army.campaignFocus);

        const seq = evolveEpoch;
        setEvolveEpoch((n) => n + 1);
        setDraftStage('Running Lean 4 compiler & CEGIS auto-repair…');

        const result = await draftVerifyAndTeachPaper({
          ownerId: userProfile?.uid ?? 'local_lean_wiki',
          topic: opts?.topic,
          domainOverride: domainChoice,
          seq,
          envelope,
          jepaState,
          fabric,
          latestReport,
          exerciseAutoRepair: opts?.exerciseAutoRepair ?? seq % 3 === 0,
          onTeachJepa,
        });

        if (!result.paper) {
          if (!opts?.silent) onShowToast('Candidate draft quarantined by Lean 4 Tier-1 gate.');
          return null;
        }

        setDraftStage('Distilling verified proof into JEPA & publishing…');
        await onPublishPaper(result.paper);
        markCertified(result.paper.id);
        applyArmyUpdate((prev) =>
          recordArmyTrainingCycle({
            army: prev,
            paper: result.paper!,
            mode: 'auto_evolution',
          }),
        );
        if (!opts?.silent) {
          onSelectPaperId(result.paper.id);
          onChangeStage('article');
          onShowToast(
            `Verified & published "${result.paper.theoremName}" (Gen #${result.paper.jepaGeneration})`,
          );
        }
        return result.paper;
      } finally {
        draftingRef.current = false;
        setIsDrafting(false);
        setDraftStage('');
      }
    },
    [
      army.campaignFocus,
      papers,
      fabric,
      evolveEpoch,
      userProfile?.uid,
      envelope,
      jepaState,
      latestReport,
      onTeachJepa,
      onPublishPaper,
      markCertified,
      applyArmyUpdate,
      onSelectPaperId,
      onChangeStage,
      onShowToast,
    ],
  );

  // --- Agent Army: the campaign itself runs app-wide (see engine/armyCampaign) ---

  /** Start a campaign now. Resolves with the filed paper, or null if quarantined. */
  const runMission = useCallback(
    async (opts: {
      mode: MissionTargetMode;
      topic?: string;
      domain?: WikiDomainId;
      reportId?: string;
    }) => {
      if (draftingRef.current || agentArmyRunner.getSnapshot().running) return null;
      const label =
        opts.mode === 'rna' && rnaDesignLabel
          ? rnaDesignLabel
          : opts.mode === 'report'
          ? savedReports.find((r) => r.id === opts.reportId)?.title
          : opts.topic;
      const topic =
        opts.mode === 'rna' && rnaDesignLabel
          ? `Stability and fidelity bounds for the synthetic RNA construct "${rnaDesignLabel}"`
          : opts.topic;
      return agentArmyRunner.runMission({ ...opts, topic, label });
    },
    [rnaDesignLabel, savedReports],
  );

  /** Take the next item off the standing work list and run it. */
  const runNextQueuedMission = useCallback(async () => {
    if (draftingRef.current || agentArmyRunner.getSnapshot().running) return false;
    return agentArmyRunner.runNext();
  }, []);

  /**
   * Take the open problems the app already tracks — Kernels of Truth with a
   * bounty behind them, and Mastery 100 capabilities nobody has solved — as
   * work. This queues the statements only; it claims no bounty.
   */
  const pullBountyMissions = useCallback(async () => {
    try {
      const kernels = await listKernels();
      const added =
        agentArmyRunner.addSourcedMissions(missionsFromMasteryBounties(kernels), 'mastery') +
        agentArmyRunner.addSourcedMissions(missionsFromKernels(kernels), 'kernel');
      onShowToast(
        added > 0
          ? `Queued ${added} open problem${added === 1 ? '' : 's'} from Kernels of Truth.`
          : 'Nothing new \u2014 every open bounty is already queued.',
      );
    } catch {
      onShowToast('Could not reach the Kernels of Truth hub.');
    }
  }, [onShowToast]);

  /** Put a topic on the standing work list. */
  const queueMission = useCallback(
    (
      topic: string,
      domain: WikiDomainId | undefined,
      reason: string,
      priority: 'high' | 'normal',
      source: MissionSource,
    ) => {
      const added = agentArmyRunner.enqueue({ topic, domain, reason, priority, source });
      onShowToast(added ? 'Queued for the army.' : 'Already in the standing work list.');
    },
    [onShowToast],
  );

  /**
   * Recompile every article certified under an older envelope. Local only: the
   * same Lean path that verified them the first time, so it costs nothing.
   */
  const handleReverifyStale = useCallback(async () => {
    if (reverifying || staleness.stale.length === 0) return;
    setReverifying(true);
    let ok = 0;
    let failed = 0;
    try {
      for (const paper of staleness.stale.slice(0, 12)) {
        const res = await compileAndRepairLeanApi({
          theoremName: paper.theoremName,
          leanSource: paper.leanSource,
          witnessSource: paper.witnessSource,
          maxIterations: 5,
          domain: paper.domain,
        });
        if (res.verified && res.axiomTier === 'tier1') {
          ok += 1;
          markCertified(paper.id);
          if (res.repairedLeanSource && res.repairedLeanSource !== paper.leanSource) {
            onUpdatePaper({
              ...paper,
              leanSource: res.repairedLeanSource.slice(0, 12000),
              witnessSource: (res.repairedWitnessSource || paper.witnessSource).slice(0, 6000),
              repairIterations: Math.max(0, Math.min(10, res.repairIterations)),
              updatedAtMs: Date.now(),
            });
          }
        } else {
          failed += 1;
        }
      }
      onShowToast(
        failed === 0
          ? `Re-verified ${ok} article(s) against the current envelope.`
          : `Re-verified ${ok}; ${failed} no longer pass and need attention.`,
      );
    } finally {
      setReverifying(false);
    }
  }, [reverifying, staleness.stale, markCertified, onUpdatePaper, onShowToast]);

  const handleReverifySinglePaper = useCallback(
    async (paper: WikiPaperDoc) => {
      if (reverifying) return;
      setReverifying(true);
      try {
        const res = await compileAndRepairLeanApi({
          theoremName: paper.theoremName,
          leanSource: paper.leanSource,
          witnessSource: paper.witnessSource,
          maxIterations: 5,
          domain: paper.domain,
        });
        if (res.verified && res.axiomTier === 'tier1') {
          markCertified(paper.id);
          onUpdatePaper({
            ...paper,
            leanSource: (res.repairedLeanSource || paper.leanSource).slice(0, 12000),
            witnessSource: (res.repairedWitnessSource || paper.witnessSource).slice(0, 6000),
            statementSha256: (res.statementSha256 || paper.statementSha256).slice(0, 128),
            compilerMode: res.compilerMode,
            repairIterations: Math.max(0, Math.min(10, res.repairIterations)),
            repairLog: res.repairLog.slice(0, 8),
            updatedAtMs: Date.now(),
          });
          onShowToast(`Verified "${paper.theoremName}" (${res.compilerMode}, ${res.compileDurationMs}ms)`);
        } else {
          onShowToast('Verification gate flagged an issue — inspect in Lean Studio.');
        }
      } finally {
        setReverifying(false);
      }
    },
    [reverifying, markCertified, onUpdatePaper, onShowToast],
  );

  const handleDownloadPaperLean = useCallback(
    (paper: WikiPaperDoc) => {
      const content = [
        `-- ${paper.title}`,
        `-- SHA-256: ${paper.statementSha256}`,
        '',
        paper.leanSource,
        '',
        paper.witnessSource,
      ]
        .filter(Boolean)
        .join('\n');
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(paper.theoremName || 'verified_theorem').replace(/[^a-zA-Z0-9_-]/g, '_')}.lean`;
      a.click();
      URL.revokeObjectURL(url);
      onShowToast(`Downloaded ${paper.theoremName}.lean`);
    },
    [onShowToast],
  );

  const handleSendPaperToCompiler = useCallback(
    (paper: WikiPaperDoc) => {
      const extracted = extractQasmFromMarkdown(formatPaperMarkdown(paper));
      const qasm = extracted ?? synthesizeBenchmarkQasmFromPaper(paper, envelope);
      onLoadQasmToComposer(qasm);
      onNavigate('compiler');
      onShowToast(
        extracted
          ? 'Loaded embedded circuit into the Compiler.'
          : `Synthesized ${WIKI_DOMAIN_META[paper.domain].shortLabel} OpenQASM 3.0 benchmark for Compiler.`,
      );
    },
    [envelope, onLoadQasmToComposer, onNavigate, onShowToast],
  );

  const handleApplyPaperEnvelope = useCallback(
    (paper: WikiPaperDoc) => {
      const parsed = parseEnvelopeFromPaperWitness(paper);
      if (!parsed || !onApplyEnvelope) {
        onShowToast('No ShardEnvelope witness parameters found in this proof.');
        return;
      }
      onApplyEnvelope({
        epsQ15: parsed.epsQ15,
        maxSqErrQ15: parsed.maxSqErrQ15,
        minMarginQ15: parsed.minMarginQ15,
        clampAlphaQ15: parsed.clampAlphaQ15,
        subEpsDriftCapQ15: parsed.subEpsDriftCapQ15,
        maxResyncTicks: parsed.maxResyncTicks,
      });
      markCertified(paper.id, { ...envelope, ...parsed });
      onShowToast(
        `Applied ${paper.theoremName} envelope (eps=${parsed.epsQ15}, alpha=${parsed.clampAlphaQ15})`,
      );
    },
    [envelope, markCertified, onApplyEnvelope, onShowToast],
  );

  const handleHardenPaper = useCallback(
    (paper: WikiPaperDoc) => {
      queueMission(
        `Harden and extend ${paper.theoremName}: tighter Q15 stability bounds & counter-examples`,
        paper.domain,
        `Hardening "${paper.title.slice(0, 64)}"`,
        'high',
        'manual',
      );
    },
    [queueMission],
  );

  // --- RNA Lab hand-offs ---
  const handleResearchConstruct = useCallback(
    (prompt: string) => {
      knowledgeResearchStore.resetForNewResearch(prompt);
      onChangeStage('research');
      onShowToast('Construct handed to Deep Research — review the prompt and run it.');
    },
    [onChangeStage, onShowToast],
  );

  const handleCertifyConstruct = useCallback(
    async (name: string, markdown: string) => {
      if (rnaCertifying) return;
      setRnaCertifying(true);
      setRnaDesignLabel(name);
      try {
        const result = await formalizeSourceToWikiPaper({
          ownerId: userProfile?.uid ?? 'local_lean_wiki',
          title: `${name} — verified design record`,
          prompt: `Formal design record for the synthetic RNA construct ${name}`,
          markdown,
          citations: [],
          codeSteps: [],
          envelope,
          jepaState,
          fabric,
          latestReport,
          existingPaperCount: papers.length,
          onTeachJepa,
        });

        if (!result.paper) {
          onShowToast('Lean 4 gate quarantined the design record. Opening Lean Studio to inspect.');
          setStudioTitle(`${name} — verified design record`);
          setStudioLeanSource(result.compileResult.repairedLeanSource || BROKEN_REPAIRABLE_LEAN);
          setStudioWitnessSource(result.compileResult.repairedWitnessSource || '');
          setStudioResult(result.compileResult);
          onChangeStage('compiler');
          return;
        }

        await onPublishPaper(result.paper);
        markCertified(result.paper.id);
        onSelectPaperId(result.paper.id);
        onChangeStage('article');
        onShowToast(`Certified "${name}" into the Verified Wiki (Gen #${result.paper.jepaGeneration})`);
      } catch {
        onShowToast('Unable to certify this construct.');
      } finally {
        setRnaCertifying(false);
      }
    },
    [
      rnaCertifying,
      userProfile?.uid,
      envelope,
      jepaState,
      fabric,
      latestReport,
      papers.length,
      onTeachJepa,
      onPublishPaper,
      markCertified,
      onSelectPaperId,
      onChangeStage,
      onShowToast,
    ],
  );

  const handleDiscussConstruct = useCallback(
    (name: string, markdown: string) => {
      setRnaDesignLabel(name);
      onOpenChatWithAttachment(
        {
          kind: 'report',
          id: `rna_${Date.now().toString(36)}`,
          title: name,
          summary: markdown.slice(0, 1800),
        } satisfies ChatKnowledgeAttachment,
        `Review this synthetic RNA construct design and flag anything risky.`,
      );
    },
    [onOpenChatWithAttachment],
  );

  // --- Chip Design Lab hand-offs ---
  const handleResearchChip = useCallback(
    (prompt: string) => {
      knowledgeResearchStore.resetForNewResearch(prompt);
      onChangeStage('research');
      onShowToast('Chip architecture brief loaded into Deep Research — review or run.');
    },
    [onChangeStage, onShowToast],
  );

  const handleCertifyChip = useCallback(
    async (name: string, markdown: string) => {
      if (chipCertifying) return;
      setChipCertifying(true);
      try {
        const result = await formalizeSourceToWikiPaper({
          ownerId: userProfile?.uid ?? 'local_lean_wiki',
          title: `${name} — certified chip blueprint`,
          prompt: `Formal Lean 4 Q15 verification record for quantum/cryo chip architecture ${name}`,
          markdown,
          citations: [],
          codeSteps: [],
          envelope,
          jepaState,
          fabric,
          latestReport,
          existingPaperCount: papers.length,
          onTeachJepa,
        });

        if (!result.paper) {
          onShowToast('Lean 4 gate quarantined this chip blueprint. Opening Lean Studio to inspect.');
          setStudioTitle(`${name} — certified chip blueprint`);
          setStudioLeanSource(result.compileResult.repairedLeanSource || BROKEN_REPAIRABLE_LEAN);
          setStudioWitnessSource(result.compileResult.repairedWitnessSource || '');
          setStudioResult(result.compileResult);
          onChangeStage('compiler');
          return;
        }

        await onPublishPaper(result.paper);
        markCertified(result.paper.id);
        onSelectPaperId(result.paper.id);
        onChangeStage('article');
        onShowToast(`Certified chip "${name}" into Verified Wiki (Gen #${result.paper.jepaGeneration})`);
      } catch {
        onShowToast('Unable to certify this chip blueprint.');
      } finally {
        setChipCertifying(false);
      }
    },
    [
      chipCertifying,
      userProfile?.uid,
      envelope,
      jepaState,
      fabric,
      latestReport,
      papers.length,
      onTeachJepa,
      onPublishPaper,
      markCertified,
      onSelectPaperId,
      onChangeStage,
      onShowToast,
    ],
  );

  const handleDiscussChip = useCallback(
    (name: string, markdown: string) => {
      onOpenChatWithAttachment(
        {
          kind: 'report',
          id: `chip_${Date.now().toString(36)}`,
          title: name,
          summary: markdown.slice(0, 1800),
        } satisfies ChatKnowledgeAttachment,
        `Audit this quantum chip floorplan for crosstalk collisions, thermal ceiling headroom, and Q15 decoder margins.`,
      );
    },
    [onOpenChatWithAttachment],
  );

  const handleCompileChipQasm = useCallback(
    (qasm: string) => {
      onLoadQasmToComposer(qasm);
      onNavigate('compiler');
      onShowToast('Loaded topology-aware OpenQASM 3.0 benchmark into Compiler & QIR Studio.');
    },
    [onLoadQasmToComposer, onNavigate, onShowToast],
  );

  // --- Side effects (all hooks unconditionally at top level before handlers) ---

  // The runner tops the queue up from the digest on its own, so it needs the
  // digest this page computes. Queue state and history are persisted there.
  useEffect(() => {
    agentArmyRunner.setDigest(digest);
  }, [digest]);

  useEffect(() => {
    setArmy(loadAgentArmyState(papers, fabric));
    const unsubArmy = subscribeAgentArmyState(setArmy);
    const unsubEnv = subscribeEnvelopeRecords(setEnvelopeRecords);
    return () => {
      unsubArmy();
      unsubEnv();
    };
  }, [papers, fabric]);

  useEffect(() => {
    if (!userProfile?.uid) return;
    let cancelled = false;
    void fetchLeanTheoremGraphApi().then((status) => {
      if (!cancelled && status) setLeanGraphStatus(status);
    });
    return () => {
      cancelled = true;
    };
  }, [userProfile?.uid]);

  // Keyboard `/` focuses Unified Library search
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
      } else if (e.key === 'Escape') {
        setMobileLibraryOpen(false);
        setMobileDockOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    copilotEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatMessages.length, localMessages.length, research.followups.length, copilotMode]);


  // Optional auto-evolve timer
  useEffect(() => {
    if (!autoEvolve) return;
    const interval = setInterval(() => {
      setSecondsToNextWrite((prev) => {
        if (prev <= 1) {
          if (papers.length < MAX_AUTO_PAPERS && !draftingRef.current) {
            void triggerAutonomousPaperWrite();
          }
          return CADENCE_SECONDS[army.cadence];
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [autoEvolve, army.cadence, papers.length, triggerAutonomousPaperWrite]);

  // Start Deep Research (with token billing guard)
  const handleRunDeepResearch = async (promptOverride?: string) => {
    const targetPrompt = (promptOverride ?? research.question).trim();
    if (!targetPrompt || isResearchRunning) return;
    if (onBillTokenAction) {
      const approved = await onBillTokenAction('research_launch');
      if (!approved) return;
    }
    onChangeStage('research');
    await knowledgeResearchStore.startResearch({
      promptOverride: targetPrompt,
      origin: 'studio',
    });
  };

  // 1-Click Verify & Publish Research Report to Lean Wiki
  const handleVerifyAndPublishReport = async () => {
    const sess = research.session;
    if (!sess?.reportMarkdown || promotingToWiki) return;

    if (activeResearchPublishedPaper) {
      onSelectPaperId(activeResearchPublishedPaper.id);
      onChangeStage('article');
      return;
    }

    setPromotingToWiki(true);
    try {
      const title = deriveReportTitle(sess.reportMarkdown, research.question);
      const result = await formalizeSourceToWikiPaper({
        ownerId: userProfile?.uid ?? 'local_lean_wiki',
        title,
        prompt: research.question || title,
        markdown: sess.reportMarkdown,
        citations: sess.citations,
        codeSteps: sess.codeSteps,
        envelope,
        jepaState,
        fabric,
        latestReport,
        existingPaperCount: papers.length,
        onTeachJepa,
      });

      if (!result.paper) {
        onShowToast('Lean 4 verifier quarantined the extracted proof. Opening Lean Studio to inspect.');
        setStudioTitle(title);
        setStudioLeanSource(result.compileResult.repairedLeanSource || BROKEN_REPAIRABLE_LEAN);
        setStudioWitnessSource(result.compileResult.repairedWitnessSource || '');
        setStudioResult(result.compileResult);
        onChangeStage('compiler');
        return;
      }

      await onPublishPaper(result.paper);
      markCertified(result.paper.id);
      const nextLineage = linkReportToWikiPaper(
        research.activeReportId || sess.interactionId,
        result.paper.id,
      );
      const nextLineage2 = sess.interactionId
        ? linkReportToWikiPaper(sess.interactionId, result.paper.id)
        : nextLineage;
      setLineage(nextLineage2);
      applyArmyUpdate((prev) =>
        recordArmyTrainingCycle({
          army: prev,
          paper: result.paper!,
          teachResult: result.teachResult,
          mode: 'full_campaign',
        }),
      );
      onSelectPaperId(result.paper.id);
      onChangeStage('article');
      onShowToast(
        `Verified & published "${result.paper.theoremName}" to Lean Wiki (Gen #${result.paper.jepaGeneration})`,
      );
    } catch {
      onShowToast('Unable to verify and publish report to Lean Wiki.');
    } finally {
      setPromotingToWiki(false);
    }
  };

  const handleOpenProofInLeanStudio = (source: {
    title: string;
    lean: string;
    witness: string;
    domain?: WikiDomainId;
  }) => {
    setStudioTitle(source.title.slice(0, 140));
    setStudioLeanSource(source.lean);
    setStudioWitnessSource(source.witness);
    if (source.domain) setStudioDomain(source.domain);
    setStudioResult(null);
    onChangeStage('compiler');
  };

  // Manual Lean 4 Compiler Studio submit
  const handleRunLeanStudio = async (publishAfter: boolean) => {
    if (!studioLeanSource.trim() || studioRunning) return;
    setStudioRunning(true);
    try {
      const thmMatch = studioLeanSource.match(/\b(?:theorem|lemma)\s+([a-zA-Z_][a-zA-Z0-9_]*)/);
      const res = await compileAndRepairLeanApi({
        theoremName: thmMatch?.[1] ?? 'custom_studio_theorem',
        leanSource: studioLeanSource,
        witnessSource: studioWitnessSource,
        maxIterations: 5,
        domain: studioDomain,
      });
      setStudioResult(res);
      setStudioLeanSource(res.repairedLeanSource);
      if (res.repairedWitnessSource) setStudioWitnessSource(res.repairedWitnessSource);

      if (publishAfter && res.verified && res.axiomTier === 'tier1') {
        const teach = onTeachJepa(WIKI_DOMAIN_META[studioDomain].fabricDomain, res.repairedLeanSource);
        const now = Date.now();
        const paper: WikiPaperDoc = {
          id: `wiki_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          ownerId: userProfile?.uid ?? 'local_lean_wiki',
          title: (studioTitle.trim() || `Verified Theorem ${res.theoremName}`).slice(0, 218),
          domain: studioDomain,
          abstract: `Manually authored theorem \`${res.theoremName}\`, ${verificationLabel(res.compilerMode).short.toLowerCase()} (${res.compilerMode}, ${res.repairIterations} repair pass${res.repairIterations === 1 ? '' : 'es'}) distilled into local JEPA weights.`,
          methodology: `Compiled via Pure Lean 4 Core AST & Q15 bound verifier with NonVacuityAudit witness and SHA-256 commitment ${res.statementSha256.slice(0, 16)}…`,
          empiricalTelemetry: `JEPA Gen #${teach.generation} · OOD ${teach.oodBeforeQ15}→${teach.oodAfterQ15} Q15 · Freivalds 64-rd ${teach.freivaldsPassed ? 'PASS' : 'HOLD'}.`,
          summaryPoints: [
            `Tier-1 axioms only (${res.axioms.join(', ') || 'propext, Quot.sound'}), zero sorry.`,
            `Verified in ${res.compileDurationMs}ms (${res.repairIterations} auto-repair passes).`,
            `Trained local JEPA curriculum to Gen #${teach.generation}.`,
          ],
          theoremName: res.theoremName.slice(0, 120),
          leanSource: res.repairedLeanSource.slice(0, 12000),
          witnessSource: (res.repairedWitnessSource || studioWitnessSource || 'theorem witness_ok : True := trivial').slice(0, 6000),
          statementSha256: res.statementSha256.slice(0, 128),
          axiomTier: 'tier1',
          compilerMode: res.compilerMode,
          repairIterations: Math.max(0, Math.min(10, res.repairIterations)),
          repairLog: res.repairLog.slice(0, 8),
          qaPairs: [
            {
              id: `qa_${now.toString(36)}_1`,
              question: `What does ${res.theoremName} formally guarantee?`,
              answer: `Theorem \`${res.theoremName}\` passed Pure Lean 4 Core certification with zero sorrys and was distilled into ${WIKI_DOMAIN_META[studioDomain].label} JEPA weights.`,
              citedTheorem: res.theoremName.slice(0, 120),
            },
          ],
          jepaTaught: teach.taught,
          jepaGeneration: teach.generation,
          jepaOodBeforeQ15: teach.oodBeforeQ15,
          jepaOodAfterQ15: teach.oodAfterQ15,
          freivaldsPassed: teach.freivaldsPassed,
          citationsCount: 1,
          createdAtMs: now,
          updatedAtMs: now,
        };
        await onPublishPaper(paper);
        markCertified(paper.id);
        applyArmyUpdate((prev) =>
          recordArmyTrainingCycle({
            army: prev,
            paper,
            teachResult: teach,
            mode: 'article_hardening',
          }),
        );
        onSelectPaperId(paper.id);
        onChangeStage('article');
        onShowToast(`Certified & published "${paper.theoremName}"`);
      } else if (res.verified) {
        onShowToast(`Compiled cleanly (${res.compilerMode} · ${res.compileDurationMs}ms)`);
      } else {
        onShowToast('Draft quarantined by Lean 4 Tier-1 gate.');
      }
    } finally {
      setStudioRunning(false);
    }
  };

  // In-article deterministic Q&A
  const handleAskArticleQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePaper || !articleQuestion.trim()) return;
    const qa = generateArticleQaEntry(activePaper, articleQuestion.trim());
    const updated: WikiPaperDoc = {
      ...activePaper,
      qaPairs: [qa, ...activePaper.qaPairs].slice(0, 16),
      updatedAtMs: Date.now(),
    };
    onUpdatePaper(updated);
    setExpandedQaIds((prev) => ({ ...prev, [qa.id]: true }));
    setArticleQuestion('');
    onShowToast('Added verified Q&A entry to article');
  };

  // Research inline follow-up
  const handleSubmitResearchFollowup = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || research.followupBusy) return;
    if (onBillTokenAction) {
      const ok = await onBillTokenAction('research_followup');
      if (!ok) return;
    }
    await knowledgeResearchStore.askFollowup(q);
  };

  // Docked Copilot submit (handles Studio Chat, Research Follow-up, and 0-token Local Q15)
  const handleSubmitCopilot = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = copilotInput.trim();
    if (!prompt) return;
    setCopilotInput('');

    if (copilotMode === 'studio_chat') {
      const attachments = activeGroundedAttachment ? [activeGroundedAttachment] : [];
      await onSendGroundedChat(prompt, attachments);
      return;
    }

    if (copilotMode === 'followup') {
      if (!research.session?.interactionId) {
        onShowToast('Open or run a Deep Research report first to ask a follow-up.');
        return;
      }
      await handleSubmitResearchFollowup(prompt);
      return;
    }

    // Deterministic Local Q15 Wiki Command (0 tokens)
    const userMsg: WikiChatMessage = {
      id: `l_u_${Date.now()}`,
      role: 'user',
      content: prompt,
      createdAtMs: Date.now(),
    };
    setLocalMessages((prev) => [...prev, userMsg]);

    if (/deploy\s+army|army\s+campaign|train\s+agents/i.test(prompt)) {
      const paper = await triggerAutonomousPaperWrite({ exerciseAutoRepair: true });
      setLocalMessages((prev) => [
        ...prev,
        {
          id: `l_a_${Date.now()}`,
          role: 'assistant',
          content: paper
            ? `Agent Army campaign complete: verified \`${paper.theoremName}\` under Tier-1 axioms and trained JEPA to Gen #${paper.jepaGeneration}.`
            : 'Agent Army campaign was quarantined by the Lean 4 Tier-1 gate.',
          createdAtMs: Date.now(),
          citedPaperIds: paper ? [paper.id] : [],
        },
      ]);
      return;
    }

    const res = processLocalWikiChat({ prompt, papers, activePaper });
    if (res.nextSortMode) setSortMode(res.nextSortMode);
    if (res.nextDomainFilter) setDomainFilter(res.nextDomainFilter);
    if (res.selectPaperId) {
      onSelectPaperId(res.selectPaperId);
      onChangeStage('article');
    }
    setLocalMessages((prev) => [
      ...prev,
      {
        id: `l_a_${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        createdAtMs: Date.now(),
        citedPaperIds: res.citedPaperIds,
        actionNote: res.actionNote,
      },
    ]);
    if (res.requestDraftTopic) {
      void triggerAutonomousPaperWrite({
        topic: res.requestDraftTopic,
        domainOverride: res.requestDraftDomain,
      });
    }
  };

  const handleDownloadResearchMd = () => {
    const md = research.session?.reportMarkdown;
    if (!md) return;
    const citations = research.session?.citations ?? [];
    const sourcesBlock =
      citations.length > 0
        ? `\n\n---\n\n## Verified Sources\n\n${citations
            .map((c, idx) => `${idx + 1}. [${c.title}](${c.url})`)
            .join('\n')}`
        : '';
    const blob = new Blob([`${md}${sourcesBlock}`], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workbenchq_research_${(research.session?.interactionId || 'report').slice(0, 12)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast('Exported research report (.md)');
  };

  // --- Shared Left Pane Content (Desktop Rail + Mobile Drawer) ---
  const renderLibraryPane = (isMobileDrawer: boolean) => (
    <div className="flex h-full min-h-0 flex-col bg-[#13151B]/75">
      {/* Top Studio Header & New Research CTA */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-3">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-white">Knowledge Studio</div>
          <div className="font-mono text-[10.5px] text-[#8C919F] tabular-nums">
            {papers.length} verified · {savedReports.length} reports
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              knowledgeResearchStore.resetForNewResearch('');
              onChangeStage('research');
              if (isMobileDrawer) setMobileLibraryOpen(false);
            }}
            className="flex h-8 items-center gap-1 rounded-lg bg-control px-2.5 text-[11.5px] font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-accent"
            title="Start new Deep Research"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
          {isMobileDrawer && (
            <button
              type="button"
              onClick={() => setMobileLibraryOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] text-[#9A9AA6] hover:text-white"
              aria-label="Close studio index drawer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Instant Search + Compact Streamlined Controls */}
      <div className="space-y-2 border-b border-white/[0.08] px-3 py-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7D8291]" />
          <input
            ref={isMobileDrawer ? undefined : searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search papers, theorems, reports…"
            aria-label="Search Knowledge Studio"
            className="w-full rounded-lg border border-white/[0.09] bg-[#0D0F14] py-1.5 pl-8 pr-7 text-[12px] text-white placeholder-[#767B8A] focus:border-accent/60 focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7D8291] hover:text-white"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[10px] text-[#666B7A]">
              /
            </span>
          )}
        </div>

        {/* Single Clean Mode Switch: Browse | Q&A | Graph */}
        <div className="grid grid-cols-3 gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5 text-[11px] font-medium">
          {(
            [
              { id: 'library', label: 'Browse' },
              { id: 'qa', label: 'Q&A' },
              { id: 'graph', label: 'Graph' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setIndexMode(tab.id)}
              className={`rounded-md py-1 whitespace-nowrap transition-colors ${
                indexMode === tab.id
                  ? 'bg-[#1F232E] text-white'
                  : 'text-[#8C919F] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {indexMode === 'library' && (
          <details className="group rounded-lg border border-white/[0.08] bg-[#0D0F14]/70">
            <summary className="flex cursor-pointer list-none items-center justify-between px-2.5 py-1.5 text-[11px] text-[#8C919F] hover:text-white">
              <span>Filters &amp; sort</span>
              <span className="font-mono text-[10px] text-[#7D8291]">
                {activeFilterCount > 0 ? `${activeFilterCount} active` : 'default'}
              </span>
            </summary>
            <div className="grid grid-cols-3 gap-1.5 px-1.5 pb-1.5">
            <select
              value={libraryFilter}
              onChange={(e) => setLibraryFilter(e.target.value as 'all' | 'wiki' | 'report')}
              aria-label="Filter by entry type"
              className="min-w-0 rounded-md border border-white/[0.08] bg-[#0D0F14] px-1.5 py-1 text-[11px] text-[#D4D6DF] focus:border-accent/60 focus:outline-none"
            >
              <option value="all">All types</option>
              <option value="wiki">Verified</option>
              <option value="report">Reports</option>
            </select>
            <select
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value as WikiDomainId | 'all')}
              aria-label="Filter by domain"
              className="min-w-0 rounded-md border border-white/[0.08] bg-[#0D0F14] px-1.5 py-1 text-[11px] text-[#D4D6DF] focus:border-accent/60 focus:outline-none"
            >
              <option value="all">Domains</option>
              {WIKI_DOMAINS.map((d) => (
                <option key={d} value={d}>
                  {WIKI_DOMAIN_META[d].shortLabel}
                </option>
              ))}
            </select>
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as WikiSortMode)}
              aria-label="Sort entries"
              className="min-w-0 rounded-md border border-white/[0.08] bg-[#0D0F14] px-1.5 py-1 text-[11px] text-[#D4D6DF] focus:border-accent/60 focus:outline-none"
            >
              <option value="newest">Newest</option>
              <option value="citations">Citations</option>
              <option value="jepa_impact">Impact</option>
              <option value="repairs">Repairs</option>
            </select>
            </div>
          </details>
        )}
      </div>

      {/* Live Running Research Item pinned at top when active */}
      {isResearchRunning && (
        <button
          type="button"
          onClick={() => {
            onChangeStage('research');
            if (isMobileDrawer) setMobileLibraryOpen(false);
          }}
          className="flex items-center justify-between gap-2 border-b border-line-strong bg-tint px-3.5 py-2.5 text-left transition-colors hover:bg-accent/15"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-emphasis">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span className="truncate">Deep Research Running</span>
            </div>
            <div className="mt-0.5 truncate text-[11px] text-[#D4D6DF]">
              {research.question || 'Synthesizing report…'}
            </div>
          </div>
          <span className="font-mono text-[11px] text-emphasis tabular-nums shrink-0">
            {research.elapsedSec}s
          </span>
        </button>
      )}

      {/* Scrollable Library Content */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {indexMode === 'library' && (
          <div className="space-y-1">
            {unifiedEntries.length === 0 ? (
              <div className="px-3 py-8 text-center">
                <p className="text-xs text-[#9A9AA6]">No matching papers or reports.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setLibraryFilter('all');
                    setDomainFilter('all');
                  }}
                  className="mt-2 text-xs font-medium text-emphasis hover:text-white"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              unifiedEntries.map((entry) => {
                if (entry.kind === 'report') {
                  const isActive =
                    stage === 'research' &&
                    (research.activeReportId === entry.report.id ||
                      (Boolean(entry.report.interactionId) &&
                        research.session?.interactionId === entry.report.interactionId));
                  return (
                    <div
                      key={`rep_${entry.id}`}
                      className={`group flex items-start gap-1.5 rounded-lg border px-2.5 py-2 transition-colors ${
                        isActive
                          ? 'border-line-strong bg-[#1B1E28]'
                          : 'border-transparent hover:border-white/[0.08] hover:bg-white/[0.03]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          knowledgeResearchStore.loadSavedReport(entry.report);
                          onChangeStage('research');
                          if (isMobileDrawer) setMobileLibraryOpen(false);
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="line-clamp-2 text-[12.5px] font-medium leading-snug text-[#F0F1F5]">
                          {entry.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-[#8C919F] tabular-nums">
                          <span className={entry.publishedPaper ? 'text-emerald-400' : 'text-amber-400'}>
                            {entry.publishedPaper ? 'Published' : 'Research Draft'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{entry.citationsCount} src</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatTimeAgo(entry.updatedAtMs)}</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteReport(entry.report.id)}
                        className="mt-0.5 flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded text-[#6F7484] opacity-80 transition-opacity hover:bg-white/[0.06] hover:text-rose-400 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100"
                        title="Delete research report"
                        aria-label={`Delete ${entry.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                }

                const p = entry.paper;
                const isActive = stage === 'article' && activePaper?.id === p.id;
                const canDelete = p.ownerId !== 'system_lean_wiki';
                return (
                  <div
                    key={`wiki_${p.id}`}
                    className={`group flex items-start gap-1.5 rounded-lg border px-2.5 py-2 transition-colors ${
                      isActive
                        ? 'border-line-strong bg-[#1B1E28]'
                        : 'border-transparent hover:border-white/[0.08] hover:bg-white/[0.03]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectPaperId(p.id);
                        onChangeStage('article');
                        if (isMobileDrawer) setMobileLibraryOpen(false);
                      }}
                      className="min-w-0 flex-1 overflow-hidden text-left"
                    >
                      <div
                        title={p.title}
                        className="truncate text-[12.5px] font-medium leading-snug text-[#F0F1F5]"
                      >
                        {p.title}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 overflow-hidden truncate font-mono text-[10.5px] text-[#8C919F] tabular-nums">
                        <span className="shrink-0 text-emerald-400" title={verificationLabel(p.compilerMode).detail}>
                          {verificationLabel(p.compilerMode).short}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{WIKI_DOMAIN_META[p.domain].shortLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="shrink-0">Gen {p.jepaGeneration}</span>
                      </div>
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void onDeletePaper(p.id)}
                        className="mt-0.5 flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded text-[#6F7484] opacity-80 transition-opacity hover:bg-white/[0.06] hover:text-rose-400 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100"
                        title="Delete paper"
                        aria-label={`Delete ${p.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {indexMode === 'qa' && (
          <div className="space-y-1.5">
            {allQaEntries.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-[#8C919F]">No matching Q&A entries.</p>
            ) : (
              allQaEntries.slice(0, 40).map(({ paper, qa }) => (
                <button
                  key={`${paper.id}_${qa.id}`}
                  type="button"
                  onClick={() => {
                    onSelectPaperId(paper.id);
                    setExpandedQaIds((prev) => ({ ...prev, [qa.id]: true }));
                    onChangeStage('article');
                    if (isMobileDrawer) setMobileLibraryOpen(false);
                  }}
                  className="block w-full min-w-0 overflow-hidden rounded-lg border border-white/[0.06] bg-[#161922] px-2.5 py-2 text-left transition-colors hover:border-white/[0.16]"
                >
                  <div title={qa.question} className="truncate text-[12px] font-medium text-white">
                    {qa.question}
                  </div>
                  <div title={qa.citedTheorem} className="mt-1 truncate font-mono text-[10.5px] text-[#C4CCE0]">
                    {qa.citedTheorem}
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {indexMode === 'graph' && (
          <div className="min-w-0 space-y-2 overflow-hidden px-1">
            {activePaper ? (
              <>
                <div className="min-w-0 overflow-hidden rounded-lg border border-white/[0.08] bg-[#161922] p-2.5">
                  <div className="font-mono text-[10px] text-[#8C919F]">Selected Theorem Node</div>
                  <div
                    title={activePaper.title}
                    className="mt-0.5 truncate text-[12px] font-semibold text-white"
                  >
                    {activePaper.title}
                  </div>
                  <div
                    title={activePaper.theoremName}
                    className="mt-1 truncate font-mono text-[10.5px] text-emerald-400"
                  >
                    {activePaper.theoremName}
                  </div>
                </div>
                <div className="px-1 font-mono text-[10.5px] text-[#8C919F]">
                  Connected Proofs ({relatedPapers.length})
                </div>
                {relatedPapers.map(({ paper: rel, relation }) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => {
                      onSelectPaperId(rel.id);
                      onChangeStage('article');
                      if (isMobileDrawer) setMobileLibraryOpen(false);
                    }}
                    className="flex w-full min-w-0 items-center justify-between gap-2 overflow-hidden rounded-lg border border-white/[0.06] bg-[#151820] px-2.5 py-2 text-left hover:border-accent/45"
                  >
                    <div className="min-w-0 flex-1 overflow-hidden">
                      <div title={rel.title} className="truncate text-[12px] font-medium text-[#E8E9EF]">
                        {rel.title}
                      </div>
                      <div className="truncate font-mono text-[10px] text-[#8C919F]">
                        {WIKI_DOMAIN_META[rel.domain].shortLabel} · {relation}
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-emphasis" />
                  </button>
                ))}
              </>
            ) : (
              <p className="px-3 py-6 text-center text-xs text-[#8C919F]">
                Select a verified Wiki paper to inspect its theorem graph.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Quiet Sync & Quick Draft Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] px-3.5 py-2.5 font-mono text-[10.5px] text-[#8C919F]">
        <span>{cloudSynced ? 'Local vault · Signed in' : 'Local vault active'}</span>
        <button
          type="button"
          disabled={isDrafting}
          onClick={() => void triggerAutonomousPaperWrite()}
          className="font-sans text-[11px] font-medium text-emphasis hover:text-white disabled:opacity-50"
        >
          {isDrafting ? 'Drafting…' : '+ Auto-Verify Paper'}
        </button>
      </div>
    </div>
  );

  // --- Shared Right Pane Content (Docked Copilot + Live Inspector) ---
  const renderRightDockPane = (isMobileDrawer: boolean) => {
    const activeReportCitations = research.session?.citations ?? [];
    const activeReportSearches = research.session?.searchSteps ?? [];
    const activeReportThm = research.session?.reportMarkdown
      ? extractTheoremNameFromMarkdown(research.session.reportMarkdown)
      : null;
    const activeReportSha = research.session?.reportMarkdown
      ? extractShaFromMarkdown(research.session.reportMarkdown)
      : null;

    return (
      <div className="flex h-full min-h-0 flex-col bg-[#13151B]/75">
        {/* Dock Header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-3 py-2.5">
          <div className="grid flex-1 grid-cols-2 gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5 text-[11.5px] font-medium">
            <button
              type="button"
              onClick={() => setRightTab('copilot')}
              className={`rounded-md py-1 whitespace-nowrap transition-colors ${
                rightTab === 'copilot' ? 'bg-[#1F232E] text-white' : 'text-[#8C919F] hover:text-white'
              }`}
            >
              Copilot
            </button>
            <button
              type="button"
              onClick={() => setRightTab('inspector')}
              className={`rounded-md py-1 whitespace-nowrap transition-colors ${
                rightTab === 'inspector' ? 'bg-[#1F232E] text-white' : 'text-[#8C919F] hover:text-white'
              }`}
            >
              Inspector
            </button>
          </div>
          <button
            type="button"
            onClick={() => (isMobileDrawer ? setMobileDockOpen(false) : setRightDockOpen(false))}
            className="flex min-h-[38px] min-w-[38px] sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] text-[#8C919F] hover:text-white"
            title="Collapse Copilot & Inspector"
            aria-label="Collapse Copilot & Inspector"
          >
            {isMobileDrawer ? <X className="h-4 w-4" /> : <PanelRightClose className="h-4 w-4" />}
          </button>
        </div>

        {rightTab === 'copilot' ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {/* Active Grounded Context Line */}
            <div className="border-b border-white/[0.07] bg-[#161922] px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[10.5px] text-[#9BA1B0]">
                  {activeGroundedAttachment
                    ? `Grounded: ${activeGroundedAttachment.title}`
                    : 'No active document selected'}
                </span>
                {activeGroundedAttachment && (
                  <button
                    type="button"
                    onClick={() => onOpenChatWithAttachment(activeGroundedAttachment)}
                    className="shrink-0 text-[11px] font-medium text-emphasis whitespace-nowrap hover:text-white"
                  >
                    Full Chat
                  </button>
                )}
              </div>

              {/* Copilot Mode Switcher */}
              <div className="mt-2 grid grid-cols-3 gap-0.5 rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5 text-[10.5px]">
                <button
                  type="button"
                  onClick={() => setCopilotMode('studio_chat')}
                  className={`rounded-md py-1 font-medium whitespace-nowrap transition-colors ${
                    copilotMode === 'studio_chat'
                      ? 'bg-control text-white'
                      : 'text-[#8C919F] hover:text-white'
                  }`}
                >
                  Studio Chat
                </button>
                <button
                  type="button"
                  disabled={!research.session?.interactionId}
                  onClick={() => setCopilotMode('followup')}
                  className={`rounded-md py-1 font-medium whitespace-nowrap transition-colors disabled:opacity-40 ${
                    copilotMode === 'followup'
                      ? 'bg-control text-white'
                      : 'text-[#8C919F] hover:text-white'
                  }`}
                >
                  Follow-up
                </button>
                <button
                  type="button"
                  onClick={() => setCopilotMode('local_q15')}
                  className={`rounded-md py-1 font-medium whitespace-nowrap transition-colors ${
                    copilotMode === 'local_q15'
                      ? 'bg-control text-white'
                      : 'text-[#8C919F] hover:text-white'
                  }`}
                >
                  Local · 0t
                </button>
              </div>
            </div>

            {/* Copilot Message Stream */}
            <div className="flex-1 space-y-2.5 overflow-y-auto px-3 py-3">
              {copilotMode === 'studio_chat' && (
                <>
                  {chatMessages.length === 0 ? (
                    <div className="space-y-2 py-4">
                      <p className="text-xs leading-relaxed text-[#9A9AA6]">
                        Ask Studio Chat anything about the active{' '}
                        {stage === 'research' ? 'Research report' : 'Lean Wiki article'}. Your message
                        automatically attaches its theorem, hash, and summary to the shared Chat thread.
                      </p>
                      {activeGroundedAttachment && (
                        <div className="space-y-1.5 pt-1">
                          {[
                            `Stress-test the core bounds in "${activeGroundedAttachment.title.slice(0, 48)}"`,
                            'Generate an OpenQASM 3.0 circuit benchmark grounded in this study',
                          ].map((q) => (
                            <button
                              key={q}
                              type="button"
                              disabled={chatStreaming}
                              onClick={() => void onSendGroundedChat(q, [activeGroundedAttachment])}
                              className="w-full rounded-lg border border-white/[0.08] bg-[#181B24] px-2.5 py-2 text-left text-[11.5px] text-[#D4D6DF] transition-colors hover:border-accent/50 hover:text-white"
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    chatMessages.slice(-12).map((m) => (
                      <div
                        key={m.id}
                        className={`min-w-0 overflow-hidden rounded-lg border px-2.5 py-2 text-[12px] leading-relaxed ${
                          m.role === 'user'
                            ? 'ml-4 border-line-strong bg-tint text-white'
                            : 'mr-2 border-white/[0.08] bg-[#181B24] text-[#E4E6EE]'
                        }`}
                      >
                        <div className="mb-1 font-mono text-[10px] text-[#8C919F]">
                          {m.role === 'user' ? 'You' : 'WorkBenchQ Studio Chat'}
                        </div>
                        <div className="max-h-[260px] min-w-0 overflow-y-auto">
                          <MarkdownRenderer
                            markdown={m.content.replace(/\[\[WB_[A-Z_]+:[\s\S]*?\]\]/g, '').trim() || 'Synthesizing…'}
                            compact
                          />
                        </div>
                      </div>
                    ))
                  )}
                </>
              )}

              {copilotMode === 'followup' && (
                <>
                  {research.followups.length === 0 ? (
                    <p className="py-4 text-xs leading-relaxed text-[#9A9AA6]">
                      Ask targeted follow-up questions against the active Deep Research session (
                      {TOKEN_FEE_SCHEDULE.research_followup.tokens} tokens/turn).
                    </p>
                  ) : (
                    research.followups.map((turn) => (
                      <div
                        key={turn.id}
                        className={`min-w-0 overflow-hidden rounded-lg border px-2.5 py-2 text-[12px] ${
                          turn.role === 'user'
                            ? 'ml-4 border-line-strong bg-tint text-white'
                            : turn.error
                            ? 'border-rose-500/35 bg-rose-500/10 text-rose-200'
                            : 'mr-2 border-white/[0.08] bg-[#181B24] text-[#E4E6EE]'
                        }`}
                      >
                        <MarkdownRenderer markdown={turn.content} compact />
                      </div>
                    ))
                  )}
                </>
              )}

              {copilotMode === 'local_q15' && (
                <>
                  {localMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`min-w-0 overflow-hidden rounded-lg border px-2.5 py-2 text-[12px] ${
                        msg.role === 'user'
                          ? 'ml-4 border-line-strong bg-tint text-white'
                          : 'mr-2 border-white/[0.08] bg-[#181B24] text-[#E4E6EE]'
                      }`}
                    >
                      <MarkdownRenderer markdown={msg.content} compact />
                      {msg.citedPaperIds && msg.citedPaperIds.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5 border-t border-white/[0.06] pt-1.5">
                          {msg.citedPaperIds.slice(0, 3).map((pid) => {
                            const refP = papers.find((p) => p.id === pid);
                            if (!refP) return null;
                            return (
                              <button
                                key={pid}
                                type="button"
                                onClick={() => {
                                  onSelectPaperId(refP.id);
                                  onChangeStage('article');
                                  if (isMobileDrawer) setMobileDockOpen(false);
                                }}
                                className="max-w-full truncate text-left font-mono text-[10.5px] text-[#C4CCE0] underline-offset-2 hover:underline"
                              >
                                {refP.theoremName}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </>
              )}
              <div ref={copilotEndRef} />
            </div>

            {/* Copilot Input Bar */}
            <form
              onSubmit={(e) => void handleSubmitCopilot(e)}
              className="border-t border-white/[0.08] bg-[#111319] p-2.5"
            >
              <div className="flex items-end gap-1.5 rounded-lg border border-white/[0.1] bg-[#181B24] p-1.5 focus-within:border-accent/60">
                <textarea
                  rows={2}
                  value={copilotInput}
                  onChange={(e) => setCopilotInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSubmitCopilot(e);
                    }
                  }}
                  placeholder={
                    copilotMode === 'studio_chat'
                      ? 'Ask grounded Studio Chat…'
                      : copilotMode === 'followup'
                      ? 'Ask Research follow-up…'
                      : 'Local Q15 command (0 tokens)…'
                  }
                  className="max-h-[96px] min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1 text-[12.5px] text-white placeholder-[#767B8A] focus:outline-none"
                />
                {copilotMode === 'studio_chat' && chatStreaming ? (
                  <button
                    type="button"
                    onClick={onStopChatStreaming}
                    className="flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-md bg-white text-[#0B0C10]"
                    aria-label="Stop response"
                  >
                    <Square className="h-3 w-3 fill-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!copilotInput.trim() || research.followupBusy}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-control text-white transition-colors hover:bg-accent disabled:bg-white/[0.08] disabled:text-[#6B6B76]"
                    aria-label="Send message"
                  >
                    {research.followupBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ArrowUp className="h-4 w-4" />
                    )}
                  </button>
                )}
              </div>
              <div className="mt-1.5 flex items-center justify-between px-0.5 font-mono text-[10px] text-[#7D8291]">
                <span>
                  {copilotMode === 'local_q15'
                    ? 'Deterministic Q15 · 0 tok'
                    : copilotMode === 'followup'
                    ? `Research Follow-up · ${TOKEN_FEE_SCHEDULE.research_followup.tokens}t`
                    : `Shared Studio Chat · ${TOKEN_FEE_SCHEDULE.chat_medium.tokens}t`}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('chat')}
                  className="font-sans text-[10.5px] font-medium text-[#9BA1B0] hover:text-white"
                >
                  Open Chat →
                </button>
              </div>
            </form>
          </div>
        ) : (
          /* Inspector Tab: Citations, Proof Certificate, Q15 Metrics, Actions */
          <div className="flex-1 space-y-4 overflow-y-auto px-3.5 py-3.5">
            {stage === 'research' && research.session ? (
              <>
                <div className="space-y-1.5 border-b border-white/[0.08] pb-3.5">
                  <div className="font-mono text-[10.5px] text-[#8C919F]">Verification Bridge</div>
                  <div className="text-[12.5px] font-medium text-white">
                    {activeResearchPublishedPaper
                      ? 'Certified in Lean Wiki'
                      : 'Ready for Tier-1 Lean Certification'}
                  </div>
                  {activeReportThm && (
                    <div className="break-all font-mono text-[11px] text-[#C4CCE0]">{activeReportThm}</div>
                  )}
                  {activeReportSha && (
                    <div className="truncate font-mono text-[10px] text-[#7D8291]">
                      SHA-256: {activeReportSha.slice(0, 20)}…
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={promotingToWiki || !research.session.reportMarkdown}
                    onClick={() => void handleVerifyAndPublishReport()}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg bg-control px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-accent disabled:opacity-50"
                  >
                    {promotingToWiki ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Compiling & Certifying…</span>
                      </>
                    ) : activeResearchPublishedPaper ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Open Verified Article</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>Verify & Publish to Wiki</span>
                      </>
                    )}
                  </button>
                  {activeResearchQasm && (
                    <button
                      type="button"
                      onClick={() => {
                        onLoadQasmToComposer(activeResearchQasm);
                        onNavigate('compiler');
                      }}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#181B24] px-3 py-2 text-xs font-medium text-[#D4D6DF] hover:border-white/25 hover:text-white"
                    >
                      <Cpu className="h-3.5 w-3.5 text-[#C4CCE0]" />
                      <span>Load QASM into Compiler</span>
                    </button>
                  )}
                </div>

                {/* Citations */}
                <div className="space-y-2 border-b border-white/[0.08] pb-3.5">
                  <div className="flex items-center justify-between font-mono text-[10.5px] text-[#8C919F] tabular-nums">
                    <span>Verified Sources</span>
                    <span>{activeReportCitations.length}</span>
                  </div>
                  {activeReportCitations.length === 0 ? (
                    <p className="text-xs text-[#7D8291]">Citations will populate as synthesis completes.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {activeReportCitations.map((c, idx) => (
                        <a
                          key={`${c.url}_${idx}`}
                          href={c.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block rounded-lg border border-white/[0.06] bg-[#161922] px-2.5 py-2 transition-colors hover:border-white/[0.18]"
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <span className="line-clamp-2 text-[11.5px] font-medium text-[#E4E6EE]">
                              {idx + 1}. {c.title}
                            </span>
                            <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-[#8C919F]" />
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10px] text-[#7D8291]">
                            {safeParseCitationDomain(c.url)}
                          </div>
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                {/* Search Queries Trace */}
                {activeReportSearches.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-mono text-[10.5px] text-[#8C919F]">
                      Executed Queries ({activeReportSearches.reduce((a, s) => a + s.queries.length, 0)})
                    </div>
                    <div className="space-y-1">
                      {activeReportSearches.flatMap((s) => s.queries).slice(0, 12).map((q, i) => (
                        <div
                          key={`${q}_${i}`}
                          className="truncate font-mono text-[11px] text-[#B6BCCB]"
                        >
                          {i + 1}. {q}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : activePaper ? (
              <>
                <div className="space-y-2 border-b border-white/[0.08] pb-3.5">
                  <div className="font-mono text-[10.5px] text-[#8C919F]">Tier-1 Proof Certificate</div>
                  <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
                    <div className="rounded-lg border border-white/[0.07] bg-[#161922] p-2">
                      <div className="text-[10px] text-[#7D8291]">Status</div>
                      <div className="mt-0.5 font-semibold text-emerald-400" title={verificationLabel(activePaper.compilerMode).detail}>
                        {verificationLabel(activePaper.compilerMode).short}
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/[0.07] bg-[#161922] p-2">
                      <div className="text-[10px] text-[#7D8291]">Freivalds 64-rd</div>
                      <div className="mt-0.5 font-semibold text-[#C4CCE0]">
                        {activePaper.freivaldsPassed ? 'PASS (2^-64)' : 'HOLD'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/[0.07] bg-[#161922] p-2">
                      <div className="text-[10px] text-[#7D8291]">JEPA OOD Q15</div>
                      <div className="mt-0.5 font-semibold text-white">
                        {activePaper.jepaOodBeforeQ15} → {activePaper.jepaOodAfterQ15}
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/[0.07] bg-[#161922] p-2">
                      <div className="text-[10px] text-[#7D8291]">Repair Passes</div>
                      <div className="mt-0.5 font-semibold text-white">
                        {activePaper.repairIterations}
                      </div>
                    </div>
                  </div>
                  <div className="space-y-1 pt-1 font-mono text-[10.5px] text-[#9BA1B0]">
                    <div className="truncate">Theorem: {activePaper.theoremName}</div>
                    <div className="truncate">
                      SHA-256: {activePaper.statementSha256.slice(0, 22)}…
                    </div>
                    <div>
                      Verifier: {activePaper.compilerMode}
                      {leanGraphStatus
                        ? ` · ${leanGraphStatus.lakeAvailable ? 'lake ready' : 'AST engine'}${
                            leanGraphStatus.theoremsCount > 0
                              ? ` (${leanGraphStatus.theoremsCount} graph nodes)`
                              : ''
                          }`
                        : ''}
                    </div>
                    {sourceReportForActivePaper && (
                      <button
                        type="button"
                        onClick={() => {
                          knowledgeResearchStore.loadSavedReport(sourceReportForActivePaper);
                          onChangeStage('research');
                        }}
                        className="mt-0.5 inline-flex items-center gap-1 font-sans text-[11px] font-medium text-emphasis hover:text-white"
                      >
                        <ArrowRight className="h-3 w-3" />
                        <span className="truncate">Source: {sourceReportForActivePaper.title}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Live GateEnvelope Reference & Witness Sync */}
                <div className="space-y-2 border-b border-white/[0.08] pb-3.5">
                  <div className="flex items-center justify-between font-mono text-[10.5px] text-[#8C919F]">
                    <span>{activePaperWitnessEnvelope ? 'Proven vs Live Envelope' : 'Active Workspace Envelope'}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-[#C8CDD8]">
                    <span>
                      epsQ15: {activePaperWitnessEnvelope?.epsQ15 ?? envelope.epsQ15}
                      {activePaperWitnessEnvelope && activePaperWitnessEnvelope.epsQ15 !== envelope.epsQ15
                        ? ` (live ${envelope.epsQ15})`
                        : ''}
                    </span>
                    <span>alpha: {activePaperWitnessEnvelope?.clampAlphaQ15 ?? envelope.clampAlphaQ15 ?? 12288}</span>
                    <span>resync: {activePaperWitnessEnvelope?.maxResyncTicks ?? envelope.maxResyncTicks}t</span>
                    <span>maxSq: {activePaperWitnessEnvelope?.maxSqErrQ15 ?? envelope.maxSqErrQ15 ?? 2048}</span>
                  </div>
                  {activePaperWitnessEnvelope && onApplyEnvelope && (
                    <button
                      type="button"
                      onClick={() => handleApplyPaperEnvelope(activePaper)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.08] px-3 py-1.5 text-[11.5px] font-medium text-emerald-300 transition-colors hover:border-emerald-400/50 hover:bg-emerald-500/15"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>Apply Witness Envelope</span>
                    </button>
                  )}
                </div>

                {/* Quick Actions */}
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenChatWithAttachment(wikiPaperToAttachment(activePaper))}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-control px-3 py-2 text-xs font-medium text-white hover:bg-accent"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Cite in Chat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenProofInLeanStudio({
                        title: activePaper.title,
                        lean: activePaper.leanSource,
                        witness: activePaper.witnessSource,
                        domain: activePaper.domain,
                      })
                    }
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#181B24] px-3 py-2 text-xs font-medium text-[#D4D6DF] hover:border-white/25 hover:text-white"
                  >
                    <Wrench className="h-3.5 w-3.5 text-emphasis" />
                    <span>Open in Lean Studio</span>
                  </button>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSendPaperToCompiler(activePaper)}
                      className="flex items-center justify-center gap-1 rounded-lg border border-white/[0.1] bg-[#181B24] px-2.5 py-1.5 text-[11.5px] font-medium text-[#D4D6DF] hover:border-white/25 hover:text-white"
                    >
                      <Cpu className="h-3.5 w-3.5 text-[#C4CCE0]" />
                      <span>Compiler</span>
                    </button>
                    <button
                      type="button"
                      disabled={reverifying}
                      onClick={() => void handleReverifySinglePaper(activePaper)}
                      className="flex items-center justify-center gap-1 rounded-lg border border-white/[0.1] bg-[#181B24] px-2.5 py-1.5 text-[11.5px] font-medium text-[#D4D6DF] hover:border-white/25 hover:text-white disabled:opacity-50"
                    >
                      {reverifying ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      <span>Re-verify</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleHardenPaper(activePaper)}
                      className="flex items-center justify-center gap-1 rounded-lg border border-white/[0.1] bg-[#181B24] px-2.5 py-1.5 text-[11.5px] font-medium text-[#D4D6DF] hover:border-white/25 hover:text-white"
                    >
                      <Swords className="h-3.5 w-3.5 text-emphasis" />
                      <span>Harden</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadPaperLean(activePaper)}
                      className="flex items-center justify-center gap-1 rounded-lg border border-white/[0.1] bg-[#181B24] px-2.5 py-1.5 text-[11.5px] font-medium text-[#D4D6DF] hover:border-white/25 hover:text-white"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>.lean</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-[#8C919F]">
                  {stage === 'rna'
                    ? 'Design a construct in the RNA Lab, then certify it to see its proof certificate here.'
                    : stage === 'army'
                    ? 'Deploy a campaign and the article it files will show its certificate here.'
                    : 'Select a Wiki paper or run Deep Research to inspect citations and formal certificates.'}
                </p>
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeStage('research')}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-control px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-accent"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    <span>Start Deep Research</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeStage('army')}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#181B24] px-3 py-2 text-xs font-medium text-[#D4D6DF] hover:border-white/25 hover:text-white"
                  >
                    <Swords className="h-3.5 w-3.5 text-emphasis" />
                    <span>Let the army write one (0 tokens)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const isCopilotActive = isXlDesktop ? rightDockOpen : mobileDockOpen;

  return (
    <div className="flex h-full min-h-0 md:h-[calc(100vh-58px)] w-full min-w-0 flex-col overflow-hidden text-[#F4F5F7]">
      {/* Unified Knowledge Studio Top Stage Header */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 sm:gap-2 border-b border-white/[0.08] bg-[#12141B] px-2.5 py-1.5 sm:px-4 sm:py-2">
        <div className="flex min-w-0 flex-1 sm:flex-none items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setMobileLibraryOpen(true)}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#181B24] px-2.5 text-xs font-medium text-[#D4D6DF] whitespace-nowrap shrink-0 hover:text-white xl:hidden"
            aria-label="Open Knowledge Studio index"
          >
            <PanelLeftOpen className="h-3.5 w-3.5 text-[#ff6e30]" />
            <span className="hidden sm:inline">Index</span>
          </button>

          {/* Single-row Stage Switcher (matches Kernels Hub header) */}
          <div
            role="tablist"
            aria-label="Knowledge Studio stages"
            className="no-scrollbar flex min-w-0 flex-1 sm:flex-none items-center gap-0.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0D0F14] p-0.5"
          >
            {(
              [
                { id: 'research', label: 'Deep Research', short: 'Research', icon: Compass },
                { id: 'article', label: 'Verified Wiki', short: 'Wiki', icon: BookOpen },
                { id: 'compiler', label: 'Lean Studio', short: 'Lean', icon: Wrench },
                { id: 'army', label: 'Agent Army', short: 'Army', icon: Swords },
                { id: 'chip', label: 'Chip Design', short: 'Chip', icon: Cpu },
                { id: 'rna', label: 'RNA Lab', short: 'RNA', icon: FlaskConical },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = stage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChangeStage(item.id)}
                  className={`flex h-8 items-center gap-1 sm:gap-1.5 rounded-md px-2 sm:px-2.5 text-[11.5px] sm:text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[#1F232E] text-white'
                      : 'text-[#8E94A4] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#ff6e30]' : ''}`} />
                  <span className="hidden sm:inline">{item.label}</span>
                  <span className="sm:hidden">{item.short}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden lg:flex items-center gap-2 font-mono text-[11px] text-[#8C919F] tabular-nums whitespace-nowrap">
            <span className="text-[#ff6e30]">JEPA Gen {fabric.generation}</span>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!isXlDesktop) {
                setMobileDockOpen((v) => !v);
              } else {
                setRightDockOpen((v) => !v);
              }
            }}
            className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              rightDockOpen
                ? 'border-[#ff4d00]/45 bg-[#1F232E] text-white'
                : 'border-white/[0.09] bg-[#181B24] text-[#D4D6DF] hover:text-white'
            }`}
            title="Toggle Copilot & Inspector panel"
          >
            {isCopilotActive ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Copilot</span>
          </button>
        </div>
      </div>

      {/* 3-Pane Studio Body */}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Desktop Left Studio Index Rail */}
        <aside className="hidden xl:flex w-[264px] 2xl:w-[292px] shrink-0 flex-col border-r border-white/[0.08]">
          {renderLibraryPane(false)}
        </aside>

        {/* Mobile/Tablet Left Studio Index Bottom Sheet */}
        <MobileBottomSheet
          open={mobileLibraryOpen}
          onClose={() => setMobileLibraryOpen(false)}
          title="Studio Library"
          subtitle={`${papers.length} verified · ${savedReports.length} reports`}
          maxHeightClass="max-h-[85dvh]"
        >
          <div className="-mx-4 -my-3.5 h-[68dvh] flex flex-col">
            {renderLibraryPane(true)}
          </div>
        </MobileBottomSheet>

        {/* Center Main Stage Canvas */}
        <div className="min-w-0 flex-1 overflow-y-auto px-3 pt-2.5 pb-24 sm:px-5 sm:py-4 lg:px-6">
          <div key={stage} className="wb-studio-stage-enter">
          {/* STAGE 1: DEEP RESEARCH */}
          {stage === 'research' && (
            <div className="mx-auto w-full max-w-5xl space-y-4">
              {/* Bold Editorial Glassmorphic Hero Header */}
              <QuantumHeroHeader
                accent="copper"
                meta={
                  <>
                    <span className="inline-flex items-center gap-1.5 font-mono text-white">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#ff4d00]" aria-hidden="true" />
                      JEPA Gen #{fabric.generation}
                    </span>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <span className="font-mono text-[#D6DAE6]">
                      {savedReports.length} saved report{savedReports.length === 1 ? '' : 's'}
                    </span>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <span className="font-mono text-[#A5ACBC]">
                      {research.agentModel === 'deep-research-max-preview-04-2026' ? 'Max' : 'Standard'} · {TOKEN_FEE_SCHEDULE.research_launch.tokens}t
                    </span>
                  </>
                }
                title="Deep Research & Formal Synthesis"
                subtitle="Investigate hard technical questions with JEPA pre-flight priors, then certify reports into Lean-verified Wiki articles in one click."
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => setShowResearchOptions((v) => !v)}
                      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                        showResearchOptions
                          ? 'border-[#ff4d00]/50 bg-[#ff4d00]/12 text-white'
                          : 'border-white/[0.11] bg-[#0D0F16]/85 text-[#C8CDD8] hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 text-[#ff6e30]" />
                      <span>Options</span>
                    </button>
                    {isResearchRunning ? (
                      <button
                        type="button"
                        onClick={knowledgeResearchStore.cancelResearch}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3.5 text-xs font-semibold text-rose-200 whitespace-nowrap hover:bg-rose-500/25"
                      >
                        <Square className="h-3 w-3 fill-current" />
                        <span>Stop ({research.elapsedSec}s)</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!research.question.trim()}
                        onClick={() => void handleRunDeepResearch()}
                        className="wb-orange-cta inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-45"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Run Deep Research</span>
                      </button>
                    )}
                  </>
                }
              />

              {/* Compact Glassmorphic Expandable Workflow Guide */}
              <StudioExpandableGuide
                storageKey="wb_guide_ks_research_v1"
                title="How to use Deep Research"
                subtitle="4-step synthesis, JEPA pre-flight & starter prompts"
                icon={<Compass className="h-3.5 w-3.5" />}
                steps={[
                  {
                    step: '01',
                    title: 'Pose Question',
                    summary: 'Describe a hardware, QEC, math, or proof problem to investigate.',
                    accentClass: 'text-[#ff6e30]',
                  },
                  {
                    step: '02',
                    title: 'JEPA Pre-Flight',
                    summary: 'Zero-token latent scan pulls verified Wiki priors and OOD gain.',
                    accentClass: 'text-amber-300',
                  },
                  {
                    step: '03',
                    title: 'Follow-Up & Cite',
                    summary: 'Drill deeper inline or attach findings straight into Studio Chat.',
                    accentClass: 'text-emerald-400',
                  },
                  {
                    step: '04',
                    title: 'Certify to Wiki',
                    summary: 'Compile extracted claims through Tier-1 Lean 4 into Verified Wiki.',
                    accentClass: 'text-[#C4CCE0]',
                    onClick: () => onChangeStage('article'),
                  },
                ]}
                footer={
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10.5px] text-[#8E95A6] mr-1">Starter Prompts:</span>
                    {KNOWLEDGE_RESEARCH_PRESETS.slice(0, 3).map((preset) => (
                      <button
                        key={preset.title}
                        type="button"
                        onClick={() => void handleRunDeepResearch(preset.prompt)}
                        className="rounded-md border border-white/[0.09] bg-[#0D1017]/80 px-2.5 py-1 text-[11px] font-medium text-[#D6DAE6] transition-colors hover:border-[#ff4d00]/50 hover:text-white"
                      >
                        {preset.title}
                      </button>
                    ))}
                  </div>
                }
              />

              {/* Glassmorphic Prompt Composer */}
              <div className="wb-studio-panel p-4 sm:p-5">
                {/* Research Prompt Textarea */}
                <div className="rounded-xl border border-white/[0.1] bg-[#0B0D13]/90 p-3 focus-within:border-[#ff4d00]/60">
                  <textarea
                    rows={3}
                    value={research.question}
                    onChange={(e) => knowledgeResearchStore.setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        void handleRunDeepResearch();
                      }
                    }}
                    placeholder="Ask a deep technical question, benchmark QPU modalities, or audit a formal proof architecture…"
                    className="w-full resize-none bg-transparent text-sm leading-relaxed text-white placeholder-[#767B8A] focus:outline-none"
                  />

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-2">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#8C919F]">
                      <span>
                        {research.agentModel === 'deep-research-max-preview-04-2026'
                          ? `Max · ${TOKEN_FEE_SCHEDULE.research_launch.tokens}t`
                          : `Standard · ${TOKEN_FEE_SCHEDULE.research_launch.tokens}t`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {research.collaborativePlanning ? 'Plan approval ON' : 'Autonomous run'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {isResearchRunning ? (
                        <button
                          type="button"
                          onClick={knowledgeResearchStore.cancelResearch}
                          className="flex h-9 items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-medium text-rose-200 whitespace-nowrap hover:bg-rose-500/25"
                        >
                          <Square className="h-3 w-3 fill-current" />
                          <span>Stop ({research.elapsedSec}s)</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!research.question.trim()}
                          onClick={() => void handleRunDeepResearch()}
                          className="flex h-9 items-center gap-1.5 rounded-lg bg-control px-4 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-accent disabled:bg-white/[0.08] disabled:text-[#6B6B76]"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Run Deep Research</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Collapsible Research Options */}
                {showResearchOptions && (
                  <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-white/[0.07] pt-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="block space-y-1">
                      <span className="font-mono text-[10.5px] text-[#8C919F]">Agent Model</span>
                      <select
                        value={research.agentModel}
                        onChange={(e) =>
                          knowledgeResearchStore.setAgentModel(e.target.value as ResearchAgentModel)
                        }
                        className="w-full rounded-lg border border-white/[0.09] bg-[#0D0F14] px-2.5 py-1.5 text-xs text-white focus:outline-none"
                      >
                        <option value="deep-research-preview-04-2026">Standard JEPA Research</option>
                        <option value="deep-research-max-preview-04-2026">Max Deep Research</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="font-mono text-[10.5px] text-[#8C919F]">Tool Scope</span>
                      <select
                        value={research.toolScope}
                        onChange={(e) =>
                          knowledgeResearchStore.setToolScope(e.target.value as ResearchToolScope)
                        }
                        className="w-full rounded-lg border border-white/[0.09] bg-[#0D0F14] px-2.5 py-1.5 text-xs text-white focus:outline-none"
                      >
                        <option value="all">All Tools (Web + Code + Lean)</option>
                        <option value="web_only">Knowledge Retrieval Only</option>
                        <option value="code_only">QIR & Lean Execution Only</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="font-mono text-[10.5px] text-[#8C919F]">Report Format</span>
                      <select
                        value={research.templateId}
                        onChange={(e) => knowledgeResearchStore.setTemplateId(e.target.value)}
                        className="w-full rounded-lg border border-white/[0.09] bg-[#0D0F14] px-2.5 py-1.5 text-xs text-white focus:outline-none"
                      >
                        {KNOWLEDGE_REPORT_TEMPLATES.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="flex flex-col justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          knowledgeResearchStore.setCollaborativePlanning(
                            !research.collaborativePlanning,
                          )
                        }
                        className={`h-[34px] rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                          research.collaborativePlanning
                            ? 'border-line-strong bg-tint text-emphasis'
                            : 'border-white/[0.09] bg-[#0D0F14] text-[#9BA1B0] hover:text-white'
                        }`}
                      >
                        {research.collaborativePlanning
                          ? 'Review Plan Before Running'
                          : 'Autonomous Synthesis'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Live JEPA Pre-Flight Intelligence Brief (0 tokens, instant Q15 latent analysis) */}
                {researchJepaBrief && !isResearchRunning && (
                  <div className="wb-studio-reveal mt-3 rounded-xl border border-[#ff4d00]/26 bg-[#111319] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#ff7a3d]">
                          <Sparkles className="h-3.5 w-3.5 shrink-0" />
                          JEPA Pre-Flight · {researchJepaBrief.strategyLabel}
                        </span>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span className="font-mono text-[10.5px] text-[#C8CDD8]">
                          {researchJepaBrief.domainLabel}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 font-mono text-[10.5px] text-[#8E94A4] tabular-nums">
                        <span>
                          Align <strong className="text-white">{researchJepaBrief.latentAlignmentPct}%</strong>
                        </span>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span>
                          Coverage <strong className="text-white">{researchJepaBrief.coveragePct}%</strong>
                        </span>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span className="text-emerald-400">
                          −{researchJepaBrief.expectedOodGainQ15} OOD Q15
                        </span>
                      </div>
                    </div>

                    {researchJepaBrief.matchedPapers.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-mono text-[10px] text-[#7E8494]">Verified priors:</span>
                        {researchJepaBrief.matchedPapers.slice(0, 3).map((m) => (
                          <button
                            key={m.paper.id}
                            type="button"
                            onClick={() => {
                              onSelectPaperId(m.paper.id);
                              onChangeStage('article');
                            }}
                            className="inline-flex max-w-[230px] items-center gap-1 truncate rounded-md border border-white/[0.08] bg-[#161922] px-2 py-0.5 text-[11px] text-[#D6DAE4] transition-colors hover:border-[#ff4d00]/45 hover:text-white"
                            title={`${m.paper.title} (${m.reason})`}
                          >
                            <BookOpen className="h-3 w-3 shrink-0 text-emerald-400" />
                            <span className="truncate">{m.paper.theoremName}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
                      <span className="truncate text-[11px] text-[#8E94A4]">
                        {researchJepaBrief.keyConstraints[0]}
                      </span>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleRunDeepResearch(researchJepaBrief.enrichedPrompt)}
                          className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[#ff4d00] px-2.5 text-[11px] font-medium text-white whitespace-nowrap transition-colors hover:bg-[#ff621f]"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Run w/ JEPA Priors</span>
                        </button>
                        {researchJepaBrief.attachments.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenChatWithAttachment(
                                researchJepaBrief.attachments[0],
                                researchJepaBrief.query,
                              )
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#161922] px-2.5 text-[11px] font-medium text-[#D6DAE4] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                          >
                            <MessageSquare className="h-3 w-3 text-[#ff6e30]" />
                            <span>Chat w/ Citations</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const draft = matchJepaLeanDraftSuggestion({
                              papers,
                              knowledgeGraph,
                              envelope,
                            });
                            setStudioTitle(draft.title);
                            setStudioDomain(researchJepaBrief.primaryDomain);
                            setStudioLeanSource(draft.leanSource);
                            setStudioWitnessSource('');
                            setStudioResult(null);
                            onChangeStage('compiler');
                            onShowToast(`JEPA drafted Lean 4 theorem: ${draft.reason}`);
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#161922] px-2.5 text-[11px] font-medium text-[#D6DAE4] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                        >
                          <Wrench className="h-3 w-3" />
                          <span>Draft Lean Proof</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <LocalResearchFilesBar />

                {/* Preset Starters when Idle */}
                {!research.session && !isResearchRunning && (
                  <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {KNOWLEDGE_RESEARCH_PRESETS.map((preset) => (
                      <button
                        key={preset.title}
                        type="button"
                        onClick={() => void handleRunDeepResearch(preset.prompt)}
                        className="wb-studio-card rounded-lg border border-white/[0.08] bg-[#101218] p-3 text-left transition-colors hover:border-accent/50 hover:bg-[#181B24]"
                      >
                        <div className="text-[12.5px] font-medium text-white">{preset.title}</div>
                        <div className="mt-0.5 text-[11.5px] text-[#8C919F]">{preset.subtitle}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Error Banner */}
              {research.errorBanner && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
                  <span>{research.errorBanner}</span>
                  <button
                    type="button"
                    onClick={knowledgeResearchStore.clearError}
                    className="text-rose-200 hover:text-white"
                    aria-label="Dismiss error"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Live Progress Banner */}
              {isResearchRunning && (
                <div className="wb-studio-panel border-[#ff4d00]/35 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-emphasis">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>
                        {research.phase === 'polling_plan'
                          ? 'Drafting collaborative research plan…'
                          : 'Executing Lean 4 verification, BM25 retrieval & QIR synthesis…'}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-[#9BA1B0] tabular-nums">
                      {research.elapsedSec}s
                    </span>
                  </div>
                  {research.session && research.session.thoughts.length > 0 && (
                    <div className="mt-3 space-y-1.5 border-t border-white/[0.07] pt-3">
                      {research.session.thoughts.slice(-4).map((t) => (
                        <p key={t.id} className="text-xs leading-relaxed text-[#C8CDD8]">
                          {t.text}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Collaborative Plan Approval Card */}
              {research.phase === 'awaiting_plan_approval' && research.session && (
                <div className="wb-studio-panel border-[#ff4d00]/35 p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-white">Review Research Plan</h2>
                    <span className="font-mono text-[11px] text-amber-400">Awaiting Approval</span>
                  </div>
                  <MarkdownRenderer markdown={research.session.reportMarkdown} />
                  <div className="space-y-2 border-t border-white/[0.08] pt-3">
                    <textarea
                      rows={2}
                      value={research.planFeedback}
                      onChange={(e) => knowledgeResearchStore.setPlanFeedback(e.target.value)}
                      placeholder="Optional refinement instructions before executing…"
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0D0F14] p-2.5 text-xs text-white placeholder-[#767B8A] focus:border-accent/60 focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={!research.planFeedback.trim()}
                        onClick={() => void knowledgeResearchStore.continuePlan(false)}
                        className="h-9 rounded-lg border border-white/[0.1] bg-[#181B24] px-3 text-xs font-medium text-[#D4D6DF] hover:text-white disabled:opacity-40"
                      >
                        Refine Plan
                      </button>
                      <button
                        type="button"
                        onClick={() => void knowledgeResearchStore.continuePlan(true)}
                        className="wb-orange-cta h-9 rounded-lg px-4 text-xs font-semibold text-white"
                      >
                        Approve & Run Research
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Completed Research Report Stage */}
              {research.session &&
                research.session.reportMarkdown &&
                research.phase !== 'awaiting_plan_approval' && (
                  <div className="wb-studio-panel">
                    {/* Sticky Report Action Ribbon */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3 sm:px-5">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#8C919F] tabular-nums">
                        <span
                          className={
                            activeResearchPublishedPaper ? 'text-emerald-400' : 'text-amber-400'
                          }
                        >
                          {activeResearchPublishedPaper ? 'Published to Wiki' : 'Research Draft'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{research.session.citations.length} citations</span>
                        {research.session.codeSteps.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{research.session.codeSteps.length} verified code steps</span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={promotingToWiki}
                          onClick={() => void handleVerifyAndPublishReport()}
                          className="flex h-8 items-center gap-1.5 rounded-lg bg-control px-3 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-accent disabled:opacity-50"
                        >
                          {promotingToWiki ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : activeResearchPublishedPaper ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {promotingToWiki
                              ? 'Certifying…'
                              : activeResearchPublishedPaper
                              ? 'View Verified Article'
                              : 'Verify & Publish to Wiki'}
                          </span>
                        </button>

                        {activeGroundedAttachment && (
                          <button
                            type="button"
                            onClick={() => onOpenChatWithAttachment(activeGroundedAttachment)}
                            className="flex min-h-[38px] sm:h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#101218] px-2.5 text-xs font-medium text-[#D4D6DF] whitespace-nowrap hover:border-white/25 hover:text-white"
                          >
                            <MessageSquare className="h-3.5 w-3.5 text-emphasis" />
                            <span>Discuss in Chat</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            copyText('report_md', research.session?.reportMarkdown ?? '', 'report Markdown')
                          }
                          className="flex min-h-[38px] sm:h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#101218] px-2.5 text-xs text-[#C8CDD8] whitespace-nowrap hover:text-white"
                        >
                          {copiedKey === 'report_md' ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>Copy</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleDownloadResearchMd}
                          className="flex min-h-[38px] sm:h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#101218] px-2.5 text-xs text-[#C8CDD8] whitespace-nowrap hover:text-white"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Export</span>
                        </button>
                      </div>
                    </div>

                    {/* Report Body */}
                    <div className="px-4 py-5 sm:px-6">
                      <MarkdownRenderer
                        markdown={research.session.reportMarkdown}
                        onLoadQasmToComposer={onLoadQasmToComposer}
                      />

                      {/* Collapsible Code & Verification Steps */}
                      {research.session.codeSteps.length > 0 && (
                        <div className="mt-6 border-t border-white/[0.08] pt-4">
                          <button
                            type="button"
                            onClick={() => setShowResearchTrace((v) => !v)}
                            className="flex items-center gap-1.5 text-xs font-medium text-[#C8CDD8] hover:text-white"
                          >
                            {showResearchTrace ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                            <Terminal className="h-3.5 w-3.5 text-[#C4CCE0]" />
                            <span>
                              Executed Lean & QIR Verification Steps ({research.session.codeSteps.length})
                            </span>
                          </button>
                          {showResearchTrace && (
                            <div className="mt-3 space-y-2.5">
                              {research.session.codeSteps.map((cs) => (
                                <div
                                  key={cs.id}
                                  className="rounded-lg border border-white/[0.08] bg-[#0D0F14] p-3"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-[#8C919F]">
                                    <span>{cs.language || 'code'}</span>
                                    {cs.code && /\btheorem\s+/.test(cs.code) && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleOpenProofInLeanStudio({
                                            title: deriveReportTitle(
                                              research.session?.reportMarkdown ?? '',
                                              research.question,
                                            ),
                                            lean: cs.code || '',
                                            witness: '',
                                          })
                                        }
                                        className="font-sans text-[11px] font-medium text-emphasis hover:text-white"
                                      >
                                        Open in Lean Studio
                                      </button>
                                    )}
                                  </div>
                                  {cs.code && (
                                    <pre className="mt-2 overflow-x-auto font-mono text-[11.5px] leading-relaxed text-[#D9DCE6]">
                                      {cs.code}
                                    </pre>
                                  )}
                                  {cs.output && (
                                    <div className="mt-2 overflow-x-auto break-words border-t border-white/[0.07] pt-2 font-mono text-[11px] text-emerald-300">
                                      {cs.output}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline Research Follow-up Bar */}
                      <div className="mt-6 border-t border-white/[0.08] pt-4">
                        <div className="text-xs font-medium text-white">Ask a Research Follow-up</div>
                        {research.followups.length > 0 && (
                          <div className="mt-3 space-y-2.5">
                            {research.followups.map((turn) => (
                              <div
                                key={turn.id}
                                className={`min-w-0 overflow-hidden rounded-lg border px-3 py-2.5 text-xs ${
                                  turn.role === 'user'
                                    ? 'border-line-strong bg-tint text-white'
                                    : 'border-white/[0.08] bg-[#0F1218] text-[#E4E6EE]'
                                }`}
                              >
                                <MarkdownRenderer markdown={turn.content} compact />
                              </div>
                            ))}
                          </div>
                        )}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const q = inlineFollowupInput.trim();
                            if (!q) return;
                            setInlineFollowupInput('');
                            void handleSubmitResearchFollowup(q);
                          }}
                          className="mt-3 flex items-center gap-2"
                        >
                          <input
                            type="text"
                            value={inlineFollowupInput}
                            onChange={(e) => setInlineFollowupInput(e.target.value)}
                            placeholder="Drill deeper into benchmarks, counter-examples, or gate trade-offs…"
                            className="h-9 flex-1 rounded-lg border border-white/[0.1] bg-[#0D0F14] px-3 text-xs text-white placeholder-[#767B8A] focus:border-accent/60 focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={!inlineFollowupInput.trim() || research.followupBusy}
                            className="flex min-h-[38px] sm:h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#1F232E] px-3.5 text-xs font-medium text-white whitespace-nowrap hover:bg-[#2A2F3D] disabled:opacity-40"
                          >
                            {research.followupBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Send className="h-3.5 w-3.5" />
                            )}
                            <span>Ask</span>
                          </button>
                        </form>
                      </div>
                    </div>
                  </div>
                )}
            </div>
          )}

          {/* STAGE 2: VERIFIED WIKI ARTICLE READER */}
          {stage === 'article' && (
            <div className="mx-auto w-full max-w-5xl space-y-4">
              {activePaper ? (
                <>
                  {/* Bold Editorial Glassmorphic Article Hero Header */}
                  <QuantumHeroHeader
                    accent="emerald"
                    meta={
                      <>
                        <span
                          className="inline-flex items-center gap-1.5 font-mono text-emerald-400"
                          title={verificationLabel(activePaper.compilerMode).detail}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                          {verificationLabel(activePaper.compilerMode).short}
                        </span>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span className="font-mono text-[#D6DAE6]">{WIKI_DOMAIN_META[activePaper.domain].label}</span>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span className="font-mono">Gen {activePaper.jepaGeneration}</span>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span className="font-mono text-[#DCE2EE]">
                          OOD {activePaper.jepaOodBeforeQ15}→{activePaper.jepaOodAfterQ15} Q15
                        </span>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span className="font-mono">{activePaper.citationsCount} citations</span>
                        {sourceReportForActivePaper && (
                          <>
                            <span aria-hidden="true" className="text-white/20">·</span>
                            <button
                              type="button"
                              onClick={() => {
                                knowledgeResearchStore.loadSavedReport(sourceReportForActivePaper);
                                onChangeStage('research');
                              }}
                              className="font-sans text-[11px] font-medium text-[#ff8652] hover:text-white"
                            >
                              Source Report →
                            </button>
                          </>
                        )}
                      </>
                    }
                    title={activePaper.title}
                    subtitle={activePaper.abstract}
                    actions={
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenProofInLeanStudio({
                              title: activePaper.title,
                              lean: activePaper.leanSource,
                              witness: activePaper.witnessSource,
                              domain: activePaper.domain,
                            })
                          }
                          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.11] bg-[#0D0F16]/85 px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-[#ff4d00]/45 hover:text-white"
                          title="Open theorem and witness in Lean 4 Studio"
                        >
                          <Wrench className="h-3.5 w-3.5 text-[#ff6e30]" />
                          <span>Open Lean</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenChatWithAttachment(wikiPaperToAttachment(activePaper))}
                          className="wb-orange-cta inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white whitespace-nowrap"
                          title="Cite this verified paper in Studio Chat"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          <span>Cite in Chat</span>
                        </button>
                      </>
                    }
                    footer={
                      <div className="flex w-full flex-col gap-2">
                        {/* Primary Utility & Export Row */}
                        <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto">
                          <button
                            type="button"
                            onClick={() => {
                              knowledgeResearchStore.resetForNewResearch(
                                `Investigate extensions, hardware benchmarks, and adversarial bounds for: ${activePaper.title} (${activePaper.theoremName})`,
                              );
                              onChangeStage('research');
                            }}
                            className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0D14]/85 px-2.5 text-[11.5px] font-medium text-[#D4D6DF] whitespace-nowrap hover:border-[#ff4d00]/45 hover:text-white"
                            title="Launch Deep Research seeded with this theorem"
                          >
                            <Compass className="h-3.5 w-3.5 text-emphasis" />
                            <span>Research</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText('wiki_md', formatPaperMarkdown(activePaper), 'article Markdown')}
                            className="flex h-7 shrink-0 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#0B0D14]/85 px-2.5 text-[11.5px] text-[#C8CDD8] whitespace-nowrap hover:border-white/25 hover:text-white"
                            title="Copy formatted Markdown article"
                          >
                            {copiedKey === 'wiki_md' ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>MD</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText('wiki_bib', formatPaperBibTeX(activePaper), 'BibTeX citation')}
                            className="flex h-7 shrink-0 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#0B0D14]/85 px-2.5 text-[11.5px] text-[#C8CDD8] whitespace-nowrap hover:border-white/25 hover:text-white"
                            title="Copy BibTeX citation"
                          >
                            {copiedKey === 'wiki_bib' ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <FileText className="h-3.5 w-3.5" />
                            )}
                            <span>BibTeX</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadPaperLean(activePaper)}
                            className="flex h-7 shrink-0 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#0B0D14]/85 px-2.5 text-[11.5px] text-[#C8CDD8] whitespace-nowrap hover:border-white/25 hover:text-white"
                            title="Download Lean 4 theorem and witness source"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>.lean</span>
                          </button>

                          <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-white/[0.08]" />
                          <span className="shrink-0 font-mono text-[10.5px] text-[#7D8291] whitespace-nowrap">
                            Send to:
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSendPaperToCompiler(activePaper)}
                            className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0D14]/85 px-2.5 text-[11.5px] text-[#C8CDD8] whitespace-nowrap hover:border-accent/50 hover:text-white"
                            title="Load or synthesize OpenQASM 3.0 benchmark for the Quantum Compiler"
                          >
                            <Cpu className="h-3.5 w-3.5" />
                            <span>Compiler</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onTeachJepa(
                                WIKI_DOMAIN_META[activePaper.domain].fabricDomain,
                                activePaper.leanSource,
                              );
                              onNavigate('neural');
                              onShowToast('Distilled this proof into JEPA and opened the Neural Engine.');
                            }}
                            className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0D14]/85 px-2.5 text-[11.5px] text-[#C8CDD8] whitespace-nowrap hover:border-accent/50 hover:text-white"
                            title="Distill theorem bounds into live JEPA weights and open Neural Engine"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>Neural</span>
                          </button>
                          {activePaperWitnessEnvelope && onApplyEnvelope && (
                            <button
                              type="button"
                              onClick={() => handleApplyPaperEnvelope(activePaper)}
                              className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0D14]/85 px-2.5 text-[11.5px] text-[#C8CDD8] whitespace-nowrap hover:border-emerald-400/50 hover:text-white"
                              title={`Apply witness bounds (epsQ15=${activePaperWitnessEnvelope.epsQ15}, alpha=${activePaperWitnessEnvelope.clampAlphaQ15}) to live simulator`}
                            >
                              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                              <span>Envelope</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleHardenPaper(activePaper)}
                            className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0D14]/85 px-2.5 text-[11.5px] text-[#C8CDD8] whitespace-nowrap hover:border-accent/50 hover:text-white"
                            title="Queue Agent Army campaign to harden and extend this theorem"
                          >
                            <Swords className="h-3.5 w-3.5 text-emphasis" />
                            <span>Harden</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setChipHandoff({
                                name: activePaper.title.slice(0, 72),
                                architecture:
                                  activePaper.domain === 'q15_core'
                                    ? 'q15_systolic'
                                    : 'heavy_hex',
                                seq: Date.now(),
                              });
                              onChangeStage('chip');
                            }}
                            className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0D14]/85 px-2.5 text-[11.5px] text-[#C8CDD8] whitespace-nowrap hover:border-accent/50 hover:text-white"
                            title="Open Chip Design Lab seeded from this verified theorem"
                          >
                            <Cpu className="h-3.5 w-3.5" />
                            <span>Chip</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRnaDesignLabel(activePaper.title.slice(0, 80));
                              setRnaHandoff({
                                name: activePaper.title.slice(0, 80),
                                protein: '',
                                organism: 'human',
                                seq: Date.now(),
                              });
                              onChangeStage('rna');
                            }}
                            className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0D14]/85 px-2.5 text-[11.5px] text-[#C8CDD8] whitespace-nowrap hover:border-accent/50 hover:text-white"
                            title="Open RNA Lab seeded with this study"
                          >
                            <FlaskConical className="h-3.5 w-3.5" />
                            <span>RNA</span>
                          </button>
                        </div>
                      </div>
                    }
                  />

                  {/* Compact Glassmorphic Expandable Wiki Workflow Guide */}
                  <StudioExpandableGuide
                    storageKey="wb_guide_ks_wiki_v1"
                    title="Verified Wiki & Cross-Lab Routing"
                    subtitle="Inspect Lean 4 proofs, harden theorems & export to hardware"
                    icon={<BookOpen className="h-3.5 w-3.5" />}
                    steps={[
                      {
                        step: '01',
                        title: 'Audit Proof',
                        summary: 'Expand the Lean 4 theorem & non-vacuity witness or edit in Lean Studio.',
                        accentClass: 'text-[#ff6e30]',
                        onClick: () => setShowProofCode(true),
                      },
                      {
                        step: '02',
                        title: 'Stress-Test',
                        summary: 'Seed a follow-up Deep Research study directly from this theorem.',
                        accentClass: 'text-amber-300',
                        onClick: () => {
                          knowledgeResearchStore.resetForNewResearch(
                            `Investigate extensions, hardware benchmarks, and adversarial bounds for: ${activePaper.title} (${activePaper.theoremName})`,
                          );
                          onChangeStage('research');
                        },
                      },
                      {
                        step: '03',
                        title: 'Harden w/ Army',
                        summary: 'Queue a 0-token Agent Army campaign to eliminate gaps & contradictions.',
                        accentClass: 'text-emerald-400',
                        onClick: () => handleHardenPaper(activePaper),
                      },
                      {
                        step: '04',
                        title: 'Compile QASM',
                        summary: 'Synthesize an OpenQASM 3.0 benchmark and jump to the QPU Compiler.',
                        accentClass: 'text-[#C4CCE0]',
                        onClick: () => handleSendPaperToCompiler(activePaper),
                      },
                    ]}
                  />

                  {activePaperStale && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-4 py-3">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[#ECEEF4]">
                          Certified under an earlier envelope
                        </div>
                        <div className="text-[11.5px] text-[#9499A8]">
                          The workspace envelope changed since this proof was verified. Re-verification
                          recompiles it locally and costs nothing.
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={reverifying}
                        onClick={() => void handleReverifyStale()}
                        className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-control px-3 text-xs font-medium text-white hover:bg-accent disabled:opacity-50"
                      >
                        {reverifying ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        <span>Re-verify now</span>
                      </button>
                    </div>
                  )}

                  {/* Abstract, Takeaways, Methodology & Telemetry */}
                  <div className="wb-studio-panel space-y-5 p-5 sm:p-6">
                    <section>
                      <h2 className="text-sm font-semibold text-white">Abstract</h2>
                      <p className="mt-2 text-[14px] leading-relaxed text-[#D4D6DF]">
                        {activePaper.abstract}
                      </p>
                    </section>

                    <section className="border-t border-white/[0.07] pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold text-white">Key Certified Findings</h2>
                        <span className="font-mono text-[10.5px] text-[#8C919F]">
                          Each claim carries what backs it
                        </span>
                      </div>
                      <ul className="mt-2 space-y-2.5 text-[13.5px] leading-relaxed text-[#D4D6DF]">
                        {activeClaims.map((claim, idx) => {
                          const meta = CLAIM_CONFIDENCE_META[claim.confidence];
                          const labelTone =
                            meta.tone === 'positive'
                              ? 'text-emerald-400'
                              : meta.tone === 'warning'
                              ? 'text-amber-300'
                              : 'text-[#9BA1B0]';
                          return (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="mt-1 font-mono text-[11px] text-emphasis tabular-nums">
                                0{idx + 1}.
                              </span>
                              <span className="min-w-0 flex-1">
                                <span>{claim.text}</span>
                                <span className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
                                  <span title={claim.basis} className={`shrink-0 font-medium ${labelTone}`}>
                                    {meta.label}
                                  </span>
                                  <span aria-hidden="true" className="text-[#5F6575]">·</span>
                                  {claim.sourceUrl ? (
                                    <a
                                      href={claim.sourceUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="truncate font-sans text-[11px] text-[#8C919F] hover:text-white"
                                    >
                                      {claim.sourceTitle}
                                    </a>
                                  ) : (
                                    <span className="min-w-0 truncate font-sans text-[11px] text-[#7D8291]">
                                      {claim.basis}
                                    </span>
                                  )}
                                </span>
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </section>

                    <div className="grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-4 md:grid-cols-2">
                      <div>
                        <h3 className="text-xs font-semibold text-white">Formal Methodology</h3>
                        <p className="mt-1.5 text-[13px] leading-relaxed text-[#B6BCCB]">
                          {activePaper.methodology}
                        </p>
                      </div>
                      <div>
                        <h3 className="text-xs font-semibold text-white">Empirical Telemetry</h3>
                        <p className="mt-1.5 text-[13px] leading-relaxed text-[#B6BCCB]">
                          {activePaper.empiricalTelemetry}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Pure Lean 4 Core Proof, Witness & CEGIS Repair Log */}
                  <div className="wb-studio-panel p-5 sm:p-6">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowProofCode((v) => !v)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-semibold text-white"
                      >
                        {showProofCode ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-[#8C919F]" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-[#8C919F]" />
                        )}
                        <Code2 className="h-4 w-4 shrink-0 text-[#C4CCE0]" />
                        <span className="truncate">Pure Lean 4 Core Proof · {activePaper.theoremName}</span>
                      </button>
                      <div className="flex shrink-0 items-center gap-3 font-mono text-[11px]">
                        {activePaper.repairLog.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowRepairTrace((v) => !v)}
                            className="whitespace-nowrap py-1 text-[#9BA1B0] hover:text-white"
                          >
                            {showRepairTrace ? 'Hide Trace' : `Trace (${activePaper.repairLog.length})`}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            copyText(
                              'lean_src',
                              `${activePaper.leanSource}\n\n${activePaper.witnessSource}`,
                              'Lean 4 source',
                            )
                          }
                          className="whitespace-nowrap py-1 text-[#9BA1B0] hover:text-white"
                        >
                          {copiedKey === 'lean_src' ? 'Copied' : 'Copy Lean'}
                        </button>
                      </div>
                    </div>

                    {activePaperWitnessEnvelope && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 font-mono text-[11px] text-[#8C919F] tabular-nums">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>epsQ15={activePaperWitnessEnvelope.epsQ15}</span>
                          <span>maxSqErr={activePaperWitnessEnvelope.maxSqErrQ15}</span>
                          <span>clampAlpha={activePaperWitnessEnvelope.clampAlphaQ15}</span>
                          <span>resync={activePaperWitnessEnvelope.maxResyncTicks}t</span>
                        </div>
                        {onApplyEnvelope && (
                          <button
                            type="button"
                            onClick={() => handleApplyPaperEnvelope(activePaper)}
                            className="font-sans text-[11.5px] font-medium text-emerald-400 hover:text-emerald-300"
                          >
                            Apply to Live Simulator →
                          </button>
                        )}
                      </div>
                    )}

                    {showRepairTrace && activePaper.repairLog.length > 0 && (
                      <div className="mt-3 space-y-1.5 rounded-lg border border-white/[0.07] bg-[#0B0D12] p-3">
                        <div className="font-mono text-[10.5px] text-[#8C919F]">
                          CEGIS Verification &amp; Repair Trace ({activePaper.repairIterations} repair passes)
                        </div>
                        {activePaper.repairLog.map((entry, idx) => (
                          <div
                            key={`${entry.pass}_${idx}`}
                            className="border-t border-white/[0.05] pt-1.5 text-[11.5px] text-[#C8CDD8]"
                          >
                            <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                              <span className={entry.passed ? 'text-emerald-400' : 'text-amber-300'}>
                                Pass {entry.pass} · {entry.passed ? 'VERIFIED' : 'REPAIRED'}
                              </span>
                              <span className="truncate text-[#8C919F]">{entry.appliedFix}</span>
                            </div>
                            {entry.diagnostics.length > 0 && (
                              <div className="mt-1 font-mono text-[10.5px] text-amber-200/80">
                                {entry.diagnostics.join(' · ')}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {showProofCode && (
                      <div className="mt-3.5 space-y-3">
                        <pre className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0B0D12] p-3.5 font-mono text-[12px] leading-relaxed text-[#D8DCE8]">
                          {activePaper.leanSource}
                        </pre>
                        {activePaper.witnessSource && (
                          <div>
                            <div className="mb-1.5 font-mono text-[11px] text-emerald-400">
                              NonVacuityAudit Concrete Witness
                            </div>
                            <pre className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0B0D12] p-3.5 font-mono text-[12px] leading-relaxed text-[#B6DCC6]">
                              {activePaper.witnessSource}
                            </pre>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Interactive Verified Q&A Section */}
                  <div className="wb-studio-panel p-5 sm:p-6">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-white">
                        Verified Proof Q&A ({activePaper.qaPairs.length})
                      </h2>
                      <span className="font-mono text-[10.5px] text-[#8C919F]">
                        Deterministic · 0 tokens
                      </span>
                    </div>

                    <form onSubmit={handleAskArticleQuestion} className="mt-3 flex items-center gap-2">
                      <input
                        type="text"
                        value={articleQuestion}
                        onChange={(e) => setArticleQuestion(e.target.value)}
                        placeholder="Ask a question grounded directly in this theorem…"
                        className="h-9 flex-1 rounded-lg border border-white/[0.1] bg-[#0D0F14] px-3 text-xs text-white placeholder-[#767B8A] focus:border-accent/60 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!articleQuestion.trim()}
                        className="min-h-[38px] sm:h-9 shrink-0 rounded-lg bg-[#1F232E] px-3.5 text-xs font-medium text-white whitespace-nowrap hover:bg-[#2A2F3D] disabled:opacity-40"
                      >
                        Add Q&A
                      </button>
                    </form>

                    <div className="mt-3.5 divide-y divide-white/[0.06] border-t border-white/[0.07]">
                      {activePaper.qaPairs.map((qa, idx) => {
                        const open =
                          expandedQaIds[qa.id] === undefined ? idx === 0 : Boolean(expandedQaIds[qa.id]);
                        return (
                          <div key={qa.id} className="py-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedQaIds((prev) => ({
                                  ...prev,
                                  [qa.id]: !(prev[qa.id] === undefined ? idx === 0 : prev[qa.id]),
                                }))
                              }
                              className="flex w-full items-start justify-between gap-2 text-left text-[13px] font-medium text-[#ECEEF4] hover:text-white"
                            >
                              <span>{qa.question}</span>
                              {open ? (
                                <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-[#8C919F]" />
                              ) : (
                                <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[#8C919F]" />
                              )}
                            </button>
                            {open && (
                              <div className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-[#B6BCCB]">
                                <p>{qa.answer}</p>
                                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px]">
                                  <span className="text-[#C4CCE0]">Cited: {qa.citedTheorem}</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      copyText(
                                        `qa_${qa.id}`,
                                        `Q: ${qa.question}\nA: ${qa.answer}\n(Cited: ${qa.citedTheorem})`,
                                        'Q&A entry',
                                      )
                                    }
                                    className="text-[#8C919F] hover:text-white"
                                  >
                                    {copiedKey === `qa_${qa.id}` ? 'Copied' : 'Copy Q&A'}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Related Verified Proofs & Cross-References */}
                  {relatedPapers.length > 0 && (
                    <div className="wb-studio-panel p-5 sm:p-6">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold text-white">
                          Related Proofs &amp; Cross-References ({relatedPapers.length})
                        </h2>
                        <button
                          type="button"
                          onClick={() => setIndexMode('graph')}
                          className="font-mono text-[10.5px] text-emphasis hover:text-white"
                        >
                          Open Graph Rail →
                        </button>
                      </div>
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {relatedPapers.map(({ paper: rel, relation }) => (
                          <button
                            key={rel.id}
                            type="button"
                            onClick={() => {
                              onSelectPaperId(rel.id);
                              setShowProofCode(false);
                              setShowRepairTrace(false);
                            }}
                            className="flex items-start justify-between gap-2.5 rounded-lg border border-white/[0.07] bg-[#101218] p-3 text-left transition-colors hover:border-accent/45 hover:bg-[#171A23]"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="line-clamp-1 text-[12.5px] font-medium text-white">
                                {rel.title}
                              </div>
                              <div className="mt-1 truncate font-mono text-[10.5px] text-[#8C919F]">
                                {WIKI_DOMAIN_META[rel.domain].shortLabel} · {relation} · Gen {rel.jepaGeneration}
                              </div>
                            </div>
                            <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emphasis" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="wb-studio-panel p-10 text-center">
                  <p className="text-sm text-[#9BA1B0]">Select a verified paper from the library or publish one from Deep Research.</p>
                  <button
                    type="button"
                    onClick={() => onChangeStage('research')}
                    className="wb-orange-cta mt-3 h-9 rounded-lg px-4 text-xs font-semibold text-white"
                  >
                    Launch Deep Research
                  </button>
                </div>
              )}
            </div>
          )}

          {/* STAGE 3: LEAN 4 COMPILER & SELF-REPAIR STUDIO */}
          {stage === 'compiler' && (
            <div className="mx-auto w-full max-w-5xl space-y-4">
              {/* Bold Editorial Glassmorphic Hero Header */}
              <QuantumHeroHeader
                accent="copper"
                meta={
                  <>
                    <span className="inline-flex items-center gap-1.5 font-mono text-white">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#ff4d00]" aria-hidden="true" />
                      Tier-1 Pure Lean 4 Core
                    </span>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <span className="font-mono text-emerald-400">Zero-sorry gate</span>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <span className="font-mono text-[#D6DAE6]">JEPA Gen #{fabric.generation}</span>
                  </>
                }
                title="Lean 4 & CEGIS Auto-Repair Studio"
                subtitle="Draft formal theorems, auto-repair broken proofs with CEGIS, distill bounds into JEPA weights, and certify straight to the Verified Wiki."
                actions={
                  <>
                    <button
                      type="button"
                      disabled={studioRunning || !studioLeanSource.trim()}
                      onClick={() => void handleRunLeanStudio(false)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/[0.11] bg-[#0D0F16]/85 px-3 text-xs font-medium text-[#D6DAE6] whitespace-nowrap transition-colors hover:border-[#ff4d00]/45 hover:text-white disabled:opacity-45"
                    >
                      {studioRunning ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#ff6e30]" />
                      ) : (
                        <Play className="h-3.5 w-3.5 text-[#ff6e30]" />
                      )}
                      <span>Compile Only</span>
                    </button>
                    <button
                      type="button"
                      disabled={studioRunning || !studioLeanSource.trim()}
                      onClick={() => void handleRunLeanStudio(true)}
                      className="wb-orange-cta inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-45"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>Certify &amp; Publish</span>
                    </button>
                  </>
                }
                footer={
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const draft = matchJepaLeanDraftSuggestion({
                          papers,
                          knowledgeGraph,
                          envelope,
                        });
                        setStudioTitle(draft.title);
                        setStudioDomain(draft.domain);
                        setStudioLeanSource(draft.leanSource);
                        setStudioWitnessSource('');
                        setStudioResult(null);
                        onShowToast(`JEPA Gap Auto-Draft: ${draft.reason}`);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#ff4d00]/40 bg-[#ff4d00]/14 px-3 text-xs font-medium text-[#ff935e] whitespace-nowrap transition-colors hover:bg-[#ff4d00]/22 hover:text-white"
                      title="Synthesize a Lean 4 theorem targeting the highest-priority JEPA graph gap or contradiction"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>JEPA Gap Draft</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStudioTitle('Auto-Repaired Q15 Envelope Bound Certification');
                        setStudioLeanSource(BROKEN_REPAIRABLE_LEAN);
                        setStudioWitnessSource('');
                        setStudioResult(null);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-400/25 bg-amber-500/[0.08] px-3 text-xs font-medium text-amber-200 whitespace-nowrap transition-colors hover:border-amber-400/50 hover:bg-amber-500/15"
                    >
                      Repairable draft
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStudioTitle('Unsound Contradiction Quarantine Probe');
                        setStudioLeanSource(UNSOUND_QUARANTINE_LEAN);
                        setStudioWitnessSource('');
                        setStudioResult(null);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0D14]/85 px-3 text-xs font-medium text-[#D4D6DF] whitespace-nowrap transition-colors hover:border-white/25 hover:text-white"
                    >
                      Unsound probe
                    </button>
                  </div>
                }
              />

              {/* Compact Glassmorphic Expandable Workflow Guide */}
              <StudioExpandableGuide
                storageKey="wb_guide_ks_lean_v1"
                title="How to use Lean 4 Studio"
                subtitle="CEGIS auto-repair, non-vacuity witnesses & quarantine gate"
                icon={<Wrench className="h-3.5 w-3.5" />}
                steps={[
                  {
                    step: '01',
                    title: 'Seed Theorem',
                    summary: 'Write Lean 4 directly or auto-draft the highest-priority JEPA gap.',
                    accentClass: 'text-[#ff6e30]',
                    onClick: () => {
                      const draft = matchJepaLeanDraftSuggestion({ papers, knowledgeGraph, envelope });
                      setStudioTitle(draft.title);
                      setStudioDomain(draft.domain);
                      setStudioLeanSource(draft.leanSource);
                      setStudioWitnessSource('');
                      setStudioResult(null);
                      onShowToast(`JEPA Gap Auto-Draft: ${draft.reason}`);
                    },
                  },
                  {
                    step: '02',
                    title: 'CEGIS Repair',
                    summary: 'Broken tactics and missing witnesses are iteratively repaired.',
                    accentClass: 'text-amber-300',
                    onClick: () => {
                      setStudioTitle('Auto-Repaired Q15 Envelope Bound Certification');
                      setStudioLeanSource(BROKEN_REPAIRABLE_LEAN);
                      setStudioWitnessSource('');
                      setStudioResult(null);
                    },
                  },
                  {
                    step: '03',
                    title: 'Quarantine Probe',
                    summary: 'Unsound statements or sorry placeholders are strictly rejected.',
                    accentClass: 'text-emerald-400',
                    onClick: () => {
                      setStudioTitle('Unsound Contradiction Quarantine Probe');
                      setStudioLeanSource(UNSOUND_QUARANTINE_LEAN);
                      setStudioWitnessSource('');
                      setStudioResult(null);
                    },
                  },
                  {
                    step: '04',
                    title: 'Teach & Publish',
                    summary: 'Passing proofs distill into JEPA Q15 weights and enter Verified Wiki.',
                    accentClass: 'text-[#C4CCE0]',
                    onClick: () => onChangeStage('article'),
                  },
                ]}
              />

              <div className="wb-studio-panel p-5 space-y-4">

                {/* Full-Room Title & Domain Fields */}
                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-12">
                  <label className="block space-y-1.5 md:col-span-7">
                    <span className="font-mono text-[11px] text-[#9BA1B0]">Paper Title</span>
                    <input
                      type="text"
                      value={studioTitle}
                      onChange={(e) => setStudioTitle(e.target.value)}
                      className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#0D0F14] px-3 text-xs text-white focus:border-accent/60 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1.5 md:col-span-5">
                    <span className="font-mono text-[11px] text-[#9BA1B0]">Domain</span>
                    <select
                      value={studioDomain}
                      onChange={(e) => setStudioDomain(e.target.value as WikiDomainId)}
                      className="min-h-[38px] w-full rounded-lg border border-white/[0.1] bg-[#0D0F14] px-3 text-xs text-white focus:border-[#FF5516]/60 focus:outline-none"
                    >
                      {WIKI_DOMAINS.map((d) => (
                        <option key={d} value={d}>
                          {WIKI_DOMAIN_META[d].label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="font-mono text-[10.5px] text-[#8C919F]">
                    1 · Lean 4 theorem source
                  </span>
                  <textarea
                    rows={10}
                    value={studioLeanSource}
                    onChange={(e) => setStudioLeanSource(e.target.value)}
                    spellCheck={false}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D12] p-3 font-mono text-[12px] leading-relaxed text-[#E2E5F0] focus:border-accent/60 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-mono text-[10.5px] text-[#8C919F]">
                    2 · Concrete witness — optional, auto-synthesized when left empty
                  </span>
                  <textarea
                    rows={4}
                    value={studioWitnessSource}
                    onChange={(e) => setStudioWitnessSource(e.target.value)}
                    spellCheck={false}
                    placeholder="Leave blank to let CEGIS auto-repair synthesize a concrete witness…"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D12] p-3 font-mono text-[12px] leading-relaxed text-[#B6DCC6] placeholder-[#656B7A] focus:border-accent/60 focus:outline-none"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={studioRunning || !studioLeanSource.trim()}
                    onClick={() => void handleRunLeanStudio(false)}
                    className="flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#181B24] px-3.5 text-xs font-medium text-white hover:bg-[#232734] disabled:opacity-40"
                  >
                    {studioRunning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    <span>Compile & Repair Only</span>
                  </button>
                  <button
                    type="button"
                    disabled={studioRunning || !studioLeanSource.trim()}
                    onClick={() => void handleRunLeanStudio(true)}
                    className="flex h-9 items-center gap-1.5 rounded-lg bg-control px-4 text-xs font-medium text-white hover:bg-accent disabled:opacity-40"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Certify, Teach JEPA & Publish</span>
                  </button>
                </div>

                {studioResult && (
                  <div className="space-y-2 border-t border-white/[0.08] pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums">
                      <span
                        className={`break-all ${
                          studioResult.verified ? 'font-semibold text-emerald-400' : 'font-semibold text-rose-400'
                        }`}
                      >
                        {studioResult.verified
                          ? `${verificationLabel(studioResult.compilerMode).short} · ${studioResult.theoremName}`
                          : `Quarantined · ${studioResult.theoremName}`}
                      </span>
                      <span className="text-[#8C919F]">
                        {studioResult.compilerMode} · {studioResult.repairIterations} repair pass(es) ·{' '}
                        {studioResult.compileDurationMs}ms
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {studioResult.repairLog.map((pass) => (
                        <div
                          key={pass.pass}
                          className="rounded-lg border border-white/[0.07] bg-[#0D0F14] px-3 py-2 font-mono text-[11px]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="min-w-0 break-words text-white">Pass #{pass.pass}: {pass.appliedFix}</span>
                            <span className={`shrink-0 ${pass.passed ? 'text-emerald-400' : 'text-amber-400'}`}>
                              {pass.passed ? 'PASS' : 'REPAIRED'}
                            </span>
                          </div>
                          {pass.diagnostics.length > 0 && (
                            <div className="mt-1 break-words text-[#9BA1B0]">{pass.diagnostics.join(' · ')}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STAGE 4: AGI AGENT ARMY */}
          {stage === 'army' && (
            <div className="mx-auto max-w-6xl space-y-4">
              {/* Bold Editorial Glassmorphic Hero Header */}
              <QuantumHeroHeader
                accent="copper"
                meta={
                  <>
                    <span className="inline-flex items-center gap-1.5 font-mono text-white">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#ff4d00]" aria-hidden="true" />
                      {army.totalUnitsDeployed} Units Deployed
                    </span>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <span className="font-mono text-[#ff7a3d]">JEPA Gen #{fabric.generation}</span>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <span className="font-mono text-emerald-400">{army.freivaldsStreak} verified streak</span>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <span className="font-mono text-[#D6DAE6]">
                      {schedule.queued} queued ·{' '}
                      <span
                        className={
                          knowledgeGraph.contradictions.length + knowledgeGraph.gaps.length > 0
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                        }
                      >
                        {knowledgeGraph.contradictions.length + knowledgeGraph.gaps.length} issues
                      </span>
                    </span>
                  </>
                }
                title="Autonomous Agent Army"
                subtitle="Local 0-token Lean 4 proof drafting, JEPA weight distillation, and automated knowledge-graph hardening across every studio domain."
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setAutoEvolve((v) => !v);
                        setSecondsToNextWrite(CADENCE_SECONDS[army.cadence]);
                      }}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                        autoEvolve
                          ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/20'
                          : 'border-white/[0.11] bg-[#0D0F16]/85 text-[#D6DAE6] hover:border-[#ff4d00]/45 hover:text-white'
                      }`}
                    >
                      {autoEvolve ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 text-[#ff6e30]" />}
                      <span>{autoEvolve ? `Auto · ${secondsToNextWrite}s` : 'Auto Off'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={missionRunning}
                      onClick={() =>
                        void runMission({
                          mode: 'weakest',
                          domain: army.campaignFocus === 'auto_weakest' ? undefined : army.campaignFocus,
                        })
                      }
                      className="wb-orange-cta inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-45"
                    >
                      <Swords className="h-3.5 w-3.5" />
                      <span>{missionRunning ? 'Deploying…' : 'Deploy Campaign'}</span>
                    </button>
                  </>
                }
              />

              {/* Compact Glassmorphic Expandable Workflow Guide */}
              <StudioExpandableGuide
                storageKey="wb_guide_ks_army_v1"
                title="How Agent Army Works"
                subtitle="6-stage 0-token verification loop, constellation map & bounty queue"
                icon={<Swords className="h-3.5 w-3.5" />}
                steps={[
                  {
                    step: '01',
                    title: 'Select Target',
                    summary: 'Auto-pick the weakest Wiki domain, a JEPA contradiction, or custom topic.',
                    accentClass: 'text-[#ff6e30]',
                  },
                  {
                    step: '02',
                    title: 'Draft & Verify',
                    summary: 'Units draft Pure Lean 4 proofs and pass Tier-1 + Freivalds checks locally.',
                    accentClass: 'text-amber-300',
                    onClick: () =>
                      void runMission({
                        mode: 'weakest',
                        domain: army.campaignFocus === 'auto_weakest' ? undefined : army.campaignFocus,
                      }),
                  },
                  {
                    step: '03',
                    title: 'Pull Bounties',
                    summary: 'Import live Kernels of Truth & Mastery 100 targets into the standing queue.',
                    accentClass: 'text-emerald-400',
                    onClick: () => void pullBountyMissions(),
                  },
                  {
                    step: '04',
                    title: 'Distill to JEPA',
                    summary: 'Verified proofs update Q15 weights and publish straight into Verified Wiki.',
                    accentClass: 'text-[#C4CCE0]',
                    onClick: () => onChangeStage('article'),
                  },
                ]}
              />

              {/* Mission Control first, directly above the fold */}
              <AgentArmyMissionControl
                running={missionRunning}
                cancelling={runner.cancelling}
                steps={missionSteps}
                history={missionHistory}
                activeUnits={army.totalUnitsDeployed}
                generation={fabric.generation}
                verifiedStreak={army.freivaldsStreak}
                papers={papers}
                weakestDomain={selectWeakestWikiDomain(papers).domain}
                campaignFocus={army.campaignFocus}
                onChangeFocus={(focus: ArmyCampaignFocus) =>
                  applyArmyUpdate((prev) => ({ ...prev, campaignFocus: focus }))
                }
                autoEvolve={autoEvolve}
                secondsToNextWrite={secondsToNextWrite}
                onToggleAutoEvolve={() => {
                  setAutoEvolve((v) => !v);
                  setSecondsToNextWrite(CADENCE_SECONDS[army.cadence]);
                }}
                onRunMission={runMission}
                onQueueMission={(topic, domain) => {
                  queueMission(topic, domain, 'Queued from Mission Control', 'normal', 'manual');
                }}
                onCancelMission={() => {
                  agentArmyRunner.cancelRunning();
                  onShowToast('Campaign will stop after the current step.');
                }}
                onOpenPaper={(paperId) => {
                  onSelectPaperId(paperId);
                  onChangeStage('article');
                }}
                onOpenRnaLab={() => onChangeStage('rna')}
                onOpenChipLab={() => onChangeStage('chip')}
                onResearchTopic={(topic) => {
                  knowledgeResearchStore.resetForNewResearch(topic);
                  onChangeStage('research');
                }}
                rnaHandoffLabel={rnaDesignLabel}
                jepaRecommendation={armyJepaRecommendation}
                reports={savedReports.map((r) => ({
                  id: r.id,
                  title: r.title,
                  citations: r.citations?.length ?? 0,
                }))}
              />

              {/* 3D Knowledge Constellation + Standing Work List */}
              <div className="grid grid-cols-1 gap-4 2xl:grid-cols-12">
                <div className="2xl:col-span-7">
                  <KnowledgeMapPanel
                    graph={knowledgeGraph}
                    staleness={staleness}
                    digest={digest}
                    reverifying={reverifying}
                    onQueueMission={(topic, domain) => {
                      queueMission(topic, domain, 'Sent from the 3D knowledge map', 'high', 'manual');
                    }}
                    onOpenNode={(nodeId) => {
                      const [kind, id] = nodeId.split(':');
                      if (kind === 'paper') {
                        onSelectPaperId(id);
                        onChangeStage('article');
                      } else if (kind === 'report') {
                        const report = savedReports.find((r) => r.id === id);
                        if (report) {
                          knowledgeResearchStore.loadSavedReport(report);
                          onChangeStage('research');
                        }
                      } else if (kind === 'domain') {
                        const domainId = id as WikiDomainId;
                        setDomainFilter(domainId);
                        setLibraryFilter('wiki');
                        setIndexMode('library');
                        applyArmyUpdate((prev) => ({ ...prev, campaignFocus: domainId }));
                        onShowToast(`Library & Mission Control focused on ${WIKI_DOMAIN_META[domainId].label}.`);
                      }
                    }}
                    onReverifyStale={() => void handleReverifyStale()}
                  />
                </div>
                <div className="2xl:col-span-5">
                  <MissionQueuePanel
                    queue={queue}
                    schedule={schedule}
                    running={missionRunning}
                    onSetCadence={(cadence) => {
                      agentArmyRunner.setCadence(cadence);
                      onShowToast(
                        cadence === 'off'
                          ? 'Standing work list paused.'
                          : `Army will pick up queued work: ${MISSION_CADENCE_LABEL[cadence].toLowerCase()}.`,
                      );
                    }}
                    onToggleAutoRefill={() => agentArmyRunner.toggleAutoRefill()}
                    onRefillFromDigest={() => {
                      const added = agentArmyRunner.refillFromDigest(digest);
                      onShowToast(
                        added > 0
                          ? `Queued ${added} mission${added === 1 ? '' : 's'} from the digest.`
                          : 'Nothing new to queue \u2014 the digest is already covered.',
                      );
                    }}
                    onPullBounties={() => void pullBountyMissions()}
                    onRunNext={() => void runNextQueuedMission()}
                    onPromote={(id) => agentArmyRunner.promote(id)}
                    onRemove={(id) => agentArmyRunner.remove(id)}
                    onClearFinished={() => agentArmyRunner.clearFinished()}
                    onOpenPaper={(paperId) => {
                      onSelectPaperId(paperId);
                      onChangeStage('article');
                    }}
                  />
                </div>
              </div>

              <div className="wb-studio-panel px-4">
                <Disclosure
                  title="Full army roster, divisions & telemetry"
                  summary={`${army.divisions.filter((d) => d.active).length}/5 divisions active · ${army.totalUnitsDeployed} units`}
                  className="border-t-0"
                >
                  <WikiAgentArmyPanel
                    army={army}
                    papers={papers}
                    fabric={fabric}
                    jepaState={jepaState}
                    autoEvolve={autoEvolve}
                    isDrafting={isDrafting || missionRunning}
                    draftStage={draftStage || (missionRunning ? `Running: ${runner.runningLabel ?? 'campaign'}` : '')}
                    secondsToNextWrite={secondsToNextWrite}
                    onToggleAutoEvolve={() => {
                      setAutoEvolve((v) => !v);
                      setSecondsToNextWrite(CADENCE_SECONDS[army.cadence]);
                    }}
                    onDeployCampaign={async () => {
                      await runMission({
                        mode: 'weakest',
                        domain: army.campaignFocus === 'auto_weakest' ? undefined : army.campaignFocus,
                      });
                    }}
                    onToggleDivision={(id: ArmyDivisionId) =>
                      applyArmyUpdate((prev) => toggleAgentDivisionActive(prev, id))
                    }
                    onScaleBattalions={(targetUnits: number) =>
                      applyArmyUpdate((prev) => scaleAgentArmyBattalions(prev, targetUnits))
                    }
                    onChangeFocus={(focus: ArmyCampaignFocus) =>
                      applyArmyUpdate((prev) => ({ ...prev, campaignFocus: focus }))
                    }
                    onChangeCadence={(cadence: ArmyCadenceMode) => {
                      applyArmyUpdate((prev) => ({ ...prev, cadence }));
                      setSecondsToNextWrite(CADENCE_SECONDS[cadence]);
                    }}
                    onSelectPaperByTheorem={(theoremName: string) => {
                      const found = papers.find((p) => p.theoremName === theoremName);
                      if (found) {
                        onSelectPaperId(found.id);
                        onChangeStage('article');
                      }
                    }}
                    onNavigate={onNavigate}
                  />
                </Disclosure>
              </div>
            </div>
          )}

          {/* STAGE 5: QUANTUM & Q15 CHIP DESIGN LAB */}
          {stage === 'chip' && (
            <KnowledgeChipLabView
              envelope={envelope}
              fabric={fabric}
              jepaState={jepaState}
              papers={papers}
              certifying={chipCertifying}
              incomingHandoff={chipHandoff}
              onShowToast={onShowToast}
              onCompileQasm={handleCompileChipQasm}
              onResearchChip={handleResearchChip}
              onCertifyChip={handleCertifyChip}
              onDiscussChip={handleDiscussChip}
              onQueueArmyMission={(topic, domain) => {
                queueMission(topic, domain, 'Queued from Chip Design Lab', 'high', 'manual');
                onShowToast('Chip architecture verification mission queued for Agent Army.');
              }}
              onApplyRecommendedEnvelope={onApplyEnvelope}
              onOpenPaper={(paperId) => {
                onSelectPaperId(paperId);
                onChangeStage('article');
              }}
            />
          )}

          {/* STAGE 6: SYNTHETIC RNA LAB */}
          {stage === 'rna' && (
            <KnowledgeRnaLabView
              onShowToast={onShowToast}
              onResearchConstruct={handleResearchConstruct}
              onCertifyConstruct={handleCertifyConstruct}
              onDiscussConstruct={handleDiscussConstruct}
              certifying={rnaCertifying}
              incomingDesign={rnaHandoff}
            />
          )}
          </div>
        </div>

        {/* Desktop Collapsible Right Copilot & Inspector Dock */}
        {rightDockOpen && (
          <aside className="hidden xl:flex w-[296px] 2xl:w-[336px] shrink-0 flex-col border-l border-white/[0.08]">
            {renderRightDockPane(false)}
          </aside>
        )}

        {/* Mobile/Tablet Right Copilot & Inspector Bottom Sheet */}
        <MobileBottomSheet
          open={mobileDockOpen}
          onClose={() => setMobileDockOpen(false)}
          title="Copilot & Inspector"
          subtitle="Grounded Q&A, certificates & local Q15 commands"
          maxHeightClass="max-h-[86dvh]"
        >
          <div className="-mx-4 -my-3.5 h-[70dvh] flex flex-col">
            {renderRightDockPane(true)}
          </div>
        </MobileBottomSheet>
      </div>
    </div>
  );
};
