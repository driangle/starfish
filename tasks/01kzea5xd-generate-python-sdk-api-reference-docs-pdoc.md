---
id: "01kzea5xd"
title: "Generate Python SDK API reference docs (pdoc)"
status: completed
priority: low
type: docs
effort: small
phase: mvp
dependencies: ["01kzea5pr"]
tags: ["docs", "api-reference", "sdk-python"]
touches: ["sdk/python"]
context: ["sdks/python/pyproject.toml", "sdks/python/starfish"]
created_at: 2026-08-07
completed_at: 2026-08-07
---

# Generate Python SDK API reference docs (pdoc)

## Objective

Produce a javadoc-style API reference for the Python SDK from its existing
docstrings using [pdoc](https://pdoc.dev/), emitting static HTML into the
docs-site slot defined by the foundation task (`01kzea5pr`). pdoc is preferred
for its zero-config static HTML output; Sphinx is an acceptable heavier
alternative if richer theming is wanted.

All work stays inside `sdks/python/` — no shared docs/build files.

## Tasks

- [x] Add `pdoc` as a dev/docs dependency in `sdks/python/pyproject.toml`
- [x] Add the conventional doc target (per the foundation's convention) that
      runs pdoc over the `starfish` package and outputs static HTML to
      `docs/public/api/python/`
- [x] Verify the reference covers the public surface (client, session, topics,
      presence, data, pool) with docstrings rendered
- [x] Confirm the docs-site aggregation picks it up and it serves under
      `/starfish/api/python/`

## Acceptance Criteria

- Running the SDK's doc target generates a self-contained HTML API reference
  from the Python source's docstrings
- Output lands in `docs/public/api/python/` and is reachable from the docs
  site's SDK API Reference section
- Only files under `sdks/python/` are added/modified by this task
