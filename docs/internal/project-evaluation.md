# Starfish — Project Evaluation

_Reviewed: 2026-08-01 · Scope: whole repository (protocol, 5 SDKs, 3 servers, adapters, bridge, docs, CI, process)_

A critical, evidence-based assessment of the project as of commit `de045d2`.
Every weakness below is filed as a tracked issue; issue numbers are linked
inline. Findings were verified against the source, and the tests/integration
matrix were run locally to confirm the positive claims.

## Summary

Starfish is **technically real and unusually complete for its age** — working
code, passing cross-language tests, and a coherent protocol — built by a single
author over roughly one week. It is held back by three things: **hand-maintained
multi-SDK drift with no schema or conformance safety net** (with several
concrete, live bugs), **overstated parity** between implementations, and a
**documentation/process apparatus inflated well past what a pre-release 0.0.x
project needs**, including outright fictional docs.

- **What works:** the protocol design, the reference SDKs/servers, and the
  end-to-end test story are genuine — not scaffolding.
- **What to fix first:** the cross-SDK wire drift (§3.1) — it is the highest-risk
  area and the current test matrix has a blind spot that lets it through.
- **Root cause of the drift class:** five SDKs hand-tracking a prose spec with
  no machine-readable schema and no cross-SDK conformance vectors.

---

## 1. What the project is

A transport-neutral realtime protocol for creative coding: one canonical message
envelope over WebSocket (with optional WebRTC), providing sessions, pools /
matchmaking, topic pub/sub, presence, direct + broadcast messaging, shared-data
operations, event streams, and a Project control plane.

The repo ships:

- **5 client SDKs** — TypeScript, Go, Python, Swift, JVM/Kotlin
- **3 servers** — TypeScript, Go, Python
- **Adapters** — p5.js, Three.js, TouchDesigner
- **A signal bridge** — MIDI / OSC into topics
- Examples per SDK/adapter, a VitePress docs site, and per-component release CI

Scale: ~1,110 tracked files, 50 commits, single author, built 2026-07-25 → 07-31.

## 2. What genuinely works

This is not a demo or scaffolding. Verified locally:

- **Tests pass across the board.** TypeScript SDK 300/300, Python SDK 200/200,
  Go SDK green.
- **The cross-language conformance matrix actually runs.** Spinning up the Go
  server and running the TypeScript protocol suite against it: **99/99 passing**,
  including real reconnect-resume and a 30-second disconnect-timeout path. CI
  wires a full 5-SDK × 3-server matrix, each target self-managing the server
  lifecycle.
- **The protocol spec is serious** (107 KB): a clean two-plane split (out-of-band
  HTTP control plane for Projects; realtime WS/WebRTC data plane), one envelope
  across all transports, and thought-through version negotiation, reconnection,
  optimistic concurrency, and matchmaking modes.
- **Servers are real, not stubbed.** No `TODO`/`panic`/`NotImplemented` markers
  in server code. Go (~4,400 LOC) is the reference; TS matches it and leads on
  tests. Both implement conflict resolution and pool matchmaking properly.
- Real CI, per-component release pipelines, Docker publish, and pre-commit hooks.

For a one-week solo effort, breadth-with-working-tests is the standout. Most
projects this ambitious are mostly aspiration.

## 3. Weaknesses

### 3.1 Cross-SDK drift the conformance matrix doesn't catch — **most important**

Five hand-written SDKs track a **prose** spec with **no shared machine-readable
schema** (`protocol/schema/` is empty despite the README advertising one) and
**no shared test vectors**. The matrix tests each SDK against *servers*, but not
SDKs against each other's exact wire output — so they have quietly diverged:

- **`session.join` `create` default differs by language.** TS
  (`sdks/typescript/src/session.ts:40`) and Python default `create: true`; Go
  (`sdks/golang/starfish/session.go:45-66`) omits `create` unless explicitly set
  (zero-value `false`). The same no-argument `join("room")` auto-creates a room
  from TS/Python but can hit `session.not_found` from Go.
  → [#1](https://github.com/driangle/starfish/issues/1)
- **Python's conflict handling is dead code.** The spec
  (`protocol/spec/starfish-v0.1.md:1840`) defines `"code": "data.conflict"` with
  `details.actualVersion` / `currentData`. Python (`sdks/python/starfish/data.py:110-111`)
  checks `err.code == "conflict"` (never matches) and reads
  `details.currentVersion` (wrong location and name). Optimistic-concurrency
  recovery silently never fires, and no test exercises it.
  → [#2](https://github.com/driangle/starfish/issues/2)
- **TS/Python drop `op` and `updatedBy`** from data-change events
  (`sdks/typescript/src/data.ts:24`, `sdks/python/starfish/data.py:59`); Go keeps
  them. Consumers in two of three SDKs cannot tell what changed or who changed it.
  → [#3](https://github.com/driangle/starfish/issues/3)
- **Python adds a non-spec `transport` header field** (`sdks/python/starfish/types.py:98`),
  which no other SDK emits and the spec does not define.
  → [#25](https://github.com/driangle/starfish/issues/25)

These survive precisely because the impressive-looking matrix has a coverage
blind spot: no SDK-to-SDK byte comparison, and the conflict path is untested.
**This is the class to fix at the root** — a machine-readable schema plus
language-neutral conformance vectors would reject all of the above.
→ [#24](https://github.com/driangle/starfish/issues/24)

### 3.2 Parity is claimed but not real, and the README misstates the inventory

- The **Python server** lags materially: no Project control-plane, no pluggable
  auth (hardcodes `authenticated = True`,
  `servers/python/src/starfish_server/handler_connection.py:108`), and missing
  `topic.register/unregister` + `rtc.connected/disconnected` handlers
  (`handler.py:57-115`).
  → [#26](https://github.com/driangle/starfish/issues/26)
- The **JVM SDK** intentionally omits WebRTC/media — reasonable, but it is
  parity-in-name-only.
- The **README** lists SDKs as "(TypeScript, Python, Go)" and servers as
  "(TypeScript, Go)" — silently omitting the Swift and JVM SDKs *and* the Python
  server, all of which exist and run in CI. Three different component lists
  appear across README / CLAUDE.md / docs.
  → [#27](https://github.com/driangle/starfish/issues/27)

### 3.3 Documentation and process ceremony out of proportion

Markdown outnumbers TypeScript source, and ~65% of it is the `tasks/` system
(218 files; 161 completed). Beyond that:

- **A fictional `docs/guide/migration-v1-v2.md`** claims "All SDKs have been
  updated to v2." There is no v1 or v2 — the spec is v0.1, packages are 0.0.x,
  and `CLAUDE.md` explicitly says nothing is released and migration notes aren't
  needed. → [#28](https://github.com/driangle/starfish/issues/28)
- **Stale api-review line citations** (e.g. a `types.ts:77` reference that no
  longer points where the doc says). The reviews are genuine engineering, but the
  citations rot silently. → [#28](https://github.com/driangle/starfish/issues/28)
- **`archive/`** ships ~1,000 LOC of an abandoned Scala prototype in-tree — it
  belongs in git history. → [#29](https://github.com/driangle/starfish/issues/29)
- **Incoherent package versions**: 0.0.0 / 0.0.1 / 0.0.2 / 0.1.0 within one "v0.1"
  release. → [#29](https://github.com/driangle/starfish/issues/29)
- **Combinatorial task/marketing padding**: one design decision exploded into N
  near-identical per-language task files; plus a competitor matrix, a 7-phase
  roadmap to v0.5 + SFU, and named-scenario fiction — for a protocol with zero
  users. → [#29](https://github.com/driangle/starfish/issues/29)

### 3.4 Strategic: scope vs. purpose

Five SDKs, three servers, a control plane, WebRTC mesh, and an SFU roadmap — for
an unreleased creative-coding protocol with no users. The breadth is both the
achievement and the liability: every drift bug and parity gap above is a direct
maintenance tax on running five parallel hand-written implementations. Depth-first
(harden one SDK + one server, get real users, then expand) would likely have
surfaced these design questions earlier. This is a direction call, not a discrete
bug — recorded here and reflected in the framing of
[#24](https://github.com/driangle/starfish/issues/24) and
[#29](https://github.com/driangle/starfish/issues/29).

## 4. Bottom line

Technically real and unusually complete for its age. Highest-leverage next steps,
in order:

1. Introduce a shared machine-readable schema + cross-SDK conformance vectors and
   fix the drift bugs ([#24](https://github.com/driangle/starfish/issues/24),
   [#1](https://github.com/driangle/starfish/issues/1)–[#3](https://github.com/driangle/starfish/issues/3),
   [#25](https://github.com/driangle/starfish/issues/25)).
2. Reconcile the README/parity claims with reality, or finish the Python server
   ([#26](https://github.com/driangle/starfish/issues/26),
   [#27](https://github.com/driangle/starfish/issues/27)).
3. Delete the fictional/stale docs and `archive/`, and collapse the task
   combinatorics ([#28](https://github.com/driangle/starfish/issues/28),
   [#29](https://github.com/driangle/starfish/issues/29)).

## Appendix — issue index

| # | Title | Area |
|---|-------|------|
| [#1](https://github.com/driangle/starfish/issues/1) | `session.join` `create` default differs across SDKs | drift |
| [#2](https://github.com/driangle/starfish/issues/2) | Python data-save conflict handling is dead code | drift |
| [#3](https://github.com/driangle/starfish/issues/3) | TS & Python drop `op`/`updatedBy` from data-change events | drift |
| [#24](https://github.com/driangle/starfish/issues/24) | Adopt shared protocol schema + conformance vectors | root cause |
| [#25](https://github.com/driangle/starfish/issues/25) | Python SDK emits non-spec `transport` header field | drift |
| [#26](https://github.com/driangle/starfish/issues/26) | Python server not at parity (control-plane, auth, handlers) | parity |
| [#27](https://github.com/driangle/starfish/issues/27) | README/docs understate inventory + phantom schema | docs |
| [#28](https://github.com/driangle/starfish/issues/28) | Remove fictional & stale documentation | docs |
| [#29](https://github.com/driangle/starfish/issues/29) | Repo hygiene: archive/, versions, ceremony | chore |
