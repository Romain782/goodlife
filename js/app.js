import { CONFIG } from './config.js';

let map;
let markers = [];
let isRotating = true;
let animationFrameId;

async function initApp() {
    console.log("Démarrage Good Place (Version Clean 3D)...");
    
    try {
        // Chargement des données
        const [buildingData, poisData] = await Promise.all([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json())
        ]);
        
        initMap(buildingData, poisData);
    } catch (e) {
        console.error("Erreur:", e);
        alert("Erreur chargement données");
    }
}

function initMap(buildingGeoJson, poisList) {
    // 1. Création Carte
    map = new atlas.Map('myMap', {
        center: CONFIG.center,
        zoom: CONFIG.zoom,
        pitch: CONFIG.pitch,
        style: 'satellite_road_labels', // Fond Satellite
        enableElevation: true, // Relief activé
        view: 'Auto',
        authOptions: {
            authType: 'subscriptionKey',
            subscriptionKey: CONFIG.azureMapsKey
        }
    });

    map.events.add('ready', function () {
        
        // --- SOURCE 1 : LE BATIMENT GOODLIFE (Le seul en Jaune) ---
        var sourceBuilding = new atlas.source.DataSource();
        map.sources.add(sourceBuilding);
        sourceBuilding.add(buildingGeoJson);

        // Couche 3D JAUNE uniquement pour Goodlife
        map.layers.add(new atlas.layer.PolygonExtrusionLayer(sourceBuilding, null, {
            base: 0,
            height: 48, // Hauteur du héros
            fillColor: '#E8AA24', // Jaune Goodlife
            fillOpacity: 0.9 // Bien opaque pour ressortir
        }));


        // --- SOURCE 2 : L'ENVIRONNEMENT (Ville Blanche 3D) ---
        // On récupère les bâtiments de Microsoft en vecteurs
        var sourceCity = new atlas.source.VectorTileSource(null, {
            tiles: ['https://atlas.microsoft.com/map/tile/pbf?api-version=2.0&zoom={z}&x={x}&y={y}&tilesetId=microsoft.base.road&language=en-US&subscription-key=' + CONFIG.azureMapsKey],
            minZoom: 15
        });
        map.sources.add(sourceCity);

        // Couche 3D BLANCHE FANTÔME pour le reste de la ville
        map.layers.add(new atlas.layer.PolygonExtrusionLayer(sourceCity, null, {
            sourceLayer: 'building',
            base: 0,
            height: ['interpolate', ['linear'], ['zoom'], 15, 0, 16, ['get', 'height']], // Vraie hauteur des immeubles
            fillColor: '#ffffff', // Blanc
            fillOpacity: 0.3 // Transparent pour voir le sol satellite (Style Image 2)
        }));


        // --- SOURCE 3 : UI & CERCLES (Juste des lignes !) ---
        var sourceUI = new atlas.source.DataSource();
        map.sources.add(sourceUI);

        // Générer les cercles
        const circle5 = createGeoJSONCircle(CONFIG.center, 0.4); // 400m
        const circle10 = createGeoJSONCircle(CONFIG.center, 0.8); // 800m
        const circle15 = createGeoJSONCircle(CONFIG.center, 1.2); // 1.2km
        sourceUI.add([circle5, circle10, circle15]);

        // Couche LIGNE BLANCHE (Pas d'extrusion ici !)
        map.layers.add(new atlas.layer.LineLayer(sourceUI, null, {
            strokeColor: '#FFFFFF',
            strokeWidth: 2,
            strokeOpacity: 0.8
        }));
        
        // Ajouter les étiquettes de temps sur les cercles
        // (Pour faire propre, on ajoute des points invisibles avec du texte)
        var labelPoints = [
            new atlas.data.Feature(new atlas.data.Point([CONFIG.center[0], CONFIG.center[1] + 0.0036]), { "text": "5 min" }),
            new atlas.data.Feature(new atlas.data.Point([CONFIG.center[0], CONFIG.center[1] + 0.0072]), { "text": "10 min" }),
            new atlas.data.Feature(new atlas.data.Point([CONFIG.center[0], CONFIG.center[1] + 0.0108]), { "text": "15 min" })
        ];
        sourceUI.add(labelPoints);
        
        map.layers.add(new atlas.layer.SymbolLayer(sourceUI, null, {
            iconOptions: { image: 'none' }, // Pas d'icône
            textOptions: {
                textField: ['get', 'text'],
                color: '#FFFFFF',
                size: 14,
                haloColor: '#000000',
                haloWidth: 2,
                offset: [0, -10]
            },
            filter: ['has', 'text'] // Appliquer seulement aux points de texte
        }));


        // --- D. POIs & START ---
        createHtmlMarkers(poisList);
        startRotation();
    });

    // Interactions
    map.events.add('mousedown', stopRotation);
    map.events.add('touchstart', stopRotation);
}

// --- LOGIQUE ROTATION ---
function startRotation() {
    if (!isRotating) return;
    const animate = () => {
        if (!isRotating) return;
        const cam = map.getCamera();
        map.setCamera({ bearing: (cam.bearing + 0.1) % 360 });
        animationFrameId = requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
}

function stopRotation() { isRotating = false; cancelAnimationFrame(animationFrameId); }

// --- OUTILS CERCLES ---
function createGeoJSONCircle(center, radiusInKm, points = 64) {
    var coords = { latitude: center[1], longitude: center[0] };
    var km = radiusInKm;
    var ret = [];
    var distanceX = km / (111.320 * Math.cos(coords.latitude * Math.PI / 180));
    var distanceY = km / 110.574;

    var theta, x, y;
    for (var i = 0; i < points; i++) {
        theta = (i / points) * (2 * Math.PI);
        x = distanceX * Math.cos(theta);
        y = distanceY * Math.sin(theta);
        ret.push([coords.longitude + x, coords.latitude + y]);
    }
    ret.push(ret[0]); 
    return { type: "Feature", geometry: { type: "Polygon", coordinates: [ret] } };
}

// --- MARQUEURS ---
function createHtmlMarkers(list) {
    list.forEach(poi => {
        const div = document.createElement('div');
        div.className = 'custom-marker';
        let icon = "fa-map-marker-alt";
        if(poi.type === 'restaurant') icon = "fa-utensils";
        if(poi.type === 'hotel') icon = "fa-bed";
        if(poi.type === 'shop') icon = "fa-shopping-basket";
        if(poi.type === 'park') icon = "fa-tree";
        div.innerHTML = `<i class="fas ${icon}"></i>`;
        
        const m = new atlas.HtmlMarker({ htmlContent: div, position: poi.coords, pixelOffset: [0, -20] });
        m.properties = poi;
        div.addEventListener('click', () => { stopRotation(); showInfoCard(poi); });
        
        map.markers.add(m);
        markers.push(m);
    });
}

// --- UI ---
window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    markers.forEach(m => map.markers.add(m));
    map.setCamera({ center: CONFIG.center, zoom: CONFIG.zoom, pitch: CONFIG.pitch, duration: 1500, type: 'fly' });
    setTimeout(() => { isRotating = true; startRotation(); }, 1600);
};

window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event && event.currentTarget) event.currentTarget.classList.add('active');
    map.markers.clear();
    markers.forEach(m => { if(m.properties.type === cat) map.markers.add(m); });
    map.setCamera({ pitch: 45, zoom: 16, duration: 1000, type: 'fly' });
};

function showInfoCard(p) {
    document.getElementById('infoCard').classList.add('visible');
    document.getElementById('cardTitle').innerText = p.name;
    document.getElementById('cardTime').innerText = p.time || "5 min";
    document.getElementById('cardDesc').innerText = p.desc || "";
    document.getElementById('cardImg').style.backgroundImage = `url(${p.img || 'https://via.placeholder.com/300'})`;
}

initApp();
