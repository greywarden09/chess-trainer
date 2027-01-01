"""Integration tests for FastAPI endpoints with real Stockfish engine and SQLite."""

from __future__ import annotations

import chess
from fastapi.testclient import TestClient

from app.main import app


def test_health_and_openings_search():
    with TestClient(app) as client:
        res = client.get("/api/health")
        assert res.status_code == 200
        data = res.json()
        assert data["status"] == "ok"
        assert data["engine_running"] is True
        assert data["openings_count"] > 1000

        search_res = client.get("/api/openings/search?q=Sicilian")
        assert search_res.status_code == 200
        openings = search_res.json()["openings"]
        assert len(openings) > 0
        assert any("Sicilian" in o["name"] for o in openings)


def test_evaluate_best_and_blunder_and_bot_move():
    with TestClient(app) as client:
        start_fen = chess.Board().fen()

        res_good = client.post(
            "/api/game/evaluate",
            json={"fen": start_fen, "player_move_uci": "e2e4", "mode": "strict"},
        )
        assert res_good.status_code == 200
        good_data = res_good.json()
        assert good_data["accepted"] is True
        assert good_data["classification"] in ("Best", "Good")

        board = chess.Board()
        board.push_san("f3")
        board.push_san("e5")
        res_blunder = client.post(
            "/api/game/evaluate",
            json={"fen": board.fen(), "player_move_uci": "g2g4", "mode": "strict"},
        )
        assert res_blunder.status_code == 200
        blunder_data = res_blunder.json()
        assert blunder_data["accepted"] is False
        assert blunder_data["classification"] == "Blunder"
        assert blunder_data["win_pct_loss"] > 20.0
        assert len(blunder_data["pv_san"]) >= 2

        for elo in (800, 1500, "Max"):
            bot_res = client.post(
                "/api/game/bot-move",
                json={"fen": start_fen, "bot_elo": elo},
            )
            assert bot_res.status_code == 200
            bot_data = bot_res.json()
            assert len(bot_data["move_uci"]) >= 4
            assert len(bot_data["move_san"]) >= 2


def test_openings_move_in_book_and_out_of_book():
    with TestClient(app) as client:
        start_fen = chess.Board().fen()

        res = client.post(
            "/api/openings/move",
            json={
                "fen": start_fen,
                "strategy": "mainline",
                "player_move_uci": "e2e4",
            },
        )
        assert res.status_code == 200
        data = res.json()
        assert data["player_in_book"] is True
        assert data["in_book"] is True
        assert data["selected_move_uci"] is not None

        board = chess.Board()
        for san in ("e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6"):
            board.push_san(san)
        res_oob = client.post(
            "/api/openings/move",
            json={
                "fen": board.fen(),
                "strategy": "mainline",
                "player_move_uci": "h2h4",
            },
        )
        assert res_oob.status_code == 200
        oob_data = res_oob.json()
        assert oob_data["player_in_book"] is False
        assert len(oob_data["moves"]) > 0


def test_historical_positions_valid_fens_and_filters():
    with TestClient(app) as client:
        res = client.get("/api/positions/historical")
        assert res.status_code == 200
        games = res.json()["games"]
        assert len(games) >= 12
        for g in games:
            board = chess.Board(g["fen"])
            assert board.is_valid(), f"Invalid FEN in historical game {g['title_en']}"

        endgames = client.get("/api/positions/historical?category=endgame").json()["games"]
        assert len(endgames) >= 4
        assert all(g["category"] == "endgame" for g in endgames)

        kasparov = client.get("/api/positions/historical?q=Kasparov").json()["games"]
        assert len(kasparov) >= 1
        assert any("Kasparov" in g["white"] for g in kasparov)
