import { CONFIG } from './config.js';

// Configuration de l'accès Cesium
Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

// Variables Globales
let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingEntities = []; 

// Coordonnées cibles (Issy-les-Moulineaux)
const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

// --- 1. INITIALISATION DE L'APPLICATION ---
async function initApp() {
    try {
        console.log("Démarrage de l'application Good Place...");

        // Chargement parallèle et robuste
        const results = await Promise.allSettled([
            fetch('./data/building.json').then(res => res.json()),
            fetch('./data/pois.json').then(res => res.json()),
            // CORRECTIF 1 : On utilise le provider standard Bing Maps (Asset ID 2)
            // Plus de "createWorldImagery" qui plante.
            Promise.resolve(new Cesium.IonImageryProvider({ assetId: 2 })),
            // On charge le relief (Terrain)
            Cesium.Terrain.fromWorldTerrain(),
            // On charge les bâtiments 3D mondiaux (OSM)
            Cesium.createOsmBuildingsAsync()        
        ]);

        // Récupération des données
        const buildingGeoJson = results[0].status === 'fulfilled' ? results[0].value : null;
        const poisData = results[1].status === 'fulfilled' ? results[1].value : [];
        const imageryProvider = results[2].status === 'fulfilled' ? results[2].value : null;
        const worldTerrain = results[3].status === 'fulfilled' ? results[3].value : undefined;
        const osmBuildingsTileset = results[4].status === 'fulfilled' ? results[4].value : null;

        if (!buildingGeoJson) console.warn("Attention: building.json n'a pas pu être chargé.");

        // Lancement de la carte
        initCesiumMap(buildingGeoJson, poisData, imageryProvider, worldTerrain, osmBuildingsTileset);

    } catch (error) {
        console.error("Erreur critique d'initialisation:", error);
        alert("Erreur lors du chargement de la carte 3D. Vérifiez la console.");
    }
}

// --- 2. CONFIGURATION DE LA CARTE 3D ---
function initCesiumMap(buildingGeoJson, poisData, imageryProvider, worldTerrain, osmBuildingsTileset) {
    
    // Création du Viewer
    viewer = new Cesium.Viewer('myMap', {
        terrainProvider: worldTerrain,
        imageryProvider: imageryProvider, // Satellite Bing Maps corrigé
        scene3DOnly: true,
        selectionIndicator: false,
        baseLayerPicker: false,
        timeline: false,
        animation: false,
        geocoder: false,
        homeButton: false,
        navigationHelpButton: false,
        fullscreenButton: false,
        infoBox: false, // On utilise notre propre UI
        skyAtmosphere: new Cesium.SkyAtmosphere()
    });

    // Désactiver l'éclairage solaire pour voir la photo satellite même la nuit
    viewer.scene.globe.enableLighting = false; 
    
    // Bloquer le zoom pour ne pas traverser le sol
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 50; 

    // Ajout des Bâtiments 3D (OSM)
    if (osmBuildingsTileset) {
        viewer.scene.primitives.add(osmBuildingsTileset);
    }

    // --- A. LE BÂTIMENT GOODLIFE ---
    if (buildingGeoJson) {
        Cesium.GeoJsonDataSource.load(buildingGeoJson, {
            // CORRECTIF 2 : On force une couleur de remplissage
            // Cesium transformera automatiquement les polygones en volumes remplis
            fill: Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.6),
            stroke: Cesium.Color.WHITE,
            strokeWidth: 3,
            clampToGround: true
        }).then(function(dataSource) {
            viewer.dataSources.add(dataSource);
            
            const entities = dataSource.entities.values;
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                
                // --- SÉCURITÉ ANTI-CRASH (ExtrudedHeight) ---
                // On vérifie que 'polygon' existe avant de toucher à ses propriétés.
                if(entity.polygon) {
                    entity.polygon.extrudedHeight = 25; // Hauteur du bâtiment (~7 étages)
                    entity.polygon.outline = true;
                    entity.polygon.outlineColor = Cesium.Color.WHITE;
                } 
                // Si c'est juste un trait (Polyline), on ne fait rien pour éviter le crash
            }
        });
    }

    // --- B. CERCLES & POIS ---
    createWalkingRadius();
    
    if(poisData.length > 0) {
        createCesiumMarkers(poisData);
    }

    // --- C. INTERACTION (Clics) ---
    viewer.screenSpaceEventHandler.setInputAction(function (movement) {
        const pickedObject = viewer.scene.pick(movement.position);
        
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.properties) {
            // C'est un de nos markers !
            stopRotation();
            
            const props = pickedObject.id.properties;
            // Récupération sécurisée des propriétés
            const poiData = {
                name: getPropValue(props.name),
                time: getPropValue(props.time),
                type: getPropValue(props.type),
                img: getPropValue(props.img),
                desc: getPropValue(props.desc)
            };

            showInfoCard(poiData);
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    // Arrêter la rotation si l'utilisateur navigue manuellement
    viewer.screenSpaceEventHandler.setInputAction(() => {
        stopRotation();
    }, Cesium.ScreenSpaceEventType.LEFT_DOWN);

    // Lancer la vue initiale
    resetView();
}

// Helper pour récupérer la valeur d'une propriété Cesium
function getPropValue(prop) {
    if (!prop) return "";
    return (prop.getValue) ? prop.getValue() : prop;
}

// --- 3. CERCLES DE MARCHE (5/10/15 min) ---
function createWalkingRadius() {
    const zones = [
        { radius: 400, text: "5 min" },
        { radius: 800, text: "10 min" },
        { radius: 1200, text: "15 min" }
    ];

    zones.forEach(zone => {
        // Le Cercle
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

        // L'étiquette (Texte)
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

// --- 4. MARKERS (Génération des Icônes) ---
function generateIconCanvas(type) {
    const canvas = document.createElement('canvas');
    canvas.width = 100; canvas.height = 100;
    const ctx = canvas.getContext('2d');
    
    // Rond Blanc
    ctx.beginPath();
    ctx.arc(50, 50, 40, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#E8AA24';
    ctx.stroke();

    // Icone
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

// --- 5. LOGIQUE D'ANIMATION (Rotation) ---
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

// --- 6. FONCTIONS EXPOSÉES AU HTML ---

window.openBuildingInfo = function() {
    stopRotation();
    document.getElementById('buildingModal').classList.add('visible');
};

window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    poiEntities.forEach(item => item.entity.show = true);
    walkingEntities.forEach(e => e.show = true);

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
    if(!card) return;

    document.getElementById('cardTitle').innerText = poi.name;
    document.getElementById('cardTime').innerText = poi.time || "5 min";
    
    const descElem = document.getElementById('cardDesc');
    if(descElem) descElem.innerText = poi.desc || "Découvrez ce lieu à proximité de Goodlife.";

    const imgUrl = poi.img || 'https://via.placeholder.com/300x150?text=No+Image';
    document.getElementById('cardImg').style.backgroundImage = `url(${imgUrl})`;
    
    const types = { 'restaurant': 'Restaurant', 'hotel': 'Hôtel', 'shop': 'Commerce', 'park': 'Espace Vert' };
    document.getElementById('cardType').innerText = types[poi.type] || poi.type;

    card.classList.add('visible');
}

// Lancement
initApp();
