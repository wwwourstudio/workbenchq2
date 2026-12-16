/**
 * Kernels of Truth: shared model for the browser and the server.
 *
 * A kernel is a small, checkable fact a run uncovers. Today the solvable kind is a Q15
 * world-model kernel: a Groth16 window receipt (zk/circuits/zepto_window.circom) showing the
 * model predicted a regime so well that most 3-bit lanes stayed silent (|actual - pred| <= eps)
 * under a given envelope. Only the receipt's public part leaves the device: the 3-bit codes,
 * the predicted states the receiver already holds, the envelope and the proof. The true states,
 * the salt and the run that produced them stay local.
 *
 * A kernel is identified by its fingerprint (envelope + silent-lane bucket), which the server
 * recomputes from the receipt itself, so a client cannot claim a regime its proof does not show.
 */
import { ZEPTO_WINDOW, type ZeptoEnvelope } from './zeptoWire.ts';
import { PLATFORM_FEE_BPS, feeSplit, formatUsd, type EscrowState, type FeeSplit, type PaymentRecord } from './paymentsCore.ts';

export { formatUsd };

export type KernelDomain = 'q15_world_model' | 'lean_proof' | 'quantum_circuit' | 'guardrail';

export type KernelStatus = 'open' | 'in_progress' | 'solved';

/** Groth16 receipt state of the solving run. Only `verified` counts as a solve. */
export type KernelSnarkStatus = 'verified' | 'none';

export type KernelCreditMode = 'username' | 'anonymous';

/** What a run must show to solve an open kernel. */
export interface KernelTarget {
  /** Envelope clamp the run must use, if fixed. */
  maxDeltaQ15?: number;
  /** The run's eps must be at most this (tighter is harder). */
  maxEpsQ15: number;
  /** Share of 3-bit lanes that must stay silent, 0-100. */
  minSilentPct: number;
  /** Lanes the receipt must cover. */
  minLanes: number;
}

export interface KernelChecks {
  /** Q15 range and codec: proved in-circuit by the Groth16 receipt (Q15Bounds.lean covers the codec). */
  q15: boolean;
  /** Window passed the guardrail auditor: not tampered, no Byzantine packet, hash chain intact. */
  guardrail: boolean;
  /** The receipt's residual codec is the one proved in lean/Library/Core/Q15Bounds.lean. */
  lean: boolean;
}

/**
 * What the sponsor gets when the kernel is solved.
 * - open: the kernel, its SNARK receipt and the credit go public at once. The sponsor gets a
 *   "Sponsored by" credit and a verifiable certificate (the receipt bundle).
 * - private_delivery: the same public kernel and proof, plus the solver hands the sponsor the
 *   method that reached it (model config or weights) directly, device to device. The platform
 *   never holds that method: only the proof passes through it.
 */
export type KernelLicense = 'open' | 'private_delivery';

export const KERNEL_LICENSE_LABEL: Record<KernelLicense, string> = {
  open: 'Open kernel',
  private_delivery: 'Open kernel + private method',
};

export const KERNEL_LICENSE_DETAIL: Record<KernelLicense, string> = {
  open: 'Kernel, proof and credit go public. Sponsor gets credit and the verifiable receipt.',
  private_delivery:
    'Kernel and proof go public; the solver also hands the sponsor the method that reached it, device to device. WorkBenchQ never sees the method.',
};

/**
 * A pledge on a kernel. No money moves: payments are not integrated yet (see paymentsCore.ts).
 * pledged: posted, not charged. awarded: the kernel was solved and the pledge is owed to the
 * solver, still not charged. refunded: the problem's deadline passed unsolved, so the pledge
 * lapsed. held and released arrive with a payment provider.
 */
export interface KernelBounty {
  id: string;
  /** Pledged amount in whole US cents. */
  amountCents: number;
  /** Public name of the sponsor, or "Anonymous". */
  sponsor: string;
  note?: string;
  createdAtMs: number;
  state: EscrowState;
  payment: PaymentRecord;
  /** A compute bounty: QPU shots (thousands) pledged from a marketplace lot, shown beside the USD. */
  shotsK?: number;
  lotId?: string;
}

export interface KernelProofSummary {
  snark: KernelSnarkStatus;
  checks: KernelChecks;
  /** Poseidon commitments from the receipt (prevCommit, nextCommit, codesCommit, truthCommit). */
  commitments?: { prev: string; next: string; codes: string; truth: string };
  lanes?: number;
  silentPct?: number;
  envelope?: ZeptoEnvelope;
  seq?: number;
}

/** A kernel as anyone can see it. Never carries a user id. */
export interface PublicKernel {
  id: string;
  title: string;
  statement: string;
  domain: KernelDomain;
  status: KernelStatus;
  fingerprint: string | null;
  target: KernelTarget | null;
  /** Who posted the open kernel ("WorkBenchQ" for seeds), or "Anonymous". */
  postedBy: string;
  /** Who solved it, or "Anonymous". Null until solved. */
  solvedBy: string | null;
  hunters: number;
  proof: KernelProofSummary;
  bounties: KernelBounty[];
  createdAtMs: number;
  solvedAtMs: number | null;
  /** Free-form topic tags, lowercase. */
  tags: string[];
  /** What a sponsor gets when it is solved. */
  license: KernelLicense;
  /** Bounties lapse if it is still unsolved by then. Null: no deadline. */
  deadlineMs: number | null;
}

export const KERNEL_DOMAIN_LABEL: Record<KernelDomain, string> = {
  q15_world_model: 'Q15 world model',
  lean_proof: 'Lean proof',
  quantum_circuit: 'Quantum circuit',
  guardrail: 'Guardrail',
};

export const KERNEL_STATUS_LABEL: Record<KernelStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  solved: 'Solved',
};

/** Receipts must cover at least this many lanes to count as a kernel. */
export const KERNEL_MIN_LANES = 16;
/** Silent-lane buckets: a new kernel is the first verified run to reach a bucket. */
export const KERNEL_SILENT_BUCKET = 10;
/** Below this silent share a window is noise, not a kernel. */
export const KERNEL_MIN_SILENT_PCT = 50;

export function silentPct(codes: number[]): number {
  if (codes.length === 0) return 0;
  return Math.round((100 * codes.filter((c) => c === 0).length) / codes.length);
}

/** Bucket a run falls into, or null when it is not kernel-worthy. */
export function silentBucket(pct: number): number | null {
  if (pct < KERNEL_MIN_SILENT_PCT) return null;
  return Math.min(100, Math.floor(pct / KERNEL_SILENT_BUCKET) * KERNEL_SILENT_BUCKET);
}

export function q15Fingerprint(envelope: ZeptoEnvelope, codes: number[]): string | null {
  if (codes.length < KERNEL_MIN_LANES || codes.length > ZEPTO_WINDOW) return null;
  const bucket = silentBucket(silentPct(codes));
  if (bucket === null) return null;
  return `q15/m${envelope.maxDeltaQ15}/eps${envelope.epsQ15}/silent${bucket}`;
}

export function describeQ15Kernel(envelope: ZeptoEnvelope, bucket: number): { title: string; statement: string } {
  return {
    title: `${bucket}% silent at ε=${envelope.epsQ15}, m=${envelope.maxDeltaQ15}`,
    statement:
      `The local world model predicted a window well enough that at least ${bucket}% of its 3-bit lanes ` +
      `stayed within ε=${envelope.epsQ15} (Q15) under clamp m=${envelope.maxDeltaQ15}, ` +
      `proved by a Groth16 receipt without revealing the true states.`,
  };
}

/**
 * True when regime `a` is at least as strong as regime `b`: the same clamp m, an eps no looser and
 * a silent bucket no lower. A dominated run adds nothing new, so the registry folds it into the
 * kernel that already covers it instead of recording a near-duplicate.
 */
export function regimeCovers(
  a: { envelope: ZeptoEnvelope; silentPct: number },
  b: { envelope: ZeptoEnvelope; silentPct: number },
): boolean {
  const ba = silentBucket(a.silentPct);
  const bb = silentBucket(b.silentPct);
  if (ba === null || bb === null) return false;
  return a.envelope.maxDeltaQ15 === b.envelope.maxDeltaQ15 && a.envelope.epsQ15 <= b.envelope.epsQ15 && ba >= bb;
}

export function meetsTarget(target: KernelTarget, envelope: ZeptoEnvelope, codes: number[]): boolean {
  if (target.maxDeltaQ15 !== undefined && target.maxDeltaQ15 !== envelope.maxDeltaQ15) return false;
  if (envelope.epsQ15 > target.maxEpsQ15) return false;
  if (codes.length < target.minLanes) return false;
  return silentPct(codes) >= target.minSilentPct;
}

/** Live bounty value: pledged or awarded (lapsed pledges do not count). */
export function totalPledgedCents(k: Pick<PublicKernel, 'bounties'>): number {
  return k.bounties.reduce((sum, b) => sum + (b.state === 'refunded' ? 0 : b.amountCents), 0);
}

/** Solver payout for a kernel's bounty pool: the platform fee comes out of the pool at release. */
export function bountyPayout(k: Pick<PublicKernel, 'bounties'>): FeeSplit {
  return feeSplit(totalPledgedCents(k), PLATFORM_FEE_BPS.kernel_bounty);
}

export const KERNEL_BOUNTY_FEE_PCT = PLATFORM_FEE_BPS.kernel_bounty / 100;

/** Distinct named sponsors of a kernel (Anonymous counted once). */
export function sponsorsOf(k: Pick<PublicKernel, 'bounties'>): string[] {
  return [...new Set(k.bounties.filter((b) => b.state !== 'refunded').map((b) => b.sponsor))];
}

/** Lowercase, 2-24 chars of letters, digits and dashes; at most 5. */
export function cleanTags(x: unknown): string[] {
  if (!Array.isArray(x)) return [];
  const out: string[] = [];
  for (const t of x) {
    if (typeof t !== 'string') continue;
    const s = t
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24);
    if (s.length >= 2 && !out.includes(s)) out.push(s);
    if (out.length === 5) break;
  }
  return out;
}

/** How far a run's best candidate is from a target, 0 (far) to 1 (meets it). */
export function targetProgress(
  target: KernelTarget,
  run: { envelope: { maxDeltaQ15: number; epsQ15: number }; silentPct: number; lanes: number },
): number {
  if (target.maxDeltaQ15 !== undefined && target.maxDeltaQ15 !== run.envelope.maxDeltaQ15) return 0;
  const eps = Math.min(1, target.maxEpsQ15 / Math.max(1, run.envelope.epsQ15));
  const silent = Math.min(1, run.silentPct / target.minSilentPct);
  const lanes = Math.min(1, run.lanes / target.minLanes);
  return Math.round(eps * silent * lanes * 100) / 100;
}

// --- Shared kernel submission path ---------------------------------------------------------
// One validator for every producer that proposes a kernel (the Universe Gym first; agents and
// the sim router next) and for the server's POST /api/kernels, so both sides agree on the rules.

/** Strips control characters and trims; null unless the length is within [min, max]. */
export function cleanKernelText(x: unknown, min: number, max: number): string | null {
  if (typeof x !== 'string') return null;
  const s = x.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim();
  return s.length >= min && s.length <= max ? s : null;
}

/** A Q15 target the registry can check against a Groth16 window receipt, or null. */
export function parseKernelTarget(x: unknown): KernelTarget | null {
  const t = x as Partial<KernelTarget> | null;
  if (!t || typeof t !== 'object') return null;
  const okInt = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
  if (!okInt(t.maxEpsQ15, 1, 4096) || !okInt(t.minSilentPct, 50, 100) || !okInt(t.minLanes, 16, ZEPTO_WINDOW)) return null;
  if (t.maxDeltaQ15 !== undefined && !okInt(t.maxDeltaQ15, 1, 32767)) return null;
  return {
    maxEpsQ15: t.maxEpsQ15 as number,
    minSilentPct: t.minSilentPct as number,
    minLanes: t.minLanes as number,
    ...(t.maxDeltaQ15 !== undefined ? { maxDeltaQ15: t.maxDeltaQ15 } : {}),
  };
}

/** Where a proposal came from. It becomes a `from-...` tag on the open kernel. */
export type KernelProposalSource = 'universe_gym' | 'manual' | 'mesh_chaos_drill';

/**
 * What a producer may send to open a kernel: a short public summary and a checkable target.
 * Never the run, its states or the user's work: those stay on the device.
 */
export interface KernelProposal {
  title: string;
  statement: string;
  target: KernelTarget;
  tags: string[];
}

export type KernelProposalCheck = { ok: true; proposal: KernelProposal } | { ok: false; error: string };

export function checkKernelProposal(x: { title?: unknown; statement?: unknown; target?: unknown; tags?: unknown }): KernelProposalCheck {
  const title = cleanKernelText(x.title, 4, 90);
  const statement = cleanKernelText(x.statement, 10, 600);
  const target = parseKernelTarget(x.target);
  if (!title || !statement || !target) {
    return { ok: false, error: 'Send a title (4-90), a statement (10-600) and a Q15 target.' };
  }
  return { ok: true, proposal: { title, statement, target, tags: cleanTags(x.tags) } };
}

/** Tag that records which producer proposed a kernel, e.g. `from-universe-gym`. */
export function proposalSourceTag(source: KernelProposalSource): string {
  return `from-${source.replace(/_/g, '-')}`;
}
