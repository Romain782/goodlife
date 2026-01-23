import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 
// Variable pour suivre l'élément actuellement survolé par la souris
let hoveredEntity = null;

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

async function initApp() {
    console.log("🚀 Démarrage Good Place (Design Ultra Premium)...");

    try {
        // 1. SATELLITE (ArcGIS)
        const satelliteImagery = await Cesium.ArcGisMapServerImageryProvider.fromUrl(
            'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer'
        );

        // 2. CHARGEMENTS
        const results = await Promise.allSettled([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.Terrain.fromWorldTerrain(), 
            Cesium.createOsmBuildingsAsync()   
        ]);

        const buildingGeoJson = results[0].value;
        const poisData = results[1].value || [];
        const worldTerrain = results[2].value;
        const osmBuildingsTileset = results[3].value;

        // 3. VIEWER CONFIG
        viewer = new Cesium.Viewer('myMap', {
            terrainProvider: worldTerrain,
            imageryProvider: satelliteImagery,
            baseLayerPicker: false, scene3DOnly: true, selectionIndicator: false,
            timeline: false, animation: false, geocoder: false, homeButton: false,
            navigationHelpButton: false, fullscreenButton: false, infoBox: false,
            skyAtmosphere: new Cesium.SkyAtmosphere(),
            // Optimisation pour la netteté des images
            contextOptions: {
                webgl: {
                    preserveDrawingBuffer: true
                }
            }
        });

        // Réglages visuels globaux
        viewer.scene.globe.enableLighting = true;
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T13:00:00Z"); // Soleil d'été
        viewer.scene.fog.enabled = true;
        viewer.scene.fog.density = 0.0001; // Léger brouillard d'horizon pour la profondeur

        // --- 4. LA VILLE BLANCHE (Maquette) ---
        if(osmBuildingsTileset) {
            viewer.scene.primitives.add(osmBuildingsTileset);
            osmBuildingsTileset.style = new Cesium.Cesium3DTileStyle({
                color: "color('white', 0.9)" 
            });
        }

        // --- 5. TON BÂTIMENT (Héros Lumineux) ---
        if (buildingGeoJson) {
            const dataSource = await Cesium.GeoJsonDataSource.load(buildingGeoJson, { clampToGround: true });
            viewer.dataSources.add(dataSource);
            const entities = dataSource.entities.values;
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (entity.polygon) {
                    // Matériau un peu plus éclatant
                    entity.polygon.material = new Cesium.ColorMaterialProperty(
                        Cesium.Color.fromCssColorString('#FDB813').withAlpha(0.95)
                    );
                    entity.polygon.extrudedHeight = 45; 
                    entity.polygon.outline = true;
                    entity.polygon.outlineColor = Cesium.Color.WHITE.withAlpha(0.5);
                    entity.polygon.outlineWidth = 2;
                }
            }
        }

        // --- 6. EXTRAS ---
        createWalkingRadius();
        createPremiumMarkers(poisData); // NOUVELLE FONCTION PREMIUM
        setupInteractions(); // NOUVELLES INTERACTIONS (HOVER)
        resetView();

    } catch (e) { console.error("CRASH:", e); }
}

// --- FONCTIONS ---

function createWalkingRadius() {
    const zones = [ { r: 400, t: "5 min" }, { r: 800, t: "10 min" }, { r: 1200, t: "15 min" } ];
    zones.forEach(z => {
        // Cercle
        walkingCircles.push(viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT),
            ellipse: {
                semiMinorAxis: z.r, semiMajorAxis: z.r, height: 10,
                fill: false, outline: true, outlineColor: Cesium.Color.WHITE.withAlpha(0.8), outlineWidth: 4
            }
        }));
        // Étiquette
        walkingCircles.push(viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (z.r / 111000)),
            label: {
                text: z.t, font: 'bold 15px Montserrat, sans-serif',
                style: Cesium.LabelStyle.FILL, fillColor: Cesium.Color.WHITE,
                showBackground: true, backgroundColor: Cesium.Color.BLACK.withAlpha(0.8),
                backgroundPadding: new Cesium.Cartesian2(8, 5),
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                pixelOffset: new Cesium.Cartesian2(0, -10),
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
            }
        }));
    });
}

// --- NOUVEAU : MARKERS PREMIUM HAUTE DÉFINITION ---
function createPremiumMarkers(list) {
    const highResImage = generatePremiumIconCanvas(); // On génère l'image de base HD une seule fois

    list.forEach(p => {
        const e = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(p.coords[0], p.coords[1]),
            billboard: {
                image: highResImage, // Utilise l'image HD
                // On détermine l'icône spécifique à afficher par dessus dans un second temps si besoin, 
                // mais pour la netteté, on utilise le canvas généré.
                // Note: Pour simplifier et garantir la netteté, on recrée le canvas par type ici.
                image: generatePremiumIconCanvas(p.type), 
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                scale: 1.0, // Taille de base (HD)
                pixelOffset: new Cesium.Cartesian2(0, -20), // Un peu plus haut
                disableDepthTestDistance: 5000,
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 6000),
                // Animation fluide de l'échelle quand on change la propriété 'scale'
                scaleByDistance: new Cesium.NearFarScalar(1.0e2, 1.2, 8.0e6, 0.0)
            },
            properties: p,
            // Ajout d'un ID personnalisé pour identifier que c'est un marker interactif
            isMarker: true
        });
        poiEntities.push({ entity: e, type: p.type });
    });
}

// --- NOUVEAU : GÉNÉRATEUR CANVAS HD & OMBRÉ ---
function generatePremiumIconCanvas(type) {
    const size = 256; // HAUTE RÉSOLUTION (Canvas 256x256)
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const center = size / 2;
    const radius = size * 0.4;

    // 1. Ombre portée (Glow effect premium)
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 10;

    // 2. Fond rond (avec léger dégradé pour le volume)
    const grd = ctx.createRadialGradient(center, center, radius*0.2, center, center, radius);
    grd.addColorStop(0, 'white');
    grd.addColorStop(1, '#f4f4f4');
    ctx.fillStyle = grd;
    
    ctx.beginPath(); 
    ctx.arc(center, center, radius, 0, 2 * Math.PI); 
    ctx.fill();

    // Réinitialiser l'ombre pour la bordure et le texte
    ctx.shadowColor = 'transparent';

    // 3. Bordure Jaune Épaisse et Nette
    ctx.lineWidth = 16; // Bordure épaisse HD
    ctx.strokeStyle = '#E8AA24';
    ctx.stroke();

    // 4. Icône Emoji HD
    ctx.font = `bold ${size * 0.45}px Arial`; // Grande police nette
    ctx.textAlign = 'center'; 
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#333'; // Couleur de l'emoji (si le navigateur ne supporte pas la couleur native)
    let i = '📍';
    if(type==='restaurant')i='🍴'; if(type==='hotel')i='🛏️'; if(type==='shop')i='🛒'; if(type==='park')i='🌳';
    // Ajustement vertical fin pour centrer l'emoji
    ctx.fillText(i, center, center + (size*0.02));

    return canvas.toDataURL();
}

// --- NOUVEAU : INTERACTIONS AVANCÉES (HOVER) ---
function setupInteractions() {
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);

    // 1. GESTION DU SURVOL (HOVER ANIMATION)
    handler.setInputAction(function(movement) {
        const pickedObject = viewer.scene.pick(movement.endPosition);
        
        // Si on survole un objet et que c'est un de nos markers
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.isMarker) {
            // Si ce n'est pas déjà celui qu'on survole
            if(hoveredEntity !== pickedObject.id) {
                // Reset l'ancien
                if(hoveredEntity) hoveredEntity.billboard.scale = 1.0;
                
                // Anime le nouveau
                hoveredEntity = pickedObject.id;
                // Animation fluide : on change l'échelle à 1.3
                hoveredEntity.billboard.scale = 1.3; 
                // Changer le curseur
                viewer.container.style.cursor = 'pointer';
            }
        } else {
            // On ne survole plus rien d'intéressant
            if (hoveredEntity) {
                // Reset l'ancien
                hoveredEntity.billboard.scale = 1.0;
                hoveredEntity = null;
                viewer.container.style.cursor = 'default';
            }
        }
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);


    // 2. GESTION DU CLIC
    handler.setInputAction(function (movement) {
        const pickedObject = viewer.scene.pick(movement.position);
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.properties) {
            stopRotation();
            // Petit effet de "pulse" au clic (optionnel, peut être trop)
            // pickedObject.id.billboard.scale = 1.5; setTimeout(() => pickedObject.id.billboard.scale = 1.3, 100);

            const p = pickedObject.id.properties;
            showInfoCard({ name: getVal(p.name), time: getVal(p.time), type: getVal(p.type), img: getVal(p.img), desc: getVal(p.desc) });
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    // Arrêt rotation au clic maintenu
    handler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.LEFT_DOWN);
}

function getVal(p) { return (p && p.getValue) ? p.getValue() : (p || ""); }

// --- ANIMATION & UI ---
function startRotation() { if(!isRotating) return; viewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { isRotating = false; viewer.clock.onTick.removeEventListener(rotateCamera); }
function rotateCamera() { if(isRotating) viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, 0.0003); }

window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    poiEntities.forEach(i => i.entity.show = true);
    walkingCircles.forEach(e => e.show = true);
    
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 300),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-25), roll: 0 },
        duration: 2.0,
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
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 600),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-45), roll: 0 },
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
