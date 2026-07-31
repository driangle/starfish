package starfish

// Project domain types (protocol spec §26, §3.5.2).
//
// A Project is the durable, developer-declared configuration object that owns
// matchmaking policies, credential bindings, and a lockdown flag. These are the
// data shapes; persistence lives behind the ProjectStore in project_store.go.

// MatchmakingPolicy is a pre-declared pool (§26.4): the config a client used to
// pass on pool/enter, declared server-side so clients reference it by name.
type MatchmakingPolicy struct {
	Name      string         `json:"name"`
	Mode      PoolMode       `json:"mode"`
	GroupSize int            `json:"groupSize"`
	Default   bool           `json:"default,omitempty"`
	Filter    map[string]any `json:"filter,omitempty"`
}

// ProjectKey is a credential binding (§3.4 envelope shape) that resolves to a
// Project (§3.4.6).
type ProjectKey map[string]any

// ProjectConfig is the durable, developer-declared Project configuration (§26.3).
type ProjectConfig struct {
	ID          string              `json:"id"`
	DisplayName string              `json:"displayName,omitempty"`
	Lockdown    bool                `json:"lockdown"`
	Keys        []ProjectKey        `json:"keys"`
	Policies    []MatchmakingPolicy `json:"policies"`
}

// ProjectInput carries the fields a client may supply when provisioning a
// Project; the store fills in defaults for anything omitted. ID is immutable and
// set only on create.
type ProjectInput struct {
	ID          string              `json:"id"`
	DisplayName string              `json:"displayName"`
	Lockdown    bool                `json:"lockdown"`
	Keys        []ProjectKey        `json:"keys"`
	Policies    []MatchmakingPolicy `json:"policies"`
}

// ProjectPatch carries the fields updatable via PATCH (§26.1). Each field is a
// pointer so an omitted field (nil) is left unchanged; ID is immutable and not
// patchable.
type ProjectPatch struct {
	DisplayName *string              `json:"displayName"`
	Lockdown    *bool                `json:"lockdown"`
	Keys        *[]ProjectKey        `json:"keys"`
	Policies    *[]MatchmakingPolicy `json:"policies"`
}

// CreateReason explains why a create was rejected.
type CreateReason string

const (
	// CreateReserved means the id is reserved ("default") and cannot be created.
	CreateReserved CreateReason = "reserved"
	// CreateConflict means a Project with that id already exists.
	CreateConflict CreateReason = "conflict"
)

// CreateResult is the outcome of a store Create call.
type CreateResult struct {
	OK      bool
	Project *ProjectConfig
	Reason  CreateReason
}

// DefaultPolicy returns the Project's default:true policy, if one is declared
// (§26.4).
func DefaultPolicy(p *ProjectConfig) *MatchmakingPolicy {
	for i := range p.Policies {
		if p.Policies[i].Default {
			return &p.Policies[i]
		}
	}
	return nil
}

// FindPolicy returns a policy declared on the Project by name (§26.4), or nil.
func FindPolicy(p *ProjectConfig, name string) *MatchmakingPolicy {
	for i := range p.Policies {
		if p.Policies[i].Name == name {
			return &p.Policies[i]
		}
	}
	return nil
}
