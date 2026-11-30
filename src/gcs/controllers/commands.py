"""Flight command execution controller."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from gcs.models.requests import CommandRequest
from gcs.services.mavlink_client import CommandOutcome, MavlinkClient

router = APIRouter(prefix="/api")


@router.post("/command")
async def send_command(req: CommandRequest, request: Request):
    client: MavlinkClient = request.app.state.mav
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
