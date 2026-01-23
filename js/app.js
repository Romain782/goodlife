import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

// --- VARIABLES ---
let cesiumViewer;
let azureMap;
let google3DTiles = null;
let isRotating = true;
let azureDataSource; 
let buildingEntities = [];

// COORDONNÉES EXACTES DU BÂTIMENT
const BUILDING_COORDS = [
  [2.2636379770117685, 48.827676266948856], [2.263994935116841, 48.82739699701375],
  [2.263975966327962, 48.827376562566855], [2.26400873059913, 48.82733569364888],
  [2.2640363215635944, 48.82732320591711], [2.2640294238225067, 48.82730617718701],
  [2.2640035572935915, 48.82730277144054], [2.2639604464112324, 48.82725963196225],
  [2.2639863129402045, 48.827239197459704], [2.2635879683883218, 48.82698830649835],
  [2.262768861625716, 48.827612693441836], [2.262815421378008, 48.82763766875763],
  [2.2627757593668036, 48.827666049783375], [2.262777483802381, 48.82768988983261],
  [2.263012007001663, 48.8276808079105], [2.263106850943018, 48.8276070172318],
  [2.263143064083067, 48.82762404585969], [2.2630947798951695, 48.827659238338725],
  [2.263198246013161, 48.82771713558904], [2.2632448057655097, 48.82768648411181],
  [2.263274121165523, 48.82769670127314], [2.2632706722955334, 48.827714865109925],
  [2.26351209323596, 48.82770237747263], [2.26357412906061, 48.82765810309766],
  [2.263631079270624, 48.82767853742973], [2.2636379770117685, 48.827676266948856]
];

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];
const CENTER_CARTESIAN = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 0);

async function initApp() {
    console.log("🚀 Démarrage Good Place (V5 Stable)...");

    try {
        const results = await Promise.allSettled([
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);
        
        const poisData = results[0].value || [];
        google3DTiles = results[1].value;

        // =========================================================
        // 1. CESIUM (MOTEUR 3D)
        // =========================================================
        cesiumViewer = new Cesium.Viewer('myMap', {
            baseLayerPicker: false, terrainProvider: undefined, scene3DOnly: true,
            selectionIndicator: false, timeline: false, animation: false, geocoder: false,
            homeButton: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false,
            skyAtmosphere: new Cesium.SkyAtmosphere(),
            // On utilise une image de base fiable (Bing Maps ou par défaut) pour éviter le fond noir si Google charge mal
            imageryProvider: new Cesium.IonImageryProvider({ assetId: 2 }), 
            contextOptions: { webgl: { devicePixelRatio: window.devicePixelRatio } }
        });

        // LUMIÈRE : On éclaire la scène (Midi Solaire) pour éviter le noir
        cesiumViewer.scene.globe.enableLighting = true;
        cesiumViewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T12:00:00Z");

        // SHADER GOOGLE 3D (Style "Maquette Grise")
        if(google3DTiles) {
            // Shader SIMPLIFIÉ et ROBUSTE (Pas de calcul de distance complexe)
            google3DTiles.customShader = new Cesium.CustomShader({
                lightingModel: Cesium.LightingModel.UNLIT, // UNLIT = Pas d'ombres calculées, garantit que ce n'est jamais noir
                fragmentShaderText: `
                    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
                        vec3 color = material.diffuse;
                        // Formule N&B standard
                        float gray = dot(color, vec3(0.299, 0.587, 0.114));
                        // On éclaircit légèrement (0.9) pour un rendu propre
                        material.diffuse = vec3(gray) * 0.9;
                        material.alpha = 1.0;
                    }
                `
            });
            cesiumViewer.scene.primitives.add(google3DTiles);
        }

        // AJOUT DU BÂTIMENT (3D Dorée)
        addBuilding3D();

        // =========================================================
        // 2. AZURE MAPS (MOTEUR 2D)
        // =========================================================
        azureMap = new atlas.Map('azureMap', {
            center: [TARGET_LNG, TARGET_LAT],
            zoom: 17,
            view: 'Auto',
            authOptions: { authType: 'subscriptionKey', subscriptionKey: CONFIG.azureMapsKey }
        });

        azureMap.events.add('ready', function () {
            azureDataSource = new atlas.source.DataSource();
            azureMap.sources.add(azureDataSource);
            
            // Contour Jaune sur la 2D
            azureDataSource.add(new atlas.data.Feature(new atlas.data.Polygon([BUILDING_COORDS])));
            azureMap.layers.add([
                new atlas.layer.PolygonLayer(azureDataSource, null, { fillColor: '#E8AA24', fillOpacity: 0.3 }),
                new atlas.layer.LineLayer(azureDataSource, null, { strokeColor: '#E8AA24', strokeWidth: 3 })
            ]);

            // POIs
            const symbolLayer = new atlas.layer.SymbolLayer(azureDataSource, null, {
                iconOptions: { image: ['get', 'iconName'], size: 0.5, anchor: 'bottom', allowOverlap: true }
            });
            azureMap.layers.add(symbolLayer);
            
            // Clics
            azureMap.events.add('click', symbolLayer, (e) => {
                if (e.shapes && e.shapes.length > 0) showInfoCard(e.shapes[0].getProperties());
            });

            window.fullPoisData = poisData; 
            loadAzureIcons(['restaurant', 'park', 'sport', 'hotel', 'shop', 'station']);
        });

        // =========================================================
        // LANCEMENT
        // =========================================================
        setupInteractions();
        
        // On force un premier rafraichissement pour être sûr
        setTimeout(() => resetView(), 1000);

    } catch (e) {
        console.error("CRASH INIT:", e);
    }
}

// --- FONCTIONS CESIUM ---

function addBuilding3D() {
    // Volume Transparent
    cesiumViewer.entities.add({
        polygon: {
            hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(BUILDING_COORDS.flat())),
            material: Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.35), // Doré transparent
            height: 0,
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, // Colle au sol
            extrudedHeight: 35, 
            extrudedHeightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
        }
    });

    // Contour Néon (Ligne au sol et au toit pour l'effet "Architecture")
    const positions = Cesium.Cartesian3.fromDegreesArray(BUILDING_COORDS.flat());
    cesiumViewer.entities.add({
        corridor: {
            positions: positions,
            width: 2,
            material: Cesium.Color.fromCssColorString('#E8AA24'),
            height: 35, // Ligne sur le toit
            heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND
        }
    });
}


// --- CAMERA & VUES ---

window.resetView = function() {
    // UI
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    toggleMapEngine('3D');

    // CONFIGURATION DE LA VUE "PARIS BACKGROUND"
    // Issy est au Sud-Ouest de Paris. Pour voir Paris, il faut regarder vers le Nord-Est (Heading ~40°)
    
    const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);
    
    // Paramètres "Carte Blanche" pour la meilleure vue possible
    const heading = Cesium.Math.toRadians(40.0); // Regarde vers la Tour Eiffel / La Défense
    const pitch = Cesium.Math.toRadians(-15.0);  // Rase-mottes léger pour voir l'horizon
    const range = 450.0; // Assez de recul pour voir le contexte urbain

    cesiumViewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, 0), {
        offset: new Cesium.HeadingPitchRange(heading, pitch, range),
        duration: 2.5,
        complete: () => {
            cesiumViewer.camera.lookAt(center, new Cesium.HeadingPitchRange(heading, pitch, range));
            isRotating = true;
            startRotation();
        }
    });
};

window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    toggleMapEngine('2D');

    if(azureDataSource && window.fullPoisData) {
        // Filtre les POIs Azure sans toucher au bâtiment (qui est la première shape)
        const shapes = azureDataSource.getShapes();
        const building = shapes.find(s => s.getType() === 'Polygon'); // Sauvegarde le batiment
        
        azureDataSource.clear();
        if(building) azureDataSource.add(building); 

        const filtered = window.fullPoisData.filter(p => p.type === cat);
        const points = filtered.map(p => new atlas.Shape(new atlas.data.Point(p.coords), null, { ...p, iconName: p.type }));
        azureDataSource.add(points);

        azureMap.setCamera({ center: [TARGET_LNG, TARGET_LAT], zoom: 16.5, duration: 1000, pitch: 0 });
    }
};

function toggleMapEngine(mode) {
    const divCesium = document.getElementById('myMap');
    const divAzure = document.getElementById('azureMap');
    if(mode === '3D') {
        divCesium.classList.remove('hidden-map'); divAzure.classList.add('hidden-map');
    } else {
        divCesium.classList.add('hidden-map'); divAzure.classList.remove('hidden-map');
    }
}

// --- UTILS ---
function setupInteractions() {
    const handler = new Cesium.ScreenSpaceEventHandler(cesiumViewer.scene.canvas);
    handler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.LEFT_DOWN);
}
function startRotation() { if(!isRotating) return; cesiumViewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { isRotating = false; cesiumViewer.clock.onTick.removeEventListener(rotateCamera); cesiumViewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY); }
// Rotation très lente pour l'ambiance "Drone"
function rotateCamera() { if(isRotating) cesiumViewer.camera.rotateRight(0.0005); } 

function loadAzureIcons(types) {
    types.forEach(type => azureMap.imageSprite.add(type, generatePremiumIcon(type, getIconColor(type))));
}
function getIconColor(type) {
    const colors = { 'restaurant': '#FF6B6B', 'park': '#48dbfb', 'sport': '#feca57', 'hotel': '#54a0ff', 'shop': '#9b59b6', 'station': '#ff9f43' };
    return colors[type] || '#333';
}
function generatePremiumIcon(type, color) {
    const size = 128; 
    const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const center = size / 2; const radius = size * 0.4;
    ctx.beginPath(); ctx.arc(center, center, radius, 0, 2 * Math.PI); ctx.fillStyle = 'white'; ctx.fill();
    ctx.lineWidth = 8; ctx.strokeStyle = color; ctx.stroke();
    ctx.font = '900 50px "Font Awesome 6 Free"';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#333';
    let char = '\uf3c5'; 
    if(type==='restaurant') char='\uf2e7'; if(type==='hotel') char='\uf236'; 
    if(type==='shop') char='\uf290'; if(type==='park') char='\uf1bb'; 
    if(type==='sport') char='\uf44b'; if(type==='station') char='\uf238'; 
    ctx.fillText(char, center, center + 5);
    return canvas.toDataURL();
}
function showInfoCard(p) {
    document.getElementById('infoCard').classList.add('visible');
    document.getElementById('cardTitle').innerText = p.name;
    document.getElementById('cardTime').innerText = p.time || "5 min";
    document.getElementById('cardDesc').innerText = p.desc || "";
    document.getElementById('cardType').innerText = p.type;
}

initApp();
