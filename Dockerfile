FROM python:3.12-slim

WORKDIR /app
ENV PYTHONUNBUFFERED=1 \
    HF_HOME=/app/.cache/hf \
    PIP_DEFAULT_TIMEOUT=100 \
    PIP_RETRIES=10

# Wheels are kept in a build cache that survives failed builds, and each install retries,
# so a download cut off by a flaky connection is fetched again instead of failing the build.

# 1. CPU-only PyTorch (~200 MB). The default wheel pulls in about 3 GB of NVIDIA GPU libraries.
RUN --mount=type=cache,target=/root/.cache/pip \
    for i in 1 2 3 4 5 6; do \
      pip install torch --index-url https://download.pytorch.org/whl/cpu && exit 0; \
      echo "pip failed (attempt $i), retrying"; sleep 5; \
    done; exit 1

# 2. Everything else. Rebuilt only when requirements.txt changes.
COPY requirements.txt /tmp/requirements.txt
RUN --mount=type=cache,target=/root/.cache/pip \
    for i in 1 2 3 4 5 6; do \
      pip install -r /tmp/requirements.txt sentence-transformers pytest && exit 0; \
      echo "pip failed (attempt $i), retrying"; sleep 5; \
    done; exit 1

# Code is mounted at run time (-v), so edits show up without rebuilding.
CMD ["bash"]