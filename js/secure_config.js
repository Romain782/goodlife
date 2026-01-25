export const SECURE_CONFIG = {
    // Utilise les backticks (`) au lieu des guillemets (") pour éviter les erreurs de ligne
    encryptedToken: `U2FsdGVkX1/POtqwTk9Pn3NhSkN8PAVPd0P3KBd10F7zUZtpvkfVin0JLAruJ4ItUskDA99YISZ5/DOufbQCIhp0ubv0TEjUI8SYib7Jk7e22a/HsMmbWxpk/ZLyEKK+21MoVW/e+diZe8xAHwN72w==`, 

    // Configuration GitHub
    github: {
        owner: "Romain782",      // Ton nom d'utilisateur GitHub (vérifié sur tes screens)
        repo: "goodlife",      // Le nom du repo (Vérifie que c'est bien ça !)
        path: "data/pois.json" // Le chemin du fichier
    },

    // Emails autorisés
    allowedEmails: [
        "rocurel@microsoft.com",
        "admin@goodlife.com"
    ]
};
