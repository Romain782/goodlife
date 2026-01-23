import { CONFIG } from './config.js';

let map, datasource, markers = [], animationFrame;
let isRotating = true;

// Fonction principale d'initialisation
async function initApp() {
    try {
        // 1. Charger les données en parallèle (Performance)
        const [buildingData, poisData] = await Promise.all([
            fetch('./data/building.json').then(res => res.json()),
            fetch('./data/pois.json').then(res => res.json())
        ]);

        // 2. Initialiser la Map
        initMap(buildingData, poisData);

    } catch (error) {
        console.error("Erreur de chargement des données:", error);
    }
}

function initMap(buildingFeatures, poiList) {
    map = new atlas.Map('myMap', {
        center: CONFIG.center,
        zoom: CONFIG.zoomDefault,
        pitch: CONFIG.pitchDefault,
        view: 'Auto',
        style: 'satellite_road_labels',
        authOptions: {
            authType: 'subscriptionKey',
            subscriptionKey: CONFIG.azureMapsKey
        }
    });

    map.events.add('ready', function () {
        // Ajouter le bâtiment
        datasource = new atlas.source.DataSource();
        map.sources.add(datasource);
        datasource.add(buildingFeatures);

        // Styles Néon
        map.layers.add(new atlas.layer.LineLayer(datasource, null, {
            strokeColor: '#FFC107', strokeWidth: 6, blur: 0.5
        }));
        map.layers.add(new atlas.layer.LineLayer(datasource, null, {
            strokeColor: '#FFFFFF', strokeWidth: 2
        }));

        // Créer les POIs
        createHtmlMarkers(poiList);

        // Lancer rotation
        animateMap();
    });

    // Interactions utilisateur (Stop rotation)
    map.events.add('mousedown', stopAnimation);
    map.events.add('touchstart', stopAnimation);
}

// ... (Garder ici les fonctions animateMap, stopAnimation, createHtmlMarkers, filterCategory du code précédent)
// NOTE : Il faut exposer les fonctions utilisées par le HTML (onclick) à l'objet window
window.resetView = resetView;
window.filterCategory = filterCategory;

// Lancer l'app
initApp();
