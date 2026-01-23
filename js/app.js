import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 
let hoveredEntity = null;
let google3DTiles = null;
let buildingEntities = [];

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];
const CENTER_CARTESIAN = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);

async function initApp() {
    console.log("🚀 Démarrage Good Place (V2 Style & Fix)...");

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

        // --- 2. CONFIGURATION AZURE MAPS (FIX MAP BLEUE) ---
        // On force le format standard. Note: "language" assure d'avoir les labels locaux.
        const azureImagery = new Cesium.UrlTemplateImageryProvider({
            url: `https://atlas.microsoft.com/map/tile?api-version=2.0&tilesetId=microsoft.base.road&zoom={z}&x={x}&y={y}&subscription-key=${CONFIG.azureMapsKey}&language=fr-FR&view=Auto`,
            credit: 'Microsoft Azure Maps'
        });

        // --- 3. VIEWER ---
        viewer = new Cesium.Viewer('myMap', {
            imageryProvider: azureImagery, 
            baseLayerPicker: false,
            terrainProvider: undefined, 
            scene3DOnly: true, // Note: On reste en moteur 3D, mais on bougera la caméra pour simuler la 2D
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

        // Lumière par défaut (pour la 3D)
        viewer.scene.globe.enableLighting = true;
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T14:00:00Z"); // Midi solaire (plus lumineux)

        // --- 4. GOOGLE 3D AVEC STYLE (LE FIX "GRIS") ---
        if(google3DTiles) {
            // C'est ici la magie : On applique un Shader qui rend tout GRIS
            google3DTiles.customShader = new Cesium.CustomShader({
                lightingModel: Cesium.LightingModel.UNLIT, // Ignore le soleil pour avoir un gris mat et propre
                fragmentShaderText: `
                    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
                        // On récupère la couleur originale de Google
                        vec3 color = material.diffuse;
                        // Formule mathématique pour convertir en Niveaux de Gris
                        float gray = dot(color, vec3(0.2126, 0.7152, 0.0722));
                        // On applique le gris (+ un léger assombrissement pour faire ressortir ton batiment)
                        material.diffuse = vec3(gray) * 0.8; 
                        material.alpha = 1.0;
                    }
                `
            });

            viewer.scene.primitives.add(google3DTiles);
            google3DTiles.show = true; 
        }

        // --- 5. LE BÂTIMENT CIBLE (POP EFFECT) ---
        if (buildingGeoJson) {
            const dataSource = await Cesium.GeoJsonDataSource.load(buildingGeoJson, { clampToGround: true });
            const entities = dataSource.entities.values;
            
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (entity.polygon) {
                    
                    // On crée un volume unique, SOLIDE et VIBRANT
                    // Plus de contour jaune moche, mais un bloc "Holographique" ou "Maquette"
                    const volume = viewer.entities.add({
                        polygon: {
                            hierarchy: entity.polygon.hierarchy,
                            // Couleur Orange GoodLife bien opaque pour trancher sur le gris
                            material: Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.85), 
                            extrudedHeight: 35, // Hauteur du batiment
                            extrudedHeightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                            heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                            outline: true, // Un filaire très fin pour la netteté
                            outlineColor: Cesium.Color.WHITE.withAlpha(0.5),
                            outlineWidth: 1
                        }
                    });
                    buildingEntities.push(volume);
                }
            }
        }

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

// --- FONCTIONS UI ---

function createWalkingRadius() {
    const zones = [ { r: 400, t: "5 min" }, { r: 800, t: "10 min" }, { r: 1200, t: "15 min" } ];
    zones.forEach(z => {
        // Cercle
        walkingCircles.push(viewer.entities.add({
            position: CENTER_CARTESIAN,
            ellipse: {
                semiMinorAxis: z.r, semiMajorAxis: z.r, height: 10,
                fill: false, outline: true,
                outlineColor: Cesium.Color.fromCssColorString('#333'), // Gris foncé sur la map claire
                outlineWidth: 2, show: false
            }
        }));
        // Texte
        walkingCircles.push(viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (z.r / 111000)),
            label: {
                text: z.t, font: 'bold 14px Montserrat, sans-serif',
                style: Cesium.LabelStyle.FILL, fillColor: Cesium.Color.WHITE,
                showBackground: true, backgroundColor: Cesium.Color.BLACK.withAlpha(0.8),
                backgroundPadding: new Cesium.Cartesian2(6, 4),
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM, pixelOffset: new Cesium.Cartesian2(0, -5),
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

function startRotation() { 
    if(!isRotating) return; 
    viewer.clock.onTick.addEventListener(rotateCamera); 
}

function stopRotation() { 
    isRotating = false; 
    viewer.clock.onTick.removeEventListener(rotateCamera); 
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
}

function rotateCamera() { 
    if(isRotating) viewer.camera.rotateRight(0.0015);
}

window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

// MODE 3D IMMERSIF
window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    
    // 1. On réactive la 3D
    if(google3DTiles) google3DTiles.show = true;
    
    // 2. On réactive la LUMIÈRE pour la 3D (sinon c'est tout plat)
    viewer.scene.globe.enableLighting = true;

    // 3. Masquer les éléments 2D
    poiEntities.forEach(i => i.entity.show = false);
    walkingCircles.forEach(e => e.show = false);
    
    // 4. Caméra
    const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);
    const range = 200.0; 
    const heading = Cesium.Math.toRadians(0.0);
    const pitch = Cesium.Math.toRadians(-20.0); 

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

// MODE CARTE 2D (AZURE)
window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    // 1. Masquer la 3D Google
    if(google3DTiles) google3DTiles.show = false; 

    // 2. IMPORTANT: DÉSACTIVER la lumière pour la carte 2D
    // Si on laisse enableLighting = true, la vue de dessus peut être noire/bleue selon l'heure virtuelle
    viewer.scene.globe.enableLighting = false;

    // 3. Afficher les éléments 2D
    walkingCircles.forEach(e => e.show = true);
    poiEntities.forEach(i => { i.entity.show = (i.type === cat); });

    // 4. Caméra vue de dessus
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
