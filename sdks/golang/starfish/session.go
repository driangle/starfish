package starfish

import (
	"context"
	"sync"
	"time"
)

// SnapshotStateMode selects the shared-state snapshot returned on join (§6.5).
// SnapshotNone (the default) omits the state snapshot; SnapshotManifest returns
// {key, version} per session-scoped key; SnapshotValues returns the full
// current state inline.
type SnapshotStateMode string

const (
	SnapshotNone     SnapshotStateMode = "none"
	SnapshotManifest SnapshotStateMode = "manifest"
	SnapshotValues   SnapshotStateMode = "values"
)

// SnapshotOptions requests an opt-in join-time state snapshot (§6.5).
type SnapshotOptions struct {
	// State selects the shared-state snapshot mode. The zero value ("") is sent as
	// "none". Peer presence is always returned on the client list regardless.
	State SnapshotStateMode
}

// JoinSnapshotEntry is one session-scoped key in the join snapshot (§6.5).
type JoinSnapshotEntry struct {
	Key     string
	Version int
	// Value is the current value. Present only for a SnapshotValues snapshot; nil
	// for a manifest entry, or for a values entry the server capped down to a
	// manifest entry (§6.5), which the client must fetch explicitly via Get.
	Value any
}

// JoinSnapshot is the join response's shared-state snapshot, present only when
// requested (§6.5).
type JoinSnapshot struct {
	State []JoinSnapshotEntry
}

// JoinOptions configures a session join request.
type JoinOptions struct {
	// Create the session if it doesn't exist (§6.2). Defaults to false
	// (join-only): the field is omitted from the payload unless set, which the
	// server treats as not-create. Set true for join-or-create.
	Create bool
	// Instance is the instantiation discriminator for the session name (§6.1).
	// It lets a stable session name be reused for distinct rooms over time.
	// Empty means the "default" instance.
	Instance string
	// Name is an optional display name advertised to peers for this client.
	Name string
	// Role is an optional application-defined role advertised to peers.
	Role string
	// Meta is optional opaque metadata advertised to peers on the client list.
	Meta map[string]any
	// Snapshot opts into a join-time state snapshot (§6.5). Nil omits it (no state
	// snapshot); peer presence comes back on the client list either way.
	Snapshot *SnapshotOptions
}

// JoinResult is the server's response to a session join.
type JoinResult struct {
	// ClientID is this client's server-assigned ID within the joined session.
	ClientID string
	// Clients is the roster of clients in the session at join time, including self
	// and each peer's current presence (§6.5).
	Clients []ClientInfo
	// Snapshot is the shared-state snapshot, present only when requested via
	// JoinOptions.Snapshot and returned by the server (§6.5).
	Snapshot *JoinSnapshot
}

// sessionManager handles session join/leave and client tracking.
type sessionManager struct {
	mu      sync.RWMutex
	conn    *connection
	idg     *idGenerator
	session string
	clients []ClientInfo
}

func newSessionManager(conn *connection, idg *idGenerator) *sessionManager {
	return &sessionManager{
		conn: conn,
		idg:  idg,
	}
}

// joinPayload builds the session.join request payload, including only the
// fields that are set. A missing instance defaults to "default" server-side (§6.1).
func joinPayload(opts *JoinOptions) map[string]any {
	payload := map[string]any{}
	if opts == nil {
		return payload
	}
	if opts.Create {
		payload["create"] = true
	}
	if opts.Instance != "" {
		payload["instance"] = opts.Instance
	}
	if opts.Name != "" {
		payload["name"] = opts.Name
	}
	if opts.Role != "" {
		payload["role"] = opts.Role
	}
	if opts.Meta != nil {
		payload["meta"] = opts.Meta
	}
	// Send snapshot only when the caller opts in; an omitted snapshot means no
	// state snapshot (§6.5, server default "none").
	if opts.Snapshot != nil {
		state := opts.Snapshot.State
		if state == "" {
			state = SnapshotNone
		}
		payload["snapshot"] = map[string]any{"state": string(state)}
	}
	return payload
}

// join sends a session.join request and returns the result.
func (s *sessionManager) join(ctx context.Context, session string, opts *JoinOptions) (*JoinResult, error) {
	ts := time.Now().UnixMilli()
	payload := joinPayload(opts)

	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       s.idg.Next("session"),
			Resource: "session",
			Method:   "join",
			Kind:     "request",
			Session:  session,
			Ts:       &ts,
		},
		Payload: payload,
	}

	reply, err := s.conn.sendAndWait(ctx, frame, 0)
	if err != nil {
		return nil, err
	}

	result := parseJoinResult(reply.Payload)

	s.mu.Lock()
	s.session = session
	s.clients = result.Clients
	s.mu.Unlock()

	return result, nil
}

// parseClientInfo builds a ClientInfo from a client entry in a session payload,
// including the peer's current presence when present (§6.5).
func parseClientInfo(cm map[string]any) ClientInfo {
	info := ClientInfo{}
	if v, ok := cm["id"].(string); ok {
		info.ID = v
	}
	if v, ok := cm["name"].(string); ok {
		info.Name = v
	}
	if v, ok := cm["role"].(string); ok {
		info.Role = v
	}
	if v, ok := cm["meta"].(map[string]any); ok {
		info.Meta = v
	}
	if v, ok := cm["presence"].(map[string]any); ok {
		info.Presence = v
	}
	return info
}

// parseJoinResult extracts the client list (with presence), the assigned client
// ID, and the optional state snapshot from a session/join response payload (§6.5).
func parseJoinResult(payload map[string]any) *JoinResult {
	result := &JoinResult{}
	if v, ok := payload["clientId"].(string); ok {
		result.ClientID = v
	}
	if clientsRaw, ok := payload["clients"].([]any); ok {
		for _, c := range clientsRaw {
			if cm, ok := c.(map[string]any); ok {
				result.Clients = append(result.Clients, parseClientInfo(cm))
			}
		}
	}
	result.Snapshot = parseJoinSnapshot(payload)
	return result
}

// parseJoinSnapshot extracts the shared-state snapshot from a join response, or
// returns nil when the response carries none (§6.5).
func parseJoinSnapshot(payload map[string]any) *JoinSnapshot {
	snapRaw, ok := payload["snapshot"].(map[string]any)
	if !ok {
		return nil
	}
	snapshot := &JoinSnapshot{}
	if entries, ok := snapRaw["state"].([]any); ok {
		for _, e := range entries {
			em, ok := e.(map[string]any)
			if !ok {
				continue
			}
			entry := JoinSnapshotEntry{}
			if v, ok := em["key"].(string); ok {
				entry.Key = v
			}
			if v, ok := em["version"].(float64); ok {
				entry.Version = int(v)
			}
			entry.Value = em["value"]
			snapshot.State = append(snapshot.State, entry)
		}
	}
	return snapshot
}

// leave sends a session.leave request.
func (s *sessionManager) leave(ctx context.Context) error {
	s.mu.RLock()
	session := s.session
	s.mu.RUnlock()

	if session == "" {
		return nil
	}

	ts := time.Now().UnixMilli()
	frame := &Frame{
		Header: Header{
			V:        1,
			ID:       s.idg.Next("session"),
			Resource: "session",
			Method:   "leave",
			Kind:     "request",
			Session:  session,
			Ts:       &ts,
		},
	}

	err := s.conn.send(ctx, frame)

	s.mu.Lock()
	s.session = ""
	s.clients = nil
	s.mu.Unlock()

	return err
}

// handleFrame processes session-related events.
func (s *sessionManager) handleFrame(f *Frame) {
	if f.Header.Resource != "session" {
		return
	}

	switch f.Header.Method {
	case "connected":
		if clientRaw, ok := f.Payload["client"].(map[string]any); ok {
			info := parseClientInfo(clientRaw)
			s.mu.Lock()
			s.clients = append(s.clients, info)
			s.mu.Unlock()
		}
	case "disconnected":
		if clientID, ok := f.Payload["clientId"].(string); ok {
			s.mu.Lock()
			for i, c := range s.clients {
				if c.ID == clientID {
					s.clients = append(s.clients[:i], s.clients[i+1:]...)
					break
				}
			}
			s.mu.Unlock()
		}
	}
}

// currentSession returns the current session name.
func (s *sessionManager) currentSession() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.session
}

// getClients returns the current client list.
func (s *sessionManager) getClients() []ClientInfo {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]ClientInfo, len(s.clients))
	copy(out, s.clients)
	return out
}
