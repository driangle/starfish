import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { StarfishServer } from "./starfish_server.js";
import { defaultConfig } from "./config.js";

const MGMT_KEY = "test-mgmt-key";

describe("control-plane /admin/projects", () => {
  let server: StarfishServer;
  let base: string;

  beforeEach(async () => {
    const config = defaultConfig();
    config.port = 0; // ephemeral
    config.managementKey = MGMT_KEY;
    server = new StarfishServer(config);
    await server.start();
    base = `http://127.0.0.1:${server.address()?.port}`;
  });

  afterEach(async () => {
    await server.shutdown();
  });

  function admin(
    path: string,
    init: RequestInit = {},
    key: string | null = MGMT_KEY,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(init.headers as Record<string, string>),
    };
    if (key !== null) headers.Authorization = `Bearer ${key}`;
    return fetch(`${base}${path}`, { ...init, headers });
  }

  it("rejects requests without a valid management key", async () => {
    expect((await admin("/admin/projects", {}, null)).status).toBe(401);
    expect((await admin("/admin/projects", {}, "wrong")).status).toBe(401);
  });

  it("creates a project and returns 201", async () => {
    const res = await admin("/admin/projects", {
      method: "POST",
      body: JSON.stringify({
        id: "studio-42",
        displayName: "Studio 42",
        policies: [{ name: "duos", mode: "auto", groupSize: 2, default: true }],
      }),
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({
      id: "studio-42",
      displayName: "Studio 42",
      lockdown: false,
      keys: [],
    });
    expect(body.policies).toHaveLength(1);
  });

  it('rejects the reserved "default" id with 400', async () => {
    const res = await admin("/admin/projects", {
      method: "POST",
      body: JSON.stringify({ id: "default" }),
    });
    expect(res.status).toBe(400);
  });

  it("returns 409 on a duplicate id", async () => {
    await admin("/admin/projects", { method: "POST", body: JSON.stringify({ id: "dup" }) });
    const res = await admin("/admin/projects", {
      method: "POST",
      body: JSON.stringify({ id: "dup" }),
    });
    expect(res.status).toBe(409);
  });

  it("reads, lists, updates, and deletes projects", async () => {
    await admin("/admin/projects", { method: "POST", body: JSON.stringify({ id: "studio-42" }) });

    const read = await admin("/admin/projects/studio-42");
    expect(read.status).toBe(200);
    expect((await read.json()).id).toBe("studio-42");

    const list = await admin("/admin/projects");
    expect(list.status).toBe(200);
    expect((await list.json()).map((p: { id: string }) => p.id)).toContain("studio-42");

    const patched = await admin("/admin/projects/studio-42", {
      method: "PATCH",
      body: JSON.stringify({ lockdown: true }),
    });
    expect(patched.status).toBe(200);
    expect((await patched.json()).lockdown).toBe(true);

    const del = await admin("/admin/projects/studio-42", { method: "DELETE" });
    expect(del.status).toBe(204);
    expect((await admin("/admin/projects/studio-42")).status).toBe(404);
  });

  it("returns 404 for unknown ids on read/patch/delete", async () => {
    expect((await admin("/admin/projects/missing")).status).toBe(404);
    expect((await admin("/admin/projects/missing", { method: "PATCH", body: "{}" })).status).toBe(
      404,
    );
    expect((await admin("/admin/projects/missing", { method: "DELETE" })).status).toBe(404);
  });

  it("returns 400 for a body without an id", async () => {
    const res = await admin("/admin/projects", {
      method: "POST",
      body: JSON.stringify({ displayName: "x" }),
    });
    expect(res.status).toBe(400);
  });
});

describe("control-plane disabled without a management key", () => {
  it("returns 404 for /admin when no management key is configured", async () => {
    const config = defaultConfig();
    config.port = 0;
    const server = new StarfishServer(config);
    await server.start();
    try {
      const res = await fetch(`http://127.0.0.1:${server.address()?.port}/admin/projects`);
      expect(res.status).toBe(404);
    } finally {
      await server.shutdown();
    }
  });
});
