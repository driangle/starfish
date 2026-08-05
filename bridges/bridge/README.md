# Starfish Signal Bridge

`starfish-bridge` proxies external signal protocols — MIDI, OSC, MQTT,
DMX/Art-Net, Serial — in and out of [Starfish](https://github.com/driangle/starfish)
topics. Run it on-site next to your hardware to ingest external signals into a
starfish session, drive external endpoints from starfish, or bridge both ways at
once.

It ships as a single self-contained binary — no runtime to install.

For an introduction to the bridge in the context of the wider project, see the
[Signal Bridge page](https://driangle.github.io/starfish/bridge/) on the docs
site. This README is the exhaustive per-connector reference.

## Build

```bash
cd bridges/bridge
go build -o starfish-bridge .
```

Or install it on your `PATH`:

```bash
go install github.com/driangle/starfish/bridges/bridge@latest
```

## Usage

```bash
starfish-bridge <connector> <in|out|both> --server <url> [--project <p>] (--session <name> | --policy <p>) --topic <topic> [connector flags]
```

The command follows a two-level positional shape — a connector, then a
**required** direction — mirroring `kubectl config use-context` and `aws s3 cp`.

```bash
# Ingest MIDI note events into the `notes` topic
starfish-bridge midi in  --server ws://localhost:8080/starfish --session show --topic notes

# Drive an Art-Net fixture from the `lights` topic
starfish-bridge artnet out --server ws://localhost:8080/starfish --session show --topic lights

# Bridge an OSC endpoint both ways
starfish-bridge osc both --server ws://localhost:8080/starfish --session show --topic control
```

## Project and session landing

A bridge connects under a **project** — the isolation scope every session and
topic resolves within. Pass `--project <name>` to connect under a declared
project; omit it to use the server's **default project** (the implicit,
permissive scope). There is no `namespace` flag — the project replaces it.

Within the project, the bridge reaches its target session one of two ways, and
you give **exactly one**:

- **`--session <name>` (the default, typical path).** A signal bridge usually
  **owns a room** — it runs on-site next to fixed hardware and belongs to one
  specific session for a show. Naming the session directly is the norm; add
  `--create-session` to create-or-join it if it may not exist yet.
- **`--policy <name>` (matchmaking).** Instead of a fixed session, the bridge
  enters a **matchmaking policy** declared on the project and is placed into a
  session the server mints for the match. Use an empty name (`--policy ""`) to
  use the project's default policy. The policy join is always create-or-join, so
  `--create-session` does not apply and is rejected alongside `--policy`.

`--session` and `--policy` are mutually exclusive; omitting both is an error.

## Direction convention

Direction is a required positional with **no default** — you always state it
explicitly. Its meaning is always **relative to starfish**:

| direction | Data flow                          | Meaning                          |
| --------- | ---------------------------------- | -------------------------------- |
| `in`      | external endpoint → starfish topic | ingest external signals          |
| `out`     | starfish topic → external endpoint | drive external endpoints         |
| `both`    | external ↔ starfish                | bidirectional bridge             |

`in` runs the publish path, `out` runs the subscribe path, `both` runs both.
Connectors that need distinct endpoint configuration per direction expose
`--in-*` / `--out-*` flags; a flag that is irrelevant to the chosen direction
(e.g. `--out-host` under `in`) is **rejected**, not silently ignored.

## Common flags

Every connector accepts these, validated before any connector-specific logic runs:

| flag                | required | description                                        |
| ------------------- | -------- | -------------------------------------------------- |
| `--server`          | yes      | starfish server URL (`ws://host:port/starfish`)    |
| `--project`         | no       | project to connect under (empty uses the default project) |
| `--session`         | one of\* | fixed session name to join                         |
| `--policy`          | one of\* | matchmaking policy to join instead of a fixed session (empty name uses the project default) |
| `--topic`           | yes      | topic to bridge                                    |
| `--create-session`  | no       | create the session if it does not exist (applies to `--session`) |
| `--reliability`     | no       | delivery reliability: `reliable` (default) \| `unreliable` \| `latest` |
| `--transport`       | no       | preferred transport: `ws` \| `rtc` \| `auto` (default) |
| `--log-level`       | no       | log verbosity: `trace` \| `debug` \| `info` (default) \| `warn` \| `error` |
| `--label`           | no       | human-readable source label surfaced in presence      |

\* Exactly one of `--session` or `--policy` is required — see
[Project and session landing](#project-and-session-landing).

## Source identification

Payloads carry only the signal itself (a MIDI message, an OSC value) — never
source metadata. Who produced a frame is answered by the **envelope**, not the
body: the server stamps every delivered frame with `header.from` (the bridge's
client id), and the bridge advertises itself in **presence** with metadata a
subscriber resolves that id against:

```json
{ "role": "bridge", "meta": { "connector": "midi", "direction": "in", "topic": "notes" } }
```

Pass `--label stage-left-launchpad` to give a bridge a human-friendly name in the
roster when several share a session. This keeps the payload a clean, topology-
independent representation of the signal.

## Help

```bash
starfish-bridge --help              # list connectors and common flags
starfish-bridge <connector> --help  # a connector's supported directions and flags
```

## Connectors

### MIDI

Bridges a hardware MIDI device to a topic. Direction is relative to starfish:
`in` publishes incoming MIDI, `out` drives the device from the topic, `both`
runs both on one device.

```bash
# List available MIDI devices, then exit (no --device given)
starfish-bridge midi in

# Ingest a device's MIDI into the `midi` topic
starfish-bridge midi in   --server ws://localhost:8080/starfish --session jam --topic midi --device "Launchpad Pro"

# Drive the device from the topic
starfish-bridge midi out  --server ws://localhost:8080/starfish --session jam --topic midi --device "Launchpad Pro"

# Bidirectional
starfish-bridge midi both --server ws://localhost:8080/starfish --session jam --topic midi --device "Launchpad Pro"
```

`--device` matches a device name exactly, or by a case-insensitive substring
(so `Launchpad` matches a longer OS port name). Omit it to list devices.

MIDI messages are carried as structured JSON payloads keyed by `type`:

| type                | fields                          |
| ------------------- | ------------------------------- |
| `noteOn`            | `channel`, `note`, `velocity`   |
| `noteOff`           | `channel`, `note`, `velocity`   |
| `controlChange`     | `channel`, `controller`, `value`|
| `programChange`     | `channel`, `program`            |
| `pitchBend`         | `channel`, `value` (−8192..8191)|
| `channelAftertouch` | `channel`, `pressure`           |
| `polyAftertouch`    | `channel`, `note`, `pressure`   |

A note-on with velocity 0 is normalized to `noteOff`. All fields are 7-bit
(`0..127`) except `channel` (`0..15`) and the signed 14-bit `pitchBend` value.

### OSC

Bridges OSC (Open Sound Control) over UDP to a topic. Because listening and
sending need distinct configuration, the directions take different flags: `in`
listens on a local UDP port, `out` targets a remote host/port, and `both` runs
the two at once.

```bash
# Ingest OSC arriving on UDP 9000 into the `osc` topic
starfish-bridge osc in   --server ws://localhost:8080/starfish --session visuals --topic osc --in-port 9000

# Send topic messages as OSC to 127.0.0.1:9000
starfish-bridge osc out  --server ws://localhost:8080/starfish --session visuals --topic osc --out-host 127.0.0.1 --out-port 9000

# Listen on 9000 and forward the topic out to 9001, simultaneously
starfish-bridge osc both --server ws://localhost:8080/starfish --session visuals --topic osc --in-port 9000 --out-host 127.0.0.1 --out-port 9001
```

| flag         | direction | required | description                            |
| ------------ | --------- | -------- | -------------------------------------- |
| `--in-port`  | `in`      | yes      | UDP port to listen on for incoming OSC |
| `--out-host` | `out`     | yes      | host to send OSC to                    |
| `--out-port` | `out`     | yes      | UDP port to send OSC to                |

OSC messages are carried as structured JSON — an `address` and an `args` array
whose entries are self-describing `{ type, value }` objects:

```json
{ "address": "/synth/freq", "args": [ { "type": "f", "value": 440.0 } ] }
```

`type` is the OSC type tag:

| tag | OSC type  | JSON value    |
| --- | --------- | ------------- |
| `i` | int32     | number        |
| `h` | int64     | number        |
| `f` | float32   | number        |
| `d` | float64   | number        |
| `s` | string    | string        |
| `b` | blob      | base64 string |
| `T` | true      | `true`        |
| `F` | false     | `false`       |
| `N` | nil       | `null`        |
| `I` | infinitum | `null`        |

On the `in` path, bundles are unpacked — each contained message is published as
its own frame (the bundle timetag is dropped). On the `out` path you can send a
bundle by publishing an `elements` array (each element a message, nested bundles
allowed) with an optional NTP `timetag` (default: immediate):

```json
{ "elements": [
    { "address": "/light/1", "args": [ { "type": "i", "value": 255 } ] },
    { "address": "/light/2", "args": [ { "type": "i", "value": 128 } ] }
] }
```

The `out` path is lenient about types: an `args` entry that is a bare scalar
rather than a `{ type, value }` object has its type inferred — `true`/`false` →
`T`/`F`, string → `s`, `null` → `N`, an integral number → `i`, a fractional
number → `f`. The `in` path always emits the explicit `{ type, value }` form, so
a payload round-trips losslessly.

## Adding a connector

Connectors live in [`connectors/`](./connectors). Each implements the
`bridge.Connector` interface (see [`bridge/connector.go`](./bridge/connector.go))
and self-registers from an `init()` via `bridge.Register` — so adding one
requires no changes to the core CLI. The MIDI, OSC, MQTT, DMX/Art-Net, and Serial
connectors are added by their own tasks.

A connector may also implement two optional conventions:

- **`Prelude` hook** — an optional capability (`bridge.Prelude`) that runs
  *before* the starfish connection is established and *before* flag validation,
  giving a connector a chance to fully handle the invocation on its own. Returning
  `handled=true` exits the CLI cleanly (exit 0) without connecting. MIDI uses it to
  list the available devices and quit when `--device` is omitted — the pattern for
  any "discover, then exit" behavior.
- **Integration suite** — each connector should ship an end-to-end suite under
  `integration/<name>/` that drives the real connector against a running server
  with a fake device or transport (via the connector's `NewWith…` seam). See the
  Testing section in [`CLAUDE.md`](./CLAUDE.md) for the harness and the
  `make test-bridge*` targets.
