import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

// =========================================================
// 🎛️ ZONE DE PARAMÉTRAGE (TOUT SE RÈGLE ICI)
// =========================================================
const SETTINGS = {
    // --- CAMÉRA 3D ---
    camera: {
        heading: 35.0,  // Rotation (35° = Regarde vers Paris Nord-Est)
        pitch: -15.0,   // Inclinaison (-90° = Vue de haut, 0° = Horizon). -25° est bien pour voir l'horizon.
        range: 150.0,   // Zoom (Distance en mètres). Augmente ce chiffre pour Dézoomer.
    },
    // --- BÂTIMENT ---
    building: {
        height: 35,     // Hauteur du bloc jaune en mètres
        opacity: 0.4,   // Transparence (0.0 à 1.0)
        color: '#E8AA24' // Couleur jaune Goodlife
    },
    // --- CERCLES DE MARCHE (RAYONS EN MÈTRES) ---
    circles: [
        { dist: 400,  label: "5 min" },  // ~5 min de marche
        { dist: 800,  label: "10 min" }, // ~10 min
        { dist: 1200, label: "15 min" }  // ~15 min
    ]
};
// =========================================================


// --- VARIABLES SYSTÈME ---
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

async function initApp() {
    console.log("🚀 Démarrage Good Place (V7 - Paramètres & Cercles)...");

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
            imageryProvider: new Cesium.IonImageryProvider({ assetId: 2 }), 
            contextOptions: { webgl: { devicePixelRatio: window.devicePixelRatio } }
        });

        cesiumViewer.scene.globe.enableLighting = true;
        cesiumViewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T12:00:00Z");

        if(google3DTiles) {
            cesiumViewer.scene.primitives.add(google3DTiles);
        }

        // --- AJOUTS 3D ---
        addBuilding3D();
        addWalkingCirclesCesium(); // Cercles 3D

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
            
            // A. Contour Jaune Bâtiment
            azureDataSource.add(new atlas.data.Feature(new atlas.data.Polygon([BUILDING_COORDS])));

            // B. Cercles de marche (2D)
            addWalkingCirclesAzure();

            // C. Layers (Rendu)
            // 1. Cercles (Gris fin)
            azureMap.layers.add(new atlas.layer.LineLayer(azureDataSource, 'circles', {
                strokeColor: '#777', strokeWidth: 1, strokeDashArray: [4, 4],
                filter: ['==', ['get', 'subType'], 'circle'] // On filtre pour ne styliser que les cercles ici
            }));
            
            // 2. Batiment (Fond Jaune + Contour)
            azureMap.layers.add([
                new atlas.layer.PolygonLayer(azureDataSource, null, { 
                    fillColor: SETTINGS.building.color, 
                    fillOpacity: 0.3,
                    filter: ['!', ['has', 'subType']] // Tout sauf les cercles
                }),
                new atlas.layer.LineLayer(azureDataSource, null, { 
                    strokeColor: SETTINGS.building.color, 
                    strokeWidth: 3,
                    filter: ['!', ['has', 'subType']]
                })
            ]);

            // D. LOGO MICROSOFT (Marker HTML au centre)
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
                filter: ['has', 'type'] // Seulement les POIs
            });
            azureMap.layers.add(symbolLayer);
            
            azureMap.events.add('click', symbolLayer, (e) => {
                if (e.shapes && e.shapes.length > 0) showInfoCard(e.shapes[0].getProperties());
            });

            window.fullPoisData = poisData; 
            loadAzureIcons(['restaurant', 'park', 'sport', 'hotel', 'shop', 'station']);
        });

        setupInteractions();
        setTimeout(() => resetView(), 500);

    } catch (e) {
        console.error("ERREUR INIT:", e);
    }
}

// =========================================================
// 📐 FONCTIONS 3D (CESIUM)
// =========================================================

function addBuilding3D() {
    cesiumViewer.entities.add({
        polygon: {
            hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(BUILDING_COORDS.flat())),
            
            // COULEUR & TRANSPARENCE
            material: Cesium.Color.fromCssColorString(SETTINGS.building.color).withAlpha(SETTINGS.building.opacity),
            
            // --- LE FIX EST ICI ---
            // Au lieu de 0, on démarre à -20m (dans le sol).
            // Cela garantit que le "pied" du mur traverse la route et ne flotte pas.
            height: -20, 
            heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND, 
            
            // On monte jusqu'à la hauteur définie dans les settings
            extrudedHeight: SETTINGS.building.height, 
            extrudedHeightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,

            outline: true,
            outlineColor: Cesium.Color.fromCssColorString(SETTINGS.building.color)
        }
    });
}

function addWalkingCirclesCesium() {
    const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);
    
    SETTINGS.circles.forEach(circle => {
        // Le Cercle
        cesiumViewer.entities.add({
            position: center,
            ellipse: {
                semiMinorAxis: circle.dist,
                semiMajorAxis: circle.dist,
                height: 5, // Juste au dessus du sol
                material: Cesium.Color.TRANSPARENT,
                outline: true,
                outlineColor: Cesium.Color.WHITE.withAlpha(0.5),
                outlineWidth: 1
            }
        });
        
        // Le Texte (Label)
        // On le place un peu au Nord du cercle pour qu'il soit lisible
        const labelPos = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (circle.dist / 111000));
        cesiumViewer.entities.add({
            position: labelPos,
            label: {
                text: circle.label,
                font: '12px Montserrat',
                fillColor: Cesium.Color.WHITE,
                showBackground: true,
                backgroundColor: Cesium.Color.BLACK.withAlpha(0.5),
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                disableDepthTestDistance: Number.POSITIVE_INFINITY // Toujours visible au dessus des batiments
            }
        });
    });
}

// =========================================================
// 🗺️ FONCTIONS 2D (AZURE)
// =========================================================

function addWalkingCirclesAzure() {
    // Fonction mathématique pour créer un cercle GeoJSON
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
        // On ajoute le cercle comme une "Feature" spéciale
        const circleFeature = new atlas.data.Feature(
            new atlas.data.Polygon(createGeoJSONCircle([TARGET_LNG, TARGET_LAT], circle.dist)),
            { subType: 'circle' } // Propriété pour le filtrage
        );
        azureDataSource.add(circleFeature);
    });
}

// =========================================================
// 🎥 GESTION VUES & NAVIGATION
// =========================================================

window.resetView = function() {
    // Clean UI
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    toggleMapEngine('3D');

    const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);
    
    // --> C'EST ICI QUE LES SETTINGS SONT UTILISÉS POUR LA CAMÉRA <--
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

window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    toggleMapEngine('2D');

    if(azureDataSource && window.fullPoisData) {
        // On nettoie les POIs existants mais ON GARDE LE BÂTIMENT ET LES CERCLES
        // Astuce : On récupère tout ce qui n'est pas un POI (donc Polygon batiment + cercles)
        const shapes = azureDataSource.getShapes();
        const staticShapes = shapes.filter(s => s.getType() === 'Polygon'); // Batiment et Cercles sont des polygones
        
        azureDataSource.clear();
        azureDataSource.add(staticShapes); // On remet les éléments fixes

        // On ajoute les nouveaux POIs filtrés
        const filtered = window.fullPoisData.filter(p => p.type === cat);
        const points = filtered.map(p => new atlas.Shape(new atlas.data.Point(p.coords), null, { ...p, iconName: p.type }));
        azureDataSource.add(points);

        // Zoom 2D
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
// 🔧 UTILITAIRES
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
