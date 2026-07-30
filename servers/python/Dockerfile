# Build stage: install the package (and its runtime deps) into a self-contained venv.
FROM python:3.12-slim AS build

WORKDIR /app
COPY pyproject.toml ./
COPY src ./src

RUN python -m venv /venv \
    && /venv/bin/pip install --no-cache-dir .

# Runtime stage: carry only the venv (installed package + runtime deps), no build toolchain.
FROM python:3.12-slim

COPY --from=build /venv /venv
ENV PATH="/venv/bin:$PATH"
# Stream server logs immediately instead of buffering when not attached to a TTY.
ENV PYTHONUNBUFFERED=1

EXPOSE 8080
ENTRYPOINT ["starfish-server"]
