package starfish

import (
	"encoding/json"
	"fmt"
	"sync"
)

// StateEntry represents a versioned value in the state store.
type StateEntry struct {
	Value     json.RawMessage
	Version   int64
	UpdatedBy string
}

// ConflictError is returned when an optimistic concurrency check fails.
type ConflictError struct {
	ActualVersion int64
	CurrentValue  json.RawMessage
}

func (e *ConflictError) Error() string {
	return fmt.Sprintf("version conflict: actual version is %d", e.ActualVersion)
}

// StateStore is a per-session key-value store with versioning.
type StateStore struct {
	mu      sync.Mutex
	session map[string]*StateEntry            // key -> entry (session scope)
	client  map[string]map[string]*StateEntry // clientId -> key -> entry (self scope)
}

// NewStateStore creates an empty StateStore.
func NewStateStore() *StateStore {
	return &StateStore{
		session: make(map[string]*StateEntry),
		client:  make(map[string]map[string]*StateEntry),
	}
}

// Apply executes a state operation and returns the resulting entry.
func (ss *StateStore) Apply(op, key, scope, clientID string, value json.RawMessage, expectedVersion *int64) (StateEntry, error) {
	ss.mu.Lock()
	defer ss.mu.Unlock()

	store := ss.storeForScope(scope, clientID)

	existing, hasKey := store[key]
	if !hasKey {
		existing = &StateEntry{Version: 0}
	}

	// Optimistic concurrency check
	if expectedVersion != nil {
		if existing.Version != *expectedVersion {
			return StateEntry{}, &ConflictError{
				ActualVersion: existing.Version,
				CurrentValue:  existing.Value,
			}
		}
	}

	if op == "delete" {
		delete(store, key)
		return StateEntry{Version: existing.Version + 1, UpdatedBy: clientID}, nil
	}

	newValue, err := ss.applyOp(op, existing.Value, value)
	if err != nil {
		return StateEntry{}, err
	}

	entry := &StateEntry{
		Value:     newValue,
		Version:   existing.Version + 1,
		UpdatedBy: clientID,
	}
	store[key] = entry

	return *entry, nil
}

// Get retrieves a value from the store.
func (ss *StateStore) Get(key, scope, clientID string) StateEntry {
	ss.mu.Lock()
	defer ss.mu.Unlock()

	store := ss.storeForScope(scope, clientID)
	entry, ok := store[key]
	if !ok {
		return StateEntry{Version: 0}
	}
	return *entry
}

// SessionEntry is one session-scoped key for the join snapshot (§6.5).
type SessionEntry struct {
	Key     string
	Version int64
	Value   json.RawMessage
}

// SessionEntries returns all session-scoped entries for the join snapshot (§6.5).
// self-scoped values are private (§12.1) and are never included.
func (ss *StateStore) SessionEntries() []SessionEntry {
	ss.mu.Lock()
	defer ss.mu.Unlock()
	entries := make([]SessionEntry, 0, len(ss.session))
	for key, entry := range ss.session {
		entries = append(entries, SessionEntry{Key: key, Version: entry.Version, Value: entry.Value})
	}
	return entries
}

func (ss *StateStore) storeForScope(scope, clientID string) map[string]*StateEntry {
	if scope == "self" {
		if _, ok := ss.client[clientID]; !ok {
			ss.client[clientID] = make(map[string]*StateEntry)
		}
		return ss.client[clientID]
	}
	return ss.session
}

func (ss *StateStore) applyOp(op string, existing, incoming json.RawMessage) (json.RawMessage, error) {
	switch op {
	case "replace":
		return incoming, nil

	case "merge":
		return ss.mergeObjects(existing, incoming)

	case "set.add":
		return ss.setAdd(existing, incoming)

	case "set.remove":
		return ss.setRemove(existing, incoming)

	case "list.add":
		return ss.listAdd(existing, incoming)

	case "list.remove":
		return ss.listRemove(existing, incoming)

	case "counter.add":
		return ss.counterAdd(existing, incoming)

	default:
		return nil, fmt.Errorf("invalid operation: %s", op)
	}
}
