// Realtime Media Sharing Example
// ------------------------------
// Demonstrates: client.getMedia().share (session + topic scope), the Publication
// handle (setEnabled / replaceTrack / stop), receiving remote streams via
// media.streamAdded$ / media.streamEnded$ and media.remote$, and clean teardown.
//
// Run: npm run media-sharing
// Requires: Starfish server running at ws://localhost:8080/starfish
//
// Media needs a WebRTC runtime with MediaStream support, which plain Node
// lacks. We supply an rtc.peerConnectionFactory backed by @roamhq/wrtc and a generated video
// track (see synthetic-video.ts). In a browser you would instead source the
// stream from navigator.mediaDevices.getUserMedia() or canvas.captureStream().

import { StarfishClient } from "@starfish/client";
import type { RemoteStream } from "@starfish/client";
import WebSocket from "ws";
import { nodeRtcFactory } from "./node-webrtc.js";
import { createSyntheticVideo } from "./synthetic-video.js";

const SERVER_URL = "ws://localhost:8080/starfish";
const SESSION = "media-demo";
const TOPIC = "stage-cam";

function createClient(name: string) {
  return new StarfishClient({
    server: SERVER_URL,
    project: "starfish-examples",
    webSocketFactory: (url) => new WebSocket(url) as any,
    client: { name },
    // A browser passes the built-in RTCPeerConnection; here it comes from wrtc.
    rtc: { peerConnectionFactory: nodeRtcFactory },
  });
}

// Resolve once the client reports an RTC peer in the "connected" state.
function waitForRtc(client: StarfishClient, label: string) {
  return new Promise<void>((resolve) => {
    const unsub = client.rtcPeers$!.subscribe((peers) => {
      if (peers.some((p) => p.state === "connected")) {
        console.log(`${label}: RTC connected`);
        unsub();
        resolve();
      }
    });
  });
}

async function main() {
  const a = createClient("clientA");
  const b = createClient("clientB");

  await a.connect();
  await b.connect();
  await a.join(SESSION);
  await b.join(SESSION);
  console.log(`Both clients joined "${SESSION}".`);

  // Receiver: log each remote stream and its origin peer + topic tag.
  b.getMedia()!.streamAdded$.subscribe(({ peerId, topic }: RemoteStream) =>
    console.log(`  clientB STREAM from ${peerId} topic=${topic ?? "(session)"}`),
  );
  const ended: RemoteStream[] = [];
  b.getMedia()!.streamEnded$.subscribe((rs: RemoteStream) => {
    ended.push(rs);
    console.log(`  clientB ENDED  from ${rs.peerId} topic=${rs.topic ?? "(session)"}`);
  });
  b.getMedia()!.remote$.subscribe((streams) =>
    console.log(`  clientB now receiving ${streams.length} stream(s)`),
  );

  // Only the receiver subscribes. The publisher (clientA) does not: sharing on a
  // topic registers publisher interest (§17.2), so the server delivers the
  // topic/peers subscriber map to clientA without it joining its own topic.
  await b.getMedia()!.subscribe(TOPIC);

  // Establish the WebRTC mesh link A -> B (media rides these peer connections).
  await a.connectRTC(b.clientId!);
  await Promise.all([waitForRtc(a, "clientA"), waitForRtc(b, "clientB")]);
  await sleep(300); // let the topic/peers map reach clientA

  // --- Scope 1: session (reaches every connected peer) ---
  const cam = createSyntheticVideo(0);
  const camPub = a.getMedia()!.share(cam.stream);
  console.log(`clientA shared camera to the session (pub ${camPub.id}).`);

  // --- Scope 2: topic (reaches only subscribers of TOPIC) ---
  const stage = createSyntheticVideo(90);
  const stagePub = a.getMedia()!.share(stage.stream, { topic: TOPIC });
  console.log(`clientA shared stage cam on topic "${TOPIC}" (pub ${stagePub.id}).`);
  await sleep(700); // allow renegotiation + ontrack on clientB

  // --- Publication controls ---
  camPub.setEnabled(false);
  console.log("clientA muted the camera (setEnabled(false)).");
  camPub.setEnabled(true);

  const swap = createSyntheticVideo(180);
  await camPub.replaceTrack(swap.track);
  console.log("clientA swapped the camera track (replaceTrack) — no re-share.");
  await sleep(300);

  camPub.stop();
  console.log("clientA stopped the camera publication (stop).");
  await sleep(300);

  // --- Teardown: clientA stops sharing and clientB leaves the RTC link.
  // Dropping the peer connection ends every inbound stream from A, so clientB
  // sees a streamended for each. ---
  stagePub.stop();
  cam.stop();
  stage.stop();
  swap.stop();
  b.disconnectRTC(a.clientId!);
  for (let i = 0; i < 40 && ended.length < 2; i++) await sleep(50); // await streamended
  console.log(`clientB saw ${ended.length} streamended event(s) after teardown.`);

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
