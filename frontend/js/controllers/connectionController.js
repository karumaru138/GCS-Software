/**
 * Connection & WebSocket Lifecycle Controller (MVC Controller).
 * Connects `api.js` <-> `TelemetryStore` <-> `HeaderView` + `MapView`.
 */
import { fetchPorts, openTelemetrySocket, postConnect } from "../models/api.js";

export class ConnectionController {
  constructor({ store, headerView, mapView }) {
    this.store = store;
    this.headerView = headerView;
    this.mapView = mapView;

    this.headerView.bindConnectionHandlers({
      onOpenMenu: () => this.scanPorts(),
      onScanPorts: () => this.scanPorts(),
      onConnect: (connection, baud) => this.applyConnection(connection, baud),
    });

    openTelemetrySocket({
      onOpen: () => this.store.setWsOnline(true),
      onSnapshot: (snapshot) => this.store.setSnapshot(snapshot),
      onClose: () => this.store.setWsOnline(false),
    });
  }

  async scanPorts() {
    this.headerView.setConnMessage("Scanning ports...");
    try {
      const data = await fetchPorts();
      this.headerView.renderPortOptions(data);
      const count = (data.serial_ports || []).length;
      this.headerView.setConnMessage(`${count} serial port(s) found.`);
    } catch (err) {
      this.headerView.setConnMessage(`Scan failed: ${err.message}`, "err");
    }
  }

  async applyConnection(connection, baud) {
    this.headerView.setConnMessage(`Connecting to ${connection}...`);
    try {
      const { httpOk, data } = await postConnect(connection, baud);
      if (!httpOk) {
        this.headerView.setConnMessage(data.detail || "Connection failed", "err");
        return;
      }
      this.mapView.resetSession();
      this.headerView.setConnMessage(`Active: ${data.connection}`, "ok");
      this.headerView.closePopoverSoon();
    } catch (err) {
      this.headerView.setConnMessage(`Error: ${err.message}`, "err");
    }
  }
}
