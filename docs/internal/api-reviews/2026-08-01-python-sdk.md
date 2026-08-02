# Python SDK — Public API Review

_Task: `01kxnr7q7` · Reviewed: 2026-08-01 · Scope: the 44 names exported from `starfish/__init__.py`_

> **Point-in-time review.** `file:line` references reflect the source as of
> 2026-08-01 and may have since drifted — locate current code by symbol name.

Internal-only review (excluded from the public docs build via `srcExclude:
["internal/**"]`). The public API of `sdks/python/starfish/` was inventoried and
reviewed against PEP 8 / PEP 484, Pythonic idioms, and consistency with the
TypeScript SDK.

## Summary

The public surface is coherent, fully type-hinted (via `from __future__ import
annotations` everywhere), and the media plane is exemplary — richly docstringed,
Protocol-seamed, and cross-referenced to the spec. The main gaps are in three
areas:

1. **Error model** — no common exception base, a misleadingly-named `StarfishError`
   dataclass, and a **dead / unreachable `ConflictError`** that is nonetheless a
   documented public export.
2. **Consistency** — the flat `client.*` method surface mixes "return the subsystem"
   with "return a stream" semantics, and several names/types drift from the
   TypeScript SDK.
3. **Packaging & docs** — the `py.typed` marker is missing despite `Typing :: Typed`
   being advertised, and the primary entrypoint (`StarfishClient` methods, core
   `types.py` dataclasses) is largely undocstringed.

Severity legend: **[critical]** breaks the public contract · **[improvement]**
worth doing before 1.0 · **[nit]** polish.

---

## Public export inventory (44 names)

| Group | Exports |
|---|---|
| Client | `StarfishClient`, `StarfishClientOptions`, `ClientIdentity`, `ClientInfo`, `AuthOptions`, `ReconnectOptions`, `ConnectionState` |
| Session | `Session`, `JoinOptions` |
| Data | `Data`, `DataOp`, `DataResult`, `SaveOptions`, `ConflictError` |
| Pool | `Pool`, `PoolEnterOptions`, `PoolPolicyEnterOptions`, `PoolEnteredResult`, `PoolMatchResult`, `PoolMember` |
| Messaging / Topics / Presence | `Messaging`, `Topics`, `Presence` |
| Media | `Media`, `Publication`, `RemoteStream`, `ShareOptions` |
| RTC | `RTCOptions`, `RTCPeerInfo`, `RTCPeerState` |
| Reactive | `Observable`, `EventStream`, `Unsubscribe` |
| Protocol/types | `StarfishFrame`, `StarfishHeader`, `StarfishError`, `DeliveryOptions`, `HeaderOptions`, `EventFilter`, `ServerErrorCode`, `frame_to_dict`, `frame_from_dict` |
| Errors | `StarfishRequestError` |
| Misc | `Clock` |

The set is intentional and minimal; internal modules (`connection`, `rtc`,
`transport`, `heartbeat`, `pending`'s `PendingRequests`, `id`,
`media_topic_registrar`) are correctly kept out of `__all__`.

---

## Critical

### C1 — `ConflictError` is unreachable; conflicts actually raise `StarfishRequestError`
`data.py:78-120` (`save`) and `122-148` (`get`) call `Connection.send_and_wait`,
which returns `await future` from `PendingRequests` (`pending.py:29-73`).
`resolve()` already sets a `StarfishRequestError` on the future for **any**
response with `status == "error"`. Therefore:

- The `if resp_payload.get("status") == "error"` blocks in `save`/`get` are **dead
  code** — the future has already raised before those lines run.
- `ConflictError` — a name in `__all__` — **can never be raised**. A consumer who
  writes `except ConflictError:` to handle optimistic-concurrency conflicts will
  silently never catch them; conflicts arrive as `StarfishRequestError(code="data.conflict")`.

**Fix:** pick one path. Either (a) delete `ConflictError` and the dead branches and
document that conflicts surface as `StarfishRequestError` with `code == "data.conflict"`;
or (b) have `save()` catch `StarfishRequestError`, and re-raise `ConflictError` when
`code == "data.conflict"` (populating `current_version` from `details`). Given the
project's "no back-compat needed" status, (a) is the simpler, honest surface.

### C2 — `StarfishError` is a dataclass, not the base exception (and diverges from TS)
`types.py:58` defines `StarfishError` as a plain `@dataclass`, not an `Exception`.
The name strongly implies "the base SDK error," and the **TypeScript SDK exports
`StarfishError` as the thrown error class** (`src/index.ts:2`). A Python consumer
who writes `except StarfishError:` gets a `TypeError` (catching a non-exception).
This is both a footgun and a cross-SDK inconsistency.

**Fix:** rename the dataclass to `StarfishErrorInfo` (or `ErrorInfo`) and introduce a
real `class StarfishError(Exception)` as the base of the exception hierarchy (see I1).

---

## Improvements

### I1 — No exception hierarchy
The SDK raises five unrelated types with no common base:
`StarfishRequestError(Exception)`, `ConflictError(Exception)`, and bare
`RuntimeError` / `ValueError` / `TimeoutError`. There is no way to `except <Base>:`
for "any Starfish error." The task explicitly calls for a custom-exception hierarchy.

**Fix:** root everything at a `StarfishError(Exception)` base (from C2):
`StarfishRequestError(StarfishError)`, plus typed client-side errors for the guard
clauses in I2.

### I2 — Predictable guard conditions raise bare `RuntimeError`
The same message, `"Not in a session. Call join() first."`, is raised as a bare
`RuntimeError` from four modules (`data.py:153`, `messaging.py:82`, `presence.py:74`,
`topics.py:135`); `connection.py:105` raises `RuntimeError("Not connected")`; and
`client.py:145` raises `RuntimeError("RTC is not enabled…")`. These are expected,
catchable states, not programming bugs.

**Fix:** give them typed exceptions (e.g. `NotInSessionError`, `NotConnectedError`,
`RTCNotEnabledError`) under the `StarfishError` base, and centralize the shared
`_require_session()` helper (currently duplicated verbatim across four files).

### I3 — `client.*` surface mixes "subsystem" and "stream" semantics
On `StarfishClient`, property access is inconsistent about what it returns:
- `client.session` → the `Session` **object** (`client.py:98`)
- `client.media` → the `Media` **object** (`client.py:168`)
- `client.presence` → an `Observable[...]` **stream**, *not* the `Presence` object
  (`client.py:204`)
- `client.clients` / `client.peers` / `client.connection_state` → streams

So `presence` means something categorically different from `session`/`media`.
Meanwhile pool actions are a flat verb soup (`pool_enter`, `pool_leave`,
`pool_claim`, `pool_accept`, `pool_reject`, `pool_assign`, `pool_members`,
`pool_matched`) with no `client.pool` accessor at all, and presence is split into
`presence_set` + `presence_set_async`.

**Fix:** choose one model and apply it uniformly — either sub-objects
(`client.pool.enter()`, `client.presence.set()`, `client.presence.stream`) matching
the TS grouping, or flat verbs everywhere — but don't have `presence` mean the
stream while `session` means the object.

### I4 — Returned `Observable`s are writable (no read-only view)
`client.clients`, `client.peers`, `client.connection_state`, `client.presence`,
`pool_members(...)` all return `Observable[T]`, whose `.set()` is public
(`emitter.py:20`). A consumer can call `client.clients.set([])` and corrupt SDK
state. The TypeScript SDK deliberately exports a `ReadonlyObservable` type for
exactly these return positions (`src/index.ts:48`).

**Fix:** return a read-only protocol (`ReadonlyObservable` with `value` +
`subscribe`, no `set`) from public accessors; keep `Observable` for internal writers.

### I5 — `Presence.set` sync fire-and-forget is a footgun
`presence.py:22-39` does an inline `import asyncio` and
`asyncio.ensure_future(self._connection.send(frame))` — fire-and-forget that
requires a running loop and **silently drops send errors** (they land on an
un-awaited task). It is exposed on the client as `presence_set` alongside the
`async presence_set_async`.

**Fix:** prefer a single `async` method; if a sync convenience is kept, move the
`import asyncio` to module top and document that errors are not surfaced. (This
matches the known project gotcha about fire-and-forget errors needing `client.on()`.)

### I6 — Untyped `str` where a `Literal` belongs
- `PoolEnterOptions.mode: str = "auto"` and `PoolEnteredResult.mode: str`
  (`pool.py:21,55`) — the TS SDK constrains this with a `PoolMode` literal union.
  Use `Literal[...]` for the known modes.
- `PoolEnterOptions.role` / responses use free `str` where a role type may exist
  (TS has `PoolRole`).
- `StarfishClient.get(key, scope="session")` types `scope: str` and then needs
  `# type: ignore[arg-type]` (`client.py:225-226`) to call `Data.get`, which
  correctly types `scope: Literal["self","session"]`. Propagate the `Literal` to the
  client method and drop the ignore.

### I7 — Stringly-typed media event names silently mis-subscribe
`Media.on(event: str, ...)` / `MediaReceiver.on(event: str, ...)`
(`media.py:60`, `media_receiver.py:44-48`) branch `if event == "stream"` else fall
through to the **ended** stream. A typo like `on("stremaded", cb)` silently
subscribes to `streamended` instead of erroring.

**Fix:** type `event: Literal["stream", "streamended"]` and raise on any other value.

### I8 — `Any` / widened types leak where a concrete type exists
- `client.presence -> Observable[dict[Any, Any]]` (`client.py:204`) but the source
  `Presence.presence` is `Observable[dict[str, Any]]` (`presence.py:20`). The client
  needlessly widens the key type to `Any`.
- `StarfishClient.get_peer_connection -> Any` (`client.py:161`) vs
  `Media.get_peer_connection -> object | None` (`media.py:64`) — same concept, two
  return types. Align on `object | None`.

### I9 — Docstring coverage is uneven
The media/RTC modules are excellently documented, but the **primary entrypoint is
not**: most `StarfishClient` methods (`connect`, `join`, `leave`, `subscribe`,
`publish`, `send`, `broadcast`, `save`, `get`, `pool_*`) have no docstrings, and the
core `types.py` dataclasses (`DeliveryOptions`, `HeaderOptions`, `StarfishHeader`,
`ReconnectOptions`, `AuthOptions`, `EventFilter`) are undocumented. `Session`,
`Data`, `Messaging`, `Topics` public methods are also bare.

**Fix:** docstring the `StarfishClient` public methods and the exported dataclasses;
these are what users read first.

### I10 — `py.typed` marker missing despite advertising typed support
`pyproject.toml` sets the `Typing :: Typed` classifier, but there is no
`starfish/py.typed` file. Per PEP 561, downstream mypy/pyright will **ignore** the
SDK's inline annotations without it — the entire type surface is invisible to
consumers.

**Fix:** add an empty `starfish/py.typed` and ensure hatchling includes it in the wheel.

---

## Nits

- **N1** — `from_` as a **positional** public param reads awkwardly at call sites:
  `pool_accept(pool, from_)`, `pool_reject(pool, from_)` (`client.py:241,244`;
  `pool.py:170,182`). Consider `sender` / `from_peer` for the public method params
  (the wire/`StarfishHeader.from_` mapping can stay internal).
- **N2** — Parameter/field names shadow builtins: `filter` (`EventFilter`,
  `client.events(filter=…)`, `PoolEnterOptions.filter`), `type` (`AuthOptions.type`,
  `SessionDescription.type`). Linters flag these; harmless but worth a pass.
- **N3** — Cryptic single/double-letter public fields: `StarfishHeader.v`,
  `StarfishHeader.ts` (`types.py:91-92`). Serialization already maps names, so
  `version` / `timestamp` would read better in the public dataclass.
- **N4** — `Observable.subscribe(callback: Callable)` / `EventStream.subscribe`
  use bare `Callable` (`emitter.py:28,48`), dropping the `Callable[[T], None]`
  signature and weakening type inference for subscribers.
- **N5** — Pool result naming drifts from TS: Python `PoolMatchResult` /
  `PoolEnteredResult` vs TS `PoolMatchedEvent` (and TS exports no `PoolEnteredResult`).
  Align names across SDKs.
- **N6** — `Media.get_peer_connection` reaches through privates
  (`self._publisher._rtc...`, `media.py:66`); expose via a `MediaPublisher` method
  or hold the `rtc` ref on the facade.
- **N7** — Broad `except Exception: pass` in `Publication.set_enabled`
  (`media_publisher.py:71-77`) and `_wire_ended` (`media_receiver.py:132-135`);
  documented, but silent.

---

## Acceptance criteria status

- ✅ All 44 public exports catalogued and reviewed (inventory table above).
- ✅ Written summary of issues + recommendations (this document).
- ✅ Each issue categorized by severity (critical / improvement / nit).

## Suggested remediation order

1. **C1 + C2 + I1 + I2** — land the error model together (base `StarfishError`
   exception, rename dataclass, kill/repurpose `ConflictError`, typed guards). One
   cohesive change touching the whole error surface.
2. **I10** — add `py.typed` (trivial, high leverage).
3. **I6 + I8** — tighten `Literal`/concrete types, drop the `# type: ignore`s.
4. **I3 + I4 + I5** — the `client.*` surface consistency pass (larger design call).
5. **I9** — docstring the entrypoint.
6. Nits as cleanup.
