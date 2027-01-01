"""Unit tests for Win% conversion, move classification, and hard-threshold rules."""

from __future__ import annotations

import chess.engine
import pytest

from app.eval_classifier import MATE_CP, classify_move, cp_to_win_pct, score_to_cp


def test_cp_to_win_pct_symmetry_and_bounds():
    assert cp_to_win_pct(0) == pytest.approx(50.0, abs=1e-6)
    assert cp_to_win_pct(MATE_CP) == pytest.approx(100.0, abs=1e-3)
    assert cp_to_win_pct(-MATE_CP) == pytest.approx(0.0, abs=1e-3)
    assert cp_to_win_pct(250) + cp_to_win_pct(-250) == pytest.approx(100.0, abs=1e-6)


def test_score_to_cp_handles_mates():
    mate_for_white = chess.engine.PovScore(chess.engine.Mate(+3), chess.WHITE)
    assert score_to_cp(mate_for_white, chess.WHITE) == MATE_CP
    assert score_to_cp(mate_for_white, chess.BLACK) == -MATE_CP

    mate_against_white = chess.engine.PovScore(chess.engine.Mate(-2), chess.WHITE)
    assert score_to_cp(mate_against_white, chess.WHITE) == -MATE_CP
    assert score_to_cp(mate_against_white, chess.BLACK) == MATE_CP


def test_classification_tiers_strict_and_relaxed():
    res_best = classify_move(50, 50, "e2e4", "e2e4", mode="strict")
    assert res_best.classification == "Best"
    assert res_best.accepted is True
    assert res_best.win_pct_loss == 0.0

    res_good = classify_move(50, 15, "d2d4", "e2e4", mode="strict")
    assert res_good.classification == "Good"
    assert res_good.accepted is True

    res_inacc_strict = classify_move(50, -30, "a2a3", "e2e4", mode="strict")
    assert res_inacc_strict.classification == "Inaccuracy"
    assert res_inacc_strict.accepted is False

    res_inacc_relaxed = classify_move(50, -30, "a2a3", "e2e4", mode="relaxed")
    assert res_inacc_relaxed.classification == "Inaccuracy"
    assert res_inacc_relaxed.accepted is True

    res_mistake = classify_move(50, -110, "f2f3", "e2e4", mode="relaxed")
    assert res_mistake.classification == "Mistake"
    assert res_mistake.accepted is False

    res_blunder = classify_move(100, -300, "g2g4", "e2e4", mode="relaxed")
    assert res_blunder.classification == "Blunder"
    assert res_blunder.accepted is False


def test_hard_threshold_missing_forced_mate():
    res = classify_move(MATE_CP, 100, "a2a3", "d1h5", mode="relaxed")
    assert res.hard_threshold_triggered is True
    assert res.classification in ("Mistake", "Blunder")
    assert res.accepted is False
