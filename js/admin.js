import { SECURE_CONFIG } from './secure_config.js';

let decryptedToken = null;
let currentData = []; // Données brutes du JSON
let currentPages = []; // Pages du livre
let activePageIndex = -1; // Page en cours d'édition
let currentSha = null;
let quill = null;
let editingPoiIndex = -1; // Index du POI en cours d'édition (-1 = Création)

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('loginBtn').addEventListener('click', attemptLogin);
    document.getElementById('addPoiBtn').addEventListener('click', addOrUpdatePoi);
    
    // Config Quill (Barre d'outils)
    quill = new Quill('#quill-editor', {
        theme: 'snow',
        modules: {
            toolbar: [
                [{ 'header': [2, 3, false] }],
                ['bold', 'italic', 'underline'],
                [{ 'list': 'ordered'}, { 'list': 'bullet' }],
                [{ 'color': [] }],
                ['clean']
            ]
        }
    });
    // Sauvegarde auto locale quand on tape dans l'éditeur
    quill.on('text-change', () => updateCurrentPageData());
});

// --- LOGIN ---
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

// --- CHARGEMENT ---
async function loadFromGitHub() {
    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    try {
        const response = await fetch(url, { headers: { 'Authorization': `Bearer ${decryptedToken}`, 'Accept': 'application/vnd.github.v3+json' } });
        if (response.status === 404) { initEmpty(); return; }
        
        const data = await response.json();
        currentSha = data.sha;
        const content = decodeURIComponent(escape(window.atob(data.content)));
        currentData = JSON.parse(content);

        // Extraction des données
        const infoObj = currentData.find(i => i.type === 'global_info');
        if (infoObj && infoObj.pages) currentPages = infoObj.pages;
        else if (infoObj && infoObj.desc) currentPages = [{ title: "Bienvenue", content: infoObj.desc, img: "" }];
        else currentPages = [];

        renderPois();
        renderPageList();
        if(currentPages.length > 0) selectPage(0);

    } catch (e) { alert("Erreur chargement: " + e.message); }
}

function initEmpty() { currentData = []; currentPages = []; renderPois(); renderPageList(); }

// =========================================================
// GESTION DES POIS (CARTE)
// =========================================================

function renderPois() {
    const list = document.getElementById('poiList');
    list.innerHTML = '';
    
    // On ignore l'objet système 'global_info'
    const poisOnly = currentData.filter(i => i.type !== 'global_info');

    poisOnly.reverse().forEach((poi) => {
        // Index réel dans le tableau global (pour edit/delete)
        const realIndex = currentData.indexOf(poi);
        
        const li = document.createElement('li');
        li.className = 'poi-item';
        
        // Nom lisible du type
        let displayType = poi.type;
        if(poi.type === 'shop_pharmacy') displayType = 'Pharmacie';
        if(poi.type === 'shop_bakery') displayType = 'Boulangerie';
        if(poi.type === 'shop_market') displayType = 'Supermarché';
        
        li.innerHTML = `
            <div>
                <strong>${poi.name}</strong> 
                <span style="color:#aaa; font-size:0.9em; margin-left:10px;">${displayType}</span>
            </div>
            <div>
                <button class="btn-action btn-edit" onclick="window.editPoi(${realIndex})"><i class="fas fa-pencil-alt"></i></button>
                <button class="btn-action btn-delete" onclick="window.deleteItem(${realIndex})"><i class="fas fa-trash"></i></button>
            </div>
        `;
        list.appendChild(li);
    });
}

// 1. AJOUTER ou METTRE A JOUR
window.addOrUpdatePoi = async function() {
    let type = document.getElementById('pType').value;
    // Si c'est un commerce, on prend la valeur du sous-menu
    if (type === 'shop') type = document.getElementById('pSubtype').value;

    const poiData = {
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

    if(!poiData.name || isNaN(poiData.coords[0])) return alert("Nom et Coordonnées requis !");

    if (editingPoiIndex === -1) {
        // Création
        currentData.push(poiData);
        await saveToGitHub(`Ajout POI: ${poiData.name}`);
    } else {
        // Modification
        currentData[editingPoiIndex] = poiData;
        await saveToGitHub(`Modif POI: ${poiData.name}`);
        window.resetPoiForm();
    }
    
    renderPois();
};

// 2. EDITER UN POI EXISTANT
window.editPoi = function(index) {
    editingPoiIndex = index;
    const poi = currentData[index];
    
    // UI Update
    document.getElementById('formTitle').innerText = "Modifier le lieu";
    document.getElementById('addPoiBtn').innerText = "Mettre à jour";
    document.getElementById('addPoiBtn').style.background = "#3498db";
    document.getElementById('cancelPoiBtn').classList.remove('hidden');
    
    // Remplissage Formulaire
    document.getElementById('pName').value = poi.name;
    document.getElementById('pLng').value = poi.coords[0];
    document.getElementById('pLat').value = poi.coords[1];
    document.getElementById('pImg').value = poi.img || "";
    document.getElementById('pDesc').value = poi.desc || "";
    document.getElementById('pTime').value = poi.time || "";
    
    // Gestion Type Compexe (Shop vs Autres)
    if (poi.type.startsWith('shop')) {
        document.getElementById('pType').value = 'shop';
        document.getElementById('subtypeContainer').style.display = 'block';
        document.getElementById('pSubtype').value = poi.type;
    } else {
        document.getElementById('pType').value = poi.type;
        document.getElementById('subtypeContainer').style.display = 'none';
    }
    
    // Scroll en haut
    document.getElementById('dashboard').scrollIntoView({ behavior: 'smooth' });
};

// 3. ANNULER EDITION
window.resetPoiForm = function() {
    editingPoiIndex = -1;
    document.getElementById('formTitle').innerText = "Ajouter un lieu";
    document.getElementById('addPoiBtn').innerText = "Ajouter sur la carte";
    document.getElementById('addPoiBtn').style.background = "#27ae60";
    document.getElementById('cancelPoiBtn').classList.add('hidden');
    
    // Vider champs
    document.getElementById('pName').value = '';
    document.getElementById('pLng').value = '';
    document.getElementById('pLat').value = '';
    document.getElementById('pImg').value = '';
    document.getElementById('pDesc').value = '';
    document.getElementById('pTime').value = '';
};

// 4. SUPPRIMER
window.deleteItem = async function(index) {
    if(confirm("Supprimer définitivement ?")) {
        currentData.splice(index, 1);
        if (index === editingPoiIndex) window.resetPoiForm();
        renderPois();
        await saveToGitHub("Suppression POI");
    }
};

// =========================================================
// GESTION DU LIVRE (PAGES)
// =========================================================

function renderPageList() {
    const list = document.getElementById('pageList');
    list.innerHTML = '';
    currentPages.forEach((page, index) => {
        const li = document.createElement('li');
        li.className = `page-item ${index === activePageIndex ? 'active' : ''}`;
        li.innerHTML = `<span>${page.title || 'Sans titre'}</span> <i class="fas fa-chevron-right"></i>`;
        li.onclick = () => selectPage(index);
        list.appendChild(li);
    });
}

function selectPage(index) {
    activePageIndex = index;
    const page = currentPages[index];
    document.getElementById('editorArea').style.display = 'flex';
    document.getElementById('pageTitle').value = page.title || "";
    document.getElementById('pageImg').value = page.img || "";
    quill.root.innerHTML = page.content || "";
    renderPageList();
}

window.updateCurrentPageData = function() {
    if (activePageIndex === -1) return;
    currentPages[activePageIndex] = {
        title: document.getElementById('pageTitle').value,
        img: document.getElementById('pageImg').value,
        content: quill.root.innerHTML
    };
    // Update live titre dans la liste
    const listItems = document.querySelectorAll('#pageList li span');
    if(listItems[activePageIndex]) listItems[activePageIndex].innerText = currentPages[activePageIndex].title || "Sans titre";
};

window.addNewPage = function() {
    currentPages.push({ title: "Nouvelle Page", content: "<p>Texte...</p>", img: "" });
    renderPageList();
    selectPage(currentPages.length - 1);
};

window.deleteCurrentPage = function() {
    if(confirm("Supprimer cette page ?")) {
        currentPages.splice(activePageIndex, 1);
        activePageIndex = -1;
        document.getElementById('editorArea').style.display = 'none';
        renderPageList();
    }
};

// =========================================================
// SAUVEGARDE GITHUB
// =========================================================
window.saveToGitHub = async function(msg = "Update Admin") {
    // On met à jour l'objet 'global_info' dans la data globale
    let infoIndex = currentData.findIndex(i => i.type === 'global_info');
    const infoObj = { type: 'global_info', pages: currentPages };
    
    if (infoIndex >= 0) currentData[infoIndex] = infoObj;
    else currentData.push(infoObj);

    // Feedback UI
    const btns = document.querySelectorAll('.btn-main');
    btns.forEach(b => { b.disabled = true; b.innerText = "Sauvegarde..."; });

    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    const contentBase64 = window.btoa(unescape(encodeURIComponent(JSON.stringify(currentData, null, 2))));
    const body = { message: msg, content: contentBase64 };
    if (currentSha) body.sha = currentSha;

    try {
        const r = await fetch(url, { method: 'PUT', headers: { 'Authorization': `Bearer ${decryptedToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (!r.ok) throw new Error(r.statusText);
        const d = await r.json();
        currentSha = d.content.sha;
        alert("✅ Sauvegardé avec succès !");
    } catch(e) { alert("Erreur: " + e.message); }
    finally {
        // Reset UI Buttons
        document.getElementById('addPoiBtn').innerText = (editingPoiIndex===-1) ? "Ajouter sur la carte" : "Mettre à jour";
        document.querySelectorAll('.btn-main').forEach(b => b.disabled = false);
    }
};
