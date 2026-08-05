// FeedbackNode — one client's slot in the video-feedback loop.
// -------------------------------------------------------------
// Owns a single outbound video track (an RTCVideoSource) that a client shares
// exactly once. The track's *source* swaps in place:
//
//   1. seed()      — generate a moving pattern (the "camera"), so the node has
//                    something to publish before the peer's stream arrives.
//   2. driveFrom() — once the peer's stream shows up, stop the seed and pipe the
//                    inbound frames through the filter into the same output.
//
// This mirrors the browser pattern exactly: one canvas.captureStream() shared
// once, whose draw source flips from getUserMedia() to the inbound <video>. The
// publication never changes, so no renegotiation happens per frame — only the
// pixels flowing through it do. That single-track-with-swappable-source shape is
// what keeps the loop to one circulating stream instead of piling up shares.

import wrtc from "@roamhq/wrtc";
import type { MediaStreamLike, MediaStreamTrackLike } from "@starfish/client";
import { applyFeedbackFilter, averageLuma, type I420Frame } from "./frame-filter.js";

const { nonstandard, MediaStream } = wrtc;
const { RTCVideoSource, RTCVideoSink } = nonstandard;

const WIDTH = 176;
const HEIGHT = 144;
const FPS = 10;

export interface DriveOptions {
  /** Per-pass luma shift applied to inbound frames before re-publishing. */
  shift: number;
  /** Called with the average luma of each frame forwarded — lets the caller
   *  observe the loop advancing. */
  onPass?: (luma: number) => void;
}

export interface FeedbackNode {
  /** Share this exactly once via client.getMedia().share(). */
  stream: MediaStreamLike;
  track: MediaStreamTrackLike;
  /** Drive the output from a generated pattern until a peer stream arrives. */
  seed: (tint?: number) => void;
  /** Stop seeding and pipe an inbound track through the filter into the output. */
  driveFrom: (inbound: MediaStreamTrackLike, opts: DriveOptions) => void;
  stop: () => void;
}

export function createFeedbackNode(): FeedbackNode {
  const source = new RTCVideoSource();
  const track = source.createTrack();
  const stream = new MediaStream([track]);

  let seedTimer: ReturnType<typeof setInterval> | null = null;
  let sink: { stop: () => void; onframe: ((e: { frame: I420Frame }) => void) | null } | null = null;
  let driving = false;

  const clearSeed = () => {
    if (seedTimer) {
      clearInterval(seedTimer);
      seedTimer = null;
    }
  };

  const seed = (tint = 0) => {
    clearSeed();
    const ySize = WIDTH * HEIGHT;
    const frame = new Uint8Array(ySize + ySize / 2);
    frame.fill(128, ySize); // neutral chroma
    let t = 0;
    seedTimer = setInterval(() => {
      t = (t + 8) % 256;
      for (let i = 0; i < ySize; i++) frame[i] = (i + t + tint) % 256; // moving gradient
      source.onFrame({ width: WIDTH, height: HEIGHT, data: frame });
    }, 1000 / FPS);
  };

  const driveFrom = (inbound: MediaStreamTrackLike, opts: DriveOptions) => {
    if (driving) return; // a single publication yields one inbound track; ignore repeats
    driving = true;

    sink = new RTCVideoSink(inbound as any);
    sink!.onframe = ({ frame }) => {
      // Retire the seed only once real frames flow. `ontrack` fires when the
      // track is *added*, before any frame traverses the link — stopping the
      // seed then would leave the output silent and deadlock the loop (no seed,
      // no inbound frames yet). Keeping the seed alive until the first real
      // frame keeps the pump primed. (The browser rAF draw loop never stalls,
      // so it sidesteps this naturally.)
      clearSeed();
      // wrtc hands back a Uint8ClampedArray view; treat it as raw I420 bytes.
      const input: I420Frame = {
        width: frame.width,
        height: frame.height,
        data: new Uint8Array(frame.data.buffer, frame.data.byteOffset, frame.data.length),
      };
      const filtered = applyFeedbackFilter(input, opts.shift);
      source.onFrame(filtered); // re-publish over the same outbound track
      opts.onPass?.(averageLuma(filtered));
    };
  };

  const stop = () => {
    clearSeed();
    sink?.stop();
    sink = null;
    track.stop();
  };

  return {
    stream: stream as unknown as MediaStreamLike,
    track: track as unknown as MediaStreamTrackLike,
    seed,
    driveFrom,
    stop,
  };
}
