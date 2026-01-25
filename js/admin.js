import { SECURE_CONFIG } from './secure_config.js';

let decryptedToken = null;
let currentData = [];
let currentSha = null; // Important: null au début
let quillEditor = null; // Pour stocker l'instance de l'éditeur

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('loginBtn').addEventListener('click', attemptLogin);
    document.getElementById('addPoiBtn').addEventListener('click', addPoi);
    document.getElementById('saveInfoBtn').addEventListener('click', saveGlobalInfo);

    // Initialisation de Quill (Editeur Riche)
    quillEditor = new Quill('#quill-editor', {
        theme: 'snow',
        modules: {
            toolbar: [
                [{ 'header': [1, 2, 3, false] }],
                ['bold', 'italic', 'underline', 'strike'],
                [{ 'color': [] }, { 'background': [] }], // COULEURS !
                [{ 'list': 'ordered'}, { 'list': 'bullet' }],
                ['link', 'image'], // IMAGES !
                ['clean']
            ]
        }
    });
});

// --- LOGIN ---
async function attemptLogin() {
    const email = document.getElementById('emailInput').value.trim();
    const pass = document.getElementById('passwordInput').value.trim();
    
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

// --- CHARGEMENT ---
async function loadFromGitHub() {
    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

    try {
        const response = await fetch(url, {
            headers: { 'Authorization': `Bearer ${decryptedToken}`, 'Accept': 'application/vnd.github.v3+json' }
        });
        
        // CORRECTION MAJEURE : Si 404, on initialise vide sans erreur
        if (response.status === 404) {
            console.log("⚠️ Fichier inexistant, création d'une nouvelle base.");
            currentData = [];
            currentSha = null; // Pas de SHA = Création
            renderPois();
            return;
        }
        
        const data = await response.json();
        currentSha = data.sha;
        const content = decodeURIComponent(escape(window.atob(data.content)));
        currentData = JSON.parse(content);

        renderPois();

        // Charger le texte riche dans Quill
        const infoObj = currentData.find(i => i.type === 'global_info');
        if (infoObj) {
            // On met le HTML dans l'éditeur
            quillEditor.root.innerHTML = infoObj.desc;
        }

    } catch (e) { alert("Erreur chargement: " + e.message); }
}

// --- RENDER ---
function renderPois() {
    const list = document.getElementById('poiList');
    const poisOnly = currentData.filter(i => i.type !== 'global_info');
    document.getElementById('poiCount').innerText = poisOnly.length;
    list.innerHTML = '';

    [...poisOnly].reverse().forEach((poi) => {
        const realIndex = currentData.indexOf(poi);
        let displayType = poi.type;
        if(displayType === 'shop_pharmacy') displayType = 'Pharmacie';
        
        const li = document.createElement('li');
        li.className = 'poi-item';
        li.innerHTML = `
            <div><strong>${poi.name}</strong> <small>${displayType}</small></div>
            <button class="btn-delete" onclick="window.deleteItem(${realIndex})"><i class="fas fa-trash"></i></button>
        `;
        list.appendChild(li);
    });
}

// --- AJOUT POI ---
window.addPoi = async function() {
    let type = document.getElementById('pType').value;
    if (type === 'shop') type = document.getElementById('pSubtype').value;

    const newItem = {
        name: document.getElementById('pName').value,
        type: type,
        coords: [
            parseFloat(document.getElementById('pLng').value),
            parseFloat(document.getElementById('pLat').value)
        ],
        img: document.getElementById('pImg').value,
        desc: document.getElementById('pDesc').value,
        time: document.getElementById('pTime').value
    };

    if(!newItem.name || isNaN(newItem.coords[0])) return alert("Données manquantes");

    currentData.push(newItem);
    renderPois();
    await saveToGitHub(`Ajout: ${newItem.name}`);
    document.getElementById('pName').value = ''; // Reset rapide
};

// --- SAUVEGARDE INFO RICHE ---
window.saveGlobalInfo = async function() {
    // On récupère le HTML généré par Quill
    const htmlContent = quillEditor.root.innerHTML;
    
    let infoIndex = currentData.findIndex(i => i.type === 'global_info');
    if (infoIndex >= 0) {
        currentData[infoIndex].desc = htmlContent;
    } else {
        currentData.push({
            type: 'global_info',
            name: 'Info Site',
            desc: htmlContent,
            coords: [0,0]
        });
    }
    await saveToGitHub("Update Info Site");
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
    
    const body = { message: msg, content: contentBase64 };
    
    // CORRECTION : On ajoute le SHA seulement s'il existe (Update). Sinon (Création), on ne le met pas.
    if (currentSha) {
        body.sha = currentSha;
    }

    try {
        const r = await fetch(url, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${decryptedToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        
        if (!r.ok) throw new Error("Erreur save: " + r.statusText);
        
        const d = await r.json();
        currentSha = d.content.sha; // Mise à jour du SHA après création/update
        alert("✅ Sauvegardé !");
    } catch(e) {
        alert("Erreur: " + e.message);
    }
}
