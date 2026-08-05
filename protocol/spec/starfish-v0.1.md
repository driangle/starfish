# Starfish Protocol Specification v0.1

## 1. Purpose

Starfish is a transport-neutral realtime protocol for creative coding, networked
performance, multiplayer sketches, installations, live visuals, sound systems,
and distributed browser-based artworks.

Starfish supports:

- Projects (durable, developer-declared isolation + configuration)
- Sessions
- Pools (matchmaking)
- Presence
- Topic publish/subscribe
- Direct messaging
- Broadcast messaging
- Shared state operations
- Event streams
- WebSocket routing
- Optional WebRTC peer-to-peer data channels

The protocol uses one canonical message envelope across all transports.

Starfish has two planes:

- A **control plane** — an out-of-band HTTP(S) REST API for provisioning
  **Projects** ahead of time (§19). This is where a developer declares durable
  configuration: matchmaking policies, credential bindings, and lockdown.
- A **data plane** — the realtime WebSocket endpoint (with optional WebRTC) that
  clients connect to. Within the data plane, WebSocket is the required reliable
  channel and WebRTC is an optional peer-to-peer channel. See
  [26. Control Plane](#26-control-plane-project-provisioning-api).

A Project referenced by a client but never provisioned through the control plane
behaves permissively, exactly as prior revisions did (§3.5.2) — so the control
plane is an opt-in production layer, not a prerequisite for local development.

---

## 2. Core Model

A Starfish network contains:

| Concept    | Description                                            |
| ---------- | ------------------------------------------------------ |
| Server     | Authoritative session coordinator and WebSocket router. |
| Project    | Durable, developer-declared isolation scope that owns configuration (matchmaking policies, credential bindings, lockdown). All session and pool names resolve within a Project. See [3.5](#35-projects). |
| Matchmaking Policy | A named, server-declared pool configuration (mode, group size, filter) on a Project. Clients join it by name instead of supplying pool config. See [26.4](#264-matchmakingpolicy-schema). |
| Control Plane | Out-of-band HTTP(S) REST API for provisioning Projects ahead of time, distinct from the realtime WebSocket data plane. See [26](#26-control-plane-project-provisioning-api). |
| Session    | Realtime room, identified within a Project by a `(name, instance)` pair. See [6](#6-sessions). |
| Pool       | Named matchmaking queue that pairs clients into sessions. Scoped to a Project. |
| Client     | Participant connected to a session.                    |
| Topic      | Named pub/sub channel scoped to a session.             |
| Peer       | Another client in the same session.                    |
| Transport  | `"ws"` or `"rtc"`.                                     |
| State store | Scoped key-value state maintained by the server.      |

### 2.1 Transport Responsibilities

**WebSocket** is always used for:

- Authentication
- Joining and leaving sessions
- Pool matchmaking
- Presence
- Subscription management
- WebRTC signaling
- Server-backed state operations
- Fallback routing
- Reliable control messages

**WebRTC** may be used for:

- Low-latency direct messages
- High-frequency sensor data
- Pose, cursor, gesture, audio-analysis, visual-control streams
- Optional peer-to-peer topic delivery

---

## 3. Connection Lifecycle

### 3.1 WebSocket Connection

Client connects to:

```
wss://<server>/starfish
```

After connection, the client sends a hello request:

```json
{
  "header": {
    "v": 1,
    "id": "msg_001",
    "resource": "client",
    "method": "hello",
    "kind": "request",
    "ts": 1783440000000
  },
  "payload": {
    "versions": [1],
    "project": "studio-42",
    "client": {
      "name": "projector-left",
      "role": "visuals",
      "meta": {}
    },
    "capabilities": {
      "rtc": true
    },
    "auth": {
      "type": "none"
    }
  }
}
```

The optional `project` field selects the isolation scope for this connection.
It defaults to `"default"` when omitted. See [3.5 Projects](#35-projects).

Server replies with a welcome response:

```json
{
  "header": {
    "v": 1,
    "id": "msg_002",
    "resource": "client",
    "method": "welcome",
    "kind": "response",
    "ts": 1783440000010,
    "replyTo": "msg_001"
  },
  "payload": {
    "status": "ok",
    "version": 1,
    "clientId": "client_a7f3",
    "project": "studio-42",
    "resumeToken": "rt_8f2a1b3c4d5e",
    "resumeTimeout": 30000,
    "serverTime": 1783440000010,
    "heartbeatInterval": 15000,
    "sessionRequired": true,
    "auth": {
      "required": false
    },
    "rtc": {
      "iceServers": [
        { "urls": "stun:stun.l.google.com:19302" }
      ]
    },
    "media": {
      "modes": ["mesh"],
      "sfu": null
    },
    "topics": {
      "retain": true,
      "history": null
    }
  }
}
```

The `auth.required` field advertises whether the server requires authentication.
See [3.4 Authentication](#34-authentication).

The `project` field in the welcome is the **effective** Project the
connection is bound to. It echoes the client's requested Project, unless the
server (or its authenticator) assigned a different one. See
[3.5 Projects](#35-projects).

The `rtc.iceServers` array shown above is minimal (STUN only). Production
deployments also need a TURN relay, whose credentials flow through this same
field. See [13.2 Production ICE/TURN](#132-production-iceturn).

The optional `media` capability block advertises realtime media-plane support
and is additive. See [18.5 Server Media Capability](#185-server-media-capability--welcomemedia).
A server that omits it is assumed to support the mesh phase (signaling relay is
unchanged) or, by policy, no media.

The optional `topics` capability block advertises server-side topic state:

- `retain` — whether the server honors retained (last-value) topic messages
  ([8.4](#84-retained-messages)). Conforming servers set this `true`; a server
  that omits the block or sets `retain: false` does not cache retained values,
  and a late subscriber receives nothing until the next live publish.
- `history` — bounded per-topic message history for replay, an **optional**
  capability ([8.5](#85-message-history-replay)). `null` (or omitted) means the
  server keeps no history. A server that supports it advertises the bounds it
  will honor, e.g. `{ "maxMessages": 100, "maxAge": 60000 }`.

### 3.2 Version Negotiation

The client sends a `versions` array in the hello payload, listing supported
protocol versions in preference order (highest first). The server selects the
highest mutually supported version and includes it as `version` in the welcome
response.

If the server does not support any of the client's listed versions, it responds
with a version error:

```json
{
  "header": {
    "v": 1,
    "id": "err_001",
    "resource": "client",
    "method": "welcome",
    "kind": "response",
    "replyTo": "msg_001"
  },
  "payload": {
    "status": "error",
    "error": {
      "code": "protocol.unsupported_version",
      "resource": "client",
      "message": "None of the requested versions are supported.",
      "retry": false
    }
  }
}
```

Once the handshake completes, the negotiated version is implicit for the
connection lifetime. The `v` field MAY be omitted from subsequent frames.
Implementations SHOULD include `v` in the hello/welcome exchange and MAY
omit it from all other frames on that connection.

### 3.3 Reconnection

On WebSocket disconnect, the server holds the client's state (session
memberships, pool memberships, topic subscriptions, presence) for the duration
of `resumeTimeout` (provided in the welcome response). During this window,
other clients see the disconnected client as temporarily offline -- the server
does NOT emit a disconnected event immediately.

**Resuming:** The client sends a hello request with `resumeToken`:

```json
{
  "header": {
    "v": 1,
    "id": "msg_003",
    "resource": "client",
    "method": "hello",
    "kind": "request",
    "ts": 1783440002000
  },
  "payload": {
    "versions": [1],
    "resumeToken": "rt_8f2a1b3c4d5e",
    "capabilities": {
      "rtc": true
    }
  }
}
```

If the token is valid and not expired, the server responds with a welcome
and the original `clientId`. The client's Project binding, session
memberships, pool memberships, topic subscriptions, and presence are restored.
A resume hello need not resend `project` — the `resumeToken` already binds the
connection to its Project, and any `project` sent alongside a valid
`resumeToken` is ignored:

```json
{
  "header": {
    "v": 1,
    "id": "msg_004",
    "resource": "client",
    "method": "welcome",
    "kind": "response",
    "ts": 1783440002010,
    "replyTo": "msg_003"
  },
  "payload": {
    "status": "ok",
    "version": 1,
    "clientId": "client_a7f3",
    "project": "studio-42",
    "resumed": true,
    "resumeToken": "rt_9a4b2c5d6e7f",
    "resumeTimeout": 30000,
    "serverTime": 1783440002010,
    "heartbeatInterval": 15000,
    "sessions": ["show-abc"],
    "pools": ["distant-touch"],
    "rtc": {
      "iceServers": [
        { "urls": "stun:stun.l.google.com:19302" }
      ]
    }
  }
}
```

A new `resumeToken` is issued on each successful connection. The previous
token is invalidated.

**Resume failed or expired:** If the token is invalid or the timeout has
elapsed, the server responds with a fresh welcome (new `clientId`,
`resumed: false`). The client must re-join sessions, re-enter pools, and
re-subscribe.

**Fresh connection** (no resume): Omit `resumeToken` from the hello payload.
The server assigns a new `clientId` with no prior state.

**RTC peer connections** are always invalidated on disconnect and must be
re-established after reconnection, even on successful resume.

**Timeout behavior:** If the resume window expires without reconnection:

1. The server emits a `session/disconnected` event with reason `"timeout"` to
   all sessions the client was in.
2. The server emits a `pool/member-left` event with reason `"timeout"` to all
   pools the client was in.
3. The client's state is destroyed.
4. The `resumeToken` is invalidated.

### 3.4 Authentication

Authentication is **optional**. A server MAY require clients to present
credentials during the handshake; when it does not, clients connect without
credentials and the flow is identical to earlier revisions (fully backwards
compatible).

#### 3.4.1 The `auth` envelope

The client carries an `auth` object in the `client.hello` payload. It is an
**opaque, extensible envelope** keyed by `type`:

```json
"auth": {
  "type": "token",
  "token": "eyJhbGciOi..."
}
```

- `type` (string, required) identifies the credential scheme. The reserved
  value `"none"` (or an omitted `auth` object) means the client is presenting
  no credentials.
- Additional fields carry the credential for that scheme.

The protocol does **not** prescribe credential schemes beyond `none`. It defines
only the envelope and the handshake flow; the server owns all validation logic.
Two common schemes are documented as conventions:

| `type`          | Fields             | Notes                                             |
| --------------- | ------------------ | ------------------------------------------------- |
| `none`          | —                  | Anonymous. Default when `auth` is omitted.        |
| `token`         | `token` (string)   | Opaque bearer token or JWT.                       |
| `shared-secret` | `secret` (string)  | Pre-shared secret common to all clients.          |

Servers MAY define additional custom `type` values. Clients and servers MUST
ignore auth fields they do not understand rather than failing.

#### 3.4.2 Server requirement and advertisement

The `server.welcome` payload includes an additive `auth` object advertising
whether authentication is required:

```json
"auth": {
  "required": true
}
```

Clients SHOULD treat a missing `auth` object in the welcome as
`{ "required": false }`.

#### 3.4.3 Rejection flow

When a server requires authentication, it validates the client's `auth`
envelope during the fresh-connection handshake (before assigning a `clientId`):

- If the client presents no credentials (`auth` omitted or `type: "none"`), the
  server rejects with `auth.required`.
- If the client presents credentials that fail validation, the server rejects
  with `auth.failed`.

Both rejections are **welcome-response error frames** — the same shape as the
[version-negotiation error](#32-version-negotiation): `resource: "client"`,
`method: "welcome"`, `kind: "response"`, with `payload.status: "error"` and
`retry: false`. A rejected client is not registered and holds no server state.

```json
{
  "header": {
    "v": 1,
    "id": "err_002",
    "resource": "client",
    "method": "welcome",
    "kind": "response",
    "replyTo": "msg_001"
  },
  "payload": {
    "status": "error",
    "error": {
      "code": "auth.required",
      "resource": "client",
      "message": "Authentication required.",
      "retry": false
    }
  }
}
```

#### 3.4.4 Reconnection

Resumed connections are **not re-challenged**. The `resumeToken` issued in a
prior welcome is itself a bearer credential scoped to the resume window, so a
hello carrying a valid `resumeToken` bypasses auth validation. Once the resume
window expires, the client must perform a fresh handshake and re-authenticate.

#### 3.4.5 Security requirements

- Credentials travel in the `client.hello` payload; clients and servers MUST use
  a secure transport (`wss://` / TLS) whenever authentication is in use.
- Servers SHOULD compare secrets and tokens using a constant-time comparison to
  avoid timing side channels.
- Servers MUST NOT log credential values.

#### 3.4.6 Relationship to Projects

Authentication and Project isolation ([3.5](#35-projects)) are **separate
concerns** and MAY be used independently:

- **Isolation without auth:** a server MAY partition sessions by Project while
  requiring no credentials. The client's declared `project` is honored as-is.
  This is isolation by cooperation, appropriate for local development and
  trusted single-tenant deployments.
- **Auth without Projects:** a server MAY require credentials while placing
  every connection in the `"default"` Project.

When both are in use, the server's validation logic (the *authenticator*) MAY
**derive or constrain** the effective Project from the credential. The concrete
mechanism is a declared Project's `keys` binding ([26.3](#263-project-config-schema)):
a credential that resolves to a Project via its `keys` is **authoritative** — it
overrides the client's declared `project`, and the resolved value is returned in
the welcome. This is how a deployment mints one Project per API key. A client
whose credential maps to one Project but that declares a different `project` (or
requests a Project the authenticator does not grant) is rejected with
`project.forbidden` ([20.2](#202-error-codes)). The protocol defines the
`project` field, the `keys` binding point, and this resolution rule; it does
**not** prescribe how the authenticator validates credentials or maps them to
Projects.

### 3.5 Projects

A **Project** is the isolation scope for sessions and pools **and** the durable,
developer-declared home for their configuration. It is the concept that keeps
one developer's or deployment's rooms from colliding with another's: **all
session and pool names resolve within a Project**, never globally. Two clients in
Project `studio-42` and Project `gallery-north` that both join a session named
`"lobby"` land in **different** rooms.

A Project is *structural* (an isolation scope) and, when provisioned through the
control plane ([26](#26-control-plane-project-provisioning-api)), *configured*
(it owns matchmaking policies, credential bindings, and a lockdown flag).
Isolation itself requires no credentials — enforcing *who may enter* a Project is
the separate concern of authentication ([3.4](#34-authentication)).

#### 3.5.1 Connection-scoped

A connection is bound to exactly one Project, established **once** during the
handshake:

1. The client MAY send a `project` string in the `client.hello` payload.
   Omitted or empty means the reserved Project `"default"`.
2. The server resolves the **effective** Project — the declared value, or a
   value assigned by the authenticator ([3.4.6](#346-relationship-to-projects))
   — and returns it as `project` in the welcome.
3. Every session and pool the connection touches for its lifetime resolves
   within that Project.

The Project is **not** a per-frame field. It is not carried in the header and
MUST NOT be repeated on individual messages. Deriving scope once at the
handshake — rather than trusting a scope on every frame — means a client cannot
reach another Project by altering a message field after connecting.

#### 3.5.2 Operating modes

A referenced Project resolves into one of two modes. The server decides by
looking up the resolved Project id in its project store ([26](#26-control-plane-project-provisioning-api)):
found → **declared**; not found → **implicit**.

- **Implicit (undeclared).** A Project id referenced by a client but never
  provisioned through the control-plane API behaves permissively, exactly as
  prior revisions of this spec behaved. Clients MAY create sessions
  (`create: true`, [6.2](#62-join-session)) and pools ([7.3](#73-enter-pool))
  with client-chosen names and config. There are no declared policies to join.
  This is the local-development / trusted-single-tenant path and is fully
  backward compatible. The reserved `"default"` Project is **always** implicit
  and can never be provisioned.
- **Declared (provisioned).** A Project created via the control-plane API
  ([26](#26-control-plane-project-provisioning-api)) carries declared config:
  matchmaking policies ([26.4](#264-matchmakingpolicy-schema)) that clients join
  by name ([7.3](#73-enter-pool)), credential `keys`, and a `lockdown` flag. By
  default a declared Project **still** permits ad-hoc `create: true` (additive,
  non-breaking); when `lockdown: true`, only declared policies may be used and
  ad-hoc creation is rejected with `project.lockdown`
  ([20.2](#202-error-codes)).

This preserves the "it just works locally with no setup" guarantee as a
progressive, opt-in production layer: a deployment that provisions nothing runs
entirely in implicit mode with the same zero-config behavior as before.

#### 3.5.3 Naming

- `project` is an opaque string chosen by the client (or assigned by the
  authenticator). Recommended max length: 128 characters.
- `"default"` is reserved for the implicit Project used when none is supplied.
  A deployment that never sets a Project behaves exactly as a single global
  keyspace — preserving the simplest local-development experience.

#### 3.5.4 Isolation guarantees

Servers MUST resolve every session, pool, topic, and state-store lookup within
the connection's effective Project. A client MUST NOT be able to observe,
join, or address any session or pool in another Project. Pool matchmaking
pairs members only within the same Project, and the sessions it mints belong
to that Project.

---

## 4. Canonical Message Envelope

Every Starfish frame uses a two-level envelope: a `header` object containing
protocol metadata, and a `payload` object containing application data.

The normative machine-readable definition of the envelope, delivery options
([5](#5-delivery-options)), the resource/method vocabulary
([4.3](#43-resource-and-method)), and the error codes
([20.2](#202-error-codes)) lives in [`../schema/`](../schema/) as JSON Schema
(draft 2020-12). Where the prose below and the schema disagree, the schema is
authoritative for frame structure.

```typescript
type StarfishFrame = {
  header: StarfishHeader
  payload?: Record<string, unknown>
}

type StarfishHeader = {
  v?: 1
  id: string
  resource: string
  method: string
  kind: "request" | "response" | "event"
  ts?: number
  session?: string
  from?: string
  to?: string | string[]
  topic?: string
  replyTo?: string
  delivery?: Delivery
  priority?: "low" | "normal" | "high" | "critical"
  ttl?: number
  execAt?: number
  retain?: boolean
  retained?: boolean
  meta?: Record<string, unknown>
}
```

### 4.1 Required Header Fields

All frames MUST include in the header:

| Field      | Description                                          |
| ---------- | ---------------------------------------------------- |
| `id`       | Unique message identifier.                           |
| `resource` | The resource being acted on (e.g. `"session"`, `"topic"`, `"state"`). |
| `method`   | The action or event name (e.g. `"join"`, `"publish"`, `"changed"`). |
| `kind`     | Frame direction: `"request"`, `"response"`, or `"event"`. |

### 4.2 Kind

The `kind` field makes frame direction unambiguous:

| Kind         | Description                                                  |
| ------------ | ------------------------------------------------------------ |
| `"request"`  | Client-to-server action. Expects a response.                 |
| `"response"` | Server-to-client reply. Always includes `replyTo`.           |
| `"event"`    | Server-to-client or peer-to-peer notification. No `replyTo`. |

### 4.3 Resource and Method

Together, `resource` and `method` identify the operation: `resource` names the
entity, `method` names the action.

Resources: `client`, `session`, `topic`, `message`, `presence`, `state`, `pool`,
`rtc`, `heartbeat`, `clock`, `ack`. The optional media plane
([18](#18-media-plane)) adds one more, `media`, on servers that advertise media
support.

The full vocabulary is defined in each section below.

### 4.4 Version Field

The `v` field indicates the protocol version. It MUST be included in the
hello/welcome handshake. After handshake, `v` is implicit for the connection
lifetime and MAY be omitted from subsequent frames.

### 4.5 Message ID

The `id` field is a client-generated string, unique within that client's
connection. The simplest approach is a monotonic counter (`"1"`, `"2"`, `"3"`).
UUIDs are also acceptable.

Server-generated messages (events, responses) use server-assigned IDs.

IDs are used for:

- Response routing (`replyTo`)
- Deduplication
- Debugging and tracing

### 4.6 Optional Header Fields

| Field      | Description                                                    |
| ---------- | -------------------------------------------------------------- |
| `v`        | Protocol version. Required in handshake, optional after.       |
| `ts`       | Timestamp (milliseconds since epoch).                          |
| `session`  | Session scope for the message.                                 |
| `from`     | Sender client ID. Set by server on delivery.                   |
| `to`       | Recipient client ID(s).                                        |
| `topic`    | Topic name for pub/sub messages.                               |
| `replyTo`  | ID of the request this frame responds to.                      |
| `delivery` | Delivery options (see Section 5).                              |
| `priority` | Message priority: `"low"`, `"normal"`, `"high"`, `"critical"`. |
| `ttl`      | Discard if older than this many milliseconds.                  |
| `execAt`   | Server-time (ms since epoch) at which the receiver should surface this message. Enables synchronized timed cues (§22). |
| `retain`   | On `topic/publish`: cache this message as the topic's last value for future subscribers (§8.4). Default `false`. |
| `retained` | Set by the server on a delivered `topic/message` to mark it as a replayed retained value rather than a live publish (§8.4). |
| `meta`     | Open `Record<string, unknown>` for extensible metadata.        |

### 4.7 Header Meta

The `meta` field is an open key-value bag for extensible metadata. Both client
and server may attach arbitrary entries for tracing, debugging, or custom
features without polluting the defined header fields.

Implementations MUST NOT require any specific keys in `meta`. Implementations
MUST ignore unknown `meta` keys.

### 4.8 Payload

The `payload` object contains application-specific data. Its shape depends on
the `resource`/`method` combination and is defined per message type in each
section below.

For responses, `payload` always includes a `status` field: `"ok"` for success
or `"error"` for failure (see Section 20).

Applications MUST place custom data inside `payload`, not in `header`.

### 4.9 Reserved Header Fields

The following header field names are reserved and MUST NOT be used for
application data: `v`, `id`, `resource`, `method`, `kind`, `ts`, `session`,
`from`, `to`, `topic`, `replyTo`, `delivery`, `priority`, `ttl`, `execAt`,
`retain`, `retained`, `meta`.

---

## 5. Delivery Options

Delivery options are placed in the `header.delivery` field, separate from
application data in `payload`.

```typescript
type Delivery = {
  reliability?: "reliable" | "unreliable" | "latest"
  ordering?: "ordered" | "unordered"
  preferTransport?: "ws" | "rtc" | "auto"
  fallback?: boolean
  includeSelf?: boolean
  requireAck?: boolean
}
```

**Defaults** (applied when `delivery` is omitted):

```json
{
  "reliability": "reliable",
  "ordering": "ordered",
  "preferTransport": "auto",
  "fallback": true
}
```

### 5.1 Delivery Fields

| Field              | Meaning                                                |
| ------------------ | ------------------------------------------------------ |
| `reliability`      | `"reliable"`: message should arrive. `"unreliable"`: may be dropped. `"latest"`: only newest value matters — intermediate values MAY be conflated. |
| `ordering`         | `"ordered"`: preserve order within lane. `"unordered"`: allow faster unordered delivery. |
| `preferTransport`  | Preferred transport path.                              |
| `fallback`         | Use WebSocket if RTC path fails.                       |
| `includeSelf`      | Include sender in broadcast delivery. Default `false`. |
| `requireAck`       | Receiver must acknowledge.                             |

### 5.2 Priority and TTL

Priority and TTL are direct header fields, not nested in `delivery`:

| Field      | Meaning                                                |
| ---------- | ------------------------------------------------------ |
| `priority` | Message priority: `"low"`, `"normal"`, `"high"`, `"critical"`. Default `"normal"`. |
| `ttl`      | Discard if older than this many milliseconds.          |

`reliability: "latest"` governs *in-flight* delivery only: it lets the transport
drop stale queued values so a subscriber always converges on the newest. It says
nothing about a client that subscribes *after* a value was published. For a late
subscriber to receive the current value, the publisher must also mark the message
**retained** ([8.4](#84-retained-messages)); retention is the server-side
last-value cache, `reliability: "latest"` is the in-flight conflation hint, and
the two compose.

All delivery values are **hints**, not guarantees. Implementations SHOULD honor
them on a best-effort basis.

### 5.3 Reliability Boundary (Reconnect)

`reliability: "reliable"` is **connection-scoped**. Within a single live
connection it means the underlying transport — the WebSocket, or an ordered and
reliable RTC data channel ([15.1](#151-control-channel)) — preserves order and
delivers the frames the connection accepts. The protocol defines **no sequence
numbers, retransmission buffer, or replay window** above that transport.

Consequently, `reliable` does **not** survive a reconnect. Frames in flight when
a connection drops — sent but not yet delivered — MAY be lost. Resume
([3.3](#33-reconnection)) restores the client's identity, Project binding,
session/pool memberships, and subscriptions; it does **not** renumber, detect
gaps in, or replay application frames that were in flight during the outage.

`requireAck` ([19](#19-acknowledgements)) does not change this: it is an
end-to-end application signal that reports receipt of a specific frame. It has no
gap detection and triggers no retransmission, so it does not make delivery
reliable across a reconnect — it only tells the sender whether that one frame was
received.

An application that needs gap-free continuity across a reconnect must recover at
the application layer today — e.g. re-read current state from retained values
([8.4](#84-retained-messages)) or the join snapshot ([6.5](#65-join-snapshot)),
or carry its own application-level sequence numbers. A transport-level replay/ARQ
window that would make `reliable` survive a reconnect is a candidate future
addition, not part of this revision.

---

## 6. Sessions

### 6.1 Session Identity

A session is identified within its Project ([3.5](#35-projects)) by a
`(name, instance)` pair. The full identity of a room is therefore the triple:

```
(project, name, instance)
```

- **`name`** — the logical, reusable identity of a room (`"main-stage"`),
  carried in `header.session`. This is what a client "joins."
- **`instance`** — a client-supplied discriminator for *this particular
  instantiation* of the name. It lets a stable name be reused for distinct rooms
  over time: an event today and the "same" event tomorrow share a `name` but use
  different `instance` values, and are separate, non-colliding sessions. Defaults
  to `"default"` when omitted.

Two clients join the same room **only when all three parts match**. Varying
`instance` while keeping `name` stable is how a project spins up a fresh session
per event, installation, or point in time without renaming. The client owns
`instance` uniqueness — the server does not generate or track a session lifetime
identifier beyond this triple.

Within a single connection, a client MUST NOT hold two sessions that share a
`name` with different `instance` values, because `header.session` on subsequent
frames carries only the name. A join that would create such an ambiguity is
rejected with `session.ambiguous_instance` ([20.2](#202-error-codes)).

### 6.2 Join Session

Sessions are ephemeral -- they exist as long as at least one client is
connected. When the last client leaves, the server MAY destroy the session
and its associated data.

If the session does not exist, the server returns a `session.not_found` error
unless `create: true` is set in the payload. There is no separate create
request -- creation is an explicit option on join.

`create` defaults to `false`: an omitted `create` is treated identically to
`create: false`, so a bare join of a non-existent session yields
`session.not_found`. Client SDKs MUST NOT default `create` to `true`; they omit
the field unless the caller sets it. A caller that wants join-or-create must
pass `create: true` explicitly.

In a **lockdown** Project ([3.5.2](#352-operating-modes)), ad-hoc creation is
disallowed: a `session/join` with `create: true` is rejected with
`project.lockdown` ([20.2](#202-error-codes)). In implicit Projects and
non-lockdown declared Projects, `create: true` works as described.

```json
{
  "header": {
    "id": "msg_010",
    "resource": "session",
    "method": "join",
    "kind": "request",
    "session": "show-abc"
  },
  "payload": {
    "create": true,
    "instance": "2026-07-27-evening",
    "name": "dancer-1",
    "role": "performer",
    "meta": {
      "color": "red"
    },
    "snapshot": {
      "state": "manifest"
    }
  }
}
```

| Field      | Description                                                          |
| ---------- | ------------------------------------------------------------------- |
| `create`   | Create the session if it doesn't exist. Otherwise `session.not_found`. Default `false`. |
| `instance` | Instantiation discriminator for the session name. Default `"default"`. |
| `name`     | This client's display name within the session (not the session name). |
| `role`     | This client's role within the session.                              |
| `meta`     | Opaque per-client metadata for the session.                         |
| `snapshot` | Opt-in join-time state snapshot ([6.5](#65-join-snapshot)). Controls whether the response carries a shared-state snapshot. Peer presence is always included. Default: no state snapshot. |

The session's own name is `header.session`; `payload.name` is the joining
client's name. `instance` combines with `header.session` and the connection
Project to form the session identity ([6.1](#61-session-identity)).

Response:

```json
{
  "header": {
    "id": "msg_011",
    "resource": "session",
    "method": "join",
    "kind": "response",
    "session": "show-abc",
    "replyTo": "msg_010"
  },
  "payload": {
    "status": "ok",
    "clientId": "client_a7f3",
    "clients": [
      {
        "id": "client_b912",
        "name": "camera",
        "role": "sensor",
        "meta": {},
        "presence": { "x": 0.4, "y": 0.8 }
      },
      {
        "id": "client_a7f3",
        "name": "dancer-1",
        "role": "performer",
        "meta": {}
      }
    ],
    "snapshot": {
      "state": [
        { "key": "score", "version": 3 },
        { "key": "scene", "version": 1 }
      ]
    }
  }
}
```

Each entry in `clients` carries the peer's current `presence`
([11](#11-presence)) when that peer has set any — this is presence
sync-on-join, so a late joiner sees where everyone already is without waiting
for the next `presence/updated` event. A peer that has not set presence omits
the field. The `snapshot` block is present only when requested; its shape is
defined in [6.5](#65-join-snapshot).

### 6.3 Leave Session

```json
{
  "header": {
    "id": "msg_012",
    "resource": "session",
    "method": "leave",
    "kind": "request",
    "session": "show-abc"
  }
}
```

### 6.4 Session Events

When a client joins:

```json
{
  "header": {
    "id": "evt_001",
    "resource": "session",
    "method": "connected",
    "kind": "event",
    "session": "show-abc"
  },
  "payload": {
    "client": {
      "id": "client_b912",
      "name": "camera",
      "role": "sensor"
    }
  }
}
```

When a client leaves or disconnects:

```json
{
  "header": {
    "id": "evt_002",
    "resource": "session",
    "method": "disconnected",
    "kind": "event",
    "session": "show-abc"
  },
  "payload": {
    "clientId": "client_b912",
    "reason": "left"
  }
}
```

Valid disconnect reasons: `"left"`, `"timeout"`, `"kicked"`, `"error"`.

### 6.5 Join Snapshot

A session that has been running for hours holds state a late joiner or a
reconnecting client needs in order to catch up: who is where, and what the
current shared values are. The join response answers this in one round-trip
instead of forcing the client to poll.

**Presence** is always included: every entry in the response's `clients` array
carries that peer's current `presence` when set ([6.2](#62-join-session)). No
opt-in is required — presence is small and this is the sync-on-join pattern.

**Shared state** is opt-in via the request's `snapshot.state` field, because a
session's state can be large and many clients do not need all of it:

| `snapshot.state` | Response `snapshot.state`                                        |
| ---------------- | --------------------------------------------------------------- |
| `"none"` (default) | Omitted. The join carries no state snapshot.                  |
| `"manifest"`    | An array of `{ key, version }` for every `session`-scoped key. The client learns which keys exist and their versions, then `state/get`s ([12.3](#123-get)) only the ones it wants. |
| `"values"`      | An array of `{ key, version, value }` for every `session`-scoped key — the full current state inline, no follow-up gets. |

Only `session`-scoped values appear in the snapshot. `self`-scoped values are
private to the client that wrote them ([12.1](#121-set)) and are never included.
The manifest/values distinction lets a client trade a round-trip against payload
size: `"manifest"` bounds the response to key names and versions; `"values"`
front-loads everything.

A server MAY cap an inline `"values"` snapshot (by count or byte size) and
downgrade the overflow to manifest entries (`{ key, version }` with no `value`),
so a large session cannot produce an unbounded join response. Clients MUST treat
a missing `value` on a `"values"` request as "fetch this key explicitly."

**Retained topic values** are *not* part of the join snapshot: a joiner does not
yet know which topics it cares about. Those are delivered per-topic at subscribe
time via retained messages ([8.4](#84-retained-messages)). Presence + state
snapshot + retained-on-subscribe together give a late joiner the full current
state.

**Reconnection.** Resume ([3.3](#33-reconnection)) restores the connection's
subscriptions but not the *values* behind them. A resuming client that needs the
current state re-requests it the same way a fresh joiner would: retained values
arrive as its restored subscriptions are re-established, and it can re-issue a
snapshot request if it needs the state manifest again.

---

## 7. Pools

Pools are named matchmaking queues that pair clients into sessions. A pool
collects waiting members and groups them based on a configurable mode. The
server enforces the matching rules and guarantees atomic match execution.

Pools use WebSocket only.

### 7.1 Core Concepts

| Concept     | Description                                                |
| ----------- | ---------------------------------------------------------- |
| Pool        | Named matchmaking queue with a fixed mode and group size.  |
| Member      | Client waiting in the pool.                                |
| Matchmaker  | Privileged client that controls matching in delegated mode. |
| Claim       | Request to pair with a specific member.                    |
| Match       | Server-confirmed grouping. Members receive a session name. |

### 7.2 Modes

The mode is set at pool creation and is immutable for the pool's lifetime.
It determines how members are matched.

| Mode          | Who matches   | Members visible | How it works                                 |
| ------------- | ------------- | --------------- | -------------------------------------------- |
| `auto`        | Server        | No              | Server pairs members automatically (FIFO). Default. |
| `claim`       | Any member    | Yes             | First claim wins. Server matches immediately. |
| `mutual`      | Both members  | Yes             | Both must claim each other.                  |
| `propose`     | Both members  | Yes             | One proposes, other accepts or rejects.      |
| `delegated`   | Matchmaker    | Matchmaker only | Only matchmaker-role clients can assign groups. |

**Auto mode** is the default and the simplest. Members enter the pool and
the server pairs them in FIFO order. Members do not see each other and
cannot send claims. This mode scales to any pool size.

**Claim-based modes** (`claim`, `mutual`, `propose`) give members visibility
into the full member list. Members choose who to match with using client-side
logic. These modes are designed for small to medium pools where member
visibility is practical.

**Delegated mode** gives matching control to a matchmaker client. Regular
members do not see each other. The matchmaker receives member events and
assigns groups. This mode scales to any pool size.

### 7.3 Enter Pool

Minimal example (auto mode, the common case):

```json
{
  "header": {
    "id": "msg_100",
    "resource": "pool",
    "method": "enter",
    "kind": "request"
  },
  "payload": {
    "pool": "distant-touch",
    "create": true,
    "groupSize": 2
  }
}
```

Full example with all fields:

```json
{
  "header": {
    "id": "msg_100",
    "resource": "pool",
    "method": "enter",
    "kind": "request"
  },
  "payload": {
    "pool": "distant-touch",
    "create": true,
    "mode": "claim",
    "groupSize": 2,
    "role": "member",
    "attributes": {
      "mood": "calm",
      "language": "en"
    },
    "filter": {
      "language": "@self"
    }
  }
}
```

| Field        | Description                                                     |
| ------------ | --------------------------------------------------------------- |
| `policy`     | Name of a declared matchmaking policy on the connection's Project ([26.4](#264-matchmakingpolicy-schema)). When present, `pool`/`create`/`mode`/`groupSize`/`filter` are supplied by the policy and MUST NOT be set by the client. See below. |
| `pool`       | Pool name. Client-supplied (ad-hoc) form only; omit when using `policy`. |
| `create`     | Create the pool if it doesn't exist. Same pattern as session join. |
| `mode`       | Matching mode. Default `"auto"`. Only used on creation, ignored if pool exists. |
| `groupSize`  | Number of clients per match. Only used on creation.             |
| `role`       | `"member"` (default) or `"matchmaker"` (delegated mode only).   |
| `attributes` | Opaque metadata about this member. Broadcast to other members in claim-based modes, or to the matchmaker in delegated mode. Used by filters in auto mode. |
| `filter`     | Matching filter for auto mode. See section 7.4. Ignored when `policy` is used. |

There are two forms of `pool/enter`:

- **Policy-based** — the client names a declared policy with `policy` (or omits
  it to use the Project's default). The policy supplies `mode`, `groupSize`, and
  `filter`; the client cannot override them (that is the point — the config is
  server-owned). This is the "join the Project → land in a session" path
  ([7.12](#712-joining-a-project)).
- **Ad-hoc** — the client supplies `pool` and its own `create`/`mode`/
  `groupSize`/`filter`, minting or entering a client-named pool. This is the
  legacy form and remains available in implicit Projects and non-lockdown
  declared Projects.

**Policy resolution** applies to the policy-based form:

- If `policy` is omitted, the Project's `default` policy is used. If the Project
  declares no default policy, the server returns `pool.policy_required`
  ([20.2](#202-error-codes)).
- If the named policy does not exist on the Project, the server returns
  `pool.policy_not_found`.
- Policies are only meaningful in **declared** Projects. In an implicit Project
  there are no policies, so only the ad-hoc form works — behavior is exactly as
  in prior revisions.
- **`auto` policies:** the server matches per [7.4](#74-filters-auto-mode), mints
  a session, and sends `pool/matched` ([7.9](#79-match-result)) with the
  server-generated session name; the client then `session/join`s it (matched
  members are not auto-joined at the protocol level). This is the "no client-side
  matchmaking" payoff.
- **Interactive policies** (`claim`, `mutual`, `propose`, `delegated`): entering
  by policy name is allowed and the config is server-declared, but the existing
  interactive claim/propose/assign flow ([7.7](#77-claiming-claim-mutual-propose-modes),
  [7.8](#78-assigning-delegated-mode)) then proceeds unchanged. Policies
  supplement, not replace, interactive matchmaking.

**Example — policy-based entry:**

```json
{
  "header": {
    "id": "msg_100",
    "resource": "pool",
    "method": "enter",
    "kind": "request"
  },
  "payload": {
    "policy": "duos",
    "attributes": { "language": "en" }
  }
}
```

If the pool does not exist and `create` is false or omitted (ad-hoc form), the
server returns a `pool.not_found` error. As with session join
([6.2](#62-join-session)), `create` defaults to `false`: client SDKs MUST NOT
default it to `true`; they omit the field unless the caller sets it.

In a **lockdown** Project ([3.5.2](#352-operating-modes)), only the policy-based
form is permitted: an ad-hoc `pool/enter` with `create: true` (or any
client-supplied `mode`/`groupSize`/`filter`) is rejected with
`project.lockdown`. In implicit Projects and non-lockdown declared Projects, the
ad-hoc form remains available (additive).

**Response (auto and delegated modes):**

```json
{
  "header": {
    "id": "msg_101",
    "resource": "pool",
    "method": "enter",
    "kind": "response",
    "replyTo": "msg_100"
  },
  "payload": {
    "status": "ok",
    "pool": "distant-touch",
    "mode": "auto",
    "groupSize": 2
  }
}
```

In auto and delegated modes, the response does not include a member list.
Members are invisible to each other.

**Response (claim-based modes):**

```json
{
  "header": {
    "id": "msg_101",
    "resource": "pool",
    "method": "enter",
    "kind": "response",
    "replyTo": "msg_100"
  },
  "payload": {
    "status": "ok",
    "pool": "distant-touch",
    "mode": "claim",
    "groupSize": 2,
    "members": [
      { "id": "client_a7f3", "attributes": { "mood": "calm" } },
      { "id": "client_b912", "attributes": { "mood": "wild" } }
    ]
  }
}
```

In claim-based modes, the response includes the full member list so the
client can begin making matching decisions.

### 7.4 Filters (auto mode)

In auto mode, the server matches members automatically. By default, matching
is FIFO -- the two longest-waiting members are paired. Filters allow members
to constrain who they can be matched with.

A filter is a set of attribute keys with expected values. A match is only
made when all filters on **both** sides are satisfied.

**Literal value** -- match with members who have this exact attribute value:

```json
{
  "filter": {
    "language": "en"
  }
}
```

**`@self` reference** -- match with members who have the same value as this
member's own attribute:

```json
{
  "filter": {
    "language": "@self"
  }
}
```

If a member enters with `attributes: { "language": "en" }` and
`filter: { "language": "@self" }`, the server will only match them with
other members whose `language` attribute is `"en"`.

**Multiple filters** are combined with AND. All must be satisfied:

```json
{
  "attributes": { "language": "en", "region": "europe" },
  "filter": {
    "language": "@self",
    "region": "@self"
  }
}
```

**Filter compatibility:** A match requires that both members' filters are
satisfied by the other's attributes. If member A filters on
`{ "language": "@self" }` and member B has no filter, the match still
requires B's `language` attribute to equal A's. B's lack of filter means
B accepts anyone -- but A's filter still constrains the match.

If a member's filter references an attribute key that the other member does
not have, the filter is not satisfied and the match is skipped.

Filters are ignored in claim-based and delegated modes. In those modes,
matching decisions are made by clients or the matchmaker, not the server.

### 7.5 Leave Pool

```json
{
  "header": {
    "id": "msg_102",
    "resource": "pool",
    "method": "leave",
    "kind": "request"
  },
  "payload": {
    "pool": "distant-touch"
  }
}
```

### 7.6 Pool Member Events

Member events are broadcast differently depending on the mode:

- **Auto mode:** No member events are sent. Members are invisible.
- **Claim-based modes:** Member events are sent to all members.
- **Delegated mode:** Member events are sent to matchmaker clients only.

When a member enters the pool:

```json
{
  "header": {
    "id": "evt_100",
    "resource": "pool",
    "method": "member-joined",
    "kind": "event"
  },
  "payload": {
    "pool": "distant-touch",
    "member": {
      "id": "client_c441",
      "attributes": { "mood": "energetic" }
    }
  }
}
```

When a member leaves or is removed:

```json
{
  "header": {
    "id": "evt_101",
    "resource": "pool",
    "method": "member-left",
    "kind": "event"
  },
  "payload": {
    "pool": "distant-touch",
    "memberId": "client_c441",
    "reason": "left"
  }
}
```

Valid reasons: `"left"`, `"matched"`, `"timeout"`, `"disconnected"`.

### 7.7 Claiming (claim, mutual, propose modes)

Members send a claim request to request a match with a specific target. Claims
are not available in auto or delegated modes.

```json
{
  "header": {
    "id": "msg_110",
    "resource": "pool",
    "method": "claim",
    "kind": "request"
  },
  "payload": {
    "pool": "distant-touch",
    "target": "client_b912"
  }
}
```

Behavior depends on the pool's mode:

**Claim:** The server matches immediately. The target has no say. The
server responds with a `pool/matched` event to both clients.

**Mutual:** The server records the claim. If the target has also claimed the
claimer, the match is confirmed and both receive a `pool/matched` event. If
not yet mutual, the server acknowledges the pending claim:

```json
{
  "header": {
    "id": "msg_111",
    "resource": "pool",
    "method": "claim",
    "kind": "response",
    "replyTo": "msg_110"
  },
  "payload": {
    "status": "pending",
    "pool": "distant-touch",
    "target": "client_b912"
  }
}
```

**Propose:** The target receives a proposal event:

```json
{
  "header": {
    "id": "evt_110",
    "resource": "pool",
    "method": "proposal",
    "kind": "event"
  },
  "payload": {
    "pool": "distant-touch",
    "from": "client_a7f3",
    "attributes": { "mood": "calm" }
  }
}
```

The target responds with accept or reject:

```json
{
  "header": {
    "id": "msg_112",
    "resource": "pool",
    "method": "accept",
    "kind": "request"
  },
  "payload": {
    "pool": "distant-touch",
    "from": "client_a7f3"
  }
}
```

```json
{
  "header": {
    "id": "msg_113",
    "resource": "pool",
    "method": "reject",
    "kind": "request"
  },
  "payload": {
    "pool": "distant-touch",
    "from": "client_a7f3"
  }
}
```

On rejection, the claimer receives:

```json
{
  "header": {
    "id": "evt_111",
    "resource": "pool",
    "method": "claim-rejected",
    "kind": "event"
  },
  "payload": {
    "pool": "distant-touch",
    "target": "client_b912"
  }
}
```

Both sides remain in the pool and can try again with other members.

### 7.8 Assigning (delegated mode)

In delegated mode, only clients with `role: "matchmaker"` can control
matching. Regular members cannot see each other or send claims. The
matchmaker receives `pool/member-joined` and `pool/member-left` events
and uses them to make matching decisions.

```json
{
  "header": {
    "id": "msg_120",
    "resource": "pool",
    "method": "assign",
    "kind": "request"
  },
  "payload": {
    "pool": "distant-touch",
    "groups": [
      ["client_a7f3", "client_b912"],
      ["client_c441", "client_d228"]
    ]
  }
}
```

The server validates that all referenced clients are current pool members
and that each group matches the pool's `groupSize`. The matchmaker receives
confirmation:

```json
{
  "header": {
    "id": "msg_121",
    "resource": "pool",
    "method": "assign",
    "kind": "response",
    "replyTo": "msg_120"
  },
  "payload": {
    "status": "ok",
    "pool": "distant-touch",
    "matched": [
      { "group": ["client_a7f3", "client_b912"], "session": "dt-a1b2c3" },
      { "group": ["client_c441", "client_d228"], "session": "dt-d4e5f6" }
    ]
  }
}
```

The matchmaker stays in the pool -- it is not consumed by matching. It can
assign multiple batches over time.

A matchmaker that disconnects does not affect existing members. Members
remain in the pool until matched, until they leave, or until their
connection times out. A new matchmaker can enter the pool at any time.

### 7.9 Match Result

On successful match (in any mode), all matched members receive:

```json
{
  "header": {
    "id": "evt_120",
    "resource": "pool",
    "method": "matched",
    "kind": "event"
  },
  "payload": {
    "pool": "distant-touch",
    "session": "dt-a1b2c3",
    "peers": [
      { "id": "client_a7f3", "attributes": { "mood": "calm" } },
      { "id": "client_b912", "attributes": { "mood": "wild" } }
    ]
  }
}
```

After a match:

1. Matched members are removed from the pool.
2. In claim-based modes, other pool members receive `pool/member-left` with
   `reason: "matched"` for each matched member. In delegated mode, the
   matchmaker receives these events. In auto mode, no events are sent.
3. Matched members are **not** automatically joined to the session. They must
   send a `session/join` request with the provided session name. This gives
   clients time to transition (show a "matched" screen, load assets, etc.).
4. The session name is server-generated and unique. It belongs to the pool's
   Project ([3.5](#35-projects)) — matched members are already bound to that
   Project by their connection — and uses the `"default"` instance. Because
   the name is unique per match, members omit `instance` when joining.

### 7.10 Group Size

The `groupSize` field determines how many members form a match. It is set at
pool creation and is immutable.

- `groupSize: 2` -- pair matching (distant-touch, 1v1 games).
- `groupSize: 3` or higher -- group matching (team games, ensemble performances).

In claim-based modes (`claim`, `mutual`, `propose`), all members of a
group must be resolved before the match fires. For `groupSize > 2` in
`claim` mode, the server collects claims until a complete group is formed:
when N members have all claimed each other (directly or transitively), the
match fires.

For `groupSize > 2` in `delegated` mode, the matchmaker specifies complete
groups in the assign request.

For `groupSize > 2` in `auto` mode, the server collects members until
`groupSize` is reached (respecting filters), then fires the match.

### 7.11 Pool Lifecycle

- A pool is created on the first `pool/enter` request with `create: true`.
- A pool is destroyed when the last member (including matchmakers) leaves.
- Mode and group size are immutable after creation.
- Members that disconnect enter the resume window (same as sessions). If
  they reconnect, their pool membership is restored. If the resume window
  expires, `pool/member-left` fires with `reason: "timeout"`.
- Pending claims are cleared when a member leaves or is matched.

### 7.12 Joining a Project

With a **declared** Project ([3.5.2](#352-operating-modes)), a client no longer
performs matchmaking itself. It *joins the Project* and the server routes it into
the right ephemeral session according to the declared policy
([26.4](#264-matchmakingpolicy-schema)):

- **`auto` policies** yield **server routing**: the client enters by policy name
  ([7.3](#73-enter-pool)), the server matches, mints a session, and delivers its
  name via `pool/matched` ([7.9](#79-match-result)); the client then joins that
  session. The client never chooses `mode`, `groupSize`, or `filter` — the
  Project owns them.
- **Interactive policies** (`claim`, `mutual`, `propose`, `delegated`) stay an
  **explicit, client-driven** operation: entering by policy name is allowed, but
  the interactive flow ([7.7](#77-claiming-claim-mutual-propose-modes),
  [7.8](#78-assigning-delegated-mode)) proceeds as before. Policies supplement,
  they do not replace, interactive matchmaking.

**SDK sugar (non-normative).** SDKs are encouraged to expose a single call —
sketched as `starfish.join(project, { policy?, attributes? })` — that connects
(declaring the Project), enters the named-or-default policy, and auto-joins the
matched session, so that "clients join a Project, not a Session" holds
end-to-end. The wire protocol above is authoritative; per-language method naming
is settled in the SDK-specific work, not here.

---

## 8. Topic Pub/Sub

### 8.1 Subscribe

```json
{
  "header": {
    "id": "msg_020",
    "resource": "topic",
    "method": "subscribe",
    "kind": "request",
    "session": "show-abc",
    "topic": "lights"
  }
}
```

Response:

```json
{
  "header": {
    "id": "msg_021",
    "resource": "topic",
    "method": "subscribe",
    "kind": "response",
    "session": "show-abc",
    "topic": "lights",
    "replyTo": "msg_020"
  },
  "payload": {
    "status": "ok"
  }
}
```

If the topic has a retained (last-value) message ([8.4](#84-retained-messages)),
the server delivers it immediately after this response as a `topic/message`
event marked `retained: true`. A subscribe to a topic with no retained value
produces no such event.

### 8.2 Unsubscribe

```json
{
  "header": {
    "id": "msg_022",
    "resource": "topic",
    "method": "unsubscribe",
    "kind": "request",
    "session": "show-abc",
    "topic": "lights"
  }
}
```

### 8.3 Publish

```json
{
  "header": {
    "id": "msg_023",
    "resource": "topic",
    "method": "publish",
    "kind": "request",
    "session": "show-abc",
    "topic": "lights",
    "retain": true,
    "delivery": {
      "preferTransport": "auto",
      "reliability": "reliable"
    }
  },
  "payload": {
    "cue": "blackout"
  }
}
```

`header.retain` (default `false`) asks the server to cache this message as the
topic's last value and replay it to future subscribers ([8.4](#84-retained-messages)).
It is independent of `delivery` and of who is currently subscribed; a publish to
a topic with no live subscribers still updates the retained value.

Delivered to subscribers as:

```json
{
  "header": {
    "id": "msg_023",
    "resource": "topic",
    "method": "message",
    "kind": "event",
    "session": "show-abc",
    "from": "client_a7f3",
    "topic": "lights"
  },
  "payload": {
    "cue": "blackout"
  }
}
```

The publisher does not receive its own message unless it is also subscribed to
the topic.

**Scheduled cue.** Set `header.execAt` to a synced server time and every
subscriber surfaces the message at the same instant (§22). The server forwards
immediately and preserves `execAt` on the delivered `topic/message`:

```json
{
  "header": {
    "id": "msg_024",
    "resource": "topic",
    "method": "publish",
    "kind": "request",
    "session": "show-abc",
    "topic": "lights",
    "execAt": 1783440002000
  },
  "payload": {
    "cue": "blackout"
  }
}
```

### 8.4 Retained Messages

A **retained** message is the topic's last value, cached server-side and
delivered to every future subscriber the moment it subscribes. This is what
gives a late joiner the current lighting cue, the current scene, or the current
sensor reading without waiting for the next live publish. It mirrors MQTT
retained messages and NATS last-value / KV semantics.

**Publishing.** Set `header.retain: true` on a `topic/publish` ([8.3](#83-publish)).
The server stores that message — payload plus the publishing `from` — as the
retained value for `(project, session, topic)`, replacing any previous retained
value. Retention is orthogonal to live delivery: the message is still fanned out
to current subscribers exactly as an ordinary publish, *and* it is cached.

**Delivery on subscribe.** When a client subscribes ([8.1](#81-subscribe)) to a
topic that has a retained value, the server delivers it immediately after the
subscribe response, as a normal `topic/message` event with `header.retained: true`:

```json
{
  "header": {
    "id": "msg_023",
    "resource": "topic",
    "method": "message",
    "kind": "event",
    "session": "show-abc",
    "from": "client_a7f3",
    "topic": "lights",
    "retained": true
  },
  "payload": {
    "cue": "blackout"
  }
}
```

`header.retained: true` marks the message as a replayed cached value, not a live
publish, so a receiver can distinguish "this is the current state" from "this
just happened." The original publisher's `from` is preserved. Live messages
never carry `retained`.

**Clearing.** Publishing with `retain: true` and a `null` payload deletes the
retained value. Future subscribers then receive nothing on subscribe until a new
retained value is published. (A `null` payload also delivers to current
subscribers as a live message, per normal publish semantics.)

**Transport.** Retained delivery always uses WebSocket — the server holds the
cache and delivers it authoritatively, independent of the subscriber's
`preferTransport`. The RTC stream channel ([15.2](#152-stream-channel)) retains
nothing; retained state is a WebSocket-plane concept.

**Lifetime.** Retained values live with the session and are destroyed when the
session is ([6.2](#62-join-session)). They are per-topic, unbounded in count of
topics but exactly one value per topic.

**Capability.** A server advertises retained-message support via
`welcome.topics.retain` ([3.1](#31-websocket-connection)). Conforming servers
support it; against a server that does not, `retain: true` is ignored and no
value is cached.

### 8.5 Message History (Replay)

Retained messages give the **last** value. Some clients want the **last N** (or
last T) messages replayed on subscribe — a bounded scrollback for a chat-like
topic or a short event log. This is an **optional** capability, distinct from
retention, and is **not specified in this revision**. The seam is reserved:

- A server that supports it advertises the bounds it will honor via
  `welcome.topics.history` ([3.1](#31-websocket-connection)), e.g.
  `{ "maxMessages": 100, "maxAge": 60000 }`. `null` (the default) means no
  history.
- The subscribe-time request shape (a `replay` option on `topic/subscribe`) and
  the replayed-message marker are left to a follow-up revision so that retained
  topics and the join snapshot can land first.

Until then, clients needing scrollback should model it explicitly as
`session`-scoped shared state ([12](#12-shared-state-operations)) rather than
relying on topic history.

---

## 9. Direct Messaging

### 9.1 Send to Client

```json
{
  "header": {
    "id": "msg_030",
    "resource": "message",
    "method": "send",
    "kind": "request",
    "session": "show-abc",
    "to": "client_b912"
  },
  "payload": {
    "gesture": "freeze"
  }
}
```

Delivered as:

```json
{
  "header": {
    "id": "msg_030",
    "resource": "message",
    "method": "message",
    "kind": "event",
    "session": "show-abc",
    "from": "client_a7f3",
    "to": "client_b912"
  },
  "payload": {
    "gesture": "freeze"
  }
}
```

A direct message may also carry `header.execAt` for a scheduled cue; the server
preserves it on the delivered `message/message` (§22).

---

## 10. Broadcast

Broadcast sends to all clients in the current session except the sender.

```json
{
  "header": {
    "id": "msg_040",
    "resource": "session",
    "method": "broadcast",
    "kind": "request",
    "session": "show-abc"
  },
  "payload": {
    "cue": "start"
  }
}
```

Delivered to each recipient as:

```json
{
  "header": {
    "id": "msg_040",
    "resource": "session",
    "method": "broadcast",
    "kind": "event",
    "session": "show-abc",
    "from": "client_a7f3"
  },
  "payload": {
    "cue": "start"
  }
}
```

Unlike `topic/publish` (§8.3) and `message/send` (§9.1) — which are **rewritten**
to `topic/message` and `message/message` on delivery — broadcast is **not**
rewritten: the delivered event keeps `resource: "session"` / `method: "broadcast"`,
and only `kind` changes from `"request"` to `"event"`. The server sets `from` to
the sender's authenticated `clientId` (§25 rule 3), echoes `session`, and preserves
the request `id` (and `execAt`, when present, for a scheduled cue — §22);
`payload` passes through unchanged. Because the delivered frame is
`session/broadcast` and not `message/message`, SDKs surface it through the general
event stream (`events$`, §23), not the direct-message stream (`messages$`, §24).

By default the sender is excluded from delivery. To include the sender, set
`includeSelf` in `header.delivery` (§5.1):

```json
{
  "header": {
    "id": "msg_041",
    "resource": "session",
    "method": "broadcast",
    "kind": "request",
    "session": "show-abc",
    "delivery": {
      "includeSelf": true
    }
  },
  "payload": {
    "cue": "start"
  }
}
```

**SDK mapping:**

```typescript
starfish.broadcast(payload, { includeSelf: false })
```

---

## 11. Presence

Presence is ephemeral per-client metadata scoped to a session. It is always
full-replace -- there is no partial diff. Clients send the complete presence
object each time.

### 11.1 Set Presence

```json
{
  "header": {
    "id": "msg_050",
    "resource": "presence",
    "method": "set",
    "kind": "request",
    "session": "show-abc"
  },
  "payload": {
    "role": "dancer",
    "color": "red",
    "x": 0.4,
    "y": 0.8
  }
}
```

### 11.2 Presence Update Event

```json
{
  "header": {
    "id": "evt_050",
    "resource": "presence",
    "method": "updated",
    "kind": "event",
    "session": "show-abc",
    "from": "client_a7f3"
  },
  "payload": {
    "role": "dancer",
    "color": "red",
    "x": 0.4,
    "y": 0.8
  }
}
```

### 11.3 Throttling

Servers SHOULD throttle presence broadcasts. Recommended default: at most one
broadcast per client per 50ms (20 Hz). Clients sending faster than the throttle
rate will have intermediate values dropped -- only the latest value is
broadcast.

For high-frequency ephemeral data (60fps cursor positions, sensor streams),
use `topic/publish` with `delivery.reliability: "latest"` instead of presence.

Presence uses WebSocket unless the implementation explicitly opts into RTC
delivery for presence.

---

## 12. Shared State Operations

State operations are server-authoritative and MUST use WebSocket.

### 12.1 Set

```json
{
  "header": {
    "id": "msg_060",
    "resource": "state",
    "method": "set",
    "kind": "request",
    "session": "show-abc"
  },
  "payload": {
    "key": "score",
    "scope": "session",
    "op": "replace",
    "value": 12
  }
}
```

Response:

```json
{
  "header": {
    "id": "msg_061",
    "resource": "state",
    "method": "set",
    "kind": "response",
    "session": "show-abc",
    "replyTo": "msg_060"
  },
  "payload": {
    "status": "ok",
    "key": "score",
    "scope": "session",
    "value": 12,
    "version": 3
  }
}
```

**Scopes:**

| Scope     | Description                                      |
| --------- | ------------------------------------------------ |
| `self`    | Private to the client. Other clients cannot read. |
| `session` | Shared across all clients in the session.        |

**Operations:**

| Op             | Description                                  |
| -------------- | -------------------------------------------- |
| `replace`      | Replace entire value.                        |
| `merge`        | Shallow merge into existing object.          |
| `set.add`      | Add element to a set.                        |
| `set.remove`   | Remove element from a set.                   |
| `list.add`     | Append element to a list.                    |
| `list.remove`  | Remove element from a list.                  |
| `counter.add`  | Add numeric value to counter.                |
| `delete`       | Delete the key.                              |

### 12.2 Conflict Resolution

The default conflict strategy is **last-write-wins**. Clients that need
stronger guarantees can use **optimistic concurrency** via `expectedVersion`.

The `version` field is a monotonically increasing integer per key, maintained
by the server. It is returned in set responses, get responses, and
state changed events.

**Last-write-wins** (default): omit `expectedVersion`. The server accepts
the write unconditionally.

**Optimistic concurrency**: include `expectedVersion` in the set payload.
The server rejects the write if the key's current version does not match.

```json
{
  "header": {
    "id": "msg_060",
    "resource": "state",
    "method": "set",
    "kind": "request",
    "session": "show-abc"
  },
  "payload": {
    "key": "score",
    "scope": "session",
    "op": "replace",
    "value": 12,
    "expectedVersion": 2
  }
}
```

If the version does not match, the server responds with a conflict error:

```json
{
  "header": {
    "id": "err_060",
    "resource": "state",
    "method": "set",
    "kind": "response",
    "replyTo": "msg_060"
  },
  "payload": {
    "status": "error",
    "error": {
      "code": "state.conflict",
      "resource": "state",
      "message": "Version mismatch.",
      "retry": true
    },
    "details": {
      "key": "score",
      "expectedVersion": 2,
      "actualVersion": 5,
      "currentValue": 47
    }
  }
}
```

The `details.currentValue` field returns the current value so the client can
retry without an extra get round-trip.

For a new key that does not yet exist, use `"expectedVersion": 0`.

### 12.3 Get

```json
{
  "header": {
    "id": "msg_062",
    "resource": "state",
    "method": "get",
    "kind": "request",
    "session": "show-abc"
  },
  "payload": {
    "key": "score",
    "scope": "session"
  }
}
```

Response:

```json
{
  "header": {
    "id": "msg_063",
    "resource": "state",
    "method": "get",
    "kind": "response",
    "session": "show-abc",
    "replyTo": "msg_062"
  },
  "payload": {
    "status": "ok",
    "key": "score",
    "scope": "session",
    "value": 12,
    "version": 3
  }
}
```

### 12.4 Per-Key Subscription

By default, `state/changed` events (§12.5) fan out every `session`-scoped
mutation to every client in the session. A client that cares about only a few
keys can narrow this to a per-key (or per-prefix) subscription.

`state/subscribe` request:

```json
{
  "header": {
    "id": "msg_064",
    "resource": "state",
    "method": "subscribe",
    "kind": "request",
    "session": "show-abc"
  },
  "payload": {
    "scope": "session",
    "keys": ["score"],
    "prefixes": ["sketch/"]
  }
}
```

Response:

```json
{
  "header": {
    "id": "msg_065",
    "resource": "state",
    "method": "subscribe",
    "kind": "response",
    "session": "show-abc",
    "replyTo": "msg_064"
  },
  "payload": {
    "status": "ok"
  }
}
```

At least one of `keys` or `prefixes` MUST be present. A request naming neither is
rejected with `state.invalid_subscription`. Repeated subscribes are additive: the
connection's subscription set is the union of all keys and prefixes it has
registered.

`state/unsubscribe` removes specific keys and/or prefixes:

```json
{
  "header": {
    "id": "msg_066",
    "resource": "state",
    "method": "unsubscribe",
    "kind": "request",
    "session": "show-abc"
  },
  "payload": {
    "scope": "session",
    "keys": ["score"]
  }
}
```

Omitting both `keys` and `prefixes` clears **all** state subscriptions for the
connection. Unsubscribe is idempotent — removing a key or prefix that was never
subscribed is a no-op that still responds `{ "status": "ok" }`.

**Semantics:**

- **Opt-in filtering.** A client with **no** state subscriptions receives every
  `session`-scoped `state/changed` event (the default firehose). Once it registers
  at least one subscription, it receives `state/changed` **only** for keys that
  exactly match a subscribed key **or** start with a subscribed prefix.
- **Prefix matching** is a literal string prefix: prefix `p` matches key `k` when
  `k` starts with `p`. The protocol imposes no delimiter convention.
- **Scope.** Subscriptions apply to `session` scope only. `self`-scoped values
  are private to the client and are never fanned out to other clients.
- **Lifetime.** Subscriptions are per-connection and are cleared on disconnect.
  Unlike session, pool, and topic memberships (§3.3), they are **not** restored by
  a successful resume, so a client MUST replay them. After a successful resume
  (`resumed: true`) the client re-subscribes immediately; after a failed or
  expired resume (`resumed: false`) it must first re-join the session, then
  re-subscribe.

### 12.5 State Change Event

Delivered to session clients when a `session`-scoped value changes, **including
the client that made the change** (it receives its own `state/changed`, subject to
its subscription filter). `self`-scoped writes never emit a `state/changed` event
to anyone.

A client with no state subscriptions receives every change; a client with an active
subscription (§12.4) receives only changes whose key matches one of its subscribed
keys or prefixes. This filter is **enforced by the server**; clients MAY filter
again locally but are not required to for correctness:

```json
{
  "header": {
    "id": "evt_060",
    "resource": "state",
    "method": "changed",
    "kind": "event",
    "session": "show-abc"
  },
  "payload": {
    "key": "score",
    "scope": "session",
    "op": "replace",
    "value": 12,
    "version": 3,
    "updatedBy": "client_a7f3"
  }
}
```

---

## 13. WebRTC

WebRTC is optional and always coordinated through WebSocket signaling.

### 13.1 Responsibilities

**The WebSocket server** is responsible for:

- Peer discovery
- SDP and ICE relay (signaling)
- Session authorization
- Fallback delivery
- Topic subscription authority

**RTC peers** are responsible for:

- DataChannel creation and management
- Direct delivery
- Optional low-latency topic fanout
- Peer health checks

### 13.2 Production ICE/TURN

The `welcome.rtc.iceServers` example in §3.1 lists only a STUN server. STUN is
enough on open networks, but **production deployments need a TURN relay.** Venue,
gallery, museum, corporate, and mobile carrier networks routinely block direct
peer-to-peer connectivity; when they do, STUN-only ICE finds no working candidate
pair and the RTC peer connection never establishes.

TURN credentials flow through the same `welcome.rtc.iceServers` field. Each entry
may carry `urls`, and — for TURN — a `username` and `credential`:

```json
"rtc": {
  "iceServers": [
    { "urls": "stun:stun.l.google.com:19302" },
    {
      "urls": ["turn:turn.example.com:3478", "turns:turn.example.com:5349"],
      "username": "1783440000:client_a7f3",
      "credential": "9f2a1b3c4d5e6f70"
    }
  ]
}
```

Servers SHOULD issue short-lived, per-connection TURN credentials in the welcome
rather than embedding long-lived shared secrets in clients.

**When no relay is reachable**, ICE fails and the peer connection does not
establish (§14.6, `reason: "ice_failed"`). Delivery then falls back to WebSocket
per §16.2 (when `fallback: true`, the default) — the message still arrives, but
the low-latency RTC path is silently lost. Because this fallback is silent,
production servers SHOULD advertise TURN so it is the exception, not the norm.
The media plane has the same requirement, tracked in §18.7.

### 13.3 Data Mesh Scaling Boundary

The RTC data mesh has a scaling boundary that mirrors the media plane's (§18.7):

- **The mesh has no server-side fan-out.** Sending to *K* peers over RTC is *K*
  separate sends from the publisher; across a session of *N* peers this is
  *O(N²)* traffic, dominated by the high-frequency unreliable lanes (cursor,
  pose, sensor streams on `starfish.stream`).
- **Unlike media, the data plane has a cheap server-routed escape hatch today.**
  Plain WebSocket delivery fans out server-side (§8), so the remedy for "too many
  peers" is simply routing broadcast and topic traffic over WS instead of the RTC
  mesh — the default `auto` routing already does this for `session/broadcast`
  (§16.3). Media has no equivalent until an SFU exists (§18.7); a future
  server-routed low-latency transport (WebTransport) would give the data plane
  one for latency-sensitive traffic too.
- **Documented SDK warning threshold.** An SDK SHOULD warn when a session's RTC
  data mesh grows beyond a **soft threshold — recommended default 16 peers,
  configurable** — advising the application to route broadcast/topic traffic over
  a server-routed transport rather than the mesh. This threshold is **advisory
  only: there is no hard cap.** An SDK MUST NOT refuse to open additional peer
  connections, reject peers, or otherwise change behavior once the threshold is
  crossed — it only emits a warning.

---

## 14. RTC Connection Lifecycle

### 14.1 Request Peer Connection

```json
{
  "header": {
    "id": "rtc_001",
    "resource": "rtc",
    "method": "connect",
    "kind": "request",
    "session": "show-abc",
    "to": "client_b912"
  },
  "payload": {
    "channels": ["control", "stream", "state"]
  }
}
```

### 14.2 RTC Offer

```json
{
  "header": {
    "id": "rtc_002",
    "resource": "rtc",
    "method": "offer",
    "kind": "event",
    "session": "show-abc",
    "from": "client_a7f3",
    "to": "client_b912"
  },
  "payload": {
    "sdp": "..."
  }
}
```

### 14.3 RTC Answer

```json
{
  "header": {
    "id": "rtc_003",
    "resource": "rtc",
    "method": "answer",
    "kind": "event",
    "session": "show-abc",
    "from": "client_b912",
    "to": "client_a7f3"
  },
  "payload": {
    "sdp": "..."
  }
}
```

### 14.4 ICE Candidate

```json
{
  "header": {
    "id": "rtc_004",
    "resource": "rtc",
    "method": "ice",
    "kind": "event",
    "session": "show-abc",
    "from": "client_a7f3",
    "to": "client_b912"
  },
  "payload": {
    "candidate": {}
  }
}
```

### 14.5 RTC Connected

```json
{
  "header": {
    "id": "evt_070",
    "resource": "rtc",
    "method": "connected",
    "kind": "event",
    "session": "show-abc",
    "from": "client_a7f3",
    "to": "client_b912"
  }
}
```

### 14.6 RTC Disconnected

```json
{
  "header": {
    "id": "evt_071",
    "resource": "rtc",
    "method": "disconnected",
    "kind": "event",
    "session": "show-abc",
    "from": "client_a7f3",
    "to": "client_b912"
  },
  "payload": {
    "reason": "ice_failed"
  }
}
```

---

## 15. RTC DataChannels

Starfish defines three standard DataChannel lanes.

### 15.1 Control Channel

**Label:** `starfish.control`

```json
{ "ordered": true }
```

Used for:

- Reliable direct messages
- Control cues
- Acknowledgements
- Peer-level protocol events

### 15.2 Stream Channel

**Label:** `starfish.stream`

```json
{ "ordered": false, "maxRetransmits": 0 }
```

Used for:

- Pose and cursor positions
- Sensor streams
- Audio analysis
- Continuous ephemeral values

### 15.3 State Channel

**Label:** `starfish.state`

```json
{ "ordered": true }
```

Used for:

- Peer-shared state
- State diffs
- Optional CRDT payloads

All RTC DataChannel payloads use the same Starfish frame envelope.

---

## 16. Transport Selection

The client chooses transport based on `header.delivery.preferTransport`.

### 16.1 `preferTransport: "ws"`

Always send through WebSocket.

### 16.2 `preferTransport: "rtc"`

Send through RTC if available. If unavailable:

- If `fallback: true`: send through WebSocket.
- If `fallback: false`: fail with `transport.unavailable` error.

### 16.3 `preferTransport: "auto"`

Recommended default routing:

| Message                                            | Default transport                    |
| -------------------------------------------------- | ------------------------------------ |
| `state/*`                                          | WebSocket only                       |
| `session/*`                                        | WebSocket only                       |
| `pool/*`                                           | WebSocket only                       |
| `presence/*`                                       | WebSocket                            |
| `topic/publish` (reliable)                         | WebSocket                            |
| `topic/publish` (unreliable / latest)              | RTC if peer path exists, else WS     |
| `message/send` (reliable)                          | RTC if connected, else WS            |
| `message/send` (unreliable / latest)               | RTC preferred                        |
| `session/broadcast`                                | WebSocket (unless RTC mesh enabled)  |

---

## 17. Topic Routing over RTC

Topic subscription authority remains server-side. A client may only receive
RTC topic messages for topics it has subscribed to through WebSocket.

**Flow:**

1. Client subscribes via WebSocket.
2. Server records subscription.
3. Server pushes subscription map to the topic's **recipients** via `topic/peers`
   (subscribers ∪ registered publishers — see §17.2).
4. Publisher delivers topic messages over RTC to the peers listed in the map.
5. **Receiver MUST validate** incoming RTC topic messages against its own
   subscription set. Drop unauthorized messages silently.

The subscription map may be stale. This is acceptable -- Starfish uses
**eventual consistency** for RTC topic routing:

- A newly subscribed client may miss messages until the publisher receives
  the updated `topic/peers` event.
- A recently unsubscribed client may receive messages it no longer wants.
  The receiver drops them.

### 17.1 Subscription Map Event

```json
{
  "header": {
    "id": "evt_080",
    "resource": "topic",
    "method": "peers",
    "kind": "event",
    "session": "show-abc",
    "topic": "pose"
  },
  "payload": {
    "subscribers": ["client_b912", "client_c441"]
  }
}
```

The `subscribers` array always lists **subscribers only** — a registered
publisher (§17.2) that is not itself subscribed does not appear in it. The event
is *delivered* to subscribers ∪ publishers, but its payload describes the set a
publisher should send to.

### 17.2 Publisher Interest Registration

A client that intends to **send** on a topic over RTC — but does not want to
**receive** that topic — registers publisher interest. This separates
publish-intent from receive-intent: without it, the only way for a publisher to
learn the subscriber map is to subscribe to its own topic, which forces it to
receive every other publisher's traffic on that topic (a mesh fan-out foot-gun,
§18.7).

The server maintains, per topic, a **publisher set** distinct from the subscriber
set. It delivers the `topic/peers` event (§17.1) to **subscribers ∪ publishers**,
so a registered publisher receives the subscriber map without subscribing.
Tracks and payloads still flow **only to subscribers**: registration grants a
publisher the map, never membership in it.

Registration is additive — it introduces no new frame envelope and no protocol
version bump. A client registers with a `topic/register` request and withdraws
with `topic/unregister`:

```json
{
  "header": {
    "id": "msg_024",
    "resource": "topic",
    "method": "register",
    "kind": "request",
    "session": "show-abc",
    "topic": "pose"
  }
}
```

- On `register`, the server adds the client to the topic's publisher set and
  immediately pushes the current `topic/peers` map to the topic's recipients, so
  the new publisher learns the subscriber list at once.
- On `unregister`, the server removes the client from the publisher set. It is
  also removed automatically when it leaves the session or disconnects.
- A client that is both a subscriber and a registered publisher is a member of
  both sets; leaving one does not affect the other.

This registration is **SFU-forward**: an SFU already separates ingest
(publishers) from egress (subscribers), so the publisher set is exactly the
ingest-side concept an SFU needs — enabling one requires no new signal (§18.6).

---

## 18. Media Plane

> **Status:** additive minor revision. This section introduces a realtime
> **media plane** for sharing WebRTC `MediaStream`s (camera, mic, screen,
> `canvas.captureStream()`). It reuses the existing RTC signaling (§14), the
> DataChannels (§15), and the topic subscription map (§17). It adds **no new
> frame envelope**, **no protocol `v` bump**, and **no required server changes**
> for the mesh phase. Design reference: `protocol/rfcs/0001-realtime-media.md`.

Where the data plane (§8–§12) carries JSON payloads, the media plane carries
live WebRTC tracks between peers. Media addressing **mirrors data addressing**:
the same session / subset / topic scopes apply. The plane is designed so an
**SFU (Selective Forwarding Unit) can be introduced later** (§18.6) without any
change to application code or the frame envelope.

### 18.1 Conceptual Model

The media plane is **declarative**: a client states *what* it wants to share and
*with whom* (a scope); the SDK realizes that intent over the active topology
(peer-to-peer mesh now, SFU later). Applications never touch transceivers,
renegotiation, or glare.

| Concept          | Meaning                                                                 |
| ---------------- | ----------------------------------------------------------------------- |
| **Publication**  | A local track/stream the client shares, with a declared **scope**.      |
| **Subscription** | A client's declared interest in receiving media for a topic.            |
| **RemoteStream** | Inbound media, tagged `{ peerId, topic? }` for the receiving app.       |
| **Scope**        | Where a publication is delivered: `session`, `audience`, or `topic`.    |

**Scope** is one of:

- `session` — every peer in the session (the default; the broadcast case).
- `audience: [peerId, …]` — a specific subset of peers (the direct case).
- `topic: name` — whoever is subscribed to that media topic (the pub/sub case).

Scope is **declarative intent**, never an imperative "open these connections."
This is precisely what lets the mesh and a future SFU share one API (§18.6).

### 18.2 Media Addressing

Media addressing mirrors the data plane one-to-one. The verbs are
**`share` / `unshare`** — deliberately distinct from topic `publish`/`subscribe`
(§8) so that sharing a track to a media topic does not collide with publishing a
JSON message on a data topic.

| Data plane                              | Media plane                                 | Reaches               |
| --------------------------------------- | ------------------------------------------- | --------------------- |
| `broadcast(payload)` (§10)              | `share(stream)`                             | all peers in session  |
| `send(to, payload)` (§9)                | `share(stream, { to })`                     | a specific peer/subset|
| `publish(topic)` + `subscribe(topic)` (§8) | `share(stream, { topic })` + `subscribe(topic)` | media-topic subscribers |

**API contract (`share` / `unshare`):**

- `share(stream, scope?)` → **Publication**. Begins delivering the stream's
  tracks to the resolved scope (default `session`). Idempotent per stream: a
  second `share` of the same stream updates its scope rather than duplicating.
- A **Publication** exposes: `setEnabled(bool)` (mute/unmute without
  renegotiation), `replaceTrack(track)` (swap the source in place, e.g.
  camera → screenshare, without a re-share), and `stop()` (tear down).
- `unshare(publication)` (equivalently `publication.stop()`) → stops delivery,
  removes the track(s), and renegotiates. Receivers observe `streamended`.
- `subscribe(topic, opts?)` / `unsubscribe(topic)` → declares/withdraws interest
  in a media topic. Reuses the same subscription authority as data topics (§17).

Because media is per-`RTCPeerConnection`, **subset targeting is the underlying
primitive**: `session` scope is "add to every peer," `audience` is "add only to
these peers," and `topic` is "add to the peers the subscription map lists"
(§18.3).

### 18.3 Topic-Scoped Media (reuses the §17 subscription map)

Topic-scoped media introduces **no new discovery subsystem**. It reuses the
existing `topic/peers` subscription map (§17) verbatim:

1. A receiver calls `subscribe(topic)` — the same server-side subscription
   authority as data topics (§17). Topic subscription remains server-authoritative.
2. A publisher registers publisher interest for the topic (§17.2) — the SDK does
   this automatically on `share(stream, { topic })` and withdraws it on
   `stop()`/`unshare`. Registration is what lets a publisher receive the map
   **without subscribing**, so it is never forced to receive peers' tracks on the
   topic it only broadcasts to.
3. The server pushes the subscriber list to the topic's recipients
   (subscribers ∪ publishers) via the existing `topic/peers` event (§17.1). A
   publisher that neither subscribes nor registers never receives the map and so
   reaches no one — registration is required for a non-subscribed publisher.
4. A publisher sharing on that topic adds its track to each listed subscriber's
   peer connection (opening one if needed) and renegotiates (§18.4). Tracks reach
   **subscribers only**; a registered-but-not-subscribed publisher receives the
   map but no tracks.

The map's **eventual-consistency and receiver-validation rules (§17) apply to
media unchanged**:

- A newly subscribed receiver may not see a publisher's track until that
  publisher receives the updated `topic/peers` event. A recently unsubscribed
  receiver may briefly still receive a track; the publisher removes it on the
  next map update.
- **Receivers MUST validate** inbound media topic tags (§18.4) against their own
  subscription set, exactly as §17 requires for RTC topic messages. Media for a
  topic the receiver is not subscribed to is dropped/detached silently.

Membership churn is handled by renegotiation: subscribe → publisher adds a track
and renegotiates; unsubscribe → publisher removes the track and renegotiates.

### 18.4 Track ↔ Topic Mapping — `media.map`

SDP m-lines carry no application-level topic name, so a publisher cannot rely on
SDP alone to tell a receiver *why* a track arrived. When a publisher adds a track
for a scope, it sends a small **`media.map`** control message over the
`starfish.control` DataChannel (§15.1) tagging each track with its topic (or
marking it untagged for `session`/`audience` scope). The receiver uses it to
label the inbound `ontrack` as a **RemoteStream** `{ peerId, topic? }`.

`media.map` is the **only media-specific protocol addition in the mesh phase**.
It is a peer-to-peer control frame using the standard envelope:

```json
{
  "header": {
    "id": "media_001",
    "resource": "media",
    "method": "map",
    "kind": "event",
    "session": "show-abc",
    "from": "client_a7f3"
  },
  "payload": {
    "tracks": [
      { "mid": "0", "streamId": "stage-cam-stream", "topic": "stage-cam" },
      { "mid": "1", "streamId": "cam-stream", "topic": null }
    ]
  }
}
```

- Each entry keys a track by its `mid` (SDP media-line id) and/or `streamId`
  (the `MediaStream.id`). Receivers SHOULD prefer `mid` when present.
- `topic: null` (or omitted) marks a track shared with `session` or `audience`
  scope — it has no topic tag; the receiver renders it as
  `{ peerId, topic: null }`.
- `media.map` is sent (or re-sent) whenever the publisher's track set changes,
  after the corresponding renegotiation (§18.3). It is advisory metadata: a
  receiver that has not yet received the map for a track MAY hold the track
  untagged until the map arrives.

### 18.5 Server Media Capability — `welcome.media`

The server advertises media support with an **optional** `media` capability
block in the `server.welcome` payload (§3.1). It is additive; a server that
omits it is assumed to support the mesh phase (signaling relay is unchanged) or,
by policy, no media at all.

```json
{
  "payload": {
    "status": "ok",
    "version": 1,
    "clientId": "client_a7f3",
    "media": {
      "modes": ["mesh"],
      "sfu": null
    }
  }
}
```

- `modes` — the media topologies the server offers, in preference order. `"mesh"`
  is the floor: it requires only the signaling relay that already exists (§13.1),
  so any server that relays RTC can advertise `["mesh"]`. A future server adds
  `"sfu"`, e.g. `["mesh", "sfu"]`.
- `sfu` — reserved SFU **endpoint descriptor**, `null` in the mesh phase. When an
  SFU is present it carries the routing information a client needs to open an
  upstream connection to it (endpoint identity/role and any transport hints). Its
  exact shape is intentionally left open for the SFU phase (see
  `0001-realtime-media.md` §14) and MUST be ignored by clients that only speak
  mesh.

The client selects a mode from what the server offers intersected with session
policy. **Mesh is always the fallback.** A client that understands only mesh
ignores unknown modes and the `sfu` descriptor.

### 18.6 SFU Forward-Compatibility Seams

These seams cost little to include now and are expensive to retrofit. **None
require an SFU to exist**; they exist so that enabling an SFU later requires
**no application-code change and no envelope change**.

1. **Capability negotiation** (§18.5). The server advertises `modes` and, when
   present, an `sfu` endpoint descriptor. Adding `"sfu"` is purely additive.

2. **Declarative scope, not imperative connections** (§18.1). Because `share`
   takes `{ session | to | topic }` — audience *intent* — the identical call
   means:
   - *mesh:* the SDK opens peer connections to the audience and enforces
     membership client-side.
   - *sfu:* the SDK opens **one** upstream connection to the SFU and passes the
     audience/topic as routing metadata; the SFU enforces the ACL and fans out.

   **Application code is byte-for-byte identical across topologies.**

3. **Endpoint-neutral signaling.** The `rtc` offer/answer/ICE flow (§14) already
   works against any endpoint that speaks it — a peer **or** an SFU node. The
   signaling target (`header.to`) is therefore treated as an **abstract
   endpoint**: a peer `clientId` *or* a media-node id/role. §25 (Security Rules)
   carries the carve-out that permits an SFU endpoint as a signaling target.

4. **Topic-first semantics are SFU-native.** An SFU *is* a pub/sub media router:
   publishers push one upstream, subscribers pull downstream. Because media
   addressing is already pub/sub-shaped (§18.2), only the SDK's "which endpoint
   do I open a connection to" resolution changes — not the protocol.

5. **Reserved quality/selection fields.** Two optional fields are **reserved
   now** and are **no-ops in mesh**, so introducing them later is not an API
   break:
   - `share(stream, { simulcast: [ … ] })` — reserved encodings/layers a
     publisher may offer. Ignored in mesh (a mesh publisher sends a single
     encoding per peer).
   - `subscribe(topic, { quality })` — reserved layer/quality preference for a
     subscriber. Ignored in mesh; meaningful to an SFU for layer selection and
     pause/resume.

   Implementations MUST accept and ignore these fields in the mesh phase so that
   app code written against them keeps working when an SFU is enabled.

Switching a session from mesh to SFU is therefore a **server capability plus an
SDK topology strategy** — with zero change to application code and no envelope
change.

### 18.7 Scaling Boundary (mesh vs SFU)

The media plane has a hard scaling boundary that applications must understand:

- **Mesh has no server-side media fan-out.** Sharing one stream to *K*
  subscribers means *K* encoded uploads from the publisher (simulcast mitigates
  but does not remove this). Unlike **data** topics — which the server fans out
  cheaply (§8) — **media topics in mesh do not** fan out server-side.
- Consequently, **subset / small-group media is the well-suited primary case**
  for the mesh phase. A media topic with many subscribers is a mesh foot-gun and
  is the signal to enable SFU mode.
- **An SFU is a real media server** (ingest/egress, simulcast layer selection,
  bandwidth management, TURN, horizontal scaling). "Keeping the door open" (§18.6)
  means the protocol and SDK do **not foreclose** an SFU — it does **not** mean
  an SFU is provided in this revision.

### 18.8 Media Security & Authorization

Media inherits session authorization and extends the RTC rules of §25:

- **Signaling scope.** A client may only signal media to peers — or, when
  advertised, an SFU endpoint — **within its own session** (§25, extended for the
  SFU endpoint).
- **Mesh enforcement is client-side.** In the mesh phase, `audience` membership
  and media-topic membership are enforced by the **publishing client** — it
  simply does not add the track to a peer connection for a non-audience,
  non-subscribed peer. This is only as strong as the publisher: a malicious
  publisher could add a track anywhere it has a peer connection.
- **SFU enforcement is server-side.** Under an SFU, the audience/topic ACL is
  enforced by the **server**, which is strictly stronger than mesh. Applications
  requiring authoritative media access control MUST use SFU mode when available.
- **Receiver validation.** As in §17, receivers MUST validate inbound media
  topic tags (§18.4) against their own subscription set and drop/detach
  unauthorized media silently.

---

## 19. Acknowledgements

Any frame may request acknowledgement via `header.delivery.requireAck: true`.

Acknowledgement is an **end-to-end application signal**: the receiver reports that
it got a specific frame. It is not a reliability mechanism — there is no gap
detection and no retransmission — and it does not extend `reliability: "reliable"`
across a reconnect. See the reliability boundary in [5.3](#53-reliability-boundary-reconnect).

Request:

```json
{
  "header": {
    "id": "msg_090",
    "resource": "message",
    "method": "send",
    "kind": "request",
    "session": "show-abc",
    "to": "client_b912",
    "delivery": {
      "requireAck": true
    }
  },
  "payload": {
    "cue": "go"
  }
}
```

Positive acknowledgement:

```json
{
  "header": {
    "id": "ack_090",
    "resource": "ack",
    "method": "ack",
    "kind": "response",
    "replyTo": "msg_090",
    "session": "show-abc",
    "from": "client_b912"
  },
  "payload": {
    "status": "ok",
    "received": true
  }
}
```

Negative acknowledgement:

```json
{
  "header": {
    "id": "ack_091",
    "resource": "ack",
    "method": "nack",
    "kind": "response",
    "replyTo": "msg_090"
  },
  "payload": {
    "status": "error",
    "error": {
      "code": "topic.not_subscribed",
      "resource": "topic",
      "message": "Receiver is not subscribed to topic.",
      "retry": false
    }
  }
}
```

---

## 20. Error Format

All responses include a `status` field in `payload`: `"ok"` for success,
`"error"` for failure.

### 20.1 Structured Error Object

```typescript
type StarfishError = {
  code: string
  resource: string
  message: string
  retry: boolean
}
```

Error response:

```json
{
  "header": {
    "id": "err_001",
    "resource": "session",
    "method": "join",
    "kind": "response",
    "replyTo": "msg_001"
  },
  "payload": {
    "status": "error",
    "error": {
      "code": "session.not_found",
      "resource": "session",
      "message": "Session does not exist.",
      "retry": false
    }
  }
}
```

The `error.resource` field identifies which resource produced the error. The
`error.retry` field hints whether the client should retry the request.

Error responses may include an additional `details` field in `payload` with
operation-specific context (e.g. `currentValue` for conflict errors).

### 20.2 Error Codes

| Code                           | Resource  | Retry | Description                               |
| ------------------------------ | --------- | ----- | ----------------------------------------- |
| `auth.required`                | `client`  | false | Authentication required.                  |
| `auth.failed`                  | `client`  | false | Authentication failed.                    |
| `project.forbidden`            | `client`  | false | Requested Project not granted (credential binds to a different Project). |
| `project.not_found`            | `client`  | false | Referenced Project not found where one is required. |
| `project.lockdown`             | `client`  | false | Ad-hoc `create: true` attempted in a locked-down Project. |
| `session.not_found`            | `session` | false | Session does not exist.                   |
| `session.ambiguous_instance`   | `session` | false | Name already joined with another instance on this connection. |
| `client.not_found`             | `message` | false | Target client not found.                  |
| `topic.invalid`                | `topic`   | false | Invalid topic name.                       |
| `topic.not_subscribed`         | `topic`   | false | Client not subscribed to topic.           |
| `transport.unavailable`        | `rtc`     | true  | Requested transport not available.        |
| `rtc.failed`                   | `rtc`     | true  | RTC connection failed.                    |
| `state.invalid_op`             | `state`   | false | Invalid state operation.                  |
| `state.conflict`               | `state`   | true  | Version mismatch (optimistic concurrency).|
| `state.invalid_subscription`   | `state`   | false | Subscribe request names neither keys nor prefixes, or an invalid key/prefix. |
| `pool.not_found`               | `pool`    | false | Pool does not exist.                      |
| `pool.not_member`              | `pool`    | false | Client is not in this pool.               |
| `pool.target_not_found`        | `pool`    | false | Claim target is not in the pool.          |
| `pool.mode_mismatch`           | `pool`    | false | Operation not allowed in this pool mode.  |
| `pool.role_required`           | `pool`    | false | Operation requires matchmaker role.       |
| `pool.invalid_group`           | `pool`    | false | Group does not match pool's group size.   |
| `pool.policy_not_found`        | `pool`    | false | Referenced matchmaking policy is not declared on the Project. |
| `pool.policy_required`         | `pool`    | false | No policy named and the Project declares no default policy. |
| `payload.too_large`            | (varies)  | false | Payload exceeds size limit.               |
| `protocol.invalid_frame`       | (varies)  | false | Malformed frame.                          |
| `protocol.unsupported_version` | `client`  | false | Unsupported protocol version.             |
| `internal_error`               | (varies)  | true  | Server internal error.                    |

The codes above are data-plane (WebSocket) errors. The control-plane
provisioning API ([26](#26-control-plane-project-provisioning-api)) is HTTP and
uses standard status codes instead: `401` (missing/invalid management key),
`404` (unknown Project), and `409` (duplicate Project id on create).

---

## 21. Heartbeats

Starfish uses application-level heartbeats (not WebSocket ping frames) for
visibility across both transports and to enable latency measurement.

WebSocket heartbeat:

```json
{
  "header": {
    "id": "ping_001",
    "resource": "heartbeat",
    "method": "ping",
    "kind": "request",
    "ts": 1783440000000
  }
}
```

Response:

```json
{
  "header": {
    "id": "pong_001",
    "resource": "heartbeat",
    "method": "pong",
    "kind": "response",
    "replyTo": "ping_001",
    "ts": 1783440000010
  },
  "payload": {
    "status": "ok"
  }
}
```

The heartbeat interval is provided by the server in the welcome response.
If a client misses heartbeats for 2x the interval, the server SHOULD consider
the client disconnected.

RTC peers MAY send heartbeats over the control channel using the same format.

---

## 22. Clock Sync

Server time sync is part of the WebSocket control plane. A synced clock is the
foundation for synchronized scheduled delivery (§22.3): `clock.now()` must be
tight enough that a cue timed to a server instant fires simultaneously across
clients.

Request:

```json
{
  "header": {
    "id": "clock_001",
    "resource": "clock",
    "method": "sync",
    "kind": "request",
    "ts": 1783440000000
  }
}
```

Response:

```json
{
  "header": {
    "id": "clock_002",
    "resource": "clock",
    "method": "sync",
    "kind": "response",
    "replyTo": "clock_001"
  },
  "payload": {
    "status": "ok",
    "serverTime": 1783440000010
  }
}
```

The server MAY additionally include `serverRecvTime` and `serverSendTime` in the
payload — the server clock when it received the request and when it sent the
response — enabling a full four-timestamp (NTP-style) calculation that removes
server-side processing delay. When only `serverTime` is present, clients treat it
as the server clock at the response midpoint.

### 22.1 Filtered Offset Estimation

A single round trip is noisy: queuing and scheduling jitter inflate RTT
asymmetrically and bias the offset. Implementations SHOULD estimate offset from
multiple filtered samples rather than a single reading or a plain median:

1. Take N samples (SHOULD be ≥ 5), each recording the client send time
   `t_send`, the server time(s), and the client receive time `t_recv`.
2. Per sample compute `rtt = t_recv - t_send` and
   `offset = serverTime - (t_send + rtt / 2)` (or the four-timestamp form when
   `serverRecvTime`/`serverSendTime` are present).
3. **Reject outliers with the minimum-RTT filter** (as NTP does): keep the
   sample(s) with the smallest RTT and use their offset. The lowest-RTT sample
   traversed the least queuing delay, so its offset is the least biased — this is
   strictly better than the median, which is still pulled by asymmetric jitter.

### 22.2 Drift and Uncertainty

Client and server clocks drift relative to each other (typically tens to
hundreds of ppm). Implementations SHOULD:

- **Re-sync periodically** (e.g. every ~30 s) and estimate the offset **drift
  rate** (ppm) across sync rounds, extrapolating between syncs so `clock.now()`
  stays accurate without a fresh round trip.
- Expose an **uncertainty** bound — approximately `minRtt / 2` — so applications
  can decide whether the clock is tight enough to schedule against. A cue whose
  lead time is smaller than the uncertainty should not be trusted to fire
  simultaneously.

### 22.3 Scheduled Delivery (timed cues)

`header.execAt` (§4.6) carries a server-time (ms) at which the receiver should
surface a message. It applies to `topic/publish` (§8.3), `message/send` (§9.1),
and `session/broadcast` (§10). This is the OSC bundle-timetag idea made
first-class: because every receiver holds against the *same* synced instant,
the cue fires simultaneously despite differing network latency.

- The server **forwards the frame immediately** and preserves `execAt` on
  delivery — it does **not** buffer until `execAt`. Server-side dispatch cannot
  achieve simultaneity, because per-client network jitter would re-introduce the
  skew `execAt` exists to remove.
- Each receiver holds the payload locally and surfaces it when
  `clock.now() >= execAt`. A receiver without a synced clock, or one that does
  not understand `execAt`, surfaces on arrival (graceful degradation).
- An `execAt` already in the past on arrival fires immediately (best-effort, as
  OSC does with past timetags).
- Senders SHOULD choose a lead time greater than expected propagation plus jitter
  (and greater than the clock uncertainty, §22.2) so the frame arrives before
  `execAt`.
- Receivers SHOULD cap the schedule horizon (reject or clamp an `execAt` too far
  in the future) to bound how long a payload is buffered. A malformed `execAt`
  (non-numeric) is a `protocol.invalid_frame` (§20.2).

**SDK mapping:**

```typescript
await starfish.clock.sync()   // filtered, multi-sample; re-syncs periodically
starfish.clock.now()           // estimated server time (drift-corrected)
starfish.clock.offset          // current offset in ms
starfish.clock.error           // estimated uncertainty in ms
starfish.at(time, callback)    // run callback at a server time

// Scheduled cues — fire simultaneously across synced clients:
starfish.publish("lights", { cue: "blackout" }, { execAt: t })
starfish.broadcast({ cue: "start" }, { execAt: t })
starfish.send("client_b912", { gesture: "freeze" }, { execAt: t })
```

---

## 23. Event Stream

All lifecycle and protocol events use normal Starfish frames. The SDK provides
filtered event streams.

**SDK mapping:**

```typescript
starfish.events$({ resource: "session", method: "connected" })
starfish.events$({ topic: "lights" })
starfish.events$({ from: "client_a7f3" })
```

### 23.1 Event Types

| Resource    | Method          | Trigger                              |
| ----------- | --------------- | ------------------------------------ |
| `session`   | `connected`     | Client joined session.               |
| `session`   | `disconnected`  | Client left or timed out.            |
| `session`   | `join`          | This client joined a session (response). |
| `session`   | `broadcast`     | Broadcast received from a session peer. |
| `topic`     | `subscribe`     | Subscription confirmed (response).   |
| `topic`     | `message`       | Topic message received.              |
| `topic`     | `peers`         | Subscription map updated.            |
| `message`   | `message`       | Direct message received.             |
| `presence`  | `updated`       | Client presence changed.             |
| `state`     | `changed`       | Shared state value changed.          |
| `pool`      | `enter`         | This client entered a pool (response). |
| `pool`      | `member-joined` | Member entered the pool.             |
| `pool`      | `member-left`   | Member left the pool.                |
| `pool`      | `matched`       | This client was matched.             |
| `pool`      | `proposal`      | Received a match proposal.           |
| `pool`      | `claim`         | Claim recorded, awaiting mutual (response). |
| `pool`      | `claim-rejected`| Proposal was rejected by target.     |
| `pool`      | `assign`        | Matchmaker: assignment confirmed (response). |
| `rtc`       | `connected`     | RTC peer connection established.     |
| `rtc`       | `disconnected`  | RTC peer connection lost.            |
| `media`     | `map`           | Track↔topic mapping received (§18.4).|
| `media`     | `stream`        | Inbound media stream started.        |
| `media`     | `streamended`   | Inbound media stream ended.          |
| `ack`       | `ack`           | Positive acknowledgement.            |
| `ack`       | `nack`          | Negative acknowledgement.            |

A `topic/message` delivered on subscribe from the retained-value cache carries
`header.retained: true` (§8.4); it is otherwise an ordinary topic message. SDKs
SHOULD surface this marker so applications can tell current state from a live
change.

---

## 24. SDK API Reference

Recommended JavaScript/TypeScript API surface:

```typescript
const starfish = new StarfishClient({
  server: "wss://example.com/starfish",
  project: "studio-42",   // isolation scope; defaults to "default"
  rtc: {
    enabled: true,
    mode: "auto",
    topology: "mesh",
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" }
    ]
  }
})

// Session
await starfish.join("show-abc", { name: "projector-left", role: "visuals" })
// Distinct instantiation of the same room name (e.g. per event):
await starfish.join("show-abc", { instance: "2026-07-27-evening" })
await starfish.leave()

// Pools (auto mode -- the common case)
await starfish.pool.enter("distant-touch", { groupSize: 2 })
await starfish.pool.leave("distant-touch")

// Pools (declared Project -- join by policy; server owns mode/groupSize/filter)
await starfish.pool.enter({ policy: "duos", attributes: { language: "en" } })
await starfish.pool.enter({ attributes: { language: "en" } })  // Project's default policy

// Sugar (non-normative): join a Project and land in a session with no
// client-side matchmaking. Connects, enters the named-or-default policy,
// and auto-joins the matched session. Method naming is per-SDK.
await starfish.joinProject("studio-42", { policy: "duos", attributes: { language: "en" } })

// Pools (auto mode with filter)
await starfish.pool.enter("distant-touch", {
  groupSize: 2,
  attributes: { language: "en" },
  filter: { language: "@self" }
})

// Pools (claim-based modes)
await starfish.pool.enter("lobby", { mode: "claim", groupSize: 2 })
starfish.pool.claim("lobby", "client_b912")
starfish.pool.accept("lobby", "client_a7f3")   // propose mode
starfish.pool.reject("lobby", "client_a7f3")   // propose mode
starfish.pool.members$    // Observable of pool members (claim-based modes only)

// Pools (delegated mode)
await starfish.pool.enter("lobby", { mode: "delegated", role: "matchmaker" })
starfish.pool.assign("lobby", [["client_a7f3", "client_b912"]])

// Session — join snapshot (§6.5)
const s = await starfish.join("show-abc", { snapshot: { state: "values" } })
s.clients                    // peers, each with current .presence (§6.5)
s.snapshot.state             // [{ key, version, value }] session-scoped values

// Topics
starfish.subscribe("lights", msg => { /* msg.retained === true on catch-up */ })
starfish.unsubscribe("lights")
starfish.publish("lights", { cue: "blackout" })
starfish.publish("lights", { cue: "blackout" }, { retain: true })  // last-value cache (§8.4)
starfish.publish("lights", { cue: "blackout" }, { execAt: t })  // scheduled cue (§22.3)
starfish.topic$("lights")  // Observable stream

// Direct messaging
starfish.send("client_b912", { gesture: "freeze" })
starfish.send("client_b912", { gesture: "freeze" }, { execAt: t })  // scheduled
starfish.messages$                    // all incoming direct messages
starfish.messagesFrom$("client_b912") // messages from a specific peer

// Broadcast
starfish.broadcast({ cue: "start" }, { includeSelf: false })
starfish.broadcast({ cue: "start" }, { execAt: t })  // scheduled cue (§22.3)

// Shared state
await starfish.state.set({ key: "score", value: 12, op: "replace", scope: "session" })
const score = await starfish.state.get({ key: "score", scope: "session" })

// Media (mesh now, SFU-ready -- see §18)
const pub = await starfish.media.share(cameraStream)                 // session (default)
const pub = await starfish.media.share(camStream, { to: ["client_b912"] })  // subset
const pub = await starfish.media.share(stageCam, { topic: "stage-cam" })    // topic
pub.setEnabled(false)                 // mute without renegotiation
await pub.replaceTrack(screenTrack)   // swap source in place, no re-share
starfish.media.unshare(pub)           // or pub.stop()
await starfish.media.subscribe("stage-cam")                          // receive a media topic
starfish.media.unsubscribe("stage-cam")
starfish.media.on("stream", ({ peerId, topic, stream }) => { /* mount */ })
starfish.media.on("streamended", ({ peerId, topic }) => { /* unmount */ })
starfish.media.remote$                // Observable of RemoteStream { peerId, topic }
starfish.getPeerConnection("client_b912")   // escape hatch: the raw RTCPeerConnection
// Reserved, no-op in mesh, meaningful under an SFU (§18.6):
//   starfish.media.share(stream, { simulcast: [...] })
//   starfish.media.subscribe("stage-cam", { quality: "high" })

// Presence
starfish.presence.set({ role: "dancer", color: "red", x: 0.4, y: 0.8 })
starfish.presence$   // Observable of all presence

// Observables
starfish.clients$            // current client list
starfish.peers$              // other clients in session
starfish.messages$           // incoming direct messages
starfish.events$(filter)     // filtered event stream

// Clock
await starfish.clock.sync()
starfish.clock.now()
starfish.clock.error          // estimated clock uncertainty in ms (§22.2)
starfish.at(serverTime, callback)
```

---

## 25. Security Rules

Servers MUST enforce the following:

1. A client may only send messages within sessions it has joined.
2. A client may only use its assigned `clientId`.
3. A client may not set `from` on outbound WebSocket messages. The server
   overwrites `from` with the authenticated `clientId`.
4. RTC receivers MUST validate `from`, `session`, and `topic` fields against
   known state. Drop invalid messages silently.
5. State operations are server-authoritative. Clients cannot bypass the server
   for state mutations.
6. WebRTC signaling is only allowed between clients in the same session.
   **Media-plane carve-out:** a signaling target MAY also be an SFU/media-node
   endpoint advertised in `welcome.media` (§18.5) for the client's session. The
   endpoint is treated as an abstract in-session signaling peer (§18.6);
   signaling to endpoints outside the session remains prohibited. Under an SFU,
   audience and media-topic membership are enforced server-side (§18.8). In the
   mesh phase, media membership is enforced client-side by the publisher and is
   only as strong as that client (§18.8).
7. Servers MAY require authentication via the handshake `auth` envelope
   ([3.4 Authentication](#34-authentication)), rejecting unauthenticated clients
   with `auth.required` / `auth.failed`. Credentials MUST be validated in
   constant time, sent over TLS, and never logged.
8. Pool claims and assignments are server-authoritative. The server validates
   that targets are current pool members before executing any match.
9. In delegated pool mode, only clients with `role: "matchmaker"` may send
   `pool/assign`. The server MUST reject `pool/assign` from non-matchmaker
   clients. The server MUST reject `pool/claim` from any client in an auto
   or delegated pool.
10. Every session, pool, topic, and state-store lookup MUST be resolved within
    the connection's effective Project ([3.5](#35-projects)). A client MUST
    NOT be able to observe, join, or address a session or pool in another
    Project. The Project is fixed at the handshake and MUST NOT be derived
    from any per-message field.
11. The control-plane provisioning API ([26](#26-control-plane-project-provisioning-api))
    MUST be guarded by a management key presented as `Authorization: Bearer
    <mgmt-key>`. Requests with a missing or invalid management key MUST be
    rejected with HTTP `401`. The management key is distinct from client
    credentials and MUST never be exposed to data-plane clients.
12. In a **lockdown** Project ([3.5.2](#352-operating-modes)), the server MUST
    reject ad-hoc `create: true` on `session/join` and `pool/enter` with
    `project.lockdown`, permitting only entry by declared policy.

---

## 26. Control Plane (Project Provisioning API)

Everything else in this specification describes the **data plane**: the realtime
WebSocket endpoint (`wss://<server>/starfish`, with optional WebRTC) that clients
connect to. This section describes the **control plane**: a separate,
**out-of-band HTTP(S) REST API** through which developers *provision Projects
ahead of time* — declaring the durable configuration (matchmaking policies,
credential bindings, lockdown) that the data plane then enforces.

The two planes are distinct services:

| Plane         | Transport            | Audience   | Lifetime                          |
| ------------- | -------------------- | ---------- | --------------------------------- |
| Data plane    | WebSocket (`wss://…/starfish`) + optional WebRTC | Clients | Ephemeral (sessions/pools die when empty) |
| Control plane | HTTP(S) REST (`/admin`) | Developers / operators | Durable (Project records persist) |

A server that supports declared Projects exposes the control plane; a pure
zero-config deployment may run without it, in which case every referenced
Project is implicit ([3.5.2](#352-operating-modes)).

### 26.1 Endpoints

All paths are under the base path `/admin` and use JSON request/response bodies.

| Method   | Path                  | Purpose                                                                 |
| -------- | --------------------- | ---------------------------------------------------------------------- |
| `POST`   | `/admin/projects`     | Create a Project (body = Project config, [26.3](#263-project-config-schema)). `409` if the `id` already exists. |
| `GET`    | `/admin/projects`     | List Projects.                                                          |
| `GET`    | `/admin/projects/:id` | Read one Project. `404` if not found.                                  |
| `PATCH`  | `/admin/projects/:id` | Update config (policies, keys, lockdown, displayName). `404` if not found. |
| `DELETE` | `/admin/projects/:id` | Delete a Project. Live sessions/pools under it are unaffected until they drain. |

A Project's `id` is immutable after creation. `"default"` is reserved and MUST
NOT be created ([3.5.2](#352-operating-modes)); a `POST` that names it is
rejected.

### 26.2 Authentication

The control plane is guarded by a **management (admin) key**, presented as an
HTTP header:

```
Authorization: Bearer <mgmt-key>
```

A request with a missing or invalid management key is rejected with HTTP `401`.
As with the data-plane `auth` envelope ([3.4](#34-authentication)), this
specification defines only the envelope and the requirement: it does **not**
prescribe how the management key is issued, rotated, or validated — the server
owns all validation logic. The management key is distinct from any client
credential and MUST never be handed to data-plane clients.

### 26.3 Project config schema

The body of `POST /admin/projects` (and the shape returned by `GET`) is a Project
config object:

```json
{
  "id": "studio-42",
  "displayName": "Studio 42",
  "lockdown": false,
  "keys": [
    { "type": "shared-secret", "secret": "s3cr3t-…" }
  ],
  "policies": [
    {
      "name": "duos",
      "mode": "auto",
      "groupSize": 2,
      "default": true,
      "filter": { "language": "@self" }
    }
  ]
}
```

| Field         | Description                                                                                                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`          | The Project key clients declare at handshake as `project` (folds the former namespace). Opaque, ≤128 chars. **Immutable** after creation. `"default"` is reserved and cannot be created.                                                                            |
| `displayName` | Human-readable label. Optional.                                                                                                                                                                                                                                    |
| `lockdown`    | Default `false`. When `true`, clients in this Project MAY only use declared policies — ad-hoc `create: true` on sessions ([6.2](#62-join-session)) or pools ([7.3](#73-enter-pool)) is rejected with `project.lockdown`. When `false`, ad-hoc creation is still permitted (additive). |
| `keys`        | Optional credential bindings ([3.4](#341-the-auth-envelope) envelope shape) that resolve to this Project ([3.4.6](#346-relationship-to-projects)). A credential that maps to a Project via `keys` is authoritative and overrides the client's declared `project`; a mismatch is rejected with `project.forbidden`. This spec defines the binding point, not the validation algorithm. |
| `policies`    | Zero or more named matchmaking policies ([26.4](#264-matchmakingpolicy-schema)).                                                                                                                                                                                   |

**Create request:**

```
POST /admin/projects
Authorization: Bearer <mgmt-key>
Content-Type: application/json
```

```json
{
  "id": "studio-42",
  "displayName": "Studio 42",
  "lockdown": false,
  "policies": [
    { "name": "duos", "mode": "auto", "groupSize": 2, "default": true }
  ]
}
```

**Create response** (`201 Created`) echoes the stored config:

```json
{
  "id": "studio-42",
  "displayName": "Studio 42",
  "lockdown": false,
  "keys": [],
  "policies": [
    { "name": "duos", "mode": "auto", "groupSize": 2, "default": true }
  ]
}
```

A `POST` whose `id` already exists returns `409`.

**Read response** (`GET /admin/projects/studio-42` → `200 OK`) returns the same
shape; an unknown id returns `404`.

### 26.4 MatchmakingPolicy schema

A **matchmaking policy** is a **pre-declared pool**: it captures exactly the
config a client used to pass on `pool/enter` ([7.3](#73-enter-pool)), declared
server-side ahead of time. The runtime pool machinery ([7.3](#73-enter-pool)–[7.11](#711-pool-lifecycle))
is reused unchanged — a policy simply owns that config so clients reference it by
name.

```json
{
  "name": "duos",
  "mode": "auto",
  "groupSize": 2,
  "default": true,
  "filter": { "language": "@self" }
}
```

| Field       | Description                                                                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`      | Policy name, unique within the Project. This is what a client references to join ([7.3](#73-enter-pool)).                                                |
| `mode`      | Reuses the pool modes ([7.2](#72-modes)): `auto` \| `claim` \| `mutual` \| `propose` \| `delegated`.                                                    |
| `groupSize` | Reuses [7.10](#710-group-size). Number of clients per match.                                                                                            |
| `default`   | At most one policy per Project may set `default: true`. Used when a client enters without naming a policy ([7.3](#73-enter-pool)).                       |
| `filter`    | Optional server-side attribute filter template for `auto` mode ([7.4](#74-filters-auto-mode) semantics).                                                |

When a client enters by policy name, it references the policy **only** and
cannot override `mode`, `groupSize`, or `filter` — that server-ownership is the
whole point of declaring a policy ([7.3](#73-enter-pool), [7.12](#712-joining-a-project)).

### 26.5 Persistence

Project records are **durable** and outlive any session: a server backing
declared Projects **MUST persist** Project config, so that a Project provisioned
today is still declared after a restart. The store is **implementation-defined**
— in-memory is acceptable for local development; a durable, pluggable store is
expected for production. This is the one place in Starfish where the server holds
long-lived state; sessions and pools minted under a Project remain **ephemeral**
(they die when empty, exactly as before). Deleting a Project ([26.1](#261-endpoints))
removes its config but does not tear down live sessions/pools, which drain
naturally.

---

## 27. Payload Limits

Recommended defaults:

| Limit                | Value      |
| -------------------- | ---------- |
| WebSocket message    | 64 KB      |
| RTC control channel  | 64 KB      |
| RTC stream channel   | 16 KB      |
| Presence payload     | 8 KB       |
| State value          | 256 KB     |
| Topic name length    | 128 chars  |
| Pool name length     | 128 chars  |
| Project id length    | 128 chars  |
| Session instance length | 128 chars |
| Pool attributes      | 8 KB       |
| Client metadata      | 16 KB      |

Large binary assets SHOULD NOT be sent through Starfish frames. Use URLs,
hashes, or external asset references instead.

---

## 28. Binary Payloads

v0.1 is JSON-first. Binary support is deferred to a future version.

Applications needing binary transport in v0.1 should use a reference pattern:

```json
{
  "header": {
    "id": "bin_001",
    "resource": "topic",
    "method": "publish",
    "kind": "request",
    "topic": "video-frame"
  },
  "payload": {
    "encoding": "binary-ref",
    "mime": "image/jpeg",
    "url": "https://cdn.example.com/frames/001.jpg"
  }
}
```

The binary transport mechanism is implementation-specific and outside the scope
of this specification.

---

## 29. Versioning

The protocol version is the `v` field in the header. Current version: `1`.

**Two independent numbering schemes.** Do not conflate the *document version*
with the *wire version*. This document is `starfish-v0.1.md` — a `major.minor`
label for the specification text itself, revised as prose is clarified and
additive features land (see *Minor revisions* below). The **wire version** is
the integer `v` field on the header (and the `versions`/`version` fields
negotiated at handshake); its current value is `1`. The two advance
independently: the spec document may move from v0.1 to v0.2, v0.3, … while the
wire version stays `1`, and the wire version only increments on a breaking
protocol change.

Version negotiation occurs during the handshake. The client sends `versions`
(an array of supported versions, highest first) in the hello payload. The
server selects the highest mutually supported version and returns it as
`version` in the welcome payload.

After the handshake, the negotiated version is implicit for the connection
lifetime. Frames MAY omit the `v` field.

If no common version exists, the server responds with a
`protocol.unsupported_version` error and closes the connection.

**Minor revisions.** Additive changes that introduce no breaking behavior — new
optional header/payload fields, new resources, or new event methods — ship as
**minor spec revisions without a `v` bump**. The **media plane** (§18) is such a
revision: it adds the optional `welcome.media` capability (§18.5), the
peer-to-peer `media.map` control message (§18.4), and `media/*` events (§23.1),
but does **not** change the frame envelope (§4) and does **not** increment `v`.
Clients that do not understand the media plane ignore its optional fields and
messages.

**Projects and session instances** (§3.5, §6.1) are likewise an additive minor
revision. They add the optional `hello.project` / `welcome.project` fields
and the optional `session/join` `instance` field. Both default such that a
client omitting them lands in the `"default"` Project with the `"default"`
instance — exactly the single-global-keyspace behavior of prior revisions — so
the change is fully backwards compatible and does **not** increment `v`.

**The Project model** (§3.5, §26) folds the former **namespace** concept into
**Project**: a Project is the same isolation scope, now able to also carry
durable, developer-declared configuration. It introduces the protocol's first
**control plane** — an out-of-band HTTP REST API (§26) for provisioning Projects
ahead of time — alongside the existing realtime WebSocket data plane. Its
**matchmaking policies** (§26.4) are simply **pre-declared pools**: the same pool
config (§7.3) a client used to supply at runtime, declared server-side so clients
join by name instead. The change stays additive and does **not** increment `v`:
a Project that is never provisioned runs in *implicit* mode (§3.5.2) with exactly
the permissive, zero-config behavior of the former namespace, and the renamed
`hello.project` field defaults to `"default"` as `hello.namespace` did.

**Retained topics and the join snapshot** (§8.4, §6.5) are likewise an additive
minor revision for late-join / reconnect state recovery. They add the optional
`header.retain` publish flag and the server-set `header.retained` delivery marker
(§4.6, §8.4), the optional `session/join` `snapshot` request field and its
`snapshot`/`clients[].presence` response fields (§6.2, §6.5), and the optional
`welcome.topics` capability block (§3.1). All default such that a client that
omits them sees exactly the prior behavior — no retained cache, no state snapshot,
the same `clients` list — so the change is fully backwards compatible and does
**not** increment `v`. Bounded per-topic **message history** (§8.5) is reserved
as an optional, not-yet-specified capability seam (`welcome.topics.history`).

**v0.2 — `data` → `state` rename (breaking, no `v` bump).** The durable store's
resource was renamed from `data` to `state` so it reads as the sibling of
`presence` on the ephemeral-vs-durable axis, and its write verb was aligned to
`set` to match `presence/set`. This is a **breaking** wire change with no
transitional aliasing — a hard cut, appropriate because no implementation is
released yet. The renames:

| Old | New |
| --- | --- |
| resource `data` | resource `state` |
| `data/save` | `state/set` |
| `data/get` | `state/get` |
| `data/subscribe` / `data/unsubscribe` | `state/subscribe` / `state/unsubscribe` |
| `data/changed` (event) | `state/changed` (event) |
| error codes `data.invalid_op` / `data.conflict` / `data.invalid_subscription` | `state.invalid_op` / `state.conflict` / `state.invalid_subscription` |
| payload value field `data` | `value` |
| conflict detail `currentData` | `currentValue` |
| join `snapshot.data` selector and `{ key, version, data }` entries | `snapshot.state` and `{ key, version, value }` |

The semantic separation between `presence` (ephemeral, live, per-client,
full-replace) and `state` (durable, keyed, versioned, partial-update) is
**unchanged** — this is a naming/namespace change only, not a merge. Because
nothing negotiates on a `data`-vs-`state` capability, the wire version `v`
stays `1`; a client and server simply must agree on the same vocabulary.

---

## 30. Design Principles

1. **One envelope, two transports.** Every message uses the same frame format
   regardless of whether it travels over WebSocket or WebRTC.

2. **WebSocket provides correctness.** Session state, subscriptions, pool
   matching, state operations, and signaling are always routed through the
   reliable control plane.

3. **WebRTC provides speed.** Low-latency, high-frequency data can bypass the
   server when peer connections are available.

4. **Creative coders should not need to think about transport.** The SDK
   abstracts transport selection. Users who want control over latency,
   reliability, or topology can opt in via delivery options.

5. **Server provides mechanics, clients provide intelligence.** The server
   enforces rules (atomicity, authorization, delivery) but does not make
   application-level decisions. Matching logic, pairing preferences, and
   session behavior are determined by client code.

6. **Explicit direction.** The `kind` field makes every frame's direction
   unambiguous. Requests expect responses. Events are fire-and-forget
   notifications.

7. **Structured errors.** Every error response includes a machine-readable
   code, the resource that produced it, a human-readable message, and a
   retry hint.
