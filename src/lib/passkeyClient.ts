import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  WebAuthnError,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { signInWithCustomToken } from 'firebase/auth';
import { auth } from './firebase';
import { buildApiHeaders } from './authHeaders';

/**
 * Passkey sign-in for WorkBenchQ.
 *
 * Flow: fetch options (with a server-signed challenge) → the browser asks for Face ID / Touch ID /
 * Windows Hello / phone QR → the server verifies the signature and returns a Firebase custom
 * token → we sign in to Firebase with it.
 *
 * Options are fetched *before* the user taps, so the WebAuthn call runs inside the tap's user
 * gesture (Safari requires that).
 */

export interface PasskeySupport {
  webauthn: boolean;
  /** Built-in Face ID / Touch ID / Windows Hello. Without it, the browser offers a phone QR code. */
  platformAuthenticator: boolean;
  /** Inside another site's frame (e.g. an editor preview): browsers block passkeys there. */
  embedded: boolean;
  /** The server can verify passkeys (its credentials are configured). */
  serverReady: boolean;
}

function isCrossOriginFrame(): boolean {
  try {
    return window.self !== window.top && window.top?.location.origin !== window.location.origin;
  } catch {
    return true; // reading a cross-origin parent throws
  }
}

async function fetchServerReady(): Promise<boolean> {
  try {
    const res = await fetch('/api/passkey/status', { cache: 'no-store' });
    if (!res.ok) return false;
    return Boolean(((await res.json()) as { ready?: boolean }).ready);
  } catch {
    return false;
  }
}

export async function detectPasskeySupport(): Promise<PasskeySupport> {
  const webauthn = browserSupportsWebAuthn();
  const [platformAuthenticator, serverReady] = await Promise.all([
    webauthn ? platformAuthenticatorIsAvailable().catch(() => false) : Promise.resolve(false),
    webauthn ? fetchServerReady() : Promise.resolve(false),
  ]);
  return { webauthn, platformAuthenticator, embedded: isCrossOriginFrame(), serverReady };
}

/** A refusal from our passkey server, with its machine-readable code when it sent one. */
export class PasskeyServerError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
    readonly data: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'PasskeyServerError';
  }
}

async function postJson<T>(path: string, body: unknown, withAuth = false): Promise<T> {
  const headers = withAuth ? await buildApiHeaders() : { 'Content-Type': 'application/json' };
  const res = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body ?? {}) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) {
    throw new PasskeyServerError(
      data.error || `Request failed (${res.status}).`,
      typeof data.code === 'string' ? data.code : null,
      data as Record<string, unknown>,
    );
  }
  return data;
}

/**
 * WebAuthn Signal API (Chrome 132+, Safari 26+): tells the browser's password manager which
 * WorkBenchQ passkeys the server no longer accepts, so it stops offering them. Best effort: older
 * browsers simply don't have it.
 */
type SignalApi = {
  signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void>;
  signalAllAcceptedCredentials?: (o: { rpId: string; userId: string; allAcceptedCredentialIds: string[] }) => Promise<void>;
};

function signalApi(): SignalApi | null {
  return typeof window !== 'undefined' && 'PublicKeyCredential' in window
    ? (window.PublicKeyCredential as unknown as SignalApi)
    : null;
}

/** True when this browser can remove a dead passkey on its own. */
export function canForgetDeadPasskeys(): boolean {
  return typeof signalApi()?.signalUnknownCredential === 'function';
}

async function forgetDeadPasskey(rpId: string, credentialId: string): Promise<void> {
  forgetPasskeyOnDevice();
  try {
    await signalApi()?.signalUnknownCredential?.({ rpId, credentialId });
  } catch {
    /* best effort */
  }
}

export interface PreparedSignIn {
  kind: 'signin';
  options: PublicKeyCredentialRequestOptionsJSON;
}

export interface PreparedRegistration {
  kind: 'register';
  options: PublicKeyCredentialCreationOptionsJSON;
  displayName: string | null;
  attach: boolean;
}

const DEVICE_KEY = 'wb.passkey.onDevice';

/**
 * Whether this browser has made or used a WorkBenchQ passkey before. WebAuthn can't tell us if a
 * passkey exists without opening the browser's dialog, so we remember it ourselves. False only
 * means "not seen here": the passkey may still sync in from another device.
 */
export function hasPasskeyOnDevice(): boolean {
  try {
    return window.localStorage.getItem(DEVICE_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberPasskeyOnDevice(): void {
  try {
    window.localStorage.setItem(DEVICE_KEY, '1');
  } catch {
    /* private mode: nothing to remember */
  }
}

function forgetPasskeyOnDevice(): void {
  try {
    window.localStorage.removeItem(DEVICE_KEY);
  } catch {
    /* private mode */
  }
}

export async function prepareSignIn(): Promise<PreparedSignIn> {
  const { options } = await postJson<{ options: PublicKeyCredentialRequestOptionsJSON }>(
    '/api/passkey/login/options',
    {},
  );
  return { kind: 'signin', options };
}

/** New account (signed out) or, when signed in, adds this device's passkey to the account. */
export async function prepareRegistration(displayName: string | null): Promise<PreparedRegistration> {
  const attach = Boolean(auth.currentUser);
  const { options } = await postJson<{ options: PublicKeyCredentialCreationOptionsJSON }>(
    '/api/passkey/register/options',
    { displayName },
    attach,
  );
  return { kind: 'register', options, displayName, attach };
}

interface SignInResult {
  customToken: string;
  rpID?: string;
  userHandle?: string;
  acceptedCredentialIds?: string[];
}

export async function completeSignIn(prepared: PreparedSignIn, presenceCommitment: string | null): Promise<void> {
  const response = await startAuthentication({ optionsJSON: prepared.options });
  let result: SignInResult;
  try {
    result = await postJson<SignInResult>('/api/passkey/login/verify', { response, presenceCommitment });
  } catch (error) {
    if (error instanceof PasskeyServerError && error.code === 'unknown_credential') {
      const rpId = typeof error.data.rpID === 'string' ? error.data.rpID : window.location.hostname;
      await forgetDeadPasskey(rpId, response.id);
    }
    throw error;
  }
  rememberPasskeyOnDevice();
  await signInWithCustomToken(auth, result.customToken);
  // Clean up any other stale passkeys this account left in the password manager.
  if (result.rpID && result.userHandle && result.acceptedCredentialIds) {
    void signalApi()
      ?.signalAllAcceptedCredentials?.({
        rpId: result.rpID,
        userId: result.userHandle,
        allAcceptedCredentialIds: result.acceptedCredentialIds,
      })
      ?.catch(() => {});
  }
}

export async function completeRegistration(
  prepared: PreparedRegistration,
  presenceCommitment: string | null,
): Promise<void> {
  const response = await startRegistration({ optionsJSON: prepared.options });
  let result: { customToken?: string };
  try {
    result = await postJson<{ customToken?: string }>(
      '/api/passkey/register/verify',
      { response, presenceCommitment, displayName: prepared.displayName },
      prepared.attach,
    );
  } catch (error) {
    // The device kept a passkey the server didn't save: ask the browser to drop it, so it is never
    // offered at sign-in. Keep it when the server did save it (already registered, or saved but
    // the sign-in token couldn't be issued yet).
    // A network error tells us nothing about what the server stored, so only act on its answer.
    const refused =
      error instanceof PasskeyServerError && error.code !== 'already_registered' && error.code !== 'token_unavailable';
    if (refused) {
      await forgetDeadPasskey(prepared.options.rp.id ?? window.location.hostname, response.id);
    }
    throw error;
  }
  rememberPasskeyOnDevice();
  if (result.customToken) await signInWithCustomToken(auth, result.customToken);
}

export interface PasskeyErrorInfo {
  message: string;
  /** The likely fix is to create a passkey (no passkey for this site on this device). */
  suggestCreate: boolean;
}

/** Friendly wording for the errors people actually hit. */
export function describePasskeyError(error: unknown, kind: 'signin' | 'register'): PasskeyErrorInfo {
  const info = (message: string, suggestCreate = false): PasskeyErrorInfo => ({ message, suggestCreate });
  if (error instanceof PasskeyServerError && error.code === 'unknown_credential') {
    return info(
      canForgetDeadPasskeys()
        ? 'This device had an old WorkBenchQ passkey that our server never saved, so it can’t sign you in. We’ve asked your browser to remove it. Create a new passkey below, or use Google or email.'
        : 'This device has an old WorkBenchQ passkey that our server never saved, so it can’t sign you in. Create a new passkey below, or use Google or email. You can delete the old one in your device’s password settings.',
      true,
    );
  }
  if (error instanceof WebAuthnError) {
    switch (error.code) {
      case 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED':
        return info('This device already has a WorkBenchQ passkey. Use Sign in instead.');
      case 'ERROR_INVALID_DOMAIN':
      case 'ERROR_INVALID_RP_ID':
        return info('Passkeys don’t work on this site address. Use Google or email instead.');
      default:
        break;
    }
  }
  const name = (error as { name?: string } | null)?.name;
  const code = (error as { code?: string } | null)?.code;
  if (name === 'NotAllowedError' || code === 'ERROR_CEREMONY_ABORTED') {
    // Browsers report "you cancelled" and "this device has no passkey for this site" identically.
    return kind === 'signin'
      ? info('This device has no WorkBenchQ passkey yet (or the prompt was closed). Create one here, or use Google or email.', true)
      : info('Passkey setup was cancelled. Try again when you’re ready.');
  }
  if (name === 'SecurityError') return info('Passkeys don’t work on this site address. Use Google or email instead.');
  return info(error instanceof Error ? error.message : 'Something went wrong. Try again.');
}

/** SHA-256 hex of the server challenge plus the on-device presence transcript. No images. */
export async function commitPresence(challenge: string, transcript: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(`wb-presence-v1|${challenge}|${JSON.stringify(transcript)}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
