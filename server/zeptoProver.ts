/**
 * Async Groth16 prover and receiver-side verifier for the Zeptoverse 3-bit residual wire.
 *
 * Hot path (browser, microseconds): one 3-bit code per transition, nothing else.
 * This module (server, ~seconds, never on the hot path): one receipt per window of
 * `ZEPTO_WINDOW` transitions, proved with `zk/circuits/zepto_window.circom`.
 *
 * Proving runs one window at a time with a short bounded queue. When the queue is full the
 * window is refused (`ZeptoBusyError`) rather than delaying the hot path; that window simply
 * never becomes final. A receiver accepts a window only if the proof verifies *and* the
 * commitments match the packets it received and the states it already holds.
 */
import { fork, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { poseidon4, poseidon5 } from 'poseidon-lite';
import { requireFirebaseUser } from './firebaseAuth.ts';
import { applyResidual3 } from '../src/engine/q15.ts';
import {
  buildWindowInput,
  receiptField,
  ZEPTO_PUBLIC_SIGNALS,
  ZEPTO_WINDOW,
  type ZeptoEnvelope,
  type ZeptoTransition,
} from '../src/engine/zeptoWire.ts';


export class ZeptoBusyError extends Error {
  constructor() {
    super('The prover is busy; this window will not be proved.');
  }
}

export interface ZeptoProveRequest {
  seq: number;
  envelope: ZeptoEnvelope;
  transitions: ZeptoTransition[];
}

export interface ZeptoProveResult {
  seq: number;
  proof: unknown;
  publicSignals: string[];
  /** Opens `truthCommit`; only the sender should keep it. */
  salt: string;
  provingMs: number;
}

export interface ZeptoReceiverCheck {
  proofValid: boolean;
  envelopeMatches: boolean;
  codesMatch: boolean;
  prevMatches: boolean;
  nextMatches: boolean;
  /** All of the above: the window can be treated as final. */
  accepted: boolean;
  /** Next states the receiver derived from its previous states and the 3-bit codes alone. */
  next: number[];
}

const PACK_STATES = 15;
const PACK_CODES = 16;

function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** Same packing as `PackQ15` / `Pack3` in the circuit. */
function packStates(xs: number[]): bigint[] {
  return chunks(xs, PACK_STATES).map((c) =>
    c.reduce((acc, x, j) => acc + (BigInt(x) + 32768n) * (1n << BigInt(16 * j)), 0n),
  );
}
function packCodes(xs: number[]): bigint[] {
  return chunks(xs, PACK_CODES).map((c) => c.reduce((acc, x, j) => acc + BigInt(x) * (1n << BigInt(3 * j)), 0n));
}

export interface ZeptoProverOptions {
  maxQueued?: number;
}

export function createZeptoProver(rootDir: string, options: ZeptoProverOptions = {}) {
  const dir = path.join(rootDir, 'zk', 'artifacts');
  const wasm = path.join(dir, 'zepto_window.wasm');
  const zkey = path.join(dir, 'zepto_window.zkey');
  const vkeyPath = path.join(dir, 'zepto_window.vkey.json');
  const manifestPath = path.join(dir, 'manifest.json');
  const available = [wasm, zkey, vkeyPath].every((p) => fs.existsSync(p));
  const maxQueued = options.maxQueued ?? 2;


  // Groth16 runs in a child process (server/zeptoWorker.mjs), started on first use and
  // released when idle so it never holds the server (or a test run) open.
  let worker: ChildProcess | null = null;
  let nextId = 1;
  const waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();
  function call<T>(msg: Record<string, unknown>): Promise<T> {
    if (!worker) {
      const w = fork(path.join(rootDir, 'server', 'zeptoWorker.mjs'), [], { execArgv: [], cwd: rootDir });
      w.on('message', (m: { id: number; ok: boolean; result?: unknown; error?: string }) => {
        const p = waiting.get(m.id);
        if (!p) return;
        waiting.delete(m.id);
        if (m.ok) p.resolve(m.result);
        else p.reject(new Error(m.error ?? 'Groth16 worker failed.'));
        if (waiting.size === 0) {
          w.unref();
          w.channel?.unref();
        }
      });
      w.on('exit', () => {
        if (worker === w) worker = null;
        for (const p of waiting.values()) p.reject(new Error('Groth16 worker exited.'));
        waiting.clear();
      });
      worker = w;
    }
    const w = worker;
    w.ref();
    w.channel?.ref();
    const id = nextId++;
    return new Promise<T>((resolve, reject) => {
      waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
      w.send({ id, ...msg });
    });
  }

  let tail: Promise<unknown> = Promise.resolve();
  let pending = 0;
  let proved = 0;
  let lastProvingMs: number | null = null;

  /** Poseidon over the packed words, as in the circuit (5 state packs, 4 code packs). */
  const hash = (inputs: bigint[]): string => (inputs.length === 4 ? poseidon4(inputs) : poseidon5(inputs)).toString();

  function status() {
    let manifest: unknown = null;
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    } catch {
      /* optional */
    }
    return { available, window: ZEPTO_WINDOW, pending, maxQueued, proved, lastProvingMs, manifest };
  }

  /** Validates, then queues one window. Rejects with ZeptoBusyError when the queue is full. */
  function prove(req: ZeptoProveRequest): Promise<ZeptoProveResult> {
    if (!available) return Promise.reject(new Error('Zeptoverse circuit artifacts are missing.'));
    // Build the witness first: a bad window fails here with a reason, before taking a queue slot.
    const salt = BigInt('0x' + crypto.randomBytes(31).toString('hex'));
    const { input } = buildWindowInput(req.transitions, req.envelope, req.seq, salt);
    if (pending >= maxQueued + 1) return Promise.reject(new ZeptoBusyError());
    pending += 1;
    const run = tail.then(async () => {
      const t0 = performance.now();
      try {
        const { proof, publicSignals } = await call<{ proof: unknown; publicSignals: string[] }>({
          op: 'prove',
          input,
          wasm,
          zkey,
        });
        lastProvingMs = Math.round(performance.now() - t0);
        proved += 1;
        return { seq: req.seq, proof, publicSignals, salt: salt.toString(), provingMs: lastProvingMs };
      } finally {
        pending -= 1;
      }
    });
    tail = run.catch(() => undefined);
    return run;
  }

  /**
   * Receiver check. `prevStates` are the predictions the receiver already holds; `codes` are the
   * 3-bit packets it received. Neither the true states nor the salt are needed.
   */
  async function verify(args: {
    proof: unknown;
    publicSignals: string[];
    envelope: ZeptoEnvelope;
    seq: number;
    prevStates: number[];
    codes: number[];
  }): Promise<ZeptoReceiverCheck> {
    const pad = <T>(xs: T[], fill: T) => [...xs, ...Array<T>(Math.max(0, ZEPTO_WINDOW - xs.length)).fill(fill)];
    const prev = pad(args.prevStates, 0).slice(0, ZEPTO_WINDOW);
    const codes = pad(args.codes, 0).slice(0, ZEPTO_WINDOW);
    const next = prev.map((p, i) => applyResidual3(p, codes[i], args.envelope.maxDeltaQ15));
    const ps = args.publicSignals;
    let proofValid = false;
    if (available && Array.isArray(ps) && ps.length === ZEPTO_PUBLIC_SIGNALS.length) {
      try {
        proofValid = await call<boolean>({ op: 'verify', vkey: vkeyPath, publicSignals: ps, proof: args.proof });
      } catch {
        proofValid = false;
      }
    }
    const r = { publicSignals: ps ?? [] };
    const envelopeMatches =
      receiptField(r, 'm') === String(args.envelope.maxDeltaQ15) &&
      receiptField(r, 'eps') === String(args.envelope.epsQ15) &&
      receiptField(r, 'seq') === String(args.seq);
    const codesMatch = receiptField(r, 'codesCommit') === hash(packCodes(codes));
    const prevMatches = receiptField(r, 'prevCommit') === hash(packStates(prev));
    const nextMatches = receiptField(r, 'nextCommit') === hash(packStates(next));
    return {
      proofValid,
      envelopeMatches,
      codesMatch,
      prevMatches,
      nextMatches,
      accepted: proofValid && envelopeMatches && codesMatch && prevMatches && nextMatches,
      next,
    };
  }

  /** Stops the Groth16 worker (it restarts on the next call). */
  function close() {
    worker?.disconnect();
    worker = null;
  }

  return { available, status, prove, verify, close };
}

export type ZeptoProver = ReturnType<typeof createZeptoProver>;

export const intArray = (x: unknown, max: number): x is number[] =>
  Array.isArray(x) && x.length <= max && x.every((v) => Number.isInteger(v));

export function parseEnvelope(x: unknown): ZeptoEnvelope | null {
  const e = x as Partial<ZeptoEnvelope> | null;
  if (!e || !Number.isInteger(e.maxDeltaQ15) || !Number.isInteger(e.epsQ15)) return null;
  return { maxDeltaQ15: e.maxDeltaQ15 as number, epsQ15: e.epsQ15 as number };
}

export function createZeptoRouter(prover: ZeptoProver, limiter: express.RequestHandler): express.Router {
  const router = express.Router();
  router.use(express.json({ limit: '64kb' }));

  router.get('/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(prover.status());
  });

  const verifiedAuth = requireFirebaseUser({ requireVerifiedEmail: true });

  router.post('/prove', limiter, verifiedAuth, async (req, res) => {
    const { seq, envelope, transitions } = req.body ?? {};
    const env = parseEnvelope(envelope);
    const ok =
      Number.isInteger(seq) &&
      seq >= 0 &&
      env &&
      Array.isArray(transitions) &&
      transitions.length <= ZEPTO_WINDOW &&
      transitions.every(
        (t: ZeptoTransition) =>
          t && Number.isInteger(t.pred) && Number.isInteger(t.actual) && Number.isInteger(t.code),
      );
    if (!ok) {
      res.status(400).json({ error: `Send seq, envelope and at most ${ZEPTO_WINDOW} integer transitions.` });
      return;
    }
    try {
      res.json(await prover.prove({ seq, envelope: env, transitions }));
    } catch (error) {
      if (error instanceof ZeptoBusyError) res.status(503).json({ error: error.message, busy: true });
      else res.status(422).json({ error: error instanceof Error ? error.message : 'Proof failed.' });
    }
  });

  router.post('/verify', limiter, verifiedAuth, async (req, res) => {
    const { proof, publicSignals, envelope, seq, prevStates, codes } = req.body ?? {};
    const env = parseEnvelope(envelope);
    if (
      !env ||
      !Number.isInteger(seq) ||
      !intArray(prevStates, ZEPTO_WINDOW) ||
      !intArray(codes, ZEPTO_WINDOW) ||
      !Array.isArray(publicSignals)
    ) {
      res.status(400).json({ error: 'Send proof, publicSignals, envelope, seq, prevStates and codes.' });
      return;
    }
    res.json(await prover.verify({ proof, publicSignals, envelope: env, seq, prevStates, codes }));
  });

  return router;
}
