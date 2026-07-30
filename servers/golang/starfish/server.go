package starfish

import (
	"net/http"
	"sync"
	"time"

	"nhooyr.io/websocket"
)

// Server is the central coordinator for all clients and sessions.
type Server struct {
	mu       sync.RWMutex
	clients  map[string]*Client  // clientId -> *Client
	sessions map[string]*Session // sessionName -> *Session
	pools    map[string]*Pool    // poolName -> *Pool
	resumes  *ResumeRegistry
	config   *Config
	idGen    *IDGenerator
	handler  *Handler
	logger   *Logger
}

// NewServer creates a new Server with the given configuration.
func NewServer(config *Config) *Server {
	h := &Server{
		clients:  make(map[string]*Client),
		sessions: make(map[string]*Session),
		pools:    make(map[string]*Pool),
		config:   config,
		idGen:    NewIDGenerator(),
		logger:   NewLogger(config.LogLevel),
	}
	h.resumes = NewResumeRegistry(h)
	h.handler = NewHandler(h)
	return h
}

// ServeHTTP handles WebSocket upgrade requests at /starfish.
func (h *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		InsecureSkipVerify: true, // Accept all origins for dev; configure in production
	})
	if err != nil {
		h.logger.Errorf("websocket accept error: %v", err)
		return
	}

	client := NewClient(h, conn)
	go client.WritePump()
	go client.ReadPump()
}

// RegisterClient registers an authenticated client in the hub.
func (h *Server) RegisterClient(c *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.clients[c.id] = c
}

// RemoveClient handles a client disconnect.
// Moves state to the resume registry and removes from sessions after timeout.
func (h *Server) RemoveClient(c *Client) {
	h.mu.Lock()
	_, registered := h.clients[c.id]
	if registered {
		delete(h.clients, c.id)
	}
	h.mu.Unlock()

	if !registered || c.id == "" {
		return
	}

	// Store state for potential reconnection
	h.resumes.Store(c)
}

// GetClient returns a registered client by ID, or nil.
func (h *Server) GetClient(clientID string) *Client {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.clients[clientID]
}

// GetSession returns a session by its (namespace, name, instance) identity, or nil.
func (h *Server) GetSession(name, namespace, instance string) *Session {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.sessions[SessionKey(name, namespace, instance)]
}

// GetSessionFor resolves the session a client is joined to by name, using the
// connection's namespace and the instance recorded at join (§6.1). Returns nil
// if the client is not a member.
func (h *Server) GetSessionFor(c *Client, name string) *Session {
	c.mu.Lock()
	instance, ok := c.sessions[name]
	namespace := c.namespace
	c.mu.Unlock()
	if !ok {
		return nil
	}
	return h.GetSession(name, namespace, instance)
}

// GetOrCreateSession returns an existing session or creates one for the
// (namespace, name, instance) identity.
func (h *Server) GetOrCreateSession(name, namespace, instance string) *Session {
	h.mu.Lock()
	defer h.mu.Unlock()

	key := SessionKey(name, namespace, instance)
	if s, ok := h.sessions[key]; ok {
		return s
	}

	s := NewSession(namespace, name, instance, h)
	h.sessions[key] = s
	return s
}

// RemoveSession removes an empty session by its identity.
func (h *Server) RemoveSession(name, namespace, instance string) {
	h.mu.Lock()
	defer h.mu.Unlock()

	key := SessionKey(name, namespace, instance)
	if s, ok := h.sessions[key]; ok {
		s.Close()
		delete(h.sessions, key)
	}
}

// StartHeartbeatChecker starts a goroutine that checks for stale clients.
func (h *Server) StartHeartbeatChecker() {
	go func() {
		ticker := time.NewTicker(h.config.HeartbeatInterval)
		defer ticker.Stop()

		for range ticker.C {
			h.checkHeartbeats()
		}
	}()
}

func (h *Server) checkHeartbeats() {
	h.mu.RLock()
	clients := make([]*Client, 0, len(h.clients))
	for _, c := range h.clients {
		clients = append(clients, c)
	}
	h.mu.RUnlock()

	now := time.Now()
	for _, c := range clients {
		c.mu.Lock()
		if !c.authenticated {
			c.mu.Unlock()
			continue
		}
		stale := now.Sub(c.lastActivity) > h.config.HeartbeatTimeout
		c.mu.Unlock()

		if stale {
			h.logger.Warnf("client %s heartbeat timeout", c.id)
			c.Close()
		}
	}
}
