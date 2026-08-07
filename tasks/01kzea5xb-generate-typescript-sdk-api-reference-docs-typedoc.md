---
id: "01kzea5xb"
title: "Generate TypeScript SDK API reference docs (TypeDoc)"
status: completed
priority: low
type: docs
effort: small
phase: mvp
dependencies: ["01kzea5pr"]
tags: ["docs", "api-reference", "sdk-typescript"]
touches: ["sdk/typescript"]
context: ["sdks/typescript/package.json", "sdks/typescript/src"]
created_at: 2026-08-07
completed_at: 2026-08-07
---

# Generate TypeScript SDK API reference docs (TypeDoc)

## Objective

Produce a javadoc-style API reference for the TypeScript SDK from its existing
JSDoc comments using [TypeDoc](https://typedoc.org/), emitting static HTML into
the docs-site slot defined by the foundation task (`01kzea5pr`).

All work stays inside `sdks/typescript/` — this task must not edit shared docs
or build files; it plugs into the docs build via the conventional per-SDK doc
target defined by the foundation.

## Tasks

- [x] Add `typedoc` as a dev dependency in `sdks/typescript/package.json`
- [x] Add a `typedoc.json` (entry point = the SDK's public entry, e.g.
      `src/index.ts`; exclude internals/tests) configured to emit static HTML
- [x] Add the conventional doc target (per the foundation's convention, e.g. a
      `docs:api` npm script) that outputs to `docs/public/api/typescript/`
- [x] Verify the generated reference covers the public surface (client, session,
      topics, presence, data, media) and renders standalone
- [x] Confirm the docs-site aggregation picks it up and it serves under
      `/starfish/api/typescript/`

## Acceptance Criteria

- Running the SDK's doc target generates a self-contained HTML API reference
  from the TS source's JSDoc
- Output lands in `docs/public/api/typescript/` and is reachable from the docs
  site's SDK API Reference section
- Only files under `sdks/typescript/` are added/modified by this task
