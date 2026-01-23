import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

// --- VARIABLES GLOBALES ---
let cesiumViewer;
let azureMap;
let google3DTiles = null;
let buildingEntities = [];
let currentMode = '3D'; // '3D' ou '2D'
let azureDataSource; // Pour gérer les points sur la carte 2D

const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];
const CENTER_CARTESIAN = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);

async function initApp() {
    console.log("🚀 Démarrage Good Place (Mode Hybride)...");

    try {
        // --- 1. CHARGEMENT DONNÉES ---
        const results = await Promise.allSettled([
            fetch('./data/building.json').then(r => r.json()),
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);
        
        const buildingGeoJson = results[0].value;
        const poisData = results[1].value || [];
        google3DTiles = results[2].value;

        // =========================================================
        // PARTIE A : CESIUM (3D UNIQUEMENT)
        // =========================================================
        cesiumViewer = new Cesium.Viewer('myMap', {
            baseLayerPicker: false, terrainProvider: undefined, scene3DOnly: true,
            selectionIndicator: false, timeline: false, animation: false, geocoder: false,
            homeButton: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false,
            skyAtmosphere: new Cesium.SkyAtmosphere(),
            // On met une image vide car on aura Google par dessus
            imageryProvider: new Cesium.TileMapServiceImageryProvider({ url: Cesium.buildModuleUrl('Assets/Textures/NaturalEarthII') }),
            contextOptions: { webgl: { devicePixelRatio: window.devicePixelRatio } }
        });

        cesiumViewer.scene.globe.enableLighting = true;
        cesiumViewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T12:00:00Z");

        // Ajout Google 3D (Grisé)
        if(google3DTiles) {
            google3DTiles.customShader = new Cesium.CustomShader({
                lightingModel: Cesium.LightingModel.UNLIT,
                fragmentShaderText: `
                    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
                        float gray = dot(material.diffuse, vec3(0.2126, 0.7152, 0.0722));
                        material.diffuse = vec3(gray) * 0.9; 
                        material.alpha = 1.0;
                    }
                `
            });
            cesiumViewer.scene.primitives.add(google3DTiles);
        }

        // Ajout Bâtiment (Style Orange)
        addCesiumBuilding(buildingGeoJson);


        // =========================================================
        // PARTIE B : AZURE MAPS (2D UNIQUEMENT)
        // =========================================================
        azureMap = new atlas.Map('azureMap', {
            center: [TARGET_LNG, TARGET_LAT],
            zoom: 16,
            view: 'Auto',
            authOptions: {
                authType: 'subscriptionKey',
                subscriptionKey: CONFIG.azureMapsKey
            }
        });

        // Une fois Azure Maps prêt
        azureMap.events.add('ready', function () {
            // Source de données pour les points
            azureDataSource = new atlas.source.DataSource();
            azureMap.sources.add(azureDataSource);
            
            // Layer pour afficher les points (Symboles)
            // On configure ici comment les icônes s'affichent
            const symbolLayer = new atlas.layer.SymbolLayer(azureDataSource, null, {
                iconOptions: {
                    image: ['get', 'iconName'], // Le nom de l'icone vient des propriétés
                    size: 0.5,
                    anchor: 'bottom',
                    allowOverlap: true
                }
            });
            azureMap.layers.add(symbolLayer);

            // Click sur un point Azure
            azureMap.events.add('click', symbolLayer, function (e) {
                if (e.shapes && e.shapes.length > 0) {
                    const props = e.shapes[0].getProperties();
                    showInfoCard(props);
                }
            });

            // Sauvegarde des datas pour usage ultérieur
            window.fullPoisData = poisData; 
            
            // Pré-charger les icones générés dans Azure Maps
            loadAzureIcons(['restaurant', 'park', 'sport', 'hotel', 'shop', 'station']);
        });


        // =========================================================
        // LANCEMENT
        // =========================================================
        setupInteractions();
        resetView(); // On commence en 3D

    } catch (e) {
        console.error("ERREUR INIT:", e);
    }
}


// --- FONCTIONS CESIUM (3D) ---

function addCesiumBuilding(geoJson) {
    if (!geoJson) return;
    Cesium.GeoJsonDataSource.load(geoJson, { clampToGround: true }).then(dataSource => {
        const entities = dataSource.entities.values;
        for (let i = 0; i < entities.length; i++) {
            const entity = entities[i];
            if (entity.polygon) {
                cesiumViewer.entities.add({
                    polygon: {
                        hierarchy: entity.polygon.hierarchy,
                        material: Cesium.Color.fromCssColorString('#E8AA24').withAlpha(0.3),
                        height: 0, heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
                        extrudedHeight: 35, extrudedHeightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
                        outline: true, outlineColor: Cesium.Color.fromCssColorString('#E8AA24'), outlineWidth: 2
                    }
                });
            }
        }
    });
}

// --- GESTION DES VUES (LE COEUR DU SYSTÈME) ---

window.resetView = function() {
    // 1. Nettoyage UI
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    
    // 2. On bascule sur le moteur 3D (Cesium)
    toggleMapEngine('3D');

    // 3. CINÉMATIQUE CAMÉRA
    const center = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT);
    
    // RÉGLAGES "FRÔLER L'HORIZON" :
    const range = 220.0; // Zoom assez fort (220m)
    const pitch = Cesium.Math.toRadians(-10.0); // Angle très bas (-10°) pour voir l'horizon
    const heading = Cesium.Math.toRadians(0.0);

    cesiumViewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, 0), {
        offset: new Cesium.HeadingPitchRange(heading, pitch, range),
        duration: 2.5, // Arrivée un peu plus lente pour le style
        complete: () => {
            // Une fois arrivé, on "lock" la caméra sur le bâtiment
            // C'est ce qui permet de tourner AUTOUR du bâtiment parfaitement
            cesiumViewer.camera.lookAt(center, new Cesium.HeadingPitchRange(heading, pitch, range));
            
            // On lance la rotation automatique
            isRotating = true;
            startRotation();
        }
    });
};

window.filterCategory = function(cat) {
    // 1. UI
    stopRotation();
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    if(event) event.currentTarget.classList.add('active');

    // 2. BASCULE VERS AZURE MAPS
    toggleMapEngine('2D');

    // 3. FILTRER LES DONNÉES SUR AZURE MAPS
    if(azureDataSource && window.fullPoisData) {
        azureDataSource.clear();
        
        const filtered = window.fullPoisData.filter(p => p.type === cat);
        const points = filtered.map(p => {
            return new atlas.Shape(new atlas.data.Point(p.coords), null, {
                ...p,
                iconName: p.type // On utilise le type comme nom d'icone
            });
        });
        
        azureDataSource.add(points);

        // Recentrer la caméra 2D
        azureMap.setCamera({
            center: [TARGET_LNG, TARGET_LAT],
            zoom: 16,
            duration: 1000,
            pitch: 0 // Vue bien à plat
        });
    }
};

function toggleMapEngine(mode) {
    const divCesium = document.getElementById('myMap');
    const divAzure = document.getElementById('azureMap');

    if(mode === '3D') {
        divCesium.classList.remove('hidden-map');
        divAzure.classList.add('hidden-map');
    } else {
        divCesium.classList.add('hidden-map');
        divAzure.classList.remove('hidden-map');
    }
}


// --- UTILITAIRES ---

function loadAzureIcons(types) {
    // Génère tes icones Canvas et les ajoute au Sprite Atlas d'Azure Maps
    types.forEach(type => {
        const url = generatePremiumIcon(type, getIconColor(type));
        // Azure Maps a besoin d'attendre que l'image charge
        azureMap.imageSprite.add(type, url); 
    });
}

function getIconColor(type) {
    const colors = { 'restaurant': '#FF6B6B', 'park': '#48dbfb', 'sport': '#feca57', 'hotel': '#54a0ff', 'shop': '#9b59b6', 'station': '#ff9f43' };
    return colors[type] || '#333';
}

// Réutilisation de ta fonction Canvas (Elle marche pour les deux !)
function generatePremiumIcon(type, color) {
    const size = 128; // Plus petit pour Azure Maps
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

function setupInteractions() {
    // Interactions Cesium (déjà gérées plus haut pour Azure)
    const handler = new Cesium.ScreenSpaceEventHandler(cesiumViewer.scene.canvas);
    handler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.LEFT_DOWN);
}

// Rotation Cesium
let isRotating = true;
function startRotation() { if(!isRotating) return; cesiumViewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { isRotating = false; cesiumViewer.clock.onTick.removeEventListener(rotateCamera); cesiumViewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY); }
function rotateCamera() { if(isRotating) cesiumViewer.camera.rotateRight(0.0015); }

function showInfoCard(p) {
    document.getElementById('infoCard').classList.add('visible');
    document.getElementById('cardTitle').innerText = p.name;
    document.getElementById('cardTime').innerText = p.time || "5 min";
    document.getElementById('cardDesc').innerText = p.desc || "";
    document.getElementById('cardType').innerText = p.type;
}

initApp();
