import { SECURE_CONFIG } from './secure_config.js';

let decryptedToken = null;
let currentData = []; 
let currentPages = [];
let activePageIndex = -1;
let currentSha = null;
let quill = null;
let quillTitle = null; // Modification ICI : Déclaration du mini-éditeur
let editingPoiIndex = -1; 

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

    // Modification ICI : Initialisation du mini-éditeur pour le titre
    quillTitle = new Quill('#quill-title-editor', {
        theme: 'snow',
        modules: {
            toolbar: [
                ['bold', 'italic', 'underline'],
                [{ 'color': [] }],
                ['clean']
            ]
        }
    });
    quillTitle.on('text-change', () => updateCurrentPageData());
});

// =========================================================
// 1. LOGIN
// =========================================================
async function attemptLogin() {
    const email = document.getElementById('emailInput').value.trim();
    const pass = document.getElementById('passwordInput').value.trim();
    
    try {
        if (!SECURE_CONFIG.userTokens || !SECURE_CONFIG.userTokens[email]) {
            throw new Error("Email non reconnu ou non autorisé");
        }

        const userEncryptedToken = SECURE_CONFIG.userTokens[email];
        const bytes = CryptoJS.AES.decrypt(userEncryptedToken, pass);
        const originalToken = bytes.toString(CryptoJS.enc.Utf8);
        
        if (!originalToken.startsWith("github_pat_")) {
            throw new Error("Mot de passe incorrect");
        }
        
        decryptedToken = originalToken;
        document.getElementById('loginOverlay').style.display = 'none';
        document.getElementById('dashboard').style.display = 'block';
        document.getElementById('userDisplay').innerText = email;
        loadFromGitHub();

    } catch(e) {
        console.error(e);
        document.getElementById('loginError').innerText = e.message || "Erreur de connexion";
        document.getElementById('loginError').style.display = 'block';
    }
}

// =========================================================
// 2. CHARGEMENT DONNÉES
// =========================================================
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
// 3. GESTION POIS (MANUELLE)
// =========================================================

function renderPois() {
    const list = document.getElementById('poiList');
    list.innerHTML = '';
    
    const poisOnly = currentData.filter(i => i.type !== 'global_info');

    poisOnly.reverse().forEach((poi) => {
        const realIndex = currentData.indexOf(poi);
        const li = document.createElement('li');
        li.className = 'poi-item';
        
        let displayType = poi.type;
        if(poi.type && poi.type.startsWith('shop_')) displayType = 'Commerce';
        
        li.innerHTML = `
            <div><strong>${poi.name}</strong> <small style="color:#aaa; margin-left:10px;">${displayType}</small></div>
            <div>
                <button class="btn-action btn-edit" onclick="window.editPoi(${realIndex})"><i class="fas fa-pencil-alt"></i></button>
                <button class="btn-action btn-delete" onclick="window.deleteItem(${realIndex})"><i class="fas fa-trash"></i></button>
            </div>
        `;
        list.appendChild(li);
    });
}

window.addOrUpdatePoi = async function() {
    let type = document.getElementById('pType').value;
    if (type === 'shop') type = document.getElementById('pSubtype').value;

    const poiData = {
        name: document.getElementById('pName').value,
        type: type,
        coords: [ parseFloat(document.getElementById('pLng').value), parseFloat(document.getElementById('pLat').value) ],
        img: document.getElementById('pImg').value,
        desc: document.getElementById('pDesc').value,
        time: document.getElementById('pTime').value
    };

    if(!poiData.name || isNaN(poiData.coords[0])) return alert("Nom et Coordonnées requis !");

    if (editingPoiIndex === -1) {
        currentData.push(poiData);
        await saveToGitHub(`Ajout POI: ${poiData.name}`);
    } else {
        currentData[editingPoiIndex] = poiData;
        await saveToGitHub(`Modif POI: ${poiData.name}`);
        window.resetPoiForm();
    }
    renderPois();
};

window.editPoi = function(index) {
    editingPoiIndex = index;
    const poi = currentData[index];
    
    document.getElementById('formTitle').innerText = "Modifier le lieu";
    document.getElementById('addPoiBtn').innerText = "Mettre à jour";
    document.getElementById('addPoiBtn').style.background = "#3498db";
    document.getElementById('cancelPoiBtn').classList.remove('hidden');
    
    document.getElementById('pName').value = poi.name;
    document.getElementById('pLng').value = poi.coords[0];
    document.getElementById('pLat').value = poi.coords[1];
    document.getElementById('pImg').value = poi.img || "";
    document.getElementById('pDesc').value = poi.desc || "";
    document.getElementById('pTime').value = poi.time || "";
    
    if (poi.type.startsWith('shop')) {
        document.getElementById('pType').value = 'shop';
        document.getElementById('subtypeContainer').style.display = 'block';
        document.getElementById('pSubtype').value = poi.type;
    } else {
        document.getElementById('pType').value = poi.type;
        document.getElementById('subtypeContainer').style.display = 'none';
    }
    document.getElementById('dashboard').scrollIntoView({ behavior: 'smooth' });
};

window.resetPoiForm = function() {
    editingPoiIndex = -1;
    document.getElementById('formTitle').innerText = "Ajouter un lieu";
    document.getElementById('addPoiBtn').innerText = "Ajouter sur la carte";
    document.getElementById('addPoiBtn').style.background = "#27ae60";
    document.getElementById('cancelPoiBtn').classList.add('hidden');
    
    document.getElementById('pName').value = '';
    document.getElementById('pLng').value = '';
    document.getElementById('pLat').value = '';
    document.getElementById('pImg').value = '';
    document.getElementById('pDesc').value = '';
    document.getElementById('pTime').value = '';
};

window.deleteItem = async function(index) {
    if(confirm("Supprimer définitivement ?")) {
        currentData.splice(index, 1);
        if (index === editingPoiIndex) window.resetPoiForm();
        renderPois();
        await saveToGitHub("Suppression POI");
    }
};

// =========================================================
// 4. GESTION DU LIVRE
// =========================================================
function renderPageList() {
    const list = document.getElementById('pageList');
    list.innerHTML = '';
    currentPages.forEach((page, index) => {
        const li = document.createElement('li');
        li.className = `page-item ${index === activePageIndex ? 'active' : ''}`;
        
        // On affiche un nom propre sans balises HTML dans le menu latéral
        let tempDiv = document.createElement("div");
        tempDiv.innerHTML = page.title || "";
        let plainTitle = tempDiv.textContent || tempDiv.innerText || "Sans titre";
        
        li.innerHTML = `<span>${plainTitle}</span> <i class="fas fa-chevron-right"></i>`;
        li.onclick = () => selectPage(index);
        list.appendChild(li);
    });
}

function selectPage(index) {
    activePageIndex = index;
    const page = currentPages[index];
    document.getElementById('editorArea').style.display = 'flex';
    
    // Modification ICI : On injecte dans le mini éditeur
    quillTitle.root.innerHTML = page.title || "";
    
    document.getElementById('pageImg').value = page.img || "";
    quill.root.innerHTML = page.content || "";
    renderPageList();
}

window.updateCurrentPageData = function() {
    if (activePageIndex === -1) return;
    
    // Modification ICI : Sauvegarde avec le html du nouveau titre
    currentPages[activePageIndex] = {
        title: quillTitle.root.innerHTML,
        img: document.getElementById('pageImg').value,
        content: quill.root.innerHTML
    };
    
    const listItems = document.querySelectorAll('#pageList li span');
    if(listItems[activePageIndex]) {
        let plainText = quillTitle.getText().trim();
        listItems[activePageIndex].innerText = plainText || "Sans titre";
    }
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
// 5. SAUVEGARDE GITHUB
// =========================================================
window.saveToGitHub = async function(msg = "Update Admin") {
    let infoIndex = currentData.findIndex(i => i.type === 'global_info');
    const infoObj = { type: 'global_info', pages: currentPages };
    
    if (infoIndex >= 0) currentData[infoIndex] = infoObj;
    else currentData.push(infoObj);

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
        document.getElementById('addPoiBtn').innerText = (editingPoiIndex===-1) ? "Ajouter sur la carte" : "Mettre à jour";
        document.querySelectorAll('.btn-main').forEach(b => b.disabled = false);
    }
};
