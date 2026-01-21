
/**
 * Good Life — Azure Maps module
 * File: /src/map/azuremaps.js
 *
 * Responsibilities:
 * 1) Lazy-load Azure Maps Web SDK v3 from CDN. 【1-24b364】【2-b24f15】
 * 2) Create a “3D-feel” neighborhood map using camera options (pitch/bearing/zoom). 【4-93a166】
 * 3) Render POIs using HtmlMarker + Popup and click-to-toggle popup. 【5-4fd8b7】
 * 4) Centralize auth wiring (subscriptionKey / sas / Entra placeholders). 【6-1e43fb】【7-913d8a】
 *
 * Note:
 * - For true 3D overlays (Three.js/Babylon/Deck.gl), Azure Maps sample gallery provides custom 2D/3D WebGL layers. 【8-bb0fb3】
 */

/** @type {{ loaded: boolean }} */
const _sdkState = { loaded: false };

const CDN_CSS = "https://atlas.microsoft.com/sdk/javascript/mapcontrol/3/atlas.min.css"; // 【1-24b364】
const CDN_JS  = "https://atlas.microsoft.com/sdk/javascript/mapcontrol/3/atlas.min.js";  // 【1-24b364】

/**
 * Load Azure Maps Web SDK v3 (CSS + JS) once.
 * Uses the globally hosted CDN references described in Microsoft Learn. 【1-24b364】【2-b24f15】
 */
export async function ensureAzureMapsLoaded() {
  if (_sdkState.loaded) return;

  await Promise.all([loadCSS(CDN_CSS), loadScript(CDN_JS)]);
  if (typeof atlas === "undefined") {
    throw new Error("Azure Maps SDK failed to load (global 'atlas' not found).");
  }
  _sdkState.loaded = true;
}

/**
 * Create an Azure Maps instance with a “3D-ish” camera (pitch + bearing).
 * - Map styles include 'satellite_road_labels' per supported styles doc. 【3-bc8ff8】
 * - Camera options include center/zoom/pitch/bearing. 【4-93a166】
 *
 * @param {HTMLElement|string} container - element or element id
 * @param {object} options
 * @param {[number, number]} options.centerLngLat
 * @param {number} options.zoom
 * @param {number} options.pitch
 * @param {number} options.bearing
 * @param {string} options.style
 * @param {object} options.auth - auth settings
 * @returns {atlas.Map}
 */
export function create3DMap(container, options) {
  if (typeof atlas === "undefined" || !atlas.Map) {
    throw new Error("Azure Maps SDK not ready. Call ensureAzureMapsLoaded() first.");
  }

  const el = typeof container === "string" ? document.getElementById(container) : container;
  if (!el) throw new Error("Map container not found.");

  const {
    centerLngLat = [2.0, 48.8],
    zoom = 15.2,
    pitch = 60,
    bearing = 20,
    style = "satellite_road_labels",
    auth = {}
  } = options || {};

  // AuthOptions interface supports subscriptionKey, clientId, getToken and authType. 【7-913d8a】
  const authOptions = buildAuthOptions(auth);

  const map = new atlas.Map(el, {
    center: centerLngLat,
    zoom,
    pitch,
    bearing,
    style,     // e.g., 'satellite_road_labels' (supported). 【3-bc8ff8】
    view: "Auto",
    authOptions
  });

  return map;
}

/**
 * Add POIs as HtmlMarkers with Popup and click-to-toggle.
 * HtmlMarker supports options like color/text/position/popup and togglePopup() usage. 【5-4fd8b7】
 *
 * @param {atlas.Map} map
 * @param {Array} categories - state.data.categories (from pois.json)
 * @param {object} [opts]
 * @param {(poi:any, category:any, idx:number)=>string} [opts.popupHtml]
 * @param {boolean} [opts.reusePopup] - if true, uses a single Popup instance (reduces DOM churn)
 */
export function addPOIMarkers(map, categories, opts = {}) {
  if (!map) return;

  const popupHtml = opts.popupHtml || defaultPopupHtml;
  const reusePopup = !!opts.reusePopup;

  let sharedPopup = null;
  if (reusePopup) {
    sharedPopup = new atlas.Popup({ pixelOffset: [0, -30] });
  }

  const points = flattenPois(categories);

  // If no coordinates yet, do nothing (map still shows).
  if (!points.length) return;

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

    // Click: toggle popup (pattern documented). 【5-4fd8b7】
    map.events.add("click", marker, () => {
      if (reusePopup) {
        popup.setOptions({ content, position: p.lngLat });
        popup.open(map);
      } else {
        marker.togglePopup();
      }
    });
  });
}

/**
 * High-level helper: init the 3D neighborhood map and add markers when ready.
 *
 * @param {string|HTMLElement} container
 * @param {object} data - loaded pois.json
 * @returns {Promise<{map: atlas.Map}>}
 */
export async function initNeighborhoodMap3D(container, data) {
  await ensureAzureMapsLoaded();

  const cfg = data?.map3d || {};
  const cam = cfg?.camera || {};
  const style = cfg?.style || "satellite_road_labels"; // supported built-in styles 【3-bc8ff8】

  const map = create3DMap(container, {
    centerLngLat: cam.centerLngLat || [2.0, 48.8],
    zoom: cam.zoom ?? 15.2,
    pitch: cam.pitch ?? 60,
    bearing: cam.bearing ?? 20,
    style,
    auth: cfg?.auth || {}
  });

  map.events.add("ready", () => {
    addPOIMarkers(map, data?.categories || [], { reusePopup: true });
  });

  return { map };
}

/* ----------------------- Auth helpers ----------------------- */

/**
 * Azure Maps supports Shared Key, Microsoft Entra ID and SAS token auth. 【6-1e43fb】
 * The AuthenticationOptions interface defines authType, subscriptionKey, clientId, getToken, etc. 【7-913d8a】
 *
 * @param {object} authConfig - comes from pois.json map3d.auth
 * @returns {object} authOptions
 */
function buildAuthOptions(authConfig) {
  // Expected structure from pois.json:
  // authConfig = { method: 'to_configure', placeholders: { subscriptionKey, clientId, tokenServiceUrl } }
  const placeholders = authConfig?.placeholders || {};
  const subscriptionKey = placeholders.subscriptionKey;
  const clientId = placeholders.clientId;
  const tokenServiceUrl = placeholders.tokenServiceUrl;

  // DEV/POC: subscription key (Shared Key auth). 【6-1e43fb】
  if (subscriptionKey && subscriptionKey !== "PUT_YOUR_AZURE_MAPS_KEY_HERE_OR_USE_ENTRA") {
    return { authType: "subscriptionKey", subscriptionKey };
  }

  // SAS / anonymous style token callback (token fetched from your endpoint). 【7-913d8a】【2-b24f15】
  // NOTE: the Learn sample shows SAS auth using getToken to fetch a token from a service. 【2-b24f15】
  if (tokenServiceUrl && clientId) {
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

  // Entra ID auth requires an AAD app context / msal wiring.
  // We intentionally do NOT implement it here; we just keep the placeholder structure.
  // The doc explains Entra authentication conceptually. 【6-1e43fb】
  return {
    authType: "anonymous",
    clientId: clientId || "",
    getToken: (resolve) => resolve("")
  };
}

/* ----------------------- Data helpers ----------------------- */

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
  const walk = typeof poi.walkTimeMin === "number" ? ` • ${poi.walkTimeMin} min` : "";
  const cat = poi.categoryLabel || poi.categoryId || "";
  const link = poi.links?.maps || poi.links?.website || "";

  return `
    <div style="padding:10px; min-width:220px;">
      <div style="font-weight:800; margin-bottom:6px;">${escapeHTML(poi.name || `POI #${idx + 1}`)}</div>
      <div style="opacity:.75; font-size:12px; margin-bottom:8px;">
        ${escapeHTML(cat)}${walk}
      </div>
      ${link ? `<a href="${escapeAttr(link)}" target="_blank" rel="noopener">Ouvrir</a>` : `<span style="opacity:.6; font-size:12px;">Lien à compléter</span>`}
    </div>
  `;
}

/* ----------------------- Loader helpers ----------------------- */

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
``
