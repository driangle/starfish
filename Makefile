.PHONY: help check check-lite check-golang check-golang-lite check-bridge check-bridge-lite lint-bridge format-check-bridge check-sdk-typescript check-sdk-typescript-lite check-sdk-typescript-integration check-sdk-python check-sdk-python-lite check-sdk-swift check-sdk-swift-lite check-sdk-jvm check-sdk-jvm-lite lint-sdk-jvm format-check-sdk-jvm check-server-typescript check-server-typescript-lite check-server-python check-server-python-lite check-integration check-protocol-schema check-conformance check-conformance-typescript check-conformance-golang check-conformance-python check-conformance-swift check-conformance-jvm check-error-codes test-golang test-typescript test-python test-sdk-typescript-golang test-sdk-typescript-typescript test-sdk-typescript-python test-sdk-typescript test-sdk-python-golang test-sdk-python-typescript test-sdk-python-python test-sdk-python test-sdk-golang-golang test-sdk-golang-typescript test-sdk-golang-python test-sdk-golang test-sdk-swift-golang test-sdk-swift-typescript test-sdk-swift-python test-sdk-swift test-sdk-jvm-golang test-sdk-jvm-typescript test-sdk-jvm-python test-sdk-jvm test-sdk test-bridge-midi test-bridge-policy test-bridge test-integration docs-api install-hooks lint lint-sdk-typescript lint-sdk-python lint-server-typescript lint-adapters-p5js lint-integration lint-examples-typescript lint-golang format format-sdk-python format-server-python format-check format-check-sdk-typescript format-check-server-typescript format-check-sdk-python format-check-server-python format-check-adapters-p5js format-check-integration format-check-examples-typescript format-check-golang

help: ## Show available targets
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-20s %s\n", $$1, $$2}'

# --- Check-lite (lint + compile only, no tests) ---

check-lite: lint format-check check-golang-lite check-bridge-lite check-sdk-typescript-lite check-sdk-typescript-integration check-sdk-python-lite check-sdk-swift-lite check-sdk-jvm-lite check-server-typescript-lite check-server-python-lite check-integration check-protocol-schema ## Lint, format-check, and compile all projects (no tests)

check-golang-lite: ## Vet the Go server (no tests)
	@echo "==> go vet (servers/golang)"
	@cd servers/golang && go vet ./...

check-bridge-lite: ## Vet and compile the signal bridge CLI (no tests)
	@echo "==> go vet + build (bridges/bridge)"
	@cd bridges/bridge && go vet ./... && go build -o starfish-bridge .

# --- Check (lint, compile, unit test — no servers needed) ---

check: check-lite check-golang check-bridge check-sdk-typescript check-sdk-python check-sdk-swift check-sdk-jvm check-server-typescript check-server-python check-conformance check-error-codes ## Run all lint, compile, and unit test checks

check-golang: check-golang-lite ## Vet and unit-test the Go server
	@echo "==> go test (servers/golang)"
	@cd servers/golang && go test ./...

check-bridge: check-bridge-lite ## Vet, compile, and unit-test the signal bridge CLI
	@echo "==> go test (bridges/bridge)"
	@cd bridges/bridge && go test ./...

check-sdk-typescript-lite: ## Type-check the TypeScript SDK (no tests)
	@cd sdks/typescript && npm install --silent 2>/dev/null && echo "==> tsc --noEmit (sdks/typescript)" && npx tsc --noEmit

check-sdk-typescript-integration: ## Type-check the TypeScript SDK integration tests
	@cd sdks/typescript && npm install --silent 2>/dev/null && echo "==> tsc --noEmit (sdks/typescript/integration)" && npx tsc --noEmit -p integration/tsconfig.json

check-sdk-typescript: check-sdk-typescript-lite ## Type-check and unit-test the TypeScript SDK
	@echo "==> vitest run (sdks/typescript)"
	@cd sdks/typescript && npx vitest run

check-sdk-python-lite: ## Lint the Python SDK (no tests)
	@cd sdks/python && pip install -e ".[dev]" --quiet 2>/dev/null && echo "==> ruff check (sdks/python)" && ruff check starfish/ tests/

check-sdk-python: check-sdk-python-lite ## Lint and unit-test the Python SDK
	@echo "==> pytest (sdks/python)"
	@cd sdks/python && pytest tests/

check-sdk-swift-lite: ## Compile the Swift SDK (no tests)
	@echo "==> swift build (sdks/swift)"
	@cd sdks/swift && swift build

check-sdk-swift: check-sdk-swift-lite ## Compile and unit-test the Swift SDK
	@echo "==> swift test (sdks/swift)"
	@cd sdks/swift && swift test

check-sdk-jvm-lite: ## Compile the JVM SDK (no tests)
	@echo "==> gradle compileKotlin (sdks/jvm)"
	@cd sdks/jvm && ./gradlew --quiet compileKotlin

check-sdk-jvm: check-sdk-jvm-lite ## Compile and unit-test the JVM SDK
	@echo "==> gradle test (sdks/jvm)"
	@cd sdks/jvm && ./gradlew --quiet test

lint-sdk-jvm: ## Lint the JVM SDK (ktlint + file length)
	@echo "==> ktlintCheck (sdks/jvm)"
	@cd sdks/jvm && ./gradlew --quiet ktlintCheck
	@echo "==> check-file-length (sdks/jvm)"
	@./scripts/check-file-length.sh sdks/jvm

format-check-sdk-jvm: ## Check JVM SDK formatting via ktlint
	@echo "==> ktlintCheck (sdks/jvm)"
	@cd sdks/jvm && ./gradlew --quiet ktlintCheck

check-server-typescript-lite: ## Type-check the TypeScript server (no tests)
	@cd servers/typescript && npm install --silent 2>/dev/null && echo "==> tsc --noEmit (servers/typescript)" && npx tsc --noEmit

check-server-typescript: check-server-typescript-lite ## Type-check and unit-test the TypeScript server
	@echo "==> vitest run (servers/typescript)"
	@cd servers/typescript && npx vitest run

check-server-python-lite: ## Lint the Python server (no tests)
	@cd servers/python && pip install -e ".[dev]" --quiet 2>/dev/null && echo "==> ruff check (servers/python)" && ruff check src/ tests/

check-server-python: check-server-python-lite ## Lint and unit-test the Python server
	@echo "==> pytest (servers/python)"
	@cd servers/python && pytest

check-integration: ## Type-check the integration test suite
	@cd tests/integration && npm install --silent 2>/dev/null && echo "==> tsc --noEmit (tests/integration)" && npx tsc --noEmit

check-protocol-schema: ## Validate the protocol JSON Schema against sample frames and conformance vectors
	@cd protocol/schema && npm install --silent 2>/dev/null && echo "==> validate schema + vectors (protocol/schema)" && npm run --silent validate

# --- Conformance (frame round-trip through every SDK against the shared vectors) ---

check-conformance: check-conformance-typescript check-conformance-golang check-conformance-python check-conformance-swift check-conformance-jvm ## Round-trip the shared protocol vectors through all five SDKs

check-conformance-typescript: ## Round-trip conformance vectors through the TypeScript SDK
	@cd sdks/typescript && npm install --silent 2>/dev/null && echo "==> vitest conformance (sdks/typescript)" && npx vitest run src/conformance.test.ts

check-conformance-golang: ## Round-trip conformance vectors through the Go SDK
	@echo "==> go test conformance (sdks/golang)"
	@cd sdks/golang && go test ./starfish/ -run TestConformanceVectors

check-conformance-python: ## Round-trip conformance vectors through the Python SDK
	@cd sdks/python && pip install -e ".[dev]" --quiet 2>/dev/null && echo "==> pytest conformance (sdks/python)" && pytest tests/test_conformance.py

check-conformance-swift: ## Round-trip conformance vectors through the Swift SDK
	@echo "==> swift test conformance (sdks/swift)"
	@cd sdks/swift && swift test --filter ConformanceTests

check-conformance-jvm: ## Round-trip conformance vectors through the JVM SDK
	@echo "==> gradle conformance (sdks/jvm)"
	@cd sdks/jvm && ./gradlew --quiet test --tests 'com.starfish.client.ConformanceTest'

check-error-codes: ## Check each SDK's ServerErrorCode enum matches the schema's canonical set
	@cd protocol/schema && npm install --silent 2>/dev/null && echo "==> error-code completeness (protocol/schema)" && npm run --silent check:error-codes

# --- Integration tests (require a running server) ---

test-golang: ## Run protocol integration tests against the Go server
	@./scripts/run-integration-tests.sh golang

test-typescript: ## Run protocol integration tests against the TypeScript server
	@./scripts/run-integration-tests.sh typescript

test-python: ## Run protocol integration tests against the Python server
	@./scripts/run-integration-tests.sh python

test-sdk-typescript-golang: ## Run TypeScript SDK integration tests against the Go server
	@./scripts/run-sdk-integration-tests.sh typescript golang

test-sdk-typescript-typescript: ## Run TypeScript SDK integration tests against the TypeScript server
	@./scripts/run-sdk-integration-tests.sh typescript typescript

test-sdk-typescript-python: ## Run TypeScript SDK integration tests against the Python server
	@./scripts/run-sdk-integration-tests.sh typescript python

test-sdk-typescript: test-sdk-typescript-golang test-sdk-typescript-typescript test-sdk-typescript-python ## Run TypeScript SDK integration tests against all servers

test-sdk-python-golang: ## Run Python SDK integration tests against the Go server
	@./scripts/run-sdk-integration-tests.sh python golang

test-sdk-python-typescript: ## Run Python SDK integration tests against the TypeScript server
	@./scripts/run-sdk-integration-tests.sh python typescript

test-sdk-python-python: ## Run Python SDK integration tests against the Python server
	@./scripts/run-sdk-integration-tests.sh python python

test-sdk-python: test-sdk-python-golang test-sdk-python-typescript test-sdk-python-python ## Run Python SDK integration tests against all servers

test-sdk-golang-golang: ## Run Go SDK integration tests against the Go server
	@./scripts/run-sdk-integration-tests.sh golang golang

test-sdk-golang-typescript: ## Run Go SDK integration tests against the TypeScript server
	@./scripts/run-sdk-integration-tests.sh golang typescript

test-sdk-golang-python: ## Run Go SDK integration tests against the Python server
	@./scripts/run-sdk-integration-tests.sh golang python

test-sdk-golang: test-sdk-golang-golang test-sdk-golang-typescript test-sdk-golang-python ## Run Go SDK integration tests against all servers

test-sdk-swift-golang: ## Run Swift SDK integration tests against the Go server
	@./scripts/run-sdk-integration-tests.sh swift golang

test-sdk-swift-typescript: ## Run Swift SDK integration tests against the TypeScript server
	@./scripts/run-sdk-integration-tests.sh swift typescript

test-sdk-swift-python: ## Run Swift SDK integration tests against the Python server
	@./scripts/run-sdk-integration-tests.sh swift python

test-sdk-swift: test-sdk-swift-golang test-sdk-swift-typescript test-sdk-swift-python ## Run Swift SDK integration tests against all servers

test-sdk-jvm-golang: ## Run JVM SDK integration tests against the Go server
	@./scripts/run-sdk-integration-tests.sh jvm golang

test-sdk-jvm-typescript: ## Run JVM SDK integration tests against the TypeScript server
	@./scripts/run-sdk-integration-tests.sh jvm typescript

test-sdk-jvm-python: ## Run JVM SDK integration tests against the Python server
	@./scripts/run-sdk-integration-tests.sh jvm python

test-sdk-jvm: test-sdk-jvm-golang test-sdk-jvm-typescript test-sdk-jvm-python ## Run JVM SDK integration tests against all servers

test-sdk: test-sdk-typescript test-sdk-python test-sdk-golang test-sdk-swift test-sdk-jvm ## Run all SDK integration tests against all servers

test-bridge-midi: ## Run the MIDI bridge connector integration tests (Go server)
	@./scripts/run-bridge-integration-tests.sh midi

test-bridge-policy: ## Run the bridge --policy landing integration test (Go server, control plane)
	@./scripts/run-bridge-integration-tests.sh policy

test-bridge: test-bridge-midi test-bridge-policy ## Run signal bridge integration tests for every connector

test-integration: test-golang test-typescript test-python test-sdk test-bridge ## Run all integration tests (protocol + SDK + bridge)

# --- Lint (file-length rules) ---

lint: lint-sdk-typescript lint-sdk-python lint-server-typescript lint-adapters-p5js lint-integration lint-examples-typescript lint-golang lint-bridge lint-sdk-jvm ## Run file-length linting across all projects

lint-sdk-typescript: ## Lint the TypeScript SDK
	@cd sdks/typescript && npm install --silent 2>/dev/null && echo "==> eslint (sdks/typescript)" && npx eslint .

lint-sdk-python: ## Lint the Python SDK
	@cd sdks/python && pip install -e ".[dev]" --quiet 2>/dev/null && echo "==> ruff check (sdks/python)" && ruff check starfish/ tests/

lint-server-typescript: ## Lint the TypeScript server
	@cd servers/typescript && npm install --silent 2>/dev/null && echo "==> eslint (servers/typescript)" && npx eslint .

lint-adapters-p5js: ## Lint the p5.js adapter
	@cd adapters/p5js && npm install --silent 2>/dev/null && echo "==> eslint (adapters/p5js)" && npx eslint .

lint-integration: ## Lint the integration tests
	@cd tests/integration && npm install --silent 2>/dev/null && echo "==> eslint (tests/integration)" && npx eslint .

lint-examples-typescript: ## Lint the TypeScript examples
	@cd examples/typescript && npm install --silent 2>/dev/null && echo "==> eslint (examples/typescript)" && npx eslint .

lint-golang: ## Lint the Go server (file length)
	@echo "==> check-file-length (servers/golang)"
	@./scripts/check-file-length.sh servers/golang

lint-bridge: ## Lint the signal bridge CLI (file length)
	@echo "==> check-file-length (bridges/bridge)"
	@./scripts/check-file-length.sh bridges/bridge

# --- Format (auto-fix) ---

format: format-sdk-python format-server-python ## Auto-format all projects
	@echo "==> prettier --write (sdks/typescript)"
	@cd sdks/typescript && npx prettier --write .
	@echo "==> prettier --write (adapters/p5js)"
	@cd adapters/p5js && npx prettier --write .
	@echo "==> prettier --write (tests/integration)"
	@cd tests/integration && npx prettier --write .
	@echo "==> prettier --write (examples/typescript)"
	@cd examples/typescript && npx prettier --write .
	@echo "==> prettier --write (servers/typescript)"
	@cd servers/typescript && npx prettier --write .
	@echo "==> gofmt -w (servers/golang)"
	@gofmt -w servers/golang/
	@echo "==> gofmt -w (bridges/bridge)"
	@gofmt -w bridges/bridge/

# --- Format check (CI-safe, no writes) ---

format-check: format-check-sdk-typescript format-check-server-typescript format-check-sdk-python format-check-server-python format-check-adapters-p5js format-check-integration format-check-examples-typescript format-check-golang format-check-bridge format-check-sdk-jvm ## Check formatting across all projects

format-sdk-python: ## Format the Python SDK
	@cd sdks/python && pip install -e ".[dev]" --quiet 2>/dev/null && echo "==> ruff format (sdks/python)" && ruff format starfish/ tests/

format-server-python: ## Format the Python server
	@cd servers/python && pip install -e ".[dev]" --quiet 2>/dev/null && echo "==> ruff format (servers/python)" && ruff format src/ tests/

format-check-sdk-typescript: ## Check formatting for the TypeScript SDK
	@cd sdks/typescript && npm install --silent 2>/dev/null && echo "==> prettier --check (sdks/typescript)" && npx prettier --check .

format-check-server-typescript: ## Check formatting for the TypeScript server
	@cd servers/typescript && npm install --silent 2>/dev/null && echo "==> prettier --check (servers/typescript)" && npx prettier --check .

format-check-sdk-python: ## Check formatting for the Python SDK
	@cd sdks/python && pip install -e ".[dev]" --quiet 2>/dev/null && echo "==> ruff format --check (sdks/python)" && ruff format --check starfish/ tests/

format-check-server-python: ## Check formatting for the Python server
	@cd servers/python && pip install -e ".[dev]" --quiet 2>/dev/null && echo "==> ruff format --check (servers/python)" && ruff format --check src/ tests/

format-check-adapters-p5js: ## Check formatting for the p5.js adapter
	@cd adapters/p5js && npm install --silent 2>/dev/null && echo "==> prettier --check (adapters/p5js)" && npx prettier --check .

format-check-integration: ## Check formatting for the integration tests
	@cd tests/integration && npm install --silent 2>/dev/null && echo "==> prettier --check (tests/integration)" && npx prettier --check .

format-check-examples-typescript: ## Check formatting for the TypeScript examples
	@cd examples/typescript && npm install --silent 2>/dev/null && echo "==> prettier --check (examples/typescript)" && npx prettier --check .

format-check-golang: ## Check Go formatting via gofmt
	@echo "==> gofmt -l (servers/golang)"
	@test -z "$$(gofmt -l servers/golang/)" || (echo "Go files need formatting:"; gofmt -l servers/golang/; exit 1)

format-check-bridge: ## Check bridge Go formatting via gofmt
	@echo "==> gofmt -l (bridges/bridge)"
	@test -z "$$(gofmt -l bridges/bridge/)" || (echo "Go files need formatting:"; gofmt -l bridges/bridge/; exit 1)

# --- Docs ---

docs-api: ## Generate every SDK's API reference into docs/public/api/<lang>/
	@./scripts/build-api-docs.sh

# --- Hooks ---

install-hooks: ## Install git pre-commit hook
	@echo "Installing pre-commit hook..."
	@cp scripts/pre-commit .git/hooks/pre-commit
	@chmod +x .git/hooks/pre-commit
	@echo "Done."
