import type express from 'express';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

/**
 * Server-side verification of Firebase Auth ID tokens.
 *
 * Firebase ID tokens are RS256 JWTs signed by Google's `securetoken` service. We verify the
 * signature against Google's published keys and check issuer, audience, expiry and subject, as
 * described in https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library
 */

const SECURETOKEN_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
);

const PROJECT_ID = (process.env.FIREBASE_PROJECT_ID?.trim() || firebaseConfig.projectId).trim();

let keyResolver: JWTVerifyGetKey = createRemoteJWKSet(SECURETOKEN_JWKS_URL, {
  cacheMaxAge: 60 * 60 * 1000,
  timeoutDuration: 5000,
});

/** Test hook: replace the key resolver (e.g. with a local JWKS). */
export function setFirebaseKeyResolverForTesting(resolver: JWTVerifyGetKey): void {
  keyResolver = resolver;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  /** Account created by passkey sign-in (no email); the passkey itself is the verification. */
  passkeyAccount: boolean;
  authTimeSec: number;
}

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser> {
  const { payload } = await jwtVerify(token, keyResolver, {
    algorithms: ['RS256'],
    issuer: `https://securetoken.google.com/${PROJECT_ID}`,
    audience: PROJECT_ID,
    clockTolerance: 30,
  });
  const uid = typeof payload.sub === 'string' ? payload.sub : '';
  if (!uid || uid.length > 128) {
    throw new Error('Firebase ID token has an invalid subject.');
  }
  const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : 0;
  if (authTime <= 0 || authTime > Math.floor(Date.now() / 1000) + 30) {
    throw new Error('Firebase ID token has an invalid auth_time.');
  }
  const signInProvider = (payload.firebase as { sign_in_provider?: unknown } | undefined)?.sign_in_provider;
  return {
    uid,
    email: typeof payload.email === 'string' ? payload.email.toLowerCase() : null,
    emailVerified: payload.email_verified === true,
    passkeyAccount: signInProvider === 'custom' && PASSKEY_UID_PATTERN.test(uid),
    authTimeSec: authTime,
  };
}

/** UIDs minted by server/passkeyRouter.ts for passkey-only accounts. */
export const PASSKEY_UID_PATTERN = /^pk_[A-Za-z0-9_-]{20}$/;

/** True when the account is verified: a verified email, or a passkey-only account. */
export function isVerifiedAccount(user: VerifiedFirebaseUser | null): boolean {
  return Boolean(user && (user.emailVerified || user.passkeyAccount));
}

function readBearerToken(req: express.Request): string | null {
  const header = req.header('authorization') ?? '';
  const match = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(header.trim());
  return match ? match[1] : null;
}

/** Verifies the request's bearer token if present; returns null when absent or invalid. */
export async function authenticateRequest(req: express.Request): Promise<VerifiedFirebaseUser | null> {
  const token = readBearerToken(req);
  if (!token) return null;
  try {
    return await verifyFirebaseIdToken(token);
  } catch {
    return null;
  }
}

export function getFirebaseUser(res: express.Response): VerifiedFirebaseUser | null {
  return (res.locals.firebaseUser as VerifiedFirebaseUser | undefined) ?? null;
}

/**
 * Express middleware that requires a valid Firebase ID token in `Authorization: Bearer <token>`.
 * The verified user is available via `getFirebaseUser(res)` / `res.locals.firebaseUser`.
 */
export function requireFirebaseUser(
  options: { requireVerifiedEmail?: boolean } = {},
): express.RequestHandler {
  return async (req, res, next) => {
    const token = readBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    let user: VerifiedFirebaseUser;
    try {
      user = await verifyFirebaseIdToken(token);
    } catch {
      res.status(401).json({ error: 'Your sign-in has expired. Please sign in again.' });
      return;
    }
    if (options.requireVerifiedEmail && !isVerifiedAccount(user)) {
      res.status(403).json({ error: 'Verify your account before using this feature.' });
      return;
    }
    res.locals.firebaseUser = user;
    next();
  };
}

/**
 * Express middleware that verifies a Firebase ID token when `Authorization` is provided,
 * rejecting invalid/expired tokens (401) or unverified accounts (403 when configured),
 * while allowing unauthenticated guest requests when no `Authorization` header is sent.
 */
export function optionalFirebaseUser(
  options: { requireVerifiedEmail?: boolean } = {},
): express.RequestHandler {
  return async (req, res, next) => {
    const rawHeader = req.header('authorization')?.trim() ?? '';
    if (!rawHeader) {
      next();
      return;
    }
    const token = readBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Invalid authorization header.' });
      return;
    }
    let user: VerifiedFirebaseUser;
    try {
      user = await verifyFirebaseIdToken(token);
    } catch {
      res.status(401).json({ error: 'Your sign-in has expired. Please sign in again.' });
      return;
    }
    if (options.requireVerifiedEmail && !isVerifiedAccount(user)) {
      res.status(403).json({ error: 'Verify your account before using this feature.' });
      return;
    }
    res.locals.firebaseUser = user;
    next();
  };
}

/** Comma-separated, lower-cased admin email allowlist from ADMIN_EMAILS (server-only). */
export function getAdminEmails(): Set<string> {
  return new Set(
    (process.env.ADMIN_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes('@')),
  );
}

export function isAdminUser(user: VerifiedFirebaseUser | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return getAdminEmails().has(user.email);
}

const GUEST_SESSION_RE = /^[a-zA-Z0-9_-]{8,64}$/;

/**
 * Returns the authenticated user's UID or a validated `guest:<sessionId>` key attached by
 * `requireVerifiedUserOrGuestSession`.
 */
export function getCallerOwnerKey(req: express.Request, res: express.Response): string | null {
  const user = getFirebaseUser(res);
  if (user) return user.uid;
  const cached = res.locals.guestOwnerKey;
  if (typeof cached === 'string' && cached.length > 0) return cached;
  const sessionId = req.header('x-wb-session-id')?.trim() ?? '';
  if (GUEST_SESSION_RE.test(sessionId)) {
    return `guest:${sessionId}`;
  }
  return null;
}

/**
 * Allows either a verified Firebase Auth user OR a rate-limited browser guest presenting a valid
 * `x-wb-session-id` header. Rejects invalid/expired tokens (401), unverified email tokens (403),
 * and anonymous requests carrying neither credentials nor a session header (401).
 */
export function requireVerifiedUserOrGuestSession(): express.RequestHandler {
  return async (req, res, next) => {
    const rawHeader = req.header('authorization')?.trim() ?? '';
    if (rawHeader) {
      const token = readBearerToken(req);
      if (!token) {
        res.status(401).json({ error: 'Invalid authorization header.' });
        return;
      }
      let user: VerifiedFirebaseUser;
      try {
        user = await verifyFirebaseIdToken(token);
      } catch {
        res.status(401).json({ error: 'Your sign-in has expired. Please sign in again.' });
        return;
      }
      if (!isVerifiedAccount(user)) {
        res.status(403).json({ error: 'Verify your account before using this feature.' });
        return;
      }
      res.locals.firebaseUser = user;
      next();
      return;
    }

    const sessionId = req.header('x-wb-session-id')?.trim() ?? '';
    if (!GUEST_SESSION_RE.test(sessionId)) {
      res.status(401).json({ error: 'Sign in or provide a valid session header.' });
      return;
    }
    res.locals.guestOwnerKey = `guest:${sessionId}`;
    next();
  };
}

