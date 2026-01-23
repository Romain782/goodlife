import { CONFIG } from './config.js';

// Setup Token
Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 
let hoveredEntity = null;

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

async function initApp() {
    console.log("🚀 Démarrage Mode Google Earth (Premium UI)...");

    try {
        // --- 1. CHARGEMENT DES DONNÉES ---
        const results = await Promise.allSettled([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json()),
            // ON GARDE GOOGLE 3D COMME DEMANDÉ
            Cesium.createGooglePhotorealistic3DTileset()
        ]);

        const buildingGeoJson = results[0].value;
        const poisData = results[1].value || [];
        const google3DTiles = results[2].value; 

        // --- 2. CRÉATION DU VIEWER ---
        viewer = new Cesium.Viewer('myMap', {
            imageryProvider: false, 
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
            // Optimisation pour écrans Retina/4K
            contextOptions: { webgl: { devicePixelRatio: window.devicePixelRatio } }
        });

        // Lumière Soleil d'après-midi (Joli contraste)
        viewer.scene.globe.enableLighting = true;
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T16:00:00Z");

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
                    // JAUNE GOODLIFE
                    entity.polygon.material = Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.9);
                    // Contour Néon
                    entity.polygon.outline = true;
                    entity.polygon.outlineColor = Cesium.Color.WHITE;
                    entity.polygon.outlineWidth = 3;
                    // Volume
                    entity.polygon.extrudedHeight = 45;
                }
            }
        }

        // --- 5. FINITIONS UI ---
        createWalkingRadius();
        createPremiumMarkers(poisData);
        setupInteractions();
        
        // Lancement : Vue 3D immersive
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
        // Cercle Blanc
        const circle = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT),
            ellipse: {
                semiMinorAxis: z.r,
                semiMajorAxis: z.r,
                height: 20, // Surélevé pour être visible par dessus les toits Google en vue Map
                fill: false,
                outline: true,
                outlineColor: Cesium.Color.WHITE.withAlpha(0.9),
                outlineWidth: 4,
                show: false // Masqué par défaut (mode 3D)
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
                show: false // Masqué par défaut
            }
        });
        walkingCircles.push(label);
    });
}

// Génération Icônes HD (4K style)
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
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND, // Important pour Google 3D
                // Astuce netteté : Image 256px affichée en petit -> Super net
                scale: 0.25, 
                pixelOffset: new Cesium.Cartesian2(0, -15),
                disableDepthTestDistance: 6000,
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 7000),
                show: false // Masqué par défaut en mode 3D
            },
            properties: p,
            isMarker: true
        });
        poiEntities.push({ entity: e, type: p.type });
    });
}

function generatePremiumIcon(type, color) {
    const size = 256; // Canvas HD
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const center = size / 2;
    const radius = size * 0.4;

    // Ombre
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 20; ctx.shadowOffsetY = 10;

    // Fond Blanc
    ctx.beginPath(); ctx.arc(center, center, radius, 0, 2 * Math.PI);
    ctx.fillStyle = 'white'; ctx.fill();

    // Reset Ombre
    ctx.shadowColor = 'transparent';

    // Bordure Colorée
    ctx.lineWidth = 15; ctx.strokeStyle = color || '#E8AA24'; ctx.stroke();

    // Icône (FontAwesome Unicode)
    ctx.font = '900 100px "Font Awesome 6 Free"';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#333';

    let char = '\uf3c5'; // Pin default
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

    // Hover
    handler.setInputAction(function(movement) {
        const picked = viewer.scene.pick(movement.endPosition);
        if (Cesium.defined(picked) && picked.id && picked.id.isMarker) {
            if(hoveredEntity !== picked.id) {
                if(hoveredEntity) hoveredEntity.billboard.scale = 0.25;
                hoveredEntity = picked.id;
                hoveredEntity.billboard.scale = 0.35; // Grossit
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

    // Click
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
function stopRotation() { isRotating = false; viewer.clock.onTick.removeEventListener(rotateCamera); }
function rotateCamera() { if(isRotating) viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, 0.0004); }

window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

// MODE 3D IMMERSIF (Reset)
window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    
    // Cacher les éléments de carte
    poiEntities.forEach(i => i.entity.show = false);
    walkingCircles.forEach(e => e.show = false);
    
    // Zoom proche du bâtiment + inclinaison
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 350), // Altitude 350m
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-25), roll: 0 },
        duration: 2.0,
        complete: () => { isRotating = true; startRotation(); }
    });
};

// MODE CARTE (Filtres)
window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    // Afficher les éléments de carte
    walkingCircles.forEach(e => e.show = true);
    poiEntities.forEach(i => { i.entity.show = (i.type === cat); }); // Filtre actif

    // Vue du dessus (Top Down)
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 1400), // Altitude 1400m
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-90), roll: 0 }, // -90 = Vertical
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
