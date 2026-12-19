// Codes QR : interface. Le code est calculé par js/qr.js, dans la page : rien ne sort du PC.
'use strict';

const $ = (id) => document.getElementById(id);
const CLE = 'codes-qr:v1'; // réglages seulement : le contenu (mots de passe Wi-Fi compris) n'est jamais enregistré
const NOM_CORRECTION = { L: 'faible', M: 'moyenne', Q: 'haute', H: 'maximale' };
const POURCENT = { L: 7, M: 15, Q: 25, H: 30 };
const NOM_MARGE = { 0: 'sans marge', 2: 'marge fine', 4: 'marge normale', 6: 'marge large' };
const REPOS = 'Ctrl+S enregistre le PNG';

const r = {
  type: $('type'), correction: $('correction'), marge: $('marge'), encre: $('encre'), fond: $('fond'),
  transparent: $('transparent'), taille: $('taille'), scene: $('scene'), infos: $('infos'), jauge: $('jauge'),
  alerte: $('alerte'), message: $('message'), resume: $('resume'),
};
const etat = { code: null, texte: '', logo: null };
let minuteur;

// ---------- Contenu selon le type ----------
const echapWifi = (s) => s.replace(/([\\;,:"])/g, '\\$1');
const echapVcard = (s) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const val = (id) => $(id).value.trim();
const numero = (s) => s.replace(/[^\d+]/g, '');
// « www.site.fr » sans protocole : certains lecteurs l'affichent comme du simple texte
const lienPropre = (t) => (/^www\.\S+$/i.test(t) ? 'https://' + t : t);

const CONTENUS = {
  lien: () => lienPropre($('lien').value.trim()),
  wifi: () => {
    const nom = $('wifi-nom').value;
    if (!nom) return '';
    const secu = $('wifi-secu').value;
    let s = `WIFI:T:${secu};S:${echapWifi(nom)};`;
    if (secu !== 'nopass') s += `P:${echapWifi($('wifi-mdp').value)};`;
    if ($('wifi-cache').checked) s += 'H:true;';
    return s + ';';
  },
  contact: () => {
    const p = val('c-prenom'), n = val('c-nom'), tel = val('c-tel'), mail = val('c-mail'), org = val('c-org'), site = val('c-site');
    if (!(p || n || tel || mail || org || site)) return '';
    const l = ['BEGIN:VCARD', 'VERSION:3.0', `N:${echapVcard(n)};${echapVcard(p)};;;`,
      `FN:${echapVcard([p, n].filter(Boolean).join(' ') || org || tel || mail)}`];
    if (org) l.push(`ORG:${echapVcard(org)}`);
    if (tel) l.push(`TEL;TYPE=CELL:${numero(tel)}`);
    if (mail) l.push(`EMAIL:${echapVcard(mail)}`);
    if (site) l.push(`URL:${echapVcard(lienPropre(site))}`);
    l.push('END:VCARD');
    return l.join('\r\n');
  },
  email: () => {
    const adr = val('m-adr');
    if (!adr) return '';
    const q = [];
    if (val('m-objet')) q.push('subject=' + encodeURIComponent(val('m-objet')));
    if (val('m-texte')) q.push('body=' + encodeURIComponent(val('m-texte')));
    return 'mailto:' + adr + (q.length ? '?' + q.join('&') : '');
  },
  sms: () => { const n = numero(val('s-num')); return n ? `SMSTO:${n}:${val('s-texte')}` : ''; },
  tel: () => { const n = numero(val('t-num')); return n ? 'tel:' + n : ''; },
};
const VIDE = {
  lien: 'Tapez un lien ou un texte', wifi: 'Indiquez le nom du réseau', contact: 'Remplissez au moins un champ',
  email: "Indiquez l'adresse", sms: 'Indiquez le numéro', tel: 'Indiquez le numéro',
};

// ---------- Dessin ----------
function reglages() {
  return {
    correction: etat.logo ? 'H' : r.correction.value,
    marge: +r.marge.value,
    encre: r.encre.value,
    fond: r.transparent.checked ? null : r.fond.value,
    taille: +r.taille.value,
  };
}

// Carré laissé libre au centre pour l'image : même parité que le code pour rester centré sur la grille
function zoneLogo(taille) {
  if (!etat.logo) return null;
  let cote = Math.round(taille * 0.24);
  if (cote % 2 !== taille % 2) cote++;
  return { debut: (taille - cote) / 2, cote };
}
const dansZone = (z, x, y) => z && x >= z.debut && x < z.debut + z.cote && y >= z.debut && y < z.debut + z.cote;

function chemin(code, marge, zone) {
  let d = '';
  for (let y = 0; y < code.taille; y++) {
    for (let x = 0; x < code.taille;) {
      if (!code.sombre(x, y) || dansZone(zone, x, y)) { x++; continue; }
      let fin = x;
      while (fin < code.taille && code.sombre(fin, y) && !dansZone(zone, fin, y)) fin++;
      d += `M${x + marge} ${y + marge}h${fin - x}v1h${x - fin}z`;
      x = fin;
    }
  }
  return d;
}

function svgCode(code, o, exporter = false) {
  const n = code.taille + 2 * o.marge;
  const zone = zoneLogo(code.taille);
  const dim = exporter ? ` width="${n * 10}" height="${n * 10}"` : '';
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}"${dim} shape-rendering="crispEdges" role="img" aria-label="Code QR">`;
  if (o.fond) s += `<rect width="${n}" height="${n}" fill="${o.fond}"/>`;
  s += `<path fill="${o.encre}" d="${chemin(code, o.marge, zone)}"/>`;
  if (zone) {
    const p = zone.debut + o.marge + 0.6, c = zone.cote - 1.2;
    s += `<image href="${etat.logo.url}" x="${p}" y="${p}" width="${c}" height="${c}" preserveAspectRatio="xMidYMid meet"/>`;
  }
  return s + '</svg>';
}

function png(code, o) {
  const n = code.taille + 2 * o.marge;
  const cv = document.createElement('canvas');
  cv.width = cv.height = o.taille;
  const ctx = cv.getContext('2d');
  const k = o.taille / n;
  const px = (v) => Math.round(v * k); // bords arrondis au pixel : pas de liseré entre les modules
  if (o.fond) { ctx.fillStyle = o.fond; ctx.fillRect(0, 0, o.taille, o.taille); }
  ctx.fillStyle = o.encre;
  const zone = zoneLogo(code.taille);
  for (let y = 0; y < code.taille; y++) {
    for (let x = 0; x < code.taille; x++) {
      if (!code.sombre(x, y) || dansZone(zone, x, y)) continue;
      const x0 = px(x + o.marge), y0 = px(y + o.marge);
      ctx.fillRect(x0, y0, px(x + o.marge + 1) - x0, px(y + o.marge + 1) - y0);
    }
  }
  if (zone) {
    const img = etat.logo.img;
    const boite = (zone.cote - 1.2) * k;
    const e = Math.min(boite / img.naturalWidth, boite / img.naturalHeight);
    const w = img.naturalWidth * e, h = img.naturalHeight * e;
    const centre = (o.marge + code.taille / 2) * k;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, centre - w / 2, centre - h / 2, w, h);
  }
  return new Promise((ok) => cv.toBlob(ok, 'image/png'));
}

// ---------- Contrôles ----------
function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function avertissement(code, o) {
  if (o.fond) {
    const le = luminance(o.encre), lf = luminance(o.fond);
    if (le > lf) return ['Code plus clair que le fond : beaucoup de lecteurs ne le lisent pas.', true];
    if ((lf + 0.05) / (le + 0.05) < 3) return ['Contraste faible entre le code et le fond : il risque d\'être illisible.', true];
  }
  const n = code.taille + 2 * o.marge;
  if (o.taille / n < 3) return [`Pour ce code, choisissez un PNG d'au moins ${Math.ceil((n * 3) / 256) * 256} px.`, false];
  if (code.version > 25) return ['Code très dense : un texte plus court ou un lien le rendra plus facile à scanner.', false];
  if (etat.logo) return ['Image au centre : correction maximale imposée pour que le code reste lisible.', false];
  if (o.marge === 0) return ['Sans marge : laissez un espace clair autour du code une fois imprimé.', false];
  return ['', false];
}

function alerte(texte, erreur) {
  r.alerte.textContent = texte;
  r.alerte.classList.toggle('info', !erreur);
}

function dire(texte, erreur = false) {
  r.message.textContent = texte;
  r.message.classList.toggle('ok', !erreur);
  clearTimeout(minuteur);
  minuteur = setTimeout(() => { r.message.textContent = REPOS; r.message.classList.remove('ok'); }, 4000);
}

function actions(actif) {
  for (const id of ['png', 'svg', 'copier']) $(id).disabled = !actif;
}

function vide(texte) {
  r.scene.innerHTML = '<div class="vide"><svg viewBox="0 0 7 7" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M0 0h7v7H0zM1 1v5h5V1zM2 2h3v3H2z"/></svg><span></span></div>';
  r.scene.querySelector('span').textContent = texte;
}

function mettreAJour() {
  const type = r.type.value;
  const o = reglages();
  etat.texte = CONTENUS[type]();
  r.correction.disabled = !!etat.logo;
  r.resume.textContent = `${NOM_CORRECTION[o.correction]} · ${NOM_MARGE[o.marge]} · ${o.taille} px`;

  if (!etat.texte) {
    etat.code = null;
    vide(VIDE[type]);
    r.infos.textContent = '—';
    r.jauge.style.width = '0';
    alerte('', false);
    return actions(false);
  }
  try {
    etat.code = QR.generer(etat.texte, { correction: o.correction });
  } catch (e) {
    if (!e.trop) throw e;
    etat.code = null;
    vide('Trop long');
    const octets = new TextEncoder().encode(etat.texte).length;
    r.infos.textContent = `${octets} octets`;
    r.jauge.style.width = '100%';
    r.jauge.classList.add('plein');
    const max = QR.capaciteMax(o.correction) - 3; // en-tête du mode octets
    alerte(`Trop long pour un code QR : ${octets.toLocaleString('fr-FR')} octets pour ${max.toLocaleString('fr-FR')} au maximum avec cette correction${etat.logo ? ' (imposée par l\'image)' : ''}.`, true);
    return actions(false);
  }
  const c = etat.code;
  r.scene.innerHTML = svgCode(c, o);
  r.scene.firstChild.classList.toggle('transparent', !o.fond);
  r.infos.textContent = `Version ${c.version} · ${c.taille} × ${c.taille} modules · correction ${NOM_CORRECTION[c.correction]} (${POURCENT[c.correction]} %)`;
  const part = c.octets / QR.capaciteMax(c.correction);
  r.jauge.style.width = `${Math.max(2, Math.round(part * 100))}%`;
  r.jauge.classList.toggle('plein', part > 0.9);
  r.jauge.parentElement.title = `${c.octets} octets sur ${QR.capaciteMax(c.correction)} possibles`;
  alerte(...avertissement(c, o));
  actions(true);
}

function nomFichier(ext) {
  const t = r.type.value;
  let base = {
    wifi: 'wifi-' + $('wifi-nom').value,
    contact: 'contact-' + [val('c-prenom'), val('c-nom')].join('-'),
    email: 'email-' + val('m-adr').split('@')[0],
    sms: 'sms', tel: 'tel',
  }[t] ?? etat.texte.replace(/^https?:\/\/(www\.)?/i, '');
  base = base.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return `qr-${base || 'code'}.${ext}`;
}

function telecharger(blob, nom) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: nom });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  dire(`Enregistré dans Téléchargements : ${nom}`);
}

async function enregistrerPNG() {
  if (!etat.code) return;
  telecharger(await png(etat.code, reglages()), nomFichier('png'));
}

function enregistrerSVG() {
  if (!etat.code) return;
  const s = '<?xml version="1.0" encoding="UTF-8"?>\n' + svgCode(etat.code, reglages(), true);
  telecharger(new Blob([s], { type: 'image/svg+xml' }), nomFichier('svg'));
}

async function copier() {
  if (!etat.code) return;
  try {
    const blob = await png(etat.code, reglages());
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    dire('Image copiée : collez-la avec Ctrl+V');
  } catch {
    dire('Copie refusée ici : enregistrez plutôt le PNG', true);
  }
}

// Image au centre : réduite à 512 px pour garder des fichiers légers
function chargerLogo(fichier) {
  const url = URL.createObjectURL(fichier);
  const img = new Image();
  img.onload = () => {
    const e = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.naturalWidth * e));
    cv.height = Math.max(1, Math.round(img.naturalHeight * e));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(url);
    const propre = new Image();
    propre.onload = () => {
      etat.logo = { url: propre.src, img: propre, nom: fichier.name };
      afficherLogo();
      mettreAJour();
    };
    propre.src = cv.toDataURL('image/png');
  };
  img.onerror = () => { URL.revokeObjectURL(url); dire('Cette image ne peut pas être lue', true); };
  img.src = url;
}

function afficherLogo() {
  // Avec une image, la liste affiche la correction imposée ; le choix d'avant revient quand on la retire
  if (etat.logo && !r.correction.dataset.avant) { r.correction.dataset.avant = r.correction.value; r.correction.value = 'H'; }
  if (!etat.logo && r.correction.dataset.avant) { r.correction.value = r.correction.dataset.avant; delete r.correction.dataset.avant; }
  const boite = document.querySelector('.logo');
  boite.querySelector('.nom')?.remove();
  $('logo-retirer').hidden = !etat.logo;
  $('logo-choisir').textContent = etat.logo ? 'Changer…' : 'Choisir…';
  if (etat.logo) {
    const s = document.createElement('span');
    s.className = 'nom';
    s.textContent = etat.logo.nom;
    boite.append(s);
  }
}

// ---------- Réglages mémorisés ----------
function sauver() {
  try {
    localStorage.setItem(CLE, JSON.stringify({
      type: r.type.value, correction: r.correction.dataset.avant || r.correction.value, marge: r.marge.value, encre: r.encre.value,
      fond: r.fond.value, transparent: r.transparent.checked, taille: r.taille.value,
      apparence: document.querySelector('.apparence').open,
    }));
  } catch { /* stockage indisponible : tant pis */ }
}

function restaurer() {
  let s;
  try { s = JSON.parse(localStorage.getItem(CLE) || '{}'); } catch { s = {}; }
  for (const k of ['type', 'correction', 'marge', 'encre', 'fond', 'taille']) {
    if (s[k] == null) continue;
    const el = r[k];
    if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === s[k])) continue;
    el.value = s[k];
  }
  r.transparent.checked = !!s.transparent;
  document.querySelector('.apparence').open = !!s.apparence;
}

function montrerType() {
  for (const f of document.querySelectorAll('.formulaire')) f.hidden = f.dataset.type !== r.type.value;
}

// ---------- Événements ----------
document.querySelector('.panneau').addEventListener('input', (e) => {
  if (e.target.id === 'logo-fichier') return;
  if (e.target === r.type) {
    montrerType();
    document.querySelector(`.formulaire[data-type="${r.type.value}"] input, .formulaire[data-type="${r.type.value}"] textarea`)?.focus();
  }
  mettreAJour();
  sauver();
});
document.querySelector('.apparence').addEventListener('toggle', sauver);

document.querySelector('.voir').addEventListener('click', (e) => {
  const champ = $('wifi-mdp');
  const voir = champ.type === 'password';
  champ.type = voir ? 'text' : 'password';
  e.currentTarget.textContent = voir ? 'Masquer' : 'Afficher';
  e.currentTarget.setAttribute('aria-pressed', voir);
});

$('logo-choisir').addEventListener('click', () => $('logo-fichier').click());
$('logo-fichier').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (f) chargerLogo(f);
  e.target.value = '';
});
$('logo-retirer').addEventListener('click', () => { etat.logo = null; afficherLogo(); mettreAJour(); });

$('png').addEventListener('click', enregistrerPNG);
$('svg').addEventListener('click', enregistrerSVG);
$('copier').addEventListener('click', copier);
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); enregistrerPNG(); }
});

restaurer();
montrerType();
mettreAJour();
document.querySelector(`.formulaire[data-type="${r.type.value}"] input, .formulaire[data-type="${r.type.value}"] textarea`)?.focus();
