import { describe, it, expect, vi, beforeEach } from "vitest";
import { RTC } from "./rtc.js";
import type { RTCOptions } from "./types.js";
import {
  createMockPeerConnection,
  createMockConnection,
  createMockSession,
} from "./rtc.test-helpers.js";

/** Perfect-negotiation renegotiation + glare handling (spec §18.3). */
describe("RTC perfect negotiation", () => {
  let mockPc: ReturnType<typeof createMockPeerConnection>;
  let connection: ReturnType<typeof createMockConnection>;
  let session: ReturnType<typeof createMockSession>;
  let rtc: RTC;

  beforeEach(() => {
    mockPc = createMockPeerConnection();
    connection = createMockConnection();
    session = createMockSession();
    const rtcOptions: RTCOptions = { peerConnectionFactory: vi.fn().mockReturnValue(mockPc) };
    rtc = new RTC(connection, session, rtcOptions);
  });

  const offerFrom = (sdp = "remote-offer-sdp") => ({
    header: {
      id: "rtc_reneg",
      resource: "rtc",
      method: "offer" as const,
      kind: "event" as const,
      from: "peer_1",
      session: "test-session",
    },
    payload: { sdp },
  });

  const countOffers = () => connection.sentFrames.filter((f) => f.header.method === "offer").length;
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it("sends a renegotiation offer on negotiationneeded when stable", async () => {
    await rtc.connect("peer_1");
    const initial = countOffers();

    mockPc._triggerNegotiationNeeded();
    await vi.waitFor(() => expect(countOffers()).toBe(initial + 1));
  });

  it("skips negotiationneeded while an offer is already in flight (not stable)", async () => {
    await rtc.connect("peer_1");
    const before = countOffers();

    mockPc._setSignalingState("have-local-offer");
    mockPc._triggerNegotiationNeeded();
    await tick();

    expect(countOffers()).toBe(before);
  });

  it("impolite peer ignores a colliding offer", async () => {
    // Initiator is impolite. Simulate an in-flight local offer (collision).
    await rtc.connect("peer_1");
    mockPc._setSignalingState("have-local-offer");
    mockPc.setRemoteDescription.mockClear();

    rtc.handleFrame(offerFrom());
    await tick();

    // Ignored: no remote description applied, no answer sent.
    expect(mockPc.setRemoteDescription).not.toHaveBeenCalled();
    expect(connection.sentFrames.some((f) => f.header.method === "answer")).toBe(false);
  });

  it("polite peer rolls back and answers a colliding offer", async () => {
    // Answerer (created from an inbound connect) is polite.
    rtc.handleFrame({
      header: {
        id: "c1",
        resource: "rtc",
        method: "connect",
        kind: "request",
        from: "peer_1",
        session: "test-session",
      },
      payload: { channels: ["control"] },
    });
    mockPc._setSignalingState("have-local-offer"); // in-flight local offer → collision

    rtc.handleFrame(offerFrom());

    await vi.waitFor(() => {
      expect(connection.sentFrames.some((f) => f.header.method === "answer")).toBe(true);
    });
    expect(mockPc.setLocalDescription).toHaveBeenCalledWith({ type: "rollback", sdp: "" });
    expect(mockPc.setRemoteDescription).toHaveBeenCalledWith({
      type: "offer",
      sdp: "remote-offer-sdp",
    });
  });

  it("swallows ICE errors for an ignored (glare) offer", async () => {
    await rtc.connect("peer_1");
    mockPc._setSignalingState("have-local-offer");

    // Trigger the impolite ignore path so ignoreOffer is set.
    rtc.handleFrame(offerFrom());
    await tick();

    mockPc.addIceCandidate.mockRejectedValueOnce(new Error("no remote description"));
    expect(() =>
      rtc.handleFrame({
        header: {
          id: "ice1",
          resource: "rtc",
          method: "ice",
          kind: "event",
          from: "peer_1",
          session: "test-session",
        },
        payload: { candidate: { candidate: "x" } },
      }),
    ).not.toThrow();
    await tick();
  });
});
