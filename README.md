# ATLAS — Ground Control Station (`GCS-Software`)

Web-based Ground Control Station for **ArduCopter 4.5+** built on **Python (`FastAPI` + `pymavlink`)** and a modular vanilla JS frontend (Satellite Map, Artificial Horizon HUD, Multi-Window RPi Camera Feeds, IMU Vibration & SiK Radio Diagnostics, and automatic `.tlog` flight recording).

---

## 1. Run on Any PC (Windows / Linux / macOS)

Requires **64-bit Python 3.11 or 3.12** (recommended on Windows so all binary wheels install without C++/Rust compilers) and **Git**.

### Windows (PowerShell)
```powershell
# If the PC doesn't have Python 3.12 yet:
winget install -e --id Python.Python.3.12

git clone <YOUR_GITHUB_REPO_URL>
cd GCS-Software
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
python run_gcs.py
```

### Linux / macOS / WSL2
```bash
git clone <YOUR_GITHUB_REPO_URL>
cd GCS-Software
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
python run_gcs.py
```

Then open **http://127.0.0.1:8000** in your browser.
*(Because the server binds `0.0.0.0:8000` by default, any second laptop or tablet on the same Wi-Fi can also open `http://<GCS_PC_IP>:8000` simultaneously.)*

---

## 2. Connection Modes

| Scenario | Command |
|---|---|
| **ArduPilot SITL / `mavlink-router` (UDP)** | `python run_gcs.py` *(listens on `udpin:0.0.0.0:14550`)* |
| **SiK Telemetry Radio on Windows** | `python run_gcs.py --connect COM5 --baud 57600` |
| **SiK Telemetry Radio on Linux** | `python run_gcs.py --connect /dev/ttyUSB0 --baud 57600` |
| **Direct USB to Flight Controller** | `python run_gcs.py --connect COM6 --baud 115200` |
| **Development Mode (auto-reload)** | `python run_gcs.py --reload` |

To test raw MAVLink telemetry in the terminal without starting the web server:
```bash
python scripts/hello_mavlink.py --connect udpin:0.0.0.0:14550
```

---

## 3. Flight Logs (`.tlog`)

Every time the vehicle transitions from `DISARMED -> ARMED`, the backend automatically records raw MAVLink frames to:
```text
logs/FLT-YYYYMMDD-HHMMSS-S1.tlog
```
These `.tlog` files use the standard 8-byte microsecond timestamp header and open directly in **Mission Planner**, **QGroundControl**, and **ArduPilot UAVLogViewer**.

---

## 4. Running Tests

```bash
pip install -e ".[dev]"
pytest -v
```
