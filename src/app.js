
/**
 * Good Life — Map Showroom (Azure Maps stage + orbit)
 * File: /src/app.js
 *
 * - Loads ./src/data/pois.json
 * - Initializes Azure Maps v3 on the LEFT stage (#orbitMap)
 * - Starts a smooth orbit (updates bearing)
 * - SPA navigation with hash router + transitions (router.js)
 * - “Alentours” section initializes a mini-map (#map3d) with pins via initNeighborhoodMap3D
 */

import { initNeighborhoodMap3D, ensureAzureMapsLoaded, create3DMap } from "./map/azuremaps.js";
import { createRouter } from "./ui/router.js";
import { getShellRefs, bindShellActions, setLoading } from "./ui/shell.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  data: null,
  refs: null,
  router: null,
  active: "overview",

  stageMap: null,
  stageMapReady: false,

  orbit: {
    running: false,
    raf: 0,
    resumeTimer: 0
  },

  neighborhood: {
    // we store the container to detect DOM replacement
    ready: false,
    map: null,
    container: null
  }
};

// ---------- Boot ----------
(async function boot() {
  state.data = await loadJSON("./src/data/pois.json");

  // Ensure required DOM exists (index.html regenerated)
  if (!$("#orbitMap") || !$("#cards") || !$("#details")) {
    throw new Error("Missing required DOM. Ensure you use the regenerated index.html (Map Showroom).");
  }

  state.refs = getShellRefs(document);

  bindShellActions(state.refs, { onReset: () => onResetStage() });
  bindNetworkPill();

  renderCards();
  setupRouter();

  // Init left stage map immediately
  setLoading(state.refs, true);
  await initStageMap();
})().catch((err) => {
  console.error("[GoodLife] boot error:", err);
  // Basic UI fallback
  const details = $("#details");
  if (details) {
    details.innerHTML = `
      <h2>Erreur de chargement</h2>
      <p class="lead">Impossible d’initialiser l’expérience. Vérifie la console (F12) et l’accès à <code>src/data/pois.json</code>.</p>
      <div class="footer">${escapeHTML(String(err?.message || err))}</div>
    `;
  }
  try { setLoading(state.refs, false); } catch {}
});

// ---------- Router ----------
function setupRouter() {
  const sections = state.data?.experience?.sections || [];
  const allowed = new Set(sections.map((s) => s.id));
  allowed.add("overview");

  state.router = createRouter({
    routes: allowed,
    defaultRoute: state.data?.experience?.defaultSection || "overview",
    onRoute: (id) => activate(id),
    transitionRoot: $("#details")
  });

  state.router.start();
}

function navigate(id) {
  if (state.router) state.router.navigate(id);
  else activate(id);
}

// ---------- Stage: Azure Maps + Orbit ----------
async function initStageMap() {
  await ensureAzureMapsLoaded();

  const cfg = state.data?.map3d || {};
  const cam = cfg.camera || {};
  const campusCenter = state.data?.campus?.coordinates?.lngLat || [2.26361, 48.82722];

  const center = cam.centerLngLat || campusCenter;
  const zoom = cam.zoom ?? 16.8;
  const pitch = cam.pitch ?? 70;
  const bearing = cam.bearing ?? 25;
  const style = cfg.style || "satellite_road_labels";

  state.stageMap = create3DMap($("#orbitMap"), {
    centerLngLat: center,
    zoom,
    pitch,
    bearing,
    style,
    auth: cfg.auth || {}
  });

  // Pause orbit on user interaction (kiosk-friendly)
  bindStageInteractionPause();

  state.stageMap.events.add("ready", () => {
    state.stageMapReady = true;
    setLoading(state.refs, false);
    startOrbit();
  });
}

function getOrbitConfig() {
  const showroom = state.data?.map3d?.showroom || {};
  return {
    enabled: showroom.enabled !== false,
    speed: typeof showroom.speedDegPerFrame === "number" ? showroom.speedDegPerFrame : 0.2,
    pauseOnUserInteraction: showroom.pauseOnUserInteraction !== false,
    resumeDelayMs: typeof showroom.resumeDelayMs === "number" ? showroom.resumeDelayMs : 1200
  };
}

function startOrbit() {
  if (!state.stageMap || state.orbit.running) return;

  const ocfg = getOrbitConfig();
  if (!ocfg.enabled) return;

  state.orbit.running = true;

  const tick = () => {
    if (!state.orbit.running || !state.stageMap) return;

    const cam = state.stageMap.getCamera();
    const nextBearing = (cam.bearing + ocfg.speed) % 360;

    state.stageMap.setCamera({
      center: cam.center,
      zoom: cam.zoom,
      pitch: cam.pitch,
      bearing: nextBearing
    });

    state.orbit.raf = requestAnimationFrame(tick);
  };

  state.orbit.raf = requestAnimationFrame(tick);
}

function stopOrbit() {
  state.orbit.running = false;
  if (state.orbit.raf) cancelAnimationFrame(state.orbit.raf);
  state.orbit.raf = 0;
  if (state.orbit.resumeTimer) window.clearTimeout(state.orbit.resumeTimer);
  state.orbit.resumeTimer = 0;
}

function pauseOrbitTemporarily() {
  const ocfg = getOrbitConfig();
  if (!ocfg.pauseOnUserInteraction) return;

  stopOrbit();
  state.orbit.resumeTimer = window.setTimeout(() => {
    startOrbit();
  }, ocfg.resumeDelayMs);
}

function bindStageInteractionPause() {
  const ocfg = getOrbitConfig();
  if (!ocfg.pauseOnUserInteraction) return;

  const el = $("#orbitMap");
  if (!el) return;

  const handler = () => pauseOrbitTemporarily();

  // Mouse/touch/wheel interactions commonly used on map
  el.addEventListener("pointerdown", handler, { passive: true });
  el.addEventListener("wheel", handler, { passive: true });
  el.addEventListener("touchstart", handler, { passive: true });

  // Also pause when window loses focus (kiosk stability)
  window.addEventListener("blur", handler, { passive: true });
}

function onResetStage() {
  stopOrbit();

  if (state.stageMap) {
    const cfg = state.data?.map3d || {};
    const cam = cfg.camera || {};
    const campusCenter = state.data?.campus?.coordinates?.lngLat || [2.26361, 48.82722];

    state.stageMap.setCamera({
      center: cam.centerLngLat || campusCenter,
      zoom: cam.zoom ?? 16.8,
      pitch: cam.pitch ?? 70,
      bearing: cam.bearing ?? 25
    });
  }

  startOrbit();
  navigate("overview");
}

// ---------- Cards ----------
function renderCards() {
  const cards = $("#cards");
  const sections = state.data?.experience?.sections || [];
  const renderable = sections.filter((s) => s.id !== "overview");

  cards.innerHTML = renderable.map((sec) => `
    <div class="card" data-id="${escapeAttr(sec.id)}">
      <div class="k">
        <h3>${iconFor(sec.id)} ${escapeHTML(sec.label)}</h3>
        <span class="badge">${escapeHTML(badgeFor(sec.id))}</span>
      </div>
      <p>${escapeHTML(descFor(sec.id))}</p>
    </div>
  `).join("");

  $$(".card", cards).forEach((el) => {
    el.addEventListener("click", () => navigate(el.dataset.id), { passive: true });
  });
}

// ---------- Activate / Details ----------
function activate(id) {
  state.active = id;
  setActiveCard(id);
  renderDetails(id);

  // If user opens “Alentours”, init mini-map
  if (id === "map3d") {
    initMiniNeighborhoodMap().catch((err) => console.error("[GoodLife] mini-map init error:", err));
  }
}

function setActiveCard(id) {
  $$("#cards .card").forEach((c) => c.classList.toggle("active", c.dataset.id === id));
}

function renderDetails(id) {
  const details = $("#details");
  const campus = state.data?.campus;
  const cat = (state.data?.categories || []).find((c) => c.id === id);

  if (id === "overview") {
    details.innerHTML = overviewHTML(campus);
    return;
  }

  if (id === "map3d") {
    details.innerHTML = map3DHTML(campus);
    wireMap3DButtons();
    return;
  }

  if (!cat) {
    details.innerHTML = `
      <h2>${iconFor(id)} ${escapeHTML(labelFor(id))}</h2>
      <p class="lead">Contenu en cours de préparation.</p>
      <div class="footer">Alimentez <code>src/data/pois.json</code> pour enrichir cette section.</div>
    `;
    return;
  }

  details.innerHTML = `
    <h2>${iconFor(id)} ${escapeHTML(cat.label || labelFor(id))}</h2>
    <p class="lead">${escapeHTML(cat.intro || "")}</p>
    <div class="list">
      ${(cat.items || []).map((it) => {
        const link = it?.links?.maps || it?.links?.website || null;
        return `
          <div class="item">
            <div class="row">
              <p class="name">${escapeHTML(it.name || "Point d’intérêt")}</p>
              ${
                link
                  ? `<a href="${escapeAttr(link)}" target="_blank" rel="noopener">Voir</a>`
                  : `<span class="badge">à compléter</span>`
              }
            </div>
            <p class="meta">${escapeHTML(formatMeta(it))}</p>
          </div>
        `;
      }).join("")}
    </div>
    <div class="footer">
      Conseil : la scène principale (à gauche) tourne en continu. Utilisez “Reset” pour recentrer.
    </div>
  `;
}

function overviewHTML(campus) {
  const kf = campus?.keyFigures || {};
  const floors = kf?.officeFloors || {};
  const terraces = kf?.terraces || {};
  const parking = kf?.parking || {};
  const services = kf?.servicesOnSite || [];

  return `
    <h2>✨ Vue d’ensemble</h2>
    <p class="lead">${escapeHTML(campus?.story?.short || "Bienvenue dans l’expérience Good Life (Map Showroom).")}</p>

    <div class="list">
      <div class="item">
        <div class="row">
          <p class="name">📍 Localisation</p>
          <span class="badge">${escapeHTML(((campus?.postalCode || "") + " " + (campus?.city || "")).trim() || "—")}</span>
        </div>
        <p class="meta">${escapeHTML(campus?.addressHint || "Adresse à confirmer")}</p>
      </div>

      <div class="item">
        <div class="row">
          <p class="name">🏢 Chiffres clés</p>
          <span class="badge">Campus</span>
        </div>
        <p class="meta">
          Surface : ${num(kf.surfaceM2)} m² • Collaborateurs : ${num(kf.peopleImpacted)}<br>
          Étages bureaux : ${escapeHTML(floors.from || "—")} → ${escapeHTML(floors.to || "—")} (${num(floors.count)} niveaux)<br>
          Terrasses : ${escapeHTML(terraces.from || "—")} → ${escapeHTML(terraces.to || "—")}<br>
          Parking : ${num(parking.cars)} voitures (${num(parking.carsWithCharging)} recharge) •
          ${num(parking.motorbikes)} motos (${num(parking.motorbikesWithCharging)} recharge) •
          ${num(parking.bikes)} vélos
        </p>
      </div>

      <div class="item">
        <div class="row">
          <p class="name">💡 Services sur site</p>
          <span class="badge">Confort</span>
        </div>
        <p class="meta">${escapeHTML(services.join(" • ") || "À compléter")}</p>
      </div>
    </div>

    <div class="footer">
      Map Showroom : la carte (à gauche) utilise une caméra inclinée (pitch) et une rotation (bearing) pour l’effet “orbit”.
    </div>
  `;
}

function map3DHTML(campus) {
  const hint = campus?.addressHint ? `(${campus.addressHint})` : "";
  return `
    <h2>🗺️ Alentours — Carte &amp; Pins</h2>
    <p class="lead">
      Mini-carte (dans ce panneau) pour afficher les points d’intérêt avec pins (si <code>lngLat</code> est renseigné).
      La scène principale (à gauche) tourne autour du site en continu ${escapeHTML(hint)}.
    </p>

    <div class="actions" style="padding: 0 2px 12px 2px; gap:10px;">
      <button class="btn primary" id="btnOrbitOn" type="button">▶ Orbite ON</button>
      <button class="btn" id="btnOrbitOff" type="button">⏸ Orbite OFF</button>
    </div>

    <div class="item" style="padding:0; overflow:hidden;">
      <div id="map3d" style="height:320px; width:100%; border-radius:16px;"></div>
    </div>

    <div class="footer">
      Les pins s’affichent uniquement si les items ont un <code>lngLat</code> au format <code>[lng, lat]</code>.
    </div>
  `;
}

function wireMap3DButtons() {
  const onBtn = $("#btnOrbitOn");
  const offBtn = $("#btnOrbitOff");

  if (onBtn) onBtn.addEventListener("click", () => startOrbit(), { passive: true });
  if (offBtn) offBtn.addEventListener("click", () => stopOrbit(), { passive: true });
}

// ---------- Mini-map (right panel “Alentours”) ----------
async function initMiniNeighborhoodMap() {
  const container = $("#map3d");
  if (!container) return;

  // If container changed (because details panel re-rendered), re-init map
  const containerChanged = state.neighborhood.container && state.neighborhood.container !== container;

  if (state.neighborhood.ready && state.neighborhood.map && !containerChanged) {
    // Try to resize if supported (some map libs need this after being shown)
    try { state.neighborhood.map.resize?.(); } catch {}
    return;
  }

  // Dispose old map if any (best-effort; method name may differ)
  if (state.neighborhood.map && containerChanged) {
    try { state.neighborhood.map.dispose?.(); } catch {}
    state.neighborhood.map = null;
    state.neighborhood.ready = false;
  }

  const { map } = await initNeighborhoodMap3D(container, state.data);
  state.neighborhood.map = map;
  state.neighborhood.container = container;
  state.neighborhood.ready = true;

  // Resize after a short delay to ensure layout is stable
  setTimeout(() => {
    try { map.resize?.(); } catch {}
  }, 150);
}

// ---------- Network pill ----------
function bindNetworkPill() {
  const netDot = $("#netDot");
  const netText = $("#netText");
  if (!netDot || !netText) return;

  const setNet = () => {
    const online = navigator.onLine;
    netDot.style.background = online ? "var(--good)" : "var(--danger)";
    netDot.style.boxShadow = online
      ? "0 0 0 4px rgba(43,255,136,.12)"
      : "0 0 0 4px rgba(255,77,109,.12)";
    netText.textContent = online ? "En ligne" : "Hors-ligne";
  };

  window.addEventListener("online", setNet);
  window.addEventListener("offline", setNet);
  setNet();
}

// ---------- Helpers ----------
async function loadJSON(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
  return res.json();
}

function iconFor(id) {
  return ({
    overview: "✨",
    restaurants: "🍽️",
    services: "🛍️",
    sports: "🏋️",
    hotels: "🏨",
    building: "🏢",
    map3d: "🗺️"
  })[id] || "✨";
}

function labelFor(id) {
  const sec = (state.data?.experience?.sections || []).find((s) => s.id === id);
  return sec?.label || id;
}

function badgeFor(id) {
  const cat = (state.data?.categories || []).find((c) => c.id === id);
  if (cat?.badge) return cat.badge;
  return ({ map3d: "3D", building: "Campus" })[id] || "Info";
}

function descFor(id) {
  return ({
    restaurants: "Déjeuner, afterwork, options variées.",
    services: "Courses, pharmacie, poste, services utiles.",
    sports: "Parcs, salles, détente & énergie.",
    hotels: "Accueil clients/partenaires/collègues.",
    building: "Comprendre le bâtiment, ses espaces.",
    map3d: "Explorer le quartier en carte inclinée."
  })[id] || "Explorer";
}

function formatMeta(it) {
  const parts = [];
  if (it.subtype) parts.push(it.subtype);
  if (typeof it.walkTimeMin === "number") parts.push(`${it.walkTimeMin} min à pied`);
  if (it.type) parts.push(it.type);
  return parts.filter(Boolean).join(" • ") || "Détails à compléter";
}

function escapeHTML(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(str) {
  // same escaping is fine for attribute values in our usage
  return escapeHTML(str);
}

function num(v) {
  return (typeof v === "number" && Number.isFinite(v)) ? String(v) : "—";
}
``
