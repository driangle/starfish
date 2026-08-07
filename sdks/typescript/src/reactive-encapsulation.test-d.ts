import { describe, it, expectTypeOf } from "vitest";
import type { Observable, ReadonlyObservable } from "./emitter.js";
import type { StarfishClient } from "./client.js";
import type { Media } from "./media.js";
import type { Pool } from "./pool.js";
import type { Presence } from "./presence.js";
import type { ConnectionState, ClientInfo, RTCPeerInfo, RemoteStream } from "./types.js";
import type { PoolMember } from "./pool-types.js";

// Type-level regression guard for finding H3: public reactive state must be the
// read-only `ReadonlyObservable` view, never the writable `Observable`. These use
// `toEqualTypeOf`, which fails to compile if a getter leaks `Observable` again
// (the two types differ by the `set` method); `vitest run` reports the failure.
describe("public reactive views are read-only (H3)", () => {
  it("a writable Observable is still assignable to the read-only view", () => {
    expectTypeOf<Observable<number>>().toMatchTypeOf<ReadonlyObservable<number>>();
  });

  it("StarfishClient state getters expose the read-only view", () => {
    expectTypeOf<StarfishClient["connectionState$"]>().toEqualTypeOf<
      ReadonlyObservable<ConnectionState>
    >();
    expectTypeOf<StarfishClient["clients$"]>().toEqualTypeOf<ReadonlyObservable<ClientInfo[]>>();
    expectTypeOf<StarfishClient["peers$"]>().toEqualTypeOf<ReadonlyObservable<ClientInfo[]>>();
    expectTypeOf<StarfishClient["presence$"]>().toEqualTypeOf<
      ReadonlyObservable<Map<string, unknown>>
    >();
    expectTypeOf<StarfishClient["rtcPeers$"]>().toEqualTypeOf<ReadonlyObservable<
      RTCPeerInfo[]
    > | null>();
  });

  it("Pool.members$, Presence.presence$, and Media.remote$ expose the read-only view", () => {
    expectTypeOf<Pool["members$"]>().toEqualTypeOf<ReadonlyObservable<PoolMember[]>>();
    expectTypeOf<Presence["presence$"]>().toEqualTypeOf<ReadonlyObservable<Map<string, unknown>>>();
    expectTypeOf<Media["remote$"]>().toEqualTypeOf<ReadonlyObservable<RemoteStream[]>>();
  });
});
