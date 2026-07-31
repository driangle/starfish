package starfish

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
)

// Control-plane HTTP REST API (protocol spec §26).
//
// A separate, out-of-band service — distinct from the /starfish data plane —
// through which developers provision Projects ahead of time. Guarded by a
// management (admin) key presented as Authorization: Bearer <mgmt-key> (§26.2).
// This module owns only the /admin/projects CRUD envelope; the durable state
// lives in the ProjectStore.

const projectsPath = "/admin/projects"

// ServeAdmin routes and serves one /admin request. The caller has already
// checked that a management key is configured.
func ServeAdmin(w http.ResponseWriter, r *http.Request, store ProjectStore, managementKey string) {
	if !adminAuthorized(r, managementKey) {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	path := r.URL.Path

	if path == projectsPath {
		switch r.Method {
		case http.MethodPost:
			createProject(w, r, store)
		case http.MethodGet:
			writeJSON(w, http.StatusOK, store.List())
		default:
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
		}
		return
	}

	if strings.HasPrefix(path, projectsPath+"/") {
		id := strings.TrimPrefix(path, projectsPath+"/")
		if id == "" || strings.Contains(id, "/") {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "not_found"})
			return
		}
		switch r.Method {
		case http.MethodGet:
			readProject(w, store, id)
		case http.MethodPatch:
			updateProject(w, r, store, id)
		case http.MethodDelete:
			deleteProject(w, store, id)
		default:
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
		}
		return
	}

	writeJSON(w, http.StatusNotFound, map[string]string{"error": "not_found"})
}

func createProject(w http.ResponseWriter, r *http.Request, store ProjectStore) {
	body, ok := readBody(w, r)
	if !ok {
		return
	}

	var input ProjectInput
	if err := json.Unmarshal(body, &input); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
		return
	}
	// A valid Project input needs at least a non-empty string id.
	if input.ID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_body"})
		return
	}

	result := store.Create(input)
	if !result.OK {
		// A reserved id ("default") is a bad request; a taken id is a conflict.
		if result.Reason == CreateReserved {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "reserved_id"})
		} else {
			writeJSON(w, http.StatusConflict, map[string]string{"error": "conflict"})
		}
		return
	}
	writeJSON(w, http.StatusCreated, result.Project)
}

func readProject(w http.ResponseWriter, store ProjectStore, id string) {
	project := store.Get(id)
	if project == nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not_found"})
		return
	}
	writeJSON(w, http.StatusOK, project)
}

func updateProject(w http.ResponseWriter, r *http.Request, store ProjectStore, id string) {
	body, ok := readBody(w, r)
	if !ok {
		return
	}

	var patch ProjectPatch
	if err := json.Unmarshal(body, &patch); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
		return
	}

	updated := store.Update(id, patch)
	if updated == nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not_found"})
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func deleteProject(w http.ResponseWriter, store ProjectStore, id string) {
	if !store.Delete(id) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not_found"})
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func adminAuthorized(r *http.Request, managementKey string) bool {
	header := r.Header.Get("Authorization")
	const prefix = "Bearer "
	if !strings.HasPrefix(header, prefix) {
		return false
	}
	return strings.TrimPrefix(header, prefix) == managementKey
}

// readBody reads and returns the request body, writing a 400 and returning
// false on a read error. An empty body is allowed (returns empty bytes).
func readBody(w http.ResponseWriter, r *http.Request) ([]byte, bool) {
	body, err := io.ReadAll(r.Body)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "read_error"})
		return nil, false
	}
	return body, true
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	data, err := json.Marshal(body)
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write(data)
}
