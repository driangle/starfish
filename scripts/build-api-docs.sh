#!/usr/bin/env bash
#
# Aggregate every SDK's generated API reference into the docs site.
#
# Usage:
#   ./scripts/build-api-docs.sh                 # generate all references
#   ./scripts/build-api-docs.sh --placeholders  # only seed missing placeholders
#
# Convention (see docs/reference/sdk-api-conventions.md):
#   Each SDK exposes a `docs-api` Make target in its own project directory that
#   emits a self-contained static HTML site (with an index.html) into
#   sdks/<dir>/build/api-docs/. This script runs that target for every SDK that
#   exposes it and copies the output into docs/public/api/<slug>/, which
#   VitePress serves at /starfish/api/<slug>/. SDKs whose generator has not
#   landed yet get a "not yet generated" placeholder so links never 404.
#
# SDK tasks plug in by editing ONLY files under their own sdks/<dir>/ — this
# script and the docs config never need to change per SDK.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
API_OUT_DIR="$ROOT_DIR/docs/public/api"
PLACEHOLDER_TEMPLATE="$ROOT_DIR/scripts/api-docs-placeholder.html"

# Conventional output slot inside each SDK, relative to sdks/<dir>/.
SDK_OUTPUT_SUBDIR="build/api-docs"

# Conventional Make target each SDK exposes to generate its reference.
SDK_DOC_TARGET="docs-api"

# SDK project directory -> URL slot. The slot is the public path segment the
# reference is served under (/starfish/api/<slot>/); it matches the language
# name used across the docs, which differs from the project dir for Go.
#   dir:slot:display-name
SDK_MATRIX=(
  "typescript:typescript:TypeScript"
  "golang:go:Go"
  "python:python:Python"
  "swift:swift:Swift"
  "jvm:jvm:JVM / Kotlin"
)

PLACEHOLDERS_ONLY=false
if [[ "${1:-}" == "--placeholders" ]]; then
  PLACEHOLDERS_ONLY=true
fi

# Write the tracked placeholder template into a slot, substituting the SDK's
# name, project dir, and slug.
seed_placeholder() {
  local dir="$1" slot="$2" name="$3"
  local dest="$API_OUT_DIR/$slot"
  rm -rf "$dest"
  mkdir -p "$dest"
  # Use | as the sed delimiter — display names contain "/" (e.g. "JVM / Kotlin").
  sed -e "s|__SDK_NAME__|$name|g" \
      -e "s|__SDK_DIR__|$dir|g" \
      -e "s|__SDK_SLUG__|$slot|g" \
      "$PLACEHOLDER_TEMPLATE" >"$dest/index.html"
}

# True if the SDK exposes the conventional docs target.
has_doc_target() {
  local dir="$1"
  local makefile="$ROOT_DIR/sdks/$dir/Makefile"
  [[ -f "$makefile" ]] && grep -qE "^${SDK_DOC_TARGET}:" "$makefile"
}

mkdir -p "$API_OUT_DIR"

for entry in "${SDK_MATRIX[@]}"; do
  IFS=":" read -r dir slot name <<<"$entry"
  sdk_dir="$ROOT_DIR/sdks/$dir"
  generated="$sdk_dir/$SDK_OUTPUT_SUBDIR"

  if [[ "$PLACEHOLDERS_ONLY" == true ]]; then
    # Fast path for `docs:dev`: only fill slots that have no content yet.
    if [[ ! -f "$API_OUT_DIR/$slot/index.html" ]]; then
      echo "==> seeding placeholder for $name ($slot)"
      seed_placeholder "$dir" "$slot" "$name"
    fi
    continue
  fi

  if has_doc_target "$dir"; then
    echo "==> generating $name API reference (make -C sdks/$dir $SDK_DOC_TARGET)"
    make -C "$sdk_dir" "$SDK_DOC_TARGET"
    if [[ -f "$generated/index.html" ]]; then
      echo "    copying sdks/$dir/$SDK_OUTPUT_SUBDIR -> docs/public/api/$slot"
      rm -rf "$API_OUT_DIR/$slot"
      mkdir -p "$API_OUT_DIR/$slot"
      cp -R "$generated/." "$API_OUT_DIR/$slot/"
    else
      echo "    WARNING: $SDK_DOC_TARGET produced no $SDK_OUTPUT_SUBDIR/index.html; using placeholder" >&2
      seed_placeholder "$dir" "$slot" "$name"
    fi
  else
    echo "==> no $SDK_DOC_TARGET target in sdks/$dir; seeding placeholder for $name ($slot)"
    seed_placeholder "$dir" "$slot" "$name"
  fi
done

echo "==> SDK API references ready under docs/public/api/"
