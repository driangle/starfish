// esbuild entry — re-exports the SDK so build.js can wrap it as a browser global
// (window.Starfish). The harness then uses window.Starfish.StarfishClient, the
// same way the p5.js / three.js examples consume their adapter globals.
export { StarfishClient } from "@starfish/client";
