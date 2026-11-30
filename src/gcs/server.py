"""ATLAS GCS FastAPI application factory (wires Services + MVC Controllers)."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from gcs.controllers import commands, connection, params, telemetry, tools
from gcs.services import ConnectionHub, MavlinkClient

BROADCAST_HZ = 20.0
FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"


def create_app(mav_client: MavlinkClient | None = None) -> FastAPI:
    """Create the FastAPI application and register MVC routers."""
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

    app = FastAPI(title="ATLAS GCS", version="0.2.0", lifespan=lifespan)
    app.state.mav = client
    app.state.hub = hub

    if FRONTEND_DIR.is_dir():
        app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")

    @app.get("/")
    async def index():
        index_file = FRONTEND_DIR / "index.html"
        if index_file.is_file():
            return FileResponse(index_file)
        return JSONResponse({"message": "ATLAS GCS backend running."})

    app.include_router(telemetry.router)
    app.include_router(commands.router)
    app.include_router(connection.router)
    app.include_router(params.router)
    app.include_router(tools.router)

    return app


app = create_app()
