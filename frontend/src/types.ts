export type GameMode = "free" | "openings";
export type PanelTab = "free" | "openings" | "positions";
export type HistoricalCategory = "" | "endgame" | "attack" | "tactics";
export type Side = "white" | "black";
export type EvalMode = "strict" | "relaxed";
export type BotElo = 800 | 1200 | 1500 | 1800 | 2200 | "Max";
export type OpeningStrategy = "mainline" | "weighted_variants";

export type Classification =
  | "Best"
  | "Good"
  | "Inaccuracy"
  | "Mistake"
  | "Blunder"
  | "Book";

export interface EvaluateResponse {
  classification: Exclude<Classification, "Book">;
  accepted: boolean;
  win_pct_loss: number;
  win_pct_before: number;
  win_pct_after: number;
  eval_before_cp: number;
  eval_after_cp: number;
  best_move_uci: string;
  best_move_san: string;
  player_move_san: string;
  pv_san: string[];
  pv_uci: string[];
  best_pv_san: string[];
  engine_depth: number;
}

export interface BotMoveResponse {
  move_uci: string;
  move_san: string;
}

export interface ExplainResponse {
  explanation: string;
  language: string;
  cached: boolean;
  model_name: string;
}

export interface OpeningItem {
  id: number;
  eco: string;
  name: string;
  pgn: string;
  final_fen_key: string;
}

export interface BookMoveItem {
  uci_move: string;
  san_move: string;
  weight: number;
  opening_name?: string | null;
  opening_eco?: string | null;
}

export interface OpeningMoveResponse {
  in_book: boolean;
  player_in_book: boolean;
  moves: BookMoveItem[];
  selected_move_uci: string | null;
  selected_move_san: string | null;
  opening_name: string | null;
  opening_eco: string | null;
  line_completed: boolean;
}

export interface HealthResponse {
  status: string;
  engine_running: boolean;
  openings_count: number;
  ollama_available: boolean;
  ollama_model: string;
}

export interface RejectedAttempt {
  fenBefore: string;
  playerUci: string;
  evalData: EvaluateResponse;
}

export interface SquareBadge {
  square: string;
  classification: Classification;
}

export interface HistoricalGameItem {
  id: number;
  title_pl: string;
  title_en: string;
  white: string;
  black: string;
  year: number;
  event: string;
  category: string;
  fen: string;
  description_pl: string;
  description_en: string;
}
