/**
 * Left Telemetry / Diagnostics / Checklist & Right Flight Controls View (MVC View).
 */
import { renderHud } from "./hudView.js";

export class FlightView {
  constructor() {
    this.hudCanvas = document.getElementById("hud-canvas");
    this.telemGrid = document.getElementById("telem-grid");
    this.vibeBox = document.getElementById("vibe-box");
    this.radioBox = document.getElementById("radio-box");
    this.sliderArm = document.getElementById("slider-arm");
    this.armTrack = document.getElementById("apple-arm-track");
    this.armLabel = document.getElementById("arm-label");
    this.ackBanner = document.getElementById("ack-banner");
    this.statusConsole = document.getElementById("status-console");

    this.sliderArm.addEventListener("input", () => {
      this.armLabel.style.opacity = String(Math.max(0, 1 - Number(this.sliderArm.value) / 60));
    });
  }

  bindCommandHandlers({ onSetMode, onRtl, onLand, onArmToggle, onTakeoff }) {
    document.getElementById("btn-set-mode").addEventListener("click", () => {
      const mode = document.getElementById("mode-select").value;
      onSetMode?.(mode);
    });

    document.getElementById("btn-rtl").addEventListener("click", () => onRtl?.());
    document.getElementById("btn-land").addEventListener("click", () => onLand?.());

    this.sliderArm.addEventListener("change", () => {
      if (Number(this.sliderArm.value) >= 92) {
        onArmToggle?.();
      }
      this.sliderArm.value = 0;
      this.armLabel.style.opacity = "1";
    });

    document.getElementById("btn-takeoff").addEventListener("click", () => {
      const alt = Number(document.getElementById("takeoff-alt").value) || 5;
      onTakeoff?.(alt);
    });
  }

  setAckStatus(text, kind = "") {
    this.ackBanner.className = `ack-banner ${kind}`;
    this.ackBanner.textContent = text;
  }

  renderRadio(radio) {
    if (!radio || !radio.present) {
      this.radioBox.className = "diag-box";
      document.getElementById("m-sik-rssi").textContent = "UDP / No SiK";
      document.getElementById("m-sik-snr").textContent = "-- dB · Buf --%";
      return;
    }
    const gnd = radio.rssi_dbm !== null ? `${radio.rssi_dbm} dBm` : "--";
    const air = radio.remrssi_dbm !== null ? `${radio.remrssi_dbm} dBm` : "--";
    const snr =
      radio.snr_db !== null ? `${radio.snr_db > 0 ? "+" : ""}${radio.snr_db} dB` : "-- dB";
    document.getElementById("m-sik-rssi").textContent = `${gnd} / ${air}`;
    document.getElementById("m-sik-snr").textContent = `${snr} · Buf ${radio.txbuf_pct}%`;

    const lowSnr = radio.snr_db !== null && radio.snr_db < 10;
    const lowBuf = radio.txbuf_pct < 30;
    this.radioBox.className = `diag-box ${lowSnr || lowBuf ? "warn" : "ok"}`;
  }

  render(state, vehicle) {
    this.renderRadio(state.radio);
    if (!vehicle) return;

    const stale = vehicle.link_stale;

    this.armLabel.textContent = vehicle.armed ? "Slide to DISARM" : "Slide to ARM";
    this.armTrack.classList.toggle("armed", Boolean(vehicle.armed));

    this.telemGrid.classList.toggle("stale", stale);
    document.getElementById("m-alt").textContent = `${vehicle.position.rel_alt_m.toFixed(1)} m`;
    document.getElementById("m-home").textContent =
      vehicle.home_distance_m !== null && vehicle.home_distance_m !== undefined
        ? `${vehicle.home_distance_m.toFixed(1)} m`
        : "-- m";
    document.getElementById("m-spd").textContent = `${vehicle.position.groundspeed_m_s.toFixed(1)} m/s`;
    document.getElementById("m-climb").textContent = `${vehicle.position.climb_m_s.toFixed(1)} m/s`;
    document.getElementById("m-thr").textContent = `${vehicle.position.throttle_pct ?? 0} %`;
    document.getElementById("m-hdg").textContent = `${Math.round(vehicle.position.heading_deg)} °`;
    document.getElementById("m-curr").textContent = `${vehicle.battery.current_a.toFixed(1)} A`;
    document.getElementById("m-loss").textContent = `${vehicle.link.loss_pct.toFixed(1)} %`;

    const vb = vehicle.vibration || {
      vibe_x: 0,
      vibe_y: 0,
      vibe_z: 0,
      clipping_total: 0,
      level: "ok",
    };
    this.vibeBox.className = `diag-box ${vb.level}`;
    document.getElementById("m-vibe-xyz").textContent = `${vb.vibe_x.toFixed(1)} / ${vb.vibe_y.toFixed(
      1
    )} / ${vb.vibe_z.toFixed(1)} m/s²`;
    document.getElementById("m-vibe-clip").textContent = String(vb.clipping_total);

    for (const [key, passed] of Object.entries(vehicle.preflight)) {
      const li = document.querySelector(`#checklist li[data-key="${key}"]`);
      if (li) li.classList.toggle("pass", Boolean(passed));
    }

    const signalPct =
      vehicle.link.packets_rx > 0
        ? Math.max(0, Math.min(100, 100 - vehicle.link.loss_pct))
        : null;
    renderHud(this.hudCanvas, {
      rollDeg: vehicle.attitude.roll_deg,
      pitchDeg: vehicle.attitude.pitch_deg,
      headingDeg: vehicle.position.heading_deg,
      linkStale: stale,
      signalPct,
    });

    const wasAtBottom =
      this.statusConsole.scrollHeight - this.statusConsole.clientHeight <=
      this.statusConsole.scrollTop + 20;
    this.statusConsole.innerHTML = "";
    for (const m of vehicle.status_messages) {
      const div = document.createElement("div");
      div.className = m.severity <= 3 ? "msg-err" : m.severity <= 4 ? "msg-warn" : "msg-info";
      div.textContent = `[sev=${m.severity}] ${m.text}`;
      this.statusConsole.appendChild(div);
    }
    if (wasAtBottom) {
      this.statusConsole.scrollTop = this.statusConsole.scrollHeight;
    }
  }
}
