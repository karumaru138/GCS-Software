"""Typed telemetry state models for the GCS backend.

All values stored in VehicleState are converted to human-readable metric units
(degrees, meters, m/s, Volts, Amps) so Views remain thin display layers.
"""

from __future__ import annotations

from collections import deque
from dataclasses import asdict, dataclass, field
import math
import time
from typing import Any


STALE_HEARTBEAT_SEC = 3.0
MAX_TRAIL_POINTS = 500
MAX_STATUS_MESSAGES = 50
EARTH_RADIUS_M = 6_371_000.0


def haversine_distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle horizontal distance in meters between two WGS84 coordinates."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return 2.0 * EARTH_RADIUS_M * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


@dataclass(slots=True)
class AttitudeState:
    roll_deg: float = 0.0
    pitch_deg: float = 0.0
    yaw_deg: float = 0.0
    rollspeed_deg_s: float = 0.0
    pitchspeed_deg_s: float = 0.0
    yawspeed_deg_s: float = 0.0


@dataclass(slots=True)
class PositionState:
    lat: float = 0.0
    lon: float = 0.0
    alt_msl_m: float = 0.0
    rel_alt_m: float = 0.0
    vx_m_s: float = 0.0
    vy_m_s: float = 0.0
    vz_m_s: float = 0.0
    heading_deg: float = 0.0
    groundspeed_m_s: float = 0.0
    climb_m_s: float = 0.0
    throttle_pct: int = 0


@dataclass(slots=True)
class BatteryState:
    voltage_v: float = 0.0
    current_a: float = 0.0
    remaining_pct: int = -1


@dataclass(slots=True)
class GpsState:
    fix_type: int = 0
    satellites: int = 0
    hdop: float = 99.9


@dataclass(slots=True)
class EkfState:
    healthy: bool = False
    vel_variance: float = 0.0
    pos_horiz_variance: float = 0.0
    pos_vert_variance: float = 0.0
    compass_variance: float = 0.0


@dataclass(slots=True)
class VibrationState:
    vibe_x: float = 0.0
    vibe_y: float = 0.0
    vibe_z: float = 0.0
    max_vibe: float = 0.0
    clipping_total: int = 0

    def level(self) -> str:
        """ArduPilot vibration severity ('ok' < 20, 'warn' 20..30, 'danger' > 30 or clipping)."""
        if self.clipping_total > 0 or self.max_vibe > 30.0:
            return "danger"
        if self.max_vibe >= 20.0:
            return "warn"
        return "ok"


@dataclass(slots=True)
class RadioState:
    """SiK / telemetry radio link diagnostics from MAVLink RADIO_STATUS (msg 109)."""

    present: bool = False
    rssi_dbm: float | None = None
    remrssi_dbm: float | None = None
    noise_dbm: float | None = None
    snr_db: float | None = None
    txbuf_pct: int = 100
    rxerrors: int = 0
    fixed: int = 0


@dataclass(slots=True)
class LinkStats:
    packets_rx: int = 0
    packets_lost: int = 0
    loss_pct: float = 0.0
    last_heartbeat_mono: float = 0.0

    def is_stale(self, now: float | None = None) -> bool:
        if self.last_heartbeat_mono == 0.0:
            return True
        current = time.monotonic() if now is None else now
        return (current - self.last_heartbeat_mono) > STALE_HEARTBEAT_SEC


@dataclass(slots=True)
class StatusMessage:
    timestamp: float
    severity: int
    text: str


@dataclass(slots=True)
class ParamEntry:
    name: str
    value: float
    param_type: int
    index: int


@dataclass(slots=True)
class MotorEscState:
    """Per-motor PWM throttle output and optional ESC telemetry (temp, RPM, V, A)."""

    index: int
    pwm_us: int = 0
    throttle_pct: float = 0.0
    temp_c: int | None = None
    rpm: int | None = None
    voltage_v: float | None = None
    current_a: float | None = None


@dataclass(slots=True)
class VehicleState:
    sysid: int
    compid: int = 1
    armed: bool = False
    mode: str = "UNKNOWN"
    system_status: int = 0
    attitude: AttitudeState = field(default_factory=AttitudeState)
    position: PositionState = field(default_factory=PositionState)
    battery: BatteryState = field(default_factory=BatteryState)
    gps: GpsState = field(default_factory=GpsState)
    ekf: EkfState = field(default_factory=EkfState)
    vibration: VibrationState = field(default_factory=VibrationState)
    motors: list[MotorEscState] = field(
        default_factory=lambda: [MotorEscState(index=i) for i in range(1, 5)]
    )
    link: LinkStats = field(default_factory=LinkStats)
    home_lat: float | None = None
    home_lon: float | None = None
    flight_start_mono: float | None = None
    last_flight_duration_s: float = 0.0
    log_id: str | None = None
    trail: deque[tuple[float, float]] = field(
        default_factory=lambda: deque(maxlen=MAX_TRAIL_POINTS)
    )
    status_messages: deque[StatusMessage] = field(
        default_factory=lambda: deque(maxlen=MAX_STATUS_MESSAGES)
    )

    def preflight_checks(self) -> dict[str, bool]:
        """Compute automatic pre-flight safety checks from live telemetry."""
        return {
            "link_alive": not self.link.is_stale(),
            "gps_3d_fix": self.gps.fix_type >= 3,
            "gps_sats_ok": self.gps.satellites >= 8,
            "ekf_ok": self.ekf.healthy,
            "vibe_ok": self.vibration.level() != "danger",
            "battery_ok": self.battery.voltage_v > 10.0 or self.battery.remaining_pct > 20,
        }

    def home_distance_m(self) -> float | None:
        if self.home_lat is None or self.home_lon is None:
            return None
        if abs(self.position.lat) <= 0.001 and abs(self.position.lon) <= 0.001:
            return None
        return round(
            haversine_distance_m(self.home_lat, self.home_lon, self.position.lat, self.position.lon),
            1,
        )

    def to_dict(self) -> dict[str, Any]:
        """Serialize to a JSON-safe dictionary for WebSocket broadcast."""
        now = time.monotonic()
        link_stale = self.link.is_stale(now)
        heartbeat_age_s = (
            round(now - self.link.last_heartbeat_mono, 2)
            if self.link.last_heartbeat_mono > 0
            else None
        )
        if self.armed and self.flight_start_mono is not None:
            flight_time_s = round(now - self.flight_start_mono, 1)
        else:
            flight_time_s = round(self.last_flight_duration_s, 1)
        vibe_dict = asdict(self.vibration)
        vibe_dict["level"] = self.vibration.level()
        return {
            "sysid": self.sysid,
            "compid": self.compid,
            "armed": self.armed,
            "mode": self.mode,
            "system_status": self.system_status,
            "link_stale": link_stale,
            "heartbeat_age_s": heartbeat_age_s,
            "flight_time_s": flight_time_s,
            "log_id": self.log_id,
            "home_distance_m": self.home_distance_m(),
            "attitude": asdict(self.attitude),
            "position": asdict(self.position),
            "battery": asdict(self.battery),
            "gps": asdict(self.gps),
            "ekf": asdict(self.ekf),
            "vibration": vibe_dict,
            "motors": [asdict(m) for m in self.motors],
            "link": asdict(self.link),
            "home": (
                {"lat": self.home_lat, "lon": self.home_lon}
                if self.home_lat is not None and self.home_lon is not None
                else None
            ),
            "trail": list(self.trail),
            "status_messages": [asdict(m) for m in self.status_messages],
            "preflight": self.preflight_checks(),
        }
