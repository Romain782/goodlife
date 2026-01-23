import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

let viewer;
let isRotating = true;
let poiEntities = []; 
let walkingCircles = []; 
let hoveredEntity = null;

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];

async function initApp() {
    console.log("🚀 Démarrage Good Place (Fix Black Screen)...");

    try {
        // --- 1. SATELLITE (Méthode Directe Anti-Blocage) ---
        // On utilise l'URL directe des tuiles ArcGIS pour éviter les erreurs de Tracking Prevention
        const directSatellite = new Cesium.UrlTemplateImageryProvider({
            url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            credit: 'Esri, Maxar'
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
            imageryProvider: directSatellite, // <--- C'est ça qui corrige l'écran noir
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
            contextOptions: { webgl: { devicePixelRatio: window.devicePixelRatio } } // Pour la netteté 4K
        });

        // Ambiance "Premium"
        viewer.scene.globe.enableLighting = true;
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T10:00:00Z");
        
        // --- 4. VILLE 3D BLANCHE ---
        if(osmBuildingsTileset) {
            viewer.scene.primitives.add(osmBuildingsTileset);
            osmBuildingsTileset.style = new Cesium.Cesium3DTileStyle({
                color: "color('white', 0.9)" // Blanc "Maquette"
            });
        }

        // --- 5. TON BÂTIMENT (JAUNE HERO) ---
        if (buildingGeoJson) {
            const dataSource = await Cesium.GeoJsonDataSource.load(buildingGeoJson, { clampToGround: true });
            viewer.dataSources.add(dataSource);
            
            const entities = dataSource.entities.values;
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (entity.polygon) {
                    entity.polygon.material = Cesium.Color.fromCssColorString('#E8AA24').withAlpha(1); // Jaune Opaque
                    entity.polygon.outline = true;
                    entity.polygon.outlineColor = Cesium.Color.WHITE;
                    entity.polygon.outlineWidth = 3;
                    entity.polygon.extrudedHeight = 45; // Volume
                }
            }
        }

        // --- 6. INITIALISATION UI ---
        createWalkingRadius();
        createPremiumMarkers(poisData);
        setupInteractions();
        
        // Lancer la vue hypnotique
        resetView();

    } catch (e) {
        console.error("CRASH:", e);
        // Fallback ultime : Carte grise simple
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
        const circle = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT),
            ellipse: {
                semiMinorAxis: z.r,
                semiMajorAxis: z.r,
                height: 10,
                fill: false,
                outline: true,
                outlineColor: Cesium.Color.WHITE.withAlpha(0.9),
                outlineWidth: 4,
                show: false // Masqué par défaut (on l'affiche quand on clique sur un bouton)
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

function createPremiumMarkers(list) {
    // Génération des icônes HD
    const icons = {
        'restaurant': generatePremiumIconCanvas('restaurant', '#e74c3c'),
        'hotel': generatePremiumIconCanvas('hotel', '#3498db'),
        'shop': generatePremiumIconCanvas('shop', '#9b59b6'),
        'park': generatePremiumIconCanvas('park', '#27ae60'),
        'sport': generatePremiumIconCanvas('sport', '#f1c40f'),
        'station': generatePremiumIconCanvas('station', '#e67e22')
    };

    list.forEach(p => {
        const e = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(p.coords[0], p.coords[1]),
            billboard: {
                image: icons[p.type] || icons['shop'],
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                scale: 0.3, // Affichage net (Image source 256px affichée en ~75px)
                pixelOffset: new Cesium.Cartesian2(0, -15),
                disableDepthTestDistance: 5000,
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 6000),
                show: false // Masqué par défaut en mode 3D
            },
            properties: p,
            isMarker: true 
        });
        poiEntities.push({ entity: e, type: p.type });
    });
}

function generatePremiumIconCanvas(type, color) {
    const size = 256; 
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const center = size / 2;
    const radius = size * 0.4;

    // Ombre
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 20; ctx.shadowOffsetY = 10;

    // Fond Blanc
    ctx.beginPath(); ctx.arc(center, center, radius, 0, 2 * Math.PI);
    ctx.fillStyle = 'white'; ctx.fill();

    // Reset ombre
    ctx.shadowColor = 'transparent';

    // Bordure colorée (selon la catégorie)
    ctx.lineWidth = 15; ctx.strokeStyle = color || '#E8AA24'; ctx.stroke();

    // Icône
    ctx.font = '900 100px "Font Awesome 6 Free"'; // Utilisation de FontAwesome dans le canvas
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#333';
    
    // Mapping icônes FontAwesome (Unicode)
    let char = '\uf3c5'; // Map marker default
    if(type==='restaurant') char='\uf2e7'; // Utensils
    if(type==='hotel') char='\uf236'; // Bed
    if(type==='shop') char='\uf290'; // Shopping Bag
    if(type==='park') char='\uf1bb'; // Tree
    if(type==='sport') char='\uf44b'; // Dumbbell
    if(type==='station') char='\uf238'; // Train

    ctx.fillText(char, center, center + 10);
    return canvas.toDataURL();
}

function setupInteractions() {
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);

    // Hover Effect
    handler.setInputAction(function(movement) {
        const pickedObject = viewer.scene.pick(movement.endPosition);
        if (Cesium.defined(pickedObject) && pickedObject.id && pickedObject.id.isMarker) {
            if(hoveredEntity !== pickedObject.id) {
                if(hoveredEntity) hoveredEntity.billboard.scale = 0.3;
                hoveredEntity = pickedObject.id;
                hoveredEntity.billboard.scale = 0.4; // Grossit au survol
                viewer.container.style.cursor = 'pointer';
            }
        } else {
            if (hoveredEntity) {
                hoveredEntity.billboard.scale = 0.3;
                hoveredEntity = null;
                viewer.container.style.cursor = 'default';
            }
        }
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

    // Click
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

// --- ANIMATION & LOGIQUE VUES ---

function startRotation() { if(!isRotating) return; viewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { isRotating = false; viewer.clock.onTick.removeEventListener(rotateCamera); }
function rotateCamera() { if(isRotating) viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, 0.0003); }

// Bouton Info Batiment
window.openBuildingInfo = function() { stopRotation(); document.getElementById('buildingModal').classList.add('visible'); };

// Bouton "Vue 3D / Reset"
window.resetView = function() {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    
    // MASQUER LES CERCLES ET POIS EN MODE 3D PUR
    poiEntities.forEach(i => i.entity.show = false);
    walkingCircles.forEach(e => e.show = false);
    
    // ZOOM PROCHE HYPNOTIQUE
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 300), // Zoom 300m
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-30), roll: 0 },
        duration: 2.0,
        complete: () => { isRotating = true; startRotation(); }
    });
};

// Boutons Catégories (Vue MAP)
window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');
    
    // AFFICHER CERCLES ET POIS FILTRÉS
    walkingCircles.forEach(e => e.show = true); // Afficher les cercles de distance
    poiEntities.forEach(i => { i.entity.show = (i.type === cat); });

    // VUE DU DESSUS (GPS STYLE)
    viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 1500), // Vue plus haute (1.5km)
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-90), roll: 0 }, // Vue Top Down (-90°)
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

// Lancement direct
initApp();
