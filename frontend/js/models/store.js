/**
 * Central Observable Frontend State Store (MVC Model).
 * Holds latest backend snapshot and notifies subscribed Views on change.
 */
export class TelemetryStore {
  constructor(defaultSysid = 1) {
    this.state = {
      activeSysid: defaultSysid,
      wsOnline: false,
      connection: "CONNECTING...",
      baud: 57600,
      radio: null,
      recorder: null,
      vehicles: {},
    };
    this._listeners = new Set();
  }

  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  getActiveVehicle() {
    return this.state.vehicles[String(this.state.activeSysid)] || null;
  }

  setWsOnline(online) {
    this.state.wsOnline = online;
    if (!online) {
      this.state.connection = "RECONNECTING...";
    }
    this._emit();
  }

  setSnapshot(snapshot) {
    this.state.connection = snapshot.connection;
    this.state.baud = snapshot.baud ?? this.state.baud;
    this.state.radio = snapshot.radio || null;
    this.state.recorder = snapshot.recorder || null;
    this.state.vehicles = snapshot.vehicles || {};
    this._emit();
  }

  _emit() {
    for (const fn of this._listeners) {
      fn(this.state, this.getActiveVehicle());
    }
  }
}
