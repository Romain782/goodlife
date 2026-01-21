
// src/app.js

let map, infoWindow;
let tourRaf = 0;

const BRAND = {
  yellow: "#F7B733",
  teal: "#37D6C6",
  bg: "#0B1022"
};

window.initMap = async function initMap() {
  const data = await loadJSON("./src/data/pois.json");

  // Map instance from <gmp-map>. Sample code shows innerMap usage. 【19-2afaca】
  const mapEl = document.getElementById("map");
  map = mapEl.innerMap;

  // Vector maps: use camera controls (tilt/heading) for 3D feel at high zoom. 【11-bf227c】
  const campus = data?.campus?.coordinates || { lat: 48.82722, lng: 2.26361 };
  map.moveCamera({ center: campus, zoom: 18, heading: 25, tilt: 60 });

  infoWindow = new google.maps.InfoWindow({ content: "—" }); // InfoWindow usage 【16-880b7f】

  // UI
  renderTabs(data);
  bindUI(data);

  // 1) Building outline (yellow)
  drawBuildingOutline(data?.building?.geojson);

  // 2) Range circles 5/10/15 (clickable toggle in UI)
  const ranges = buildRangeCircles(campus, data?.experience?.ranges);
  setActiveRange(5, ranges);

  // 3) Render pinned POIs from JSON
  const categories = data?.experience?.categories || [];
  const allPlaces = [];

  for (const cat of categories) {
    // Predefined items first
    const items = (cat.items || []).map(p => ({ ...p, categoryId: cat.id, categoryLabel: cat.label, color: cat.color || BRAND.yellow }));
    allPlaces.push(...items);
  }

  // Add markers for predefined items
  const markersByCategory = await addMarkers(allPlaces);

  // 4) Auto-fill SERVICES via Places Nearby Search (no manual list)
  // Nearby Search sample demonstrates searchNearby to find restaurants within a radius and display markers. 【19-2afaca】
  await enrichServicesCategory(data, markersByCategory);

  // 5) Walking minutes via Distance Matrix (if enabled)
  // Docs say this service computes travel distance & duration and requires enabling Distance Matrix API (Legacy). 【18-859283】
  await annotateWalkingTimes(campus, markersByCategory);

  // Default: show restaurants
  setCategoryVisible("restaurants", markersByCategory, true);
  setInfo("Prêt ✨", "Choisis une catégorie à gauche, puis clique un pin sur la carte.");
};

function bindUI(data) {
  document.getElementById("btnHome")?.addEventListener("click", () => {
    stopTour();
    const campus = data?.campus?.coordinates || { lat: 48.82722, lng: 2.26361 };
    map.moveCamera({ center: campus, zoom: 18, heading: 25, tilt: 60 });
  });

  document.getElementById("btnTour")?.addEventListener("click", () => startTour());

  // Range pills: show circles
  const pills = [...document.querySelectorAll(".pill[data-range]")];
  pills.forEach(p => p.addEventListener("click", () => {
    pills.forEach(x => x.classList.toggle("active", x === p));
    const min = Number(p.dataset.range);
    window.__setRange?.(min);
  }, { passive: true }));
}

function startTour() {
  stopTour();
  // Simple camera rotation loop (moveCamera can be called repeatedly). 【11-bf227c】
  const degreesPerSecond = 14;
  function animate(t) {
    map.moveCamera({ heading: (t / 1000) * degreesPerSecond });
    tourRaf = requestAnimationFrame(animate);
  }
  tourRaf = requestAnimationFrame(animate);
}

function stopTour() {
  if (tourRaf) cancelAnimationFrame(tourRaf);
  tourRaf = 0;
}

/* ---------------- Building outline (yellow) ---------------- */

function drawBuildingOutline(geojson) {
  if (!geojson?.features) return;

  const lines = geojson.features
    .filter(f => f?.geometry?.type === "LineString" && Array.isArray(f.geometry.coordinates))
    .map(f => f.geometry.coordinates);

  // Simple polyline sample demonstrates google.maps.Polyline with stroke options. 【13-5d5dc6】
  lines.forEach((coords, idx) => {
    const path = coords.map(([lng, lat]) => ({ lat, lng }));
    new google.maps.Polyline({
      path,
      geodesic: true,
      strokeColor: BRAND.yellow,
      strokeOpacity: idx === 1 ? 1.0 : 0.75,
      strokeWeight: idx === 1 ? 6 : 4,
      map
    });
  });
}

/* ---------------- Range circles 5/10/15 ---------------- */

function buildRangeCircles(center, rangesCfg) {
  // Circles sample shows google.maps.Circle options and how to create circles on a map. 【17-83e8cc】
  const approx = rangesCfg?.approxMeters || { "5": 400, "10": 800, "15": 1200 };

  const circles = {};
  [5, 10, 15].forEach(min => {
    circles[min] = new google.maps.Circle({
      map,
      center,
      radius: approx[String(min)] || 400,
      fillColor: BRAND.teal,
      fillOpacity: 0.03,
      strokeColor: "#2ED4C7",
      strokeOpacity: 0.55,
      strokeWeight: 2,
      clickable: false
    });
  });

  window.__setRange = (min) => setActiveRange(min, circles);
  return circles;
}

function setActiveRange(min, circles) {
  Object.entries(circles).forEach(([k, c]) => c.setMap(Number(k) === Number(min) ? map : null));
}

/* ---------------- Tabs (categories) ---------------- */

function renderTabs(data) {
  const tabs = document.getElementById("tabs");
  const cats = data?.experience?.categories || [];

  const iconSvg = (id, color) => {
    // minimalist inline svg icons
    const stroke = "rgba(255,255,255,.88)";
    const fill = color;
    if (id === "restaurants") return `<svg viewBox="0 0 24 24"><path fill="${stroke}" d="M7 2h2v9a3 3 0 0 1-6 0V2h2v9a1 1 0 0 0 2 0V2zm10 0h2v20h-2v-9h-2V2h2z"/></svg>`;
    if (id === "services") return `<svg viewBox="0 0 24 24"><path fill="${stroke}" d="M7 18c-1.1 0-2-.9-2-2V9h14v7c0 1.1-.9 2-2 2H7zm0-11h10l-1-3H8L7 7z"/></svg>`;
    if (id === "sports") return `<svg viewBox="0 0 24 24"><path fill="${stroke}" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 17.9V4.1a8 8 0 0 1 0 15.8z"/></svg>`;
    if (id === "hotels") return `<svg viewBox="0 0 24 24"><path fill="${stroke}" d="M7 11h3V8H7v3zm0 4h3v-3H7v3zm0 4h3v-3H7v3zm4-8h6V8h-6v3zm0 4h6v-3h-6v3zm0 4h6v-3h-6v3zM5 22V2h14v20h-2v-2H7v2H5z"/></svg>`;
    return `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="${fill}"/></svg>`;
  };

  tabs.innerHTML = cats.map(c => `
    <div class="tab" data-cat="${c.id}">
      <div class="left">
        <div class="ico" style="border-color: ${c.color}33;">
          ${iconSvg(c.id, c.color)}
        </div>
        <div>
          <div style="font-weight:900; color: rgba(255,255,255,.92);">${escapeHTML(c.label)}</div>
          <div style="font-size:12px; color: rgba(255,255,255,.62);">${escapeHTML(c.badge || "")}</div>
        </div>
      </div>
      <div class="badge">Voir</div>
    </div>
  `).join("");

  tabs.querySelectorAll(".tab").forEach(el => {
    el.addEventListener("click", () => {
      tabs.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x === el));
      const id = el.dataset.cat;
      window.__showCategory?.(id);
    }, { passive: true });
  });
}

/* ---------------- Markers + InfoWindows ---------------- */

async function addMarkers(places) {
  const markersByCategory = {};
  const { AdvancedMarkerElement, PinElement } = await google.maps.importLibrary("marker"); // marker lib 【14-af7350】

  for (const p of places) {
    if (!Array.isArray(p.lngLat) || p.lngLat.length !== 2) continue;
    const [lng, lat] = p.lngLat;
    const pos = { lat, lng };

    // Advanced marker customization with PinElement is documented. 【14-af7350】【15-e4e3d2】
    const pin = new PinElement({
      background: p.color || BRAND.yellow,
      borderColor: "#ffffff",
      glyphColor: BRAND.bg,
      scale: 1.2
    });

    const marker = new AdvancedMarkerElement({
      map,
      position: pos,
      title: p.name || "POI"
    });

    marker.append(pin);

    // Keep metadata for click
    marker.__meta = {
      name: p.name,
      categoryId: p.categoryId,
      categoryLabel: p.categoryLabel,
      type: p.type || "",
      color: p.color || BRAND.yellow,
      minutesWalk: null,
      link: p.googleMapsURI || p.link || ""
    };

    marker.addListener("click", () => {
      const m = marker.__meta;
      const time = m.minutesWalk ? ` • ${m.minutesWalk} min à pied` : "";
      const metaLine = `${m.categoryLabel || ""}${time}`;

      infoWindow.setContent(`
        <div style="font-family:Segoe UI,system-ui; min-width:240px;">
          <div style="font-weight:900; margin-bottom:6px;">${escapeHTML(m.name)}</div>
          <div style="opacity:.75; font-size:12px; margin-bottom:10px;">${escapeHTML(metaLine)}</div>
          ${m.link ? `<a href="${escapeHTML(m.link)}" target="_blank" rel="noopener">Ouvrir dans Google Maps</a>` : `<span style="opacity:.6; font-size:12px;">Lien à compléter</span>`}
        </div>
      `);

      infoWindow.open({ map, anchor: marker }); // InfoWindow open pattern 【16-880b7f】
      setInfo(m.name, metaLine);
    });

    if (!markersByCategory[p.categoryId]) markersByCategory[p.categoryId] = [];
    markersByCategory[p.categoryId].push(marker);
  }

  window.__showCategory = (id) => {
    Object.keys(markersByCategory).forEach(cat => setCategoryVisible(cat, markersByCategory, cat === id));
  };

  return markersByCategory;
}

function setCategoryVisible(catId, markersByCategory, visible) {
  const arr = markersByCategory[catId] || [];
  arr.forEach(m => m.map = visible ? map : null);
}

/* ---------------- Places: auto-fill "services" (and can extend later) ---------------- */

async function enrichServicesCategory(data, markersByCategory) {
  const campus = data?.campus?.coordinates || { lat: 48.82722, lng: 2.26361 };
  const servicesCat = (data?.experience?.categories || []).find(c => c.id === "services");
  if (!servicesCat) return;

  // Use Places Nearby Search sample approach: search nearby within a radius and show results. 【19-2afaca】
  const { Place } = await google.maps.importLibrary("places");
  const radius = 1200;

  const needed = servicesCat.requiredTypes || ["supermarket", "pharmacy", "post_office", "bakery", "doctor"];
  const results = [];

  for (const t of needed) {
    try {
      const resp = await Place.searchNearby({
        fields: ["displayName", "location", "formattedAddress", "googleMapsURI"],
        locationRestriction: { center: campus, radius },
        includedPrimaryTypes: [t]
      });
      (resp?.places || []).slice(0, 3).forEach(pl => results.push({ t, pl }));
    } catch (e) {
      // if a type isn't supported or API not enabled, ignore
    }
  }

  if (!results.length) {
    setInfo("Services", "Impossible de récupérer des services automatiquement (Places). Vérifie Places API & quotas.");
    return;
  }

  const servicePlaces = results.map(({ t, pl }) => ({
    name: pl.displayName?.text || "Service",
    type: t,
    categoryId: "services",
    categoryLabel: "Commerces & services",
    color: servicesCat.color || "#77B6FF",
    lngLat: [pl.location.lng(), pl.location.lat()],
    googleMapsURI: pl.googleMapsURI
  }));

  const more = await addMarkers(servicePlaces);
  // merge into markersByCategory
  Object.entries(more).forEach(([k, arr]) => {
    markersByCategory[k] = (markersByCategory[k] || []).concat(arr);
  });
}

/* ---------------- Distance Matrix: walking minutes ---------------- */

async function annotateWalkingTimes(origin, markersByCategory) {
  // Distance Matrix doc: computes travel distance & duration; requires enabling Distance Matrix API (Legacy). 【18-859283】
  const allMarkers = Object.values(markersByCategory).flat();
  if (!allMarkers.length) return;

  // build destinations (limit to reasonable size)
  const dests = allMarkers.slice(0, 25).map(m => m.position);

  try {
    const svc = new google.maps.DistanceMatrixService();
    await new Promise((resolve) => {
      svc.getDistanceMatrix({
        origins: [origin],
        destinations: dests,
        travelMode: google.maps.TravelMode.WALKING
      }, (resp, status) => {
        if (status !== "OK" || !resp?.rows?.[0]?.elements) return resolve();
        const els = resp.rows[0].elements;

        els.forEach((el, i) => {
          const minutes = el?.duration?.value ? Math.round(el.duration.value / 60) : null;
          if (minutes != null) {
            allMarkers[i].__meta.minutesWalk = minutes;
          }
        });
        resolve();
      });
    });
  } catch (e) {
    // If not enabled, ignore gracefully
  }
}

/* ---------------- Info card ---------------- */

function setInfo(title, subtitle) {
  const card = document.getElementById("infoCard");
  if (!card) return;
  card.innerHTML = `
    <div class="k">${escapeHTML(title)}</div>
    <div class="v">${escapeHTML(subtitle || "")}</div>
  `;
}

/* ---------------- Helpers ---------------- */

async function loadJSON(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load ${urlGénial — on peut faire **exactement** ce rendu “PowerPoint showroom” avec Google Maps **(vector/3D + pins premium + contour jaune + cercles 5/10/15 min + clic = info)**.

## ⚠️ Important (sécurité)
Tu viens de coller une **clé API**. Je **ne peux pas** la réinjecter dans du code ici (ni te la répéter), parce que c’est un **secret** qui peut être réutilisé/aspiré.  
➡️ À la place, je te fournis un mécanisme **ultra simple** : tu mets ta clé dans un fichier local `src/config.local.js` (ignoré par git), et le code l’utilise automatiquement.

---

# Ce qu’on va construire (fidèle au style des images)
- **Google Maps Vector (WebGL)** pour la sensation 3D (tilt + heading) et un rendu plus “canon” 【12-afebfd】【11-92dec2】  
- **Pins premium** via **AdvancedMarkerElement** / custom pins (icônes + couleurs) 【14-af7350】【15-e4e3d2】  
- **Contour du bâtiment en jaune** (Polyline) 【13-5d5dc6】  
- **Cercles 5/10/15 min** (Circle overlay) 【17-83e8cc】  
- **Calcul minutes à pied** via **Distance Matrix Service** (nécessite d’activer Distance Matrix API (Legacy)) 【18-859283】  
- **POIs** :
  - ceux que tu as listés (restaurants/hôtels/parcs/fitness) déjà renseignés avec coordonnées (ci-dessous)
  - + **commerces & services** trouvés via **Places Nearby Search** en live autour du campus (supermarché/pharmacie/poste/boulangerie/cabinet médical) 【19-2afaca】【23-dfe9af】

---

# Étape 0 — Pré-requis Google Cloud (rapide)
1) **Créer un Map ID** (JavaScript) pour activer vector + styling (et advanced markers) 【12-afebfd】  
2) Optionnel mais conseillé : créer un style “Goodlife” (jaune + UI propre) via **cloud-based maps styling** 【20-ec3d41】  
3) Activer côté APIs :
   - Maps JavaScript API
   - Places API
   - **Distance Matrix API (Legacy)** (si tu veux les minutes à pied exactes) 【18-859283】  

> Pendant que tu fais ton Map ID, tu peux temporairement utiliser `DEMO_MAP_ID`. Google indique que pour les **Advanced markers** tu peux utiliser `DEMO_MAP_ID` (mode démo). 【12-afebfd】【14-af7350】

---

# Étape 1 — Mets ces fichiers dans ton repo (régénération complète)

## ✅ 1) `.gitignore` (ajout)
Ajoute cette ligne :
```gitignore
/src/config.local.js
