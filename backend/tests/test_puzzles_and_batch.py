"""Unit and integration tests for batch game analysis and puzzle generation/solving."""

from __future__ import annotations

import asyncio
from pathlib import Path

import chess.engine
from fastapi.testclient import TestClient

from app.batch_analyzer import analyze_single_game
from app.config import STOCKFISH_PATH
from app.db import (
    delete_imported_account,
    get_import_summary,
    init_db,
    insert_puzzles_for_game,
    list_pending_games,
    list_puzzles,
    mark_game_analyzed,
    upsert_imported_games,
)
from app.main import app


FOOLS_MATE_PGN = """[Event "Test Game"]
[Site "https://lichess.org/test123"]
[White "blunderer"]
[Black "opponent"]
[Result "0-1"]

1. f3 e5 2. g4 Qh4# 0-1
"""


def test_batch_analyze_detects_fools_mate_blunder(tmp_path: Path):
    db_file = tmp_path / "test_puzzles.db"
    init_db(db_file)

    inserted = upsert_imported_games(
        [
            {
                "platform": "lichess",
                "username": "blunderer",
                "external_id": "test123",
                "url": "https://lichess.org/test123",
                "white": "blunderer",
                "black": "opponent",
                "player_color": "white",
                "result": "0-1",
                "time_class": "blitz",
                "played_at": "2027-01-01 12:00",
                "pgn": FOOLS_MATE_PGN,
            }
        ],
        db_path=db_file,
    )
    assert inserted == 1

    # Duplicate insert should be ignored
    assert (
        upsert_imported_games(
            [
                {
                    "platform": "lichess",
                    "username": "blunderer",
                    "external_id": "test123",
                    "url": "https://lichess.org/test123",
                    "white": "blunderer",
                    "black": "opponent",
                    "player_color": "white",
                    "result": "0-1",
                    "time_class": "blitz",
                    "played_at": "2027-01-01 12:00",
                    "pgn": FOOLS_MATE_PGN,
                }
            ],
            db_path=db_file,
        )
        == 0
    )

    pending = list_pending_games(platform="lichess", username="blunderer", db_path=db_file)
    assert len(pending) == 1
    game_row = pending[0]

    async def _run():
        _, engine = await chess.engine.popen_uci(STOCKFISH_PATH)
        try:
            return await analyze_single_game(engine, game_row, depth=10, time_limit=0.15)
        finally:
            await engine.quit()

    puzzles = asyncio.run(_run())
    assert puzzles is not None
    assert len(puzzles) >= 1

    blunder = next((p for p in puzzles if p["played_uci"] == "g2g4"), None)
    assert blunder is not None
    assert blunder["classification"] == "Blunder"
    assert blunder["win_pct_loss"] > 20.0
    assert blunder["move_number"] == 2
    assert len(blunder["pv_san"]) >= 2

    created = insert_puzzles_for_game(puzzles, db_path=db_file)
    assert created == len(puzzles)
    mark_game_analyzed(game_row["id"], mistakes_count=len(puzzles), db_path=db_file)

    rows, total, pending_cnt, solved_cnt = list_puzzles(
        platform="lichess",
        username="blunderer",
        classifications=["Mistake", "Blunder"],
        status="pending",
        db_path=db_file,
    )
    assert total >= 1
    assert pending_cnt == total
    assert solved_cnt == 0
    assert any(r["played_uci"] == "g2g4" for r in rows)

    summary = get_import_summary(db_path=db_file)
    assert summary["total_games"] == 1
    assert summary["analyzed_games"] == 1
    assert summary["pending_games"] == 0
    assert len(summary["accounts"]) == 1

    deleted = delete_imported_account("lichess", "blunderer", db_path=db_file)
    assert deleted == 1
    assert get_import_summary(db_path=db_file)["total_puzzles"] == 0


def test_puzzles_api_endpoints_and_attempt():
    with TestClient(app) as client:
        # Check status endpoint
        st = client.get("/api/import/status")
        assert st.status_code == 200
        body = st.json()
        assert "job" in body and "summary" in body

        # Seed a test game & puzzle directly in app DB, then clean up at the end
        from app.config import DB_PATH

        upsert_imported_games(
            [
                {
                    "platform": "lichess",
                    "username": "__test_api_user__",
                    "external_id": "__test_ext_1__",
                    "url": "https://lichess.org/__test_ext_1__",
                    "white": "__test_api_user__",
                    "black": "opponent",
                    "player_color": "white",
                    "result": "0-1",
                    "time_class": "rapid",
                    "played_at": "2027-01-01 12:00",
                    "pgn": FOOLS_MATE_PGN,
                }
            ],
            db_path=DB_PATH,
        )
        pending = list_pending_games(
            platform="lichess", username="__test_api_user__", db_path=DB_PATH
        )
        game_id = pending[0]["id"]
        mark_game_analyzed(game_id, mistakes_count=1, db_path=DB_PATH)
        insert_puzzles_for_game(
            [
                {
                    "game_id": game_id,
                    "platform": "lichess",
                    "username": "__test_api_user__",
                    "player_color": "white",
                    "ply": 3,
                    "move_number": 2,
                    "fen_before": "rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2",
                    "played_uci": "g2g4",
                    "played_san": "g4",
                    "best_uci": "e2e4",
                    "best_san": "e4",
                    "classification": "Blunder",
                    "win_pct_loss": 45.0,
                    "eval_before_cp": -50,
                    "eval_after_cp": -10000,
                    "pv_san": ["g4", "Qh4#"],
                    "pv_uci": ["g2g4", "d8h4"],
                    "best_pv_san": ["e4"],
                    "engine_depth": 16,
                }
            ],
            db_path=DB_PATH,
        )

        try:
            res = client.get(
                "/api/puzzles?platform=lichess&username=__test_api_user__&classification=Blunder&status=pending"
            )
            assert res.status_code == 200
            data = res.json()
            assert data["total"] == 1
            puzzle_id = data["puzzles"][0]["id"]

            # Wrong attempt (repeating g2g4)
            wrong = client.post(
                f"/api/puzzles/{puzzle_id}/attempt",
                json={"player_move_uci": "g2g4", "mode": "strict"},
            )
            assert wrong.status_code == 200
            wdata = wrong.json()
            assert wdata["accepted"] is False
            assert wdata["puzzle_solved"] is False
            assert wdata["attempts"] == 1

            # Good attempt (e2e4 or e2e3 or d2d4)
            good = client.post(
                f"/api/puzzles/{puzzle_id}/attempt",
                json={"player_move_uci": "e2e4", "mode": "relaxed"},
            )
            assert good.status_code == 200
            gdata = good.json()
            assert gdata["accepted"] is True
            assert gdata["puzzle_solved"] is True
            assert gdata["puzzle_status"] == "solved"
            assert gdata["attempts"] == 2
        finally:
            del_res = client.delete(
                "/api/import/account?platform=lichess&username=__test_api_user__"
            )
            assert del_res.status_code == 200
            assert del_res.json()["deleted_games"] == 1
