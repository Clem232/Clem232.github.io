# Klement Rrotaj, portfolio

Portfolio de Klement Rrotaj, étudiant en Master 1 Design des Environnements Numériques à Strasbourg.
En ligne : https://clem232.github.io/

Les projets se parcourent sur une feuille de papier pliée en accordéon, en 3D (Three.js) : un projet par pli.
Au repos, chaque image est imprimée en trame d'une seule encre ; quand son pli s'ouvre, la trame se développe en couleur.
Sans WebGL, ou avec les animations réduites, la même page s'affiche en liste.

## Avec l'IA

Le code de ce site a été écrit avec Claude Code (Anthropic), un agent d'IA, sous ma direction :
je décide du concept, de la direction artistique, des contenus et de ce qui est gardé ; Claude écrit le code et le vérifie.
La page [Avec l'IA](https://clem232.github.io/ia.html) détaille ce partage, avec des extraits réels de nos échanges.

## Fichiers

- `index.html`, `folio.js` : l'accueil et le dépliant 3D (trame calculée dans le shader des feuilles)
- `project.html`, `script.js` : les pages projet (contenus dans `projectDetails`), la langue, le thème, la taille du texte
- `ia.html` : comment je travaille avec l'IA
- `diaporama.html` : une sélection de projets en diaporama
- `portfolio.css` : une seule encre sur deux papiers, transitions entre pages (`@view-transition`)
- `assets/05/` : le jeu Overflowing Palette

Site statique, sans étape de construction. Pour le voir en local avec la 3D, servir le dossier (par exemple `python -m http.server`).

© 2026 Klement Rrotaj. Le contenu de ce site et ses visuels lui appartiennent.
