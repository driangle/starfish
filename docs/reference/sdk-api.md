# SDK API Reference

Generated, javadoc-style API references for every Starfish SDK. Each one is
produced by that language's native documentation tool and published as a
self-contained static site under this docs site.

These pages document the full public surface of each SDK — every class,
function, and type. For hand-written, task-oriented guides see the
[Guide](/guide/) and [Cookbook](/cookbook/); for the HTTP/protocol APIs see the
[Reference overview](/reference/).

## References

| SDK          | API reference                              | Generator |
| ------------ | ------------------------------------------ | --------- |
| TypeScript   | <a href="/api/typescript/" target="_blank">Open reference</a> | [TypeDoc](https://typedoc.org/) |
| Go           | <a href="/api/go/" target="_blank">Open reference</a>         | `go doc` |
| Python       | <a href="/api/python/" target="_blank">Open reference</a>     | [pdoc](https://pdoc.dev/) |
| Swift        | <a href="/api/swift/" target="_blank">Open reference</a>      | [DocC](https://www.swift.org/documentation/docc/) |
| JVM / Kotlin | <a href="/api/jvm/" target="_blank">Open reference</a>        | [Dokka](https://kotlinlang.org/docs/dokka-introduction.html) |

::: tip Not yet generated?
Until an SDK's generator is wired up, its link resolves to a "not yet generated"
placeholder rather than a 404. Run `npm run docs:api` from `docs/` (or a full
`npm run docs:build`) to generate every landed reference.
:::

## How these are generated

Each SDK owns its own reference generation entirely within its
`sdks/<lang>/` directory: it exposes a conventional `docs-api` Make target that
emits static HTML, and the docs build discovers that target, runs it, and copies
the output into `docs/public/api/<lang>/`.

The full contract — target name, output location, and the directory-to-URL
mapping — is documented in
[SDK API Reference Conventions](/reference/sdk-api-conventions). Nothing under
`docs/public/api/` is committed; it is regenerated on every docs build.
