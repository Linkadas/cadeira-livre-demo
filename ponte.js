// Carregado antes das telas: desvia os pedidos do app para o servidor do aparelho.
const ready = import('./servidor.js'), net = globalThis.fetch.bind(globalThis);
ready.catch(e => console.error(e));
const ask = async (p, o) => (await ready).ask(p, o);
globalThis.fetch = (u, o) => typeof u === 'string' && u.startsWith('/api/') ? ask(u, o) : net(u, o);
// Fotos
const cache = new Map();
const photo = async img => { const u = img.dataset.api; if (!cache.has(u)) cache.set(u, ask(u).then(async r => r.ok ? URL.createObjectURL(await r.blob()) : '')); const s = await cache.get(u); if (s) img.src = s; };
new MutationObserver(l => { for (const m of l) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('img[data-api]')) photo(n); n.querySelectorAll('img[data-api]').forEach(photo); } }).observe(document, { childList: true, subtree: true });
// Arquivo do calendário: entregue pelo service worker, como um servidor faria.
addEventListener('click', async e => {
  const a = e.target.closest?.('a[href^="/api/"]'); if (!a) return; e.preventDefault();
  const r = await ask(a.getAttribute('href')); if (!r.ok) return;
  const text = await r.text(), type = 'text/calendar; charset=utf-8';
  if (navigator.serviceWorker?.controller) { const u = new URL('./agendamento.ics', location.href); await (await caches.open('agenda')).put(u.pathname, new Response(text, { headers: { 'Content-Type': type, 'Content-Disposition': 'attachment; filename="agendamento.ics"' } })); location.href = u.href; return; }
  const l = document.createElement('a'); l.href = URL.createObjectURL(new Blob([text], { type })); l.download = 'agendamento.ics'; l.click();
}, true);
// Versão nova publicada: recarrega sozinho em segundos, sem interromper quem está no meio de algo.
const mine = 'b03f2ba420';
const check = async () => { try { const v = (await (await net('./versao.json?t=' + Date.now(), { cache: 'no-store' })).json()).v; if (v !== mine && Date.now() - (sessionStorage.getItem('tentou') || 0) > 60000 && !document.querySelector('dialog[open]') && !document.activeElement?.matches('input,select,textarea') && !location.hash.startsWith('#agendar') && !/^#(conta|cliente|expediente|gestao|novo|mudar)\//.test(location.hash)) { sessionStorage.setItem('tentou', Date.now()); location.reload(); } } catch {} };
document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); }); setTimeout(check, 3000); setInterval(() => { if (!document.hidden) check(); }, 15000);
