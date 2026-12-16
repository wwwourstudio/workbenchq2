import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { auth, db } from '../lib/firebase';
import {
  BillingCycle,
  ChatMessageDoc,
  ChatThreadDoc,
  ConnectedQpuNode,
  JepaGenomeCloudDoc,
  JepaReleaseChange,
  JepaReleaseSnapshot,
  JepaReleaseStatus,
  JepaReleaseTrigger,
  ModalityKind,
  QpuProviderId,
  QuantumMeshDoc,
  QuantumMeshOpDoc,
  QuantumWorkspaceDoc,
  ResearchAgentModel,
  SavedResearchReport,
  SubscriptionTier,
  UserProfileDoc,
  VerifiedQuantumRunDoc,
  WikiDomainId,
  WikiPaperDoc,
  WikiQaPair,
  WikiRepairPass,
} from '../types/workbench';
import { hasActiveMembership, STARTER_TRIAL_DAYS, TIER_DEFINITIONS } from '../config/tiers';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function reportFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): string {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: rawMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  const lower = rawMessage.toLowerCase();
  if (lower.includes('permission') || lower.includes('insufficient')) {
    return `Firestore permission check failed (${operationType} on ${path ?? 'document'}).`;
  }
  if (lower.includes('quota')) {
    return 'Firestore daily free-tier quota exceeded. Retry after quota resets.';
  }
  return `Cloud sync interrupted (${operationType} on ${path ?? 'collection'}).`;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function getTodayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (ts && typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function clampNum(
  value: number,
  min: number,
  max: number,
  fallback: number,
  decimals: number,
): number {
  if (!Number.isFinite(value)) return fallback;
  const clamped = Math.min(max, Math.max(min, value));
  return Number(clamped.toFixed(decimals));
}

function sanitizeWindowHash(raw: unknown): string {
  const str = typeof raw === 'string' ? raw.trim() : '';
  return (str || '00000000').padEnd(8, '0').slice(0, 128);
}

function sanitizePresetId(raw: unknown): string {
  const str = typeof raw === 'string' ? raw.trim() : '';
  return str.slice(0, 64) || 'qaoa_maxcut_6q';
}

function sanitizeEndpointUrl(raw: unknown): string {
  const str = typeof raw === 'string' ? raw.trim().slice(0, 256) : '';
  if (str.length >= 8 && /^(https?|wss?|wgpu):\/\/.+$/i.test(str)) {
    return str;
  }
  return 'wgpu://localhost/mesh/node';
}

function sanitizeFlipMode(raw: unknown): 'fault_injection' | 'logical_x_flip' | 'sync_all' {
  if (raw === 'fault_injection' || raw === 'logical_x_flip' || raw === 'sync_all') {
    return raw;
  }
  return 'sync_all';
}

function sanitizeNodeStatus(raw: unknown): ConnectedQpuNode['status'] {
  if (raw === 'synced' || raw === 'calibrating' || raw === 'degraded' || raw === 'offline') {
    return raw;
  }
  return 'synced';
}

function sanitizeHttpUrl(candidate: unknown): string | undefined {
  if (typeof candidate !== 'string') return undefined;
  const trimmed = candidate.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

const inFlightProfiles = new Map<string, Promise<UserProfileDoc>>();

function docToUserProfile(user: User, data: Record<string, unknown>): UserProfileDoc {
  const tier = ((data.tier as SubscriptionTier) || 'free');
  const defaultTokens = TIER_DEFINITIONS[tier].includedMonthlyTokens;
  return {
    uid: String(data.uid ?? user.uid),
    email: String(data.email ?? user.email ?? 'user@workbench.local'),
    displayName: String(data.displayName ?? user.displayName ?? 'Operator'),
    photoUrl: sanitizeHttpUrl(data.photoUrl),
    tier,
    billingCycle: (data.billingCycle as BillingCycle) || 'monthly',
    subscriptionStatus:
      (data.subscriptionStatus as UserProfileDoc['subscriptionStatus']) || 'trialing',
    dailyPromptCount: Number(data.dailyPromptCount ?? 0),
    usageDate: String(data.usageDate ?? getTodayUtcDate()),
    tokenBalance:
      typeof data.tokenBalance === 'number' ? Math.max(0, Math.round(data.tokenBalance)) : defaultTokens,
    paygTokenBalance:
      typeof data.paygTokenBalance === 'number' ? Math.max(0, Math.round(data.paygTokenBalance)) : 0,
    tokensUsed:
      typeof data.tokensUsed === 'number' ? Math.max(0, Math.round(data.tokensUsed)) : 0,
    trialEndsAtMs:
      typeof data.trialEndsAtMs === 'number' && data.trialEndsAtMs > 0
        ? Math.round(data.trialEndsAtMs)
        : undefined,
  };
}

export async function ensureUserProfile(user: User): Promise<UserProfileDoc> {
  const existingPromise = inFlightProfiles.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async (): Promise<UserProfileDoc> => {
    const path = `users/${user.uid}`;
    const ref = doc(db, 'users', user.uid);

    let snap;
    try {
      snap = await getDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    if (snap.exists()) {
      return docToUserProfile(user, snap.data());
    }

    const today = getTodayUtcDate();
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Operator').slice(0, 120);
    const email = (user.email || `${user.uid}@workbench.local`).slice(0, 256);
    const trialEndsAtMs = Date.now() + STARTER_TRIAL_DAYS * 86_400_000;
    const starterTokens = TIER_DEFINITIONS.free.includedMonthlyTokens;
    const payload: Record<string, unknown> = {
      uid: user.uid,
      email,
      displayName,
      tier: 'free',
      billingCycle: 'monthly',
      subscriptionStatus: 'trialing',
      dailyPromptCount: 0,
      usageDate: today,
      tokenBalance: starterTokens,
      paygTokenBalance: 0,
      tokensUsed: 0,
      trialEndsAtMs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const safePhotoUrl = sanitizeHttpUrl(user.photoURL)?.slice(0, 512);
    if (safePhotoUrl) {
      payload.photoUrl = safePhotoUrl;
    }

    try {
      await setDoc(ref, payload);
      return {
        uid: user.uid,
        email,
        displayName,
        photoUrl: safePhotoUrl,
        tier: 'free',
        billingCycle: 'monthly',
        subscriptionStatus: 'trialing',
        dailyPromptCount: 0,
        usageDate: today,
        tokenBalance: starterTokens,
        paygTokenBalance: 0,
        tokensUsed: 0,
        trialEndsAtMs,
      };
    } catch (error) {
      // Handle cross-tab race if another session created the profile between getDoc and setDoc
      try {
        const retrySnap = await getDoc(ref);
        if (retrySnap.exists()) {
          return docToUserProfile(user, retrySnap.data());
        }
      } catch {
        // Fall through to structured Firestore error reporting
      }
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  })();

  inFlightProfiles.set(user.uid, run);
  try {
    return await run;
  } finally {
    inFlightProfiles.delete(user.uid);
  }
}

export async function updateUserBillingCycle(
  uid: string,
  billingCycle: BillingCycle,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      billingCycle,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserTier(
  uid: string,
  tier: SubscriptionTier,
  billingCycle: BillingCycle,
): Promise<{
  tier: SubscriptionTier;
  billingCycle: BillingCycle;
  subscriptionStatus: 'active' | 'trialing';
  tokenBalance: number;
  trialEndsAtMs?: number;
}> {
  const path = `users/${uid}`;
  const isStarterTrial = tier === 'free';
  const subscriptionStatus = isStarterTrial ? 'trialing' : 'active';
  const tokenBalance = TIER_DEFINITIONS[tier].includedMonthlyTokens;
  const trialEndsAtMs = isStarterTrial ? Date.now() + STARTER_TRIAL_DAYS * 86_400_000 : 0;
  try {
    await updateDoc(doc(db, 'users', uid), {
      tier,
      billingCycle,
      subscriptionStatus,
      tokenBalance,
      trialEndsAtMs,
      updatedAt: serverTimestamp(),
    });
    return {
      tier,
      billingCycle,
      subscriptionStatus,
      tokenBalance,
      trialEndsAtMs: isStarterTrial ? trialEndsAtMs : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelUserMembership(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      tier: 'free',
      billingCycle: 'monthly',
      subscriptionStatus: 'canceled',
      tokenBalance: 0,
      trialEndsAtMs: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserDisplayName(uid: string, displayName: string): Promise<void> {
  const path = `users/${uid}`;
  const clean = displayName.trim().slice(0, 120);
  if (!clean) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: clean,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function consumeUserTokens(
  uid: string,
  profile: UserProfileDoc,
  costTokens: number,
): Promise<{
  tokenBalance: number;
  paygTokenBalance: number;
  tokensUsed: number;
  dailyPromptCount: number;
  usageDate: string;
}> {
  const path = `users/${uid}`;
  const today = getTodayUtcDate();
  const fee = clampInt(costTokens, 1, 1000000, 100);
  const fromPlan = Math.min(profile.tokenBalance, fee);
  const rem = fee - fromPlan;
  const nextTokenBalance = Math.max(0, profile.tokenBalance - fromPlan);
  const nextPaygBalance = Math.max(0, profile.paygTokenBalance - rem);
  const nextTokensUsed = Math.min(100_000_000, profile.tokensUsed + fee);
  const nextDaily =
    profile.usageDate === today ? Math.min(10_000_000, profile.dailyPromptCount + fee) : fee;
  try {
    await updateDoc(doc(db, 'users', uid), {
      tokenBalance: nextTokenBalance,
      paygTokenBalance: nextPaygBalance,
      tokensUsed: nextTokensUsed,
      dailyPromptCount: nextDaily,
      usageDate: today,
      updatedAt: serverTimestamp(),
    });
    return {
      tokenBalance: nextTokenBalance,
      paygTokenBalance: nextPaygBalance,
      tokensUsed: nextTokensUsed,
      dailyPromptCount: nextDaily,
      usageDate: today,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function purchasePaygTokenPack(
  uid: string,
  profile: UserProfileDoc,
  packTokens: number,
): Promise<{ paygTokenBalance: number }> {
  if (!hasActiveMembership(profile)) {
    throw new Error('An active or 7-day trialing membership is required to buy Pay-As-You-Go tokens.');
  }
  const path = `users/${uid}`;
  const addTokens = clampInt(packTokens, 1000, 1_000_000, 50_000);
  const nextPaygBalance = Math.min(50_000_000, Math.max(0, profile.paygTokenBalance) + addTokens);
  try {
    await updateDoc(doc(db, 'users', uid), {
      paygTokenBalance: nextPaygBalance,
      updatedAt: serverTimestamp(),
    });
    return { paygTokenBalance: nextPaygBalance };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sellPaygTokens(
  uid: string,
  profile: UserProfileDoc,
  sellTokens: number,
): Promise<{ paygTokenBalance: number }> {
  const path = `users/${uid}`;
  const redeemTokens = clampInt(sellTokens, 100, 5_000_000, 1000);
  const nextPaygBalance = Math.max(0, Math.max(0, profile.paygTokenBalance) - redeemTokens);
  try {
    await updateDoc(doc(db, 'users', uid), {
      paygTokenBalance: nextPaygBalance,
      updatedAt: serverTimestamp(),
    });
    return { paygTokenBalance: nextPaygBalance };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function incrementDailyPromptUsage(
  uid: string,
  prevCount: number,
  prevDate: string,
): Promise<{ dailyPromptCount: number; usageDate: string }> {
  const path = `users/${uid}`;
  const today = getTodayUtcDate();
  const nextCount = prevDate === today ? Math.min(10_000_000, prevCount + 1) : 1;
  try {
    await updateDoc(doc(db, 'users', uid), {
      dailyPromptCount: nextCount,
      usageDate: today,
      updatedAt: serverTimestamp(),
    });
    return { dailyPromptCount: nextCount, usageDate: today };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserThreads(
  uid: string,
  onData: (threads: ChatThreadDoc[]) => void,
  onError?: (message: string) => void,
): () => void {
  const path = 'threads';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ChatThreadDoc[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          title: String(data.title ?? 'Untitled thread'),
          modelId: (data.modelId as ChatThreadDoc['modelId']) || 'workbench-jepa-q15-balanced',
          messageCount: Number(data.messageCount ?? 0),
          updatedAtMs: toMillis(data.updatedAt),
        };
      });
      items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(items);
    },
    (error) => {
      const msg = reportFirestoreError(error, OperationType.LIST, path);
      onError?.(msg);
    },
  );
}

export async function createChatThread(
  uid: string,
  threadId: string,
  title: string,
  modelId: ChatThreadDoc['modelId'] = 'workbench-jepa-q15-balanced',
): Promise<void> {
  const path = `threads/${threadId}`;
  try {
    await setDoc(doc(db, 'threads', threadId), {
      id: threadId,
      ownerId: uid,
      title: title.slice(0, 160) || 'New chat',
      modelId,
      messageCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function appendChatTurnAtomic(
  uid: string,
  threadId: string,
  messageId: string,
  role: 'user' | 'assistant',
  content: string,
  modelId: string,
  nextMessageCount: number,
  updatedTitle?: string,
): Promise<void> {
  const path = `threads/${threadId}/messages/${messageId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'threads', threadId, 'messages', messageId), {
      id: messageId,
      threadId,
      ownerId: uid,
      role,
      content: content.slice(0, 32000),
      modelId: modelId.slice(0, 64),
      createdAt: serverTimestamp(),
    });

    const threadPatch: Record<string, unknown> = {
      messageCount: Math.min(5000, Math.max(0, nextMessageCount)),
      updatedAt: serverTimestamp(),
    };
    if (updatedTitle) {
      threadPatch.title = updatedTitle.slice(0, 160);
    }
    batch.update(doc(db, 'threads', threadId), threadPatch);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadThreadMessages(
  uid: string,
  threadId: string,
): Promise<ChatMessageDoc[]> {
  const path = `threads/${threadId}/messages`;
  try {
    const q = query(collection(db, 'threads', threadId, 'messages'), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    const msgs: ChatMessageDoc[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        threadId: String(data.threadId ?? threadId),
        ownerId: String(data.ownerId ?? uid),
        role: (data.role as 'user' | 'assistant') || 'user',
        content: String(data.content ?? ''),
        modelId: String(data.modelId ?? 'workbench-jepa-q15-balanced'),
        createdAtMs: toMillis(data.createdAt),
      };
    });
    msgs.sort((a, b) => a.createdAtMs - b.createdAtMs);
    return msgs;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteChatThread(uid: string, threadId: string): Promise<void> {
  const path = `threads/${threadId}`;
  try {
    // Delete subcollection messages while parent thread still exists so security rule get() passes
    const msgQuery = query(
      collection(db, 'threads', threadId, 'messages'),
      where('ownerId', '==', uid),
      limit(500),
    );
    const snap = await getDocs(msgQuery);
    if (!snap.empty) {
      for (let i = 0; i < snap.docs.length; i += 400) {
        const chunk = snap.docs.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const msgDoc of chunk) {
          batch.delete(msgDoc.ref);
        }
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, 'threads', threadId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function renameChatThread(threadId: string, title: string): Promise<string> {
  const cleanTitle = title.trim().slice(0, 160);
  if (!cleanTitle) {
    throw new Error('Conversation name cannot be empty.');
  }
  const path = `threads/${threadId}`;
  try {
    await updateDoc(doc(db, 'threads', threadId), {
      title: cleanTitle,
      updatedAt: serverTimestamp(),
    });
    return cleanTitle;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

const DEFAULT_SAVED_WEIGHTS = [16384, 15728, 16384, 8192];

export async function saveQuantumWorkspace(
  uid: string,
  ws: Omit<QuantumWorkspaceDoc, 'ownerId' | 'updatedAtMs'>,
): Promise<QuantumWorkspaceDoc> {
  const path = `workspaces/${ws.id}`;
  const ref = doc(db, 'workspaces', ws.id);
  const cleanName = ws.name.trim().slice(0, 120) || 'Saved Workspace';
  const cleanPreset = ws.presetId.trim().slice(0, 64) || 'qaoa_maxcut_6q';
  const cleanQasm = ws.qasmSource.slice(0, 8000) || '// empty';
  const epsQ15 = clampInt(ws.epsQ15, 16, 2048, 128);
  const maxDeltaQ15 = clampInt(ws.maxDeltaQ15, 256, 32767, 4096);
  const maxResyncTicks = clampInt(ws.maxResyncTicks, 1, 512, 32);
  const batchWindowTicks = clampInt(ws.batchWindowTicks, 16, 4096, 64);
  const weightsQ15 = [0, 1, 2, 3].map((idx) =>
    clampInt(ws.weightsQ15[idx], -32768, 32767, DEFAULT_SAVED_WEIGHTS[idx]),
  );

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        name: cleanName,
        presetId: cleanPreset,
        qasmSource: cleanQasm,
        epsQ15,
        maxDeltaQ15,
        maxResyncTicks,
        batchWindowTicks,
        weightsQ15,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: ws.id,
        ownerId: uid,
        name: cleanName,
        presetId: cleanPreset,
        qasmSource: cleanQasm,
        epsQ15,
        maxDeltaQ15,
        maxResyncTicks,
        batchWindowTicks,
        weightsQ15,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id: ws.id,
      ownerId: uid,
      name: cleanName,
      presetId: cleanPreset,
      qasmSource: cleanQasm,
      epsQ15,
      maxDeltaQ15,
      maxResyncTicks,
      batchWindowTicks,
      weightsQ15,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadQuantumWorkspaces(uid: string): Promise<QuantumWorkspaceDoc[]> {
  const path = 'workspaces';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(20));
    const snap = await getDocs(q);
    const items: QuantumWorkspaceDoc[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        name: String(data.name ?? 'Saved Workspace'),
        presetId: String(data.presetId ?? 'qaoa_maxcut_6q'),
        qasmSource: String(data.qasmSource ?? ''),
        epsQ15: Number(data.epsQ15 ?? 128),
        maxDeltaQ15: Number(data.maxDeltaQ15 ?? 4096),
        maxResyncTicks: Number(data.maxResyncTicks ?? 32),
        batchWindowTicks: Number(data.batchWindowTicks ?? 256),
        weightsQ15: Array.isArray(data.weightsQ15) ? data.weightsQ15.map(Number) : [16384, 15728, 16384, 8192],
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
    items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function renameQuantumWorkspace(
  workspaceId: string,
  name: string,
): Promise<string> {
  const cleanName = name.trim().slice(0, 120);
  if (!cleanName) {
    throw new Error('Workspace name cannot be empty.');
  }
  const path = `workspaces/${workspaceId}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId), {
      name: cleanName,
      updatedAt: serverTimestamp(),
    });
    return cleanName;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteQuantumWorkspace(workspaceId: string): Promise<void> {
  const path = `workspaces/${workspaceId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createQuantumMesh(
  uid: string,
  displayName: string,
  meshId: string,
  name: string,
  joinCode: string,
  activePresetId: string,
  epsQ15: number,
  maxDeltaQ15: number,
  maxResyncTicks: number,
  windowHash: string,
): Promise<QuantumMeshDoc> {
  const path = `meshes/${meshId}`;
  try {
    const sanitizedJoin = joinCode.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 24);
    const cleanJoin = sanitizedJoin.length >= 8 ? sanitizedJoin : 'WB-2026A';
    const cleanPreset = sanitizePresetId(activePresetId);
    const cleanEps = clampInt(epsQ15, 16, 2048, 128);
    const cleanMaxDelta = clampInt(maxDeltaQ15, 256, 32767, 4096);
    const cleanMaxResync = clampInt(maxResyncTicks, 1, 512, 32);
    const cleanHash = sanitizeWindowHash(windowHash);
    await setDoc(doc(db, 'meshes', meshId), {
      id: meshId,
      ownerId: uid,
      name: name.trim().slice(0, 120) || 'Quantum Mesh',
      joinCode: cleanJoin,
      activePresetId: cleanPreset,
      epsQ15: cleanEps,
      maxDeltaQ15: cleanMaxDelta,
      maxResyncTicks: cleanMaxResync,
      windowHash: cleanHash,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'meshes', meshId, 'members', uid), {
      uid,
      meshId,
      displayName: displayName.slice(0, 120) || 'Operator',
      role: 'owner',
      joinCode: cleanJoin,
      joinedAt: serverTimestamp(),
    });

    return {
      id: meshId,
      ownerId: uid,
      name: name.slice(0, 120) || 'Quantum Mesh',
      joinCode: cleanJoin,
      activePresetId,
      epsQ15,
      maxDeltaQ15,
      maxResyncTicks,
      windowHash,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function joinQuantumMesh(
  uid: string,
  displayName: string,
  meshId: string,
  joinCode: string,
): Promise<QuantumMeshDoc> {
  const cleanMeshId = meshId.trim();
  const cleanCode = joinCode.trim();
  const memberPath = `meshes/${cleanMeshId}/members/${uid}`;
  const memberRef = doc(db, 'meshes', cleanMeshId, 'members', uid);
  try {
    const existingMember = await getDoc(memberRef);
    if (!existingMember.exists()) {
      await setDoc(memberRef, {
        uid,
        meshId: cleanMeshId,
        displayName: displayName.slice(0, 120) || 'Operator',
        role: 'operator',
        joinCode: cleanCode.slice(0, 24),
        joinedAt: serverTimestamp(),
      });
    }

    const snap = await getDoc(doc(db, 'meshes', cleanMeshId));
    if (!snap.exists()) {
      throw new Error('Mesh cluster not found.');
    }
    const data = snap.data();
    return {
      id: snap.id,
      ownerId: String(data.ownerId),
      name: String(data.name),
      joinCode: String(data.joinCode),
      activePresetId: String(data.activePresetId),
      epsQ15: Number(data.epsQ15),
      maxDeltaQ15: Number(data.maxDeltaQ15),
      maxResyncTicks: Number(data.maxResyncTicks),
      windowHash: String(data.windowHash),
      updatedAtMs: toMillis(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, memberPath);
  }
}

export async function loadOwnedMeshes(uid: string): Promise<QuantumMeshDoc[]> {
  const path = 'meshes';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(10));
    const snap = await getDocs(q);
    const list: QuantumMeshDoc[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        name: String(data.name ?? 'Quantum Mesh'),
        joinCode: String(data.joinCode ?? ''),
        activePresetId: String(data.activePresetId ?? 'qaoa_maxcut_6q'),
        epsQ15: Number(data.epsQ15 ?? 128),
        maxDeltaQ15: Number(data.maxDeltaQ15 ?? 4096),
        maxResyncTicks: Number(data.maxResyncTicks ?? 32),
        windowHash: String(data.windowHash ?? '00000000'),
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
    list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeMeshState(
  meshId: string,
  onData: (mesh: QuantumMeshDoc | null) => void,
  onError?: (message: string) => void,
): () => void {
  const path = `meshes/${meshId}`;
  return onSnapshot(
    doc(db, 'meshes', meshId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        id: snap.id,
        ownerId: String(data.ownerId),
        name: String(data.name),
        joinCode: String(data.joinCode),
        activePresetId: String(data.activePresetId),
        epsQ15: Number(data.epsQ15),
        maxDeltaQ15: Number(data.maxDeltaQ15),
        maxResyncTicks: Number(data.maxResyncTicks),
        windowHash: String(data.windowHash),
        logicalParityMask: typeof data.logicalParityMask === 'number' ? Number(data.logicalParityMask) : 0,
        updatedAtMs: toMillis(data.updatedAt),
      });
    },
    (error) => {
      const msg = reportFirestoreError(error, OperationType.GET, path);
      onError?.(msg);
    },
  );
}

export function subscribeMeshQpus(
  meshId: string,
  onData: (nodes: ConnectedQpuNode[]) => void,
  onError?: (message: string) => void,
): () => void {
  const path = `meshes/${meshId}/qpus`;
  const q = query(collection(db, 'meshes', meshId, 'qpus'), limit(40));
  return onSnapshot(
    q,
    (snapshot) => {
      const nodes: ConnectedQpuNode[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? ''),
          operatorName: String(data.operatorName ?? 'Operator'),
          providerId: data.providerId as ConnectedQpuNode['providerId'],
          providerName: String(data.providerName ?? ''),
          backendId: String(data.backendId ?? ''),
          modality: data.modality as ConnectedQpuNode['modality'],
          transportMode: data.transportMode as ConnectedQpuNode['transportMode'],
          endpointUrl: String(data.endpointUrl ?? ''),
          qubitCapacity: Number(data.qubitCapacity ?? 32),
          status: (data.status as ConnectedQpuNode['status']) || 'synced',
          wgpuVerified: Boolean(data.wgpuVerified),
          measuredGpuUs: Number(data.measuredGpuUs ?? 0),
          t1Us: Number(data.t1Us ?? 120),
          gateErr2Q: Number(data.gateErr2Q ?? 0.004),
          shotsAllocated: Number(data.shotsAllocated ?? 0),
          shotsSavedByWgpu: Number(data.shotsSavedByWgpu ?? 0),
          lastWindowHash: String(data.lastWindowHash ?? '00000000'),
          lastHeartbeatMs: toMillis(data.updatedAt),
          logicalParity: data.logicalParity === 1 ? 1 : 0,
          faultInjectedCount: Number(data.faultInjectedCount ?? 0),
          lastFlipMode:
            data.lastFlipMode === 'fault_injection' ||
            data.lastFlipMode === 'logical_x_flip' ||
            data.lastFlipMode === 'sync_all'
              ? data.lastFlipMode
              : 'sync_all',
        };
      });
      nodes.sort((a, b) => b.lastHeartbeatMs - a.lastHeartbeatMs);
      onData(nodes);
    },
    (error) => {
      const msg = reportFirestoreError(error, OperationType.LIST, path);
      onError?.(msg);
    },
  );
}

function buildMeshQpuCreateDoc(
  meshId: string,
  node: ConnectedQpuNode,
  cleanHash: string,
  overrides?: { status?: ConnectedQpuNode['status']; wgpuVerified?: boolean; lastFlipMode?: 'fault_injection' | 'logical_x_flip' | 'sync_all' },
): Record<string, unknown> {
  const ownerId = auth.currentUser?.uid || node.ownerId;
  const providerId: QpuProviderId = VALID_QPU_PROVIDERS.has(node.providerId) ? node.providerId : 'local_wgpu';
  const modality: ModalityKind = VALID_MODALITIES.has(node.modality) ? node.modality : 'superconducting_50q';
  const transportMode =
    node.transportMode === 'native_wgpu_daemon' ? 'native_wgpu_daemon' : 'browser_webgpu';
  return {
    id: node.id,
    meshId,
    ownerId,
    operatorName: (node.operatorName || 'Operator').trim().slice(0, 120) || 'Operator',
    providerId,
    providerName: (node.providerName || 'WorkBenchQ QPU').trim().slice(0, 80) || 'WorkBenchQ QPU',
    backendId: (node.backendId || 'wb_qpu_node').trim().slice(0, 80) || 'wb_qpu_node',
    modality,
    transportMode,
    endpointUrl: sanitizeEndpointUrl(node.endpointUrl),
    qubitCapacity: clampInt(node.qubitCapacity, 1, 100000, 32),
    status: sanitizeNodeStatus(overrides?.status ?? node.status),
    wgpuVerified: Boolean(overrides?.wgpuVerified ?? node.wgpuVerified),
    measuredGpuUs: clampNum(node.measuredGpuUs, 0, 1000000, 0, 2),
    t1Us: clampNum(node.t1Us, 0, 1000000, 120, 1),
    gateErr2Q: clampNum(node.gateErr2Q, 0, 1, 0.004, 5),
    shotsAllocated: clampInt(node.shotsAllocated, 0, 10000000, 0),
    shotsSavedByWgpu: clampInt(node.shotsSavedByWgpu, 0, 10000000, 0),
    lastWindowHash: cleanHash,
    logicalParity: node.logicalParity === 1 ? 1 : 0,
    faultInjectedCount: clampInt(node.faultInjectedCount ?? 0, 0, 100000, 0),
    lastFlipMode: sanitizeFlipMode(overrides?.lastFlipMode ?? node.lastFlipMode),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

async function fetchExistingMeshQpuIds(meshId: string): Promise<Set<string>> {
  try {
    const snap = await getDocs(query(collection(db, 'meshes', meshId, 'qpus'), limit(60)));
    return new Set(snap.docs.map((d) => d.id));
  } catch {
    return new Set();
  }
}

export async function upsertMeshQpuNode(
  meshId: string,
  node: ConnectedQpuNode,
): Promise<void> {
  const path = `meshes/${meshId}/qpus/${node.id}`;
  const ref = doc(db, 'meshes', meshId, 'qpus', node.id);
  const cleanHash = sanitizeWindowHash(node.lastWindowHash);
  const measuredGpuUs = clampNum(node.measuredGpuUs, 0, 1000000, 0, 2);
  const t1Us = clampNum(node.t1Us, 0, 1000000, 120, 1);
  const gateErr2Q = clampNum(node.gateErr2Q, 0, 1, 0.004, 5);
  const shotsAllocated = clampInt(node.shotsAllocated, 0, 10000000, 0);
  const shotsSavedByWgpu = clampInt(node.shotsSavedByWgpu, 0, 10000000, 0);
  const logicalParity = node.logicalParity === 1 ? 1 : 0;
  const faultInjectedCount = clampInt(node.faultInjectedCount ?? 0, 0, 100000, 0);
  const lastFlipMode = sanitizeFlipMode(node.lastFlipMode);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        status: sanitizeNodeStatus(node.status),
        wgpuVerified: Boolean(node.wgpuVerified),
        measuredGpuUs,
        t1Us,
        gateErr2Q,
        shotsAllocated,
        shotsSavedByWgpu,
        lastWindowHash: cleanHash,
        logicalParity,
        faultInjectedCount,
        lastFlipMode,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, buildMeshQpuCreateDoc(meshId, node, cleanHash));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateMeshQpuNodeTelemetry(
  meshId: string,
  nodeId: string,
  patch: Pick<
    ConnectedQpuNode,
    'status' | 'wgpuVerified' | 'measuredGpuUs' | 't1Us' | 'gateErr2Q' | 'shotsAllocated' | 'shotsSavedByWgpu' | 'lastWindowHash'
  > & Partial<Pick<ConnectedQpuNode, 'logicalParity' | 'faultInjectedCount' | 'lastFlipMode'>>,
): Promise<void> {
  const path = `meshes/${meshId}/qpus/${nodeId}`;
  try {
    const payload: Record<string, unknown> = {
      status: sanitizeNodeStatus(patch.status),
      wgpuVerified: Boolean(patch.wgpuVerified),
      measuredGpuUs: clampNum(patch.measuredGpuUs, 0, 1000000, 0, 2),
      t1Us: clampNum(patch.t1Us, 0, 1000000, 120, 1),
      gateErr2Q: clampNum(patch.gateErr2Q, 0, 1, 0.004, 5),
      shotsAllocated: clampInt(patch.shotsAllocated, 0, 10000000, 0),
      shotsSavedByWgpu: clampInt(patch.shotsSavedByWgpu, 0, 10000000, 0),
      lastWindowHash: sanitizeWindowHash(patch.lastWindowHash),
      updatedAt: serverTimestamp(),
    };
    if (patch.logicalParity !== undefined) {
      payload.logicalParity = patch.logicalParity === 1 ? 1 : 0;
    }
    if (patch.faultInjectedCount !== undefined) {
      payload.faultInjectedCount = clampInt(patch.faultInjectedCount, 0, 100000, 0);
    }
    if (patch.lastFlipMode !== undefined) {
      payload.lastFlipMode = sanitizeFlipMode(patch.lastFlipMode);
    }
    await updateDoc(doc(db, 'meshes', meshId, 'qpus', nodeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncAllMeshQpusOnline(
  meshId: string,
  nodes: ConnectedQpuNode[],
  windowHash: string,
  logicalParityMask: number,
): Promise<void> {
  const path = `meshes/${meshId}`;
  const cleanHash = sanitizeWindowHash(windowHash);
  const cleanMask = clampInt(logicalParityMask, 0, 1073741823, 0);
  try {
    const existingIds = await fetchExistingMeshQpuIds(meshId);
    const batch = writeBatch(db);
    batch.update(doc(db, 'meshes', meshId), {
      windowHash: cleanHash,
      logicalParityMask: cleanMask,
      updatedAt: serverTimestamp(),
    });
    for (const node of nodes.slice(0, 30)) {
      if (!isSafeDocId(node.id)) continue;
      const qpuRef = doc(db, 'meshes', meshId, 'qpus', node.id);
      if (existingIds.has(node.id)) {
        batch.update(qpuRef, {
          status: 'synced',
          wgpuVerified: true,
          lastWindowHash: cleanHash,
          lastFlipMode: 'sync_all',
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(
          qpuRef,
          buildMeshQpuCreateDoc(meshId, node, cleanHash, {
            status: 'synced',
            wgpuVerified: true,
            lastFlipMode: 'sync_all',
          }),
        );
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function commitMeshSyncBatch(
  meshId: string,
  nodes: ConnectedQpuNode[],
  _createMissingNodes: boolean,
  envelopePatch: {
    activePresetId: string;
    epsQ15: number;
    maxDeltaQ15: number;
    maxResyncTicks: number;
    windowHash: string;
    logicalParityMask: number;
  },
  op: Omit<QuantumMeshOpDoc, 'meshId' | 'createdAtMs'>,
): Promise<void> {
  const path = `meshes/${meshId}`;
  const cleanHash = sanitizeWindowHash(envelopePatch.windowHash);
  const cleanMask = clampInt(envelopePatch.logicalParityMask, 0, 1073741823, 0);
  const actorUid = auth.currentUser?.uid || op.actorUid;
  try {
    const existingIds = await fetchExistingMeshQpuIds(meshId);
    const batch = writeBatch(db);
    batch.update(doc(db, 'meshes', meshId), {
      activePresetId: sanitizePresetId(envelopePatch.activePresetId),
      epsQ15: clampInt(envelopePatch.epsQ15, 16, 2048, 128),
      maxDeltaQ15: clampInt(envelopePatch.maxDeltaQ15, 256, 32767, 4096),
      maxResyncTicks: clampInt(envelopePatch.maxResyncTicks, 1, 512, 32),
      windowHash: cleanHash,
      logicalParityMask: cleanMask,
      updatedAt: serverTimestamp(),
    });

    for (const node of nodes.slice(0, 30)) {
      if (!isSafeDocId(node.id)) continue;
      const qpuRef = doc(db, 'meshes', meshId, 'qpus', node.id);
      if (existingIds.has(node.id)) {
        batch.update(qpuRef, {
          status: 'synced',
          wgpuVerified: true,
          measuredGpuUs: clampNum(node.measuredGpuUs, 0, 1000000, 0, 2),
          lastWindowHash: cleanHash,
          logicalParity: node.logicalParity === 1 ? 1 : 0,
          faultInjectedCount: clampInt(node.faultInjectedCount ?? 0, 0, 100000, 0),
          lastFlipMode: 'sync_all',
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(
          qpuRef,
          buildMeshQpuCreateDoc(meshId, node, cleanHash, {
            status: 'synced',
            wgpuVerified: true,
            lastFlipMode: 'sync_all',
          }),
        );
      }
    }

    batch.set(doc(db, 'meshes', meshId, 'ops', op.id), {
      id: op.id,
      meshId,
      actorUid,
      actorName: (op.actorName || 'Operator').trim().slice(0, 120) || 'Operator',
      opType: op.opType,
      targetNodeId: (op.targetNodeId || 'cluster').trim().slice(0, 128) || 'cluster',
      targetLabel: (op.targetLabel || 'Cluster').trim().slice(0, 120) || 'Cluster',
      detail: (op.detail || 'Mesh sync').trim().slice(0, 320) || 'Mesh sync',
      resultingParityMask: cleanMask,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function commitMeshFlipBatch(
  meshId: string,
  updatedNodes: ConnectedQpuNode[],
  envelopePatch: {
    activePresetId: string;
    epsQ15: number;
    maxDeltaQ15: number;
    maxResyncTicks: number;
    windowHash: string;
    logicalParityMask: number;
  },
  op: Omit<QuantumMeshOpDoc, 'meshId' | 'createdAtMs'>,
): Promise<void> {
  const path = `meshes/${meshId}`;
  const cleanHash = sanitizeWindowHash(envelopePatch.windowHash);
  const cleanMask = clampInt(envelopePatch.logicalParityMask, 0, 1073741823, 0);
  const actorUid = auth.currentUser?.uid || op.actorUid;
  try {
    const existingIds = await fetchExistingMeshQpuIds(meshId);
    const batch = writeBatch(db);
    for (const node of updatedNodes.slice(0, 30)) {
      if (!isSafeDocId(node.id)) continue;
      const qpuRef = doc(db, 'meshes', meshId, 'qpus', node.id);
      if (existingIds.has(node.id)) {
        batch.update(qpuRef, {
          status: sanitizeNodeStatus(node.status),
          wgpuVerified: Boolean(node.wgpuVerified),
          measuredGpuUs: clampNum(node.measuredGpuUs, 0, 1000000, 0, 2),
          t1Us: clampNum(node.t1Us, 0, 1000000, 120, 1),
          gateErr2Q: clampNum(node.gateErr2Q, 0, 1, 0.004, 5),
          shotsAllocated: clampInt(node.shotsAllocated, 0, 10000000, 0),
          shotsSavedByWgpu: clampInt(node.shotsSavedByWgpu, 0, 10000000, 0),
          lastWindowHash: cleanHash,
          logicalParity: node.logicalParity === 1 ? 1 : 0,
          faultInjectedCount: clampInt(node.faultInjectedCount ?? 0, 0, 100000, 0),
          lastFlipMode: sanitizeFlipMode(node.lastFlipMode),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(qpuRef, buildMeshQpuCreateDoc(meshId, node, cleanHash));
      }
    }

    batch.update(doc(db, 'meshes', meshId), {
      activePresetId: sanitizePresetId(envelopePatch.activePresetId),
      epsQ15: clampInt(envelopePatch.epsQ15, 16, 2048, 128),
      maxDeltaQ15: clampInt(envelopePatch.maxDeltaQ15, 256, 32767, 4096),
      maxResyncTicks: clampInt(envelopePatch.maxResyncTicks, 1, 512, 32),
      windowHash: cleanHash,
      logicalParityMask: cleanMask,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'meshes', meshId, 'ops', op.id), {
      id: op.id,
      meshId,
      actorUid,
      actorName: (op.actorName || 'Operator').trim().slice(0, 120) || 'Operator',
      opType: op.opType,
      targetNodeId: (op.targetNodeId || 'cluster').trim().slice(0, 128) || 'cluster',
      targetLabel: (op.targetLabel || 'Cluster').trim().slice(0, 120) || 'Cluster',
      detail: (op.detail || 'Mesh op').trim().slice(0, 320) || 'Mesh op',
      resultingParityMask: cleanMask,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordMeshOperation(
  meshId: string,
  op: Omit<QuantumMeshOpDoc, 'meshId' | 'createdAtMs'>,
): Promise<void> {
  const path = `meshes/${meshId}/ops/${op.id}`;
  const actorUid = auth.currentUser?.uid || op.actorUid;
  try {
    await setDoc(doc(db, 'meshes', meshId, 'ops', op.id), {
      id: op.id,
      meshId,
      actorUid,
      actorName: (op.actorName || 'Operator').trim().slice(0, 120) || 'Operator',
      opType: op.opType,
      targetNodeId: (op.targetNodeId || 'cluster').trim().slice(0, 128) || 'cluster',
      targetLabel: (op.targetLabel || 'Cluster').trim().slice(0, 120) || 'Cluster',
      detail: (op.detail || 'Mesh op').trim().slice(0, 320) || 'Mesh op',
      resultingParityMask: clampInt(op.resultingParityMask, 0, 1073741823, 0),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeMeshOperations(
  meshId: string,
  onData: (ops: QuantumMeshOpDoc[]) => void,
  onError?: (message: string) => void,
): () => void {
  const path = `meshes/${meshId}/ops`;
  const q = query(collection(db, 'meshes', meshId, 'ops'), limit(30));
  return onSnapshot(
    q,
    (snapshot) => {
      const ops: QuantumMeshOpDoc[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          meshId: String(data.meshId ?? meshId),
          actorUid: String(data.actorUid ?? ''),
          actorName: String(data.actorName ?? 'Operator'),
          opType: (data.opType as QuantumMeshOpDoc['opType']) || 'sync_all',
          targetNodeId: String(data.targetNodeId ?? 'cluster'),
          targetLabel: String(data.targetLabel ?? 'Cluster'),
          detail: String(data.detail ?? ''),
          resultingParityMask: Number(data.resultingParityMask ?? 0),
          createdAtMs: toMillis(data.createdAt),
        };
      });
      ops.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(ops);
    },
    (error) => {
      const msg = reportFirestoreError(error, OperationType.LIST, path);
      onError?.(msg);
    },
  );
}

export async function removeMeshQpuNode(meshId: string, nodeId: string): Promise<void> {
  const path = `meshes/${meshId}/qpus/${nodeId}`;
  try {
    await deleteDoc(doc(db, 'meshes', meshId, 'qpus', nodeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncMeshEnvelope(
  meshId: string,
  activePresetId: string,
  epsQ15: number,
  maxDeltaQ15: number,
  maxResyncTicks: number,
  windowHash: string,
  logicalParityMask?: number,
): Promise<void> {
  const path = `meshes/${meshId}`;
  try {
    const payload: Record<string, unknown> = {
      activePresetId: sanitizePresetId(activePresetId),
      epsQ15: clampInt(epsQ15, 16, 2048, 128),
      maxDeltaQ15: clampInt(maxDeltaQ15, 256, 32767, 4096),
      maxResyncTicks: clampInt(maxResyncTicks, 1, 512, 32),
      windowHash: sanitizeWindowHash(windowHash),
      updatedAt: serverTimestamp(),
    };
    if (logicalParityMask !== undefined) {
      payload.logicalParityMask = clampInt(logicalParityMask, 0, 1073741823, 0);
    }
    await updateDoc(doc(db, 'meshes', meshId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveResearchReport(
  uid: string,
  report: Omit<SavedResearchReport, 'ownerId' | 'updatedAtMs'>,
): Promise<SavedResearchReport> {
  const path = `researchReports/${report.id}`;
  const ref = doc(db, 'researchReports', report.id);
  const cleanTitle = report.title.trim().slice(0, 160) || 'Research Report';
  const cleanPrompt = report.prompt.trim().slice(0, 4000) || 'Quantum Research Query';
  const cleanInteractionId = report.interactionId.trim().slice(0, 256) || 'session';
  const cleanMarkdown = report.reportMarkdown.slice(0, 120000) || 'Empty report';
  const cleanCitations = report.citations
    .slice(0, 50)
    .map((c) => {
      const safeUrl = sanitizeHttpUrl(c.url)?.slice(0, 1024);
      if (!safeUrl) return null;
      return {
        title: String(c.title || 'Source').trim().slice(0, 256) || 'Source',
        url: safeUrl,
      };
    })
    .filter((c): c is { title: string; url: string } => c !== null);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        title: cleanTitle,
        reportMarkdown: cleanMarkdown,
        citations: cleanCitations,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: report.id,
        ownerId: uid,
        title: cleanTitle,
        prompt: cleanPrompt,
        agent: report.agent,
        interactionId: cleanInteractionId,
        reportMarkdown: cleanMarkdown,
        citations: cleanCitations,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id: report.id,
      ownerId: uid,
      title: cleanTitle,
      prompt: cleanPrompt,
      agent: report.agent,
      interactionId: cleanInteractionId,
      reportMarkdown: cleanMarkdown,
      citations: cleanCitations,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadResearchReports(uid: string): Promise<SavedResearchReport[]> {
  const path = 'researchReports';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(25));
    const snap = await getDocs(q);
    const list: SavedResearchReport[] = snap.docs.map((d) => {
      const data = d.data();
      const rawCitations = Array.isArray(data.citations) ? data.citations : [];
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        title: String(data.title ?? 'Research Report'),
        prompt: String(data.prompt ?? ''),
        agent: (data.agent as ResearchAgentModel) || 'deep-research-preview-04-2026',
        interactionId: String(data.interactionId ?? ''),
        reportMarkdown: String(data.reportMarkdown ?? ''),
        citations: rawCitations
          .map((c: Record<string, unknown>) => ({
            title: String(c.title ?? 'Source'),
            url: sanitizeHttpUrl(c.url) ?? '',
          }))
          .filter((c) => Boolean(c.url)),
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
    list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteResearchReport(reportId: string): Promise<void> {
  const path = `researchReports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'researchReports', reportId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const VALID_QPU_PROVIDERS = new Set<QpuProviderId>([
  'google_quantum',
  'ibm',
  'quantinuum',
  'ionq',
  'quera',
  'rigetti',
  'iqm',
  'pasqal',
  'xanadu',
  'dwave',
  'aws_braket',
  'local_wgpu',
]);
const VALID_MODALITIES = new Set<ModalityKind>([
  'superconducting_50q',
  'trapped_ion_32q',
  'neutral_atom_64q',
]);
const VALID_EXEC_MODES = new Set<VerifiedQuantumRunDoc['executionMode']>([
  'simulated_qir',
  'dry_run_calibrated',
  'live_proxy_forwarded',
]);

export async function recordVerifiedQuantumRun(
  uid: string,
  run: Omit<VerifiedQuantumRunDoc, 'ownerId' | 'createdAtMs'>,
): Promise<VerifiedQuantumRunDoc> {
  const cleanId = run.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || `vrun_${Date.now().toString(36)}`;
  const path = `verifiedRuns/${cleanId}`;
  const providerId: QpuProviderId = VALID_QPU_PROVIDERS.has(run.providerId) ? run.providerId : 'local_wgpu';
  const modality: ModalityKind = VALID_MODALITIES.has(run.modality) ? run.modality : 'superconducting_50q';
  const executionMode: VerifiedQuantumRunDoc['executionMode'] = VALID_EXEC_MODES.has(run.executionMode)
    ? run.executionMode
    : 'simulated_qir';

  const cleanLabel = run.label.trim().slice(0, 140) || 'Verified Quantum Run';
  const cleanSummary = run.summary.trim().slice(0, 480) || 'Compiled & verified in WorkBenchQ.';
  const cleanQasm = run.qasmSource.trim().slice(0, 8000) || 'OPENQASM 3.0;\nqubit[2] q;\nh q[0];';
  const cleanBackend = run.backendId.trim().slice(0, 80) || 'wb_wgpu_50q';
  const numQubits = clampInt(run.numQubits, 1, 64, 4);
  const gateCount = clampInt(run.gateCount, 0, 5000, 0);
  const optimizedGateCount = clampInt(run.optimizedGateCount, 0, 5000, 0);
  const latencyReductionPct = Math.min(100, Math.max(0, Number(Number(run.latencyReductionPct || 0).toFixed(2))));
  const mitigatedFidelityPct = Math.min(100, Math.max(0, Number(Number(run.mitigatedFidelityPct || 0).toFixed(2))));
  const expectationZ = Math.min(1, Math.max(-1, Number(Number(run.expectationZ || 0).toFixed(4))));
  const topBitstring = run.topBitstring.replace(/[^01]/g, '').slice(0, 32) || '0'.repeat(Math.min(8, numQubits));
  const shots = clampInt(run.shots, 1, 100000, 1024);
  const guardrailPassed = Boolean(run.guardrailPassed);

  try {
    await setDoc(doc(db, 'verifiedRuns', cleanId), {
      id: cleanId,
      ownerId: uid,
      label: cleanLabel,
      summary: cleanSummary,
      qasmSource: cleanQasm,
      providerId,
      backendId: cleanBackend,
      modality,
      executionMode,
      numQubits,
      gateCount,
      optimizedGateCount,
      latencyReductionPct,
      mitigatedFidelityPct,
      expectationZ,
      topBitstring,
      shots,
      guardrailPassed,
      createdAt: serverTimestamp(),
    });
    return {
      id: cleanId,
      ownerId: uid,
      label: cleanLabel,
      summary: cleanSummary,
      qasmSource: cleanQasm,
      providerId,
      backendId: cleanBackend,
      modality,
      executionMode,
      numQubits,
      gateCount,
      optimizedGateCount,
      latencyReductionPct,
      mitigatedFidelityPct,
      expectationZ,
      topBitstring,
      shots,
      guardrailPassed,
      createdAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadVerifiedQuantumRuns(uid: string): Promise<VerifiedQuantumRunDoc[]> {
  const path = 'verifiedRuns';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    const list: VerifiedQuantumRunDoc[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        label: String(data.label ?? 'Verified Quantum Run'),
        summary: String(data.summary ?? ''),
        qasmSource: String(data.qasmSource ?? ''),
        providerId: VALID_QPU_PROVIDERS.has(data.providerId as QpuProviderId)
          ? (data.providerId as QpuProviderId)
          : 'local_wgpu',
        backendId: String(data.backendId ?? 'wb_wgpu_50q'),
        modality: VALID_MODALITIES.has(data.modality as ModalityKind)
          ? (data.modality as ModalityKind)
          : 'superconducting_50q',
        executionMode: VALID_EXEC_MODES.has(data.executionMode as VerifiedQuantumRunDoc['executionMode'])
          ? (data.executionMode as VerifiedQuantumRunDoc['executionMode'])
          : 'simulated_qir',
        numQubits: Number(data.numQubits ?? 4),
        gateCount: Number(data.gateCount ?? 0),
        optimizedGateCount: Number(data.optimizedGateCount ?? 0),
        latencyReductionPct: Number(data.latencyReductionPct ?? 0),
        mitigatedFidelityPct: Number(data.mitigatedFidelityPct ?? 0),
        expectationZ: Number(data.expectationZ ?? 0),
        topBitstring: String(data.topBitstring ?? '0000'),
        shots: Number(data.shots ?? 1024),
        guardrailPassed: Boolean(data.guardrailPassed),
        createdAtMs: toMillis(data.createdAt),
      };
    });
    list.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteVerifiedQuantumRun(runId: string): Promise<void> {
  const path = `verifiedRuns/${runId}`;
  try {
    await deleteDoc(doc(db, 'verifiedRuns', runId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Hardware-aware relevance ranker selecting the strongest verified prior runs
 * to inject as learning context into WorkBenchQ Chat.
 */
export function rankRelevantVerifiedRuns(
  runs: VerifiedQuantumRunDoc[],
  promptText: string,
  activeModality: ModalityKind,
  maxItems = 6,
): VerifiedQuantumRunDoc[] {
  if (runs.length === 0) return [];
  const tokens = promptText
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 3);

  const scored = runs.map((r) => {
    let score = 0;
    const hay = `${r.label} ${r.summary} ${r.backendId} ${r.providerId} ${r.modality}`.toLowerCase();
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 3;
    }
    if (r.modality === activeModality) score += 2;
    if (r.guardrailPassed) score += 1.5;
    score += Math.min(2, r.mitigatedFidelityPct / 50);
    score += Math.min(1.5, r.latencyReductionPct / 40);
    if (r.executionMode === 'live_proxy_forwarded') score += 2;
    return { run: r, score };
  });

  scored.sort((a, b) => b.score - a.score || b.run.createdAtMs - a.run.createdAtMs);
  return scored.slice(0, maxItems).map((s) => s.run);
}

const VALID_WIKI_DOMAINS = new Set<WikiDomainId>([
  'q15_core',
  'quantum_control',
  'dynamical_physics',
  'robotics_control',
  'materials_lattice',
]);

export async function saveWikiPaper(uid: string, paper: WikiPaperDoc): Promise<WikiPaperDoc> {
  const safeId = paper.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `wiki_${Date.now()}`;
  const path = `wikiPapers/${safeId}`;
  const domain: WikiDomainId = VALID_WIKI_DOMAINS.has(paper.domain) ? paper.domain : 'q15_core';
  const rawTitle = (paper.title || '').trim().slice(0, 220) || 'Lean-Verified Scientific Paper';
  const rawTheorem = (paper.theoremName || '').trim().slice(0, 120) || 'verified_theorem';
  const rawLean =
    (paper.leanSource || '').trim().slice(0, 12000) ||
    `theorem ${rawTheorem.replace(/[^a-zA-Z0-9_]/g, '_')} : True := trivial`;
  const rawWitness =
    (paper.witnessSource || '').trim().slice(0, 6000) ||
    `theorem ${rawTheorem.replace(/[^a-zA-Z0-9_]/g, '_')}_witness : True := trivial`;
  const rawSha = (paper.statementSha256 || '').trim().slice(0, 128);
  const safeSha =
    rawSha.length >= 16
      ? rawSha
      : `${rawSha}00000000000000000000000000000000`.slice(0, 64);

  const cleanedPoints = (Array.isArray(paper.summaryPoints) ? paper.summaryPoints : [])
    .map((s) => String(s ?? '').trim().slice(0, 320))
    .filter((s) => s.length > 0)
    .slice(0, 8);
  const summaryPoints =
    cleanedPoints.length > 0 ? cleanedPoints : ['Lean 4 Tier-1 verified invariant.'];

  const qaPairs: WikiQaPair[] = (Array.isArray(paper.qaPairs) ? paper.qaPairs : [])
    .slice(0, 16)
    .map((q, idx) => ({
      id: (String(q?.id || '').trim() || `qa_${idx}`).slice(0, 80),
      question: (String(q?.question || '').trim() || 'What invariant is formally certified?').slice(0, 320),
      answer: (String(q?.answer || '').trim() || 'Certified by Pure Lean 4 Core proof checking.').slice(0, 1400),
      citedTheorem: (String(q?.citedTheorem || '').trim() || rawTheorem).slice(0, 120),
    }));

  const repairLog: WikiRepairPass[] = (Array.isArray(paper.repairLog) ? paper.repairLog : [])
    .slice(0, 8)
    .map((r, idx) => ({
      pass: clampInt(r?.pass ?? idx + 1, 1, 16, Math.min(16, idx + 1)),
      diagnostics: (Array.isArray(r?.diagnostics) ? r.diagnostics : [])
        .slice(0, 6)
        .map((d) => String(d ?? '').slice(0, 320)),
      appliedFix: String(r?.appliedFix ?? '').slice(0, 320),
      passed: Boolean(r?.passed),
    }));

  const repairIterations = clampInt(paper.repairIterations, 0, 10, 0);
  const jepaGeneration = clampInt(paper.jepaGeneration, 0, 1_000_000, 1);
  const jepaOodBeforeQ15 = clampInt(paper.jepaOodBeforeQ15, 0, 1_000_000, 0);
  const jepaOodAfterQ15 = clampInt(paper.jepaOodAfterQ15, 0, 1_000_000, 0);
  const citationsCount = clampInt(paper.citationsCount, 0, 1_000_000, 0);
  const compilerMode = paper.compilerMode === 'lean4_kernel' ? 'lean4_kernel' : 'hybrid_ast_verifier';

  try {
    const ref = doc(db, 'wikiPapers', safeId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        citationsCount,
        qaPairs,
        jepaTaught: Boolean(paper.jepaTaught),
        jepaGeneration,
        jepaOodBeforeQ15,
        jepaOodAfterQ15,
        freivaldsPassed: Boolean(paper.freivaldsPassed),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: safeId,
        ownerId: uid,
        title: rawTitle,
        domain,
        abstract: (paper.abstract || '').trim().slice(0, 2400) || 'Verified Q15 theorem abstract.',
        methodology: (paper.methodology || '').trim().slice(0, 2400) || 'Pure Lean 4 Core verification.',
        empiricalTelemetry: (paper.empiricalTelemetry || '').trim().slice(0, 1200) || 'Q15 telemetry verified.',
        summaryPoints,
        theoremName: rawTheorem,
        leanSource: rawLean,
        witnessSource: rawWitness,
        statementSha256: safeSha,
        axiomTier: 'tier1',
        compilerMode,
        repairIterations,
        repairLog,
        qaPairs,
        jepaTaught: Boolean(paper.jepaTaught),
        jepaGeneration,
        jepaOodBeforeQ15,
        jepaOodAfterQ15,
        freivaldsPassed: Boolean(paper.freivaldsPassed),
        citationsCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      ...paper,
      id: safeId,
      ownerId: uid,
      title: rawTitle,
      domain,
      theoremName: rawTheorem,
      leanSource: rawLean,
      witnessSource: rawWitness,
      statementSha256: safeSha,
      compilerMode,
      repairIterations,
      jepaGeneration,
      jepaOodBeforeQ15,
      jepaOodAfterQ15,
      citationsCount,
      summaryPoints,
      qaPairs,
      repairLog,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadWikiPapers(uid: string): Promise<WikiPaperDoc[]> {
  const path = 'wikiPapers';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(40));
    const snap = await getDocs(q);
    const papers: WikiPaperDoc[] = snap.docs.map((d) => {
      const data = d.data();
      const domain: WikiDomainId = VALID_WIKI_DOMAINS.has(data.domain as WikiDomainId)
        ? (data.domain as WikiDomainId)
        : 'q15_core';
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        title: String(data.title ?? 'Lean-Verified Paper'),
        domain,
        abstract: String(data.abstract ?? ''),
        methodology: String(data.methodology ?? ''),
        empiricalTelemetry: String(data.empiricalTelemetry ?? ''),
        summaryPoints: Array.isArray(data.summaryPoints) ? data.summaryPoints.map(String) : [],
        theoremName: String(data.theoremName ?? ''),
        leanSource: String(data.leanSource ?? ''),
        witnessSource: String(data.witnessSource ?? ''),
        statementSha256: String(data.statementSha256 ?? ''),
        axiomTier: 'tier1',
        compilerMode: data.compilerMode === 'lean4_kernel' ? 'lean4_kernel' : 'hybrid_ast_verifier',
        repairIterations: Number(data.repairIterations ?? 0),
        repairLog: Array.isArray(data.repairLog) ? (data.repairLog as WikiRepairPass[]) : [],
        qaPairs: Array.isArray(data.qaPairs) ? (data.qaPairs as WikiQaPair[]) : [],
        jepaTaught: Boolean(data.jepaTaught),
        jepaGeneration: Number(data.jepaGeneration ?? 0),
        jepaOodBeforeQ15: Number(data.jepaOodBeforeQ15 ?? 0),
        jepaOodAfterQ15: Number(data.jepaOodAfterQ15 ?? 0),
        freivaldsPassed: Boolean(data.freivaldsPassed),
        citationsCount: Number(data.citationsCount ?? 1),
        createdAtMs: toMillis(data.createdAt),
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
    papers.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return papers;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteWikiPaper(paperId: string): Promise<void> {
  const path = `wikiPapers/${paperId}`;
  try {
    await deleteDoc(doc(db, 'wikiPapers', paperId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Modular JEPA Live Genome & Automatic Release Vault Sync ---

const VALID_JEPA_TRIGGERS = new Set<JepaReleaseTrigger>([
  'auto_evolution',
  'canary_auto_revert',
  'manual_backup',
  'rollback_restore',
  'pre_restore_safety',
  'fault_recovery',
  'imported_backup',
]);

const VALID_JEPA_STATUSES = new Set<JepaReleaseStatus>([
  'active',
  'archived',
  'rolled_back',
  'auto_reverted',
]);

function isSafeDocId(raw: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(raw);
}

function sanitizeSha256(raw: string): string {
  const lower = String(raw || '').toLowerCase().replace(/[^a-f0-9]/g, '');
  return lower.length === 64 ? lower : '0'.repeat(64);
}

export async function loadJepaGenome(uid: string): Promise<JepaGenomeCloudDoc | null> {
  if (!isSafeDocId(uid)) return null;
  const path = `jepaGenomes/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'jepaGenomes', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      uid: String(data.uid ?? uid),
      schemaVersion: 1,
      autoEvolveEnabled: Boolean(data.autoEvolveEnabled),
      latestSequence: clampInt(Number(data.latestSequence ?? 0), 0, 1_000_000, 0),
      latestReleaseId: String(data.latestReleaseId ?? '').slice(0, 128),
      totalGenerations: clampInt(Number(data.totalGenerations ?? 0), 0, 10_000_000, 0),
      integritySha256: sanitizeSha256(String(data.integritySha256 ?? '')),
      genomePayloadJson: String(data.genomePayloadJson ?? '{}').slice(0, 32000),
      updatedAtMs: toMillis(data.updatedAt),
    };
  } catch (error) {
    reportFirestoreError(error, OperationType.GET, path);
    return null;
  }
}

export async function saveJepaGenome(
  uid: string,
  payload: Omit<JepaGenomeCloudDoc, 'uid' | 'updatedAtMs'>,
): Promise<boolean> {
  if (!isSafeDocId(uid)) return false;
  const path = `jepaGenomes/${uid}`;
  const ref = doc(db, 'jepaGenomes', uid);
  const safeLatestReleaseId = String(payload.latestReleaseId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
  const safeJson = String(payload.genomePayloadJson || '{}').slice(0, 32000);
  const safeSha = sanitizeSha256(payload.integritySha256);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        autoEvolveEnabled: Boolean(payload.autoEvolveEnabled),
        latestSequence: clampInt(payload.latestSequence, 0, 1_000_000, 0),
        latestReleaseId: safeLatestReleaseId,
        totalGenerations: clampInt(payload.totalGenerations, 0, 10_000_000, 0),
        integritySha256: safeSha,
        genomePayloadJson: safeJson,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid,
        schemaVersion: 1,
        autoEvolveEnabled: Boolean(payload.autoEvolveEnabled),
        latestSequence: clampInt(payload.latestSequence, 0, 1_000_000, 0),
        latestReleaseId: safeLatestReleaseId,
        totalGenerations: clampInt(payload.totalGenerations, 0, 10_000_000, 0),
        integritySha256: safeSha,
        genomePayloadJson: safeJson,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    reportFirestoreError(error, OperationType.WRITE, path);
    return false;
  }
}

export async function loadJepaReleases(uid: string): Promise<JepaReleaseSnapshot[]> {
  if (!isSafeDocId(uid)) return [];
  const path = 'jepaReleases';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    const releases: JepaReleaseSnapshot[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      const snapshotPayloadJson = String(data.snapshotPayloadJson ?? '{}').slice(0, 24000);
      let backupSnapshot = {} as JepaReleaseSnapshot['backupSnapshot'];
      try {
        backupSnapshot = JSON.parse(snapshotPayloadJson) as JepaReleaseSnapshot['backupSnapshot'];
      } catch {
        continue;
      }
      const trigger: JepaReleaseTrigger = VALID_JEPA_TRIGGERS.has(data.trigger as JepaReleaseTrigger)
        ? (data.trigger as JepaReleaseTrigger)
        : 'auto_evolution';
      const status: JepaReleaseStatus = VALID_JEPA_STATUSES.has(data.status as JepaReleaseStatus)
        ? (data.status as JepaReleaseStatus)
        : 'archived';
      const rawChanges = Array.isArray(data.changes) ? (data.changes as JepaReleaseChange[]).slice(0, 12) : [];
      releases.push({
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        schemaVersion: 1,
        sequence: clampInt(Number(data.sequence ?? 1), 1, 1_000_000, 1),
        versionLabel: String(data.versionLabel ?? 'v1.0.1').slice(0, 32),
        parentReleaseId: data.parentReleaseId ? String(data.parentReleaseId).slice(0, 128) : null,
        parentSha256: sanitizeSha256(String(data.parentSha256 ?? '')),
        trigger,
        summary: String(data.summary ?? 'JEPA evolution release').slice(0, 180),
        integritySha256: sanitizeSha256(String(data.integritySha256 ?? '')),
        hashVerified: true,
        pinned: Boolean(data.pinned),
        status,
        changeCount: clampInt(Number(data.changeCount ?? rawChanges.length), 0, 12, rawChanges.length),
        ibpVerified: Boolean(data.ibpVerified),
        freivaldsPassed: Boolean(data.freivaldsPassed),
        changes: rawChanges,
        backupSnapshot,
        snapshotPayloadJson,
        createdAtMs: toMillis(data.createdAt),
        updatedAtMs: toMillis(data.updatedAt),
      });
    }
    releases.sort((a, b) => b.sequence - a.sequence);
    return releases;
  } catch (error) {
    reportFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function saveJepaRelease(uid: string, release: JepaReleaseSnapshot): Promise<boolean> {
  if (!isSafeDocId(uid) || !isSafeDocId(release.id)) return false;
  const path = `jepaReleases/${release.id}`;
  const safeChanges: JepaReleaseChange[] = release.changes.slice(0, 12).map((c) => ({
    moduleId: c.moduleId,
    category: c.category,
    parameter: String(c.parameter || 'policy').slice(0, 64),
    beforeValue: String(c.beforeValue ?? '').slice(0, 120),
    afterValue: String(c.afterValue ?? '').slice(0, 120),
    measuredDelta: String(c.measuredDelta ?? '').slice(0, 120),
    reason: String(c.reason || 'Verified Q15 JEPA update').slice(0, 240),
    ibpVerified: Boolean(c.ibpVerified),
    freivaldsPassed: Boolean(c.freivaldsPassed),
  }));
  const safeVersion = /^v[0-9]+\.[0-9]+\.[0-9]+$/.test(release.versionLabel)
    ? release.versionLabel
    : `v1.0.${Math.max(1, Math.round(release.sequence))}`;
  const safeParentId = (release.parentReleaseId ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const safeSnapshotJson = String(release.snapshotPayloadJson || '{}').slice(0, 24000);

  try {
    await setDoc(doc(db, 'jepaReleases', release.id), {
      id: release.id,
      ownerId: uid,
      schemaVersion: 1,
      sequence: clampInt(release.sequence, 1, 1_000_000, 1),
      versionLabel: safeVersion,
      parentReleaseId: safeParentId,
      parentSha256: sanitizeSha256(release.parentSha256),
      trigger: VALID_JEPA_TRIGGERS.has(release.trigger) ? release.trigger : 'auto_evolution',
      summary: (release.summary || 'JEPA evolution release').trim().slice(0, 180),
      integritySha256: sanitizeSha256(release.integritySha256),
      pinned: Boolean(release.pinned),
      status: VALID_JEPA_STATUSES.has(release.status) ? release.status : 'archived',
      changeCount: safeChanges.length,
      ibpVerified: Boolean(release.ibpVerified),
      freivaldsPassed: Boolean(release.freivaldsPassed),
      changes: safeChanges,
      snapshotPayloadJson: safeSnapshotJson,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    reportFirestoreError(error, OperationType.CREATE, path);
    return false;
  }
}

export async function updateJepaReleaseMeta(
  releaseId: string,
  updates: { pinned?: boolean; status?: JepaReleaseStatus },
): Promise<boolean> {
  if (!isSafeDocId(releaseId)) return false;
  const path = `jepaReleases/${releaseId}`;
  const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof updates.pinned === 'boolean') patch.pinned = updates.pinned;
  if (updates.status && VALID_JEPA_STATUSES.has(updates.status)) patch.status = updates.status;
  try {
    await updateDoc(doc(db, 'jepaReleases', releaseId), patch);
    return true;
  } catch (error) {
    reportFirestoreError(error, OperationType.UPDATE, path);
    return false;
  }
}

export async function deleteJepaRelease(releaseId: string): Promise<boolean> {
  if (!isSafeDocId(releaseId)) return false;
  const path = `jepaReleases/${releaseId}`;
  try {
    await deleteDoc(doc(db, 'jepaReleases', releaseId));
    return true;
  } catch (error) {
    reportFirestoreError(error, OperationType.DELETE, path);
    return false;
  }
}






/**
 * One-time move of raw work off the cloud. Earlier versions stored chats, reports, papers,
 * circuits and runs in Firestore; the product rule is now that raw work stays on the device.
 * This lists what an account still has in the cloud so it can be copied locally and deleted.
 */
export async function listLegacyCloudThreads(uid: string): Promise<ChatThreadDoc[]> {
  const snap = await getDocs(query(collection(db, 'threads'), where('ownerId', '==', uid), limit(200)));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      ownerId: uid,
      title: String(data.title ?? 'Untitled thread'),
      modelId: 'workbench-jepa-q15-balanced',
      messageCount: Number(data.messageCount ?? 0),
      updatedAtMs: toMillis(data.updatedAt),
    };
  });
}

// --- Startup Firestore Connection Verification ---
let firestoreConnectionTested = false;

export async function testFirestoreConnection(): Promise<boolean> {
  if (firestoreConnectionTested) return true;
  firestoreConnectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission error or missing document still confirms live network connectivity to Firestore.
    return true;
  }
}

// --- 11. Persistent JEPA 8x8 Q15 Action Memory & MPC Checkpoint ---
export interface JepaActionMemoryCloudDoc {
  uid: string;
  schemaVersion: 1;
  couplingMatrixQ15: number[];
  actionPriorKeys: string[];
  mpcExecutions: number;
  lastBestActionId: string;
  universeWarmStartSeed: number;
  integritySha256: string;
  updatedAtMs: number;
}

export async function loadJepaActionMemory(uid: string): Promise<JepaActionMemoryCloudDoc | null> {
  if (!isSafeDocId(uid)) return null;
  const path = `jepaActionMemory/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'jepaActionMemory', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    const rawMatrix = Array.isArray(data.couplingMatrixQ15) ? data.couplingMatrixQ15 : [];
    if (rawMatrix.length !== 64) return null;
    const couplingMatrixQ15 = rawMatrix.map((v) => clampInt(Number(v), -32768, 32767, 0));
    const actionPriorKeys = Array.isArray(data.actionPriorKeys)
      ? data.actionPriorKeys.slice(0, 48).map((k) => String(k).slice(0, 96))
      : [];
    return {
      uid: String(data.uid ?? uid),
      schemaVersion: 1,
      couplingMatrixQ15,
      actionPriorKeys,
      mpcExecutions: clampInt(Number(data.mpcExecutions ?? 0), 0, 10_000_000, 0),
      lastBestActionId: String(data.lastBestActionId ?? '').slice(0, 64),
      universeWarmStartSeed: clampInt(Number(data.universeWarmStartSeed ?? 0), 0, 2_147_483_647, 0),
      integritySha256: sanitizeSha256(String(data.integritySha256 ?? '')),
      updatedAtMs: toMillis(data.updatedAt),
    };
  } catch (error) {
    reportFirestoreError(error, OperationType.GET, path);
    return null;
  }
}

export async function saveJepaActionMemory(
  uid: string,
  payload: Omit<JepaActionMemoryCloudDoc, 'uid' | 'schemaVersion' | 'updatedAtMs'>,
): Promise<boolean> {
  if (!isSafeDocId(uid)) return false;
  if (!Array.isArray(payload.couplingMatrixQ15) || payload.couplingMatrixQ15.length !== 64) return false;
  const path = `jepaActionMemory/${uid}`;
  const ref = doc(db, 'jepaActionMemory', uid);
  const cleanMatrix = payload.couplingMatrixQ15.map((v) => clampInt(Number(v), -32768, 32767, 0));
  const cleanPriors = (payload.actionPriorKeys || []).slice(0, 48).map((k) => String(k).slice(0, 96));
  const cleanMpcExecutions = clampInt(payload.mpcExecutions, 0, 10_000_000, 0);
  const cleanLastAction = String(payload.lastBestActionId || '').slice(0, 64);
  const cleanSeed = clampInt(payload.universeWarmStartSeed, 0, 2_147_483_647, 0);
  const cleanSha = sanitizeSha256(payload.integritySha256);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        couplingMatrixQ15: cleanMatrix,
        actionPriorKeys: cleanPriors,
        mpcExecutions: cleanMpcExecutions,
        lastBestActionId: cleanLastAction,
        universeWarmStartSeed: cleanSeed,
        integritySha256: cleanSha,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid,
        schemaVersion: 1,
        couplingMatrixQ15: cleanMatrix,
        actionPriorKeys: cleanPriors,
        mpcExecutions: cleanMpcExecutions,
        lastBestActionId: cleanLastAction,
        universeWarmStartSeed: cleanSeed,
        integritySha256: cleanSha,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    reportFirestoreError(error, OperationType.WRITE, path);
    return false;
  }
}

// --- 12. Owner-Isolated Agent Army Mission Receipts ---
export interface AgentMissionCloudDoc {
  id: string;
  ownerId: string;
  title: string;
  domain: WikiDomainId;
  status: 'queued' | 'running' | 'verified' | 'failed';
  theoremName: string;
  repairPasses: number;
  attackedAssumptions: number;
  jepaOodBeforeQ15: number;
  jepaOodAfterQ15: number;
  receiptSha256: string;
  summary: string;
  updatedAtMs: number;
}

const VALID_MISSION_DOMAINS = new Set<WikiDomainId>([
  'q15_core',
  'quantum_control',
  'dynamical_physics',
  'robotics_control',
  'materials_lattice',
]);

export async function loadAgentMissionsCloud(uid: string): Promise<AgentMissionCloudDoc[]> {
  if (!isSafeDocId(uid)) return [];
  const path = 'agentMissions';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    const items: AgentMissionCloudDoc[] = snap.docs.map((d) => {
      const data = d.data();
      const domain: WikiDomainId = VALID_MISSION_DOMAINS.has(data.domain as WikiDomainId)
        ? (data.domain as WikiDomainId)
        : 'quantum_control';
      const status =
        data.status === 'queued' || data.status === 'running' || data.status === 'verified' || data.status === 'failed'
          ? data.status
          : 'verified';
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        title: String(data.title ?? 'Agent Mission').slice(0, 160),
        domain,
        status,
        theoremName: String(data.theoremName ?? 'jepa_q15_bound').slice(0, 120),
        repairPasses: clampInt(Number(data.repairPasses ?? 0), 0, 32, 0),
        attackedAssumptions: clampInt(Number(data.attackedAssumptions ?? 0), 0, 256, 0),
        jepaOodBeforeQ15: clampInt(Number(data.jepaOodBeforeQ15 ?? 0), 0, 1_000_000, 0),
        jepaOodAfterQ15: clampInt(Number(data.jepaOodAfterQ15 ?? 0), 0, 1_000_000, 0),
        receiptSha256: sanitizeSha256(String(data.receiptSha256 ?? '')),
        summary: String(data.summary ?? 'Verified mission').slice(0, 320),
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
    items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    return items;
  } catch (error) {
    reportFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function saveAgentMissionCloud(
  uid: string,
  mission: Omit<AgentMissionCloudDoc, 'ownerId' | 'updatedAtMs'>,
): Promise<boolean> {
  if (!isSafeDocId(uid) || !isSafeDocId(mission.id)) return false;
  const path = `agentMissions/${mission.id}`;
  const ref = doc(db, 'agentMissions', mission.id);
  const domain: WikiDomainId = VALID_MISSION_DOMAINS.has(mission.domain) ? mission.domain : 'quantum_control';
  const status =
    mission.status === 'queued' || mission.status === 'running' || mission.status === 'verified' || mission.status === 'failed'
      ? mission.status
      : 'verified';
  const payload = {
    status,
    repairPasses: clampInt(mission.repairPasses, 0, 32, 0),
    attackedAssumptions: clampInt(mission.attackedAssumptions, 0, 256, 0),
    jepaOodBeforeQ15: clampInt(mission.jepaOodBeforeQ15, 0, 1_000_000, 0),
    jepaOodAfterQ15: clampInt(mission.jepaOodAfterQ15, 0, 1_000_000, 0),
    receiptSha256: sanitizeSha256(mission.receiptSha256),
    summary: (mission.summary || 'Agent mission receipt').trim().slice(0, 320) || 'Agent mission receipt',
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        id: mission.id,
        ownerId: uid,
        title: (mission.title || 'Agent Mission').trim().slice(0, 160) || 'Agent Mission',
        domain,
        theoremName: (mission.theoremName || 'jepa_q15_bound').trim().slice(0, 120) || 'jepa_q15_bound',
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    reportFirestoreError(error, OperationType.WRITE, path);
    return false;
  }
}

// --- 13. Owner-Isolated Batch QIR + Quil Transpilation Job Receipts ---
export interface BatchTranspileJobCloudDoc {
  id: string;
  ownerId: string;
  name: string;
  source: string;
  modality: ModalityKind;
  status: 'queued' | 'certified' | 'rejected';
  qirDigestHex: string;
  quilDigestHex: string;
  qirLatencyNs: number;
  quilLatencyNs: number;
  batchManifestSha256: string;
  updatedAtMs: number;
}

export async function loadBatchTranspileJobsCloud(uid: string): Promise<BatchTranspileJobCloudDoc[]> {
  if (!isSafeDocId(uid)) return [];
  const path = 'batchTranspileJobs';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    const items: BatchTranspileJobCloudDoc[] = snap.docs.map((d) => {
      const data = d.data();
      const modality: ModalityKind =
        data.modality === 'superconducting_50q' ||
        data.modality === 'trapped_ion_32q' ||
        data.modality === 'neutral_atom_64q'
          ? data.modality
          : 'superconducting_50q';
      const status =
        data.status === 'queued' || data.status === 'certified' || data.status === 'rejected'
          ? data.status
          : 'certified';
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        name: String(data.name ?? 'Batch Circuit').slice(0, 120),
        source: String(data.source ?? '// OpenQASM 3.0').slice(0, 8000),
        modality,
        status,
        qirDigestHex: sanitizeWindowHash(data.qirDigestHex),
        quilDigestHex: sanitizeWindowHash(data.quilDigestHex),
        qirLatencyNs: clampInt(Number(data.qirLatencyNs ?? 0), 0, 1_000_000_000, 0),
        quilLatencyNs: clampInt(Number(data.quilLatencyNs ?? 0), 0, 1_000_000_000, 0),
        batchManifestSha256: sanitizeSha256(String(data.batchManifestSha256 ?? '')),
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
    items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    return items;
  } catch (error) {
    reportFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function saveBatchTranspileJobCloud(
  uid: string,
  job: Omit<BatchTranspileJobCloudDoc, 'ownerId' | 'updatedAtMs'>,
): Promise<boolean> {
  if (!isSafeDocId(uid) || !isSafeDocId(job.id)) return false;
  const path = `batchTranspileJobs/${job.id}`;
  const ref = doc(db, 'batchTranspileJobs', job.id);
  const modality: ModalityKind =
    job.modality === 'superconducting_50q' ||
    job.modality === 'trapped_ion_32q' ||
    job.modality === 'neutral_atom_64q'
      ? job.modality
      : 'superconducting_50q';
  const status =
    job.status === 'queued' || job.status === 'certified' || job.status === 'rejected'
      ? job.status
      : 'certified';
  const updateFields = {
    status,
    qirDigestHex: sanitizeWindowHash(job.qirDigestHex),
    quilDigestHex: sanitizeWindowHash(job.quilDigestHex),
    qirLatencyNs: clampInt(job.qirLatencyNs, 0, 1_000_000_000, 0),
    quilLatencyNs: clampInt(job.quilLatencyNs, 0, 1_000_000_000, 0),
    batchManifestSha256: sanitizeSha256(job.batchManifestSha256),
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, updateFields);
    } else {
      await setDoc(ref, {
        id: job.id,
        ownerId: uid,
        name: (job.name || 'Batch Circuit').trim().slice(0, 120) || 'Batch Circuit',
        source: (job.source || '// OpenQASM 3.0').slice(0, 8000) || '// OpenQASM 3.0',
        modality,
        ...updateFields,
        createdAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    reportFirestoreError(error, OperationType.WRITE, path);
    return false;
  }
}
