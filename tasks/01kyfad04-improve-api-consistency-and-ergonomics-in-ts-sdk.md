---
id: "01kyfad04"
phase: mvp
title: "Improve API consistency and ergonomics in TS SDK"
status: pending
priority: medium
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "api", "ts-api-review"]
created_at: 2026-07-26
---

# Improve API consistency and ergonomics in TS SDK

## Objective

Resolve the cross-cutting consistency findings from the API review
(`docs/internal/api-reviews/2026-07-26-ts-sdk.md`): **M1, M2, M13, M14**. The same concepts are
handled differently across the surface, which forces consumers to learn several
mental models for one idea.

## Tasks

- [ ] **M1** Unify "RTC not enabled" handling (`client.ts:176-193`): today `rtcPeers$`
      and `getPeerConnection()` return `null`, while `connectRTC`/`disconnectRTC` and
      the `media` **getter** throw. Pick one convention; convert the throwing `media`
      getter to a method `getMedia()` or return `Media | null`
- [ ] **M2** Resolve the two `on()` methods: rename `StarfishClient.on(callback)`
      (all-frames, no event name) to `onFrame`/`subscribeFrames`; replace
      `Media.on("stream"|"streamended", cb)` with `streamAdded$` / `streamEnded$`
      streams so media events compose with the rest of the reactive surface
- [ ] **M13** Align the injected-factory seams: `StarfishClientOptions.ws?` (optional,
      `ws`) vs `RTCOptions.factory` (required, `factory`) — unify naming/optionality;
      collapse the duplicate `iceServers` config paths into one and introduce a real
      `IceServer` type (replace `any[]`)
- [ ] **M14** Make subsystem layering consistent: `presence`/`pool`/`media` are
      first-class objects but topics/messaging/data are flattened onto the client with
      unexported classes. Pick one pattern (expose `client.data`/`client.messaging`/
      `client.topics` as objects, or flatten all) and export the corresponding types
- [ ] Update `index.ts` exports and any examples/docs affected by the renames
- [ ] Run the SDK verification suite (`npm run check`, `lint`, `format:check`, `test`)

## Acceptance Criteria

- One consistent convention for the RTC-disabled case, documented; no throwing getter
- A single `on`/event paradigm; media exposes reactive streams like other subsystems
- Factory seams share naming/optionality; ICE servers have one typed config path
- Subsystem access follows one layering pattern with exported types
- All four SDK checks pass
