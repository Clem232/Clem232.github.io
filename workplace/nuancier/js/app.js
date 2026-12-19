'use strict';
/* Nuancier — interface : source image, inspecteur de couleur, palettes. */
(() => {
  const C = Couleur;
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const racine = document.documentElement;

  /* =================== État =================== */
  const CLE = 'nuancier:v1';
  const FONDS = [{ v: 'papier', label: 'Papier' }, { v: 'ardoise', label: 'Ardoise' }, { v: 'gris', label: 'Gris neutre' }];
  const NOMBRES = [3, 4, 5, 6, 7, 8, 10, 12];
  const nouvelId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const texteCourt = (s, n = 60) => String(s).replace(/[\r\n\t]+/g, ' ').trim().slice(0, n);

  function nettoyerPalette(p, nouvelleId = false) {
    if (!p || typeof p !== 'object') return null;
    const vus = new Set(), couleurs = [];
    for (const c of Array.isArray(p.couleurs) ? p.couleurs : []) {
      const brut = typeof c === 'string' ? c : c && typeof c.hex === 'string' ? c.hex : null;
      const rgb = brut && C.lire(brut);
      if (!rgb) continue;
      const hex = C.hex(rgb);
      if (vus.has(hex)) continue;
      vus.add(hex);
      const nom = c && typeof c.nom === 'string' && c.nom.trim() ? texteCourt(c.nom) : C.nomProche(rgb).nom;
      couleurs.push({ hex, nom });
    }
    const id = !nouvelleId && typeof p.id === 'string' && p.id ? p.id : nouvelId();
    const nom = typeof p.nom === 'string' && p.nom.trim() ? texteCourt(p.nom) : 'Palette';
    return { id, nom, couleurs };
  }
  function nouvelEtat() {
    const id = nouvelId();
    return { palettes: [{ id, nom: 'Ma palette', couleurs: [] }], active: id, courante: '#E4572E', fond: 'papier', nombre: 6, ordre: 'presence', harmonie: 'complementaire' };
  }
  function charger() {
    const d = nouvelEtat();
    let e = null;
    try { e = JSON.parse(localStorage.getItem(CLE)); } catch { /* stockage indisponible */ }
    if (!e || typeof e !== 'object') return d;
    const palettes = (Array.isArray(e.palettes) ? e.palettes : []).map(p => nettoyerPalette(p)).filter(Boolean);
    if (!palettes.length) return d;
    return {
      palettes,
      active: palettes.some(p => p.id === e.active) ? e.active : palettes[0].id,
      courante: C.normaliser(e.courante) || d.courante,
      fond: FONDS.some(f => f.v === e.fond) ? e.fond : d.fond,
      nombre: NOMBRES.includes(+e.nombre) ? +e.nombre : d.nombre,
      ordre: C.ORDRES.some(o => o.v === e.ordre) ? e.ordre : d.ordre,
      harmonie: C.HARMONIES.some(h => h.v === e.harmonie) ? e.harmonie : d.harmonie,
    };
  }

  let etat = charger();
  let source = null;          // image analysée
  let extraits = [];          // couleurs dominantes
  let annulable = null;       // instantané pour « Annuler »
  let nomEnAttente = '';      // nom tapé avant d'ajouter la couleur
  let baseHarmonie = etat.courante;
  let cleHarmonie = '';

  const palette = () => etat.palettes.find(p => p.id === etat.active) || etat.palettes[0];
  const indexCourante = () => palette().couleurs.findIndex(c => c.hex === etat.courante);

  let minuteurSauve = 0;
  function sauverMaintenant() {
    clearTimeout(minuteurSauve);
    try { localStorage.setItem(CLE, JSON.stringify(etat)); } catch { /* plein ou bloqué */ }
  }
  function sauver() { clearTimeout(minuteurSauve); minuteurSauve = setTimeout(sauverMaintenant, 200); }
  window.addEventListener('pagehide', sauverMaintenant);

  /* =================== Utilitaires =================== */
  function el(tag, props, ...enfants) {
    const n = document.createElement(tag);
    if (props) for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'vars') for (const [p, x] of Object.entries(v)) n.style.setProperty(p, x);
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const e of enfants.flat()) if (e != null && e !== false) n.append(e);
    return n;
  }
  function icone(chemin) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 14 14');
    s.setAttribute('class', 'ico');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = chemin;
    return s;
  }
  const CROIX = '<path d="M3.5 3.5l7 7M10.5 3.5l-7 7"/>';
  const estSaisie = n => !!n && (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA' || n.isContentEditable);
  const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
  const pourcent = p => (p < 0.01 ? '<1' : Math.round(p * 100)) + ' %';
  const slug = s => {
    const r = String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'couleur';
    return /^\d/.test(r) ? 'c-' + r : r;
  };

  /* ---------- Toast ---------- */
  let minuteurToast = 0;
  function toast(message, action) {
    const t = $('#toast');
    const cacher = () => t.classList.remove('visible');
    t.replaceChildren(el('span', { text: message }));
    if (action) t.append(el('button', { class: 'toast-action', type: 'button', text: action.label, onclick: () => { cacher(); action.action(); } }));
    t.classList.add('visible');
    clearTimeout(minuteurToast);
    minuteurToast = setTimeout(cacher, action ? 6000 : 2200);
  }

  /* ---------- Presse-papiers ---------- */
  async function copier(texte) {
    try { await navigator.clipboard.writeText(texte); return true; } catch {
      const ta = el('textarea', { style: 'position:fixed;opacity:0;left:-99px' });
      ta.value = texte;
      document.body.append(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
      return ok;
    }
  }

  /* ---------- Téléchargement ---------- */
  function telecharger(nom, contenu, type = 'text/plain') {
    const blob = contenu instanceof Blob ? contenu : new Blob([contenu], { type: type + ';charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: nom });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  /* ---------- Menus déroulants ---------- */
  const menu = $('#menu');
  let menuSource = null;
  function ouvrirMenu(bouton, items) {
    if (menuSource === bouton) { fermerMenu(); return; }
    fermerMenu();
    menu.replaceChildren(...items.map(it => {
      if (it === '-') return el('div', { class: 'menu-sep' });
      if (it.titre) return el('div', { class: 'menu-titre', text: it.titre });
      return el('button', {
        class: 'menu-item' + (it.actif ? ' actif' : '') + (it.danger ? ' danger' : ''),
        type: 'button', role: 'menuitem', disabled: !!it.desactive,
        onclick: () => { fermerMenu(); it.action(); },
      },
      el('span', { class: 'menu-marque' }),
      el('span', { class: 'menu-label', text: it.label }),
      it.apercu ? el('span', { class: 'menu-apercu' }, it.apercu.slice(0, 10).map(h => el('i', { vars: { '--c': h } }))) : null,
      it.info != null ? el('span', { class: 'menu-info', text: String(it.info) }) : null);
    }));
    menu.hidden = false;
    const r = bouton.getBoundingClientRect();
    menu.style.minWidth = Math.min(r.width, innerWidth - r.left - 8) + 'px';
    let x = r.left, y = r.bottom + 4;
    if (x + menu.offsetWidth > innerWidth - 8) x = Math.max(8, innerWidth - 8 - menu.offsetWidth);
    if (y + menu.offsetHeight > innerHeight - 8) y = Math.max(8, r.top - 4 - menu.offsetHeight);
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';
    menuSource = bouton;
    bouton.classList.add('ouvert');
    bouton.setAttribute('aria-expanded', 'true');
    (menu.querySelector('.menu-item.actif:not(:disabled)') || menu.querySelector('.menu-item:not(:disabled)'))?.focus({ preventScroll: true });
  }
  function fermerMenu() {
    if (!menuSource) return;
    menu.hidden = true;
    menuSource.classList.remove('ouvert');
    menuSource.setAttribute('aria-expanded', 'false');
    menuSource = null;
  }
  document.addEventListener('pointerdown', e => {
    if (menuSource && !menu.contains(e.target) && !menuSource.contains(e.target)) fermerMenu();
  });
  window.addEventListener('resize', fermerMenu);
  window.addEventListener('blur', fermerMenu);
  menu.addEventListener('keydown', e => {
    const items = [...menu.querySelectorAll('.menu-item:not(:disabled)')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); const s = menuSource; fermerMenu(); s?.focus(); }
  });
  function choix(bouton, options, valeur, quand) {
    ouvrirMenu(bouton, options.map(o => ({ label: o.label, info: o.info, actif: o.v === valeur, action: () => quand(o.v) })));
  }

  /* ---------- Dialogue ---------- */
  const dialogue = $('#dialogue');
  function demander({ titre, message = '', valeur = '', ok = 'Valider', danger = false, saisie = true }) {
    return new Promise(resoudre => {
      $('#dlg-titre').textContent = titre;
      $('#dlg-message').textContent = message;
      const champ = $('#dlg-champ');
      champ.hidden = !saisie;
      champ.value = valeur;
      const bOk = $('#dlg-ok');
      bOk.textContent = ok;
      bOk.classList.toggle('danger', danger);
      bOk.classList.toggle('principal', !danger);
      dialogue.returnValue = '';
      dialogue.onclose = () => {
        const valide = dialogue.returnValue === 'ok';
        resoudre(!valide ? null : saisie ? (texteCourt(champ.value) || null) : true);
      };
      dialogue.showModal();
      if (saisie) { champ.focus(); champ.select(); } else bOk.focus();
    });
  }
  $('#dlg-annuler').addEventListener('click', () => dialogue.close(''));

  /* =================== Affichage =================== */
  function afficherReglages() {
    racine.dataset.fond = etat.fond;
    $('#sel-fond .select-valeur').textContent = FONDS.find(f => f.v === etat.fond).label;
    $('#sel-nombre .select-valeur').textContent = etat.nombre;
    $('#sel-ordre .select-valeur').textContent = C.ORDRES.find(o => o.v === etat.ordre).label;
    $('#sel-harmonie .select-valeur').textContent = C.HARMONIES.find(h => h.v === etat.harmonie).label;
  }

  function afficherCourante() {
    const hex = etat.courante, rgb = C.depuisHex(hex), p = palette(), i = indexCourante();
    racine.style.setProperty('--accent', hex);
    racine.style.setProperty('--accent-texte', C.texteLisible(rgb));

    $('#ech-hex').textContent = hex;
    $('#ech-tag').textContent = i >= 0 ? `Dans « ${p.nom} »` : 'Hors palette';
    const champNom = $('#ech-nom');
    champNom.placeholder = C.nomProche(rgb).nom;
    if (document.activeElement !== champNom) champNom.value = i >= 0 ? p.couleurs[i].nom : nomEnAttente;

    const bAjout = $('#btn-ajouter');
    bAjout.disabled = i >= 0;
    bAjout.textContent = i >= 0 ? 'Dans la palette' : 'Ajouter à la palette';

    $('#codes').replaceChildren(...C.formats(rgb).map(f => el('button', {
      class: 'code', type: 'button', title: `Copier : ${f.copie ?? f.valeur}`,
      onclick: e => copierCode(e.currentTarget, f.copie ?? f.valeur),
    }, el('span', { class: 'code-label', text: f.label }), el('span', { class: 'code-valeur', text: f.valeur }), el('span', { class: 'code-action', text: 'Copier' }))));

    afficherBits(rgb);
    afficherContraste(rgb);
    afficherHarmonie();
    afficherLogo();
    marquerSelection();
  }

  function copierCode(bouton, valeur) {
    copier(valeur).then(ok => {
      if (!ok) { toast('Copie impossible'); return; }
      bouton.classList.add('copie');
      bouton.querySelector('.code-action').textContent = 'Copié';
      setTimeout(() => {
        bouton.classList.remove('copie');
        const a = bouton.querySelector('.code-action');
        if (a) a.textContent = 'Copier';
      }, 1200);
    });
  }

  const CANAUX = [['R', 'r', 'var(--canal-r)'], ['G', 'g', 'var(--canal-g)'], ['B', 'b', 'var(--canal-b)']];
  function afficherBits(rgb) {
    const bins = C.binaire(rgb);
    $('#bits').replaceChildren(...CANAUX.map(([lettre, k, couleur], c) => {
      const v = rgb[k];
      return el('div', { class: 'canal', vars: { '--k': couleur } },
        el('div', { class: 'canal-tete' }, el('b', { text: lettre }), el('span', { text: `${v} · ${v.toString(16).toUpperCase().padStart(2, '0')}` })),
        el('div', { class: 'canal-bits' }, [...bins[c]].map((b, i) =>
          el('span', { class: 'bit' + (b === '1' ? ' un' : ''), title: `Bit ${7 - i} : vaut ${b === '1' ? 2 ** (7 - i) : 0}`, text: b }))));
    }));
  }

  function afficherContraste(rgb) {
    const tuile = (fond, classe, libelle) => {
      const r = C.contraste(rgb, fond), n = C.niveau(r);
      return el('div', { class: `tuile ${classe}`, title: `${libelle} : ${r.toFixed(2)}:1, ${n.texte}` },
        el('span', { class: 'tuile-aa', text: 'Aa' }),
        el('span', { class: 'tuile-info' },
          el('span', { text: `${r.toFixed(2)}:1` }),
          el('span', { class: 'tuile-niveau' + (n.ok ? '' : ' echec'), text: n.texte })));
    };
    $('#contraste').replaceChildren(tuile(C.BLANC, 'blanc', 'Texte sur blanc'), tuile({ r: 17, g: 17, b: 17 }, 'noir', 'Texte sur noir'));
  }

  const ECHELLE = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];
  function afficherHarmonie() {
    const cle = baseHarmonie + etat.harmonie;
    if (cle !== cleHarmonie) {
      cleHarmonie = cle;
      const ech = etat.harmonie === 'echelle';
      $('#harmonie').replaceChildren(...C.harmonies(C.depuisHex(baseHarmonie), etat.harmonie).map((c, i) => {
        const h = C.hex(c);
        return el('button', {
          class: 'harm', type: 'button', 'data-hex': h, vars: { '--c': h, '--t': C.texteLisible(c) },
          title: `${ech ? ECHELLE[i] + ' · ' : ''}${h}\nClic : inspecter · double-clic : ajouter`,
          onclick: () => definir(h, { harmonie: true }),
          ondblclick: () => ajouter(h),
        });
      }));
    }
    $$('#harmonie .harm').forEach(b => b.classList.toggle('actuelle', b.dataset.hex === etat.courante));
  }

  function afficherLogo() {
    const autres = palette().couleurs.map(c => c.hex).filter(h => h !== etat.courante);
    [...$('#logo').children].forEach((i, k) => { if (k) i.style.background = autres[k - 1] || ''; });
  }

  function afficherPalette() {
    const p = palette(), n = p.couleurs.length;
    $('#pal-nom').textContent = p.nom;
    $('#pal-compte').textContent = pluriel(n, 'couleur');
    const bande = $('#bande');
    bande.classList.toggle('vide', !n);
    bande.replaceChildren(...p.couleurs.map(c => el('span', { vars: { '--c': c.hex }, title: `${c.nom}  ${c.hex}`, onclick: () => definir(c.hex) })));
    $('#liste').replaceChildren(...(n
      ? p.couleurs.map(ligne)
      : [el('li', { class: 'liste-vide' }, 'Palette vide.', el('br'), 'Ajoutez la couleur courante, ou celles extraites d’une image.')]));
    $('#pied-info').textContent = pluriel(etat.palettes.length, 'palette');
    $('#btn-copier-hex').disabled = !n;
    afficherLogo();
    marquerSelection();
  }

  let glisse = null;
  function ligne(c, i) {
    const li = el('li', {
      class: 'ligne', draggable: 'true', 'data-hex': c.hex, vars: { '--c': c.hex }, title: 'Clic : inspecter · glisser : réordonner',
      onclick: e => { if (!e.target.closest('.ligne-suppr')) definir(c.hex); },
    },
    el('span', { class: 'poignee' }),
    el('span', { class: 'pastille' }),
    el('span', { class: 'ligne-nom', text: c.nom }),
    el('span', { class: 'ligne-hex', text: c.hex }),
    el('button', { class: 'ligne-suppr', type: 'button', title: 'Retirer de la palette', 'aria-label': `Retirer ${c.nom}`, onclick: () => retirer(i) }, icone(CROIX)));
    const cible = e => { const r = li.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
    li.addEventListener('dragstart', e => { glisse = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.hex); li.classList.add('glisse'); });
    li.addEventListener('dragend', () => { glisse = null; $$('#liste .ligne').forEach(l => l.classList.remove('glisse', 'cible-avant', 'cible-apres')); });
    li.addEventListener('dragover', e => {
      if (glisse == null) return;
      e.preventDefault();
      const apres = cible(e);
      li.classList.toggle('cible-avant', !apres);
      li.classList.toggle('cible-apres', apres);
    });
    li.addEventListener('dragleave', () => li.classList.remove('cible-avant', 'cible-apres'));
    li.addEventListener('drop', e => {
      if (glisse == null) return;
      e.preventDefault();
      e.stopPropagation();
      deplacer(glisse, i + (cible(e) ? 1 : 0));
    });
    return li;
  }

  function marquerSelection() {
    const h = etat.courante, dans = new Set(palette().couleurs.map(c => c.hex));
    $$('#liste .ligne').forEach(li => li.classList.toggle('sel', li.dataset.hex === h));
    $$('#extraits .ext').forEach(b => { b.classList.toggle('actif', b.dataset.hex === h); b.classList.toggle('dans', dans.has(b.dataset.hex)); });
    $$('#harmonie .harm').forEach(b => b.classList.toggle('actuelle', b.dataset.hex === h));
    const L = $('#liste'), s = L.querySelector('.ligne.sel');
    if (s) {
      const haut = s.offsetTop, bas = haut + s.offsetHeight;
      if (haut < L.scrollTop) L.scrollTop = haut - 6;
      else if (bas > L.scrollTop + L.clientHeight) L.scrollTop = bas - L.clientHeight + 6;
    }
  }

  function afficherExtraits() {
    const z = $('#extraits');
    $('#btn-tout-ajouter').disabled = !extraits.length;
    z.classList.toggle('serre', extraits.length > 8);
    if (!source) { z.replaceChildren(el('div', { class: 'extraits-vide', text: 'Les couleurs dominantes de l’image apparaîtront ici.' })); return; }
    if (!extraits.length) { z.replaceChildren(el('div', { class: 'extraits-vide', text: 'Image entièrement transparente : aucune couleur à extraire.' })); return; }
    z.replaceChildren(...extraits.map(e => el('button', {
      class: 'ext', type: 'button', 'data-hex': e.hex, vars: { '--c': e.hex, '--t': C.texteLisible(e.rgb) },
      title: `${e.hex} · ${pourcent(e.part)} de l’image\nClic : inspecter · double-clic : ajouter`,
      onclick: () => definir(e.hex),
      ondblclick: () => ajouter(e.hex),
    },
    el('span', { class: 'ext-c' }),
    el('span', { class: 'ext-pied' }, el('span', { class: 'ext-hex', text: extraits.length > 8 ? e.hex.slice(1) : e.hex }), el('span', { class: 'ext-part', text: pourcent(e.part) })))));
    marquerSelection();
  }

  function toutAfficher() {
    afficherReglages();
    afficherPalette();
    afficherCourante();
    afficherExtraits();
  }

  /* =================== Actions sur la couleur =================== */
  function definir(hex, { saisie = false, harmonie = false } = {}) {
    hex = C.normaliser(hex);
    if (!hex) return;
    if (hex !== etat.courante) nomEnAttente = '';
    etat.courante = hex;
    if (!harmonie) baseHarmonie = hex;
    if (!saisie) { const s = $('#saisie'); s.value = ''; s.classList.remove('invalide'); }
    afficherCourante();
    sauver();
  }

  function ajouter(hex = etat.courante) {
    hex = C.normaliser(hex);
    if (!hex) return;
    const p = palette();
    if (p.couleurs.some(c => c.hex === hex)) {
      if (hex !== etat.courante) definir(hex);
      toast(`Déjà dans « ${p.nom} »`);
      return;
    }
    const nom = texteCourt((hex === etat.courante && nomEnAttente.trim()) || C.nomProche(C.depuisHex(hex)).nom);
    p.couleurs.push({ hex, nom });
    nomEnAttente = '';
    etat.courante = hex;
    afficherPalette();
    afficherCourante();
    sauver();
    toast(`${nom} ajoutée à « ${p.nom} »`);
  }

  function retirer(i) {
    const p = palette(), c = p.couleurs[i];
    if (!c) return;
    avecAnnulation(`${c.nom} retirée de la palette`, () => p.couleurs.splice(i, 1));
  }

  function deplacer(de, vers) {
    const cs = palette().couleurs;
    if (vers > de) vers--;
    if (vers === de || de < 0 || de >= cs.length) return;
    const [x] = cs.splice(de, 1);
    cs.splice(vers, 0, x);
    afficherPalette();
    sauver();
  }

  /* ---------- Annuler ---------- */
  function avecAnnulation(message, operation) {
    const avant = JSON.stringify({ palettes: etat.palettes, active: etat.active });
    operation();
    annulable = avant;
    afficherPalette();
    afficherCourante();
    sauver();
    toast(message, { label: 'Annuler', action: annuler });
  }
  function annuler() {
    if (!annulable) return;
    const d = JSON.parse(annulable);
    annulable = null;
    etat.palettes = d.palettes;
    etat.active = d.active;
    afficherPalette();
    afficherCourante();
    sauver();
    toast('Action annulée');
  }

  /* =================== Palettes =================== */
  function activer(id) {
    etat.active = id;
    nomEnAttente = '';
    afficherPalette();
    afficherCourante();
    sauver();
  }
  async function nouvellePalette() {
    const nom = await demander({ titre: 'Nouvelle palette', valeur: `Palette ${etat.palettes.length + 1}`, ok: 'Créer' });
    if (!nom) return;
    const p = { id: nouvelId(), nom, couleurs: [] };
    etat.palettes.push(p);
    activer(p.id);
  }
  async function renommer() {
    const p = palette();
    const nom = await demander({ titre: 'Renommer la palette', valeur: p.nom, ok: 'Renommer' });
    if (!nom) return;
    p.nom = nom;
    afficherPalette();
    afficherCourante();
    sauver();
  }
  function dupliquer() {
    const p = palette();
    const copie = { id: nouvelId(), nom: texteCourt(`${p.nom} (copie)`), couleurs: p.couleurs.map(c => ({ ...c })) };
    etat.palettes.splice(etat.palettes.indexOf(p) + 1, 0, copie);
    activer(copie.id);
    toast(`« ${copie.nom} » créée`);
  }
  function trier(mode) {
    const p = palette();
    avecAnnulation(mode === 'teinte' ? 'Palette triée par teinte' : 'Palette triée par luminosité', () => {
      const t = p.couleurs.map(c => ({ c, o: C.versOklch(C.depuisHex(c.hex)) }));
      const gris = x => x.o.C < 0.03;
      if (mode === 'teinte') t.sort((a, b) => (gris(a) - gris(b)) || (gris(a) ? b.o.L - a.o.L : a.o.h - b.o.h));
      else t.sort((a, b) => b.o.L - a.o.L);
      p.couleurs = t.map(x => x.c);
    });
  }
  function vider() {
    const p = palette();
    avecAnnulation(`« ${p.nom} » vidée`, () => { p.couleurs = []; });
  }
  async function supprimerPalette() {
    const p = palette(), n = p.couleurs.length;
    if (n) {
      const ok = await demander({
        titre: 'Supprimer la palette ?', saisie: false, ok: 'Supprimer', danger: true,
        message: `« ${p.nom} » et ses ${pluriel(n, 'couleur')} seront supprimées. Vous pourrez annuler juste après.`,
      });
      if (!ok) return;
    }
    avecAnnulation(`Palette « ${p.nom} » supprimée`, () => {
      const i = etat.palettes.indexOf(p);
      etat.palettes.splice(i, 1);
      if (!etat.palettes.length) etat.palettes.push({ id: nouvelId(), nom: 'Ma palette', couleurs: [] });
      etat.active = etat.palettes[Math.max(0, i - 1)].id;
    });
  }

  /* ---------- Export ---------- */
  function nomsUniques(couleurs) {
    const vus = new Map();
    return couleurs.map(c => {
      const b = slug(c.nom), n = (vus.get(b) || 0) + 1;
      vus.set(b, n);
      return n > 1 ? `${b}-${n}` : b;
    });
  }
  function exporter(format) {
    if (format === 'sauvegarde') {
      const date = new Date().toISOString().slice(0, 10);
      telecharger(`nuancier-sauvegarde-${date}.json`, JSON.stringify({
        format: 'nuancier-sauvegarde', version: 1, date: new Date().toISOString(),
        palettes: etat.palettes.map(({ nom, couleurs }) => ({ nom, couleurs })),
      }, null, 2), 'application/json');
      toast('Sauvegarde téléchargée');
      return;
    }
    const p = palette(), cs = p.couleurs;
    if (!cs.length) { toast('La palette est vide'); return; }
    if (format === 'png') { exporterPng(p); return; }
    const noms = nomsUniques(cs), titre = p.nom.replace(/\*\//g, ''), base = slug(p.nom);
    const rgb = h => C.depuisHex(h);
    let contenu = '', ext = format, type = 'text/plain';
    if (format === 'css') {
      contenu = `/* ${titre} (Nuancier) */\n:root {\n${cs.map((c, i) => `  --${noms[i]}: ${c.hex.toLowerCase()};`).join('\n')}\n}\n`;
      type = 'text/css';
    } else if (format === 'scss') {
      contenu = `// ${titre} (Nuancier)\n${cs.map((c, i) => `$${noms[i]}: ${c.hex.toLowerCase()};`).join('\n')}\n`;
    } else if (format === 'json') {
      contenu = JSON.stringify({
        format: 'nuancier-palette', version: 1, nom: p.nom,
        couleurs: cs.map(c => { const r = rgb(c.hex); return { nom: c.nom, hex: c.hex, rgb: [r.r, r.g, r.b] }; }),
      }, null, 2);
      type = 'application/json';
    } else if (format === 'gpl') {
      contenu = `GIMP Palette\nName: ${p.nom}\nColumns: ${Math.min(8, cs.length)}\n#\n` +
        cs.map(c => { const r = rgb(c.hex); return `${String(r.r).padStart(3)} ${String(r.g).padStart(3)} ${String(r.b).padStart(3)}\t${c.nom}`; }).join('\n') + '\n';
    } else if (format === 'txt') {
      ext = 'txt';
      contenu = `${p.nom}\n\n` + cs.map(c => { const r = rgb(c.hex); return `${c.hex}  ${`rgb(${r.r}, ${r.g}, ${r.b})`.padEnd(19)}  ${c.nom}`; }).join('\n') + '\n';
    }
    telecharger(`${base}.${ext}`, contenu, type);
    toast(`${base}.${ext} téléchargé`);
  }
  async function exporterPng(p) {
    try { await document.fonts.load('500 14px "JetBrains Mono"'); } catch { /* police système à défaut */ }
    const cs = p.couleurs, n = cs.length;
    const cols = n <= 5 ? n : n <= 8 ? 4 : n <= 12 ? 6 : 8, rangs = Math.ceil(n / cols);
    const cw = 220, cc = 200, ct = 74, g = 14, m = 44, tete = 86;
    const W = m * 2 + cols * cw + (cols - 1) * g;
    const H = m + tete + rangs * (cc + ct) + (rangs - 1) * g + m - 12;
    const s = 2, cv = el('canvas');
    cv.width = W * s; cv.height = H * s;
    const x = cv.getContext('2d');
    x.scale(s, s);
    const UI = 'Bahnschrift, "Segoe UI", sans-serif', MONO = '"JetBrains Mono", Consolas, monospace';
    const couper = (t, max) => { if (x.measureText(t).width <= max) return t; while (t.length > 1 && x.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; };
    x.fillStyle = '#F4F2EE'; x.fillRect(0, 0, W, H);
    if ('fontStretch' in x) x.fontStretch = 'condensed';
    x.fillStyle = '#17161A'; x.font = `700 36px ${UI}`;
    x.fillText(couper(p.nom.toUpperCase(), W - 2 * m), m, m + 32);
    if ('fontStretch' in x) x.fontStretch = 'normal';
    x.fillStyle = '#625E57'; x.font = `500 13px ${MONO}`;
    x.fillText(pluriel(n, 'couleur'), m, m + 58);
    cs.forEach((c, i) => {
      const X = m + (i % cols) * (cw + g), Y = m + tete + Math.floor(i / cols) * (cc + ct + g), r = C.depuisHex(c.hex);
      x.fillStyle = c.hex; x.fillRect(X, Y, cw, cc);
      x.strokeStyle = 'rgba(0,0,0,.08)'; x.lineWidth = 1; x.strokeRect(X + 0.5, Y + 0.5, cw - 1, cc - 1);
      x.fillStyle = '#17161A'; x.font = `600 16px ${UI}`; x.fillText(couper(c.nom, cw), X, Y + cc + 25);
      x.font = `500 13px ${MONO}`; x.fillText(c.hex, X, Y + cc + 46);
      x.fillStyle = '#625E57'; x.font = `400 11.5px ${MONO}`; x.fillText(`rgb(${r.r}, ${r.g}, ${r.b})`, X, Y + cc + 64);
    });
    cv.toBlob(b => { if (b) { telecharger(`${slug(p.nom)}.png`, b); toast(`${slug(p.nom)}.png téléchargé`); } }, 'image/png');
  }

  /* ---------- Import ---------- */
  function importerFichier(f) {
    if (f.size > 5e6) { toast(`${f.name} : fichier trop gros`); return; }
    f.text().then(t => importerTexte(f.name, t)).catch(() => toast(`Lecture impossible : ${f.name}`));
  }
  function importerTexte(nomFichier, texte) {
    const base = texteCourt(nomFichier.replace(/\.[^.]+$/, '')) || 'Import';
    let brutes = null;
    try {
      const d = JSON.parse(texte);
      if (d && Array.isArray(d.palettes)) brutes = d.palettes;
      else if (d && Array.isArray(d.couleurs)) brutes = [{ nom: d.nom || base, couleurs: d.couleurs }];
      else if (Array.isArray(d)) brutes = [{ nom: base, couleurs: d }];
    } catch { /* pas du JSON */ }
    if (!brutes && /^\s*GIMP Palette/i.test(texte)) {
      const nom = texte.match(/^Name:\s*(.+)$/mi);
      const couleurs = [];
      for (const l of texte.split(/\r?\n/)) {
        const m = l.match(/^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(.*))?$/);
        if (m && [m[1], m[2], m[3]].every(v => +v <= 255)) couleurs.push({ hex: C.hex({ r: +m[1], g: +m[2], b: +m[3] }), nom: (m[4] || '').trim() });
      }
      brutes = [{ nom: nom ? nom[1] : base, couleurs }];
    }
    if (!brutes) {
      const couleurs = [];
      for (const m of texte.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b|rgba?\([^)]{5,40}\)|hsla?\([^)]{5,40}\)/gi)) {
        const rgb = C.lire(m[0]);
        if (rgb) couleurs.push(C.hex(rgb));
      }
      brutes = [{ nom: base, couleurs }];
    }
    const propres = brutes.slice(0, 200).map(p => nettoyerPalette(p, true)).filter(p => p && p.couleurs.length);
    if (!propres.length) { toast(`Aucune couleur trouvée dans ${nomFichier}`); return; }
    const total = propres.reduce((s, p) => s + p.couleurs.length, 0);
    avecAnnulation(propres.length > 1 ? `${propres.length} palettes importées` : `« ${propres[0].nom} » importée : ${pluriel(total, 'couleur')}`, () => {
      etat.palettes.push(...propres);
      etat.active = propres[0].id;
    });
  }

  /* =================== Source image =================== */
  const scene = $('#scene'), toile = $('#toile'), loupe = $('#loupe'), loupeCtx = $('#loupe-toile').getContext('2d');
  let cadre = null;

  async function chargerImage(fichier) {
    if (!fichier || !/^image\//.test(fichier.type)) return;
    const url = URL.createObjectURL(fichier);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const ow = img.naturalWidth || 300, oh = img.naturalHeight || 150;
      const e = Math.min(1, 4096 / Math.max(ow, oh));
      const w = Math.max(1, Math.round(ow * e)), h = Math.max(1, Math.round(oh * e));
      const cv = el('canvas');
      cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      // version réduite pour l'extraction
      const r = Math.min(1, 200 / Math.max(w, h));
      const mw = Math.max(1, Math.round(w * r)), mh = Math.max(1, Math.round(h * r));
      const mini = el('canvas');
      mini.width = mw; mini.height = mh;
      const mctx = mini.getContext('2d', { willReadFrequently: true });
      mctx.imageSmoothingQuality = 'high';
      mctx.drawImage(cv, 0, 0, mw, mh);
      const donnees = mctx.getImageData(0, 0, mw, mh).data;
      let transparent = false;
      for (let i = 3; i < donnees.length; i += 4) if (donnees[i] < 250) { transparent = true; break; }
      source = { canvas: cv, ctx, w, h, ow, oh, nom: fichier.name || 'Image collée', donnees, transparent };
      scene.classList.add('pleine');
      $('#btn-fermer-image').hidden = false;
      $('#info-source').textContent = `${source.nom} · ${ow} × ${oh}`;
      $('#info-source').title = source.nom;
      dessinerSource();
      extraire();
    } catch {
      toast('Impossible de lire cette image');
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  function fermerImage() {
    source = null;
    extraits = [];
    cadre = null;
    scene.classList.remove('pleine');
    $('#btn-fermer-image').hidden = true;
    $('#info-source').textContent = '';
    loupe.hidden = true;
    dessinerSource();
    afficherExtraits();
  }
  function extraire() {
    extraits = source ? C.extraire(source.donnees, etat.nombre, etat.ordre) : [];
    afficherExtraits();
  }

  function dessinerSource() {
    const dpr = window.devicePixelRatio || 1, W = scene.clientWidth, H = scene.clientHeight;
    toile.width = Math.max(1, Math.round(W * dpr));
    toile.height = Math.max(1, Math.round(H * dpr));
    toile.style.width = W + 'px';
    toile.style.height = H + 'px';
    const ctx = toile.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!source) { cadre = null; return; }
    const marge = 18;
    const e = Math.min((W - 2 * marge) / source.w, (H - 2 * marge) / source.h);
    if (!(e > 0)) { cadre = null; return; }
    const w = source.w * e, h = source.h * e, x = Math.round((W - w) / 2), y = Math.round((H - h) / 2);
    if (source.transparent) {
      const st = getComputedStyle(racine), t = 8;
      ctx.save();
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      ctx.fillStyle = st.getPropertyValue('--panneau'); ctx.fillRect(x, y, w, h);
      ctx.fillStyle = st.getPropertyValue('--damier');
      for (let j = 0; j * t < h; j++) for (let i = j % 2; i * t < w; i += 2) ctx.fillRect(x + i * t, y + j * t, t, t);
      ctx.restore();
    }
    ctx.imageSmoothingEnabled = e < 1;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source.canvas, x, y, w, h);
    cadre = { x, y, e };
  }
  new ResizeObserver(() => dessinerSource()).observe(scene);

  function pixelSous(ev) {
    if (!source || !cadre) return null;
    const r = toile.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top;
    const ix = Math.floor((mx - cadre.x) / cadre.e), iy = Math.floor((my - cadre.y) / cadre.e);
    if (ix < 0 || iy < 0 || ix >= source.w || iy >= source.h) return null;
    const d = source.ctx.getImageData(ix, iy, 1, 1).data;
    return { ix, iy, mx, my, hex: C.hex({ r: d[0], g: d[1], b: d[2] }), alpha: d[3] };
  }
  toile.addEventListener('pointermove', ev => {
    const p = pixelSous(ev);
    if (!p) { loupe.hidden = true; toile.style.cursor = ''; return; }
    toile.style.cursor = 'crosshair';
    loupeCtx.imageSmoothingEnabled = false;
    loupeCtx.clearRect(0, 0, 11, 11);
    loupeCtx.drawImage(source.canvas, p.ix - 5, p.iy - 5, 11, 11, 0, 0, 11, 11);
    $('#loupe-c').style.setProperty('--c', p.hex);
    $('#loupe-hex').textContent = p.alpha === 0 ? 'vide' : p.hex;
    $('#loupe-xy').textContent = `${Math.round(p.ix / (source.w / source.ow))},${Math.round(p.iy / (source.h / source.oh))}`;
    loupe.hidden = false;
    const W = scene.clientWidth, H = scene.clientHeight, lw = loupe.offsetWidth, lh = loupe.offsetHeight;
    let x = p.mx + 18, y = p.my + 18;
    if (x + lw > W - 4) x = p.mx - 18 - lw;
    if (y + lh > H - 4) y = p.my - 18 - lh;
    loupe.style.transform = `translate(${Math.max(4, x)}px, ${Math.max(4, y)}px)`;
  });
  toile.addEventListener('pointerleave', () => { loupe.hidden = true; });
  toile.addEventListener('click', ev => {
    const p = pixelSous(ev);
    if (!p) return;
    if (p.alpha === 0) { toast('Pixel transparent'); return; }
    definir(p.hex);
  });

  /* =================== Branchements =================== */
  // Réglages
  $('#sel-fond').addEventListener('click', e => choix(e.currentTarget, FONDS, etat.fond, v => { etat.fond = v; afficherReglages(); dessinerSource(); sauver(); }));
  $('#sel-nombre').addEventListener('click', e => choix(e.currentTarget, NOMBRES.map(n => ({ v: n, label: pluriel(n, 'couleur') })), etat.nombre, v => { etat.nombre = v; afficherReglages(); extraire(); sauver(); }));
  $('#sel-ordre').addEventListener('click', e => choix(e.currentTarget, C.ORDRES, etat.ordre, v => { etat.ordre = v; afficherReglages(); extraire(); sauver(); }));
  $('#sel-harmonie').addEventListener('click', e => choix(e.currentTarget, C.HARMONIES, etat.harmonie, v => { etat.harmonie = v; afficherReglages(); afficherHarmonie(); sauver(); }));

  // Source
  const ouvrirFichierImage = () => $('#fichier-image').click();
  $('#btn-ouvrir').addEventListener('click', ouvrirFichierImage);
  $('#btn-ouvrir-2').addEventListener('click', ouvrirFichierImage);
  $('#fichier-image').addEventListener('change', e => { chargerImage(e.target.files[0]); e.target.value = ''; });
  $('#btn-fermer-image').addEventListener('click', fermerImage);
  $('#btn-tout-ajouter').addEventListener('click', () => {
    const p = palette(), nouvelles = extraits.filter(e => !p.couleurs.some(c => c.hex === e.hex));
    if (!nouvelles.length) { toast('Toutes ces couleurs sont déjà dans la palette'); return; }
    avecAnnulation(`${pluriel(nouvelles.length, 'couleur')} ajoutée${nouvelles.length > 1 ? 's' : ''} à « ${p.nom} »`, () => {
      for (const e of nouvelles) p.couleurs.push({ hex: e.hex, nom: C.nomProche(e.rgb).nom });
    });
  });
  if ('EyeDropper' in window) {
    const b = $('#btn-pipette');
    b.hidden = false;
    b.addEventListener('click', async () => {
      try {
        const r = await new window.EyeDropper().open();
        const rgb = C.lire(r.sRGBHex);
        if (rgb) definir(C.hex(rgb));
      } catch { /* annulé */ }
    });
  }

  // Inspecteur
  const champNom = $('#ech-nom');
  champNom.addEventListener('input', () => {
    const i = indexCourante();
    if (i < 0) { nomEnAttente = champNom.value; return; }
    const v = texteCourt(champNom.value);
    if (!v) return;
    palette().couleurs[i].nom = v;
    const l = $(`#liste .ligne[data-hex="${etat.courante}"] .ligne-nom`);
    if (l) l.textContent = v;
    $$('#bande span').forEach(s => { if (s.style.getPropertyValue('--c') === etat.courante) s.title = `${v}  ${etat.courante}`; });
    sauver();
  });
  champNom.addEventListener('blur', () => { const i = indexCourante(); if (i >= 0) champNom.value = palette().couleurs[i].nom; });
  champNom.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); if (indexCourante() < 0) ajouter(); champNom.blur(); }
    else if (e.key === 'Escape') champNom.blur();
  });
  $('#ech-hex').addEventListener('click', () => copier(etat.courante).then(ok => toast(ok ? `${etat.courante} copié` : 'Copie impossible')));

  const saisie = $('#saisie');
  saisie.addEventListener('input', () => {
    const v = saisie.value.trim();
    if (!v) { saisie.classList.remove('invalide'); return; }
    const rgb = C.lire(v);
    saisie.classList.toggle('invalide', !rgb);
    if (rgb) definir(C.hex(rgb), { saisie: true });
  });
  saisie.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const rgb = C.lire(saisie.value);
      if (rgb) { ajouter(C.hex(rgb)); saisie.value = ''; }
      else if (saisie.value.trim()) toast('Code non reconnu');
    } else if (e.key === 'Escape') { saisie.value = ''; saisie.classList.remove('invalide'); saisie.blur(); }
  });

  const selecteur = $('#selecteur');
  $('#btn-selecteur').addEventListener('click', () => {
    selecteur.value = etat.courante.toLowerCase();
    try { selecteur.showPicker(); } catch { selecteur.click(); }
  });
  selecteur.addEventListener('input', () => definir(selecteur.value));
  $('#btn-ajouter').addEventListener('click', () => ajouter());

  // Palette
  $('#choix-palette').addEventListener('click', e => ouvrirMenu(e.currentTarget, [
    { titre: 'Palettes' },
    ...etat.palettes.map(p => ({ label: p.nom, info: p.couleurs.length, apercu: p.couleurs.map(c => c.hex), actif: p.id === palette().id, action: () => activer(p.id) })),
    '-',
    { label: 'Nouvelle palette…', action: nouvellePalette },
  ]));
  $('#btn-gerer').addEventListener('click', e => {
    const n = palette().couleurs.length;
    ouvrirMenu(e.currentTarget, [
      { label: 'Nouvelle palette…', action: nouvellePalette },
      { label: 'Renommer…', action: renommer },
      { label: 'Dupliquer', action: dupliquer },
      '-',
      { label: 'Trier par teinte', action: () => trier('teinte'), desactive: n < 2 },
      { label: 'Trier par luminosité', action: () => trier('luminosite'), desactive: n < 2 },
      '-',
      { label: 'Importer un fichier…', info: '.json .gpl .txt', action: () => $('#fichier-import').click() },
      '-',
      { label: 'Vider la palette', action: vider, desactive: !n },
      { label: 'Supprimer la palette…', action: supprimerPalette, danger: true },
    ]);
  });
  $('#btn-exporter').addEventListener('click', e => {
    const p = palette(), vide = !p.couleurs.length;
    ouvrirMenu(e.currentTarget, [
      { titre: p.nom },
      { label: 'Variables CSS', info: '.css', action: () => exporter('css'), desactive: vide },
      { label: 'Variables SCSS', info: '.scss', action: () => exporter('scss'), desactive: vide },
      { label: 'Palette GIMP, Krita, Inkscape', info: '.gpl', action: () => exporter('gpl'), desactive: vide },
      { label: 'Liste de codes', info: '.txt', action: () => exporter('txt'), desactive: vide },
      { label: 'Image de la palette', info: '.png', action: () => exporter('png'), desactive: vide },
      { label: 'Fichier Nuancier', info: '.json', action: () => exporter('json'), desactive: vide },
      '-',
      { label: 'Sauvegarde de toutes les palettes', info: '.json', action: () => exporter('sauvegarde') },
    ]);
  });
  $('#fichier-import').addEventListener('change', e => { [...e.target.files].forEach(importerFichier); e.target.value = ''; });
  $('#btn-copier-hex').addEventListener('click', () => {
    const cs = palette().couleurs;
    copier(cs.map(c => c.hex).join(', ')).then(ok => toast(ok ? `${pluriel(cs.length, 'code')} HEX copiés` : 'Copie impossible'));
  });

  // Glisser-déposer de fichiers
  const aDesFichiers = e => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  let profondeur = 0;
  window.addEventListener('dragenter', e => { if (!aDesFichiers(e)) return; profondeur++; document.body.classList.add('depot-actif'); });
  window.addEventListener('dragleave', e => { if (!aDesFichiers(e)) return; if (--profondeur <= 0) { profondeur = 0; document.body.classList.remove('depot-actif'); } });
  window.addEventListener('dragover', e => { if (aDesFichiers(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  window.addEventListener('drop', e => {
    if (!aDesFichiers(e)) return;
    e.preventDefault();
    profondeur = 0;
    document.body.classList.remove('depot-actif');
    const fichiers = [...e.dataTransfer.files];
    const image = fichiers.find(f => /^image\//.test(f.type));
    if (image) chargerImage(image);
    fichiers.filter(f => !/^image\//.test(f.type)).forEach(importerFichier);
  });

  // Coller : image -> source ; texte -> code couleur
  document.addEventListener('paste', e => {
    const items = [...(e.clipboardData?.items || [])];
    const image = items.find(i => i.kind === 'file' && /^image\//.test(i.type));
    if (image) { e.preventDefault(); chargerImage(image.getAsFile()); return; }
    if (estSaisie(document.activeElement)) return;
    const rgb = C.lire(e.clipboardData?.getData('text') || '');
    if (rgb) { e.preventDefault(); definir(C.hex(rgb)); toast(`Code collé : ${C.hex(rgb)}`); }
  });

  // Clavier
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menuSource) { fermerMenu(); return; }
    if (dialogue.open || estSaisie(e.target) || menu.contains(e.target)) return;
    const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (ctrl && k === 'c' && !String(window.getSelection())) {
      e.preventDefault();
      copier(etat.courante).then(ok => toast(ok ? `${etat.courante} copié` : 'Copie impossible'));
    } else if (ctrl && k === 'z') {
      e.preventDefault();
      if (annulable) annuler();
    } else if (ctrl && k === 'o') {
      e.preventDefault();
      ouvrirFichierImage();
    } else if (!ctrl && e.key === 'Delete') {
      const i = indexCourante();
      if (i >= 0) { e.preventDefault(); retirer(i); }
    } else if (!ctrl && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const cs = palette().couleurs;
      if (!cs.length) return;
      e.preventDefault();
      const i = indexCourante();
      const j = i < 0 ? 0 : (i + (e.key === 'ArrowDown' ? 1 : -1) + cs.length) % cs.length;
      definir(cs[j].hex);
    }
  });

  /* =================== Démarrage =================== */
  toutAfficher();
})();
