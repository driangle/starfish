// Duet Scenario
// -------------
// An app for moving with a stranger: two people are paired automatically and
// exchange motion in real time.
//
// Run: npm run scenario:duet
// Requires: Starfish server running at ws://localhost:8080/starfish
//
// This runs both dancers in one process. They join the "duos" matchmaking
// policy of the declared "starfish-matchmaking" Project; the server pairs them
// into a private session, then they stream motion to each other with unreliable
// delivery.
//
// Note on transport: in a browser deployment the motion channel would be
// WebRTC (preferTransport: "rtc"), opened with client.connectRTC(). WebRTC
// needs a peer-connection factory that isn't available in plain Node, so this
// demo relies on the automatic WebSocket fallback (fallback: true). The
// delivery semantics are identical; only the underlying transport differs.
//
// SDK features: joinProject() by policy, messaging.send() with unreliable
//               delivery, messaging.messagesFrom$()

import { StarfishClient } from "@starfish/client";
import WebSocket from "ws";

const SERVER_URL = "ws://localhost:8080/starfish";
const FRAMES = 5;

function createClient(name: string) {
  return new StarfishClient({
    server: SERVER_URL,
    project: "starfish-matchmaking",
    webSocketFactory: (url) => new WebSocket(url) as any,
    client: { name },
  });
}

async function main() {
  const a = createClient("dancer-a");
  const b = createClient("dancer-b");

  // Both dancers join the "duos" policy concurrently. The server pairs them
  // into a single private session both land in.
  console.log('Both dancers joining the "duos" policy...');
  const [resultA, resultB] = await Promise.all([
    a.joinProject("starfish-matchmaking", { policy: "duos" }),
    b.joinProject("starfish-matchmaking", { policy: "duos" }),
  ]);

  // Identify each dancer's partner from the session roster.
  const partnerId = (client: StarfishClient, clients: { id: string }[]) =>
    clients.find((c) => c.id !== client.clientId)!.id;
  const aPartner = partnerId(a, resultA.clients);
  const bPartner = partnerId(b, resultB.clients);
  console.log(`[dancer-a] matched with ${aPartner}`);
  console.log(`[dancer-b] matched with ${bPartner}`);

  // Each dancer renders the other's incoming motion.
  a.messaging.messagesFrom$(aPartner).subscribe((frame) => {
    console.log(`[dancer-a] sees partner tilt ${JSON.stringify(frame.payload?.tilt)}`);
  });
  b.messaging.messagesFrom$(bPartner).subscribe((frame) => {
    console.log(`[dancer-b] sees partner tilt ${JSON.stringify(frame.payload?.tilt)}`);
  });

  await sleep(200);

  // Stream a few frames of motion each. Motion is best-effort: a dropped frame
  // is invisible, a late one would break the feeling of moving together.
  const delivery = {
    reliability: "unreliable" as const,
    ordering: "unordered" as const,
    preferTransport: "rtc" as const,
    fallback: true,
  };

  for (let i = 0; i < FRAMES; i++) {
    a.messaging.send(aPartner, { tilt: { x: Math.round(Math.sin(i) * 100) / 100 } }, { delivery });
    b.messaging.send(bPartner, { tilt: { x: Math.round(Math.cos(i) * 100) / 100 } }, { delivery });
    await sleep(200);
  }

  await sleep(200);
  await a.disconnect();
  await b.disconnect();
  console.log("Done.");
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
