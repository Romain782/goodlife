import { CONFIG } from './config.js';

// Configuration Cesium
// ATTENTION: Mets ta clé Cesium ION dans config.js sous le nom 'cesiumToken'
Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer, buildingDataSource, rotationListener;
let isRotating = true;

// --- 1. INITIALISATION ---
async function initApp() {
    try {
        // Chargement des données
        const [buildingGeoJson, poisData] = await Promise.all([
            fetch('./data/building.json').then(res => res.json()),
            fetch('./data/pois.json').then(res => res.json())
        ]);

        initCesium(buildingGeoJson, poisData);

    } catch (error) {
        console.error("Erreur init:", error);
    }
}

// --- 2. CONFIGURATION CESIUM 3D ---
function initCesium(buildingGeoJson, poisData) {
    // Création du globe
    viewer = new Cesium.Viewer('myMap', {
        terrainProvider: await Cesium.createWorldTerrain(), // Vrai relief
        imageryProvider: new Cesium.IonImageryProvider({ assetId: 2 }), // Bing Maps Aerial
        scene3DOnly: true,
        selectionIndicator: false,
        baseLayerPicker: false,
        timeline: false,
        animation: false,
        geocoder: false,
        homeButton: false,
        navigationHelpButton: false,
        fullscreenButton: false,
        infoBox: false // On utilise notre propre info-card
    });

    // Ajouter les bâtiments 3D mondiaux (OSM Buildings)
    const buildingsTileset = viewer.scene.primitives.add(Cesium.createOsmBuildings());
    
    // Activer l'éclairage du soleil basé sur l'heure réelle pour le réalisme
    viewer.scene.globe.enableLighting = true;

    // --- A. LE BÂTIMENT GOODLIFE (Contour Jaune) ---
    // Cesium lit le GeoJSON directement !
    Cesium.GeoJsonDataSource.load(buildingGeoJson, {
        stroke: Cesium.Color.fromCssColorString('#E8AA24'),
        strokeWidth: 6,
        fill: Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.2),
        clampToGround: true
    }).then(function(dataSource) {
        viewer.dataSources.add(dataSource);
        
        // Effet Néon : On ajoute une 2eme couche plus fine et blanche
        const entities = dataSource.entities.values;
        for (let i = 0; i < entities.length; i++) {
            const entity = entities[i];
            entity.polygon.outline = true;
            entity.polygon.outlineColor = Cesium.Color.WHITE;
            entity.polygon.outlineWidth = 2;
            // On peut même extruder le polygone jaune pour qu'il englobe le batiment
            entity.polygon.extrudedHeight = 30; // Hauteur approx du batiment
        }
    });

    // --- B. LES POIs (Billboard Icons) ---
    createCesiumMarkers(poisData);

    // --- C. CAMÉRA INITIALE ---
    const center = Cesium.Cartesian3.fromDegrees(CONFIG.center[0], CONFIG.center[1], 200); // 200m altitude
    
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(CONFIG.center[0], CONFIG.center[1], 300),
        orientation: {
            heading: Cesium.Math.toRadians(0),
            pitch: Cesium.Math.toRadians(-45), // Vue penchée
            roll: 0.0
        },
        complete: () => {
            // Lancer la rotation une fois arrivé
            startRotation();
        }
    });
    
    // Interaction Click sur la scène pour arrêter rotation
    viewer.screenSpaceEventHandler.setInputAction(() => {
        stopRotation();
    }, Cesium.ScreenSpaceEventType.LEFT_DOWN);
}

// --- 3. LOGIQUE D'ANIMATION ---
function startRotation() {
    if(!isRotating) return;
    viewer.clock.onTick.addEventListener(rotateCamera);
}

function rotateCamera(clock) {
    if (!isRotating) return;
    // Rotation douce autour du point central
    viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, 0.001); // Vitesse de rotation
}

function stopRotation() {
    isRotating = false;
    viewer.clock.onTick.removeEventListener(rotateCamera);
}

// --- 4. GESTION DES MARQUEURS 3D ---
function createCesiumMarkers(poiList) {
    poiList.forEach(poi => {
        // On définit l'image de l'icône selon le type
        // Note: Pour Cesium il faut idéalement des fichiers PNG. 
        // Ici j'utilise des emojis convertis en canvas pour faire simple sans images externes, 
        // mais en prod, utilise des URLs vers tes PNGs d'icônes (image2, 3, etc.)
        
        viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(poi.coords[0], poi.coords[1], 20), // Un peu en l'air
            billboard: {
                image: generateIconCanvas(poi.type), // Fonction helper ci-dessous
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                scale: 0.8,
                disableDepthTestDistance: Number.POSITIVE_INFINITY // Toujours visible (pas caché par immeubles)
            },
            properties: poi // Stocker les datas
        });
    });

    // Gestion du click sur les markers
    viewer.screenSpaceEventHandler.setInputAction(function (movement) {
        const pickedObject = viewer.scene.pick(movement.position);
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.properties) {
            stopRotation();
            const poiData = pickedObject.id.properties.getValue(Cesium.JulianDate.now());
            // Appel à ta fonction UI existante (fais gaffe qu'elle soit dispo)
            showInfoCard(poiData); 
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
}

// Helper pour dessiner des icônes à la volée (remplace par tes PNGs !)
function generateIconCanvas(type) {
    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 64;
    const ctx = canvas.getContext('2d');
    
    // Rond Blanc
    ctx.beginPath();
    ctx.arc(32, 32, 30, 0, 2 * Math.PI);
    ctx.fillStyle = 'white';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#E8AA24';
    ctx.stroke();

    // Icone (Emoji pour demo)
    ctx.font = '30px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let icon = '📍';
    if(type === 'restaurant') icon = '🍴';
    if(type === 'hotel') icon = '🛏️';
    if(type === 'shop') icon = '🛒';
    if(type === 'park') icon = '🌳';
    ctx.fillText(icon, 32, 32);

    return canvas.toDataURL();
}

// --- 5. LIAISON UI (RESET & FILTER) ---
// Adapté pour la cam Cesium
window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(CONFIG.center[0], CONFIG.center[1], 300),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-45), roll: 0 },
        duration: 2,
        complete: () => { isRotating = true; startRotation(); }
    });
};

// ... Garde ta fonction showInfoCard identique à avant ...
function showInfoCard(poi) {
     // ... (ton code précédent) ...
     // Juste s'assurer que les IDs correspondent
     const card = document.getElementById('infoCard');
     document.getElementById('cardTitle').innerText = poi.name;
     document.getElementById('cardTime').innerText = poi.time;
     document.getElementById('cardImg').style.backgroundImage = `url(${poi.img})`;
     card.classList.add('visible');
}

// Pour filterCategory en 3D, c'est un peu plus complexe (masquer entités), 
// pour l'instant je te conseille de laisser resetView gérer le retour global.

initApp();
