import { SECURE_CONFIG } from './secure_config.js';

let decryptedToken = null;
let currentData = []; // Contient TOUT (POIs + Info)
let currentSha = null;

// --- INITIALISATION ---
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('loginBtn').addEventListener('click', attemptLogin);
    document.getElementById('addPoiBtn').addEventListener('click', addPoi);
    document.getElementById('saveInfoBtn').addEventListener('click', saveGlobalInfo);
});

// --- LOGIN (Inchangé) ---
async function attemptLogin() {
    const email = document.getElementById('emailInput').value.trim();
    const pass = document.getElementById('passwordInput').value.trim();
    // ... (Même logique de login que précédemment) ...
    
    // Pour gagner de la place ici, je reprends la logique de succès :
    try {
        if (!SECURE_CONFIG.allowedEmails.includes(email)) throw new Error("Email non autorisé");
        
        const bytes = CryptoJS.AES.decrypt(SECURE_CONFIG.encryptedToken, pass);
        const originalToken = bytes.toString(CryptoJS.enc.Utf8);
        if (!originalToken.startsWith("github_pat_")) throw new Error("Mdp incorrect");

        decryptedToken = originalToken;
        
        document.getElementById('loginOverlay').style.display = 'none';
        document.getElementById('dashboard').style.display = 'block';
        document.getElementById('userDisplay').innerText = email;
        
        loadFromGitHub();
    } catch(e) {
        alert(e.message);
    }
}

// --- LOAD DATA ---
async function loadFromGitHub() {
    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

    try {
        const response = await fetch(url, {
            headers: { 'Authorization': `Bearer ${decryptedToken}`, 'Accept': 'application/vnd.github.v3+json' }
        });
        
        if (response.status === 404) { currentData = []; currentSha = null; renderPois(); return; }
        
        const data = await response.json();
        currentSha = data.sha;
        const content = decodeURIComponent(escape(window.atob(data.content)));
        currentData = JSON.parse(content);

        // 1. Remplir la liste des POIs
        renderPois();

        // 2. Remplir l'éditeur "A Propos"
        const infoObj = currentData.find(i => i.type === 'global_info');
        if (infoObj) {
            document.getElementById('editor').innerHTML = infoObj.desc;
        }

    } catch (e) { alert("Erreur chargement: " + e.message); }
}

// --- RENDER POIS ---
function renderPois() {
    const list = document.getElementById('poiList');
    // On ne montre pas l'objet "global_info" dans la liste des lieux
    const poisOnly = currentData.filter(i => i.type !== 'global_info');
    
    document.getElementById('poiCount').innerText = poisOnly.length;
    list.innerHTML = '';

    [...poisOnly].reverse().forEach((poi) => {
        // On doit trouver l'index réel dans le tableau global pour la suppression
        const realIndex = currentData.indexOf(poi);
        
        const li = document.createElement('li');
        li.className = 'poi-item';
        
        // Affichage propre du type (ex: shop_bakery -> Boulangerie)
        let displayType = poi.type;
        if(displayType === 'shop_pharmacy') displayType = 'Pharmacie ⚕️';
        if(displayType === 'shop_bakery') displayType = 'Boulangerie 🥐';
        
        li.innerHTML = `
            <div><strong>${poi.name}</strong> <span style="font-size:0.8em; background:#333; padding:2px 5px; border-radius:4px;">${displayType}</span></div>
            <button class="btn-delete" onclick="window.deleteItem(${realIndex})"><i class="fas fa-trash"></i></button>
        `;
        list.appendChild(li);
    });
}

// --- AJOUT POI ---
window.addPoi = async function() {
    let type = document.getElementById('pType').value;
    
    // Si c'est un commerce, on regarde la sous-catégorie
    if (type === 'shop') {
        type = document.getElementById('pSubtype').value;
    }

    const newItem = {
        name: document.getElementById('pName').value,
        type: type, // Sera 'shop_bakery', 'restaurant', etc.
        coords: [
            parseFloat(document.getElementById('pLng').value),
            parseFloat(document.getElementById('pLat').value)
        ],
        img: document.getElementById('pImg').value,
        desc: document.getElementById('pDesc').value,
        time: document.getElementById('pTime').value
    };

    if(!newItem.name || isNaN(newItem.coords[0])) return alert("Nom et Coordonnées requis");

    currentData.push(newItem);
    renderPois();
    await saveToGitHub(`Ajout: ${newItem.name}`);
    
    // Reset basic fields
    document.getElementById('pName').value = '';
};

// --- SAUVEGARDE INFO SITE (RICH TEXT) ---
window.saveGlobalInfo = async function() {
    const htmlContent = document.getElementById('editor').innerHTML;
    
    // On cherche si l'objet existe déjà
    let infoIndex = currentData.findIndex(i => i.type === 'global_info');
    
    if (infoIndex >= 0) {
        // Mise à jour
        currentData[infoIndex].desc = htmlContent;
    } else {
        // Création
        currentData.push({
            type: 'global_info',
            name: 'Information Site',
            desc: htmlContent,
            coords: [0,0] // Dummy coords
        });
    }

    await saveToGitHub("Mise à jour Page A Propos");
};

// --- DELETE ---
window.deleteItem = async function(index) {
    if(confirm("Supprimer ?")) {
        currentData.splice(index, 1);
        renderPois();
        await saveToGitHub("Suppression element");
    }
};

// --- SAVE CORE ---
async function saveToGitHub(msg) {
    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    
    const contentBase64 = window.btoa(unescape(encodeURIComponent(JSON.stringify(currentData, null, 2))));
    
    const body = { message: msg, content: contentBase64, sha: currentSha };

    try {
        const r = await fetch(url, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${decryptedToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (!r.ok) throw new Error("Erreur save");
        const d = await r.json();
        currentSha = d.content.sha;
        alert("✅ Sauvegardé !");
    } catch(e) {
        alert("Erreur: " + e.message);
    }
}
