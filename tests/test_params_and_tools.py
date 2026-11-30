"""Unit and API tests for MAVLink Parameter Tuning and Bench Calibration tools."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace

from fastapi.testclient import TestClient
from pymavlink import mavutil

from gcs.server import create_app
from gcs.services.mavlink_client import CommandOutcome, MavlinkClient


def _fake_param_msg(
    name: str,
    value: float,
    index: int = 0,
    count: int = 2,
    sysid: int = 1,
    compid: int = 1,
    seq: int = 0,
):
    ns = SimpleNamespace(
        param_id=name,
        param_value=value,
        param_type=mavutil.mavlink.MAV_PARAM_TYPE_REAL32,
        param_index=index,
        param_count=count,
    )
    ns.get_type = lambda: "PARAM_VALUE"
    ns.get_srcSystem = lambda: sysid
    ns.get_srcComponent = lambda: compid
    ns.get_seq = lambda: seq
    return ns


class StubToolsClient(MavlinkClient):
    def start(self) -> None:
        pass

    def stop(self) -> None:
        pass

    async def calibrate_level_horizon(self, sysid: int) -> CommandOutcome:
        return CommandOutcome(True, 241, 0, "MAV_RESULT_ACCEPTED", "Level calibrated")

    async def motor_test(
        self, sysid: int, motor_instance: int, throttle_pct: float, duration_s: float
    ) -> CommandOutcome:
        return CommandOutcome(
            True,
            209,
            0,
            "MAV_RESULT_ACCEPTED",
            f"Motor {motor_instance} spun at {throttle_pct}%",
        )


def test_param_caching_and_export_file() -> None:
    stub = StubToolsClient()
    stub._handle_message(_fake_param_msg("ATC_RAT_RLL_P", 0.135, index=0, count=2, seq=0))
    stub._handle_message(_fake_param_msg("INS_HNTCH_ENABLE", 1.0, index=1, count=2, seq=1))

    app = create_app(mav_client=stub)
    with TestClient(app) as client:
        r = client.get("/api/params?sysid=1")
        assert r.status_code == 200
        body = r.json()
        assert body["downloaded"] == 2
        assert body["total"] == 2
        assert body["params"]["ATC_RAT_RLL_P"] == 0.135

        r_exp = client.get("/api/params/export?sysid=1")
        assert r_exp.status_code == 200
        assert "ATC_RAT_RLL_P,0.135" in r_exp.text
        assert "INS_HNTCH_ENABLE,1" in r_exp.text


async def test_param_set_resolves_on_echoed_param_value() -> None:
    client = MavlinkClient()
    loop = asyncio.get_running_loop()
    fut = loop.create_future()
    client._pending_param_sets[(1, "ATC_RAT_RLL_P")] = (loop, fut)

    client._handle_message(_fake_param_msg("ATC_RAT_RLL_P", 0.15, index=0, count=10, seq=1))

    confirmed = await asyncio.wait_for(fut, timeout=1.0)
    assert confirmed.name == "ATC_RAT_RLL_P"
    assert confirmed.value == 0.15


def test_calibration_and_motor_safety_limits() -> None:
    app = create_app(mav_client=StubToolsClient())
    with TestClient(app) as client:
        r_cal = client.post("/api/tools/calibrate", json={"sysid": 1, "action": "level_horizon"})
        assert r_cal.status_code == 200
        assert r_cal.json()["ok"] is True

        r_mot = client.post(
            "/api/tools/motor-test",
            json={"sysid": 1, "motor_instance": 1, "throttle_pct": 10.0, "duration_s": 2.0},
        )
        assert r_mot.status_code == 200
        assert r_mot.json()["ok"] is True

        # Unsafe motor throttle (> 25%) must be rejected by Pydantic validation
        r_unsafe = client.post(
            "/api/tools/motor-test",
            json={"sysid": 1, "motor_instance": 1, "throttle_pct": 80.0, "duration_s": 2.0},
        )
        assert r_unsafe.status_code == 422
