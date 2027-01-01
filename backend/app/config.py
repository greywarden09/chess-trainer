"""Central configuration for Chess Trainer v2.0 backend."""

from __future__ import annotations

import os
import shutil
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
DATA_DIR = PROJECT_ROOT / "data"

DB_PATH = Path(os.getenv("DB_PATH", str(DATA_DIR / "chess_trainer.db")))


def resolve_stockfish_path() -> str:
    """Resolve the Stockfish binary path from env, local bin, or system paths."""
    local_bin = BACKEND_DIR / "bin" / "stockfish"
    candidates = [
        os.getenv("STOCKFISH_PATH"),
        str(local_bin) if local_bin.exists() else None,
        shutil.which("stockfish"),
        "/usr/games/stockfish",
        "/usr/bin/stockfish",
        "/usr/local/bin/stockfish",
    ]
    for path in candidates:
        if path and Path(path).exists():
            return path
    return str(local_bin)


STOCKFISH_PATH = resolve_stockfish_path()

EVAL_DEPTH = int(os.getenv("EVAL_DEPTH", "16"))
EVAL_TIME_LIMIT = float(os.getenv("EVAL_TIME_LIMIT", "0.45"))
EVAL_MULTIPV = int(os.getenv("EVAL_MULTIPV", "3"))
EVAL_THREADS = int(os.getenv("EVAL_THREADS", "2"))
EVAL_HASH_MB = int(os.getenv("EVAL_HASH_MB", "64"))

BEST_MAX_LOSS = float(os.getenv("BEST_MAX_LOSS", "1.0"))
GOOD_MAX_LOSS = float(os.getenv("GOOD_MAX_LOSS", "5.0"))
INACCURACY_MAX_LOSS = float(os.getenv("INACCURACY_MAX_LOSS", "10.0"))
MISTAKE_MAX_LOSS = float(os.getenv("MISTAKE_MAX_LOSS", "20.0"))

HARD_DROP_MIN_BEFORE_WIN_PCT = float(os.getenv("HARD_DROP_MIN_BEFORE_WIN_PCT", "45.0"))
HARD_DROP_MAX_AFTER_WIN_PCT = float(os.getenv("HARD_DROP_MAX_AFTER_WIN_PCT", "30.0"))

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434").rstrip("/")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen14-claude:latest")
OLLAMA_TIMEOUT = float(os.getenv("OLLAMA_TIMEOUT", "90.0"))
