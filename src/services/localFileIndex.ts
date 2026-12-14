/**
 * The user's own files for Deep Research, indexed on this device.
 *
 * Files are read in the browser, split into chunks and kept in IndexedDB
 * (db `workbenchq-local-files`). Search is BM25 in the browser. Nothing here
 * is sent to the server: matching excerpts are added to the finished report
 * on this device.
 */

export interface LocalIndexedFile {
  id: string;
  name: string;
  sizeBytes: number;
  chunkCount: number;
  addedAtMs: number;
}

interface LocalChunk {
  id: string;
  fileId: string;
  fileName: string;
  ordinal: number;
  text: string;
}

export interface LocalFileHit {
  fileName: string;
  ordinal: number;
  score: number;
  excerpt: string;
}

const DB_NAME = 'workbenchq-local-files';
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_FILES = 200;
const CHUNK_CHARS = 1200;
const TEXT_EXT = /\.(txt|md|markdown|tex|bib|lean|py|ts|tsx|js|jsx|rs|go|java|c|cc|cpp|h|hpp|json|ya?ml|toml|csv|tsv|qasm|ipynb|html?|xml|rst|org)$/i;

const STOP = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'what', 'how', 'can', 'are', 'our',
  'your', 'about', 'using', 'under', 'over', 'when', 'where', 'which', 'while', 'then', 'than',
  'have', 'has', 'had', 'not', 'but', 'all', 'was', 'were', 'will', 'its', 'also',
]);

export const tokenizeForIndex = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP.has(t));

/** Split text into roughly CHUNK_CHARS pieces on paragraph or line breaks. */
export const chunkText = (text: string, size = CHUNK_CHARS): string[] => {
  const clean = text.replace(/\r\n/g, '\n');
  const parts = clean.split(/\n{2,}/);
  const chunks: string[] = [];
  let cur = '';
  for (const p of parts) {
    if (p.length > size) {
      if (cur.trim()) chunks.push(cur.trim());
      cur = '';
      for (let i = 0; i < p.length; i += size) chunks.push(p.slice(i, i + size).trim());
      continue;
    }
    if ((cur + '\n\n' + p).length > size && cur.trim()) {
      chunks.push(cur.trim());
      cur = p;
    } else {
      cur = cur ? `${cur}\n\n${p}` : p;
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks.filter(Boolean);
};

/** BM25 over chunks. Pure function so it can be tested without IndexedDB. */
export const rankChunksBm25 = (
  chunks: { fileName: string; ordinal: number; text: string }[],
  query: string,
  limit = 4,
): LocalFileHit[] => {
  const q = Array.from(new Set(tokenizeForIndex(query)));
  if (q.length === 0 || chunks.length === 0) return [];
  const toks = chunks.map((c) => tokenizeForIndex(`${c.fileName} ${c.text}`));
  const avg = toks.reduce((s, t) => s + t.length, 0) / Math.max(1, toks.length);
  const df = new Map(q.map((term) => [term, toks.filter((t) => t.includes(term)).length]));
  const N = chunks.length;
  const hits: LocalFileHit[] = [];
  chunks.forEach((c, i) => {
    const tf = new Map<string, number>();
    for (const t of toks[i]) tf.set(t, (tf.get(t) ?? 0) + 1);
    const dl = Math.max(1, toks[i].length);
    let score = 0;
    for (const term of q) {
      const f = tf.get(term) ?? 0;
      if (!f) continue;
      const d = df.get(term) ?? 0;
      const idf = Math.log(1 + (N - d + 0.5) / (d + 0.5));
      score += idf * ((f * 2.5) / (f + 1.5 * (1 - 0.75 + 0.75 * (dl / Math.max(1, avg)))));
    }
    if (score > 0) {
      hits.push({
        fileName: c.fileName,
        ordinal: c.ordinal,
        score: Number(score.toFixed(3)),
        excerpt: c.text.replace(/\s+/g, ' ').slice(0, 360),
      });
    }
  });
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
};

// --- storage ---------------------------------------------------------------

const memFiles = new Map<string, LocalIndexedFile>();
const memChunks = new Map<string, LocalChunk>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

const openDb = (): Promise<IDBDatabase | null> => {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('chunks')) {
        db.createObjectStore('chunks', { keyPath: 'id' }).createIndex('fileId', 'fileId');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  return dbPromise;
};

const all = async <T,>(store: 'files' | 'chunks'): Promise<T[]> => {
  const db = await openDb();
  if (!db) return (store === "files" ? [...memFiles.values()] : [...memChunks.values()]) as unknown as T[];
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
};

const write = async (files: LocalIndexedFile[], chunks: LocalChunk[], deleteFileIds: string[] = []) => {
  const db = await openDb();
  if (!db) {
    for (const id of deleteFileIds) {
      memFiles.delete(id);
      for (const [k, c] of memChunks) if (c.fileId === id) memChunks.delete(k);
    }
    files.forEach((f) => memFiles.set(f.id, f));
    chunks.forEach((c) => memChunks.set(c.id, c));
    return;
  }
  const existing = deleteFileIds.length ? await all<LocalChunk>('chunks') : [];
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['files', 'chunks'], 'readwrite');
    const fs = tx.objectStore('files');
    const cs = tx.objectStore('chunks');
    for (const id of deleteFileIds) {
      fs.delete(id);
      existing.filter((c) => c.fileId === id).forEach((c) => cs.delete(c.id));
    }
    files.forEach((f) => fs.put(f));
    chunks.forEach((c) => cs.put(c));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

type Listener = () => void;
const listeners = new Set<Listener>();
export const onLocalFilesChanged = (l: Listener): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const notify = () => listeners.forEach((l) => l());

export const listLocalFiles = async (): Promise<LocalIndexedFile[]> =>
  (await all<LocalIndexedFile>('files')).sort((a, b) => b.addedAtMs - a.addedAtMs);

const readNotebook = (raw: string): string => {
  try {
    const nb = JSON.parse(raw) as { cells?: { source?: string[] | string }[] };
    return (nb.cells ?? [])
      .map((c) => (Array.isArray(c.source) ? c.source.join('') : c.source ?? ''))
      .join('\n\n');
  } catch {
    return raw;
  }
};

export interface AddFilesResult {
  added: string[];
  skipped: { name: string; reason: string }[];
}

export const addLocalFiles = async (fileList: FileList | File[]): Promise<AddFilesResult> => {
  const files = Array.from(fileList);
  const existing = await listLocalFiles();
  const result: AddFilesResult = { added: [], skipped: [] };
  let room = MAX_FILES - existing.length;
  for (const f of files) {
    if (!TEXT_EXT.test(f.name)) {
      result.skipped.push({ name: f.name, reason: 'not a text file' });
      continue;
    }
    if (f.size > MAX_FILE_BYTES) {
      result.skipped.push({ name: f.name, reason: 'larger than 4 MB' });
      continue;
    }
    if (room <= 0) {
      result.skipped.push({ name: f.name, reason: `limit of ${MAX_FILES} files` });
      continue;
    }
    let text = await f.text();
    if (/\.ipynb$/i.test(f.name)) text = readNotebook(text);
    const pieces = chunkText(text);
    const replace = existing.filter((e) => e.name === f.name).map((e) => e.id);
    const id = `lf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    await write(
      [{ id, name: f.name, sizeBytes: f.size, chunkCount: pieces.length, addedAtMs: Date.now() }],
      pieces.map((t, i) => ({ id: `${id}_${i}`, fileId: id, fileName: f.name, ordinal: i, text: t })),
      replace,
    );
    if (replace.length === 0) room -= 1;
    result.added.push(f.name);
  }
  notify();
  return result;
};

export const removeLocalFile = async (id: string): Promise<void> => {
  await write([], [], [id]);
  notify();
};

export const searchLocalFiles = async (query: string, limit = 4): Promise<LocalFileHit[]> =>
  rankChunksBm25(await all<LocalChunk>('chunks'), query, limit);

/** Add a "From your files" section to a report, searched on this device. */
export const appendLocalFileFindings = async (markdown: string, query: string): Promise<string> => {
  try {
    const hits = await searchLocalFiles(query, 4);
    if (hits.length === 0) return markdown;
    return [
      markdown.trimEnd(),
      '',
      '## From your files (searched on this device)',
      '_These excerpts were matched in your browser and were not sent to the server._',
      ...hits.map(
        (h, i) => `${i + 1}. **${h.fileName}**, part ${h.ordinal + 1} (BM25 \`${h.score}\`): ${h.excerpt}`,
      ),
    ].join('\n');
  } catch {
    return markdown;
  }
};
