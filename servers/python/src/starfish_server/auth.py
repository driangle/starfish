"""Authentication seam (protocol spec §3.4, §3.4.6).

Authentication and Project isolation (§3.5) are separate concerns. The protocol
defines the opaque ``auth`` envelope and the point where a server-supplied
authenticator runs; it does NOT prescribe a credential scheme. An authenticator
validates the credential (if any) and resolves the effective Project — it MAY
derive/override the Project from the credential, or simply honor the client's
declared value.

The default is allow-all: no credentials required, declared Project honored.
"""

from __future__ import annotations

import hmac
from dataclasses import dataclass
from typing import Any, Awaitable, Protocol

from .errors import ERR_AUTH_FAILED, ERR_AUTH_REQUIRED, ERR_PROJECT_FORBIDDEN
from .keys import DEFAULT_PROJECT

# The opaque ``auth`` envelope from the hello payload.
HelloAuth = dict[str, Any]


@dataclass
class AuthRequest:
    # The Project the client declared (or ``"default"`` when omitted).
    project: str
    # The opaque ``auth`` envelope from the hello payload, if any.
    auth: HelloAuth | None = None


@dataclass
class AuthResult:
    ok: bool
    # Effective Project on success.
    project: str = DEFAULT_PROJECT
    # Error code on failure (one of the auth/project error codes).
    code: str = ""


class Authenticator(Protocol):
    # Whether this authenticator demands credentials, advertised to clients in
    # the welcome as ``auth.required`` (§3.4.2).
    required: bool

    # May be sync or async; an async authenticator runs off the fresh-hello
    # handshake without blocking dispatch (§3.4.3).
    def authenticate(
        self, request: AuthRequest
    ) -> AuthResult | Awaitable[AuthResult]: ...


class AllowAllAuthenticator:
    """Requires no credentials and honors the client's declared Project."""

    required = False

    def authenticate(self, request: AuthRequest) -> AuthResult:
        return AuthResult(ok=True, project=request.project or DEFAULT_PROJECT)


class TokenAuthenticator:
    """Requires a ``token``-scheme credential matching a single expected token.

    Secure by default: compares in constant time (§3.4.5) and never logs the
    credential. Honors the client's declared Project. Per §3.4.3, an omitted or
    ``none`` credential is rejected with ``auth.required``; a present but
    non-matching credential with ``auth.failed``.
    """

    required = True

    def __init__(self, expected: str) -> None:
        self._expected = expected

    def authenticate(self, request: AuthRequest) -> AuthResult:
        auth = request.auth
        if not auth or auth.get("type") in (None, "none"):
            return AuthResult(ok=False, code=ERR_AUTH_REQUIRED)
        token = auth.get("token")
        if not isinstance(token, str) or not hmac.compare_digest(token, self._expected):
            return AuthResult(ok=False, code=ERR_AUTH_FAILED)
        return AuthResult(ok=True, project=request.project or DEFAULT_PROJECT)


# Re-exported so callers can reference the auth/project error codes through the
# authenticator module without reaching into errors directly.
__all__ = [
    "AllowAllAuthenticator",
    "TokenAuthenticator",
    "AuthRequest",
    "AuthResult",
    "Authenticator",
    "HelloAuth",
    "ERR_AUTH_FAILED",
    "ERR_AUTH_REQUIRED",
    "ERR_PROJECT_FORBIDDEN",
]
