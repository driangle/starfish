from __future__ import annotations

from dataclasses import dataclass, field

from .auth import AllowAllAuthenticator, Authenticator
from .limits import MAX_WS_MESSAGE_SIZE
from .project_store import InMemoryProjectStore, ProjectStore


@dataclass
class ICEServer:
    urls: str


@dataclass
class StarfishConfig:
    port: int = 8080
    heartbeat_interval_ms: int = 15_000
    heartbeat_timeout_ms: int = 30_000
    resume_timeout_ms: int = 30_000
    max_ws_message_size: int = MAX_WS_MESSAGE_SIZE
    ice_servers: list[ICEServer] = field(
        default_factory=lambda: [ICEServer(urls="stun:stun.l.google.com:19302")]
    )
    # Resolves the effective Project for a connection and enforces any auth
    # policy (§3.4, §3.5). Defaults to allow-all: no credentials, declared
    # Project honored.
    authenticator: Authenticator = field(default_factory=AllowAllAuthenticator)
    # Durable store of provisioned Projects (§26). Referenced Projects found here
    # operate in declared mode (policies + lockdown); those absent are implicit.
    project_store: ProjectStore = field(default_factory=InMemoryProjectStore)
    # Management (admin) key guarding the control-plane API (§26.2). When unset,
    # the control plane is not exposed (a pure zero-config data-plane deployment).
    management_key: str | None = None
    # Port for the out-of-band control-plane HTTP server (§26); started only when
    # a management key is configured. 0 binds an ephemeral port (useful in tests).
    management_port: int = 8081


def default_config() -> StarfishConfig:
    return StarfishConfig()
