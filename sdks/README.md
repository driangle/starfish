# SDKs

Client libraries for connecting to a Starfish server. Each SDK implements the full protocol with a consistent API across languages.

| SDK | Language | Status |
|-----|----------|--------|
| [typescript/](typescript/) | TypeScript / JavaScript | Implemented |
| [python/](python/) | Python 3.10+ | Implemented |
| [golang/](golang/) | Go | Implemented |
| [swift/](swift/) | Swift | Implemented |
| [jvm/](jvm/) | Kotlin / JVM | Implemented (no WebRTC/media plane) |

The JVM/Kotlin SDK omits the optional WebRTC/media data plane by design; it uses the WebSocket transport only.

## Features

All implemented SDKs support:

- WebSocket connection and session management
- Presence tracking
- Topic pub/sub messaging
- Direct and broadcast messaging
- Shared state operations (replace, merge, counters)
- Clock synchronization
- Automatic reconnection

See [examples/](../examples/) for working demos of each SDK feature.
