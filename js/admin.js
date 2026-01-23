import { SECURE_CONFIG } from './secure_config.js';

let decryptedToken = null;
let currentPois = [];
let currentSha = ""; // Indispensable pour GitHub

// --- 1. FONCTION DE LOGIN ---
window.attemptLogin = async function() {
    const email = document.getElementById('emailInput').value.trim();
    const pass = document.getElementById('passwordInput').value.trim();
    const errorBox = document.getElementById('loginError');
    const loginBtn = document.getElementById('loginBtn');

    // A. Vérification Email (Allowlist)
    if (!SECURE_CONFIG.allowedEmails.includes(email)) {
        errorBox.innerText = "Adresse email non autorisée.";
        errorBox.style.display = 'block';
        return;
    }

    // B. Tentative de Déchiffrement du Token
    try {
        loginBtn.innerText = "Vérification...";
        
        // On essaie de déchiffrer avec le mot de passe fourni
        const bytes = CryptoJS.AES.decrypt(SECURE_CONFIG.encryptedToken, pass);
        const originalToken = bytes.toString(CryptoJS.enc.Utf8);

        // Si le mot de passe est faux, le résultat sera vide ou corrompu
        if (!originalToken || !originalToken.startsWith("github_pat_")) {
            throw new Error("Mot de passe incorrect");
        }

        // C'est Gagné !
        decryptedToken = originalToken;
        document.getElementById('userDisplay').innerText = email;
        document.getElementById('loginOverlay').style.display = 'none';
        document.getElementById('dashboard').style.display = 'block';
        
        // On charge les données
        loadFromGitHub();

    } catch (e) {
        console.error(e);
        errorBox.innerText = "Mot de passe incorrect ou Token corrompu.";
        errorBox.style.display = 'block';
        loginBtn.innerText = "Déverrouiller";
    }
};

// --- 2. GESTION GITHUB ---
async function loadFromGitHub() {
    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

    try {
        const response = await fetch(url, {
            headers: {
                'Authorization': `Bearer ${decryptedToken}`,
                'Accept': 'application/vnd.github.v3+json'
            }
        });

        if (!response.ok) throw new Error("Erreur GitHub: " + response.statusText);

        const data = await response.json();
        currentSha = data.sha;
        
        // Décodage Base64 propre (compatible accents)
        const content = decodeURIComponent(escape(window.atob(data.content)));
        currentPois = JSON.parse(content);

        renderList();

    } catch (e) {
        alert("Erreur de chargement: " + e.message);
    }
}

async function saveToGitHub(message) {
    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

    // Encodage
    const contentStr = JSON.stringify(currentPois, null, 2);
    const contentBase64 = window.btoa(unescape(encodeURIComponent(contentStr)));

    const body = {
        message: message,
        content: contentBase64,
        sha: currentSha
    };

    const btn = document.querySelector('.btn-add');
    const oldText = btn.innerHTML;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Envoi vers GitHub...`;
    btn.disabled = true;

    try {
        const response = await fetch(url, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${decryptedToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body)
        });

        if (!response.ok) throw new Error("Echec sauvegarde");

        const data = await response.json();
        currentSha = data.content.sha; // Mise à jour du SHA
        
        alert("✅ Succès ! Les modifications sont en ligne (attendez 1-2 min le déploiement).");
        
        // Reset inputs
        document.getElementById('pName').value = '';
        document.getElementById('pImg').value = '';
        document.getElementById('pDesc').value = '';
        document.getElementById('pTime').value = '';

    } catch (e) {
        alert("Erreur: " + e.message);
    } finally {
        btn.innerHTML = oldText;
        btn.disabled = false;
    }
}

// --- 3. UI LOGIC ---
function renderList() {
    const list = document.getElementById('poiList');
    document.getElementById('count').innerText = currentPois.length;
    list.innerHTML = '';

    [...currentPois].reverse().forEach((poi, index) => {
        const realIndex = currentPois.length - 1 - index;
        const li = document.createElement('li');
        li.className = 'poi-item';
        
        // Icone selon le type
        let icon = '📍';
        if(poi.type === 'restaurant') icon = '🍴';
        if(poi.type === 'sport') icon = '🏋️';

        li.innerHTML = `
            <div>
                <span style="font-size:1.2em; margin-right:10px;">${icon}</span>
                <strong>${poi.name}</strong> 
                <span class="tag">${poi.type}</span>
            </div>
            <button class="btn-delete" onclick="deletePoi(${realIndex})"><i class="fas fa-trash"></i></button>
        `;
        list.appendChild(li);
    });
}

window.addPoi = function() {
    const name = document.getElementById('pName').value;
    const type = document.getElementById('pType').value;
    const lat = parseFloat(document.getElementById('pLat').value);
    const lng = parseFloat(document.getElementById('pLng').value);
    const img = document.getElementById('pImg').value;
    const desc = document.getElementById('pDesc').value;
    const time = document.getElementById('pTime').value;

    if (!name || isNaN(lat) || isNaN(lng)) {
        alert("Nom et Coordonnées obligatoires !");
        return;
    }

    currentPois.push({ name, type, coords: [lng, lat], img, desc, time });
    renderList();
    saveToGitHub(`Ajout de : ${name}`);
};

window.deletePoi = function(index) {
    if(confirm("Supprimer définitivement ?")) {
        const deleted = currentPois[index].name;
        currentPois.splice(index, 1);
        renderList();
        saveToGitHub(`Suppression de : ${deleted}`);
    }
};
