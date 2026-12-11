import {
  collection,
  deleteDoc,
  doc,
  getDoc,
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
    const safePhoto = sanitizeHttpUrl(user.photoURL);
    if (safePhoto) {
      payload.photoUrl = safePhoto.slice(0, 512);
    }

    try {
      await setDoc(ref, payload);
      return {
        uid: user.uid,
        email,
        displayName,
        photoUrl: user.photoURL || undefined,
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
          modelId: (data.modelId as ChatThreadDoc['modelId']) || 'workbench-jepa-q15-fast',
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
  modelId: ChatThreadDoc['modelId'] = 'workbench-jepa-q15-fast',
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
        modelId: String(data.modelId ?? 'workbench-jepa-q15-fast'),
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
    const rawJoin = joinCode.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 24);
    const cleanJoin = rawJoin.length >= 8 ? rawJoin : 'WB-SAFE2026';
    await setDoc(doc(db, 'meshes', meshId), {
      id: meshId,
      ownerId: uid,
      name: name.slice(0, 120) || 'Quantum Mesh',
      joinCode: cleanJoin,
      activePresetId: activePresetId.slice(0, 64),
      epsQ15: Math.min(2048, Math.max(16, Math.round(epsQ15))),
      maxDeltaQ15: Math.min(32767, Math.max(256, Math.round(maxDeltaQ15))),
      maxResyncTicks: Math.min(512, Math.max(1, Math.round(maxResyncTicks))),
      windowHash: windowHash.slice(0, 128),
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

export async function upsertMeshQpuNode(
  meshId: string,
  node: ConnectedQpuNode,
): Promise<void> {
  const path = `meshes/${meshId}/qpus/${node.id}`;
  const ref = doc(db, 'meshes', meshId, 'qpus', node.id);
  const cleanHash = (node.lastWindowHash || '00000000').padEnd(8, '0').slice(0, 128);
  const measuredGpuUs = Math.min(1000000, Math.max(0, Number(node.measuredGpuUs.toFixed(2))));
  const t1Us = Math.min(1000000, Math.max(0, Number(node.t1Us.toFixed(1))));
  const gateErr2Q = Math.min(1, Math.max(0, Number(node.gateErr2Q.toFixed(5))));
  const shotsAllocated = Math.min(10000000, Math.max(0, Math.round(node.shotsAllocated)));
  const shotsSavedByWgpu = Math.min(10000000, Math.max(0, Math.round(node.shotsSavedByWgpu)));
  const logicalParity = node.logicalParity === 1 ? 1 : 0;
  const faultInjectedCount = clampInt(node.faultInjectedCount ?? 0, 0, 100000, 0);
  const lastFlipMode = node.lastFlipMode ?? 'sync_all';

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        status: node.status,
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
      await setDoc(ref, {
        id: node.id,
        meshId,
        ownerId: node.ownerId,
        operatorName: node.operatorName.slice(0, 120) || 'Operator',
        providerId: node.providerId,
        providerName: node.providerName.slice(0, 80),
        backendId: node.backendId.slice(0, 80),
        modality: node.modality,
        transportMode: node.transportMode,
        endpointUrl: node.endpointUrl.slice(0, 256),
        qubitCapacity: clampInt(node.qubitCapacity, 1, 10000, 32),
        status: node.status,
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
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
      status: patch.status,
      wgpuVerified: Boolean(patch.wgpuVerified),
      measuredGpuUs: Number(patch.measuredGpuUs.toFixed(2)),
      t1Us: Number(patch.t1Us.toFixed(1)),
      gateErr2Q: Number(patch.gateErr2Q.toFixed(5)),
      shotsAllocated: Math.max(0, Math.round(patch.shotsAllocated)),
      shotsSavedByWgpu: Math.max(0, Math.round(patch.shotsSavedByWgpu)),
      lastWindowHash: (patch.lastWindowHash || '00000000').padEnd(8, '0').slice(0, 128),
      updatedAt: serverTimestamp(),
    };
    if (patch.logicalParity !== undefined) {
      payload.logicalParity = patch.logicalParity === 1 ? 1 : 0;
    }
    if (patch.faultInjectedCount !== undefined) {
      payload.faultInjectedCount = clampInt(patch.faultInjectedCount, 0, 100000, 0);
    }
    if (patch.lastFlipMode !== undefined) {
      payload.lastFlipMode = patch.lastFlipMode;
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
  const cleanHash = (windowHash || '00000000').padEnd(8, '0').slice(0, 128);
  const cleanMask = Math.min(1023, Math.max(0, Math.round(logicalParityMask)));
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'meshes', meshId), {
      windowHash: cleanHash,
      logicalParityMask: cleanMask,
      updatedAt: serverTimestamp(),
    });
    for (const node of nodes.slice(0, 30)) {
      batch.update(doc(db, 'meshes', meshId, 'qpus', node.id), {
        status: 'synced',
        wgpuVerified: true,
        lastWindowHash: cleanHash,
        lastFlipMode: 'sync_all',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function commitMeshSyncBatch(
  meshId: string,
  nodes: ConnectedQpuNode[],
  createMissingNodes: boolean,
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
  const cleanHash = (envelopePatch.windowHash || '00000000').padEnd(8, '0').slice(0, 128);
  const cleanMask = Math.min(1023, Math.max(0, Math.round(envelopePatch.logicalParityMask)));
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'meshes', meshId), {
      activePresetId: envelopePatch.activePresetId.slice(0, 64),
      epsQ15: Math.min(2048, Math.max(16, Math.round(envelopePatch.epsQ15))),
      maxDeltaQ15: Math.min(32767, Math.max(256, Math.round(envelopePatch.maxDeltaQ15))),
      maxResyncTicks: Math.min(512, Math.max(1, Math.round(envelopePatch.maxResyncTicks))),
      windowHash: cleanHash,
      logicalParityMask: cleanMask,
      updatedAt: serverTimestamp(),
    });

    for (const node of nodes.slice(0, 30)) {
      const qpuRef = doc(db, 'meshes', meshId, 'qpus', node.id);
      if (createMissingNodes) {
        batch.set(qpuRef, {
          id: node.id,
          meshId,
          ownerId: node.ownerId,
          operatorName: (node.operatorName || 'Operator').slice(0, 120),
          providerId: node.providerId,
          providerName: node.providerName.slice(0, 80),
          backendId: node.backendId.slice(0, 80),
          modality: node.modality,
          transportMode: node.transportMode,
          endpointUrl: node.endpointUrl.slice(0, 256),
          qubitCapacity: clampInt(node.qubitCapacity, 1, 10000, 32),
          status: 'synced',
          wgpuVerified: true,
          measuredGpuUs: Math.min(1000000, Math.max(0, Number(node.measuredGpuUs.toFixed(2)))),
          t1Us: Math.min(1000000, Math.max(0, Number(node.t1Us.toFixed(1)))),
          gateErr2Q: Math.min(1, Math.max(0, Number(node.gateErr2Q.toFixed(5)))),
          shotsAllocated: clampInt(node.shotsAllocated, 0, 10000000, 0),
          shotsSavedByWgpu: clampInt(node.shotsSavedByWgpu, 0, 10000000, 0),
          lastWindowHash: cleanHash,
          logicalParity: node.logicalParity === 1 ? 1 : 0,
          faultInjectedCount: clampInt(node.faultInjectedCount ?? 0, 0, 100000, 0),
          lastFlipMode: 'sync_all',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(qpuRef, {
          status: 'synced',
          wgpuVerified: true,
          measuredGpuUs: Math.min(1000000, Math.max(0, Number(node.measuredGpuUs.toFixed(2)))),
          lastWindowHash: cleanHash,
          logicalParity: node.logicalParity === 1 ? 1 : 0,
          faultInjectedCount: clampInt(node.faultInjectedCount ?? 0, 0, 100000, 0),
          lastFlipMode: 'sync_all',
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch.set(doc(db, 'meshes', meshId, 'ops', op.id), {
      id: op.id,
      meshId,
      actorUid: op.actorUid,
      actorName: (op.actorName || 'Operator').slice(0, 120),
      opType: op.opType,
      targetNodeId: (op.targetNodeId || 'cluster').slice(0, 128),
      targetLabel: (op.targetLabel || 'Cluster').slice(0, 120),
      detail: (op.detail || 'Mesh sync').slice(0, 320),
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
  const cleanHash = (envelopePatch.windowHash || '00000000').padEnd(8, '0').slice(0, 128);
  const cleanMask = Math.min(1023, Math.max(0, Math.round(envelopePatch.logicalParityMask)));
  try {
    const batch = writeBatch(db);
    for (const node of updatedNodes.slice(0, 30)) {
      batch.update(doc(db, 'meshes', meshId, 'qpus', node.id), {
        status: node.status,
        wgpuVerified: Boolean(node.wgpuVerified),
        measuredGpuUs: Math.min(1000000, Math.max(0, Number(node.measuredGpuUs.toFixed(2)))),
        t1Us: Math.min(1000000, Math.max(0, Number(node.t1Us.toFixed(1)))),
        gateErr2Q: Math.min(1, Math.max(0, Number(node.gateErr2Q.toFixed(5)))),
        shotsAllocated: clampInt(node.shotsAllocated, 0, 10000000, 0),
        shotsSavedByWgpu: clampInt(node.shotsSavedByWgpu, 0, 10000000, 0),
        lastWindowHash: cleanHash,
        logicalParity: node.logicalParity === 1 ? 1 : 0,
        faultInjectedCount: clampInt(node.faultInjectedCount ?? 0, 0, 100000, 0),
        lastFlipMode: node.lastFlipMode ?? 'sync_all',
        updatedAt: serverTimestamp(),
      });
    }

    batch.update(doc(db, 'meshes', meshId), {
      activePresetId: envelopePatch.activePresetId.slice(0, 64),
      epsQ15: Math.min(2048, Math.max(16, Math.round(envelopePatch.epsQ15))),
      maxDeltaQ15: Math.min(32767, Math.max(256, Math.round(envelopePatch.maxDeltaQ15))),
      maxResyncTicks: Math.min(512, Math.max(1, Math.round(envelopePatch.maxResyncTicks))),
      windowHash: cleanHash,
      logicalParityMask: cleanMask,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'meshes', meshId, 'ops', op.id), {
      id: op.id,
      meshId,
      actorUid: op.actorUid,
      actorName: (op.actorName || 'Operator').slice(0, 120),
      opType: op.opType,
      targetNodeId: (op.targetNodeId || 'cluster').slice(0, 128),
      targetLabel: (op.targetLabel || 'Cluster').slice(0, 120),
      detail: (op.detail || 'Mesh op').slice(0, 320),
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
  try {
    await setDoc(doc(db, 'meshes', meshId, 'ops', op.id), {
      id: op.id,
      meshId,
      actorUid: op.actorUid,
      actorName: (op.actorName || 'Operator').slice(0, 120),
      opType: op.opType,
      targetNodeId: (op.targetNodeId || 'cluster').slice(0, 128),
      targetLabel: (op.targetLabel || 'Cluster').slice(0, 120),
      detail: (op.detail || 'Mesh op').slice(0, 320),
      resultingParityMask: Math.min(1023, Math.max(0, Math.round(op.resultingParityMask))),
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
      activePresetId: activePresetId.slice(0, 64),
      epsQ15: Math.min(2048, Math.max(16, Math.round(epsQ15))),
      maxDeltaQ15: Math.min(32767, Math.max(256, Math.round(maxDeltaQ15))),
      maxResyncTicks: Math.min(512, Math.max(1, Math.round(maxResyncTicks))),
      windowHash: windowHash.slice(0, 128),
      updatedAt: serverTimestamp(),
    };
    if (logicalParityMask !== undefined) {
      payload.logicalParityMask = Math.min(1023, Math.max(0, Math.round(logicalParityMask)));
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
    .map((c) => {
      const safeUrl = sanitizeHttpUrl(c.url);
      return safeUrl
        ? {
            title: String(c.title || 'Source').slice(0, 256),
            url: safeUrl.slice(0, 1024),
          }
        : null;
    })
    .filter((c): c is { title: string; url: string } => c !== null)
    .slice(0, 50);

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
  const cleanSummary = run.summary.trim().slice(0, 480) || 'Compiled & verified in WorkBench.';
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
 * to inject as learning context into WorkBench Chat.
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
  const summaryPoints = (paper.summaryPoints.length > 0 ? paper.summaryPoints : ['Lean 4 Tier-1 verified invariant.'])
    .slice(0, 8)
    .map((s) => String(s).slice(0, 320));
  const qaPairs: WikiQaPair[] = paper.qaPairs.slice(0, 16).map((q, idx) => ({
    id: String(q.id || `qa_${idx}`).slice(0, 80),
    question: String(q.question).slice(0, 320),
    answer: String(q.answer).slice(0, 1400),
    citedTheorem: String(q.citedTheorem || paper.theoremName).slice(0, 120),
  }));
  const repairLog: WikiRepairPass[] = paper.repairLog.slice(0, 8).map((r, idx) => ({
    pass: Math.max(1, Math.round(r.pass || idx + 1)),
    diagnostics: (Array.isArray(r.diagnostics) ? r.diagnostics : []).slice(0, 6).map((d) => String(d).slice(0, 320)),
    appliedFix: String(r.appliedFix || '').slice(0, 320),
    passed: Boolean(r.passed),
  }));

  try {
    await setDoc(doc(db, 'wikiPapers', safeId), {
      id: safeId,
      ownerId: uid,
      title: paper.title.trim().slice(0, 220) || 'Lean-Verified Scientific Paper',
      domain,
      abstract: paper.abstract.trim().slice(0, 2400) || 'Verified Q15 theorem abstract.',
      methodology: paper.methodology.trim().slice(0, 2400) || 'Pure Lean 4 Core verification.',
      empiricalTelemetry: paper.empiricalTelemetry.trim().slice(0, 1200) || 'Q15 telemetry verified.',
      summaryPoints,
      theoremName: paper.theoremName.trim().slice(0, 120) || 'verified_theorem',
      leanSource: paper.leanSource.trim().slice(0, 12000),
      witnessSource: paper.witnessSource.trim().slice(0, 6000),
      statementSha256: paper.statementSha256.trim().slice(0, 128),
      axiomTier: 'tier1',
      compilerMode: paper.compilerMode === 'lean4_kernel' ? 'lean4_kernel' : 'hybrid_ast_verifier',
      repairIterations: Math.min(10, Math.max(0, Math.round(paper.repairIterations))),
      repairLog,
      qaPairs,
      jepaTaught: Boolean(paper.jepaTaught),
      jepaGeneration: Math.min(1_000_000, Math.max(0, Math.round(paper.jepaGeneration))),
      jepaOodBeforeQ15: Math.min(1_000_000, Math.max(0, Math.round(paper.jepaOodBeforeQ15))),
      jepaOodAfterQ15: Math.min(1_000_000, Math.max(0, Math.round(paper.jepaOodAfterQ15))),
      freivaldsPassed: Boolean(paper.freivaldsPassed),
      citationsCount: Math.min(1_000_000, Math.max(0, Math.round(paper.citationsCount))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      ...paper,
      id: safeId,
      ownerId: uid,
      domain,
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




