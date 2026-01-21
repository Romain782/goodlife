
// Goodlife — Google Maps Showroom (3D + POIs + walking time + rings)

let map;
let infoWindow;
let tourRaf = 0;

const BRAND_YELLOW = "#F2C14E";
const BRAND_YELLOW_DARK = "#EFB63A";

const RINGS_MIN = [5, 10, 15];
// Rayon indicatif (mètres) — ajustable
const RINGS_RADIUS_METERS = { 5: 450, 10: 900, 15: 1350 };

window.initMap = async function initMap() {
  const data = await loadJSON("./src/data/pois.json");
  const campus = data?.campus?.center || { lat: 48.82722, lng: 2.26361 };

  // gmp-map -> innerMap access is used in official samples. 【19-2afaca】
  const mapEl = document.getElementById("gmap");
  map = mapEl.innerMap;

  // Vector maps allow tilt/heading and 3D buildings at high zoom. 【11-92dec2】
  map.setOptions({
    center: campus,
    zoom: 18,
    mapTypeId: "satellite",
    tilt: 55,
    heading: 25,
    disableDefaultUI: true,
    gestureHandling: "greedy"
  });

  infoWindow = new google.maps.InfoWindow({ content: "" }); // InfoWindow usage. 【16-880b7f】

  // 1) Highlight building outline (yellow) using polylines. 【13-5d5dc6】
  drawBuildingOutline(data?.building?.geojson);

  // 2) Draw 5/10/15 rings (circles overlay). 【17-83e8cc】
  drawRings(campus);

  // 3) Add POIs with Advanced Markers + custom PinElement colors/glyphs. 【14-af7350】【15-e4e3d2】
  const markers = await addCategoryMarkers(data, campus);

  // 4) Auto-discover services via Places Nearby Search if items missing (optional).
  // Nearby search sample demonstrates searchNearby + markers. 【19-2afaca】
  await autoDiscoverServicesIfNeeded(data, campus, markers);

  bindUI(data, campus, markers);

  setInfo("Prêt ✨", "Choisis une catégorie puis clique une icône sur la carte.");
  flyHome(campus);
};

function bindUI(data, campus, markers) {
  // Segmented category buttons
  const seg = document.getElementById("seg");
  seg?.addEventListener("click", (e) => {
    const btn = e.target?.closest?.(".segBtn");
    if (!btn) return;
    const cat = btn.dataset.cat;
    document.querySelectorAll(".segBtn").forEach(b => b.classList.toggle("active", b.dataset.cat === cat));
    setVisibleCategory(markers, cat);
  });

  document.getElementById("btnHome")?.addEventListener("click", () => {
    stopTour();
    flyHome(campus);
  });

  document.getElementById("btnTour")?.addEventListener("click", () => {
    startTour();
  });
}

function flyHome(campus) {
  map.moveCamera({ center: campus, zoom: 18, tilt: 55, heading: 25 });
}

function startTour() {
  stopTour();
  const degPerSec = 16;
  const start = performance.now();

  function step(t) {
    const heading = ((t - start) / 1000) * degPerSec;
    map.moveCamera({ heading });
    tourRaf = requestAnimationFrame(step);
  }
  tourRaf = requestAnimationFrame(step);
}
function stopTour() {
  if (tourRaf) cancelAnimationFrame(tourRaf);
  tourRaf = 0;
}

function drawBuildingOutline(geojson) {
  if (!geojson?.features?.length) return;
  const lines = geojson.features
    .filter(f => f?.geometry?.type === "LineString" && Array.isArray(f.geometry.coordinates))
    .map(f => f.geometry.coordinates);

  lines.forEach((coords) => {
    const path = coords.map(([lng, lat]) => ({ lat, lng }));

    // glow-like effect: thick light + thin darker on top
    new google.maps.Polyline({
      path,
      geodesic: true,
      strokeColor: BRAND_YELLOW,
      strokeOpacity: 0.95,
      strokeWeight: 8,
      map
    });
    new google.maps.Polyline({
      path,
      geodesic: true,
      strokeColor: BRAND_YELLOW_DARK,
      strokeOpacity: 1.0,
      strokeWeight: 4,
      map
    });
  });
}

function drawRings(center) {
  // Circles overlay example uses google.maps.Circle. 【17-83e8cc】
  RINGS_MIN.forEach((m) => {
    new google.maps.Circle({
      map,
      center,
      radius: RINGS_RADIUS_METERS[m],
      strokeColor: "#1B6A7A",
      strokeOpacity: 0.9,
      strokeWeight: 2,
      fillColor: "#000000",
      fillOpacity: 0.0
    });

    // Label each ring with a small overlay marker
    addRingLabel(center, m, RINGS_RADIUS_METERS[m]);
  });
}

async function addCategoryMarkers(data, campus) {
  const { AdvancedMarkerElement, PinElement } = await google.maps.importLibrary("marker"); // marker library required. 【14-af7350】

  const categories = data?.categories || [];
  const all = [];

  // Precompute walking times (requires Distance Matrix API Legacy enabled). 【18-859283】
  const flatPois = flattenPois(categories);
  const walkTimes = await computeWalkingTimes(campus, flatPois);

  for (const cat of categories) {
    for (const it of (cat.items || [])) {
      if (!Array.isArray(it.lngLat) || it.lngLat.length !== 2) continue;
      const [lng, lat] = it.lngLat;
      const pos = { lat, lng };

      const pin = new PinElement({
        scale: 1.2,
        background: cat.color || BRAND_YELLOW,
        borderColor: "#FFFFFF",
        glyphColor: "#0A0F19",
        glyph: cat.glyph || "•"
      }); // PinElement customization. 【14-af7350】【15-e4e3d2】

      const marker = new AdvancedMarkerElement({
        map,
        position: pos,
        title: it.name || cat.label || "POI"
      });
      marker.append(pin);

      marker.__catId = cat.id;
      marker.__poi = it;

      marker.addListener("click", () => {
        stopTour();
        map.panTo(pos);
        map.moveCamera({ center: pos, zoom: 18, tilt: 60, heading: map.getHeading?.() || 25 });

        const wt = walkTimes.get(it.name) || null;
        const meta = [
          cat.label,
          wt?.durationText ? `${wt.durationText} à pied` : null,
          wt?.distanceText ? `(${wt.distanceText})` : null
        ].filter(Boolean).join(" • ");

        const link = it.mapsUrl || "";
        infoWindow.setContent(`
          <div style="font-family:Segoe UI,system-ui; min-width:240px;">
            <div style="font-weight:900; margin-bottom:6px;">${escapeHTML(it.name || "Point d’intérêt")}</div>
            <div style="opacity:.78; font-size:12px; margin-bottom:10px;">${escapeHTML(meta || "")}</div>
            ${link ? `<a href="${escapeHTML(link)}" target="_blank" rel="noopener">Ouvrir dans Google Maps</a>` : ""}
          </div>
        `);
        infoWindow.open({ map, anchor: marker }); // InfoWindow open usage. 【16-880b7f】

        setInfo(it.name || "POI", meta || "—");
      });

      all.push(marker);
    }
  }

  // Default view: restaurants
  setVisibleCategory(all, "restaurants");
  return all;
}

function setVisibleCategory(markers, catId) {
  markers.forEach(m => {
    const show = m.__catId === catId;
    m.map = show ? map : null;
  });
}

function flattenPois(categories) {
  const out = [];
  for (const cat of categories) {
    for (const it of (cat.items || [])) {
      if (Array.isArray(it.lngLat) && it.lngLat.length === 2) out.push(it);
    }
  }
  return out;
}

async function computeWalkingTimes(origin, pois) {
  const result = new Map();
  if (!pois.length) return result;

  // Distance Matrix Service computes distance + duration; requires enabling Distance Matrix API (Legacy). 【18-859283】
  const svc = new google.maps.DistanceMatrixService();

  const destinations = pois.map(p => {
    const [lng, lat] = p.lngLat;
    return { lat, lng };
  });

  return new Promise((resolve) => {
    svc.getDistanceMatrix({
      origins: [origin],
      destinations,
      travelMode: google.maps.TravelMode.WALKING
    }, (res, status) => {
      if (status !== "OK" || !res?.rows?.[0]?.elements) {
        resolve(result);
        return;
      }
      res.rows[0].elements.forEach((el, idx) => {
        const poi = pois[idx];
        if (el?.status === "OK") {
          result.set(poi.name, {
            durationText: el.duration?.text || "",
            distanceText: el.distance?.text || ""
          });
        }
      });
      resolve(result);
    });
  });
}

async function autoDiscoverServicesIfNeeded(data, campus, markers) {
  const services = (data?.categories || []).find(c => c.id === "services");
  if (!services) return;

  const hasReal = (services.items || []).some(it => Array.isArray(it.lngLat));
  if (hasReal) return; // already populated

  // Optional: discover via Places searchNearby (official sample demonstrates searchNearby). 【19-2afaca】
  // To keep it simple, we do NOT overwrite your JSON; we just add runtime markers.
  try {
    const { Place, SearchNearbyRankPreference } = await google.maps.importLibrary("places");
    const { AdvancedMarkerElement, PinElement } = await google.maps.importLibrary("marker");

    const request = {
      fields: ["displayName", "location", "formattedAddress", "googleMapsURI"],
      locationRestriction: { center: new google.maps.LatLng(campus.lat, campus.lng), radius: 1200 },
      includedPrimaryTypes: ["supermarket", "pharmacy", "post_office", "bakery"],
      rankPreference: SearchNearbyRankPreference.DISTANCE
    };

    const { places } = await Place.searchNearby(request);
    if (!places?.length) return;

    places.slice(0, 10).forEach((p) => {
      const loc = p.location;
      if (!loc) return;

      const pin = new PinElement({
        scale: 1.1,
        background: "#5BC0BE",
        borderColor: "#FFFFFF",
        glyphColor: "#0A0F19",
        glyph: "🛒"
      });

      const marker = new AdvancedMarkerElement({ map: null, position: loc, title: p.displayName });
      marker.append(pin);

      marker.__catId = "services";
      marker.__poi = { name: p.displayName, mapsUrl: p.googleMapsURI };

      marker.addListener("click", () => {
        infoWindow.setContent(`
          <div style="font-family:Segoe UI,system-ui; min-width:240px;">
            <div style="font-weight:900; margin-bottom:6px;">${escapeHTML(p.displayName || "Service")}</div>
            <div style="opacity:.78; font-size:12px; margin-bottom:10px;">${escapeHTML(p.formattedAddress || "")}</div>
            ${p.googleMapsURI ? `<a href="${escapeHTML(p.googleMapsURI)}" target="_blank" rel="noopener">Ouvrir dans Google Maps</a>` : ""}
          </div>
        `);
        infoWindow.open({ map, anchor: marker });
        setInfo(p.displayName || "Service", p.formattedAddress || "");
      });

      markers.push(marker);
    });

  } catch {
    // If Places isn't enabled/configured for this key, ignore gracefully.
  }
}

function addRingLabel(center, minutes, radiusMeters) {
  // Place label roughly east of center
  const offsetLat = center.lat;
  const offsetLng = center.lng + metersToLng(radiusMeters, center.lat);

  // Use a lightweight overlay marker as label (HTML inside AdvancedMarkerElement)
  google.maps.importLibrary("marker").then(({ AdvancedMarkerElement }) => {
    const el = document.createElement("div");
    el.style.cssText = `
      padding:6px 10px;border-radius:999px;
      background:rgba(255,255,255,.86); border:1px solid rgba(10,15,25,.10);
      font: 800 12px/1 Segoe UI,system-ui; color: rgba(10,15,25,.85);
      box-shadow: 0 12px 26px rgba(0,0,0,.12);
    `;
    el.textContent = `🚶 ${minutes} min`;

    new AdvancedMarkerElement({
      map,
      position: { lat: offsetLat, lng: offsetLng },
      content: el
    });
  });
}

function metersToLng(meters, lat) {
  // Approx conversion for small distances
  return meters / (111320 * Math.cos((lat * Math.PI) / 180));
}

function setInfo(title, subtitle) {
  const card = document.getElementById("infoCard");
  if (!card) return;
  card.innerHTML = `
    <div class="k">${escapeHTML(title)}</div>
    <div class="v">${escapeHTML(subtitle || "")}</div>
  `;
}

async function loadJSON(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
  return res.json();
}

function escapeHTML(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
``
