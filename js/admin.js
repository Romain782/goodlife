import { SECURE_CONFIG } from './secure_config.js';

let decryptedToken = null;
let currentData = []; // Contient TOUT (Lieux + Texte Info)
let currentSha = null;
let quill = null; // L'éditeur de texte

// INITIALISATION
document.addEventListener('DOMContentLoaded', () => {
    // Boutons
    document.getElementById('loginBtn').addEventListener('click', attemptLogin);
    document.getElementById('addPoiBtn').addEventListener('click', addPoi);
    document.getElementById('saveInfoBtn').addEventListener('click', saveGlobalInfo);

    // Initialisation Editeur Riche (Quill)
    quill = new Quill('#quill-editor', {
        theme: 'snow',
        modules: {
            toolbar: [
                [{ 'header': [1, 2, 3, false] }],
                ['bold', 'italic', 'underline', 'strike'],
                [{ 'color': [] }, { 'background': [] }],
                [{ 'list': 'ordered'}, { 'list': 'bullet' }],
                ['link', 'image'], // Ajout d'images possible !
                ['clean']
            ]
        }
    });
});

// 1. LOGIN
async function attemptLogin() {
    const email = document.getElementById('emailInput').value.trim();
    const pass = document.getElementById('passwordInput').value.trim();
    
    try {
        if (!SECURE_CONFIG.allowedEmails.includes(email)) throw new Error("Email non autorisé");
        
        const bytes = CryptoJS.AES.decrypt(SECURE_CONFIG.encryptedToken, pass);
        const originalToken = bytes.toString(CryptoJS.enc.Utf8);
        
        if (!originalToken.startsWith("github_pat_")) throw new Error("Mot de passe incorrect");

        decryptedToken = originalToken;
        document.getElementById('loginOverlay').style.display = 'none';
        document.getElementById('dashboard').style.display = 'block';
        document.getElementById('userDisplay').innerText = email;
        
        loadFromGitHub();
    } catch(e) {
        document.getElementById('loginError').innerText = e.message;
        document.getElementById('loginError').style.display = 'block';
    }
}

// 2. CHARGEMENT DONNÉES
async function loadFromGitHub() {
    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

    try {
        const response = await fetch(url, {
            headers: { 'Authorization': `Bearer ${decryptedToken}`, 'Accept': 'application/vnd.github.v3+json' }
        });
        
        if (response.status === 404) {
            currentData = []; // Fichier existe pas encore
            renderPois();
            return;
        }
        
        const data = await response.json();
        currentSha = data.sha;
        const content = decodeURIComponent(escape(window.atob(data.content)));
        currentData = JSON.parse(content);

        // A. Remplir la liste des lieux
        renderPois();

        // B. Remplir l'éditeur de texte avec l'info existante
        const infoObj = currentData.find(i => i.type === 'global_info');
        if (infoObj && infoObj.desc) {
            quill.root.innerHTML = infoObj.desc;
        } else {
            quill.root.innerHTML = "<h2>Bienvenue sur le Campus</h2><p>Rédigez votre texte ici...</p>";
        }

    } catch (e) { alert("Erreur chargement: " + e.message); }
}

// 3. AFFICHAGE LISTE POIS
function renderPois() {
    const list = document.getElementById('poiList');
    // On filtre pour ne pas afficher l'objet 'global_info' dans la liste des lieux
    const poisOnly = currentData.filter(i => i.type !== 'global_info');
    
    document.getElementById('poiCount').innerText = poisOnly.length;
    list.innerHTML = '';

    [...poisOnly].reverse().forEach((poi) => {
        const realIndex = currentData.indexOf(poi); // Index réel pour suppression
        
        // Joli nom pour les sous-catégories
        let typeLabel = poi.type;
        if(poi.type === 'shop_pharmacy') typeLabel = 'Pharmacie';
        if(poi.type === 'shop_bakery') typeLabel = 'Boulangerie';
        
        const li = document.createElement('li');
        li.className = 'poi-item';
        li.innerHTML = `
            <div>
                <strong>${poi.name}</strong> 
                <span style="font-size:0.8em; background:#333; padding:2px 6px; border-radius:4px; margin-left:10px;">${typeLabel}</span>
            </div>
            <button class="btn-delete" onclick="window.deleteItem(${realIndex})"><i class="fas fa-trash"></i></button>
        `;
        list.appendChild(li);
    });
}

// 4. AJOUTER UN LIEU
window.addPoi = async function() {
    let type = document.getElementById('pType').value;
    // Si c'est un commerce, on prend la sous-catégorie
    if (type === 'shop') {
        type = document.getElementById('pSubtype').value;
    }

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

    if(!newItem.name || isNaN(newItem.coords[0])) return alert("Nom et Coordonnées requis !");

    currentData.push(newItem);
    renderPois();
    await saveToGitHub(`Ajout: ${newItem.name}`);
    
    // Reset
    document.getElementById('pName').value = '';
};

// 5. SAUVEGARDER LE TEXTE "A PROPOS"
window.saveGlobalInfo = async function() {
    const htmlContent = quill.root.innerHTML; // On récupère le HTML de l'éditeur
    
    // On cherche si l'objet existe déjà
    let infoIndex = currentData.findIndex(i => i.type === 'global_info');
    
    if (infoIndex >= 0) {
        currentData[infoIndex].desc = htmlContent; // Mise à jour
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

// 6. SUPPRESSION
window.deleteItem = async function(index) {
    if(confirm("Supprimer cet élément ?")) {
        currentData.splice(index, 1);
        renderPois();
        await saveToGitHub("Suppression element");
    }
};

// 7. FONCTION DE SAUVEGARDE GLOBALE
async function saveToGitHub(msg) {
    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    
    // Encodage Unicode Safe
    const contentBase64 = window.btoa(unescape(encodeURIComponent(JSON.stringify(currentData, null, 2))));
    
    const body = { message: msg, content: contentBase64 };
    if (currentSha) body.sha = currentSha; // Si null, c'est une création de fichier

    try {
        const r = await fetch(url, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${decryptedToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        
        if (!r.ok) throw new Error("Erreur save: " + r.statusText);
        
        const d = await r.json();
        currentSha = d.content.sha;
        alert("✅ Sauvegardé ! Mise à jour du site dans 2 min.");
        
    } catch(e) {
        alert("Erreur: " + e.message);
    }
}
