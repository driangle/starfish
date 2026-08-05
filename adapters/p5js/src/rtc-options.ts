import type { RTCOptions } from "@driangle/starfish-client";
import type { MediaOptions } from "./types.js";

/**
 * Translate the adapter's `media` option into SDK `RTCOptions`. Returns
 * `undefined` when media is off or no `RTCPeerConnection` factory is available
 * (e.g. a non-browser environment without an injected factory).
 */
export function resolveRtcOptions(
  media: MediaOptions | boolean | undefined,
): RTCOptions | undefined {
  if (!media) return undefined;
  const opts = media === true ? {} : media;
  const factory = opts.factory ?? defaultFactory();
  if (!factory) return undefined;
  return { peerConnectionFactory: factory, iceServers: opts.iceServers };
}

function defaultFactory(): RTCOptions["peerConnectionFactory"] | undefined {
  const RTCPC = (globalThis as { RTCPeerConnection?: new (cfg?: unknown) => unknown })
    .RTCPeerConnection;
  if (!RTCPC) return undefined;
  return (cfg?: unknown) => new RTCPC(cfg) as never;
}
