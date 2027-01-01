"""Tests for SQLite opening schema, transposition matching, and Lichess TSV importer."""

from __future__ import annotations

from pathlib import Path

import chess

from app.db import (
    get_book_moves,
    get_cached_explanation,
    init_db,
    normalize_fen,
    save_cached_explanation,
    search_openings,
)
from scripts.import_openings import import_tsv_files


def test_normalize_fen_transposition():
    b1 = chess.Board()
    for san in ("d4", "Nf6", "c4", "e6"):
        b1.push_san(san)

    b2 = chess.Board()
    for san in ("c4", "e6", "d4", "Nf6"):
        b2.push_san(san)

    assert normalize_fen(b1.fen()) == normalize_fen(b2.fen())


def test_import_tsv_transpositions_and_weights(tmp_path: Path):
    tsv_file = tmp_path / "sample.tsv"
    tsv_file.write_text(
        "eco\tname\tpgn\n"
        "E00\tQueen's Pawn: Transposition A\t1. d4 Nf6 2. c4 e6 3. Nc3\n"
        "A13\tEnglish: Transposition B\t1. c4 e6 2. d4 Nf6 3. Nc3\n"
        "B20\tSicilian Defense\t1. e4 c5\n",
        encoding="utf-8",
    )
    db_path = tmp_path / "test.db"
    openings_cnt, edges_cnt = import_tsv_files([tsv_file], db_path=db_path)

    assert openings_cnt == 3
    assert edges_cnt > 0

    board = chess.Board()
    for san in ("c4", "e6", "d4", "Nf6"):
        board.push_san(san)
    moves = get_book_moves(normalize_fen(board.fen()), db_path=db_path)
    assert len(moves) == 1
    assert moves[0]["san_move"] == "Nc3"
    assert moves[0]["weight"] == 2

    sicilian = search_openings(query="Sicilian", db_path=db_path)
    assert len(sicilian) == 1
    assert sicilian[0]["eco"] == "B20"


def test_explanation_cache_roundtrip(tmp_path: Path):
    db_path = tmp_path / "cache.db"
    init_db(db_path)
    fen_key = normalize_fen(chess.Board().fen())

    assert (
        get_cached_explanation(fen_key, "f2f3", "e2e4", 16, "qwen14-claude:latest", "pl", db_path)
        is None
    )

    save_cached_explanation(
        fen_key,
        "f2f3",
        "e2e4",
        16,
        "qwen14-claude:latest",
        "Ruch f3 osłabia przekątną e1-h4.",
        "pl",
        db_path,
    )
    save_cached_explanation(
        fen_key,
        "f2f3",
        "e2e4",
        16,
        "qwen14-claude:latest",
        "The move f3 weakens the e1-h4 diagonal.",
        "en",
        db_path,
    )

    assert (
        get_cached_explanation(fen_key, "f2f3", "e2e4", 16, "qwen14-claude:latest", "pl", db_path)
        == "Ruch f3 osłabia przekątną e1-h4."
    )
    assert (
        get_cached_explanation(fen_key, "f2f3", "e2e4", 16, "qwen14-claude:latest", "en", db_path)
        == "The move f3 weakens the e1-h4 diagonal."
    )
