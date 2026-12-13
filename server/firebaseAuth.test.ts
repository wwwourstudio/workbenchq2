import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import express from 'express';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import {
  getFirebaseUser,
  requireFirebaseUser,
  setFirebaseKeyResolverForTesting,
} from './firebaseAuth.ts';

const PROJECT = firebaseConfig.projectId;
const now = Math.floor(Date.now() / 1000);
let goodKey: CryptoKey;
let evilKey: CryptoKey;
let baseUrl = '';
let server: ReturnType<express.Express['listen']>;

interface TokenOpts {
  iss?: string;
  aud?: string;
  exp?: number;
  claims?: Record<string, unknown>;
  key?: CryptoKey;
}

function mint(o: TokenOpts = {}): Promise<string> {
  return new SignJWT({ email: 'user@example.com', email_verified: true, auth_time: now - 10, ...o.claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(o.iss ?? `https://securetoken.google.com/${PROJECT}`)
    .setAudience(o.aud ?? PROJECT)
    .setSubject('user123')
    .setIssuedAt(now - 10)
    .setExpirationTime(o.exp ?? now + 3600)
    .sign(o.key ?? goodKey);
}

async function status(path: string, token?: string): Promise<number> {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return res.status;
}

before(async () => {
  const good = await generateKeyPair('RS256');
  goodKey = good.privateKey;
  evilKey = (await generateKeyPair('RS256')).privateKey;
  const jwk = { ...(await exportJWK(good.publicKey)), kid: 'test-key', alg: 'RS256' };
  setFirebaseKeyResolverForTesting(createLocalJWKSet({ keys: [jwk] }));

  const app = express();
  app.get('/any', requireFirebaseUser(), (_req, res) => {
    res.json({ uid: getFirebaseUser(res)?.uid });
  });
  app.get('/verified', requireFirebaseUser({ requireVerifiedEmail: true }), (_req, res) => {
    res.json({ ok: true });
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

test('rejects requests without a token', async () => {
  assert.equal(await status('/any'), 401);
});

test('accepts a valid Firebase ID token', async () => {
  assert.equal(await status('/any', await mint()), 200);
});

test('rejects tokens for another Firebase project', async () => {
  assert.equal(await status('/any', await mint({ aud: 'another-project' })), 401);
});

test('rejects tokens from another issuer', async () => {
  assert.equal(await status('/any', await mint({ iss: 'https://evil.example' })), 401);
});

test('rejects expired tokens', async () => {
  assert.equal(await status('/any', await mint({ exp: now - 120 })), 401);
});

test('rejects tokens signed with an unknown key', async () => {
  assert.equal(await status('/any', await mint({ key: evilKey })), 401);
});

test('rejects malformed tokens', async () => {
  assert.equal(await status('/any', 'abc.def.ghijklmnopqrstuvwxyz'), 401);
});

test('requires a verified email where configured', async () => {
  assert.equal(await status('/verified', await mint({ claims: { email_verified: false } })), 403);
  assert.equal(await status('/verified', await mint()), 200);
});
