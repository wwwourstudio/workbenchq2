import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { setFirebaseKeyResolverForTesting } from './firebaseAuth.ts';
import { clearResearchSessionsForTesting } from './jepaResearchEngine.ts';
import { createResearchRouter } from './researchRouter.ts';

const PROJECT = firebaseConfig.projectId;
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const noopLimiter: express.RequestHandler = (_req, _res, next) => next();
let privateKey: CryptoKey;
let server: ReturnType<express.Express['listen']>;
let baseUrl = '';

async function token(uid: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ email: `${uid}@example.com`, email_verified: true, auth_time: now - 10 })
    .setProtectedHeader({ alg: 'RS256', kid: 'rc-test' })
    .setIssuer(`https://securetoken.google.com/${PROJECT}`)
    .setAudience(PROJECT)
    .setSubject(uid)
    .setIssuedAt(now - 10)
    .setExpirationTime(now + 3600)
    .sign(privateKey);
}

const post = async (url: string, uid: string, body: unknown) => {
  const res = await fetch(`${baseUrl}${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await token(uid)}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json()) as Record<string, unknown> };
};

before(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  setFirebaseKeyResolverForTesting(
    createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'rc-test', alg: 'RS256' }] }),
  );
  const app = express();
  app.use(express.json());
  app.use('/api', createResearchRouter(rootDir, noopLimiter, async () => []));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server?.close());

test('follow-ups work on another instance and chain, with the signed context token', async () => {
  const start = await post('/api/research', 'researcher1', { prompt: 'Q15 drift bounds for surface code decoders', agent: 'q15_verifier' });
  assert.equal(start.status, 200);
  assert.equal(typeof start.data.contextToken, 'string');
  assert.equal(start.data.status, 'completed');

  clearResearchSessionsForTesting(); // a different instance, or a restart

  const lost = await post('/api/research/followup', 'researcher1', { question: 'and at eps 64?', previousInteractionId: start.data.interactionId });
  assert.equal(lost.status, 404, 'without the token the session is gone');

  const first = await post('/api/research/followup', 'researcher1', {
    question: 'and at eps 64?',
    previousInteractionId: start.data.interactionId,
    contextToken: start.data.contextToken,
  });
  assert.equal(first.status, 200);

  const second = await post('/api/research/followup', 'researcher1', {
    question: 'what about clamp 0.5?',
    previousInteractionId: first.data.interactionId,
  });
  assert.equal(second.status, 200, 'a follow-up chains from the previous follow-up id');
});

test('a context token is refused for another account', async () => {
  const start = await post('/api/research', 'ownerA', { prompt: 'Lattice stitching fidelity', agent: 'q15_verifier' });
  clearResearchSessionsForTesting();
  const stolen = await post('/api/research/followup', 'ownerB', {
    question: 'show me',
    previousInteractionId: start.data.interactionId,
    contextToken: start.data.contextToken,
  });
  assert.equal(stolen.status, 404);
});
