#!/usr/bin/env python3
"""Import Lichess chess-openings TSV files into SQLite with transposition support via fen_key."""

from __future__ import annotations

import argparse
import csv
import io
import sys
import urllib.request
from pathlib import Path

import chess.pgn

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import DATA_DIR, DB_PATH
from app.db import get_connection, init_db, normalize_fen

LICHESS_BASE_URL = "https://raw.githubusercontent.com/lichess-org/chess-openings/master"
TSV_FILES = ("a.tsv", "b.tsv", "c.tsv", "d.tsv", "e.tsv")
DEFAULT_TSV_DIR = DATA_DIR / "openings_tsv"


def ensure_tsv_files(tsv_dir: Path, force_download: bool = False) -> list[Path]:
    """Download Lichess TSV files into tsv_dir if missing."""
    tsv_dir.mkdir(parents=True, exist_ok=True)
    paths: list[Path] = []
    for filename in TSV_FILES:
        target = tsv_dir / filename
        if force_download or not target.exists() or target.stat().st_size == 0:
            url = f"{LICHESS_BASE_URL}/{filename}"
            print(f"Downloading {url} ...")
            req = urllib.request.Request(
                url, headers={"User-Agent": "chess-trainer-v2-importer/1.0"}
            )
            with urllib.request.urlopen(req, timeout=60) as resp:
                target.write_bytes(resp.read())
        paths.append(target)
    return paths


def _replay_pgn_edges(pgn: str) -> tuple[list[tuple[str, str, str]], str] | None:
    game = chess.pgn.read_game(io.StringIO(pgn))
    if game is None:
        return None
    board = game.board()
    edges: list[tuple[str, str, str]] = []
    for move in game.mainline_moves():
        if move not in board.legal_moves:
            return None
        edges.append((normalize_fen(board.fen()), move.uci(), board.san(move)))
        board.push(move)
    if not edges:
        return None
    return edges, normalize_fen(board.fen())


def import_tsv_files(tsv_paths: list[Path], db_path: Path = DB_PATH) -> tuple[int, int]:
    """Rebuild openings and book_moves tables from TSV files while preserving explanation_cache."""
    init_db(db_path)
    openings_count = 0

    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM book_moves")
        conn.execute("DELETE FROM openings")
        conn.execute("DELETE FROM sqlite_sequence WHERE name='openings'")

        for tsv_path in tsv_paths:
            with tsv_path.open("r", encoding="utf-8", newline="") as f:
                for row in csv.DictReader(f, delimiter="\t"):
                    eco = (row.get("eco") or "").strip()
                    name = (row.get("name") or "").strip()
                    pgn = (row.get("pgn") or "").strip()
                    if not (eco and name and pgn):
                        continue

                    replayed = _replay_pgn_edges(pgn)
                    if replayed is None:
                        continue
                    edges, final_fen_key = replayed

                    cur = conn.execute(
                        "INSERT INTO openings (eco, name, pgn, final_fen_key) VALUES (?, ?, ?, ?)",
                        (eco, name, pgn, final_fen_key),
                    )
                    opening_id = cur.lastrowid
                    openings_count += 1

                    for fen_key, uci_move, san_move in edges:
                        conn.execute(
                            """
                            INSERT INTO book_moves (fen_key, uci_move, san_move, opening_id, weight)
                            VALUES (?, ?, ?, ?, 1)
                            ON CONFLICT(fen_key, uci_move) DO UPDATE SET
                                weight = weight + 1
                            """,
                            (fen_key, uci_move, san_move, opening_id),
                        )

        book_moves_count = int(
            conn.execute("SELECT COUNT(*) FROM book_moves").fetchone()[0]
        )

    return openings_count, book_moves_count


def main() -> int:
    parser = argparse.ArgumentParser(description="Import Lichess openings into SQLite.")
    parser.add_argument("--local-dir", type=Path, default=DEFAULT_TSV_DIR)
    parser.add_argument("--db-path", type=Path, default=DB_PATH)
    parser.add_argument("--force-download", action="store_true")
    args = parser.parse_args()

    tsv_paths = ensure_tsv_files(args.local_dir, force_download=args.force_download)
    openings_count, book_moves_count = import_tsv_files(tsv_paths, db_path=args.db_path)
    print(
        f"Imported {openings_count} openings and {book_moves_count} unique book edges into {args.db_path}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
