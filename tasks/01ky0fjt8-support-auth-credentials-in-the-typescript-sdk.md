---
id: "01ky0fjt8"
phase: mvp
title: "Support auth credentials in the TypeScript SDK"
status: completed
priority: medium
dependencies: ["01kxh8eby"]
tags: ["auth", "security", "ts-sdk"]
touches: ["sdk/typescript"]
created_at: 2026-07-20
completed_at: 2026-08-04
---

# Support auth credentials in the TypeScript SDK

## Objective

Ensure the TypeScript SDK (`sdks/typescript/`) supports the auth handshake from
protocol spec `protocol/spec/starfish-v0.1.md` §3.4: send credentials in
`client.hello` and surface `auth.required`/`auth.failed` rejections clearly.

## Tasks

- [x] Confirmed `auth` is sent in `buildHelloPayload` (now in `hello-payload.ts`, defaults to `{ type: "none" }`); broadened the `auth` option type in `types.ts` to `{ type: string; token?: string } & Record<string, unknown>` so custom-scheme fields (e.g. `secret`) travel alongside `token`.
- [x] Verified a welcome-error frame rejects `connect()`: `doHandshake` → `sendAndWait` (pending) maps `status === "error"` to `StarfishError(error.code)` (`pending.ts`). Tests assert the surfaced `auth.required`/`auth.failed` codes.
- [x] Tests in `connection.test.ts`: valid token connects (and the auth envelope appears in the hello); no credentials → rejects `auth.required`; wrong token → rejects `auth.failed`; arbitrary scheme fields carried through.

## Acceptance Criteria

- A client can pass an auth token and connect to an auth-required server; a missing/invalid token throws with the correct `auth.*` code.
- `npm run check && npm run lint && npm run format:check && npm run test` pass in `sdks/typescript/`.
