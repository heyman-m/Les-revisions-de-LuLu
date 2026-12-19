# Mes révisions

Appli web installable (PWA) pour réviser : niveaux → matières → chapitres → activités
(fiches, quiz, cartes mémoire, jeu des paires, jeu « ranger », liens vidéo).

- Fichiers statiques : `index.html`, `app.css`, `app.js`, `sw.js`, `manifest.webmanifest`.
- Données (contenu + progression) : Supabase, via les fonctions `rev_*` (aucun accès direct aux tables).
- L'appareil est relié avec un code famille (`?famille=…`), qui n'est pas dans ce dépôt.
- L'espace parent (code PIN) permet de suivre la progression et d'ajouter du contenu.
- `.github/workflows/reveil.yml` évite la mise en pause de la base gratuite.
