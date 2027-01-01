import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import type { Arrow, Square } from "react-chessboard/dist/chessboard/types";
import { useTranslation } from "react-i18next";
import {
  isMuted,
  playBook,
  playCapture,
  playMove,
  playRetryError,
  setMuted as saveMuted,
} from "./audio/sounds";
import { ChessBoardPanel } from "./components/ChessBoardPanel";
import { SidePanel } from "./components/SidePanel";
import {
  analyzePendingGames,
  attemptPuzzle,
  cancelImport,
  deleteImportedAccount,
  evaluateMove,
  fetchBotMove,
  fetchExplanation,
  fetchHealth,
  fetchHistoricalGames,
  fetchImportStatus,
  fetchOpeningMove,
  fetchPuzzles,
  searchOpenings,
  startImport,
  updatePuzzleStatus,
} from "./services/api";
import type {
  BookMoveItem,
  BotElo,
  EvalMode,
  ExplainResponse,
  GameMode,
  HealthResponse,
  HistoricalCategory,
  HistoricalGameItem,
  ImportStatusResponse,
  OpeningItem,
  OpeningStrategy,
  PanelTab,
  Platform,
  PuzzleClassification,
  PuzzleItem,
  PuzzleSolvedInfo,
  PuzzleStatusFilter,
  RejectedAttempt,
  Side,
  SquareBadge,
} from "./types";

interface LocalizedMsg {
  key: string;
  params?: Record<string, string | number>;
}

const START_FEN = new Chess().fen();
const SETTINGS_KEY = "chess_trainer_settings";
const VALID_BOT_ELOS: BotElo[] = [800, 1200, 1500, 1800, 2200, "Max"];

interface SavedSettings {
  side: Side;
  botElo: BotElo;
  evalMode: EvalMode;
  autoExplainAfter: number;
  openingStrategy: OpeningStrategy;
}

const DEFAULT_SETTINGS: SavedSettings = {
  side: "white",
  botElo: 1500,
  evalMode: "strict",
  autoExplainAfter: 0,
  openingStrategy: "mainline",
};

function loadSavedSettings(): SavedSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<SavedSettings>;
    return {
      side: parsed.side === "black" ? "black" : "white",
      botElo: VALID_BOT_ELOS.includes(parsed.botElo as BotElo)
        ? (parsed.botElo as BotElo)
        : DEFAULT_SETTINGS.botElo,
      evalMode: parsed.evalMode === "relaxed" ? "relaxed" : "strict",
      autoExplainAfter:
        parsed.autoExplainAfter === 2 || parsed.autoExplainAfter === 3
          ? parsed.autoExplainAfter
          : 0,
      openingStrategy:
        parsed.openingStrategy === "weighted_variants" ? "weighted_variants" : "mainline",
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(settings: SavedSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    return;
  }
}

function applyUciMove(chess: Chess, uci: string) {
  return chess.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length > 4 ? uci[4] : undefined,
  });
}

function playSoundForMove(captured?: string) {
  if (captured) playCapture();
  else playMove();
}

function formatOpeningLabel(eco?: string | null, name?: string | null): string | null {
  if (!name) return null;
  return eco ? `${eco} — ${name}` : name;
}

function getGameOverKey(chess: Chess): string | null {
  if (!chess.isGameOver()) return null;
  if (chess.isCheckmate()) {
    return chess.turn() === "w" ? "gameOver.checkmateBlack" : "gameOver.checkmateWhite";
  }
  if (chess.isStalemate()) return "gameOver.stalemate";
  if (chess.isThreefoldRepetition()) return "gameOver.repetition";
  if (chess.isInsufficientMaterial()) return "gameOver.insufficient";
  return "gameOver.draw";
}

function computePvFen(attempt: RejectedAttempt, step: number): string {
  const board = new Chess(attempt.fenBefore);
  for (const uci of attempt.evalData.pv_uci.slice(0, step)) {
    applyUciMove(board, uci);
  }
  return board.fen();
}

function buildConsequenceArrows(attempt: RejectedAttempt): Arrow[] {
  const list: Arrow[] = [];
  const p = attempt.playerUci;
  const best = attempt.evalData.best_move_uci;
  if (p.length >= 4) {
    list.push([p.slice(0, 2) as Square, p.slice(2, 4) as Square, "rgba(239, 68, 68, 0.85)"]);
  }
  if (best.length >= 4) {
    list.push([
      best.slice(0, 2) as Square,
      best.slice(2, 4) as Square,
      "rgba(34, 197, 94, 0.9)",
    ]);
  }
  return list;
}

function buildPgn(
  initialFen: string,
  moveHistory: string[],
  side: Side,
  mode: GameMode,
  botElo: BotElo,
  openingLabel: string | null
): string {
  const board = initialFen === START_FEN ? new Chess() : new Chess(initialFen);
  for (const san of moveHistory) {
    board.move(san);
  }
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, ".");
  const botName =
    mode === "openings"
      ? "Opening Book"
      : botElo === "Max"
        ? "Stockfish (Max)"
        : `Stockfish (${botElo} Elo)`;
  let result = "*";
  if (board.isCheckmate()) {
    result = board.turn() === "w" ? "0-1" : "1-0";
  } else if (board.isDraw()) {
    result = "1/2-1/2";
  }
  board.header(
    "Event",
    mode === "openings" ? "Chess Trainer Opening Drill" : "Chess Trainer Free Play",
    "Site",
    "Chess Trainer v2.0",
    "Date",
    today,
    "White",
    side === "white" ? "Player" : botName,
    "Black",
    side === "black" ? "Player" : botName,
    "Result",
    result
  );
  if (initialFen !== START_FEN) {
    board.header("SetUp", "1", "FEN", initialFen);
  }
  if (openingLabel) {
    board.header("Opening", openingLabel);
  }
  return board.pgn();
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      void 0;
    }
  }
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export default function App() {
  const { t, i18n } = useTranslation();
  const initialSettings = useMemo(() => loadSavedSettings(), []);

  const [mode, setMode] = useState<GameMode>("free");
  const [activeTab, setActiveTab] = useState<PanelTab>("free");
  const [side, setSide] = useState<Side>(initialSettings.side);
  const [botElo, setBotElo] = useState<BotElo>(initialSettings.botElo);
  const [evalMode, setEvalMode] = useState<EvalMode>(initialSettings.evalMode);
  const [autoExplainAfter, setAutoExplainAfter] = useState<number>(
    initialSettings.autoExplainAfter
  );
  const [muted, setMutedState] = useState<boolean>(() => isMuted());

  const [initialFen, setInitialFen] = useState<string>(START_FEN);
  const [fen, setFen] = useState<string>(START_FEN);
  const [fenHistory, setFenHistory] = useState<string[]>([START_FEN]);
  const [moveHistory, setMoveHistory] = useState<string[]>([]);
  const [lastMoveSquares, setLastMoveSquares] = useState<[string, string] | null>(null);
  const [badge, setBadge] = useState<SquareBadge | null>(null);
  const [evalCpWhite, setEvalCpWhite] = useState<number>(20);
  const [busy, setBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<LocalizedMsg | null>(null);
  const [toastMsg, setToastMsg] = useState<LocalizedMsg | null>(null);

  const [rejectedAttempt, setRejectedAttempt] = useState<RejectedAttempt | null>(null);
  const [consecutiveErrors, setConsecutiveErrors] = useState<number>(0);
  const [consequencesRevealed, setConsequencesRevealed] = useState<boolean>(false);
  const [explanation, setExplanation] = useState<ExplainResponse | null>(null);
  const [explanationLoading, setExplanationLoading] = useState<boolean>(false);
  const [explanationError, setExplanationError] = useState<string | null>(null);

  const [pvStep, setPvStep] = useState<number | null>(null);
  const [pvPlaying, setPvPlaying] = useState<boolean>(false);

  const [openingQuery, setOpeningQuery] = useState<string>("");
  const [openingResults, setOpeningResults] = useState<OpeningItem[]>([]);
  const [selectedOpening, setSelectedOpening] = useState<OpeningItem | null>(null);
  const [openingStrategy, setOpeningStrategy] = useState<OpeningStrategy>(
    initialSettings.openingStrategy
  );
  const [activeOpeningLabel, setActiveOpeningLabel] = useState<string | null>(null);
  const [outOfBookHints, setOutOfBookHints] = useState<BookMoveItem[] | null>(null);
  const [openingCompleted, setOpeningCompleted] = useState<boolean>(false);
  const [hintArrow, setHintArrow] = useState<Arrow | null>(null);

  const [historicalQuery, setHistoricalQuery] = useState<string>("");
  const [historicalCategory, setHistoricalCategory] = useState<HistoricalCategory>("");
  const [historicalGames, setHistoricalGames] = useState<HistoricalGameItem[]>([]);
  const [activeHistorical, setActiveHistorical] = useState<HistoricalGameItem | null>(null);

  const [importStatus, setImportStatus] = useState<ImportStatusResponse | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [puzzlesList, setPuzzlesList] = useState<PuzzleItem[]>([]);
  const [puzzlesPendingCount, setPuzzlesPendingCount] = useState<number>(0);
  const [puzzlesSolvedCount, setPuzzlesSolvedCount] = useState<number>(0);
  const [activePuzzle, setActivePuzzle] = useState<PuzzleItem | null>(null);
  const [puzzleSolvedInfo, setPuzzleSolvedInfo] = useState<PuzzleSolvedInfo | null>(null);
  const [puzzleAccountFilter, setPuzzleAccountFilter] = useState<string>("");
  const [puzzleStatusFilter, setPuzzleStatusFilter] = useState<PuzzleStatusFilter>("pending");
  const [puzzleClassifications, setPuzzleClassifications] = useState<PuzzleClassification[]>([
    "Blunder",
    "Mistake",
  ]);
  const [puzzleColorFilter, setPuzzleColorFilter] = useState<"" | Side>("");

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const pvTimerRef = useRef<number | null>(null);
  const sessionRef = useRef<number>(0);
  const didInitRef = useRef<boolean>(false);
  const lastPuzzlesCreatedRef = useRef<number>(0);

  const currentLang = (i18n.language || "pl").slice(0, 2);

  useEffect(() => {
    saveSettings({ side, botElo, evalMode, autoExplainAfter, openingStrategy });
  }, [side, botElo, evalMode, autoExplainAfter, openingStrategy]);

  useEffect(() => {
    document.documentElement.lang = currentLang;
    document.title = t("appTitle");
  }, [currentLang, t]);

  useEffect(() => {
    fetchHealth().then(setHealth).catch(() => setHealth(null));
  }, []);

  useEffect(() => {
    if (mode !== "openings") return;
    const handle = window.setTimeout(() => {
      searchOpenings(openingQuery).then(setOpeningResults).catch(() => setOpeningResults([]));
    }, 200);
    return () => window.clearTimeout(handle);
  }, [mode, openingQuery]);

  useEffect(() => {
    if (activeTab !== "positions") return;
    const handle = window.setTimeout(() => {
      fetchHistoricalGames(historicalQuery, historicalCategory)
        .then(setHistoricalGames)
        .catch(() => setHistoricalGames([]));
    }, 180);
    return () => window.clearTimeout(handle);
  }, [activeTab, historicalQuery, historicalCategory]);

  const refreshPuzzles = useCallback(async () => {
    const [plat, uname] = puzzleAccountFilter ? puzzleAccountFilter.split(":") : ["", ""];
    try {
      const res = await fetchPuzzles({
        platform: plat,
        username: uname,
        classifications: puzzleClassifications,
        status: puzzleStatusFilter,
        color: puzzleColorFilter,
        limit: 100,
      });
      setPuzzlesList(res.puzzles);
      setPuzzlesPendingCount(res.pending_count);
      setPuzzlesSolvedCount(res.solved_count);
      return res.puzzles;
    } catch {
      return [];
    }
  }, [puzzleAccountFilter, puzzleClassifications, puzzleStatusFilter, puzzleColorFilter]);

  const refreshImportStatus = useCallback(async () => {
    try {
      const st = await fetchImportStatus();
      setImportStatus(st);
      if (st.job.puzzles_created !== lastPuzzlesCreatedRef.current) {
        lastPuzzlesCreatedRef.current = st.job.puzzles_created;
        void refreshPuzzles();
      }
      return st;
    } catch {
      return null;
    }
  }, [refreshPuzzles]);

  useEffect(() => {
    if (activeTab !== "puzzles") return;
    void refreshImportStatus();
    void refreshPuzzles();
  }, [activeTab, refreshImportStatus, refreshPuzzles]);

  const isBatchJobRunning =
    importStatus?.job.status === "importing" || importStatus?.job.status === "analyzing";

  useEffect(() => {
    if (!isBatchJobRunning) return;
    const timer = window.setInterval(() => {
      void refreshImportStatus().then((st) => {
        if (st && st.job.status !== "importing" && st.job.status !== "analyzing") {
          void refreshPuzzles();
        }
      });
    }, 1200);
    return () => window.clearInterval(timer);
  }, [isBatchJobRunning, refreshImportStatus, refreshPuzzles]);

  useEffect(() => {
    if (!pvPlaying || !rejectedAttempt) {
      if (pvTimerRef.current) window.clearInterval(pvTimerRef.current);
      return;
    }
    const total = rejectedAttempt.evalData.pv_uci.length;
    pvTimerRef.current = window.setInterval(() => {
      setPvStep((prev) => {
        const next = (prev ?? 0) + 1;
        if (next >= total) {
          setPvPlaying(false);
          return total;
        }
        return next;
      });
    }, 850);

    return () => {
      if (pvTimerRef.current) window.clearInterval(pvTimerRef.current);
    };
  }, [pvPlaying, rejectedAttempt]);

  const clearAttemptFeedback = useCallback(() => {
    setRejectedAttempt(null);
    setConsequencesRevealed(false);
    setExplanation(null);
    setExplanationError(null);
    setExplanationLoading(false);
    setPvStep(null);
    setPvPlaying(false);
  }, []);

  const triggerExplanation = useCallback(
    async (attempt: RejectedAttempt, lang: string = currentLang) => {
      setConsequencesRevealed(true);
      setExplanationLoading(true);
      setExplanationError(null);
      try {
        const res = await fetchExplanation({
          fen: attempt.fenBefore,
          player_uci: attempt.playerUci,
          best_uci: attempt.evalData.best_move_uci,
          eval_before_cp: attempt.evalData.eval_before_cp,
          eval_after_cp: attempt.evalData.eval_after_cp,
          pv_san: attempt.evalData.pv_san,
          best_pv_san: attempt.evalData.best_pv_san,
          engine_depth: attempt.evalData.engine_depth,
          language: lang,
        });
        setExplanation(res);
      } catch (err) {
        setExplanationError((err as Error).message);
      } finally {
        setExplanationLoading(false);
      }
    },
    [currentLang]
  );

  useEffect(() => {
    if (
      consequencesRevealed &&
      rejectedAttempt &&
      explanation &&
      explanation.language !== currentLang &&
      !explanationLoading
    ) {
      void triggerExplanation(rejectedAttempt, currentLang);
    }
  }, [currentLang, consequencesRevealed, rejectedAttempt, explanation, explanationLoading, triggerExplanation]);

  const requestBotReply = useCallback(
    async (
      currentFen: string,
      elo: BotElo,
      currentHistory: string[],
      currentFens: string[],
      sessionId: number
    ) => {
      if (new Chess(currentFen).isGameOver()) return;

      setBusy(true);
      setStatusMsg({ key: "status.botThinking" });
      try {
        const botRes = await fetchBotMove({ fen: currentFen, bot_elo: elo });
        if (sessionRef.current !== sessionId) return;
        const nextBoard = new Chess(currentFen);
        const applied = applyUciMove(nextBoard, botRes.move_uci);
        if (applied) {
          const nextFen = nextBoard.fen();
          setFen(nextFen);
          setFenHistory([...currentFens, nextFen]);
          setMoveHistory([...currentHistory, applied.san]);
          setLastMoveSquares([applied.from, applied.to]);
          playSoundForMove(applied.captured);
        }
      } catch (err) {
        if (sessionRef.current === sessionId) {
          setStatusMsg({ key: "status.botError", params: { message: (err as Error).message } });
        }
      } finally {
        if (sessionRef.current === sessionId) {
          setBusy(false);
          setStatusMsg(null);
        }
      }
    },
    []
  );

  const requestOpeningBotReply = useCallback(
    async (
      currentFen: string,
      strategy: OpeningStrategy,
      openingId: number | null,
      currentHistory: string[],
      currentFens: string[],
      sessionId: number
    ) => {
      setBusy(true);
      setStatusMsg({ key: "status.checkingBook" });
      try {
        const res = await fetchOpeningMove({ fen: currentFen, strategy, opening_id: openingId });
        if (sessionRef.current !== sessionId) return;
        const label = formatOpeningLabel(res.opening_eco, res.opening_name);
        if (label) setActiveOpeningLabel(label);

        if (res.selected_move_uci) {
          const nextBoard = new Chess(currentFen);
          const applied = applyUciMove(nextBoard, res.selected_move_uci);
          if (applied) {
            const nextFen = nextBoard.fen();
            setFen(nextFen);
            setFenHistory([...currentFens, nextFen]);
            setMoveHistory([...currentHistory, applied.san]);
            setLastMoveSquares([applied.from, applied.to]);
            setBadge({ square: applied.to, classification: "Book" });
            playSoundForMove(applied.captured);
          }
        } else if (res.line_completed || !res.in_book) {
          setOpeningCompleted(true);
        }
      } catch (err) {
        if (sessionRef.current === sessionId) {
          setStatusMsg({ key: "status.openingError", params: { message: (err as Error).message } });
        }
      } finally {
        if (sessionRef.current === sessionId) {
          setBusy(false);
          setStatusMsg(null);
        }
      }
    },
    []
  );

  const confirmResetIfActive = (): boolean => {
    if (moveHistory.length === 0) return true;
    if (new Chess(fen).isGameOver()) return true;
    return window.confirm(t("confirm.resetGame"));
  };

  const startNewGame = useCallback(
    (
      nextMode: GameMode = mode,
      nextSide: Side = side,
      nextOpening: OpeningItem | null = selectedOpening,
      nextStrategy: OpeningStrategy = openingStrategy,
      startFen: string = START_FEN,
      historical: HistoricalGameItem | null = null
    ) => {
      const sessionId = ++sessionRef.current;
      clearAttemptFeedback();
      setBusy(false);
      setStatusMsg(null);
      setInitialFen(startFen);
      setFen(startFen);
      setFenHistory([startFen]);
      setMoveHistory([]);
      setLastMoveSquares(null);
      setBadge(null);
      setEvalCpWhite(20);
      setToastMsg(null);
      setConsecutiveErrors(0);
      setOutOfBookHints(null);
      setOpeningCompleted(false);
      setHintArrow(null);
      setActiveHistorical(historical);
      setActiveOpeningLabel(formatOpeningLabel(nextOpening?.eco, nextOpening?.name));

      const startTurn = new Chess(startFen).turn();
      const playerTurn = nextSide === "white" ? "w" : "b";
      if (startTurn !== playerTurn) {
        if (nextMode === "free") {
          void requestBotReply(startFen, botElo, [], [startFen], sessionId);
        } else {
          void requestOpeningBotReply(
            startFen,
            nextStrategy,
            nextOpening?.id ?? null,
            [],
            [startFen],
            sessionId
          );
        }
      }
    },
    [
      mode,
      side,
      selectedOpening,
      openingStrategy,
      botElo,
      clearAttemptFeedback,
      requestBotReply,
      requestOpeningBotReply,
    ]
  );

  const handleLoadCustomFen = (rawFen: string): string | null => {
    const trimmed = rawFen.trim();
    let parsed: Chess;
    try {
      parsed = new Chess(trimmed);
    } catch {
      return t("positions.invalidFen");
    }
    if (!confirmResetIfActive()) return null;
    const normalizedFen = parsed.fen();
    const nextSide: Side = parsed.turn() === "w" ? "white" : "black";
    setMode("free");
    setActiveTab("free");
    setSide(nextSide);
    startNewGame("free", nextSide, selectedOpening, openingStrategy, normalizedFen, null);
    return null;
  };

  const handleSelectHistorical = (game: HistoricalGameItem) => {
    if (!confirmResetIfActive()) return;
    const parsed = new Chess(game.fen);
    const nextSide: Side = parsed.turn() === "w" ? "white" : "black";
    setMode("free");
    setActiveTab("free");
    setSide(nextSide);
    startNewGame("free", nextSide, selectedOpening, openingStrategy, parsed.fen(), game);
  };

  const handleUndo = () => {
    if (busy || moveHistory.length === 0) return;
    sessionRef.current += 1;
    const playerTurn = side === "white" ? "w" : "b";
    const currentTurn = new Chess(fen).turn();
    const pliesToPop = currentTurn === playerTurn && moveHistory.length >= 2 ? 2 : 1;
    const targetLen = Math.max(0, moveHistory.length - pliesToPop);
    const nextFens = fenHistory.slice(0, targetLen + 1);
    const targetFen = nextFens[nextFens.length - 1] ?? START_FEN;

    clearAttemptFeedback();
    setFen(targetFen);
    setFenHistory(nextFens);
    setMoveHistory(moveHistory.slice(0, targetLen));
    setLastMoveSquares(null);
    setBadge(null);
    setToastMsg(null);
  };

  const handleRequestOpeningHint = async () => {
    if (busy || mode !== "openings") return;
    setBusy(true);
    setStatusMsg({ key: "status.checkingBook" });
    try {
      const res = await fetchOpeningMove({
        fen,
        strategy: openingStrategy,
        opening_id: selectedOpening?.id ?? null,
      });
      if (res.selected_move_uci && res.selected_move_uci.length >= 4) {
        setHintArrow([
          res.selected_move_uci.slice(0, 2) as Square,
          res.selected_move_uci.slice(2, 4) as Square,
          "rgba(34, 197, 94, 0.9)",
        ]);
        if (res.selected_move_san) {
          setToastMsg({ key: "toast.hintMove", params: { move: res.selected_move_san } });
        }
      } else {
        setOpeningCompleted(true);
        setToastMsg({ key: "toast.noMoreBook" });
      }
    } catch (err) {
      setStatusMsg({ key: "status.openingApiError", params: { message: (err as Error).message } });
    } finally {
      setBusy(false);
      setStatusMsg(null);
    }
  };

  const submitOpeningMove = async (
    fenBefore: string,
    fenAfter: string,
    playerUci: string,
    targetSquare: string,
    nextHistory: string[],
    nextFens: string[],
    sessionId: number
  ) => {
    setBusy(true);
    setStatusMsg({ key: "status.checkingTheory" });
    try {
      const res = await fetchOpeningMove({
        fen: fenBefore,
        strategy: openingStrategy,
        opening_id: selectedOpening?.id ?? null,
        player_move_uci: playerUci,
      });
      if (sessionRef.current !== sessionId) return;
      const label = formatOpeningLabel(res.opening_eco, res.opening_name);
      if (label) setActiveOpeningLabel(label);

      if (!res.player_in_book) {
        setFen(fenBefore);
        setLastMoveSquares(null);
        playRetryError();
        setOutOfBookHints(res.moves);
        if (res.line_completed) setOpeningCompleted(true);
        return;
      }

      playBook();
      setFenHistory(nextFens);
      setMoveHistory(nextHistory);
      setBadge({ square: targetSquare, classification: "Book" });

      if (res.selected_move_uci) {
        const replyUci = res.selected_move_uci;
        window.setTimeout(() => {
          if (sessionRef.current !== sessionId) return;
          const replyBoard = new Chess(fenAfter);
          const applied = applyUciMove(replyBoard, replyUci);
          if (applied) {
            const replyFen = replyBoard.fen();
            setFen(replyFen);
            setFenHistory([...nextFens, replyFen]);
            setMoveHistory([...nextHistory, applied.san]);
            setLastMoveSquares([applied.from, applied.to]);
            setBadge({ square: applied.to, classification: "Book" });
            playSoundForMove(applied.captured);
          }
        }, 260);
      } else if (res.line_completed || !res.in_book) {
        setOpeningCompleted(true);
      }
    } catch (err) {
      if (sessionRef.current === sessionId) {
        setFen(fenBefore);
        setStatusMsg({ key: "status.openingApiError", params: { message: (err as Error).message } });
      }
    } finally {
      if (sessionRef.current === sessionId) {
        setBusy(false);
        setStatusMsg(null);
      }
    }
  };

  const submitFreePlayMove = async (
    fenBefore: string,
    fenAfter: string,
    playerUci: string,
    targetSquare: string,
    nextHistory: string[],
    nextFens: string[],
    gameEnded: boolean,
    sessionId: number
  ) => {
    setBusy(true);
    setStatusMsg({ key: "status.evaluating" });
    try {
      const res = await evaluateMove({ fen: fenBefore, player_move_uci: playerUci, mode: evalMode });
      if (sessionRef.current !== sessionId) return;
      const sign = side === "white" ? 1 : -1;

      if (res.accepted) {
        setEvalCpWhite(res.eval_after_cp * sign);
        setFenHistory(nextFens);
        setMoveHistory(nextHistory);
        setBadge({ square: targetSquare, classification: res.classification });
        setConsecutiveErrors(0);
        clearAttemptFeedback();

        if (res.classification === "Good") {
          setToastMsg({ key: "toast.goodMove", params: { best: res.best_move_san } });
        } else if (res.classification === "Inaccuracy") {
          setToastMsg({
            key: "toast.inaccuracy",
            params: { loss: res.win_pct_loss.toFixed(1), best: res.best_move_san },
          });
        }

        if (!gameEnded) void requestBotReply(fenAfter, botElo, nextHistory, nextFens, sessionId);
        return;
      }

      setFen(fenBefore);
      setLastMoveSquares(null);
      setEvalCpWhite(res.eval_before_cp * sign);
      setBadge({ square: targetSquare, classification: res.classification });
      playRetryError();

      const nextErrors = consecutiveErrors + 1;
      setConsecutiveErrors(nextErrors);

      const attempt: RejectedAttempt = { fenBefore, playerUci, evalData: res };
      setRejectedAttempt(attempt);
      setConsequencesRevealed(false);
      setExplanation(null);
      setExplanationError(null);
      setPvStep(null);
      setPvPlaying(false);

      if (autoExplainAfter > 0 && nextErrors >= autoExplainAfter) {
        void triggerExplanation(attempt);
      }
    } catch (err) {
      if (sessionRef.current === sessionId) {
        setFen(fenBefore);
        setStatusMsg({ key: "status.evalError", params: { message: (err as Error).message } });
      }
    } finally {
      if (sessionRef.current === sessionId) {
        setBusy(false);
        setStatusMsg(null);
      }
    }
  };

  const handlePlayerMove = (from: string, to: string, promotion?: string): boolean => {
    if (busy || pvStep !== null) return false;

    const board = new Chess(fen);
    if (board.isGameOver() || board.turn() !== (side === "white" ? "w" : "b")) return false;

    const fenBefore = board.fen();
    let moveObj;
    try {
      moveObj = board.move({ from, to, promotion });
    } catch {
      return false;
    }
    if (!moveObj) return false;

    const playerUci = `${moveObj.from}${moveObj.to}${moveObj.promotion ?? ""}`;
    const fenAfter = board.fen();
    const nextHistory = [...moveHistory, moveObj.san];
    const nextFens = [...fenHistory, fenAfter];

    setFen(fenAfter);
    setLastMoveSquares([moveObj.from, moveObj.to]);
    setToastMsg(null);
    setOutOfBookHints(null);
    setHintArrow(null);

    const sessionId = sessionRef.current;
    if (mode === "puzzles") {
      if (!activePuzzle || puzzleSolvedInfo) {
        setFen(fenBefore);
        return false;
      }
      playSoundForMove(moveObj.captured);
      void submitPuzzleAttempt(
        activePuzzle,
        fenBefore,
        fenAfter,
        playerUci,
        moveObj.to,
        sessionId
      );
    } else if (mode === "openings") {
      void submitOpeningMove(
        fenBefore,
        fenAfter,
        playerUci,
        moveObj.to,
        nextHistory,
        nextFens,
        sessionId
      );
    } else {
      playSoundForMove(moveObj.captured);
      void submitFreePlayMove(
        fenBefore,
        fenAfter,
        playerUci,
        moveObj.to,
        nextHistory,
        nextFens,
        board.isGameOver(),
        sessionId
      );
    }
    return true;
  };

  const loadPuzzleOnBoard = useCallback(
    (puzzle: PuzzleItem) => {
      sessionRef.current += 1;
      clearAttemptFeedback();
      setMode("puzzles");
      setActiveTab("puzzles");
      setActivePuzzle(puzzle);
      setPuzzleSolvedInfo(null);
      setActiveHistorical(null);
      setSide(puzzle.player_color);
      setInitialFen(puzzle.fen_before);
      setFen(puzzle.fen_before);
      setFenHistory([puzzle.fen_before]);
      setMoveHistory([]);
      setLastMoveSquares(null);
      setBadge(null);
      setToastMsg(null);
      setConsecutiveErrors(0);
      setOutOfBookHints(null);
      setOpeningCompleted(false);
      setHintArrow(null);
      const sign = puzzle.player_color === "white" ? 1 : -1;
      setEvalCpWhite(puzzle.eval_before_cp * sign);
    },
    [clearAttemptFeedback]
  );

  const submitPuzzleAttempt = async (
    puzzle: PuzzleItem,
    fenBefore: string,
    fenAfter: string,
    playerUci: string,
    targetSquare: string,
    sessionId: number
  ) => {
    setBusy(true);
    setStatusMsg({ key: "status.evaluating" });
    try {
      const res = await attemptPuzzle(puzzle.id, {
        player_move_uci: playerUci,
        mode: evalMode,
      });
      if (sessionRef.current !== sessionId) return;
      const sign = puzzle.player_color === "white" ? 1 : -1;

      if (res.accepted) {
        setEvalCpWhite(res.eval_after_cp * sign);
        setBadge({ square: targetSquare, classification: res.classification });
        setConsecutiveErrors(0);
        clearAttemptFeedback();
        setPuzzleSolvedInfo({
          puzzleId: puzzle.id,
          fenAfter,
          playerMoveSan: res.player_move_san,
          bestMoveSan: res.best_move_san,
          classification: res.classification,
          winPctLoss: res.win_pct_loss,
        });
        setActivePuzzle((prev) =>
          prev && prev.id === puzzle.id
            ? { ...prev, status: "solved", attempts: res.attempts }
            : prev
        );
        void refreshPuzzles();
        void refreshImportStatus();
        return;
      }

      setFen(fenBefore);
      setLastMoveSquares(null);
      setEvalCpWhite(res.eval_before_cp * sign);
      setBadge({ square: targetSquare, classification: res.classification });
      playRetryError();

      const nextErrors = consecutiveErrors + 1;
      setConsecutiveErrors(nextErrors);

      const attempt: RejectedAttempt = { fenBefore, playerUci, evalData: res };
      setRejectedAttempt(attempt);
      setConsequencesRevealed(false);
      setExplanation(null);
      setExplanationError(null);
      setPvStep(null);
      setPvPlaying(false);

      if (autoExplainAfter > 0 && nextErrors >= autoExplainAfter) {
        void triggerExplanation(attempt);
      }
    } catch (err) {
      if (sessionRef.current === sessionId) {
        setFen(fenBefore);
        setStatusMsg({ key: "status.evalError", params: { message: (err as Error).message } });
      }
    } finally {
      if (sessionRef.current === sessionId) {
        setBusy(false);
        setStatusMsg(null);
      }
    }
  };

  const handleShowOriginalMistake = (puzzle: PuzzleItem) => {
    const attempt: RejectedAttempt = {
      fenBefore: puzzle.fen_before,
      playerUci: puzzle.played_uci,
      evalData: {
        classification: puzzle.classification,
        accepted: false,
        win_pct_loss: puzzle.win_pct_loss,
        win_pct_before: 50,
        win_pct_after: Math.max(0, 50 - puzzle.win_pct_loss),
        eval_before_cp: puzzle.eval_before_cp,
        eval_after_cp: puzzle.eval_after_cp,
        best_move_uci: puzzle.best_uci,
        best_move_san: puzzle.best_san,
        player_move_san: puzzle.played_san,
        pv_san: puzzle.pv_san,
        pv_uci: puzzle.pv_uci,
        best_pv_san: puzzle.best_pv_san,
        engine_depth: puzzle.engine_depth,
      },
    };
    setRejectedAttempt(attempt);
    setConsecutiveErrors((c) => Math.max(1, c));
    setPvStep(null);
    setPvPlaying(false);
    void triggerExplanation(attempt);
  };

  const handleNextPuzzle = async () => {
    const currentId = activePuzzle?.id;
    const candidate = puzzlesList.find((p) => p.id !== currentId && p.status === "pending");
    if (candidate) {
      loadPuzzleOnBoard(candidate);
      return;
    }
    const fresh = await refreshPuzzles();
    const next = fresh.find((p) => p.id !== currentId) ?? fresh[0];
    if (next) {
      loadPuzzleOnBoard(next);
    } else {
      setActivePuzzle(null);
      setPuzzleSolvedInfo(null);
    }
  };

  const handleSkipPuzzle = async (puzzle: PuzzleItem) => {
    try {
      await updatePuzzleStatus(puzzle.id, "skipped");
      const fresh = await refreshPuzzles();
      void refreshImportStatus();
      const next = fresh.find((p) => p.id !== puzzle.id);
      if (next) loadPuzzleOnBoard(next);
      else {
        setActivePuzzle(null);
        setPuzzleSolvedInfo(null);
      }
    } catch {
      return;
    }
  };

  const handlePlayFromSolved = (puzzle: PuzzleItem, fenAfter: string) => {
    setActivePuzzle(null);
    setPuzzleSolvedInfo(null);
    setMode("free");
    setActiveTab("free");
    setSide(puzzle.player_color);
    startNewGame("free", puzzle.player_color, selectedOpening, openingStrategy, fenAfter, null);
  };

  const handleStartImport = async (params: {
    platform: Platform;
    username: string;
    limit: number;
    time_class: string;
  }) => {
    setImportError(null);
    lastPuzzlesCreatedRef.current = 0;
    try {
      const st = await startImport({ ...params, analyze: true });
      setImportStatus(st);
    } catch (err) {
      setImportError((err as Error).message);
    }
  };

  const handleAnalyzePending = async () => {
    setImportError(null);
    try {
      const [plat, uname] = puzzleAccountFilter ? puzzleAccountFilter.split(":") : ["", ""];
      const st = await analyzePendingGames({
        platform: plat || undefined,
        username: uname || undefined,
      });
      setImportStatus(st);
    } catch (err) {
      setImportError((err as Error).message);
    }
  };

  const handleCancelImport = async () => {
    try {
      const st = await cancelImport();
      setImportStatus(st);
    } catch {
      return;
    }
  };

  const handleDeleteAccount = async (platform: string, username: string) => {
    try {
      await deleteImportedAccount(platform, username);
      setPuzzleAccountFilter("");
      if (
        activePuzzle &&
        activePuzzle.platform === platform &&
        activePuzzle.username === username
      ) {
        setActivePuzzle(null);
        setPuzzleSolvedInfo(null);
      }
      await refreshImportStatus();
      await refreshPuzzles();
    } catch (err) {
      setImportError((err as Error).message);
    }
  };

  const displayedFen = useMemo(
    () => (pvStep !== null && rejectedAttempt ? computePvFen(rejectedAttempt, pvStep) : fen),
    [fen, pvStep, rejectedAttempt]
  );

  const arrows = useMemo(() => {
    if (pvStep !== null) return [];
    if (rejectedAttempt && consequencesRevealed) return buildConsequenceArrows(rejectedAttempt);
    if (hintArrow) return [hintArrow];
    return [];
  }, [rejectedAttempt, consequencesRevealed, pvStep, hintArrow]);

  const currentBoard = useMemo(() => new Chess(fen), [fen]);
  const gameOverKey = getGameOverKey(currentBoard);
  const gameOverText = gameOverKey ? t(gameOverKey) : null;

  const isPlayerTurn = !gameOverKey && currentBoard.turn() === (side === "white" ? "w" : "b");
  const turnLabel = gameOverKey
    ? t("board.gameOver")
    : isPlayerTurn
      ? side === "white"
        ? t("board.yourTurnWhite")
        : t("board.yourTurnBlack")
      : t("board.opponentTurn");

  const handleSwitchToFreePlay = () => {
    setMode("free");
    setOutOfBookHints(null);
    setOpeningCompleted(false);
    setHintArrow(null);
    setToastMsg({ key: "toast.switchedToFree" });
    if (!currentBoard.isGameOver() && currentBoard.turn() !== (side === "white" ? "w" : "b")) {
      void requestBotReply(fen, botElo, moveHistory, fenHistory, sessionRef.current);
    }
  };

  const handleCopyPgn = async () => {
    if (moveHistory.length === 0) return;
    const pgn = buildPgn(initialFen, moveHistory, side, mode, botElo, activeOpeningLabel);
    const ok = await copyToClipboard(pgn);
    setToastMsg({ key: ok ? "toast.pgnCopied" : "toast.pgnCopyFailed" });
  };

  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    if (initialSettings.side === "black") {
      void requestBotReply(START_FEN, initialSettings.botElo, [], [START_FEN], sessionRef.current);
    }
  }, [initialSettings, requestBotReply]);

  const activePositionBanner = activeHistorical
    ? {
        title: `${currentLang === "pl" ? activeHistorical.title_pl : activeHistorical.title_en} (${activeHistorical.year})`,
        subtitle: `${activeHistorical.white} – ${activeHistorical.black} · ${
          currentLang === "pl" ? activeHistorical.description_pl : activeHistorical.description_en
        }`,
      }
    : initialFen !== START_FEN
      ? { title: t("positions.customFenLabel"), subtitle: initialFen }
      : null;

  return (
    <div className="app-shell">
      <main className="main-area">
        <ChessBoardPanel
          fen={displayedFen}
          orientation={side}
          disabled={busy || pvStep !== null || (mode === "puzzles" && (!activePuzzle || Boolean(puzzleSolvedInfo)))}
          showEvalBar={mode === "free" || (mode === "puzzles" && Boolean(activePuzzle))}
          turnLabel={turnLabel}
          turnActive={isPlayerTurn && !busy}
          arrows={arrows}
          badge={pvStep === null ? badge : null}
          evalCpWhite={evalCpWhite}
          lastMoveSquares={pvStep === null ? lastMoveSquares : null}
          pvBanner={
            pvStep !== null && rejectedAttempt
              ? t("board.pvBanner", {
                  step: pvStep,
                  total: rejectedAttempt.evalData.pv_uci.length,
                })
              : null
          }
          onExitPv={() => {
            setPvPlaying(false);
            setPvStep(null);
          }}
          onMove={handlePlayerMove}
        />
      </main>

      <SidePanel
        config={{
          mode,
          activeTab,
          side,
          botElo,
          evalMode,
          autoExplainAfter,
          muted,
          canUndo: moveHistory.length > 0 && !(side === "black" && initialFen === START_FEN && moveHistory.length <= 1),
          onTabChange: (nextTab) => {
            if (nextTab === "positions" || nextTab === "puzzles") {
              setActiveTab(nextTab);
              return;
            }
            if (nextTab === mode) {
              setActiveTab(nextTab);
              return;
            }
            if (!confirmResetIfActive()) return;
            setActivePuzzle(null);
            setPuzzleSolvedInfo(null);
            setMode(nextTab);
            setActiveTab(nextTab);
            startNewGame(nextTab, side, selectedOpening, openingStrategy);
          },
          onSideChange: (nextSide) => {
            if (nextSide === side || !confirmResetIfActive()) return;
            setSide(nextSide);
            startNewGame(mode, nextSide, selectedOpening, openingStrategy, initialFen, activeHistorical);
          },
          onBotEloChange: setBotElo,
          onEvalModeChange: setEvalMode,
          onAutoExplainAfterChange: setAutoExplainAfter,
          onToggleMute: () => {
            const next = !muted;
            setMutedState(next);
            saveMuted(next);
          },
          onNewGame: () => {
            if (confirmResetIfActive()) startNewGame();
          },
          onUndo: handleUndo,
        }}
        openings={{
          query: openingQuery,
          results: openingResults,
          selected: selectedOpening,
          strategy: openingStrategy,
          activeLabel: activeOpeningLabel,
          outOfBookHints,
          completed: openingCompleted,
          onQueryChange: setOpeningQuery,
          onSelect: (op) => {
            if (!confirmResetIfActive()) return;
            setSelectedOpening(op);
            startNewGame("openings", side, op, openingStrategy);
          },
          onStrategyChange: (s) => {
            if (s === openingStrategy || !confirmResetIfActive()) return;
            setOpeningStrategy(s);
            startNewGame("openings", side, selectedOpening, s);
          },
          onRequestHint: () => void handleRequestOpeningHint(),
          onSwitchToFreePlay: () => {
            setActiveTab("free");
            handleSwitchToFreePlay();
          },
        }}
        positions={{
          query: historicalQuery,
          category: historicalCategory,
          games: historicalGames,
          activePosition: activePositionBanner,
          onQueryChange: setHistoricalQuery,
          onCategoryChange: setHistoricalCategory,
          onLoadCustomFen: handleLoadCustomFen,
          onSelectHistorical: handleSelectHistorical,
          onRetryActivePosition: () => {
            if (!confirmResetIfActive()) return;
            const parsed = new Chess(initialFen);
            const nextSide: Side = parsed.turn() === "w" ? "white" : "black";
            setSide(nextSide);
            startNewGame("free", nextSide, selectedOpening, openingStrategy, initialFen, activeHistorical);
          },
        }}
        puzzles={{
          importStatus,
          importError,
          puzzles: puzzlesList,
          pendingCount: puzzlesPendingCount,
          solvedCount: puzzlesSolvedCount,
          activePuzzle,
          solvedInfo: puzzleSolvedInfo,
          accountFilter: puzzleAccountFilter,
          statusFilter: puzzleStatusFilter,
          classifications: puzzleClassifications,
          colorFilter: puzzleColorFilter,
          onStartImport: (params) => void handleStartImport(params),
          onAnalyzePending: () => void handleAnalyzePending(),
          onCancelImport: () => void handleCancelImport(),
          onDeleteAccount: (plat, uname) => void handleDeleteAccount(plat, uname),
          onAccountFilterChange: setPuzzleAccountFilter,
          onStatusFilterChange: setPuzzleStatusFilter,
          onToggleClassification: (cls) => {
            setPuzzleClassifications((prev) => {
              if (prev.includes(cls)) {
                return prev.length > 1 ? prev.filter((c) => c !== cls) : prev;
              }
              return [...prev, cls];
            });
          },
          onColorFilterChange: setPuzzleColorFilter,
          onSelectPuzzle: loadPuzzleOnBoard,
          onNextPuzzle: () => void handleNextPuzzle(),
          onSkipPuzzle: (p) => void handleSkipPuzzle(p),
          onRetryPuzzle: loadPuzzleOnBoard,
          onPlayFromSolved: handlePlayFromSolved,
          onShowOriginalMistake: handleShowOriginalMistake,
        }}
        feedback={{
          busy,
          statusMessage: statusMsg ? t(statusMsg.key, statusMsg.params ?? {}) : null,
          toastMessage: toastMsg ? t(toastMsg.key, toastMsg.params ?? {}) : null,
          gameOverText,
          rejectedAttempt,
          consecutiveErrors,
          consequencesRevealed,
          explanation,
          explanationLoading,
          explanationError,
          onRevealConsequences: () => {
            if (rejectedAttempt) void triggerExplanation(rejectedAttempt);
          },
        }}
        pv={{
          step: pvStep,
          total: rejectedAttempt?.evalData.pv_uci.length ?? 0,
          playing: pvPlaying,
          onPlayToggle: () => {
            if (!rejectedAttempt) return;
            if (!pvPlaying) {
              setPvStep((prev) =>
                prev === null || prev >= rejectedAttempt.evalData.pv_uci.length ? 0 : prev
              );
              setPvPlaying(true);
            } else {
              setPvPlaying(false);
            }
          },
          onStepChange: (step) => {
            setPvPlaying(false);
            setPvStep(step);
          },
        }}
        moveHistory={moveHistory}
        onCopyPgn={() => void handleCopyPgn()}
        health={health}
      />
    </div>
  );
}
