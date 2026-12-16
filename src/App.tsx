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
import { JepaModuleShell, useJepaEvolutionSnapshot } from './components/JepaModuleShell';
import { JepaInspectorDrawer } from './components/JepaInspectorDrawer';
import { JepaReleasesView } from './components/JepaReleasesView';
import { lazyWithReload, setChunkResumeProvider, takeChunkResumeTab } from './lib/chunkReload.ts';
import { onKernelDiscovered, type KernelDiscovery } from './services/kernelsService.ts';
import { getLocalLlmSettings, localLlmLabel, rewriteWithLocalLlm } from './services/localLlm.ts';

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
  const [auditTabRequest, setAuditTabRequest] = useState<{ tab: AuditSubTab; seq: number } | null>(
    null,
  );

  const openJepaInspector = useCallback((modId: StudioModuleId) => {
    setJepaDrawerModuleId(modId);
    setJepaDrawerOpen(true);
  }, []);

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

  // Auth listener & profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      setSyncErrorMsg(null);
      void jepaModuleEvolution.attachVerifiedUser(
        user?.uid && isVerifiedAccount(user) ? user.uid : null,
      );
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

  // Global Cmd/Ctrl + K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
    const cred = await signInWithPopup(auth, googleProvider);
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
      void sendEmailVerification(cred.user).catch(() => {});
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
      await sendEmailVerification(firebaseUser);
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

  const handleSignOut = useCallback(async () => {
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

  const applyChatAction = useCallback(
    (action: ParsedWorkBenchAction) => {
      if (action.type === 'auto_configure_mesh') {
        simulationStore.autoConfigureByJepa(
          {
            modality: action.modality,
            tileCount: action.activeTiles,
            regime: action.regime,
            epsQ15: action.epsQ15,
            maxDeltaQ15: action.maxDeltaQ15,
            maxResyncTicks: action.maxResyncTicks,
            presetId: action.presetId,
            hardwareLabel: action.hardwareLabel,
          },
          userProfile,
        );
      } else if (action.type === 'set_envelope') {
        simulationStore.updateEnvelope({
          ...(typeof action.epsQ15 === 'number' ? { epsQ15: action.epsQ15 } : {}),
          ...(typeof action.maxDeltaQ15 === 'number' ? { maxDeltaQ15: action.maxDeltaQ15 } : {}),
          ...(typeof action.maxResyncTicks === 'number' ? { maxResyncTicks: action.maxResyncTicks } : {}),
        });
      } else if (action.type === 'select_preset' && action.presetId) {
        simulationStore.selectPreset(action.presetId);
      } else if (action.type === 'navigate' && action.tab && VALID_NAV_TABS.has(action.tab)) {
        if (action.tab !== 'account' || userProfile || firebaseUser) {
          simulationStore.setActiveTab(action.tab);
        }
      } else if (action.type === 'run_stress') {
        setAuditTabRequest({ tab: 'stress', seq: Date.now() });
        void simulationStore.runStressTest();
      } else if (action.type === 'open_qpu_connect') {
        setQpuWizardOpen(true);
      }
    },
    [firebaseUser, userProfile],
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
                    moduleId="mesh"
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
                    <JepaReleasesView
                      onInspectModule={openJepaInspector}
                      onNavigateModule={handleNavigateModule}
                    />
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

      <JepaInspectorDrawer
        open={jepaDrawerOpen}
        moduleId={jepaDrawerModuleId}
        onSelectModule={setJepaDrawerModuleId}
        onNavigateModule={handleNavigateModule}
        onClose={() => setJepaDrawerOpen(false)}
        onOpenReleases={() => handleSelectTab('releases')}
      />
    </div>
  );
}
