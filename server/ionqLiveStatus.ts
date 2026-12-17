/**
 * Live backend status from IonQ's public API (no key needed): status, qubit count, average queue
 * time and whether a backend is degraded. Fetched at most once a minute and shared by every
 * request; a slow or failing call keeps the last good answer and never blocks a response.
 *
 * Other providers need an account key, so their fleet numbers stay modeled and are labeled so.
 */

export interface IonqBackendStatus {
  backend: string; // e.g. "qpu.forte-enterprise-1"
  status: string; // "available" | "unavailable" | "retired" (v0.4) or v0.3 names
  qubits: number | null;
  averageQueueSeconds: number | null;
  degraded: boolean;
  lastUpdated: string | null;
}

export interface IonqStatusSnapshot {
  backends: Map<string, IonqBackendStatus>;
  fetchedAtMs: number;
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const IONQ_BACKENDS_URL = 'https://api.ionq.co/v0.4/backends';
const REFRESH_MS = 60_000;
const TIMEOUT_MS = 4_000;

let snapshot: IonqStatusSnapshot | null = null;
let inFlight: Promise<void> | null = null;
let lastAttemptMs = 0;

/** Parses the backends list defensively: unknown shapes yield an empty list, never a throw. */
export function parseIonqBackends(raw: unknown): IonqBackendStatus[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { backends?: unknown }).backends)
      ? ((raw as { backends: unknown[] }).backends)
      : [];
  const out: IonqBackendStatus[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;
    if (typeof b.backend !== 'string' || typeof b.status !== 'string') continue;
    const queue = typeof b.average_queue_time === 'number' && Number.isFinite(b.average_queue_time) ? b.average_queue_time : null;
    out.push({
      backend: b.backend.slice(0, 80),
      status: b.status.slice(0, 40).toLowerCase(),
      qubits: typeof b.qubits === 'number' && Number.isFinite(b.qubits) ? b.qubits : null,
      // v0.3 documented milliseconds; v0.4 documents seconds. Values above a day are taken as ms.
      averageQueueSeconds: queue === null ? null : queue > 86_400 ? Math.round(queue / 1000) : Math.round(queue),
      degraded: b.degraded === true,
      lastUpdated:
        typeof b.last_updated === 'string'
          ? b.last_updated.slice(0, 40)
          : typeof b.last_updated === 'number'
            ? new Date(b.last_updated * (b.last_updated < 1e12 ? 1000 : 1)).toISOString()
            : null,
    });
  }
  return out;
}

async function refresh(fetcher: Fetcher): Promise<void> {
  lastAttemptMs = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetcher(IONQ_BACKENDS_URL, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'WorkBenchQ/1.0 (+https://workbenchq.ai.studio)' },
    });
    if (!res.ok) return;
    const parsed = parseIonqBackends(await res.json());
    if (parsed.length === 0) return;
    snapshot = { backends: new Map(parsed.map((b) => [b.backend, b])), fetchedAtMs: Date.now() };
  } catch {
    // keep the last good snapshot
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The latest IonQ status (or null before the first good answer). Starts a background refresh when
 * the data is over a minute old; the caller gets what is cached now and never waits on IonQ.
 */
export function getIonqStatus(fetcher: Fetcher = (u, i) => fetch(u, i)): IonqStatusSnapshot | null {
  if (process.env.QPU_LIVE_STATUS === 'off') return null;
  startRefreshIfDue(fetcher);
  return snapshot;
}

function startRefreshIfDue(fetcher: Fetcher): void {
  if (!inFlight && Date.now() - lastAttemptMs >= REFRESH_MS) {
    inFlight = refresh(fetcher).finally(() => {
      inFlight = null;
    });
  }
}

/** Refreshes now with the given fetcher and waits for it (tests, diagnostics). */
export async function primeIonqStatus(fetcher: Fetcher = (u, i) => fetch(u, i)): Promise<IonqStatusSnapshot | null> {
  startRefreshIfDue(fetcher);
  if (inFlight) await inFlight;
  return snapshot;
}

/** For tests: forget cached state. */
export function resetIonqStatusForTesting(): void {
  snapshot = null;
  inFlight = null;
  lastAttemptMs = 0;
}
