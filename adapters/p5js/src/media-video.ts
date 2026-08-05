import type { MediaStreamLike } from "@driangle/starfish-client";
import type { P5Instance, P5MediaElement, RemoteVideoElement } from "./types.js";

/**
 * A live `<video>` element wired to a remote stream, plus a draw-ready handle
 * for p5's `image()`. Isolates the DOM/p5 plumbing from the media orchestration
 * in {@link StarfishMedia}.
 */
export interface RemoteVideoHandle {
  /** `p5.MediaElement` when p5 is available, otherwise the raw `<video>`. */
  element: RemoteVideoElement;
  /** The backing `<video>` element. */
  video: HTMLVideoElement;
  /** Stop playback, drop the stream, and detach from the DOM. */
  remove(): void;
}

/** Builds a {@link RemoteVideoHandle} for an inbound stream. */
export type RemoteVideoFactory = (stream: MediaStreamLike) => RemoteVideoHandle;

/**
 * Default factory: creates an offscreen, autoplaying `<video>` bound to the
 * stream and wraps it as a `p5.MediaElement` so sketches can call
 * `image(handle.element, …)`. Wrapping is best-effort — if the p5 constructor
 * can't be found, `element` falls back to the raw `<video>`.
 */
export function domVideoFactory(p5?: P5Instance): RemoteVideoFactory {
  return (stream: MediaStreamLike): RemoteVideoHandle => {
    const doc = (globalThis as { document?: Document }).document;
    if (!doc) {
      throw new Error("Starfish p5 media requires a browser DOM (no `document` found).");
    }

    const video = doc.createElement("video");
    video.autoplay = true;
    video.playsInline = true;
    video.muted = true;
    // Keep it in the DOM (so frames decode) but out of sight.
    video.style.cssText = "position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;";
    (video as unknown as { srcObject: unknown }).srcObject = stream;
    doc.body.appendChild(video);
    void video.play?.().catch(() => {});

    return {
      element: wrapAsMediaElement(video, p5) ?? video,
      video,
      remove() {
        video.pause?.();
        (video as unknown as { srcObject: unknown }).srcObject = null;
        video.remove?.();
      },
    };
  };
}

/**
 * Wrap a `<video>` in `p5.MediaElement` so it works with `image()`. Prefers the
 * constructor of a supplied p5 instance, then the `p5` global. Returns
 * `undefined` if neither exposes `MediaElement`.
 */
function wrapAsMediaElement(video: HTMLVideoElement, p5?: P5Instance): P5MediaElement | undefined {
  const ctor =
    (p5 as { constructor?: unknown } | undefined)?.constructor ??
    (globalThis as { p5?: unknown }).p5;
  const MediaElement = (
    ctor as { MediaElement?: new (elt: unknown, pInst?: unknown) => P5MediaElement }
  )?.MediaElement;
  if (!MediaElement) return undefined;
  return new MediaElement(video, p5);
}
