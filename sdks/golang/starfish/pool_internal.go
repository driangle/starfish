package starfish

import (
	"errors"
	"sync"
)

var (
	errEmptyGroups = errors.New("starfish: groups must be a non-empty array of member-id groups")
	errEmptyGroup  = errors.New("starfish: groups must each be non-empty")
)

// registerHandler appends fn to a handler slice under mu and returns an
// Unsubscribe that tombstones the slot (matching the eventBus/onPeersChange idiom).
func registerHandler[T any](mu *sync.Mutex, list *[]T, fn T) Unsubscribe {
	mu.Lock()
	idx := len(*list)
	*list = append(*list, fn)
	mu.Unlock()
	return func() {
		mu.Lock()
		if idx < len(*list) {
			var zero T
			(*list)[idx] = zero
		}
		mu.Unlock()
	}
}

// cloneMembersHandlers copies the members-change handler slice for lock-free invocation.
func cloneMembersHandlers(handlers []func([]PoolMember)) []func([]PoolMember) {
	return append([]func([]PoolMember){}, handlers...)
}

// notifyMembers invokes each non-nil members-change handler with a snapshot.
func notifyMembers(handlers []func([]PoolMember), members []PoolMember) {
	for _, h := range handlers {
		if h != nil {
			h(members)
		}
	}
}

// parsePoolMember decodes a single roster member from a wire value.
func parsePoolMember(v any) (PoolMember, bool) {
	m, ok := v.(map[string]any)
	if !ok {
		return PoolMember{}, false
	}
	id, _ := m["id"].(string)
	if id == "" {
		return PoolMember{}, false
	}
	member := PoolMember{ID: id}
	if attrs, ok := m["attributes"].(map[string]any); ok {
		member.Attributes = attrs
	}
	return member, true
}

// parsePoolMembers decodes a list of roster members from a wire value.
func parsePoolMembers(v any) ([]PoolMember, bool) {
	raw, ok := v.([]any)
	if !ok {
		return nil, false
	}
	members := make([]PoolMember, 0, len(raw))
	for _, item := range raw {
		if m, ok := parsePoolMember(item); ok {
			members = append(members, m)
		}
	}
	return members, true
}
