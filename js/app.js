import { CONFIG } from './config.js';

// Setup Token
Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 
let hoveredEntity = null;
let google3DTiles = null;
let buildingEntity = null; // Le volume 3D
let outlineEntity = null;  // Le contour au sol

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];
const CENTER_CARTESIAN = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);

async function initApp() {
    console.log("🚀 Démarrage Mode Hybride Premium (Azure 2D + Google 3D)...");

    try {
        // --- 1. DONNÉES ---
        const results = await Promise.allSettled([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);

        const buildingGeoJson = results[0].value;
        const poisData = results[1].value || [];
        google3DTiles = results[2].value; 

        // --- 2. CONFIGURATION DE LA MAP 2D (AZURE MAPS ROAD) ---
        // On utilise l'URL directe pour éviter le blocage, mais on tape sur le serveur "ROAD" (Carte routière)
        const azureRoadMap = new Cesium.UrlTemplateImageryProvider({
            url: `https://atlas.microsoft.com/map/tile?subscription-key=${CONFIG.azureMapsKey}&api-version=2.0&tilesetId=microsoft.base.road&zoom={z}&x={x}&y={y}`,
            credit: 'Microsoft Azure Maps'
        });

        // --- 3. VIEWER ---
        viewer = new Cesium.Viewer('myMap', {
            imageryProvider: azureRoadMap, // C'est notre fond de carte 2D (GPS)
            baseLayerPicker: false,
            terrainProvider: undefined, 
            scene3DOnly: true,
            selectionIndicator: false,
            timeline: false,
            animation: false,
            geocoder: false,
            homeButton: false,
            navigationHelpButton: false,
            fullscreenButton: false,
            infoBox: false,
            skyAtmosphere: new Cesium.SkyAtmosphere(),
            contextOptions: { webgl: { devicePixelRatio: window.devicePixelRatio } }
        });

        // Lumière (Soleil vif)
        viewer.scene.globe.enableLighting = true;
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T14:00:00Z");

        // --- 4. COUCHE 3D GOOGLE (Par dessus Azure) ---
        if(google3DTiles) {
            viewer.scene.primitives.add(google3DTiles);
            google3DTiles.show = true; 
        }

        // --- 5. LE BÂTIMENT (FIX SOUS-TERRE) ---
        if (buildingGeoJson) {
            const dataSource = await Cesium.GeoJsonDataSource.load(buildingGeoJson);
            viewer.dataSources.add(dataSource);
            
            const entities = dataSource.entities.values;
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (entity.polygon) {
                    // A. LE VOLUME (L'immeuble)
                    entity.polygon.material = Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.85);
                    entity.polygon.outline = false; // On gère le contour séparément
                    
                    // Astuce : On le cale au sol, et on l'extrude vers le haut
                    entity.polygon.heightReference = Cesium.HeightReference.CLAMP_TO_GROUND;
                    entity.polygon.extrudedHeight = 45; 
                    entity.polygon.extrudedHeightReference = Cesium.HeightReference.RELATIVE_TO_GROUND;

                    buildingEntity = entity;

                    // B. LE CONTOUR (La ligne jaune au sol)
                    // Pour éviter que la ligne soit cachée par le relief Google, on utilise un "Corridor" 
                    // qui est une ligne avec une épaisseur physique, plaquée au sol.
                    const positions = entity.polygon.hierarchy.getValue().positions;
                    outlineEntity = viewer.entities.add({
                        corridor: {
                            positions: positions,
                            width: 2, // Largeur en mètres (bien visible)
                            material: Cesium.Color.WHITE,
                            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
                            zIndex: 1000 // Tente de le mettre au dessus
                        }
                    });
                    
                    // On ajoute aussi une "Outline" sur le toit pour la vue 3D
                    entity.polygon.outline = true;
                    entity.polygon.outlineColor = Cesium.Color.WHITE;
                    entity.polygon.outlineWidth = 2;
                }
            }
        }

        // --- 6. FINITIONS ---
        createWalkingRadius();
        createPremiumMarkers(poisData);
        setupInteractions();
        resetView();

    } catch (e) {
        console.error("ERREUR:", e);
    }
}

// --- FONCTIONS UI ---

function createWalkingRadius() {
    const zones = [ 
        { r: 400, t: "5 min" }, { r: 800, t: "10 min" }, { r: 1200, t: "15 min" } 
    ];

    zones.forEach(z => {
        // Cercle
        const circle = viewer.entities.add({
            position: CENTER_CARTESIAN,
            ellipse: {
                semiMinorAxis: z.r,
                semiMajorAxis: z.r,
                height: 5, 
                fill: false,
                outline: true,
                outlineColor: Cesium.Color.fromCssColorString('#333333').withAlpha(0.8), // Gris foncé pour contraste sur carte claire
                outlineWidth: 3,
                show: false
            }
        });
        walkingCircles.push(circle);

        // Texte
        const label = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (z.r / 111000)),
            label: {
                text: z.t,
                font: 'bold 16px Montserrat, sans-serif',
                style: Cesium.LabelStyle.FILL,
                fillColor: Cesium.Color.WHITE,
                showBackground: true,
                backgroundColor: Cesium.Color.BLACK.withAlpha(0.7),
                backgroundPadding: new Cesium.Cartesian2(8, 5),
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                pixelOffset: new Cesium.Cartesian2(0, -10),
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
                show: false
            }
        });
        walkingCircles.push(label);
    });
}

function createPremiumMarkers(list) {
    const icons = {
        'restaurant': generatePremiumIcon('restaurant', '#FF6B6B'),
        'park': generatePremiumIcon('park', '#48dbfb'),
        'sport': generatePremiumIcon('sport', '#feca57'),
        'hotel': generatePremiumIcon('hotel', '#54a0ff'),
        'shop': generatePremiumIcon('shop', '#9b59b6'),
        'station': generatePremiumIcon('station', '#ff9f43')
    };

    list.forEach(p => {
        const e = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(p.coords[0], p.coords[1]),
            billboard: {
                image: icons[p.type] || icons['shop'],
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                scale: 0.25, 
                pixelOffset: new Cesium.Cartesian2(0, -15),
                disableDepthTestDistance: 6000,
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 10000),
                show: false
            },
            properties: p,
            isMarker: true
        });
        poiEntities.push({ entity: e, type: p.type });
    });
}

function generatePremiumIcon(type, color) {
    const size = 256; 
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const center = size / 2;
    const radius = size * 0.4;

    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 20; ctx.shadowOffsetY = 10;
    
    ctx.beginPath(); ctx.arc(center, center, radius, 0, 2 * Math.PI);
    ctx.fillStyle = 'white'; ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 15; ctx.strokeStyle = color || '#E8AA24'; ctx.stroke();

    ctx.font = '900 100px "Font Awesome 6 Free"';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#333';

    let char = '\uf3c5'; 
    if(type==='restaurant') char='\uf2e7'; 
    if(type==='hotel') char='\uf236'; 
    if(type==='shop') char='\uf290'; 
    if(type==='park') char='\uf1bb'; 
    if(type==='sport') char='\uf44b'; 
    if(type==='station') char='\uf238'; 

    ctx.fillText(char, center, center + 10);
    return canvas.toDataURL();
}

function setupInteractions() {
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);

    handler.setInputAction(function(movement) {
        const picked = viewer.scene.pick(movement.endPosition);
        if (Cesium.defined(picked) && picked.id && picked.id.isMarker) {
            if(hoveredEntity !== picked.id) {
                if(hoveredEntity) hoveredEntity.billboard.scale = 0.25;
                hoveredEntity = picked.id;
                hoveredEntity.billboard.scale = 0.35; 
                viewer.container.style.cursor = 'pointer';
            }
        } else {
            if (hoveredEntity) {
                hoveredEntity.billboard.scale = 0.25;
                hoveredEntity = null;
                viewer.container.style.cursor = 'default';
            }
        }
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

    handler.setInputAction(function (movement) {
        const picked = viewer.scene.pick(movement.position);
        if (Cesium.defined(picked) && picked.id && picked.id.properties) {
            stopRotation();
            const p = picked.id.properties;
            showInfoCard({ name: getVal(p.name), time: getVal(p.time), type: getVal(p.type), img: getVal(p.img), desc: getVal(p.desc) });
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    
    handler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.LEFT_DOWN);
}

function getVal(p) { return (p && p.getValue) ? p.getValue() : (p || ""); }

// --- LOGIQUE VUES ---

function startRotation() { if(!isRotating) return; viewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { 
    isRotating = false; 
    viewer.clock.onTick.removeEventListener(rotateCamera); 
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
}
function rotateCamera() { 
    if(isRotating) viewer.camera.rotate(CENTER_CARTESIAN, 0.002); // Tourne autour du centre
}

window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

// MODE 3D IMMERSIF (Reset)
window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    
    // 1. AFFICHER GOOGLE 3D / CACHER AZURE 2D (Azure est le fond par défaut)
    if(google3DTiles) google3DTiles.show = true;
    
    // 2. CACHER UI CARTE
    poiEntities.forEach(i => i.entity.show = false);
    walkingCircles.forEach(e => e.show = false);
    
    // 3. BATIMENT VISIBLE
    if(buildingEntity) buildingEntity.show = true;
    if(outlineEntity) outlineEntity.show = true;

    // 4. ZOOM TRES PROCHE + INCLINAISON FORTE
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT - 0.002, 250), // 250m altitude
        orientation: { 
            heading: 0, 
            pitch: Cesium.Math.toRadians(-20), // Presque à l'horizontale
            roll: 0 
        },
        duration: 2.0,
        complete: () => { 
            isRotating = true; 
            startRotation(); 
        }
    });
};

// MODE CARTE (GPS 2D)
window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    // 1. CACHER GOOGLE 3D (Pour révéler Azure Maps Road en dessous)
    if(google3DTiles) google3DTiles.show = false;

    // 2. AFFICHER UI CARTE
    walkingCircles.forEach(e => e.show = true);
    poiEntities.forEach(i => { i.entity.show = (i.type === cat); });
    
    // 3. BATIMENT TOUJOURS VISIBLE
    if(buildingEntity) buildingEntity.show = true;
    if(outlineEntity) outlineEntity.show = true;

    // 4. VUE DU DESSUS
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 1600),
        orientation: { 
            heading: 0, 
            pitch: Cesium.Math.toRadians(-90), // Vertical
            roll: 0 
        }, 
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
