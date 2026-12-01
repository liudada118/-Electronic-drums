"""Tokens, verification codes and passwords. Nothing here is stored or logged in clear text."""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets

# scrypt N=2^15, r=8, p=3: one of the OWASP-recommended settings, about 32 MB per hash.
SCRYPT_N = 2 ** 15
SCRYPT_R = 8
SCRYPT_P = 3
_dummy = None


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_digest(token: str) -> str:
    # 256 random bits need no salt or secret: the digest alone cannot be turned back into a token.
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_code() -> str:
    return f"{secrets.randbelow(10 ** 6):06d}"


def keyed_digest(secret: bytes, *parts: str) -> str:
    """HMAC of low-entropy values (six-digit codes, phone numbers, addresses) so a copied database cannot be searched."""
    return hmac.new(secret, "\x1f".join(parts).encode("utf-8"), hashlib.sha256).hexdigest()


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=32, maxmem=256 * n * r + 2 ** 20)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _scrypt(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
    return "$".join(("scrypt", str(SCRYPT_N), str(SCRYPT_R), str(SCRYPT_P),
                     base64.b64encode(salt).decode("ascii"), base64.b64encode(digest).decode("ascii")))


def verify_password(password: str, stored: str | None) -> bool:
    """Checks against `stored`; with no stored hash it still spends the same time, then answers False."""
    global _dummy
    if not stored:
        if _dummy is None:
            _dummy = hash_password(secrets.token_hex(16))
        stored, known = _dummy, False
    else:
        known = True
    try:
        scheme, n, r, p, salt, digest = stored.split("$")
        if scheme != "scrypt":
            return False
        actual = _scrypt(password, base64.b64decode(salt), int(n), int(r), int(p))
        return hmac.compare_digest(actual, base64.b64decode(digest)) and known
    except (ValueError, TypeError):
        return False


def mask_phone(phone: str) -> str:
    return f"{phone[:3]}****{phone[-4:]}" if len(phone) >= 7 else "****"
