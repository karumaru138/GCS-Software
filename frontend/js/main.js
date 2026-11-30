/**
 * ATLAS GCS Frontend Bootstrapper (wires MVC Models, Views & Controllers).
 */
import { BenchController } from "./controllers/benchController.js";
import { ConnectionController } from "./controllers/connectionController.js";
import { FlightController } from "./controllers/flightController.js";
import { TuningController } from "./controllers/tuningController.js";
import { TelemetryStore } from "./models/store.js";
import { BenchView } from "./views/benchView.js";
import { FlightView } from "./views/flightView.js";
import { HeaderView } from "./views/headerView.js";
import { MapView } from "./views/mapView.js";
import { MotorsView } from "./views/motorsView.js";
import { TuningView } from "./views/tuningView.js";
import { VideoWorkspaceView } from "./views/videoView.js";

const store = new TelemetryStore(1);

const headerView = new HeaderView();
const mapView = new MapView();
const flightView = new FlightView();
const motorsView = new MotorsView();
const tuningView = new TuningView();
const benchView = new BenchView();

new VideoWorkspaceView({
  onLayoutChanged: () => mapView.invalidateSize(),
});

store.subscribe((state, activeVehicle) => {
  headerView.render(state, activeVehicle);
  flightView.render(state, activeVehicle);
  motorsView.render(activeVehicle);
  mapView.render(activeVehicle);
  benchView.render(activeVehicle);
});

new ConnectionController({ store, headerView, mapView });
new FlightController({ store, flightView });
const tuningController = new TuningController({ store, tuningView });
new BenchController({ store, benchView });

// Top Navigation Tab Switcher
const tabPages = {
  flight: document.getElementById("tab-flight"),
  tuning: document.getElementById("tab-tuning"),
  bench: document.getElementById("tab-bench"),
};

document.querySelectorAll(".nav-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;
    document.querySelectorAll(".nav-tab").forEach((b) => {
      b.classList.toggle("active", b === btn);
    });
    for (const [name, el] of Object.entries(tabPages)) {
      el.hidden = name !== target;
    }

    // Safety: re-lock motor spin buttons whenever leaving the Bench tab
    if (target !== "bench") {
      benchView.lockMotors();
    }
    if (target === "flight") {
      mapView.invalidateSize();
    } else if (target === "tuning") {
      tuningController.onTabActivated();
    }
  });
});
