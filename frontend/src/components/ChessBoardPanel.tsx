import React, { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import type { Arrow, Square } from "react-chessboard/dist/chessboard/types";
import { useTranslation } from "react-i18next";
import type { Classification, Side, SquareBadge } from "../types";

interface ChessBoardPanelProps {
  fen: string;
  orientation: Side;
  disabled: boolean;
  showEvalBar: boolean;
  turnLabel: string;
  turnActive: boolean;
  arrows: Arrow[];
  badge: SquareBadge | null;
  evalCpWhite: number;
  lastMoveSquares: [string, string] | null;
  pvBanner?: string | null;
  onExitPv?: () => void;
  onMove: (from: string, to: string, promotion?: string) => boolean;
}

interface PendingPromotion {
  from: string;
  to: string;
  color: "w" | "b";
}

const BADGE_STYLE: Record<Classification, { symbol: string; bg: string }> = {
  Best: { symbol: "★", bg: "#22c55e" },
  Good: { symbol: "✓", bg: "#84cc16" },
  Inaccuracy: { symbol: "?!", bg: "#eab308" },
  Mistake: { symbol: "?", bg: "#f97316" },
  Blunder: { symbol: "??", bg: "#ef4444" },
  Book: { symbol: "📖", bg: "#3b82f6" },
};

const PROMOTION_PIECES: Array<{ code: "q" | "r" | "b" | "n"; white: string; black: string }> = [
  { code: "q", white: "♕", black: "♛" },
  { code: "r", white: "♖", black: "♜" },
  { code: "b", white: "♗", black: "♝" },
  { code: "n", white: "♘", black: "♞" },
];

function squareToPercent(square: string, orientation: Side): { left: string; top: string } {
  const file = square.charCodeAt(0) - "a".charCodeAt(0);
  const rank = parseInt(square[1], 10) - 1;
  const col = orientation === "white" ? file : 7 - file;
  const row = orientation === "white" ? 7 - rank : rank;
  return { left: `${col * 12.5}%`, top: `${row * 12.5}%` };
}

function cpToWhiteBarPct(cp: number): number {
  const clamped = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

function formatEvalLabel(cp: number): string {
  if (Math.abs(cp) >= 9000) return cp > 0 ? "+M" : "-M";
  const pawns = cp / 100;
  return `${pawns >= 0 ? "+" : ""}${pawns.toFixed(1)}`;
}

function findCheckedKingSquare(chess: Chess): string | null {
  if (!chess.inCheck()) return null;
  const turn = chess.turn();
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (sq && sq.type === "k" && sq.color === turn) {
        return sq.square;
      }
    }
  }
  return null;
}

export const ChessBoardPanel: React.FC<ChessBoardPanelProps> = ({
  fen,
  orientation,
  disabled,
  showEvalBar,
  turnLabel,
  turnActive,
  arrows,
  badge,
  evalCpWhite,
  lastMoveSquares,
  pvBanner,
  onExitPv,
  onMove,
}) => {
  const { t } = useTranslation();
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [boardWidth, setBoardWidth] = useState<number>(560);

  useEffect(() => {
    setSelectedSquare(null);
    setPendingPromotion(null);
  }, [fen, orientation]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.max(260, Math.floor(el.getBoundingClientRect().width));
      setBoardWidth((prev) => (prev === next ? prev : next));
    };

    updateWidth();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateWidth);
      return () => window.removeEventListener("resize", updateWidth);
    }

    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [showEvalBar]);

  const boardState = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const legalMovesFromSelected = useMemo(() => {
    if (!selectedSquare || disabled) return new Map<string, boolean>();
    const moves = boardState.moves({ square: selectedSquare as Square, verbose: true });
    const map = new Map<string, boolean>();
    for (const m of moves) {
      map.set(m.to, Boolean(m.captured));
    }
    return map;
  }, [boardState, selectedSquare, disabled]);

  const checkedKingSquare = useMemo(() => findCheckedKingSquare(boardState), [boardState]);

  const customSquareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (lastMoveSquares) {
      styles[lastMoveSquares[0]] = { backgroundColor: "rgba(250, 204, 21, 0.25)" };
      styles[lastMoveSquares[1]] = { backgroundColor: "rgba(250, 204, 21, 0.35)" };
    }
    if (checkedKingSquare) {
      styles[checkedKingSquare] = {
        ...styles[checkedKingSquare],
        background:
          "radial-gradient(circle, rgba(239, 68, 68, 0.85) 0%, rgba(239, 68, 68, 0.45) 58%, transparent 78%)",
      };
    }
    if (selectedSquare) {
      styles[selectedSquare] = {
        ...styles[selectedSquare],
        backgroundColor: "rgba(59, 130, 246, 0.45)",
      };
    }
    legalMovesFromSelected.forEach((isCapture, sq) => {
      styles[sq] = {
        ...styles[sq],
        background: isCapture
          ? "radial-gradient(circle, transparent 58%, rgba(15, 23, 42, 0.45) 62%, rgba(15, 23, 42, 0.45) 76%, transparent 80%)"
          : "radial-gradient(circle, rgba(15, 23, 42, 0.38) 22%, transparent 25%)",
      };
    });
    return styles;
  }, [lastMoveSquares, checkedKingSquare, selectedSquare, legalMovesFromSelected]);

  const tryMoveOrPromptPromotion = (from: string, to: string): boolean => {
    const piece = boardState.get(from as Square);
    const isPawnPromotion =
      piece?.type === "p" &&
      ((piece.color === "w" && to[1] === "8") || (piece.color === "b" && to[1] === "1"));

    if (isPawnPromotion) {
      const legal = boardState
        .moves({ square: from as Square, verbose: true })
        .some((m) => m.to === to);
      if (!legal) return false;
      setPendingPromotion({ from, to, color: piece.color });
      return false;
    }

    return onMove(from, to);
  };

  const handlePieceDrop = (source: Square, target: Square): boolean => {
    if (disabled || pendingPromotion) return false;
    setSelectedSquare(null);
    return tryMoveOrPromptPromotion(source, target);
  };

  const handleSquareClick = (square: Square) => {
    if (disabled || pendingPromotion) return;
    if (selectedSquare && legalMovesFromSelected.has(square)) {
      const from = selectedSquare;
      setSelectedSquare(null);
      tryMoveOrPromptPromotion(from, square);
      return;
    }
    const piece = boardState.get(square);
    if (piece && piece.color === boardState.turn()) {
      setSelectedSquare(square === selectedSquare ? null : square);
    } else {
      setSelectedSquare(null);
    }
  };

  const handlePromotionChoice = (promo: "q" | "r" | "b" | "n") => {
    if (!pendingPromotion) return;
    const { from, to } = pendingPromotion;
    setPendingPromotion(null);
    onMove(from, to, promo);
  };

  const whitePct = cpToWhiteBarPct(evalCpWhite);
  const whiteLeading = evalCpWhite >= 0;
  const labelAtTop =
    (orientation === "white" && !whiteLeading) || (orientation === "black" && whiteLeading);
  const badgePos = badge ? squareToPercent(badge.square, orientation) : null;
  const badgeInfo = badge ? BADGE_STYLE[badge.classification] : null;
  const evalLabel = formatEvalLabel(evalCpWhite);

  return (
    <div className="board-column">
      <div className="turn-bar">
        <span className={`turn-dot ${turnActive ? "active" : ""}`} />
        <span>{turnLabel}</span>
      </div>

      <div className="board-panel">
        {showEvalBar && (
          <div
            className="eval-bar"
            style={{ height: boardWidth }}
            title={t("board.evalTooltip", { eval: evalLabel })}
          >
            <div
              className="eval-bar-white"
              style={{
                height: `${whitePct}%`,
                bottom: orientation === "white" ? 0 : undefined,
                top: orientation === "black" ? 0 : undefined,
              }}
            />
            <span
              className={`eval-bar-label ${labelAtTop ? "top" : "bottom"} ${
                whiteLeading ? "on-white" : "on-black"
              }`}
            >
              {evalLabel}
            </span>
          </div>
        )}

        <div className="board-wrapper" ref={wrapperRef}>
          {pvBanner && (
            <div className="pv-banner">
              <span>{pvBanner}</span>
              {onExitPv && (
                <button className="pv-banner-btn" onClick={onExitPv}>
                  {t("board.exitPv")}
                </button>
              )}
            </div>
          )}

          <div
            className="board-stage"
            style={{ width: boardWidth, height: boardWidth }}
          >
            <Chessboard
              id="chess-trainer-board"
              boardWidth={boardWidth}
              position={fen}
              boardOrientation={orientation}
              onPieceDrop={handlePieceDrop}
              onSquareClick={handleSquareClick}
              onPromotionCheck={() => false}
              customArrows={arrows}
              customSquareStyles={customSquareStyles}
              arePiecesDraggable={!disabled && !pendingPromotion}
              showPromotionDialog={false}
              animationDuration={180}
              customDarkSquareStyle={{ backgroundColor: "#769656" }}
              customLightSquareStyle={{ backgroundColor: "#eeeed2" }}
            />

            {badge && badgePos && badgeInfo && (
              <div className="board-overlay">
                <div
                  className="square-badge"
                  title={t(`classification.${badge.classification}`)}
                  style={{
                    left: `calc(${badgePos.left} + 12.5% - 22px)`,
                    top: `calc(${badgePos.top} + 2px)`,
                    backgroundColor: badgeInfo.bg,
                  }}
                >
                  {badgeInfo.symbol}
                </div>
              </div>
            )}

            {pendingPromotion && (
              <div className="promotion-backdrop">
                <div className="promotion-dialog">
                  <div className="promotion-title">{t("board.promoteTitle")}</div>
                  <div className="promotion-choices">
                    {PROMOTION_PIECES.map((p) => (
                      <button
                        key={p.code}
                        className="promotion-btn"
                        onClick={() => handlePromotionChoice(p.code)}
                      >
                        {pendingPromotion.color === "w" ? p.white : p.black}
                      </button>
                    ))}
                  </div>
                  <button
                    className="secondary-btn full-width"
                    onClick={() => setPendingPromotion(null)}
                  >
                    {t("board.cancel")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
