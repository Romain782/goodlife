import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

// =========================================================
// 🎛️ SETTINGS
// =========================================================
const SETTINGS = {
    camera: { heading: 11.62, pitch: -15.34, range: 231.0 },
    building: { heightTop: 10, opacity: 0.3, color: '#E8AA24' },
    circles: [ { dist: 400, label: "5 min" }, { dist: 800, label: "10 min" }, { dist: 1200, label: "15 min" } ]
};

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];
const TARGET_HEIGHT = 100.0; 

let cesiumViewer;
let azureMap;
let google3DTiles = null;
let isRotating = true;
let azureDataSource; 
let globalInfoData = null; 
let hoveredEntity = null; 

const BUILDING_COORDS = [ [2.2636379770117685, 48.827676266948856], [2.263994935116841, 48.82739699701375], [2.263975966327962, 48.827376562566855], [2.26400873059913, 48.82733569364888], [2.2640363215635944, 48.82732320591711], [2.2640294238225067, 48.82730617718701], [2.2640035572935915, 48.82730277144054], [2.2639604464112324, 48.82725963196225], [2.2639863129402045, 48.827239197459704], [2.2635879683883218, 48.82698830649835], [2.262768861625716, 48.827612693441836], [2.262815421378008, 48.82763766875763], [2.2627757593668036, 48.827666049783375], [2.262777483802381, 48.82768988983261], [2.263012007001663, 48.8276808079105], [2.263106850943018, 48.8276070172318], [2.263143064083067, 48.82762404585969], [2.2630947798951695, 48.827659238338725], [2.263198246013161, 48.82771713558904], [2.2632448057655097, 48.82768648411181], [2.263274121165523, 48.82769670127314], [2.2632706722955334, 48.827714865109925], [2.26351209323596, 48.82770237747263], [2.26357412906061, 48.82765810309766], [2.263631079270624, 48.82767853742973], [2.2636379770117685, 48.827676266948856] ];

async function initApp() {
    console.log("🚀 Démarrage Good Place (Mode Auto Azure)...");

    try {
        const results = await Promise.allSettled([
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);
        
        // MODIF 1: On ne récupère que l'Info Globale du JSON. On ignore les POIs manuels.
        const allData = results[0].value || [];
        globalInfoData = allData.find(item => item.type === 'global_info') || { desc: "<h2>Bienvenue</h2><p>Information manquante.</p>" };
        
        google3DTiles = results[1].value;

        // 1. CESIUM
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

        if(google3DTiles) cesiumViewer.scene.primitives.add(google3DTiles);

        addBuilding3D();
        addWalkingCirclesCesium();
        enableCameraLogger();
        
        // Note: On ne charge plus createPremiumMarkers ici car on utilise l'API live

        // 2. AZURE MAPS
        azureMap = new atlas.Map('azureMap', {
            center: [TARGET_LNG, TARGET_LAT], zoom: 16, view: 'Auto',
            authOptions: { authType: 'subscriptionKey', subscriptionKey: CONFIG.azureMapsKey }
        });

        azureMap.events.add('ready', function () {
            azureDataSource = new atlas.source.DataSource();
            azureMap.sources.add(azureDataSource);
            
            azureDataSource.add(new atlas.data.Feature(new atlas.data.Polygon([BUILDING_COORDS])));
            addWalkingCirclesAzure();

            azureMap.layers.add([
                new atlas.layer.LineLayer(azureDataSource, 'circles', { strokeColor: '#777', strokeWidth: 1, strokeDashArray: [4, 4], filter: ['==', ['get', 'subType'], 'circle'] }),
                new atlas.layer.PolygonLayer(azureDataSource, null, { fillColor: SETTINGS.building.color, fillOpacity: 0.3, filter: ['!', ['has', 'subType']] }),
                new atlas.layer.LineLayer(azureDataSource, null, { strokeColor: SETTINGS.building.color, strokeWidth: 3, filter: ['!', ['has', 'subType']] })
            ]);

            const marker = new atlas.HtmlMarker({
                htmlContent: `<div style="background:white; padding:5px; border-radius:4px; box-shadow:0 2px 5px rgba(0,0,0,0.2); display:flex; align-items:center;">
                                <img src="https://upload.wikimedia.org/wikipedia/commons/4/44/Microsoft_logo.svg" width="40" alt="Microsoft">
                              </div>`,
                position: [TARGET_LNG, TARGET_LAT]
            });
            azureMap.markers.add(marker);

            const symbolLayer = new atlas.layer.SymbolLayer(azureDataSource, null, {
                iconOptions: { image: ['get', 'iconName'], size: 0.5, anchor: 'bottom', allowOverlap: true },
                filter: ['has', 'poiName'] // Affiche ceux qui ont un nom (donc les POIs API)
            });
            azureMap.layers.add(symbolLayer);
            
            azureMap.events.add('click', symbolLayer, (e) => { if (e.shapes && e.shapes.length > 0) showInfoCard(e.shapes[0].getProperties()); });

            // MODIF 2: Chargement des icônes statiques car on n'a plus de liste locale à scanner
            loadAzureIcons(['restaurant', 'shop', 'sport', 'hotel', 'park', 'station', 'pharmacy', 'bakery', 'medical', 'post']);
        });

        setupInteractions();
        setTimeout(() => resetView(true), 800);

    } catch (e) { console.error("ERREUR:", e); }
}

// =========================================================
// 🔄 LOGIQUE DE RECHERCHE AUTOMATIQUE (AZURE MAPS API)
// =========================================================
window.filterCategory = async function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    toggleMapEngine('2D');

    if(azureDataSource) {
        // 1. Nettoyage : On garde le batiment et les cercles, on vire les anciens POIs
        const shapes = azureDataSource.getShapes();
        const staticShapes = shapes.filter(s => {
            const props = s.getProperties();
            return props.subType || s.getType() === 'Polygon';
        });
        azureDataSource.clear();
        azureDataSource.add(staticShapes);

        // 2. Configuration de la requête Azure
        let query = cat;
        let categorySet = null;

        // Mapping des boutons vers les IDs de catégories Azure Maps
        if(cat === 'restaurant') categorySet = [7315]; 
        if(cat === 'hotel') categorySet = [7314]; 
        if(cat === 'station') categorySet = [7380, 7373, 7374]; // Gare, Bus, Metro
        if(cat === 'park') categorySet = [9362]; 
        if(cat === 'sport') categorySet = [7320]; 
        if(cat === 'shop') query = "supermarket, bakery, pharmacy, post office, mall"; // Recherche large

        // 3. Appel API
        const url = `https://atlas.microsoft.com/search/poi/category/json?api-version=1.0&query=${query}&lat=${TARGET_LAT}&lon=${TARGET_LNG}&radius=1200&subscription-key=${CONFIG.azureMapsKey}&limit=50${categorySet ? '&categorySet='+categorySet.join(',') : ''}`;

        try {
            const response = await fetch(url);
            const data = await response.json();

            if(data.results) {
                const points = data.results.map(result => {
                    // Fonction intelligente pour choisir l'icône (croissant, croix, etc.)
                    const detectedIcon = detectIconFromAzure(result.poi.classifications);
                    
                    return new atlas.Shape(new atlas.data.Point([result.position.lon, result.position.lat]), null, { 
                        poiName: result.poi.name,
                        iconName: detectedIcon, 
                        desc: result.address.freeformAddress,
                        type: result.poi.categories[0], // Catégorie texte
                        time: "À proximité" 
                    });
                });
                azureDataSource.add(points);
            }
        } catch(e) {
            console.error("Erreur API Azure:", e);
        }

        azureMap.setCamera({ center: [TARGET_LNG, TARGET_LAT], zoom: 15, duration: 1000, pitch: 0 });
    }
};

// Fonction pour deviner la bonne icône depuis les codes Azure
function detectIconFromAzure(classifications) {
    if(!classifications) return 'shop';
    const codes = classifications.map(c => c.code);
    
    if(codes.includes('RESTAURANT')) return 'restaurant';
    if(codes.includes('PHARMACY')) return 'pharmacy';
    if(codes.includes('BAKERY')) return 'bakery';
    if(codes.includes('MEDICAL_SERVICE') || codes.includes('HOSPITAL')) return 'medical';
    if(codes.includes('POST_OFFICE')) return 'post';
    if(codes.includes('PARK_RECREATION_AREA')) return 'park';
    if(codes.includes('HOTEL_MOTEL')) return 'hotel';
    if(codes.includes('PUBLIC_TRANSPORT_STOP')) return 'station';
    if(codes.includes('SPORTS_CENTER')) return 'sport';
    
    return 'shop'; // Par défaut
}

// =========================================================
// 3D HELPERS (INCHANGÉS)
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
    const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, TARGET_HEIGHT); 
    SETTINGS.circles.forEach(circle => {
        cesiumViewer.entities.add({
            position: center,
            ellipse: {
                semiMinorAxis: circle.dist, semiMajorAxis: circle.dist,
                height: TARGET_HEIGHT, 
                material: Cesium.Color.TRANSPARENT,
                outline: true, outlineColor: Cesium.Color.WHITE.withAlpha(0.6), outlineWidth: 1
            }
        });
        const labelPos = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (circle.dist / 111000), TARGET_HEIGHT);
        cesiumViewer.entities.add({
            position: labelPos,
            label: {
                text: circle.label, font: '12px Montserrat', fillColor: Cesium.Color.WHITE,
                showBackground: true, backgroundColor: Cesium.Color.BLACK.withAlpha(0.5),
                disableDepthTestDistance: Number.POSITIVE_INFINITY
            }
        });
    });
}

function enableCameraLogger() {
    document.addEventListener('keydown', (e) => {
        if (e.key === 'c' || e.key === 'C') {
            const cam = cesiumViewer.camera;
            const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, TARGET_HEIGHT);
            const currentRange = Cesium.Cartesian3.distance(cam.positionWC, center);
            console.log(`heading: ${Cesium.Math.toDegrees(cam.heading).toFixed(2)}, pitch: ${Cesium.Math.toDegrees(cam.pitch).toFixed(2)}, range: ${currentRange.toFixed(1)}`);
            alert("Capturé ! Regarde la console (F12)");
        }
    });
}

// 2D HELPERS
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
        const circleFeature = new atlas.data.Feature(new atlas.data.Polygon(createGeoJSONCircle([TARGET_LNG, TARGET_LAT], circle.dist)), { subType: 'circle' });
        azureDataSource.add(circleFeature);
        const labelPos = [TARGET_LNG, TARGET_LAT + (circle.dist / 111111)];
        azureDataSource.add(new atlas.data.Feature(new atlas.data.Point(labelPos), { subType: 'walkingLabel', label: circle.label }));
    });
}

// VUES
window.resetView = function(instant = false) {
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));

    const isAlready3D = !document.getElementById('myMap').classList.contains('hidden-map');
    const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, TARGET_HEIGHT);

    if (instant) {
        toggleMapEngine('3D');
        const h = Cesium.Math.toRadians(SETTINGS.camera.heading); 
        const p = Cesium.Math.toRadians(SETTINGS.camera.pitch);  
        const r = SETTINGS.camera.range;
        cesiumViewer.camera.lookAt(center, new Cesium.HeadingPitchRange(h, p, r));
        isRotating = true;
        startRotation();
        return;
    }

    if (isAlready3D) {
        const transform = Cesium.Transforms.eastNorthUpToFixedFrame(center);
        const invTransform = Cesium.Matrix4.inverse(transform, new Cesium.Matrix4());
        const currentPosInLocal = Cesium.Matrix4.multiplyByPoint(invTransform, cesiumViewer.camera.positionWC, new Cesium.Cartesian3());
        cesiumViewer.camera.lookAtTransform(transform, currentPosInLocal);
        isRotating = true;
        startRotation();
    } else {
        toggleMapEngine('3D');
        const h = Cesium.Math.toRadians(SETTINGS.camera.heading); 
        const p = Cesium.Math.toRadians(SETTINGS.camera.pitch);  
        const r = SETTINGS.camera.range; 
        cesiumViewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, 0), {
            offset: new Cesium.HeadingPitchRange(h, p, r),
            duration: 2.0,
            complete: () => {
                cesiumViewer.camera.lookAt(center, new Cesium.HeadingPitchRange(h, p, r));
                isRotating = true;
                startRotation();
            }
        });
    }
};

window.openBuildingInfo = function() {
    stopRotation();
    const modal = document.getElementById('buildingModal');
    const title = document.getElementById('modalTitle');
    const body = document.getElementById('modalBody');
    if(globalInfoData) {
        if(title) title.innerText = globalInfoData.name || "Le Campus";
        if(body) body.innerHTML = globalInfoData.desc;
    }
    modal.classList.add('visible');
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

function setupInteractions() {
    const handler = new Cesium.ScreenSpaceEventHandler(cesiumViewer.scene.canvas);
    handler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.LEFT_DOWN);
    handler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.WHEEL);
}
function startRotation() { if(!isRotating) return; cesiumViewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { isRotating = false; cesiumViewer.clock.onTick.removeEventListener(rotateCamera); cesiumViewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY); }
function rotateCamera() { if(isRotating) cesiumViewer.camera.rotateRight(0.002); } 

function loadAzureIcons(types) { types.forEach(type => azureMap.imageSprite.add(type, generatePremiumIcon(type, getIconColor(type)))); }

function getIconColor(type) {
    const colors = { 
        'restaurant': '#FF6B6B', 'park': '#48dbfb', 'sport': '#feca57', 'hotel': '#54a0ff', 'station': '#ff9f43',
        'shop': '#9b59b6', 'pharmacy': '#2ecc71', 'bakery': '#d35400', 'medical': '#e74c3c',  
        'post': '#f1c40f', 'shop_market': '#3498db'
    };
    return colors[type] || '#333';
}

function generatePremiumIcon(char, color) {
    const size = 128; 
    const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const center = size / 2; const radius = size * 0.4;
    ctx.beginPath(); ctx.arc(center, center, radius, 0, 2 * Math.PI); ctx.fillStyle = 'white'; ctx.fill();
    ctx.lineWidth = 8; ctx.strokeStyle = color; ctx.stroke();
    
    ctx.font = '900 50px "Font Awesome 6 Free", Arial';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#333';
    
    let charCode = '\uf3c5'; // Pin défaut
    if(char==='restaurant') charCode='\uf2e7'; if(char==='hotel') charCode='\uf236'; if(char==='park') charCode='\uf1bb'; if(char==='sport') charCode='\uf44b'; if(char==='station') charCode='\uf238'; 
    if(char==='shop') charCode='\uf290'; if(char==='pharmacy') charCode='\uf46b'; if(char==='bakery') charCode='\uf7f6'; if(char==='medical') charCode='\uf0f1'; if(char==='post') charCode='\uf0e0';

    ctx.fillText(charCode, center, center + 5);
    return canvas.toDataURL();
}

function showInfoCard(p) {
    const card = document.getElementById('infoCard');
    card.classList.add('visible');
    
    // Azure renvoie "poiName", notre système précédent renvoyait "name"
    document.getElementById('cardTitle').innerText = p.poiName || p.name || "Lieu";
    document.getElementById('cardTime').innerText = p.time || "5 min";
    document.getElementById('cardDesc').innerText = p.desc || "";
    
    let displayType = p.type || "Lieu";
    document.getElementById('cardType').innerText = displayType;

    // Pas d'image via l'API auto, on met une icône générique
    const imgDiv = document.getElementById('cardImg');
    imgDiv.style.backgroundImage = 'none';
    imgDiv.style.backgroundColor = '#eee';
    imgDiv.innerHTML = '<span style="display:flex; justify-content:center; align-items:center; height:100%; color:#aaa; font-size:2em;"><i class="fas fa-map-marker-alt"></i></span>';
}

initApp();
