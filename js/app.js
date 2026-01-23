import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

// =========================================================
// 🎛️ SETTINGS : RÉGLAGES VUE & BÂTIMENT
// =========================================================
const SETTINGS = {
    // --- CAMÉRA (Calibrée pour ressembler à l'Image 1) ---
    camera: {
        heading: 38.0,  // Orientation vers Paris/Tour Eiffel
        pitch: -22.0,   // Angle rase-mottes pour voir l'horizon
        range: 480.0,   // Distance pour englober le bâtiment et le quartier
    },
    // --- BÂTIMENT ---
    building: {
        heightTop: 35,   // Hauteur du toit (en mètres)
        opacity: 0.4,    // Transparence
        color: '#E8AA24' // Jaune Goodlife
    },
    // --- CERCLES DE MARCHE ---
    circles: [
        { dist: 400,  label: "5 min" },
        { dist: 800,  label: "10 min" },
        { dist: 1200, label: "15 min" }
    ]
};
// =========================================================


let cesiumViewer;
let azureMap;
let google3DTiles = null;
let isRotating = true;
let azureDataSource; 
let globalInfoData = null; // AJOUT : Stockage du texte "A propos"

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

async function initApp() {
    console.log("🚀 Démarrage Good Place (Fix Final + Subtypes)...");

    try {
        const results = await Promise.allSettled([
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);
        
        // MODIFICATION ICI : Séparation des données
        const allData = results[0].value || [];
        const poisData = allData.filter(item => item.type !== 'global_info');
        globalInfoData = allData.find(item => item.type === 'global_info') || { desc: "<h2>Bienvenue</h2><p>Information manquante.</p>" };
        
        google3DTiles = results[1].value;

        // =========================================================
        // 1. CESIUM (MOTEUR 3D)
        // =========================================================
        cesiumViewer = new Cesium.Viewer('myMap', {
            baseLayerPicker: false, terrainProvider: undefined, scene3DOnly: true,
            selectionIndicator: false, timeline: false, animation: false, geocoder: false,
            homeButton: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false,
            skyAtmosphere: new Cesium.SkyAtmosphere(),
            imageryProvider: new Cesium.IonImageryProvider({ assetId: 2 }), 
            contextOptions: { webgl: { devicePixelRatio: window.devicePixelRatio } }
        });

        cesiumViewer.scene.globe.enableLighting = true;
        cesiumViewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T10:00:00Z");

        if(google3DTiles) {
            cesiumViewer.scene.primitives.add(google3DTiles);
        }

        // Ajout du bâtiment corrigé et des cercles
        addBuilding3D();
        addWalkingCirclesCesium();

        // =========================================================
        // 2. AZURE MAPS (MOTEUR 2D)
        // =========================================================
        azureMap = new atlas.Map('azureMap', {
            center: [TARGET_LNG, TARGET_LAT],
            zoom: 16,
            view: 'Auto',
            authOptions: { authType: 'subscriptionKey', subscriptionKey: CONFIG.azureMapsKey }
        });

        azureMap.events.add('ready', function () {
            azureDataSource = new atlas.source.DataSource();
            azureMap.sources.add(azureDataSource);
            
            // A. Contour Jaune
            azureDataSource.add(new atlas.data.Feature(new atlas.data.Polygon([BUILDING_COORDS])));

            // B. Cercles
            addWalkingCirclesAzure();

            // C. Style Batiment & Cercles
            azureMap.layers.add([
                // Cercles
                new atlas.layer.LineLayer(azureDataSource, 'circles', {
                    strokeColor: '#777', strokeWidth: 1, strokeDashArray: [4, 4],
                    filter: ['==', ['get', 'subType'], 'circle']
                }),
                // Fond Batiment
                new atlas.layer.PolygonLayer(azureDataSource, null, { 
                    fillColor: SETTINGS.building.color, fillOpacity: 0.3,
                    filter: ['!', ['has', 'subType']]
                }),
                // Contour Batiment
                new atlas.layer.LineLayer(azureDataSource, null, { 
                    strokeColor: SETTINGS.building.color, strokeWidth: 3,
                    filter: ['!', ['has', 'subType']]
                })
            ]);

            // D. Logo Microsoft
            const marker = new atlas.HtmlMarker({
                htmlContent: `<div style="background:white; padding:5px; border-radius:4px; box-shadow:0 2px 5px rgba(0,0,0,0.2); display:flex; align-items:center;">
                                <img src="https://upload.wikimedia.org/wikipedia/commons/4/44/Microsoft_logo.svg" width="80" alt="Microsoft">
                              </div>`,
                position: [TARGET_LNG, TARGET_LAT]
            });
            azureMap.markers.add(marker);

            // E. POIs
            const symbolLayer = new atlas.layer.SymbolLayer(azureDataSource, null, {
                iconOptions: { image: ['get', 'iconName'], size: 0.5, anchor: 'bottom', allowOverlap: true },
                filter: ['has', 'type']
            });
            azureMap.layers.add(symbolLayer);
            
            azureMap.events.add('click', symbolLayer, (e) => {
                if (e.shapes && e.shapes.length > 0) showInfoCard(e.shapes[0].getProperties());
            });

            window.fullPoisData = poisData; 
            
            // MODIFICATION ICI : Chargement dynamique de toutes les catégories présentes dans le JSON
            const allTypes = [...new Set(poisData.map(p => p.type))];
            loadAzureIcons(allTypes);
        });

        setupInteractions();
        // Délai pour laisser le temps à Cesium de charger avant le flyTo
        setTimeout(() => resetView(), 800);

    } catch (e) {
        console.error("ERREUR:", e);
    }
}

// =========================================================
// 📐 3D : LE FIX "FONDATIONS PROFONDES"
// =========================================================

function addBuilding3D() {
    cesiumViewer.entities.add({
        polygon: {
            hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(BUILDING_COORDS.flat())),
            material: Cesium.Color.fromCssColorString(SETTINGS.building.color).withAlpha(SETTINGS.building.opacity),
            
            height: -50.0, 
            heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
            
            extrudedHeight: SETTINGS.building.heightTop, 
            extrudedHeightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,

            outline: true,
            outlineColor: Cesium.Color.fromCssColorString(SETTINGS.building.color)
        }
    });
}

function addWalkingCirclesCesium() {
    const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);
    SETTINGS.circles.forEach(circle => {
        cesiumViewer.entities.add({
            position: center,
            ellipse: {
                semiMinorAxis: circle.dist, semiMajorAxis: circle.dist,
                height: 10, material: Cesium.Color.TRANSPARENT,
                outline: true, outlineColor: Cesium.Color.WHITE.withAlpha(0.6), outlineWidth: 1
            }
        });
        const labelPos = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (circle.dist / 111000));
        cesiumViewer.entities.add({
            position: labelPos,
            label: {
                text: circle.label, font: '12px Montserrat', fillColor: Cesium.Color.WHITE,
                showBackground: true, backgroundColor: Cesium.Color.BLACK.withAlpha(0.5),
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
            }
        });
    });
}

// =========================================================
// 🗺️ 2D (AZURE)
// =========================================================

function addWalkingCirclesAzure() {
    const createGeoJSONCircle = (center, radiusInMeters, points = 64) => {
        const coords = { latitude: center[1], longitude: center[0] };
        const km = radiusInMeters / 1000;
        const ret = [];
        const distanceX = km / (111.320 * Math.cos(coords.latitude * Math.PI / 180));
        const distanceY = km / 110.574;
        let theta, x, y;
        for (let i = 0; i < points; i++) {
            theta = (i / points) * (2 * Math.PI);
            x = distanceX * Math.cos(theta);
            y = distanceY * Math.sin(theta);
            ret.push([coords.longitude + x, coords.latitude + y]);
        }
        ret.push(ret[0]);
        return [ret];
    };
    SETTINGS.circles.forEach(circle => {
        const circleFeature = new atlas.data.Feature(
            new atlas.data.Polygon(createGeoJSONCircle([TARGET_LNG, TARGET_LAT], circle.dist)),
            { subType: 'circle' }
        );
        azureDataSource.add(circleFeature);
    });
}

// =========================================================
// 🎥 GESTION VUES
// =========================================================

window.resetView = function() {
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    toggleMapEngine('3D');

    const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);
    
    // Application des paramètres SETTINGS
    const heading = Cesium.Math.toRadians(SETTINGS.camera.heading); 
    const pitch = Cesium.Math.toRadians(SETTINGS.camera.pitch);  
    const range = SETTINGS.camera.range; 

    cesiumViewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, 0), {
        offset: new Cesium.HeadingPitchRange(heading, pitch, range),
        duration: 2.0,
        complete: () => {
            cesiumViewer.camera.lookAt(center, new Cesium.HeadingPitchRange(heading, pitch, range));
            isRotating = true;
            startRotation();
        }
    });
};

// AJOUT : Fonction pour ouvrir le modal "A Propos" via JSON
window.openBuildingInfo = function() {
    stopRotation();
    const modal = document.getElementById('buildingModal');
    const contentDiv = modal.querySelector('.modal-content-body');
    // Injection du HTML riche
    if(contentDiv && globalInfoData) {
        contentDiv.innerHTML = globalInfoData.desc;
    }
    modal.classList.add('visible');
};

window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    toggleMapEngine('2D');

    if(azureDataSource && window.fullPoisData) {
        // Reset shapes
        const shapes = azureDataSource.getShapes();
        const staticShapes = shapes.filter(s => s.getType() === 'Polygon');
        azureDataSource.clear();
        azureDataSource.add(staticShapes);

        // MODIFICATION ICI : Filtre intelligent pour les sous-catégories
        const filtered = window.fullPoisData.filter(p => {
            if (cat === 'shop') return p.type.startsWith('shop'); // Affiche shop_bakery, shop_pharmacy...
            return p.type === cat;
        });

        const points = filtered.map(p => new atlas.Shape(new atlas.data.Point(p.coords), null, { ...p, iconName: p.type }));
        azureDataSource.add(points);

        azureMap.setCamera({ center: [TARGET_LNG, TARGET_LAT], zoom: 15, duration: 1000, pitch: 0 });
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

// =========================================================
// 🔧 UTILS
// =========================================================
function setupInteractions() {
    const handler = new Cesium.ScreenSpaceEventHandler(cesiumViewer.scene.canvas);
    handler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.LEFT_DOWN);
}
function startRotation() { if(!isRotating) return; cesiumViewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { isRotating = false; cesiumViewer.clock.onTick.removeEventListener(rotateCamera); cesiumViewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY); }
function rotateCamera() { if(isRotating) cesiumViewer.camera.rotateRight(0.0005); } 

function loadAzureIcons(types) {
    types.forEach(type => azureMap.imageSprite.add(type, generatePremiumIcon(type, getIconColor(type))));
}

// MODIFICATION ICI : Gestion des couleurs des sous-catégories
function getIconColor(type) {
    const colors = { 
        'restaurant': '#FF6B6B', 
        'park': '#48dbfb', 
        'sport': '#feca57', 
        'hotel': '#54a0ff', 
        'station': '#ff9f43',
        // Sous-catégories Shop
        'shop': '#9b59b6',
        'shop_pharmacy': '#2ecc71', // Vert
        'shop_bakery': '#d35400',   // Orange Foncé
        'shop_medical': '#e74c3c',  // Rouge
        'shop_post': '#f1c40f',     // Jaune
        'shop_market': '#3498db'    // Bleu
    };
    return colors[type] || '#333';
}

// MODIFICATION ICI : Gestion des icones des sous-catégories
function generatePremiumIcon(type, color) {
    const size = 128; 
    const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const center = size / 2; const radius = size * 0.4;
    ctx.beginPath(); ctx.arc(center, center, radius, 0, 2 * Math.PI); ctx.fillStyle = 'white'; ctx.fill();
    ctx.lineWidth = 8; ctx.strokeStyle = color; ctx.stroke();
    // Police qui supporte les Emojis si nécessaire, sinon FontAwesome
    ctx.font = '900 50px "Font Awesome 6 Free", Arial';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#333';
    
    let char = '\uf3c5'; // Default Pin
    
    // Categories Principales
    if(type==='restaurant') char='\uf2e7'; 
    if(type==='hotel') char='\uf236'; 
    if(type==='park') char='\uf1bb'; 
    if(type==='sport') char='\uf44b'; 
    if(type==='station') char='\uf238'; 
    
    // Sous-catégories Shop
    if(type==='shop') char='\uf290'; 
    if(type==='shop_pharmacy') char='\uf46b'; // Prescription bottle (ou croix)
    if(type==='shop_bakery') char='\uf7f6';   // Bread slice (si dispo) ou \uf563 (cookie)
    if(type==='shop_medical') char='\uf0f1';  // Doctor
    if(type==='shop_post') char='\uf0e0';     // Envelope
    if(type==='shop_market') char='\uf07a';   // Shopping cart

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
