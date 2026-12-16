import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { setFirebaseKeyResolverForTesting } from './firebaseAuth.ts';
import { createJepaEvolutionSubsystem } from './jepaEvolutionRouter.ts';
import { createQpuRouter } from './qpuProxy.ts';
import { createResearchRouter } from './researchRouter.ts';
import { createServerEntitlements } from './serverEntitlements.ts';
import { createZeptoProver, createZeptoRouter } from './zeptoProver.ts';

const PROJECT = firebaseConfig.projectId;
const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, '..');
const noopLimiter: express.RequestHandler = (_req, _res, next) => next();

let privateKey: CryptoKey;
let server: ReturnType<express.Express['listen']>;
let baseUrl = '';
let prover: ReturnType<typeof createZeptoProver>;

async function mintToken(uid: string, emailVerified = true): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    email: `${uid}@example.com`,
    email_verified: emailVerified,
    auth_time: now - 10,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'sec-test-key' })
    .setIssuer(`https://securetoken.google.com/${PROJECT}`)
    .setAudience(PROJECT)
    .setSubject(uid)
    .setIssuedAt(now - 10)
    .setExpirationTime(now + 3600)
    .sign(privateKey);
}

before(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'sec-test-key', alg: 'RS256' };
  setFirebaseKeyResolverForTesting(createLocalJWKSet({ keys: [jwk] }));

  const entitlements = createServerEntitlements({ paypalEnabled: false });
  prover = createZeptoProver(rootDir);
  const evolution = createJepaEvolutionSubsystem(noopLimiter, noopLimiter);

  const app = express();
  app.use(express.json());
  app.use('/api', createResearchRouter(rootDir, noopLimiter, undefined, entitlements));
  app.use('/api/qpu', createQpuRouter(0, noopLimiter, entitlements));
  app.use('/api/zepto', createZeptoRouter(prover, noopLimiter));
  app.use('/api/evolution', evolution.router);

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  prover?.close();
  server?.close();
});

test('protected compute, QPU, zepto, evolution, and research routes reject anonymous requests with 401', async () => {
  const checks = await Promise.all([
    fetch(`${baseUrl}/api/research`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'test', agent: 'q15_verifier' }),
    }),
    fetch(`${baseUrl}/api/qpu/jobs`),
    fetch(`${baseUrl}/api/qpu/submit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    }),
    fetch(`${baseUrl}/api/zepto/prove`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    }),
    fetch(`${baseUrl}/api/evolution/telemetry`),
    fetch(`${baseUrl}/api/evolution/cycle`, { method: 'POST' }),
  ]);
  for (const res of checks) {
    assert.equal(res.status, 401, `${res.url} expected 401, got ${res.status}`);
  }
});

test('research router rejects unverified email accounts (403) and blocks cross-user IDOR reads (404)', async () => {
  const unverified = await mintToken('unverified-uid', false);
  const resUnverified = await fetch(`${baseUrl}/api/research`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${unverified}`,
    },
    body: JSON.stringify({ prompt: 'Q15 verification', agent: 'q15_verifier' }),
  });
  assert.equal(resUnverified.status, 403);

  const alice = await mintToken('alice-uid', true);
  const bob = await mintToken('bob-uid', true);

  const created = await fetch(`${baseUrl}/api/research`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${alice}`,
    },
    body: JSON.stringify({ prompt: 'Q15 verification', agent: 'q15_verifier' }),
  });
  assert.equal(created.status, 200);
  const data = (await created.json()) as { interactionId?: string };
  assert.ok(data.interactionId);

  const bobRead = await fetch(`${baseUrl}/api/research/${encodeURIComponent(data.interactionId)}`, {
    headers: { authorization: `Bearer ${bob}` },
  });
  assert.equal(bobRead.status, 404);

  const aliceRead = await fetch(`${baseUrl}/api/research/${encodeURIComponent(data.interactionId)}`, {
    headers: { authorization: `Bearer ${alice}` },
  });
  assert.equal(aliceRead.status, 200);
});

test('serverEntitlements isolates per-UID balances and blocks overselling shots', async () => {
  const svc = createServerEntitlements({ paypalEnabled: false });
  await svc.applySandboxPlan('user-a', 'pro', 'monthly');
  const a = await svc.getEntitlement('user-a');
  const b = await svc.getEntitlement('user-b');
  assert.equal(a.tier, 'pro');
  assert.equal(b.tier, 'free');

  const oversell = await svc.recordTokenSell('user-a', {
    systemId: 'ibm_torino',
    shotsK: 500,
    tokensPer1kShots: 1000,
    tokensAmount: 500_000,
  });
  assert.equal(oversell.ok, false);

  await svc.recordTokenPurchase('user-a', {
    tokensAdded: 5000,
    customShotsK: 10,
    systemIds: ['ibm_torino'],
  });
  const validSell = await svc.recordTokenSell('user-a', {
    systemId: 'ibm_torino',
    shotsK: 5,
    tokensPer1kShots: 1000,
    tokensAmount: 5000,
  });
  assert.equal(validSell.ok, true);
});
