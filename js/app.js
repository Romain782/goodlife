C'est parfaitement clair ! Voici l'intégralité de ton fichier `js/app.js` regénéré.

J'ai appliqué **uniquement** les trois modifications dont on vient de parler (la correction de la caméra pour éviter le saut géographique, le minuteur de 5 minutes pur, et l'écoute globale des interactions pour réinitialiser ce minuteur).

**Absolument tout le reste (coordonnées, logique de l'UI, appels API, options Cesium) est resté intact.**

```javascript
import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

const COLORS = {
    restaurant: '#00cec9',
    park: '#27ae60', 
    sport: '#feca57',
    hotel: '#54a0ff',
    shop: '#9b59b6',
    station: '#ff9f43',
    default: '#333'
};

document.addEventListener('DOMContentLoaded', () => {
    const keys = Object.keys(COLORS);
    keys.forEach(k => {
        const btn = document.getElementById('btn-'+(k==='restaurant'?'rest':k));
        if(btn) btn.style.color = COLORS[k];
    });
    
    document.querySelectorAll('.dock-btn').forEach(btn => {
        btn.addEventListener('click', function() {
            document.querySelectorAll('.dock-btn').forEach(b => {
                b.style.backgroundColor = '#f0f0f0';
                b.classList.remove('active');
            });
            if(this.onclick && this.onclick.toString().includes('filterCategory')) {
               const type = this.id.replace('btn-', '').replace('rest', 'restaurant');
               this.style.backgroundColor = COLORS[type] || COLORS.default;
               this.classList.add('active');
            }
        });
    });

    let touchStartX = 0;
    let touchStartY = 0;
    const bookCard = document.querySelector('.book-card');
    
    if (bookCard) {
        bookCard.addEventListener('touchstart', e => {
            touchStartX = e.changedTouches[0].screenX;
            touchStartY = e.changedTouches[0].screenY;
        }, {passive: true});

        bookCard.addEventListener('touchend', e => {
            let touchEndX = e.changedTouches[0].screenX;
            let touchEndY = e.changedTouches[0].screenY;
            
            let diffX = touchEndX - touchStartX;
            let diffY = touchEndY - touchStartY;

            if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 50) {
                if (diffX < 0) window.changeSlide(1); 
                else window.changeSlide(-1); 
            }
        }, {passive: true});
    }
});

const SETTINGS = {
    camera: { heading: 11.62, pitch: -15.34, range: 231.0 },
    building: { heightTop: 10, opacity: 0.3, color: '#E8AA24' },
    circles: [ { dist: 400, label: "5 min" }, { dist: 800, label: "10 min" }, { dist: 1200, label: "15 min" } ]
};

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];
const TARGET_HEIGHT = 100.0; 

let cesiumViewer, azureMap, google3DTiles = null, isRotating = true, azureDataSource; 
let bookPages = []; 
let currentSlide = 0;
let idleTimer;
let fullPoisData = [];

const BUILDING_COORDS = [ [2.2636379770117685, 48.827676266948856], [2.263994935116841, 48.82739699701375], [2.263975966327962, 48.827376562566855], [2.26400873059913, 48.82733569364888], [2.2640363215635944, 48.82732320591711], [2.2640294238225067, 48.82730617718701], [2.2640035572935915, 48.82730277144054], [2.2639604464112324, 48.82725963196225], [2.2639863129402045, 48.827239197459704], [2.2635879683883218, 48.82698830649835], [2.262768861625716, 48.827612693441836], [2.262815421378008, 48.82763766875763], [2.2627757593668036, 48.827666049783375], [2.262777483802381, 48.82768988983261], [2.263012007001663, 48.8276808079105], [2.263106850943018, 48.8276070172318], [2.263143064083067, 48.82762404585969], [2.2630947798951695, 48.827659238338725], [2.263198246013161, 48.82771713558904], [2.2632448057655097, 48.82768648411181], [2.263274121165523, 48.82769670127314], [2.2632706722955334, 48.827714865109925], [2.26351209323596, 48.82770237747263], [2.26357412906061, 48.82765810309766], [2.263631079270624, 48.82767853742973], [2.2636379770117685, 48.827676266948856] ];

async function initApp() {
    try {
        const results = await Promise.allSettled([
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);
        
        const allData = results[0].value || [];
        fullPoisData = allData.filter(item => item.type !== 'global_info');
        const infoObj = allData.find(item => item.type === 'global_info');
        
        bookPages = (infoObj && infoObj.pages) ? infoObj.pages : (infoObj && infoObj.desc ? [{ title: "Bienvenue", content: infoObj.desc, img: "" }] : []);
        google3DTiles = results[1].value;

        // --- OPTIMISATION QUALITÉ/MÉMOIRE ---
        if (google3DTiles) {
            google3DTiles.maximumMemoryUsage = 256; 
            google3DTiles.maximumScreenSpaceError = 16; 
        }

        cesiumViewer = new Cesium.Viewer('myMap', {
            baseLayerPicker: false, terrainProvider: undefined, scene3DOnly: true,
            selectionIndicator: false, timeline: false, animation: false, geocoder: false,
            homeButton: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false,
            skyAtmosphere: new Cesium.SkyAtmosphere(),
            imageryProvider: new Cesium.IonImageryProvider({ assetId: 2 }), 
            contextOptions: { webgl: { devicePixelRatio: window.devicePixelRatio } }
        });

        // --- BLOCAGE GÉOGRAPHIQUE (15 KM Autour d'Issy) ---
        const limitView = Cesium.Rectangle.fromDegrees(2.06, 48.70, 2.46, 49.00);
        cesiumViewer.camera.moveEnd.addEventListener(function() {
            let rect = cesiumViewer.camera.computeViewRectangle();
            if (rect && !Cesium.Rectangle.contains(limitView, Cesium.Rectangle.center(rect))) {
                window.resetView(false); 
            }
        });

        cesiumViewer.scene.globe.enableLighting = true;
        cesiumViewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T10:00:00Z");
        if(google3DTiles) cesiumViewer.scene.primitives.add(google3DTiles);
        addBuilding3D();
        addWalkingCirclesCesium();
        
        azureMap = new atlas.Map('azureMap', {
            center: [TARGET_LNG, TARGET_LAT], 
            zoom: 16, 
            view: 'Auto',
            showFeedbackLink: false,
            showLogo: false,
            authOptions: { authType: 'subscriptionKey', subscriptionKey: CONFIG.azureMapsKey }
        });

        azureMap.events.add('ready', function () {
            azureMap.setServiceOptions({ showPointOfInterestLabels: false });

            azureDataSource = new atlas.source.DataSource();
            azureMap.sources.add(azureDataSource);
            azureDataSource.add(new atlas.data.Feature(new atlas.data.Polygon([BUILDING_COORDS])));
            addWalkingCirclesAzure();

            azureMap.layers.add([
                new atlas.layer.LineLayer(azureDataSource, 'circles', { strokeColor: '#777', strokeWidth: 1, strokeDashArray: [4, 4], filter: ['==', ['get', 'subType'], 'circle'] }),
                new atlas.layer.PolygonLayer(azureDataSource, null, { fillColor: SETTINGS.building.color, fillOpacity: 0.3, filter: ['!', ['has', 'subType']] }),
                new atlas.layer.LineLayer(azureDataSource, null, { strokeColor: SETTINGS.building.color, strokeWidth: 3, filter: ['!', ['has', 'subType']] }),
                new atlas.layer.SymbolLayer(azureDataSource, null, {
                    iconOptions: { image: 'none' }, 
                    textOptions: { textField: ['get', 'label'], color: '#333', size: 13, haloColor: 'white', haloWidth: 2, offset: [0, -1.2] },
                    filter: ['==', ['get', 'subType'], 'walkingLabel']
                })
            ]);

            const marker = new atlas.HtmlMarker({
                htmlContent: `<div style="background:white; padding:5px; border-radius:4px; box-shadow:0 2px 5px rgba(0,0,0,0.2); display:flex; align-items:center;"><img src="https://upload.wikimedia.org/wikipedia/commons/4/44/Microsoft_logo.svg" width="40"></div>`,
                position: [TARGET_LNG, TARGET_LAT]
            });
            azureMap.markers.add(marker);

            const symbolLayer = new atlas.layer.SymbolLayer(azureDataSource, null, {
                iconOptions: { 
                    image: ['get', 'iconName'], 
                    size: 0.7, 
                    anchor: 'bottom', 
                    allowOverlap: true,      
                    ignorePlacement: true      
                },
                filter: ['has', 'iconName'] 
            });
            azureMap.layers.add(symbolLayer);
            
            azureMap.events.add('click', symbolLayer, (e) => { 
                if (e.shapes && e.shapes.length > 0) showInfoCard(e.shapes[0].getProperties());
            });

            const types = [
                'restaurant', 'hotel', 'park', 
                'shop', 'shop_pharmacy', 'shop_bakery', 'shop_market', 'shop_post', 'shop_medical',
                'sport', 'sport_gym', 'sport_tennis', 'sport_pool',
                'station', 'station_bike', 'station_train', 'station_parking', 'station_metro',
            ];
            types.forEach(t => {
                const baseType = t.split('_')[0];
                azureMap.imageSprite.add('premium-' + t, generatePremiumIcon(t, COLORS[baseType] || COLORS.default));
            });
        });

        setupInteractions();
        setTimeout(() => resetView(true), 800);
    } catch (e) { console.error("ERREUR:", e); }
}

window.filterCategory = function(cat) {
    resetIdleTimer(); stopRotation(); window.closePopup();
    toggleMapEngine('2D');

    if(azureDataSource && fullPoisData) {
        const shapes = azureDataSource.getShapes();
        const staticShapes = shapes.filter(s => {
            const props = s.getProperties();
            return props.subType || s.getType() === 'Polygon';
        });
        azureDataSource.clear();
        azureDataSource.add(staticShapes);

        const filtered = fullPoisData.filter(p => p.type.startsWith(cat));

        const points = filtered.map(p => {
            return new atlas.data.Feature(new atlas.data.Point(p.coords), {
                ...p,
                iconName: 'premium-' + p.type 
            });
        });
        
        azureDataSource.add(points);
        azureMap.setCamera({ center: [TARGET_LNG, TARGET_LAT], zoom: 15.5, duration: 1000, pitch: 0 });
    }
};

function generatePremiumIcon(char, color) {
    const s = 128, c = document.createElement('canvas'); c.width=s; c.height=s; 
    const ctx=c.getContext('2d'), center=s/2;
    
    ctx.beginPath(); ctx.arc(center, center, 50, 0, Math.PI * 2); ctx.fillStyle = 'white'; ctx.fill();
    ctx.lineWidth = 8; ctx.strokeStyle = color; ctx.stroke();
    
    ctx.beginPath(); ctx.moveTo(center - 15, center + 45); ctx.lineTo(center, center + 75); ctx.lineTo(center + 15, center + 45); ctx.fillStyle = color; ctx.fill();
    
    ctx.font = '40px Arial'; 
    ctx.textAlign = 'center'; 
    ctx.textBaseline = 'middle'; 
    
    let code = '📍'; 
    if(char.startsWith('restaurant')) code = '🍴'; 
    if(char.startsWith('hotel')) code = '🛏️'; 
    if(char.startsWith('park')) code = '🌳'; 
    if(char==='shop') code = '\uf290'; 
    if(char==='shop_pharmacy') code = '⚕️'; 
    if(char==='shop_bakery') code = '🥐'; 
    if(char==='shop_market') code = '🛒'; 
    if(char==='shop_post') code = '✉️'; 
    if(char==='shop_medical') code = '🩺'; 
    if(char==='station') code = '\uf238'; 
    if(char==='station_bike') code = '🚲'; 
    if(char==='station_train') code = '🚉';
    if(char==='station_metro') code = 'Ⓜ️';
    if(char==='station_parking') code = '🅿️'; 
    if(char==='sport') code = '\uf44b'; 
    if(char==='sport_gym') code = '🏋️'; 
    if(char==='sport_tennis') code = '🎾'; 
    if(char==='sport_pool') code = '🏊'; 
    
    ctx.fillText(code, center, center + 4); 
    return c.toDataURL();
}

window.openBook = function() { resetIdleTimer(); stopRotation(); document.getElementById('bookModal').classList.add('visible'); currentSlide=0; renderSlide(); };
window.closeBook = function() { resetIdleTimer(); document.getElementById('bookModal').classList.remove('visible'); };

window.changeSlide = function(dir) {
    resetIdleTimer(); 
    currentSlide += dir;
    if (currentSlide < 0) currentSlide = bookPages.length - 1; 
    if (currentSlide >= bookPages.length) currentSlide = 0; 
    renderSlide();
};

function renderSlide() {
    const page = bookPages[currentSlide];
    if(!page) return;
    
    document.getElementById('bookTitle').innerHTML = page.title || "";
    document.getElementById('bookText').innerHTML = page.content || "";
    
    const imgDiv = document.getElementById('bookImg');
    
    let mediaUrl = page.img || "";
    
    if (mediaUrl.includes('<iframe') && mediaUrl.includes('src=')) {
        const match = mediaUrl.match(/src="([^"]+)"/);
        if (match && match[1]) mediaUrl = match[1];
    }
    
    if (mediaUrl.includes('youtube.com') || mediaUrl.includes('youtu.be')) {
        let videoId = '';
        if (mediaUrl.includes('v=')) videoId = mediaUrl.split('v=')[1].split('&')[0];
        else if (mediaUrl.includes('youtu.be/')) videoId = mediaUrl.split('youtu.be/')[1].split('?')[0];
        else if (mediaUrl.includes('embed/')) videoId = mediaUrl.split('embed/')[1].split('?')[0];
        
        imgDiv.innerHTML = `<iframe width="100%" height="100%" src="https://www.youtube.com/embed/${videoId}?autoplay=0&rel=0" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen style="position:absolute; top:0; left:0; width:100%; height:100%;"></iframe>`;
        imgDiv.style.backgroundImage = 'none';
        
    } else if (mediaUrl.includes('sharepoint.com') || mediaUrl.includes('stream.microsoft.com')) {
        imgDiv.innerHTML = `<iframe width="100%" height="100%" src="${mediaUrl}" frameborder="0" scrolling="no" allowfullscreen style="position:absolute; top:0; left:0; width:100%; height:100%; border:none;"></iframe>`;
        imgDiv.style.backgroundImage = 'none';
        
    } else if (mediaUrl) {
        imgDiv.innerHTML = '';
        imgDiv.style.backgroundImage = `url('${mediaUrl}')`;
    } else {
        imgDiv.innerHTML = '';
        imgDiv.style.backgroundImage = 'none';
    }

    const dots = document.getElementById('bookDots'); dots.innerHTML = '';
    bookPages.forEach((_,i) => { const d=document.createElement('div'); d.className=`dot ${i===currentSlide?'active':''}`; dots.appendChild(d); });
}

window.closePopup = function() { 
    const v = document.getElementById('cardVideo');
    if(v) v.pause();
    document.getElementById('infoCard').classList.remove('visible'); 
}

function showInfoCard(p) {
    resetIdleTimer();
    const c = document.getElementById('infoCard'); c.classList.add('visible');
    document.getElementById('cardTitle').innerText = p.name;
    document.getElementById('cardTime').innerText = p.time || "5 min";
    document.getElementById('cardDesc').innerText = p.desc || "";
    
    let displayType = p.type;
    if(p.type.startsWith('shop')) displayType = "Commerce";
    if(p.type.startsWith('station')) displayType = "Transport";
    if(p.type.startsWith('sport')) displayType = "Sport";
    document.getElementById('cardType').innerText = displayType;
    
    const imgDiv = document.getElementById('cardImg');
    const videoEl = document.getElementById('cardVideo');

    videoEl.pause();
    videoEl.style.display = 'none';
    imgDiv.style.display = 'none';

    if (p.video) {
        videoEl.src = p.video;
        videoEl.style.display = 'block';
    } else {
        imgDiv.style.display = 'block';
        if (p.img) imgDiv.style.backgroundImage = `url('${p.img}')`;
        else imgDiv.style.backgroundColor = '#eee';
    }
}

function resetIdleTimer() { 
    if (idleTimer) clearTimeout(idleTimer); 
    idleTimer = setTimeout(() => { 
        window.closeBook(); 
        window.closePopup(); 
        window.resetView(); 
    }, 300000); // 5 minutes 
}

function addBuilding3D(){ cesiumViewer.entities.add({ polygon: { hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(BUILDING_COORDS.flat())), material: Cesium.Color.fromCssColorString(SETTINGS.building.color).withAlpha(SETTINGS.building.opacity), height: -50.0, heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND, extrudedHeight: SETTINGS.building.heightTop, extrudedHeightReference: Cesium.HeightReference.RELATIVE_TO_GROUND, outline: true, outlineColor: Cesium.Color.fromCssColorString(SETTINGS.building.color) } }); }
function addWalkingCirclesCesium(){ const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, TARGET_HEIGHT); SETTINGS.circles.forEach(circle => { cesiumViewer.entities.add({ position: center, ellipse: { semiMinorAxis: circle.dist, semiMajorAxis: circle.dist, height: TARGET_HEIGHT, material: Cesium.Color.TRANSPARENT, outline: true, outlineColor: Cesium.Color.WHITE.withAlpha(0.6), outlineWidth: 1 } }); cesiumViewer.entities.add({ position: Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT + (circle.dist / 111000), TARGET_HEIGHT), label: { text: circle.label, font: '12px Montserrat', fillColor: Cesium.Color.WHITE, showBackground: true, backgroundColor: Cesium.Color.BLACK.withAlpha(0.5), disableDepthTestDistance: Number.POSITIVE_INFINITY } }); }); }
function addWalkingCirclesAzure(){ const createCircle = (c, r) => { const km = r / 1000, ret = [], dX = km/(111.320*Math.cos(c[1]*Math.PI/180)), dY = km/110.574; for(let i=0; i<64; i++) { const t = (i/64)*2*Math.PI; ret.push([c[0]+dX*Math.cos(t), c[1]+dY*Math.sin(t)]); } ret.push(ret[0]); return [ret]; }; SETTINGS.circles.forEach(c => { azureDataSource.add(new atlas.data.Feature(new atlas.data.Polygon(createCircle([TARGET_LNG, TARGET_LAT], c.dist)), { subType: 'circle' })); azureDataSource.add(new atlas.data.Feature(new atlas.data.Point([TARGET_LNG, TARGET_LAT+(c.dist/111111)]), { subType: 'walkingLabel', label: c.label })); }); }
window.resetView = function(instant = false) { resetIdleTimer(); window.closePopup(); document.querySelectorAll('.dock-btn').forEach(b => {b.classList.remove('active'); b.style.backgroundColor='#f0f0f0';}); const isAlready3D = !document.getElementById('myMap').classList.contains('hidden-map'); const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, TARGET_HEIGHT); if (instant) { toggleMapEngine('3D'); cesiumViewer.camera.lookAt(center, new Cesium.HeadingPitchRange(Cesium.Math.toRadians(SETTINGS.camera.heading), Cesium.Math.toRadians(SETTINGS.camera.pitch), SETTINGS.camera.range)); isRotating = true; startRotation(); return; } if (isAlready3D) { const t = Cesium.Transforms.eastNorthUpToFixedFrame(center); cesiumViewer.camera.lookAtTransform(t, Cesium.Matrix4.multiplyByPoint(Cesium.Matrix4.inverse(t, new Cesium.Matrix4()), cesiumViewer.camera.positionWC, new Cesium.Cartesian3())); isRotating = true; startRotation(); } else { toggleMapEngine('3D'); cesiumViewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, 0), { offset: new Cesium.HeadingPitchRange(Cesium.Math.toRadians(SETTINGS.camera.heading), Cesium.Math.toRadians(SETTINGS.camera.pitch), SETTINGS.camera.range), duration: 2.0, complete: () => { cesiumViewer.camera.lookAt(center, new Cesium.HeadingPitchRange(Cesium.Math.toRadians(SETTINGS.camera.heading), Cesium.Math.toRadians(SETTINGS.camera.pitch), SETTINGS.camera.range)); isRotating = true; startRotation(); } }); } };
function toggleMapEngine(mode) { 
    const c = document.getElementById('myMap'), a = document.getElementById('azureMap'), img = document.getElementById('topRightImage'); 
    if(mode === '3D') { 
        c.classList.remove('hidden-map'); a.classList.add('hidden-map'); if(img) img.classList.remove('hidden-map');
    } else { 
        c.classList.add('hidden-map'); a.classList.remove('hidden-map'); if(img) img.classList.add('hidden-map');
    } 
}

function setupInteractions() { 
    const h = new Cesium.ScreenSpaceEventHandler(cesiumViewer.scene.canvas); 
    h.setInputAction(() => { resetIdleTimer(); stopRotation(); }, Cesium.ScreenSpaceEventType.LEFT_DOWN); 
    h.setInputAction(() => { resetIdleTimer(); stopRotation(); }, Cesium.ScreenSpaceEventType.WHEEL); 
    
    const events = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart', 'wheel'];
    events.forEach(event => {
        document.addEventListener(event, resetIdleTimer, true);
    });
    
    resetIdleTimer(); 
}

function startRotation() { if(!isRotating) return; cesiumViewer.clock.onTick.addEventListener(rotateCamera); }

function stopRotation() { 
    if (!isRotating) return; 
    isRotating = false; 
    cesiumViewer.clock.onTick.removeEventListener(rotateCamera); 
    
    const currentPosition = cesiumViewer.camera.positionWC.clone();
    const currentDirection = cesiumViewer.camera.directionWC.clone();
    const currentUp = cesiumViewer.camera.upWC.clone();
    const currentRight = cesiumViewer.camera.rightWC.clone();

    cesiumViewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);

    cesiumViewer.camera.position = currentPosition;
    cesiumViewer.camera.direction = currentDirection;
    cesiumViewer.camera.up = currentUp;
    cesiumViewer.camera.right = currentRight;
}

function rotateCamera() { if(isRotating) cesiumViewer.camera.rotateRight(0.002); } 
function enableCameraLogger() { document.addEventListener('keydown', (e) => { if (e.key === 'c') console.log(cesiumViewer.camera.positionWC); }); }

initApp();

```
