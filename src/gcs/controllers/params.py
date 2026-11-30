"""MAVLink Parameter & PID Tuning controller."""

from __future__ import annotations

import asyncio
from datetime import datetime

from fastapi import APIRouter, Query, Request
from fastapi.responses import PlainTextResponse

from gcs.models.requests import ParamSetRequest
from gcs.services.mavlink_client import MavlinkClient

router = APIRouter(prefix="/api/params")


@router.get("")
async def list_params(request: Request, sysid: int = Query(default=1, ge=1, le=254)):
    client: MavlinkClient = request.app.state.mav
    return client.get_params_snapshot(sysid)


@router.post("/refresh")
async def refresh_params(request: Request, sysid: int = Query(default=1, ge=1, le=254)):
    client: MavlinkClient = request.app.state.mav
    sent = await asyncio.to_thread(client.request_param_list, sysid)
    return {"ok": sent, "sysid": sysid}


@router.post("/set")
async def update_param(req: ParamSetRequest, request: Request):
    client: MavlinkClient = request.app.state.mav
    return await client.set_param(req.sysid, req.name, req.value)


@router.get("/export")
async def export_param_file(request: Request, sysid: int = Query(default=1, ge=1, le=254)):
    """Download a Mission Planner / ArduPilot compatible `.param` snapshot."""
    client: MavlinkClient = request.app.state.mav
    snap = client.get_params_snapshot(sysid)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    lines = [f"# ATLAS GCS Parameter Export — SYSID {sysid} — {stamp}"]
    for name, value in snap["params"].items():
        # Format integers cleanly without trailing .0 when exact integer
        val_str = str(int(value)) if float(value).is_integer() else f"{value:g}"
        lines.append(f"{name},{val_str}")
    content = "\n".join(lines) + "\n"
    filename = f"ATLAS-S{sysid}-{stamp}.param"
    return PlainTextResponse(
        content=content,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
