"""Cross-platform launcher for ATLAS GCS.

Examples:
  # Default (ArduPilot SITL / mavlink-router on UDP 14550):
  python run_gcs.py

  # Real drone via SiK radio on Windows:
  python run_gcs.py --connect COM5 --baud 57600

  # Real drone via SiK radio on Linux:
  python run_gcs.py --connect /dev/ttyUSB0 --baud 57600
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys

# Ensure `src/` is importable even if `pip install -e .` was skipped
SRC_DIR = Path(__file__).resolve().parent / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

import uvicorn


def main() -> None:
    parser = argparse.ArgumentParser(description="Start the ATLAS Ground Control Station server")
    parser.add_argument(
        "--connect",
        default=os.getenv("GCS_CONNECT", "udpin:0.0.0.0:14550"),
        help="MAVLink connection string (e.g. udpin:0.0.0.0:14550, COM5, /dev/ttyUSB0)",
    )
    parser.add_argument(
        "--baud",
        type=int,
        default=int(os.getenv("GCS_BAUD", "57600")),
        help="Serial baud rate when using a COM / ttyUSB telemetry radio (default: 57600)",
    )
    parser.add_argument(
        "--host",
        default="0.0.0.0",
        help="Bind address (0.0.0.0 allows other laptops/tablets on LAN to view the UI)",
    )
    parser.add_argument("--port", type=int, default=8000, help="HTTP/WebSocket port (default: 8000)")
    parser.add_argument("--reload", action="store_true", help="Auto-reload backend on code changes")
    args = parser.parse_args()

    os.environ["GCS_CONNECT"] = args.connect
    os.environ["GCS_BAUD"] = str(args.baud)

    print(f"Starting ATLAS GCS -> http://127.0.0.1:{args.port}")
    print(f"MAVLink link       -> {args.connect} (baud={args.baud})")
    uvicorn.run("gcs.server:app", host=args.host, port=args.port, reload=args.reload)


if __name__ == "__main__":
    main()
