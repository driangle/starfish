package starfish

import (
	"net/http"
	"strings"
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
	store    ProjectStore
}

// NewServer creates a new Server with the given configuration.
func NewServer(config *Config) *Server {
	store := config.ProjectStore
	if store == nil {
		store = NewInMemoryProjectStore()
	}
	h := &Server{
		clients:  make(map[string]*Client),
		sessions: make(map[string]*Session),
		pools:    make(map[string]*Pool),
		config:   config,
		idGen:    NewIDGenerator(),
		logger:   NewLogger(config.LogLevel),
		store:    store,
	}
	h.resumes = NewResumeRegistry(h)
	h.handler = NewHandler(h)
	return h
}

// ServeHTTP routes control-plane REST requests (§26) to the admin API when a
// management key is configured, and otherwise handles WebSocket upgrade
// requests (the data plane at /starfish).
func (h *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Control plane (§26): the /admin REST API is mounted only when a management
	// key is configured; otherwise it stays a plain 404.
	if h.config.ManagementKey != "" && strings.HasPrefix(r.URL.Path, "/admin") {
		ServeAdmin(w, r, h.store, h.config.ManagementKey)
		return
	}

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

// GetSession returns a session by its (project, name, instance) identity, or nil.
func (h *Server) GetSession(name, project, instance string) *Session {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.sessions[SessionKey(name, project, instance)]
}

// GetSessionFor resolves the session a client is joined to by name, using the
// connection's project and the instance recorded at join (§6.1). Returns nil
// if the client is not a member.
func (h *Server) GetSessionFor(c *Client, name string) *Session {
	c.mu.Lock()
	instance, ok := c.sessions[name]
	project := c.project
	c.mu.Unlock()
	if !ok {
		return nil
	}
	return h.GetSession(name, project, instance)
}

// GetOrCreateSession returns an existing session or creates one for the
// (project, name, instance) identity.
func (h *Server) GetOrCreateSession(name, project, instance string) *Session {
	h.mu.Lock()
	defer h.mu.Unlock()

	key := SessionKey(name, project, instance)
	if s, ok := h.sessions[key]; ok {
		return s
	}

	s := NewSession(project, name, instance, h)
	h.sessions[key] = s
	return s
}

// RemoveSession removes an empty session by its identity.
func (h *Server) RemoveSession(name, project, instance string) {
	h.mu.Lock()
	defer h.mu.Unlock()

	key := SessionKey(name, project, instance)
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
