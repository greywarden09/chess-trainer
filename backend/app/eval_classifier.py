"""Win-probability move classification with hard-threshold protection."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Literal

import chess
import chess.engine

from app.config import (
    BEST_MAX_LOSS,
    GOOD_MAX_LOSS,
    HARD_DROP_MAX_AFTER_WIN_PCT,
    HARD_DROP_MIN_BEFORE_WIN_PCT,
    INACCURACY_MAX_LOSS,
    MISTAKE_MAX_LOSS,
)

MATE_CP = 10000
Classification = Literal["Best", "Good", "Inaccuracy", "Mistake", "Blunder"]
EvalMode = Literal["strict", "relaxed"]


@dataclass(frozen=True)
class ClassificationResult:
    classification: Classification
    accepted: bool
    win_pct_before: float
    win_pct_after: float
    win_pct_loss: float
    hard_threshold_triggered: bool


def score_to_cp(score: chess.engine.PovScore, pov_color: chess.Color) -> int:
    """Convert a PovScore to centipawns from pov_color's perspective, mapping mates to +/-10000."""
    pov = score.pov(pov_color)
    if not pov.is_mate():
        return int(pov.score() or 0)

    mate_in = pov.mate()
    if mate_in:
        return MATE_CP if mate_in > 0 else -MATE_CP

    raw = pov.score(mate_score=MATE_CP)
    return 0 if raw is None else (MATE_CP if raw >= 0 else -MATE_CP)


def cp_to_win_pct(cp: int) -> float:
    """Convert centipawn score to Win% in [0.0, 100.0]."""
    clamped = max(-MATE_CP, min(MATE_CP, cp))
    return 50.0 + 50.0 * (2.0 / (1.0 + math.exp(-0.00368208 * clamped)) - 1.0)


def _pick_classification(loss: float, is_best: bool, hard_triggered: bool) -> Classification:
    if is_best:
        return "Best"
    if hard_triggered:
        return "Blunder" if loss > MISTAKE_MAX_LOSS else "Mistake"
    if loss <= BEST_MAX_LOSS:
        return "Best"
    if loss <= GOOD_MAX_LOSS:
        return "Good"
    if loss <= INACCURACY_MAX_LOSS:
        return "Inaccuracy"
    if loss <= MISTAKE_MAX_LOSS:
        return "Mistake"
    return "Blunder"


def classify_move(
    eval_before_cp: int,
    eval_after_cp: int,
    player_uci: str,
    best_uci: str,
    mode: EvalMode = "strict",
) -> ClassificationResult:
    """Classify a player's move based on Win% loss and hard-threshold rules."""
    win_before = cp_to_win_pct(eval_before_cp)
    win_after = cp_to_win_pct(eval_after_cp)
    loss = max(0.0, win_before - win_after)

    is_best = player_uci.lower() == best_uci.lower()
    dropped_to_losing = (
        win_before >= HARD_DROP_MIN_BEFORE_WIN_PCT
        and win_after < HARD_DROP_MAX_AFTER_WIN_PCT
    )
    threw_away_mate = eval_before_cp >= 9000 and eval_after_cp < 200
    hard_triggered = not is_best and (dropped_to_losing or threw_away_mate)

    classification = _pick_classification(loss, is_best, hard_triggered)
    accepted = classification in ("Best", "Good") or (
        classification == "Inaccuracy" and mode == "relaxed"
    )

    return ClassificationResult(
        classification=classification,
        accepted=accepted,
        win_pct_before=round(win_before, 2),
        win_pct_after=round(win_after, 2),
        win_pct_loss=round(loss, 2),
        hard_threshold_triggered=hard_triggered,
    )
