---
id: "76497"
title: "Repo hygiene: remove abandoned archive/, reconcile package versions, trim disproportionate ceremony"
status: completed
dependencies: []
tags: ["documentation"]
touches: ["docs", "tooling"]
sync_source: github
external_id: "29"
phase: critical-feedback
completed_at: 2026-08-02
---

## Summary

Several housekeeping items add weight and incoherence disproportionate to an unreleased 0.0.x project. Grouped here since they're all low-risk cleanup; split into separate issues if preferred.

## Items

### 1. Remove the abandoned `archive/` Scala prototype
`archive/` ships ~1,000 LOC of an abandoned `org.driangle.starfish` Scala + JS + Java prototype (Play JSON, sbt), whose entire `README.md` is one line: `sbt "+publishLocal"`. Dead code with no build wiring into the monorepo. It belongs in git history, not the working tree.

### 2. Reconcile incoherent package versions
Packages of one "v0.1" release carry mismatched versions — `0.0.0`, `0.0.1`, `0.0.2`, `0.1.0` across the components in `.release.conf`. Pick a single coherent pre-release version (or an intentional per-package scheme) and align them. The release script bumps these in lockstep, so the drift is a starting-state issue.

### 3. Trim documentation/task ceremony
Markdown outnumbers TypeScript source, and ~65% of it is the `tasks/` system (218 files; 161 completed). Much is mechanically combinatorial — one design decision exploded into N near-identical per-language task files (e.g. 8 near-duplicate integration-test tasks, 13 `refactor-*-for-project-model`, per-adapter fix triplets). Additionally, `docs/competing-software/` (16 files), a 7-phase roadmap to v0.5 + SFU, and named-scenario marketing fiction (`scenarios/`) are vision/marketing padding out of proportion to a protocol with zero users.

Suggested: collapse combinatorial task families into single parameterized tasks, and move roadmap/competitor/scenario material into a clearly-labeled `vision/` area (or trim) so it isn't mistaken for shipped state.

## Note (context, not a task)

Strategically, every drift bug (#1–#3, #5) and parity gap (#6) is a maintenance tax of running five hand-written SDKs + three servers before there are users. Worth weighing depth-first (harden one SDK + one server, get users) against continued breadth — but that's a direction call, captured here for the record.

---
Source: https://github.com/driangle/starfish/issues/29
