// Service worker : permet au poste de saisie de fonctionner sans connexion,
// et affiche les notifications des joueurs suivis.
// - bock.json et index.html : réseau d'abord, cache en secours
// - autres fichiers (JS, CSS, icônes) : cache d'abord
// Changer ce numéro purge les anciens caches chez tous les utilisateurs
const CACHE = 'bock-v4';

// Pré-cache : chaque fichier séparément, sans faire échouer l'installation.
// (Pas « ./ » : à la racine du bucket, S3 répond 403, la politique ne permettant pas de lister.)
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => Promise.all(['./index.html', './favicon.svg'].map((f) => c.add(f).catch((err) => console.warn('Pré-cache', f, err)))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((cles) => Promise.all(cles.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const reseauDabord = req.mode === 'navigate' || url.pathname.endsWith('/bock.json') || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/');
  if (reseauDabord) {
    e.respondWith(
      fetch(req)
        .then((r) => {
          if (r.ok) {
            const copie = r.clone();
            const cle = url.pathname.endsWith('/bock.json') ? new Request(url.origin + url.pathname) : req;
            caches.open(CACHE).then((c) => c.put(cle, copie));
          }
          return r;
        })
        .catch(() => caches.match(url.pathname.endsWith('/bock.json') ? new Request(url.origin + url.pathname) : req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))),
    );
  } else {
    e.respondWith(
      caches.match(req).then(
        (r) =>
          r ||
          fetch(req)
            .then((rep) => {
              if (rep.ok) {
                const copie = rep.clone();
                caches.open(CACHE).then((c) => c.put(req, copie));
              }
              return rep;
            })
            // Ni en cache ni sur le réseau : réponse d'erreur propre plutôt qu'une promesse rejetée
            .catch(() => Response.error()),
      ),
    );
  }
});

// Notification reçue de la Lambda : { titre, texte, tag, url }
self.addEventListener('push', (e) => {
  let m = {};
  try {
    m = e.data ? e.data.json() : {};
  } catch {
    m = { texte: e.data ? e.data.text() : '' };
  }
  e.waitUntil(
    self.registration.showNotification(m.titre || 'Bock', {
      body: m.texte || '',
      // Même tag : la notification d'un joueur remplace sa précédente
      tag: m.tag || 'bock',
      renotify: true,
      icon: 'icone-192.png',
      badge: 'badge-96.png',
      data: { url: m.url || '#/' },
    }),
  );
});

// Toucher la notification : ouvre (ou ramène) le site sur la page concernée
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const cible = new URL('index.html' + (e.notification.data?.url || '#/'), self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((fenetres) => {
      const f = fenetres.find((c) => c.url.startsWith(self.registration.scope));
      if (f) return f.navigate(cible).then((c) => (c || f).focus()).catch(() => f.focus());
      return self.clients.openWindow(cible);
    }),
  );
});
