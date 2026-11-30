/**
 * Field Sensor Calibrations & Bench Motor-Test View (MVC View).
 */
export class BenchView {
  constructor() {
    this.statusEl = document.getElementById("bench-status");
    this.consoleEl = document.getElementById("bench-console");
    this.unlockChk = document.getElementById("chk-motor-unlock");
    this.motorBtns = document.querySelectorAll(".motor-btn");

    this.unlockChk.addEventListener("change", () => this._syncInterlock());
  }

  _syncInterlock() {
    const unlocked = Boolean(this.unlockChk.checked);
    this.motorBtns.forEach((btn) => {
      btn.disabled = !unlocked;
    });
  }

  lockMotors() {
    this.unlockChk.checked = false;
    this._syncInterlock();
  }

  bindHandlers({ onCalibrate, onMotorTest }) {
    document
      .getElementById("btn-cal-level")
      .addEventListener("click", () => onCalibrate?.("level_horizon"));
    document
      .getElementById("btn-cal-gyro-baro")
      .addEventListener("click", () => onCalibrate?.("gyro_baro"));
    document.getElementById("btn-reboot-fc").addEventListener("click", () => {
      if (confirm("Reboot the Flight Controller now?")) {
        onCalibrate?.("reboot_fc");
      }
    });

    document.querySelectorAll(".motor-grid .motor-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.motor);
        this._triggerSpin(idx, onMotorTest);
      });
    });

    document.getElementById("btn-motor-custom").addEventListener("click", () => {
      const idx = Number(document.getElementById("motor-custom-idx").value) || 1;
      this._triggerSpin(idx, onMotorTest);
    });
  }

  _triggerSpin(motorIdx, onMotorTest) {
    if (!this.unlockChk.checked) return;
    const thr = Math.min(25, Math.max(1, Number(document.getElementById("motor-thr").value) || 8));
    const dur = Math.min(5, Math.max(0.5, Number(document.getElementById("motor-dur").value) || 2));
    onMotorTest?.(motorIdx, thr, dur);
  }

  setStatus(text, kind = "") {
    this.statusEl.className = `ack-banner ${kind}`;
    this.statusEl.textContent = text;
  }

  render(vehicle) {
    if (!vehicle) return;
    this.consoleEl.innerHTML = "";
    for (const m of vehicle.status_messages) {
      const div = document.createElement("div");
      div.className = m.severity <= 3 ? "msg-err" : m.severity <= 4 ? "msg-warn" : "msg-info";
      div.textContent = `[sev=${m.severity}] ${m.text}`;
      this.consoleEl.appendChild(div);
    }
    this.consoleEl.scrollTop = this.consoleEl.scrollHeight;
  }
}
