/* Interface : visionneuse, historique, catégories et panneau d'outils, suppression de fond, collage, lot, export. */
(function () {
'use strict';
const $ = s => document.querySelector(s);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ICON = window.ICON;
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k.startsWith('on')) e[k] = v; else e.setAttribute(k, v); }
  for (const kid of kids.flat(Infinity)) if (kid != null) e.append(kid.nodeType ? kid : document.createTextNode(kid));
  return e;
};
const frame = () => new Promise(r => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 60); });
const PREVIEW_MAX = 1400, HIST_BUDGET = 700 * 1024 * 1024;

const view = $('#view'), vctx = view.getContext('2d'), viewport = $('#viewport'), wrap = $('#canvasWrap');
const panel = $('#panel'), cropBox = $('#cropBox'), selBox = $('#selBox'), brushCursor = $('#brushCursor');

/* live : l'aperçu de l'outil est affiché (faux juste après « Appliquer » ou une annulation).
   dirty : l'utilisateur a modifié un réglage sans l'appliquer (appliqué automatiquement en changeant d'outil). */
const S = { hist: [], idx: -1, original: null, name: 'image', zoom: 1, fit: true, vs: 1, shown: null, tool: null, params: {}, compare: false, proxy: null, pickCb: null, histCache: null,
  live: true, dirty: false, lastInGroup: {} };
const cur = () => (S.idx >= 0 ? S.hist[S.idx].img : null);
const TOOLS = window.TOOLS, GROUPS = window.TOOL_GROUPS, byId = Object.fromEntries(TOOLS.map(t => [t.id, t]));

let msgTimer;
function toast(msg, ms = 3500) { const el = $('#stMsg'); el.textContent = msg; clearTimeout(msgTimer); msgTimer = setTimeout(() => (el.textContent = ''), ms); }
function busy(on, text = 'Traitement…') { $('#busy').hidden = !on; $('#busyText').textContent = text; }

/* ================================================================= image <-> canvas */
async function decode(blob) {
  let bmp;
  try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch { bmp = await createImageBitmap(blob); }
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
  return { width: bmp.width, height: bmp.height, data: x.getImageData(0, 0, bmp.width, bmp.height).data };
}
async function loadBlob(blob, name) {
  busy(true, 'Chargement…'); await frame();
  try {
    const img = await decode(blob);
    S.name = (name || 'image').replace(/\.[^.]+$/, '') || 'image';
    S.hist = [{ img, label: 'Image ouverte' }]; S.idx = 0; S.original = img; S.proxy = null; S.fit = true; S.dirty = false;
    $('#exName').value = S.name;
    onImageChanged();
    // Ouvrir une image ne lance aucun outil ni aucun effet : on revient à l'Accueil.
    await selectTool('home', true);
    toast(`${img.width} × ${img.height} px chargé`);
  } catch (e) {
    const heic = /\.(heic|heif)$/i.test(name || '') || /heic|heif/i.test(blob.type || '');
    toast(heic ? 'Les photos HEIC d\'iPhone ne s\'ouvrent pas dans le navigateur : enregistrez-la d\'abord en JPEG (sur l\'iPhone : Réglages › Appareil photo › Formats › « Le plus compatible »)'
      : 'Impossible de lire cette image : le fichier est abîmé ou son format n\'est pas pris en charge (JPEG, PNG, WebP, GIF, BMP, AVIF conviennent)', 9000);
  }
  busy(false);
}

function draw(img, vs = 1) {
  S.shown = img; S.vs = vs;
  if (view.width !== img.width || view.height !== img.height) { view.width = img.width; view.height = img.height; }
  vctx.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  layout();
}
/** Affiche le contenu déjà dessiné dans `view` (w × h, échelle vs par rapport à la pleine résolution). */
function setShown(w, hh, vs) { S.shown = { width: w, height: hh }; S.vs = vs; layout(); updatePending(); }
function clearStage() { S.shown = null; layout(); }
function fitZoom() {
  if (!S.shown) return;
  const w = S.shown.width / S.vs, hh = S.shown.height / S.vs;
  const padB = parseFloat(getComputedStyle(viewport).paddingBottom) || 0; // place de la barre de zoom flottante
  S.zoom = clamp(Math.min((viewport.clientWidth - 48) / w, (viewport.clientHeight - padB - 32) / hh), 0.02, 4);
}
function layout() {
  wrap.hidden = !S.shown; $('#zoomBar').hidden = !S.shown;
  if (!S.shown) { updateOverlays(); return; }
  if (S.fit) fitZoom();
  wrap.style.width = (S.shown.width / S.vs) * S.zoom + 'px'; wrap.style.height = (S.shown.height / S.vs) * S.zoom + 'px';
  view.classList.toggle('pixel', S.zoom >= 2);
  $('#zoomLabel').textContent = Math.round(S.zoom * 100) + ' %';
  updateOverlays();
}
function setZoom(z, cx, cy) {
  if (!S.shown) return;
  z = clamp(z, 0.02, 32);
  const r = wrap.getBoundingClientRect(), ix = (cx - r.left) / S.zoom, iy = (cy - r.top) / S.zoom;
  S.fit = false; S.zoom = z; layout();
  const r2 = wrap.getBoundingClientRect();
  viewport.scrollLeft += r2.left + ix * z - cx; viewport.scrollTop += r2.top + iy * z - cy;
}
function zoomBy(k) { const r = viewport.getBoundingClientRect(); setZoom(k ? S.zoom * k : 1, r.left + r.width / 2, r.top + r.height / 2); }
function onImageChanged() {
  const c = cur();
  $('#stDims').textContent = c ? `${c.width} × ${c.height} px · ${((c.width * c.height) / 1e6).toFixed(2)} Mpx` : 'Aucune image';
  $('#docTitle').replaceChildren(...(c ? [h('b', {}, S.name), `  ·  ${c.width} × ${c.height}`] : []));
  $('#btnUndo').disabled = S.idx <= 0; $('#btnRedo').disabled = S.idx >= S.hist.length - 1;
  $('#btnOriginal').disabled = !c || c === S.original;
  S.histCache = null;
}
function updateDrop() { $('#dropHint').classList.toggle('hidden', !!cur() || !!(S.tool && S.tool.id === 'collage')); }

/* ================================================================= historique */
function commit(img, label, name) {
  S.hist.length = S.idx + 1; S.hist.push({ img, label }); S.idx = S.hist.length - 1; S.proxy = null;
  if (!S.original) { S.original = img; if (name) { S.name = name; $('#exName').value = name; } }
  let bytes = 0; for (const e of S.hist) bytes += e.img.data.length;
  while (bytes > HIST_BUDGET && S.hist.length > 2) { bytes -= S.hist[0].img.data.length; S.hist.shift(); S.idx--; }
  S.fit = true; S.dirty = false; S.live = false; afterChange(); toast(label + ' — appliqué');
}
function jump(i) { if (i < 0 || i >= S.hist.length || i === S.idx) return; S.idx = i; S.proxy = null; S.fit = true; S.dirty = false; S.live = false; afterChange(); }
function afterChange() {
  onImageChanged(); updateDrop(); draw(cur(), 1);
  const t = S.tool; if (!t) return;
  if (t.custom) { MODS[t.custom].onImage && MODS[t.custom].onImage(); }
  else { S.params[t.id] = defaults(t); buildPanel(); schedulePreview(); }
  updatePending();
}
$('#btnUndo').onclick = () => jump(S.idx - 1);
$('#btnRedo').onclick = () => jump(S.idx + 1);
$('#btnOriginal').onclick = () => { if (S.original && cur() !== S.original) commit(S.original, 'Retour à l\'original'); };

/* ================================================================= catégories, outils, panneau */
function buildRail() {
  const rail = $('#rail'); rail.innerHTML = '';
  for (const g of GROUPS) {
    if (g.id === 'fond' || g.id === 'collage') rail.append(h('div', { class: 'rsep' }));
    const n = TOOLS.filter(t => t.group === g.id).length;
    rail.append(h('button', { class: 'rbtn', 'data-g': g.id, title: g.label + (n > 1 ? ` (${n} outils)` : ''), onclick: () => selectGroup(g.id) }, ICON(g.icon), h('span', {}, g.label)));
  }
}
function selectGroup(g) {
  if (S.tool && S.tool.group === g) return;
  selectTool(S.lastInGroup[g] || TOOLS.find(t => t.group === g).id);
}
function defaults(t) {
  const p = {}; for (const c of t.controls || []) if (c.id && c.value !== undefined) p[c.id] = c.value;
  if (t.init && cur()) Object.assign(p, t.init(cur()));
  return p;
}
async function selectTool(id, keepParams) {
  const prev = S.tool;
  // Réglage modifié mais pas appliqué : on l'applique plutôt que de le perdre (Ctrl+Z pour annuler).
  if (prev && prev.id !== id && S.dirty && !prev.custom && cur()) await applyTool(true);
  if (prev && prev.custom && MODS[prev.custom].leave) MODS[prev.custom].leave();
  const t = S.tool = byId[id]; S.pickCb = null; S.dirty = false; S.live = true; S.lastInGroup[t.group] = id;
  document.querySelectorAll('.rbtn').forEach(b => b.classList.toggle('active', b.dataset.g === t.group));
  viewport.className = t.mode ? 'tool-' + t.mode : t.id === 'collage' ? 'tool-collage' : ''; viewport.style.cursor = '';
  $('#cmpGroup').hidden = !!(t.custom && t.custom !== 'bg'); // « Avant / après » n'a de sens qu'avec un effet en aperçu
  if (!S.params[id] || !keepParams) S.params[id] = S.params[id] && t.custom ? S.params[id] : defaults(t);
  if (t.init && cur()) Object.assign(S.params[id], t.init(cur()));
  updateDrop();
  if (cur()) draw(cur(), 1); else if (t.id !== 'collage') clearStage();
  buildPanel(); panel.scrollTop = 0;
  if (t.custom && MODS[t.custom].enter) MODS[t.custom].enter();
  else schedulePreview();
  updateOverlays(); updatePending();
}

let refs = [];
const secOpen = new Map(); // état ouvert/fermé des sections du panneau, conservé d'un rebuild à l'autre
/** Section repliable : renvoie [élément, corps]. */
function makeSection(label, closed) {
  const key = (S.tool ? S.tool.id : '') + ':' + label.replace(/\s*\(\d+\)$/, ''), body = h('div', { class: 'sec-body' });
  const d = h('details', { class: 'sec' }, h('summary', {}, h('span', { class: 'chev' }, ICON('chevron')), label), body);
  d.open = secOpen.has(key) ? secOpen.get(key) : !closed;
  d.addEventListener('toggle', () => secOpen.set(key, d.open));
  return [d, body];
}
/** Construit des contrôles dans `box`. onChange(id) est appelé après chaque modification. */
function buildControls(box, controls, p, onChange, api) {
  const local = []; let target = box;
  const set = (id, v) => { p[id] = v; onChange(id); };
  for (const c of controls) {
    let wrapEl, inp, valEl;
    const cls = 'ctl' + (c.half ? ' half' : '');
    if (c.type === 'range') {
      valEl = h('b'); inp = h('input', { type: 'range', min: c.min, max: c.max, step: c.step });
      const lab = h('label', { title: 'Double-clic : valeur par défaut' }, c.label, valEl);
      if (c.value !== undefined) lab.ondblclick = () => set(c.id, c.value);
      wrapEl = h('div', { class: cls }, lab, inp);
      inp.oninput = () => set(c.id, +inp.value);
    } else if (c.type === 'number') {
      inp = h('input', { type: 'number', min: c.min, max: c.max, step: c.step });
      wrapEl = h('div', { class: cls }, h('label', {}, c.label), inp);
      inp.oninput = () => { if (inp.value !== '') set(c.id, +inp.value); };
    } else if (c.type === 'select') {
      inp = h('select', {}, c.options.map(([v, l]) => h('option', { value: v }, l)));
      wrapEl = h('div', { class: cls }, h('label', {}, c.label), inp);
      inp.onchange = () => set(c.id, inp.value);
    } else if (c.type === 'seg') {
      inp = h('div', { class: 'seg', role: 'group' }, c.options.map(([v, l]) => h('button', { type: 'button', 'data-v': v, onclick: () => set(c.id, v) }, l)));
      wrapEl = h('div', { class: cls }, c.label ? h('label', {}, c.label) : null, inp);
    } else if (c.type === 'textarea') {
      inp = h('textarea', { rows: 2, spellcheck: 'false' });
      wrapEl = h('div', { class: cls }, h('label', {}, c.label), inp);
      inp.oninput = () => set(c.id, inp.value);
    } else if (c.type === 'color') {
      inp = h('input', { type: 'color' });
      wrapEl = h('div', { class: cls }, h('label', {}, c.label), inp);
      inp.oninput = () => set(c.id, inp.value);
    } else if (c.type === 'check') {
      inp = h('input', { type: 'checkbox' });
      wrapEl = h('div', { class: cls + ' chk' }, h('label', {}, inp, c.label));
      inp.onchange = () => set(c.id, inp.checked);
    } else if (c.type === 'btns') {
      wrapEl = h('div', { class: 'ctl btns' + (c.grid ? ' grid2' : '') }, c.buttons.map(b => h('button', { class: 'small', type: 'button', onclick: () => b.run(api, p) }, b.icon ? ICON(b.icon) : null, h('span', {}, b.label))));
    } else if (c.type === 'presets') {
      inp = h('div', { class: 'presets' }, c.items.map(([v, l]) => h('button', { type: 'button', 'data-v': v, title: l, onclick: () => set(c.id, v) }, h('canvas', { width: 84, height: 84 }), h('span', {}, l))));
      wrapEl = h('div', { class: 'ctl' }, inp);
      presetThumbs(inp, c);
    } else if (c.type === 'info') {
      inp = h('div', { class: 'info' }); wrapEl = h('div', { class: 'ctl' }, inp);
    } else if (c.type === 'hist') {
      inp = h('canvas', { class: 'hist', width: 540, height: 220 }); wrapEl = h('div', { class: 'ctl' }, inp);
    } else if (c.type === 'section') { const [d, body] = makeSection(c.label, c.closed); box.append(d); target = body; local.push({ c, wrapEl: d }); continue; }
    else if (c.type === 'html') { wrapEl = c.node; }
    target.append(wrapEl); local.push({ c, wrapEl, inp, valEl });
  }
  return local;
}
/** Vignettes des filtres : calculées sur une petite version carrée de l'image, sans bloquer l'interface. */
function presetThumbs(box, c) {
  setTimeout(() => {
    const src = cur(); if (!src || !box.isConnected) return;
    const { img } = getProxy(), s = Math.min(img.width, img.height);
    const sq = E.crop(img, (img.width - s) / 2, (img.height - s) / 2, s, s), base = E.resize(sq, 84, 84, 'bilinear');
    const btns = [...box.querySelectorAll('button')]; let i = 0;
    const step = () => {
      if (!box.isConnected || cur() !== src) return;
      const b = btns[i++]; if (!b) return;
      const out = c.thumb(base, b.dataset.v); b.firstChild.getContext('2d').putImageData(new ImageData(out.data, 84, 84), 0, 0);
      setTimeout(step, 0);
    };
    step();
  }, 40);
}
function syncRefs(list, p) {
  const img = cur();
  for (const r of list) {
    const { c, wrapEl, inp, valEl } = r;
    if (c.show) wrapEl.hidden = !c.show(p);
    if (c.type === 'range' || c.type === 'number' || c.type === 'select' || c.type === 'color' || c.type === 'textarea') {
      if (document.activeElement !== inp || (c.type !== 'number' && c.type !== 'textarea')) inp.value = p[c.id];
      if (valEl) valEl.textContent = (+p[c.id]).toFixed(c.step >= 1 ? 0 : Number.isInteger(Math.round(c.step * 1000) / 100) && Math.round(c.step * 10) === c.step * 10 ? 1 : 2) + (c.unit || '');
    } else if (c.type === 'seg' || c.type === 'presets') inp.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === String(p[c.id])));
    else if (c.type === 'check') inp.checked = !!p[c.id];
    else if (c.type === 'info' && img) inp.textContent = c.text(p, img);
    else if (c.type === 'hist' && img) drawHist(inp, c.markers && c.markers.map(m => p[m]));
  }
}
function drawHist(canvas, markers) {
  const c = canvas.getContext('2d'), W = canvas.width, H = canvas.height; c.clearRect(0, 0, W, H);
  if (!S.histCache) S.histCache = E.histogram(cur());
  const hs = S.histCache; let max = 1;
  for (const k of ['r', 'g', 'b']) for (let i = 1; i < 255; i++) max = Math.max(max, hs[k][i]);
  c.globalCompositeOperation = 'lighter';
  for (const [k, col] of [['r', '#ff4d4d'], ['g', '#3ddc84'], ['b', '#4d8dff']]) {
    c.fillStyle = col + '99'; c.beginPath(); c.moveTo(0, H);
    for (let i = 0; i < 256; i++) c.lineTo((i / 255) * W, H - Math.min(1, hs[k][i] / max) * (H - 4));
    c.lineTo(W, H); c.fill();
  }
  c.globalCompositeOperation = 'source-over';
  if (markers) for (const m of markers) { c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo((m / 255) * W, 0); c.lineTo((m / 255) * W, H); c.stroke(); }
}

function toolTabs(t) {
  const list = TOOLS.filter(x => x.group === t.group);
  if (list.length < 2) return null;
  return h('div', { class: 'ptools' }, list.map(x => h('button', { class: 'ptool' + (x.id === t.id ? ' active' : ''), title: x.name, onclick: () => x.id !== t.id && selectTool(x.id) }, ICON(x.icon), h('span', {}, x.name))));
}
const footer = (btns, attrs = {}) => h('div', Object.assign({ class: 'footer' }, attrs), btns);
const noImage = () => h('div', { class: 'pbody' }, h('div', { class: 'info' }, 'Ouvrez d\'abord une image pour utiliser cet outil.'),
  h('div', { class: 'ctl btns', style: 'margin-top:10px' }, h('button', { class: 'primary', onclick: () => $('#file').click() }, ICON('folder'), h('span', {}, 'Ouvrir une image'))));
function buildPanel() {
  const t = S.tool; panel.innerHTML = '';
  const tabs = toolTabs(t); if (tabs) panel.append(tabs);
  panel.append(h('div', { class: 'phead' }, h('div', { class: 'hic' }, ICON(t.icon)), h('div', {}, h('h2', {}, t.name), h('p', { class: 'desc' }, t.desc || ''))));
  if (t.custom) { MODS[t.custom].build(panel); return; }
  if (!cur()) { panel.append(noImage()); return; }
  const p = S.params[t.id], body = h('div', { class: 'pbody' }); panel.append(body);
  const refresh = () => { syncRefs(refs, p); updateOverlays(); schedulePreview(); };
  const api = { cur, commit, toast, sync: () => { markDirty(); refresh(); } };
  const onChange = id => { if (t.onChange) t.onChange(id, p, cur()); markDirty(); refresh(); };
  refs = buildControls(body, t.controls, p, onChange, api);
  syncRefs(refs, p);
  panel.append(footer([
    h('button', { class: 'primary', title: 'Appliquer à l\'image (Ctrl+Entrée)', onclick: () => applyTool() }),
    h('button', { title: 'Revenir aux réglages par défaut', onclick: () => { S.params[t.id] = defaults(t); S.dirty = false; S.live = true; buildPanel(); schedulePreview(); updateOverlays(); updatePending(); } }, 'Réinitialiser')],
  { 'data-apply': '' }));
  updateFooter();
}
function markDirty() { S.dirty = true; S.live = true; updateFooter(); updatePending(); }
function updateFooter() {
  const f = panel.querySelector('.footer[data-apply]'); if (!f) return;
  const b = f.querySelector('.primary'), done = !S.live && !S.dirty;
  f.classList.toggle('dirty', S.dirty); b.disabled = done;
  b.replaceChildren(ICON('check'), h('span', {}, done ? 'Appliqué' : 'Appliquer'));
}
/** Vrai si la visionneuse montre un résultat qui n'est pas encore dans l'historique. */
function isPending() {
  const t = S.tool; if (!t) return false;
  if (t.custom) return !!(MODS[t.custom].pending && MODS[t.custom].pending());
  return !!cur() && (S.dirty || (S.live && t.preview !== false && !t.idle));
}
function updatePending() { $('#stPending').hidden = !isPending(); }
async function applyPending() {
  if (!isPending()) return;
  const t = S.tool;
  if (t.custom) { if (MODS[t.custom].apply) await MODS[t.custom].apply(); } else await applyTool();
}

/* ----------------------------------------------------------------- aperçu rapide (proxy basse résolution) et application */
function scaledParams(t, scale) {
  const q = Object.assign({}, S.params[t.id]);
  for (const c of t.controls) if (c.px) q[c.id] = q[c.id] * scale;
  return q;
}
function getProxy() {
  const c = cur(), m = Math.max(c.width, c.height);
  if (m <= PREVIEW_MAX) return { img: c, scale: 1 };
  if (S.proxy && S.proxy.src === c) return S.proxy;
  const s = PREVIEW_MAX / m;
  S.proxy = { src: c, scale: s, img: E.resize(c, Math.round(c.width * s), Math.round(c.height * s), 'bicubic') };
  return S.proxy;
}
let previewTimer;
function schedulePreview() { clearTimeout(previewTimer); previewTimer = setTimeout(runPreview, 50); }
function runPreview() {
  const t = S.tool, c = cur(); if (!t || !c || t.custom) return;
  if (S.compare || t.preview === false || !S.live) { draw(c, 1); return; }
  const { img, scale } = getProxy();
  try { draw(t.run(img, scaledParams(t, scale)), scale); }
  catch (e) { toast('Erreur : ' + e.message, 6000); draw(c, 1); }
}
async function applyTool(auto) {
  const t = S.tool, c = cur(); if (!t || t.custom) return;
  if (!c) return toast('Ouvrez d\'abord une image');
  busy(true, t.name + '…'); await frame();
  try {
    const out = t.run(c, scaledParams(t, 1)); busy(false); commit(out, t.name);
    if (auto) toast(`« ${t.name} » appliqué automatiquement — Ctrl+Z pour annuler`, 5000);
  } catch (e) { busy(false); toast('Erreur : ' + e.message, 6000); }
}

/* ================================================================= superpositions (recadrage, case de collage, pinceau) */
function updateOverlays() {
  const t = S.tool, c = cur();
  if (t && t.mode === 'crop' && c && S.shown) {
    const p = S.params.crop; cropBox.hidden = false;
    Object.assign(cropBox.style, { left: p.x * S.zoom + 'px', top: p.y * S.zoom + 'px', width: p.w * S.zoom + 'px', height: p.h * S.zoom + 'px' });
  } else cropBox.hidden = true;
  if (t && t.custom && MODS[t.custom] && MODS[t.custom].overlay) MODS[t.custom].overlay(); else selBox.hidden = true;
}
const toImg = e => { const r = wrap.getBoundingClientRect(); return [(e.clientX - r.left) / S.zoom, (e.clientY - r.top) / S.zoom]; };

/* ================================================================= interactions souris sur la visionneuse */
let drag = null;
/** Bords/coins du cadre de recadrage sous le pointeur (tolérance 8 px écran), ou null. */
function cropEdges(p, c, ix, iy) {
  if (p.w >= c.width && p.h >= c.height) return null;
  const tol = 8 / S.zoom, inX = ix >= p.x - tol && ix <= p.x + p.w + tol, inY = iy >= p.y - tol && iy <= p.y + p.h + tol;
  const L = inY && Math.abs(ix - p.x) <= tol, R = inY && Math.abs(ix - p.x - p.w) <= tol, T = inX && Math.abs(iy - p.y) <= tol, B = inX && Math.abs(iy - p.y - p.h) <= tol;
  return L || R || T || B ? { L, R: R && !L, T, B: B && !T } : null;
}
const edgeCursor = e => !e ? '' : (e.T && e.L) || (e.B && e.R) ? 'nwse-resize' : (e.T && e.R) || (e.B && e.L) ? 'nesw-resize' : e.L || e.R ? 'ew-resize' : 'ns-resize';
const curMod = () => (S.tool && S.tool.custom ? MODS[S.tool.custom] : null);
/** Outil « déplacer » (texte) : place le point d'ancrage sous le pointeur. */
function moveTo(ix, iy, c) {
  const p = S.params[S.tool.id];
  p.x = Math.round(clamp((ix / c.width) * 100, 0, 100) * 2) / 2; p.y = Math.round(clamp((iy / c.height) * 100, 0, 100) * 2) / 2;
  markDirty(); syncRefs(refs, p); schedulePreview();
}
viewport.addEventListener('wheel', e => {
  if (!S.shown) return; e.preventDefault();
  const m = curMod(); if (m && m.wheel) { const [ix, iy] = toImg(e); if (m.wheel(e, ix, iy)) return; }
  setZoom(S.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
}, { passive: false });
viewport.addEventListener('pointerdown', e => {
  if (!S.shown || e.button > 1) return;
  const c = cur(), t = S.tool, m = curMod(), [ix, iy] = toImg(e);
  if (S.espace || e.button === 1) { // Espace maintenu ou clic molette : on déplace l'image, quel que soit l'outil
    drag = { type: 'pan', x: e.clientX, y: e.clientY, sl: viewport.scrollLeft, st: viewport.scrollTop };
    viewport.classList.add('panning'); viewport.setPointerCapture(e.pointerId); return;
  }
  if (S.pickCb && c && e.button === 0) { const cb = S.pickCb; S.pickCb = null; viewport.classList.remove('tool-pick'); cb(clamp(Math.floor(ix), 0, c.width - 1), clamp(Math.floor(iy), 0, c.height - 1)); return; }
  if (m && m.pointerDown && m.pointerDown(e, ix, iy)) { drag = { type: 'mod', m }; viewport.setPointerCapture(e.pointerId); return; }
  if (t && t.mode === 'crop' && c && e.button === 0) {
    const p = S.params.crop;
    const inside = ix >= p.x && ix <= p.x + p.w && iy >= p.y && iy <= p.y + p.h && (p.w < c.width || p.h < c.height);
    const eh = cropEdges(p, c, ix, iy);
    if (eh) { viewport.setPointerCapture(e.pointerId); drag = Object.assign({ type: 'cropedge', x1: p.x + p.w, y1: p.y + p.h }, eh, { x0: p.x, y0: p.y }); return; }
    drag = inside ? { type: 'cropmove', ox: ix - p.x, oy: iy - p.y } : { type: 'crop', sx: clamp(ix, 0, c.width), sy: clamp(iy, 0, c.height) };
    viewport.setPointerCapture(e.pointerId); return;
  }
  if (t && t.mode === 'move' && c && e.button === 0) { drag = { type: 'move' }; moveTo(ix, iy, c); viewport.setPointerCapture(e.pointerId); return; }
  drag = { type: 'pan', x: e.clientX, y: e.clientY, sl: viewport.scrollLeft, st: viewport.scrollTop };
  viewport.classList.add('panning'); viewport.setPointerCapture(e.pointerId);
});
viewport.addEventListener('pointermove', e => {
  if (!S.shown) return;
  const c = cur(), m = curMod(), [ix, iy] = toImg(e), px = Math.floor(ix), py = Math.floor(iy);
  if (c && S.tool.id !== 'collage' && px >= 0 && py >= 0 && px < c.width && py < c.height) {
    const i = (py * c.width + px) * 4, d = c.data;
    $('#stPos').textContent = `x ${px}  y ${py}`;
    $('#stPix').replaceChildren(h('span', { class: 'swatch', style: `background:rgba(${d[i]},${d[i + 1]},${d[i + 2]},${d[i + 3] / 255})` }), `RGBA ${d[i]}, ${d[i + 1]}, ${d[i + 2]}, ${d[i + 3]}  ${E.rgbToHex(d[i], d[i + 1], d[i + 2])}`);
  }
  if (m && m.pointerMove) m.pointerMove(e, ix, iy);
  if (S.tool.mode === 'crop' && c && !drag) viewport.style.cursor = edgeCursor(cropEdges(S.params.crop, c, ix, iy));
  if (!drag) return;
  if (drag.type === 'pan') { viewport.scrollLeft = drag.sl - (e.clientX - drag.x); viewport.scrollTop = drag.st - (e.clientY - drag.y); }
  else if (drag.type === 'mod') drag.m.dragMove(e, ix, iy);
  else if (drag.type === 'move') moveTo(ix, iy, c);
  else if (drag.type === 'crop' || drag.type === 'cropmove' || drag.type === 'cropedge') {
    const p = S.params.crop, t = S.tool;
    if (drag.type === 'cropedge') {
      let { x0, y0, x1, y1 } = drag;
      if (drag.L) x0 = clamp(Math.round(ix), 0, x1 - 1); if (drag.R) x1 = clamp(Math.round(ix), x0 + 1, c.width);
      if (drag.T) y0 = clamp(Math.round(iy), 0, y1 - 1); if (drag.B) y1 = clamp(Math.round(iy), y0 + 1, c.height);
      Object.assign(p, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      t.onChange(drag.L || drag.R ? 'w' : 'h', p, c);
      if (drag.L && !drag.R) p.x = clamp(drag.x1 - p.w, 0, c.width - p.w);
      if (drag.T && !drag.B) p.y = clamp(drag.y1 - p.h, 0, c.height - p.h);
    } else if (drag.type === 'cropmove') { p.x = clamp(Math.round(ix - drag.ox), 0, c.width - p.w); p.y = clamp(Math.round(iy - drag.oy), 0, c.height - p.h); }
    else {
      const x1 = clamp(ix, 0, c.width), y1 = clamp(iy, 0, c.height);
      p.x = Math.round(Math.min(drag.sx, x1)); p.y = Math.round(Math.min(drag.sy, y1));
      p.w = Math.max(1, Math.round(Math.abs(x1 - drag.sx))); p.h = Math.max(1, Math.round(Math.abs(y1 - drag.sy)));
      const r = p.ratio === '-1' ? c.width / c.height : +p.ratio;
      if (r > 0) { p.h = Math.max(1, Math.round(p.w / r)); if (y1 < drag.sy) p.y = Math.round(drag.sy - p.h); if (p.y < 0) { p.y = 0; } if (p.y + p.h > c.height) { p.h = c.height - p.y; p.w = Math.round(p.h * r); } if (x1 < drag.sx) p.x = Math.round(drag.sx - p.w); }
      t.onChange('drag', p, c);
    }
    if (!S.dirty) markDirty();
    syncRefs(refs, p); updateOverlays();
  }
});
const endDrag = () => { if (drag && drag.type === 'mod' && drag.m.dragEnd) drag.m.dragEnd(); drag = null; viewport.classList.remove('panning'); };
viewport.addEventListener('pointerup', endDrag); viewport.addEventListener('pointercancel', endDrag);
viewport.addEventListener('pointerleave', () => { if (S.tool && S.tool.id === 'bg') brushCursor.hidden = true; });
window.addEventListener('resize', () => { if (S.fit) layout(); });

/* ================================================================= module : suppression d'arrière-plan */
const BG = { img: null, model: null, modelKey: '', dist: null, idx: null, rawKey: '', a0: null, refKey: '', alpha: null, renKey: '', base: null, final: null, imgData: null,
  ovMode: null, ovCov: null, touched: null, strokes: [], refaire: [], strokeId: 0, keyColors: [], stats: null, timer: 0, stroke: null, rafPending: false, leaving: false,
  ia: null, iaEtat: '', iaErreur: '', iaDuree: 0, iaJeton: 0, iaDejaFait: false, bgPix: null, bgPixKey: '', lance: false };
// methode : 'ia' (le modèle repère le sujet, toute photo) ou 'uni' (fond d'une couleur, pixels exacts)
const BG_DEFAULTS = { methode: 'ia', nettete: 30, tol: 28, soft: 14, contiguous: true, k: 2, islands: 0, fillHoles: 0, shift: 0, feather: 0, defringe: 100,
  keyMode: 'auto', view: 'result', bgPreview: 'checker', brush: 'off', size: 40, hardness: 70 };
// Détourage par IA : calculé par le serveur de Mes outils (outils/ia/detourage.py), sur ce PC, hors ligne.
// Version en ligne (page workplace du portfolio, sans serveur) : le même modèle tourne dans le navigateur (js/ia-web.js).
const IA_URL = location.port === '8780' ? '/api/detourer' : 'http://127.0.0.1:8780/api/detourer';
const IA_SUR_CE_PC = location.protocol === 'file:' || /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
let iaWeb = null;
function iaNavigateur(cv) {
  iaWeb = iaWeb || new Promise((ok, ko) => {
    if (window.IAWeb) return ok(window.IAWeb);
    const s = h('script', { src: 'js/ia-web.js' });
    s.onload = () => ok(window.IAWeb); s.onerror = () => { iaWeb = null; ko(new Error('le module d\'IA est introuvable')); };
    document.head.append(s);
  });
  return iaWeb.then(ia => ia.masque(cv, texte => busy(true, texte)));
}

function bgReset() {
  Object.assign(BG, { img: null, model: null, modelKey: '', dist: null, idx: null, rawKey: '', a0: null, refKey: '', alpha: null, renKey: '', base: null, final: null, imgData: null, ovMode: null, ovCov: null, touched: null, strokes: [], refaire: [], stroke: null, stats: null,
    ia: null, iaEtat: '', iaErreur: '', bgPix: null, bgPixKey: '', lance: false });
}

/* --- IA : la page envoie une copie réduite (1024 px max, la taille de travail du modèle), reçoit le masque */
async function iaMasque(img) {
  const k = Math.min(1, 1024 / Math.max(img.width, img.height));
  const sw = Math.max(1, Math.round(img.width * k)), sh = Math.max(1, Math.round(img.height * k));
  const petit = k < 1 ? E.resize(img, sw, sh, 'bilinear') : img;
  const cv = h('canvas', { width: sw, height: sh });
  cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(petit.data), sw, sh), 0, 0);
  let m;
  if (!IA_SUR_CE_PC) m = await iaNavigateur(cv);
  else {
    const envoi = await new Promise(r => cv.toBlob(r, 'image/png'));
    const stop = new AbortController(), minuterie = setTimeout(() => stop.abort(), 120000);
    let r;
    try { r = await fetch(IA_URL, { method: 'POST', headers: { 'X-Mes-Outils': '1', 'Content-Type': 'image/png' }, body: envoi, signal: stop.signal }); }
    catch (e) { throw e.name === 'AbortError' ? new Error('l\'analyse a pris trop de temps') : e; }
    finally { clearTimeout(minuterie); }
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erreur || `erreur ${r.status}`);
    const bmp = await createImageBitmap(await r.blob());
    const c2 = h('canvas', { width: sw, height: sh }), x = c2.getContext('2d', { willReadFrequently: true });
    x.drawImage(bmp, 0, 0, sw, sh);
    m = { width: sw, height: sh, data: x.getImageData(0, 0, sw, sh).data };
  }
  if (sw !== img.width || sh !== img.height) m = E.resize(m, img.width, img.height, 'bilinear');
  const n = img.width * img.height, out = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) out[i] = m.data[i * 4];
  return out;
}
async function iaLancer(img) {
  const jeton = ++BG.iaJeton, t0 = performance.now();
  BG.iaEtat = 'calcul'; BG.iaErreur = ''; iaStatut();
  busy(true, BG.iaDejaFait ? 'L\'IA repère le sujet…' : 'L\'IA repère le sujet… (la première fois, quelques secondes de plus)');
  try {
    const m = await iaMasque(img);
    if (jeton !== BG.iaJeton || cur() !== img) return; // image changée entre-temps
    BG.ia = m; BG.iaEtat = 'ok'; BG.iaDuree = (performance.now() - t0) / 1000; BG.iaDejaFait = true; BG.rawKey = '';
    if (S.tool && S.tool.id === 'bg' && S.params.bg.methode === 'ia') { busy(true, 'Finitions des bords…'); await frame(); bgCompute(); }
  } catch (e) {
    if (jeton !== BG.iaJeton) return;
    BG.iaEtat = 'erreur';
    BG.iaErreur = e instanceof TypeError && IA_SUR_CE_PC ? 'Mes outils ne répond pas. Rouvrez « Mes outils » depuis le Bureau, puis cliquez sur Réessayer' : e.message;
    toast('Détourage automatique impossible — essayez la méthode « Fond uni »', 6000);
  } finally {
    if (jeton === BG.iaJeton) { busy(false); iaStatut(); bgBoutons(); }
  }
}
/** Lance la suppression du fond (bouton « Supprimer le fond », Ctrl+Entrée, action rapide). Rien ne part tout seul. */
function bgLancer() {
  const img = cur(); if (!img || !S.tool || S.tool.id !== 'bg') return;
  if (BG.img !== img) { bgReset(); BG.img = img; }
  BG.lance = true; if (BG.iaEtat === 'erreur') BG.iaEtat = '';
  bgBoutons(); bgSchedule(0);
}
function bgBoutons() {
  const b = $('#bgLancer'), a = $('#bgAppliquer'), calcul = BG.iaEtat === 'calcul';
  if (b) { b.hidden = BG.lance && !calcul; b.disabled = calcul; b.lastChild.textContent = calcul ? 'Analyse en cours…' : 'Supprimer le fond'; }
  if (a) a.disabled = !BG.final;
}
function iaStatut() {
  const el = $('#iaStatut'); if (!el) return;
  const p = S.params.bg || {};
  el.hidden = p.methode !== 'ia';
  el.className = 'ia-statut ' + (BG.iaEtat || 'attente');
  if (BG.iaEtat === 'calcul') el.replaceChildren(h('i', { class: 'pt' }), h('span', {}, 'Analyse de l\'image en cours…'));
  else if (BG.iaEtat === 'ok') el.replaceChildren(ICON('check'), h('span', {}, `Sujet repéré en ${BG.iaDuree.toFixed(1).replace('.', ',')} s. Vérifiez le résultat, puis corrigez au pinceau si besoin.`));
  else if (BG.iaEtat === 'erreur') el.replaceChildren(ICON('x'), h('span', {}, `L'IA n'a pas pu analyser l'image : ${BG.iaErreur}. `),
    h('button', { class: 'small', type: 'button', onclick: () => bgLancer() }, 'Réessayer'));
  else el.replaceChildren(h('span', {}, BG.lance ? 'Préparation…' : 'Rien n\'est encore retiré. Cliquez sur « Supprimer le fond » : l\'IA repérera le sujet.'));
}
function bgAnnulerTrait() {
  const st = BG.strokes.pop(); if (!st) return false;
  bgRestoreLog(st); BG.refaire.push(st); bgDisplay(); bgStats(); toast('Trait annulé (Ctrl+Y pour le rétablir)'); return true;
}
function bgRetablirTrait() {
  const st = BG.refaire.pop(); if (!st) return false;
  for (let k = 0; k < st.idx.length; k++) { const i = st.idx[k]; BG.ovMode[i] = st.nm[k]; BG.ovCov[i] = st.nc[k]; bgApplyOv(i); }
  BG.strokes.push(st); bgDisplay(); bgStats(); toast('Trait rétabli'); return true;
}
function bgApplyOv(i) {
  const f = BG.final.data, b = BG.base.data, s = BG.img.data, o = i * 4, c = BG.ovCov[i] / 255;
  if (!c) { f[o] = b[o]; f[o + 1] = b[o + 1]; f[o + 2] = b[o + 2]; f[o + 3] = b[o + 3]; return; }
  if (BG.ovMode[i] === 1) { f[o] = b[o]; f[o + 1] = b[o + 1]; f[o + 2] = b[o + 2]; f[o + 3] = b[o + 3] * (1 - c); }
  else { f[o] = b[o] + (s[o] - b[o]) * c; f[o + 1] = b[o + 1] + (s[o + 1] - b[o + 1]) * c; f[o + 2] = b[o + 2] + (s[o + 2] - b[o + 2]) * c; f[o + 3] = b[o + 3] + (s[o + 3] - b[o + 3]) * c; }
}
function bgCompose() {
  const w = BG.img.width, hh = BG.img.height, n = w * hh;
  if (!BG.final || BG.final.data.length !== BG.base.data.length) { BG.final = E.make(w, hh); BG.imgData = new ImageData(BG.final.data, w, hh); }
  BG.final.data.set(BG.base.data);
  if (!BG.ovMode) { BG.ovMode = new Uint8Array(n); BG.ovCov = new Uint8Array(n); BG.touched = new Uint32Array(n); }
  for (let i = 0; i < n; i++) if (BG.ovCov[i]) bgApplyOv(i);
}
function bgCompute() {
  const img = cur(); if (!img || S.tool.id !== 'bg') return;
  if (BG.img !== img) { bgReset(); BG.img = img; }
  if (!BG.lance) { draw(img, 1); updatePending(); iaStatut(); bgBoutons(); return; }
  const p = S.params.bg, w = img.width, hh = img.height, ia = p.methode === 'ia';
  let rawKey;
  if (ia) {
    // le masque arrive du serveur (asynchrone) : en attendant, on montre l'image telle quelle
    if (!BG.ia) { if (BG.iaEtat !== 'calcul' && BG.iaEtat !== 'erreur') iaLancer(img); if (!BG.final) draw(img, 1); iaStatut(); updatePending(); bgBoutons(); return; }
    rawKey = `ia|${p.nettete}`;
    if (BG.rawKey !== rawKey) { BG.a0 = E.remapAlpha(BG.ia, p.nettete); BG.rawKey = rawKey; BG.refKey = ''; BG.modelKey = ''; }
  } else {
    const useKey = p.keyMode === 'key' && BG.keyColors.length;
    const modelKey = useKey ? 'key:' + JSON.stringify(BG.keyColors) : 'auto:' + p.k;
    if (BG.modelKey !== modelKey) {
      BG.model = E.bgModel(img, { k: p.k, keyColors: useKey ? BG.keyColors : null });
      const r = E.bgDistances(img, BG.model); BG.dist = r.dist; BG.idx = r.idx; BG.modelKey = modelKey; BG.rawKey = '';
    }
    rawKey = `${modelKey}|${p.tol}|${p.soft}|${p.contiguous}`;
    if (BG.rawKey !== rawKey) { BG.a0 = E.bgRawAlpha(w, hh, BG.dist, p); BG.rawKey = rawKey; BG.refKey = ''; }
  }
  const refKey = `${rawKey}|${p.islands}|${p.fillHoles}|${p.shift}|${p.feather}`;
  if (BG.refKey !== refKey) { BG.alpha = E.refineAlpha(BG.a0, w, hh, p); BG.refKey = refKey; BG.renKey = ''; }
  const renKey = `${refKey}|${p.defringe}`;
  if (BG.renKey !== renKey) {
    // fond quelconque (IA) : couleur du fond estimée pixel par pixel pour nettoyer le liseré des bords
    if (ia && p.defringe > 0 && BG.bgPixKey !== rawKey) { BG.bgPix = E.estimateBackground(img, BG.a0); BG.bgPixKey = rawKey; }
    BG.base = E.bgRender(img, BG.model, BG.idx, BG.a0, BG.alpha, p, ia ? BG.bgPix : null).img; BG.renKey = renKey; bgCompose();
  }
  bgDisplay(); bgStats(); updatePending(); iaStatut(); bgBoutons();
}
function bgSchedule(delay = 90) {
  clearTimeout(BG.timer);
  BG.timer = setTimeout(() => {
    const c = cur(), big = c && c.width * c.height > 2e6;
    if (big) busy(true, 'Calcul du masque…');
    setTimeout(() => { try { bgCompute(); } catch (e) { toast('Erreur : ' + e.message, 6000); } if (BG.iaEtat !== 'calcul') busy(false); }, 0);
  }, delay);
}
function bgDisplay() {
  const p = S.params.bg; if (!BG.final) return;
  const w = BG.img.width, hh = BG.img.height;
  const sty = wrap.style, bgc = { checker: '', white: '#ffffff', black: '#000000', green: '#00b050', gray: '#808080' }[p.bgPreview];
  sty.backgroundImage = bgc ? 'none' : ''; sty.backgroundColor = bgc || '';
  if (S.compare) { draw(BG.img, 1); return; }
  if (p.view === 'result') { S.shown = BG.final; S.vs = 1; if (view.width !== w || view.height !== hh) { view.width = w; view.height = hh; } vctx.putImageData(BG.imgData, 0, 0); layout(); return; }
  if (p.view === 'original') { draw(BG.img, 1); return; }
  const tmp = E.make(w, hh), d = tmp.data, f = BG.final.data, s = BG.img.data;
  for (let i = 0; i < w * hh; i++) {
    const o = i * 4, a = f[o + 3] / 255;
    if (p.view === 'mask') { d[o] = d[o + 1] = d[o + 2] = f[o + 3]; }
    else { const k = 0.35 + 0.65 * a, m = 0.65 * (1 - a); d[o] = s[o] * k + 255 * m; d[o + 1] = s[o + 1] * k + 40 * m; d[o + 2] = s[o + 2] * k + 70 * m; }
    d[o + 3] = 255;
  }
  draw(tmp, 1);
}
function bgStats() {
  if (!BG.final) return;
  const f = BG.final.data, s = BG.img.data, n = BG.img.width * BG.img.height; let same = 0, part = 0, rem = 0, diffOpaque = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4, a = f[o + 3];
    if (a >= 254.5) { if (f[o] === s[o] && f[o + 1] === s[o + 1] && f[o + 2] === s[o + 2]) same++; else diffOpaque++; } else if (a > 0.5) part++; else rem++;
  }
  BG.stats = { same, part, rem, n, diffOpaque };
  const el = $('#bgStats'); if (!el) return;
  const pc = v => ((v / n) * 100).toFixed(2) + ' %';
  el.replaceChildren(h('b', {}, 'Conservés à l\'identique : '), `${same.toLocaleString('fr')} px (${pc(same)})\n`,
    h('b', {}, 'Bords semi-transparents : '), `${part.toLocaleString('fr')} px (${pc(part)})\n`,
    h('b', {}, 'Supprimés : '), `${rem.toLocaleString('fr')} px (${pc(rem)})\n`,
    h('b', {}, 'Dimensions : '), `${BG.img.width} × ${BG.img.height} (inchangées)`);
}
/* --- pinceau */
function bgMode(e) { const m = S.params.bg.brush; if (m === 'off') return 0; const inv = e && e.altKey; return (m === 'erase') !== !!inv ? 1 : 2; }
function bgStamp(cx, cy) {
  const p = S.params.bg, r = p.size / 2, hard = p.hardness / 100, mode = BG.stroke.mode, w = BG.img.width, hh = BG.img.height;
  const x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(w - 1, Math.ceil(cx + r + 1)), y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(hh - 1, Math.ceil(cy + r + 1));
  const inner = r * hard, st = BG.stroke;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy); if (d > r) continue;
    let cov = d <= inner ? 1 : 1 - (d - inner) / (r - inner + 1e-6); cov = cov * cov * (3 - 2 * cov);
    const c8 = Math.round(cov * 255), i = y * w + x;
    if (BG.ovMode[i] === mode && BG.ovCov[i] >= c8) continue;
    if (BG.touched[i] !== BG.strokeId) { BG.touched[i] = BG.strokeId; st.idx.push(i); st.om.push(BG.ovMode[i]); st.oc.push(BG.ovCov[i]); }
    BG.ovCov[i] = BG.ovMode[i] === mode ? Math.max(BG.ovCov[i], c8) : c8; BG.ovMode[i] = mode;
    bgApplyOv(i);
  }
  st.x0 = Math.min(st.x0, x0); st.y0 = Math.min(st.y0, y0); st.x1 = Math.max(st.x1, x1); st.y1 = Math.max(st.y1, y1);
  st.dx0 = Math.min(st.dx0, x0); st.dy0 = Math.min(st.dy0, y0); st.dx1 = Math.max(st.dx1, x1); st.dy1 = Math.max(st.dy1, y1);
}
function bgFlush(st = BG.stroke) {
  BG.rafPending = false; if (!st || st.dx1 < st.dx0 || S.params.bg.view !== 'result' || S.compare) return;
  vctx.putImageData(BG.imgData, 0, 0, st.dx0, st.dy0, st.dx1 - st.dx0 + 1, st.dy1 - st.dy0 + 1);
  st.dx0 = 1e9; st.dy0 = 1e9; st.dx1 = -1; st.dy1 = -1;
}
function bgStrokeTo(ix, iy) {
  const st = BG.stroke, step = Math.max(1, S.params.bg.size * 0.12);
  if (!st.last) bgStamp(ix, iy);
  else { const dx = ix - st.last[0], dy = iy - st.last[1], dist = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(dist / step));
    for (let k = 1; k <= n; k++) bgStamp(st.last[0] + (dx * k) / n, st.last[1] + (dy * k) / n); }
  st.last = [ix, iy];
  if (!BG.rafPending) { BG.rafPending = true; requestAnimationFrame(() => bgFlush()); }
}
function bgRestoreLog(log) {
  for (let k = 0; k < log.idx.length; k++) { const i = log.idx[k]; BG.ovMode[i] = log.om[k]; BG.ovCov[i] = log.oc[k]; bgApplyOv(i); }
}

/* ================================================================= modules personnalisés des outils */
const MODS = {};
MODS.bg = {
  pointerDown(e, ix, iy) {
    if (!BG.final || S.params.bg.brush === 'off' || e.button !== 0 || S.espace) return false;
    BG.strokeId++; BG.stroke = { mode: bgMode(e), idx: [], om: [], oc: [], last: null, x0: 1e9, y0: 1e9, x1: -1, y1: -1, dx0: 1e9, dy0: 1e9, dx1: -1, dy1: -1 };
    bgStrokeTo(ix, iy); return true;
  },
  pointerMove(e) {
    const p = S.params.bg;
    if (p.brush !== 'off' && BG.final && !S.espace) {
      brushCursor.hidden = false; brushCursor.className = bgMode(e) === 1 ? 'erase' : 'restore';
      const r = wrap.getBoundingClientRect(), s = p.size * S.zoom;
      Object.assign(brushCursor.style, { width: s + 'px', height: s + 'px', left: e.clientX - r.left + 'px', top: e.clientY - r.top + 'px' });
    } else brushCursor.hidden = true;
  },
  dragMove(e, ix, iy) { if (BG.stroke) bgStrokeTo(ix, iy); },
  dragEnd() {
    const st = BG.stroke; BG.stroke = null; if (!st) return; bgFlush(st);
    if (st.idx.length) {
      st.nm = Uint8Array.from(st.idx, i => BG.ovMode[i]); st.nc = Uint8Array.from(st.idx, i => BG.ovCov[i]); // pour « Rétablir »
      BG.strokes.push(st); BG.refaire = []; if (BG.strokes.length > 60) BG.strokes.shift();
    }
    if (S.params.bg.view !== 'result') bgDisplay(); bgStats();
  },
  onImage() { if (BG.leaving) return; bgReset(); buildPanel(); this.enter(); },
  enter() { if (!cur()) return; viewport.classList.toggle('tool-brush', S.params.bg.brush !== 'off'); bgSchedule(10); },
  leave() { clearTimeout(BG.timer); wrap.style.backgroundImage = ''; wrap.style.backgroundColor = ''; brushCursor.hidden = true; viewport.classList.remove('tool-brush'); BG.leaving = false; },
  pending: () => !!BG.final,
  async apply() {
    if (!BG.final) return; busy(true, 'Application…'); await frame();
    const out = BG.final; bgReset(); busy(false);
    BG.leaving = true; commit(out, 'Fond supprimé');
    await selectTool('home'); toast('Fond supprimé. Ensuite : « Nouveau fond », « Ombre portée », ou exportez en PNG (Ctrl+S) pour garder la transparence.', 8000);
  },
  /** Outil du pinceau : boutons, touches V / E / R, Échap. */
  setBrush(m) { if (!this.onChange || !S.params.bg) return; S.params.bg.brush = m; this.onChange('brush'); },
  build(box) {
    if (!S.params.bg) S.params.bg = Object.assign({}, BG_DEFAULTS);
    const p = Object.assign({}, BG_DEFAULTS, S.params.bg); S.params.bg = p;
    if (!cur()) { box.append(noImage()); return; }
    const methodes = h('div', { class: 'methodes', role: 'group', 'aria-label': 'Méthode de détourage' });
    const carte = (v, icon, titre, texte) => h('button', { type: 'button', class: 'methode', 'data-v': v, onclick: () => { if (p.methode !== v) { p.methode = v; onChange('methode'); } } },
      ICON(icon), h('span', {}, h('b', {}, titre), h('small', {}, texte)));
    methodes.append(
      carte('ia', 'sparkles', 'Automatique', 'L\'IA repère le sujet : personne, animal, objet. Pour toutes les photos.'),
      carte('uni', 'pipette', 'Fond uni', 'Fond d\'une seule couleur : studio, mur, écran vert. Pixels exacts.'));
    const sync = () => { syncRefs(list, p); chips(); methodes.querySelectorAll('.methode').forEach(b => b.classList.toggle('on', b.dataset.v === p.methode)); iaStatut(); };
    const onChange = id => {
      if (id === 'brush' || id === 'size') viewport.classList.toggle('tool-brush', p.brush !== 'off');
      if (id === 'brush') brushCursor.hidden = true;
      if (id === 'view' || id === 'bgPreview') { bgDisplay(); sync(); return; }
      if (id === 'brush' || id === 'size' || id === 'hardness') { sync(); return; }
      sync(); bgSchedule();
    };
    const keyBox = h('div', { class: 'pal' });
    const chips = () => {
      keyBox.replaceChildren(...BG.keyColors.map((c, i) => h('button', { onclick: () => { BG.keyColors.splice(i, 1); sync(); bgSchedule(); }, title: 'Retirer cette couleur' }, h('span', { class: 'swatch', style: `background:rgb(${c})` }), E.rgbToHex(...c), ICON('x'))));
    };
    const pick = () => {
      toast('Cliquez sur une couleur du fond dans l\'image (Échap pour annuler)'); viewport.classList.add('tool-pick');
      S.pickCb = (x, y) => { const c = cur(), i = (y * c.width + x) * 4; if (BG.keyColors.length < 6) BG.keyColors.push([c.data[i], c.data[i + 1], c.data[i + 2]]); p.keyMode = 'key'; sync(); bgSchedule(); };
    };
    const guide = h('details', { class: 'guide' }, h('summary', {}, ICON('info'), h('span', {}, 'Comment ça marche ?')),
      h('ol', {},
        h('li', {}, 'Choisissez la méthode, puis cliquez sur ', h('b', {}, 'Supprimer le fond'), ' : l\'IA repère le sujet en une à trois secondes.'),
        h('li', {}, h('b', {}, 'Vérifiez'), ' sur fond blanc ou noir : les restes du fond s\'y voient mieux.'),
        h('li', {}, h('b', {}, 'Corrigez'), ' au pinceau : ', h('kbd', {}, 'E'), ' efface ce qui reste du fond, ', h('kbd', {}, 'R'), ' fait revenir ce qui manque du sujet.'),
        h('li', {}, h('b', {}, 'Appliquez'), ' (', h('kbd', {}, 'Ctrl+Entrée'), '), puis exportez en PNG (', h('kbd', {}, 'Ctrl+S'), ') pour garder la transparence.')));
    guide.open = localStorage.getItem('atelier:guide-fond') !== 'ferme';
    guide.addEventListener('toggle', () => { try { localStorage.setItem('atelier:guide-fond', guide.open ? 'ouvert' : 'ferme'); } catch { /* stockage indisponible */ } });
    const uni = q => q.methode === 'uni';
    const api = { cur, commit, sync, toast };
    const controls = [
      { type: 'html', node: guide },
      { type: 'section', label: '1 · Méthode' },
      { type: 'html', node: h('div', { class: 'ctl' }, methodes,
        h('button', { class: 'primary lancer', id: 'bgLancer', type: 'button', title: 'Ctrl+Entrée', onclick: () => bgLancer() }, ICON('wand'), h('span', {}, 'Supprimer le fond')),
        h('div', { class: 'ia-statut', id: 'iaStatut' })) },
      { id: 'nettete', label: 'Netteté des bords (efface les voiles du fond)', type: 'range', min: 0, max: 100, step: 1, value: 30, unit: ' %', show: q => q.methode === 'ia' },
      { id: 'keyMode', label: 'Couleurs du fond', type: 'seg', value: 'auto', options: [['auto', 'Automatique'], ['key', 'À la pipette']], show: uni },
      { id: 'k', label: 'Nombre de couleurs dans le fond', type: 'range', min: 1, max: 5, step: 1, value: 2, show: q => uni(q) && q.keyMode === 'auto' },
      { type: 'html', node: h('div', { class: 'ctl' }, keyBox, h('button', { class: 'small', style: 'margin-top:6px', onclick: pick }, ICON('pipette'), h('span', {}, 'Ajouter une couleur du fond'))), show: q => uni(q) && q.keyMode === 'key' },
      { id: 'tol', label: 'Tolérance (plus haut = retire davantage)', type: 'range', min: 0, max: 120, step: 1, value: 28, show: uni },
      { id: 'soft', label: 'Douceur des bords', type: 'range', min: 0, max: 80, step: 1, value: 14, show: uni },
      { id: 'contiguous', label: 'Ne retirer que le fond relié aux bords (garde les trous intérieurs)', type: 'check', value: true, show: uni },
      { type: 'section', label: '2 · Vérifier' },
      { id: 'bgPreview', label: 'Fond d\'aperçu', type: 'seg', value: 'checker', options: [['checker', 'Damier'], ['white', 'Blanc'], ['black', 'Noir'], ['green', 'Vert'], ['gray', 'Gris']] },
      { id: 'view', label: 'Affichage', type: 'seg', value: 'result', options: [['result', 'Résultat'], ['overlay', 'Zones retirées'], ['mask', 'Masque'], ['original', 'Original']] },
      { type: 'html', node: h('p', { class: 'astuce' }, 'Maintenez ', h('kbd', {}, '\\'), ' ou le bouton « Avant / après » pour revoir l\'original. « Zones retirées » montre en rouge ce qui part.') },
      { type: 'section', label: '3 · Corriger au pinceau' },
      { id: 'brush', type: 'seg', value: 'off', options: [['off', 'Déplacer'], ['erase', 'Effacer'], ['restore', 'Restaurer']] },
      { type: 'html', node: h('p', { class: 'astuce' }, h('kbd', {}, 'V'), ' déplacer · ', h('kbd', {}, 'E'), ' effacer · ', h('kbd', {}, 'R'), ' restaurer · ', h('kbd', {}, '[ ]'), ' taille · ',
        h('kbd', {}, 'Alt'), ' inverse le temps du clic · ', h('kbd', {}, 'Espace'), ' maintenu : déplacer l\'image') },
      { id: 'size', label: 'Taille du pinceau', type: 'range', min: 2, max: 400, step: 1, value: 40, unit: ' px', show: q => q.brush !== 'off' },
      { id: 'hardness', label: 'Dureté (bord net ou doux)', type: 'range', min: 0, max: 100, step: 5, value: 70, unit: ' %', show: q => q.brush !== 'off' },
      { type: 'btns', buttons: [
        { label: 'Annuler le trait', icon: 'undo', run: () => { if (!bgAnnulerTrait()) toast('Aucun trait à annuler'); } },
        { label: 'Rétablir', icon: 'redo', run: () => { if (!bgRetablirTrait()) toast('Aucun trait à rétablir'); } },
        { label: 'Tout effacer', icon: 'trash', run: () => { if (BG.ovCov && BG.strokes.length + BG.refaire.length) { BG.ovCov.fill(0); BG.ovMode.fill(0); BG.strokes = []; BG.refaire = []; bgCompose(); bgDisplay(); bgStats(); toast('Retouches au pinceau effacées'); } } } ] },
      { type: 'section', label: 'Finitions', closed: true },
      { id: 'defringe', label: 'Nettoyer le liseré coloré des bords', type: 'range', min: 0, max: 100, step: 5, value: 100, unit: ' %' },
      { id: 'shift', label: 'Resserrer (−) / élargir (+) le contour', type: 'range', min: -10, max: 10, step: 0.25, value: 0, unit: ' px' },
      { id: 'feather', label: 'Adoucir les bords', type: 'range', min: 0, max: 8, step: 0.25, value: 0, unit: ' px' },
      { id: 'islands', label: 'Supprimer les petits morceaux isolés (< x % du sujet)', type: 'range', min: 0, max: 100, step: 1, value: 0, unit: ' %' },
      { id: 'fillHoles', label: 'Boucher les petits trous (jusqu\'à x px)', type: 'range', min: 0, max: 5000, step: 10, value: 0, unit: ' px' },
    ];
    const list = buildControls(box, controls, p, onChange, api);
    { const [d, body] = makeSection('Fidélité', true); body.append(h('div', { class: 'info', id: 'bgStats' }, '—')); box.append(d); }
    this.sync = sync; this.onChange = onChange;
    box.append(footer([
      h('button', { class: 'primary', id: 'bgAppliquer', title: 'Ctrl+Entrée', onclick: () => this.apply() }, ICON('check'), h('span', {}, 'Appliquer le détourage')),
      h('button', { title: 'Remettre les réglages par défaut', onclick: () => { const m = p.methode; Object.assign(p, BG_DEFAULTS, { methode: m }); BG.keyColors = []; this.leave(); buildPanel(); this.enter(); } }, 'Réinitialiser')]));
    sync(); bgStats(); bgBoutons();
  },
};

MODS.home = {
  build(box) {
    const c = cur(), body = h('div', { class: 'pbody' }); box.append(body);
    const qa = (icon, title, sub, fn, wide) => h('button', { class: wide ? 'wide' : null, onclick: fn }, ICON(icon), h('span', {}, h('b', {}, title), sub ? h('small', {}, h('br'), sub) : null));
    const go = id => () => selectTool(id);
    if (!c) {
      const [d, b] = makeSection('Commencer'); body.append(d);
      b.append(h('div', { class: 'qa' },
        qa('folder', 'Ouvrir une image', 'PNG, JPEG, WebP…', () => $('#file').click()),
        qa('clipboard', 'Coller', 'Depuis le presse-papiers', () => $('#btnPaste').click()),
        qa('collage', 'Créer un collage', 'Assembler plusieurs images', go('collage'), true)));
      b.append(h('p', { class: 'mute' }, 'Astuce : glissez-déposez une image n\'importe où dans la fenêtre. Plusieurs images à la fois ouvrent directement le collage.'));
    } else {
      const [d, b] = makeSection('Actions rapides'); body.append(d);
      b.append(h('div', { class: 'qa' },
        qa('wand', 'Supprimer le fond', 'Automatique, par IA', async () => { await selectTool('bg'); bgLancer(); }),
        qa('crop', 'Recadrer', 'Formats et proportions', go('crop')),
        qa('sliders', 'Réglages', 'Lumière et couleurs', go('adjust')),
        qa('filters', 'Filtres', 'Ambiances en un clic', go('filters')),
        qa('type', 'Ajouter du texte', 'Titre, légende', go('text')),
        qa('resize', 'Redimensionner', 'Taille en pixels', go('resize')),
        qa('collage', 'Faire un collage', 'Avec d\'autres images', go('collage')),
        qa('download', 'Exporter', 'PNG, JPEG, WebP', () => $('#btnExport').click())));
      const [dh, bh] = makeSection('Historique (' + S.hist.length + ')'); body.append(dh);
      bh.append(h('div', { class: 'hlist' }, S.hist.map((e, i) => h('button', { class: i === S.idx ? 'cur' : i > S.idx ? 'future' : null, title: 'Revenir à cette étape', onclick: () => jump(i) },
        h('span', { class: 'k' }, String(i + 1)), h('span', {}, e.label), i === S.idx ? ICON('check') : null))));
      bh.append(h('p', { class: 'mute' }, 'Cliquez sur une étape pour y revenir. Rien n\'est perdu tant que vous n\'appliquez pas un nouvel outil.'));
    }
    const [dk, bk] = makeSection('Raccourcis clavier', true); body.append(dk);
    const keys = [['Ctrl+Z', 'Annuler'], ['Ctrl+Y', 'Rétablir'], ['Ctrl+O', 'Ouvrir'], ['Ctrl+V', 'Coller une image'], ['Ctrl+C', 'Copier l\'image'], ['Ctrl+S', 'Exporter'],
      ['Ctrl+Entrée', 'Appliquer l\'outil'], ['Espace', 'Maintenu : déplacer l\'image'],
      ['\\ (maintenir)', 'Voir sans l\'effet'], ['Molette', 'Zoomer'], ['+ / − / 0', 'Zoom avant / arrière / ajuster'], ['[ ]', 'Taille du pinceau (fond)'], ['Alt + molette', 'Zoom dans une case (collage)']];
    bk.append(h('div', { class: 'keys' }, keys.map(([k, l]) => [h('span', {}, h('kbd', {}, k)), h('span', {}, l)])),
      h('button', { class: 'small', type: 'button', style: 'margin-top:10px', onclick: () => ouvrirAide() }, ICON('keyboard'), h('span', {}, 'Tous les raccourcis (touche ?)')));
  },
  onImage() { const st = panel.scrollTop; buildPanel(); panel.scrollTop = st; },
};
MODS.info = {
  build(box) {
    const c = cur(); if (!c) { box.append(noImage()); return; }
    const body = h('div', { class: 'pbody' }); box.append(body);
    const d = c.data, n = c.width * c.height; let transp = 0, partial = 0;
    for (let i = 3; i < d.length; i += 4) { if (d[i] === 0) transp++; else if (d[i] < 255) partial++; }
    const lines = [`Dimensions : ${c.width} × ${c.height} px`, `Mégapixels : ${(n / 1e6).toFixed(2)}`, `Ratio : ${(c.width / c.height).toFixed(4)}`,
      `Mémoire (RGBA) : ${(d.length / 1048576).toFixed(1)} Mo`, `Pixels transparents : ${((transp / n) * 100).toFixed(2)} %`, `Pixels semi-transparents : ${((partial / n) * 100).toFixed(2)} %`];
    body.append(h('div', { class: 'info' }, lines.join('\n')));
    const uc = h('div', { class: 'info' }, 'Couleurs uniques : …'); body.append(h('div', { class: 'sect' }, 'Couleurs'), uc);
    setTimeout(() => { const set = new Set(); for (let i = 0; i < d.length; i += 4) set.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]); uc.textContent = `Couleurs uniques (RGB) : ${set.size.toLocaleString('fr')}`; }, 20);
    const cv = h('canvas', { class: 'hist', width: 540, height: 220 }); body.append(h('div', { class: 'sect' }, 'Histogramme'), cv); drawHist(cv);
    body.append(h('div', { class: 'sect' }, 'Palette dominante (cliquer pour copier)'));
    const pal = h('div', { class: 'pal' }); body.append(pal);
    for (const { color, share } of E.palette(c, 8)) {
      const hex = E.rgbToHex(...color);
      pal.append(h('button', { onclick: () => { navigator.clipboard && navigator.clipboard.writeText(hex); toast(hex + ' copié'); } }, h('span', { class: 'swatch', style: `background:${hex}` }), `${hex} · ${(share * 100).toFixed(1)} %`));
    }
    body.append(h('div', { class: 'sect' }, 'Pipette'), h('button', { onclick: () => { toast('Cliquez sur l\'image'); viewport.classList.add('tool-pick');
      S.pickCb = (x, y) => { const i = (y * c.width + x) * 4, hex = E.rgbToHex(d[i], d[i + 1], d[i + 2]); navigator.clipboard && navigator.clipboard.writeText(hex); toast(`${hex} copié (alpha ${d[i + 3]})`); }; } }, ICON('pipette'), h('span', {}, 'Prélever une couleur')));
  },
  onImage() { buildPanel(); },
};
MODS.batch = {
  files: [],
  build(box) {
    const body = h('div', { class: 'pbody' }); box.append(body);
    const bgp = Object.assign({}, BG_DEFAULTS, S.params.bg || {});
    const opts = { trim: false, zero: true };
    const list = h('div', { class: 'info' }, 'Aucun fichier'), prog = h('div', { class: 'bar' }, h('i', { style: 'width:0%' })), log = h('div', { class: 'info' }, '');
    const input = h('input', { type: 'file', accept: 'image/*', multiple: '', hidden: '' });
    input.onchange = () => { this.files = [...input.files]; list.textContent = this.files.length ? this.files.map(f => f.name).join('\n') : 'Aucun fichier'; };
    body.append(h('div', { class: 'ctl info' }, `Réglages utilisés (outil « Supprimer le fond ») :\ntolérance ${bgp.tol}, douceur ${bgp.soft}, ${bgp.keyMode === 'key' && BG.keyColors.length ? 'couleurs choisies' : 'fond automatique (' + bgp.k + ' couleurs)'}, ${bgp.contiguous ? 'contigu' : 'global'}.\nLe fond est détecté séparément pour chaque image. Pas de pinceau en lot.`));
    body.append(h('div', { class: 'ctl btns' }, h('button', { onclick: () => input.click() }, ICON('folder'), h('span', {}, 'Choisir des images…'))), input, h('div', { class: 'ctl' }, list));
    const trim = h('input', { type: 'checkbox' }), zero = h('input', { type: 'checkbox', checked: '' });
    trim.onchange = () => (opts.trim = trim.checked); zero.onchange = () => (opts.zero = zero.checked);
    body.append(h('div', { class: 'ctl chk' }, h('label', {}, trim, 'Rogner la transparence autour du sujet')), h('div', { class: 'ctl chk' }, h('label', {}, zero, 'Effacer les couleurs cachées (fichiers plus légers)')), prog, log);
    const go = h('button', { class: 'primary' }, ICON('layers'), h('span', {}, 'Lancer le traitement'));
    go.onclick = async () => {
      if (!this.files.length) return toast('Choisissez d\'abord des images');
      go.disabled = true; const out = [], names = new Set();
      for (let i = 0; i < this.files.length; i++) {
        const f = this.files[i]; log.textContent = `(${i + 1}/${this.files.length}) ${f.name}…`; prog.firstChild.style.width = (i / this.files.length) * 100 + '%'; await frame();
        try {
          const img = await decode(f), useKey = bgp.keyMode === 'key' && BG.keyColors.length;
          let r = E.removeBackground(img, Object.assign({}, bgp, { keyColors: useKey ? BG.keyColors : null })).img;
          if (opts.trim) r = E.trim(r, 8, 0);
          let base = f.name.replace(/\.[^.]+$/, '') + '-sans-fond', nm = base + '.png', k = 2; while (names.has(nm)) nm = `${base}-${k++}.png`; names.add(nm);
          out.push({ name: nm, data: await E.encodePNG(r, { zeroTransparentRGB: opts.zero }) });
        } catch (e) { log.textContent += `\nÉchec — ${f.name} : ${e.message}`; }
      }
      prog.firstChild.style.width = '100%';
      if (out.length) { const z = E.zip(out); download(new Blob([z], { type: 'application/zip' }), 'sans-fond.zip'); log.textContent = `${out.length} image(s) traitée(s) → sans-fond.zip`; }
      go.disabled = false;
    };
    box.append(footer([go]));
  },
};
MODS.collage = window.COLLAGE.create({
  h, ICON, S, toast, busy, frame, cur, commit, selectTool, view, vctx, setShown, syncRefs, buildControls, makeSection, footer,
  rebuild: () => { const st = panel.scrollTop; buildPanel(); panel.scrollTop = st; },
  hideDrop: updateDrop,
});

/* ================================================================= export, presse-papiers, glisser-déposer */
function download(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }
async function exportBlob(fmt, q, bg, zero) {
  const img = cur();
  if (fmt === 'png') return new Blob([await E.encodePNG(img, { zeroTransparentRGB: zero })], { type: 'image/png' });
  const t = document.createElement('canvas'); t.width = img.width; t.height = img.height; t.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  let src = t;
  if (fmt === 'jpeg') { src = document.createElement('canvas'); src.width = img.width; src.height = img.height; const x = src.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, img.width, img.height); x.drawImage(t, 0, 0); }
  const mime = fmt === 'jpeg' ? 'image/jpeg' : 'image/webp';
  return new Promise((res, rej) => src.toBlob(b => (b ? res(b) : rej(new Error('Encodage impossible'))), mime, fmt === 'webp-lossless' ? 1 : q / 100));
}
const dlg = $('#exportDlg');
function exSync() {
  const f = $('#exFormat').value; $('#exQRow').hidden = !(f === 'jpeg' || f === 'webp'); $('#exBgRow').hidden = f !== 'jpeg'; $('#exQVal').textContent = $('#exQ').value;
  $('#exInfo').textContent = f === 'png' ? 'PNG RGBA écrit directement (sans pré-multiplication) : chaque pixel est restitué exactement.' : f === 'webp-lossless' ? 'WebP sans perte (encodeur du navigateur ; l\'alpha partiel est pré-multiplié par le canvas).' : 'Format avec perte : fichier plus léger, qualité légèrement réduite.';
}
// Ce que l'on voit est ce que l'on exporte : un aperçu en cours (outil, détourage, collage) est d'abord appliqué.
$('#btnExport').onclick = async () => {
  if (isPending()) await applyPending();
  const c = cur(); if (!c) return toast('Ouvrez d\'abord une image');
  exSync(); $('#exDims').textContent = `${c.width} × ${c.height} px — état actuel de l'historique (étape ${S.idx + 1}/${S.hist.length})`; dlg.showModal();
};
['exFormat', 'exQ'].forEach(i => $('#' + i).addEventListener('input', exSync));
$('#exGo').onclick = async e => {
  e.preventDefault(); const f = $('#exFormat').value; dlg.close(); busy(true, 'Encodage…'); await frame();
  try { const b = await exportBlob(f, +$('#exQ').value, $('#exBg').value, $('#exZero').checked); const ext = f === 'jpeg' ? 'jpg' : f.startsWith('webp') ? 'webp' : 'png'; download(b, ($('#exName').value || 'image') + '.' + ext); toast(`Exporté (${(b.size / 1024).toFixed(0)} Ko)`); }
  catch (er) { toast('Erreur export : ' + er.message, 6000); }
  busy(false);
};
$('#exCopy').onclick = async e => {
  e.preventDefault(); dlg.close(); busy(true, 'Copie…'); await frame();
  try { const b = await exportBlob('png', 0, '#fff', false); await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); toast('Image copiée dans le presse-papiers'); }
  catch (er) { toast('Copie impossible : ' + er.message, 6000); }
  busy(false);
};
/** Une image : on l'ouvre. Plusieurs (ou outil Collage actif) : elles vont dans le collage. */
async function openFiles(files) {
  const imgs = [...files].filter(f => f && f.type.startsWith('image/'));
  if (!imgs.length) return toast('Aucune image reconnue');
  if (S.tool && S.tool.id === 'collage') return MODS.collage.addFiles(imgs);
  if (imgs.length > 1) { await selectTool('collage'); return MODS.collage.addFiles(imgs); }
  loadBlob(imgs[0], imgs[0].name);
}
$('#btnOpen').onclick = () => $('#file').click();
$('#dhOpen').onclick = () => $('#file').click();
$('#dhCollage').onclick = () => selectTool('collage');
$('#file').onchange = e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) openFiles(fs); };
$('#btnPaste').onclick = async () => {
  try {
    for (const it of await navigator.clipboard.read()) {
      const type = it.types.find(t => t.startsWith('image/'));
      if (type) { const b = await it.getType(type); return openFiles([new File([b], 'collage.' + type.split('/')[1], { type })]); }
    }
    toast('Pas d\'image dans le presse-papiers');
  } catch { toast('Utilisez Ctrl+V pour coller'); }
};
window.addEventListener('paste', e => {
  if (e.target.matches && e.target.matches('textarea,input[type=text]')) return;
  const fs = [...(e.clipboardData ? e.clipboardData.files : [])].filter(x => x.type.startsWith('image/'));
  if (fs.length) openFiles(fs);
});
let dragDepth = 0;
const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
window.addEventListener('dragenter', e => {
  if (!hasFiles(e)) return; e.preventDefault(); dragDepth++;
  $('#dropHint .big').textContent = S.tool && S.tool.id === 'collage' ? 'Déposez pour ajouter au collage' : 'Déposez une image ici';
  document.body.classList.add('dragging');
});
window.addEventListener('dragleave', e => { if (!hasFiles(e)) return; if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging'); openFiles(e.dataTransfer.files); });

$('#btnFit').onclick = () => { S.fit = true; layout(); };
$('#zoomLabel').onclick = () => zoomBy(0);
$('#btnZoomIn').onclick = () => zoomBy(1.25);
$('#btnZoomOut').onclick = () => zoomBy(1 / 1.25);
const cmp = on => {
  if (S.compare === on || !cur()) return;
  const t = S.tool; if (t && t.custom && t.custom !== 'bg') return; // rien à comparer (accueil, collage…)
  S.compare = on; $('#btnCompare').classList.toggle('held', on);
  if (t && t.custom === 'bg') bgDisplay(); else if (on) draw(cur(), 1); else runPreview();
};
$('#btnCompare').addEventListener('pointerdown', () => cmp(true));
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => $('#btnCompare').addEventListener(ev, () => cmp(false)));
/* ================================================================= raccourcis clavier */
async function copierImage() {
  if (!cur()) return toast('Aucune image à copier');
  if (S.tool && S.tool.id === 'bg' && BG.final) return toast('Appliquez d\'abord le détourage (Ctrl+Entrée), puis copiez');
  busy(true, 'Copie…'); await frame();
  try { const b = await exportBlob('png', 0, '#fff', false); await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); toast('Image copiée : collez-la où vous voulez avec Ctrl+V'); }
  catch (er) { toast('Copie impossible : ' + er.message, 6000); }
  busy(false);
}
const RACCOURCIS = [
  ['Fichier', [['Ctrl+O', 'Ouvrir une image'], ['Ctrl+V', 'Coller une image'], ['Ctrl+C', 'Copier l\'image'], ['Ctrl+S', 'Exporter (PNG garde la transparence)']]],
  ['Modifier', [['Ctrl+Z', 'Annuler (un trait de pinceau, sinon la dernière étape)'], ['Ctrl+Y  ou  Ctrl+Maj+Z', 'Rétablir'], ['Ctrl+Entrée', 'Appliquer l\'outil en cours'], ['Échap', 'Annuler la pipette / reposer le pinceau']]],
  ['Voir', [['Molette  ou  + −', 'Zoomer / dézoomer'], ['0', 'Ajuster à la fenêtre'], ['1', 'Taille réelle (100 %)'], ['Espace maintenu', 'Déplacer l\'image'], ['\\ maintenu', 'Comparer avec l\'original']]],
  ['Supprimer le fond', [['V', 'Déplacer (pinceau rangé)'], ['E', 'Pinceau qui efface le fond'], ['R', 'Pinceau qui restaure le sujet'], ['[  ]', 'Pinceau plus petit / plus grand'], ['Alt maintenu', 'Inverse effacer / restaurer']]],
  ['Aide', [['?  ou  F1', 'Afficher cette liste']]],
];
const aideDlg = $('#aideDlg');
function ouvrirAide() {
  if (aideDlg.open) return aideDlg.close();
  $('#aideListe').replaceChildren(...RACCOURCIS.map(([titre, keys]) => h('section', {}, h('h4', {}, titre),
    h('div', { class: 'keys' }, keys.map(([k, l]) => [h('span', {}, k.split('  ou  ').map((x, i) => [i ? ' ou ' : null, ...x.split('  ').map(y => h('kbd', {}, y))])), h('span', {}, l)])))));
  aideDlg.showModal();
}
$('#btnAide').onclick = ouvrirAide;
const finEspace = () => { S.espace = false; viewport.classList.remove('espace'); };
window.addEventListener('blur', finEspace);
window.addEventListener('keydown', e => {
  if (e.target.matches && e.target.matches('input:not([type=range]):not([type=checkbox]):not([type=color]),select,textarea')) return;
  if (dlg.open || aideDlg.open) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  const fond = S.tool && S.tool.id === 'bg' && MODS.bg.onChange && S.params.bg;
  if (mod && k === 'z') { e.preventDefault(); if (fond && (e.shiftKey ? bgRetablirTrait() : bgAnnulerTrait())) return; e.shiftKey ? jump(S.idx + 1) : jump(S.idx - 1); }
  else if (mod && k === 'y') { e.preventDefault(); if (fond && bgRetablirTrait()) return; jump(S.idx + 1); }
  else if (mod && k === 'o') { e.preventDefault(); $('#file').click(); }
  else if (mod && k === 's') { e.preventDefault(); $('#btnExport').click(); }
  else if (mod && k === 'c') { if (String(window.getSelection())) return; e.preventDefault(); copierImage(); }
  else if (mod && k === 'enter') { e.preventDefault(); if (fond && !BG.lance) return bgLancer(); const b = panel.querySelector('.footer .primary'); if (b && !b.disabled) b.click(); }
  else if (mod) return;
  else if (e.key === 'Escape') {
    if (S.pickCb) { S.pickCb = null; viewport.classList.remove('tool-pick'); toast('Pipette annulée'); }
    else if (fond && S.params.bg.brush !== 'off') MODS.bg.setBrush('off');
  }
  else if (e.key === 'F1' || e.key === '?') { e.preventDefault(); ouvrirAide(); }
  else if (e.key === ' ') { e.preventDefault(); if (!S.espace) { S.espace = true; viewport.classList.add('espace'); brushCursor.hidden = true; } }
  else if (fond && (k === 'v' || k === 'e' || k === 'r')) MODS.bg.setBrush({ v: 'off', e: 'erase', r: 'restore' }[k]);
  else if (k === '[' && fond) { S.params.bg.size = Math.max(2, Math.round(S.params.bg.size / 1.2)); MODS.bg.sync(); }
  else if (k === ']' && fond) { S.params.bg.size = Math.min(400, Math.round(S.params.bg.size * 1.2) + 1); MODS.bg.sync(); }
  else if (k === '+' || k === '=') zoomBy(1.25);
  else if (k === '-') zoomBy(1 / 1.25);
  else if (k === '0') { S.fit = true; layout(); }
  else if (k === '1') zoomBy(0);
  else if (k === '\\') cmp(true);
});
window.addEventListener('keyup', e => {
  if (e.key === '\\') cmp(false);
  if (e.key === ' ' && S.espace) { e.preventDefault(); finEspace(); }
});

buildRail(); onImageChanged(); selectTool('home');
window.__atelier = { S, E: window.E, BG, MODS, selectTool, applyTool, jump, bgLancer, exportBlob, openFiles }; // pour les tests
})();
