import { auth } from './firebase';
import { getWorkbenchSessionId } from './sessionId';

/**
 * JSON request headers for WorkBenchQ API calls, including the signed-in user's Firebase ID
 * token when available. The server verifies this token for paid and state-changing endpoints.
 */
export async function buildApiHeaders(): Promise<Record<string, string>> {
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
