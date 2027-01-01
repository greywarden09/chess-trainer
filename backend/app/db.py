"""SQLite persistence layer (pure SQL, no ORM) for Chess Trainer v2.0."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

from app.config import DB_PATH

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS openings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    eco TEXT NOT NULL,
    name TEXT NOT NULL,
    pgn TEXT NOT NULL,
    final_fen_key TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS book_moves (
    fen_key TEXT NOT NULL,
    uci_move TEXT NOT NULL,
    san_move TEXT NOT NULL,
    opening_id INTEGER REFERENCES openings(id),
    weight INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (fen_key, uci_move)
);

CREATE INDEX IF NOT EXISTS idx_book_moves_fen ON book_moves(fen_key);
CREATE INDEX IF NOT EXISTS idx_openings_final_fen ON openings(final_fen_key);
CREATE INDEX IF NOT EXISTS idx_openings_eco ON openings(eco);

CREATE TABLE IF NOT EXISTS explanation_cache (
    fen_key TEXT NOT NULL,
    player_uci TEXT NOT NULL,
    best_uci TEXT NOT NULL,
    engine_depth INTEGER NOT NULL,
    model_name TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'pl',
    explanation TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (fen_key, player_uci, best_uci, engine_depth, model_name, language)
);

CREATE TABLE IF NOT EXISTS historical_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title_pl TEXT NOT NULL,
    title_en TEXT NOT NULL,
    white TEXT NOT NULL,
    black TEXT NOT NULL,
    year INTEGER NOT NULL,
    event TEXT NOT NULL,
    category TEXT NOT NULL,
    fen TEXT NOT NULL,
    description_pl TEXT NOT NULL,
    description_en TEXT NOT NULL
);
"""


def normalize_fen(fen: str) -> str:
    """Return the first 4 FEN fields (pieces, turn, castling, en passant) for transposition matching."""
    parts = fen.strip().split()
    if len(parts) < 4:
        raise ValueError(f"Invalid FEN: {fen!r}")
    return " ".join(parts[:4])


def get_connection(db_path: Path = DB_PATH) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def _migrate_explanation_cache(conn: sqlite3.Connection) -> None:
    cols = {
        row["name"]
        for row in conn.execute("PRAGMA table_info(explanation_cache)").fetchall()
    }
    if not cols or "language" in cols:
        return

    conn.executescript(
        """
        CREATE TABLE explanation_cache_v2 (
            fen_key TEXT NOT NULL,
            player_uci TEXT NOT NULL,
            best_uci TEXT NOT NULL,
            engine_depth INTEGER NOT NULL,
            model_name TEXT NOT NULL,
            language TEXT NOT NULL DEFAULT 'pl',
            explanation TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (fen_key, player_uci, best_uci, engine_depth, model_name, language)
        );
        INSERT INTO explanation_cache_v2
            (fen_key, player_uci, best_uci, engine_depth, model_name, language, explanation, created_at)
        SELECT fen_key, player_uci, best_uci, engine_depth, model_name, 'pl', explanation_pl, created_at
        FROM explanation_cache;
        DROP TABLE explanation_cache;
        ALTER TABLE explanation_cache_v2 RENAME TO explanation_cache;
        """
    )


def _seed_historical_games(conn: sqlite3.Connection) -> None:
    row = conn.execute("SELECT COUNT(*) AS cnt FROM historical_games").fetchone()
    if row and int(row["cnt"]) > 0:
        return

    from app.historical_games_data import HISTORICAL_GAMES

    conn.executemany(
        """
        INSERT INTO historical_games
            (title_pl, title_en, white, black, year, event, category, fen, description_pl, description_en)
        VALUES
            (:title_pl, :title_en, :white, :black, :year, :event, :category, :fen, :description_pl, :description_en)
        """,
        HISTORICAL_GAMES,
    )


def init_db(db_path: Path = DB_PATH) -> None:
    with get_connection(db_path) as conn:
        conn.executescript(SCHEMA_SQL)
        _migrate_explanation_cache(conn)
        _seed_historical_games(conn)


def list_historical_games(
    query: str = "",
    category: str = "",
    db_path: Path = DB_PATH,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []

    if category.strip():
        clauses.append("LOWER(category) = LOWER(?)")
        params.append(category.strip())

    if query.strip():
        clauses.append(
            "(LOWER(title_pl) LIKE LOWER(?) OR LOWER(title_en) LIKE LOWER(?) "
            "OR LOWER(white) LIKE LOWER(?) OR LOWER(black) LIKE LOWER(?) "
            "OR LOWER(event) LIKE LOWER(?) OR CAST(year AS TEXT) LIKE ?)"
        )
        q_like = f"%{query.strip()}%"
        params.extend([q_like] * 6)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT id, title_pl, title_en, white, black, year, event, category, fen, description_pl, description_en
        FROM historical_games
        {where_sql}
        ORDER BY year DESC, id ASC
    """
    with get_connection(db_path) as conn:
        rows = conn.execute(sql, params).fetchall()
        return [dict(r) for r in rows]


def count_openings(db_path: Path = DB_PATH) -> int:
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT COUNT(*) AS cnt FROM openings").fetchone()
        return int(row["cnt"]) if row else 0


def search_openings(
    query: str = "",
    eco: str = "",
    limit: int = 30,
    db_path: Path = DB_PATH,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []

    if eco.strip():
        clauses.append("UPPER(eco) LIKE UPPER(?)")
        params.append(f"{eco.strip()}%")

    if query.strip():
        clauses.append("(LOWER(name) LIKE LOWER(?) OR UPPER(eco) LIKE UPPER(?))")
        q_like = f"%{query.strip()}%"
        params.extend([q_like, q_like])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT id, eco, name, pgn, final_fen_key
        FROM openings
        {where_sql}
        ORDER BY eco ASC, LENGTH(pgn) ASC, name ASC
        LIMIT ?
    """
    params.append(limit)

    with get_connection(db_path) as conn:
        rows = conn.execute(sql, params).fetchall()
        return [dict(r) for r in rows]


def get_opening_by_id(opening_id: int, db_path: Path = DB_PATH) -> dict[str, Any] | None:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT id, eco, name, pgn, final_fen_key FROM openings WHERE id = ?",
            (opening_id,),
        ).fetchone()
        return dict(row) if row else None


def get_book_moves(fen_key: str, db_path: Path = DB_PATH) -> list[dict[str, Any]]:
    sql = """
        SELECT
            bm.fen_key,
            bm.uci_move,
            bm.san_move,
            bm.opening_id,
            bm.weight,
            o.name AS opening_name,
            o.eco AS opening_eco
        FROM book_moves bm
        LEFT JOIN openings o ON o.id = bm.opening_id
        WHERE bm.fen_key = ?
        ORDER BY bm.weight DESC, bm.uci_move ASC
    """
    with get_connection(db_path) as conn:
        rows = conn.execute(sql, (fen_key,)).fetchall()
        return [dict(r) for r in rows]


def get_opening_for_fen(fen_key: str, db_path: Path = DB_PATH) -> dict[str, Any] | None:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT id, eco, name, pgn, final_fen_key FROM openings WHERE final_fen_key = ? ORDER BY LENGTH(pgn) ASC LIMIT 1",
            (fen_key,),
        ).fetchone()
        return dict(row) if row else None


def get_cached_explanation(
    fen_key: str,
    player_uci: str,
    best_uci: str,
    engine_depth: int,
    model_name: str,
    language: str = "pl",
    db_path: Path = DB_PATH,
) -> str | None:
    with get_connection(db_path) as conn:
        row = conn.execute(
            """
            SELECT explanation
            FROM explanation_cache
            WHERE fen_key = ?
              AND player_uci = ?
              AND best_uci = ?
              AND engine_depth = ?
              AND model_name = ?
              AND language = ?
            """,
            (fen_key, player_uci, best_uci, engine_depth, model_name, language),
        ).fetchone()
        return str(row["explanation"]) if row else None


def save_cached_explanation(
    fen_key: str,
    player_uci: str,
    best_uci: str,
    engine_depth: int,
    model_name: str,
    explanation: str,
    language: str = "pl",
    db_path: Path = DB_PATH,
) -> None:
    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO explanation_cache
                (fen_key, player_uci, best_uci, engine_depth, model_name, language, explanation)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (fen_key, player_uci, best_uci, engine_depth, model_name, language, explanation),
        )
