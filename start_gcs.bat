@echo off
setlocal
cd /d "%~dp0"

echo [ATLAS GCS] Checking for updates from GitHub...
git pull --ff-only

if not exist ".venv\Scripts\python.exe" (
    echo [ATLAS GCS] First-time setup: creating Python 3.12 virtual environment...
    py -3.12 -m venv .venv 2>nul || python -m venv .venv
    .venv\Scripts\python.exe -m pip install --upgrade pip
)

echo [ATLAS GCS] Syncing dependencies...
.venv\Scripts\python.exe -m pip install -q -r requirements.txt

echo [ATLAS GCS] Launching server...
.venv\Scripts\python.exe run_gcs.py %*
pause
