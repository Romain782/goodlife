import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 
let hoveredEntity = null; // Pour gérer le survol de la souris

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

async function initApp() {
    console.log("🚀 Démarrage Good Place (Mode Anti-Blocage)...");

    try {
        // --- 1. LE SECRET ANTI-ECRAN NOIR ---
        // Au lieu d'utiliser un "Provider" complexe qui se fait bloquer par le navigateur,
        // on utilise UrlTemplateImageryProvider. C'est juste un lien vers des images.
        // Le navigateur voit ça comme une simple image de fond, donc il ne bloque pas !
        const safeSatellite = new Cesium.UrlTemplateImageryProvider({
            url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            credit: 'Esri, Maxar, Earthstar Geographics'
        });

        // --- 2. CHARGEMENTS ---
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

        // --- 3. VIEWER ---
        viewer = new Cesium.Viewer('myMap', {
            terrainProvider: worldTerrain,
            imageryProvider: safeSatellite, // <--- Utilisation du lien direct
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
            skyAtmosphere: new Cesium.SkyAtmosphere(),
            // Force la haute résolution pour les écrans type Retina/4K
            contextOptions: {
                webgl: { devicePixelRatio: window.devicePixelRatio }
            }
        });

        // Lumière & Ambiance
        viewer.scene.globe.enableLighting = true;
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T10:00:00Z"); // Matin (bonnes ombres)
        
        // --- 4. VILLE 3D BLANCHE ---
        if(osmBuildingsTileset) {
            viewer.scene.primitives.add(osmBuildingsTileset);
            osmBuildingsTileset.style = new Cesium.Cesium3DTileStyle({
                color: "color('white', 0.9)" 
            });
        }

        // --- 5. TON BÂTIMENT (Héros) ---
        if (buildingGeoJson) {
            const dataSource = await Cesium.GeoJsonDataSource.load(buildingGeoJson, { clampToGround: true });
            viewer.dataSources.add(dataSource);
            
            const entities = dataSource.entities.values;
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (entity.polygon) {
                    entity.polygon.material = Cesium.Color.fromCssColorString('#E8AA24').withAlpha(1);
                    entity.polygon.outline = false; 
                    entity.polygon.extrudedHeight = 45; // Hauteur
                }
            }
        }

        // --- 6. EXTRAS ---
        createWalkingRadius();
        createPremiumMarkers(poisData);
        setupInteractions();
        resetView();

    } catch (e) {
        console.error("CRASH:", e);
        // Fallback d'urgence : Si tout plante, on met une carte grise basique pour ne pas avoir d'écran noir
        viewer.imageryLayers.addImageryProvider(new Cesium.GridImageryProvider());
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
        // Cercle
        walkingCircles.push(viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT),
            ellipse: {
                semiMinorAxis: z.r,
                semiMajorAxis: z.r,
                height: 10,
                fill: false,
                outline: true,
                outlineColor: Cesium.Color.WHITE.withAlpha(0.9),
                outlineWidth: 4 // Trait bien visible
            }
        }));

        // Texte
        walkingCircles.push(viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (z.r / 111000)),
            label: {
                text: z.t,
                font: 'bold 14px Montserrat, sans-serif',
                style: Cesium.LabelStyle.FILL,
                fillColor: Cesium.Color.WHITE,
                showBackground: true,
                backgroundColor: Cesium.Color.BLACK.withAlpha(0.7), // Fond noir sous le texte
                backgroundPadding: new Cesium.Cartesian2(6, 4),
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                pixelOffset: new Cesium.Cartesian2(0, -10),
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
            }
        }));
    });
}

// --- ICONES PREMIUM (CORRECTION TAILLE) ---
function createPremiumMarkers(list) {
    // On génère une seule fois les images HD pour chaque type
    const icons = {
        'restaurant': generatePremiumIconCanvas('restaurant'),
        'hotel': generatePremiumIconCanvas('hotel'),
        'shop': generatePremiumIconCanvas('shop'),
        'park': generatePremiumIconCanvas('park')
    };

    list.forEach(p => {
        const e = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(p.coords[0], p.coords[1]),
            billboard: {
                image: icons[p.type] || icons['shop'], // Image HD 256px
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                
                // LE CORRECTIF EST ICI :
                // On a une image de 256px (HD). Si on met scale: 1.0, elle fait 256px à l'écran (énorme).
                // On met scale: 0.25 -> Elle s'affiche en 64px à l'écran, mais avec la netteté du 256px.
                scale: 0.25, 
                
                pixelOffset: new Cesium.Cartesian2(0, -10),
                disableDepthTestDistance: 5000,
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 6000)
            },
            properties: p,
            // Tag pour l'interaction
            isMarker: true 
        });
        poiEntities.push({ entity: e, type: p.type });
    });
}

function generatePremiumIconCanvas(type) {
    const size = 256; // Canevas Haute Définition
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    
    const centerX = size / 2;
    const centerY = size / 2;
    const radius = size * 0.4; // Le rond fait 80% du canvas

    // 1. Ombre portée (Glow)
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 10;

    // 2. Fond Blanc Rond
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
    ctx.fillStyle = 'white';
    ctx.fill();

    // Reset ombre pour le reste
    ctx.shadowColor = 'transparent';

    // 3. Bordure Jaune
    ctx.lineWidth = 20; // Bordure épaisse
    ctx.strokeStyle = '#E8AA24';
    ctx.stroke();

    // 4. Icône
    ctx.font = 'bold 100px Arial'; // Très grosse police
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#333';
    
    let iconChar = '📍';
    if(type === 'restaurant') iconChar = '🍴';
    if(type === 'hotel') iconChar = '🛏️';
    if(type === 'shop') iconChar = '🛒';
    if(type === 'park') iconChar = '🌳';

    // Petit ajustement vertical pour centrer l'emoji
    ctx.fillText(iconChar, centerX, centerY + 10);

    return canvas.toDataURL();
}

// --- INTERACTIONS (SURVOL & CLIC) ---
function setupInteractions() {
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);

    // 1. SURVOL (Hover)
    handler.setInputAction(function(movement) {
        const pickedObject = viewer.scene.pick(movement.endPosition);
        
        // Si on survole un marker
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.isMarker) {
            // Si c'est un nouveau marker survolé
            if(hoveredEntity !== pickedObject.id) {
                // Reset l'ancien
                if(hoveredEntity) hoveredEntity.billboard.scale = 0.25; // Retour à la taille normale
                
                // Active le nouveau
                hoveredEntity = pickedObject.id;
                hoveredEntity.billboard.scale = 0.35; // Grossit un peu (Animation)
                
                viewer.container.style.cursor = 'pointer';
            }
        } else {
            // On ne survole rien
            if (hoveredEntity) {
                hoveredEntity.billboard.scale = 0.25; // Retour taille normale
                hoveredEntity = null;
                viewer.container.style.cursor = 'default';
            }
        }
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

    // 2. CLIC
    handler.setInputAction(function (movement) {
        const pickedObject = viewer.scene.pick(movement.position);
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.properties) {
            stopRotation();
            const p = pickedObject.id.properties;
            showInfoCard({ name: getVal(p.name), time: getVal(p.time), type: getVal(p.type), img: getVal(p.img), desc: getVal(p.desc) });
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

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
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 400),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-30), roll: 0 },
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
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 700),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-50), roll: 0 },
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
