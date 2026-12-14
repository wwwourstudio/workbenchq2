import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import express from 'express';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { isVerifiedAccount, setFirebaseKeyResolverForTesting, verifyFirebaseIdToken } from './firebaseAuth.ts';
import {
  createPasskeyRouter,
  type PasskeyBackend,
  type StoredPasskey,
} from './passkeyRouter.ts';

/**
 * End-to-end passkey ceremonies against the real router, using a software authenticator
 * (P-256 key, "none" attestation, user-verified) and an in-memory backend.
 */

const ORIGIN = 'http://localhost:3000';
const RP_ID = 'localhost';
process.env.PASSKEY_ORIGINS = ORIGIN;

const b64u = (b: Uint8Array | Buffer) => Buffer.from(b).toString('base64url');
const sha256 = (b: Uint8Array | Buffer | string) => crypto.createHash('sha256').update(b).digest();

class SoftAuthenticator {
  readonly credId = crypto.randomBytes(32);
  private readonly keys = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  private counter = 0;
  userHandle: string | null = null;

  register(options: { challenge: string; user: { id: string } }, origin = ORIGIN) {
    this.userHandle = options.user.id;
    const jwk = this.keys.publicKey.export({ format: 'jwk' });
    const cose = new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))],
      [-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))],
    ]);
    const coseBytes = isoCBOR.encode(cose);
    const idLen = Buffer.alloc(2);
    idLen.writeUInt16BE(this.credId.length);
    const authData = Buffer.concat([
      sha256(RP_ID),
      Buffer.from([0x45]), // UP | UV | AT
      Buffer.alloc(4),
      Buffer.alloc(16), // aaguid
      idLen,
      this.credId,
      Buffer.from(coseBytes),
    ]);
    const attestationObject = isoCBOR.encode(
      new Map<string, unknown>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', new Uint8Array(authData)],
      ]) as never,
    );
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin, crossOrigin: false }),
    );
    return {
      id: b64u(this.credId),
      rawId: b64u(this.credId),
      type: 'public-key',
      response: {
        clientDataJSON: b64u(clientDataJSON),
        attestationObject: b64u(attestationObject),
        transports: ['internal'],
      },
      clientExtensionResults: {},
    };
  }

  authenticate(options: { challenge: string }, origin = ORIGIN) {
    this.counter += 1;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    const authData = Buffer.concat([sha256(RP_ID), Buffer.from([0x05]), counter]);
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin, crossOrigin: false }),
    );
    const signature = crypto.sign('sha256', Buffer.concat([authData, sha256(clientDataJSON)]), this.keys.privateKey);
    return {
      id: b64u(this.credId),
      rawId: b64u(this.credId),
      type: 'public-key',
      response: {
        clientDataJSON: b64u(clientDataJSON),
        authenticatorData: b64u(authData),
        signature: b64u(signature),
        userHandle: this.userHandle ?? undefined,
      },
      clientExtensionResults: {},
    };
  }
}

const credentials = new Map<string, StoredPasskey>();
const usedNonces = new Set<string>();
const users = new Map<string, string | null>();
let backendUp = true;

const memoryBackend: PasskeyBackend = {
  store: {
    async getCredential(id) {
      return credentials.get(id) ?? null;
    },
    async listCredentialIdsForUser(uid) {
      return [...credentials.values()].filter((c) => c.uid === uid).map((c) => ({ id: c.id, transports: c.transports }));
    },
    async saveCredential(c) {
      credentials.set(c.id, { ...c });
    },
    async recordUse(id, counter, presenceCommitment) {
      const c = credentials.get(id)!;
      c.counter = counter;
      if (presenceCommitment) c.presenceCommitment = presenceCommitment;
    },
    async consumeNonce(nonce) {
      if (usedNonces.has(nonce)) return false;
      usedNonces.add(nonce);
      return true;
    },
  },
  issuer: {
    async ensureUser(uid, displayName) {
      if (!users.has(uid)) users.set(uid, displayName);
    },
    async mintCustomToken(uid) {
      return `custom-token-for:${uid}`;
    },
  },
};

let baseUrl = '';
let server: ReturnType<express.Express['listen']>;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(
    '/api/passkey',
    createPasskeyRouter(
      async () => {
        if (!backendUp) throw new Error('no credentials');
        return memoryBackend;
      },
      (_req, _res, next) => next(),
    ),
  );
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server.close());

async function post(path: string, body: unknown = {}, origin = ORIGIN, headers: Record<string, string> = {}) {
  const res = await fetch(`${baseUrl}/api/passkey${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

const device = new SoftAuthenticator();
let accountUid = '';

test('new account: register a passkey and receive a Firebase custom token', async () => {
  const opts = await post('/register/options', { displayName: 'Ada' });
  assert.equal(opts.status, 200);
  assert.equal(opts.body.options.rp.id, RP_ID);
  assert.equal(opts.body.options.authenticatorSelection.userVerification, 'required');

  const commitment = 'a'.repeat(64);
  const verify = await post('/register/verify', {
    response: device.register(opts.body.options),
    presenceCommitment: commitment,
    displayName: 'Ada',
  });
  assert.equal(verify.status, 200, JSON.stringify(verify.body));
  const uid = String(verify.body.customToken).replace('custom-token-for:', '');
  assert.match(uid, /^pk_[A-Za-z0-9_-]{20}$/);
  accountUid = uid;
  assert.equal(users.get(uid), 'Ada');

  const stored = credentials.get(b64u(device.credId))!;
  assert.equal(stored.uid, uid);
  assert.equal(stored.presenceCommitment, commitment);
  // Only public key material is stored.
  assert.deepEqual(Object.keys(stored).sort(), [
    'backedUp', 'counter', 'createdAt', 'deviceType', 'id', 'lastUsedAt', 'presenceCommitment', 'publicKey', 'transports', 'uid',
  ]);
});

test('sign in with the passkey returns a token for the same account', async () => {
  const opts = await post('/login/options');
  assert.equal(opts.status, 200);
  const response = device.authenticate(opts.body.options);
  const verify = await post('/login/verify', { response });
  assert.equal(verify.status, 200, JSON.stringify(verify.body));
  assert.equal(verify.body.customToken, `custom-token-for:${accountUid}`);
  assert.equal(credentials.get(b64u(device.credId))!.counter, 1);
  // The page gets this account's working passkeys, to prune stale ones from the password manager.
  assert.equal(verify.body.rpID, RP_ID);
  assert.equal(Buffer.from(verify.body.userHandle, 'base64url').toString('utf8'), accountUid);
  assert.deepEqual(verify.body.acceptedCredentialIds, [b64u(device.credId)]);

  // Replaying the exact same signed response is refused.
  const replay = await post('/login/verify', { response });
  assert.equal(replay.status, 400);
});

test('a response made for another website is refused', async () => {
  const opts = await post('/login/options');
  const verify = await post('/login/verify', { response: device.authenticate(opts.body.options, 'https://evil.example') });
  assert.equal(verify.status, 400);
});

test('requests from an origin that is not allowed are refused', async () => {
  assert.equal((await post('/login/options', {}, 'https://evil.example')).status, 400);
  assert.equal((await post('/register/options', {}, 'https://evil.example')).status, 400);
});

test('the app\'s own https address works without being listed', async () => {
  const res = await post('/login/options', {}, 'https://ais-pre-example.run.app', { 'X-Forwarded-Host': 'ais-pre-example.run.app' });
  assert.equal(res.status, 200);
  assert.equal(res.body.options.rpId, 'ais-pre-example.run.app');
  // ...but a different https site calling in is still refused.
  const other = await post('/login/options', {}, 'https://evil.example', { 'X-Forwarded-Host': 'ais-pre-example.run.app' });
  assert.equal(other.status, 400);
});

test('a forged challenge is refused', async () => {
  const forged = Buffer.from(
    `wbpk1.auth.${Date.now() + 60_000}.nonce123.-.-.${RP_ID}.${'A'.repeat(43)}`,
  ).toString('base64url');
  const verify = await post('/login/verify', { response: device.authenticate({ challenge: forged }) });
  assert.equal(verify.status, 400);
});

test('a sign-in challenge cannot be used to register', async () => {
  const signInOpts = await post('/login/options');
  const other = new SoftAuthenticator();
  const verify = await post('/register/verify', {
    response: other.register({ challenge: signInOpts.body.options.challenge, user: { id: b64u(Buffer.from('x')) } }),
  });
  assert.equal(verify.status, 400);
});

test('an unknown passkey gets a clear 404 naming it, so the browser can be told to forget it', async () => {
  const opts = await post('/login/options');
  const stranger = new SoftAuthenticator();
  const verify = await post('/login/verify', { response: stranger.authenticate(opts.body.options) });
  assert.equal(verify.status, 404);
  assert.equal(verify.body.code, 'unknown_credential');
  assert.equal(verify.body.credentialId, b64u(stranger.credId));
  assert.equal(verify.body.rpID, RP_ID);
});

test('a passkey the server could not save is reported, not left to fail at sign-in', async () => {
  const original = memoryBackend.store.saveCredential;
  memoryBackend.store.saveCredential = async () => {
    throw new Error('PERMISSION_DENIED');
  };
  const orphan = new SoftAuthenticator();
  try {
    const opts = await post('/register/options', { displayName: 'Orphan' });
    const verify = await post('/register/verify', { response: orphan.register(opts.body.options) });
    assert.equal(verify.status, 503);
    assert.equal(verify.body.code, 'not_saved');
    assert.equal(verify.body.customToken, undefined);
  } finally {
    memoryBackend.store.saveCredential = original;
  }
  assert.equal(credentials.has(b64u(orphan.credId)), false);
});

test('a store error mid-sign-in answers 503 instead of hanging', async () => {
  const original = memoryBackend.store.getCredential;
  memoryBackend.store.getCredential = async () => {
    throw new Error('UNAVAILABLE');
  };
  try {
    const opts = await post('/login/options');
    const verify = await post('/login/verify', { response: device.authenticate(opts.body.options) });
    assert.equal(verify.status, 503);
  } finally {
    memoryBackend.store.getCredential = original;
  }
});

test('adding a device requires a valid sign-in', async () => {
  const res = await post('/register/options', {}, ORIGIN, { Authorization: 'Bearer not-a-real-token-at-all-xxxxxxxx' });
  assert.equal(res.status, 401);
});

test('without server credentials the API answers 503, not a crash', async () => {
  backendUp = false;
  try {
    assert.equal((await post('/register/options')).status, 503);
    assert.equal((await post('/login/verify', { response: { id: 'x' } })).status, 503);
  } finally {
    backendUp = true;
  }
});

test('passkey-only accounts count as verified; other custom-token accounts do not', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k', alg: 'RS256' };
  setFirebaseKeyResolverForTesting(createLocalJWKSet({ keys: [jwk] }));
  const now = Math.floor(Date.now() / 1000);
  const mint = (sub: string, provider: string) =>
    new SignJWT({ auth_time: now - 5, firebase: { sign_in_provider: provider } })
      .setProtectedHeader({ alg: 'RS256', kid: 'k' })
      .setIssuer(`https://securetoken.google.com/${firebaseConfig.projectId}`)
      .setAudience(firebaseConfig.projectId)
      .setSubject(sub)
      .setIssuedAt(now - 5)
      .setExpirationTime(now + 600)
      .sign(privateKey);

  assert.equal(isVerifiedAccount(await verifyFirebaseIdToken(await mint(accountUid, 'custom'))), true);
  assert.equal(isVerifiedAccount(await verifyFirebaseIdToken(await mint(accountUid, 'password'))), false);
  assert.equal(isVerifiedAccount(await verifyFirebaseIdToken(await mint('someone-else', 'custom'))), false);
});

test('status reports whether passkey sign-in can complete, and sign-in fails before the prompt when not', async () => {
  const ok = await fetch(`${baseUrl}/api/passkey/status`);
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as { ready: boolean }).ready, true);

  backendUp = false;
  try {
    const down = await fetch(`${baseUrl}/api/passkey/status`);
    assert.equal(((await down.json()) as { ready: boolean }).ready, false);
    // No browser prompt for a sign-in that cannot be verified.
    assert.equal((await post('/login/options')).status, 503);
  } finally {
    backendUp = true;
  }
});

test('a verified passkey whose token cannot be minted gets a clear 503, not a crash', async () => {
  const original = memoryBackend.issuer.mintCustomToken;
  memoryBackend.issuer.mintCustomToken = async () => {
    throw new Error('iam.serviceAccounts.signBlob denied');
  };
  try {
    const opts = await post('/login/options');
    const verify = await post('/login/verify', { response: device.authenticate(opts.body.options) });
    assert.equal(verify.status, 503);
    assert.equal(verify.body.code, 'token_unavailable');
    assert.match(String(verify.body.error), /can’t finish passkey sign-in/);
  } finally {
    memoryBackend.issuer.mintCustomToken = original;
  }
});
