// Video Textures
// ---------------
// Demonstrates: the realtime media plane (WebRTC mesh, RFC 0001).
//
// Every peer shares their webcam. Each remote peer's stream arrives as a
// THREE.VideoTexture that we drop onto a spinning cube — a live 3D video wall,
// with no server-side media. Cubes appear and dispose as peers come and go.
//
// Open this page in two or more browser tabs and allow camera access in each.

import * as THREE from "three";

// ---------------------------------------------------------------------------
// Three.js setup
// ---------------------------------------------------------------------------

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1117);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0xffffff, 1));

// ---------------------------------------------------------------------------
// Video wall — one spinning cube per stream (self + remote peers)
// ---------------------------------------------------------------------------

// screens maps a key ("self" or peerId) -> the cube mesh showing that stream.
const screens = new Map();
const RADIUS = 5;

function addScreen(key, texture) {
  if (screens.has(key)) return;
  const geo = new THREE.BoxGeometry(2, 2, 2);
  const mat = new THREE.MeshBasicMaterial({ map: texture });
  const mesh = new THREE.Mesh(geo, mat);
  scene.add(mesh);
  screens.set(key, mesh);
  layout();
}

function removeScreen(key) {
  const mesh = screens.get(key);
  if (!mesh) return;
  scene.remove(mesh);
  mesh.geometry.dispose();
  mesh.material.dispose(); // the VideoTexture itself is disposed by the adapter
  screens.delete(key);
  layout();
}

// Arrange the cubes evenly around a circle so new peers slot in cleanly.
function layout() {
  const keys = [...screens.keys()];
  keys.forEach((key, i) => {
    const angle = (i / keys.length) * Math.PI * 2;
    screens.get(key).position.set(Math.cos(angle) * RADIUS, 0, Math.sin(angle) * RADIUS);
  });
}

// ---------------------------------------------------------------------------
// Starfish adapter — `media: { three: THREE }` turns on the WebRTC media plane
// ---------------------------------------------------------------------------

const sf = starfishThree({
  url: "ws://localhost:8080/starfish",
  project: "starfish-examples",
  session: "video-textures-demo",
  name: "Peer-" + Math.floor(Math.random() * 1000),
  media: { three: THREE }, // inject THREE so the adapter can build VideoTextures
});

// `sf.media` is null unless media was enabled; it is here, so grab the handle once.
const media = sf.media;

// Remote streams arrive as ready-to-use VideoTextures. Put each on a cube, and
// dispose it when the peer leaves.
media.onRemoteTexture((rt) => addScreen(rt.peerId, rt.texture));
media.onRemoteTextureEnded((rt) => removeScreen(rt.peerId));

// Grab the webcam, preview it locally on our own cube, and share the stream.
// The adapter auto-links an RTC connection to each peer, so one share reaches all.
async function startCameraAndShare() {
  const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });

  const video = Object.assign(document.createElement("video"), {
    autoplay: true,
    muted: true,
    playsInline: true,
    srcObject: stream,
  });
  await video.play().catch(() => {});
  addScreen("self", new THREE.VideoTexture(video));

  media.share(stream);
}

sf.start().then(startCameraAndShare);

// ---------------------------------------------------------------------------
// HUD + animation loop
// ---------------------------------------------------------------------------

const statusDot = document.getElementById("status-dot");
const statusText = document.getElementById("status-text");

function animate() {
  requestAnimationFrame(animate);

  // Slowly orbit the camera around the video wall.
  const t = performance.now() * 0.0002;
  camera.position.set(Math.cos(t) * 11, 4, Math.sin(t) * 11);
  camera.lookAt(0, 0, 0);

  // Spin each cube so the video wraps visibly around a 3D object.
  for (const mesh of screens.values()) mesh.rotation.y += 0.01;

  statusDot.style.background = sf.connected ? "#39d353" : "#f85149";
  const remotes = media.remoteTextures().length;
  statusText.textContent = remotes + " remote peer" + (remotes === 1 ? "" : "s");

  renderer.render(scene, camera);
}

animate();

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
