"""Async importers for fetching standard chess games from Chess.com and Lichess."""

from __future__ import annotations

import asyncio
import json
import re
from datetime import datetime, timezone
from typing import Any, Callable, Literal

import httpx

Platform = Literal["chesscom", "lichess"]

USER_AGENT = "ChessTrainer/2.0 (local-training-app)"
RESULT_RE = re.compile(r'\[Result\s+"([^"]+)"\]')


def _format_ts(epoch_seconds: float | int | None) -> str:
    if not epoch_seconds:
        return ""
    try:
        dt = datetime.fromtimestamp(float(epoch_seconds), tz=timezone.utc)
        return dt.strftime("%Y-%m-%d %H:%M")
    except (ValueError, OSError):
        return ""


def _extract_pgn_result(pgn: str) -> str:
    m = RESULT_RE.search(pgn)
    return m.group(1) if m else "*"


def _chesscom_result(game: dict[str, Any], pgn: str) -> str:
    w_res = str(game.get("white", {}).get("result", "")).lower()
    b_res = str(game.get("black", {}).get("result", "")).lower()
    if w_res == "win":
        return "1-0"
    if b_res == "win":
        return "0-1"
    if w_res in {"agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"}:
        return "1/2-1/2"
    return _extract_pgn_result(pgn)


async def fetch_chesscom_games(
    username: str,
    limit: int = 20,
    time_class: str = "",
    cancel_event: asyncio.Event | None = None,
    on_progress: Callable[[int], None] | None = None,
) -> list[dict[str, Any]]:
    """Fetch standard chess games from Chess.com Public API (newest first)."""
    uname = username.strip().lower()
    if not uname:
        raise ValueError("Username cannot be empty.")

    tc_filter = time_class.strip().lower()
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    collected: list[dict[str, Any]] = []

    async with httpx.AsyncClient(headers=headers, timeout=30.0, follow_redirects=True) as client:
        arch_url = f"https://api.chess.com/pub/player/{uname}/games/archives"
        resp = await client.get(arch_url)
        if resp.status_code == 404:
            raise ValueError(f"Chess.com user '{username}' not found.")
        if resp.status_code == 429:
            raise RuntimeError("Chess.com rate limit reached. Please try again in a moment.")
        resp.raise_for_status()

        archives = resp.json().get("archives", [])
        for month_url in reversed(archives):
            if cancel_event and cancel_event.is_set():
                break

            m_resp = await client.get(month_url)
            if m_resp.status_code == 429:
                await asyncio.sleep(1.0)
                m_resp = await client.get(month_url)
            if m_resp.status_code != 200:
                continue

            games = m_resp.json().get("games", [])
            for g in reversed(games):
                if cancel_event and cancel_event.is_set():
                    break
                if g.get("rules") != "chess":
                    continue
                pgn = (g.get("pgn") or "").strip()
                if not pgn:
                    continue
                g_tc = str(g.get("time_class") or "").lower()
                if tc_filter and g_tc != tc_filter:
                    continue

                white_name = str(g.get("white", {}).get("username") or "White")
                black_name = str(g.get("black", {}).get("username") or "Black")
                if white_name.lower() == uname:
                    player_color = "white"
                elif black_name.lower() == uname:
                    player_color = "black"
                else:
                    continue

                game_url = str(g.get("url") or "")
                ext_id = str(g.get("uuid") or game_url or f"{g.get('end_time')}_{white_name}_{black_name}")

                collected.append(
                    {
                        "platform": "chesscom",
                        "username": uname,
                        "external_id": ext_id,
                        "url": game_url,
                        "white": white_name,
                        "black": black_name,
                        "player_color": player_color,
                        "result": _chesscom_result(g, pgn),
                        "time_class": g_tc,
                        "played_at": _format_ts(g.get("end_time")),
                        "pgn": pgn,
                    }
                )
                if on_progress:
                    on_progress(len(collected))
                if limit > 0 and len(collected) >= limit:
                    return collected

    return collected


async def fetch_lichess_games(
    username: str,
    limit: int = 20,
    time_class: str = "",
    cancel_event: asyncio.Event | None = None,
    on_progress: Callable[[int], None] | None = None,
) -> list[dict[str, Any]]:
    """Fetch standard chess games from Lichess Public API (newest first, NDJSON stream)."""
    uname = username.strip().lower()
    if not uname:
        raise ValueError("Username cannot be empty.")

    tc_filter = time_class.strip().lower()
    # Map 'daily' to Lichess's 'correspondence' if user picked daily
    perf_map = {"daily": "correspondence"}
    perf_type = perf_map.get(tc_filter, tc_filter)

    params: dict[str, str] = {
        "pgnInJson": "true",
        "moves": "true",
        "clocks": "false",
        "evals": "false",
        "opening": "false",
    }
    if limit > 0:
        params["max"] = str(limit)
    if perf_type in {"bullet", "blitz", "rapid", "classical", "correspondence"}:
        params["perfType"] = perf_type

    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/x-ndjson",
    }
    collected: list[dict[str, Any]] = []
    url = f"https://lichess.org/api/games/user/{uname}"

    async with httpx.AsyncClient(headers=headers, timeout=60.0, follow_redirects=True) as client:
        async with client.stream("GET", url, params=params) as resp:
            if resp.status_code == 404:
                raise ValueError(f"Lichess user '{username}' not found.")
            if resp.status_code == 429:
                raise RuntimeError("Lichess rate limit reached. Please try again in a moment.")
            resp.raise_for_status()

            async for line in resp.aiter_lines():
                if cancel_event and cancel_event.is_set():
                    break
                line = line.strip()
                if not line:
                    continue
                try:
                    g = json.loads(line)
                except json.JSONDecodeError:
                    continue

                if g.get("variant") != "standard":
                    continue
                pgn = (g.get("pgn") or "").strip()
                if not pgn:
                    continue

                players = g.get("players", {})
                w_user = players.get("white", {}).get("user", {})
                b_user = players.get("black", {}).get("user", {})
                white_name = str(w_user.get("name") or w_user.get("id") or "White")
                black_name = str(b_user.get("name") or b_user.get("id") or "Black")

                if white_name.lower() == uname or str(w_user.get("id") or "").lower() == uname:
                    player_color = "white"
                elif black_name.lower() == uname or str(b_user.get("id") or "").lower() == uname:
                    player_color = "black"
                else:
                    continue

                winner = g.get("winner")
                if winner == "white":
                    result = "1-0"
                elif winner == "black":
                    result = "0-1"
                else:
                    result = "1/2-1/2"

                game_id = str(g.get("id") or "")
                created_ms = g.get("createdAt") or g.get("lastMoveAt")
                played_at = _format_ts((created_ms / 1000.0) if created_ms else None)

                collected.append(
                    {
                        "platform": "lichess",
                        "username": uname,
                        "external_id": game_id,
                        "url": f"https://lichess.org/{game_id}" if game_id else "",
                        "white": white_name,
                        "black": black_name,
                        "player_color": player_color,
                        "result": result,
                        "time_class": str(g.get("speed") or "").lower(),
                        "played_at": played_at,
                        "pgn": pgn,
                    }
                )
                if on_progress:
                    on_progress(len(collected))
                if limit > 0 and len(collected) >= limit:
                    break

    return collected


async def fetch_games(
    platform: Platform,
    username: str,
    limit: int = 20,
    time_class: str = "",
    cancel_event: asyncio.Event | None = None,
    on_progress: Callable[[int], None] | None = None,
) -> list[dict[str, Any]]:
    if platform == "chesscom":
        return await fetch_chesscom_games(
            username=username,
            limit=limit,
            time_class=time_class,
            cancel_event=cancel_event,
            on_progress=on_progress,
        )
    if platform == "lichess":
        return await fetch_lichess_games(
            username=username,
            limit=limit,
            time_class=time_class,
            cancel_event=cancel_event,
            on_progress=on_progress,
        )
    raise ValueError(f"Unsupported platform: {platform}")
