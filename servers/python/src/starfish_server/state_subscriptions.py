from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class _Subscription:
    keys: set[str] = field(default_factory=set)
    prefixes: set[str] = field(default_factory=set)

    def empty(self) -> bool:
        return not self.keys and not self.prefixes


class StateSubscriptions:
    """Per-connection shared-state subscriptions within a session (§12.4), keyed by
    client id. A client with no entry receives the full ``state/changed`` firehose;
    an entry narrows delivery to its exact keys and key prefixes. Owned by a
    ``Session``; entries are dropped when the client leaves or disconnects."""

    def __init__(self) -> None:
        self._subs: dict[str, _Subscription] = {}

    def add(self, client_id: str, keys: list[str], prefixes: list[str]) -> None:
        """Union ``keys``/``prefixes`` into a client's set. Additive; creates on
        first use (§12.4)."""
        sub = self._subs.get(client_id)
        if sub is None:
            sub = _Subscription()
            self._subs[client_id] = sub
        sub.keys.update(keys)
        sub.prefixes.update(prefixes)

    def remove(self, client_id: str, keys: list[str], prefixes: list[str]) -> None:
        """Remove ``keys``/``prefixes`` from a client's set. Passing neither clears
        all of the client's subscriptions. Idempotent (§12.4)."""
        if not keys and not prefixes:
            self._subs.pop(client_id, None)
            return
        sub = self._subs.get(client_id)
        if sub is None:
            return
        sub.keys.difference_update(keys)
        sub.prefixes.difference_update(prefixes)
        if sub.empty():
            del self._subs[client_id]

    def clear(self, client_id: str) -> None:
        """Drop all of a client's subscriptions (on leave/disconnect)."""
        self._subs.pop(client_id, None)

    def delivers(self, client_id: str, key: str) -> bool:
        """Whether a session-scoped ``key`` should reach ``client_id``: true when it
        has no subscription, or the key exactly matches a subscribed key or starts
        with a subscribed prefix. Prefix matching is a literal string prefix
        (§12.4)."""
        sub = self._subs.get(client_id)
        if sub is None:
            return True
        if key in sub.keys:
            return True
        return any(key.startswith(p) for p in sub.prefixes)
