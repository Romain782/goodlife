
// Good Life — Globe 3D Showroom (CesiumJS + OpenStreetMap tiles)

const CAMPUS_FALLBACK = { lng: 2.26361, lat: 48.82722 }; // from your pois.json previously

const state = {
  data: null,
  viewer: null,
  campus: null,
  poiEntities: [],
  tourTimer: 0
};

boot().catch(err => {
  console.error("[GoodLife] boot error:", err);
  const card = document.getElementById("infoCard");
  if (card) {
    card.innerHTML = `<div class="k">Erreur</div><div class="v">${escapeHTML(String(err?.message || err))}</div>`;
  }
});

async function boot() {
  state.data = await loadJSON("./src/data/pois.json");
  state.campus = state.data?.campus?.coordinates || {};

  // Cesium Ion token: explicit null (avoid Ion usage/warnings)
  // (pattern shown in a public example)
  Cesium.Ion.defaultAccessToken = null;

  // Base layer: OpenStreetMap imagery provider (documented)
  const osm = new Cesium.OpenStreetMapImageryProvider({ url: "https://tile.openstreetmap.org/" });

  const viewer = new Cesium.Viewer("globe", {
    imageryProvider: osm,
    baseLayerPicker: false,
    geocoder: false,
    homeButton: false,
    timeline: false,
    animation: false,
    navigationHelpButton: false,
    sceneModePicker: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false
  });

  state.viewer = viewer;

  // Improve “showroom” look
  viewer.scene.globe.enableLighting = true;
  viewer.scene.skyAtmosphere.show = true;
  viewer.scene.fog.enabled = true;

  // Focus camera on campus
  flyToCampus();

  // Highlight building area in red (simple & effective): a red ring/ellipse around the center
  addRedHighlightRing();

  // Render POIs directly on the map (billboards + labels) for all items that have lngLat
  addPOIsFromJson();

  // Click handler: show POI info in a glass card (on-map experience)
  bindPicking();

  // UI actions
  bindUI();
}

function bindUI() {
  const btnHome = document.getElementById("btnHome");
  const btnTour = document.getElementById("btnTour");

  if (btnHome) btnHome.addEventListener("click", () => flyToCampus(), { passive: true });
  if (btnTour) btnTour.addEventListener("click", () => startTour(), { passive: true });
}

function campusLngLat() {
  const lng = Number(state.campus?.lng) || (Array.isArray(state.campus?.lngLat) ? state.campus.lngLat[0] : CAMPUS_FALLBACK.lng);
  const lat = Number(state.campus?.lat) || (Array.isArray(state.campus?.lngLat) ? state.campus.lngLat[1] : CAMPUS_FALLBACK.lat);
  return { lng, lat };
}

function flyToCampus() {
  const { lng, lat } = campusLngLat();
  const viewer = state.viewer;
  if (!viewer) return;

  // “Globe 3D” cinematic approach
  viewer.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(lng, lat, 850), // ~850m altitude for a strong 3D tilt
    orientation: {
      heading: Cesium.Math.toRadians(25),
      pitch: Cesium.Math.toRadians(-55),
      roll: 0.0
    },
    duration: 1.4
  });

  showInfo({
    title: "Goodlife — Campus",
    subtitle: state.data?.campus?.addressHint || "Issy‑les‑Moulineaux",
    body: "Clique sur un POI pour afficher ses détails ici."
  });
}

function startTour() {
  const viewer = state.viewer;
  if (!viewer) return;
  if (state.tourTimer) window.clearInterval(state.tourTimer);

  const { lng, lat } = campusLngLat();
  let heading = 0;

  state.tourTimer = window.setInterval(() => {
    heading = (heading + 1.2) % 360;
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(lng, lat, 900),
      orientation: {
        heading: Cesium.Math.toRadians(heading),
        pitch: Cesium.Math.toRadians(-55),
        roll: 0.0
      }
    });
  }, 60);
}

function addRedHighlightRing() {
  const viewer = state.viewer;
  if (!viewer) return;

  const { lng, lat } = campusLngLat();

  // simplest highlight: ellipse ring + soft fill + slight extrusion
  viewer.entities.add({
    name: "Goodlife Highlight",
    position: Cesium.Cartesian3.fromDegrees(lng, lat),
    ellipse: {
      semiMajorAxis: 70.0,
      semiMinorAxis: 70.0,
      height: 0.0,
      extrudedHeight: 22.0,
      material: Cesium.Color.RED.withAlpha(0.06),
      outline: true,
      outlineColor: Cesium.Color.RED.withAlpha(0.95),
      outlineWidth: 3
    }
  });
}

function addPOIsFromJson() {
  const viewer = state.viewer;
  if (!viewer) return;

  const categories = state.data?.categories || [];
  const flat = [];

  for (const cat of categories) {
    const items = cat?.items || [];
    for (const it of items) {
      if (Array.isArray(it.lngLat) && it.lngLat.length === 2) {
        flat.push({ cat, it });
      }
    }
  }

  // If no coords yet, inform user
  if (!flat.length) {
    showInfo({
      title: "POIs : coordonnées manquantes",
      subtitle: "Renseigne lngLat pour afficher les pins",
      body: "Dans src/data/pois.json, mets lngLat: [longitude, latitude] sur les items (restaurants, hôtels, etc.)."
    });
    return;
  }

  flat.forEach(({ cat, it }, idx) => {
    const [lng, lat] = it.lngLat;

    const color = colorForCategory(cat.id);
    const pin = pinSvgDataUri(color);

    const entity = viewer.entities.add({
      name: it.name || `POI #${idx + 1}`,
      position: Cesium.Cartesian3.fromDegrees(lng, lat, 0),
      billboard: {
        image: pin,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        scale: 0.9
      },
      label: {
        text: it.name || "",
        font: "600 12px Segoe UI, system-ui",
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        fillColor: Cesium.Color.WHITE.withAlpha(0.92),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.55),
        outlineWidth: 3,
        pixelOffset: new Cesium.Cartesian2(0, -44),
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0.0, 2200.0)
      },
      properties: {
        catId: cat.id,
        catLabel: cat.label,
        badge: cat.badge || "",
        subtype: it.subtype || "",
        type: it.type || "",
        walkTimeMin: it.walkTimeMin ?? null,
        linkMaps: it?.links?.maps || null,
        linkWebsite: it?.links?.website || null
      }
    });

    state.poiEntities.push(entity);
  });
}

function bindPicking() {
  const viewer = state.viewer;
  if (!viewer) return;

  const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
  handler.setInputAction((movement) => {
    const picked = viewer.scene.pick(movement.position);
    if (!picked || !picked.id) return;

    const ent = picked.id;
    if (!ent?.properties) return;

    const props = ent.properties;
    const title = ent.name || "Point d’intérêt";
    const cat = props.catLabel?.getValue?.() || props.catLabel || "";
    const walk = props.walkTimeMin?.getValue?.() ?? props.walkTimeMin;
    const meta = [
      cat,
      walk ? `${walk} min à pied` : "",
      (props.subtype?.getValue?.() || props.subtype || ""),
      (props.type?.getValue?.() || props.type || "")
    ].filter(Boolean).join(" • ");

    const linkMaps = props.linkMaps?.getValue?.() || props.linkMaps || "";
    const linkWeb = props.linkWebsite?.getValue?.() || props.linkWebsite || "";

    const links = [
      linkMaps ? `<a href="${escapeHTML(linkMaps)}" target="_blank" rel="noopener">Ouvrir dans Maps</a>` : "",
      linkWeb ? `<a href="${escapeHTML(linkWeb)}" target="_blank" rel="noopener">Site web</a>` : ""
    ].filter(Boolean).join(" &nbsp; ");

    showInfo({
      title,
      subtitle: meta || "Détails à compléter",
      body: links || "Ajoute links.maps / links.website dans pois.json si besoin."
    });
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
}

function showInfo({ title, subtitle, body }) {
  const card = document.getElementById("infoCard");
  if (!card) return;

  card.innerHTML = `
    <div class="k">${escapeHTML(title)}</div>
    <div class="v">${escapeHTML(subtitle)}<div style="margin-top:8px; opacity:.95;">${body}</div></div>
  `;
}

// ---------- helpers ----------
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

function colorForCategory(id) {
  return ({
    restaurants: "#00E5FF",
    services: "#F7B733",
    sports: "#2BFF88",
    hotels: "#FF3B5C",
    building: "#B59CFF",
    map3d: "#00E5FF"
  })[id] || "#00E5FF";
}

function pinSvgDataUri(color) {
  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 64 64">
    <defs>
      <filter id="s" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="10" stdDeviation="8" flood-color="#000" flood-opacity=".35"/>
      </filter>
    </defs>
    <path filter="url(#s)" d="M32 4c-10.5 0-19 8.5-19 19 0 15 19 37 19 37s19-22 19-37c0-10.5-8.5-19-19-19z" fill="${color}" fill-opacity="0.92"/>
    <circle cx="32" cy="23" r="8" fill="#0B1022" fill-opacity="0.8"/>
    <circle cx="32" cy="23" r="5" fill="#fff" fill-opacity="0.9"/>
  </svg>`;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg.trim());
}
