// Pool Matchmaking Example
// ------------------------
// Demonstrates: joining a declared Project by matchmaking policy
//
// Run: npm run pool-matchmaking
// Requires: Starfish server running at ws://localhost:8080/starfish, started
//           with a management key and the "starfish-matchmaking" Project
//           provisioned with an `auto` policy named "duos" (groupSize 2).
//           See scripts/provision-example-project.sh (referenced in the README).
//
// Unlike the feature examples (which use the implicit "starfish-examples"
// Project), matchmaking uses a *declared* Project provisioned out-of-band. The
// Project owns a named matchmaking policy ("duos") that clients join by name —
// there is no client-side pool creation, group size, or staging session.
//
// Both clients call joinProject("starfish-matchmaking", { policy: "duos" })
// concurrently: the second entrant triggers the match, the server mints one
// session, and both land in it. Afterwards they exchange a pub/sub ping/pong.

import { StarfishClient } from "@starfish/client";
import WebSocket from "ws";

const SERVER_URL = "ws://localhost:8080/starfish";

function createClient(name: string) {
  return new StarfishClient({
    server: SERVER_URL,
    project: "starfish-matchmaking",
    webSocketFactory: (url) => new WebSocket(url) as any,
    client: { name },
  });
}

async function main() {
  const clientA = createClient("clientA");
  const clientB = createClient("clientB");

  // Both clients join the "duos" policy of the declared Project concurrently.
  // The server pairs them and mints a single session both land in.
  console.log('Both clients joining the "duos" policy of "starfish-matchmaking"...');
  const [resultA, resultB] = await Promise.all([
    clientA.joinProject("starfish-matchmaking", { policy: "duos" }),
    clientB.joinProject("starfish-matchmaking", { policy: "duos" }),
  ]);
  console.log(`clientA landed in session: ${resultA.session}`);
  console.log(`clientB landed in session: ${resultB.session}`);

  // Set up clientB to receive a message
  await clientB.topics.subscribe("greetings");
  const received = new Promise<void>((resolve) => {
    clientB.topics.topic$("greetings").subscribe((frame) => {
      console.log(`clientB received: ${JSON.stringify(frame.payload)}`);
      resolve();
    });
  });

  await sleep(200);

  // clientA sends a ping
  console.log('clientA publishing ping on "greetings" topic...');
  clientA.topics.publish("greetings", { message: "ping" });

  await received;

  // Clean up
  await clientA.disconnect();
  await clientB.disconnect();
  console.log("Done.");
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
