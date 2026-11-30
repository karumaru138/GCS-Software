/**
 * ATLAS GCS Frontend Bootstrapper (wires MVC Models, Views & Controllers).
 */
import { ConnectionController } from "./controllers/connectionController.js";
import { FlightController } from "./controllers/flightController.js";
import { TelemetryStore } from "./models/store.js";
import { FlightView } from "./views/flightView.js";
import { HeaderView } from "./views/headerView.js";
import { MapView } from "./views/mapView.js";
import { VideoWorkspaceView } from "./views/videoView.js";

const store = new TelemetryStore(1);

const headerView = new HeaderView();
const mapView = new MapView();
const flightView = new FlightView();
new VideoWorkspaceView({
  onLayoutChanged: () => mapView.invalidateSize(),
});

store.subscribe((state, activeVehicle) => {
  headerView.render(state, activeVehicle);
  flightView.render(state, activeVehicle);
  mapView.render(activeVehicle);
});

new ConnectionController({ store, headerView, mapView });
new FlightController({ store, flightView });
