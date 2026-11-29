/**
 * Lightweight camera feed manager supporting:
 *   - MediaMTX WebRTC (WHEP) URLs (e.g. http://127.0.0.1:8889/cam1/whep)
 *   - MJPEG / HTTP image streams (e.g. http://192.168.1.50:8080/stream.mjpg)
 */
window.createCameraFeed = function createCameraFeed(containerEl, camId, defaultUrl) {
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

    // Treat /whep URLs as WebRTC, otherwise fall back to MJPEG <img>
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

      // Moving horizon/grid line
      const y = ((frame * 1.5) % h);
      ctx.strokeStyle = "rgba(56, 139, 253, 0.25)";
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();

      // Center reticle
      ctx.strokeStyle = "#56d364";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 24, 0, Math.PI * 2);
      ctx.moveTo(w / 2 - 36, h / 2);
      ctx.lineTo(w / 2 + 36, h / 2);
      ctx.moveTo(w / 2, h / 2 - 36);
      ctx.lineTo(w / 2, h / 2 + 36);
      ctx.stroke();

      ctx.fillStyle = "#e6edf3";
      ctx.font = "bold 13px Consolas, monospace";
      ctx.fillText(`RPi ${camId.toUpperCase()} — SIMULATED FEED`, 14, 24);
      ctx.fillStyle = "#8b949e";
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

  return { connect, stop, startTestPattern };
};
