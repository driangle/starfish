import { describe, it, expect, beforeEach, vi } from "vitest";
import { Connection } from "./connection.js";
import type { WebSocketLike, StarfishFrame } from "./types.js";
import { resetIdCounter } from "./id.js";
import { MAX_WS_MESSAGE_SIZE } from "./limits.js";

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

function okWelcome(project?: string): WelcomeBuilder {
  return (hello) => ({
    status: "ok",
    version: 1,
    clientId: "client_1",
    resumeToken: "rt_1",
    project: project ?? hello.project ?? "default",
    heartbeatInterval: 15_000,
    serverTime: 1_000,
  });
}

function helloPayloadOf(fake: FakeWS): any {
  return JSON.parse(fake.sent[0]).payload;
}

describe("Connection project handshake", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("sends the declared project in the hello and stores the effective one", async () => {
    let fake!: FakeWS;
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => (fake = new FakeWS(okWelcome())),
      project: "studio-42",
    });

    await conn.connect();

    expect(helloPayloadOf(fake).project).toBe("studio-42");
    expect(conn.project).toBe("studio-42");
  });

  it("omits project from the hello when unset and adopts the server default", async () => {
    let fake!: FakeWS;
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => (fake = new FakeWS(okWelcome())),
    });

    await conn.connect();

    expect(helloPayloadOf(fake)).not.toHaveProperty("project");
    expect(conn.project).toBe("default");
  });

  it("adopts a server-assigned project that overrides the declared one", async () => {
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => new FakeWS(okWelcome("forced")),
      project: "ignored",
    });

    await conn.connect();

    expect(conn.project).toBe("forced");
  });

  it("declares a project set via setProject() before connecting", async () => {
    let fake!: FakeWS;
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => (fake = new FakeWS(okWelcome())),
    });

    conn.setProject("studio-42");
    await conn.connect();

    expect(helloPayloadOf(fake).project).toBe("studio-42");
    expect(conn.project).toBe("studio-42");
  });

  it("rejects the handshake when the server denies the project", async () => {
    const denyWelcome: WelcomeBuilder = () => ({
      status: "error",
      error: {
        code: "project.forbidden",
        message: "Requested Project not granted.",
        resource: "client",
        retry: false,
      },
    });
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => new FakeWS(denyWelcome),
      project: "secret",
    });

    await expect(conn.connect()).rejects.toMatchObject({ code: "project.forbidden" });
  });
});

/**
 * A welcome builder standing in for an auth-required server (§3.4.3): rejects a
 * missing/`none` credential with `auth.required`, a non-matching token with
 * `auth.failed`, and admits the expected token.
 */
function authWelcome(expected: string): WelcomeBuilder {
  return (hello) => {
    const auth = hello.auth as { type?: string; token?: string } | undefined;
    if (!auth || auth.type === "none" || !auth.token) {
      return {
        status: "error",
        error: {
          code: "auth.required",
          message: "Authentication required.",
          resource: "client",
          retry: false,
        },
      };
    }
    if (auth.token !== expected) {
      return {
        status: "error",
        error: {
          code: "auth.failed",
          message: "Authentication failed.",
          resource: "client",
          retry: false,
        },
      };
    }
    return okWelcome()(hello);
  };
}

describe("Connection auth handshake (§3.4)", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("sends the auth envelope and connects with a valid token", async () => {
    let fake!: FakeWS;
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => (fake = new FakeWS(authWelcome("s3cret"))),
      auth: { type: "token", token: "s3cret" },
    });

    await conn.connect();

    expect(helloPayloadOf(fake).auth).toEqual({ type: "token", token: "s3cret" });
    expect(conn.state$.value).toBe("connected");
    expect(conn.clientId).toBe("client_1");
  });

  it("rejects connect() with auth.required when no credentials are sent", async () => {
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => new FakeWS(authWelcome("s3cret")),
    });

    await expect(conn.connect()).rejects.toMatchObject({ code: "auth.required" });
    expect(conn.state$.value).toBe("disconnected");
  });

  it("rejects connect() with auth.failed when the token is wrong", async () => {
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => new FakeWS(authWelcome("s3cret")),
      auth: { type: "token", token: "wrong" },
    });

    await expect(conn.connect()).rejects.toMatchObject({ code: "auth.failed" });
    expect(conn.state$.value).toBe("disconnected");
  });

  it("carries arbitrary scheme fields in the auth envelope", async () => {
    let fake!: FakeWS;
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => (fake = new FakeWS(okWelcome())),
      auth: { type: "shared-secret", secret: "hunter2" },
    });

    await conn.connect();

    expect(helloPayloadOf(fake).auth).toEqual({ type: "shared-secret", secret: "hunter2" });
  });
});

/** A socket that never fires any lifecycle event — simulates a hung connect. */
class SilentWS implements WebSocketLike {
  readyState = 0;
  onopen: ((ev: any) => void) | null = null;
  onclose: ((ev: any) => void) | null = null;
  onmessage: ((ev: any) => void) | null = null;
  onerror: ((ev: any) => void) | null = null;
  closed = false;

  send(): void {}
  close(): void {
    this.closed = true;
    this.readyState = 3;
  }
}

describe("Connection establishment hardening", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("rejects a hung connect with CONNECTION_TIMEOUT and cleans up the socket", async () => {
    vi.useFakeTimers();
    try {
      const silent = new SilentWS();
      const conn = new Connection({ server: "ws://test", webSocketFactory: () => silent });

      const pending = conn.connect();
      const expectation = expect(pending).rejects.toMatchObject({ code: "CONNECTION_TIMEOUT" });
      await vi.advanceTimersByTimeAsync(10_000);
      await expectation;

      expect(silent.closed).toBe(true);
      expect(conn.state$.value).toBe("disconnected");
      // Handlers detached so the orphaned socket can no longer mutate state.
      expect(silent.onopen).toBeNull();
      expect(silent.onmessage).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("throws ALREADY_CONNECTED on a concurrent connect without orphaning a socket", async () => {
    let created = 0;
    let fake!: FakeWS;
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => {
        created++;
        return (fake = new FakeWS(okWelcome()));
      },
    });

    const first = conn.connect();
    await expect(conn.connect()).rejects.toMatchObject({ code: "ALREADY_CONNECTED" });
    await first;

    expect(created).toBe(1);
    expect(conn.state$.value).toBe("connected");
    void fake;
  });

  it("throws ALREADY_CONNECTED when connecting on top of a live connection", async () => {
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => new FakeWS(okWelcome()),
    });
    await conn.connect();

    await expect(conn.connect()).rejects.toMatchObject({ code: "ALREADY_CONNECTED" });
  });
});

describe("Connection inbound-frame handling", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("drops malformed inbound frames without throwing and keeps dispatching", async () => {
    let fake!: FakeWS;
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => (fake = new FakeWS(okWelcome())),
    });
    await conn.connect();

    const received: StarfishFrame[] = [];
    conn.frames$.subscribe((frame) => received.push(frame));

    // Non-JSON and shape-less frames must not throw out of the WS callback.
    expect(() => fake.onmessage?.({ data: "not json{" })).not.toThrow();
    expect(() => fake.onmessage?.({ data: "42" })).not.toThrow();
    expect(() => fake.onmessage?.({ data: JSON.stringify({ header: null }) })).not.toThrow();
    expect(received).toHaveLength(0);

    // A well-formed event frame is still dispatched.
    const event: StarfishFrame = {
      header: { id: "e1", resource: "test", method: "ping", kind: "event" },
    };
    fake.onmessage?.({ data: JSON.stringify(event) });
    expect(received).toEqual([event]);
  });
});

describe("Connection outbound size enforcement", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("rejects an oversized WS message with PAYLOAD_TOO_LARGE", async () => {
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => new FakeWS(okWelcome()),
    });
    await conn.connect();

    const oversized: StarfishFrame = {
      header: { id: "e1", resource: "test", method: "ping", kind: "event" },
      payload: { blob: "x".repeat(MAX_WS_MESSAGE_SIZE) },
    };

    expect(() => conn.send(oversized)).toThrow("exceeds size limit");
    let code: string | undefined;
    try {
      conn.send(oversized);
    } catch (err) {
      code = (err as { code?: string }).code;
    }
    expect(code).toBe("PAYLOAD_TOO_LARGE");
  });
});

describe("Connection handshake + meta validation", () => {
  beforeEach(() => {
    resetIdCounter();
  });

  it("rejects the handshake when the welcome payload is missing required fields", async () => {
    const badWelcome: WelcomeBuilder = () => ({ status: "ok" });
    const conn = new Connection({
      server: "ws://test",
      webSocketFactory: () => new FakeWS(badWelcome),
    });

    await expect(conn.connect()).rejects.toMatchObject({ code: "MALFORMED_RESPONSE" });
    expect(conn.state$.value).toBe("disconnected");
  });

  it("rejects construction when client.meta exceeds MAX_CLIENT_META_SIZE", () => {
    expect(
      () =>
        new Connection({
          server: "ws://test",
          client: { meta: { blob: "x".repeat(20 * 1024) } },
        }),
    ).toThrow("exceeds size limit");
  });
});
