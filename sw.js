// Offline support. Bump VERSION when shipping changes to the app shell.
const VERSION = 'ic-v30-jb12';
const FONTS = ['fonts.css', 'calistoga-latin-400.woff2', 'calistoga-latin-ext-400.woff2',
  ...[400, 500, 600, 700].flatMap(w => [`poppins-latin-${w}.woff2`, `poppins-latin-ext-${w}.woff2`])].map(f => 'fonts/' + f);
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', ...FONTS];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(refreshOldPages)
  );
});

// Pages from before Dec 2026 can't reload themselves when a new version arrives, so they could
// stay out of date. Ask each open page if it can handle updates. Newer pages answer right away and
// reload on their own when it is safe. A page that doesn't answer is old, so reload it from here.
async function refreshOldPages() {
  const pages = await self.clients.matchAll({ type: 'window' });
  await Promise.all(pages.map(page => new Promise(done => {
    const ch = new MessageChannel();
    const timer = setTimeout(() => {
      try { page.navigate(page.url).catch(() => {}); } catch {}
      done();
    }, 2000);
    ch.port1.onmessage = () => { clearTimeout(timer); done(); };
    try { page.postMessage('mind-reel-update-check', [ch.port2]); } catch { clearTimeout(timer); done(); }
  })));
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  // The app only ever loads its own files.
  if (new URL(req.url).origin !== location.origin) return;

  // Pages: network first so updates show up, cache when offline. 'no-cache' makes the phone
  // check with the server every time, instead of reusing its own copy for up to 10 minutes.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put('index.html', copy)); } return res; })
        .catch(() => caches.match('index.html'))
    );
    return;
  }

  // Everything else: serve from cache, refresh in the background.
  e.respondWith(
    caches.open(VERSION).then(async c => {
      const hit = await c.match(req);
      const net = fetch(req)
        .then(res => { if (res.ok) c.put(req, res.clone()); return res; })
        .catch(() => hit);
      return hit || net;
    })
  );
});
