"""Session 1 diagnostic tool: raw MAVLink 2 link bring-up and telemetry decoder.

Works identically with:
  - WSL2 SITL over UDP:   python scripts/hello_mavlink.py --connect udpin:0.0.0.0:14550
  - SiK Radio over USB:   python scripts/hello_mavlink.py --connect COM5 --baud 57600
"""

from __future__ import annotations

import argparse
import math
import time
from pymavlink import mavutil


GCS_SYSID = 255
GCS_COMPID = mavutil.mavlink.MAV_COMP_ID_MISSIONPLANNER  # 190


def send_gcs_heartbeat(conn: mavutil.mavfile) -> None:
    """Announce ourselves as an active Ground Control Station (1 Hz)."""
    conn.mav.heartbeat_send(
        mavutil.mavlink.MAV_TYPE_GCS,
        mavutil.mavlink.MAV_AUTOPILOT_INVALID,
        0,  # base_mode (unused by GCS)
        0,  # custom_mode (unused by GCS)
        mavutil.mavlink.MAV_STATE_ACTIVE,
    )


def wait_for_vehicle(conn: mavutil.mavfile) -> tuple[int, int]:
    """Wait for a real vehicle/autopilot HEARTBEAT, ignoring other GCS nodes."""
    print("Waiting for vehicle HEARTBEAT...")
    last_gcs_hb = 0.0

    while True:
        now = time.monotonic()
        if now - last_gcs_hb >= 1.0:
            send_gcs_heartbeat(conn)
            last_gcs_hb = now

        msg = conn.recv_match(type="HEARTBEAT", blocking=True, timeout=0.5)
        if msg is None:
            continue

        # Ignore heartbeats coming from another GCS or MAVLink router
        if msg.type == mavutil.mavlink.MAV_TYPE_GCS:
            continue

        sysid = msg.get_srcSystem()
        compid = msg.get_srcComponent()
        conn.target_system = sysid
        conn.target_component = compid
        mode = mavutil.mode_string_v10(msg)
        print(f"Connected -> Vehicle SYSID={sysid}, COMPID={compid}, Mode={mode}")
        return sysid, compid


def request_message_interval(conn: mavutil.mavfile, msg_id: int, rate_hz: float) -> None:
    """Ask ArduPilot for a specific message at `rate_hz` using COMMAND_LONG (511)."""
    interval_us = int(1_000_000 / rate_hz) if rate_hz > 0 else -1
    conn.mav.command_long_send(
        conn.target_system,
        conn.target_component,
        mavutil.mavlink.MAV_CMD_SET_MESSAGE_INTERVAL,
        0,            # confirmation (0 = first attempt)
        msg_id,       # param1: MAVLink message ID
        interval_us,  # param2: interval in microseconds
        0, 0, 0, 0,   # param3..6: unused
        0,            # param7: 0 = default response target (requester)
    )


def configure_streams(conn: mavutil.mavfile) -> None:
    """Request SiK-friendly telemetry rates (safe even on 57600 baud links)."""
    streams = {
        mavutil.mavlink.MAVLINK_MSG_ID_SYS_STATUS: 2.0,
        mavutil.mavlink.MAVLINK_MSG_ID_GPS_RAW_INT: 2.0,
        mavutil.mavlink.MAVLINK_MSG_ID_ATTITUDE: 10.0,
        mavutil.mavlink.MAVLINK_MSG_ID_GLOBAL_POSITION_INT: 5.0,
    }
    for msg_id, hz in streams.items():
        request_message_interval(conn, msg_id, hz)


def main() -> None:
    parser = argparse.ArgumentParser(description="MAVLink 2 bring-up & unit decoder")
    parser.add_argument(
        "--connect",
        default="udpin:0.0.0.0:14550",
        help="pymavlink connection string (e.g. udpin:0.0.0.0:14550 or COM5)",
    )
    parser.add_argument("--baud", type=int, default=57600, help="Serial baud rate for SiK radio")
    args = parser.parse_args()

    print(f"Opening MAVLink link on {args.connect} (baud={args.baud})...")
    conn = mavutil.mavlink_connection(
        args.connect,
        baud=args.baud,
        source_system=GCS_SYSID,
        source_component=GCS_COMPID,
        autoreconnect=True,
    )

    wait_for_vehicle(conn)
    configure_streams(conn)

    last_gcs_hb = time.monotonic()
    last_print = 0.0
    last_seq: dict[tuple[int, int], int] = {}
    packets_rx = 0
    packets_lost = 0

    # Latest decoded snapshot for clean 2 Hz terminal display
    snapshot: dict[str, str] = {}

    try:
        while True:
            now = time.monotonic()
            if now - last_gcs_hb >= 1.0:
                send_gcs_heartbeat(conn)
                last_gcs_hb = now

            msg = conn.recv_match(blocking=True, timeout=0.2)
            if msg is None:
                continue

            msg_type = msg.get_type()
            if msg_type == "BAD_DATA":
                continue

            # --- 1. Sequence-gap packet loss tracking (per sender) ---
            sender = (msg.get_srcSystem(), msg.get_srcComponent())
            seq = msg.get_seq()
            if sender in last_seq:
                expected = (last_seq[sender] + 1) & 0xFF
                if seq != expected:
                    packets_lost += (seq - expected) & 0xFF
            last_seq[sender] = seq
            packets_rx += 1

            # --- 2. Decode key MAVLink messages & convert raw integer units ---
            if msg_type == "HEARTBEAT" and msg.type != mavutil.mavlink.MAV_TYPE_GCS:
                armed = bool(msg.base_mode & mavutil.mavlink.MAV_MODE_FLAG_SAFETY_ARMED)
                mode = mavutil.mode_string_v10(msg)
                snapshot["state"] = f"[{'ARMED' if armed else 'DISARMED'}] Mode={mode:<9}"

            elif msg_type == "ATTITUDE":
                # Radians -> Degrees
                r = math.degrees(msg.roll)
                p = math.degrees(msg.pitch)
                y = math.degrees(msg.yaw)
                snapshot["att"] = f"R={r:+5.1f}° P={p:+5.1f}° Y={y:+6.1f}°"

            elif msg_type == "GLOBAL_POSITION_INT":
                # degE7 -> deg, mm -> m, cdeg -> deg
                lat = msg.lat / 1e7
                lon = msg.lon / 1e7
                rel_alt = msg.relative_alt / 1000.0
                hdg = msg.hdg / 100.0 if msg.hdg != 65535 else 0.0
                snapshot["pos"] = f"Lat={lat:.6f} Lon={lon:.6f} Alt={rel_alt:5.1f}m Hdg={hdg:5.1f}°"

            elif msg_type == "SYS_STATUS":
                # mV -> V, cA -> A (-1 means current sensor not present)
                volt = msg.voltage_battery / 1000.0
                curr = msg.current_battery / 100.0 if msg.current_battery != -1 else 0.0
                rem = msg.battery_remaining
                snapshot["bat"] = f"Bat={volt:5.2f}V {curr:5.1f}A ({rem}%)"

            elif msg_type == "GPS_RAW_INT":
                snapshot["gps"] = f"GPS=Fix({msg.fix_type}) Sats={msg.satellites_visible}"

            elif msg_type == "STATUSTEXT":
                print(f"\n  [STATUSTEXT sev={msg.severity}] {msg.text}")

            elif msg_type == "COMMAND_ACK":
                res_enum = mavutil.mavlink.enums["MAV_RESULT"].get(msg.result)
                res_name = res_enum.name if res_enum else str(msg.result)
                print(f"\n  [COMMAND_ACK] cmd={msg.command} -> {res_name}")

            # --- 3. Print single-line live summary at 2 Hz ---
            if now - last_print >= 0.5 and snapshot:
                loss_pct = (100.0 * packets_lost / (packets_rx + packets_lost)) if packets_rx else 0.0
                line = " | ".join(
                    snapshot[k] for k in ("state", "att", "pos", "bat", "gps") if k in snapshot
                )
                print(f"\rRX={packets_rx} Loss={loss_pct:.1f}% | {line}   ", end="", flush=True)
                last_print = now

    except KeyboardInterrupt:
        print("\nStopped cleanly.")


if __name__ == "__main__":
    main()
