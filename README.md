# Chess Trainer v2.0

A local web application for chess training built with **React + TypeScript + Vite**, **Python + FastAPI**, **Stockfish**, **SQLite**, and **Ollama**.

## Features

- **Free Play (Engine-Guided Training)**
  - Play against a bot configurable from **800 Elo to Max**.
  - **Dual Stockfish architecture**: the bot's strength setting never lowers the quality of move evaluation — a separate full-strength MultiPV Stockfish instance evaluates every player move.
  - **Win% move classification** (`Best`, `Good`, `Inaccuracy`, `Mistake`, `Blunder`) with `Strict` and `Relaxed` modes plus a hard-threshold rule for critical saving/winning moves.
  - **Instant retry on mistakes**: rejected moves are reverted with an audio cue without spoiling the best move upfront.
  - **Consequences & AI Coach**: reveal red/green move arrows, step through or animate the 3–5 ply refutation line (PV), and get concise, fact-grounded explanations from a local **Ollama** model cached in SQLite.
- **Opening Drill**
  - Search and practice 3,800+ theoretical lines from [`lichess-org/chess-openings`](https://github.com/lichess-org/chess-openings).
  - Automatic **transposition handling** via normalized 4-field FEN keys.
  - Choose between `Mainline` and `Weighted Variants` bot strategies, request on-demand book hints, or seamlessly continue into Free Play once theory ends.
- **Multilingual UI & Explanations (`PL` / `EN`)**
  - Built-in `i18next` language switcher in the header; Ollama explanations and their SQLite cache automatically follow the selected language.

---

## Quick Start (Docker — Recommended)

### Prerequisites

- **Docker** and **Docker Compose** (v2+)
- *(Optional, for AI explanations)* [**Ollama**](https://ollama.com/) running locally on port `11434` with a pulled model (default: `qwen14-claude:latest`, or any model via `OLLAMA_MODEL`, e.g. `qwen2.5:14b` or `llama3.1:8b`).

### 1. Clone and start

```bash
git clone <your-repo-url> chess-trainer
cd chess-trainer
./start.sh
```

On the first run, the backend container automatically downloads the Lichess openings TSV files and builds `data/chess_trainer.db`.

Open **`http://localhost:5173`** in your browser.

### Useful commands

```bash
# Override Ollama model or frontend port
OLLAMA_MODEL=qwen2.5:14b FRONTEND_PORT=8080 ./start.sh

# Follow container logs
./start.sh logs

# Stop containers
./start.sh stop
```

> **Note (Linux networking):** Both containers use `network_mode: host` so the backend can talk directly to a local Ollama instance listening on `127.0.0.1:11434` without reconfiguring Ollama's bind address.

---

## Local Development Setup (Without Docker)

### Prerequisites

- **Python 3.12+** (with `venv` and `pip`)
- **Node.js 20+** and `npm`
- **Stockfish** (downloaded automatically by the helper script on Linux `x86_64`, or installed via your package manager, e.g. `sudo apt install stockfish` / `brew install stockfish`)
- *(Optional)* **Ollama** running locally on `http://localhost:11434`

### 1. Backend setup

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# Option A (Linux x86_64 AVX2): download Stockfish 17 locally into backend/bin/stockfish
.venv/bin/python scripts/download_stockfish.py

# Import Lichess openings into data/chess_trainer.db
.venv/bin/python scripts/import_openings.py

# Start FastAPI server (port 8000)
PYTHONPATH=. .venv/bin/uvicorn app.main:app --reload --port 8000
```

### 2. Frontend setup

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5173`** (Vite proxies `/api` requests to `http://127.0.0.1:8000`).

---

## Configuration

| Environment Variable | Default | Description |
| :--- | :--- | :--- |
| `STOCKFISH_PATH` | Auto-detected (`backend/bin/stockfish`, `PATH`, `/usr/games/stockfish`) | Path to Stockfish UCI binary |
| `DB_PATH` | `data/chess_trainer.db` | SQLite database path |
| `OLLAMA_URL` | `http://localhost:11434` | Local Ollama HTTP endpoint |
| `OLLAMA_MODEL` | `qwen14-claude:latest` | Ollama model used for `/api/explain` |
| `OLLAMA_TIMEOUT` | `90.0` | Timeout in seconds for Ollama requests |
| `EVAL_DEPTH` | `16` | Stockfish evaluation depth |
| `EVAL_TIME_LIMIT` | `0.45` | Max evaluation time in seconds |
| `FRONTEND_PORT` | `5173` | Port exposed by the frontend container |

---

## Testing & Verification

```bash
# Backend unit & integration tests (requires Stockfish + imported openings DB)
cd backend
PYTHONPATH=. .venv/bin/pytest -v

# Frontend TypeScript check & production build
cd frontend
npm run build
```

---

## Project Structure

```text
chess-trainer/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI routes
│   │   ├── config.py            # Environment configuration
│   │   ├── db.py                # SQLite schema, migrations & queries
│   │   ├── engine.py            # Dual Stockfish UCI manager (Evaluator + Bot)
│   │   ├── eval_classifier.py   # Win% formula & move classification
│   │   ├── ollama_client.py     # Multilingual Ollama client + SQLite cache
│   │   └── schemas.py           # Pydantic request/response models
│   ├── scripts/
│   │   ├── download_stockfish.py
│   │   └── import_openings.py
│   ├── tests/
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── public/sounds/retry_error.mp3
│   ├── src/
│   │   ├── audio/sounds.ts
│   │   ├── components/ChessBoardPanel.tsx
│   │   ├── components/SidePanel.tsx
│   │   ├── i18n/                # i18next config & pl/en locales
│   │   ├── services/api.ts
│   │   ├── App.tsx
│   │   └── App.css
│   ├── Dockerfile
│   ├── nginx.conf
│   └── package.json
├── docker-compose.yml
├── start.sh
└── LICENSE
```

---

## Third-Party Assets & Credits

- **Opening Database:** [`lichess-org/chess-openings`](https://github.com/lichess-org/chess-openings) — CC0 1.0 Public Domain.
- **Error Sound (`frontend/public/sounds/retry_error.mp3`):** derived from `840755__bassimat__fart-005.wav` on Freesound.org — CC0 1.0 Public Domain.
- **Chess Engine:** [Stockfish](https://stockfishchess.org/) (GPL-3.0) — invoked as an external UCI subprocess, not bundled in this repository.

## License

This project is licensed under the **MIT License** — see [LICENSE](LICENSE) for details.
