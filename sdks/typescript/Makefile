.PHONY: docs-api

# Generate the static HTML API reference into build/api-docs/ via TypeDoc.
# The docs-site aggregator (scripts/build-api-docs.sh) discovers this target by
# convention and copies build/api-docs/ into the published site.
docs-api:
	npm install --silent
	npx typedoc
