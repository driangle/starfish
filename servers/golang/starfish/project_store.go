package starfish

import "sync"

// Project store (protocol spec §26, §3.5.2).
//
// Unlike sessions and pools (ephemeral, minted on the data plane), Project
// records are provisioned ahead of time through the control-plane API and
// persist across sessions. The store is the pluggable seam: the shipped default
// is fully in-memory; a durable backend is an alternative implementation of the
// ProjectStore interface. The server decides a connection's operating mode by
// looking up its resolved Project id here — found → declared (policy-bearing),
// missing → implicit (permissive, today's behavior). The reserved "default"
// Project is always implicit and can never be provisioned.
//
// The Project domain types live in project.go.

// ProjectStore is the pluggable persistence seam for declared Projects.
type ProjectStore interface {
	Create(input ProjectInput) CreateResult
	Get(id string) *ProjectConfig
	List() []*ProjectConfig
	Update(id string, patch ProjectPatch) *ProjectConfig
	Delete(id string) bool
	// FindByKey resolves the Project a credential binds to via its keys (§3.4.6),
	// or nil if none match.
	FindByKey(auth map[string]any) *ProjectConfig
}

// InMemoryProjectStore is the default ProjectStore, suitable for local
// development.
type InMemoryProjectStore struct {
	mu       sync.RWMutex
	projects map[string]*ProjectConfig
}

// NewInMemoryProjectStore creates an empty in-memory store.
func NewInMemoryProjectStore() *InMemoryProjectStore {
	return &InMemoryProjectStore{projects: make(map[string]*ProjectConfig)}
}

// Create provisions a new Project. A reserved id ("default") or a taken id is
// rejected via the returned CreateResult.
func (s *InMemoryProjectStore) Create(input ProjectInput) CreateResult {
	if input.ID == DefaultProject {
		return CreateResult{Reason: CreateReserved}
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	if _, exists := s.projects[input.ID]; exists {
		return CreateResult{Reason: CreateConflict}
	}

	project := normalizeProject(input)
	s.projects[project.ID] = project
	return CreateResult{OK: true, Project: cloneProject(project)}
}

// Get returns the Project with the given id, or nil.
func (s *InMemoryProjectStore) Get(id string) *ProjectConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if p, ok := s.projects[id]; ok {
		return cloneProject(p)
	}
	return nil
}

// List returns all provisioned Projects.
func (s *InMemoryProjectStore) List() []*ProjectConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]*ProjectConfig, 0, len(s.projects))
	for _, p := range s.projects {
		out = append(out, cloneProject(p))
	}
	return out
}

// Update applies a patch to an existing Project; id is immutable. Returns the
// updated config, or nil if no Project has that id.
func (s *InMemoryProjectStore) Update(id string, patch ProjectPatch) *ProjectConfig {
	s.mu.Lock()
	defer s.mu.Unlock()

	existing, ok := s.projects[id]
	if !ok {
		return nil
	}

	updated := &ProjectConfig{
		ID:          existing.ID,
		DisplayName: existing.DisplayName,
		Lockdown:    existing.Lockdown,
		Keys:        existing.Keys,
		Policies:    existing.Policies,
	}
	if patch.DisplayName != nil {
		updated.DisplayName = *patch.DisplayName
	}
	if patch.Lockdown != nil {
		updated.Lockdown = *patch.Lockdown
	}
	if patch.Keys != nil {
		updated.Keys = *patch.Keys
	}
	if patch.Policies != nil {
		updated.Policies = *patch.Policies
	}
	normalizeInPlace(updated)

	s.projects[id] = updated
	return cloneProject(updated)
}

// Delete removes a Project by id. Reports whether one was removed.
func (s *InMemoryProjectStore) Delete(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.projects[id]; !ok {
		return false
	}
	delete(s.projects, id)
	return true
}

// FindByKey resolves the Project a credential binds to via its keys (§3.4.6).
func (s *InMemoryProjectStore) FindByKey(auth map[string]any) *ProjectConfig {
	if auth == nil {
		return nil
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, p := range s.projects {
		for _, key := range p.Keys {
			if keyMatches(key, auth) {
				return cloneProject(p)
			}
		}
	}
	return nil
}

// normalizeProject fills in defaults so a stored Project always has concrete
// (non-nil) keys/policies.
func normalizeProject(input ProjectInput) *ProjectConfig {
	p := &ProjectConfig{
		ID:          input.ID,
		DisplayName: input.DisplayName,
		Lockdown:    input.Lockdown,
		Keys:        input.Keys,
		Policies:    input.Policies,
	}
	normalizeInPlace(p)
	return p
}

func normalizeInPlace(p *ProjectConfig) {
	if p.Keys == nil {
		p.Keys = []ProjectKey{}
	}
	if p.Policies == nil {
		p.Policies = []MatchmakingPolicy{}
	}
}

// cloneProject returns a shallow copy safe to hand out past the store lock. The
// slices are copied; policy/key contents are treated as immutable once stored.
func cloneProject(p *ProjectConfig) *ProjectConfig {
	out := *p
	out.Keys = append([]ProjectKey{}, p.Keys...)
	out.Policies = append([]MatchmakingPolicy{}, p.Policies...)
	return &out
}

// keyMatches is a minimal credential match: every field declared on the key must
// equal the presented auth. The spec defines only the binding point, not the
// validation algorithm (§3.4.6), so this is a plain shared-secret-style equality
// check.
func keyMatches(key ProjectKey, auth map[string]any) bool {
	for field, value := range key {
		if auth[field] != value {
			return false
		}
	}
	return true
}
