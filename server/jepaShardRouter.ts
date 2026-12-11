import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { applyScopedCors } from './security.ts';

const SHARD_MAX_DOMAINS = 1024;
const SHARD_GENESIS_HASH = '0'.repeat(64);

const clampQ15Int = (x: number, lo = -32768, hi = 32767): number => {
  const xi = Math.trunc(x) | 0;
  if (xi < lo) return lo;
  if (xi > hi) return hi;
  return xi;
};

const mulQ15Int = (a: number, b: number): number => {
  const ca = clampQ15Int(a);
  const cb = clampQ15Int(b);
  return clampQ15Int((ca * cb + 16384) >> 15);
};

const clampStepQ15Int = (pred: number, target: number, alpha: number): number => {
  const cp = clampQ15Int(pred);
  const ct = clampQ15Int(target);
  const ca = clampQ15Int(alpha, 0, 32767);
  const diff = clampQ15Int(ct - cp);
  return clampQ15Int(cp + mulQ15Int(diff, ca));
};

const mixU32Int = (a: number, b: number): number => {
  let x = ((a >>> 0) ^ Math.imul(b >>> 0, 2654435761)) >>> 0;
  x = Math.imul((x ^ (x >>> 16)) >>> 0, 2246822519) >>> 0;
  x = Math.imul((x ^ (x >>> 13)) >>> 0, 3266489917) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
};

export function createJepaShardRouter(
  rootDir: string,
  jepaShardRateLimiter: express.RequestHandler,
): express.Router {
  const router = express.Router();
  const shardDomainLru = new Map<
    string,
    { lastNonce: number; lastWindowHash: string; subEpsAccum: number[] }
  >();

  const readJsonIfExists = (relPath: string): unknown => {
    try {
      const baseDir = path.resolve(rootDir);
      const fullPath = path.resolve(baseDir, relPath);
      if (!fullPath.startsWith(baseDir + path.sep)) return null;
      if (!fs.existsSync(fullPath)) return null;
      return JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
    } catch {
      return null;
    }
  };

  router.options('/api/jepa-shard', (req, res) => {
    applyScopedCors(req, res);
    res.status(204).end();
  });

  router.get('/health', (req, res) => {
    applyScopedCors(req, res);
    res.json({
      ok: true,
      service: 'workbench-jepa-shard',
      wire_format: 'i32_v1',
      epistemic_mode: 'numerical_scan',
      tracked_domains: shardDomainLru.size,
    });
  });

  router.get('/api/manifest-lock', (req, res) => {
    applyScopedCors(req, res);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      manifestLock: readJsonIfExists('manifest.lock.json'),
      leanGraph: readJsonIfExists('artifacts/lean_graph.json'),
      ledger: readJsonIfExists('artifacts/proof_and_scan_ledger.json'),
      goldenVectors: readJsonIfExists('artifacts/q15_golden_vectors.json'),
      endToEndReceipt: readJsonIfExists('artifacts/end_to_end_receipt.json'),
    });
  });

  router.post('/api/jepa-shard', jepaShardRateLimiter, (req, res) => {
    applyScopedCors(req, res);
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

    const existing = shardDomainLru.get(domainHash);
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
    const dim = weightsQ15.length;
    const cap = subEpsDriftCapQ15;
    const maskWords = Math.ceil(n / 32);
    const divergeMask = new Array<number>(maskWords).fill(0);
    const resyncMask = new Array<number>(maskWords).fill(0);
    const digestWords = new Array<number>(8).fill(0);
    const predOut = new Array<number>(n).fill(0);
    const sqErrOut = new Array<number>(n).fill(0);

    const initAccum =
      Array.isArray(body.sub_eps_accum_q15) &&
      body.sub_eps_accum_q15.length === n &&
      body.sub_eps_accum_q15.every(isSafeInt)
        ? body.sub_eps_accum_q15
        : existing && existing.subEpsAccum.length === n
        ? existing.subEpsAccum
        : new Array<number>(n).fill(0);
    const subEpsOut = [...initAccum];

    let totalDivergences = 0;
    let totalResyncs = 0;
    let sqErrSum = 0;
    let minMargin = 32767;
    let worstAbsErr = -1;
    let worstPredQ15 = 0;
    let worstTargetQ15 = 0;

    for (let idx = 0; idx < n; idx++) {
      const s = clampQ15Int(stateQ15[idx]);
      const tgt = clampQ15Int(targetQ15[idx]);
      const w = clampQ15Int(weightsQ15[idx % dim]);

      const predRaw = mulQ15Int(s, w);
      const nextPred = clampStepQ15Int(predRaw, tgt, clampAlphaQ15);
      const residual = clampQ15Int(tgt - nextPred);
      const absRes = residual < 0 ? -residual : residual;
      const sqErr = clampQ15Int((residual * residual + 16384) >> 15, 0, 32767);
      const margin = clampQ15Int(32767 - absRes);

      const nextAccumRaw = subEpsOut[idx] + residual;
      const subEpsTripped = nextAccumRaw < -cap || nextAccumRaw > cap;
      const nextAccum = subEpsTripped ? 0 : clampQ15Int(nextAccumRaw, -cap, cap);

      const isDivergent = absRes > epsQ15;
      const needsResync = sqErr > maxSqErrQ15 || margin < minMarginQ15 || subEpsTripped;

      predOut[idx] = nextPred;
      sqErrOut[idx] = sqErr;
      subEpsOut[idx] = nextAccum;
      sqErrSum += sqErr;
      if (margin < minMargin) minMargin = margin;
      if (absRes > worstAbsErr) {
        worstAbsErr = absRes;
        worstPredQ15 = nextPred;
        worstTargetQ15 = tgt;
      }

      const wordIdx = idx >> 5;
      const bitMask = (1 << (idx & 31)) >>> 0;
      if (isDivergent) {
        divergeMask[wordIdx] = (divergeMask[wordIdx] | bitMask) >>> 0;
        totalDivergences += 1;
      }
      if (needsResync) {
        resyncMask[wordIdx] = (resyncMask[wordIdx] | bitMask) >>> 0;
        totalResyncs += 1;
      }

      const packedState = mixU32Int(nextPred >>> 0, sqErr >>> 0);
      const flags = (isDivergent ? 1 : 0) | (needsResync ? 2 : 0);
      const laneDigest = mixU32Int(
        (packedState ^ flags) >>> 0,
        (((idx ^ (seedId >>> 0)) + 0x9e3779b9) >>> 0),
      );
      digestWords[idx & 7] = (digestWords[idx & 7] ^ laneDigest) >>> 0;
    }

    const digestHex = digestWords
      .map((w) => (w >>> 0).toString(16).padStart(8, '0'))
      .join('');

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

    if (shardDomainLru.has(domainHash)) {
      shardDomainLru.delete(domainHash);
    } else if (shardDomainLru.size >= SHARD_MAX_DOMAINS) {
      const oldestKey = shardDomainLru.keys().next().value;
      if (oldestKey !== undefined) shardDomainLru.delete(oldestKey);
    }
    shardDomainLru.set(domainHash, {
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
    });
  });

  return router;
}
