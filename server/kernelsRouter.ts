/**
 * Kernels of Truth registry: open, in-progress and solved kernels, credit and bounty pledges.
 *
 * A run solves a kernel only with a Groth16 window receipt that this server re-verifies with the
 * existing Zeptoverse verifier (server/zeptoProver.ts). The server recomputes the kernel's
 * fingerprint from the receipt's packets, so the claim cannot overstate what the proof shows.
 * Nothing private is sent: no true states, no salt, no run data.
 *
 * Bounties are pledges only. No payment provider is integrated and no money is charged or paid.
 *
 * Storage: in memory, optionally mirrored to a JSON file (KERNELS_STORE_PATH). The store is an
 * interface so a Firestore backend can replace it without touching the routes.
 */
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { ZEPTO_WINDOW, receiptField, type ZeptoEnvelope } from '../src/engine/zeptoWire.ts';
import { NO_PAYMENT } from '../src/engine/paymentsCore.ts';
import {
  checkKernelProposal,
  cleanKernelText as cleanText,
  describeQ15Kernel,
  meetsTarget,
  q15Fingerprint,
  regimeCovers,
  silentBucket,
  silentPct,
  type KernelBounty,
  type KernelCreditMode,
  type KernelDomain,
  type KernelLicense,
  type KernelTarget,
  type PublicKernel,
} from '../src/engine/kernelsOfTruth.ts';
import type { ZeptoProver } from './zeptoProver.ts';

/** A kernel as stored: the public view plus private fields that never leave the server. */
export interface StoredKernel extends PublicKernel {
  /** sha256 of the solver's claim secret; lets the solver (only) change their credit later. */
  claimSecretHash: string | null;
  solverUid: string | null;
  posterUid: string | null;
  /** Hunters (uid or session id) mapped to when they last started hunting. */
  hunterSeen: Record<string, number>;
  /** sha256 of the receipt's public signals, to refuse replays. */
  receiptDigest: string | null;
}

export interface KernelStore {
  list(): Promise<StoredKernel[]>;
  get(id: string): Promise<StoredKernel | null>;
  put(k: StoredKernel): Promise<void>;
}

export interface KernelIdentity {
  uid: string;
}

export interface KernelsRouterOptions {
  store: KernelStore;
  verifier: Pick<ZeptoProver, 'verify'>;
  /** Signed-in user from the request, or null. */
  identify(req: express.Request): Promise<KernelIdentity | null>;
  limiter: express.RequestHandler;
  now?: () => number;
  /** Called after a verified solve is stored (payments releases paid bounties here). */
  onSolved?: (k: StoredKernel) => Promise<void>;
  /** Called on live kernel mutations so the SSE stream broadcasts immediately. */
  onBroadcast?: (evt: { kind: 'created' | 'hunted' | 'solved' | 'credit' | 'bounty'; kernel: PublicKernel }) => void;
}

/** A hunter counts toward "in progress" for this long after they start. */
const HUNT_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_BOUNTY_CENTS = 10_000_000; // $100,000 per pledge
const MAX_BOUNTY_SHOTS_K = 500;
const MIN_BOUNTY_CENTS = 100; // $1
const DAY_MS = 24 * 60 * 60 * 1000;

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export function toPublicKernel(k: StoredKernel, now: number): PublicKernel {
  const hunters = Object.values(k.hunterSeen).filter((t) => now - t < HUNT_TTL_MS).length;
  const status = k.status === 'solved' ? 'solved' : hunters > 0 ? 'in_progress' : 'open';
  const deadlineMs = typeof k.deadlineMs === 'number' ? k.deadlineMs : null;
  const lapsed = status !== 'solved' && deadlineMs !== null && now > deadlineMs;
  return {
    id: k.id,
    title: k.title,
    statement: k.statement,
    domain: k.domain,
    status,
    fingerprint: k.fingerprint,
    target: k.target,
    postedBy: k.postedBy,
    solvedBy: k.solvedBy,
    hunters,
    proof: k.proof,
    // A deadline that passed unsolved lapses the open pledges (nothing was ever charged).
    bounties: lapsed ? k.bounties.map((b) => (b.state === 'pledged' ? { ...b, state: 'refunded' as const } : b)) : k.bounties,
    createdAtMs: k.createdAtMs,
    solvedAtMs: k.solvedAtMs,
    // Kernels stored before these fields existed get the defaults.
    tags: Array.isArray(k.tags) ? k.tags : [],
    license: k.license === 'private_delivery' ? 'private_delivery' : 'open',
    deadlineMs,
  };
}

export function cleanDisplayName(x: unknown): string | null {
  if (typeof x !== 'string') return null;
  const s = x.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
  return s.length >= 2 ? s : null;
}

export function newKernel(partial: Partial<StoredKernel> & Pick<StoredKernel, 'id' | 'title' | 'statement' | 'domain'>, now: number): StoredKernel {
  return {
    status: 'open',
    fingerprint: null,
    target: null,
    postedBy: 'Anonymous',
    solvedBy: null,
    hunters: 0,
    proof: { snark: 'none', checks: { q15: false, guardrail: false, lean: false } },
    bounties: [],
    createdAtMs: now,
    solvedAtMs: null,
    claimSecretHash: null,
    solverUid: null,
    posterUid: null,
    hunterSeen: {},
    receiptDigest: null,
    tags: [],
    license: 'open',
    deadlineMs: null,
    ...partial,
  };
}

/** Open kernels the registry starts with: real targets any local run can try for. */
export function seedKernels(now: number): StoredKernel[] {
  // Targets sit well past what the default simulation reaches on its own (it idles near 95%+
  // silent at eps 32-96), so solving one takes a sharper predictor, not just leaving a tab open.
  const seeds: Array<{ id: string; target: KernelTarget; title: string; statement: string; cents?: number; tags: string[] }> = [
    {
      id: 'kot-seed-silent95-eps16',
      target: { maxEpsQ15: 16, minSilentPct: 95, minLanes: 64 },
      title: '95% silent at ε ≤ 16',
      statement:
        'Keep at least 95% of a full 64-lane window silent with an error budget of 16 (Q15). ' +
        'Silent lanes cost zero bits on the wire, so this is a 20× compression of the correction stream at near-exact prediction.',
      tags: ['compression', 'world-model'],
    },
    {
      id: 'kot-seed-silent90-eps8',
      target: { maxEpsQ15: 8, minSilentPct: 90, minLanes: 64 },
      title: '90% silent at ε ≤ 8',
      statement: 'Cut the error budget to 8 and still keep 90% of a 64-lane window silent. Needs a sharper predictor, not a looser envelope.',
      cents: 25_000,
      tags: ['prediction', 'world-model'],
    },
    {
      id: 'kot-seed-silent85-eps4-m256',
      target: { maxDeltaQ15: 256, maxEpsQ15: 4, minSilentPct: 85, minLanes: 64 },
      title: '85% silent at ε ≤ 4, m = 256',
      statement: 'A full 64-lane window, the tightest clamp and an error budget of 4: 85% of lanes must need no correction at all.',
      cents: 100_000,
      tags: ['prediction', 'tight-clamp', 'world-model'],
    },
  ];
  return seeds.map((s) => {
    const k = newKernel(
      { id: s.id, title: s.title, statement: s.statement, domain: 'q15_world_model', target: s.target, postedBy: 'WorkBenchQ', tags: s.tags },
      now,
    );
    if (s.cents) {
      k.bounties.push({
        id: `${s.id}-b0`,
        amountCents: s.cents,
        sponsor: 'WorkBenchQ',
        note: 'Seed pledge. Not charged: payments are not live yet.',
        createdAtMs: now,
        state: 'pledged',
        payment: { ...NO_PAYMENT },
      });
    }
    return k;
  });
}

export function createMemoryKernelStore(initial: StoredKernel[] = [], filePath?: string): KernelStore {
  const map = new Map<string, StoredKernel>();
  if (filePath && fs.existsSync(filePath)) {
    try {
      for (const k of JSON.parse(fs.readFileSync(filePath, 'utf8')) as StoredKernel[]) map.set(k.id, k);
    } catch {
      /* corrupt file: start from the seeds */
    }
  }
  for (const k of initial) if (!map.has(k.id)) map.set(k.id, k);
  const persist = () => {
    if (!filePath) return;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify([...map.values()]));
    fs.renameSync(tmp, filePath);
  };
  return {
    async list() {
      return [...map.values()].map((k) => structuredClone(k));
    },
    async get(id) {
      const k = map.get(id);
      return k ? structuredClone(k) : null;
    },
    async put(k) {
      map.set(k.id, structuredClone(k));
      persist();
    },
  };
}

const intArray = (x: unknown, max: number): x is number[] =>
  Array.isArray(x) && x.length <= max && x.every((v) => Number.isInteger(v));

function parseEnvelope(x: unknown): ZeptoEnvelope | null {
  const e = x as Partial<ZeptoEnvelope> | null;
  if (!e || !Number.isInteger(e.maxDeltaQ15) || !Number.isInteger(e.epsQ15)) return null;
  return { maxDeltaQ15: e.maxDeltaQ15 as number, epsQ15: e.epsQ15 as number };
}

export function createKernelsRouter(opts: KernelsRouterOptions): express.Router {
  const { store, verifier, identify, limiter } = opts;
  const now = opts.now ?? Date.now;
  const router = express.Router();
  router.use(express.json({ limit: '64kb' }));

  router.get('/', async (_req, res) => {
    const t = now();
    const kernels = (await store.list()).map((k) => toPublicKernel(k, t));
    kernels.sort((a, b) => (b.solvedAtMs ?? b.createdAtMs) - (a.solvedAtMs ?? a.createdAtMs));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ kernels });
  });

  /** Ids of the kernels the signed-in user solved, so the hub can offer credit on any device. */
  router.get('/mine', limiter, async (req, res) => {
    const who = await identify(req);
    res.setHeader('Cache-Control', 'no-store');
    if (!who) {
      res.json({ solved: [] });
      return;
    }
    res.json({ solved: (await store.list()).filter((k) => k.solverUid === who.uid).map((k) => k.id) });
  });

  /** Post a new open kernel (a challenge). Signed-in users only. */
  router.post('/', limiter, async (req, res) => {
    const who = await identify(req);
    if (!who) {
      res.status(401).json({ error: 'Sign in to post a kernel.' });
      return;
    }
    const checked = checkKernelProposal(req.body ?? {});
    if (!checked.ok) {
      res.status(400).json({ error: checked.error });
      return;
    }
    const { title, statement, target, tags } = checked.proposal;
    const credit: KernelCreditMode = req.body?.credit === 'username' ? 'username' : 'anonymous';
    const name = credit === 'username' ? cleanDisplayName(req.body?.displayName) : null;
    const license: KernelLicense = req.body?.license === 'private_delivery' ? 'private_delivery' : 'open';
    const days = req.body?.deadlineDays;
    if (days !== undefined && days !== null && !(Number.isInteger(days) && days >= 7 && days <= 365)) {
      res.status(400).json({ error: 'A deadline must be 7 to 365 days.' });
      return;
    }
    const cents = req.body?.bountyCents;
    if (cents !== undefined && cents !== null && !(Number.isInteger(cents) && cents >= MIN_BOUNTY_CENTS && cents <= MAX_BOUNTY_CENTS)) {
      res.status(400).json({ error: 'Pledge between $1 and $100,000.' });
      return;
    }
    const t0 = now();
    const k = newKernel(
      {
        id: `kot-${crypto.randomUUID()}`,
        title,
        statement,
        domain: 'q15_world_model',
        target,
        postedBy: name ?? 'Anonymous',
        posterUid: who.uid,
        tags,
        license,
        deadlineMs: typeof days === 'number' ? t0 + days * DAY_MS : null,
      },
      t0,
    );
    // Posting with a bounty is one step: the poster's opening pledge, credited like the post.
    if (typeof cents === 'number') {
      k.bounties.push({
        id: `${k.id}-b0`,
        amountCents: cents,
        sponsor: name ?? 'Anonymous',
        createdAtMs: t0,
        state: 'pledged',
        payment: { ...NO_PAYMENT },
      });
    }
    await store.put(k);
    const pub = toPublicKernel(k, now());
    opts.onBroadcast?.({ kind: 'created', kernel: pub });
    res.status(201).json({ kernel: pub });
  });

  /** Mark yourself as hunting an open kernel; it shows "In progress" while anyone is. */
  router.post('/:id/hunt', limiter, async (req, res) => {
    const who = await identify(req);
    if (!who) {
      res.status(401).json({ error: 'Sign in to hunt a kernel.' });
      return;
    }
    const k = await store.get(req.params.id);
    if (!k) {
      res.status(404).json({ error: 'No such kernel.' });
      return;
    }
    if (k.status === 'solved') {
      res.status(409).json({ error: 'Already solved.' });
      return;
    }
    const hunter = `u:${who.uid}`;
    const t = now();
    for (const [h, seen] of Object.entries(k.hunterSeen)) if (t - seen >= HUNT_TTL_MS) delete k.hunterSeen[h];
    k.hunterSeen[hunter] = t;
    await store.put(k);
    const pub = toPublicKernel(k, t);
    opts.onBroadcast?.({ kind: 'hunted', kernel: pub });
    res.json({ kernel: pub });
  });

  /**
   * Submit a verified window receipt. Solves the first open kernel whose target it meets, or
   * records a new kernel for its fingerprint, or answers `known` when that kernel already exists.
   */
  router.post('/claim', limiter, async (req, res) => {
    const who = await identify(req);
    if (!who) {
      res.status(401).json({ error: 'Sign in to submit a kernel proof.' });
      return;
    }
    const { proof, publicSignals, envelope, seq, prevStates, codes, checks } = req.body ?? {};
    const env = parseEnvelope(envelope);
    if (
      !env ||
      !Number.isInteger(seq) ||
      !intArray(prevStates, ZEPTO_WINDOW) ||
      !intArray(codes, ZEPTO_WINDOW) ||
      prevStates.length !== codes.length ||
      !Array.isArray(publicSignals)
    ) {
      res.status(400).json({ error: 'Send the window receipt: proof, publicSignals, envelope, seq, prevStates and codes.' });
      return;
    }
    const guardrail = checks?.guardrail === true;
    if (!guardrail) {
      res.status(422).json({ error: 'The window did not pass the guardrail auditor.' });
      return;
    }
    const fingerprint = q15Fingerprint(env, codes);
    if (!fingerprint) {
      res.json({ outcome: 'not_a_kernel', silentPct: silentPct(codes) });
      return;
    }
    const digest = sha256(JSON.stringify(publicSignals));
    const all = await store.list();
    if (all.some((k) => k.receiptDigest === digest)) {
      res.status(409).json({ error: 'This receipt already solved a kernel.' });
      return;
    }
    const target = all.find((k) => k.status !== 'solved' && k.target && meetsTarget(k.target, env, codes));
    const run = { envelope: env, silentPct: silentPct(codes) };
    // Same fingerprint, or a solved kernel at the same clamp with an eps no looser and a silent
    // share no lower: the run is already covered, so it does not become a near-duplicate.
    const existing =
      all.find((k) => k.status === 'solved' && k.fingerprint === fingerprint) ??
      all.find(
        (k) =>
          k.status === 'solved' &&
          k.proof.envelope &&
          typeof k.proof.silentPct === 'number' &&
          regimeCovers({ envelope: k.proof.envelope, silentPct: k.proof.silentPct }, run),
      );
    if (!target && existing) {
      res.json({ outcome: 'known', kernel: toPublicKernel(existing, now()) });
      return;
    }

    const check = await verifier.verify({ proof, publicSignals, envelope: env, seq, prevStates, codes });
    if (!check.accepted) {
      res.status(422).json({ error: 'The Groth16 receipt did not verify.', check: { ...check, next: undefined } });
      return;
    }

    const secret = crypto.randomBytes(24).toString('base64url');
    const t = now();
    const pct = silentPct(codes);
    const proofSummary = {
      snark: 'verified' as const,
      checks: { q15: true, guardrail: true, lean: true },
      commitments: {
        prev: receiptField({ publicSignals }, 'prevCommit'),
        next: receiptField({ publicSignals }, 'nextCommit'),
        codes: receiptField({ publicSignals }, 'codesCommit'),
        truth: receiptField({ publicSignals }, 'truthCommit'),
      },
      lanes: codes.length,
      silentPct: pct,
      envelope: env,
      seq,
    };
    let k: StoredKernel;
    let outcome: 'solved' | 'discovered';
    if (target) {
      outcome = 'solved';
      k = target;
      k.fingerprint = fingerprint;
    } else {
      outcome = 'discovered';
      const bucket = silentBucket(pct) as number;
      k = newKernel({ id: `kot-${crypto.randomUUID()}`, domain: 'q15_world_model', fingerprint, ...describeQ15Kernel(env, bucket) }, t);
    }
    k.status = 'solved';
    k.solvedBy = 'Anonymous';
    k.solvedAtMs = t;
    k.solverUid = who.uid;
    k.claimSecretHash = sha256(secret);
    k.receiptDigest = digest;
    k.proof = proofSummary;
    k.hunterSeen = {};
    const lapsed = typeof k.deadlineMs === 'number' && t > k.deadlineMs;
    // Pledges and card-funded escrow both become owed to the solver; a lapsed pledge never was.
    // Lapsed escrow stays 'held' until the payments sweep refunds the sponsor's card.
    k.bounties = k.bounties.map((b): KernelBounty => {
      if (b.state === 'pledged') return { ...b, state: lapsed ? 'refunded' : 'awarded' };
      if (b.state === 'held' && !lapsed) return { ...b, state: 'awarded' };
      return b;
    });
    await store.put(k);
    if (opts.onSolved) await opts.onSolved(k).catch((e) => console.warn('Bounty release failed (the sweep retries):', e instanceof Error ? e.message : e));
    const pub = toPublicKernel(k, t);
    opts.onBroadcast?.({ kind: 'solved', kernel: pub });
    res.status(201).json({ outcome, kernel: pub, claimSecret: secret, canUseUsername: true });
  });

  /** The solver picks how they are credited. Username needs the same signed-in user. */
  router.post('/:id/credit', limiter, async (req, res) => {
    const k = await store.get(req.params.id);
    const secret = typeof req.body?.claimSecret === 'string' ? req.body.claimSecret : '';
    const who = await identify(req);
    // The claim secret proves it on this browser; the solving account proves it on any device,
    // so clearing browser storage does not cost a signed-in solver their credit.
    const bySecret = Boolean(k?.claimSecretHash && secret && sha256(secret) === k.claimSecretHash);
    const byAccount = Boolean(k?.solverUid && who && who.uid === k.solverUid);
    if (!k || (!bySecret && !byAccount)) {
      res.status(403).json({ error: 'Only the solver can change the credit.' });
      return;
    }
    const mode: KernelCreditMode = req.body?.mode === 'username' ? 'username' : 'anonymous';
    if (mode === 'anonymous') {
      k.solvedBy = 'Anonymous';
    } else {
      const name = cleanDisplayName(req.body?.displayName);
      if (!who || who.uid !== k.solverUid) {
        res.status(401).json({ error: 'Sign in with the account that solved it to show your name.' });
        return;
      }
      if (!name) {
        res.status(400).json({ error: 'Send a display name of 2-40 characters.' });
        return;
      }
      k.solvedBy = name;
    }
    await store.put(k);
    const pub = toPublicKernel(k, now());
    opts.onBroadcast?.({ kind: 'credit', kernel: pub });
    res.json({ kernel: pub });
  });

  /** Pledge a bounty on an open kernel. Stub: nothing is charged. */
  router.post('/:id/bounties', limiter, async (req, res) => {
    const who = await identify(req);
    if (!who) {
      res.status(401).json({ error: 'Sign in to pledge a bounty.' });
      return;
    }
    const k = await store.get(req.params.id);
    if (!k) {
      res.status(404).json({ error: 'No such kernel.' });
      return;
    }
    if (k.status === 'solved') {
      res.status(409).json({ error: 'This kernel is already solved.' });
      return;
    }
    if (typeof k.deadlineMs === 'number' && now() > k.deadlineMs) {
      res.status(409).json({ error: 'This kernel’s bounty deadline has passed.' });
      return;
    }
    // Compute bounty: QPU shots (thousands) escrowed from a marketplace lot on the sponsor's device.
    const rawShotsK = req.body?.shotsK;
    if (rawShotsK !== undefined && (!Number.isInteger(rawShotsK) || rawShotsK < 1 || rawShotsK > MAX_BOUNTY_SHOTS_K)) {
      res.status(400).json({ error: `Pledge between 1k and ${MAX_BOUNTY_SHOTS_K}k shots.` });
      return;
    }
    const shotsK: number | undefined = rawShotsK;
    const lotId =
      typeof req.body?.lotId === 'string' && /^[a-z]+_[a-z0-9]{4,40}$/.test(req.body.lotId) ? req.body.lotId : undefined;
    const cents = req.body?.amountCents ?? (shotsK ? 0 : undefined);
    const usdOk = Number.isInteger(cents) && cents >= MIN_BOUNTY_CENTS && cents <= MAX_BOUNTY_CENTS;
    if (!usdOk && !(shotsK && cents === 0)) {
      res.status(400).json({ error: 'Pledge between $1 and $100,000, or pledge QPU shots.' });
      return;
    }
    const sponsor = req.body?.credit === 'username' ? cleanDisplayName(req.body?.displayName) ?? 'Anonymous' : 'Anonymous';
    const note = cleanText(req.body?.note, 1, 200) ?? undefined;
    const bounty: KernelBounty = {
      id: `${k.id}-b${crypto.randomUUID().slice(0, 8)}`,
      amountCents: cents,
      sponsor,
      note,
      createdAtMs: now(),
      state: 'pledged',
      payment: { ...NO_PAYMENT },
      ...(shotsK ? { shotsK, ...(lotId ? { lotId } : {}) } : {}),
    };
    k.bounties.push(bounty);
    await store.put(k);
    const pub = toPublicKernel(k, now());
    opts.onBroadcast?.({ kind: 'bounty', kernel: pub });
    res.status(201).json({ kernel: pub, bounty });
  });

  return router;
}

export type { KernelDomain };
