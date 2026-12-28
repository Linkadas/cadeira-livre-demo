// Abertura: aparece uma vez a cada vez que o app é aberto e some quando a primeira tela está pronta.
(() => {
  const root = document.documentElement, get = (s, k) => { try { return s.getItem(k); } catch { return null; } };
  const t = get(localStorage, 'tema') || 'auto';
  root.dataset.tema = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches) ? 'dark' : 'light';
  if (get(sessionStorage, 'abriu')) return; // recarregou sozinho: não repete
  try { sessionStorage.setItem('abriu', '1'); } catch {}
  root.classList.add('abrindo');
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, wait = ms => new Promise(r => setTimeout(r, ms));
  addEventListener('DOMContentLoaded', async () => {
    const el = document.querySelector('#splash'), app = document.querySelector('#app');
    const ready = new Promise(r => { if (app.childElementCount) return r(); const o = new MutationObserver(() => { if (app.childElementCount) { o.disconnect(); r(); } }); o.observe(app, { childList: true }); });
    const tap = new Promise(r => el.addEventListener('click', r, { once: true }));
    // Sai com a tela pronta e o desenho completo; um toque adianta; 8 s é o limite se algo travar.
    await Promise.race([Promise.all([ready, Promise.race([wait(calm ? 700 : 1700), tap])]), wait(8000)]);
    el.classList.add('sai'); await wait(calm ? 0 : 380); root.classList.remove('abrindo'); el.remove();
  });
})();
