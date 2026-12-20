'use strict';
/* Détourage par IA dans le navigateur : version en ligne de l'Atelier (page workplace du portfolio), sans serveur.
   Même modèle que sur le PC (IS-Net, Apache 2.0), poids stockés en float16 (ia/isnet-web.onnx, ~90 Mo, calculs en float32),
   exécuté par onnxruntime-web (MIT, js/vendor/ort/) : WebGPU si le navigateur le permet, sinon WebAssembly.
   Le modèle est gardé dans le cache du navigateur après le premier téléchargement. Aucune image ne quitte l'appareil.
   Sur le PC, ce fichier ne sert pas : l'Atelier demande le masque au serveur de Mes outils (ia/detourage.py). */
window.IAWeb = (() => {
  const ICI = new URL('.', document.currentScript.src);
  const ORT = new URL('vendor/ort/', ICI).href;
  const MODELE = window.IA_MODELE || new URL('../ia/isnet-web.onnx', ICI).href; // l'application Windows donne l'adresse en ligne
  const CACHE = 'atelier-ia-v1';
  const COTE = 1024; // taille de travail du modèle
  const TAILLE = 90630536;
  let session = null, ouverture = null, moteur = '';

  const script = (src) => new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => ko(new Error('la bibliothèque d\'IA n\'a pas pu se charger'));
    document.head.append(s);
  });

  async function telecharger(etat) {
    let cache = null;
    try {
      cache = await caches.open(CACHE);
      const garde = await cache.match(MODELE);
      if (garde) return await garde.arrayBuffer();
    } catch { cache = null; /* stockage indisponible (navigation privée) : on télécharge à chaque fois */ }
    const r = await fetch(MODELE).catch(() => { throw new Error('le modèle d\'IA n\'a pas pu se télécharger. Il faut Internet la première fois seulement'); });
    if (!r.ok) throw new Error(`le modèle d'IA est introuvable (erreur ${r.status})`);
    const total = Number(r.headers.get('content-length')) || TAILLE;
    const lecteur = r.body.getReader(), morceaux = [];
    let recu = 0, dernier = -1;
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      morceaux.push(value); recu += value.length;
      const p = Math.min(99, Math.floor(recu / total * 100));
      if (p !== dernier) { dernier = p; etat(`Téléchargement du modèle d'IA, une seule fois (${Math.round(TAILLE / 1e6)} Mo) : ${p} %`); }
    }
    const tout = new Uint8Array(recu);
    let o = 0;
    for (const m of morceaux) { tout.set(m, o); o += m.length; }
    try { await cache?.put(MODELE, new Response(tout, { headers: { 'Content-Type': 'application/octet-stream' } })); } catch { /* cache plein : tant pis */ }
    return tout.buffer;
  }

  function ouvrir(etat) {
    if (session) return Promise.resolve(session);
    ouverture = ouverture || (async () => {
      if (!window.ort) { etat('Chargement de l\'IA…'); await script(ORT + 'ort.webgpu.min.js'); }
      ort.env.wasm.wasmPaths = ORT;
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
      const modele = new Uint8Array(await telecharger(etat));
      etat('Préparation de l\'IA…');
      let erreur;
      for (const ep of navigator.gpu ? ['webgpu', 'wasm'] : ['wasm']) {
        try {
          session = await ort.InferenceSession.create(modele, { executionProviders: [ep], graphOptimizationLevel: 'all' });
          moteur = ep;
          return session;
        } catch (e) { erreur = e; }
      }
      console.error('Atelier, IA :', erreur);
      throw new Error('elle ne peut pas démarrer dans ce navigateur. Essayez Chrome, Edge ou Firefox à jour');
    })().catch((e) => { ouverture = null; throw e; });
    return ouverture;
  }

  /** source : toile de l'image déjà réduite (1024 px max). Renvoie le masque (RGBA, gris) à la même taille. */
  async function masque(source, etat = () => {}) {
    const s = await ouvrir(etat);
    etat(moteur === 'webgpu' ? 'L\'IA repère le sujet…' : 'L\'IA repère le sujet… (sans carte graphique, cela peut prendre une minute)');
    await new Promise((r) => setTimeout(r, 40)); // laisse le message s'afficher
    const c = document.createElement('canvas');
    c.width = c.height = COTE;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.fillRect(0, 0, COTE, COTE); // zones transparentes : sur blanc, comme detourage.py
    x.imageSmoothingQuality = 'high';
    x.drawImage(source, 0, 0, COTE, COTE);
    const px = x.getImageData(0, 0, COTE, COTE).data, n = COTE * COTE, entree = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) { // normalisation d'IS-Net : moyenne 0,5, écart-type 1
      entree[i] = px[i * 4] / 255 - 0.5;
      entree[n + i] = px[i * 4 + 1] / 255 - 0.5;
      entree[2 * n + i] = px[i * 4 + 2] / 255 - 0.5;
    }
    const tenseur = new ort.Tensor('float32', entree, [1, 3, COTE, COTE]);
    const sorties = await s.run({ [s.inputNames[0]]: tenseur });
    const y = sorties[s.outputNames[0]].data;
    let mi = Infinity, ma = -Infinity;
    for (let i = 0; i < n; i++) { const v = y[i]; if (v < mi) mi = v; if (v > ma) ma = v; }
    const k = 255 / Math.max(ma - mi, 1e-6), m = x.createImageData(COTE, COTE);
    for (let i = 0; i < n; i++) { const v = (y[i] - mi) * k, o = i * 4; m.data[o] = m.data[o + 1] = m.data[o + 2] = v; m.data[o + 3] = 255; }
    for (const t of Object.values(sorties)) t.dispose?.();
    x.putImageData(m, 0, 0);
    const r = document.createElement('canvas');
    r.width = source.width; r.height = source.height;
    const rx = r.getContext('2d', { willReadFrequently: true });
    rx.imageSmoothingQuality = 'high';
    rx.drawImage(c, 0, 0, r.width, r.height);
    return { width: r.width, height: r.height, data: rx.getImageData(0, 0, r.width, r.height).data };
  }

  return { masque, get moteur() { return moteur; } };
})();
