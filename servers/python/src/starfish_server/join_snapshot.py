from __future__ import annotations

from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .session import Session


def build_join_snapshot(session: Session, mode: str | None) -> dict[str, Any] | None:
    """Build the opt-in join-time state snapshot (§6.5). Returns None for the
    default "none" (or an omitted request); "manifest" yields {key, version} per
    session-scoped key, "values" adds the inline value. self-scoped values are
    never included."""
    if mode not in ("manifest", "values"):
        return None
    entries: list[dict[str, Any]] = []
    for key, entry in session.state.session_entries():
        item: dict[str, Any] = {"key": key, "version": entry.version}
        if mode == "values":
            item["value"] = entry.value
        entries.append(item)
    return {"state": entries}
