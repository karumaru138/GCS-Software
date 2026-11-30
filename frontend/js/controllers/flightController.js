/**
 * Flight Command Controller (MVC Controller).
 * Dispatches user actions from `FlightView` to `api.js` and updates ACK state.
 */
import { postCommand } from "../models/api.js";

export class FlightController {
  constructor({ store, flightView }) {
    this.store = store;
    this.flightView = flightView;

    this.flightView.bindCommandHandlers({
      onSetMode: (mode) => this.execute({ action: "set_mode", mode }),
      onRtl: () => this.execute({ action: "rtl" }),
      onLand: () => this.execute({ action: "land" }),
      onArmToggle: () => {
        const vehicle = this.store.getActiveVehicle();
        const isArmed = Boolean(vehicle?.armed);
        this.execute({ action: isArmed ? "disarm" : "arm" });
      },
      onTakeoff: (altitude_m) => this.execute({ action: "takeoff", altitude_m }),
    });
  }

  async execute(payload) {
    const sysid = this.store.state.activeSysid;
    this.flightView.setAckStatus(`Sending ${payload.action}...`);
    try {
      const { httpOk, status, data } = await postCommand(sysid, payload);
      if (!httpOk) {
        this.flightView.setAckStatus(`HTTP ${status}: ${data.detail || "Rejected"}`, "err");
        return;
      }
      this.flightView.setAckStatus(data.message || data.result_name, data.ok ? "ok" : "err");
    } catch (err) {
      this.flightView.setAckStatus(`Network error: ${err.message}`, "err");
    }
  }
}
