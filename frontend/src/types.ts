export type GameMode = "free" | "openings" | "puzzles";
export type PanelTab = "free" | "openings" | "positions" | "puzzles";
export type Platform = "chesscom" | "lichess";
export type PuzzleStatusFilter = "pending" | "solved" | "all";
export type PuzzleClassification = "Inaccuracy" | "Mistake" | "Blunder";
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

export interface BatchJobStatus {
  job_id: string;
  status: "idle" | "importing" | "analyzing" | "completed" | "cancelled" | "error";
  platform: string;
  username: string;
  fetched_games: number;
  imported_new: number;
  total_to_analyze: number;
  analyzed_games: number;
  current_game_label: string;
  current_move_index: number;
  current_game_moves: number;
  puzzles_created: number;
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface ImportedAccountSummary {
  platform: string;
  username: string;
  games_count: number;
  analyzed_count: number;
  puzzles_count: number;
  pending_puzzles: number;
}

export interface ImportSummary {
  total_games: number;
  analyzed_games: number;
  pending_games: number;
  total_puzzles: number;
  pending_puzzles: number;
  solved_puzzles: number;
  accounts: ImportedAccountSummary[];
}

export interface ImportStatusResponse {
  job: BatchJobStatus;
  summary: ImportSummary;
}

export interface PuzzleItem {
  id: number;
  game_id: number;
  platform: string;
  username: string;
  player_color: Side;
  ply: number;
  move_number: number;
  fen_before: string;
  played_uci: string;
  played_san: string;
  best_uci: string;
  best_san: string;
  classification: PuzzleClassification;
  win_pct_loss: number;
  eval_before_cp: number;
  eval_after_cp: number;
  pv_san: string[];
  pv_uci: string[];
  best_pv_san: string[];
  engine_depth: number;
  status: "pending" | "solved" | "skipped";
  attempts: number;
  solved_at: string | null;
  game_url: string;
  game_white: string;
  game_black: string;
  game_result: string;
  game_time_class: string;
  game_played_at: string;
}

export interface PuzzleListResponse {
  puzzles: PuzzleItem[];
  total: number;
  pending_count: number;
  solved_count: number;
}

export interface PuzzleAttemptResponse extends EvaluateResponse {
  puzzle_id: number;
  puzzle_solved: boolean;
  puzzle_status: string;
  attempts: number;
}

export interface PuzzleSolvedInfo {
  puzzleId: number;
  fenAfter: string;
  playerMoveSan: string;
  bestMoveSan: string;
  classification: Exclude<Classification, "Book">;
  winPctLoss: number;
}
