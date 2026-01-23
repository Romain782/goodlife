import { CONFIG } from './config.js';

Cesium.Ion.defaultAccessToken = CONFIG.cesiumToken; 

// --- VARIABLES GLOBALES ---
let cesiumViewer;
let azureMap;
let google3DTiles = null;
let isRotating = true;
let azureDataSource; 
let buildingEntities = [];

// COORDONNÉES EXACTES DU BÂTIMENT (Ton GeoJSON)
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
  [2.263631079270624, 48.82767853742973], [2.2636379770117685, 48.827676266948856] // Fermeture de la boucle
];

// Centre "Altitude" pour éviter d'être sous le sol
const TARGET_LNG = CONFIG.center[0];
const TARGET_LAT = CONFIG.center[1];
// FIX CAMERA: On vise un point à 40m de hauteur, pas au sol (0m)
const CENTER_CARTESIAN_HIGH = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 40);

async function initApp() {
    console.log("🚀 Démarrage Good Place (V4 Ultimate)...");

    try {
        const results = await Promise.allSettled([
            fetch('./data/pois.json').then(r => r.json()),
            Cesium.createGooglePhotorealistic3DTileset()
        ]);
        
        const poisData = results[0].value || [];
        google3DTiles = results[1].value;

        // =========================================================
        // A. CESIUM (3D)
        // =========================================================
        cesiumViewer = new Cesium.Viewer('myMap', {
            baseLayerPicker: false, terrainProvider: undefined, scene3DOnly: true,
            selectionIndicator: false, timeline: false, animation: false, geocoder: false,
            homeButton: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false,
            skyAtmosphere: new Cesium.SkyAtmosphere(),
            // Texture vide pour gagner en perf sous Google
            imageryProvider: new Cesium.TileMapServiceImageryProvider({ url: Cesium.buildModuleUrl('Assets/Textures/NaturalEarthII') }),
            contextOptions: { webgl: { devicePixelRatio: window.devicePixelRatio } }
        });

        cesiumViewer.scene.globe.enableLighting = true;
        // On met une heure d'été en fin de journée pour de belles ombres
        cesiumViewer.clock.currentTime = Cesium.JulianDate.fromIso8601("2024-06-21T17:00:00Z");

        // --- SHADER MAGIQUE (Gris partout sauf Bâtiment) ---
        if(google3DTiles) {
            // On définit le centre du "Spotlight" (Le batiment)
            const spotlightPos = Cesium.Cartesian3.fromDegrees(TARGET_LNG, TARGET_LAT, 20); // Hauteur moyenne

            google3DTiles.customShader = new Cesium.CustomShader({
                // On passe la position du batiment et le rayon au Shader
                uniforms: {
                    u_targetPos: {
                        type: Cesium.UniformType.VEC3,
                        value: spotlightPos
                    },
                    u_radius: {
                        type: Cesium.UniformType.FLOAT,
                        value: 130.0 // Rayon en mètres autour du centre (Ajuste si besoin)
                    }
                },
                lightingModel: Cesium.LightingModel.PBR, // PBR permet de garder les reflets du soleil
                fragmentShaderText: `
                    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
                        vec3 color = material.diffuse;
                        
                        // Calcul de la distance entre le pixel actuel et le centre du batiment
                        float dist = distance(fsInput.attributes.positionWC, u_targetPos);

                        if (dist > u_radius) {
                            // SI ON EST LOIN (> 130m) -> GRIS
                            float gray = dot(color, vec3(0.2126, 0.7152, 0.0722));
                            material.diffuse = vec3(gray) * 0.8; // Un peu assombri pour le contraste
                        } else {
                            // SI ON EST SUR LE BATIMENT -> COULEUR ORIGINALE
                            // On augmente un peu la saturation pour le faire "popper"
                            material.diffuse = color * 1.1; 
                        }
                        
                        material.alpha = 1.0;
                    }
                `
            });
            cesiumViewer.scene.primitives.add(google3DTiles);
        }

        // Ajout du contour néon jaune (Juste le filaire, pas de volume opaque)
        addNeonOutline();


        // =========================================================
        // B. AZURE MAPS (2D)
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
            
            // 1. DESSINER LE BATIMENT EN JAUNE (Outline)
            // On ajoute le polygone
            azureDataSource.add(new atlas.data.Feature(new atlas.data.Polygon([BUILDING_COORDS])));

            // On crée un calque de LIGNE pour faire le contour
            const lineLayer = new atlas.layer.LineLayer(azureDataSource, null, {
                strokeColor: '#E8AA24',
                strokeWidth: 4,
                join: 'round' // Coins arrondis
            });
            
            // On crée un calque de REMPLISSAGE (optionnel, très transparent)
            const polygonLayer = new atlas.layer.PolygonLayer(azureDataSource, null, {
                fillColor: '#E8AA24',
                fillOpacity: 0.2
            });

            // On ajoute les layers (Remplissage en dessous, Ligne au dessus)
            azureMap.layers.add([polygonLayer, lineLayer]);


            // 2. GESTION DES POIS
            const symbolLayer = new atlas.layer.SymbolLayer(azureDataSource, null, {
                iconOptions: { image: ['get', 'iconName'], size: 0.5, anchor: 'bottom', allowOverlap: true }
            });
            azureMap.layers.add(symbolLayer);

            azureMap.events.add('click', symbolLayer, function (e) {
                if (e.shapes && e.shapes.length > 0) showInfoCard(e.shapes[0].getProperties());
            });

            window.fullPoisData = poisData; 
            loadAzureIcons(['restaurant', 'park', 'sport', 'hotel', 'shop', 'station']);
        });


        // =========================================================
        // LANCEMENT
        // =========================================================
        setupInteractions();
        resetView(); 

    } catch (e) {
        console.error("ERREUR INIT:", e);
    }
}


// --- FONCTIONS CESIUM ---

function addNeonOutline() {
    // On convertit les coordonnées [lng, lat] en format Cesium
    const positions = Cesium.Cartesian3.fromDegreesArray(BUILDING_COORDS.flat());
    
    // Juste un contour brillant qui suit le sol
    cesiumViewer.entities.add({
        corridor: {
            positions: positions,
            width: 2, // Fine ligne
            material: Cesium.Color.fromCssColorString('#E8AA24'),
            height: 0, 
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND // Colle au terrain 3D
        }
    });
}

// --- GESTION DES VUES ---

window.resetView = function() {
    document.getElementById('infoCard').classList.remove('visible');
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    toggleMapEngine('3D');

    // FIX CAMERA SOUS LE SOL :
    // 1. On vise CENTER_CARTESIAN_HIGH (qui est à 40m de haut)
    // 2. On utilise 'flyToBoundingSphere' qui est plus robuste que flyTo
    const target = new Cesium.BoundingSphere(CENTER_CARTESIAN_HIGH, 50); // Sphère cible de 50m

    // REGLAGES CINEMATIQUES
    const range = 250.0;
    const pitch = Cesium.Math.toRadians(-20.0); // Vue légèrement plongeante standard

    cesiumViewer.camera.flyToBoundingSphere(target, {
        offset: new Cesium.HeadingPitchRange(0, pitch, range),
        duration: 2.0,
        complete: () => {
            // Une fois arrivé, on verrouille le "LookAt" sur ce point haut
            cesiumViewer.camera.lookAt(CENTER_CARTESIAN_HIGH, new Cesium.HeadingPitchRange(0, pitch, range));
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
        // On nettoie tout SAUF le batiment (qui est la première shape ajoutée)
        // Astuce : on supprime les points, on garde le polygone
        const allShapes = azureDataSource.getShapes();
        const buildingShape = allShapes.find(s => s.getType() === 'Polygon'); // On sauve le batiment
        
        azureDataSource.clear();
        if(buildingShape) azureDataSource.add(buildingShape); // On remet le batiment

        const filtered = window.fullPoisData.filter(p => p.type === cat);
        const points = filtered.map(p => {
            return new atlas.Shape(new atlas.data.Point(p.coords), null, { ...p, iconName: p.type });
        });
        azureDataSource.add(points);

        azureMap.setCamera({ center: [TARGET_LNG, TARGET_LAT], zoom: 17, duration: 1000, pitch: 0 });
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

// --- UTILITAIRES ---

function loadAzureIcons(types) {
    types.forEach(type => {
        azureMap.imageSprite.add(type, generatePremiumIcon(type, getIconColor(type))); 
    });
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
function setupInteractions() {
    const handler = new Cesium.ScreenSpaceEventHandler(cesiumViewer.scene.canvas);
    handler.setInputAction(() => stopRotation(), Cesium.ScreenSpaceEventType.LEFT_DOWN);
}
function startRotation() { if(!isRotating) return; cesiumViewer.clock.onTick.addEventListener(rotateCamera); }
function stopRotation() { isRotating = false; cesiumViewer.clock.onTick.removeEventListener(rotateCamera); cesiumViewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY); }
function rotateCamera() { if(isRotating) cesiumViewer.camera.rotateRight(0.001); } // Rotation lente

function showInfoCard(p) {
    document.getElementById('infoCard').classList.add('visible');
    document.getElementById('cardTitle').innerText = p.name;
    document.getElementById('cardTime').innerText = p.time || "5 min";
    document.getElementById('cardDesc').innerText = p.desc || "";
    document.getElementById('cardType').innerText = p.type;
}

initApp();
