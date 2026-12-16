FROM python:3.11-slim AS builder
RUN apt-get update && apt-get install -y --no-install-recommends build-essential && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY pyproject.toml setup.py MANIFEST.in README.md ./
COPY vendor ./vendor
COPY src ./src
RUN pip wheel --no-cache-dir --wheel-dir /wheels .

FROM python:3.11-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PORT=8000

WORKDIR /app

COPY --from=builder /wheels /wheels
RUN pip install --no-cache-dir --no-index --find-links=/wheels tldrastro-api && rm -rf /wheels
RUN python -c "import swisseph as swe; assert swe.version == '3.01.01'"

EXPOSE 8000

CMD ["sh", "-c", "uvicorn tldrastro_api.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
