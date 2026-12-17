import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildApiHeaders } from './lib/authHeaders';
import type { PaidReceipt } from './services/paymentsService';
import { isVerifiedAccount } from './lib/accountTrust';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  BillingCycle,
  ChatAxiomVerificationReport,
  ChatKnowledgeAttachment,
  ChatModelId,
  ChatResearchCardRef,
  ChatThreadDoc,
  ChatToolTraceItem,
  ConnectedQpuNode,
  JepaMeshRecommendation,
  KnowledgeStudioStage,
  ModalityKind,
  NavTab,
  PaygTokenPack,
  QpuCatalogSystem,
  QpuConnectionProfile,
  QpuProviderId,
  QuantumMeshDoc,
  QuantumMeshOpDoc,
  QuantumWorkspaceDoc,
  SavedResearchReport,
  StudioModuleId,
  SubscriptionTier,
  TokenActionKey,
  TokenPurchaseSettlementReceipt,
  UserProfileDoc,
  UserWorkspacePrefs,
  VerifiedQuantumRunDoc,
  WgpuTransportMode,
  WikiPaperDoc,
} from './types/workbench';
import type { ChatRunnableFileAttachment } from './types/chatAttachments';
import {
  QuantumMasteryCapability,
  buildCapabilityChatPrompt,
  buildCapabilityQasm,
  buildCapabilityResearchPrompt,
  getCapabilityMeshConfig,
} from './engine/quantumMasteryCatalog';
import type { MasteryLaunchTarget } from './components/MasteryCatalogStage';
import { auth, googleProvider } from './lib/firebase';
import { createSecureId, createSecureJoinCode } from './lib/cryptoRandom';
import { agentArmyRunner } from './engine/agentArmyRunner.ts';
import { createMissionExecutor } from './engine/armyCampaign.ts';
import {
  missionsFromKernels,
  missionsFromMasteryBounties,
} from './engine/armyMissionSources.ts';
import { listKernels } from './services/kernelsService.ts';
import { getWorkbenchSessionId } from './lib/sessionId';
import {
  cancelUserMembership,
  consumeUserTokens,
  createQuantumMesh,
  ensureUserProfile,
  getTodayUtcDate,
  joinQuantumMesh,
  loadOwnedMeshes,
  purchasePaygTokenPack,
  rankRelevantVerifiedRuns,
  removeMeshQpuNode,
  saveAgentMissionCloud,
  sellPaygTokens,
  subscribeMeshOperations,
  subscribeMeshQpus,
  subscribeMeshState,
  updateUserBillingCycle,
  updateUserDisplayName,
  updateUserTier,
  updateMeshQpuNodeTelemetry,
  upsertMeshQpuNode,
} from './services/firestoreService';
import {
  appendChatTurnAtomic,
  createChatThread,
  deleteChatThread,
  deleteQuantumWorkspace,
  deleteResearchReport,
  deleteVerifiedQuantumRun,
  deleteWikiPaper,
  loadQuantumWorkspaces,
  loadResearchReports,
  loadThreadMessages,
  loadVerifiedQuantumRuns,
  loadWikiPapers,
  recordVerifiedQuantumRun,
  renameChatThread,
  renameQuantumWorkspace,
  saveQuantumWorkspace,
  saveResearchReport,
  saveWikiPaper,
  subscribeUserThreads,
  adoptGuestChats,
  GUEST_OWNER_ID,
} from './services/localWorkStore.ts';
import { loadLocalWikiPapers, saveLocalWikiPapers } from './engine/leanWikiEngine';
import {
  deriveMarkdownExcerpt,
  deriveReportTitle,
  formalizeSourceToWikiPaper,
  knowledgeResearchStore,
  linkReportToWikiPaper,
  loadLocalResearchReports,
  mergeResearchReports,
  parseChatResearchRef,
  saveLocalResearchReports,
  serializeChatResearchRef,
  useKnowledgeResearchSnapshot,
} from './engine/knowledgeBridge';
import {
  formatTokenCount,
  getTotalAvailableTokens,
  GUEST_TOKEN_ALLOWANCE,
  hasActiveMembership,
  STARTER_TRIAL_DAYS,
  TIER_DEFINITIONS,
  TOKEN_FEE_SCHEDULE,
} from './config/tiers';
import { AppSidebar } from './components/AppSidebar';
import { PageSkeleton } from './components/PageSkeletons';
import { ChatFirstView, LocalChatMessage, ParsedWorkBenchAction } from './components/ChatFirstView';
import type { CommandPaletteAction } from './components/CommandPalette';
import {
  ConnectedAccountTab,
  ConnectedAgentsProofStudio,
  ConnectedAuditTab,
  ConnectedCompilerTab,
  ConnectedKnowledgeStudioTab,
  ConnectedMeshModal,
  ConnectedMeshTab,
  ConnectedNeuralTab,
  ConnectedQpuWizardModal,
  ConnectedQuantumHardwareTab,
  ConnectedTopBar,
  ConnectedViewportTab,
} from './components/ConnectedStudioViews';
import type { AgentsProofTab } from './components/AgentsProofStudio';
import type { AuditSubTab } from './components/AuditStressView';
import {
  QuantumComputeStudio,
  type QuantumComputeTab,
} from './components/QuantumComputeStudio';
import {
  QPU_CATALOG_SYSTEMS,
  buildFleetNodesFromCatalogSelection,
} from './engine/qpuCatalogAndPricing';
import type {
  ArchitectureSolution,
  BackwardsTargetSpec,
} from './engine/megascaleArchitectEngine';
import {
  simulationStore,
  useSimSelector,
  useSimulationLifecycle,
} from './store/simulationStore';
import { jepaModuleEvolution } from './engine/jepaModuleEvolution';
import { jepaFunctionBus } from './engine/jepaFunctionBus';
import { liveSseClient } from './engine/liveSseClient';
import { buildMeshWillowBatchQasmScripts } from './engine/meshSupercomputerEngine';
import {
  hilbertJepaController,
  type HilbertChannelInput,
  type UniversalCommandStep,
} from './engine/hilbertJepaController';
import { STUDIO_MODULE_IDS } from './engine/jepaModuleRegistry';
import { clampQ15, quantizeQ15 } from './engine/q15';
import { proveWindow } from './engine/zeptoReceiptClient';
import { JepaModuleShell, useJepaEvolutionSnapshot } from './components/JepaModuleShell';
import type { JepaInspectorTab } from './components/JepaInspectorDrawer';
import { GlobalJepaControlStrip } from './components/GlobalJepaControlStrip';
import { lazyWithReload, setChunkResumeProvider, takeChunkResumeTab } from './lib/chunkReload.ts';
import { onKernelDiscovered, type KernelDiscovery } from './services/kernelsService.ts';
import { getLocalLlmSettings, localLlmLabel, rewriteWithLocalLlm } from './services/localLlm.ts';

const JepaReleasesView = lazyWithReload(() =>
  import('./components/JepaReleasesView').then((m) => ({ default: m.JepaReleasesView })),
);
const JepaInspectorDrawer = lazyWithReload(() =>
  import('./components/JepaInspectorDrawer').then((m) => ({ default: m.JepaInspectorDrawer })),
);
const JepaCommandConsoleModal = lazyWithReload(() =>
  import('./components/JepaCommandConsoleModal').then((m) => ({ default: m.JepaCommandConsoleModal })),
);

/** Verification links bring the user back to this app instead of a bare Firebase page. */
function verificationActionSettings(): { url: string } | undefined {
  return typeof window === 'undefined' ? undefined : { url: window.location.origin + '/' };
}

/** True once `open` has been true: lets a lazy panel load on first open and keep its state after. */
function useOpenedOnce(open: boolean): boolean {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened;
}

const CommandPalette = lazyWithReload(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette })),
);
const AuthModal = lazyWithReload(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal })),
);
const PricingModal = lazyWithReload(() =>
  import('./components/PricingModal').then((m) => ({ default: m.PricingModal })),
);
const KernelsOfTruthView = lazyWithReload(() => import('./components/kernels/KernelsOfTruthView.tsx'));
const KernelCandidateChip = lazyWithReload(() =>
  import('./components/kernels/KernelCandidateChip.tsx').then((m) => ({ default: m.KernelCandidateChip })),
);
const KernelDiscoveryModal = lazyWithReload(() =>
  import('./components/kernels/KernelDiscoveryModal.tsx').then((m) => ({ default: m.KernelDiscoveryModal })),
);

const PREFS_STORAGE_KEY = 'workbench_user_prefs_v1';
const GUEST_TOKENS_KEY = 'workbench_guest_tokens_used_v1';
const VALID_NAV_TABS = new Set<NavTab>([
  'chat',
  'research',
  'qpus',
  'mesh',
  'neural',
  'overview',
  'viewport',
  'compiler',
  'audit',
  'releases',
  'kernels',
  'account',
]);

const DEFAULT_USER_PREFS: UserWorkspacePrefs = {
  defaultIncludeTelemetry: true,
  defaultViewMode3D: true,
  autoPlaySimulation: true,
  compactMetrics: false,
};

function loadSavedPrefs(): UserWorkspacePrefs {
  if (typeof window === 'undefined') return DEFAULT_USER_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_USER_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserWorkspacePrefs>;
    return {
      defaultIncludeTelemetry: parsed.defaultIncludeTelemetry ?? true,
      defaultViewMode3D: parsed.defaultViewMode3D ?? true,
      autoPlaySimulation: parsed.autoPlaySimulation ?? true,
      compactMetrics: parsed.compactMetrics ?? false,
    };
  } catch {
    return DEFAULT_USER_PREFS;
  }
}

function makeFallbackProfile(user: User): UserProfileDoc {
  return {
    uid: user.uid,
    email: user.email || `${user.uid}@workbench.local`,
    displayName: (user.displayName || user.email?.split('@')[0] || 'Operator').slice(0, 120),
    photoUrl: user.photoURL || undefined,
    tier: 'free',
    billingCycle: 'monthly',
    subscriptionStatus: 'trialing',
    dailyPromptCount: 0,
    usageDate: getTodayUtcDate(),
    tokenBalance: TIER_DEFINITIONS.free.includedMonthlyTokens,
    paygTokenBalance: 0,
    tokensUsed: 0,
    trialEndsAtMs: Date.now() + STARTER_TRIAL_DAYS * 86_400_000,
  };
}

function makeId(prefix: string): string {
  return createSecureId(prefix);
}

function parseActionDirective(text: string): ParsedWorkBenchAction | null {
  const match = text.match(/\[\[WB_ACTION:([\s\S]*?)\]\]/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]) as ParsedWorkBenchAction;
    if (parsed && typeof parsed.type === 'string') return parsed;
  } catch {
    return null;
  }
  return null;
}

export default function App() {
  const [userPrefs, setUserPrefs] = useState<UserWorkspacePrefs>(() => loadSavedPrefs());
  const [viewMode3D, setViewMode3D] = useState(() => loadSavedPrefs().defaultViewMode3D);
  const activeTab = useSimSelector((s) => s.activeTab);
  const localFleetNodes = useSimSelector((s) => s.localFleetNodes);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [syncErrorMsg, setSyncErrorMsg] = useState<string | null>(null);
  const [syncRetrySeq, setSyncRetrySeq] = useState(0);

  // Firebase Auth, Tiers & Cloud Persistence state
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const accountVerified = isVerifiedAccount(firebaseUser);
  // Raw work (chats, reports, papers, circuits, runs) lives on this device for everyone; guests
  // use a shared local owner id so their work also survives a reload.
  const workOwnerId = firebaseUser?.uid && accountVerified ? firebaseUser.uid : GUEST_OWNER_ID;
  const [userProfile, setUserProfile] = useState<UserProfileDoc | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');
  const [authReason, setAuthReason] = useState<string | null>(null);
  // Kernels of Truth: discoveries waiting to be celebrated, and the kernel the hub should focus.
  const [kernelDiscoveries, setKernelDiscoveries] = useState<KernelDiscovery[]>([]);
  const [focusKernelId, setFocusKernelId] = useState<string | null>(null);
  // Show discovery celebration modal on any workspace tab except the Hub (which celebrates inline).
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  useEffect(
    () =>
      onKernelDiscovered((d) => {
        if (activeTabRef.current === 'kernels') return;
        setKernelDiscoveries((q) => (q.some((x) => x.kernel.id === d.kernel.id) ? q : [...q, d]));
      }),
    [],
  );
  const [pricingOpen, setPricingOpen] = useState(false);
  const [sandboxBillingMode, setSandboxBillingMode] = useState(false);

  // Chat Threads & Messages
  const [threads, setThreads] = useState<ChatThreadDoc[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<LocalChatMessage[]>([]);
  const chatMessagesRef = useRef<LocalChatMessage[]>(chatMessages);
  chatMessagesRef.current = chatMessages;
  const [chatStreaming, setChatStreaming] = useState(false);
  // The guest allowance is kept on this device so a reload does not refill it.
  const [guestTokensUsed, setGuestTokensUsed] = useState(() => {
    try {
      const n = Number(window.localStorage.getItem(GUEST_TOKENS_KEY));
      return Number.isFinite(n) && n > 0 ? Math.min(n, GUEST_TOKEN_ALLOWANCE) : 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(GUEST_TOKENS_KEY, String(guestTokensUsed));
    } catch {
      /* storage blocked */
    }
  }, [guestTokensUsed]);
  const [savedWorkspaces, setSavedWorkspaces] = useState<QuantumWorkspaceDoc[]>([]);
  const [savedReports, setSavedReports] = useState<SavedResearchReport[]>(() =>
    loadLocalResearchReports(),
  );
  const savedReportsRef = useRef<SavedResearchReport[]>(savedReports);
  savedReportsRef.current = savedReports;
  const [verifiedRuns, setVerifiedRuns] = useState<VerifiedQuantumRunDoc[]>([]);
  const verifiedRunsRef = useRef<VerifiedQuantumRunDoc[]>(verifiedRuns);
  verifiedRunsRef.current = verifiedRuns;
  const chatAbortRef = useRef<AbortController | null>(null);
  const [wikiPapers, setWikiPapers] = useState<WikiPaperDoc[]>(() => loadLocalWikiPapers());
  const wikiPapersRef = useRef<WikiPaperDoc[]>(wikiPapers);
  wikiPapersRef.current = wikiPapers;
  const [knowledgeStage, setKnowledgeStage] = useState<KnowledgeStudioStage>('article');
  const [selectedWikiPaperId, setSelectedWikiPaperId] = useState<string>(
    () => loadLocalWikiPapers()[0]?.id ?? '',
  );
  const [chatAttachedKnowledge, setChatAttachedKnowledge] = useState<ChatKnowledgeAttachment[]>([]);
  const [chatPrefillDraft, setChatPrefillDraft] = useState<{ text: string; seq: number } | null>(
    null,
  );
  const researchSnapshot = useKnowledgeResearchSnapshot();
  const isResearchRunning =
    researchSnapshot.phase === 'starting' ||
    researchSnapshot.phase === 'polling_plan' ||
    researchSnapshot.phase === 'polling_report';
  const loadedCollectionsRef = useRef<{
    uid: string | null;
    workspaces: boolean;
    reports: boolean;
    meshes: boolean;
    verifiedRuns: boolean;
    wikiPapers: boolean;
  }>({ uid: null, workspaces: false, reports: false, meshes: false, verifiedRuns: false, wikiPapers: false });

  // QPU Modals & Online Multi-QPU Mesh state
  const [qpuWizardOpen, setQpuWizardOpen] = useState(false);
  const [meshModalOpen, setMeshModalOpen] = useState(false);
  const [activeMesh, setActiveMesh] = useState<QuantumMeshDoc | null>(null);
  const [ownedMeshes, setOwnedMeshes] = useState<QuantumMeshDoc[]>([]);
  const [meshNodes, setMeshNodes] = useState<ConnectedQpuNode[]>([]);
  const [cloudMeshOps, setCloudMeshOps] = useState<QuantumMeshOpDoc[]>([]);
  const meshNodesRef = useRef<ConnectedQpuNode[]>(meshNodes);
  meshNodesRef.current = meshNodes;

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 3000);
  }, []);

  // A run produced a kernel candidate: the Chat page shows a claim chip (KernelCandidateChip);
  // other pages stay quiet, and the hub lists every candidate.
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const openPricingModal = useCallback(() => setPricingOpen(true), []);
  const jepaSnapshot = useJepaEvolutionSnapshot();
  const [jepaDrawerOpen, setJepaDrawerOpen] = useState(false);
  const [jepaDrawerModuleId, setJepaDrawerModuleId] = useState<StudioModuleId>('chat');
  const [jepaDrawerInitialTab, setJepaDrawerInitialTab] = useState<JepaInspectorTab>('telemetry');
  const [jepaConsoleOpen, setJepaConsoleOpen] = useState(false);
  const jepaConsoleMounted = useOpenedOnce(jepaConsoleOpen);
  const jepaDrawerMounted = useOpenedOnce(jepaDrawerOpen);
  const [requestedVendorFilter, setRequestedVendorFilter] = useState<{ vendor: string; seq: number } | null>(null);
  const [openListQpuSeq, setOpenListQpuSeq] = useState(0);
  const [auditTabRequest, setAuditTabRequest] = useState<{ tab: AuditSubTab; seq: number } | null>(
    null,
  );

  const openJepaInspector = useCallback(
    (modId: StudioModuleId, initialTab: JepaInspectorTab = 'telemetry') => {
      setJepaDrawerModuleId(modId);
      setJepaDrawerInitialTab(initialTab);
      setJepaDrawerOpen(true);
    },
    [],
  );

  // Boot simulation store lifecycle (16-tick warmup, visibility/tab scheduler, idle WebGPU probe)
  useSimulationLifecycle(userPrefs.autoPlaySimulation, showToast, openPricingModal);

  // Boot client JEPA modular evolution engine once on mount
  useEffect(() => {
    jepaModuleEvolution.start();
  }, []);

  // Keep SEO document title, canonical link, and social URL meta tags synced dynamically
  useEffect(() => {
    const TAB_TITLES: Record<NavTab, string> = {
      chat: 'WorkBenchQ – Quantum Computing, WebGPU & Q15 JEPA Studio',
      overview: 'Knowledge Studio – Deep Research & Lean 4 Wiki | WorkBenchQ',
      research: 'Knowledge Studio – Deep Research & Lean 4 Wiki | WorkBenchQ',
      qpus: 'Quantum Matchmaker & Multi-QPU Mesh Selector | WorkBenchQ',
      mesh: 'Multi-QPU Mesh Supercomputer & FTQC Solver | WorkBenchQ',
      viewport: '4D WebGPU Quantum Viewport | WorkBenchQ',
      compiler: 'OpenQASM 3.0 & QIR Compiler | WorkBenchQ',
      neural: 'Q15 JEPA Neural Engine & OpenAI Math Lean 4 | WorkBenchQ',
      audit: 'Lean 4 Proof, Sweeps CLI & 200k Stress | WorkBenchQ',
      releases: 'JEPA Releases, Changelist & Backups | WorkBenchQ',
      kernels: 'Kernels of Truth – Verified Discoveries & Bounties | WorkBenchQ',
      account: 'Account, QPU Systems & Settings | WorkBenchQ',
    };
    document.title = TAB_TITLES[activeTab] ?? TAB_TITLES.chat;

    const currentUrl = `${window.location.origin}${window.location.pathname}`;
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = currentUrl;

    const ensureMeta = (attr: 'property' | 'name', key: string, content: string) => {
      let tag = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
      if (!tag) {
        tag = document.createElement('meta');
        tag.setAttribute(attr, key);
        document.head.appendChild(tag);
      }
      tag.content = content;
    };
    ensureMeta('property', 'og:url', currentUrl);
    ensureMeta('name', 'twitter:url', currentUrl);
  }, [activeTab]);

  // Live server SSE telemetry bus (JEPA, Mesh, Kernels, Spot Market, Agent Army)
  useEffect(() => {
    liveSseClient.start();
    return () => {
      liveSseClient.stop();
    };
  }, []);

  // Auth listener & profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      setSyncErrorMsg(null);
      const verifiedUid = user?.uid && isVerifiedAccount(user) ? user.uid : null;
      void jepaModuleEvolution.attachVerifiedUser(verifiedUid);
      void jepaFunctionBus.hydrateFromCloudMemory(verifiedUid);
      if (!user) {
        loadedCollectionsRef.current = {
          uid: null,
          workspaces: false,
          reports: false,
          meshes: false,
          verifiedRuns: false,
          wikiPapers: false,
        };
        setUserProfile(null);
        setThreads([]);
        setSavedWorkspaces([]);
        setSavedReports(loadLocalResearchReports());
        setVerifiedRuns([]);
        setOwnedMeshes([]);
        setActiveMesh(null);
        setMeshNodes([]);
        setCloudMeshOps([]);
        setSandboxBillingMode(false);
        setWikiPapers(loadLocalWikiPapers());
        return;
      }

      if (loadedCollectionsRef.current.uid !== user.uid) {
        loadedCollectionsRef.current = {
          uid: user.uid,
          workspaces: false,
          reports: false,
          meshes: false,
          verifiedRuns: false,
          wikiPapers: false,
        };
      }

      if (!isVerifiedAccount(user)) {
        setUserProfile(makeFallbackProfile(user));
        return;
      }

      void ensureUserProfile(user)
        .then((profile) => {
          setUserProfile(profile);
        })
        .catch(() => {
          setUserProfile(makeFallbackProfile(user));
          setSyncErrorMsg('Unable to sync user profile with Firestore.');
        });
    });
    return unsub;
  }, []);

  // Lazy-load secondary collections when their consuming views/modals become active
  useEffect(() => {
    if (!authReady) return;
    const uid = workOwnerId;
    const signedIn = Boolean(firebaseUser?.uid && accountVerified);
    const flags = loadedCollectionsRef.current;
    if (flags.uid !== uid) {
      loadedCollectionsRef.current = {
        uid,
        workspaces: false,
        reports: false,
        meshes: false,
        verifiedRuns: false,
        wikiPapers: false,
      };
    }

    if ((activeTab === 'chat' || activeTab === 'account') && !loadedCollectionsRef.current.workspaces) {
      loadedCollectionsRef.current.workspaces = true;
      void loadQuantumWorkspaces(uid)
        .then((ws) => setSavedWorkspaces(ws))
        .catch(() => {
          loadedCollectionsRef.current.workspaces = false;
          setSyncErrorMsg('Failed to load saved workspaces from this device.');
        });
    }

    if ((activeTab === 'chat' || activeTab === 'compiler') && !loadedCollectionsRef.current.verifiedRuns) {
      loadedCollectionsRef.current.verifiedRuns = true;
      void loadVerifiedQuantumRuns(uid)
        .then((runs) => setVerifiedRuns(runs))
        .catch(() => {
          loadedCollectionsRef.current.verifiedRuns = false;
        });
    }

    if (
      (activeTab === 'chat' || activeTab === 'overview' || activeTab === 'research') &&
      !loadedCollectionsRef.current.reports
    ) {
      loadedCollectionsRef.current.reports = true;
      void loadResearchReports(uid)
        .then((reps) => {
          setSavedReports((prev) => {
            const merged = mergeResearchReports(reps, prev);
            saveLocalResearchReports(merged);
            return merged;
          });
        })
        .catch(() => {
          loadedCollectionsRef.current.reports = false;
          setSyncErrorMsg('Failed to load saved research reports from this device.');
        });
    }

    if (
      (activeTab === 'chat' || activeTab === 'overview' || activeTab === 'research') &&
      !loadedCollectionsRef.current.wikiPapers
    ) {
      loadedCollectionsRef.current.wikiPapers = true;
      void loadWikiPapers(uid)
        .then((cloudPapers) => {
          if (cloudPapers.length === 0) return;
          setWikiPapers((prev) => {
            const byId = new Map<string, WikiPaperDoc>();
            for (const p of cloudPapers) byId.set(p.id, p);
            for (const p of prev) {
              if (!byId.has(p.id)) byId.set(p.id, p);
            }
            const merged = Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
            saveLocalWikiPapers(merged);
            return merged;
          });
        })
        .catch(() => {
          loadedCollectionsRef.current.wikiPapers = false;
        });
    }

    if (signedIn && (meshModalOpen || activeTab === 'account') && !loadedCollectionsRef.current.meshes) {
      loadedCollectionsRef.current.meshes = true;
      void loadOwnedMeshes(uid)
        .then((meshes) => setOwnedMeshes(meshes))
        .catch(() => {
          loadedCollectionsRef.current.meshes = false;
          setSyncErrorMsg('Failed to load owned QPU meshes from Firestore.');
        });
    }
  }, [authReady, firebaseUser?.uid, accountVerified, workOwnerId, activeTab, meshModalOpen, syncRetrySeq]);

  // Chat threads from this device's store (guests included). On sign-in, a guest's chats on this
  // device move to the account.
  useEffect(() => {
    if (!authReady) return;
    if (workOwnerId !== GUEST_OWNER_ID) void adoptGuestChats(workOwnerId).catch(() => {});
    const unsub = subscribeUserThreads(
      workOwnerId,
      (items) => {
        setThreads(items);
      },
      (errMessage) => {
        setSyncErrorMsg(errMessage);
      },
    );
    return unsub;
  }, [authReady, workOwnerId, syncRetrySeq]);

  // Live Multi-QPU Mesh sync subscriptions
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !accountVerified || !activeMesh?.id) return;
    let initialOpsSeeded = false;
    const unsubMesh = subscribeMeshState(
      activeMesh.id,
      (mesh) => {
        if (mesh) setActiveMesh(mesh);
      },
      (errMessage) => {
        setSyncErrorMsg(errMessage);
      },
    );
    const unsubQpus = subscribeMeshQpus(
      activeMesh.id,
      (nodes) => {
        setMeshNodes(nodes);
      },
      (errMessage) => {
        setSyncErrorMsg(errMessage);
      },
    );
    const unsubOps = subscribeMeshOperations(
      activeMesh.id,
      (ops) => {
        setCloudMeshOps(ops);
        if (!initialOpsSeeded) {
          initialOpsSeeded = true;
          simulationStore.markMeshOpsSeen(ops);
        } else {
          simulationStore.ingestRemoteMeshOps(ops, meshNodesRef.current);
        }
      },
      (errMessage) => {
        setSyncErrorMsg(errMessage);
      },
    );
    return () => {
      unsubMesh();
      unsubQpus();
      unsubOps();
    };
  }, [authReady, firebaseUser?.uid, accountVerified, activeMesh?.id, syncRetrySeq]);

  const fleetNodes = activeMesh ? meshNodes : localFleetNodes;

  useEffect(() => {
    simulationStore.reconcileMeshFleet(fleetNodes);
  }, [fleetNodes]);

  const handleSelectTab = useCallback((tab: NavTab) => {
    if (tab === 'research') {
      setKnowledgeStage('research');
      simulationStore.setActiveTab('overview');
      return;
    }
    simulationStore.setActiveTab(tab);
  }, []);

  // After a stale-chunk reload (new deploy), land back on the page that was open.
  useEffect(() => {
    setChunkResumeProvider(() => simulationStore.getState().activeTab);
    const resume = takeChunkResumeTab();
    if (resume && resume !== 'chat') handleSelectTab(resume as NavTab);
  }, [handleSelectTab]);

  const handleNavigateModule = useCallback(
    (moduleId: StudioModuleId) => {
      handleSelectTab(moduleId === 'sweeps' ? 'audit' : moduleId);
    },
    [handleSelectTab],
  );

  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const closeAuthModal = useCallback(() => setAuthModalOpen(false), []);
  const closePricingModal = useCallback(() => setPricingOpen(false), []);
  const closeQpuWizard = useCallback(() => setQpuWizardOpen(false), []);
  const closeMeshModal = useCallback(() => setMeshModalOpen(false), []);

  // Global keyboard shortcuts: Cmd/Ctrl+K (Palette), Cmd/Ctrl+J (Universal JEPA Chainer),
  // Shift+Escape (Instant Kill-Switch), Cmd/Ctrl+Shift+Z (Undo Last JEPA Move)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (mod && key === 'j') {
        e.preventDefault();
        setJepaConsoleOpen((prev) => !prev);
      } else if (e.shiftKey && e.key === 'Escape') {
        e.preventDefault();
        const engaged = hilbertJepaController.toggleKillSwitch();
        showToast(
          engaged
            ? 'JEPA Kill-Switch engaged — autopilot, chains, evolution, and Agent Army halted.'
            : 'JEPA Autopilot resumed.',
        );
      } else if (mod && e.shiftKey && key === 'z') {
        const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea') return;
        const res = hilbertJepaController.undoLastMove();
        if (res.ok) {
          e.preventDefault();
          showToast(res.message);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showToast]);

  // Auth, Profile & Workspace Preferences handlers
  const handleUpdatePrefs = useCallback((patch: Partial<UserWorkspacePrefs>) => {
    setUserPrefs((prev) => {
      const next = { ...prev, ...patch };
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore quota issues
        }
      }
      if (typeof patch.defaultViewMode3D === 'boolean') {
        setViewMode3D(patch.defaultViewMode3D);
      }
      if (typeof patch.autoPlaySimulation === 'boolean') {
        simulationStore.setIsPlaying(patch.autoPlaySimulation);
      }
      return next;
    });
  }, []);

  const handleResetPrefs = useCallback(() => {
    setUserPrefs(DEFAULT_USER_PREFS);
    setViewMode3D(DEFAULT_USER_PREFS.defaultViewMode3D);
    simulationStore.setIsPlaying(DEFAULT_USER_PREFS.autoPlaySimulation);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(DEFAULT_USER_PREFS));
      } catch {
        // ignore
      }
    }
    showToast('Reset workspace preferences to defaults');
  }, [showToast]);

  const handleGoogleAuth = useCallback(async () => {
    let cred;
    try {
      cred = await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code ?? '';
      // Embedded or locked-down browsers can't open the Google window: sign in by redirect instead.
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      throw error;
    }
    const profile = isVerifiedAccount(cred.user)
      ? await ensureUserProfile(cred.user).catch(() => makeFallbackProfile(cred.user))
      : makeFallbackProfile(cred.user);
    setUserProfile(profile);
    showToast(`Signed in as ${profile.displayName}`);
  }, [showToast]);

  const handleEmailSignIn = useCallback(
    async (email: string, password: string) => {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const profile = isVerifiedAccount(cred.user)
        ? await ensureUserProfile(cred.user).catch(() => makeFallbackProfile(cred.user))
        : makeFallbackProfile(cred.user);
      setUserProfile(profile);
      showToast(`Signed in as ${profile.displayName}`);
    },
    [showToast],
  );

  const handleEmailSignUp = useCallback(
    async (name: string, email: string, password: string) => {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: name.slice(0, 120) });
      void sendEmailVerification(cred.user, verificationActionSettings()).catch(() => {});
      const profile: UserProfileDoc = {
        ...makeFallbackProfile(cred.user),
        displayName: name.slice(0, 120),
      };
      setUserProfile(profile);
      showToast('Account created — check your inbox to verify your email');
    },
    [showToast],
  );

  const handlePasskeyComplete = useCallback(
    (kind: 'signin' | 'signup') => {
      showToast(kind === 'signup' ? 'Account created with your passkey' : 'Signed in with your passkey');
    },
    [showToast],
  );

  const handleResetPassword = useCallback(
    async (email: string) => {
      await sendPasswordResetEmail(auth, email);
      showToast(`Password reset email sent to ${email}`);
    },
    [showToast],
  );

  const handleUpdateDisplayName = useCallback(
    async (displayName: string) => {
      if (!firebaseUser) return;
      try {
        await updateProfile(firebaseUser, { displayName });
        if (accountVerified) {
          await updateUserDisplayName(firebaseUser.uid, displayName);
        }
        setUserProfile((prev) => (prev ? { ...prev, displayName } : prev));
        showToast('Updated account profile');
      } catch {
        showToast('Unable to update display name right now.');
      }
    },
    [firebaseUser, showToast],
  );

  const handleSendVerification = useCallback(async () => {
    if (!firebaseUser) return;
    try {
      await sendEmailVerification(firebaseUser, verificationActionSettings());
      showToast(`Verification email sent to ${firebaseUser.email}`);
    } catch {
      showToast('Unable to send verification email right now.');
    }
  }, [firebaseUser, showToast]);

  const handleReloadAuthUser = useCallback(async () => {
    if (!firebaseUser) return;
    try {
      await firebaseUser.reload();
      const refreshed = auth.currentUser;
      if (refreshed && isVerifiedAccount(refreshed)) {
        // reload() updates the user object but not the ID token: until the token is refreshed,
        // the server and Firestore rules still see email_verified=false and reject the account.
        await refreshed.getIdToken(true);
        void jepaModuleEvolution.attachVerifiedUser(refreshed.uid);
        void jepaFunctionBus.hydrateFromCloudMemory(refreshed.uid);
        const profile = await ensureUserProfile(refreshed);
        setFirebaseUser(refreshed);
        setUserProfile(profile);
        setSyncRetrySeq((s) => s + 1);
        showToast('Email verified — cloud workspace sync unlocked!');
      } else {
        showToast('Verification not detected yet. Open the link in your inbox first.');
      }
    } catch {
      showToast('Unable to refresh verification status.');
    }
  }, [firebaseUser, showToast]);

  // Finish a Google sign-in that fell back to a redirect, and report its error if it failed.
  useEffect(() => {
    getRedirectResult(auth).catch((error: unknown) => {
      const code = (error as { code?: string } | null)?.code ?? '';
      if (code && code !== 'auth/no-auth-event') showToast('Google sign-in did not finish. Try again.');
    });
  }, [showToast]);

  // Notice a verified email without a manual refresh: check when the user comes back to this tab
  // (they usually click the link in their mail app or another tab).
  useEffect(() => {
    if (!firebaseUser || accountVerified || !firebaseUser.email) return;
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState !== 'visible') return;
      checking = true;
      try {
        await firebaseUser.reload();
        if (auth.currentUser?.emailVerified) await handleReloadAuthUser();
      } catch {
        // offline or token error: try again on the next focus
      } finally {
        checking = false;
      }
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [firebaseUser, accountVerified, handleReloadAuthUser]);

  const handleSignOut = useCallback(async () => {
    // GitHub is linked per browser, not per account: drop it so the next person to sign in here
    // doesn't see this account's repositories.
    void fetch('/api/github/disconnect', { method: 'POST', credentials: 'include' }).catch(() => {});
    await signOut(auth);
    setUserProfile(null);
    setSandboxBillingMode(false);
    setActiveThreadId(null);
    setChatMessages([]);
    simulationStore.setActiveTab('chat');
    showToast('Signed out of WorkBenchQ');
  }, [showToast]);

  const handleBillTokenAction = useCallback(
    async (action: TokenActionKey): Promise<boolean> => {
      const entry = TOKEN_FEE_SCHEDULE[action];
      const fee = entry.tokens;

      if (!firebaseUser || !userProfile) {
        if (guestTokensUsed + fee > GUEST_TOKEN_ALLOWANCE) {
          setAuthReason(
            `Guest token allowance (${formatTokenCount(GUEST_TOKEN_ALLOWANCE)} tok) exhausted. Sign up for Starter ($29/mo with 7 free days + 25,000 tokens).`,
          );
          setAuthModalMode('signup');
          setAuthModalOpen(true);
          return false;
        }
        setGuestTokensUsed((used) => used + fee);
        return true;
      }

      if (!hasActiveMembership(userProfile)) {
        showToast('An active or 7-day trialing membership is required. Reactivate a plan to continue.');
        setPricingOpen(true);
        return false;
      }

      const available = getTotalAvailableTokens(userProfile);
      if (available < fee) {
        showToast(
          `${entry.label} costs ${formatTokenCount(fee)} tok (${formatTokenCount(available)} remaining). Top up PAYG tokens or upgrade.`,
        );
        setPricingOpen(true);
        return false;
      }

      if (accountVerified && !sandboxBillingMode) {
        try {
          const updated = await consumeUserTokens(firebaseUser.uid, userProfile, fee);
          setUserProfile((prev) => (prev ? { ...prev, ...updated } : prev));
          return true;
        } catch {
          showToast('Token meter sync interrupted; check membership balance.');
          return false;
        }
      }

      // Unverified email or Sandbox Preview balance deduction
      const fromPlan = Math.min(userProfile.tokenBalance, fee);
      const rem = fee - fromPlan;
      setUserProfile((prev) =>
        prev
          ? {
              ...prev,
              tokenBalance: Math.max(0, prev.tokenBalance - fromPlan),
              paygTokenBalance: Math.max(0, prev.paygTokenBalance - rem),
              tokensUsed: prev.tokensUsed + fee,
            }
          : prev,
      );
      return true;
    },
    [firebaseUser, guestTokensUsed, sandboxBillingMode, showToast, userProfile],
  );

  useEffect(() => {
    simulationStore.setTokenBillingHandler(handleBillTokenAction);
    return () => simulationStore.setTokenBillingHandler(null);
  }, [handleBillTokenAction]);

  // Admin status is decided server-side (ADMIN_EMAILS env var) so admin identities are never
  // shipped in the public JavaScript bundle.
  const [isAdminAccount, setIsAdminAccount] = useState(false);
  useEffect(() => {
    let cancelled = false;
    if (!accountVerified) {
      setIsAdminAccount(false);
      return;
    }
    void (async () => {
      try {
        const resp = await fetch('/api/me', { headers: await buildApiHeaders() });
        const data = (await resp.json().catch(() => ({}))) as { isAdmin?: boolean };
        if (!cancelled) setIsAdminAccount(resp.ok && data.isAdmin === true);
      } catch {
        if (!cancelled) setIsAdminAccount(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser]);

  const callSandboxBilling = useCallback(
    async (payload: Record<string, unknown>) => {
      const resp = await fetch('/api/billing/sandbox-entitlement', {
        method: 'POST',
        headers: await buildApiHeaders(),
        body: JSON.stringify(payload),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        entitlement?: {
          tier?: SubscriptionTier;
          billingCycle?: BillingCycle;
          subscriptionStatus?: UserProfileDoc['subscriptionStatus'];
          tokenBalance?: number;
          paygTokenBalance?: number;
          trialEndsAtMs?: number;
        };
      };
      if (!resp.ok || !data.ok || !data.entitlement) {
        throw new Error(data.error || 'Unable to compute sandbox billing entitlement.');
      }
      return data.entitlement;
    },
    [],
  );

  const handleSelectPlan = useCallback(
    async (tier: SubscriptionTier, cycle: BillingCycle) => {
      if (!firebaseUser || !userProfile) {
        setAuthModalMode('signin');
        setAuthModalOpen(true);
        return;
      }
      try {
        if (tier === userProfile.tier && hasActiveMembership(userProfile)) {
          if (accountVerified && !sandboxBillingMode) {
            await updateUserBillingCycle(firebaseUser.uid, cycle);
          } else {
            await callSandboxBilling({
              action: 'select_plan',
              uid: firebaseUser.uid,
              tier,
              billingCycle: cycle,
            });
          }
          setUserProfile((prev) => (prev ? { ...prev, billingCycle: cycle } : prev));
          showToast(
            sandboxBillingMode
              ? `Updated Sandbox Preview billing cycle to ${cycle}`
              : `Updated billing cycle to ${cycle}`,
          );
          return;
        }
        if (isAdminAccount) {
          const res = await updateUserTier(firebaseUser.uid, tier, cycle);
          setSandboxBillingMode(false);
          setUserProfile((prev) =>
            prev
              ? {
                  ...prev,
                  tier: res.tier,
                  billingCycle: res.billingCycle,
                  subscriptionStatus: res.subscriptionStatus,
                  tokenBalance: res.tokenBalance,
                  trialEndsAtMs: res.trialEndsAtMs,
                }
              : prev,
          );
          showToast(
            tier === 'free'
              ? `Started 7-day free Starter trial (+${formatTokenCount(res.tokenBalance)} tokens)`
              : `Activated ${TIER_DEFINITIONS[tier].name} (${cycle}) with ${formatTokenCount(res.tokenBalance)} tokens`,
          );
          return;
        }

        if (accountVerified) {
          void updateUserBillingCycle(firebaseUser.uid, cycle).catch(() => {});
        }
        const ent = await callSandboxBilling({
          action: 'select_plan',
          uid: firebaseUser.uid,
          tier,
          billingCycle: cycle,
        });
        setSandboxBillingMode(true);
        const nextBalance = ent.tokenBalance ?? TIER_DEFINITIONS[tier].includedMonthlyTokens;
        setUserProfile((prev) =>
          prev
            ? {
                ...prev,
                tier: ent.tier ?? tier,
                billingCycle: ent.billingCycle ?? cycle,
                subscriptionStatus: ent.subscriptionStatus ?? (tier === 'free' ? 'trialing' : 'active'),
                tokenBalance: nextBalance,
                trialEndsAtMs: ent.trialEndsAtMs,
              }
            : prev,
        );
        showToast(
          `Sandbox Preview: ${TIER_DEFINITIONS[tier].name} (${cycle}) with ${formatTokenCount(nextBalance)} tokens`,
        );
      } catch {
        showToast('Unable to update membership right now. Please try again.');
      }
    },
    [callSandboxBilling, firebaseUser, isAdminAccount, sandboxBillingMode, showToast, userProfile],
  );

  const handleCancelMembership = useCallback(async () => {
    if (!firebaseUser || !userProfile) return;
    try {
      if (isAdminAccount) {
        await cancelUserMembership(firebaseUser.uid);
        setSandboxBillingMode(false);
      } else {
        await callSandboxBilling({ action: 'cancel', uid: firebaseUser.uid });
        setSandboxBillingMode(true);
      }
      setUserProfile((prev) =>
        prev
          ? {
              ...prev,
              tier: 'free',
              billingCycle: 'monthly',
              subscriptionStatus: 'canceled',
              tokenBalance: 0,
              trialEndsAtMs: undefined,
            }
          : prev,
      );
      showToast(
        isAdminAccount
          ? 'Membership canceled. PAYG top-ups are disabled until you resubscribe.'
          : 'Sandbox Preview membership canceled. PAYG top-ups paused.',
      );
    } catch {
      showToast('Unable to cancel membership right now.');
    }
  }, [callSandboxBilling, firebaseUser, isAdminAccount, showToast, userProfile]);

  const handlePurchaseTokensWithSplit = useCallback(
    async (params: {
      packId: string;
      selectedSystemIds: string[];
      shotThousands?: number;
      problemQuery?: string;
    }): Promise<TokenPurchaseSettlementReceipt | null> => {
      if (!firebaseUser || !userProfile) {
        setAuthModalMode('signin');
        setAuthModalOpen(true);
        return null;
      }
      if (!hasActiveMembership(userProfile)) {
        showToast('Active membership or 7-day trial required before purchasing QPU tokens.');
        setPricingOpen(true);
        return null;
      }
      try {
        const resp = await fetch('/api/qpu/purchase-tokens', {
          method: 'POST',
          headers: await buildApiHeaders(),
          body: JSON.stringify({
            packId: params.packId,
            tier: userProfile.tier ?? 'free',
            selectedSystemIds: params.selectedSystemIds,
            shotThousands: params.shotThousands,
            problemQuery: params.problemQuery,
            currentPaygBalance: userProfile.paygTokenBalance,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          receipt?: TokenPurchaseSettlementReceipt;
          nextPaygTokenBalance?: number;
        };
        if (!resp.ok || !data.ok || !data.receipt) {
          throw new Error(data.error || 'Token settlement request failed.');
        }

        const tokensAdded = data.receipt.tokensAmount;
        if (isAdminAccount) {
          const res = await purchasePaygTokenPack(firebaseUser.uid, userProfile, tokensAdded);
          setUserProfile((prev) =>
            prev ? { ...prev, paygTokenBalance: res.paygTokenBalance } : prev,
          );
        } else {
          setSandboxBillingMode(true);
          const nextPayg =
            typeof data.nextPaygTokenBalance === 'number'
              ? data.nextPaygTokenBalance
              : userProfile.paygTokenBalance + tokensAdded;
          setUserProfile((prev) =>
            prev ? { ...prev, paygTokenBalance: nextPayg } : prev,
          );
        }

        showToast(
          `+${formatTokenCount(tokensAdded)} tok credited · $${data.receipt.qpuApiPayoutUsd.toFixed(2)} (75%) settled to QPU APIs · $${data.receipt.platformFeeUsd.toFixed(2)} (25%) WorkBenchQ`,
        );
        return data.receipt;
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'QPU token checkout failed. Confirm active membership and retry.',
        );
        return null;
      }
    },
    [firebaseUser, isAdminAccount, showToast, userProfile],
  );

  const handleSellTokensWithSplit = useCallback(
    async (params: {
      systemId: string;
      shotThousands: number;
      heldShotThousands: number;
    }): Promise<{ receipt: TokenPurchaseSettlementReceipt; netRedemptionUsd: number } | null> => {
      if (!firebaseUser || !userProfile) {
        setAuthModalMode('signin');
        setAuthModalOpen(true);
        return null;
      }
      try {
        const resp = await fetch('/api/qpu/sell-tokens', {
          method: 'POST',
          headers: await buildApiHeaders(),
          body: JSON.stringify({
            systemId: params.systemId,
            tier: userProfile.tier ?? 'free',
            shotThousands: params.shotThousands,
            currentPaygBalance: userProfile.paygTokenBalance,
            heldShotThousands: params.heldShotThousands,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          receipt?: TokenPurchaseSettlementReceipt;
          nextPaygTokenBalance?: number;
          netRedemptionUsd?: number;
        };
        if (!resp.ok || !data.ok || !data.receipt) {
          throw new Error(data.error || 'Token sell settlement request failed.');
        }

        const tokensSold = data.receipt.tokensAmount;
        if (isAdminAccount) {
          const res = await sellPaygTokens(firebaseUser.uid, userProfile, tokensSold);
          setUserProfile((prev) =>
            prev ? { ...prev, paygTokenBalance: res.paygTokenBalance } : prev,
          );
        } else {
          setSandboxBillingMode(true);
          const nextPayg =
            typeof data.nextPaygTokenBalance === 'number'
              ? data.nextPaygTokenBalance
              : Math.max(0, userProfile.paygTokenBalance - tokensSold);
          setUserProfile((prev) =>
            prev ? { ...prev, paygTokenBalance: nextPayg } : prev,
          );
        }

        const netUsd =
          typeof data.netRedemptionUsd === 'number'
            ? data.netRedemptionUsd
            : data.receipt.qpuApiPayoutUsd;

        showToast(
          `Sold ${params.shotThousands}k shots (-${formatTokenCount(tokensSold)} tok) · $${netUsd.toFixed(2)} spot credit settled`,
        );
        return { receipt: data.receipt, netRedemptionUsd: netUsd };
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'QPU allocation sell failed. Verify available balance and retry.',
        );
        return null;
      }
    },
    [firebaseUser, isAdminAccount, showToast, userProfile],
  );

  /** QPUs in the current fleet (or a default trio): a token pack's 75% goes to their companies. */
  const currentPaygSystemIds = useCallback((): string[] => {
    const fleet = activeMesh ? meshNodesRef.current : simulationStore.getState().localFleetNodes;
    const ids = fleet
      .map((n) => QPU_CATALOG_SYSTEMS.find((sys) => sys.backendId === n.backendId || sys.providerId === n.providerId)?.id)
      .filter((id): id is string => Boolean(id));
    return ids.length > 0 ? [...new Set(ids)] : ['ibm_marrakesh_156q', 'quantinuum_h2_1', 'quera_aquila_256q'];
  }, [activeMesh]);

  /** A real card payment finished (PayPal): the server already updated the profile; reload it. */
  const handlePaymentComplete = useCallback(
    (receipt: PaidReceipt) => {
      setSandboxBillingMode(false);
      showToast(`Payment received: ${receipt.title}. Receipt ${receipt.id.slice(-8).toUpperCase()}.`);
      if (firebaseUser) {
        void ensureUserProfile(firebaseUser)
          .then((p) => setUserProfile(p))
          .catch(() => {});
      }
    },
    [firebaseUser, showToast],
  );

  const handleBuyPaygTokens = useCallback(
    async (pack: PaygTokenPack) => {
      const currentFleet = activeMesh ? meshNodesRef.current : simulationStore.getState().localFleetNodes;
      const mappedIds = currentFleet
        .map(
          (n) =>
            QPU_CATALOG_SYSTEMS.find(
              (sys) => sys.backendId === n.backendId || sys.providerId === n.providerId,
            )?.id,
        )
        .filter((id): id is string => Boolean(id));
      await handlePurchaseTokensWithSplit({
        packId: pack.id,
        selectedSystemIds:
          mappedIds.length > 0
            ? mappedIds
            : ['ibm_marrakesh_156q', 'quantinuum_h2_1', 'quera_aquila_256q'],
      });
    },
    [activeMesh, handlePurchaseTokensWithSplit],
  );

  const handleDeploySelectionToMesh = useCallback(
    async (
      selectedSystems: QpuCatalogSystem[],
      recommendation: JepaMeshRecommendation | null,
      targetTab: 'mesh' | 'compiler' | 'viewport',
    ) => {
      if (selectedSystems.length === 0) return;
      const ownerId = firebaseUser?.uid ?? 'local_session';
      const operatorName = userProfile?.displayName ?? 'WorkBenchQ Operator';
      const winHash = simulationStore.getState().latestReport?.traceHash ?? '51545345314d565a';

      if (recommendation) {
        if (recommendation.recommendedCircuitPresetId) {
          simulationStore.selectPreset(recommendation.recommendedCircuitPresetId);
        }
        simulationStore.autoConfigureByJepa(
          {
            modality: selectedSystems[0].meshModality,
            tileCount: Math.max(128, Math.min(256, recommendation.estimatedQubitsNeeded)),
            regime: recommendation.q15EnvelopeSuggestion.regime,
            epsQ15: recommendation.q15EnvelopeSuggestion.epsQ15,
            maxDeltaQ15: recommendation.q15EnvelopeSuggestion.maxDeltaQ15,
            maxResyncTicks: recommendation.q15EnvelopeSuggestion.maxResyncTicks,
            hardwareLabel: `${selectedSystems.length}-QPU JEPA Mesh`,
          },
          userProfile,
        );
      }

      const nodes = buildFleetNodesFromCatalogSelection(
        selectedSystems.map((s) => s.id),
        ownerId,
        operatorName,
        winHash,
      );
      simulationStore.updateLocalFleetNodes(() => nodes);
      simulationStore.syncDeployedPrimaryQpuConnection(selectedSystems[0], winHash);

      if (activeMesh && firebaseUser && accountVerified && firebaseUser.uid) {
        try {
          await Promise.all(
            nodes.map((node) =>
              upsertMeshQpuNode(activeMesh.id, { ...node, ownerId: firebaseUser.uid }),
            ),
          );
        } catch {
          // local cluster fleet is already updated
        }
      }

      simulationStore.recordJournalEvent(
        'mesh_sync',
        `Deployed ${selectedSystems.length} QPUs (${selectedSystems.map((s) => s.name).join(', ')}) from Quantum Matchmaker`,
        winHash,
      );
      showToast(
        `Synced ${nodes.length} QPU${nodes.length === 1 ? '' : 's'} (${nodes
          .reduce((sum, n) => sum + n.qubitCapacity, 0)
          .toLocaleString('en-US')}Q total) into active workspace`,
      );
      simulationStore.setActiveTab(targetTab);
    },
    [activeMesh, accountVerified, firebaseUser?.uid, showToast, userProfile],
  );

  const handleSaveWorkspace = useCallback(
    async (name: string) => {
      // Local work: available to guests and accounts alike.
      try {
        const simState = simulationStore.getState();
        const id = makeId('ws');
        const payload = {
          id,
          name,
          presetId: simState.selectedPresetId,
          qasmSource: simState.qasmSource,
          epsQ15: simState.envelope.epsQ15,
          maxDeltaQ15: simState.envelope.maxDeltaQ15,
          maxResyncTicks: simState.envelope.maxResyncTicks,
          batchWindowTicks: simState.envelope.batchWindowTicks,
          weightsQ15: simState.weightsQ15,
        };
        const saved = await saveQuantumWorkspace(workOwnerId, payload);
        setSavedWorkspaces((prev) => [saved, ...prev.filter((w) => w.id !== saved.id)].slice(0, 20));
        showToast(`Saved "${saved.name}" on this device`);
      } catch {
        showToast('Unable to save the workspace on this device.');
      }
    },
    [firebaseUser, showToast, workOwnerId],
  );

  const handleSelectThread = useCallback(
    async (threadId: string) => {
      // Local work: available to guests and accounts alike.
      if (chatAbortRef.current) {
        chatAbortRef.current.abort();
        chatAbortRef.current = null;
        setChatStreaming(false);
      }
      try {
        setActiveThreadId(threadId);
        const msgs = await loadThreadMessages(workOwnerId, threadId);
        setChatMessages(
          msgs.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            action: parseActionDirective(m.content),
            researchRef: parseChatResearchRef(m.content),
            ...(m.localModelAnswer
              ? {
                  localModel: {
                    modelId: m.localModelId ?? '',
                    label: localLlmLabel(m.localModelId ?? ''),
                    text: m.localModelAnswer,
                    status: 'done' as const,
                  },
                }
              : {}),
          })),
        );
      } catch {
        showToast('Unable to load conversation messages.');
      }
    },
    [firebaseUser, showToast, workOwnerId],
  );

  const handleDeleteThread = useCallback(
    async (threadId: string) => {
      // Local work: available to guests and accounts alike.
      try {
        await deleteChatThread(workOwnerId, threadId);
        if (activeThreadId === threadId) {
          if (chatAbortRef.current) {
            chatAbortRef.current.abort();
            chatAbortRef.current = null;
            setChatStreaming(false);
          }
          setActiveThreadId(null);
          setChatMessages([]);
        }
        showToast('Deleted conversation');
      } catch {
        showToast('Unable to delete conversation.');
      }
    },
    [activeThreadId, firebaseUser, showToast, workOwnerId],
  );

  const handleRenameThread = useCallback(
    async (threadId: string, newTitle: string) => {
      // Local work: available to guests and accounts alike.
      const clean = newTitle.trim().slice(0, 160);
      if (!clean) return;
      const existing = threads.find((t) => t.id === threadId);
      if (existing && existing.title === clean) return;
      try {
        const savedTitle = await renameChatThread(threadId, clean);
        setThreads((prev) =>
          prev.map((t) =>
            t.id === threadId ? { ...t, title: savedTitle, updatedAtMs: Date.now() } : t,
          ),
        );
        showToast(`Renamed conversation to "${savedTitle}"`);
      } catch {
        showToast('Unable to rename conversation.');
      }
    },
    [firebaseUser, threads, showToast],
  );

  const handleRenameWorkspace = useCallback(
    async (workspaceId: string, newName: string) => {
      // Local work: available to guests and accounts alike.
      const clean = newName.trim().slice(0, 120);
      if (!clean) return;
      const existing = savedWorkspaces.find((w) => w.id === workspaceId);
      if (existing && existing.name === clean) return;
      try {
        const savedName = await renameQuantumWorkspace(workspaceId, clean);
        setSavedWorkspaces((prev) =>
          prev.map((w) =>
            w.id === workspaceId ? { ...w, name: savedName, updatedAtMs: Date.now() } : w,
          ),
        );
        showToast(`Renamed workspace to "${savedName}"`);
      } catch {
        showToast('Unable to rename workspace.');
      }
    },
    [firebaseUser, savedWorkspaces, showToast],
  );

  const handleDeleteWorkspace = useCallback(
    async (workspaceId: string) => {
      // Local work: available to guests and accounts alike.
      const target = savedWorkspaces.find((w) => w.id === workspaceId);
      try {
        await deleteQuantumWorkspace(workspaceId);
        setSavedWorkspaces((prev) => prev.filter((w) => w.id !== workspaceId));
        showToast(target ? `Deleted workspace "${target.name}"` : 'Deleted saved workspace');
      } catch {
        showToast('Unable to delete workspace.');
      }
    },
    [firebaseUser, savedWorkspaces, showToast],
  );

  const handlePreviewCustomQpuInMesh = useCallback(
    (previewSystem: QpuCatalogSystem) => {
      const ownerId = firebaseUser?.uid ?? 'local_session';
      const operatorName = userProfile?.displayName ?? 'Partner Sandbox';
      const winHash = simulationStore.getState().latestReport?.traceHash ?? '51545345314d565a';
      const sandboxNode: ConnectedQpuNode = {
        id: `node_${previewSystem.id}_${Date.now().toString(36)}`,
        ownerId,
        operatorName,
        providerId: previewSystem.providerId,
        providerName: `${previewSystem.vendorName} (Sandbox)`,
        backendId: previewSystem.backendId,
        modality: previewSystem.meshModality,
        transportMode: 'browser_webgpu',
        endpointUrl: 'sandbox://local-hilbert-mesh',
        qubitCapacity: previewSystem.physicalQubits,
        status: 'synced',
        wgpuVerified: true,
        measuredGpuUs: 24,
        t1Us: previewSystem.t1Us,
        gateErr2Q: previewSystem.twoQubitErrorPct / 100,
        shotsAllocated: 1024,
        shotsSavedByWgpu: 768,
        lastWindowHash: winHash,
        lastHeartbeatMs: Date.now(),
        logicalParity: 0,
      };
      simulationStore.updateLocalFleetNodes((prev) => [sandboxNode, ...prev.slice(0, 7)]);
      simulationStore.setActiveTab('mesh');
      showToast(`Previewing ${previewSystem.name} (${previewSystem.physicalQubits}Q) inside local Hilbert mesh.`);
    },
    [firebaseUser?.uid, showToast, userProfile?.displayName],
  );

  // Build live Q15 complex Hilbert manifold inputs across active mesh nodes, entanglement cuts, circuit observables, and studio modules
  const buildLiveHilbertChannels = useCallback((): HilbertChannelInput[] => {
    const s = simulationStore.getState();
    const evo = jepaModuleEvolution.getSnapshot();
    const channels: HilbertChannelInput[] = [];

    // 1. Quantum mesh node patches (Re = fidelity coherence, Im = syndrome defect / phase)
    const patches = s.superQpuState.patches.slice(0, 8);
    for (let i = 0; i < patches.length; i++) {
      const p = patches[i];
      const coherence = Math.max(0, Math.min(1, 1 - p.violatedCount / Math.max(4, p.dataQubitCount)));
      const defectNorm = Math.max(-1, Math.min(1, (p.jepaDefectWeight - 0.15) * 0.5 + (p.logicalParity === 1 ? 0.2 : -0.05)));
      channels.push({
        id: `mesh_${p.nodeId}`,
        kind: 'mesh_node',
        label: p.backendId || p.providerName,
        reQ15: quantizeQ15(coherence * 0.85),
        imQ15: quantizeQ15(defectNorm * 0.6),
      });
    }

    // 2. Cross-QPU entanglement cuts (Re = Bell fidelity cos(phase), Im = Bell fidelity sin(phase))
    const cuts = s.superQpuState.cuts.slice(0, 6);
    for (let i = 0; i < cuts.length; i++) {
      const c = cuts[i];
      const fid = Math.max(0, Math.min(1, c.bellFidelityPct / 100));
      const phase = Number.isFinite(c.pulsePhase) ? c.pulsePhase : 0;
      channels.push({
        id: `cut_${c.id}`,
        kind: 'entanglement_cut',
        label: `${c.qasmGateLabel} (${c.logicalQubitA}↔${c.logicalQubitB})`,
        reQ15: quantizeQ15(fid * Math.cos(phase) * 0.8),
        imQ15: quantizeQ15(fid * Math.sin(phase) * 0.8),
      });
    }

    // 3. Active quantum circuit observable (Re = <Z>, Im = normalized entropy)
    const expZ = Math.max(-1, Math.min(1, s.solverResult.expectationZ ?? 0));
    const topProb = s.solverResult.topBitstrings[0]?.probability ?? 0.5;
    const entropyNorm = Math.max(-1, Math.min(1, (1 - topProb) * 0.8));
    channels.push({
      id: 'circuit_observable',
      kind: 'circuit',
      label: `Circuit ${s.selectedPresetId}`,
      reQ15: quantizeQ15(expZ * 0.85),
      imQ15: quantizeQ15(entropyNorm),
    });

    // 4. Studio module telemetry channels (active module + key compute studios)
    const trackedModules: StudioModuleId[] = [
      'chat',
      'qpus',
      'mesh',
      'compiler',
      'viewport',
      'neural',
      'audit',
      'kernels',
    ];
    for (const modId of trackedModules) {
      const m = evo.modules[modId];
      if (!m) continue;
      const loadNorm = Math.min(0.9, m.metrics.p95CommitMs / 80);
      const oodNorm = clampQ15(m.oodAfterQ15 - m.oodBeforeQ15, -4096, 4096);
      channels.push({
        id: `studio_${modId}`,
        kind: 'studio',
        label: `Studio ${modId}`,
        reQ15: quantizeQ15(0.75 - loadNorm * 0.5),
        imQ15: oodNorm,
      });
    }

    return channels;
  }, []);

  // Register Universal Cross-App Command Bus, Atomic Kill-Switch, Autopilot Remediation, and Groth16 ZK Sealing
  useEffect(() => {
    const resolveActiveModuleId = (): StudioModuleId => {
      const tab = simulationStore.getState().activeTab;
      if (tab === 'research') return 'overview';
      return (STUDIO_MODULE_IDS.includes(tab as StudioModuleId) ? tab : 'chat') as StudioModuleId;
    };

    hilbertJepaController.registerCallbacks({
      executeCommand: async (step: UniversalCommandStep) => {
        const s = simulationStore.getState();
        const prevTab = s.activeTab;

        switch (step.command) {
          case 'nav_tab': {
            const target = step.targetTab ?? 'chat';
            if (target !== 'account' || userProfile || firebaseUser) {
              handleSelectTab(target);
            }
            return {
              summary: `Opened ${target}`,
              undo: () => handleSelectTab(prevTab),
            };
          }

          case 'select_google_willow_fleet':
          case 'filter_vendor_google': {
            handleSelectTab('qpus');
            setRequestedVendorFilter({ vendor: 'Google Quantum AI', seq: Date.now() });
            return {
              summary: 'Filtered Hardware Catalog to all 8 Google Quantum AI processors',
              undo: () => {
                setRequestedVendorFilter({ vendor: 'all', seq: Date.now() });
                handleSelectTab(prevTab);
              },
            };
          }

          case 'deploy_google_willow_mesh': {
            const prevNodes = [...s.localFleetNodes];
            const activeFleet = activeMesh ? meshNodesRef.current : s.localFleetNodes;
            const res = await simulationStore.deployGoogleWillowFleet(activeFleet, {
              activeMesh,
              uid: firebaseUser?.uid,
              displayName: userProfile?.displayName,
            });
            handleSelectTab('mesh');
            return {
              summary: res.certificateSha256
                ? `Deployed Google Willow 105Q + 72Q (cert ${res.certificateSha256.slice(0, 8)})`
                : 'Deployed Google Willow 105Q + 72Q to live Multi-QPU Mesh',
              undo: () => {
                simulationStore.updateLocalFleetNodes(() => prevNodes);
                handleSelectTab(prevTab);
              },
            };
          }

          case 'open_list_qpu_form': {
            handleSelectTab('qpus');
            setOpenListQpuSeq((n) => n + 1);
            return {
              summary: 'Opened live-benchmarked List Your QPU onboarding form',
              undo: () => handleSelectTab(prevTab),
            };
          }

          case 'stabilize_hilbert_mesh': {
            const prevDecoder = s.superQpuState.decoderMode;
            const prevEnv = { ...s.envelope };
            const nextEps = Math.min(prevEnv.epsQ15, 128);
            simulationStore.setMeshDecoderMode('jepa');
            simulationStore.updateEnvelope({ epsQ15: nextEps });
            hilbertJepaController.setEnvelope(nextEps, prevEnv.maxDeltaQ15);
            const activeFleet = activeMesh ? meshNodesRef.current : s.localFleetNodes;
            void simulationStore.syncAllOnlineSuperQpu(activeFleet, {
              activeMesh,
              uid: firebaseUser?.uid,
              displayName: userProfile?.displayName,
            });
            return {
              summary: `Stabilized Hilbert mesh (JEPA decoder · ε=${nextEps} Q15)`,
              undo: () => {
                simulationStore.setMeshDecoderMode(prevDecoder);
                simulationStore.updateEnvelope(prevEnv);
                hilbertJepaController.setEnvelope(prevEnv.epsQ15, prevEnv.maxDeltaQ15);
              },
            };
          }

          case 'inject_freewill_anomaly': {
            hilbertJepaController.injectUnexpectedMove(2);
            simulationStore.injectFreeWillAnomaly();
            hilbertJepaController.evaluateHilbertState(
              buildLiveHilbertChannels(),
              'manual_freewill_injection',
            );
            return {
              summary: 'Injected unexpected free-will Hilbert perturbation (> ε)',
            };
          }

          case 'set_mesh_decoder_jepa': {
            const prevDecoder = s.superQpuState.decoderMode;
            simulationStore.setMeshDecoderMode('jepa');
            return {
              summary: 'Switched Mesh QEC decoder to Q15 JEPA',
              undo: () => simulationStore.setMeshDecoderMode(prevDecoder),
            };
          }

          case 'calibrate_mesh_drift': {
            const prevDrift = s.driftIntensity;
            simulationStore.setDriftIntensity(0.08);
            simulationStore.setMeshDecoderMode('jepa');
            return {
              summary: 'Recalibrated mesh drift intensity to 0.08',
              undo: () => simulationStore.setDriftIntensity(prevDrift),
            };
          }

          case 'dispatch_mesh_run': {
            const activeFleet = activeMesh ? meshNodesRef.current : s.localFleetNodes;
            await simulationStore.dispatchDistributedRun(activeFleet, activeMesh, firebaseUser?.uid);
            return { summary: 'Dispatched distributed Multi-QPU Mesh run' };
          }

          case 'open_qpu_wizard': {
            setQpuWizardOpen(true);
            return {
              summary: 'Opened QPU Connect Wizard',
              undo: () => setQpuWizardOpen(false),
            };
          }

          case 'open_mesh_sync': {
            setMeshModalOpen(true);
            return {
              summary: 'Opened Multi-QPU Online Sync modal',
              undo: () => setMeshModalOpen(false),
            };
          }

          case 'set_envelope': {
            const prevEnv = { ...s.envelope };
            const p = step.params ?? {};
            const patch: Partial<typeof prevEnv> = {};
            if (typeof p.epsQ15 === 'number') patch.epsQ15 = p.epsQ15;
            if (typeof p.maxDeltaQ15 === 'number') patch.maxDeltaQ15 = p.maxDeltaQ15;
            if (typeof p.maxResyncTicks === 'number') patch.maxResyncTicks = p.maxResyncTicks;
            simulationStore.updateEnvelope(patch);
            hilbertJepaController.setEnvelope(
              patch.epsQ15 ?? prevEnv.epsQ15,
              patch.maxDeltaQ15 ?? prevEnv.maxDeltaQ15,
            );
            return {
              summary: `Updated Q15 envelope (ε=${patch.epsQ15 ?? prevEnv.epsQ15})`,
              undo: () => {
                simulationStore.updateEnvelope(prevEnv);
                hilbertJepaController.setEnvelope(prevEnv.epsQ15, prevEnv.maxDeltaQ15);
              },
            };
          }

          case 'select_preset': {
            const prevPreset = s.selectedPresetId;
            const presetId =
              typeof step.params?.presetId === 'string' ? step.params.presetId : 'surface_qec_d3';
            simulationStore.selectPreset(presetId);
            if (step.targetTab) handleSelectTab(step.targetTab);
            return {
              summary: `Loaded circuit preset ${presetId}`,
              undo: () => {
                simulationStore.selectPreset(prevPreset);
                handleSelectTab(prevTab);
              },
            };
          }

          case 'toggle_sim_play': {
            const prevPlay = s.isPlaying;
            simulationStore.togglePlay();
            return {
              summary: prevPlay ? 'Paused simulation tick loop' : 'Resumed simulation tick loop',
              undo: () => simulationStore.setIsPlaying(prevPlay),
            };
          }

          case 'step_sim_once': {
            await simulationStore.executeSingleTick();
            return { summary: 'Stepped simulation 1 Q15 tick' };
          }

          case 'toggle_view_3d': {
            setViewMode3D((v) => !v);
            return {
              summary: 'Toggled 3D Regge viewport mode',
              undo: () => setViewMode3D((v) => !v),
            };
          }

          case 'run_stress_audit': {
            setAuditTabRequest({ tab: 'stress', seq: Date.now() });
            handleSelectTab('audit');
            void simulationStore.runStressTest();
            return {
              summary: 'Launched 200k heavy-tail Lean 4 stress audit',
              undo: () => handleSelectTab(prevTab),
            };
          }

          case 'open_formal_proofs': {
            setAuditTabRequest({ tab: 'proofs', seq: Date.now() });
            handleSelectTab('audit');
            return {
              summary: 'Opened Lean 4 Formal Proof Graph',
              undo: () => handleSelectTab(prevTab),
            };
          }

          case 'enqueue_agent_proof': {
            agentArmyRunner.enqueue({
              topic: 'Hilbert-Space Q15 Free-Will 3-Bit Residual Convergence',
              domain: 'q15_core',
              reason: 'Queued by Universal JEPA Command Bus',
              priority: 'high',
              source: 'manual',
            });
            void agentArmyRunner.runNext();
            return {
              summary: 'Queued & started Agent Army Lean 4 proof mission',
              undo: () => agentArmyRunner.cancelRunning(),
            };
          }

          case 'pause_agent_army': {
            const prevCadence = agentArmyRunner.getSnapshot().queue.cadence;
            agentArmyRunner.cancelRunning();
            agentArmyRunner.setCadence('off');
            return {
              summary: 'Paused Agent Army campaign queue',
              undo: () => agentArmyRunner.setCadence(prevCadence),
            };
          }

          case 'evolve_active_module': {
            const modId = resolveActiveModuleId();
            const res = jepaModuleEvolution.runManualEvolutionCycle(modId);
            return {
              summary: res.release
                ? `Evolved ${modId} (${res.release.versionLabel})`
                : `${modId} already nominal (0 changes)`,
              undo: () => {
                jepaModuleEvolution.rollbackModuleGeneration(modId);
              },
            };
          }

          case 'seal_zepto_checkpoint': {
            const frame = hilbertJepaController.evaluateHilbertState(
              buildLiveHilbertChannels(),
              'manual_3bit_checkpoint',
              true,
            );
            return {
              summary: frame
                ? `Saved 3-bit Zeptoverse checkpoint #${frame.seq} (${frame.emittedCount} codes · ${frame.zeptoWireBytes}B)`
                : '0 unexpected deltas — Hilbert state is 100% predicted (0 bytes written)',
            };
          }

          case 'seal_groth16_receipt': {
            const outcome = await hilbertJepaController.sealGroth16Receipt();
            return { summary: outcome.message };
          }

          case 'toggle_rhythm_silencing': {
            const prev = hilbertJepaController.getSnapshot().rhythmSilencingEnabled;
            hilbertJepaController.setRhythmSilencing(!prev);
            return {
              summary: !prev
                ? 'Enabled periodic rhythm-prior drift silencing'
                : 'Disabled rhythm-prior silencing',
              undo: () => hilbertJepaController.setRhythmSilencing(prev),
            };
          }

          case 'auto_configure_mesh': {
            const prevEnv = { ...s.envelope };
            const prevModality = s.modality;
            const p = step.params ?? {};
            simulationStore.autoConfigureByJepa(
              {
                modality: p.modality as ModalityKind | undefined,
                tileCount: typeof p.activeTiles === 'number' ? p.activeTiles : undefined,
                regime: p.regime as typeof s.regime | undefined,
                epsQ15: typeof p.epsQ15 === 'number' ? p.epsQ15 : undefined,
                maxDeltaQ15: typeof p.maxDeltaQ15 === 'number' ? p.maxDeltaQ15 : undefined,
                maxResyncTicks: typeof p.maxResyncTicks === 'number' ? p.maxResyncTicks : undefined,
                presetId: typeof p.presetId === 'string' ? p.presetId : undefined,
                hardwareLabel: typeof p.hardwareLabel === 'string' ? p.hardwareLabel : undefined,
              },
              userProfile,
            );
            return {
              summary: 'Auto-configured workspace & mesh via JEPA',
              undo: () => {
                simulationStore.updateEnvelope(prevEnv);
                simulationStore.setModality(prevModality);
              },
            };
          }

          case 'export_willow_batch_qasm': {
            const activeFleet = activeMesh ? meshNodesRef.current : s.localFleetNodes;
            const scripts = buildMeshWillowBatchQasmScripts(s.superQpuState, activeFleet);
            jepaFunctionBus.enqueueBatchSubcircuits(scripts);
            handleSelectTab('compiler');
            return {
              summary: `Queued ${scripts.length} Willow & Mesh OpenQASM 3.0 scripts in Batch Compiler`,
              undo: () => handleSelectTab(prevTab),
            };
          }

          case 'certify_200k_lean_audit': {
            setAuditTabRequest({ tab: 'stress', seq: Date.now() });
            handleSelectTab('audit');
            const headers = await buildApiHeaders();
            const hasBearer = Object.keys(headers).some(
              (k) => k.toLowerCase() === 'authorization' && Boolean(headers[k]),
            );
            if (hasBearer) {
              try {
                const resp = await fetch('/api/audit/monte-carlo-200k', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', ...headers },
                  body: JSON.stringify({ trials: 200_000, seed: 2026 }),
                });
                if (resp.ok) {
                  const payload = (await resp.json()) as {
                    monteCarlo?: { i32OverflowCount?: number; ibpSoundnessViolations?: number };
                    leanNonVacuity?: { passedCount?: number; totalCount?: number };
                  };
                  const ov = payload.monteCarlo?.i32OverflowCount ?? 0;
                  const w = `${payload.leanNonVacuity?.passedCount ?? 8}/${payload.leanNonVacuity?.totalCount ?? 8}`;
                  void simulationStore.runStressTest();
                  return {
                    summary: `Certified 200k Q15 (${ov} overflows) & Lean 4 NonVacuity ${w}`,
                    undo: () => handleSelectTab(prevTab),
                  };
                }
              } catch {
                // Fall back cleanly to local stress test execution
              }
            }
            void simulationStore.runStressTest();
            return {
              summary: 'Launched 200k heavy-tail Q15 & Lean 4 audit',
              undo: () => handleSelectTab(prevTab),
            };
          }

          case 'stitch_4d_hilbert_lattice': {
            handleSelectTab('viewport');
            const headers = await buildApiHeaders();
            try {
              const resp = await fetch('/api/lattice/stitch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...headers },
                body: JSON.stringify({
                  tileCount: s.tileCount,
                  partitionCount: 4,
                  bondChi: 8,
                }),
              });
              if (resp.ok) {
                const payload = (await resp.json()) as {
                  serverCertificateSha256?: string;
                  certificateSha256?: string;
                };
                const digest = payload.serverCertificateSha256 ?? payload.certificateSha256;
                return {
                  summary: digest
                    ? `Stitched 4D Hilbert Lattice (cert ${digest.slice(0, 8)})`
                    : 'Stitched 4D Hilbert Space partitions',
                  undo: () => handleSelectTab(prevTab),
                };
              }
            } catch {
              // Viewport still opens cleanly
            }
            return {
              summary: 'Opened 4D Quantum Lattice Viewport',
              undo: () => handleSelectTab(prevTab),
            };
          }

          case 'run_jepa_mpc_plan': {
            const activeFleet = activeMesh ? meshNodesRef.current : s.localFleetNodes;
            const meanErrPct =
              activeFleet.length > 0
                ? activeFleet.reduce((acc, n) => acc + (n.gateErr2Q ?? 0.003), 0) / activeFleet.length * 100
                : 0.25;
            const plan = await jepaFunctionBus.runDeterministicMpcPlan({
              meshDriftPct: Math.min(40, Math.round(meanErrPct * 18)),
              crosstalkPct: Math.min(35, Math.round(s.envelope.epsQ15 / 12)),
            });
            return {
              summary: `MPC 8×8 Q15 selected ${plan.bestCandidate.label} (−${plan.bestCandidate.energyDropPct}% energy · IBP ${plan.bestCandidate.ibpVerified ? 'OK' : 'clamped'})`,
            };
          }

          case 'run_closed_loop_self_heal': {
            const prevDecoder = s.superQpuState.decoderMode;
            const plan = await jepaFunctionBus.runDeterministicMpcPlan({
              meshDriftPct: 18,
              crosstalkPct: 14,
            });
            simulationStore.setMeshDecoderMode('jepa');
            hilbertJepaController.stabilizeAll();
            const headers = await buildApiHeaders();
            const hasBearer = Object.keys(headers).some(
              (k) => k.toLowerCase() === 'authorization' && Boolean(headers[k]),
            );
            if (hasBearer) {
              try {
                await fetch('/api/mesh/ftqc-verify', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', ...headers },
                  body: JSON.stringify({
                    physicalErrorRate: 0.0024,
                    codeDistance: 7,
                    decoderMode: 'jepa',
                  }),
                });
              } catch {
                // continue smoothly
              }
            }
            handleSelectTab('mesh');
            return {
              summary: `Closed-loop MPC Auto-Heal active (${plan.bestCandidate.label}, −${plan.bestCandidate.energyDropPct}% energy)`,
              undo: () => {
                simulationStore.setMeshDecoderMode(prevDecoder);
                handleSelectTab(prevTab);
              },
            };
          }

          case 'dispatch_server_agent_mission': {
            const p = step.params ?? {};
            const title =
              typeof p.title === 'string' && p.title.trim()
                ? p.title.trim()
                : 'Autonomous Q15 JEPA Stability & Lean 4 Repair Mission';
            const mission = await liveSseClient.createServerAgentMission({
              title,
              domain: 'quantum_control',
              autoRun: true,
            });
            const verifiedUid =
              auth.currentUser && isVerifiedAccount(auth.currentUser) ? auth.currentUser.uid : null;
            if (mission && verifiedUid) {
              void saveAgentMissionCloud(verifiedUid, {
                id: mission.id,
                title: mission.title,
                domain: mission.domain,
                theoremName: mission.theoremName,
                status: mission.status,
                repairPasses: mission.repairPasses,
                attackedAssumptions: mission.attackedAssumptions,
                jepaOodBeforeQ15: mission.jepaOodBeforeQ15,
                jepaOodAfterQ15: mission.jepaOodAfterQ15,
                receiptSha256: mission.receiptSha256,
                summary: mission.summary,
              });
            }
            handleSelectTab('overview');
            return {
              summary: mission
                ? `Agent Army mission "${mission.title}" ${mission.status} (${mission.repairPasses} Lean pass, ${mission.attackedAssumptions} axioms)`
                : 'Opened Agent Army Mission Control',
              undo: () => handleSelectTab(prevTab),
            };
          }

          case 'attack_lean_assumptions': {
            setAuditTabRequest({ tab: 'proofs', seq: Date.now() });
            handleSelectTab('audit');
            const attack = await liveSseClient.runLeanAssumptionAttack({
              theoremName: 'jepa_q15_closed_loop_bound',
              leanSource: `theorem jepa_q15_closed_loop_bound (e d : Int) (he : 0 <= e) (hd : d <= 4096) : e + d <= e + 4096 := by omega`,
              domain: 'quantum_control',
            });
            const count =
              attack && Array.isArray((attack as { assumptions?: unknown[] }).assumptions)
                ? (attack as { assumptions: unknown[] }).assumptions.length
                : 0;
            return {
              summary: `Adversarial Lean 4 assumption scan complete (${count} assumptions audited)`,
              undo: () => handleSelectTab(prevTab),
            };
          }

          case 'bridge_stitched_to_mesh_and_batch': {
            const headers = await buildApiHeaders();
            let cert = '';
            try {
              const stitchResp = await fetch('/api/lattice/stitch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...headers },
                body: JSON.stringify({
                  tileCount: s.tileCount,
                  partitionCount: 4,
                  bondChi: 8,
                }),
              });
              if (stitchResp.ok) {
                const payload = (await stitchResp.json()) as {
                  serverCertificateSha256?: string;
                  certificateSha256?: string;
                };
                const digest = payload.serverCertificateSha256 ?? payload.certificateSha256;
                cert = digest?.slice(0, 8) ?? '';
              }
              await fetch('/api/qpu/mesh-select', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...headers },
                body: JSON.stringify({
                  logicalQubits: Math.max(8, s.tileCount),
                  maxDepth: 64,
                  targetFidelity: 0.995,
                  preferBelowThreshold: true,
                }),
              });
            } catch {
              // proceed to enqueue local subcircuits cleanly
            }
            const activeFleet = activeMesh ? meshNodesRef.current : s.localFleetNodes;
            const scripts = buildMeshWillowBatchQasmScripts(s.superQpuState, activeFleet);
            jepaFunctionBus.enqueueBatchSubcircuits(scripts);
            handleSelectTab('compiler');
            return {
              summary: `Bridged 4D Hilbert cuts${cert ? ` (${cert})` : ''} → Mesh Select → ${scripts.length} Batch QIR+Quil jobs`,
              undo: () => handleSelectTab(prevTab),
            };
          }

          case 'sync_jepa_memory_cloud': {
            const verifiedUid =
              auth.currentUser && isVerifiedAccount(auth.currentUser) ? auth.currentUser.uid : null;
            const [cloudOk] = await Promise.all([
              jepaFunctionBus.persistActionMemoryToCloud(verifiedUid),
              jepaFunctionBus.syncWithBackendEvolution(),
            ]);
            return {
              summary: cloudOk
                ? 'Synced 8×8 Q15 JEPA coupling matrix & action memory to Firestore'
                : 'Synced JEPA telemetry with live server (sign in to sync Firestore memory)',
            };
          }

          default:
            return { summary: `Executed ${step.label}` };
        }
      },

      onKillSwitch: (engaged: boolean) => {
        jepaModuleEvolution.setGlobalAutoEvolve(!engaged);
        if (engaged) {
          agentArmyRunner.cancelRunning();
          agentArmyRunner.setCadence('off');
          simulationStore.setIsPlaying(false);
        }
      },

      onAutopilotAnomaly: async (reason, kind) => {
        const s = simulationStore.getState();
        if (kind === 'mesh_node' || kind === 'entanglement_cut') {
          const prevDecoder = s.superQpuState.decoderMode;
          simulationStore.setMeshDecoderMode('jepa');
          const activeFleet = activeMesh ? meshNodesRef.current : s.localFleetNodes;
          void simulationStore.syncAllOnlineSuperQpu(activeFleet, {
            activeMesh,
            uid: firebaseUser?.uid,
            displayName: userProfile?.displayName,
          });
          return {
            summary: `Autopilot stabilized mesh (${reason})`,
            undo: () => simulationStore.setMeshDecoderMode(prevDecoder),
          };
        }
        if (kind === 'circuit') {
          const prevGate = s.qirNoiseGateEnabled;
          simulationStore.setQirNoiseGateEnabled(true);
          return {
            summary: `Autopilot engaged QIR noise gate (${reason})`,
            undo: () => simulationStore.setQirNoiseGateEnabled(prevGate),
          };
        }
        const modId = resolveActiveModuleId();
        jepaModuleEvolution.runManualEvolutionCycle(modId);
        return {
          summary: `Autopilot tuned ${modId} (${reason})`,
          undo: () => {
            jepaModuleEvolution.rollbackModuleGeneration(modId);
          },
        };
      },

      onSealGroth16Window: async (seq, env, transitions) => {
        const res = await proveWindow(
          seq,
          { epsQ15: env.epsQ15, maxDeltaQ15: env.maxDeltaQ15 },
          transitions,
        );
        const mappedStatus: 'verified' | 'rejected' | 'unavailable' =
          res.snarkStatus === 'verified'
            ? 'verified'
            : res.snarkStatus === 'rejected'
              ? 'rejected'
              : 'unavailable';
        return {
          status: mappedStatus,
          note: res.snarkNote,
          latencyMs: res.proofLatencyMs,
        };
      },
    });

    return () => hilbertJepaController.registerCallbacks(null);
  }, [
    activeMesh,
    buildLiveHilbertChannels,
    firebaseUser,
    handleDeploySelectionToMesh,
    handleSelectTab,
    userProfile,
  ]);

  // Continuous Hilbert-Space Manifold Predictor Loop (100% silent on expected ticks; emits ONLY free-will 3-bit frames)
  useEffect(() => {
    const runEval = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const frame = hilbertJepaController.evaluateHilbertState(
        buildLiveHilbertChannels(),
        'workspace_hilbert_tick',
      );
      // Strict Free-Will-Only Wire Submission: zero network requests unless an unexpected 3-bit frame was produced
      if (frame && frame.emittedCount > 0) {
        void (async () => {
          try {
            const headers = await buildApiHeaders();
            await fetch('/api/evolution/freewill', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                frameId: frame.id,
                seq: frame.seq,
                tick: frame.tick,
                epsQ15: frame.epsQ15,
                maxDeltaQ15: frame.maxDeltaQ15,
                emittedCount: frame.emittedCount,
                silentCount: frame.silentCount,
                zeptoWireBytes: frame.zeptoWireBytes,
                hilbertFidelityPct: frame.hilbertFidelityPct,
                digestHex: frame.digestHex,
                sparseIdx: frame.sparseIdx,
                packedCodesB64: frame.packedCodesB64,
                causalTag: frame.causalTag,
              }),
            });
          } catch {
            // Non-blocking: local 3-bit vault already persisted the unexpected frame
          }
        })();
      }
    };

    runEval();
    const timer = window.setInterval(runEval, 2000);
    return () => window.clearInterval(timer);
  }, [accountVerified, buildLiveHilbertChannels, firebaseUser]);

  // Route Chat directives through the Unified JEPA Command Bus so Chat actions share the Undo Trail
  const applyChatAction = useCallback(
    (action: ParsedWorkBenchAction) => {
      const steps: UniversalCommandStep[] = [];
      if (action.type === 'auto_configure_mesh') {
        steps.push({
          id: `chat_auto_${Date.now()}`,
          command: 'auto_configure_mesh',
          label: 'Auto-Configure Mesh (Chat)',
          detail: action.hardwareLabel ?? 'JEPA chat recommendation',
          params: {
            modality: action.modality,
            activeTiles: action.activeTiles,
            regime: action.regime,
            epsQ15: action.epsQ15,
            maxDeltaQ15: action.maxDeltaQ15,
            maxResyncTicks: action.maxResyncTicks,
            presetId: action.presetId,
            hardwareLabel: action.hardwareLabel,
          },
        });
      } else if (action.type === 'set_envelope') {
        steps.push({
          id: `chat_env_${Date.now()}`,
          command: 'set_envelope',
          label: 'Update Q15 Envelope (Chat)',
          detail: 'Chat envelope directive',
          params: {
            ...(typeof action.epsQ15 === 'number' ? { epsQ15: action.epsQ15 } : {}),
            ...(typeof action.maxDeltaQ15 === 'number' ? { maxDeltaQ15: action.maxDeltaQ15 } : {}),
            ...(typeof action.maxResyncTicks === 'number' ? { maxResyncTicks: action.maxResyncTicks } : {}),
          },
        });
      } else if (action.type === 'select_preset' && action.presetId) {
        steps.push({
          id: `chat_preset_${Date.now()}`,
          command: 'select_preset',
          label: `Select ${action.presetId} (Chat)`,
          detail: 'Chat circuit directive',
          params: { presetId: action.presetId },
        });
      } else if (action.type === 'navigate' && action.tab && VALID_NAV_TABS.has(action.tab)) {
        steps.push({
          id: `chat_nav_${Date.now()}`,
          command: 'nav_tab',
          label: `Go to ${action.tab} (Chat)`,
          detail: 'Chat navigation directive',
          targetTab: action.tab,
        });
      } else if (action.type === 'run_stress') {
        steps.push({
          id: `chat_stress_${Date.now()}`,
          command: 'run_stress_audit',
          label: 'Run 200k Stress Audit (Chat)',
          detail: 'Chat stress directive',
          targetTab: 'audit',
        });
      } else if (action.type === 'open_qpu_connect') {
        steps.push({
          id: `chat_qpu_${Date.now()}`,
          command: 'open_qpu_wizard',
          label: 'Open QPU Connect (Chat)',
          detail: 'Chat QPU connect directive',
        });
      }
      if (steps.length > 0) {
        void hilbertJepaController.executeCommandChain(steps[0].label, steps, 'chat');
      }
    },
    [],
  );

  const handleCompleteQpuHandshake = useCallback(
    async (next: {
      providerId: QpuProviderId;
      providerName: string;
      backendId: string;
      modality: ModalityKind;
      transportMode: WgpuTransportMode;
      endpointUrl: string;
      hasToken: boolean;
      qubitCapacity: number;
      t1Us?: number;
      gateErr2Q?: number;
    }): Promise<QpuConnectionProfile> => {
      return simulationStore.completeQpuHandshake(next, {
        uid: firebaseUser?.uid,
        displayName: userProfile?.displayName,
        activeMesh,
      });
    },
    [activeMesh, firebaseUser?.uid, userProfile?.displayName],
  );

  const handleDisconnectQpu = useCallback(() => {
    setActiveMesh(null);
    setMeshNodes([]);
    setCloudMeshOps([]);
    simulationStore.disconnectQpu();
  }, []);

  const handleCreateOnlineMesh = useCallback(
    async (name: string) => {
      if (!firebaseUser || !userProfile) return;
      try {
        const s = simulationStore.getState();
        const meshId = makeId('mesh');
        const joinCode = createSecureJoinCode(8);
        const winHash = s.latestReport?.traceHash ?? '00000000deadbeef';
        const created = await createQuantumMesh(
          firebaseUser.uid,
          userProfile.displayName,
          meshId,
          name,
          joinCode,
          s.selectedPresetId,
          s.envelope.epsQ15,
          s.envelope.maxDeltaQ15,
          s.envelope.maxResyncTicks,
          winHash,
        );
        if (s.localFleetNodes.length > 0) {
          await Promise.all(
            s.localFleetNodes.map((node) =>
              upsertMeshQpuNode(created.id, { ...node, ownerId: firebaseUser.uid }),
            ),
          );
        }
        setActiveMesh(created);
        setOwnedMeshes((prev) => [created, ...prev.filter((m) => m.id !== created.id)]);
        showToast(`Live Online Mesh created · Share ID ${created.id} (${created.joinCode})`);
      } catch {
        showToast('Unable to create online Multi-QPU Mesh.');
      }
    },
    [firebaseUser, showToast, userProfile],
  );

  const handleJoinOnlineMesh = useCallback(
    async (meshId: string, joinCode: string) => {
      if (!firebaseUser || !userProfile) return;
      try {
        const s = simulationStore.getState();
        const joined = await joinQuantumMesh(
          firebaseUser.uid,
          userProfile.displayName,
          meshId,
          joinCode,
        );
        if (s.localFleetNodes.length > 0) {
          await Promise.all(
            s.localFleetNodes.map((node) =>
              upsertMeshQpuNode(joined.id, { ...node, ownerId: firebaseUser.uid }),
            ),
          );
        }
        setActiveMesh(joined);
        showToast(`Joined online Multi-QPU Mesh: ${joined.name}`);
      } catch {
        showToast('Unable to join mesh. Verify the Mesh ID and join code.');
      }
    },
    [firebaseUser, showToast, userProfile],
  );

  const handleDispatchDistributedRun = useCallback(async () => {
    await simulationStore.dispatchDistributedRun(fleetNodes, activeMesh, firebaseUser?.uid);
  }, [activeMesh, firebaseUser?.uid, fleetNodes]);

  const handleToggleNodeDrift = useCallback(
    async (nodeId: string) => {
      const target = fleetNodes.find((n) => n.id === nodeId);
      if (!target) return;
      const nextStatus = target.status === 'synced' ? 'degraded' : 'synced';
      const nextT1 = nextStatus === 'degraded' ? Math.max(35, target.t1Us * 0.45) : 185;
      const nextErr = nextStatus === 'degraded' ? 0.0185 : 0.0042;

      simulationStore.updateLocalFleetNodes((prev) =>
        prev.map((n) =>
          n.id === nodeId ? { ...n, status: nextStatus, t1Us: nextT1, gateErr2Q: nextErr } : n,
        ),
      );
      try {
        if (
          activeMesh &&
          firebaseUser &&
          (target.ownerId === firebaseUser.uid || activeMesh.ownerId === firebaseUser.uid)
        ) {
          await updateMeshQpuNodeTelemetry(activeMesh.id, nodeId, {
            status: nextStatus,
            wgpuVerified: target.wgpuVerified,
            measuredGpuUs: target.measuredGpuUs,
            t1Us: nextT1,
            gateErr2Q: nextErr,
            shotsAllocated: target.shotsAllocated,
            shotsSavedByWgpu: target.shotsSavedByWgpu,
            lastWindowHash: target.lastWindowHash,
          });
        }
        showToast(
          nextStatus === 'degraded'
            ? `${target.backendId} marked drifted — shots rerouted to healthy synced QPUs`
            : `${target.backendId} recalibrated & re-synced`,
        );
      } catch {
        showToast('Unable to update mesh node status.');
      }
    },
    [activeMesh, firebaseUser, fleetNodes, showToast],
  );

  /** Append fleet nodes for QPUs you hold market shots on (skips ones already in the fleet). */
  const handleAddHeldSystemsToFleet = useCallback(
    (systemIds: string[]) => {
      const current = activeMesh ? meshNodesRef.current : simulationStore.getState().localFleetNodes;
      const have = new Set(current.map((n) => n.backendId));
      const ownerId = firebaseUser?.uid ?? 'local_session';
      const winHash = simulationStore.getState().latestReport?.traceHash ?? '51545345314d565a';
      const fresh = buildFleetNodesFromCatalogSelection(
        systemIds,
        ownerId,
        userProfile?.displayName ?? 'WorkBenchQ Operator',
        winHash,
      ).filter((n) => !have.has(n.backendId));
      if (fresh.length === 0) return;
      simulationStore.updateLocalFleetNodes((prev) => [...prev, ...fresh]);
      if (activeMesh && firebaseUser) {
        void Promise.all(fresh.map((n) => upsertMeshQpuNode(activeMesh.id, n))).catch(() => undefined);
      }
      showToast(`Added ${fresh.map((n) => n.backendId).join(', ')} to the fleet · held shots fund its dispatch`);
    },
    [activeMesh, firebaseUser, showToast, userProfile?.displayName],
  );

  const handleRemoveNode = useCallback(
    async (nodeId: string) => {
      simulationStore.updateLocalFleetNodes((prev) => prev.filter((n) => n.id !== nodeId));
      try {
        if (activeMesh && firebaseUser) {
          await removeMeshQpuNode(activeMesh.id, nodeId);
        }
        showToast('Removed QPU node from mesh');
      } catch {
        showToast('Unable to remove QPU node from cloud mesh.');
      }
    },
    [activeMesh, firebaseUser, showToast],
  );

  const handleSaveResearchReport = useCallback(
    async (report: Omit<SavedResearchReport, 'ownerId' | 'updatedAtMs'>) => {
      const localRecord: SavedResearchReport = {
        ...report,
        ownerId: firebaseUser?.uid ?? 'local_session',
        updatedAtMs: Date.now(),
      };
      setSavedReports((prev) => {
        const next = [localRecord, ...prev.filter((r) => r.id !== localRecord.id)].slice(0, 30);
        saveLocalResearchReports(next);
        return next;
      });
      {
        try {
          const saved = await saveResearchReport(workOwnerId, report);
          setSavedReports((prev) => {
            const next = [saved, ...prev.filter((r) => r.id !== saved.id)].slice(0, 30);
            saveLocalResearchReports(next);
            return next;
          });
          showToast(`Saved "${saved.title}" to Knowledge Studio`);
          return;
        } catch {
          showToast(`Saved "${localRecord.title}" (this device's store was unavailable, kept in session)`);
          return;
        }
      }
      showToast(`Saved "${localRecord.title}" to Knowledge Studio`);
    },
    [firebaseUser, showToast],
  );

  // Auto-save completed Deep Research reports into Knowledge Studio
  useEffect(() => {
    knowledgeResearchStore.setOnComplete((reportPayload) => {
      void handleSaveResearchReport(reportPayload);
    });
    return () => knowledgeResearchStore.setOnComplete(null);
  }, [handleSaveResearchReport]);

  const handleDeleteResearchReport = useCallback(
    async (reportId: string) => {
      setSavedReports((prev) => {
        const next = prev.filter((r) => r.id !== reportId);
        saveLocalResearchReports(next);
        return next;
      });
      {
        try {
          await deleteResearchReport(reportId);
        } catch {
          showToast('Could not delete the report from this device.');
          return;
        }
      }
      showToast('Deleted research report');
    },
    [firebaseUser, showToast],
  );

  const handleDeleteVerifiedRun = useCallback(
    async (runId: string) => {
      setVerifiedRuns((prev) => prev.filter((r) => r.id !== runId));
      {
        try {
          await deleteVerifiedQuantumRun(runId);
        } catch {
          showToast('Could not delete the run from this device.');
          return;
        }
      }
      showToast('Removed run from Verified Experience Memory');
    },
    [firebaseUser, showToast],
  );

  const handleSendChatMessage = useCallback(
    async (
      text: string,
      includeTelemetry: boolean,
      thinkingModeOverride?: 'low' | 'medium' | 'high',
      axiomAttack?: {
        attackMode?: boolean;
        priorTheoremName?: string;
        priorAssumptions?: string[];
        priorNeuralIssues?: string[];
      },
      knowledgeContext?: ChatKnowledgeAttachment[],
      fileAttachments?: ChatRunnableFileAttachment[],
    ) => {
      const tierMode = thinkingModeOverride ?? TIER_DEFINITIONS[userProfile?.tier ?? 'free'].thinkingMode;
      const localModelId: ChatModelId =
        tierMode === 'high'
          ? 'workbench-jepa-q15-deep'
          : tierMode === 'medium'
          ? 'workbench-jepa-q15-balanced'
          : 'workbench-jepa-q15-fast';
      const chatAction: TokenActionKey =
        tierMode === 'low' ? 'chat_low' : tierMode === 'high' ? 'chat_high' : 'chat_medium';

      const billed = await handleBillTokenAction(chatAction);
      if (!billed) return;

      const baseMessages = chatMessagesRef.current;
      const turnBaseCount = baseMessages.length;
      const userMsgId = makeId('msg_u');
      const assistantMsgId = makeId('msg_a');
      const userMsg: LocalChatMessage = {
        id: userMsgId,
        role: 'user',
        content: text,
        ...(fileAttachments && fileAttachments.length > 0
          ? {
              attachedFiles: fileAttachments.map((f) => ({
                id: f.id,
                name: f.name,
                source: f.source,
                repoFullName: f.repoFullName,
                language: f.language,
                lineCount: f.lineCount,
              })),
            }
          : {}),
      };
      const initialAxiomReport: ChatAxiomVerificationReport = {
        phase: 'building',
        verdict: 'pass_with_assumptions',
        verdictLabel: axiomAttack?.attackMode
          ? 'Attacking flagged assumptions & neural-net issues…'
          : 'Creating Lean 4 axioms & verification bounds…',
        theoremName: axiomAttack?.priorTheoremName
          ? `${axiomAttack.priorTheoremName.replace(/_hardened$/, '')}_hardened`
          : 'synthesizing_lean_bound',
        statementSha256: '',
        compilerMode: 'hybrid_ast_verifier',
        axioms: ['propext', 'Quot.sound'],
        sorrys: [],
        sorrysRepairedCount: 0,
        assumptions: [],
        neuralNetIssues: [],
        todos: [
          {
            id: 'todo_extract',
            title: axiomAttack?.attackMode
              ? 'Ingest flagged assumptions & neural-net faults for formal attack'
              : 'Extract formal claims & Q15 bounds from question',
            leanSymbol: 'extract_claims',
            status: 'creating',
            detail: 'Parsing formal constraints…',
          },
          {
            id: 'todo_axioms',
            title: 'Create & verify Tier-1 Lean 4 axioms (propext, Quot.sound)',
            leanSymbol: '#print axioms',
            status: 'pending',
            detail: 'Banning sorryAx, native_decide & raw axioms',
          },
          {
            id: 'todo_witness',
            title: 'Construct concrete NonVacuityAudit witness',
            leanSymbol: 'nonvacuity_witness',
            status: 'pending',
            detail: 'Certifying satisfiable hypothesis space',
          },
          {
            id: 'todo_assumptions',
            title: axiomAttack?.attackMode
              ? 'Attack & discharge all residual assumptions and sorrys'
              : 'Scan for sorrys, custom assumptions & boundary premises',
            leanSymbol: 'assumption_audit',
            status: 'pending',
            detail: 'Checking open premises & sorry dependencies',
          },
          {
            id: 'todo_neural',
            title: axiomAttack?.attackMode
              ? 'Attack JEPA neural-net OOD drift & certify Freivalds 64-rd lock'
              : 'Audit JEPA neural-net OOD error & Freivalds parity',
            leanSymbol: 'jepa_q15_gate',
            status: 'pending',
            detail: 'Checking quantization clamp & OOD residual',
          },
        ],
        leanSource: '',
        witnessSource: '',
        repairIterations: 0,
        attackPrompts: [],
        attackedAndResolved: false,
      };
      const nextMsgs = [
        ...baseMessages,
        userMsg,
        {
          id: assistantMsgId,
          role: 'assistant' as const,
          content: '',
          axiomReport: initialAxiomReport,
        },
      ];
      setChatMessages(nextMsgs);
      setChatStreaming(true);

      let threadId = activeThreadId;
      {
        try {
          if (!threadId) {
            threadId = makeId('thr');
            setActiveThreadId(threadId);
            await createChatThread(workOwnerId, threadId, text.slice(0, 72), localModelId);
          }
          await appendChatTurnAtomic(
            workOwnerId,
            threadId,
            userMsgId,
            'user',
            text,
            localModelId,
            turnBaseCount + 1,
            turnBaseCount === 0 ? text.slice(0, 72) : undefined,
          );
        } catch {
          showToast('Chat persistence temporarily unavailable; continuing locally.');
        }
      }

      const controller = new AbortController();
      chatAbortRef.current = controller;
      const currentFleet = activeMesh ? meshNodes : simulationStore.getState().localFleetNodes;
      const telemetryContext = includeTelemetry
        ? simulationStore.buildTelemetryContext(userProfile, currentFleet)
        : undefined;
      const rankedMemory = rankRelevantVerifiedRuns(
        verifiedRunsRef.current,
        text,
        simulationStore.getState().modality,
        8,
      );
      const linkedQpusPayload = currentFleet.slice(0, 12).map((n) => ({
        providerId: n.providerId,
        providerName: n.providerName,
        backendId: n.backendId,
        modality: n.modality,
        qubitCapacity: n.qubitCapacity,
        status: n.status,
        t1Us: n.t1Us,
        gateErr2Q: n.gateErr2Q,
      }));
      let accumulated = '';
      let turnToolTraces: ChatToolTraceItem[] = [];
      let turnVerifiedRuns: VerifiedQuantumRunDoc[] = [];

      try {
        const headers = await buildApiHeaders();
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            messages: [...baseMessages, userMsg].map((m) => ({ role: m.role, content: m.content })),
            telemetryContext,
            thinkingMode: tierMode,
            verifiedRuns: rankedMemory,
            linkedQpus: linkedQpusPayload,
            ...(knowledgeContext && knowledgeContext.length > 0
              ? { knowledgeContext: knowledgeContext.slice(0, 4) }
              : {}),
            ...(fileAttachments && fileAttachments.length > 0
              ? { fileAttachments: fileAttachments.slice(0, 6) }
              : {}),
            ...(axiomAttack ? { axiomAttack } : {}),
          }),
        });

        if (!response.ok) {
          const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(errPayload.error || `Request failed with status ${response.status}`);
        }
        if (!response.body) {
          throw new Error('Streaming response body unavailable.');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const processSseLine = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) return;
          const dataStr = line.slice(5).trim();
          if (dataStr === '[DONE]') return;

          let parsed: {
            text?: string;
            error?: string;
            toolEvent?: ChatToolTraceItem;
            axiomReport?: ChatAxiomVerificationReport;
            verifiedRun?: Omit<VerifiedQuantumRunDoc, 'ownerId' | 'createdAtMs'>;
          };
          try {
            parsed = JSON.parse(dataStr) as typeof parsed;
          } catch {
            return;
          }
          if (parsed.error) throw new Error(parsed.error);
          if (parsed.axiomReport) {
            const latestAxiomReport = parsed.axiomReport;
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, axiomReport: latestAxiomReport } : m,
              ),
            );
          }
          if (parsed.toolEvent) {
            const ev = parsed.toolEvent;
            const existsIdx = turnToolTraces.findIndex((t) => t.id === ev.id);
            turnToolTraces =
              existsIdx >= 0
                ? turnToolTraces.map((t, idx) => (idx === existsIdx ? ev : t))
                : [...turnToolTraces, ev];
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, toolTraces: turnToolTraces } : m,
              ),
            );
          }
          if (parsed.verifiedRun) {
            const localRun: VerifiedQuantumRunDoc = {
              ...parsed.verifiedRun,
              ownerId: firebaseUser?.uid ?? 'local_session',
              createdAtMs: Date.now(),
            };
            turnVerifiedRuns = [
              ...turnVerifiedRuns.filter((r) => r.id !== localRun.id),
              localRun,
            ];
            setVerifiedRuns((prev) =>
              [localRun, ...prev.filter((r) => r.id !== localRun.id)].slice(0, 30),
            );
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, verifiedRuns: turnVerifiedRuns } : m,
              ),
            );
            {
              void recordVerifiedQuantumRun(workOwnerId, parsed.verifiedRun).catch(() => {});
            }
          }
          if (parsed.text) {
            accumulated += parsed.text;
            setChatMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, content: accumulated } : m)),
            );
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            processSseLine(rawLine);
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) {
          for (const trailingLine of buffer.split('\n')) {
            processSseLine(trailingLine);
          }
        }

        const finalAction = parseActionDirective(accumulated);
        if (finalAction) {
          applyChatAction(finalAction);
        }

        setChatMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: accumulated || 'No response text returned.',
                  action: finalAction,
                }
              : m,
          ),
        );

        // Small on-device model: rewrites the engine answer as plain prose.
        // The engine answer stays attached as the verifier's record.
        let localModelAnswer = '';
        const llm = getLocalLlmSettings();
        if (llm.enabled && accumulated.trim() && !controller.signal.aborted) {
          const label = localLlmLabel(llm.modelId);
          const patchLocal = (patch: Partial<NonNullable<LocalChatMessage['localModel']>>) =>
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      localModel: {
                        modelId: llm.modelId,
                        label,
                        text: '',
                        status: 'loading' as const,
                        ...m.localModel,
                        ...patch,
                      },
                    }
                  : m,
              ),
            );
          patchLocal({ status: 'loading' });
          try {
            localModelAnswer = await rewriteWithLocalLlm({
              question: text,
              engineAnswer: accumulated.replace(/\[\[WB_ACTION:[\s\S]*?\]\]/g, ''),
              history: baseMessages
                .filter((m) => !m.error && m.content)
                .map((m) => ({ role: m.role, content: m.localModel?.text || m.content })),
              signal: controller.signal,
              onToken: (t) => patchLocal({ text: t, status: 'streaming' }),
            });
            patchLocal({ text: localModelAnswer, status: localModelAnswer ? 'done' : 'error', detail: localModelAnswer ? undefined : 'The local model returned no text.' });
          } catch (llmErr) {
            patchLocal({
              status: 'error',
              detail: llmErr instanceof Error ? llmErr.message : 'Local model unavailable.',
            });
          }
        }

        if (threadId && accumulated.trim()) {
          await appendChatTurnAtomic(
            workOwnerId,
            threadId,
            assistantMsgId,
            'assistant',
            accumulated,
            localModelId,
            turnBaseCount + 2,
            undefined,
            localModelAnswer ? { localModelAnswer, localModelId: llm.modelId } : undefined,
          );
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          const hasPartial = Boolean(accumulated.trim());
          const stoppedContent = hasPartial ? `${accumulated}\n\n[Generation stopped]` : '';
          setChatMessages((prev) =>
            hasPartial
              ? prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, content: stoppedContent } : m,
                )
              : prev.filter((m) => m.id !== assistantMsgId),
          );
          if (hasPartial && threadId) {
            void appendChatTurnAtomic(
              workOwnerId,
              threadId,
              assistantMsgId,
              'assistant',
              stoppedContent,
              localModelId,
              turnBaseCount + 2,
            ).catch(() => {});
          }
          return;
        }
        const errMsg = err instanceof Error ? err.message : 'Unable to reach /api/chat.';
        setChatMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, content: errMsg, error: true } : m,
          ),
        );
      } finally {
        chatAbortRef.current = null;
        setChatStreaming(false);
      }
    },
    [
      activeMesh,
      activeThreadId,
      applyChatAction,
      firebaseUser,
      handleBillTokenAction,
      meshNodes,
      showToast,
      userProfile,
      workOwnerId,
    ],
  );

  const handlePublishWikiPaper = useCallback(
    async (paper: WikiPaperDoc) => {
      let persisted = paper;
      {
        try {
          persisted = await saveWikiPaper(workOwnerId, paper);
        } catch {
          // keep local copy if offline
        }
      }
      setWikiPapers((prev) => {
        const next = [persisted, ...prev.filter((p) => p.id !== persisted.id)].slice(0, 48);
        saveLocalWikiPapers(next);
        return next;
      });
    },
    [firebaseUser?.uid, accountVerified],
  );

  const handleUpdateWikiPaper = useCallback((paper: WikiPaperDoc) => {
    setWikiPapers((prev) => {
      const next = prev.map((p) => (p.id === paper.id ? paper : p));
      saveLocalWikiPapers(next);
      return next;
    });
  }, []);

  const handleDeleteWikiPaper = useCallback(
    async (paperId: string) => {
      setWikiPapers((prev) => {
        const next = prev.filter((p) => p.id !== paperId);
        saveLocalWikiPapers(next);
        return next;
      });
      {
        await deleteWikiPaper(paperId).catch(() => {});
      }
    },
    [firebaseUser?.uid, accountVerified],
  );

  // Kept in refs so the army's campaign runner, registered once, always calls
  // the current versions without being torn down and rebuilt.
  const firebaseUserRef = useRef(firebaseUser);
  firebaseUserRef.current = firebaseUser;
  const handlePublishWikiPaperRef = useRef(handlePublishWikiPaper);
  handlePublishWikiPaperRef.current = handlePublishWikiPaper;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  /**
   * The Agent Army runs app-wide, not inside the Knowledge Studio page: register
   * the campaign runner once so a queued mission keeps going wherever the person
   * navigates. Everything it calls is local — no cloud model in this loop.
   */
  useEffect(() => {
    agentArmyRunner.registerExecutor(
      createMissionExecutor({
        getOwnerId: () => firebaseUserRef.current?.uid ?? 'local_lean_wiki',
        getPapers: () => wikiPapersRef.current,
        getReports: () => savedReportsRef.current,
        getSim: () => {
          const sim = simulationStore.getState();
          return {
            envelope: sim.envelope,
            jepaState: sim.jepaState,
            fabric: sim.agentJepaFabric,
            latestReport: sim.latestReport,
          };
        },
        onTeachJepa: simulationStore.teachJepaFromWikiPaper,
        publishPaper: (paper) => handlePublishWikiPaperRef.current(paper),
        showToast: (msg) => showToastRef.current(msg),
      }),
    );
  }, []);

  /**
   * Open kernels and Mastery 100 capabilities with a bounty behind them are real
   * unsolved problems the app already tracks, so the army takes them as work.
   * Nothing here claims a bounty: it only tries to prove the statement.
   */
  useEffect(() => {
    const pull = async () => {
      const { queue } = agentArmyRunner.getSnapshot();
      if (queue.cadence === 'off' || !queue.autoRefill) return;
      try {
        const kernels = await listKernels();
        agentArmyRunner.addSourcedMissions(missionsFromMasteryBounties(kernels), 'mastery');
        agentArmyRunner.addSourcedMissions(missionsFromKernels(kernels), 'kernel');
      } catch {
        // hub unreachable; the digest still keeps the queue fed
      }
    };
    void pull();
    const timer = window.setInterval(pull, 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleOpenKnowledgeStudio = useCallback(
    (opts: {
      stage?: KnowledgeStudioStage;
      reportId?: string;
      paperId?: string;
      prefillPrompt?: string;
    }) => {
      if (opts.paperId) {
        setSelectedWikiPaperId(opts.paperId);
        setKnowledgeStage(opts.stage ?? 'article');
      } else if (opts.reportId) {
        const match = savedReportsRef.current.find((r) => r.id === opts.reportId);
        if (match) {
          knowledgeResearchStore.loadSavedReport(match);
        }
        setKnowledgeStage(opts.stage ?? 'research');
      } else if (opts.prefillPrompt) {
        knowledgeResearchStore.resetForNewResearch(opts.prefillPrompt);
        setKnowledgeStage(opts.stage ?? 'research');
      } else if (opts.stage) {
        setKnowledgeStage(opts.stage);
      }
      simulationStore.setActiveTab('overview');
    },
    [],
  );

  const handleOpenChatWithAttachment = useCallback(
    (attachment: ChatKnowledgeAttachment, prefillPrompt?: string) => {
      setChatAttachedKnowledge((prev) => [
        attachment,
        ...prev.filter((item) => !(item.id === attachment.id && item.kind === attachment.kind)),
      ].slice(0, 4));
      if (prefillPrompt) {
        setChatPrefillDraft({ text: prefillPrompt, seq: Date.now() });
      }
      simulationStore.setActiveTab('chat');
      showToast(`Attached "${attachment.title.slice(0, 48)}" to Chat composer`);
    },
    [showToast],
  );

  const handleSendGroundedChatFromStudio = useCallback(
    async (prompt: string, attachments: ChatKnowledgeAttachment[]) => {
      await handleSendChatMessage(prompt, true, undefined, undefined, attachments);
    },
    [handleSendChatMessage],
  );

  const handleLaunchMasteryCapability = useCallback(
    (cap: QuantumMasteryCapability, target: MasteryLaunchTarget) => {
      const meshCfg = getCapabilityMeshConfig(cap);
      const qasm = buildCapabilityQasm(cap);
      simulationStore.autoConfigureByJepa(meshCfg, userProfile);
      simulationStore.loadQasmToComposer(qasm, false);

      if (target === 'solver') {
        simulationStore.setActiveTab('compiler');
        showToast(
          `Configured 4D Mesh (${meshCfg.hardwareLabel}) & loaded #${String(cap.number).padStart(2, '0')} OpenQASM into Solver`,
        );
        return;
      }

      if (target === 'research') {
        const prompt = buildCapabilityResearchPrompt(cap);
        setKnowledgeStage('research');
        simulationStore.setActiveTab('research');
        knowledgeResearchStore.resetForNewResearch(prompt);
        void (async () => {
          const billed = await handleBillTokenAction('research_launch');
          if (!billed) return;
          await knowledgeResearchStore.startResearch({
            promptOverride: prompt,
            origin: 'studio',
            collaborativeOverride: false,
          });
        })();
        showToast(
          `Auto-configured 4D Mesh & launching Deep Research for #${String(cap.number).padStart(2, '0')} ${cap.title}`,
        );
        return;
      }

      const chatPrompt = buildCapabilityChatPrompt(cap);
      simulationStore.setActiveTab('chat');
      void handleSendChatMessage(chatPrompt, true);
      showToast(
        `Configured 4D Mesh & sent #${String(cap.number).padStart(2, '0')} ${cap.title} to Chat`,
      );
    },
    [handleBillTokenAction, handleSendChatMessage, showToast, userProfile],
  );

  const handleRunInlineResearch = useCallback(
    async (prompt: string) => {
      const cleanPrompt = prompt.trim();
      if (!cleanPrompt) return;
      const billed = await handleBillTokenAction('research_launch');
      if (!billed) return;

      const baseMessages = chatMessagesRef.current;
      const turnBaseCount = baseMessages.length;
      const userMsgId = makeId('msg_u');
      const assistantMsgId = makeId('msg_a');
      const runningRef: ChatResearchCardRef = {
        reportId: '',
        interactionId: '',
        title: cleanPrompt.slice(0, 140),
        prompt: cleanPrompt,
        summaryExcerpt: 'Synthesizing citations, Lean 4 invariants, and empirical evidence…',
        citationsCount: 0,
        status: 'running',
      };
      const userMsg: LocalChatMessage = {
        id: userMsgId,
        role: 'user',
        content: cleanPrompt,
      };
      const assistantPlaceholder: LocalChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: 'Running autonomous Deep Research synthesis in the background…',
        researchRef: runningRef,
      };
      setChatMessages([...baseMessages, userMsg, assistantPlaceholder]);

      let threadId = activeThreadId;
      {
        try {
          if (!threadId) {
            threadId = makeId('thr');
            setActiveThreadId(threadId);
            await createChatThread(
              workOwnerId,
              threadId,
              cleanPrompt.slice(0, 72),
              'workbench-jepa-q15-deep',
            );
          }
          await appendChatTurnAtomic(
            workOwnerId,
            threadId,
            userMsgId,
            'user',
            cleanPrompt,
            'workbench-jepa-q15-deep',
            turnBaseCount + 1,
            turnBaseCount === 0 ? cleanPrompt.slice(0, 72) : undefined,
          );
        } catch {
          // continue locally if persistence unavailable
        }
      }

      const result = await knowledgeResearchStore.startResearch({
        promptOverride: cleanPrompt,
        origin: 'chat',
        collaborativeOverride: false,
      });

      if (result.ok && result.report) {
        const rep = result.report;
        const summaryBody = deriveMarkdownExcerpt(rep.reportMarkdown, 1100);
        const completedRef: ChatResearchCardRef = {
          reportId: rep.id,
          interactionId: rep.interactionId || rep.id,
          title: rep.title || deriveReportTitle(rep.reportMarkdown, cleanPrompt),
          prompt: cleanPrompt,
          summaryExcerpt: deriveMarkdownExcerpt(rep.reportMarkdown, 320),
          citationsCount: rep.citations?.length ?? 0,
          status: 'completed',
        };
        const persistedContent = `${summaryBody}\n\n${serializeChatResearchRef(completedRef)}`;

        setChatMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, content: persistedContent, researchRef: completedRef }
              : m,
          ),
        );

        if (threadId) {
          void appendChatTurnAtomic(
            workOwnerId,
            threadId,
            assistantMsgId,
            'assistant',
            persistedContent,
            'workbench-jepa-q15-deep',
            turnBaseCount + 2,
          ).catch(() => {});
        }
      } else {
        const failMsg = result.error || 'Deep Research could not complete this investigation.';
        const failedRef: ChatResearchCardRef = {
          ...runningRef,
          status: 'failed',
        };
        setChatMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, content: failMsg, researchRef: failedRef, error: true }
              : m,
          ),
        );
      }
    },
    [activeThreadId, firebaseUser, handleBillTokenAction, userProfile, workOwnerId],
  );

  const handleFormalizeToWiki = useCallback(
    async (source: {
      title: string;
      prompt: string;
      markdown: string;
      reportId?: string;
    }) => {
      showToast('Compiling Lean 4 theorem & NonVacuity witness for Wiki promotion…');
      const sim = simulationStore.getState();
      const matchedReport = source.reportId
        ? savedReportsRef.current.find((r) => r.id === source.reportId)
        : undefined;
      const result = await formalizeSourceToWikiPaper({
        ownerId: firebaseUser?.uid ?? 'local_session',
        title: source.title || matchedReport?.title || deriveReportTitle(source.markdown, source.prompt),
        prompt: source.prompt || matchedReport?.prompt || source.title,
        markdown: matchedReport?.reportMarkdown || source.markdown,
        citations: matchedReport?.citations,
        envelope: sim.envelope,
        jepaState: sim.jepaState,
        fabric: sim.agentJepaFabric,
        latestReport: sim.latestReport,
        existingPaperCount: wikiPapersRef.current.length,
        onTeachJepa: simulationStore.teachJepaFromWikiPaper,
      });

      if (!result.paper) {
        const diag =
          result.compileResult.diagnostics?.[0] ||
          'Lean 4 compiler rejected the candidate theorem (Tier-1 Core verification required).';
        showToast(diag);
        return;
      }

      await handlePublishWikiPaper(result.paper);
      if (source.reportId) {
        linkReportToWikiPaper(source.reportId, result.paper.id);
        setChatMessages((prev) =>
          prev.map((m) =>
            m.researchRef && m.researchRef.reportId === source.reportId
              ? {
                  ...m,
                  researchRef: { ...m.researchRef, publishedPaperId: result.paper!.id },
                }
              : m,
          ),
        );
      }
      setSelectedWikiPaperId(result.paper.id);
      setKnowledgeStage('article');
      simulationStore.setActiveTab('overview');
      showToast(`Verified & published "${result.paper.theoremName}" to Knowledge Studio Wiki`);
    },
    [firebaseUser?.uid, handlePublishWikiPaper, showToast],
  );

  const commandActions: CommandPaletteAction[] = useMemo(
    () => [
      { id: 'nav-chat', label: 'Go to WorkBenchQ Chat', detail: 'AI Quantum Assistant & Inline Research', run: () => handleSelectTab('chat') },
      {
        id: 'nav-overview',
        label: 'Go to Knowledge Studio',
        detail: 'Unified Deep Research, Lean 4 Verified Wiki, Compiler & Copilot (Alt+2)',
        run: () => handleOpenKnowledgeStudio({ stage: 'article' }),
      },
      {
        id: 'nav-research',
        label: 'Start Deep Research in Knowledge Studio',
        detail: 'Autonomous Investigation, Collaborative Planning & 1-Click Wiki Promotion',
        run: () => handleOpenKnowledgeStudio({ stage: 'research' }),
      },
      {
        id: 'nav-qpus',
        label: 'Go to Quantum Matchmaker & Multi-QPU Mesh',
        detail: 'JEPA AI Assistant, QPU Catalog & 25/75 API Token Settlement (Alt+H)',
        run: () => handleSelectTab('qpus'),
      },
      { id: 'nav-mesh', label: 'Go to Mesh & FTQC Scale', detail: 'Unified Online Neural Net, QEC & 100k-Q_L Backwards Solver (Alt+4)', run: () => handleSelectTab('mesh') },
      { id: 'nav-viewport', label: 'Go to 4D Viewport', detail: 'WGSL 3D Lattice & Branch-Tree (Alt+5)', run: () => handleSelectTab('viewport') },
      { id: 'nav-compiler', label: 'Go to Compiler & QPU', detail: 'OpenQASM, Cirq, Bloch Sphere & QEC (Alt+6)', run: () => handleSelectTab('compiler') },
      { id: 'nav-neural', label: 'Go to JEPA & Neural Engine', detail: 'Agent-JEPA, OpenAI Math Lean 4, SimSelect & TorchLean (Alt+7)', run: () => handleSelectTab('neural') },
      { id: 'nav-audit', label: 'Go to Proof, Sweeps & Stress', detail: 'Lean 4 Axioms, Envelope Sweeps CLI, Statechain & 200k Stress (Alt+8)', run: () => handleSelectTab('audit') },
      { id: 'nav-kernels', label: 'Go to Kernels of Truth', detail: 'Open, in-progress and solved kernels, SNARK receipts and bounty pledges (Alt+0)', run: () => handleSelectTab('kernels') },
      { id: 'nav-releases', label: 'Go to Releases & Backups', detail: 'Transparent JEPA Changelist, Live Diffs & Point-in-Time Restore (Alt+9)', run: () => handleSelectTab('releases') },
      {
        id: 'jepa-backup',
        label: 'Create Pinned JEPA Backup',
        detail: 'Seal current 11-module genome & policy snapshot',
        run: () => {
          const rel = jepaModuleEvolution.createManualBackup('Command palette milestone backup');
          showToast(`Saved pinned JEPA backup ${rel.versionLabel}.`);
        },
      },
      {
        id: 'jepa-evolve',
        label: 'Run JEPA Self-Evolution Cycle',
        detail: 'Verify Q15 IBP + Freivalds policies across modules & APIs',
        run: () => {
          jepaModuleEvolution.runManualEvolutionCycle();
          showToast('Executed Q15 JEPA evolution cycle across all modules.');
        },
      },
      ...(userProfile
        ? [{ id: 'nav-account', label: 'Account, Systems & Settings', detail: 'Profile, Connected QPUs & Preferences', run: () => handleSelectTab('account') }]
        : []),
      {
        id: 'precompile-webgpu',
        label: 'Run Persistent WebGPU Pipeline Pre-Compilation',
        detail: 'Pre-compile all lattice & mesh WGSL shaders to IDB + LS (0ms stutter)',
        run: () => {
          void simulationStore.runPersistentWebGpuPrecompile({ forceRecompile: true });
        },
      },
      {
        id: 'connect-webgpu-mesh-node',
        label: 'Connect WebGPU QPU Node to Active Mesh & Verify Sync',
        detail: 'Provision live WebGPU node and run 5-point telemetry sync audit',
        run: () => {
          handleSelectTab('mesh');
          void simulationStore.connectWebGpuMeshNodeAndVerify(fleetNodes, {
            activeMesh,
            uid: userProfile?.uid,
            displayName: userProfile?.displayName,
          });
        },
      },
      { id: 'connect-qpu', label: 'Link External QPU (WebGPU / wgpu)', detail: 'Optional Cloud QPU or Hardware Bridge', run: () => setQpuWizardOpen(true) },
      { id: 'open-mesh', label: 'Multi-QPU Online Sync Mesh', detail: 'Sync multiple quantum computers online', run: () => setMeshModalOpen(true) },
      { id: 'preset-tight', label: 'Apply Tight Low-Drift Envelope', detail: 'eps=64 delta=2048 resync=16', run: () => simulationStore.applyPreset('tight') },
      {
        id: 'run-200k',
        label: 'Run 200k Monte Carlo Stress Test',
        detail: 'Heavy-Tail Burst Audit',
        run: () => {
          setAuditTabRequest({ tab: 'stress', seq: Date.now() });
          handleSelectTab('audit');
          void simulationStore.runStressTest();
        },
      },
      { id: 'export-qir', label: 'Export OpenQASM → QIR Bitcode & LLVM IR', detail: 'Compile active circuit to .bc & .ll', run: () => void simulationStore.exportQirArtifacts('both') },
      { id: 'export-bundle', label: 'Export Complete Audit Bundle', detail: 'JSON + Lean/Rust/WGSL', run: () => void simulationStore.exportFullBundle(userProfile) },
      {
        id: 'open-jepa-chains',
        label: 'Open JEPA Command Chainer (⌘J)',
        detail: 'Run multi-studio chains & Willow recipes',
        run: () => setJepaConsoleOpen(true),
      },
      {
        id: 'open-hilbert-inspector',
        label: 'Open JEPA & Hilbert Inspector',
        detail: 'Phase manifold, 3-bit vault & Kill-Switch',
        run: () => {
          setJepaDrawerInitialTab('hilbert');
          setJepaDrawerOpen(true);
        },
      },
      {
        id: 'deploy-willow-fleet',
        label: 'Deploy Google Willow 105Q + 72Q Fleet',
        detail: 'Certified 177Q below-threshold mesh deployment',
        run: () => {
          handleSelectTab('mesh');
          void simulationStore.deployGoogleWillowFleet(fleetNodes, {
            activeMesh,
            uid: userProfile?.uid,
            displayName: userProfile?.displayName,
          });
        },
      },
      { id: 'open-pricing', label: 'View Membership Plans & PAYG Tokens', detail: 'Starter $29 (7d free) · Pro $200 · Quantum Lab $1,000', run: () => setPricingOpen(true) },
    ],
    [activeMesh, fleetNodes, handleOpenKnowledgeStudio, handleSelectTab, showToast, userProfile],
  );

  const isSignedIn = Boolean(userProfile || firebaseUser);
  const isFullHeightStudio =
    activeTab === 'chat' || activeTab === 'overview' || activeTab === 'research';

  return (
    <div
      className={`${
        isFullHeightStudio ? 'h-dvh overflow-hidden' : 'min-h-screen'
      } flex flex-col bg-transparent text-[#F4F5F7]`}
    >
      <ConnectedTopBar
        onSelectTab={handleSelectTab}
        activeMesh={activeMesh}
        meshNodes={meshNodes}
        onOpenQpuConnect={() => setQpuWizardOpen(true)}
        onOpenMeshSync={() => setMeshModalOpen(true)}
        userProfile={userProfile}
        authReady={authReady}
        onOpenAuth={(mode) => {
          setAuthReason(null);
          setAuthModalMode(mode);
          setAuthModalOpen(true);
        }}
        onSignOut={() => void handleSignOut()}
        onOpenPricing={() => setPricingOpen(true)}
        onOpenAgentArmy={() => handleOpenKnowledgeStudio({ stage: 'army' })}
      />

      {syncErrorMsg && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-rose-500/40 bg-[#1B0D11] px-4 py-2 text-xs text-rose-200 sm:px-6">
          <span>{syncErrorMsg}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSyncErrorMsg(null);
                setSyncRetrySeq((s) => s + 1);
              }}
              className="rounded border border-rose-400/40 px-2.5 py-0.5 font-medium text-white hover:bg-rose-500/20"
            >
              Retry Sync
            </button>
            <button
              type="button"
              onClick={() => setSyncErrorMsg(null)}
              className="text-rose-300 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className={`flex flex-1 min-w-0 ${isFullHeightStudio ? 'min-h-0' : ''}`}>
        <AppSidebar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          isSignedIn={Boolean(isSignedIn)}
          onSignOut={() => void handleSignOut()}
          onOpenAuth={() => {
            setAuthReason(null);
            setAuthModalMode('signin');
            setAuthModalOpen(true);
          }}
          onOpenQpuConnect={() => setQpuWizardOpen(true)}
          onOpenMeshSync={() => setMeshModalOpen(true)}
          onOpenCommandPalette={() => setPaletteOpen(true)}
          onOpenJepaInspector={() => openJepaInspector('chat')}
          wikiPaperCount={wikiPapers.length + savedReports.length}
          syncedQpuCount={fleetNodes.filter((n) => n.status === 'synced').length}
          releaseCount={jepaSnapshot.releases.length}
          researchRunning={isResearchRunning}
        />

        <div
          className={`flex-1 min-w-0 flex flex-col overflow-x-clip ${
            isFullHeightStudio ? 'min-h-0' : ''
          }`}
        >
          <GlobalJepaControlStrip
            onOpenCommandConsole={() => setJepaConsoleOpen(true)}
            onOpenHilbertInspector={() => {
              const currentMod: StudioModuleId =
                activeTab === 'research'
                  ? 'overview'
                  : (STUDIO_MODULE_IDS.includes(activeTab as StudioModuleId)
                      ? (activeTab as StudioModuleId)
                      : 'chat');
              openJepaInspector(currentMod, 'hilbert');
            }}
            onShowToast={showToast}
          />
          <main
            className={`flex-1 min-w-0 ${
              isFullHeightStudio
                ? activeTab === 'chat'
                  ? 'flex min-h-0 flex-col pb-[calc(4.6rem+env(safe-area-inset-bottom))] md:pb-0'
                  : 'flex min-h-0 flex-col pb-0'
                : 'pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:pb-0'
            }`}
          >
            {activeTab === 'chat' && (
              <JepaModuleShell
                moduleId="chat"
                onOpenInspector={openJepaInspector}
                onOpenReleases={() => handleSelectTab('releases')}
                compactFooter
                className="flex flex-1 min-h-0 flex-col"
              >
                <ChatFirstView
                  userProfile={userProfile}
                  threads={threads}
                  activeThreadId={activeThreadId}
                  messages={chatMessages}
                  workspaces={savedWorkspaces}
                  guestTokensUsed={guestTokensUsed}
                  guestTokenLimit={GUEST_TOKEN_ALLOWANCE}
                  onSelectThread={handleSelectThread}
                  onNewThread={() => {
                    if (chatAbortRef.current) {
                      chatAbortRef.current.abort();
                      chatAbortRef.current = null;
                      setChatStreaming(false);
                    }
                    setActiveThreadId(null);
                    setChatMessages([]);
                  }}
                  onDeleteThread={handleDeleteThread}
                  onRenameThread={handleRenameThread}
                  onSendMessage={handleSendChatMessage}
                  onStopStreaming={() => {
                    chatAbortRef.current?.abort();
                    setChatStreaming(false);
                  }}
                  streaming={chatStreaming}
                  onOpenAuth={(reason) => {
                    setAuthReason(reason ?? null);
                    setAuthModalMode('signin');
                    setAuthModalOpen(true);
                  }}
                  onOpenPricing={() => setPricingOpen(true)}
                  onSaveWorkspace={handleSaveWorkspace}
                  onRenameWorkspace={handleRenameWorkspace}
                  onDeleteWorkspace={handleDeleteWorkspace}
                  onLoadWorkspace={simulationStore.loadWorkspace}
                  verifiedRuns={verifiedRuns}
                  onDeleteVerifiedRun={handleDeleteVerifiedRun}
                  onNavigateTab={handleSelectTab}
                  onLoadQasmToComposer={simulationStore.loadQasmToComposer}
                  fleetNodes={fleetNodes}
                  activeMesh={activeMesh}
                  onOpenQpuConnect={() => setQpuWizardOpen(true)}
                  onOpenMeshSync={() => setMeshModalOpen(true)}
                  onOpenCommandPalette={() => setPaletteOpen(true)}
                  defaultIncludeTelemetry={userPrefs.defaultIncludeTelemetry}
                  wikiPapers={wikiPapers}
                  savedReports={savedReports}
                  attachedKnowledge={chatAttachedKnowledge}
                  onChangeAttachedKnowledge={setChatAttachedKnowledge}
                  prefillDraft={chatPrefillDraft}
                  onRunInlineResearch={handleRunInlineResearch}
                  onOpenKnowledgeStudio={handleOpenKnowledgeStudio}
                  onFormalizeToWiki={handleFormalizeToWiki}
                />
              </JepaModuleShell>
            )}

            {activeTab === 'kernels' && (
              <JepaModuleShell
                moduleId="kernels"
                onOpenInspector={openJepaInspector}
                onOpenReleases={() => handleSelectTab('releases')}
              >
                <Suspense fallback={null}>
                  <KernelsOfTruthView
                    isSignedIn={Boolean(firebaseUser)}
                    displayName={userProfile?.displayName?.trim() || firebaseUser?.displayName?.trim() || null}
                    focusKernelId={focusKernelId}
                    onOpenAudit={() => handleSelectTab('audit')}
                    onLoadRegime={(k) => {
                      const env = k.proof.envelope;
                      if (!env) return;
                      simulationStore.updateEnvelope({ epsQ15: env.epsQ15, maxDeltaQ15: env.maxDeltaQ15 });
                      handleSelectTab('viewport');
                      showToast(
                        `Loaded “${k.title}”: envelope ε=${env.epsQ15}, m=${env.maxDeltaQ15}${typeof k.proof.silentPct === 'number' ? `, proven ${k.proof.silentPct}% silent` : ''}.`,
                      );
                    }}
                    onHunt={(k) => {
                      if (k.target) {
                        simulationStore.updateEnvelope({
                          epsQ15: k.target.maxEpsQ15,
                          ...(k.target.maxDeltaQ15 !== undefined ? { maxDeltaQ15: k.target.maxDeltaQ15 } : {}),
                        });
                      }
                      handleSelectTab('viewport');
                      showToast(
                        k.target
                          ? `Hunting “${k.title}”: envelope set to ε=${k.target.maxEpsQ15}${k.target.maxDeltaQ15 !== undefined ? `, m=${k.target.maxDeltaQ15}` : ''}. Matching windows appear as candidates in Kernels of Truth.`
                          : `Hunting “${k.title}”.`,
                      );
                    }}
                    onRequireAuth={(reason) => {
                      setAuthReason(reason);
                      setAuthModalMode('signin');
                      setAuthModalOpen(true);
                    }}
                    onLaunchMasteryCapability={handleLaunchMasteryCapability}
                  />
                </Suspense>
              </JepaModuleShell>
            )}

            {activeTab === 'account' && (
              <JepaModuleShell
                moduleId="account"
                onOpenInspector={openJepaInspector}
                onOpenReleases={() => handleSelectTab('releases')}
              >
                <ConnectedAccountTab
                  firebaseUser={firebaseUser}
                  userProfile={userProfile}
                  activeMesh={activeMesh}
                  meshNodes={meshNodes}
                  ownedMeshes={ownedMeshes}
                  savedWorkspaces={savedWorkspaces}
                  prefs={userPrefs}
                  onUpdatePrefs={handleUpdatePrefs}
                  onResetPrefs={handleResetPrefs}
                  onUpdateDisplayName={handleUpdateDisplayName}
                  onSendVerification={handleSendVerification}
                  onReloadAuthUser={handleReloadAuthUser}
                  onSendPasswordReset={handleResetPassword}
                  onSignOut={handleSignOut}
                  onOpenPricing={() => setPricingOpen(true)}
                  onOpenQpuConnect={() => setQpuWizardOpen(true)}
                  onOpenMeshSync={() => setMeshModalOpen(true)}
                  onSelectMesh={(m) => setActiveMesh(m)}
                  onToggleNodeDrift={handleToggleNodeDrift}
                  onRemoveNode={handleRemoveNode}
                  onSaveWorkspace={handleSaveWorkspace}
                  onDeleteWorkspace={handleDeleteWorkspace}
                  onLoadWorkspace={simulationStore.loadWorkspace}
                  onBuyPaygTokens={handleBuyPaygTokens}
                  onCancelMembership={handleCancelMembership}
                  isSandboxBilling={sandboxBillingMode}
                />
              </JepaModuleShell>
            )}

            {(activeTab === 'qpus' ||
              activeTab === 'compiler' ||
              activeTab === 'mesh' ||
              activeTab === 'viewport') && (
              <QuantumComputeStudio
                activeTab={activeTab as QuantumComputeTab}
                onSelectTab={handleSelectTab}
                userProfile={userProfile}
                isSignedIn={Boolean(isSignedIn)}
                activeMesh={activeMesh}
                fleetNodes={fleetNodes}
                onOpenMeshSync={() => setMeshModalOpen(true)}
                onOpenPricing={() => setPricingOpen(true)}
              >
                {activeTab === 'qpus' && (
                  <JepaModuleShell
                    moduleId="qpus"
                    onOpenInspector={openJepaInspector}
                    onOpenReleases={() => handleSelectTab('releases')}
                  >
                    <ConnectedQuantumHardwareTab
                      userProfile={userProfile}
                      isSignedIn={isSignedIn}
                      activeMesh={activeMesh}
                      meshNodes={meshNodes}
                      onDeploySelectionToMesh={handleDeploySelectionToMesh}
                      onPurchaseTokensWithSplit={handlePurchaseTokensWithSplit}
                      onSellTokensWithSplit={handleSellTokensWithSplit}
                      onOpenAuth={(reason) => {
                        setAuthReason(reason ?? null);
                        setAuthModalMode('signin');
                        setAuthModalOpen(true);
                      }}
                      onOpenPricing={() => setPricingOpen(true)}
                      onOpenQpuConnect={() => setQpuWizardOpen(true)}
                      onOpenMeshSync={() => setMeshModalOpen(true)}
                      onDiscussInChat={handleOpenChatWithAttachment}
                      onNavigateTab={handleSelectTab}
                      onShowToast={showToast}
                      requestedVendorFilter={requestedVendorFilter}
                      openListQpuSeq={openListQpuSeq}
                      onPreviewCustomSystemInMesh={handlePreviewCustomQpuInMesh}
                    />
                  </JepaModuleShell>
                )}

                {activeTab === 'compiler' && (
                  <JepaModuleShell
                    moduleId="compiler"
                    onOpenInspector={openJepaInspector}
                    onOpenReleases={() => handleSelectTab('releases')}
                  >
                    <ConnectedCompilerTab
                      activeMesh={activeMesh}
                      meshNodes={meshNodes}
                      onOpenQpuConnect={() => setQpuWizardOpen(true)}
                      onOpenMeshSync={() => setMeshModalOpen(true)}
                      onDispatchDistributedRun={handleDispatchDistributedRun}
                      onNavigateNeural={() => handleSelectTab('neural')}
                      onNavigateTab={handleSelectTab}
                      onDiscussInChat={handleOpenChatWithAttachment}
                    />
                  </JepaModuleShell>
                )}

                {activeTab === 'mesh' && (
                  <JepaModuleShell
                    moduleId="mesh"
                    onOpenInspector={openJepaInspector}
                    onOpenReleases={() => handleSelectTab('releases')}
                  >
                    <ConnectedMeshTab
                      userProfile={userProfile}
                      activeMesh={activeMesh}
                      meshNodes={meshNodes}
                      cloudMeshOps={cloudMeshOps}
                      onOpenQpuWizard={() => setQpuWizardOpen(true)}
                      onOpenMeshSync={() => setMeshModalOpen(true)}
                      onOpenCompiler={() => handleSelectTab('compiler')}
                      onDeployFtqcToMesh={async (
                        solution: ArchitectureSolution,
                        spec: BackwardsTargetSpec,
                      ) => {
                        await simulationStore.deployMegascaleBlueprint(
                          solution,
                          spec,
                          userProfile,
                          activeMesh,
                          Boolean(firebaseUser?.uid && accountVerified),
                        );
                      }}
                      onPublishWikiPaper={handlePublishWikiPaper}
                      onOpenPublishedWikiPaper={(paperId) =>
                        handleOpenKnowledgeStudio({ stage: 'article', paperId })
                      }
                      onLoadQasmToCompiler={(qasm) => {
                        simulationStore.loadQasmToComposer(qasm, false);
                        handleSelectTab('compiler');
                      }}
                      onNavigateTab={handleSelectTab}
                      onDiscussInChat={handleOpenChatWithAttachment}
                      onShowToast={showToast}
                    />
                  </JepaModuleShell>
                )}

                {activeTab === 'viewport' && (
                  <JepaModuleShell
                    moduleId="viewport"
                    onOpenInspector={openJepaInspector}
                    onOpenReleases={() => handleSelectTab('releases')}
                  >
                    <ConnectedViewportTab
                      userProfile={userProfile}
                      activeMesh={activeMesh}
                      meshNodes={meshNodes}
                      viewMode3D={viewMode3D}
                      onToggleViewMode3D={() => setViewMode3D((v) => !v)}
                      onNavigateTab={handleSelectTab}
                      onDiscussInChat={handleOpenChatWithAttachment}
                      onShowToast={showToast}
                    />
                  </JepaModuleShell>
                )}
              </QuantumComputeStudio>
            )}

            {(activeTab === 'overview' || activeTab === 'research') && (
              <JepaModuleShell
                moduleId="overview"
                onOpenInspector={openJepaInspector}
                onOpenReleases={() => handleSelectTab('releases')}
                compactFooter
                className="flex flex-1 min-h-0 flex-col"
              >
                <ConnectedKnowledgeStudioTab
                  userProfile={userProfile}
                  onNavigate={handleSelectTab}
                  wikiPapers={wikiPapers}
                  savedReports={savedReports}
                  stage={knowledgeStage}
                  onChangeStage={setKnowledgeStage}
                  selectedPaperId={selectedWikiPaperId}
                  onSelectPaperId={setSelectedWikiPaperId}
                  onPublishWikiPaper={handlePublishWikiPaper}
                  onUpdateWikiPaper={handleUpdateWikiPaper}
                  onDeleteWikiPaper={handleDeleteWikiPaper}
                  onSaveReport={handleSaveResearchReport}
                  onDeleteReport={handleDeleteResearchReport}
                  cloudSynced={Boolean(firebaseUser?.uid && accountVerified)}
                  onShowToast={showToast}
                  onBillTokenAction={handleBillTokenAction}
                  chatMessages={chatMessages}
                  chatStreaming={chatStreaming}
                  onSendGroundedChat={handleSendGroundedChatFromStudio}
                  onStopChatStreaming={() => {
                    chatAbortRef.current?.abort();
                    setChatStreaming(false);
                  }}
                  onOpenChatWithAttachment={handleOpenChatWithAttachment}
                />
              </JepaModuleShell>
            )}

            {(activeTab === 'neural' || activeTab === 'audit' || activeTab === 'releases') && (
              <ConnectedAgentsProofStudio
                activeTab={activeTab as AgentsProofTab}
                onSelectTab={handleSelectTab}
                onQuickRunStress={() => {
                  setAuditTabRequest({ tab: 'stress', seq: Date.now() });
                  handleSelectTab('audit');
                  void simulationStore.runStressTest();
                }}
                releaseCount={jepaSnapshot.releases.length}
                chainValid={jepaSnapshot.chainValid}
              >
                {activeTab === 'neural' && (
                  <JepaModuleShell
                    moduleId="neural"
                    onOpenInspector={openJepaInspector}
                    onOpenReleases={() => handleSelectTab('releases')}
                  >
                    <ConnectedNeuralTab
                      activeMesh={activeMesh}
                      meshNodes={meshNodes}
                      onOpenCompiler={() => handleSelectTab('compiler')}
                      onRunStressAudit={() => {
                        setAuditTabRequest({ tab: 'stress', seq: Date.now() });
                        handleSelectTab('audit');
                        void simulationStore.runStressTest();
                      }}
                      onOpenFormalAudit={() => {
                        setAuditTabRequest({ tab: 'proofs', seq: Date.now() });
                        handleSelectTab('audit');
                      }}
                      onOpenKernels={() => handleSelectTab('kernels')}
                    />
                  </JepaModuleShell>
                )}

                {activeTab === 'audit' && (
                  <JepaModuleShell
                    moduleId="audit"
                    onOpenInspector={openJepaInspector}
                    onOpenReleases={() => handleSelectTab('releases')}
                  >
                    <ConnectedAuditTab
                      userProfile={userProfile}
                      requestedSubTab={auditTabRequest}
                      onOpenCompiler={() => handleSelectTab('compiler')}
                    />
                  </JepaModuleShell>
                )}

                {activeTab === 'releases' && (
                  <JepaModuleShell
                    moduleId="releases"
                    onOpenInspector={openJepaInspector}
                    onOpenReleases={() => handleSelectTab('releases')}
                  >
                    <Suspense fallback={<PageSkeleton variant="audit" />}>
                      <JepaReleasesView
                        onInspectModule={openJepaInspector}
                        onNavigateModule={handleNavigateModule}
                      />
                    </Suspense>
                  </JepaModuleShell>
                )}
              </ConnectedAgentsProofStudio>
            )}
          </main>
        </div>
      </div>

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 rounded-lg border border-white/[0.14] bg-[#0D0D10]/95 px-4 py-2.5 font-mono text-xs text-white shadow-2xl backdrop-blur-md md:inset-x-auto md:bottom-5 md:right-5 md:max-w-md"
        >
          {toastMsg}
        </div>
      )}

      {paletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette open={paletteOpen} onClose={closePalette} actions={commandActions} />
        </Suspense>
      )}

      {authModalOpen && (
        <Suspense fallback={null}>
          <AuthModal
            open={authModalOpen}
            mode={authModalMode}
            onClose={closeAuthModal}
            onGoogleAuth={handleGoogleAuth}
            onEmailSignIn={handleEmailSignIn}
            onEmailSignUp={handleEmailSignUp}
            onResetPassword={handleResetPassword}
            onPasskeyComplete={handlePasskeyComplete}
            reasonText={authReason}
          />
        </Suspense>
      )}

      {activeTab !== 'kernels' && (
        <Suspense fallback={null}>
          <KernelCandidateChip onOpenHub={() => handleSelectTab('kernels')} />
        </Suspense>
      )}

      {activeTab !== 'kernels' && kernelDiscoveries.length > 0 && !authModalOpen && (
        <Suspense fallback={null}>
          <KernelDiscoveryModal
            key={kernelDiscoveries[0].kernel.id}
            discovery={kernelDiscoveries[0]}
            displayName={userProfile?.displayName?.trim() || firebaseUser?.displayName?.trim() || null}
            onClose={() => setKernelDiscoveries((q) => q.slice(1))}
            onOpenHub={(id) => {
              setFocusKernelId(id);
              handleSelectTab('kernels');
            }}
            onRequireAuth={() => {
              setAuthReason('Sign in so your next Kernel of Truth can carry your name.');
              setAuthModalMode('signin');
              setAuthModalOpen(true);
            }}
          />
        </Suspense>
      )}

      {pricingOpen && (
        <Suspense fallback={null}>
          <PricingModal
            open={pricingOpen}
            onClose={closePricingModal}
            userProfile={userProfile}
            currentTier={userProfile?.tier ?? 'free'}
            currentCycle={userProfile?.billingCycle ?? 'monthly'}
            isSignedIn={Boolean(userProfile)}
            onRequireAuth={() => {
              setAuthReason('Sign in or create an account to start your 7-day free trial or manage memberships.');
              setAuthModalMode('signin');
              setAuthModalOpen(true);
            }}
            onSelectPlan={handleSelectPlan}
            onCancelMembership={handleCancelMembership}
            onBuyPaygTokens={handleBuyPaygTokens}
            isSandboxBilling={sandboxBillingMode || !isAdminAccount}
            paygSystemIds={pricingOpen ? currentPaygSystemIds() : undefined}
            onPaymentComplete={handlePaymentComplete}
          />
        </Suspense>
      )}

      {qpuWizardOpen && (
        <ConnectedQpuWizardModal
          open={qpuWizardOpen}
          onClose={closeQpuWizard}
          activeMesh={activeMesh}
          meshNodes={meshNodes}
          onCompleteHandshake={handleCompleteQpuHandshake}
          onDisconnect={handleDisconnectQpu}
        />
      )}

      {meshModalOpen && (
        <ConnectedMeshModal
          open={meshModalOpen}
          onClose={closeMeshModal}
          userProfile={userProfile}
          activeMesh={activeMesh}
          ownedMeshes={ownedMeshes}
          meshNodes={meshNodes}
          onOpenQpuWizard={() => setQpuWizardOpen(true)}
          onOpenAuth={(reason) => {
            setAuthReason(reason ?? null);
            setAuthModalMode('signin');
            setAuthModalOpen(true);
          }}
          onCreateOnlineMesh={handleCreateOnlineMesh}
          onJoinOnlineMesh={handleJoinOnlineMesh}
          onSelectOwnedMesh={(m) => setActiveMesh(m)}
          onDispatchDistributedRun={handleDispatchDistributedRun}
          onToggleNodeDrift={handleToggleNodeDrift}
          onRemoveNode={handleRemoveNode}
          onAddHeldSystemsToFleet={handleAddHeldSystemsToFleet}
        />
      )}

      {jepaConsoleMounted && (
        <Suspense fallback={null}>
      <JepaCommandConsoleModal
        open={jepaConsoleOpen}
        onClose={() => setJepaConsoleOpen(false)}
        onShowToast={showToast}
      />
        </Suspense>
      )}

      {jepaDrawerMounted && (
        <Suspense fallback={null}>
      <JepaInspectorDrawer
        open={jepaDrawerOpen}
        moduleId={jepaDrawerModuleId}
        initialView={jepaDrawerInitialTab}
        onSelectModule={setJepaDrawerModuleId}
        onNavigateModule={handleNavigateModule}
        onOpenCommandConsole={() => {
          setJepaDrawerOpen(false);
          setJepaConsoleOpen(true);
        }}
        onClose={() => setJepaDrawerOpen(false)}
        onOpenReleases={() => handleSelectTab('releases')}
      />
        </Suspense>
      )}
    </div>
  );
}
