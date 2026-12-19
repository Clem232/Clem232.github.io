/* Compresser, convertir des images et travailler les PDF — 100 % local.
   Compresser et Convertir partagent la même liste (Compresser accepte aussi les PDF et l'audio) ; l'onglet PDF a la sienne.
   pdf-lib (js/vendor, licence MIT) n'est chargé qu'au premier PDF ; l'audio est encodé en MP3 par js/audio.js (Worker, LAME). */
(function () {
'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const MODES = {
  compresser: { drop: 'Déposez vos images, PDF ou fichiers audio', accept: 'image/*,application/pdf,.pdf,audio/*,.mp3,.wav,.flac,.m4a,.aac,.ogg,.opus', zip: 'fichiers-compresses.zip' },
  convertir: { drop: 'Déposez vos images', accept: 'image/*', zip: 'images-converties.zip' },
  pdf: { drop: 'Déposez vos PDF et vos images', accept: 'application/pdf,.pdf,image/*' },
};
const CLE = 'outils-fichiers:v1';
const cfg = {
  compresser: { q: 75, format: 'webp', max: 0, cible: 0, nom: 'suffixe', meta: 'garder', audio: 'v4' },
  convertir: { format: 'png', q: 90, size: 'orig', w: 1200, h: 1200, fit: 'cover', bg: 'transparent', orient: '0' },
  pdf: { nom: '', sortie: 'fusion', comp: 'aucune', page: 'a4', meta: 'garder' },
};
try { const s = JSON.parse(localStorage.getItem(CLE) || '{}'); for (const k in cfg) Object.assign(cfg[k], s[k] || {}); } catch { /* réglages par défaut */ }
cfg.pdf.nom = '';
const memoriser = () => { try { localStorage.setItem(CLE, JSON.stringify({ ...cfg, pdf: { ...cfg.pdf, nom: undefined } })); } catch { /* stockage indisponible */ } };
const NIVEAUX_PDF = { legere: { q: 85, max: 2480 }, equilibree: { q: 72, max: 1754 }, forte: { q: 55, max: 1240 } };

let mode = MODES[location.hash.slice(1)] ? location.hash.slice(1) : 'compresser';
const imgs = [], docs = [];
let uid = 0, version = 0, glisse = null, enCours = false, message = null, minuteMsg;

/* ---------- utilitaires */
const fmtSize = n => (n >= 1048576 ? (n / 1048576).toFixed(2).replace('.', ',') + ' Mo' : Math.max(1, Math.round(n / 1024)) + ' Ko');
const frame = () => new Promise(r => setTimeout(r, 0));
const toBlob = (c, t, q) => new Promise(r => c.toBlob(r, t, q));
const isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isImg = f => f.type.startsWith('image/');
const isAudio = f => f.type.startsWith('audio/') || /\.(mp3|wav|wave|flac|m4a|aac|ogg|oga|opus|weba)$/i.test(f.name);
const base = nom => nom.replace(/\.[^.]+$/, '') || 'fichier';
const extDe = nom => (nom.match(/\.([^.]+)$/) || [, 'img'])[1].toLowerCase();
const pluriel = (n, s, p = s + 's') => `${n} ${n > 1 ? p : s}`;
const T = s => el('span', '', s); // un morceau de texte = un élément (les textes voisins fusionnent dans un flex)
function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
function toile(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function save(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const ICONES = {
  bas: '<svg viewBox="0 0 16 16"><path d="M8 2v9M4 7l4 4 4-4M3 14h10"/></svg>',
  x: '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  grip: '<svg viewBox="0 0 16 16"><path d="M3 5h10M3 8h10M3 11h10"/></svg>',
  tourner: '<svg viewBox="0 0 16 16"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2v3h-3"/></svg>',
  lire: '<svg viewBox="0 0 16 16"><path d="M5 3l8 5-8 5z"/></svg>',
  pause: '<svg viewBox="0 0 16 16"><path d="M5.5 3v10M10.5 3v10"/></svg>',
};
function bouton(icone, titre) {
  const b = el('button', 'ico'); b.type = 'button'; b.title = titre; b.setAttribute('aria-label', titre); b.innerHTML = ICONES[icone]; return b;
}
function libere(it) {
  if (it.thumb) URL.revokeObjectURL(it.thumb); if (it.bmp) it.bmp.close();
  annulerAudio(it); if (ecoute === it.id) lecteur.pause();
}
/** Fin d'un traitement : le résultat est rangé avec la clé des réglages qui l'ont produit,
    et gardé en mémoire (4 derniers) pour revenir à un réglage ou un onglet sans tout recalculer. */
function fini(it, key, data, status = 'done') {
  Object.assign(it, data, { status, res: status, key });
  const m = it.memo || (it.memo = new Map());
  m.delete(key); m.set(key, { ...data, status });
  if (m.size > 4) m.delete(m.keys().next().value);
}

/* ---------- images : encodage */
const EXT = { webp: 'webp', jpeg: 'jpg', png: 'png', ico: 'ico' };
const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon' };
const ICO_SIZES = [16, 32, 48, 64, 128, 256];

function pixels(bmp) {
  const c = toile(bmp.width, bmp.height), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
  return { width: c.width, height: c.height, data: x.getImageData(0, 0, c.width, c.height).data };
}
/** Encode une image {width,height,data} ; renvoie { blob, fmt } (fmt peut changer si le navigateur refuse WebP). */
async function encode(img, fmt, q, repli) {
  if (fmt === 'png') return { blob: new Blob([await E.encodePNG(img, { zeroTransparentRGB: true })], { type: MIME.png }), fmt };
  const c = toile(img.width, img.height); c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  if (fmt === 'webp') {
    const b = await toBlob(c, MIME.webp, q / 100);
    if (b && b.type === MIME.webp) return { blob: b, fmt };
    if (repli === 'png') return encode(img, 'png', q);
  }
  const f = toile(c.width, c.height), x = f.getContext('2d'); // JPEG : la transparence devient blanche
  x.fillStyle = '#fff'; x.fillRect(0, 0, f.width, f.height); x.drawImage(c, 0, 0);
  return { blob: await toBlob(f, MIME.jpeg, q / 100), fmt: 'jpeg' };
}
const fillColor = (fmt, bg) => (bg === 'transparent' ? (fmt === 'jpeg' ? [255, 255, 255, 255] : [0, 0, 0, 0]) : [...E.hexToRgb(bg), 255]);
/** Place `img` dans une toile tw×th (contain / cover). */
function fitInto(img, tw, th, how, fill) {
  if (how === 'cover') {
    const s = Math.max(tw / img.width, th / img.height);
    const r = E.resize(img, Math.max(tw, Math.round(img.width * s)), Math.max(th, Math.round(img.height * s)), 'lanczos');
    return E.crop(r, Math.round((r.width - tw) / 2), Math.round((r.height - th) / 2), tw, th);
  }
  const s = Math.min(tw / img.width, th / img.height);
  const r = E.resize(img, Math.max(1, Math.round(img.width * s)), Math.max(1, Math.round(img.height * s)), 'lanczos');
  const out = E.make(tw, th);
  if (fill[3]) for (let i = 0; i < out.data.length; i += 4) { out.data[i] = fill[0]; out.data[i + 1] = fill[1]; out.data[i + 2] = fill[2]; out.data[i + 3] = 255; }
  return E.over(out, r, Math.round((tw - r.width) / 2), Math.round((th - r.height) / 2));
}
function orienter(img, o) {
  if (o[0] === 'r') return E.rotate90(img, +o[1]);
  if (o === 'fh') return E.flip(img, true, false);
  if (o === 'fv') return E.flip(img, false, true);
  return img;
}
function buildICO(pngs) { // pngs : [{ size, data: Uint8Array }]
  const n = pngs.length, head = new Uint8Array(6 + 16 * n), dv = new DataView(head.buffer);
  dv.setUint16(2, 1, true); dv.setUint16(4, n, true);
  let off = head.length;
  pngs.forEach((p, i) => {
    const o = 6 + 16 * i; head[o] = p.size >= 256 ? 0 : p.size; head[o + 1] = head[o];
    dv.setUint16(o + 4, 1, true); dv.setUint16(o + 6, 32, true); dv.setUint32(o + 8, p.data.length, true); dv.setUint32(o + 12, off, true); off += p.data.length;
  });
  const out = new Uint8Array(off); out.set(head); let o = head.length;
  for (const p of pngs) { out.set(p.data, o); o += p.data.length; }
  return out;
}
/** Encode en visant un poids maximum : on baisse d'abord la qualité, puis les dimensions. */
async function viser(img, c, v) {
  let r = await encode(img, c.format, c.q, 'jpeg');
  if (!c.cible || r.blob.size <= c.cible) return { ...r, img };
  if (r.fmt !== 'png') {
    let bas = 10, haut = c.q - 1, mieux = null;
    while (bas <= haut) {
      if (v !== version) return null;
      const q = (bas + haut) >> 1, t = await encode(img, c.format, q, 'jpeg');
      if (t.blob.size <= c.cible) { mieux = t; bas = q + 1; } else haut = q - 1;
    }
    if (mieux) return { ...mieux, img };
  }
  let cur = img; const q = Math.min(c.q, 70);
  for (let k = 0; k < 10 && r.blob.size > c.cible && cur.width > 48 && cur.height > 48; k++) {
    if (v !== version) return null;
    const f = Math.min(0.9, Math.sqrt(c.cible / r.blob.size) * 0.95);
    cur = E.resize(cur, Math.max(1, Math.round(cur.width * f)), Math.max(1, Math.round(cur.height * f)), 'lanczos');
    r = await encode(cur, c.format, q, 'jpeg');
  }
  return { ...r, img: cur };
}
const nomCompresse = (it, c, ext) => `${it.name}${c.nom === 'meme' ? '' : '-compressee'}.${ext}`;

/* ---------- Compresser / Convertir */
async function compresserImage(it, c, v, key) {
  let img = pixels(it.bmp);
  const m = Math.max(img.width, img.height), scale = c.max && m > c.max ? c.max / m : 1;
  if (scale < 1) img = E.resize(img, Math.round(img.width * scale), Math.round(img.height * scale), 'lanczos'); // Lanczos plutôt que le lissage du navigateur
  const r = await viser(img, c, v);
  if (!r || v !== version) return;
  let blob = r.blob, ext = EXT[r.fmt], kept = false;
  if (r.img.width === it.bmp.width && blob.size >= it.orig) { blob = it.file; kept = true; ext = extDe(it.file.name); } // jamais plus lourd que l'original
  fini(it, key, { out: blob, kept, outW: r.img.width, outH: r.img.height, note: '', trop: !!c.cible && blob.size > c.cible, outName: nomCompresse(it, c, ext) });
}

async function compresserPdf(it, c, v, key) {
  const lib = await chargerPdfLib();
  let doc;
  try { doc = await lib.PDFDocument.load(await it.file.arrayBuffer(), { updateMetadata: false }); }
  catch (e) { throw new Error(/encrypt/i.test(e.message) ? 'PDF protégé (chiffré) : impossible à compresser' : 'PDF illisible ou endommagé'); }
  if (v !== version) return;
  const n = await alleger(lib, doc, { q: c.q, max: c.max, meta: c.meta === 'retirer' });
  if (v !== version) return;
  const octets = await doc.save({ useObjectStreams: true });
  if (v !== version) return;
  let blob = new Blob([octets], { type: 'application/pdf' }), kept = false;
  if (blob.size >= it.orig && c.meta !== 'retirer') { blob = it.file; kept = true; }
  fini(it, key, { out: blob, kept, trop: false, note: n ? pluriel(n, 'image allégée', 'images allégées') : 'aucune image à alléger', outName: nomCompresse(it, c, 'pdf') });
}

/* ---------- audio : encodage MP3 dans un Worker (js/audio.js) ; la page ne décode que les formats qu'il ne lit pas seul */
async function decoderPourAudio(file, rate) {
  let buf;
  try { buf = await new OfflineAudioContext(2, 1, rate || 44100).decodeAudioData(await file.arrayBuffer()); }
  catch { throw new Error('Format audio non pris en charge'); }
  if (buf.numberOfChannels > 2) { // 5.1, 7.1… : mixage stéréo standard du navigateur
    const ctx = new OfflineAudioContext(2, buf.length, buf.sampleRate), s = ctx.createBufferSource();
    s.buffer = buf; s.connect(ctx.destination); s.start(); buf = await ctx.startRendering();
  }
  const canaux = [];
  for (let c = 0; c < buf.numberOfChannels; c++) { const a = new Float32Array(buf.length); buf.copyFromChannel(a, c); canaux.push(a); }
  return { rate: buf.sampleRate, canaux };
}
/** Lance l'encodage d'un fichier audio ; le résultat est rangé dès qu'il arrive, même si la liste a changé entre-temps. */
function lancerAudio(it, c, key) {
  const w = new Worker('js/audio.js'), job = { key, w };
  job.promise = new Promise((ok, ko) => {
    const echec = msg => { w.terminate(); if (it.job !== job) return; it.job = null; Object.assign(it, { status: 'error', err: msg, errKey: key }); render(); ko(new Error(msg)); };
    job.ko = ko;
    w.onmessage = async ({ data: m }) => {
      if (it.job !== job) return;
      if (m.type === 'progres') { it.prog = m.p; majProgres(it); }
      else if (m.type === 'pcm') {
        try { const r = await decoderPourAudio(it.file, m.rate); w.postMessage({ type: 'pcm', ...r }, r.canaux.map(a => a.buffer)); }
        catch (e) { w.postMessage({ type: 'pcm', erreur: e.message }); }
      } else if (m.type === 'fini') {
        w.terminate(); it.job = null;
        let blob = new Blob([m.octets], { type: 'audio/mpeg' }), kept = false, ext = 'mp3';
        if (blob.size >= it.orig && c.meta !== 'retirer') { blob = it.file; kept = true; ext = extDe(it.file.name); } // jamais plus lourd que l'original
        fini(it, key, { out: blob, kept, info: m.info, onde: m.info.onde, trop: false, note: '', outName: nomCompresse(it, c, ext) });
        render(); ok();
      } else if (m.type === 'erreur') echec(m.message);
    };
    w.onerror = e => { e.preventDefault(); echec('Le module audio n’a pas pu démarrer'); };
  });
  job.promise.catch(() => {});
  it.prog = 0;
  // préréglage « v4 » = musique, VBR V4 en gardant les canaux ; « m4 » = voix, VBR V4 en mono
  w.postMessage({ type: 'go', file: it.file, vbr: +c.audio.slice(1), mono: c.audio[0] === 'm', meta: c.meta !== 'retirer' });
  return job;
}
function annulerAudio(it) {
  if (!it.job) return;
  const j = it.job; it.job = null; j.w.terminate(); j.ko(Object.assign(new Error('annulé'), { annule: true }));
}
function majProgres(it) {
  const s = $(`#list .ligne[data-id="${it.id}"] .prog`);
  if (s) s.textContent = `Compression… ${Math.round((it.prog || 0) * 100)} %`;
}
const duree = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };

/* écoute du résultat : un seul lecteur pour toute la liste */
const lecteur = new Audio(); let ecoute = null;
lecteur.onplay = lecteur.onpause = lecteur.onended = () => renderList();
function ecouter(it) {
  if (ecoute === it.id && !lecteur.paused) return lecteur.pause();
  if (ecoute !== it.id || lecteur.dataset.cle !== it.key) {
    if (lecteur.src) URL.revokeObjectURL(lecteur.src);
    lecteur.src = URL.createObjectURL(it.out); lecteur.dataset.cle = it.key; ecoute = it.id;
  }
  lecteur.play().catch(() => {});
}

async function convertir(it, c, v, key) {
  if (it.kind === 'audio') return fini(it, key, { note: 'Ignoré : un fichier audio se compresse dans l’onglet Compresser' }, 'skip');
  if (it.kind === 'pdf') return fini(it, key, { note: 'Ignoré : un PDF ne se convertit pas en image' }, 'skip');
  let img = orienter(pixels(it.bmp), c.orient), tag = '';
  if (c.format === 'ico') {
    const sq = Math.max(img.width, img.height), socle = fitInto(img, sq, sq, 'contain', [0, 0, 0, 0]), pngs = [];
    for (const s of ICO_SIZES) pngs.push({ size: s, data: await E.encodePNG(E.resize(socle, s, s, 'lanczos'), { zeroTransparentRGB: true }) });
    if (v !== version) return;
    return fini(it, key, { out: new Blob([buildICO(pngs)], { type: MIME.ico }), outW: 256, outH: 256, note: ICO_SIZES.join(' · ') + ' px', outName: `${it.name}.ico` });
  }
  const [kind, val] = c.size.split(':');
  if (kind === 'max') {
    const s = +val / Math.max(img.width, img.height);
    if (s < 1) { img = E.resize(img, Math.max(1, Math.round(img.width * s)), Math.max(1, Math.round(img.height * s)), 'lanczos'); tag = `-${img.width}x${img.height}`; }
  } else if (kind === 'box' || kind === 'perso') {
    const [tw, th] = kind === 'box' ? val.split('x').map(Number) : [c.w, c.h];
    img = fitInto(img, tw, th, c.fit, fillColor(c.format, c.bg)); tag = `-${tw}x${th}`;
  }
  const { blob, fmt } = await encode(img, c.format, c.q, 'png');
  if (v !== version) return;
  fini(it, key, { out: blob, outW: img.width, outH: img.height, note: '', outName: `${it.name}${tag}.${EXT[fmt]}` });
}

const OUVRIERS = {
  compresser: (it, ...a) => (it.kind === 'pdf' ? compresserPdf(it, ...a) : compresserImage(it, ...a)), // l'audio est lancé à part (run)
  convertir,
};
const PARALLELE = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) >> 1)); // fichiers audio encodés en même temps
/* chaque sorte de fichier ne dépend que de ses réglages : changer la qualité des images ne réencode pas l'audio */
const REGLAGES = { img: ['q', 'format', 'max', 'cible', 'nom'], pdf: ['q', 'max', 'meta', 'nom'], audio: ['audio', 'meta', 'nom'] };
const cleDe = (it, c) => (mode === 'compresser' ? mode + it.kind + JSON.stringify(REGLAGES[it.kind].map(k => c[k])) : mode + JSON.stringify(c));
const RANG = { img: 0, pdf: 1, audio: 2 }; // les plus rapides d'abord
async function run() {
  if (mode === 'pdf') return render();
  const v = ++version, c = JSON.parse(JSON.stringify(cfg[mode])), travail = OUVRIERS[mode];
  for (const it of imgs) {
    if (it.fatal) continue;
    const k = cleDe(it, c), m = it.memo && it.memo.get(k);
    if (it.job && it.job.key !== k) annulerAudio(it);
    if (m) Object.assign(it, m, { res: m.status, key: k });
    else if (!(it.job && it.status === 'working') && !(it.status === 'error' && it.errKey === k)) it.status = 'pending'; // une erreur n'est retentée que si ses réglages changent
  }
  const lu = imgs.find(i => i.id === ecoute);
  if (!lu || lu.status !== 'done' || lu.key !== lecteur.dataset.cle) lecteur.pause();
  render();
  for (const it of [...imgs].sort((a, b) => RANG[a.kind] - RANG[b.kind])) {
    if (v !== version) return;
    if (!imgs.includes(it) || (it.status !== 'pending' && !(it.job && it.status === 'working'))) continue;
    if (it.kind === 'audio' && mode === 'compresser') { // dans des Workers, plusieurs à la fois : la boucle n'attend pas
      if (it.job) continue; // déjà en cours avec ces réglages
      for (let actifs; (actifs = imgs.filter(i => i.job)).length >= PARALLELE;) {
        await Promise.race(actifs.map(i => i.job.promise.catch(() => {})));
        if (v !== version) return;
      }
      if (!imgs.includes(it) || it.status !== 'pending') continue;
      it.status = 'working'; it.job = lancerAudio(it, c, cleDe(it, c)); render();
      continue;
    }
    it.status = 'working'; render(); await frame();
    if (v !== version) return;
    try { await travail(it, c, v, cleDe(it, c)); } catch (e) { if (v === version && !e.annule) Object.assign(it, { status: 'error', err: e.message || 'Erreur', errKey: cleDe(it, c) }); }
    if (v !== version) return;
    render();
  }
}

async function ajouterImages(files) {
  for (const file of files) {
    const pdf = isPdf(file), son = !pdf && !isImg(file) && isAudio(file);
    if (!pdf && !son && !isImg(file)) continue;
    const it = { id: ++uid, file, kind: pdf ? 'pdf' : son ? 'audio' : 'img', name: base(file.name), orig: file.size, status: 'pending' };
    if (!pdf && !son) {
      try { it.bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); it.thumb = URL.createObjectURL(file); }
      catch { Object.assign(it, { status: 'error', fatal: true, err: 'Image illisible (format non pris en charge)' }); }
    }
    imgs.push(it); renderList();
  }
  run();
}

async function telecharger() {
  const ok = imgs.filter(i => i.status === 'done');
  if (!ok.length) return;
  if (ok.length === 1) return save(ok[0].out, ok[0].outName);
  const noms = new Set(), files = [];
  for (const it of ok) {
    let nm = it.outName, k = 2;
    while (noms.has(nm)) nm = it.outName.replace(/(\.[^.]+)$/, `-${k++}$1`);
    noms.add(nm); files.push({ name: nm, data: new Uint8Array(await it.out.arrayBuffer()) });
  }
  save(new Blob([E.zip(files)], { type: 'application/zip' }), MODES[mode].zip);
}

/* ---------- PDF : bibliothèque */
let pdfLib = null;
const chargerPdfLib = () => pdfLib || (pdfLib = new Promise((ok, ko) => {
  if (window.PDFLib) return ok(window.PDFLib);
  const s = document.createElement('script'); s.src = 'js/vendor/pdf-lib.min.js';
  s.onload = () => ok(window.PDFLib);
  s.onerror = () => { pdfLib = null; ko(new Error('bibliothèque PDF introuvable (js/vendor/pdf-lib.min.js)')); };
  document.head.append(s);
}));

/* ---------- PDF : allègement (images recompressées, données inutiles retirées, objets orphelins supprimés) */
function composantes(lib, cs) {
  const { PDFName, PDFArray, PDFNumber } = lib, N = s => PDFName.of(s);
  if (cs === N('DeviceRGB') || cs === N('CalRGB')) return 3;
  if (cs === N('DeviceGray') || cs === N('CalGray')) return 1;
  if (cs instanceof PDFArray && cs.size()) {
    const t = cs.lookup(0);
    if (t === N('CalRGB')) return 3;
    if (t === N('CalGray')) return 1;
    if (t === N('ICCBased')) { const s = cs.lookup(1), n = s && s.dict && s.dict.lookup(N('N')); const k = n instanceof PDFNumber ? n.asNumber() : 0; return k === 3 || k === 1 ? k : 0; }
  }
  return 0; // CMJN, couleurs indexées, séparations… : laissées telles quelles
}
function predicteur(lib, d) {
  const { PDFName, PDFArray, PDFDict, PDFNumber } = lib, p = d.lookup(PDFName.of('DecodeParms'));
  const lire = x => { const v = x instanceof PDFDict ? x.lookup(PDFName.of('Predictor')) : null; return v instanceof PDFNumber ? v.asNumber() : 1; };
  if (p instanceof PDFArray) { let m = 1; for (let i = 0; i < p.size(); i++) m = Math.max(m, lire(p.lookup(i))); return m; }
  return lire(p);
}
/** Retire le prédicteur PNG (filtre par ligne) d'un flux d'image décompressé. */
function sansPredicteur(b, w, h, bpp) {
  const ligne = w * bpp, out = new Uint8Array(ligne * h);
  for (let y = 0, i = 0; y < h; y++) {
    if (i >= b.length) return null;
    const t = b[i++], o = y * ligne, p = o - ligne;
    for (let x = 0; x < ligne; x++, i++) {
      const v = b[i] || 0, a = x >= bpp ? out[o + x - bpp] : 0, up = y ? out[p + x] : 0, c = y && x >= bpp ? out[p + x - bpp] : 0;
      let r;
      if (t === 0) r = v;
      else if (t === 1) r = v + a;
      else if (t === 2) r = v + up;
      else if (t === 3) r = v + ((a + up) >> 1);
      else if (t === 4) { const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c); r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c); }
      else return null;
      out[o + x] = r & 255;
    }
  }
  return out;
}
/** JPEG sans ses blocs EXIF et ICC : décodé comme un lecteur PDF le ferait (sans rotation EXIF, valeurs brutes). */
function sansExif(b) {
  if (b[0] !== 0xFF || b[1] !== 0xD8) return b;
  const parts = [b.subarray(0, 2)]; let o = 2;
  while (o + 4 <= b.length && b[o] === 0xFF) {
    const mk = b[o + 1];
    if (mk === 0xDA || mk === 0xD9) break;
    const len = (b[o + 2] << 8) | b[o + 3];
    if (mk !== 0xE1 && mk !== 0xE2) parts.push(b.subarray(o, o + 2 + len));
    o += 2 + len;
  }
  parts.push(b.subarray(o));
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let k = 0;
  for (const p of parts) { out.set(p, k); k += p.length; }
  return out;
}
async function reduireImage(lib, s, o) {
  const { PDFName, PDFArray, PDFNumber, PDFBool, decodePDFRawStream } = lib, N = x => PDFName.of(x), d = s.dict;
  const avant = s.contents.length;
  if (avant < 16384) return false; // trop petite pour valoir le coup
  if (d.lookup(N('ImageMask')) === PDFBool.True || d.has(N('Decode')) || d.lookup(N('Mask')) instanceof PDFArray || d.has(N('SMaskInData'))) return false;
  const num = k => { const x = d.lookup(N(k)); return x instanceof PDFNumber ? x.asNumber() : 0; };
  const w = num('Width'), h = num('Height'), bpc = num('BitsPerComponent') || 8, comps = composantes(lib, d.lookup(N('ColorSpace')));
  if (!w || !h || !comps) return false;
  const f = d.lookup(N('Filter')), filtres = [];
  if (f instanceof PDFName) filtres.push(f); else if (f instanceof PDFArray) for (let i = 0; i < f.size(); i++) filtres.push(f.lookup(i));
  const SANS_PERTE = [N('FlateDecode'), N('LZWDecode'), N('RunLengthDecode'), N('ASCII85Decode'), N('ASCIIHexDecode')];
  let source;
  if (filtres.length === 1 && filtres[0] === N('DCTDecode')) {
    source = await createImageBitmap(new Blob([sansExif(s.contents)], { type: 'image/jpeg' }));
  } else if (bpc === 8 && filtres.every(x => SANS_PERTE.includes(x))) {
    let brut = filtres.length ? decodePDFRawStream(s).decode() : s.contents;
    const pred = predicteur(lib, d);
    if (pred >= 10) brut = sansPredicteur(brut, w, h, comps); else if (pred > 1) return false;
    if (!brut || brut.length < w * h * comps) return false;
    const id = new ImageData(w, h), px = id.data;
    for (let i = 0, j = 0, k = 0; i < w * h; i++, k += 4) {
      if (comps === 3) { px[k] = brut[j++]; px[k + 1] = brut[j++]; px[k + 2] = brut[j++]; } else { px[k] = px[k + 1] = px[k + 2] = brut[j++]; }
      px[k + 3] = 255;
    }
    source = toile(w, h); source.getContext('2d').putImageData(id, 0, 0);
  } else return false; // JPEG 2000, JBIG2, fax… : laissés tels quels
  const m = Math.max(source.width, source.height), k = o.max && m > o.max ? o.max / m : 1;
  const nw = Math.max(1, Math.round(source.width * k)), nh = Math.max(1, Math.round(source.height * k));
  const c = toile(nw, nh), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(source, 0, 0, nw, nh);
  if (source.close) source.close();
  const blob = await toBlob(c, 'image/jpeg', o.q / 100);
  if (!blob || blob.size > avant * 0.9) return false; // gain trop faible : on garde l'original
  s.contents = new Uint8Array(await blob.arrayBuffer());
  d.set(N('Filter'), N('DCTDecode')); d.delete(N('DecodeParms')); d.set(N('ColorSpace'), N('DeviceRGB'));
  d.set(N('BitsPerComponent'), PDFNumber.of(8)); d.set(N('Width'), PDFNumber.of(nw)); d.set(N('Height'), PDFNumber.of(nh));
  return true;
}
/** Supprime les objets que plus rien ne référence (anciennes versions, images remplacées…). */
function nettoyer(lib, doc) {
  const ctx = doc.context, vus = new Set(), pile = [];
  const visiter = o => {
    if (o instanceof lib.PDFRef) { if (!vus.has(o)) { vus.add(o); const v = ctx.lookup(o); if (v) pile.push(v); } }
    else if (o instanceof lib.PDFDict) for (const [, v] of o.entries()) visiter(v);
    else if (o instanceof lib.PDFArray) for (const v of o.asArray()) visiter(v);
    else if (o instanceof lib.PDFStream) visiter(o.dict);
  };
  visiter(ctx.trailerInfo.Root); visiter(ctx.trailerInfo.Info);
  while (pile.length) visiter(pile.pop());
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!vus.has(ref)) ctx.delete(ref);
}
function retirerMeta(lib, doc) {
  const N = s => lib.PDFName.of(s), info = doc.getInfoDict();
  doc.catalog.delete(N('Metadata'));
  for (const k of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped']) info.delete(N(k));
  for (const p of doc.getPages()) p.node.delete(N('Metadata'));
}
/** Allège un document chargé ; renvoie le nombre d'images recompressées. */
async function alleger(lib, doc, o) {
  const { PDFName, PDFRawStream, PDFStream, PDFRef } = lib, N = s => PDFName.of(s), ctx = doc.context;
  doc.catalog.delete(N('PieceInfo')); // données privées des logiciels de mise en page
  for (const p of doc.getPages()) { p.node.delete(N('PieceInfo')); p.node.delete(N('Thumb')); }
  if (o.meta) retirerMeta(lib, doc);
  const masques = new Set(); // masques de transparence : jamais en JPEG
  for (const [, obj] of ctx.enumerateIndirectObjects()) if (obj instanceof PDFStream) { const sm = obj.dict.get(N('SMask')); if (sm instanceof PDFRef) masques.add(sm); }
  let n = 0;
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (d.lookup(N('Subtype')) === N('Image')) {
      if (masques.has(ref)) continue;
      try { if (await reduireImage(lib, obj, o)) n++; } catch { /* image laissée telle quelle */ }
      await frame();
    } else if (!d.has(N('Filter')) && obj.contents.length > 512 && d.lookup(N('Type')) !== N('Metadata')) {
      obj.contents = ctx.flateStream(obj.contents).contents; // flux non compressés
      d.set(N('Filter'), N('FlateDecode'));
    }
  }
  nettoyer(lib, doc);
  return n;
}

/* ---------- onglet PDF */
async function ajouterDocs(files) {
  const nouveaux = [];
  for (const file of files) {
    const pdf = isPdf(file);
    if (!pdf && !isImg(file)) continue;
    const it = { id: ++uid, file, kind: pdf ? 'pdf' : 'img', range: '', rot: 0, status: 'working' };
    docs.push(it); nouveaux.push(it);
  }
  if (!nouveaux.length) return;
  render();
  let lib;
  try { lib = await chargerPdfLib(); } catch (e) { nouveaux.forEach(it => Object.assign(it, { status: 'error', err: e.message })); return render(); }
  for (const it of nouveaux) {
    try {
      if (it.kind === 'pdf') {
        it.doc = await lib.PDFDocument.load(await it.file.arrayBuffer(), { updateMetadata: false });
        it.pages = it.doc.getPageCount();
        if (!it.pages) throw new Error('vide');
      } else {
        it.bmp = await createImageBitmap(it.file, { imageOrientation: 'from-image' });
        it.thumb = URL.createObjectURL(it.file); it.pages = 1;
      }
      it.status = 'ok';
    } catch (e) {
      it.status = 'error';
      it.err = /encrypt/i.test(e.message) ? 'PDF protégé (chiffré) : il ne peut pas être modifié'
        : it.kind === 'pdf' ? 'PDF illisible ou endommagé' : 'Image illisible (format non pris en charge)';
    }
    if (docs.includes(it)) render();
    await frame();
  }
}

/** Pages à garder (indices à partir de 0) ou null si la saisie est invalide. « 1-3, 7 », « 5- », « -4 », « 6-2 » (à l'envers). */
function plage(it) {
  if (it.kind !== 'pdf') return [0];
  const n = it.pages, txt = (it.range || '').trim().replace(/\s*-\s*/g, '-');
  if (!txt) return [...Array(n).keys()];
  const out = [];
  for (const part of txt.split(/[\s,;]+/).filter(Boolean)) {
    const m = part.match(/^(\d*)-(\d*)$/) || part.match(/^(\d+)$/);
    if (!m) return null;
    const a = m.length === 3 ? (m[1] ? +m[1] : 1) : +m[1], b = m.length === 3 ? (m[2] ? +m[2] : n) : +m[1];
    if (a < 1 || b < 1 || a > n || b > n) return null;
    const pas = a <= b ? 1 : -1;
    for (let k = a; k !== b + pas; k += pas) out.push(k - 1);
  }
  return out.length ? out : null;
}

/** Orientation EXIF d'un JPEG (1 = normale, 0 = pas un JPEG). */
function orientationJpeg(b) {
  if (b[0] !== 0xFF || b[1] !== 0xD8) return 0;
  let o = 2;
  while (o + 9 < b.length && b[o] === 0xFF) {
    const mk = b[o + 1], len = (b[o + 2] << 8) | b[o + 3];
    if (mk === 0xDA) break;
    if (mk === 0xE1 && b[o + 4] === 0x45 && b[o + 5] === 0x78 && b[o + 6] === 0x69 && b[o + 7] === 0x66) {
      const t = o + 10, le = b[t] === 0x49;
      const u16 = p => (le ? b[p] | (b[p + 1] << 8) : (b[p] << 8) | b[p + 1]) || 0;
      const u32 = p => (le ? (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) : ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3])) >>> 0;
      const ifd = t + u32(t + 4), n = u16(ifd);
      for (let i = 0; i < n && ifd + 14 + i * 12 <= b.length; i++) { const e = ifd + 2 + i * 12; if (u16(e) === 0x0112) return u16(e + 8); }
      return 1;
    }
    o += 2 + len;
  }
  return 1;
}

/** Intègre une image : octets d'origine si possible (pas de perte), sinon redessinée (orientation et rotation appliquées). */
async function embarquer(out, it) {
  const f = it.file;
  if (!it.rot) {
    const octets = new Uint8Array(await f.arrayBuffer());
    try {
      if (f.type === 'image/png') return await out.embedPng(octets);
      if (f.type === 'image/jpeg' && orientationJpeg(octets) <= 1) return await out.embedJpg(octets);
    } catch { /* on passe par une toile */ }
  }
  const b = it.bmp, droit = it.rot % 180 === 0, c = toile(droit ? b.width : b.height, droit ? b.height : b.width);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.translate(c.width / 2, c.height / 2); x.rotate(it.rot * Math.PI / 180); x.drawImage(b, -b.width / 2, -b.height / 2);
  if (E.hasAlpha({ data: x.getImageData(0, 0, c.width, c.height).data })) return out.embedPng(new Uint8Array(await (await toBlob(c, 'image/png')).arrayBuffer()));
  return out.embedJpg(new Uint8Array(await (await toBlob(c, 'image/jpeg', 0.92)).arrayBuffer()));
}

const A4 = [595.28, 841.89], MARGE = 28.35; // points PDF ; 10 mm de marge
async function pageImage(out, it) {
  const im = await embarquer(out, it), w = im.width, h = im.height, portrait = h >= w;
  let pw, ph, m = 0;
  if (cfg.pdf.page === 'image') [pw, ph] = portrait ? [A4[1] * w / h, A4[1]] : [A4[1], A4[1] * h / w];
  else { [pw, ph] = portrait ? A4 : [A4[1], A4[0]]; if (cfg.pdf.page === 'a4') m = MARGE; }
  const s = Math.min((pw - 2 * m) / w, (ph - 2 * m) / h), dw = w * s, dh = h * s;
  out.addPage([pw, ph]).drawImage(im, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
}

const nomSaisi = () => (cfg.pdf.nom || '').trim().replace(/\.(pdf|zip)$/i, '').replace(/[\\/:*?"<>|]+/g, '-');
/** Ce que l'onglet PDF va produire : une liste de documents { nom, parts: [{ it, idx }] }. */
function plan() {
  const ok = docs.filter(d => d.status === 'ok'), s = cfg.pdf.sortie, g = [];
  if (!ok.length || ok.some(d => !plage(d))) return { ok, groupes: g, nom: '', auto: '' };
  if (s === 'fusion') g.push({ nom: base(ok[0].file.name) + (ok.length > 1 ? '-fusion' : ''), parts: ok.map(it => ({ it, idx: plage(it) })) });
  else if (s === 'fichier') for (const it of ok) g.push({ nom: base(it.file.name), parts: [{ it, idx: plage(it) }] });
  else for (const it of ok) for (const i of plage(it)) g.push({ nom: `${base(it.file.name)}-p${String(i + 1).padStart(2, '0')}`, parts: [{ it, idx: [i] }] });
  const auto = g.length > 1 ? base(ok[0].file.name) + (s === 'page' ? '-pages' : '-pdf') : g[0].nom;
  const nom = nomSaisi() || auto;
  if (g.length === 1) g[0].nom = nom;
  return { ok, groupes: g, nom, auto };
}
function annoncer(txt, cls) {
  message = { txt, cls }; renderBar();
  clearTimeout(minuteMsg); minuteMsg = setTimeout(() => { message = null; renderBar(); }, 6000);
}
async function finaliser(lib, out, titre) {
  const p = cfg.pdf;
  if (p.meta === 'retirer') retirerMeta(lib, out);
  else { out.setTitle(titre); out.setCreator("Outils d'image"); out.setProducer("Outils d'image (pdf-lib)"); }
  if (p.comp !== 'aucune') { await out.flush(); await alleger(lib, out, { ...NIVEAUX_PDF[p.comp], meta: false }); }
}

async function produire() {
  const { groupes, nom } = plan();
  if (!groupes.length || enCours) return;
  enCours = true; message = null; renderBar();
  try {
    const lib = await chargerPdfLib(), fichiers = [], noms = new Set();
    let pages = 0;
    for (const [k, g] of groupes.entries()) {
      const out = await lib.PDFDocument.create();
      for (const { it, idx } of g.parts) {
        if (it.kind === 'pdf') {
          for (const pg of await out.copyPages(it.doc, idx)) {
            if (it.rot) pg.setRotation(lib.degrees((((pg.getRotation().angle + it.rot) % 360) + 360) % 360));
            out.addPage(pg);
          }
        } else await pageImage(out, it);
      }
      pages += out.getPageCount();
      await finaliser(lib, out, g.nom);
      let nm = g.nom + '.pdf', j = 2;
      while (noms.has(nm)) nm = `${g.nom}-${j++}.pdf`;
      noms.add(nm); fichiers.push({ name: nm, data: await out.save({ useObjectStreams: true }) });
      if (groupes.length > 1) { message = { txt: `Création… ${k + 1} / ${groupes.length}`, cls: '' }; renderBar(); }
      await frame();
    }
    const total = fichiers.reduce((a, f) => a + f.data.length, 0);
    enCours = false;
    if (fichiers.length === 1) {
      save(new Blob([fichiers[0].data], { type: 'application/pdf' }), fichiers[0].name);
      annoncer(`${fichiers[0].name} créé · ${pluriel(pages, 'page')} · ${fmtSize(total)}`, 'ok');
    } else {
      save(new Blob([E.zip(fichiers)], { type: 'application/zip' }), nom + '.zip');
      annoncer(`${nom}.zip créé · ${fichiers.length} PDF · ${fmtSize(total)}`, 'ok');
    }
  } catch (e) {
    enCours = false;
    annoncer('Création impossible : ' + (e.message || e), 'err');
  }
}

function deplacer(it, d) {
  const i = docs.indexOf(it), j = i + d;
  if (i < 0 || j < 0 || j >= docs.length) return;
  docs.splice(i, 1); docs.splice(j, 0, it); render();
  const g = $(`.ligne[data-id="${it.id}"] .grip`); if (g) g.focus();
}

/* ---------- affichage */
const ONDE_TYPE = [0.35, 0.6, 0.85, 0.5, 0.95, 0.7, 0.4, 0.8, 1, 0.55, 0.75, 0.45, 0.3]; // en attendant la vraie forme d'onde
function vignette(it) {
  if (it.kind === 'audio') {
    const box = el('div', 'son' + (it.status === 'done' && it.onde ? ' pret' : '')), src = it.status === 'done' && it.onde ? it.onde : null;
    const n = ONDE_TYPE.length, k = src ? src.length / n : 0;
    let barres = '';
    for (let i = 0; i < n; i++) {
      const v = src ? Math.max(...src.slice(Math.floor(i * k), Math.max(Math.floor(i * k) + 1, Math.floor((i + 1) * k)))) : ONDE_TYPE[i];
      const h = Math.max(1.5, v * 22);
      barres += `<rect x="${i * 3.4}" y="${(24 - h) / 2}" width="1.8" height="${h.toFixed(1)}"/>`;
    }
    box.innerHTML = `<svg viewBox="0 0 44 24" aria-hidden="true">${barres}</svg>`;
    box.append(el('span', '', extDe(it.file.name).toUpperCase().slice(0, 4)));
    return box;
  }
  if (it.kind === 'img' && it.thumb) {
    const im = el('img', 'vign'); im.alt = ''; im.draggable = false; im.src = it.thumb;
    if (it.rot) im.style.transform = `rotate(${it.rot}deg)`;
    return im;
  }
  const page = el('div', 'page'); page.append(it.kind === 'pdf' ? 'PDF' : 'IMG', el('b'));
  if (it.rot) page.style.transform = `rotate(${it.rot}deg)`;
  return page;
}

function ligneImage(it) {
  const li = el('li', 'ligne'); li.dataset.id = it.id;
  const meta = el('div', 'meta'), sub = el('div', 'sub');
  meta.append(el('div', 'nom', it.status === 'done' && mode === 'convertir' ? it.outName : it.file.name), sub);
  if (it.status === 'done') {
    if (mode === 'compresser') {
      const pct = Math.round((1 - it.out.size / it.orig) * 100);
      sub.append(T(fmtSize(it.orig)), el('span', 'fl', '→'), T(fmtSize(it.out.size)),
        el('span', 'gain' + (it.kept ? ' nul' : ''), it.kept ? 'déjà optimisé' : pct >= 0 ? `−${pct} %` : `+${-pct} %`));
      if (it.kind === 'img' && it.outW !== it.bmp.width) sub.append(T(`${it.outW}×${it.outH}`));
      if (it.kind === 'pdf' && !it.kept) sub.append(T(it.note));
      if (it.kind === 'audio' && !it.kept) sub.append(T(`${duree(it.info.duree)} · ${Math.round(it.info.kbps)} kbit/s${it.info.canaux === 1 ? ' · mono' : ''}`));
      if (it.trop) sub.append(el('span', 'err', 'au-dessus du poids visé'));
    } else {
      sub.append(T(`${it.bmp.width}×${it.bmp.height}`), el('span', 'fl', '→'), T(it.note || `${it.outW}×${it.outH}`), T(`· ${fmtSize(it.out.size)}`));
    }
  } else if (it.status === 'skip') sub.append(T(it.note));
  else if (it.status === 'error') sub.append(el('span', 'err', it.err || 'Erreur'));
  else if (it.status === 'working' && it.kind === 'audio') sub.append(el('span', 'charge'), el('span', 'prog', `Compression… ${Math.round((it.prog || 0) * 100)} %`));
  else sub.append(el('span', 'charge'), T(it.status === 'working' ? (mode === 'compresser' ? 'Compression…' : 'Conversion…') : 'En attente'));
  const dl = bouton('bas', 'Télécharger'); dl.disabled = it.status !== 'done'; dl.onclick = () => save(it.out, it.outName);
  const rm = bouton('x', 'Retirer');
  rm.onclick = () => { libere(it); imgs.splice(imgs.indexOf(it), 1); syncReglages(); run(); };
  li.append(vignette(it), meta);
  if (it.kind === 'audio' && mode === 'compresser') {
    const joue = ecoute === it.id && !lecteur.paused && lecteur.dataset.cle === it.key;
    const lire = bouton(joue ? 'pause' : 'lire', joue ? 'Pause' : 'Écouter le résultat');
    lire.disabled = it.status !== 'done'; lire.onclick = () => ecouter(it);
    li.append(lire);
  }
  li.append(dl, rm);
  return li;
}

function ligneDoc(it, i) {
  const li = el('li', 'ligne'); li.dataset.id = it.id;
  const grip = bouton('grip', 'Glisser pour changer l’ordre (ou flèches ↑ ↓)'); grip.classList.add('grip');
  grip.onpointerdown = () => { li.draggable = true; };
  grip.onpointerup = () => { li.draggable = false; };
  grip.onkeydown = e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); deplacer(it, e.key === 'ArrowUp' ? -1 : 1); } };
  li.ondragstart = e => { glisse = it; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-ordre', String(it.id)); li.classList.add('tenu'); };
  li.ondragend = () => { li.draggable = false; glisse = null; li.classList.remove('tenu'); effacerMarques(); };

  const meta = el('div', 'meta'), sub = el('div', 'sub');
  meta.append(el('div', 'nom', it.file.name), sub);
  if (it.status === 'working') sub.append(el('span', 'charge'), T('Lecture…'));
  else if (it.status === 'error') sub.append(el('span', 'err', it.err));
  else {
    if (it.kind === 'pdf') sub.append(T(pluriel(it.pages, 'page')), T(`· ${fmtSize(it.file.size)}`));
    else sub.append(T(`Image ${it.bmp.width}×${it.bmp.height}`), T('· 1 page'));
    if (it.rot) sub.append(el('span', 'fl', `pivoté de ${it.rot}°`));
  }

  const box = el('div', 'plage-box');
  if (it.kind === 'pdf' && it.status === 'ok') {
    const champ = el('input', 'plage'); champ.type = 'text'; champ.value = it.range; champ.placeholder = 'toutes';
    champ.spellcheck = false; champ.title = 'Pages à garder : 1-3, 7 · 5- (jusqu’à la fin) · vide = toutes';
    champ.classList.toggle('faux', !plage(it));
    champ.oninput = () => { it.range = champ.value; champ.classList.toggle('faux', !plage(it)); renderBar(); };
    box.append(el('span', 'lab', 'Pages'), champ);
  }
  const rot = bouton('tourner', 'Pivoter de 90° à droite'); rot.disabled = it.status !== 'ok';
  rot.onclick = () => { it.rot = (it.rot + 90) % 360; render(); };
  const rm = bouton('x', 'Retirer');
  rm.onclick = () => { libere(it); docs.splice(docs.indexOf(it), 1); render(); };
  li.append(grip, el('span', 'ordre', String(i + 1).padStart(2, '0')), vignette(it), meta, box, rot, rm);
  return li;
}

function renderList() {
  const list = $('#list'), items = mode === 'pdf' ? docs : imgs;
  const actif = document.activeElement, focusPlage = actif && actif.classList.contains('plage') ? actif.closest('.ligne').dataset.id : null;
  const sel = focusPlage ? [actif.selectionStart, actif.selectionEnd] : null;
  list.replaceChildren(...items.map((it, i) => (mode === 'pdf' ? ligneDoc(it, i) : ligneImage(it))));
  list.hidden = !items.length;
  $('#drop').classList.toggle('compact', items.length > 0);
  if (focusPlage) { const c = list.querySelector(`.ligne[data-id="${focusPlage}"] .plage`); if (c) { c.focus(); c.setSelectionRange(...sel); } }
  // chaque réglage n'apparaît que s'il sert à un fichier de la liste (liste vide : ceux des images)
  const sortes = new Set(imgs.map(i => i.kind)), avecImg = !imgs.length || sortes.has('img'), avecPdf = sortes.has('pdf'), avecAudio = sortes.has('audio');
  $('#cNiveauChamp').hidden = $('#cMaxChamp').hidden = !(avecImg || avecPdf);
  $('#cQChamp').hidden = !(avecImg || avecPdf) || $('#cNiveau').value !== 'perso'; // le curseur sert au réglage « Sur mesure »
  $('#cFormatChamp').hidden = $('#cCibleChamp').hidden = !avecImg;
  $('#cAudioChamp').hidden = !avecAudio;
  $('#cMetaChamp').hidden = !(avecPdf || avecAudio);
  $('#cMeta').options[1].textContent = 'Retirer — ' + (avecPdf && avecAudio ? 'auteur, dates, tags audio' : avecAudio ? 'titre, artiste, pochette' : 'auteur, logiciel, dates');
  $('#cQChamp').classList.toggle('off', cfg.compresser.format === 'png' && !avecPdf);
  const seul = sortes.size <= 1, notes = []; // plusieurs sortes de fichiers : notes courtes pour que tout tienne sans défiler
  if (avecImg) notes.push(NOTES_C[cfg.compresser.format]);
  if (avecPdf) notes.push(seul ? 'Les PDF restent des PDF : leurs images sont recompressées avec ce niveau et cette taille maximale.' : 'Les PDF restent des PDF.');
  if (avecAudio) notes.push(seul ? `Audio en MP3 à débit variable (encodeur LAME), lisible partout${cfg.compresser.meta === 'retirer' ? '' : ' ; titre, artiste et pochette sont conservés'}. Un MP3 déjà plus léger que le réglage choisi est gardé tel quel.` : 'Audio en MP3 à débit variable.');
  $('#cNote').textContent = notes.join(' ');
  const reg = $('[data-pour=compresser]');
  reg.classList.toggle('serre', [...reg.querySelectorAll('.champ')].filter(c => !c.hidden).length >= 7);
}

function renderBar() {
  const sum = $('#sum'), go = $('#go'), clear = $('#clear');
  sum.replaceChildren();
  const b = t => el('b', '', t);
  if (mode === 'pdf') {
    const { ok, groupes, auto } = plan(), faux = ok.some(d => !plage(d));
    const pages = groupes.reduce((a, g) => a + g.parts.reduce((s, p) => s + p.idx.length, 0), 0), n = groupes.length;
    if (message) sum.append(el('span', message.cls, message.txt));
    else if (!docs.length) sum.append('Aucun fichier · les PDF et les images sont assemblés dans l’ordre de la liste');
    else if (faux) sum.append(el('span', 'err', 'Une plage de pages est invalide'));
    else if (ok.length) sum.append(`${pluriel(ok.length, 'fichier')} → `, b(pluriel(pages, 'page')), n > 1 ? ` · ${n} PDF dans un .zip` : '');
    else sum.append('Aucun fichier utilisable');
    const s = cfg.pdf.sortie;
    go.textContent = enCours ? 'Création…' : n > 1 ? (s === 'page' ? `Séparer en ${n} PDF` : `Créer ${n} PDF`) : s === 'fusion' && ok.length > 1 ? 'Fusionner en PDF' : 'Créer le PDF';
    go.disabled = enCours || !n || docs.some(d => d.status === 'working');
    clear.disabled = !docs.length || enCours;
    $('#pExt').textContent = n > 1 ? '.zip' : '.pdf';
    $('#pNomLab').textContent = n > 1 ? 'Nom de l’archive' : 'Nom du fichier';
    $('#pNom').placeholder = auto || 'automatique';
    return;
  }
  const done = imgs.filter(i => i.status === 'done'), valides = imgs.filter(i => i.status !== 'error' && i.status !== 'skip');
  const mot = mode === 'compresser' ? 'fichier' : 'image', nb = mode === 'compresser' ? imgs.length : imgs.filter(i => i.kind === 'img').length;
  if (!imgs.length) sum.append(mode === 'compresser' ? 'Aucun fichier' : 'Aucune image');
  else if (mode === 'compresser' && done.length) {
    const o = done.reduce((a, i) => a + i.orig, 0), n = done.reduce((a, i) => a + i.out.size, 0);
    sum.append(`${pluriel(nb, mot)} · ${fmtSize(o)} → `, b(fmtSize(n)), ' · ', b(`−${Math.max(0, Math.round((1 - n / o) * 100))} %`));
  } else if (done.length) sum.append(`${pluriel(nb, mot)} · `, b(String(done.length)), ` prête${done.length > 1 ? 's' : ''}`);
  else sum.append(`${pluriel(nb, mot)}…`);
  go.textContent = done.length > 1 ? 'Tout télécharger (.zip)' : 'Télécharger';
  go.disabled = !done.length || done.length !== valides.length;
  clear.disabled = !imgs.length;
}

function render() { renderList(); renderBar(); }

/* ---------- réglages */
const NOTES_C = {
  webp: 'Images en WebP : le plus léger, garde la transparence.',
  jpeg: 'Images en JPEG : lu partout ; les zones transparentes deviennent blanches.',
  png: 'Images en PNG : sans perte, la qualité ne s’applique pas ; le gain vient surtout de la taille maximale.',
};
const NOTES_V = {
  png: 'PNG : sans perte, avec transparence.',
  jpeg: 'JPEG : pas de transparence (fond blanc).',
  webp: 'WebP : léger, gère la transparence.',
  ico: 'ICO : un seul fichier avec 16, 32, 48, 64, 128 et 256 px, prêt pour un favicon.',
};
function choisir(sel, v, defaut) { sel.value = String(v); if (sel.selectedIndex < 0) sel.value = String(defaut); return sel.value; }
const borne = (v, d) => Math.min(10000, Math.max(1, Math.round(+v) || d));
function syncReglages() {
  const c = cfg.compresser, v = cfg.convertir, p = cfg.pdf;
  c.format = choisir($('#cFormat'), c.format, 'webp');
  c.max = +choisir($('#cMax'), c.max, 0);
  c.cible = +choisir($('#cCible'), c.cible, 0);
  c.nom = choisir($('#cNom'), c.nom, 'suffixe');
  c.meta = choisir($('#cMeta'), c.meta, 'garder');
  c.audio = choisir($('#cAudio'), c.audio, 'v4');
  $('#cQ').value = c.q; $('#cQVal').textContent = c.q;
  $('#cNiveau').value = !c.sur && ['55', '75', '90'].includes(String(c.q)) ? String(c.q) : 'perso';

  v.format = choisir($('#vFormat'), v.format, 'png');
  v.size = choisir($('#vTaille'), v.size, 'orig');
  v.fit = choisir($('#vAjust'), v.fit, 'cover');
  v.bg = choisir($('#vFond'), v.bg, 'transparent');
  v.orient = choisir($('#vOrient'), v.orient, '0');
  v.w = borne(v.w, 1200); v.h = borne(v.h, 1200);
  if (document.activeElement !== $('#vL')) $('#vL').value = v.w;
  if (document.activeElement !== $('#vH')) $('#vH').value = v.h;
  $('#vQ').value = v.q; $('#vQVal').textContent = v.q;
  const ico = v.format === 'ico', boite = v.size.startsWith('box:') || v.size === 'perso';
  $('#vQChamp').hidden = !(v.format === 'jpeg' || v.format === 'webp');
  $('#vTailleChamp').classList.toggle('off', ico);
  $('#vPersoChamp').hidden = ico || v.size !== 'perso';
  $('#vAjustChamp').hidden = ico || !boite;
  $('#vFondChamp').hidden = ico || !boite || v.fit !== 'contain';
  $('#vNote').textContent = NOTES_V[v.format];

  p.sortie = choisir($('#pSortie'), p.sortie, 'fusion');
  p.comp = choisir($('#pComp'), p.comp, 'aucune');
  p.page = choisir($('#pPage'), p.page, 'a4');
  p.meta = choisir($('#pMeta'), p.meta, 'garder');
  if (document.activeElement !== $('#pNom')) $('#pNom').value = p.nom;
}
let minuterie;
const change = () => { syncReglages(); memoriser(); renderList(); clearTimeout(minuterie); minuterie = setTimeout(run, 250); };
const surPdf = () => { syncReglages(); memoriser(); renderBar(); };
const lier = (id, ev, fn, apres = change) => { $(id)['on' + ev] = e => { fn(e.target.value); apres(); }; };
lier('#cNiveau', 'change', x => { cfg.compresser.sur = x === 'perso'; if (x !== 'perso') cfg.compresser.q = +x; });
lier('#cQ', 'input', x => { cfg.compresser.q = +x; });
lier('#cFormat', 'change', x => { cfg.compresser.format = x; });
lier('#cMax', 'change', x => { cfg.compresser.max = +x; });
lier('#cCible', 'change', x => { cfg.compresser.cible = +x; });
lier('#cNom', 'change', x => { cfg.compresser.nom = x; });
lier('#cMeta', 'change', x => { cfg.compresser.meta = x; });
lier('#cAudio', 'change', x => { cfg.compresser.audio = x; });
lier('#vFormat', 'change', x => { cfg.convertir.format = x; });
lier('#vQ', 'input', x => { cfg.convertir.q = +x; });
lier('#vTaille', 'change', x => { cfg.convertir.size = x; });
lier('#vL', 'input', x => { if (+x >= 1) cfg.convertir.w = borne(x, 1200); });
lier('#vH', 'input', x => { if (+x >= 1) cfg.convertir.h = borne(x, 1200); });
lier('#vAjust', 'change', x => { cfg.convertir.fit = x; });
lier('#vFond', 'change', x => { cfg.convertir.bg = x; });
lier('#vOrient', 'change', x => { cfg.convertir.orient = x; });
lier('#pSortie', 'change', x => { cfg.pdf.sortie = x; }, surPdf);
lier('#pComp', 'change', x => { cfg.pdf.comp = x; }, surPdf);
lier('#pPage', 'change', x => { cfg.pdf.page = x; }, surPdf);
lier('#pMeta', 'change', x => { cfg.pdf.meta = x; }, surPdf);
lier('#pNom', 'input', x => { cfg.pdf.nom = x; }, renderBar);
$('#vL').onblur = $('#vH').onblur = () => syncReglages();

/* ---------- modes */
function setMode(m) {
  if (!MODES[m]) return;
  mode = m;
  if (location.hash !== '#' + m) history.replaceState(null, '', '#' + m);
  document.body.dataset.mode = m;
  $$('.onglet').forEach(b => { const on = b.dataset.mode === m; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  $$('.reglages').forEach(s => { s.hidden = s.dataset.pour !== m; });
  $('#file').accept = MODES[m].accept;
  $('#dropT').textContent = MODES[m].drop;
  message = null;
  if (m === 'pdf') { version++; render(); chargerPdfLib().catch(() => {}); } else run();
}
$$('.onglet').forEach(b => (b.onclick = () => b.dataset.mode !== mode && setMode(b.dataset.mode)));
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (MODES[h] && h !== mode) setMode(h); });
$('#go').onclick = () => (mode === 'pdf' ? produire() : telecharger());
$('#clear').onclick = () => {
  if (mode === 'pdf') { docs.forEach(libere); docs.length = 0; message = null; render(); }
  else { version++; imgs.forEach(libere); imgs.length = 0; render(); }
};

/* ---------- entrée des fichiers : parcourir, glisser-déposer, coller */
function ajouter(liste) {
  const files = [...liste];
  if (!files.length) return;
  if (mode !== 'compresser' && files.every(f => isAudio(f) && !isImg(f))) setMode('compresser'); // l'audio se compresse seulement
  else if (mode === 'convertir' && files.some(isPdf)) setMode('pdf'); // un PDF ne se convertit pas en image : direction l'onglet PDF
  if (mode === 'pdf') ajouterDocs(files); else ajouterImages(files);
}
const drop = $('#drop'), list = $('#list');
const aDesFichiers = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
$('#file').onchange = e => { ajouter(e.target.files); e.target.value = ''; };
['dragenter', 'dragover'].forEach(ev => window.addEventListener(ev, e => { if (!aDesFichiers(e)) return; e.preventDefault(); drop.classList.add('over'); }));
window.addEventListener('dragleave', e => { if (!e.relatedTarget) drop.classList.remove('over'); });
window.addEventListener('drop', e => { if (!aDesFichiers(e)) return; e.preventDefault(); drop.classList.remove('over'); ajouter(e.dataTransfer.files); });
window.addEventListener('paste', e => { const f = e.clipboardData ? [...e.clipboardData.files] : []; if (f.length) { e.preventDefault(); ajouter(f); } });
drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#file').click(); } });

/* réordonner la liste PDF en glissant les lignes */
function effacerMarques() { list.querySelectorAll('.avant,.apres').forEach(l => l.classList.remove('avant', 'apres')); }
function cible(e) {
  const lignes = [...list.children];
  for (const li of lignes) { const r = li.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) return { li, apres: false }; }
  return lignes.length ? { li: lignes[lignes.length - 1], apres: true } : null;
}
list.addEventListener('dragover', e => {
  if (!glisse) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  const c = cible(e); effacerMarques(); if (c) c.li.classList.add(c.apres ? 'apres' : 'avant');
});
list.addEventListener('drop', e => {
  if (!glisse) return;
  e.preventDefault(); e.stopPropagation();
  const c = cible(e), it = glisse; effacerMarques(); glisse = null;
  if (!c || +c.li.dataset.id === it.id) return render();
  docs.splice(docs.indexOf(it), 1);
  const j = docs.findIndex(d => d.id === +c.li.dataset.id) + (c.apres ? 1 : 0);
  docs.splice(j, 0, it); render();
});

syncReglages();
setMode(mode);
})();
