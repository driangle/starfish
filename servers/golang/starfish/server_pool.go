package starfish

// GetPool returns a pool by name within a namespace, or nil.
func (h *Server) GetPool(name, namespace string) *Pool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.pools[PoolKey(name, namespace)]
}

// GetOrCreatePool returns an existing pool or creates one within a namespace.
func (h *Server) GetOrCreatePool(name string, mode PoolMode, groupSize int, namespace string) *Pool {
	h.mu.Lock()
	defer h.mu.Unlock()

	key := PoolKey(name, namespace)
	if p, ok := h.pools[key]; ok {
		return p
	}

	p := NewPool(name, mode, groupSize, namespace, h)
	h.pools[key] = p
	return p
}

// RemovePool removes an empty pool within a namespace.
func (h *Server) RemovePool(name, namespace string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.pools, PoolKey(name, namespace))
}
