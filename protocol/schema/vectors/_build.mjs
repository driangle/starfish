// Generator for the language-neutral conformance-vector corpus.
//
// Each vector below is hand-authored from protocol/spec/starfish-v0.1.md and
// written to vectors/<resource>/<name>.json as:
//   { description, spec, decoded, encoded }
// `decoded` is the canonical in-memory struct; `encoded` is the exact wire form.
// For the JSON-only v0.1 wire the two coincide by construction, so `encoded` is
// generated as a deep copy of `decoded`. The per-SDK round-trip test (task
// 01kz0ge2y) asserts encode(decoded) ≡ encoded and decode(encoded) ≡ decoded by
// parsed deep-equality (key order / whitespace are not significant on the wire).
//
// Regenerate with:  node vectors/_build.mjs   (idempotent; commit the output)

import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

/** @type {Array<{dir:string,name:string,description:string,spec:string,frame:object}>} */
const vectors = [
  // ---- client handshake -------------------------------------------------
  {
    dir: "client",
    name: "hello-request",
    spec: "§3.1, §3.2",
    description:
      "Client hello. Carries v:1 and versions:[1] (guards 76505). The wire form MUST NOT contain a local-only `transport` field (guards 76501) — deep-equal fails if an SDK leaks one.",
    frame: {
      header: { v: 1, id: "msg_001", resource: "client", method: "hello", kind: "request", ts: 1783440000000 },
      payload: {
        versions: [1],
        client: { name: "dancer-1", role: "performer", meta: {} },
        capabilities: { rtc: false },
        auth: { type: "none" },
      },
    },
  },
  {
    dir: "client",
    name: "welcome-response",
    spec: "§3.1",
    description:
      "Server welcome. Pins the negotiated version:1 and the core handshake fields a client must decode (guards 76505).",
    frame: {
      header: { v: 1, id: "msg_002", resource: "client", method: "welcome", kind: "response", replyTo: "msg_001", ts: 1783440000010 },
      payload: {
        status: "ok",
        version: 1,
        clientId: "client_a7f3",
        project: "studio-42",
        resumeToken: "rt_8f2a1b3c4d5e",
        resumeTimeout: 30000,
        serverTime: 1783440000010,
        heartbeatInterval: 15000,
        sessionRequired: true,
        auth: { required: false },
      },
    },
  },

  // ---- sessions ---------------------------------------------------------
  {
    dir: "session",
    name: "join-request",
    spec: "§6.2",
    description: "Join an existing/new session with create:true explicitly set.",
    frame: {
      header: { id: "msg_010", resource: "session", method: "join", kind: "request", session: "show-abc" },
      payload: { create: true, name: "dancer-1", role: "performer", meta: {}, snapshot: { state: "manifest" } },
    },
  },
  {
    dir: "session",
    name: "join-request-create-unset",
    spec: "§6.2",
    description:
      "Join with `create` unset. The canonical wire form OMITS `create` entirely (server defaults to join-only, not create). Guards 76525: an SDK that defaults create:true on the wire fails deep-equal.",
    frame: {
      header: { id: "msg_010", resource: "session", method: "join", kind: "request", session: "show-abc" },
      payload: { name: "dancer-1", role: "performer", meta: {} },
    },
  },
  {
    dir: "session",
    name: "join-response",
    spec: "§6.2, §6.5",
    description: "Join response with the client roster and the join snapshot manifest.",
    frame: {
      header: { id: "msg_011", resource: "session", method: "join", kind: "response", session: "show-abc", replyTo: "msg_010" },
      payload: {
        status: "ok",
        clientId: "client_a7f3",
        clients: [
          { id: "client_b912", name: "camera", role: "sensor" },
          { id: "client_a7f3", name: "dancer-1", role: "performer" },
        ],
        snapshot: { state: [{ key: "score", version: 3 }, { key: "scene", version: 1 }] },
      },
    },
  },
  {
    dir: "session",
    name: "leave-request",
    spec: "§6.3",
    description: "Leave a session. No payload.",
    frame: {
      header: { id: "msg_012", resource: "session", method: "leave", kind: "request", session: "show-abc" },
    },
  },
  {
    dir: "session",
    name: "connected-event",
    spec: "§6.4",
    description: "A peer joined the session; delivered to existing members.",
    frame: {
      header: { id: "evt_001", resource: "session", method: "connected", kind: "event", session: "show-abc" },
      payload: { client: { id: "client_b912", name: "camera", role: "sensor" } },
    },
  },
  {
    dir: "session",
    name: "disconnected-event",
    spec: "§6.4",
    description: "A peer left or disconnected from the session.",
    frame: {
      header: { id: "evt_002", resource: "session", method: "disconnected", kind: "event", session: "show-abc" },
      payload: { clientId: "client_b912", reason: "left" },
    },
  },
  {
    dir: "session",
    name: "broadcast-request",
    spec: "§10",
    description: "Broadcast to all session members.",
    frame: {
      header: { id: "msg_040", resource: "session", method: "broadcast", kind: "request", session: "show-abc" },
      payload: { cue: "start" },
    },
  },
  {
    dir: "session",
    name: "broadcast-event",
    spec: "§10",
    description: "Delivered broadcast; keeps resource/method and gains `from`. Payload passes through unchanged.",
    frame: {
      header: { id: "msg_040", resource: "session", method: "broadcast", kind: "event", session: "show-abc", from: "client_a7f3" },
      payload: { cue: "start" },
    },
  },

  // ---- topic pub/sub ----------------------------------------------------
  {
    dir: "topic",
    name: "subscribe-request",
    spec: "§8.1",
    description: "Subscribe to a topic within a session.",
    frame: {
      header: { id: "msg_020", resource: "topic", method: "subscribe", kind: "request", session: "show-abc", topic: "lights" },
    },
  },
  {
    dir: "topic",
    name: "subscribe-response",
    spec: "§8.1",
    description: "Subscribe acknowledgement.",
    frame: {
      header: { id: "msg_021", resource: "topic", method: "subscribe", kind: "response", session: "show-abc", topic: "lights", replyTo: "msg_020" },
      payload: { status: "ok" },
    },
  },
  {
    dir: "topic",
    name: "unsubscribe-request",
    spec: "§8.2",
    description: "Unsubscribe from a topic.",
    frame: {
      header: { id: "msg_024", resource: "topic", method: "unsubscribe", kind: "request", session: "show-abc", topic: "lights" },
    },
  },
  {
    dir: "topic",
    name: "publish-request",
    spec: "§8.3",
    description: "Publish to a topic.",
    frame: {
      header: { id: "msg_022", resource: "topic", method: "publish", kind: "request", session: "show-abc", topic: "lights" },
      payload: { cue: "blackout" },
    },
  },
  {
    dir: "topic",
    name: "publish-retain-request",
    spec: "§8.3, §8.4, §5",
    description: "Publish with retain:true and a delivery hint; exercises header.retain plus header.delivery.",
    frame: {
      header: {
        id: "msg_025",
        resource: "topic",
        method: "publish",
        kind: "request",
        session: "show-abc",
        topic: "lights",
        retain: true,
        delivery: { reliability: "latest" },
      },
      payload: { cue: "blackout" },
    },
  },
  {
    dir: "topic",
    name: "message-event",
    spec: "§8.3",
    description: "Delivered topic message (live publish); gains `from`.",
    frame: {
      header: { id: "msg_023", resource: "topic", method: "message", kind: "event", session: "show-abc", from: "client_a7f3", topic: "lights" },
      payload: { cue: "blackout" },
    },
  },
  {
    dir: "topic",
    name: "message-retained-event",
    spec: "§8.4",
    description: "Delivered retained value on subscribe; marked retained:true so a receiver can distinguish current-state from a live publish.",
    frame: {
      header: { id: "msg_023", resource: "topic", method: "message", kind: "event", session: "show-abc", from: "client_a7f3", topic: "lights", retained: true },
      payload: { cue: "blackout" },
    },
  },

  // ---- direct messaging -------------------------------------------------
  {
    dir: "message",
    name: "send-request",
    spec: "§9.1",
    description: "Direct message to a single client (`to` as a string).",
    frame: {
      header: { id: "msg_030", resource: "message", method: "send", kind: "request", session: "show-abc", to: "client_b912" },
      payload: { text: "places in 5" },
    },
  },
  {
    dir: "message",
    name: "send-multi-request",
    spec: "§9.1, §4.6",
    description:
      "Direct message addressed to multiple clients — exercises the `to: string[]` union branch (§4.6) and each SDK's custom target (de)serialization (Go Target, Swift FrameTarget, JVM FrameTargetSerializer).",
    frame: {
      header: { id: "msg_031", resource: "message", method: "send", kind: "request", session: "show-abc", to: ["client_b912", "client_c3a1"] },
      payload: { text: "places in 5" },
    },
  },
  {
    dir: "message",
    name: "message-event",
    spec: "§9.1",
    description: "Delivered direct message; gains `from`.",
    frame: {
      header: { id: "msg_030", resource: "message", method: "message", kind: "event", session: "show-abc", from: "client_a7f3", to: "client_b912" },
      payload: { text: "places in 5" },
    },
  },

  // ---- acknowledgements -------------------------------------------------
  {
    dir: "ack",
    name: "ack-response",
    spec: "§19",
    description: "Positive acknowledgement of a requireAck frame.",
    frame: {
      header: { id: "ack_090", resource: "ack", method: "ack", kind: "response", replyTo: "msg_090", session: "show-abc", from: "client_b912" },
      payload: { status: "ok", received: true },
    },
  },
  {
    dir: "ack",
    name: "nack-response",
    spec: "§19",
    description: "Negative acknowledgement carrying a structured error.",
    frame: {
      header: { id: "ack_091", resource: "ack", method: "nack", kind: "response", replyTo: "msg_090" },
      payload: {
        status: "error",
        error: { code: "topic.not_subscribed", resource: "topic", message: "Receiver is not subscribed to topic.", retry: false },
      },
    },
  },

  // ---- presence ---------------------------------------------------------
  {
    dir: "presence",
    name: "set-request",
    spec: "§11.1",
    description: "Full-replace presence set.",
    frame: {
      header: { id: "msg_050", resource: "presence", method: "set", kind: "request", session: "show-abc" },
      payload: { role: "dancer", color: "red", x: 0.4, y: 0.8 },
    },
  },
  {
    dir: "presence",
    name: "updated-event",
    spec: "§11.2",
    description: "Presence update broadcast to session; gains `from`.",
    frame: {
      header: { id: "evt_050", resource: "presence", method: "updated", kind: "event", session: "show-abc", from: "client_a7f3" },
      payload: { role: "dancer", color: "red", x: 0.4, y: 0.8 },
    },
  },

  // ---- shared state -----------------------------------------------------
  {
    dir: "state",
    name: "set-request",
    spec: "§12.1",
    description: "Last-write-wins set (no expectedVersion).",
    frame: {
      header: { id: "msg_060", resource: "state", method: "set", kind: "request", session: "show-abc" },
      payload: { key: "score", scope: "session", op: "replace", value: 12 },
    },
  },
  {
    dir: "state",
    name: "set-request-optimistic",
    spec: "§12.2",
    description: "Optimistic-concurrency set with expectedVersion.",
    frame: {
      header: { id: "msg_061", resource: "state", method: "set", kind: "request", session: "show-abc" },
      payload: { key: "score", scope: "session", op: "replace", value: 12, expectedVersion: 2 },
    },
  },
  {
    dir: "state",
    name: "set-response",
    spec: "§12.1",
    description: "Set acknowledgement echoing the committed key/version.",
    frame: {
      header: { id: "msg_061", resource: "state", method: "set", kind: "response", session: "show-abc", replyTo: "msg_060" },
      payload: { status: "ok", key: "score", scope: "session", value: 12, version: 3 },
    },
  },
  {
    dir: "state",
    name: "get-request",
    spec: "§12.3",
    description: "Read a single scoped key.",
    frame: {
      header: { id: "msg_062", resource: "state", method: "get", kind: "request", session: "show-abc" },
      payload: { key: "score", scope: "session" },
    },
  },
  {
    dir: "state",
    name: "get-response",
    spec: "§12.3",
    description: "Read response with value and version.",
    frame: {
      header: { id: "msg_063", resource: "state", method: "get", kind: "response", session: "show-abc", replyTo: "msg_062" },
      payload: { status: "ok", key: "score", scope: "session", value: 12, version: 3 },
    },
  },
  {
    dir: "state",
    name: "changed-event",
    spec: "§12.5",
    description:
      "State-change event. MUST carry `op` and `updatedBy` (guards 76523: SDKs that drop these on decode fail).",
    frame: {
      header: { id: "evt_060", resource: "state", method: "changed", kind: "event", session: "show-abc" },
      payload: { key: "score", scope: "session", op: "replace", value: 12, version: 3, updatedBy: "client_a7f3" },
    },
  },
  {
    dir: "state",
    name: "conflict-error-response",
    spec: "§12.2, §20.1",
    description:
      "Optimistic-concurrency failure. `details` sits at PAYLOAD level (sibling of `error`), carrying key/expectedVersion/actualVersion/currentValue (guards 76524: wrong code or misplaced details fail).",
    frame: {
      header: { id: "err_060", resource: "state", method: "set", kind: "response", session: "show-abc", replyTo: "msg_060" },
      payload: {
        status: "error",
        error: { code: "state.conflict", resource: "state", message: "Version mismatch.", retry: true },
        details: { key: "score", expectedVersion: 2, actualVersion: 5, currentValue: 47 },
      },
    },
  },

  // ---- heartbeat & clock ------------------------------------------------
  {
    dir: "heartbeat",
    name: "ping-request",
    spec: "§21",
    description: "Application-level heartbeat ping. No payload.",
    frame: {
      header: { id: "ping_001", resource: "heartbeat", method: "ping", kind: "request", ts: 1783440000000 },
    },
  },
  {
    dir: "heartbeat",
    name: "pong-response",
    spec: "§21",
    description: "Heartbeat pong.",
    frame: {
      header: { id: "pong_001", resource: "heartbeat", method: "pong", kind: "response", replyTo: "ping_001", ts: 1783440000010 },
      payload: { status: "ok" },
    },
  },
  {
    dir: "clock",
    name: "sync-request",
    spec: "§22",
    description: "Clock-sync request stamped with the client send time.",
    frame: {
      header: { id: "clock_001", resource: "clock", method: "sync", kind: "request", ts: 1783440000000 },
    },
  },
  {
    dir: "clock",
    name: "sync-response",
    spec: "§22",
    description: "Clock-sync response carrying the server time.",
    frame: {
      header: { id: "clock_002", resource: "clock", method: "sync", kind: "response", replyTo: "clock_001" },
      payload: { status: "ok", serverTime: 1783440000010 },
    },
  },

  // ---- webrtc signaling -------------------------------------------------
  {
    dir: "rtc",
    name: "connect-request",
    spec: "§14.1",
    description: "Request a peer connection, naming the data channels.",
    frame: {
      header: { id: "rtc_001", resource: "rtc", method: "connect", kind: "request", session: "show-abc", to: "client_b912" },
      payload: { channels: ["control", "stream", "state"] },
    },
  },
  {
    dir: "rtc",
    name: "offer-event",
    spec: "§14.2",
    description: "SDP offer relayed to the target peer.",
    frame: {
      header: { id: "rtc_002", resource: "rtc", method: "offer", kind: "event", session: "show-abc", from: "client_a7f3", to: "client_b912" },
      payload: { sdp: "v=0..." },
    },
  },
  {
    dir: "rtc",
    name: "answer-event",
    spec: "§14.3",
    description: "SDP answer relayed back to the offerer.",
    frame: {
      header: { id: "rtc_003", resource: "rtc", method: "answer", kind: "event", session: "show-abc", from: "client_b912", to: "client_a7f3" },
      payload: { sdp: "v=0..." },
    },
  },
  {
    dir: "rtc",
    name: "ice-event",
    spec: "§14.4",
    description: "ICE candidate relayed to the peer.",
    frame: {
      header: { id: "rtc_004", resource: "rtc", method: "ice", kind: "event", session: "show-abc", from: "client_a7f3", to: "client_b912" },
      payload: { candidate: { candidate: "candidate:...", sdpMid: "0", sdpMLineIndex: 0 } },
    },
  },

  // ---- representative error ---------------------------------------------
  {
    dir: "error",
    name: "session-not-found-response",
    spec: "§20.1, §20.2",
    description: "Representative non-retryable error response.",
    frame: {
      header: { id: "err_001", resource: "session", method: "join", kind: "response", replyTo: "msg_001" },
      payload: {
        status: "error",
        error: { code: "session.not_found", resource: "session", message: "Session does not exist.", retry: false },
      },
    },
  },
];

// ---- emit -----------------------------------------------------------------

const outRoot = join(here);
const dirs = [...new Set(vectors.map((v) => v.dir))];
for (const d of dirs) {
  const p = join(outRoot, d);
  if (existsSync(p)) rmSync(p, { recursive: true, force: true });
  mkdirSync(p, { recursive: true });
}

let count = 0;
for (const v of vectors) {
  const decoded = v.frame;
  const encoded = structuredClone(v.frame);
  const doc = { description: v.description, spec: v.spec, decoded, encoded };
  writeFileSync(join(outRoot, v.dir, `${v.name}.json`), JSON.stringify(doc, null, 2) + "\n");
  count += 1;
}

console.log(`Wrote ${count} vectors across ${dirs.length} resources: ${dirs.join(", ")}`);
