---
title: "Docker image for Starfish bridge"
id: "01kxgjd4y"
status: pending
priority: low
type: chore
tags: ["docker", "ci", "deployment", "bridge"]
touches: ["bridge", "tooling"]
dependencies: ["01kxfmdyt"]
phase: mvp
created_at: "2026-07-14"
---

# Docker image for Starfish bridge

## Objective

Create a Docker image for the Starfish bridge CLI (`bridges/bridge/`) and publish
it to GitHub Container Registry (ghcr.io). The bridge proxies external signal
protocols (MIDI, OSC, MQTT, DMX/Art-Net, Serial) in and out of starfish topics and
needs to be deployable as a standalone container.

This task depends on the bridge implementation itself (`01kxfmdyt`).

**The bridge is Go** (a static binary — see the core task `01kxtrwnb`), so the
image is trivially small: mirror the Go server's multi-stage `Dockerfile`
(`servers/golang/Dockerfile`), building the binary with `go build -o
starfish-bridge .` and copying it into a `scratch`/`distroless` runtime stage. No
Node runtime or `npm install`.

### Hardware-access caveat

Containerization realistically targets the **network** connectors (OSC, MQTT,
Art-Net) — those need only network access. The **MIDI** and **Serial** connectors
require host hardware device access (`/dev/snd`, ALSA sequencer, `/dev/ttyUSB*`,
`/dev/ttyACM*`), which means `--device` passthrough (and often `--group-add`) at
`docker run` time. Document this; do not try to bake device access into the image.

Note also: unlike the servers, the bridge is a CLI with a required
`<connector> <direction>` invocation and no default long-running mode — the
container's entrypoint is `starfish-bridge`, with the connector/direction/flags
supplied as `docker run` arguments (or via env vars mapped to flags).

## Tasks

- [ ] Create a `Dockerfile` in `bridges/bridge/` with a multi-stage build
      (build stage on `golang:1.26-alpine` running `go build`; runtime stage on
      `scratch` or `gcr.io/distroless/static` carrying only the static binary)
- [ ] Add a `.dockerignore` to exclude the built binary and dev/test artifacts
- [ ] Set the entrypoint to `starfish-bridge` so connector/direction/flags are
      passed as container args
- [ ] Add a GitHub Actions release workflow that triggers on the bridge's own
      `v*` tag and builds/pushes the image by **calling the reusable workflow**
      `.github/workflows/docker-publish.yml` (`uses:` + `with: {context, image,
      tag-prefix}`) rather than re-inlining the ghcr.io login/version/build steps
      — see the server release workflows for the caller pattern
- [ ] Ensure the container is configurable via CLI args (and/or env vars mapped to
      the common flags: `--server`, `--session`, `--topic`, …)
- [ ] Document `--device` passthrough for the MIDI/Serial connectors in the README
- [ ] Verify the image starts and a network connector (e.g. OSC or MQTT) can
      connect to a running Starfish server

## Acceptance Criteria

- A `Dockerfile` exists in `bridges/bridge/` that produces a minimal image from
  the static Go binary (multi-stage; `scratch`/`distroless` runtime)
- A GitHub Actions workflow builds and pushes the image to
  `ghcr.io/driangle/starfish-bridge` on `v*` tag pushes, reusing the shared
  `.github/workflows/docker-publish.yml` reusable workflow (task `01kyrzm6f`)
  instead of duplicating the login/version/build/push steps
- The container runs `starfish-bridge` as its entrypoint and accepts the
  connector, direction, and flags as `docker run` arguments (server/session/topic
  configurable via flags or env vars)
- The MIDI/Serial hardware-access requirement (`--device` passthrough) is documented
- The image size is kept small (multi-stage build, minimal/`scratch` base)
