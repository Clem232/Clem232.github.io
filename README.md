# Klement Rrotaj, portfolio

Portfolio de Klement Rrotaj, étudiant en Master 1 Design des Environnements Numériques à Strasbourg.
En ligne : https://clem232.github.io/

Les projets se parcourent sur une feuille de papier pliée en accordéon, en 3D (Three.js) : un projet par pli.
Au repos, chaque image est imprimée en trame d'une seule encre ; quand son pli s'ouvre, la trame se développe en couleur.
Sans WebGL, ou avec les animations réduites, la même page s'affiche en liste.

## Avec l'IA

Le code de ce site a été écrit avec Claude Code (Anthropic), un agent d'IA, sous ma direction :
je décide du concept, de la direction artistique, des contenus et de ce qui est gardé ; Claude écrit le code et le vérifie.
Chaque projet fait avec l'IA le précise sur sa page.

## Fichiers

- `index.html`, `folio.js` : l'accueil et le dépliant 3D (trame calculée dans le shader des feuilles)
- `project.html`, `script.js` : les pages projet (contenus dans `projectDetails`), la langue, le thème, la taille du texte
- `outils.html` : la boîte à outils, présentée en images (une même fleur passe par les six outils, `assets/outils/`), avec le bouton de téléchargement
- `telechargement/Boite-a-outils.exe` : la boîte à outils en application Windows, un seul fichier fait à partir de `workplace/`
- `loader.js` : à la première arrivée, une fleur à l'encre pousse puis se colore à l'aquarelle (`assets/botanical/*-encre.webp` et `*-lavis.webp`) ; ensuite, on passe d'une page à l'autre par un fondu du navigateur (`@view-transition` dans `portfolio.css`)
- `portfolio.css` : une seule encre sur deux papiers
- `workplace/` : la boîte à outils (images, PDF, couleurs), qui tourne dans le navigateur

Site statique, sans étape de construction. Pour le voir en local avec la 3D, servir le dossier (par exemple `python -m http.server`).

© 2026 Klement Rrotaj. Le contenu de ce site et ses visuels lui appartiennent.
