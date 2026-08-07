# Generate the JVM/Kotlin SDK API reference as a self-contained static HTML
# site at build/api-docs/index.html (Dokka). The docs-site aggregation
# discovers and runs the docs-api target by convention.

.PHONY: docs-api

docs-api:
	./gradlew dokkaHtml
