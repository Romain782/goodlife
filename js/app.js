import { CONFIG } from './config.js';

// 1. Configurer le Token Cesium (Pour le Terrain/Relief uniquement)
Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingEntities = []; 

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

async function initApp() {
    try {
        console.log("Démarrage... Connexion Azure Maps...");

        // --- A. CONFIGURATION AZURE MAPS (SATELLITE) ---
        // C'est ça qui va corriger l'écran noir. On tape directement chez Azure.
        const azureProvider = new Cesium.UrlTemplateImageryProvider({
            url: `https://atlas.microsoft.com/map/imagery/png?api-version=1.0&style=satellite&zoom={z}&x={x}&y={y}&subscription-key=${CONFIG.azureMapsKey}`,
            credit: '© Microsoft Azure Maps',
            maximumLevel: 19 // Zoom max
        });

        // --- B. CHARGEMENTS ASYNCHRONES ---
        const results = await Promise.allSettled([
            fetch('./data/building.json').then(res => res.json()),
            fetch('./data/pois.json').then(res => res.json()),
            Cesium.Terrain.fromWorldTerrain(), // Relief 3D
            Cesium.createOsmBuildingsAsync()   // Immeubles Blancs
        ]);

        const buildingGeoJson = results[0].status === 'fulfilled' ? results[0].value : null;
        const poisData = results[1].status === 'fulfilled' ? results[1].value : [];
        const worldTerrain = results[2].status === 'fulfilled' ? results[2].value : undefined;
        const osmBuildingsTileset = results[3].status === 'fulfilled' ? results[3].value : null;

        if(!buildingGeoJson) console.error("Erreur: building.json manquant");

        // --- C. LANCEMENT VIEWER ---
        viewer = new Cesium.Viewer('myMap', {
            terrainProvider: worldTerrain,
            imageryProvider: azureProvider, // ON UTILISE NOTRE PROVIDER AZURE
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

        // Désactiver l'éclairage solaire (pour éviter le sol noir la nuit)
        viewer.scene.globe.enableLighting = false;
        viewer.scene.screenSpaceCameraController.minimumZoomDistance = 50;

        // Ajouter les immeubles blancs (OSM)
        if(osmBuildingsTileset) viewer.scene.primitives.add(osmBuildingsTileset);

        // --- D. GESTION DU BÂTIMENT JAUNE (CORRECTIF SOUS-TERRE) ---
        if (buildingGeoJson) {
            // Note: On met clampToGround: FALSE ici pour gérer la hauteur nous-mêmes
            Cesium.GeoJsonDataSource.load(buildingGeoJson, {
                clampToGround: false 
            }).then(function(dataSource) {
                viewer.dataSources.add(dataSource);
                const entities = dataSource.entities.values;

                for (let i = 0; i < entities.length; i++) {
                    const entity = entities[i];
                    
                    if (entity.polygon) {
                        // 1. Matériaux
                        entity.polygon.material = Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.6);
                        entity.polygon.outline = true;
                        entity.polygon.outlineColor = Cesium.Color.WHITE;
                        entity.polygon.outlineWidth = 2;

                        // 2. CORRECTION HAUTEUR & VOLUME
                        // On attache le bas du batiment au sol (terrain)
                        entity.polygon.heightReference = Cesium.HeightReference.RELATIVE_TO_GROUND;
                        entity.polygon.height = 0; 
                        
                        // On attache le haut du volume par rapport au sol aussi
                        entity.polygon.extrudedHeightReference = Cesium.HeightReference.RELATIVE_TO_GROUND;
                        entity.polygon.extrudedHeight = 50; // 50m de haut pour bien dépasser les autres
                    }
                }
            });
        }

        // --- E. RESTE DE L'APP ---
        createWalkingRadius();
        if(poisData.length > 0) createCesiumMarkers(poisData);

        setupInteractions();
        resetView();

    } catch (e) {
        console.error("CRASH:", e);
        alert("Erreur critique. Vérifiez la console.");
    }
}

// --- FONCTIONS HELPERS ---

function setupInteractions() {
    viewer.screenSpaceEventHandler.setInputAction(function (movement) {
        const pickedObject = viewer.scene.pick(movement.position);
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.properties) {
            stopRotation();
            const props = pickedObject.id.properties;
            showInfoCard({
                name: getVal(props.name),
                time: getVal(props.time),
                type: getVal(props.type),
                img: getVal(props.img),
                desc: getVal(props.desc)
            });
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    viewer.screenSpaceEventHandler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.LEFT_DOWN);
}

function getVal(prop) { return (prop && prop.getValue) ? prop.getValue() : (prop || ""); }

function createWalkingRadius() {
    const zones = [ { r: 400, t: "5 min" }, { r: 800, t: "10 min" }, { r: 1200, t: "15 min" } ];
    zones.forEach(z => {
        viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT),
            ellipse: {
                semiMinorAxis: z.r, semiMajorAxis: z.r, height: 2,
                fill: false, outline: true, outlineColor: Cesium.Color.WHITE.withAlpha(0.5), outlineWidth: 1.5,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND
            }
        });
        viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (z.r/111000), 20),
            label: {
                text: z.t, font: '12px Montserrat',
                style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 3,
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
            }
        });
    });
}

function generateIconCanvas(type) {
    const c = document.createElement('canvas'); c.width = 100; c.height = 100;
    const ctx = c.getContext('2d');
    ctx.beginPath(); ctx.arc(50, 50, 40, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)'; ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = '#E8AA24'; ctx.stroke();
    ctx.font = '40px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let i = '📍';
    if(type === 'restaurant') i = '🍴'; if(type === 'hotel') i = '🛏️'; 
    if(type === 'shop') i = '🛒'; if(type === 'park') i = '🌳';
    ctx.fillText(i, 50, 52);
    return c.toDataURL();
}

function createCesiumMarkers(list) {
    list.forEach(p => {
        const e = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(p.coords[0], p.coords[1]),
            billboard: {
                image: generateIconCanvas(p.type),
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                scale: 0.6, pixelOffset: new Cesium.Cartesian2(0, -10),
                disableDepthTestDistance: 5000, distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 4000)
            },
            properties: p
        });
        poiEntities.push({ entity: e, type: p.type });
    });
}

// --- ANIMATION & UI ---
function startRotation() { if(!isRotating) return; viewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { isRotating = false; viewer.clock.onTick.removeEventListener(rotateCamera); }
function rotateCamera() { if(isRotating) viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, 0.0005); }

// EXPORT WINDOW
window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    poiEntities.forEach(i => i.entity.show = true);
    
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 500),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-40), roll: 0 },
        duration: 2,
        complete: () => { isRotating = true; startRotation(); }
    });
};

window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event && event.currentTarget) event.currentTarget.classList.add('active');
    poiEntities.forEach(i => { i.entity.show = (i.type === cat); });
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 800),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-60), roll: 0 },
        duration: 1.5
    });
};

function showInfoCard(p) {
    const c = document.getElementById('infoCard');
    document.getElementById('cardTitle').innerText = p.name;
    document.getElementById('cardTime').innerText = p.time || "5 min";
    const d = document.getElementById('cardDesc'); if(d) d.innerText = p.desc || "";
    const types = { 'restaurant': 'Restaurant', 'hotel': 'Hôtel', 'shop': 'Commerce', 'park': 'Espace Vert' };
    document.getElementById('cardType').innerText = types[p.type] || p.type;
    const img = p.img || 'https://via.placeholder.com/300';
    document.getElementById('cardImg').style.backgroundImage = `url(${img})`;
    c.classList.add('visible');
}

initApp();
