/**
 * Simple Canvas Artificial Horizon (Attitude Indicator).
 * Expects rollDeg, pitchDeg, headingDeg, armed, linkStale.
 */
window.drawHud = function drawHud(canvas, data) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;

  const rollRad = (data.rollDeg || 0) * (Math.PI / 180);
  const pitchPx = (data.pitchDeg || 0) * 2.2; // 2.2 px per degree

  ctx.clearRect(0, 0, w, h);

  // Rotate & translate sky/ground layer
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-rollRad);

  // Sky
  ctx.fillStyle = data.linkStale ? "#22272e" : "#1c4b82";
  ctx.fillRect(-w, -h * 2 + pitchPx, w * 2, h * 2);

  // Ground
  ctx.fillStyle = data.linkStale ? "#161b22" : "#5c3d24";
  ctx.fillRect(-w, pitchPx, w * 2, h * 2);

  // Horizon line
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-w, pitchPx);
  ctx.lineTo(w, pitchPx);
  ctx.stroke();

  // Pitch ladder (-20, -10, +10, +20 deg)
  ctx.strokeStyle = "rgba(255,255,255,0.65)";
  ctx.fillStyle = "#ffffff";
  ctx.font = "11px Consolas, monospace";
  ctx.lineWidth = 1.2;
  for (const deg of [-20, -10, 10, 20]) {
    const y = pitchPx - deg * 2.2;
    ctx.beginPath();
    ctx.moveTo(-28, y);
    ctx.lineTo(28, y);
    ctx.stroke();
    ctx.fillText(`${deg > 0 ? "+" : ""}${deg}`, 34, y + 4);
  }
  ctx.restore();

  // Fixed aircraft reticle in center
  ctx.strokeStyle = "#f0c808";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx - 32, cy);
  ctx.lineTo(cx - 10, cy);
  ctx.lineTo(cx - 10, cy + 7);
  ctx.moveTo(cx + 32, cy);
  ctx.lineTo(cx + 10, cy);
  ctx.lineTo(cx + 10, cy + 7);
  ctx.stroke();

  ctx.fillStyle = "#f0c808";
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fill();

  // Heading & status overlay
  ctx.fillStyle = "rgba(13, 17, 23, 0.72)";
  ctx.fillRect(cx - 34, 8, 68, 22);
  ctx.fillStyle = "#e6edf3";
  ctx.font = "bold 12px Consolas, monospace";
  ctx.textAlign = "center";
  ctx.fillText(`HDG ${Math.round(data.headingDeg || 0).toString().padStart(3, "0")}°`, cx, 23);

  // Telemetry signal % in top-right corner
  const sig = data.signalPct;
  const sigText = data.linkStale || sig === null || sig === undefined ? "SIG --%" : `SIG ${Math.round(sig)}%`;
  const sigColor =
    data.linkStale || sig === null || sig === undefined
      ? "#ff7b72"
      : sig >= 95
        ? "#56d364"
        : sig >= 80
          ? "#e3b341"
          : "#ff7b72";

  ctx.fillStyle = "rgba(13, 17, 23, 0.78)";
  ctx.fillRect(w - 72, 8, 64, 22);
  ctx.fillStyle = sigColor;
  ctx.font = "bold 11px Consolas, monospace";
  ctx.textAlign = "right";
  ctx.fillText(sigText, w - 12, 23);
  ctx.textAlign = "center";

  if (data.linkStale) {
    ctx.fillStyle = "rgba(248, 81, 73, 0.85)";
    ctx.fillRect(0, cy - 16, w, 32);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 14px Segoe UI, sans-serif";
    ctx.fillText("LINK LOST / STALE", cx, cy + 5);
  }
};
