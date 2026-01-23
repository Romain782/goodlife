// /src/loader.js
(function () {
  const key = window.GMAPS_API_KEY;
  if (!key) {
    console.error("[Goodlife] API key missing (check src/config.local.js)");
    return;
  }

  window.initMap = async function () {
    const mod = await import("./app.js");
    await mod.initGoodlifeApp();
  };

  const s = document.createElement("script");
  s.src =
    "https://maps.googleapis.com/maps/api/js" +
    `?key=${encodeURIComponent(key)}` +
    `&callback=initMap` +
    `&v=weekly` +
    `&libraries=marker,geometry` +
    `&loading=async`;
  s.defer = true;
  document.head.appendChild(s);
})();
