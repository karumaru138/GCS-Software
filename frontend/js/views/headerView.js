/**
 * Top Header Bar, Flight Timer, Status Pills & Connection Popover View (MVC View).
 */
function formatDuration(totalSec) {
  const secs = Math.max(0, Math.floor(totalSec || 0));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export class HeaderView {
  constructor() {
    this.wsDot = document.getElementById("ws-dot");
    this.connLabel = document.getElementById("conn-label");
    this.connMenuWrap = document.getElementById("conn-menu-wrap");
    this.connTrigger = document.getElementById("conn-trigger");
    this.connPopover = document.getElementById("conn-popover");
    this.connPreset = document.getElementById("conn-preset");
    this.connCustom = document.getElementById("conn-custom");
    this.connBaud = document.getElementById("conn-baud");
    this.connMsg = document.getElementById("conn-msg");

    this.flightCenter = document.getElementById("flight-center");
    this.flightTimer = document.getElementById("flight-timer");
    this.flightLog = document.getElementById("flight-log");

    this.pillLink = document.getElementById("pill-link");
    this.pillArmed = document.getElementById("pill-armed");
    this.pillMode = document.getElementById("pill-mode");
    this.pillBat = document.getElementById("pill-bat");
    this.pillGps = document.getElementById("pill-gps");
    this.pillEkf = document.getElementById("pill-ekf");
    this.pillVibe = document.getElementById("pill-vibe");
  }

  bindConnectionHandlers({ onOpenMenu, onScanPorts, onConnect }) {
    this.connTrigger.addEventListener("click", () => {
      const willOpen = this.connPopover.hidden;
      this.connPopover.hidden = !willOpen;
      if (willOpen) onOpenMenu?.();
    });

    document.addEventListener("click", (ev) => {
      if (!this.connPopover.hidden && !this.connMenuWrap.contains(ev.target)) {
        this.connPopover.hidden = true;
      }
    });

    this.connPreset.addEventListener("change", () => {
      if (this.connPreset.value && this.connPreset.value !== "__custom__") {
        this.connCustom.value = this.connPreset.value;
      } else {
        this.connCustom.focus();
      }
    });

    document.getElementById("btn-scan-ports").addEventListener("click", () => onScanPorts?.());

    document.getElementById("btn-apply-conn").addEventListener("click", () => {
      const connection = this.connCustom.value.trim();
      const baud = Number(this.connBaud.value) || 57600;
      if (connection) onConnect?.(connection, baud);
    });
  }

  renderPortOptions(data) {
    this.connPreset.innerHTML = "";

    const netGroup = document.createElement("optgroup");
    netGroup.label = "Network (UDP / TCP)";
    for (const p of data.presets || []) {
      const opt = document.createElement("option");
      opt.value = p.value;
      opt.textContent = p.label;
      netGroup.appendChild(opt);
    }
    this.connPreset.appendChild(netGroup);

    const serGroup = document.createElement("optgroup");
    serGroup.label = "Serial / USB Ports";
    if ((data.serial_ports || []).length === 0) {
      const emptyOpt = document.createElement("option");
      emptyOpt.value = "";
      emptyOpt.disabled = true;
      emptyOpt.textContent = "No COM / USB ports detected";
      serGroup.appendChild(emptyOpt);
    } else {
      for (const sp of data.serial_ports) {
        const opt = document.createElement("option");
        opt.value = sp.device;
        opt.textContent = `${sp.device} — ${sp.description}`;
        serGroup.appendChild(opt);
      }
    }
    this.connPreset.appendChild(serGroup);

    const customOpt = document.createElement("option");
    customOpt.value = "__custom__";
    customOpt.textContent = "Custom Endpoint...";
    this.connPreset.appendChild(customOpt);

    const cur = data.current?.connection || "";
    this.connCustom.value = cur;
    if (data.current?.baud) {
      this.connBaud.value = String(data.current.baud);
    }

    const matching = Array.from(this.connPreset.options).find((o) => o.value === cur);
    this.connPreset.value = matching ? cur : "__custom__";
  }

  setConnMessage(text, kind = "") {
    this.connMsg.className = `conn-msg ${kind}`;
    this.connMsg.textContent = text;
  }

  closePopoverSoon() {
    setTimeout(() => {
      this.connPopover.hidden = true;
    }, 500);
  }

  render(state, vehicle) {
    this.wsDot.classList.toggle("online", Boolean(state.wsOnline));
    this.connLabel.textContent = state.connection;

    if (!vehicle) return;

    const stale = vehicle.link_stale;
    const age = vehicle.heartbeat_age_s;
    const rec = state.recorder;

    this.flightTimer.textContent = formatDuration(vehicle.flight_time_s);
    if (rec && rec.recording && vehicle.log_id) {
      this.flightLog.textContent = `● REC ${vehicle.log_id} (${formatBytes(rec.bytes_written)})`;
      this.flightLog.className = "flight-log rec";
    } else if (rec && rec.last_saved_file) {
      this.flightLog.textContent = `✓ SAVED ${rec.last_saved_file} (${formatBytes(rec.bytes_written)})`;
      this.flightLog.className = "flight-log saved";
    } else {
      this.flightLog.textContent = vehicle.log_id ? `LOG: ${vehicle.log_id}` : "LOG: STANDBY";
      this.flightLog.className = "flight-log";
    }
    this.flightCenter.classList.toggle("active", Boolean(vehicle.armed));

    if (stale) {
      this.pillLink.textContent = `LINK LOST (${age ?? "--"}s)`;
      this.pillLink.className = "pill danger";
    } else if (age !== null && age > 1.5) {
      this.pillLink.textContent = `LINK SLOW (${age.toFixed(1)}s)`;
      this.pillLink.className = "pill warn";
    } else {
      this.pillLink.textContent = "LINK OK";
      this.pillLink.className = "pill ok";
    }

    this.pillArmed.textContent = vehicle.armed ? "ARMED" : "DISARMED";
    this.pillArmed.className = `pill ${vehicle.armed ? "danger" : "ok"}`;
    this.pillMode.textContent = vehicle.mode;

    this.pillBat.textContent = `${vehicle.battery.voltage_v.toFixed(2)} V | ${vehicle.battery.remaining_pct}%`;
    this.pillBat.className = `pill ${
      vehicle.battery.remaining_pct >= 0 && vehicle.battery.remaining_pct < 25 ? "warn" : ""
    }`;

    this.pillGps.textContent = `GPS: Fix ${vehicle.gps.fix_type} (${vehicle.gps.satellites} sats)`;
    this.pillGps.className = `pill ${vehicle.gps.fix_type >= 3 ? "ok" : "warn"}`;

    this.pillEkf.textContent = vehicle.ekf.healthy ? "EKF: OK" : "EKF: WARN";
    this.pillEkf.className = `pill ${vehicle.ekf.healthy ? "ok" : "danger"}`;

    const vb = vehicle.vibration || { max_vibe: 0, clipping_total: 0, level: "ok" };
    this.pillVibe.textContent =
      vb.clipping_total > 0
        ? `VIBE: ${vb.max_vibe.toFixed(1)} m/s² (CLIP ${vb.clipping_total})`
        : `VIBE: ${vb.max_vibe.toFixed(1)} m/s²`;
    this.pillVibe.className = `pill ${vb.level}`;
  }
}
