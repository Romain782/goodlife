import { CONFIG } from './config.js';

let map, datasource;
let markers = [];
let isRotating = true;
let animationFrameId;

// --- 1. INITIALISATION ---
async function initApp() {
    console.log("🚀 Démarrage Good Place 3D - Mode Maquette...");
    
    try {
        const [buildingData, poisData] = await Promise.all([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json())
        ]);
        
        initMap(buildingData, poisData);
    } catch (e) {
        console.error("Erreur chargement:", e);
        alert("Erreur: Impossible de charger les données (vérifiez les JSON).");
    }
}

function initMap(buildingGeoJson, poisList) {
    // Création de la carte Azure Maps
    map = new atlas.Map('myMap', {
        center: CONFIG.center,
        zoom: CONFIG.zoom,
        pitch: CONFIG.pitch, // Doit être > 45 pour voir la 3D
        style: 'satellite_road_labels', // Fond Satellite
        enableElevation: true, // Relief du terrain (collines)
        view: 'Auto',
        authOptions: {
            authType: 'subscriptionKey',
            subscriptionKey: CONFIG.azureMapsKey
        }
    });

    map.events.add('ready', function () {
        
        // --- A. LA VILLE EN 3D (Couche "Maquette Blanche") ---
        // On se connecte au flux de données vectorielles de Microsoft
        var vectorTileSource = new atlas.source.VectorTileSource(null, {
            tiles: ['https://atlas.microsoft.com/map/tile/pbf?api-version=2.0&zoom={z}&x={x}&y={y}&tilesetId=microsoft.base.road&language=en-US&subscription-key=' + CONFIG.azureMapsKey],
            minZoom: 13 // On charge les batiments d'assez loin
        });
        map.sources.add(vectorTileSource);

        // Calque d'extrusion pour TOUT PARIS
        var cityLayer = new atlas.layer.PolygonExtrusionLayer(vectorTileSource, null, {
            sourceLayer: 'building', // Cible les bâtiments
            base: 0,
            // FORMULE MAGIQUE POUR LA HAUTEUR :
            // Si 'height' existe, on prend. Sinon si 'approx_height' existe, on prend. 
            // Sinon, on force 15 mètres par défaut pour être sûr de voir quelque chose !
            height: [
                'interpolate', ['linear'], ['zoom'],
                13, 0, // Zoom < 13 : plat
                14, ['coalesce', ['get', 'height'], ['get', 'approx_height'], 15] // Zoom > 14 : Volume forcé !
            ],
            fillColor: '#FFFFFF', // Blanc pur
            fillOpacity: 0.85,    // Très opaque pour bien voir les murs
            minZoom: 13
        });
        map.layers.add(cityLayer);


        // --- B. NOTRE BÂTIMENT GOODLIFE (Héros) ---
        // On crée une source spécifique pour lui pour le mettre PAR DESSUS la ville
        datasource = new atlas.source.DataSource();
        map.sources.add(datasource);
        datasource.add(buildingGeoJson);
        
        // Extrusion Jaune "Goodlife"
        map.layers.add(new atlas.layer.PolygonExtrusionLayer(datasource, null, {
            base: 0,
            height: 50, // Il domine le quartier (50m)
            fillColor: '#E8AA24', // Jaune/Orange Signature
            fillOpacity: 0.9, // Quasi opaque
            strokeColor: '#FFFFFF', // Arêtes blanches
            strokeWidth: 2
        }));


        // --- C. CERCLES DE DISTANCE ---
        const circle5 = createGeoJSONCircle(CONFIG.center, 0.4); // 400m
        const circle10 = createGeoJSONCircle(CONFIG.center, 0.8); // 800m
        const circle15 = createGeoJSONCircle(CONFIG.center, 1.2); // 1.2km
        
        // On les ajoute à la source locale
        datasource.add([circle5, circle10, circle15]);

        // Style : Ligne blanche brillante
        map.layers.add(new atlas.layer.LineLayer(datasource, null, {
            strokeColor: '#FFFFFF',
            strokeWidth: 4, // Bien épais
            strokeOpacity: 1, // 100% visible
            filter: ['==', '$type', 'Polygon'] // Pour ne pas redessiner le batiment avec ce style
        }));
        
        // --- D. TEXTES "5 min" ---
        // On triche : on ajoute des points invisibles pour afficher le texte
        // (Calcul approx : 0.0036 degré lat ~= 400m)
        datasource.add([
            new atlas.data.Feature(new atlas.data.Point([CONFIG.center[0], CONFIG.center[1] + 0.0036]), { "label": "5 min" }),
            new atlas.data.Feature(new atlas.data.Point([CONFIG.center[0], CONFIG.center[1] + 0.0072]), { "label": "10 min" }),
            new atlas.data.Feature(new atlas.data.Point([CONFIG.center[0], CONFIG.center[1] + 0.0108]), { "label": "15 min" })
        ]);

        map.layers.add(new atlas.layer.SymbolLayer(datasource, null, {
            iconOptions: { image: 'none' }, // Pas d'icône, juste du texte
            textOptions: {
                textField: ['get', 'label'],
                color: '#FFFFFF',
                size: 14,
                haloColor: '#000000',
                haloWidth: 3, // Gros contour noir pour lisibilité
                offset: [0, -15],
                font: ['SegoeUi-Bold']
            },
            filter: ['has', 'label'] // Uniquement pour nos points de label
        }));


        // --- E. POIs & LANCEMENT ---
        createHtmlMarkers(poisList);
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
        // Rotation douce
        map.setCamera({ bearing: (cam.bearing + 0.1) % 360 });
        animationFrameId = requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
}

function stopRotation() { isRotating = false; cancelAnimationFrame(animationFrameId); }

// --- OUTILS CERCLES GEOJSON ---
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
        
        // On place les marqueurs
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
    map.markers.clear();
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
