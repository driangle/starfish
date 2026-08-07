---
id: "01ky9ne2t"
title: "Add realtime media to API reference documentation"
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

# Add realtime media to API reference documentation

## Objective

Add a complete API reference page for the realtime media plane shipped in
`01ky76496`, following the existing `docs/reference/pool.md` precedent (full API,
types, protocol frames). Covers the TypeScript SDK first; leave clearly-marked
room for other SDKs once they gain RTC.

## Tasks

- [x] Add `docs/reference/media.md` documenting the `client.media` surface:
      `share(stream, opts?)` and `ShareOptions` (`to`, `topic`, reserved
      `simulcast`); the `Publication` interface (`id`, `setEnabled`,
      `replaceTrack`, `stop`); `subscribe`/`unsubscribe`; `on("stream"|"streamended")`;
      `remote$: Observable<RemoteStream[]>`; and `client.getPeerConnection(peerId)`.
- [x] Document the `RemoteStream { peerId, topic, stream }` shape and the three
      scopes (session / audience / topic) with their resolution semantics.
- [x] Document the `media.map` control frame (spec §18.4) and the
      `welcome.media` capability block (§18.5) as the protocol surface.
- [x] Note the SFU-ready seams (declarative scope, reserved `simulcast`/`quality`,
      endpoint-neutral signaling) as forward-compatibility, not current features.
- [x] Update `docs/reference/index.md` — move media out of "Coming soon" and link
      the new page; register it in `docs/.vitepress/config.ts`.
- [x] Ensure code snippets/types match the shipped SDK (`sdks/typescript/src`);
      docs build with no broken links.

## Acceptance Criteria

- `docs/reference/media.md` documents the full `client.media` API, `RemoteStream`,
  the three scopes, and `getPeerConnection`, consistent with the shipped types.
- The `media.map` frame and `welcome.media` capability are documented from the spec.
- Reference index links the page (no longer "coming soon"); nav updated.
- Types/snippets match `sdks/typescript/src`; docs site builds cleanly.
- `taskmd validate` passes.
