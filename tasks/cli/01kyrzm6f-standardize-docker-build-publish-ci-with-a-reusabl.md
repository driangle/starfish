---
id: "01kyrzm6f"
title: "Standardize Docker build/publish CI with a reusable workflow"
status: completed
priority: low
type: chore
dependencies: ["01kxgjazj", "01kyrxw49", "01kyrxw48"]
tags: ["docker", "ci", "deployment"]
touches: ["tooling"]
phase: mvp
created_at: 2026-07-30
completed_at: 2026-07-30
---

# Standardize Docker build/publish CI with a reusable workflow

## Objective

Each dockerized project currently builds and pushes its own image to
`ghcr.io` on release, but the CI steps to do so (ghcr.io login → extract
version from tag → `docker/build-push-action`) are copy-pasted into every
release workflow:

- `release-server-golang.yml` — `ghcr.io/driangle/starfish-server`
- `release-server-python.yml` — `ghcr.io/driangle/starfish-server-python`
- `release-server-typescript.yml` — `ghcr.io/driangle/starfish-server-typescript`

Every future dockerized project (the pending bridge image `01kxgjd4y`, and
later Swift/JVM servers, etc.) would copy the same block again.

Extract the shared logic into a single **reusable GitHub Actions workflow**
that each release workflow calls with a couple of inputs. Publishing stays
**independent per project** — every project keeps its own `v*` tag trigger and
its own `check`/`publish`/`github-release` jobs; only the image build/push step
is centralized. This is a pure refactor: no change to what gets published, to
which registry, or on which tags.

## Tasks

- [x] Create a reusable workflow at `.github/workflows/docker-publish.yml`
      (`on: workflow_call`) that takes inputs for the build `context` and the
      target `image` name, logs in to `ghcr.io`, derives the version from the
      triggering tag, and pushes `<image>:<version>` and `<image>:latest`
- [x] Migrate `release-server-golang.yml`, `release-server-python.yml`, and
      `release-server-typescript.yml` to call the reusable workflow via
      `uses:` + `with:` instead of inlining the login/build/push steps
- [x] Ensure each caller keeps its own `v*` tag trigger and passes
      `packages: write` / `secrets: inherit` as needed for the reusable job
- [x] Point the pending bridge image task (`01kxgjd4y`) and any future
      dockerized-project release workflows at the same reusable workflow rather
      than re-inlining the steps
- [x] Verify a tag push (or `act`/dry run) still builds and pushes each image
      to the correct `ghcr.io/driangle/...` repo with `<version>` + `latest`

## Acceptance Criteria

- A single reusable workflow (`.github/workflows/docker-publish.yml`,
  `on: workflow_call`) encapsulates the ghcr.io login, version extraction, and
  build/push, parameterized by build context and image name
- The Go, Python, and TypeScript server release workflows call it instead of
  duplicating those steps; each still triggers on its own `servers/<lang>/v*`
  tag and publishes independently
- No change to published image names, tags (`<version>` + `latest`), registry,
  or trigger tags — behavior is identical, only the CI is DRY
- The pattern is documented/obvious enough that future dockerized projects
  (bridge, Swift, JVM, …) can adopt it by adding a small caller job
