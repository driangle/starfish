# Starfish Signal Bridge

`starfish-bridge` proxies external signal protocols — MIDI, OSC, MQTT,
DMX/Art-Net, Serial — in and out of [Starfish](https://github.com/driangle/starfish)
topics. Run it on-site next to your hardware to ingest external signals into a
starfish session, drive external endpoints from starfish, or bridge both ways at
once.

It ships as a single self-contained binary — no runtime to install.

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
starfish-bridge <connector> <in|out|both> --server <url> --session <name> --topic <topic> [connector flags]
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
| `--session`         | yes      | session name to join                               |
| `--topic`           | yes      | topic to bridge                                    |
| `--create-session`  | no       | create the session if it does not exist            |
| `--reliability`     | no       | delivery reliability: `reliable` (default) \| `unreliable` \| `latest` |
| `--transport`       | no       | preferred transport: `ws` \| `rtc` \| `auto` (default) |
| `--log-level`       | no       | log verbosity: `trace` \| `debug` \| `info` (default) \| `warn` \| `error` |
| `--label`           | no       | human-readable source label surfaced in presence      |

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

## Adding a connector

Connectors live in [`connectors/`](./connectors). Each implements the
`bridge.Connector` interface (see [`bridge/connector.go`](./bridge/connector.go))
and self-registers from an `init()` via `bridge.Register` — so adding one
requires no changes to the core CLI. The MIDI, OSC, MQTT, DMX/Art-Net, and Serial
connectors are added by their own tasks.
