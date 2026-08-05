// Synthetic video source for headless (Node) media examples.
// -----------------------------------------------------------
// A browser gets a MediaStream from navigator.mediaDevices.getUserMedia() or
// canvas.captureStream(). Plain Node has neither, so we generate an animated
// I420 (YUV) video track with @roamhq/wrtc's RTCVideoSource and push frames on
// an interval. The result is a drop-in stream for client.getMedia().share().

import wrtc from "@roamhq/wrtc";
import type { MediaStreamLike, MediaStreamTrackLike } from "@starfish/client";

// @roamhq/wrtc is CommonJS; import the default and destructure (named ESM
// imports are not exposed at runtime).
const { nonstandard, MediaStream } = wrtc;
const { RTCVideoSource } = nonstandard;

const WIDTH = 176;
const HEIGHT = 144;
const FPS = 10;

export interface SyntheticVideo {
  stream: MediaStreamLike;
  track: MediaStreamTrackLike;
  stop: () => void;
}

// Create an animated video track. `tint` shifts the luma so streams from
// different sources look visually distinct.
export function createSyntheticVideo(tint = 0): SyntheticVideo {
  const source = new RTCVideoSource();
  const track = source.createTrack();
  const stream = new MediaStream([track]);

  const ySize = WIDTH * HEIGHT;
  const frame = new Uint8Array(ySize + ySize / 2);
  frame.fill(128, ySize); // neutral chroma (U/V planes)

  let t = 0;
  const timer = setInterval(() => {
    t = (t + 8) % 256;
    for (let i = 0; i < ySize; i++) frame[i] = (i + t + tint) % 256; // moving gradient
    source.onFrame({ width: WIDTH, height: HEIGHT, data: frame });
  }, 1000 / FPS);

  return {
    stream: stream as unknown as MediaStreamLike,
    track: track as unknown as MediaStreamTrackLike,
    stop: () => clearInterval(timer),
  };
}
