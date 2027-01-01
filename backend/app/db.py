"""SQLite persistence layer (pure SQL, no ORM) for Chess Trainer v2.0."""

from __future__ import annotations

import json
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

CREATE TABLE IF NOT EXISTS imported_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform TEXT NOT NULL,
    username TEXT NOT NULL,
    external_id TEXT NOT NULL,
    url TEXT NOT NULL,
    white TEXT NOT NULL,
    black TEXT NOT NULL,
    player_color TEXT NOT NULL,
    result TEXT NOT NULL,
    time_class TEXT NOT NULL DEFAULT '',
    played_at TEXT NOT NULL DEFAULT '',
    pgn TEXT NOT NULL,
    analyzed INTEGER NOT NULL DEFAULT 0,
    mistakes_count INTEGER NOT NULL DEFAULT 0,
    imported_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(platform, external_id)
);

CREATE INDEX IF NOT EXISTS idx_imported_games_user ON imported_games(platform, username);
CREATE INDEX IF NOT EXISTS idx_imported_games_analyzed ON imported_games(analyzed);

CREATE TABLE IF NOT EXISTS puzzles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL REFERENCES imported_games(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    username TEXT NOT NULL,
    player_color TEXT NOT NULL,
    ply INTEGER NOT NULL,
    move_number INTEGER NOT NULL,
    fen_before TEXT NOT NULL,
    played_uci TEXT NOT NULL,
    played_san TEXT NOT NULL,
    best_uci TEXT NOT NULL,
    best_san TEXT NOT NULL,
    classification TEXT NOT NULL,
    win_pct_loss REAL NOT NULL,
    eval_before_cp INTEGER NOT NULL,
    eval_after_cp INTEGER NOT NULL,
    pv_san TEXT NOT NULL DEFAULT '[]',
    pv_uci TEXT NOT NULL DEFAULT '[]',
    best_pv_san TEXT NOT NULL DEFAULT '[]',
    engine_depth INTEGER NOT NULL DEFAULT 16,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    solved_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(game_id, ply)
);

CREATE INDEX IF NOT EXISTS idx_puzzles_filter ON puzzles(platform, username, status, classification);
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


def upsert_imported_games(
    games: list[dict[str, Any]],
    db_path: Path = DB_PATH,
) -> int:
    """Insert newly fetched games, ignoring duplicates by (platform, external_id). Returns count inserted."""
    if not games:
        return 0
    inserted = 0
    with get_connection(db_path) as conn:
        for g in games:
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO imported_games
                    (platform, username, external_id, url, white, black, player_color,
                     result, time_class, played_at, pgn)
                VALUES
                    (:platform, :username, :external_id, :url, :white, :black, :player_color,
                     :result, :time_class, :played_at, :pgn)
                """,
                g,
            )
            if cur.rowcount > 0:
                inserted += 1
    return inserted


def list_pending_games(
    platform: str | None = None,
    username: str | None = None,
    db_path: Path = DB_PATH,
) -> list[dict[str, Any]]:
    clauses = ["analyzed = 0"]
    params: list[Any] = []
    if platform:
        clauses.append("platform = ?")
        params.append(platform)
    if username:
        clauses.append("username = ?")
        params.append(username.strip().lower())
    sql = f"""
        SELECT id, platform, username, external_id, url, white, black, player_color,
               result, time_class, played_at, pgn
        FROM imported_games
        WHERE {' AND '.join(clauses)}
        ORDER BY played_at DESC, id DESC
    """
    with get_connection(db_path) as conn:
        rows = conn.execute(sql, params).fetchall()
        return [dict(r) for r in rows]


def mark_game_analyzed(
    game_id: int,
    mistakes_count: int,
    analyzed_state: int = 1,
    db_path: Path = DB_PATH,
) -> None:
    with get_connection(db_path) as conn:
        conn.execute(
            """
            UPDATE imported_games
            SET analyzed = ?, mistakes_count = ?
            WHERE id = ?
            """,
            (analyzed_state, mistakes_count, game_id),
        )


def insert_puzzles_for_game(
    puzzles: list[dict[str, Any]],
    db_path: Path = DB_PATH,
) -> int:
    if not puzzles:
        return 0
    inserted = 0
    with get_connection(db_path) as conn:
        for p in puzzles:
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO puzzles
                    (game_id, platform, username, player_color, ply, move_number,
                     fen_before, played_uci, played_san, best_uci, best_san,
                     classification, win_pct_loss, eval_before_cp, eval_after_cp,
                     pv_san, pv_uci, best_pv_san, engine_depth)
                VALUES
                    (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    p["game_id"],
                    p["platform"],
                    p["username"],
                    p["player_color"],
                    p["ply"],
                    p["move_number"],
                    p["fen_before"],
                    p["played_uci"],
                    p["played_san"],
                    p["best_uci"],
                    p["best_san"],
                    p["classification"],
                    p["win_pct_loss"],
                    p["eval_before_cp"],
                    p["eval_after_cp"],
                    json.dumps(p.get("pv_san", [])),
                    json.dumps(p.get("pv_uci", [])),
                    json.dumps(p.get("best_pv_san", [])),
                    p.get("engine_depth", 16),
                ),
            )
            if cur.rowcount > 0:
                inserted += 1
    return inserted


def _hydrate_puzzle_row(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    for field in ("pv_san", "pv_uci", "best_pv_san"):
        raw = d.get(field)
        if isinstance(raw, str):
            try:
                d[field] = json.loads(raw)
            except json.JSONDecodeError:
                d[field] = []
    return d


def list_puzzles(
    platform: str = "",
    username: str = "",
    classifications: list[str] | None = None,
    status: str = "pending",
    color: str = "",
    limit: int = 50,
    offset: int = 0,
    db_path: Path = DB_PATH,
) -> tuple[list[dict[str, Any]], int, int, int]:
    """Return (puzzles, filtered_total, pending_count, solved_count)."""
    base_clauses: list[str] = []
    base_params: list[Any] = []

    if platform.strip():
        base_clauses.append("p.platform = ?")
        base_params.append(platform.strip().lower())
    if username.strip():
        base_clauses.append("p.username = ?")
        base_params.append(username.strip().lower())
    if classifications:
        placeholders = ",".join("?" for _ in classifications)
        base_clauses.append(f"p.classification IN ({placeholders})")
        base_params.extend(classifications)
    if color.strip() in ("white", "black"):
        base_clauses.append("p.player_color = ?")
        base_params.append(color.strip())

    base_where = f"WHERE {' AND '.join(base_clauses)}" if base_clauses else ""

    filter_clauses = list(base_clauses)
    filter_params = list(base_params)
    if status in ("pending", "solved", "skipped"):
        filter_clauses.append("p.status = ?")
        filter_params.append(status)
    filter_where = f"WHERE {' AND '.join(filter_clauses)}" if filter_clauses else ""

    sql = f"""
        SELECT
            p.id, p.game_id, p.platform, p.username, p.player_color,
            p.ply, p.move_number, p.fen_before, p.played_uci, p.played_san,
            p.best_uci, p.best_san, p.classification, p.win_pct_loss,
            p.eval_before_cp, p.eval_after_cp, p.pv_san, p.pv_uci, p.best_pv_san,
            p.engine_depth, p.status, p.attempts, p.solved_at,
            g.url AS game_url, g.white AS game_white, g.black AS game_black,
            g.result AS game_result, g.time_class AS game_time_class,
            g.played_at AS game_played_at
        FROM puzzles p
        JOIN imported_games g ON g.id = p.game_id
        {filter_where}
        ORDER BY p.win_pct_loss DESC, g.played_at DESC, p.id ASC
        LIMIT ? OFFSET ?
    """

    with get_connection(db_path) as conn:
        rows = conn.execute(sql, [*filter_params, limit, offset]).fetchall()
        total_row = conn.execute(
            f"SELECT COUNT(*) AS cnt FROM puzzles p {filter_where}",
            filter_params,
        ).fetchone()
        pending_row = conn.execute(
            f"SELECT COUNT(*) AS cnt FROM puzzles p {base_where}"
            + (" AND p.status = 'pending'" if base_where else " WHERE p.status = 'pending'"),
            base_params,
        ).fetchone()
        solved_row = conn.execute(
            f"SELECT COUNT(*) AS cnt FROM puzzles p {base_where}"
            + (" AND p.status = 'solved'" if base_where else " WHERE p.status = 'solved'"),
            base_params,
        ).fetchone()

    return (
        [_hydrate_puzzle_row(r) for r in rows],
        int(total_row["cnt"]) if total_row else 0,
        int(pending_row["cnt"]) if pending_row else 0,
        int(solved_row["cnt"]) if solved_row else 0,
    )


def get_puzzle_by_id(puzzle_id: int, db_path: Path = DB_PATH) -> dict[str, Any] | None:
    sql = """
        SELECT
            p.id, p.game_id, p.platform, p.username, p.player_color,
            p.ply, p.move_number, p.fen_before, p.played_uci, p.played_san,
            p.best_uci, p.best_san, p.classification, p.win_pct_loss,
            p.eval_before_cp, p.eval_after_cp, p.pv_san, p.pv_uci, p.best_pv_san,
            p.engine_depth, p.status, p.attempts, p.solved_at,
            g.url AS game_url, g.white AS game_white, g.black AS game_black,
            g.result AS game_result, g.time_class AS game_time_class,
            g.played_at AS game_played_at
        FROM puzzles p
        JOIN imported_games g ON g.id = p.game_id
        WHERE p.id = ?
    """
    with get_connection(db_path) as conn:
        row = conn.execute(sql, (puzzle_id,)).fetchone()
        return _hydrate_puzzle_row(row) if row else None


def record_puzzle_attempt(
    puzzle_id: int,
    solved: bool,
    db_path: Path = DB_PATH,
) -> tuple[int, str]:
    with get_connection(db_path) as conn:
        if solved:
            conn.execute(
                """
                UPDATE puzzles
                SET attempts = attempts + 1,
                    status = 'solved',
                    solved_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (puzzle_id,),
            )
        else:
            conn.execute(
                """
                UPDATE puzzles
                SET attempts = attempts + 1
                WHERE id = ?
                """,
                (puzzle_id,),
            )
        row = conn.execute(
            "SELECT attempts, status FROM puzzles WHERE id = ?",
            (puzzle_id,),
        ).fetchone()
        return (int(row["attempts"]), str(row["status"])) if row else (0, "pending")


def update_puzzle_status(
    puzzle_id: int,
    status: str,
    db_path: Path = DB_PATH,
) -> bool:
    with get_connection(db_path) as conn:
        cur = conn.execute(
            """
            UPDATE puzzles
            SET status = ?,
                solved_at = CASE WHEN ? = 'solved' THEN CURRENT_TIMESTAMP ELSE NULL END
            WHERE id = ?
            """,
            (status, status, puzzle_id),
        )
        return cur.rowcount > 0


def get_import_summary(db_path: Path = DB_PATH) -> dict[str, Any]:
    with get_connection(db_path) as conn:
        games_row = conn.execute(
            """
            SELECT
                COUNT(*) AS total_games,
                SUM(CASE WHEN analyzed = 1 THEN 1 ELSE 0 END) AS analyzed_games,
                SUM(CASE WHEN analyzed = 0 THEN 1 ELSE 0 END) AS pending_games
            FROM imported_games
            """
        ).fetchone()
        puzzles_row = conn.execute(
            """
            SELECT
                COUNT(*) AS total_puzzles,
                SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_puzzles,
                SUM(CASE WHEN status = 'solved' THEN 1 ELSE 0 END) AS solved_puzzles
            FROM puzzles
            """
        ).fetchone()
        acct_rows = conn.execute(
            """
            SELECT
                g.platform,
                g.username,
                COUNT(DISTINCT g.id) AS games_count,
                SUM(CASE WHEN g.analyzed = 1 THEN 1 ELSE 0 END) AS analyzed_count,
                (SELECT COUNT(*) FROM puzzles p WHERE p.platform = g.platform AND p.username = g.username) AS puzzles_count,
                (SELECT COUNT(*) FROM puzzles p WHERE p.platform = g.platform AND p.username = g.username AND p.status = 'pending') AS pending_puzzles
            FROM imported_games g
            GROUP BY g.platform, g.username
            ORDER BY MAX(g.imported_at) DESC
            """
        ).fetchall()

    return {
        "total_games": int(games_row["total_games"] or 0) if games_row else 0,
        "analyzed_games": int(games_row["analyzed_games"] or 0) if games_row else 0,
        "pending_games": int(games_row["pending_games"] or 0) if games_row else 0,
        "total_puzzles": int(puzzles_row["total_puzzles"] or 0) if puzzles_row else 0,
        "pending_puzzles": int(puzzles_row["pending_puzzles"] or 0) if puzzles_row else 0,
        "solved_puzzles": int(puzzles_row["solved_puzzles"] or 0) if puzzles_row else 0,
        "accounts": [dict(r) for r in acct_rows],
    }


def delete_imported_account(
    platform: str,
    username: str,
    db_path: Path = DB_PATH,
) -> int:
    with get_connection(db_path) as conn:
        cur = conn.execute(
            "DELETE FROM imported_games WHERE platform = ? AND username = ?",
            (platform.strip().lower(), username.strip().lower()),
        )
        return cur.rowcount
