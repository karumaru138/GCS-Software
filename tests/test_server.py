"""API and WebSocket tests for the FastAPI GCS server."""

from __future__ import annotations

from fastapi.testclient import TestClient

from gcs.mavlink_client import CommandOutcome, MavlinkClient
from gcs.server import create_app


class StubMavlinkClient(MavlinkClient):
    """In-memory stub that avoids opening real UDP/serial sockets during tests."""

    def start(self) -> None:
        pass

    def stop(self) -> None:
        pass

    async def arm(self, sysid: int, arm: bool = True, force: bool = False) -> CommandOutcome:
        return CommandOutcome(True, 400, 0, "MAV_RESULT_ACCEPTED", "Stub armed")


def test_health_and_command_validation() -> None:
    app = create_app(mav_client=StubMavlinkClient())
    with TestClient(app) as client:
        r = client.get("/api/health")
        assert r.status_code == 200
        assert r.json()["status"] == "ok"

        r_arm = client.post("/api/command", json={"sysid": 1, "action": "arm"})
        assert r_arm.status_code == 200
        assert r_arm.json()["ok"] is True

        # set_mode without mode must fail validation
        r_bad = client.post("/api/command", json={"sysid": 1, "action": "set_mode"})
        assert r_bad.status_code == 422


def test_websocket_initial_snapshot() -> None:
    app = create_app(mav_client=StubMavlinkClient())
    with TestClient(app) as client:
        with client.websocket_connect("/ws") as ws:
            data = ws.receive_json()
            assert "vehicles" in data
            assert "connection" in data
