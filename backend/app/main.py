"""FastAPI application for Chess Trainer v2.0."""

from __future__ import annotations

import io
import random
from contextlib import asynccontextmanager
from typing import Any

import chess
import chess.pgn
import httpx
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from app.batch_analyzer import BatchAnalyzerManager
from app.config import DB_PATH, OLLAMA_MODEL
from app.db import (
    count_openings,
    delete_imported_account,
    get_book_moves,
    get_import_summary,
    get_opening_by_id,
    get_opening_for_fen,
    get_puzzle_by_id,
    init_db,
    list_historical_games,
    list_puzzles,
    normalize_fen,
    record_puzzle_attempt,
    search_openings,
    update_puzzle_status,
)
from app.engine import EngineManager
from app.ollama_client import check_ollama_health, explain_mistake
from app.schemas import (
    AnalyzePendingRequest,
    BatchJobStatusSchema,
    BookMoveItem,
    BotMoveRequest,
    BotMoveResponse,
    EvaluateRequest,
    EvaluateResponse,
    ExplainRequest,
    ExplainResponse,
    HistoricalGameItem,
    HistoricalGamesResponse,
    ImportStartRequest,
    ImportStatusResponse,
    ImportSummarySchema,
    OpeningItem,
    OpeningMoveRequest,
    OpeningMoveResponse,
    OpeningSearchResponse,
    PuzzleAttemptRequest,
    PuzzleAttemptResponse,
    PuzzleItem,
    PuzzleListResponse,
    PuzzleStatusUpdateRequest,
)

engine_manager = EngineManager()
batch_manager = BatchAnalyzerManager(db_path=DB_PATH)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db(DB_PATH)
    await engine_manager.start()
    try:
        yield
    finally:
        await batch_manager.shutdown()
        await engine_manager.stop()


app = FastAPI(title="Chess Trainer v2.0 API", version="2.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _extract_opening_line_map(pgn_text: str) -> dict[str, tuple[str, str]]:
    """Replay an opening PGN and map each fen_key to (uci_move, san_move)."""
    game = chess.pgn.read_game(io.StringIO(pgn_text))
    if game is None:
        return {}
    board = game.board()
    line_map: dict[str, tuple[str, str]] = {}
    for move in game.mainline_moves():
        line_map[normalize_fen(board.fen())] = (move.uci(), board.san(move))
        board.push(move)
    return line_map


def _to_book_items(rows: list[dict[str, Any]]) -> list[BookMoveItem]:
    return [
        BookMoveItem(
            uci_move=r["uci_move"],
            san_move=r["san_move"],
            weight=r["weight"],
            opening_name=r["opening_name"],
            opening_eco=r["opening_eco"],
        )
        for r in rows
    ]


def _resolve_opening_meta(
    fen_key: str,
    selected_opening: dict[str, Any] | None,
    moves_list: list[BookMoveItem],
) -> tuple[str | None, str | None]:
    exact = get_opening_for_fen(fen_key, db_path=DB_PATH)
    if exact:
        return exact["name"], exact["eco"]
    if selected_opening:
        return selected_opening["name"], selected_opening["eco"]
    if moves_list:
        return moves_list[0].opening_name, moves_list[0].opening_eco
    return None, None


def _allowed_player_moves(
    fen_key: str,
    strategy: str,
    selected_opening: dict[str, Any] | None,
    line_map: dict[str, tuple[str, str]],
) -> list[BookMoveItem]:
    expected = line_map.get(fen_key)
    if strategy == "mainline" and expected is not None:
        return [
            BookMoveItem(
                uci_move=expected[0],
                san_move=expected[1],
                weight=999,
                opening_name=selected_opening["name"] if selected_opening else None,
                opening_eco=selected_opening["eco"] if selected_opening else None,
            )
        ]
    return _to_book_items(get_book_moves(fen_key, db_path=DB_PATH))


def _pick_book_reply(
    moves_list: list[BookMoveItem],
    strategy: str,
) -> BookMoveItem:
    if strategy == "mainline":
        return moves_list[0]
    weights = [max(1, m.weight) for m in moves_list]
    return random.choices(moves_list, weights=weights, k=1)[0]


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "engine_running": engine_manager.is_running,
        "openings_count": count_openings(DB_PATH),
        "ollama_available": await check_ollama_health(),
        "ollama_model": OLLAMA_MODEL,
    }


@app.post("/api/game/evaluate", response_model=EvaluateResponse)
async def evaluate_move(req: EvaluateRequest):
    try:
        out = await engine_manager.evaluate_move(
            fen=req.fen,
            player_move_uci=req.player_move_uci,
            mode=req.mode,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Engine evaluation error: {exc}") from exc

    cr = out.classification_result
    return EvaluateResponse(
        classification=cr.classification,
        accepted=cr.accepted,
        win_pct_loss=cr.win_pct_loss,
        win_pct_before=cr.win_pct_before,
        win_pct_after=cr.win_pct_after,
        eval_before_cp=out.eval_before_cp,
        eval_after_cp=out.eval_after_cp,
        best_move_uci=out.best_move_uci,
        best_move_san=out.best_move_san,
        player_move_san=out.player_move_san,
        pv_san=out.pv_san,
        pv_uci=out.pv_uci,
        best_pv_san=out.best_pv_san,
        engine_depth=out.engine_depth,
    )


@app.post("/api/game/bot-move", response_model=BotMoveResponse)
async def bot_move(req: BotMoveRequest):
    try:
        move_uci, move_san = await engine_manager.get_bot_move(
            fen=req.fen,
            bot_elo=req.bot_elo,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Bot engine error: {exc}") from exc

    return BotMoveResponse(move_uci=move_uci, move_san=move_san)


@app.post("/api/explain", response_model=ExplainResponse)
async def explain(req: ExplainRequest):
    try:
        explanation, lang, cached, model_name = await explain_mistake(
            fen=req.fen,
            player_uci=req.player_uci,
            best_uci=req.best_uci,
            eval_before_cp=req.eval_before_cp,
            eval_after_cp=req.eval_after_cp,
            pv_san=req.pv_san,
            best_pv_san=req.best_pv_san,
            engine_depth=req.engine_depth,
            language=req.language,
            db_path=DB_PATH,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Ollama unavailable ({exc}).",
        ) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Explanation error: {exc}") from exc

    return ExplainResponse(
        explanation=explanation,
        language=lang,
        cached=cached,
        model_name=model_name,
    )


@app.get("/api/openings/search", response_model=OpeningSearchResponse)
async def openings_search(
    q: str = Query(default="", description="Search by opening name or ECO"),
    eco: str = Query(default="", description="Filter by ECO prefix"),
    limit: int = Query(default=30, ge=1, le=100),
):
    rows = search_openings(query=q, eco=eco, limit=limit, db_path=DB_PATH)
    return OpeningSearchResponse(openings=[OpeningItem(**r) for r in rows])


@app.get("/api/positions/historical", response_model=HistoricalGamesResponse)
async def historical_positions(
    q: str = Query(default="", description="Search by player, title, event, or year"),
    category: str = Query(default="", description="Filter by category (endgame, attack, tactics)"),
):
    rows = list_historical_games(query=q, category=category, db_path=DB_PATH)
    return HistoricalGamesResponse(games=[HistoricalGameItem(**r) for r in rows])


@app.post("/api/openings/move", response_model=OpeningMoveResponse)
async def openings_move(req: OpeningMoveRequest):
    try:
        board = chess.Board(req.fen)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid FEN: {exc}") from exc

    selected = (
        get_opening_by_id(req.opening_id, db_path=DB_PATH)
        if req.opening_id is not None
        else None
    )
    line_map = _extract_opening_line_map(selected["pgn"]) if selected else {}

    if req.player_move_uci is not None:
        fen_before = normalize_fen(board.fen())
        allowed = _allowed_player_moves(fen_before, req.strategy, selected, line_map)
        if not any(m.uci_move == req.player_move_uci for m in allowed):
            name, eco = _resolve_opening_meta(fen_before, selected, allowed)
            return OpeningMoveResponse(
                in_book=bool(allowed),
                player_in_book=False,
                moves=allowed,
                opening_name=name,
                opening_eco=eco,
                line_completed=not allowed,
            )

        move_obj = chess.Move.from_uci(req.player_move_uci)
        if move_obj not in board.legal_moves:
            raise HTTPException(status_code=400, detail=f"Illegal move: {req.player_move_uci}")
        board.push(move_obj)

    fen_key = normalize_fen(board.fen())
    moves_list = _to_book_items(get_book_moves(fen_key, db_path=DB_PATH))
    opening_name, opening_eco = _resolve_opening_meta(fen_key, selected, moves_list)
    expected_reply = line_map.get(fen_key)

    if req.strategy == "mainline" and expected_reply is not None:
        reply_uci, reply_san = expected_reply
        fallback = [
            BookMoveItem(
                uci_move=reply_uci,
                san_move=reply_san,
                weight=1,
                opening_name=opening_name,
                opening_eco=opening_eco,
            )
        ]
        return OpeningMoveResponse(
            in_book=True,
            player_in_book=True,
            moves=moves_list or fallback,
            selected_move_uci=reply_uci,
            selected_move_san=reply_san,
            opening_name=opening_name,
            opening_eco=opening_eco,
            line_completed=False,
        )

    reached_target_end = (
        req.strategy == "mainline"
        and selected is not None
        and fen_key == selected["final_fen_key"]
    )
    if reached_target_end or not moves_list:
        return OpeningMoveResponse(
            in_book=False,
            player_in_book=True,
            moves=moves_list,
            opening_name=opening_name,
            opening_eco=opening_eco,
            line_completed=True,
        )

    chosen = _pick_book_reply(moves_list, req.strategy)
    return OpeningMoveResponse(
        in_book=True,
        player_in_book=True,
        moves=moves_list,
        selected_move_uci=chosen.uci_move,
        selected_move_san=chosen.san_move,
        opening_name=opening_name,
        opening_eco=opening_eco,
        line_completed=False,
    )


def _build_import_status_response() -> ImportStatusResponse:
    return ImportStatusResponse(
        job=BatchJobStatusSchema(**batch_manager.get_status().to_dict()),
        summary=ImportSummarySchema(**get_import_summary(db_path=DB_PATH)),
    )


@app.post("/api/import/start", response_model=ImportStatusResponse)
async def import_start(req: ImportStartRequest):
    try:
        batch_manager.start_import_and_analyze(
            platform=req.platform,
            username=req.username,
            limit=req.limit,
            time_class=req.time_class,
            analyze=req.analyze,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return _build_import_status_response()


@app.post("/api/import/analyze-pending", response_model=ImportStatusResponse)
async def import_analyze_pending(req: AnalyzePendingRequest | None = None):
    try:
        batch_manager.start_analyze_pending(
            platform=req.platform if req else None,
            username=req.username if req else None,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return _build_import_status_response()


@app.get("/api/import/status", response_model=ImportStatusResponse)
async def import_status():
    return _build_import_status_response()


@app.post("/api/import/cancel", response_model=ImportStatusResponse)
async def import_cancel():
    batch_manager.cancel()
    return _build_import_status_response()


@app.delete("/api/import/account")
async def import_delete_account(
    platform: str = Query(..., description="chesscom or lichess"),
    username: str = Query(..., description="username to delete"),
):
    if batch_manager.is_running:
        raise HTTPException(status_code=409, detail="Cannot delete while a batch job is running.")
    deleted = delete_imported_account(platform=platform, username=username, db_path=DB_PATH)
    return {"deleted_games": deleted}


@app.get("/api/puzzles", response_model=PuzzleListResponse)
async def puzzles_list(
    platform: str = Query(default=""),
    username: str = Query(default=""),
    classification: str = Query(default="Mistake,Blunder"),
    status: str = Query(default="pending"),
    color: str = Query(default=""),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
):
    cls_list = [
        c.strip()
        for c in classification.split(",")
        if c.strip() in ("Inaccuracy", "Mistake", "Blunder")
    ]
    rows, total, pending_count, solved_count = list_puzzles(
        platform=platform,
        username=username,
        classifications=cls_list or None,
        status=status,
        color=color,
        limit=limit,
        offset=offset,
        db_path=DB_PATH,
    )
    return PuzzleListResponse(
        puzzles=[PuzzleItem(**r) for r in rows],
        total=total,
        pending_count=pending_count,
        solved_count=solved_count,
    )


@app.post("/api/puzzles/{puzzle_id}/attempt", response_model=PuzzleAttemptResponse)
async def puzzle_attempt(puzzle_id: int, req: PuzzleAttemptRequest):
    puzzle = get_puzzle_by_id(puzzle_id, db_path=DB_PATH)
    if puzzle is None:
        raise HTTPException(status_code=404, detail="Puzzle not found.")

    try:
        out = await engine_manager.evaluate_move(
            fen=puzzle["fen_before"],
            player_move_uci=req.player_move_uci,
            mode=req.mode,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Engine evaluation error: {exc}") from exc

    cr = out.classification_result
    attempts, status = record_puzzle_attempt(
        puzzle_id=puzzle_id,
        solved=cr.accepted,
        db_path=DB_PATH,
    )
    return PuzzleAttemptResponse(
        puzzle_id=puzzle_id,
        puzzle_solved=cr.accepted,
        puzzle_status=status,
        attempts=attempts,
        classification=cr.classification,
        accepted=cr.accepted,
        win_pct_loss=cr.win_pct_loss,
        win_pct_before=cr.win_pct_before,
        win_pct_after=cr.win_pct_after,
        eval_before_cp=out.eval_before_cp,
        eval_after_cp=out.eval_after_cp,
        best_move_uci=out.best_move_uci,
        best_move_san=out.best_move_san,
        player_move_san=out.player_move_san,
        pv_san=out.pv_san,
        pv_uci=out.pv_uci,
        best_pv_san=out.best_pv_san,
        engine_depth=out.engine_depth,
    )


@app.patch("/api/puzzles/{puzzle_id}")
async def puzzle_update_status(puzzle_id: int, req: PuzzleStatusUpdateRequest):
    ok = update_puzzle_status(puzzle_id=puzzle_id, status=req.status, db_path=DB_PATH)
    if not ok:
        raise HTTPException(status_code=404, detail="Puzzle not found.")
    return {"id": puzzle_id, "status": req.status}
