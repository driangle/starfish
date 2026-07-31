package main

import (
	"flag"
	"log"
	"net/http"
	"os"

	"github.com/driangle/starfish/servers/golang/starfish"
)

func main() {
	addr := flag.String("addr", ":8080", "HTTP listen address")
	logLevel := flag.String("log-level", "info", "log verbosity: trace | debug | info | warn | error")
	mgmtKey := flag.String("mgmt-key", "", "management key enabling the control-plane API (§26); falls back to STARFISH_MGMT_KEY")
	flag.Parse()

	level, ok := starfish.ParseLogLevel(*logLevel)
	if !ok {
		log.Fatalf("invalid -log-level %q (want trace | debug | info | warn | error)", *logLevel)
	}

	config := starfish.DefaultConfig()
	config.Addr = *addr
	config.LogLevel = level

	// A management key enables the control plane (§26). Supply it via -mgmt-key
	// or the STARFISH_MGMT_KEY env var; without one, only the data plane is
	// exposed.
	config.ManagementKey = *mgmtKey
	if config.ManagementKey == "" {
		config.ManagementKey = os.Getenv("STARFISH_MGMT_KEY")
	}

	server := starfish.NewServer(config)
	server.StartHeartbeatChecker()

	// The Server routes both the /admin control plane (when a management key is
	// set) and the /starfish data plane, so mount it at the root.
	http.Handle("/", server)

	log.Printf("Starfish server listening on %s", config.Addr)
	if err := http.ListenAndServe(config.Addr, nil); err != nil {
		log.Fatal(err)
	}
}
