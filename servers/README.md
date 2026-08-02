# Servers

Server implementations of the Starfish protocol.

| Server | Language | Status |
|--------|----------|--------|
| [golang/](golang/) | Go | Implemented |
| [typescript/](typescript/) | TypeScript | Implemented |
| [python/](python/) | Python | Implemented (reduced scope) |

The Go and TypeScript servers implement the full protocol specification, including session management, presence, topic pub/sub, shared data operations, and WebRTC signaling. The Python server covers the same core surface (and is exercised by the same integration suite) but does not yet register the `topic.register`/`topic.unregister` and `rtc.connected`/`rtc.disconnected` handlers (tracked in task 76500). All three are tested against the same [integration test suite](../tests/integration/).

## Quick Start

**Go server:**

```bash
cd golang && go run .
# ws://localhost:8080/starfish
```

**TypeScript server:**

```bash
cd typescript && npm install && npm run build
npm start
```

**Python server:**

```bash
cd python && pip install -e .
python -m starfish_server --port 8080
# ws://localhost:8080/starfish
```
