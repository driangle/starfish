---
id: "76499"
title: "README/docs understate the inventory and advertise a non-existent message schema"
status: completed
dependencies: []
tags: ["documentation"]
touches: ["docs"]
sync_source: github
external_id: "27"
phase: critical-feedback
completed_at: 2026-08-02
---

## Summary

The top-level README and other docs describe a component set that does not match what the repo actually contains, and advertise a "message schema" that isn't there. Three different component lists appear across README / CLAUDE.md / docs.

## Evidence

- `README.md:14` lists SDKs as "(TypeScript, Python, Go)" but `sdks/` also contains **Swift** (~66 files) and **JVM/Kotlin** (~45 files).
- `README.md:15` lists servers as "(TypeScript, Go)" but `servers/python` exists and is exercised in the CI integration matrix.
- `README.md:13` advertises `protocol/` as "specification **and message schema**," but `protocol/schema/` is empty (see #4).
- The component list in `docs/` (e.g. competing-software pages) differs again.

## Impact

Readers and prospective users get an inconsistent, understated picture of what's built. The Swift and JVM SDKs and the Python server are invisible in the front-door docs despite being real and tested.

## Suggested fix

Reconcile the component inventory in one place and reference it everywhere:
- SDKs: TypeScript, Go, Python, Swift, JVM/Kotlin (note JVM omits WebRTC/media by design).
- Servers: TypeScript, Go, Python (note Python's reduced scope per #6, until closed).
- Drop the "message schema" claim until #4 lands, or land #4.

---
Source: https://github.com/driangle/starfish/issues/27
