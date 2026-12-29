// Busca sempre a versão mais nova e guarda uma cópia, para o app abrir também sem internet.
const NAME = 'demo-a325fcaf3e', FILES = ["./","./index.html","./style.css","./splash.js","./app.js","./ponte.js","./servidor.js","./sql-wasm-browser.js","./sql-wasm-browser.wasm","./manifest.webmanifest","./rn-marca.png","./rn-icone-192.png","./tile.svg","./fotos.json","./barbeiro-1.jpg","./barbeiro-4.jpg","./barbeiro-5.jpg","./barbeiro-6.jpg"];
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('demo-') && n !== NAME).map(n => caches.delete(n)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.endsWith('/agendamento.ics')) return e.respondWith(caches.open('agenda').then(c => c.match(u.pathname)).then(r => r || Response.error()));
  if (u.pathname.endsWith('/versao.json')) return;
  e.respondWith(fetch(u.href, { cache: 'no-cache' }).then(r => { if (r.ok) { const c = r.clone(); caches.open(NAME).then(x => x.put(u.href, c)); } return r; }).catch(async () => (await caches.match(u.href)) || Response.error()));
});
addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(clients.matchAll({ type: 'window' }).then(l => l[0] ? l[0].focus() : clients.openWindow('./#horarios'))); });
