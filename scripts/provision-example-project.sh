#!/usr/bin/env bash
#
# Provision the declared Project used by the pool-matchmaking examples.
#
# The feature examples run zero-config against an implicit Project
# ("starfish-examples"), but the pool-matchmaking examples join by a declared
# matchmaking policy, which must be provisioned ahead of time through the
# server's control-plane API (protocol spec section 26).
#
# This creates a Project "starfish-matchmaking" with a single default `auto`
# policy named "duos" (groupSize 2), which the examples enter by name.
#
# Usage:
#   STARFISH_MGMT_KEY=<key> ./scripts/provision-example-project.sh [admin-base-url]
#
# The admin base URL defaults to http://localhost:8080 (the Go and TypeScript
# servers mount /admin on the data-plane port). The Python server serves the
# control plane on a SEPARATE management port, so pass it explicitly:
#
#   STARFISH_MGMT_KEY=<key> ./scripts/provision-example-project.sh http://localhost:8081
#
# Start a server with control-plane support first, e.g.:
#   Go:         go run . -mgmt-key <key>                  (from servers/golang)
#   TypeScript: node servers/typescript/dist/main.js --mgmt-key <key>
#   Python:     python -m starfish_server --management-key <key> --management-port 8081

set -euo pipefail

ADMIN_BASE_URL="${1:-http://localhost:8080}"

if [[ -z "${STARFISH_MGMT_KEY:-}" ]]; then
  echo "Set STARFISH_MGMT_KEY to the server's management key." >&2
  exit 1
fi

BODY='{"id":"starfish-matchmaking","displayName":"Starfish Examples - Matchmaking","policies":[{"name":"duos","mode":"auto","groupSize":2,"default":true}]}'

echo "Provisioning Project 'starfish-matchmaking' at ${ADMIN_BASE_URL}/admin/projects ..."

OUT_FILE="$(mktemp)"
STATUS="$(curl -s -o "$OUT_FILE" -w '%{http_code}' \
  -X POST "${ADMIN_BASE_URL}/admin/projects" \
  -H "Authorization: Bearer ${STARFISH_MGMT_KEY}" \
  -H "Content-Type: application/json" \
  -d "$BODY")"

if [[ "$STATUS" == "201" ]]; then
  echo "Created. Clients can now join by policy 'duos'."
elif [[ "$STATUS" == "409" ]]; then
  echo "Already exists (409); nothing to do."
else
  echo "Provisioning failed (HTTP ${STATUS}):" >&2
  cat "$OUT_FILE" >&2
  echo >&2
  rm -f "$OUT_FILE"
  exit 1
fi

rm -f "$OUT_FILE"
