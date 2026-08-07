import asyncio
import json

from helpers import MockWebSocket, make_frame

from starfish_server.auth import (
    ERR_AUTH_FAILED,
    ERR_AUTH_REQUIRED,
    AuthResult,
    TokenAuthenticator,
)
from starfish_server.client import Client
from starfish_server.config import StarfishConfig
from starfish_server.server import StarfishServer


class TestHandlerConnection:
    def setup_method(self):
        self.hub = StarfishServer(StarfishConfig(port=0))
        self.ws = MockWebSocket()
        self.client = Client(self.hub, self.ws)  # type: ignore

    def test_fresh_hello(self):
        frame = make_frame("client", "hello", payload={"versions": [1]})
        self.hub.handler.dispatch(self.client, frame)

        assert self.client.authenticated is True
        assert self.client.id.startswith("client_")
        assert self.client.id in [c.id for c in self.hub.get_clients()]

        # Check welcome was queued
        assert self.client._send_queue.qsize() == 1
        msg = json.loads(self.client._send_queue.get_nowait())
        assert msg["header"]["resource"] == "client"
        assert msg["header"]["method"] == "welcome"
        assert msg["header"]["kind"] == "response"
        assert msg["payload"]["status"] == "ok"
        assert msg["payload"]["version"] == 1
        assert msg["payload"]["clientId"] == self.client.id
        assert "resumeToken" in msg["payload"]
        # Advertises retained-topic support and no message history (§3.1, §8.4).
        assert msg["payload"]["topics"] == {"retain": True, "history": None}
        # No validator configured ⇒ advertises auth as not required (§3.4.2).
        assert msg["payload"]["auth"] == {"required": False}

    def test_hello_with_client_info(self):
        frame = make_frame(
            "client",
            "hello",
            payload={
                "versions": [1],
                "client": {
                    "name": "test-client",
                    "role": "visuals",
                    "meta": {"color": "red"},
                },
                "capabilities": {"rtc": True},
            },
        )
        self.hub.handler.dispatch(self.client, frame)

        assert self.client.name == "test-client"
        assert self.client.role == "visuals"
        assert self.client.meta == {"color": "red"}
        assert self.client.rtc_capable is True

    def test_hello_unsupported_version(self):
        frame = make_frame("client", "hello", payload={"versions": [99]})
        self.hub.handler.dispatch(self.client, frame)

        assert self.client.authenticated is False
        assert self.client._send_queue.qsize() == 1
        msg = json.loads(self.client._send_queue.get_nowait())
        assert msg["payload"]["error"]["code"] == "protocol.unsupported_version"

    def test_hello_empty_versions(self):
        # A client that offers no versions (e.g. a resume hello) is accepted at
        # the default supported version for backwards compatibility.
        frame = make_frame("client", "hello", payload={"versions": []})
        self.hub.handler.dispatch(self.client, frame)

        assert self.client.authenticated is True
        msg = json.loads(self.client._send_queue.get_nowait())
        assert msg["header"]["method"] == "welcome"
        assert msg["payload"]["version"] == 1

    def test_resume_success(self):
        # First do a fresh hello
        frame = make_frame("client", "hello", payload={"versions": [1]})
        self.hub.handler.dispatch(self.client, frame)
        msg = json.loads(self.client._send_queue.get_nowait())
        token = msg["payload"]["resumeToken"]
        original_id = self.client.id

        # Simulate disconnect - store resume
        self.hub.resumes.store(self.client)
        self.hub.remove_client(self.client)

        # New connection resumes with the token
        ws2 = MockWebSocket()
        client2 = Client(self.hub, ws2)  # type: ignore
        frame2 = make_frame(
            "client", "hello", payload={"versions": [1], "resumeToken": token}
        )
        self.hub.handler.dispatch(client2, frame2)

        assert client2.authenticated is True
        assert client2.id == original_id
        msg2 = json.loads(client2._send_queue.get_nowait())
        assert msg2["payload"]["resumed"] is True
        assert msg2["payload"]["clientId"] == original_id

    def test_resume_invalid_token(self):
        frame = make_frame(
            "client", "hello", payload={"versions": [1], "resumeToken": "rt_invalid"}
        )
        self.hub.handler.dispatch(self.client, frame)

        # Should fall through to fresh hello
        assert self.client.authenticated is True
        msg = json.loads(self.client._send_queue.get_nowait())
        assert msg["payload"].get("resumed") is not True


class TestHelloAuthValidation:
    """Fresh-hello auth validation against a configured authenticator (§3.4)."""

    def setup_method(self):
        self.hub = StarfishServer(
            StarfishConfig(port=0, authenticator=TokenAuthenticator("s3cret"))
        )
        self.ws = MockWebSocket()
        self.client = Client(self.hub, self.ws)  # type: ignore

    def _hello(self, auth=None):
        payload = {"versions": [1]}
        if auth is not None:
            payload["auth"] = auth
        frame = make_frame("client", "hello", payload=payload)
        self.hub.handler.dispatch(self.client, frame)
        return json.loads(self.client._send_queue.get_nowait())

    def test_rejects_missing_credentials(self):
        msg = self._hello(auth=None)
        assert self.client.authenticated is False
        assert self.client.id == ""
        assert self.hub.get_clients() == []
        assert msg["header"]["resource"] == "client"
        assert msg["header"]["method"] == "welcome"
        assert msg["payload"]["status"] == "error"
        assert msg["payload"]["error"]["code"] == ERR_AUTH_REQUIRED
        assert msg["payload"]["error"]["retry"] is False

    def test_rejects_none_scheme(self):
        msg = self._hello(auth={"type": "none"})
        assert self.client.authenticated is False
        assert msg["payload"]["error"]["code"] == ERR_AUTH_REQUIRED

    def test_rejects_wrong_token(self):
        msg = self._hello(auth={"type": "token", "token": "wrong"})
        assert self.client.authenticated is False
        assert self.hub.get_clients() == []
        assert msg["payload"]["error"]["code"] == ERR_AUTH_FAILED

    def test_accepts_correct_token(self):
        msg = self._hello(auth={"type": "token", "token": "s3cret"})
        assert self.client.authenticated is True
        assert self.client.id.startswith("client_")
        assert self.client.id in [c.id for c in self.hub.get_clients()]
        assert msg["payload"]["status"] == "ok"
        assert msg["payload"]["auth"] == {"required": True}

    async def test_async_authenticator(self):
        class AsyncTokenAuthenticator:
            required = True

            async def authenticate(self, request):
                await asyncio.sleep(0)
                token = (request.auth or {}).get("token")
                if token == "async-ok":
                    return AuthResult(ok=True, project=request.project)
                return AuthResult(ok=False, code=ERR_AUTH_FAILED)

        hub = StarfishServer(
            StarfishConfig(port=0, authenticator=AsyncTokenAuthenticator())
        )
        client = Client(hub, MockWebSocket())  # type: ignore

        frame = make_frame(
            "client",
            "hello",
            payload={
                "versions": [1],
                "auth": {"type": "token", "token": "async-ok"},
            },
        )
        hub.handler.dispatch(client, frame)

        # dispatch stays synchronous; the auth step completes on a scheduled task.
        assert client.authenticated is False
        pending = [t for t in asyncio.all_tasks() if t is not asyncio.current_task()]
        await asyncio.gather(*pending)

        assert client.authenticated is True
        msg = json.loads(client._send_queue.get_nowait())
        assert msg["payload"]["status"] == "ok"
        assert msg["payload"]["auth"] == {"required": True}


class TestTokenAuthenticator:
    """Unit tests for the secure-by-default token validator (§3.4.5)."""

    def _req(self, auth):
        from starfish_server.auth import AuthRequest

        return AuthRequest(project="default", auth=auth)

    def test_missing_auth_is_required(self):
        result = TokenAuthenticator("expected").authenticate(self._req(None))
        assert result.ok is False
        assert result.code == ERR_AUTH_REQUIRED

    def test_none_scheme_is_required(self):
        result = TokenAuthenticator("expected").authenticate(
            self._req({"type": "none"})
        )
        assert result.ok is False
        assert result.code == ERR_AUTH_REQUIRED

    def test_wrong_token_fails(self):
        result = TokenAuthenticator("expected").authenticate(
            self._req({"type": "token", "token": "nope"})
        )
        assert result.ok is False
        assert result.code == ERR_AUTH_FAILED

    def test_non_string_token_fails(self):
        result = TokenAuthenticator("expected").authenticate(
            self._req({"type": "token", "token": 123})
        )
        assert result.ok is False
        assert result.code == ERR_AUTH_FAILED

    def test_correct_token_succeeds(self):
        result = TokenAuthenticator("expected").authenticate(
            self._req({"type": "token", "token": "expected"})
        )
        assert result.ok is True
        assert result.project == "default"

    def test_required_flag(self):
        assert TokenAuthenticator("x").required is True
