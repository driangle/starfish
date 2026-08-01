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

from dataclasses import dataclass
from typing import Any, Protocol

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
    def authenticate(self, request: AuthRequest) -> AuthResult: ...


class AllowAllAuthenticator:
    """Requires no credentials and honors the client's declared Project."""

    def authenticate(self, request: AuthRequest) -> AuthResult:
        return AuthResult(ok=True, project=request.project or DEFAULT_PROJECT)


# Re-exported so callers can reference the auth/project error codes through the
# authenticator module without reaching into errors directly.
__all__ = [
    "AllowAllAuthenticator",
    "AuthRequest",
    "AuthResult",
    "Authenticator",
    "HelloAuth",
    "ERR_AUTH_FAILED",
    "ERR_AUTH_REQUIRED",
    "ERR_PROJECT_FORBIDDEN",
]
