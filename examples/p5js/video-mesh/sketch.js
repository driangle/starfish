// Video Mesh — every peer shares their webcam and sees everyone else's.
// Usage: open this sketch in two or more browser tabs (allow camera access).
//
// `media: true` turns on the WebRTC media plane. The adapter auto-connects an
// RTC link to each peer, so sharing once (below) reaches everyone. Inbound
// streams arrive as draw-ready `RemoteVideo` objects you can `image()` directly.

let sf;
let cam;
let camStream = null;
let shared = false;

const TILE_W = 260;
const TILE_H = 195; // 4:3
const GAP = 16;
const COLS = 3;

function setup() {
  createCanvas(840, 640);
  textFont("monospace");
  textSize(12);

  // Grab the webcam once — we preview it locally and share the same stream.
  cam = createCapture(VIDEO, () => {
    camStream = cam.elt.srcObject;
    shareWhenReady();
  });
  cam.hide();

  sf = starfishP5({
    url: "ws://localhost:8080/starfish",
    project: "starfish-examples",
    session: "video-mesh",
    name: "Peer-" + floor(random(1000)),
    media: true,
  });

  sf.start().then(shareWhenReady);
}

// Share only once both the camera stream and the connection are ready.
function shareWhenReady() {
  if (shared || !camStream || !sf.connected) return;
  shared = true;
  sf.media.share(camStream);
}

function draw() {
  background(18);

  // Your own camera in the first tile.
  drawTile(cam, slot(0), "you", "#39d353");

  // One tile per remote peer — iterate the live remote streams.
  const peers = sf.media.remoteVideos();
  peers.forEach((rv, i) => {
    drawTile(rv.element, slot(i + 1), rv.peerId.slice(0, 6), "#58a6ff");
  });

  hud(peers.length);
}

function slot(index) {
  const col = index % COLS;
  const row = floor(index / COLS);
  return {
    x: 20 + col * (TILE_W + GAP),
    y: 20 + row * (TILE_H + GAP + 20),
  };
}

function drawTile(source, { x, y }, label, accent) {
  push();
  noFill();
  stroke(accent);
  strokeWeight(2);
  rect(x - 2, y - 2, TILE_W + 4, TILE_H + 4);
  if (source) {
    image(source, x, y, TILE_W, TILE_H);
  }
  noStroke();
  fill(accent);
  text(label, x, y + TILE_H + 14);
  pop();
}

function hud(peerCount) {
  noStroke();
  fill(sf.connected ? "#39d353" : "#f85149");
  circle(width - 24, 24, 10);
  fill(230);
  textAlign(RIGHT);
  text(peerCount + " remote peer" + (peerCount === 1 ? "" : "s"), width - 36, 28);
  textAlign(LEFT);
}
