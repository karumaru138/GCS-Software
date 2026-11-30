"""API and WebSocket tests for the FastAPI GCS server."""

from __future__ import annotations

from fastapi.testclient import TestClient

from gcs.server import create_app
from gcs.services.mavlink_client import CommandOutcome, MavlinkClient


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


def test_ports_and_live_reconnect() -> None:
    stub = StubMavlinkClient()
    app = create_app(mav_client=stub)
    with TestClient(app) as client:
        r_ports = client.get("/api/ports")
        assert r_ports.status_code == 200
        body = r_ports.json()
        assert "presets" in body
        assert "serial_ports" in body

        r_conn = client.post(
            "/api/connect",
            json={"connection": "COM7", "baud": 115200},
        )
        assert r_conn.status_code == 200
        assert r_conn.json()["connection"] == "COM7"
        assert stub.connection_str == "COM7"
        assert stub.baud == 115200


def test_static_mvc_assets_served() -> None:
    app = create_app(mav_client=StubMavlinkClient())
    with TestClient(app) as client:
        assert client.get("/").status_code == 200
        assert client.get("/static/css/main.css").status_code == 200
        assert client.get("/static/js/main.js").status_code == 200
        assert client.get("/static/js/models/store.js").status_code == 200
        assert client.get("/static/js/views/flightView.js").status_code == 200
        assert client.get("/static/js/controllers/flightController.js").status_code == 200
