/**
 * Shared, read-only view of the Kernels of Truth hub for other pages (the control room
 * strip, Neural Engine guardrails, Releases). One poll for the whole app.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { PublicKernel } from '../engine/kernelsOfTruth.ts';
import { liveSseClient } from '../engine/liveSseClient.ts';
import { listCandidates, listKernels, onCandidatesChanged, type KernelCandidate } from './kernelsService.ts';

export interface HubState {
  kernels: PublicKernel[];
  candidates: KernelCandidate[];
  loaded: boolean;
  offline: boolean;
}

function toIterableArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as Iterable<T>)[Symbol.iterator] === 'function'
  ) {
    try {
      return Array.from(value as Iterable<T>);
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeKernels(raw: unknown): PublicKernel[] {
  return toIterableArray<unknown>(raw)
    .filter((item): item is PublicKernel => item !== null && typeof item === 'object')
    .map((item) => ({
      ...item,
      bounties: toIterableArray<PublicKernel['bounties'][number]>(item.bounties),
      tags: Array.isArray(item.tags) ? item.tags : [],
    }));
}

function normalizeCandidates(raw: unknown): KernelCandidate[] {
  return toIterableArray<unknown>(raw).filter(
    (item): item is KernelCandidate => item !== null && typeof item === 'object',
  );
}

const POLL_MS = 60_000;
let state: HubState = { kernels: [], candidates: [], loaded: false, offline: false };
const listeners = new Set<() => void>();
let subscribers = 0;
let timer: number | null = null;
let unsubCandidates: (() => void) | null = null;
let unsubSseKernels: (() => void) | null = null;

function set(patch?: Partial<HubState> | null): void {
  const safePatch = patch && typeof patch === 'object' ? patch : {};
  const nextKernels =
    'kernels' in safePatch
      ? normalizeKernels(safePatch.kernels)
      : Array.isArray(state.kernels)
        ? state.kernels
        : [];
  const nextCandidates =
    'candidates' in safePatch
      ? normalizeCandidates(safePatch.candidates)
      : Array.isArray(state.candidates)
        ? state.candidates
        : [];

  state = {
    kernels: nextKernels,
    candidates: nextCandidates,
    loaded: typeof safePatch.loaded === 'boolean' ? safePatch.loaded : Boolean(state.loaded),
    offline: typeof safePatch.offline === 'boolean' ? safePatch.offline : Boolean(state.offline),
  };
  listeners.forEach((l) => l());
}

export async function refreshKernelHub(): Promise<void> {
  try {
    const kernels = await listKernels();
    set({ kernels: normalizeKernels(kernels), loaded: true, offline: false });
  } catch {
    set({
      kernels: Array.isArray(state.kernels) ? state.kernels : [],
      loaded: true,
      offline: true,
    });
  }
}

function start(): void {
  if (typeof window === 'undefined') return;
  let initialCandidates: KernelCandidate[] = [];
  try {
    initialCandidates = normalizeCandidates(listCandidates());
  } catch {
    initialCandidates = [];
  }
  set({ candidates: initialCandidates });

  try {
    unsubCandidates = onCandidatesChanged((c) => set({ candidates: normalizeCandidates(c) }));
  } catch {
    unsubCandidates = null;
  }

  void refreshKernelHub();
  unsubSseKernels = liveSseClient.onTopic('kernels', (evt) => {
    const incoming = evt.payload?.kernel as PublicKernel | undefined;
    if (incoming && typeof incoming.id === 'string') {
      const existing = state.kernels.filter((k) => k.id !== incoming.id);
      set({ kernels: normalizeKernels([incoming, ...existing]), loaded: true, offline: false });
    } else {
      void refreshKernelHub();
    }
  });
  timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void refreshKernelHub();
  }, POLL_MS);
}

function stop(): void {
  if (timer !== null) window.clearInterval(timer);
  timer = null;
  unsubCandidates?.();
  unsubCandidates = null;
  unsubSseKernels?.();
  unsubSseKernels = null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): HubState {
  return state;
}

export function useKernelHub(): HubState {
  useEffect(() => {
    subscribers += 1;
    if (subscribers === 1) start();
    return () => {
      subscribers = Math.max(0, subscribers - 1);
      if (subscribers === 0) stop();
    };
  }, []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export interface HubTotals {
  solved: number;
  open: number;
  waitingOnDevice: number;
  openBountyCents: number;
  openBountyShotsK: number;
  awardedCents: number;
}

export function hubTotals(
  s?: { kernels?: Iterable<PublicKernel> | null; candidates?: Iterable<KernelCandidate> | null } | null,
): HubTotals {
  const kernels = toIterableArray<PublicKernel>(s?.kernels);
  const candidates = toIterableArray<KernelCandidate>(s?.candidates);

  return kernels.reduce<HubTotals>(
    (acc, k) => {
      if (!k || typeof k !== 'object') return acc;
      if (k.status === 'solved') acc.solved += 1;
      else acc.open += 1;

      const bounties = toIterableArray<PublicKernel['bounties'][number]>(k.bounties);
      for (const b of bounties) {
        if (!b || typeof b !== 'object') continue;
        const cents = typeof b.amountCents === 'number' && Number.isFinite(b.amountCents) ? b.amountCents : 0;
        const shotsK = typeof b.shotsK === 'number' && Number.isFinite(b.shotsK) ? b.shotsK : 0;
        if (k.status !== 'solved' && (b.state === 'pledged' || b.state === 'held')) {
          acc.openBountyCents += cents;
          acc.openBountyShotsK += shotsK;
        }
        if (b.state === 'awarded' || b.state === 'released') {
          acc.awardedCents += cents;
        }
      }
      return acc;
    },
    {
      solved: 0,
      open: 0,
      waitingOnDevice: candidates.length,
      openBountyCents: 0,
      openBountyShotsK: 0,
      awardedCents: 0,
    },
  );
}
