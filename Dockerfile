# syntax=docker/dockerfile:1

FROM ghcr.io/astral-sh/uv:0.12.17 AS uv

FROM python:3.13-slim AS build
COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
# tylko zależności produkcyjne, dokładnie wg uv.lock
RUN UV_COMPILE_BYTECODE=1 UV_PYTHON_DOWNLOADS=never uv sync --locked --no-dev

FROM python:3.13-slim
RUN useradd --system --uid 10001 app && install -d -o app -g app /data
WORKDIR /app
COPY --from=build /app/.venv .venv
COPY main.py auth.py config.py db.py ./
ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    SHORT_URL_DB_PATH=/data/links.db
USER app
EXPOSE 8000
# readiness probe: /ready sprawdza też dostęp do bazy
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --start-interval=1s \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/ready', timeout=2)"]
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--no-use-colors"]
