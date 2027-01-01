"""Dual-instance Stockfish UCI manager (separate full-strength Evaluator and configurable Bot)."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Any, Literal

import chess
import chess.engine

from app.config import (
    EVAL_DEPTH,
    EVAL_HASH_MB,
    EVAL_MULTIPV,
    EVAL_THREADS,
    EVAL_TIME_LIMIT,
    STOCKFISH_PATH,
)
from app.eval_classifier import MATE_CP, ClassificationResult, EvalMode, classify_move, score_to_cp


@dataclass
class EvaluationOutput:
    classification_result: ClassificationResult
    eval_before_cp: int
    eval_after_cp: int
    best_move_uci: str
    best_move_san: str
    player_move_san: str
    pv_uci: list[str]
    pv_san: list[str]
    best_pv_san: list[str]
    engine_depth: int


def _pv_to_san(board: chess.Board, pv: list[chess.Move], max_plies: int = 5) -> list[str]:
    tmp = board.copy()
    sans: list[str] = []
    for move in pv[:max_plies]:
        if move not in tmp.legal_moves:
            break
        sans.append(tmp.san(move))
        tmp.push(move)
    return sans


def _bot_config_for_elo(bot_elo: int | Literal["Max"]) -> tuple[dict[str, Any], chess.engine.Limit]:
    """Return UCI options and search limit for a requested bot Elo preset."""
    if bot_elo == "Max":
        return {"UCI_LimitStrength": False, "Skill Level": 20}, chess.engine.Limit(time=0.45)

    if isinstance(bot_elo, int) and bot_elo < 1320:
        skill, depth = (0, 1) if bot_elo <= 900 else (3, 3)
        return {"UCI_LimitStrength": False, "Skill Level": skill}, chess.engine.Limit(depth=depth)

    elo_val = max(1320, min(3190, int(bot_elo)))
    return {"UCI_LimitStrength": True, "UCI_Elo": elo_val}, chess.engine.Limit(time=0.25)


class EngineManager:
    """Manages two independent Stockfish processes: Evaluator and Bot."""

    def __init__(self, stockfish_path: str = STOCKFISH_PATH) -> None:
        self.stockfish_path = stockfish_path
        self._eval_engine: chess.engine.UciProtocol | None = None
        self._bot_engine: chess.engine.UciProtocol | None = None
        self._eval_lock = asyncio.Lock()
        self._bot_lock = asyncio.Lock()

    @property
    def is_running(self) -> bool:
        return self._eval_engine is not None and self._bot_engine is not None

    async def start(self) -> None:
        if self.is_running:
            return

        _, self._eval_engine = await chess.engine.popen_uci(self.stockfish_path)
        await self._eval_engine.configure({"Threads": EVAL_THREADS, "Hash": EVAL_HASH_MB})

        _, self._bot_engine = await chess.engine.popen_uci(self.stockfish_path)
        await self._bot_engine.configure({"Threads": 1, "Hash": 32})

    async def stop(self) -> None:
        for engine in (self._eval_engine, self._bot_engine):
            if engine is not None:
                try:
                    await engine.quit()
                except Exception:
                    pass
        self._eval_engine = None
        self._bot_engine = None

    async def _score_player_move(
        self,
        board: chess.Board,
        player_move: chess.Move,
        infos: list[chess.engine.InfoDict],
        limit: chess.engine.Limit,
    ) -> tuple[int, list[chess.Move]]:
        assert self._eval_engine is not None
        pov_color = board.turn

        for info in infos:
            pv = info.get("pv")
            if pv and pv[0] == player_move:
                return score_to_cp(info["score"], pov_color), list(pv)[:5]

        after_board = board.copy()
        after_board.push(player_move)
        if after_board.is_checkmate():
            return MATE_CP, [player_move]
        if after_board.is_game_over():
            return 0, [player_move]

        after_info = await self._eval_engine.analyse(after_board, limit)
        reply_pv = list(after_info.get("pv", []))[:4]
        return score_to_cp(after_info["score"], pov_color), [player_move] + reply_pv

    async def evaluate_move(
        self,
        fen: str,
        player_move_uci: str,
        mode: EvalMode = "strict",
    ) -> EvaluationOutput:
        """Evaluate a player's move against full-strength MultiPV Stockfish analysis."""
        if self._eval_engine is None:
            raise RuntimeError("Evaluator engine is not started")

        board = chess.Board(fen)
        try:
            player_move = chess.Move.from_uci(player_move_uci)
        except ValueError as exc:
            raise ValueError(f"Invalid UCI move: {player_move_uci}") from exc

        if player_move not in board.legal_moves:
            raise ValueError(f"Illegal move {player_move_uci} for position {fen}")

        pov_color = board.turn
        player_move_san = board.san(player_move)
        multipv = max(1, min(EVAL_MULTIPV, board.legal_moves.count()))
        limit = chess.engine.Limit(depth=EVAL_DEPTH, time=EVAL_TIME_LIMIT)

        async with self._eval_lock:
            raw_infos = await self._eval_engine.analyse(board, limit, multipv=multipv)
            infos = raw_infos if isinstance(raw_infos, list) else [raw_infos]

            best_info = infos[0]
            best_pv = list(best_info.get("pv", []))
            if not best_pv:
                raise RuntimeError("Stockfish did not return a principal variation")

            best_move = best_pv[0]
            eval_before_cp = score_to_cp(best_info["score"], pov_color)
            eval_after_cp, refutation_pv = await self._score_player_move(
                board, player_move, infos, limit
            )

        best_move_uci = best_move.uci()
        result = classify_move(
            eval_before_cp=eval_before_cp,
            eval_after_cp=eval_after_cp,
            player_uci=player_move_uci,
            best_uci=best_move_uci,
            mode=mode,
        )

        return EvaluationOutput(
            classification_result=result,
            eval_before_cp=eval_before_cp,
            eval_after_cp=eval_after_cp,
            best_move_uci=best_move_uci,
            best_move_san=board.san(best_move),
            player_move_san=player_move_san,
            pv_uci=[m.uci() for m in refutation_pv],
            pv_san=_pv_to_san(board, refutation_pv, max_plies=5),
            best_pv_san=_pv_to_san(board, best_pv, max_plies=5),
            engine_depth=int(best_info.get("depth", EVAL_DEPTH)),
        )

    async def get_bot_move(
        self,
        fen: str,
        bot_elo: int | Literal["Max"] = 1500,
    ) -> tuple[str, str]:
        """Return (move_uci, move_san) from the strength-configured bot engine."""
        if self._bot_engine is None:
            raise RuntimeError("Bot engine is not started")

        board = chess.Board(fen)
        if board.is_game_over():
            raise ValueError("Game is already over")

        options, limit = _bot_config_for_elo(bot_elo)
        async with self._bot_lock:
            await self._bot_engine.configure(options)
            play_result = await self._bot_engine.play(board, limit)
            if play_result.move is None:
                raise RuntimeError("Bot engine did not return a move")
            return play_result.move.uci(), board.san(play_result.move)
