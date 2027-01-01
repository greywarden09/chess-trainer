import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  ImportStatusResponse,
  Platform,
  PuzzleClassification,
  PuzzleItem,
  PuzzleSolvedInfo,
  PuzzleStatusFilter,
  Side,
} from "../types";

export interface SidePanelPuzzles {
  importStatus: ImportStatusResponse | null;
  importError: string | null;
  puzzles: PuzzleItem[];
  pendingCount: number;
  solvedCount: number;
  activePuzzle: PuzzleItem | null;
  solvedInfo: PuzzleSolvedInfo | null;
  accountFilter: string; // "" or "platform:username"
  statusFilter: PuzzleStatusFilter;
  classifications: PuzzleClassification[];
  colorFilter: "" | Side;
  onStartImport: (params: {
    platform: Platform;
    username: string;
    limit: number;
    time_class: string;
  }) => void;
  onAnalyzePending: () => void;
  onCancelImport: () => void;
  onDeleteAccount: (platform: string, username: string) => void;
  onAccountFilterChange: (val: string) => void;
  onStatusFilterChange: (val: PuzzleStatusFilter) => void;
  onToggleClassification: (cls: PuzzleClassification) => void;
  onColorFilterChange: (val: "" | Side) => void;
  onSelectPuzzle: (puzzle: PuzzleItem) => void;
  onNextPuzzle: () => void;
  onSkipPuzzle: (puzzle: PuzzleItem) => void;
  onRetryPuzzle: (puzzle: PuzzleItem) => void;
  onPlayFromSolved: (puzzle: PuzzleItem, fenAfter: string) => void;
  onShowOriginalMistake: (puzzle: PuzzleItem) => void;
}

const LIMIT_OPTIONS = [10, 25, 50, 100, 0];
const TIME_CLASS_OPTIONS = ["", "rapid", "blitz", "bullet", "classical", "daily"];
const CLS_OPTIONS: Array<{ key: PuzzleClassification; badge: string; css: string }> = [
  { key: "Blunder", badge: "??", css: "cls-blunder" },
  { key: "Mistake", badge: "?", css: "cls-mistake" },
  { key: "Inaccuracy", badge: "?!", css: "cls-inaccuracy" },
];

export const PuzzlesPanel: React.FC<{
  puzzlesState: SidePanelPuzzles;
  busy: boolean;
  rejectionNode?: React.ReactNode;
}> = ({ puzzlesState, busy, rejectionNode }) => {
  const { t } = useTranslation();
  const [platform, setPlatform] = useState<Platform>("chesscom");
  const [username, setUsername] = useState<string>("");
  const [limit, setLimit] = useState<number>(25);
  const [timeClass, setTimeClass] = useState<string>("");
  const [importOpen, setImportOpen] = useState<boolean>(true);

  const job = puzzlesState.importStatus?.job;
  const summary = puzzlesState.importStatus?.summary;
  const isJobRunning = job?.status === "importing" || job?.status === "analyzing";

  const progressPct =
    job && job.status === "analyzing" && job.total_to_analyze > 0
      ? Math.min(
          100,
          Math.round(
            ((job.analyzed_games +
              (job.current_game_moves > 0
                ? job.current_move_index / job.current_game_moves
                : 0)) /
              job.total_to_analyze) *
              100
          )
        )
      : 0;

  const handleImportSubmit = () => {
    if (!username.trim() || isJobRunning) return;
    puzzlesState.onStartImport({
      platform,
      username: username.trim(),
      limit,
      time_class: timeClass,
    });
  };

  const active = puzzlesState.activePuzzle;
  const solvedInfo = puzzlesState.solvedInfo;

  return (
    <div className="puzzles-panel">
      {/* Import & Batch Analysis Card */}
      <div className="card config-card">
        <button
          className="collapse-header"
          onClick={() => setImportOpen((prev) => !prev)}
        >
          <span>{t("puzzles.importTitle")}</span>
          <span>{importOpen ? "▾" : "▸"}</span>
        </button>

        {importOpen && (
          <>
            <div className="form-row">
              <label>{t("puzzles.platform")}</label>
              <div className="seg-group">
                <button
                  className={platform === "chesscom" ? "active" : ""}
                  onClick={() => setPlatform("chesscom")}
                  disabled={isJobRunning}
                >
                  Chess.com
                </button>
                <button
                  className={platform === "lichess" ? "active" : ""}
                  onClick={() => setPlatform("lichess")}
                  disabled={isJobRunning}
                >
                  Lichess
                </button>
              </div>
            </div>

            <input
              className="text-input"
              type="text"
              placeholder={t("puzzles.usernamePlaceholder")}
              value={username}
              disabled={isJobRunning}
              onChange={(e) => setUsername(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && username.trim() && !isJobRunning) {
                  handleImportSubmit();
                }
              }}
            />

            <div className="form-row">
              <label>{t("puzzles.limitLabel")}</label>
              <select
                value={limit}
                disabled={isJobRunning}
                onChange={(e) => setLimit(Number(e.target.value))}
              >
                {LIMIT_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt === 0 ? t("puzzles.limitAll") : opt}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-row">
              <label>{t("puzzles.timeClassLabel")}</label>
              <select
                value={timeClass}
                disabled={isJobRunning}
                onChange={(e) => setTimeClass(e.target.value)}
              >
                {TIME_CLASS_OPTIONS.map((tc) => (
                  <option key={tc || "all"} value={tc}>
                    {tc ? tc.charAt(0).toUpperCase() + tc.slice(1) : t("puzzles.timeAll")}
                  </option>
                ))}
              </select>
            </div>

            <div className="action-bar">
              {!isJobRunning ? (
                <button
                  className="primary-btn"
                  onClick={handleImportSubmit}
                  disabled={!username.trim()}
                >
                  {t("puzzles.importBtn")}
                </button>
              ) : (
                <button
                  className="danger-btn"
                  onClick={puzzlesState.onCancelImport}
                >
                  {t("puzzles.cancelBtn")}
                </button>
              )}

              {summary && summary.pending_games > 0 && !isJobRunning ? (
                <button
                  className="secondary-btn"
                  onClick={puzzlesState.onAnalyzePending}
                >
                  {t("puzzles.resumeBtn", { count: summary.pending_games })}
                </button>
              ) : (
                <div />
              )}
            </div>
          </>
        )}

        {puzzlesState.importError && (
          <div className="err-text">{puzzlesState.importError}</div>
        )}

        {job && job.status === "importing" && (
          <div className="batch-progress-box">
            <div className="small-muted">
              {t("puzzles.importingStatus", {
                username: job.username,
                fetched: job.fetched_games,
              })}
            </div>
            <div className="progress-track">
              <div className="progress-fill indeterminate" />
            </div>
          </div>
        )}

        {job && job.status === "analyzing" && (
          <div className="batch-progress-box">
            <div className="small-muted">
              {t("puzzles.analyzingStatus", {
                done: job.analyzed_games,
                total: job.total_to_analyze,
                move: job.current_move_index,
                moves: job.current_game_moves,
                puzzles: job.puzzles_created,
              })}
            </div>
            {job.current_game_label && (
              <div className="batch-game-label">{job.current_game_label}</div>
            )}
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        )}

        {job && job.status === "completed" && job.job_id && (
          <div className="toast-box">
            {t("puzzles.completedStatus", {
              imported: job.imported_new,
              analyzed: job.analyzed_games,
              puzzles: job.puzzles_created,
            })}
          </div>
        )}

        {job && job.status === "cancelled" && job.job_id && (
          <div className="status-bar">
            {t("puzzles.cancelledStatus", {
              analyzed: job.analyzed_games,
              total: job.total_to_analyze,
              puzzles: job.puzzles_created,
            })}
          </div>
        )}

        {job && job.status === "error" && job.error_message && (
          <div className="err-text">{job.error_message}</div>
        )}

        {summary && summary.total_games > 0 && (
          <div className="small-muted summary-line">
            {t("puzzles.summaryLine", {
              analyzed: summary.analyzed_games,
              total: summary.total_games,
              pending: summary.pending_puzzles,
              solved: summary.solved_puzzles,
            })}
          </div>
        )}
      </div>

      {/* Active Puzzle Card */}
      {active && (
        <div className={`card ${solvedInfo ? "solved-card" : "info-card"}`}>
          <div className="history-header">
            <div className="card-title">
              {t("puzzles.activeTitle", { id: active.id, move: active.move_number })}
            </div>
            {active.game_url && (
              <a
                className="game-link"
                href={active.game_url}
                target="_blank"
                rel="noreferrer"
              >
                {t("puzzles.openGame")}
              </a>
            )}
          </div>

          <div className="puzzle-meta">
            <span>
              {active.game_white} – {active.game_black}
            </span>
            <span className="small-muted">
              {[active.platform, active.game_time_class, active.game_played_at]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>

          <div className="puzzle-blunder-line">
            <span>{t("puzzles.playedInGame")}</span>{" "}
            <strong className="red-text">{active.played_san}</strong>{" "}
            <span className={`cls-tag cls-${active.classification.toLowerCase()}`}>
              {t(`classification.${active.classification}`)}
            </span>{" "}
            <span className="small-muted">
              ({t("puzzles.lossPct", { loss: active.win_pct_loss.toFixed(1) })})
            </span>
          </div>

          {solvedInfo ? (
            <div className="puzzle-solved-box">
              <div className="solved-title">✓ {t("puzzles.solvedTitle")}</div>
              <div className="small-muted">
                {t("puzzles.solvedDetail", {
                  move: solvedInfo.playerMoveSan,
                  label: t(`classification.${solvedInfo.classification}`),
                  best: solvedInfo.bestMoveSan,
                })}
              </div>
              <div className="action-bar">
                <button
                  className="primary-btn"
                  onClick={puzzlesState.onNextPuzzle}
                  disabled={busy}
                >
                  {t("puzzles.nextPuzzle")}
                </button>
                <button
                  className="secondary-btn"
                  onClick={() => puzzlesState.onPlayFromSolved(active, solvedInfo.fenAfter)}
                  disabled={busy}
                >
                  {t("puzzles.playFromHere")}
                </button>
              </div>
              <button
                className="copy-pgn-btn full-width"
                onClick={() => puzzlesState.onRetryPuzzle(active)}
                disabled={busy}
              >
                {t("puzzles.retryPuzzle")}
              </button>
            </div>
          ) : (
            <div className="puzzle-prompt-box">
              <div className="prompt-text">{t("puzzles.findBetter")}</div>
              <div className="puzzle-prompt-actions">
                <button
                  className="secondary-btn"
                  onClick={() => puzzlesState.onShowOriginalMistake(active)}
                  disabled={busy}
                >
                  {t("puzzles.showOriginalMistake", { move: active.played_san })}
                </button>
                <button
                  className="copy-pgn-btn"
                  onClick={() => puzzlesState.onSkipPuzzle(active)}
                  disabled={busy}
                >
                  {t("puzzles.skipBtn")}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Rejection / AI Coach card when user makes a wrong move or inspects original mistake */}
      {rejectionNode}

      {/* Filters & Puzzle List */}
      <div className="card config-card">
        {summary && summary.accounts.length > 0 && (
          <div className="fen-row">
            <select
              className="text-input"
              value={puzzlesState.accountFilter}
              onChange={(e) => puzzlesState.onAccountFilterChange(e.target.value)}
            >
              <option value="">{t("puzzles.accountAll")}</option>
              {summary.accounts.map((acc) => {
                const key = `${acc.platform}:${acc.username}`;
                return (
                  <option key={key} value={key}>
                    {acc.username} ({acc.platform}) · {acc.pending_puzzles}/{acc.puzzles_count}
                  </option>
                );
              })}
            </select>
            {puzzlesState.accountFilter && !isJobRunning && (
              <button
                className="copy-pgn-btn"
                title="Delete account data"
                onClick={() => {
                  const [plat, uname] = puzzlesState.accountFilter.split(":");
                  if (
                    window.confirm(
                      t("puzzles.deleteAccountConfirm", { username: uname, platform: plat })
                    )
                  ) {
                    puzzlesState.onDeleteAccount(plat, uname);
                  }
                }}
              >
                🗑
              </button>
            )}
          </div>
        )}

        <div className="cat-pills">
          <button
            className={puzzlesState.statusFilter === "pending" ? "active" : ""}
            onClick={() => puzzlesState.onStatusFilterChange("pending")}
          >
            {t("puzzles.statusPending", { count: puzzlesState.pendingCount })}
          </button>
          <button
            className={puzzlesState.statusFilter === "solved" ? "active" : ""}
            onClick={() => puzzlesState.onStatusFilterChange("solved")}
          >
            {t("puzzles.statusSolved", { count: puzzlesState.solvedCount })}
          </button>
          <button
            className={puzzlesState.statusFilter === "all" ? "active" : ""}
            onClick={() => puzzlesState.onStatusFilterChange("all")}
          >
            {t("puzzles.statusAll")}
          </button>
        </div>

        <div className="cat-pills">
          {CLS_OPTIONS.map((opt) => {
            const activeCls = puzzlesState.classifications.includes(opt.key);
            return (
              <button
                key={opt.key}
                className={activeCls ? `active ${opt.css}` : ""}
                onClick={() => puzzlesState.onToggleClassification(opt.key)}
              >
                {opt.badge} {t(`classification.${opt.key}`)}
              </button>
            );
          })}
        </div>

        <div className="cat-pills">
          {(["", "white", "black"] as const).map((col) => (
            <button
              key={col || "all"}
              className={puzzlesState.colorFilter === col ? "active" : ""}
              onClick={() => puzzlesState.onColorFilterChange(col)}
            >
              {col === ""
                ? t("puzzles.colorAll")
                : col === "white"
                  ? t("puzzles.colorWhite")
                  : t("puzzles.colorBlack")}
            </button>
          ))}
        </div>

        <div className="historical-list">
          {puzzlesState.puzzles.length === 0 ? (
            <p className="small-muted">{t("puzzles.emptyList")}</p>
          ) : (
            puzzlesState.puzzles.map((p) => {
              const isSelected = active?.id === p.id;
              const opponent = p.player_color === "white" ? p.game_black : p.game_white;
              return (
                <button
                  key={p.id}
                  className={`historical-item ${isSelected ? "selected-puzzle" : ""}`}
                  onClick={() => puzzlesState.onSelectPuzzle(p)}
                >
                  <div className="historical-item-head">
                    <span className="historical-title">
                      <span className={`cls-tag cls-${p.classification.toLowerCase()}`}>
                        {p.classification === "Blunder"
                          ? "??"
                          : p.classification === "Mistake"
                            ? "?"
                            : "?!"}
                      </span>{" "}
                      {t("puzzles.moveNumShort", { move: p.move_number })} · {p.played_san}
                    </span>
                    <span className="eco-tag">
                      {p.status === "solved"
                        ? `✓ ${t("puzzles.solvedBadge")}`
                        : `-${p.win_pct_loss.toFixed(0)}%`}
                    </span>
                  </div>
                  <div className="historical-players">
                    {p.player_color === "white" ? "♔" : "♚"} vs {opponent} · {p.game_result}
                  </div>
                  <div className="historical-desc">
                    {[p.platform, p.game_time_class, p.game_played_at].filter(Boolean).join(" · ")}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
