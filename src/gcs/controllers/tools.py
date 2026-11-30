"""Field calibration and bench motor-test controller."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from gcs.models.requests import CalibrateRequest, MotorTestRequest
from gcs.services.mavlink_client import CommandOutcome, MavlinkClient

router = APIRouter(prefix="/api/tools")


@router.post("/calibrate")
async def run_calibration(req: CalibrateRequest, request: Request):
    client: MavlinkClient = request.app.state.mav
    outcome: CommandOutcome

    if req.action == "level_horizon":
        outcome = await client.calibrate_level_horizon(req.sysid)
    elif req.action == "gyro_baro":
        outcome = await client.calibrate_gyro_baro(req.sysid)
    elif req.action == "reboot_fc":
        outcome = await client.reboot_fc(req.sysid)
    else:
        raise HTTPException(status_code=400, detail=f"Unknown calibration action: {req.action}")

    return {
        "ok": outcome.ok,
        "command": outcome.command,
        "result_code": outcome.result_code,
        "result_name": outcome.result_name,
        "message": outcome.message,
    }


@router.post("/motor-test")
async def run_motor_test(req: MotorTestRequest, request: Request):
    client: MavlinkClient = request.app.state.mav
    outcome = await client.motor_test(
        req.sysid,
        req.motor_instance,
        req.throttle_pct,
        req.duration_s,
    )
    return {
        "ok": outcome.ok,
        "command": outcome.command,
        "result_code": outcome.result_code,
        "result_name": outcome.result_name,
        "message": outcome.message,
    }
