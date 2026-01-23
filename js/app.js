import { CONFIG } from './config.js';

// Setup Token
Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

async function initApp() {
    console.log("🚀 Démarrage Mode Google Earth...");

    try {
        // --- 1. CHARGEMENT DES DONNÉES ---
        const results = await Promise.allSettled([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json()),
            // LE SECRET : On charge les tuiles 3D Google Photorealistic
            Cesium.createGooglePhotorealistic3DTileset()
        ]);

        const buildingGeoJson = results[0].value;
        const poisData = results[1].value || [];
        const google3DTiles = results[2].value; // Les données Google

        // --- 2. CRÉATION DU VIEWER ---
        viewer = new Cesium.Viewer('myMap', {
            // On met un globe vide au départ, Google va tout recouvrir
            imageryProvider: false, 
            baseLayerPicker: false,
            terrainProvider: undefined, // Google fournit son propre terrain inclus dans la 3D
            scene3DOnly: true,
            selectionIndicator: false,
            timeline: false,
            animation: false,
            geocoder: false,
            homeButton: false,
            navigationHelpButton: false,
            fullscreenButton: false,
            infoBox: false,
            skyAtmosphere: new Cesium.SkyAtmosphere()
        });

        // Activer la lumière du soleil
        viewer.scene.globe.enableLighting = true;
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T14:00:00Z");

        // --- 3. AJOUTER LA 3D GOOGLE ---
        if(google3DTiles) {
            viewer.scene.primitives.add(google3DTiles);
        }

        // --- 4. AJOUTER TON BÂTIMENT (Héros) ---
        if (buildingGeoJson) {
            const dataSource = await Cesium.GeoJsonDataSource.load(buildingGeoJson, {
                clampToGround: true 
            });
            viewer.dataSources.add(dataSource);
            
            const entities = dataSource.entities.values;
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (entity.polygon) {
                    // Couleur Jaune Opaque
                    entity.polygon.material = Cesium.Color.fromCssColorString('#E8AA24').withAlpha(1.0);
                    entity.polygon.outline = false;
                    // On le fait monter à 45m pour qu'il s'impose face aux immeubles Google
                    entity.polygon.extrudedHeight = 45;
                }
            }
        }

        // --- 5. FINITIONS ---
        createWalkingRadius();
        createCesiumMarkers(poisData);
        setupInteractions();
        resetView();

    } catch (e) {
        console.error("ERREUR:", e);
        alert("Erreur de chargement. Vérifiez que votre navigateur ne bloque pas les cookies tiers (Tracking Prevention).");
    }
}

// --- FONCTIONS UI ---

function createWalkingRadius() {
    const zones = [ 
        { r: 400, t: "5 min" }, 
        { r: 800, t: "10 min" }, 
        { r: 1200, t: "15 min" } 
    ];

    zones.forEach(z => {
        // Cercle
        const circle = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT),
            ellipse: {
                semiMinorAxis: z.r,
                semiMajorAxis: z.r,
                height: 10, // On le surélève un peu pour qu'il ne soit pas mangé par le sol Google
                fill: false,
                outline: true,
                outlineColor: Cesium.Color.WHITE,
                outlineWidth: 3
            }
        });
        walkingCircles.push(circle);

        // Texte
        viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (z.r / 111000)),
            label: {
                text: z.t,
                font: '14px Montserrat',
                style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                fillColor: Cesium.Color.WHITE,
                outlineColor: Cesium.Color.BLACK,
                outlineWidth: 4,
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
            }
        });
    });
}

function createCesiumMarkers(list) {
    list.forEach(p => {
        const e = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(p.coords[0], p.coords[1]),
            billboard: {
                image: generateIconCanvas(p.type),
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND, // Important pour se caler sur les toits Google
                scale: 0.6,
                pixelOffset: new Cesium.Cartesian2(0, -10),
                disableDepthTestDistance: 5000,
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 5000)
            },
            properties: p
        });
        poiEntities.push({ entity: e, type: p.type });
    });
}

function generateIconCanvas(type) {
    const c = document.createElement('canvas'); c.width = 100; c.height = 100;
    const ctx = c.getContext('2d');
    ctx.beginPath(); ctx.arc(50, 50, 40, 0, 2 * Math.PI);
    ctx.fillStyle = 'white'; ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = '#E8AA24'; ctx.stroke();
    ctx.font = '40px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let i = '📍';
    if(type==='restaurant')i='🍴'; if(type==='hotel')i='🛏️'; if(type==='shop')i='🛒'; if(type==='park')i='🌳';
    ctx.fillText(i, 50, 52);
    return c.toDataURL();
}

function setupInteractions() {
    viewer.screenSpaceEventHandler.setInputAction(function (movement) {
        const pickedObject = viewer.scene.pick(movement.position);
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.properties) {
            stopRotation();
            const p = pickedObject.id.properties;
            showInfoCard({ name: getVal(p.name), time: getVal(p.time), type: getVal(p.type), img: getVal(p.img), desc: getVal(p.desc) });
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    viewer.screenSpaceEventHandler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.LEFT_DOWN);
}

function getVal(p) { return (p && p.getValue) ? p.getValue() : (p || ""); }

function startRotation() { if(!isRotating) return; viewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { isRotating = false; viewer.clock.onTick.removeEventListener(rotateCamera); }
function rotateCamera() { if(isRotating) viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, 0.0005); }

window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    poiEntities.forEach(i => i.entity.show = true);
    walkingCircles.forEach(e => e.show = true);
    
    // Vue 3D inclinée
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 400),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-25), roll: 0 },
        duration: 2,
        complete: () => { isRotating = true; startRotation(); }
    });
};

window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');
    poiEntities.forEach(i => { i.entity.show = (i.type === cat); });
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 700),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-50), roll: 0 },
        duration: 1.5
    });
};

function showInfoCard(p) {
    document.getElementById('infoCard').classList.add('visible');
    document.getElementById('cardTitle').innerText = p.name;
    document.getElementById('cardTime').innerText = p.time || "5 min";
    document.getElementById('cardDesc').innerText = p.desc || "";
    document.getElementById('cardType').innerText = p.type;
    document.getElementById('cardImg').style.backgroundImage = `url(${p.img || 'https://via.placeholder.com/300'})`;
}

initApp();
