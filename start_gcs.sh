#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

echo "[ATLAS GCS] Checking for updates from GitHub..."
git pull --ff-only || true

if [ ! -x ".venv/bin/python" ]; then
    echo "[ATLAS GCS] First-time setup: creating virtual environment..."
    python3 -m venv .venv
    .venv/bin/python -m pip install --upgrade pip
fi

echo "[ATLAS GCS] Syncing dependencies..."
.venv/bin/python -m pip install -q -r requirements.txt

echo "[ATLAS GCS] Launching server..."
exec .venv/bin/python run_gcs.py "$@"
