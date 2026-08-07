---
id: "01kzea5xe"
title: "Generate Swift SDK API reference docs (DocC)"
status: completed
priority: low
type: docs
effort: medium
phase: mvp
dependencies: ["01kzea5pr"]
tags: ["docs", "api-reference", "sdk-swift"]
touches: ["sdk/swift"]
context: ["sdks/swift/Package.swift", "sdks/swift/Sources/StarfishClient"]
created_at: 2026-08-07
completed_at: 2026-08-07
---

# Generate Swift SDK API reference docs (DocC)

## Objective

Produce a javadoc-style API reference for the Swift SDK from its existing `///`
DocC doc comments using [DocC](https://www.swift.org/documentation/docc/) via
the [swift-docc-plugin](https://github.com/apple/swift-docc-plugin), emitting a
**static-hostable** HTML archive into the docs-site slot defined by the
foundation task (`01kzea5pr`).

All work stays inside `sdks/swift/` — no shared docs/build files.

## Tasks

- [x] Add `swift-docc-plugin` as a package dependency in
      `sdks/swift/Package.swift`
- [x] Add the conventional doc target (per the foundation's convention) that
      runs `swift package generate-documentation` with the static-hosting
      transform (correct `--hosting-base-path`, e.g. `/starfish/api/swift`) and
      outputs the archive to `docs/public/api/swift/`
- [x] Verify the reference covers the public `StarfishClient` surface
      (Connection, Publication, RTCMedia, etc.) with symbol docs rendered
- [x] Confirm the docs-site aggregation picks it up and it serves under
      `/starfish/api/swift/`

## Acceptance Criteria

- Running the SDK's doc target generates a static-hostable DocC HTML archive
  from the Swift source's doc comments
- Output lands in `docs/public/api/swift/` (with base path aligned to the docs
  site) and is reachable from the docs site's SDK API Reference section
- Only files under `sdks/swift/` are added/modified by this task
