// src/app.js

export async function initGoodlifeApp({ mapId }) {
  const mapEl = document.getElementById("gmap");
  if (!mapEl) throw new Error("gmp-map introuvable");

  mapEl.setAttribute("map-id", mapId);

  const map = mapEl.innerMap;
  if (!map) throw new Error("innerMap non disponible");

  const center = { lat: 48.82722, lng: 2.26361 };

  map.setCenter(center);
  map.setZoom(18);

  try {
    map.moveCamera({ center, zoom: 18, heading: 25, tilt: 55 });
  } catch {}
}
