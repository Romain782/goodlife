// src/loader.js
const key = window.GMAPS_API_KEY;
if (!key || key.includes("PASTE_")) {
  console.error("[Goodlife] Missing API key. Create src/config.local.js from src/config.example.js");
}

const mapIds = window.GMAPS_MAP_ID ? String(window.GMAPS_MAP_ID) : "DEMO_MAP_ID";

const script = document.createElement("script");
script.src =
  "https://maps.googleapis.com/maps/api/js" +
  `?key=${encodeURIComponent(key)}` +
  `&callback=initMap` +
  `&v=weekly` +
  `&libraries=marker,places`;
script.defer = true;
document.head.appendChild(script);

// Expose mapId for app.js
window.__GOODLIFE_MAP_ID__ = mapIds;
