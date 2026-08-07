import json

from helpers import MockWebSocket, make_frame

from starfish_server.client import Client
from starfish_server.config import StarfishConfig
from starfish_server.server import StarfishServer


def _drain(client: Client) -> None:
    while not client._send_queue.empty():
        client._send_queue.get_nowait()


def _changed_keys(client: Client) -> list[str]:
    """Keys of the state/changed events sitting in a client's send queue."""
    keys: list[str] = []
    while not client._send_queue.empty():
        msg = json.loads(client._send_queue.get_nowait())
        if (
            msg["header"]["resource"] == "state"
            and msg["header"]["method"] == "changed"
        ):
            keys.append(msg["payload"]["key"])
    return keys


class TestStateSubscription:
    def setup_method(self):
        self.hub = StarfishServer(StarfishConfig(port=0))

        self.writer = self._join("writer")
        self.observer = self._join("observer")

        # Drain join/connected chatter so each test starts from a clean queue.
        _drain(self.writer)
        _drain(self.observer)

    def _join(self, client_id: str) -> Client:
        client = Client(self.hub, MockWebSocket())  # type: ignore[arg-type]
        client.id = client_id
        client.authenticated = True
        self.hub.register_client(client)
        self.hub.handler.dispatch(
            client,
            make_frame("session", "join", session="room1", payload={"create": True}),
        )
        return client

    def _subscribe(self, client: Client, keys=None, prefixes=None) -> dict:
        payload: dict = {"scope": "session"}
        if keys is not None:
            payload["keys"] = keys
        if prefixes is not None:
            payload["prefixes"] = prefixes
        self.hub.handler.dispatch(
            client, make_frame("state", "subscribe", session="room1", payload=payload)
        )
        return json.loads(client._send_queue.get_nowait())

    def _unsubscribe(self, client: Client, keys=None, prefixes=None) -> dict:
        payload: dict = {"scope": "session"}
        if keys is not None:
            payload["keys"] = keys
        if prefixes is not None:
            payload["prefixes"] = prefixes
        self.hub.handler.dispatch(
            client, make_frame("state", "unsubscribe", session="room1", payload=payload)
        )
        return json.loads(client._send_queue.get_nowait())

    def _set(self, key: str, value, scope: str = "session") -> None:
        self.hub.handler.dispatch(
            self.writer,
            make_frame(
                "state",
                "set",
                session="room1",
                payload={"key": key, "scope": scope, "op": "replace", "value": value},
            ),
        )

    # --- subscribe / filtering ---

    def test_subscribe_responds_ok(self):
        resp = self._subscribe(self.observer, keys=["score"])
        assert resp["header"]["method"] == "subscribe"
        assert resp["payload"]["status"] == "ok"

    def test_firehose_without_subscription(self):
        self._set("anything", 1)
        assert _changed_keys(self.observer) == ["anything"]

    def test_exact_key_filter(self):
        self._subscribe(self.observer, keys=["score"])

        self._set("score", 1)
        self._set("other", 2)

        assert _changed_keys(self.observer) == ["score"]

    def test_prefix_filter(self):
        self._subscribe(self.observer, prefixes=["sketch/"])

        self._set("sketch/a", 1)
        self._set("sketch/b/layer", 2)
        self._set("score", 3)

        assert _changed_keys(self.observer) == ["sketch/a", "sketch/b/layer"]

    def test_subscription_is_additive(self):
        self._subscribe(self.observer, keys=["a"])
        self._subscribe(self.observer, keys=["b"], prefixes=["p/"])

        self._set("a", 1)
        self._set("b", 2)
        self._set("p/x", 3)
        self._set("nope", 4)

        assert _changed_keys(self.observer) == ["a", "b", "p/x"]

    def test_subscription_does_not_affect_other_clients(self):
        # observer narrows to "score"; writer has no subscription -> still firehose.
        self._subscribe(self.observer, keys=["score"])
        _drain(self.writer)

        self._set("unrelated", 1)

        assert _changed_keys(self.observer) == []
        # writer receives its own change (echo), unfiltered.
        assert _changed_keys(self.writer) == ["unrelated"]

    # --- unsubscribe ---

    def test_unsubscribe_specific_key(self):
        self._subscribe(self.observer, keys=["a", "b"])
        self._unsubscribe(self.observer, keys=["a"])

        self._set("a", 1)
        self._set("b", 2)

        assert _changed_keys(self.observer) == ["b"]

    def test_unsubscribe_all_restores_firehose(self):
        self._subscribe(self.observer, keys=["score"])
        resp = self._unsubscribe(self.observer)
        assert resp["payload"]["status"] == "ok"

        self._set("anything", 1)

        assert _changed_keys(self.observer) == ["anything"]

    def test_unsubscribe_unknown_key_is_noop(self):
        self._subscribe(self.observer, keys=["a"])
        self._unsubscribe(self.observer, keys=["never"])

        self._set("a", 1)
        self._set("b", 2)

        assert _changed_keys(self.observer) == ["a"]

    # --- validation ---

    def test_empty_subscribe_rejected(self):
        self.hub.handler.dispatch(
            self.observer,
            make_frame(
                "state", "subscribe", session="room1", payload={"scope": "session"}
            ),
        )
        resp = json.loads(self.observer._send_queue.get_nowait())
        assert resp["payload"]["status"] == "error"
        assert resp["payload"]["error"]["code"] == "state.invalid_subscription"

    # --- scope / lifetime ---

    def test_self_scope_never_fanned_out(self):
        self._set("secret", "x", scope="self")

        assert _changed_keys(self.observer) == []
        assert _changed_keys(self.writer) == []

    def test_subscription_cleared_on_leave(self):
        self._subscribe(self.observer, keys=["score"])

        # Leaving the session drops the observer's subscription. Re-joining starts
        # from the firehose again (per-connection lifetime, §12.4).
        session = self.hub.get_session_for(self.observer, "room1")
        assert session is not None
        session.remove_client(self.observer.id)
        session.add_client(self.observer)

        self._set("anything", 1)

        assert _changed_keys(self.observer) == ["anything"]
