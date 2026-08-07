import json

from helpers import MockWebSocket, make_frame

from starfish_server.client import Client
from starfish_server.config import StarfishConfig
from starfish_server.server import StarfishServer


class TestRetainAndSnapshot:
    def setup_method(self):
        self.hub = StarfishServer(StarfishConfig(port=0))

    def _joined_client(self, client_id: str, snapshot: str | None = None) -> Client:
        ws = MockWebSocket()
        client = Client(self.hub, ws)  # type: ignore
        client.id = client_id
        client.authenticated = True
        self.hub.register_client(client)
        payload = {"create": True}
        if snapshot is not None:
            payload["snapshot"] = {"state": snapshot}
        self.hub.handler.dispatch(
            client, make_frame("session", "join", session="room1", payload=payload)
        )
        return client

    @staticmethod
    def _drain(client: Client) -> list[dict]:
        out = []
        while not client._send_queue.empty():
            out.append(json.loads(client._send_queue.get_nowait()))
        return out

    @staticmethod
    def _next(client: Client) -> dict:
        return json.loads(client._send_queue.get_nowait())

    def _publish(self, client: Client, topic: str, payload, retain: bool) -> None:
        frame = make_frame(
            "topic", "publish", session="room1", topic=topic, retain=retain
        )
        if payload is not None:
            frame["payload"] = payload
        self.hub.handler.dispatch(client, frame)

    def _subscribe(self, client: Client, topic: str) -> None:
        self.hub.handler.dispatch(
            client, make_frame("topic", "subscribe", session="room1", topic=topic)
        )

    # --- Retained topics (§8.4) ---

    def test_retained_delivered_on_subscribe(self):
        pub = self._joined_client("pub")
        self._publish(pub, "lights", {"cue": "blackout"}, retain=True)

        sub = self._joined_client("sub")
        self._drain(sub)  # join response + connected events
        self._subscribe(sub, "lights")

        assert self._next(sub)["header"]["method"] == "subscribe"  # subscribe response
        msg = self._next(sub)
        assert msg["header"]["method"] == "message"
        assert msg["header"]["retained"] is True
        assert msg["header"]["from"] == "pub"
        assert msg["payload"] == {"cue": "blackout"}

    def test_retained_replaced_on_republish(self):
        pub = self._joined_client("pub")
        self._publish(pub, "lights", {"cue": "first"}, retain=True)
        self._publish(pub, "lights", {"cue": "second"}, retain=True)

        sub = self._joined_client("sub")
        self._drain(sub)
        self._subscribe(sub, "lights")
        self._next(sub)  # subscribe response
        assert self._next(sub)["payload"] == {"cue": "second"}

    def test_retained_null_payload_clears(self):
        pub = self._joined_client("pub")
        self._publish(pub, "lights", {"cue": "blackout"}, retain=True)
        self._publish(pub, "lights", None, retain=True)  # clear

        sub = self._joined_client("sub")
        self._drain(sub)
        self._subscribe(sub, "lights")
        self._next(sub)  # subscribe response
        # No retained message — the next frame is topic/peers.
        assert self._next(sub)["header"]["method"] == "peers"

    def test_live_message_never_retained(self):
        sub = self._joined_client("sub")
        self._subscribe(sub, "lights")
        self._drain(sub)

        pub = self._joined_client("pub")
        self._drain(sub)  # connected event for pub
        self._publish(pub, "lights", {"cue": "go"}, retain=True)

        msg = self._next(sub)
        assert msg["header"]["method"] == "message"
        assert "retained" not in msg["header"]

    # --- Join snapshot (§6.5) ---

    def _set_presence(self, client: Client, payload: dict) -> None:
        self.hub.handler.dispatch(
            client, make_frame("presence", "set", session="room1", payload=payload)
        )

    def _set(self, client: Client, key: str, scope: str, value) -> None:
        self.hub.handler.dispatch(
            client,
            make_frame(
                "state",
                "set",
                session="room1",
                payload={"key": key, "scope": scope, "op": "replace", "value": value},
            ),
        )

    def test_join_includes_peer_presence(self):
        a = self._joined_client("a")
        self._set_presence(a, {"x": 0.4, "y": 0.8})

        b = self._joined_client("b")
        resp = self._next(b)
        clients = {c["id"]: c for c in resp["payload"]["clients"]}
        assert clients["a"]["presence"] == {"x": 0.4, "y": 0.8}
        # The joining client set no presence, so its entry omits the field.
        assert "presence" not in clients["b"]

    def test_join_values_snapshot(self):
        a = self._joined_client("a")
        self._set(a, "score", "session", {"home": 1})

        b = self._joined_client("b", snapshot="values")
        entries = self._next(b)["payload"]["snapshot"]["state"]
        assert entries == [{"key": "score", "version": 1, "value": {"home": 1}}]

    def test_join_manifest_snapshot(self):
        a = self._joined_client("a")
        self._set(a, "score", "session", {"home": 1})

        b = self._joined_client("b", snapshot="manifest")
        entries = self._next(b)["payload"]["snapshot"]["state"]
        assert entries == [{"key": "score", "version": 1}]

    def test_join_snapshot_excludes_self_scope(self):
        a = self._joined_client("a")
        self._set(a, "secret", "self", {"hidden": True})
        self._set(a, "shared", "session", {"open": True})

        b = self._joined_client("b", snapshot="values")
        entries = self._next(b)["payload"]["snapshot"]["state"]
        assert [e["key"] for e in entries] == ["shared"]

    def test_join_omits_snapshot_by_default(self):
        a = self._joined_client("a")
        assert "snapshot" not in self._next(a)["payload"]
