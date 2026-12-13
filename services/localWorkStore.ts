/**
 * The user's own work, kept on this device.
 *
 * Product rule: raw work (chats, research reports, Lean wiki papers, saved circuits and verified
 * QPU runs) never leaves the device. Only verified kernels and their SNARK receipts are shared,
 * through /api/kernels. This module replaces the Firestore collections that used to hold this
 * work, with the same function names and shapes, so callers only change their import.
 *
 * Storage is IndexedDB (one object store per kind, keyed by id, filtered by owner). Guests use the
 * owner id "guest", so a guest's chats survive a reload too. When IndexedDB is unavailable
 * (private mode in some browsers) everything still works in memory for the session.
 */
import type {
  ChatMessageDoc,
  ChatModelId,
  ChatThreadDoc,
  QuantumWorkspaceDoc,
  SavedResearchReport,
  VerifiedQuantumRunDoc,
  WikiPaperDoc,
} from '../types/workbench';

export const GUEST_OWNER_ID = 'guest';

const DB_NAME = 'workbenchq-local-work';
const DB_VERSION = 1;
const KINDS = ['threads', 'messages', 'workspaces', 'reports', 'papers', 'runs'] as const;
type Kind = (typeof KINDS)[number];

type Row = { id: string; ownerId: string } & Record<string, unknown>;

const memory = new Map<Kind, Map<string, Row>>(KINDS.map((k) => [k, new Map()]));
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        for (const k of KINDS) if (!req.result.objectStoreNames.contains(k)) req.result.createObjectStore(k, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function putRows(kind: Kind, rows: Row[]): Promise<void> {
  for (const r of rows) memory.get(kind)!.set(r.id, structuredClone(r));
  const db = await openDb();
  if (!db) return;
  const tx = db.transaction(kind, 'readwrite');
  for (const r of rows) tx.objectStore(kind).put(r);
  await done(tx);
}

async function deleteRows(kind: Kind, ids: string[]): Promise<void> {
  for (const id of ids) memory.get(kind)!.delete(id);
  const db = await openDb();
  if (!db) return;
  const tx = db.transaction(kind, 'readwrite');
  for (const id of ids) tx.objectStore(kind).delete(id);
  await done(tx);
}

async function allRows(kind: Kind): Promise<Row[]> {
  const db = await openDb();
  if (!db) return [...memory.get(kind)!.values()].map((r) => structuredClone(r));
  const tx = db.transaction(kind, 'readonly');
  const req = tx.objectStore(kind).getAll();
  const rows = await new Promise<Row[]>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as Row[]);
    req.onerror = () => reject(req.error);
  });
  return rows;
}

async function getRow(kind: Kind, id: string): Promise<Row | null> {
  const db = await openDb();
  if (!db) return memory.get(kind)!.get(id) ?? null;
  const tx = db.transaction(kind, 'readonly');
  const req = tx.objectStore(kind).get(id);
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve((req.result as Row | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

const byOwner = async (kind: Kind, uid: string) => (await allRows(kind)).filter((r) => r.ownerId === uid);

// --- Chat threads ------------------------------------------------------------------------------

const DEFAULT_MODEL: ChatModelId = 'workbench-jepa-q15-balanced';
const KNOWN_MODELS = new Set<ChatModelId>([
  'workbench-jepa-q15-fast',
  'workbench-jepa-q15-balanced',
  'workbench-jepa-q15-deep',
  'workbench-local-llm',
]);
export const normalizeChatModelId = (x: unknown): ChatModelId =>
  KNOWN_MODELS.has(x as ChatModelId) ? (x as ChatModelId) : DEFAULT_MODEL;

const threadListeners = new Map<string, Set<(t: ChatThreadDoc[]) => void>>();

async function listThreads(uid: string): Promise<ChatThreadDoc[]> {
  const rows = (await byOwner('threads', uid)) as unknown as ChatThreadDoc[];
  return rows
    .map((t) => ({ ...t, modelId: normalizeChatModelId(t.modelId) }))
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .slice(0, 100);
}

async function notifyThreads(uid: string): Promise<void> {
  const subs = threadListeners.get(uid);
  if (!subs?.size) return;
  const list = await listThreads(uid);
  for (const fn of subs) fn(list);
}

export function subscribeUserThreads(
  uid: string,
  onData: (threads: ChatThreadDoc[]) => void,
  onError?: (message: string) => void,
): () => void {
  const subs = threadListeners.get(uid) ?? new Set();
  threadListeners.set(uid, subs);
  subs.add(onData);
  listThreads(uid).then(onData, (e) => onError?.(e instanceof Error ? e.message : 'Could not read local chats.'));
  return () => {
    subs.delete(onData);
  };
}

export async function createChatThread(
  uid: string,
  threadId: string,
  title: string,
  modelId: ChatModelId = DEFAULT_MODEL,
): Promise<void> {
  const now = Date.now();
  await putRows('threads', [
    { id: threadId, ownerId: uid, title: title.slice(0, 160) || 'New chat', modelId, messageCount: 0, updatedAtMs: now },
  ]);
  await notifyThreads(uid);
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
  extra?: { localModelAnswer?: string; localModelId?: string },
): Promise<void> {
  const now = Date.now();
  const thread = (await getRow('threads', threadId)) ?? {
    id: threadId,
    ownerId: uid,
    title: 'New chat',
    modelId: DEFAULT_MODEL,
    messageCount: 0,
    updatedAtMs: now,
  };
  await putRows('messages', [
    { id: messageId, threadId, ownerId: uid, role, content: content.slice(0, 64000), modelId: modelId.slice(0, 64), createdAtMs: now,
      ...(extra?.localModelAnswer
        ? { localModelAnswer: extra.localModelAnswer.slice(0, 16000), localModelId: (extra.localModelId ?? '').slice(0, 96) }
        : {}) },
  ]);
  await putRows('threads', [
    {
      ...thread,
      messageCount: Math.min(5000, Math.max(0, nextMessageCount)),
      updatedAtMs: now,
      ...(updatedTitle ? { title: updatedTitle.slice(0, 160) } : {}),
    },
  ]);
  await notifyThreads(uid);
}

export async function loadThreadMessages(uid: string, threadId: string): Promise<ChatMessageDoc[]> {
  const rows = (await byOwner('messages', uid)) as unknown as ChatMessageDoc[];
  return rows.filter((m) => m.threadId === threadId).sort((a, b) => a.createdAtMs - b.createdAtMs);
}

export async function deleteChatThread(uid: string, threadId: string): Promise<void> {
  const msgs = (await byOwner('messages', uid)).filter((m) => m.threadId === threadId).map((m) => m.id);
  await deleteRows('messages', msgs);
  await deleteRows('threads', [threadId]);
  await notifyThreads(uid);
}

export async function renameChatThread(threadId: string, title: string): Promise<string> {
  const clean = title.trim().slice(0, 160);
  if (!clean) throw new Error('Conversation name cannot be empty.');
  const t = await getRow('threads', threadId);
  if (t) {
    await putRows('threads', [{ ...t, title: clean, updatedAtMs: Date.now() }]);
    await notifyThreads(t.ownerId);
  }
  return clean;
}

/** Moves a guest's chats to the account that just signed in on this device. */
export async function adoptGuestChats(uid: string): Promise<number> {
  if (uid === GUEST_OWNER_ID) return 0;
  const threads = await byOwner('threads', GUEST_OWNER_ID);
  const messages = await byOwner('messages', GUEST_OWNER_ID);
  if (threads.length === 0) return 0;
  await putRows('threads', threads.map((t) => ({ ...t, ownerId: uid })));
  await putRows('messages', messages.map((m) => ({ ...m, ownerId: uid })));
  await notifyThreads(uid);
  await notifyThreads(GUEST_OWNER_ID);
  return threads.length;
}

// --- Saved circuits / workspaces ----------------------------------------------------------------

const clampInt = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

export async function saveQuantumWorkspace(
  uid: string,
  ws: Omit<QuantumWorkspaceDoc, 'ownerId' | 'updatedAtMs'>,
): Promise<QuantumWorkspaceDoc> {
  const doc: QuantumWorkspaceDoc = {
    ...ws,
    ownerId: uid,
    name: ws.name.trim().slice(0, 120) || 'Saved Workspace',
    presetId: ws.presetId.trim().slice(0, 64) || 'qaoa_maxcut_6q',
    qasmSource: ws.qasmSource.slice(0, 32000) || '// empty',
    epsQ15: clampInt(ws.epsQ15, 0, 32767, 128),
    maxDeltaQ15: clampInt(ws.maxDeltaQ15, 256, 32767, 4096),
    updatedAtMs: Date.now(),
  };
  await putRows('workspaces', [doc as unknown as Row]);
  return doc;
}

export async function loadQuantumWorkspaces(uid: string): Promise<QuantumWorkspaceDoc[]> {
  const rows = (await byOwner('workspaces', uid)) as unknown as QuantumWorkspaceDoc[];
  return rows.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export async function renameQuantumWorkspace(workspaceId: string, name: string): Promise<string> {
  const clean = name.trim().slice(0, 120);
  if (!clean) throw new Error('Workspace name cannot be empty.');
  const ws = await getRow('workspaces', workspaceId);
  if (ws) await putRows('workspaces', [{ ...ws, name: clean, updatedAtMs: Date.now() }]);
  return clean;
}

export async function deleteQuantumWorkspace(workspaceId: string): Promise<void> {
  await deleteRows('workspaces', [workspaceId]);
}

// --- Research reports ---------------------------------------------------------------------------

export async function saveResearchReport(
  uid: string,
  report: Omit<SavedResearchReport, 'ownerId' | 'updatedAtMs'>,
): Promise<SavedResearchReport> {
  const doc: SavedResearchReport = {
    ...report,
    ownerId: uid,
    title: report.title.trim().slice(0, 160) || 'Research Report',
    updatedAtMs: Date.now(),
  };
  await putRows('reports', [doc as unknown as Row]);
  return doc;
}

export async function loadResearchReports(uid: string): Promise<SavedResearchReport[]> {
  const rows = (await byOwner('reports', uid)) as unknown as SavedResearchReport[];
  return rows.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export async function deleteResearchReport(reportId: string): Promise<void> {
  await deleteRows('reports', [reportId]);
}

// --- Verified QPU runs --------------------------------------------------------------------------

export async function recordVerifiedQuantumRun(
  uid: string,
  run: Omit<VerifiedQuantumRunDoc, 'ownerId' | 'createdAtMs'>,
): Promise<VerifiedQuantumRunDoc> {
  const id = run.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || `vrun_${Date.now().toString(36)}`;
  const doc = { ...run, id, ownerId: uid, createdAtMs: Date.now() } as VerifiedQuantumRunDoc;
  await putRows('runs', [doc as unknown as Row]);
  return doc;
}

export async function loadVerifiedQuantumRuns(uid: string): Promise<VerifiedQuantumRunDoc[]> {
  const rows = (await byOwner('runs', uid)) as unknown as VerifiedQuantumRunDoc[];
  return rows.sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 200);
}

export async function deleteVerifiedQuantumRun(runId: string): Promise<void> {
  await deleteRows('runs', [runId]);
}

// --- Lean wiki papers ---------------------------------------------------------------------------

export async function saveWikiPaper(uid: string, paper: WikiPaperDoc): Promise<WikiPaperDoc> {
  const id = paper.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `wiki_${Date.now()}`;
  const doc: WikiPaperDoc = { ...paper, id, ownerId: uid };
  await putRows('papers', [doc as unknown as Row]);
  return doc;
}

export async function loadWikiPapers(uid: string): Promise<WikiPaperDoc[]> {
  const rows = (await byOwner('papers', uid)) as unknown as WikiPaperDoc[];
  return rows.sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
}

export async function deleteWikiPaper(paperId: string): Promise<void> {
  await deleteRows('papers', [paperId]);
}

// --- Backup ------------------------------------------------------------------------------------

/** Everything this device holds for one owner, as JSON the user can keep or move to another device. */
export async function exportLocalWork(uid: string): Promise<string> {
  const out: Record<string, Row[]> = {};
  for (const k of KINDS) out[k] = await byOwner(k, uid);
  return JSON.stringify({ kind: 'workbenchq-local-work', v: 1, exportedAtMs: Date.now(), data: out });
}

/** Restores an export into this owner's local store. Returns how many records were added. */
export async function importLocalWork(uid: string, text: string): Promise<number> {
  const parsed = JSON.parse(text) as { kind?: string; data?: Record<string, unknown> };
  if (parsed?.kind !== 'workbenchq-local-work' || !parsed.data) throw new Error('Not a WorkBenchQ local-work backup.');
  let n = 0;
  for (const k of KINDS) {
    const rows = Array.isArray(parsed.data[k]) ? (parsed.data[k] as Row[]) : [];
    const clean = rows.filter((r) => r && typeof r.id === 'string').map((r) => ({ ...r, ownerId: uid }));
    await putRows(k, clean);
    n += clean.length;
  }
  await notifyThreads(uid);
  return n;
}

/** Bulk-adds records moved off the cloud (one-time migration). */
export async function importRecords(kind: Kind, uid: string, rows: Array<{ id: string }>): Promise<void> {
  await putRows(kind, rows.map((r) => ({ ...(r as Row), ownerId: uid })));
  if (kind === 'threads' || kind === 'messages') await notifyThreads(uid);
}
