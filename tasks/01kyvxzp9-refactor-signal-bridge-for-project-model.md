---
id: "01kyvxzp9"
phase: mvp
title: "Refactor signal bridge for the Project model"
status: completed
priority: medium
type: feature
dependencies: ["01kyvh0we", "01kyvy26w"]
tags: ["bridge", "golang", "protocol", "breaking-change"]
touches: ["bridge"]
created_at: 2026-07-31
completed_at: 2026-08-05
---

# Refactor signal bridge for the Project model

## Objective

Update the signal bridge (`bridges/bridge`, Go) to the **Project model**, per the
updated protocol spec (`[[01kyvh0we]]`) and the refactored Go SDK it uses
(`[[01kyvy26w]]`). The bridge connects to Starfish under a **Project** (replacing
namespace) and either targets a fixed session or joins via a **policy**.

Builds on the signal bridge core (`[[01kxtrwnb]]`). Blocked on the spec + Go SDK
refactor.

## Tasks

- [x] Replace the bridge's `--namespace` CLI flag / config with `--project`.
- [x] Update the shared Starfish connection to declare a `project` and consume the
      Go SDK's Project API.
- [x] Decide and implement how a bridge lands in a session: a fixed session name
      (typical for a bridge that owns a room) and/or a policy-based join —
      document the chosen default in the bridge README.
- [x] Surface the new/renamed errors in bridge logging/handling.
- [x] Update bridge config docs and the connector examples.

## Acceptance Criteria

- The bridge connects under a `project` (not `namespace`); the CLI/config uses
  `--project`.
- The bridge reaches its target session via a fixed name and/or a declared
  policy, per the documented default.
- No residual `namespace` surface in the bridge CLI/config; bridge builds and its
  tests pass.
