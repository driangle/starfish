## 2026-08-04T00:00:00Z

Added end-to-end integration coverage for synchronized scheduled delivery /
timed cues (§22.3). Split across the two harnesses that can each observe a
different half of the contract:

**Approach:**

- Protocol suite (`tests/integration/`) covers *server* behavior with raw
  WebSocket clients: it can see "forward immediately, preserve execAt, no
  buffering" but has no client clock to observe holding. New file
  `src/scheduled-delivery.test.ts` asserts: clock/sync answers with a
  serverTime; future-execAt topic publish + broadcast are forwarded well before
  execAt with execAt preserved; past-execAt is still forwarded. Added an
  `execAt` option to `publishFrame`/`broadcastFrame`/`directSendFrame` and an
  `execAt?: number` field on `StarfishHeader` (helpers/frames.ts, helpers/types.ts).
- SDK suite (`sdks/typescript/integration/`) covers *receiver-side scheduling*
  through the public SDK (TS = reference SDK). New file
  `scheduled-delivery.test.ts` drives Clock + ScheduledDelivery: two synced
  receivers surface a topic cue (and a broadcast cue) at `clock.now() ≈ execAt`
  (TOL 200ms) and within 150ms of each other; past-execAt fires on arrival;
  an unsynced receiver fires on arrival rather than buffering a far-future cue.

**Debugging note:** the SDK topic tests initially deadlocked. Root cause was a
test-helper bug, not the SDK: `armTopic` was `async` and `return`ed the
"surfaced" promise, so `await armTopic(...)` flattened/awaited that inner
promise and blocked until the message arrived — but the publish only happened
after that line. Fixed by returning `{ next }` (object wrapper) so the inner
promise isn't adopted by the async function.

**Cross-SDK coverage gap** (documented in the SDK test header): receiver-side
scheduling is verified end-to-end only for the TypeScript reference SDK. The
Python/Go/Swift/JVM SDKs share the same ScheduledDelivery/Clock logic and have
unit coverage, but no equivalent multi-client SDK integration test yet.

**Verification (all green):**

- `make test-typescript` and `make test-golang` — protocol suite 117/117 on
  both servers (the server contract is server-agnostic; both preserve execAt).
- `make test-sdk-typescript-typescript` and `-golang` — SDK scheduled-delivery
  4/4 on both servers; stable across repeated runs (topic/broadcast ~510ms hold,
  past/unsynced fire <10ms).
- tsc / eslint / prettier clean for both `tests/integration` and
  `sdks/typescript` (incl. integration tsconfig).

**Pre-existing, unrelated:** two `pool-errors.test.ts` "policy-based entry"
cases fail with "Session does not exist" — confirmed failing independent of
this task's changes (pool control-plane provisioning, untouched here).
