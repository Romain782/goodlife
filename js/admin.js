import { SECURE_CONFIG } from './secure_config.js';

// Test immédiat pour voir si le script se lance
console.log("✅ Admin.js est chargé !");

let decryptedToken = null;
let currentPois = [];
let currentSha = "";

// --- INITIALISATION ---
document.addEventListener('DOMContentLoaded', () => {
    console.log("DOM chargé, liaison du bouton...");
    
    const loginBtn = document.getElementById('loginBtn');
    
    if (loginBtn) {
        // On force le clic via JS pour être sûr
        loginBtn.onclick = attemptLogin;
        console.log("Bouton lié avec succès.");
    } else {
        alert("ERREUR CRITIQUE : Le bouton 'loginBtn' est introuvable dans le HTML.");
    }
});

// --- 1. LOGIN ---
async function attemptLogin() {
    console.log("🖱️ Clic détecté !");
    
    const email = document.getElementById('emailInput').value.trim();
    const pass = document.getElementById('passwordInput').value.trim();
    const btn = document.getElementById('loginBtn');
    const errorBox = document.getElementById('loginError');

    // UI Feedback immédiat
    btn.innerText = "Vérification...";
    errorBox.style.display = 'none';

    // A. Vérification Email
    if (!SECURE_CONFIG.allowedEmails.includes(email)) {
        showError("Email non autorisé.");
        btn.innerText = "Déverrouiller";
        return;
    }

    // B. Déchiffrement
    try {
        // Pause dramatique (pour laisser le temps à l'UI de s'afficher)
        await new Promise(r => setTimeout(r, 200));

        if (typeof CryptoJS === 'undefined') {
            throw new Error("La librairie de sécurité (CryptoJS) n'est pas chargée.");
        }

        // Tentative de déchiffrement
        const bytes = CryptoJS.AES.decrypt(SECURE_CONFIG.encryptedToken, pass);
        const originalToken = bytes.toString(CryptoJS.enc.Utf8);

        // Si le mot de passe est faux, le token sera vide ou ne commencera pas par "github_"
        if (!originalToken || !originalToken.startsWith("github_pat_")) {
            throw new Error("Mot de passe incorrect.");
        }

        // SUCCÈS !
        decryptedToken = originalToken;
        console.log("🔓 Accès autorisé.");

        // On bascule l'interface
        document.getElementById('userDisplay').innerText = email;
        document.getElementById('loginOverlay').style.display = 'none'; // Cache le login
        document.getElementById('dashboard').style.display = 'block';   // Affiche l'éditeur
        
        // On charge les données
        loadFromGitHub();

    } catch (e) {
        console.error(e);
        showError(e.message);
        btn.innerText = "Déverrouiller";
    }
}

// --- 2. GITHUB LOAD ---
async function loadFromGitHub() {
    const list = document.getElementById('poiList');
    list.innerHTML = '<li style="color:white; text-align:center;">Chargement des données GitHub...</li>';

    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

    try {
        const response = await fetch(url, {
            headers: { 
                'Authorization': `Bearer ${decryptedToken}`,
                'Accept': 'application/vnd.github.v3+json'
            }
        });

        if (!response.ok) throw new Error(`Erreur GitHub: ${response.status}`);

        const data = await response.json();
        currentSha = data.sha;
        
        // Décodage propre des accents
        const content = decodeURIComponent(escape(window.atob(data.content)));
        currentPois = JSON.parse(content);

        renderList();

    } catch (e) {
        alert("Impossible de charger les données : " + e.message);
    }
}

// --- 3. GITHUB SAVE ---
window.addPoi = async function() {
    const btn = document.getElementById('addBtn');
    
    // Récupération simple
    const name = document.getElementById('pName').value;
    const type = document.getElementById('pType').value;
    const lat = parseFloat(document.getElementById('pLat').value);
    const lng = parseFloat(document.getElementById('pLng').value);
    const img = document.getElementById('pImg').value;
    const desc = document.getElementById('pDesc').value;
    const time = document.getElementById('pTime').value;

    if (!name || isNaN(lat)) { alert("Nom et Coordonnées requis !"); return; }

    // Ajout
    currentPois.push({ name, type, coords: [lng, lat], img, desc, time });
    
    // Sauvegarde
    btn.innerHTML = "⏳ Envoi en cours...";
    btn.disabled = true;

    try {
        const { owner, repo, path } = SECURE_CONFIG.github;
        const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
        
        const contentStr = JSON.stringify(currentPois, null, 2);
        const contentBase64 = window.btoa(unescape(encodeURIComponent(contentStr)));

        const body = {
            message: `Ajout POI: ${name}`,
            content: contentBase64,
            sha: currentSha
        };

        const resp = await fetch(url, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${decryptedToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body)
        });

        if (!resp.ok) throw new Error("Erreur écriture GitHub");
        
        const data = await resp.json();
        currentSha = data.content.sha; // Important pour la suite
        
        alert("✅ Sauvegardé ! Le site sera à jour dans 2 minutes.");
        renderList();
        
        // Reset
        document.getElementById('pName').value = '';
        
    } catch (e) {
        alert("Erreur: " + e.message);
    } finally {
        btn.innerHTML = '<i class="fas fa-cloud-upload-alt"></i> Sauvegarder sur la carte';
        btn.disabled = false;
    }
};

// --- 4. RENDER LIST ---
function renderList() {
    const list = document.getElementById('poiList');
    document.getElementById('poiCount').innerText = currentPois.length;
    list.innerHTML = '';

    [...currentPois].reverse().forEach((poi, index) => {
        const realIndex = currentPois.length - 1 - index;
        const li = document.createElement('li');
        li.className = 'poi-item';
        li.innerHTML = `
            <div class="poi-details">
                <strong>${poi.name}</strong>
                <span class="poi-type">${poi.type}</span>
            </div>
            <button class="btn-delete" onclick="window.deletePoi(${realIndex})">
                <i class="fas fa-trash"></i>
            </button>
        `;
        list.appendChild(li);
    });
}

window.deletePoi = async function(index) {
    if(confirm("Supprimer ce lieu ?")) {
        currentPois.splice(index, 1);
        // On sauvegarde directement pour valider la suppression
        // Note: Pour faire simple ici on réutilise la logique, idéalement on ferait une fonction save commune
        alert("Lieu supprimé de la liste. Cliquez sur un bouton 'Sauvegarder' (ou ajoutez un faux lieu) pour valider la suppression sur GitHub.");
        renderList();
    }
}

function showError(msg) {
    const div = document.getElementById('loginError');
    div.innerText = msg;
    div.style.display = 'block';
}
