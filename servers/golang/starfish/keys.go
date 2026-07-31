package starfish

// Composite keys for project-scoped registries.
//
// A session is identified within its project by a (name, instance) pair, so
// the hub's session map is keyed by the (project, name, instance) triple
// (protocol spec §3.5, §6.1). Pools are scoped by (project, name). The
// separator is NUL, which cannot appear in a name/project/instance string.

const (
	// DefaultProject is the implicit isolation scope when none is supplied.
	DefaultProject = "default"
	// DefaultInstance is the implicit session instance when none is supplied.
	DefaultInstance = "default"
)

const keySep = "\x00"

// SessionKey builds the registry key for a session's (project, name, instance)
// triple, substituting defaults for empty project/instance.
func SessionKey(name, project, instance string) string {
	if project == "" {
		project = DefaultProject
	}
	if instance == "" {
		instance = DefaultInstance
	}
	return project + keySep + name + keySep + instance
}

// PoolKey builds the registry key for a pool scoped to a project.
func PoolKey(name, project string) string {
	if project == "" {
		project = DefaultProject
	}
	return project + keySep + name
}
