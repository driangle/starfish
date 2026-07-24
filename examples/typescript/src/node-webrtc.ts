// Node WebRTC factory for the Starfish SDK.
// -----------------------------------------
// Wraps @roamhq/wrtc's RTCPeerConnection so it plugs into rtc.factory. The one
// wrinkle: wrtc's RTCIceCandidate exposes an own-enumerable toJSON() method,
// which the SDK's strict frame serializer rejects (browsers keep toJSON on the
// prototype, so it never trips there). We convert outgoing ICE candidates to
// plain objects. A browser needs none of this — it passes RTCPeerConnection
// directly as the factory.

import wrtc from "@roamhq/wrtc";

const { RTCPeerConnection } = wrtc;

export function nodeRtcFactory(config?: { iceServers?: any[] }): any {
  const pc: any = new RTCPeerConnection(config);

  // Intercept the SDK's onicecandidate assignment and hand it plain candidates.
  Object.defineProperty(pc, "onicecandidate", {
    configurable: true,
    set(handler: (ev: { candidate: unknown }) => void) {
      pc.addEventListener("icecandidate", (ev: any) => {
        const c = ev.candidate;
        handler({
          candidate: c
            ? { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex }
            : null,
        });
      });
    },
  });

  return pc;
}
