/**
 * Satellite / Street Leaflet Map View (MVC View).
 */
export class MapView {
  constructor() {
    this.userCenteredOnce = false;
    this.lastLat = null;
    this.lastLon = null;
    this.homeAdded = false;
    this.coordReadout = document.getElementById("coord-readout");

    const satelliteLayer = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, attribution: "Tiles &copy; Esri" }
    );
    const streetLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 20,
      attribution: "&copy; OpenStreetMap",
    });

    this.map = L.map("map", {
      center: [41.3874, 2.1686],
      zoom: 16,
      layers: [satelliteLayer],
    });

    L.control
      .layers({ Satellite: satelliteLayer, Street: streetLayer }, null, { position: "topright" })
      .addTo(this.map);

    const droneIcon = L.divIcon({
      className: "drone-icon",
      html: `<svg id="drone-svg" width="32" height="32" viewBox="0 0 32 32">
               <polygon points="16,2 26,28 16,22 6,28" fill="#3d9db3" stroke="#e3e6ea" stroke-width="1.8"/>
             </svg>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });

    this.droneMarker = L.marker([41.3874, 2.1686], { icon: droneIcon }).addTo(this.map);
    this.homeMarker = L.circleMarker([0, 0], { radius: 6, color: "#2ca568", fillOpacity: 0.9 });
    this.trailLine = L.polyline([], { color: "#3d9db3", weight: 2.5, opacity: 0.85 }).addTo(
      this.map
    );

    document.getElementById("btn-center").addEventListener("click", () => this.centerOnDrone());
  }

  centerOnDrone() {
    if (this.lastLat !== null && this.lastLon !== null) {
      this.map.setView([this.lastLat, this.lastLon], this.map.getZoom());
    }
  }

  invalidateSize() {
    requestAnimationFrame(() => this.map.invalidateSize());
  }

  resetSession() {
    this.userCenteredOnce = false;
    this.trailLine.setLatLngs([]);
  }

  render(vehicle) {
    if (!vehicle) return;
    const { lat, lon, heading_deg: hdg } = vehicle.position;

    if (Math.abs(lat) > 0.001 || Math.abs(lon) > 0.001) {
      this.lastLat = lat;
      this.lastLon = lon;
      this.droneMarker.setLatLng([lat, lon]);
      const svg = document.getElementById("drone-svg");
      if (svg) svg.style.transform = `rotate(${hdg}deg)`;
      this.coordReadout.textContent = `Lat: ${lat.toFixed(6)}, Lon: ${lon.toFixed(6)}`;

      if (!this.userCenteredOnce) {
        this.map.setView([lat, lon], 17);
        this.userCenteredOnce = true;
      }
    }

    if (vehicle.trail && vehicle.trail.length > 0) {
      this.trailLine.setLatLngs(vehicle.trail);
    }

    if (vehicle.home) {
      this.homeMarker.setLatLng([vehicle.home.lat, vehicle.home.lon]);
      if (!this.homeAdded) {
        this.homeMarker.addTo(this.map);
        this.homeAdded = true;
      }
    }
  }
}
