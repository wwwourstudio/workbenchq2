/**
 * Shared, read-only view of the Kernels of Truth hub for other pages (the control room
 * strip, Neural Engine guardrails, Releases). One poll for the whole app.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { PublicKernel } from '../engine/kernelsOfTruth.ts';
import { listCandidates, listKernels, onCandidatesChanged, type KernelCandidate } from './kernelsService.ts';

interface HubState {
  kernels: PublicKernel[];
  candidates: KernelCandidate[];
  loaded: boolean;
  offline: boolean;
}

const POLL_MS = 60_000;
let state: HubState = { kernels: [], candidates: [], loaded: false, offline: false };
const listeners = new Set<() => void>();
let subscribers = 0;
let timer: number | null = null;
let unsubCandidates: (() => void) | null = null;

function set(patch: Partial<HubState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export async function refreshKernelHub(): Promise<void> {
  try {
    set({ kernels: await listKernels(), loaded: true, offline: false });
  } catch {
    set({ loaded: true, offline: true });
  }
}

function start(): void {
  if (typeof window === 'undefined') return;
  set({ candidates: listCandidates() });
  unsubCandidates = onCandidatesChanged((c) => set({ candidates: c }));
  void refreshKernelHub();
  timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void refreshKernelHub();
  }, POLL_MS);
}

function stop(): void {
  if (timer !== null) window.clearInterval(timer);
  timer = null;
  unsubCandidates?.();
  unsubCandidates = null;
}

export function useKernelHub(): HubState {
  useEffect(() => {
    subscribers += 1;
    if (subscribers === 1) start();
    return () => {
      subscribers -= 1;
      if (subscribers === 0) stop();
    };
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

export interface HubTotals {
  solved: number;
  open: number;
  waitingOnDevice: number;
  openBountyCents: number;
  openBountyShotsK: number;
  awardedCents: number;
}

export function hubTotals(s: Pick<HubState, 'kernels' | 'candidates'>): HubTotals {
  let openBountyCents = 0;
  let openBountyShotsK = 0;
  let awardedCents = 0;
  for (const k of s.kernels) {
    for (const b of k.bounties) {
      if (k.status !== 'solved' && (b.state === 'pledged' || b.state === 'held')) {
        openBountyCents += b.amountCents;
        openBountyShotsK += b.shotsK ?? 0;
      }
      if (b.state === 'awarded' || b.state === 'released') awardedCents += b.amountCents;
    }
  }
  return {
    solved: s.kernels.filter((k) => k.status === 'solved').length,
    open: s.kernels.filter((k) => k.status !== 'solved').length,
    waitingOnDevice: s.candidates.length,
    openBountyCents,
    openBountyShotsK,
    awardedCents,
  };
}
