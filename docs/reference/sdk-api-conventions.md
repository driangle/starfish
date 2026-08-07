# SDK API Reference — Generation Conventions

This page is the contract between the docs site and each language SDK for
publishing a generated, javadoc-style API reference. It exists so that a
per-SDK task can wire up its reference by editing **only files under its own
`sdks/<dir>/` directory** — never a shared docs or build file.

If you are implementing the reference for one SDK, this is the exact target you
need to hit.

## The contract

Each SDK must satisfy two things, both inside its own project directory:

1. **Expose a `docs-api` Make target** in `sdks/<dir>/Makefile`.
2. **Emit a self-contained static HTML site** (with an `index.html` at its root)
   into `sdks/<dir>/build/api-docs/`.

That is the whole contract. The docs build discovers the target by convention,
runs it, and copies the output into the site.

```
sdks/<dir>/
  Makefile              # exposes:  docs-api:
  build/api-docs/       # generator writes a static site here
    index.html          # entry point (required)
    ...                 # supporting assets, sub-pages, etc.
```

The generator output must be **self-contained static HTML** — no dev server, no
build step at serve time. VitePress serves it verbatim as a static asset.

## Directory ↔ URL slot mapping

The docs site serves each reference under `/starfish/api/<slot>/`. The slot
matches the language name used across the docs, which differs from the project
directory only for Go:

| SDK project dir  | Doc target output           | Served at                    |
| ---------------- | --------------------------- | ---------------------------- |
| `sdks/typescript`| `build/api-docs/`           | `/starfish/api/typescript/`  |
| `sdks/golang`    | `build/api-docs/`           | `/starfish/api/go/`          |
| `sdks/python`    | `build/api-docs/`           | `/starfish/api/python/`      |
| `sdks/swift`     | `build/api-docs/`           | `/starfish/api/swift/`       |
| `sdks/jvm`       | `build/api-docs/`           | `/starfish/api/jvm/`         |

You do not need to know the slot to implement your SDK — you only write to
`build/api-docs/`. The mapping lives in `scripts/build-api-docs.sh`.

## Suggested generator per language

Any tool works as long as it emits static HTML into `build/api-docs/`. The
per-SDK tasks use these:

| SDK          | Generator | Sketch of the `docs-api` target                          |
| ------------ | --------- | -------------------------------------------------------- |
| TypeScript   | TypeDoc   | `typedoc --out build/api-docs src/index.ts`              |
| Go           | —         | render `go doc` / `pkgsite`-style HTML into `build/api-docs` |
| Python       | pdoc      | `pdoc -o build/api-docs starfish`                        |
| Swift        | DocC      | `swift package ... --output-path build/api-docs` (static hosting) |
| JVM / Kotlin | Dokka     | `./gradlew dokkaHtml` then copy into `build/api-docs`    |

## How aggregation works

`scripts/build-api-docs.sh` (run via `npm run docs:api` in `docs/`, and wired to
run before `docs:build`) walks every SDK:

- If the SDK exposes a `docs-api` target, it runs
  `make -C sdks/<dir> docs-api` and copies `sdks/<dir>/build/api-docs/` into
  `docs/public/api/<slot>/`.
- If the SDK has **not** landed its generator yet, the slot gets a
  "not yet generated" placeholder (`scripts/api-docs-placeholder.html`) so links
  from the docs never 404.

Because discovery is convention-based, adding your SDK's reference requires
**no change to `scripts/build-api-docs.sh`, `docs/.vitepress/config.ts`, or any
other shared file** — just the `docs-api` target and its output.

## What is and isn't committed

- Generated output under `docs/public/api/*/` is **gitignored** — never commit
  built HTML or placeholders.
- The build regenerates everything, so a clean checkout has empty slots until
  you run `npm run docs:api` (or `docs:build`, which runs it first).
- `docs:dev` seeds placeholders only, so the dev server never 404s even before
  any generator has run.
