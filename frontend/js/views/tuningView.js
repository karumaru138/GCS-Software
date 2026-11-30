/**
 * PID / Filter Quick-Tune & Full Searchable Parameter Table View (MVC View).
 */
const QUICK_TUNE_GROUPS = [
  {
    title: "Roll Rate PID",
    items: [
      { code: "ATC_RAT_RLL_P", desc: "Roll Rate P", step: "0.005" },
      { code: "ATC_RAT_RLL_I", desc: "Roll Rate I", step: "0.005" },
      { code: "ATC_RAT_RLL_D", desc: "Roll Rate D", step: "0.0005" },
      { code: "ATC_RAT_RLL_FLTD", desc: "D-term Filter (Hz)", step: "1" },
    ],
  },
  {
    title: "Pitch Rate PID",
    items: [
      { code: "ATC_RAT_PIT_P", desc: "Pitch Rate P", step: "0.005" },
      { code: "ATC_RAT_PIT_I", desc: "Pitch Rate I", step: "0.005" },
      { code: "ATC_RAT_PIT_D", desc: "Pitch Rate D", step: "0.0005" },
      { code: "ATC_RAT_PIT_FLTD", desc: "D-term Filter (Hz)", step: "1" },
    ],
  },
  {
    title: "Attitude P & Yaw Rate",
    items: [
      { code: "ATC_ANG_RLL_P", desc: "Roll Angle P", step: "0.1" },
      { code: "ATC_ANG_PIT_P", desc: "Pitch Angle P", step: "0.1" },
      { code: "ATC_RAT_YAW_P", desc: "Yaw Rate P", step: "0.01" },
      { code: "ATC_RAT_YAW_I", desc: "Yaw Rate I", step: "0.005" },
    ],
  },
  {
    title: "IMU & Harmonic Notch (Vibration)",
    items: [
      { code: "INS_GYRO_FILTER", desc: "Gyro LPF (Hz)", step: "1" },
      { code: "INS_HNTCH_ENABLE", desc: "Notch Enable (0/1)", step: "1" },
      { code: "INS_HNTCH_FREQ", desc: "Notch Center (Hz)", step: "1" },
      { code: "INS_HNTCH_BW", desc: "Notch Bandwidth (Hz)", step: "1" },
    ],
  },
  {
    title: "Battery & Radio Failsafes",
    items: [
      { code: "BATT_LOW_VOLT", desc: "Low Battery (V)", step: "0.1" },
      { code: "BATT_CRT_VOLT", desc: "Critical Battery (V)", step: "0.1" },
      { code: "FS_THR_ENABLE", desc: "RC Failsafe Mode", step: "1" },
      { code: "FS_GCS_ENABLE", desc: "GCS Failsafe Mode", step: "1" },
    ],
  },
  {
    title: "Navigation & RTL Speeds",
    items: [
      { code: "RTL_ALT", desc: "RTL Alt (cm)", step: "50" },
      { code: "WPNAV_SPEED", desc: "Horiz Speed (cm/s)", step: "50" },
      { code: "WPNAV_SPEED_UP", desc: "Climb Speed (cm/s)", step: "25" },
      { code: "WPNAV_SPEED_DN", desc: "Descent Speed (cm/s)", step: "25" },
    ],
  },
];

const MAX_RENDERED_ROWS = 250;

export class TuningView {
  constructor() {
    this.cardsEl = document.getElementById("tuning-cards");
    this.tbodyEl = document.getElementById("param-tbody");
    this.searchEl = document.getElementById("param-search");
    this.progressEl = document.getElementById("param-progress");
    this.statusEl = document.getElementById("param-status");
    this.lockRpEl = document.getElementById("chk-lock-rp");
    this.exportLink = document.getElementById("link-param-export");

    this._params = {};
    this._onWriteParam = null;

    this._buildQuickCards();
    this.searchEl.addEventListener("input", () => this.renderTable());
  }

  bindHandlers({ onRefresh, onWriteParam }) {
    this._onWriteParam = onWriteParam;
    document.getElementById("btn-param-refresh").addEventListener("click", () => onRefresh?.());
  }

  isRollPitchLocked() {
    return Boolean(this.lockRpEl.checked);
  }

  setStatus(text, kind = "") {
    this.statusEl.className = `ack-banner ${kind}`;
    this.statusEl.textContent = text;
  }

  _buildQuickCards() {
    this.cardsEl.innerHTML = "";
    for (const group of QUICK_TUNE_GROUPS) {
      const box = document.createElement("div");
      box.className = "tune-group";
      const h3 = document.createElement("h3");
      h3.textContent = group.title;
      box.appendChild(h3);

      for (const item of group.items) {
        const row = document.createElement("div");
        row.className = "tune-row";
        row.innerHTML = `
          <label>
            <span class="p-code">${item.code}</span>
            <span class="p-desc">${item.desc}</span>
          </label>
          <input type="number" step="${item.step}" data-quick-input="${item.code}" placeholder="--" />
          <button class="btn small primary" type="button" data-quick-btn="${item.code}">Set</button>
        `;
        row.querySelector("button").addEventListener("click", () => {
          const inp = row.querySelector("input");
          const val = Number(inp.value);
          if (!Number.isNaN(val) && inp.value !== "") {
            this._onWriteParam?.(item.code, val, true);
          }
        });
        box.appendChild(row);
      }
      this.cardsEl.appendChild(box);
    }
  }

  renderParamsSnapshot(snap) {
    this._params = snap.params || {};
    this.exportLink.href = `/api/params/export?sysid=${snap.sysid || 1}`;
    this.progressEl.textContent = `${snap.downloaded} / ${snap.total || snap.downloaded} LOADED`;

    // Populate quick-tune inputs without overwriting an input the user is actively typing in
    for (const inp of this.cardsEl.querySelectorAll("input[data-quick-input]")) {
      const code = inp.dataset.quickInput;
      if (code in this._params && document.activeElement !== inp) {
        inp.value = String(this._params[code]);
      }
    }

    this.renderTable();
  }

  renderTable() {
    const query = this.searchEl.value.trim().toUpperCase();
    const entries = Object.entries(this._params).filter(([name]) =>
      query ? name.includes(query) : true
    );

    this.tbodyEl.innerHTML = "";
    const shown = entries.slice(0, MAX_RENDERED_ROWS);

    for (const [name, value] of shown) {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${name}</td>
        <td>${value}</td>
        <td><input type="number" step="any" value="${value}" /></td>
        <td><button class="btn tiny primary" type="button">Write</button></td>
      `;
      const inp = tr.querySelector("input");
      tr.querySelector("button").addEventListener("click", () => {
        const num = Number(inp.value);
        if (!Number.isNaN(num) && inp.value !== "") {
          this._onWriteParam?.(name, num, false);
        }
      });
      this.tbodyEl.appendChild(tr);
    }

    if (entries.length > MAX_RENDERED_ROWS) {
      const infoRow = document.createElement("tr");
      infoRow.innerHTML = `<td colspan="4" style="color:var(--muted)">Showing ${MAX_RENDERED_ROWS} of ${entries.length} parameters — type in the filter box above to narrow results.</td>`;
      this.tbodyEl.appendChild(infoRow);
    }
  }
}
