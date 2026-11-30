/**
 * Bench Calibrations & Motor Spin Test Controller (MVC Controller).
 */
import { postCalibrate, postMotorTest } from "../models/api.js";

export class BenchController {
  constructor({ store, benchView }) {
    this.store = store;
    this.benchView = benchView;

    this.benchView.bindHandlers({
      onCalibrate: (action) => this.runCalibration(action),
      onMotorTest: (motorIdx, thr, dur) => this.runMotorSpin(motorIdx, thr, dur),
    });
  }

  async runCalibration(action) {
    const sysid = this.store.state.activeSysid;
    this.benchView.setStatus(`Running ${action}...`);
    try {
      const { httpOk, data } = await postCalibrate(sysid, action);
      if (!httpOk) {
        this.benchView.setStatus(data.detail || "Calibration request rejected", "err");
        return;
      }
      this.benchView.setStatus(data.message || data.result_name, data.ok ? "ok" : "err");
    } catch (err) {
      this.benchView.setStatus(`Error: ${err.message}`, "err");
    }
  }

  async runMotorSpin(motorIdx, thr, dur) {
    const sysid = this.store.state.activeSysid;
    this.benchView.setStatus(`Spinning Motor ${motorIdx} at ${thr}% for ${dur}s...`);
    try {
      const { httpOk, data } = await postMotorTest(sysid, motorIdx, thr, dur);
      if (!httpOk) {
        this.benchView.setStatus(data.detail || "Motor test rejected", "err");
        return;
      }
      this.benchView.setStatus(data.message || data.result_name, data.ok ? "ok" : "err");
    } catch (err) {
      this.benchView.setStatus(`Error: ${err.message}`, "err");
    }
  }
}
