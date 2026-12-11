import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  ChatModelId,
  ChatThreadDoc,
  ChatToolTraceItem,
  ConnectedQpuNode,
  ModalityKind,
  NavTab,
  PaygTokenPack,
  QpuConnectionProfile,
  QpuProviderId,
  QuantumMeshDoc,
  QuantumMeshOpDoc,
  QuantumWorkspaceDoc,
  SavedResearchReport,
  SubscriptionTier,
  TokenActionKey,
  UserProfileDoc,
  UserWorkspacePrefs,
  VerifiedQuantumRunDoc,
  WgpuTransportMode,
  WikiPaperDoc,
} from './types/workbench';
import { auth, googleProvider } from './lib/firebase';
import { createSecureId, createSecureJoinCode } from './lib/cryptoRandom';
import {
  appendChatTurnAtomic,
  cancelUserMembership,
  consumeUserTokens,
  createChatThread,
  createQuantumMesh,
  deleteChatThread,
  deleteQuantumWorkspace,
  deleteResearchReport,
  deleteVerifiedQuantumRun,
  deleteWikiPaper,
  ensureUserProfile,
  getTodayUtcDate,
  joinQuantumMesh,
  loadOwnedMeshes,
  loadQuantumWorkspaces,
  loadResearchReports,
  loadThreadMessages,
  loadVerifiedQuantumRuns,
  loadWikiPapers,
  purchasePaygTokenPack,
  rankRelevantVerifiedRuns,
  recordVerifiedQuantumRun,
  removeMeshQpuNode,
  renameChatThread,
  renameQuantumWorkspace,
  saveQuantumWorkspace,
  saveResearchReport,
  saveWikiPaper,
  subscribeMeshOperations,
  subscribeMeshQpus,
  subscribeMeshState,
  subscribeUserThreads,
  updateUserBillingCycle,
  updateUserDisplayName,
  updateUserTier,
  updateMeshQpuNodeTelemetry,
  upsertMeshQpuNode,
} from './services/firestoreService';
import { loadLocalWikiPapers, saveLocalWikiPapers } from './engine/leanWikiEngine';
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
  ConnectedAuditTab,
  ConnectedCompilerTab,
  ConnectedMeshModal,
  ConnectedMeshTab,
  ConnectedNeuralTab,
  ConnectedOverviewTab,
  ConnectedQpuWizardModal,
  ConnectedResearchTab,
  ConnectedSweepsTab,
  ConnectedTopBar,
  ConnectedViewportTab,
  ConnectedWorkspaceToolbar,
} from './components/ConnectedStudioViews';
import {
  simulationStore,
  useSimSelector,
  useSimulationLifecycle,
} from './store/simulationStore';

const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette })),
);
const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal })),
);
const PricingModal = lazy(() =>
  import('./components/PricingModal').then((m) => ({ default: m.PricingModal })),
);

const PREFS_STORAGE_KEY = 'workbench_user_prefs_v1';
const VALID_NAV_TABS = new Set<NavTab>([
  'chat',
  'research',
  'mesh',
  'neural',
  'overview',
  'viewport',
  'compiler',
  'sweeps',
  'audit',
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
  const [userProfile, setUserProfile] = useState<UserProfileDoc | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');
  const [authReason, setAuthReason] = useState<string | null>(null);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [sandboxBillingMode, setSandboxBillingMode] = useState(false);

  // Chat Threads & Messages
  const [threads, setThreads] = useState<ChatThreadDoc[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<LocalChatMessage[]>([]);
  const chatMessagesRef = useRef<LocalChatMessage[]>(chatMessages);
  chatMessagesRef.current = chatMessages;
  const [chatStreaming, setChatStreaming] = useState(false);
  const [guestTokensUsed, setGuestTokensUsed] = useState(0);
  const [savedWorkspaces, setSavedWorkspaces] = useState<QuantumWorkspaceDoc[]>([]);
  const [savedReports, setSavedReports] = useState<SavedResearchReport[]>([]);
  const [verifiedRuns, setVerifiedRuns] = useState<VerifiedQuantumRunDoc[]>([]);
  const verifiedRunsRef = useRef<VerifiedQuantumRunDoc[]>(verifiedRuns);
  verifiedRunsRef.current = verifiedRuns;
  const chatAbortRef = useRef<AbortController | null>(null);
  const [wikiPapers, setWikiPapers] = useState<WikiPaperDoc[]>(() => loadLocalWikiPapers());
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

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const openPricingModal = useCallback(() => setPricingOpen(true), []);

  // Boot simulation store lifecycle (16-tick warmup, visibility/tab scheduler, idle WebGPU probe)
  useSimulationLifecycle(userPrefs.autoPlaySimulation, showToast, openPricingModal);

  // Auth listener & profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      setSyncErrorMsg(null);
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
        setSavedReports([]);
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

      if (!user.emailVerified) {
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
    if (!authReady || !firebaseUser?.uid || !firebaseUser.emailVerified) return;
    const uid = firebaseUser.uid;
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
          setSyncErrorMsg('Failed to load saved workspaces from Firestore.');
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

    if (activeTab === 'research' && !loadedCollectionsRef.current.reports) {
      loadedCollectionsRef.current.reports = true;
      void loadResearchReports(uid)
        .then((reps) => setSavedReports(reps))
        .catch(() => {
          loadedCollectionsRef.current.reports = false;
          setSyncErrorMsg('Failed to load saved research reports from Firestore.');
        });
    }

    if (activeTab === 'overview' && !loadedCollectionsRef.current.wikiPapers) {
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

    if ((meshModalOpen || activeTab === 'account') && !loadedCollectionsRef.current.meshes) {
      loadedCollectionsRef.current.meshes = true;
      void loadOwnedMeshes(uid)
        .then((meshes) => setOwnedMeshes(meshes))
        .catch(() => {
          loadedCollectionsRef.current.meshes = false;
          setSyncErrorMsg('Failed to load owned QPU meshes from Firestore.');
        });
    }
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, activeTab, meshModalOpen, syncRetrySeq]);

  // Live Firestore threads subscription when authenticated & verified
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !firebaseUser.emailVerified) return;
    const unsub = subscribeUserThreads(
      firebaseUser.uid,
      (items) => {
        setThreads(items);
      },
      (errMessage) => {
        setSyncErrorMsg(errMessage);
      },
    );
    return unsub;
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, syncRetrySeq]);

  // Live Multi-QPU Mesh sync subscriptions
  useEffect(() => {
    if (!authReady || !firebaseUser?.uid || !firebaseUser.emailVerified || !activeMesh?.id) return;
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
  }, [authReady, firebaseUser?.uid, firebaseUser?.emailVerified, activeMesh?.id, syncRetrySeq]);

  const fleetNodes = activeMesh ? meshNodes : localFleetNodes;

  useEffect(() => {
    simulationStore.reconcileMeshFleet(fleetNodes);
  }, [fleetNodes]);

  const handleSelectTab = useCallback((tab: NavTab) => {
    simulationStore.setActiveTab(tab);
  }, []);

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
    const profile = cred.user.emailVerified
      ? await ensureUserProfile(cred.user).catch(() => makeFallbackProfile(cred.user))
      : makeFallbackProfile(cred.user);
    setUserProfile(profile);
    showToast(`Signed in as ${profile.displayName}`);
  }, [showToast]);

  const handleEmailSignIn = useCallback(
    async (email: string, password: string) => {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const profile = cred.user.emailVerified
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
        if (firebaseUser.emailVerified) {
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
      if (refreshed?.emailVerified) {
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
    showToast('Signed out of WorkBench');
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

      if (firebaseUser.emailVerified && !sandboxBillingMode) {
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

  const isAdminAccount = Boolean(
    firebaseUser?.emailVerified &&
      (firebaseUser.email === 'wwwourstudio@gmail.com' ||
        firebaseUser.email === 'nathan@ourstudio.co'),
  );

  const callSandboxBilling = useCallback(
    async (payload: Record<string, unknown>) => {
      const resp = await fetch('/api/billing/sandbox-entitlement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
          if (firebaseUser.emailVerified && !sandboxBillingMode) {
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

        if (firebaseUser.emailVerified) {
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

  const handleBuyPaygTokens = useCallback(
    async (pack: PaygTokenPack) => {
      if (!firebaseUser || !userProfile) {
        setAuthModalMode('signin');
        setAuthModalOpen(true);
        return;
      }
      if (!hasActiveMembership(userProfile)) {
        showToast('Active membership or 7-day trial required before purchasing PAYG tokens.');
        setPricingOpen(true);
        return;
      }
      try {
        if (isAdminAccount) {
          const res = await purchasePaygTokenPack(firebaseUser.uid, userProfile, pack.tokens);
          setUserProfile((prev) =>
            prev ? { ...prev, paygTokenBalance: res.paygTokenBalance } : prev,
          );
          showToast(`Added +${formatTokenCount(pack.tokens)} PAYG tokens ($${pack.priceUsd})`);
          return;
        }
        const ent = await callSandboxBilling({
          action: 'buy_payg',
          uid: firebaseUser.uid,
          packId: pack.id,
          currentPaygBalance: userProfile.paygTokenBalance,
        });
        setSandboxBillingMode(true);
        const nextPayg = ent.paygTokenBalance ?? userProfile.paygTokenBalance + pack.tokens;
        setUserProfile((prev) =>
          prev ? { ...prev, paygTokenBalance: nextPayg } : prev,
        );
        showToast(`Sandbox Preview: +${formatTokenCount(pack.tokens)} PAYG tokens credited`);
      } catch {
        showToast('PAYG token purchase failed. Confirm an active membership and retry.');
      }
    },
    [callSandboxBilling, firebaseUser, isAdminAccount, showToast, userProfile],
  );

  const handleSaveWorkspace = useCallback(
    async (name: string) => {
      if (!firebaseUser) return;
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
        const saved = await saveQuantumWorkspace(firebaseUser.uid, payload);
        setSavedWorkspaces((prev) => [saved, ...prev.filter((w) => w.id !== saved.id)].slice(0, 20));
        showToast(`Saved "${saved.name}" to cloud workspace`);
      } catch {
        showToast('Unable to save workspace to Firestore.');
      }
    },
    [firebaseUser, showToast],
  );

  const handleSelectThread = useCallback(
    async (threadId: string) => {
      if (!firebaseUser) return;
      try {
        setActiveThreadId(threadId);
        const msgs = await loadThreadMessages(firebaseUser.uid, threadId);
        setChatMessages(
          msgs.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            action: parseActionDirective(m.content),
          })),
        );
      } catch {
        showToast('Unable to load conversation messages.');
      }
    },
    [firebaseUser, showToast],
  );

  const handleDeleteThread = useCallback(
    async (threadId: string) => {
      if (!firebaseUser) return;
      try {
        await deleteChatThread(firebaseUser.uid, threadId);
        if (activeThreadId === threadId) {
          setActiveThreadId(null);
          setChatMessages([]);
        }
        showToast('Deleted conversation');
      } catch {
        showToast('Unable to delete conversation.');
      }
    },
    [activeThreadId, firebaseUser, showToast],
  );

  const handleRenameThread = useCallback(
    async (threadId: string, newTitle: string) => {
      if (!firebaseUser) return;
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
      if (!firebaseUser) return;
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
      if (!firebaseUser) return;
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
        setOwnedMeshes((prev) => [created, ...prev]);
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
      if (!firebaseUser || !firebaseUser.emailVerified) {
        showToast('Verify your email & sign in to save reports to Firestore.');
        return;
      }
      try {
        const saved = await saveResearchReport(firebaseUser.uid, report);
        setSavedReports((prev) => [saved, ...prev.filter((r) => r.id !== saved.id)].slice(0, 25));
        showToast(`Saved "${saved.title}" to Cloud Research Library`);
      } catch {
        showToast('Unable to save research report to Firestore.');
      }
    },
    [firebaseUser, showToast],
  );

  const handleDeleteResearchReport = useCallback(
    async (reportId: string) => {
      try {
        await deleteResearchReport(reportId);
        setSavedReports((prev) => prev.filter((r) => r.id !== reportId));
        showToast('Deleted saved research report');
      } catch {
        showToast('Unable to delete research report.');
      }
    },
    [showToast],
  );

  const handleDeleteVerifiedRun = useCallback(
    async (runId: string) => {
      setVerifiedRuns((prev) => prev.filter((r) => r.id !== runId));
      if (firebaseUser && firebaseUser.emailVerified) {
        try {
          await deleteVerifiedQuantumRun(runId);
        } catch {
          showToast('Removed locally; Firestore memory deletion failed.');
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
      const userMsg: LocalChatMessage = { id: userMsgId, role: 'user', content: text };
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
      if (firebaseUser && firebaseUser.emailVerified && userProfile) {
        try {
          if (!threadId) {
            threadId = makeId('thr');
            setActiveThreadId(threadId);
            await createChatThread(firebaseUser.uid, threadId, text.slice(0, 72), localModelId);
          }
          await appendChatTurnAtomic(
            firebaseUser.uid,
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
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            messages: [...baseMessages, userMsg].map((m) => ({ role: m.role, content: m.content })),
            telemetryContext,
            thinkingMode: tierMode,
            verifiedRuns: rankedMemory,
            linkedQpus: linkedQpusPayload,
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

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const dataStr = line.slice(5).trim();
            if (dataStr === '[DONE]') continue;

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
              continue;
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
              if (firebaseUser && firebaseUser.emailVerified) {
                void recordVerifiedQuantumRun(firebaseUser.uid, parsed.verifiedRun).catch(() => {});
              }
            }
            if (parsed.text) {
              accumulated += parsed.text;
              setChatMessages((prev) =>
                prev.map((m) => (m.id === assistantMsgId ? { ...m, content: accumulated } : m)),
              );
            }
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

        if (firebaseUser && firebaseUser.emailVerified && threadId && accumulated.trim()) {
          await appendChatTurnAtomic(
            firebaseUser.uid,
            threadId,
            assistantMsgId,
            'assistant',
            accumulated,
            localModelId,
            turnBaseCount + 2,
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
          if (hasPartial && firebaseUser && firebaseUser.emailVerified && threadId) {
            void appendChatTurnAtomic(
              firebaseUser.uid,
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
    ],
  );

  const handlePublishWikiPaper = useCallback(
    async (paper: WikiPaperDoc) => {
      let persisted = paper;
      if (firebaseUser?.uid && firebaseUser.emailVerified) {
        try {
          persisted = await saveWikiPaper(firebaseUser.uid, paper);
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
    [firebaseUser?.uid, firebaseUser?.emailVerified],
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
      if (firebaseUser?.uid && firebaseUser.emailVerified) {
        await deleteWikiPaper(paperId).catch(() => {});
      }
    },
    [firebaseUser?.uid, firebaseUser?.emailVerified],
  );

  const commandActions: CommandPaletteAction[] = useMemo(
    () => [
      { id: 'nav-chat', label: 'Go to WorkBench Chat', detail: 'AI Quantum Assistant', run: () => handleSelectTab('chat') },
      { id: 'nav-overview', label: 'Go to Lean Wiki', detail: '100% Lean-Verified Self-Evolving Papers, Q&A, Compiler & JEPA Bridge', run: () => handleSelectTab('overview') },
      { id: 'nav-research', label: 'Go to Deep Research', detail: 'Autonomous Web Investigation & Cited Reports', run: () => handleSelectTab('research') },
      { id: 'nav-mesh', label: 'Go to Mesh Supercomputer', detail: 'Unified Online Neural Net, QEC & Bit-Flip Control', run: () => handleSelectTab('mesh') },
      { id: 'nav-viewport', label: 'Go to 4D Viewport', detail: 'WGSL 3D Lattice & Branch-Tree', run: () => handleSelectTab('viewport') },
      { id: 'nav-compiler', label: 'Go to Compiler & QPU', detail: 'OpenQASM, Cirq, Bloch Sphere & QEC', run: () => handleSelectTab('compiler') },
      { id: 'nav-neural', label: 'Go to Neural Engine', detail: 'SimSelect, OpenFermion, Qualtran, qsim & TorchLean', run: () => handleSelectTab('neural') },
      { id: 'nav-sweeps', label: 'Go to Sweeps & CLI', detail: 'Prompt, .bin/.json & Codegen', run: () => handleSelectTab('sweeps') },
      { id: 'nav-audit', label: 'Go to Audit & Stress', detail: 'Lean 4, 3-Node Chain & 200k', run: () => handleSelectTab('audit') },
      ...(userProfile
        ? [{ id: 'nav-account', label: 'Account, Systems & Settings', detail: 'Profile, Connected QPUs & Preferences', run: () => handleSelectTab('account') }]
        : []),
      { id: 'connect-qpu', label: 'Link External QPU (WebGPU / wgpu)', detail: 'Optional Cloud QPU or Hardware Bridge', run: () => setQpuWizardOpen(true) },
      { id: 'open-mesh', label: 'Multi-QPU Online Sync Mesh', detail: 'Sync multiple quantum computers online', run: () => setMeshModalOpen(true) },
      { id: 'preset-tight', label: 'Apply Tight Low-Drift Envelope', detail: 'eps=64 delta=2048 resync=16', run: () => simulationStore.applyPreset('tight') },
      {
        id: 'run-200k',
        label: 'Run 200k Monte Carlo Stress Test',
        detail: 'Heavy-Tail Burst Audit',
        run: () => {
          handleSelectTab('audit');
          void simulationStore.runStressTest();
        },
      },
      { id: 'export-qir', label: 'Export OpenQASM → QIR Bitcode & LLVM IR', detail: 'Compile active circuit to .bc & .ll', run: () => void simulationStore.exportQirArtifacts('both') },
      { id: 'export-bundle', label: 'Export Complete Audit Bundle', detail: 'JSON + Lean/Rust/WGSL', run: () => void simulationStore.exportFullBundle(userProfile) },
      { id: 'open-pricing', label: 'View Membership Plans & PAYG Tokens', detail: 'Starter $29 (7d free) · Pro $200 · Quantum Lab $1,000', run: () => setPricingOpen(true) },
    ],
    [handleSelectTab, userProfile],
  );

  const isSignedIn = Boolean(userProfile || firebaseUser);

  return (
    <div
      className={`${
        activeTab === 'chat' ? 'h-dvh overflow-hidden' : 'min-h-screen'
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

      <div className={`flex flex-1 min-w-0 ${activeTab === 'chat' ? 'min-h-0' : ''}`}>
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
          wikiPaperCount={wikiPapers.length}
          syncedQpuCount={fleetNodes.filter((n) => n.status === 'synced').length}
        />

        <div
          className={`flex-1 min-w-0 flex flex-col overflow-x-hidden ${
            activeTab === 'chat' ? 'min-h-0' : ''
          }`}
        >
          {activeTab !== 'chat' &&
            activeTab !== 'research' &&
            activeTab !== 'account' &&
            activeTab !== 'mesh' &&
            activeTab !== 'overview' && (
            <ConnectedWorkspaceToolbar
              activeMesh={activeMesh}
              meshNodes={meshNodes}
              viewMode3D={viewMode3D}
              onToggleViewMode={() => setViewMode3D((v) => !v)}
              onOpenCommandPalette={() => setPaletteOpen(true)}
              onOpenQpuConnect={() => setQpuWizardOpen(true)}
              onOpenMeshSync={() => setMeshModalOpen(true)}
              userProfile={userProfile}
            />
          )}

          <main
            className={`flex-1 min-w-0 ${
              activeTab === 'chat'
                ? 'flex min-h-0 flex-col pb-[calc(3.75rem+env(safe-area-inset-bottom))] md:pb-0'
                : 'pb-[calc(4.25rem+env(safe-area-inset-bottom))] md:pb-0'
            }`}
          >
            {activeTab === 'chat' && (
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
              />
            )}

            {activeTab === 'research' && (
              <ConnectedResearchTab
                onShowToast={showToast}
                userProfile={userProfile}
                savedReports={savedReports}
                onSaveReport={handleSaveResearchReport}
                onDeleteReport={handleDeleteResearchReport}
                onDiscussInChat={(summary) => {
                  handleSelectTab('chat');
                  void handleSendChatMessage(summary, true, 'high');
                }}
                onBillTokenAction={handleBillTokenAction}
              />
            )}

            {activeTab === 'account' && (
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
            )}

            {activeTab === 'mesh' && (
              <ConnectedMeshTab
                userProfile={userProfile}
                activeMesh={activeMesh}
                meshNodes={meshNodes}
                cloudMeshOps={cloudMeshOps}
                onOpenQpuWizard={() => setQpuWizardOpen(true)}
                onOpenMeshSync={() => setMeshModalOpen(true)}
                onOpenCompiler={() => handleSelectTab('compiler')}
              />
            )}

            {activeTab === 'overview' && (
              <ConnectedOverviewTab
                userProfile={userProfile}
                onNavigate={handleSelectTab}
                wikiPapers={wikiPapers}
                onPublishWikiPaper={handlePublishWikiPaper}
                onUpdateWikiPaper={handleUpdateWikiPaper}
                onDeleteWikiPaper={handleDeleteWikiPaper}
                cloudSynced={Boolean(firebaseUser?.uid && firebaseUser.emailVerified)}
              />
            )}

            {activeTab === 'viewport' && (
              <ConnectedViewportTab userProfile={userProfile} viewMode3D={viewMode3D} />
            )}

            {activeTab === 'compiler' && (
              <ConnectedCompilerTab
                activeMesh={activeMesh}
                meshNodes={meshNodes}
                onOpenQpuConnect={() => setQpuWizardOpen(true)}
                onOpenMeshSync={() => setMeshModalOpen(true)}
                onDispatchDistributedRun={handleDispatchDistributedRun}
                onNavigateNeural={() => handleSelectTab('neural')}
              />
            )}

            {activeTab === 'neural' && (
              <ConnectedNeuralTab
                activeMesh={activeMesh}
                meshNodes={meshNodes}
                onOpenCompiler={() => handleSelectTab('compiler')}
                onRunStressAudit={() => {
                  handleSelectTab('audit');
                  void simulationStore.runStressTest();
                }}
              />
            )}

            {activeTab === 'sweeps' && <ConnectedSweepsTab />}

            {activeTab === 'audit' && <ConnectedAuditTab />}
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
            reasonText={authReason}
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
            isSandboxBilling={sandboxBillingMode}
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
        />
      )}
    </div>
  );
}
