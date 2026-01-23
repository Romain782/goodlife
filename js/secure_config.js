export const SECURE_CONFIG = {
    // 1. Colle ici la chaîne cryptée obtenue avec generator.html
    // Exemple : "U2FsdGVkX19q+..."
    encryptedToken: "U2FsdGVkX1/POtqwTk9Pn3NhSkN8PAVPd0P3KBd10F7zUZtpvkfVin0JLAruJ4ItUskDA99YISZ5/DOufbQCIhp0ubv0TEjUI8SYib7Jk7e22a/HsMmbWxpk/ZLyEKK+21MoVW/e+diZe8xAHwN72w==
", 

    // 2. Infos de ton repo GitHub
    github: {
        owner: "TonPseudoGithub",  // ex: roclura
        repo: "NomDeTonRepo",      // ex: goodlife-map
        path: "data/pois.json"     // Le fichier à modifier
    },

    // 3. Qui a le droit d'entrer ?
    allowedEmails: [
        "rocurel@microsoft.com",
        "admin@goodlife.com"
    ]
};
