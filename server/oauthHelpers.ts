import crypto from 'node:crypto';
import { deriveSubkey, hmacSign } from './security.ts';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

export interface GitHubSessionUser {
  login: string;
  name: string | null;
  avatarUrl: string | null;
}

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

interface SessionEntry {
  accessToken: string;
  user?: GitHubSessionUser | null;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __wbOauthPendingStates?: Map<string, PendingStateEntry>;
  __wbOauthSessions?: Map<string, SessionEntry>;
};

const pendingStates = (globalStore.__wbOauthPendingStates ??= new Map());
const sessions = (globalStore.__wbOauthSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  requestHostHeader?: string | undefined,
): boolean {
  if (!originHeader) return false;
  try {
    const parsed = new URL(originHeader);
    if (parsed.origin === getExpectedOrigin()) return true;
    if (requestHostHeader) {
      const normalizedHost = requestHostHeader.split(',')[0].trim().toLowerCase();
      if (
        normalizedHost &&
        parsed.host.toLowerCase() === normalizedHost &&
        (parsed.protocol === 'https:' ||
          parsed.hostname === 'localhost' ||
          parsed.hostname === '127.0.0.1')
      ) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * OAuth state is stateless: `gh1.<expiresAt>.<sha256(nonce)>.<hmac>`, with the nonce in a cookie.
 * Any instance can check it (Cloud Run may route the callback elsewhere, or restart in between).
 * A per-instance set of used states stops replays on the instance that served the callback.
 */
export function createOAuthState(): { state: string; nonce: string } {
  const nonce = crypto.randomBytes(32).toString('hex');
  const body = `gh1.${Date.now() + STATE_TTL_MS}.${sha256Hex(nonce)}`;
  return { state: `${body}.${hmacSign(body)}`, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): boolean {
  if (!incomingState || !cookieNonce || incomingState.length > 512) return false;
  const parts = incomingState.split('.');
  if (parts.length !== 4 || parts[0] !== 'gh1') return false;
  const [, expRaw, nonceHash, sig] = parts;
  const body = `gh1.${expRaw}.${nonceHash}`;
  const expected = Buffer.from(hmacSign(body), 'utf8');
  const actual = Buffer.from(sig, 'utf8');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return false;
  const expiresAt = Number(expRaw);
  const now = Date.now();
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return false;
  const hashBuf = Buffer.from(nonceHash, 'utf8');
  const cookieHashBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (hashBuf.length !== cookieHashBuf.length || !crypto.timingSafeEqual(hashBuf, cookieHashBuf)) return false;

  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  if (pendingStates.has(incomingState)) return false; // single-use on this instance
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  pendingStates.set(incomingState, { nonceHash, expiresAt });
  return true;
}

const SEALED_PREFIX = 'gs1.';

/**
 * Seals a GitHub session into its own cookie value (AES-256-GCM under a key derived from the
 * server signing secret), so a session survives restarts and works on every instance.
 */
export function sealSessionToken(accessToken: string, user?: GitHubSessionUser | null): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveSubkey('github-session'), iv);
  const payload = JSON.stringify({ t: accessToken, u: user ?? null, e: Date.now() + SESSION_TTL_MS });
  const ct = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  return SEALED_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64url');
}

function unsealSessionToken(value: string): SessionEntry | null {
  try {
    const raw = Buffer.from(value.slice(SEALED_PREFIX.length), 'base64url');
    if (raw.length < 29) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveSubkey('github-session'), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(text) as { t?: unknown; u?: GitHubSessionUser | null; e?: unknown };
    if (typeof parsed.t !== 'string' || typeof parsed.e !== 'number' || parsed.e <= Date.now()) return null;
    return { accessToken: parsed.t, user: parsed.u ?? null, expiresAt: parsed.e };
  } catch {
    return null;
  }
}

export function saveSessionToken(
  sessionId: string,
  accessToken: string,
  user?: GitHubSessionUser | null,
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    accessToken,
    user: user ?? null,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getSessionEntry(sessionId: string | undefined): SessionEntry | null {
  if (!sessionId) return null;
  if (sessionId.startsWith(SEALED_PREFIX)) return unsealSessionToken(sessionId);
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function getSessionToken(sessionId: string | undefined): string | null {
  return getSessionEntry(sessionId)?.accessToken ?? null;
}

export function updateSessionUser(
  sessionId: string | undefined,
  user: GitHubSessionUser | null,
): void {
  if (!sessionId) return;
  const entry = sessions.get(sessionId);
  if (entry) {
    entry.user = user;
  }
}

export function deleteSessionToken(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider: 'github' }
    : {
        type: 'OAUTH_AUTH_ERROR',
        provider: 'github',
        error: errorMessage || 'Authentication failed',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'GitHub connected. This window will close automatically.'
    : 'GitHub authentication failed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>GitHub OAuth Callback</title>
    <style>
      body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0f1117; color: #f4f5f7; display: grid; place-items: center; min-height: 100vh; padding: 24px; text-align: center; }
      p { max-width: 380px; line-height: 1.5; color: #b8becd; font-size: 14px; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
