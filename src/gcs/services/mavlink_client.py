"""Threaded MAVLink 2 client with async COMMAND_ACK transaction support.

Bridges synchronous pymavlink I/O (in a dedicated daemon thread) with FastAPI's
asyncio event loop using thread-safe state snapshots and Futures for ACKs.
"""

from __future__ import annotations

import asyncio
from dataclasses import asdict, dataclass
from datetime import datetime
import logging
import math
import os
from pathlib import Path
import threading
import time
from typing import Any

os.environ.setdefault("MAVLINK20", "1")
from pymavlink import mavutil
from serial.tools import list_ports

mavutil.set_dialect("ardupilotmega")

from gcs.models.vehicle import MotorEscState, ParamEntry, RadioState, StatusMessage, VehicleState
from gcs.services.recorder import TlogRecorder

logger = logging.getLogger(__name__)

GCS_SYSID = 255
GCS_COMPID = mavutil.mavlink.MAV_COMP_ID_MISSIONPLANNER  # 190
FORCE_ARM_MAGIC = 21196.0


@dataclass(slots=True)
class CommandOutcome:
    ok: bool
    command: int
    result_code: int
    result_name: str
    message: str


def _sik_to_dbm(raw_val: int) -> float | None:
    """Convert SiK radio raw uint8 RSSI/noise (0..254) to approximate dBm."""
    if raw_val <= 0 or raw_val >= 254:
        return None
    return round((raw_val / 1.9) - 127.0, 1)


def list_serial_ports() -> list[dict[str, str]]:
    """Return available hardware COM / ttyUSB ports on this machine."""
    ports: list[dict[str, str]] = []
    for p in list_ports.comports():
        ports.append(
            {
                "device": p.device,
                "description": p.description or p.device,
            }
        )
    return ports


class MavlinkClient:
    """Single owner of the MAVLink serial/UDP link."""

    def __init__(
        self,
        connection_str: str = "udpin:0.0.0.0:14550",
        baud: int = 57600,
        logs_dir: Path | None = None,
    ) -> None:
        self.connection_str = connection_str
        self.baud = baud

        self._conn: mavutil.mavfile | None = None
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()

        self._vehicles: dict[int, VehicleState] = {}
        self._params: dict[int, dict[str, ParamEntry]] = {}
        self._param_totals: dict[int, int] = {}
        self._radio = RadioState()
        self._recorder = TlogRecorder(logs_dir=logs_dir)
        self._last_seq: dict[tuple[int, int], int] = {}
        self._configured_sysids: set[int] = set()

        # Pending COMMAND_ACK futures keyed by (sysid, command_id)
        self._pending_acks: dict[
            tuple[int, int], tuple[asyncio.AbstractEventLoop, asyncio.Future[CommandOutcome]]
        ] = {}
        # Pending PARAM_SET echo futures keyed by (sysid, param_name)
        self._pending_param_sets: dict[
            tuple[int, str], tuple[asyncio.AbstractEventLoop, asyncio.Future[ParamEntry]]
        ] = {}
        self._ack_lock = threading.Lock()
        self._tx_lock = threading.Lock()

    def start(self) -> None:
        """Open the MAVLink link and start the background I/O thread."""
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop_event.clear()
        logger.info("Opening MAVLink connection: %s (baud=%s)", self.connection_str, self.baud)
        self._conn = mavutil.mavlink_connection(
            self.connection_str,
            baud=self.baud,
            source_system=GCS_SYSID,
            source_component=GCS_COMPID,
            autoreconnect=True,
        )
        self._thread = threading.Thread(target=self._io_loop, name="mavlink-io", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        """Stop the background I/O thread, close any open .tlog, and close the link."""
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None
        self._recorder.stop_session()
        if self._conn is not None:
            try:
                self._conn.close()
            except Exception:
                pass
            self._conn = None

    def reconnect(self, connection_str: str, baud: int = 57600) -> None:
        """Close the current link, clear stale vehicle state, and open a new target."""
        self.stop()
        with self._lock:
            self._vehicles.clear()
            self._params.clear()
            self._param_totals.clear()
            self._radio = RadioState()
            self._last_seq.clear()
            self._configured_sysids.clear()
        self.connection_str = connection_str
        self.baud = baud
        self.start()

    def get_snapshot(self) -> dict[str, Any]:
        """Return a thread-safe JSON-serializable snapshot of all vehicles and radio/recorder."""
        with self._lock:
            vehicles_dict = {
                str(sysid): state.to_dict() for sysid, state in self._vehicles.items()
            }
            radio_dict = asdict(self._radio)
        return {
            "connection": self.connection_str,
            "baud": self.baud,
            "radio": radio_dict,
            "recorder": {
                "recording": self._recorder.is_recording,
                "bytes_written": self._recorder.bytes_written,
                "last_saved_file": self._recorder.last_saved_file,
            },
            "vehicles": vehicles_dict,
        }

    def _send_gcs_heartbeat(self) -> None:
        if self._conn is None:
            return
        with self._tx_lock:
            self._conn.mav.heartbeat_send(
                mavutil.mavlink.MAV_TYPE_GCS,
                mavutil.mavlink.MAV_AUTOPILOT_INVALID,
                0,
                0,
                mavutil.mavlink.MAV_STATE_ACTIVE,
            )

    def _configure_streams(self, sysid: int, compid: int) -> None:
        """Request SiK-friendly telemetry intervals from a newly discovered vehicle."""
        if self._conn is None:
            return
        streams = {
            mavutil.mavlink.MAVLINK_MSG_ID_SYS_STATUS: 2.0,
            mavutil.mavlink.MAVLINK_MSG_ID_GPS_RAW_INT: 2.0,
            mavutil.mavlink.MAVLINK_MSG_ID_ATTITUDE: 10.0,
            mavutil.mavlink.MAVLINK_MSG_ID_GLOBAL_POSITION_INT: 5.0,
            mavutil.mavlink.MAVLINK_MSG_ID_VFR_HUD: 5.0,
            mavutil.mavlink.MAVLINK_MSG_ID_SERVO_OUTPUT_RAW: 5.0,
            mavutil.mavlink.MAVLINK_MSG_ID_VIBRATION: 2.0,
            mavutil.mavlink.MAVLINK_MSG_ID_ESC_TELEMETRY_1_TO_4: 2.0,
            mavutil.mavlink.MAVLINK_MSG_ID_EKF_STATUS_REPORT: 1.0,
            mavutil.mavlink.MAVLINK_MSG_ID_HOME_POSITION: 0.5,
        }
        with self._tx_lock:
            for msg_id, hz in streams.items():
                interval_us = int(1_000_000 / hz)
                self._conn.mav.command_long_send(
                    sysid,
                    compid,
                    mavutil.mavlink.MAV_CMD_SET_MESSAGE_INTERVAL,
                    0,
                    msg_id,
                    interval_us,
                    0,
                    0,
                    0,
                    0,
                    0,
                )
        logger.info("Configured telemetry streams for SYSID=%d COMPID=%d", sysid, compid)

    def _io_loop(self) -> None:
        last_hb = 0.0
        while not self._stop_event.is_set():
            now = time.monotonic()
            if now - last_hb >= 1.0:
                try:
                    self._send_gcs_heartbeat()
                except Exception as exc:
                    logger.warning("Failed sending GCS heartbeat: %s", exc)
                last_hb = now

            if self._conn is None:
                time.sleep(0.1)
                continue

            try:
                msg = self._conn.recv_match(blocking=True, timeout=0.2)
            except Exception as exc:
                logger.warning("MAVLink recv error: %s", exc)
                time.sleep(0.2)
                continue

            if msg is None:
                continue
            if msg.get_type() == "BAD_DATA":
                continue

            self._handle_message(msg)

    def _handle_message(self, msg: Any) -> None:
        """Decode one MAVLink message and update VehicleState or resolve pending ACKs."""
        msg_type = msg.get_type()
        sysid = msg.get_srcSystem()
        compid = msg.get_srcComponent()

        if msg_type == "HEARTBEAT" and msg.type == mavutil.mavlink.MAV_TYPE_GCS:
            return
        if sysid == GCS_SYSID:
            return

        self._recorder.write_message(msg)

        if msg_type == "RADIO_STATUS":
            with self._lock:
                self._radio.present = True
                self._radio.rssi_dbm = _sik_to_dbm(msg.rssi)
                self._radio.remrssi_dbm = _sik_to_dbm(msg.remrssi)
                self._radio.noise_dbm = _sik_to_dbm(msg.noise)
                if 0 < msg.rssi < 254 and 0 < msg.noise < 254:
                    self._radio.snr_db = round((msg.rssi - msg.noise) / 1.9, 1)
                else:
                    self._radio.snr_db = None
                self._radio.txbuf_pct = int(msg.txbuf)
                self._radio.rxerrors = int(msg.rxerrors)
                self._radio.fixed = int(msg.fixed)
            return

        if msg_type == "COMMAND_ACK":
            self._resolve_ack(sysid, msg.command, msg.result)
            return

        new_vehicle_compid: int | None = None
        start_log_id: str | None = None
        stop_log: bool = False
        with self._lock:
            state = self._vehicles.get(sysid)
            if state is None:
                state = VehicleState(sysid=sysid, compid=compid)
                self._vehicles[sysid] = state

            sender = (sysid, compid)
            seq = msg.get_seq()
            if sender in self._last_seq:
                expected = (self._last_seq[sender] + 1) & 0xFF
                if seq != expected:
                    state.link.packets_lost += (seq - expected) & 0xFF
            self._last_seq[sender] = seq
            state.link.packets_rx += 1
            total = state.link.packets_rx + state.link.packets_lost
            state.link.loss_pct = round(100.0 * state.link.packets_lost / total, 2) if total else 0.0

            if msg_type == "HEARTBEAT":
                now_mono = time.monotonic()
                new_armed = bool(msg.base_mode & mavutil.mavlink.MAV_MODE_FLAG_SAFETY_ARMED)
                if new_armed and not state.armed:
                    state.flight_start_mono = now_mono
                    state.last_flight_duration_s = 0.0
                    state.log_id = datetime.now().strftime(f"FLT-%Y%m%d-%H%M%S-S{sysid}")
                    start_log_id = state.log_id
                    if state.home_lat is None and (
                        abs(state.position.lat) > 0.001 or abs(state.position.lon) > 0.001
                    ):
                        state.home_lat = state.position.lat
                        state.home_lon = state.position.lon
                elif not new_armed and state.armed and state.flight_start_mono is not None:
                    state.last_flight_duration_s = now_mono - state.flight_start_mono
                    state.flight_start_mono = None
                    stop_log = True

                state.compid = compid
                state.armed = new_armed
                state.mode = mavutil.mode_string_v10(msg)
                state.system_status = msg.system_status
                state.link.last_heartbeat_mono = now_mono
                if sysid not in self._configured_sysids:
                    self._configured_sysids.add(sysid)
                    new_vehicle_compid = compid

            elif msg_type == "ATTITUDE":
                state.attitude.roll_deg = round(math.degrees(msg.roll), 2)
                state.attitude.pitch_deg = round(math.degrees(msg.pitch), 2)
                state.attitude.yaw_deg = round(math.degrees(msg.yaw), 2)
                state.attitude.rollspeed_deg_s = round(math.degrees(msg.rollspeed), 2)
                state.attitude.pitchspeed_deg_s = round(math.degrees(msg.pitchspeed), 2)
                state.attitude.yawspeed_deg_s = round(math.degrees(msg.yawspeed), 2)

            elif msg_type == "GLOBAL_POSITION_INT":
                lat = msg.lat / 1e7
                lon = msg.lon / 1e7
                state.position.lat = lat
                state.position.lon = lon
                state.position.alt_msl_m = round(msg.alt / 1000.0, 2)
                state.position.rel_alt_m = round(msg.relative_alt / 1000.0, 2)
                state.position.vx_m_s = round(msg.vx / 100.0, 2)
                state.position.vy_m_s = round(msg.vy / 100.0, 2)
                state.position.vz_m_s = round(msg.vz / 100.0, 2)
                if msg.hdg != 65535:
                    state.position.heading_deg = round(msg.hdg / 100.0, 1)
                if abs(lat) > 0.001 or abs(lon) > 0.001:
                    if not state.trail or state.trail[-1] != (lat, lon):
                        state.trail.append((lat, lon))

            elif msg_type == "VFR_HUD":
                state.position.groundspeed_m_s = round(msg.groundspeed, 2)
                state.position.climb_m_s = round(msg.climb, 2)
                state.position.throttle_pct = int(getattr(msg, "throttle", 0))

            elif msg_type == "VIBRATION":
                vx = round(float(msg.vibration_x), 2)
                vy = round(float(msg.vibration_y), 2)
                vz = round(float(msg.vibration_z), 2)
                state.vibration.vibe_x = vx
                state.vibration.vibe_y = vy
                state.vibration.vibe_z = vz
                state.vibration.max_vibe = max(vx, vy, vz)
                state.vibration.clipping_total = int(
                    msg.clipping_0 + msg.clipping_1 + msg.clipping_2
                )

            elif msg_type == "SYS_STATUS":
                state.battery.voltage_v = round(msg.voltage_battery / 1000.0, 2)
                state.battery.current_a = (
                    round(msg.current_battery / 100.0, 2) if msg.current_battery != -1 else 0.0
                )
                state.battery.remaining_pct = msg.battery_remaining

            elif msg_type == "GPS_RAW_INT":
                state.gps.fix_type = msg.fix_type
                state.gps.satellites = msg.satellites_visible
                state.gps.hdop = round(msg.eph / 100.0, 2) if msg.eph != 65535 else 99.9

            elif msg_type == "EKF_STATUS_REPORT":
                state.ekf.vel_variance = round(msg.velocity_variance, 3)
                state.ekf.pos_horiz_variance = round(msg.pos_horiz_variance, 3)
                state.ekf.pos_vert_variance = round(msg.pos_vert_variance, 3)
                state.ekf.compass_variance = round(msg.compass_variance, 3)
                state.ekf.healthy = bool(msg.flags & 0x0F) and max(
                    msg.velocity_variance,
                    msg.pos_horiz_variance,
                    msg.pos_vert_variance,
                ) < 0.8

            elif msg_type == "HOME_POSITION":
                state.home_lat = msg.latitude / 1e7
                state.home_lon = msg.longitude / 1e7

            elif msg_type == "STATUSTEXT":
                state.status_messages.append(
                    StatusMessage(timestamp=time.time(), severity=msg.severity, text=msg.text)
                )

            elif msg_type == "SERVO_OUTPUT_RAW":
                raw_pwms = [int(getattr(msg, f"servo{i}_raw", 0)) for i in range(1, 9)]
                active_count = 8 if any(p > 0 for p in raw_pwms[4:]) else 4
                while len(state.motors) < active_count:
                    state.motors.append(MotorEscState(index=len(state.motors) + 1))
                for idx in range(len(state.motors)):
                    pwm = raw_pwms[idx]
                    state.motors[idx].pwm_us = pwm
                    if pwm > 0:
                        pct = max(0.0, min(100.0, (pwm - 1000.0) / 10.0))
                        state.motors[idx].throttle_pct = round(pct, 1)
                    else:
                        state.motors[idx].throttle_pct = 0.0

            elif msg_type in ("ESC_TELEMETRY_1_TO_4", "ESC_TELEMETRY_5_TO_8"):
                base_offset = 0 if msg_type == "ESC_TELEMETRY_1_TO_4" else 4
                needed = base_offset + 4
                while len(state.motors) < needed:
                    state.motors.append(MotorEscState(index=len(state.motors) + 1))
                for slot in range(4):
                    m = state.motors[base_offset + slot]
                    temp = int(msg.temperature[slot])
                    volt_cv = int(msg.voltage[slot])
                    curr_ca = int(msg.current[slot])
                    rpm = int(msg.rpm[slot])
                    # Only populate fields when ESC actually reports non-zero / active telemetry
                    if temp > 0 or rpm > 0 or volt_cv > 0:
                        m.temp_c = temp
                        m.rpm = rpm
                        m.voltage_v = round(volt_cv / 100.0, 2)
                        m.current_a = round(curr_ca / 100.0, 2)

            elif msg_type == "PARAM_VALUE":
                raw_id = msg.param_id
                if isinstance(raw_id, bytes):
                    param_name = raw_id.decode("ascii", errors="ignore").rstrip("\x00")
                else:
                    param_name = str(raw_id).rstrip("\x00")
                entry = ParamEntry(
                    name=param_name,
                    value=round(float(msg.param_value), 6),
                    param_type=int(msg.param_type),
                    index=int(msg.param_index),
                )
                self._params.setdefault(sysid, {})[param_name] = entry
                if int(msg.param_count) > 0:
                    self._param_totals[sysid] = int(msg.param_count)
                self._resolve_param_set(sysid, entry)

        if start_log_id is not None:
            self._recorder.start_session(start_log_id)
            self._recorder.write_message(msg)
        elif stop_log:
            self._recorder.stop_session()

        if new_vehicle_compid is not None:
            self._configure_streams(sysid, new_vehicle_compid)

    def _resolve_ack(self, sysid: int, command: int, result: int) -> None:
        res_enum = mavutil.mavlink.enums["MAV_RESULT"].get(result)
        res_name = res_enum.name if res_enum else f"RESULT_{result}"

        if result == mavutil.mavlink.MAV_RESULT_IN_PROGRESS:
            logger.info("Command %d on SYSID=%d in progress", command, sysid)
            return

        with self._ack_lock:
            entry = self._pending_acks.pop((sysid, command), None)

        if entry is None:
            return

        loop, future = entry
        outcome = CommandOutcome(
            ok=(result == mavutil.mavlink.MAV_RESULT_ACCEPTED),
            command=command,
            result_code=result,
            result_name=res_name,
            message=f"Command {command}: {res_name}",
        )
        if not future.done():
            loop.call_soon_threadsafe(future.set_result, outcome)

    async def send_command_long(
        self,
        sysid: int,
        command: int,
        params: tuple[float, float, float, float, float, float, float] = (0, 0, 0, 0, 0, 0, 0),
        timeout_s: float = 3.0,
    ) -> CommandOutcome:
        """Send a MAVLink COMMAND_LONG and await its COMMAND_ACK."""
        if self._conn is None:
            return CommandOutcome(False, command, -1, "NOT_CONNECTED", "MAVLink link is not open")

        with self._lock:
            vehicle = self._vehicles.get(sysid)
            compid = vehicle.compid if vehicle else 1

        loop = asyncio.get_running_loop()
        future: asyncio.Future[CommandOutcome] = loop.create_future()

        with self._ack_lock:
            self._pending_acks[(sysid, command)] = (loop, future)

        with self._tx_lock:
            self._conn.mav.command_long_send(sysid, compid, command, 0, *params)

        try:
            return await asyncio.wait_for(future, timeout=timeout_s)
        except asyncio.TimeoutError:
            with self._ack_lock:
                self._pending_acks.pop((sysid, command), None)
            return CommandOutcome(
                ok=False,
                command=command,
                result_code=-1,
                result_name="TIMEOUT",
                message=f"No COMMAND_ACK received within {timeout_s:.1f}s",
            )

    async def arm(self, sysid: int, arm: bool = True, force: bool = False) -> CommandOutcome:
        p1 = 1.0 if arm else 0.0
        p2 = FORCE_ARM_MAGIC if force else 0.0
        return await self.send_command_long(
            sysid,
            mavutil.mavlink.MAV_CMD_COMPONENT_ARM_DISARM,
            (p1, p2, 0, 0, 0, 0, 0),
        )

    async def set_mode(self, sysid: int, mode_name: str) -> CommandOutcome:
        if self._conn is None:
            return CommandOutcome(False, 176, -1, "NOT_CONNECTED", "MAVLink link is not open")
        mode_map = self._conn.mode_mapping() or {}
        mode_upper = mode_name.upper()
        if mode_upper not in mode_map:
            return CommandOutcome(
                False, 176, -1, "INVALID_MODE", f"Unknown ArduCopter mode: {mode_name}"
            )
        custom_mode = float(mode_map[mode_upper])
        return await self.send_command_long(
            sysid,
            mavutil.mavlink.MAV_CMD_DO_SET_MODE,
            (float(mavutil.mavlink.MAV_MODE_FLAG_CUSTOM_MODE_ENABLED), custom_mode, 0, 0, 0, 0, 0),
        )

    async def takeoff(self, sysid: int, altitude_m: float) -> CommandOutcome:
        return await self.send_command_long(
            sysid,
            mavutil.mavlink.MAV_CMD_NAV_TAKEOFF,
            (0, 0, 0, 0, 0, 0, float(altitude_m)),
        )

    async def land(self, sysid: int) -> CommandOutcome:
        return await self.set_mode(sysid, "LAND")

    async def rtl(self, sysid: int) -> CommandOutcome:
        return await self.set_mode(sysid, "RTL")

    # ------------------------------------------------------------------
    # Parameter Microservice (PARAM_REQUEST_LIST / PARAM_SET)
    # ------------------------------------------------------------------
    def _resolve_param_set(self, sysid: int, entry: ParamEntry) -> None:
        with self._ack_lock:
            pending = self._pending_param_sets.pop((sysid, entry.name), None)
        if pending is None:
            return
        loop, future = pending
        if not future.done():
            loop.call_soon_threadsafe(future.set_result, entry)

    def request_param_list(self, sysid: int = 1) -> bool:
        """Trigger a full parameter table download from `sysid`."""
        if self._conn is None:
            return False
        with self._lock:
            vehicle = self._vehicles.get(sysid)
            compid = vehicle.compid if vehicle else 1
        with self._tx_lock:
            self._conn.mav.param_request_list_send(sysid, compid)
        return True

    def get_params_snapshot(self, sysid: int = 1) -> dict[str, Any]:
        """Return all cached parameters and download progress for `sysid`."""
        with self._lock:
            table = self._params.get(sysid, {})
            total = self._param_totals.get(sysid, 0)
            params_dict = {name: entry.value for name, entry in sorted(table.items())}
        return {
            "sysid": sysid,
            "downloaded": len(params_dict),
            "total": total,
            "params": params_dict,
        }

    async def set_param(
        self, sysid: int, name: str, value: float, timeout_s: float = 3.0
    ) -> dict[str, Any]:
        """Send PARAM_SET and await the echoed PARAM_VALUE confirmation from ArduPilot."""
        if self._conn is None:
            return {"ok": False, "name": name, "message": "MAVLink link is not open"}

        clean_name = name.strip().upper()
        with self._lock:
            vehicle = self._vehicles.get(sysid)
            compid = vehicle.compid if vehicle else 1
            existing = self._params.get(sysid, {}).get(clean_name)
            param_type = (
                existing.param_type
                if existing is not None
                else mavutil.mavlink.MAV_PARAM_TYPE_REAL32
            )

        loop = asyncio.get_running_loop()
        future: asyncio.Future[ParamEntry] = loop.create_future()
        with self._ack_lock:
            self._pending_param_sets[(sysid, clean_name)] = (loop, future)

        with self._tx_lock:
            self._conn.mav.param_set_send(
                sysid,
                compid,
                clean_name.encode("ascii"),
                float(value),
                param_type,
            )

        try:
            confirmed = await asyncio.wait_for(future, timeout=timeout_s)
            return {
                "ok": True,
                "name": confirmed.name,
                "value": confirmed.value,
                "message": f"{confirmed.name} = {confirmed.value}",
            }
        except asyncio.TimeoutError:
            with self._ack_lock:
                self._pending_param_sets.pop((sysid, clean_name), None)
            return {
                "ok": False,
                "name": clean_name,
                "message": f"Timeout waiting for {clean_name} confirmation",
            }

    # ------------------------------------------------------------------
    # Field Calibrations & Bench Tools
    # ------------------------------------------------------------------
    async def calibrate_level_horizon(self, sysid: int) -> CommandOutcome:
        return await self.send_command_long(
            sysid,
            mavutil.mavlink.MAV_CMD_PREFLIGHT_CALIBRATION,
            (0, 0, 0, 0, 2, 0, 0),
        )

    async def calibrate_gyro_baro(self, sysid: int) -> CommandOutcome:
        return await self.send_command_long(
            sysid,
            mavutil.mavlink.MAV_CMD_PREFLIGHT_CALIBRATION,
            (1, 0, 1, 0, 0, 0, 0),
        )

    async def reboot_fc(self, sysid: int) -> CommandOutcome:
        return await self.send_command_long(
            sysid,
            mavutil.mavlink.MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN,
            (1, 0, 0, 0, 0, 0, 0),
        )

    async def motor_test(
        self, sysid: int, motor_instance: int, throttle_pct: float, duration_s: float
    ) -> CommandOutcome:
        return await self.send_command_long(
            sysid,
            mavutil.mavlink.MAV_CMD_DO_MOTOR_TEST,
            (
                float(motor_instance),
                float(mavutil.mavlink.MOTOR_TEST_THROTTLE_PERCENT),
                float(throttle_pct),
                float(duration_s),
                0.0,
                float(mavutil.mavlink.MOTOR_TEST_ORDER_DEFAULT),
                0.0,
            ),
        )
