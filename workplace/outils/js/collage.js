/* Collage : assemble plusieurs images sur une toile (grille, bandes, mosaïque, colonnes…).
   COLLAGE.layout() est pur (calcul des cases) ; COLLAGE.create(api) fabrique le module d'interface. */
(function (root) {
'use strict';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const LAYOUTS = [['grid', 'Grille'], ['feature', 'Une grande à gauche'], ['featureTop', 'Une grande en haut'], ['row', 'Bande horizontale'],
  ['col', 'Bande verticale'], ['mosaic', 'Mosaïque (sans recadrage)'], ['masonry', 'Colonnes (sans recadrage)']];
const NATURAL = { mosaic: true, masonry: true }; // hauteur calculée, images jamais recadrées
const FORMATS = [['auto', 'Automatique'], ['1', 'Carré 1:1'], ['0.8', 'Portrait 4:5'], ['0.5625', 'Story 9:16'], ['1.7777778', 'Paysage 16:9'],
  ['1.5', '3:2'], ['1.3333333', '4:3'], ['0.7071068', 'A4 portrait'], ['1.4142136', 'A4 paysage']];
const SIZES = [['1080', '1080 px'], ['1600', '1600 px'], ['2048', '2048 px'], ['3000', '3000 px'], ['4096', '4096 px']];
const DEFAULTS = { layout: 'grid', cols: 0, split: 62, format: '1', size: '2048', fit: 'cover', gap: 16, margin: 16, radius: 0,
  bg: '#ffffff', transparent: false, shadow: 0, border: 0, borderColor: '#ffffff' };

/* ---------------------------------------------------------------- calcul des cases */
function gridRects(x, y, w, h, n, cols, gap) { // la dernière rangée incomplète s'étire sur toute la largeur
  cols = clamp(cols, 1, n); const rows = Math.ceil(n / cols), ch = (h - gap * (rows - 1)) / rows, out = [];
  for (let r = 0; r < rows; r++) {
    const k = r === rows - 1 ? n - cols * (rows - 1) : cols, cw = (w - gap * (k - 1)) / k;
    for (let c = 0; c < k; c++) out.push({ x: x + c * (cw + gap), y: y + r * (ch + gap), w: cw, h: ch });
  }
  return out;
}
const autoCols = n => Math.max(1, Math.ceil(Math.sqrt(n)));
/** aspects : rapports largeur/hauteur des images. Retourne { W, H, cells } en pixels de sortie. */
function layout(aspects, p) {
  const n = aspects.length, size = +p.size, g = +p.gap, m = +p.margin, L = p.layout;
  const avg = n ? aspects.reduce((a, b) => a + b, 0) / n : 1;
  if (n && L === 'mosaic') { // rangées justifiées
    const W = size, iw = W - 2 * m, per = p.cols || Math.max(1, Math.round(Math.sqrt(n))), T = (iw - g * (per - 1)) / (per * avg);
    const rows = []; let row = [], sum = 0;
    for (let i = 0; i < n; i++) {
      const a = aspects[i], wWith = (sum + a) * T + g * row.length;
      if (row.length && wWith > iw) {
        const wWithout = sum * T + g * (row.length - 1);
        if (iw - wWithout < wWith - iw) { rows.push({ idx: row, sum }); row = [i]; sum = a; continue; }
        row.push(i); sum += a; rows.push({ idx: row, sum }); row = []; sum = 0; continue;
      }
      row.push(i); sum += a;
    }
    if (row.length) rows.push({ idx: row, sum, last: true });
    const cells = new Array(n); let y = m;
    for (const r of rows) {
      let rh = (iw - g * (r.idx.length - 1)) / r.sum; if (r.last && rows.length > 1) rh = Math.min(rh, T * 1.25);
      let x = m + (iw - (rh * r.sum + g * (r.idx.length - 1))) / 2;
      for (const i of r.idx) { const w = rh * aspects[i]; cells[i] = { x, y, w, h: rh }; x += w + g; }
      y += rh + g;
    }
    return { W, H: Math.max(1, Math.round(y - g + m)), cells };
  }
  if (n && L === 'masonry') { // colonnes, chaque image dans la colonne la plus courte
    const W = size, iw = W - 2 * m, c = clamp(p.cols || Math.min(n, Math.max(2, Math.round(Math.sqrt(n)))), 1, n), cw = (iw - g * (c - 1)) / c;
    const hs = new Array(c).fill(m), cells = [];
    aspects.forEach((a, i) => { let k = 0; for (let j = 1; j < c; j++) if (hs[j] < hs[k] - 0.5) k = j; const hh = cw / a; cells[i] = { x: m + k * (cw + g), y: hs[k], w: cw, h: hh }; hs[k] += hh + g; });
    return { W, H: Math.max(1, Math.round(Math.max(...hs) - g + m)), cells };
  }
  const cols = clamp(p.cols || autoCols(n || 4), 1, Math.max(1, n || 4));
  let R = +p.format;
  if (!(R > 0)) R = L === 'row' ? Math.max(1, n) * avg : L === 'col' ? avg / Math.max(1, n) : L === 'feature' ? 4 / 3 : L === 'featureTop' ? 3 / 4
    : (cols * avg) / Math.ceil(Math.max(1, n) / cols);
  R = clamp(R, 0.1, 10);
  const W = R >= 1 ? size : Math.round(size * R), H = R >= 1 ? Math.round(size / R) : size;
  if (!n) return { W, H, cells: [] };
  const x = m, y = m, w = W - 2 * m, h = H - 2 * m;
  let cells;
  if (L === 'row') cells = gridRects(x, y, w, h, n, n, g);
  else if (L === 'col') cells = gridRects(x, y, w, h, n, 1, g);
  else if ((L === 'feature' || L === 'featureTop') && n > 1) {
    const k = n - 1, s = p.split / 100;
    if (L === 'feature') { const mw = (w - g) * s, sc = Math.ceil(k / 4); cells = [{ x, y, w: mw, h }, ...gridRects(x + mw + g, y, w - mw - g, h, k, sc, g)]; }
    else { const mh = (h - g) * s, rows = Math.ceil(k / 4); cells = [{ x, y, w, h: mh }, ...gridRects(x, y + mh + g, w, h - mh - g, k, Math.ceil(k / rows), g)]; }
  } else cells = gridRects(x, y, w, h, n, cols, g);
  return { W, H, cells };
}

function rrect(ctx, r, rad) {
  ctx.beginPath(); rad = Math.max(0, Math.min(rad, r.w / 2, r.h / 2));
  if (rad > 0 && ctx.roundRect) ctx.roundRect(r.x, r.y, r.w, r.h, rad); else ctx.rect(r.x, r.y, r.w, r.h);
}

/* ---------------------------------------------------------------- module d'interface */
function create(api) {
  const { h, ICON, S, toast } = api;
  const P = Object.assign({}, DEFAULTS);
  let items = [], sel = -1, nextId = 1, L = null, raf = 0, refs = [], drag = null, dragIdx = -1;
  const input = h('input', { type: 'file', accept: 'image/*', multiple: '', hidden: '' });
  input.onchange = () => { addFiles([...input.files]); input.value = ''; };
  document.body.append(input);
  const selBox = document.getElementById('selBox');

  const aspect = it => (it.rot % 2 ? it.h / it.w : it.w / it.h);
  const compute = () => (L = layout(items.map(aspect), P));
  const isNatural = () => !!NATURAL[P.layout];

  async function makeItem(source, name) {
    const src = source instanceof Blob ? await createImageBitmap(source, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(source)) : source;
    const w = src.width, hh = src.height, m = Math.max(w, hh);
    const prev = m > 1600 ? await createImageBitmap(src, { resizeWidth: Math.round((w * 1600) / m), resizeHeight: Math.round((hh * 1600) / m), resizeQuality: 'high' }) : src;
    const t = document.createElement('canvas'), ts = 112 / m; t.width = Math.max(1, Math.round(w * ts)); t.height = Math.max(1, Math.round(hh * ts));
    const tx = t.getContext('2d'); tx.imageSmoothingQuality = 'high'; tx.drawImage(prev, 0, 0, t.width, t.height);
    return { id: nextId++, name: name || 'image', src, prev, w, h: hh, rot: 0, flip: false, zoom: 1, px: 0.5, py: 0.5, thumb: t.toDataURL() };
  }
  async function addFiles(files) {
    const list = files.filter(f => f.type.startsWith('image/')); if (!list.length) return;
    api.busy(true, 'Ajout des images…'); await api.frame();
    let bad = 0;
    for (const f of list) { try { items.push(await makeItem(f, f.name)); } catch { bad++; } }
    api.busy(false); sel = items.length - 1;
    toast(`${list.length - bad} image(s) ajoutée(s)` + (bad ? ` — ${bad} illisible(s)` : ''));
    refresh();
  }
  async function addCurrent() {
    const c = api.cur(); if (!c) return;
    items.push(await makeItem(await createImageBitmap(new ImageData(c.data, c.width, c.height)), S.name)); sel = items.length - 1; refresh();
  }

  /* --- rendu (aperçu basse résolution dans la visionneuse, ou sortie pleine résolution) */
  function render(ctx, scale, preview) {
    ctx.setTransform(scale, 0, 0, scale, 0, 0); ctx.clearRect(0, 0, L.W, L.H);
    if (!P.transparent) { ctx.fillStyle = P.bg; ctx.fillRect(0, 0, L.W, L.H); }
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    if (!items.length) { // emplacements d'exemple : montre la disposition choisie
      const demo = layout([1.5, 0.8, 1, 1.3], Object.assign({}, P, { format: P.format === 'auto' ? '1' : P.format }));
      const k = Math.min(L.W / demo.W, L.H / demo.H);
      ctx.save(); ctx.scale(k, k);
      for (const c of demo.cells) { rrect(ctx, c, P.radius); ctx.fillStyle = 'rgba(128,128,128,.16)'; ctx.fill(); ctx.setLineDash([12, 10]); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(128,128,128,.55)'; ctx.stroke(); }
      ctx.restore();
      ctx.fillStyle = 'rgba(110,110,120,.95)'; ctx.font = `600 ${Math.round(L.W / 26)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('Ajoutez des images pour commencer', L.W / 2, L.H / 2);
      return;
    }
    items.forEach((it, i) => {
      const cell = L.cells[i]; if (!cell) return;
      const rot = it.rot & 3, ew = rot % 2 ? it.h : it.w, eh = rot % 2 ? it.w : it.h;
      let d = cell;
      if (P.fit === 'contain' && !isNatural()) { const s = Math.min(cell.w / ew, cell.h / eh); d = { x: cell.x + (cell.w - ew * s) / 2, y: cell.y + (cell.h - eh * s) / 2, w: ew * s, h: eh * s }; }
      const s = Math.max(d.w / ew, d.h / eh) * it.zoom, dw = ew * s, dh = eh * s, x = d.x - (dw - d.w) * it.px, y = d.y - (dh - d.h) * it.py;
      Object.assign(it, { _d: d, _dw: dw, _dh: dh });
      if (P.shadow > 0) {
        ctx.save(); ctx.shadowColor = `rgba(0,0,0,${0.18 + P.shadow / 250})`; ctx.shadowBlur = P.shadow * scale; ctx.shadowOffsetY = P.shadow * 0.35 * scale;
        rrect(ctx, d, P.radius); ctx.fillStyle = P.transparent ? '#000' : P.bg; ctx.fill(); ctx.restore();
      }
      ctx.save(); rrect(ctx, d, P.radius); ctx.clip();
      ctx.translate(x + dw / 2, y + dh / 2); if (it.flip) ctx.scale(-1, 1); ctx.rotate((rot * Math.PI) / 2);
      const iw = rot % 2 ? dh : dw, ih = rot % 2 ? dw : dh;
      ctx.drawImage(preview ? it.prev : it.src, -iw / 2, -ih / 2, iw, ih);
      ctx.restore();
      if (P.border > 0) {
        const b = P.border; ctx.save(); ctx.lineWidth = b; ctx.strokeStyle = P.borderColor;
        rrect(ctx, { x: d.x + b / 2, y: d.y + b / 2, w: d.w - b, h: d.h - b }, P.radius - b / 2); ctx.stroke(); ctx.restore();
      }
    });
  }
  function preview() {
    raf = 0; compute();
    const ps = Math.min(1, 1600 / Math.max(L.W, L.H)), w = Math.max(1, Math.round(L.W * ps)), hh = Math.max(1, Math.round(L.H * ps));
    if (api.view.width !== w || api.view.height !== hh) { api.view.width = w; api.view.height = hh; }
    render(api.vctx, ps, true);
    api.setShown(w, hh, ps);
    const el = document.getElementById('colInfo'); if (el) el.textContent = infoText();
  }
  const infoText = () => `Taille finale : ${L.W} × ${L.H} px · ${items.length} image(s)`;
  const schedule = () => { if (!raf) raf = requestAnimationFrame(preview); };
  function overlay() {
    const it = items[sel];
    if (!it || !it._d || S.tool.id !== 'collage') { selBox.hidden = true; return; }
    const d = it._d, z = S.zoom; selBox.hidden = false;
    Object.assign(selBox.style, { left: d.x * z + 'px', top: d.y * z + 'px', width: d.w * z + 'px', height: d.h * z + 'px' });
  }
  const hit = (ix, iy) => items.findIndex(it => it._d && ix >= it._d.x && ix <= it._d.x + it._d.w && iy >= it._d.y && iy <= it._d.y + it._d.h);

  /* --- panneau */
  let box = null;
  function refresh() { if (box && S.tool.id === 'collage') api.rebuild(); else schedule(); }
  function layoutThumb(id) {
    const asp = items.length >= 2 ? items.slice(0, 6).map(aspect) : [1.5, 0.8, 1, 1.3];
    const q = layout(asp, Object.assign({}, P, { layout: id, size: 100, gap: 5, margin: 5, format: P.format === 'auto' || NATURAL[id] ? 'auto' : P.format }));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${q.W} ${q.H}`); svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.innerHTML = q.cells.map(c => `<rect x="${c.x.toFixed(1)}" y="${c.y.toFixed(1)}" width="${Math.max(1, c.w).toFixed(1)}" height="${Math.max(1, c.h).toFixed(1)}" rx="2"/>`).join('');
    return svg;
  }
  function stripNode() {
    const grid = h('div', { class: 'strip' });
    items.forEach((it, i) => {
      const cell = h('div', { class: 'thumb' + (i === sel ? ' on' : ''), draggable: 'true', title: it.name + ' — glisser pour réordonner' },
        h('img', { src: it.thumb, alt: '' }), h('span', { class: 'n' }, String(i + 1)),
        h('button', { class: 'rm', title: 'Retirer', onclick: e => { e.stopPropagation(); remove(i); } }, ICON('x')));
      cell.onclick = () => { sel = i; refresh(); };
      cell.ondragstart = e => { dragIdx = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); cell.classList.add('dragging'); };
      cell.ondragend = () => { dragIdx = -1; cell.classList.remove('dragging'); };
      cell.ondragover = e => { if (dragIdx >= 0) { e.preventDefault(); cell.classList.add('over'); } };
      cell.ondragleave = () => cell.classList.remove('over');
      cell.ondrop = e => { e.preventDefault(); e.stopPropagation(); cell.classList.remove('over'); if (dragIdx >= 0 && dragIdx !== i) move(dragIdx, i); };
      grid.append(cell);
    });
    grid.append(h('button', { class: 'thumb add', title: 'Ajouter des images', onclick: () => input.click() }, ICON('plus'), h('span', {}, 'Ajouter')));
    return grid;
  }
  function move(from, to) { const [it] = items.splice(from, 1); items.splice(to, 0, it); sel = to; refresh(); }
  function remove(i) { items.splice(i, 1); if (sel >= items.length) sel = items.length - 1; refresh(); }
  function selNode() {
    const it = items[sel]; if (!it) return null;
    const zoomLab = h('b', {}, Math.round(it.zoom * 100) + ' %');
    const zr = h('input', { type: 'range', min: 100, max: 400, step: 1 }); zr.value = Math.round(it.zoom * 100);
    zr.oninput = () => { it.zoom = zr.value / 100; zoomLab.textContent = zr.value + ' %'; schedule(); };
    const act = (icon, label, fn) => h('button', { class: 'small', title: label, onclick: fn }, ICON(icon), h('span', {}, label));
    return h('div', { class: 'selcard' },
      h('div', { class: 'selhead' }, h('img', { src: it.thumb, alt: '' }), h('div', {}, h('div', { class: 'nm' }, it.name), h('div', { class: 'mute' }, `${it.w} × ${it.h} px · case ${sel + 1}`))),
      h('div', { class: 'ctl' }, h('label', { title: 'Alt + molette sur la case' }, 'Zoom dans la case', zoomLab), zr),
      h('div', { class: 'ctl btns grid2' },
        act('rotateCcw', 'Pivoter', () => { it.rot = (it.rot + 3) % 4; refresh(); }),
        act('flipH', 'Miroir', () => { it.flip = !it.flip; schedule(); }),
        act('left', 'Avant', () => sel > 0 && move(sel, sel - 1)),
        act('right', 'Après', () => sel < items.length - 1 && move(sel, sel + 1)),
        act('fit', 'Recentrer', () => { Object.assign(it, { zoom: 1, px: 0.5, py: 0.5 }); refresh(); }),
        act('trash', 'Retirer', () => remove(sel))));
  }
  const mod = {
    build(b) {
      box = b;
      const onChange = id => { api.syncRefs(refs, P); if (id === 'layout' || id === 'format') refresh(); else schedule(); };
      const picker = h('div', { class: 'layouts' }, LAYOUTS.map(([id, label]) => h('button', { class: 'lay' + (P.layout === id ? ' on' : ''), title: label, onclick: () => { P.layout = id; refresh(); } }, layoutThumb(id), h('span', {}, label))));
      const [secImg, bodyImg] = api.makeSection('Images (' + items.length + ')');
      bodyImg.append(stripNode());
      const row = h('div', { class: 'ctl btns' });
      if (api.cur()) row.append(h('button', { class: 'small', onclick: addCurrent }, ICON('imagePlus'), h('span', {}, 'Ajouter l\'image en cours')));
      if (items.length > 1) row.append(h('button', { class: 'small', onclick: () => { for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; } refresh(); } }, ICON('shuffle'), h('span', {}, 'Mélanger')));
      if (items.length) row.append(h('button', { class: 'small', onclick: () => { items = []; sel = -1; refresh(); } }, ICON('trash'), h('span', {}, 'Tout retirer')));
      if (row.childNodes.length) bodyImg.append(row);
      b.append(secImg);
      const sn = selNode();
      if (sn) { const [secSel, bodySel] = api.makeSection('Case sélectionnée'); bodySel.append(sn); b.append(secSel); }
      const colLabel = P.layout === 'mosaic' ? 'Images par rangée' : P.layout === 'feature' || P.layout === 'featureTop' ? '' : 'Colonnes';
      refs = api.buildControls(b, [
        { type: 'section', label: 'Disposition' },
        { type: 'html', node: picker },
        { id: 'cols', label: colLabel + ' (0 = auto)', type: 'range', min: 0, max: 8, step: 1, value: 0, show: q => !!colLabel && q.layout !== 'row' && q.layout !== 'col' },
        { id: 'split', label: 'Taille de la grande image', type: 'range', min: 30, max: 80, step: 1, value: 62, unit: ' %', show: q => q.layout === 'feature' || q.layout === 'featureTop' },
        { id: 'fit', label: 'Images', type: 'seg', value: 'cover', options: [['cover', 'Remplir la case'], ['contain', 'Image entière']], show: () => !isNatural() },
        { type: 'section', label: 'Format' },
        { id: 'format', label: 'Proportions', type: 'select', value: '1', options: FORMATS, show: () => !isNatural() },
        { id: 'size', label: isNatural() ? 'Largeur finale' : 'Grand côté', type: 'select', value: '2048', options: SIZES },
        { type: 'html', node: h('div', { class: 'ctl' }, h('div', { class: 'info', id: 'colInfo' }, (compute(), infoText()))) },
        { type: 'section', label: 'Style' },
        { id: 'gap', label: 'Espacement', type: 'range', min: 0, max: 120, step: 1, value: 16, unit: ' px' },
        { id: 'margin', label: 'Marge extérieure', type: 'range', min: 0, max: 200, step: 1, value: 16, unit: ' px' },
        { id: 'radius', label: 'Coins arrondis', type: 'range', min: 0, max: 200, step: 1, value: 0, unit: ' px' },
        { id: 'bg', label: 'Couleur de fond', type: 'color', value: '#ffffff', show: q => !q.transparent },
        { id: 'transparent', label: 'Fond transparent (PNG)', type: 'check', value: false },
        { id: 'shadow', label: 'Ombre des images', type: 'range', min: 0, max: 80, step: 1, value: 0, unit: ' px' },
        { id: 'border', label: 'Bordure des images', type: 'range', min: 0, max: 40, step: 1, value: 0, unit: ' px' },
        { id: 'borderColor', label: 'Couleur de bordure', type: 'color', value: '#ffffff', show: q => q.border > 0 },
      ], P, onChange, {});
      api.syncRefs(refs, P);
      b.append(api.footer([
        h('button', { class: 'primary', onclick: () => mod.apply(), disabled: items.length ? null : '' }, ICON('check'), h('span', {}, 'Créer le collage')),
        h('button', { title: 'Réglages par défaut (garde les images)', onclick: () => { Object.assign(P, DEFAULTS); refresh(); } }, 'Réinitialiser')]));
      schedule();
    },
    enter() { api.hideDrop(); schedule(); },
    leave() { selBox.hidden = true; box = null; },
    onImage() { refresh(); },
    overlay,
    pending: () => items.length > 0,
    addFiles,
    count: () => items.length,
    pointerDown(e, ix, iy) {
      if (e.button !== 0) return false;
      const i = hit(ix, iy); if (i < 0) return false;
      if (i !== sel) { sel = i; refresh(); }
      const it = items[i]; drag = { it, sx: ix, sy: iy, px: it.px, py: it.py }; return true;
    },
    pointerMove() {},
    dragMove(e, ix, iy) {
      if (!drag) return; const it = drag.it, ox = it._dw - it._d.w, oy = it._dh - it._d.h;
      if (ox > 0.5) it.px = clamp(drag.px - (ix - drag.sx) / ox, 0, 1);
      if (oy > 0.5) it.py = clamp(drag.py - (iy - drag.sy) / oy, 0, 1);
      schedule();
    },
    dragEnd() { drag = null; },
    wheel(e, ix, iy) {
      if (!e.altKey) return false; const i = hit(ix, iy); if (i < 0) return false;
      const it = items[i]; it.zoom = clamp(it.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08), 1, 4); if (i !== sel) { sel = i; refresh(); } else { const r = box && box.querySelector('.selcard input[type=range]'); if (r) { r.value = Math.round(it.zoom * 100); r.previousSibling.lastChild.textContent = r.value + ' %'; } schedule(); }
      return true;
    },
    async apply() {
      if (!items.length) return toast('Ajoutez au moins une image');
      compute(); if (L.W * L.H > 100e6) return toast('Collage trop grand (> 100 mégapixels) : réduisez la taille finale', 6000);
      api.busy(true, 'Assemblage du collage…'); await api.frame();
      try {
        const cv = document.createElement('canvas'); cv.width = L.W; cv.height = L.H;
        const ctx = cv.getContext('2d', { willReadFrequently: true }); render(ctx, 1, false);
        const id = ctx.getImageData(0, 0, L.W, L.H); api.busy(false);
        api.commit({ width: L.W, height: L.H, data: id.data }, `Collage (${items.length} images)`, 'collage');
        api.selectTool('home'); toast('Collage créé — vous pouvez le retoucher ou l\'exporter');
      } catch (er) { api.busy(false); toast('Erreur : ' + er.message, 6000); }
    },
  };
  return mod;
}

root.COLLAGE = { create, layout, LAYOUTS };
})(window);
