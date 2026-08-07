# Starfish Python SDK
#
# `docs-api` generates a self-contained static HTML API reference into
# build/api-docs/ (with an index.html at its root) using pdoc. Output is
# gitignored and regenerated on demand; see docs/reference/sdk-api-conventions.md.

PYTHON ?= python3
VENV := build/docs-venv
VENV_PYTHON := $(VENV)/bin/python

.PHONY: docs-api
docs-api:
	$(PYTHON) -m venv $(VENV)
	$(VENV_PYTHON) -m pip install --quiet --upgrade pip
	$(VENV_PYTHON) -m pip install --quiet -e ".[docs]"
	$(VENV_PYTHON) -m pdoc -o build/api-docs starfish
