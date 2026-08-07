---
id: "01kysg1vq"
title: "Add a docs site (VitePress) page for the signal bridge"
status: completed
priority: low
effort: small
parent: "01kxfmdyt"
dependencies: []
tags: ["bridge", "docs"]
touches: ["bridge", "docs"]
created_at: 2026-07-30
completed_at: 2026-07-30
---

# Add a docs site (VitePress) page for the signal bridge

## Objective

Give the signal bridge a presence on the VitePress docs site. This was
**explicitly deferred** by the bridge documentation task (`01kys736w`): the
bridge has zero presence in `docs/` today, `bridges/bridge/README.md` is the
comprehensive home, and the bridge is unreleased — so a public docs-site page
would have documented a moving target.

**Gate: do this when the bridge nears release.** Until then the README plus the
`bridges/` row in the root `README.md` Project Structure table cover discovery.
Pick this up alongside the v0.1 docs/publishing push (or once the connector set —
MIDI, OSC, MQTT `01kxtrwyy`, DMX/Art-Net `01kxtrx3v`, Serial `01kxtrxas` — is
stable enough that the page won't churn).

Keep `bridges/bridge/README.md` the single source of truth for exhaustive
per-connector reference; the docs page should introduce the bridge, link out to
the README, and fit the docs site's voice rather than duplicate it.

## Tasks

- [x] Add a bridge page under `docs/` (e.g. `docs/bridge/index.md` or a
      top-level `docs/bridge.md`, matching how the site organizes other sections):
      what the bridge is, the `<connector> <in|out|both>` model, the direction
      convention, and short per-connector pointers — linking to
      `bridges/bridge/README.md` for the full reference rather than duplicating it.
- [x] Wire the page into the site nav and/or sidebar in
      `docs/.vitepress/config.ts`.
- [x] Cross-link: add a docs-site link from `bridges/bridge/README.md` and ensure
      the page is reachable from the docs landing/index.
- [x] Match the docs site's existing voice and the nearest analogous section
      (e.g. how the SDKs/servers are introduced).

## Acceptance Criteria

- A bridge page exists under `docs/` and renders in a local VitePress build.
- The page is wired into the site nav/sidebar via `docs/.vitepress/config.ts` and
  is reachable from the docs index.
- The page introduces the bridge and links to `bridges/bridge/README.md` for the
  full per-connector reference (no wholesale duplication).
- Docs match the site's existing voice and structure.
