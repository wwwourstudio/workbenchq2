/**
 * Durable document store for payments: orders, the money ledger, subscriptions, QPU holdings,
 * the resale book, wallets and payouts.
 *
 * Firestore (firebase-admin, Application Default Credentials) in production; memory for local
 * runs and tests. Every collection is server-only: firestore.rules' catch-all denies clients.
 *
 * Money changes run inside `tx`, so two Cloud Run instances can't both spend the same shots or
 * credit the same sale. Ledger entries use deterministic ids and `create`, which fails when the
 * id exists: that is what makes every fulfilment idempotent.
 */
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

export const COL = {
  orders: 'payOrders',
  ledger: 'payLedger',
  subscriptions: 'paySubscriptions',
  holdings: 'payHoldings',
  listings: 'payListings',
  wallets: 'payWallets',
  payouts: 'payPayouts',
  payoutAccounts: 'payPayoutAccounts',
  events: 'payWebhookEvents',
  users: 'users',
} as const;
export type Collection = (typeof COL)[keyof typeof COL];

export type Where = [field: string, value: string | number | boolean | null];

export class AlreadyExists extends Error {}

export interface Tx {
  get<T>(col: Collection, id: string): Promise<T | null>;
  /** Reads matching docs inside the transaction (all reads must come before writes). */
  query<T>(col: Collection, where: Where[], limit?: number): Promise<T[]>;
  set(col: Collection, id: string, doc: object): void;
  /** Merges fields; numeric `{ $inc: n }` values increment. */
  merge(col: Collection, id: string, fields: Record<string, unknown>): void;
  /** Fails the whole transaction with AlreadyExists if the doc exists. */
  create(col: Collection, id: string, doc: object): void;
  delete(col: Collection, id: string): void;
}

export interface PayStore {
  readonly kind: 'firestore' | 'memory';
  get<T>(col: Collection, id: string): Promise<T | null>;
  query<T>(col: Collection, where: Where[], limit?: number): Promise<T[]>;
  tx<R>(fn: (t: Tx) => Promise<R>): Promise<R>;
}

const clean = <T>(doc: T): T => JSON.parse(JSON.stringify(doc)) as T;
const matches = (doc: Record<string, unknown>, where: Where[]) => where.every(([f, v]) => (doc[f] ?? null) === v);

export function createMemoryPayStore(): PayStore {
  const data = new Map<string, Map<string, Record<string, unknown>>>();
  const col = (c: string) => {
    let m = data.get(c);
    if (!m) data.set(c, (m = new Map()));
    return m;
  };
  let chain: Promise<unknown> = Promise.resolve();

  const query = <T>(c: Collection, where: Where[], limit = 1000) =>
    [...col(c).values()].filter((d) => matches(d, where)).slice(0, limit).map((d) => clean(d) as T);

  return {
    kind: 'memory',
    async get<T>(c: Collection, id: string) {
      const d = col(c).get(id);
      return d ? (clean(d) as T) : null;
    },
    async query<T>(c: Collection, where: Where[], limit?: number) {
      return query<T>(c, where, limit);
    },
    tx<R>(fn: (t: Tx) => Promise<R>): Promise<R> {
      // Serialize transactions and apply writes only if fn resolves (all-or-nothing).
      const run = chain.then(async () => {
        const writes: (() => void)[] = [];
        const created = new Set<string>();
        const t: Tx = {
          async get<T>(c: Collection, id: string) {
            const d = col(c).get(id);
            return d ? (clean(d) as T) : null;
          },
          async query<T>(c: Collection, where: Where[], limit?: number) {
            return query<T>(c, where, limit);
          },
          set: (c, id, doc) => void writes.push(() => col(c).set(id, clean({ ...doc }) as Record<string, unknown>)),
          merge: (c, id, fields) =>
            void writes.push(() => {
              const cur = { ...(col(c).get(id) ?? {}) };
              for (const [k, v] of Object.entries(fields)) {
                if (v && typeof v === 'object' && '$inc' in (v as object)) cur[k] = Number(cur[k] ?? 0) + Number((v as { $inc: number }).$inc);
                else if (v !== undefined) cur[k] = clean(v);
              }
              col(c).set(id, cur);
            }),
          create: (c, id, doc) => {
            if (col(c).has(id) || created.has(`${c}/${id}`)) throw new AlreadyExists(`${c}/${id}`);
            created.add(`${c}/${id}`);
            writes.push(() => col(c).set(id, clean({ ...doc }) as Record<string, unknown>));
          },
          delete: (c, id) => void writes.push(() => col(c).delete(id)),
        };
        const result = await fn(t);
        for (const w of writes) w();
        return result;
      });
      chain = run.catch(() => {});
      return run;
    },
  };
}

async function connectFirestore(): Promise<PayStore> {
  const { initializeApp, getApps, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
  const projectId = (process.env.FIREBASE_PROJECT_ID?.trim() || firebaseConfig.projectId).trim();
  const app = getApps().find((a) => a.name === 'payments') ?? initializeApp({ credential: applicationDefault(), projectId }, 'payments');
  await app.options.credential!.getAccessToken();
  const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  // Fail fast if the service account can't use Firestore (needs Cloud Datastore User).
  await db.collection(COL.events).limit(1).get();

  const toQuery = (c: Collection, where: Where[], limit: number) => {
    let q: FirebaseFirestore.Query = db.collection(c);
    for (const [f, v] of where) q = q.where(f, '==', v);
    return q.limit(limit);
  };
  const mergeFields = (fields: Record<string, unknown>) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (v === undefined) continue;
      out[k] = v && typeof v === 'object' && '$inc' in (v as object) ? FieldValue.increment(Number((v as { $inc: number }).$inc)) : clean(v);
    }
    return out;
  };

  return {
    kind: 'firestore',
    async get<T>(c: Collection, id: string) {
      const s = await db.collection(c).doc(id).get();
      return s.exists ? (s.data() as T) : null;
    },
    async query<T>(c: Collection, where: Where[], limit = 1000) {
      return (await toQuery(c, where, limit).get()).docs.map((d) => d.data() as T);
    },
    async tx<R>(fn: (t: Tx) => Promise<R>): Promise<R> {
      try {
        return await db.runTransaction(async (ft) => {
          const t: Tx = {
            async get<T>(c: Collection, id: string) {
              const s = await ft.get(db.collection(c).doc(id));
              return s.exists ? (s.data() as T) : null;
            },
            async query<T>(c: Collection, where: Where[], limit = 1000) {
              return (await ft.get(toQuery(c, where, limit))).docs.map((d) => d.data() as T);
            },
            set: (c, id, doc) => void ft.set(db.collection(c).doc(id), clean(doc)),
            merge: (c, id, fields) => void ft.set(db.collection(c).doc(id), mergeFields(fields), { merge: true }),
            create: (c, id, doc) => void ft.create(db.collection(c).doc(id), clean(doc)),
            delete: (c, id) => void ft.delete(db.collection(c).doc(id)),
          };
          return fn(t);
        });
      } catch (e) {
        // Firestore reports a create() on an existing doc as ALREADY_EXISTS (gRPC code 6).
        if ((e as { code?: number | string })?.code === 6 || (e as { code?: string })?.code === 'already-exists') throw new AlreadyExists(String(e));
        throw e;
      }
    },
  };
}

/**
 * Firestore when credentials work; otherwise memory, with a loud warning. In production with
 * PayPal on, memory is refused: real money must never sit in a store that resets on redeploy.
 */
export function createDurablePayStore(opts: { requireDurable: boolean; log?: Pick<Console, 'info' | 'warn' | 'error'> }): PayStore {
  const log = opts.log ?? console;
  const ready: Promise<PayStore> = connectFirestore().then(
    (s) => {
      log.info('Payments: using Firestore.');
      return s;
    },
    (e) => {
      const why = e instanceof Error ? e.message : String(e);
      if (opts.requireDurable) {
        log.error(`Payments: Firestore unavailable (${why}). Card payments are disabled until it is reachable.`);
        throw new Error('Payments storage is unavailable.');
      }
      log.warn(`Payments: Firestore unavailable (${why}); using memory, which resets on restart.`);
      return createMemoryPayStore();
    },
  );
  ready.catch(() => {});
  return {
    kind: 'firestore',
    get: async (c, id) => (await ready).get(c, id),
    query: async (c, w, l) => (await ready).query(c, w, l),
    tx: async (fn) => (await ready).tx(fn),
  };
}
