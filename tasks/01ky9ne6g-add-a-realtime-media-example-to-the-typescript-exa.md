---
id: "01ky9ne6g"
title: "Add a realtime media example to the TypeScript example project"
status: completed
priority: medium
effort: medium
phase: mvp
dependencies: ["01ky76496"]
tags: ["examples", "media", "typescript", "webrtc"]
touches: ["sdk/typescript"]
created_at: 2026-07-24
completed_at: 2026-07-24
---

# Add a realtime media example to the TypeScript example project

## Objective

Add a runnable example demonstrating the realtime media API (`client.media`) from
`01ky76496` to the TypeScript example project (`examples/typescript/`), matching
the existing headless-script pattern (one file per feature + a `package.json`
script + a README row), as was done for `pool-matchmaking.ts`.

Because media requires a WebRTC runtime with `MediaStream` support (absent in
plain Node), the example must supply an `rtc.factory` backed by a Node WebRTC
library (e.g. `@roamhq/wrtc` or `werift`) and a synthetic/generated track, so two
in-process clients can exchange a track headlessly against the local server —
consistent with how the other examples run against `ws://localhost:8080`.

## Tasks

- [x] Add `examples/typescript/src/media-sharing.ts`: two clients join a session,
      establish an RTC connection, client A `share`s a generated video track
      (session and/or topic scope), and client B logs the received
      `RemoteStream { peerId, topic }` from `media.on("stream")` / `media.remote$`.
- [x] Demonstrate the `Publication` handle (`setEnabled` mute, `replaceTrack`,
      `stop`) and clean teardown (`streamended` on stop/leave).
- [x] Wire a Node WebRTC `rtc.factory` and add the WebRTC dep to the example
      project's `package.json`; add a `"media-sharing": "node dist/media-sharing.js"`
      script.
- [x] Update `examples/typescript/README.md` (and `examples/README.md` if it lists
      per-feature demos) with a row/section for the media example, noting that in a
      browser you'd source the stream from `getUserMedia`/`canvas.captureStream()`.
- [x] Ensure the example builds and lints (`npm run build`, `npm run lint`,
      `npm run format:check`) and runs end-to-end against a local server.

## Acceptance Criteria

- `npm run media-sharing` (with a local server running) exchanges a track between
  two clients and prints the received `RemoteStream` tagged by peer/topic.
- The example exercises share (≥2 scopes), a `Publication` control, and teardown.
- Build/lint/format checks pass; README documents how to run it and the
  browser-vs-Node stream-source note.
- `taskmd validate` passes.
