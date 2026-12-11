export function createSecureToken(bytesLen = 8): string {
  const bytes = new Uint8Array(bytesLen);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  const timeSeed = Date.now().toString(16);
  return timeSeed.padStart(bytesLen * 2, '0').slice(0, bytesLen * 2);
}

export function createSecureId(prefix: string): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    const shortUuid = globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    return `${prefix}_${Date.now().toString(36)}_${shortUuid}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${createSecureToken(6)}`;
}

const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function createSecureJoinCode(length = 8): string {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  }
  let code = '';
  for (let i = 0; i < length; i++) {
    code += JOIN_CODE_ALPHABET[bytes[i] % JOIN_CODE_ALPHABET.length];
  }
  return `WB-${code}`;
}
