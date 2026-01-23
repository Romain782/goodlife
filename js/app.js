import { CONFIG } from './config.js';

// Configuration de l'accès Cesium (Obligatoire pour le satellite Bing Maps)
Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; // Pour stocker les markers

// Coordonnées cibles (Issy)
// On convertit les degrés (Lng, Lat) en radians/cartésien pour Cesium
const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];
const TARGET_HEIGHT = 200; // Hauteur de la caméra en mètres

// --- 1. INITIALISATION DE L'APPLICATION ---
async function initApp() {
    try {
        // Chargement parallèle des données
        const [buildingGeoJson, poisData] = await Promise.all([
            fetch('./data/building.json').then(res => res.json()),
            fetch('./data/pois.json').then(res => res.json())
        ]);

        initCesiumMap(buildingGeoJson, poisData);

    } catch (error) {
        console.error("Erreur init:", error);
    }
}

// --- 2. SETUP DE LA CARTE 3D ---
function initCesiumMap(buildingGeoJson, poisData) {
    
    // Création du Viewer (Le globe)
    viewer = new Cesium.Viewer('myMap', {
        // Active le terrain mondial (relief)
        terrainProvider: Cesium.createWorldTerrain(),
        // Active l'imagerie Satellite (Bing Maps Aerial via Ion Asset #2)
        imageryProvider: new Cesium.IonImageryProvider({ assetId: 2 }), 
        
        // Désactive les widgets inutiles pour une UI propre
        scene3DOnly: true,
        selectionIndicator: false,
        baseLayerPicker: false,
        timeline: false,
        animation: false,
        geocoder: false,
        homeButton: false,
        navigationHelpButton: false,
        fullscreenButton: false,
        infoBox: false // On utilise notre propre info-card HTML
    });

    // Amélioration visuelle
    viewer.scene.globe.enableLighting = true; // Ombres du soleil
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 50; // Pas trop près
    
    // AJOUT DES BÂTIMENTS 3D MONDIAUX (Les cubes blancs/gris)
    viewer.scene.primitives.add(Cesium.createOsmBuildings());

    // --- A. LE BÂTIMENT GOODLIFE (Jaune + Extrusion) ---
    Cesium.GeoJsonDataSource.load(buildingGeoJson, {
        stroke: Cesium.Color.WHITE,
        strokeWidth: 3,
        fill: Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.6), // Jaune semi-transparent
        clampToGround: true
    }).then(function(dataSource) {
        viewer.dataSources.add(dataSource);
        
        // On modifie les entités pour leur donner du VOLUME (3D)
        const entities = dataSource.entities.values;
        for (let i = 0; i < entities.length; i++) {
            const entity = entities[i];
            // Extrusion : on transforme le dessin au sol en immeuble de 25m de haut
            entity.polygon.extrudedHeight = 25; 
            entity.polygon.outline = true;
            entity.polygon.outlineColor = Cesium.Color.WHITE;
        }
    });

    // --- B. LES POIS (ICÔNES FLOTTANTES) ---
    createCesiumMarkers(poisData);

    // --- C. POSITION INITIALE & ROTATION ---
    resetView(); // On lance la vue par défaut

    // --- D. GESTION DU CLIC ---
    // Si on clique sur la map (hors UI), on regarde ce qu'on touche
    viewer.screenSpaceEventHandler.setInputAction(function (movement) {
        const pickedObject = viewer.scene.pick(movement.position);
        
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.properties) {
            // C'est un de nos markers !
            stopRotation();
            
            // Récupérer les données brutes stockées dans l'entité
            // .getValue() est nécessaire car Cesium stocke les props dans le temps
            const poiData = {};
            const props = pickedObject.id.properties;
            // On extrait manuellement car Cesium PropertyBag est complexe
            if(props.name) poiData.name = props.name.getValue();
            if(props.time) poiData.time = props.time.getValue();
            if(props.type) poiData.type = props.type.getValue();
            if(props.img) poiData.img = props.img.getValue();

            showInfoCard(poiData);
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    // Intercepter le clic gauche pour arrêter la rotation si l'utilisateur navigue manuellement
    viewer.screenSpaceEventHandler.setInputAction(() => {
        stopRotation();
    }, Cesium.ScreenSpaceEventType.LEFT_DOWN);
}

// --- 3. FONCTIONS LOGIQUES ---

// Génère une texture (Canvas) pour l'icône car on n'a pas les fichiers PNG
function generateIconCanvas(type) {
    const canvas = document.createElement('canvas');
    canvas.width = 100; canvas.height = 100;
    const ctx = canvas.getContext('2d');
    
    // Cercle blanc
    ctx.beginPath();
    ctx.arc(50, 50, 40, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#E8AA24'; // Bordure Jaune
    ctx.stroke();

    // Emoji centré
    ctx.font = '40px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let icon = '📍';
    if(type === 'restaurant') icon = '🍴';
    if(type === 'hotel') icon = '🛏️';
    if(type === 'shop') icon = '🛒';
    if(type === 'park') icon = '🌳';
    ctx.fillText(icon, 50, 52);

    return canvas.toDataURL(); // Retourne une image en base64
}

function createCesiumMarkers(poiList) {
    poiList.forEach(poi => {
        const entity = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(poi.coords[0], poi.coords[1]),
            billboard: {
                image: generateIconCanvas(poi.type),
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND, // Collé au sol 3D
                scale: 0.6,
                pixelOffset: new Cesium.Cartesian2(0, -10), // Un peu au dessus
                disableDepthTestDistance: 5000, // Toujours visible même si derrière un batiment (de loin)
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 4000) // Disparait si on est trop loin
            },
            // On stocke les données dans l'entité
            properties: poi
        });
        poiEntities.push({ entity: entity, type: poi.type });
    });
}

// --- 4. GESTION UI & CAMÉRA ---

function startRotation() {
    if(!isRotating) return;
    viewer.clock.onTick.addEventListener(rotateCamera);
}

function rotateCamera(clock) {
    if (!isRotating) return;
    // Fait tourner la caméra autour de son axe actuel
    viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, 0.0005); // Vitesse lente
}

function stopRotation() {
    isRotating = false;
    viewer.clock.onTick.removeEventListener(rotateCamera);
}

window.resetView = function() {
    stopRotation();
    // Reset UI
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));

    // On réaffiche tous les POIs
    poiEntities.forEach(item => item.entity.show = true);

    // Voler vers la position de départ (Vue Satellite Inclinée)
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 400), // 400m altitude
        orientation: {
            heading: Cesium.Math.toRadians(0), // Nord
            pitch: Cesium.Math.toRadians(-35), // Incliné (pas -90 qui est vue de dessus)
            roll: 0.0
        },
        duration: 2,
        complete: () => {
            isRotating = true;
            startRotation();
        }
    });
};

window.filterCategory = function(category) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');

    // UI Active state
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event && event.currentTarget) event.currentTarget.classList.add('active');

    // Filtrer les entités 3D
    poiEntities.forEach(item => {
        item.entity.show = (item.type === category);
    });

    // Caméra un peu plus haute pour vue d'ensemble
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 700),
        orientation: {
            heading: 0,
            pitch: Cesium.Math.toRadians(-50),
            roll: 0
        },
        duration: 1.5
    });
};

function showInfoCard(poi) {
    const card = document.getElementById('infoCard');
    document.getElementById('cardTitle').innerText = poi.name;
    document.getElementById('cardTime').innerText = poi.time || "5 min";
    
    // Image fallback si pas d'image
    const imgUrl = poi.img || 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=500';
    document.getElementById('cardImg').style.backgroundImage = `url(${imgUrl})`;
    
    // Type texte
    const types = { 'restaurant': 'Restaurant', 'hotel': 'Hôtel', 'shop': 'Commerce', 'park': 'Espace Vert' };
    document.getElementById('cardType').innerText = types[poi.type] || poi.type;

    card.classList.add('visible');
}

// Lancement
// --- FONCTION POUR LES CERCLES DE DISTANCE ---
function createWalkingRadius() {
    const centerLng = CONFIG.center[0];
    const centerLat = CONFIG.center[1];

    // Définition des zones (Distance en mètres, Texte)
    const zones = [
        { radius: 400, text: "5 min" },
        { radius: 800, text: "10 min" },
        { radius: 1200, text: "15 min" }
    ];

    zones.forEach(zone => {
        // 1. Le Cercle visuel
        viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(centerLng, centerLat),
            ellipse: {
                semiMinorAxis: zone.radius,
                semiMajorAxis: zone.radius,
                height: 5, // Légèrement surélevé pour ne pas être coupé par le sol
                fill: false, // Pas de remplissage, juste le contour
                outline: true,
                outlineColor: Cesium.Color.WHITE.withAlpha(0.6),
                outlineWidth: 2
            }
        });

        // 2. L'étiquette de texte (Positionnée au Nord du cercle)
        // Calcul approximatif : 1 degré de latitude ~= 111km soit 111000m
        const latOffset = zone.radius / 111000;
        
        viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(centerLng, centerLat + latOffset, 20),
            label: {
                text: zone.text,
                font: '14px Montserrat',
                style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                fillColor: Cesium.Color.WHITE,
                outlineColor: Cesium.Color.BLACK,
                outlineWidth: 4,
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                pixelOffset: new Cesium.Cartesian2(0, -5),
                disableDepthTestDistance: Number.POSITIVE_INFINITY // Toujours visible au dessus des batiments
            }
        });
    });
}
initApp();
