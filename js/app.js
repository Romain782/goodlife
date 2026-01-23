import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingEntities = []; 

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

async function initApp() {
    try {
        // Chargement parallèle
        const results = await Promise.allSettled([
            fetch('./data/building.json').then(res => res.json()),
            fetch('./data/pois.json').then(res => res.json()),
            // On charge l'imagerie Bing Maps standard
            Promise.resolve(Cesium.createWorldImagery({
                style: Cesium.IonWorldImageryStyle.AERIAL
            })),
            Cesium.createOsmBuildingsAsync()        
        ]);

        const buildingGeoJson = results[0].status === 'fulfilled' ? results[0].value : null;
        const poisData = results[1].status === 'fulfilled' ? results[1].value : [];
        const imageryProvider = results[2].status === 'fulfilled' ? results[2].value : null;
        const osmBuildingsTileset = results[3].status === 'fulfilled' ? results[3].value : null;

        initCesiumMap(buildingGeoJson, poisData, imageryProvider, osmBuildingsTileset);

    } catch (error) {
        console.error("Erreur Init:", error);
    }
}

function initCesiumMap(buildingGeoJson, poisData, imageryProvider, osmBuildingsTileset) {
    
    viewer = new Cesium.Viewer('myMap', {
        terrainProvider: Cesium.createWorldTerrain(),
        imageryProvider: imageryProvider, // Utilisation du provider robuste
        scene3DOnly: true,
        selectionIndicator: false,
        baseLayerPicker: false,
        timeline: false,
        animation: false,
        geocoder: false,
        homeButton: false,
        navigationHelpButton: false,
        fullscreenButton: false,
        infoBox: false,
        skyAtmosphere: new Cesium.SkyAtmosphere()
    });

    // Désactiver le mode nuit pour voir la carte satellite
    viewer.scene.globe.enableLighting = false; 
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 50; 

    // Ajout OSM Buildings
    if (osmBuildingsTileset) viewer.scene.primitives.add(osmBuildingsTileset);

    // Bâtiment Goodlife (Avec sécurité anti-crash)
    if (buildingGeoJson) {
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
                // SECURITE: On vérifie que c'est bien un polygone avant d'extruder
                if(entity.polygon) {
                    entity.polygon.extrudedHeight = 25; 
                    entity.polygon.outline = true;
                    entity.polygon.outlineColor = Cesium.Color.WHITE;
                }
            }
        });
    }

    createWalkingRadius();
    if(poisData.length > 0) createCesiumMarkers(poisData);

    // Clics
    viewer.screenSpaceEventHandler.setInputAction(function (movement) {
        const pickedObject = viewer.scene.pick(movement.position);
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.properties) {
            stopRotation();
            const props = pickedObject.id.properties;
            const poiData = {
                name: getPropValue(props.name),
                time: getPropValue(props.time),
                type: getPropValue(props.type),
                img: getPropValue(props.img),
                desc: getPropValue(props.desc) // Nouveau champ description
            };
            showInfoCard(poiData);
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    viewer.screenSpaceEventHandler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.LEFT_DOWN);

    resetView();
}

function getPropValue(prop) {
    if (!prop) return "";
    return (prop.getValue) ? prop.getValue() : prop;
}

// ... (Garder les fonctions createWalkingRadius, generateIconCanvas, createCesiumMarkers, startRotation, rotateCamera, stopRotation identiques à avant) ...
// Pour gagner de la place ici, je ne les répète pas, mais assure-toi de les avoir dans ton fichier !
// Si tu veux je peux tout remettre, dis le moi.

// --- FONCTIONS UI ---

window.openBuildingInfo = function() {
    stopRotation();
    document.getElementById('buildingModal').classList.add('visible');
}

window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    poiEntities.forEach(item => item.entity.show = true);

    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 500), 
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-40), roll: 0.0 },
        duration: 2.0,
        complete: () => { isRotating = true; startRotation(); }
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
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-60), roll: 0 },
        duration: 1.5
    });
};

function showInfoCard(poi) {
    const card = document.getElementById('infoCard');
    if(!card) return;
    document.getElementById('cardTitle').innerText = poi.name;
    document.getElementById('cardTime').innerText = poi.time || "5 min";
    document.getElementById('cardDesc').innerText = poi.desc || "Aucune description."; // Description
    const imgUrl = poi.img || 'https://via.placeholder.com/300';
    document.getElementById('cardImg').style.backgroundImage = `url(${imgUrl})`;
    card.classList.add('visible');
}

// Ajouter les fonctions manquantes ici (copy paste de l'ancienne version si besoin pour createWalkingRadius, etc.)
// ... 

initApp();
