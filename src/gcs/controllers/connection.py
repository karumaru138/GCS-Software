"""Hardware port discovery and live MAVLink reconnection controller."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException, Request

from gcs.models.requests import ConnectRequest
from gcs.services.mavlink_client import MavlinkClient, list_serial_ports

router = APIRouter(prefix="/api")

NETWORK_PRESETS = [
    {"value": "udpin:0.0.0.0:14550", "label": "UDP :14550 (SITL / Router Primary)"},
    {"value": "udpin:0.0.0.0:14551", "label": "UDP :14551 (Router Secondary)"},
    {"value": "tcp:127.0.0.1:5760", "label": "TCP 127.0.0.1:5760 (Direct SITL)"},
]


@router.get("/ports")
async def get_ports(request: Request):
    client: MavlinkClient = request.app.state.mav
    ports = await asyncio.to_thread(list_serial_ports)
    return {
        "current": {"connection": client.connection_str, "baud": client.baud},
        "presets": NETWORK_PRESETS,
        "serial_ports": ports,
    }


@router.post("/connect")
async def connect_link(req: ConnectRequest, request: Request):
    client: MavlinkClient = request.app.state.mav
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
