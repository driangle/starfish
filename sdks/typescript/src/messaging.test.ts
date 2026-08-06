import { describe, it, expect, vi, beforeEach } from "vitest";
import { Messaging } from "./messaging.js";
import { Session } from "./session.js";
import type { Connection } from "./connection.js";
import type { RTC } from "./rtc.js";
import type { EventStream } from "./emitter.js";
import type { StarfishFrame } from "./types.js";
import { resetIdCounter } from "./id.js";

/** Peek at an EventStream's private listener set for leak assertions. */
function listenerCount(stream: EventStream<unknown>): number {
  return (stream as unknown as { listeners: Set<unknown> }).listeners.size;
}

function messageFrom(peerId: string): StarfishFrame {
  return {
    header: { id: "m", resource: "message", method: "message", kind: "event", from: peerId },
  } as StarfishFrame;
}

function mockConnection(): Connection {
  return {
    clientId: "me",
    send: vi.fn(),
    sendAndWait: vi.fn(),
  } as unknown as Connection;
}

function mockSession(current: string | null = "room-1"): Session {
  return { current } as unknown as Session;
}

function mockRTC(connectedPeers: string[] = []): RTC {
  const connected = new Set(connectedPeers);
  return {
    isPeerConnected: (id: string) => connected.has(id),
    getConnectedPeerIds: () => connectedPeers,
    sendToPeer: vi.fn(),
  } as unknown as RTC;
}

describe("Messaging", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("send() sends client.send frame to a single recipient", () => {
    const conn = mockConnection();
    const messaging = new Messaging(conn, mockSession());

    messaging.send("alice", { text: "hi" });

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({
          resource: "message",
          method: "send",
          session: "room-1",
          to: "alice",
        }),
        payload: { text: "hi" },
      }),
    );
  });

  it("send() sends to multiple recipients", () => {
    const conn = mockConnection();
    const messaging = new Messaging(conn, mockSession());

    messaging.send(["alice", "bob"], { text: "hi all" });

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({
          resource: "message",
          method: "send",
          to: ["alice", "bob"],
        }),
        payload: { text: "hi all" },
      }),
    );
  });

  it("send() sets header.execAt, including zero", () => {
    const conn = mockConnection();
    const messaging = new Messaging(conn, mockSession());

    messaging.send("alice", { cue: "freeze" }, { execAt: 0 });

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({ header: expect.objectContaining({ execAt: 0 }) }),
    );
  });

  it("send() throws when not in a session", () => {
    const conn = mockConnection();
    const messaging = new Messaging(conn, mockSession(null));

    expect(() => messaging.send("alice", {})).toThrow("Not in a session");
  });

  it("broadcast() sends session.broadcast frame", () => {
    const conn = mockConnection();
    const messaging = new Messaging(conn, mockSession());

    messaging.broadcast({ text: "hello everyone" });

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({
          resource: "session",
          method: "broadcast",
          session: "room-1",
        }),
        payload: { text: "hello everyone" },
      }),
    );
  });

  it("broadcast() with includeSelf sets delivery option", () => {
    const conn = mockConnection();
    const messaging = new Messaging(conn, mockSession());

    messaging.broadcast({ text: "echo" }, { delivery: { includeSelf: true } });

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({
          resource: "session",
          method: "broadcast",
          delivery: { includeSelf: true },
        }),
      }),
    );
  });

  it("broadcast() sets header.execAt", () => {
    const conn = mockConnection();
    const messaging = new Messaging(conn, mockSession());

    messaging.broadcast({ cue: "start" }, { execAt: 1_783_440_002_000 });

    expect(conn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({ execAt: 1_783_440_002_000 }),
      }),
    );
  });

  it("broadcast() without options does not set options", () => {
    const conn = mockConnection();
    const messaging = new Messaging(conn, mockSession());

    messaging.broadcast({ text: "hi" });

    const sentFrame = vi.mocked(conn.send).mock.calls[0][0];
    expect(sentFrame.header.delivery).toBeUndefined();
  });

  it("broadcast() throws when not in a session", () => {
    const conn = mockConnection();
    const messaging = new Messaging(conn, mockSession(null));

    expect(() => messaging.broadcast({})).toThrow("Not in a session");
  });

  describe("messagesFrom$", () => {
    it("returns the same stream for the same peer (memoized identity)", () => {
      const messaging = new Messaging(mockConnection(), mockSession());
      expect(messaging.messagesFrom$("alice")).toBe(messaging.messagesFrom$("alice"));
      expect(messaging.messagesFrom$("alice")).not.toBe(messaging.messagesFrom$("bob"));
    });

    it("does not accumulate listeners on messages$ across repeated subscriptions", () => {
      const messaging = new Messaging(mockConnection(), mockSession());
      const before = listenerCount(messaging.messages$);

      // The memoized stream binds to messages$ lazily and reference-counted, so
      // many subscribers for one peer share a single upstream listener.
      const stream = messaging.messagesFrom$("alice");
      const unsubs = Array.from({ length: 50 }, () => stream.subscribe(() => {}));

      expect(listenerCount(messaging.messages$)).toBe(before + 1);

      // ...and it is released once the last subscriber leaves.
      for (const unsub of unsubs) unsub();
      expect(listenerCount(messaging.messages$)).toBe(before);
    });

    it("binds one upstream listener per distinct subscribed peer", () => {
      const messaging = new Messaging(mockConnection(), mockSession());
      const before = listenerCount(messaging.messages$);

      messaging.messagesFrom$("alice").subscribe(() => {});
      messaging.messagesFrom$("bob").subscribe(() => {});
      messaging.messagesFrom$("alice").subscribe(() => {});

      expect(listenerCount(messaging.messages$)).toBe(before + 2);
    });

    it("still delivers matching frames to subscribers after memoization", () => {
      const messaging = new Messaging(mockConnection(), mockSession());
      const received = vi.fn();
      messaging.messagesFrom$("alice").subscribe(received);

      messaging.messages$.emit(messageFrom("alice"));
      messaging.messages$.emit(messageFrom("bob"));
      messaging.messages$.emit(messageFrom("alice"));

      expect(received).toHaveBeenCalledTimes(2);
    });

    it("delivers each frame once even when the accessor was called repeatedly", () => {
      const messaging = new Messaging(mockConnection(), mockSession());
      const received = vi.fn();
      messaging.messagesFrom$("alice"); // extra calls must not create extra bridges
      messaging.messagesFrom$("alice");
      messaging.messagesFrom$("alice").subscribe(received);

      messaging.messages$.emit(messageFrom("alice"));

      expect(received).toHaveBeenCalledTimes(1);
    });
  });

  describe("transport selection", () => {
    it("send() with preferTransport ws always uses WebSocket", () => {
      const conn = mockConnection();
      const rtc = mockRTC(["alice"]);
      const messaging = new Messaging(conn, mockSession(), rtc);

      messaging.send(
        "alice",
        { text: "hi" },
        {
          delivery: { preferTransport: "ws" },
        },
      );

      expect(conn.send).toHaveBeenCalled();
      expect(rtc.sendToPeer).not.toHaveBeenCalled();
    });

    it("send() with preferTransport rtc routes via RTC when peer connected", () => {
      const conn = mockConnection();
      const rtc = mockRTC(["alice"]);
      const messaging = new Messaging(conn, mockSession(), rtc);

      messaging.send(
        "alice",
        { text: "hi" },
        {
          delivery: { preferTransport: "rtc" },
        },
      );

      expect(rtc.sendToPeer).toHaveBeenCalledWith(
        "alice",
        "starfish.control",
        expect.objectContaining({
          header: expect.objectContaining({
            resource: "message",
            method: "send",
            to: "alice",
          }),
        }),
      );
      expect(conn.send).not.toHaveBeenCalled();
    });

    it("send() with preferTransport rtc falls back to WS when peer not connected", () => {
      const conn = mockConnection();
      const rtc = mockRTC([]);
      const messaging = new Messaging(conn, mockSession(), rtc);

      messaging.send(
        "alice",
        { text: "hi" },
        {
          delivery: { preferTransport: "rtc" },
        },
      );

      expect(conn.send).toHaveBeenCalled();
      expect(rtc.sendToPeer).not.toHaveBeenCalled();
    });

    it("send() with preferTransport rtc and fallback false throws when peer not connected", () => {
      const conn = mockConnection();
      const rtc = mockRTC([]);
      const messaging = new Messaging(conn, mockSession(), rtc);

      expect(() =>
        messaging.send(
          "alice",
          { text: "hi" },
          {
            delivery: { preferTransport: "rtc", fallback: false },
          },
        ),
      ).toThrow();
    });

    it("send() uses unreliable channel for unreliable delivery", () => {
      const conn = mockConnection();
      const rtc = mockRTC(["alice"]);
      const messaging = new Messaging(conn, mockSession(), rtc);

      messaging.send(
        "alice",
        { data: [1, 2] },
        {
          delivery: { preferTransport: "rtc", reliability: "unreliable" },
        },
      );

      expect(rtc.sendToPeer).toHaveBeenCalledWith("alice", "starfish.stream", expect.anything());
    });

    it("send() with delivery options includes them in the frame", () => {
      const conn = mockConnection();
      const messaging = new Messaging(conn, mockSession());

      messaging.send(
        "alice",
        { text: "hi" },
        {
          delivery: { preferTransport: "ws", reliability: "unreliable" },
        },
      );

      expect(conn.send).toHaveBeenCalledWith(
        expect.objectContaining({
          header: expect.objectContaining({
            delivery: { preferTransport: "ws", reliability: "unreliable" },
          }),
        }),
      );
    });

    it("send() auto-routes to RTC for connected peers (client.send reliable)", () => {
      const conn = mockConnection();
      const rtc = mockRTC(["alice"]);
      const messaging = new Messaging(conn, mockSession(), rtc);

      messaging.send("alice", { text: "hi" });

      expect(rtc.sendToPeer).toHaveBeenCalled();
      expect(conn.send).not.toHaveBeenCalled();
    });

    it("send() auto-routes to WS when no RTC", () => {
      const conn = mockConnection();
      const messaging = new Messaging(conn, mockSession());

      messaging.send("alice", { text: "hi" });

      expect(conn.send).toHaveBeenCalled();
    });
  });

  describe("recipient validation", () => {
    it("rejects an empty recipient id without sending", () => {
      const conn = mockConnection();
      const messaging = new Messaging(conn, mockSession());

      expect(() => messaging.send("", { text: "hi" })).toThrow(
        "send to recipient must be a non-empty string",
      );
      expect(conn.send).not.toHaveBeenCalled();
    });

    it("rejects an empty recipient list", () => {
      const conn = mockConnection();
      const messaging = new Messaging(conn, mockSession());

      expect(() => messaging.send([], { text: "hi" })).toThrow(
        "send to must include at least one recipient",
      );
      expect(conn.send).not.toHaveBeenCalled();
    });

    it("rejects a list containing an empty id", () => {
      const conn = mockConnection();
      const messaging = new Messaging(conn, mockSession());

      expect(() => messaging.send(["alice", ""], { text: "hi" })).toThrow(
        "send to recipient must be a non-empty string",
      );
      expect(conn.send).not.toHaveBeenCalled();
    });
  });
});
