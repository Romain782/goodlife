import { CONFIG } from './config.js';

let map, datasource, markers = [], animationFrame;
let isRotating = true;

// --- 1. INITIALISATION DE L'APPLICATION ---
async function initApp() {
    try {
        // Chargement parallèle des données (plus rapide)
        const [buildingData, poisData] = await Promise.all([
            fetch('./data/building.json').then(res => res.json()),
            fetch('./data/pois.json').then(res => res.json())
        ]);

        // Une fois les données reçues, on lance la carte
        initMap(buildingData, poisData);

    } catch (error) {
        console.error("Erreur critique de chargement des données:", error);
        alert("Impossible de charger les données de la carte.");
    }
}

// --- 2. CONFIGURATION DE LA CARTE ---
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
        // Création de la source de données
        datasource = new atlas.source.DataSource();
        map.sources.add(datasource);
        
        // Ajout du bâtiment (GeoJSON)
        datasource.add(buildingFeatures);

        // Layer 1 : Contour Jaune "Goodlife"
        map.layers.add(new atlas.layer.LineLayer(datasource, null, {
            strokeColor: '#E8AA24', 
            strokeWidth: 6,
            blur: 0.5
        }));
        
        // Layer 2 : Brillance blanche (Effet Néon)
        map.layers.add(new atlas.layer.LineLayer(datasource, null, {
            strokeColor: '#FFFFFF', 
            strokeWidth: 2
        }));

        // Création des marqueurs POI
        createHtmlMarkers(poiList);

        // Lancer l'animation de rotation
        animateMap();
    });

    // Arrêter l'animation dès que l'utilisateur touche la carte
    map.events.add('mousedown', stopAnimation);
    map.events.add('touchstart', stopAnimation);
}

// --- 3. FONCTIONS D'ANIMATION ---
function animateMap() {
    if (!isRotating) return;
    const bearing = map.getCamera().bearing;
    map.setCamera({
        bearing: (bearing + 0.1) % 360, // Rotation douce
        pitch: CONFIG.pitchDefault
    });
    animationFrame = requestAnimationFrame(animateMap);
}

function stopAnimation() {
    isRotating = false;
    if (animationFrame) cancelAnimationFrame(animationFrame);
}

// --- 4. GESTION DE LA VUE ET DES FILTRES ---
function resetView() {
    // Masquer la fiche info
    const card = document.getElementById('infoCard');
    if(card) card.classList.remove('visible');
    
    // Réinitialiser les boutons
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));

    // Remettre tous les marqueurs si besoin (optionnel selon le comportement voulu)
    // Ici on vide tout pour revenir au mode cinématique propre
    map.markers.clear();
    createHtmlMarkers(markers.map(m => m.properties)); // On recrée tout ou on affiche tout

    // Caméra mode "Cinéma"
    map.setCamera({
        center: CONFIG.center,
        zoom: CONFIG.zoomDefault,
        pitch: CONFIG.pitchDefault,
        duration: 2000
    });
    
    // Relancer la rotation après la transition
    setTimeout(() => {
        isRotating = true;
        animateMap();
    }, 2100);
}

function filterCategory(category) {
    stopAnimation();
    
    // Cacher la card info si ouverte
    const card = document.getElementById('infoCard');
    if(card) card.classList.remove('visible');
    
    // Gestion active des boutons
    document.querySelectorAll('.dock-btn').forEach(b => b.classList.remove('active'));
    // On retrouve le bouton cliqué via l'event (trick pour le onclick inline)
    const btn = event.currentTarget; 
    if(btn) btn.classList.add('active');

    // Filtrer les marqueurs
    map.markers.clear();
    
    // "markers" contient tous les objets HTMLMarker créés au début.
    // Mais attention : dans cette version modulaire, il faut qu'on ait gardé la liste quelque part.
    // L'astuce ici est de régénérer ou de filtrer une liste globale.
    // Pour faire simple, on va recréer les markers filtrés depuis la source si on l'a, 
    // ou mieux : on stocke les données POI globalement.
    
    // Correction pour la fiabilité : On filtre sur les markers déjà générés stockés dans le tableau `markers`
    const filtered = markers.filter(m => m.properties.type === category);
    filtered.forEach(m => map.markers.add(m));

    // Vue du dessus (Top Down) pour mieux voir les POI
    map.setCamera({
        center: CONFIG.center,
        zoom: 15.5,
        pitch: 30,
        bearing: 0,
        duration: 1000
    });
}

// --- 5. GESTION DES MARQUEURS ---
function createHtmlMarkers(poiList) {
    // On vide la liste globale pour éviter les doublons si rappelée
    markers = [];

    poiList.forEach(poi => {
        const markerContent = document.createElement('div');
        markerContent.className = 'custom-marker';
        
        let iconClass = "fa-map-marker-alt";
        if(poi.type === 'restaurant') iconClass = "fa-utensils";
        if(poi.type === 'hotel') iconClass = "fa-bed";
        if(poi.type === 'shop') iconClass = "fa-shopping-basket";
        if(poi.type === 'park') iconClass = "fa-tree";
        
        markerContent.innerHTML = `<i class="fas ${iconClass}"></i>`;

        const marker = new atlas.HtmlMarker({
            htmlContent: markerContent,
            position: poi.coords,
            pixelOffset: [0, -20]
        });

        // On attache les données au marker pour pouvoir les lire au clic
        marker.properties = poi;

        markerContent.addEventListener('click', () => {
            showInfoCard(poi);
        });

        markers.push(marker);
        // Note: On n'ajoute pas forcément tout de suite à la map (map.markers.add(marker))
        // Si on veut qu'ils soient visibles dès le début :
        // map.markers.add(marker); 
        // Si on veut qu'ils soient cachés au début (mode cinématique) : ne rien faire.
        // D'après votre demande initiale ("on clique pour avoir la liste"), cachons-les au début ou montrons-les ?
        // Option choisie : On les cache au début pour la vue "propre" du bâtiment, ils apparaitront au filtre.
    });
}

function showInfoCard(poi) {
    const card = document.getElementById('infoCard');
    if(!card) return;

    document.getElementById('cardTitle').innerText = poi.name;
    document.getElementById('cardTime').innerText = poi.time;
    document.getElementById('cardImg').style.backgroundImage = `url(${poi.img})`;
    
    // Mise à jour du type (traduction simple)
    const types = { 'restaurant': 'Restaurant', 'hotel': 'Hôtel', 'shop': 'Commerce', 'park': 'Espace Vert' };
    document.getElementById('cardType').innerText = types[poi.type] || 'Lieu';

    card.classList.add('visible');
}

// --- 6. EXPOSITION GLOBALE (IMPORTANT) ---
// C'est ça qui manquait et causait l'erreur !
// Comme on est dans un module, ces fonctions ne sont pas visibles par le HTML (onclick="...") par défaut.
window.resetView = resetView;
window.filterCategory = filterCategory;

// Lancement
initApp();
