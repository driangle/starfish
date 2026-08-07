---
title: "Evaluate public API of Python SDK for professional conventions"
id: "01kxnr7q7"
phase: mvp
status: completed
priority: medium
type: chore
tags: ["api-review", "python", "sdk"]
touches: ["docs"]
created_at: "2026-07-16"
dependencies: ["01kwyst2r"]
completed_at: 2026-08-01
---

# Evaluate public API of Python SDK for professional conventions

## Objective

Review all public modules, classes, and functions of the Python SDK (`sdks/python/`) to ensure they follow professional API design conventions and Pythonic idioms. Identify naming inconsistencies, unclear interfaces, missing type hints, and patterns that deviate from Python community standards (PEP 8, PEP 484).

## Tasks

- [x] Inventory all public exports (modules, classes, functions, constants)
- [x] Check naming conventions: PEP 8 compliance, consistency, clarity
- [x] Review function signatures: parameter naming, type hints, defaults
- [x] Evaluate class design: appropriate use of classes vs functions, `__init__` clarity
- [x] Check error handling: custom exceptions, descriptive messages, hierarchy
- [x] Review `__all__` exports: is the public surface intentional and minimal?
- [x] Assess API surface area: is anything exposed that should be private (underscore-prefixed)?
- [x] Check documentation: docstring coverage on public APIs
- [x] Create a summary of findings with recommended changes

## Findings

Internal report: [`docs/internal/api-reviews/2026-08-01-python-sdk.md`](../docs/internal/api-reviews/2026-08-01-python-sdk.md)

2 critical, 10 improvements, 7 nits. Headline items:
- **C1** — `ConflictError` (in `__all__`) is unreachable; conflicts surface as `StarfishRequestError`.
- **C2** — `StarfishError` is a dataclass, not an exception (diverges from TS, breaks `except StarfishError:`).
- **I10** — `py.typed` marker missing despite `Typing :: Typed` classifier (PEP 561).

## Acceptance Criteria

- All public exports have been catalogued and reviewed
- A written summary of issues and recommendations exists
- Each issue is categorized by severity (critical, improvement, nit)
