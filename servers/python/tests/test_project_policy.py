import json

from helpers import MockWebSocket, make_frame

from starfish_server.client import Client
from starfish_server.config import StarfishConfig
from starfish_server.server import StarfishServer


class TestProjectResolution:
    def setup_method(self):
        self.hub = StarfishServer(StarfishConfig(port=0))

    def _hello(self, payload):
        ws = MockWebSocket()
        client = Client(self.hub, ws)  # type: ignore
        self.hub.handler.dispatch(
            client, make_frame("client", "hello", payload=payload)
        )
        msg = json.loads(client._send_queue.get_nowait())
        return client, msg

    def test_default_project_when_omitted(self):
        client, msg = self._hello({"versions": [1]})
        assert client.project == "default"
        assert msg["payload"]["project"] == "default"
        assert client.project_config is None  # implicit

    def test_declared_project_honored(self):
        client, msg = self._hello({"versions": [1], "project": "studio-42"})
        assert client.project == "studio-42"
        assert msg["payload"]["project"] == "studio-42"
        assert client.project_config is None  # unprovisioned → implicit

    def test_declared_project_is_declared_when_provisioned(self):
        self.hub.store.create({"id": "studio-42", "lockdown": True})
        client, msg = self._hello({"versions": [1], "project": "studio-42"})
        assert client.project == "studio-42"
        assert client.project_config is not None
        assert client.project_config.lockdown is True

    def test_credential_binding_overrides_declared(self):
        self.hub.store.create(
            {
                "id": "keyed",
                "keys": [{"type": "shared-secret", "secret": "s3cr3t"}],
            }
        )
        # No declared project, but the credential binds to "keyed".
        client, msg = self._hello(
            {
                "versions": [1],
                "auth": {"type": "shared-secret", "secret": "s3cr3t"},
            }
        )
        assert client.project == "keyed"
        assert msg["payload"]["project"] == "keyed"

    def test_credential_mismatch_is_forbidden(self):
        self.hub.store.create(
            {
                "id": "keyed",
                "keys": [{"type": "shared-secret", "secret": "s3cr3t"}],
            }
        )
        client, msg = self._hello(
            {
                "versions": [1],
                "project": "other",  # explicit, and different from the bound project
                "auth": {"type": "shared-secret", "secret": "s3cr3t"},
            }
        )
        assert msg["payload"]["error"]["code"] == "project.forbidden"
        assert client.authenticated is False


class TestPolicyMatchmaking:
    def setup_method(self):
        self.hub = StarfishServer(StarfishConfig(port=0))
        self.hub.store.create(
            {
                "id": "studio-42",
                "policies": [
                    {"name": "duos", "mode": "auto", "groupSize": 2, "default": True},
                    {"name": "trios", "mode": "auto", "groupSize": 3},
                ],
            }
        )

    def _client(self, client_id, project="studio-42"):
        ws = MockWebSocket()
        c = Client(self.hub, ws)  # type: ignore
        c.id = client_id
        c.authenticated = True
        c.project = project
        c.project_config = self.hub.store.get(project)
        self.hub.register_client(c)
        return c

    def test_default_policy_used_when_none_named(self):
        c = self._client("c1")
        self.hub.handler.dispatch(c, make_frame("pool", "enter", payload={}))
        msg = json.loads(c._send_queue.get_nowait())
        assert msg["payload"]["status"] == "ok"
        assert msg["payload"]["pool"] == "duos"
        assert msg["payload"]["groupSize"] == 2

    def test_named_policy(self):
        c = self._client("c1")
        self.hub.handler.dispatch(
            c, make_frame("pool", "enter", payload={"policy": "trios"})
        )
        msg = json.loads(c._send_queue.get_nowait())
        assert msg["payload"]["pool"] == "trios"
        assert msg["payload"]["groupSize"] == 3

    def test_unknown_policy_not_found(self):
        c = self._client("c1")
        self.hub.handler.dispatch(
            c, make_frame("pool", "enter", payload={"policy": "nope"})
        )
        msg = json.loads(c._send_queue.get_nowait())
        assert msg["payload"]["error"]["code"] == "pool.policy_not_found"

    def test_policy_required_when_no_default(self):
        self.hub.store.create(
            {
                "id": "no-default",
                "policies": [{"name": "solo", "mode": "auto", "groupSize": 1}],
            }
        )
        c = self._client("c1", project="no-default")
        self.hub.handler.dispatch(c, make_frame("pool", "enter", payload={}))
        msg = json.loads(c._send_queue.get_nowait())
        assert msg["payload"]["error"]["code"] == "pool.policy_required"

    def test_implicit_project_policy_required(self):
        # An implicit Project has no policies; a policy-form enter is "required".
        c = self._client("c1", project="implicit")
        assert c.project_config is None
        self.hub.handler.dispatch(c, make_frame("pool", "enter", payload={}))
        msg = json.loads(c._send_queue.get_nowait())
        assert msg["payload"]["error"]["code"] == "pool.policy_required"

    def test_policy_auto_match_mints_session(self):
        c1 = self._client("c1")
        c2 = self._client("c2")
        self.hub.handler.dispatch(
            c1, make_frame("pool", "enter", payload={"policy": "duos"})
        )
        c1._send_queue.get_nowait()  # entered
        self.hub.handler.dispatch(
            c2, make_frame("pool", "enter", payload={"policy": "duos"})
        )
        c2._send_queue.get_nowait()  # entered

        matched = json.loads(c1._send_queue.get_nowait())
        assert matched["header"]["method"] == "matched"
        assert matched["payload"]["pool"] == "duos"
        assert "session" in matched["payload"]


class TestProjectIsolation:
    """§3.5.4: session/pool names resolve within a Project, never globally."""

    def setup_method(self):
        self.hub = StarfishServer(StarfishConfig(port=0))

    def _client(self, client_id, project):
        ws = MockWebSocket()
        c = Client(self.hub, ws)  # type: ignore
        c.id = client_id
        c.authenticated = True
        c.project = project
        self.hub.register_client(c)
        return c

    def test_same_pool_name_different_projects_do_not_match(self):
        a = self._client("a", "proj-a")
        b = self._client("b", "proj-b")

        for c in (a, b):
            self.hub.handler.dispatch(
                c,
                make_frame(
                    "pool",
                    "enter",
                    payload={"pool": "lobby", "create": True, "groupSize": 2},
                ),
            )
            c._send_queue.get_nowait()  # entered

        # Distinct pools under distinct Projects — no cross-Project auto-match.
        assert a._send_queue.empty()
        assert b._send_queue.empty()
        assert self.hub.get_pool("lobby", "proj-a") is not self.hub.get_pool(
            "lobby", "proj-b"
        )

    def test_same_session_name_different_projects_are_distinct(self):
        a = self._client("a", "proj-a")
        b = self._client("b", "proj-b")

        for c in (a, b):
            self.hub.handler.dispatch(
                c,
                make_frame(
                    "session", "join", payload={"create": True}, session="lobby"
                ),
            )

        sess_a = self.hub.get_session("lobby", "proj-a")
        sess_b = self.hub.get_session("lobby", "proj-b")
        assert sess_a is not None and sess_b is not None and sess_a is not sess_b
        assert sess_a.has_client("a") and not sess_a.has_client("b")


class TestLockdown:
    def setup_method(self):
        self.hub = StarfishServer(StarfishConfig(port=0))
        self.hub.store.create(
            {
                "id": "locked",
                "lockdown": True,
                "policies": [
                    {"name": "duos", "mode": "auto", "groupSize": 2, "default": True}
                ],
            }
        )

    def _client(self, client_id, project="locked"):
        ws = MockWebSocket()
        c = Client(self.hub, ws)  # type: ignore
        c.id = client_id
        c.authenticated = True
        c.project = project
        c.project_config = self.hub.store.get(project)
        self.hub.register_client(c)
        return c

    def test_ad_hoc_pool_rejected(self):
        c = self._client("c1")
        self.hub.handler.dispatch(
            c, make_frame("pool", "enter", payload={"pool": "adhoc", "create": True})
        )
        msg = json.loads(c._send_queue.get_nowait())
        assert msg["payload"]["error"]["code"] == "project.lockdown"

    def test_ad_hoc_session_create_rejected(self):
        c = self._client("c1")
        self.hub.handler.dispatch(
            c, make_frame("session", "join", payload={"create": True}, session="adhoc")
        )
        msg = json.loads(c._send_queue.get_nowait())
        assert msg["payload"]["error"]["code"] == "project.lockdown"

    def test_policy_form_still_allowed(self):
        c = self._client("c1")
        self.hub.handler.dispatch(
            c, make_frame("pool", "enter", payload={"policy": "duos"})
        )
        msg = json.loads(c._send_queue.get_nowait())
        assert msg["payload"]["status"] == "ok"
        assert msg["payload"]["pool"] == "duos"

    def test_non_lockdown_declared_project_allows_ad_hoc(self):
        self.hub.store.create({"id": "open-declared", "lockdown": False})
        c = self._client("c1", project="open-declared")
        self.hub.handler.dispatch(
            c, make_frame("pool", "enter", payload={"pool": "adhoc", "create": True})
        )
        msg = json.loads(c._send_queue.get_nowait())
        assert msg["payload"]["status"] == "ok"
        assert msg["payload"]["pool"] == "adhoc"
