package starfish

import "strings"

// Per-key shared-state subscription on a session (§12.4). A connection narrows the
// state/changed firehose to a set of exact keys and/or key prefixes. Subscriptions
// are per-connection and session-scoped; they are cleared when the client leaves
// the session or disconnects (see Session.RemoveClient).

// stateSubscription is a connection's set of subscribed keys and prefixes.
type stateSubscription struct {
	keys     map[string]struct{}
	prefixes map[string]struct{}
}

// matches reports whether a session-scoped key falls within the subscription: it
// exactly matches a subscribed key or starts with a subscribed prefix. Prefix
// matching is a literal string prefix; the protocol imposes no delimiter (§12.4).
func (d *stateSubscription) matches(key string) bool {
	if _, ok := d.keys[key]; ok {
		return true
	}
	for p := range d.prefixes {
		if strings.HasPrefix(key, p) {
			return true
		}
	}
	return false
}

// empty reports whether the subscription holds no keys or prefixes.
func (d *stateSubscription) empty() bool {
	return len(d.keys) == 0 && len(d.prefixes) == 0
}

// SubscribeState unions the given keys and prefixes into the client's subscription
// set, creating it on first use. Repeated subscribes are additive (§12.4).
func (s *Session) SubscribeState(clientID string, keys, prefixes []string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	sub := s.stateSubs[clientID]
	if sub == nil {
		sub = &stateSubscription{
			keys:     make(map[string]struct{}),
			prefixes: make(map[string]struct{}),
		}
		s.stateSubs[clientID] = sub
	}
	for _, k := range keys {
		sub.keys[k] = struct{}{}
	}
	for _, p := range prefixes {
		sub.prefixes[p] = struct{}{}
	}
}

// UnsubscribeState removes the given keys and prefixes from the client's
// subscription set. Passing neither clears all state subscriptions for the
// connection. Idempotent: removing an unsubscribed key or prefix is a no-op
// (§12.4).
func (s *Session) UnsubscribeState(clientID string, keys, prefixes []string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if len(keys) == 0 && len(prefixes) == 0 {
		delete(s.stateSubs, clientID)
		return
	}
	sub := s.stateSubs[clientID]
	if sub == nil {
		return
	}
	for _, k := range keys {
		delete(sub.keys, k)
	}
	for _, p := range prefixes {
		delete(sub.prefixes, p)
	}
	if sub.empty() {
		delete(s.stateSubs, clientID)
	}
}

// BroadcastStateChanged fans out a session-scoped state/changed event honoring each
// client's subscription (§12.4/§12.5): a client with no subscription receives
// every change (the firehose); a subscribed client receives only changes whose
// key matches one of its keys or prefixes. excludeID is skipped, if non-empty.
func (s *Session) BroadcastStateChanged(f *Frame, key, excludeID string) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for id, c := range s.clients {
		if id == excludeID {
			continue
		}
		if sub := s.stateSubs[id]; sub != nil && !sub.matches(key) {
			continue
		}
		c.SendFrame(f)
	}
}
