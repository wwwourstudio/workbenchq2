/**
 * One firebase-admin app for the whole server (passkeys, payments, Kernels of Truth), so the
 * credentials chain, token refresh and Firestore connection pool are set up once, not per feature.
 */
import type { App } from 'firebase-admin/app';
import type { Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

const APP_NAME = 'workbench-admin';
let appPromise: Promise<App> | null = null;

export function getAdminProjectId(): string {
  return (process.env.FIREBASE_PROJECT_ID?.trim() || firebaseConfig.projectId).trim();
}

export function getAdminApp(): Promise<App> {
  if (!appPromise) {
    appPromise = (async () => {
      const { initializeApp, getApps, applicationDefault } = await import('firebase-admin/app');
      return (
        getApps().find((a) => a.name === APP_NAME) ??
        initializeApp({ credential: applicationDefault(), projectId: getAdminProjectId() }, APP_NAME)
      );
    })().catch((error: unknown) => {
      appPromise = null;
      throw error;
    });
  }
  return appPromise;
}

export async function getAdminFirestore(): Promise<Firestore> {
  const [app, { getFirestore }] = await Promise.all([getAdminApp(), import('firebase-admin/firestore')]);
  return getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

/**
 * A random secret stored once in Firestore (serverConfig/<name>) and read by every instance.
 * The client rules deny that collection, so only the server's admin credentials can read it.
 * Two instances booting together both try to create it; the loser reads the winner's.
 */
export async function getOrCreateServerSecret(name: string): Promise<Buffer> {
  const app = await getAdminApp();
  await app.options.credential!.getAccessToken(); // fail fast without credentials
  const ref = (await getAdminFirestore()).collection('serverConfig').doc(name);
  const read = async (): Promise<Buffer | null> => {
    const snap = await ref.get();
    const value = snap.exists ? (snap.data() as { value?: unknown }).value : null;
    return typeof value === 'string' && value.length >= 43 ? Buffer.from(value, 'base64url') : null;
  };
  const existing = await read();
  if (existing) return existing;
  const { randomBytes } = await import('node:crypto');
  const fresh = randomBytes(32).toString('base64url');
  try {
    await ref.create({ value: fresh, createdAtMs: Date.now() });
    return Buffer.from(fresh, 'base64url');
  } catch {
    const winner = await read();
    if (winner) return winner;
    throw new Error('could not create or read the shared signing key');
  }
}
