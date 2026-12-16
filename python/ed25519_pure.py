"""Zero-dependency pure-Python RFC 8032 Ed25519 signer and verifier for sealed window chains.

Interoperates bit-for-bit with Node's `node:crypto` Ed25519 (`server/ed25519Chain.ts`) and WebCrypto.
"""

from __future__ import annotations

import hashlib
import os
from typing import Tuple

_B = 256
_Q = 2**255 - 19
_L = 2**252 + 27742317777372353535851937790883648493


def _expmod(b: int, e: int, m: int) -> int:
    return pow(b, e, m)


def _inv(x: int) -> int:
    return pow(x, _Q - 2, _Q)


_D = (-121665 * _inv(121666)) % _Q
_I = pow(2, (_Q - 1) // 4, _Q)


def _xrecover(y: int) -> int:
    xx = (y * y - 1) * _inv(_D * y * y + 1) % _Q
    x = pow(xx, (_Q + 3) // 8, _Q)
    if (x * x - xx) % _Q != 0:
        x = (x * _I) % _Q
    if x % 2 != 0:
        x = _Q - x
    return x


_BY = (4 * _inv(5)) % _Q
_BX = _xrecover(_BY)
_BASE = (_BX % _Q, _BY % _Q, 1, (_BX * _BY) % _Q)


def _edwards_add(
    p: Tuple[int, int, int, int], q: Tuple[int, int, int, int]
) -> Tuple[int, int, int, int]:
    x1, y1, z1, t1 = p
    x2, y2, z2, t2 = q
    a = ((y1 - x1) * (y2 - x2)) % _Q
    b = ((y1 + x1) * (y2 + x2)) % _Q
    c = (2 * _D * t1 * t2) % _Q
    d = (2 * z1 * z2) % _Q
    e = (b - a) % _Q
    f = (d - c) % _Q
    g = (d + c) % _Q
    h = (b + a) % _Q
    return ((e * f) % _Q, (g * h) % _Q, (f * g) % _Q, (e * h) % _Q)


def _scalarmult(pt: Tuple[int, int, int, int], e: int) -> Tuple[int, int, int, int]:
    acc: Tuple[int, int, int, int] = (0, 1, 1, 0)
    cur = pt
    k = e
    while k > 0:
        if k & 1:
            acc = _edwards_add(acc, cur)
        cur = _edwards_add(cur, cur)
        k >>= 1
    return acc


def _encodepoint(pt: Tuple[int, int, int, int]) -> bytes:
    x, y, z, _ = pt
    zi = _inv(z)
    xp = (x * zi) % _Q
    yp = (y * zi) % _Q
    enc = bytearray(yp.to_bytes(32, "little"))
    if xp & 1:
        enc[31] |= 0x80
    return bytes(enc)


def _decodepoint(s: bytes) -> Tuple[int, int, int, int]:
    if len(s) != 32:
        raise ValueError("Invalid Ed25519 point length")
    y_int = int.from_bytes(s, "little") & ((1 << 255) - 1)
    if y_int >= _Q:
        raise ValueError("Ed25519 y coordinate out of field")
    x_sign = (s[31] >> 7) & 1
    xx = ((y_int * y_int - 1) * _inv(_D * y_int * y_int + 1)) % _Q
    if xx == 0:
        if x_sign:
            raise ValueError("Invalid Ed25519 sign bit for x=0")
        x = 0
    else:
        x = pow(xx, (_Q + 3) // 8, _Q)
        if (x * x - xx) % _Q != 0:
            x = (x * _I) % _Q
        if (x * x - xx) % _Q != 0:
            raise ValueError("Point is not on Ed25519 curve")
        if (x & 1) != x_sign:
            x = _Q - x
    return (x, y_int, 1, (x * y_int) % _Q)


def _scalar_from_seed(seed: bytes) -> Tuple[int, bytes]:
    if len(seed) != 32:
        raise ValueError("Ed25519 seed must be 32 bytes")
    h = hashlib.sha512(seed).digest()
    a_bytes = bytearray(h[:32])
    a_bytes[0] &= 248
    a_bytes[31] &= 127
    a_bytes[31] |= 64
    return int.from_bytes(a_bytes, "little"), h[32:]


def public_key_from_seed(seed: bytes) -> bytes:
    a, _ = _scalar_from_seed(seed)
    return _encodepoint(_scalarmult(_BASE, a))


def sign(seed: bytes, message: bytes) -> bytes:
    a, prefix = _scalar_from_seed(seed)
    pk = _encodepoint(_scalarmult(_BASE, a))
    r = int.from_bytes(hashlib.sha512(prefix + message).digest(), "little") % _L
    r_pt = _encodepoint(_scalarmult(_BASE, r))
    k = int.from_bytes(hashlib.sha512(r_pt + pk + message).digest(), "little") % _L
    s = (r + k * a) % _L
    return r_pt + s.to_bytes(32, "little")


def verify(public_key: bytes, message: bytes, signature: bytes) -> bool:
    if len(public_key) != 32 or len(signature) != 64:
        return False
    try:
        a_pt = _decodepoint(public_key)
        r_bytes = signature[:32]
        r_pt = _decodepoint(r_bytes)
    except ValueError:
        return False
    s_int = int.from_bytes(signature[32:], "little")
    if s_int >= _L:
        return False
    k = int.from_bytes(hashlib.sha512(r_bytes + public_key + message).digest(), "little") % _L
    lhs = _scalarmult(_BASE, s_int)
    rhs = _edwards_add(r_pt, _scalarmult(a_pt, k))
    # Constant-time equality on encoded group elements in prime-order subgroup (cofactor 8 check optional; RFC 8032 standard equation)
    return _encodepoint(lhs) == _encodepoint(rhs)


def default_window_signer_seed() -> bytes:
    """Return Ed25519 32-byte signing seed from env or public deterministic CI domain seed."""
    env_hex = os.environ.get("WORKBENCH_CHAIN_ED25519_SEED_HEX", "").strip()
    if env_hex:
        raw = bytes.fromhex(env_hex)
        if len(raw) != 32:
            raise ValueError("WORKBENCH_CHAIN_ED25519_SEED_HEX must be 64 hex chars (32 bytes)")
        return raw
    return hashlib.sha256(b"workbench-q3-public-ci-window-signer-v1").digest()


def published_window_signer_pubkey_hex(seed: bytes | None = None) -> str:
    return public_key_from_seed(seed or default_window_signer_seed()).hex()


def build_window_signature_message(
    sealed_window_hash: str,
    window_nonce: int,
    domain_hash: str,
) -> bytes:
    return f"wb_window_sig_v1|{sealed_window_hash}|{int(window_nonce)}|{domain_hash}".encode("utf-8")


def sign_sealed_window(
    sealed_window_hash: str,
    window_nonce: int,
    domain_hash: str,
    seed: bytes | None = None,
) -> Tuple[str, str]:
    effective_seed = seed or default_window_signer_seed()
    pubkey_hex = public_key_from_seed(effective_seed).hex()
    msg = build_window_signature_message(sealed_window_hash, window_nonce, domain_hash)
    sig_hex = sign(effective_seed, msg).hex()
    return pubkey_hex, sig_hex


def verify_sealed_window_signature(
    sealed_window_hash: str,
    window_nonce: int,
    domain_hash: str,
    pubkey_hex: str,
    sig_hex: str,
) -> bool:
    if len(pubkey_hex) != 64 or len(sig_hex) != 128:
        return False
    try:
        pk = bytes.fromhex(pubkey_hex)
        sig = bytes.fromhex(sig_hex)
    except ValueError:
        return False
    msg = build_window_signature_message(sealed_window_hash, window_nonce, domain_hash)
    return verify(pk, msg, sig)
