---
id: "01kyvh0we"
title: "Introduce Project control-plane concept in the protocol spec"
status: completed
priority: high
type: feature
dependencies: []
tags: ["protocol", "breaking-change", "control-plane", "matchmaking"]
touches: ["protocol"]
created_at: 2026-07-31
completed_at: 2026-07-31
---

# Introduce Project control-plane concept in the protocol spec

## Objective

Introduce a **Project** as a first-class, pre-declared concept in the Starfish
protocol, giving the protocol its first **control plane** (out-of-band
provisioning) alongside the existing realtime **data plane** (WebSocket).

Today everything is created on the fly by clients over the WebSocket: a
namespace is implicit and configless (§3.5), and *clients themselves* mint
sessions and pools with client-chosen names and config via `create: true`
(§6.2, §7.3). That is convenient for local dev but wrong for production — any
client can invent `groupSize`, pool modes, or junk rooms, and there is no place
for a developer to declare policy ahead of time.

A **Project** fixes this by being a **durable, developer-declared configuration
object**, provisioned ahead of time through a management API, that owns policy —
chiefly **matchmaking policy**. Clients then "join the project" and the server
routes them into the right ephemeral session per the declared policy, so the
**client no longer performs matchmaking itself**.

This mirrors the industry-standard control-plane / data-plane split (Ably,
Pusher, PubNub, LiveKit: provision an app/project → get keys → declare rules
server-side → clients join a room by name).

**Scope of THIS task: the protocol spec only.** Update
`protocol/spec/starfish-v0.1.md` **in place** (no version bump — nothing is
released yet and breaking changes are fine, per `CLAUDE.md`). Do **not** touch
SDKs, servers, adapters, or bridges here — those are separate follow-up tasks,
one per project (see "Follow-up tasks" below), created after this spec lands.

All design decisions below are **already made** — implement them as specified;
do not re-open them. Where an exact JSON field name or wording is unstated,
choose the option most consistent with the surrounding spec and the decisions
here.

---

## Design decisions (all locked)

### D1 — Fold `namespace` into `Project`

`namespace` and `Project` are **one concept**, not two layers. Rename the
existing "namespace" isolation scope to **Project** throughout the spec. A
Project *is* the isolation scope **plus** its declared configuration.

- The handshake field `client.hello.payload.namespace` → **`project`**, and the
  `server.welcome` echo `namespace` → **`project`**. Same resolution rules as
  today's namespace (§3.5.1): declared once at handshake, connection-scoped,
  never a per-frame field, opaque string (recommended max 128 chars).
- The reserved value `"default"` is retained (implicit Project used when none is
  supplied) — see D2.
- Isolation guarantees (§3.5.3) are unchanged: every session, pool, topic, and
  data-store lookup resolves within the connection's effective **Project**; a
  client MUST NOT observe or address anything in another Project.
- Rename §3.5 "Namespaces" → "Projects" (keep it where it is; it is the natural
  home). Update the glossary and **every** "namespace" reference across the spec
  (grep the whole file — §3.4.6, §7.9 step 4, error table, etc.).
- Rename error `namespace.forbidden` → **`project.forbidden`**.

### D2 — Two operating modes per Project (preserve zero-config local dev)

A Project reference resolves into one of two modes. This preserves the "it just
works locally with no setup" property (§3.5.2) as a **progressive**, opt-in
production layer.

- **Implicit (undeclared)** — a Project id referenced by a client but **never
  provisioned** via the control-plane API behaves **exactly like today's
  namespace**: permissive. Clients MAY `create: true` sessions (§6.2) and pools
  (§7.3) with client-chosen names and config. The reserved `"default"` Project
  is **always** implicit and can never be provisioned. This is the local-dev /
  single-tenant-trusted path and is fully backward compatible with current
  behavior.
- **Declared (provisioned)** — a Project **created via the control-plane API**
  (D3) carries declared config: matchmaking **policies** (D5) and a `lockdown`
  flag (D4). Its declared policies become joinable by name (D6). By default a
  declared Project still permits ad-hoc `create: true` (additive, non-breaking)
  **unless** `lockdown: true`.

The server decides mode by looking up the resolved Project id in its project
store: found → declared; not found → implicit.

### D3 — Control-plane provisioning API (HTTP REST)

Add a new top-level spec section: **"Control Plane (Project Provisioning API)"**.
This is a **separate HTTP(S) REST API**, distinct from the `wss://<server>/starfish`
data-plane endpoint. It is how developers declare Projects ahead of time.

Endpoints (base path `/admin`, HTTP(S)):

| Method | Path                   | Purpose                                    |
| ------ | ---------------------- | ------------------------------------------ |
| `POST` | `/admin/projects`      | Create a Project (body = Project config, D4). `409` if id exists. |
| `GET`  | `/admin/projects`      | List Projects.                             |
| `GET`  | `/admin/projects/:id`  | Read one Project. `404` if not found.      |
| `PATCH`| `/admin/projects/:id`  | Update config (policies, keys, lockdown, displayName). `404` if not found. |
| `DELETE`| `/admin/projects/:id` | Delete a Project. Existing live sessions/pools under it are unaffected until they drain. |

- **Auth:** the management API is guarded by a **management (admin) key**,
  presented as `Authorization: Bearer <mgmt-key>`. Like §3.4, the spec defines
  only the envelope and the requirement — it does **not** prescribe how the
  management key is issued or validated (server owns that). Missing/invalid key →
  `401`. Keep this consistent with §3.4's "server owns all validation logic"
  stance.
- **Bodies** are JSON: the Project config schema (D4). Define request/response
  examples for create + read, mirroring the JSON-example style used elsewhere in
  the spec.
- **Persistence note (new server requirement):** Project records are **durable**
  and outlive any session — unlike sessions/pools, which stay ephemeral. State
  the requirement that a server backing declared Projects MUST persist Project
  config, and that the store is **implementation-defined** (in-memory is
  acceptable for dev; a durable/pluggable store is expected for production).
  Sessions and pools minted under a Project remain ephemeral (die when empty),
  exactly as today.

### D4 — Project config schema

```json
{
  "id": "studio-42",
  "displayName": "Studio 42",
  "lockdown": false,
  "keys": [
    { "type": "shared-secret", "secret": "..." }
  ],
  "policies": [ /* MatchmakingPolicy objects, see D5 */ ]
}
```

| Field         | Description                                                                 |
| ------------- | --------------------------------------------------------------------------- |
| `id`          | The Project key clients declare at handshake as `project` (folds namespace). Opaque, ≤128 chars. Immutable after creation; `"default"` is reserved and cannot be created. |
| `displayName` | Human-readable label (optional).                                            |
| `lockdown`    | Default `false`. When `true`, clients in this Project MAY **only** use declared policies — ad-hoc `create: true` on sessions or pools is rejected with `project.lockdown`. When `false`, ad-hoc creation is still permitted (additive). |
| `keys`        | Optional credential bindings (§3.4 envelope shape) that resolve to this Project — the concrete realization of §3.4.6 ("the authenticator MAY derive or constrain the effective Project from the credential; minting one Project per key"). If a client's credential maps to a Project via `keys`, that binding is **authoritative** and overrides the client's declared `project`; a mismatch is rejected with `project.forbidden`. Spec defines the binding point, not the validation algorithm. |
| `policies`    | Zero or more named matchmaking policies (D5).                               |

Update §3.4.6 to reference Projects/`keys` as the concrete mechanism (it already
anticipates "minting one namespace per API key").

### D5 — MatchmakingPolicy schema (a pre-declared pool)

A policy is a **pre-declared pool**: it captures exactly the config that clients
used to pass on `pool/enter` (§7.3), so the runtime pool machinery (§7.3–§7.11)
is **entirely reused** — a policy just declares that config server-side ahead of
time.

```json
{
  "name": "duos",
  "mode": "auto",
  "groupSize": 2,
  "default": true,
  "filter": { "language": "@self" }
}
```

| Field       | Description                                                                     |
| ----------- | ------------------------------------------------------------------------------- |
| `name`      | Policy name, unique within the Project. This is what a client references to join. |
| `mode`      | Reuses §7.2 pool modes (`auto` \| `claim` \| `mutual` \| `propose` \| `delegated`). |
| `groupSize` | Reuses §7.10.                                                                   |
| `default`   | At most one policy per Project may set `default: true`. Used when a client requests a match without naming a policy (D6). |
| `filter`    | Optional server-side attribute filter template for `auto` mode (§7.4 semantics). |

When a policy is declared, the client references it **by name only** and
**cannot override** `mode`, `groupSize`, or `filter` — that is the whole point
(policy is server-owned).

### D6 — Client-facing "join the Project" flow

Decision (already settled): **"join project" always yields auto-style server
routing; interactive matchmaking stays an explicit, client-driven pool op.**

Reuse the existing pool primitive rather than adding a parallel one. Extend
`pool/enter` (§7.3) with a **`policy`** field that names a declared policy in
lieu of the client-supplied `create`/`mode`/`groupSize`/`filter`:

```json
{
  "header": { "resource": "pool", "method": "enter", "kind": "request", "id": "msg_100" },
  "payload": {
    "policy": "duos",
    "attributes": { "language": "en" }
  }
}
```

- If `policy` is **omitted**, the Project's `default` policy is used. If the
  Project declares no default and none is named → error **`pool.policy_required`**.
- If the named policy does not exist → error **`pool.policy_not_found`**.
- **`auto` policies:** the server matches per §7.4, mints a session, and sends
  `pool/matched` (§7.9) with the server-generated session name; the client then
  `session/join`s it (unchanged §7.9 semantics: matched members are not
  auto-joined at the protocol level). This is the "join a Project → land in a
  session, no client-side matchmaking" payoff.
- **Interactive policies** (`claim`/`mutual`/`propose`/`delegated`): entering by
  policy name is allowed, but the config is server-declared (client cannot set
  it). The existing interactive claim/propose/assign flow (§7.7–§7.8) then
  proceeds **unchanged**. This is the "supplement, not replace" outcome for
  interactive modes.
- In a **declared, non-lockdown** Project, the legacy `create: true` +
  client-supplied config form of `pool/enter` and `session/join` still works
  (additive). In a **lockdown** Project, those ad-hoc forms are rejected with
  `project.lockdown`; only `policy`-based entry is allowed.
- In an **implicit** Project, `policy` is meaningless (no declared policies);
  only the legacy client-config form works — behavior is exactly as today.

**Recommended SDK sugar (document as non-normative guidance; per-language method
naming is finalized in the follow-up per-project tasks):** a single
`starfish.join(project, { policy?, attributes? })` that connects (declaring the
Project), enters the named-or-default policy, and auto-joins the matched
session — realizing "clients join a Project, not a Session." Keep the wire
protocol above authoritative; SDK ergonomics are advisory here.

### D7 — New / renamed error codes (§20.2)

| Code                    | Resource  | Retry | Description                                         |
| ----------------------- | --------- | ----- | --------------------------------------------------- |
| `project.forbidden`     | `client`  | false | Requested Project not granted (renamed from `namespace.forbidden`). |
| `project.not_found`     | `client`  | false | Referenced Project not found where one is required (also the control-plane read `404`). |
| `project.lockdown`      | `client`  | false | Ad-hoc `create: true` attempted in a locked-down Project. |
| `pool.policy_not_found` | `pool`    | false | Referenced matchmaking policy is not declared on the Project. |
| `pool.policy_required`  | `pool`    | false | No policy named and the Project declares no default policy. |

Control-plane (HTTP) errors use standard status codes: `401` (bad/missing
management key), `404` (unknown project), `409` (duplicate project id on create).

---

## Tasks

- [x] **Glossary + core model (§2):** rename the "Namespace" glossary entry to
      **"Project"** and reword it as "durable, declared isolation scope that owns
      configuration (matchmaking policies, credential bindings)." Add glossary
      entries for **Matchmaking Policy** and **Control Plane**. Update the
      Session/Pool entries that say "scoped to a namespace" → "scoped to a
      Project."
- [x] **Rename namespace → project globally (D1):** update §3.5 title + body,
      the handshake `namespace` field in §3.1/§3.5.1 → `project`, the welcome
      echo, §3.5.1–§3.5.3, and every stray "namespace" reference (grep the whole
      file, incl. §3.4.6 and §7.9 step 4).
- [x] **Update §3.4.6 (D4/`keys`):** reframe "Relationship to namespaces" as
      "Relationship to Projects"; describe `keys` credential→Project binding as
      the concrete authoritative resolution point; keep `project.forbidden` on
      mismatch.
- [x] **Add "Operating modes" text (D2):** in §3.5 (Projects), specify implicit
      (undeclared, permissive, backward-compatible; `"default"` always implicit)
      vs declared (provisioned, policy-bearing, optional lockdown). Make the
      zero-config local-dev guarantee explicit.
- [x] **Add new section "Control Plane (Project Provisioning API)" (D3):** REST
      endpoints table, management-key auth envelope (Bearer), JSON request/response
      examples for create + read, and the durability/persistence requirement +
      implementation-defined-store note. Contrast with the WS data plane.
- [x] **Add Project config schema (D4)** and **MatchmakingPolicy schema (D5)** as
      documented JSON with field tables, in the new control-plane section.
- [x] **Extend `pool/enter` (§7.3) with `policy` (D6):** add the `policy` field
      to the field table + an example; specify default-policy resolution,
      `pool.policy_required` / `pool.policy_not_found`, and that
      `mode`/`groupSize`/`filter` are ignored/forbidden when `policy` is used.
      Cross-reference §7.9 for the auto-match → session-join flow and §7.7–§7.8
      for interactive modes proceeding unchanged.
- [x] **Add the "join the Project" narrative (D6):** a short subsection (near §7
      or §6) explaining that clients join a Project and are routed to an
      ephemeral session by policy; auto = server routing, interactive = explicit
      client-driven; note the recommended (non-normative) `starfish.join(project,
      …)` SDK sugar.
- [x] **Lockdown semantics (D2/D4):** state that `lockdown: true` rejects ad-hoc
      `create: true` on `session/join` (§6.2) and `pool/enter` (§7.3) with
      `project.lockdown`; non-lockdown declared Projects still allow ad-hoc
      creation (additive).
- [x] **Error codes (§20.2, D7):** rename `namespace.forbidden` →
      `project.forbidden`; add `project.not_found`, `project.lockdown`,
      `pool.policy_not_found`, `pool.policy_required`; document control-plane
      HTTP status codes (401/404/409).
- [x] **Consistency pass:** re-read the full spec after edits so Sessions (§6),
      Pools (§7), Match Result (§7.9 step 4 "belongs to the pool's namespace"),
      and RTC/media addressing all read coherently with Project-not-namespace and
      the policy flow. No orphaned "namespace" terms.
- [x] **Changelog / design note:** add a short note in the spec (changelog or an
      intro paragraph) recording that Project folds the former namespace concept,
      introduces the control plane, and that matchmaking policies are pre-declared
      pools — so future readers understand the model shift.

## Acceptance Criteria

- `protocol/spec/starfish-v0.1.md` defines **Project** as the folded isolation +
  configuration concept; there are **no remaining normative uses of "namespace"**
  (glossary, handshake fields, §3.4.6, §7.9, error table all updated). The
  handshake/welcome field is `project`.
- The spec documents both **implicit** (undeclared, permissive, backward-compatible;
  `"default"` reserved+implicit) and **declared** (provisioned) Project modes, and
  explicitly preserves the zero-config local-dev experience.
- A new **Control Plane (Project Provisioning API)** section specifies the HTTP
  REST endpoints (`/admin/projects` CRUD), the management-key Bearer auth envelope,
  the Project config schema (`id`, `displayName`, `lockdown`, `keys`, `policies`),
  and the MatchmakingPolicy schema (`name`, `mode`, `groupSize`, `default`,
  `filter`) — each with JSON examples and field tables.
- The spec states the **durability requirement** for Project records (persisted,
  implementation-defined store) and that sessions/pools remain ephemeral.
- `pool/enter` accepts a `policy` field that references a declared policy in lieu
  of client-supplied `mode`/`groupSize`/`filter`; default-policy resolution and
  the `pool.policy_required` / `pool.policy_not_found` errors are specified; the
  auto → `pool/matched` → `session/join` flow and the unchanged interactive-mode
  flow are both described.
- Lockdown semantics are specified: `lockdown: true` rejects ad-hoc `create: true`
  with `project.lockdown`; non-lockdown declared Projects still allow it.
- §20.2 error table includes `project.forbidden` (renamed), `project.not_found`,
  `project.lockdown`, `pool.policy_not_found`, `pool.policy_required`, plus the
  control-plane HTTP status codes.
- The spec reads coherently end-to-end (no contradictions between §3, §6, §7, and
  the new control-plane section), and `taskmd validate` passes.
- **No code changes** in this task — SDKs, servers, adapters, and bridges are
  untouched (they are follow-up tasks).

## Follow-up tasks (created AFTER this spec lands — one per project)

Once the spec is updated, refactor each implementation to the Project model
(fold namespace → project, add the control-plane provisioning API where the
component is a server, add policy-based `pool/enter`, lockdown enforcement, new
error codes). One task per project:

- **Servers** (add control-plane API + project store + policy enforcement):
  TypeScript, Python, Go, JVM.
- **SDKs** (rename namespace→project, `join(project, {policy})` sugar, new errors):
  TypeScript, Python, Go, Swift, JVM.
- **Adapters** (project/policy params replacing namespace + client-side matchmaking):
  p5.js, three.js, TouchDesigner.
- **Bridge** (signal bridge, Go): project-aware connector config.
- **Docs / examples:** update the VitePress docs site and example projects
  (including pool-matchmaking examples) to the Project + policy model.
