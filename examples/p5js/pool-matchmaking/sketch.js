// Policy Matchmaking
// ------------------
// Demonstrates: join-by-policy auto-matching, presence tracking
//
// The sketch connects to a declared Project and joins its "duos" matchmaking
// policy by name. The server matches this app with another user into a shared
// session and auto-joins it — there is no client-side matchmaking and no
// separate "matched" callback. Once a peer appears, both users see each other's
// cursor in real-time via presence.
//
// This needs the example Project provisioned out-of-band. Start a server with a
// management key, then run repo `scripts/provision-example-project.sh` to create
// the "starfish-matchmaking" Project with its default "duos" policy (groupSize 2).
//
// Open this page in two browser tabs to see it in action.

let sf;
let state = "waiting"; // "waiting" | "connected"

function setup() {
  createCanvas(800, 600);
  textAlign(CENTER, CENTER);
  textSize(14);

  // No session: passing a `project` (with a `policy`) makes the server match
  // this app into a session by the named policy and auto-join it.
  sf = starfishP5({
    url: "ws://localhost:8080/starfish",
    project: "starfish-matchmaking",
    policy: "duos",
    name: "Peer-" + floor(random(1000)),
    meta: { color: color(random(255), random(255), random(255)).toString() },
  });

  // start() resolves once the server has matched us into a session and joined it.
  sf.start();
}

function draw() {
  background(30);

  // Broadcast cursor position — flows to the peer once one appears.
  sf.setPresence({ x: mouseX, y: mouseY });

  // Transition to connected once a peer is present in the matched session.
  if (state === "waiting" && sf.peers.length > 0) {
    state = "connected";
  }

  if (state === "waiting") {
    drawWaiting();
  } else {
    drawConnected();
  }

  drawHUD();
}

function drawWaiting() {
  // Pulsing "Waiting for a match..." text
  let alpha = map(sin(frameCount * 0.05), -1, 1, 80, 255);
  fill(255, alpha);
  textSize(24);
  text("Waiting for a match...", width / 2, height / 2);
  textSize(14);
}

function drawConnected() {
  // Draw your own cursor
  fill(255);
  noStroke();
  ellipse(mouseX, mouseY, 14, 14);
  text("You", mouseX, mouseY - 18);

  // Draw each peer's cursor
  sf.eachPeer((peer) => {
    if (!peer.presence) return;
    const c = peer.presence.color ?? "#ff0";
    fill(c);
    noStroke();
    ellipse(peer.presence.x, peer.presence.y, 14, 14);
    text(peer.name ?? peer.id.slice(0, 6), peer.presence.x, peer.presence.y - 18);
  });
}

function drawHUD() {
  // Connection status indicator
  fill(sf.connected ? "#0f0" : "#f00");
  noStroke();
  ellipse(20, 20, 10, 10);

  fill(200);
  textAlign(LEFT, CENTER);
  if (state === "waiting") {
    text("Waiting for match...", 32, 20);
  } else {
    text(sf.peers.length + " peer" + (sf.peers.length !== 1 ? "s" : "") + " connected", 32, 20);
  }
  textAlign(CENTER, CENTER);
}
