/* Icônes SVG (grille 24 × 24, trait) — remplacent les emojis de l'interface.
   ICON(nom) renvoie un élément <svg> ; les éléments [data-icon] du HTML sont remplis au chargement. */
(function (root) {
'use strict';
const P = {
  home: '<path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9v11h13V9"/><path d="M10 20v-5.5h4V20"/>',
  back: '<path d="M19 12H5"/><path d="m11 6-6 6 6 6"/>',
  folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>',
  clipboard: '<rect x="8" y="2.5" width="8" height="4" rx="1"/><path d="M16 4.5h2a2 2 0 0 1 2 2V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2h2"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7.5V12l3 2"/>',
  rotateCw: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  rotateCcw: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  compare: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M12 2v20"/><path d="M12 4h7.5a1.5 1.5 0 0 1 1.5 1.5v13a1.5 1.5 0 0 1-1.5 1.5H12z" fill="currentColor" fill-opacity=".28" stroke="none"/>',
  fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4M11 8v6M8 11h6"/>',
  zoomOut: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4M8 11h6"/>',
  download: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><circle cx="9" cy="9.5" r="1.6"/><path d="m21 15.5-5-5L6.5 20"/>',
  imagePlus: '<path d="M21 12.5V18.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-13A1.5 1.5 0 0 1 4.5 4H12"/><path d="M16 5h6M19 2v6"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-9.5 9"/>',
  wand: '<path d="M3.5 20.5 14 10"/><path d="m12.5 8.5 3 3"/><path d="M17 2.5v4M15 4.5h4"/><path d="M20.5 10v3M19 11.5h3"/><path d="M9.5 3v3M8 4.5h3"/>',
  fill: '<rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M3 15 15 3M3 21 21 3M9 21 21 9"/>',
  shadow: '<rect x="3" y="3" width="13" height="13" rx="1.5"/><path d="M20 8v10.5a1.5 1.5 0 0 1-1.5 1.5H8"/>',
  sticker: '<path d="M15.5 3H4.5A1.5 1.5 0 0 0 3 4.5v15A1.5 1.5 0 0 0 4.5 21h15a1.5 1.5 0 0 0 1.5-1.5V8.5z"/><path d="M15 3v4.5A1.5 1.5 0 0 0 16.5 9H21"/>',
  trim: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/><rect x="8.5" y="8.5" width="7" height="7" rx=".5"/>',
  corner: '<path d="M4 20V11a7 7 0 0 1 7-7h9"/><path d="M4 4h.01M20 20h.01M12 20h.01M20 12h.01"/>',
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  resize: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  expand: '<rect x="3" y="3" width="18" height="18" rx="1.5" stroke-dasharray="3 2.6"/><rect x="8" y="8" width="8" height="8" rx=".5"/>',
  frame: '<rect x="4" y="3" width="16" height="18" rx="1"/><rect x="7" y="6" width="10" height="9"/>',
  flipH: '<path d="M12 3v18" stroke-dasharray="2 2.5"/><path d="M9 6 3 18h6z"/><path d="m15 6 6 12h-6z"/>',
  flipV: '<path d="M3 12h18" stroke-dasharray="2 2.5"/><path d="M6 9 18 3v6z"/><path d="m6 15 12 6v-6z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  levels: '<path d="M3 20.5h18"/><path d="M6.5 20.5V15M10.5 20.5V8M14.5 20.5V11M18.5 20.5V6"/>',
  zap: '<path d="M13 2.5 4.5 14h7l-1 7.5L19 10h-7z"/>',
  half: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/>',
  contrast: '<rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M4 20 20 4v15a1 1 0 0 1-1 1z" fill="currentColor" stroke="none"/>',
  filters: '<circle cx="12" cy="8.5" r="5"/><circle cx="8.5" cy="15" r="5"/><circle cx="15.5" cy="15" r="5"/>',
  sparkles: '<path d="M10 3.5 11.8 8.2 16.5 10l-4.7 1.8L10 16.5l-1.8-4.7L3.5 10l4.7-1.8z"/><path d="M18.5 14v5M16 16.5h5M17.5 3v3M16 4.5h3"/>',
  sharpen: '<path d="M12 2.5 21.5 12 12 21.5 2.5 12z"/><circle cx="12" cy="12" r="2.5"/>',
  droplet: '<path d="M12 2.5s6.5 7 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 9.5 12 2.5 12 2.5z"/>',
  waves: '<path d="M3 8.5c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 15.5c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>',
  cube: '<path d="M12 2.5 20.5 7.2v9.6L12 21.5l-8.5-4.7V7.2z"/><path d="M12 12l8.5-4.8M12 12v9.5M12 12 3.5 7.2"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  vignette: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><ellipse cx="12" cy="12" rx="5.5" ry="4.2"/>',
  grain: '<g fill="currentColor" stroke="none"><circle cx="6" cy="6.5" r="1.3"/><circle cx="12.5" cy="4.5" r="1.3"/><circle cx="18.5" cy="7.5" r="1.3"/><circle cx="8.5" cy="12" r="1.3"/><circle cx="15" cy="12.5" r="1.3"/><circle cx="5" cy="18" r="1.3"/><circle cx="11.5" cy="18.5" r="1.3"/><circle cx="18.5" cy="17.5" r="1.3"/></g>',
  type: '<path d="M5 6.5V4h14v2.5"/><path d="M12 4v16"/><path d="M9 20h6"/>',
  collage: '<rect x="3" y="3" width="8" height="10" rx="1"/><rect x="13" y="3" width="8" height="6" rx="1"/><rect x="13" y="11" width="8" height="10" rx="1"/><rect x="3" y="15" width="8" height="6" rx="1"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.5h.01"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12.5 9 5 9-5"/><path d="m3 16.5 9 5 9-5"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  pipette: '<path d="m2.5 21.5 1-1h3l9-9"/><path d="M3.5 20.5v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3z"/>',
  brush: '<path d="M9.5 14.5 18 6a2.1 2.1 0 0 1 3 3l-8.5 8.5"/><path d="M9.5 14.5C7.5 14.5 6 16 6 18c0 1.4-1 2.5-3 2.5 1.5 1 3 1.5 4.5 1.5 3 0 5-2 5-4.5z"/>',
  eraser: '<path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4l9.6-9.6a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L13 21"/><path d="M7 21h14"/><path d="m5.5 10.5 9 9"/>',
  hand: '<path d="M18 11V6.5a1.5 1.5 0 0 0-3 0V11M15 10V4.5a1.5 1.5 0 0 0-3 0V10M12 10V5.5a1.5 1.5 0 0 0-3 0V14"/><path d="M18 8.5a1.5 1.5 0 0 1 3 0V14a8 8 0 0 1-8 8h-1.2a8 8 0 0 1-5.7-2.4L3.5 17a1.6 1.6 0 0 1 2.3-2.3L9 17.5"/>',
  trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="m6 7 1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/><path d="M9 7V4h6v3"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="1.5"/><path d="M16 8V4.5A1.5 1.5 0 0 0 14.5 3h-10A1.5 1.5 0 0 0 3 4.5v10A1.5 1.5 0 0 0 4.5 16H8"/>',
  shuffle: '<path d="M3 7h3.5a4 4 0 0 1 3.2 1.6l4.6 6.8A4 4 0 0 0 17.5 17H21"/><path d="M3 17h3.5a4 4 0 0 0 3.2-1.6l.8-1.2M13.5 9.8l.8-1.2A4 4 0 0 1 17.5 7H21"/><path d="m18 4 3 3-3 3M18 14l3 3-3 3"/>',
  move: '<path d="M12 2.5v19M2.5 12h19"/><path d="m9 5.5 3-3 3 3M9 18.5l3 3 3-3M5.5 9l-3 3 3 3M18.5 9l3 3-3 3"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="1.5"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
};
const NS = 'http://www.w3.org/2000/svg';
function ICON(name, cls) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'i' + (cls ? ' ' + cls : ''));
  s.innerHTML = P[name] || P.image;
  return s;
}
ICON.names = Object.keys(P);
function hydrate(scope) { for (const el of (scope || document).querySelectorAll('[data-icon]')) if (!el.firstChild || el.firstChild.nodeName !== 'svg') el.prepend(ICON(el.dataset.icon)); }
ICON.hydrate = hydrate;
root.ICON = ICON;
if (document.readyState !== 'loading') hydrate(); else document.addEventListener('DOMContentLoaded', () => hydrate());
})(window);
