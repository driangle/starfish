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
	// Authenticator resolves the effective namespace for a connection and
	// enforces any auth policy (§3.4, §3.5). Defaults to allow-all: no
	// credentials, declared namespace honored. Supply a custom implementation
	// to require credentials or derive the namespace from them.
	Authenticator Authenticator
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
		LogLevel:      LogInfo,
	}
}
