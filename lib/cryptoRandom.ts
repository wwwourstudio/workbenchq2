const ALPHANUMERIC_UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

let fallbackCounter = 0;

function fillRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
  }
  const seed = Date.now() ^ (++fallbackCounter * 2654435761);
  for (let i = 0; i < length; i += 1) {
    bytes[i] = ((seed >>> ((i % 4) * 8)) ^ ((i + 1) * 73)) & 0xff;
  }
  return bytes;
}

function randomFromAlphabet(alphabet: string, length: number): string {
  const chars: string[] = [];
  const maxValid = 256 - (256 % alphabet.length);

  while (chars.length < length) {
    const chunk = fillRandomBytes(Math.max(16, (length - chars.length) * 2));
    for (let i = 0; i < chunk.length && chars.length < length; i += 1) {
      const value = chunk[i];
      if (value < maxValid) {
        chars.push(alphabet[value % alphabet.length]);
      }
    }
  }

  return chars.join('');
}

export function createSecureId(prefix: string): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'id';
  const timestamp = Date.now().toString(36);
  const entropy = randomFromAlphabet(ID_ALPHABET, 16);
  return `${safePrefix}_${timestamp}_${entropy}`;
}

export function createSecureJoinCode(length = 8): string {
  const clampedLength = Math.max(8, Math.min(24, Math.floor(length)));
  return randomFromAlphabet(ALPHANUMERIC_UPPER, clampedLength);
}
