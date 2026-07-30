---
name: document-session
description: >-
  Document the features, flags, CLI commands, APIs, build/test targets, and
  conventions added or changed during a working session. Use this at the end of
  a session — or whenever the user says "document what we did", "update the
  docs", "wrap up", or asks whether some new feature/flag/endpoint got
  documented — to scan the session's code changes, map each user- or
  developer-facing addition to the right doc surface (per-project READMEs,
  CLAUDE.md files, the docs/ site), propose a plan, and apply the updates.
  Trigger it proactively after landing a feature even if the user doesn't
  explicitly ask, since undocumented features are the easiest thing to forget.
---

# Document Session

A feature isn't done when the code works — it's done when someone else can
discover and use it. This skill closes that gap: after a chunk of work, it finds
what changed, decides what deserves documentation, and updates the right places
to match the repo's existing voice.

The mode is **propose-then-apply**: surface the plan first so the user sees which
docs will change and why, then make the edits on approval.

## Workflow

### 1. Establish the delta — what actually changed

Build a concrete list of what this session added or changed. Draw on both:

- **The conversation** — the surest record of *this session's* intent and what
  was built. Start here.
- **Git, to ground and catch anything earlier** — run `git status` and
  `git diff` for uncommitted work, and `git log --oneline` plus
  `git diff <base>...HEAD` (usually against `main`) for commits made this
  session. Reconcile with the conversation so nothing slips through.

If the user scoped the request (e.g. "just document the `--label` flag" or "only
the bridge"), narrow to that. Otherwise cover the whole session.

### 2. Decide what needs documenting

Documentation describes a **contract** — what a user or a future developer relies
on. Include a change when it adds or alters one of these:

- CLI commands, subcommands, flags, or environment variables
- Public/exported API (functions, types, endpoints), config options, schema
- A new module, package, service, script, or build/test target
- A new skill, workflow, or repo convention
- A behavioral change to something already documented

Leave out changes with no external contract: internal refactors, private
helpers, renames behind a stable interface, test-only changes. When unsure, ask:
*would someone be surprised this isn't written down?* If no, skip it — over-
documented trivia rots and drowns the signal.

### 3. Map each change to its documentation surface

For each thing worth documenting, find where it belongs. Don't guess the format
— **find the nearest analogous feature that's already documented and mirror how
it's presented** (same table, same section shape, same tone), so the docs read
as one voice rather than a patchwork.

Use locality *and* discoverability:

- **Nearest doc** — the README/CLAUDE.md closest to the changed code is almost
  always the primary home (e.g. a new bridge flag → `bridges/bridge/README.md`).
- **Discovery surfaces** — if it's a genuinely new top-level capability, also
  surface it where users look first: the root `README.md` structure table and
  the `docs/` site nav/index.
- **Conventions vs usage** — user-facing behavior goes in READMEs and `docs/`;
  developer conventions, gotchas, and "always do X here" rules go in the nearest
  `CLAUDE.md`.

See **Documentation surfaces in this repo** below for the concrete map.

### 4. Propose the plan

Present a compact table before editing anything:

| Change | Doc surface(s) | What to add / update | Why |
|--------|----------------|----------------------|-----|

Call out explicitly:
- **Gaps** — a change with no obvious doc home (propose a location).
- **Stale docs** — existing text this change contradicts (needs fixing, not just
  adding).
- **Deliberate skips** — changes you judged not worth documenting, so the user
  can overrule.

Get the user's OK (or their edits) before writing.

### 5. Apply the updates

Make the edits, matching the surrounding style exactly — heading depth, table
columns, code-fence languages, list style, terminology. Then:

- Keep it lean and at the right altitude: document the **contract and usage**,
  not the implementation. If how-it-works matters, link to the code, don't
  transcribe it.
- **Update in place, don't duplicate.** Extend the existing table/section a
  feature belongs in rather than appending a redundant one. Update any tables,
  tables of contents, or nav lists the docs maintain.
- Fix stale text you flagged, don't just paper over it with additions.

### 6. Verify and report

Re-check that every change from step 2 now has a doc reference (grep the docs for
the new flag/command/symbol). Report a short summary: what was documented and
where, plus anything deliberately deferred and why.

## Documentation surfaces in this repo

Starfish keeps docs in three kinds of places — know which is which:

- **Per-project `README.md`** — the primary home for a project's user-facing
  usage: `bridges/bridge/README.md`, `servers/golang/README.md`, each SDK and
  adapter README. New flags, commands, and usage examples go here first.
- **`CLAUDE.md` files** (root, and per-project like `bridges/bridge/CLAUDE.md`) —
  conventions, invariants, and guidance for future contributors/agents. Put
  "here's how we do X in this package" rules here, not usage.
- **`docs/` (VitePress site)** — the published documentation:
  `guide/` (concepts, configuration, quick-start), `cookbook/` (task recipes),
  `reference/`, `adapters/`, `scenarios/`, `internal/`. A new cross-cutting
  capability or concept usually warrants a page or a section here, wired into
  the relevant `index.md`/nav.
- **Root `README.md`** — the project-structure table and quick start; touch it
  only when a whole new top-level directory/capability lands.

There is **no CHANGELOG** — releases are handled separately, so don't create one.

## Principles

- **An undocumented feature effectively doesn't exist** for anyone who wasn't in
  the room. Docs are the delivery mechanism, not an afterthought.
- **Mirror the neighbours.** The strongest guide to how to document something is
  how the nearest similar thing is already documented.
- **Contract over implementation.** Write what users depend on; let the code
  speak for how it works.
- **Locality first, then discoverability.** Document nearest the change, and
  additionally surface truly new capabilities where users go looking.
- **Prune as you go.** If the change makes existing docs wrong, fixing them is
  part of the job.
