package starfish

// Composite keys for namespace-scoped registries.
//
// A session is identified within its namespace by a (name, instance) pair, so
// the hub's session map is keyed by the (namespace, name, instance) triple
// (protocol spec §3.5, §6.1). Pools are scoped by (namespace, name). The
// separator is NUL, which cannot appear in a name/namespace/instance string.

const (
	// DefaultNamespace is the implicit isolation scope when none is supplied.
	DefaultNamespace = "default"
	// DefaultInstance is the implicit session instance when none is supplied.
	DefaultInstance = "default"
)

const keySep = "\x00"

// SessionKey builds the registry key for a session's (namespace, name, instance)
// triple, substituting defaults for empty namespace/instance.
func SessionKey(name, namespace, instance string) string {
	if namespace == "" {
		namespace = DefaultNamespace
	}
	if instance == "" {
		instance = DefaultInstance
	}
	return namespace + keySep + name + keySep + instance
}

// PoolKey builds the registry key for a pool scoped to a namespace.
func PoolKey(name, namespace string) string {
	if namespace == "" {
		namespace = DefaultNamespace
	}
	return namespace + keySep + name
}
