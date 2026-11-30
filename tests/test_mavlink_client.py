"""Unit tests for VehicleState decoding and packet-loss tracking."""

from __future__ import annotations

import asyncio
import math
from pathlib import Path
from types import SimpleNamespace

from pymavlink import mavutil

from gcs.services.mavlink_client import MavlinkClient


def _fake_msg(msg_type: str, sysid: int = 1, compid: int = 1, seq: int = 0, **fields):
    ns = SimpleNamespace(**fields)
    ns.get_type = lambda: msg_type
    ns.get_srcSystem = lambda: sysid
    ns.get_srcComponent = lambda: compid
    ns.get_seq = lambda: seq
    return ns


def test_attitude_and_position_decoding() -> None:
    client = MavlinkClient()

    client._handle_message(
        _fake_msg(
            "ATTITUDE",
            seq=0,
            roll=math.radians(15.0),
            pitch=math.radians(-5.0),
            yaw=math.radians(90.0),
            rollspeed=0.0,
            pitchspeed=0.0,
            yawspeed=0.0,
        )
    )
    client._handle_message(
        _fake_msg(
            "GLOBAL_POSITION_INT",
            seq=1,
            lat=413874000,
            lon=21686000,
            alt=50000,
            relative_alt=12500,
            vx=150,
            vy=-50,
            vz=0,
            hdg=18000,
        )
    )

    snap = client.get_snapshot()
    v = snap["vehicles"]["1"]
    assert v["attitude"]["roll_deg"] == 15.0
    assert v["attitude"]["pitch_deg"] == -5.0
    assert v["position"]["lat"] == 41.3874
    assert v["position"]["lon"] == 2.1686
    assert v["position"]["rel_alt_m"] == 12.5
    assert v["position"]["heading_deg"] == 180.0
    assert len(v["trail"]) == 1


def test_sequence_gap_counts_packet_loss() -> None:
    client = MavlinkClient()

    client._handle_message(_fake_msg("ATTITUDE", seq=10, roll=0, pitch=0, yaw=0, rollspeed=0, pitchspeed=0, yawspeed=0))
    client._handle_message(_fake_msg("ATTITUDE", seq=13, roll=0, pitch=0, yaw=0, rollspeed=0, pitchspeed=0, yawspeed=0))

    link = client.get_snapshot()["vehicles"]["1"]["link"]
    assert link["packets_rx"] == 2
    assert link["packets_lost"] == 2  # missed seq 11 and 12


async def test_command_ack_resolves_future() -> None:
    client = MavlinkClient()
    loop = asyncio.get_running_loop()
    fut = loop.create_future()
    client._pending_acks[(1, 400)] = (loop, fut)

    client._handle_message(
        _fake_msg(
            "COMMAND_ACK",
            seq=5,
            command=400,
            result=mavutil.mavlink.MAV_RESULT_ACCEPTED,
        )
    )
    outcome = await asyncio.wait_for(fut, timeout=1.0)
    assert outcome.ok is True
    assert outcome.result_name == "MAV_RESULT_ACCEPTED"


def test_flight_timer_and_log_id_on_arm_disarm(tmp_path: Path) -> None:
    client = MavlinkClient(logs_dir=tmp_path)

    # Disarmed initially -> no log_id yet
    client._handle_message(
        _fake_msg(
            "HEARTBEAT",
            seq=0,
            type=mavutil.mavlink.MAV_TYPE_QUADROTOR,
            autopilot=mavutil.mavlink.MAV_AUTOPILOT_ARDUPILOTMEGA,
            base_mode=0,
            custom_mode=4,
            system_status=3,
        )
    )
    v0 = client.get_snapshot()["vehicles"]["1"]
    assert v0["log_id"] is None
    assert v0["flight_time_s"] == 0.0

    # Arm -> assigns log_id and starts flight timer
    client._handle_message(
        _fake_msg(
            "HEARTBEAT",
            seq=1,
            type=mavutil.mavlink.MAV_TYPE_QUADROTOR,
            autopilot=mavutil.mavlink.MAV_AUTOPILOT_ARDUPILOTMEGA,
            base_mode=mavutil.mavlink.MAV_MODE_FLAG_SAFETY_ARMED,
            custom_mode=4,
            system_status=4,
        )
    )
    v1 = client.get_snapshot()["vehicles"]["1"]
    assert v1["armed"] is True
    assert v1["log_id"].startswith("FLT-")
    assert v1["log_id"].endswith("-S1")

    # Disarm -> keeps log_id and freezes duration
    client._handle_message(
        _fake_msg(
            "HEARTBEAT",
            seq=2,
            type=mavutil.mavlink.MAV_TYPE_QUADROTOR,
            autopilot=mavutil.mavlink.MAV_AUTOPILOT_ARDUPILOTMEGA,
            base_mode=0,
            custom_mode=4,
            system_status=3,
        )
    )
    v2 = client.get_snapshot()["vehicles"]["1"]
    assert v2["armed"] is False
    assert v2["log_id"] == v1["log_id"]
    assert v2["flight_time_s"] >= 0.0


def test_home_distance_and_throttle() -> None:
    client = MavlinkClient()

    client._handle_message(
        _fake_msg("HOME_POSITION", seq=0, latitude=413874000, longitude=21686000)
    )
    # ~111.2m north (0.001 deg latitude)
    client._handle_message(
        _fake_msg(
            "GLOBAL_POSITION_INT",
            seq=1,
            lat=413884000,
            lon=21686000,
            alt=50000,
            relative_alt=10000,
            vx=0,
            vy=0,
            vz=0,
            hdg=9000,
        )
    )
    client._handle_message(
        _fake_msg("VFR_HUD", seq=2, groundspeed=4.2, climb=0.5, throttle=53)
    )

    v = client.get_snapshot()["vehicles"]["1"]
    assert 110.0 <= v["home_distance_m"] <= 113.0
    assert v["position"]["throttle_pct"] == 53


def test_sik_radio_status_and_vibration() -> None:
    client = MavlinkClient()

    # SiK radio sends RADIO_STATUS from SYSID=51, COMPID=68 -> must NOT spawn vehicle "51"
    client._handle_message(
        _fake_msg(
            "RADIO_STATUS",
            sysid=51,
            compid=68,
            seq=0,
            rssi=190,
            remrssi=180,
            noise=60,
            remnoise=62,
            txbuf=95,
            rxerrors=0,
            fixed=1,
        )
    )
    snap = client.get_snapshot()
    assert "51" not in snap["vehicles"]
    assert snap["radio"]["present"] is True
    assert snap["radio"]["rssi_dbm"] == -27.0  # (190 / 1.9) - 127
    assert snap["radio"]["txbuf_pct"] == 95

    # Dangerous vibration (> 30 m/s^2) trips vibe level and preflight check
    client._handle_message(
        _fake_msg(
            "VIBRATION",
            sysid=1,
            compid=1,
            seq=1,
            vibration_x=12.4,
            vibration_y=34.8,
            vibration_z=18.1,
            clipping_0=0,
            clipping_1=2,
            clipping_2=0,
        )
    )
    v = client.get_snapshot()["vehicles"]["1"]
    assert v["vibration"]["max_vibe"] == 34.8
    assert v["vibration"]["clipping_total"] == 2
    assert v["vibration"]["level"] == "danger"
    assert v["preflight"]["vibe_ok"] is False


def test_tlog_recording_roundtrip_pymavlink(tmp_path: Path) -> None:
    """Verify recorded .tlog opens natively in pymavlink (same format as Mission Planner)."""
    client = MavlinkClient(logs_dir=tmp_path)
    mav = mavutil.mavlink.MAVLink(None, srcSystem=1, srcComponent=1)

    def pack_real(msg):
        msg.pack(mav)
        # Re-parse through a fresh decoder so get_msgbuf() and get_srcSystem() work identically to wire RX
        decoder = mavutil.mavlink.MAVLink(None)
        return decoder.parse_char(msg.get_msgbuf())

    hb_armed = pack_real(
        mavutil.mavlink.MAVLink_heartbeat_message(
            mavutil.mavlink.MAV_TYPE_QUADROTOR,
            mavutil.mavlink.MAV_AUTOPILOT_ARDUPILOTMEGA,
            mavutil.mavlink.MAV_MODE_FLAG_SAFETY_ARMED,
            4,
            mavutil.mavlink.MAV_STATE_ACTIVE,
            3,
        )
    )
    att = pack_real(
        mavutil.mavlink.MAVLink_attitude_message(1000, 0.1, -0.05, 1.5, 0.0, 0.0, 0.0)
    )
    hb_disarmed = pack_real(
        mavutil.mavlink.MAVLink_heartbeat_message(
            mavutil.mavlink.MAV_TYPE_QUADROTOR,
            mavutil.mavlink.MAV_AUTOPILOT_ARDUPILOTMEGA,
            0,
            4,
            mavutil.mavlink.MAV_STATE_STANDBY,
            3,
        )
    )

    client._handle_message(hb_armed)
    assert client.get_snapshot()["recorder"]["recording"] is True

    client._handle_message(att)
    client._handle_message(hb_disarmed)

    rec = client.get_snapshot()["recorder"]
    assert rec["recording"] is False
    assert rec["last_saved_file"].endswith(".tlog")

    tlog_path = tmp_path / rec["last_saved_file"]
    assert tlog_path.is_file()

    # Read back with pymavlink's native .tlog reader!
    reader = mavutil.mavlink_connection(str(tlog_path))
    seen_types: list[str] = []
    while True:
        m = reader.recv_match(blocking=False)
        if m is None:
            break
        seen_types.append(m.get_type())
    reader.close()

    assert "HEARTBEAT" in seen_types
    assert "ATTITUDE" in seen_types


def test_motor_outputs_and_esc_telemetry_decoding() -> None:
    client = MavlinkClient()

    client._handle_message(
        _fake_msg(
            "SERVO_OUTPUT_RAW",
            seq=0,
            servo1_raw=1500,
            servo2_raw=1620,
            servo3_raw=1480,
            servo4_raw=1550,
            servo5_raw=0,
            servo6_raw=0,
            servo7_raw=0,
            servo8_raw=0,
        )
    )
    client._handle_message(
        _fake_msg(
            "ESC_TELEMETRY_1_TO_4",
            seq=1,
            temperature=[42, 64, 48, 82],
            voltage=[1620, 1615, 1618, 1610],
            current=[650, 720, 610, 890],
            rpm=[5400, 5800, 5300, 6100],
        )
    )

    motors = client.get_snapshot()["vehicles"]["1"]["motors"]
    assert len(motors) == 4
    assert motors[0]["pwm_us"] == 1500
    assert motors[0]["throttle_pct"] == 50.0
    assert motors[0]["temp_c"] == 42
    assert motors[0]["rpm"] == 5400
    assert motors[0]["current_a"] == 6.5
    assert motors[3]["temp_c"] == 82
