import { SECURE_CONFIG } from './secure_config.js';

let decryptedToken = null;
let currentPois = [];
let currentSha = null; // null si le fichier n'existe pas encore

// --- INITIALISATION ---
document.addEventListener('DOMContentLoaded', () => {
    console.log("🔒 Admin chargé.");
    
    document.getElementById('loginBtn').addEventListener('click', attemptLogin);
    document.getElementById('addBtn').addEventListener('click', addPoi);
    
    // Touche Entrée pour valider le mot de passe
    document.getElementById('passwordInput').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') attemptLogin();
    });
});

// --- 1. LOGIN ---
async function attemptLogin() {
    const email = document.getElementById('emailInput').value.trim();
    const pass = document.getElementById('passwordInput').value.trim();
    const errorBox = document.getElementById('loginError');
    const loginBtn = document.getElementById('loginBtn');

    errorBox.style.display = 'none';
    loginBtn.innerText = "Connexion...";

    if (!SECURE_CONFIG.allowedEmails.includes(email)) {
        showError("Email non autorisé.");
        loginBtn.innerText = "Déverrouiller";
        return;
    }

    try {
        await new Promise(r => setTimeout(r, 300)); // Petit délai UX

        // Déchiffrement
        const bytes = CryptoJS.AES.decrypt(SECURE_CONFIG.encryptedToken, pass);
        const originalToken = bytes.toString(CryptoJS.enc.Utf8);

        if (!originalToken || !originalToken.startsWith("github_pat_")) {
            throw new Error("Mot de passe incorrect");
        }

        decryptedToken = originalToken;
        console.log("🔓 Token valide.");
        
        // Interface
        document.getElementById('userDisplay').innerText = email;
        document.getElementById('loginOverlay').style.display = 'none';
        document.getElementById('dashboard').style.display = 'block';
        
        loadFromGitHub();

    } catch (e) {
        console.error(e);
        showError("Mot de passe incorrect.");
        loginBtn.innerText = "Déverrouiller";
    }
}

// --- 2. LOAD (CORRIGÉ POUR GÉRER L'ABSENCE DE FICHIER) ---
async function loadFromGitHub() {
    const listContainer = document.getElementById('poiList');
    listContainer.innerHTML = '<li class="poi-item" style="justify-content:center; color:#aaa;">Chargement GitHub...</li>';

    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

    try {
        const response = await fetch(url, {
            headers: {
                'Authorization': `Bearer ${decryptedToken}`,
                'Accept': 'application/vnd.github.v3+json'
            }
        });

        // CAS SPÉCIAL : Si le fichier n'existe pas (404), on commence avec une liste vide
        if (response.status === 404) {
            console.warn("⚠️ Fichier pois.json inexistant. Création d'une nouvelle liste.");
            currentPois = [];
            currentSha = null; // Important : pas de SHA car nouveau fichier
            renderList();
            return;
        }

        if (!response.ok) throw new Error(`Erreur GitHub (${response.status})`);

        const data = await response.json();
        currentSha = data.sha;
        
        const content = decodeURIComponent(escape(window.atob(data.content)));
        currentPois = JSON.parse(content);

        renderList();

    } catch (e) {
        console.error(e);
        listContainer.innerHTML = `<li class="poi-item" style="color:#ff6b6b; justify-content:center;">${e.message}</li>`;
    }
}

// --- 3. UI RENDER ---
function renderList() {
    const list = document.getElementById('poiList');
    document.getElementById('poiCount').innerText = currentPois.length;
    list.innerHTML = '';

    if (currentPois.length === 0) {
        list.innerHTML = '<li class="poi-item" style="justify-content:center; opacity:0.5;">Aucun lieu. Ajoutez-en un !</li>';
        return;
    }

    [...currentPois].reverse().forEach((poi, index) => {
        const realIndex = currentPois.length - 1 - index;
        const li = document.createElement('li');
        li.className = 'poi-item';
        
        let icon = '📍';
        if(poi.type === 'restaurant') icon = '🍴';
        if(poi.type === 'hotel') icon = '🛏️';
        if(poi.type === 'shop') icon = '🛍️';
        if(poi.type === 'park') icon = '🌳';
        if(poi.type === 'sport') icon = '🏋️';
        if(poi.type === 'station') icon = '🚆';

        li.innerHTML = `
            <div class="poi-details">
                <strong><span style="margin-right:10px;">${icon}</span> ${poi.name}</strong>
                <span class="poi-type">${poi.type}</span>
                <div style="font-size:0.85em; color:#aaa; margin-top:5px;">
                    Coordonnées : ${poi.coords[1].toFixed(4)}, ${poi.coords[0].toFixed(4)}
                </div>
            </div>
            <button class="btn-delete" onclick="window.deletePoi(${realIndex})">
                <i class="fas fa-trash-alt"></i>
            </button>
        `;
        list.appendChild(li);
    });
}

// --- 4. AJOUTER ---
window.addPoi = function() {
    const name = document.getElementById('pName').value;
    const type = document.getElementById('pType').value;
    const lat = parseFloat(document.getElementById('pLat').value);
    const lng = parseFloat(document.getElementById('pLng').value);
    const img = document.getElementById('pImg').value;
    const desc = document.getElementById('pDesc').value;
    const time = document.getElementById('pTime').value;

    if (!name || isNaN(lat) || isNaN(lng)) {
        alert("Nom, Latitude et Longitude sont obligatoires !");
        return;
    }

    // Ajout local
    currentPois.push({ 
        name, type, 
        coords: [lng, lat], // GeoJSON Standard [Lon, Lat]
        img, desc, time 
    });
    
    renderList();
    saveToGitHub(`Ajout : ${name}`);
    
    // Reset Form
    document.getElementById('pName').value = '';
    document.getElementById('pDesc').value = '';
};

// --- 5. SUPPRIMER ---
window.deletePoi = function(index) {
    const deletedName = currentPois[index].name;
    if(confirm(`Supprimer "${deletedName}" ?`)) {
        currentPois.splice(index, 1);
        renderList();
        saveToGitHub(`Suppression : ${deletedName}`);
    }
};

// --- 6. SAUVEGARDE (CORRIGÉE POUR CRÉATION) ---
async function saveToGitHub(message) {
    const btn = document.getElementById('addBtn');
    const oldText = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Sauvegarde...';
    btn.disabled = true;

    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

    const contentStr = JSON.stringify(currentPois, null, 2);
    const contentBase64 = window.btoa(unescape(encodeURIComponent(contentStr)));

    const body = {
        message: message,
        content: contentBase64
    };

    // Si le fichier existait déjà, on doit fournir son SHA pour le mettre à jour
    // Si currentSha est null, GitHub comprendra qu'il faut CRÉER le fichier
    if (currentSha) {
        body.sha = currentSha;
    }

    try {
        const response = await fetch(url, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${decryptedToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body)
        });

        if (!response.ok) throw new Error("Erreur écriture GitHub");

        const data = await response.json();
        currentSha = data.content.sha; // Mise à jour du SHA
        
        alert("✅ Sauvegardé sur GitHub ! Le site sera à jour dans 2 minutes.");

    } catch (e) {
        console.error(e);
        alert("Erreur de sauvegarde : " + e.message);
    } finally {
        btn.innerHTML = oldText;
        btn.disabled = false;
    }
}

function showError(msg) {
    const box = document.getElementById('loginError');
    box.innerText = msg;
    box.style.display = 'block';
}
