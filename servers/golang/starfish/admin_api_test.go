package starfish_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/driangle/starfish/servers/golang/starfish"
)

const testMgmtKey = "mgmt-secret"

// newAdminEnv builds a test env whose server exposes the control plane guarded
// by testMgmtKey.
func newAdminEnv(t *testing.T) *testEnv {
	t.Helper()
	config := starfish.DefaultConfig()
	config.HeartbeatInterval = 5 * time.Second
	config.HeartbeatTimeout = 10 * time.Second
	config.ResumeTimeout = 500 * time.Millisecond
	config.ManagementKey = testMgmtKey
	hub := starfish.NewServer(config)
	server := httptest.NewServer(hub)
	t.Cleanup(func() { server.Close() })
	return &testEnv{hub: hub, server: server}
}

// adminReq issues an authorized (unless bearer is empty) JSON request to the
// control plane and returns the response.
func adminReq(t *testing.T, env *testEnv, method, path, bearer string, body any) *http.Response {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode body: %v", err)
		}
	}
	req, err := http.NewRequest(method, env.server.URL+path, &buf)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("do request: %v", err)
	}
	t.Cleanup(func() { resp.Body.Close() })
	return resp
}

func decodeProject(t *testing.T, resp *http.Response) starfish.ProjectConfig {
	t.Helper()
	var p starfish.ProjectConfig
	if err := json.NewDecoder(resp.Body).Decode(&p); err != nil {
		t.Fatalf("decode project: %v", err)
	}
	return p
}

func TestAdminRequiresManagementKey(t *testing.T) {
	env := newAdminEnv(t)

	resp := adminReq(t, env, http.MethodGet, "/admin/projects", "", nil)
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("missing key should be 401, got %d", resp.StatusCode)
	}

	resp = adminReq(t, env, http.MethodGet, "/admin/projects", "wrong", nil)
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("bad key should be 401, got %d", resp.StatusCode)
	}
}

func TestAdminControlPlaneDisabledWithoutKey(t *testing.T) {
	// Without a management key the /admin path is not mounted; it falls through
	// to the data plane (a WebSocket handler), which rejects a plain GET.
	env := newTestEnv(t)
	resp := adminReq(t, env, http.MethodGet, "/admin/projects", testMgmtKey, nil)
	if resp.StatusCode == http.StatusOK {
		t.Fatal("control plane should not serve projects when no management key is set")
	}
}

func TestAdminCreateReadListPatchDelete(t *testing.T) {
	env := newAdminEnv(t)

	// Create
	resp := adminReq(t, env, http.MethodPost, "/admin/projects", testMgmtKey, map[string]any{
		"id":          "studio-42",
		"displayName": "Studio 42",
		"policies": []map[string]any{
			{"name": "duos", "mode": "auto", "groupSize": 2, "default": true},
		},
	})
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create should be 201, got %d", resp.StatusCode)
	}
	created := decodeProject(t, resp)
	if created.ID != "studio-42" || len(created.Policies) != 1 {
		t.Fatalf("unexpected created project: %#v", created)
	}

	// Read
	resp = adminReq(t, env, http.MethodGet, "/admin/projects/studio-42", testMgmtKey, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("read should be 200, got %d", resp.StatusCode)
	}

	// List
	resp = adminReq(t, env, http.MethodGet, "/admin/projects", testMgmtKey, nil)
	var list []starfish.ProjectConfig
	if err := json.NewDecoder(resp.Body).Decode(&list); err != nil {
		t.Fatalf("decode list: %v", err)
	}
	if len(list) != 1 {
		t.Fatalf("expected 1 project listed, got %d", len(list))
	}

	// Patch
	resp = adminReq(t, env, http.MethodPatch, "/admin/projects/studio-42", testMgmtKey, map[string]any{
		"lockdown": true,
	})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("patch should be 200, got %d", resp.StatusCode)
	}
	if patched := decodeProject(t, resp); !patched.Lockdown {
		t.Fatalf("expected lockdown patched true, got %#v", patched)
	}

	// Delete
	resp = adminReq(t, env, http.MethodDelete, "/admin/projects/studio-42", testMgmtKey, nil)
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("delete should be 204, got %d", resp.StatusCode)
	}
	resp = adminReq(t, env, http.MethodGet, "/admin/projects/studio-42", testMgmtKey, nil)
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("read after delete should be 404, got %d", resp.StatusCode)
	}
}

func TestAdminCreateConflictAndReserved(t *testing.T) {
	env := newAdminEnv(t)

	adminReq(t, env, http.MethodPost, "/admin/projects", testMgmtKey, map[string]any{"id": "dup"})
	resp := adminReq(t, env, http.MethodPost, "/admin/projects", testMgmtKey, map[string]any{"id": "dup"})
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("duplicate id should be 409, got %d", resp.StatusCode)
	}

	resp = adminReq(t, env, http.MethodPost, "/admin/projects", testMgmtKey, map[string]any{"id": "default"})
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("reserved id should be 400, got %d", resp.StatusCode)
	}
}

func TestAdminUnknownProject404(t *testing.T) {
	env := newAdminEnv(t)
	resp := adminReq(t, env, http.MethodGet, "/admin/projects/nope", testMgmtKey, nil)
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("unknown project read should be 404, got %d", resp.StatusCode)
	}
	resp = adminReq(t, env, http.MethodPatch, "/admin/projects/nope", testMgmtKey, map[string]any{"lockdown": true})
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("unknown project patch should be 404, got %d", resp.StatusCode)
	}
}
