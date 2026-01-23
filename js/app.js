import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 
let hoveredEntity = null;
let google3DTiles = null; // La 3D Google
let buildingEntity = null; // Notre batiment

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

// Le centre exact du bâtiment (pour tourner autour)
const CENTER_CARTESIAN = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);

async function initApp() {
    console.log("🚀 Démarrage Mode Hybride Stable (OSM + Google 3D)...");

    try {
        // --- 1. CHARGEMENT DONNÉES ---
        const results = await Promise.allSettled([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);

        const buildingGeoJson = results[0].value;
        const poisData = results[1].value || [];
        google3DTiles = results[2].value; 

        // --- 2. VIEWER AVEC CARTE 2D FIABLE (OSM) ---
        // On utilise OpenStreetMap Standard. C'est moche en 3D mais PARFAIT pour la vue GPS 2D.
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

        // --- 3. AJOUT GOOGLE 3D (Par dessus OSM) ---
        if(google3DTiles) {
            viewer.scene.primitives.add(google3DTiles);
            google3DTiles.show = true; // On commence avec la 3D visible
        }

        // --- 4. LE BATIMENT (Style "Cage de Verre") ---
        if (buildingGeoJson) {
            const dataSource = await Cesium.GeoJsonDataSource.load(buildingGeoJson, {
                clampToGround: true 
            });
            viewer.dataSources.add(dataSource);
            
            const entities = dataSource.entities.values;
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (entity.polygon) {
                    buildingEntity = entity;

                    // A. REMPLISSAGE (Quasi transparent)
                    entity.polygon.material = Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.15);
                    
                    // B. CONTOUR (Jaune Fluo Epais)
                    entity.polygon.outline = true;
                    entity.polygon.outlineColor = Cesium.Color.fromCssColorString('#E8AA24'); // Jaune
                    entity.polygon.outlineWidth = 10; // Très épais (Note: dépend du navigateur)

                    // C. VOLUME
                    // On force le bas au sol et le haut à 40m
                    entity.polygon.heightReference = Cesium.HeightReference.CLAMP_TO_GROUND;
                    entity.polygon.extrudedHeight = 40;
                    entity.polygon.extrudedHeightReference = Cesium.HeightReference.RELATIVE_TO_GROUND;
                }
            }
        }

        // --- 5. UI ---
        createWalkingRadius();
        createPremiumMarkers(poisData);
        setupInteractions();
        
        // LANCEMENT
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
                semiMinorAxis: z.r, semiMajorAxis: z.r, height: 5,
                fill: false, outline: true,
                outlineColor: Cesium.Color.fromCssColorString('#333').withAlpha(0.8), // Gris foncé
                outlineWidth: 3, show: false
            }
        });
        walkingCircles.push(circle);

        // Texte
        const label = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (z.r / 111000)),
            label: {
                text: z.t, font: 'bold 16px Montserrat, sans-serif',
                style: Cesium.LabelStyle.FILL, fillColor: Cesium.Color.WHITE,
                showBackground: true, backgroundColor: Cesium.Color.BLACK.withAlpha(0.7),
                backgroundPadding: new Cesium.Cartesian2(8, 5),
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                pixelOffset: new Cesium.Cartesian2(0, -10),
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY, show: false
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
                scale: 0.3, pixelOffset: new Cesium.Cartesian2(0, -15),
                disableDepthTestDistance: 6000,
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 10000),
                show: false
            },
            properties: p, isMarker: true
        });
        poiEntities.push({ entity: e, type: p.type });
    });
}

function generatePremiumIcon(type, color) {
    const size = 256; 
    const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const center = size / 2; const radius = size * 0.4;

    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 10;
    ctx.beginPath(); ctx.arc(center, center, radius, 0, 2 * Math.PI); ctx.fillStyle = 'white'; ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 15; ctx.strokeStyle = color || '#E8AA24'; ctx.stroke();

    ctx.font = '900 100px "Font Awesome 6 Free"';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#333';

    let char = '\uf3c5'; 
    if(type==='restaurant') char='\uf2e7'; if(type==='hotel') char='\uf236'; 
    if(type==='shop') char='\uf290'; if(type==='park') char='\uf1bb'; 
    if(type==='sport') char='\uf44b'; if(type==='station') char='\uf238'; 

    ctx.fillText(char, center, center + 10);
    return canvas.toDataURL();
}

function setupInteractions() {
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction(function(movement) {
        const picked = viewer.scene.pick(movement.endPosition);
        if (Cesium.defined(picked) && picked.id && picked.id.isMarker) {
            if(hoveredEntity !== picked.id) {
                if(hoveredEntity) hoveredEntity.billboard.scale = 0.3;
                hoveredEntity = picked.id; hoveredEntity.billboard.scale = 0.4; 
                viewer.container.style.cursor = 'pointer';
            }
        } else {
            if (hoveredEntity) { hoveredEntity.billboard.scale = 0.3; hoveredEntity = null; viewer.container.style.cursor = 'default'; }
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

// --- ANIMATION ROTATION (Correcte) ---

function startRotation() { if(!isRotating) return; viewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { 
    isRotating = false; 
    viewer.clock.onTick.removeEventListener(rotateCamera); 
    // Libère la caméra
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
}
// Rotation autour du centre (Bâtiment)
function rotateCamera() { 
    if(isRotating) viewer.camera.rotate(CENTER_CARTESIAN, 0.0015); 
}

window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

// MODE 3D IMMERSIF (Reset)
window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    
    // 1. Activer Google 3D
    if(google3DTiles) google3DTiles.show = true;
    
    // 2. Cacher UI 2D
    poiEntities.forEach(i => i.entity.show = false);
    walkingCircles.forEach(e => e.show = false);
    if(buildingEntity) buildingEntity.show = true;

    // 3. ZOOM HYPNOTIQUE
    // Astuce : On cible un point au SUD (Latitude - 0.0012) pour que le bâtiment apparaisse en HAUT de l'écran
    const offsetTarget = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT - 0.0012);
    
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT - 0.003, 220), // Caméra placée au Sud, 220m haut
        orientation: { 
            heading: 0, // Regarde le Nord (donc vers le batiment)
            pitch: Cesium.Math.toRadians(-20), // Incliné léger
            roll: 0 
        },
        duration: 2.0,
        complete: () => { 
            // Une fois arrivé, on lock la rotation sur le vrai centre (le bâtiment)
            viewer.camera.lookAt(CENTER_CARTESIAN, new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-20), 400));
            isRotating = true; 
            startRotation(); 
        }
    });
};

// MODE CARTE (GPS)
window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    // 1. Cacher Google 3D -> Révèle OSM dessous
    if(google3DTiles) google3DTiles.show = false;

    // 2. Afficher UI 2D
    walkingCircles.forEach(e => e.show = true);
    poiEntities.forEach(i => { i.entity.show = (i.type === cat); });
    if(buildingEntity) buildingEntity.show = true;

    // 3. Vue Top Down
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 1600),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-90), roll: 0 }, 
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
