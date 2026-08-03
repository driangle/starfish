## 2026-08-03T18:11:30Z

Started implementation of scheduled-delivery header preservation in the
TypeScript server.

**Approach:** Extend the shared header type and wire-level validation, then
copy `execAt` only when present into the three freshly constructed delivery
headers. Add focused validation and round-trip tests without changing
unscheduled frame shapes.

## 2026-08-03T18:15:21Z

Completed scheduled-delivery header preservation.

**Completed:**

- [x] Added `execAt` to the TypeScript server frame header type.
- [x] Preserved it through direct message, session broadcast, and topic
      publish delivery.
- [x] Rejected non-numeric wire values with `protocol.invalid_frame`.
- [x] Added validation and round-trip unit coverage.
- [x] Passed `npm run check`, `npm run lint`, and all 294 tests.

The optional four-timestamp clock-sync enhancement was left out because it is
not required for header preservation or the acceptance criteria.
