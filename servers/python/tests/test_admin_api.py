from starfish_server.admin_api import handle_admin_request
from starfish_server.project_store import InMemoryProjectStore

MGMT_KEY = "test-mgmt-key"


def call(store, method, path, key=MGMT_KEY, body=None):
    auth = f"Bearer {key}" if key is not None else None
    return handle_admin_request(store, MGMT_KEY, method, path, auth, body)


class TestAdminApi:
    def setup_method(self):
        self.store = InMemoryProjectStore()

    def test_rejects_missing_or_wrong_key(self):
        assert call(self.store, "GET", "/admin/projects", key=None).status == 401
        assert call(self.store, "GET", "/admin/projects", key="wrong").status == 401

    def test_create_returns_201(self):
        res = call(
            self.store,
            "POST",
            "/admin/projects",
            body={
                "id": "studio-42",
                "displayName": "Studio 42",
                "policies": [
                    {"name": "duos", "mode": "auto", "groupSize": 2, "default": True}
                ],
            },
        )
        assert res.status == 201
        assert res.body["id"] == "studio-42"
        assert res.body["lockdown"] is False
        assert res.body["keys"] == []
        assert len(res.body["policies"]) == 1

    def test_reserved_id_returns_400(self):
        assert (
            call(self.store, "POST", "/admin/projects", body={"id": "default"}).status
            == 400
        )

    def test_missing_id_returns_400(self):
        assert (
            call(
                self.store, "POST", "/admin/projects", body={"displayName": "x"}
            ).status
            == 400
        )

    def test_duplicate_id_returns_409(self):
        call(self.store, "POST", "/admin/projects", body={"id": "dup"})
        assert (
            call(self.store, "POST", "/admin/projects", body={"id": "dup"}).status
            == 409
        )

    def test_read_list_update_delete(self):
        call(self.store, "POST", "/admin/projects", body={"id": "studio-42"})

        read = call(self.store, "GET", "/admin/projects/studio-42")
        assert read.status == 200 and read.body["id"] == "studio-42"

        listed = call(self.store, "GET", "/admin/projects")
        assert listed.status == 200
        assert "studio-42" in [p["id"] for p in listed.body]

        patched = call(
            self.store, "PATCH", "/admin/projects/studio-42", body={"lockdown": True}
        )
        assert patched.status == 200 and patched.body["lockdown"] is True

        deleted = call(self.store, "DELETE", "/admin/projects/studio-42")
        assert deleted.status == 204 and deleted.body is None
        assert call(self.store, "GET", "/admin/projects/studio-42").status == 404

    def test_unknown_id_returns_404(self):
        assert call(self.store, "GET", "/admin/projects/missing").status == 404
        assert (
            call(self.store, "PATCH", "/admin/projects/missing", body={}).status == 404
        )
        assert call(self.store, "DELETE", "/admin/projects/missing").status == 404

    def test_unknown_path_returns_404(self):
        assert call(self.store, "GET", "/admin/other").status == 404
