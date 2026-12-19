/* Définition déclarative des outils (panneau de droite généré à partir de `controls`).
   control.px = true  -> la valeur est exprimée en pixels de l'image complète ; elle est
   automatiquement mise à l'échelle pour l'aperçu rapide.
   tool.icon = nom d'une icône de js/icons.js ; tool.group = id d'une catégorie de GROUPS.
   tool.idle = true  -> les réglages par défaut ne changent rien (pas d'« aperçu non appliqué » tant qu'on n'y touche pas). */
(function (root) {
'use strict';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const RATIOS = [['0', 'Libre'], ['-1', 'Ratio de l\'image'], ['1', '1:1 (carré)'], ['1.3333333', '4:3'], ['1.5', '3:2'], ['1.7777778', '16:9'], ['0.75', '3:4'], ['0.6666667', '2:3'], ['0.5625', '9:16']];
const CANVAS_RATIOS = [['0', 'Automatique (image + marge)'], ['1', '1:1 (carré)'], ['1.3333333', '4:3'], ['1.5', '3:2'], ['1.7777778', '16:9'], ['0.75', '3:4'], ['0.6666667', '2:3'], ['0.5625', '9:16']];

/* Catégories de la barre latérale, dans l'ordre d'affichage. */
const GROUPS = [
  { id: 'home', label: 'Accueil', icon: 'home' },
  { id: 'fond', label: 'Fond', icon: 'wand' },
  { id: 'cadre', label: 'Cadrage', icon: 'crop' },
  { id: 'couleur', label: 'Couleurs', icon: 'sun' },
  { id: 'effet', label: 'Effets', icon: 'sparkles' },
  { id: 'texte', label: 'Texte', icon: 'type' },
  { id: 'collage', label: 'Collage', icon: 'collage' },
  { id: 'plus', label: 'Plus', icon: 'more' },
];

function resizeDims(p, img) {
  let w = +p.width || 0, h = +p.height || 0; const ar = img.width / img.height;
  if (w || h) {
    if (w && h) { if (p.keep) { const s = Math.min(w / img.width, h / img.height); w = Math.round(img.width * s); h = Math.round(img.height * s); } }
    else if (w) h = Math.round(w / ar); else w = Math.round(h * ar);
  } else { const s = p.scale / 100; w = Math.round(img.width * s); h = Math.round(img.height * s); }
  return [Math.max(1, w), Math.max(1, h)];
}
const flatten = (img, color) => E.background(img, { type: 'solid', c1: color });
/** Mélange a → b avec un dosage k (0..1). */
function blend(a, b, k) {
  if (k >= 1) return b;
  const out = E.clone(a), d = out.data, s = b.data;
  for (let i = 0; i < d.length; i++) d[i] += (s[i] - d[i]) * k;
  return out;
}
const solid = (w, h, rgb) => { const o = E.make(w, h), d = o.data; for (let i = 0; i < d.length; i += 4) { d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = 255; } return o; };

/* ---------------------------------------------------------------- filtres prédéfinis */
const A = (img, p) => E.adjust(img, p);
const PRESETS = {
  none: img => E.clone(img),
  vivid: img => A(img, { saturation: 30, vibrance: 25, contrast: 12 }),
  pop: img => A(img, { saturation: 55, contrast: 22, brightness: 4 }),
  soft: img => A(img, { contrast: -18, shadows: 18, highlights: -12, saturation: -10, brightness: 5 }),
  warm: img => A(img, { temperature: 35, saturation: 8, highlights: -5 }),
  cool: img => A(img, { temperature: -35, tint: -6, contrast: 5 }),
  fade: img => E.levels(A(img, { saturation: -18, contrast: -8 }), { outBlack: 38, outWhite: 245 }),
  vintage: img => E.vignette(E.grain(E.levels(A(img, { temperature: 22, saturation: -28, contrast: -6 }), { outBlack: 30, outWhite: 240 }), { amount: 9 }), { amount: 35, size: 45, softness: 70 }),
  cinema: img => E.vignette(E.levels(A(img, { contrast: 24, vibrance: 22, temperature: 8, shadows: -10 }), { outBlack: 14 }), { amount: 28, size: 50, softness: 70 }),
  drama: img => E.vignette(A(img, { contrast: 42, highlights: -25, saturation: -12, shadows: -8 }), { amount: 42, size: 40, softness: 65 }),
  bw: img => A(E.mono(img, { mode: 'gray' }), { contrast: 22 }),
  noir: img => E.vignette(A(E.mono(img, { mode: 'gray' }), { contrast: 55, brightness: -4 }), { amount: 50, size: 38, softness: 60 }),
  sepia: img => E.vignette(E.mono(img, { mode: 'sepia', amount: 85 }), { amount: 25, size: 50, softness: 70 }),
};
const PRESET_LIST = [['none', 'Original'], ['vivid', 'Vif'], ['pop', 'Pop'], ['soft', 'Doux'], ['warm', 'Chaud'], ['cool', 'Froid'], ['fade', 'Mat'], ['vintage', 'Vintage'],
  ['cinema', 'Ciné'], ['drama', 'Dramatique'], ['bw', 'N&B'], ['noir', 'Noir'], ['sepia', 'Sépia']];

/* ---------------------------------------------------------------- texte (rendu canvas sur un calque, puis fusion) */
const FONT_CSS = {
  sans: 'system-ui, "Segoe UI", Roboto, Arial, sans-serif', serif: 'Georgia, "Times New Roman", serif',
  display: 'Impact, "Arial Black", sans-serif', rounded: '"Trebuchet MS", "Segoe UI", sans-serif',
  mono: 'Consolas, "Courier New", monospace', script: '"Segoe Script", "Brush Script MT", "Comic Sans MS", cursive',
};
const rgba = (hex, op) => { const [r, g, b] = E.hexToRgb(hex); return `rgba(${r},${g},${b},${op / 100})`; };
function drawText(img, p) {
  const w = img.width, hh = img.height, lines = String(p.text || '').split('\n');
  if (!lines.join('').trim()) return E.clone(img);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
  const x = cv.getContext('2d', { willReadFrequently: true });
  const size = Math.max(1, p.size), lh = size * p.lineHeight;
  x.font = `${p.italic ? 'italic ' : ''}${p.bold ? 700 : 400} ${size}px ${FONT_CSS[p.font] || FONT_CSS.sans}`;
  if ('letterSpacing' in x) x.letterSpacing = (p.spacing * size) / 100 + 'px';
  x.textAlign = p.align; x.textBaseline = 'middle';
  const bw = Math.max(...lines.map(l => x.measureText(l).width)), bh = lines.length * lh;
  x.translate((p.x / 100) * w, (p.y / 100) * hh); x.rotate((p.angle * Math.PI) / 180);
  x.globalAlpha = p.opacity / 100;
  const left = p.align === 'left' ? 0 : p.align === 'right' ? -bw : -bw / 2, y0 = -bh / 2 + lh / 2;
  if (p.box) {
    const pad = (size * p.boxPad) / 100, bx = left - pad, by = -bh / 2 - pad * 0.6, bW = bw + 2 * pad, bH = bh + 1.2 * pad;
    x.fillStyle = rgba(p.boxColor, p.boxOpacity); x.beginPath();
    if (x.roundRect) x.roundRect(bx, by, bW, bH, Math.min(bW, bH) / 2 * (p.boxRadius / 100)); else x.rect(bx, by, bW, bH);
    x.fill();
  }
  const shadowOn = () => { if (p.shadow > 0) { x.shadowColor = `rgba(0,0,0,${p.shadowOpacity / 100})`; x.shadowBlur = p.shadow; x.shadowOffsetY = p.shadow * 0.35; } };
  const shadowOff = () => { x.shadowColor = 'transparent'; x.shadowBlur = 0; x.shadowOffsetY = 0; };
  shadowOn();
  if (p.stroke > 0) {
    x.lineJoin = 'round'; x.lineWidth = p.stroke * 2; x.strokeStyle = p.strokeColor;
    lines.forEach((l, i) => x.strokeText(l, 0, y0 + i * lh)); shadowOff();
  }
  x.fillStyle = p.color; lines.forEach((l, i) => x.fillText(l, 0, y0 + i * lh));
  const layer = x.getImageData(0, 0, w, hh);
  return E.over(E.clone(img), { width: w, height: hh, data: layer.data }, 0, 0);
}

/* ---------------------------------------------------------------- cadre photo */
function bandRect(img, x0, y0, x1, y1, lw, rgb) { // trace un rectangle (contour) d'épaisseur lw
  const { width: w, height: h, data: d } = img;
  const put = (xa, ya, xb, yb) => { for (let y = Math.max(0, ya); y < Math.min(h, yb); y++) for (let x = Math.max(0, xa); x < Math.min(w, xb); x++) { const i = (y * w + x) * 4; d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = 255; } };
  put(x0, y0, x1, y0 + lw); put(x0, y1 - lw, x1, y1); put(x0, y0, x0 + lw, y1); put(x1 - lw, y0, x1, y1);
}
function photoFrame(img, p) {
  const b = Math.max(1, Math.round((Math.min(img.width, img.height) * p.size) / 100));
  const bottom = p.style === 'polaroid' ? Math.round(b * 3.2) : b;
  const out = solid(img.width + 2 * b, img.height + b + bottom, E.hexToRgb(p.color));
  E.over(out, img, b, b);
  if (p.style === 'mat') {
    const g = Math.max(2, Math.round(b * 0.35)), lw = Math.max(1, Math.round(p.lineW));
    bandRect(out, b - g - lw, b - g - lw, b + img.width + g + lw, b + img.height + g + lw, lw, E.hexToRgb(p.line));
  }
  return out;
}

const TOOLS = [
  { id: 'home', group: 'home', name: 'Accueil', icon: 'home', custom: 'home', noApply: true,
    desc: 'Actions rapides, historique des étapes et raccourcis.' },

  /* ---------------------------------------------------------------- FOND */
  { id: 'bg', group: 'fond', name: 'Supprimer le fond', icon: 'wand', custom: 'bg',
    desc: 'Retire l\'arrière-plan : automatiquement par IA (calculé sur votre ordinateur, aucune image envoyée) ou pour un fond uni. Taille et pixels du sujet conservés.' },
  { id: 'bgfill', group: 'fond', name: 'Nouveau fond', icon: 'fill', desc: 'Place le sujet sur un fond uni ou dégradé, avec marge et ratio de toile.',
    controls: [
      { type: 'section', label: 'Fond' },
      { id: 'type', label: 'Type de fond', type: 'seg', value: 'solid', options: [['solid', 'Uni'], ['linear', 'Linéaire'], ['radial', 'Radial']] },
      { id: 'c1', label: 'Couleur', type: 'color', value: '#ffffff' },
      { id: 'c2', label: 'Couleur 2', type: 'color', value: '#b9c6e6', show: p => p.type !== 'solid' },
      { id: 'angle', label: 'Angle du dégradé', type: 'range', min: 0, max: 360, step: 1, value: 180, unit: '°', show: p => p.type === 'linear' },
      { type: 'section', label: 'Toile' },
      { id: 'padding', label: 'Marge autour du sujet', type: 'range', min: 0, max: 50, step: 1, value: 8, unit: ' %' },
      { id: 'ratio', label: 'Ratio de la toile', type: 'select', value: '0', options: CANVAS_RATIOS },
    ],
    run: (img, p) => E.background(img, { type: p.type, c1: p.c1, c2: p.c2, angle: p.angle, padding: p.padding, ratio: +p.ratio }) },
  { id: 'shadow', group: 'fond', name: 'Ombre portée', icon: 'shadow', desc: 'Ombre douce calculée à partir de la transparence du sujet.',
    controls: [
      { type: 'section', label: 'Position' },
      { id: 'dx', label: 'Décalage X', type: 'range', min: -100, max: 100, step: 1, value: 0, unit: ' px', px: true },
      { id: 'dy', label: 'Décalage Y', type: 'range', min: -100, max: 100, step: 1, value: 14, unit: ' px', px: true },
      { type: 'section', label: 'Apparence' },
      { id: 'blur', label: 'Flou', type: 'range', min: 0, max: 120, step: 1, value: 20, unit: ' px', px: true },
      { id: 'spread', label: 'Épaisseur', type: 'range', min: 0, max: 60, step: 1, value: 0, unit: ' px', px: true },
      { id: 'color', label: 'Couleur', type: 'color', value: '#000000' },
      { id: 'opacity', label: 'Opacité', type: 'range', min: 0, max: 100, step: 1, value: 45, unit: ' %' },
    ], run: (img, p) => E.dropShadow(img, p) },
  { id: 'outline', group: 'fond', name: 'Contour sticker', icon: 'sticker', desc: 'Liseré lisse autour du sujet détouré (effet autocollant).',
    controls: [
      { id: 'width', label: 'Épaisseur', type: 'range', min: 1, max: 100, step: 1, value: 10, unit: ' px', px: true },
      { id: 'color', label: 'Couleur', type: 'color', value: '#ffffff' },
      { id: 'inside', label: 'Dessiner à l\'intérieur de la toile (sans l\'agrandir)', type: 'check', value: false },
    ], run: (img, p) => E.outline(img, p) },
  { id: 'trim', group: 'fond', name: 'Rogner le vide', icon: 'trim', desc: 'Coupe automatiquement les marges transparentes autour du sujet.',
    controls: [
      { id: 'threshold', label: 'Seuil d\'opacité', type: 'range', min: 1, max: 255, step: 1, value: 8 },
      { id: 'margin', label: 'Marge conservée', type: 'range', min: 0, max: 200, step: 1, value: 0, unit: ' px', px: true },
    ], run: (img, p) => E.trim(img, p.threshold, Math.round(p.margin)) },

  /* ---------------------------------------------------------------- CADRAGE */
  { id: 'crop', group: 'cadre', name: 'Recadrer', icon: 'crop', mode: 'crop', preview: false,
    desc: 'Tracez un rectangle sur l\'image (bords et coins déplaçables) ou saisissez les valeurs. Copie exacte des pixels.',
    init: img => ({ x: 0, y: 0, w: img.width, h: img.height, ratio: '0' }),
    controls: [
      { id: 'ratio', label: 'Proportions', type: 'select', value: '0', options: RATIOS },
      { id: 'x', label: 'X', type: 'number', min: 0, step: 1, value: 0, half: true },
      { id: 'y', label: 'Y', type: 'number', min: 0, step: 1, value: 0, half: true },
      { id: 'w', label: 'Largeur', type: 'number', min: 1, step: 1, value: 100, half: true },
      { id: 'h', label: 'Hauteur', type: 'number', min: 1, step: 1, value: 100, half: true },
      { id: 'btns', type: 'btns', buttons: [
        { label: 'Tout sélectionner', icon: 'fit', run: (api, p) => { const i = api.cur(); Object.assign(p, { x: 0, y: 0, w: i.width, h: i.height, ratio: '0' }); api.sync(); } },
        { label: 'Centrer', icon: 'move', run: (api, p) => { const i = api.cur(); p.x = Math.round((i.width - p.w) / 2); p.y = Math.round((i.height - p.h) / 2); api.sync(); } } ] },
    ],
    onChange: (id, p, img) => {
      const r = p.ratio === '-1' ? img.width / img.height : +p.ratio;
      p.w = clamp(Math.round(p.w) || 1, 1, img.width); p.h = clamp(Math.round(p.h) || 1, 1, img.height);
      if (r > 0) {
        if (id === 'h') p.w = Math.round(p.h * r); else if (id === 'w' || id === 'ratio') p.h = Math.round(p.w / r);
        if (p.h > img.height) { p.h = img.height; p.w = Math.round(p.h * r); }
        if (p.w > img.width) { p.w = img.width; p.h = Math.round(p.w / r); }
      }
      p.x = clamp(Math.round(p.x) || 0, 0, img.width - p.w); p.y = clamp(Math.round(p.y) || 0, 0, img.height - p.h);
    },
    run: (img, p) => E.crop(img, p.x, p.y, p.w, p.h) },
  { id: 'resize', group: 'cadre', name: 'Redimensionner', icon: 'resize', preview: false,
    desc: 'Rééchantillonnage haute qualité (Lanczos 3 / bicubique) avec alpha pré-multiplié, sans halo.',
    controls: [
      { type: 'section', label: 'Dimensions' },
      { id: 'scale', label: 'Échelle', type: 'range', min: 5, max: 800, step: 1, value: 100, unit: ' %' },
      { id: 'width', label: 'Largeur (px) — 0 = auto', type: 'number', min: 0, step: 1, value: 0, half: true },
      { id: 'height', label: 'Hauteur (px) — 0 = auto', type: 'number', min: 0, step: 1, value: 0, half: true },
      { id: 'keep', label: 'Conserver les proportions (ajuster dans la boîte)', type: 'check', value: true },
      { id: 'info', type: 'info', text: (p, img) => { const [w, h] = resizeDims(p, img); return `${img.width} × ${img.height}  →  ${w} × ${h} px\n${(w * h / 1e6).toFixed(2)} mégapixels`; } },
      { type: 'section', label: 'Qualité' },
      { id: 'method', label: 'Algorithme', type: 'select', value: 'lanczos', options: [['lanczos', 'Lanczos 3 (meilleure qualité)'], ['bicubic', 'Bicubique'], ['bilinear', 'Bilinéaire'], ['nearest', 'Plus proche voisin (pixel art)']] },
      { id: 'sharpen', label: 'Netteté après agrandissement', type: 'range', min: 0, max: 150, step: 5, value: 0, unit: ' %' },
    ],
    run: (img, p) => {
      const [w, h] = resizeDims(p, img);
      if (w * h > 120e6) throw new Error('Image résultante trop grande (> 120 mégapixels).');
      let out = E.resize(img, w, h, p.method);
      if (p.sharpen > 0 && p.method !== 'nearest') out = E.unsharp(out, { sigma: 0.9, amount: p.sharpen, threshold: 0 });
      return out;
    } },
  { id: 'rotate', group: 'cadre', name: 'Rotation', icon: 'rotateCw', idle: true,
    desc: 'Rotations à 90° et miroirs sans perte (appliqués immédiatement) ; angle libre pour redresser.',
    controls: [
      { id: 'btns', type: 'btns', grid: true, buttons: [
        { label: '90° à gauche', icon: 'rotateCcw', run: api => api.commit(E.rotate90(api.cur(), 3), 'Rotation 90° à gauche') },
        { label: '90° à droite', icon: 'rotateCw', run: api => api.commit(E.rotate90(api.cur(), 1), 'Rotation 90° à droite') },
        { label: 'Miroir horizontal', icon: 'flipH', run: api => api.commit(E.flip(api.cur(), true, false), 'Miroir horizontal') },
        { label: 'Miroir vertical', icon: 'flipV', run: api => api.commit(E.flip(api.cur(), false, true), 'Miroir vertical') } ] },
      { type: 'section', label: 'Redresser' },
      { id: 'angle', label: 'Angle libre', type: 'range', min: -45, max: 45, step: 0.1, value: 0, unit: '°' },
      { id: 'expand', label: 'Agrandir la toile pour tout conserver', type: 'check', value: true },
      { id: 'transparent', label: 'Coins transparents', type: 'check', value: true },
      { id: 'fill', label: 'Couleur de remplissage', type: 'color', value: '#ffffff', show: p => !p.transparent },
    ],
    run: (img, p) => { let out = E.rotate(img, p.angle, p.expand); if (!p.transparent) out = flatten(out, p.fill); return out; } },
  { id: 'canvas', group: 'cadre', name: 'Marges / toile', icon: 'expand', idle: true, desc: 'Ajoute (ou retire si négatif) des marges autour de l\'image.',
    controls: [
      { type: 'section', label: 'Marges' },
      { id: 'all', label: 'Toutes les marges', type: 'range', min: -300, max: 600, step: 1, value: 0, unit: ' px', px: true },
      { id: 'top', label: 'Haut en plus', type: 'range', min: -300, max: 600, step: 1, value: 0, unit: ' px', px: true },
      { id: 'right', label: 'Droite en plus', type: 'range', min: -300, max: 600, step: 1, value: 0, unit: ' px', px: true },
      { id: 'bottom', label: 'Bas en plus', type: 'range', min: -300, max: 600, step: 1, value: 0, unit: ' px', px: true },
      { id: 'left', label: 'Gauche en plus', type: 'range', min: -300, max: 600, step: 1, value: 0, unit: ' px', px: true },
      { type: 'section', label: 'Remplissage' },
      { id: 'transparent', label: 'Marges transparentes', type: 'check', value: true },
      { id: 'fill', label: 'Couleur', type: 'color', value: '#ffffff', show: p => !p.transparent },
    ],
    run: (img, p) => { const a = Math.round(p.all), f = p.transparent ? [0, 0, 0, 0] : [...E.hexToRgb(p.fill), 255];
      return E.expandCanvas(img, Math.round(p.top) + a, Math.round(p.right) + a, Math.round(p.bottom) + a, Math.round(p.left) + a, f); } },
  { id: 'round', group: 'cadre', name: 'Coins arrondis', icon: 'corner', desc: 'Arrondit les coins (ou découpe en cercle/ellipse) avec anti-crénelage.',
    controls: [
      { id: 'radius', label: 'Rayon', type: 'range', min: 0, max: 600, step: 1, value: 40, unit: ' px', px: true, show: p => !p.full },
      { id: 'full', label: 'Cercle / ellipse maximale', type: 'check', value: false },
    ], run: (img, p) => E.roundCorners(img, p.full ? 1e6 : p.radius) },
  { id: 'frame', group: 'cadre', name: 'Cadre photo', icon: 'frame', desc: 'Bordure unie, style Polaroïd ou passe-partout avec filet.',
    controls: [
      { id: 'style', label: 'Style', type: 'seg', value: 'simple', options: [['simple', 'Uni'], ['polaroid', 'Polaroïd'], ['mat', 'Passe-partout']] },
      { id: 'size', label: 'Épaisseur', type: 'range', min: 0.5, max: 30, step: 0.5, value: 5, unit: ' %' },
      { id: 'color', label: 'Couleur du cadre', type: 'color', value: '#ffffff' },
      { id: 'line', label: 'Couleur du filet', type: 'color', value: '#1d1d1f', show: p => p.style === 'mat' },
      { id: 'lineW', label: 'Épaisseur du filet', type: 'range', min: 1, max: 12, step: 0.5, value: 2, unit: ' px', px: true, show: p => p.style === 'mat' },
    ], run: (img, p) => photoFrame(img, p) },

  /* ---------------------------------------------------------------- COULEURS */
  { id: 'adjust', group: 'couleur', name: 'Réglages', icon: 'sliders', idle: true, desc: 'Exposition, contraste, tons clairs/foncés, saturation, teinte, température…',
    controls: [
      { type: 'section', label: 'Lumière' },
      { id: 'exposure', label: 'Exposition (IL)', type: 'range', min: -3, max: 3, step: 0.05, value: 0 },
      { id: 'brightness', label: 'Luminosité', type: 'range', min: -100, max: 100, step: 1, value: 0 },
      { id: 'contrast', label: 'Contraste', type: 'range', min: -100, max: 100, step: 1, value: 0 },
      { id: 'highlights', label: 'Hautes lumières', type: 'range', min: -100, max: 100, step: 1, value: 0 },
      { id: 'shadows', label: 'Ombres', type: 'range', min: -100, max: 100, step: 1, value: 0 },
      { id: 'gamma', label: 'Gamma', type: 'range', min: 0.3, max: 3, step: 0.01, value: 1 },
      { type: 'section', label: 'Couleur' },
      { id: 'saturation', label: 'Saturation', type: 'range', min: -100, max: 100, step: 1, value: 0 },
      { id: 'vibrance', label: 'Vibrance', type: 'range', min: -100, max: 100, step: 1, value: 0 },
      { id: 'hue', label: 'Teinte', type: 'range', min: -180, max: 180, step: 1, value: 0, unit: '°' },
      { id: 'temperature', label: 'Température (froid ↔ chaud)', type: 'range', min: -100, max: 100, step: 1, value: 0 },
      { id: 'tint', label: 'Dominante (vert ↔ magenta)', type: 'range', min: -100, max: 100, step: 1, value: 0 },
    ], run: (img, p) => E.adjust(img, p) },
  { id: 'filters', group: 'couleur', name: 'Filtres', icon: 'filters', desc: 'Ambiances prêtes à l\'emploi, à doser avec l\'intensité.',
    controls: [
      { id: 'preset', type: 'presets', value: 'vivid', items: PRESET_LIST, thumb: (img, id) => PRESETS[id](img) },
      { id: 'amount', label: 'Intensité', type: 'range', min: 0, max: 100, step: 1, value: 100, unit: ' %' },
    ], run: (img, p) => blend(img, (PRESETS[p.preset] || PRESETS.none)(img), p.amount / 100) },
  { id: 'auto', group: 'couleur', name: 'Correction auto', icon: 'zap', desc: 'Niveaux automatiques, balance des blancs (monde gris), égalisation.',
    controls: [
      { id: 'levels', label: 'Niveaux automatiques', type: 'check', value: true },
      { id: 'clip', label: 'Écrêtage', type: 'range', min: 0, max: 5, step: 0.1, value: 0.5, unit: ' %', show: p => p.levels },
      { id: 'linked', label: 'Canaux liés (préserve les teintes)', type: 'check', value: false, show: p => p.levels },
      { id: 'whiteBalance', label: 'Balance des blancs automatique', type: 'check', value: false },
      { id: 'equalize', label: 'Égalisation de l\'histogramme', type: 'range', min: 0, max: 100, step: 1, value: 0, unit: ' %' },
    ], run: (img, p) => E.autoFix(img, p) },
  { id: 'levels', group: 'couleur', name: 'Niveaux', icon: 'levels', idle: true, desc: 'Points noir/blanc et gamma, avec histogramme en direct.',
    controls: [
      { id: 'hist', type: 'hist', markers: ['inBlack', 'inWhite'] },
      { id: 'inBlack', label: 'Entrée — noir', type: 'range', min: 0, max: 254, step: 1, value: 0 },
      { id: 'gamma', label: 'Gamma (tons moyens)', type: 'range', min: 0.2, max: 4, step: 0.01, value: 1 },
      { id: 'inWhite', label: 'Entrée — blanc', type: 'range', min: 1, max: 255, step: 1, value: 255 },
      { id: 'outBlack', label: 'Sortie — noir', type: 'range', min: 0, max: 254, step: 1, value: 0 },
      { id: 'outWhite', label: 'Sortie — blanc', type: 'range', min: 1, max: 255, step: 1, value: 255 },
    ], run: (img, p) => E.levels(img, p) },
  { id: 'mono', group: 'couleur', name: 'N&B / Sépia', icon: 'half', desc: 'Conversions monochromes et bicolores avec dosage.',
    controls: [
      { id: 'mode', label: 'Style', type: 'seg', value: 'gray', options: [['gray', 'Noir & blanc'], ['sepia', 'Sépia'], ['duotone', 'Bicolore']] },
      { id: 'c1', label: 'Ombres', type: 'color', value: '#1b2a49', show: p => p.mode === 'duotone' },
      { id: 'c2', label: 'Lumières', type: 'color', value: '#f5d7a1', show: p => p.mode === 'duotone' },
      { id: 'amount', label: 'Intensité', type: 'range', min: 0, max: 100, step: 1, value: 100, unit: ' %' },
    ], run: (img, p) => E.mono(img, p) },
  { id: 'poster', group: 'couleur', name: 'Poster / Négatif', icon: 'contrast', desc: 'Réduction de niveaux, binarisation, inversion.',
    controls: [
      { id: 'mode', label: 'Effet', type: 'seg', value: 'posterize', options: [['posterize', 'Poster'], ['threshold', 'Seuil'], ['invert', 'Négatif']] },
      { id: 'levels', label: 'Niveaux par canal', type: 'range', min: 2, max: 16, step: 1, value: 4, show: p => p.mode === 'posterize' },
      { id: 'threshold', label: 'Seuil', type: 'range', min: 0, max: 255, step: 1, value: 128, show: p => p.mode === 'threshold' },
    ], run: (img, p) => E.posterize(img, p) },

  /* ---------------------------------------------------------------- EFFETS */
  { id: 'sharpen', group: 'effet', name: 'Netteté', icon: 'sharpen', desc: 'Accentuation par masque flou, sans halo sur les bords transparents.',
    controls: [
      { id: 'sigma', label: 'Rayon', type: 'range', min: 0.3, max: 10, step: 0.1, value: 1.5, unit: ' px', px: true },
      { id: 'amount', label: 'Intensité', type: 'range', min: 0, max: 400, step: 5, value: 100, unit: ' %' },
      { id: 'threshold', label: 'Seuil (ignore le bruit)', type: 'range', min: 0, max: 40, step: 1, value: 0 },
    ], run: (img, p) => E.unsharp(img, p) },
  { id: 'blur', group: 'effet', name: 'Flou', icon: 'droplet', desc: 'Flou gaussien (alpha pré-multiplié).',
    controls: [{ id: 'sigma', label: 'Rayon', type: 'range', min: 0, max: 80, step: 0.5, value: 4, unit: ' px', px: true }],
    run: (img, p) => E.gaussianBlur(img, p.sigma) },
  { id: 'denoise', group: 'effet', name: 'Anti-bruit', icon: 'waves', desc: 'Filtre bilatéral (préserve les contours) ou médian.',
    controls: [
      { id: 'method', label: 'Méthode', type: 'seg', value: 'bilateral', options: [['bilateral', 'Bilatéral'], ['median', 'Médian']] },
      { id: 'radius', label: 'Rayon', type: 'range', min: 1, max: 5, step: 1, value: 2, show: p => p.method === 'bilateral' },
      { id: 'sigmaR', label: 'Tolérance de couleur', type: 'range', min: 5, max: 80, step: 1, value: 25, show: p => p.method === 'bilateral' },
      { id: 'mrad', label: 'Rayon médian', type: 'range', min: 1, max: 2, step: 1, value: 1, show: p => p.method === 'median' },
    ], run: (img, p) => p.method === 'median' ? E.median(img, p.mrad) : E.bilateral(img, { radius: p.radius, sigmaS: p.radius, sigmaR: p.sigmaR }) },
  { id: 'kernels', group: 'effet', name: 'Contours / Relief', icon: 'cube', desc: 'Détection de contours (Sobel), relief, accentuation 3×3.',
    controls: [
      { id: 'mode', label: 'Effet', type: 'seg', value: 'edges', options: [['edges', 'Contours'], ['emboss', 'Relief'], ['sharp', 'Accentuer']] },
      { id: 'strength', label: 'Intensité', type: 'range', min: 10, max: 400, step: 5, value: 100, unit: ' %', show: p => p.mode === 'edges' },
      { id: 'invert', label: 'Contours sombres sur fond clair', type: 'check', value: false, show: p => p.mode === 'edges' },
    ], run: (img, p) => p.mode === 'emboss' ? E.convolve3(img, [-2, -1, 0, -1, 1, 1, 0, 1, 2], 1, 128)
      : p.mode === 'sharp' ? E.convolve3(img, [0, -1, 0, -1, 5, -1, 0, -1, 0], 1, 0) : E.edges(img, p) },
  { id: 'pixelate', group: 'effet', name: 'Pixellisation', icon: 'grid', desc: 'Mosaïque de blocs (moyenne par bloc).',
    controls: [{ id: 'size', label: 'Taille des blocs', type: 'range', min: 2, max: 120, step: 1, value: 12, unit: ' px', px: true }],
    run: (img, p) => E.pixelate(img, p.size) },
  { id: 'vignette', group: 'effet', name: 'Vignettage', icon: 'vignette', desc: 'Assombrit progressivement les bords.',
    controls: [
      { id: 'amount', label: 'Intensité', type: 'range', min: 0, max: 100, step: 1, value: 50, unit: ' %' },
      { id: 'size', label: 'Taille de la zone claire', type: 'range', min: 0, max: 100, step: 1, value: 50, unit: ' %' },
      { id: 'softness', label: 'Douceur', type: 'range', min: 1, max: 100, step: 1, value: 60, unit: ' %' },
    ], run: (img, p) => E.vignette(img, p) },
  { id: 'grain', group: 'effet', name: 'Grain', icon: 'grain', desc: 'Bruit de film gaussien reproductible.',
    controls: [
      { id: 'amount', label: 'Quantité', type: 'range', min: 0, max: 80, step: 1, value: 18 },
      { id: 'mono', label: 'Grain monochrome', type: 'check', value: true },
    ], run: (img, p) => E.grain(img, p) },

  /* ---------------------------------------------------------------- TEXTE */
  { id: 'text', group: 'texte', name: 'Texte', icon: 'type', mode: 'move',
    desc: 'Titre, légende ou filigrane. Cliquez ou glissez sur l\'image pour placer le texte.',
    init: img => ({ size: Math.round(Math.max(12, Math.min(img.width, img.height) * 0.1)) }),
    controls: [
      { type: 'section', label: 'Texte' },
      { id: 'text', label: 'Contenu (Entrée = nouvelle ligne)', type: 'textarea', value: 'Votre texte' },
      { id: 'font', label: 'Police', type: 'select', value: 'sans', options: [['sans', 'Sans-serif'], ['serif', 'Serif'], ['display', 'Impact (affiche)'], ['rounded', 'Arrondie'], ['mono', 'Machine à écrire'], ['script', 'Manuscrite']] },
      { id: 'bold', label: 'Gras', type: 'check', value: true, half: true },
      { id: 'italic', label: 'Italique', type: 'check', value: false, half: true },
      { id: 'size', label: 'Taille', type: 'range', min: 6, max: 800, step: 1, value: 80, unit: ' px', px: true },
      { id: 'color', label: 'Couleur', type: 'color', value: '#ffffff' },
      { id: 'align', label: 'Alignement', type: 'seg', value: 'center', options: [['left', 'Gauche'], ['center', 'Centre'], ['right', 'Droite']] },
      { type: 'section', label: 'Position' },
      { id: 'pos', type: 'btns', grid: true, buttons: [
        { label: 'En haut', run: (api, p) => { p.y = 12; api.sync(); } }, { label: 'Au centre', run: (api, p) => { p.x = 50; p.y = 50; api.sync(); } },
        { label: 'En bas', run: (api, p) => { p.y = 88; api.sync(); } }, { label: 'Centrer en largeur', run: (api, p) => { p.x = 50; p.align = 'center'; api.sync(); } } ] },
      { id: 'x', label: 'Horizontal', type: 'range', min: 0, max: 100, step: 0.5, value: 50, unit: ' %' },
      { id: 'y', label: 'Vertical', type: 'range', min: 0, max: 100, step: 0.5, value: 50, unit: ' %' },
      { id: 'angle', label: 'Rotation', type: 'range', min: -180, max: 180, step: 1, value: 0, unit: '°' },
      { type: 'section', label: 'Style' },
      { id: 'opacity', label: 'Opacité', type: 'range', min: 5, max: 100, step: 1, value: 100, unit: ' %' },
      { id: 'lineHeight', label: 'Interligne', type: 'range', min: 0.8, max: 2.5, step: 0.05, value: 1.15 },
      { id: 'spacing', label: 'Espacement des lettres', type: 'range', min: -10, max: 60, step: 1, value: 0, unit: ' %' },
      { id: 'stroke', label: 'Contour', type: 'range', min: 0, max: 40, step: 0.5, value: 0, unit: ' px', px: true },
      { id: 'strokeColor', label: 'Couleur du contour', type: 'color', value: '#000000', show: p => p.stroke > 0 },
      { id: 'shadow', label: 'Ombre', type: 'range', min: 0, max: 80, step: 1, value: 0, unit: ' px', px: true },
      { id: 'shadowOpacity', label: 'Opacité de l\'ombre', type: 'range', min: 0, max: 100, step: 1, value: 60, unit: ' %', show: p => p.shadow > 0 },
      { type: 'section', label: 'Bandeau derrière le texte' },
      { id: 'box', label: 'Afficher un bandeau', type: 'check', value: false },
      { id: 'boxColor', label: 'Couleur', type: 'color', value: '#000000', show: p => p.box },
      { id: 'boxOpacity', label: 'Opacité', type: 'range', min: 0, max: 100, step: 1, value: 55, unit: ' %', show: p => p.box },
      { id: 'boxPad', label: 'Marge intérieure', type: 'range', min: 0, max: 150, step: 1, value: 40, unit: ' %', show: p => p.box },
      { id: 'boxRadius', label: 'Arrondi', type: 'range', min: 0, max: 100, step: 1, value: 20, unit: ' %', show: p => p.box },
    ], run: (img, p) => drawText(img, p) },

  /* ---------------------------------------------------------------- COLLAGE */
  { id: 'collage', group: 'collage', name: 'Collage', icon: 'collage', custom: 'collage', noApply: true,
    desc: 'Assemblez plusieurs images : grille, bande, mosaïque… Cliquez une case pour la régler, glissez pour recadrer.' },

  /* ---------------------------------------------------------------- PLUS */
  { id: 'info', group: 'plus', name: 'Infos & palette', icon: 'info', custom: 'info', noApply: true,
    desc: 'Propriétés, histogramme, palette dominante et pipette (cliquer sur l\'image).' },
  { id: 'batch', group: 'plus', name: 'Fond en lot', icon: 'layers', custom: 'batch', noApply: true,
    desc: 'Supprime le fond de plusieurs images avec les réglages actuels de « Supprimer le fond » → archive ZIP de PNG.' },
];

root.TOOLS = TOOLS;
root.TOOL_GROUPS = GROUPS;
root.TOOL_UTILS = { resizeDims, blend, PRESETS };
})(window);
