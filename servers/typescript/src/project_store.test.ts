import { describe, it, expect, beforeEach } from "vitest";
import {
  InMemoryProjectStore,
  defaultPolicy,
  findPolicy,
  type ProjectStore,
} from "./project_store.js";

describe("InMemoryProjectStore", () => {
  let store: ProjectStore;

  beforeEach(() => {
    store = new InMemoryProjectStore();
  });

  it("creates a project and fills in defaults", () => {
    const result = store.create({ id: "studio-42" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project).toEqual({
      id: "studio-42",
      lockdown: false,
      keys: [],
      policies: [],
    });
  });

  it("preserves supplied config on create", () => {
    const result = store.create({
      id: "studio-42",
      displayName: "Studio 42",
      lockdown: true,
      keys: [{ type: "shared-secret", secret: "s3cr3t" }],
      policies: [{ name: "duos", mode: "auto", groupSize: 2, default: true }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.displayName).toBe("Studio 42");
    expect(result.project.lockdown).toBe(true);
    expect(result.project.policies).toHaveLength(1);
  });

  it('rejects the reserved "default" id', () => {
    const result = store.create({ id: "default" });
    expect(result).toEqual({ ok: false, reason: "reserved" });
    expect(store.get("default")).toBeUndefined();
  });

  it("rejects a duplicate id with conflict", () => {
    store.create({ id: "studio-42" });
    const result = store.create({ id: "studio-42" });
    expect(result).toEqual({ ok: false, reason: "conflict" });
  });

  it("reads and lists projects", () => {
    store.create({ id: "a" });
    store.create({ id: "b" });
    expect(store.get("a")?.id).toBe("a");
    expect(store.get("missing")).toBeUndefined();
    expect(
      store
        .list()
        .map((p) => p.id)
        .sort(),
    ).toEqual(["a", "b"]);
  });

  it("updates mutable fields but not the id", () => {
    store.create({ id: "studio-42", lockdown: false });
    const updated = store.update("studio-42", { lockdown: true, displayName: "Renamed" });
    expect(updated?.lockdown).toBe(true);
    expect(updated?.displayName).toBe("Renamed");
    expect(updated?.id).toBe("studio-42");
  });

  it("returns undefined when updating a missing project", () => {
    expect(store.update("nope", { lockdown: true })).toBeUndefined();
  });

  it("deletes projects", () => {
    store.create({ id: "studio-42" });
    expect(store.delete("studio-42")).toBe(true);
    expect(store.delete("studio-42")).toBe(false);
    expect(store.get("studio-42")).toBeUndefined();
  });

  describe("findByKey", () => {
    beforeEach(() => {
      store.create({
        id: "studio-42",
        keys: [{ type: "shared-secret", secret: "s3cr3t" }],
      });
    });

    it("resolves a project by a matching credential", () => {
      const found = store.findByKey({ type: "shared-secret", secret: "s3cr3t" });
      expect(found?.id).toBe("studio-42");
    });

    it("returns undefined for a non-matching credential", () => {
      expect(store.findByKey({ type: "shared-secret", secret: "wrong" })).toBeUndefined();
      expect(store.findByKey(undefined)).toBeUndefined();
    });
  });
});

describe("policy helpers", () => {
  const project = {
    id: "studio-42",
    lockdown: false,
    keys: [],
    policies: [
      { name: "duos", mode: "auto" as const, groupSize: 2, default: true },
      { name: "squads", mode: "auto" as const, groupSize: 4 },
    ],
  };

  it("finds the default policy", () => {
    expect(defaultPolicy(project)?.name).toBe("duos");
  });

  it("returns undefined when no default policy is declared", () => {
    expect(defaultPolicy({ ...project, policies: [project.policies[1]] })).toBeUndefined();
  });

  it("finds a policy by name", () => {
    expect(findPolicy(project, "squads")?.groupSize).toBe(4);
    expect(findPolicy(project, "missing")).toBeUndefined();
  });
});
