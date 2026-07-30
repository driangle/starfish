---
id: "01kys736w"
title: "Document the signal bridge and MIDI connector"
status: pending
priority: medium
effort: small
parent: "01kxfmdyt"
dependencies: ["01kxtrwtf"]
tags: ["bridge", "docs"]
created_at: 2026-07-30
---

# Document the signal bridge and MIDI connector

## Objective

Close the documentation gaps left after the MIDI connector landed (task
`01kxtrwtf`). The per-project `bridges/bridge/README.md` already covers MIDI
usage, the common flags (`--device`, `--label`, `--log-level`), the payload
schema, and source identification. What's missing is **developer-facing** and
**discovery** documentation: how to run/extend the bridge integration tests, the
`Prelude` extension point for connector authors, and surfacing the bridge where
users look first.

## Tasks

- [ ] Add a **Testing** section to `bridges/bridge/CLAUDE.md`: bridge integration
      tests live in `integration/<connector>/` sharing the `integration/bridgetest`
      harness; run all with `make test-bridge` or one with `make test-bridge-midi`
      (via `scripts/run-bridge-integration-tests.sh <connector>`, which boots a
      server); connectors expose a `NewWithDriver` seam so tests inject a fake
      device with no hardware.
- [ ] Update the **Adding a connector** section in `bridges/bridge/README.md`:
      document the optional `Prelude` hook (pre-connect behavior such as "list
      devices and exit") and the expectation that each connector ships an
      integration suite under `integration/<name>/`.
- [ ] Add a `bridges/` row to the **Project Structure** table in the root
      `README.md` so the bridge is discoverable.
- [ ] Decide on a `docs/` (VitePress) bridge page. The bridge currently has zero
      presence in the docs site. Recommendation: defer a full page (README is the
      comprehensive home, bridge is unreleased); if we proceed, add a page and
      wire it into the site nav/index.

## Acceptance Criteria

- `bridges/bridge/CLAUDE.md` documents the integration-test layout, the
  `make test-bridge*` targets, the runner script, and the `NewWithDriver` seam.
- `bridges/bridge/README.md` "Adding a connector" covers the `Prelude` hook and
  the per-connector integration-suite convention.
- The root `README.md` Project Structure table lists `bridges/`.
- A decision on the `docs/` bridge page is recorded (page added and wired into
  nav, or explicitly deferred).
- Docs match the repo's existing voice and the nearest analogous sections.
