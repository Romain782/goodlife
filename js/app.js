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

let cesiumViewer, azureMap, google3DTiles = null, isRotating = true, azureDataSource, lineDataSource; 
let bookPages = []; 
let currentSlide = 0;
let idleTimer;

const BUILDING_COORDS = [ [2.2636379770117685, 48.827676266948856], [2.263994935116841, 48.82739699701375], [2.263975966327962, 48.827376562566855], [2.26400873059913, 48.82733569364888], [2.2640363215635944, 48.82732320591711], [2.2640294238225067, 48.82730617718701], [2.2640035572935915, 48.82730277144054], [2.2639604464112324, 48.82725963196225], [2.2639863129402045, 48.827239197459704], [2.2635879683883218, 48.82698830649835], [2.262768861625716, 48.827612693441836], [2.262815421378008, 48.82763766875763], [2.2627757593668036, 48.827666049783375], [2.262777483802381, 48.82768988983261], [2.263012007001663, 48.8276808079105], [2.263106850943018, 48.8276070172318], [2.263143064083067, 48.82762404585969], [2.2630947798951695, 48.827659238338725], [2.263198246013161, 48.82771713558904], [2.2632448057655097, 48.82768648411181], [2.263274121165523, 48.82769670127314], [2.2632706722955334, 48.827714865109925], [2.26351209323596, 48.82770237747263], [2.26357412906061, 48.82765810309766], [2.263631079270624, 48.82767853742973], [2.2636379770117685, 48.827676266948856] ];

async function initApp() {
    console.log("🚀 Démarrage Good Place (Ultimate Fix)...");

    try {
        const results = await Promise.allSettled([
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);
        
        // LIVRE "A PROPOS"
        const allData = results[0].value || [];
        const infoObj = allData.find(item => item.type === 'global_info');
        
        if(infoObj && infoObj.pages) {
            bookPages = infoObj.pages;
        } else if (infoObj && infoObj.desc) {
            bookPages = [{ title: "Le Campus", content: infoObj.desc, img: "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=800" }];
        } else {
            bookPages = [{ title: "Bienvenue", content: "Information à venir.", img: "" }];
        }
        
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
            // Source séparée pour les lignes de transport (pour qu'elles soient sous les icones)
            lineDataSource = new atlas.source.DataSource();
            
            azureMap.sources.add(lineDataSource);
            azureMap.sources.add(azureDataSource);
            
            azureDataSource.add(new atlas.data.Feature(new atlas.data.Polygon([BUILDING_COORDS])));
            addWalkingCirclesAzure();

            // Layer Lignes Transport
            azureMap.layers.add(new atlas.layer.LineLayer(lineDataSource, null, {
                strokeColor: ['get', 'color'],
                strokeWidth: 5,
                strokeOpacity: 0.7
            }));

            // Layers Base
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

            // Layer POIs (TAILLE RÉDUITE ICI : 0.6)
            const symbolLayer = new atlas.layer.SymbolLayer(azureDataSource, null, {
                iconOptions: { image: ['get', 'iconName'], size: 0.6, anchor: 'bottom', allowOverlap: true },
                filter: ['has', 'poiName'] 
            });
            azureMap.layers.add(symbolLayer);
            
            // Layer Selection (Cercle Halo)
            azureMap.layers.add(new atlas.layer.BubbleLayer(azureDataSource, null, {
                radius: 20, color: 'rgba(232, 170, 36, 0.4)', strokeColor: 'white', strokeWidth: 2,
                filter: ['==', ['get', 'isSelected'], true]
            }), symbolLayer); // En dessous des symboles

            azureMap.events.add('mouseover', symbolLayer, () => document.body.style.cursor = 'pointer');
            azureMap.events.add('mouseout', symbolLayer, () => document.body.style.cursor = 'default');
            
            // CLIC POI
            azureMap.events.add('click', symbolLayer, (e) => { 
                if (e.shapes && e.shapes.length > 0) {
                    const shape = e.shapes[0];
                    const props = shape.getProperties();
                    
                    // 1. Highlight
                    resetSelection();
                    shape.setProperties({ ...props, isSelected: true });
                    
                    // 2. Info Card
                    showInfoCard(props);
                    
                    // 3. Ligne Transport (Si c'est une gare)
                    drawTransportLine(props);
                } 
            });

            loadAzureIcons(['restaurant', 'shop', 'sport', 'hotel', 'park', 'station', 'pharmacy', 'bakery', 'medical', 'post']);
        });

        setupInteractions();
        setTimeout(() => resetView(true), 800);

    } catch (e) { console.error("ERREUR:", e); }
}

// =========================================================
// 🔄 AUTOMATISATION & RECHERCHE AZURE
// =========================================================
window.filterCategory = async function(cat) {
    resetIdleTimer();
    stopRotation();
    window.closePopup(); // Ferme tout
    
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    toggleMapEngine('2D');

    if(azureDataSource) {
        // Nettoyage
        const shapes = azureDataSource.getShapes();
        const staticShapes = shapes.filter(s => {
            const props = s.getProperties();
            return props.subType || s.getType() === 'Polygon';
        });
        azureDataSource.clear();
        lineDataSource.clear(); // Efface les lignes de transport
        azureDataSource.add(staticShapes);

        // CONFIG RECHERCHE
        let query = cat;
        let categorySet = null;

        if(cat === 'restaurant') categorySet = [7315]; 
        if(cat === 'hotel') categorySet = [7314]; 
        if(cat === 'station') categorySet = [7380, 7373, 7374]; 
        if(cat === 'park') categorySet = [9362]; 
        if(cat === 'sport') { categorySet = [7320]; query = "gym, fitness, sports club"; }
        // SHOP : Très large pour tout capter
        if(cat === 'shop') query = "supermarket, pharmacy, bakery, post office, grocery store, shopping mall";

        const url = `https://atlas.microsoft.com/search/poi/category/json?api-version=1.0&query=${query}&lat=${TARGET_LAT}&lon=${TARGET_LNG}&radius=1500&subscription-key=${CONFIG.azureMapsKey}&limit=50${categorySet ? '&categorySet='+categorySet.join(',') : ''}`;

        try {
            const response = await fetch(url);
            const data = await response.json();

            if(data.results) {
                const points = data.results.map(result => {
                    const detectedIcon = detectIconFromAzure(result.poi.classifications);
                    const niceName = formatTransportName(result.poi.name, detectedIcon);
                    
                    return new atlas.Shape(new atlas.data.Point([result.position.lon, result.position.lat]), null, { 
                        poiName: niceName,
                        iconName: detectedIcon, 
                        desc: result.address.freeformAddress,
                        type: result.poi.categories[0], 
                        time: "À proximité",
                        img: getFallbackPhoto(detectedIcon),
                        rawName: result.poi.name // Pour la logique de ligne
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
// 🚆 LOGIQUE TRANSPORTS (NOMS & LIGNES)
// =========================================================

function formatTransportName(originalName, type) {
    if (type !== 'station') return originalName;
    
    // Logique de renommage spécifique quartier
    const lower = originalName.toLowerCase();
    
    if(lower.includes('issy') && lower.includes('val de seine')) return "Gare Issy Val de Seine (RER C / T2)";
    if(lower.includes('mairie') && lower.includes('issy')) return "Mairie d'Issy (Métro 12)";
    if(lower.includes('issy') && !lower.includes('mairie') && !lower.includes('val')) return "Gare d'Issy (RER C)";
    if(lower.includes('corentin celton')) return "Corentin Celton (Métro 12)";
    if(lower.includes('suzanne lenglen')) return "Suzanne Lenglen (Tram T2)";
    if(lower.includes('henri farman')) return "Henri Farman (Tram T2)";
    
    return originalName;
}

function drawTransportLine(props) {
    lineDataSource.clear(); // On efface les anciennes lignes
    
    if(props.iconName !== 'station') return;
    
    const name = props.poiName.toLowerCase();
    
    // COORDONNÉES APPROXIMATIVES DES LIGNES (Visuel seulement)
    let coordinates = [];
    let color = '#ccc';

    // T2 (Longe la Seine)
    if(name.includes('t2')) {
        color = '#B53888'; // Couleur T2 RATP
        coordinates = [
            [2.250, 48.840], // Pt Garigliano
            [2.260, 48.832], // Henri Farman
            [2.265, 48.828], // Suzanne Lenglen
            [2.270, 48.825], // Val de seine
            [2.250, 48.815]  // Vers la suite
        ];
    }
    // RER C (Longe la Seine aussi mais rails différents)
    else if(name.includes('rer c')) {
        color = '#FCD900'; // Couleur RER C
        coordinates = [
            [2.275, 48.845], 
            [2.270, 48.825], // Val de Seine
            [2.260, 48.815]  // Vers Versailles
        ];
    }
    // Metro 12 (Entre dans la ville)
    else if(name.includes('métro 12') || name.includes('metro 12')) {
        color = '#007F4E'; // Couleur M12
        coordinates = [
            [2.285, 48.835], // Porte de Versailles
            [2.278, 48.826], // Corentin Celton
            [2.273, 48.823]  // Mairie d'Issy
        ];
    }

    if(coordinates.length > 0) {
        lineDataSource.add(new atlas.data.Feature(new atlas.data.LineString(coordinates), {
            color: color
        }));
    }
}

// =========================================================
// 🖼️ ICONS & PHOTOS
// =========================================================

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
    return 'shop';
}

function getFallbackPhoto(type) {
    const bases = {
        'restaurant': 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=600',
        'hotel': 'https://images.unsplash.com/photo-1566073771259-6a8506099945?w=600',
        'sport': 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=600',
        'park': 'https://images.unsplash.com/photo-1496347646636-ea47f7d6b37b?w=600',
        'station': 'https://images.unsplash.com/photo-1474487548417-781cb71495f3?w=600',
        'shop': 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=600',
        'bakery': 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=600',
        'pharmacy': 'https://images.unsplash.com/photo-1587854692152-cbe660dbde88?w=600',
        'medical': 'https://images.unsplash.com/photo-1519494026892-80bbd2d6fd0d?w=600',
        'post': 'https://images.unsplash.com/photo-1556740758-90de2929e3aa?w=600'
    };
    return bases[type] || bases['shop'];
}

function getIconColor(t) {
    const c = { 'restaurant': '#FF6B6B', 'park': '#48dbfb', 'sport': '#feca57', 'hotel': '#54a0ff', 'station': '#ff9f43', 'shop': '#9b59b6', 'pharmacy': '#2ecc71', 'bakery': '#d35400', 'medical': '#e74c3c', 'post': '#f1c40f' };
    return c[t] || '#9b59b6';
}

function generatePremiumIcon(char, color) {
    const s = 128, c = document.createElement('canvas'); c.width=s; c.height=s; const ctx=c.getContext('2d'), center=s/2;
    // Format PIN pour tous !
    ctx.beginPath(); ctx.arc(center,center,50,0,2*Math.PI); ctx.fillStyle='white'; ctx.fill();
    ctx.lineWidth=8; ctx.strokeStyle=color; ctx.stroke();
    ctx.font='900 50px "Font Awesome 6 Free", Arial'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillStyle='#333';
    
    let code='\uf3c5';
    if(char==='restaurant') code='\uf2e7'; 
    if(char==='hotel') code='\uf236'; 
    if(char==='park') code='\uf1bb'; // Arbre pour le parc
    if(char==='sport') code='\uf44b'; 
    if(char==='station') code='\uf238'; 
    if(char==='shop') code='\uf290'; 
    if(char==='pharmacy') code='\uf46b'; 
    if(char==='bakery') code='\uf7f6'; 
    if(char==='medical') code='\uf0f1'; 
    if(char==='post') code='\uf0e0';
    
    ctx.fillText(code, center, center+5); return c.toDataURL();
}

// =========================================================
// 📖 LIVRE INTERACTIF
// =========================================================
window.openBook = function() {
    resetIdleTimer(); stopRotation();
    document.getElementById('bookModal').classList.add('visible');
    currentSlide = 0; renderSlide();
};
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
    document.getElementById('bookImg').style.backgroundImage = `url('${page.img || getFallbackPhoto('shop')}')`;
    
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
    document.getElementById('cardTime').innerText = p.time || "À proximité";
    document.getElementById('cardDesc').innerText = p.desc || "";
    document.getElementById('cardType').innerText = p.type || "Lieu";
    document.getElementById('cardImg').style.backgroundImage = `url('${p.img}')`;
}

// ... (REST OF STANDARD HELPERS: addBuilding3D, addWalkingCirclesCesium, resetView, etc. - SAME AS BEFORE) ...
// Pour gagner de la place, je ne répète pas les fonctions standards Cesium qui n'ont pas changé 
// mais assurez-vous de garder addBuilding3D, addWalkingCirclesCesium, resetView, toggleMapEngine, setupInteractions, etc.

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
function loadAzureIcons(types) { types.forEach(t => azureMap.imageSprite.add(t, generatePremiumIcon(t, getIconColor(t)))); }
function enableCameraLogger() { document.addEventListener('keydown', (e) => { if (e.key === 'c') console.log(cesiumViewer.camera.positionWC); }); }

initApp();
