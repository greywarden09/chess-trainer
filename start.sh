#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

FRONTEND_PORT="${FRONTEND_PORT:-5173}"

case "${1:-up}" in
  stop|down)
    echo "Zatrzymuję Trenera Szachowego v2.0..."
    docker compose down
    exit 0
    ;;
  logs)
    docker compose logs -f
    exit 0
    ;;
  up|--build|"")
    ;;
  *)
    echo "Użycie: $0 [up|stop|logs]"
    exit 1
    ;;
esac

if ! docker info >/dev/null 2>&1; then
  echo "BŁĄD: Docker daemon nie działa. Uruchom usługę Docker i spróbuj ponownie." >&2
  exit 1
fi

if ! curl -sf --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
  echo "UWAGA: Lokalna Ollama (http://127.0.0.1:11434) nie odpowiada — wyjaśnienia AI nie będą działać, dopóki nie uruchomisz Ollamy."
fi

echo "Buduję i uruchamiam kontenery (backend + frontend)..."
docker compose up --build -d

echo -n "Czekam na gotowość backendu (http://127.0.0.1:8000/api/health)"
for _ in $(seq 1 30); do
  if curl -sf http://127.0.0.1:8000/api/health >/dev/null 2>&1; then
    echo " OK!"
    break
  fi
  echo -n "."
  sleep 1
done

if ! curl -sf http://127.0.0.1:8000/api/health >/dev/null 2>&1; then
  echo ""
  echo "BŁĄD: Backend nie odpowiedział w oczekiwanym czasie. Logi:" >&2
  docker compose logs --tail=40 backend
  exit 1
fi

echo ""
echo "Trener Szachowy v2.0 działa!"
echo "  Frontend: http://localhost:${FRONTEND_PORT}"
echo "  Backend:  http://localhost:8000/api/health"
echo ""
echo "Przydatne komendy:"
echo "  ./start.sh logs  — podgląd logów na żywo"
echo "  ./start.sh stop  — zatrzymanie kontenerów"
