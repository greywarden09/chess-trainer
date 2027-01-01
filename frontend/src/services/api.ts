import type {
  BotElo,
  BotMoveResponse,
  EvalMode,
  EvaluateResponse,
  ExplainResponse,
  HealthResponse,
  HistoricalGameItem,
  ImportStatusResponse,
  OpeningItem,
  OpeningMoveResponse,
  OpeningStrategy,
  Platform,
  PuzzleAttemptResponse,
  PuzzleListResponse,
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

export function startImport(params: {
  platform: Platform;
  username: string;
  limit: number;
  time_class: string;
  analyze?: boolean;
}): Promise<ImportStatusResponse> {
  return postJson<ImportStatusResponse>("/import/start", params);
}

export function analyzePendingGames(params?: {
  platform?: string;
  username?: string;
}): Promise<ImportStatusResponse> {
  return postJson<ImportStatusResponse>("/import/analyze-pending", params ?? {});
}

export function fetchImportStatus(): Promise<ImportStatusResponse> {
  return requestJson<ImportStatusResponse>("/import/status");
}

export function cancelImport(): Promise<ImportStatusResponse> {
  return postJson<ImportStatusResponse>("/import/cancel", {});
}

export function deleteImportedAccount(
  platform: string,
  username: string
): Promise<{ deleted_games: number }> {
  const params = new URLSearchParams({ platform, username });
  return requestJson<{ deleted_games: number }>(`/import/account?${params.toString()}`, {
    method: "DELETE",
  });
}

export function fetchPuzzles(params: {
  platform?: string;
  username?: string;
  classifications?: string[];
  status?: string;
  color?: string;
  limit?: number;
  offset?: number;
}): Promise<PuzzleListResponse> {
  const qs = new URLSearchParams();
  if (params.platform) qs.set("platform", params.platform);
  if (params.username) qs.set("username", params.username);
  if (params.classifications && params.classifications.length > 0) {
    qs.set("classification", params.classifications.join(","));
  }
  if (params.status) qs.set("status", params.status);
  if (params.color) qs.set("color", params.color);
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.offset) qs.set("offset", String(params.offset));
  return requestJson<PuzzleListResponse>(`/puzzles?${qs.toString()}`);
}

export function attemptPuzzle(
  puzzleId: number,
  params: { player_move_uci: string; mode: EvalMode }
): Promise<PuzzleAttemptResponse> {
  return postJson<PuzzleAttemptResponse>(`/puzzles/${puzzleId}/attempt`, params);
}

export function updatePuzzleStatus(
  puzzleId: number,
  status: "pending" | "solved" | "skipped"
): Promise<{ id: number; status: string }> {
  return requestJson<{ id: number; status: string }>(`/puzzles/${puzzleId}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}
