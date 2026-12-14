/**
 * Stale-chunk recovery.
 *
 * After a redeploy, a tab that loaded the old index.html still asks for the
 * old hashed chunks (e.g. NeuralEngineView-<oldhash>.js), which no longer
 * exist. Retrying the same URL can never succeed; the only fix is to load the
 * new index.html. We do that with one automatic reload, guarded so a real
 * outage can't put the tab in a reload loop.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const RELOAD_SLOT = 'wb_chunk_reload_at';
const RELOAD_GUARD_MS = 30_000;
const RESUME_SLOT = 'wb_chunk_resume_tab';

let resumeProvider: (() => string | null) | null = null;

/** The app registers how to read the open page, so a reload lands back on it. */
export function setChunkResumeProvider(fn: () => string | null): void {
  resumeProvider = fn;
}

/** Read (and clear) the page that was open before a stale-chunk reload. */
export function takeChunkResumeTab(): string | null {
  try {
    const tab = window.sessionStorage.getItem(RESUME_SLOT);
    if (tab) window.sessionStorage.removeItem(RESUME_SLOT);
    return tab;
  } catch {
    return null;
  }
}

function rememberResumeTab(): void {
  try {
    const tab = resumeProvider?.();
    if (tab) window.sessionStorage.setItem(RESUME_SLOT, tab);
  } catch {
    /* ignore */
  }
}

export function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err ?? '');
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk [\w-]+ failed|Unable to preload CSS/i.test(
    msg,
  );
}

/** Reload once to pick up the latest build. Returns false if we already tried recently. */
export function reloadForStaleChunk(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_SLOT) || 0);
    if (Date.now() - last < RELOAD_GUARD_MS) return false;
    window.sessionStorage.setItem(RELOAD_SLOT, String(Date.now()));
  } catch {
    // sessionStorage blocked: still allow a single reload attempt per page load.
    const w = window as unknown as { __wbChunkReloaded?: boolean };
    if (w.__wbChunkReloaded) return false;
    w.__wbChunkReloaded = true;
  }
  rememberResumeTab();
  window.location.reload();
  return true;
}

/** Force a reload from a user action (e.g. "Recover module"), bypassing the guard. */
export function reloadLatestBuild(): void {
  try {
    window.sessionStorage.setItem(RELOAD_SLOT, String(Date.now()));
  } catch {
    /* ignore */
  }
  rememberResumeTab();
  window.location.reload();
}

/** Listen for Vite's preload failures (CSS/JS preloads of lazy chunks). Call once at boot. */
export function installChunkReloadHandler(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadForStaleChunk()) event.preventDefault();
  });
}

/** Wrap an import: a stale-chunk failure triggers one guarded reload instead of an error screen. */
export async function importWithReload<T>(loader: () => Promise<T>): Promise<T> {
  try {
    return await loader();
  } catch (err) {
    if (isChunkLoadError(err) && reloadForStaleChunk()) {
      // The page is reloading; keep Suspense showing its fallback until it does.
      return new Promise<T>(() => {});
    }
    throw err;
  }
}

export function lazyWithReload<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(() => importWithReload(loader));
}
