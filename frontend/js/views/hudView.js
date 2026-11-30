/**
 * Aerospace Artificial Horizon Canvas View (MVC View).
 */
export function renderHud(canvas, data) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;

  const rollRad = (data.rollDeg || 0) * (Math.PI / 180);
  const pitchPx = (data.pitchDeg || 0) * 2.2;

  ctx.clearRect(0, 0, w, h);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-rollRad);

  ctx.fillStyle = data.linkStale ? "#1a1d21" : "#1b3346";
  ctx.fillRect(-w, -h * 2 + pitchPx, w * 2, h * 2);

  ctx.fillStyle = data.linkStale ? "#121417" : "#382c23";
  ctx.fillRect(-w, pitchPx, w * 2, h * 2);

  ctx.strokeStyle = "rgba(227, 230, 234, 0.85)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-w, pitchPx);
  ctx.lineTo(w, pitchPx);
  ctx.stroke();

  ctx.strokeStyle = "rgba(227, 230, 234, 0.5)";
  ctx.fillStyle = "rgba(227, 230, 234, 0.78)";
  ctx.font = "10px Consolas, monospace";
  ctx.lineWidth = 1;
  for (const deg of [-20, -10, 10, 20]) {
    const y = pitchPx - deg * 2.2;
    const halfSpan = Math.abs(deg) === 20 ? 26 : 18;
    ctx.beginPath();
    ctx.moveTo(-halfSpan, y);
    ctx.lineTo(halfSpan, y);
    ctx.stroke();
    ctx.fillText(`${deg > 0 ? "+" : ""}${deg}`, halfSpan + 6, y + 3);
  }
  ctx.restore();

  ctx.strokeStyle = "#5bc0d4";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 30, cy);
  ctx.lineTo(cx - 9, cy);
  ctx.lineTo(cx - 9, cy + 6);
  ctx.moveTo(cx + 30, cy);
  ctx.lineTo(cx + 9, cy);
  ctx.lineTo(cx + 9, cy + 6);
  ctx.stroke();

  ctx.fillStyle = "#e3e6ea";
  ctx.fillRect(cx - 2, cy - 2, 4, 4);

  ctx.fillStyle = "rgba(11, 12, 14, 0.82)";
  ctx.fillRect(cx - 34, 7, 68, 20);
  ctx.strokeStyle = "#2a2e35";
  ctx.lineWidth = 1;
  ctx.strokeRect(cx - 34, 7, 68, 20);
  ctx.fillStyle = "#e3e6ea";
  ctx.font = "bold 11px Consolas, monospace";
  ctx.textAlign = "center";
  ctx.fillText(`HDG ${Math.round(data.headingDeg || 0).toString().padStart(3, "0")}°`, cx, 21);

  const sig = data.signalPct;
  const sigText =
    data.linkStale || sig === null || sig === undefined ? "SIG --%" : `SIG ${Math.round(sig)}%`;
  const sigColor =
    data.linkStale || sig === null || sig === undefined
      ? "#ed6a6b"
      : sig >= 95
        ? "#4cc38a"
        : sig >= 80
          ? "#e8b04f"
          : "#ed6a6b";

  ctx.fillStyle = "rgba(11, 12, 14, 0.82)";
  ctx.fillRect(w - 72, 7, 65, 20);
  ctx.strokeRect(w - 72, 7, 65, 20);
  ctx.fillStyle = sigColor;
  ctx.font = "bold 10.5px Consolas, monospace";
  ctx.textAlign = "right";
  ctx.fillText(sigText, w - 12, 21);
  ctx.textAlign = "center";

  if (data.linkStale) {
    ctx.fillStyle = "rgba(207, 70, 71, 0.88)";
    ctx.fillRect(0, cy - 14, w, 28);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 12px Consolas, monospace";
    ctx.fillText("LINK LOST / STALE", cx, cy + 4);
  }
}
