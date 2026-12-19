/* Moteur de traitement d'image — fonctions pures sur {width,height,data:Uint8ClampedArray RGBA}.
   Aucune dépendance au DOM : utilisable dans le navigateur et sous Node (tests). */
(function (root) {
'use strict';
const E = {};
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

E.make = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
E.clone = img => ({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) });
E.hasAlpha = img => { const d = img.data; for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return true; return false; };
E.hexToRgb = hex => { const h = hex.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };
E.rgbToHex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

/* ------------------------------------------------------------------ flous (box-blur ×3 ≈ gaussien, O(n)) */
function boxesForGauss(sigma, n) {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal); if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal), sizes = [];
  for (let i = 0; i < n; i++) sizes.push(i < m ? wl : wu);
  return sizes;
}
function boxLine(s, d, o, n, ps, r) {
  const inv = 1 / (r + r + 1), fv = s[o], lv = s[o + (n - 1) * ps];
  let val = (r + 1) * fv;
  for (let j = 0; j < r; j++) val += s[o + j * ps];
  let ti = o, li = o, ri = o + r * ps;
  for (let j = 0; j <= r; j++) { val += s[ri] - fv; ri += ps; d[ti] = val * inv; ti += ps; }
  for (let j = r + 1; j < n - r; j++) { val += s[ri] - s[li]; ri += ps; li += ps; d[ti] = val * inv; ti += ps; }
  for (let j = n - r; j < n; j++) { val += lv - s[li]; li += ps; d[ti] = val * inv; ti += ps; }
}
/** Flou gaussien d'un plan Float32 (retourne un nouveau plan). */
E.blurPlane = function (src, w, h, sigma) {
  let a = Float32Array.from(src);
  if (sigma < 0.3) return a;
  let b = new Float32Array(src.length);
  for (const size of boxesForGauss(sigma, 3)) {
    const r = (size - 1) >> 1;
    const rH = Math.min(r, (w - 1) >> 1), rV = Math.min(r, (h - 1) >> 1);
    for (let y = 0; y < h; y++) boxLine(a, b, y * w, w, 1, rH);
    for (let x = 0; x < w; x++) boxLine(b, a, x, h, w, rV);
  }
  return a;
};
/** Flou gaussien RGBA avec gestion correcte de l'alpha (pas de halo). */
E.gaussianBlur = function (img, sigma) {
  const { width: w, height: h } = img, n = w * h, s = img.data;
  const out = E.make(w, h), d = out.data;
  if (sigma < 0.3) { d.set(s); return out; }
  const plane = new Float32Array(n);
  if (!E.hasAlpha(img)) {
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < n; i++) plane[i] = s[i * 4 + c];
      const bl = E.blurPlane(plane, w, h, sigma);
      for (let i = 0; i < n; i++) d[i * 4 + c] = bl[i];
    }
    for (let i = 0; i < n; i++) d[i * 4 + 3] = 255;
    return out;
  }
  for (let i = 0; i < n; i++) plane[i] = s[i * 4 + 3];
  const ba = E.blurPlane(plane, w, h, sigma);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) plane[i] = (s[i * 4 + c] * s[i * 4 + 3]) / 255;
    const bl = E.blurPlane(plane, w, h, sigma);
    for (let i = 0; i < n; i++) d[i * 4 + c] = ba[i] > 0.01 ? (bl[i] * 255) / ba[i] : 0;
  }
  for (let i = 0; i < n; i++) d[i * 4 + 3] = ba[i];
  return out;
};
E.unsharp = function (img, { sigma = 1.5, amount = 100, threshold = 0 }) {
  const bl = E.gaussianBlur(img, sigma), out = E.clone(img), d = out.data, b = bl.data, k = amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = d[i + c] - b[i + c];
      if (Math.abs(diff) >= threshold) d[i + c] = d[i + c] + k * diff;
    }
  }
  return out;
};

/* ------------------------------------------------------------------ rééchantillonnage */
const FILTERS = {
  bilinear: { s: 1, f: x => { x = Math.abs(x); return x < 1 ? 1 - x : 0; } },
  bicubic: { s: 2, f: x => { x = Math.abs(x); if (x < 1) return 1.5 * x * x * x - 2.5 * x * x + 1; if (x < 2) return -0.5 * x * x * x + 2.5 * x * x - 4 * x + 2; return 0; } },
  lanczos: { s: 3, f: x => { x = Math.abs(x); if (x < 1e-8) return 1; if (x >= 3) return 0; const px = Math.PI * x; return (3 * Math.sin(px) * Math.sin(px / 3)) / (px * px); } },
};
function weightsFor(srcLen, dstLen, flt) {
  const scale = dstLen / srcLen, fs = Math.max(1, 1 / scale), sup = flt.s * fs, taps = Math.ceil(sup * 2) + 2;
  const start = new Int32Array(dstLen), cnt = new Int32Array(dstLen), w = new Float32Array(dstLen * taps);
  for (let i = 0; i < dstLen; i++) {
    const c = (i + 0.5) / scale - 0.5;
    const lo = Math.max(0, Math.ceil(c - sup)), hi = Math.min(srcLen - 1, Math.floor(c + sup));
    let sum = 0, k = 0;
    for (let j = lo; j <= hi && k < taps; j++, k++) { const v = flt.f((j - c) / fs); w[i * taps + k] = v; sum += v; }
    start[i] = lo; cnt[i] = k;
    if (Math.abs(sum) < 1e-9) { cnt[i] = 1; start[i] = clamp(Math.round(c), 0, srcLen - 1); w[i * taps] = 1; }
    else for (let q = 0; q < k; q++) w[i * taps + q] /= sum;
  }
  return { start, cnt, w, taps };
}
E.resize = function (img, nw, nh, method = 'lanczos') {
  nw = Math.max(1, Math.round(nw)); nh = Math.max(1, Math.round(nh));
  const sw = img.width, sh = img.height, s = img.data;
  const out = E.make(nw, nh), d = out.data;
  if (nw === sw && nh === sh) { d.set(s); return out; }
  if (method === 'nearest') {
    for (let y = 0; y < nh; y++) {
      const sy = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / nh));
      for (let x = 0; x < nw; x++) {
        const sx = Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / nw)), si = (sy * sw + sx) * 4, di = (y * nw + x) * 4;
        d[di] = s[si]; d[di + 1] = s[si + 1]; d[di + 2] = s[si + 2]; d[di + 3] = s[si + 3];
      }
    }
    return out;
  }
  const flt = FILTERS[method] || FILTERS.lanczos, hasA = E.hasAlpha(img);
  const wx = weightsFor(sw, nw, flt), wy = weightsFor(sh, nh, flt);
  const tmp = new Float32Array(nw * sh * 4);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < nw; x++) {
      const st = wx.start[x], cn = wx.cnt[x], wo = x * wx.taps;
      let R = 0, G = 0, B = 0, A = 0;
      for (let k = 0; k < cn; k++) {
        const idx = (y * sw + st + k) * 4, wg = wx.w[wo + k], al = hasA ? s[idx + 3] / 255 : 1;
        R += wg * s[idx] * al; G += wg * s[idx + 1] * al; B += wg * s[idx + 2] * al; A += wg * al;
      }
      const o = (y * nw + x) * 4; tmp[o] = R; tmp[o + 1] = G; tmp[o + 2] = B; tmp[o + 3] = A;
    }
  }
  for (let y = 0; y < nh; y++) {
    const st = wy.start[y], cn = wy.cnt[y], wo = y * wy.taps;
    for (let x = 0; x < nw; x++) {
      let R = 0, G = 0, B = 0, A = 0;
      for (let k = 0; k < cn; k++) {
        const idx = ((st + k) * nw + x) * 4, wg = wy.w[wo + k];
        R += wg * tmp[idx]; G += wg * tmp[idx + 1]; B += wg * tmp[idx + 2]; A += wg * tmp[idx + 3];
      }
      const o = (y * nw + x) * 4;
      if (hasA) {
        if (A > 1e-6) { d[o] = R / A; d[o + 1] = G / A; d[o + 2] = B / A; }
        d[o + 3] = A * 255;
      } else { d[o] = R; d[o + 1] = G; d[o + 2] = B; d[o + 3] = 255; }
    }
  }
  return out;
};

/* ------------------------------------------------------------------ géométrie */
E.crop = function (img, x, y, w, h) {
  x = clamp(Math.round(x), 0, img.width - 1); y = clamp(Math.round(y), 0, img.height - 1);
  w = clamp(Math.round(w), 1, img.width - x); h = clamp(Math.round(h), 1, img.height - y);
  const out = E.make(w, h);
  for (let j = 0; j < h; j++) out.data.set(img.data.subarray(((y + j) * img.width + x) * 4, ((y + j) * img.width + x + w) * 4), j * w * 4);
  return out;
};
E.flip = function (img, horizontal, vertical) {
  const { width: w, height: h } = img, out = E.make(w, h), s = img.data, d = out.data;
  for (let y = 0; y < h; y++) {
    const sy = vertical ? h - 1 - y : y;
    for (let x = 0; x < w; x++) {
      const sx = horizontal ? w - 1 - x : x, si = (sy * w + sx) * 4, di = (y * w + x) * 4;
      d[di] = s[si]; d[di + 1] = s[si + 1]; d[di + 2] = s[si + 2]; d[di + 3] = s[si + 3];
    }
  }
  return out;
};
E.rotate90 = function (img, quarter) { // quarter: 1 = 90° horaire, 2 = 180°, 3 = 270°
  quarter = ((quarter % 4) + 4) % 4;
  if (quarter === 0) return E.clone(img);
  const { width: w, height: h } = img, s = img.data;
  const out = quarter === 2 ? E.make(w, h) : E.make(h, w), d = out.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let nx, ny, nW;
    if (quarter === 1) { nx = h - 1 - y; ny = x; nW = h; }
    else if (quarter === 2) { nx = w - 1 - x; ny = h - 1 - y; nW = w; }
    else { nx = y; ny = w - 1 - x; nW = h; }
    const si = (y * w + x) * 4, di = (ny * nW + nx) * 4;
    d[di] = s[si]; d[di + 1] = s[si + 1]; d[di + 2] = s[si + 2]; d[di + 3] = s[si + 3];
  }
  return out;
};
/** Rotation d'un angle quelconque (degrés, sens horaire), interpolation bicubique, alpha pré-multiplié. */
E.rotate = function (img, deg, expand = true) {
  deg = ((deg % 360) + 360) % 360;
  if (deg % 90 === 0) return E.rotate90(img, deg / 90);
  const rad = (deg * Math.PI) / 180, cs = Math.cos(rad), sn = Math.sin(rad);
  const w = img.width, h = img.height, s = img.data;
  const nw = expand ? Math.ceil(Math.abs(w * cs) + Math.abs(h * sn) - 1e-6) : w;
  const nh = expand ? Math.ceil(Math.abs(w * sn) + Math.abs(h * cs) - 1e-6) : h;
  const out = E.make(nw, nh), d = out.data;
  const cx = w / 2, cy = h / 2, ncx = nw / 2, ncy = nh / 2;
  const wx = new Float32Array(4), wy = new Float32Array(4);
  const cub = (t, o) => {
    o[0] = -0.5 * t * t * t + t * t - 0.5 * t; o[1] = 1.5 * t * t * t - 2.5 * t * t + 1;
    o[2] = -1.5 * t * t * t + 2 * t * t + 0.5 * t; o[3] = 0.5 * t * t * t - 0.5 * t * t;
  };
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
    const dx = x + 0.5 - ncx, dy = y + 0.5 - ncy;
    const sx = cs * dx + sn * dy + cx - 0.5, sy = -sn * dx + cs * dy + cy - 0.5;
    if (sx < -1 || sy < -1 || sx > w || sy > h) continue;
    const x0 = Math.floor(sx), y0 = Math.floor(sy);
    cub(sx - x0, wx); cub(sy - y0, wy);
    let R = 0, G = 0, B = 0, A = 0;
    for (let j = 0; j < 4; j++) {
      const yy = y0 - 1 + j; if (yy < 0 || yy >= h) continue;
      for (let i = 0; i < 4; i++) {
        const xx = x0 - 1 + i; if (xx < 0 || xx >= w) continue;
        const wg = wx[i] * wy[j], si = (yy * w + xx) * 4, al = s[si + 3] / 255;
        R += wg * s[si] * al; G += wg * s[si + 1] * al; B += wg * s[si + 2] * al; A += wg * al;
      }
    }
    const o = (y * nw + x) * 4;
    A = clamp(A, 0, 1);
    if (A > 1e-4) { d[o] = R / A; d[o + 1] = G / A; d[o + 2] = B / A; d[o + 3] = A * 255; }
  }
  return out;
};
E.trim = function (img, threshold = 1, margin = 0) {
  const { width: w, height: h, data: d } = img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] >= threshold) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return E.clone(img);
  x0 = Math.max(0, x0 - margin); y0 = Math.max(0, y0 - margin);
  x1 = Math.min(w - 1, x1 + margin); y1 = Math.min(h - 1, y1 + margin);
  return E.crop(img, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
};
/** Agrandit la toile (marges en px), centre ou ancre, remplie de `fill` ([r,g,b,a]). */
E.expandCanvas = function (img, top, right, bottom, left, fill = [0, 0, 0, 0]) {
  const nw = Math.max(1, img.width + left + right), nh = Math.max(1, img.height + top + bottom);
  const out = E.make(nw, nh), d = out.data;
  if (fill[3] > 0) for (let i = 0; i < d.length; i += 4) { d[i] = fill[0]; d[i + 1] = fill[1]; d[i + 2] = fill[2]; d[i + 3] = fill[3]; }
  for (let y = 0; y < img.height; y++) {
    const ny = y + top; if (ny < 0 || ny >= nh) continue;
    for (let x = 0; x < img.width; x++) {
      const nx = x + left; if (nx < 0 || nx >= nw) continue;
      const si = (y * img.width + x) * 4, di = (ny * nw + nx) * 4;
      d[di] = img.data[si]; d[di + 1] = img.data[si + 1]; d[di + 2] = img.data[si + 2]; d[di + 3] = img.data[si + 3];
    }
  }
  return out;
};

/* ------------------------------------------------------------------ composition */
E.over = function (base, top, ox, oy) {
  const bw = base.width, bh = base.height, b = base.data, t = top.data;
  for (let y = 0; y < top.height; y++) {
    const by = y + oy; if (by < 0 || by >= bh) continue;
    for (let x = 0; x < top.width; x++) {
      const bx = x + ox; if (bx < 0 || bx >= bw) continue;
      const ti = (y * top.width + x) * 4, bi = (by * bw + bx) * 4;
      const ta = t[ti + 3] / 255; if (ta === 0) continue;
      const ba = b[bi + 3] / 255, oa = ta + ba * (1 - ta);
      const k = ba * (1 - ta);
      b[bi] = (t[ti] * ta + b[bi] * k) / oa; b[bi + 1] = (t[ti + 1] * ta + b[bi + 1] * k) / oa; b[bi + 2] = (t[ti + 2] * ta + b[bi + 2] * k) / oa;
      b[bi + 3] = oa * 255;
    }
  }
  return base;
};
/** Place l'image sur un fond uni / dégradé, avec marge (%) et ratio de toile optionnel. */
E.background = function (img, o) {
  const { type = 'solid', c1 = '#ffffff', c2 = '#cccccc', angle = 0, padding = 0, ratio = 0 } = o;
  const pad = Math.round((Math.max(img.width, img.height) * padding) / 100);
  let nw = img.width + 2 * pad, nh = img.height + 2 * pad;
  if (ratio > 0) { if (nw / nh < ratio) nw = Math.round(nh * ratio); else nh = Math.round(nw / ratio); }
  const out = E.make(nw, nh), d = out.data, a = E.hexToRgb(c1), b = E.hexToRgb(c2);
  const rad = (angle * Math.PI) / 180, dx = Math.sin(rad), dy = -Math.cos(rad);
  const half = (Math.abs(dx) * nw + Math.abs(dy) * nh) / 2, maxR = Math.hypot(nw, nh) / 2;
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
    let t = 0;
    if (type === 'linear') t = ((x + 0.5 - nw / 2) * dx + (y + 0.5 - nh / 2) * dy) / (2 * half) + 0.5;
    else if (type === 'radial') t = Math.hypot(x + 0.5 - nw / 2, y + 0.5 - nh / 2) / maxR;
    t = clamp(t, 0, 1);
    const i = (y * nw + x) * 4;
    d[i] = a[0] + (b[0] - a[0]) * t; d[i + 1] = a[1] + (b[1] - a[1]) * t; d[i + 2] = a[2] + (b[2] - a[2]) * t; d[i + 3] = 255;
  }
  return E.over(out, img, Math.round((nw - img.width) / 2), Math.round((nh - img.height) / 2));
};
E.dropShadow = function (img, { dx = 0, dy = 12, blur = 16, spread = 0, color = '#000000', opacity = 50 }) {
  const m = Math.ceil(blur * 2 + spread + Math.max(Math.abs(dx), Math.abs(dy)));
  const out = E.expandCanvas(img, m, m, m, m), { width: w, height: h } = out, n = w * h;
  let a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = out.data[i * 4 + 3];
  if (spread > 0) {
    const mask = new Uint8Array(n); for (let i = 0; i < n; i++) mask[i] = a[i] >= 128 ? 1 : 0;
    const dist = E.edt(mask, w, h);
    for (let i = 0; i < n; i++) a[i] = Math.max(a[i], clamp(spread + 0.5 - Math.sqrt(dist[i]), 0, 1) * 255);
  }
  const sh = new Float32Array(n);
  for (let y = 0; y < h; y++) { const sy = y - dy; if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < w; x++) { const sx = x - dx; if (sx >= 0 && sx < w) sh[y * w + x] = a[sy * w + sx]; } }
  const bl = E.blurPlane(sh, w, h, blur / 2), col = E.hexToRgb(color), layer = E.make(w, h), ld = layer.data, k = opacity / 100;
  for (let i = 0; i < n; i++) { ld[i * 4] = col[0]; ld[i * 4 + 1] = col[1]; ld[i * 4 + 2] = col[2]; ld[i * 4 + 3] = bl[i] * k; }
  return E.over(layer, out, 0, 0);
};
E.outline = function (img, { width = 8, color = '#ffffff', inside = false }) {
  const m = inside ? 0 : Math.ceil(width) + 2;
  const src = inside ? img : E.expandCanvas(img, m, m, m, m), { width: w, height: h } = src, n = w * h;
  const mask = new Uint8Array(n); for (let i = 0; i < n; i++) mask[i] = src.data[i * 4 + 3] >= 128 ? 1 : 0;
  const dist = E.edt(mask, w, h), col = E.hexToRgb(color), layer = E.make(w, h), ld = layer.data;
  for (let i = 0; i < n; i++) {
    const cov = clamp(width + 0.5 - Math.sqrt(dist[i]), 0, 1);
    ld[i * 4] = col[0]; ld[i * 4 + 1] = col[1]; ld[i * 4 + 2] = col[2]; ld[i * 4 + 3] = cov * 255;
  }
  return E.over(layer, src, 0, 0);
};
E.roundCorners = function (img, radius) {
  const { width: w, height: h } = img, out = E.clone(img), d = out.data;
  const r = clamp(radius, 0, Math.min(w, h) / 2);
  if (r <= 0) return out;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + 0.5, py = y + 0.5;
    const cx = px < r ? r : px > w - r ? w - r : px, cy = py < r ? r : py > h - r ? h - r : py;
    if (cx === px && cy === py) continue;
    const cov = clamp(r - Math.hypot(px - cx, py - cy) + 0.5, 0, 1);
    d[(y * w + x) * 4 + 3] *= cov;
  }
  return out;
};

/* ------------------------------------------------------------------ couleurs */
E.adjust = function (img, p) {
  const out = E.clone(img), d = out.data, n = d.length;
  const ev = Math.pow(2, p.exposure || 0), br = (p.brightness || 0) / 100, ct = (p.contrast || 0) / 100;
  const sh = (p.shadows || 0) / 100, hi = (p.highlights || 0) / 100, gm = p.gamma || 1, sat = (p.saturation || 0) / 100;
  const vib = (p.vibrance || 0) / 100, hue = ((p.hue || 0) * Math.PI) / 180, temp = (p.temperature || 0) / 100, tint = (p.tint || 0) / 100;
  const cf = Math.pow(2, ct * 1.5), invg = 1 / gm, cA = Math.cos(hue), sA = Math.sin(hue);
  const m = [0.213 + cA * 0.787 - sA * 0.213, 0.715 - cA * 0.715 - sA * 0.715, 0.072 - cA * 0.072 + sA * 0.928,
    0.213 - cA * 0.213 + sA * 0.143, 0.715 + cA * 0.285 + sA * 0.14, 0.072 - cA * 0.072 - sA * 0.283,
    0.213 - cA * 0.213 - sA * 0.787, 0.715 - cA * 0.715 + sA * 0.715, 0.072 + cA * 0.928 + sA * 0.072];
  for (let i = 0; i < n; i += 4) {
    if (d[i + 3] === 0) continue;
    let r = (d[i] / 255) * ev, g = (d[i + 1] / 255) * ev, b = (d[i + 2] / 255) * ev;
    if (temp || tint) { r *= 1 + 0.25 * temp; b *= 1 - 0.25 * temp; g *= 1 - 0.2 * tint; }
    if (br) { r += br * 0.4; g += br * 0.4; b += br * 0.4; }
    if (ct) { r = (r - 0.5) * cf + 0.5; g = (g - 0.5) * cf + 0.5; b = (b - 0.5) * cf + 0.5; }
    r = clamp(r, 0, 1); g = clamp(g, 0, 1); b = clamp(b, 0, 1);
    if (sh || hi) {
      const L = lum(r, g, b), k = sh * (1 - L) * (1 - L) * 0.4 + hi * L * L * 0.4;
      r = clamp(r + k, 0, 1); g = clamp(g + k, 0, 1); b = clamp(b + k, 0, 1);
    }
    if (gm !== 1) { r = Math.pow(r, invg); g = Math.pow(g, invg); b = Math.pow(b, invg); }
    if (hue) {
      const r2 = m[0] * r + m[1] * g + m[2] * b, g2 = m[3] * r + m[4] * g + m[5] * b, b2 = m[6] * r + m[7] * g + m[8] * b;
      r = clamp(r2, 0, 1); g = clamp(g2, 0, 1); b = clamp(b2, 0, 1);
    }
    if (sat || vib) {
      const L = lum(r, g, b); let f = 1 + sat;
      if (vib) f *= 1 + vib * (1 - (Math.max(r, g, b) - Math.min(r, g, b)));
      r = L + (r - L) * f; g = L + (g - L) * f; b = L + (b - L) * f;
    }
    d[i] = r * 255; d[i + 1] = g * 255; d[i + 2] = b * 255;
  }
  return out;
};
E.applyLUT = function (img, lr, lg, lb) {
  const out = E.clone(img), d = out.data;
  for (let i = 0; i < d.length; i += 4) { d[i] = lr[d[i]]; d[i + 1] = lg[d[i + 1]]; d[i + 2] = lb[d[i + 2]]; }
  return out;
};
E.levels = function (img, { inBlack = 0, inWhite = 255, gamma = 1, outBlack = 0, outWhite = 255 }) {
  const lut = new Uint8ClampedArray(256), span = Math.max(1, inWhite - inBlack);
  for (let i = 0; i < 256; i++) lut[i] = outBlack + Math.pow(clamp((i - inBlack) / span, 0, 1), 1 / gamma) * (outWhite - outBlack);
  return E.applyLUT(img, lut, lut, lut);
};
E.histogram = function (img) {
  const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), l = new Uint32Array(256), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    r[d[i]]++; g[d[i + 1]]++; b[d[i + 2]]++; l[Math.round(lum(d[i], d[i + 1], d[i + 2]))]++;
  }
  return { r, g, b, l };
};
E.autoFix = function (img, { levels = true, clip = 0.5, linked = false, whiteBalance = false, equalize = 0 }) {
  let cur = img;
  if (whiteBalance) {
    let sr = 0, sg = 0, sb = 0, c = 0; const d = cur.data;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 8) { sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; c++; }
    if (c) {
      const mr = sr / c, mg = sg / c, mb = sb / c, avg = (mr + mg + mb) / 3;
      const mk = m => { const l = new Uint8ClampedArray(256); const k = avg / Math.max(1, m); for (let i = 0; i < 256; i++) l[i] = i * k; return l; };
      cur = E.applyLUT(cur, mk(mr), mk(mg), mk(mb));
    }
  }
  if (levels) {
    const hs = E.histogram(cur), total = hs.l.reduce((a, b) => a + b, 0), cut = (total * clip) / 100;
    const range = hist => {
      let lo = 0, acc = 0; while (lo < 254 && acc + hist[lo] < cut) acc += hist[lo++];
      let hi = 255; acc = 0; while (hi > 1 && acc + hist[hi] < cut) acc += hist[hi--];
      return [lo, Math.max(hi, lo + 1)];
    };
    const mk = ([lo, hi]) => { const l = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) l[i] = ((i - lo) / (hi - lo)) * 255; return l; };
    if (linked) { const l = mk(range(hs.l)); cur = E.applyLUT(cur, l, l, l); }
    else cur = E.applyLUT(cur, mk(range(hs.r)), mk(range(hs.g)), mk(range(hs.b)));
  }
  if (equalize > 0) {
    const hs = E.histogram(cur).l, total = hs.reduce((a, b) => a + b, 0) || 1, cdf = new Float32Array(256);
    let acc = 0; for (let i = 0; i < 256; i++) { acc += hs[i]; cdf[i] = (acc / total) * 255; }
    const out = E.clone(cur), d = out.data, k = equalize / 100;
    for (let i = 0; i < d.length; i += 4) {
      const L = lum(d[i], d[i + 1], d[i + 2]), t = L + (cdf[Math.round(L)] - L) * k, f = L > 0.5 ? t / L : 1;
      if (L > 0.5) { d[i] *= f; d[i + 1] *= f; d[i + 2] *= f; } else { const add = t - L; d[i] += add; d[i + 1] += add; d[i + 2] += add; }
    }
    cur = out;
  }
  return cur === img ? E.clone(img) : cur;
};
E.mono = function (img, { mode = 'gray', c1 = '#1b2a49', c2 = '#f5d7a1', amount = 100 }) {
  const out = E.clone(img), d = out.data, k = amount / 100, a = E.hexToRgb(c1), b = E.hexToRgb(c2);
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], bl = d[i + 2], L = lum(r, g, bl);
    let nr, ng, nb;
    if (mode === 'sepia') { nr = 0.393 * r + 0.769 * g + 0.189 * bl; ng = 0.349 * r + 0.686 * g + 0.168 * bl; nb = 0.272 * r + 0.534 * g + 0.131 * bl; }
    else if (mode === 'duotone') { const t = L / 255; nr = a[0] + (b[0] - a[0]) * t; ng = a[1] + (b[1] - a[1]) * t; nb = a[2] + (b[2] - a[2]) * t; }
    else { nr = ng = nb = L; }
    d[i] = r + (nr - r) * k; d[i + 1] = g + (ng - g) * k; d[i + 2] = bl + (nb - bl) * k;
  }
  return out;
};
E.posterize = function (img, { mode = 'posterize', levels = 4, threshold = 128 }) {
  const out = E.clone(img), d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    if (mode === 'invert') { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; }
    else if (mode === 'threshold') { const v = lum(d[i], d[i + 1], d[i + 2]) >= threshold ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = v; }
    else { const s = 255 / (levels - 1); d[i] = Math.round(d[i] / s) * s; d[i + 1] = Math.round(d[i + 1] / s) * s; d[i + 2] = Math.round(d[i + 2] / s) * s; }
  }
  return out;
};
E.palette = function (img, k = 6) {
  const d = img.data, step = Math.max(1, Math.floor((img.width * img.height) / 30000)), pts = [];
  for (let p = 0; p < img.width * img.height; p += step) if (d[p * 4 + 3] >= 128) pts.push([d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]);
  if (!pts.length) return [];
  const km = E.kmeans(pts, k, 14);
  return km.centers.map((c, i) => ({ color: c.map(Math.round), share: km.counts[i] / pts.length }))
    .filter(x => x.share > 0).sort((a, b) => b.share - a.share);
};

/* ------------------------------------------------------------------ détails / effets */
E.convolve3 = function (img, kernel, divisor = 1, bias = 0) {
  const { width: w, height: h } = img, s = img.data, out = E.clone(img), d = out.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = -1; j <= 1; j++) {
      const yy = clamp(y + j, 0, h - 1);
      for (let i = -1; i <= 1; i++) {
        const xx = clamp(x + i, 0, w - 1), k = kernel[(j + 1) * 3 + i + 1], si = (yy * w + xx) * 4;
        r += s[si] * k; g += s[si + 1] * k; b += s[si + 2] * k;
      }
    }
    const o = (y * w + x) * 4; d[o] = r / divisor + bias; d[o + 1] = g / divisor + bias; d[o + 2] = b / divisor + bias;
  }
  return out;
};
E.edges = function (img, { invert = false, strength = 100 }) {
  const { width: w, height: h } = img, s = img.data, out = E.clone(img), d = out.data, L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = lum(s[i * 4], s[i * 4 + 1], s[i * 4 + 2]);
  const at = (x, y) => L[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)], k = strength / 100;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1) + at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
    const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
    let v = Math.min(255, Math.hypot(gx, gy) * k); if (invert) v = 255 - v;
    const o = (y * w + x) * 4; d[o] = d[o + 1] = d[o + 2] = v;
  }
  return out;
};
E.bilateral = function (img, { radius = 3, sigmaS = 3, sigmaR = 30 }) {
  const { width: w, height: h } = img, s = img.data, out = E.clone(img), d = out.data;
  const R = Math.max(1, Math.round(radius)), size = 2 * R + 1, ws = new Float32Array(size * size);
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) ws[(j + R) * size + i + R] = Math.exp(-(i * i + j * j) / (2 * sigmaS * sigmaS));
  const wr = new Float32Array(766); for (let i = 0; i < 766; i++) wr[i] = Math.exp(-((i / 3) * (i / 3)) / (2 * sigmaR * sigmaR));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, r0 = s[o], g0 = s[o + 1], b0 = s[o + 2];
    let sr = 0, sg = 0, sb = 0, sw = 0;
    for (let j = -R; j <= R; j++) {
      const yy = clamp(y + j, 0, h - 1);
      for (let i = -R; i <= R; i++) {
        const si = (yy * w + clamp(x + i, 0, w - 1)) * 4, r = s[si], g = s[si + 1], b = s[si + 2];
        const wg = ws[(j + R) * size + i + R] * wr[Math.abs(r - r0) + Math.abs(g - g0) + Math.abs(b - b0)];
        sr += r * wg; sg += g * wg; sb += b * wg; sw += wg;
      }
    }
    d[o] = sr / sw; d[o + 1] = sg / sw; d[o + 2] = sb / sw;
  }
  return out;
};
E.median = function (img, radius = 1) {
  const { width: w, height: h } = img, s = img.data, out = E.clone(img), d = out.data, R = Math.max(1, Math.min(2, radius | 0));
  const win = new Uint8Array((2 * R + 1) * (2 * R + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let n = 0;
    for (let j = -R; j <= R; j++) { const yy = clamp(y + j, 0, h - 1);
      for (let i = -R; i <= R; i++) { const v = s[(yy * w + clamp(x + i, 0, w - 1)) * 4 + c]; let q = n++; while (q > 0 && win[q - 1] > v) { win[q] = win[q - 1]; q--; } win[q] = v; } }
    d[(y * w + x) * 4 + c] = win[n >> 1];
  }
  return out;
};
E.pixelate = function (img, size) {
  size = Math.max(1, Math.round(size));
  const { width: w, height: h } = img, s = img.data, out = E.clone(img), d = out.data;
  for (let by = 0; by < h; by += size) for (let bx = 0; bx < w; bx += size) {
    let r = 0, g = 0, b = 0, a = 0, c = 0;
    const ye = Math.min(h, by + size), xe = Math.min(w, bx + size);
    for (let y = by; y < ye; y++) for (let x = bx; x < xe; x++) { const i = (y * w + x) * 4, al = s[i + 3]; r += s[i] * al; g += s[i + 1] * al; b += s[i + 2] * al; a += al; c++; }
    const rr = a ? r / a : 0, gg = a ? g / a : 0, bb = a ? b / a : 0, aa = a / c;
    for (let y = by; y < ye; y++) for (let x = bx; x < xe; x++) { const i = (y * w + x) * 4; d[i] = rr; d[i + 1] = gg; d[i + 2] = bb; d[i + 3] = aa; }
  }
  return out;
};
E.vignette = function (img, { amount = 50, size = 60, softness = 60 }) {
  const { width: w, height: h } = img, out = E.clone(img), d = out.data, k = amount / 100;
  const r0 = size / 100, r1 = r0 + Math.max(0.01, softness / 100), cx = w / 2, cy = h / 2, maxD = Math.hypot(cx, cy);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = clamp((Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / maxD - r0) / (r1 - r0), 0, 1), f = 1 - k * t * t * (3 - 2 * t), i = (y * w + x) * 4;
    d[i] *= f; d[i + 1] *= f; d[i + 2] *= f;
  }
  return out;
};
E.grain = function (img, { amount = 20, mono = true, seed = 1234 }) {
  const out = E.clone(img), d = out.data; let st = seed >>> 0;
  const rnd = () => { st = (Math.imul(st, 1664525) + 1013904223) >>> 0; return st / 4294967296; };
  const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7;
  for (let i = 0; i < d.length; i += 4) {
    if (mono) { const n = gauss() * amount; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    else { d[i] += gauss() * amount; d[i + 1] += gauss() * amount; d[i + 2] += gauss() * amount; }
  }
  return out;
};

/* ------------------------------------------------------------------ k-means, distance euclidienne */
E.kmeans = function (pts, k, iters = 12) {
  k = Math.min(k, pts.length);
  const centers = [pts[Math.floor(pts.length / 2)].slice()];
  while (centers.length < k) { // farthest-point init
    let best = -1, bd = -1;
    for (let i = 0; i < pts.length; i += Math.max(1, (pts.length / 2000) | 0)) {
      let md = Infinity; for (const c of centers) { const dd = (pts[i][0] - c[0]) ** 2 + (pts[i][1] - c[1]) ** 2 + (pts[i][2] - c[2]) ** 2; if (dd < md) md = dd; }
      if (md > bd) { bd = md; best = i; }
    }
    centers.push(pts[best].slice());
  }
  const counts = new Array(k).fill(0);
  for (let it = 0; it < iters; it++) {
    const sum = centers.map(() => [0, 0, 0]); counts.fill(0);
    for (const p of pts) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < k; c++) { const dd = (p[0] - centers[c][0]) ** 2 + (p[1] - centers[c][1]) ** 2 + (p[2] - centers[c][2]) ** 2; if (dd < bd) { bd = dd; bi = c; } }
      sum[bi][0] += p[0]; sum[bi][1] += p[1]; sum[bi][2] += p[2]; counts[bi]++;
    }
    for (let c = 0; c < k; c++) if (counts[c]) centers[c] = [sum[c][0] / counts[c], sum[c][1] / counts[c], sum[c][2] / counts[c]];
  }
  return { centers, counts };
};

/* ------------------------------------------------------------------ distance transform exacte (Felzenszwalb) */
function edt1d(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) { const p = v[k]; s = (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p); if (s <= z[k]) k--; else break; }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const dq = q - v[k]; d[q] = dq * dq + f[v[k]]; }
}
/** feat[i]=1 pour les pixels "source". Retourne la distance² au pixel source le plus proche. */
E.edt = function (feat, w, h) {
  const INF = 1e9, out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = feat[i] ? 0 : INF;
  const m = Math.max(w, h), f = new Float64Array(m), d = new Float64Array(m), v = new Int32Array(m), z = new Float64Array(m + 1);
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = out[y * w + x]; edt1d(f, h, d, v, z); for (let y = 0; y < h; y++) out[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = out[y * w + x]; edt1d(f, w, d, v, z); for (let x = 0; x < w; x++) out[y * w + x] = d[x]; }
  return out;
};

/* ------------------------------------------------------------------ SUPPRESSION D'ARRIÈRE-PLAN
   Principe "sans perte" : on ne touche JAMAIS aux pixels conservés (RGB identique à l'original,
   même résolution). On calcule uniquement un canal alpha. Seuls les pixels de bordure
   semi-transparents sont "décontaminés" (retrait de la couleur de fond mélangée). */
function colorDist(r1, g1, b1, r2, g2, b2) { // "redmean", échelle 0..255
  const rm = (r1 + r2) * 0.5, dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db) / 3;
}
E.colorDist = colorDist;

/** Estime la/les couleur(s) de fond depuis le pourtour de l'image (k-means), ou depuis des couleurs choisies. */
E.bgModel = function (img, { k = 2, keyColors = null } = {}) {
  const { width: w, height: h, data: d } = img;
  let centers;
  if (keyColors && keyColors.length) centers = keyColors.map(c => c.slice());
  else {
    const band = Math.max(1, Math.min(3, Math.floor(Math.min(w, h) / 20))), pts = [];
    const stride = Math.max(1, Math.floor((2 * (w + h) * band) / 20000));
    let n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (x >= band && x < w - band && y >= band && y < h - band) { x = Math.max(x, w - band - 1); continue; }
      if (n++ % stride) continue;
      const i = (y * w + x) * 4; if (d[i + 3] < 128) continue;
      pts.push([d[i], d[i + 1], d[i + 2]]);
    }
    if (!pts.length) pts.push([255, 255, 255]);
    const km = E.kmeans(pts, Math.max(1, k), 12), total = pts.length;
    centers = km.centers.filter((c, i) => km.counts[i] / total >= 0.04);
    if (!centers.length) centers = [km.centers[0]];
  }
  return { centers };
};
/** Distance de chaque pixel au fond le plus proche (mise en cache côté UI). */
E.bgDistances = function (img, model) {
  const n = img.width * img.height, d = img.data, dist = new Float32Array(n), idx = new Uint8Array(n), C = model.centers;
  for (let i = 0; i < n; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    let bd = 1e9, bi = 0;
    for (let c = 0; c < C.length; c++) { const dd = colorDist(r, g, b, C[c][0], C[c][1], C[c][2]); if (dd < bd) { bd = dd; bi = c; } }
    dist[i] = bd; idx[i] = bi;
  }
  return { dist, idx };
};
function labelComponents(mask, w, h) {
  const n = w * h, lab = new Int32Array(n), stack = new Int32Array(n), sizes = [0], border = [false];
  let cnt = 0;
  for (let s = 0; s < n; s++) {
    if (!mask[s] || lab[s]) continue;
    cnt++; let sp = 0, size = 0, tb = false; stack[sp++] = s; lab[s] = cnt;
    while (sp) {
      const p = stack[--sp]; size++;
      const x = p % w, y = (p / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) tb = true;
      if (x > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = cnt; stack[sp++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = cnt; stack[sp++] = p + 1; }
      if (y > 0 && mask[p - w] && !lab[p - w]) { lab[p - w] = cnt; stack[sp++] = p - w; }
      if (y < h - 1 && mask[p + w] && !lab[p + w]) { lab[p + w] = cnt; stack[sp++] = p + w; }
    }
    sizes.push(size); border.push(tb);
  }
  return { lab, sizes, border, count: cnt };
}
/** Alpha brut à partir des distances : rampe lisse entre tol et tol+soft. */
E.bgRawAlpha = function (w, h, dist, { tol = 30, soft = 12, contiguous = true }) {
  const n = w * h, t0 = tol, t1 = tol + Math.max(0.5, soft), a0 = new Uint8ClampedArray(n).fill(255), reach = new Uint8Array(n);
  if (contiguous) {
    const stack = new Int32Array(n); let sp = 0;
    const seed = p => { if (!reach[p] && dist[p] < t1) { reach[p] = 1; stack[sp++] = p; } };
    for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p / w) | 0;
      if (x > 0) seed(p - 1); if (x < w - 1) seed(p + 1); if (y > 0) seed(p - w); if (y < h - 1) seed(p + w);
    }
  } else for (let i = 0; i < n; i++) reach[i] = dist[i] < t1 ? 1 : 0;
  for (let i = 0; i < n; i++) {
    if (!reach[i]) continue;
    const dd = dist[i];
    if (dd <= t0) a0[i] = 0;
    else { const s = (dd - t0) / (t1 - t0); a0[i] = s * s * (3 - 2 * s) * 255; }
  }
  return a0;
};
/** Nettoyage du masque : îlots, trous, érosion/dilatation (px, subpixel), adoucissement. */
E.refineAlpha = function (a0, w, h, { islands = 0, fillHoles = 0, shift = 0, feather = 0 } = {}) {
  const n = w * h; let a = new Uint8ClampedArray(a0);
  if (islands > 0) {
    const m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = a[i] >= 128 ? 1 : 0;
    const L = labelComponents(m, w, h); let max = 0; for (const s of L.sizes) if (s > max) max = s;
    const thr = (max * islands) / 100, kill = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (m[i] && L.sizes[L.lab[i]] < thr) { kill[i] = 1; a[i] = 0; }
    for (let pass = 0; pass < 2; pass++) { // supprime aussi la frange semi-transparente autour
      const nx = new Uint8Array(kill);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = y * w + x;
        if (!kill[p]) continue;
        if (x > 0) nx[p - 1] = 1; if (x < w - 1) nx[p + 1] = 1; if (y > 0) nx[p - w] = 1; if (y < h - 1) nx[p + w] = 1; }
      kill.set(nx);
    }
    for (let i = 0; i < n; i++) if (kill[i] && !m[i]) a[i] = 0;
  }
  if (fillHoles > 0) {
    const m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = a[i] < 128 ? 1 : 0;
    const L = labelComponents(m, w, h);
    for (let i = 0; i < n; i++) if (m[i]) { const l = L.lab[i]; if (!L.border[l] && L.sizes[l] <= fillHoles) a[i] = 255; }
  }
  if (shift) {
    const m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = a[i] >= 128 ? 1 : 0;
    if (shift > 0) {
      const dd = E.edt(m, w, h);
      for (let i = 0; i < n; i++) if (!m[i]) { const cov = clamp(shift + 0.5 - Math.sqrt(dd[i]), 0, 1) * 255; if (cov > a[i]) a[i] = cov; }
    } else {
      for (let i = 0; i < n; i++) m[i] ^= 1; // sources = pixels hors masque
      const dd = E.edt(m, w, h);
      for (let i = 0; i < n; i++) { const cov = clamp(Math.sqrt(dd[i]) + shift + 0.5, 0, 1) * 255; if (cov < a[i]) a[i] = cov; }
    }
  }
  if (feather > 0) {
    const pl = new Float32Array(n); for (let i = 0; i < n; i++) pl[i] = a[i];
    const bl = E.blurPlane(pl, w, h, feather); for (let i = 0; i < n; i++) a[i] = bl[i];
  }
  return a;
};
/** Applique l'alpha. Les pixels totalement opaques gardent EXACTEMENT leur RGB d'origine.
 *  Couleur du fond derrière chaque pixel : celle du modèle de couleurs (model/idx), ou bgPix (E.estimateBackground). */
E.bgRender = function (img, model, idx, a0, alpha, { defringe = 100 } = {}, bgPix = null) {
  const n = img.width * img.height, s = img.data, out = E.make(img.width, img.height), d = out.data, C = model && model.centers, k = defringe / 100;
  let kept = 0, partial = 0, removed = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4; let r = s[o], g = s[o + 1], b = s[o + 2];
    const raw = a0[i];
    if (k > 0 && raw > 0 && raw < 255) { // décontamination : C = αF + (1-α)B  =>  F = (C-(1-α)B)/α
      const al = Math.max(raw / 255, 0.04);
      let B0, B1, B2, corriger = true;
      if (bgPix) {
        const j = (Math.min(bgPix.sh - 1, (((i / img.width) | 0) * bgPix.k) | 0) * bgPix.sw + Math.min(bgPix.sw - 1, ((i % img.width) * bgPix.k) | 0)) * 4;
        B0 = bgPix.data[j]; B1 = bgPix.data[j + 1]; B2 = bgPix.data[j + 2]; corriger = bgPix.data[j + 3] > 0;
      } else { const B = C[idx[i]]; B0 = B[0]; B1 = B[1]; B2 = B[2]; }
      if (corriger) { r += k * ((r - (1 - al) * B0) / al - r); g += k * ((g - (1 - al) * B1) / al - g); b += k * ((b - (1 - al) * B2) / al - b); }
    }
    d[o] = r; d[o + 1] = g; d[o + 2] = b;
    const fa = (alpha[i] * s[o + 3]) / 255; d[o + 3] = fa;
    if (fa >= 254.5) kept++; else if (fa > 0.5) partial++; else removed++;
  }
  return { img: out, stats: { kept, partial, removed, total: n } };
};
/** Masque de l'IA -> alpha : « netteté » resserre la transition (0 = tel quel, 100 = très net),
 *  ce qui efface les voiles semi-transparents laissés dans le fond. */
E.remapAlpha = function (m, nettete = 0) {
  const t = clamp(nettete, 0, 100) / 100 * 0.45, out = new Uint8ClampedArray(m.length);
  if (!t) { out.set(m); return out; }
  const lo = t * 255, k = 255 / (255 - 2 * lo);
  for (let i = 0; i < m.length; i++) out[i] = (m[i] - lo) * k;
  return out;
};
/** Couleur du fond derrière chaque pixel : moyenne floue des pixels de fond voisins (convolution normalisée,
 *  pondérée par 1 - alpha), calculée sur une version réduite (1600 px max). Sert à décontaminer les bords
 *  quand le fond n'est pas uni. */
E.estimateBackground = function (img, a0, maxCote = 1600) {
  const w = img.width, h = img.height, s = img.data;
  const k = Math.min(1, maxCote / Math.max(w, h)), sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k)), n = sw * sh;
  const W = new Float32Array(n), R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const ry = Math.min(sh - 1, (y * k) | 0) * sw;
    for (let x = 0; x < w; x++) {
      const j = ry + Math.min(sw - 1, (x * k) | 0), i = y * w + x, o = i * 4, q = 1 - a0[i] / 255;
      W[j] += q; R[j] += s[o] * q; G[j] += s[o + 1] * q; B[j] += s[o + 2] * q;
    }
  }
  const sigma = Math.max(2, Math.min(sw, sh) / 120), seuil = 1e-3 / (k * k);
  const bw = E.blurPlane(W, sw, sh, sigma), br = E.blurPlane(R, sw, sh, sigma), bg = E.blurPlane(G, sw, sh, sigma), bb = E.blurPlane(B, sw, sh, sigma);
  const data = new Uint8ClampedArray(n * 4); // RGB du fond + 255 si un fond est assez proche pour corriger
  for (let j = 0; j < n; j++) if (bw[j] > seuil) { data[j * 4] = br[j] / bw[j]; data[j * 4 + 1] = bg[j] / bw[j]; data[j * 4 + 2] = bb[j] / bw[j]; data[j * 4 + 3] = 255; }
  return { sw, sh, k, data };
};
/** Pipeline complet en un appel (lot / tests). */
E.removeBackground = function (img, o = {}) {
  const opt = Object.assign({ k: 2, tol: 30, soft: 12, contiguous: true, islands: 0, fillHoles: 0, shift: 0, feather: 0, defringe: 100, keyColors: null }, o);
  const model = E.bgModel(img, opt), { dist, idx } = E.bgDistances(img, model);
  const a0 = E.bgRawAlpha(img.width, img.height, dist, opt), alpha = E.refineAlpha(a0, img.width, img.height, opt);
  return Object.assign(E.bgRender(img, model, idx, a0, alpha, opt), { model, alpha, a0 });
};

/* ------------------------------------------------------------------ export : PNG sans perte (RGBA non pré-multiplié) */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
E.crc32 = (buf, c = 0) => { c = ~c >>> 0; for (let i = 0; i < buf.length; i++) c = CRC_T[(c ^ buf[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const u32 = v => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length), t = [...type].map(c => c.charCodeAt(0));
  out.set(u32(data.length), 0); out.set(t, 4); out.set(data, 8);
  out.set(u32(E.crc32(out.subarray(4, 8 + data.length))), 8 + data.length);
  return out;
}
async function deflate(bytes) {
  const cs = new CompressionStream('deflate'), wr = cs.writable.getWriter();
  wr.write(bytes); wr.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(buf);
}
E.encodePNG = async function (img, { zeroTransparentRGB = false } = {}) {
  const { width: w, height: h } = img, s = img.data, hasA = E.hasAlpha(img), bpp = hasA ? 4 : 3, rb = w * bpp;
  const raw = new Uint8Array(rb), prev = new Uint8Array(rb), cand = [0, 1, 2, 3, 4].map(() => new Uint8Array(rb));
  const out = new Uint8Array((rb + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4, di = x * bpp;
      if (hasA && zeroTransparentRGB && s[si + 3] === 0) { raw[di] = raw[di + 1] = raw[di + 2] = raw[di + 3] = 0; continue; }
      raw[di] = s[si]; raw[di + 1] = s[si + 1]; raw[di + 2] = s[si + 2]; if (hasA) raw[di + 3] = s[si + 3];
    }
    const sc = [0, 0, 0, 0, 0];
    for (let i = 0; i < rb; i++) {
      const x = raw[i], a = i >= bpp ? raw[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c), pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const v = [x, x - a, x - b, x - ((a + b) >> 1), x - pr];
      for (let f = 0; f < 5; f++) { const q = v[f] & 255; cand[f][i] = q; sc[f] += q < 128 ? q : 256 - q; }
    }
    let best = 0; for (let f = 1; f < 5; f++) if (sc[f] < sc[best]) best = f;
    out[y * (rb + 1)] = best; out.set(cand[best], y * (rb + 1) + 1);
    prev.set(raw);
  }
  const ihdr = new Uint8Array(13); ihdr.set(u32(w), 0); ihdr.set(u32(h), 4); ihdr[8] = 8; ihdr[9] = hasA ? 6 : 2;
  const sig = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', await deflate(out)), pngChunk('IEND', new Uint8Array(0))];
  const res = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0;
  for (const p of parts) { res.set(p, o); o += p.length; }
  return res;
};
/** ZIP sans compression (méthode "stored"). files: [{name, data:Uint8Array}] */
E.zip = function (files) {
  const enc = new TextEncoder(), chunks = [], central = []; let offset = 0;
  const le16 = v => [v & 255, (v >> 8) & 255], le32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name), crc = E.crc32(f.data);
    const head = Uint8Array.from([0x50, 0x4b, 3, 4, 20, 0, 0, 8, 0, 0, 0, 0, 0x21, 0, ...le32(crc), ...le32(f.data.length), ...le32(f.data.length), ...le16(name.length), 0, 0]);
    chunks.push(head, name, f.data);
    central.push(Uint8Array.from([0x50, 0x4b, 1, 2, 20, 0, 20, 0, 0, 8, 0, 0, 0, 0, 0x21, 0, ...le32(crc), ...le32(f.data.length), ...le32(f.data.length), ...le16(name.length), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...le32(offset)]), name);
    offset += head.length + name.length + f.data.length;
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const end = Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...le16(files.length), ...le16(files.length), ...le32(cdSize), ...le32(offset), 0, 0]);
  const all = [...chunks, ...central, end], res = new Uint8Array(all.reduce((a, c) => a + c.length, 0)); let o = 0;
  for (const c of all) { res.set(c, o); o += c.length; }
  return res;
};

if (typeof module !== 'undefined' && module.exports) module.exports = E; else root.E = E;
})(typeof self !== 'undefined' ? self : this);
