import crypto from 'crypto';
import express from 'express';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { authenticateRequest } from './firebaseAuth.ts';
import { hmacSign } from './security.ts';

/**
 * Passkey (WebAuthn) sign-in.
 *
 * The passkey is the credential: the private key never leaves the user's device and is unlocked
 * by Face ID / Touch ID / Windows Hello (or its PIN) / a phone via QR. The server only keeps the
 * public key, a signature counter and, optionally, a SHA-256 commitment from the camera presence
 * step. No images or face data are ever sent here.
 *
 * Challenges are stateless HMAC-signed tokens (so any Cloud Run instance can verify them) and are
 * made single-use by atomically recording their nonce in the store.
 */

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const RP_NAME = 'WorkBenchQ';

export interface StoredPasskey {
  id: string; // base64url credential id
  uid: string;
  publicKey: string; // base64url COSE public key
  counter: number;
  transports: AuthenticatorTransportFuture[];
  deviceType: string;
  backedUp: boolean;
  createdAt: number;
  lastUsedAt: number;
  presenceCommitment: string | null;
}

export interface PasskeyStore {
  getCredential(id: string): Promise<StoredPasskey | null>;
  listCredentialIdsForUser(uid: string): Promise<{ id: string; transports: AuthenticatorTransportFuture[] }[]>;
  saveCredential(credential: StoredPasskey): Promise<void>;
  recordUse(id: string, counter: number, presenceCommitment: string | null): Promise<void>;
  /** Atomically marks a challenge nonce as used. Returns false if it was already used. */
  consumeNonce(nonce: string, expiresAtMs: number): Promise<boolean>;
}

export interface AccountIssuer {
  ensureUser(uid: string, displayName: string | null): Promise<void>;
  mintCustomToken(uid: string): Promise<string>;
}

export interface PasskeyBackend {
  store: PasskeyStore;
  issuer: AccountIssuer;
}

const DEFAULT_ORIGINS = ['https://workbenchq-428459039673.us-east1.run.app', 'http://localhost:3000'];

export function getAllowedPasskeyOrigins(): string[] {
  const configured = process.env.PASSKEY_ORIGINS?.split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return configured && configured.length > 0 ? configured : DEFAULT_ORIGINS;
}

/**
 * The page's own origin: either listed in PASSKEY_ORIGINS, or an https origin whose host is the
 * host this request was served on (same-origin call from the app itself, whatever its address).
 * Accepting the serving host is safe: browsers only let a page use passkeys for its own domain,
 * and every signed response is checked against this exact origin.
 */
function resolveOrigin(req: express.Request): { origin: string; rpID: string } | null {
  const origin = req.get('origin')?.trim().replace(/\/+$/, '');
  if (!origin) return null;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  const listed = getAllowedPasskeyOrigins().includes(origin);
  const servingHosts = [req.get('host'), ...(req.get('x-forwarded-host')?.split(',') ?? [])]
    .map((h) => h?.trim().toLowerCase())
    .filter(Boolean);
  const sameHost = url.protocol === 'https:' && servingHosts.includes(url.host.toLowerCase());
  if (!listed && !sameHost) return null;
  return { origin, rpID: url.hostname };
}

/**
 * GET requests carry no Origin header, so `/status` judges the address from the Host the request
 * was served on (the page is same-origin with the API). Mirrors `resolveOrigin`'s https rule.
 */
function resolveSameOriginFromHost(req: express.Request): { origin: string; rpID: string } | null {
  const host = (req.get('x-forwarded-host')?.split(',')[0] ?? req.get('host'))?.trim().toLowerCase();
  if (!host) return null;
  const proto = (req.get('x-forwarded-proto')?.split(',')[0] ?? req.protocol).trim();
  const origin = `${proto}://${host}`;
  if (proto === 'https' || getAllowedPasskeyOrigins().includes(origin)) {
    return { origin, rpID: host.split(':')[0] };
  }
  return null;
}

type ChallengePurpose = 'reg' | 'auth';

interface ChallengeClaims {
  purpose: ChallengePurpose;
  expiresAt: number;
  nonce: string;
  uid: string; // '-' for sign-in, where the credential decides the account
  mode: 'new' | 'attach' | '-';
  rpID: string;
}

function challengeBody(c: ChallengeClaims): string {
  return ['wbpk1', c.purpose, c.expiresAt, c.nonce, c.uid, c.mode, c.rpID].join('.');
}

export function issueChallenge(claims: Omit<ChallengeClaims, 'expiresAt' | 'nonce'>): string {
  const full: ChallengeClaims = {
    ...claims,
    expiresAt: Date.now() + CHALLENGE_TTL_MS,
    nonce: crypto.randomBytes(18).toString('base64url'),
  };
  const body = challengeBody(full);
  return `${body}.${hmacSign(body)}`;
}

/** Parses and authenticates a challenge as echoed back (base64url) in clientDataJSON. */
export function readChallenge(
  challengeB64url: string,
  purpose: ChallengePurpose,
  rpID: string,
): ChallengeClaims | null {
  let text: string;
  try {
    text = Buffer.from(challengeB64url, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  const parts = text.split('.');
  if (parts.length !== 8 || parts[0] !== 'wbpk1') return null;
  const [, p, exp, nonce, uid, mode, rp, mac] = parts;
  const claims: ChallengeClaims = {
    purpose: p as ChallengePurpose,
    expiresAt: Number(exp),
    nonce,
    uid,
    mode: mode as ChallengeClaims['mode'],
    rpID: rp,
  };
  const expected = Buffer.from(hmacSign(challengeBody(claims)), 'utf8');
  const given = Buffer.from(mac, 'utf8');
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  if (claims.purpose !== purpose || claims.rpID !== rpID) return null;
  if (!Number.isFinite(claims.expiresAt) || claims.expiresAt < Date.now()) return null;
  return claims;
}

function readPresenceCommitment(body: unknown): string | null {
  const raw = (body as { presenceCommitment?: unknown } | undefined)?.presenceCommitment;
  return typeof raw === 'string' && /^[0-9a-f]{64}$/.test(raw) ? raw : null;
}

function readDisplayName(body: unknown): string | null {
  const raw = (body as { displayName?: unknown } | undefined)?.displayName;
  if (typeof raw !== 'string') return null;
  const clean = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60);
  return clean || null;
}

/**
 * Minting a Firebase custom token needs the server's service account to hold the
 * "Service Account Token Creator" role. Without it the passkey was verified but sign-in can't
 * finish: say so plainly instead of failing with a bare 500.
 */
async function mintOrExplain(res: express.Response, mint: () => Promise<string>): Promise<string | null> {
  try {
    return await mint();
  } catch (error) {
    console.error('[passkey] could not issue a sign-in token:', error instanceof Error ? error.message : error);
    res.status(503).json({
      code: 'token_unavailable',
      error: 'Your passkey was accepted, but this server can’t finish passkey sign-in yet. Use Google or email for now.',
    });
    return null;
  }
}

function noStore(res: express.Response) {
  res.setHeader('Cache-Control', 'no-store');
}

export function createPasskeyRouter(
  getBackend: () => Promise<PasskeyBackend>,
  rateLimiter: express.RequestHandler,
): express.Router {
  const router = express.Router();
  router.use(rateLimiter);

  /**
   * Express 4 doesn't catch rejected async handlers: a store error would leave the request hanging
   * while the browser has already made a passkey. Answer with a clear error instead.
   */
  const safe =
    (handler: (req: express.Request, res: express.Response) => Promise<void>): express.RequestHandler =>
    (req, res) => {
      handler(req, res).catch((error: unknown) => {
        console.error('[passkey] request failed:', error instanceof Error ? error.message : error);
        if (!res.headersSent) {
          res.status(503).json({ error: "Passkey sign-in hit a server problem. Try again, or use Google or email." });
        }
      });
    };

  const withBackend = async (res: express.Response): Promise<PasskeyBackend | null> => {
    try {
      return await getBackend();
    } catch (error) {
      console.error('[passkey] backend unavailable:', error instanceof Error ? error.message : error);
      res.status(503).json({ error: "Passkey sign-in isn't set up on this server yet. Use another sign-in method." });
      return null;
    }
  };

  /** Lets the sign-in window decide up front whether to offer passkeys on this address. */
  router.get('/status', async (req, res) => {
    noStore(res);
    const site = resolveOrigin(req) ?? resolveSameOriginFromHost(req);
    let ready = false;
    try {
      await getBackend();
      ready = true;
    } catch {
      ready = false;
    }
    res.json({ ready, siteAllowed: Boolean(site) });
  });

  router.post('/register/options', safe(async (req, res) => {
    noStore(res);
    const site = resolveOrigin(req);
    if (!site) {
      res.status(400).json({ error: 'Passkeys are not enabled for this site address.' });
      return;
    }
    const backend = await withBackend(res);
    if (!backend) return;

    const hasBearer = Boolean(req.get('authorization'));
    const signedIn = hasBearer ? await authenticateRequest(req) : null;
    if (hasBearer && !signedIn) {
      res.status(401).json({ error: 'Your sign-in has expired. Please sign in again.' });
      return;
    }

    const uid = signedIn?.uid ?? `pk_${crypto.randomBytes(15).toString('base64url')}`;
    const mode = signedIn ? 'attach' : 'new';
    const displayName = readDisplayName(req.body) ?? signedIn?.email ?? 'WorkBenchQ user';
    const existing = signedIn ? await backend.store.listCredentialIdsForUser(uid) : [];

    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: site.rpID,
      userID: new TextEncoder().encode(uid),
      userName: displayName,
      userDisplayName: displayName,
      challenge: issueChallenge({ purpose: 'reg', uid, mode, rpID: site.rpID }),
      attestationType: 'none',
      excludeCredentials: existing,
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      supportedAlgorithmIDs: [-7, -257],
    });
    res.json({ options });
  }));

  router.post('/register/verify', safe(async (req, res) => {
    noStore(res);
    const site = resolveOrigin(req);
    if (!site) {
      res.status(400).json({ error: 'Passkeys are not enabled for this site address.' });
      return;
    }
    const backend = await withBackend(res);
    if (!backend) return;

    const response = req.body?.response as RegistrationResponseJSON | undefined;
    if (!response || typeof response !== 'object') {
      res.status(400).json({ error: 'Missing passkey response.' });
      return;
    }

    let claims: ChallengeClaims | null = null;
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: (c) => {
          claims = readChallenge(c, 'reg', site.rpID);
          return claims !== null;
        },
        expectedOrigin: site.origin,
        expectedRPID: site.rpID,
        requireUserVerification: true,
      });
    } catch (error) {
      if (claims === null) {
        // The challenge wasn't ours, expired, or was signed by another instance's key.
        console.warn('[passkey] registration challenge rejected for', site.rpID);
        res.status(400).json({
          code: 'challenge_rejected',
          error: 'This sign-up request expired. Please try again.',
        });
        return;
      }
      console.warn('[passkey] registration not verified:', error instanceof Error ? error.message : error);
      res.status(400).json({ error: "That passkey couldn't be verified. Please try again." });
      return;
    }
    const c = claims as ChallengeClaims | null;
    if (!verification.verified || !verification.registrationInfo || !c) {
      res.status(400).json({ error: "That passkey couldn't be verified. Please try again." });
      return;
    }

    if (c.mode === 'attach') {
      // Adding a device to an existing account: the caller must still be that account.
      const signedIn = await authenticateRequest(req);
      if (!signedIn || signedIn.uid !== c.uid) {
        res.status(401).json({ error: 'Sign in again to add this device.' });
        return;
      }
    }

    if (!(await backend.store.consumeNonce(c.nonce, c.expiresAt))) {
      res.status(400).json({ error: 'This request was already used. Please try again.' });
      return;
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    if (await backend.store.getCredential(credential.id)) {
      res.status(409).json({ code: 'already_registered', error: 'This passkey is already registered.' });
      return;
    }

    const now = Date.now();
    const saved = await backend.store
      .saveCredential({
        id: credential.id,
        uid: c.uid,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter,
        transports: credential.transports ?? [],
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
        createdAt: now,
        lastUsedAt: now,
        presenceCommitment: readPresenceCommitment(req.body),
      })
      .then(
        () => true,
        (error: unknown) => {
          console.error('[passkey] could not save a new passkey:', error instanceof Error ? error.message : error);
          return false;
        },
      );
    if (!saved) {
      res.status(503).json({
        code: 'not_saved',
        error: "Your device made a passkey, but our server couldn't save it, so it won't work. Try again, or use Google or email.",
      });
      return;
    }

    if (c.mode === 'attach') {
      res.json({ ok: true, added: true });
      return;
    }
    const token = await mintOrExplain(res, async () => {
      await backend.issuer.ensureUser(c.uid, readDisplayName(req.body));
      return backend.issuer.mintCustomToken(c.uid);
    });
    if (token) res.json({ ok: true, customToken: token });
  }));

  router.post('/login/options', safe(async (req, res) => {
    noStore(res);
    const site = resolveOrigin(req);
    if (!site) {
      res.status(400).json({ error: 'Passkeys are not enabled for this site address.' });
      return;
    }
    // Fail before the browser prompt opens, not after, when sign-in can't complete anyway.
    if (!(await withBackend(res))) return;
    const options = await generateAuthenticationOptions({
      rpID: site.rpID,
      challenge: issueChallenge({ purpose: 'auth', uid: '-', mode: '-', rpID: site.rpID }),
      userVerification: 'required',
      allowCredentials: [],
    });
    res.json({ options });
  }));

  router.post('/login/verify', safe(async (req, res) => {
    noStore(res);
    const site = resolveOrigin(req);
    if (!site) {
      res.status(400).json({ error: 'Passkeys are not enabled for this site address.' });
      return;
    }
    const backend = await withBackend(res);
    if (!backend) return;

    const response = req.body?.response as AuthenticationResponseJSON | undefined;
    if (!response || typeof response !== 'object' || typeof response.id !== 'string') {
      res.status(400).json({ error: 'Missing passkey response.' });
      return;
    }
    const stored = await backend.store.getCredential(response.id);
    if (!stored) {
      // Usually a passkey the browser made while an earlier sign-up failed before the server saved
      // it. Name the credential and site so the page can ask the browser to forget it.
      res.status(404).json({
        code: 'unknown_credential',
        credentialId: response.id,
        rpID: site.rpID,
        error:
          "This device has a WorkBenchQ passkey that our server never saved, so it can't sign you in. Create a new passkey, or use Google or email.",
      });
      return;
    }
    if (response.response?.userHandle) {
      const handle = Buffer.from(response.response.userHandle, 'base64url').toString('utf8');
      if (handle !== stored.uid) {
        res.status(400).json({ error: "That passkey couldn't be verified. Please try again." });
        return;
      }
    }

    let claims: ChallengeClaims | null = null;
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: (c) => {
          claims = readChallenge(c, 'auth', site.rpID);
          return claims !== null;
        },
        expectedOrigin: site.origin,
        expectedRPID: site.rpID,
        requireUserVerification: true,
        credential: {
          id: stored.id,
          publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')),
          counter: stored.counter,
          transports: stored.transports,
        },
      });
    } catch (error) {
      if (claims === null) {
        console.warn('[passkey] sign-in challenge rejected for', site.rpID);
        res.status(400).json({ code: 'challenge_rejected', error: 'This sign-in request expired. Please try again.' });
        return;
      }
      console.warn('[passkey] sign-in not verified:', error instanceof Error ? error.message : error);
      res.status(400).json({ error: "That passkey couldn't be verified. Please try again." });
      return;
    }
    const c = claims as ChallengeClaims | null;
    if (!verification.verified || !c) {
      res.status(400).json({ error: "That passkey couldn't be verified. Please try again." });
      return;
    }
    if (!(await backend.store.consumeNonce(c.nonce, c.expiresAt))) {
      res.status(400).json({ error: 'This request was already used. Please try again.' });
      return;
    }

    await backend.store.recordUse(
      stored.id,
      verification.authenticationInfo.newCounter,
      readPresenceCommitment(req.body),
    );
    const token = await mintOrExplain(res, () => backend.issuer.mintCustomToken(stored.uid));
    if (!token) return;
    const accepted = await backend.store.listCredentialIdsForUser(stored.uid).catch(() => null);
    res.json({
      ok: true,
      customToken: token,
      // Lets the page tell the browser which of this account's passkeys still work (Signal API).
      ...(accepted
        ? {
            rpID: site.rpID,
            userHandle: Buffer.from(stored.uid, 'utf8').toString('base64url'),
            acceptedCredentialIds: accepted.map((a) => a.id),
          }
        : {}),
    });
  }));

  return router;
}
