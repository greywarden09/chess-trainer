import type {
  BotElo,
  BotMoveResponse,
  EvalMode,
  EvaluateResponse,
  ExplainResponse,
  HealthResponse,
  HistoricalGameItem,
  OpeningItem,
  OpeningMoveResponse,
  OpeningStrategy,
} from "../types";

const API_BASE = "/api";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = String(body.detail);
    } catch {
      detail = `HTTP ${res.status}`;
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

function postJson<T>(url: string, payload: unknown): Promise<T> {
  return requestJson<T>(url, { method: "POST", body: JSON.stringify(payload) });
}

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health");
}

export function evaluateMove(params: {
  fen: string;
  player_move_uci: string;
  mode: EvalMode;
}): Promise<EvaluateResponse> {
  return postJson<EvaluateResponse>("/game/evaluate", params);
}

export function fetchBotMove(params: {
  fen: string;
  bot_elo: BotElo;
}): Promise<BotMoveResponse> {
  return postJson<BotMoveResponse>("/game/bot-move", params);
}

export function fetchExplanation(params: {
  fen: string;
  player_uci: string;
  best_uci: string;
  eval_before_cp: number;
  eval_after_cp: number;
  pv_san: string[];
  best_pv_san: string[];
  engine_depth: number;
  language: string;
}): Promise<ExplainResponse> {
  return postJson<ExplainResponse>("/explain", params);
}

export async function searchOpenings(q: string, eco = ""): Promise<OpeningItem[]> {
  const params = new URLSearchParams({ limit: "40" });
  if (q.trim()) params.set("q", q.trim());
  if (eco.trim()) params.set("eco", eco.trim());
  const data = await requestJson<{ openings: OpeningItem[] }>(
    `/openings/search?${params.toString()}`
  );
  return data.openings;
}

export function fetchOpeningMove(params: {
  fen: string;
  strategy: OpeningStrategy;
  opening_id?: number | null;
  player_move_uci?: string | null;
}): Promise<OpeningMoveResponse> {
  return postJson<OpeningMoveResponse>("/openings/move", params);
}

export async function fetchHistoricalGames(
  q = "",
  category = ""
): Promise<HistoricalGameItem[]> {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (category.trim()) params.set("category", category.trim());
  const qs = params.toString();
  const data = await requestJson<{ games: HistoricalGameItem[] }>(
    `/positions/historical${qs ? `?${qs}` : ""}`
  );
  return data.games;
}
