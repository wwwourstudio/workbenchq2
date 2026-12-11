import crypto from 'crypto';
import type express from 'express';

const EPHEMERAL_BOOT_SIGNING_KEY = crypto.randomBytes(32);

function getSigningKey(): Buffer {
  const configured = process.env.WORKBENCH_SIGNING_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured, 'utf8').digest();
  }
  return EPHEMERAL_BOOT_SIGNING_KEY;
}

export function getSessionScope(req: express.Request): string {
  const raw = req.header('x-wb-session-id')?.trim() ?? '';
  return /^[a-zA-Z0-9_-]{8,64}$/.test(raw) ? raw : 'anon';
}

export function isSafeHttpUrl(candidate: unknown): candidate is string {
  if (typeof candidate !== 'string') return false;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function applySecurityHeaders(
  _req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
}

export function applyScopedCors(req: express.Request, res: express.Response): void {
  const origin = req.header('origin');
  const allowedOrigins = new Set<string>([
    'https://workbenchq-428459039673.us-east1.run.app',
    'http://127.0.0.1:3000',
    'http://localhost:3000',
  ]);
  const configuredAppUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (configuredAppUrl) allowedOrigins.add(configuredAppUrl);

  if (origin && allowedOrigins.has(origin.replace(/\/+$/, ''))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-WB-Session-Id');
  }
}

interface RateEntry {
  timestamps: number[];
}

export function createRateLimiter(maxRequests: number, windowMs: number): express.RequestHandler {
  const buckets = new Map<string, RateEntry>();

  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, entry] of buckets.entries()) {
      const active = entry.timestamps.filter((t) => t > cutoff);
      if (active.length === 0) {
        buckets.delete(key);
      } else {
        entry.timestamps = active;
      }
    }
  }, Math.max(30_000, windowMs));
  cleanupTimer.unref();

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = req.ip || req.socket.remoteAddress || 'local';
    const now = Date.now();
    const cutoff = now - windowMs;
    const entry = buckets.get(key) ?? { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((t) => t > cutoff);

    if (entry.timestamps.length >= maxRequests) {
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait briefly before sending another request.',
      });
      return;
    }

    entry.timestamps.push(now);
    buckets.set(key, entry);
    if (buckets.size > 2000) {
      for (const [k, v] of buckets.entries()) {
        if (v.timestamps.length === 0 || v.timestamps[v.timestamps.length - 1] < cutoff) {
          buckets.delete(k);
        }
      }
    }
    next();
  };
}

export function signSandboxPayload(payload: Record<string, unknown>): string {
  const serialized = JSON.stringify(payload);
  return crypto
    .createHmac('sha256', getSigningKey())
    .update(serialized, 'utf8')
    .digest('base64url');
}

export function verifySandboxSignature(
  payload: Record<string, unknown>,
  signature: string,
): boolean {
  if (!signature || typeof signature !== 'string') return false;
  const expected = signSandboxPayload(payload);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
