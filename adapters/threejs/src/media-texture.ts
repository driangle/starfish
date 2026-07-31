import type { MediaStreamLike } from "@driangle/starfish-client";

/**
 * A minimal structural view of `THREE.VideoTexture` — just the members this
 * adapter and its callers touch, plus the `isVideoTexture` marker. A real
 * `THREE.VideoTexture` is assignable to this, so the seam stays decoupled from
 * `three` while `texture` reads as a texture (not `unknown`) at call sites.
 */
export interface VideoTextureLike {
  readonly isVideoTexture: boolean;
  needsUpdate: boolean;
  dispose(): void;
}

/**
 * The `THREE` seam this adapter actually needs: a `VideoTexture` constructor.
 * Passing the namespace in (rather than importing `three`) keeps the adapter
 * framework-decoupled and unit-testable without a WebGL stack — mirroring how
 * the p5.js adapter avoids importing `p5`.
 */
export interface ThreeLike {
  VideoTexture: new (video: HTMLVideoElement) => VideoTextureLike;
}

/**
 * A `THREE.VideoTexture` wired to a remote stream, plus the backing `<video>`
 * element and a disposer. Isolates the DOM/THREE plumbing from the media
 * orchestration in {@link StarfishMedia}.
 */
export interface RemoteTextureHandle {
  /** The `THREE.VideoTexture` — assign it to `material.map`. */
  texture: VideoTextureLike;
  /** The backing `<video>` element. */
  video: HTMLVideoElement;
  /**
   * Stop playback, drop the stream, dispose the texture, and detach the video.
   * Named `dispose` to match Three's resource-cleanup idiom.
   */
  dispose(): void;
}

/** Builds a {@link RemoteTextureHandle} for an inbound stream. */
export type RemoteTextureFactory = (stream: MediaStreamLike) => RemoteTextureHandle;

/**
 * Default factory: creates an offscreen, autoplaying `<video>` bound to the
 * stream and wraps it as a `THREE.VideoTexture` so it can be dropped onto any
 * material's `map`. `three` is taken from the argument or the `globalThis.THREE`
 * global; if neither exposes `VideoTexture`, the factory throws.
 */
export function videoTextureFactory(three?: ThreeLike): RemoteTextureFactory {
  const THREE = three ?? (globalThis as { THREE?: ThreeLike }).THREE;
  if (!THREE?.VideoTexture) {
    throw new Error(
      "Starfish three media needs THREE.VideoTexture — pass it via `media: { three: THREE }`.",
    );
  }

  return (stream: MediaStreamLike): RemoteTextureHandle => {
    const doc = (globalThis as { document?: Document }).document;
    if (!doc) {
      throw new Error("Starfish three media requires a browser DOM (no `document` found).");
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

    const texture = new THREE.VideoTexture(video);

    return {
      texture,
      video,
      dispose() {
        video.pause?.();
        (video as unknown as { srcObject: unknown }).srcObject = null;
        video.remove?.();
        texture.dispose();
      },
    };
  };
}

/**
 * Attach a video texture to a material's color map. Sets `material.map` and
 * flags `needsUpdate` so THREE recompiles the material. A tiny convenience so
 * putting a peer's stream on a mesh is a one-liner.
 */
export function applyVideoTexture(material: unknown, texture: unknown): void {
  const mat = material as { map?: unknown; needsUpdate?: boolean };
  mat.map = texture;
  mat.needsUpdate = true;
}
