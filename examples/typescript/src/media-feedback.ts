// Networked Video-Feedback Loop Example
// -------------------------------------
// Demonstrates: two clients feeding video back and forth in a closed loop. A
// seeds a "camera"; B filters what it receives and streams the result back; A
// filters that and streams it back; and so on — the same pixels circulate A → B
// → A → B, re-filtered every hop. This is video feedback (a camera pointed at
// its own monitor), distributed over the Starfish media mesh.
//
// Run: npm run media-feedback
// Requires: Starfish server running at ws://localhost:8080/starfish
//
// The loop needs each client to RECEIVE the peer's stream and PUBLISH its own at
// the same time — media.streamAdded$ for inbound, media.share() for outbound,
// both over one bidirectional peer connection. Each client owns a single
// FeedbackNode: one output track shared once, whose source flips from a seed
// pattern to the filtered inbound frames the moment the peer's stream arrives.
//
// Browser vs. Node. In a browser the filter is a GLSL/WebGL canvas pass and the
// stream comes from canvas.captureStream(); here we operate on raw I420 frames
// (see frame-filter.ts) via @roamhq/wrtc so two in-process clients can run the
// loop headlessly. Since there is nothing to watch, each client logs the average
// luma of the frames it forwards — you can see it march as the loop turns.

import { StarfishClient } from "@starfish/client";
import type { RemoteStream } from "@starfish/client";
import WebSocket from "ws";
import { nodeRtcFactory } from "./node-webrtc.js";
import { createFeedbackNode } from "./video-feedback.js";

const SERVER_URL = "ws://localhost:8080/starfish";
const SESSION = "media-feedback";

function createClient(name: string) {
  return new StarfishClient({
    server: SERVER_URL,
    project: "starfish-examples",
    webSocketFactory: (url) => new WebSocket(url) as any,
    client: { name },
    rtc: { peerConnectionFactory: nodeRtcFactory },
  });
}

function waitForRtc(client: StarfishClient) {
  return new Promise<void>((resolve) => {
    const unsub = client.rtcPeers$!.subscribe((peers) => {
      if (peers.some((p) => p.state === "connected")) {
        unsub();
        resolve();
      }
    });
  });
}

// Log every Nth forwarded frame so the console shows the loop advancing without
// drowning in per-frame output.
function everyNth(label: string, n: number) {
  let count = 0;
  return (luma: number) => {
    if (count++ % n === 0) console.log(`  ${label} forwarded frame — avg luma ${luma}`);
  };
}

async function main() {
  const a = createClient("clientA");
  const b = createClient("clientB");

  await a.connect();
  await b.connect();
  await a.join(SESSION);
  await b.join(SESSION);
  console.log(`Both clients joined "${SESSION}".`);

  const nodeA = createFeedbackNode();
  const nodeB = createFeedbackNode();

  // Close the loop: when a client sees the peer's stream, pipe it through its own
  // filter and back out the same publication. A shifts luma one way, B the other,
  // so the two contributions are distinguishable as the frames circulate.
  a.getMedia()!.streamAdded$.subscribe(({ peerId, stream }: RemoteStream) => {
    console.log(`  clientA received stream from ${peerId} — closing loop back to it`);
    const track = (stream as any).getVideoTracks()[0];
    nodeA.driveFrom(track, { shift: 3, onPass: everyNth("clientA", 10) });
  });
  b.getMedia()!.streamAdded$.subscribe(({ peerId, stream }: RemoteStream) => {
    console.log(`  clientB received stream from ${peerId} — closing loop back to it`);
    const track = (stream as any).getVideoTracks()[0];
    nodeB.driveFrom(track, { shift: -3, onPass: everyNth("clientB", 10) });
  });

  // Establish the WebRTC mesh link; media rides these peer connections.
  await a.connectRTC(b.clientId!);
  await Promise.all([waitForRtc(a), waitForRtc(b)]);

  // Both seed a pattern so each has a track to publish and can trigger the
  // other's streamAdded$. Once both streams land, each node swaps its source to
  // the filtered inbound frames and the loop is self-sustaining.
  nodeA.seed(0);
  nodeB.seed(120);

  // Audience scope (to: [peerId]) keeps routing unambiguous: each client has
  // exactly one inbound stream and one outbound publication.
  const pubA = a.getMedia()!.share(nodeA.stream, { to: [b.clientId!] });
  const pubB = b.getMedia()!.share(nodeB.stream, { to: [a.clientId!] });
  console.log(`clientA sharing ${pubA.id} → B; clientB sharing ${pubB.id} → A.`);

  // Let the loop turn for a few seconds.
  await sleep(4000);

  console.log("Tearing down the loop.");
  pubA.stop();
  pubB.stop();
  nodeA.stop();
  nodeB.stop();
  b.disconnectRTC(a.clientId!);
  await sleep(200);

  await a.disconnect();
  await b.disconnect();
  console.log("Done.");
  process.exit(0); // @roamhq/wrtc's native finalizers can crash on GC at exit
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
