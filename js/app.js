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
let hoveredEntity = null; // AJOUT : Pour tracker l'entité survolée

const BUILDING_COORDS = [ [2.2636379770117685, 48.827676266948856], [2.263994935116841, 48.82739699701375], [2.263975966327962, 48.827376562566855], [2.26400873059913, 48.82733569364888], [2.2640363215635944, 48.82732320591711], [2.2640294238225067, 48.82730617718701], [2.2640035572935915, 48.82730277144054], [2.2639604464112324, 48.82725963196225], [2.2639863129402045, 48.827239197459704], [2.2635879683883218, 48.82698830649835], [2.262768861625716, 48.827612693441836], [2.262815421378008, 48.82763766875763], [2.2627757593668036, 48.827666049783375], [2.262777483802381, 48.82768988983261], [2.263012007001663, 48.8276808079105], [2.263106850943018, 48.8276070172318], [2.263143064083067, 48.82762404585969], [2.2630947798951695, 48.827659238338725], [2.263198246013161, 48.82771713558904], [2.2632448057655097, 48.82768648411181], [2.263274121165523, 48.82769670127314], [2.2632706722955334, 48.827714865109925], [2.26351209323596, 48.82770237747263], [2.26357412906061, 48.82765810309766], [2.263631079270624, 48.82767853742973], [2.2636379770117685, 48.827676266948856] ];

async function initApp() {
    console.log("🚀 Démarrage Good Place (Fix Final + Subtypes)...");

    try {
        const results = await Promise.allSettled([
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);
        
        // MODIF 1 : Séparation des données
        const allData = results[0].value || [];
        const poisData = allData.filter(item => item.type !== 'global_info');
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
        
        // AJOUT : Afficher les POIs en 3D aussi (pour l'animation de survol)
        createPremiumMarkers(poisData);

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
                filter: ['has', 'type']
            });
            azureMap.layers.add(symbolLayer);
            
            azureMap.events.add('click', symbolLayer, (e) => { if (e.shapes && e.shapes.length > 0) showInfoCard(e.shapes[0].getProperties()); });

            window.fullPoisData = poisData; 
            
            // MODIF 2 : Charger toutes les icones (y compris sous-catégories)
            const allTypes = [...new Set(poisData.map(p => p.type)), 'walking'];
            loadAzureIcons(allTypes);
        });

        setupInteractions();
        setTimeout(() => resetView(true), 800);

    } catch (e) { console.error("ERREUR:", e); }
}

// =========================================================
// 3D HELPERS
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

// AJOUT : Création des marqueurs 3D (Initialement masqués)
function createPremiumMarkers(list) {
    list.forEach(p => {
        const style = getIconStyle(p.type);
        const e = cesiumViewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees(p.coords[0], p.coords[1]),
            billboard: {
                image: generatePremiumIcon(style.icon, style.color),
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                scale: 0.3, // Taille de base
                pixelOffset: new Cesium.Cartesian2(0, -15),
                disableDepthTestDistance: 6000,
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 10000),
                show: false // Caché par défaut en vue globale
            },
            properties: p, 
            isMarker: true // Tag pour identifier
        });
        e.type = p.type;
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

    // Reset markers visibility
    cesiumViewer.entities.values.forEach(e => { if(e.isMarker) e.show = false; });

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

// MODIF 3 : Ouverture du Modal "A Propos" avec contenu dynamique
window.openBuildingInfo = function() {
    stopRotation();
    const modal = document.getElementById('buildingModal');
    const title = document.getElementById('modalTitle');
    const body = document.getElementById('modalBody');
    
    // Injection des données
    if(globalInfoData) {
        if(title) title.innerText = globalInfoData.name || "Le Campus";
        if(body) body.innerHTML = globalInfoData.desc;
    }
    
    modal.classList.add('visible');
};

window.filterCategory = function(cat) {
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    toggleMapEngine('2D');

    // FILTRE CESIUM (Pour l'effet Wow au retour)
    cesiumViewer.entities.values.forEach(e => {
        if(e.isMarker) {
            if(cat === 'shop') e.show = e.type.startsWith('shop');
            else e.show = (e.type === cat);
        }
    });

    if(azureDataSource && window.fullPoisData) {
        const shapes = azureDataSource.getShapes();
        const staticShapes = shapes.filter(s => {
            const props = s.getProperties();
            return props.subType || s.getType() === 'Polygon';
        });
        azureDataSource.clear();
        azureDataSource.add(staticShapes);

        // MODIF 4 : Filtre intelligent "Shop"
        const filtered = window.fullPoisData.filter(p => {
            if (cat === 'shop') return p.type.startsWith('shop'); 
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

// UTILS & INTERACTIONS MODIFIÉES
function setupInteractions() {
    const handler = new Cesium.ScreenSpaceEventHandler(cesiumViewer.scene.canvas);
    
    // MODIF 5 : Animation de Survol (Hover)
    handler.setInputAction(function(movement) {
        const picked = cesiumViewer.scene.pick(movement.endPosition);
        
        if (Cesium.defined(picked) && picked.id && picked.id.isMarker) {
            document.body.style.cursor = 'pointer';
            if(hoveredEntity !== picked.id) {
                if(hoveredEntity) hoveredEntity.billboard.scale = 0.3; // Reset l'ancien
                hoveredEntity = picked.id;
                hoveredEntity.billboard.scale = 0.5; // Grossit le nouveau
            }
        } else {
            document.body.style.cursor = 'default';
            if (hoveredEntity) {
                hoveredEntity.billboard.scale = 0.3; // Reset quand on quitte
                hoveredEntity = null;
            }
        }
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

    // CLICK
    handler.setInputAction(function (movement) {
        const picked = cesiumViewer.scene.pick(movement.position);
        if (Cesium.defined(picked) && picked.id && picked.id.properties) {
            stopRotation();
            // On extrait les propriétés proprement
            const props = {};
            picked.id.properties.propertyNames.forEach(name => {
                props[name] = picked.id.properties[name].getValue();
            });
            showInfoCard(props);
        }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    handler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.LEFT_DOWN);
    handler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.WHEEL);
}

function startRotation() { if(!isRotating) return; cesiumViewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { isRotating = false; cesiumViewer.clock.onTick.removeEventListener(rotateCamera); cesiumViewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY); }
function rotateCamera() { if(isRotating) cesiumViewer.camera.rotateRight(0.002); } 

function loadAzureIcons(types) { types.forEach(type => azureMap.imageSprite.add(type, generatePremiumIcon(type, getIconColor(type)))); }

// MODIF 6 : Gestion Couleurs & Icônes enrichie
function getIconColor(type) {
    const colors = { 
        'restaurant': '#FF6B6B', 'park': '#48dbfb', 'sport': '#feca57', 'hotel': '#54a0ff', 'station': '#ff9f43',
        'shop': '#9b59b6', 'shop_pharmacy': '#2ecc71', 'shop_bakery': '#d35400', 'shop_medical': '#e74c3c',  
        'shop_post': '#f1c40f', 'shop_market': '#3498db', 'walking': '#333333' 
    };
    return colors[type] || '#333';
}

function getIconStyle(type) { return { icon: getIconChar(type), color: getIconColor(type) }; }

function getIconChar(type) {
    if(type==='restaurant') return '\uf2e7'; if(type==='hotel') return '\uf236'; if(type==='park') return '\uf1bb'; if(type==='sport') return '\uf44b'; if(type==='station') return '\uf238';
    if(type==='shop') return '\uf290'; if(type==='shop_pharmacy') return '\uf46b'; if(type==='shop_bakery') return '\uf7f6'; if(type==='shop_medical') return '\uf0f1'; if(type==='shop_post') return '\uf0e0'; if(type==='shop_market') return '\uf07a';
    if(type==='walking') return '\uf554';
    return '\uf3c5';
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
    
    // On passe par une fonction helper pour récupérer le caractère
    if(char.length > 1 && !char.startsWith('\u')) {
        // C'est probablement un code type 'restaurant', on le convertit
        char = getIconChar(char); 
    }

    ctx.fillText(char, center, center + 5);
    return canvas.toDataURL();
}

// MODIF 7 : Fix affichage Image
function showInfoCard(p) {
    const card = document.getElementById('infoCard');
    card.classList.add('visible');
    
    document.getElementById('cardTitle').innerText = p.name;
    document.getElementById('cardTime').innerText = p.time || "5 min";
    document.getElementById('cardDesc').innerText = p.desc || "";
    
    let displayType = p.type;
    if(p.type.includes('_')) displayType = p.type.split('_')[1];
    document.getElementById('cardType').innerText = displayType.charAt(0).toUpperCase() + displayType.slice(1);

    // GESTION IMAGE : Background CSS
    const imgDiv = document.getElementById('cardImg');
    if (p.img && p.img.startsWith('http')) {
        imgDiv.style.backgroundImage = `url('${p.img}')`;
        imgDiv.innerHTML = '';
    } else {
        imgDiv.style.backgroundImage = 'none';
        imgDiv.style.backgroundColor = '#eee';
        imgDiv.innerHTML = '<span style="display:flex; justify-content:center; align-items:center; height:100%; color:#aaa;">Pas d\'image</span>';
    }
}

initApp();
