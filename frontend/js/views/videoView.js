/**
 * Multi-Window Workspace & Camera Stream View (MVC View).
 */
function initCameraCard(containerEl, camId, defaultUrl) {
  const storageKey = `atlas_cam_url_${camId}`;
  const videoEl = containerEl.querySelector("video");
  const imgEl = containerEl.querySelector("img.cam-mjpeg");
  const canvasEl = containerEl.querySelector("canvas.cam-test");
  const noSignalEl = containerEl.querySelector(".cam-nosignal");
  const statusEl = containerEl.querySelector(".cam-status");
  const urlInput = containerEl.querySelector(".cam-url");

  urlInput.value = localStorage.getItem(storageKey) || defaultUrl;

  let pc = null;
  let testAnim = null;

  function setStatus(text, stateClass = "") {
    statusEl.textContent = text;
    statusEl.className = `cam-status ${stateClass}`;
  }

  function showNoSignal(visible) {
    if (noSignalEl) {
      noSignalEl.style.display = visible ? "flex" : "none";
    }
  }

  function hideAll() {
    videoEl.style.display = "none";
    imgEl.style.display = "none";
    canvasEl.style.display = "none";
  }

  function stop() {
    if (pc) {
      pc.close();
      pc = null;
    }
    videoEl.srcObject = null;
    imgEl.src = "";
    if (testAnim) {
      cancelAnimationFrame(testAnim);
      testAnim = null;
    }
    hideAll();
    showNoSignal(true);
    setStatus("OFFLINE");
  }

  async function connectWhep(url) {
    setStatus("CONNECTING...", "warn");
    pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    pc.addTransceiver("video", { direction: "recvonly" });
    pc.addTransceiver("audio", { direction: "recvonly" });

    pc.ontrack = (ev) => {
      if (ev.track.kind === "video") {
        hideAll();
        showNoSignal(false);
        videoEl.style.display = "block";
        videoEl.srcObject = ev.streams[0];
        setStatus("LIVE (WebRTC)", "ok");
      }
    };

    pc.onconnectionstatechange = () => {
      if (!pc) return;
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        hideAll();
        showNoSignal(true);
        setStatus("DISCONNECTED", "danger");
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/sdp" },
      body: offer.sdp,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const answerSdp = await res.text();
    await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
  }

  function connect() {
    stop();
    const url = urlInput.value.trim();
    if (!url) {
      setStatus("NO URL", "warn");
      return;
    }
    localStorage.setItem(storageKey, url);

    if (url.toLowerCase().includes("whep")) {
      connectWhep(url).catch((err) => {
        stop();
        setStatus(`ERR: ${err.message}`, "danger");
      });
    } else {
      hideAll();
      imgEl.onload = () => {
        showNoSignal(false);
        imgEl.style.display = "block";
        setStatus("LIVE (MJPEG)", "ok");
      };
      imgEl.onerror = () => {
        hideAll();
        showNoSignal(true);
        setStatus("STREAM ERROR", "danger");
      };
      imgEl.src = url;
      setStatus("CONNECTING...", "warn");
    }
  }

  function startTestPattern() {
    stop();
    hideAll();
    showNoSignal(false);
    canvasEl.style.display = "block";
    setStatus("TEST PATTERN", "ok");

    const ctx = canvasEl.getContext("2d");
    let frame = 0;
    function draw() {
      const w = canvasEl.width;
      const h = canvasEl.height;
      ctx.fillStyle = "#0b1017";
      ctx.fillRect(0, 0, w, h);

      const y = (frame * 1.5) % h;
      ctx.strokeStyle = "rgba(61, 157, 179, 0.25)";
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();

      ctx.strokeStyle = "#4cc38a";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 24, 0, Math.PI * 2);
      ctx.moveTo(w / 2 - 36, h / 2);
      ctx.lineTo(w / 2 + 36, h / 2);
      ctx.moveTo(w / 2, h / 2 - 36);
      ctx.lineTo(w / 2, h / 2 + 36);
      ctx.stroke();

      ctx.fillStyle = "#e3e6ea";
      ctx.font = "bold 12px Consolas, monospace";
      ctx.fillText(`RPi ${camId.toUpperCase()} — SIMULATED FEED`, 14, 24);
      ctx.fillStyle = "#7d8590";
      ctx.font = "11px Consolas, monospace";
      ctx.fillText(`FRAME ${frame}`, 14, 42);

      frame += 1;
      testAnim = requestAnimationFrame(draw);
    }
    draw();
  }

  containerEl.querySelector(".btn-cam-connect").addEventListener("click", connect);
  containerEl.querySelector(".btn-cam-stop").addEventListener("click", stop);
  containerEl.querySelector(".btn-cam-test").addEventListener("click", startTestPattern);
}

export class VideoWorkspaceView {
  constructor({ onLayoutChanged }) {
    this.windowGrid = document.getElementById("window-grid");
    this.layoutBtns = document.querySelectorAll(".layout-btn");
    this.onLayoutChanged = onLayoutChanged;

    this.layoutBtns.forEach((btn) => {
      btn.addEventListener("click", () => this.setLayout(btn.dataset.layout));
    });

    document.querySelectorAll(".btn-make-primary").forEach((btn) => {
      btn.addEventListener("click", () => {
        const card = btn.closest(".win-card");
        if (!card) return;
        document.querySelectorAll(".win-card").forEach((c) => c.classList.remove("primary"));
        card.classList.add("primary");
        this.windowGrid.prepend(card);
        this.onLayoutChanged?.();
      });
    });

    document.querySelectorAll(".cam-card").forEach((card) => {
      initCameraCard(card, card.dataset.camId, card.dataset.defaultUrl);
    });

    const savedLayout = localStorage.getItem("atlas_center_layout") || "2";
    this.setLayout(savedLayout);
  }

  setLayout(layoutName) {
    this.windowGrid.className = `window-grid layout-${layoutName}`;
    this.layoutBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.layout === layoutName);
    });
    localStorage.setItem("atlas_center_layout", layoutName);
    this.onLayoutChanged?.();
  }
}
