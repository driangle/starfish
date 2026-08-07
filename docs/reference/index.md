# Reference

API reference documentation for Starfish SDKs and servers.

## Available

- [SDK API Reference](./sdk-api) — generated, javadoc-style API references for every SDK (TypeScript, Go, Python, Swift, JVM/Kotlin), each produced by that language's native doc tool
- [Project Provisioning API](./projects) — the control-plane HTTP API for declaring Projects: `/admin/projects` CRUD, management-key auth, and the Project config + matchmaking policy schemas
- [Pool Matchmaking API](./pool) — the full pool API for the TypeScript and Python SDKs, all five modes, types, protocol frames, and error codes
- [Realtime Media API](./media) — the `client.media` plane (TypeScript): share/subscribe, scopes, the `Publication` handle, `RemoteStream`, and the `media.map` / `welcome.media` protocol surface

## For contributors

- [SDK API Reference Conventions](./sdk-api-conventions) — the contract each SDK follows to publish its generated reference, and how the docs build aggregates them

## Coming soon

The reference will also cover:

- Protocol specification
- Server configuration
- Message types and formats
