---
title: "Implement JVM SDK"
id: "01kxbrhex"
status: completed
priority: low
type: feature
tags: ["sdk", "jvm"]
touches: ["sdk/jvm"]
created_at: "2026-07-12"
phase: mvp
completed_at: 2026-07-30
---

# Implement JVM SDK

## Objective

Implement a JVM-based client SDK for the Starfish protocol (v0.1) as defined in `protocol/spec/starfish-v0.1.md`. The exact JVM language (Kotlin, Java, Scala, etc.) is TBD — choose the best fit during implementation. This SDK follows the same patterns as the TypeScript, Python, and Go SDKs. Located in `sdks/jvm/` (or language-specific directory once decided).

## Tasks

- [x] Evaluate JVM language choice (Kotlin, Java, Scala) and document decision
- [x] Set up project with build tooling (Gradle/Maven, dependencies, package structure)
- [x] Define core types: `StarfishFrame`, `StarfishError`, `Options`, `Delivery`
- [x] Implement `StarfishClient` class with WebSocket connection lifecycle
- [x] Implement `client.hello` / `server.welcome` handshake
- [x] Implement reconnection with `resumeToken` support
- [x] Implement session management (`join`, `leave`)
- [x] Implement topic pub/sub (`subscribe`, `unsubscribe`, `publish`)
- [x] Implement direct messaging (`send`)
- [x] Implement broadcast (`broadcast` with `includeSelf` option)
- [x] Implement presence (`presenceSet`, presence callbacks/reactive streams)
- [x] Implement shared data operations (`save`, `get` with all ops and optimistic concurrency)
- [x] Implement heartbeat (application-level `ping`/`pong`)
- [x] Implement clock sync (`clockSync`, `clockNow`, `clockOffset`)
- [x] Implement event filtering (reactive streams or callback-based)
- [x] Implement message ID generation and `replyTo` correlation
- [x] Implement transport selection logic
- [x] Add payload size validation per protocol limits
- [x] Write unit tests for message framing and type rewriting
- [x] Write integration tests for session lifecycle and pub/sub
- [x] Write integration tests for data operations

## Acceptance Criteria

- Client can connect, handshake, join/leave sessions over WebSocket
- Topic pub/sub works with correct type rewriting
- Direct messaging and broadcast deliver correctly
- Presence updates are sent and received
- Shared data operations work with all ops including optimistic concurrency
- Clock sync estimates server time offset
- Reconnection with `resumeToken` restores state
- Idiomatic JVM API (coroutines/reactive depending on language choice)
- All payload size limits are enforced
- API matches the SDK reference in spec section 22
