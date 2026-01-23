import { CONFIG } from './config.js';

let map, datasource, markers = [];
let isRotating = true;
let animationFrameId;

// --- 1. DÉMARRAGE ---
async function initApp() {
    console.log("Chargement Good Place 3D...");
    
    try {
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
    // Création de la carte Azure Maps
    map = new atlas.Map('myMap', {
        center: CONFIG.center,
        zoom: CONFIG.zoom,
        pitch: CONFIG.pitch,
        style: 'satellite_road_labels', // Vue Satellite
        enableElevation: true, // Relief activé
        view: 'Auto',
        authOptions: {
            authType: 'subscriptionKey',
            subscriptionKey: CONFIG.azureMapsKey
        }
    });

    map.events.add('ready', function () {
        // Source locale
        datasource = new atlas.source.DataSource();
        map.sources.add(datasource);

        // --- A. LE MONDE EN 3D (Extrusion des Bâtiments Voisins) ---
        // On connecte la carte aux données vectorielles de Microsoft pour avoir les hauteurs
        var vectorTileSource = new atlas.source.VectorTileSource(null, {
            tiles: ['https://atlas.microsoft.com/map/tile/pbf?api-version=2.0&zoom={z}&x={x}&y={y}&tilesetId=microsoft.base.road&language=en-US&subscription-key=' + CONFIG.azureMapsKey],
            minZoom: 15
        });
        map.sources.add(vectorTileSource);

        // Couche 3D pour TOUS les immeubles (sauf le nôtre, techniquement on superpose)
        var buildingLayer = new atlas.layer.PolygonExtrusionLayer(vectorTileSource, null, {
            sourceLayer: 'building', // On cible les bâtiments
            base: 0,
            // Hauteur : On utilise la propriété 'height' si dispo, sinon une formule basée sur le zoom
            height: ['interpolate', ['linear'], ['zoom'], 15, 0, 16, ['get', 'height']], 
            fillColor: '#ffffff', // Blanc
            fillOpacity: 0.25 // Translucide pour voir la photo satellite au sol
        });
        map.layers.add(buildingLayer);


        // --- B. NOTRE BATIMENT (Héros) ---
        datasource.add(buildingGeoJson);
        
        // Extrusion Jaune/Orange pour Goodlife
        map.layers.add(new atlas.layer.PolygonExtrusionLayer(datasource, null, {
            base: 0,
            height: 45, // On le force à être bien haut
            fillColor: '#E8AA24',
            fillOpacity: 0.8
        }));


        // --- C. CERCLES DE DISTANCE (Bien visibles) ---
        // On génère les cercles mathématiquement
        const circle5 = createGeoJSONCircle(CONFIG.center, 0.4); // 400m (~5min)
        const circle10 = createGeoJSONCircle(CONFIG.center, 0.8); // 800m (~10min)
        const circle15 = createGeoJSONCircle(CONFIG.center, 1.2); // 1.2km (~15min)

        datasource.add(circle5);
        datasource.add(circle10);
        datasource.add(circle15);

        // On les dessine en traits BLANCS ÉPAIS
        map.layers.add(new atlas.layer.LineLayer(datasource, null, {
            strokeColor: '#FFFFFF',
            strokeWidth: 3,
            strokeOpacity: 0.9,
            filter: ['==', '$type', 'Polygon'] // S'assure de ne dessiner que les cercles ici
        }));
        
        // Ajouter les étiquettes "5 min"
        // (Pour simplifier l'affichage 3D Azure, on peut utiliser des SymbolLayer ou markers)
        // Ici on laisse les traits parler d'eux-mêmes pour l'instant pour la clarté


        // --- D. POIs ---
        createHtmlMarkers(poisList);

        // --- E. ROTATION ---
        startRotation();
    });

    // Stop rotation on interaction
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

function stopRotation() {
    isRotating = false;
    cancelAnimationFrame(animationFrameId);
}

// --- FONCTION MATHÉMATIQUE POUR CRÉER UN CERCLE GEOJSON ---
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
    ret.push(ret[0]); // Fermer la boucle

    return {
        type: "Feature",
        geometry: {
            type: "Polygon",
            coordinates: [ret]
        },
        properties: {
            subType: "Circle"
        }
    };
}

// --- MARQUEURS ---
function createHtmlMarkers(list) {
    list.forEach(poi => {
        const markerContent = document.createElement('div');
        markerContent.className = 'custom-marker';
        let icon = "fa-map-marker-alt";
        if(poi.type === 'restaurant') icon = "fa-utensils";
        if(poi.type === 'hotel') icon = "fa-bed";
        if(poi.type === 'shop') icon = "fa-shopping-basket";
        if(poi.type === 'park') icon = "fa-tree";
        
        markerContent.innerHTML = `<i class="fas ${icon}"></i>`;
        
        const marker = new atlas.HtmlMarker({
            htmlContent: markerContent,
            position: poi.coords,
            pixelOffset: [0, -20]
        });
        marker.properties = poi;
        markerContent.addEventListener('click', () => { stopRotation(); showInfoCard(poi); });
        
        map.markers.add(marker);
        markers.push(marker);
    });
}

// --- UI HELPERS ---
window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    map.markers.clear();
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

window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event && event.currentTarget) event.currentTarget.classList.add('active');

    map.markers.clear();
    markers.forEach(m => {
        if(m.properties.type === cat) map.markers.add(m);
    });
    
    // Zoom un peu plus haut pour filtrer
    map.setCamera({ pitch: 45, zoom: 16, duration: 1000, type: 'fly' });
};

function showInfoCard(poi) {
    const card = document.getElementById('infoCard');
    document.getElementById('cardTitle').innerText = poi.name;
    document.getElementById('cardTime').innerText = poi.time || "5 min";
    document.getElementById('cardDesc').innerText = poi.desc || "";
    const img = poi.img || 'https://via.placeholder.com/300';
    document.getElementById('cardImg').style.backgroundImage = `url(${img})`;
    card.classList.add('visible');
}

initApp();
