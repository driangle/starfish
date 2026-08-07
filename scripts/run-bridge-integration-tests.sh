#!/usr/bin/env bash
#
# Run one connector's end-to-end integration tests against a Starfish server.
#
# Usage:
#   ./scripts/run-bridge-integration-tests.sh <connector> [server-type]
#
# <connector>    the bridge input type to test (e.g. midi); selects
#                bridges/bridge/integration/<connector>/
# [server-type]  golang (default) | typescript | python
#
# Example:
#   ./scripts/run-bridge-integration-tests.sh midi
#
# The tests run the real connector (real payload encoding and real
# Publish/Subscribe over a websocket) with a fake driver in place of hardware.
# The script builds the server, starts it on a random port, runs the tests, and
# tears everything down regardless of outcome.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CONNECTOR="${1:?Usage: $0 <connector> [server-type]}"
SERVER_TYPE="${2:-golang}"
PORT="${STARFISH_TEST_PORT:-0}"
SERVER_PID=""

CONNECTOR_DIR="$ROOT_DIR/bridges/bridge/integration/$CONNECTOR"
if [[ ! -d "$CONNECTOR_DIR" ]]; then
  echo "Unknown bridge connector: $CONNECTOR (no $CONNECTOR_DIR)" >&2
  exit 1
fi

cleanup() {
  if [[ -n "$SERVER_PID" ]]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

pick_port() {
  python3 -c 'import socket; s=socket.socket(); s.bind(("",0)); print(s.getsockname()[1]); s.close()'
}

wait_for_server() {
  local port=$1
  local max_attempts=30
  for i in $(seq 1 $max_attempts); do
    if nc -z localhost "$port" 2>/dev/null; then
      return 0
    fi
    sleep 0.2
  done
  echo "Error: server did not start on port $port within ${max_attempts} attempts" >&2
  return 1
}

# --- Server starters ---

start_golang() {
  local port=$1
  echo "Building Go server..."
  (cd "$ROOT_DIR/servers/golang" && go build -o "$ROOT_DIR/.build/starfish-golang" .)
  # Enable the control plane (§26) so policy-based suites can provision a Project
  # via POST /admin/projects. The key + admin base URL are surfaced to the tests.
  local mgmt_key="${STARFISH_MGMT_KEY:-bridge-integration-mgmt-key}"
  echo "Starting Go server on port $port (control plane enabled)..."
  "$ROOT_DIR/.build/starfish-golang" -addr ":$port" -mgmt-key "$mgmt_key" &
  SERVER_PID=$!
  wait_for_server "$port"
  export STARFISH_MGMT_KEY="$mgmt_key"
  export STARFISH_ADMIN_URL="http://localhost:$port"
}

start_typescript() {
  local port=$1
  echo "Building TypeScript server..."
  (cd "$ROOT_DIR/servers/typescript" && npm install --silent 2>/dev/null && npm run build)
  echo "Starting TypeScript server on port $port..."
  node "$ROOT_DIR/servers/typescript/dist/main.js" --port "$port" &
  SERVER_PID=$!
  wait_for_server "$port"
}

start_python() {
  local port=$1
  echo "Installing Python server..."
  (cd "$ROOT_DIR/servers/python" && pip install -e . --quiet 2>/dev/null)
  echo "Starting Python server on port $port..."
  python3 -m starfish_server --port "$port" &
  SERVER_PID=$!
  wait_for_server "$port"
}

# --- Main ---

if [[ "$PORT" -eq 0 ]]; then
  PORT=$(pick_port)
fi

mkdir -p "$ROOT_DIR/.build"

case "$SERVER_TYPE" in
  golang)
    start_golang "$PORT"
    ;;
  typescript)
    start_typescript "$PORT"
    ;;
  python)
    start_python "$PORT"
    ;;
  *)
    echo "Unknown server type: $SERVER_TYPE" >&2
    echo "Supported server types: golang, typescript, python" >&2
    exit 1
    ;;
esac

echo "Running bridge '$CONNECTOR' integration tests against $SERVER_TYPE server..."
cd "$ROOT_DIR/bridges/bridge"
STARFISH_SERVER_URL="ws://localhost:$PORT/starfish" go test -count=1 -v "./integration/$CONNECTOR/"
