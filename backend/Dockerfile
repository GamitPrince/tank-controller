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

# What the database step needs: python -m tankapi.migrate (S-197).
COPY alembic.ini ./
COPY migrations/ ./migrations/
COPY sql/ ./sql/

# Every start command reaches the database encrypted, with its certificate checked (S-196).
ENV PGSSLMODE=verify-full \
    PGSSLROOTCERT=/etc/ssl/certs/ca-certificates.crt

USER appuser

EXPOSE 8000

CMD ["uvicorn", "tankapi.main:app", "--host", "0.0.0.0", "--port", "8000"]
