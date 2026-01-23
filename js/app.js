import { CONFIG } from './config.js';

let map;
let markers = [];
let isRotating = true;
let animationFrameId;

async function initApp() {
    console.log("Démarrage Good Place (Fix Minions)...");
    try {
        const [buildingData, poisData] = await Promise.all([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json())
        ]);
        initMap(buildingData, poisData);
    } catch (e) {
        console.error("Erreur:", e);
    }
}

function initMap(buildingGeoJson, poisList) {
    // 1. Initialisation Carte
    map = new atlas.Map('myMap', {
        center: CONFIG.center,
        zoom: CONFIG.zoom,
        pitch: CONFIG.pitch,
        style: 'satellite_road_labels', // Vue Satellite
        enableElevation: true, // Relief
        view: 'Auto',
        authOptions: {
            authType: 'subscriptionKey',
            subscriptionKey: CONFIG.azureMapsKey
        }
    });

    map.events.add('ready', function () {
        
        // ============================================================
        // COUCHE 1 : VILLE 3D (BLANCHE / FANTÔME)
        // ============================================================
        // On charge les données vectorielles Microsoft (Building outlines)
        var sourceCity = new atlas.source.VectorTileSource(null, {
            tiles: ['https://atlas.microsoft.com/map/tile/pbf?api-version=2.0&zoom={z}&x={x}&y={y}&tilesetId=microsoft.base.road&language=en-US&subscription-key=' + CONFIG.azureMapsKey],
            minZoom: 13
        });
        map.sources.add(sourceCity);

        // On extrude TOUS les bâtiments en blanc semi-transparent
        var layerCity = new atlas.layer.PolygonExtrusionLayer(sourceCity, null, {
            sourceLayer: 'building',
            base: 0,
            // Hauteur : on force une hauteur minimale pour que la 3D existe
            height: ['interpolate', ['linear'], ['zoom'], 
                     14, 0, 
                     15, ['coalesce', ['get', 'height'], 15] // Si pas de hauteur, 15m par défaut
            ],
            fillColor: '#FFFFFF', 
            fillOpacity: 0.4 // Transparence pour voir la photo satellite au sol
        });
        map.layers.add(layerCity);


        // ============================================================
        // COUCHE 2 : LE BÂTIMENT GOODLIFE (JAUNE)
        // ============================================================
        // DataSource séparée -> Pas de mélange !
        var sourceBuilding = new atlas.source.DataSource();
        map.sources.add(sourceBuilding);
        sourceBuilding.add(buildingGeoJson);

        var layerBuilding = new atlas.layer.PolygonExtrusionLayer(sourceBuilding, null, {
            base: 0,
            height: 50, // On le fait dépasser
            fillColor: '#E8AA24', // JAUNE
            fillOpacity: 0.9, // Opaque
            strokeColor: '#FFFFFF',
            strokeWidth: 2
        });
        map.layers.add(layerBuilding);


        // ============================================================
        // COUCHE 3 : CERCLES DE DISTANCE (LIGNES BLANCHES)
        // ============================================================
        // DataSource encore séparée !
        var sourceCircles = new atlas.source.DataSource();
        map.sources.add(sourceCircles);

        // Création des cercles (Géométrie)
        const circles = [
            createGeoJSONCircle(CONFIG.center, 0.4), // 5 min
            createGeoJSONCircle(CONFIG.center, 0.8), // 10 min
            createGeoJSONCircle(CONFIG.center, 1.2)  // 15 min
        ];
        sourceCircles.add(circles);

        // IMPORTANT : On utilise un LineLayer (juste le trait), pas un PolygonLayer (remplissage)
        map.layers.add(new atlas.layer.LineLayer(sourceCircles, null, {
            strokeColor: '#FFFFFF',
            strokeWidth: 4,
            strokeOpacity: 0.9
        }));

        // Ajout du Texte "5 min"
        sourceCircles.add([
            new atlas.data.Feature(new atlas.data.Point([CONFIG.center[0], CONFIG.center[1] + 0.0036]), { "label": "5 min" }),
            new atlas.data.Feature(new atlas.data.Point([CONFIG.center[0], CONFIG.center[1] + 0.0072]), { "label": "10 min" }),
            new atlas.data.Feature(new atlas.data.Point([CONFIG.center[0], CONFIG.center[1] + 0.0108]), { "label": "15 min" })
        ]);

        map.layers.add(new atlas.layer.SymbolLayer(sourceCircles, null, {
            iconOptions: { image: 'none' },
            textOptions: {
                textField: ['get', 'label'],
                color: '#FFFFFF',
                size: 14,
                haloColor: '#000000',
                haloWidth: 3,
                offset: [0, -10]
            },
            filter: ['has', 'label']
        }));


        // ============================================================
        // FINITION
        // ============================================================
        createHtmlMarkers(poisList);
        startRotation();
    });

    map.events.add('mousedown', stopRotation);
    map.events.add('touchstart', stopRotation);
}

// --- UTILS ---
function createGeoJSONCircle(center, km, points = 64) {
    var coords = { lat: center[1], lng: center[0] };
    var ret = [];
    var dX = km / (111.320 * Math.cos(coords.lat * Math.PI / 180));
    var dY = km / 110.574;
    for (var i = 0; i < points; i++) {
        var theta = (i / points) * (2 * Math.PI);
        ret.push([coords.lng + (dX * Math.cos(theta)), coords.lat + (dY * Math.sin(theta))]);
    }
    ret.push(ret[0]);
    return { type: "Feature", geometry: { type: "Polygon", coordinates: [ret] } };
}

function startRotation() {
    if (!isRotating) return;
    const animate = () => {
        if (!isRotating) return;
        const c = map.getCamera();
        map.setCamera({ bearing: (c.bearing + 0.1) % 360 });
        animationFrameId = requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
}
function stopRotation() { isRotating = false; cancelAnimationFrame(animationFrameId); }

function createHtmlMarkers(list) {
    list.forEach(poi => {
        const d = document.createElement('div');
        d.className = 'custom-marker';
        let i = "fa-map-marker-alt";
        if(poi.type==='restaurant') i="fa-utensils"; if(poi.type==='hotel') i="fa-bed";
        if(poi.type==='shop') i="fa-shopping-basket"; if(poi.type==='park') i="fa-tree";
        d.innerHTML = `<i class="fas ${i}"></i>`;
        
        const m = new atlas.HtmlMarker({ htmlContent: d, position: poi.coords, pixelOffset: [0, -20] });
        m.properties = poi;
        d.addEventListener('click', () => { stopRotation(); showInfoCard(poi); });
        map.markers.add(m); markers.push(m);
    });
}

// --- UI EXPORT ---
window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };
window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    map.markers.clear(); markers.forEach(m => map.markers.add(m));
    map.setCamera({ center: CONFIG.center, zoom: CONFIG.zoom, pitch: CONFIG.pitch, duration: 1500, type: 'fly' });
    setTimeout(() => { isRotating = true; startRotation(); }, 1600);
};
window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');
    map.markers.clear();
    markers.forEach(m => { if(m.properties.type === cat) map.markers.add(m); });
    map.setCamera({ pitch: 45, zoom: 16, duration: 1000, type: 'fly' });
};
function showInfoCard(p) {
    const c = document.getElementById('infoCard');
    document.getElementById('cardTitle').innerText = p.name;
    document.getElementById('cardTime').innerText = p.time || "5 min";
    document.getElementById('cardDesc').innerText = p.desc || "";
    document.getElementById('cardImg').style.backgroundImage = `url(${p.img || 'https://via.placeholder.com/300'})`;
    c.classList.add('visible');
}

initApp();
