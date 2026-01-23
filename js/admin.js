import { SECURE_CONFIG } from './secure_config.js';

// Variables d'état
let decryptedToken = null;
let currentPois = [];
let currentSha = ""; // Indispensable pour dire à GitHub "je modifie la dernière version"

// --- INITIALISATION ---
document.addEventListener('DOMContentLoaded', () => {
    console.log("🔒 Admin chargé. En attente de login...");
    
    // On attache les événements aux boutons
    document.getElementById('loginBtn').addEventListener('click', attemptLogin);
    document.getElementById('addBtn').addEventListener('click', addPoi);
    
    // Permettre la validation avec "Entrée" dans les champs login
    document.getElementById('passwordInput').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') attemptLogin();
    });
});

// --- 1. FONCTION DE LOGIN (Déchiffrement) ---
async function attemptLogin() {
    const email = document.getElementById('emailInput').value.trim();
    const pass = document.getElementById('passwordInput').value.trim();
    const errorBox = document.getElementById('loginError');
    const loginBtn = document.getElementById('loginBtn');

    // Reset UI
    errorBox.style.display = 'none';
    loginBtn.innerText = "Vérification...";
    loginBtn.disabled = true;

    // A. Vérification Email
    if (!SECURE_CONFIG.allowedEmails.includes(email)) {
        showError("Cette adresse email n'est pas autorisée.");
        resetLoginBtn();
        return;
    }

    // B. Tentative de Déchiffrement
    try {
        // On attend un petit peu pour laisser le UI se rafraichir (UX)
        await new Promise(r => setTimeout(r, 500));

        // Déchiffrement AES
        const bytes = CryptoJS.AES.decrypt(SECURE_CONFIG.encryptedToken, pass);
        const originalToken = bytes.toString(CryptoJS.enc.Utf8);

        // C. Validation du Token
        // Un token GitHub commence toujours par "github_pat_" (pour les Fine-Grained)
        if (!originalToken || !originalToken.startsWith("github_pat_")) {
            throw new Error("Mot de passe incorrect");
        }

        // SUCCÈS !
        decryptedToken = originalToken;
        console.log("🔓 Token déverrouillé avec succès !");
        
        // Switch vers le Dashboard
        document.getElementById('userDisplay').innerText = email;
        document.getElementById('loginOverlay').style.opacity = '0';
        setTimeout(() => {
            document.getElementById('loginOverlay').style.display = 'none';
            document.getElementById('dashboard').style.display = 'block';
        }, 500);
        
        // Lancer le chargement des données
        loadFromGitHub();

    } catch (e) {
        console.error(e);
        showError("Mot de passe incorrect ou clé corrompue.");
        resetLoginBtn();
    }
}

// --- 2. LIRE LES DONNÉES DEPUIS GITHUB ---
async function loadFromGitHub() {
    const listContainer = document.getElementById('poiList');
    listContainer.innerHTML = '<li class="poi-item" style="justify-content:center;"><i class="fas fa-spinner fa-spin"></i> Chargement depuis GitHub...</li>';

    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

    try {
        const response = await fetch(url, {
            headers: {
                'Authorization': `Bearer ${decryptedToken}`,
                'Accept': 'application/vnd.github.v3+json'
            }
        });

        if (!response.ok) throw new Error(`Erreur GitHub (${response.status})`);

        const data = await response.json();
        currentSha = data.sha; // On garde le SHA précieusement
        
        // Décodage Base64 (Unicode Safe)
        const content = decodeURIComponent(escape(window.atob(data.content)));
        currentPois = JSON.parse(content);

        console.log(`✅ ${currentPois.length} lieux chargés.`);
        renderList();

    } catch (e) {
        console.error(e);
        listContainer.innerHTML = `<li class="poi-item" style="color:red; justify-content:center;">Erreur: ${e.message}</li>`;
    }
}

// --- 3. AFFICHER LA LISTE (RENDER) ---
function renderList() {
    const list = document.getElementById('poiList');
    document.getElementById('poiCount').innerText = currentPois.length;
    list.innerHTML = '';

    // On affiche à l'envers pour voir les derniers ajoutés en haut
    [...currentPois].reverse().forEach((poi, index) => {
        // Calcul de l'index réel dans le tableau original
        const realIndex = currentPois.length - 1 - index;
        
        const li = document.createElement('li');
        li.className = 'poi-item';
        
        // Icone selon catégorie
        let icon = '📍';
        if(poi.type === 'restaurant') icon = '🍴';
        if(poi.type === 'sport') icon = '🏋️';
        if(poi.type === 'shop') icon = '🛍️';
        if(poi.type === 'hotel') icon = '🛏️';
        if(poi.type === 'park') icon = '🌳';
        if(poi.type === 'station') icon = '🚆';

        li.innerHTML = `
            <div class="poi-details">
                <strong><span style="margin-right:10px;">${icon}</span> ${poi.name}</strong>
                <span class="poi-type">${poi.type}</span>
                <div style="font-size:0.85em; color:#aaa; margin-top:5px;">
                    <i class="fas fa-clock"></i> ${poi.time} &nbsp;|&nbsp; 
                    <i class="fas fa-align-left"></i> ${poi.desc ? poi.desc.substring(0, 40) + '...' : 'Pas de description'}
                </div>
            </div>
            <button class="btn-delete" title="Supprimer" onclick="window.deletePoi(${realIndex})">
                <i class="fas fa-trash-alt"></i>
            </button>
        `;
        list.appendChild(li);
    });
}

// --- 4. AJOUTER UN POI ---
async function addPoi() {
    // Récupération des champs
    const name = document.getElementById('pName').value;
    const type = document.getElementById('pType').value;
    const lat = parseFloat(document.getElementById('pLat').value);
    const lng = parseFloat(document.getElementById('pLng').value);
    const img = document.getElementById('pImg').value;
    const desc = document.getElementById('pDesc').value;
    const time = document.getElementById('pTime').value;

    // Validation
    if (!name || isNaN(lat) || isNaN(lng)) {
        alert("Erreur : Le Nom, la Latitude et la Longitude sont obligatoires.");
        return;
    }

    // Ajout local
    const newPoi = {
        name, type, 
        coords: [lng, lat], // GeoJSON order: [Longitude, Latitude]
        img, desc, time
    };

    currentPois.push(newPoi);
    
    // UI Update immédiat
    renderList();
    
    // Sauvegarde Cloud
    await saveToGitHub(`Ajout POI: ${name}`);
    
    // Reset Formulaire si succès
    document.getElementById('pName').value = '';
    document.getElementById('pLat').value = '';
    document.getElementById('pLng').value = '';
    document.getElementById('pImg').value = '';
    document.getElementById('pDesc').value = '';
    document.getElementById('pTime').value = '';
}

// --- 5. SUPPRIMER UN POI (Exposé à window) ---
window.deletePoi = async function(index) {
    const poiName = currentPois[index].name;
    if(confirm(`Voulez-vous vraiment supprimer "${poiName}" ?`)) {
        currentPois.splice(index, 1);
        renderList();
        await saveToGitHub(`Suppression POI: ${poiName}`);
    }
};

// --- 6. SAUVEGARDE VERS GITHUB (COMMIT) ---
async function saveToGitHub(message) {
    const btn = document.getElementById('addBtn');
    const originalText = btn.innerHTML;
    
    try {
        btn.disabled = true;
        btn.innerHTML = `<i class="fas fa-circle-notch fa-spin"></i> Synchronisation GitHub...`;

        const { owner, repo, path } = SECURE_CONFIG.github;
        const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

        // Conversion JSON -> String -> Base64 (Unicode Safe)
        const jsonStr = JSON.stringify(currentPois, null, 2);
        const contentBase64 = window.btoa(unescape(encodeURIComponent(jsonStr)));

        const body = {
            message: message,
            content: contentBase64,
            sha: currentSha // Obligatoire !
        };

        const response = await fetch(url, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${decryptedToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body)
        });

        if (!response.ok) throw new Error("Echec de l'écriture sur GitHub");

        const data = await response.json();
        currentSha = data.content.sha; // Mise à jour du SHA pour le prochain commit
        
        alert("✅ Modifications enregistrées ! Le site sera à jour dans 1 à 2 minutes.");

    } catch (e) {
        console.error(e);
        alert("❌ Erreur de sauvegarde : " + e.message);
        // En cas d'erreur, on recharge pour éviter les conflits
        loadFromGitHub();
    } finally {
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
}

// Helpers UI
function showError(msg) {
    const box = document.getElementById('loginError');
    box.innerText = msg;
    box.style.display = 'block';
}
function resetLoginBtn() {
    const btn = document.getElementById('loginBtn');
    btn.innerText = "Déverrouiller";
    btn.disabled = false;
}
