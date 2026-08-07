---
id: "01kyfad04"
phase: mvp
title: "Improve API consistency and ergonomics in TS SDK"
status: completed
priority: medium
dependencies: ["01kxnr7p9"]
tags: ["typescript", "sdk", "api", "ts-api-review"]
touches: ["sdk/typescript", "adapters", "docs"]
created_at: 2026-07-26
completed_at: 2026-08-05
---

# Improve API consistency and ergonomics in TS SDK

## Objective

Resolve the cross-cutting consistency findings from the API review
(`docs/internal/api-reviews/2026-07-26-ts-sdk.md`): **M1, M2, M13, M14**. The same concepts are
handled differently across the surface, which forces consumers to learn several
mental models for one idea.

## Tasks

- [x] **M1** Unify "RTC not enabled" handling: converted the throwing `media` getter to
      `getMedia(): Media | null`. One documented convention — accessors (`getMedia`,
      `rtcPeers$`, `getPeerConnection`) return `null` when RTC is off; action methods
      (`connectRTC`/`disconnectRTC`) throw `RTC_NOT_ENABLED`
- [x] **M2** Resolved the two `on()` methods: renamed `StarfishClient.on(callback)` to
      `onFrame(callback)`; replaced `Media.on("stream"|"streamended", cb)` with reactive
      `streamAdded$` / `streamEnded$` streams (exposed on `Media` + `MediaReceiver`)
- [x] **M13** Aligned the injected-factory seams: `StarfishClientOptions.ws` →
      `webSocketFactory`; `RTCOptions.factory` → `peerConnectionFactory` (now optional,
      defaults to global `RTCPeerConnection` via `peer-connection-factory.ts`). Added a
      real `IceServer` type (`rtc-types.ts`), replacing `any[]` on `RTCOptions.iceServers`
      and the factory config; added `NO_RTC` error code
- [x] **M14** Made subsystem layering consistent: exposed `client.topics` and
      `client.messaging` as first-class objects and removed the flattened methods
      (`subscribe`/`unsubscribe`/`publish`/`topic$`/`send`/`broadcast`/`messages$`/
      `messagesFrom$`). Exported `Topics`, `Messaging`, `State` from `index.ts`
- [x] Updated `index.ts` exports and all affected examples, adapters, and docs
- [x] Ran the SDK verification suite (`npm run check`, `lint`, `format:check`, `test`) — all pass

## Acceptance Criteria

- One consistent convention for the RTC-disabled case, documented; no throwing getter
- A single `on`/event paradigm; media exposes reactive streams like other subsystems
- Factory seams share naming/optionality; ICE servers have one typed config path
- Subsystem access follows one layering pattern with exported types
- All four SDK checks pass
