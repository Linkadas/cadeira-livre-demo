// Faz o servidor do app rodar dentro do navegador: banco, senhas e pedidos ficam neste aparelho.
globalThis.process ??= { env: {} };
const enc = new TextEncoder(), dec = new TextDecoder();
class Buffer extends Uint8Array {
  static from(v, kind) { return super.from(typeof v !== 'string' ? v : kind === 'base64' ? Uint8Array.from(atob(v.replace(/[^A-Za-z0-9+/]/g, '')), c => c.charCodeAt(0)) : enc.encode(v)); }
  static isBuffer(v) { return v instanceof Buffer; }
  static concat(l) { const b = new Buffer(l.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of l) { b.set(p, i); i += p.length; } return b; }
  toString(kind) { return kind === 'hex' ? Array.from(this, x => x.toString(16).padStart(2, '0')).join('') : dec.decode(this); }
}
const randomBytes = n => crypto.getRandomValues(new Buffer(n));
const http = { createServer: fn => fn }, readFile = async () => { throw new Error('sem arquivos'); };
const extname = p => p.slice(p.lastIndexOf('.')), join = (...p) => p.join('/'), normalize = p => p, sep = '/', fileURLToPath = () => '';

async function hashPassword(p, salt = randomBytes(16)) {
  const k = await crypto.subtle.importKey('raw', enc.encode(p), 'PBKDF2', false, ['deriveBits']);
  return Buffer.from(salt).toString('hex') + ':' + Buffer.from(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, k, 256))).toString('hex');
}
const checkPassword = async (p, stored) => await hashPassword(p, Uint8Array.from(stored.split(':')[0].match(/../g), x => parseInt(x, 16))) === stored;
const DUMMY = '00'.repeat(16) + ':x', newToken = () => randomBytes(24).toString('hex'), sha = t => t;

let SQL, base;
class DatabaseSync {
  constructor(bytes) { base = this; this.db = new SQL.Database(bytes); }
  exec(s) { this.db.exec(s.replace('PRAGMA journal_mode=WAL;', '')); }
  prepare(sql) {
    const use = (p, fn) => { const s = this.db.prepare(sql); try { if (p.length) s.bind(p); return fn(s); } finally { s.free(); } };
    const all = (...p) => use(p, s => { const r = []; while (s.step()) r.push(s.getAsObject()); return r; });
    return { all, get: (...p) => use(p, s => s.step() ? s.getAsObject() : undefined),
      run: (...p) => { use(p, s => { while (s.step()); }); return { changes: this.db.getRowsModified(), lastInsertRowid: this.db.exec('SELECT last_insert_rowid()')[0].values[0][0] }; } };
  }
  bytes() { const b = this.db.export(); this.db.exec('PRAGMA foreign_keys=ON'); return b; }
  close() { this.db.close(); }
}

const TZ = process.env.FUSO || 'America/Sao_Paulo';
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit',
  day: '2-digit', hour: '2-digit', minute: '2-digit' });

function local(ms) {
  const p = Object.fromEntries(fmt.formatToParts(ms).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}
const validDay = d => typeof d === 'string' && d >= '1900' && d < '2100' && /^\d{4}-\d\d-\d\d$/.test(d) &&
  !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const weekday = d => new Date(d + 'T00:00:00Z').getUTCDay();
function toUtc(day, min) {
  const guess = Date.parse(day + 'T00:00:00Z') + min * 6e4;
  const l = local(guess);
  return guess - (Date.parse(l.day + 'T00:00:00Z') + l.min * 6e4 - guess);
}


const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'client' CHECK(role IN('client','admin')),
  created INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS services(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, minutes INTEGER NOT NULL CHECK(minutes BETWEEN 5 AND 480),
  price_cents INTEGER NOT NULL CHECK(price_cents>=0), points INTEGER NOT NULL DEFAULT 0 CHECK(points>=0),
  active INTEGER NOT NULL DEFAULT 1) STRICT;
CREATE TABLE IF NOT EXISTS pros(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1) STRICT;
-- Sem linhas para um servico, todos os profissionais fazem.
CREATE TABLE IF NOT EXISTS service_pros(
  service_id INTEGER NOT NULL REFERENCES services(id), pro_id INTEGER NOT NULL REFERENCES pros(id),
  PRIMARY KEY(service_id,pro_id)) STRICT;
-- Preco proprio de cada barbeiro. Sem linha, vale o preco padrao do servico.
CREATE TABLE IF NOT EXISTS pro_prices(
  service_id INTEGER NOT NULL REFERENCES services(id), pro_id INTEGER NOT NULL REFERENCES pros(id),
  price_cents INTEGER NOT NULL CHECK(price_cents>=0), PRIMARY KEY(service_id,pro_id)) STRICT;
CREATE TABLE IF NOT EXISTS shop(
  id INTEGER PRIMARY KEY CHECK(id=1), name TEXT NOT NULL, address TEXT NOT NULL, phone TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price_cents INTEGER NOT NULL CHECK(price_cents>=0),
  active INTEGER NOT NULL DEFAULT 1) STRICT;
CREATE TABLE IF NOT EXISTS photos(
  kind TEXT NOT NULL CHECK(kind IN('cover','pro')), ref INTEGER NOT NULL, bytes BLOB NOT NULL, v INTEGER NOT NULL,
  PRIMARY KEY(kind,ref)) STRICT;
CREATE TABLE IF NOT EXISTS user_photos(
  user_id INTEGER PRIMARY KEY REFERENCES users(id), bytes BLOB NOT NULL, v INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS hours(
  pro_id INTEGER NOT NULL REFERENCES pros(id), weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
  start_min INTEGER NOT NULL, end_min INTEGER NOT NULL, break_start INTEGER, break_end INTEGER,
  PRIMARY KEY(pro_id,weekday), CHECK(start_min>=0 AND end_min<=1440 AND start_min<end_min),
  CHECK((break_start IS NULL AND break_end IS NULL) OR
        (break_start>=start_min AND break_end<=end_min AND break_start<break_end))) STRICT;
CREATE TABLE IF NOT EXISTS blocks(
  id INTEGER PRIMARY KEY, pro_id INTEGER NOT NULL REFERENCES pros(id), day TEXT NOT NULL,
  start_min INTEGER NOT NULL, end_min INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '',
  CHECK(start_min>=0 AND end_min<=1440 AND start_min<end_min)) STRICT;
CREATE TABLE IF NOT EXISTS appointments(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  pro_id INTEGER NOT NULL REFERENCES pros(id), day TEXT NOT NULL,
  start_min INTEGER NOT NULL, end_min INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'booked' CHECK(status IN('booked','done','cancelled','noshow')),
  paid_cents INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL,
  CHECK(start_min>=0 AND end_min<=1440 AND start_min<end_min)) STRICT;
CREATE INDEX IF NOT EXISTS appt_pro_day ON appointments(pro_id,day);
CREATE INDEX IF NOT EXISTS appt_user ON appointments(user_id,day);
-- A garantia contra dois clientes no mesmo horario fica no banco.
CREATE TRIGGER IF NOT EXISTS appt_no_overlap BEFORE INSERT ON appointments
WHEN EXISTS(SELECT 1 FROM appointments a WHERE a.pro_id=NEW.pro_id AND a.day=NEW.day
  AND a.status IN('booked','done') AND a.start_min<NEW.end_min AND a.end_min>NEW.start_min)
BEGIN SELECT RAISE(ABORT,'slot_taken'); END;
CREATE TABLE IF NOT EXISTS plans(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN('package','subscription')),
  service_id INTEGER NOT NULL REFERENCES services(id), credits INTEGER NOT NULL CHECK(credits>0),
  price_cents INTEGER NOT NULL CHECK(price_cents>=0), days INTEGER NOT NULL CHECK(days>0),
  active INTEGER NOT NULL DEFAULT 1) STRICT;
CREATE TABLE IF NOT EXISTS purchases(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), plan_id INTEGER NOT NULL REFERENCES plans(id),
  name TEXT NOT NULL, kind TEXT NOT NULL, service_id INTEGER NOT NULL REFERENCES services(id),
  credits INTEGER NOT NULL, price_cents INTEGER NOT NULL, days INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','active','cancelled')),
  starts TEXT, expires TEXT, created INTEGER NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS purchase_user ON purchases(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS purchase_one_pending ON purchases(user_id,plan_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS appointment_items(
  id INTEGER PRIMARY KEY, appointment_id INTEGER NOT NULL REFERENCES appointments(id),
  service_id INTEGER NOT NULL REFERENCES services(id), name TEXT NOT NULL, minutes INTEGER NOT NULL,
  price_cents INTEGER NOT NULL, points INTEGER NOT NULL, covered_by INTEGER REFERENCES purchases(id)) STRICT;
CREATE INDEX IF NOT EXISTS item_appt ON appointment_items(appointment_id);
CREATE INDEX IF NOT EXISTS item_cover ON appointment_items(covered_by);
CREATE TABLE IF NOT EXISTS rewards(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, cost INTEGER NOT NULL CHECK(cost>0),
  active INTEGER NOT NULL DEFAULT 1) STRICT;
CREATE TABLE IF NOT EXISTS redemptions(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), reward_id INTEGER NOT NULL REFERENCES rewards(id),
  name TEXT NOT NULL, cost INTEGER NOT NULL, delivered INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS points_ledger(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), delta INTEGER NOT NULL, reason TEXT NOT NULL,
  appointment_id INTEGER UNIQUE REFERENCES appointments(id), redemption_id INTEGER UNIQUE REFERENCES redemptions(id),
  created INTEGER NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS points_user ON points_ledger(user_id);
CREATE TRIGGER IF NOT EXISTS points_never_negative BEFORE INSERT ON points_ledger
WHEN NEW.delta<0 AND (SELECT COALESCE(SUM(delta),0) FROM points_ledger WHERE user_id=NEW.user_id)+NEW.delta<0
BEGIN SELECT RAISE(ABORT,'not_enough_points'); END;
`;

function openDb(path) {
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000;');
  raw.exec(SCHEMA);
  // Colunas acrescentadas depois da primeira versão.
  const cols = raw.prepare('PRAGMA table_info(shop)').all().map(c => c.name);
  for (const [c, d] of [['about', ''], ['amenities', '[]'], ['payments', '[]'], ['whatsapp', ''], ['instagram', '']])
    if (!cols.includes(c)) raw.exec(`ALTER TABLE shop ADD COLUMN ${c} TEXT NOT NULL DEFAULT '${d}'`);
  if (!raw.prepare('PRAGMA table_info(appointments)').all().some(c => c.name === 'confirmed'))
    raw.exec('ALTER TABLE appointments ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 0');
  // Vazio: o agendamento segue os lembretes do perfil.
  if (!raw.prepare('PRAGMA table_info(appointments)').all().some(c => c.name === 'reminders'))
    raw.exec("ALTER TABLE appointments ADD COLUMN reminders TEXT NOT NULL DEFAULT ''");
  const uc = raw.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  for (const [c, d] of [['birthday', "TEXT NOT NULL DEFAULT ''"], ['note', "TEXT NOT NULL DEFAULT ''"], ['fav_pro', 'INTEGER NOT NULL DEFAULT 0'], ['reminders', "TEXT NOT NULL DEFAULT '[10,30,120,1440]'"]])
    if (!uc.includes(c)) raw.exec(`ALTER TABLE users ADD COLUMN ${c} ${d}`);
  if (!raw.prepare('PRAGMA table_info(appointments)').all().some(c => c.name === 'cut_note'))
    raw.exec("ALTER TABLE appointments ADD COLUMN cut_note TEXT NOT NULL DEFAULT ''");
  raw.exec(`CREATE TABLE IF NOT EXISTS cut_photos(
    id INTEGER PRIMARY KEY AUTOINCREMENT, appointment_id INTEGER NOT NULL REFERENCES appointments(id), bytes BLOB NOT NULL, created INTEGER NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS cut_appt ON cut_photos(appointment_id);`);
  const has = (t, c) => raw.prepare(`PRAGMA table_info(${t})`).all().some(x => x.name === c);
  // step: intervalo da lista de horários. times: lista escolhida à mão, ou vazio para usar a lista do intervalo.
  if (!has('hours', 'step')) raw.exec('ALTER TABLE hours ADD COLUMN step INTEGER NOT NULL DEFAULT 15');
  if (!has('hours', 'times')) raw.exec("ALTER TABLE hours ADD COLUMN times TEXT NOT NULL DEFAULT ''");
  // pro_id: conta de barbeiro, que só mexe no que é dele. party: horários marcados juntos.
  if (!has('users', 'pro_id')) raw.exec('ALTER TABLE users ADD COLUMN pro_id INTEGER NOT NULL DEFAULT 0');
  if (!has('appointments', 'party')) raw.exec('ALTER TABLE appointments ADD COLUMN party INTEGER NOT NULL DEFAULT 0');
  // Gestão: forma de pagamento, comissão, vendas de balcão e fechamento do caixa.
  if (!has('appointments', 'method')) raw.exec("ALTER TABLE appointments ADD COLUMN method TEXT NOT NULL DEFAULT ''");
  if (!has('appointments', 'payout')) raw.exec('ALTER TABLE appointments ADD COLUMN payout INTEGER NOT NULL DEFAULT 0');
  if (!has('purchases', 'method')) raw.exec("ALTER TABLE purchases ADD COLUMN method TEXT NOT NULL DEFAULT ''");
  if (!has('pros', 'commission')) raw.exec('ALTER TABLE pros ADD COLUMN commission INTEGER NOT NULL DEFAULT 0');
  // walkin: cliente cadastrado pela barbearia, sem acesso ao app.
  if (!has('users', 'walkin')) raw.exec('ALTER TABLE users ADD COLUMN walkin INTEGER NOT NULL DEFAULT 0');
  raw.exec(`CREATE TABLE IF NOT EXISTS sales(
    id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), name TEXT NOT NULL, qty INTEGER NOT NULL CHECK(qty>0),
    total_cents INTEGER NOT NULL CHECK(total_cents>=0), method TEXT NOT NULL, day TEXT NOT NULL, created INTEGER NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS sale_day ON sales(day);
    CREATE TABLE IF NOT EXISTS closings(
    day TEXT PRIMARY KEY, start_cents INTEGER NOT NULL, counted_cents INTEGER NOT NULL, expected_cents INTEGER NOT NULL, total_cents INTEGER NOT NULL, note TEXT NOT NULL, created INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS payouts(
    id INTEGER PRIMARY KEY AUTOINCREMENT, pro_id INTEGER NOT NULL REFERENCES pros(id), from_day TEXT NOT NULL, to_day TEXT NOT NULL,
    n INTEGER NOT NULL, base_cents INTEGER NOT NULL, percent INTEGER NOT NULL, amount_cents INTEGER NOT NULL, created INTEGER NOT NULL) STRICT;`);
  // Financeiro: funcionários, vales, pagamentos e contas a pagar.
  if (!has('payouts', 'day')) raw.exec("ALTER TABLE payouts ADD COLUMN day TEXT NOT NULL DEFAULT ''; UPDATE payouts SET day=date(created/1000,'unixepoch','-3 hours')");
  if (!has('payouts', 'method')) raw.exec("ALTER TABLE payouts ADD COLUMN method TEXT NOT NULL DEFAULT ''");
  if (!has('payouts', 'pay_id')) raw.exec('ALTER TABLE payouts ADD COLUMN pay_id INTEGER NOT NULL DEFAULT 0');
  raw.exec(`CREATE TABLE IF NOT EXISTS staff(
    id INTEGER PRIMARY KEY, pro_id INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL, role TEXT NOT NULL, salary_cents INTEGER NOT NULL DEFAULT 0 CHECK(salary_cents>=0), active INTEGER NOT NULL DEFAULT 1) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS staff_pro ON staff(pro_id) WHERE pro_id>0;
    CREATE TABLE IF NOT EXISTS staff_pays(
    id INTEGER PRIMARY KEY AUTOINCREMENT, staff_id INTEGER NOT NULL REFERENCES staff(id), month TEXT NOT NULL, day TEXT NOT NULL, salary_cents INTEGER NOT NULL, commission_cents INTEGER NOT NULL,
    bonus_cents INTEGER NOT NULL, discount_cents INTEGER NOT NULL, advance_cents INTEGER NOT NULL, total_cents INTEGER NOT NULL CHECK(total_cents>=0), method TEXT NOT NULL, created INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS staff_entries(
    id INTEGER PRIMARY KEY, staff_id INTEGER NOT NULL REFERENCES staff(id), kind TEXT NOT NULL CHECK(kind IN('vale','bonus','desconto')), cents INTEGER NOT NULL CHECK(cents>0),
    day TEXT NOT NULL, method TEXT NOT NULL, note TEXT NOT NULL, pay_id INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS bills(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, cents INTEGER NOT NULL, dom INTEGER NOT NULL, from_month TEXT NOT NULL, until_month TEXT NOT NULL DEFAULT '') STRICT;
    CREATE TABLE IF NOT EXISTS expenses(
    id INTEGER PRIMARY KEY, bill_id INTEGER NOT NULL DEFAULT 0, month TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents>0),
    due TEXT NOT NULL, paid_day TEXT NOT NULL DEFAULT '', method TEXT NOT NULL DEFAULT '', gone INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS expense_bill ON expenses(bill_id,month) WHERE bill_id>0;`);
  if (!has('staff_entries', 'from_pay')) raw.exec('ALTER TABLE staff_entries ADD COLUMN from_pay INTEGER NOT NULL DEFAULT 0');
  // Administração: estoque, promoções, regras e bloqueio de clientes. Estoque nulo = não controlado.
  if (!has('products', 'stock')) raw.exec('ALTER TABLE products ADD COLUMN stock INTEGER; ALTER TABLE products ADD COLUMN min_stock INTEGER NOT NULL DEFAULT 0; ALTER TABLE products ADD COLUMN cost_cents INTEGER NOT NULL DEFAULT 0');
  if (!has('sales', 'cost_cents')) raw.exec('ALTER TABLE sales ADD COLUMN cost_cents INTEGER NOT NULL DEFAULT 0; ALTER TABLE sales ADD COLUMN tracked INTEGER NOT NULL DEFAULT 0');
  // Como o preço aparece: '' normal, 'from' a partir de, 'ask' a consultar, 'plan' só para quem tem plano.
  if (!has('services', 'price_note')) raw.exec("ALTER TABLE services ADD COLUMN price_note TEXT NOT NULL DEFAULT ''");
  const pardon = !has('appointments', 'forgiven');
  if (pardon) raw.exec('ALTER TABLE appointments ADD COLUMN forgiven INTEGER NOT NULL DEFAULT 0');
  if (!has('users', 'blocked')) raw.exec("ALTER TABLE users ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0; ALTER TABLE users ADD COLUMN miss_from INTEGER NOT NULL DEFAULT 0; ALTER TABLE users ADD COLUMN no_promo INTEGER NOT NULL DEFAULT 0; ALTER TABLE users ADD COLUMN last_promo TEXT NOT NULL DEFAULT ''");
  if (pardon) raw.exec("UPDATE appointments SET forgiven=1 WHERE status='noshow' AND id<=(SELECT miss_from FROM users WHERE users.id=appointments.user_id)");
  raw.exec(`CREATE TABLE IF NOT EXISTS rules(
    id INTEGER PRIMARY KEY CHECK(id=1), cancel_min INTEGER NOT NULL DEFAULT 0, horizon INTEGER NOT NULL DEFAULT 30, max_open INTEGER NOT NULL DEFAULT 5, miss_limit INTEGER NOT NULL DEFAULT 0, goal_cents INTEGER NOT NULL DEFAULT 0) STRICT;
    INSERT OR IGNORE INTO rules(id) VALUES(1);
    CREATE TABLE IF NOT EXISTS promos(
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, detail TEXT NOT NULL, percent INTEGER NOT NULL CHECK(percent BETWEEN 0 AND 90), service_id INTEGER NOT NULL DEFAULT 0, from_day TEXT NOT NULL, to_day TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1) STRICT;
    CREATE TABLE IF NOT EXISTS stock_moves(
    id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), kind TEXT NOT NULL, qty INTEGER NOT NULL, left_qty INTEGER NOT NULL, note TEXT NOT NULL, day TEXT NOT NULL, created INTEGER NOT NULL) STRICT;`);
  // Promoção e plano podem valer para vários serviços: cada barbeiro tem o próprio "Corte". service_id guarda o primeiro.
  raw.exec(`CREATE TABLE IF NOT EXISTS promo_services(promo_id INTEGER NOT NULL REFERENCES promos(id) ON DELETE CASCADE, service_id INTEGER NOT NULL, PRIMARY KEY(promo_id,service_id)) STRICT;
    CREATE TABLE IF NOT EXISTS plan_services(plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE, service_id INTEGER NOT NULL, PRIMARY KEY(plan_id,service_id)) STRICT;
    CREATE TABLE IF NOT EXISTS purchase_services(purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE, service_id INTEGER NOT NULL, PRIMARY KEY(purchase_id,service_id)) STRICT;
    CREATE VIEW IF NOT EXISTS promo_cover AS SELECT id promo_id,service_id FROM promos WHERE service_id>0 UNION SELECT promo_id,service_id FROM promo_services;
    CREATE VIEW IF NOT EXISTS plan_cover AS SELECT id plan_id,service_id FROM plans UNION SELECT plan_id,service_id FROM plan_services;
    CREATE VIEW IF NOT EXISTS purchase_cover AS SELECT id purchase_id,service_id FROM purchases UNION SELECT purchase_id,service_id FROM purchase_services;`);
  // Porcentagem que ninguém confirmou: aparece como exemplo até o dono definir a dele.
  if (!has('pros', 'commission_demo')) raw.exec('ALTER TABLE pros ADD COLUMN commission_demo INTEGER NOT NULL DEFAULT 0');
  const cache = new Map();
  const st = sql => { if (!cache.has(sql)) cache.set(sql, raw.prepare(sql)); return cache.get(sql); };
  return {
    all: (sql, ...p) => st(sql).all(...p),
    get: (sql, ...p) => st(sql).get(...p),
    run: (sql, ...p) => st(sql).run(...p),
    tx(fn) {
      raw.exec('BEGIN IMMEDIATE');
      try { const r = fn(); raw.exec('COMMIT'); return r; }
      catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
    close: () => raw.close(),
  };
}


const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const STEPS = [5, 10, 15, 20, 30, 40, 45, 60], MAX_WAIT = 120, SESSION_MS = 30 * 864e5;
const METHODS = ['pix', 'dinheiro', 'credito', 'debito'];
const REMIND = [10, 15, 30, 60, 120, 180, 1440, 2880]; // minutos antes do horário

class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = msg => { throw new Fail(400, msg); };
const str = v => typeof v === 'string' || typeof v === 'number' ? String(v) : '';
const text = (v, label, max = 80, min = 1) => {
  if (typeof v !== 'string' || v.trim().length < min || v.trim().length > max) bad(`Confira o campo ${label}.`);
  return v.trim();
};
const int = (v, label, min, max) => { if (!Number.isInteger(v) || v < min || v > max) bad(`Confira o campo ${label}.`); return v; };

function createApp({ db, now = Date.now, demo = false, secure = false, live = null }) {
  const tries = new Map();
  const throttle = key => {
    const t = now(), hit = tries.get(key);
    if (!hit || hit.until < t) { if (tries.size > 5000) tries.clear(); tries.set(key, { n: 1, until: t + 9e5 }); return; }
    if (++hit.n > 10) throw new Fail(429, 'Muitas tentativas. Espere 15 minutos e tente de novo.');
  };
  const today = () => local(now()).day;
  const publicUser = u => ({ id: u.id, name: u.name, phone: u.phone, email: u.email, role: u.role, pro_id: u.pro_id, birthday: u.birthday, note: u.note, fav_pro: u.fav_pro, reminders: JSON.parse(u.reminders),
    photo: db.get('SELECT v FROM user_photos WHERE user_id=?', u.id)?.v || null });
  const jpeg = v => { const b = Buffer.from(typeof v === 'string' ? v : '', 'base64'); if (b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) bad('Envie uma foto em JPEG.'); return b; };
  const sendJpeg = (c, row) => { if (!row) throw new Fail(404, 'Foto não encontrada.'); c.res.setHeader('Content-Type', 'image/jpeg'); c.res.setHeader('Cache-Control', 'private, max-age=86400'); return Buffer.from(row.bytes); };
  const isEmail = v => { const e = text(v, 'e-mail', 160).toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) bad('Confira o e-mail.'); if (e.endsWith('@conta.invalid')) bad('Use outro e-mail.'); return e; };
  const samePass = async c => { throttle('p' + c.user.id); if (!await checkPassword(String(c.body.current || '').slice(0, 200), c.user.pass)) throw new Fail(403, 'A senha atual não confere.'); tries.delete('p' + c.user.id); };
  const cookie = (v, age) => `sid=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secure ? '; Secure' : ''}`;
  function login(c, user) {
    const t = newToken();
    db.run('DELETE FROM sessions WHERE expires<?', now());
    db.run('INSERT INTO sessions VALUES(?,?,?)', sha(t), user.id, now() + SESSION_MS);
    c.res.setHeader('Set-Cookie', cookie(t, SESSION_MS / 1000));
    return { user: publicUser(user) };
  }

  const rules = () => db.get('SELECT * FROM rules WHERE id=1');
  // Bloqueado pelo dono, ou passou do limite de faltas desde a última liberação.
  const barred = u => { const lim = rules().miss_limit; return !!u.blocked || lim > 0 && db.get("SELECT COUNT(*) n FROM appointments WHERE user_id=? AND status='noshow' AND forgiven=0", u.id).n >= lim; };
  // Serviços atuais ligados a uma promoção, plano ou compra. Os que saíram da lista não contam.
  const covered = (k, id) => db.all(`SELECT s.id,s.name,s.price_note note FROM ${k}_cover c JOIN services s ON s.id=c.service_id WHERE c.${k}_id=? AND s.active=1 ORDER BY s.name`, id);
  // services nulo quer dizer todos; lista vazia, nenhum.
  const promoOut = p => ({ ...p, services: p.service_id ? covered('promo', p.id).map(s => s.id) : null });
  const promosNow = () => db.all('SELECT id,title,detail,percent,service_id,from_day,to_day FROM promos WHERE active=1 AND to_day>=? ORDER BY from_day,id', today()).map(promoOut).filter(p => !p.services || p.services.length);
  const plansNow = by => db.all(`SELECT p.*,s.name service FROM plans p JOIN services s ON s.id=p.service_id WHERE p.active=1 ORDER BY p.${by}`).map(p => ({ ...p, services: covered('plan', p.id) }));
  const teamNames = () => db.all('SELECT name FROM pros').map(p => p.name);
  const link = (k, id, ids) => { db.run(`DELETE FROM ${k}_services WHERE ${k}_id=?`, id); for (const s of ids) db.run(`INSERT OR IGNORE INTO ${k}_services VALUES(?,?)`, id, s); };
  const chosen = l => { if (!Array.isArray(l) || !l.length || l.length > 200) bad('Escolha pelo menos um serviço.'); return [...new Set(l.map(x => db.get('SELECT id FROM services WHERE id=? AND active=1', int(x, 'serviço', 1, 1e9))?.id ?? bad('Escolha o serviço.')))]; };
  // Serviço "No plano" gasta um uso. Quem já marcou com o plano reserva o uso até o atendimento.
  function planFits(uid, wants) {
    const pool = purchasesOf(uid).filter(p => p.status === 'active').map(p => ({ ...p, ids: p.services.map(s => s.id) })).sort((a, b) => a.expires < b.expires ? -1 : 1);
    const take = w => { const p = pool.find(p => p.remaining > 0 && p.ids.includes(w.id) && p.starts <= w.day && p.expires >= w.day); if (p) p.remaining--; return !!p; };
    for (const w of db.all("SELECT i.service_id id,a.day FROM appointment_items i JOIN appointments a ON a.id=i.appointment_id JOIN services s ON s.id=i.service_id WHERE a.user_id=? AND a.status='booked' AND s.price_note='plan'", uid)) take(w);
    return wants.every(take);
  }
  // Preço no dia do atendimento, com a maior promoção que vale para o serviço.
  const priceOn = (s, day, pro) => { const own = db.get('SELECT price_cents c FROM pro_prices WHERE service_id=? AND pro_id=?', s.id, pro)?.c ?? s.price_cents, p = db.get('SELECT MAX(percent) p FROM promos WHERE active=1 AND (service_id=0 OR EXISTS(SELECT 1 FROM promo_cover c WHERE c.promo_id=promos.id AND c.service_id=?)) AND ? BETWEEN from_day AND to_day', s.id, day).p || 0; return Math.round(own * (100 - p) / 100); };
  const promo = b => { const list = b.services === undefined || b.services === null ? null : chosen(b.services); const v = { title: text(b.title, 'título', 60, 2), detail: b.detail ? text(b.detail, 'descrição', 160) : '', percent: int(b.percent, 'desconto', 0, 90), service_id: list ? list[0] : int(b.service ?? 0, 'serviço', 0, 1e9), from_day: validDay(b.from) ? b.from : bad('Confira o início.'), to_day: validDay(b.to) ? b.to : bad('Confira o fim.') };
    if (v.to_day < v.from_day) bad('O fim precisa ser depois do início.'); if (v.service_id && !db.get('SELECT 1 FROM services WHERE id=? AND active=1', v.service_id)) bad('Escolha o serviço.'); return { v, list: list || [] }; };
  const product = id => db.get('SELECT * FROM products WHERE id=? AND active=1', id) || (() => { throw new Fail(404, 'Produto não encontrado.'); })();
  function moveStock(p, kind, left, note) {
    db.run('UPDATE products SET stock=? WHERE id=?', left, p.id);
    db.run('INSERT INTO stock_moves(product_id,kind,qty,left_qty,note,day,created) VALUES(?,?,?,?,?,?,?)', p.id, kind, left - (p.stock ?? 0), left, note, today(), now());
  }

  function pickServices(ids) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 8) bad('Escolha de um a oito serviços.');
    return ids.map(id => db.get('SELECT * FROM services WHERE id=? AND active=1', int(id, 'serviço', 1, 1e9)) || bad('Um dos serviços não está mais disponível.'));
  }
  const doers = id => db.all('SELECT sp.pro_id id FROM service_pros sp JOIN pros p ON p.id=sp.pro_id WHERE sp.service_id=? AND p.active=1', id).map(r => r.id);
  const restricted = id => !!db.get('SELECT 1 FROM service_pros WHERE service_id=?', id);
  const canDo = (pro, sv) => sv.every(s => !restricted(s.id) || doers(s.id).includes(pro));
  const withPros = sv => { const all = db.all('SELECT id FROM pros WHERE active=1').map(p => p.id); return sv.map(s => ({ ...s, pros: restricted(s.id) ? doers(s.id) : all, prices: Object.fromEntries(db.all('SELECT pro_id p,price_cents c FROM pro_prices WHERE service_id=?', s.id).map(r => [r.p, r.c])) })); };
  const photo = (kind, ref) => db.get('SELECT v FROM photos WHERE kind=? AND ref=?', kind, ref)?.v || null;
  const shop = () => {
    const s = db.get('SELECT * FROM shop WHERE id=1') || { name: '', address: '', phone: '', about: '', amenities: '[]', payments: '[]', whatsapp: '', instagram: '' };
    return { ...s, amenities: JSON.parse(s.amenities), payments: JSON.parse(s.payments), cover: photo('cover', 1) };
  };
  // O dono que também atende vem primeiro. Vale a função escrita em Gestão > Funcionários.
  const prosWithPhoto = () => db.all("SELECT id,name,EXISTS(SELECT 1 FROM staff s WHERE s.pro_id=pros.id AND s.active=1 AND s.role LIKE 'Dono%') boss FROM pros WHERE active=1 ORDER BY boss DESC,name").map(p => ({ ...p, photo: photo('pro', p.id) }));
  const week = () => db.all('SELECT weekday,MIN(start_min) start,MAX(end_min) end FROM hours h JOIN pros p ON p.id=h.pro_id WHERE p.active=1 GROUP BY weekday');
  const subset = (v, all, label) => Array.isArray(v) && v.every(x => all.includes(x)) ? [...new Set(v)] : bad(`Confira ${label}.`);
  const photoRef = c => c.kind === 'cover' && c.id === 1 || c.kind === 'pro' && db.get('SELECT 1 FROM pros WHERE id=? AND active=1', c.id) ? [c.kind, c.id] : (() => { throw new Fail(404, 'Foto não encontrada.'); })();
  // Marcar todos equivale a não restringir: quem entrar na equipe depois também faz.
  function linkPros(serviceId, ids) {
    if (ids === undefined) return;
    const all = db.all('SELECT id FROM pros WHERE active=1').map(p => p.id);
    if (!Array.isArray(ids) || ids.some(i => !all.includes(i)) || (all.length && !ids.length)) bad('Escolha quem faz este serviço.');
    db.run('DELETE FROM service_pros WHERE service_id=?', serviceId);
    if (new Set(ids).size < all.length) for (const i of new Set(ids)) db.run('INSERT INTO service_pros VALUES(?,?)', serviceId, i);
  }
  // Expediente de um dia: horas em que alguém pode começar e trechos ainda livres.
  function dayGrid(proId, day, skip = 0) {
    const n = local(now());
    if (!validDay(day) || day < n.day || day > addDays(n.day, rules().horizon)) return null;
    const h = db.get('SELECT h.* FROM hours h JOIN pros p ON p.id=h.pro_id WHERE h.pro_id=? AND h.weekday=? AND p.active=1', proId, weekday(day));
    if (!h) return null;
    const busy = [
      ...db.all("SELECT start_min s,end_min e FROM appointments WHERE pro_id=? AND day=? AND status IN('booked','done') AND id<>?", proId, day, skip),
      ...db.all('SELECT start_min s,end_min e FROM blocks WHERE pro_id=? AND day=?', proId, day)];
    if (h.break_start !== null) busy.push({ s: h.break_start, e: h.break_end });
    const starts = h.times ? JSON.parse(h.times) : Array.from({ length: Math.ceil((h.end_min - h.start_min) / h.step) }, (_, k) => h.start_min + k * h.step);
    return { custom: !!h.times, starts: starts.filter(s => day > n.day || s > n.min), open: (s, e) => s >= h.start_min && e <= h.end_min && !busy.some(b => b.s < e && b.e > s) };
  }
  // Repetir um serviço quer dizer mais de uma pessoa. Cada uma faz os seus serviços em sequência.
  function people(sv) {
    const out = [], seen = new Map();
    for (const s of sv) { const k = seen.get(s.id) || 0; seen.set(s.id, k + 1); (out[k] ??= []).push(s); }
    return out.map(l => ({ services: l, minutes: l.reduce((n, s) => n + s.minutes, 0) }));
  }
  // Encaixa cada pessoa logo depois da anterior ou, se houver alguém marcado no meio, no próximo horário da lista.
  function fit(g, group, start) {
    const out = []; let at = start;
    for (const [k, p] of group.entries()) {
      const free = s => g.open(s, s + p.minutes);
      const s = k === 0 || !g.custom || g.starts.includes(at) ? (free(at) ? at : k === 0 ? undefined : g.starts.find(x => x > at && free(x))) : g.starts.find(x => x > at && free(x));
      if (s === undefined || s - at > MAX_WAIT) return null;
      out.push({ start: s, end: at = s + p.minutes, services: p.services });
    }
    return out;
  }
  function plansFor(proId, day, sv) {
    const g = dayGrid(proId, day), group = people(sv); if (!g) return [];
    return g.starts.map(s => fit(g, group, s)).filter(Boolean);
  }
  // Grava o agendamento. Quem fica em sequência entra no mesmo; um intervalo no meio abre outro.
  function place(userId, pro, day, plan, rem) {
    const parts = []; for (const p of plan) { const last = parts.at(-1); if (last && last.end === p.start) { last.end = p.end; last.services.push(...p.services); } else parts.push({ ...p, services: [...p.services] }); }
    const ids = parts.map(p => {
      const id = Number(db.run('INSERT INTO appointments(user_id,pro_id,day,start_min,end_min,created,reminders) VALUES(?,?,?,?,?,?,?)', userId, pro, day, p.start, p.end, now(), rem).lastInsertRowid);
      for (const s of p.services) db.run('INSERT INTO appointment_items(appointment_id,service_id,name,minutes,price_cents,points) VALUES(?,?,?,?,?,?)', id, s.id, s.name, s.minutes, priceOn(s, day, pro), s.points);
      return id;
    });
    if (ids.length > 1) for (const id of ids) db.run('UPDATE appointments SET party=? WHERE id=?', ids[0], id);
    return { id: ids[0], ids, starts: parts.map(p => p.start) };
  }
  place.count = plan => plan.filter((p, k) => !k || plan[k - 1].end !== p.start).length;
  const payBy = v => v === undefined || v === '' ? '' : METHODS.includes(v) ? v : bad('Confira a forma de pagamento.');
  const span = c => {
    const day = c.q.get('day') || today(), period = c.q.get('period') || 'week'; if (!validDay(day) || !['day', 'week', 'month'].includes(period)) bad('Período inválido.');
    const from = period === 'day' ? day : period === 'week' ? addDays(day, -((weekday(day) + 6) % 7)) : day.slice(0, 8) + '01';
    return { day, period, from, to: period === 'day' ? day : period === 'week' ? addDays(from, 6) : addDays(addDays(from, 31).slice(0, 8) + '01', -1) };
  };
  function cashOf(day) {
    const appts = db.all("SELECT a.id,u.name client,p.name pro,a.paid_cents cents,a.method,(SELECT group_concat(name,', ') FROM appointment_items i WHERE i.appointment_id=a.id) what FROM appointments a JOIN users u ON u.id=a.user_id JOIN pros p ON p.id=a.pro_id WHERE a.status='done' AND a.paid_cents>0 AND a.day=? ORDER BY a.start_min,a.id", day);
    const plans = db.all("SELECT p.id,u.name client,p.name what,p.price_cents cents,p.method FROM purchases p JOIN users u ON u.id=p.user_id WHERE p.status='active' AND p.starts=? ORDER BY p.id", day);
    const sales = db.all('SELECT id,name what,qty,total_cents cents,method FROM sales WHERE day=? ORDER BY id', day), by = { pix: 0, dinheiro: 0, credito: 0, debito: 0, '': 0 };
    for (const x of [...appts, ...plans, ...sales]) by[x.method] += x.cents;
    const outs = outsOf(day, day), outCash = outs.reduce((n, x) => n + (x.method === 'dinheiro' ? x.cents : 0), 0);
    return { appts, plans, sales, outs, outCash, by, total: Object.values(by).reduce((a, b) => a + b, 0) };
  }
  // Base da comissão: preço de tabela dos serviços concluídos, também quando um plano cobre o serviço.
  const dueOf = (pro, from, to) => db.get("SELECT COUNT(DISTINCT a.id) n,COALESCE(SUM(i.price_cents),0) base FROM appointments a JOIN appointment_items i ON i.appointment_id=a.id WHERE a.status='done' AND a.payout=0 AND a.pro_id=? AND a.day BETWEEN ? AND ?", pro, from, to);
  // Financeiro. Sai do caixa: contas pagas, vales, pagamentos de funcionário e comissões avulsas.
  // O pagamento já vem sem o vale, e o vale conta no dia em que foi dado: nada entra duas vezes.
  const monthOf = v => v === undefined || v === null || v === '' ? today().slice(0, 7) : typeof v === 'string' && validDay(v + '-01') ? v : bad('Mês inválido.');
  const nextMonth = (m, n = 1) => { const x = Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1 + n; return `${Math.floor(x / 12)}-${String(x % 12 + 1).padStart(2, '0')}`; };
  const monthEnd = m => addDays(nextMonth(m) + '-01', -1);
  const CATEGORIES = ['aluguel', 'contas', 'produtos', 'equipamento', 'impostos', 'divulgacao', 'outros'];
  const outsOf = (from, to) => db.all(`SELECT 'expense' k,id,name what,cents,method,paid_day day,category FROM expenses WHERE gone=0 AND paid_day BETWEEN ? AND ?
    UNION ALL SELECT 'vale',e.id,'Vale de '||s.name,e.cents,e.method,e.day,'funcionarios' FROM staff_entries e JOIN staff s ON s.id=e.staff_id WHERE e.kind='vale' AND e.day BETWEEN ? AND ?
    UNION ALL SELECT 'pay',p.id,'Pagamento de '||s.name,p.total_cents,p.method,p.day,'funcionarios' FROM staff_pays p JOIN staff s ON s.id=p.staff_id WHERE p.day BETWEEN ? AND ?
    UNION ALL SELECT 'payout',o.id,'Comissão de '||p.name,o.amount_cents,o.method,o.day,'funcionarios' FROM payouts o JOIN pros p ON p.id=o.pro_id WHERE o.pay_id=0 AND o.day BETWEEN ? AND ? ORDER BY 6,1,2`, from, to, from, to, from, to, from, to);
  const incomeOf = (from, to) => { const g = q => db.get(q, from, to).n; return {
    visits: g("SELECT COALESCE(SUM(paid_cents),0) n FROM appointments WHERE status='done' AND day BETWEEN ? AND ?"), plans: g("SELECT COALESCE(SUM(price_cents),0) n FROM purchases WHERE status='active' AND starts BETWEEN ? AND ?"),
    sales: g('SELECT COALESCE(SUM(total_cents),0) n FROM sales WHERE day BETWEEN ? AND ?') }; };
  // Contas que se repetem ganham uma cópia por mês, até o mês atual ou o próximo.
  function fillBills(upTo) {
    const last = nextMonth(today().slice(0, 7)); if (upTo > last) upTo = last;
    for (const b of db.all('SELECT * FROM bills')) for (let m = b.from_month; m <= upTo && (!b.until_month || m <= b.until_month); m = nextMonth(m)) {
      const due = `${m}-${String(Math.min(b.dom, Number(monthEnd(m).slice(8)))).padStart(2, '0')}`;
      db.run('INSERT INTO expenses(bill_id,month,name,category,cents,due,created) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM expenses WHERE bill_id=? AND month=?)', b.id, m, b.name, b.category, b.cents, due, now(), b.id, m);
    }
  }
  const syncStaff = () => db.run("INSERT INTO staff(pro_id,name,role) SELECT id,name,'Barbeiro' FROM pros WHERE active=1 AND NOT EXISTS(SELECT 1 FROM staff WHERE pro_id=pros.id)");
  // O que falta acertar com a pessoa até o fim do mês.
  function owed(s, month) {
    const end = monthEnd(month), sum = k => db.get('SELECT COALESCE(SUM(cents),0) n FROM staff_entries WHERE staff_id=? AND kind=? AND pay_id=0 AND day<=?', s.id, k, end).n;
    const percent = s.pro_id ? db.get('SELECT commission c FROM pros WHERE id=?', s.pro_id).c : 0, d = s.pro_id ? dueOf(s.pro_id, '2000-01-01', end) : { n: 0, base: 0 };
    const x = { salary: db.get('SELECT 1 FROM staff_pays WHERE staff_id=? AND month=? AND salary_cents>0', s.id, month) ? 0 : s.salary_cents, percent, n: d.n, base: d.base, commission: Math.round(d.base * percent / 100), bonus: sum('bonus'), discount: sum('desconto'), advance: sum('vale') };
    return { ...x, sample: s.pro_id ? db.get('SELECT commission_demo d FROM pros WHERE id=?', s.pro_id).d : 0, total: x.salary + x.commission + x.bonus - x.discount - x.advance };
  }
  const staffAt = id => db.get('SELECT s.*,COALESCE((SELECT name FROM pros p WHERE p.id=s.pro_id),s.name) name FROM staff s WHERE s.id=?', id) || (() => { throw new Fail(404, 'Funcionário não encontrado.'); })();
  const expense = b => ({ name: text(b.name, 'nome', 80, 2), category: CATEGORIES.includes(b.category) ? b.category : bad('Escolha o tipo da despesa.'), cents: int(b.cents, 'valor', 1, 1e9), due: validDay(b.due) ? b.due : bad('Confira o vencimento.') });
  // Conta de barbeiro só alcança o que é dele. A do dono alcança tudo.
  const own = (c, pro) => { if (c.user.pro_id && c.user.pro_id !== pro) throw new Fail(403, 'Isto é de outro profissional.'); };
  const dropAccess = pro => { for (const u of db.all('SELECT id FROM users WHERE pro_id=?', pro)) { db.run('DELETE FROM sessions WHERE user_id=?', u.id); db.run('DELETE FROM user_photos WHERE user_id=?', u.id); db.run('DELETE FROM users WHERE id=?', u.id); } };
  const withItems = rows => rows.map(a => ({ ...a, items: db.all('SELECT i.id,i.service_id,i.name,i.minutes,i.price_cents,i.points,i.covered_by,s.price_note note FROM appointment_items i LEFT JOIN services s ON s.id=i.service_id WHERE i.appointment_id=? ORDER BY i.id', a.id) }));
  const cutsOf = id => db.all('SELECT id FROM cut_photos WHERE appointment_id=? ORDER BY id', id).map(p => p.id);
  // Só a barbearia e o próprio cliente alcançam a foto de um corte.
  const cutPhoto = c => db.get('SELECT p.id,p.bytes,a.pro_id FROM cut_photos p JOIN appointments a ON a.id=p.appointment_id WHERE p.id=? AND (?=1 OR a.user_id=?)', c.id, c.user.role === 'admin' ? 1 : 0, c.user.id) || (() => { throw new Fail(404, 'Foto não encontrada.'); })();
  const cutOf = c => { const a = db.get("SELECT id,day,pro_id FROM appointments WHERE id=? AND status IN('booked','done')", c.id); if (!a) throw new Fail(404, 'Atendimento não encontrado.'); own(c, a.pro_id); if (a.day > today()) throw new Fail(409, 'Este atendimento ainda não aconteceu.'); return a; };
  const balance = uid => db.get('SELECT COALESCE(SUM(delta),0) n FROM points_ledger WHERE user_id=?', uid).n;
  const purchasesOf = uid => db.all(`SELECT p.*, s.name service, p.credits-(SELECT COUNT(*) FROM appointment_items i WHERE i.covered_by=p.id) remaining
    FROM purchases p JOIN services s ON s.id=p.service_id WHERE p.user_id=? AND p.status<>'cancelled' ORDER BY p.id DESC`, uid).map(p => ({ ...p, services: covered('purchase', p.id) }));
  const mine = c => db.get('SELECT * FROM appointments WHERE id=? AND user_id=?', c.id, c.user.id) || (() => { throw new Fail(404, 'Agendamento não encontrado.'); })();
  const ahead = a => { const lim = rules().cancel_min, gap = toUtc(a.day, a.start_min) - now(); if (lim && gap > 0 && gap < lim * 6e4) throw new Fail(409, `Pelo app, dá para cancelar até ${lim < 60 ? lim + ' minutos' : lim / 60 + (lim === 60 ? ' hora' : ' horas')} antes. Fale com a barbearia.`); if (toUtc(a.day, a.start_min) <= now()) throw new Fail(409, 'Este horário já começou. Fale com a barbearia.'); return a; };
  const changed = (r, msg) => { if (!r.changes) throw new Fail(409, msg); return { ok: true }; };

  const profile = b => ({ name: text(b.name, 'nome', 80, 2), phone: (() => {
    const d = str(b.phone).replace(/\D/g, ''); if (d.length < 10 || d.length > 13) bad('Informe o celular com DDD.'); return d; })() });
  // Quem a barbearia cadastra: o celular é opcional.
  const person = b => ({ name: text(b.name, 'nome', 80, 2), phone: b.phone ? profile({ name: 'ok', phone: b.phone }).phone : '' });
  const password = p => { if (typeof p !== 'string' || p.length < 8 || p.length > 200) bad('A senha precisa ter pelo menos 8 caracteres.'); return p; };

  // Cadastros editáveis pelo dono. As colunas são fixas aqui, nunca vêm do pedido.
  const catalog = {
    services: b => ({ name: text(b.name, 'nome'), minutes: int(b.minutes, 'duração', 5, 480), price_cents: int(b.price_cents, 'preço', 0, 1e7), points: int(b.points, 'pontos', 0, 1e5), ...(b.price_note === undefined ? {} : { price_note: ['', 'from', 'ask', 'plan'].includes(b.price_note) ? b.price_note : bad('Confira como o preço aparece.') }) }),
    pros: b => ({ name: text(b.name, 'nome') }),
    plans: b => ({ name: text(b.name, 'nome'), kind: ['package', 'subscription'].includes(b.kind) ? b.kind : bad('Escolha pacote ou assinatura.'),
      service_id: b.services !== undefined ? chosen(b.services)[0] : db.get('SELECT id FROM services WHERE id=?', int(b.service_id, 'serviço', 1, 1e9))?.id ?? bad('Escolha o serviço.'),
      credits: int(b.credits, 'usos', 1, 100), price_cents: int(b.price_cents, 'preço', 0, 1e7), days: int(b.days, 'validade', 1, 730) }),
    products: b => ({ name: text(b.name, 'nome'), price_cents: int(b.price_cents, 'preço', 0, 1e7) }),
    rewards: b => ({ name: text(b.name, 'nome'), cost: int(b.cost, 'pontos', 1, 1e6) }),
  };

  const R = {
    'GET /api/config': [null, () => ({ demo, live: !!live, today: today(), horizon: rules().horizon, cancel_min: rules().cancel_min })],
    'GET /api/session': [null, c => ({ user: c.user ? publicUser(c.user) : null })],
    'POST /api/signup': [null, async c => {
      throttle('s' + c.ip);
      const p = profile(c.body), email = isEmail(c.body.email);
      const pass = await hashPassword(password(c.body.password));
      if (db.get('SELECT 1 FROM users WHERE email=?', email)) throw new Fail(409, 'Este e-mail já tem conta. Entre com ele.');
      const id = Number(db.run("INSERT INTO users(name,phone,email,pass,created) VALUES(?,?,?,?,?)", p.name, p.phone, email, pass, now()).lastInsertRowid);
      return login(c, db.get('SELECT * FROM users WHERE id=?', id));
    }],
    'POST /api/login': [null, async c => {
      const email = str(c.body.email).trim().toLowerCase().slice(0, 160), key = 'l' + c.ip + email;
      throttle(key);
      const u = db.get('SELECT * FROM users WHERE email=?', email);
      const ok = await checkPassword(String(c.body.password || '').slice(0, 200), u?.pass || DUMMY);
      if (!u || !ok) throw new Fail(401, 'E-mail ou senha não conferem.');
      tries.delete(key);
      return login(c, u);
    }],
    'POST /api/logout': [null, c => { if (c.token) db.run('DELETE FROM sessions WHERE token_hash=?', sha(c.token)); c.res.setHeader('Set-Cookie', cookie('', 0)); return { ok: true }; }],
    'PUT /api/me': ['any', c => {
      const p = (c.user.pro_id ? person : profile)(c.body), day = c.body.birthday ?? c.user.birthday, note = text(c.body.note ?? c.user.note, 'observações', 300, 0);
      if (day && (!validDay(day) || day < '1900-01-01' || day > today())) bad('Confira a data de nascimento.');
      db.run('UPDATE users SET name=?,phone=?,birthday=?,note=? WHERE id=?', p.name, p.phone, day, note, c.user.id); return { ok: true };
    }],
    'PUT /api/me/prefs': ['any', c => {
      const b = c.body, fav = b.fav_pro === undefined ? c.user.fav_pro : int(b.fav_pro, 'profissional', 0, 1e9);
      if (b.fav_pro !== undefined && fav && !db.get('SELECT 1 FROM pros WHERE id=? AND active=1', fav)) bad('Este profissional não está mais disponível.');
      const rem = b.reminders === undefined ? c.user.reminders : JSON.stringify(subset(b.reminders, REMIND, 'os lembretes'));
      db.run('UPDATE users SET fav_pro=?,reminders=? WHERE id=?', fav, rem, c.user.id); return { ok: true };
    }],
    'PUT /api/me/email': ['any', async c => {
      const email = isEmail(c.body.email); await samePass(c);
      if (db.get('SELECT 1 FROM users WHERE email=? AND id<>?', email, c.user.id)) throw new Fail(409, 'Este e-mail já é usado em outra conta.');
      db.run('UPDATE users SET email=? WHERE id=?', email, c.user.id); return { ok: true };
    }],
    'GET /api/me/photo': ['any', c => sendJpeg(c, db.get('SELECT bytes FROM user_photos WHERE user_id=?', c.user.id))],
    'PUT /api/me/photo': ['any', c => { db.run('INSERT INTO user_photos VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET bytes=excluded.bytes,v=excluded.v', c.user.id, jpeg(c.body.data), now()); return { ok: true }; }, 2e6],
    'DELETE /api/me/photo': ['any', c => { db.run('DELETE FROM user_photos WHERE user_id=?', c.user.id); return { ok: true }; }],
    'GET /api/admin/client-photo/:id': ['staff', c => sendJpeg(c, db.get('SELECT bytes FROM user_photos WHERE user_id=?', c.id))],
    'POST /api/me/logout-others': ['any', c => { db.run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', c.user.id, sha(c.token)); return { ok: true }; }],
    // Apaga os dados pessoais. Os atendimentos ficam sem nome, para o caixa da barbearia continuar certo.
    'POST /api/me/delete': ['client', async c => {
      await samePass(c); const id = c.user.id, pass = await hashPassword(newToken());
      db.tx(() => {
        db.run("UPDATE appointments SET status='cancelled' WHERE user_id=? AND status='booked'", id);
        db.run("UPDATE purchases SET status='cancelled' WHERE user_id=? AND status='pending'", id);
        db.run('DELETE FROM cut_photos WHERE appointment_id IN(SELECT id FROM appointments WHERE user_id=?)', id); db.run("UPDATE appointments SET cut_note='' WHERE user_id=?", id);
        db.run('DELETE FROM user_photos WHERE user_id=?', id); db.run('DELETE FROM sessions WHERE user_id=?', id);
        db.run("UPDATE users SET name='Conta excluída',phone='',email=?,pass=?,birthday='',note='',fav_pro=0 WHERE id=?", `excluida-${id}@conta.invalid`, pass, id);
      });
      c.res.setHeader('Set-Cookie', cookie('', 0)); return { ok: true };
    }],
    'PUT /api/me/password': ['any', async c => {
      throttle('p' + c.user.id);
      if (!await checkPassword(String(c.body.current || '').slice(0, 200), c.user.pass)) throw new Fail(403, 'A senha atual não confere.');
      const h = await hashPassword(password(c.body.password));
      db.tx(() => { db.run('UPDATE users SET pass=? WHERE id=?', h, c.user.id); db.run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', c.user.id, sha(c.token)); });
      return { ok: true };
    }],
    'GET /api/catalog': ['any', c => ({ promos: promosNow(), team: teamNames(),
      // Serviço que ninguém da equipe atual faz não é oferecido.
      shop: shop(), services: withPros(db.all('SELECT * FROM services WHERE active=1 ORDER BY name')).filter(s => s.pros.length || !db.get('SELECT 1 FROM pros WHERE active=1')).filter(s => s.price_note !== 'plan' || c.user.role !== 'client' || planFits(c.user.id, [{ id: s.id, day: today() }])), pros: prosWithPhoto().filter(p => !db.get('SELECT 1 FROM services WHERE active=1') || db.get('SELECT 1 FROM services s WHERE s.active=1 AND (NOT EXISTS(SELECT 1 FROM service_pros WHERE service_id=s.id) OR EXISTS(SELECT 1 FROM service_pros WHERE service_id=s.id AND pro_id=?))', p.id)), week: week(), now: local(now()),
      products: db.all('SELECT id,name,price_cents FROM products WHERE active=1 ORDER BY name'),
      plans: plansNow('price_cents').filter(p => p.services.length),
      rewards: db.all('SELECT * FROM rewards WHERE active=1 ORDER BY cost') })],
    'GET /api/slots': ['any', c => {
      const sv = pickServices((c.q.get('services') || '').split(',').map(Number));
      const pro = Number(c.q.get('pro'));
      const plans = canDo(pro, sv) ? plansFor(pro, c.q.get('day'), sv) : [];
      return { slots: plans.map(p => p[0].start), plans: plans[0]?.length > 1 ? Object.fromEntries(plans.map(p => [p[0].start, p.map(x => ({ start: x.start, end: x.end, services: x.services.map(s => s.id) }))])) : {} };
    }],
    'GET /api/overview': ['client', c => {
      const appts = withItems(db.all('SELECT a.*,p.name pro FROM appointments a JOIN pros p ON p.id=a.pro_id WHERE user_id=? ORDER BY day DESC,start_min DESC LIMIT 200', c.user.id));
      const n = local(now());
      for (const a of appts) a.reminders = JSON.parse(a.reminders || c.user.reminders);
      for (const a of appts) a.starts_in = (Date.parse(a.day) - Date.parse(n.day)) / 6e4 + a.start_min - n.min;
      for (const a of appts) a.upcoming = a.status === 'booked' && (a.day > n.day || (a.day === n.day && a.end_min > n.min));
      for (const a of appts) { a.cuts = cutsOf(a.id); delete a.cut_note; }
      const visits = db.all("SELECT substr(day,1,7) month,SUM(paid_cents) cents FROM appointments WHERE user_id=? AND status='done' GROUP BY 1", c.user.id);
      const plans = db.all("SELECT substr(starts,1,7) month,SUM(price_cents) cents FROM purchases WHERE user_id=? AND status='active' GROUP BY 1", c.user.id);
      const m = {}; for (const r of visits) (m[r.month] ??= { visits: 0, plans: 0 }).visits += r.cents; for (const r of plans) (m[r.month] ??= { visits: 0, plans: 0 }).plans += r.cents;
      return { team: teamNames(), appointments: appts, points: balance(c.user.id), purchases: purchasesOf(c.user.id),
        ledger: db.all('SELECT delta,reason,created FROM points_ledger WHERE user_id=? ORDER BY id DESC LIMIT 50', c.user.id),
        redemptions: db.all('SELECT * FROM redemptions WHERE user_id=? ORDER BY id DESC LIMIT 20', c.user.id),
        spending: Object.entries(m).sort((a, b) => b[0].localeCompare(a[0])).map(([month, v]) => ({ month, ...v })) };
    }],
    'POST /api/appointments': ['client', c => {
      const sv = pickServices(c.body.services), pro = int(c.body.pro, 'profissional', 1, 1e9), start = int(c.body.start, 'horário', 0, 1439), day = c.body.day;
      const rem = c.body.reminders === undefined ? '' : JSON.stringify(subset(c.body.reminders, REMIND, 'os lembretes'));
      return db.tx(() => {
        if (!canDo(pro, sv)) throw new Fail(409, 'Este profissional não faz um dos serviços escolhidos.');
        const plan = plansFor(pro, day, sv).find(p => p[0].start === start); if (!plan) throw new Fail(409, 'Este horário acabou de ser ocupado. Escolha outro.');
        if (db.get("SELECT COUNT(*) n FROM appointments WHERE user_id=? AND status='booked' AND day>=?", c.user.id, today()).n + place.count(plan) > rules().max_open) throw new Fail(409, `Você já tem ${rules().max_open} horários marcados.`);
        if (!planFits(c.user.id, sv.filter(s => s.price_note === 'plan').map(s => ({ id: s.id, day })))) throw new Fail(409, 'Você não tem usos do plano para este serviço nesse dia.');
        if (barred(c.user)) throw new Fail(403, 'Fale com a barbearia para marcar um novo horário.');
        return place(c.user.id, pro, day, plan, rem);
      });
    }],
    'PUT /api/appointments/:id/reminders': ['client', c => changed(db.run("UPDATE appointments SET reminders=? WHERE id=? AND status='booked'", JSON.stringify(subset(c.body.reminders, REMIND, 'os lembretes')), mine(c).id), 'Este agendamento não está mais marcado.')],
    'POST /api/appointments/:id/confirm': ['client', c => {
      const a = mine(c), n = local(now());
      if (a.day < n.day || (a.day === n.day && a.end_min <= n.min)) throw new Fail(409, 'Este horário já passou.');
      const r = changed(db.run("UPDATE appointments SET confirmed=1 WHERE id=? AND status='booked'", a.id), 'Este agendamento não está mais marcado.');
      if (a.party) db.run("UPDATE appointments SET confirmed=1 WHERE party=? AND user_id=? AND status='booked'", a.party, a.user_id);
      return r;
    }],
    // Clientes da barbearia. Valores só para o dono.
    'GET /api/admin/clients': ['staff', c => {
      const rows = db.all(`SELECT u.id,u.name,u.phone,u.walkin,u.birthday,u.no_promo,u.last_promo,u.blocked,u.miss_from,(SELECT v FROM user_photos f WHERE f.user_id=u.id) photo,
        (SELECT MAX(day) FROM appointments a WHERE a.user_id=u.id AND a.status='done') last, (SELECT COUNT(*) FROM appointments a WHERE a.user_id=u.id AND a.status='done') visits,
        (SELECT COUNT(*) FROM appointments a WHERE a.user_id=u.id AND a.status='noshow') missed, (SELECT MIN(day) FROM appointments a WHERE a.user_id=u.id AND a.status='booked' AND a.day>=?) next,
        (SELECT COALESCE(SUM(paid_cents),0) FROM appointments a WHERE a.user_id=u.id AND a.status='done')+(SELECT COALESCE(SUM(price_cents),0) FROM purchases p WHERE p.user_id=u.id AND p.status='active') spent
        FROM users u WHERE u.role='client' AND u.email NOT LIKE 'excluida-%@conta.invalid' ORDER BY u.name COLLATE NOCASE`, today());
      for (const r of rows) { r.barred = barred(r); delete r.blocked; delete r.miss_from; r.birth = r.birthday ? r.birthday.slice(5) : ''; delete r.birthday; if (c.user.pro_id) for (const k of ['spent', 'birth', 'no_promo', 'last_promo']) delete r[k]; }
      return { today: today(), clients: rows };
    }],
    'PUT /api/admin/clients/:id': ['admin', c => { const p = person(c.body); return changed(db.run('UPDATE users SET name=?,phone=? WHERE id=? AND walkin=1', p.name, p.phone, c.id), 'Só dá para editar quem a barbearia cadastrou.'); }],
    // Marca pelo cliente: quem ligou, chamou no WhatsApp ou chegou na hora.
    'POST /api/admin/book': ['staff', async c => {
      const b = c.body, sv = pickServices(b.services), pro = int(b.pro, 'profissional', 1, 1e9), start = int(b.start, 'horário', 0, 1439), day = b.day; own(c, pro);
      const guest = b.client ? null : person(b), pass = guest && await hashPassword(newToken());
      return db.tx(() => {
        if (!canDo(pro, sv)) throw new Fail(409, 'Este profissional não faz um dos serviços escolhidos.');
        const g = dayGrid(pro, day), n = local(now()); if (!g) throw new Fail(409, 'O profissional não atende neste dia.');
        // Encaixe: qualquer hora livre do expediente, mesmo fora da lista. Hoje, aceita até 30 minutos atrás.
        if (day === n.day && start < n.min - 30) throw new Fail(409, 'Esta hora já passou.');
        const plan = fit(g, people(sv), start); if (!plan) throw new Fail(409, 'Não cabe neste horário. Confira a agenda ou escolha outra hora.');
        const uid = guest ? Number(db.run("INSERT INTO users(name,phone,email,pass,walkin,created) VALUES(?,?,?,?,1,?)", guest.name, guest.phone, `balcao-${newToken().toLowerCase()}@conta.invalid`, pass, now()).lastInsertRowid)
          : db.get("SELECT id FROM users WHERE id=? AND role='client' AND email NOT LIKE 'excluida-%@conta.invalid'", int(b.client, 'cliente', 1, 1e9))?.id ?? bad('Escolha o cliente.');
        return { ...place(uid, pro, day, plan, ''), client: uid };
      });
    }],
    'GET /api/admin/moves/:id': ['staff', c => {
      const a = db.get("SELECT a.*,u.name client,p.name pro_name FROM appointments a JOIN users u ON u.id=a.user_id JOIN pros p ON p.id=a.pro_id WHERE a.id=? AND a.status='booked'", c.id); if (!a) throw new Fail(404, 'Este atendimento não está mais marcado.'); own(c, a.pro_id);
      const pro = Number(c.q.get('pro')) || a.pro_id, day = c.q.get('day') || (a.day < today() ? today() : a.day); own(c, pro);
      const sv = db.all('SELECT service_id id FROM appointment_items WHERE appointment_id=?', a.id), pros = prosWithPhoto().filter(p => canDo(p.id, sv) && (!c.user.pro_id || p.id === c.user.pro_id)), g = canDo(pro, sv) && dayGrid(pro, day, a.id), len = a.end_min - a.start_min;
      return { appt: withItems([a])[0], pro, day, pros, week: week(), slots: g ? g.starts.filter(s => g.open(s, s + len)) : [] };
    }],
    'POST /api/admin/move/:id': ['staff', c => {
      const pro = int(c.body.pro, 'profissional', 1, 1e9), start = int(c.body.start, 'horário', 0, 1439), day = c.body.day;
      return db.tx(() => {
        const a = db.get("SELECT * FROM appointments WHERE id=? AND status='booked'", c.id); if (!a) throw new Fail(404, 'Este atendimento não está mais marcado.'); own(c, a.pro_id); own(c, pro);
        const sv = db.all('SELECT service_id id FROM appointment_items WHERE appointment_id=?', a.id); if (!canDo(pro, sv)) throw new Fail(409, 'Este profissional não faz um dos serviços.');
        const g = dayGrid(pro, day, a.id), end = start + a.end_min - a.start_min; if (!g || !g.starts.includes(start) || !g.open(start, end)) throw new Fail(409, 'Este horário acabou de ser ocupado. Escolha outro.');
        db.run('UPDATE appointments SET pro_id=?,day=?,start_min=?,end_min=?,confirmed=0 WHERE id=?', pro, day, start, end, a.id);
        // Trocar de barbeiro troca o preço. Só mudar a hora mantém o que foi combinado.
        if (pro !== a.pro_id) for (const i of db.all('SELECT DISTINCT s.id,s.price_cents FROM appointment_items i JOIN services s ON s.id=i.service_id WHERE i.appointment_id=?', a.id)) db.run('UPDATE appointment_items SET price_cents=? WHERE appointment_id=? AND service_id=?', priceOn(i, day, pro), a.id, i.id);
        return { ok: true };
      });
    }],
    'GET /api/admin/cash': ['admin', c => {
      const day = c.q.get('day') || today(); if (!validDay(day)) bad('Data inválida.');
      return { day, today: today(), ...cashOf(day), closing: db.get('SELECT * FROM closings WHERE day=?', day) || null, products: db.all('SELECT id,name,price_cents FROM products WHERE active=1 ORDER BY name'),
        open: db.get("SELECT COUNT(*) n FROM appointments WHERE day=? AND status='booked'", day).n };
    }],
    'POST /api/admin/sales': ['admin', c => db.tx(() => {
      const p = db.get('SELECT * FROM products WHERE id=? AND active=1', int(c.body.product, 'produto', 1, 1e9)) || bad('Escolha o produto.'), qty = int(c.body.qty, 'quantidade', 1, 99), m = payBy(c.body.method) || bad('Escolha a forma de pagamento.');
      const on = p.stock !== null; if (on && p.stock < qty) throw new Fail(409, p.stock ? `Só há ${p.stock} em estoque.` : 'Este produto acabou no estoque.');
      if (on) moveStock(p, 'venda', p.stock - qty, '');
      return { id: Number(db.run('INSERT INTO sales(product_id,name,qty,total_cents,method,day,created,cost_cents,tracked) VALUES(?,?,?,?,?,?,?,?,?)', p.id, p.name, qty, p.price_cents * qty, m, today(), now(), p.cost_cents * qty, on ? 1 : 0).lastInsertRowid) };
    })],
    'DELETE /api/admin/sales/:id': ['admin', c => db.tx(() => {
      const s = db.get('SELECT * FROM sales WHERE id=?', c.id), p = s?.tracked && db.get('SELECT * FROM products WHERE id=? AND stock IS NOT NULL', s.product_id); if (p) moveStock(p, 'devolucao', p.stock + s.qty, 'Venda desfeita');
      return changed(db.run('DELETE FROM sales WHERE id=?', c.id), 'Esta venda já foi desfeita.');
    })],
    'PUT /api/admin/method/:kind/:id': ['admin', c => {
      const t = { appt: ['appointments', 'done'], plan: ['purchases', 'active'] }[Object.hasOwn({ appt: 1, plan: 1 }, c.kind) ? c.kind : ''], m = payBy(c.body.method) || bad('Escolha a forma de pagamento.'); if (!t) throw new Fail(404, 'Página não encontrada.');
      return changed(db.run(`UPDATE ${t[0]} SET method=? WHERE id=? AND status='${t[1]}'`, m, c.id), 'Recebimento não encontrado.');
    }],
    'POST /api/admin/close': ['admin', c => {
      const b = c.body, day = b.day; if (!validDay(day) || day > today()) bad('Escolha um dia até hoje.');
      const start = int(b.start, 'troco inicial', 0, 1e8), counted = int(b.counted, 'dinheiro contado', 0, 1e8), note = b.note ? text(b.note, 'observação', 200) : '';
      return db.tx(() => { const x = cashOf(day), expected = start + x.by.dinheiro - x.outCash;
        db.run('INSERT INTO closings VALUES(?,?,?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET start_cents=excluded.start_cents,counted_cents=excluded.counted_cents,expected_cents=excluded.expected_cents,total_cents=excluded.total_cents,note=excluded.note,created=excluded.created', day, start, counted, expected, x.total, note, now());
        return { expected, diff: counted - expected }; });
    }],
    'GET /api/admin/commission': ['admin', c => {
      const s = span(c); return { ...s, today: today(), pros: db.all('SELECT id,name,commission percent,commission_demo sample,active FROM pros ORDER BY name').map(p => { const d = dueOf(p.id, s.from, s.to);
        return { ...p, photo: photo('pro', p.id), n: d.n, base: d.base, due: Math.round(d.base * p.percent / 100), paid: db.all('SELECT * FROM payouts WHERE pro_id=? AND to_day>=? AND from_day<=? ORDER BY id DESC', p.id, s.from, s.to) }; }).filter(p => p.active || p.n || p.paid.length) };
    }],
    'PUT /api/admin/commission/:id': ['admin', c => changed(db.run('UPDATE pros SET commission=?,commission_demo=0 WHERE id=?', int(c.body.percent, 'porcentagem', 0, 100), c.id), 'Profissional não encontrado.')],
    // O valor esperado vem da tela: se algo mudou no meio, o dono confere de novo antes de registrar.
    'POST /api/admin/commission/:id/pay': ['admin', c => {
      const { from, to } = c.body; if (!validDay(from) || !validDay(to) || from > to) bad('Período inválido.');
      return db.tx(() => {
        const p = db.get('SELECT commission FROM pros WHERE id=?', c.id); if (!p) throw new Fail(404, 'Profissional não encontrado.');
        const d = dueOf(c.id, from, to), amount = Math.round(d.base * p.commission / 100); if (!amount) throw new Fail(409, 'Não há comissão a pagar neste período.');
        if (amount !== c.body.amount) throw new Fail(409, 'O valor mudou. Confira de novo antes de registrar.');
        const id = Number(db.run('INSERT INTO payouts(pro_id,from_day,to_day,n,base_cents,percent,amount_cents,day,method,created) VALUES(?,?,?,?,?,?,?,?,?,?)', c.id, from, to, d.n, d.base, p.commission, amount, today(), payBy(c.body.method), now()).lastInsertRowid);
        db.run("UPDATE appointments SET payout=? WHERE status='done' AND payout=0 AND pro_id=? AND day BETWEEN ? AND ?", id, c.id, from, to); return { id, amount };
      });
    }],
    'GET /api/admin/rules': ['admin', () => rules()],
    // Preços de um barbeiro. Valor igual ao padrão volta a seguir o padrão.
    'PUT /api/admin/prices/:id': ['admin', c => {
      if (!db.get('SELECT 1 FROM pros WHERE id=? AND active=1', c.id)) throw new Fail(404, 'Profissional não encontrado.');
      const l = c.body.prices; if (!Array.isArray(l) || !l.length || l.length > 200) bad('Confira os preços.');
      return db.tx(() => { for (const x of l) { const id = int(x?.service, 'serviço', 1, 1e9), v = int(x.price_cents, 'preço', 0, 1e7), s = db.get('SELECT price_cents FROM services WHERE id=? AND active=1', id) || bad('Escolha o serviço.');
        db.run('DELETE FROM pro_prices WHERE service_id=? AND pro_id=?', id, c.id); if (v !== s.price_cents) db.run('INSERT INTO pro_prices VALUES(?,?,?)', id, c.id, v); } return { ok: true }; });
    }],
    'PUT /api/admin/rules': ['admin', c => { const b = c.body; db.run('UPDATE rules SET cancel_min=?,horizon=?,max_open=?,miss_limit=?,goal_cents=? WHERE id=1', [0, 30, 60, 120, 180, 360, 720, 1440].includes(b.cancel_min) ? b.cancel_min : bad('Confira o prazo para cancelar.'), int(b.horizon, 'dias de antecedência', 1, 90), int(b.max_open, 'horários por cliente', 1, 20), int(b.miss_limit, 'limite de faltas', 0, 20), int(b.goal_cents, 'meta', 0, 1e10)); return { ok: true }; }],
    'POST /api/admin/clients/:id/:action': ['admin', c => {
      const q = { block: 'blocked=1', free: 'blocked=0', mute: 'no_promo=1', unmute: 'no_promo=0', sent: 'last_promo=?' }[['block', 'free', 'mute', 'unmute', 'sent'].includes(c.action) ? c.action : '']; if (!q) throw new Fail(404, 'Página não encontrada.');
      return db.tx(() => {
        if (c.action === 'free') db.run("UPDATE appointments SET forgiven=1 WHERE user_id=? AND status='noshow'", c.id);
        return changed(db.run(`UPDATE users SET ${q} WHERE id=? AND role='client'`, ...(c.action === 'sent' ? [today()] : []), c.id), 'Cliente não encontrado.');
      });
    }],
    'GET /api/admin/promos': ['admin', () => ({ today: today(), shop: shop().name, services: db.all('SELECT id,name FROM services WHERE active=1 ORDER BY name'), team: teamNames(), promos: db.all('SELECT * FROM promos WHERE active=1 ORDER BY to_day DESC,id DESC LIMIT 40').map(promoOut) })],
    'POST /api/admin/promos': ['admin', c => db.tx(() => { const { v, list } = promo(c.body); if (v.to_day < today()) bad('O fim já passou.'); const id = Number(db.run('INSERT INTO promos(title,detail,percent,service_id,from_day,to_day) VALUES(?,?,?,?,?,?)', ...Object.values(v)).lastInsertRowid); link('promo', id, list); return { id }; })],
    'PUT /api/admin/promos/:id': ['admin', c => db.tx(() => { const { v, list } = promo(c.body), r = changed(db.run('UPDATE promos SET title=?,detail=?,percent=?,service_id=?,from_day=?,to_day=? WHERE id=? AND active=1', ...Object.values(v), c.id), 'Promoção não encontrada.'); link('promo', c.id, list); return r; })],
    'DELETE /api/admin/promos/:id': ['admin', c => changed(db.run('UPDATE promos SET active=0 WHERE id=? AND active=1', c.id), 'Promoção já encerrada.')],
    'GET /api/admin/stock': ['admin', () => ({ products: db.all('SELECT id,name,price_cents,stock,min_stock,cost_cents FROM products WHERE active=1 ORDER BY name COLLATE NOCASE'),
      moves: db.all('SELECT m.*,p.name FROM stock_moves m JOIN products p ON p.id=m.product_id ORDER BY m.id DESC LIMIT 30') })],
    'POST /api/admin/stock/:id': ['admin', c => {
      const b = c.body, kind = ['entrada', 'perda', 'contagem'].includes(b.kind) ? b.kind : bad('Escolha o tipo.'), qty = int(b.qty, 'quantidade', kind === 'contagem' ? 0 : 1, 1e5), note = b.note ? text(b.note, 'observação', 120) : '', paid = b.paid ? int(b.paid, 'valor pago', 1, 1e9) : 0, method = payBy(b.method);
      return db.tx(() => {
        const p = product(c.id), have = p.stock ?? 0; if (kind === 'perda' && have < qty) throw new Fail(409, `Só há ${have} em estoque.`); const left = kind === 'entrada' ? have + qty : kind === 'perda' ? have - qty : qty;
        moveStock(p, kind, left, note);
        // Compra: atualiza o custo por unidade e lança a despesa.
        if (kind === 'entrada' && paid) { db.run('UPDATE products SET cost_cents=? WHERE id=?', Math.round(paid / qty), p.id); db.run("INSERT INTO expenses(month,name,category,cents,due,paid_day,method,created) VALUES(?,?,'produtos',?,?,?,?,?)", today().slice(0, 7), `Compra de ${qty} ${p.name}`, paid, today(), method ? today() : '', method, now()); }
        return { stock: left };
      });
    }],
    'PUT /api/admin/stock/:id': ['admin', c => changed(db.run('UPDATE products SET min_stock=?,cost_cents=? WHERE id=? AND active=1', int(c.body.min, 'estoque mínimo', 0, 1e5), int(c.body.cost, 'custo', 0, 1e9), c.id), 'Produto não encontrado.')],
    'GET /api/admin/report': ['admin', c => {
      const month = monthOf(c.q.get('month')), from = month + '-01', to = monthEnd(month), n = (q, ...a) => db.get(q, ...a).n;
      const done = db.all("SELECT day,start_min,paid_cents FROM appointments WHERE status='done' AND day BETWEEN ? AND ?", from, to), days = Array(7).fill(0), hours = {}; for (const a of done) { days[weekday(a.day)]++; const k = Math.floor(a.start_min / 60); hours[k] = (hours[k] || 0) + 1; }
      return { today: today(), month, done: done.length, cents: done.reduce((t, a) => t + a.paid_cents, 0), days, hours,
        missed: n("SELECT COUNT(*) n FROM appointments WHERE status='noshow' AND day BETWEEN ? AND ?", from, to), cancelled: n("SELECT COUNT(*) n FROM appointments WHERE status='cancelled' AND day BETWEEN ? AND ?", from, to),
        clients: n("SELECT COUNT(DISTINCT user_id) n FROM appointments WHERE status='done' AND day BETWEEN ? AND ?", from, to), fresh: n("SELECT COUNT(*) n FROM (SELECT MIN(day) d FROM appointments WHERE status='done' GROUP BY user_id) WHERE d BETWEEN ? AND ?", from, to),
        services: db.all("SELECT i.name,COUNT(*) n,SUM(i.price_cents) cents FROM appointment_items i JOIN appointments a ON a.id=i.appointment_id WHERE a.status='done' AND a.day BETWEEN ? AND ? GROUP BY i.name ORDER BY n DESC,cents DESC", from, to),
        products: db.all('SELECT name,SUM(qty) n,SUM(total_cents) cents,SUM(cost_cents) cost FROM sales WHERE day BETWEEN ? AND ? GROUP BY product_id,name ORDER BY n DESC', from, to) };
    }],
    'GET /api/admin/export': ['admin', c => {
      const month = monthOf(c.q.get('month')), from = month + '-01', to = monthEnd(month);
      const ins = db.all(`SELECT a.day,'Serviço' kind,(SELECT group_concat(name,', ') FROM appointment_items i WHERE i.appointment_id=a.id) what,u.name who,a.method,a.paid_cents cents FROM appointments a JOIN users u ON u.id=a.user_id WHERE a.status='done' AND a.paid_cents>0 AND a.day BETWEEN ? AND ?
        UNION ALL SELECT p.starts,'Plano',p.name,u.name,p.method,p.price_cents FROM purchases p JOIN users u ON u.id=p.user_id WHERE p.status='active' AND p.starts BETWEEN ? AND ?
        UNION ALL SELECT day,'Produto',qty||' '||name,'',method,total_cents FROM sales WHERE day BETWEEN ? AND ?`, from, to, from, to, from, to).map(x => ({ ...x, out: 0 }));
      return { month, rows: [...ins, ...outsOf(from, to).map(o => ({ day: o.day, kind: 'Saída', what: o.what, who: '', method: o.method, cents: 0, out: o.cents }))].sort((a, b) => a.day.localeCompare(b.day)) };
    }],
    'GET /api/admin/finance': ['admin', c => {
      const month = monthOf(c.q.get('month')); db.tx(() => fillBills(today().slice(0, 7)));
      const at = m => { const i = incomeOf(m + '-01', monthEnd(m)), outs = outsOf(m + '-01', monthEnd(m)), cats = {}; for (const o of outs) cats[o.category] = (cats[o.category] || 0) + o.cents;
        const inn = i.visits + i.plans + i.sales, out = outs.reduce((n, o) => n + o.cents, 0); return { month: m, ...i, in: inn, out, profit: inn - out, cats }; };
      const open = db.get("SELECT COUNT(*) n,COALESCE(SUM(cents),0) cents,COALESCE(SUM(due<?),0) late FROM expenses WHERE gone=0 AND paid_day='' AND due<=?", today(), monthEnd(month));
      return { today: today(), goal: rules().goal_cents, low: db.get('SELECT COUNT(*) n FROM products WHERE active=1 AND stock IS NOT NULL AND stock<=min_stock').n, promos: promosNow().length, ...at(month), open, months: Array.from({ length: 6 }, (_, k) => at(nextMonth(month, -k))).map(({ month: m, in: i, out, profit }) => ({ month: m, in: i, out, profit })) };
    }],
    'GET /api/admin/expenses': ['admin', c => {
      const month = monthOf(c.q.get('month')); db.tx(() => fillBills(month));
      return { today: today(), month, list: db.all("SELECT e.*,COALESCE((SELECT until_month='' FROM bills b WHERE b.id=e.bill_id),0) repeats FROM expenses e WHERE gone=0 AND (month=? OR (paid_day='' AND due<?)) ORDER BY paid_day<>'',due,id", month, month + '-01') };
    }],
    'POST /api/admin/expenses': ['admin', c => {
      const e = expense(c.body), method = payBy(c.body.method), month = e.due.slice(0, 7);
      if (c.body.repeat && month < nextMonth(today().slice(0, 7), -12)) bad('Para repetir, o vencimento pode ser de até 12 meses atrás.');
      return db.tx(() => { const bill = c.body.repeat ? Number(db.run('INSERT INTO bills(name,category,cents,dom,from_month) VALUES(?,?,?,?,?)', e.name, e.category, e.cents, Number(e.due.slice(8)), month).lastInsertRowid) : 0;
        return { id: Number(db.run('INSERT INTO expenses(bill_id,month,name,category,cents,due,paid_day,method,created) VALUES(?,?,?,?,?,?,?,?,?)', bill, month, e.name, e.category, e.cents, e.due, method ? today() : '', method, now()).lastInsertRowid) }; });
    }],
    // Vale só para este mês. A conta de repetição mantém o mês original.
    'PUT /api/admin/expenses/:id': ['admin', c => { const e = expense(c.body); return changed(db.run('UPDATE expenses SET name=?,category=?,cents=?,due=?,month=CASE WHEN bill_id>0 THEN month ELSE ? END WHERE id=? AND gone=0', e.name, e.category, e.cents, e.due, e.due.slice(0, 7), c.id), 'Despesa não encontrada.'); }],
    'POST /api/admin/expenses/:id/:action': ['admin', c => {
      if (c.action === 'pay') return changed(db.run("UPDATE expenses SET paid_day=?,method=? WHERE id=? AND gone=0 AND paid_day=''", today(), payBy(c.body.method) || bad('Escolha a forma de pagamento.'), c.id), 'Esta conta já foi paga.');
      if (c.action === 'unpay') return changed(db.run("UPDATE expenses SET paid_day='',method='' WHERE id=? AND gone=0 AND paid_day<>''", c.id), 'Esta conta não está paga.');
      if (c.action === 'remove') return changed(db.run('UPDATE expenses SET gone=1 WHERE id=? AND gone=0', c.id), 'Esta despesa já saiu da lista.');
      if (c.action === 'stop') return db.tx(() => { const e = db.get('SELECT * FROM expenses WHERE id=? AND bill_id>0', c.id); if (!e) throw new Fail(404, 'Esta despesa não se repete.');
        db.run('UPDATE bills SET until_month=? WHERE id=?', e.month, e.bill_id); db.run("DELETE FROM expenses WHERE bill_id=? AND month>? AND paid_day=''", e.bill_id, e.month); return { ok: true }; });
      throw new Fail(404, 'Página não encontrada.');
    }],
    'GET /api/admin/staff': ['admin', c => {
      const month = monthOf(c.q.get('month')); syncStaff();
      return { today: today(), month, staff: db.all("SELECT s.id FROM staff s LEFT JOIN pros p ON p.id=s.pro_id WHERE s.active=1 AND (s.pro_id=0 OR p.active=1 OR EXISTS(SELECT 1 FROM appointments a WHERE a.pro_id=s.pro_id AND a.status='done' AND a.payout=0) OR EXISTS(SELECT 1 FROM staff_entries e WHERE e.staff_id=s.id AND e.pay_id=0)) ORDER BY s.pro_id=0,s.id").map(({ id }) => { const s = staffAt(id);
        return { ...s, photo: s.pro_id ? photo('pro', s.pro_id) : 0, owed: owed(s, month), entries: db.all('SELECT * FROM staff_entries WHERE staff_id=? AND pay_id=0 AND day<=? ORDER BY day DESC,id DESC', id, monthEnd(month)), pays: db.all('SELECT * FROM staff_pays WHERE staff_id=? ORDER BY id DESC LIMIT 12', id), paid: db.get('SELECT COALESCE(SUM(total_cents),0) n FROM staff_pays WHERE staff_id=? AND month=?', id, month).n }; }) };
    }],
    'POST /api/admin/staff': ['admin', c => ({ id: Number(db.run('INSERT INTO staff(name,role,salary_cents) VALUES(?,?,?)', text(c.body.name, 'nome', 80, 2), text(c.body.role, 'função', 40, 2), int(c.body.salary, 'salário', 0, 1e9)).lastInsertRowid) })],
    // O nome do barbeiro vem de Ajustes.
    'PUT /api/admin/staff/:id': ['admin', c => { const s = staffAt(c.id); return changed(db.run('UPDATE staff SET name=?,role=?,salary_cents=? WHERE id=?', s.pro_id ? s.name : text(c.body.name, 'nome', 80, 2), text(c.body.role, 'função', 40, 2), int(c.body.salary, 'salário', 0, 1e9), c.id), 'Funcionário não encontrado.'); }],
    'DELETE /api/admin/staff/:id': ['admin', c => {
      const s = staffAt(c.id); if (s.pro_id) throw new Fail(409, 'Barbeiros são removidos em Ajustes.');
      if (db.get('SELECT 1 FROM staff_entries WHERE staff_id=? AND pay_id=0', c.id)) throw new Fail(409, 'Acerte ou apague os lançamentos em aberto antes de remover.');
      return changed(db.run('UPDATE staff SET active=0 WHERE id=? AND active=1', c.id), 'Funcionário já removido.');
    }],
    'POST /api/admin/staff/:id/entry': ['admin', c => {
      const b = c.body, s = staffAt(c.id), kind = ['vale', 'bonus', 'desconto'].includes(b.kind) ? b.kind : bad('Escolha o tipo.'), method = kind === 'vale' ? payBy(b.method) || bad('Escolha a forma de pagamento.') : '';
      return { id: Number(db.run('INSERT INTO staff_entries(staff_id,kind,cents,day,method,note,created) VALUES(?,?,?,?,?,?,?)', s.id, kind, int(b.cents, 'valor', 1, 1e9), today(), method, b.note ? text(b.note, 'observação', 120) : '', now()).lastInsertRowid) };
    }],
    'DELETE /api/admin/entries/:id': ['admin', c => changed(db.run('DELETE FROM staff_entries WHERE id=? AND pay_id=0', c.id), 'Este lançamento já foi acertado. Desfaça o pagamento antes.')],
    'POST /api/admin/staff/:id/pay': ['admin', c => {
      const month = monthOf(c.body.month), method = payBy(c.body.method) || bad('Escolha a forma de pagamento.'); if (month > today().slice(0, 7)) bad('Escolha um mês até o atual.');
      return db.tx(() => {
        const s = staffAt(c.id), o = owed(s, month), end = monthEnd(month); if (!(o.salary || o.commission || o.bonus || o.discount || o.advance)) throw new Fail(409, 'Não há nada a pagar neste mês.');
        if (o.total < 0 && !(o.salary || o.commission || o.bonus)) throw new Fail(409, 'Ainda não há salário ou comissão para descontar os vales.');
        if (o.total !== c.body.amount) throw new Fail(409, 'O valor mudou. Confira de novo antes de registrar.');
        const id = Number(db.run('INSERT INTO staff_pays(staff_id,month,day,salary_cents,commission_cents,bonus_cents,discount_cents,advance_cents,total_cents,method,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)', s.id, month, today(), o.salary, o.commission, o.bonus, o.discount, o.advance, Math.max(0, o.total), method, now()).lastInsertRowid);
        db.run('UPDATE staff_entries SET pay_id=? WHERE staff_id=? AND pay_id=0 AND day<=?', id, s.id, end);
        if (o.total < 0) db.run("INSERT INTO staff_entries(staff_id,kind,cents,day,method,note,from_pay,created) VALUES(?,'desconto',?,?,'','Resto do acerto anterior',?,?)", s.id, -o.total, nextMonth(month) + '-01', id, now());
        if (o.n) { const from = db.get("SELECT MIN(day) d FROM appointments WHERE status='done' AND payout=0 AND pro_id=? AND day<=?", s.pro_id, end).d;
          const p = Number(db.run('INSERT INTO payouts(pro_id,from_day,to_day,n,base_cents,percent,amount_cents,day,method,pay_id,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)', s.pro_id, from, end, o.n, o.base, o.percent, o.commission, today(), method, id, now()).lastInsertRowid);
          db.run("UPDATE appointments SET payout=? WHERE status='done' AND payout=0 AND pro_id=? AND day<=?", p, s.pro_id, end); }
        return { id, total: Math.max(0, o.total) };
      });
    }],
    'DELETE /api/admin/wages/:id': ['admin', c => db.tx(() => {
      if (db.get('SELECT 1 FROM staff_entries WHERE from_pay=? AND pay_id>0', c.id)) throw new Fail(409, 'O resto deste acerto já entrou em outro pagamento. Desfaça o outro antes.');
      if (c.id) db.run('DELETE FROM staff_entries WHERE from_pay=?', c.id);
      db.run('UPDATE staff_entries SET pay_id=0 WHERE pay_id=?', c.id); db.run('UPDATE appointments SET payout=0 WHERE payout IN(SELECT id FROM payouts WHERE pay_id=?)', c.id); db.run('DELETE FROM payouts WHERE pay_id=?', c.id);
      return changed(db.run('DELETE FROM staff_pays WHERE id=?', c.id), 'Este pagamento já foi desfeito.');
    })],
    'DELETE /api/admin/payouts/:id': ['admin', c => db.tx(() => { if (db.get('SELECT 1 FROM payouts WHERE id=? AND pay_id>0', c.id)) throw new Fail(409, 'Esta comissão foi paga junto com o salário. Desfaça em Funcionários.'); db.run('UPDATE appointments SET payout=0 WHERE payout=?', c.id); return changed(db.run('DELETE FROM payouts WHERE id=?', c.id), 'Este pagamento já foi desfeito.'); })],
    // O dono marca quando o cliente confirma por telefone.
    'POST /api/admin/confirm/:id': ['staff', c => (own(c, db.get('SELECT pro_id p FROM appointments WHERE id=?', c.id)?.p), changed)(db.run("UPDATE appointments SET confirmed=1 WHERE id=? AND status='booked'", c.id), 'Este agendamento não está mais marcado.')],
    'POST /api/appointments/:id/cancel': ['client', c => {
      const a = ahead(mine(c));
      return changed(db.run("UPDATE appointments SET status='cancelled' WHERE id=? AND status='booked'", a.id), 'Este agendamento não pode mais ser cancelado.');
    }],
    // Tira um serviço e mantém os outros no mesmo início. O tempo que sobra no fim volta a ficar livre.
    'POST /api/appointments/:id/remove': ['client', c => db.tx(() => {
      const a = ahead(mine(c)), item = int(c.body.item, 'serviço', 1, 1e9); if (a.status !== 'booked') throw new Fail(409, 'Este agendamento não está mais marcado.');
      if (db.get('SELECT COUNT(*) n FROM appointment_items WHERE appointment_id=?', a.id).n < 2) throw new Fail(409, 'Este é o único serviço. Cancele o horário inteiro.');
      changed(db.run('DELETE FROM appointment_items WHERE id=? AND appointment_id=?', item, a.id), 'Este serviço já foi retirado.');
      db.run('UPDATE appointments SET end_min=start_min+(SELECT SUM(minutes) FROM appointment_items WHERE appointment_id=?) WHERE id=?', a.id, a.id);
      return { ok: true };
    })],
    'GET /api/appointments/:id/ics': ['client', c => {
      const a = withItems([mine(c)])[0];
      if (a.status !== 'booked') throw new Fail(409, 'Este agendamento não está mais ativo.');
      const t = ms => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, ''), e = s => s.replace(/[\\;,]/g, '\\$&').replace(/[\r\n]+/g, ' ');
      const pro = db.get('SELECT name FROM pros WHERE id=?', a.pro_id).name;
      c.res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      c.res.setHeader('Content-Disposition', 'attachment; filename="agendamento.ics"');
      return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RN for men//PT-BR', 'BEGIN:VEVENT', `UID:${a.id}@cadeira-livre`, `DTSTAMP:${t(now())}`,
        `DTSTART:${t(toUtc(a.day, a.start_min))}`, `DTEND:${t(toUtc(a.day, a.end_min))}`, `SUMMARY:Barbearia com ${e(pro)}`, `DESCRIPTION:${e(a.items.map(i => i.name).join(' + '))}`,
        ...JSON.parse(a.reminders || c.user.reminders).map(m => m % 60 ? `-PT${m}M` : `-PT${m / 60}H`).flatMap(t => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Seu horário na barbearia', 'TRIGGER:' + t, 'END:VALARM']), 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
    }],
    'POST /api/plans/:id/request': ['client', c => {
      const p = db.get('SELECT * FROM plans WHERE id=? AND active=1 AND EXISTS(SELECT 1 FROM plan_cover k JOIN services s ON s.id=k.service_id WHERE k.plan_id=plans.id AND s.active=1)', c.id) || bad('Este plano não está mais à venda.');
      if (db.get("SELECT 1 FROM purchases WHERE user_id=? AND plan_id=? AND status='pending'", c.user.id, p.id)) throw new Fail(409, 'Você já pediu este plano. Pague na barbearia para ativar.');
      const buy = Number(db.run('INSERT INTO purchases(user_id,plan_id,name,kind,service_id,credits,price_cents,days,created) VALUES(?,?,?,?,?,?,?,?,?)', c.user.id, p.id, p.name, p.kind, p.service_id, p.credits, p.price_cents, p.days, now()).lastInsertRowid); db.run('INSERT INTO purchase_services SELECT ?,service_id FROM plan_cover WHERE plan_id=?', buy, p.id);
      return { ok: true };
    }],
    'POST /api/rewards/:id/redeem': ['client', c => db.tx(() => {
      const r = db.get('SELECT * FROM rewards WHERE id=? AND active=1', c.id) || bad('Este prêmio não está mais disponível.');
      const id = Number(db.run('INSERT INTO redemptions(user_id,reward_id,name,cost,created) VALUES(?,?,?,?,?)', c.user.id, r.id, r.name, r.cost, now()).lastInsertRowid);
      db.run('INSERT INTO points_ledger(user_id,delta,reason,redemption_id,created) VALUES(?,?,?,?,?)', c.user.id, -r.cost, 'Troca: ' + r.name, id, now());
      return { ok: true };
    })],

    'GET /api/admin/day': ['staff', c => {
      const me = c.user.pro_id, only = l => me ? l.filter(x => (x.pro_id ?? x.id) === me) : l;
      const day = c.q.get('day') || today(); if (!validDay(day)) bad('Data inválida.');
      return { day, today: today(), pros: only(prosWithPhoto()),
        appointments: withItems(only(db.all("SELECT a.*,p.name pro,u.name client,u.phone,u.note,u.birthday,(SELECT v FROM user_photos f WHERE f.user_id=u.id) photo,(SELECT COUNT(*) FROM cut_photos x JOIN appointments y ON y.id=x.appointment_id WHERE y.user_id=u.id) cut_count FROM appointments a JOIN pros p ON p.id=a.pro_id JOIN users u ON u.id=a.user_id WHERE day=? AND status<>'cancelled' ORDER BY start_min,p.name", day))).map(a => ({ ...a, begins: toUtc(a.day, a.start_min) })),
        blocks: only(db.all('SELECT b.*,p.name pro FROM blocks b JOIN pros p ON p.id=b.pro_id WHERE day=? ORDER BY start_min', day)) };
    }],
    // Recebido é o que entrou no caixa: atendimentos concluídos e planos pagos no dia da ativação.
    'GET /api/admin/earnings': ['admin', c => {
      const { day, period, from, to } = span(c);
      const days = {}; for (let d = from; d <= to; d = addDays(d, 1)) days[d] = { day: d, visits: 0, plans: 0, sales: 0, count: 0 };
      for (const r of db.all('SELECT day,SUM(total_cents) cents FROM sales WHERE day BETWEEN ? AND ? GROUP BY day', from, to)) days[r.day].sales = r.cents;
      for (const r of db.all("SELECT day,SUM(paid_cents) cents,COUNT(*) n FROM appointments WHERE status='done' AND day BETWEEN ? AND ? GROUP BY day", from, to)) { days[r.day].visits = r.cents; days[r.day].count = r.n; }
      const plans = db.all("SELECT name,starts,price_cents FROM purchases WHERE status='active' AND starts BETWEEN ? AND ? ORDER BY starts", from, to); for (const p of plans) days[p.starts].plans += p.price_cents;
      const open = (a, b) => db.get("SELECT COUNT(DISTINCT a.id) n,COALESCE(SUM(i.price_cents),0) cents,MIN(a.day) first FROM appointments a JOIN appointment_items i ON i.appointment_id=a.id WHERE a.status='booked' AND a.day BETWEEN ? AND ?", a, b);
      return { period, day, from, to, today: today(), days: Object.values(days), planCount: plans.length, saleCount: db.get('SELECT COALESCE(SUM(qty),0) n FROM sales WHERE day BETWEEN ? AND ?', from, to).n,
        expected: open(from > today() ? from : today(), to), late: open(from, to < today() ? to : addDays(today(), -1)),
        pros: db.all("SELECT p.id,p.name,(SELECT v FROM photos f WHERE f.kind='pro' AND f.ref=p.id) photo,COUNT(*) n,SUM(a.paid_cents) cents FROM appointments a JOIN pros p ON p.id=a.pro_id WHERE a.status='done' AND a.day BETWEEN ? AND ? GROUP BY p.id ORDER BY cents DESC,p.name", from, to) };
    }],
    'GET /api/admin/client/:id': ['staff', c => {
      const u = db.get("SELECT id,name,phone,note,walkin,blocked,miss_from,no_promo,(SELECT v FROM user_photos f WHERE f.user_id=users.id) photo FROM users WHERE id=? AND role='client'", c.id); if (!u) throw new Fail(404, 'Cliente não encontrado.');
      u.barred = barred(u); u.missed = db.get("SELECT COUNT(*) n FROM appointments WHERE user_id=? AND status='noshow'", u.id).n; delete u.blocked; delete u.miss_from;
      const cuts = withItems(db.all("SELECT a.id,a.pro_id,a.day,a.start_min,a.status,a.cut_note,p.name pro FROM appointments a JOIN pros p ON p.id=a.pro_id WHERE a.user_id=? AND a.day<=? AND a.status IN('booked','done') ORDER BY a.day DESC,a.start_min DESC LIMIT 60", u.id, today()));
      for (const a of cuts) a.cuts = cutsOf(a.id);
      return { client: u, cuts };
    }],
    'POST /api/admin/cut/:id': ['staff', c => {
      const a = cutOf(c); if (cutsOf(a.id).length >= 6) throw new Fail(409, 'Cada atendimento guarda até 6 fotos.');
      db.run('INSERT INTO cut_photos(appointment_id,bytes,created) VALUES(?,?,?)', a.id, jpeg(c.body.data), now()); return { ok: true };
    }, 2e6],
    'PUT /api/admin/cut/:id': ['staff', c => { const a = cutOf(c), note = typeof c.body.note === 'string' ? c.body.note.trim() : ''; if (note.length > 400) bad('A anotação pode ter até 400 letras.'); db.run('UPDATE appointments SET cut_note=? WHERE id=?', note, a.id); return { ok: true }; }],
    'GET /api/cut-photo/:id': ['any', c => sendJpeg(c, cutPhoto(c))],
    'DELETE /api/cut-photo/:id': ['any', c => { const p = cutPhoto(c); own(c, p.pro_id); db.run('DELETE FROM cut_photos WHERE id=?', p.id); return { ok: true }; }],
    'POST /api/admin/appointments/:id/:action': ['staff', c => {
      const to = { complete: 'done', noshow: 'noshow', cancel: 'cancelled' }[c.action]; if (!to) throw new Fail(404, 'Ação desconhecida.');
      return db.tx(() => {
        const a = db.get('SELECT * FROM appointments WHERE id=?', c.id); if (!a) throw new Fail(404, 'Agendamento não encontrado.'); own(c, a.pro_id);
        if (to !== 'cancelled' && a.day > today()) throw new Fail(409, 'Este atendimento ainda não aconteceu.');
        if (to === 'noshow' && toUtc(a.day, a.start_min) > now()) throw new Fail(409, 'Este horário ainda não começou.');
        changed(db.run("UPDATE appointments SET status=? WHERE id=? AND status='booked'", to, a.id), 'Este atendimento já foi encerrado.');
        if (to !== 'done') return { ok: true };
        let paid = 0, points = 0;
        for (const i of db.all('SELECT * FROM appointment_items WHERE appointment_id=?', a.id)) {
          const cover = db.get(`SELECT id FROM purchases p WHERE user_id=? AND EXISTS(SELECT 1 FROM purchase_cover k WHERE k.purchase_id=p.id AND k.service_id=?) AND status='active' AND starts<=? AND expires>=?
            AND credits>(SELECT COUNT(*) FROM appointment_items x WHERE x.covered_by=p.id) ORDER BY expires,id LIMIT 1`, a.user_id, i.service_id, a.day, a.day);
          if (cover) db.run('UPDATE appointment_items SET covered_by=? WHERE id=?', cover.id, i.id); else paid += i.price_cents;
          points += i.points;
        }
        db.run('UPDATE appointments SET paid_cents=?,method=? WHERE id=?', paid, paid ? payBy(c.body.method) : '', a.id);
        if (points) db.run('INSERT INTO points_ledger(user_id,delta,reason,appointment_id,created) VALUES(?,?,?,?,?)', a.user_id, points, 'Atendimento', a.id, now());
        return { paid_cents: paid, points };
      });
    }],
    'GET /api/admin/counter': ['admin', () => ({
      purchases: db.all("SELECT p.*,u.name client,u.phone FROM purchases p JOIN users u ON u.id=p.user_id WHERE p.status='pending' ORDER BY p.id"),
      redemptions: db.all('SELECT r.*,u.name client,u.phone FROM redemptions r JOIN users u ON u.id=r.user_id WHERE delivered=0 ORDER BY r.id') })],
    'POST /api/admin/purchases/:id/:action': ['admin', c => {
      if (c.action === 'cancel') return changed(db.run("UPDATE purchases SET status='cancelled' WHERE id=? AND status='pending'", c.id), 'Este pedido já foi tratado.');
      if (c.action !== 'confirm') throw new Fail(404, 'Ação desconhecida.');
      const p = db.get('SELECT days FROM purchases WHERE id=?', c.id); if (!p) throw new Fail(404, 'Pedido não encontrado.');
      return changed(db.run("UPDATE purchases SET status='active',method=?,starts=?,expires=? WHERE id=? AND status='pending'", payBy(c.body.method), today(), addDays(today(), p.days - 1), c.id), 'Este pedido já foi tratado.');
    }],
    'POST /api/admin/redemptions/:id/deliver': ['admin', c => changed(db.run('UPDATE redemptions SET delivered=1 WHERE id=? AND delivered=0', c.id), 'Este prêmio já foi entregue.')],
    'GET /api/admin/setup': ['admin', () => ({
      shop: shop(), services: withPros(db.all('SELECT * FROM services WHERE active=1 ORDER BY name')), pros: prosWithPhoto().map(p => ({ ...p, login: db.get('SELECT email FROM users WHERE pro_id=?', p.id)?.email || null })), products: db.all('SELECT * FROM products WHERE active=1 ORDER BY name'), hours: db.all('SELECT * FROM hours'),
      plans: plansNow('name'), team: teamNames(), rewards: db.all('SELECT * FROM rewards WHERE active=1 ORDER BY cost'),
      blocks: db.all('SELECT b.*,p.name pro FROM blocks b JOIN pros p ON p.id=b.pro_id WHERE day>=? ORDER BY day,start_min', today()) })],
    'GET /api/photo/:kind/:id': ['any', c => {
      const p = db.get('SELECT bytes FROM photos WHERE kind=? AND ref=?', c.kind, c.id); if (!p) throw new Fail(404, 'Foto não encontrada.');
      c.res.setHeader('Content-Type', 'image/jpeg'); c.res.setHeader('Cache-Control', 'private, max-age=86400');
      return Buffer.from(p.bytes);
    }],
    // O navegador do dono já envia a foto reduzida, em JPEG.
    'PUT /api/admin/photo/:kind/:id': ['admin', c => {
      const ref = photoRef(c), b = Buffer.from(typeof c.body.data === 'string' ? c.body.data : '', 'base64');
      if (b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) bad('Envie uma foto em JPEG.');
      db.run('INSERT INTO photos VALUES(?,?,?,?) ON CONFLICT(kind,ref) DO UPDATE SET bytes=excluded.bytes,v=excluded.v', ...ref, b, now());
      return { ok: true };
    }, 2e6],
    'DELETE /api/admin/photo/:kind/:id': ['admin', c => { db.run('DELETE FROM photos WHERE kind=? AND ref=?', ...photoRef(c)); return { ok: true }; }],
    'PUT /api/admin/shop': ['admin', c => {
      const b = c.body, wa = String(b.whatsapp || '').replace(/\D/g, ''), ig = String(b.instagram || '').trim().replace(/^@/, '');
      if (wa && (wa.length < 10 || wa.length > 13)) bad('Informe o WhatsApp com DDD.');
      if (ig && !/^[A-Za-z0-9._]{1,30}$/.test(ig)) bad('No Instagram, informe só o nome do perfil.');
      const v = { name: text(b.name, 'nome'), address: text(b.address, 'endereço', 200), phone: text(b.phone, 'telefone', 30), about: text(b.about ?? '', 'sobre', 600, 0),
        amenities: JSON.stringify(subset(b.amenities ?? [], ['wifi', 'ar', 'cafe', 'estacionamento', 'acessivel', 'criancas'], 'as comodidades')),
        payments: JSON.stringify(subset(b.payments ?? [], ['pix', 'dinheiro', 'credito', 'debito'], 'as formas de pagamento')), whatsapp: wa, instagram: ig };
      const k = Object.keys(v);
      db.run(`INSERT INTO shop(id,${k}) VALUES(1,${k.map(() => '?')}) ON CONFLICT(id) DO UPDATE SET ${k.map(x => `${x}=excluded.${x}`)}`, ...Object.values(v));
      return { ok: true };
    }],
    // O dono cria ou troca o acesso de cada barbeiro.
    'POST /api/admin/pros/:id/access': ['admin', async c => {
      const p = db.get('SELECT id,name FROM pros WHERE id=? AND active=1', c.id); if (!p) throw new Fail(404, 'Profissional não encontrado.');
      const email = isEmail(c.body.email), pass = await hashPassword(password(c.body.password));
      return db.tx(() => {
        if (db.get('SELECT 1 FROM users WHERE email=? AND pro_id<>?', email, p.id)) throw new Fail(409, 'Este e-mail já tem conta. Use outro.');
        dropAccess(p.id); db.run("INSERT INTO users(name,phone,email,pass,role,pro_id,created) VALUES(?,'',?,?,'admin',?,?)", p.name, email, pass, p.id, now()); return { ok: true };
      });
    }],
    'DELETE /api/admin/pros/:id/access': ['admin', c => { db.tx(() => dropAccess(c.id)); return { ok: true }; }],
    'GET /api/admin/pros/:id/hours': ['staff', c => {
      own(c, c.id); const p = prosWithPhoto().find(x => x.id === c.id); if (!p) throw new Fail(404, 'Profissional não encontrado.');
      return { pro: p, today: today(), hours: db.all('SELECT * FROM hours WHERE pro_id=?', p.id).map(h => ({ ...h, times: h.times ? JSON.parse(h.times) : null })),
        blocks: db.all('SELECT * FROM blocks WHERE pro_id=? AND day>=? ORDER BY day,start_min', p.id, today()) };
    }],
    'PUT /api/admin/pros/:id/hours': ['staff', c => {
      own(c, c.id);
      if (!Array.isArray(c.body.hours) || c.body.hours.length > 7) bad('Confira os horários.');
      if (!db.get('SELECT 1 FROM pros WHERE id=?', c.id)) throw new Fail(404, 'Profissional não encontrado.');
      const rows = c.body.hours.map(h => { if (!h || typeof h !== 'object') bad('Confira os horários.');
        const d = int(h.weekday, 'dia', 0, 6), s = int(h.start, 'abertura', 0, 1439), e = int(h.end, 'fechamento', 1, 1440);
        const has = h.breakStart != null || h.breakEnd != null;
        const bs = has ? int(h.breakStart, 'pausa', 0, 1439) : null, be = has ? int(h.breakEnd, 'pausa', 1, 1440) : null;
        if (s >= e || (has && (bs < s || be > e || bs >= be))) bad('A pausa precisa ficar dentro do expediente, e o fim depois do início.');
        const step = h.step === undefined ? 15 : STEPS.includes(h.step) ? h.step : bad('Confira o intervalo.');
        const times = h.times == null ? '' : Array.isArray(h.times) && h.times.length <= 300 ? JSON.stringify([...new Set(h.times.map(t => int(t, 'horário', s, e - 1)))].sort((x, y) => x - y)) : bad('Confira a lista de horários.');
        return [d, s, e, bs, be, step, times];
      });
      if (new Set(rows.map(r => r[0])).size !== rows.length) bad('Há um dia repetido.');
      db.tx(() => { db.run('DELETE FROM hours WHERE pro_id=?', c.id); for (const r of rows) db.run('INSERT INTO hours(pro_id,weekday,start_min,end_min,break_start,break_end,step,times) VALUES(?,?,?,?,?,?,?,?)', c.id, ...r); });
      // Quem já estava marcado continua marcado. O número avisa quem mexeu no expediente.
      const outside = db.all("SELECT day,start_min s,end_min e FROM appointments WHERE pro_id=? AND status='booked' AND day>=?", c.id, today()).filter(a => { const r = rows.find(x => x[0] === weekday(a.day)); return !r || a.s < r[1] || a.e > r[2] || (r[3] !== null && a.s < r[4] && a.e > r[3]); }).length;
      return { ok: true, outside };
    }],
    'POST /api/admin/blocks': ['staff', c => {
      const b = c.body, pro = int(b.pro, 'profissional', 1, 1e9), s = int(b.start, 'início', 0, 1439), e = int(b.end, 'fim', 1, 1440);
      if (!validDay(b.day) || b.day < today()) bad('Escolha uma data de hoje em diante.'); if (s >= e) bad('O fim precisa ser depois do início.');
      own(c, pro); const reason = b.reason ? text(b.reason, 'motivo') : '';
      return db.tx(() => {
        if (!db.get('SELECT 1 FROM pros WHERE id=? AND active=1', pro)) bad('Escolha o profissional.');
        const n = db.get("SELECT COUNT(*) n FROM appointments WHERE pro_id=? AND day=? AND status='booked' AND start_min<? AND end_min>?", pro, b.day, e, s).n;
        if (n) throw new Fail(409, `Há ${n} cliente(s) marcado(s) nesse período. Cancele antes de bloquear.`);
        db.run('INSERT INTO blocks(pro_id,day,start_min,end_min,reason) VALUES(?,?,?,?,?)', pro, b.day, s, e, reason);
        return { ok: true };
      });
    }],
    'DELETE /api/admin/blocks/:id': ['staff', c => { own(c, db.get('SELECT pro_id p FROM blocks WHERE id=?', c.id)?.p); db.run('DELETE FROM blocks WHERE id=?', c.id); return { ok: true }; }],
    'POST /api/admin/:kind': ['admin', c => {
      const make = Object.hasOwn(catalog, c.kind) && catalog[c.kind]; if (!make) throw new Fail(404, 'Página não encontrada.');
      const v = make(c.body), k = Object.keys(v);
      return db.tx(() => {
        const id = Number(db.run(`INSERT INTO ${c.kind}(${k}) VALUES(${k.map(() => '?')})`, ...Object.values(v)).lastInsertRowid);
        if (c.kind === 'services') linkPros(id, c.body.pros);
        if (c.kind === 'plans') link('plan', id, c.body.services === undefined ? [] : chosen(c.body.services));
        return { id };
      });
    }],
    'PUT /api/admin/:kind/:id': ['admin', c => {
      const make = Object.hasOwn(catalog, c.kind) && catalog[c.kind]; if (!make) throw new Fail(404, 'Página não encontrada.');
      const v = make(c.body), k = Object.keys(v);
      return db.tx(() => {
        const r = changed(db.run(`UPDATE ${c.kind} SET ${k.map(x => x + '=?')} WHERE id=?`, ...Object.values(v), c.id), 'Item não encontrado.');
        if (c.kind === 'services') linkPros(c.id, c.body.pros);
        if (c.kind === 'plans') link('plan', c.id, c.body.services === undefined ? [] : chosen(c.body.services));
        if (c.kind === 'pros') db.run('UPDATE users SET name=? WHERE pro_id=?', v.name, c.id);
        return r;
      });
    }],
    'DELETE /api/admin/:kind/:id': ['admin', c => {
      if (!Object.hasOwn(catalog, c.kind)) throw new Fail(404, 'Página não encontrada.');
      if (c.kind === 'pros' && db.get("SELECT 1 FROM appointments WHERE pro_id=? AND status='booked'", c.id)) throw new Fail(409, 'Este profissional ainda tem horários em aberto. Conclua, marque falta ou cancele antes, inclusive nos dias passados.');
      if (c.kind === 'pros') db.tx(() => dropAccess(c.id));
      return changed(db.run(`UPDATE ${c.kind} SET active=0 WHERE id=?`, c.id), 'Item não encontrado.');
    }],
  };
  // Atalho de entrada só no modo demonstração, que atende apenas este computador.
  if (demo) R['POST /api/demo-login'] = [null, async c => {
    if (c.body.role === 'barber') {
      const find = () => db.get('SELECT * FROM users WHERE pro_id>0 ORDER BY id LIMIT 1'), p = !find() && db.get("SELECT id,name FROM pros WHERE active=1 ORDER BY EXISTS(SELECT 1 FROM staff s WHERE s.pro_id=pros.id AND s.role LIKE 'Dono%'),name<>'Marlon',id LIMIT 1");
      if (p) { const pass = await hashPassword(newToken()); if (!find()) db.run("INSERT INTO users(name,phone,email,pass,role,pro_id,created) VALUES(?,'',?,?,'admin',?,?)", p.name, `barbeiro-${p.id}@exemplo.test`, pass, p.id, now()); }
      return login(c, find() || bad('Cadastre um profissional antes.'));
    }
    return login(c, db.get('SELECT * FROM users WHERE role=? AND pro_id=0 ORDER BY id LIMIT 1', c.body.role === 'admin' ? 'admin' : 'client'));
  }];

  const routes = Object.entries(R).map(([k, [role, fn, max = 65536]]) => {
    const [method, path] = k.split(' ');
    return { method, role, fn, max, re: new RegExp('^' + path.replace(/:id/g, '(?<id>\\d{1,15})').replace(/:(action|kind)/g, '(?<$1>[a-z]+)') + '$') };
  });

  async function readBody(req, max) {
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw new Fail(415, 'Formato não aceito.');
    let size = 0; const parts = [];
    for await (const p of req) { if ((size += p.length) > max) throw new Fail(413, 'Pedido grande demais.'); parts.push(p); }
    try { const v = JSON.parse(Buffer.concat(parts).toString() || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch {}
    return bad('Pedido inválido.');
  }

  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const json = (s, o) => { res.statusCode = s; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(o)); };
    try {
      const url = new URL('http://x' + (req.url.startsWith('/') ? req.url : '/'));
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new Fail(405, 'Método não aceito.');
        let rel; try { rel = decodeURIComponent(url.pathname); } catch { return bad('Endereço inválido.'); }
        const file = normalize(join(PUBLIC, rel === '/' ? 'index.html' : rel));
        if (!file.startsWith(PUBLIC + sep) || !TYPES[extname(file)]) throw new Fail(404, 'Página não encontrada.');
        const data = await readFile(file).catch(() => { throw new Fail(404, 'Página não encontrada.'); });
        res.setHeader('Content-Type', TYPES[extname(file)]); res.setHeader('Cache-Control', 'no-cache');
        return res.end(data);
      }
      if (live && req.method === 'GET' && url.pathname === '/api/live') return live.join(req, res);
      let m; const route = routes.find(r => r.method === req.method && (m = r.re.exec(url.pathname)));
      if (!route) throw new Fail(404, 'Página não encontrada.');
      const token = /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
      const user = token ? db.get('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>?', sha(token), now()) : null;
      if (route.role && !user) throw new Fail(401, 'Entre na sua conta para continuar.');
      if (route.role && route.role !== 'any' && (user.role !== (route.role === 'staff' ? 'admin' : route.role) || (route.role === 'admin' && user.pro_id))) throw new Fail(403, 'Sua conta não tem acesso a esta área.');
      const g = m.groups || {};
      const c = { res, user, token, q: url.searchParams, ip: (process.env.PROXY === '1' && req.headers['x-forwarded-for']?.split(',').pop().trim()) || req.socket.remoteAddress, id: Number(g.id), action: g.action, kind: g.kind, body: req.method === 'GET' ? {} : await readBody(req, route.max) };
      const out = await route.fn(c);
      if (typeof out === 'string' || Buffer.isBuffer(out)) return res.end(out);
      json(200, out);
      if (live && req.method !== 'GET') live.dataChanged();
    } catch (e) {
      if (e instanceof Fail) return json(e.status, { error: e.message });
      if (/slot_taken/.test(e.message)) return json(409, { error: 'Este horário acabou de ser ocupado. Escolha outro.' });
      if (/not_enough_points/.test(e.message)) return json(409, { error: 'Você ainda não tem pontos suficientes.' });
      if (/UNIQUE constraint/.test(e.message)) return json(409, { error: 'Este registro já existe.' });
      console.error(e); json(500, { error: 'Algo falhou no servidor. Tente de novo.' });
    }
  });
}

// Dados fictícios do modo demonstração. As senhas são aleatórias: a entrada é pelos botões da tela.

function seedCatalog(db) {
  const s = (...v) => Number(db.run('INSERT INTO services(name,minutes,price_cents,points) VALUES(?,?,?,?)', ...v).lastInsertRowid);
  const corte = s('Corte', 40, 5000, 50), barba = s('Barba', 30, 3500, 35);
  s('Sobrancelha', 15, 1500, 15); s('Pezinho', 15, 2000, 20);
  const pros = ['Davi', 'Marlon', 'Otávio'].map(n => Number(db.run('INSERT INTO pros(name) VALUES(?)', n).lastInsertRowid));
  for (const p of pros) for (let d = 1; d <= 6; d++) db.run('INSERT INTO hours(pro_id,weekday,start_min,end_min,break_start,break_end) VALUES(?,?,?,?,?,?)', p, d, 540, d === 6 ? 1020 : 1200, 720, 780);
  const plan = (...v) => db.run('INSERT INTO plans(name,kind,service_id,credits,price_cents,days) VALUES(?,?,?,?,?,?)', ...v);
  plan('Corte da semana', 'subscription', corte, 4, 16000, 30); plan('Cinco barbas', 'package', barba, 5, 15000, 120);
  for (const r of [['Café e água por conta da casa', 60], ['Sobrancelha grátis', 180], ['Corte grátis', 500]]) db.run('INSERT INTO rewards(name,cost) VALUES(?,?)', ...r);
  db.run('INSERT INTO shop(id,name,address,phone,about,amenities,payments) VALUES(1,?,?,?,?,?,?)', 'RN for men', 'Rua de Exemplo, 100, São Paulo', '(11) 0000-0000',
    'Corte e barba com hora marcada.', JSON.stringify(['wifi', 'cafe', 'ar']), JSON.stringify(['pix', 'dinheiro', 'credito', 'debito']));
  for (const p of [['Pomada modeladora', 3900], ['Óleo para barba', 4500]]) db.run('INSERT INTO products(name,price_cents) VALUES(?,?)', ...p);
  return { corte, barba, pros };
}
async function seedDemo(db, now = Date.now()) {
  const pw = () => hashPassword(randomBytes(18).toString('hex'));
  const add = async (n, e, r) => Number(db.run('INSERT INTO users(name,phone,email,pass,role,created) VALUES(?,?,?,?,?,?)', n, '11900000000', e, await pw(), r, now).lastInsertRowid);
  await add('Dono da barbearia', 'dono@exemplo.test', 'admin');
  const u = await add('Caio Exemplo', 'caio@exemplo.test', 'client');
  const { corte, pros } = seedCatalog(db);
  const day = local(now).day;
  for (const back of [47, 26, 9]) {
    let d = addDays(day, -back); if (weekday(d) === 0) d = addDays(d, -1);
    const id = Number(db.run("INSERT INTO appointments(user_id,pro_id,day,start_min,end_min,status,paid_cents,created) VALUES(?,?,?,600,640,'done',5000,?)", u, pros[0], d, now).lastInsertRowid);
    db.run("INSERT INTO appointment_items(appointment_id,service_id,name,minutes,price_cents,points) VALUES(?,?,'Corte',40,5000,50)", id, corte);
    db.run("INSERT INTO points_ledger(user_id,delta,reason,appointment_id,created) VALUES(?,50,'Atendimento',?,?)", u, id, now - back * 864e5);
  }
}
// Movimento fictício para a tela Ganhos. Só acrescenta, e uma única vez.
async function seedSales(db, now = Date.now()) {
  if (db.get("SELECT 1 FROM users WHERE email='bruno@exemplo.test'")) return false;
  const pass = await hashPassword(randomBytes(18).toString('hex')), today = local(now), sv = db.all('SELECT * FROM services WHERE active=1 ORDER BY id'), pros = db.all('SELECT id FROM pros WHERE active=1 ORDER BY id');
  const us = ['Bruno', 'Rafael', 'Diego'].map(n => Number(db.run("INSERT INTO users(name,phone,email,pass,role,created) VALUES(?,'11900000000',?,?,'client',?)", n + ' Exemplo', n.toLowerCase() + '@exemplo.test', pass, now).lastInsertRowid));
  if (!sv.length || !pros.length) return true;
  let r = 7; const dice = n => (r = (r * 1103515245 + 12345) % 2147483648) % 1000 % n;
  for (let back = 40; back >= -4; back--) {
    const day = addDays(today.day, -back), w = weekday(day); if (!w) continue;
    for (let k = back < 0 ? 2 : 2 + dice(3) + (w > 4 ? 3 : 0); k > 0; k--) {
      const s = sv[dice(sv.length)], pro = pros[dice(pros.length)].id, start = [540, 600, 660, 780, 840, 900, 960][dice(7)], end = start + s.minutes, done = back > 0 || (back === 0 && end <= today.min);
      if (db.get("SELECT 1 FROM appointments WHERE pro_id=? AND day=? AND status<>'cancelled' AND start_min<? AND end_min>?", pro, day, end, start) || db.get('SELECT 1 FROM blocks WHERE pro_id=? AND day=? AND start_min<? AND end_min>?', pro, day, end, start) || (back === 0 && !done && start <= today.min)) continue;
      const id = Number(db.run('INSERT INTO appointments(user_id,pro_id,day,start_min,end_min,status,paid_cents,created) VALUES(?,?,?,?,?,?,?,?)', us[dice(3)], pro, day, start, end, done ? 'done' : 'booked', done ? s.price_cents : 0, now).lastInsertRowid);
      db.run('INSERT INTO appointment_items(appointment_id,service_id,name,minutes,price_cents,points) VALUES(?,?,?,?,?,?)', id, s.id, s.name, s.minutes, s.price_cents, s.points);
    }
  }
  const p = db.get('SELECT * FROM plans WHERE active=1 ORDER BY id'), d = addDays(today.day, -4);
  if (p) db.run("INSERT INTO purchases(user_id,plan_id,name,kind,service_id,credits,price_cents,days,created,status,starts,expires) VALUES(?,?,?,?,?,?,?,?,?,'active',?,?)", us[0], p.id, p.name, p.kind, p.service_id, p.credits, p.price_cents, p.days, now, d, addDays(d, p.days - 1));
  return true;
}
// Exemplos da Gestão: formas de pagamento, comissões, vendas e um cliente sem conta. Uma única vez.
async function seedManage(db, now = Date.now()) {
  db.run('CREATE TABLE IF NOT EXISTS demo_marks(name TEXT PRIMARY KEY) STRICT');
  if (db.get("SELECT 1 FROM demo_marks WHERE name='gestao'")) return false;
  const today = local(now).day, m = ['pix', 'dinheiro', 'credito', 'pix', 'debito'], pass = await hashPassword(randomBytes(18).toString('hex'));
  for (const a of db.all("SELECT id FROM appointments WHERE status='done' AND paid_cents>0 AND method=''")) db.run('UPDATE appointments SET method=? WHERE id=?', m[a.id % 5], a.id);
  db.run("UPDATE purchases SET method='pix' WHERE status='active' AND method=''");
  db.all('SELECT id FROM pros WHERE active=1 AND commission=0 ORDER BY id').forEach((p, k) => db.run('UPDATE pros SET commission=? WHERE id=?', [50, 45, 40][k % 3], p.id));
  const products = db.all('SELECT * FROM products WHERE active=1 ORDER BY id');
  if (products.length) for (const back of [13, 10, 8, 6, 5, 3, 1]) { const p = products[back % products.length]; if (weekday(addDays(today, -back))) db.run('INSERT INTO sales(product_id,name,qty,total_cents,method,day,created) VALUES(?,?,1,?,?,?,?)', p.id, p.name, p.price_cents, m[back % 5], addDays(today, -back), now); }
  const s = db.get('SELECT * FROM services WHERE active=1 ORDER BY id'), pro = db.get('SELECT id FROM pros WHERE active=1 ORDER BY id'); let day = addDays(today, -52); if (!weekday(day)) day = addDays(day, -1);
  if (s && pro) { const u = Number(db.run("INSERT INTO users(name,phone,email,pass,walkin,created) VALUES('Sérgio Exemplo','',?,?,1,?)", 'balcao-sergio@conta.invalid', pass, now).lastInsertRowid);
    if (!db.get("SELECT 1 FROM appointments WHERE pro_id=? AND day=? AND status<>'cancelled' AND start_min<? AND end_min>900", pro.id, day, 900 + s.minutes)) { const id = Number(db.run("INSERT INTO appointments(user_id,pro_id,day,start_min,end_min,status,paid_cents,method,created) VALUES(?,?,?,900,?,'done',?,'dinheiro',?)", u, pro.id, day, 900 + s.minutes, s.price_cents, now).lastInsertRowid);
      db.run('INSERT INTO appointment_items(appointment_id,service_id,name,minutes,price_cents,points) VALUES(?,?,?,?,?,?)', id, s.id, s.name, s.minutes, s.price_cents, s.points); } }
  db.run("INSERT INTO demo_marks VALUES('gestao')"); return true;
}
// Exemplos do Financeiro: contas do mês, uma recepcionista e um vale. Uma única vez.
async function seedFinance(db, now = Date.now()) {
  if (db.get("SELECT 1 FROM demo_marks WHERE name='financeiro'")) return false;
  const today = local(now).day, prev = addDays(today.slice(0, 8) + '01', -1).slice(0, 7);
  for (const [name, category, cents, dom] of [['Aluguel', 'aluguel', 120000, 5], ['Luz', 'contas', 24000, 10], ['Internet', 'contas', 10000, 15]]) {
    const b = Number(db.run('INSERT INTO bills(name,category,cents,dom,from_month) VALUES(?,?,?,?,?)', name, category, cents, dom, prev).lastInsertRowid), due = prev + '-' + String(dom).padStart(2, '0');
    db.run("INSERT INTO expenses(bill_id,month,name,category,cents,due,paid_day,method,created) VALUES(?,?,?,?,?,?,?,'pix',?)", b, prev, name, category, cents, due, due, now);
  }
  db.run("INSERT INTO expenses(month,name,category,cents,due,paid_day,method,created) VALUES(?,'Lâminas e pomadas','produtos',18000,?,?,'pix',?)", today.slice(0, 7), today, today, now);
  db.run("INSERT INTO staff(name,role,salary_cents) VALUES('Lívia Exemplo','Recepcionista',90000)");
  const p = db.get('SELECT * FROM pros WHERE active=1 ORDER BY id');
  if (p) { db.run("INSERT INTO staff(pro_id,name,role) SELECT ?,?,'Barbeiro' WHERE NOT EXISTS(SELECT 1 FROM staff WHERE pro_id=?)", p.id, p.name, p.id); db.run("INSERT INTO staff_entries(staff_id,kind,cents,day,method,note,created) SELECT id,'vale',10000,?,'pix','Exemplo',? FROM staff WHERE pro_id=?", today, now, p.id); }
  db.run("INSERT INTO demo_marks VALUES('financeiro')"); return true;
}
// Exemplos da Administração: estoque, uma promoção e a meta do mês. Uma única vez.
async function seedAdmin(db, now = Date.now()) {
  if (db.get("SELECT 1 FROM demo_marks WHERE name='administracao'")) return false;
  const today = local(now).day;
  for (const [name, price] of [['Gel fixador', 2500], ['Cera efeito seco', 4200], ['Shampoo para barba', 3500]]) db.run('INSERT INTO products(name,price_cents) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM products WHERE name=?)', name, price, name);
  db.all('SELECT * FROM products WHERE active=1 AND stock IS NULL ORDER BY id').forEach((p, k) => { const q = [12, 8, 2, 6, 0][k % 5];
    db.run('UPDATE products SET stock=?,min_stock=3,cost_cents=? WHERE id=?', q, Math.round(p.price_cents * .5), p.id); db.run("INSERT INTO stock_moves(product_id,kind,qty,left_qty,note,day,created) VALUES(?,'contagem',?,?,'Exemplo',?,?)", p.id, q, q, today, now); });
  const s = db.get("SELECT id FROM services WHERE active=1 AND name='Barba'");
  if (s) db.run("INSERT INTO promos(title,detail,percent,service_id,from_day,to_day) VALUES('Semana da barba','Desconto na barba para quem marcar pelo app.',20,?,?,?)", s.id, today, addDays(today, 14));
  db.run('UPDATE rules SET goal_cents=800000 WHERE id=1 AND goal_cents=0'); db.run("INSERT INTO demo_marks VALUES('administracao')"); return true;
}

// Exemplo de preço próprio, uma vez só.
async function seedPrices(db) {
  db.run('CREATE TABLE IF NOT EXISTS demo_marks(name TEXT PRIMARY KEY) STRICT');
  if (db.get("SELECT 1 FROM demo_marks WHERE name='precos'")) return false;
  db.run("INSERT OR IGNORE INTO pro_prices SELECT s.id,p.id,6500 FROM services s,pros p WHERE s.name='Corte' AND s.active=1 AND p.name='Davi' AND p.active=1 AND s.price_cents<>6500");
  db.run("INSERT INTO demo_marks VALUES('precos')"); return true;
}

// Dados públicos da barbearia (endereço, telefone e funcionamento). Só troca o que ainda está com o valor de exemplo.
async function seedShop(db) {
  db.run('CREATE TABLE IF NOT EXISTS demo_marks(name TEXT PRIMARY KEY) STRICT');
  // Pix e dinheiro, confirmados pelo dono. Vale também para quem já tinha os dados da loja; não mexe no que foi mudado à mão.
  const pay = () => { if (db.get("SELECT 1 FROM demo_marks WHERE name='pix'")) return false; db.run('UPDATE shop SET payments=? WHERE payments=?', JSON.stringify(['pix', 'dinheiro', 'credito', 'debito']), JSON.stringify(['credito', 'debito'])); db.run("INSERT INTO demo_marks VALUES('pix')"); return true; };
  if (db.get("SELECT 1 FROM demo_marks WHERE name='loja'")) return pay();
  db.run("UPDATE shop SET name='RN for men' WHERE name='Cadeira Livre'");
  db.run("UPDATE shop SET address=?,phone=?,about=?,amenities=?,payments=? WHERE address='Rua de Exemplo, 100, São Paulo'", 'R. Hiran Leite de Abreu, 825, Jardim Vila Carrão, São Paulo, SP, 08340-200', '(11) 95959-7734', 'Corte e barba com hora marcada. Crianças são bem-vindas.', JSON.stringify(['acessivel', 'criancas', 'estacionamento']), JSON.stringify(['credito', 'debito']));
  for (const { id } of db.all('SELECT id FROM pros')) {
    const h = db.all('SELECT * FROM hours WHERE pro_id=? ORDER BY weekday', id);
    if (h.length !== 6 || !h.every((x, i) => x.weekday === i + 1 && x.start_min === 540 && x.end_min === (i === 5 ? 1020 : 1200) && x.break_start === 720 && x.break_end === 780 && x.step === 15 && !x.times)) continue;
    db.run('DELETE FROM hours WHERE pro_id=?', id);
    for (const [d, a, b] of [[0, 480, 840], [2, 600, 1200], [3, 600, 1200], [4, 600, 1200], [5, 600, 1200], [6, 480, 1200]]) db.run('INSERT INTO hours(pro_id,weekday,start_min,end_min) VALUES(?,?,?,?)', id, d, a, b);
  }
  db.run("INSERT INTO demo_marks VALUES('loja')"); pay(); return true;
}

// Serviços, preços e tempos da barbearia, passados pelo desenvolvedor. R Renan, I Ibraim, J Jhonatan. Aplicado uma única vez.
const MENU = `Alisante de barba, equipe|55|20|IJ
Alisante de barba|80|10|RIJ|from
Aparar barba|35|10|RIJ
Barba, plano Renan|0|20|R|plan
Barba completa, Renan|60|20|R|from
Barba completa, equipe|50|20|IJ
Barba completa e pezinho, plano Renan|0|20|R|plan
Barba completa e pezinho, Renan|95|20|R
Barba completa e pigmentação, Renan|120|40|R
Barba completa e sobrancelha, Renan|95|20|R
Barba completa e sobrancelha, Jhonatan|75|40|J
Barba italiana, Renan|70|20|R
Barba italiana, equipe|60|30|IJ
Botox, Ibraim|50|40|I
Botox, Jhonatan|0|20|J|ask
Colocação de prótese, franja|100|20|RIJ
Corte, Renan|65|20|R
Corte, Ibraim|45|40|I
Corte, Jhonatan|50|30|J
Corte, plano Renan|0|20|R|plan
Corte infantil, Renan|75|30|R|from
Corte infantil, Jhonatan|55|30|J
Corte e barba, Renan|125|40|R|from
Corte e barba, Ibraim|80|60|I
Corte e barba, Jhonatan|100|40|J
Corte e barba, plano Renan|0|30|R|plan
Corte, barba e máscara black, Renan|195|40|R
Corte, barba e máscara black, equipe|150|40|IJ
Corte, barba e relaxamento, Renan|215|40|R
Corte, barba e relaxamento, equipe|180|60|IJ
Corte, barba e sobrancelha, Renan|160|40|R
Corte, barba e sobrancelha, equipe|125|40|IJ
Corte, barba e sobrancelha, plano Renan|0|30|R|plan
Corte e botox, Renan|155|40|R
Corte e botox, Ibraim|95|40|I
Corte e botox, Jhonatan|130|40|J|from
Corte e hidratação, Renan|145|30|R|from
Corte e hidratação, equipe|105|40|IJ
Corte, hidratação e sobrancelha, Renan|180|40|R
Corte, hidratação e sobrancelha, equipe|130|40|IJ
Corte e luzes, Renan|170|40|R|from
Corte e luzes, Ibraim|90|60|I
Corte e luzes, Jhonatan|110|60|J
Corte, luzes e sobrancelha, Renan|195|40|R
Corte, luzes e sobrancelha, Jhonatan|135|40|J
Corte e máscara black, equipe|100|40|IJ
Corte, máscara black e sobrancelha, Renan|175|40|R
Corte, máscara black e sobrancelha, equipe|125|40|IJ
Corte e penteado, Renan|95|30|R
Corte e penteado, Jhonatan|85|40|J
Corte, penteado e sobrancelha, equipe|110|40|IJ`;
async function seedMenu(db) {
  if (db.get("SELECT 1 FROM demo_marks WHERE name='servicos'")) return false;
  db.tx(() => {
    const ids = {};
    for (const n of ['Renan', 'Ibraim', 'Jhonatan']) {
      const old = db.get('SELECT id FROM pros WHERE name=? AND active=1', n)?.id, id = ids[n[0]] = old ?? Number(db.run('INSERT INTO pros(name) VALUES(?)', n).lastInsertRowid);
      if (!old) for (const [d, a, b] of [[0, 480, 840], [2, 600, 1200], [3, 600, 1200], [4, 600, 1200], [5, 600, 1200], [6, 480, 1200]]) db.run('INSERT INTO hours(pro_id,weekday,start_min,end_min,step) VALUES(?,?,?,?,20)', id, d, a, b);
    }
    // Os cinco serviços de exemplo saem da lista; o histórico deles continua.
    db.run("UPDATE services SET active=0 WHERE name IN('Corte','Barba','Sobrancelha','Pezinho','Hidratação')");
    for (const l of MENU.split('\n')) {
      const [name, price, min, who, note = ''] = l.split('|');
      const id = Number(db.run('INSERT INTO services(name,minutes,price_cents,points,price_note) VALUES(?,?,?,?,?)', name, +min, price * 100, +price, note).lastInsertRowid);
      if (who.length < 3 || db.get('SELECT COUNT(*) n FROM pros WHERE active=1').n > 3) for (const w of who) db.run('INSERT INTO service_pros VALUES(?,?)', id, ids[w]);
    }
    db.run("INSERT INTO demo_marks VALUES('servicos')");
  });
  return true;
}

// O Renan é o dono e também atende. Os barbeiros de exemplo saem da equipe. Aplicado uma única vez.
async function seedOwner(db) {
  if (db.get("SELECT 1 FROM demo_marks WHERE name='dono'")) return false;
  db.tx(() => {
    const boss = db.get("SELECT id FROM pros WHERE name='Renan' AND active=1")?.id;
    if (boss) {
      db.run("UPDATE users SET name='Renan' WHERE role='admin' AND pro_id=0 AND name='Dono da barbearia'");
      if (!db.get('SELECT 1 FROM staff WHERE pro_id=?', boss)) db.run("INSERT INTO staff(pro_id,name,role) VALUES(?,'Renan','Dono e barbeiro')", boss);
      else db.run("UPDATE staff SET role='Dono e barbeiro' WHERE pro_id=? AND role='Barbeiro'", boss);
      const sample = "SELECT id FROM pros WHERE name IN('Davi','Marlon','Otávio')";
      // Horários fictícios desses barbeiros passam para o Renan, se a agenda dele estiver vazia.
      if (!db.get("SELECT 1 FROM appointments WHERE pro_id=? AND status='booked'", boss)) for (const a of db.all("SELECT id,day,start_min s,end_min e FROM appointments WHERE status='booked' AND pro_id IN(" + sample + ")"))
        if (!db.get("SELECT 1 FROM appointments WHERE pro_id=? AND day=? AND status='booked' AND start_min<? AND end_min>?", boss, a.day, a.e, a.s)) db.run('UPDATE appointments SET pro_id=? WHERE id=?', boss, a.id);
      db.run("UPDATE pros SET active=0 WHERE id IN(" + sample + ") AND id NOT IN(SELECT pro_id FROM users WHERE pro_id>0) AND id NOT IN(SELECT pro_id FROM appointments WHERE status='booked')");
    }
    db.run("INSERT INTO demo_marks VALUES('dono')");
  });
  return true;
}

// A foto do Renan na equipe vai também para o perfil dele, uma única vez, se ele ainda não tiver foto.
async function seedOwnerPhoto(db) {
  if (db.get("SELECT 1 FROM demo_marks WHERE name='foto-dono'")) return false;
  const u = db.get("SELECT id FROM users WHERE role='admin' AND pro_id=0 AND name='Renan'"), f = db.get("SELECT f.bytes,f.v FROM photos f JOIN pros p ON p.id=f.ref WHERE f.kind='pro' AND p.active=1 AND p.name='Renan'");
  if (!u || !f) return false;
  db.run('INSERT OR IGNORE INTO user_photos(user_id,bytes,v) VALUES(?,?,?)', u.id, f.bytes, f.v); db.run("INSERT INTO demo_marks VALUES('foto-dono')"); return true;
}

// Alinha os dados de exemplo à equipe e à tabela atuais: promoção, planos, horários marcados e histórico. Aplicado uma única vez.
async function seedTeam(db, now = Date.now()) {
  if (db.get("SELECT 1 FROM demo_marks WHERE name='equipe-atual'") || !db.get("SELECT 1 FROM demo_marks WHERE name='dono'")) return false;
  const pro = n => db.get('SELECT id FROM pros WHERE name=? AND active=1', n), boss = pro('Renan'); if (!boss) return false;
  const team = ['Renan', 'Ibraim', 'Jhonatan'].filter(pro), idOf = n => (pro(n) || boss).id, sv = n => db.get('SELECT * FROM services WHERE name=? AND active=1', n), t = local(now), redo = new Set();
  const busy = (p, day, s, e, skip) => db.get("SELECT 1 FROM appointments WHERE pro_id=? AND day=? AND status IN('booked','done') AND id<>? AND start_min<? AND end_min>?", p, day, skip, e, s);
  db.tx(() => {
    // 1. Atendimentos, pagamentos e acessos dos barbeiros de exemplo passam para a equipe. O preço do que já foi concluído não muda.
    for (const [name, to] of [['Davi', 'Ibraim'], ['Marlon', 'Jhonatan'], ['Otávio', 'Renan']]) for (const { id: old } of db.all('SELECT id FROM pros WHERE name=?', name)) {
      const id = idOf(to), nick = db.get('SELECT name FROM pros WHERE id=?', id).name;
      for (const a of db.all('SELECT * FROM appointments WHERE pro_id=?', old)) {
        const live = a.status === 'booked' || a.status === 'done', free = [id, ...team.map(idOf)].find(p => !live || !busy(p, a.day, a.start_min, a.end_min, a.id)) ?? id;
        db.run('UPDATE appointments SET pro_id=? WHERE id=?', free, a.id); if (a.status === 'booked') redo.add(a.id);
      }
      db.run('UPDATE payouts SET pro_id=? WHERE pro_id=?', id, old); db.run('UPDATE users SET fav_pro=? WHERE fav_pro=?', id, old);
      for (const u of db.all('SELECT id FROM users WHERE pro_id=?', old)) if (db.get('SELECT 1 FROM users WHERE pro_id=?', id)) { db.run('DELETE FROM sessions WHERE user_id=?', u.id); db.run('DELETE FROM user_photos WHERE user_id=?', u.id); db.run('DELETE FROM users WHERE id=?', u.id); } else db.run('UPDATE users SET pro_id=?,name=? WHERE id=?', id, nick, u.id);
      const from = db.get('SELECT id FROM staff WHERE pro_id=?', old), dest = db.get('SELECT id FROM staff WHERE pro_id=?', id);
      if (from && dest) { db.run('UPDATE staff_entries SET staff_id=? WHERE staff_id=?', dest.id, from.id); db.run('UPDATE staff_pays SET staff_id=? WHERE staff_id=?', dest.id, from.id); db.run('DELETE FROM staff WHERE id=?', from.id); }
      else if (from) db.run('UPDATE staff SET pro_id=?,name=? WHERE id=?', id, nick, from.id);
      db.run('UPDATE pros SET active=0 WHERE id=?', old);
    }
    // Ninguém informou as porcentagens: 40% é só um exemplo e aparece assim na tela.
    for (const n of team) db.run('UPDATE pros SET commission=40,commission_demo=1 WHERE id=? AND commission=0', idOf(n));
    // 2. Promoção, planos e compras de exemplo apontavam para "Corte" e "Barba", que saíram da lista.
    const now2 = { Corte: ['Corte, Renan', 'Corte, Ibraim', 'Corte, Jhonatan', 'Corte, plano Renan'], Barba: ['Barba completa, Renan', 'Barba completa, equipe', 'Barba, plano Renan'] };
    for (const [old, list] of Object.entries(now2)) for (const [table, k] of [['promos', 'promo'], ['plans', 'plan'], ['purchases', 'purchase']]) {
      const ids = list.map(sv).filter(s => s && (k !== 'promo' || s.price_note !== 'plan')).map(s => s.id); if (!ids.length) continue;
      for (const r of db.all('SELECT r.id FROM ' + table + ' r JOIN services s ON s.id=r.service_id WHERE s.active=0 AND s.name=?', old)) {
        db.run('UPDATE ' + table + ' SET service_id=? WHERE id=?', ids[0], r.id); for (const i of ids) db.run('INSERT OR IGNORE INTO ' + k + '_services VALUES(?,?)', r.id, i);
      }
    }
    db.run("UPDATE promos SET to_day=? WHERE title='Semana da barba' AND active=1 AND to_day<?", addDays(t.day, 14), t.day);
    // 3. Horários ainda marcados passam a ter preço e duração da tabela. Se não couber mais no lugar, vão para o próximo horário livre.
    for (const { id } of db.all("SELECT DISTINCT a.id FROM appointments a JOIN appointment_items i ON i.appointment_id=a.id JOIN services s ON s.id=i.service_id WHERE a.status='booked' AND s.active=0")) redo.add(id);
    // Os clientes fictícios ficam divididos entre os três. Quem foi marcado pela pessoa que testa não troca de barbeiro.
    db.all("SELECT a.id FROM appointments a JOIN users u ON u.id=a.user_id WHERE a.status='booked' AND u.email IN('bruno@exemplo.test','rafael@exemplo.test','diego@exemplo.test') ORDER BY a.day,a.start_min").forEach(({ id }, k) => { if (redo.has(id)) db.run('UPDATE appointments SET pro_id=? WHERE id=?', idOf(team[k % team.length]), id); });
    for (const id of redo) {
      const a = db.get('SELECT * FROM appointments WHERE id=?', id), who = db.get('SELECT name FROM pros WHERE id=?', a.pro_id).name;
      for (const i of db.all('SELECT i.*,s.name old FROM appointment_items i JOIN services s ON s.id=i.service_id WHERE i.appointment_id=? AND s.active=0', id)) {
        const s = (i.old === 'Barba' && (sv('Barba completa, ' + who) || sv('Barba completa, equipe'))) || sv('Corte, ' + who); if (!s) continue;
        const own = db.get('SELECT price_cents c FROM pro_prices WHERE service_id=? AND pro_id=?', s.id, a.pro_id)?.c ?? s.price_cents;
        db.run('UPDATE appointment_items SET service_id=?,name=?,minutes=?,price_cents=?,points=? WHERE id=?', s.id, s.name, s.minutes, own, s.points, i.id);
      }
      const mins = db.get('SELECT SUM(minutes) n FROM appointment_items WHERE appointment_id=?', id).n; let at = null;
      if (a.day < t.day) at = [a.day, a.start_min];
      else for (let k = 0; k < 21 && !at; k++) {
        const day = addDays(a.day, k), h = db.get('SELECT * FROM hours WHERE pro_id=? AND weekday=?', a.pro_id, weekday(day)); if (!h) continue;
        const ok = s => s >= h.start_min && s + mins <= h.end_min && (day > t.day || s > t.min) && !(h.break_start !== null && s < h.break_end && s + mins > h.break_start) && !busy(a.pro_id, day, s, s + mins, id) && !db.get('SELECT 1 FROM blocks WHERE pro_id=? AND day=? AND start_min<? AND end_min>?', a.pro_id, day, s + mins, s);
        const starts = h.times ? JSON.parse(h.times) : Array.from({ length: Math.ceil((h.end_min - h.start_min) / h.step) }, (_, n) => h.start_min + n * h.step), s = [a.start_min, ...starts.filter(x => x > a.start_min), ...starts].find(ok);
        if (s !== undefined) at = [day, s];
      }
      if (!at) at = [a.day, a.start_min];
      db.run('UPDATE appointments SET day=?,start_min=?,end_min=? WHERE id=?', at[0], at[1], Math.min(1440, at[1] + mins), id);
    }
    db.run("INSERT INTO demo_marks VALUES('equipe-atual')");
  });
  return true;
}

// Liga as telas ao servidor que roda no aparelho. Nada do que a pessoa digita sai daqui.
const store = await new Promise((ok, no) => { const r = indexedDB.open('cadeira-livre', 1); r.onupgradeneeded = () => r.result.createObjectStore('banco'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const io = (mode, fn) => new Promise((ok, no) => { const t = store.transaction('banco', mode), r = fn(t.objectStore('banco')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); });
const save = () => { const b = base.bytes(); return io('readwrite', s => s.put(b, 'dados')); };
let handler;
async function open() {
  SQL ??= await initSqlJs({ locateFile: f => './' + f });
  const old = await io('readonly', s => s.get('dados')), db = openDb(old);
  if (!db.get('SELECT 1 FROM users')) { await seedDemo(db); await save(); }
  if (await seedSales(db)) await save();
  if (await seedManage(db)) await save();
  if (await seedFinance(db)) await save();
  if (await seedAdmin(db)) await save();
  if (await seedPrices(db)) await save();
  if (await seedShop(db)) await save();
  if (await seedMenu(db)) await save();
  if (await seedOwner(db)) await save();
  if (db.get("SELECT 1 FROM shop WHERE name='Cadeira Livre'")) { db.run("UPDATE shop SET name='RN for men' WHERE name='Cadeira Livre'"); await save(); }
  await photos(db).catch(e => console.warn('fotos', e));
  if (await seedOwnerPhoto(db)) await save();
  if (await seedTeam(db)) await save();
  handler = createApp({ db, demo: true });
}
// Fotos publicadas dos barbeiros. Cada uma é aplicada uma vez, para não desfazer o que a pessoa mudar no aparelho dela.
// A marca de "já aplicada" fica no mesmo banco da foto: se uma se perder, a outra se perde junto e a foto volta.
async function photos(db) {
  const r = await fetch('./fotos.json'); if (!r.ok) return;
  const list = await r.json(), before = JSON.parse(localStorage.getItem('fotos') || '{}'); let changed = false;
  db.run('CREATE TABLE IF NOT EXISTS published_photos(name TEXT PRIMARY KEY, v INTEGER NOT NULL) STRICT');
  const mark = p => { db.run('INSERT INTO published_photos VALUES(?,?) ON CONFLICT(name) DO UPDATE SET v=excluded.v', p.name, p.v); changed = true; };
  for (const p of list) {
    if (db.get('SELECT v FROM published_photos WHERE name=?', p.name)?.v === p.v) continue;
    const pro = db.get('SELECT id FROM pros WHERE name=?', p.name); if (!pro) continue;
    if (before[p.name] === p.v && db.get("SELECT 1 FROM photos WHERE kind='pro' AND ref=?", pro.id)) { mark(p); continue; }
    const img = await fetch('./' + p.file); if (!img.ok) continue;
    db.run("INSERT INTO photos VALUES('pro',?,?,?) ON CONFLICT(kind,ref) DO UPDATE SET bytes=excluded.bytes,v=excluded.v", pro.id, new Uint8Array(await img.arrayBuffer()), p.v); mark(p);
  }
  for (const m of db.all('SELECT name,v FROM published_photos')) if (!list.some(p => p.name === m.name)) { db.run("DELETE FROM photos WHERE kind='pro' AND v=? AND ref IN(SELECT id FROM pros WHERE name=?)", m.v, m.name); db.run('DELETE FROM published_photos WHERE name=?', m.name); changed = true; }
  if (changed) await save(); localStorage.removeItem('fotos');
}
async function call(path, { method = 'GET', headers = {}, body } = {}) {
  if (!handler) await open();
  const low = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])), out = {}, sid = localStorage.getItem('sid');
  const req = { method, url: path, headers: { ...low, cookie: sid ? 'sid=' + sid : '' }, socket: { remoteAddress: 'aparelho' }, async *[Symbol.asyncIterator]() { if (body) yield enc.encode(body); } };
  const data = await new Promise((ok, no) => { handler(req, { statusCode: 200, setHeader(k, v) { out[k.toLowerCase()] = v; }, end(d) { out.status = this.statusCode; ok(d); } }).catch(no); });
  const cookie = out['set-cookie']?.match(/^sid=([^;]*)/); if (cookie) cookie[1] ? localStorage.setItem('sid', cookie[1]) : localStorage.removeItem('sid');
  if (method !== 'GET' && out.status < 400) { await save(); tabs.postMessage(1); }
  return new Response(data, { status: out.status, headers: { 'Content-Type': out['content-type'] || 'text/plain' } });
}
// Um pedido por vez, e outra aba aberta relê o banco quando esta grava.
let line = Promise.resolve(); const tabs = new BroadcastChannel('cadeira-livre');
const ask = (...a) => { const r = line.then(() => call(...a)); line = r.catch(() => {}); return r; };
tabs.onmessage = () => { line = line.then(() => { handler = null; }); };
export { ask };
