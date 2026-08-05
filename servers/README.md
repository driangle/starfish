# Servers

Server implementations of the Starfish protocol.

| Server | Language | Status |
|--------|----------|--------|
| [golang/](golang/) | Go | Implemented |
| [typescript/](typescript/) | TypeScript | Implemented |
| [python/](python/) | Python | Implemented |

The Go, TypeScript, and Python servers implement the full protocol specification, including session management, presence, topic pub/sub (with publisher-interest registration), shared state operations, and WebRTC signaling. All three are tested against the same [integration test suite](../tests/integration/).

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
