.PHONY: build test lint format fmt-check vet

BINARY := starfish-bridge

build: ## Compile the starfish-bridge binary
	go build -o $(BINARY) .

test: ## Run unit tests
	go test ./...

vet: ## Run go vet
	go vet ./...

lint: ## Enforce the repo file-length rule
	../../scripts/check-file-length.sh .

format: ## Auto-format Go sources
	gofmt -w .

fmt-check: ## Fail if any Go source is unformatted
	@test -z "$$(gofmt -l .)" || (echo "Go files need formatting:"; gofmt -l .; exit 1)
