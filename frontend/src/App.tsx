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
  evaluateMove,
  fetchBotMove,
  fetchExplanation,
  fetchHealth,
  fetchOpeningMove,
  searchOpenings,
} from "./services/api";
import type {
  BookMoveItem,
  BotElo,
  EvalMode,
  ExplainResponse,
  GameMode,
  HealthResponse,
  OpeningItem,
  OpeningStrategy,
  RejectedAttempt,
  Side,
  SquareBadge,
} from "./types";

interface LocalizedMsg {
  key: string;
  params?: Record<string, string | number>;
}

const START_FEN = new Chess().fen();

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
  moveHistory: string[],
  side: Side,
  mode: GameMode,
  botElo: BotElo,
  openingLabel: string | null
): string {
  const board = new Chess();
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

  const [mode, setMode] = useState<GameMode>("free");
  const [side, setSide] = useState<Side>("white");
  const [botElo, setBotElo] = useState<BotElo>(1500);
  const [evalMode, setEvalMode] = useState<EvalMode>("strict");
  const [autoExplainAfter, setAutoExplainAfter] = useState<number>(0);
  const [muted, setMutedState] = useState<boolean>(() => isMuted());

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
  const [openingStrategy, setOpeningStrategy] = useState<OpeningStrategy>("mainline");
  const [activeOpeningLabel, setActiveOpeningLabel] = useState<string | null>(null);
  const [outOfBookHints, setOutOfBookHints] = useState<BookMoveItem[] | null>(null);
  const [openingCompleted, setOpeningCompleted] = useState<boolean>(false);
  const [hintArrow, setHintArrow] = useState<Arrow | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const pvTimerRef = useRef<number | null>(null);

  const currentLang = (i18n.language || "pl").slice(0, 2);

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
    async (currentFen: string, elo: BotElo, currentHistory: string[], currentFens: string[]) => {
      if (new Chess(currentFen).isGameOver()) return;

      setBusy(true);
      setStatusMsg({ key: "status.botThinking" });
      try {
        const botRes = await fetchBotMove({ fen: currentFen, bot_elo: elo });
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
        setStatusMsg({ key: "status.botError", params: { message: (err as Error).message } });
      } finally {
        setBusy(false);
        setStatusMsg(null);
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
      currentFens: string[]
    ) => {
      setBusy(true);
      setStatusMsg({ key: "status.checkingBook" });
      try {
        const res = await fetchOpeningMove({ fen: currentFen, strategy, opening_id: openingId });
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
        setStatusMsg({ key: "status.openingError", params: { message: (err as Error).message } });
      } finally {
        setBusy(false);
        setStatusMsg(null);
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
      nextStrategy: OpeningStrategy = openingStrategy
    ) => {
      clearAttemptFeedback();
      setFen(START_FEN);
      setFenHistory([START_FEN]);
      setMoveHistory([]);
      setLastMoveSquares(null);
      setBadge(null);
      setEvalCpWhite(20);
      setToastMsg(null);
      setConsecutiveErrors(0);
      setOutOfBookHints(null);
      setOpeningCompleted(false);
      setHintArrow(null);
      setActiveOpeningLabel(formatOpeningLabel(nextOpening?.eco, nextOpening?.name));

      if (nextSide === "black") {
        if (nextMode === "free") {
          void requestBotReply(START_FEN, botElo, [], [START_FEN]);
        } else {
          void requestOpeningBotReply(
            START_FEN,
            nextStrategy,
            nextOpening?.id ?? null,
            [],
            [START_FEN]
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

  const handleUndo = () => {
    if (busy || moveHistory.length === 0) return;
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
    nextFens: string[]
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
      setFen(fenBefore);
      setStatusMsg({ key: "status.openingApiError", params: { message: (err as Error).message } });
    } finally {
      setBusy(false);
      setStatusMsg(null);
    }
  };

  const submitFreePlayMove = async (
    fenBefore: string,
    fenAfter: string,
    playerUci: string,
    targetSquare: string,
    nextHistory: string[],
    nextFens: string[],
    gameEnded: boolean
  ) => {
    setBusy(true);
    setStatusMsg({ key: "status.evaluating" });
    try {
      const res = await evaluateMove({ fen: fenBefore, player_move_uci: playerUci, mode: evalMode });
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

        if (!gameEnded) void requestBotReply(fenAfter, botElo, nextHistory, nextFens);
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
      setFen(fenBefore);
      setStatusMsg({ key: "status.evalError", params: { message: (err as Error).message } });
    } finally {
      setBusy(false);
      setStatusMsg(null);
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

    if (mode === "openings") {
      void submitOpeningMove(fenBefore, fenAfter, playerUci, moveObj.to, nextHistory, nextFens);
    } else {
      playSoundForMove(moveObj.captured);
      void submitFreePlayMove(
        fenBefore,
        fenAfter,
        playerUci,
        moveObj.to,
        nextHistory,
        nextFens,
        board.isGameOver()
      );
    }
    return true;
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
      void requestBotReply(fen, botElo, moveHistory, fenHistory);
    }
  };

  const handleCopyPgn = async () => {
    if (moveHistory.length === 0) return;
    const pgn = buildPgn(moveHistory, side, mode, botElo, activeOpeningLabel);
    const ok = await copyToClipboard(pgn);
    setToastMsg({ key: ok ? "toast.pgnCopied" : "toast.pgnCopyFailed" });
  };

  return (
    <div className="app-shell">
      <main className="main-area">
        <ChessBoardPanel
          fen={displayedFen}
          orientation={side}
          disabled={busy || pvStep !== null}
          showEvalBar={mode === "free"}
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
          side,
          botElo,
          evalMode,
          autoExplainAfter,
          muted,
          canUndo: moveHistory.length > 0 && !(side === "black" && moveHistory.length <= 1),
          onModeChange: (nextMode) => {
            if (nextMode === mode || !confirmResetIfActive()) return;
            setMode(nextMode);
            startNewGame(nextMode, side, selectedOpening, openingStrategy);
          },
          onSideChange: (nextSide) => {
            if (nextSide === side || !confirmResetIfActive()) return;
            setSide(nextSide);
            startNewGame(mode, nextSide, selectedOpening, openingStrategy);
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
          onSwitchToFreePlay: handleSwitchToFreePlay,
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
