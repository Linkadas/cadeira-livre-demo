const $ = (s, el = document) => el.querySelector(s);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(esc).join('') : v == null || v === false ? '' :
  String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const h = (t, ...v) => new Raw(t.reduce((a, s, i) => a + esc(v[i - 1]) + s));
const money = c => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const hm = m => String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const mins = s => { const [a, b] = s.split(':').map(Number); return a * 60 + b; };
const date = (d, o) => new Date(d + 'T12:00:00Z').toLocaleDateString('pt-BR', { timeZone: 'UTC', ...o });
const longDay = d => d === cfg.today ? 'Hoje' : d === plus(cfg.today, 1) ? 'Amanhã' : cap(date(d, { weekday: 'long', day: 'numeric', month: 'long' }));
const shortDay = d => date(d, { day: '2-digit', month: '2-digit', year: 'numeric' });
const cap = s => s[0].toUpperCase() + s.slice(1);
const plus = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
// O cliente já escolheu o barbeiro: "Corte, Renan" aparece só como "Corte".
let TEAM = [];
const plain = n => n.replace(/, (plano )?([^,]+)$/, (m, p, who) => who === 'equipe' || TEAM.includes(who) ? p ? ', plano' : '' : m);
const names = a => { const m = new Map(), t = user?.role === 'client' ? plain : x => x; for (const i of a.items) m.set(t(i.name), (m.get(t(i.name)) || 0) + 1); return [...m].map(([n, q]) => q > 1 ? `${n} (${q}x)` : n).join(' e '); };
const themeMq = matchMedia('(prefers-color-scheme: dark)');
const themePref = () => localStorage.getItem('tema') || 'auto';
const applyTheme = () => { const p = themePref(), dark = p === 'dark' || (p === 'auto' && themeMq.matches); document.documentElement.dataset.tema = dark ? 'dark' : 'light'; $('meta[name=theme-color]').content = dark ? '#1b1914' : '#a9bdb4'; };
applyTheme(); themeMq.addEventListener('change', applyTheme);
// Aberto pelo ícone do iPhone, a página rola dentro da tela. Assim nenhum texto passa atrás do relógio.
if (navigator.standalone === true) document.documentElement.classList.add('casca');
const roller = () => document.documentElement.classList.contains('casca') ? $('#app') : null;
const rolled = () => roller()?.scrollTop ?? window.scrollY, roll = y => { const r = roller(); if (r) r.scrollTop = y; else window.scrollTo(0, y); };
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;

let seekText = '', search = '', upcoming = 0;
const blank = pro => ({ step: 1, services: [], pro: pro ?? null, day: null, start: null, part: null, remind: null });
let cartView = null;
let cfg, user, draft = blank(), agendaDay, earn = { period: 'week', day: null };

async function api(method, path, body) {
  let r; try { r = await fetch('/api' + path, { method, headers: body || method !== 'GET' ? { 'Content-Type': 'application/json' } : {}, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); }
  catch { throw new Error('Sem conexão com a barbearia. Confira a internet.'); }
  const d = await r.json();
  if (r.status === 401 && user) { user = null; if ($('#dlg').open) $('#dlg').close(); render(); }
  if (!r.ok) throw new Error(d.error);
  if (d.team) TEAM = d.team;
  return d;
}
let timer; function toast(m) { const t = $('#toast'); t.textContent = m; if (t.showPopover) { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); } t.className = 'on'; clearTimeout(timer); timer = setTimeout(() => t.className = '', 3800); }

const icon = { gestao: 'M4 8h16v12H4zM9 8V5h6v3M4 13h16', expediente: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4l3 2', ganhos: 'M4 20h16M7 20v-7M12 20V5M17 20v-10', horarios: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4l3 2', inicio: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6', agendar: 'M4 6h16v14H4zM4 11h16M8 3v5M16 3v5', clube: 'M12 4l2.5 5 5.5.8-4 3.900 1 5.500-5-2.700-5 2.700 1-5.500-4-3.900 5.500-.800z', conta: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-5 4-6 8-6s7 1 8 6',
  agenda: 'M4 6h16v14H4zM4 11h16M8 3v5M16 3v5', balcao: 'M3 10h18v10H3zM6 10V5h12v5M8 15h8', ajustes: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6' };
const TABS = { client: [['inicio', 'Início'], ['agendar', 'Agendar'], ['horarios', 'Horários'], ['clube', 'Clube'], ['conta', 'Perfil']], admin: [['agenda', 'Agenda'], ['gestao', 'Gestão'], ['ajustes', 'Ajustes'], ['conta', 'Perfil']], barber: [['agenda', 'Agenda'], ['expediente', 'Horários'], ['conta', 'Perfil']] };
const area = () => user.pro_id ? 'barber' : user.role;
const shell = (tab, body, view = tab) => h`<div class="shell v-${view} ${user.role === 'admin' ? 'owner' : ''}"><div class="floor"></div><main>${body}</main></div>
<nav aria-label="Principal"><p class="brand">RN for men</p><div><i class="glide" aria-hidden="true"></i>${TABS[area()].map(([k, n]) => h`<a href="#${k}" ${new Raw(k === tab ? 'aria-current="page"' : '')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon[k]}"/></svg>${n}${k === 'horarios' && upcoming > 0 && h`<span class="badge" aria-label="${plural(upcoming, 'marcado', 'marcados')}">${upcoming}</span>`}${k === 'agendar' && user?.role === 'client' && draft.services.length > 0 && h`<span class="badge" aria-label="${plural(draft.services.length, 'item no carrinho', 'itens no carrinho')}">${draft.services.length}</span>`}</a>`)}</div></nav>`;
const BAG = h`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l1 12H4zM8.500 10.500V7a3.500 3.500 0 017 0v3.500"/></svg>`;
const btn = (act, label, cls = '', data = {}) => h`<button type="button" class="btn ${cls}" data-act="${act}" ${Object.entries(data).map(([k, v]) => h`data-${k}="${v}" `)}>${label}</button>`;
const AMEN = { wifi: 'Wi-Fi', ar: 'Ar-condicionado', cafe: 'Café', estacionamento: 'Estacionamento', acessivel: 'Acesso para cadeira de rodas', criancas: 'Espaço para crianças' };
const glyph = n => { const t = fold(n);
  return /barba|bigode/.test(t) ? 'M6 9c0 7 2 11 6 11s6-4 6-11M6 9c2 2 4 2 6 1 2 1 4 1 6-1M9.500 14.500h5' : /sobranc/.test(t) ? 'M4 9c4-4 11-4 16-1M5 15c4-4 10-4 14 0-4 3-10 3-14 0zM12 14.500v.01'
    : /corte|cabelo/.test(t) ? 'M6.500 8.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5zM6.500 20.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5zM8.500 7.500L20 18M8.500 16.500L20 6' : 'M4 6h16v4H4zM6 10v8M10 10v8M14 10v8M18 10v8'; };
const BY = { pix: 'Pix', dinheiro: 'Dinheiro', credito: 'Crédito', debito: 'Débito', '': 'Não informado' };
const backTo = l => h`<button type="button" class="round" data-act="back" aria-label="Voltar para ${l}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>`;
const CHEV = h`<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`;
const wa = p => 'https://wa.me/' + (p.length <= 11 ? '55' : '') + p;
const priceTag = (s, v) => s.note === 'ask' || s.price_note === 'ask' ? 'A consultar' : s.note === 'plan' || s.price_note === 'plan' ? 'No plano' : v;
const priceOf = (s, pro) => s.prices?.[pro] ?? s.price_cents;
const priceOn = (promos, s, day, pro) => Math.round(priceOf(s, pro) * (100 - Math.max(0, ...promos.filter(p => (!p.services || p.services.includes(s.id)) && day >= p.from_day && day <= p.to_day).map(p => p.percent))) / 100);
const cancelText = m => m < 60 ? m + ' minutos' : m === 60 ? '1 hora' : m / 60 + ' horas', brDay = d => d.slice(8) + '/' + d.slice(5, 7);
// Nomes sem repetir: os "Corte" de cada barbeiro contam como um só.
const kindsOf = l => { const own = l.filter(s => s.note !== 'plan' && s.price_note !== 'plan'); return [...new Set((own.length ? own : l).map(s => plain(s.name).replace(/, plano$/, '')))]; };
const coverText = p => { const l = kindsOf(p.services || []); return l.length ? (l.length > 3 ? l.length + ' serviços' : inWords(l).replace(/ e ([^,]*)$/, ' ou $1')).toLowerCase() : 'serviço fora da lista'; };
const promoLine = (p, services) => `${p.services ? (l => !l.length ? 'Nenhum serviço da lista atual' : l.length > 3 ? l.length + ' serviços' : inWords(l))(kindsOf(services.filter(x => p.services.includes(x.id)))) : 'Todos os serviços'}, de ${brDay(p.from_day)} a ${brDay(p.to_day)}`;
const PAY = { pix: 'Pix', dinheiro: 'Dinheiro', credito: 'Cartão de crédito', debito: 'Cartão de débito' };
// Símbolos da página da barbearia, no mesmo traço dos ícones do menu.
const SIGN = {
  wifi: 'M3 9.500a13 13 0 0118 0M6 13a8.500 8.500 0 0112 0M9 16.300a4.300 4.300 0 016 0M12 19.500v.01',
  ar: 'M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9M9.500 4.500L12 7l2.500-2.500M9.500 19.500L12 17l2.500 2.500',
  cafe: 'M5 10h11v5a4 4 0 01-4 4H9a4 4 0 01-4-4zM16 11h1.500a2.500 2.500 0 010 5H16M8.500 4v3M12.500 4v3',
  estacionamento: 'M7 4h10a3 3 0 013 3v10a3 3 0 01-3 3H7a3 3 0 01-3-3V7a3 3 0 013-3zM10 17V7.500h3a2.750 2.750 0 010 5.500h-3',
  acessivel: 'M10.500 3a1.500 1.500 0 100 3 1.500 1.500 0 000-3zM10.500 8.500V14H16l2 5.500h2M10.500 10.500H15M8 11.500a5 5 0 106.500 6.500',
  criancas: 'M12 4a8 8 0 100 16 8 8 0 000-16zM9 10.500v.01M15 10.500v.01M9 14.200c1.700 1.900 4.300 1.900 6 0M12 4c-1 1.300-.500 2.800 1 2.800',
  pix: 'M12 3.500l8.500 8.500-8.500 8.500L3.500 12zM8.500 12h7M13 9.500l2.500 2.500-2.500 2.500',
  dinheiro: 'M3 6.500h18v11H3zM12 9.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM6 12v.01M18 12v.01',
  credito: 'M5 5.500h14a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2v-9a2 2 0 012-2zM3 10h18M6.500 15h4',
  debito: 'M7 11h10a2 2 0 012 2v6a2 2 0 01-2 2H7a2 2 0 01-2-2v-6a2 2 0 012-2zM5 15h14M12 2.500V8M9.500 5.700L12 8.200l2.500-2.500',
};
const signs = (keys, names) => h`<ul class="tags signs">${keys.map(k => h`<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SIGN[k]}"/></svg>${names[k]}</li>`)}</ul>`;
const ava = p => p.photo ? h`<img class="ava" alt="" data-api="/api/photo/pro/${p.id}?v=${p.photo}">` : h`<span class="ava" aria-hidden="true">${p.name[0]}</span>`;
function openNow(c) {
  const w = new Date(c.now.day + 'T12:00:00Z').getUTCDay(), t = c.week.find(x => x.weekday === w);
  if (t && c.now.min < t.end) return c.now.min >= t.start ? { on: true, text: 'Aberto até ' + hm(t.end) } : { text: 'Abre hoje às ' + hm(t.start) };
  for (let i = 1; i <= 7; i++) { const n = c.week.find(x => x.weekday === (w + i) % 7); if (n) return { text: `Abre ${i === 1 ? 'amanhã' : date(plus(c.now.day, i), { weekday: 'long' })} às ${hm(n.start)}` }; }
  return { text: 'Sem horário de atendimento' };
}
const field = (name, label, o = {}) => h`<label>${label}<input name="${name}" ${Object.entries({ type: 'text', required: '', ...o }).filter(e => e[1] !== null).map(([k, v]) => h`${k}="${v}" `)}></label>`;

// Tempo que falta e confirmação de presença
const left = m => m <= 0 ? 'É agora' : m < 60 ? `Falta${m === 1 ? '' : 'm'} ${m} min` : m < 1440 ? `Faltam ${Math.floor(m / 60)} h${m % 60 ? ' ' + m % 60 + ' min' : ''}` : `Falta${m < 2880 ? '' : 'm'} ${plural(Math.floor(m / 1440), 'dia', 'dias')}`;
const minsTo = t => Math.ceil((t - Date.now()) / 6e4 - .01);
const until = a => h`<span class="until num" data-until="${Date.now() + a.starts_in * 6e4}">${left(a.starts_in)}</span>`;
const presence = (a, wait = 'Aguardando sua confirmação') => h`<span class="seal ${a.confirmed ? 'yes' : ''}">${a.confirmed ? 'Presença confirmada' : wait}</span>`;
const STEPS = [10, 15, 30, 60, 120, 180, 1440, 2880], WHEN = { 2880: '2 dias', 1440: '1 dia', 180: '3 horas', 120: '2 horas', 60: '1 hora', 30: '30 min', 15: '15 min', 10: '10 min' }, ORDER = [...STEPS].reverse();
const whenList = l => { const n = ORDER.filter(x => l.includes(x)).map(x => WHEN[x]); return n.length ? (n.length > 1 ? n.slice(0, -1).join(', ') + ' e ' + n.at(-1) : n[0]) + ' antes' : ''; };
const remindBoxes = on => h`<fieldset class="checks"><legend>Avisar antes do horário</legend>${ORDER.map(r => h`<label><input type="checkbox" name="r_${r}" ${new Raw(on.includes(r) ? 'checked' : '')}>${WHEN[r]}</label>`)}</fieldset>`;
const picked = f => STEPS.filter(s => 'r_' + s in f);
let soon = [];
const THEMES = [['auto', 'Igual ao aparelho'], ['light', 'Claro'], ['dark', 'Escuro']], LETTERS = [['normal', 'Normal'], ['grande', 'Grande'], ['maior', 'Muito grande']], letterPref = () => localStorage.getItem('letra') || 'normal';
const sub = () => location.hash.split('/')[1] || '';
// Volta para a lista do Perfil sem empilhar telas no histórico.
let fromList = false, listY = 0, origin = '';
const back = () => fromList ? history.back() : location.replace(location.hash.startsWith('#horario/') ? '#horarios' : location.hash.startsWith('#cliente/') ? '#agenda' : location.hash.startsWith('#expediente/') ? '#ajustes' : location.hash.startsWith('#gestao/pessoa') ? '#gestao/equipe' : location.hash === '#gestao/movimentos' ? '#gestao/estoque' : location.hash === '#gestao/arte' ? art?.from || '#gestao/divulgar' : location.hash.startsWith('#gestao/') ? '#gestao' : /^#(novo|mudar)\//.test(location.hash) ? '#agenda' : '#conta');
const views = {
  entrar: () => h`<div class="shell bare welcome"><div class="floor"></div><main><img class="crest" src="./rn-icone-192.png" width="112" height="112" alt="RN Barbearia for men"><h1>Sua cadeira está esperando.</h1><p class="lead">Escolha o serviço, o profissional e o horário.</p>
    <section><form data-form="login">${field('email', 'E-mail', { type: 'email', autocomplete: 'email' })}${field('password', 'Senha', { type: 'password', autocomplete: 'current-password' })}
    <p class="err" role="alert"></p><button class="btn main wide">Entrar</button></form><a class="btn plain" href="#cadastro">Criar conta</a></section>
    ${cfg.demo && h`<section class="panel"><h2>Demonstração</h2><p class="small muted">Tudo fica só neste aparelho. Entre como cliente para agendar e como dono para ver a agenda. Não use dados nem senhas reais.</p><div class="row actions">${btn('demo', 'Entrar como cliente', 'line', { role: 'client' })}${btn('demo', 'Entrar como dono', 'line', { role: 'admin' })}${btn('demo', 'Entrar como barbeiro', 'line', { role: 'barber' })}</div></section>`}</main></div>`,
  cadastro: () => h`<div class="shell bare"><div class="floor"></div><main><h1>Criar conta</h1><section><form data-form="signup">${field('name', 'Nome', { autocomplete: 'name', minlength: 2 })}${field('phone', 'Celular com DDD', { type: 'tel', autocomplete: 'tel' })}
    ${field('email', 'E-mail', { type: 'email', autocomplete: 'email' })}${field('password', 'Senha com 8 caracteres ou mais', { type: 'password', minlength: 8, autocomplete: 'new-password' })}<p class="err" role="alert"></p><button class="btn main wide">Criar conta</button></form><a class="btn plain" href="#entrar">Já tenho conta</a></section></main></div>`,

  async inicio() {
    const [o, c] = await Promise.all([api('GET', '/overview'), api('GET', '/catalog')]), shop = c.shop, up = o.appointments.filter(a => a.upcoming).reverse(), [next, ...rest] = up, last = o.appointments.find(a => a.status === 'done'); upcoming = up.length;
    return shell('inicio', h`<div class="hello"><p class="muted">${cap(date(cfg.today, { weekday: 'long', day: 'numeric', month: 'long' }))}</p><h1>Oi, ${user.name.split(' ')[0]}</h1></div><div class="ticket">${next ? h`<a class="open" href="#horario/${next.id}"><p class="when">${longDay(next.day)}</p><p class="time num">${hm(next.start_min)}</p><p>${names(next)} com ${next.pro}</p><span class="see">Ver detalhes</span></a>
      <div class="facts">${presence(next)}${until(next)}</div>${!next.confirmed && h`<div class="actions">${btn('confirm', 'Confirmar presença', 'main wide', { id: next.id })}</div>`}
      <div class="pair actions"><a class="btn line" href="/api/appointments/${next.id}/ics" download>Pôr na agenda</a>${next.starts_in > 0 && btn('cancel', 'Cancelar', 'soft danger', { id: next.id })}</div>`
      : h`<h2>Vamos marcar?</h2><p class="muted">Você não tem horário marcado.</p>`}<div class="actions"><a class="btn ${next ? 'line wide' : 'main wide'}" href="#agendar">${next ? 'Marcar outro horário' : 'Escolher horário'}</a></div></div>
      <div class="duo"><a href="#clube"><span class="muted small">Seus pontos</span><strong class="big num">${o.points}</strong><span class="go">Ver prêmios</span></a>${last && h`<button type="button" data-act="again" data-pro="${last.pro}" data-names="${last.items.map(i => i.name).join('|')}"><span class="muted small">Visita de ${date(last.day, { day: '2-digit', month: '2-digit' })}</span><strong>${names(last)}</strong><span class="go">Repetir</span></button>`}</div>
      ${rest.length > 0 && h`<section><h2>Depois disso</h2><ul class="list">${rest.map(a => h`<li><a class="open grow" href="#horario/${a.id}"><h3>${longDay(a.day)}, ${hm(a.start_min)}</h3><p class="muted">${names(a)} com ${a.pro}</p></a>${a.starts_in > 0 && btn('cancel', 'Cancelar', 'plain danger', { id: a.id })}</li>`)}</ul></section>`}
      ${c.promos.length > 0 && h`<section><h2>Promoções</h2>${c.promos.map(p => h`<div class="card promo"><div class="grow"><h3>${p.title}</h3><p class="small muted">${promoLine(p, c.services)}</p>${p.detail && h`<p class="small">${p.detail}</p>`}</div>${p.percent > 0 && h`<strong class="big-n">${p.percent}%</strong>`}</div>`)}</section>`}
      <a class="place" href="#casa"><span class="thumb">${shop.cover && h`<img alt="" data-api="/api/photo/cover/1?v=${shop.cover}">`}${!shop.cover && h`<img alt="" src="./rn-icone-192.png">`}</span><span class="grow"><h3>${shop.name || 'A barbearia'}</h3><span class="small state ${openNow(c).on ? 'on' : ''}">${openNow(c).text}</span><span class="small muted">Equipe, horários e produtos</span></span></a>`);
  },

  async casa() {
    const c = await api('GET', '/catalog'), s = c.shop, st = openNow(c), today = new Date(c.now.day + 'T12:00:00Z').getUTCDay();
    const wa = s.whatsapp && (s.whatsapp.length <= 11 ? '55' : '') + s.whatsapp, ext = (url, t) => h`<a class="btn line" target="_blank" rel="noopener noreferrer" href="${url}">${t}</a>`;
    return shell('inicio', h`${s.cover && h`<div class="cover"><img alt="" data-api="/api/photo/cover/1?v=${s.cover}"></div>`}<div class="shop-top"><img src="./rn-icone-192.png" width="76" height="76" alt=""><div><h1>${s.name || 'A barbearia'}</h1><p class="state ${st.on ? 'on' : ''}">${st.text}</p></div></div>${s.about && h`<p class="lead">${s.about}</p>`}
      <div class="row actions">${s.address && ext('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.address), 'Como chegar')}${wa && ext('https://wa.me/' + wa, 'WhatsApp')}${s.instagram && ext('https://www.instagram.com/' + s.instagram + '/', 'Instagram')}${s.phone && h`<a class="btn line" href="tel:${s.phone.replace(/[^\d+]/g, '')}">Ligar</a>`}</div>${s.address && h`<p class="muted actions">${s.address}</p>`}
      <section><h2>Equipe</h2><div class="team">${c.pros.map(p => h`<div>${ava(p)}<h3>${p.name}</h3><p class="small muted">${p.boss ? 'Dono, ' : ''}${(l => l.length > 4 ? l.length + ' serviços' : l.join(', '))(c.services.filter(x => x.pros.includes(p.id)).map(x => plain(x.name)))}</p>${btn('withPro', 'Agendar', '', { id: p.id })}</div>`)}</div></section>
      <section><h2>Semana</h2><dl class="week">${[1, 2, 3, 4, 5, 6, 0].map(w => { const d = c.week.find(x => x.weekday === w); return h`<div class="${w === today ? 'now' : ''}"><dt>${cap(date(plus('2027-02-28', w), { weekday: 'long' }))}</dt><dd class="num">${d ? hm(d.start) + ' a ' + hm(d.end) : 'Fechado'}</dd></div>`; })}</dl></section>
      ${s.amenities.length > 0 && h`<section><h2>No local</h2>${signs(s.amenities, AMEN)}</section>`}${s.payments.length > 0 && h`<section><h2>Como pagar</h2>${signs(s.payments, PAY)}</section>`}
      ${c.products.length > 0 && h`<section><h2>Produtos no balcão</h2><ul class="list">${c.products.map(p => h`<li><h3 class="grow">${p.name}</h3><span class="num">${money(p.price_cents)}</span></li>`)}</ul></section>`}`, 'casa');
  },

  async agendar() {
    const n = seq, c = await api('GET', '/catalog'), d = draft; if (n !== seq) return;
    const ARROW = h`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>`;
    // pro: o escolhido, 0 para sem preferência, nulo antes da escolha. who: quem atende quando não há preferência.
    if (d.pro && !c.pros.some(p => p.id === d.pro)) d.pro = null;
    const any = d.pro === 0, few = (a, b) => a.pros.length - b.pros.length;
    // O mesmo serviço feito por outro barbeiro tem cadastro, preço e duração próprios.
    const alt = (s, p) => s.pros.includes(p) ? s : c.services.filter(x => x.pros.includes(p) && plain(x.name) === plain(s.name)).sort(few)[0], rep = s => c.services.filter(x => plain(x.name) === plain(s.name)).sort(few)[0];
    d.services = d.services.map(id => c.services.find(s => s.id === id)).filter(Boolean).map(s => d.pro ? alt(s, d.pro) : rep(s)).filter(Boolean).map(s => s.id);
    if (!d.day || d.day < cfg.today) d.day = cfg.today; if (d.pro === null) d.step = 1; else if (d.step > 2 && !d.services.length) d.step = 2;
    const base = d.services.map(id => c.services.find(s => s.id === id)), qty = id => d.services.filter(x => x === id).length;
    const cost = (s, p) => priceOn(c.promos, s, d.day, p), pros = c.pros.filter(p => base.every(s => alt(s, p.id))), forPro = p => base.map(s => alt(s, p)), sum = p => forPro(p).reduce((n, s) => n + cost(s, p), 0), mins = p => forPro(p).reduce((n, s) => n + s.minutes, 0);


    // Sem preferência, a lista junta os horários de todos e guarda quem está livre em cada um.
    const ask = d.step < 3 ? [] : any ? pros.map(p => p.id) : pros.some(p => p.id === d.pro) ? [d.pro] : [], free = new Map();
    const got = await Promise.all(ask.map(p => api('GET', `/slots?services=${forPro(p).map(s => s.id)}&pro=${p}&day=${d.day}`))); if (n !== seq) return;
    got.forEach((g, k) => { for (const s of g.slots) free.set(s, [...free.get(s) || [], { p: ask[k], plan: g.plans[s] }]); });
    const pick = s => { const l = free.get(s); return l && (l.find(x => x.p === d.who) || [...l].sort((a, b) => sum(a.p) - sum(b.p))[0]); };
    const slots = [...free.keys()].sort((a, b) => a - b), plans = Object.fromEntries(slots.filter(s => pick(s).plan).map(s => [s, pick(s).plan]));
    $('#aviso.apart')?.remove(); grid = { slots, plans };
    if (d.step > 2 && !slots.includes(d.start)) { d.start = null; d.step = 3; }
    const who = d.start === null ? any ? null : d.pro : pick(d.start).p, sel = who ? forPro(who) : base, pro = c.pros.find(p => p.id === who); d.final = { pro: who, services: sel.map(s => s.id) };

    const some = k => sel.some(s => s.price_note === k), amount = v => some('ask') ? (v ? money(v) + ' + a consultar' : 'A consultar') : !v && some('plan') ? 'No plano' : (some('from') ? 'A partir de ' : '') + money(v);
    const doers = s => c.pros.filter(p => alt(s, p.id)).map(p => p.id), low = s => doers(s).sort((a, b) => cost(alt(s, a), a) - cost(alt(s, b), b))[0];
    const at = s => who || (any ? low(s) : d.pro), tag = s => { const p = at(s), x = alt(s, p) || s; return priceTag(x, '') || (cost(x, p) < priceOf(x, p) ? h`<s class="muted">${money(priceOf(x, p))}</s> ${money(cost(x, p))}` : money(cost(x, p))); };
    const varies = s => any && !who && new Set(doers(s).map(p => cost(alt(s, p), p))).size > 1, range = l => { const a = Math.min(...l), b = Math.max(...l); return a === b ? a + ' min' : a + ' a ' + b + ' min'; }, time = s => range(any && !who ? doers(s).map(p => alt(s, p).minutes) : [s.minutes]);
    const all = who ? [who] : pros.map(p => p.id), total = all.length ? Math.min(...all.map(sum)) : base.reduce((n, s) => n + cost(alt(s, at(s)) || s, at(s)), 0), vary = new Set(all.map(sum)).size > 1, dur = all.length ? range(all.map(mins)) : range([base.reduce((n, s) => n + s.minutes, 0)]), what = names({ items: sel });
    const also = l => l.slice(1).map(p => hm(p.start)).join(' e '), plan = plans[d.start], split = gap(plan), steps = ['Profissional', 'Serviço', 'Horário', 'Confirmar'];
    const head = t => h`${d.step > 1 && h`<button type="button" class="round" data-act="stepBack" aria-label="${['', '', 'Voltar e mudar o profissional', 'Voltar e mudar serviços e pessoas', 'Voltar e mudar o horário'][d.step]}">${ARROW}</button>`}<ol class="steps" aria-label="Etapas">${steps.map((n, k) => h`<li class="${k + 1 <= d.step ? 'on' : ''}" ${new Raw(k + 1 === d.step ? 'aria-current="step"' : '')}><button type="button" data-act="step" data-v="${k + 1}" ${new Raw(k + 1 < d.step ? '' : 'disabled')}>${n}</button></li>`)}</ol><h1>${t}</h1>`;
    const bar = (info, sub, act, label, ok, v) => h`<div class="bar ${ok ? 'ready' : ''}"><button type="button" class="cart-btn" data-act="cart" aria-label="Ver carrinho, ${plural(sel.length, 'item', 'itens')}">${BAG}<span class="num">${sel.length}</span></button><div class="grow"><strong class="num">${info}</strong><span class="small muted">${sub}</span></div><button type="button" class="btn main" data-act="${act}" data-v="${v}" ${new Raw(ok ? '' : 'disabled')}>${label}</button></div>`;

    // Carrinho: tudo o que foi escolhido, antes de finalizar.
    const uniq = [...new Set(d.services)].map(id => base.find(s => s.id === id)), ready = d.step > 2 && d.start !== null;
    cartView = () => h`<div class="cart"><div class="row between"><h2>Seu carrinho</h2><button type="button" class="round" data-close aria-label="Fechar carrinho"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <ul>${uniq.map(s => { const x = alt(s, at(s)) || s, t = plain(s.name); return h`<li><div class="row between"><div class="grow"><h3>${t}</h3><p class="small muted">${time(x)}${qty(s.id) > 1 ? ' cada' : ''}</p></div><strong class="num">${priceTag(x, (x.price_note === 'from' || varies(s) ? 'a partir de ' : '') + money(cost(x, at(s)) * qty(s.id)))}</strong></div>
        <div class="row between"><div class="people-qty"><button type="button" data-act="cartQty" data-id="${s.id}" data-v="-1" aria-label="Uma pessoa a menos em ${t}" ${new Raw(qty(s.id) < 2 ? 'disabled' : '')}>−</button><span class="num">${plural(qty(s.id), 'pessoa', 'pessoas')}</span><button type="button" data-act="cartQty" data-id="${s.id}" data-v="1" aria-label="Uma pessoa a mais em ${t}" ${new Raw(d.services.length >= 8 ? 'disabled' : '')}>+</button></div>${btn('cartDrop', 'Tirar', 'plain danger', { id: s.id })}</div></li>`; })}</ul>
      ${pro ? h`<p class="with">${ava(pro)}<span>${pro.name}${d.start === null ? '' : ', ' + longDay(d.day).split(',')[0].toLowerCase() + ' às ' + hm(d.start)}</span></p>` : h`<p class="small muted">Sem preferência de profissional</p>`}
      ${!pros.length && h`<p class="err">Nenhum profissional faz todos esses serviços juntos. Tire um deles ou marque separado.</p>`}
      <div class="row between total"><span>Total<small class="muted">${dur}</small></span><strong class="num">${(vary ? 'A partir de ' : '') + (vary ? amount(total).replace('A partir de ', '') : amount(total))}</strong></div>
      ${btn('cartGo', !ready ? 'Escolher horário' : d.step === 3 ? 'Revisar' : 'Continuar', 'main wide', { v: ready ? 4 : 3 })}
      ${btn('cartGo', 'Adicionar mais serviços', 'line wide', { v: 2 })}${btn('cartEmpty', 'Esvaziar carrinho', 'plain danger wide')}</div>`;

    if (d.step === 1) { const row = (v, pic, t, sub) => h`<div class="service ${d.pro === v ? 'on' : ''}"><button type="button" class="tap" data-act="pickPro" data-v="${v}" aria-pressed="${String(d.pro === v)}">${pic}<span class="grow"><h3>${t}</h3><span class="small muted">${sub}</span></span>${CHEV}</button></div>`;
      return shell('agendar', h`${head('Com quem vai ser?')}<div class="services">${c.pros.map(p => row(p.id, ava(p), p.name, [p.id === user.fav_pro && 'Seu favorito', p.boss && 'Dono', plural(c.services.filter(s => s.pros.includes(p.id)).length, 'serviço', 'serviços')].filter(Boolean).join(', ')))}
        ${c.pros.length > 1 && row(0, h`<span class="ava" aria-hidden="true">?</span>`, 'Sem preferência', 'Veja os horários, preços e tempos de todos')}</div>`); }

    if (d.step === 2) {
      const list = (any ? [...new Map([...c.services].sort(few).reverse().map(s => [plain(s.name), s])).values()] : c.services.filter(s => s.pros.includes(d.pro))).sort((a, b) => plain(a.name).localeCompare(plain(b.name), 'pt-BR'));
      const kind = s => { const t = fold(plain(s.name).replace(/, plano$/, '')); return /^(corte|barba)\b.*(,| e )/.test(t) ? 'Combos' : /^corte/.test(t) ? 'Corte' : /barba/.test(t) ? 'Barba' : 'Outros'; };
      return shell('agendar', h`${head('O que vamos fazer?')}<input type="search" id="busca" value="${search}" placeholder="Buscar serviço" aria-label="Buscar serviço">
      ${['Corte', 'Barba', 'Combos', 'Outros'].map(k => [k, list.filter(s => kind(s) === k)]).filter(x => x[1].length).map(([k, l]) => h`<section class="kind"><h2>${k}</h2><div class="services">${l.map(s => { const n = qty(s.id), t = plain(s.name); return h`<div class="service ${n ? 'on' : ''}" data-nome="${fold(t)}"><button type="button" class="tap" data-act="service" data-v="${s.id}" aria-pressed="${n > 0}"><span class="glyph"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${glyph(t)}"/></svg></span><span class="grow"><h3>${t}</h3><span class="small muted">${time(s)}</span></span><span class="price num">${(varies(s) || s.price_note === 'from') && h`<small>a partir de</small>`}${tag(s)}</span></button>
        ${n > 0 && h`<div class="qty"><span>Pessoas</span><button type="button" data-act="less" data-v="${s.id}" aria-label="Uma pessoa a menos">−</button><strong class="num">${n}</strong><button type="button" data-act="more" data-v="${s.id}" aria-label="Uma pessoa a mais" ${new Raw(d.services.length >= 8 ? 'disabled' : '')}>+</button></div>`}</div>`; })}</div></section>`)}<p class="muted" id="nada" hidden>Nenhum serviço com esse nome.</p>
      ${sel.length > 0 && bar(amount(total), (vary ? 'ou mais, ' : '') + what + ', ' + dur, 'step', 'Escolher horário', true, 3)}`);
    }

    if (d.step === 3) {
      const parts = [['Manhã', s => s < 720], ['Tarde', s => s >= 720 && s < 1080], ['Noite', s => s >= 1080]].map(([n, f]) => [n, slots.filter(f)]), here = d.start === null ? null : free.get(d.start).map(x => x.p);
      if (!parts.find(p => p[0] === d.part)?.[1].length) d.part = parts.find(p => p[1].length)?.[0];
      return shell('agendar', h`${head('Quando fica bom?')}${!pros.length ? h`<p class="lead">Nenhum profissional faz todos esses serviços juntos. Marque em horários separados.</p>` : h`
        <div class="faces" role="group" aria-label="Profissional">${pros.map(p => h`<button type="button" class="face" data-act="${any ? 'who' : 'pro'}" data-v="${p.id}" aria-pressed="${String(p.id === who)}" ${new Raw(any && here && !here.includes(p.id) ? 'disabled' : '')}>${ava(p)}<span>${p.name}</span><small class="num">${money(sum(p.id))}</small><small class="num">${mins(p.id)} min</small></button>`)}</div>
        <div class="card"><div class="row between"><h2>${cap(date(d.day, { month: 'long', year: 'numeric' }))}</h2><span class="small muted">${longDay(d.day).split(',')[0]}</span></div>
        <div class="strip" id="days">${Array.from({ length: cfg.horizon + 1 }, (_, k) => plus(cfg.today, k)).map(x => { const off = !c.week.some(w => w.weekday === new Date(x + 'T12:00:00Z').getUTCDay()); return h`<button type="button" class="${off ? 'off' : ''}" data-act="day" data-v="${x}" aria-pressed="${String(x === d.day)}" aria-label="${date(x, { weekday: 'long', day: 'numeric', month: 'long' })}"><span>${date(x, { weekday: 'short' }).slice(0, 3)}</span><b class="num">${+x.slice(8)}</b></button>`; })}</div></div>
        ${slots.length ? h`<div class="parts" role="group" aria-label="Período">${parts.map(([n, l]) => h`<button type="button" data-act="part" data-v="${n}" aria-pressed="${String(n === d.part)}" ${new Raw(l.length ? '' : 'disabled')}>${n}<span class="num">${l.length}</span></button>`)}</div>
        <div class="slots ${slots.some(s => gap(plans[s])) ? 'wide' : ''}">${parts.find(p => p[0] === d.part)[1].map(s => h`<button type="button" class="slot" data-act="slot" data-v="${s}" aria-pressed="${String(s === d.start)}">${hm(s)}${gap(plans[s]) && h`<small>e ${also(plans[s])}</small>`}</button>`)}</div>${any && h`<p class="small muted">${here ? `Às ${hm(d.start)}, ${here.length > 1 ? 'toque na foto para trocar de profissional' : 'só ' + pro.name + ' está livre'}.` : 'Escolha a hora e veja quem está livre. O preço e o tempo de cada um estão embaixo da foto.'}</p>`}${slots.some(s => gap(plans[s])) && h`<p class="small muted">Onde aparece mais de uma hora, cada pessoa fica em um horário. O app pula os que já estão ocupados.</p>`}` : h`<p class="lead">Sem horário livre neste dia. Tente outro dia ou outro profissional.</p>`}`}
        ${bar(d.start === null ? 'Escolha a hora' : hm(d.start) + (split ? ' e ' + also(plan) : ''), d.start === null ? what : longDay(d.day).split(',')[0] + (any ? ', com ' + pro.name : '') + ', ' + what, 'step', 'Revisar', d.start !== null, 4)}`, 'quando');
    }
    return shell('agendar', h`${head('Tudo certo?')}<div class="ticket"><p class="when">${longDay(d.day)}</p><p class="time num">${hm(d.start)}</p><p class="muted">Termina por volta de ${hm(plan ? plan.at(-1).end : d.start + mins(who))}</p></div>${plan && h`<div class="card"><h3>Quem vai em cada horário</h3><ol class="timeline">${plan.map((p, k) => h`<li><span class="num">${hm(p.start)}</span><div class="grow"><h3>Pessoa ${k + 1}</h3><p class="small muted">${names({ items: p.services.map(id => c.services.find(x => x.id === id)) })}, até ${hm(p.end)}</p></div></li>`)}</ol>${split && h`<p class="small muted">Há um intervalo entre vocês. São os horários livres mais próximos.</p>`}</div>`}
      <div class="card person">${ava(pro)}<div class="grow"><span class="small muted">Profissional</span><h3>${pro.name}</h3></div>${btn('step', 'Trocar', 'plain', { v: 3 })}</div>
      <div class="card"><ul class="list">${sel.map(s => h`<li><span class="grow">${plain(s.name)}<br><span class="small muted">${s.minutes} min</span></span><span class="num">${tag(s)}</span></li>`)}<li><h3 class="grow">Total</h3><strong class="num">${amount(total)}</strong></li></ul></div>
      <div class="card"><h3>Quando quer ser avisado?</h3><p class="small muted">Escolha um ou mais avisos para este horário.</p><div class="chips" role="group" aria-label="Avisar antes">${ORDER.map(r => h`<button type="button" data-act="remindAt" data-v="${r}" aria-pressed="${String((d.remind ?? user.reminders).includes(r))}">${WHEN[r]}</button>`)}</div></div>
      <p class="small muted note">Você paga na barbearia. Dá para cancelar pelo app até ${cfg.cancel_min ? cancelText(cfg.cancel_min) + ' antes' : 'a hora de começar'}.</p>${bar(amount(total), dur, 'book', 'Confirmar', true, '')}`);
  },

  async horario() {
    const [o, c] = await Promise.all([api('GET', '/overview'), api('GET', '/catalog')]), a = o.appointments.find(x => x.id === +sub()), shop = c.shop; upcoming = o.appointments.filter(x => x.upcoming).length;
    const top = (t, p, body) => shell('horarios', h`<div class="page plan"><button type="button" class="round" data-act="back" aria-label="Voltar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><h1>${t}</h1><p class="lead">${p}</p>${body}</div>`, 'horario');
    if (!a) return top('Horário não encontrado', 'Ele pode ter sido marcado em outra conta.', h`<a class="btn main wide" href="#horarios">Ver seus horários</a>`);
    const pro = c.pros.find(p => p.name === a.pro) || { name: a.pro }, table = a.items.reduce((n, i) => n + i.price_cents, 0), points = a.items.reduce((n, i) => n + i.points, 0), mins = a.end_min - a.start_min, done = a.status === 'done';
    const mates = a.party ? o.appointments.filter(x => x.party === a.party && x.id !== a.id && x.upcoming).reverse() : [];
    let at = a.start_min; const steps = a.items.map(i => { const x = { ...i, at }; at += i.minutes; return x; });
    const cover = a.upcoming && o.purchases.find(p => p.status === 'active' && p.remaining > 0 && p.starts <= a.day && p.expires >= a.day && a.items.some(i => p.services.some(s => s.id === i.service_id)));
    const seal = { done: 'Atendido', cancelled: 'Cancelado', noshow: 'Não compareceu', booked: 'Aguardando baixa' }[a.status];
    return top(cap(longDay(a.day)), `${cap(date(a.day, { day: 'numeric', month: 'long', year: 'numeric' }))}, das ${hm(a.start_min)} às ${hm(a.end_min)}`, h`<div class="facts">${a.upcoming ? [presence(a), until(a)] : h`<span class="seal ${done ? 'yes' : ''}">${seal}</span>`}</div>
      ${a.upcoming && !a.confirmed && h`<div class="actions">${btn('confirm', 'Confirmar presença', 'main wide', { id: a.id })}</div>`}
      <section><h2>${a.upcoming ? 'O que você vai fazer' : 'Serviços'}</h2><div class="card"><div class="with">${ava(pro)}<div class="grow"><span class="small muted">Profissional</span><h3>${a.pro}</h3></div><span class="small muted num">${mins} min</span></div>
      <ol class="timeline">${steps.map(i => h`<li><span class="num">${hm(i.at)}</span><div class="grow"><h3>${plain(i.name)}</h3><p class="small muted">${i.minutes} min, até ${hm(i.at + i.minutes)}</p>${a.upcoming && a.starts_in > 0 && a.items.length > 1 && h`<button type="button" class="take" data-act="take" data-id="${a.id}" data-v="${i.id}" data-name="${plain(i.name)}" aria-label="Cancelar só ${plain(i.name)}, das ${hm(i.at)}">Cancelar só este</button>`}</div><span class="num">${i.covered_by ? 'Pelo plano' : priceTag(i, money(i.price_cents))}</span></li>`)}</ol>
      <div class="sum"><h3 class="grow">${done ? 'Você pagou' : 'Total'}</h3><strong class="num">${money(done ? a.paid_cents : table)}</strong></div></div>
      ${a.upcoming && h`<p class="small muted">Você paga na barbearia${shop.payments.length ? ': ' + shop.payments.map(k => PAY[k].toLowerCase()).join(', ') : ''}.${cover ? ` Seu plano ${cover.name} pode cobrir parte deste valor.` : ''}${points ? ` Este atendimento vale ${plural(points, 'ponto', 'pontos')}.` : ''}</p>`}</section>
      ${a.cuts.length > 0 && h`<section><h2>Fotos do corte</h2><div class="shots">${a.cuts.map((id, i) => h`<button type="button" data-act="shot" data-id="${id}" aria-label="Abrir foto ${i + 1}"><img alt="" data-api="/api/cut-photo/${id}"></button>`)}</div><p class="small muted">Só você e a barbearia veem. Toque em uma foto para abrir ou apagar.</p></section>`}
      ${a.upcoming && h`<section><h2>Lembretes</h2><div class="card"><div class="facts alerts"><span>${a.reminders.length ? 'Avisar ' + whenList(a.reminders) : 'Sem avisos'}</span>${btn('remindEdit', 'Mudar', 'plain', { id: a.id })}</div><a class="btn line wide" href="/api/appointments/${a.id}/ics" download>Pôr na agenda do celular</a></div></section>`}
      ${mates.length > 0 && h`<section><h2>Marcado junto</h2><div class="menu">${mates.map(x => h`<a href="#horario/${x.id}"><span class="grow"><h3>${hm(x.start_min)}</h3><span class="small muted">${names(x)} com ${x.pro}</span></span></a>`)}</div></section>`}
      ${(shop.address || shop.phone) && h`<section><h2>Onde</h2><div class="card"><h3>${shop.name || 'A barbearia'}</h3>${shop.address && h`<p class="muted">${shop.address}</p>`}<div class="row actions">${shop.address && h`<a class="btn line" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.address)}">Como chegar</a>`}${shop.phone && h`<a class="btn line" href="tel:${shop.phone.replace(/[^\d+]/g, '')}">Ligar</a>`}</div></div></section>`}
      <div class="actions">${a.upcoming ? a.starts_in > 0 && btn('cancel', 'Cancelar horário', 'soft danger wide', { id: a.id }) : h`<button type="button" class="btn main wide" data-act="again" data-pro="${a.pro}" data-names="${a.items.map(i => i.name).join('|')}">Marcar de novo</button>`}</div>`);
  },
  async horarios() {
    const [o, c] = await Promise.all([api('GET', '/overview'), api('GET', '/catalog')]), up = o.appointments.filter(a => a.upcoming).reverse(), past = o.appointments.filter(a => !a.upcoming);
    const st = { done: 'Atendido', cancelled: 'Cancelado', noshow: 'Não compareceu', booked: 'Aguardando baixa' }; upcoming = up.length;
    const face = n => ava(c.pros.find(p => p.name === n) || { name: n }), leaf = d => h`<div class="leaf"><b class="num">${+d.slice(8)}</b><span>${date(d, { month: 'short' }).replace('.', '')}</span></div>`;
    const months = [...new Set(past.map(a => a.day.slice(0, 7)))];
    return shell('horarios', h`<h1>Seus horários</h1><section><h2>Marcados</h2>${up.length ? up.map(a => h`<div class="appt visit"><a class="open" href="#horario/${a.id}"><div class="top">${leaf(a.day)}<div class="grow"><p class="small muted">${longDay(a.day)}</p><p class="at num">${hm(a.start_min)}</p><p class="small muted">Até ${hm(a.end_min)}</p></div></div>
      <div class="who">${face(a.pro)}<div class="grow"><h3>${names(a)}</h3><p class="small muted">com ${a.pro}</p></div><strong class="num">${money(a.items.reduce((n, i) => n + i.price_cents, 0))}</strong></div><span class="see">Ver detalhes</span></a>
      <div class="facts">${presence(a)}${until(a)}</div>${!a.confirmed && h`<div class="actions">${btn('confirm', 'Confirmar presença', 'main wide', { id: a.id })}</div>`}
      <div class="facts alerts"><span class="muted">${a.reminders.length ? 'Avisar ' + whenList(a.reminders) : 'Sem avisos'}</span>${btn('remindEdit', 'Mudar', 'plain', { id: a.id })}</div>
      <div class="row actions"><a class="btn line" href="/api/appointments/${a.id}/ics" download>Pôr na agenda</a>${a.starts_in > 0 && btn('cancel', 'Cancelar', 'soft danger', { id: a.id })}</div></div>`) : h`<div class="appt visit"><p class="muted">Nenhum horário marcado.</p><a class="btn main wide actions" href="#agendar">Escolher horário</a></div>`}</section>
      <section><h2>Histórico</h2>${months.length ? months.map(m => h`<h3 class="month">${cap(date(m + '-01', { month: 'long', year: 'numeric' }))}</h3><ul class="list past">${past.filter(a => a.day.startsWith(m)).map(a => h`<li class="${a.status}"><a class="open past-row" href="#horario/${a.id}">${leaf(a.day)}<div class="grow"><h3>${names(a)}</h3><p class="small muted">${hm(a.start_min)}, com ${a.pro}</p></div><div class="small status ${a.status}">${a.status === 'done' && h`<strong class="num">${a.paid_cents ? money(a.paid_cents) : 'Pelo plano'}</strong><br>`}${st[a.status]}</div></a></li>`)}</ul>`) : h`<p class="muted">Nenhum atendimento ainda.</p>`}</section>`);
  },

  async clube() {
    const [o, c] = await Promise.all([api('GET', '/overview'), api('GET', '/catalog')]), next = c.rewards.find(r => r.cost > o.points);
    const live = o.purchases.filter(p => p.status === 'pending' || p.expires >= cfg.today);
    return shell('clube', h`<h1>Clube</h1><section class="panel"><p>Seus pontos</p><p class="big num">${o.points}</p>${next && h`<progress class="meter" max="${next.cost}" value="${o.points}" aria-label="Pontos para o próximo prêmio"></progress><p class="small muted">Faltam ${next.cost - o.points} para: ${next.name}</p>`}</section>
      <section><h2>Prêmios</h2><ul class="list">${c.rewards.map(r => h`<li><div class="grow"><h3>${r.name}</h3><p class="small muted">${r.cost} pontos</p></div><button type="button" class="btn line" data-act="redeem" data-id="${r.id}" data-name="${r.name}" data-cost="${r.cost}" ${new Raw(r.cost > o.points ? 'disabled' : '')}>Trocar</button></li>`)}</ul>
      ${o.redemptions.some(r => !r.delivered) && h`<div class="panel"><h3>Para retirar no balcão</h3>${o.redemptions.filter(r => !r.delivered).map(r => h`<p>${r.name} (troca nº ${r.id})</p>`)}</div>`}</section>
      ${live.length > 0 && h`<section><h2>Seus planos</h2>${live.map(p => h`<div class="panel"><h3>${p.name}</h3>${p.status === 'pending' ? h`<p>Pague ${money(p.price_cents)} na barbearia para ativar.</p>` : h`<p>${p.remaining} de ${p.credits} usos de ${coverText(p)}, até ${shortDay(p.expires)}</p>`}</div>`)}</section>`}
      ${o.ledger.length > 0 && h`<section><h2>Histórico de pontos</h2><ul class="list">${o.ledger.slice(0, 12).map(l => h`<li><div class="grow"><h3>${l.reason}</h3><p class="small muted">${new Date(l.created).toLocaleDateString('pt-BR')}</p></div><strong class="num">${l.delta > 0 ? '+' : '−'}${Math.abs(l.delta)}</strong></li>`)}</ul></section>`}
      <section><h2>Planos à venda</h2>${!c.plans.length && h`<p class="muted">Nenhum plano à venda no momento.</p>`}<ul class="list">${c.plans.map(p => h`<li><div class="grow"><h3>${p.name}</h3><p class="small muted">${p.kind === 'subscription' ? 'Assinatura' : 'Pacote'}: ${p.credits} usos de ${coverText(p)} em ${p.days} dias</p><p class="num">${money(p.price_cents)}</p></div>${btn('plan', 'Pedir', 'line', { id: p.id, name: p.name, price: p.price_cents })}</li>`)}</ul></section>`);
  },

  async conta() {
    const client = user.role === 'client', [o, c] = client ? await Promise.all([api('GET', '/overview'), api('GET', '/catalog')]) : [], fav = c?.pros.find(p => p.id === user.fav_pro);
    const row = (ic, t, s) => h`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ic}"/></svg><span class="grow"><h3>${t}</h3><span class="small muted">${s}</span></span><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`;
    const link = (to, ic, t, s) => h`<a href="#conta/${to}">${row(ic, t, s)}</a>`, group = (t, body) => h`<section><h2>${t}</h2><div class="menu">${body}</div></section>`;
    const form = (name, body, label, cls = 'main') => h`<form data-form="${name}">${body}<p class="err" role="alert"></p><button class="btn wide ${cls}">${label}</button></form>`, now = () => field('current', 'Senha atual', { type: 'password', autocomplete: 'current-password' });
    const choice = (name, title, on, l) => h`<fieldset class="choice"><legend>${title}</legend>${l.map(([v, n]) => h`<label><input type="radio" name="${name}" value="${v}" ${new Raw(String(on) === String(v) ? 'checked' : '')}><span>${n}</span></label>`)}</fieldset>`;
    const born = user.birthday ? date(user.birthday, { day: 'numeric', month: 'long', year: 'numeric' }) : 'Não informada';
    // Cada item do Perfil abre em uma tela própria: #conta/nome, #conta/senha...
    const pages = {
      nome: () => ['Nome', 'É assim que a barbearia chama você.', form('me', field('name', 'Nome', { value: user.name, minlength: 2, autocomplete: 'name' }), 'Salvar nome')],
      celular: () => ['Celular', 'Para a barbearia falar com você sobre o horário.', form('me', field('phone', 'Celular com DDD', { type: 'tel', value: user.phone, autocomplete: 'tel' }), 'Salvar celular')],
      nascimento: client && (() => ['Data de nascimento', 'Você pode deixar em branco.', form('me', field('birthday', 'Data de nascimento', { type: 'date', value: user.birthday, max: cfg.today, required: null }), 'Salvar data')]),
      email: () => ['E-mail', 'Você usa este e-mail para entrar no app.', form('email', [field('email', 'Novo e-mail', { type: 'email', value: user.email, autocomplete: 'email' }), now()], 'Trocar e-mail')],
      favorito: client && (() => ['Profissional favorito', 'Já vem escolhido quando você agenda.', form('fav', choice('fav_pro', 'Profissional', fav ? fav.id : 0, [[0, 'Sem preferência'], ...c.pros.map(p => [p.id, p.name])]), 'Salvar favorito')]),
      observacoes: client && (() => ['Observações', 'A barbearia vê isto junto do seu horário.', form('note', h`<label>Como você gosta do corte, alergias<textarea name="note" rows="6" maxlength="300">${user.note}</textarea></label>`, 'Salvar observações')]),
      gastos: client && (() => ['Gastos', 'Quanto você gastou em cada mês.', o.spending.length ? h`<div class="card"><ul class="list">${o.spending.map(s => h`<li><div class="grow"><h3>${cap(date(s.month + '-01', { month: 'long', year: 'numeric' }))}</h3><p class="small muted">Atendimentos ${money(s.visits)}${s.plans ? ', planos ' + money(s.plans) : ''}</p></div><strong class="num">${money(s.visits + s.plans)}</strong></li>`)}</ul></div>` : h`<p class="muted">Seus gastos aparecem depois do primeiro atendimento.</p>`]),
      lembretes: client && (() => ['Lembretes', 'Esta é a sua escolha padrão. Ao agendar, você pode mudar só naquele horário.', h`${form('reminders', remindBoxes(user.reminders), 'Salvar lembretes')}
        <p class="small muted">Os avisos aparecem enquanto o app estiver aberto.</p>${canNotify() ? Notification.permission === 'granted' ? h`<p class="seal yes">Notificações ligadas neste aparelho</p>` : Notification.permission === 'denied' ? h`<p class="muted">As notificações estão bloqueadas nas configurações do navegador.</p>` : btn('allow', 'Ligar notificações', 'line wide') : h`<p class="small muted">Neste endereço, o navegador não permite notificações com a tela bloqueada. Toque em Pôr na agenda depois de marcar: o calendário do celular avisa no lugar do app.</p>`}`]),
      tema: () => ['Tema', 'A mudança vale na hora, só neste aparelho.', choice('tema', 'Tema', themePref(), THEMES)],
      letra: () => ['Tamanho da letra', 'A mudança vale na hora, só neste aparelho.', choice('letra', 'Tamanho da letra', letterPref(), LETTERS)],
      senha: () => ['Senha', 'Use 8 caracteres ou mais.', form('password', [now(), field('password', 'Nova senha', { type: 'password', minlength: 8, autocomplete: 'new-password' })], 'Trocar senha')],
      aparelhos: () => ['Outros aparelhos', 'Use se você entrou em um celular ou computador que não é seu.', btn('others', 'Sair dos outros aparelhos', 'main wide')],
      excluir: client && (() => ['Excluir conta', 'Seus horários marcados são cancelados e você perde pontos e planos. Isso não pode ser desfeito.', form('erase', now(), 'Excluir minha conta', 'soft danger')]),
    };
    const page = Object.hasOwn(pages, sub()) && pages[sub()] && pages[sub()]();
    if (page) return shell('conta', h`<div class="page"><button type="button" class="round" data-act="back" aria-label="Voltar para o Perfil"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><h1>${page[0]}</h1><p class="lead">${page[1]}</p>${page[2]}</div>`);
    const person = 'M12 12a4 4 0 100-8 4 4 0 000 8zM5 20a7 7 0 0114 0', done = o?.appointments.filter(x => x.status === 'done').length;
    return shell('conta', h`<div class="me">${user.photo ? h`<img class="ava" alt="" data-api="/api/me/photo?v=${user.photo}">` : h`<span class="ava" aria-hidden="true">${user.name[0]}</span>`}<div class="grow"><h1>${user.name}</h1><p class="muted">${user.email}</p><div class="row">${photoBtns('me', user.id, user.photo)}</div></div></div>
      ${client && h`<div class="nums"><div><strong class="num">${done}</strong><span class="small muted">${done === 1 ? 'visita' : 'visitas'}</span></div><a href="#clube"><strong class="num">${o.points}</strong><span class="small muted">pontos</span></a><div><strong class="num">${o.appointments.filter(x => x.upcoming).length}</strong><span class="small muted">por vir</span></div></div>`}
      ${group('Dados pessoais', [link('nome', person, 'Nome', user.name), link('celular', 'M8 3h8v18H8zM11 18h2', 'Celular', user.phone || 'Não informado'), client && link('nascimento', 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4', 'Data de nascimento', born), link('email', 'M4 6h16v12H4zM4 7l8 6 8-6', 'E-mail', user.email)])}
      ${client && group('No atendimento', [link('favorito', 'M12 3l2.700 5.600 6.300.900-4.500 4.300 1 6.200-5.500-2.900L6.500 20l1-6.200L3 9.500l6.300-.900z', 'Profissional favorito', fav ? fav.name : 'Sem preferência'), link('observacoes', 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5', 'Observações para o barbeiro', user.note || 'Como você gosta do corte, alergias'), link('gastos', 'M5 20V10M12 20V4M19 20v-7', 'Gastos', 'Quanto você gastou em cada mês')])}
      ${group('Preferências', [client && link('lembretes', 'M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4', 'Lembretes', whenList(user.reminders) || 'Desligados'), link('tema', 'M20 14A8 8 0 1110 4a6.500 6.500 0 0010 10z', 'Tema', THEMES.find(t => t[0] === themePref())?.[1]), link('letra', 'M4 19l5-13 5 13M6 15h6M16 19v-7M13.500 12h5', 'Tamanho da letra', LETTERS.find(t => t[0] === letterPref())?.[1])])}
      ${group('Segurança', [link('senha', 'M6 11h12v9H6zM9 11V8a3 3 0 016 0v3', 'Senha', 'Troque quando quiser'), link('aparelhos', 'M4 5h16v11H4zM9 20h6M12 16v4', 'Outros aparelhos', 'Sair da conta em todos, menos neste'), client && link('excluir', 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', 'Excluir conta', 'Apaga seus dados pessoais')])}
      <section>${btn('logout', 'Sair da conta', 'soft danger wide')}</section>`);
  },

  async agenda() {
    const n = seq, d = await api('GET', '/admin/day?day=' + (agendaDay || cfg.today)); if (n !== seq) return; agendaDay = d.day; cfg.today = d.today;
    const st = { done: 'Atendido', noshow: 'Não compareceu' }, open = d.appointments.filter(a => a.status === 'booked'), total = d.appointments.filter(a => a.status !== 'noshow').reduce((n, a) => n + (a.status === 'done' ? a.paid_cents : a.items.reduce((m, i) => m + i.price_cents, 0)), 0);
    const first = plus(d.day, -((new Date(d.day + 'T12:00').getDay() + 6) % 7)), week = [0, 1, 2, 3, 4, 5, 6].map(n => plus(first, n));
    return shell('agenda', h`<div class="day-head"><div class="grow"><h1>${longDay(d.day)}</h1><p class="muted">${cap(date(d.day, { day: 'numeric', month: 'long' }))}</p></div>${d.day !== d.today && btn('today', 'Hoje', 'line mini')}${[[-7, 'Semana anterior', 'M15 5l-7 7 7 7'], [7, 'Próxima semana', 'M9 5l7 7-7 7']].map(([v, l, p]) => h`<button type="button" class="round" data-act="shift" data-v="${v}" aria-label="${l}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg></button>`)}</div>
      <div class="week-pick" role="group" aria-label="Dia da agenda">${week.map(x => h`<button type="button" data-act="toDay" data-v="${x}" aria-pressed="${String(x === d.day)}" class="${x === d.today ? 'now' : ''}" aria-label="${longDay(x)}"><span>${date(x, { weekday: 'short' }).slice(0, 3)}</span><strong class="num">${+x.slice(8)}</strong></button>`)}</div>
      <div class="nums day-nums"><div><strong class="num">${d.appointments.length}</strong><span class="small muted">${d.appointments.length === 1 ? 'atendimento' : 'atendimentos'}</span></div><div><strong class="num">${open.filter(a => a.confirmed).length}<small> de ${open.length}</small></strong><span class="small muted">confirmados</span></div><div><strong class="num">${money(total).replace(',00', '')}</strong><span class="small muted">em serviços</span></div></div>
      ${d.day >= d.today && d.pros.length > 0 && h`<div class="actions">${btn('newFor', 'Marcar horário', 'main wide', { id: 0 })}</div>`}
      <section class="agenda">${d.pros.map(p => { const list = [...d.appointments.filter(a => a.pro_id === p.id), ...d.blocks.filter(b => b.pro_id === p.id).map(b => ({ ...b, block: true }))].sort((a, b) => a.start_min - b.start_min);
        return h`<div><div class="pro-head">${ava(p)}<h2>${p.name}</h2>${!list.length && h`<span class="muted small">Agenda livre</span>`}</div>${list.length ? list.map(a => a.block ? h`<div class="appt block"><h3 class="num">${hm(a.start_min)} a ${hm(a.end_min)}</h3><p>${a.reason || 'Bloqueado'}</p></div>` : h`<div class="appt ${a.status}"><div class="at"><strong class="num">${hm(a.start_min)}</strong><span class="small muted num">até ${hm(a.end_min)}</span></div><div class="guest">${a.photo && h`<img class="ava" alt="" data-api="/api/admin/client-photo/${a.user_id}?v=${a.photo}">`}<strong class="grow">${a.client}</strong>${a.phone && h`<a class="btn line mini" href="tel:${a.phone}" aria-label="Ligar para ${a.client}">Ligar</a>`}</div>${a.birthday && a.birthday.slice(5) === a.day.slice(5) && h`<p class="seal yes">Faz aniversário neste dia</p>`}${a.note && h`<p class="note-box">${a.note}</p>`}<a class="btn line mini cuts-link" href="#cliente/${a.user_id}">${a.cut_count ? `Ver cortes (${plural(a.cut_count, 'foto', 'fotos')})` : 'Histórico de cortes'}</a><p class="muted">${names(a)}, ${money(a.items.reduce((n, i) => n + i.price_cents, 0))}</p>
          ${a.status === 'booked' ? h`<div class="facts">${presence(a, 'Aguardando confirmação')}</div><div class="row actions">${!a.confirmed && btn('confirmFor', 'Cliente confirmou', 'line', { id: a.id })}${a.day <= d.today && [btn('appt', 'Concluir', '', { id: a.id, to: 'complete' }), h`<span data-from="${a.begins}" ${new Raw(a.begins > Date.now() ? 'hidden' : '')}>${btn('appt', 'Faltou', 'plain', { id: a.id, to: 'noshow' })}</span>`]}<a class="btn plain" href="#mudar/${a.id}">Mudar horário</a>${btn('appt', 'Cancelar', 'plain danger', { id: a.id, to: 'cancel' })}</div>` : h`<p>${st[a.status]}${a.status === 'done' && ', recebido ' + money(a.paid_cents) + (a.method ? ' em ' + BY[a.method].toLowerCase() : '')}</p>`}</div>`) : ''}</div>`; })}</section>`);
  },
  // Ficha do cliente: como foram os últimos cortes, com qualquer barbeiro.
  async cliente() {
    const { client: u, cuts } = await api('GET', '/admin/client/' + (+sub() || 0)), last = cuts.find(a => a.cuts.length), seen = cuts.filter(a => a.status === 'done').length;
    const grid = a => a.cuts.length > 0 && h`<div class="shots">${a.cuts.map((id, i) => h`<button type="button" data-act="shot" data-id="${id}" ${new Raw(user.pro_id && user.pro_id !== a.pro_id ? 'data-only' : '')} aria-label="Abrir foto ${i + 1} de ${shortDay(a.day)}"><img alt="" data-api="/api/cut-photo/${id}"></button>`)}</div>`;
    return shell('agenda', h`<div class="page folder"><button type="button" class="round" data-act="back" aria-label="Voltar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
      <div class="guest">${u.photo ? h`<img class="ava" alt="" data-api="/api/admin/client-photo/${u.id}?v=${u.photo}">` : h`<span class="ava" aria-hidden="true">${u.name[0]}</span>`}<div class="grow"><h1>${u.name}</h1><p class="muted">${seen ? plural(seen, 'atendimento', 'atendimentos') : 'Primeira visita'}</p></div>${u.phone && h`<a class="btn line mini" href="tel:${u.phone}" aria-label="Ligar para ${u.name}">Ligar</a>`}</div>
      <div class="row actions">${btn('newFor', 'Marcar horário', 'main', { id: u.id })}${u.phone && h`<a class="btn line" target="_blank" rel="noopener noreferrer" href="${wa(u.phone)}">WhatsApp</a>`}${u.walkin === 1 && !user.pro_id && btn('editClient', 'Editar', 'line', { id: u.id, name: u.name, phone: u.phone })}</div>${!user.pro_id && h`<div class="card"><div class="row between"><div class="grow"><h3>${u.barred ? 'Bloqueado para marcar' : 'Pode marcar pelo app'}</h3><p class="small muted">${plural(u.missed, 'falta', 'faltas')} até hoje</p></div>${btn('clientDo', u.barred ? 'Liberar' : 'Bloquear', u.barred ? 'line mini' : 'plain danger', { id: u.id, to: u.barred ? 'free' : 'block' })}</div><div class="row between split"><div class="grow"><h3>${u.no_promo ? 'Não recebe divulgação' : 'Recebe divulgação'}</h3></div>${btn('clientDo', u.no_promo ? 'Voltar a enviar' : 'Não enviar', 'line mini', { id: u.id, to: u.no_promo ? 'unmute' : 'mute' })}</div></div>`}${u.note && h`<p class="note-box">${u.note}</p>`}
      ${last && h`<section><h2>Último corte com foto</h2><button type="button" class="hero" data-act="shot" data-id="${last.cuts[0]}" ${new Raw(user.pro_id && user.pro_id !== last.pro_id ? 'data-only' : '')} aria-label="Abrir a foto do último corte"><img alt="" data-api="/api/cut-photo/${last.cuts[0]}"></button><p class="muted">${cap(date(last.day, { day: 'numeric', month: 'long' }))}, com ${last.pro}</p>${last.cut_note && h`<p class="note-box">${last.cut_note}</p>`}</section>`}
      <section><h2>Histórico</h2>${cuts.length ? cuts.map(a => h`<div class="card cut"><h3>${names(a)}</h3><p class="small muted">${cap(date(a.day, { day: 'numeric', month: 'long', year: 'numeric' }))}, com ${a.pro}${a.status === 'booked' ? ', ainda não concluído' : ''}</p>${grid(a)}${a.cut_note && h`<p class="note-box">${a.cut_note}</p>`}${(!user.pro_id || user.pro_id === a.pro_id) && h`<div class="row actions">${a.cuts.length < 6 && btn('cutPhoto', 'Pôr foto', 'line', { id: a.id })}${btn('cutNote', a.cut_note ? 'Mudar anotação' : 'Anotar como foi', 'plain', { id: a.id })}</div>`}</div>`) : h`<p class="muted">Nenhum atendimento até hoje. As fotos entram a partir do dia do corte.</p>`}</section>
      <p class="small muted">Peça ao cliente antes de fotografar. Ele também vê as fotos no app e pode apagar.</p></div>`, 'cliente');
  },
  async balcao() {
    const d = await api('GET', '/admin/counter');
    const box = (title, l, body, none) => h`<section><div class="sec-head"><h2>${title}</h2>${l.length > 0 && h`<span class="count num">${l.length}</span>`}</div>${l.length ? l.map(x => h`<div class="desk"><div class="guest"><span class="ava" aria-hidden="true">${x.client[0]}</span><div class="grow"><h3>${x.client}</h3><p class="small muted">${body(x)[0]}</p></div>${body(x)[1]}</div><div class="row actions">${body(x)[2]}</div></div>`) : h`<div class="desk calm"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg><p class="muted">${none}</p></div>`}</section>`;
    return shell('gestao', h`<div class="page">${backTo('Gestão')}<h1>Planos e prêmios</h1><p class="lead">O que receber e o que entregar.</p>${box('Planos a receber', d.purchases, p => [p.name, h`<strong class="num price">${money(p.price_cents)}</strong>`, [btn('purchase', 'Recebi, ativar', 'main', { id: p.id, to: 'confirm' }), btn('purchase', 'Recusar', 'line danger', { id: p.id, to: 'cancel' })]], 'Nenhum plano esperando pagamento.')}
      ${box('Prêmios a entregar', d.redemptions, r => [h`${r.name}, troca nº ${r.id}`, '', btn('deliver', 'Entreguei', 'main', { id: r.id })], 'Nenhum prêmio esperando entrega.')}</div>`, 'gestor');
  },
  async gestao() {
    if (sub() === 'balcao') return views.balcao(); if (sub() === 'ganhos') return views.ganhos(); if (sub()) return (manage[sub()] || manage.clientes)();
    const [k, c, l, f] = await Promise.all([api('GET', '/admin/counter'), api('GET', '/admin/cash'), api('GET', '/admin/clients'), api('GET', '/admin/finance')]), wait = k.purchases.length + k.redemptions.length, gone = l.clients.filter(x => away(x, l.today)).length;
    const item = (href, path, t, sub, n) => h`<a href="#${href}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg><span class="grow"><h3>${t}</h3><span class="small muted">${sub}</span></span>${n > 0 && h`<span class="count num">${n}</span>`}${CHEV}</a>`;
    return shell('gestao', h`<h1>Gestão</h1><p class="lead">O dia a dia da barbearia.</p><div class="actions">${btn('newFor', 'Marcar horário para um cliente', 'main wide', { id: 0 })}</div>
      <section><h2>Financeiro</h2><div class="menu hub">${item('gestao/financeiro', 'M4 20V4M4 20h16M8 15l4-5 3 3 5-7', 'Resultado do mês', (f.profit < 0 ? 'Prejuízo de ' : 'Lucro de ') + money(Math.abs(f.profit)))}
      ${item('gestao/ganhos', 'M5 20v-7M12 20V5M19 20v-10', 'Ganhos', 'Por dia, semana e mês')}
      ${item('gestao/relatorios', 'M4 4h16v16H4zM8 16v-4M12 16V8M16 16v-6', 'Relatórios', 'Serviços, horários cheios e faltas')}
      ${item('gestao/caixa', 'M3 7h18v11H3zM12 15a2.500 2.500 0 100-5 2.500 2.500 0 000 5zM6 10v.01M18 15v.01', 'Caixa do dia', `${money(c.total)} hoje${c.closing ? ', fechado' : ''}`)}
      ${item('gestao/despesas', 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', 'Despesas', f.open.n ? plural(f.open.n, 'conta em aberto', 'contas em aberto') + ', ' + money(f.open.cents) : 'Nada em aberto', f.open.late)}
      <button type="button" class="line-item" data-act="sheet"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M8 11l4 4 4-4M5 20h14"/></svg><span class="grow"><h3>Planilha do mês</h3><span class="small muted">Para o contador</span></span>${CHEV}</button></div></section>
      <section><h2>Equipe</h2><div class="menu hub">${item('gestao/equipe', 'M12 11a4 4 0 100-8 4 4 0 000 8zM5 21a7 7 0 0114 0M16 16.500h4', 'Pagamento de funcionários', 'Salário, vales, bônus e comissão')}
      ${item('gestao/comissao', 'M6 18L18 6M7.500 9a2 2 0 100-4 2 2 0 000 4zM16.500 19a2 2 0 100-4 2 2 0 000 4z', 'Comissões', 'Quanto pagar a cada barbeiro')}
      ${item('gestao/precos', 'M4 12l8-8h8v8l-8 8zM16 8v.01', 'Preços por barbeiro', 'Quanto cada um cobra')}</div></section>
      <section><h2>Estoque</h2><div class="menu hub">${item('gestao/estoque', 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9', 'Estoque de produtos', f.low ? plural(f.low, 'produto acabando', 'produtos acabando') : 'Pomada, gel e outros', f.low)}</div></section>
      <section><h2>Clientes e marketing</h2><div class="menu hub">${item('gestao/promocoes', 'M4 12l8-8h8v8l-8 8zM16 8v.01', 'Promoções', f.promos ? plural(f.promos, 'ativa ou agendada', 'ativas ou agendadas') : 'Crie um desconto')}
      ${item('gestao/divulgar', 'M4 10v4h4l8 5V5l-8 5zM19 9a4 4 0 010 6', 'Divulgação', 'Mensagem pronta para cada cliente')}
      ${item('gestao/clientes', 'M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM3 20a6 6 0 0112 0M16 4.500a3.500 3.500 0 010 6.500M18 14.500a6 6 0 013 5.500', 'Clientes', plural(l.clients.length, 'cadastrado', 'cadastrados') + (gone ? ', ' + plural(gone, 'sumido', 'sumidos') : ''))}
      ${item('gestao/balcao', 'M4 9h16v11H4zM3 6h18v3H3zM12 6v14M12 6c-4 0-4-4-1.500-3S12 6 12 6zM12 6c4 0 4-4 1.500-3S12 6 12 6z', 'Planos e prêmios', wait ? 'Esperando você' : 'Nada pendente', wait)}</div></section>
      <section><h2>Administração</h2><div class="menu hub">${item('gestao/regras', 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3', 'Regras e meta', 'Cancelamento, faltas e meta do mês')}
      ${item('ajustes', 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', 'Cadastros', 'Serviços, equipe, preços e barbearia')}</div></section>`);
  },
  // Marca pelo cliente
  async novo() {
    const [c, l] = await Promise.all([api('GET', '/catalog'), api('GET', '/admin/clients')]), id = +sub() || 0; if (nb.route !== id) nb = { ...freshBook(), route: id, client: id || null, day: agendaDay > c.now.day ? agendaDay : c.now.day };
    const who = l.clients.find(x => x.id === nb.client), sv = c.services.filter(x => nb.services.includes(x.id)), pros = c.pros.filter(p => (!user.pro_id || p.id === user.pro_id) && sv.every(x => x.pros.includes(p.id))); nb.services = sv.map(x => x.id);
    if (!pros.some(p => p.id === nb.pro)) nb.pro = pros[0]?.id ?? null; const slots = sv.length && nb.pro ? (await api('GET', `/slots?services=${nb.services}&pro=${nb.pro}&day=${nb.day}`)).slots : []; if (!slots.includes(nb.start)) nb.start = null;
    return shell('agenda', h`<div class="page folder">${backTo('a Agenda')}<h1>Marcar horário</h1><p class="lead">Para quem ligou, chamou no WhatsApp ou chegou na hora.</p>
      <section><h2>Cliente</h2>${who ? h`<div class="card person"><span class="ava" aria-hidden="true">${who.name[0]}</span><div class="grow"><h3>${who.name}</h3><span class="small muted">${phoneText(who.phone)}</span></div>${btn('nbWho', 'Trocar', 'plain', { v: 0 })}</div>` : h`
        <div class="parts" role="group" aria-label="Cliente">${[['', 'Já é cliente'], ['1', 'Cliente novo']].map(([v, n]) => h`<button type="button" data-act="nbNew" data-v="${v}" aria-pressed="${String(nb.fresh === !!v)}">${n}</button>`)}</div>
        ${nb.fresh ? h`<div class="fields">${field('n', 'Nome', { 'data-nb': 'name', value: nb.name, autocomplete: 'off', maxlength: 80 })}${field('p', 'Celular com DDD (opcional)', { type: 'tel', 'data-nb': 'phone', value: nb.phone, autocomplete: 'off', required: null })}</div>`
        : h`<input type="search" data-nb="q" value="${nb.q}" placeholder="Buscar por nome ou celular" aria-label="Buscar cliente"><div class="menu picks" data-clis="novo">${l.clients.map(x => h`<button type="button" class="line-item" data-cli="${fold(x.name)} ${x.phone}" data-act="nbWho" data-v="${x.id}"><span class="grow"><h3>${x.name}</h3><span class="small muted">${phoneText(x.phone)}</span></span></button>`)}</div><p class="muted" id="semcli" hidden>Ninguém com esse nome. Toque em Cliente novo.</p>`}`}</section>
      <section><h2>Serviços</h2><div class="chips" role="group" aria-label="Serviços">${c.services.map(x => h`<button type="button" data-act="nbService" data-v="${x.id}" aria-pressed="${String(nb.services.includes(x.id))}">${x.name}, ${money(priceOn(c.promos, x, nb.day, nb.pro))}</button>`)}</div></section>
      ${!sv.length ? h`<p class="muted actions">Escolha um serviço para ver os horários.</p>` : !pros.length ? h`<p class="muted actions">Nenhum profissional faz todos esses serviços.</p>` : h`${whenPick(c.week, pros, nb, slots, 'nb')}
      <section><label>Ou outra hora, para encaixe<input type="time" data-nb="t" value="${nb.t}"></label><p class="small muted">Use se a hora não está na lista. O app só recusa se já houver alguém ou se for fora do expediente.</p></section>
      <div class="actions">${btn('nbSave', 'Marcar horário', 'main wide')}</div>`}</div>`, 'novo');
  },
  async mudar() {
    const id = +sub() || 0; if (mv.id !== id) mv = { id, pro: null, day: null, start: null };
    const n = seq, d = await api('GET', `/admin/moves/${id}?pro=${mv.pro || ''}&day=${mv.day || ''}`), a = d.appt; if (n !== seq) return; mv.pro = d.pro; mv.day = d.day; if (!d.slots.includes(mv.start)) mv.start = null;
    return shell('agenda', h`<div class="page folder">${backTo('a Agenda')}<h1>Mudar horário</h1><p class="lead">${a.client}, ${names(a)}. Hoje está em ${longDay(a.day).toLowerCase()}, às ${hm(a.start_min)}, com ${a.pro_name}.</p>${whenPick(d.week, d.pros, mv, d.slots, 'mv')}
      <div class="actions">${btn('mvSave', 'Salvar novo horário', 'main wide')}</div><p class="small muted actions">O app não avisa o cliente. Combine com ele antes.</p></div>`, 'novo');
  },
  async ganhos() {
    const n = seq, d = await api('GET', `/admin/earnings?period=${earn.period}&day=${earn.day || cfg.today}`); if (n !== seq) return; earn.day = d.day; cfg.today = d.today;
    const sum = (l, k) => l.reduce((n, x) => n + x[k], 0), visits = sum(d.days, 'visits'), plans = sum(d.days, 'plans'), sold = sum(d.days, 'sales'), count = sum(d.days, 'count'), here = d.from <= d.today && d.to >= d.today;
    const dm = x => date(x, { day: 'numeric', month: 'long' }), title = { day: () => longDay(d.day), week: () => here ? 'Esta semana' : `${+d.from.slice(8)} a ${+d.to.slice(8)} ${date(d.to, { month: 'short' }).replace('.', '')}`, month: () => cap(date(d.from, { month: 'long' })) }[d.period]();
    const under = { day: cap(dm(d.day)), week: here ? `${dm(d.from)} a ${dm(d.to)}` : cap(date(d.to, { month: 'long', year: 'numeric' })), month: here ? 'Este mês' : d.from.slice(0, 4) }[d.period];
    // Na semana, uma barra por dia. No mês, uma por semana.
    const bars = []; for (const x of d.days) { const w = new Date(x.day + 'T12:00').getDay(); if (d.period === 'week' || !bars.length || w === 1) bars.push({ from: x.day, to: x.day, cents: 0 }); const b = bars.at(-1); b.to = x.day; b.cents += x.visits + x.plans + x.sales; }
    const top = Math.max(...bars.map(b => b.cents)), brief = c => c >= 1e6 ? (c / 1e5).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : Math.round(c / 100).toLocaleString('pt-BR');
    const steps = [['day', 'Dia'], ['week', 'Semana'], ['month', 'Mês']], arrow = (v, l, p) => h`<button type="button" class="round" data-act="earnShift" data-v="${v}" aria-label="${l}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg></button>`;
    return shell('gestao', h`<div class="page">${backTo('Gestão')}<div class="day-head"><div class="grow"><h1>${title}</h1><p class="muted">${under}</p></div>${!here && btn('earnNow', 'Hoje', 'line mini')}${arrow(-1, 'Período anterior', 'M15 5l-7 7 7 7')}${arrow(1, 'Próximo período', 'M9 5l7 7-7 7')}</div>
      <div class="parts" role="group" aria-label="Período">${steps.map(([k, n]) => h`<button type="button" data-act="earnBy" data-v="${k}" aria-pressed="${String(k === d.period)}">${n}</button>`)}</div>
      <div class="card earn"><p class="muted">Recebido</p><strong class="total num">${money(visits + plans + sold)}</strong><dl><div><dt>Serviços <span class="muted small">${plural(count, 'atendimento', 'atendimentos')}</span></dt><dd class="num">${money(visits)}</dd></div><div><dt>Planos <span class="muted small">${plural(d.planCount, 'venda', 'vendas')}</span></dt><dd class="num">${money(plans)}</dd></div><div><dt>Produtos <span class="muted small">${plural(d.saleCount, 'vendido', 'vendidos')}</span></dt><dd class="num">${money(sold)}</dd></div></dl></div>
      ${d.to >= d.today && h`<div class="card due"><div class="grow"><h3>Ainda marcado</h3><p class="small muted">${d.expected.n ? plural(d.expected.n, 'horário', 'horários') + ', pelo preço de tabela' : 'Nenhum horário por vir neste período'}</p></div><strong class="num">${money(d.expected.cents)}</strong></div>`}
      ${d.late.n > 0 && h`<div class="card due late"><div class="grow"><h3>${plural(d.late.n, 'horário passou', 'horários passaram')} sem conclusão</h3><p class="small muted">Só entram no recebido depois que você concluir.</p></div>${btn('earnLate', 'Ver', 'line mini', { v: d.late.first })}</div>`}
      ${d.period !== 'day' && h`<section><h2>${d.period === 'week' ? 'Por dia' : 'Por semana'}</h2>${top ? h`<p class="small muted">Recebido em reais. Toque em uma barra para abrir.</p><div class="bars">${bars.map(b => { const wk = d.period === 'week', name = wk ? cap(date(b.from, { weekday: 'long', day: 'numeric', month: 'long' })) : `Semana de ${+b.from.slice(8)} a ${dm(b.to)}`; return h`<button type="button" data-act="earnOpen" data-v="${b.from}" title="${name}: ${money(b.cents)}" aria-label="${name}, ${money(b.cents)}"><span class="track"><b class="num">${b.cents ? brief(b.cents) : ''}</b><i data-h="${Math.round(b.cents / top * 1000) / 10}"></i></span><span class="tick ${b.from <= d.today && b.to >= d.today ? 'now' : ''}">${wk ? date(b.from, { weekday: 'short' }).slice(0, 3) : b.from === b.to ? +b.from.slice(8) : +b.from.slice(8) + ' a ' + +b.to.slice(8)}</span></button>`; })}</div>` : h`<p class="muted">Nada recebido neste período.</p>`}</section>`}
      <section><h2>Por profissional</h2>${d.pros.length ? h`<ul class="list">${d.pros.map(p => h`<li>${ava(p)}<div class="grow"><h3>${p.name}</h3><p class="small muted">${plural(p.n, 'atendimento', 'atendimentos')}</p></div><strong class="num">${money(p.cents)}</strong></li>`)}</ul><p class="small muted">Só serviços. Planos e produtos não entram nesta divisão.</p>` : h`<p class="muted">Nenhum atendimento concluído neste período.</p>`}</section></div>`, 'ganhos');
  },
  async expediente() {
    const mine = !!user.pro_id, id = mine ? user.pro_id : +sub() || 0, d = await api('GET', `/admin/pros/${id}/hours`);
    if (sched.id !== id) sched = { id, w: new Date(d.today + 'T12:00:00Z').getUTCDay(), d }; sched.d = d;
    const r = d.hours.find(x => x.weekday === sched.w), day = dayName(sched.w), on = r && (r.times ?? listOf(r)), all = r && [...new Set([...listOf(r), ...on])].sort((a, b) => a - b), t = (n, l, v, req) => field(n, l, { type: 'time', value: v == null ? '' : hm(v), ...(req ? {} : { required: null }) });
    return shell(mine ? 'expediente' : 'ajustes', h`<div class="${mine ? '' : 'page'} sched">${!mine && h`<button type="button" class="round" data-act="back" aria-label="Voltar para Ajustes"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>`}<h1>${mine ? 'Seus horários' : 'Horários de ' + d.pro.name}</h1><p class="lead">O que ficar ligado aqui aparece para o cliente marcar.</p>
      <div class="week-pick" role="group" aria-label="Dia da semana">${[1, 2, 3, 4, 5, 6, 0].map(w => { const x = d.hours.find(h => h.weekday === w); return h`<button type="button" data-act="schedDay" data-v="${w}" aria-pressed="${String(w === sched.w)}" aria-label="${dayName(w)}"><strong>${dayName(w).slice(0, 3)}</strong><span>${x ? (x.times ?? listOf(x)).length : 'folga'}</span></button>`; })}</div>
      ${!r ? h`<div class="card"><h2>${cap(day)}</h2><p class="muted">Sem atendimento neste dia.</p>${btn('schedOn', 'Atender neste dia', 'main wide')}</div>` : h`
      <section><div class="sec-head"><h2>Lista de ${day}</h2><span class="small muted num">${on.length} de ${all.length}</span></div><p class="small muted">Toque para ligar ou desligar. Salva na hora.</p>
      ${[['Manhã', 0, 720], ['Tarde', 720, 1080], ['Noite', 1080, 1440]].map(([n, a, b]) => [n, all.filter(m => m >= a && m < b)]).filter(p => p[1].length).map(([n, l]) => h`<h3 class="turn">${n}</h3><div class="times">${l.map(m => h`<button type="button" class="slot" data-act="schedTime" data-v="${m}" aria-pressed="${String(on.includes(m))}">${hm(m)}</button>`)}</div>`)}
      <form class="add-time" data-form="schedAdd">${field('t', 'Acrescentar outra hora', { type: 'time' })}<button class="btn line">Acrescentar</button><p class="err" role="alert"></p></form>
      <div class="row actions">${btn('schedCopy', 'Repetir nos outros dias', 'line')}${r.times && btn('schedReset', 'Voltar à lista do intervalo', 'plain')}</div></section>
      <section><h2>Expediente de ${day}</h2><form class="card" data-form="schedBase"><div class="two">${t('s', 'Entrada', r.start_min, true)}${t('e', 'Saída', r.end_min, true)}</div><div class="two">${t('bs', 'Pausa, início', r.break_start)}${t('be', 'Pausa, fim', r.break_end)}</div>
      <label>Um horário a cada<select name="step">${[5, 10, 15, 20, 30, 40, 45, 60].map(n => h`<option value="${n}" ${new Raw(n === r.step ? 'selected' : '')}>${n === 60 ? '1 hora' : n + ' minutos'}</option>`)}</select></label><p class="err" role="alert"></p><button class="btn main wide">Salvar expediente</button></form><div class="actions">${btn('schedOff', 'Não atender neste dia', 'plain danger')}</div></section>`}
      <section><div class="sec-head"><h2>Folgas e bloqueios</h2>${btn('block', 'Nova', 'line mini', { id })}</div>${d.blocks.length ? h`<ul class="list">${d.blocks.map(b => h`<li><div class="grow"><h3>${longDay(b.day)}</h3><p class="small muted">${hm(b.start_min)} a ${hm(b.end_min)}${b.reason ? ', ' + b.reason : ''}</p></div>${btn('remove', 'Remover', 'plain danger', { kind: 'blocks', id: b.id, name: 'este bloqueio' })}</li>`)}</ul>` : h`<p class="muted">Nenhuma folga marcada.</p>`}</section></div>`, 'expediente');
  },
  async ajustes() {
    const d = setup = await api('GET', '/admin/setup');
    const chev = h`<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`;
    const line = (act, data, t, sub, pic) => h`<button type="button" class="line-item" data-act="${act}" ${Object.entries(data).map(([k, v]) => h`data-${k}="${v}" `)}>${pic}<span class="grow"><h3>${t}</h3><span class="small muted">${sub}</span></span>${chev}</button>`;
    const box = (title, act, add, data, rows, none) => h`<section><div class="sec-head"><h2>${title}</h2>${act && btn(act, add, 'line mini', data)}</div>${rows.length ? h`<div class="menu">${rows}</div>` : h`<p class="muted">${none}</p>`}</section>`;
    const sec = (kind, title, add, sub, none) => box(title, 'edit', add, { kind }, d[kind].map(x => line('item', { kind, id: x.id }, x.name, sub(x), kind === 'pros' && ava(x))), none);
    return shell('ajustes', h`<h1>Ajustes</h1><input type="search" id="procura" value="${seekText}" placeholder="Buscar serviço, barbeiro, produto..." aria-label="Buscar em Ajustes" autocomplete="off"><p class="muted" id="procura-n" role="status" hidden></p>${box('Barbearia', '', '', {}, [line('item', { kind: 'shop', id: 1 }, d.shop.name || 'Sua barbearia', d.shop.name ? `${d.shop.address}, ${d.shop.phone}` : 'Preencha nome, endereço e telefone')])}
      ${sec('pros', 'Profissionais', 'Novo', p => proSub(p), 'Nenhum profissional ainda.')}
      ${sec('services', 'Serviços', 'Novo', s => `${s.minutes} min, ${s.price_note === 'from' ? 'a partir de ' : ''}${priceTag(s, money(s.price_cents))}${s.pros.length === d.pros.length ? '' : ', com ' + d.pros.filter(p => s.pros.includes(p.id)).map(p => p.name).join(' e ')}`, 'Nenhum serviço ainda.')}
      ${box('Folgas e bloqueios', 'block', 'Novo', {}, d.blocks.map(b => line('item', { kind: 'blocks', id: b.id }, `${b.pro}, ${shortDay(b.day)}`, `${hm(b.start_min)} a ${hm(b.end_min)}${b.reason ? ', ' + b.reason : ''}`)), 'Nenhum bloqueio.')}
      ${sec('products', 'Produtos no balcão', 'Novo', p => money(p.price_cents), 'Nenhum produto ainda.')}
      ${sec('plans', 'Pacotes e assinaturas', 'Novo', p => p.services.length ? `${p.credits} usos de ${coverText(p)} em ${p.days} dias, ${money(p.price_cents)}` : 'Fora da venda: nenhum serviço da lista atual. Edite e escolha.', 'Nenhum plano ainda.')}
      ${sec('rewards', 'Prêmios', 'Novo', r => `${r.cost} pontos`, 'Nenhum prêmio ainda.')}`);
  },
};
let setup;
const proSub = p => { const n = setup.hours.filter(x => x.pro_id === p.id).length; return n ? `${p.boss ? 'Dono. ' : ''}Atende ${plural(n, 'dia', 'dias')} por semana` : 'Sem expediente: não aparece com horários'; };

function modal(content) { const d = $('#dlg'), was = d.open; d.innerHTML = content; if (!was) d.showModal(); else if (!calm.matches) d.animate([{ opacity: .3, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' }); return d; }
function ask(title, text, yes, danger) {
  return new Promise(res => { const d = modal(h`<h2>${title}</h2><p>${text}</p><div class="row actions"><button class="btn ${danger ? 'line danger' : 'main'}" data-yes>${yes}</button><button class="btn plain" data-close>Voltar</button></div>`);
    let ok = false; $('[data-yes]', d).onclick = () => { ok = true; d.close(); }; d.onclose = () => { d.onclose = null; res(ok); }; });
}
const val = (n, x, o = {}) => ({ value: x?.[n] ?? '', ...o });
const forms = {
  services: x => [field('name', 'Nome', val('name', x)), h`<div class="two">${field('minutes', 'Duração em minutos', val('minutes', x, { type: 'number', min: 5, max: 480 }))}${field('price', 'Preço em reais', { type: 'number', min: 0, step: '0.01', value: x ? x.price_cents / 100 : '' })}</div>`, h`<label>Como o preço aparece<select name="price_note">${[['', 'Valor normal'], ['from', 'A partir de'], ['ask', 'A consultar'], ['plan', 'Só no plano']].map(([k, n]) => h`<option value="${k}" ${new Raw((x?.price_note || '') === k ? 'selected' : '')}>${n}</option>`)}</select></label>`, field('points', 'Pontos que o cliente ganha', val('points', x, { type: 'number', min: 0 })), setup.pros.length > 0 && h`<fieldset class="checks"><legend>Quem faz</legend>${setup.pros.map(p => h`<label><input type="checkbox" name="pro_${p.id}" ${new Raw(!x || x.pros.includes(p.id) ? 'checked' : '')}>${p.name}</label>`)}</fieldset>`],
  pros: x => [field('name', 'Nome', val('name', x))],
  plans: x => [field('name', 'Nome', val('name', x)), h`<label>Tipo<select name="kind"><option value="package">Pacote</option><option value="subscription" ${new Raw(x?.kind === 'subscription' ? 'selected' : '')}>Assinatura</option></select></label>${pickSv('Serviços incluídos', setup.services, x ? x.services.map(s => s.id) : [])}<div class="two">${field('credits', 'Quantidade de usos', val('credits', x, { type: 'number', min: 1, max: 100 }))}${field('days', 'Validade em dias', val('days', x, { type: 'number', min: 1, max: 730 }))}</div>`, field('price', 'Preço em reais', { type: 'number', min: 0, step: '0.01', value: x ? x.price_cents / 100 : '' })],
  products: x => [field('name', 'Nome', val('name', x)), field('price', 'Preço em reais', { type: 'number', min: 0, step: '0.01', value: x ? x.price_cents / 100 : '' })],
  rewards: x => [field('name', 'Nome', val('name', x)), field('cost', 'Custo em pontos', val('cost', x, { type: 'number', min: 1 }))],
};
const TITLE = { services: 'serviço', pros: 'profissional', plans: 'plano', products: 'produto', rewards: 'prêmio' };
const formModal = (title, form, body, data = '') => modal(h`<h2>${title}</h2><form data-form="${form}" ${new Raw(data)}>${body}<p class="err" role="alert"></p><div class="row"><button class="btn main">Salvar</button><button type="button" class="btn plain" data-close>Voltar</button></div></form>`);

const reloadMe = async () => { user = (await api('GET', '/session')).user; };
const saveMe = (part, msg) => go(async () => { await api('PUT', '/me', { name: user.name, phone: user.phone, ...part }); await reloadMe(); }, msg);
const savePrefs = (part, msg) => go(async () => { await api('PUT', '/me/prefs', part); await reloadMe(); }, msg);
async function sendPhoto(file, { kind, id }) {
  let bmp; try { bmp = await createImageBitmap(file); } catch { throw new Error('Não foi possível abrir esta foto. Tente uma em JPG ou PNG.'); }
  const cover = kind === 'cover', W = cover ? 1200 : 480, H = cover ? 675 : 480, k = Math.max(W / bmp.width, H / bmp.height), cv = document.createElement('canvas');
  cv.width = W; cv.height = H; cv.getContext('2d').drawImage(bmp, (W - bmp.width * k) / 2, (H - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
  await go(async () => { await api('PUT', kind === 'me' ? '/me/photo' : `/admin/photo/${kind}/${id}`, { data: cv.toDataURL('image/jpeg', .82).split(',')[1] }); if (kind === 'me') await reloadMe(); }, 'Foto salva.');
}
// Foto do corte: mantém o enquadramento, só reduz o tamanho.
async function sendCut(file, id) {
  let bmp; try { bmp = await createImageBitmap(file); } catch { throw new Error('Não foi possível abrir esta foto. Tente uma em JPG ou PNG.'); }
  const k = Math.min(1, 1080 / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k); cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  await go(() => api('POST', '/admin/cut/' + id, { data: cv.toDataURL('image/jpeg', .8).split(',')[1] }), 'Foto guardada no histórico.');
}
// Expediente de um profissional
let sched = { id: 0, w: 1, d: null };
const dayName = w => date(plus('2027-02-28', w), { weekday: 'long' });
const listOf = r => { const l = []; for (let t = r.start_min; t < r.end_min; t += r.step) if (r.break_start === null || t < r.break_start || t >= r.break_end) l.push(t); return l; };
let schedLine = Promise.resolve();
// Um toque de cada vez, sempre no profissional em que o toque aconteceu.
const saveSched = (change, msg) => { const s = sched, run = schedLine.then(() => putSched(s, change, msg)); schedLine = run.catch(() => {}); return run; };
async function putSched(s, change, msg) {
  const next = change(s.d.hours), hours = next.map(r => ({ weekday: r.weekday, start: r.start_min, end: r.end_min, breakStart: r.break_start, breakEnd: r.break_end, step: r.step, times: r.times }));
  const { outside } = await api('PUT', `/admin/pros/${s.id}/hours`, { hours }); s.d = { ...s.d, hours: next }; await render();
  const warn = outside ? `${plural(outside, 'cliente marcado ficou', 'clientes marcados ficaram')} fora do expediente. Veja na Agenda.` : ''; if (warn || msg) toast(warn || msg);
}
const saveRow = (change, msg) => { const w = sched.w; return saveSched(l => l.map(r => r.weekday === w ? change(r) : r), msg); };
// Gestão
const freshBook = () => ({ route: -1, client: null, fresh: false, q: '', name: '', phone: '', services: [], pro: null, day: null, start: null, t: '' });
let nb = freshBook(), mv = { id: 0 }, people = { q: '', f: '' }, cashDay = null, comm = { period: 'week', day: null };
const phoneText = p => p ? p.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3') : 'Sem celular';
const away = (c, t) => c.last && !c.next && c.last < plus(t, -30);
const whenPick = (week, pros, st, slots, k) => h`<section><h2>Profissional</h2><div class="faces" role="group" aria-label="Profissional">${pros.map(p => h`<button type="button" class="face" data-act="${k}Pro" data-v="${p.id}" aria-pressed="${String(p.id === st.pro)}">${ava(p)}<span>${p.name}</span></button>`)}</div></section>
  <section><div class="card"><div class="row between"><h2>${cap(date(st.day, { month: 'long', year: 'numeric' }))}</h2><span class="small muted">${longDay(st.day).split(',')[0]}</span></div><div class="strip" id="days">${Array.from({ length: cfg.horizon + 1 }, (_, i) => plus(cfg.today, i)).map(x => h`<button type="button" class="${week.some(w => w.weekday === new Date(x + 'T12:00:00Z').getUTCDay()) ? '' : 'off'}" data-act="${k}Day" data-v="${x}" aria-pressed="${String(x === st.day)}" aria-label="${date(x, { weekday: 'long', day: 'numeric', month: 'long' })}"><span>${date(x, { weekday: 'short' }).slice(0, 3)}</span><b class="num">${+x.slice(8)}</b></button>`)}</div></div></section>
  <section><h2>Hora</h2>${slots.length ? h`<div class="slots">${slots.map(m => h`<button type="button" class="slot" data-act="${k}Start" data-v="${m}" aria-pressed="${String(m === st.start)}">${hm(m)}</button>`)}</div>` : h`<p class="muted">Nenhum horário da lista livre neste dia.</p>`}</section>`;
const headDay = (title, under, now, act) => h`<div class="day-head"><div class="grow"><h1>${title}</h1><p class="muted">${under}</p></div>${!now && btn(act, 'Hoje', 'line mini', { v: 0 })}${[[-1, 'Anterior', 'M15 5l-7 7 7 7'], [1, 'Próximo', 'M9 5l7 7-7 7']].map(([v, l, p]) => h`<button type="button" class="round" data-act="${act}" data-v="${v}" aria-label="${l}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg></button>`)}</div>`;
const manage = {
  async clientes() {
    const d = await api('GET', '/admin/clients'), test = { '': () => true, sumidos: x => away(x, d.today), faltas: x => x.missed > 0, aniversario: x => x.birth && x.birth.slice(0, 2) === d.today.slice(5, 7), novos: x => !x.visits }, list = d.clients.filter(test[people.f]);
    return shell('gestao', h`<div class="page">${backTo('Gestão')}<h1>Clientes</h1><input type="search" id="achar" value="${people.q}" placeholder="Buscar por nome ou celular" aria-label="Buscar cliente">
      <div class="chips" role="group" aria-label="Mostrar">${[['', 'Todos'], ['sumidos', 'Sumidos'], ['faltas', 'Já faltaram'], ['aniversario', 'Fazem aniversário'], ['novos', 'Sem visita']].map(([k, n]) => h`<button type="button" data-act="peopleBy" data-v="${k}" aria-pressed="${String(k === people.f)}">${n} ${d.clients.filter(test[k]).length}</button>`)}</div>
      ${people.f === 'sumidos' && h`<p class="small muted actions">Última visita há mais de 30 dias e nada marcado.</p>`}
      <div data-clis="lista" class="folk">${list.map(x => h`<div class="desk" data-cli="${fold(x.name)} ${x.phone}"><a class="guest" href="#cliente/${x.id}">${x.photo ? h`<img class="ava" alt="" data-api="/api/admin/client-photo/${x.id}?v=${x.photo}">` : h`<span class="ava" aria-hidden="true">${x.name[0]}</span>`}<span class="grow"><h3>${x.name}</h3><span class="small muted">${x.last ? 'Última visita em ' + shortDay(x.last) : 'Ainda sem visita'}</span></span>${CHEV}</a>
        <dl class="tally"><div><dt>Visitas</dt><dd class="num">${x.visits}</dd></div><div><dt>Gastou</dt><dd class="num">${money(x.spent).replace(',00', '')}</dd></div><div><dt>Faltas</dt><dd class="num">${x.missed}</dd></div></dl>${x.barred && h`<p class="small overdue actions">Bloqueado para marcar pelo app</p>`}${people.f === 'aniversario' && h`<p class="small muted actions">Aniversário em ${x.birth.slice(3)}/${x.birth.slice(0, 2)}</p>`}${x.next && h`<p class="seal yes">Marcado para ${longDay(x.next).toLowerCase()}</p>`}
        <div class="row actions">${btn('newFor', 'Marcar', 'line', { id: x.id })}${x.phone && h`<a class="btn line" target="_blank" rel="noopener noreferrer" href="${wa(x.phone)}">WhatsApp</a>`}</div></div>`)}</div><p class="muted actions" id="semcli" hidden>Nenhum cliente aqui.</p></div>`, 'gestor');
  },
  async caixa() {
    const n = seq, d = await api('GET', '/admin/cash?day=' + (cashDay || cfg.today)); if (n !== seq) return; cashDay = d.day; cfg.today = d.today; manage.cash = d; const now = d.day === d.today, x = d.closing, gone = d.outs.reduce((n, o) => n + o.cents, 0), all = [...d.appts.map(a => ({ ...a, k: 'appt' })), ...d.plans.map(a => ({ ...a, k: 'plan' })), ...d.sales.map(a => ({ ...a, k: 'sale' }))], diff = x && x.counted_cents - x.expected_cents;
    return shell('gestao', h`<div class="page">${backTo('Gestão')}${headDay('Caixa', longDay(d.day), now, 'cashShift')}
      <div class="card earn"><p class="muted">Recebido no dia</p><strong class="total num">${money(d.total)}</strong><dl>${Object.keys(BY).filter(k => k || d.by['']).map(k => h`<div><dt>${BY[k]}</dt><dd class="num">${money(d.by[k])}</dd></div>`)}</dl></div>
      ${d.open > 0 && d.day <= d.today && h`<p class="small muted actions">${plural(d.open, 'atendimento deste dia ainda não foi concluído', 'atendimentos deste dia ainda não foram concluídos')} na Agenda.</p>`}
      <div class="row actions">${now && d.products.length > 0 && btn('sell', 'Vender produto', 'main')}${d.day <= d.today && btn('closeDay', x ? 'Fechar de novo' : 'Fechar o caixa', 'line')}</div>
      ${x && h`<div class="card"><h2>Caixa fechado</h2><dl class="lines"><div><dt>Troco inicial</dt><dd class="num">${money(x.start_cents)}</dd></div><div><dt>Deveria ter em dinheiro</dt><dd class="num">${money(x.expected_cents)}</dd></div><div><dt>Contado</dt><dd class="num">${money(x.counted_cents)}</dd></div><div><dt>${diff < 0 ? 'Faltou' : diff ? 'Sobrou' : 'Diferença'}</dt><dd class="num">${money(Math.abs(diff))}</dd></div></dl>${x.note && h`<p class="note-box">${x.note}</p>`}${x.total_cents !== d.total && h`<p class="small muted">O caixa mudou depois do fechamento. Feche de novo para conferir.</p>`}</div>`}
      <section><h2>Entradas</h2>${all.length ? h`<div class="menu">${all.map(a => h`<button type="button" class="line-item" data-act="entry" data-k="${a.k}" data-id="${a.id}"><span class="grow"><h3>${a.client || (a.qty > 1 ? a.qty + ' ' : '') + a.what}</h3><span class="small muted">${a.client ? a.what + ', ' : 'Produto, '}${BY[a.method].toLowerCase()}</span></span><strong class="num">${money(a.cents)}</strong></button>`)}</div>` : h`<p class="muted">Nada recebido neste dia.</p>`}</section>
      ${d.outs.length > 0 && h`<section><div class="sec-head"><h2>Saídas</h2><strong class="num">${money(gone)}</strong></div><div class="menu">${d.outs.map(o => h`<div class="line-item"><span class="grow"><h3>${o.what}</h3><span class="small muted">${BY[o.method]}</span></span><strong class="num">${money(o.cents)}</strong></div>`)}</div></section>`}</div>`, 'gestor');
  },
  async precos() {
    const d = await api('GET', '/admin/setup');
    return shell('gestao', h`<div class="page">${backTo('Gestão')}<h1>Preços por barbeiro</h1><p class="lead">Cada barbeiro pode cobrar um valor diferente pelo mesmo serviço.</p>${d.pros.map(p => h`<div class="desk"><div class="guest">${ava(p)}<div class="grow"><h3>${p.name}</h3></div>${btn('prices', 'Mudar preços', 'line mini', { id: p.id })}</div>
      <dl class="lines">${d.services.filter(s => s.pros.includes(p.id)).map(s => h`<div><dt>${s.name}</dt><dd class="num">${money(priceOf(s, p.id))}</dd></div>`)}</dl></div>`)}
      <p class="small muted actions">Para criar um serviço ou mudar o preço padrão, use Ajustes.</p></div>`, 'gestor');
  },
  async estoque() {
    const d = await api('GET', '/admin/stock'); manage.stock = d.products;
    const buy = d.products.filter(p => p.stock !== null && p.stock <= p.min_stock).sort((a, b) => a.stock - b.stock), ok = d.products.filter(p => !buy.includes(p));
    const list = l => h`<div class="menu">${l.map(p => h`<button type="button" class="line-item" data-act="stockOpen" data-id="${p.id}"><span class="grow"><h3>${p.name}</h3><span class="small ${buy.includes(p) ? 'overdue' : 'muted'}">${stockText(p)}</span></span>${CHEV}</button>`)}</div>`;
    return shell('gestao', h`<div class="page">${backTo('Gestão')}<h1>Estoque</h1><p class="lead">Toque em um produto para mudar a quantidade.</p>
      ${buy.length > 0 && h`<section><h2>Precisa comprar</h2>${list(buy)}</section>`}${ok.length > 0 && h`<section><h2>${buy.length ? 'Tem bastante' : 'Produtos'}</h2>${list(ok)}</section>`}${!d.products.length && h`<p class="muted actions">Nenhum produto ainda. Cadastre o primeiro.</p>`}
      <div class="actions">${btn('goods', 'Novo produto', 'main wide')}</div><div class="actions"><a class="btn line wide" href="#gestao/movimentos">Ver entradas e saídas</a></div>
      <p class="small muted actions">As vendas do Caixa do dia já descontam daqui.</p></div>`, 'gestor');
  },
  async movimentos() {
    const d = await api('GET', '/admin/stock'), KIND = { entrada: 'Chegou', perda: 'Saiu sem venda', contagem: 'Quantidade corrigida', venda: 'Venda', devolucao: 'Venda desfeita' };
    return shell('gestao', h`<div class="page">${backTo('Estoque')}<h1>Entradas e saídas</h1>${d.moves.length ? [...new Set(d.moves.map(m => m.day))].map(day => h`<section><h2>${cap(shortDay(day))}</h2><div class="menu">${d.moves.filter(m => m.day === day).map(m => h`<div class="line-item"><span class="grow"><h3>${m.name}</h3><span class="small muted">${KIND[m.kind]}${m.note && ', ' + m.note}</span></span><strong class="num">${m.qty > 0 ? '+' : ''}${m.qty}</strong></div>`)}</div></section>`) : h`<p class="muted actions">Nada registrado ainda.</p>`}</div>`, 'gestor');
  },
  async promocoes() {
    const d = await api('GET', '/admin/promos'); manage.promo = d; const state = p => p.to_day < d.today ? 'Encerrada' : p.services && !p.services.length ? 'Fora do ar: o serviço dela saiu da lista. Edite e escolha outro.' : p.from_day > d.today ? 'Agendada' : 'No ar';
    return shell('gestao', h`<div class="page">${backTo('Gestão')}<h1>Promoções</h1><p class="lead">Aparecem no Início do cliente, e o desconto já entra no preço ao marcar.</p><div class="actions">${btn('promo', 'Nova promoção', 'main wide', { id: 0 })}</div>
      ${d.promos.length ? d.promos.map(p => h`<div class="desk"><div class="guest"><div class="grow"><h3>${p.title}</h3><p class="small muted">${promoLine(p, d.services)}</p></div>${p.percent > 0 && h`<strong class="big-n">${p.percent}%</strong>`}</div>${p.detail && h`<p class="small actions">${p.detail}</p>`}<p class="seal actions ${state(p) === 'No ar' ? 'yes' : ''}">${state(p)}</p>
        <div class="row actions">${btn('art', 'Criar arte', 'main', { id: p.id })}${btn('promo', 'Editar', 'line', { id: p.id })}${btn('promoEnd', 'Apagar', 'plain danger', { id: p.id })}</div></div>`) : h`<p class="muted actions">Nenhuma promoção criada.</p>`}
      <p class="small muted actions">O desconto vale pelo dia do atendimento. Horários já marcados não mudam de preço.</p></div>`, 'gestor');
  },
  async divulgar() {
    const [d, p] = await Promise.all([api('GET', '/admin/clients'), api('GET', '/admin/promos')]), live = p.promos.find(x => x.to_day >= p.today && x.services?.length !== 0); manage.shop = p.shop;
    const G = { todos: ['Todos', () => true], sumidos: ['Sumidos', x => away(x, d.today)], aniversario: ['Aniversário', x => x.birth && x.birth.slice(0, 2) === d.today.slice(5, 7)], livres: ['Sem horário', x => !x.next] }, S = p.shop;
    // Cada mensagem pronta: botão, título da imagem, texto e, se houver, o grupo que combina com ela.
    const M = { agenda: ['Agenda aberta', 'Agenda aberta', `Oi, {nome}! A agenda da ${S} está aberta. Vamos marcar?`], ...(live ? { promo: ['Promoção', live.title, `Oi, {nome}! ${live.title}${live.percent ? `: ${live.percent}% de desconto` : ''} até ${brDay(live.to_day)}. Marque seu horário!`] } : {}),
      hoje: ['Vaga hoje', 'Tem vaga hoje', `Oi, {nome}! Abriu horário hoje na ${S}. Quer aproveitar?`], saudade: ['Saudade', 'Bora voltar?', `Oi, {nome}! Faz um tempo que você não aparece. Que tal marcar um horário na ${S}?`, 'sumidos'],
      niver: ['Aniversário', 'Feliz aniversário', `Oi, {nome}! A equipe da ${S} deseja um feliz aniversário. Venha comemorar de visual novo!`, 'aniversario'], cheia: ['Data cheia', 'Garanta seu horário', `Oi, {nome}! A agenda da ${S} enche rápido nos feriados e fins de semana. Garanta seu horário com antecedência.`],
      indique: ['Indique um amigo', 'Traga um amigo', `Oi, {nome}! Gostou do atendimento? Indique a ${S} para um amigo.`], opiniao: ['Pedir opinião', 'Conte como foi', `Oi, {nome}! Obrigado pela visita à ${S}. Conte para a gente como foi, sua opinião ajuda muito.`], minha: ['Escrever a minha', S, ''] };
    manage.promo = p; manage.camp = M; if (!M[camp.m]) camp.m = 'agenda';
    const l = d.clients.filter(G[camp.g][1]), send = l.filter(x => x.phone && !x.no_promo); camp.text ??= M[camp.m][2];
    return shell('gestao', h`<div class="page">${backTo('Gestão')}<h1>Divulgação</h1><p class="lead">Escolha a mensagem e onde divulgar.</p>
      <section><h2>O que dizer</h2><div class="chips" role="group" aria-label="Mensagem pronta">${Object.entries(M).map(([k, v]) => h`<button type="button" data-act="campMsg" data-v="${k}" aria-pressed="${String(k === camp.m)}">${v[0]}</button>`)}</div>
      <label class="actions">Mensagem<textarea id="campanha" rows="4" maxlength="500">${camp.text}</textarea></label><p class="small muted">{nome} vira o primeiro nome do cliente. Em grupos e na imagem, vira “pessoal”.</p>
      <label class="check"><input type="checkbox" id="comlink" ${camp.link ? new Raw('checked') : ''}>Juntar o link do app</label></section>
      <section><h2>Onde divulgar</h2><div class="menu places">
        <a class="line-item" id="nogrupo" target="_blank" rel="noopener noreferrer" href="${groupLink()}"><span class="grow"><h3>Grupo ou conversa do WhatsApp</h3><span class="small muted">Você escolhe para onde vai</span></span>${CHEV}</a>
        <button type="button" class="line-item" data-act="campArt"><span class="grow"><h3>Instagram e Status</h3><span class="small muted">Cria uma imagem com a mensagem</span></span>${CHEV}</button>
        <button type="button" class="line-item" data-act="campShare"><span class="grow"><h3>Outros aplicativos</h3><span class="small muted">Facebook, Telegram, SMS, e-mail</span></span>${CHEV}</button>
        <button type="button" class="line-item" data-act="campCopy"><span class="grow"><h3>Copiar mensagem</h3><span class="small muted">Para colar onde quiser</span></span>${CHEV}</button></div></section>
      <section><h2>Cliente por cliente</h2><p class="muted">Mensagem com o nome de cada um.</p>
      <div class="chips" role="group" aria-label="Quem recebe">${Object.entries(G).map(([k, v]) => h`<button type="button" data-act="campBy" data-v="${k}" aria-pressed="${String(k === camp.g)}">${v[0]} ${d.clients.filter(v[1]).length}</button>`)}</div></section>
      <section class="tight"><h3>${plural(send.length, 'pessoa', 'pessoas')} para enviar</h3>${send.length ? h`<div class="menu">${send.map(x => h`<div class="line-item"><span class="grow"><h3>${x.name}</h3><span class="small muted">${x.last_promo === d.today ? 'Aberto hoje' : x.last_promo ? 'Último em ' + shortDay(x.last_promo) : 'Nunca enviado'}</span></span><a class="btn line mini" target="_blank" rel="noopener noreferrer" data-act="campSent" data-id="${x.id}" data-camp="${wa(x.phone)}" data-first="${x.name.split(' ')[0]}" href="${campLink(wa(x.phone), x.name.split(' ')[0])}">Enviar</a></div>`)}</div>` : h`<p class="muted">Ninguém com celular neste grupo.</p>`}
      ${l.length > send.length && h`<p class="small muted">${plural(l.length - send.length, 'pessoa ficou', 'pessoas ficaram')} de fora, sem celular ou sem querer receber.</p>`}</section>
      <p class="small muted actions">O WhatsApp abre com o texto pronto, e você toca em enviar. Mande só para quem aceita receber. Se alguém pedir para parar, marque “Não enviar” na ficha.</p></div>`, 'gestor');
  },
  async arte() {
    if (!art) { location.replace('#gestao/divulgar'); return manage.divulgar(); }
    const pick = (k, label) => h`<section><h2>${label}</h2><div class="chips" role="group" aria-label="${label}">${Object.entries(ART[k]).map(([v, n]) => h`<button type="button" data-act="artSet" data-k="${k}" data-v="${v}" aria-pressed="${String(art[k] === v)}">${k === 'tone' ? h`<svg class="ink" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="${n[1]}"/><path d="M12 1a11 11 0 010 22z" fill="${n[3]}"/></svg>${n[0]}` : n}</button>`)}</div></section>`;
    setTimeout(drawArt);
    return shell('gestao', h`<div class="page studio">${backTo('voltar')}<h1>Criar arte</h1><div class="easel"><canvas id="arte" role="img" aria-label="Prévia da arte"></canvas></div><div class="tools">
      ${pick('model', 'Modelo')}${pick('size', 'Tamanho')}${pick('tone', 'Cores')}
      <section><h2>Foto</h2><p class="muted">Aparece nos modelos Foto inteira e Meia foto. Use fotos suas ou autorizadas.</p><div class="row actions"><label class="btn line filepick">${art.photo ? 'Trocar foto' : 'Pôr foto'}<input type="file" id="artefoto" accept="image/*"></label>${art.photo ? btn('artNoPhoto', 'Tirar', 'plain danger') : ''}</div>
      ${art.photo ? h`<label class="actions">Posição da foto<input type="range" min="0" max="100" value="${art.at}" data-art="at"></label>` : ''}</section>
      <section><h2>Texto</h2><div class="fields"><label>Título<input type="text" maxlength="60" value="${art.title}" data-art="title"></label><label>Mensagem<textarea rows="4" maxlength="260" data-art="detail">${art.detail}</textarea></label><label>Rodapé<input type="text" maxlength="60" value="${art.foot}" data-art="foot"></label></div></section>
      <div class="actions">${btn('artGive', 'Salvar ou compartilhar', 'main wide')}</div></div></div>`, 'gestor');
  },
  async relatorios() {
    const n = seq, d = await api('GET', '/admin/report?month=' + monthNow()); if (n !== seq) return; fin.month = d.month; cfg.today = d.today; const all = d.done + d.missed, hs = Object.entries(d.hours).sort((a, b) => a[0] - b[0]), row = (n, v) => h`<div><dt>${n}</dt><dd class="num">${v}</dd></div>`;
    const meters = l => { const top = Math.max(...l.map(x => x[1])); return h`<div class="meters">${l.map(([n, v]) => h`<div><span>${n}</span><progress max="${top}" value="${v}">${v}</progress><strong class="num">${v}</strong></div>`)}</div>`; };
    return shell('gestao', h`<div class="page">${backTo('Gestão')}${headMonth('Relatórios')}
      <div class="card"><dl class="lines first">${row('Atendimentos', d.done)}${row('Valor médio por atendimento', d.done ? money(Math.round(d.cents / d.done)) : '–')}${row('Clientes atendidos', d.clients)}${row('Clientes novos', d.fresh)}${row('Faltas', d.missed + (all ? ` (${Math.round(d.missed / all * 100)}%)` : ''))}${row('Cancelados', d.cancelled)}</dl></div>
      ${d.done ? h`<section><h2>Serviços mais feitos</h2><div class="card">${meters(d.services.map(x => [x.name, x.n]))}</div></section><section><h2>Dias mais cheios</h2><div class="card">${meters([1, 2, 3, 4, 5, 6, 0].filter(w => d.days[w]).map(w => [cap(dayName(w)), d.days[w]]))}</div></section><section><h2>Horas mais cheias</h2><div class="card">${meters(hs.map(([k, v]) => [k.padStart(2, '0') + 'h', v]))}</div></section>` : h`<p class="muted actions">Nenhum atendimento concluído neste mês.</p>`}
      <section><h2>Produtos vendidos</h2>${d.products.length ? h`<div class="menu">${d.products.map(x => h`<div class="line-item"><span class="grow"><h3>${x.name}</h3><span class="small muted">${plural(x.n, 'vendido', 'vendidos')}${x.cost ? ', lucro de ' + owedText(x.cents - x.cost) : ''}</span></span><strong class="num">${money(x.cents)}</strong></div>`)}</div>` : h`<p class="muted">Nenhuma venda neste mês.</p>`}</section></div>`, 'gestor');
  },
  async regras() {
    const r = await api('GET', '/admin/rules'), sel = (name, label, l, v) => h`<label>${label}<select name="${name}">${l.map(([k, n]) => h`<option value="${k}" ${new Raw(+k === v ? 'selected' : '')}>${n}</option>`)}</select></label>`;
    return shell('gestao', h`<div class="page">${backTo('Gestão')}<h1>Regras e meta</h1><p class="lead">Valem para quem marca pelo app. A barbearia pode marcar e cancelar quando quiser.</p><form class="card" data-form="rules">
      ${sel('cancel_min', 'Cliente pode cancelar até', [[0, 'A hora de começar'], ...[30, 60, 120, 180, 360, 720, 1440].map(m => [m, cancelText(m) + ' antes'])], r.cancel_min)}${field('horizon', 'Marcar com até quantos dias de antecedência', { type: 'number', min: 1, max: 90, value: r.horizon })}${field('max_open', 'Horários marcados ao mesmo tempo por cliente', { type: 'number', min: 1, max: 20, value: r.max_open })}
      ${sel('miss_limit', 'Bloquear quem falta', [[0, 'Não bloquear'], ...[1, 2, 3, 4, 5].map(n => [n, 'Depois de ' + plural(n, 'falta', 'faltas')])], r.miss_limit)}${reais('goal', 'Meta de entrada por mês, em reais (zero para não usar)', r.goal_cents)}<p class="err" role="alert"></p><button class="btn main wide">Salvar</button></form>
      <p class="small muted actions">Quem for bloqueado vê um pedido para falar com a barbearia. Você libera na ficha do cliente.</p></div>`, 'gestor');
  },
  async financeiro() {
    const n = seq, [d, team] = await Promise.all([api('GET', '/admin/finance?month=' + monthNow()), api('GET', '/admin/staff?month=' + monthNow())]); if (n !== seq) return; const wages = team.staff.reduce((n, x) => n + Math.max(0, x.owed.total), 0); fin.month = d.month; cfg.today = d.today; const cats = Object.entries(d.cats).sort((a, b) => b[1] - a[1]), line = (n, v) => h`<div><dt>${n}</dt><dd class="num">${money(v)}</dd></div>`;
    return shell('gestao', h`<div class="page">${backTo('Gestão')}${headMonth('Resultado')}
      <div class="card earn"><p class="muted">${d.profit < 0 ? 'Prejuízo' : 'Lucro'}${fin.month === cfg.today.slice(0, 7) ? ' até agora' : ''}</p><strong class="total num">${money(Math.abs(d.profit))}</strong><dl>${line('Entrou', d.in)}${line('Saiu', d.out)}</dl></div>
      ${d.goal > 0 && h`<div class="card"><div class="row between"><h3>Meta do mês</h3><strong class="num">${Math.round(d.in / d.goal * 100)}%</strong></div><progress max="${d.goal}" value="${Math.min(d.in, d.goal)}">${Math.round(d.in / d.goal * 100)}%</progress><p class="small muted">${d.in >= d.goal ? 'Meta batida.' : `Faltam ${money(d.goal - d.in)} para ${money(d.goal)}.`}</p></div>`}
      ${d.open.n > 0 && h`<div class="card due"><div class="grow"><h3>${plural(d.open.n, 'conta em aberto', 'contas em aberto')}</h3><p class="small muted">${d.open.late ? plural(d.open.late, 'vencida', 'vencidas') + '. ' : ''}Ainda não entra no que saiu.</p></div><strong class="num">${money(d.open.cents)}</strong></div>`}
      ${wages > 0 && h`<div class="card due"><div class="grow"><h3>Falta pagar à equipe</h3><p class="small muted">Salários e comissões. Ainda não entra no que saiu.</p></div><strong class="num">${money(wages)}</strong></div>`}
      <section><h2>Entradas</h2><div class="card"><dl class="lines first">${line('Serviços', d.visits)}${line('Planos', d.plans)}${line('Produtos', d.sales)}</dl></div></section>
      <section><h2>Saídas</h2>${cats.length ? h`<div class="card"><dl class="lines first">${cats.map(([k, v]) => line(CATS[k], v))}</dl></div>` : h`<p class="muted">Nada pago neste mês.</p>`}</section>
      <section><h2>Últimos meses</h2><div class="menu">${d.months.map(m => h`<button type="button" class="line-item" data-act="finOpen" data-v="${m.month}"><span class="grow"><h3>${monthName(m.month)}</h3><span class="small muted">Entrou ${money(m.in)}, saiu ${money(m.out)}</span></span><strong class="num">${m.profit < 0 ? '- ' : ''}${money(Math.abs(m.profit))}</strong></button>`)}</div></section>
      <p class="small muted actions">A conta usa o dia em que o dinheiro entrou ou saiu.</p></div>`, 'gestor');
  },
  async despesas() {
    const n = seq, d = await api('GET', '/admin/expenses?month=' + monthNow()); if (n !== seq) return; fin.month = d.month; cfg.today = d.today; manage.bills = d.list; const open = d.list.filter(e => !e.paid_day), paid = d.list.filter(e => e.paid_day), sum = l => l.reduce((n, e) => n + e.cents, 0);
    const box = (title, l, none) => h`<section><div class="sec-head"><h2>${title}</h2>${l.length > 0 && h`<strong class="num">${money(sum(l))}</strong>`}</div>${l.length ? h`<div class="menu">${l.map(e => h`<button type="button" class="line-item" data-act="bill" data-id="${e.id}"><span class="grow"><h3>${e.name}</h3><span class="small ${!e.paid_day && e.due < d.today ? 'overdue' : 'muted'}">${e.paid_day ? `Pago em ${shortDay(e.paid_day)}, ${BY[e.method].toLowerCase()}` : (e.due < d.today ? 'Venceu em ' : e.due === d.today ? 'Vence hoje, ' : 'Vence em ') + shortDay(e.due)}${e.repeats ? ', todo mês' : ''}</span></span><strong class="num">${money(e.cents)}</strong></button>`)}</div>` : h`<p class="muted">${none}</p>`}</section>`;
    return shell('gestao', h`<div class="page">${backTo('Gestão')}${headMonth('Despesas')}<div class="actions">${btn('newBill', 'Nova despesa', 'main wide')}</div>${box('A pagar', open, 'Nenhuma conta em aberto.')}${box('Pagas', paid, 'Nenhuma conta paga neste mês.')}</div>`, 'gestor');
  },
  async equipe() {
    const n = seq, d = await api('GET', '/admin/staff?month=' + monthNow()); if (n !== seq) return; fin.month = d.month; cfg.today = d.today; const total = d.staff.reduce((n, x) => n + Math.max(0, x.owed.total), 0);
    return shell('gestao', h`<div class="page">${backTo('Gestão')}${headMonth('Funcionários')}<div class="card earn"><p class="muted">Falta pagar</p><strong class="total num">${money(total)}</strong><p class="small muted">Já pago neste mês: ${money(d.staff.reduce((n, x) => n + x.paid, 0))}</p></div>
      <div class="menu hub folks">${d.staff.map(x => h`<a href="#gestao/pessoa/${x.id}">${ava(x.photo ? { ...x, id: x.pro_id } : { name: x.name })}<span class="grow"><h3>${x.name}</h3><span class="small muted">${x.role}</span></span><span class="owe"><strong class="num">${owedText(x.owed.total)}</strong><span class="small muted">${x.owed.total > 0 ? 'a pagar' : x.owed.total < 0 ? 'em vales a descontar' : x.paid ? 'pago' : 'nada a pagar'}</span></span>${CHEV}</a>`)}</div>
      <div class="actions">${btn('newStaff', 'Adicionar funcionário', 'line wide')}</div><p class="small muted actions">Barbeiros entram aqui sozinhos. Adicione quem não corta, como a recepção.</p></div>`, 'gestor');
  },
  async pessoa() {
    const n = seq, d = await api('GET', '/admin/staff?month=' + monthNow()), x = d.staff.find(k => k.id === +location.hash.split('/')[2]); if (n !== seq) return; fin.month = d.month; cfg.today = d.today; if (!x) return manage.equipe(); manage.person = x;
    const o = x.owed, line = (n, v, less) => h`<div><dt>${n}</dt><dd class="num">${less && v ? '- ' : ''}${money(v)}</dd></div>`, any = o.salary || o.commission || o.bonus || o.discount || o.advance, KIND = { vale: 'Vale', bonus: 'Bônus', desconto: 'Desconto' };
    return shell('gestao', h`<div class="page folder">${backTo('Funcionários')}<div class="guest">${ava(x.photo ? { ...x, id: x.pro_id } : { name: x.name })}<div class="grow"><h1>${x.name}</h1><p class="muted">${x.role}, ${x.salary_cents ? 'salário de ' + money(x.salary_cents) : 'sem salário fixo'}</p></div></div>
      ${headMonth(null)}<div class="card"><dl class="lines first">${x.salary_cents > 0 && line(o.salary ? 'Salário' : 'Salário, já pago', o.salary)}${x.pro_id > 0 && line(h`Comissão <span class="muted small">${o.percent}%${o.sample ? ' (exemplo)' : ''} de ${plural(o.n, 'atendimento', 'atendimentos')}</span>`, o.commission)}${line('Bônus', o.bonus)}${line('Descontos', o.discount, 1)}${line('Vales', o.advance, 1)}
        <div><dt>${o.total < 0 ? 'Fica para o próximo acerto' : 'A pagar'}</dt><dd class="num big-n">${owedText(o.total)}</dd></div></dl>${any && (o.total >= 0 || o.salary || o.commission || o.bonus) && fin.month <= cfg.today.slice(0, 7) ? h`<div class="actions">${btn('payStaff', o.total > 0 ? 'Pagar ' + money(o.total) : 'Acertar', 'main wide')}</div>` : ''}</div>
      <div class="row actions">${btn('entryNew', 'Dar vale', 'line', { k: 'vale' })}${btn('entryNew', 'Bônus', 'line', { k: 'bonus' })}${btn('entryNew', 'Desconto', 'line', { k: 'desconto' })}</div>
      ${x.entries.length > 0 && h`<section><h2>Lançamentos em aberto</h2><div class="menu">${x.entries.map(e => h`<button type="button" class="line-item" data-act="entryDrop" data-id="${e.id}" data-t="${KIND[e.kind]} de ${money(e.cents)}"><span class="grow"><h3>${KIND[e.kind]}</h3><span class="small muted">${shortDay(e.day)}${e.note && ', ' + e.note}</span></span><strong class="num">${money(e.cents)}</strong></button>`)}</div></section>`}
      <section><h2>Pagamentos feitos</h2>${x.pays.length ? h`<p class="small muted">Toque para ver o comprovante.</p><div class="menu">${x.pays.map(p => h`<button type="button" class="line-item" data-act="slipOpen" data-id="${p.id}"><span class="grow"><h3>${monthName(p.month)}</h3><span class="small muted">Pago em ${shortDay(p.day)}, ${BY[p.method].toLowerCase()}</span></span><strong class="num">${money(p.total_cents)}</strong></button>`)}</div>` : h`<p class="muted">Nenhum pagamento registrado.</p>`}</section>
      <div class="row actions">${btn('editStaff', 'Mudar salário e função', 'line')}${x.pro_id > 0 ? btn('percent', 'Mudar comissão', 'line', { id: x.pro_id, name: x.name, v: o.percent }) : btn('dropStaff', 'Remover', 'plain danger')}</div>
      <p class="small muted actions">O app só registra. O pagamento você faz por fora.${x.pro_id > 0 ? ' A comissão inclui atendimentos de meses anteriores ainda não acertados.' : ''}</p></div>`, 'gestor');
  },
  async comissao() {
    const n = seq, d = await api('GET', `/admin/commission?period=${comm.period}&day=${comm.day || cfg.today}`); if (n !== seq) return; comm.day = d.day; cfg.today = d.today; manage.comms = d.pros; const here = d.from <= d.today && d.to >= d.today, dm = x => date(x, { day: 'numeric', month: 'short' }).replace('.', '');
    return shell('gestao', h`<div class="page">${backTo('Gestão')}${headDay('Comissões', `${dm(d.from)} a ${dm(d.to)}`, here, 'commShift')}
      <div class="parts" role="group" aria-label="Período">${[['week', 'Semana'], ['month', 'Mês']].map(([k, n]) => h`<button type="button" data-act="commBy" data-v="${k}" aria-pressed="${String(k === d.period)}">${n}</button>`)}</div>
      ${d.pros.map(p => h`<div class="desk"><div class="guest">${ava(p)}<div class="grow"><h3>${p.name}</h3><p class="small muted">${p.percent ? p.percent + '% dos serviços' + (p.sample ? ', valor de exemplo' : '') : 'Sem porcentagem definida'}</p></div>${btn('percent', p.percent ? 'Mudar' : 'Definir', 'line mini', { id: p.id, name: p.name, v: p.percent })}</div>
        <dl class="lines"><div><dt>${plural(p.n, 'atendimento', 'atendimentos')} a acertar</dt><dd class="num">${money(p.base)}</dd></div><div><dt>A pagar</dt><dd class="num big-n">${money(p.due)}</dd></div></dl>${p.due > 0 && h`<div class="row actions">${btn('payPro', 'Registrar pagamento', 'main', { id: p.id, name: p.name, from: d.from, to: d.to, v: p.due })}</div>`}
        ${p.paid.map(x => h`<div class="paid"><p class="grow small"><strong class="num">${money(x.amount_cents)}</strong> pago, de ${dm(x.from_day)} a ${dm(x.to_day)}</p>${x.pay_id ? '' : btn('commOpen', 'Comprovante', 'plain', { id: x.id, pro: p.id })}${btn('unpay', 'Desfazer', 'plain', { id: x.id })}</div>`)}</div>`)}
      <p class="small muted actions">A conta usa o preço de tabela dos serviços concluídos, também quando o cliente usa um plano. Produtos não entram. Para pagar junto com salário e vales, use Funcionários. O app só registra: o pagamento você faz por fora.</p></div>`, 'gestor');
  },
};
const stockText = p => p.stock === null ? 'Quantidade não informada' : !p.stock ? 'Acabou' : p.stock <= p.min_stock ? `Só ${plural(p.stock, 'unidade', 'unidades')}` : plural(p.stock, 'unidade', 'unidades');
// Marketing
let camp = { g: 'todos', m: 'agenda', text: null, link: true };
const appLink = () => location.origin + location.pathname;
const campText = name => [camp.text.replaceAll('{nome}', name).trim(), camp.link && appLink()].filter(Boolean).join('\n');
const campLink = (link, first) => link + '?text=' + encodeURIComponent(campText(first)), groupLink = () => 'https://wa.me/?text=' + encodeURIComponent(campText('pessoal'));
function campFresh() { for (const a of document.querySelectorAll('[data-camp]')) a.href = campLink(a.dataset.camp, a.dataset.first); const g = $('#nogrupo'); if (g) g.href = groupLink(); }
// Arte da promoção, desenhada aqui mesmo. O arquivo fica pronto antes do toque, porque o iPhone só compartilha logo depois dele.
const ART = {
  model: { linhas: 'Linhas', faixa: 'Faixa', cartaz: 'Cartaz', foto: 'Foto inteira', meia: 'Meia foto' }, size: { post: 'Post', story: 'Story e Status' },
  tone: { grafite: ['Grafite', '#171a19', '#efece3', '#a9b7a0'], marfim: ['Marfim', '#efece3', '#171a19', '#7c8a78'], garrafa: ['Verde', '#12352c', '#f1ece0', '#d9a86c'], vinho: ['Vinho', '#4a1520', '#f6e9df', '#e0a58b'], azul: ['Azul', '#16294a', '#eef0ea', '#e8b66b'] } };
// Logo da barbearia, pintado na cor de cada arte.
const MARK = new Image(); MARK.onload = () => { if (location.hash === '#gestao/arte') drawArt(); }; MARK.src = './rn-marca.png';
let art = null;
function showArt(p, from) {
  let last = {}; try { last = JSON.parse(localStorage.getItem('arte')) || {}; } catch {}
  art = { model: ART.model[last.model] ? last.model : 'linhas', tone: ART.tone[last.tone] ? last.tone : 'grafite', size: ART.size[last.size] ? last.size : 'post', photo: art?.photo || null, at: art?.at ?? 50, title: p.title, detail: p.detail || '', percent: p.percent, foot: p.foot ?? promoLine(p, manage.promo.services), shop: manage.promo.shop || 'Barbearia', from };
  location.hash = 'gestao/arte';
}
function drawArt() {
  const cv = $('#arte'); if (!cv || !art) return; const a = art, W = cv.width = 1080, H = cv.height = a.size === 'story' ? 1920 : 1350, g = cv.getContext('2d'), [, paper, ink, accent] = ART.tone[a.tone];
  const serif = 'ui-serif,"New York",Georgia,serif', sans = '-apple-system,"Segoe UI",Roboto,sans-serif', M = 90, top = a.size === 'story' ? 270 : 130, low = H - (a.size === 'story' ? 270 : 110);
  g.textBaseline = 'alphabetic'; g.lineCap = g.lineJoin = 'round';
  // Procura o maior tamanho em que o texto cabe na largura e na altura.
  const fit = (t, font, w, h, max, min, gap) => { for (let z = max; ; z -= 4) { g.font = font.replace('$', z); const out = []; for (const par of t.trim().split(/\n+/)) { let l = ''; for (const k of par.split(/\s+/)) { const n = l ? l + ' ' + k : k; if (l && g.measureText(n).width > w) { out.push(l); l = k; } else l = n; } if (l) out.push(l); } if (z <= min || (out.length * z * gap <= h && out.every(l => g.measureText(l).width <= w))) return { z, out, w, font: g.font, step: z * gap, h: out.length * z * gap }; } };
  const write = (f, x, y, color) => { g.font = f.font; g.fillStyle = color; for (const l of f.out) { g.fillText(l, x, y + f.z * .82, f.w); y += f.step; } return y; };
  const small = (t, x, y, w, color, weight = 400, z = 36) => { g.font = `${weight} ${z}px ${sans}`; g.fillStyle = color; g.fillText(t, x, y, w); };
  const rule = (y, x, w, color) => { g.fillStyle = color; g.fillRect(x, y, w, 3); };
  const mark = (x, y, w, color, alpha = 1) => { if (!MARK.naturalWidth) return; const c = document.createElement('canvas'), k = c.getContext('2d'); c.width = Math.round(w); c.height = Math.round(w * MARK.naturalHeight / MARK.naturalWidth); k.imageSmoothingQuality = 'high'; k.drawImage(MARK, 0, 0, c.width, c.height); k.globalCompositeOperation = 'source-in'; k.fillStyle = color; k.fillRect(0, 0, c.width, c.height); g.save(); g.globalAlpha = alpha; g.drawImage(c, x, y); g.restore(); };
  const photo = (x, y, w, h) => { if (!a.photo) { g.fillStyle = accent; g.globalAlpha = .28; g.fillRect(x, y, w, h); g.globalAlpha = 1; const full = h === H, z = full ? 380 : Math.min(w, h) * .62; mark(x + (w - z) / 2, full ? top + 40 : y + (h - z * .857) / 2, z, ink, .9); return; } const p = a.photo, k = Math.max(w / p.width, h / p.height), sw = w / k, sh = h / k; g.drawImage(p, (p.width - sw) * a.at / 100, (p.height - sh) * a.at / 100, sw, sh, x, y, w, h); };
  // Desconto, título e texto, de cima para baixo ou encostados no fim da área.
  const block = (x, y, w, h, color, end, max = 150) => { const pz = a.percent ? Math.min(h * .4, w * .4, 360) : 0, t = fit(a.title || ' ', '500 $px ' + serif, w, h * (pz ? .28 : .5), max, 40, 1.08), d = a.detail.trim() ? fit(a.detail, '400 $px ' + sans, w, h * .3, 50, 26, 1.36) : null, ph = pz ? pz * .8 + 100 : 0, all = t.h + ph + (d ? d.h + 34 : 0); if (end) y += Math.max(0, h - all);
    y = write(t, x, y, color); if (pz) { g.font = `500 ${pz}px ${serif}`; g.fillStyle = accent; g.fillText(a.percent + '%', x - pz * .03, y + pz * .8, w); small('de desconto', x, y + pz * .8 + 66, w, color, 600, 48); y += ph; } if (d) y = write(d, x, y + 34, color); return y; };
  g.fillStyle = paper; g.fillRect(0, 0, W, H);
  if (a.model === 'linhas') {
    small(a.shop, M, top, W - 2 * M, ink, 600, 40); rule(top + 44, M, W - 2 * M, ink); rule(low - 62, M, W - 2 * M, ink); small(a.foot, M, low, W - 2 * M, ink);
    const y = block(M, top + 104, W - 2 * M, low - top - 220, ink), z = Math.min((low - 150 - y) / .857, 440); if (z > 200) mark(W - M - z, low - 110 - z * .857, z, accent);
  } else if (a.model === 'faixa') {
    g.save(); g.beginPath(); g.rect(0, 0, 190, H); g.clip(); g.fillStyle = ink; g.fillRect(0, 0, 190, H); for (let y = -200, n = 0; y < H + 200; y += 96, n++) { if (n % 2) continue; g.fillStyle = n % 4 ? paper : accent; g.beginPath(); g.moveTo(0, y + 190); g.lineTo(190, y); g.lineTo(190, y + 96); g.lineTo(0, y + 286); g.fill(); } g.restore();
    const x = 266, w = W - x - 80; mark(x, top - 60, 210, ink); block(x, top + 150, w, low - top - 250, ink, true); small(a.foot, x, low, w, accent, 600);
  } else if (a.model === 'cartaz') {
    const box = Math.round(H * (a.detail.trim() ? .33 : .2)), y0 = H - box; mark(M, top - 70, 190, ink);
    const room = y0 - top - 160, t = fit(a.title || ' ', '800 $px ' + sans, W - 2 * M, a.percent ? room * .42 : room, 300, 48, .98); let y = write(t, M, top + 116, ink); if (a.percent) { const pz = Math.min((y0 - y - 60) * 1.15, 460); g.font = `800 ${pz}px ${sans}`; g.fillStyle = accent; g.fillText('-' + a.percent + '%', M - 8, y + 20 + pz * .76, W - 2 * M); }
    g.fillStyle = ink; g.fillRect(0, y0, W, box); if (a.detail.trim()) write(fit(a.detail, '500 $px ' + sans, W - 2 * M, low - y0 - 130, 50, 24, 1.32), M, y0 + 54, paper); small(a.foot, M, low, W - 2 * M, paper, 600);
  } else if (a.model === 'foto') {
    photo(0, 0, W, H); const shade = g.createLinearGradient(0, 0, 0, H), rgb = [1, 3, 5].map(i => parseInt(paper.slice(i, i + 2), 16)).join(','); for (const [p, o] of [[0, .72], [.2, .1], [.36, .12], [.68, .86], [1, .97]]) shade.addColorStop(p, `rgba(${rgb},${o})`); g.fillStyle = shade; g.fillRect(0, 0, W, H);
    if (a.photo) mark(M, top - 60, 210, ink); else small(a.shop, M, top, W - 2 * M, ink, 600, 42); block(M, H * .42, W - 2 * M, low - H * .42 - 90, ink, true); small(a.foot, M, low, W - 2 * M, ink, 600);
  } else {
    const half = Math.round(H * .46); photo(0, 0, W, half); g.fillStyle = accent; g.fillRect(0, half, W, 12);
    if (a.photo) mark(M, half + 42, 150, accent); else small(a.shop, M, half + 92, W - 2 * M, accent, 600, 38); const by = half + (a.photo ? 194 : 126); block(M, by, W - 2 * M, low - by - 150, ink, false, 120); small(a.foot, M, low, W - 2 * M, ink, 600);
  }
  a.file = null; const turn = a.turn = (a.turn || 0) + 1, jpg = !!a.photo && /foto|meia/.test(a.model), type = jpg ? 'image/jpeg' : 'image/png';
  cv.toBlob(b => { if (art === a && a.turn === turn) a.file = new File([b], `arte-${a.size}.${jpg ? 'jpg' : 'png'}`, { type }); }, type, .93);
}
function saveFile(file) { const a = document.createElement('a'), u = URL.createObjectURL(file); a.href = u; a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4); }
async function giveFile(file) { if (!file) throw new Error('Preparando o arquivo. Toque de novo.'); if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer:coarse)').matches) try { return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; } saveFile(file); }
// Comprovante de pagamento: bilhete de papel rasgado, com canhoto, que sai em PDF.
let slip = null;
function drawSlip() {
  const cv = $('#arte'); if (!cv || !slip) return; const x = slip, g = cv.getContext('2d'), W = 1080, A = 44, B = W - 44, L = 116, R = W - 116, ink = '#171a19', soft = '#5d625f', paper = '#f3efe5', serif = 'ui-serif,"New York",Georgia,serif', sans = '-apple-system,"Segoe UI",Roboto,sans-serif';
  const noteFont = '400 36px ' + sans, note = ['']; g.font = noteFont;
  for (let w of x.note.trim().split(/\s+/)) { while (g.measureText(w).width > R - L) { let n = w.length; while (g.measureText(w.slice(0, n)).width > R - L) n--; if (note.at(-1)) note.push(''); note[note.length - 1] = w.slice(0, n); note.push(''); w = w.slice(n); } const next = note.at(-1) ? note.at(-1) + ' ' + w : w; if (g.measureText(next).width > R - L) note.push(w); else note[note.length - 1] = next; }
  if (!note.at(-1)) note.pop();
  const T = 64, band = 600 + x.lines.length * 72, cut = band + 270 + (note.length ? 30 + note.length * 50 : 0), end = cut + 390, H = end + 64;
  cv.width = W; cv.height = H; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  // O rasgo é sorteado pelo número, para não mudar a cada letra do recado.
  let seed = [...String(x.no)].reduce((n, c) => n * 31 + c.charCodeAt(0), 7) % 2147483647 || 1; const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const torn = (y, from, to) => { const way = Math.sign(to - from); for (let px = from; (to - px) * way > 0; px += way * (9 + rnd() * 20)) g.lineTo(px, y + (rnd() - .5) * 26 + Math.sin(px / 90) * 7); g.lineTo(to, y); };
  g.beginPath(); g.moveTo(A, T); torn(T, A, B); g.lineTo(B, end); torn(end, B, A); g.closePath(); g.save(); g.shadowColor = 'rgba(0,0,0,.28)'; g.shadowBlur = 26; g.shadowOffsetY = 8; g.fillStyle = paper; g.fill(); g.restore();
  const put = (t, font, px, y, color = ink, align = 'left', max = R - L) => { g.font = font; g.fillStyle = color; g.textAlign = align; g.fillText(t, px, y, max); }, rule = (y, w, from = L, to = R) => { g.strokeStyle = ink; g.lineWidth = w; g.beginPath(); g.moveTo(from, y); g.lineTo(to, y); g.stroke(); };
  const shop = x.shop.name || 'Barbearia';
  put(shop, '500 64px ' + serif, L, 178); put([x.shop.address, x.shop.phone].filter(Boolean).join(', '), '400 30px ' + sans, L, 228, soft); rule(266, 3);
  put('Comprovante de pagamento', '600 40px ' + sans, L, 338); put('Nº ' + x.no, '400 34px ' + sans, R, 338, soft, 'right', 200);
  put(x.name, '500 76px ' + serif, L, 446); put([x.role, x.period].filter(Boolean).join(', '), '400 36px ' + sans, L, 502, soft);
  let y = 590; for (const [n, v] of x.lines) { put(n, '400 38px ' + sans, L, y, ink, 'left', 540); put(v, '400 38px ' + sans, R, y, ink, 'right', 280); y += 72; }
  g.fillStyle = ink; g.fillRect(L - 26, band - 30, R - L + 52, 150); put('Total pago', '600 42px ' + sans, L, band + 60, paper, 'left', 300); put(money(x.total), '500 92px ' + serif, R, band + 76, paper, 'right', 540);
  put('Pago em ' + shortDay(x.day) + (x.method ? ', ' + (x.method === 'pix' ? 'Pix' : PAY[x.method].toLowerCase()) : ''), '400 36px ' + sans, L, band + 186, soft);
  y = band + 252; for (const l of note) { put(l, noteFont, L, y); y += 50; }
  g.fillStyle = '#fff'; for (const px of [A, B]) { g.beginPath(); g.arc(px, cut, 30, 0, 7); g.fill(); }
  g.save(); g.setLineDash([16, 14]); rule(cut, 4, A + 46, B - 46); g.restore();
  put('Canhoto da barbearia', '600 34px ' + sans, L, cut + 82); put('Nº ' + x.no, '400 32px ' + sans, R, cut + 82, soft, 'right', 200);
  put(x.name + ', ' + x.period, '400 34px ' + sans, L, cut + 140, ink, 'left', 520); put(money(x.total), '500 52px ' + serif, R, cut + 144, ink, 'right', 320);
  rule(cut + 278, 2, L, 690); put('Recebi o valor acima. Assinatura de ' + x.name, '400 28px ' + sans, L, cut + 320, soft); put('Data', '400 28px ' + sans, 740, cut + 262, soft); rule(cut + 278, 2, 740, R);
  x.file = null; const turn = x.turn = (x.turn || 0) + 1;
  cv.toBlob(async b => { const pdf = slipPdf(new Uint8Array(await b.arrayBuffer()), W, H); if (x.turn === turn) x.file = new File([pdf], 'comprovante-' + x.no + '-' + (x.name.normalize('NFD').replace(/[^\w ]/g, '').trim().replace(/ +/g, '-').toLowerCase() || 'pagamento') + '.pdf', { type: 'application/pdf' }); }, 'image/jpeg', .93);
}
// Um PDF de uma página, do tamanho do bilhete, com a imagem dentro.
function slipPdf(jpg, w, h) {
  const enc = new TextEncoder(), parts = [], at = []; let size = 0; const add = p => { const u = typeof p === 'string' ? enc.encode(p) : p; parts.push(u); size += u.length; }, obj = (n, ...body) => { at[n] = size; add(n + ' 0 obj\n'); body.forEach(add); add('\nendobj\n'); };
  const pw = 420, ph = Math.round(pw * h / w), draw = `q ${pw} 0 0 ${ph} 0 0 cm /I Do Q`;
  add('%PDF-1.4\n'); obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>');
  obj(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${pw} ${ph}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>`);
  obj(4, `<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>\nstream\n`, jpg, '\nendstream');
  obj(5, `<</Length ${draw.length}>>\nstream\n${draw}\nendstream`); const x = size;
  add('xref\n0 6\n0000000000 65535 f \n' + at.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
async function openSlip(data, undo) {
  slip = { note: '', ...data, shop: (await api('GET', '/catalog')).shop || {} };
  modal(h`<div class="sheet slip"><h2>Comprovante</h2><canvas id="arte" role="img" aria-label="Comprovante de ${money(slip.total)} para ${slip.name}"></canvas><label>Recado (opcional)<input id="recado" type="text" maxlength="160" placeholder="Ex.: Obrigado pelo mês!"></label>${btn('slipGive', 'Compartilhar em PDF', 'main wide')}${undo ? btn(undo, 'Desfazer pagamento', 'plain danger wide', { id: slip.no, t: money(slip.total) }) : ''}<button type="button" class="btn line wide" data-close>Fechar</button></div>`); drawSlip();
}
const staffSlip = (x, p) => openSlip({ no: p.id, name: x.name, role: x.role, period: monthName(p.month).toLowerCase().replace(/ de \d{4}$/, '') + ' de ' + p.month.slice(0, 4), total: p.total_cents, day: p.day, method: p.method, lines: [['Salário', p.salary_cents], ['Comissão', p.commission_cents], ['Bônus', p.bonus_cents], ['Descontos', -p.discount_cents], ['Vales já recebidos', -p.advance_cents], ['Passa para o próximo acerto', p.total_cents - (p.salary_cents + p.commission_cents + p.bonus_cents - p.discount_cents - p.advance_cents)]].filter(l => l[1]).map(([n, v]) => [n, (v < 0 ? '- ' : '') + money(Math.abs(v))]) }, 'payDrop');
const commSlip = (p, x) => openSlip({ no: 'C' + x.id, name: p.name, role: 'Comissão', period: shortDay(x.from_day) + ' a ' + shortDay(x.to_day), total: x.amount_cents, day: x.day, method: x.method, lines: [[plural(x.n, 'atendimento', 'atendimentos'), money(x.base_cents)], ['Comissão de ' + x.percent + '%', money(x.amount_cents)]] });
// Financeiro
let fin = { month: null };
const monthNow = () => fin.month || cfg.today.slice(0, 7), monthName = m => { const t = cap(date(m + '-01', { month: 'long' })); return m.slice(0, 4) === cfg.today.slice(0, 4) ? t : t + ' de ' + m.slice(0, 4); };
const CATS = { funcionarios: 'Funcionários', aluguel: 'Aluguel', contas: 'Luz, água e internet', produtos: 'Produtos e material', equipamento: 'Equipamento', impostos: 'Impostos e taxas', divulgacao: 'Divulgação', outros: 'Outros' };
const headMonth = title => title ? headDay(title, monthName(fin.month), fin.month === cfg.today.slice(0, 7), 'finShift') : headDay(monthName(fin.month), 'Contas até o fim deste mês', fin.month === cfg.today.slice(0, 7), 'finShift');
const owedText = v => (v < 0 ? '- ' : '') + money(Math.abs(v)), cents = v => Math.round(Number(v) * 100), reais = (name, label, v) => field(name, label, { type: 'number', min: 0, step: '0.01', inputmode: 'decimal', ...(v === undefined ? {} : { value: v / 100 }) });
const pickPay = first => h`<label>Forma de pagamento<select name="method">${first && h`<option value="">${first}</option>`}${Object.keys(PAY).map(k => h`<option value="${k}">${PAY[k]}</option>`)}</select></label>`;
const billFields = e => [field('name', 'Nome', { value: e?.name || '', maxlength: 80 }), h`<label>Tipo<select name="category">${Object.keys(CATS).filter(k => k !== 'funcionarios').map(k => h`<option value="${k}" ${new Raw(e?.category === k ? 'selected' : '')}>${CATS[k]}</option>`)}</select></label>`, reais('value', 'Valor em reais', e?.cents), field('due', 'Vencimento', { type: 'date', value: e?.due || (fin.month === cfg.today.slice(0, 7) ? cfg.today : fin.month + '-01') })];
const photoBtns = (kind, id, has) => [btn('photo', has ? 'Trocar foto' : 'Pôr foto', 'plain', { kind, id }), has && btn('unphoto', 'Tirar foto', 'plain danger', { kind, id })];
const checks = (title, prefix, all, on) => h`<fieldset class="checks"><legend>${title}</legend>${Object.entries(all).map(([k, n]) => h`<label><input type="checkbox" name="${prefix}${k}" ${new Raw(on.includes(k) ? 'checked' : '')}>${n}</label>`)}</fieldset>`;
const pickSv = (title, all, on, first) => h`<fieldset class="checks many"><legend>${title}</legend>${first}${all.map(s => h`<label><input type="checkbox" name="sv_${s.id}" ${new Raw(on.includes(s.id) ? 'checked' : '')}>${s.name}</label>`)}</fieldset>`, svOf = f => Object.keys(f).filter(k => k.startsWith('sv_')).map(k => +k.slice(3));
const shut = (fn, msg) => go(async () => { await fn(); if ($('#dlg').open) $('#dlg').close(); }, msg);
const howPaid = (title, text, act, id, k = '') => modal(h`<div class="sheet"><h2>${title}</h2><p class="muted">${text}</p><div class="opts">${Object.keys(PAY).map(v => btn(act, PAY[v], '', { id, v, k }))}</div><button type="button" class="btn line wide" data-close>Voltar</button></div>`);
async function recart(l) {
  const was = document.activeElement?.dataset, key = was?.act && `[data-act="${was.act}"][data-id="${was.id}"]` + (was.v ? `[data-v="${was.v}"]` : '');
  draft.services = l; await render(); const d = $('#dlg');
  if (!l.length) { d.close(); toast('Carrinho vazio.'); return; }
  if (d.open) { const y = d.scrollTop; d.innerHTML = cartView(); d.scrollTop = y; (key && $(key + ':not([disabled])', d) || $('[data-close]', d))?.focus(); }
}
const go = async (fn, msg) => { await fn(); if (msg) toast(msg); await render(); };
const MANY = 'Escolha até oito serviços por vez.';
const acts = {
  back,
  item: e => { const { kind } = e, shop = kind === 'shop', pro = kind === 'pros', block = kind === 'blocks', x = shop ? setup.shop : setup[kind].find(i => i.id === +e.id), name = block ? `${x.pro}, ${shortDay(x.day)}` : x.name || 'Sua barbearia', pic = shop ? x.cover : x.photo, photo = { kind: shop ? 'cover' : 'pro', id: e.id };
    const sub = pro ? proSub(x) : shop ? x.address : block ? `${hm(x.start_min)} a ${hm(x.end_min)}${x.reason ? ', ' + x.reason : ''}` : kind === 'services' ? `${x.minutes} min, ${money(x.price_cents)}, ${x.points} pontos` : kind === 'rewards' ? x.cost + ' pontos' : money(x.price_cents);
    modal(h`<div class="sheet"><div class="sheet-top">${pro && ava(x)}<div class="grow"><h2>${name}</h2><p class="muted">${sub}</p></div></div><div class="opts">
      ${(pro || shop) && btn('photo', pic ? 'Trocar foto' : 'Pôr foto', '', photo)}${pro && [btn('hours', 'Horários de trabalho', '', { id: e.id }), btn('prices', 'Preços dele', '', { id: e.id }), btn('access', x.login ? 'Trocar e-mail ou senha de acesso' : 'Criar acesso para o barbeiro', '', { id: e.id })]}${!block && (shop ? btn('shop', 'Editar dados') : btn('edit', pro ? 'Editar nome' : 'Editar', '', { kind, id: e.id }))}
      ${(pro || shop) && pic && btn('unphoto', 'Tirar foto', 'danger', photo)}${pro && x.login && btn('unaccess', 'Tirar acesso ao app', 'danger', { id: e.id, name: x.name })}${!shop && btn('remove', 'Remover ' + (block ? 'bloqueio' : TITLE[kind]), 'danger', { kind, id: e.id, name: block ? 'este bloqueio' : x.name })}</div><button type="button" class="btn line wide" data-close>Fechar</button></div>`); },
  demo: async e => { user = (await api('POST', '/demo-login', { role: e.role })).user; location.hash = TABS[area()][0][0]; await render(); },
  logout: () => go(async () => { await api('POST', '/logout'); user = null; seekText = ''; draft = blank(); location.hash = 'entrar'; }),
  service: e => { const v = +e.v, s = draft.services; if (!s.includes(v) && s.length >= 8) throw new Error(MANY); draft.services = s.includes(v) ? s.filter(x => x !== v) : [...s, v]; return render(); },
  prices: async e => { const d = await api('GET', '/admin/setup'), p = d.pros.find(x => x.id === +e.id); formModal('Preços de ' + p.name, 'prices', [h`<p class="small muted">Vale para os próximos agendamentos. Quem já marcou mantém o preço.</p>`, d.services.filter(s => s.pros.includes(p.id)).map(s => reais('s' + s.id, `${s.name} (padrão ${money(s.price_cents)})`, priceOf(s, p.id)))], h`data-id="${p.id}"`); },
  stepBack: async () => { if (draft.step === 1) { location.hash = 'inicio'; return; } draft.step--; await render(); roll(0); },
  step: async e => { draft.step = +e.v; await render(); roll(0); },
  part: e => { draft.part = e.v; draft.start = null; return render(); },
  withPro: e => { draft.pro = +e.id; draft.who = null; draft.step = 2; location.hash = 'agendar'; },
  shot: e => { modal(h`<div class="shot"><img alt="Foto do corte" data-api="/api/cut-photo/${e.id}"><div class="row actions"><button type="button" class="btn main" data-close>Fechar</button>${e.only === undefined && btn('unshot', 'Apagar foto', 'plain danger', { id: e.id })}</div></div>`); },
  unshot: async e => { if (await ask('Apagar esta foto?', 'Ela sai do histórico para o cliente e para a barbearia. Isso não pode ser desfeito.', 'Apagar foto', true)) await go(() => api('DELETE', '/cut-photo/' + e.id), 'Foto apagada.'); },
  cutPhoto: e => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => i.files[0] && sendCut(i.files[0], e.id).catch(x => toast(x.message)); i.click(); },
  cutNote: async e => { const a = (await api('GET', '/admin/client/' + sub())).cuts.find(x => x.id === +e.id); if (a) formModal('Como foi o corte', 'cutNote', h`<input type="hidden" name="id" value="${a.id}"><label>Anotação para o próximo barbeiro<textarea name="note" rows="4" maxlength="400" placeholder="Ex.: máquina 2 nas laterais, tesoura em cima, risco do lado direito">${a.cut_note}</textarea></label>`); },
  photo: e => { if ($('#dlg').open) $('#dlg').close(); const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => i.files[0] && sendPhoto(i.files[0], e).catch(x => toast(x.message)); i.click(); },
  unphoto: e => go(async () => { if ($('#dlg').open) $('#dlg').close(); await api('DELETE', e.kind === 'me' ? '/me/photo' : `/admin/photo/${e.kind}/${e.id}`); if (e.kind === 'me') await reloadMe(); }, 'Foto removida.'),
  others: async () => { if (await ask('Sair dos outros aparelhos?', 'Será preciso entrar de novo neles.', 'Sair dos outros')) await go(() => api('POST', '/me/logout-others'), 'Pronto. Só este aparelho continua conectado.'); },
  more: e => { if (draft.services.length >= 8) return; draft.services = [...draft.services, +e.v]; return render(); },
  cart: () => { modal(cartView()); },
  cartQty: async e => { const id = +e.id, l = [...draft.services]; if (+e.v > 0) { if (l.length >= 8) throw new Error(MANY); l.push(id); } else l.splice(l.lastIndexOf(id), 1); await recart(l); },
  cartDrop: e => recart(draft.services.filter(x => x !== +e.id)),
  cartEmpty: () => recart([]),
  cartGo: async e => { $('#dlg').close(); draft.step = +e.v; await render(); roll(0); },
  less: e => { const s = [...draft.services], i = s.lastIndexOf(+e.v); if (i < 0) return; s.splice(i, 1); draft.services = s; return render(); },
  shop: () => formModal('Barbearia', 'shop', [field('name', 'Nome', val('name', setup.shop)), field('address', 'Endereço', val('address', setup.shop)), field('phone', 'Telefone', val('phone', setup.shop, { type: 'tel' })), h`<label>Sobre (opcional)<textarea name="about" rows="3" maxlength="600">${setup.shop.about}</textarea></label>`, field('whatsapp', 'WhatsApp com DDD (opcional)', val('whatsapp', setup.shop, { type: 'tel', required: null })), field('instagram', 'Perfil do Instagram (opcional)', val('instagram', setup.shop, { required: null })), checks('No local', 'a_', AMEN, setup.shop.amenities), checks('Como pagar', 'p_', PAY, setup.shop.payments)]),
  pro: e => { draft.pro = +e.v; return render(); }, who: e => { draft.who = +e.v; return render(); }, pickPro: async e => { const had = draft.services.length; draft.pro = +e.v; draft.who = null; draft.start = null; draft.step = 2; await render(); roll(0); if (draft.services.length < had) toast('Alguns serviços saíram: este profissional não faz.'); }, day: e => { draft.day = e.v; return render(); }, slot: async e => { draft.start = +e.v; await render(); apartNotice(); },
  together: async e => { draft.start = +e.v; draft.part = draft.start < 720 ? 'Manhã' : draft.start < 1080 ? 'Tarde' : 'Noite'; await render(); toast('Pronto: ' + grid.plans[draft.start].map(p => hm(p.start)).join(' e ') + ', um logo depois do outro.'); },
  async book() {
    let id, ids, starts; try { ({ id, ids, starts } = await api('POST', '/appointments', { services: draft.final.services, pro: draft.final.pro, day: draft.day, start: draft.start, reminders: draft.remind ?? user.reminders })); } catch (x) { toast(x.message); return render(); }
    draft = blank(draft.pro); const moved = new Promise(r => addEventListener('hashchange', r, { once: true })); location.hash = 'horario/' + id; await moved;
    const a = (await refreshSoon()).find(x => x.id === id); if (!a) return;
    for (const x of soon) if (ids.includes(x.id)) markPast(x); // não avisa do que acabou de marcar
    if (starts.length > 1) tell('Seus horários ficaram separados', `${cap(longDay(a.day))}: ${inWords(starts.map(hm))}, com ${a.pro}.`, 'separado:' + id);
    modal(h`<div class="done"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22"/><path d="M15 24.500l6.500 6.500L34 18"/></svg><h2>Agendamento realizado com sucesso</h2><p class="when">${longDay(a.day)}, às ${starts.map(hm).join(' e ')}</p><p class="muted">${starts.length > 1 ? `${starts.length} horários` : names(a)} com ${a.pro}</p>${starts.length > 1 && h`<p class="muted">Os horários ficaram separados porque o tempo entre eles já estava ocupado.</p>`}
      <p class="small muted">Confirme sua presença para a barbearia saber que você vem. Se não puder ir, cancele pelo app.${a.reminders.length ? ' Avisaremos ' + whenList(a.reminders) + ', com o app aberto.' : ''}</p>${btn('confirm', 'Confirmar presença', 'main wide', { id })}<button type="button" class="btn line wide" data-close>Confirmar depois</button>${starts.length === 1 && h`<a class="btn plain" href="/api/appointments/${id}/ics" download>Pôr na agenda do celular</a>`}</div>`);
  },
  async again(e) { const c = await api('GET', '/catalog'), n = e.names.split('|'), p = c.pros.find(x => x.name === e.pro), find = x => c.services.filter(s => (!p || s.pros.includes(p.id)) && (s.name === x || plain(s.name) === plain(x))).sort((a, b) => (b.name === x) - (a.name === x) || a.pros.length - b.pros.length)[0]?.id;
    draft = blank(p ? p.id : 0); draft.services = n.map(find).filter(Boolean); draft.step = draft.services.length ? 3 : 2; location.hash = 'agendar'; if (draft.services.length < n.length) toast('Um serviço daquela visita não está mais na lista. Escolha outro.'); },
  confirm: async e => { await api('POST', `/appointments/${e.id}/confirm`); if ($('#dlg').open) $('#dlg').close(); hush(); toast('Presença confirmada. Até lá!'); await refreshSoon(); await render(); },
  remindAt: e => { const v = +e.v, l = draft.remind ?? user.reminders; draft.remind = l.includes(v) ? l.filter(x => x !== v) : [...l, v]; return render(); },
  remindEdit: async e => { const a = (await refreshSoon()).find(x => x.id === +e.id); if (!a) return toast('Este horário já começou.'); formModal('Avisos deste horário', 'apptReminders', h`<input type="hidden" name="id" value="${a.id}">${remindBoxes(a.reminders)}`); },
  confirmFor: e => go(() => api('POST', '/admin/confirm/' + e.id), 'Presença confirmada.'),
  hush: () => hush(), see: () => { hush(); location.hash = 'horarios'; },
  allow: async () => { const p = await Notification.requestPermission(); toast(p === 'granted' ? 'Notificações ligadas.' : 'Notificações não autorizadas.'); await render(); },
  take: async e => { if (await ask(`Cancelar só ${e.name}?`, 'Os outros serviços continuam marcados. O horário de início não muda, e o que vem depois é adiantado.', 'Cancelar este serviço', true)) await go(() => api('POST', `/appointments/${e.id}/remove`, { item: +e.v }), 'Serviço cancelado. O resto continua marcado.'); },
  cancel: async e => { if (await ask('Cancelar este horário?', 'Ele volta a ficar livre para outros clientes.', 'Cancelar horário', true)) await go(() => api('POST', `/appointments/${e.id}/cancel`), 'Horário cancelado.'); },
  redeem: async e => { if (await ask(e.name, `Trocar ${e.cost} pontos por este prêmio? Você retira no balcão.`, 'Trocar')) await go(() => api('POST', `/rewards/${e.id}/redeem`), 'Troca feita. Retire no balcão.'); },
  plan: async e => { if (await ask(e.name, `O pagamento de ${money(+e.price)} é feito na barbearia. O plano começa a valer quando ela confirmar.`, 'Pedir')) await go(() => api('POST', `/plans/${e.id}/request`), 'Plano pedido.'); },
  earnBy: e => { earn.period = e.v; return render(); }, earnNow: () => { earn.day = cfg.today; return render(); },
  earnShift: e => { const n = +e.v, d = earn.day; earn.day = earn.period === 'month' ? n < 0 ? plus(d.slice(0, 8) + '01', -1) : plus(d.slice(0, 8) + '01', 32) : plus(d, n * (earn.period === 'week' ? 7 : 1)); return render(); },
  earnOpen: e => { earn = { period: earn.period === 'month' ? 'week' : 'day', day: e.v }; roll(0); return render(); },
  earnLate: e => { agendaDay = e.v; location.hash = 'agenda'; },
  toDay: e => { agendaDay = e.v; return render(); },
  today: () => { agendaDay = cfg.today; return render(); },
  shift: e => { agendaDay = plus(agendaDay, +e.v); return render(); },
  async appt(e) {
    if (e.to === 'complete') return howPaid('Como o cliente pagou?', 'O atendimento é concluído agora, com os pontos e o uso do plano. Se um plano cobre tudo, toque em qualquer opção: o valor fica zerado.', 'finish', e.id);
    const t = { noshow: ['Cliente faltou?', 'O atendimento fecha sem cobrança e sem pontos.', 'Marcar falta'], cancel: ['Cancelar este atendimento?', 'O app não avisa o cliente. Ligue para ele.', 'Cancelar atendimento'] }[e.to];
    if (!await ask(...t, e.to === 'cancel')) return;
    await go(() => api('POST', `/admin/appointments/${e.id}/${e.to}`));
  },
  purchase: async e => { if (e.to === 'confirm') return howPaid('Como o plano foi pago?', 'Toque só depois de receber. O plano começa a valer agora.', 'activate', e.id); if (await ask('Recusar pedido?', 'O pedido sai da lista.', 'Recusar', true)) await go(() => api('POST', `/admin/purchases/${e.id}/cancel`), 'Pedido recusado.'); },
  finish: e => shut(async () => { const r = await api('POST', `/admin/appointments/${e.id}/complete`, { method: e.v }); toast(r.paid_cents ? `Concluído. Recebido ${money(r.paid_cents)} em ${BY[e.v].toLowerCase()}.` : 'Concluído. Coberto pelo plano, nada a receber.'); }),
  activate: e => shut(() => api('POST', `/admin/purchases/${e.id}/confirm`, { method: e.v }), 'Plano ativado.'),
  setMethod: e => shut(() => api('PUT', `/admin/method/${e.k}/${e.id}`, { method: e.v }), 'Forma de pagamento trocada.'),
  newFor: e => { nb = freshBook(); location.hash = 'novo/' + e.id; },
  nbWho: e => { nb.client = +e.v || null; return render(); }, nbNew: e => { nb.fresh = !!e.v; return render(); },
  nbService: e => { const v = +e.v; if (!nb.services.includes(v) && nb.services.length >= 8) throw new Error(MANY); nb.services = nb.services.includes(v) ? nb.services.filter(x => x !== v) : [...nb.services, v]; return render(); },
  nbPro: e => { nb.pro = +e.v; return render(); }, nbDay: e => { nb.day = e.v; return render(); }, nbStart: e => { nb.start = +e.v; nb.t = ''; return render(); },
  async nbSave() {
    if (!nb.client && !nb.fresh) throw new Error('Escolha o cliente.'); if (!nb.client && nb.name.trim().length < 2) throw new Error('Preencha o nome do cliente.'); const start = nb.t ? mins(nb.t) : nb.start; if (start === null) throw new Error('Escolha a hora.');
    const r = await api('POST', '/admin/book', { ...(nb.client ? { client: nb.client } : { name: nb.name, phone: nb.phone }), services: nb.services, pro: nb.pro, day: nb.day, start }); agendaDay = nb.day; toast(`Marcado para ${longDay(nb.day).toLowerCase()}, às ${r.starts.map(hm).join(' e ')}.`); nb = freshBook(); location.replace('#agenda');
  },
  mvPro: e => { mv.pro = +e.v; return render(); }, mvDay: e => { mv.day = e.v; return render(); }, mvStart: e => { mv.start = +e.v; return render(); },
  async mvSave() { if (mv.start === null) throw new Error('Escolha a nova hora.'); await api('POST', '/admin/move/' + mv.id, { pro: mv.pro, day: mv.day, start: mv.start }); agendaDay = mv.day; toast(`Mudou para ${longDay(mv.day).toLowerCase()}, às ${hm(mv.start)}.`); mv = { id: 0 }; location.replace('#agenda'); },
  peopleBy: e => { people.f = e.v; return render(); },
  editClient: e => formModal('Editar cliente', 'client', [field('name', 'Nome', { value: e.name, maxlength: 80 }), field('phone', 'Celular com DDD (opcional)', { type: 'tel', value: e.phone, required: null })], h`data-id="${e.id}"`),
  cashShift: e => { cashDay = +e.v ? plus(cashDay, +e.v) : cfg.today; return render(); },
  sell: () => formModal('Vender produto', 'sell', [h`<label>Produto<select name="product">${manage.cash.products.map(p => h`<option value="${p.id}">${p.name}, ${money(p.price_cents)}</option>`)}</select></label>`, field('qty', 'Quantidade', { type: 'number', min: 1, max: 99, value: 1 }), h`<label>Como pagou<select name="method">${Object.keys(PAY).map(k => h`<option value="${k}">${PAY[k]}</option>`)}</select></label>`]),
  closeDay: () => { const d = manage.cash, x = d.closing; formModal('Fechar o caixa', 'closeDay', [h`<p class="small muted">Entraram ${money(d.by.dinheiro)} em dinheiro neste dia${d.outCash ? ' e saíram ' + money(d.outCash) : ''}. Conte o que está na gaveta, com o troco.</p>`, field('start', 'Troco no começo do dia, em reais', { type: 'number', min: 0, step: '0.01', value: x ? x.start_cents / 100 : 0 }), field('counted', 'Dinheiro contado agora, em reais', { type: 'number', min: 0, step: '0.01' }), field('note', 'Observação (opcional)', { required: null, maxlength: 200, value: x?.note || '' })]); },
  entry: async e => { if (e.k !== 'sale') return howPaid('Trocar forma de pagamento', 'O valor não muda.', 'setMethod', e.id, e.k); const s = manage.cash.sales.find(x => x.id === +e.id); if (await ask('Desfazer a venda?', `${s.qty} ${s.what}, ${money(s.cents)}, sai do caixa.`, 'Desfazer venda', true)) await go(() => api('DELETE', '/admin/sales/' + e.id), 'Venda desfeita.'); },
  goods: () => formModal('Novo produto', 'goods', [field('name', 'Nome', { maxlength: 80, placeholder: 'Pomada, gel, óleo' }), reais('price', 'Você vende por, em reais'), reais('cost', 'Você paga por unidade, em reais', 0), field('qty', 'Quantas unidades você tem', { type: 'number', min: 0, value: 0 }), field('min', 'Avisar para comprar quando restarem', { type: 'number', min: 0, value: 3 })]),
  stockIn: e => { const p = manage.stock.find(x => x.id === +e.id); formModal('Chegou mais ' + p.name, 'stock', [field('qty', 'Quantas unidades chegaram', { type: 'number', min: 1 }), field('paid', 'Quanto pagou no total, em reais (opcional)', { type: 'number', min: 0, step: '0.01', required: null }), pickPay('Ainda não paguei'), h`<p class="small muted">Se puser o valor, a compra já entra em Despesas.</p>`], h`data-id="${p.id}" data-k="entrada"`); },
  stockOpen: e => { const p = manage.stock.find(x => x.id === +e.id), row = (n, v) => h`<div><dt>${n}</dt><dd class="num">${v}</dd></div>`; modal(h`<div class="sheet"><h2>${p.name}</h2><p class="${p.stock !== null && p.stock <= p.min_stock ? 'overdue' : 'muted'}">${stockText(p)}</p>
    <dl class="lines">${row('Você vende por', money(p.price_cents))}${p.cost_cents > 0 && row('Você paga', money(p.cost_cents))}${p.cost_cents > 0 && row('Sobra em cada venda', owedText(p.price_cents - p.cost_cents))}</dl>
    ${btn('stockIn', 'Chegou mais', 'main wide', { id: p.id })}<div class="opts">${p.stock > 0 && btn('stockDo', 'Usei ou perdi', '', { id: p.id, k: 'perda' })}${btn('stockDo', 'Corrigir quantidade', '', { id: p.id, k: 'contagem' })}${btn('stockSet', 'Editar produto', '', { id: p.id })}</div><button type="button" class="btn line wide" data-close>Voltar</button></div>`); },
  stockDo: e => formModal(e.k === 'perda' ? 'Usei ou perdi' : 'Corrigir quantidade', 'stock', [field('qty', e.k === 'perda' ? 'Quantas unidades saíram' : 'Quantas unidades há agora', { type: 'number', min: e.k === 'perda' ? 1 : 0 }), field('note', 'Motivo (opcional)', { required: null, maxlength: 120 })], h`data-id="${e.id}" data-k="${e.k}"`),
  stockSet: e => { const p = manage.stock.find(x => x.id === +e.id); formModal('Editar produto', 'stockSet', [field('name', 'Nome', { maxlength: 80, value: p.name }), reais('price', 'Você vende por, em reais', p.price_cents), reais('cost', 'Você paga por unidade, em reais', p.cost_cents), field('min', 'Avisar para comprar quando restarem', { type: 'number', min: 0, value: p.min_stock })], h`data-id="${p.id}"`); },
  promo: e => { const p = manage.promo.promos.find(x => x.id === +e.id); formModal(p ? 'Editar promoção' : 'Nova promoção', 'promo', [field('title', 'Título', { maxlength: 60, value: p?.title || '', placeholder: 'Terça do corte' }), field('detail', 'Descrição (opcional)', { required: null, maxlength: 160, value: p?.detail || '' }), field('percent', 'Desconto em % (zero para só avisar)', { type: 'number', min: 0, max: 90, value: p?.percent ?? 10 }), pickSv('Vale para', manage.promo.services, p?.services || [], h`<label><input type="checkbox" name="all" ${new Raw(!p || !p.services ? 'checked' : '')}>Todos os serviços</label>`), field('from', 'Começa em', { type: 'date', value: p?.from_day || cfg.today }), field('to', 'Termina em', { type: 'date', value: p?.to_day || plus(cfg.today, 7) })], h`data-id="${p?.id || ''}"`); },
  promoEnd: async e => { if (await ask('Apagar a promoção?', 'Ela some do app do cliente agora. Quem já marcou mantém o preço.', 'Apagar', true)) await go(() => api('DELETE', '/admin/promos/' + e.id), 'Promoção apagada.'); },
  art: e => showArt(manage.promo.promos.find(x => x.id === +e.id), '#gestao/promocoes'), artGive: () => giveFile(art.file),
  artSet: e => { art[e.k] = e.v; for (const b of document.querySelectorAll(`[data-act=artSet][data-k=${e.k}]`)) b.setAttribute('aria-pressed', String(b.dataset.v === e.v)); localStorage.setItem('arte', JSON.stringify({ model: art.model, tone: art.tone, size: art.size })); drawArt(); },
  artNoPhoto: () => { art.photo = null; return render(); },
  campBy: e => { camp.g = e.v; return render(); }, campMsg: e => { camp.m = e.v; camp.text = null; if (manage.camp[e.v][3]) camp.g = manage.camp[e.v][3]; return render(); },
  campArt: () => { const text = camp.text.replace(/^Oi, \{nome\}! */, '').replaceAll('{nome}', 'pessoal').trim(); showArt({ title: manage.camp[camp.m][1], percent: 0, detail: text, foot: camp.link ? appLink().replace(/^https?:\/\/|\/$/g, '') : manage.promo.shop }, '#gestao/divulgar'); },
  campCopy: async () => { try { await navigator.clipboard.writeText(campText('pessoal')); } catch { throw new Error('Não deu para copiar. Selecione o texto e copie.'); } toast('Mensagem copiada.'); },
  campShare: async () => { if (!navigator.share) return acts.campCopy(); try { await navigator.share({ text: campText('pessoal') }); } catch (e) { if (e.name !== 'AbortError') throw new Error('Não deu para compartilhar. Use Copiar mensagem.'); } }, campSent: e => api('POST', `/admin/clients/${e.id}/sent`),
  clientDo: async e => { if (e.to === 'block' && !await ask('Bloquear este cliente?', 'Ele não consegue marcar pelo app até você liberar. O que já está marcado continua.', 'Bloquear', true)) return; await go(() => api('POST', `/admin/clients/${e.id}/${e.to}`), { block: 'Cliente bloqueado.', free: 'Cliente liberado.', mute: 'Não recebe mais divulgação.', unmute: 'Volta a receber divulgação.' }[e.to]); },
  sheet: async () => { const m = monthNow(), d = await api('GET', '/admin/export?month=' + m), num = v => v ? (v / 100).toFixed(2).replace('.', ',') : '', cell = v => { v = String(v); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return '"' + v.replaceAll('"', '""') + '"'; };
    const csv = '\ufeff' + [['Data', 'Tipo', 'Descrição', 'Cliente', 'Forma de pagamento', 'Entrada', 'Saída'], ...d.rows.map(r => [r.day.split('-').reverse().join('/'), r.kind, r.what, r.who, BY[r.method], num(r.cents), num(r.out)])].map(r => r.map(cell).join(';')).join('\r\n'); manage.csv = new File([csv], `caixa-${m}.csv`, { type: 'text/csv' });
    modal(h`<div class="sheet"><h2>Planilha de ${monthName(m).toLowerCase()}</h2><p class="muted">${plural(d.rows.length, 'lançamento', 'lançamentos')}, com entradas e saídas. Abre no Excel e no Google Planilhas. Traz nomes de clientes, então envie só a quem precisa.</p>${btn('sheetGive', 'Salvar ou compartilhar', 'main wide')}<button type="button" class="btn line wide" data-close>Voltar</button></div>`); },
  sheetGive: () => giveFile(manage.csv),
  finShift: e => { const n = +e.v; fin.month = !n ? cfg.today.slice(0, 7) : n < 0 ? plus(fin.month + '-01', -1).slice(0, 7) : plus(fin.month + '-01', 32).slice(0, 7); return render(); },
  finOpen: e => { fin.month = e.v; roll(0); return render(); },
  newBill: () => formModal('Nova despesa', 'bill', [...billFields(), pickPay('Ainda não paguei'), h`<label class="check"><input type="checkbox" name="repeat">Repetir todo mês</label>`]),
  bill: e => { const b = manage.bills.find(x => x.id === +e.id); modal(h`<div class="sheet"><h2>${b.name}</h2><p class="muted">${CATS[b.category]}, ${money(b.cents)}</p><div class="opts">${b.paid_day ? btn('billDo', 'Marcar como não paga', '', { id: b.id, to: 'unpay' }) : btn('billPay', 'Marcar como paga', '', { id: b.id })}${btn('billEdit', 'Editar', '', { id: b.id })}${b.repeats ? btn('billDo', 'Parar de repetir', '', { id: b.id, to: 'stop' }) : ''}${btn('billDo', 'Apagar', 'danger', { id: b.id, to: 'remove' })}</div><button type="button" class="btn line wide" data-close>Voltar</button></div>`); },
  billPay: e => howPaid('Como você pagou?', 'A despesa entra nas saídas de hoje.', 'billPaid', e.id),
  billPaid: e => shut(() => api('POST', `/admin/expenses/${e.id}/pay`, { method: e.v }), 'Conta paga.'),
  billEdit: e => { const b = manage.bills.find(x => x.id === +e.id); formModal('Editar despesa', 'bill', [...billFields(b), b.repeats ? h`<p class="small muted">A mudança vale só para este mês.</p>` : ''], h`data-id="${b.id}"`); },
  billDo: async e => { const b = manage.bills.find(x => x.id === +e.id); if (e.to === 'remove' && !await ask('Apagar a despesa?', `${b.name}, ${money(b.cents)}${b.paid_day ? ', sai das contas pagas' : ''}. ${b.repeats ? 'Os outros meses continuam.' : ''}`, 'Apagar', true)) return; if (e.to === 'stop' && !await ask('Parar de repetir?', 'Esta conta continua na lista. As próximas não aparecem mais.', 'Parar')) return; await shut(() => api('POST', `/admin/expenses/${e.id}/${e.to}`), { unpay: 'Conta voltou para a pagar.', stop: 'Não repete mais.', remove: 'Despesa apagada.' }[e.to]); },
  newStaff: () => formModal('Novo funcionário', 'staff', [field('name', 'Nome', { maxlength: 80 }), field('role', 'Função', { maxlength: 40, placeholder: 'Recepcionista' }), reais('salary', 'Salário por mês, em reais', 0)]),
  editStaff: () => { const x = manage.person; formModal(x.name, 'staff', [x.pro_id ? '' : field('name', 'Nome', { maxlength: 80, value: x.name }), field('role', 'Função', { maxlength: 40, value: x.role }), reais('salary', 'Salário por mês, em reais', x.salary_cents), h`<p class="small muted">Use zero se a pessoa ganha só comissão.</p>`], h`data-id="${x.id}"`); },
  dropStaff: async () => { const x = manage.person; if (await ask('Remover da equipe?', `${x.name} sai da lista. Os pagamentos já feitos continuam no resultado.`, 'Remover', true)) { await api('DELETE', '/admin/staff/' + x.id); toast('Funcionário removido.'); back(); } },
  entryNew: e => formModal({ vale: 'Dar vale', bonus: 'Lançar bônus', desconto: 'Lançar desconto' }[e.k], 'entry', [reais('value', 'Valor em reais'), e.k === 'vale' ? pickPay() : '', field('note', 'Observação (opcional)', { required: null, maxlength: 120 }), h`<p class="small muted">${{ vale: 'Sai do caixa hoje e é descontado no próximo pagamento.', bonus: 'Soma no próximo pagamento.', desconto: 'É tirado do próximo pagamento.' }[e.k]}</p>`], h`data-k="${e.k}"`),
  entryDrop: async e => { if (await ask('Apagar lançamento?', e.t + ' sai da conta.', 'Apagar', true)) await go(() => api('DELETE', '/admin/entries/' + e.id), 'Lançamento apagado.'); },
  payStaff: () => { const x = manage.person; howPaid(x.owed.total > 0 ? 'Como você pagou?' : 'Fechar este acerto?', x.owed.total > 0 ? `${money(x.owed.total)} para ${x.name}. O app só anota, não envia dinheiro.` : x.owed.total < 0 ? `Nada a pagar agora. ${money(-x.owed.total)} passam para o próximo acerto de ${x.name}.` : `Nada a pagar agora para ${x.name}.`, 'staffPaid', x.id); },
  staffPaid: async e => { let r; await shut(async () => { r = await api('POST', `/admin/staff/${e.id}/pay`, { month: fin.month, amount: manage.person.owed.total, method: e.v }); }, 'Pagamento registrado.'); const p = manage.person.pays.find(k => k.id === r.id); if (p) await staffSlip(manage.person, p); },
  slipOpen: e => staffSlip(manage.person, manage.person.pays.find(k => k.id === +e.id)), slipGive: () => giveFile(slip.file),
  commOpen: e => { const p = manage.comms.find(k => k.id === +e.pro); return commSlip(p, p.paid.find(k => k.id === +e.id)); },
  payDrop: async e => { if (await ask('Desfazer o pagamento?', e.t + ' volta para a conta a pagar, com os vales e a comissão.', 'Desfazer', true)) await go(() => api('DELETE', '/admin/wages/' + e.id), 'Pagamento desfeito.'); },
  commBy: e => { comm.period = e.v; return render(); },
  commShift: e => { const n = +e.v, d = comm.day; comm.day = !n ? cfg.today : comm.period === 'month' ? n < 0 ? plus(d.slice(0, 8) + '01', -1) : plus(d.slice(0, 8) + '01', 32) : plus(d, n * 7); return render(); },
  percent: e => formModal('Comissão de ' + e.name, 'percent', [field('percent', 'Porcentagem sobre os serviços', { type: 'number', min: 0, max: 100, value: e.v }), h`<p class="small muted">Vale para tudo que ainda não foi acertado. O que já foi pago não muda.</p>`], h`data-id="${e.id}"`),
  payPro: e => { manage.comm = e; howPaid('Como você pagou?', `${money(+e.v)} para ${e.name}. O app só anota, não envia dinheiro.`, 'commPaid', e.id); },
  commPaid: async e => { const c = manage.comm; let r; await shut(async () => { r = await api('POST', `/admin/commission/${c.id}/pay`, { from: c.from, to: c.to, amount: +c.v, method: e.v }); }, 'Pagamento registrado.'); const p = manage.comms.find(k => k.id === +c.id), x = p?.paid.find(k => k.id === r.id); if (x) await commSlip(p, x); },
  unpay: async e => { if (await ask('Desfazer o pagamento?', 'Os atendimentos voltam para a conta a pagar.', 'Desfazer', true)) await go(() => api('DELETE', '/admin/payouts/' + e.id), 'Pagamento desfeito.'); },
  deliver: e => go(() => api('POST', `/admin/redemptions/${e.id}/deliver`), 'Prêmio entregue.'),
  edit: e => { const x = setup[e.kind].find(i => i.id === +e.id); formModal((x ? 'Editar ' : 'Novo ') + TITLE[e.kind], 'catalog', forms[e.kind](x), h`data-kind="${e.kind}" data-id="${x?.id || ''}"`); },
  remove: async e => { if (await ask('Remover?', `${cap(e.name)} deixa de aparecer no app.`, 'Remover', true)) await go(() => api('DELETE', `/admin/${e.kind}/${e.id}`), 'Removido.'); },
  hours: e => { location.hash = 'expediente/' + e.id; },
  access: e => { const x = setup.pros.find(p => p.id === +e.id); formModal('Acesso de ' + x.name, 'access', h`<p class="small muted">Com este e-mail e senha, ${x.name} entra no app e vê só a própria agenda, os próprios horários e as fichas dos clientes. Não vê Ganhos nem Ajustes.</p>${field('email', 'E-mail de acesso', { type: 'email', autocomplete: 'off', value: x.login || '' })}${field('password', x.login ? 'Senha nova' : 'Senha, com 8 caracteres ou mais', { type: 'password', minlength: 8, autocomplete: 'new-password' })}`, h`data-id="${x.id}"`); },
  unaccess: async e => { if (await ask('Tirar o acesso?', e.name + ' sai do app em todos os aparelhos. A agenda e os horários continuam.', 'Tirar acesso', true)) await go(() => api('DELETE', `/admin/pros/${e.id}/access`), 'Acesso retirado.'); },
  schedDay: e => { sched.w = +e.v; return render(); },
  schedOn: () => { const w = sched.w; return saveSched(l => { if (l.some(r => r.weekday === w)) return l; const like = l.find(r => r.weekday > 0 && r.weekday < 6) || l[0]; return [...l, like ? { ...like, weekday: w } : { weekday: w, start_min: 540, end_min: 1140, break_start: null, break_end: null, step: 30, times: null }]; }, 'Dia aberto.'); },
  schedOff: async () => { if (await ask(`Não atender: ${dayName(sched.w)}?`, 'O dia some da lista para os clientes. Quem já está marcado continua marcado.', 'Não atender', true)) { const w = sched.w; await saveSched(l => l.filter(r => r.weekday !== w), 'Dia fechado.'); } },
  schedTime: e => saveRow(r => { const t = +e.v, on = r.times ?? listOf(r); return { ...r, times: on.includes(t) ? on.filter(x => x !== t) : [...on, t] }; }),
  schedReset: () => saveRow(r => ({ ...r, times: null }), 'Lista de volta ao intervalo.'),
  schedCopy: async () => { if (await ask('Repetir nos outros dias?', `Os outros dias em que há atendimento ficam iguais a ${dayName(sched.w)}.`, 'Repetir')) { const w = sched.w; await saveSched(l => { const m = l.find(r => r.weekday === w); return l.map(r => ({ ...m, weekday: r.weekday })); }, 'Dias iguais.'); } },
  block: e => formModal('Nova folga ou bloqueio', 'block', h`${e.id ? h`<input type="hidden" name="pro" value="${e.id}">` : h`<label>Profissional<select name="pro">${setup.pros.map(p => h`<option value="${p.id}">${p.name}</option>`)}</select></label>`}${field('day', 'Dia', { type: 'date', min: cfg.today, value: cfg.today })}<div class="two">${field('start', 'Início', { type: 'time' })}${field('end', 'Fim', { type: 'time' })}</div>${field('reason', 'Motivo (opcional)', { required: null })}`),
};
const submits = {
  async login(f) { user = (await api('POST', '/login', f)).user; location.hash = TABS[area()][0][0]; await render(); },
  async signup(f) { user = (await api('POST', '/signup', f)).user; location.hash = 'inicio'; await render(); },
  me: f => saveMe(f, 'Dados salvos.'), note: f => saveMe(f, 'Observações salvas.'),
  fav: f => { draft.pro = null; return savePrefs({ fav_pro: +f.fav_pro }, 'Favorito salvo.'); },
  reminders: f => savePrefs({ reminders: picked(f) }, 'Lembretes salvos.'),
  async cutNote(f) { await api('PUT', '/admin/cut/' + f.id, { note: f.note }); if ($('#dlg').open) $('#dlg').close(); toast('Anotação salva.'); await render(); },
  async apptReminders(f) { await api('PUT', `/appointments/${f.id}/reminders`, { reminders: picked(f) }); const a = (await refreshSoon()).find(x => x.id === +f.id); if (a) markPast(a); if ($('#dlg').open) $('#dlg').close(); toast('Avisos salvos.'); await render(); },
  email: f => go(async () => { await api('PUT', '/me/email', f); await reloadMe(); }, 'E-mail trocado.'),
  async erase(f) { if (!await ask('Excluir sua conta?', 'Seus dados são apagados e os horários marcados, cancelados. Isso não pode ser desfeito.', 'Excluir conta', true)) return;
    await api('POST', '/me/delete', f); user = null; soon = []; draft = blank(); location.hash = 'entrar'; toast('Conta excluída.'); await render(); },
  password: f => go(() => api('PUT', '/me/password', f), 'Senha trocada.'),
  async catalog(f, d) { const b = { ...f }; for (const k of ['minutes', 'points', 'service_id', 'credits', 'days', 'cost']) if (k in b) b[k] = Number(b[k]); if ('price' in b) { b.price_cents = Math.round(Number(b.price) * 100); delete b.price; }
    if (d.kind === 'services') { b.pros = Object.keys(b).filter(k => k.startsWith('pro_')).map(k => +k.slice(4)); if (!setup.pros.length) delete b.pros; }
    if (d.kind === 'plans') b.services = svOf(f);
    await api(d.id ? 'PUT' : 'POST', `/admin/${d.kind}${d.id ? '/' + d.id : ''}`, b); $('#dlg').close(); await go(() => {}, 'Salvo.'); },
  async client(f, d) { await api('PUT', '/admin/clients/' + d.id, f); $('#dlg').close(); await go(() => {}, 'Cliente salvo.'); },
  async sell(f) { await api('POST', '/admin/sales', { product: +f.product, qty: +f.qty, method: f.method }); $('#dlg').close(); await go(() => {}, 'Venda registrada.'); },
  async closeDay(f) { const c = v => Math.round(Number(v) * 100), r = await api('POST', '/admin/close', { day: cashDay, start: c(f.start), counted: c(f.counted), note: f.note }); $('#dlg').close(); await go(() => {}, r.diff ? `${r.diff < 0 ? 'Faltaram' : 'Sobraram'} ${money(Math.abs(r.diff))}.` : 'Caixa fechado, tudo certo.'); },
  async prices(f, d) { await api('PUT', '/admin/prices/' + d.id, { prices: Object.entries(f).map(([k, v]) => ({ service: +k.slice(1), price_cents: cents(v) })) }); $('#dlg').close(); await go(() => {}, 'Preços salvos.'); },
  async goods(f) { const { id } = await api('POST', '/admin/products', { name: f.name, price_cents: cents(f.price) }); await api('POST', '/admin/stock/' + id, { kind: 'contagem', qty: +f.qty, note: 'Cadastro' }); await api('PUT', '/admin/stock/' + id, { min: +f.min, cost: cents(f.cost) }); $('#dlg').close(); await go(() => {}, 'Produto cadastrado.'); },
  async stock(f, d) { await api('POST', '/admin/stock/' + d.id, { kind: d.k, qty: +f.qty, paid: f.paid ? cents(f.paid) : 0, method: f.method, note: f.note }); $('#dlg').close(); await go(() => {}, 'Estoque atualizado.'); },
  async stockSet(f, d) { await api('PUT', '/admin/products/' + d.id, { name: f.name, price_cents: cents(f.price) }); await api('PUT', '/admin/stock/' + d.id, { min: +f.min, cost: cents(f.cost) }); $('#dlg').close(); await go(() => {}, 'Produto salvo.'); },
  async promo(f, d) { const b = { title: f.title, detail: f.detail, percent: +f.percent, ...('all' in f ? { service: 0 } : { services: svOf(f) }), from: f.from, to: f.to }; await (d.id ? api('PUT', '/admin/promos/' + d.id, b) : api('POST', '/admin/promos', b)); $('#dlg').close(); await go(() => {}, 'Promoção salva.'); },
  async rules(f) { await api('PUT', '/admin/rules', { cancel_min: +f.cancel_min, horizon: +f.horizon, max_open: +f.max_open, miss_limit: +f.miss_limit, goal_cents: cents(f.goal) }); cfg = await api('GET', '/config'); toast('Regras salvas.'); back(); },
  async bill(f, d) { const b = { name: f.name, category: f.category, cents: cents(f.value), due: f.due }; await (d.id ? api('PUT', '/admin/expenses/' + d.id, b) : api('POST', '/admin/expenses', { ...b, method: f.method, repeat: 'repeat' in f })); $('#dlg').close(); if (!d.id) fin.month = f.due.slice(0, 7); await go(() => {}, 'Despesa salva.'); },
  async staff(f, d) { const b = { name: f.name, role: f.role, salary: cents(f.salary) }; await (d.id ? api('PUT', '/admin/staff/' + d.id, b) : api('POST', '/admin/staff', b)); $('#dlg').close(); await go(() => {}, 'Funcionário salvo.'); },
  async entry(f, d) { await api('POST', `/admin/staff/${manage.person.id}/entry`, { kind: d.k, cents: cents(f.value), method: f.method, note: f.note }); $('#dlg').close(); await go(() => {}, 'Lançamento salvo.'); },
  async percent(f, d) { await api('PUT', '/admin/commission/' + d.id, { percent: +f.percent }); $('#dlg').close(); await go(() => {}, 'Comissão salva.'); },
  async access(f, d) { await api('POST', `/admin/pros/${d.id}/access`, f); $('#dlg').close(); await go(() => {}, 'Acesso pronto. Passe o e-mail e a senha ao barbeiro.'); },
  schedBase: f => { if (!f.bs !== !f.be) throw new Error('Preencha o início e o fim da pausa, ou deixe os dois em branco.'); const n = { start_min: mins(f.s), end_min: mins(f.e), break_start: f.bs ? mins(f.bs) : null, break_end: f.be ? mins(f.be) : null, step: +f.step };
    return saveRow(r => { let times = null; if (r.times && r.step === n.step) { const old = listOf(r), off = old.filter(t => !r.times.includes(t)), extra = r.times.filter(t => !old.includes(t)); times = [...listOf(n).filter(t => !off.includes(t)), ...extra.filter(t => t >= n.start_min && t < n.end_min)]; } return { ...r, ...n, times }; }, 'Expediente salvo.'); },
  schedAdd: f => { const t = mins(f.t), r = sched.d.hours.find(x => x.weekday === sched.w); if (t < r.start_min || t >= r.end_min) throw new Error('Escolha uma hora entre a entrada e a saída.'); if (r.break_start !== null && t >= r.break_start && t < r.break_end) throw new Error('Esta hora cai na pausa. Mude a pausa antes.'); return saveRow(r => ({ ...r, times: [...new Set([...(r.times ?? listOf(r)), t])] }), 'Horário acrescentado.'); },
  async shop(f) { const on = p => Object.keys(f).filter(k => k.startsWith(p)).map(k => k.slice(2)); const { name, address, phone, about, whatsapp, instagram } = f;
    await api('PUT', '/admin/shop', { name, address, phone, about, whatsapp, instagram, amenities: on('a_'), payments: on('p_') }); $('#dlg').close(); await go(() => {}, 'Dados da barbearia salvos.'); },
  async block(f) { await api('POST', '/admin/blocks', { pro: +f.pro, day: f.day, start: mins(f.start), end: mins(f.end), reason: f.reason }); $('#dlg').close(); await go(() => {}, 'Bloqueio salvo.'); },
};

function findClient() {
  const box = $('[data-clis]'); if (!box) return; const novo = box.dataset.clis === 'novo', q = fold((novo ? nb.q : people.q).trim()); let k = 0;
  for (const r of box.children) if (r.dataset.cli !== undefined) r.hidden = !(r.dataset.cli.includes(q) && k++ < (novo ? 5 : 1e4)); const no = $('#semcli'); if (no) no.hidden = k > 0;
}
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// Busca em Ajustes: cada palavra precisa aparecer no nome, no detalhe ou no título do grupo.
function seek() {
  const box = $('#procura'); if (!box) return;
  const words = fold(seekText).split(/\s+/).filter(Boolean); let total = 0;
  for (const sec of document.querySelectorAll('main section')) {
    const title = fold($('h2', sec).textContent); let here = 0;
    for (const r of sec.querySelectorAll('.line-item')) { const t = title + ' ' + fold($('h3', r).textContent + ' ' + ($('.small', r)?.textContent || '')); r.hidden = !words.every(w => t.includes(w)); if (!r.hidden) here++; }
    sec.hidden = words.length > 0 && !here; total += here;
  }
  const n = $('#procura-n'); n.hidden = !words.length; n.textContent = total ? plural(total, 'resultado', 'resultados') : 'Nada encontrado com "' + seekText.trim() + '".';
}
document.addEventListener('input', e => { if (e.target.id === 'procura') { seekText = e.target.value; seek(); } });
function filter() { seek(); const q = fold(search.trim()), rows = [...document.querySelectorAll('[data-nome]')]; for (const r of rows) r.hidden = !r.dataset.nome.includes(q); for (const g of document.querySelectorAll('.kind')) g.hidden = !g.querySelector('[data-nome]:not([hidden])'); const n = $('#nada'); if (n) n.hidden = rows.some(r => !r.hidden); findClient(); }
document.addEventListener('input', e => { const k = e.target.dataset.art; if (k && art) { art[k] = k === 'at' ? +e.target.value : e.target.value; drawArt(); } });
document.addEventListener('change', async e => {
  if (e.target.id !== 'artefoto' || !e.target.files[0]) return;
  try { const b = await createImageBitmap(e.target.files[0]), k = Math.min(1, 2000 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); art.photo = c; art.at = 50; if (!/foto|meia/.test(art.model)) art.model = 'foto'; await render(); }
  catch { toast('Não foi possível abrir esta foto. Tente uma em JPG ou PNG.'); }
});
document.addEventListener('input', e => { if (e.target.dataset.nb) { nb[e.target.dataset.nb] = e.target.value; if (e.target.dataset.nb === 't') { nb.start = null; for (const b of document.querySelectorAll('[data-act=nbStart]')) b.setAttribute('aria-pressed', 'false'); } findClient(); } if (e.target.id === 'recado') { slip.note = e.target.value; drawSlip(); } if (e.target.id === 'campanha') { camp.text = e.target.value; campFresh(); } if (e.target.id === 'comlink') { camp.link = e.target.checked; campFresh(); } if (e.target.id === 'achar') { people.q = e.target.value; findClient(); } if (e.target.id === 'busca') { search = e.target.value; filter(); } if (e.target.name === 'tema') { localStorage.setItem('tema', e.target.value); applyTheme(); } if (e.target.name === 'letra') { localStorage.setItem('letra', e.target.value); applySize(); } });
const applySize = () => { document.documentElement.dataset.letra = localStorage.getItem('letra') || 'normal'; }; applySize();
// Movimento: o destaque do menu desliza até a aba tocada e o item escolhido dá um leve salto.
const calm = matchMedia('(prefers-reduced-motion:reduce)'), SPRING = 'cubic-bezier(.3,1.45,.5,1)';
let spot, slide;
function glide(a = $('nav a[aria-current]')) {
  const i = $('nav .glide'); if (!i || !a) { spot = slide = null; return; }
  const to = { transform: `translate(${a.offsetLeft}px,${a.offsetTop}px)`, width: a.offsetWidth + 'px', height: a.offsetHeight + 'px' }, key = JSON.stringify(to);
  Object.assign(i.style, to, { opacity: 1 });
  if (spot && spot.key !== key && !calm.matches) slide = { from: spot.to, key, t: performance.now() };
  // A tela é redesenhada no meio do caminho: o movimento continua de onde estava.
  if (slide?.key === key && performance.now() - slide.t < 420) { i.animate([slide.from, to], { duration: 420, easing: SPRING }).currentTime = performance.now() - slide.t; }
  spot = { to, key };
}
const pop = el => { if (el && !calm.matches) el.animate([{ transform: 'scale(.9)' }, { transform: 'scale(1)' }], { duration: 320, easing: SPRING }); };
document.addEventListener('click', e => { const a = e.target.closest('nav a'); if (!a) return; for (const x of document.querySelectorAll('nav a')) x === a ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current'); glide(a); pop($('svg', a)); });
document.addEventListener('touchstart', () => {}, { passive: true }); // o Safari só mostra o toque com isto
addEventListener('resize', () => { spot = null; glide(); });
let seq = 0, shown;
async function render() {
  const n = ++seq, want = location.hash.slice(1).split('/')[0], tabs = user ? [...TABS[area()].map(t => t[0]), ...(user.role === 'client' ? ['casa', 'horario'] : user.pro_id ? ['cliente', 'novo', 'mudar'] : ['cliente', 'expediente', 'novo', 'mudar'])] : ['entrar', 'cadastro'], tab = tabs.includes(want) ? want : tabs[0], key = ['conta', 'horario', 'cliente', 'expediente', 'gestao', 'novo', 'mudar'].includes(tab) && sub() ? tab + '/' + sub() : tab;
  let out; try { out = await views[tab](); } catch (e) { if (!user && tab !== 'entrar') return; const body = h`<h1>Não foi possível abrir</h1><p class="lead">${e.message}</p><div class="actions">${btn('retry', 'Tentar de novo', 'main')}</div>`; out = user ? shell(tab, body, 'erro') : h`<div class="shell bare"><main>${body}</main></div>`; }
  if (n !== seq) return;
  const scroll = $('#days')?.scrollLeft, ae = document.activeElement?.dataset, same = shown === key, wasPage = !!shown?.includes('/'), page = key !== tab;
  if (page && !same && !wasPage) { fromList = tab === 'conta' ? shown === 'conta' : ['inicio', 'horarios', 'agenda', 'ajustes', 'gestao'].includes(shown); origin = fromList ? shown : { conta: 'conta', horario: 'horarios', cliente: 'agenda', expediente: 'ajustes', gestao: 'gestao', novo: 'agenda', mudar: 'agenda' }[tab]; listY = fromList ? rolled() : 0; }
  $('#app').innerHTML = out; filter(); for (const i of document.querySelectorAll('[data-h]')) i.style.height = i.dataset.h + '%';
  if (same) { if (scroll && $('#days')) $('#days').scrollLeft = scroll; if (ae?.act) [...document.querySelectorAll(`[data-act="${ae.act}"]`)].find(b => b.dataset.v === ae.v && b.dataset.id === ae.id)?.focus({ preventScroll: true }); if (tapped && Date.now() - tapped.t < 1500) { const { act, v, id } = tapped; tapped = null; pop([...document.querySelectorAll(`#app [data-act="${act}"]`)].find(b => b.dataset.v === v && b.dataset.id === id)); } }
  else { roll(wasPage && key === origin ? listY : 0); $('main')?.classList.add(page ? 'push' : wasPage && key === origin ? 'pull' : 'enter'); }
  shown = key; glide();
}
let tapped;
const busy = new Set(), ONCE = new Set(['book', 'nbSave', 'mvSave', 'finish', 'activate', 'setMethod', 'billPaid', 'staffPaid', 'commPaid', 'deliver']);
acts.retry = () => render();
document.addEventListener('click', async ev => {
  if (ev.target.closest('[data-close]')) return $('#dlg').close();
  const b = ev.target.closest('[data-act]'); if (!b || b.disabled) return;
  tapped = { act: b.dataset.act, v: b.dataset.v, id: b.dataset.id, t: Date.now() };
  const act = b.dataset.act, key = act + ':' + (b.dataset.id || ''), once = ONCE.has(act); if (once && busy.has(key)) return; if (once) busy.add(key);
  try { await acts[act](b.dataset); } catch (e) { toast(e.message); } finally { if (once) busy.delete(key); }
});
document.addEventListener('submit', async ev => {
  ev.preventDefault(); const f = ev.target, b = $('button:not([type=button])', f), err = $('.err', f); err.textContent = ''; b.disabled = true;
  try { await submits[f.dataset.form](Object.fromEntries(new FormData(f)), f.dataset); if (['me', 'note', 'fav', 'reminders', 'email', 'password'].includes(f.dataset.form) && sub()) back(); } catch (e) { err.textContent = e.message; } finally { b.disabled = false; }
});
addEventListener('hashchange', render);
document.addEventListener('visibilitychange', async () => { if (!document.hidden && cfg) try { const old = cfg.today; cfg = await api('GET', '/config'); if (cfg.today === old) return; if (agendaDay === old) agendaDay = cfg.today; if (cashDay === old) cashDay = cfg.today; if (earn.day === old) earn.day = cfg.today; if (comm.day === old) comm.day = cfg.today; if (fin.month === old.slice(0, 7)) fin.month = cfg.today.slice(0, 7); if (user && !$('#dlg').open && !$('#app form') && !document.activeElement?.matches('input,select,textarea')) await render(); } catch {} });
function watchChanges() {
  let version; const es = new EventSource('/api/live');
  es.addEventListener('code', e => { if (version && version !== e.data) location.reload(); version = e.data; });
  // Não redesenha enquanto a pessoa digita ou está com uma janela aberta.
  es.addEventListener('data', () => { sync(); if (user && !$('#dlg').open && !sub() && !document.activeElement?.matches('input,select,textarea')) render(); });
}
// Lembretes: cada marca avisa uma vez por agendamento, em cada aparelho.
const noted = a => `aviso:${a.id}:${a.day}:${a.start_min}`;
const markPast = a => localStorage.setItem(noted(a), a.reminders.filter(s => minsTo(a.at) <= s).sort((x, y) => x - y)[0] ?? 9999);
// Grupo que não cabe em sequência: o cliente é avisado ao escolher a hora e ao confirmar.
let grid = { slots: [], plans: {} };
const gap = l => !!l?.some((p, k) => k && p.start !== l[k - 1].end), inWords = l => l.length > 1 ? l.slice(0, -1).join(', ') + ' e ' + l.at(-1) : l[0];
const tell = (title, body, tag) => { if (canNotify() && Notification.permission === 'granted') navigator.serviceWorker.ready.then(r => r.showNotification(title, { body, icon: './rn-icone-192.png', tag })).catch(() => {}); };
function apartNotice() {
  const plan = grid.plans[draft.start]; if (!gap(plan) || draft.step !== 3) return;
  const near = grid.slots.filter(x => !gap(grid.plans[x])).sort((a, b) => Math.abs(a - draft.start) - Math.abs(b - draft.start))[0];
  hush(); const el = document.createElement('div'); el.id = 'aviso'; el.className = 'apart'; el.setAttribute('role', 'alert');
  el.innerHTML = h`<h3>Os horários ficaram separados</h3><p>O tempo entre um e outro já está ocupado. Ficou assim: ${inWords(plan.map((p, k) => `pessoa ${k + 1} às ${hm(p.start)}`))}.</p><div class="row">${btn('hush', 'Tudo bem', 'main')}${near !== undefined && btn('together', 'Juntos às ' + hm(near), 'line', { v: near })}</div>`;
  document.body.append(el); navigator.vibrate?.(80);
}
const canNotify = () => isSecureContext && 'Notification' in window && 'serviceWorker' in navigator;
const hush = () => $('#aviso')?.remove();
async function refreshSoon() {
  if (user?.role !== 'client') return soon = [];
  const t = Date.now(); return soon = (await api('GET', '/overview')).appointments.filter(a => a.upcoming && a.starts_in > 0).map(a => ({ ...a, at: t + a.starts_in * 6e4 }));
}
function remind() {
  for (const el of document.querySelectorAll('[data-from]')) el.hidden = +el.dataset.from > Date.now();
  for (const el of document.querySelectorAll('[data-until]')) el.textContent = left(minsTo(+el.dataset.until));
  if (user?.role !== 'client') return hush();
  for (const a of [...soon].sort((x, y) => x.at - y.at)) {
    const m = minsTo(a.at), step = STEPS.find(s => m <= s && a.reminders.includes(s)), key = noted(a);
    if (m <= 0 || !step || step >= +(localStorage.getItem(key) ?? 9999)) continue;
    localStorage.setItem(key, step); hush();
    const title = a.confirmed ? `${left(m)} para o seu horário` : 'Confirme sua presença', text = `${a.confirmed ? 'Presença confirmada' : left(m) + ' para o seu horário'}. ${names(a)} com ${a.pro}, ${longDay(a.day).toLowerCase()} às ${hm(a.start_min)}.`;
    const el = document.createElement('div'); el.id = 'aviso'; el.setAttribute('role', 'alert');
    el.innerHTML = h`<h3>${title}</h3><p>${text}</p><div class="row">${a.confirmed ? btn('see', 'Ver horário', 'main') : btn('confirm', 'Confirmar presença', 'main', { id: a.id })}${btn('hush', 'Fechar', 'plain')}</div>`;
    document.body.append(el); navigator.vibrate?.(200);
    tell(title, text, key);
    break;
  }
}
const sync = () => refreshSoon().then(remind).catch(() => {});
setInterval(remind, 15000); setInterval(sync, 300000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
addEventListener('hashchange', () => { $('#aviso.apart')?.remove(); sync(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
try { [cfg, { user }] = await Promise.all([api('GET', '/config'), api('GET', '/session')]); await render(); sync(); if (cfg.live) watchChanges(); }
catch (e) { $('#app').innerHTML = h`<main><h1>Sem conexão</h1><p class="lead">${e.message}</p></main>`; }
// Trocar de tela fecha a janela aberta, para ela não ficar sobre outra página.
addEventListener('hashchange', () => { const d = document.querySelector('#dlg'); if (d?.open) d.close(); });
