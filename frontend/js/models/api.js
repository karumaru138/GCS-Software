/**
 * Backend HTTP & WebSocket API Client (MVC Model transport layer).
 * Contains zero DOM references.
 */
export function openTelemetrySocket({ onOpen, onSnapshot, onClose }) {
  function connect() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws`);

    ws.onopen = () => onOpen?.();
    ws.onmessage = (event) => {
      try {
        onSnapshot?.(JSON.parse(event.data));
      } catch (err) {
        console.error("Invalid telemetry JSON:", err);
      }
    };
    ws.onclose = () => {
      onClose?.();
      setTimeout(connect, 1000);
    };
  }
  connect();
}

async function postJson(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  return { httpOk: res.ok, status: res.status, data };
}

export function postCommand(sysid, payload) {
  return postJson("/api/command", { sysid, ...payload });
}

export async function fetchPorts() {
  const res = await fetch("/api/ports");
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

export function postConnect(connection, baud) {
  return postJson("/api/connect", { connection, baud });
}

export async function fetchParams(sysid = 1) {
  const res = await fetch(`/api/params?sysid=${sysid}`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

export async function postRefreshParams(sysid = 1) {
  const res = await fetch(`/api/params/refresh?sysid=${sysid}`, { method: "POST" });
  return res.json();
}

export function postParamSet(sysid, name, value) {
  return postJson("/api/params/set", { sysid, name, value });
}

export function postCalibrate(sysid, action) {
  return postJson("/api/tools/calibrate", { sysid, action });
}

export function postMotorTest(sysid, motor_instance, throttle_pct, duration_s) {
  return postJson("/api/tools/motor-test", {
    sysid,
    motor_instance,
    throttle_pct,
    duration_s,
  });
}
