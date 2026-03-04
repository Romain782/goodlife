import { SECURE_CONFIG } from './secure_config.js';

let decryptedToken = null;
let currentData = []; 
let currentPages = [];
let activePageIndex = -1;
let currentSha = null;
let quill = null;
let quillTitle = null; 
let editingPoiIndex = -1; 

// CONFIGURATION WORD-LIKE (Ultra complète)
const fullToolbar = [
    [{ 'font': [] }, { 'size': ['small', false, 'large', 'huge'] }],
    ['bold', 'italic', 'underline', 'strike'],
    [{ 'color': [] }, { 'background': [] }],
    [{ 'script': 'sub'}, { 'script': 'super' }],
    [{ 'header': [1, 2, 3, 4, 5, 6, false] }],
    [{ 'list': 'ordered'}, { 'list': 'bullet' }],
    [{ 'indent': '-1'}, { 'indent': '+1' }],
    [{ 'direction': 'rtl' }, { 'align': [] }],
    ['blockquote', 'code-block'],
    ['link', 'image', 'video'],
    ['clean']
];

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('loginBtn').addEventListener('click', attemptLogin);
    document.getElementById('addPoiBtn').addEventListener('click', addOrUpdatePoi);
    
    // Initialisation éditeur CONTENU
    quill = new Quill('#quill-editor', {
        theme: 'snow',
        modules: { toolbar: fullToolbar }
    });
    quill.on('text-change', () => updateCurrentPageData());

    // Initialisation éditeur TITRE
    quillTitle = new Quill('#quill-title-editor', {
        theme: 'snow',
        modules: { toolbar: fullToolbar }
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
            throw new Error("Email non reconnu");
        }
        const bytes = CryptoJS.AES.decrypt(SECURE_CONFIG.userTokens[email], pass);
        const originalToken = bytes.toString(CryptoJS.enc.Utf8);
        if (!originalToken.startsWith("github_pat_")) throw new Error("Accès refusé");
        
        decryptedToken = originalToken;
        document.getElementById('loginOverlay').style.display = 'none';
        document.getElementById('dashboard').style.display = 'block';
        document.getElementById('userDisplay').innerText = email;
        loadFromGitHub();
    } catch(e) {
        document.getElementById('loginError').innerText = "Identifiants invalides";
        document.getElementById('loginError').style.display = 'block';
    }
}

// =========================================================
// 2. CHARGEMENT
// =========================================================
async function loadFromGitHub() {
    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    try {
        const response = await fetch(url, { headers: { 'Authorization': `Bearer ${decryptedToken}` } });
        const data = await response.json();
        currentSha = data.sha;
        currentData = JSON.parse(decodeURIComponent(escape(window.atob(data.content))));

        const infoObj = currentData.find(i => i.type === 'global_info');
        currentPages = infoObj?.pages || [];

        renderPois();
        renderPageList();
        if(currentPages.length > 0) selectPage(0);
    } catch (e) { alert("Erreur chargement GitHub"); }
}

// =========================================================
// 3. GESTION POIS
// =========================================================
function renderPois() {
    const list = document.getElementById('poiList');
    list.innerHTML = '';
    currentData.filter(i => i.type !== 'global_info').reverse().forEach((poi) => {
        const realIndex = currentData.indexOf(poi);
        const li = document.createElement('li');
        li.className = 'poi-item';
        li.innerHTML = `
            <div><strong>${poi.name}</strong> <small>(${poi.type})</small></div>
            <div>
                <button class="btn-action btn-edit" onclick="window.editPoi(${realIndex})"><i class="fas fa-pencil-alt"></i></button>
                <button class="btn-action btn-delete" onclick="window.deleteItem(${realIndex})"><i class="fas fa-trash"></i></button>
            </div>`;
        list.appendChild(li);
    });
}

window.addOrUpdatePoi = async function() {
    let type = document.getElementById('pType').value;
    if (['shop', 'station', 'sport'].includes(type)) type = document.getElementById('pSubtype').value;

    const poiData = {
        name: document.getElementById('pName').value,
        type: type,
        coords: [ parseFloat(document.getElementById('pLng').value), parseFloat(document.getElementById('pLat').value) ],
        img: document.getElementById('pImg').value,
        desc: document.getElementById('pDesc').value,
        time: document.getElementById('pTime').value
    };

    if (editingPoiIndex === -1) currentData.push(poiData);
    else currentData[editingPoiIndex] = poiData;
    
    await saveToGitHub("Update POI");
    window.resetPoiForm();
    renderPois();
};

window.editPoi = function(index) {
    editingPoiIndex = index;
    const poi = currentData[index];
    document.getElementById('pName').value = poi.name;
    document.getElementById('pLng').value = poi.coords[0];
    document.getElementById('pLat').value = poi.coords[1];
    document.getElementById('pImg').value = poi.img || "";
    document.getElementById('pDesc').value = poi.desc || "";
    document.getElementById('pTime').value = poi.time || "";
    document.getElementById('addPoiBtn').innerText = "Mettre à jour";
    document.getElementById('cancelPoiBtn').classList.remove('hidden');
};

window.resetPoiForm = function() {
    editingPoiIndex = -1;
    document.getElementById('addPoiBtn').innerText = "Ajouter sur la carte";
    document.getElementById('cancelPoiBtn').classList.add('hidden');
    document.querySelectorAll('.panel input, .panel textarea').forEach(i => i.value = "");
};

window.deleteItem = async function(index) {
    if(confirm("Supprimer ?")) { currentData.splice(index, 1); renderPois(); await saveToGitHub("Delete POI"); }
};

// =========================================================
// 4. LIVRE CMS
// =========================================================
function renderPageList() {
    const list = document.getElementById('pageList');
    list.innerHTML = '';
    currentPages.forEach((page, index) => {
        const li = document.createElement('li');
        li.className = `page-item ${index === activePageIndex ? 'active' : ''}`;
        let temp = document.createElement("div"); temp.innerHTML = page.title;
        li.innerHTML = `<span>${temp.textContent || "Sans titre"}</span> <i class="fas fa-chevron-right"></i>`;
        li.onclick = () => selectPage(index);
        list.appendChild(li);
    });
}

function selectPage(index) {
    activePageIndex = index;
    const page = currentPages[index];
    document.getElementById('editorArea').style.display = 'flex';
    quillTitle.root.innerHTML = page.title || "";
    quill.root.innerHTML = page.content || "";
    document.getElementById('pageImg').value = page.img || "";
    renderPageList();
}

window.updateCurrentPageData = function() {
    if (activePageIndex === -1) return;
    currentPages[activePageIndex] = {
        title: quillTitle.root.innerHTML,
        content: quill.root.innerHTML,
        img: document.getElementById('pageImg').value
    };
    const listItems = document.querySelectorAll('#pageList li span');
    if(listItems[activePageIndex]) {
        listItems[activePageIndex].innerText = quillTitle.getText().trim() || "Sans titre";
    }
};

window.addNewPage = function() {
    currentPages.push({ title: "Nouvelle Page", content: "", img: "" });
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
// 5. SAUVEGARDE
// =========================================================
window.saveToGitHub = async function(msg = "Update Admin") {
    let idx = currentData.findIndex(i => i.type === 'global_info');
    const infoObj = { type: 'global_info', pages: currentPages };
    if (idx >= 0) currentData[idx] = infoObj; else currentData.push(infoObj);

    const { owner, repo, path } = SECURE_CONFIG.github;
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    const body = { 
        message: msg, 
        content: window.btoa(unescape(encodeURIComponent(JSON.stringify(currentData, null, 2)))),
        sha: currentSha 
    };

    try {
        const r = await fetch(url, { method: 'PUT', headers: { 'Authorization': `Bearer ${decryptedToken}` }, body: JSON.stringify(body) });
        const d = await r.json();
        currentSha = d.content.sha;
        alert("✅ Sauvegarde réussie !");
    } catch(e) { alert("Erreur sauvegarde"); }
};
