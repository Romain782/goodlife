import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

// =========================================================
// 🎨 COULEURS UNIFIÉES (DOCK & PINS)
// =========================================================
const COLORS = {
    restaurant: '#FF6B6B',
    park: '#27ae60', // VRAI VERT
    sport: '#feca57',
    hotel: '#54a0ff',
    shop: '#9b59b6',
    station: '#ff9f43',
    default: '#333'
};

// Initialisation des couleurs des boutons du dock
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('btn-rest').style.color = COLORS.restaurant;
    document.getElementById('btn-park').style.color = COLORS.park;
    document.getElementById('btn-sport').style.color = COLORS.sport;
    document.getElementById('btn-hotel').style.color = COLORS.hotel;
    document.getElementById('btn-shop').style.color = COLORS.shop;
    document.getElementById('btn-station').style.color = COLORS.station;
    
    // Gestion active state color
    document.querySelectorAll('.dock-btn').forEach(btn => {
        btn.addEventListener('click', function() {
            // Reset background colors
            document.querySelectorAll('.dock-btn').forEach(b => b.style.backgroundColor = '#f0f0f0');
            // Set active color
            if(this.id !== 'btn-reset' && this.id !== 'btn-info') {
               const type = this.id.replace('btn-', '');
               this.style.backgroundColor = COLORS[type] || COLORS.default;
            }
        });
    });
});

const SETTINGS = {
    camera: { heading: 11.62, pitch: -15.34, range: 231.0 },
    building: { heightTop: 10, opacity: 0.3, color: '#E8AA24' },
    circles: [ { dist: 400, label: "5 min" }, { dist: 800, label: "10 min" }, { dist: 1200, label: "15 min" } ]
};

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];
const TARGET_HEIGHT = 100.0; 

let cesiumViewer, azureMap, google3DTiles = null, isRotating = true, azureDataSource, lineDataSource; 
let bookPages = []; 
let currentSlide = 0;
let idleTimer;

const BUILDING_COORDS = [ [2.2636379770117685, 48.827676266948856], [2.263994935116841, 48.82739699701375], [2.263975966327962, 48.827376562566855], [2.26400873059913, 48.82733569364888], [2.2640363215635944, 48.82732320591711], [2.2640294238225067, 48.82730617718701], [2.2640035572935915, 48.82730277144054], [2.2639604464112324, 48.82725963196225], [2.2639863129402045, 48.827239197459704], [2.2635879683883218, 48.82698830649835], [2.262768861625716, 48.827612693441836], [2.262815421378008, 48.82763766875763], [2.2627757593668036, 48.827666049783375], [2.262777483802381, 48.82768988983261], [2.263012007001663, 48.8276808079105], [2.263106850943018, 48.8276070172318], [2.263143064083067, 48.82762404585969], [2.2630947798951695, 48.827659238338725], [2.263198246013161, 48.82771713558904], [2.2632448057655097, 48.82768648411181], [2.263274121165523, 48.82769670127314], [2.2632706722955334, 48.827714865109925], [2.26351209323596, 48.82770237747263], [2.26357412906061, 48.82765810309766], [2.263631079270624, 48.82767853742973], [2.2636379770117685, 48.827676266948856] ];

async function initApp() {
    console.log("🚀 Démarrage Good Place...");

    try {
        const results = await Promise.allSettled([
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);
        
        // LIVRE "A PROPOS" (Depuis JSON ou Fallback)
        const allData = results[0].value || [];
        const infoObj = allData.find(item => item.type === 'global_info');
        if(infoObj && infoObj.pages) bookPages = infoObj.pages;
        else bookPages = [{ title: "Bienvenue", content: "Découvrez le campus...", img: "" }];
        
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
        resetIdleTimer();

        // 2. AZURE MAPS
        azureMap = new atlas.Map('azureMap', {
            center: [TARGET_LNG, TARGET_LAT], zoom: 16, view: 'Auto',
            authOptions: { authType: 'subscriptionKey', subscriptionKey: CONFIG.azureMapsKey }
        });

        azureMap.events.add('ready', function () {
            azureDataSource = new atlas.source.DataSource();
            lineDataSource = new atlas.source.DataSource(); // Lignes de transport
            azureMap.sources.add(lineDataSource);
            azureMap.sources.add(azureDataSource);
            
            azureDataSource.add(new atlas.data.Feature(new atlas.data.Polygon([BUILDING_COORDS])));
            addWalkingCirclesAzure();

            // Layer Lignes Transport (Epais et Coloré)
            azureMap.layers.add(new atlas.layer.LineLayer(lineDataSource, null, {
                strokeColor: ['get', 'color'], strokeWidth: 6, strokeOpacity: 0.8, lineCap: 'round', lineJoin: 'round'
            }));

            // Layers Base
            azureMap.layers.add([
                new atlas.layer.LineLayer(azureDataSource, 'circles', { strokeColor: '#777', strokeWidth: 1, strokeDashArray: [4, 4], filter: ['==', ['get', 'subType'], 'circle'] }),
                new atlas.layer.PolygonLayer(azureDataSource, null, { fillColor: SETTINGS.building.color, fillOpacity: 0.3, filter: ['!', ['has', 'subType']] }),
                new atlas.layer.LineLayer(azureDataSource, null, { strokeColor: SETTINGS.building.color, strokeWidth: 3, filter: ['!', ['has', 'subType']] })
            ]);

            const marker = new atlas.HtmlMarker({
                htmlContent: `<div style="background:white; padding:5px; border-radius:4px; box-shadow:0 2px 5px rgba(0,0,0,0.2); display:flex; align-items:center;"><img src="https://upload.wikimedia.org/wikipedia/commons/4/44/Microsoft_logo.svg" width="40"></div>`,
                position: [TARGET_LNG, TARGET_LAT]
            });
            azureMap.markers.add(marker);

            // Layer POIs (TAILLE 0.6)
            const symbolLayer = new atlas.layer.SymbolLayer(azureDataSource, null, {
                iconOptions: { image: ['get', 'iconName'], size: 0.6, anchor: 'bottom', allowOverlap: true },
                filter: ['has', 'poiName'] 
            });
            azureMap.layers.add(symbolLayer);
            
            // Halo de sélection
            azureMap.layers.add(new atlas.layer.BubbleLayer(azureDataSource, null, {
                radius: 25, color: 'rgba(232, 170, 36, 0.5)', strokeColor: 'white', strokeWidth: 2,
                filter: ['==', ['get', 'isSelected'], true]
            }), symbolLayer);

            // Interactions
            azureMap.events.add('mouseover', symbolLayer, () => document.body.style.cursor = 'pointer');
            azureMap.events.add('mouseout', symbolLayer, () => document.body.style.cursor = 'default');
            azureMap.events.add('click', symbolLayer, (e) => { 
                if (e.shapes && e.shapes.length > 0) {
                    const shape = e.shapes[0];
                    const props = shape.getProperties();
                    resetSelection();
                    shape.setProperties({ ...props, isSelected: true });
                    showInfoCard(props);
                    drawTransportLine(props); // DESSINE LA LIGNE SI GARE
                } 
            });

            // Pré-chargement des icones
            const types = Object.keys(COLORS);
            types.forEach(t => azureMap.imageSprite.add(t, generatePremiumIcon(t, COLORS[t])));
        });

        setupInteractions();
        setTimeout(() => resetView(true), 800);

    } catch (e) { console.error("ERREUR:", e); }
}

// =========================================================
// 🔄 AUTOMATISATION & RECHERCHE AZURE
// =========================================================
window.filterCategory = async function(cat) {
    resetIdleTimer(); stopRotation(); window.closePopup();
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event && event.currentTarget) event.currentTarget.classList.add('active');

    toggleMapEngine('2D');

    if(azureDataSource) {
        // Clear old points
        const shapes = azureDataSource.getShapes();
        const staticShapes = shapes.filter(s => {
            const props = s.getProperties();
            return props.subType || s.getType() === 'Polygon';
        });
        azureDataSource.clear();
        lineDataSource.clear(); 
        azureDataSource.add(staticShapes);

        // CONFIG RECHERCHE
        let query = cat;
        let categorySet = null;

        if(cat === 'restaurant') categorySet = [7315]; 
        if(cat === 'hotel') categorySet = [7314]; 
        if(cat === 'station') categorySet = [7380, 7373, 7374]; 
        if(cat === 'park') categorySet = [9362]; 
        if(cat === 'sport') { categorySet = [7320]; query = "gym fitness"; }
        
        // SHOP: On combine plusieurs IDs pour être sur d'avoir Pharmacie, Poste, Supermarché
        if(cat === 'shop') {
            // 7326 (Pharmacy), 9322 (Post), 9361 (Shop), 9361023 (Grocery)
            categorySet = [7326, 9322, 9361]; 
            query = "supermarket pharmacy post"; 
        }

        const url = `https://atlas.microsoft.com/search/poi/category/json?api-version=1.0&query=${query}&lat=${TARGET_LAT}&lon=${TARGET_LNG}&radius=1500&subscription-key=${CONFIG.azureMapsKey}&limit=80${categorySet ? '&categorySet='+categorySet.join(',') : ''}`;

        try {
            const response = await fetch(url);
            const data = await response.json();

            if(data.results) {
                const points = data.results.map(result => {
                    const detectedIcon = detectIconFromAzure(result.poi.classifications, result.poi.name);
                    const niceName = formatTransportName(result.poi.name, detectedIcon);
                    
                    return new atlas.Shape(new atlas.data.Point([result.position.lon, result.position.lat]), null, { 
                        poiName: niceName,
                        iconName: detectedIcon, 
                        desc: result.address.freeformAddress,
                        type: result.poi.categories[0], 
                        time: "À proximité",
                        rawName: result.poi.name // Important pour le matching photo
                    });
                });
                azureDataSource.add(points);
            }
        } catch(e) { console.error(e); }

        azureMap.setCamera({ center: [TARGET_LNG, TARGET_LAT], zoom: 15, duration: 1000, pitch: 0 });
    }
};

function resetSelection() {
    if(!azureDataSource) return;
    const shapes = azureDataSource.getShapes();
    shapes.forEach(s => {
        const p = s.getProperties();
        if(p.isSelected) s.setProperties({...p, isSelected: false});
    });
}

// =========================================================
// 🚆 TRANSPORTS (LIGNES & NOMS)
// =========================================================

function formatTransportName(originalName, type) {
    if (type !== 'station') return originalName;
    const lower = originalName.toLowerCase();
    
    // NOMS PROPRES
    if(lower.includes('issy') && lower.includes('val de seine')) return "Issy Val de Seine (RER C / T2)";
    if(lower.includes('mairie') && lower.includes('issy')) return "Mairie d'Issy (Métro 12)";
    if(lower.includes('issy') && !lower.includes('mairie') && !lower.includes('val')) return "Gare d'Issy (RER C)";
    if(lower.includes('corentin celton')) return "Corentin Celton (Métro 12)";
    if(lower.includes('suzanne lenglen')) return "Suzanne Lenglen (Tram T2)";
    if(lower.includes('henri farman')) return "Henri Farman (Tram T2)";
    if(lower.includes('lartigue')) return "J-H Lartigue (Tram T2)";
    if(lower.includes('garigliano')) return "Pont du Garigliano (RER C)";
    
    return originalName;
}

// TRACÉS EXACTS (HARDCODÉS POUR ISSY)
const TRANSPORT_LINES = {
    t2: [
        [2.258, 48.835], // H. Farman
        [2.264, 48.829], // S. Lenglen
        [2.270, 48.825], // Val de Seine
        [2.260, 48.818], // J-H Lartigue
        [2.250, 48.815]  // Les Moulineaux
    ],
    rerc: [
        [2.276, 48.842], // Garigliano
        [2.270, 48.825], // Val de Seine
        [2.265, 48.819], // Issy
        [2.255, 48.810]  // Meudon
    ],
    m12: [
        [2.288, 48.832], // Pte Versailles
        [2.278, 48.827], // C. Celton
        [2.273, 48.824]  // Mairie d'Issy
    ]
};

function drawTransportLine(props) {
    lineDataSource.clear();
    if(props.iconName !== 'station') return;
    
    const name = props.poiName.toLowerCase();
    let coordinates = [];
    let color = '#ccc';

    if(name.includes('t2') || name.includes('tram')) {
        color = '#B53888'; coordinates = TRANSPORT_LINES.t2;
    }
    else if(name.includes('rer c')) {
        color = '#FCD900'; coordinates = TRANSPORT_LINES.rerc;
    }
    else if(name.includes('métro 12') || name.includes('m12')) {
        color = '#007F4E'; coordinates = TRANSPORT_LINES.m12;
    }

    if(coordinates.length > 0) {
        lineDataSource.add(new atlas.data.Feature(new atlas.data.LineString(coordinates), { color: color }));
        azureMap.setCamera({ bounds: atlas.data.BoundingBox.fromData(new atlas.data.LineString(coordinates)), padding: 100, duration: 1000 });
    }
}

// =========================================================
// 🖼️ ICONS & SMART PHOTOS
// =========================================================

function detectIconFromAzure(classifications, name) {
    // Si classifications manquant (rare), fallback
    if(!classifications) return 'shop';
    
    const codes = classifications.map(c => c.code);
    const n = name ? name.toLowerCase() : "";

    // Force Transport si mot clé
    if(n.includes('gare') || n.includes('station') || n.includes('tram') || codes.includes('PUBLIC_TRANSPORT_STOP')) return 'station';

    if(codes.includes('RESTAURANT')) return 'restaurant';
    if(codes.includes('PHARMACY')) return 'shop'; // Pharmacie -> Shop icon (caddie/sac) ou créer icone spécifique
    if(codes.includes('BAKERY')) return 'shop';
    if(codes.includes('POST_OFFICE')) return 'shop';
    
    if(codes.includes('PARK_RECREATION_AREA')) return 'park';
    if(codes.includes('HOTEL_MOTEL')) return 'hotel';
    if(codes.includes('SPORTS_CENTER')) return 'sport';
    
    return 'shop';
}

function getSmartPhoto(name, type) {
    const n = name.toLowerCase();
    
    // Détection par mot clé pour une photo plus pertinente
    if(n.includes('sushi') || n.includes('jap')) return 'https://images.unsplash.com/photo-1579871494447-9811cf80d66c?w=600';
    if(n.includes('burger') || n.includes('mac') || n.includes('king')) return 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=600';
    if(n.includes('pizza') || n.includes('ital')) return 'https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?w=600';
    if(n.includes('café') || n.includes('coffee')) return 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=600';
    if(n.includes('boulangerie') || n.includes('paul')) return 'https://images.unsplash.com/photo-1555507036-ab1f40388085?w=600';
    if(n.includes('pharmacie')) return 'https://images.unsplash.com/photo-1587854692152-cbe660dbde88?w=600';
    if(n.includes('poste')) return 'https://images.unsplash.com/photo-1620392953689-d913340ee73a?w=600';
    if(n.includes('gym') || n.includes('fitness')) return 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=600';
    
    // Fallback par catégorie
    const bases = {
        'restaurant': 'https://images.unsplash.com/photo-1552566626-52f8b828add9?w=600',
        'hotel': 'https://images.unsplash.com/photo-1566073771259-6a8506099945?w=600',
        'sport': 'https://images.unsplash.com/photo-1571902943202-507ec2618e8f?w=600',
        'park': 'https://images.unsplash.com/photo-1496347646636-ea47f7d6b37b?w=600',
        'station': 'https://images.unsplash.com/photo-1474487548417-781cb71495f3?w=600',
        'shop': 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=600'
    };
    return bases[type] || bases['shop'];
}

function generatePremiumIcon(char, color) {
    const s = 128, c = document.createElement('canvas'); c.width=s; c.height=s; const ctx=c.getContext('2d'), center=s/2;
    // PIN SHAPE FOR EVERYONE
    ctx.beginPath(); 
    ctx.arc(center,center,50,0,2*Math.PI); 
    ctx.fillStyle='white'; ctx.fill();
    ctx.lineWidth=8; ctx.strokeStyle=color; ctx.stroke();
    
    // Triangle bas du pin
    ctx.beginPath();
    ctx.moveTo(center-15, center+45);
    ctx.lineTo(center, center+75);
    ctx.lineTo(center+15, center+45);
    ctx.fillStyle = color;
    ctx.fill();

    ctx.font='900 50px "Font Awesome 6 Free", Arial'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillStyle='#333';
    
    let code='\uf3c5'; // Pin défaut
    if(char==='restaurant') code='\uf2e7'; 
    if(char==='hotel') code='\uf236'; 
    if(char==='park') code='\uf1bb'; // Arbre
    if(char==='sport') code='\uf44b'; 
    if(char==='station') code='\uf238'; // Train
    if(char==='shop') code='\uf290'; 
    
    ctx.fillText(code, center, center+5); return c.toDataURL();
}

// =========================================================
// 📖 LIVRE
// =========================================================
window.openBook = function() { resetIdleTimer(); stopRotation(); document.getElementById('bookModal').classList.add('visible'); currentSlide=0; renderSlide(); };
window.closeBook = function() { resetIdleTimer(); document.getElementById('bookModal').classList.remove('visible'); };
window.changeSlide = function(dir) {
    resetIdleTimer();
    currentSlide += dir;
    if (currentSlide < 0) currentSlide = 0;
    if (currentSlide >= bookPages.length) currentSlide = bookPages.length - 1;
    renderSlide();
};
function renderSlide() {
    const page = bookPages[currentSlide];
    document.getElementById('bookTitle').innerText = page.title;
    document.getElementById('bookText').innerHTML = page.content;
    document.getElementById('bookImg').style.backgroundImage = `url('${page.img || getSmartPhoto('shop', 'shop')}')`;
    
    const dotsContainer = document.getElementById('bookDots');
    dotsContainer.innerHTML = '';
    bookPages.forEach((_, idx) => {
        const d = document.createElement('div');
        d.className = `dot ${idx === currentSlide ? 'active' : ''}`;
        dotsContainer.appendChild(d);
    });
}

// =========================================================
// UI HELPERS
// =========================================================
window.closePopup = function() {
    document.getElementById('infoCard').classList.remove('visible');
    resetSelection();
    if(lineDataSource) lineDataSource.clear();
}

function showInfoCard(p) {
    resetIdleTimer();
    const c = document.getElementById('infoCard'); c.classList.add('visible');
    document.getElementById('cardTitle').innerText = p.poiName || p.name || "Lieu";
    document.getElementById('cardType').innerText = p.type || "Lieu";
    document.getElementById('cardDesc').innerText = p.desc || "";
    
    // Bing Link avec Query précise
    const bingLink = document.getElementById('bingLink');
    const query = encodeURIComponent((p.poiName || p.name) + " " + "Issy-les-Moulineaux");
    bingLink.href = `https://www.bing.com/maps?q=${query}`;

    // Smart Photo
    const imgDiv = document.getElementById('cardImg');
    const bgUrl = getSmartPhoto(p.rawName || p.poiName || "", p.iconName);
    imgDiv.style.backgroundImage = `url('${bgUrl}')`;
}

function resetIdleTimer() { clearTimeout(idleTimer); idleTimer = setTimeout(() => { if(!isRotating) { window.closeBook(); window.closePopup(); window.resetView(); } }, 300000); }
function addBuilding3D(){ cesiumViewer.entities.add({ polygon: { hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(BUILDING_COORDS.flat())), material: Cesium.Color.fromCssColorString(SETTINGS.building.color).withAlpha(SETTINGS.building.opacity), height: -50.0, heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND, extrudedHeight: SETTINGS.building.heightTop, extrudedHeightReference: Cesium.HeightReference.RELATIVE_TO_GROUND, outline: true, outlineColor: Cesium.Color.fromCssColorString(SETTINGS.building.color) } }); }
function addWalkingCirclesCesium(){ const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, TARGET_HEIGHT); SETTINGS.circles.forEach(circle => { cesiumViewer.entities.add({ position: center, ellipse: { semiMinorAxis: circle.dist, semiMajorAxis: circle.dist, height: TARGET_HEIGHT, material: Cesium.Color.TRANSPARENT, outline: true, outlineColor: Cesium.Color.WHITE.withAlpha(0.6), outlineWidth: 1 } }); cesiumViewer.entities.add({ position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (circle.dist / 111000), TARGET_HEIGHT), label: { text: circle.label, font: '12px Montserrat', fillColor: Cesium.Color.WHITE, showBackground: true, backgroundColor: Cesium.Color.BLACK.withAlpha(0.5), disableDepthTestDistance: Number.POSITIVE_INFINITY } }); }); }
function addWalkingCirclesAzure(){ const createCircle = (c, r) => { const km = r / 1000, ret = [], dX = km/(111.320*Math.cos(c[1]*Math.PI/180)), dY = km/110.574; for(let i=0; i<64; i++) { const t = (i/64)*2*Math.PI; ret.push([c[0]+dX*Math.cos(t), c[1]+dY*Math.sin(t)]); } ret.push(ret[0]); return [ret]; }; SETTINGS.circles.forEach(c => { azureDataSource.add(new atlas.data.Feature(new atlas.data.Polygon(createCircle([TARGET_LNG, TARGET_LAT], c.dist)), { subType: 'circle' })); azureDataSource.add(new atlas.data.Feature(new atlas.data.Point([TARGET_LNG, TARGET_LAT+(c.dist/111111)]), { subType: 'walkingLabel', label: c.label })); }); }
window.resetView = function(instant = false) { resetIdleTimer(); window.closePopup(); document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active')); const isAlready3D = !document.getElementById('myMap').classList.contains('hidden-map'); const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, TARGET_HEIGHT); if (instant) { toggleMapEngine('3D'); cesiumViewer.camera.lookAt(center, new Cesium.HeadingPitchRange(Cesium.Math.toRadians(SETTINGS.camera.heading), Cesium.Math.toRadians(SETTINGS.camera.pitch), SETTINGS.camera.range)); isRotating = true; startRotation(); return; } if (isAlready3D) { const t = Cesium.Transforms.eastNorthUpToFixedFrame(center); cesiumViewer.camera.lookAtTransform(t, Cesium.Matrix4.multiplyByPoint(Cesium.Matrix4.inverse(t, new Cesium.Matrix4()), cesiumViewer.camera.positionWC, new Cesium.Cartesian3())); isRotating = true; startRotation(); } else { toggleMapEngine('3D'); cesiumViewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, 0), { offset: new Cesium.HeadingPitchRange(Cesium.Math.toRadians(SETTINGS.camera.heading), Cesium.Math.toRadians(SETTINGS.camera.pitch), SETTINGS.camera.range), duration: 2.0, complete: () => { cesiumViewer.camera.lookAt(center, new Cesium.HeadingPitchRange(Cesium.Math.toRadians(SETTINGS.camera.heading), Cesium.Math.toRadians(SETTINGS.camera.pitch), SETTINGS.camera.range)); isRotating = true; startRotation(); } }); } };
function toggleMapEngine(mode) { const c = document.getElementById('myMap'), a = document.getElementById('azureMap'); if(mode === '3D') { c.classList.remove('hidden-map'); a.classList.add('hidden-map'); } else { c.classList.add('hidden-map'); a.classList.remove('hidden-map'); } }
function setupInteractions() { const h = new Cesium.ScreenSpaceEventHandler(cesiumViewer.scene.canvas); h.setInputAction(() => { resetIdleTimer(); stopRotation(); }, Cesium.ScreenSpaceEventType.LEFT_DOWN); h.setInputAction(() => { resetIdleTimer(); stopRotation(); }, Cesium.ScreenSpaceEventType.WHEEL); document.addEventListener('mousemove', resetIdleTimer); document.addEventListener('click', resetIdleTimer); }
function startRotation() { if(!isRotating) return; cesiumViewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { isRotating = false; cesiumViewer.clock.onTick.removeEventListener(rotateCamera); cesiumViewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY); }
function rotateCamera() { if(isRotating) cesiumViewer.camera.rotateRight(0.002); } 
function enableCameraLogger() { document.addEventListener('keydown', (e) => { if (e.key === 'c') console.log(cesiumViewer.camera.positionWC); }); }

initApp();
