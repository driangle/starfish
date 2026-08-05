import { describe, it, expectTypeOf } from "vitest";
import type { ClientIdentity, ClientInfo, JoinOptions } from "./types.js";
import type { PoolMember, PoolMatchedEvent } from "./pool-types.js";

// Type-level regression guard for finding H1: participant identity is a single
// coherent model. `ClientIdentity` is the shared base; `JoinOptions` and
// `ClientInfo` extend it, and `PoolMember` is compatible — so a peer obtained
// via a pool match is usable against `peers$`/`ClientInfo` with no manual field
// reconciliation. These fail to compile if the model drifts back apart.
describe("participant identity is one coherent model (H1)", () => {
  it("session-plane descriptors extend the shared ClientIdentity base", () => {
    expectTypeOf<JoinOptions>().toMatchTypeOf<ClientIdentity>();
    expectTypeOf<ClientInfo>().toMatchTypeOf<ClientIdentity>();
  });

  it("a pool member is compatible with the identity base and a session ClientInfo", () => {
    expectTypeOf<PoolMember>().toMatchTypeOf<ClientIdentity>();
    // The crux of H1: a matched peer flows into ClientInfo positions unchanged.
    expectTypeOf<PoolMember>().toMatchTypeOf<ClientInfo>();
  });

  it("PoolMatchedEvent.peers is directly usable as a ClientInfo list", () => {
    expectTypeOf<PoolMatchedEvent["peers"][number]>().toMatchTypeOf<ClientInfo>();
  });

  it("metadata is the single `meta` field, never `attributes`", () => {
    expectTypeOf<PoolMember["meta"]>().toEqualTypeOf<Record<string, unknown> | undefined>();
    // @ts-expect-error — `attributes` was renamed to `meta`; it no longer exists.
    expectTypeOf<PoolMember["attributes"]>();
  });
});
