// Mes outils : point d'entrée unique. Chaque outil s'ouvre DANS cette fenêtre ; son bouton « ← Mes outils » ramène ici.
// Recherche « Que voulez-vous faire ? » : les outils qui ne correspondent pas s'estompent (rien ne bouge),
// Entrée ouvre le premier. Deux affichages : « Tout » (par importance) et « Par fonction » (trois colonnes).
'use strict';

const racine = document.documentElement;
const champ = document.getElementById('cherche');
const effacer = document.getElementById('effacer');
const aide = document.getElementById('aide');
const message = document.getElementById('message');
const groupe = document.querySelector('.groupe-fichiers');
const tuiles = [...document.querySelectorAll('.tuile')];
const AIDE = aide.innerHTML;
const REPOS = message.textContent;
const CLE_VUE = 'mes-outils:vue';
const MOTS_VIDES = new Set(['de', 'des', 'du', 'la', 'le', 'les', 'un', 'une', 'en', 'et', 'ou', 'a', 'au', 'aux', 'mes', 'mon', 'ma',
  'ses', 'son', 'sa', 'pour', 'je', 'veux', 'voudrais', 'faire', 'un', 'd', 'l', 'sur', 'avec', 'dans', 'par', 'comment']);
let minuteur;

const simple = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Nom, description et mots-clés de chaque outil, pour la recherche
const index = tuiles.map((t) => ({
  t,
  nom: t.querySelector('.nom').textContent,
  mots: ' ' + simple([t.querySelector('.nom').textContent, t.querySelector('.desc').textContent,
    t.querySelector('.sur')?.textContent || '', t.dataset.mots].join(' ')).replace(/[^a-z0-9]+/g, ' ') + ' ',
}));

// Accessibilité : chaque tuile s'annonce par son nom, puis sa description
tuiles.forEach((t, i) => {
  const nom = t.querySelector('.nom'), desc = t.querySelector('.desc');
  nom.id = `nom-${i}`;
  desc.id = `desc-${i}`;
  t.setAttribute('aria-labelledby', nom.id);
  t.setAttribute('aria-describedby', desc.id);
});

function dire(texte, erreur = false) {
  message.textContent = texte;
  message.classList.toggle('erreur', erreur);
  clearTimeout(minuteur);
  if (!erreur) minuteur = setTimeout(() => { message.textContent = REPOS; }, 5000);
}

// ---------- Recherche ----------
function chercher() {
  const brut = champ.value.trim();
  const termes = simple(brut).split(/[^a-z0-9]+/).filter((m) => m && !MOTS_VIDES.has(m));
  effacer.hidden = !brut;
  racine.classList.toggle('recherche-active', termes.length > 0);
  tuiles.forEach((t) => t.classList.remove('estompe', 'premier'));
  groupe.classList.remove('estompe');
  if (!termes.length) {
    aide.innerHTML = AIDE;
    aide.classList.remove('vide');
    return [];
  }
  // Score = nombre de mots tapés trouvés (en début de mot) ; on garde les meilleurs
  const scores = index.map((e) => ({ ...e, score: termes.filter((m) => e.mots.includes(' ' + m)).length }));
  const meilleur = Math.max(...scores.map((e) => e.score));
  const trouves = meilleur > 0 ? scores.filter((e) => e.score === meilleur) : [];
  for (const e of scores) e.t.classList.toggle('estompe', !trouves.includes(e));
  groupe.classList.toggle('estompe', [...groupe.querySelectorAll('.tuile')].every((t) => t.classList.contains('estompe')));
  if (!trouves.length) {
    aide.textContent = 'Aucun outil ne correspond. Essayez par exemple : photo, PDF, vidéo, couleur, Wi-Fi, réduire, fusionner.';
    aide.classList.add('vide');
    return [];
  }
  trouves[0].t.classList.add('premier');
  aide.classList.remove('vide');
  aide.innerHTML = trouves.length === 1
    ? 'Un outil correspond : <b></b>. Appuyez sur Entrée pour l\'ouvrir.'
    : `${trouves.length} outils correspondent. Entrée ouvre le premier : <b></b>.`;
  aide.querySelector('b').textContent = trouves[0].nom;
  return trouves;
}

champ.addEventListener('input', chercher);
champ.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const [premier] = chercher();
    if (premier) lancer(premier.t);
  } else if (e.key === 'Escape') {
    champ.value = '';
    chercher();
  }
});
effacer.addEventListener('click', () => { champ.value = ''; chercher(); champ.focus(); });

// Taper au clavier n'importe où lance la recherche
document.addEventListener('keydown', (e) => {
  if (e.target === champ || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || e.key === ' ') return;
  champ.focus();
});

// ---------- Affichage ----------
function montrerVue() {
  for (const b of document.querySelectorAll('[data-vue]')) {
    if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed', b.dataset.vue === racine.dataset.vue);
  }
}
for (const b of document.querySelectorAll('button[data-vue]')) {
  b.addEventListener('click', () => {
    racine.dataset.vue = b.dataset.vue;
    try { localStorage.setItem(CLE_VUE, b.dataset.vue); } catch { /* stockage indisponible */ }
    montrerVue();
  });
}

// ---------- Ouverture d'un outil, dans cette fenêtre ----------
async function lancer(tuile) {
  if (tuile.classList.contains('ouvre')) return;
  const nom = tuile.querySelector('.nom').textContent;
  tuile.classList.add('ouvre');
  dire(`Ouverture : ${nom}…`);
  // Version en ligne (page workplace du portfolio) : pas de serveur, l'adresse de l'outil est sur la tuile
  if (tuile.dataset.url) { location.href = tuile.dataset.url; return; }
  try {
    const r = await fetch('/lancer/' + tuile.dataset.app, { method: 'POST', headers: { 'X-Mes-Outils': '1' } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.url) throw new Error(d.erreur || `erreur ${r.status}`);
    location.href = d.url;
  } catch (e) {
    tuile.classList.remove('ouvre');
    const arret = e instanceof TypeError; // le serveur de l'accueil ne répond plus
    dire(arret ? 'Mes outils ne répond plus : fermez cette fenêtre et rouvrez « Mes outils » depuis le Bureau.'
      : `${nom} n'a pas pu s'ouvrir, réessayez dans un instant. Détail : ${e.message}`, true);
  }
}
for (const t of tuiles) t.addEventListener('click', () => lancer(t));

// Retour par le bouton « précédent » : la case n'est plus « en ouverture »
addEventListener('pageshow', () => tuiles.forEach((t) => t.classList.remove('ouvre')));

montrerVue();
// Raccourcis du menu Démarrer : « Mes outils » s'ouvre puis va directement sur l'outil demandé
const demande = new URLSearchParams(location.search).get('ouvrir');
if (demande) {
  history.replaceState(null, '', location.pathname);
  const t = tuiles.find((x) => x.dataset.app === demande);
  if (t) lancer(t);
} else {
  champ.focus({ preventScroll: true });
}
