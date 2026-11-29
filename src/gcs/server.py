"""FastAPI server exposing telemetry WebSockets and flight command endpoints.

Run against SITL (default):
    uvicorn gcs.server:app --reload --port 8000

Run against SiK radio on Windows:
    $env:GCS_CONNECT="COM5"; $env:GCS_BAUD="57600"; uvicorn gcs.server:app --port 8000
"""

from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from gcs.mavlink_client import CommandOutcome, MavlinkClient, list_serial_ports

logger = logging.getLogger(__name__)

BROADCAST_HZ = 20.0
FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"

NETWORK_PRESETS = [
    {"value": "udpin:0.0.0.0:14550", "label": "UDP :14550 (SITL / Router Primary)"},
    {"value": "udpin:0.0.0.0:14551", "label": "UDP :14551 (Router Secondary)"},
    {"value": "tcp:127.0.0.1:5760", "label": "TCP 127.0.0.1:5760 (Direct SITL)"},
]


class CommandRequest(BaseModel):
    sysid: int = Field(default=1, ge=1, le=254)
    action: Literal["arm", "disarm", "force_disarm", "set_mode", "takeoff", "land", "rtl"]
    mode: str | None = None
    altitude_m: float = Field(default=5.0, ge=0.5, le=120.0)


class ConnectRequest(BaseModel):
    connection: str = Field(min_length=2, max_length=120)
    baud: int = Field(default=57600, ge=1200, le=3000000)


class ConnectionHub:
    """Tracks active WebSocket clients and fans out 20 Hz telemetry snapshots."""

    def __init__(self) -> None:
        self._clients: set[WebSocket] = set()

    def add(self, ws: WebSocket) -> None:
        self._clients.add(ws)

    def remove(self, ws: WebSocket) -> None:
        self._clients.discard(ws)

    async def broadcast(self, payload: dict) -> None:
        if not self._clients:
            return
        dead: list[WebSocket] = []
        for ws in list(self._clients):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self._clients.discard(ws)


def create_app(mav_client: MavlinkClient | None = None) -> FastAPI:
    """Create the FastAPI application (injecting a client makes testing easy)."""
    client = mav_client or MavlinkClient(
        connection_str=os.getenv("GCS_CONNECT", "udpin:0.0.0.0:14550"),
        baud=int(os.getenv("GCS_BAUD", "57600")),
    )
    hub = ConnectionHub()

    async def _broadcaster() -> None:
        interval = 1.0 / BROADCAST_HZ
        while True:
            await hub.broadcast(client.get_snapshot())
            await asyncio.sleep(interval)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        client.start()
        task = asyncio.create_task(_broadcaster(), name="ws-broadcaster")
        try:
            yield
        finally:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
            client.stop()

    app = FastAPI(title="Tactical GCS", version="0.1.0", lifespan=lifespan)
    app.state.mav = client
    app.state.hub = hub

    if FRONTEND_DIR.is_dir():
        app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")

    @app.get("/")
    async def index():
        index_file = FRONTEND_DIR / "index.html"
        if index_file.is_file():
            return FileResponse(index_file)
        return JSONResponse({"message": "GCS backend running. Frontend not built yet."})

    @app.get("/api/health")
    async def health():
        return {"status": "ok", "connection": client.connection_str}

    @app.get("/api/snapshot")
    async def snapshot():
        return client.get_snapshot()

    @app.get("/api/ports")
    async def get_ports():
        ports = await asyncio.to_thread(list_serial_ports)
        return {
            "current": {"connection": client.connection_str, "baud": client.baud},
            "presets": NETWORK_PRESETS,
            "serial_ports": ports,
        }

    @app.post("/api/connect")
    async def connect_link(req: ConnectRequest):
        target = req.connection.strip()
        try:
            await asyncio.to_thread(client.reconnect, target, req.baud)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Failed to open {target}: {exc}") from exc
        return {
            "ok": True,
            "connection": client.connection_str,
            "baud": client.baud,
        }

    @app.post("/api/command")
    async def send_command(req: CommandRequest):
        outcome: CommandOutcome
        if req.action == "arm":
            outcome = await client.arm(req.sysid, arm=True, force=False)
        elif req.action == "disarm":
            outcome = await client.arm(req.sysid, arm=False, force=False)
        elif req.action == "force_disarm":
            outcome = await client.arm(req.sysid, arm=False, force=True)
        elif req.action == "set_mode":
            if not req.mode:
                raise HTTPException(status_code=422, detail="'mode' is required for set_mode")
            outcome = await client.set_mode(req.sysid, req.mode)
        elif req.action == "takeoff":
            outcome = await client.takeoff(req.sysid, req.altitude_m)
        elif req.action == "land":
            outcome = await client.land(req.sysid)
        elif req.action == "rtl":
            outcome = await client.rtl(req.sysid)
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported action: {req.action}")

        return {
            "ok": outcome.ok,
            "command": outcome.command,
            "result_code": outcome.result_code,
            "result_name": outcome.result_name,
            "message": outcome.message,
        }

    @app.websocket("/ws")
    async def telemetry_ws(ws: WebSocket):
        await ws.accept()
        hub.add(ws)
        try:
            # Send an immediate snapshot on connect, then keep alive for client pings
            await ws.send_json(client.get_snapshot())
            while True:
                await ws.receive_text()
        except WebSocketDisconnect:
            pass
        finally:
            hub.remove(ws)

    return app


app = create_app()
