FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim

WORKDIR /app
ENV PYTHONUNBUFFERED=1 \
    HF_HOME=/app/.cache/hf \
    PIP_DEFAULT_TIMEOUT=100 \
    PIP_RETRIES=10

RUN --mount=type=cache,target=/root/.cache/pip \
    for i in 1 2 3 4 5 6; do \
      pip install torch --index-url https://download.pytorch.org/whl/cpu && exit 0; \
      echo "pip failed (attempt $i), retrying"; sleep 5; \
    done; exit 1

COPY requirements.txt /tmp/requirements.txt
RUN --mount=type=cache,target=/root/.cache/pip \
    for i in 1 2 3 4 5 6; do \
      pip install -r /tmp/requirements.txt sentence-transformers pytest && exit 0; \
      echo "pip failed (attempt $i), retrying"; sleep 5; \
    done; exit 1

COPY . .
COPY --from=frontend-builder /app/web/dist ./web/dist

EXPOSE 8000
CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]