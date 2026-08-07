"""Project store (protocol spec §26, §3.5.2).

A Project is the durable, developer-declared configuration object that owns
matchmaking policies, credential bindings, and a lockdown flag. Unlike sessions
and pools (ephemeral, minted on the data plane), Project records are provisioned
ahead of time through the control-plane API and persist across sessions.

The store is the pluggable seam: the shipped default is fully in-memory; a
durable backend is an alternative implementation of the ``ProjectStore``
protocol. The server decides a connection's operating mode by looking up its
resolved Project id here — found → declared (policy-bearing), missing → implicit
(permissive, today's behavior). The reserved ``"default"`` Project is always
implicit and can never be provisioned.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol

from .keys import DEFAULT_PROJECT
from .pool import PoolMode

# A credential binding (§3.4 envelope shape) that resolves to a Project (§3.4.6).
ProjectKey = dict[str, Any]


@dataclass
class MatchmakingPolicy:
    """A pre-declared pool (§26.4): the config a client used to pass on
    ``pool/enter``, declared server-side so clients reference it by name."""

    name: str
    mode: PoolMode
    group_size: int
    default: bool = False
    filter: dict[str, Any] | None = None

    @staticmethod
    def from_dict(data: dict[str, Any]) -> MatchmakingPolicy:
        return MatchmakingPolicy(
            name=str(data.get("name", "")),
            mode=str(data.get("mode", "auto")),
            group_size=int(data.get("groupSize", 2)),
            default=data.get("default", False) is True,
            filter=data.get("filter"),
        )

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "name": self.name,
            "mode": self.mode,
            "groupSize": self.group_size,
        }
        if self.default:
            out["default"] = True
        if self.filter is not None:
            out["filter"] = self.filter
        return out


@dataclass
class ProjectConfig:
    """Durable, developer-declared Project configuration (§26.3)."""

    id: str
    lockdown: bool = False
    display_name: str | None = None
    keys: list[ProjectKey] = field(default_factory=list)
    policies: list[MatchmakingPolicy] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"id": self.id, "lockdown": self.lockdown}
        if self.display_name is not None:
            out["displayName"] = self.display_name
        out["keys"] = list(self.keys)
        out["policies"] = [p.to_dict() for p in self.policies]
        return out


class ProjectStore(Protocol):
    def create(self, data: dict[str, Any]) -> ProjectConfig | None:
        """Create a Project. Returns None on a reserved id or a conflict —
        distinguish with ``is_reserved``/``get`` at the call site."""
        ...

    def get(self, project_id: str) -> ProjectConfig | None: ...

    def list(self) -> list[ProjectConfig]: ...

    def update(
        self, project_id: str, patch: dict[str, Any]
    ) -> ProjectConfig | None: ...

    def delete(self, project_id: str) -> bool: ...

    def find_by_key(self, auth: dict[str, Any] | None) -> ProjectConfig | None:
        """Resolve the Project a credential binds to via its ``keys`` (§3.4.6)."""
        ...


class InMemoryProjectStore:
    """In-memory ``ProjectStore`` — the default, suitable for local development."""

    def __init__(self) -> None:
        self._projects: dict[str, ProjectConfig] = {}

    def create(self, data: dict[str, Any]) -> ProjectConfig | None:
        project_id = data.get("id")
        if not isinstance(project_id, str) or project_id == "":
            return None
        # The reserved id and an already-taken id both fail; the admin API
        # distinguishes them (400 vs 409) by re-checking with ``get``.
        if project_id == DEFAULT_PROJECT or project_id in self._projects:
            return None
        project = _normalize(data)
        self._projects[project.id] = project
        return project

    def get(self, project_id: str) -> ProjectConfig | None:
        return self._projects.get(project_id)

    def list(self) -> list[ProjectConfig]:
        return list(self._projects.values())

    def update(self, project_id: str, patch: dict[str, Any]) -> ProjectConfig | None:
        existing = self._projects.get(project_id)
        if existing is None:
            return None

        # ``id`` is immutable; everything else is replaced when present.
        merged: dict[str, Any] = {"id": existing.id}
        merged["displayName"] = (
            patch["displayName"] if "displayName" in patch else existing.display_name
        )
        merged["lockdown"] = patch.get("lockdown", existing.lockdown)
        merged["keys"] = patch.get("keys", existing.keys)
        merged["policies"] = (
            patch["policies"] if "policies" in patch else existing.policies
        )
        updated = _normalize(merged)
        self._projects[project_id] = updated
        return updated

    def delete(self, project_id: str) -> bool:
        return self._projects.pop(project_id, None) is not None

    def find_by_key(self, auth: dict[str, Any] | None) -> ProjectConfig | None:
        if not auth:
            return None
        for project in self._projects.values():
            if any(_key_matches(key, auth) for key in project.keys):
                return project
        return None


def _normalize(data: dict[str, Any]) -> ProjectConfig:
    """Fill in defaults so a stored Project always has concrete keys/policies."""
    display_name = data.get("displayName")
    raw_policies = data.get("policies") or []
    policies = [
        p if isinstance(p, MatchmakingPolicy) else MatchmakingPolicy.from_dict(p)
        for p in raw_policies
    ]
    return ProjectConfig(
        id=str(data["id"]),
        lockdown=data.get("lockdown", False) is True,
        display_name=display_name if isinstance(display_name, str) else None,
        keys=list(data.get("keys") or []),
        policies=policies,
    )


def _key_matches(key: ProjectKey, auth: dict[str, Any]) -> bool:
    """Minimal credential match: every field declared on the key must equal the
    presented ``auth``. The spec defines only the binding point, not the
    validation algorithm (§3.4.6), so this is a plain equality check."""
    return all(auth.get(field_name) == value for field_name, value in key.items())


def default_policy(project: ProjectConfig) -> MatchmakingPolicy | None:
    """The Project's ``default: true`` policy, if one is declared (§26.4)."""
    for policy in project.policies:
        if policy.default:
            return policy
    return None


def find_policy(project: ProjectConfig, name: str) -> MatchmakingPolicy | None:
    """A policy declared on the Project by name (§26.4)."""
    for policy in project.policies:
        if policy.name == name:
            return policy
    return None
