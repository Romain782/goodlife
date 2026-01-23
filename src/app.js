
// src/app.js
const BRAND_YELLOW = "#F3C21B";

// thèmes (emoji + couleur)
const THEMES = {
  restaurants: { emoji: "🍽️", colorVar: "--resto", label: "Restaurants" },
  hotels:      { emoji: "🏨", colorVar: "--hotel", label: "Hôtels" },
  sports:      { emoji: "🌳", colorVar: "--sport", label: "Sport & espaces verts" },
  services:    { emoji: "🛍️", colorVar: "--svc", label: "Commerces & services" }
};

let map, infoWindow;
let orbitRaf = 0;

const circleOverlays = [];
const isochronePolys = new Map(); // minutes -> Polygon

export async function initGoodlifeApp() {
  const data = await loadJSON("./src/data/pois.json");
  const center = data?.campus?.center || { lat: 48.82722, lng: 2.26361 };

  const mapEl = document.getElementById("gmap");
  map = mapEl.innerMap;
  if (!map) throw new Error("innerMap non disponible");

  // Satellite (map type) + 3D support note: 3D maps support satellite/hybrid. 【5-341807】
  map.setOptions({
    center,
    zoom: 18,
    mapTypeId: "satellite",
    disableDefaultUI: true,  // clean showroom UI 【4-9430fb】
    gestureHandling: "greedy"
  });

  // Try to tilt/rotate (requires vector WebGL map). WebGL features allow programmatic tilt/heading + moveCamera. 【7-48c9f0】【8-a8be46】【9-99a22f】
  try { map.setTilt(67); } catch {}
  try { map.setHeading(25); } catch {}

  infoWindow = new google.maps.InfoWindow({ content: "" });

  // Outline building (yellow) with polylines (simple polyline sample). 【6-f8011f】
  drawBuildingOutline(data.buildingGeoJson);

  // POIs XXL with AdvancedMarkerElement HTML markers. 【10-1e8804】【11-eae785】
  const markers = await addPoiMarkers(data);

  // Category pills
  renderTabs(Object.keys(THEMES));
  wireTabs(markers);

  // Orbit (auto rotate)
  startOrbit(center);

  // Buttons
  document.getElementById("btnHome")?.addEventListener("click", () => {
    stopOrbit();
    map.moveCamera?.({ center, zoom: 18, tilt: 67, heading: 25 }); // moveCamera samples 【9-99a22f】
    startOrbit(center);
  });
  document.getElementById("btnTour")?.addEventListener("click", () => {
    stopOrbit();
    startOrbit(center);
  });

  // Circles 5/10/15 (official circles sample exists). 【12-837f7d】
  drawApproxCircles(center);

  // Isochrones B1 via DirectionsService (requires Directions API Legacy). 【13-32bca7】【14-954ad7】
  setCard("Zones de marche", "Calcul des isochrones 5/10/15 min (B1)…");
  await drawIsochronesB1(center, [5, 10, 15]);

  // Default show restaurants
  setActivePill("restaurants");
  setVisible(markers, "restaurants");
  setCard("Prêt ✨", "Satellite + 3D tilt + rotation auto + POIs XXL + cercles & isochrones.");
}

function startOrbit(center) {
  stopOrbit();
  const degPerSec = 14;
  const t0 = performance.now();

  function tick(t) {
    const heading = ((t - t0) / 1000) * degPerSec;
    map.moveCamera?.({ center, zoom: 18, tilt: 67, heading }); // moveCamera usage 【7-48c9f0】【9-99a22f】
    orbitRaf = requestAnimationFrame(tick);
  }
  orbitRaf = requestAnimationFrame(tick);
}

function stopOrbit() {
  if (orbitRaf) cancelAnimationFrame(orbitRaf);
  orbitRaf = 0;
}

function drawBuildingOutline(geojson) {
  if (!geojson?.features?.length) return;

  geojson.features
    .filter(f => f?.geometry?.type === "LineString")
    .forEach(f => {
      const path = (f.geometry.coordinates || []).map(([lng, lat]) => ({ lat, lng }));
      // Glow effect: thick + thin line. Polyline sample demonstrates usage. 【6-f8011f】
      new google.maps.Polyline({ path, geodesic: true, strokeColor: BRAND_YELLOW, strokeOpacity: 0.95, strokeWeight: 10, map });
      new google.maps.Polyline({ path, geodesic: true, strokeColor: "#FFD55A", strokeOpacity: 1.0, strokeWeight: 5, map });
    });
}

async function addPoiMarkers(data) {
  const { AdvancedMarkerElement } = await google.maps.importLibrary("marker"); // advanced markers API 【11-eae785】

  const markers = [];
  const cats = data?.categories || [];

  for (const cat of cats) {
    const id = cat.id;
    const theme = THEMES[id] || { emoji: "📍", colorVar: "--goodlife-yellow", label: cat.label || id };

    for (const it of (cat.items || [])) {
      if (!Array.isArray(it.lngLat) || it.lngLat.length !== 2) continue;

      const [lng, lat] = it.lngLat;
      const position = { lat, lng };

      const content = makeBigPoi(getCss(theme.colorVar), theme.emoji, it.name);

      const m = new AdvancedMarkerElement({
        map,
        position,
        title: it.name || theme.label,
        content
      });

      m.__catId = id;

      m.addListener("click", () => {
        infoWindow.setContent(`
          <div style="font-family:Segoe UI,system-ui; min-width:240px;">
            <div style="font-weight:900; margin-bottom:6px;">${esc(it.name)}</div>
            <div style="opacity:.75; font-size:12px; margin-bottom:10px;">${esc(theme.label)}</div>
          </div>
        `);
        infoWindow.open({ map, anchor: m });
        setCard(it.name, theme.label);
      });

      markers.push(m);
    }
  }
  return markers;
}

function makeBigPoi(color, emoji, name) {
  const el = document.createElement("div");
  el.className = "poi";
  el.innerHTML = `
    <div class="bubble" style="background:${color}">
      <div class="emoji">${emoji}</div>
      <div class="pin">📍</div>
    </div>
    <div class="label">${esc(name)}</div>
  `;
  return el;
}

/* Tabs */
function renderTabs(ids) {
  const tabs = document.getElementById("tabs");
  tabs.innerHTML = ids.map(id => {
    const t = THEMES[id];
    return `<div class="pill" data-id="${id}">${t.emoji} ${t.label}</div>`;
  }).join("");
}

function wireTabs(markers) {
  const tabs = document.getElementById("tabs");
  tabs.addEventListener("click", (e) => {
    const pill = e.target.closest(".pill");
    if (!pill) return;
    const id = pill.dataset.id;
    setActivePill(id);
    setVisible(markers, id);
  });
}

function setActivePill(id) {
  document.querySelectorAll(".pill").forEach(p => p.classList.toggle("active", p.dataset.id === id));
}

function setVisible(markers, catId) {
  markers.forEach(m => { m.map = (m.__catId === catId) ? map : null; });
}

/* Cercles (approx) 5/10/15 */
function drawApproxCircles(center) {
  // Circle sample exists and shows how to create circles. 【12-837f7d】
  clearCircles();
  const defs = [
    { min: 5,  radius: 450,  op: 0.18 },
    { min: 10, radius: 900,  op: 0.12 },
    { min: 15, radius: 1350, op: 0.08 }
  ];
  defs.forEach(d => {
    const c = new google.maps.Circle({
      map,
      center,
      radius: d.radius,
      strokeColor: BRAND_YELLOW,
      strokeOpacity: 0.55,
      strokeWeight: 2,
      fillColor: BRAND_YELLOW,
      fillOpacity: d.op,
      clickable: false
    });
    circleOverlays.push(c);
  });
}
function clearCircles() {
  while (circleOverlays.length) {
    const c = circleOverlays.pop();
    c.setMap(null);
  }
}

/* Isochrones B1 via DirectionsService */
async function drawIsochronesB1(origin, minutesList) {
  const svc = new google.maps.DirectionsService(); // DirectionsService (Legacy) 【13-32bca7】

  for (const mins of minutesList) {
    const polyPoints = await buildIsochronePolygon(svc, origin, mins);
    // Draw polygon overlay
    if (isochronePolys.has(mins)) {
      isochronePolys.get(mins).setMap(null);
    }
    const poly = new google.maps.Polygon({
      paths: polyPoints,
      strokeColor: BRAND_YELLOW,
      strokeOpacity: mins === 5 ? 0.95 : mins === 10 ? 0.65 : 0.40,
      strokeWeight: 2,
      fillColor: BRAND_YELLOW,
      fillOpacity: mins === 5 ? 0.18 : mins === 10 ? 0.12 : 0.08,
      clickable: false,
      map
    });
    isochronePolys.set(mins, poly);
  }
}

async function buildIsochronePolygon(svc, origin, targetMinutes) {
  // B1 = approximation par bearings + binary search sur distance
  const bearings = 20;     // compromis qualité / coût
  const maxMeters = 2500;
  const iterations = 5;

  const originLL = new google.maps.LatLng(origin.lat, origin.lng);
  const pts = [];

  for (let i = 0; i < bearings; i++) {
    const bearing = (360 / bearings) * i;
    let lo = 150;
    let hi = maxMeters;
    let best = lo;

    for (let step = 0; step < iterations; step++) {
      const mid = (lo + hi) / 2;
      const dest = google.maps.geometry.spherical.computeOffset(originLL, mid, bearing);
      const mins = await walkingMinutes(svc, originLL, dest);
      if (mins == null) break;

      if (mins <= targetMinutes) { best = mid; lo = mid; }
      else { hi = mid; }
    }

    const finalDest = google.maps.geometry.spherical.computeOffset(originLL, best, bearing);
    pts.push({ lat: finalDest.lat(), lng: finalDest.lng() });
  }

  // close
  if (pts.length) pts.push(pts[0]);
  return pts;
}

function walkingMinutes(svc, originLL, destLL) {
  return new Promise((resolve) => {
    // DirectionsService returns legs with duration; legacy docs cover service. 【13-32bca7】【14-954ad7】
    svc.route({
      origin: originLL,
      destination: destLL,
      travelMode: google.maps.TravelMode.WALKING
    }, (res, status) => {
      const sec = res?.routes?.[0]?.legs?.[0]?.duration?.value;
      if (status !== "OK" || !sec) return resolve(null);
      resolve(Math.round(sec / 60));
    });
  });
}

/* UI helpers */
function setCard(title, subtitle) {
  const card = document.getElementById("infoCard");
  if (!card) return;
  card.innerHTML = `<div class="k">${esc(title)}</div><div class="v">${esc(subtitle || "")}</div>`;
}

async function loadJSON(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
  return res.json();
}
function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
