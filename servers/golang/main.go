package main

import (
	"flag"
	"log"
	"net/http"

	"github.com/driangle/starfish/servers/golang/starfish"
)

func main() {
	addr := flag.String("addr", ":8080", "HTTP listen address")
	logLevel := flag.String("log-level", "info", "log verbosity: trace | debug | info | warn | error")
	flag.Parse()

	level, ok := starfish.ParseLogLevel(*logLevel)
	if !ok {
		log.Fatalf("invalid -log-level %q (want trace | debug | info | warn | error)", *logLevel)
	}

	config := starfish.DefaultConfig()
	config.Addr = *addr
	config.LogLevel = level

	server := starfish.NewServer(config)
	server.StartHeartbeatChecker()

	http.Handle("/starfish", server)

	log.Printf("Starfish server listening on %s", config.Addr)
	if err := http.ListenAndServe(config.Addr, nil); err != nil {
		log.Fatal(err)
	}
}
