const V = 'petite-ecole-7694476a45', F = ['./', 'manifest.webmanifest', 'icone-180.png', 'icone-192.png', 'icone-512.png', 'icone-nuit.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(F.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('petite-ecole-') && n !== V).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => { if (e.request.method === 'GET') e.respondWith(caches.open(V).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request))); });
