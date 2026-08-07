package bridgetest

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"testing"
	"time"
)

// AdminEnv is the control-plane connection info the integration runner surfaces
// to the test process: the /admin base URL and the management key that guards it
// (§26.2). The runner only sets these for a control-plane-enabled server, so the
// policy suite skips cleanly when they are absent.
type AdminEnv struct {
	BaseURL string // e.g. http://localhost:PORT
	Key     string
}

// RequireAdmin returns the control-plane env, skipping the test when the runner
// did not start a control-plane-enabled server (no management key).
func RequireAdmin(t *testing.T) AdminEnv {
	t.Helper()
	base := os.Getenv("STARFISH_ADMIN_URL")
	key := os.Getenv("STARFISH_MGMT_KEY")
	if base == "" || key == "" {
		t.Skip("STARFISH_ADMIN_URL / STARFISH_MGMT_KEY not set; skipping policy bridge integration test")
	}
	return AdminEnv{BaseURL: base, Key: key}
}

// ProvisionPairProject declares a Project through the control-plane admin API
// (§26.1) with one default auto policy of the given group size, and registers its
// teardown. Two clients that enter this policy are matched into one server-minted
// session — the setup the bridge's --policy path needs. It fails the test on any
// non-201 response.
func ProvisionPairProject(t *testing.T, env AdminEnv, project, policy string, groupSize int) {
	t.Helper()
	body := map[string]any{
		"id":          project,
		"displayName": "bridge policy integration",
		"policies": []map[string]any{
			{"name": policy, "mode": "auto", "groupSize": groupSize, "default": true},
		},
	}
	resp := adminDo(t, env, http.MethodPost, "/admin/projects", body)
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("provision project %q: POST /admin/projects = %d, want 201", project, resp.StatusCode)
	}
	t.Cleanup(func() {
		resp := adminDo(t, env, http.MethodDelete, "/admin/projects/"+project, nil)
		resp.Body.Close()
	})
}

// adminDo issues an authorized JSON request to the control plane.
func adminDo(t *testing.T, env AdminEnv, method, path string, body any) *http.Response {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode admin body: %v", err)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, env.BaseURL+path, &buf)
	if err != nil {
		t.Fatalf("new admin request: %v", err)
	}
	req.Header.Set("Authorization", "Bearer "+env.Key)
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("admin request %s %s: %v", method, path, err)
	}
	return resp
}
