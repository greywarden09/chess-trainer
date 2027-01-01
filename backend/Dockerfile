FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    DB_PATH=/app/data/chess_trainer.db \
    STOCKFISH_PATH=/usr/games/stockfish

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends stockfish curl \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app/ ./app/
COPY scripts/ ./scripts/

RUN printf '#!/bin/sh\nset -e\nif [ ! -f "$DB_PATH" ]; then\n  echo "Database $DB_PATH not found — importing Lichess openings..."\n  python /app/scripts/import_openings.py --db-path "$DB_PATH"\nfi\nexec uvicorn app.main:app --host 0.0.0.0 --port 8000\n' > /app/entrypoint.sh \
    && chmod +x /app/entrypoint.sh

EXPOSE 8000

ENTRYPOINT ["/app/entrypoint.sh"]
