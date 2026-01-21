
/**
 * Good Life — Map Showroom (Azure Maps stage + orbit)
 * File: /src/app.js
 *
 * - Loads ./src/data/pois.json
 * - Initializes Azure Maps v3 on the LEFT stage (#orbitMap)
 * - Applies camera options (center/zoom/pitch/bearing) using CameraOptions properties 【3-cd406c】
 * - Starts a smooth orbit (updates bearing)
 * - SPA navigation with hash router + transitions (router.js)
 * - “Alentours” section optionally initializes a mini-map (#map3d) with pins via initNeighborhoodMap3D
 *
 * SDK prerequisites: Azure Maps account + subscription key or Entra credentials 【5-c4feba】【6-4a9d8e】
 * Map style: satellite_road_labels is a supported built-in style 【4-cada63】
 * Map events: ready/load/etc are documented in map events list 【7-26bb12】【8-ef258b】
 */

import { initNeighborhoodMap3D, ensureAzureMapsLoaded, create3DMap } from "./map/azuremaps.js";
import { createRouter, injectRouterCSS } from "./ui/router.js";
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

  orbit: { running: false, raf: 0 },

  neighborhood: { ready: false, map: null }
};

// ---------- Boot ----------
(async function boot() {
  state.data = await loadJSON("./src/data/pois.json");

  // Ensure required DOM exists (we rely on the regenerated index.html)
  if (!$("#orbitMap") || !$("#cards") || !$("#details")) {
    throw new Error("Missing required DOM. Ensure you use the regenerated index.html (Map Showroom).");
  }

  state.refs = getShellRefs(document);

  injectRouterCSS();
  bindShellActions(state.refs, { onReset: () => onResetStage() });
  bindNetworkPill();

  renderCards();
  setupRouter();

  // Init left stage map immediately
  setLoading(state.refs, true);
  await initStageMap();
})().catch((err) => console.error("[GoodLife] boot error:", err));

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
  // Load Azure Maps SDK (done by module; docs show v3 CDN or npm approach) 【5-c4feba】
  await ensureAzureMapsLoaded();

  const cfg = state.data?.map3d || {};
  const cam = cfg.camera || {};

  // Use configuration from pois.json (source of truth)
  const center = cam.centerLngLat || [0, 0];
  const zoom = cam.zoom ?? 15;
  const pitch = cam.pitch ?? 60;
  const bearing = cam.bearing ?? 20;
  const style = cfg.style || "satellite_road_labels"; // supported style 【4-cada63】

  // Create map on the left stage
  state.stageMap = create3DMap($("#orbitMap"), {
    centerLngLat: center,
    zoom,
    pitch,
    bearing,
    style,
    auth: cfg.auth || {}
  });

  // When resources are ready, hide loader + start orbit.
  // 'ready' appears as a supported map event in samples/docs list. 【7-26bb12】【8-ef258b】
  state.stageMap.events.add("ready", () => {
    state.stageMapReady = true;
    setLoading(state.refs, false);
    startOrbit();
  });
}

function startOrbit() {
  if (!state.stageMap || state.orbit.running) return;
  state.orbit.running = true;

  const tick = () => {
    if (!state.orbit.running || !state.stageMap) return;

    // CameraOptions includes bearing/center/pitch/zoom 【3-cd406c】
    const cam = state.stageMap.getCamera();
    const nextBearing = (cam.bearing + 0.20) % 360;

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
}

function onResetStage() {
  stopOrbit();

  // Recenter from config
  if (state.stageMap) {
    const cfg = state.data?.map3d || {};
    const cam = cfg.camera || {};
    state.stageMap.setCamera({
      center: cam.centerLngLat || [0, 0],
      zoom: cam.zoom ?? 15,
      pitch: cam.pitch ?? 60,
      bearing: cam.bearing ?? 20
    });
  }

  // Relaunch orbit + return to overview
  startOrbit();
  navigate("overview");
}

// ---------- Cards ----------
function renderCards() {
  const cards = $("#cards");
  const sections = state.data?.experience?.sections || [];
  const renderable = sections.filter((s) => s.id !== "overview");

  cards.innerHTML = renderable.map(sec => `
    <div class="card" data-id="${escAttr(sec.id)}">
      <div class="k">
        <h3>${iconFor(sec.id)} ${esc(sec.label)}</h3>
        <span class="badge">${esc(badgeFor(sec.id))}</span>
      </div>
      <p>${esc(descFor(sec.id))}</p>
    </div>
  `).join("");

  $$(".card", cards).forEach(el => {
    el.addEventListener("click", () => navigate(el.dataset.id), { passive: true });
  });
}

// ---------- Activate / Details ----------
function activate(id) {
  state.active = id;
  setActiveCard(id);
  renderDetails(id);

  // If user opens “Alentours”, init mini-map once
  if (id === "map3d") {
    initMiniNeighborhoodMap().catch(err => console.error("[GoodLife] mini-map init error:", err));
  }
}

function setActiveCard(id) {
  $$("#cards .card").forEach(c => c.classList.toggle("active", c.dataset.id === id));
}

function renderDetails(id) {
  const details = $("#details");
  const campus = state.data?.campus;
  const cat = (state.data?.categories || []).find(c => c.id === id);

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
      <h2>${iconFor(id)} ${esc(labelFor(id))}</h2>
      <p class="lead">Contenu en cours de préparation.</p>
      <div class="footer">Alimentez <code>src/data/pois.json</code> pour enrichir cette section.</div>
    `;
    return;
  }

  details.innerHTML = `
    <h2>${iconFor(id)} ${esc(cat.label || labelFor(id))}</h2>
    <p class="lead">${esc(cat.intro || "")}</p>
    <div class="list">
      ${(cat.items || []).map(it => {
        const link = it?.links?.maps || it?.links?.website || null;
        return `
          <div class="item">
            <div class="row">
              <p class="name">${esc(it.name || "Point d’intérêt")}</p>
              ${link ? `<a href="${escAttr(link)}" target="_blank" rel="noopener">Voir</a>` : `<span class="badge">à compléter</span>`}
            </div>
            <p class="meta">${esc(formatMeta(it))}</p>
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
    <p class="lead">${esc(campus?.story?.short || "Bienvenue dans l’expérience Good Life (Map Showroom).")}</p>

    <div class="list">
      <div class="item">
        <div class="row">
          <p class="name">📍 Localisation</p>
          <span class="badge">${esc(((campus?.postalCode || "") + " " + (campus?.city || "")).trim() || "—")}</span>
        </div>
        <p class="meta">${esc(campus?.addressHint || "Adresse à confirmer")}</p>
      </div>

      <div class="item">
        <div class="row">
          <p class="name">🏢 Chiffres clés</p>
          <span class="badge">Campus</span>
        </div>
        <p class="meta">
          Surface : ${num(kf.surfaceM2)} m² • Collaborateurs : ${num(kf.peopleImpacted)}<br>
          Étages bureaux : ${esc(floors.from || "—")} → ${esc(floors.to || "—")} (${num(floors.count)} niveaux)<br>
          Terrasses : ${esc(terraces.from || "—")} → ${esc(terraces.to || "—")}<br>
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
        <p class="meta">${esc(services.join(" • ") || "À compléter")}</p>
      </div>
    </div>

    <div class="footer">
      Map Showroom : la carte (à gauche) utilise <code>pitch</code> + <code>bearing</code> (caméra) 【3-cd406c】 et un style satellite avec labels 【4-cada63】.
    </div>
  `;
}

function map3DHTML(campus) {
  const hint = campus?.addressHint ? `(${campus.addressHint})` : "";
  return `
    <h2>🗺️ Alentours — Carte & Pins</h2>
    <p class="lead">
      Mini-carte (à droite) pour afficher les points d’intérêt avec pins (si <code>lngLat</code> est renseigné).
      La scène principale (à gauche) tourne autour du site en continu ${esc(hint)}.
    </p>

    <div class="actions" style="padding: 0 2px 12px 2px; gap:10px;">
      <button class="btn primary" id="btnOrbitOn" type="button">▶ Orbite ON</button>
      <button class="btn" id="btnOrbitOff" type="button">⏸ Orbite OFF</button>
    </div>

    <div class="item" style="padding:0; overflow:hidden;">
      <div id="map3d" style="height:320px; width:100%; border-radius:16px;"></div>
    </div>

    <div class="footer">
      Azure Maps nécessite une clé ou Entra 【5-c4feba】【6-4a9d8e】.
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
  if (state.neighborhood.ready) return;

  const container = $("#map3d");
  if (!container) return;

  // Reuse your existing module which lazy loads Azure Maps and adds POI markers
  const { map } = await initNeighborhoodMap3D(container, state.data);
  state.neighborhood.map = map;
  state.neighborhood.ready = true;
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

function esc(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escAttr(str) {
  return esc(str);
}

function num(v) {
  return (typeof v === "number" && Number.isFinite(v)) ? String(v) : "—";
}
