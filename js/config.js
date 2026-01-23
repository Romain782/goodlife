// js/config.js
export const CONFIG = {
    // En local, on peut la mettre ici temporairement
    // En prod, Azure Static Web App injectera ça via les App Settings si on utilise une Azure Function, 
    // mais pour faire simple en frontend pur, on utilise la restriction de domaine sur le portail Azure.
    azureMapsKey: 'FHRXznMKccgfHJA6C2MO0Dg3bvsfiraZHKBn7Rr4tAgImjtdi8p0JQQJ99CAAC5RqLJ8X0pNAAAgAZMPj3H9', 
    
    center: [2.26361, 48.82722], // Issy-les-Moulineaux
    zoomDefault: 17,
    pitchDefault: 60
};
