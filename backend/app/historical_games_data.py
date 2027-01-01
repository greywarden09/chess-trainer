"""Curated historical grandmaster positions and classic endgames."""

from __future__ import annotations

import io
from typing import Any

import chess
import chess.pgn


def _fen_from_pgn(pgn: str) -> str:
    game = chess.pgn.read_game(io.StringIO(pgn))
    if game is None:
        raise ValueError("Invalid PGN in historical seed")
    board = game.board()
    for move in game.mainline_moves():
        board.push(move)
    return board.fen()


HISTORICAL_GAMES: list[dict[str, Any]] = [
    {
        "title_pl": "Partia w Operze (poświęcenie wieży)",
        "title_en": "The Opera Game (final attack)",
        "white": "Paul Morphy",
        "black": "Duke Karl / Count Isouard",
        "year": 1858,
        "event": "Paris Opera",
        "category": "attack",
        "fen": _fen_from_pgn(
            "1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 "
            "7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 "
            "12. O-O-O Rd8"
        ),
        "description_pl": "Białe na ruchu — Morphy rozbija obronę czarnych serią poświęceń.",
        "description_en": "White to move — Morphy breaks through Black's pinned defense.",
    },
    {
        "title_pl": "Partia Stulecia (poświęcenie hetmana)",
        "title_en": "Game of the Century (queen sacrifice)",
        "white": "Donald Byrne",
        "black": "Bobby Fischer",
        "year": 1956,
        "event": "Rosenwald Memorial, New York",
        "category": "tactics",
        "fen": _fen_from_pgn(
            "1. Nf3 Nf6 2. c4 g6 3. Nc3 Bg7 4. d4 O-O 5. Bf4 d5 6. Qb3 dxc4 "
            "7. Qxc4 c6 8. e4 Nbd7 9. Rd1 Nb6 10. Qc5 Bg4 11. Bg5 Na4 "
            "12. Qa3 Nxc3 13. bxc3 Nxe4 14. Bxe7 Qb6 15. Bc4 Nxc3 16. Bc5 Rfe8+ 17. Kf1"
        ),
        "description_pl": "Czarne na ruchu — 13-letni Fischer znajduje genialne 17...Be6!!",
        "description_en": "Black to move — 13-year-old Fischer finds the stunning 17...Be6!!",
    },
    {
        "title_pl": "Nieśmiertelna Partia Kasparowa",
        "title_en": "Kasparov's Immortal",
        "white": "Garry Kasparov",
        "black": "Veselin Topalov",
        "year": 1999,
        "event": "Hoogovens Wijk aan Zee",
        "category": "attack",
        "fen": _fen_from_pgn(
            "1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Be3 Bg7 5. Qd2 c6 6. f3 b5 "
            "7. Nge2 Nbd7 8. Bh6 Bxh6 9. Qxh6 Bb7 10. a3 e5 11. O-O-O Qe7 "
            "12. Kb1 a6 13. Nc1 O-O-O 14. Nb3 exd4 15. Rxd4 c5 16. Rd1 Nb6 "
            "17. g3 Kb8 18. Na5 Ba8 19. Bh3 d5 20. Qf4+ Ka7 21. Rhe1 d4 "
            "22. Nd5 Nbxd5 23. exd5 Qd6"
        ),
        "description_pl": "Białe na ruchu — słynne poświęcenie wieży 24. Rxd4!! i polowanie na króla.",
        "description_en": "White to move — the legendary 24. Rxd4!! rook sacrifice and king hunt.",
    },
    {
        "title_pl": "Nieśmiertelna Partia Anderssena",
        "title_en": "The Immortal Game",
        "white": "Adolf Anderssen",
        "black": "Lionel Kieseritzky",
        "year": 1851,
        "event": "London",
        "category": "attack",
        "fen": _fen_from_pgn(
            "1. e4 e5 2. f4 exf4 3. Bc4 Qh4+ 4. Kf1 b5 5. Bxb5 Nf6 6. Nf3 Qh6 "
            "7. d3 Nh5 8. Nh4 Qg5 9. Nf5 c6 10. g4 Nf6 11. Rg1 cxb5 12. h4 Qg6 "
            "13. h5 Qg5 14. Qf3 Ng8 15. Bxf4 Qf6 16. Nc3 Bc5 17. Nd5 Qxb2"
        ),
        "description_pl": "Białe na ruchu — Anderssen poświęca obie wieże i hetmana dla mata lekkimi figurami.",
        "description_en": "White to move — Anderssen sacrifices both rooks and queen for a minor-piece mate.",
    },
    {
        "title_pl": "Partia nr 6 meczu stulecia (przewaga pozycyjna)",
        "title_en": "World Championship Game 6 (squeeze)",
        "white": "Bobby Fischer",
        "black": "Boris Spassky",
        "year": 1972,
        "event": "World Championship, Reykjavik",
        "category": "attack",
        "fen": _fen_from_pgn(
            "1. c4 e6 2. Nf3 d5 3. d4 Nf6 4. Nc3 Be7 5. Bg5 O-O 6. e3 h6 "
            "7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 11. Rc1 Be6 "
            "12. Qa4 c5 13. Qa3 Rc8 14. Bb5 a6 15. dxc5 bxc5 16. O-O Ra7 "
            "17. Be2 Nd7 18. Nd4 Qf8 19. Nxe6 fxe6 20. e4 d4 21. f4 Qe7 "
            "22. e5 Rb8 23. Bc4 Kh8 24. Qh3 Nf8 25. b3 a5 26. f5 exf5 27. Rxf5 Nh7"
        ),
        "description_pl": "Białe na ruchu — Fischer realizuje miażdżący atak na skrzydle królewskim.",
        "description_en": "White to move — Fischer converts a crushing kingside attack.",
    },
    {
        "title_pl": "Botwinnik – Capablanca (przełom e4-e5)",
        "title_en": "Botvinnik vs Capablanca (e5 breakthrough)",
        "white": "Mikhail Botvinnik",
        "black": "Jose Raul Capablanca",
        "year": 1938,
        "event": "AVRO Tournament, Rotterdam",
        "category": "tactics",
        "fen": _fen_from_pgn(
            "1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 4. e3 d5 5. a3 Bxc3+ 6. bxc3 c5 "
            "7. cxd5 exd5 8. Bd3 O-O 9. Ne2 b6 10. O-O Ba6 11. Bxa6 Nxa6 "
            "12. Bb2 Qd7 13. a4 Rfe8 14. Qd3 c4 15. Qc2 Nb8 16. Rae1 Nc6 "
            "17. Ng3 Na5 18. f3 Nb3 19. e4 Qxa4 20. e5 Nd7 21. Qf2 g6 22. f4 f5 "
            "23. exf6 Nxf6 24. f5 Rxe1 25. Rxe1 Re8 26. Re6 Rxe6 27. fxe6 Kg7 "
            "28. Qf4 Qe8 29. Qe5 Qe7"
        ),
        "description_pl": "Białe na ruchu — jedno z najsłynniejszych poświęceń w historii (30. Ba3!!).",
        "description_en": "White to move — one of the most famous combinations in chess history (30. Ba3!!).",
    },
    {
        "title_pl": "Krótki marsz króla Shorta",
        "title_en": "Nigel Short's King Walk",
        "white": "Nigel Short",
        "black": "Jan Timman",
        "year": 1991,
        "event": "Tilburg",
        "category": "attack",
        "fen": _fen_from_pgn(
            "1. e4 Nf6 2. e5 Nd5 3. d4 d6 4. Nf3 g6 5. Bc4 Nb6 6. Bb3 Bg7 "
            "7. Qe2 Nc6 8. O-O O-O 9. h3 a5 10. a4 dxe5 11. dxe5 Nd4 "
            "12. Nxd4 Qxd4 13. Re1 e6 14. Nd2 Nd5 15. Nf3 Qc5 16. Qe4 Qb4 "
            "17. Bc4 Nb6 18. b3 Nxc4 19. bxc4 Re8 20. Rd1 Qc5 21. Qh4 b6 "
            "22. Be3 Qc6 23. Bh6 Bh8 24. Rd8 Bb7 25. Rad1 Bg7 26. R8d7 Rf8 "
            "27. Bxg7 Kxg7 28. R1d4 Rae8 29. Qf6+ Kg8 30. h4 h5"
        ),
        "description_pl": "Białe na ruchu — czarne są całkowicie związane, czas na marsz króla Kh2-g3-f4-g5-h6!",
        "description_en": "White to move — Black is paralyzed; time for the iconic king walk to h6!",
    },
    {
        "title_pl": "Capablanca – Tartakower (końcówka wieżowa)",
        "title_en": "Capablanca vs Tartakower (rook endgame)",
        "white": "Jose Raul Capablanca",
        "black": "Savielly Tartakower",
        "year": 1924,
        "event": "New York International",
        "category": "endgame",
        "fen": "8/2R2pk1/6p1/7p/5K2/2r3P1/5P1P/8 w - - 0 35",
        "description_pl": "Białe na ruchu — klasyczna aktywizacja króla w końcówce wieżowej w stylu Capablanki.",
        "description_en": "White to move — classic king activation in a rook endgame, Capablanca style.",
    },
    {
        "title_pl": "Pozycja Luceny (budowa mostu)",
        "title_en": "Lucena Position (building the bridge)",
        "white": "Classic Endgame",
        "black": "Classic Endgame",
        "year": 1497,
        "event": "Endgame Theory",
        "category": "endgame",
        "fen": "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1",
        "description_pl": "Białe na ruchu — fundamentalna wygrana końcówka wieżowa. Zbuduj most i wypromuj piona!",
        "description_en": "White to move — the fundamental winning rook endgame. Build the bridge and promote!",
    },
    {
        "title_pl": "Pozycja Philidora (obrona remisowa)",
        "title_en": "Philidor Position (drawing defense)",
        "white": "Classic Endgame",
        "black": "Classic Endgame",
        "year": 1777,
        "event": "Endgame Theory",
        "category": "endgame",
        "fen": "4k3/8/4P3/4K3/8/8/1r6/5R2 b - - 0 1",
        "description_pl": "Czarne na ruchu — klasyczna obrona Philidora na 6. linii dająca czysty remis.",
        "description_en": "Black to move — classic 3rd/6th-rank Philidor defense to hold the draw.",
    },
    {
        "title_pl": "Studium Saavedry (podpromocja na wieżę!)",
        "title_en": "Saavedra Position (rook underpromotion!)",
        "white": "Fernando Saavedra",
        "black": "Endgame Study",
        "year": 1895,
        "event": "Glasgow Weekly Citizen",
        "category": "endgame",
        "fen": "8/2P5/8/1k6/8/8/8/1K1r4 w - - 0 1",
        "description_pl": "Białe na ruchu — najsłynniejsze studium końcówkowe świata z podpromocją na wieżę.",
        "description_en": "White to move — the world's most famous endgame study featuring rook underpromotion.",
    },
    {
        "title_pl": "Carlsen – Karjakin (tie-break MŚ, mat poświęceniem)",
        "title_en": "Carlsen vs Karjakin (WCC tiebreak finale)",
        "white": "Magnus Carlsen",
        "black": "Sergey Karjakin",
        "year": 2016,
        "event": "World Championship Tiebreak, New York",
        "category": "tactics",
        "fen": "3r2k1/1p3pp1/1q5p/8/8/2R1P3/1P3QPP/6K1 w - - 0 49",
        "description_pl": "Białe na ruchu — finisz meczu o mistrzostwo świata, w którym Carlsen kończy partię efektownym motywem.",
        "description_en": "White to move — World Championship tiebreak climax with a decisive tactical finish.",
    },
    {
        "title_pl": "Końcówka pionowa z opozycją (klasyka)",
        "title_en": "King & Pawn Opposition Endgame",
        "white": "Endgame Practice",
        "black": "Endgame Practice",
        "year": 1900,
        "event": "Endgame Theory",
        "category": "endgame",
        "fen": "4k3/8/8/4P3/4K3/8/8/8 w - - 0 1",
        "description_pl": "Białe na ruchu — wykorzystaj opozycję i kluczowe pola, aby bezpiecznie doprowadzić piona do promocji.",
        "description_en": "White to move — use opposition and key squares to safely promote the pawn.",
    },
    {
        "title_pl": "Rubinstein – Rotlewi (Nieśmiertelna Rubinsteina)",
        "title_en": "Rubinstein's Immortal",
        "white": "Georg Rotlewi",
        "black": "Akiba Rubinstein",
        "year": 1907,
        "event": "Lodz",
        "category": "tactics",
        "fen": _fen_from_pgn(
            "1. d4 d5 2. Nf3 e6 3. e3 c5 4. c4 Nc6 5. Nc3 Nf6 6. dxc5 Bxc5 "
            "7. a3 a6 8. b4 Bd6 9. Bb2 O-O 10. Qd2 Qe7 11. Bd3 dxc4 12. Bxc4 b5 "
            "13. Bd3 Rd8 14. Qe2 Bb7 15. O-O Ne5 16. Nxe5 Bxe5 17. f4 Bc7 "
            "18. e4 Rac8 19. e5 Bb6+ 20. Kh1 Ng4 21. Be4 Qh4 22. g3"
        ),
        "description_pl": "Czarne na ruchu — jedno z najpiękniejszych poświęceń hetmana i wieży w dziejach szachów (22...Rxc3!!).",
        "description_en": "Black to move — one of the most breathtaking queen and rook sacrifices ever played (22...Rxc3!!).",
    },
]
