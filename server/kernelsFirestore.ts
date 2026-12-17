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
import type { KernelStore, StoredKernel } from './kernelsRouter.ts';
import { createMemoryKernelStore } from './kernelsRouter.ts';
import { getAdminApp, getAdminFirestore } from './firebaseAdmin.ts';

const COLLECTION = 'kernelsOfTruth';

async function connect(seeds: StoredKernel[]): Promise<KernelStore> {
  const app = await getAdminApp();
  await app.options.credential!.getAccessToken(); // fail fast without credentials
  const col = (await getAdminFirestore()).collection(COLLECTION);

  // Seed open kernels once; never overwrite one that exists (it may be solved already).
  for (const k of seeds) {
    await col
      .doc(k.id)
      .create(JSON.parse(JSON.stringify(k)))
      .catch(() => {});
  }

  // Every hub view and 60 s poll lists the whole collection (up to 2,000 document reads). Keep the
  // list for a few seconds per instance; this instance's own writes update it in place, and get()
  // (used before any state change) always reads Firestore.
  const LIST_TTL_MS = 10_000;
  let listCache: { atMs: number; byId: Map<string, StoredKernel> } | null = null;
  let listInFlight: Promise<StoredKernel[]> | null = null;

  return {
    async list(options) {
      if (!options?.fresh && listCache && Date.now() - listCache.atMs < LIST_TTL_MS) {
        return [...listCache.byId.values()];
      }
      if (!listInFlight || options?.fresh) {
        listInFlight = col
          .limit(2000)
          .get()
          .then((snap) => {
            const items = snap.docs.map((d) => d.data() as StoredKernel);
            listCache = { atMs: Date.now(), byId: new Map(items.map((k) => [k.id, k])) };
            return items;
          })
          .finally(() => {
            listInFlight = null;
          });
      }
      return listInFlight;
    },
    async get(id) {
      const snap = await col.doc(id).get();
      return snap.exists ? (snap.data() as StoredKernel) : null;
    },
    async put(k) {
      // JSON round-trip drops undefined fields, which Firestore rejects.
      const clean = JSON.parse(JSON.stringify(k)) as StoredKernel;
      await col.doc(k.id).set(clean);
      listCache?.byId.set(k.id, clean);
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
    list: async (options) => (await ready).list(options),
    get: async (id) => (await ready).get(id),
    put: async (k) => (await ready).put(k),
  };
}
