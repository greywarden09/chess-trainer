"""Ollama client for multilingual chess mistake explanations with SQLite caching."""

from __future__ import annotations

from pathlib import Path

import chess
import httpx

from app.config import DB_PATH, OLLAMA_MODEL, OLLAMA_TIMEOUT, OLLAMA_URL
from app.db import get_cached_explanation, normalize_fen, save_cached_explanation
from app.eval_classifier import MATE_CP, cp_to_win_pct

LANGUAGE_NAMES = {
    "pl": "Polish",
    "en": "English",
    "de": "German",
    "es": "Spanish",
    "fr": "French",
}


def _normalize_language(language: str) -> str:
    code = (language or "pl").strip().lower().split("-")[0]
    return code if code in LANGUAGE_NAMES else "en"


def _format_eval(cp: int, language: str) -> str:
    if language == "pl":
        if cp >= MATE_CP - 100:
            return "mat dla gracza"
        if cp <= -(MATE_CP - 100):
            return "mat dla przeciwnika"
        return f"{cp / 100.0:+.2f} piona"

    if cp >= MATE_CP - 100:
        return "mate for player"
    if cp <= -(MATE_CP - 100):
        return "mate for opponent"
    return f"{cp / 100.0:+.2f} pawns"


def _uci_to_san_safe(fen: str, uci: str) -> str:
    try:
        board = chess.Board(fen)
        move = chess.Move.from_uci(uci)
        if move in board.legal_moves:
            return board.san(move)
    except Exception:
        pass
    return uci


def _build_prompt(
    fen: str,
    player_san: str,
    best_san: str,
    eval_before_cp: int,
    eval_after_cp: int,
    pv_san: list[str],
    best_pv_san: list[str],
    language: str,
) -> tuple[str, str]:
    win_before = cp_to_win_pct(eval_before_cp)
    win_after = cp_to_win_pct(eval_after_cp)
    loss = max(0.0, win_before - win_after)
    pv_text = " ".join(pv_san) if pv_san else "-"
    best_pv_text = " ".join(best_pv_san) if best_pv_san else best_san

    if language == "pl":
        system_prompt = (
            "Jesteś zwięzłym trenerem szachowym odpowiadającym wyłącznie po polsku. "
            "Wyjaśniasz błąd gracza WYŁĄCZNIE na podstawie dostarczonych faktów silnika szachowego. "
            "ZASADY BEZWZGLĘDNE:\n"
            "1. Nie wymyślaj żadnych ruchów, bicia ani motywów taktycznych, których nie ma w podanych liniach.\n"
            "2. Odpowiedz w 2–4 krótkich, konkretnych zdaniach po polsku.\n"
            "3. Wskaż, dlaczego ruch gracza pogarsza pozycję (odwołując się do podanej linii konsekwencji) "
            "i co dawał najlepszy ruch."
        )
        user_prompt = (
            f"Pozycja (FEN): {fen}\n"
            f"Ruch gracza: {player_san}\n"
            f"Najlepszy ruch silnika: {best_san}\n"
            f"Ocena przed ruchem (z perspektywy gracza): {_format_eval(eval_before_cp, 'pl')} (szansa na wygraną: {win_before:.1f}%)\n"
            f"Ocena po ruchu gracza: {_format_eval(eval_after_cp, 'pl')} (szansa na wygraną: {win_after:.1f}%, strata: {loss:.1f}%)\n"
            f"Linia konsekwencji po ruchu gracza: {pv_text}\n"
            f"Najlepsza kontynuacja silnika: {best_pv_text}\n\n"
            "Wyjaśnij zwięźle po polsku konsekwencje błędu gracza."
        )
        return system_prompt, user_prompt

    lang_name = LANGUAGE_NAMES.get(language, "English")
    system_prompt = (
        f"You are a concise chess coach responding exclusively in {lang_name}. "
        "Explain the player's mistake strictly from the provided chess engine facts. "
        "STRICT RULES:\n"
        "1. Do not invent any moves, captures, or tactical motifs not present in the provided lines.\n"
        f"2. Respond in 2-4 short, concrete sentences in {lang_name}.\n"
        "3. Explain why the player's move worsens the position (referencing the refutation line) "
        "and what the best move achieved."
    )
    user_prompt = (
        f"Position (FEN): {fen}\n"
        f"Player move: {player_san}\n"
        f"Best engine move: {best_san}\n"
        f"Eval before move (player POV): {_format_eval(eval_before_cp, language)} (win chance: {win_before:.1f}%)\n"
        f"Eval after move: {_format_eval(eval_after_cp, language)} (win chance: {win_after:.1f}%, loss: {loss:.1f}%)\n"
        f"Refutation line after player move: {pv_text}\n"
        f"Best continuation: {best_pv_text}\n\n"
        f"Concisely explain the consequences of the player's mistake in {lang_name}."
    )
    return system_prompt, user_prompt


async def explain_mistake(
    fen: str,
    player_uci: str,
    best_uci: str,
    eval_before_cp: int,
    eval_after_cp: int,
    pv_san: list[str],
    best_pv_san: list[str] | None = None,
    engine_depth: int = 16,
    language: str = "pl",
    model_name: str = OLLAMA_MODEL,
    db_path: Path = DB_PATH,
) -> tuple[str, str, bool, str]:
    """Return (explanation, language, cached, model_name), checking SQLite cache before calling Ollama."""
    lang = _normalize_language(language)
    fen_key = normalize_fen(fen)
    cached_text = get_cached_explanation(
        fen_key=fen_key,
        player_uci=player_uci,
        best_uci=best_uci,
        engine_depth=engine_depth,
        model_name=model_name,
        language=lang,
        db_path=db_path,
    )
    if cached_text is not None:
        return cached_text, lang, True, model_name

    player_san = _uci_to_san_safe(fen, player_uci)
    best_san = _uci_to_san_safe(fen, best_uci)
    system_prompt, user_prompt = _build_prompt(
        fen=fen,
        player_san=player_san,
        best_san=best_san,
        eval_before_cp=eval_before_cp,
        eval_after_cp=eval_after_cp,
        pv_san=pv_san,
        best_pv_san=best_pv_san or [],
        language=lang,
    )

    payload = {
        "model": model_name,
        "stream": False,
        "options": {
            "temperature": 0.2,
            "num_ctx": 2048,
            "num_predict": 220,
        },
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }

    async with httpx.AsyncClient(timeout=OLLAMA_TIMEOUT) as client:
        resp = await client.post(f"{OLLAMA_URL}/api/chat", json=payload)
        resp.raise_for_status()
        data = resp.json()

    explanation = (data.get("message", {}).get("content") or "").strip()
    if not explanation:
        raise RuntimeError("Ollama returned an empty response")

    save_cached_explanation(
        fen_key=fen_key,
        player_uci=player_uci,
        best_uci=best_uci,
        engine_depth=engine_depth,
        model_name=model_name,
        explanation=explanation,
        language=lang,
        db_path=db_path,
    )
    return explanation, lang, False, model_name


async def check_ollama_health() -> bool:
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            resp = await client.get(f"{OLLAMA_URL}/api/tags")
            return resp.status_code == 200
    except Exception:
        return False
