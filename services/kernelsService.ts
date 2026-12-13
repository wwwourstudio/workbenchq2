/**
 * Browser client for the Kernels of Truth registry (/api/kernels) and the discovery event that
 * opens the "You've uncovered a Kernel of Truth" moment.
 *
 * What leaves the device when a run claims a kernel: the window's Groth16 proof and public
 * signals, the 3-bit codes, the predicted states the receiver already holds, and the envelope.
 * The true states, the salt and the run itself stay local.
 */
import { buildApiHeaders } from '../lib/authHeaders.ts';
import type { ZeptoWindowReceipt } from '../engine/zeptoReceiptClient.ts';
import {
  meetsTarget,
  q15Fingerprint,
  regimeCovers,
  silentPct,
  type KernelCreditMode,
  type KernelLicense,
  type KernelTarget,
  type PublicKernel,
} from '../engine/kernelsOfTruth.ts';

export interface KernelDiscovery {
  outcome: 'solved' | 'discovered';
  kernel: PublicKernel;
  claimSecret: string;
  canUseUsername: boolean;
}

async function call<T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: await buildApiHeaders(),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : `Request failed (${res.status})`);
  return data as T;
}

export const listKernels = () => call<{ kernels: PublicKernel[] }>('GET', '/api/kernels').then((d) => d.kernels);

export const huntKernel = (id: string) =>
  call<{ kernel: PublicKernel }>('POST', `/api/kernels/${encodeURIComponent(id)}/hunt`, {}).then((d) => d.kernel);

export const setKernelCredit = (id: string, claimSecret: string, mode: KernelCreditMode, displayName?: string) =>
  call<{ kernel: PublicKernel }>('POST', `/api/kernels/${encodeURIComponent(id)}/credit`, { claimSecret, mode, displayName }).then(
    (d) => d.kernel,
  );

/** Posts a pledge. Nothing is charged: payments are not integrated yet. */
export const pledgeBounty = (
  id: string,
  args: { amountCents: number; note?: string; credit: KernelCreditMode; displayName?: string; shotsK?: number; lotId?: string },
) =>
  call<{ kernel: PublicKernel }>('POST', `/api/kernels/${encodeURIComponent(id)}/bounties`, args).then((d) => d.kernel);

export const postKernel = (args: {
  title: string;
  statement: string;
  target: KernelTarget;
  credit: KernelCreditMode;
  displayName?: string;
  tags?: string[];
  license?: KernelLicense;
  /** 7-365, or omit for no deadline. */
  deadlineDays?: number;
  /** Opening pledge in cents (not charged). */
  bountyCents?: number;
}) => call<{ kernel: PublicKernel }>('POST', '/api/kernels', args).then((d) => d.kernel);

// --- Candidates and discovery ---------------------------------------------------------------

/**
 * A verified window that would solve or discover a kernel. It stays on this device until the user
 * claims it: nothing is sent in the background, and an idle tab can no longer fill the hub.
 */
export interface KernelCandidate {
  fingerprint: string;
  silentPct: number;
  lanes: number;
  envelope: { maxDeltaQ15: number; epsQ15: number };
  seq: number;
  foundAtMs: number;
  /** The claim body: the proof and public parts only (no true states, no salt). */
  claim: {
    proof: unknown;
    publicSignals: unknown[];
    envelope: { maxDeltaQ15: number; epsQ15: number };
    seq: number;
    prevStates: number[];
    codes: number[];
    checks: { guardrail: true };
  };
}

type Listener = (d: KernelDiscovery) => void;
const listeners = new Set<Listener>();
const candidateListeners = new Set<(c: KernelCandidate[]) => void>();
const CANDIDATES_KEY = 'workbench_kernel_candidates_v1';
const MAX_CANDIDATES = 12;

export function onKernelDiscovered(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitKernelDiscovery(d: KernelDiscovery): void {
  for (const fn of listeners) fn(d);
}

export function listCandidates(): KernelCandidate[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(CANDIDATES_KEY) ?? '[]') as KernelCandidate[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveCandidates(list: KernelCandidate[]): void {
  try {
    window.localStorage.setItem(CANDIDATES_KEY, JSON.stringify(list));
  } catch {
    /* storage full or blocked */
  }
  for (const fn of candidateListeners) fn(list);
}

export function onCandidatesChanged(fn: (c: KernelCandidate[]) => void): () => void {
  candidateListeners.add(fn);
  return () => candidateListeners.delete(fn);
}

/** Local candidates whose window meets this target, strongest first. */
export function candidatesFor(target: KernelTarget | null): KernelCandidate[] {
  if (!target) return [];
  return listCandidates()
    .filter((c) => meetsTarget(target, c.claim.envelope, c.claim.codes))
    .sort((a, b) => b.silentPct - a.silentPct);
}

export function dismissCandidate(fingerprint: string): void {
  saveCandidates(listCandidates().filter((c) => c.fingerprint !== fingerprint));
}

/**
 * Called after a window's Groth16 receipt verified and the guardrail auditor passed it. Keeps the
 * strongest kernel-worthy windows as local candidates; never sends anything and never throws.
 */
export function submitVerifiedWindow(receipt: ZeptoWindowReceipt, guardrailPassed: boolean): void {
  if (!guardrailPassed) return;
  const codes = receipt.transitions.map((t) => t.code);
  const fp = q15Fingerprint(receipt.envelope, codes);
  if (!fp) return;
  const candidate: KernelCandidate = {
    fingerprint: fp,
    silentPct: silentPct(codes),
    lanes: codes.length,
    envelope: { ...receipt.envelope },
    seq: receipt.seq,
    foundAtMs: Date.now(),
    claim: {
      proof: receipt.proof,
      publicSignals: receipt.publicSignals,
      envelope: { ...receipt.envelope },
      seq: receipt.seq,
      prevStates: receipt.transitions.map((t) => t.pred),
      codes,
      checks: { guardrail: true },
    },
  };
  const list = listCandidates();
  // Already holding this regime, or one that covers it: nothing new to show.
  if (list.some((c) => c.fingerprint === fp || regimeCovers(c, candidate))) return;
  const kept = list.filter((c) => !regimeCovers(candidate, c));
  saveCandidates([candidate, ...kept].slice(0, MAX_CANDIDATES));
}

/** The user chose to claim a candidate: send its receipt, then open the discovery moment. */
export async function claimCandidate(fingerprint: string): Promise<{ outcome: string; kernel?: PublicKernel }> {
  const c = listCandidates().find((x) => x.fingerprint === fingerprint);
  if (!c) throw new Error('That candidate is no longer on this device.');
  const res = await call<{ outcome: string } & Partial<KernelDiscovery>>('POST', '/api/kernels/claim', c.claim);
  dismissCandidate(fingerprint);
  if ((res.outcome === 'solved' || res.outcome === 'discovered') && res.kernel && res.claimSecret) {
    rememberClaim(res.kernel.id, res.claimSecret);
    emitKernelDiscovery(res as KernelDiscovery);
  }
  return { outcome: res.outcome, kernel: res.kernel };
}

/** Kernels the signed-in account solved (empty when signed out). */
export const listMySolvedKernelIds = () =>
  call<{ solved: string[] }>('GET', '/api/kernels/mine').then((d) => new Set(d.solved));

// The claim secret lets this browser change the credit later from the hub.
const CLAIMS_KEY = 'workbench_kernel_claims_v1';

function readClaims(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(CLAIMS_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function rememberClaim(kernelId: string, secret: string): void {
  try {
    window.localStorage.setItem(CLAIMS_KEY, JSON.stringify({ ...readClaims(), [kernelId]: secret }));
  } catch {
    /* storage full or blocked */
  }
}

export function claimSecretFor(kernelId: string): string | null {
  return readClaims()[kernelId] ?? null;
}

/** Claim keys as a small JSON file, so an anonymous solver can keep credit across browsers. */
export function exportClaimKeys(): string {
  return JSON.stringify({ kind: 'workbenchq-kernel-claims', v: 1, claims: readClaims() }, null, 2);
}

/** Adds claim keys from an exported file. Returns how many were added. */
export function importClaimKeys(text: string): number {
  const parsed = JSON.parse(text) as { kind?: string; claims?: Record<string, unknown> };
  if (parsed?.kind !== 'workbenchq-kernel-claims' || !parsed.claims) throw new Error('Not a WorkBenchQ claim-keys file.');
  const current = readClaims();
  let added = 0;
  for (const [id, secret] of Object.entries(parsed.claims)) {
    if (typeof secret === 'string' && /^[\w-]{8,80}$/.test(id) && !current[id]) {
      current[id] = secret;
      added++;
    }
  }
  try {
    window.localStorage.setItem(CLAIMS_KEY, JSON.stringify(current));
  } catch {
    /* storage full or blocked */
  }
  return added;
}
