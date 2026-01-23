import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 
let hoveredEntity = null;
let google3DTiles = null;
// On n'a plus besoin de buildingEntities car on ne dessine plus de jaune

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];
// Le point central exact pour la rotation et le shader
const CENTER_CARTESIAN = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);

async function initApp() {
    console.log("🚀 Démarrage Good Place (Final Shader Spotlight)...");

    try {
        // --- 1. DONNÉES ---
        // On charge toujours le building.json juste pour vérifier qu'il existe, 
        // mais on ne va plus le dessiner.
        const results = await Promise.allSettled([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);

        // const buildingGeoJson = results[0].value; // Plus nécessaire
        const poisData = results[1].value || [];
        google3DTiles = results[2].value; 

        // --- 2. FOND DE CARTE 2D (OSM Standard - reste en couleur) ---
        const gpsMap = new Cesium.OpenStreetMapImageryProvider({
            url : 'https://a.tile.openstreetmap.org/'
        });

        // --- 3. VIEWER ---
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
        // Heure fixe pour des ombres cohérentes
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T13:00:00Z");

        // --- 4. GOOGLE 3D AVEC SHADER "SPOTLIGHT" ---
        if(google3DTiles) {
            viewer.scene.primitives.add(google3DTiles);
            google3DTiles.show = true; 

            // --- LE COEUR DU REACTEUR : LE CUSTOM SHADER ---
            // On définit le rayon de la zone en couleur (environ 50m)
            const radius = 50.0; 
            const radiusSq = radius * radius;

            google3DTiles.customShader = new Cesium.CustomShader({
                // On passe les variables JS vers le Shader (GLSL)
                uniforms: {
                    u_centerPos: {
                        type: Cesium.UniformType.VEC3,
                        value: CENTER_CARTESIAN
                    },
                    u_radiusSq: {
                        type: Cesium.UniformType.FLOAT,
                        value: radiusSq
                    }
                },
                // Petit hack pour forcer Cesium à calculer la position mondiale des pixels
                vertexShaderText: `
                    void vertexMain(VertexInput vsInput, inout czm_modelVertexOutput vsOutput) {
                        vec3 dummy = vsInput.attributes.positionWC;
                    }
                `,
                // Le code qui tourne pour chaque pixel
                fragmentShaderText: `
                    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
                        // Position actuelle du pixel dans le monde
                        vec3 currentPos = fsInput.attributes.positionWC;

                        // Calcul de la distance au carré par rapport au centre du bâtiment
                        vec3 diff = currentPos - u_centerPos;
                        float distSq = dot(diff, diff);

                        // SI on est HORS du rayon défini...
                        if (distSq > u_radiusSq) {
                            // ... ALORS on applique l'effet gris.
                            
                            // 1. Calcul de la luminance (le niveau de gris du pixel)
                            float gray = dot(material.diffuse, vec3(0.2126, 0.7152, 0.0722));
                            
                            // 2. Mélange : On remplace la couleur par du gris.
                            // Le 2ème paramètre (0.85) gère l'intensité : 0.0 = couleur, 1.0 = noir et blanc total.
                            // "Légèrement" grisé -> on garde un peu de couleur donc 0.85 est pas mal.
                            material.diffuse = mix(material.diffuse, vec3(gray), 0.85);
                            
                            // 3. On réduit les reflets brillants hors de la zone
                            material.specular *= 0.1;
                        }
                        // SINON (si on est DANS le rayon), on ne touche à rien, la couleur reste.
                    }
                `
            });
        }

        // --- 5. LE BÂTIMENT JAUNE A ÉTÉ SUPPRIMÉ ICI ---

        // --- 6. UI ---
        createWalkingRadius();
        createPremiumMarkers(poisData);
        setupInteractions();
        
        // LANCEMENT
        resetView();

    } catch (e) {
        console.error("ERREUR:", e);
    }
}

// --- FONCTIONS UI (Inchangées) ---

function createWalkingRadius() {
    const zones = [ { r: 400, t: "5 min" }, { r: 800, t: "10 min" }, { r: 1200, t: "15 min" } ];
    zones.forEach(z => {
        walkingCircles.push(viewer.entities.add({
            position: CENTER_CARTESIAN,
            ellipse: {
                semiMinorAxis: z.r, semiMajorAxis: z.r, height: 10,
                fill: false, outline: true,
                outlineColor: Cesium.Color.fromCssColorString('#555'),
                outlineWidth: 3, show: false
            }
        }));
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
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
}
function rotateCamera() { 
    if(isRotating) viewer.camera.rotate(CENTER_CARTESIAN, 0.0015); 
}

window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

// MODE 3D IMMERSIF (Avec Shader actif)
window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    
    if(google3DTiles) google3DTiles.show = true;
    poiEntities.forEach(i => i.entity.show = false);
    walkingCircles.forEach(e => e.show = false);
    
    // Zoom très proche (180m)
    const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);
    const heading = Cesium.Math.toRadians(0.0);
    const pitch = Cesium.Math.toRadians(-25.0);
    const range = 180.0;

    viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, 0), {
        offset: new Cesium.HeadingPitchRange(heading, pitch, range),
        duration: 2.0,
        complete: () => {
            viewer.camera.lookAt(center, new Cesium.HeadingPitchRange(heading, pitch, range));
            isRotating = true;
            startRotation();
        }
    });
};

// MODE CARTE 2D (OSM couleur, Shader inactif car Google 3D masqué)
window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    if(google3DTiles) google3DTiles.show = false;
    
    walkingCircles.forEach(e => e.show = true);
    poiEntities.forEach(i => { i.entity.show = (i.type === cat); });

    // Vue Top Down
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 1500),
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
