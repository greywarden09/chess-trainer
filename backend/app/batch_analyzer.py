"""Background batch importer and Stockfish game analyzer for puzzle generation."""

from __future__ import annotations

import asyncio
import io
import uuid
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

import chess
import chess.engine
import chess.pgn

from app.config import (
    DB_PATH,
    EVAL_DEPTH,
    EVAL_HASH_MB,
    EVAL_THREADS,
    EVAL_TIME_LIMIT,
    STOCKFISH_PATH,
)
from app.db import (
    insert_puzzles_for_game,
    list_pending_games,
    mark_game_analyzed,
    upsert_imported_games,
)
from app.engine import _pv_to_san
from app.eval_classifier import MATE_CP, classify_move, score_to_cp
from app.importers import Platform, fetch_games

JobState = Literal["idle", "importing", "analyzing", "completed", "cancelled", "error"]


@dataclass
class BatchJobStatus:
    job_id: str = ""
    status: JobState = "idle"
    platform: str = ""
    username: str = ""
    fetched_games: int = 0
    imported_new: int = 0
    total_to_analyze: int = 0
    analyzed_games: int = 0
    current_game_label: str = ""
    current_move_index: int = 0
    current_game_moves: int = 0
    puzzles_created: int = 0
    error_message: str | None = None
    started_at: str | None = None
    finished_at: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


async def analyze_single_game(
    engine: chess.engine.UciProtocol,
    game_row: dict[str, Any],
    cancel_event: asyncio.Event | None = None,
    on_move_progress: Any = None,
    depth: int = EVAL_DEPTH,
    time_limit: float = EVAL_TIME_LIMIT,
) -> list[dict[str, Any]] | None:
    """Analyze all moves of the target player in a single game PGN.

    Returns a list of puzzle dicts (Inaccuracy / Mistake / Blunder), or None if cancelled.
    """
    pgn_text = game_row.get("pgn") or ""
    parsed = chess.pgn.read_game(io.StringIO(pgn_text))
    if parsed is None:
        return []

    mainline = list(parsed.mainline_moves())
    if not mainline:
        return []

    target_color = chess.WHITE if game_row["player_color"] == "white" else chess.BLACK
    board = parsed.board()
    limit = chess.engine.Limit(depth=depth, time=time_limit)
    puzzles: list[dict[str, Any]] = []
    total_plies = len(mainline)

    for ply_idx, move in enumerate(mainline, start=1):
        if cancel_event and cancel_event.is_set():
            return None

        if on_move_progress:
            on_move_progress(ply_idx, total_plies)

        if move not in board.legal_moves:
            break

        if board.turn != target_color or board.legal_moves.count() <= 1:
            board.push(move)
            continue

        fen_before = board.fen()
        move_number = board.fullmove_number
        player_uci = move.uci()
        player_san = board.san(move)

        before_info = await engine.analyse(board, limit)
        best_pv = list(before_info.get("pv", []))
        if not best_pv:
            board.push(move)
            continue

        best_move = best_pv[0]
        best_uci = best_move.uci()
        best_san = board.san(best_move)
        eval_before_cp = score_to_cp(before_info["score"], target_color)
        engine_depth = int(before_info.get("depth", depth))

        if move == best_move:
            board.push(move)
            continue

        after_board = board.copy()
        after_board.push(move)
        if after_board.is_checkmate():
            eval_after_cp = MATE_CP
            refutation_pv = [move]
        elif after_board.is_game_over():
            eval_after_cp = 0
            refutation_pv = [move]
        else:
            if cancel_event and cancel_event.is_set():
                return None
            after_info = await engine.analyse(after_board, limit)
            eval_after_cp = score_to_cp(after_info["score"], target_color)
            reply_pv = list(after_info.get("pv", []))[:4]
            refutation_pv = [move] + reply_pv

        cr = classify_move(
            eval_before_cp=eval_before_cp,
            eval_after_cp=eval_after_cp,
            player_uci=player_uci,
            best_uci=best_uci,
            mode="strict",
        )

        if cr.classification in ("Inaccuracy", "Mistake", "Blunder"):
            puzzles.append(
                {
                    "game_id": game_row["id"],
                    "platform": game_row["platform"],
                    "username": game_row["username"],
                    "player_color": game_row["player_color"],
                    "ply": ply_idx,
                    "move_number": move_number,
                    "fen_before": fen_before,
                    "played_uci": player_uci,
                    "played_san": player_san,
                    "best_uci": best_uci,
                    "best_san": best_san,
                    "classification": cr.classification,
                    "win_pct_loss": cr.win_pct_loss,
                    "eval_before_cp": eval_before_cp,
                    "eval_after_cp": eval_after_cp,
                    "pv_san": _pv_to_san(board, refutation_pv, max_plies=5),
                    "pv_uci": [m.uci() for m in refutation_pv[:5]],
                    "best_pv_san": _pv_to_san(board, best_pv, max_plies=5),
                    "engine_depth": engine_depth,
                }
            )

        board.push(move)

    return puzzles


class BatchAnalyzerManager:
    """Orchestrates a single background import + Stockfish batch analysis job."""

    def __init__(
        self,
        stockfish_path: str = STOCKFISH_PATH,
        db_path: Path = DB_PATH,
    ) -> None:
        self.stockfish_path = stockfish_path
        self.db_path = db_path
        self._status = BatchJobStatus()
        self._task: asyncio.Task[None] | None = None
        self._cancel_event = asyncio.Event()

    @property
    def is_running(self) -> bool:
        return self._task is not None and not self._task.done()

    def get_status(self) -> BatchJobStatus:
        return self._status

    def start_import_and_analyze(
        self,
        platform: Platform,
        username: str,
        limit: int = 20,
        time_class: str = "",
        analyze: bool = True,
    ) -> BatchJobStatus:
        if self.is_running:
            raise RuntimeError("A batch import/analysis job is already running.")

        uname = username.strip().lower()
        if not uname:
            raise ValueError("Username cannot be empty.")

        self._cancel_event = asyncio.Event()
        self._status = BatchJobStatus(
            job_id=uuid.uuid4().hex[:10],
            status="importing",
            platform=platform,
            username=uname,
            started_at=_utc_now_iso(),
        )
        self._task = asyncio.create_task(
            self._run_import_and_analyze(platform, uname, limit, time_class, analyze)
        )
        return self._status

    def start_analyze_pending(
        self,
        platform: str | None = None,
        username: str | None = None,
    ) -> BatchJobStatus:
        if self.is_running:
            raise RuntimeError("A batch import/analysis job is already running.")

        self._cancel_event = asyncio.Event()
        self._status = BatchJobStatus(
            job_id=uuid.uuid4().hex[:10],
            status="analyzing",
            platform=platform or "",
            username=(username or "").strip().lower(),
            started_at=_utc_now_iso(),
        )
        self._task = asyncio.create_task(
            self._run_analyze_only(platform, username)
        )
        return self._status

    def cancel(self) -> BatchJobStatus:
        if self.is_running:
            self._cancel_event.set()
        return self._status

    async def shutdown(self) -> None:
        if self.is_running and self._task is not None:
            self._cancel_event.set()
            try:
                await asyncio.wait_for(self._task, timeout=5.0)
            except (asyncio.TimeoutError, asyncio.CancelledError):
                self._task.cancel()

    async def _run_import_and_analyze(
        self,
        platform: Platform,
        username: str,
        limit: int,
        time_class: str,
        analyze: bool,
    ) -> None:
        try:
            def _on_fetch_progress(count: int) -> None:
                self._status.fetched_games = count

            games = await fetch_games(
                platform=platform,
                username=username,
                limit=limit,
                time_class=time_class,
                cancel_event=self._cancel_event,
                on_progress=_on_fetch_progress,
            )
            self._status.fetched_games = len(games)
            inserted = upsert_imported_games(games, db_path=self.db_path)
            self._status.imported_new = inserted

            if self._cancel_event.is_set():
                self._status.status = "cancelled"
                self._status.finished_at = _utc_now_iso()
                return

            if analyze:
                await self._analyze_pending_games(platform=platform, username=username)
            else:
                self._status.status = "completed"
                self._status.finished_at = _utc_now_iso()
        except Exception as exc:
            self._status.status = "error"
            self._status.error_message = str(exc)
            self._status.finished_at = _utc_now_iso()

    async def _run_analyze_only(
        self,
        platform: str | None,
        username: str | None,
    ) -> None:
        try:
            await self._analyze_pending_games(platform=platform, username=username)
        except Exception as exc:
            self._status.status = "error"
            self._status.error_message = str(exc)
            self._status.finished_at = _utc_now_iso()

    async def _analyze_pending_games(
        self,
        platform: str | None = None,
        username: str | None = None,
    ) -> None:
        pending = list_pending_games(
            platform=platform,
            username=username,
            db_path=self.db_path,
        )
        self._status.status = "analyzing"
        self._status.total_to_analyze = len(pending)
        self._status.analyzed_games = 0

        if not pending:
            self._status.status = "completed"
            self._status.finished_at = _utc_now_iso()
            return

        engine: chess.engine.UciProtocol | None = None
        try:
            _, engine = await chess.engine.popen_uci(self.stockfish_path)
            await engine.configure({"Threads": EVAL_THREADS, "Hash": EVAL_HASH_MB})

            for game_row in pending:
                if self._cancel_event.is_set():
                    self._status.status = "cancelled"
                    self._status.finished_at = _utc_now_iso()
                    return

                self._status.current_game_label = f"{game_row['white']} vs {game_row['black']}"
                self._status.current_move_index = 0
                self._status.current_game_moves = 0

                def _on_move(ply: int, total: int) -> None:
                    self._status.current_move_index = ply
                    self._status.current_game_moves = total

                puzzles = await analyze_single_game(
                    engine=engine,
                    game_row=game_row,
                    cancel_event=self._cancel_event,
                    on_move_progress=_on_move,
                )

                if puzzles is None:
                    self._status.status = "cancelled"
                    self._status.finished_at = _utc_now_iso()
                    return

                created = insert_puzzles_for_game(puzzles, db_path=self.db_path)
                mark_game_analyzed(
                    game_id=game_row["id"],
                    mistakes_count=len(puzzles),
                    analyzed_state=1,
                    db_path=self.db_path,
                )
                self._status.puzzles_created += created
                self._status.analyzed_games += 1

            self._status.status = "completed"
            self._status.current_game_label = ""
            self._status.finished_at = _utc_now_iso()
        finally:
            if engine is not None:
                try:
                    await engine.quit()
                except Exception:
                    pass
