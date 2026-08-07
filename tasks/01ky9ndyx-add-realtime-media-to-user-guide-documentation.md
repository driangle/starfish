---
id: "01ky9ndyx"
title: "Add realtime media to user guide documentation"
status: completed
priority: medium
effort: small
phase: mvp
dependencies: ["01ky76496"]
tags: ["docs", "media", "webrtc"]
touches: ["docs"]
created_at: 2026-07-24
completed_at: 2026-07-24
---

# Add realtime media to user guide documentation

## Objective

Document the realtime media plane (`client.media`) delivered in `01ky76496` on the
VitePress docs-site so app developers can share and receive WebRTC `MediaStream`s.
Mirror how pool matchmaking was documented (guide page + cookbook recipe, wired
into the sidebar). Follows `protocol/rfcs/0001-realtime-media.md` and spec §18.

The media API is **browser-only** (needs `MediaStream`/WebRTC) and **mesh-only**
today; docs must set that expectation and note the SFU-ready seams without
implying an SFU exists yet.

## Tasks

- [x] Add a media cookbook recipe (`docs/cookbook/realtime-media.md`) covering:
      `client.media.share(stream, scope?)` for all three scopes (session / `to` /
      `topic`); the `Publication` handle (`setEnabled`, `replaceTrack`, `stop`);
      `subscribe(topic)`/`unsubscribe(topic)`; receiving via
      `media.on("stream"|"streamended", …)` and `media.remote$`; and the
      `client.getPeerConnection(peerId)` escape hatch.
- [x] Explain the addressing model (media mirrors data: broadcast / direct /
      topic) and the mesh scaling caveat (per-peer uploads; SFU is a later phase).
- [x] Note the browser-only requirement and how a stream is obtained
      (`getUserMedia`, `canvas.captureStream()`).
- [x] Cross-link from `docs/guide/api-overview.md` (and/or `core-concepts.md`) and
      the existing `docs/cookbook/webrtc-data-channels.md` recipe.
- [x] Register the new page(s) in `docs/.vitepress/config.ts` sidebar/nav next to
      "WebRTC Data Channels".
- [x] Build the docs (`npm run docs:build` or the repo's docs build) with no
      broken links or dead-link warnings.

## Acceptance Criteria

- A cookbook recipe documents share (all 3 scopes), the `Publication` handle,
  subscribe, and the remote `stream`/`streamended` + `remote$` receive paths.
- Docs state the browser-only + mesh-only constraints and the SFU-ready framing.
- New pages are reachable from the sidebar/nav and cross-linked appropriately.
- Docs site builds cleanly (no broken internal links).
- `taskmd validate` passes.
