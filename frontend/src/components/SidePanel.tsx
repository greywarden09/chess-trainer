import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  changeAppLanguage,
  SUPPORTED_LANGUAGES,
  type AppLanguage,
} from "../i18n";
import { PuzzlesPanel, type SidePanelPuzzles } from "./PuzzlesPanel";
import type {
  BookMoveItem,
  BotElo,
  EvalMode,
  ExplainResponse,
  GameMode,
  HealthResponse,
  HistoricalCategory,
  HistoricalGameItem,
  OpeningItem,
  OpeningStrategy,
  PanelTab,
  RejectedAttempt,
  Side,
} from "../types";

export interface SidePanelConfig {
  mode: GameMode;
  activeTab: PanelTab;
  side: Side;
  botElo: BotElo;
  evalMode: EvalMode;
  autoExplainAfter: number;
  muted: boolean;
  canUndo: boolean;
  onTabChange: (tab: PanelTab) => void;
  onSideChange: (side: Side) => void;
  onBotEloChange: (elo: BotElo) => void;
  onEvalModeChange: (mode: EvalMode) => void;
  onAutoExplainAfterChange: (n: number) => void;
  onToggleMute: () => void;
  onNewGame: () => void;
  onUndo: () => void;
}

export interface SidePanelPositions {
  query: string;
  category: HistoricalCategory;
  games: HistoricalGameItem[];
  activePosition: { title: string; subtitle?: string } | null;
  onQueryChange: (q: string) => void;
  onCategoryChange: (c: HistoricalCategory) => void;
  onLoadCustomFen: (fen: string) => string | null;
  onSelectHistorical: (game: HistoricalGameItem) => void;
  onRetryActivePosition: () => void;
}

export interface SidePanelOpenings {
  query: string;
  results: OpeningItem[];
  selected: OpeningItem | null;
  strategy: OpeningStrategy;
  activeLabel: string | null;
  outOfBookHints: BookMoveItem[] | null;
  completed: boolean;
  onQueryChange: (q: string) => void;
  onSelect: (opening: OpeningItem | null) => void;
  onStrategyChange: (s: OpeningStrategy) => void;
  onRequestHint: () => void;
  onSwitchToFreePlay: () => void;
}

export interface SidePanelFeedback {
  busy: boolean;
  statusMessage: string | null;
  toastMessage: string | null;
  gameOverText: string | null;
  rejectedAttempt: RejectedAttempt | null;
  consecutiveErrors: number;
  consequencesRevealed: boolean;
  explanation: ExplainResponse | null;
  explanationLoading: boolean;
  explanationError: string | null;
  onRevealConsequences: () => void;
}

export interface SidePanelPv {
  step: number | null;
  total: number;
  playing: boolean;
  onPlayToggle: () => void;
  onStepChange: (step: number | null) => void;
}

interface SidePanelProps {
  config: SidePanelConfig;
  openings: SidePanelOpenings;
  positions: SidePanelPositions;
  puzzles: SidePanelPuzzles;
  feedback: SidePanelFeedback;
  pv: SidePanelPv;
  moveHistory: string[];
  onCopyPgn: () => void;
  health: HealthResponse | null;
}

const BOT_ELOS: BotElo[] = [800, 1200, 1500, 1800, 2200, "Max"];
const HISTORICAL_CATEGORIES: HistoricalCategory[] = ["", "endgame", "attack", "tactics"];

const PositionsPanel: React.FC<{
  positions: SidePanelPositions;
  lang: AppLanguage;
}> = ({ positions, lang }) => {
  const { t } = useTranslation();
  const [fenInput, setFenInput] = useState<string>("");
  const [fenError, setFenError] = useState<string | null>(null);

  const handleLoad = () => {
    const err = positions.onLoadCustomFen(fenInput);
    setFenError(err);
    if (!err) setFenInput("");
  };

  return (
    <div className="positions-panel">
      <div className="card config-card">
        <div className="card-title">{t("positions.customFenTitle")}</div>
        <div className="fen-row">
          <input
            type="text"
            placeholder={t("positions.fenPlaceholder")}
            value={fenInput}
            onChange={(e) => {
              setFenInput(e.target.value);
              if (fenError) setFenError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && fenInput.trim()) handleLoad();
            }}
          />
          <button
            className="primary-btn"
            onClick={handleLoad}
            disabled={!fenInput.trim()}
          >
            {t("positions.loadFen")}
          </button>
        </div>
        {fenError && <div className="err-text">{fenError}</div>}
      </div>

      <div className="card config-card">
        <div className="card-title">{t("positions.historicalTitle")}</div>
        <input
          className="text-input"
          type="text"
          placeholder={t("positions.searchPlaceholder")}
          value={positions.query}
          onChange={(e) => positions.onQueryChange(e.target.value)}
        />
        <div className="cat-pills">
          {HISTORICAL_CATEGORIES.map((cat) => (
            <button
              key={cat || "all"}
              className={positions.category === cat ? "active" : ""}
              onClick={() => positions.onCategoryChange(cat)}
            >
              {t(`positions.${cat || "all"}`)}
            </button>
          ))}
        </div>

        <div className="historical-list">
          {positions.games.length === 0 ? (
            <p className="small-muted">{t("positions.empty")}</p>
          ) : (
            positions.games.map((g) => (
              <button
                key={g.id}
                className="historical-item"
                onClick={() => positions.onSelectHistorical(g)}
              >
                <div className="historical-item-head">
                  <span className="historical-title">
                    {lang === "pl" ? g.title_pl : g.title_en}
                  </span>
                  <span className="eco-tag">{g.year}</span>
                </div>
                <div className="historical-players">
                  {g.white} – {g.black} · {g.event}
                </div>
                <div className="historical-desc">
                  {lang === "pl" ? g.description_pl : g.description_en}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

const OpeningControls: React.FC<{ openings: SidePanelOpenings }> = ({ openings }) => {
  const { t } = useTranslation();

  return (
    <>
      <div className="form-row">
        <label>{t("config.botStrategy")}</label>
        <div className="seg-group">
          <button
            className={openings.strategy === "mainline" ? "active" : ""}
            onClick={() => openings.onStrategyChange("mainline")}
          >
            {t("config.mainline")}
          </button>
          <button
            className={openings.strategy === "weighted_variants" ? "active" : ""}
            onClick={() => openings.onStrategyChange("weighted_variants")}
          >
            {t("config.variants")}
          </button>
        </div>
      </div>

      <div className="opening-search">
        <input
          type="text"
          placeholder={t("config.openingSearchPlaceholder")}
          value={openings.query}
          onChange={(e) => openings.onQueryChange(e.target.value)}
        />
        {openings.selected && (
          <div className="selected-opening">
            <span>
              <strong>{openings.selected.eco}</strong> {openings.selected.name}
            </span>
            <button onClick={() => openings.onSelect(null)} title={t("config.clearSelection")}>
              ✕
            </button>
          </div>
        )}
        <div className="opening-list">
          {openings.results.map((op) => (
            <button
              key={op.id}
              className={`opening-item ${openings.selected?.id === op.id ? "selected" : ""}`}
              onClick={() => openings.onSelect(op)}
              title={op.pgn}
            >
              <div className="opening-item-top">
                <span className="eco-tag">{op.eco}</span>
                <span className="op-name">{op.name}</span>
              </div>
              <span className="op-pgn">{op.pgn}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
};

const RejectionCard: React.FC<{ feedback: SidePanelFeedback; pv: SidePanelPv }> = ({
  feedback,
  pv,
}) => {
  const { t } = useTranslation();
  const attempt = feedback.rejectedAttempt;
  if (!attempt) return null;

  const { evalData } = attempt;
  const label = t(`classification.${evalData.classification}`);

  return (
    <div className="card error-card">
      <div className="card-title">
        {t("rejection.title", { label, loss: evalData.win_pct_loss.toFixed(1) })}
      </div>
      <p className="small-muted">
        {t("rejection.subtitle", {
          move: evalData.player_move_san,
          attempt: feedback.consecutiveErrors,
        })}
      </p>

      {!feedback.consequencesRevealed ? (
        <button className="danger-btn full-width" onClick={feedback.onRevealConsequences}>
          {t("rejection.revealBtn")}
        </button>
      ) : (
        <div className="consequences-box">
          <div className="best-line">
            {t("rejection.bestMove")}{" "}
            <strong className="green-text">{evalData.best_move_san}</strong>
          </div>

          {evalData.pv_san.length > 0 && (
            <div className="pv-section">
              <div className="pv-moves">
                {t("rejection.pvLine")} <code>{evalData.pv_san.join(" ")}</code>
              </div>
              <div className="pv-controls">
                <button onClick={pv.onPlayToggle}>
                  {pv.playing ? t("rejection.pause") : t("rejection.animatePv")}
                </button>
                <button
                  onClick={() => pv.onStepChange(pv.step === null ? 1 : Math.max(0, pv.step - 1))}
                  disabled={pv.step === 0}
                >
                  ◀
                </button>
                <button
                  onClick={() =>
                    pv.onStepChange(pv.step === null ? 1 : Math.min(pv.total, pv.step + 1))
                  }
                  disabled={pv.step !== null && pv.step >= pv.total}
                >
                  ▶
                </button>
                {pv.step !== null && (
                  <button onClick={() => pv.onStepChange(null)}>{t("rejection.backToGame")}</button>
                )}
              </div>
            </div>
          )}

          <div className="explanation-box">
            <div className="explanation-header">
              <span>{t("rejection.aiHeader")}</span>
              {feedback.explanation && (
                <span className="cache-tag">
                  {feedback.explanation.cached
                    ? t("rejection.cache")
                    : feedback.explanation.model_name}
                </span>
              )}
            </div>
            {feedback.explanationLoading && (
              <p className="small-muted">{t("rejection.loading")}</p>
            )}
            {feedback.explanationError && (
              <p className="err-text">{feedback.explanationError}</p>
            )}
            {feedback.explanation && <p>{feedback.explanation.explanation}</p>}
          </div>
        </div>
      )}
    </div>
  );
};

export const SidePanel: React.FC<SidePanelProps> = ({
  config,
  openings,
  positions,
  puzzles,
  feedback,
  pv,
  moveHistory,
  onCopyPgn,
  health,
}) => {
  const { t, i18n } = useTranslation();
  const [settingsOpen, setSettingsOpen] = useState<boolean>(true);
  const historyRef = useRef<HTMLDivElement | null>(null);
  const currentLang = (i18n.language || "pl").slice(0, 2) as AppLanguage;

  useEffect(() => {
    if (historyRef.current) {
      historyRef.current.scrollTop = historyRef.current.scrollHeight;
    }
  }, [moveHistory.length]);

  const movePairs: Array<{ num: number; white: string; black?: string }> = [];
  for (let i = 0; i < moveHistory.length; i += 2) {
    movePairs.push({
      num: Math.floor(i / 2) + 1,
      white: moveHistory[i],
      black: moveHistory[i + 1],
    });
  }

  return (
    <aside className="side-panel">
      <div className="panel-header">
        <div>
          <h1>{t("appTitle")}</h1>
          {health && (
            <div className="health-pills">
              <span className={`pill ${health.engine_running ? "ok" : "err"}`}>
                Stockfish {health.engine_running ? "OK" : "OFF"}
              </span>
              <span className={`pill ${health.ollama_available ? "ok" : "warn"}`}>
                Ollama {health.ollama_available ? health.ollama_model : "OFF"}
              </span>
              <span className="pill ok">
                {t("health.openings", { count: health.openings_count })}
              </span>
            </div>
          )}
        </div>
        <div className="header-actions">
          <div className="lang-switch">
            {SUPPORTED_LANGUAGES.map((lang) => (
              <button
                key={lang}
                className={currentLang === lang ? "active" : ""}
                onClick={() => changeAppLanguage(lang)}
              >
                {lang.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            className="icon-btn"
            onClick={config.onToggleMute}
            title={config.muted ? t("audio.unmute") : t("audio.mute")}
          >
            {config.muted ? "🔇" : "🔊"}
          </button>
        </div>
      </div>

      <div className="mode-tabs four-cols">
        <button
          className={config.activeTab === "free" ? "active" : ""}
          onClick={() => config.onTabChange("free")}
        >
          {t("mode.free")}
        </button>
        <button
          className={config.activeTab === "openings" ? "active" : ""}
          onClick={() => config.onTabChange("openings")}
        >
          {t("mode.openings")}
        </button>
        <button
          className={config.activeTab === "positions" ? "active" : ""}
          onClick={() => config.onTabChange("positions")}
        >
          {t("mode.positions")}
        </button>
        <button
          className={config.activeTab === "puzzles" ? "active" : ""}
          onClick={() => config.onTabChange("puzzles")}
        >
          {t("mode.puzzles")}
        </button>
      </div>

      {config.activeTab === "positions" ? (
        <PositionsPanel positions={positions} lang={currentLang} />
      ) : config.activeTab === "puzzles" ? (
        <>
          {feedback.statusMessage && <div className="status-bar">{feedback.statusMessage}</div>}
          <PuzzlesPanel
            puzzlesState={puzzles}
            busy={feedback.busy}
            rejectionNode={<RejectionCard feedback={feedback} pv={pv} />}
          />
        </>
      ) : (
        <>
          <div className="action-bar">
            <button
              className="primary-btn"
              onClick={config.onNewGame}
              disabled={feedback.busy}
            >
              {t("config.newGame")}
            </button>
            {config.mode === "free" ? (
              <button
                className="secondary-btn"
                onClick={config.onUndo}
                disabled={!config.canUndo || feedback.busy}
              >
                {t("config.undo")}
              </button>
            ) : (
              <button
                className="secondary-btn"
                onClick={openings.onRequestHint}
                disabled={feedback.busy || openings.completed}
              >
                {t("config.hint")}
              </button>
            )}
          </div>

          {feedback.statusMessage && <div className="status-bar">{feedback.statusMessage}</div>}
          {feedback.toastMessage && <div className="toast-box">{feedback.toastMessage}</div>}
          {feedback.gameOverText && <div className="gameover-box">{feedback.gameOverText}</div>}

          <RejectionCard feedback={feedback} pv={pv} />

          {config.mode === "free" && positions.activePosition && (
            <div className="card info-card">
              <div className="history-header">
                <div className="card-title">{t("positions.activePosition")}</div>
                <button
                  className="copy-pgn-btn"
                  onClick={positions.onRetryActivePosition}
                  disabled={feedback.busy}
                >
                  {t("positions.retryPosition")}
                </button>
              </div>
              <div className="active-pos-title">{positions.activePosition.title}</div>
              {positions.activePosition.subtitle && (
                <p className="small-muted">{positions.activePosition.subtitle}</p>
              )}
            </div>
          )}

      {config.mode === "openings" && openings.activeLabel && (
        <div className="card info-card">
          <div className="card-title">{t("openings.active")}</div>
          <div>{openings.activeLabel}</div>
        </div>
      )}

      {config.mode === "openings" && (openings.outOfBookHints || openings.completed) && (
        <div className="card warning-card">
          <div className="card-title">
            {openings.completed ? t("openings.completed") : t("openings.outOfBook")}
          </div>
          {openings.outOfBookHints && openings.outOfBookHints.length > 0 && (
            <div className="hint-list">
              <span>{t("openings.bookHints")} </span>
              {openings.outOfBookHints.slice(0, 5).map((m) => (
                <span key={m.uci_move} className="hint-chip">
                  {m.san_move}
                </span>
              ))}
            </div>
          )}
          <button
            className="secondary-btn full-width"
            onClick={openings.onSwitchToFreePlay}
          >
            {t("openings.continueFreePlay")}
          </button>
        </div>
      )}

      <div className="card config-card">
        <button
          className="collapse-header"
          onClick={() => setSettingsOpen((prev) => !prev)}
        >
          <span>{t("config.title")}</span>
          <span>{settingsOpen ? "▾" : "▸"}</span>
        </button>

        {settingsOpen && (
          <>
            <div className="form-row">
              <label>{t("config.side")}</label>
              <div className="seg-group">
                <button
                  className={config.side === "white" ? "active" : ""}
                  onClick={() => config.onSideChange("white")}
                >
                  {t("config.white")}
                </button>
                <button
                  className={config.side === "black" ? "active" : ""}
                  onClick={() => config.onSideChange("black")}
                >
                  {t("config.black")}
                </button>
              </div>
            </div>

            {config.mode === "free" ? (
              <>
                <div className="form-row">
                  <label>{t("config.botStrength")}</label>
                  <select
                    value={String(config.botElo)}
                    onChange={(e) => {
                      const v = e.target.value;
                      config.onBotEloChange(v === "Max" ? "Max" : (Number(v) as BotElo));
                    }}
                  >
                    {BOT_ELOS.map((elo) => (
                      <option key={String(elo)} value={String(elo)}>
                        {elo === "Max" ? t("config.botMax") : t("config.botElo", { elo })}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-row">
                  <label>{t("config.evalMode")}</label>
                  <div className="seg-group">
                    <button
                      className={config.evalMode === "strict" ? "active" : ""}
                      onClick={() => config.onEvalModeChange("strict")}
                      title={t("config.strictTitle")}
                    >
                      {t("config.strict")}
                    </button>
                    <button
                      className={config.evalMode === "relaxed" ? "active" : ""}
                      onClick={() => config.onEvalModeChange("relaxed")}
                      title={t("config.relaxedTitle")}
                    >
                      {t("config.relaxed")}
                    </button>
                  </div>
                </div>

                <div className="form-row">
                  <label>{t("config.autoExplain")}</label>
                  <select
                    value={config.autoExplainAfter}
                    onChange={(e) => config.onAutoExplainAfterChange(Number(e.target.value))}
                  >
                    <option value={0}>{t("config.autoExplainOff")}</option>
                    <option value={2}>{t("config.autoExplainAfter", { count: 2 })}</option>
                    <option value={3}>{t("config.autoExplainAfter", { count: 3 })}</option>
                  </select>
                </div>
              </>
            ) : (
              <OpeningControls openings={openings} />
            )}
          </>
        )}
      </div>

          <div className="card history-card" ref={historyRef}>
            <div className="history-header">
              <div className="card-title">{t("history.title")}</div>
              <button
                className="copy-pgn-btn"
                onClick={onCopyPgn}
                disabled={moveHistory.length === 0}
              >
                {t("history.copyPgn")}
              </button>
            </div>
            {movePairs.length === 0 ? (
              <p className="small-muted">{t("history.empty")}</p>
            ) : (
              <div className="history-grid">
                {movePairs.map((pair) => (
                  <div key={pair.num} className="history-row">
                    <span className="move-num">{pair.num}.</span>
                    <span>{pair.white}</span>
                    <span>{pair.black ?? ""}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
};
