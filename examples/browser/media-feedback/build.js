// Bundle the Starfish SDK into a single browser global (window.Starfish).
// Mirrors adapters/p5js/build.js. The SDK is clean browser-safe ESM — WebSocket
// and RTCPeerConnection are injected via options — so no shims are needed.
import { build } from "esbuild";

await build({
  entryPoints: ["entry.js"],
  bundle: true,
  format: "iife",
  globalName: "Starfish",
  outfile: "starfish-client.global.js",
});
