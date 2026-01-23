import { CONFIG } from './config.js';

// Configuration de l'accès Cesium
Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; // Stockage des marqueurs pour le filtrage
let walkingEntities = []; // Stockage des cercles de marche pour pouvoir les masquer si besoin

// Coordonnées cibles (Récupérées de la config)
const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

// --- 1. INITIALISATION DE L'APPLICATION ---
async function initApp() {
    try {
        // Chargement parallèle des fichiers JSON
        const [buildingGeoJson, poisData] = await Promise.all([
            fetch('./data/building.json').then(res => res.json()),
            fetch('./data/pois.json').then(res => res.json())
        ]);

        initCesiumMap(buildingGeoJson, poisData);

    } catch (error) {
        console.error("Erreur critique d'initialisation:", error);
    }
}

// --- 2. CONFIGURATION DE LA CARTE 3D ---
function initCesiumMap(buildingGeoJson, poisData) {
    
    // Création du Viewer Cesium
    viewer = new Cesium.Viewer('myMap', {
        terrainProvider: Cesium.createWorldTerrain(), // Relief réel du terrain
        imageryProvider: new Cesium.IonImageryProvider({ assetId: 2 }), // Bing Maps Aerial
        
        // Optimisation de l'interface (mode "App Pro")
        scene3DOnly: true,
        selectionIndicator: false,
        baseLayerPicker: false,
        timeline: false,
        animation: false,
        geocoder: false,
        homeButton: false,
        navigationHelpButton: false,
        fullscreenButton: false,
        infoBox: false // On utilise notre propre div info-card
    });

    // Améliorations visuelles
    viewer.scene.globe.enableLighting = true; // Ombres solaires réalistes
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 50; // Bloque le zoom trop près

    // Ajouter les bâtiments 3D du monde entier (Volumes blancs)
    viewer.scene.primitives.add(Cesium.createOsmBuildings());

    // --- A. LE BÂTIMENT GOODLIFE ---
    Cesium.GeoJsonDataSource.load(buildingGeoJson, {
        stroke: Cesium.Color.WHITE,
        strokeWidth: 3,
        fill: Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.6), // Jaune transparent
        clampToGround: true
    }).then(function(dataSource) {
        viewer.dataSources.add(dataSource);
        
        // Application du volume (Extrusion 3D)
        const entities = dataSource.entities.values;
        for (let i = 0; i < entities.length; i++) {
            const entity = entities[i];
            entity.polygon.extrudedHeight = 25; // Hauteur arbitraire du batiment ~7 étages
            entity.polygon.outline = true;
            entity.polygon.outlineColor = Cesium.Color.WHITE;
        }
    });

    // --- B. LES CERCLES DE DISTANCE (5/10/15 min) ---
    createWalkingRadius();

    // --- C. LES POIs ---
    createCesiumMarkers(poisData);

    // --- D. INTERACTION UTILISATEUR ---
    // Clic sur un objet 3D (Marker)
    viewer.screenSpaceEventHandler.setInputAction(function (movement) {
        const pickedObject = viewer.scene.pick(movement.position);
        
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.properties) {
            // C'est un Marker !
            stopRotation();
            
            // Extraction des données
            const props = pickedObject.id.properties;
            const poiData = {
                name: props.name ? props.name.getValue() : "Lieu",
                time: props.time ? props.time.getValue() : "",
                type: props.type ? props.type.getValue() : "",
                img: props.img ? props.img.getValue() : ""
            };

            showInfoCard(poiData);
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    // Clic gauche maintenu (Navigation manuelle) -> Stop rotation
    viewer.screenSpaceEventHandler.setInputAction(() => {
        stopRotation();
    }, Cesium.ScreenSpaceEventType.LEFT_DOWN);

    // Démarrage
    resetView();
}

// --- 3. FONCTION CERCLES DE MARCHE (Nouveau) ---
function createWalkingRadius() {
    // Zones : Rayon en mètres, Texte affiché
    // Vitesse marche moyenne : 4.8 km/h => ~80m/min
    // 5 min = 400m, 10 min = 800m, 15 min = 1200m
    const zones = [
        { radius: 400, text: "5 min" },
        { radius: 800, text: "10 min" },
        { radius: 1200, text: "15 min" }
    ];

    zones.forEach(zone => {
        // 1. Le Cercle
        const circle = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT),
            ellipse: {
                semiMinorAxis: zone.radius,
                semiMajorAxis: zone.radius,
                height: 2, // Juste au dessus du sol
                fill: false,
                outline: true,
                outlineColor: Cesium.Color.WHITE.withAlpha(0.5),
                outlineWidth: 1.5
            }
        });
        walkingEntities.push(circle);

        // 2. L'étiquette (Placée au Nord du cercle)
        const latOffset = zone.radius / 111000; // Conversion mètres -> degrés lat approx
        const label = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + latOffset, 15),
            label: {
                text: zone.text,
                font: '12px Montserrat',
                style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                fillColor: Cesium.Color.WHITE,
                outlineColor: Cesium.Color.BLACK,
                outlineWidth: 3,
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 3000) // Disparait si trop loin
            }
        });
        walkingEntities.push(label);
    });
}

// --- 4. GESTION DES MARKERS ---
function generateIconCanvas(type) {
    const canvas = document.createElement('canvas');
    canvas.width = 100; canvas.height = 100;
    const ctx = canvas.getContext('2d');
    
    // Fond
    ctx.beginPath();
    ctx.arc(50, 50, 40, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#E8AA24';
    ctx.stroke();

    // Icone (Emoji pour l'exemple)
    ctx.font = '40px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let icon = '📍';
    if(type === 'restaurant') icon = '🍴';
    if(type === 'hotel') icon = '🛏️';
    if(type === 'shop') icon = '🛒';
    if(type === 'park') icon = '🌳';
    ctx.fillText(icon, 50, 52);

    return canvas.toDataURL();
}

function createCesiumMarkers(poiList) {
    poiList.forEach(poi => {
        const entity = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(poi.coords[0], poi.coords[1]),
            billboard: {
                image: generateIconCanvas(poi.type),
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                scale: 0.6,
                pixelOffset: new Cesium.Cartesian2(0, -10),
                disableDepthTestDistance: 5000, 
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 4000)
            },
            properties: poi
        });
        poiEntities.push({ entity: entity, type: poi.type });
    });
}

// --- 5. LOGIQUE D'ANIMATION ---
function startRotation() {
    if(!isRotating) return;
    viewer.clock.onTick.addEventListener(rotateCamera);
}

function rotateCamera(clock) {
    if (!isRotating) return;
    viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, 0.0005); // Vitesse douce
}

function stopRotation() {
    isRotating = false;
    viewer.clock.onTick.removeEventListener(rotateCamera);
}

// --- 6. FONCTIONS EXPOSÉES AU HTML (WINDOW) ---

// Fonction Accueil / Reset
window.resetView = function() {
    stopRotation();
    
    // Reset UI
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));

    // Tout afficher
    poiEntities.forEach(item => item.entity.show = true);
    walkingEntities.forEach(e => e.show = true);

    // Caméra Plan Large Incliné
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 500), // Altitude 500m
        orientation: {
            heading: Cesium.Math.toRadians(0),
            pitch: Cesium.Math.toRadians(-40), 
            roll: 0.0
        },
        duration: 2.0,
        complete: () => {
            isRotating = true;
            startRotation();
        }
    });
};

// Fonction Filtre Catégorie
window.filterCategory = function(category) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');

    // UI Active
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event && event.currentTarget) event.currentTarget.classList.add('active');

    // Filtrage visuel
    poiEntities.forEach(item => {
        item.entity.show = (item.type === category);
    });
    
    // On peut choisir de masquer les cercles en mode filtre pour clarifier, ou les laisser.
    // Ici on les laisse pour la référence de distance.
    
    // Caméra Vue de dessus (Plus pratique pour repérer les lieux)
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 800),
        orientation: {
            heading: 0,
            pitch: Cesium.Math.toRadians(-60), // Plus vertical
            roll: 0
        },
        duration: 1.5
    });
};

// Affichage Info Card
function showInfoCard(poi) {
    const card = document.getElementById('infoCard');
    document.getElementById('cardTitle').innerText = poi.name;
    document.getElementById('cardTime').innerText = poi.time || "5 min";
    
    const imgUrl = poi.img || 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=500';
    document.getElementById('cardImg').style.backgroundImage = `url(${imgUrl})`;
    
    const types = { 'restaurant': 'Restaurant', 'hotel': 'Hôtel', 'shop': 'Commerce', 'park': 'Espace Vert' };
    document.getElementById('cardType').innerText = types[poi.type] || poi.type;

    card.classList.add('visible');
}

// Lancement
initApp();
