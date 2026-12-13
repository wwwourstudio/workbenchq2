import type { User } from 'firebase/auth';

const PASSKEY_UID_PATTERN = /^pk_[A-Za-z0-9_-]{20}$/;

/** Passkey-only account (created by passkey sign-up; signed in with a server-minted custom token). */
export function isPasskeyAccount(user: User | null | undefined): boolean {
  return Boolean(user && PASSKEY_UID_PATTERN.test(user.uid) && user.providerData.length === 0);
}

/**
 * Mirrors `isVerified()` in firestore.rules and `isVerifiedAccount()` on the server:
 * a verified email, or a passkey-only account.
 */
export function isVerifiedAccount(user: User | null | undefined): boolean {
  return Boolean(user && (user.emailVerified || isPasskeyAccount(user)));
}
