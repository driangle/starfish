---
id: "01ky7tg02"
title: "Three.js adapter: remote media as video textures"
status: completed
priority: low
effort: small
phase: mvp
dependencies: ["01ky76496"]
tags: ["adapter", "threejs", "media", "webrtc"]
touches: ["adapters"]
created_at: 2026-07-23
completed_at: 2026-07-25
---

# Three.js adapter: remote media as video textures

## Objective

Add helpers to the Three.js adapter (`adapters/threejs/`) on top of the TypeScript
SDK media API (`01ky76496`) so remote peer media can be applied to scene materials
as video textures with minimal code. Follows
`protocol/rfcs/0001-realtime-media.md`.

## Tasks

- [x] Add a helper to share local media (camera/mic or `canvas.captureStream()`)
      with the SDK scope options (session / subset / topic).
- [x] Map remote streams to `THREE.VideoTexture` (via a backing `<video>` element),
      keyed by peer/topic, with lifecycle handling (dispose on peer leave).
- [x] Provide a small convenience for attaching a peer's texture to a material.
- [x] Update the Three.js adapter example project to demo peers' video on 3D objects.
- [x] Lint/type/test green.

## Acceptance Criteria

- Remote peer media renders as a `VideoTexture` and disposes correctly on leave.
- A few lines suffice to put a peer's stream on a mesh.
- Example demonstrates the flow; consistent with the SDK media API.
- `taskmd validate` passes.
