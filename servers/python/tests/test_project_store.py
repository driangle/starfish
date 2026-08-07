from starfish_server.project_store import (
    InMemoryProjectStore,
    default_policy,
    find_policy,
)


class TestInMemoryProjectStore:
    def setup_method(self):
        self.store = InMemoryProjectStore()

    def test_create_normalizes_defaults(self):
        project = self.store.create({"id": "studio-42", "displayName": "Studio 42"})
        assert project is not None
        assert project.id == "studio-42"
        assert project.display_name == "Studio 42"
        assert project.lockdown is False
        assert project.keys == []
        assert project.policies == []

    def test_create_parses_policies(self):
        project = self.store.create(
            {
                "id": "p",
                "policies": [
                    {"name": "duos", "mode": "auto", "groupSize": 2, "default": True}
                ],
            }
        )
        assert project is not None
        assert len(project.policies) == 1
        assert project.policies[0].name == "duos"
        assert project.policies[0].group_size == 2
        assert project.policies[0].default is True

    def test_reserved_default_id_rejected(self):
        assert self.store.create({"id": "default"}) is None

    def test_duplicate_id_rejected(self):
        assert self.store.create({"id": "dup"}) is not None
        assert self.store.create({"id": "dup"}) is None

    def test_get_and_list(self):
        self.store.create({"id": "a"})
        self.store.create({"id": "b"})
        assert self.store.get("a") is not None
        assert self.store.get("missing") is None
        assert {p.id for p in self.store.list()} == {"a", "b"}

    def test_update_replaces_fields_keeps_id(self):
        self.store.create({"id": "a", "lockdown": False})
        updated = self.store.update("a", {"lockdown": True})
        assert updated is not None
        assert updated.id == "a"
        assert updated.lockdown is True

    def test_update_missing_returns_none(self):
        assert self.store.update("nope", {"lockdown": True}) is None

    def test_delete(self):
        self.store.create({"id": "a"})
        assert self.store.delete("a") is True
        assert self.store.delete("a") is False
        assert self.store.get("a") is None

    def test_find_by_key(self):
        self.store.create(
            {
                "id": "keyed",
                "keys": [{"type": "shared-secret", "secret": "s3cr3t"}],
            }
        )
        match = self.store.find_by_key({"type": "shared-secret", "secret": "s3cr3t"})
        assert match is not None and match.id == "keyed"
        # Extra fields on the presented auth are allowed; declared fields must match.
        assert (
            self.store.find_by_key({"type": "shared-secret", "secret": "wrong"}) is None
        )
        assert self.store.find_by_key(None) is None


class TestPolicyLookup:
    def setup_method(self):
        self.store = InMemoryProjectStore()
        self.project = self.store.create(
            {
                "id": "p",
                "policies": [
                    {"name": "duos", "mode": "auto", "groupSize": 2, "default": True},
                    {"name": "trios", "mode": "auto", "groupSize": 3},
                ],
            }
        )

    def test_default_policy(self):
        policy = default_policy(self.project)
        assert policy is not None and policy.name == "duos"

    def test_find_policy_by_name(self):
        assert find_policy(self.project, "trios").group_size == 3
        assert find_policy(self.project, "missing") is None

    def test_no_default_policy(self):
        project = self.store.create(
            {
                "id": "q",
                "policies": [{"name": "solo", "mode": "auto", "groupSize": 1}],
            }
        )
        assert default_policy(project) is None
