/**
 * Firestore backend for the Kernels of Truth registry, so kernels, proofs and pledges survive a
 * Cloud Run redeploy and are shared across instances.
 *
 * What is stored is only what the registry already holds: public kernel fields, SNARK proof
 * summaries and commitments, pledges, and server-only fields (sha256 of the claim secret, solver
 * and poster uids, hashed hunter ids, a receipt digest). No raw work, true states or salts.
 *
 * Collection `kernelsOfTruth/{kernelId}` is server-only: the Firestore rules' catch-all denies
 * every client read and write. Uses firebase-admin with Application Default Credentials, like the
 * passkey backend.
 */
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import type { KernelStore, StoredKernel } from './kernelsRouter.ts';
import { createMemoryKernelStore } from './kernelsRouter.ts';

const COLLECTION = 'kernelsOfTruth';

async function connect(seeds: StoredKernel[]): Promise<KernelStore> {
  const { initializeApp, getApps, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const projectId = (process.env.FIREBASE_PROJECT_ID?.trim() || firebaseConfig.projectId).trim();
  const app = getApps().find((a) => a.name === 'kernels') ?? initializeApp({ credential: applicationDefault(), projectId }, 'kernels');
  await app.options.credential!.getAccessToken(); // fail fast without credentials
  const col = getFirestore(app, firebaseConfig.firestoreDatabaseId).collection(COLLECTION);

  // Seed open kernels once; never overwrite one that exists (it may be solved already).
  for (const k of seeds) {
    await col
      .doc(k.id)
      .create(JSON.parse(JSON.stringify(k)))
      .catch(() => {});
  }

  return {
    async list() {
      const snap = await col.limit(2000).get();
      return snap.docs.map((d) => d.data() as StoredKernel);
    },
    async get(id) {
      const snap = await col.doc(id).get();
      return snap.exists ? (snap.data() as StoredKernel) : null;
    },
    async put(k) {
      // JSON round-trip drops undefined fields, which Firestore rejects.
      await col.doc(k.id).set(JSON.parse(JSON.stringify(k)));
    },
  };
}

/**
 * A store that uses Firestore when credentials work and otherwise falls back to memory (and the
 * optional JSON file), logging why. Calls wait for the first connection attempt.
 */
export function createDurableKernelStore(seeds: StoredKernel[], fallbackFile?: string, log = console): KernelStore {
  const ready: Promise<KernelStore> = connect(seeds).then(
    (s) => {
      log.info?.('Kernels of Truth: using Firestore (kernelsOfTruth).');
      return s;
    },
    (e) => {
      log.warn?.(`Kernels of Truth: Firestore unavailable (${e instanceof Error ? e.message : e}); using memory, which resets on redeploy.`);
      return createMemoryKernelStore(seeds, fallbackFile);
    },
  );
  return {
    list: async () => (await ready).list(),
    get: async (id) => (await ready).get(id),
    put: async (k) => (await ready).put(k),
  };
}
