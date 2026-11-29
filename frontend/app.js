(() => {
  const activeSysid = 1;
  let userCenteredOnce = false;
  let lastLat = null;
  let lastLon = null;
  let currentArmed = false;

  // --- DOM references ---
  const wsDot = document.getElementById("ws-dot");
  const connLabel = document.getElementById("conn-label");
  const connMenuWrap = document.getElementById("conn-menu-wrap");
  const connTrigger = document.getElementById("conn-trigger");
  const connPopover = document.getElementById("conn-popover");
  const connPreset = document.getElementById("conn-preset");
  const connCustom = document.getElementById("conn-custom");
  const connBaud = document.getElementById("conn-baud");
  const connMsg = document.getElementById("conn-msg");
  const flightCenter = document.getElementById("flight-center");
  const flightTimer = document.getElementById("flight-timer");
  const flightLog = document.getElementById("flight-log");
  const pillLink = document.getElementById("pill-link");
  const pillArmed = document.getElementById("pill-armed");
  const pillMode = document.getElementById("pill-mode");
  const pillBat = document.getElementById("pill-bat");
  const pillGps = document.getElementById("pill-gps");
  const pillEkf = document.getElementById("pill-ekf");
  const pillVibe = document.getElementById("pill-vibe");
  const vibeBox = document.getElementById("vibe-box");
  const radioBox = document.getElementById("radio-box");
  const telemGrid = document.getElementById("telem-grid");
  const hudCanvas = document.getElementById("hud-canvas");
  const ackBanner = document.getElementById("ack-banner");
  const statusConsole = document.getElementById("status-console");
  const sliderArm = document.getElementById("slider-arm");
  const armTrack = document.getElementById("apple-arm-track");
  const armLabel = document.getElementById("arm-label");

  // --- Leaflet Map Setup (Satellite default + Street toggle) ---
  const satelliteLayer = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    {
      maxZoom: 19,
      attribution: "Tiles &copy; Esri",
    }
  );
  const streetLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 20,
    attribution: "&copy; OpenStreetMap",
  });

  const map = L.map("map", {
    center: [41.3874, 2.1686],
    zoom: 16,
    layers: [satelliteLayer],
  });

  L.control.layers({ Satellite: satelliteLayer, Street: streetLayer }, null, {
    position: "topright",
  }).addTo(map);

  const droneIcon = L.divIcon({
    className: "drone-icon",
    html: `<svg id="drone-svg" width="32" height="32" viewBox="0 0 32 32">
             <polygon points="16,2 26,28 16,22 6,28" fill="#388bfd" stroke="#ffffff" stroke-width="2"/>
           </svg>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });

  const droneMarker = L.marker([41.3874, 2.1686], { icon: droneIcon }).addTo(map);
  const homeMarker = L.circleMarker([0, 0], { radius: 6, color: "#2ea043", fillOpacity: 0.9 });
  let homeAdded = false;
  const trailLine = L.polyline([], { color: "#388bfd", weight: 3, opacity: 0.8 }).addTo(map);

  document.getElementById("btn-center").addEventListener("click", () => {
    if (lastLat !== null && lastLon !== null) {
      map.setView([lastLat, lastLon], map.getZoom());
    }
  });

  // --- Multi-Window Layout & Camera Feeds ---
  const windowGrid = document.getElementById("window-grid");
  const layoutBtns = document.querySelectorAll(".layout-btn");

  function refreshMapSize() {
    requestAnimationFrame(() => map.invalidateSize());
  }

  function setLayout(layoutName) {
    windowGrid.className = `window-grid layout-${layoutName}`;
    layoutBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.layout === layoutName);
    });
    localStorage.setItem("atlas_center_layout", layoutName);
    refreshMapSize();
  }

  layoutBtns.forEach((btn) => {
    btn.addEventListener("click", () => setLayout(btn.dataset.layout));
  });

  // Clicking "Focus" moves that window to the first/primary slot so it fills the big pane
  document.querySelectorAll(".btn-make-primary").forEach((btn) => {
    btn.addEventListener("click", () => {
      const card = btn.closest(".win-card");
      if (!card) return;
      document.querySelectorAll(".win-card").forEach((c) => c.classList.remove("primary"));
      card.classList.add("primary");
      windowGrid.prepend(card);
      refreshMapSize();
    });
  });

  // Initialize camera feeds
  document.querySelectorAll(".cam-card").forEach((card) => {
    window.createCameraFeed(card, card.dataset.camId, card.dataset.defaultUrl);
  });

  const savedLayout = localStorage.getItem("atlas_center_layout") || "2";
  setLayout(savedLayout);

  // --- Telemetry Port / Connection Selector ---
  async function loadPorts() {
    connMsg.className = "conn-msg";
    connMsg.textContent = "Scanning ports...";
    try {
      const res = await fetch("/api/ports");
      const data = await res.json();
      connPreset.innerHTML = "";

      const netGroup = document.createElement("optgroup");
      netGroup.label = "Network (UDP / TCP)";
      for (const p of data.presets || []) {
        const opt = document.createElement("option");
        opt.value = p.value;
        opt.textContent = p.label;
        netGroup.appendChild(opt);
      }
      connPreset.appendChild(netGroup);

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
      connPreset.appendChild(serGroup);

      const customOpt = document.createElement("option");
      customOpt.value = "__custom__";
      customOpt.textContent = "Custom Endpoint...";
      connPreset.appendChild(customOpt);

      const cur = data.current?.connection || "";
      connCustom.value = cur;
      if (data.current?.baud) {
        connBaud.value = String(data.current.baud);
      }

      const matching = Array.from(connPreset.options).find((o) => o.value === cur);
      connPreset.value = matching ? cur : "__custom__";
      connMsg.textContent = `${(data.serial_ports || []).length} serial port(s) found.`;
    } catch (err) {
      connMsg.className = "conn-msg err";
      connMsg.textContent = `Scan failed: ${err.message}`;
    }
  }

  connTrigger.addEventListener("click", () => {
    const willOpen = connPopover.hidden;
    connPopover.hidden = !willOpen;
    if (willOpen) loadPorts();
  });

  document.addEventListener("click", (ev) => {
    if (!connPopover.hidden && !connMenuWrap.contains(ev.target)) {
      connPopover.hidden = true;
    }
  });

  connPreset.addEventListener("change", () => {
    if (connPreset.value && connPreset.value !== "__custom__") {
      connCustom.value = connPreset.value;
    } else {
      connCustom.focus();
    }
  });

  document.getElementById("btn-scan-ports").addEventListener("click", loadPorts);

  document.getElementById("btn-apply-conn").addEventListener("click", async () => {
    const connection = connCustom.value.trim();
    const baud = Number(connBaud.value) || 57600;
    if (!connection) return;

    connMsg.className = "conn-msg";
    connMsg.textContent = `Connecting to ${connection}...`;
    try {
      const res = await fetch("/api/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connection, baud }),
      });
      const data = await res.json();
      if (!res.ok) {
        connMsg.className = "conn-msg err";
        connMsg.textContent = data.detail || "Connection failed";
        return;
      }
      userCenteredOnce = false;
      trailLine.setLatLngs([]);
      connMsg.className = "conn-msg ok";
      connMsg.textContent = `Active: ${data.connection}`;
      setTimeout(() => {
        connPopover.hidden = true;
      }, 600);
    } catch (err) {
      connMsg.className = "conn-msg err";
      connMsg.textContent = `Error: ${err.message}`;
    }
  });

  // --- Command Sender ---
  async function sendCommand(payload) {
    ackBanner.className = "ack-banner";
    ackBanner.textContent = `Sending ${payload.action}...`;
    try {
      const res = await fetch("/api/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sysid: activeSysid, ...payload }),
      });
      const data = await res.json();
      if (!res.ok) {
        ackBanner.className = "ack-banner err";
        ackBanner.textContent = `HTTP ${res.status}: ${data.detail || "Rejected"}`;
        return;
      }
      ackBanner.className = data.ok ? "ack-banner ok" : "ack-banner err";
      ackBanner.textContent = data.message || data.result_name;
    } catch (err) {
      ackBanner.className = "ack-banner err";
      ackBanner.textContent = `Network error: ${err.message}`;
    }
  }

  document.getElementById("btn-set-mode").addEventListener("click", () => {
    const mode = document.getElementById("mode-select").value;
    sendCommand({ action: "set_mode", mode });
  });

  document.getElementById("btn-rtl").addEventListener("click", () => sendCommand({ action: "rtl" }));
  document.getElementById("btn-land").addEventListener("click", () => sendCommand({ action: "land" }));

  // Apple-style slide-to-confirm for ARM/DISARM (fades text while dragging, snaps back)
  sliderArm.addEventListener("input", () => {
    armLabel.style.opacity = String(Math.max(0, 1 - Number(sliderArm.value) / 60));
  });

  sliderArm.addEventListener("change", () => {
    if (Number(sliderArm.value) >= 92) {
      sendCommand({ action: currentArmed ? "disarm" : "arm" });
    }
    sliderArm.value = 0;
    armLabel.style.opacity = "1";
  });

  document.getElementById("btn-takeoff").addEventListener("click", () => {
    const alt = Number(document.getElementById("takeoff-alt").value) || 5;
    sendCommand({ action: "takeoff", altitude_m: alt });
  });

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

  function updateRadioUI(radio) {
    if (!radio || !radio.present) {
      radioBox.className = "diag-box";
      document.getElementById("m-sik-rssi").textContent = "UDP / No SiK";
      document.getElementById("m-sik-snr").textContent = "-- dB · Buf --%";
      return;
    }
    const gnd = radio.rssi_dbm !== null ? `${radio.rssi_dbm} dBm` : "--";
    const air = radio.remrssi_dbm !== null ? `${radio.remrssi_dbm} dBm` : "--";
    const snr = radio.snr_db !== null ? `${radio.snr_db > 0 ? "+" : ""}${radio.snr_db} dB` : "-- dB";
    document.getElementById("m-sik-rssi").textContent = `${gnd} / ${air}`;
    document.getElementById("m-sik-snr").textContent = `${snr} · Buf ${radio.txbuf_pct}%`;

    const lowSnr = radio.snr_db !== null && radio.snr_db < 10;
    const lowBuf = radio.txbuf_pct < 30;
    radioBox.className = `diag-box ${lowSnr || lowBuf ? "warn" : "ok"}`;
  }

  // --- UI Updater ---
  function updateVehicleUI(v, recorder) {
    const stale = v.link_stale;
    const age = v.heartbeat_age_s;
    currentArmed = v.armed;

    // Header center: Flight timer + .tlog Recording status
    flightTimer.textContent = formatDuration(v.flight_time_s);
    if (recorder && recorder.recording && v.log_id) {
      flightLog.textContent = `● REC ${v.log_id} (${formatBytes(recorder.bytes_written)})`;
      flightLog.className = "flight-log rec";
    } else if (recorder && recorder.last_saved_file) {
      flightLog.textContent = `✓ SAVED ${recorder.last_saved_file} (${formatBytes(recorder.bytes_written)})`;
      flightLog.className = "flight-log saved";
    } else {
      flightLog.textContent = v.log_id ? `LOG: ${v.log_id}` : "LOG: STANDBY";
      flightLog.className = "flight-log";
    }
    flightCenter.classList.toggle("active", Boolean(v.armed));

    // Top pills
    if (stale) {
      pillLink.textContent = `LINK LOST (${age ?? "--"}s)`;
      pillLink.className = "pill danger";
    } else if (age !== null && age > 1.5) {
      pillLink.textContent = `LINK SLOW (${age.toFixed(1)}s)`;
      pillLink.className = "pill warn";
    } else {
      pillLink.textContent = "LINK OK";
      pillLink.className = "pill ok";
    }

    pillArmed.textContent = v.armed ? "ARMED" : "DISARMED";
    pillArmed.className = `pill ${v.armed ? "danger" : "ok"}`;
    armLabel.textContent = v.armed ? "Slide to DISARM" : "Slide to ARM";
    armTrack.classList.toggle("armed", v.armed);

    pillMode.textContent = v.mode;
    pillBat.textContent = `${v.battery.voltage_v.toFixed(2)} V | ${v.battery.remaining_pct}%`;
    pillBat.className = `pill ${v.battery.remaining_pct >= 0 && v.battery.remaining_pct < 25 ? "warn" : ""}`;

    pillGps.textContent = `GPS: Fix ${v.gps.fix_type} (${v.gps.satellites} sats)`;
    pillGps.className = `pill ${v.gps.fix_type >= 3 ? "ok" : "warn"}`;

    pillEkf.textContent = v.ekf.healthy ? "EKF: OK" : "EKF: WARN";
    pillEkf.className = `pill ${v.ekf.healthy ? "ok" : "danger"}`;

    // Vibration pill & left-panel diagnostics
    const vb = v.vibration || { vibe_x: 0, vibe_y: 0, vibe_z: 0, max_vibe: 0, clipping_total: 0, level: "ok" };
    pillVibe.textContent =
      vb.clipping_total > 0
        ? `VIBE: ${vb.max_vibe.toFixed(1)} m/s² (CLIP ${vb.clipping_total})`
        : `VIBE: ${vb.max_vibe.toFixed(1)} m/s²`;
    pillVibe.className = `pill ${vb.level}`;

    vibeBox.className = `diag-box ${vb.level}`;
    document.getElementById("m-vibe-xyz").textContent =
      `${vb.vibe_x.toFixed(1)} / ${vb.vibe_y.toFixed(1)} / ${vb.vibe_z.toFixed(1)} m/s²`;
    document.getElementById("m-vibe-clip").textContent = String(vb.clipping_total);

    // Telemetry grid
    telemGrid.classList.toggle("stale", stale);
    document.getElementById("m-alt").textContent = `${v.position.rel_alt_m.toFixed(1)} m`;
    document.getElementById("m-home").textContent =
      v.home_distance_m !== null && v.home_distance_m !== undefined
        ? `${v.home_distance_m.toFixed(1)} m`
        : "-- m";
    document.getElementById("m-spd").textContent = `${v.position.groundspeed_m_s.toFixed(1)} m/s`;
    document.getElementById("m-climb").textContent = `${v.position.climb_m_s.toFixed(1)} m/s`;
    document.getElementById("m-thr").textContent = `${v.position.throttle_pct ?? 0} %`;
    document.getElementById("m-hdg").textContent = `${Math.round(v.position.heading_deg)} °`;
    document.getElementById("m-curr").textContent = `${v.battery.current_a.toFixed(1)} A`;
    document.getElementById("m-loss").textContent = `${v.link.loss_pct.toFixed(1)} %`;

    // Checklist
    for (const [key, passed] of Object.entries(v.preflight)) {
      const li = document.querySelector(`#checklist li[data-key="${key}"]`);
      if (li) li.classList.toggle("pass", Boolean(passed));
    }

    // HUD
    const signalPct =
      v.link.packets_rx > 0 ? Math.max(0, Math.min(100, 100 - v.link.loss_pct)) : null;
    window.drawHud(hudCanvas, {
      rollDeg: v.attitude.roll_deg,
      pitchDeg: v.attitude.pitch_deg,
      headingDeg: v.position.heading_deg,
      linkStale: stale,
      signalPct,
    });

    // Map
    const { lat, lon, heading_deg: hdg } = v.position;
    if (Math.abs(lat) > 0.001 || Math.abs(lon) > 0.001) {
      lastLat = lat;
      lastLon = lon;
      droneMarker.setLatLng([lat, lon]);
      const svg = document.getElementById("drone-svg");
      if (svg) svg.style.transform = `rotate(${hdg}deg)`;
      document.getElementById("coord-readout").textContent = `Lat: ${lat.toFixed(6)}, Lon: ${lon.toFixed(6)}`;

      if (!userCenteredOnce) {
        map.setView([lat, lon], 17);
        userCenteredOnce = true;
      }
    }

    if (v.trail && v.trail.length > 0) {
      trailLine.setLatLngs(v.trail);
    }

    if (v.home) {
      homeMarker.setLatLng([v.home.lat, v.home.lon]);
      if (!homeAdded) {
        homeMarker.addTo(map);
        homeAdded = true;
      }
    }

    // STATUSTEXT console
    const wasAtBottom =
      statusConsole.scrollHeight - statusConsole.clientHeight <= statusConsole.scrollTop + 20;
    statusConsole.innerHTML = "";
    for (const m of v.status_messages) {
      const div = document.createElement("div");
      div.className = m.severity <= 3 ? "msg-err" : m.severity <= 4 ? "msg-warn" : "msg-info";
      div.textContent = `[sev=${m.severity}] ${m.text}`;
      statusConsole.appendChild(div);
    }
    if (wasAtBottom) {
      statusConsole.scrollTop = statusConsole.scrollHeight;
    }
  }

  // --- WebSocket Client with Auto-Reconnect ---
  function connectWs() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws`);

    ws.onopen = () => {
      wsDot.classList.add("online");
      connLabel.textContent = "WS CONNECTED";
    };

    ws.onmessage = (event) => {
      const snapshot = JSON.parse(event.data);
      connLabel.textContent = snapshot.connection;
      updateRadioUI(snapshot.radio);
      const v = snapshot.vehicles[String(activeSysid)];
      if (v) updateVehicleUI(v, snapshot.recorder);
    };

    ws.onclose = () => {
      wsDot.classList.remove("online");
      connLabel.textContent = "RECONNECTING...";
      setTimeout(connectWs, 1000);
    };
  }

  connectWs();
})();
