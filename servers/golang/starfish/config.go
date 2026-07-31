package starfish

import "time"

// Config holds server configuration.
type Config struct {
	Addr               string
	HeartbeatInterval  time.Duration
	HeartbeatTimeout   time.Duration
	ResumeTimeout      time.Duration
	PresenceThrottleMs int
	MaxWSMessageSize   int64
	ICEServers         []ICEServer
	// Authenticator resolves the effective project for a connection and
	// enforces any auth policy (§3.4, §3.5). Defaults to allow-all: no
	// credentials, declared project honored. Supply a custom implementation
	// to require credentials or derive the project from them.
	Authenticator Authenticator
	// ProjectStore is the durable store of provisioned Projects (§26).
	// Referenced Projects found here operate in declared mode (policies +
	// lockdown); those absent are implicit. Defaults to in-memory.
	ProjectStore ProjectStore
	// ManagementKey guards the control-plane API (§26.2), presented as
	// Authorization: Bearer <mgmt-key>. When empty, the control plane is not
	// exposed (a pure zero-config data-plane deployment).
	ManagementKey string
	// LogLevel controls logging verbosity. At LogDebug every frame read from
	// and written to a client is logged (header only); at LogTrace the full
	// frame JSON is logged. See logger.go.
	LogLevel LogLevel
}

// ICEServer is a STUN/TURN server configuration.
type ICEServer struct {
	URLs string `json:"urls"`
}

// DefaultConfig returns a Config with spec-recommended defaults.
func DefaultConfig() *Config {
	return &Config{
		Addr:               ":8080",
		HeartbeatInterval:  15 * time.Second,
		HeartbeatTimeout:   30 * time.Second,
		ResumeTimeout:      30 * time.Second,
		PresenceThrottleMs: 50,
		MaxWSMessageSize:   MaxWSMessageSize,
		ICEServers: []ICEServer{
			{URLs: "stun:stun.l.google.com:19302"},
		},
		Authenticator: AllowAllAuthenticator{},
		ProjectStore:  NewInMemoryProjectStore(),
		LogLevel:      LogInfo,
	}
}
