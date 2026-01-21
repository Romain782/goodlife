
// src/app.js
const BRAND_YELLOW = "#F3C21B";

let map, infoWindow;
let tourRaf = 0;

window.initMap = async function initMap() {
  const data = await loadJSON("./src/data/pois.json");

  // Map element
  const mapEl = document.getElementById("gmap");
  const mapId = window.__GOODLIFE_MAP_ID__ || "DEMO_MAP_ID";
  mapEl.setAttribute("map-id", mapId);

  // innerMap access pattern is used in Google sample code 【19-2afaca】
  map = mapEl.innerMap;

  const center = data?.campus?.center || { lat: 48.82722, lng: 2.26361 };

  // Vector camera (tilt/heading). Vector maps are enabled via mapId 【12-afebfd】【11-92dec2】
  map.moveCamera({ center, zoom: 18, heading: 25, tilt: 55 });

  infoWindow = new google.maps.InfoWindow({ content: "—" }); // InfoWindow usage is standard; opens on map 【16-880b7f】

  // UI tabs
  renderTabs(data);

  // Highlight building outline (yellow) with polylines 【13-5d5dc6】
  drawBuildingOutline(data.buildingGeoJson);

  // Rings (5/10/15). Circles sample exists 【17-83e8cc】
  drawTimeRings(center);

  // Static POIs (restaurants / sports / hotels)
  await addCategoryPois(data, { computeWalkingTime: true });

  // Dynamic "services" via Places Nearby Search 【19-2afaca】【23-dfe9af】
  await autoFindServices(data, center);

  bindUI(center);
};

function bindUI(center) {
  document.getElementById("btnHome")?.addEventListener("click", () => {
    stopTour();
    map.moveCamera({ center, zoom: 18, heading: 25, tilt: 55 });
  });

  document.getElementById("btnTour")?.addEventListener("click", () => {
    startTour();
  });
}

function startTour() {
  stopTour();
  const degPerSec = 18;
  const t0 = performance.now();

  function anim(t) {
    const heading = ((t - t0) / 1000) * degPerSec;
    map.moveCamera({ heading });
    tourRaf = requestAnimationFrame(anim);
  }
  tourRaf = requestAnimationFrame(anim);
}

function stopTour() {
  if (tourRaf) cancelAnimationFrame(tourRaf);
  tourRaf = 0;
}

function drawBuildingOutline(geojson) {
  const features = geojson?.features || [];
  for (const f of features) {
    if (f?.geometry?.type !== "LineString") continue;
    const coords = f.geometry.coordinates || [];
    const path = coords.map(([lng, lat]) => ({ lat, lng }));

    // Simple polyline sample uses google.maps.Polyline with strokeColor/Weight 【13-5d5dc6】
    new google.maps.Polyline({
      path,
      geodesic: true,
      strokeColor: BRAND_YELLOW,
      strokeOpacity: 0.98,
      strokeWeight: 6,
      map
    });
  }
}

function drawTimeRings(center) {
  // Visual rings; Circle overlay example exists 【17-83e8cc】
  // These are approximate radii; walking-time exactness is computed per POI with Distance Matrix when enabled.
  const rings = [
    { meters: 450, opacity: 0.18 },
    { meters: 900, opacity: 0.12 },
    { meters: 1350, opacity: 0.08 }
  ];

  for (const r of rings) {
    new google.maps.Circle({
      map,
      center,
      radius: r.meters,
      strokeColor: BRAND_YELLOW,
      strokeOpacity: 0.55,
      strokeWeight: 2,
      fillColor: BRAND_YELLOW,
      fillOpacity: r.opacity
    });
  }
}

async function addCategoryPois(data, opts = {}) {
  const center = data?.campus?.center || { lat: 48.82722, lng: 2.26361 };
  const categories = data?.categories || [];

  for (const cat of categories) {
    if (!cat.items) continue;
    for (const it of cat.items) {
      if (!Array.isArray(it.lngLat) || it.lngLat.length !== 2) continue;
      const [lng, lat] = it.lngLat;
      const pos = { lat, lng };

      // Create premium pin (HTML content). Advanced markers library is loaded via loader (marker lib) 【14-af7350】
      const marker = new google.maps.marker.AdvancedMarkerElement({
        map,
        position: pos,
        title: it.name || cat.label || "POI",
        content: makePinSVG(cat.id)
      });

      marker.addListener("click", async () => {
        const minutes = opts.computeWalkingTime ? await walkingMinutes(center, pos) : null;
        const meta = [
          cat.label,
          minutes ? `${minutes} min à pied` : null
        ].filter(Boolean).join(" • ");

        const link = it.website || "";

        infoWindow.setContent(`
          <div style="font-family:Segoe UI,system-ui; min-width:240px;">
            <div style="font-weight:900; margin-bottom:6px;">${escapeHTML(it.name || "Point d’intérêt")}</div>
            <div style="opacity:.75; font-size:12px; margin-bottom:10px;">${escapeHTML(meta || "")}</div>
            ${link ? `<a href="${escapeHTML(link)}" target="_blank" rel="noopener">Ouvrir</a>` : `<span style="opacity:.6; font-size:12px;">Lien à compléter</span>`}
          </div>
        `);
        infoWindow.open({ map, anchor: marker });

        setInfo(it.name || "POI", meta || "—");
      });
    }
  }
}

async function autoFindServices(data, center) {
  const services = (data?.categories || []).find(c => c.id === "services");
  if (!services?.autoFind?.enabled) return;

  // Use Places library nearby search sample concepts 【19-2afaca】【23-dfe9af】
  const radius = services.autoFind.radiusMeters || 1200;
  const queries = services.autoFind.queries || [];

  const { Place } = await google.maps.importLibrary("places");

  for (const q of queries) {
    const req = {
      fields: ["displayName", "location", "formattedAddress", "googleMapsURI"],
      locationRestriction: { center, radius },
      includedPrimaryTypes: [q.primaryType]
    };

    // Newer Places patterns exist; docs show Nearby Search (New) request model 【23-dfe9af】
    // In JS sample, searchNearby is used to populate map with markers 【19-2afaca】
    const res = await Place.searchNearby(req);
    const places = res?.places || [];
    if (!places.length) continue;

    // Take top 2 for each service type (keeps design clean)
    for (const p of places.slice(0, 2)) {
      const loc = p.location;
      if (!loc) continue;

      const pos = { lat: loc.lat(), lng: loc.lng() };

      const marker = new google.maps.marker.AdvancedMarkerElement({
        map,
        position: pos,
        title: p.displayName || q.label,
        content: makePinSVG("services")
      });

      marker.addListener("click", async () => {
        const minutes = await walkingMinutes(center, pos);
        const meta = [q.label, minutes ? `${minutes} min à pied` : null].filter(Boolean).join(" • ");
        const uri = p.googleMapsURI || "";

        infoWindow.setContent(`
          <div style="font-family:Segoe UI,system-ui; min-width:240px;">
