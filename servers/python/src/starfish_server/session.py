from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

from .client import Client
from .data_store import DataStore
from .presence import PresenceThrottle
from .types import StarfishFrame

if TYPE_CHECKING:
    from .server import StarfishServer


@dataclass
class RetainedMessage:
    """A cached last-value topic message (§8.4): the payload plus the publisher."""

    payload: Any
    from_: str


class Session:
    def __init__(self, name: str, hub: StarfishServer) -> None:
        self.name = name
        self.data = DataStore()
        self._clients: dict[str, Client] = {}
        self._topics: dict[str, dict[str, Client]] = {}
        # Publisher-interest sets (§17.2), distinct from subscribers: registered
        # publishers receive topic/peers but are not members of the topic.
        self._publishers: dict[str, dict[str, Client]] = {}
        self._presence = PresenceThrottle(self, hub)
        self._presence.start()
        self._presence_data: dict[str, Any] = {}
        # Retained (last-value) topic messages (§8.4), keyed by topic.
        self._retained: dict[str, RetainedMessage] = {}

    def add_client(self, client: Client) -> list[dict[str, Any]]:
        self._clients[client.id] = client
        return [c.info().to_dict() for c in self._clients.values()]

    def remove_client(self, client_id: str) -> bool:
        self._clients.pop(client_id, None)
        self._presence_data.pop(client_id, None)

        empty_topics: list[str] = []
        for topic, subs in self._topics.items():
            subs.pop(client_id, None)
            if not subs:
                empty_topics.append(topic)
        for topic in empty_topics:
            del self._topics[topic]

        empty_pubs: list[str] = []
        for topic, pubs in self._publishers.items():
            pubs.pop(client_id, None)
            if not pubs:
                empty_pubs.append(topic)
        for topic in empty_pubs:
            del self._publishers[topic]

        return len(self._clients) == 0

    def get_client(self, client_id: str) -> Client | None:
        return self._clients.get(client_id)

    def has_client(self, client_id: str) -> bool:
        return client_id in self._clients

    def broadcast(self, frame: StarfishFrame, exclude_id: str | None = None) -> None:
        for cid, client in self._clients.items():
            if cid != exclude_id:
                client.send_frame(frame)

    def subscribe(self, topic: str, client: Client) -> None:
        if topic not in self._topics:
            self._topics[topic] = {}
        self._topics[topic][client.id] = client

    def unsubscribe(self, topic: str, client_id: str) -> None:
        subs = self._topics.get(topic)
        if subs is None:
            return
        subs.pop(client_id, None)
        if not subs:
            del self._topics[topic]

    def is_subscribed(self, topic: str, client_id: str) -> bool:
        subs = self._topics.get(topic)
        return subs is not None and client_id in subs

    def get_subscribers(self, topic: str) -> list[Client]:
        subs = self._topics.get(topic)
        if subs is None:
            return []
        return list(subs.values())

    def get_topic_subscriber_ids(self, topic: str) -> list[str]:
        subs = self._topics.get(topic)
        if subs is None:
            return []
        return list(subs.keys())

    def register(self, topic: str, client: Client) -> None:
        """Record a client as a publisher for a topic (§17.2). Publishers receive
        the topic/peers map but are not added to the subscriber list."""
        if topic not in self._publishers:
            self._publishers[topic] = {}
        self._publishers[topic][client.id] = client

    def unregister(self, topic: str, client_id: str) -> None:
        pubs = self._publishers.get(topic)
        if pubs is None:
            return
        pubs.pop(client_id, None)
        if not pubs:
            del self._publishers[topic]

    def get_topic_recipients(self, topic: str) -> list[Client]:
        """Clients that should receive the topic/peers event for a topic: the
        union of subscribers and registered publishers (§17.2)."""
        recipients: dict[str, Client] = {}
        recipients.update(self._topics.get(topic) or {})
        recipients.update(self._publishers.get(topic) or {})
        return list(recipients.values())

    def set_presence(self, client_id: str, payload: Any) -> None:
        self._presence_data[client_id] = payload
        self._presence.set(client_id, payload)

    def get_presence(self, client_id: str) -> Any:
        return self._presence_data.get(client_id)

    def set_retained(self, topic: str, payload: Any, from_: str) -> None:
        """Cache a topic's last value for replay to future subscribers (§8.4)."""
        self._retained[topic] = RetainedMessage(payload=payload, from_=from_)

    def clear_retained(self, topic: str) -> None:
        """Delete a topic's retained value (a retain publish with a null payload)."""
        self._retained.pop(topic, None)

    def get_retained(self, topic: str) -> RetainedMessage | None:
        return self._retained.get(topic)

    def destroy(self) -> None:
        self._presence.stop()
        # Retained values live with the session and are destroyed with it (§8.4).
        self._retained.clear()
