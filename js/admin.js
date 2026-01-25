import { SECURE_CONFIG } from './secure_config.js';

let decryptedToken = null;
let currentData = []; 
let currentPages = [];
let activePageIndex = -1;
let currentSha = null;
let quill = null;

// Variable pour savoir si on édite un POI
let editingPoiIndex = -1; // -1 = Mode Ajout

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('loginBtn').addEventListener('click', attemptLogin);
    document.getElementById('addPoiBtn').addEventListener('click', addOrUpdatePoi);
    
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
    quill.on('text-change', () => updateCurrentPageData());
});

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

        // Livre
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
// GESTION POIS (MANUELLE)
// =========================================================

function renderPois() {
    const list = document.getElementById('poiList');
    list.innerHTML = '';
    
    // On ne garde que les vrais POIs
    const poisOnly = currentData.filter(i => i.type !== 'global_info');

    poisOnly.reverse().forEach((poi) => {
        // IMPORTANT: On doit retrouver l'index réel dans le tableau global currentData
        // pour pouvoir le modifier ou le supprimer
        const realIndex = currentData.indexOf(poi);
        
        const li = document.createElement('li');
        li.className = 'poi-item';
        
        // Affichage propre du type
        let displayType = poi.type.startsWith('shop_') ? 'Commerce' : poi.type;
        
        li.innerHTML = `
            <div>
                <strong>${poi.name}</strong> 
                <small style="color:#aaa; margin-left:10px;">${displayType}</small>
            </div>
            <div>
                <button class="btn-action btn-edit" onclick="window.editPoi(${realIndex})"><i class="fas fa-pencil-alt"></i></button>
                <button class="btn-action btn-delete" onclick="window.deleteItem(${realIndex})"><i class="fas fa-trash"></i></button>
            </div>
        `;
        list.appendChild(li);
    });
}

// 1. AJOUT OU MODIFICATION
window.addOrUpdatePoi = async function() {
    let type = document.getElementById('pType').value;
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
        // MODE AJOUT
        currentData.push(poiData);
        await saveToGitHub(`Ajout: ${poiData.name}`);
    } else {
        // MODE MODIF
        currentData[editingPoiIndex] = poiData;
        await saveToGitHub(`Modif: ${poiData.name}`);
        window.resetPoiForm(); // On sort du mode édition
    }
    
    renderPois();
};

// 2. CHARGER UN POI DANS LE FORMULAIRE
window.editPoi = function(index) {
    editingPoiIndex = index; // On passe en mode édition
    const poi = currentData[index];
    
    document.getElementById('formTitle').innerText = "Modifier le lieu";
    document.getElementById('addPoiBtn').innerText = "Mettre à jour";
    document.getElementById('cancelPoiBtn').classList.remove('hidden'); // Affiche bouton Annuler
    
    document.getElementById('pName').value = poi.name;
    document.getElementById('pLng').value = poi.coords[0];
    document.getElementById('pLat').value = poi.coords[1];
    document.getElementById('pImg').value = poi.img || "";
    document.getElementById('pDesc').value = poi.desc || "";
    document.getElementById('pTime').value = poi.time || "";
    
    // Gestion Type / Sous-type
    if (poi.type.startsWith('shop')) {
        document.getElementById('pType').value = 'shop';
        document.getElementById('subtypeContainer').style.display = 'block';
        document.getElementById('pSubtype').value = poi.type;
    } else {
        document.getElementById('pType').value = poi.type;
        document.getElementById('subtypeContainer').style.display = 'none';
    }
    
    // Scroll vers le haut pour voir le formulaire
    document.getElementById('dashboard').scrollIntoView({ behavior: 'smooth' });
};

// 3. ANNULER L'EDITION
window.resetPoiForm = function() {
    editingPoiIndex = -1;
    document.getElementById('formTitle').innerText = "Ajouter un lieu";
    document.getElementById('addPoiBtn').innerText = "Ajouter";
    document.getElementById('cancelPoiBtn').classList.add('hidden');
    
    document.getElementById('pName').value = '';
    document.getElementById('pLng').value = '';
    document.getElementById('pLat').value = '';
    document.getElementById('pImg').value = '';
    document.getElementById('pDesc').value = '';
    document.getElementById('pTime').value = '';
};

// 4. SUPPRESSION
window.deleteItem = async function(index) {
    if(confirm("Supprimer cet élément ?")) {
        currentData.splice(index, 1);
        // Si on supprimait l'élément en cours d'édition, on reset
        if (index === editingPoiIndex) window.resetPoiForm();
        renderPois();
        await saveToGitHub("Suppression element");
    }
};

// =========================================================
// LIVRE (PAGES)
// =========================================================
function renderPageList() {
    const list = document.getElementById('pageList');
    list.innerHTML = '';
    currentPages.forEach((page, index) => {
        const li = document.createElement('li');
        li.className = `page-item ${index === activePageIndex ? 'active' : ''}`;
        li.innerHTML = `<span>${page.title || 'Sans titre'}</span> <i class="fas fa-chevron-right" style="font-size:0.8em; color:#aaa;"></i>`;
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
    // Update titre liste en temps réel
    const listItems = document.querySelectorAll('#pageList li span');
    if(listItems[activePageIndex]) listItems[activePageIndex].innerText = currentPages[activePageIndex].title || "Sans titre";
};

window.addNewPage = function() {
    currentPages.push({ title: "Nouvelle Page", content: "<p>...</p>", img: "" });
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
// SAUVEGARDE GLOBALE
// =========================================================
window.saveToGitHub = async function(msg = "Update") {
    // On met à jour l'objet global_info dans currentData
    let infoIndex = currentData.findIndex(i => i.type === 'global_info');
    const infoObj = { type: 'global_info', pages: currentPages };
    
    if (infoIndex >= 0) currentData[infoIndex] = infoObj;
    else currentData.push(infoObj);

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
        alert("✅ Sauvegardé !");
    } catch(e) { alert("Erreur: " + e.message); }
};
