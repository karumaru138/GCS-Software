/**
 * Graphical Motor Throttle & ESC Thermal View (MVC View).
 * Renders an ArduCopter airframe schematic on Canvas + per-motor PWM/throttle bars & ESC temps.
 */
function tempClass(tempC) {
  if (tempC === null || tempC === undefined) return "";
  if (tempC >= 80) return "danger";
  if (tempC >= 60) return "warn";
  return "ok";
}

function tempColorHex(tempC) {
  if (tempC === null || tempC === undefined) return "#7d8590";
  if (tempC >= 80) return "#ed6a6b";
  if (tempC >= 60) return "#e8b04f";
  return "#4cc38a";
}

export class MotorsView {
  constructor() {
    this.paneTelem = document.getElementById("left-pane-telem");
    this.paneMotors = document.getElementById("left-pane-motors");
    this.canvas = document.getElementById("motors-canvas");
    this.listEl = document.getElementById("motors-list");
    this.summaryBox = document.getElementById("motors-summary-box");
    this.spreadEl = document.getElementById("m-motor-spread");
    this.peakEl = document.getElementById("m-esc-peak");

    document.querySelectorAll(".sub-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.leftTab;
        document.querySelectorAll(".sub-tab").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        this.paneTelem.hidden = target !== "telem";
        this.paneMotors.hidden = target !== "motors";
      });
    });
  }

  render(vehicle) {
    if (!vehicle || !vehicle.motors) return;
    const motors = vehicle.motors;

    this._drawSchematic(motors, vehicle.link_stale);
    this._renderBars(motors);
    this._renderSummary(motors);
  }

  _drawSchematic(motors, stale) {
    const ctx = this.canvas.getContext("2d");
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w / 2;
    const cy = h / 2 + 4;

    ctx.clearRect(0, 0, w, h);

    // Nose direction indicator
    ctx.fillStyle = "#7d8590";
    ctx.font = "bold 10px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText("▲ FWD", cx, 15);

    // Compute rotor hub coordinates:
    // For 4 motors, use exact ArduCopter Quad-X positions:
    //   M1 = Front-Right, M2 = Rear-Left, M3 = Front-Left, M4 = Rear-Right
    let coords = [];
    if (motors.length === 4) {
      const dx = 68;
      const dy = 54;
      coords = [
        { x: cx + dx, y: cy - dy, spin: "CCW" }, // M1 FR
        { x: cx - dx, y: cy + dy, spin: "CCW" }, // M2 RL
        { x: cx - dx, y: cy - dy, spin: "CW" },  // M3 FL
        { x: cx + dx, y: cy + dy, spin: "CW" },  // M4 RR
      ];
    } else {
      const radius = 68;
      coords = motors.map((_, i) => {
        const angle = -Math.PI / 2 + (i * 2 * Math.PI) / motors.length;
        return {
          x: cx + Math.cos(angle) * radius,
          y: cy + Math.sin(angle) * radius,
          spin: "",
        };
      });
    }

    // Draw airframe arms
    ctx.strokeStyle = "#2a2e35";
    ctx.lineWidth = 3;
    for (const c of coords) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(c.x, c.y);
      ctx.stroke();
    }

    // Center fuselage hub
    ctx.fillStyle = "#16181b";
    ctx.strokeStyle = "#3d9db3";
    ctx.lineWidth = 1.5;
    ctx.fillRect(cx - 14, cy - 18, 28, 36);
    ctx.strokeRect(cx - 14, cy - 18, 28, 36);

    // Draw each rotor disc, throttle arc, and ESC temp tag
    const r = 27;
    motors.forEach((m, i) => {
      const c = coords[i];
      const pct = stale ? 0 : Math.max(0, Math.min(100, m.throttle_pct || 0));

      // Background rotor ring
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.fillStyle = "#111315";
      ctx.fill();
      ctx.strokeStyle = "#2a2e35";
      ctx.lineWidth = 3;
      ctx.stroke();

      // Active throttle arc
      if (pct > 0) {
        const start = -Math.PI / 2;
        const end = start + (pct / 100) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(c.x, c.y, r, start, end);
        ctx.strokeStyle = pct >= 90 ? "#cf4647" : pct >= 75 ? "#d4942a" : "#3d9db3";
        ctx.lineWidth = 3.5;
        ctx.stroke();
      }

      // Motor label & throttle %
      ctx.fillStyle = "#7d8590";
      ctx.font = "bold 9.5px Consolas, monospace";
      ctx.fillText(`M${m.index}${c.spin ? " " + c.spin : ""}`, c.x, c.y - 5);

      ctx.fillStyle = "#e3e6ea";
      ctx.font = "bold 12px Consolas, monospace";
      ctx.fillText(`${Math.round(pct)}%`, c.x, c.y + 10);

      // ESC Temp label below/beside rotor
      const tempStr = m.temp_c !== null && m.temp_c !== undefined ? `${m.temp_c}°C` : "--°C";
      ctx.fillStyle = tempColorHex(m.temp_c);
      ctx.font = "bold 10px Consolas, monospace";
      const labelY = c.y < cy ? c.y - r - 6 : c.y + r + 13;
      ctx.fillText(`ESC ${tempStr}`, c.x, labelY);
    });
  }

  _renderBars(motors) {
    if (this.listEl.children.length !== motors.length) {
      this.listEl.innerHTML = "";
      for (const m of motors) {
        const row = document.createElement("div");
        row.className = "motor-row";
        row.dataset.motorIdx = String(m.index);
        row.innerHTML = `
          <div class="motor-row-top">
            <div>
              <span class="motor-title">M${m.index}</span>
              <span class="motor-sub" data-role="sub">-- µs · 0%</span>
            </div>
            <span class="esc-temp" data-role="temp">ESC -- °C</span>
          </div>
          <div class="motor-bar-track">
            <div class="motor-bar-fill" data-role="bar"></div>
          </div>
        `;
        this.listEl.appendChild(row);
      }
    }

    motors.forEach((m, idx) => {
      const row = this.listEl.children[idx];
      if (!row) return;
      const pct = Math.max(0, Math.min(100, m.throttle_pct || 0));
      const rpmPart = m.rpm !== null && m.rpm !== undefined ? ` · ${m.rpm} RPM` : "";
      const currPart = m.current_a !== null && m.current_a !== undefined ? ` · ${m.current_a.toFixed(1)}A` : "";

      row.querySelector('[data-role="sub"]').textContent =
        `${m.pwm_us || 0} µs · ${pct.toFixed(0)}%${rpmPart}${currPart}`;

      const tempEl = row.querySelector('[data-role="temp"]');
      if (m.temp_c !== null && m.temp_c !== undefined) {
        tempEl.textContent = `ESC ${m.temp_c} °C`;
        tempEl.className = `esc-temp ${tempClass(m.temp_c)}`;
      } else {
        tempEl.textContent = "ESC -- °C";
        tempEl.className = "esc-temp";
      }

      const barEl = row.querySelector('[data-role="bar"]');
      barEl.style.width = `${pct}%`;
      barEl.className = `motor-bar-fill ${pct >= 90 ? "max" : pct >= 75 ? "high" : ""}`;
    });
  }

  _renderSummary(motors) {
    const pcts = motors.map((m) => m.throttle_pct || 0);
    const spread = pcts.length ? Math.max(...pcts) - Math.min(...pcts) : 0;
    this.spreadEl.textContent = `Δ ${spread.toFixed(1)} %`;

    const temps = motors
      .map((m) => m.temp_c)
      .filter((t) => t !== null && t !== undefined);

    if (temps.length > 0) {
      const peak = Math.max(...temps);
      this.peakEl.textContent = `${peak} °C`;
      this.summaryBox.className = `diag-box ${tempClass(peak) || "ok"}`;
    } else {
      this.peakEl.textContent = "No ESC Telem";
      this.summaryBox.className = `diag-box ${spread > 25 ? "warn" : ""}`;
    }
  }
}
