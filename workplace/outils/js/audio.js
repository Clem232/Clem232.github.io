/* Compression audio en MP3 — tourne dans un Worker pour que la page reste fluide.
   Lecture : MP3 trame par trame avec WebCodecs, WAV lu directement (même très long) ; les autres formats
   (FLAC, M4A, OGG, Opus…) sont décodés par la page, qui renvoie les échantillons.
   Encodage : LAME 3.100 en WebAssembly (vendor/mp3.wasm, wasm-media-encoders sous licence MIT, LAME sous LGPL),
   en débit variable (VBR), puis en-tête Xing + LAME écrit ici : durée exacte, avance rapide précise et lecture
   sans blanc entre les morceaux (gapless). Les tags ID3 (titre, artiste, pochette…) sont recopiés tels quels. */
'use strict';
importScripts('vendor/WasmMediaEncoder.min.js');

const BLOC = 1152 * 32;     // échantillons confiés à LAME à chaque appel
const DELAI_DECODEUR = 529; // retard propre à tout décodeur MP3
const DELAI_LAME = 576;     // retard ajouté au début par LAME (noté dans l'en-tête)
const ONDE = 44;            // nombre de pics gardés pour la vignette

/* ---------- petits outils */
const texte = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));
const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const TABLE_CRC = (() => { const t = new Uint16Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xA001 : c >>> 1; t[i] = c; } return t; })();
const crc16 = (b, a, z, c = 0) => { for (let i = a; i < z; i++) c = (c >>> 8) ^ TABLE_CRC[(c ^ b[i]) & 255]; return c; };
let dernierEnvoi = 0;
const progres = p => { const t = Date.now(); if (t - dernierEnvoi > 120) { dernierEnvoi = t; postMessage({ type: 'progres', p: Math.min(0.99, p) }); } };

/* ---------- trames MP3 (MPEG-1, 2 et 2.5, couche III) */
const DEBITS = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const FREQS = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
function entete(b, i) {
  if (i + 4 > b.length || b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) return null;
  const ver = (b[i + 1] >> 3) & 3, couche = (b[i + 1] >> 1) & 3, bri = b[i + 2] >> 4, sri = (b[i + 2] >> 2) & 3;
  if (ver === 1 || couche !== 1 || bri === 0 || bri === 15 || sri === 3) return null;
  const mpeg1 = ver === 3, kbps = DEBITS[mpeg1 ? 1 : 2][bri], sr = FREQS[ver][sri], mode = b[i + 3] >> 6, canaux = mode === 3 ? 1 : 2;
  return {
    ver, mpeg1, kbps, sr, mode, canaux, spf: mpeg1 ? 1152 : 576,
    taille: Math.floor((mpeg1 ? 144000 : 72000) * kbps / sr) + ((b[i + 2] >> 1) & 1),
    side: mpeg1 ? (canaux === 1 ? 17 : 32) : (canaux === 1 ? 9 : 17),
  };
}
/** Positions des trames entre debut et fin ; à chaque (re)calage, la trame suivante doit suivre exactement. */
function trames(b, debut, fin) {
  const pos = []; let i = debut, ref = null, cale = false;
  while (i + 4 <= fin) {
    const h = entete(b, i), ok = h && i + h.taille <= fin && (!ref || (h.ver === ref.ver && h.sr === ref.sr));
    if (ok && !cale) {
      const j = i + h.taille, s = j + 4 <= fin ? entete(b, j) : null;
      cale = (s && s.ver === h.ver && s.sr === h.sr) || j + 4 > fin;
    }
    if (ok && cale) { if (!ref) ref = h; pos.push(i); i += h.taille; }
    else { cale = false; i++; }
  }
  return { pos, ref };
}
/** Taille des tags ID3v2 en tête de fichier (il peut y en avoir plusieurs). */
function finId3(b) {
  let i = 0;
  while (i + 10 <= b.length && texte(b, i, 3) === 'ID3') i += 10 + ((b[i + 6] & 127) << 21 | (b[i + 7] & 127) << 14 | (b[i + 8] & 127) << 7 | (b[i + 9] & 127)) + (b[i + 5] & 0x10 ? 10 : 0);
  return Math.min(i, b.length);
}
/** Trame d'information Xing / Info / VBRI : ce n'est pas du son. Renvoie le retard et le remplissage notés par l'encodeur. */
function lireInfo(b, p, h) {
  const o = p + 4 + h.side, id = texte(b, o, 4);
  if (texte(b, p + 36, 4) === 'VBRI') return { info: true };
  if (id !== 'Xing' && id !== 'Info') return null;
  const flags = u32(b, o + 4); let q = o + 8, frames = null;
  if (flags & 1) { frames = u32(b, q); q += 4; }
  if (flags & 2) q += 4;
  if (flags & 4) q += 100;
  if (flags & 8) q += 4;
  const r = { info: true, frames };
  if (q + 24 <= b.length && /^(LAME|Lavf|Lavc|L3.9)/.test(texte(b, q, 4))) {
    const v = (b[q + 21] << 16) | (b[q + 22] << 8) | b[q + 23];
    r.delai = v >> 12; r.remplissage = v & 0xFFF;
  }
  return r;
}

/* ---------- fréquence d'échantillonnage des autres formats (pour que la page décode sans rééchantillonner) */
function chercher(b, motif, depuis = 0, jusqua = b.length) {
  const m = [...motif].map(c => c.charCodeAt(0)), z = Math.min(jusqua, b.length) - m.length;
  for (let i = depuis; i <= z; i++) { let k = 0; while (k < m.length && b[i + k] === m[k]) k++; if (k === m.length) return i; }
  return -1;
}
function frequence(b) {
  const d = finId3(b);
  if (texte(b, d, 4) === 'fLaC') { const s = d + 8; return (b[s + 10] << 12) | (b[s + 11] << 4) | (b[s + 12] >> 4); }
  if (texte(b, d, 4) === 'OggS') {
    if (chercher(b, 'OpusHead', d, d + 512) >= 0) return 48000;
    const v = chercher(b, '\x01vorbis', d, d + 512); if (v >= 0) return b[v + 12] | (b[v + 13] << 8) | (b[v + 14] << 16) | (b[v + 15] << 24);
  }
  if (b[d] === 0xFF && (b[d + 1] & 0xF6) === 0xF0) return [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350][(b[d + 2] >> 2) & 15] || 0;
  for (let i = chercher(b, 'mp4a'); i >= 0; i = chercher(b, 'mp4a', i + 4)) {
    const sr = (b[i + 28] << 8) | b[i + 29];
    if (sr >= 8000 && sr <= 96000) return sr;
  }
  return 0;
}

/* ---------- chaîne : découpe (début/fin), mono éventuel, pics pour la vignette, envoi à LAME par blocs */
let wasm = null;
async function encodeur(rate, canaux, vbr, garder, total) {
  if (!wasm) wasm = await (await fetch('vendor/mp3.wasm')).arrayBuffer();
  const enc = await WasmMediaEncoder.createEncoder('audio/mpeg', wasm);
  enc.configure({ sampleRate: rate, channels: canaux, vbrQuality: vbr });
  const debut = garder[0], fin = garder[1], duree = Math.max(1, Math.min(total, fin) - debut);
  const tampon = Array.from({ length: canaux }, () => new Float32Array(BLOC)), onde = new Float32Array(ONDE), morceaux = [];
  let rempli = 0, pos = 0, n = 0, octets = 0;
  const garderSortie = d => { if (d.length) { morceaux.push(d.slice()); octets += d.length; } };
  const vider = () => { if (rempli) { garderSortie(enc.encode(tampon.map(t => t.subarray(0, rempli)))); n += rempli; rempli = 0; } };
  return {
    /** ch : un Float32Array par canal source (1 ou 2), tous de même longueur. */
    pousser(ch) {
      const len = ch[0].length, g = ch[0], d = ch[1] || ch[0], a = Math.max(0, debut - pos), z = Math.min(len, fin - pos);
      for (let i = a; i < z; i++) {
        const l = g[i], r = d[i];
        if (canaux === 1) tampon[0][rempli] = (l + r) * 0.5; else { tampon[0][rempli] = l; tampon[1][rempli] = r; }
        const v = l > 0 ? l : -l, w = r > 0 ? r : -r, j = ((pos + i - debut) / duree * ONDE) | 0;
        if (j < ONDE && (v > onde[j] || w > onde[j])) onde[j] = v > w ? v : w;
        if (++rempli === BLOC) vider();
      }
      pos += len;
    },
    finir() {
      vider(); garderSortie(enc.finalize());
      const out = new Uint8Array(octets); let o = 0;
      for (const m of morceaux) { out.set(m, o); o += m.length; }
      return { out, n, onde };
    },
  };
}

/* ---------- en-tête Xing + LAME (durée, table d'avance rapide, retard et remplissage pour une lecture sans blanc) */
function enteteXing(out, n, vbr, rateSource) {
  const { pos, ref: h } = trames(out, 0, out.length);
  if (!pos.length) throw new Error('Le son est vide');
  const debits = DEBITS[h.mpeg1 ? 1 : 2], k = h.mpeg1 ? 144000 : 72000, besoin = 4 + h.side + 156;
  let bri = 1; while (bri < 14 && Math.floor(k * debits[bri] / h.sr) < besoin) bri++;
  const taille = Math.floor(k * debits[bri] / h.sr), f = new Uint8Array(taille), dv = new DataView(f.buffer), p0 = pos[0];
  f[0] = 0xFF; f[1] = out[p0 + 1] | 1; f[2] = (bri << 4) | (out[p0 + 2] & 0x0C); f[3] = out[p0 + 3] & 0xCF;
  const audio = out.length - p0, total = taille + audio, nOut = Math.round(n * h.sr / rateSource);
  const o = 4 + h.side;
  f.set([88, 105, 110, 103], o); // « Xing » : débit variable
  dv.setUint32(o + 4, 15); dv.setUint32(o + 8, pos.length); dv.setUint32(o + 12, total);
  for (let i = 0; i < 100; i++) f[o + 16 + i] = Math.min(255, Math.floor(256 * (taille + pos[Math.floor(i / 100 * pos.length)] - p0) / total));
  dv.setUint32(o + 116, Math.max(0, Math.round(100 - 10 * vbr)));
  const q = o + 120, remplissage = Math.max(0, Math.min(4095, pos.length * h.spf - DELAI_LAME - nOut));
  f.set([...'LAME3.100'].map(c => c.charCodeAt(0)), q);
  f[q + 9] = 4;          // révision 0, méthode : VBR (mtrh, celle de -V)
  f[q + 19] = 0x14;      // nspsytune, ATH type 4 (réglages par défaut de LAME)
  f[q + 21] = DELAI_LAME >> 4; f[q + 22] = ((DELAI_LAME & 15) << 4) | (remplissage >> 8); f[q + 23] = remplissage & 255;
  f[q + 24] = ((rateSource <= 32000 ? 0 : rateSource <= 44100 ? 1 : rateSource <= 48000 ? 2 : 3) << 6) | ((h.canaux === 1 ? 0 : 3) << 2) | 1;
  if (Number.isInteger(vbr)) dv.setUint16(q + 26, 500 - 10 * vbr);
  dv.setUint32(q + 28, total);
  dv.setUint16(q + 32, crc16(out, p0, out.length));
  dv.setUint16(q + 34, crc16(f, 0, q + 34));
  return { trame: f, audio: out.subarray(p0), duree: nOut / h.sr, sr: h.sr, canaux: h.canaux, kbps: audio * 8 / (nOut / h.sr) / 1000 };
}

/* ---------- lecteurs */
function planaire(d) {
  const n = d.numberOfFrames, k = d.numberOfChannels, out = [];
  try {
    for (let c = 0; c < k; c++) { const a = new Float32Array(n); d.copyTo(a, { planeIndex: c, format: 'f32-planar' }); out.push(a); }
  } catch { // conversion refusée par le navigateur : on lit le format natif
    out.length = 0;
    const plan = d.format.endsWith('-planar'), s16 = d.format.startsWith('s16');
    for (let c = 0; c < k; c++) out.push(new Float32Array(n));
    for (let c = 0; c < (plan ? k : 1); c++) {
      const src = s16 ? new Int16Array(d.allocationSize({ planeIndex: c }) / 2) : new Float32Array(d.allocationSize({ planeIndex: c }) / 4);
      d.copyTo(src, { planeIndex: c });
      if (plan) for (let i = 0; i < n; i++) out[c][i] = s16 ? src[i] / 32768 : src[i];
      else for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) out[j][i] = s16 ? src[i * k + j] / 32768 : src[i * k + j];
    }
  }
  d.close();
  return out;
}

async function decoderMp3(b, pos, h, enc) {
  if (typeof AudioDecoder === 'undefined') return false;
  const config = { codec: 'mp3', sampleRate: h.sr, numberOfChannels: h.canaux };
  try { if (!(await AudioDecoder.isConfigSupported(config)).supported) return false; } catch { return false; }
  let erreur = null; const sorties = [];
  const dec = new AudioDecoder({ output: d => sorties.push(d), error: e => { erreur = e; } });
  dec.configure(config);
  const vider = () => { while (sorties.length) enc.pousser(planaire(sorties.shift())); };
  const dt = h.spf * 1e6 / h.sr;
  for (let k = 0; k < pos.length; k++) {
    const p = pos[k], t = entete(b, p).taille;
    dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(k * dt), data: b.subarray(p, p + t) }));
    while (dec.decodeQueueSize > 48 && !erreur) await new Promise(r => { dec.addEventListener('dequeue', r, { once: true }); setTimeout(r, 30); });
    if (erreur) break;
    vider();
    progres(k / pos.length);
  }
  if (!erreur) { try { await dec.flush(); } catch (e) { erreur = erreur || e; } }
  vider();
  if (dec.state !== 'closed') dec.close();
  if (erreur) throw erreur;
  return true;
}

async function lireWav(file, tete, rendu) {
  const dv = new DataView(tete.buffer, tete.byteOffset, tete.byteLength);
  let p = 12, fmt = null, data = null;
  while (p + 8 <= tete.length) {
    const id = texte(tete, p, 4), t = dv.getUint32(p + 4, true);
    if (id === 'fmt ' && p + 24 <= tete.length) {
      const code = dv.getUint16(p + 8, true);
      fmt = { code: code === 0xFFFE && p + 34 <= tete.length ? dv.getUint16(p + 32, true) : code, canaux: dv.getUint16(p + 10, true), rate: dv.getUint32(p + 12, true), bloc: dv.getUint16(p + 20, true), bits: dv.getUint16(p + 22, true) };
    } else if (id === 'data') { data = { debut: p + 8, taille: t === 0xFFFFFFFF || p + 8 + t > file.size ? file.size - p - 8 : t }; break; }
    p += 8 + t + (t & 1);
  }
  if (!fmt || !data) return { rate: fmt ? fmt.rate : 0 };
  const lisible = fmt.canaux >= 1 && fmt.canaux <= 2 && fmt.bloc === fmt.canaux * fmt.bits / 8 &&
    ((fmt.code === 1 && [8, 16, 24, 32].includes(fmt.bits)) || (fmt.code === 3 && [32, 64].includes(fmt.bits)));
  if (!lisible) return { rate: fmt.rate }; // 5.1, ADPCM… : la page s'en charge
  const enc = await rendu(fmt.rate, fmt.canaux, Math.floor(data.taille / fmt.bloc), [0, Infinity]);
  const octetsEch = fmt.bits / 8, pas = fmt.bloc * 65536;
  for (let o = 0; o < data.taille; o += pas) {
    const buf = await file.slice(data.debut + o, data.debut + Math.min(data.taille, o + pas)).arrayBuffer(), v = new DataView(buf);
    const n = Math.floor(buf.byteLength / fmt.bloc), ch = Array.from({ length: fmt.canaux }, () => new Float32Array(n));
    for (let c = 0; c < fmt.canaux; c++) {
      const a = ch[c];
      for (let i = 0, x = c * octetsEch; i < n; i++, x += fmt.bloc) {
        a[i] = fmt.code === 3 ? (fmt.bits === 32 ? v.getFloat32(x, true) : v.getFloat64(x, true))
          : fmt.bits === 16 ? v.getInt16(x, true) / 32768
          : fmt.bits === 24 ? ((v.getUint8(x) | (v.getUint8(x + 1) << 8) | (v.getInt8(x + 2) << 16)) / 8388608)
          : fmt.bits === 32 ? v.getInt32(x, true) / 2147483648
          : (v.getUint8(x) - 128) / 128;
      }
    }
    enc.pousser(ch);
    progres(o / data.taille);
  }
  return { enc, rate: fmt.rate };
}

/* ---------- échange avec la page pour les formats qu'elle décode */
let attentePcm = null;
const demanderPcm = rate => new Promise((ok, ko) => {
  attentePcm = m => { attentePcm = null; if (m.erreur) ko(new Error(m.erreur)); else ok(m); };
  postMessage({ type: 'pcm', rate });
});

async function compresser({ file, vbr, mono, meta }) {
  const tete = new Uint8Array(await file.slice(0, 1 << 16).arrayBuffer());
  let enc = null, rate = 0, tags = [new Uint8Array(0), new Uint8Array(0)];
  const rendu = async (r, canaux, total, garder) => { rate = r; enc = await encodeur(r, mono ? 1 : Math.min(2, canaux), vbr, garder, total); return enc; };

  if (/^(RIFF|RF64)$/.test(texte(tete, 0, 4)) && texte(tete, 8, 4) === 'WAVE') {
    const r = await lireWav(file, tete, rendu);
    if (!r.enc) { enc = null; rate = r.rate; }
  } else {
    const b = new Uint8Array(await file.arrayBuffer()), d = finId3(b);
    let fin = b.length; const v1 = fin >= 128 && texte(b, fin - 128, 3) === 'TAG';
    if (v1) fin -= 128;
    if (fin >= 32 && texte(b, fin - 32, 8) === 'APETAGEX') fin -= (b[fin - 20] | b[fin - 19] << 8 | b[fin - 18] << 16 | b[fin - 17] << 24) + (b[fin - 9] & 0x80 ? 32 : 0);
    const estMp3 = d === 0 ? entete(b, 0) : texte(b, d, 4) !== 'fLaC' && texte(b, d, 4) !== 'OggS';
    const { pos, ref } = estMp3 ? trames(b, d, Math.max(d, fin)) : { pos: [] };
    if (pos.length) {
      if (meta) tags = [b.slice(0, d), v1 ? b.slice(b.length - 128) : new Uint8Array(0)];
      const info = lireInfo(b, pos[0], ref);
      if (info) pos.shift();
      const delai = (info && info.delai) || 0, nb = pos.length * ref.spf;
      const finSon = info && info.remplissage != null && info.frames === pos.length ? nb - info.remplissage + DELAI_DECODEUR : Infinity;
      await rendu(ref.sr, ref.canaux, Math.min(nb, finSon), [delai + DELAI_DECODEUR, finSon]);
      let ok = false;
      try { ok = await decoderMp3(b, pos, ref, enc); } catch { ok = false; }
      if (!ok) enc = null; // trame abîmée ou WebCodecs absent : la page décode tout le fichier
    }
    if (!enc) rate = rate || (pos.length ? ref.sr : frequence(b));
  }

  if (!enc) {
    const m = await demanderPcm(rate);
    await rendu(m.rate, m.canaux.length, m.canaux[0].length, [0, Infinity]);
    const n = m.canaux[0].length;
    for (let o = 0; o < n; o += BLOC) { enc.pousser(m.canaux.slice(0, 2).map(a => a.subarray(o, o + BLOC))); progres(o / n); }
  }

  const { out, n, onde } = enc.finir();
  const x = enteteXing(out, n, vbr, rate);
  const parts = [tags[0], x.trame, x.audio, tags[1]], total = parts.reduce((a, p) => a + p.length, 0), res = new Uint8Array(total);
  let o = 0; for (const p of parts) { res.set(p, o); o += p.length; }
  let max = 0; for (const v of onde) if (v > max) max = v;
  return { octets: res.buffer, info: { duree: x.duree, kbps: x.kbps, sr: x.sr, canaux: x.canaux, onde: Array.from(onde, v => (max ? v / max : 0)) } };
}

onmessage = async e => {
  const m = e.data;
  if (m.type === 'pcm') { if (attentePcm) attentePcm(m); return; }
  if (m.type !== 'go') return;
  try {
    const r = await compresser(m);
    postMessage({ type: 'fini', octets: r.octets, info: r.info }, [r.octets]);
  } catch (err) {
    postMessage({ type: 'erreur', message: (err && err.message) || 'Erreur pendant la compression audio' });
  }
};
