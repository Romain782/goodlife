import { CONFIG } from './config.js';

// Configuration de l'accès Cesium
Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingEntities = []; 

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

// --- 1. INITIALISATION DE L'APPLICATION ---
async function initApp() {
    try {
        // Chargement parallèle : JSONs + Terrain + Bâtiments 3D (Tout en asynchrone)
        const [buildingGeoJson, poisData, worldTerrain, osmBuildingsTileset] = await Promise.all([
            fetch('./data/building.json').then(res => res.json()),
            fetch('./data/pois.json').then(res => res.json()),
            Cesium.Terrain.fromWorldTerrain(),      // Charge le relief
            Cesium.createOsmBuildingsAsync()        // <--- LE FIX EST ICI (Version Async)
        ]);

        // On lance la map avec tout ce qu'on a chargé
        initCesiumMap(buildingGeoJson, poisData, worldTerrain, osmBuildingsTileset);

    } catch (error) {
        console.error("Erreur critique d'initialisation (Retour vers la Terre échoué):", error);
    }
}

// --- 2. CONFIGURATION DE LA CARTE 3D ---
function initCesiumMap(buildingGeoJson, poisData, worldTerrain, osmBuildingsTileset) {
    
    // Création du Viewer Cesium
    viewer = new Cesium.Viewer('myMap', {
        terrainProvider: worldTerrain, 
        imageryProvider: new Cesium.IonImageryProvider({ assetId: 2 }), // Bing Maps Aerial
        
        // UI Clean
        scene3DOnly: true,
        selectionIndicator: false,
        baseLayerPicker: false,
        timeline: false,
        animation: false,
        geocoder: false,
        homeButton: false,
        navigationHelpButton: false,
        fullscreenButton: false,
        infoBox: false 
    });

    // Améliorations visuelles
    viewer.scene.globe.enableLighting = true; 
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 50; 

    // Ajout des Bâtiments 3D (qu'on a chargé au début)
    viewer.scene.primitives.add(osmBuildingsTileset);

    // --- A. LE BÂTIMENT GOODLIFE ---
    Cesium.GeoJsonDataSource.load(buildingGeoJson, {
        stroke: Cesium.Color.WHITE,
        strokeWidth: 3,
        fill: Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.6),
        clampToGround: true
    }).then(function(dataSource) {
        viewer.dataSources.add(dataSource);
        
        const entities = dataSource.entities.values;
        for (let i = 0; i < entities.length; i++) {
            const entity = entities[i];
            entity.polygon.extrudedHeight = 25; 
            entity.polygon.outline = true;
            entity.polygon.outlineColor = Cesium.Color.WHITE;
        }
    });

    // --- B. CERCLES & POIS ---
    createWalkingRadius();
    createCesiumMarkers(poisData);

    // --- C. INTERACTION ---
    viewer.screenSpaceEventHandler.setInputAction(function (movement) {
        const pickedObject = viewer.scene.pick(movement.position);
        
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.properties) {
            stopRotation();
            const props = pickedObject.id.properties;
            
            const poiData = {
                name: props.name ? (props.name.getValue ? props.name.getValue() : props.name) : "Lieu",
                time: props.time ? (props.time.getValue ? props.time.getValue() : props.time) : "",
                type: props.type ? (props.type.getValue ? props.type.getValue() : props.type) : "",
                img: props.img ? (props.img.getValue ? props.img.getValue() : props.img) : ""
            };

            showInfoCard(poiData);
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    viewer.screenSpaceEventHandler.setInputAction(() => {
        stopRotation();
    }, Cesium.ScreenSpaceEventType.LEFT_DOWN);

    // Lancer la vue immédiatement pour quitter l'espace
    resetView();
}

// --- 3. CERCLES DE MARCHE ---
function createWalkingRadius() {
    const zones = [
        { radius: 400, text: "5 min" },
        { radius: 800, text: "10 min" },
        { radius: 1200, text: "15 min" }
    ];

    zones.forEach(zone => {
        const circle = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT),
            ellipse: {
                semiMinorAxis: zone.radius,
                semiMajorAxis: zone.radius,
                height: 2, 
                fill: false,
                outline: true,
                outlineColor: Cesium.Color.WHITE.withAlpha(0.5),
                outlineWidth: 1.5
            }
        });
        walkingEntities.push(circle);

        const latOffset = zone.radius / 111000; 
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
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 3000)
            }
        });
        walkingEntities.push(label);
    });
}

// --- 4. MARKERS ---
function generateIconCanvas(type) {
    const canvas = document.createElement('canvas');
    canvas.width = 100; canvas.height = 100;
    const ctx = canvas.getContext('2d');
    
    ctx.beginPath();
    ctx.arc(50, 50, 40, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#E8AA24';
    ctx.stroke();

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

// --- 5. ANIMATION ---
function startRotation() {
    if(!isRotating) return;
    viewer.clock.onTick.addEventListener(rotateCamera);
}

function rotateCamera(clock) {
    if (!isRotating) return;
    viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, 0.0005); 
}

function stopRotation() {
    isRotating = false;
    viewer.clock.onTick.removeEventListener(rotateCamera);
}

// --- 6. EXPOSITION WINDOW ---
window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    poiEntities.forEach(item => item.entity.show = true);
    walkingEntities.forEach(e => e.show = true);

    // On s'assure de voler vers la bonne destination
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 500), 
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

window.filterCategory = function(category) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event && event.currentTarget) event.currentTarget.classList.add('active');

    poiEntities.forEach(item => {
        item.entity.show = (item.type === category);
    });
    
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 800),
        orientation: {
            heading: 0,
            pitch: Cesium.Math.toRadians(-60), 
            roll: 0
        },
        duration: 1.5
    });
};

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
