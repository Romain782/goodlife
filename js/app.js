import { CONFIG } from './config.js';
import { SECURE_CONFIG } from './secure_config.js'; // Juste pour récupérer path si besoin, sinon on garde en dur

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 
let google3DTiles = null;
let globalInfoData = null; // Stockera le texte "A propos"

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];
const CENTER_CARTESIAN = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);

async function initApp() {
    console.log("🚀 Démarrage Good Place (Multi-Shop & Rich Text)...");

    try {
        const results = await Promise.allSettled([
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);

        const allData = results[0].value || [];
        // On sépare les POIs classiques de l'objet "Info Site"
        const poisData = allData.filter(item => item.type !== 'global_info');
        globalInfoData = allData.find(item => item.type === 'global_info') || { desc: "<h2>Bienvenue</h2><p>Description par défaut...</p>" };

        google3DTiles = results[1].value; 

        // --- MAP 2D (OSM) ---
        const gpsMap = new Cesium.OpenStreetMapImageryProvider({
            url : 'https://a.tile.openstreetmap.org/'
        });

        // --- VIEWER ---
        viewer = new Cesium.Viewer('myMap', {
            imageryProvider: gpsMap,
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

        viewer.scene.globe.enableLighting = true;
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T13:00:00Z");

        // --- GOOGLE 3D & SHADER ---
        if(google3DTiles) {
            viewer.scene.primitives.add(google3DTiles);
            google3DTiles.show = true; 

            const radius = 60.0; 
            google3DTiles.customShader = new Cesium.CustomShader({
                uniforms: {
                    u_centerPos: { type: Cesium.UniformType.VEC3, value: CENTER_CARTESIAN },
                    u_radiusSq: { type: Cesium.UniformType.FLOAT, value: radius * radius }
                },
                vertexShaderText: `void vertexMain(VertexInput vsInput, inout czm_modelVertexOutput vsOutput) { vec3 dummy = vsInput.attributes.positionWC; }`,
                fragmentShaderText: `
                    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
                        vec3 currentPos = fsInput.attributes.positionWC;
                        vec3 diff = currentPos - u_centerPos;
                        float distSq = dot(diff, diff);
                        if (distSq > u_radiusSq) {
                            float gray = dot(material.diffuse, vec3(0.2126, 0.7152, 0.0722));
                            material.diffuse = mix(material.diffuse, vec3(gray), 0.85);
                            material.specular *= 0.1;
                        }
                    }
                `
            });
        }

        // --- UI & INTERACTIONS ---
        createWalkingRadius();
        createPremiumMarkers(poisData);
        setupInteractions();
        resetView();

    } catch (e) {
        console.error("ERREUR:", e);
    }
}

// --- GESTION DU MODAL "A PROPOS" DYNAMIQUE ---
window.openBuildingInfo = function() { 
    stopRotation(); 
    const modal = document.getElementById('buildingModal');
    const contentBox = modal.querySelector('.modal-content-body');
    
    // On injecte le HTML riche venant du JSON
    contentBox.innerHTML = globalInfoData.desc;
    
    modal.classList.add('visible'); 
};

// --- ICONES & MARQUEURS ---

function createPremiumMarkers(list) {
    list.forEach(p => {
        // Détection automatique de l'icône et couleur selon le sous-type
        const style = getIconStyle(p.type);
        
        const e = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(p.coords[0], p.coords[1]),
            billboard: {
                image: generateIconCanvas(style.icon, style.color),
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

function getIconStyle(type) {
    // PAR DÉFAUT
    let s = { icon: '📍', color: '#E8AA24' };

    // COMMERCES (Sous-catégories)
    if (type === 'shop_pharmacy') return { icon: '⚕️', color: '#2ecc71' }; // Vert
    if (type === 'shop_bakery')   return { icon: '🥐', color: '#d35400' }; // Orange Brulé
    if (type === 'shop_medical')  return { icon: '🩺', color: '#e74c3c' }; // Rouge
    if (type === 'shop_post')     return { icon: '✉️', color: '#f1c40f' }; // Jaune Poste
    if (type === 'shop_market')   return { icon: '🛒', color: '#3498db' }; // Bleu
    if (type === 'shop')          return { icon: '🛍️', color: '#9b59b6' }; // Violet (Défaut)

    // AUTRES
    if (type === 'restaurant')    return { icon: '🍴', color: '#FF6B6B' };
    if (type === 'hotel')         return { icon: '🛏️', color: '#54a0ff' };
    if (type === 'park')          return { icon: '🌳', color: '#48dbfb' };
    if (type === 'sport')         return { icon: '🏋️', color: '#feca57' };
    if (type === 'station')       return { icon: '🚆', color: '#ff9f43' };
    
    return s;
}

function generateIconCanvas(char, color) {
    const size = 256; 
    const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const center = size / 2; const radius = size * 0.4;

    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 10;
    ctx.beginPath(); ctx.arc(center, center, radius, 0, 2 * Math.PI); ctx.fillStyle = 'white'; ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 15; ctx.strokeStyle = color; ctx.stroke();

    // On utilise une police standard qui supporte bien les émojis
    ctx.font = '100px Arial, "Segoe UI Emoji", "Apple Color Emoji"';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'black'; // Emojis ont leur propre couleur souvent

    ctx.fillText(char, center, center + 12);
    return canvas.toDataURL();
}

// --- FILTRES ---
window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    if(google3DTiles) google3DTiles.show = false;
    walkingCircles.forEach(e => e.show = true);
    
    // LOGIQUE DE FILTRE AMÉLIORÉE
    poiEntities.forEach(i => { 
        // Si on demande 'shop', on affiche tout ce qui commence par 'shop_'
        if (cat === 'shop') {
            i.entity.show = i.type.startsWith('shop');
        } else {
            i.entity.show = (i.type === cat); 
        }
    });

    // Vue Top Down
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 1500),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-90), roll: 0 }, 
        duration: 1.5
    });
};

// ... (Le reste des fonctions setupInteractions, resetView, etc. reste identique) ...
// Copie les fonctions setupInteractions, startRotation, stopRotation, rotateCamera, showInfoCard, getVal depuis l'ancien fichier
// Assure-toi juste que initApp est bien lancé à la fin.

function setupInteractions() {
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    // ... (Code interaction hover/click inchangé) ...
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

function startRotation() { if(!isRotating) return; viewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { 
    isRotating = false; 
    viewer.clock.onTick.removeEventListener(rotateCamera); 
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
}
function rotateCamera() { 
    if(isRotating) viewer.camera.rotate(CENTER_CARTESIAN, 0.0015); 
}

window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    
    if(google3DTiles) google3DTiles.show = true;
    poiEntities.forEach(i => i.entity.show = false);
    walkingCircles.forEach(e => e.show = false);
    
    const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);
    viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, 0), {
        offset: new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-25), 180),
        duration: 2.0,
        complete: () => {
            viewer.camera.lookAt(center, new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-25), 180));
            isRotating = true;
            startRotation();
        }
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

function createWalkingRadius() {
    const zones = [ { r: 400, t: "5 min" }, { r: 800, t: "10 min" }, { r: 1200, t: "15 min" } ];
    zones.forEach(z => {
        walkingCircles.push(viewer.entities.add({
            position: CENTER_CARTESIAN,
            ellipse: { semiMinorAxis: z.r, semiMajorAxis: z.r, height: 10, fill: false, outline: true, outlineColor: Cesium.Color.fromCssColorString('#555'), outlineWidth: 3, show: false }
        }));
        walkingCircles.push(viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (z.r / 111000)),
            label: { text: z.t, font: 'bold 16px Montserrat, sans-serif', style: Cesium.LabelStyle.FILL, fillColor: Cesium.Color.WHITE, showBackground: true, backgroundColor: Cesium.Color.BLACK.withAlpha(0.7), backgroundPadding: new Cesium.Cartesian2(8, 5), verticalOrigin: Cesium.VerticalOrigin.BOTTOM, pixelOffset: new Cesium.Cartesian2(0, -10), heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY, show: false }
        }));
    });
}

initApp();
