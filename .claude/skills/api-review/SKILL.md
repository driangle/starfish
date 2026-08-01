---
name: api-review
description: >-
  Produce an internal-only public-API review of a Starfish SDK, server, or
  adapter — inventory the public surface, evaluate it against that language's
  conventions (PEP 8/484, Swift API Design Guidelines, Effective Go, TS/JS
  idioms) and cross-SDK consistency, and write a severity-ranked findings report.
  Use this for any task tagged `api-review` (e.g. "evaluate the public API of the
  Swift SDK"), or whenever the user asks to review, audit, or critique a
  package's public API surface. It also covers where the report must live
  (docs/internal/api-reviews/), how it is named (by review date), and the
  follow-up remediation tasks to create.
---

# API Review

Produce an **internal-only** review of a package's public API: catalogue the
public surface, evaluate it against professional conventions, and record
severity-ranked findings that downstream remediation tasks can cite.

These reviews are internal engineering artifacts — they are **excluded from the
published docs site** (`docs/.vitepress/config.ts` sets
`srcExclude: ["internal/**"]`). Never place a review anywhere a consumer of the
package would see it (not in an SDK README, not in the package itself).

## Output location & naming (do not deviate)

- **Directory:** `docs/internal/api-reviews/`
- **Filename:** `YYYY-MM-DD-<target>.md`, where the date is **when the review is
  performed** and `<target>` names the package: `ts-sdk`, `python-sdk`,
  `go-sdk`, `swift-sdk`, `p5js-adapter`, `threejs-adapter`, etc.
  Example: `docs/internal/api-reviews/2026-08-01-python-sdk.md`.
- Use today's date (check the current date; do not guess). The date lives in both
  the filename and the header line so the two always agree.

## Report structure

Mirror the existing reviews in `docs/internal/api-reviews/` for tone and shape.
Every review has:

1. **Title + header line** — exactly this format:

   ```markdown
   # <Package> — Public API Review

   _Task: `<task-id>` · Reviewed: <YYYY-MM-DD> · Scope: <what was reviewed>_
   ```

   State that it is internal-only and note the `srcExclude` fact once.

2. **Summary** — the headline count and the 2–3 highest-leverage themes. Lead
   with what matters, not a restatement of the method.

3. **Public export inventory** — a table of every public symbol, grouped
   logically (Client, Session, Data, Pool, Media, types, errors, …). This is the
   evidence that the surface was fully catalogued (an acceptance criterion).

4. **Findings, grouped by severity**, each with a **stable ID** so remediation
   tasks can cite it:
   - **[critical]** `C1, C2, …` — breaks the public contract (unreachable/wrong
     API, a thrown type that can't be caught, a documented export that never
     fires).
   - **[improvement]** `I1, I2, …` — worth doing before 1.0 (missing type
     constraints, inconsistent surface, absent error hierarchy, thin docs).
   - **[nit]** `N1, N2, …` — polish (naming, shadowing builtins, cryptic fields).

   Every finding names a concrete **`file:line`**, states the problem, and gives
   a **fix**. Vague findings ("could be cleaner") are not findings.

5. **Acceptance-criteria status** — tick the task's criteria (surface catalogued,
   written summary exists, issues severity-categorized).

6. **Suggested remediation order** — batch related findings into the order you'd
   actually fix them.

> The stable `C#/I#/N#` IDs are the interface between the review and its
> follow-up work — remediation tasks reference them (e.g. "Fix **C1, C2, C3**").
> Keep them stable once published. (The oldest review, `…-ts-sdk.md`, predates
> this scheme and uses High/Medium/Low — follow the `C/I/N` scheme for new work.)

## Workflow

1. **Read the task** (`taskmd get <id>`) and set it in-progress. The task lists
   the review dimensions for that language — follow them.
2. **Inventory the public surface first.** Start from the declared entrypoint —
   `__init__.py` `__all__` (Python), `index.ts` exports (TS/adapters), exported
   (capitalized) identifiers (Go), `public` symbols (Swift). Internal modules
   kept out of the entrypoint are out of scope except to check for leakage.
3. **Evaluate against the right rulebook** for the language *and* against
   **cross-SDK consistency** — the SDKs are meant to feel like one product, so
   flag names/types/shapes that drift between them (e.g. a `Literal`/enum in one
   SDK that is a bare `str` in another). Verify claims against the source before
   writing them (e.g. trace whether an error path is actually reachable).
4. **Write the report** at the path above.
5. **Link it from the task**: add a `## Findings` section to the task file with
   the report path and the headline items, and check off the subtasks.
6. **Create follow-up remediation tasks** grouped by theme (one per cohesive
   change), each citing the finding IDs it fixes and linking the review path —
   follow the existing pattern (`01kyfad0*` for TS, `01kyst6x*` for p5js,
   `01kytdt*` for three.js). Group tightly-coupled findings (e.g. the whole error
   model) into a single task rather than one-per-finding.
7. **Complete** via the `taskmd:complete-task` skill; run `taskmd validate`.

## Principles

- **Internal, always.** If it could reach a package consumer, it's in the wrong
  place.
- **Every finding is actionable and anchored** to `file:line` with a fix.
- **Verify before asserting.** Trace the code path; don't report a plausible bug
  that the implementation actually precludes.
- **Consistency is a first-class dimension.** Drift between SDKs is a real
  finding, not a nitpick.
- **Stable IDs are a contract.** Remediation tasks depend on `C#/I#/N#`.
