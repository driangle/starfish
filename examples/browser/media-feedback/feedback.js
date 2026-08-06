// Networked GLSL video-feedback loop — Starfish wiring.
// -----------------------------------------------------
// Open this page in two browser tabs. Each tab is one client. Each:
//   1. shares its GLSL canvas (canvas.captureStream) to the session — one
//      publication, seeded with a procedural pattern until a source is set;
//   2. connects an RTC link to every peer that appears (media rides it);
//   3. on receiving the peer's stream, feeds it into its shader as the source.
//
// That closes the loop: A's output → B's shader → B's output → A's shader → …
// the same frames circulate, re-altered every hop. Click "Use my camera" in one
// tab to seed the loop with a live webcam instead of the procedural pattern.
//
// Everything here is the public SDK: client.media.share() and client.media.on
// ("stream") running at the same time over one bidirectional peer connection.

import { createGLFeedback } from "./gl-feedback.js";

const { StarfishClient } = window.Starfish;
const SERVER_URL = "ws://localhost:8080/starfish";
const SESSION = "media-feedback";

const canvas = document.getElementById("out");
const inbound = document.getElementById("inbound");
const statusEl = document.getElementById("status");
const cameraBtn = document.getElementById("camera");

// Give the two peers opposite hue shifts so you can tell whose pass you're seeing.
const hue = Math.random() < 0.5 ? 0.12 : -0.12;
const feedback = createGLFeedback(canvas, { hue });

const client = new StarfishClient({
  server: SERVER_URL,
  project: "starfish-examples",
  ws: (url) => new WebSocket(url),
  client: { name: "peer-" + Math.floor(Math.random() * 1000) },
  // In the browser the factory is just the built-in RTCPeerConnection.
  rtc: { factory: (cfg) => new RTCPeerConnection(cfg) },
});

const setStatus = (msg) => {
  statusEl.textContent = msg;
  console.log("[feedback]", msg);
};

// Log RTC peer state transitions so the loop's progress is observable.
client.rtcPeers$?.subscribe((peers) =>
  peers.forEach((p) => console.log("[feedback] rtc", p.peerId ?? p.id, p.state)),
);

// Receive the peer's stream and make it the shader's source — this is the loop.
client.media.on("stream", ({ peerId, stream }) => {
  setStatus(`receiving from ${peerId} — loop closed`);
  inbound.srcObject = stream;
  inbound.play().catch(() => {});
  feedback.setSource(inbound);
});
client.media.on("streamended", ({ peerId }) => setStatus(`stream from ${peerId} ended`));

// Connect an RTC link to each new peer so media has a path. Session-scope share
// (below) picks up peers as they connect, so we only manage the links here.
//
// Only ONE side initiates, to avoid glare: both tabs calling connectRTC at once
// collides the offer/answer. The peer with the smaller clientId dials; the other
// accepts the incoming offer passively and the link still carries media both ways.
const linked = new Set();
client.peers$.subscribe((peers) => {
  for (const p of peers) {
    if (p.id === client.clientId || linked.has(p.id)) continue;
    linked.add(p.id);
    if (client.clientId < p.id) {
      setStatus(`connecting RTC to ${p.id}…`);
      client.connectRTC(p.id).catch((e) => console.error("connectRTC failed", e));
    } else {
      setStatus(`waiting for RTC offer from ${p.id}…`);
    }
  }
});

// Optional: seed this tab's loop with a live webcam.
cameraBtn.onclick = async () => {
  try {
    const cam = await navigator.mediaDevices.getUserMedia({ video: true });
    const v = document.createElement("video");
    v.srcObject = cam;
    v.muted = true;
    await v.play();
    feedback.setSource(v);
    setStatus("seeding loop with webcam");
  } catch (e) {
    setStatus("camera denied: " + e.message);
  }
};

async function main() {
  setStatus("connecting…");
  await client.connect();
  await client.join(SESSION);
  // Share our canvas output to the whole session, once. Renegotiation to each
  // peer happens in the background as their RTC link comes up.
  client.media.share(feedback.outputStream);
  setStatus(`joined "${SESSION}" as ${client.clientId} — open a second tab`);
}

main().catch((e) => setStatus("error: " + e.message));
