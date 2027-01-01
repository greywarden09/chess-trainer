"""Pydantic request and response schemas for Chess Trainer v2.0 API."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class EvaluateRequest(BaseModel):
    fen: str = Field(..., description="FEN position BEFORE the player's move")
    player_move_uci: str = Field(..., description="Player move in UCI format, e.g. e2e4")
    mode: Literal["strict", "relaxed"] = "strict"


class EvaluateResponse(BaseModel):
    classification: Literal["Best", "Good", "Inaccuracy", "Mistake", "Blunder"]
    accepted: bool
    win_pct_loss: float
    win_pct_before: float
    win_pct_after: float
    eval_before_cp: int
    eval_after_cp: int
    best_move_uci: str
    best_move_san: str
    player_move_san: str
    pv_san: list[str]
    pv_uci: list[str]
    best_pv_san: list[str]
    engine_depth: int


class BotMoveRequest(BaseModel):
    fen: str
    bot_elo: int | Literal["Max"] = 1500


class BotMoveResponse(BaseModel):
    move_uci: str
    move_san: str


class ExplainRequest(BaseModel):
    fen: str
    player_uci: str
    best_uci: str
    eval_before_cp: int
    eval_after_cp: int
    pv_san: list[str] = Field(default_factory=list)
    best_pv_san: list[str] = Field(default_factory=list)
    engine_depth: int = 16
    language: str = "pl"


class ExplainResponse(BaseModel):
    explanation: str
    language: str
    cached: bool
    model_name: str


class OpeningItem(BaseModel):
    id: int
    eco: str
    name: str
    pgn: str
    final_fen_key: str


class OpeningSearchResponse(BaseModel):
    openings: list[OpeningItem]


class BookMoveItem(BaseModel):
    uci_move: str
    san_move: str
    weight: int
    opening_name: str | None = None
    opening_eco: str | None = None


class OpeningMoveRequest(BaseModel):
    fen: str
    strategy: Literal["mainline", "weighted_variants"] = "mainline"
    opening_id: int | None = None
    player_move_uci: str | None = None


class OpeningMoveResponse(BaseModel):
    in_book: bool
    player_in_book: bool
    moves: list[BookMoveItem]
    selected_move_uci: str | None = None
    selected_move_san: str | None = None
    opening_name: str | None = None
    opening_eco: str | None = None
    line_completed: bool = False


class HistoricalGameItem(BaseModel):
    id: int
    title_pl: str
    title_en: str
    white: str
    black: str
    year: int
    event: str
    category: str
    fen: str
    description_pl: str
    description_en: str


class HistoricalGamesResponse(BaseModel):
    games: list[HistoricalGameItem]


class ImportStartRequest(BaseModel):
    platform: Literal["chesscom", "lichess"]
    username: str = Field(..., min_length=1, max_length=64)
    limit: int = Field(default=20, ge=0, le=5000)
    time_class: str = Field(default="")
    analyze: bool = True


class AnalyzePendingRequest(BaseModel):
    platform: str | None = None
    username: str | None = None


class BatchJobStatusSchema(BaseModel):
    job_id: str
    status: Literal["idle", "importing", "analyzing", "completed", "cancelled", "error"]
    platform: str
    username: str
    fetched_games: int
    imported_new: int
    total_to_analyze: int
    analyzed_games: int
    current_game_label: str
    current_move_index: int
    current_game_moves: int
    puzzles_created: int
    error_message: str | None = None
    started_at: str | None = None
    finished_at: str | None = None


class ImportedAccountSummary(BaseModel):
    platform: str
    username: str
    games_count: int
    analyzed_count: int
    puzzles_count: int
    pending_puzzles: int


class ImportSummarySchema(BaseModel):
    total_games: int
    analyzed_games: int
    pending_games: int
    total_puzzles: int
    pending_puzzles: int
    solved_puzzles: int
    accounts: list[ImportedAccountSummary]


class ImportStatusResponse(BaseModel):
    job: BatchJobStatusSchema
    summary: ImportSummarySchema


class PuzzleItem(BaseModel):
    id: int
    game_id: int
    platform: str
    username: str
    player_color: Literal["white", "black"]
    ply: int
    move_number: int
    fen_before: str
    played_uci: str
    played_san: str
    best_uci: str
    best_san: str
    classification: Literal["Inaccuracy", "Mistake", "Blunder"]
    win_pct_loss: float
    eval_before_cp: int
    eval_after_cp: int
    pv_san: list[str]
    pv_uci: list[str]
    best_pv_san: list[str]
    engine_depth: int
    status: Literal["pending", "solved", "skipped"]
    attempts: int
    solved_at: str | None = None
    game_url: str
    game_white: str
    game_black: str
    game_result: str
    game_time_class: str
    game_played_at: str


class PuzzleListResponse(BaseModel):
    puzzles: list[PuzzleItem]
    total: int
    pending_count: int
    solved_count: int


class PuzzleAttemptRequest(BaseModel):
    player_move_uci: str
    mode: Literal["strict", "relaxed"] = "strict"


class PuzzleAttemptResponse(EvaluateResponse):
    puzzle_id: int
    puzzle_solved: bool
    puzzle_status: str
    attempts: int


class PuzzleStatusUpdateRequest(BaseModel):
    status: Literal["pending", "solved", "skipped"]
