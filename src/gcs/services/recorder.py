"""Standard MAVLink .tlog binary flight recorder.

File format (compatible with Mission Planner, QGroundControl, and UAVLogViewer):
Each record is:
  [8-byte big-endian uint64 UNIX timestamp in microseconds] + [raw MAVLink frame bytes]
"""

from __future__ import annotations

import logging
from pathlib import Path
import struct
import threading
import time
from typing import Any, BinaryIO

logger = logging.getLogger(__name__)

DEFAULT_LOGS_DIR = Path(__file__).resolve().parents[3] / "logs"


class TlogRecorder:
    """Thread-safe flight-session .tlog writer."""

    def __init__(self, logs_dir: Path | None = None) -> None:
        self.logs_dir = logs_dir or DEFAULT_LOGS_DIR
        self._lock = threading.Lock()
        self._file: BinaryIO | None = None
        self._active_log_id: str | None = None
        self._last_saved_file: str | None = None
        self._bytes_written: int = 0
        self._last_flush_mono: float = 0.0

    @property
    def is_recording(self) -> bool:
        with self._lock:
            return self._file is not None

    @property
    def bytes_written(self) -> int:
        with self._lock:
            return self._bytes_written

    @property
    def last_saved_file(self) -> str | None:
        with self._lock:
            return self._last_saved_file

    def start_session(self, log_id: str) -> Path:
        """Open a new `logs/<log_id>.tlog` file (closing any prior session first)."""
        with self._lock:
            self._close_locked()
            self.logs_dir.mkdir(parents=True, exist_ok=True)
            path = self.logs_dir / f"{log_id}.tlog"
            self._file = path.open("wb")
            self._active_log_id = log_id
            self._bytes_written = 0
            self._last_flush_mono = time.monotonic()
            logger.info("Started .tlog recording: %s", path)
            return path

    def write_message(self, msg: Any, timestamp_us: int | None = None) -> None:
        """Write one MAVLink message if recording is active and `msg` has raw wire bytes."""
        if not hasattr(msg, "get_msgbuf"):
            return
        raw = msg.get_msgbuf()
        if not raw:
            return

        ts_us = int(time.time() * 1_000_000) if timestamp_us is None else timestamp_us
        header = struct.pack(">Q", ts_us)

        with self._lock:
            if self._file is None:
                return
            self._file.write(header)
            self._file.write(raw)
            self._bytes_written += len(header) + len(raw)

            now = time.monotonic()
            if now - self._last_flush_mono >= 1.0:
                self._file.flush()
                self._last_flush_mono = now

    def stop_session(self) -> str | None:
        """Flush and close the active `.tlog` file, returning its filename."""
        with self._lock:
            return self._close_locked()

    def _close_locked(self) -> str | None:
        if self._file is None:
            return None
        filename = f"{self._active_log_id}.tlog" if self._active_log_id else None
        try:
            self._file.flush()
            self._file.close()
        except Exception as exc:
            logger.warning("Error closing .tlog file: %s", exc)
        self._file = None
        self._active_log_id = None
        if filename:
            self._last_saved_file = filename
            logger.info("Saved .tlog recording: %s (%d bytes)", filename, self._bytes_written)
        return filename
