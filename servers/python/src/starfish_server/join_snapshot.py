from __future__ import annotations

from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .session import Session


def build_join_snapshot(session: Session, mode: str | None) -> dict[str, Any] | None:
    """Build the opt-in join-time data snapshot (§6.5). Returns None for the
    default "none" (or an omitted request); "manifest" yields {key, version} per
    session-scoped key, "values" adds the inline data. self-scoped values are
    never included."""
    if mode not in ("manifest", "values"):
        return None
    data: list[dict[str, Any]] = []
    for key, entry in session.data.session_entries():
        item: dict[str, Any] = {"key": key, "version": entry.version}
        if mode == "values":
            item["data"] = entry.data
        data.append(item)
    return {"data": data}
