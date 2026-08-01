"""Composite keys for project-scoped registries.

Every session and pool name resolves *within* a Project, never globally
(protocol spec §3.5). The hub keys its session and pool maps by the
`(project, name)` pair so two Projects can hold a session or pool of the same
name without colliding. The separator is NUL, which cannot appear in a
name/project string.
"""

from __future__ import annotations

DEFAULT_PROJECT = "default"

# NUL separator — disallowed in names/projects, so keys are unambiguous.
_SEP = "\x00"


def session_key(name: str, project: str = DEFAULT_PROJECT) -> str:
    return f"{project}{_SEP}{name}"


def pool_key(name: str, project: str = DEFAULT_PROJECT) -> str:
    return f"{project}{_SEP}{name}"
