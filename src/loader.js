// src/loader.js
(function () {
  const key = window.GMAPS_API_KEY;
  const mapId = window.GMAPS_MAP_ID || "DEMO_MAP_ID";

  if (!key) {
    console.error("[Goodlife] API key missing (check src/config.local.js)");
    return;
  }

  // Callback visible pour Google Maps
  window.initMap = async function () {
    try {
      const mod = await import("./app.js");
      await mod.initGoodlifeApp({ mapId });
    } catch (err) {
      console.error("[Goodlife] App init failed:", err);
      const card = document.getElementById("infoCard");
      if (card) {
        card.innerHTML = `<div class="k">Erreur</div><div class="v">${err.message}</div>`;
      }
    }
  };

  const s = document.createElement("script");
  s.src =
    "https://maps.googleapis.com/maps/api/js" +
    `?key=${encodeURIComponent(key)}` +
    `&callback=initMap` +
    `&v=weekly` +
    `&libraries=marker,places` +
    `&loading=async`;
  s.defer = true;

  document.head.appendChild(s);
})();
