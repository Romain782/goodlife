import { CONFIG } from './config.js';

// Setup Token
Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 
let hoveredEntity = null;
let google3DTiles = null; // Référence pour pouvoir le cacher/afficher
let buildingEntity = null; // Référence au batiment

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];
const CENTER_CARTESIAN = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);

async function initApp() {
    console.log("🚀 Démarrage Mode Hybride (3D Google + 2D GPS)...");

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

        // --- 2. VIEWER AVEC FOND DE CARTE "GPS" (OpenStreetMap) ---
        // On met OSM comme base. C'est ce qu'on verra quand on masquera la 3D Google.
        viewer = new Cesium.Viewer('myMap', {
            imageryProvider: new Cesium.OpenStreetMapImageryProvider({
                url : 'https://a.tile.openstreetmap.org/'
            }),
            baseLayerPicker: false,
            terrainProvider: undefined, // Le terrain vient de Google en 3D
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

        // Lumière
        viewer.scene.globe.enableLighting = true;
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T14:00:00Z");

        // --- 3. AJOUT DE LA COUCHE 3D GOOGLE (Par dessus OSM) ---
        if(google3DTiles) {
            viewer.scene.primitives.add(google3DTiles);
            // On s'assure qu'elle est visible au début
            google3DTiles.show = true; 
        }

        // --- 4. LE BÂTIMENT (Toujours visible) ---
        if (buildingGeoJson) {
            const dataSource = await Cesium.GeoJsonDataSource.load(buildingGeoJson, {
                clampToGround: true 
            });
            viewer.dataSources.add(dataSource);
            
            const entities = dataSource.entities.values;
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (entity.polygon) {
                    buildingEntity = entity; // On le stocke
                    
                    // Style Jaune "Goodlife" permanent
                    entity.polygon.material = Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.9);
                    entity.polygon.outline = true;
                    entity.polygon.outlineColor = Cesium.Color.WHITE;
                    entity.polygon.outlineWidth = 3;
                    entity.polygon.extrudedHeight = 45; // Hauteur 3D
                }
            }
        }

        // --- 5. UI & Lancement ---
        createWalkingRadius();
        createPremiumMarkers(poisData);
        setupInteractions();
        
        // Démarrage
        resetView();

    } catch (e) {
        console.error("ERREUR:", e);
        alert("Erreur de chargement.");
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
            position: CENTER_CARTESIAN,
            ellipse: {
                semiMinorAxis: z.r,
                semiMajorAxis: z.r,
                height: 5, // Très proche du sol pour le mode 2D
                fill: false,
                outline: true,
                outlineColor: Cesium.Color.WHITE.withAlpha(0.9), // Blanc pur pour bien voir sur le fond carte
                outlineWidth: 4,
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
                backgroundColor: Cesium.Color.BLACK.withAlpha(0.8),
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
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 10000), // Visible de plus loin en 2D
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

// --- LOGIQUE VUES & ROTATION ---

function startRotation() { 
    if(!isRotating) return; 
    viewer.clock.onTick.addEventListener(rotateCamera); 
}
function stopRotation() { 
    isRotating = false; 
    viewer.clock.onTick.removeEventListener(rotateCamera); 
    // Important: on "relâche" la caméra pour que l'utilisateur puisse bouger
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
}

// CORRECTION BUG ROTATION : On tourne autour du point central, pas autour de la caméra
function rotateCamera() { 
    if(isRotating) {
        viewer.camera.rotate(CENTER_CARTESIAN, 0.002); 
    }
}

window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

// MODE 3D IMMERSIF (Reset)
window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    
    // 1. RE-ACTIVER LA 3D GOOGLE
    if(google3DTiles) google3DTiles.show = true;
    
    // 2. CACHER L'INTERFACE CARTE
    poiEntities.forEach(i => i.entity.show = false);
    walkingCircles.forEach(e => e.show = false);
    
    // 3. S'ASSURER QUE LE BATIMENT EST LA
    if(buildingEntity) buildingEntity.show = true;

    // 4. ZOOM IMMERSIF (Rotation autour du centre)
    // On place la caméra à une position relative et on la lock pour la rotation
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT - 0.003, 300), // Un peu au sud, 300m haut
        orientation: { 
            heading: 0, 
            pitch: Cesium.Math.toRadians(-25), 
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

    // 1. DÉSACTIVER LA 3D GOOGLE (Pour voir la carte routière OSM dessous)
    if(google3DTiles) google3DTiles.show = false;

    // 2. AFFICHER L'INTERFACE CARTE
    walkingCircles.forEach(e => e.show = true);
    poiEntities.forEach(i => { i.entity.show = (i.type === cat); });
    
    // 3. BATIMENT TOUJOURS LA
    if(buildingEntity) buildingEntity.show = true;

    // 4. VUE DU DESSUS (GPS)
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 1800), // Altitude 1.8km
        orientation: { 
            heading: 0, 
            pitch: Cesium.Math.toRadians(-90), // Vertical strict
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
