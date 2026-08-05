package starfish

import (
	"sync"
)

// Session represents a realtime room, identified within its project by a
// (name, instance) pair (§3.5, §6.1).
type Session struct {
	mu         sync.RWMutex
	project    string
	name       string
	instance   string
	clients    map[string]*Client            // clientId -> *Client
	topics     map[string]map[string]*Client // topicName -> clientId -> *Client (subscribers)
	publishers map[string]map[string]*Client // topicName -> clientId -> *Client (registered publishers)
	state      *StateStore
	presence   *PresenceThrottle
	retained   map[string]*RetainedMessage   // topicName -> cached last value (§8.4)
	stateSubs  map[string]*stateSubscription // clientId -> per-key state subscription (§12.4)
}

// RetainedMessage is a cached last-value topic message (§8.4): the payload plus
// the original publisher's id, replayed to future subscribers.
type RetainedMessage struct {
	Payload map[string]any
	From    string
}

// NewSession creates a new session for the given (project, name, instance) identity.
func NewSession(project, name, instance string, hub *Server) *Session {
	s := &Session{
		project:    project,
		name:       name,
		instance:   instance,
		clients:    make(map[string]*Client),
		topics:     make(map[string]map[string]*Client),
		publishers: make(map[string]map[string]*Client),
		state:      NewStateStore(),
		retained:   make(map[string]*RetainedMessage),
		stateSubs:  make(map[string]*stateSubscription),
	}
	s.presence = NewPresenceThrottle(s, hub)
	return s
}

// AddClient adds a client to the session. Returns the list of current clients.
func (s *Session) AddClient(c *Client) []ClientInfo {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.clients[c.id] = c

	clients := make([]ClientInfo, 0, len(s.clients))
	for _, cl := range s.clients {
		clients = append(clients, cl.Info())
	}
	return clients
}

// RemoveClient removes a client from the session.
// Returns true if the session is now empty.
func (s *Session) RemoveClient(clientID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()

	delete(s.clients, clientID)

	// Clear the connection's per-key state subscription (per-connection lifetime, §12.4)
	delete(s.stateSubs, clientID)

	// Remove from all topic subscriptions
	for topic, subs := range s.topics {
		delete(subs, clientID)
		if len(subs) == 0 {
			delete(s.topics, topic)
		}
	}

	// Remove from all publisher registrations
	for topic, pubs := range s.publishers {
		delete(pubs, clientID)
		if len(pubs) == 0 {
			delete(s.publishers, topic)
		}
	}

	return len(s.clients) == 0
}

// GetClient returns the client with the given ID, or nil.
func (s *Session) GetClient(clientID string) *Client {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.clients[clientID]
}

// HasClient returns whether the client is in this session.
func (s *Session) HasClient(clientID string) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	_, ok := s.clients[clientID]
	return ok
}

// Broadcast sends a frame to all clients in the session, optionally excluding one.
func (s *Session) Broadcast(f *Frame, excludeID string) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for id, c := range s.clients {
		if id != excludeID {
			c.SendFrame(f)
		}
	}
}

// SetRetained caches a topic's last value for replay to future subscribers (§8.4).
func (s *Session) SetRetained(topicName string, payload map[string]any, from string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.retained[topicName] = &RetainedMessage{Payload: payload, From: from}
}

// ClearRetained deletes a topic's retained value (a retain publish with a null
// payload, §8.4).
func (s *Session) ClearRetained(topicName string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.retained, topicName)
}

// GetRetained returns a topic's retained value, or nil if none.
func (s *Session) GetRetained(topicName string) *RetainedMessage {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.retained[topicName]
}

// Close cleans up session resources.
func (s *Session) Close() {
	s.presence.Stop()
	// Retained values live with the session and are destroyed with it (§8.4).
	s.retained = nil
}
