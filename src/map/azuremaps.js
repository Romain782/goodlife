
/**
 * Good Life — Azure Maps module
 * File: /src/map/azuremaps.js
 *
 * - Lazy-load Azure Maps Web SDK v3 from CDN
 * - Create map with a "3D feel" using pitch/bearing
 * - Render POIs with HtmlMarker + Popup
 */

const _sdkState = { loaded: false };

const CDN_CSS = "https://atlas.microsoft.com/sdk/javascript/mapcontrol/3/atlas.min.css";
const CDN_JS  = "https://atlas.microsoft.com/sdk/javascript/mapcontrol/3/atlas.min.js";

export async function ensureAzureMapsLoaded() {
  if (_sdkState.loaded) return;
  await Promise.all([loadCSS(CDN_CSS), loadScript(CDN_JS)]);
  if (typeof atlas === "undefined") {
    throw new Error("Azure Maps SDK failed to load (global 'atlas' not found).");
  }
  _sdkState.loaded = true;
}

export function create3DMap(container, options = {}) {
  if (typeof atlas === "undefined" || !atlas.Map) {
    throw new Error("Azure Maps SDK not ready. Call ensureAzureMapsLoaded() first.");
  }

  const el = typeof container === "string" ? document.getElementById(container) : container;
  if (!el) throw new Error("Map container not found.");

  const {
    centerLngLat = [2.26361, 48.82722],
    zoom = 16.8,
    pitch = 70,
    bearing = 25,
    style = "satellite_road_labels",
    auth = {}
  } = options;

  const authOptions = buildAuthOptions(auth);

  return new atlas.Map(el, {
    center: centerLngLat,
    zoom,
    pitch,
    bearing,
    style,
    view: "Auto",
    authOptions
  });
}

export function addPOIMarkers(map, categories = [], opts = {}) {
  if (!map) return;

  const points = flattenPois(categories);
  if (!points.length) return;

  const popupHtml = opts.popupHtml || defaultPopupHtml;
  const reusePopup = !!opts.reusePopup;
  const sharedPopup = reusePopup ? new atlas.Popup({ pixelOffset: [0, -30] }) : null;

  points.forEach((p, idx) => {
    const content = popupHtml(p, idx);

    const popup = reusePopup
      ? sharedPopup
      : new atlas.Popup({ content, pixelOffset: [0, -30] });

    const marker = new atlas.HtmlMarker({
      color: "DodgerBlue",
      text: String(idx + 1),
      position: p.lngLat,
      popup: reusePopup ? undefined : popup
    });

    map.markers.add(marker);

    map.events.add("click", marker, () => {
      if (reusePopup) {
        sharedPopup.setOptions({ content, position: p.lngLat });
        sharedPopup.open(map);
      } else {
        marker.togglePopup();
      }
    });
  });
}

export async function initNeighborhoodMap3D(container, data) {
  await ensureAzureMapsLoaded();

  const cfg = data?.map3d || {};
  const cam = cfg.camera || {};
  const style = cfg.style || "satellite_road_labels";

  const map = create3DMap(container, {
    centerLngLat: cam.centerLngLat || data?.campus?.coordinates?.lngLat || [2.26361, 48.82722],
    zoom: cam.zoom ?? 16.8,
    pitch: cam.pitch ?? 70,
    bearing: cam.bearing ?? 25,
    style,
    auth: cfg.auth || {}
  });

  map.events.add("ready", () => {
    addPOIMarkers(map, data?.categories || [], { reusePopup: true });
  });

  return { map };
}

/* ---------------- Auth helpers ---------------- */

function buildAuthOptions(authConfig = {}) {
  // Expected structure in pois.json:
  // authConfig = { method: "SharedKey", placeholders: { subscriptionKey: "..." } }

  const method = String(authConfig.method || "").toLowerCase();
  const placeholders = authConfig.placeholders || {};

  const subscriptionKey = placeholders.subscriptionKey;
  const clientId = placeholders.clientId;
  const tokenServiceUrl = placeholders.tokenServiceUrl;

  // Shared Key (subscription key)
  if ((method === "sharedkey" || method === "subscriptionkey" || method === "") && subscriptionKey) {
    // Placeholder protection: treat obvious placeholders as "not configured"
    if (!String(subscriptionKey).startsWith("PUT_")) {
      return { authType: "subscriptionKey", subscriptionKey };
    }
  }

  // Token endpoint (anonymous + getToken callback)
  if (method === "sastoken" && clientId && tokenServiceUrl) {
    return {
      authType: "anonymous",
      clientId,
      getToken: async (resolve, reject) => {
        try {
          const r = await fetch(tokenServiceUrl, { method: "GET" });
          const t = await r.text();
          resolve(t);
        } catch (e) {
          reject(e);
        }
      }
    };
  }

  // Default fallback (won't load tiles until configured)
  return {
    authType: "anonymous",
    clientId: clientId || "",
    getToken: (resolve) => resolve("")
  };
}

/* ---------------- Data helpers ---------------- */

function flattenPois(categories = []) {
  const out = [];
  for (const cat of categories) {
    const items = cat?.items || [];
    for (const it of items) {
      if (Array.isArray(it.lngLat) && it.lngLat.length === 2) {
        out.push({
          id: it.id,
          name: it.name,
          categoryId: cat.id,
          categoryLabel: cat.label,
          walkTimeMin: it.walkTimeMin,
          lngLat: it.lngLat,
          links: it.links || {}
        });
      }
    }
  }
  return out;
}

function defaultPopupHtml(poi, idx) {
  const walk = (typeof poi.walkTimeMin === "number") ? ` • ${poi.walkTimeMin} min` : "";
  const cat  = poi.categoryLabel || poi.categoryId || "";
  const link = poi.links?.maps || poi.links?.website || "";

  return `
    <div style="padding:10px; min-width:220px;">
      <div style="font-weight:800; margin-bottom:6px;">
        ${escapeHTML(poi.name || `POI #${idx + 1}`)}
      </div>
      <div style="opacity:.75; font-size:12px; margin-bottom:8px;">
        ${escapeHTML(cat)}${walk}
      </div>
      ${
        link
          ? `<a href="${escapeAttr(link)}" target="_blank" rel="noopener">Ouvrir</a>`
          : `<span style="opacity:.6; font-size:12px;">Lien à compléter</span>`
      }
    </div>
  `;
}

/* ---------------- Loader helpers ---------------- */

function loadCSS(href) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`link[href="${href}"]`)) return resolve();
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.onload = resolve;
    link.onerror = reject;
    document.head.appendChild(link);
  });
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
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
  return escapeHTML(str);
}
