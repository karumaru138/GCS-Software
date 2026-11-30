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

export async function postCommand(sysid, payload) {
  const res = await fetch("/api/command", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sysid, ...payload }),
  });
  const data = await res.json();
  return { httpOk: res.ok, status: res.status, data };
}

export async function fetchPorts() {
  const res = await fetch("/api/ports");
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

export async function postConnect(connection, baud) {
  const res = await fetch("/api/connect", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ connection, baud }),
  });
  const data = await res.json();
  return { httpOk: res.ok, status: res.status, data };
}
