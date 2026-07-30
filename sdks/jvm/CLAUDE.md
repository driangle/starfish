# Starfish JVM SDK

Kotlin client SDK for the Starfish real-time communication protocol (JVM).

Covers the WebSocket data plane. The WebRTC/media plane is a separate, planned
task and is intentionally not implemented here.

## Verification

Before considering any changes complete, run the following from this directory
(`sdks/jvm/`):

```bash
# Compile (must pass with no errors)
./gradlew compileKotlin

# Lint / format
./gradlew ktlintCheck

# Unit tests
./gradlew test
```

All three commands must exit with code 0. Do not skip any of them. If ktlint
reports style issues, run `./gradlew ktlintFormat` and include the fixes.

Integration tests run against a live server and are skipped unless
`STARFISH_SERVER_URL` is set:

```bash
# From the repo root — builds+starts the Go server and runs the suite:
make test-sdk-jvm-golang
```

Source files must stay within the project line limits (200 for source, 500 for
tests), enforced by `scripts/check-file-length.sh` via `make lint-sdk-jvm`.
