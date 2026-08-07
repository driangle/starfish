---
id: "01kys736w"
title: "Document the signal bridge and its connectors"
status: completed
priority: medium
effort: small
parent: "01kxfmdyt"
dependencies: ["01kxtrwtf"]
tags: ["bridge", "docs"]
touches: ["bridge", "docs"]
created_at: 2026-07-30
completed_at: 2026-07-30
---

# Document the signal bridge and its connectors

## Objective

Close the **bridge-level** documentation gaps that remain now that connectors
have started landing (MIDI, `01kxtrwtf`; OSC, `01kxtrwtg`). Per-connector *usage*
docs land with each connector's own task in `bridges/bridge/README.md` (the MIDI
and OSC sections already do this — usage, flags, payload schema, source
identification). What's missing is the **shared developer-facing and discovery**
documentation that every connector relies on but none owns: how to run/extend the
bridge integration tests, the `Prelude` extension point for connector authors,
and surfacing the bridge where users look first.

## Tasks

- [x] Add a **Testing** section to `bridges/bridge/CLAUDE.md`: bridge integration
      tests live in `integration/<connector>/` sharing the `integration/bridgetest`
      harness; run all with `make test-bridge` or one with `make test-bridge-midi`
      (via `scripts/run-bridge-integration-tests.sh <connector>`, which boots a
      server); connectors expose a `NewWithDriver` seam so tests inject a fake
      device with no hardware.
- [x] Update the **Adding a connector** section in `bridges/bridge/README.md`:
      document the optional `Prelude` hook (pre-connect behavior such as "list
      devices and exit") and the expectation that each connector ships an
      integration suite under `integration/<name>/`.
- [x] Add a `bridges/` row to the **Project Structure** table in the root
      `README.md` so the bridge is discoverable.
- [x] Decide on a `docs/` (VitePress) bridge page. The bridge currently has zero
      presence in the docs site. Recommendation: defer a full page (README is the
      comprehensive home, bridge is unreleased); if we proceed, add a page and
      wire it into the site nav/index.

## Decision: docs/ bridge page — deferred

Deferred, per the task's own recommendation. The bridge has **zero** presence in
the VitePress source (`docs/`) today — the only match is an incidental mention in
`docs/internal/competing-software/osc.md`. It stays deferred because:

- `bridges/bridge/README.md` is already the comprehensive, up-to-date home for
  bridge usage (per-connector flags, payload schemas, source identification), and
  the root `README.md` now links `bridges/` from Project Structure for discovery.
- The bridge is unreleased (per root `CLAUDE.md`, nothing here is released yet), so
  a public docs-site page would document a moving target.

Revisit when the bridge nears release: add a `docs/` page and wire it into
`docs/.vitepress/config.ts` nav/sidebar at that point.

## Acceptance Criteria

- `bridges/bridge/CLAUDE.md` documents the integration-test layout, the
  `make test-bridge*` targets, the runner script, and the `NewWithDriver` seam.
- `bridges/bridge/README.md` "Adding a connector" covers the `Prelude` hook and
  the per-connector integration-suite convention.
- The root `README.md` Project Structure table lists `bridges/`.
- A decision on the `docs/` bridge page is recorded (page added and wired into
  nav, or explicitly deferred).
- Docs match the repo's existing voice and the nearest analogous sections.
