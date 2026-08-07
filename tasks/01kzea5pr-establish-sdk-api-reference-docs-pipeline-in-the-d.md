---
id: "01kzea5pr"
title: "Establish SDK API-reference docs pipeline in the docs site"
status: completed
priority: low
type: docs
effort: medium
phase: mvp
dependencies: ["01kx1s2ca"]
tags: ["docs", "api-reference", "tooling"]
touches: ["docs", "tooling"]
context: ["docs/.vitepress/config.ts", "docs/reference/index.md", "docs/package.json"]
created_at: 2026-08-07
completed_at: 2026-08-07
---

# Establish SDK API-reference docs pipeline in the docs site

## Objective

Set up the shared scaffolding that lets each SDK publish a generated,
javadoc-style API reference under the main VitePress docs site — **without** the
five per-SDK tasks having to touch any shared file. This task owns every
cross-cutting change (nav, sidebar, landing pages, build aggregation,
`.gitignore`) so the language tasks stay fully isolated inside their own
`sdks/<lang>/` directories.

This is the foundation task; the five per-SDK generation tasks
(`01kzea5xb`, `01kzea5xc`, `01kzea5xd`, `01kzea5xe`, `01kzea5xf`) all depend on
the contract defined here.

## Design / Contract

Each SDK's native generator emits a **self-contained static HTML site** into a
gitignored, per-SDK output slot that VitePress serves as static assets:

```
docs/public/api/typescript/   ->  served at /starfish/api/typescript/
docs/public/api/go/           ->  served at /starfish/api/go/
docs/public/api/python/       ->  served at /starfish/api/python/
docs/public/api/swift/        ->  served at /starfish/api/swift/
docs/public/api/jvm/          ->  served at /starfish/api/jvm/
```

Build aggregation is **convention-based** so SDK tasks never edit a shared build
file: the docs build discovers and invokes a conventional per-SDK doc target
(e.g. a `docs-api` Makefile target, or a `docs:api` npm/gradle task) inside each
`sdks/<lang>/`, then copies that generator's output into
`docs/public/api/<lang>/`. Each SDK task's only responsibility is to (a) produce
static HTML and (b) expose the conventional target — both inside its own project
dir.

## Tasks

- [x] Decide and document the static-HTML + `docs/public/api/<lang>/` convention
      in a short `docs/reference/sdk-api-conventions.md` (or a section in the
      contributor guide) so each SDK task has an exact target to hit
- [x] Create the `/reference/` landing surface for SDK API refs: replace the
      "Coming soon" list in `docs/reference/index.md` with links to each SDK's
      generated reference, and add an `docs/reference/sdk-api.md` index page
      describing the five references and how they are generated
- [x] Add nav + sidebar entries in `docs/.vitepress/config.ts` for all five SDK
      references (link out to `/api/<lang>/`), including entries for SDKs whose
      generator has not landed yet
- [x] Add lightweight placeholder pages under each `docs/public/api/<lang>/`
      (or a build-time guard) so the site links do not 404 before the
      generators are wired up
- [x] Add the aggregation step: a top-level `docs:api` build script (in
      `docs/package.json` and/or a `Makefile` target) that runs each SDK's
      conventional doc target and copies output into `docs/public/api/<lang>/`;
      wire it to run before `docs:build`
- [x] Gitignore generated output (`docs/public/api/*/`) so built HTML is never
      committed; keep placeholder pages tracked
- [x] Document the convention for SDK task authors (what target name to expose,
      where output must land) in the conventions doc above

## Acceptance Criteria

- The docs site has a discoverable "SDK API Reference" area (nav + sidebar +
  landing page) with a slot for each of the five SDKs
- Running the docs build regenerates every wired SDK's reference and serves it
  under `/starfish/api/<lang>/`; missing generators degrade gracefully (no 404,
  clear "not yet generated" placeholder)
- A single documented convention exists such that a per-SDK task can plug in by
  editing **only** files under its own `sdks/<lang>/` directory
- Generated HTML is gitignored; nothing under `docs/public/api/*/` is committed
- `docs/reference/index.md` no longer lists the SDK APIs as "Coming soon"
