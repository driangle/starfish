import { describe, it, expect, beforeEach } from "vitest";
import { Connection } from "./connection.js";
import type { WebSocketLike, StarfishFrame } from "./types.js";
import { resetIdCounter } from "./id.js";

type WelcomeBuilder = (helloPayload: any) => Record<string, unknown>;

/** A minimal in-memory WebSocket that auto-replies to a hello with a welcome. */
class FakeWS implements WebSocketLike {
  readyState = 1;
  sent: string[] = [];
  onopen: ((ev: any) => void) | null = null;
  onclose: ((ev: any) => void) | null = null;
  onmessage: ((ev: any) => void) | null = null;
  onerror: ((ev: any) => void) | null = null;

  constructor(private buildWelcome: WelcomeBuilder) {
    // Fire open after connect() has installed its handlers.
    queueMicrotask(() => this.onopen?.({}));
  }

  send(data: string): void {
    this.sent.push(data);
    const frame: StarfishFrame = JSON.parse(data);
    if (frame.header.method === "hello") {
      const welcome: StarfishFrame = {
        header: {
          id: "welcome_1",
          resource: "client",
          method: "welcome",
          kind: "response",
          replyTo: frame.header.id,
        },
        payload: this.buildWelcome(frame.payload),
      };
      queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(welcome) }));
    }
  }

  close(): void {
    this.readyState = 3;
  }
}

function okWelcome(namespace?: string): WelcomeBuilder {
  return (hello) => ({
    status: "ok",
    version: 1,
    clientId: "client_1",
    resumeToken: "rt_1",
    namespace: namespace ?? hello.namespace ?? "default",
    heartbeatInterval: 15_000,
    serverTime: 1_000,
  });
}

function helloPayloadOf(fake: FakeWS): any {
  return JSON.parse(fake.sent[0]).payload;
}

describe("Connection namespace handshake", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("sends the declared namespace in the hello and stores the effective one", async () => {
    let fake!: FakeWS;
    const conn = new Connection({
      server: "ws://test",
      ws: () => (fake = new FakeWS(okWelcome())),
      namespace: "studio-42",
    });

    await conn.connect();

    expect(helloPayloadOf(fake).namespace).toBe("studio-42");
    expect(conn.namespace).toBe("studio-42");
  });

  it("omits namespace from the hello when unset and adopts the server default", async () => {
    let fake!: FakeWS;
    const conn = new Connection({
      server: "ws://test",
      ws: () => (fake = new FakeWS(okWelcome())),
    });

    await conn.connect();

    expect(helloPayloadOf(fake)).not.toHaveProperty("namespace");
    expect(conn.namespace).toBe("default");
  });

  it("adopts a server-assigned namespace that overrides the declared one", async () => {
    const conn = new Connection({
      server: "ws://test",
      ws: () => new FakeWS(okWelcome("forced")),
      namespace: "ignored",
    });

    await conn.connect();

    expect(conn.namespace).toBe("forced");
  });

  it("rejects the handshake when the server denies the namespace", async () => {
    const denyWelcome: WelcomeBuilder = () => ({
      status: "error",
      error: {
        code: "namespace.forbidden",
        message: "Requested namespace not granted.",
        resource: "client",
        retry: false,
      },
    });
    const conn = new Connection({
      server: "ws://test",
      ws: () => new FakeWS(denyWelcome),
      namespace: "secret",
    });

    await expect(conn.connect()).rejects.toMatchObject({ code: "namespace.forbidden" });
  });
});
