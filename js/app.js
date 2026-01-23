import { CONFIG } from './config.js';

// Token Cesium
Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 
let hoveredEntity = null;
let google3DTiles = null;
let buildingEntity = null; 

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

async function initApp() {
    console.log("🚀 Démarrage Good Place (Fix Rotation & Map)...");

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

        // --- 2. FOND DE CARTE 2D : CARTO DB (Ultra Stable) ---
        // On remplace OSM par CartoDB Voyager. C'est plus joli et ça charge toujours.
        // Pas de clé API nécessaire -> Pas d'écran bleu/noir.
        const cartoMap = new Cesium.UrlTemplateImageryProvider({
            url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_nolabels/{z}/{x}/{y}.png',
            subdomains: ['a', 'b', 'c', 'd'],
            credit: 'CartoDB'
        });

        // --- 3. VIEWER ---
        viewer = new Cesium.Viewer('myMap', {
            imageryProvider: cartoMap, // Utilisation de CartoDB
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

        // Lumière
        viewer.scene.globe.enableLighting = true;
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T14:00:00Z");

        // --- 4. GOOGLE 3D (Visible au démarrage) ---
        if(google3DTiles) {
            viewer.scene.primitives.add(google3DTiles);
            google3DTiles.show = true; 
        }

        // --- 5. LE BÂTIMENT (Correctif "Flottant") ---
        if (buildingGeoJson) {
            const dataSource = await Cesium.GeoJsonDataSource.load(buildingGeoJson, { clampToGround: true });
            viewer.dataSources.add(dataSource);
            
            const entities = dataSource.entities.values;
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (entity.polygon) {
                    buildingEntity = entity;

                    // A. COULEUR DE "REMPLISSAGE" (Subtile)
                    entity.polygon.material = Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.3);
                    entity.polygon.outline = false; // On désactive l'outline automatique du polygone

                    // B. VOLUME (Extrusion)
                    // On le cale au sol relatif au terrain Google
                    entity.polygon.heightReference = Cesium.HeightReference.RELATIVE_TO_GROUND;
                    entity.polygon.extrudedHeight = 35; 
                    entity.polygon.extrudedHeightReference = Cesium.HeightReference.RELATIVE_TO_GROUND;

                    // C. CONTOUR JAUNE (Ligne séparée pour éviter le flottement)
                    // On récupère les points du polygone pour dessiner une ligne au sommet
                    const positions = entity.polygon.hierarchy.getValue().positions;
                    viewer.entities.add({
                        polyline: {
                            positions: positions,
                            width: 6, // Epais
                            material: Cesium.Color.fromCssColorString('#E8AA24'), // Jaune Goodlife
                            clampToGround: false, // On ne la plaque pas au sol, on la laisse suivre le toit du volume
                            zIndex: 1000
                        }
                    });
                    // On ajoute une ligne au sol aussi pour bien marquer l'emprise
                    viewer.entities.add({
                        polyline: {
                            positions: positions,
                            width: 6,
                            material: Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.6),
                            clampToGround: true // Celle-ci colle au terrain
                        }
                    });
                }
            }
        }

        // --- 6. UI ---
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
    const zones = [ { r: 400, t: "5 min" }, { r: 800, t: "10 min" }, { r: 1200, t: "15 min" } ];
    zones.forEach(z => {
        // Cercle gris foncé pour contraste sur carte claire
        walkingCircles.push(viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT),
            ellipse: {
                semiMinorAxis: z.r, semiMajorAxis: z.r, height: 10,
                fill: false, outline: true,
                outlineColor: Cesium.Color.fromCssColorString('#555').withAlpha(0.8),
                outlineWidth: 3, show: false
            }
        }));
        // Texte
        walkingCircles.push(viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (z.r / 111000)),
            label: {
                text: z.t, font: 'bold 16px Montserrat, sans-serif',
                style: Cesium.LabelStyle.FILL, fillColor: Cesium.Color.WHITE,
                showBackground: true, backgroundColor: Cesium.Color.BLACK.withAlpha(0.7),
                backgroundPadding: new Cesium.Cartesian2(8, 5),
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM, pixelOffset: new Cesium.Cartesian2(0, -10),
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY, show: false
            }
        }));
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

// --- ANIMATION & VUES ---

function startRotation() { if(!isRotating) return; viewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { 
    isRotating = false; 
    viewer.clock.onTick.removeEventListener(rotateCamera); 
    // IMPORTANT : On déverrouille la caméra proprement
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
}

// CORRECTION ROTATION : On utilise rotateRight pour tourner l'horizon à plat
function rotateCamera() { 
    if(isRotating) viewer.camera.rotateRight(0.001); 
}

window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

// MODE 3D IMMERSIF
window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    
    if(google3DTiles) google3DTiles.show = true;
    poiEntities.forEach(i => i.entity.show = false);
    walkingCircles.forEach(e => e.show = false);
    if(buildingEntity) buildingEntity.show = true;

    // ZOOM CIBLÉ SUR LE BÂTIMENT (LookAt)
    // Cette méthode "verrouille" la caméra sur le bâtiment, ce qui rend la rotation parfaite
    const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);
    const heading = Cesium.Math.toRadians(0);
    const pitch = Cesium.Math.toRadians(-25);
    const range = 350; // Distance caméra

    viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, 0), {
        offset: new Cesium.HeadingPitchRange(heading, pitch, range),
        duration: 2.0,
        complete: () => {
            // Une fois arrivé, on active la rotation automatique
            // On utilise lookAt pour fixer le pivot au centre du batiment
            viewer.camera.lookAt(center, new Cesium.HeadingPitchRange(heading, pitch, range));
            isRotating = true;
            startRotation();
        }
    });
};

// MODE CARTE 2D
window.filterCategory = function(cat) {
    stopRotation(); // Cela libère aussi le "lookAt" grâce au code dans stopRotation()
    
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    if(google3DTiles) google3DTiles.show = false;
    walkingCircles.forEach(e => e.show = true);
    poiEntities.forEach(i => { i.entity.show = (i.type === cat); });
    if(buildingEntity) buildingEntity.show = true;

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
