FROM python:3.12-slim

# Non-root user so the process never runs as root inside the container.
RUN useradd --uid 1000 --no-create-home appuser

WORKDIR /app

# Install runtime dependencies first so this layer is cached when only
# application code changes.
COPY requirements.txt pyproject.toml ./
RUN pip install --no-cache-dir -r requirements.txt

# Copy the application package and register it (makes importlib.metadata
# version() work in main.py) without reinstalling the already-pinned deps.
COPY tankapi/ ./tankapi/
RUN pip install --no-cache-dir --no-deps .

USER appuser

EXPOSE 8000

CMD ["uvicorn", "tankapi.main:app", "--host", "0.0.0.0", "--port", "8000"]
