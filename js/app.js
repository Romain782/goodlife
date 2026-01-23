import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

async function initApp() {
    console.log("🚀 Démarrage Good Place (Cesium + Azure)...");

    try {
        // --- 1. CONFIGURATION DE LA SOURCE D'IMAGE (AZURE MAPS) ---
        // C'est ici qu'on évite l'écran noir. On connecte Cesium directement aux tuiles Azure.
        const azureImagery = new Cesium.UrlTemplateImageryProvider({
            url: `https://atlas.microsoft.com/map/tile?subscription-key=${CONFIG.azureMapsKey}&api-version=2.0&tilesetId=microsoft.base.hybrid&zoom={z}&x={x}&y={y}`,
            credit: 'Microsoft Azure Maps',
            maximumLevel: 19
        });

        // --- 2. CHARGEMENTS ---
        const results = await Promise.allSettled([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.Terrain.fromWorldTerrain(), // Relief réel
            Cesium.createOsmBuildingsAsync()   // Les bâtiments 3D du monde entier
        ]);

        const buildingGeoJson = results[0].value;
        const poisData = results[1].value || [];
        const worldTerrain = results[2].value;
        const osmBuildingsTileset = results[3].value;

        // --- 3. VIEWER ---
        viewer = new Cesium.Viewer('myMap', {
            terrainProvider: worldTerrain,
            imageryProvider: azureImagery, // On utilise Azure pour le sol
            baseLayerPicker: false,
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

        // Lumière et Atmosphère
        viewer.scene.globe.enableLighting = true; // On réactive la lumière pour les ombres 3D
        // Mais on force l'heure à midi pour ne pas être dans le noir
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2023-06-01T12:00:00Z");
        
        // --- 4. BÂTIMENTS ALENTOURS (Style Blanc Maquette) ---
        if(osmBuildingsTileset) {
            viewer.scene.primitives.add(osmBuildingsTileset);
            // On applique un style : Blanc transparent
            osmBuildingsTileset.style = new Cesium.Cesium3DTileStyle({
                color: "color('white', 0.6)" 
            });
        }

        // --- 5. NOTRE BÂTIMENT GOODLIFE (Héros) ---
        if (buildingGeoJson) {
            const dataSource = await Cesium.GeoJsonDataSource.load(buildingGeoJson, {
                clampToGround: true 
            });
            viewer.dataSources.add(dataSource);
            
            const entities = dataSource.entities.values;
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (entity.polygon) {
                    // JAUNE GOODLIFE
                    entity.polygon.material = Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.9);
                    entity.polygon.outline = false;
                    // VOLUME IMPOSANT
                    entity.polygon.extrudedHeight = 50; 
                }
            }
        }

        // --- 6. CERCLES & POIS ---
        createWalkingRadius(); // Les cercles blancs au sol
        createCesiumMarkers(poisData); // Les icônes

        // --- 7. INTERACTIONS ---
        setupInteractions();
        resetView();

    } catch (e) {
        console.error("CRASH:", e);
        alert("Erreur critique. Vérifiez la console.");
    }
}

// --- FONCTIONS ---

function createWalkingRadius() {
    const zones = [ 
        { r: 400, t: "5 min" }, 
        { r: 800, t: "10 min" }, 
        { r: 1200, t: "15 min" } 
    ];

    zones.forEach(z => {
        // Le Cercle (Entity native Cesium = Parfaitement plaquée au sol)
        const circle = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT),
            ellipse: {
                semiMinorAxis: z.r,
                semiMajorAxis: z.r,
                height: 5, // Juste un poil au dessus du sol pour éviter le "z-fighting"
                fill: false, // Pas de remplissage
                outline: true, // Juste le trait
                outlineColor: Cesium.Color.WHITE,
                outlineWidth: 5
            }
        });
        walkingCircles.push(circle);

        // Le Label "5 min" sur le bord du cercle
        // On calcule un point au Nord pour poser le texte
        const labelPos = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (z.r / 111000));
        const label = viewer.entities.add({
            position: labelPos,
            label: {
                text: z.t,
                font: '16px Montserrat',
                style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                fillColor: Cesium.Color.WHITE,
                outlineColor: Cesium.Color.BLACK,
                outlineWidth: 4,
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY // Toujours visible par dessus les immeubles
            }
        });
        walkingCircles.push(label);
    });
}

function createCesiumMarkers(list) {
    list.forEach(p => {
        const e = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(p.coords[0], p.coords[1]),
            billboard: {
                image: generateIconCanvas(p.type),
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                scale: 0.7,
                pixelOffset: new Cesium.Cartesian2(0, -10),
                disableDepthTestDistance: 5000, // Visible de loin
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
            showInfoCard({
                name: getVal(p.name), time: getVal(p.time), 
                type: getVal(p.type), img: getVal(p.img), desc: getVal(p.desc)
            });
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    viewer.screenSpaceEventHandler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.LEFT_DOWN);
}

function getVal(p) { return (p && p.getValue) ? p.getValue() : (p || ""); }

// --- ANIMATION & UI ---
function startRotation() { if(!isRotating) return; viewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { isRotating = false; viewer.clock.onTick.removeEventListener(rotateCamera); }
function rotateCamera() { if(isRotating) viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, 0.0005); }

window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    poiEntities.forEach(i => i.entity.show = true);
    walkingCircles.forEach(e => e.show = true); // Afficher cercles
    
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 600), // Altitude 600m
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-40), roll: 0 },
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
    // Masquer les cercles en mode filtre pour clarifier (optionnel)
    // walkingCircles.forEach(e => e.show = false);

    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 900),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-60), roll: 0 },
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
