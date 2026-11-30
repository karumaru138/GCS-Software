"""Telemetry snapshot & WebSocket stream controller."""

from __future__ import annotations

from fastapi import APIRouter, Request, WebSocket, WebSocketDisconnect

router = APIRouter()


@router.get("/api/health")
async def health(request: Request):
    client = request.app.state.mav
    return {"status": "ok", "connection": client.connection_str}


@router.get("/api/snapshot")
async def snapshot(request: Request):
    client = request.app.state.mav
    return client.get_snapshot()


@router.websocket("/ws")
async def telemetry_ws(ws: WebSocket):
    client = ws.app.state.mav
    hub = ws.app.state.hub
    await ws.accept()
    hub.add(ws)
    try:
        await ws.send_json(client.get_snapshot())
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        hub.remove(ws)
