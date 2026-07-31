package starfish

// GetPool returns a pool by name within a project, or nil.
func (h *Server) GetPool(name, project string) *Pool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.pools[PoolKey(name, project)]
}

// GetOrCreatePool returns an existing pool or creates one within a project.
func (h *Server) GetOrCreatePool(name string, mode PoolMode, groupSize int, project string) *Pool {
	h.mu.Lock()
	defer h.mu.Unlock()

	key := PoolKey(name, project)
	if p, ok := h.pools[key]; ok {
		return p
	}

	p := NewPool(name, mode, groupSize, project, h)
	h.pools[key] = p
	return p
}

// RemovePool removes an empty pool within a project.
func (h *Server) RemovePool(name, project string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.pools, PoolKey(name, project))
}
