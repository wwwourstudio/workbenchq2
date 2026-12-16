import crypto from 'crypto';

const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function getChainSignerSeed(): Buffer {
  const envHex = (process.env.WORKBENCH_CHAIN_ED25519_SEED_HEX ?? '').trim();
  if (/^[0-9a-f]{64}$/i.test(envHex)) {
    return Buffer.from(envHex, 'hex');
  }
  return crypto
    .createHash('sha256')
    .update('workbench-q3-public-ci-window-signer-v1', 'utf8')
    .digest();
}

export function getPublishedWindowSigner(): {
  pubkeyHex: string;
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
} {
  const seed = getChainSignerSeed();
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]),
    format: 'der',
    type: 'pkcs8',
  });
  const publicKey = crypto.createPublicKey(privateKey);
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const rawPub = spki.subarray(spki.length - 32);
  return {
    pubkeyHex: rawPub.toString('hex'),
    privateKey,
    publicKey,
  };
}

export function buildWindowSignatureMessage(
  sealedWindowHash: string,
  windowNonce: number,
  domainHash: string,
): Buffer {
  return Buffer.from(
    `wb_window_sig_v1|${sealedWindowHash}|${Math.trunc(windowNonce)}|${domainHash}`,
    'utf8',
  );
}

export function signSealedWindow(
  sealedWindowHash: string,
  windowNonce: number,
  domainHash: string,
): { signerPubkeyHex: string; windowSigHex: string } {
  const signer = getPublishedWindowSigner();
  const msg = buildWindowSignatureMessage(sealedWindowHash, windowNonce, domainHash);
  const sig = crypto.sign(null, msg, signer.privateKey);
  return {
    signerPubkeyHex: signer.pubkeyHex,
    windowSigHex: sig.toString('hex'),
  };
}

export function verifySealedWindowSignature(
  sealedWindowHash: string,
  windowNonce: number,
  domainHash: string,
  signerPubkeyHex: string,
  windowSigHex: string,
): boolean {
  if (!/^[0-9a-f]{64}$/i.test(signerPubkeyHex) || !/^[0-9a-f]{128}$/i.test(windowSigHex)) {
    return false;
  }
  try {
    const publicKey = crypto.createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(signerPubkeyHex, 'hex')]),
      format: 'der',
      type: 'spki',
    });
    const msg = buildWindowSignatureMessage(sealedWindowHash, windowNonce, domainHash);
    return crypto.verify(null, msg, publicKey, Buffer.from(windowSigHex, 'hex'));
  } catch {
    return false;
  }
}
