import { describe, it, expect } from "vitest";
import type { StarfishFrame } from "./types.js";
import { createTestHub, createTestClient } from "./test-helpers.js";
import {
  AllowAllAuthenticator,
  TokenAuthenticator,
  type AuthRequest,
  type AuthResult,
  type Authenticator,
} from "./auth.js";
import type { Client } from "./client.js";
import type { StarfishServer } from "./starfish_server.js";

function sendHello(
  hub: StarfishServer,
  client: Client & { sent: StarfishFrame[] },
  payload: Record<string, unknown>,
): void {
  hub.handler.dispatch(client, {
    header: { id: "hello", resource: "client", method: "hello", kind: "request" },
    payload: { versions: [1], ...payload },
  });
}

function errorCode(frame: StarfishFrame): string {
  return (frame.payload?.error as { code: string } | undefined)?.code ?? "";
}

/** Resolves the effective Project asynchronously, exercising the Promise path. */
class AsyncTokenAuthenticator implements Authenticator {
  readonly required = true;
  constructor(private readonly delegate: TokenAuthenticator) {}
  async authenticate(req: AuthRequest): Promise<AuthResult> {
    await Promise.resolve();
    return this.delegate.authenticate(req);
  }
}

describe("client.hello meta size limit", () => {
  it("rejects client meta exceeding 16KB", () => {
    const hub = createTestHub();
    const client = createTestClient(hub);

    const largeMeta = "x".repeat(17 * 1024);
    hub.handler.dispatch(client, {
      header: {
        id: "m1",
        resource: "client",
        method: "hello",
        kind: "request",
      },
      payload: { versions: [1], client: { name: "Alice", meta: largeMeta } },
    });

    expect(client.sent).toHaveLength(1);
    expect(client.sent[0].payload?.status).toBe("error");
    expect((client.sent[0].payload?.error as { code: string })?.code).toBe("payload.too_large");
    expect(client.authenticated).toBe(false);
  });

  it("accepts client meta within limit", () => {
    const hub = createTestHub();
    const client = createTestClient(hub);

    const okMeta = "x".repeat(1024);
    hub.handler.dispatch(client, {
      header: {
        id: "m1",
        resource: "client",
        method: "hello",
        kind: "request",
      },
      payload: { versions: [1], client: { name: "Alice", meta: okMeta } },
    });

    expect(client.sent).toHaveLength(1);
    expect(client.sent[0].header.resource).toBe("client");
    expect(client.sent[0].header.method).toBe("welcome");
    expect(client.sent[0].header.kind).toBe("response");
    expect(client.sent[0].payload?.status).toBe("ok");
    expect(client.sent[0].payload?.version).toBe(1);
    // Advertises retained-topic support and no message history (§3.1, §8.4).
    expect(client.sent[0].payload?.topics).toEqual({ retain: true, history: null });
    expect(client.authenticated).toBe(true);
  });
});

describe("client.hello auth handshake (§3.4)", () => {
  const tokenEnvelope = (token: string) => ({ type: "token", token });

  it("accepts a correct token and registers the client", () => {
    const hub = createTestHub({ authenticator: new TokenAuthenticator("s3cret") });
    const client = createTestClient(hub);

    sendHello(hub, client, { auth: tokenEnvelope("s3cret") });

    expect(client.sent).toHaveLength(1);
    expect(client.sent[0].payload?.status).toBe("ok");
    expect(client.sent[0].payload?.clientId).toBeTruthy();
    expect(client.authenticated).toBe(true);
  });

  it("rejects missing credentials with auth.required and does not register", () => {
    const hub = createTestHub({ authenticator: new TokenAuthenticator("s3cret") });
    const client = createTestClient(hub);

    sendHello(hub, client, {});

    expect(client.sent).toHaveLength(1);
    expect(client.sent[0].payload?.status).toBe("error");
    expect(errorCode(client.sent[0])).toBe("auth.required");
    expect(client.authenticated).toBe(false);
  });

  it("rejects the none scheme with auth.required", () => {
    const hub = createTestHub({ authenticator: new TokenAuthenticator("s3cret") });
    const client = createTestClient(hub);

    sendHello(hub, client, { auth: { type: "none" } });

    expect(errorCode(client.sent[0])).toBe("auth.required");
    expect(client.authenticated).toBe(false);
  });

  it("rejects a wrong token with auth.failed", () => {
    const hub = createTestHub({ authenticator: new TokenAuthenticator("s3cret") });
    const client = createTestClient(hub);

    sendHello(hub, client, { auth: tokenEnvelope("wrong") });

    expect(client.sent[0].payload?.status).toBe("error");
    expect(errorCode(client.sent[0])).toBe("auth.failed");
    expect(client.authenticated).toBe(false);
  });

  it("advertises auth.required=true with a token authenticator", () => {
    const hub = createTestHub({ authenticator: new TokenAuthenticator("s3cret") });
    const client = createTestClient(hub);

    sendHello(hub, client, { auth: tokenEnvelope("s3cret") });

    expect(client.sent[0].payload?.auth).toEqual({ required: true });
  });

  it("advertises auth.required=false with the default authenticator", () => {
    const hub = createTestHub();
    const client = createTestClient(hub);

    sendHello(hub, client, {});

    expect(client.sent[0].payload?.status).toBe("ok");
    expect(client.sent[0].payload?.auth).toEqual({ required: false });
  });

  it("is unchanged for a server with no validator (backwards compatible)", () => {
    const hub = createTestHub({ authenticator: new AllowAllAuthenticator() });
    const client = createTestClient(hub);

    sendHello(hub, client, {});

    expect(client.sent).toHaveLength(1);
    expect(client.sent[0].payload?.status).toBe("ok");
    expect(client.authenticated).toBe(true);
  });

  describe("async authenticator", () => {
    it("accepts a correct token resolved on a Promise", async () => {
      const hub = createTestHub({
        authenticator: new AsyncTokenAuthenticator(new TokenAuthenticator("s3cret")),
      });
      const client = createTestClient(hub);

      sendHello(hub, client, { auth: tokenEnvelope("s3cret") });
      // Dispatch stays synchronous; the welcome goes out once the Promise settles.
      expect(client.sent).toHaveLength(0);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(client.sent).toHaveLength(1);
      expect(client.sent[0].payload?.status).toBe("ok");
      expect(client.authenticated).toBe(true);
    });

    it("rejects a wrong token resolved on a Promise", async () => {
      const hub = createTestHub({
        authenticator: new AsyncTokenAuthenticator(new TokenAuthenticator("s3cret")),
      });
      const client = createTestClient(hub);

      sendHello(hub, client, { auth: tokenEnvelope("wrong") });
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(errorCode(client.sent[0])).toBe("auth.failed");
      expect(client.authenticated).toBe(false);
    });

    it("treats a rejected authenticator promise as auth.failed", async () => {
      const rejecting: Authenticator = {
        required: true,
        authenticate: () => Promise.reject(new Error("backend down")),
      };
      const hub = createTestHub({ authenticator: rejecting });
      const client = createTestClient(hub);

      sendHello(hub, client, { auth: { type: "token", token: "s3cret" } });
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(errorCode(client.sent[0])).toBe("auth.failed");
      expect(client.authenticated).toBe(false);
    });
  });
});
