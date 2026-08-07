# Starfish Go SDK

# Static godoc HTML generator + invocation. Pinned so builds are reproducible
# and `go run <tool>@version` does not touch this module's go.mod/go.sum.
GOPAGES_VERSION ?= v0.1.29
API_DOCS_OUT    ?= build/api-docs
API_DOCS_BASE   ?= /starfish/api/go

.PHONY: docs-api
docs-api:
	rm -rf $(API_DOCS_OUT)
	go run github.com/johnstarich/go/gopages@$(GOPAGES_VERSION) \
		-out $(API_DOCS_OUT) -base $(API_DOCS_BASE)
