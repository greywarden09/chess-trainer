#!/usr/bin/env python3
"""Download the official Stockfish 17 Linux x86_64 AVX2 binary into backend/bin/stockfish."""

from __future__ import annotations

import io
import os
import stat
import sys
import tarfile
import urllib.request
from pathlib import Path

STOCKFISH_URL = (
    "https://github.com/official-stockfish/Stockfish/releases/download/"
    "sf_17/stockfish-ubuntu-x86-64-avx2.tar"
)
TARGET_PATH = Path(__file__).resolve().parent.parent / "bin" / "stockfish"


def main() -> int:
    if TARGET_PATH.exists() and os.access(TARGET_PATH, os.X_OK):
        print(f"Stockfish already present at {TARGET_PATH}")
        return 0

    TARGET_PATH.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading Stockfish from {STOCKFISH_URL} ...")
    req = urllib.request.Request(
        STOCKFISH_URL,
        headers={"User-Agent": "chess-trainer-v2-installer/1.0"},
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        archive_bytes = resp.read()

    print(f"Downloaded {len(archive_bytes) / (1024 * 1024):.1f} MB, extracting binary...")
    with tarfile.open(fileobj=io.BytesIO(archive_bytes), mode="r:*") as tar:
        binary_member = None
        for member in tar.getmembers():
            if not member.isfile():
                continue
            name = Path(member.name).name
            if name.startswith("stockfish-ubuntu") or name == "stockfish":
                binary_member = member
                break

        if binary_member is None:
            print("ERROR: Could not find stockfish binary inside archive.", file=sys.stderr)
            return 1

        extracted = tar.extractfile(binary_member)
        if extracted is None:
            print("ERROR: Failed to extract stockfish binary.", file=sys.stderr)
            return 1

        TARGET_PATH.write_bytes(extracted.read())

    TARGET_PATH.chmod(TARGET_PATH.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    print(f"Installed Stockfish binary to {TARGET_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
