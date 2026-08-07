import { describe, it, expectTypeOf } from "vitest";
import type {
  StarfishClient,
  StarfishError,
  StarfishFrame,
  StateResult,
  StarfishErrorCode,
} from "./index.js";
import type { EventStream } from "./emitter.js";

// Type-level guards for the public-typing pass (findings M3, M11): inbound
// payloads are typeable via generics on the stream accessors, message inputs
// are `unknown` (not `any`), and error codes are a named union.
describe("public payload typing (M3)", () => {
  const client = null as unknown as StarfishClient;

  it("stream accessors carry the caller's payload type through the frame", () => {
    expectTypeOf(client.topics.topic$<{ x: number }>("t")).toEqualTypeOf<
      EventStream<StarfishFrame<{ x: number }>>
    >();
    expectTypeOf(client.messaging.messagesFrom$<{ y: string }>("peer")).toEqualTypeOf<
      EventStream<StarfishFrame<{ y: string }>>
    >();
    // A subscriber sees the typed payload, not `any`.
    client.topics.topic$<{ x: number }>("t").subscribe((frame) => {
      expectTypeOf(frame.payload).toEqualTypeOf<{ x: number } | undefined>();
    });
  });

  it("state reads are typeable via the StateResult generic", () => {
    expectTypeOf(
      client.state.get<number>({ key: "score", scope: "session" }),
    ).resolves.toEqualTypeOf<StateResult<number>>();
    expectTypeOf(client.state.keyChanges$<number>("score")).toEqualTypeOf<
      EventStream<StateResult<number>>
    >();
  });

  it("message inputs are unknown, not any", () => {
    expectTypeOf(client.topics.publish).parameter(1).toEqualTypeOf<unknown>();
    expectTypeOf(client.messaging.send).parameter(1).toEqualTypeOf<unknown>();
    expectTypeOf(client.messaging.broadcast).parameter(0).toEqualTypeOf<unknown>();
  });
});

describe("typed error code (M11)", () => {
  it("StarfishError.code is the StarfishErrorCode union", () => {
    expectTypeOf<StarfishError["code"]>().toEqualTypeOf<StarfishErrorCode>();
  });

  it("known client and server codes are assignable to the union", () => {
    expectTypeOf<"NO_SESSION">().toMatchTypeOf<StarfishErrorCode>();
    expectTypeOf<"state.conflict">().toMatchTypeOf<StarfishErrorCode>();
    // Forward-compat: an unknown server code is still a valid StarfishErrorCode.
    expectTypeOf<string>().toMatchTypeOf<StarfishErrorCode>();
  });
});
