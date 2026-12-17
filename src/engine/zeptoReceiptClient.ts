/**
 * Browser side of the Zeptoverse 3-bit receipts: asks the server to prove one sealed window,
 * then checks the receipt the way a receiver would (proof, envelope, sequence number, packets,
 * and the states it already holds). Runs off the tick loop; a tick never waits on it.
 */
import type { GateEnvelope, SealedWindowHeader, WireTransition } from '../types/workbench';
import { ZEPTO_WINDOW, type ZeptoEnvelope } from './zeptoWire';
import { buildApiHeaders, isSignedIn } from '../lib/authHeaders';

export interface ZeptoWindowReceipt {
  seq: number;
  envelope: ZeptoEnvelope;
  transitions: WireTransition[];
  proof: unknown;
  publicSignals: string[];
}

export type ReceiptOutcome = Pick<SealedWindowHeader, 'snarkStatus' | 'proofLatencyMs' | 'snarkLanes' | 'snarkNote'> & {
  receipt?: ZeptoWindowReceipt;
};

interface ReceiverCheck {
  proofValid: boolean;
  envelopeMatches: boolean;
  codesMatch: boolean;
  prevMatches: boolean;
  nextMatches: boolean;
  accepted: boolean;
}

/** Lanes of one tick that go into a window receipt. */
export function sampleWindowLanes(transitions: WireTransition[] | undefined): WireTransition[] {
  return (transitions ?? []).slice(0, ZEPTO_WINDOW);
}

export function toZeptoEnvelope(env: Pick<GateEnvelope, 'maxDeltaQ15' | 'epsQ15'>): ZeptoEnvelope {
  return { maxDeltaQ15: env.maxDeltaQ15, epsQ15: env.epsQ15 };
}

async function postJson(url: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  // The prover and verifier need an account: answer locally instead of sending a request that gets a 401.
  if (!(await isSignedIn())) return { status: 401, data: { error: 'Sign in to seal windows.' } };
  const headers = await buildApiHeaders();
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    /* non-JSON error page */
  }
  return { status: res.status, data };
}

function describeFailure(c: ReceiverCheck): string {
  if (!c.proofValid) return 'Groth16 pairing check failed';
  if (!c.envelopeMatches) return 'receipt is for another envelope or sequence number';
  if (!c.codesMatch) return 'receipt does not match the 3-bit packets received';
  if (!c.prevMatches) return "receipt does not start from the receiver's states";
  return "committed next states differ from the receiver's";
}

/** Receiver-side check of a receipt (also used to re-check a tampered one). */
export async function checkReceipt(r: ZeptoWindowReceipt): Promise<{ accepted: boolean; note?: string }> {
  const { status, data } = await postJson('/api/zepto/verify', {
    proof: r.proof,
    publicSignals: r.publicSignals,
    envelope: r.envelope,
    seq: r.seq,
    prevStates: r.transitions.map((t) => t.pred),
    codes: r.transitions.map((t) => t.code),
  });
  if (status !== 200) throw new Error(typeof data.error === 'string' ? data.error : `verify returned ${status}`);
  const check = data as unknown as ReceiverCheck;
  return check.accepted ? { accepted: true } : { accepted: false, note: describeFailure(check) };
}

/** Proves and receiver-checks one window. Never throws: failures come back as a status. */
export async function proveWindow(
  seq: number,
  env: ZeptoEnvelope,
  transitions: WireTransition[],
): Promise<ReceiptOutcome> {
  const lanes = transitions.length;
  if (lanes === 0) return { snarkStatus: 'skipped', proofLatencyMs: 0, snarkLanes: 0, snarkNote: 'no 3-bit lanes this tick' };
  try {
    const { status, data } = await postJson('/api/zepto/prove', {
      seq,
      envelope: env,
      transitions: transitions.map(({ pred, actual, code }) => ({ pred, actual, code })),
    });
    if (status === 503) return { snarkStatus: 'skipped', proofLatencyMs: 0, snarkLanes: lanes, snarkNote: 'prover busy' };
    if (status === 422) {
      return {
        snarkStatus: 'rejected',
        proofLatencyMs: 0,
        snarkLanes: lanes,
        snarkNote: typeof data.error === 'string' ? data.error : 'witness rejected',
      };
    }
    if (status !== 200) {
      return {
        snarkStatus: 'unavailable',
        proofLatencyMs: 0,
        snarkLanes: lanes,
        snarkNote: typeof data.error === 'string' ? data.error : `prover returned ${status}`,
      };
    }
    const receipt: ZeptoWindowReceipt = {
      seq,
      envelope: env,
      transitions,
      proof: data.proof,
      publicSignals: data.publicSignals as string[],
    };
    const provingMs = Number(data.provingMs) || 0;
    const check = await checkReceipt(receipt);
    return {
      snarkStatus: check.accepted ? 'verified' : 'rejected',
      proofLatencyMs: provingMs,
      snarkLanes: lanes,
      snarkNote: check.note,
      receipt,
    };
  } catch (error) {
    return {
      snarkStatus: 'unavailable',
      proofLatencyMs: 0,
      snarkLanes: lanes,
      snarkNote: error instanceof Error ? error.message : 'prover unreachable',
    };
  }
}

/** A copy of the receipt with one public signal changed, as a forger would send it. */
export function forgeReceipt(r: ZeptoWindowReceipt): ZeptoWindowReceipt {
  const publicSignals = [...r.publicSignals];
  publicSignals[1] = (BigInt(publicSignals[1]) ^ 1n).toString();
  return { ...r, publicSignals };
}
