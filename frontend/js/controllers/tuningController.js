/**
 * Parameter & PID Tuning Controller (MVC Controller).
 * Coordinates PARAM_REQUEST_LIST polling and verified PARAM_SET writes.
 */
import { fetchParams, postParamSet, postRefreshParams } from "../models/api.js";

const ROLL_PITCH_PAIRS = {
  ATC_RAT_RLL_P: "ATC_RAT_PIT_P",
  ATC_RAT_RLL_I: "ATC_RAT_PIT_I",
  ATC_RAT_RLL_D: "ATC_RAT_PIT_D",
  ATC_RAT_RLL_FLTD: "ATC_RAT_PIT_FLTD",
  ATC_RAT_PIT_P: "ATC_RAT_RLL_P",
  ATC_RAT_PIT_I: "ATC_RAT_RLL_I",
  ATC_RAT_PIT_D: "ATC_RAT_RLL_D",
  ATC_RAT_PIT_FLTD: "ATC_RAT_RLL_FLTD",
  ATC_ANG_RLL_P: "ATC_ANG_PIT_P",
  ATC_ANG_PIT_P: "ATC_ANG_RLL_P",
};

export class TuningController {
  constructor({ store, tuningView }) {
    this.store = store;
    this.tuningView = tuningView;
    this._pollTimer = null;

    this.tuningView.bindHandlers({
      onRefresh: () => this.startDownload(),
      onWriteParam: (name, value, fromQuickCard) =>
        this.writeParameter(name, value, fromQuickCard),
    });
  }

  async onTabActivated() {
    await this.pullOnce();
  }

  async pullOnce() {
    try {
      const snap = await fetchParams(this.store.state.activeSysid);
      this.tuningView.renderParamsSnapshot(snap);
      return snap;
    } catch (err) {
      this.tuningView.setStatus(`Failed reading parameter cache: ${err.message}`, "err");
      return null;
    }
  }

  async startDownload() {
    const sysid = this.store.state.activeSysid;
    this.tuningView.setStatus("Requesting full parameter table from flight controller...");
    try {
      const res = await postRefreshParams(sysid);
      if (!res.ok) {
        this.tuningView.setStatus("MAVLink link is not open.", "err");
        return;
      }
    } catch (err) {
      this.tuningView.setStatus(`Refresh error: ${err.message}`, "err");
      return;
    }

    // Poll progress for up to 12 seconds as PARAM_VALUE packets stream in
    if (this._pollTimer) clearInterval(this._pollTimer);
    let ticks = 0;
    this._pollTimer = setInterval(async () => {
      ticks += 1;
      const snap = await this.pullOnce();
      if (!snap) return;
      if (snap.total > 0 && snap.downloaded >= snap.total) {
        clearInterval(this._pollTimer);
        this._pollTimer = null;
        this.tuningView.setStatus(`All ${snap.downloaded} parameters downloaded.`, "ok");
      } else if (ticks >= 24) {
        clearInterval(this._pollTimer);
        this._pollTimer = null;
        this.tuningView.setStatus(
          `Downloaded ${snap.downloaded} / ${snap.total || "?"} parameters (click Refresh to retry missing).`
        );
      } else {
        this.tuningView.setStatus(
          `Downloading parameters... ${snap.downloaded} / ${snap.total || "?"}`
        );
      }
    }, 500);
  }

  async writeParameter(name, value, fromQuickCard = false) {
    const sysid = this.store.state.activeSysid;
    const targets = [name];
    if (fromQuickCard && this.tuningView.isRollPitchLocked() && ROLL_PITCH_PAIRS[name]) {
      targets.push(ROLL_PITCH_PAIRS[name]);
    }

    this.tuningView.setStatus(`Writing ${targets.join(" & ")} = ${value}...`);
    const results = [];
    for (const targetName of targets) {
      const { httpOk, data } = await postParamSet(sysid, targetName, value);
      if (!httpOk || !data.ok) {
        this.tuningView.setStatus(data.message || data.detail || `Failed setting ${targetName}`, "err");
        return;
      }
      results.push(data.message);
    }

    await this.pullOnce();
    this.tuningView.setStatus(`Verified by FC: ${results.join(" | ")}`, "ok");
  }
}
