---
title: "Signal bridge core: project scaffold, BridgeConnector interface, CLI, and shared starfish connection"
id: "01kxtrwnb"
status: completed
priority: medium
type: feature
tags: ["bridge", "cli"]
touches: ["bridge"]
parent: "01kxfmdyt"
dependencies: ["01kwyst27"]
created_at: "2026-07-18"
completed_at: 2026-07-30
---

# Signal bridge core: project scaffold, BridgeConnector interface, CLI, and shared starfish connection

## Objective

Scaffold the `starfish-bridge` CLI (Go module `github.com/driangle/starfish/bridges/bridge`) and implement the core infrastructure that all protocol connectors share: project setup, the `bridge.Connector` interface, shared starfish connection logic (publish *and* subscribe), CLI arg parsing with subcommands, the required direction positional, and build targets.

**Runtime: Go** (changed from the original TypeScript wording after evaluating on-site deployment and real-time performance — see the parent task). The bridge reuses the complete Go SDK (`github.com/driangle/starfish/sdks/golang`) as its starfish client, via a `replace` directive to the in-repo copy.

### Direction convention

Every connector is potentially bi-directional, so direction is a first-class, universal concept — not a per-connector afterthought. Direction is a **required positional argument** immediately after the connector name (`starfish-bridge <connector> <in|out|both>`), following the conventional nested-subcommand shape (`kubectl config use-context`, `aws s3 cp`) rather than a `--direction` flag. There is no default — the operator always states the direction explicitly. Its meaning is **always relative to starfish**:

| direction | Data flow | Meaning |
|-----------|-----------|---------|
| `in` | external endpoint → starfish topic | ingest external signals into starfish |
| `out` | starfish topic → external endpoint | drive external endpoints from starfish |
| `both` | external ↔ starfish | bidirectional bridge |

Anchoring "in/out" to starfish (rather than to each device) is the only frame that stays consistent across all six protocols. `in` runs the publish path; `out` runs the subscribe path; `both` runs both. Connectors that need distinct endpoint config per direction expose `--in-*` / `--out-*` flags (see per-connector tasks), and flags irrelevant to the chosen direction are rejected rather than silently ignored.

### Project Structure

```
bridges/
└── bridge/
    ├── go.mod                    # module ...bridges/bridge (replace -> local Go SDK)
    ├── main.go                   # CLI entry point (parse, signal handling, orchestration)
    ├── Makefile                  # build / test / lint / format
    ├── bridge/                   # core package (importable by connectors + main)
    │   ├── connector.go          # Connector interface + Direction/Flag model
    │   ├── registry.go           # connector registry (self-registration)
    │   ├── flags.go              # common flags + flag parsing
    │   ├── validate.go           # direction + flag validation
    │   ├── parse.go              # <connector> <direction> arg splitting
    │   ├── help.go               # help rendering
    │   └── starfish.go           # shared connect/join/publish/subscribe logic
    └── connectors/               # protocol connectors, one file each (added by sibling tasks)
```

### CLI Interface

```bash
starfish-bridge <connector> <in|out|both> --server <url> --session <name> --topic <topic> [connector-specific flags]
```

## Tasks

- [x] Scaffold `bridges/bridge/` project (go.mod with a `replace` to the local Go SDK, `main.go`, `bridge`/`connectors` packages)
- [x] Define `Direction` type (`in | out | both`) and the `bridge.Connector` interface (name, supported directions, flags registration, and a `Start`/`Stop` lifecycle so a connector can run the in path, the out path, or both)
- [x] Implement shared starfish connection logic: connect, join session, a `publish` helper (for the `in` path) and a `subscribe` helper (for the `out` path)
- [x] Implement CLI arg parsing with a two-level positional structure — `<connector> <direction>` — plus common flags (--server, --session, --topic, --create-session, --reliability, --transport); direction is a required positional with no default
- [x] Validate the requested direction against what each connector supports, and reject flags that are irrelevant to (or missing for) the chosen direction, with clear errors
- [x] Add Makefile targets for build, lint, test, format
- [x] Add a README with usage examples for the overall CLI, documenting the direction convention

## Acceptance Criteria

- `bridges/bridge/` builds and produces a `starfish-bridge` CLI binary
- Running `starfish-bridge --help` lists available connector subcommands and common flags
- Running `starfish-bridge <connector> --help` shows which directions that connector supports and the flags relevant to each
- The `bridge.Connector` interface is defined such that adding a new connector requires only implementing the interface and registering it (via `bridge.Register` in an `init()`) — no changes to core CLI logic
- The interface expresses direction so a connector can advertise and implement `in`, `out`, or `both`
- Direction is a required positional (`<connector> <in|out|both>`) with no default; omitting it errors, and requesting a direction a connector doesn't support errors clearly
- Flags irrelevant to the chosen direction (e.g. `--out-host` under `in`), or required flags missing for it, are rejected rather than silently ignored
- Common flags (--server, --session, --topic) and the direction positional are parsed and validated before connector-specific logic runs
- The CLI prints helpful errors when required args are missing
- Makefile targets (build, lint, test, format) work correctly
