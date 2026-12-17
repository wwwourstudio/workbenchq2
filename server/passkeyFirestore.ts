import type { AuthenticatorTransportFuture } from '@simplewebauthn/server';
import type { PasskeyBackend, StoredPasskey } from './passkeyRouter.ts';
import { getAdminApp, getAdminFirestore } from './firebaseAdmin.ts';

/**
 * Firestore + Firebase Auth backend for passkeys, using firebase-admin with Application Default
 * Credentials (on Cloud Run: the service's own service account).
 *
 * Collections (server-only; Firestore rules deny all client access to them):
 *   passkeyCredentials/{credentialId}
 *   passkeyNonces/{nonce}   single-use challenge markers, with expiresAt for a TTL policy
 */

let backendPromise: Promise<PasskeyBackend> | null = null;

let lastFailureAtMs = 0;
const RETRY_AFTER_FAILURE_MS = 60_000;

export function getFirestorePasskeyBackend(): Promise<PasskeyBackend> {
  if (!backendPromise) {
    backendPromise = createBackend().catch((error) => {
      lastFailureAtMs = Date.now();
      // Retry once credentials are fixed, but not on every request: each attempt probes the
      // credentials chain, which is slow when none is configured.
      setTimeout(() => {
        backendPromise = null;
      }, RETRY_AFTER_FAILURE_MS).unref();
      throw error;
    });
  }
  return backendPromise;
}

/** For tests and diagnostics: when the last connection attempt failed (0 if never). */
export function getPasskeyBackendLastFailureAtMs(): number {
  return lastFailureAtMs;
}

async function createBackend(): Promise<PasskeyBackend> {
  const { getAuth } = await import('firebase-admin/auth');
  const app = await getAdminApp();

  const auth = getAuth(app);
  const db = await getAdminFirestore();
  const creds = db.collection('passkeyCredentials');
  const nonces = db.collection('passkeyNonces');

  // Fail fast (→ 503) if credentials are missing, instead of failing mid-ceremony.
  await app.options.credential!.getAccessToken();
  // …and if the service account can't read and write the passkey collections. Otherwise the
  // browser would make a passkey that the server then fails to save: a passkey that can never sign in.
  await creds.limit(1).get();
  await nonces.doc(`probe_${Date.now()}_${Math.random().toString(36).slice(2)}`).create({
    expiresAt: new Date(Date.now() + 60_000),
  });

  return {
    store: {
      async getCredential(id) {
        const snap = await creds.doc(id).get();
        return snap.exists ? (snap.data() as StoredPasskey) : null;
      },
      async listCredentialIdsForUser(uid) {
        const q = await creds.where('uid', '==', uid).select('transports').get();
        return q.docs.map((d) => ({
          id: d.id,
          transports: (d.get('transports') ?? []) as AuthenticatorTransportFuture[],
        }));
      },
      async saveCredential(credential) {
        await creds.doc(credential.id).create(credential);
      },
      async recordUse(id, counter, presenceCommitment) {
        await creds.doc(id).update({
          counter,
          lastUsedAt: Date.now(),
          ...(presenceCommitment ? { presenceCommitment } : {}),
        });
      },
      async consumeNonce(nonce, expiresAtMs) {
        try {
          await nonces.doc(nonce).create({ expiresAt: new Date(expiresAtMs + 60_000) });
          return true;
        } catch {
          return false;
        }
      },
    },
    issuer: {
      async ensureUser(uid, displayName) {
        try {
          await auth.getUser(uid);
        } catch {
          await auth.createUser({ uid, ...(displayName ? { displayName } : {}) });
        }
      },
      mintCustomToken(uid) {
        return auth.createCustomToken(uid);
      },
    },
  };
}

/**
 * Local development only: keeps passkeys in memory and returns unsigned placeholder tokens (which
 * Firebase will reject), so the ceremony and UI can be exercised without Google credentials.
 * Enabled by PASSKEY_DEV_MEMORY=1; refused in production.
 */
export function getDevMemoryPasskeyBackend(): Promise<PasskeyBackend> {
  const creds = new Map<string, StoredPasskey>();
  const nonces = new Set<string>();
  return Promise.resolve({
    store: {
      getCredential: async (id) => creds.get(id) ?? null,
      listCredentialIdsForUser: async (uid) =>
        [...creds.values()].filter((c) => c.uid === uid).map((c) => ({ id: c.id, transports: c.transports })),
      saveCredential: async (c) => void creds.set(c.id, c),
      recordUse: async (id, counter, presenceCommitment) => {
        const c = creds.get(id);
        if (c) Object.assign(c, { counter, lastUsedAt: Date.now() }, presenceCommitment ? { presenceCommitment } : {});
      },
      consumeNonce: async (nonce) => (nonces.has(nonce) ? false : (nonces.add(nonce), true)),
    },
    issuer: {
      ensureUser: async () => {},
      mintCustomToken: async (uid) => `dev-only-unsigned-token.${uid}`,
    },
  });
}
