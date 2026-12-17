import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { getFirebaseUser, requireFirebaseUser } from './firebaseAuth.ts';
import { applyScopedCors } from './security.ts';
import { getPublishedWindowSigner, signSealedWindow } from './ed25519Chain.ts';
import { jepaBatchClosedLoopCpu } from '../src/engine/q15.ts';

const SHARD_MAX_DOMAINS = 1024;
const SHARD_GENESIS_HASH = '0'.repeat(64);

export function createJepaShardRouter(
  rootDir: string,
  jepaShardRateLimiter: express.RequestHandler,
): express.Router {
  const router = express.Router();
  const shardDomainLru = new Map<
    string,
    { lastNonce: number; lastWindowHash: string; subEpsAccum: number[] }
  >();

  // Artifacts are read on every manifest-lock request; keep the parsed JSON until the file changes.
  const jsonCache = new Map<string, { mtimeMs: number; size: number; value: unknown }>();
  const readJsonIfExists = (relPath: string): unknown => {
    try {
      const baseDir = path.resolve(rootDir);
      const fullPath = path.resolve(baseDir, relPath);
      if (!fullPath.startsWith(baseDir + path.sep)) return null;
      const stat = fs.statSync(fullPath, { throwIfNoEntry: false });
      if (!stat) return null;
      const cached = jsonCache.get(fullPath);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.value;
      const value = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
      jsonCache.set(fullPath, { mtimeMs: stat.mtimeMs, size: stat.size, value });
      return value;
    } catch {
      return null;
    }
  };

  router.options('/api/jepa-shard', (req, res) => {
    applyScopedCors(req, res);
    res.status(204).end();
  });

  const handleShardHealth = (req: express.Request, res: express.Response) => {
    applyScopedCors(req, res);
    res.json({
      ok: true,
      service: 'workbench-jepa-shard',
      wire_format: 'i32_v1',
      epistemic_mode: 'numerical_scan',
      tracked_domains: shardDomainLru.size,
      published_window_signer_pubkey_hex: getPublishedWindowSigner().pubkeyHex,
    });
  };
  router.get('/health', handleShardHealth);
  router.get('/api/jepa-shard/health', handleShardHealth);

  const verifiedAuth = requireFirebaseUser({ requireVerifiedEmail: true });

  router.get('/api/manifest-lock', verifiedAuth, (req, res) => {
    applyScopedCors(req, res);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      publishedWindowSignerPubkeyHex: getPublishedWindowSigner().pubkeyHex,
      manifestLock: readJsonIfExists('manifest.lock.json'),
      leanGraph: readJsonIfExists('artifacts/lean_graph.json'),
      ledger: readJsonIfExists('artifacts/proof_and_scan_ledger.json'),
      goldenVectors: readJsonIfExists('artifacts/q15_golden_vectors.json'),
      endToEndReceipt: readJsonIfExists('artifacts/end_to_end_receipt.json'),
    });
  });

  router.post('/api/jepa-shard', jepaShardRateLimiter, verifiedAuth, (req, res) => {
    applyScopedCors(req, res);
    const uid = getFirebaseUser(res)!.uid;
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    if (body.q15_wire_format !== 'i32_v1') {
      res.status(400).json({ error: 'Invalid q15_wire_format; expected "i32_v1".' });
      return;
    }

    const domainHash = typeof body.domain_hash === 'string' ? body.domain_hash.trim() : '';
    if (!/^[a-zA-Z0-9_.\-:]{1,128}$/.test(domainHash)) {
      res.status(400).json({ error: 'Invalid domain_hash.' });
      return;
    }

    const isSafeInt = (v: unknown): v is number =>
      typeof v === 'number' && Number.isInteger(v) && Number.isSafeInteger(v);
    const isQ15Int = (v: unknown): v is number =>
      isSafeInt(v) && v >= -32768 && v <= 32767;

    const windowNonce = body.window_nonce;
    const epsQ15 = body.eps_q15;
    const maxSqErrQ15 = body.max_sq_err_q15;
    const minMarginQ15 = body.min_margin_q15 ?? 0;
    const clampAlphaQ15 = body.clamp_alpha_q15 ?? 16384;
    const subEpsDriftCapQ15 = body.sub_eps_drift_cap_q15 ?? 512;
    const seedId = body.seed_id ?? 1;

    if (
      !isSafeInt(windowNonce) ||
      windowNonce < 0 ||
      !isSafeInt(epsQ15) ||
      epsQ15 < 0 ||
      epsQ15 > 32767 ||
      !isSafeInt(maxSqErrQ15) ||
      maxSqErrQ15 < 0 ||
      !isSafeInt(minMarginQ15) ||
      minMarginQ15 < -32768 ||
      minMarginQ15 > 32767 ||
      !isSafeInt(clampAlphaQ15) ||
      clampAlphaQ15 < 0 ||
      clampAlphaQ15 > 32767 ||
      !isSafeInt(subEpsDriftCapQ15) ||
      subEpsDriftCapQ15 < 0 ||
      subEpsDriftCapQ15 > 32767 ||
      !isSafeInt(seedId)
    ) {
      res.status(400).json({
        error:
          'Envelope parameters out of bounds: require 0 <= eps_q15 <= 32767, max_sq_err_q15 >= 0, integer window_nonce >= 0.',
      });
      return;
    }

    const stateQ15 = body.state_q15;
    const targetQ15 = body.target_q15;
    const weightsQ15 = body.weights_q15;
    if (
      !Array.isArray(stateQ15) ||
      !Array.isArray(targetQ15) ||
      !Array.isArray(weightsQ15) ||
      stateQ15.length < 1 ||
      stateQ15.length > 4096 ||
      stateQ15.length !== targetQ15.length ||
      weightsQ15.length < 1 ||
      weightsQ15.length > 64 ||
      !stateQ15.every(isQ15Int) ||
      !targetQ15.every(isQ15Int) ||
      !weightsQ15.every(isQ15Int)
    ) {
      res.status(400).json({
        error:
          'Invalid i32_v1 arrays: require equal-length state_q15 & target_q15 (1..4096 Q15 ints) and weights_q15 (1..64 Q15 ints).',
      });
      return;
    }

    const domainKey = `${uid}:${domainHash}`;
    const existing = shardDomainLru.get(domainKey);
    if (existing && windowNonce <= existing.lastNonce) {
      res.status(409).json({
        error: 'Stale or replayed window_nonce for domain_hash.',
        domain_hash: domainHash,
        received_nonce: windowNonce,
        last_accepted_nonce: existing.lastNonce,
      });
      return;
    }

    const rawPrevHash = body.prev_window_hash;
    if (rawPrevHash !== undefined && rawPrevHash !== null) {
      if (typeof rawPrevHash !== 'string' || !/^[0-9a-f]{64}$/i.test(rawPrevHash)) {
        res.status(400).json({ error: 'prev_window_hash must be a 64-character hex SHA-256 digest.' });
        return;
      }
      if (existing && rawPrevHash.toLowerCase() !== existing.lastWindowHash) {
        res.status(409).json({
          error: 'Broken SealedWindowHeader hash chain: prev_window_hash does not match last sealed window.',
          domain_hash: domainHash,
          expected_prev_window_hash: existing.lastWindowHash,
        });
        return;
      }
    }

    const prevWindowHash =
      typeof rawPrevHash === 'string'
        ? rawPrevHash.toLowerCase()
        : existing?.lastWindowHash ?? SHARD_GENESIS_HASH;

    const n = stateQ15.length;
    const initAccum =
      Array.isArray(body.sub_eps_accum_q15) &&
      body.sub_eps_accum_q15.length === n &&
      body.sub_eps_accum_q15.every(isSafeInt)
        ? body.sub_eps_accum_q15
        : existing && existing.subEpsAccum.length === n
        ? existing.subEpsAccum
        : new Array<number>(n).fill(0);

    let totalDivergences = 0;
    let totalResyncs = 0;
    let sqErrSum = 0;
    let minMargin = 32767;
    let worstAbsErr = -1;
    let worstPredQ15 = 0;
    let worstTargetQ15 = 0;

    const loop = jepaBatchClosedLoopCpu(
      stateQ15,
      targetQ15,
      weightsQ15,
      {
        epsQ15,
        maxSqErrQ15,
        minMarginQ15,
        clampAlphaQ15,
        subEpsDriftCapQ15,
        seedId,
      },
      initAccum,
      (lane) => {
        sqErrSum += lane.sqErr;
        if (lane.margin < minMargin) minMargin = lane.margin;
        if (lane.absRes > worstAbsErr) {
          worstAbsErr = lane.absRes;
          worstPredQ15 = lane.nextPred;
          worstTargetQ15 = lane.target;
        }
        if (lane.isDivergent) totalDivergences += 1;
        if (lane.needsResync) totalResyncs += 1;
      },
    );
    const {
      predQ15: predOut,
      sqErrQ15: sqErrOut,
      subEpsAccumQ15: subEpsOut,
      divergeMask,
      resyncMask,
      digestHex,
    } = loop;

    const sealInput = [
      'wb_seal_v1',
      prevWindowHash,
      domainHash,
      windowNonce,
      seedId,
      epsQ15,
      maxSqErrQ15,
      minMarginQ15,
      clampAlphaQ15,
      subEpsDriftCapQ15,
      digestHex,
    ].join('|');
    const sealedWindowHash = crypto.createHash('sha256').update(sealInput, 'utf8').digest('hex');
    const { signerPubkeyHex, windowSigHex } = signSealedWindow(
      sealedWindowHash,
      windowNonce,
      domainHash,
    );

    if (shardDomainLru.has(domainKey)) {
      shardDomainLru.delete(domainKey);
    } else if (shardDomainLru.size >= SHARD_MAX_DOMAINS) {
      const oldestKey = shardDomainLru.keys().next().value;
      if (oldestKey !== undefined) shardDomainLru.delete(oldestKey);
    }
    shardDomainLru.set(domainKey, {
      lastNonce: windowNonce,
      lastWindowHash: sealedWindowHash,
      subEpsAccum: subEpsOut,
    });

    res.json({
      ok: true,
      epistemic_mode: 'numerical_scan',
      q15_wire_format: 'i32_v1',
      domain_hash: domainHash,
      window_nonce: windowNonce,
      prev_window_hash: prevWindowHash,
      pred_q15: predOut,
      sq_err_q15: sqErrOut,
      sub_eps_accum_q15: subEpsOut,
      diverge_mask: divergeMask,
      resync_mask: resyncMask,
      total_divergences: totalDivergences,
      total_resyncs: totalResyncs,
      mean_sq_err_q15: Math.trunc(sqErrSum / n),
      margin_q15: minMargin,
      worst_pred_q15: worstPredQ15,
      worst_target_q15: worstTargetQ15,
      digest_hex: digestHex,
      sealed_window_hash: sealedWindowHash,
      signer_pubkey_hex: signerPubkeyHex,
      window_sig_hex: windowSigHex,
    });
  });

  return router;
}
