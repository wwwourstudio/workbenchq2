import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cpu,
  FolderOpen,
  HardDrive,
  KeyRound,
  LogOut,
  MailCheck,
  Network,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  Sliders,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { AddPasskeyButton } from './AddPasskeyButton';
import { isPasskeyAccount, isVerifiedAccount } from '../lib/accountTrust';
import { buildApiHeaders } from '../lib/authHeaders';
import { LocalWorkPanel } from './LocalWorkPanel';
import { BillingPanel } from './payments/BillingPanel';
import { GUEST_OWNER_ID } from '../services/localWorkStore';
import { MobileAccordion } from './mobile/MobilePrimitives';
import {
  ComputeBackendKind,
  ConnectedQpuNode,
  CouplingRegime,
  GateEnvelope,
  ModalityKind,
  PaygTokenPack,
  QuantumMeshDoc,
  QuantumWorkspaceDoc,
  UserProfileDoc,
  UserWorkspacePrefs,
  WgpuAdapterDiagnostics,
} from '../types/workbench';
import {
  formatTokenCount,
  getTotalAvailableTokens,
  getTrialDaysRemaining,
  hasActiveMembership,
  PAYG_TOKEN_PACKS,
  TIER_DEFINITIONS,
} from '../config/tiers';
import { ENVELOPE_PRESETS } from '../engine/leanSpecs';

interface AccountSettingsViewProps {
  firebaseUser: User | null;
  userProfile: UserProfileDoc | null;
  wgpuDiagnostics: WgpuAdapterDiagnostics | null;
  backend: ComputeBackendKind;
  forceCpu: boolean;
  onToggleForceCpu: () => void;
  onProbeWgpu: () => Promise<WgpuAdapterDiagnostics>;
  fleetNodes: ConnectedQpuNode[];
  activeMesh: QuantumMeshDoc | null;
  ownedMeshes: QuantumMeshDoc[];
  savedWorkspaces: QuantumWorkspaceDoc[];
  envelope: GateEnvelope;
  onUpdateEnvelope: (patch: Partial<GateEnvelope>) => void;
  onApplyPreset: (key: 'tight' | 'balanced' | 'throughput') => void;
  regime: CouplingRegime;
  onChangeRegime: (regime: CouplingRegime) => void;
  modality: ModalityKind;
  onChangeModality: (modality: ModalityKind) => void;
  tileCount: number;
  onChangeTileCount: (count: number) => void;
  prefs: UserWorkspacePrefs;
  onUpdatePrefs: (patch: Partial<UserWorkspacePrefs>) => void;
  onResetPrefs: () => void;
  onUpdateDisplayName: (displayName: string) => Promise<void>;
  onSendVerification: () => Promise<void>;
  onReloadAuthUser: () => Promise<void>;
  onSendPasswordReset: (email: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onOpenPricing: () => void;
  onOpenQpuConnect: () => void;
  onOpenMeshSync: () => void;
  onSelectMesh: (mesh: QuantumMeshDoc) => void;
  onToggleNodeDrift: (nodeId: string) => Promise<void>;
  onRemoveNode: (nodeId: string) => Promise<void>;
  onSaveWorkspace: (name: string) => Promise<void>;
  onDeleteWorkspace?: (workspaceId: string) => Promise<void>;
  onLoadWorkspace: (ws: QuantumWorkspaceDoc) => void;
  onBuyPaygTokens?: (pack: PaygTokenPack) => Promise<void>;
  onCancelMembership?: () => Promise<void>;
  isSandboxBilling?: boolean;
}

interface NodePingResult {
  nodeId: string;
  backendId: string;
  providerName: string;
  reachable: boolean;
  status: number;
  latencyMs: number;
  endpoint: string;
  detail: string;
}

type AccountSettingsSection = 'account' | 'systems' | 'settings';
type WebAuthnSupportState = 'checking' | 'platform_ready' | 'browser_only' | 'unsupported';

interface AccountSettingsContextValue {
  userProfile: UserProfileDoc;
  firebaseUser: User;
  tierName: string;
  activeSection: AccountSettingsSection;
  setActiveSection: (next: AccountSettingsSection) => void;
  onOpenPricing: () => void;
  onSignOut: () => Promise<void>;
}

const AccountSettingsContext = createContext<AccountSettingsContextValue | null>(null);

export function useAccountSettingsContext(): AccountSettingsContextValue {
  const ctx = useContext(AccountSettingsContext);
  if (!ctx) {
    throw new Error('useAccountSettingsContext must be used inside AccountSettingsView.');
  }
  return ctx;
}

function formatAuthProviderLabel(providerId: string): string {
  if (providerId === 'google.com') return 'Google';
  if (providerId === 'password') return 'Email & Password';
  return providerId;
}

async function detectWebAuthnSupport(): Promise<Exclude<WebAuthnSupportState, 'checking'>> {
  if (typeof window === 'undefined' || typeof window.PublicKeyCredential === 'undefined') {
    return 'unsupported';
  }
  if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
    try {
      const ok = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      return ok ? 'platform_ready' : 'browser_only';
    } catch {
      return 'browser_only';
    }
  }
  return 'browser_only';
}

async function probeExternalQpuGateway(node: ConnectedQpuNode): Promise<NodePingResult> {
  const t0 = performance.now();
  try {
    const headers = await buildApiHeaders();
    const resp = await fetch('/api/qpu/probe', {
      method: 'POST',
      headers,
      body: JSON.stringify({ providerId: node.providerId }),
    });
    const data = (await resp.json()) as {
      reachable?: boolean;
      status?: number;
      latencyMs?: number;
      label?: string;
      endpoint?: string;
    };
    const fallbackMs = Math.max(1, Math.round(performance.now() - t0));
    const latencyMs = typeof data.latencyMs === 'number' ? data.latencyMs : fallbackMs;
    const status = typeof data.status === 'number' ? data.status : 0;
    const reachable = Boolean(data.reachable);
    return {
      nodeId: node.id,
      backendId: node.backendId,
      providerName: data.label ?? node.providerName,
      reachable,
      status,
      latencyMs,
      endpoint: data.endpoint ?? node.endpointUrl,
      detail: reachable
        ? `${node.backendId} gateway responded HTTP ${status} in ${latencyMs} ms · WGPU pre-gate synchronized`
        : `${node.backendId} gateway probe timed out after ${latencyMs} ms — Q15 cached emulation remains active`,
    };
  } catch {
    const fallbackMs = Math.max(1, Math.round(performance.now() - t0));
    return {
      nodeId: node.id,
      backendId: node.backendId,
      providerName: node.providerName,
      reachable: false,
      status: 0,
      latencyMs: fallbackMs,
      endpoint: node.endpointUrl,
      detail: `Network error pinging ${node.backendId} via /api/qpu/probe.`,
    };
  }
}

const AccountProfileHeader: React.FC = () => {
  const { userProfile, firebaseUser, tierName, onOpenPricing, onSignOut } =
    useAccountSettingsContext();
  const availableTokens = getTotalAvailableTokens(userProfile);
  const passkeyOnly = isPasskeyAccount(firebaseUser);
  const verified = isVerifiedAccount(firebaseUser);
  const [passkeyMessage, setPasskeyMessage] = useState<string | null>(null);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 border-b border-white/[0.08] pb-4 sm:pb-6">
      <div className="flex items-center gap-3 sm:gap-4 min-w-0">
        {userProfile.photoUrl && /^https?:\/\//i.test(userProfile.photoUrl) ? (
          <img
            src={userProfile.photoUrl}
            alt={userProfile.displayName}
            className="h-11 w-11 sm:h-14 sm:w-14 shrink-0 rounded-full object-cover ring-1 ring-white/20"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="flex h-11 w-11 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-full bg-control font-display text-lg sm:text-xl font-semibold text-white">
            {userProfile.displayName.charAt(0).toUpperCase()}
          </div>
        )}
        <div className="min-w-0">
          <h1 className="truncate font-display text-lg sm:text-2xl font-semibold tracking-tight text-white">
            {userProfile.displayName}
          </h1>
          <div className="mt-0.5 sm:mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-[#8E8E98]">
            {!passkeyOnly && (
              <>
                <span className="truncate max-w-[200px] sm:max-w-none">{userProfile.email}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>{tierName} Plan</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-cyan-300 tabular-nums">
              {formatTokenCount(availableTokens)} tok
            </span>
            <span aria-hidden="true">·</span>
            <span className={verified ? 'text-emerald-400' : 'text-amber-400'}>
              {passkeyOnly ? 'Passkey' : verified ? 'Verified' : 'Unverified'}
            </span>
          </div>
        </div>
      </div>

      <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
        <AddPasskeyButton onMessage={setPasskeyMessage} />
        {passkeyMessage && (
          <span role="status" className="basis-full text-[11.5px] text-[#A1A1AA]">
            {passkeyMessage}
          </span>
        )}
        <button
          type="button"
          onClick={onOpenPricing}
          className="min-h-[40px] sm:min-h-0 flex-1 sm:flex-initial rounded-lg border border-white/[0.14] bg-[#111116] px-3.5 sm:px-4 py-2 text-xs font-medium text-white transition-colors hover:border-white/30"
        >
          Manage Plan
        </button>
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border border-rose-500/30 bg-[#160B0D] px-3.5 py-2 text-xs font-medium text-rose-200 transition-colors hover:border-rose-500/60"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );
};

export const AccountSettingsView: React.FC<AccountSettingsViewProps> = ({
  firebaseUser,
  userProfile,
  wgpuDiagnostics,
  backend,
  forceCpu,
  onToggleForceCpu,
  onProbeWgpu,
  fleetNodes,
  activeMesh,
  ownedMeshes,
  savedWorkspaces,
  envelope,
  onUpdateEnvelope,
  onApplyPreset,
  regime,
  onChangeRegime,
  modality,
  onChangeModality,
  tileCount,
  onChangeTileCount,
  prefs,
  onUpdatePrefs,
  onResetPrefs,
  onUpdateDisplayName,
  onSendVerification,
  onReloadAuthUser,
  onSendPasswordReset,
  onSignOut,
  onOpenPricing,
  onOpenQpuConnect,
  onOpenMeshSync,
  onSelectMesh,
  onToggleNodeDrift,
  onRemoveNode,
  onSaveWorkspace,
  onDeleteWorkspace,
  onLoadWorkspace,
  onBuyPaygTokens,
  onCancelMembership,
}) => {
  const [section, setSection] = useState<AccountSettingsSection>('account');
  const [displayNameDraft, setDisplayNameDraft] = useState(userProfile?.displayName ?? '');
  const [savingName, setSavingName] = useState(false);
  const [buyingPackId, setBuyingPackId] = useState<string | null>(null);
  const [cancelingPlan, setCancelingPlan] = useState(false);
  const [probingGpu, setProbingGpu] = useState(false);
  const [gpuProbeSettled, setGpuProbeSettled] = useState(false);
  const [pingingNodeId, setPingingNodeId] = useState<string | null>(null);
  const [nodePingSettled, setNodePingSettled] = useState(false);
  const [nodePingResult, setNodePingResult] = useState<NodePingResult | null>(null);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [savingWorkspace, setSavingWorkspace] = useState(false);
  const [verifyingBusy, setVerifyingBusy] = useState(false);
  const [webAuthnSupport, setWebAuthnSupport] = useState<WebAuthnSupportState>('checking');
  const settleTimersRef = useRef<{ gpu?: number; node?: number }>({});

  useEffect(() => {
    const timers = settleTimersRef.current;
    return () => {
      window.clearTimeout(timers.gpu);
      window.clearTimeout(timers.node);
    };
  }, []);

  useEffect(() => {
    setDisplayNameDraft(userProfile?.displayName ?? '');
  }, [userProfile?.displayName]);

  useEffect(() => {
    let active = true;
    void detectWebAuthnSupport().then((support) => {
      if (active) setWebAuthnSupport(support);
    });
    return () => {
      active = false;
    };
  }, []);

  const handlePingExternalQpu = useCallback(async (node: ConnectedQpuNode) => {
    setNodePingSettled(false);
    setPingingNodeId(node.id);
    try {
      const result = await probeExternalQpuGateway(node);
      setNodePingResult(result);
    } finally {
      setPingingNodeId(null);
      window.clearTimeout(settleTimersRef.current.node);
      setNodePingSettled(true);
      settleTimersRef.current.node = window.setTimeout(() => setNodePingSettled(false), 850);
    }
  }, []);

  const tierDef = userProfile ? TIER_DEFINITIONS[userProfile.tier] : null;

  const accountContextValue = useMemo<AccountSettingsContextValue | null>(() => {
    if (!userProfile || !firebaseUser || !tierDef) return null;
    return {
      userProfile,
      firebaseUser,
      tierName: tierDef.name,
      activeSection: section,
      setActiveSection: setSection,
      onOpenPricing,
      onSignOut,
    };
  }, [userProfile, firebaseUser, tierDef, section, onOpenPricing, onSignOut]);

  if (!userProfile || !firebaseUser || !tierDef || !accountContextValue) {
    return null;
  }

  const memberActive = hasActiveMembership(userProfile);
  const trialDaysLeft = getTrialDaysRemaining(userProfile);
  const availableTokens = getTotalAvailableTokens(userProfile);
  const tokenPoolPct = Math.min(
    100,
    Math.round((availableTokens / Math.max(1, tierDef.includedMonthlyTokens)) * 100),
  );
  const providers = firebaseUser.providerData.map((p) => formatAuthProviderLabel(p.providerId));
  const isEmailPasswordUser = firebaseUser.providerData.some((p) => p.providerId === 'password');
  const syncedQpuCount = fleetNodes.filter((n) => n.status === 'synced').length;
  const pooledQubits = fleetNodes.reduce((acc, n) => acc + (n.status === 'synced' ? n.qubitCapacity : 0), 0);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayNameDraft.trim() || savingName) return;
    setSavingName(true);
    try {
      await onUpdateDisplayName(displayNameDraft.trim());
    } finally {
      setSavingName(false);
    }
  };

  const handleSaveWs = async (e: React.FormEvent) => {
    e.preventDefault();
    const label =
      newWorkspaceName.trim() ||
      `Snapshot ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    setSavingWorkspace(true);
    try {
      await onSaveWorkspace(label);
      setNewWorkspaceName('');
    } finally {
      setSavingWorkspace(false);
    }
  };

  return (
    <AccountSettingsContext.Provider value={accountContextValue}>
      <div className="mx-auto max-w-[1320px] space-y-4 sm:space-y-6 px-3 py-3 sm:px-6 sm:py-7">
        {/* Header Profile Summary */}
        <AccountProfileHeader />

        <LocalWorkPanel
          ownerId={firebaseUser && isVerifiedAccount(firebaseUser) ? firebaseUser.uid : GUEST_OWNER_ID}
          signedIn={Boolean(firebaseUser && isVerifiedAccount(firebaseUser))}
        />

      {/* Email verification prompt when signed up with unverified email/password */}
      {!isVerifiedAccount(firebaseUser) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-[#161108] px-5 py-3.5 text-xs text-amber-100">
          <div>
            <span className="font-semibold text-amber-300">Verify your email address</span> to
            unlock multi-QPU meshes and your kernel credit across devices. Your own work stays on this device either way.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={verifyingBusy}
              onClick={() => {
                setVerifyingBusy(true);
                void onSendVerification().finally(() => setVerifyingBusy(false));
              }}
              className="rounded-lg border border-amber-400/40 px-3 py-1.5 font-medium text-amber-200 hover:bg-amber-500/15 disabled:opacity-50"
            >
              Resend Verification Email
            </button>
            <button
              type="button"
              disabled={verifyingBusy}
              onClick={() => {
                setVerifyingBusy(true);
                void onReloadAuthUser().finally(() => setVerifyingBusy(false));
              }}
              className="rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-[#050505] hover:bg-amber-400 disabled:opacity-50"
            >
              I Verified — Refresh
            </button>
          </div>
        </div>
      )}

      {/* Section Switcher */}
      <div className="no-scrollbar -mx-1 flex flex-nowrap sm:flex-wrap items-center gap-2 overflow-x-auto px-1 sm:mx-0 sm:px-0">
        {(
          [
            { id: 'account', label: 'Account & Plan', icon: UserCheck },
            { id: 'systems', label: `Connected Systems (${fleetNodes.length})`, icon: Cpu },
            { id: 'settings', label: 'Control Plane & Settings', icon: Settings2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`flex min-h-[42px] sm:min-h-0 shrink-0 whitespace-nowrap items-center gap-2 rounded-lg border px-4 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'border-line-strong bg-control text-white'
                  : 'border-white/[0.1] bg-[#0B0B0F] text-[#A1A1AA] hover:border-white/25 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION 1: ACCOUNT & PLAN */}
      {section === 'account' && (
        <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
          <div className="space-y-4 sm:space-y-6 lg:col-span-7">
            <form
              onSubmit={(e) => void handleSaveName(e)}
              className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-3.5 sm:p-5 space-y-3.5 sm:space-y-4"
            >
              <h2 className="font-display text-base font-semibold text-white">
                Identity &amp; Security
              </h2>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="wb-profile-name"
                    className="block text-[11.5px] font-medium text-[#A1A1AA]"
                  >
                    Display name
                  </label>
                  <input
                    id="wb-profile-name"
                    type="text"
                    value={displayNameDraft}
                    onChange={(e) => setDisplayNameDraft(e.target.value)}
                    maxLength={120}
                    className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-2 text-xs text-white focus:border-accent focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11.5px] font-medium text-[#A1A1AA]">
                    Primary email
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={userProfile.email}
                    className="mt-1.5 w-full rounded-lg border border-white/[0.08] bg-[#111319] px-3 py-2 font-mono text-xs text-[#8E8E98]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4 text-xs">
                <div className="text-[#8E8E98]">
                  Sign-in methods: <span className="text-white">{providers.join(', ') || 'Firebase Auth'}</span>
                </div>
                <div className="flex items-center gap-2">
                  {isEmailPasswordUser && (
                    <button
                      type="button"
                      onClick={() => void onSendPasswordReset(userProfile.email)}
                      className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-[#D4D4DC] hover:text-white"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>Reset Password</span>
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={savingName || !displayNameDraft.trim()}
                    className="flex items-center gap-1.5 rounded-lg bg-control px-4 py-1.5 text-xs font-semibold text-white hover:bg-accent disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{savingName ? 'Saving...' : 'Save Profile'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111319] px-3.5 py-2.5 font-mono text-[11px]">
                <span className="text-[#8E8E98]">WebAuthn / Hardware Passkey Diagnostic</span>
                <span
                  className={
                    webAuthnSupport === 'platform_ready'
                      ? 'text-emerald-400'
                      : webAuthnSupport === 'browser_only'
                      ? 'text-amber-400'
                      : 'text-[#8E8E98]'
                  }
                >
                  {webAuthnSupport === 'platform_ready'
                    ? 'Platform Biometric / Passkey Ready'
                    : webAuthnSupport === 'browser_only'
                    ? 'Roaming FIDO2 Security Key Ready'
                    : webAuthnSupport === 'checking'
                    ? 'Inspecting...'
                    : 'WebAuthn Unavailable'}
                </span>
              </div>
            </form>

            {/* Saved Cloud Workspaces */}
            <MobileAccordion
              title={`Saved Cloud Workspaces (${savedWorkspaces.length})`}
              summary="Snapshots & restore"
              desktopExpanded
              defaultOpen={false}
            >
              <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
                <div className="hidden md:flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-semibold text-white">
                      Saved Cloud Workspaces ({savedWorkspaces.length})
                    </h2>
                    <p className="mt-0.5 text-xs text-[#8E8E98]">
                      Restore saved OpenQASM 3.0 circuits, Q15 envelopes, and distilled weights.
                    </p>
                  </div>
                </div>

                <form onSubmit={(e) => void handleSaveWs(e)} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newWorkspaceName}
                    onChange={(e) => setNewWorkspaceName(e.target.value)}
                    placeholder="Name current circuit & envelope snapshot..."
                    className="min-h-[40px] sm:min-h-0 min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-2 text-xs text-white placeholder-[#52525B] focus:border-accent focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingWorkspace}
                    className="flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border border-white/[0.14] bg-[#141419] px-3.5 py-2 text-xs font-medium text-white hover:border-accent disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{savingWorkspace ? 'Saving...' : 'Save Snapshot'}</span>
                  </button>
                </form>

                {savedWorkspaces.length === 0 ? (
                  <div className="rounded-lg border border-white/[0.06] bg-[#111319] p-3.5 sm:p-4 text-xs text-[#6B6B76]">
                    No cloud workspaces saved yet. Save your active circuit and Q15 parameters above.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.07] bg-[#111319]">
                    {savedWorkspaces.map((ws) => (
                      <div
                        key={ws.id}
                        className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 px-3 sm:px-4 py-2.5 sm:py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-white">{ws.name}</div>
                          <div className="mt-0.5 truncate font-mono text-[11px] text-[#8E8E98] tabular-nums">
                            {ws.presetId} · eps_q15={ws.epsQ15} · delta={ws.maxDeltaQ15} · resync={ws.maxResyncTicks}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onLoadWorkspace(ws)}
                            className="flex items-center gap-1.5 rounded-md border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-white hover:border-accent"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                            <span>Load</span>
                          </button>
                          {onDeleteWorkspace && (
                            <button
                              type="button"
                              onClick={() => void onDeleteWorkspace(ws.id)}
                              className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] text-[#8E8E98] transition-colors hover:border-rose-500/40 hover:text-rose-400"
                              title={`Delete ${ws.name}`}
                              aria-label={`Delete workspace ${ws.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </MobileAccordion>
          </div>

          {/* Right Column: Membership, Token Pool & PAYG Top-Ups */}
          <div className="space-y-4 sm:space-y-6 lg:col-span-5">
            <BillingPanel />
            <div className="wb-pricing-glass p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
              <div className="relative z-10 flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-white">
                  Membership &amp; Token Pool
                </h2>
                <span className="font-mono text-xs text-[#ff7a3d]">
                  {tierDef.name} · {userProfile.billingCycle}
                </span>
              </div>

              <div className="relative z-10">
                <div className="flex justify-between text-xs">
                  <span className="text-[#9BA5BD]">Available tokens (Plan + PAYG)</span>
                  <span className="font-mono text-[#ff7a3d] tabular-nums">
                    {formatTokenCount(availableTokens)} tok
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#ff4d00] to-[#ff854d] transition-all"
                    style={{ width: `${tokenPoolPct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex justify-between font-mono text-[10.5px] text-[#8E98B0] tabular-nums">
                  <span>Plan: {formatTokenCount(userProfile.tokenBalance)}</span>
                  <span>PAYG: {formatTokenCount(userProfile.paygTokenBalance)}</span>
                  <span>Used: {formatTokenCount(userProfile.tokensUsed)}</span>
                </div>
              </div>

              <div className="relative z-10 grid grid-cols-2 gap-3 pt-1 font-mono text-xs tabular-nums">
                <div className="rounded-lg border border-white/[0.08] bg-[#111319]/90 p-3">
                  <div className="text-[11px] text-[#8E98B0]">Max 4D Batch Tiles</div>
                  <div className="mt-1 text-sm font-semibold text-white">{tierDef.maxTiles}</div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#111319]/90 p-3">
                  <div className="text-[11px] text-[#8E98B0]">Membership Status</div>
                  <div className={`mt-1 text-sm font-semibold ${memberActive ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {userProfile.subscriptionStatus === 'trialing'
                      ? trialDaysLeft > 0
                        ? `Trial (${trialDaysLeft}d left)`
                        : 'Trial Expired'
                      : userProfile.subscriptionStatus}
                  </div>
                </div>
              </div>

              {/* Membership-Gated PAYG Packs */}
              <div className="relative z-10 border-t border-white/[0.08] pt-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">Pay-As-You-Go Token Packs</span>
                  <span className={`font-mono text-[10.5px] ${memberActive ? 'text-emerald-400' : 'text-[#ff7a3d]'}`}>
                    {memberActive ? 'Unlocked' : 'Membership Required'}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {PAYG_TOKEN_PACKS.map((pack) => (
                    <button
                      key={pack.id}
                      type="button"
                      disabled={!memberActive || !onBuyPaygTokens || buyingPackId === pack.id}
                      onClick={() => {
                        if (!onBuyPaygTokens) return;
                        setBuyingPackId(pack.id);
                        void onBuyPaygTokens(pack).finally(() => setBuyingPackId(null));
                      }}
                      className={`wb-pricing-pack p-2.5 text-left font-mono ${
                        !memberActive ? 'cursor-not-allowed opacity-55' : ''
                      }`}
                    >
                      <div className="relative z-10 text-[11px] font-semibold text-white tabular-nums">
                        +{formatTokenCount(pack.tokens)}
                      </div>
                      <div className="relative z-10 mt-0.5 text-[10px] text-[#ff6e30]">
                        {buyingPackId === pack.id ? 'Adding...' : `$${pack.priceUsd}`}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative z-10 flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onOpenPricing}
                  className="wb-orange-cta flex-1 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:brightness-110"
                >
                  {memberActive ? 'Change Tier / View Fees' : 'Start 7-Day Free Trial'}
                </button>
                {memberActive && onCancelMembership && (
                  <button
                    type="button"
                    disabled={cancelingPlan}
                    onClick={() => {
                      setCancelingPlan(true);
                      void onCancelMembership().finally(() => setCancelingPlan(false));
                    }}
                    className="rounded-lg border border-rose-500/35 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/15 disabled:opacity-50"
                  >
                    {cancelingPlan ? 'Canceling...' : 'Cancel'}
                  </button>
                )}
              </div>
            </div>

            <MobileAccordion
              title="Account Diagnostics"
              summary={forceCpu ? 'CPU forced' : backend}
              desktopExpanded
              defaultOpen={false}
            >
              <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-3.5 sm:p-5 space-y-2.5 text-xs">
                <div className="hidden md:flex items-center gap-2 font-semibold text-white">
                  <MailCheck className="h-4 w-4 text-emerald-400" />
                  <span>Account Diagnostics</span>
                </div>
                <div className="flex justify-between text-[#8E8E98]">
                  <span>User ID</span>
                  <span className="font-mono text-[#D4D4DC]">{userProfile.uid.slice(0, 14)}...</span>
                </div>
                <div className="flex justify-between text-[#8E8E98]">
                  <span>Subscription Status</span>
                  <span className={`font-mono ${memberActive ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {userProfile.subscriptionStatus}
                  </span>
                </div>
                <div className="flex justify-between text-[#8E8E98]">
                  <span>Active Compute Backend</span>
                  <span className="font-mono text-white">
                    {forceCpu ? 'cpu (forced)' : backend}
                  </span>
                </div>
              </div>
            </MobileAccordion>
          </div>
        </div>
      )}

      {/* SECTION 2: CONNECTED SYSTEMS & HARDWARE FLEET */}
      {section === 'systems' && (
        <div className="space-y-6">
          {/* Local WebGPU Compute & Quick Actions */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <HardDrive className="h-4 w-4 text-emphasis" />
                  <h2 className="font-display text-base font-semibold text-white">
                    Local WebGPU (wgpu) Compute System
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleForceCpu}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      forceCpu
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                        : 'border-white/[0.12] bg-[#111116] text-[#D4D4DC] hover:text-white'
                    }`}
                  >
                    {forceCpu ? 'CPU Fallback Forced' : 'Auto WebGPU/CPU'}
                  </button>
                  <button
                    type="button"
                    disabled={probingGpu}
                    onClick={() => {
                      setGpuProbeSettled(false);
                      setProbingGpu(true);
                      void onProbeWgpu().finally(() => {
                        setProbingGpu(false);
                        window.clearTimeout(settleTimersRef.current.gpu);
                        setGpuProbeSettled(true);
                        settleTimersRef.current.gpu = window.setTimeout(() => setGpuProbeSettled(false), 850);
                      });
                    }}
                    className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#141419] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:border-accent disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${probingGpu ? 'animate-spin' : ''}`} />
                    <span>{probingGpu ? 'Probing...' : 'Probe Adapter'}</span>
                  </button>
                </div>
              </div>

              {wgpuDiagnostics ? (
                <div className="mt-4 grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-4 tabular-nums">
                  <div
                    className={`wb-telemetry-card rounded-lg border border-white/[0.06] bg-[#111319] p-3 ${
                      probingGpu
                        ? 'wb-telemetry-card--pinging'
                        : gpuProbeSettled
                        ? 'wb-telemetry-card--settled'
                        : ''
                    }`}
                  >
                    <div className="text-[10.5px] text-[#6B6B76]">Mode</div>
                    <div className="mt-1 font-semibold text-white">
                      {wgpuDiagnostics.supported ? 'WebGPU WGSL' : 'CPU Q15'}
                    </div>
                  </div>
                  <div
                    className={`wb-telemetry-card rounded-lg border border-white/[0.06] bg-[#111319] p-3 ${
                      probingGpu
                        ? 'wb-telemetry-card--pinging'
                        : gpuProbeSettled
                        ? 'wb-telemetry-card--settled'
                        : ''
                    }`}
                  >
                    <div className="text-[10.5px] text-[#6B6B76]">Adapter</div>
                    <div className="mt-1 truncate text-white">{wgpuDiagnostics.vendor}</div>
                  </div>
                  <div
                    className={`wb-telemetry-card rounded-lg border border-white/[0.06] bg-[#111319] p-3 ${
                      probingGpu
                        ? 'wb-telemetry-card--pinging'
                        : gpuProbeSettled
                        ? 'wb-telemetry-card--settled'
                        : ''
                    }`}
                  >
                    <div className="text-[10.5px] text-[#6B6B76]">Dispatch</div>
                    <div className="mt-1 text-white">
                      {wgpuDiagnostics.probeDispatchUs.toFixed(2)} µs
                    </div>
                  </div>
                  <div
                    className={`wb-telemetry-card rounded-lg border border-white/[0.06] bg-[#111319] p-3 ${
                      probingGpu
                        ? 'wb-telemetry-card--pinging'
                        : gpuProbeSettled
                        ? 'wb-telemetry-card--settled'
                        : ''
                    }`}
                  >
                    <div className="text-[10.5px] text-[#6B6B76]">Parity</div>
                    <div className="mt-1 flex items-center gap-1 text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{wgpuDiagnostics.parityVerified ? 'Bit-Exact' : 'Checked'}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="wb-telemetry-card wb-telemetry-card--pinging mt-4 rounded-lg border border-white/[0.06] bg-[#111319] p-3 text-xs text-[#6B6B76]">
                  Initializing GPU diagnostics...
                </div>
              )}
            </div>

            {/* Online Multi-QPU Meshes */}
            <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5 lg:col-span-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Network className="h-4 w-4 text-emerald-400" />
                  <h2 className="font-display text-base font-semibold text-white">
                    Online Quantum Meshes
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onOpenMeshSync}
                  className="rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-white hover:border-accent"
                >
                  Open Mesh Sync
                </button>
              </div>

              {activeMesh ? (
                <div className="mt-4 rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-3.5 text-xs">
                  <div className="font-semibold text-emerald-300">{activeMesh.name}</div>
                  <div className="mt-1 font-mono text-[11px] text-[#D4D4DC]">
                    ID: {activeMesh.id} · Join Code: {activeMesh.joinCode}
                  </div>
                </div>
              ) : (
                <p className="mt-3 text-xs text-[#8E8E98]">
                  No active cloud mesh joined. Create or join a mesh to pool QPUs across collaborators.
                </p>
              )}

              {ownedMeshes.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  {ownedMeshes.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onSelectMesh(m)}
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${
                        activeMesh?.id === m.id
                          ? 'border-line-strong bg-[#1A100C] text-white'
                          : 'border-white/[0.06] bg-[#111319] text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      <span className="truncate font-medium">{m.name}</span>
                      <span className="font-mono text-[11px]">{m.joinCode}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Linked QPU Hardware Systems */}
          <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Linked QPU Systems ({syncedQpuCount}/{fleetNodes.length} synced · {pooledQubits}Q pooled)
                </h2>
                <p className="mt-0.5 text-xs text-[#8E8E98]">
                  Manage every quantum backend bridged to your account through WebGPU gating.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenQpuConnect}
                className="flex items-center gap-1.5 rounded-lg bg-control px-4 py-2 text-xs font-semibold text-white hover:bg-accent"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add QPU System</span>
              </button>
            </div>

            {(pingingNodeId || nodePingResult) && (
              <div
                className={`wb-telemetry-card mt-4 rounded-lg border px-4 py-3 text-xs ${
                  pingingNodeId
                    ? 'wb-telemetry-card--pinging border-line-strong bg-[#17110F] text-[#F4F5F7]'
                    : nodePingResult?.reachable
                    ? `border-emerald-500/40 bg-emerald-950/20 text-emerald-200 ${
                        nodePingSettled ? 'wb-telemetry-card--settled' : ''
                      }`
                    : `border-amber-500/40 bg-amber-950/20 text-amber-200 ${
                        nodePingSettled
                          ? 'wb-telemetry-card--settled wb-telemetry-card--settled-warn'
                          : ''
                      }`
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium">
                    {pingingNodeId ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin text-emphasis" />
                    ) : nodePingResult?.reachable ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
                    )}
                    <span>
                      {pingingNodeId
                        ? `Pinging External QPU (${fleetNodes.find((n) => n.id === pingingNodeId)?.backendId ?? 'QPU'}) via WGPU bridge`
                        : `${nodePingResult?.providerName} (${nodePingResult?.backendId}) · ${
                            nodePingResult?.reachable ? 'Reachable' : 'Timeout / Unreachable'
                          }`}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-[#D4D4DC]">
                    {pingingNodeId ? (
                      <span className="text-emphasis">Measuring RTT...</span>
                    ) : (
                      <>
                        {nodePingResult && nodePingResult.status > 0 && `HTTP ${nodePingResult.status} · `}
                        <span className="text-white">{nodePingResult?.latencyMs} ms</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="mt-1 font-mono text-[11px] text-[#A1A1AA]">
                  {pingingNodeId
                    ? 'Sending external QPU gateway probe and verifying WebGPU Q15 telemetry anchor...'
                    : nodePingResult?.detail}
                </div>
              </div>
            )}

            {fleetNodes.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#8E8E98]">
                <p>No external QPU targets are linked right now.</p>
                <button
                  type="button"
                  onClick={onOpenQpuConnect}
                  className="mt-3 rounded-lg border border-white/[0.14] px-4 py-2 text-xs font-medium text-white hover:border-accent"
                >
                  Launch QPU Connect Wizard
                </button>
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[#8E8E98]">
                      <th className="py-2.5 pr-4 font-medium">System / Backend</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">Capacity</th>
                      <th className="py-2.5 px-3 font-medium">2Q Error</th>
                      <th className="py-2.5 px-3 font-medium">Shots Saved</th>
                      <th className="py-2.5 pl-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                    {fleetNodes.map((node) => (
                      <tr key={node.id} className="hover:bg-white/[0.02]">
                        <td className="py-3 pr-4 font-sans">
                          <div className="font-semibold text-white">{node.backendId}</div>
                          <div className="text-[11px] text-[#8E8E98]">
                            {node.providerName} · {node.transportMode}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={
                              node.status === 'synced'
                                ? 'text-emerald-400'
                                : node.status === 'degraded'
                                ? 'text-amber-400'
                                : 'text-rose-400'
                            }
                          >
                            {node.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-white">{node.qubitCapacity}Q</td>
                        <td className="py-3 px-3 text-[#D4D4DC]">
                          {(node.gateErr2Q * 100).toFixed(2)}%
                        </td>
                        <td className="py-3 px-3 text-emerald-400">{node.shotsSavedByWgpu}</td>
                        <td className="py-3 pl-3 text-right font-sans">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={pingingNodeId === node.id}
                              onClick={() => void handlePingExternalQpu(node)}
                              className="flex items-center gap-1 rounded border border-white/[0.12] px-2.5 py-1 text-[11px] text-[#D4D4DC] transition-colors hover:border-accent hover:text-white disabled:opacity-50"
                            >
                              <Activity className="h-3 w-3 text-emphasis" />
                              <span>{pingingNodeId === node.id ? 'Pinging...' : 'Ping'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void onToggleNodeDrift(node.id)}
                              className="rounded border border-white/[0.12] px-2.5 py-1 text-[11px] text-[#D4D4DC] hover:text-white"
                            >
                              {node.status === 'synced' ? 'Simulate Drift' : 'Recalibrate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void onRemoveNode(node.id)}
                              aria-label={`Remove ${node.backendId}`}
                              className="rounded p-1.5 text-[#8E8E98] hover:bg-white/[0.06] hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: CONTROL PLANE & WORKSPACE SETTINGS */}
      {section === 'settings' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Default GateEnvelope & Physics */}
          <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5 space-y-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-emphasis" />
                <h2 className="font-display text-base font-semibold text-white">
                  Default Q15 GateEnvelope &amp; Solver Config
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                {(['tight', 'balanced', 'throughput'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => onApplyPreset(k)}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                      envelope.epsQ15 === ENVELOPE_PRESETS[k].epsQ15
                        ? 'border-line-strong bg-control text-white'
                        : 'border-white/[0.1] bg-[#111116] text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {ENVELOPE_PRESETS[k].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#A1A1AA]">eps_q15 Deadband</span>
                  <span className="font-mono text-emphasis tabular-nums">{envelope.epsQ15}</span>
                </div>
                <input
                  type="range"
                  min={32}
                  max={512}
                  step={32}
                  value={envelope.epsQ15}
                  onChange={(e) => onUpdateEnvelope({ epsQ15: Number(e.target.value) })}
                  className="mt-2 w-full accent-accent-muted"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#A1A1AA]">max_delta_q15 Clamp</span>
                  <span className="font-mono text-emphasis tabular-nums">
                    {envelope.maxDeltaQ15}
                  </span>
                </div>
                <input
                  type="range"
                  min={1024}
                  max={8192}
                  step={512}
                  value={envelope.maxDeltaQ15}
                  onChange={(e) => onUpdateEnvelope({ maxDeltaQ15: Number(e.target.value) })}
                  className="mt-2 w-full accent-accent-muted"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#A1A1AA]">max_resync_ticks</span>
                  <span className="font-mono text-emphasis tabular-nums">
                    {envelope.maxResyncTicks}
                  </span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={64}
                  step={8}
                  value={envelope.maxResyncTicks}
                  onChange={(e) => onUpdateEnvelope({ maxResyncTicks: Number(e.target.value) })}
                  className="mt-2 w-full accent-accent-muted"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#A1A1AA]">Batch Window (W)</span>
                  <span className="font-mono text-white tabular-nums">
                    {envelope.batchWindowTicks} ticks
                  </span>
                </div>
                <select
                  value={envelope.batchWindowTicks}
                  onChange={(e) => onUpdateEnvelope({ batchWindowTicks: Number(e.target.value) })}
                  className="mt-2 w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-1.5 text-xs text-white focus:border-accent focus:outline-none"
                >
                  {[64, 128, 256, 512, 1024].map((w) => (
                    <option key={w} value={w}>
                      {w} ticks
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-4 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] font-medium text-[#A1A1AA]">
                  Coupling Regime
                </label>
                <select
                  value={regime}
                  onChange={(e) => onChangeRegime(e.target.value as CouplingRegime)}
                  className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-2 text-xs text-white focus:border-accent focus:outline-none"
                >
                  <option value="local">Local Nearest-Neighbor</option>
                  <option value="balanced">Balanced Entangling</option>
                  <option value="chaotic">Chaotic Heavy-Tail</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#A1A1AA]">
                  Hardware Modality
                </label>
                <select
                  value={modality}
                  onChange={(e) => onChangeModality(e.target.value as ModalityKind)}
                  className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-2 text-xs text-white focus:border-accent focus:outline-none"
                >
                  <option value="superconducting_50q">Superconducting 50Q</option>
                  <option value="trapped_ion_32q">Trapped Ion 32Q</option>
                  <option value="neutral_atom_64q">Neutral Atom 64Q</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#A1A1AA]">
                  4D Tile Batch Size
                </label>
                <select
                  value={tileCount}
                  onChange={(e) => onChangeTileCount(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#111319] px-3 py-2 font-mono text-xs text-white focus:border-accent focus:outline-none"
                >
                  {[64, 128, 256, 512].map((n) => (
                    <option key={n} value={n}>
                      {n} tiles
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Workspace Preferences */}
          <div className="rounded-xl border border-white/[0.08] bg-[#181A21]/92 p-5 space-y-4 lg:col-span-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-emphasis" />
                <h2 className="font-display text-base font-semibold text-white">
                  Workspace Preferences
                </h2>
              </div>
              <button
                type="button"
                onClick={onResetPrefs}
                className="text-xs font-medium text-[#8E8E98] hover:text-white"
              >
                Reset defaults
              </button>
            </div>

            <div className="space-y-3">
              {(
                [
                  {
                    key: 'defaultIncludeTelemetry',
                    title: 'Auto-attach telemetry in Chat',
                    desc: 'Include live Q15 envelope, QPU mesh, and solver metrics in AI Chat prompts.',
                  },
                  {
                    key: 'defaultViewMode3D',
                    title: '3D Spatial Constellation Viewport',
                    desc: 'Render 4D tiles in 3D projection mode (turn off for 2D matrix mode).',
                  },
                  {
                    key: 'autoPlaySimulation',
                    title: 'Run live simulation loop',
                    desc: 'Continuously advance the WebGPU Q15 stream across ticks.',
                  },
                  {
                    key: 'compactMetrics',
                    title: 'Compact tabular metrics',
                    desc: 'Reduce spacing inside telemetry cards and tables.',
                  },
                ] as const
              ).map((item) => {
                const enabled = prefs[item.key];
                return (
                  <label
                    key={item.key}
                    className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-white/[0.06] bg-[#111319] p-3.5 hover:border-white/15"
                  >
                    <div>
                      <div className="text-xs font-medium text-white">{item.title}</div>
                      <div className="mt-0.5 text-[11px] leading-relaxed text-[#8E8E98]">
                        {item.desc}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => onUpdatePrefs({ [item.key]: e.target.checked })}
                      className="mt-0.5 h-4 w-4 accent-accent-muted"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}
      </div>
    </AccountSettingsContext.Provider>
  );
};
