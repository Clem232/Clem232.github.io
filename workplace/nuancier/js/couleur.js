'use strict';
/* Nuancier — calculs de couleur (conversions, lecture des codes, noms, contraste,
   harmonies, extraction de palette). Aucune dépendance, fonctionne hors ligne. */
const Couleur = (() => {
  const borne = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
  const arrondi = (v, n = 0) => { const p = 10 ** n; return Math.round(v * p) / p; };
  const versLin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const depuisLin = c => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

  /* ---------- HEX / entier ---------- */
  function hex({ r, g, b }) {
    return '#' + [r, g, b].map(v => borne(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function depuisHex(h) {
    h = String(h).replace(/^#|^0x/i, '');
    h = h.length <= 4 ? h.slice(0, 3).split('').map(c => c + c).join('') : h.slice(0, 6);
    const n = parseInt(h, 16);
    return depuisEntier(n);
  }
  const depuisEntier = n => ({ r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 });
  function normaliser(s) {
    if (typeof s !== 'string') return null;
    const m = s.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
    return m ? hex(depuisHex(m[1])) : null;
  }

  /* ---------- HSL / HSB ---------- */
  function teinte(r, g, b, max, d) {
    if (!d) return 0;
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
    return h < 0 ? h + 360 : h;
  }
  function versHsl({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    return { h: teinte(r, g, b, max, d), s: s * 100, l: l * 100 };
  }
  function versHsv({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    return { h: teinte(r, g, b, max, d), s: max === 0 ? 0 : (d / max) * 100, v: max * 100 };
  }
  function secteur(h, c, x) {
    return h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  }
  function depuisHsl(h, s, l) {
    h = ((h % 360) + 360) % 360; s = borne(s / 100); l = borne(l / 100);
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
    const [r, g, b] = secteur(h, c, x);
    return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
  }
  function depuisHsv(h, s, v) {
    h = ((h % 360) + 360) % 360; s = borne(s / 100); v = borne(v / 100);
    const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
    const [r, g, b] = secteur(h, c, x);
    return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
  }

  /* ---------- CMJN ---------- */
  function versCmjn({ r, g, b }) {
    const r1 = r / 255, g1 = g / 255, b1 = b / 255, k = 1 - Math.max(r1, g1, b1);
    if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 };
    return { c: ((1 - r1 - k) / (1 - k)) * 100, m: ((1 - g1 - k) / (1 - k)) * 100, y: ((1 - b1 - k) / (1 - k)) * 100, k: k * 100 };
  }
  function depuisCmjn(c, m, y, k) {
    [c, m, y, k] = [c, m, y, k].map(v => borne(v / 100));
    return { r: Math.round(255 * (1 - c) * (1 - k)), g: Math.round(255 * (1 - m) * (1 - k)), b: Math.round(255 * (1 - y) * (1 - k)) };
  }

  /* ---------- CIE Lab (D50, comme lab() en CSS) ---------- */
  function versLab({ r, g, b }) {
    const R = versLin(r), G = versLin(g), B = versLin(b);
    const x = (0.4360747 * R + 0.3850649 * G + 0.1430804 * B) / 0.96422;
    const y = 0.2225045 * R + 0.7168786 * G + 0.0606169 * B;
    const z = (0.0139322 * R + 0.0971045 * G + 0.7141733 * B) / 0.82521;
    const f = t => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
    const fx = f(x), fy = f(y), fz = f(z);
    return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
  }

  /* ---------- OKLab / OKLCH ---------- */
  function versOklab({ r, g, b }) {
    const R = versLin(r), G = versLin(g), B = versLin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return {
      L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    };
  }
  function versOklch(rgb) {
    const { L, a, b } = versOklab(rgb);
    const C = Math.hypot(a, b);
    let h = C < 1e-4 ? 0 : (Math.atan2(b, a) * 180) / Math.PI;
    if (h < 0) h += 360;
    return { L, C, h };
  }
  function oklabVersLin(L, a, b) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
  }
  /* OKLCH -> sRGB, en réduisant la saturation si la couleur sort de l'écran */
  function depuisOklch(L, C, h) {
    L = borne(L);
    const rad = (h * Math.PI) / 180;
    const conv = c => oklabVersLin(L, c * Math.cos(rad), c * Math.sin(rad));
    const dedans = v => v.every(x => x >= -1e-4 && x <= 1 + 1e-4);
    let lin = conv(C);
    if (!dedans(lin)) {
      let bas = 0, haut = C;
      for (let i = 0; i < 24; i++) { const mil = (bas + haut) / 2; if (dedans(conv(mil))) bas = mil; else haut = mil; }
      lin = conv(bas);
    }
    const [r, g, b] = lin.map(v => Math.round(borne(depuisLin(borne(v)), 0, 255)));
    return { r, g, b };
  }
  const ecart = (p, q) => Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);

  /* ---------- Binaire ---------- */
  const binaire = ({ r, g, b }) => [r, g, b].map(v => v.toString(2).padStart(8, '0'));

  /* ---------- Contraste (WCAG 2) ---------- */
  const luminance = ({ r, g, b }) => 0.2126 * versLin(r) + 0.7152 * versLin(g) + 0.0722 * versLin(b);
  function contraste(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  function niveau(ratio) {
    if (ratio >= 7) return { code: 'AAA', texte: 'AAA', ok: true };
    if (ratio >= 4.5) return { code: 'AA', texte: 'AA', ok: true };
    if (ratio >= 3) return { code: 'AA+', texte: 'AA titres', ok: true };
    return { code: 'X', texte: 'Échec', ok: false };
  }
  const BLANC = { r: 255, g: 255, b: 255 }, NOIR = { r: 0, g: 0, b: 0 };
  const texteLisible = rgb => (contraste(rgb, BLANC) >= contraste(rgb, { r: 17, g: 17, b: 17 }) ? '#FFFFFF' : '#111111');

  /* ---------- Noms CSS ---------- */
  const NOMS = ('aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 ' +
    'black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 ' +
    'chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c darkblue 00008b ' +
    'darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkkhaki bdb76b darkmagenta 8b008b ' +
    'darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f ' +
    'darkslateblue 483d8b darkslategray 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff ' +
    'dimgray 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ' +
    'ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f honeydew f0fff0 hotpink ff69b4 ' +
    'indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 ' +
    'lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 ' +
    'lightgreen 90ee90 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 ' +
    'lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 maroon 800000 mediumaquamarine 66cdaa ' +
    'mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee ' +
    'mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa ' +
    'mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 ' +
    'orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee ' +
    'palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 ' +
    'purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 ' +
    'sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd ' +
    'slategray 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 ' +
    'turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32')
    .split(' ').reduce((liste, mot, i, t) => {
      if (i % 2 === 0) { const rgb = depuisHex(t[i + 1]); liste.push({ nom: mot, hex: hex(rgb), ok: versOklab(rgb) }); }
      return liste;
    }, []);
  function nomProche(rgb) {
    const h = hex(rgb), ok = versOklab(rgb);
    let mieux = NOMS[0], d = Infinity;
    for (const n of NOMS) { const e = ecart(ok, n.ok); if (e < d) { d = e; mieux = n; } }
    return { nom: mieux.nom, hex: mieux.hex, exact: mieux.hex === h };
  }

  /* ---------- Formats affichés ---------- */
  function formats(rgb) {
    const { r, g, b } = rgb;
    const hsl = versHsl(rgb), hsv = versHsv(rgb), k = versCmjn(rgb), lab = versLab(rgb), ok = versOklch(rgb);
    const p = Math.round, t = v => Math.round(v) % 360;
    const u = v => `${+(v / 255).toFixed(3)}f`;
    const nom = nomProche(rgb);
    return [
      { cle: 'hex', label: 'HEX', valeur: hex(rgb) },
      { cle: 'rgb', label: 'RGB', valeur: `rgb(${r}, ${g}, ${b})` },
      { cle: 'hsl', label: 'HSL', valeur: `hsl(${t(hsl.h)}, ${p(hsl.s)}%, ${p(hsl.l)}%)` },
      { cle: 'hsb', label: 'HSB / HSV', valeur: `hsb(${t(hsv.h)}, ${p(hsv.s)}%, ${p(hsv.v)}%)` },
      { cle: 'cmjn', label: 'CMJN', valeur: `cmyk(${p(k.c)}%, ${p(k.m)}%, ${p(k.y)}%, ${p(k.k)}%)` },
      { cle: 'lab', label: 'Lab', valeur: `lab(${arrondi(lab.L, 2)}% ${arrondi(lab.a, 2)} ${arrondi(lab.b, 2)})` },
      { cle: 'oklch', label: 'OKLCH', valeur: `oklch(${arrondi(ok.L * 100, 1)}% ${arrondi(ok.C, 3)} ${arrondi(ok.h, 1)})` },
      { cle: 'dec', label: 'Décimal', valeur: String((r << 16) | (g << 8) | b) },
      { cle: 'bin', label: 'Binaire', valeur: binaire(rgb).join(' ') },
      { cle: 'unity', label: 'Unity', valeur: `new Color(${u(r)}, ${u(g)}, ${u(b)})` },
      { cle: 'css', label: 'Nom CSS', valeur: nom.exact ? nom.nom : `≈ ${nom.nom}`, copie: nom.nom },
    ];
  }

  /* ---------- Lecture d'un code saisi ---------- */
  let ctx1 = null;
  function viaNavigateur(s) {
    if (!(window.CSS && CSS.supports('color', s))) return null;
    if (/currentcolor|inherit|initial|unset|revert|transparent/i.test(s)) return null;
    if (!ctx1) { const c = document.createElement('canvas'); c.width = c.height = 1; ctx1 = c.getContext('2d', { willReadFrequently: true }); }
    ctx1.clearRect(0, 0, 1, 1);
    ctx1.fillStyle = '#000';
    ctx1.fillStyle = s;
    ctx1.fillRect(0, 0, 1, 1);
    const d = ctx1.getImageData(0, 0, 1, 1).data;
    return d[3] === 0 ? null : { r: d[0], g: d[1], b: d[2] };
  }
  const N = '(-?[\\d.]+)';
  const SEP = '\\s*[,\\s/]\\s*';
  function lire(texte) {
    if (texte == null) return null;
    const s = String(texte).trim().replace(/;$/, '').trim();
    if (!s || s.length > 120) return null;
    // binaire : 24 bits, groupés ou non (0b… accepté)
    const sb = s.replace(/^0b/i, '').replace(/[\s,._|-]/g, '');
    if (/^[01]{24}$/.test(sb)) return depuisEntier(parseInt(sb, 2));
    // hexadécimal (#, 0x ou nu) et décimal
    let m = s.match(/^(#|0x)?([0-9a-f]+)$/i);
    if (m) {
      const h = m[2];
      if (m[1] || /[a-f]/i.test(h)) return [3, 4, 6, 8].includes(h.length) ? depuisHex(h) : null;
      if (h.length === 3 || h.length === 6) return depuisHex(h);
      const n = Number(h);
      return n <= 0xffffff ? depuisEntier(n) : null;
    }
    // triplet « 255, 99, 71 »
    m = s.match(/^\(?\s*(\d{1,3})\s*[,;\s]\s*(\d{1,3})\s*[,;\s]\s*(\d{1,3})\s*\)?$/);
    if (m && [m[1], m[2], m[3]].every(v => +v <= 255)) return { r: +m[1], g: +m[2], b: +m[3] };
    // hsb(…) / hsv(…)
    m = s.match(new RegExp(`^hs[bv]a?\\(\\s*${N}(?:deg)?${SEP}${N}%?${SEP}${N}%?`, 'i'));
    if (m) return depuisHsv(+m[1], +m[2], +m[3]);
    // cmyk(…) / cmjn(…)
    m = s.match(new RegExp(`^(?:cmyk|cmjn)\\(\\s*${N}%?${SEP}${N}%?${SEP}${N}%?${SEP}${N}%?\\s*\\)$`, 'i'));
    if (m) return depuisCmjn(+m[1], +m[2], +m[3], +m[4]);
    // Unity / shaders : new Color(1f, 0.5f, 0f), vec3(…), float3(…)
    m = s.match(/^(?:new\s+)?(?:Color|vec[34]|float[34])\s*\(\s*([\d.]+)f?\s*,\s*([\d.]+)f?\s*,\s*([\d.]+)f?/i);
    if (m) return { r: Math.round(borne(+m[1]) * 255), g: Math.round(borne(+m[2]) * 255), b: Math.round(borne(+m[3]) * 255) };
    // tout ce que le navigateur comprend : noms, rgb(), hsl(), hwb(), lab(), oklch(), color()…
    return viaNavigateur(s);
  }

  /* ---------- Harmonies ---------- */
  const HARMONIES = [
    { v: 'complementaire', label: 'Complémentaire' },
    { v: 'analogues', label: 'Analogues' },
    { v: 'triade', label: 'Triade' },
    { v: 'adjacentes', label: 'Adjacentes' },
    { v: 'tetrade', label: 'Tétrade' },
    { v: 'echelle', label: 'Échelle 50–900' },
    { v: 'teintes', label: 'Teintes' },
    { v: 'ombres', label: 'Ombres' },
  ];
  function harmonies(rgb, type) {
    const o = versOklch(rgb);
    const tourner = d => (d === 0 ? rgb : depuisOklch(o.L, o.C, o.h + d));
    const vers = (c, t) => ({ r: Math.round(rgb.r + (c.r - rgb.r) * t), g: Math.round(rgb.g + (c.g - rgb.g) * t), b: Math.round(rgb.b + (c.b - rgb.b) * t) });
    switch (type) {
      case 'analogues': return [-60, -30, 0, 30, 60].map(tourner);
      case 'triade': return [0, 120, 240].map(tourner);
      case 'adjacentes': return [0, 150, 210].map(tourner);
      case 'tetrade': return [0, 90, 180, 270].map(tourner);
      case 'echelle': return [0.97, 0.93, 0.86, 0.77, 0.67, 0.57, 0.47, 0.38, 0.29, 0.21].map(L => depuisOklch(L, o.C, o.h));
      case 'teintes': return [0, 0.2, 0.4, 0.6, 0.8].map(t => vers(BLANC, t));
      case 'ombres': return [0, 0.2, 0.4, 0.6, 0.8].map(t => vers(NOIR, t));
      default: return [0, 180].map(tourner);
    }
  }

  /* ---------- Extraction des couleurs d'une image ----------
     Histogramme 15 bits, puis k-moyennes pondérées dans l'espace OKLab
     (graines choisies de façon déterministe : même image = même palette). */
  const ORDRES = [
    { v: 'presence', label: 'Présence' },
    { v: 'teinte', label: 'Teinte' },
    { v: 'luminosite', label: 'Luminosité' },
  ];
  function extraire(donnees, k, ordre = 'presence') {
    const acc = new Float64Array(32768 * 4);
    let total = 0;
    for (let i = 0; i < donnees.length; i += 4) {
      if (donnees[i + 3] < 125) continue;
      const r = donnees[i], g = donnees[i + 1], b = donnees[i + 2];
      const j = (((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)) * 4;
      acc[j]++; acc[j + 1] += r; acc[j + 2] += g; acc[j + 3] += b;
      total++;
    }
    if (!total) return [];
    const pts = [];
    for (let j = 0; j < acc.length; j += 4) {
      const n = acc[j];
      if (!n) continue;
      const rgb = { r: acc[j + 1] / n, g: acc[j + 2] / n, b: acc[j + 3] / n };
      pts.push({ n, rgb, ok: versOklab(rgb), c: 0 });
    }
    k = Math.min(k, pts.length);
    // graines : la plus présente, puis la plus « éloignée × présente »
    const centres = [];
    let premier = pts[0];
    for (const p of pts) if (p.n > premier.n) premier = p;
    centres.push({ ...premier.ok });
    const dmin = pts.map(p => ecart(p.ok, premier.ok) ** 2);
    while (centres.length < k) {
      let iMax = 0, vMax = -1;
      for (let i = 0; i < pts.length; i++) { const v = dmin[i] * Math.sqrt(pts[i].n); if (v > vMax) { vMax = v; iMax = i; } }
      if (vMax <= 0) break;
      const c = { ...pts[iMax].ok };
      centres.push(c);
      for (let i = 0; i < pts.length; i++) dmin[i] = Math.min(dmin[i], ecart(pts[i].ok, c) ** 2);
    }
    for (let tour = 0; tour < 24; tour++) {
      let change = false;
      for (const p of pts) {
        let best = 0, d = Infinity;
        for (let c = 0; c < centres.length; c++) { const e = ecart(p.ok, centres[c]); if (e < d) { d = e; best = c; } }
        if (best !== p.c) { p.c = best; change = true; }
      }
      const s = centres.map(() => ({ L: 0, a: 0, b: 0, n: 0 }));
      for (const p of pts) { const q = s[p.c]; q.L += p.ok.L * p.n; q.a += p.ok.a * p.n; q.b += p.ok.b * p.n; q.n += p.n; }
      s.forEach((q, c) => { if (q.n) centres[c] = { L: q.L / q.n, a: q.a / q.n, b: q.b / q.n }; });
      if (!change && tour > 0) break;
    }
    const groupes = centres.map(() => ({ n: 0, r: 0, g: 0, b: 0 }));
    for (const p of pts) { const q = groupes[p.c]; q.n += p.n; q.r += p.rgb.r * p.n; q.g += p.rgb.g * p.n; q.b += p.rgb.b * p.n; }
    const res = groupes.filter(q => q.n).map(q => {
      const rgb = { r: Math.round(q.r / q.n), g: Math.round(q.g / q.n), b: Math.round(q.b / q.n) };
      return { rgb, hex: hex(rgb), part: q.n / total, lch: versOklch(rgb) };
    });
    // fusionne les doublons après arrondi
    const vus = new Map();
    for (const e of res) { const d = vus.get(e.hex); if (d) d.part += e.part; else vus.set(e.hex, e); }
    const liste = [...vus.values()];
    if (ordre === 'teinte') {
      const gris = e => e.lch.C < 0.03;
      liste.sort((a, b) => (gris(a) - gris(b)) || (gris(a) ? b.lch.L - a.lch.L : a.lch.h - b.lch.h));
    } else if (ordre === 'luminosite') liste.sort((a, b) => b.lch.L - a.lch.L);
    else liste.sort((a, b) => b.part - a.part);
    return liste;
  }

  return {
    hex, depuisHex, normaliser, versHsl, versHsv, versCmjn, versLab, versOklab, versOklch, depuisOklch,
    binaire, contraste, niveau, texteLisible, nomProche, formats, lire, harmonies, extraire,
    HARMONIES, ORDRES, BLANC, NOIR,
  };
})();
