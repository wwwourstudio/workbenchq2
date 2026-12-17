import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  consumeOAuthState,
  createOAuthState,
  getSessionEntry,
  getSessionToken,
  sealSessionToken,
} from './oauthHelpers.ts';

test('OAuth state is signed, bound to the cookie nonce and single-use', () => {
  const { state, nonce } = createOAuthState();
  assert.ok(state.startsWith('gh1.'));
  assert.equal(consumeOAuthState(state, 'not-the-nonce'), false);
  assert.equal(consumeOAuthState(state, nonce), true);
  assert.equal(consumeOAuthState(state, nonce), false, 'replay on the same instance is refused');
});

test('OAuth state rejects tampering, missing parts and expiry', () => {
  const { state, nonce } = createOAuthState();
  const [prefix, exp, hash, sig] = state.split('.');
  assert.equal(consumeOAuthState(`${prefix}.${Number(exp) + 60_000}.${hash}.${sig}`, nonce), false);
  assert.equal(consumeOAuthState(`${prefix}.${exp}.${hash}`, nonce), false);
  assert.equal(consumeOAuthState(undefined, nonce), false);
  assert.equal(consumeOAuthState(state, undefined), false);
  assert.equal(consumeOAuthState(`${prefix}.${Date.now() - 1}.${hash}.${sig}`, nonce), false);
});

test('GitHub session is sealed into the cookie and opens on any instance', () => {
  const sealed = sealSessionToken('gho_example_token', { login: 'octo', name: 'Octo', avatarUrl: null });
  assert.ok(sealed.startsWith('gs1.'));
  assert.ok(!sealed.includes('gho_example_token'), 'the token is encrypted, not just encoded');
  assert.equal(getSessionToken(sealed), 'gho_example_token');
  assert.equal(getSessionEntry(sealed)?.user?.login, 'octo');
});

test('a tampered or foreign sealed session is rejected', () => {
  const sealed = sealSessionToken('gho_example_token', null);
  const flipped = sealed.slice(0, -3) + (sealed.endsWith('A') ? 'BBB' : 'AAA');
  assert.equal(getSessionEntry(flipped), null);
  assert.equal(getSessionEntry('gs1.not-base64-at-all'), null);
  assert.equal(getSessionEntry(undefined), null);
});
