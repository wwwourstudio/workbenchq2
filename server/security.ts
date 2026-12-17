import crypto from 'crypto';
import type express from 'express';

const EPHEMERAL_BOOT_SIGNING_KEY = crypto.randomBytes(32);

/**
 * A key shared by every server instance, loaded at boot when WORKBENCH_SIGNING_SECRET is not set
 * (server/firebaseAdmin.ts keeps it in Firestore). Without one, each instance signs with its own
 * boot key, so a passkey challenge, GitHub sign-in or billing signature made on one instance fails
 * on another, or after a restart.
 */
let sharedSigningKey: Buffer | null = null;

function envSigningKey(): Buffer | null {
  const configured = process.env.WORKBENCH_SIGNING_SECRET?.trim();
  return configured && configured.length >= 32 ? crypto.createHash('sha256').update(configured, 'utf8').digest() : null;
}

export function hasConfiguredSigningSecret(): boolean {
  return Boolean(envSigningKey() || sharedSigningKey);
}

/** Which key signs right now: the env secret, the shared stored key, or this instance's boot key. */
export function signingKeySource(): 'env' | 'shared' | 'ephemeral' {
  return envSigningKey() ? 'env' : sharedSigningKey ? 'shared' : 'ephemeral';
}

/**
 * Loads the shared key unless WORKBENCH_SIGNING_SECRET is set. Never throws: on failure (no
 * Firestore credentials, timeout) the instance keeps its boot key and says so.
 */
export async function initSharedSigningKey(
  load: () => Promise<Buffer>,
  timeoutMs = 8000,
): Promise<'env' | 'shared' | 'ephemeral'> {
  if (envSigningKey()) return 'env';
  try {
    const key = await Promise.race([
      load(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timed out')), timeoutMs).unref()),
    ]);
    if (key.length >= 32) sharedSigningKey = crypto.createHash('sha256').update(key).digest();
  } catch (error) {
    console.warn('Shared signing key unavailable:', error instanceof Error ? error.message : error);
  }
  return signingKeySource();
}

function getSigningKey(): Buffer {
  return envSigningKey() ?? sharedSigningKey ?? EPHEMERAL_BOOT_SIGNING_KEY;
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

const PAYPAL_HOSTS = 'https://www.paypal.com https://www.sandbox.paypal.com https://*.paypal.com https://*.paypalobjects.com';

const DEFAULT_FRAME_ANCESTORS = "'self' https://aistudio.google.com";

/**
 * Content-Security-Policy for the production build. Allows only this origin plus the Google /
 * Firebase endpoints the Auth + Firestore SDKs need, Google Fonts, WebAssembly compilation, and
 * PayPal's hosted card fields (script, iframes, 3-D Secure challenge frames and API calls).
 * Override framing with CSP_FRAME_ANCESTORS; set CSP_REPORT_ONLY=1 to observe before enforcing.
 */
export function buildContentSecurityPolicy(): string {
  const frameAncestors = process.env.CSP_FRAME_ANCESTORS?.trim() || DEFAULT_FRAME_ANCESTORS;
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net https://apis.google.com https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/ ${PAYPAL_HOSTS}`,
    `connect-src 'self' https://cdn.jsdelivr.net https://huggingface.co https://*.huggingface.co https://*.hf.co https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com ${PAYPAL_HOSTS}`,
    `frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://apis.google.com https://www.google.com/recaptcha/ ${PAYPAL_HOSTS} https://*.cardinalcommerce.com`,
    "img-src 'self' data: blob: https:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://github.com",
    `frame-ancestors ${frameAncestors}`,
  ].join('; ');
}

export function applySecurityHeaders(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Camera stays allowed for this origin only (planned presence check); everything else off.
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(self), payment=(self "https://www.paypal.com" "https://www.sandbox.paypal.com"), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (process.env.NODE_ENV === 'production') {
    const header =
      process.env.CSP_REPORT_ONLY === '1'
        ? 'Content-Security-Policy-Report-Only'
        : 'Content-Security-Policy';
    res.setHeader(header, buildContentSecurityPolicy());
    if (req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  }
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

  const reqHost = (req.header('x-forwarded-host') ?? req.header('host') ?? '').split(',')[0].trim().toLowerCase();
  const normalizedOrigin = origin ? origin.replace(/\/+$/, '') : '';
  let matchesHost = false;
  if (normalizedOrigin && reqHost) {
    try {
      const parsed = new URL(normalizedOrigin);
      const originHost = parsed.host.toLowerCase();
      if (originHost === reqHost && (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
        matchesHost = true;
      }
    } catch {
      matchesHost = false;
    }
  }

  if (normalizedOrigin && (allowedOrigins.has(normalizedOrigin) || matchesHost)) {
    res.setHeader('Access-Control-Allow-Origin', origin!);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-WB-Session-Id');
  }
}

const MAX_RATE_BUCKETS = 20_000;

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
    buckets.delete(key);
    buckets.set(key, entry); // re-insert so Map order tracks recency
    if (buckets.size > 2000) {
      for (const [k, v] of buckets.entries()) {
        if (v.timestamps.length === 0 || v.timestamps[v.timestamps.length - 1] < cutoff) {
          buckets.delete(k);
        }
      }
      // Hard cap so IP rotation (e.g. large IPv6 ranges) cannot grow memory without bound.
      while (buckets.size > MAX_RATE_BUCKETS) {
        const oldest = buckets.keys().next().value;
        if (oldest === undefined) break;
        buckets.delete(oldest);
      }
    }
    next();
  };
}

/** A 32-byte key for one purpose, derived from the server signing key (stable across instances when WORKBENCH_SIGNING_SECRET is set). */
export function deriveSubkey(label: string): Buffer {
  return crypto.createHmac('sha256', getSigningKey()).update(`wb-subkey:${label}`, 'utf8').digest();
}

/** HMAC-SHA256 (base64url) of an arbitrary string under the server signing key. */
export function hmacSign(data: string): string {
  return crypto.createHmac('sha256', getSigningKey()).update(data, 'utf8').digest('base64url');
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
