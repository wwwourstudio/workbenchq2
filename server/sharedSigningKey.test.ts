import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { hasConfiguredSigningSecret, hmacSign, initSharedSigningKey, signingKeySource } from './security.ts';

test('without WORKBENCH_SIGNING_SECRET, a shared stored key signs, so every instance agrees', async () => {
  const saved = process.env.WORKBENCH_SIGNING_SECRET;
  delete process.env.WORKBENCH_SIGNING_SECRET;
  try {
    const stored = crypto.randomBytes(32);
    assert.equal(await initSharedSigningKey(async () => stored), 'shared');
    assert.equal(signingKeySource(), 'shared');
    assert.equal(hasConfiguredSigningSecret(), true);
    // What any other instance that loaded the same stored key computes:
    const otherInstance = crypto
      .createHmac('sha256', crypto.createHash('sha256').update(stored).digest())
      .update('wbpk1.reg.challenge', 'utf8')
      .digest('base64url');
    assert.equal(hmacSign('wbpk1.reg.challenge'), otherInstance);
  } finally {
    if (saved !== undefined) process.env.WORKBENCH_SIGNING_SECRET = saved;
  }
});

test('the env secret wins over a stored key, and a failing loader never throws', async () => {
  const saved = process.env.WORKBENCH_SIGNING_SECRET;
  process.env.WORKBENCH_SIGNING_SECRET = 'e'.repeat(40);
  try {
    assert.equal(await initSharedSigningKey(async () => crypto.randomBytes(32)), 'env');
  } finally {
    if (saved === undefined) delete process.env.WORKBENCH_SIGNING_SECRET;
    else process.env.WORKBENCH_SIGNING_SECRET = saved;
  }
  const source = await initSharedSigningKey(async () => {
    throw new Error('no credentials');
  }, 200);
  assert.ok(source === 'shared' || source === 'ephemeral');
});
