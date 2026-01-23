import { CONFIG } from './config.js';

let map, datasource;
let markers = [];
let isRotating = true;
let animationFrameId;

// --- 1. INITIALISATION ---
async function initApp() {
    console.log("Démarrage Azure Maps 3D...");
    
    try {
        const [buildingData, poisData] = await Promise.all([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json())
        ]);
        
        initMap(buildingData, poisData);
    } catch (e) {
        console.error("Erreur chargement:", e);
    }
}

function initMap(buildingGeoJson, poisList) {
    // Création de la carte
    map = new atlas.Map('myMap', {
        center: CONFIG.center,
        zoom: CONFIG.zoom,
        pitch: CONFIG.pitch,
        style: 'satellite_road_labels', // Fond Satellite
        view: 'Auto',
        enableElevation: CONFIG.enableElevation, // Relief activé
        authOptions: {
            authType: 'subscriptionKey',
            subscriptionKey: CONFIG.azureMapsKey
        }
    });

    map.events.add('ready', function () {
        // Source de données locale (pour notre batiment jaune)
        datasource = new atlas.source.DataSource();
        map.sources.add(datasource);

        // --- A. BÂTIMENTS ALENTOURS (3D GRIS) ---
        // On connecte la carte aux tuiles vectorielles Microsoft pour avoir les autres immeubles
        var surroundingSource = new atlas.source.VectorTileSource(null, {
            tiles: ['https://atlas.microsoft.com/map/tile/pbf?api-version=2.0&zoom={z}&x={x}&y={y}&tilesetId=microsoft.base.road&language=en-US&subscription-key=' + CONFIG.azureMapsKey],
            minZoom: 15
        });
        map.sources.add(surroundingSource);

        // On crée une couche d'extrusion pour ces bâtiments
        // Note : On utilise ['get', 'height'] pour récupérer la vraie hauteur si dispo, sinon 15m par défaut
        var surroundingLayer = new atlas.layer.PolygonExtrusionLayer(surroundingSource, null, {
            sourceLayer: 'building', // On cible la couche 'building' des tuiles
            base: 0,
            height: [
                'interpolate', ['linear'], ['zoom'],
                15, 0, // Zoom < 15 : hauteur 0 (plat)
                16, ['get', 'height'] // Zoom > 16 : vraie hauteur
            ],
            fillColor: '#ffffff', // Blanc
            fillOpacity: 0.3 // Semi-transparent pour ne pas cacher la photo satellite
        });
        map.layers.add(surroundingLayer); // Ajouter en fond

        // --- B. NOTRE BÂTIMENT GOODLIFE (HERO 3D) ---
        datasource.add(buildingGeoJson);

        // Couche 3D Jaune
        map.layers.add(new atlas.layer.PolygonExtrusionLayer(datasource, null, {
            base: 0,
            height: 45, // On le force plus haut que les autres pour qu'il ressorte
            fillColor: '#E8AA24',
            fillOpacity: 0.8
        }));

        // --- C. MARQUEURS POI ---
        createHtmlMarkers(poisList);

        // --- D. ROTATION ---
        startRotation();
    });

    // Stop rotation
    map.events.add('mousedown', stopRotation);
    map.events.add('touchstart', stopRotation);
}

// --- 2. LOGIQUE ROTATION ---
function startRotation() {
    if (!isRotating) return;
    const animate = () => {
        if (!isRotating) return;
        const camera = map.getCamera();
        let newBearing = (camera.bearing + 0.15) % 360; // Vitesse
        map.setCamera({ bearing: newBearing });
        animationFrameId = requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
}

function stopRotation() {
    isRotating = false;
    cancelAnimationFrame(animationFrameId);
}

// --- 3. MARQUEURS HTML ---
function createHtmlMarkers(list) {
    list.forEach(poi => {
        const markerContent = document.createElement('div');
        markerContent.className = 'custom-marker';
        
        let iconClass = "fa-map-marker-alt";
        if(poi.type === 'restaurant') iconClass = "fa-utensils";
        if(poi.type === 'hotel') iconClass = "fa-bed";
        if(poi.type === 'shop') iconClass = "fa-shopping-basket";
        if(poi.type === 'park') iconClass = "fa-tree";
        
        markerContent.innerHTML = `<i class="fas ${iconClass}"></i>`;
        
        const marker = new atlas.HtmlMarker({
            htmlContent: markerContent,
            position: poi.coords,
            pixelOffset: [0, -20]
        });
        marker.properties = poi;

        markerContent.addEventListener('click', () => {
            stopRotation();
            showInfoCard(poi);
        });

        map.markers.add(marker);
        markers.push(marker);
    });
}

// --- 4. UI EXPORTS ---
window.openBuildingInfo = function() {
    stopRotation();
    document.getElementById('buildingModal').classList.add('visible');
};

window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    
    // Tout réafficher
    markers.forEach(m => map.markers.add(m));

    map.setCamera({
        center: CONFIG.center,
        zoom: CONFIG.zoom,
        pitch: CONFIG.pitch,
        duration: 1500,
        type: 'fly'
    });
    
    setTimeout(() => { isRotating = true; startRotation(); }, 1600);
};

window.filterCategory = function(category) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event && event.currentTarget) event.currentTarget.classList.add('active');

    map.markers.clear();
    markers.forEach(m => {
        if(m.properties.type === category) map.markers.add(m);
    });

    map.setCamera({
        center: CONFIG.center,
        zoom: 16.5,
        pitch: 45,
        duration: 1000,
        type: 'fly'
    });
};

function showInfoCard(poi) {
    const card = document.getElementById('infoCard');
    document.getElementById('cardTitle').innerText = poi.name;
    document.getElementById('cardTime').innerText = poi.time || "5 min";
    document.getElementById('cardDesc').innerText = poi.desc || "Description...";
    const img = poi.img || 'https://via.placeholder.com/300';
    document.getElementById('cardImg').style.backgroundImage = `url(${img})`;
    card.classList.add('visible');
}

initApp();
