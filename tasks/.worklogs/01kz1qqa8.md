## 2026-08-03T18:35:45Z

Started implementation of scheduled-delivery header preservation in the
Python server.

**Approach:** Mirror the TypeScript server by extending the typed wire header
and raw-frame validation, then conditionally copy `execAt` into direct message,
session broadcast, and topic message delivery headers. Add focused validation
and round-trip tests while preserving the shape of unscheduled frames.

## 2026-08-03T18:36:56Z

Completed scheduled-delivery header preservation.

**Completed:**

- [x] Added `execAt` to the Python typed wire header.
- [x] Preserved it through direct message, session broadcast, and topic
      publish delivery without adding it to unscheduled frames.
- [x] Rejected non-numeric wire values, including booleans, with
      `protocol.invalid_frame`.
- [x] Added validation and round-trip tests.
- [x] Passed Ruff and all 146 Python server tests.

The optional four-timestamp clock-sync enhancement was left out because it is
not required for header preservation or the acceptance criteria.
