import { CONFIG } from './config.js';

let map, datasource, popup;
let markers = []; // Stockage des markers HTML
let isRotating = true;
let animationFrameId;

// --- 1. INITIALISATION ---
async function initApp() {
    console.log("Démarrage Azure Maps...");
    
    // Chargement données
    try {
        const [buildingData, poisData] = await Promise.all([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json())
        ]);
        
        initMap(buildingData, poisData);
    } catch (e) {
        console.error("Erreur chargement:", e);
        alert("Impossible de charger les données.");
    }
}

function initMap(buildingGeoJson, poisList) {
    // Création de la carte Azure
    map = new atlas.Map('myMap', {
        center: CONFIG.center,
        zoom: CONFIG.zoom,
        pitch: CONFIG.pitch,
        style: 'satellite_road_labels', // Vue Satellite
        view: 'Auto',
        authOptions: {
            authType: 'subscriptionKey',
            subscriptionKey: CONFIG.azureMapsKey
        }
    });

    map.events.add('ready', function () {
        // Source de données
        datasource = new atlas.source.DataSource();
        map.sources.add(datasource);
        
        // Ajouter le bâtiment
        datasource.add(buildingGeoJson);

        // --- A. BATIMENT JAUNE 3D (Extrusion) ---
        // Cette couche transforme le polygone en volume 3D
        map.layers.add(new atlas.layer.PolygonExtrusionLayer(datasource, null, {
            base: 0,
            height: 40, // Hauteur en mètres
            fillColor: '#E8AA24',
            fillOpacity: 0.7 // Transparence pour effet verre
        }));

        // --- B. MARQUEURS POI ---
        createHtmlMarkers(poisList);

        // --- C. ANIMATION ROTATION ---
        startRotation();
    });

    // Arrêter rotation si l'utilisateur touche la carte
    map.events.add('mousedown', stopRotation);
    map.events.add('touchstart', stopRotation);
}

// --- 2. LOGIQUE ROTATION ---
function startRotation() {
    if (!isRotating) return;
    
    // Fonction d'animation
    const animate = () => {
        if (!isRotating) return;
        
        // On récupère la position actuelle
        const camera = map.getCamera();
        let newBearing = (camera.bearing + 0.1) % 360; // Vitesse rotation
        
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
        // Création du div personnalisé
        const markerContent = document.createElement('div');
        markerContent.className = 'custom-marker'; // Ton style CSS s'applique ici
        
        let iconClass = "fa-map-marker-alt";
        if(poi.type === 'restaurant') iconClass = "fa-utensils";
        if(poi.type === 'hotel') iconClass = "fa-bed";
        if(poi.type === 'shop') iconClass = "fa-shopping-basket";
        if(poi.type === 'park') iconClass = "fa-tree";
        
        markerContent.innerHTML = `<i class="fas ${iconClass}"></i>`;
        
        // Création Marker Azure
        const marker = new atlas.HtmlMarker({
            htmlContent: markerContent,
            position: poi.coords, // [Lng, Lat]
            pixelOffset: [0, -20]
        });
        
        // Stocker les données dans l'objet marker pour usage ultérieur
        marker.properties = poi;

        // Click event
        markerContent.addEventListener('click', () => {
            stopRotation();
            showInfoCard(poi);
        });

        // On ajoute à la carte (et à notre liste pour filtrer)
        map.markers.add(marker);
        markers.push(marker);
    });
}

// --- 4. FONCTIONS UI EXPORTEES ---

window.openBuildingInfo = function() {
    stopRotation();
    document.getElementById('buildingModal').classList.add('visible');
};

window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    
    // Tout afficher
    markers.forEach(m => map.markers.add(m));

    // Reset Caméra
    map.setCamera({
        center: CONFIG.center,
        zoom: CONFIG.zoom,
        pitch: CONFIG.pitch,
        duration: 1000,
        type: 'fly'
    });
    
    // Relancer rotation après le vol
    setTimeout(() => {
        isRotating = true;
        startRotation();
    }, 1200);
};

window.filterCategory = function(category) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    
    // UI Active
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event && event.currentTarget) event.currentTarget.classList.add('active');

    // Filtrer Markers
    map.markers.clear(); // Enlève tout
    
    markers.forEach(m => {
        if(m.properties.type === category) {
            map.markers.add(m); // Rajoute seulement ceux qui matchent
        }
    });

    // Caméra vue de dessus
    map.setCamera({
        center: CONFIG.center,
        zoom: 16,
        pitch: 30, // Plus plat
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

// Ton CSS pour .custom-marker doit être dans style.css pour que les ronds blancs apparaissent !
// Rappel CSS rapide si besoin:
/*
.custom-marker {
    background-color: white;
    border: 3px solid #E8AA24;
    border-radius: 50%;
    width: 44px; height: 44px;
    display: flex; align-items: center; justify-content: center;
    color: #333; font-size: 18px;
    box-shadow: 0 4px 10px rgba(0,0,0,0.3);
    cursor: pointer;
    transition: transform 0.2s;
}
.custom-marker:hover { transform: scale(1.2); z-index: 100; }
*/

initApp();
