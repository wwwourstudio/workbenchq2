import { auth } from './firebase';
import { getWorkbenchSessionId } from './sessionId';

/**
 * JSON request headers for WorkBenchQ API calls, including the signed-in user's Firebase ID
 * token when available. The server verifies this token for paid and state-changing endpoints.
 */
export async function buildApiHeaders(): Promise<Record<string, string>> {
  await waitForAuthState();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-wb-session-id': getWorkbenchSessionId(),
  };
  const user = auth.currentUser;
  if (user) {
    try {
      headers['Authorization'] = `Bearer ${await user.getIdToken()}`;
    } catch {
      // Token refresh failed (offline); the server will answer 401 for protected endpoints.
    }
  }
  return headers;
}

let authStateReadyPromise: Promise<void> | null = null;

/** Resolves once Firebase has restored (or ruled out) a saved session, so a page load doesn't send signed-out requests for a signed-in user. */
function waitForAuthState(): Promise<void> {
  if (!authStateReadyPromise) {
    authStateReadyPromise = auth.authStateReady().catch(() => undefined);
  }
  return authStateReadyPromise;
}

/** True when a user is signed in; use it to skip calls to endpoints that need an account. */
export async function isSignedIn(): Promise<boolean> {
  await waitForAuthState();
  return auth.currentUser !== null;
}
