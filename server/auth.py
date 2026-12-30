"""Checking who is signed in (card 13).

The site signs people in with Supabase Auth. Every request that saves,
loads, or deletes someone's data carries their access token, a JWT signed by
Supabase. This module checks it on the server, so a request can't act for
someone else just by changing what the browser sends.

Supabase signs tokens with an asymmetric key and publishes the public half
at <project>/auth/v1/.well-known/jwks.json, so the check needs no secret and
no network call per request (the keys are cached for 10 minutes). Projects
still on the older shared-secret (HS256) keys are checked by asking
Supabase's /auth/v1/user instead, as Supabase recommends.
"""

import time

import httpx
import jwt
from jwt import PyJWKClient

SIGN_IN_AGAIN = "Sign in again to continue."
SESSION_EXPIRED = "Your session expired. Sign in again to continue."


class AuthError(Exception):
    def __init__(self, message, expired=False):
        super().__init__(message)
        self.message = message
        self.expired = expired


class AuthUnavailable(Exception):
    """Supabase couldn't be asked whether a token is good. The token may be
    fine, so this must never sign anyone out, and it may not be, so it must
    never let anyone in either."""


# After the keys couldn't be downloaded, don't try again for this long.
KEYS_RETRY_S = 5


class PublishedKeys(PyJWKClient):
    """Supabase's public keys. PyJWKClient lets one request at a time download
    them while the others wait in line, so when that fails, those behind it
    are told at once instead of each trying again."""

    retry_at = 0

    def fetch_data(self):
        if time.monotonic() < self.retry_at:
            raise AuthUnavailable("The keys couldn't be downloaded a moment ago")
        try:
            keys = super().fetch_data()
            jwt.PyJWKSet.from_dict(keys)  # raises if there are none in it
            return keys
        except Exception as err:  # no answer, half of one, or a page instead of keys
            self.jwk_set_cache.put(None)  # it may have been kept already
            self.retry_at = time.monotonic() + KEYS_RETRY_S
            raise AuthUnavailable(f"No public keys: {type(err).__name__}: {err}") from None


# How far apart Supabase's clock and ours may be. Without this, a sign-in that
# Supabase dated a second ahead of our clock is refused.
CLOCK_DIFFERENCE_S = 30


class SupabaseAuth:
    def __init__(self, url, secret_key, key_for=None):
        """url: https://<project>.supabase.co. secret_key: only used for
        HS256 projects. key_for: a function returning the public key for a
        token, to stand in for the JWKS download in tests."""
        self.url = url.rstrip("/")
        self.issuer = f"{self.url}/auth/v1"
        self.secret_key = secret_key
        if key_for is None:
            self.keys = PublishedKeys(f"{self.issuer}/.well-known/jwks.json", cache_keys=True, lifespan=600, timeout=10)
            key_for = lambda token: self.keys.get_signing_key_from_jwt(token).key  # noqa: E731
        self.key_for = key_for

    def verify(self, token):
        """{"id", "email"} for a valid token. Raises AuthError otherwise, or
        AuthUnavailable if there's no telling."""
        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError:
            raise AuthError(SIGN_IN_AGAIN) from None
        if header.get("alg") == "HS256":
            return self._verify_with_supabase(token)
        try:
            claims = jwt.decode(
                token,
                self.key_for(token),
                algorithms=["ES256", "RS256"],
                audience="authenticated",
                issuer=self.issuer,
                leeway=CLOCK_DIFFERENCE_S,
            )
        except jwt.ExpiredSignatureError:
            raise AuthError(SESSION_EXPIRED, expired=True) from None
        except jwt.PyJWTError:  # bad signature, wrong issuer, or a key that isn't Supabase's
            raise AuthError(SIGN_IN_AGAIN) from None
        return {"id": claims["sub"], "email": claims.get("email")}

    def _verify_with_supabase(self, token):
        try:
            res = httpx.get(
                f"{self.issuer}/user",
                headers={"apikey": self.secret_key, "Authorization": f"Bearer {token}"},
                timeout=10,
            )
        except httpx.HTTPError as err:
            raise AuthUnavailable(f"Supabase unreachable: {err}") from None
        if res.status_code in (401, 403):
            raise AuthError(SESSION_EXPIRED, expired=True)
        if res.status_code != 200:
            raise AuthUnavailable(f"Supabase GET /auth/v1/user: {res.status_code} {res.text[:200]}")
        try:
            user = res.json()
            return {"id": user["id"], "email": user.get("email")}
        except (ValueError, TypeError, KeyError) as err:
            raise AuthUnavailable(f"Supabase GET /auth/v1/user: unreadable answer: {err!r}") from None
