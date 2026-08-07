# Starfish Swift SDK

.PHONY: docs-api

# Generate a self-contained, static-hostable DocC site for the public
# StarfishClient API into build/api-docs/ (entry point: build/api-docs/index.html).
# Served by the docs site at /starfish/api/swift/ — the hosting base path must
# match so the archive's asset links resolve.
docs-api:
	rm -rf build/api-docs
	mkdir -p build
	swift package --allow-writing-to-directory build/api-docs \
		generate-documentation --target StarfishClient \
		--disable-indexing \
		--transform-for-static-hosting \
		--hosting-base-path /starfish/api/swift \
		--output-path build/api-docs
