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
