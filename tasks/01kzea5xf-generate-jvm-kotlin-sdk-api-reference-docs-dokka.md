---
id: "01kzea5xf"
title: "Generate JVM/Kotlin SDK API reference docs (Dokka)"
status: completed
priority: low
type: docs
effort: small
phase: mvp
dependencies: ["01kzea5pr"]
tags: ["docs", "api-reference", "sdk-jvm"]
touches: ["sdk/jvm"]
context: ["sdks/jvm/build.gradle.kts", "sdks/jvm/src"]
created_at: 2026-08-07
completed_at: 2026-08-07
---

# Generate JVM/Kotlin SDK API reference docs (Dokka)

## Objective

Produce a javadoc-style API reference for the JVM/Kotlin SDK from its existing
KDoc comments using [Dokka](https://kotlinlang.org/docs/dokka-introduction.html),
emitting static HTML into the docs-site slot defined by the foundation task
(`01kzea5pr`). Dokka's HTML format (or the javadoc-style format) is the
appropriate output.

All work stays inside `sdks/jvm/` — no shared docs/build files.

## Tasks

- [x] Apply the Dokka Gradle plugin in `sdks/jvm/build.gradle.kts`
- [x] Configure the Dokka task's output directory / add the conventional doc
      target (per the foundation's convention) so generated HTML lands in
      `docs/public/api/jvm/`
- [x] Verify the reference covers the public Kotlin API surface with KDoc
      rendered and package/module structure intact
- [x] Confirm the docs-site aggregation picks it up and it serves under
      `/starfish/api/jvm/`

## Acceptance Criteria

- Running the SDK's Dokka doc target generates a self-contained HTML API
  reference from the Kotlin source's KDoc
- Output lands in `docs/public/api/jvm/` and is reachable from the docs site's
  SDK API Reference section
- Only files under `sdks/jvm/` are added/modified by this task
